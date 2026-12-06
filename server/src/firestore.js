// ─────────────────────────────────────────────────────────────
// Firestore 存取（用服務帳戶，在 Cloudflare Worker 裡執行）
// 網站的瀏覽器一律不直接碰資料庫，全部經過這裡；Firestore 安全規則因此可以全部關閉。
// 服務帳戶金鑰只放在 Cloudflare 的 Secret（FIREBASE_SERVICE_ACCOUNT），絕不放前端或 Git。
// DATA_MODE=mock 時改用記憶體裡的示範資料（本機模擬測試用），不連任何外部服務。
// ─────────────────────────────────────────────────────────────
import { MOCK } from './mockdata.js';

let tokenCache = null;   // { token, exp }

function b64url(buf) {
  const bin = typeof buf === 'string' ? buf : String.fromCharCode(...new Uint8Array(buf));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function utf8b64url(str) { return b64url(String.fromCharCode(...new TextEncoder().encode(str))); }

function serviceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error('伺服器還沒設定 FIREBASE_SERVICE_ACCOUNT');
  try { return JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); }
  catch { throw new Error('FIREBASE_SERVICE_ACCOUNT 不是正確的 JSON，請把整個金鑰檔的內容貼上'); }
}
/** Firebase 專案 ID：優先用 FIREBASE_PROJECT_ID，沒設定就從服務帳戶金鑰讀出來 */
export function projectId(env) {
  if (env.FIREBASE_PROJECT_ID && !/請改成/.test(env.FIREBASE_PROJECT_ID)) return env.FIREBASE_PROJECT_ID;
  return serviceAccount(env).project_id;
}

export async function accessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.exp - 120 > now) return tokenCache.token;
  const sa = serviceAccount(env);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  };
  const unsigned = utf8b64url(JSON.stringify(header)) + '.' + utf8b64url(JSON.stringify(claim));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const jwt = unsigned + '.' + b64url(sig);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt,
  });
  if (!r.ok) throw new Error('Google 授權失敗：' + r.status);
  const j = await r.json();
  tokenCache = { token: j.access_token, exp: now + (j.expires_in || 3600) };
  return tokenCache.token;
}

// ── Firestore 值的編碼／解碼 ──
export function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
}
export function dec(v) {
  if (!v) return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return null;
}
const fieldsOf = obj => enc(obj).mapValue.fields;
const OPS = { '==': 'EQUAL', '>=': 'GREATER_THAN_OR_EQUAL', '<=': 'LESS_THAN_OR_EQUAL', '>': 'GREATER_THAN', '<': 'LESS_THAN', 'array-contains': 'ARRAY_CONTAINS' };

// ── 本機模擬用的記憶體資料庫 ──
const MEM = structuredClone(MOCK);
export const MOCK_SINK = new Map();   // 對戰紀錄（測試檢查用）
const memCol = c => (MEM[c] ||= {});
function memMatch(d, [f, op, v]) {
  const x = d[f];
  switch (op) {
    case '==': return x === v; case '>=': return x >= v; case '<=': return x <= v; case '>': return x > v; case '<': return x < v;
    case 'array-contains': return Array.isArray(x) && x.includes(v);
  }
  return false;
}

export class ConflictError extends Error { }

export class Store {
  constructor(env) {
    this.env = env; this.mock = env.DATA_MODE === 'mock';
    this.reads = 0; this.writes = 0;   // 估算這次請求用掉多少 Firestore 額度
  }
  base() { return `https://firestore.googleapis.com/v1/projects/${projectId(this.env)}/databases/(default)/documents`; }
  docName(path) { return `projects/${projectId(this.env)}/databases/(default)/documents/${path}`; }
  async req(url, init = {}) {
    return fetch(url, { ...init, headers: { authorization: 'Bearer ' + await accessToken(this.env), 'content-type': 'application/json', ...(init.headers || {}) } });
  }

  /** 讀一筆；沒有就回傳 null */
  async get(path) {
    this.reads++;
    if (this.mock) { const [c, id] = path.split('/'); const d = memCol(c)[id]; return d ? structuredClone(d) : null; }
    const r = await this.req(`${this.base()}/${encodePath(path)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`讀取 ${path} 失敗：${r.status}`);
    const j = await r.json();
    return dec({ mapValue: { fields: j.fields || {} } });
  }

  /**
   * 寫一筆。merge=true 只更新給的欄位；mustNotExist=true 時文件已存在就丟 ConflictError
   */
  async set(path, data, { merge = false, mustNotExist = false } = {}) {
    this.writes++;
    if (this.mock) {
      const [c, id] = path.split('/'); const col = memCol(c);
      if (mustNotExist && col[id]) throw new ConflictError('已存在');
      col[id] = merge && col[id] ? { ...col[id], ...structuredClone(data) } : structuredClone(data);
      return;
    }
    const qs = [];
    if (merge) Object.keys(data).forEach(k => qs.push('updateMask.fieldPaths=' + encodeURIComponent(k)));
    if (mustNotExist) qs.push('currentDocument.exists=false');
    const r = await this.req(`${this.base()}/${encodePath(path)}${qs.length ? '?' + qs.join('&') : ''}`, { method: 'PATCH', body: JSON.stringify({ fields: fieldsOf(data) }) });
    if (mustNotExist && (r.status === 409 || r.status === 400)) {
      const t = await r.text(); if (/exists|ALREADY_EXISTS|FAILED_PRECONDITION/i.test(t)) throw new ConflictError('已存在');
      throw new Error(`寫入 ${path} 失敗：${r.status} ${t.slice(0, 200)}`);
    }
    if (!r.ok) throw new Error(`寫入 ${path} 失敗：${r.status} ${(await r.text()).slice(0, 200)}`);
  }

  async del(path) {
    this.writes++;
    if (this.mock) { const [c, id] = path.split('/'); delete memCol(c)[id]; return; }
    const r = await this.req(`${this.base()}/${encodePath(path)}`, { method: 'DELETE' });
    if (!r.ok && r.status !== 404) throw new Error(`刪除 ${path} 失敗：${r.status}`);
  }

  /**
   * 查詢：filters 例如 [['className', '==', '一年一班']]（只用單一欄位條件，不需要另外建索引）
   * 回傳 [{ id, ...欄位 }]；每筆算 1 次讀取
   */
  async query(col, filters = [], limit = 500) {
    if (this.mock) {
      const rows = Object.entries(memCol(col)).filter(([, d]) => filters.every(f => memMatch(d, f))).slice(0, limit)
        .map(([id, d]) => ({ id, ...structuredClone(d) }));
      this.reads += Math.max(1, rows.length);
      return rows;
    }
    const ff = filters.map(([f, op, v]) => ({ fieldFilter: { field: { fieldPath: f }, op: OPS[op], value: enc(v) } }));
    const structuredQuery = { from: [{ collectionId: col }], limit };
    if (ff.length === 1) structuredQuery.where = ff[0];
    else if (ff.length > 1) structuredQuery.where = { compositeFilter: { op: 'AND', filters: ff } };
    const r = await this.req(`${this.base()}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery }) });
    if (!r.ok) throw new Error(`查詢 ${col} 失敗：${r.status} ${(await r.text()).slice(0, 300)}`);
    const rows = (await r.json()).filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...dec({ mapValue: { fields: x.document.fields || {} } }) }));
    this.reads += Math.max(1, rows.length);
    return rows;
  }

  /** 批次寫入：ops = [{ path, data, merge? } | { path, delete: true }]，每批最多 500 筆 */
  async batch(ops) {
    this.writes += ops.length;
    if (this.mock) {
      for (const o of ops) {
        const [c, id] = o.path.split('/'); const col = memCol(c);
        if (o.delete) delete col[id];
        else col[id] = o.merge && col[id] ? { ...col[id], ...structuredClone(o.data) } : structuredClone(o.data);
      }
      return;
    }
    const writes = ops.map(o => o.delete ? { delete: this.docName(o.path) } : {
      update: { name: this.docName(o.path), fields: fieldsOf(o.data) },
      ...(o.merge ? { updateMask: { fieldPaths: Object.keys(o.data) } } : {}),
    });
    for (let i = 0; i < writes.length; i += 500) {
      const r = await this.req(`${this.base()}:commit`, { method: 'POST', body: JSON.stringify({ writes: writes.slice(i, i + 500) }) });
      if (!r.ok) throw new Error('寫入失敗：' + r.status + ' ' + (await r.text()).slice(0, 300));
    }
  }

  /** 累加計數（例如登入次數）：inc = { loginCount: 1 }，set = 一併更新的一般欄位 */
  async increment(path, inc, set = {}) {
    this.writes++;
    if (this.mock) {
      const [c, id] = path.split('/'); const col = memCol(c);
      const d = col[id] ||= {};
      Object.assign(d, structuredClone(set));
      for (const [k, v] of Object.entries(inc)) d[k] = (d[k] || 0) + v;
      return;
    }
    const r = await this.req(`${this.base()}:commit`, { method: 'POST', body: JSON.stringify({ writes: [incWrite(this, path, inc, set)] }) });
    if (!r.ok) throw new Error('寫入失敗：' + r.status + ' ' + (await r.text()).slice(0, 300));
  }

  /**
   * 對戰結束：一次寫入 battles/{id} ＋ 每位學生的累計統計（電腦對手不算）
   */
  async saveBattle(battleId, record) {
    const humans = record.players.filter(p => !p.ai);
    const doc = { ...record, playerNos: humans.map(p => p.studentNo) };
    const stat = p => {
      const mine = record.answers.filter(a => a.studentNo === p.studentNo);
      const inc = { battles: 1, answered: mine.length, correct: mine.filter(a => a.correct).length, wins: p.result === 'win' ? 1 : 0, losses: p.result === 'lose' ? 1 : 0 };
      for (let s = 1; s <= 5; s++) {
        const m = mine.filter(a => a.star === s);
        inc[`star${s}Answered`] = m.length; inc[`star${s}Correct`] = m.filter(a => a.correct).length;
      }
      inc.timeMs = mine.reduce((a, x) => a + (x.timeMs || 0), 0);
      return { inc: Object.fromEntries(Object.entries(inc).filter(([, v]) => v)), set: { studentNo: p.studentNo, name: p.name, className: p.className || '', lastBattleAt: record.endedAt || Date.now() } };
    };
    this.writes += 1 + humans.length;
    if (this.mock) {
      MOCK_SINK.set(battleId, record);
      memCol('battles')[battleId] = structuredClone(doc);
      for (const p of humans) { const { inc, set } = stat(p); this.writes--; await this.increment(`studentStats/${p.studentNo}`, inc, set); }
      return;
    }
    const writes = [{ update: { name: this.docName(`battles/${battleId}`), fields: fieldsOf(doc) } }];
    for (const p of humans) { const { inc, set } = stat(p); writes.push(incWrite(this, `studentStats/${p.studentNo}`, inc, set)); }
    const r = await this.req(`${this.base()}:commit`, { method: 'POST', body: JSON.stringify({ writes }) });
    if (!r.ok) throw new Error('寫入對戰紀錄失敗：' + r.status + ' ' + (await r.text()).slice(0, 200));
  }
}

function incWrite(store, path, inc, set) {
  return {
    update: { name: store.docName(path), fields: fieldsOf(set) },
    updateMask: { fieldPaths: Object.keys(set) },
    updateTransforms: Object.entries(inc).map(([k, v]) => ({ fieldPath: k, increment: enc(v) })),
  };
}
// 文件 ID 可能含有 @ 等字元（例如老師的 email），網址要編碼
function encodePath(path) { return path.split('/').map(encodeURIComponent).join('/'); }
