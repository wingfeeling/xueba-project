// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 網站設定
// 在 GitHub 網頁上直接編輯這個檔案、按 Commit changes，Cloudflare 會自動重新部署。
//
// firebase 四個值都空白：試玩模式（資料只存在這台電腦的瀏覽器）
// 填好 firebase：正式模式（學校 Google 帳號登入、資料存在 Cloudflare D1、可以連線對戰）
// Firebase 只用來登入；伺服器也會讀這裡的 projectId 來驗證登入。
// ─────────────────────────────────────────────────────────────
window.XUEBA_CONFIG = {
  // Firebase 主控台 › 專案設定（齒輪）› 一般 › 你的應用程式 › SDK 設定和配置
  // 這組值本來就會公開在網頁上，不是密碼
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    appId: '',
  },
  // 只讓學校網域的 Google 帳號登入，例如 'abc.tp.edu.tw'（留空則不限制）
  schoolDomain: '',
};
