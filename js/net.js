// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 與伺服器連線：登入、資料 API、WebSocket
// ─────────────────────────────────────────────────────────────
import { CONFIG, CLOUD } from './config.js';
import { sess } from './store.js';

export const onlineEnabled = () => CLOUD;

let fb = null;
async function firebaseAuth() {
  if (fb) return fb;
  const v = '10.12.2';
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`);
  const A = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`);
  const app = initializeApp(CONFIG.firebase);
  fb = { A, auth: A.getAuth(app) };
  await new Promise(r => { const off = A.onAuthStateChanged(fb.auth, () => { off(); r(); }); });
  return fb;
}

/** 用學校 Google 帳號登入（要在按鈕點擊時呼叫，瀏覽器才不會擋掉登入視窗） */
export async function signInGoogle() {
  const { A, auth } = await firebaseAuth();
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account', ...(CONFIG.schoolDomain ? { hd: CONFIG.schoolDomain } : {}) });
  await A.signInWithPopup(auth, provider);
}
/** 本機模擬：用 dev:學號 / dev:admin / dev:teacher 當登入憑證 */
export function signInDev(id) { sess.setItem('xueba_dev_token', 'dev:' + id); }

export async function signOutAll() {
  sess.removeItem('xueba_dev_token');
  if (CONFIG.authMode !== 'dev' && CONFIG.firebase.apiKey) { try { const { A, auth } = await firebaseAuth(); await A.signOut(auth); } catch { } }
}

/** 取得登入憑證 */
export async function getToken() {
  if (CONFIG.authMode === 'dev') {
    const t = sess.getItem('xueba_dev_token');
    if (!t) throw new Error('請重新登入');
    return t;
  }
  const { auth } = await firebaseAuth();
  if (!auth.currentUser) throw new Error('登入已過期，請重新登入');
  return auth.currentUser.getIdToken();
}

const baseUrl = () => (CONFIG.serverUrl === 'same-origin' ? location.origin : CONFIG.serverUrl).replace(/\/$/, '');

/** 呼叫資料 API；失敗時丟出含中文說明的錯誤（err.status 是 HTTP 狀態碼） */
export async function api(method, path, body) {
  const token = await getToken();
  let r;
  try {
    r = await fetch(`${baseUrl()}/api/${path}`, {
      method, headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw Object.assign(new Error('連不上伺服器，請檢查網路'), { status: 0 }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `伺服器錯誤（${r.status}）`), { status: r.status });
  return j;
}

/**
 * 建立 WebSocket 連線。onMessage(msg)、onStatus('open'|'closed'|'retrying'|'failed', info)
 * reconnect=true 時斷線會自動重連（對戰中網路不穩也不會直接輸掉）
 */
export function connect(path, user, { onMessage, onStatus = () => { }, reconnect = false }) {
  let ws = null, closedByMe = false, tries = 0, ping = null;
  const base = baseUrl().replace(/^http/, 'ws');
  const open = async () => {
    let token;
    try { token = await getToken(); }
    catch (e) { onStatus('failed', '登入失敗：' + (e.message || e)); return; }
    if (closedByMe) return;
    ws = new WebSocket(`${base}${path}?token=${encodeURIComponent(token)}`);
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
