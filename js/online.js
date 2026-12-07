// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 對戰畫面（連線對戰、對戰電腦共用）
// 所有規則與判分都在房間伺服器；這裡只負責顯示畫面、播動畫、送出操作。
// ─────────────────────────────────────────────────────────────
import { esc } from './data.js';
import { connect } from './net.js';
import { ask } from './dialog.js';
import {
  cardHTML, panelHTML, battleShellHTML, setTimerUI, showReveal, showResult, makeFx, fitHand, sleep, SKILLS, TYPE,
} from './battle-ui.js';
import { questionHTML, markAnswer } from './battle.js';

export function startOnlineBattle(root, { battleId, user, onExit }) {
  let view = null, room = null, review = null, online = [true, true], mode = 'online';
  let offset = 0;              // 伺服器時間 − 本機時間
  let destroyed = false, animating = false, resultShown = false, lastTick = 0, lastTurnNo = 0;
  let qOpen = null;            // 我目前開著的題目 { card, sent }
  const queue = [];            // 等著播放的伺服器訊息
  let timer = null;

  root.innerHTML = '<div class="online-wait panel"><div class="spinner"></div><p>連線到對戰房間…</p></div>';
  let $ = s => root.querySelector(s), FX = null;

  const onResize = () => { if (FX && !destroyed) fitHand(root); };
  window.addEventListener('resize', onResize);
  const conn = connect('/ws/battle/' + battleId, {
    reconnect: true,
    onMessage: m => { queue.push(m); pump(); },
    onStatus: (s, info) => {
      const bar = root.querySelector('.net-status');
      if (s === 'open') { bar?.remove(); conn?.send({ t: 'sync' }); }
      else if (s === 'retrying') setStatus(`⚠ 連線中斷，重新連線中…（第 ${info} 次）`);
      else if (s === 'failed' || s === 'closed') setStatus(typeof info === 'string' ? info : '⚠ 無法連線到對戰房間，請重新整理頁面');
    },
  });

  function setStatus(t) {
    let bar = root.querySelector('.net-status');
    if (!bar) { bar = document.createElement('div'); bar.className = 'net-status'; (root.querySelector('.battle') || root).prepend(bar); }
    bar.textContent = t;
  }

  function build() {
    root.innerHTML = battleShellHTML({ roomName: room?.name || '連線對戰', roomCode: room?.code || '', modeLabel: mode === 'ai' ? '🤖 對戰電腦' : '🌐 連線對戰' });
    FX = makeFx(root);
    FX.B.addEventListener('click', e => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'end') return endTurn();
      if (act === 'quit') return quit();
      const el = e.target.closest('.hand .card');
      if (el) onCard(el.dataset.idx, el);
    });
    clearInterval(timer);
    timer = setInterval(tickTimer, 250);
  }

  const now = () => Date.now() + offset;
  const me = () => view.me, opp = () => 1 - view.me;
  const myTurn = () => view && !view.over && view.turn === me() && now() >= view.revealUntil;

  // ── 依序處理伺服器訊息（動畫播完才處理下一則）──
  async function pump() {
    if (animating || destroyed) return;
    animating = true;
    while (queue.length && !destroyed) {
      const m = queue.shift();
      try { await handle(m); } catch (e) { console.error(e); }
    }
    animating = false;
  }

  async function handle(m) {
    if (m.view) offset = m.view.serverNow - Date.now();
    if (m.t === 'state') {
      if (!FX) { room = m.room || room; mode = m.mode || mode; view = m.view; build(); }
      view = m.view; if (m.online) online = m.online; if (m.review) review = m.review;
      if (view.turnNo !== lastTurnNo) { lastTurnNo = view.turnNo; }
      render();
      if (view.over) return finish();
      return;
    }
    if (!FX) return;
    if (m.t === 'presence') { online = m.online; return render(); }
    if (m.t === 'opened') return showQuestion(m.card);
    if (m.t === 'oppOpen') {
      $('.stage').innerHTML = `<div class="ai-play">${cardHTML(m.card, { big: true })}<div class="ai-think">${esc(view.P[opp()].name)} 作答中<i>.</i><i>.</i><i>.</i></div></div>`;
      return;
    }
    if (m.t === 'oppCancel') { $('.stage').innerHTML = ''; return; }
    if (m.t === 'error') {
      if (qOpen && !qOpen.sent) closeQuestion();
      if (qOpen && qOpen.sent) { qOpen = null; closeQuestion(); }
      FX.toastIn(m.msg || '操作失敗');
      return render();
    }
    if (m.t === 'update') {
      if (m.review) review = m.review;
      for (const ev of m.events) await playEvent(ev, m.view);
      view = m.view;
      render();
      if (view.over) return finish();
    }
  }

  async function playEvent(ev, nextView) {
    if (ev.e === 'card') {
      const mine = ev.pi === me();
      if (mine && qOpen) {
        markAnswer($('.qlayer'), ev.chosen, ev.answer, ev.explain, false);
        await sleep(ev.ok ? 1100 : 1900);
        closeQuestion();
      } else if (!mine) {
        const st = $('.stage');
        st.innerHTML = `<div class="ai-play">${cardHTML(ev.card, { big: true })}<div class="ai-think">${ev.ok ? '<b class="ok">答對！</b>' : '<b class="ng">答錯！</b>'}</div></div>`;
        await sleep(900); st.innerHTML = '';
      }
      const c = ev.card;
      if (!ev.ok) await FX.miss(c);
      else if (c.type === 'atk') {
        await FX.attack(ev.pi, 1 - ev.pi, c.star, ev.hit, ev.shielded);
        view.P[1 - ev.pi].hpPct = nextView.P[1 - ev.pi].hpPct; render();
      }
      else if (c.type === 'def') await FX.shield(ev.pi, c.star);
      else await FX.skill(c.skill === 'jam' ? 1 - ev.pi : ev.pi, c.skill, c.star);
    }
    else if (ev.e === 'turnEnd') {
      closeQuestion(); $('.stage').innerHTML = '';
      const left = (nextView.revealUntil - now()) / 1000;
      if (ev.reveal.length && left > 0.3) {
        view = { ...view, turn: -1 }; render();   // 公布答案時誰都不能出牌
        await showReveal($('.qlayer'), {
          turnNo: ev.turnNo, name: view.P[ev.pi].name, items: ev.reveal, secs: left,
          chooser: ev.pi === me() ? '你選' : '對手選', isAlive: () => !destroyed,
        });
      }
    }
    else if (ev.e === 'turnStart') {
      FX.banner(`第 ${ev.turnNo} 回合`, ev.pi === me() ? '輪到你了！' : `${nextView.P[ev.pi].name} 的回合`);
    }
    else if (ev.e === 'heal' && ev.healed) FX.heal(ev.pi);
    else if (ev.e === 'quit') FX.toastIn(ev.pi === me() ? '你離開了對戰' : '對手離開了對戰');
    else if (ev.e === 'abandon') FX.toastIn('對手離線太久，對戰結束');
  }

  function render() {
    if (!FX || destroyed || !view) return;
    const m = me(), o = opp();
    const top = $('.pl.top'), bot = $('.pl.bottom');
    top.dataset.p = o; bot.dataset.p = m;
    const off = '<span class="eff bad">📴 離線中</span>';
    top.innerHTML = panelHTML(view.P[o], { active: view.turn === o, top: true, handCount: view.P[o].handCount, status: online[o] ? '' : off });
    bot.innerHTML = panelHTML(view.P[m], { active: view.turn === m, top: false, handCount: view.P[m].hand.length });
    const mine = myTurn();
    $('.hand').innerHTML = view.P[m].hand.map(c => cardHTML(c, { idx: c.id, disabled: !mine || (c.type === 'atk' && view.attackUsed) })).join('');
    $('.hand').classList.toggle('waiting', !mine);
    fitHand(root);
    $('.end-turn').disabled = !mine || !!qOpen;
    $('.turn-no').textContent = `第 ${view.turnNo} 回合`;
    $('.turn-who').textContent = view.over ? '對戰結束' : view.turn < 0 ? '公布答案中' : `${view.P[view.turn].name} 行動中`;
    $('.hint').innerHTML = view.over ? '' : view.turn < 0 || now() < view.revealUntil ? '📖 公布本回合答案中…'
      : !mine ? `等待 ${esc(view.P[o].name)} 出牌…`
        : view.attackUsed ? '已出攻擊牌，可繼續出防禦／技能牌，或按「回合結束」'
          : '點卡牌作答：每回合可出 <b>1 張攻擊牌</b>，防禦／技能牌不限';
    $('.blog').innerHTML = view.log.slice(-7).reverse().map(l => `<li class="${l.cls || ''}">${esc(l.text)}</li>`).join('');
  }

  function tickTimer() {
    if (!view || destroyed || !FX) return;
    const tot = view.turnSeconds;
    const start = Math.max(view.revealUntil, view.deadline - tot * 1000);
    const remain = view.over ? 0 : Math.min(tot, (view.deadline - Math.max(now(), start)) / 1000);
    setTimerUI(root, remain, tot);
    // 時間到：請伺服器確認（伺服器用自己的時鐘判斷，不會被竄改）
    if (!view.over && now() >= view.deadline + 300 && Date.now() - lastTick > 2500) {
      lastTick = Date.now(); conn.send({ t: 'tick' });
    }
    if (myTurn() && $('.hand').classList.contains('waiting') && !animating) render();
  }

  // ── 操作 ──
  function onCard(id, el) {
    if (!myTurn() || qOpen || animating) return;
    const c = view.P[me()].hand.find(x => x.id === id); if (!c) return;
    if (c.type === 'atk' && view.attackUsed) {
      el.classList.remove('nope'); void el.offsetWidth; el.classList.add('nope');
      return FX.toastIn('每回合只能使用一張攻擊牌');
    }
    qOpen = { card: id, sent: false };
    conn.send({ t: 'open', card: id });
  }
  function showQuestion(id) {
    const c = view.P[me()].hand.find(x => x.id === id); if (!c) return;
    const layer = $('.qlayer');
    layer.innerHTML = questionHTML(c, view.P[me()]);
    layer.classList.add('open');
    layer.querySelectorAll('.opt').forEach(b => b.addEventListener('click', () => {
      if (!qOpen || qOpen.sent) return;
      qOpen.sent = true;
      layer.querySelectorAll('.opt').forEach(x => { x.disabled = true; });
      b.classList.add('picked');
      layer.querySelector('.q-cancel')?.remove();
      conn.send({ t: 'answer', card: id, k: Number(b.dataset.k) });
    }));
    layer.querySelector('.q-cancel').addEventListener('click', () => { conn.send({ t: 'cancel' }); closeQuestion(); render(); });
    render();
  }
  function closeQuestion() {
    qOpen = null;
    const layer = $('.qlayer'); if (!layer || resultShown) return;
    layer.classList.remove('open'); layer.innerHTML = '';
  }
  function endTurn() { if (myTurn() && !qOpen) conn.send({ t: 'end' }); }
  async function quit() {
    if (view && !view.over) {
      if (!(await ask('確定要離開對戰嗎？離開會判定為輸。', { ok: '離開', cancel: '繼續對戰', danger: true }))) return;
      conn.send({ t: 'quit' });
    }
    destroy(); onExit?.();
  }

  function finish() {
    if (resultShown || !review) return;
    resultShown = true; clearInterval(timer);
    const m = me(), P = view.P;
    const win = view.winner === m;
    const reason = view.endReason === 'quit' ? (win ? '對手離開了對戰' : '你離開了對戰')
      : view.endReason === 'abandon' ? (win ? '對手離線太久' : '你離線太久') : '';
    setTimeout(() => {
      if (destroyed) return;
      showResult($('.qlayer'), {
        win, title: view.winner < 0 ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT',
        sub: (view.winner < 0 ? '對戰中止' : win ? '你贏了！' : '再接再厲！') + (reason ? `（${reason}）` : ''),
        stats: [[view.turnNo, '回合'], [P[m].answered, '作答'], [P[m].correct, '答對'], [P[m].answered ? Math.round(P[m].correct / P[m].answered * 100) + '%' : '—', '正確率']],
        history: review, players: P, startPi: m, showPlayerTabs: false, chooserFor: () => '你選',
        onBack: () => { destroy(); onExit?.(); },
      });
      if (win) FX.confetti();
    }, 900);
  }

  function destroy() { destroyed = true; clearInterval(timer); conn.close(); window.removeEventListener('resize', onResize); }
  void TYPE; void SKILLS;
  return { destroy };
}
