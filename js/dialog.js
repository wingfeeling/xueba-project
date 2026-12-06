// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 網頁內的確認框與文字框
// （不用瀏覽器內建的 confirm／alert：在某些內嵌預覽環境會被封鎖）
// ─────────────────────────────────────────────────────────────
import { esc } from './data.js';

function overlay(inner) {
  const el = document.createElement('div');
  el.className = 'dlg-back';
  el.innerHTML = `<div class="dlg">${inner}</div>`;
  document.body.appendChild(el);
  return el;
}

/** 確認框，回傳 Promise<boolean> */
export function ask(msg, { ok = '確定', cancel = '取消', danger = false } = {}) {
  return new Promise(res => {
    const el = overlay(`<p class="dlg-msg">${esc(msg)}</p>
      <div class="dlg-btns"><button class="btn ghost" data-v="0">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-v="1">${esc(ok)}</button></div>`);
    const done = v => { el.remove(); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', key);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-v]');
      if (b) done(b.dataset.v === '1'); else if (e.target === el) done(false);
    });
    el.querySelector('[data-v="1"]').focus();
  });
}

/** 無法下載檔案時，改用文字框讓使用者複製 */
export function showText(title, text) {
  const el = overlay(`<h3 class="dlg-title">${esc(title)}</h3>
    <p class="dlg-msg small">這個預覽環境不能直接下載檔案，請全選後複製，貼到記事本或 Excel 另存。</p>
    <textarea class="dlg-text" readonly></textarea>
    <div class="dlg-btns"><button class="btn ghost" data-copy>複製全部</button><button class="btn primary" data-close>關閉</button></div>`);
  const ta = el.querySelector('textarea'); ta.value = text;
  el.querySelector('[data-close]').onclick = () => el.remove();
  el.querySelector('[data-copy]').onclick = async () => {
    ta.select();
    try { await navigator.clipboard.writeText(text); el.querySelector('[data-copy]').textContent = '已複製'; }
    catch { try { document.execCommand('copy'); el.querySelector('[data-copy]').textContent = '已複製'; } catch { } }
  };
}
