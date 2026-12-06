// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 單機對戰（電腦代打／同機雙人）
// 畫面元件與特效在 battle-ui.js（連線對戰共用）
// ─────────────────────────────────────────────────────────────
import * as D from './data.js';
import { ask } from './dialog.js';
import {
  TYPE, SKILLS, cardHTML, avatarHTML, excerpt, panelHTML, battleShellHTML, setTimerUI as drawTimer,
  showReveal as revealUI, showResult, makeFx, sleep, rand, clamp,
} from './battle-ui.js';

export { TYPE, SKILLS, cardHTML, avatarHTML, excerpt };

const esc = D.esc;
const STAR_W = { 1: 30, 2: 27, 3: 21, 4: 14, 5: 8 };   // 抽到各星級的機率權重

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
  root.innerHTML = battleShellHTML({ roomName: cfg.room.name, roomCode: cfg.room.code, modeLabel: cfg.mode === 'ai' ? '對戰電腦代打' : '同機雙人' });
  const $ = s => root.querySelector(s);
  const FX = makeFx(root);
  const B = FX.B;

  B.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'end') return humanEnd();
    if (act === 'quit') return quit();
    const card = e.target.closest('.hand .card');
    if (card) onCardClick(Number(card.dataset.idx), card);
  });

  const viewer = () => (cfg.mode === 'ai' ? 0 : turn);
  const humanTurn = () => !P[turn].ai;

  function refresh() {
    if (destroyed) return;
    const m = viewer(), o = 1 - m;
    const top = $('.pl.top'), bot = $('.pl.bottom');
    top.dataset.p = o; bot.dataset.p = m;
    top.innerHTML = panelHTML(P[o], { active: turn === o, top: true, handCount: P[o].hand.length, tag: P[o].ai ? '・電腦代打' : '' });
    bot.innerHTML = panelHTML(P[m], { active: turn === m, top: false, handCount: P[m].hand.length, tag: P[m].ai ? '・電腦代打' : '' });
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
  const setTimerUI = () => drawTimer(root, remain, S.turnSeconds);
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
    FX.banner(`第 ${turnNo} 回合`, `${p.name} 的回合`);
    if (n.heal) {
      const before = p.hp; p.hp = Math.min(p.maxHp, p.hp + n.heal);
      const idx = turn, got = p.hp - before;
      setTimeout(() => {
        if (got > 0) { FX.heal(idx, got); blog(`💚 ${esc(p.name)} 回復 ${got} HP`, 'good'); }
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
      await revealUI($('.qlayer'), { turnNo, name: cur.name, items, secs, chooser: cur.ai ? '對手選' : '你選', isAlive: () => !destroyed });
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

  // ── 出牌 ──
  function onCardClick(i, el) {
    if (over || busy) return;
    const p = P[turn];
    if (p.ai || viewer() !== turn) return;
    const c = p.hand[i]; if (!c) return;
    if (c.type === 'atk' && attackUsed) {
      el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope');
      FX.toastIn('每回合只能使用一張攻擊牌');
      return;
    }
    openQuestion(p, c);
  }

  function openQuestion(p, c) {
    busy = true; refresh();
    const t0 = Date.now();
    const layer = $('.qlayer');
    layer.innerHTML = questionHTML(c, p);
    layer.classList.add('open'); setTimerUI();
    const done = (k, timeout = false) => {
      if (!qState || qState.card !== c) return;
      qState = null;
      const ok = k === c.q.answer;
      markAnswer(layer, k, c.q.answer, c.q.explain, timeout);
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
      await FX.miss(c);
      blog(`✘ ${esc(p.name)} 答錯，${TYPE[c.type].name}牌失效`, 'bad');
    } else if (c.type === 'atk') {
      await doAttack(i, c);
    } else if (c.type === 'def') {
      p.defStar = Math.max(p.defStar, c.star);
      await FX.shield(i, c.star);
      blog(`🛡 ${esc(p.name)} 架起 ${c.star}★ 防禦（可抵擋 ${p.def * p.defStar}）`, 'def');
    } else {
      const s = c.star, o = P[1 - i];
      if (c.skill === 'draw') p.next.handDelta += s >= 4 ? 2 : 1;
      if (c.skill === 'jam') o.next.handDelta -= s >= 4 ? 2 : 1;
      if (c.skill === 'heal') p.next.heal += p.atk * s;
      if (c.skill === 'power') p.next.atkBuff += s * 0.1;
      await FX.skill(c.skill === 'jam' ? 1 - i : i, c.skill, s);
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
    await FX.attack(i, 1 - i, c.star, dmg, block);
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
    const w = P[winner];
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
      if (destroyed) return;
      showResult($('.qlayer'), {
        win, title: win ? 'VICTORY' : 'DEFEAT',
        sub: cfg.mode === 'ai' ? (win ? '你贏了！' : '再接再厲！') : w.name + ' 獲勝！',
        stats: [[turnNo, '回合'], [human.answered, '作答'], [human.correct, '答對'], [human.dmgDealt, '總傷害']],
        history, players: P, startPi: cfg.mode === 'ai' ? 0 : winner, showPlayerTabs: cfg.mode !== 'ai',
        chooserFor: () => '你選',
        onAgain: () => cfg.onRematch?.(), onBack: () => cfg.onExit?.(),
      });
      if (win) FX.confetti();
    }, 900);
  }

  async function quit() {
    if (!over && !(await ask('確定要離開對戰嗎？本場會記錄為中途離開。', { ok: '離開', cancel: '繼續對戰', danger: true }))) return;
    if (!over) P.forEach(p => { if (!p.ai) D.addLog('battle_end', p.user, { battleId, roomId: cfg.room.id, roomName: cfg.room.name, result: 'quit', turns: turnNo, answered: p.answered, correctCount: p.correct, dmgDealt: p.dmgDealt }); });
    destroy(); cfg.onExit?.();
  }

  function destroy() { destroyed = true; over = true; clearInterval(timer); }

  // ── 開打 ──
  blog(`⚔ 對戰開始！${esc(P[0].name)} VS ${esc(P[1].name)}`, 'sys');
  startTurn();

  return { destroy };
}

// ── 題目視窗（單機與連線共用）──
export function questionHTML(c, p, { atkBuff } = {}) {
  const buff = atkBuff ?? p.cur.atkBuff;
  return `
    <div class="qmodal t-${c.type}">
      <div class="q-card">${cardHTML(c, { big: true })}
        <div class="q-effect">${c.type === 'atk' ? `答對：攻擊力 ${Math.round(p.atk * (1 + buff))} × ${c.star}★ − 對方防禦`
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
