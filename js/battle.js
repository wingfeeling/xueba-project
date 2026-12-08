// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 題目視窗（點卡牌後跳出的四選一）
// 對戰的規則與判分都在伺服器；畫面元件與特效在 battle-ui.js
// ─────────────────────────────────────────────────────────────
import { esc } from './data.js';
import { SKILLS, cardHTML, figHTML, optBodyHTML } from './battle-ui.js';

export { TYPE, SKILLS, cardHTML, avatarHTML, excerpt, figHTML, optBodyHTML } from './battle-ui.js';

/** 題目視窗：答對會發生什麼只用文字描述，不顯示數值 */
export function questionHTML(c, p) {
  const eff = c.type === 'atk' ? `答對：發動 ${c.star}★ 攻擊${p?.cur?.atkBuff ? '（強化中）' : ''}，星級越高威力越大`
    : c.type === 'def' ? `答對：架起 ${c.star}★ 防禦，減少對手下一次攻擊的傷害`
      : `答對：${SKILLS[c.skill].desc(c.star)}`;
  const oi = c.q.optImg || [];
  return `
    <div class="qmodal t-${c.type}">
      <div class="q-card">${cardHTML(c, { big: true })}
        <div class="q-effect">${eff}</div>
      </div>
      <div class="q-body">
        <div class="q-meta"><span class="chip">${esc(c.q.subject || '題目')}</span><span class="chip star">${'★'.repeat(c.star)}</span><span class="q-timer"></span></div>
        <div class="q-text">${esc(c.q.text)}</div>
        ${c.q.img ? `<div class="q-fig">${figHTML(c.q.img)}<small>點圖可以放大</small></div>` : ''}
        <div class="q-opts${oi.some(Boolean) ? ' pics' : ''}">${c.q.options.map((o, k) => `<button class="opt" data-k="${k}"><b>${'ABCD'[k]}</b><span class="ob">${optBodyHTML(o, oi[k])}</span>${oi[k] ? `<i class="zoom" data-zoom="${esc(oi[k])}" title="放大">🔍</i>` : ''}</button>`).join('')}</div>
        <div class="q-explain"></div>
        <button class="btn ghost sm q-cancel">先不出這張</button>
      </div>
    </div>`;
}

/** 在題目視窗標出對錯 */
export function markAnswer(layer, k, answer, explain, timeout) {
  layer.querySelector('.q-cancel')?.remove();
  const ok = k === answer;
  layer.querySelectorAll('.opt').forEach((b, j) => {
    b.disabled = true;
    if (j === answer) b.classList.add('right');
    else if (j === k) b.classList.add('wrong');
  });
  const ex = layer.querySelector('.q-explain');
  if (ex) ex.innerHTML = timeout ? '⏰ 時間到，未作答' : ok ? `<b class="ok">✔ 答對了！</b> ${esc(explain || '')}` : `<b class="ng">✘ 答錯了</b> 正確答案是 ${'ABCD'[answer]}。${esc(explain || '')}`;
}
