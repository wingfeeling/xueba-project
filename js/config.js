// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 讀取網站設定（設定值寫在網站根目錄的 site-config.js）
// ─────────────────────────────────────────────────────────────
const raw = (typeof window !== 'undefined' && window.XUEBA_CONFIG) || {};

export const CONFIG = {
  firebase: { apiKey: '', authDomain: '', projectId: '', appId: '', ...(raw.firebase || {}) },
  schoolDomain: raw.schoolDomain || '',
  // 伺服器網址：網站和伺服器部署在一起（同一個網址）時用 'same-origin'
  serverUrl: raw.serverUrl || '',
  // 'firebase'：正式環境；'dev'：本機模擬測試（伺服器也要開模擬模式）
  authMode: 'firebase',
};
if (CONFIG.firebase.apiKey && !CONFIG.serverUrl) CONFIG.serverUrl = 'same-origin';

// 本機測試：網址加上 ?server=same-origin&auth=dev（只在 localhost 生效）
try {
  const q = new URLSearchParams(location.search);
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    if (q.get('server')) CONFIG.serverUrl = q.get('server');
    if (q.get('auth') === 'dev') CONFIG.authMode = 'dev';
  }
} catch { }

/** 正式（雲端）模式：資料存在雲端，經過伺服器存取 */
export const CLOUD = !!CONFIG.serverUrl && (CONFIG.authMode === 'dev' || !!CONFIG.firebase.apiKey);
