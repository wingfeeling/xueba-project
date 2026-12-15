// ─────────────────────────────────────────────────────────────
// 用量提醒與自動清理（只有超級管理員看得到）
//
//   每天台灣時間凌晨 3:17 自動執行一次（wrangler.toml 的 [triggers]）：
//     1. 清掉超過保存天數的對戰紀錄、登入／進教室紀錄、過期的登入憑證
//        學生的累計成績（studentStats）與熟練度（mastery）另外存，不會被清掉，學習分析的累計數字不受影響
//     2. 記下各種資料的筆數、大小與資料庫大小（settings/_usage），用來算「大約幾天後會滿」
//
//   每天的讀寫量、請求數要向 Cloudflare 查（選用）：在 Cloudflare 網頁設定
//     CF_ACCOUNT_ID（變數）：Cloudflare 帳戶 ID
//     CF_API_TOKEN（秘密）：API 權杖，只需要「帳戶分析：讀取（Account Analytics: Read）」權限
//   沒設定時，用量頁一樣會顯示資料庫大小與資料筆數，只是沒有每天的讀寫量。
// ─────────────────────────────────────────────────────────────
import { Store } from './db.js';

const DAY = 86400000;
const MB = 1e6, GB = 1e9;

/** 各方案的上限（Cloudflare 官方文件，2026 年 12 月） */
export const PLANS = {
  free: {
    name: '免費方案', period: 'day',
    items: {
      workerReq: { label: '網站請求（Workers）', limit: 100000, unit: '次' },
      d1Read: { label: '資料庫讀取列數（D1）', limit: 5e6, unit: '列' },
      d1Write: { label: '資料庫寫入列數（D1）', limit: 100000, unit: '列' },
      doReq: { label: '連線對戰、大廳請求（Durable Objects）', limit: 100000, unit: '次', note: '連線對戰的訊息在這裡是實際則數；Cloudflare 計算額度時 20 則算 1 次，實際用量比這裡少' },
      dbBytes: { label: '資料庫大小（單一資料庫）', limit: 500 * MB, unit: 'bytes' },
      totalBytes: { label: '帳號內所有 D1 資料庫合計', limit: 5 * GB, unit: 'bytes' },
    },
  },
  paid: {
    name: '付費方案', period: 'month',
    items: {
      workerReq: { label: '網站請求（Workers）', limit: 10e6, unit: '次', soft: true },
      d1Read: { label: '資料庫讀取列數（D1）', limit: 25e9, unit: '列', soft: true },
      d1Write: { label: '資料庫寫入列數（D1）', limit: 50e6, unit: '列', soft: true },
      doReq: { label: '連線對戰、大廳請求（Durable Objects）', limit: 1e6, unit: '次', soft: true, note: '連線對戰的訊息在這裡是實際則數；Cloudflare 計費時 20 則算 1 次，實際用量比這裡少' },
      dbBytes: { label: '資料庫大小（單一資料庫）', limit: 10 * GB, unit: 'bytes' },
      totalBytes: { label: '帳號內所有 D1 資料庫合計', limit: 5 * GB, unit: 'bytes', soft: true },
    },
  },
};

export const DEFAULT_OPS = { plan: 'free', battleDays: 180, logDays: 180 };
const clampDays = v => Math.max(30, Math.min(730, Math.round(Number(v)) || 180));

export async function opsConfig(store) {
  const c = (await store.get('settings/_ops')) || {};
  return { plan: PLANS[c.plan] ? c.plan : DEFAULT_OPS.plan, battleDays: clampDays(c.battleDays ?? DEFAULT_OPS.battleDays), logDays: clampDays(c.logDays ?? DEFAULT_OPS.logDays) };
}
export async function saveOpsConfig(store, body) {
  const cur = await opsConfig(store);
  const next = {
    plan: PLANS[body.plan] ? body.plan : cur.plan,
    battleDays: body.battleDays !== undefined ? clampDays(body.battleDays) : cur.battleDays,
    logDays: body.logDays !== undefined ? clampDays(body.logDays) : cur.logDays,
  };
  await store.set('settings/_ops', next);
  return next;
}

/** 台灣日期（YYYY-MM-DD） */
const twDate = t => new Date(t + 8 * 3600000).toISOString().slice(0, 10);

/** 清理＋記錄大小。每天的排程與「立即清理」按鈕都呼叫這裡 */
export async function runMaintenance(env, { now = Date.now(), max = 1000 } = {}) {
  const store = new Store(env);
  const cfg = await opsConfig(store);
  const cleaned = await store.cleanup({ battleBefore: now - cfg.battleDays * DAY, logBefore: now - cfg.logDays * DAY, sessionBefore: now, max });
  const sizes = await store.sizes();
  const prev = (await store.get('settings/_usage')) || {};
  const day = twDate(now);
  const history = (prev.history || []).filter(h => h.d !== day);
  history.push({ d: day, dbBytes: sizes.dbBytes, battles: sizes.cols.battles?.n || 0, cleaned: cleaned.battles });
  const snap = { at: now, ...sizes, lastCleanup: { at: now, ...cleaned }, history: history.slice(-60) };
  await store.set('settings/_usage', snap);
  return snap;
}

// ── 向 Cloudflare 查每天的用量（GraphQL Analytics API） ──
async function gql(env, query, variables) {
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors?.length) throw new Error(j.errors?.[0]?.message || `Cloudflare 回應 ${r.status}`);
  return j.data?.viewer?.accounts?.[0] || {};
}

export async function cloudflareUsage(env, plan, now = Date.now()) {
  if (!env.CF_ACCOUNT_ID || !env.CF_API_TOKEN) return { configured: false };
  // 免費方案的每日額度在 UTC 00:00（台灣早上 8 點）重置；付費方案看這個月
  const today = new Date(now).toISOString().slice(0, 10);
  const start = PLANS[plan].period === 'day' ? today : today.slice(0, 8) + '01';
  const v = { a: String(env.CF_ACCOUNT_ID), s: start, e: today, ds: start + 'T00:00:00Z', de: new Date(now).toISOString() };
  const acct = '$a: String!, $s: Date!, $e: Date!';
  const jobs = {
    d1: [`query(${acct}) { viewer { accounts(filter: {accountTag: $a}) { d1AnalyticsAdaptiveGroups(limit: 10000, filter: {date_geq: $s, date_leq: $e}) { sum { rowsRead rowsWritten } } } } }`,
      a => { const g = a.d1AnalyticsAdaptiveGroups || []; return { d1Read: g.reduce((t, x) => t + (x.sum?.rowsRead || 0), 0), d1Write: g.reduce((t, x) => t + (x.sum?.rowsWritten || 0), 0) }; }],
    storage: [`query(${acct}) { viewer { accounts(filter: {accountTag: $a}) { d1StorageAdaptiveGroups(limit: 10000, filter: {date_geq: $s, date_leq: $e}, orderBy: [date_DESC]) { max { databaseSizeBytes } dimensions { databaseId date } } } } }`,
      a => {
        const latest = new Map();   // 每個資料庫取最新一天
        for (const x of a.d1StorageAdaptiveGroups || []) if (!latest.has(x.dimensions.databaseId)) latest.set(x.dimensions.databaseId, x.max?.databaseSizeBytes || 0);
        const sizes = [...latest.values()];
        return { dbBytes: sizes.length ? Math.max(...sizes) : null, totalBytes: sizes.reduce((t, x) => t + x, 0), databases: sizes.length };
      }],
    workers: [`query($a: String!, $ds: Time!, $de: Time!) { viewer { accounts(filter: {accountTag: $a}) { workersInvocationsAdaptive(limit: 10000, filter: {datetime_geq: $ds, datetime_leq: $de}) { sum { requests } } } } }`,
      a => ({ workerReq: (a.workersInvocationsAdaptive || []).reduce((t, x) => t + (x.sum?.requests || 0), 0) })],
    durable: [`query(${acct}) { viewer { accounts(filter: {accountTag: $a}) { durableObjectsInvocationsAdaptiveGroups(limit: 10000, filter: {date_geq: $s, date_leq: $e}) { sum { requests } } } } }`,
      a => ({ doReq: (a.durableObjectsInvocationsAdaptiveGroups || []).reduce((t, x) => t + (x.sum?.requests || 0), 0) })],
  };
  const out = { configured: true, from: start, to: today, values: {}, errors: {} };
  await Promise.all(Object.entries(jobs).map(async ([k, [q, pick]]) => {
    try {
      const vars = k === 'workers' ? { a: v.a, ds: v.ds, de: v.de } : { a: v.a, s: v.s, e: v.e };
      Object.assign(out.values, pick(await gql(env, q, vars)));
    } catch (e) { out.errors[k] = String(e.message || e).slice(0, 200); }
  }));
  return out;
}

/** 依目前方案算出每一項的使用比例與提醒等級：ok（<70%）、warn（70～90%）、bad（≥90%） */
export function evaluate(plan, snap, cf) {
  const P = PLANS[plan];
  const values = { ...(cf?.values || {}) };
  if (values.dbBytes == null && snap?.dbBytes) values.dbBytes = snap.dbBytes;   // 沒接 Cloudflare 時用每天排程記下的大小
  const items = [];
  for (const [key, it] of Object.entries(P.items)) {
    const used = values[key];
    if (used == null) { items.push({ key, ...it, used: null, pct: null, level: 'unknown' }); continue; }
    const pct = it.limit ? used / it.limit * 100 : 0;
    items.push({ key, ...it, used, pct: Math.round(pct * 10) / 10, level: pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : 'ok' });
  }
  // 資料庫大約幾天後會滿：用最近 7～30 天的成長速度推算
  const h = (snap?.history || []).filter(x => x.dbBytes);
  let daysLeft = null, perDay = null;
  if (h.length >= 3) {
    const a = h[Math.max(0, h.length - 30)], b = h[h.length - 1];
    const days = (Date.parse(b.d) - Date.parse(a.d)) / DAY;
    if (days >= 2) {
      perDay = (b.dbBytes - a.dbBytes) / days;
      const cur = values.dbBytes || b.dbBytes;
      if (perDay > 0) daysLeft = Math.floor((P.items.dbBytes.limit - cur) / perDay);
    }
  }
  return { items, forecast: { perDay, daysLeft } };
}
