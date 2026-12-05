// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 對戰引擎＋對戰畫面
// ─────────────────────────────────────────────────────────────
import * as D from './data.js';

const esc = D.esc;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rand = n => Math.floor(Math.random() * n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const STAR_W = { 1: 30, 2: 27, 3: 21, 4: 14, 5: 8 };   // 抽到各星級的機率權重

export const TYPE = {
  atk: { ch: '攻', name: '攻擊' },
  def: { ch: '防', name: '防禦' },
  skl: { ch: '技', name: '技能' },
};

export const SKILLS = {
  draw: { name: '增援', icon: '🃏', desc: s => `下回合手牌上限 +${s >= 4 ? 2 : 1}` },
  jam: { name: '干擾', icon: '🌀', desc: s => `對手下回合手牌上限 −${s >= 4 ? 2 : 1}` },
  heal: { name: '治癒', icon: '💚', desc: s => `下回合回復「攻擊力×${s}」血量` },
  power: { name: '強化', icon: '🔥', desc: s => `下回合攻擊力 +${s * 10}%` },
};

export function excerpt(t, n = 26) {
  t = String(t || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

export function cardHTML(c, { idx = '', disabled = false, big = false } = {}) {
  const stars = '★'.repeat(c.star) + '<i>' + '★'.repeat(5 - c.star) + '</i>';
  const foot = c.type === 'atk' ? `⚔ 攻擊 ×${c.star}`
    : c.type === 'def' ? `🛡 防禦 ×${c.star}`
      : `${SKILLS[c.skill].icon} ${SKILLS[c.skill].name}`;
  return `<button class="card t-${c.type} s${c.star}${disabled ? ' disabled' : ''}${big ? ' big' : ''}" data-idx="${idx}" type="button" title="${esc(c.type === 'skl' ? SKILLS[c.skill].desc(c.star) : TYPE[c.type].name + '卡')}">
    <span class="c-type">${TYPE[c.type].ch}</span>
    <span class="c-star">${stars}</span>
    <span class="c-glyph">${c.type === 'atk' ? '⚔' : c.type === 'def' ? '🛡' : SKILLS[c.skill].icon}</span>
    <span class="c-text">${esc(excerpt(c.q.text, big ? 60 : 26))}</span>
    <span class="c-foot">${foot}</span>
  </button>`;
}

function hueOf(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
export function avatarHTML(name, cls = '') {
  return `<div class="avatar ${cls}" style="--h:${hueOf(name)}"><span>${esc(String(name || '?').slice(-2, -1) || name[0])}</span></div>`;
}

// ── 主函式 ──────────────────────────────────────────────────
export function startBattle(root, cfg) {
  // cfg: { room, bank, p1:{student,user}, p2:{student,user}, mode:'ai'|'local', onExit, onRematch }
  const S = D.getDB().settings;
  const qs = cfg.bank.questions;
  const starsAvail = [...new Set(qs.map(q => q.star))].sort();
  const battleId = D.uid('battle');
  const usedQ = new Set();
  let turn = 0, turnNo = 0, timer = null, remain = 0, over = false, busy = false, attackUsed = false, destroyed = false;
  let qState = null;          // 目前開啟的題目
  let resolving = false, endQueued = false, revealing = false;
  const logLines = [];
  const history = [];         // 本場所有作答（回合結束公布、賽後回顧用）

  const P = [mkPlayer(cfg.p1, false), mkPlayer(cfg.p2, cfg.mode === 'ai')];
  P.forEach(p => { p.handLimit = S.handSize; refill(p); });

  function mkPlayer(x, ai) {
    const st = D.statsOf(x.student);
    return {
      ...st, maxHp: st.hp, name: x.student.name, studentNo: x.student.studentNo, className: x.student.className,
      user: x.user, ai, hand: [], defStar: 0, handLimit: S.handSize,
      next: { handDelta: 0, heal: 0, atkBuff: 0 }, cur: { atkBuff: 0 },
      answered: 0, correct: 0, dmgDealt: 0,
    };
  }

  // ── 抽牌 ──
  function weighted(pairs) {
    const tot = pairs.reduce((a, p) => a + p[1], 0); let r = Math.random() * tot;
    for (const [v, w] of pairs) { if ((r -= w) < 0) return v; }
    return pairs[pairs.length - 1][0];
  }
  function pickQuestion(star) {
    const pool = qs.filter(q => q.star === star);
    const fresh = pool.filter(q => !usedQ.has(q.id));
    const q = (fresh.length ? fresh : pool)[rand((fresh.length ? fresh : pool).length)];
    usedQ.add(q.id);
    return q;
  }
  function drawCard(forceAtk = false) {
    const type = forceAtk ? 'atk' : weighted([['atk', 42], ['def', 32], ['skl', 26]]);
    const star = weighted(starsAvail.map(s => [s, STAR_W[s]]));
    const c = { uid: D.uid('c'), type, star, q: pickQuestion(star) };
    if (type === 'skl') c.skill = weighted([['draw', 1], ['jam', 1], ['heal', 1], ['power', 1]]);
    return c;
  }
  // 補滿手牌；若手上全是非攻擊牌，最後一張一定是攻擊牌
  function refill(p) {
    const need = p.handLimit - p.hand.length;
    for (let i = 0; i < need; i++) {
      const last = i === need - 1;
      p.hand.push(drawCard(last && !p.hand.some(c => c.type === 'atk')));
    }
    if (p.hand.length && !p.hand.some(c => c.type === 'atk')) p.hand[p.hand.length - 1] = drawCard(true);
  }

  // ── 畫面骨架 ──
  root.innerHTML = `
  <div class="battle">
    <div class="b-head">
      <div class="b-room">🏟 ${esc(cfg.room.name)} <span class="chip">#${esc(cfg.room.code)}</span> <span class="chip ghost">${cfg.mode === 'ai' ? '對戰電腦代打' : '同機雙人'}</span></div>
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
  const $ = s => root.querySelector(s);
  const B = $('.battle');

  B.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'end') return humanEnd();
    if (act === 'quit') return quit();
    const card = e.target.closest('.hand .card');
    if (card) onCardClick(Number(card.dataset.idx), card);
  });

  const viewer = () => (cfg.mode === 'ai' ? 0 : turn);
  const humanTurn = () => !P[turn].ai;

  function panelHTML(i, top) {
    const p = P[i];
    const pct = clamp(p.hp / p.maxHp * 100, 0, 100);
    const chips = [];
    if (p.defStar) chips.push(`<span class="eff def">🛡 防禦 ${p.defStar}★ 生效中</span>`);
    if (p.cur.atkBuff) chips.push(`<span class="eff pow">🔥 攻擊 +${Math.round(p.cur.atkBuff * 100)}%</span>`);
    if (p.next.handDelta > 0) chips.push(`<span class="eff skl">🃏 下回合手牌 +${p.next.handDelta}</span>`);
    if (p.next.handDelta < 0) chips.push(`<span class="eff bad">🌀 下回合手牌 ${p.next.handDelta}</span>`);
    if (p.next.heal) chips.push(`<span class="eff heal">💚 下回合 +${p.next.heal} HP</span>`);
    if (p.next.atkBuff) chips.push(`<span class="eff pow">🔥 下回合攻擊 +${Math.round(p.next.atkBuff * 100)}%</span>`);
    return `
      <div class="p-row ${turn === i ? 'active' : ''}">
        ${avatarHTML(p.name, p.defStar ? 'shielded' : '')}
        <div class="p-info">
          <div class="p-name">${esc(p.name)} <small>${esc(p.className || '')}${p.ai ? '・電腦代打' : ''}</small>${turn === i ? '<span class="your-turn">行動中</span>' : ''}</div>
          <div class="hpbar ${pct < 25 ? 'low' : ''}"><div class="hp-fill" style="width:${pct}%"></div><span>HP ${p.hp.toLocaleString()} / ${p.maxHp.toLocaleString()}</span></div>
          <div class="p-stats"><span class="st atk">⚔ 攻擊 ${p.atk}</span><span class="st def">🛡 防禦 ${p.def}</span><span class="st">🂠 手牌 ${p.hand.length}</span></div>
          <div class="effs">${chips.join('')}</div>
        </div>
        ${top ? `<div class="backs">${p.hand.map(() => '<i></i>').join('')}</div>` : ''}
      </div>`;
  }

  function refresh() {
    if (destroyed) return;
    const m = viewer(), o = 1 - m;
    const top = $('.pl.top'), bot = $('.pl.bottom');
    top.dataset.p = o; bot.dataset.p = m;
    top.innerHTML = panelHTML(o, true);
    bot.innerHTML = panelHTML(m, false);
    const me = P[m];
    const myTurn = turn === m && humanTurn() && !over && !revealing;
    $('.hand').innerHTML = me.hand.map((c, i) => cardHTML(c, { idx: i, disabled: !myTurn || (c.type === 'atk' && attackUsed) })).join('');
    $('.hand').classList.toggle('waiting', !myTurn);
    $('.end-turn').disabled = !myTurn || busy;
    $('.turn-no').textContent = `第 ${turnNo} 回合`;
    $('.turn-who').textContent = over ? '對戰結束' : `${P[turn].name} 行動中`;
    $('.hint').innerHTML = revealing ? '📖 公布本回合答案中…' : !myTurn ? (P[turn].ai ? '對手行動中…' : '')
      : attackUsed ? '已出攻擊牌，可繼續出防禦／技能牌，或按「回合結束」'
        : '點卡牌作答：每回合可出 <b>1 張攻擊牌</b>，防禦／技能牌不限';
    $('.blog').innerHTML = logLines.slice(-7).reverse().map(l => `<li class="${l.cls || ''}">${l.html}</li>`).join('');
  }
  function blog(html, cls = '') { logLines.push({ html, cls }); refresh(); }

  // ── 計時 ──
  function setTimerUI() {
    const tot = S.turnSeconds, el = $('.timer');
    const frac = clamp(remain / tot, 0, 1);
    el.querySelector('.tr-fg').style.strokeDashoffset = String(276.5 * (1 - frac));
    el.querySelector('b').textContent = Math.ceil(remain);
    el.classList.toggle('warn', remain <= 20 && remain > 10);
    el.classList.toggle('danger', remain <= 10);
    const qt = root.querySelector('.q-timer');
    if (qt) qt.textContent = `⏱ ${Math.ceil(remain)} 秒`;
  }
  function startTimer() {
    clearInterval(timer);
    remain = S.turnSeconds; setTimerUI();
    const t0 = Date.now();
    timer = setInterval(() => {
      remain = S.turnSeconds - (Date.now() - t0) / 1000;
      if (remain <= 0) { remain = 0; setTimerUI(); clearInterval(timer); onTimeout(); return; }
      setTimerUI();
    }, 200);
  }
  function onTimeout() {
    if (over || destroyed) return;
    blog(`⏰ 時間到！${esc(P[turn].name)}${attackUsed ? '' : ' 放棄攻擊'}`, 'warn');
    if (qState) qState.resolve(-1, true);          // 題目作答中 → 視為未作答，之後結束回合
    else if (resolving) endQueued = true;          // 卡牌效果播放中 → 播完再結束
    else setTimeout(() => endTurn(), 300);
  }

  // ── 回合流程 ──
  function startTurn() {
    if (over || destroyed) return;
    turnNo++; attackUsed = false; busy = false; resolving = false; endQueued = false;
    const p = P[turn];
    const n = p.next; p.next = { handDelta: 0, heal: 0, atkBuff: 0 };
    p.cur = { atkBuff: n.atkBuff };
    p.handLimit = clamp(S.handSize + n.handDelta, S.handMin, S.handMax);
    let discarded = 0;
    while (p.hand.length > p.handLimit) { p.hand.splice(rand(p.hand.length), 1); discarded++; }
    refill(p);
    startTimer();
    refresh();
    banner(`第 ${turnNo} 回合`, `${p.name} 的回合`);
    if (n.heal) {
      const before = p.hp; p.hp = Math.min(p.maxHp, p.hp + n.heal);
      const idx = turn, got = p.hp - before;
      setTimeout(() => {
        if (got > 0) { fxHeal(idx, got); blog(`💚 ${esc(p.name)} 回復 ${got} HP`, 'good'); }
        else blog(`💚 ${esc(p.name)} 治癒生效，但血量已滿`, 'dim');
      }, 700);
    }
    if (discarded) blog(`🌀 ${esc(p.name)} 受到干擾，棄掉 ${discarded} 張手牌`, 'bad');
    if (n.handDelta > 0) blog(`🃏 ${esc(p.name)} 增援生效，手牌上限 ${p.handLimit}`, 'good');
    if (n.atkBuff) blog(`🔥 ${esc(p.name)} 強化生效，攻擊力 +${Math.round(n.atkBuff * 100)}%`, 'good');
    if (p.ai) setTimeout(aiTurn, 1500);
  }

  async function endTurn() {
    if (over || destroyed || revealing) return;
    clearInterval(timer);
    closeQuestion();
    const cur = P[turn], opp = P[1 - turn];
    // 回合結束：公布本回合所有題目的答案
    const items = history.filter(h => h.turnNo === turnNo);
    const secs = Number(S.revealSeconds) || 0;
    if (items.length && secs > 0) {
      revealing = true; busy = true; refresh();
      await showReveal(cur, items, secs);
      revealing = false; busy = false;
      if (over || destroyed) return;
    }
    if (!attackUsed) blog(`${esc(cur.name)} 本回合沒有出攻擊牌`, 'dim');
    opp.defStar = 0;            // 對手的防禦卡只擋這一回合的攻擊
    cur.cur = { atkBuff: 0 };
    turn = 1 - turn;
    startTurn();
  }
  function humanEnd() { if (!humanTurn() || busy || over || revealing) return; endTurn(); }

  // ── 題目回顧（回合結束公布＋賽後回顧共用）──
  function reviewItemHTML(h, n) {
    const q = h.q, ok = !h.timeout && h.chosen === q.answer;
    const status = h.timeout ? '<span class="rv-st to">⏰ 未作答</span>' : ok ? '<span class="rv-st ok">✔ 答對</span>' : '<span class="rv-st ng">✘ 答錯</span>';
    const kind = h.type === 'skl' ? `${SKILLS[h.skill].icon} ${SKILLS[h.skill].name}` : TYPE[h.type].name;
    return `<li class="rv-item ${h.timeout ? 'rv-to' : ok ? 'rv-ok' : 'rv-ng'}">
      <div class="rv-head"><span class="rv-n">${n}</span><span class="rv-kind t-${h.type}">${TYPE[h.type].ch}</span><span class="rv-meta">${kind}・${'★'.repeat(h.star)}・第 ${h.turnNo} 回合</span>${status}</div>
      <div class="rv-q">${esc(q.text)}</div>
      <ul class="rv-opts">${q.options.map((o, k) => `<li class="${k === q.answer ? 'right' : ''}${k === h.chosen && k !== q.answer ? ' wrong' : ''}"><b>${'ABCD'[k]}</b><span>${esc(o)}</span>${k === q.answer ? '<em>正確答案</em>' : ''}${k === h.chosen ? `<em class="mine">${h.ai ? '對手選' : '你選'}</em>` : ''}</li>`).join('')}</ul>
      ${q.explain ? `<div class="rv-ex">💡 ${esc(q.explain)}</div>` : ''}
    </li>`;
  }

  function showReveal(p, items, secs) {
    return new Promise(res => {
      const layer = $('.qlayer');
      const ok = items.filter(h => !h.timeout && h.chosen === h.q.answer).length;
      layer.innerHTML = `
        <div class="reveal">
          <div class="rvl-top">
            <div><div class="rvl-title">📖 第 ${turnNo} 回合・答案公布</div><div class="rvl-sub">${esc(p.name)} 本回合答對 <b>${ok}</b> / ${items.length} 題</div></div>
            <div class="rvl-count"><b>${secs}</b><span>秒</span></div>
          </div>
          <div class="rvl-bar"><i style="animation-duration:${secs}s"></i></div>
          <ol class="rv-list">${items.map((h, k) => reviewItemHTML(h, k + 1)).join('')}</ol>
        </div>`;
      layer.classList.add('open');
      const t0 = Date.now(), cnt = layer.querySelector('.rvl-count b');
      const iv = setInterval(() => {
        if (destroyed) { clearInterval(iv); return res(); }
        const left = Math.ceil(secs - (Date.now() - t0) / 1000);
        if (cnt) cnt.textContent = Math.max(0, left);
        if (left <= 0) { clearInterval(iv); closeQuestion(); res(); }
      }, 200);
    });
  }

  // ── 出牌 ──
  function onCardClick(i, el) {
    if (over || busy) return;
    const p = P[turn];
    if (p.ai || viewer() !== turn) return;
    const c = p.hand[i]; if (!c) return;
    if (c.type === 'atk' && attackUsed) {
      el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope');
      toastIn('每回合只能使用一張攻擊牌');
      return;
    }
    openQuestion(p, c);
  }

  function openQuestion(p, c) {
    busy = true; refresh();
    const t0 = Date.now();
    const layer = $('.qlayer');
    layer.innerHTML = `
      <div class="qmodal t-${c.type}">
        <div class="q-card">${cardHTML(c, { big: true })}
          <div class="q-effect">${c.type === 'atk' ? `答對：攻擊力 ${Math.round(p.atk * (1 + p.cur.atkBuff))} × ${c.star}★ − 對方防禦`
        : c.type === 'def' ? `答對：對手下一次攻擊時，扣除你的防禦 ${p.def} × ${c.star}★`
          : `答對：${SKILLS[c.skill].desc(c.star)}`}</div>
        </div>
        <div class="q-body">
          <div class="q-meta"><span class="chip">${esc(c.q.subject || '題目')}</span><span class="chip star">${'★'.repeat(c.star)}</span><span class="q-timer"></span></div>
          <div class="q-text">${esc(c.q.text)}</div>
          <div class="q-opts">${c.q.options.map((o, k) => `<button class="opt" data-k="${k}"><b>${'ABCD'[k]}</b><span>${esc(o)}</span></button>`).join('')}</div>
          <div class="q-explain"></div>
          <button class="btn ghost sm q-cancel">先不出這張</button>
        </div>
      </div>`;
    layer.classList.add('open'); setTimerUI();
    const done = (k, timeout = false) => {
      if (!qState || qState.card !== c) return;
      qState = null;
      layer.querySelector('.q-cancel').remove();
      const ok = k === c.q.answer;
      layer.querySelectorAll('.opt').forEach((b, j) => {
        b.disabled = true;
        if (j === c.q.answer) b.classList.add('right');
        else if (j === k) b.classList.add('wrong');
      });
      const ex = layer.querySelector('.q-explain');
      ex.innerHTML = timeout ? '⏰ 時間到，未作答' : ok ? `<b class="ok">✔ 答對了！</b> ${esc(c.q.explain || '')}` : `<b class="ng">✘ 答錯了</b> 正確答案是 ${'ABCD'[c.q.answer]}。${esc(c.q.explain || '')}`;
      recordAnswer(p, c, k, Date.now() - t0, timeout);
      resolving = true;
      if (timeout) {
        const ix = p.hand.indexOf(c); if (ix >= 0) p.hand.splice(ix, 1);
        setTimeout(() => { closeQuestion(); resolving = false; endTurn(); }, 1300);
        return;
      }
      setTimeout(() => { closeQuestion(); resolveCard(p, c, ok); }, ok ? 1100 : 1900);
    };
    qState = { card: c, resolve: done };
    layer.querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => done(Number(b.dataset.k))));
    layer.querySelector('.q-cancel').addEventListener('click', () => { qState = null; closeQuestion(); busy = false; refresh(); });
  }
  function closeQuestion() {
    const layer = $('.qlayer'); if (!layer) return;
    layer.classList.remove('open'); layer.innerHTML = '';
  }

  function recordAnswer(p, c, chosen, ms, timeout) {
    p.answered++; if (chosen === c.q.answer) p.correct++;
    history.push({ pi: P.indexOf(p), ai: p.ai, turnNo, type: c.type, star: c.star, skill: c.skill, q: c.q, chosen, timeout: !!timeout });
    if (p.ai) return;  // 電腦代打不記錄
    D.addLog('answer', p.user, {
      battleId, roomId: cfg.room.id, roomName: cfg.room.name, bankId: cfg.bank.id,
      questionId: c.q.id, questionText: c.q.text, subject: c.q.subject || '', star: c.star, cardType: c.type,
      chosen, correctIndex: c.q.answer, correct: chosen === c.q.answer, timeout: !!timeout, timeMs: ms,
    });
  }

  async function resolveCard(p, c, ok) {
    resolving = true;
    const i = P.indexOf(p);
    const idx = p.hand.indexOf(c); if (idx >= 0) p.hand.splice(idx, 1);
    if (c.type === 'atk') attackUsed = true;
    refresh();
    if (!ok) {
      await fxMiss(i, c);
      blog(`✘ ${esc(p.name)} 答錯，${TYPE[c.type].name}牌失效`, 'bad');
    } else if (c.type === 'atk') {
      await doAttack(i, c);
    } else if (c.type === 'def') {
      p.defStar = Math.max(p.defStar, c.star);
      await fxShield(i, c.star);
      blog(`🛡 ${esc(p.name)} 架起 ${c.star}★ 防禦（可抵擋 ${p.def * p.defStar}）`, 'def');
    } else {
      const s = c.star, o = P[1 - i];
      if (c.skill === 'draw') p.next.handDelta += s >= 4 ? 2 : 1;
      if (c.skill === 'jam') o.next.handDelta -= s >= 4 ? 2 : 1;
      if (c.skill === 'heal') p.next.heal += p.atk * s;
      if (c.skill === 'power') p.next.atkBuff += s * 0.1;
      await fxSkill(c.skill === 'jam' ? 1 - i : i, c.skill, s);
      blog(`✨ ${esc(p.name)} 發動【${SKILLS[c.skill].name}】：${SKILLS[c.skill].desc(s)}`, 'skl');
    }
    busy = false; resolving = false;
    refresh();
    if (endQueued) { endQueued = false; endTurn(); }
  }

  async function doAttack(i, c) {
    const a = P[i], o = P[1 - i];
    const atk = Math.round(a.atk * (1 + a.cur.atkBuff));
    const raw = atk * c.star, block = o.def * o.defStar;
    const dmg = Math.max(0, raw - block);
    await fxAttack(i, 1 - i, c.star, dmg, block);
    o.hp = Math.max(0, o.hp - dmg); a.dmgDealt += dmg;
    blog(`⚔ ${esc(a.name)} 攻擊！${atk} × ${c.star}★ − ${o.defStar ? `${o.def} × ${o.defStar}★` : '0'} = <b>${dmg}</b>`, 'atk');
    refresh();
    if (o.hp <= 0) finish(i);
  }

  // ── 電腦代打 ──
  async function aiTurn() {
    const myNo = turnNo; const p = P[turn];
    const alive = () => !over && !destroyed && turnNo === myNo;
    const prob = c => clamp(0.92 - 0.11 * (c.star - 1) + (p.atk - 75) / 300, 0.3, 0.95);
    const playAI = async c => {
      if (!alive()) return;
      busy = true; refresh();
      const st = $('.stage');
      st.innerHTML = `<div class="ai-play">${cardHTML(c, { big: true })}<div class="ai-think">對手作答中<i>.</i><i>.</i><i>.</i></div></div>`;
      await sleep(1300 + rand(1300));
      if (!alive()) return;
      const ok = Math.random() < prob(c);
      const chosen = ok ? c.q.answer : [0, 1, 2, 3].filter(k => k !== c.q.answer)[rand(3)];
      recordAnswer(p, c, chosen, 0, false);
      st.querySelector('.ai-think').innerHTML = ok ? '<b class="ok">答對！</b>' : '<b class="ng">答錯！</b>';
      await sleep(700);
      st.innerHTML = '';
      await resolveCard(p, c, ok);
      await sleep(500);
    };
    const def = p.hand.filter(c => c.type === 'def').sort((a, b) => b.star - a.star)[0];
    if (def && Math.random() < 0.75) await playAI(def);
    const sk = p.hand.find(c => c.type === 'skl');
    if (sk && Math.random() < 0.6) await playAI(sk);
    const atks = p.hand.filter(c => c.type === 'atk');
    if (atks.length) {
      atks.sort((a, b) => b.star - a.star);
      await playAI(Math.random() < 0.6 ? atks[0] : atks[rand(atks.length)]);
    }
    await sleep(700);
    if (alive()) endTurn();
  }

  // ── 結束 ──
  function finish(winner) {
    over = true; clearInterval(timer); busy = false;
    const w = P[winner], l = P[1 - winner];
    P.forEach((p, i) => {
      if (p.ai) return;
      D.addLog('battle_end', p.user, {
        battleId, roomId: cfg.room.id, roomName: cfg.room.name, result: i === winner ? 'win' : 'lose',
        opponent: P[1 - i].name, opponentAI: P[1 - i].ai, turns: turnNo, answered: p.answered, correctCount: p.correct, dmgDealt: p.dmgDealt,
      });
    });
    refresh();
    const human = cfg.mode === 'ai' ? P[0] : w;
    const win = cfg.mode !== 'ai' || winner === 0;
    setTimeout(() => {
      $('.qlayer').innerHTML = `
        <div class="result ${win ? 'win' : 'lose'}">
          <div class="r-title">${win ? 'VICTORY' : 'DEFEAT'}</div>
          <div class="r-sub">${cfg.mode === 'ai' ? (win ? '你贏了！' : '再接再厲！') : esc(w.name) + ' 獲勝！'}</div>
          <div class="r-stats">
            <div><b>${turnNo}</b><span>回合</span></div>
            <div><b>${human.answered}</b><span>作答</span></div>
            <div><b>${human.correct}</b><span>答對</span></div>
            <div><b>${human.dmgDealt}</b><span>總傷害</span></div>
          </div>
          <button class="btn review-btn" data-r="review">📖 查看本場題目與答案</button>
          <div class="r-btns"><button class="btn primary" data-r="again">再戰一場</button><button class="btn ghost" data-r="back">返回教室</button></div>
        </div>`;
      $('.qlayer').classList.add('open');
      const resultHTML = $('.qlayer').innerHTML;
      const bindResult = () => {
        $('.qlayer [data-r="again"]').onclick = () => cfg.onRematch?.();
        $('.qlayer [data-r="back"]').onclick = () => cfg.onExit?.();
        $('.qlayer [data-r="review"]').onclick = () => showReview(cfg.mode === 'ai' ? 0 : winner, 'all');
      };
      const showReview = (pi, filter) => {
        const mine = history.filter(h => h.pi === pi);
        const isOk = h => !h.timeout && h.chosen === h.q.answer;
        const list = mine.filter(h => filter === 'all' || (filter === 'ok' ? isOk(h) : !isOk(h)));
        const nOk = mine.filter(isOk).length;
        $('.qlayer').innerHTML = `
          <div class="review">
            <div class="rvw-top">
              <div class="rvl-title">📖 本場題目回顧</div>
              <button class="btn ghost sm" data-r="close">← 返回結算</button>
            </div>
            ${cfg.mode === 'ai' ? '' : `<div class="rvw-tabs pl-tabs">${P.map((p, i) => `<button class="tab ${i === pi ? 'on' : ''}" data-pi="${i}">${esc(p.name)}</button>`).join('')}</div>`}
            <div class="rvw-sum">${esc(P[pi].name)} 共作答 <b>${mine.length}</b> 題，答對 <b class="ok">${nOk}</b> 題，答錯 <b class="ng">${mine.length - nOk}</b> 題${mine.length ? `，正確率 <b>${Math.round(nOk / mine.length * 100)}%</b>` : ''}</div>
            <div class="rvw-tabs">${[['all', '全部'], ['ok', '答對'], ['ng', '答錯']].map(([k, t]) => `<button class="tab ${k === filter ? 'on' : ''}" data-f="${k}">${t}</button>`).join('')}</div>
            ${list.length ? `<ol class="rv-list">${list.map(h => reviewItemHTML(h, mine.indexOf(h) + 1)).join('')}</ol>` : '<p class="empty">這裡沒有題目。</p>'}
          </div>`;
        $('.qlayer [data-r="close"]').onclick = () => { $('.qlayer').innerHTML = resultHTML; bindResult(); };
        $('.qlayer').querySelectorAll('[data-f]').forEach(b => b.onclick = () => showReview(pi, b.dataset.f));
        $('.qlayer').querySelectorAll('[data-pi]').forEach(b => b.onclick = () => showReview(Number(b.dataset.pi), filter));
      };
      bindResult();
      if (win) confetti();
    }, 900);
    void l;
  }

  function quit() {
    if (!over && !confirm('確定要離開對戰嗎？本場會記錄為中途離開。')) return;
    if (!over) P.forEach(p => { if (!p.ai) D.addLog('battle_end', p.user, { battleId, roomId: cfg.room.id, roomName: cfg.room.name, result: 'quit', turns: turnNo, answered: p.answered, correctCount: p.correct, dmgDealt: p.dmgDealt }); });
    destroy(); cfg.onExit?.();
  }

  function destroy() { destroyed = true; over = true; clearInterval(timer); }

  // ── 特效 ──
  const fx = () => $('.fx');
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

  async function fxAttack(from, to, star, dmg, block) {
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
    if (block > 0) {
      const sh = addFx('shield-break', b.x, b.y); setTimeout(() => sh.remove(), 800);
      setTimeout(() => floatNum(to, `🛡 −${block}`, 'blk'), 150);
    }
    hitPanel(to, 'hit');
    B.classList.remove('flash'); void B.offsetWidth; B.classList.add('flash');
    if (star >= 4) { B.classList.remove('quake'); void B.offsetWidth; B.classList.add('quake'); }
    floatNum(to, dmg > 0 ? `−${dmg}` : '擋下了！', dmg > 0 ? 'dmg' : 'blk big');
    await sleep(650);
  }

  async function fxShield(i, star) {
    const c = centerOf(i);
    const el = addFx('shield-fx', c.x, c.y, `<svg viewBox="0 0 200 200"><polygon points="100,8 180,54 180,146 100,192 20,146 20,54"/><polygon class="in" points="100,34 157,67 157,133 100,166 43,133 43,67"/></svg><b>防禦 ×${star}</b>`);
    el.style.setProperty('--s', (120 + star * 14) + 'px');
    hitPanel(i, 'guard');
    await sleep(1100); el.remove();
  }

  async function fxSkill(i, kind, star) {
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

  function fxHeal(i, amount) {
    const c = centerOf(i);
    for (let k = 0; k < 14; k++) {
      const sp = addFx('spark heal', c.x + rand(100) - 50, c.y + rand(30));
      sp.style.animationDelay = rand(400) + 'ms';
      setTimeout(() => sp.remove(), 1600);
    }
    floatNum(i, `+${amount}`, 'heal');
  }

  async function fxMiss(i, c) {
    const st = $('.stage');
    st.innerHTML = `<div class="miss-card">${cardHTML(c, { big: true })}<div class="miss-x">MISS</div></div>`;
    await sleep(1000); st.innerHTML = '';
    void i;
  }

  function confetti() {
    const colors = ['#ffd23f', '#ff4d6d', '#4cc9f0', '#b388ff', '#64f58d'];
    for (let k = 0; k < 70; k++) {
      const el = addFx('confetti', rand(B.clientWidth), -20);
      el.style.background = colors[k % colors.length];
      el.style.setProperty('--dx', (rand(200) - 100) + 'px');
      el.style.animationDuration = (1.8 + Math.random() * 1.6) + 's';
      el.style.animationDelay = rand(600) + 'ms';
      setTimeout(() => el.remove(), 4200);
    }
  }

  // ── 開打 ──
  blog(`⚔ 對戰開始！${esc(P[0].name)} VS ${esc(P[1].name)}`, 'sys');
  startTurn();

  return { destroy };
}
