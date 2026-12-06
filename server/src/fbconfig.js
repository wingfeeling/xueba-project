// ─────────────────────────────────────────────────────────────
// Firebase 專案 ID（驗證登入憑證用）
// 不用另外設定：直接讀網站的 site-config.js（和網頁用同一份設定）。
// 也可以在 Cloudflare 設定 FIREBASE_PROJECT_ID 變數覆蓋。
// ─────────────────────────────────────────────────────────────
let cache = null;

export async function firebaseProjectId(env) {
  if (env.FIREBASE_PROJECT_ID) return env.FIREBASE_PROJECT_ID;
  if (cache && cache.exp > Date.now()) return cache.v;
  if (!env.ASSETS) throw new Error('伺服器讀不到網站設定');
  const r = await env.ASSETS.fetch('https://assets.local/site-config.js');
  const m = /projectId\s*:\s*['"]([^'"\s]+)['"]/.exec(r.ok ? await r.text() : '');
  if (!m) throw new Error('site-config.js 還沒填 Firebase 的 projectId');
  cache = { v: m[1], exp: Date.now() + 5 * 60_000 };
  return m[1];
}
