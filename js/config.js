// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 讀取網站設定（設定值寫在網站根目錄的 site-config.js）
// ─────────────────────────────────────────────────────────────
const raw = (typeof window !== 'undefined' && window.XUEBA_CONFIG) || {};

export const CONFIG = {
  firebase: { apiKey: '', authDomain: '', projectId: '', appId: '', ...(raw.firebase || {}) },
  // 伺服器網址：網站和伺服器部署在一起（同一個網址）時用 'same-origin'
  serverUrl: raw.serverUrl || 'same-origin',
  // 'firebase'：正式環境；'dev'：本機模擬測試（Gmail 登入改成輸入信箱）
  authMode: 'firebase',
};

// 本機測試：網址加上 ?auth=dev（只在 localhost 生效）
try {
  const q = new URLSearchParams(location.search);
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    if (q.get('server')) CONFIG.serverUrl = q.get('server');
    if (q.get('auth') === 'dev') CONFIG.authMode = 'dev';
  }
} catch { }

/** 有沒有開啟 Gmail 登入（site-config.js 填了 Firebase 設定） */
export const GOOGLE = CONFIG.authMode === 'dev' || !!(CONFIG.firebase.apiKey && CONFIG.firebase.projectId);
