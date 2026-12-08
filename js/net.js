// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 與伺服器連線：登入憑證、資料 API、WebSocket、Gmail 登入
// ─────────────────────────────────────────────────────────────
import { CONFIG } from './config.js';
import { local, sess } from './store.js';

const KEY = 'xueba_token';

// ── 登入憑證：勾「記住我」存在這台電腦，沒勾的話關掉瀏覽器就登出 ──
export const token = {
  get() { return sess.getItem(KEY) || local.getItem(KEY) || ''; },
  set(t, remember) {
    sess.removeItem(KEY); local.removeItem(KEY);
    if (t) (remember ? local : sess).setItem(KEY, t);
  },
  /** 換一組新的憑證（改密碼後），保持原本記住或不記住 */
  replace(t) { const remember = !!local.getItem(KEY); this.set(t, remember); },
};

const baseUrl = () => (CONFIG.serverUrl === 'same-origin' ? location.origin : CONFIG.serverUrl).replace(/\/$/, '');
/** 題目的圖的網址（h 是圖的 SHA-256） */
export const imgUrl = h => `${baseUrl()}/api/img/${h}`;

/** 呼叫資料 API；失敗時丟出含中文說明的錯誤（err.status 是 HTTP 狀態碼） */
export async function api(method, path, body) {
  const t = token.get();
  let r;
  try {
    r = await fetch(`${baseUrl()}/api/${path}`, {
      method, headers: { ...(t ? { authorization: 'Bearer ' + t } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw Object.assign(new Error('連不上伺服器，請檢查網路'), { status: 0 }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `伺服器錯誤（${r.status}）`), { status: r.status });
  return j;
}

// ── Gmail 登入（Firebase 只用來跳出 Google 登入視窗，拿到憑證就登出 Firebase）──
let fb = null;
async function firebaseAuth() {
  if (fb) return fb;
  const v = '10.12.2';
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`);
  const A = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`);
  const app = initializeApp(CONFIG.firebase);
  fb = { A, auth: A.getAuth(app) };
  return fb;
}

/** 跳出 Google 登入視窗，回傳 Google 的 ID Token（要在按鈕點擊時呼叫，瀏覽器才不會擋掉視窗） */
export async function googleIdToken() {
  if (CONFIG.authMode === 'dev') {
    const email = prompt('本機模擬：輸入 Gmail 信箱');
    if (!email) throw Object.assign(new Error('取消'), { code: 'popup-closed' });
    return 'dev:' + email.trim();
  }
  const { A, auth } = await firebaseAuth();
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await A.signInWithPopup(auth, provider);
    return await cred.user.getIdToken();
  } catch (err) {
    const c = err.code || '';
    if (/popup-closed|cancelled-popup/.test(c)) throw Object.assign(new Error('取消'), { code: 'popup-closed' });
    if (/popup-blocked/.test(c)) throw new Error('瀏覽器擋住了登入視窗，請允許這個網站開啟彈出視窗後再試一次');
    if (/unauthorized-domain/.test(c)) throw new Error('這個網址還沒加入 Firebase 的「授權網域」，請管理者到 Firebase 主控台設定');
    if (/operation-not-allowed/.test(c)) throw new Error('Firebase 還沒開啟 Google 登入，請管理者到 Firebase 主控台設定');
    throw new Error('Google 登入失敗：' + (err.message || err));
  } finally {
    try { await A.signOut(auth); } catch { }
  }
}

/**
 * 建立 WebSocket 連線。onMessage(msg)、onStatus('open'|'closed'|'retrying'|'failed', info)
 * reconnect=true 時斷線會自動重連（對戰中網路不穩也不會直接輸掉）
 */
export function connect(path, { onMessage, onStatus = () => { }, reconnect = false }) {
  let ws = null, closedByMe = false, tries = 0, ping = null;
  const base = baseUrl().replace(/^http/, 'ws');
  const open = () => {
    if (closedByMe) return;
    const t = token.get();
    if (!t) { onStatus('failed', '登入已過期，請重新登入'); return; }
    ws = new WebSocket(`${base}${path}?token=${encodeURIComponent(t)}`);
    ws.onopen = () => {
      tries = 0; onStatus('open');
      clearInterval(ping); ping = setInterval(() => { try { ws.send('ping'); } catch { } }, 25000);   // 心跳由平台自動回應，不計費
    };
    ws.onmessage = e => { if (e.data === 'pong') return; try { onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => {
      clearInterval(ping);
      if (closedByMe) return;
      if (reconnect && tries < 20) { tries++; onStatus('retrying', tries); setTimeout(open, Math.min(8000, 800 * tries)); }
      else onStatus('closed');
    };
  };
  open();
  return {
    send(o) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; },
    close() { closedByMe = true; clearInterval(ping); try { ws?.close(); } catch { } },
  };
}
