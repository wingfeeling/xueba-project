// ─────────────────────────────────────────────────────────────
// 資料庫：Cloudflare D1（SQLite）
// 網站的瀏覽器一律不直接碰資料庫，全部經過這個伺服器（binding 名稱 DB）。
//
// 資料表：
//   docs(col, id, data)          一筆資料一列，data 是 JSON；col 是種類（grades、rooms、battles…）
//                                題目的圖也存在這裡（col = images，id 是圖的 SHA-256，data 裡是 base64）
//   battle_players(student_no, battle_id)   查「某位學生打過的對戰」用（student_no 存「學校代碼|學號」）
// 多校共用一個資料庫：每筆資料都記著 schoolId，伺服器每次讀寫都檢查是不是同一間學校。
// 查詢常用的欄位都有索引（只建在該種類上），讀取時只掃描符合的列，省 D1 的「讀取列數」額度。
// 資料表第一次執行時自動建立，不需要在主控台執行任何 SQL。
// ─────────────────────────────────────────────────────────────
const SCHEMA_VERSION = 4;
export const COLS = ['settings', 'schools', 'accounts', 'logins', 'emails', 'sessions', 'grades', 'banks', 'bankSecrets', 'library', 'librarySecrets', 'images', 'rooms', 'battles', 'studentStats', 'mastery', 'growth', 'logs'];
const INDEXES = [
  ['accounts', 'schoolId'], ['accounts', 'classKey'],
  ['rooms', 'ownerId'], ['rooms', 'schoolId'], ['rooms', 'name'], ['banks', 'schoolId'], ['library', 'srcBankId'],
  ['grades', 'classKey'], ['studentStats', 'classKey'],
  ['battles', 'endedAt'], ['battles', 'roomCode'], ['logs', 'sk'],
  ['logs', 'ts'], ['sessions', 'exp'],   // 每天自動清理舊紀錄、過期登入用
];
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (col, id)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS battle_players (student_no TEXT NOT NULL, battle_id TEXT NOT NULL, PRIMARY KEY (student_no, battle_id)) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS i_bp_battle ON battle_players (battle_id)',   // 刪除對戰紀錄時用
  ...INDEXES.map(([c, f]) => `CREATE INDEX IF NOT EXISTS i_${c}_${f} ON docs (json_extract(data, '$.${f}')) WHERE col = '${c}'`),
];

const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/;
const OPS = { '==': '=', '>=': '>=', '<=': '<=', '>': '>', '<': '<' };
const checkCol = c => { if (!COLS.includes(c)) throw new Error('未知的資料種類：' + c); return c; };
const checkField = f => { if (!IDENT.test(f)) throw new Error('欄位名稱不正確：' + f); return f; };
function split(path) {
  const i = path.indexOf('/');
  return [checkCol(path.slice(0, i)), path.slice(i + 1)];
}
const parse = s => { try { return JSON.parse(s); } catch { return null; } };

let readyP = null;   // 每個伺服器執行個體只檢查一次資料表

export class ConflictError extends Error { }

export class Store {
  constructor(env) {
    this.env = env; this.db = env.DB;
    this.reads = 0; this.writes = 0;   // 這次請求用掉的 D1 讀取／寫入列數（估算額度用）
  }
  count(r) { const m = r?.meta || {}; this.reads += m.rows_read || 0; this.writes += m.rows_written || 0; return r; }
  async ready() {
    if (!this.db) throw new Error('伺服器還沒綁定 D1 資料庫（wrangler.toml 的 d1_databases）');
    if (!readyP) readyP = setup(this.db, this.env).catch(e => { readyP = null; throw e; });
    return readyP;
  }

  /** 讀一筆；沒有就回傳 null */
  async get(path) {
    await this.ready();
    const [c, id] = split(path);
    const r = this.count(await this.db.prepare('SELECT data FROM docs WHERE col = ?1 AND id = ?2').bind(c, id).all());
    return r.results.length ? parse(r.results[0].data) : null;
  }

  /** 寫一筆。merge=true 只更新給的欄位；mustNotExist=true 時已存在就丟 ConflictError */
  async set(path, data, { merge = false, mustNotExist = false } = {}) {
    await this.ready();
    try { this.count(await this.setStmt(path, data, { merge, mustNotExist }).run()); }
    catch (e) { if (mustNotExist && /UNIQUE|constraint/i.test(String(e.message || e))) throw new ConflictError('已存在'); throw e; }
  }
  setStmt(path, data, { merge = false, mustNotExist = false } = {}) {
    const [c, id] = split(path);
    const json = JSON.stringify(data);
    if (mustNotExist) return this.db.prepare('INSERT INTO docs (col, id, data) VALUES (?1, ?2, ?3)').bind(c, id, json);
    if (merge) return this.db.prepare('INSERT INTO docs (col, id, data) VALUES (?1, ?2, ?3) ON CONFLICT (col, id) DO UPDATE SET data = json_patch(docs.data, excluded.data)').bind(c, id, json);
    return this.db.prepare('INSERT OR REPLACE INTO docs (col, id, data) VALUES (?1, ?2, ?3)').bind(c, id, json);
  }

  async del(path) {
    await this.ready();
    const [c, id] = split(path);
    const stmts = [this.db.prepare('DELETE FROM docs WHERE col = ?1 AND id = ?2').bind(c, id)];
    if (c === 'battles') stmts.push(this.db.prepare('DELETE FROM battle_players WHERE battle_id = ?1').bind(id));
    (await this.db.batch(stmts)).forEach(r => this.count(r));
  }

  /**
   * 查詢：filters 例如 [['className', '==', '一年一班']]、[['playerNos', 'array-contains', '11201']]
   * 回傳 [{ id, ...欄位 }]
   */
  async query(col, filters = [], limit = 500) {
    await this.ready();
    checkCol(col);
    const where = [`d.col = '${col}'`], args = [];
    let from = 'docs d';
    for (const [f, op, v] of filters) {
      if (op === 'array-contains') {
        if (col !== 'battles' || f !== 'playerNos') throw new Error('不支援的查詢');
        from = 'battle_players bp JOIN docs d ON d.col = \'battles\' AND d.id = bp.battle_id';
        args.push(v); where.push(`bp.student_no = ?${args.length}`);
        continue;
      }
      if (!OPS[op]) throw new Error('不支援的查詢：' + op);
      args.push(v); where.push(`json_extract(d.data, '$.${checkField(f)}') ${OPS[op]} ?${args.length}`);
    }
    args.push(Math.max(1, Math.min(10000, limit | 0)));
    const sql = `SELECT d.id AS id, d.data AS data FROM ${from} WHERE ${where.join(' AND ')} LIMIT ?${args.length}`;
    const r = this.count(await this.db.prepare(sql).bind(...args).all());
    return r.results.map(x => ({ ...(parse(x.data) || {}), id: x.id }));
  }

  /** 一次讀多筆（同一種類）：回傳 Map(id → 資料) */
  async getMany(col, ids) {
    await this.ready();
    checkCol(col);
    const out = new Map();
    const list = [...new Set(ids.map(String))];
    for (let i = 0; i < list.length; i += 90) {
      const part = list.slice(i, i + 90);
      const ph = part.map((_, k) => `?${k + 2}`).join(',');
      const r = this.count(await this.db.prepare(`SELECT id, data FROM docs WHERE col = ?1 AND id IN (${ph})`).bind(col, ...part).all());
      for (const x of r.results) out.set(x.id, parse(x.data));
    }
    return out;
  }

  /**
   * 批次寫入（同一批全部成功或全部失敗）：ops = [{ path, data, merge?, mustNotExist? } | { path, delete: true }]
   * 有 mustNotExist 的資料已經存在時，整批都不寫入並丟出 ConflictError
   */
  async batch(ops) {
    await this.ready();
    const stmts = [];
    for (const o of ops) {
      if (o.delete) {
        const [c, id] = split(o.path);
        stmts.push(this.db.prepare('DELETE FROM docs WHERE col = ?1 AND id = ?2').bind(c, id));
      } else stmts.push(this.setStmt(o.path, o.data, { merge: !!o.merge, mustNotExist: !!o.mustNotExist }));
    }
    try {
      for (let i = 0; i < stmts.length; i += 200) (await this.db.batch(stmts.slice(i, i + 200))).forEach(r => this.count(r));
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e.message || e))) throw new ConflictError('已存在');
      throw e;
    }
  }

  /** 累加計數：inc = { loginCount: 1 }，set = 一併更新的一般欄位 */
  incStmt(path, inc, set = {}) {
    const [c, id] = split(path);
    const keys = Object.keys(inc).map(checkField);
    Object.keys(set).forEach(checkField);
    let expr = 'json_patch(docs.data, ?4)';
    const args = [c, id, JSON.stringify({ ...set, ...inc }), JSON.stringify(set)];
    for (const k of keys) {
      args.push(Number(inc[k]) || 0);
      expr = `json_set(${expr}, '$.${k}', coalesce(json_extract(docs.data, '$.${k}'), 0) + ?${args.length})`;
    }
    return this.db.prepare(`INSERT INTO docs (col, id, data) VALUES (?1, ?2, ?3) ON CONFLICT (col, id) DO UPDATE SET data = ${expr}`).bind(...args);
  }
  async increment(path, inc, set = {}) {
    await this.ready();
    this.count(await this.incStmt(path, inc, set).run());
  }

  /**
   * 對戰結束：一次寫入整場紀錄＋每位學生的累計統計（電腦對手不算），同一批完成
   * mastery：[{ key: '學校代碼|學號|題庫編號', data }]，每位學生在各題庫的熟練度（整筆取代）
   */
  async saveBattle(battleId, record, mastery = []) {
    await this.ready();
    const humans = record.players.filter(p => !p.ai);
    const doc = { ...record, playerNos: humans.map(p => `${record.schoolId}|${p.studentNo}`) };
    const stmts = [this.setStmt(`battles/${battleId}`, doc)];
    for (const p of humans) {
      const sk = `${record.schoolId}|${p.studentNo}`;
      stmts.push(this.db.prepare('INSERT OR IGNORE INTO battle_players (student_no, battle_id) VALUES (?1, ?2)').bind(sk, battleId));
      const mine = record.answers.filter(a => a.studentNo === p.studentNo);
      const inc = { battles: 1, answered: mine.length, correct: mine.filter(a => a.correct).length, wins: p.result === 'win' ? 1 : 0, losses: p.result === 'lose' ? 1 : 0 };
      for (let s = 1; s <= 5; s++) {
        const m = mine.filter(a => a.star === s);
        inc[`star${s}Answered`] = m.length; inc[`star${s}Correct`] = m.filter(a => a.correct).length;
      }
      inc.timeMs = mine.reduce((a, x) => a + (x.timeMs || 0), 0);
      // 個人等級的經驗值、精元值（累加，同一批寫入）
      const gain = p.gain || {};
      if (gain.exp || gain.ess) stmts.push(this.incStmt(`growth/${sk}`, { exp: gain.exp || 0, essTotal: gain.ess || 0 }, { schoolId: record.schoolId, studentNo: p.studentNo, updatedAt: record.endedAt || Date.now() }));
      stmts.push(this.incStmt(`studentStats/${sk}`, inc, { schoolId: record.schoolId, studentNo: p.studentNo, name: p.name, className: p.className || '', classKey: `${record.schoolId}|${p.className || ''}`, lastBattleAt: record.endedAt || Date.now() }));
    }
    for (const m of mastery) stmts.push(this.setStmt(`mastery/${m.key}`, m.data));
    (await this.db.batch(stmts)).forEach(r => this.count(r));
  }

  /**
   * 學生使用能力點數或灌精元值（一個 SQL 指令完成，餘額不夠就不會寫入，兩個請求同時送也不會多扣）
   *   field：allocAtk/allocDef/allocHp 或 essAtk/essDef/essHp
   *   alloc*：已經加的點數合計 + n 不能超過 maxPoints
   *   ess*：累計得到的精元值 − 已經灌的合計 要 ≥ n
   * 回傳 true＝成功
   */
  async growthSpend(id, field, n, maxPoints) {
    await this.ready();
    if (!/^(alloc|ess)(Atk|Def|Hp)$/.test(field) || !(n > 0)) throw new Error('不正確的能力');
    const v = f => `coalesce(json_extract(data, '$.${f}'), 0)`;
    const kind = field.startsWith('alloc') ? 'alloc' : 'ess';
    const used = ['Atk', 'Def', 'Hp'].map(k => v(kind + k)).join(' + ');
    const guard = kind === 'alloc' ? `${used} + ?3 <= ?4` : `${v('essTotal')} - (${used}) >= ?3`;
    const args = [id, Date.now(), n]; if (kind === 'alloc') args.push(maxPoints);
    const r = this.count(await this.db.prepare(`UPDATE docs SET data = json_set(json_set(data, '$.${field}', ${v(field)} + ?3), '$.updatedAt', ?2) WHERE col = 'growth' AND id = ?1 AND ${guard}`).bind(...args).run());
    return (r.meta?.changes || 0) > 0;
  }

  /**
   * 清理舊資料（每天自動執行，也可以由超級管理員手動執行）
   *   battleBefore：結束時間早於這個時間的對戰紀錄；logBefore：登入、進教室紀錄；sessionBefore：過期的登入憑證
   *   每一種最多刪 max 筆，避免一次用掉太多「寫入列數」額度；還有剩的話 more = true，隔天繼續
   * 學生的累計成績（studentStats）、熟練度（mastery）不會被刪
   */
  async cleanup({ battleBefore, logBefore, sessionBefore, max = 1000 }) {
    await this.ready();
    const lim = Math.max(1, Math.min(5000, max | 0));
    const pick = async (col, field, before) => {
      // col 直接寫在 SQL 裡（不用參數），資料庫才會用到只建在該種類上的索引
      const r = this.count(await this.db.prepare(`SELECT id FROM docs WHERE col = '${checkCol(col)}' AND json_extract(data, '$.${checkField(field)}') < ?1 LIMIT ?2`).bind(before, lim).all());
      return r.results.map(x => x.id);
    };
    const drop = async (col, ids) => {
      for (let i = 0; i < ids.length; i += 90) {
        const part = ids.slice(i, i + 90), ph = part.map((_, k) => `?${k + 1}`).join(',');
        const stmts = [this.db.prepare(`DELETE FROM docs WHERE col = '${col}' AND id IN (${ph})`).bind(...part)];
        if (col === 'battles') stmts.push(this.db.prepare(`DELETE FROM battle_players WHERE battle_id IN (${ph})`).bind(...part));
        (await this.db.batch(stmts)).forEach(r => this.count(r));
      }
      return ids.length;
    };
    const out = { battles: 0, logs: 0, sessions: 0, more: false };
    for (const [key, col, field, before] of [['battles', 'battles', 'endedAt', battleBefore], ['logs', 'logs', 'ts', logBefore], ['sessions', 'sessions', 'exp', sessionBefore]]) {
      if (!before) continue;
      const ids = await pick(col, field, before);
      out[key] = await drop(col, ids);
      if (ids.length >= lim) out.more = true;
    }
    return out;
  }

  /** 各種資料的筆數與大小、整個資料庫的大小（會讀過整個資料表，所以只在每天的排程或手動按「重新計算」時執行） */
  async sizes() {
    await this.ready();
    const r = this.count(await this.db.prepare('SELECT col, COUNT(*) AS n, SUM(LENGTH(data)) AS bytes FROM docs GROUP BY col').all());
    const bp = this.count(await this.db.prepare('SELECT COUNT(*) AS n FROM battle_players').all());
    const cols = Object.fromEntries(r.results.map(x => [x.col, { n: x.n, bytes: x.bytes || 0 }]));
    const dbBytes = Number(bp.meta?.size_after ?? r.meta?.size_after) || null;   // D1 回報的資料庫檔案大小
    return { cols, battlePlayers: bp.results[0]?.n || 0, dbBytes };
  }
}

async function setup(db, env) {
  let ok = false;
  try {
    const r = await db.prepare("SELECT data FROM docs WHERE col = 'settings' AND id = '_schema'").all();
    ok = r.results.length && parse(r.results[0].data)?.v === SCHEMA_VERSION;
  } catch { ok = false; }
  if (!ok) {
    await db.batch(SCHEMA.map(s => db.prepare(s)));
    await db.prepare("INSERT OR REPLACE INTO docs (col, id, data) VALUES ('settings', '_schema', ?1)").bind(JSON.stringify({ v: SCHEMA_VERSION })).run();
  }
}
