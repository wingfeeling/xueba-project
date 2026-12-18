// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 對戰畫面元件
// 卡牌、玩家面板、特效動畫、答案公布、賽後回顧
// 學生的畫面只顯示等級與血條，不顯示血量、攻擊力、防禦力、傷害的數字
// ─────────────────────────────────────────────────────────────
import { esc } from './data.js';
import { imgUrl } from './net.js';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const rand = n => Math.floor(Math.random() * n);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const TYPE = {
  atk: { ch: '攻', name: '攻擊' },
  def: { ch: '防', name: '防禦' },
  skl: { ch: '技', name: '技能' },
};

export const SKILLS = {
  draw: { name: '增援', icon: '🃏', desc: s => `下回合手牌上限 +${s >= 4 ? 2 : 1}` },
  jam: { name: '干擾', icon: '🌀', desc: s => `對手下回合手牌上限 −${s >= 4 ? 2 : 1}` },
  heal: { name: '治癒', icon: '💚', desc: s => `下回合回復血量（${s}★，星級越高回越多）` },
  power: { name: '強化', icon: '🔥', desc: s => `下回合攻擊提升（${s}★，星級越高越強）` },
};

export function excerpt(t, n = 26) {
  t = String(t || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

// ── 題目的圖 ──
/** 一張圖；zoom=true 時點一下放大 */
export function figHTML(h, cls = '', zoom = true) {
  return h ? `<img class="fig ${cls}" src="${esc(imgUrl(h))}" alt="圖" loading="lazy" decoding="async"${zoom ? ` data-zoom="${esc(h)}"` : ''}>` : '';
}
/** 選項內容：有圖先放圖，再放文字 */
export function optBodyHTML(text, h, zoom = false) {
  return `${h ? figHTML(h, 'opt-fig', zoom) : ''}${text ? `<span class="ot">${esc(text)}</span>` : ''}`;
}
const hasFig = q => !!(q && (q.img || (q.optImg || []).some(Boolean)));
/** 放大看圖（點任何有 data-zoom 的東西；選項按鈕裡的圖要點右上角的 🔍，避免和作答搞混） */
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const z = e.target.closest?.('[data-zoom]');
    if (!z) return;
    e.preventDefault(); e.stopPropagation();
    const box = document.createElement('div');
    box.className = 'fig-zoom';
    box.innerHTML = `<img src="${esc(imgUrl(z.dataset.zoom))}" alt="放大的圖"><span>點一下關閉</span>`;
    box.onclick = ev => { ev.stopPropagation(); box.remove(); };
    document.body.appendChild(box);
  }, true);
}

/** played：'ok' 答對（發亮）、'ng' 答錯（灰階），這回合已經答過、移到手牌最前面的牌；fresh：剛答完，播一下動畫 */
export function cardHTML(c, { idx = '', disabled = false, big = false, played = '', fresh = false } = {}) {
  const stars = '★'.repeat(c.star) + '<i>' + '★'.repeat(5 - c.star) + '</i>';
  const foot = c.type === 'atk' ? `⚔ 攻擊 ${c.star}★`
    : c.type === 'def' ? `🛡 防禦 ${c.star}★`
      : `${SKILLS[c.skill].icon} ${SKILLS[c.skill].name}`;
  const pl = played ? ` played ${played === 'ok' ? 'ok' : 'ng'}${fresh ? ' fresh' : ''}` : '';
  const tip = played ? (played === 'ok' ? '答對了：回合結束時發動' : '答錯了：這張牌不會發動') : c.type === 'skl' ? SKILLS[c.skill].desc(c.star) : TYPE[c.type].name + '卡';
  return `<button class="card t-${c.type} s${c.star}${disabled ? ' disabled' : ''}${big ? ' big' : ''}${pl}" data-idx="${idx}" type="button" title="${esc(tip)}"${played ? ' tabindex="-1"' : ''}>
    ${played ? `<span class="c-mark">${played === 'ok' ? '✔' : '✘'}</span>` : ''}
    <span class="c-type">${TYPE[c.type].ch}</span>
    <span class="c-star">${stars}</span>
    <span class="c-glyph">${c.type === 'atk' ? '⚔' : c.type === 'def' ? '🛡' : SKILLS[c.skill].icon}</span>
    <span class="c-text">${hasFig(c.q) ? '🖼 ' : ''}${esc(excerpt(c.q.text, big ? 60 : 26))}</span>
    <span class="c-foot">${foot}</span>
  </button>`;
}

function hueOf(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
/** 頭像：有 Gmail 照片就用照片，沒有就用名字的一個字 */
export function avatarHTML(name, cls = '', photo = '') {
  const n = String(name || '?');
  const ch = n.includes('○') ? [...n].pop() : [...n][0] || '?';
  const img = /^https:\/\//.test(photo || '') ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : '';
  return `<div class="avatar ${cls}" style="--h:${hueOf(n)}"><span>${esc(ch)}</span>${img}</div>`;
}
/** 等級標籤：⚔ 攻擊 Lv.8 */
export function levelHTML(kind, lv) {
  const t = { atk: ['⚔', '攻擊'], def: ['🛡', '防禦'], hp: ['❤', '血量'] }[kind];
  return `<span class="lv ${kind}">${t[0]} ${t[1]} <b>Lv.${lv || 1}</b></span>`;
}

/** 玩家面板（不顯示班級、學號）。p 需要：name, photo, hpPct, hpLv, atkLv, defLv, defStar, cur, next；handCount 為手牌張數 */
export function panelHTML(p, { active, top, handCount, tag = '', status = '' }) {
  const pct = clamp(Number(p.hpPct) || 0, 0, 100);
  const chips = [];
  if (p.defStar) chips.push(`<span class="eff def">🛡 防禦 ${p.defStar}★ 生效中</span>`);
  if (p.cur?.atkBuff) chips.push('<span class="eff pow">🔥 攻擊強化中</span>');
  if (p.next?.handDelta > 0) chips.push(`<span class="eff skl">🃏 下回合手牌 +${p.next.handDelta}</span>`);
  if (p.next?.handDelta < 0) chips.push(`<span class="eff bad">🌀 下回合手牌 ${p.next.handDelta}</span>`);
  if (p.next?.heal) chips.push('<span class="eff heal">💚 下回合回復血量</span>');
  if (p.next?.atkBuff) chips.push('<span class="eff pow">🔥 下回合攻擊提升</span>');
  return `
    <div class="p-row ${active ? 'active' : ''}">
      ${avatarHTML(p.name, p.defStar ? 'shielded' : '', p.photo)}
      <div class="p-info">
        <div class="p-name"><span class="nm">${esc(p.name)}</span> <small>${tag}</small>${status}</div>
        <div class="hpbar ${pct < 25 ? 'low' : ''}" title="血量"><div class="hp-fill" style="width:${pct}%"></div></div>
        <div class="p-stats">${levelHTML('hp', p.hpLv)}${levelHTML('atk', p.atkLv)}${levelHTML('def', p.defLv)}<span class="st">🂠 手牌 ${handCount}</span></div>
        <div class="effs">${chips.join('')}</div>
      </div>
      ${top ? `<div class="backs">${Array.from({ length: handCount }, () => '<i></i>').join('')}</div>` : ''}
    </div>`;
}

/**
 * 手牌大小自動調整：依手牌區的寬高與張數，算出最大的卡牌尺寸（必要時排成兩排），
 * 電腦和手機都不用捲動就能看到全部手牌。
 */
export function fitHand(root) {
  const wrap = root.querySelector('.hand-wrap'), hand = root.querySelector('.hand');
  if (!wrap || !hand) return;
  const n = hand.children.length || 1;
  const W = wrap.clientWidth - 8, H = wrap.clientHeight - 14;
  if (W <= 0 || H <= 0) return;
  const gap = 8, ratio = 168 / 118;
  let best = 0, bestCols = n;
  for (let cols = n; cols >= Math.ceil(n / 3); cols--) {
    const rows = Math.ceil(n / cols);
    const w = Math.min((W - gap * (cols - 1)) / cols, ((H - gap * (rows - 1)) / rows) / ratio);
    if (w > best + 0.5) { best = w; bestCols = cols; }
  }
  const w = clamp(best, 56, 132);
  hand.style.setProperty('--cw', w.toFixed(1) + 'px');
  hand.style.maxWidth = (bestCols * (w + gap)) + 'px';
}

/** 對戰畫面骨架 */
export function battleShellHTML({ roomName, roomCode, modeLabel }) {
  return `
  <div class="battle">
    <div class="b-head">
      <div class="b-room">🏟 ${esc(roomName)} <span class="chip">#${esc(roomCode)}</span> <span class="chip ghost">${esc(modeLabel)}</span></div>
      <button class="btn ghost sm" data-act="quit">離開對戰</button>
    </div>
    <div class="pl top"></div>
    <div class="arena">
      <div class="turn-info"><div class="turn-no"></div><div class="turn-who"></div></div>
      <div class="timer"><svg viewBox="0 0 100 100"><circle class="tr-bg" cx="50" cy="50" r="44"/><circle class="tr-fg" cx="50" cy="50" r="44"/></svg><b></b></div>
      <div class="stage"></div>
      <ul class="blog"></ul>
    </div>
    <div class="pl bottom"></div>
    <div class="hand-wrap"><div class="hand"></div></div>
    <div class="b-ctrl">
      <div class="hint"></div>
      <button class="btn primary end-turn" data-act="end">回合結束 ▶</button>
    </div>
    <div class="fx"></div>
    <div class="qlayer"></div>
  </div>`;
}

/** 計時圈 */
export function setTimerUI(root, remain, total) {
  const el = root.querySelector('.timer'); if (!el) return;
  const frac = clamp(remain / total, 0, 1);
  el.querySelector('.tr-fg').style.strokeDashoffset = String(276.5 * (1 - frac));
  el.querySelector('b').textContent = Math.ceil(Math.max(0, remain));
  el.classList.toggle('warn', remain <= 20 && remain > 10);
  el.classList.toggle('danger', remain <= 10);
  const qt = root.querySelector('.q-timer');
  if (qt) qt.textContent = `⏱ ${Math.ceil(Math.max(0, remain))} 秒`;
}

// ── 題目回顧（回合結束公布＋賽後回顧共用）──
// h: { turnNo, type, star, skill, chosen, timeout, q:{text, options, answer, explain} }；chooser：「你選」或「對手選」
export function reviewItemHTML(h, n, chooser = '你選') {
  const q = h.q, ok = !h.timeout && h.chosen === q.answer;
  const status = h.timeout ? '<span class="rv-st to">⏰ 未作答</span>' : ok ? '<span class="rv-st ok">✔ 答對</span>' : '<span class="rv-st ng">✘ 答錯</span>';
  const kind = h.type === 'skl' ? `${SKILLS[h.skill].icon} ${SKILLS[h.skill].name}` : TYPE[h.type].name;
  return `<li class="rv-item ${h.timeout ? 'rv-to' : ok ? 'rv-ok' : 'rv-ng'}">
    <div class="rv-head"><span class="rv-n">${n}</span><span class="rv-kind t-${h.type}">${TYPE[h.type].ch}</span><span class="rv-meta">${kind}・${'★'.repeat(h.star)}・第 ${h.turnNo} 回合</span>${status}</div>
    <div class="rv-q">${esc(q.text)}</div>
    ${q.img ? `<div class="rv-fig">${figHTML(q.img)}</div>` : ''}
    <ul class="rv-opts">${q.options.map((o, k) => `<li class="${k === q.answer ? 'right' : ''}${k === h.chosen && k !== q.answer ? ' wrong' : ''}"><b>${'ABCD'[k]}</b><span class="ob">${optBodyHTML(o, (q.optImg || [])[k], true)}</span>${k === q.answer ? '<em>正確答案</em>' : ''}${k === h.chosen ? `<em class="mine">${chooser}</em>` : ''}</li>`).join('')}</ul>
    ${q.explain ? `<div class="rv-ex">💡 ${esc(q.explain)}</div>` : ''}
  </li>`;
}

/**
 * 回合結束公布答案，secs 秒後自動關閉。isAlive() 回傳 false 時提早結束
 * groups：[{ name, items, chooser }]（雙方同時作答時，一人一欄）；舊的單人寫法 { name, items, chooser } 也可以
 */
export function showReveal(layer, { turnNo, name, items, secs, chooser, groups, isAlive = () => true }) {
  groups = groups || [{ name, items, chooser }];
  const nOk = list => list.filter(h => !h.timeout && h.chosen === h.q.answer).length;
  return new Promise(res => {
    layer.innerHTML = `
      <div class="reveal">
        <div class="rvl-top">
          <div><div class="rvl-title">📖 第 ${turnNo} 回合・答案公布</div><div class="rvl-sub">${groups.map(g => `${esc(g.name)} 答對 <b>${nOk(g.items)}</b> / ${g.items.length} 題`).join('　')}</div></div>
          <div class="rvl-count"><b>${Math.ceil(secs)}</b><span>秒</span></div>
        </div>
        <div class="rvl-bar"><i style="animation-duration:${secs}s"></i></div>
        <div class="rvl-groups${groups.length > 1 ? ' two' : ''}">${groups.map(g => `
          <section class="rvl-group">${groups.length > 1 ? `<h4>${esc(g.name)}</h4>` : ''}
            ${g.items.length ? `<ol class="rv-list">${g.items.map((h, k) => reviewItemHTML(h, k + 1, g.chooser)).join('')}</ol>` : '<p class="empty">這回合沒有作答</p>'}
          </section>`).join('')}</div>
      </div>`;
    layer.classList.add('open');
    const t0 = Date.now(), cnt = layer.querySelector('.rvl-count b');
    const iv = setInterval(() => {
      if (!isAlive()) { clearInterval(iv); return res(); }
      const left = Math.ceil(secs - (Date.now() - t0) / 1000);
      if (cnt) cnt.textContent = Math.max(0, left);
      if (left <= 0) { clearInterval(iv); layer.classList.remove('open'); layer.innerHTML = ''; res(); }
    }, 200);
  });
}

/**
 * 結算畫面＋賽後回顧
 * o: { win, title, sub, stats:[[數字,標籤]…], history, players:[{name}], startPi, showPlayerTabs, chooserFor(pi), onAgain, onBack, againLabel }
 */
export function showResult(layer, o) {
  const resultHTML = `
    <div class="result ${o.win ? 'win' : 'lose'}">
      <div class="r-title">${o.title}</div>
      <div class="r-sub">${esc(o.sub)}</div>
      <div class="r-stats">${o.stats.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>
      ${o.gain ? `<div class="r-gain"><span>⭐ 經驗值 <b>+${o.gain.exp}</b></span><span>💠 精元值 <b>+${o.gain.ess}</b></span></div>` : ''}
      <button class="btn review-btn" data-r="review">📖 查看本場題目與答案</button>
      <div class="r-btns">${o.onAgain ? `<button class="btn primary" data-r="again">${o.againLabel || '再戰一場'}</button>` : ''}<button class="btn ghost" data-r="back">返回教室</button></div>
    </div>`;
  const bindResult = () => {
    layer.innerHTML = resultHTML; layer.classList.add('open');
    const again = layer.querySelector('[data-r="again"]'); if (again) again.onclick = () => o.onAgain();
    layer.querySelector('[data-r="back"]').onclick = () => o.onBack();
    layer.querySelector('[data-r="review"]').onclick = () => showReview(o.startPi, 'all');
  };
  const showReview = (pi, filter) => {
    const mine = o.history.filter(h => h.pi === pi);
    const isOk = h => !h.timeout && h.chosen === h.q.answer;
    const list = mine.filter(h => filter === 'all' || (filter === 'ok' ? isOk(h) : !isOk(h)));
    const nOk = mine.filter(isOk).length;
    layer.innerHTML = `
      <div class="review">
        <div class="rvw-top">
          <div class="rvl-title">📖 本場題目回顧</div>
          <button class="btn ghost sm" data-r="close">← 返回結算</button>
        </div>
        ${o.showPlayerTabs ? `<div class="rvw-tabs pl-tabs">${o.players.map((p, i) => `<button class="tab ${i === pi ? 'on' : ''}" data-pi="${i}">${esc(p.name)}</button>`).join('')}</div>` : ''}
        <div class="rvw-sum">${esc(o.players[pi].name)} 共作答 <b>${mine.length}</b> 題，答對 <b class="ok">${nOk}</b> 題，答錯 <b class="ng">${mine.length - nOk}</b> 題${mine.length ? `，正確率 <b>${Math.round(nOk / mine.length * 100)}%</b>` : ''}</div>
        <div class="rvw-tabs">${[['all', '全部'], ['ok', '答對'], ['ng', '答錯']].map(([k, t]) => `<button class="tab ${k === filter ? 'on' : ''}" data-f="${k}">${t}</button>`).join('')}</div>
        ${list.length ? `<ol class="rv-list">${list.map(h => reviewItemHTML(h, mine.indexOf(h) + 1, o.chooserFor(pi))).join('')}</ol>` : '<p class="empty">這裡沒有題目。</p>'}
      </div>`;
    layer.querySelector('[data-r="close"]').onclick = bindResult;
    layer.querySelectorAll('[data-f]').forEach(b => b.onclick = () => showReview(pi, b.dataset.f));
    layer.querySelectorAll('[data-pi]').forEach(b => b.onclick = () => showReview(Number(b.dataset.pi), filter));
  };
  bindResult();
}

// ── 特效 ──
export function makeFx(root) {
  const B = root.querySelector('.battle');
  const fx = () => root.querySelector('.fx');
  function centerOf(i) {
    const el = root.querySelector(`.pl[data-p="${i}"] .avatar`);
    const br = B.getBoundingClientRect();
    if (!el) return { x: br.width / 2, y: br.height / 2 };
    const r = el.getBoundingClientRect();
    return { x: r.left - br.left + r.width / 2, y: r.top - br.top + r.height / 2 };
  }
  function addFx(cls, x, y, html = '') {
    const el = document.createElement('div'); el.className = 'fxel ' + cls;
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.innerHTML = html;
    fx().appendChild(el); return el;
  }
  function floatNum(i, text, cls) {
    const c = centerOf(i);
    const el = addFx('float-num ' + cls, Math.max(c.x + 40, 90), c.y - 20, text);
    setTimeout(() => el.remove(), 1600);
  }
  function hitPanel(i, cls = 'hit') {
    const el = root.querySelector(`.pl[data-p="${i}"]`); if (!el) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 700);
  }
  function banner(t, s) {
    const el = document.createElement('div'); el.className = 'turn-banner';
    el.innerHTML = `<b>${esc(t)}</b><span>${esc(s)}</span>`;
    fx().appendChild(el); setTimeout(() => el.remove(), 1700);
  }
  function toastIn(t) {
    const el = document.createElement('div'); el.className = 'b-toast'; el.textContent = t;
    fx().appendChild(el); setTimeout(() => el.remove(), 1600);
  }
  /** hit：'hit' 命中、'crit' 重擊、'blocked' 完全擋下；shielded：對方有防禦 */
  async function attack(from, to, star, hit, shielded) {
    const a = centerOf(from), b = centerOf(to);
    const size = 26 + star * 8;
    const n = Math.min(star, 3);
    for (let k = 0; k < n; k++) {
      const orb = addFx('proj', a.x, a.y);
      orb.style.setProperty('--s', size + 'px');
      orb.animate([
        { transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: .15 },
        { transform: `translate(calc(-50% + ${b.x - a.x}px), calc(-50% + ${b.y - a.y}px)) scale(1.1)`, opacity: 1 },
      ], { duration: 480, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'forwards' });
      setTimeout(() => orb.remove(), 520);
      await sleep(130);
    }
    await sleep(360);
    const burst = addFx('burst', b.x, b.y); burst.style.setProperty('--s', (80 + star * 22) + 'px');
    setTimeout(() => burst.remove(), 700);
    for (let k = 0; k < star; k++) {
      const sl = addFx('slash', b.x, b.y);
      sl.style.setProperty('--r', (-35 + k * 28 + rand(10)) + 'deg');
      sl.style.animationDelay = (k * 70) + 'ms';
      setTimeout(() => sl.remove(), 700 + k * 70);
    }
    if (shielded) {
      const sh = addFx('shield-break', b.x, b.y); setTimeout(() => sh.remove(), 800);
      if (hit !== 'blocked') setTimeout(() => floatNum(to, '🛡 減傷', 'blk'), 150);
    }
    hitPanel(to, 'hit');
    B.classList.remove('flash'); void B.offsetWidth; B.classList.add('flash');
    if (star >= 4) { B.classList.remove('quake'); void B.offsetWidth; B.classList.add('quake'); }
    floatNum(to, hit === 'blocked' ? '擋下了！' : hit === 'crit' ? '重擊！' : '命中！', hit === 'blocked' ? 'blk big' : hit === 'crit' ? 'dmg crit' : 'dmg');
    await sleep(650);
  }
  async function shield(i, star) {
    const c = centerOf(i);
    const el = addFx('shield-fx', c.x, c.y, `<svg viewBox="0 0 200 200"><polygon points="100,8 180,54 180,146 100,192 20,146 20,54"/><polygon class="in" points="100,34 157,67 157,133 100,166 43,133 43,67"/></svg><b>防禦 ×${star}</b>`);
    el.style.setProperty('--s', (120 + star * 14) + 'px');
    hitPanel(i, 'guard');
    await sleep(1100); el.remove();
  }
  async function skill(i, kind, star) {
    const c = centerOf(i);
    const el = addFx('magic ' + kind, c.x, c.y, `
      <svg viewBox="0 0 200 200">
        <circle cx="100" cy="100" r="92" class="r1"/><circle cx="100" cy="100" r="74" class="r2"/>
        <polygon points="100,18 171,141 29,141" class="tri"/><polygon points="100,182 29,59 171,59" class="tri"/>
        <text x="100" y="12" class="rune">✦ 學 ✦ 霸 ✦</text>
      </svg><b>${SKILLS[kind].icon}</b><em>${SKILLS[kind].name}</em>`);
    el.style.setProperty('--s', (130 + star * 12) + 'px');
    for (let k = 0; k < 12; k++) {
      const sp = addFx('spark ' + kind, c.x + rand(120) - 60, c.y + rand(40));
      sp.style.animationDelay = (rand(500)) + 'ms';
      setTimeout(() => sp.remove(), 1700);
    }
    if (kind === 'jam') hitPanel(i, 'dizzy');
    await sleep(1300); el.remove();
  }
  function heal(i) {
    const c = centerOf(i);
    for (let k = 0; k < 14; k++) {
      const sp = addFx('spark heal', c.x + rand(100) - 50, c.y + rand(30));
      sp.style.animationDelay = rand(400) + 'ms';
      setTimeout(() => sp.remove(), 1600);
    }
    floatNum(i, '回復！', 'heal');
  }
  async function miss(c) {
    const st = root.querySelector('.stage');
    st.innerHTML = `<div class="miss-card">${cardHTML(c, { big: true })}<div class="miss-x">MISS</div></div>`;
    await sleep(1000); st.innerHTML = '';
  }
  function confetti() {
    const colors = ['#ffb703', '#ef476f', '#118ab2', '#8e6cf0', '#06d6a0'];
    for (let k = 0; k < 70; k++) {
      const el = addFx('confetti', rand(B.clientWidth), -20);
      el.style.background = colors[k % colors.length];
      el.style.setProperty('--dx', (rand(200) - 100) + 'px');
      el.style.animationDuration = (1.8 + Math.random() * 1.6) + 's';
      el.style.animationDelay = rand(600) + 'ms';
      setTimeout(() => el.remove(), 4200);
    }
  }
  return { B, attack, shield, skill, heal, miss, confetti, banner, toastIn, hitPanel, floatNum };
}
