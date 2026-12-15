// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 伺服器入口（Cloudflare Worker）
//   網站本身（index.html、js、assets…）由 Cloudflare 直接提供，不經過這裡
//   GET  /health                       健康檢查
//   /api/...                           資料 API（老師、註冊組、學生都經過這裡讀寫資料庫）
//   GET  /ws/lobby/:教室編號?token=…   教室大廳（線上名單、挑戰）
//   GET  /ws/battle/:對戰ID?token=…    對戰房間
//   每天排程（wrangler.toml 的 [triggers]）  清理舊對戰紀錄、記錄資料庫大小（usage.js）
// ─────────────────────────────────────────────────────────────
import { Store } from './db.js';
import { currentUser } from './session.js';
import { handleApi, playerOf } from './api.js';
import { firebaseProjectId as fbProjectId } from './fbconfig.js';
import { runMaintenance } from './usage.js';
export { Lobby } from './lobby.js';
export { BattleRoom } from './battle.js';

/**
 * 允許的來源網站：沒有設定 ALLOWED_ORIGINS 時，只接受同一個網址（網站和伺服器部署在一起的情況）
 */
function allowedOrigin(req, env, url) {
  const origin = req.headers.get('origin') || '';
  if (!origin) return null;
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (list.includes('*') || list.includes(origin)) return origin;
  return origin === url.origin ? origin : null;
}
const json = (o, status = 200, origin) => new Response(JSON.stringify(o), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', ...(origin ? { 'access-control-allow-origin': origin } : {}) },
});

export default {
  // 每天自動執行一次：清理舊紀錄＋記錄資料庫大小
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runMaintenance(env).catch(e => console.error('maintenance failed', e)));
  },

  async fetch(req, env) {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const origin = allowedOrigin(req, env, url);

    // 健康檢查：架設後打開 /health 可以確認伺服器、資料庫、Firebase 設定都正常
    if (url.pathname === '/health') {
      let firebaseProjectId = null, database = false;
      try { firebaseProjectId = await fbProjectId(env); } catch { }
      try { await new Store(env).get('settings/game'); database = true; } catch { }
      return json({ ok: true, mode: env.AUTH_MODE === 'dev' ? 'dev' : 'production', database, setupCodeSet: !!env.SETUP_CODE, googleLogin: !!firebaseProjectId }, 200, origin);
    }

    // 本機模擬專用：查看某場對戰寫進資料庫的紀錄
    if (parts[0] === 'dev' && parts[1] === 'record' && env.AUTH_MODE === 'dev') {
      const stub = env.BATTLE.get(env.BATTLE.idFromName(parts[2] || ''));
      return json(await stub.devRecord(), 200, origin);
    }

    if (parts[0] === 'api') {
      const cors = origin ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE', vary: 'origin' } : {};
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      // 瀏覽器送來的跨站請求，來源不在允許清單就拒絕
      if (req.headers.get('origin') && !origin) return json({ error: '來源網站不在允許清單' }, 403);
      return handleApi(req, env, url, cors);
    }

    if (parts[0] !== 'ws' || (parts[1] !== 'lobby' && parts[1] !== 'battle') || !parts[2]) return json({ error: 'not found' }, 404, origin);
    if (req.headers.get('upgrade') !== 'websocket') return json({ error: '需要 WebSocket 連線' }, 426, origin);
    // 只接受學校網站來的連線（防止其他網站冒用學生的登入）
    if (!origin) return json({ error: '來源網站不在允許清單' }, 403);

    // 登入憑證放在網址的 token 參數（瀏覽器的 WebSocket 不能自訂標頭）
    const user = await currentUser(new Store(env), url.searchParams.get('token') || '');
    if (!user) return json({ error: '登入已過期，請重新登入' }, 401, origin);
    if (user.mustChange) return json({ error: '請先設定自己的密碼' }, 403, origin);

    if (parts[1] === 'lobby') {
      const code = parts[2];
      if (!/^\d{6}$/.test(code)) return json({ error: '教室編號是 6 位數字' }, 400, origin);
      if (user.role !== 'student') return json({ error: '只有學生可以進入對戰大廳' }, 403, origin);
      const h = new Headers(req.headers);
      h.set('x-xueba-user', encodeURIComponent(JSON.stringify(playerOf(user))));
      const stub = env.LOBBY.get(env.LOBBY.idFromName(code));
      return stub.fetch(new Request(req.url, { headers: h }));
    }

    const battleId = parts[2];
    if (!/^[0-9a-f-]{36}$/.test(battleId)) return json({ error: '對戰編號錯誤' }, 400, origin);
    const h = new Headers(req.headers); h.set('x-xueba-user', encodeURIComponent(JSON.stringify({ uid: user.uid })));
    const stub = env.BATTLE.get(env.BATTLE.idFromName(battleId));
    return stub.fetch(new Request(req.url, { headers: h }));
  },
};
