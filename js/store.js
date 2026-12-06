// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 安全的瀏覽器儲存
// 有些內嵌預覽環境不允許網頁存資料；這時改存在記憶體（重新整理就會回到示範資料）。
// ─────────────────────────────────────────────────────────────
function make(getStore) {
  let s = null;
  try { s = getStore(); const k = '__xueba_test'; s.setItem(k, '1'); s.removeItem(k); } catch { s = null; }
  const mem = new Map();
  return {
    persistent: !!s,
    getItem: k => { try { return s ? s.getItem(k) : (mem.has(k) ? mem.get(k) : null); } catch { return null; } },
    setItem: (k, v) => { if (s) s.setItem(k, v); else mem.set(k, String(v)); },
    removeItem: k => { try { s ? s.removeItem(k) : mem.delete(k); } catch { } },
  };
}
export const local = make(() => window.localStorage);
export const sess = make(() => window.sessionStorage);
/** 是否在不能下載、不能存資料的沙盒預覽裡 */
export const sandboxed = (() => { try { return self.origin === 'null'; } catch { return true; } })();
