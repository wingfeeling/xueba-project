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
  let justPlayed = null;       // 剛答完的牌（移到前面時播動畫）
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
  const revealing = () => view && now() < view.revealUntil;
  // 雙方同時作答：沒結算、沒公布答案、自己還沒按回合結束、時間還沒到 → 可以出牌
  const myTurn = () => view && !view.over && !revealing() && !view.P[me()].done && now() < view.deadline + 1500;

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
    if (ev.e === 'card') {   // 自己的作答結果（對手看不到）
      if (qOpen) {
        markAnswer($('.qlayer'), ev.chosen, ev.answer, ev.explain, false);
        await sleep(ev.ok ? 1000 : 1800);
        closeQuestion();
      }
      justPlayed = ev.card.id;   // 這張牌移到最前面時播一下動畫
    }
    else if (ev.e === 'oppPlayed') { /* 對手又答了一張：畫面上只更新張數 */ }
    else if (ev.e === 'done') {
      if (ev.pi === opp() && !view.P[me()].done) {
        const left = Math.max(0, Math.round((ev.deadline - now()) / 1000));
        FX.banner(`${view.P[opp()].name} 已結束回合`, `你還剩 ${left} 秒作答`);
      }
    }
    else if (ev.e === 'roundEnd') {
      closeQuestion(); $('.stage').innerHTML = '';
      view = { ...view, revealUntil: Number.MAX_SAFE_INTEGER }; render();   // 結算時誰都不能出牌
      await playClash(ev, nextView);
      const left = (nextView.revealUntil - now()) / 1000;
      if (ev.reveal.length && left > 0.3) {
        const m = me(), o = opp();
        await showReveal($('.qlayer'), {
          turnNo: ev.turnNo, secs: left, isAlive: () => !destroyed,
          groups: [
            { name: '你', items: ev.reveal.filter(h => h.pi === m), chooser: '你選' },
            { name: view.P[o].name, items: ev.reveal.filter(h => h.pi === o), chooser: '對手選' },
          ],
        });
      }
    }
    else if (ev.e === 'roundStart') {
      FX.banner(`第 ${ev.turnNo} 回合`, '雙方同時作答！');
    }
    else if (ev.e === 'heal' && ev.healed) FX.heal(ev.pi);
    else if (ev.e === 'quit') FX.toastIn(ev.pi === me() ? '你離開了對戰' : '對手離開了對戰');
    else if (ev.e === 'abandon') FX.toastIn('對手離線太久，對戰結束');
  }

  /** 結算動畫：雙方的防禦 → 攻擊（同時）→ 技能 */
  async function playClash(ev, nextView) {
    const cl = ev.clash || [];
    FX.banner(`第 ${ev.turnNo} 回合結算`, ev.reason === 'timeout' ? '時間到！' : '雙方都結束了');
    await sleep(900);
    const defs = cl.filter(r => r.def);
    if (defs.length) await Promise.all(defs.map(r => FX.shield(r.pi, r.def)));
    const atks = cl.filter(r => r.atk);
    if (atks.length) {
      await Promise.all(atks.map((r, k) => sleep(k * 250).then(() => FX.attack(r.pi, 1 - r.pi, r.atk.star, r.atk.hit, r.atk.shielded))));
    } else {
      FX.toastIn('雙方都沒有發動攻擊'); await sleep(900);
    }
    [0, 1].forEach(i => { view.P[i].hpPct = nextView.P[i].hpPct; });
    render();
    const sk = cl.flatMap(r => r.skills.map(s => ({ ...s, pi: r.pi })));
    for (const s of sk) await FX.skill(s.skill === 'jam' ? 1 - s.pi : s.pi, s.skill, s.star);
  }

  function render() {
    if (!FX || destroyed || !view) return;
    const m = me(), o = opp();
    const top = $('.pl.top'), bot = $('.pl.bottom');
    top.dataset.p = o; bot.dataset.p = m;
    const off = '<span class="eff bad">📴 離線中</span>';
    const playing = !view.over && !revealing();
    const prog = p => playing ? (p.done ? '<span class="eff done">✅ 已結束回合</span>' : `<span class="eff skl">✍ 作答中・已出 ${p.playedCount || 0} 張</span>`) : '';
    top.innerHTML = panelHTML(view.P[o], { active: playing && !view.P[o].done, top: true, handCount: view.P[o].handCount, status: (online[o] ? '' : off) + prog(view.P[o]) });
    bot.innerHTML = panelHTML(view.P[m], { active: playing && !view.P[m].done, top: false, handCount: view.P[m].hand.length, status: prog(view.P[m]) });
    const mine = myTurn(), P = view.P[m];
    // 答過的牌移到最前面：答對發亮、答錯變灰（結算前只有自己看得到）
    const played = (P.played || []).map(c => cardHTML(c, { idx: '', played: c.ok ? 'ok' : 'ng', fresh: c.id === justPlayed })).join('');
    justPlayed = null;
    $('.hand').innerHTML = played + P.hand.map(c => cardHTML(c, { idx: c.id, disabled: !mine || (c.type === 'atk' && P.attackUsed) })).join('');
    $('.hand').classList.toggle('waiting', !mine);
    fitHand(root);
    const btn = $('.end-turn');
    btn.disabled = !mine || !!qOpen;
    btn.textContent = playing && P.done ? '已結束，等待對手…' : '回合結束 ▶';
    $('.turn-no').textContent = `第 ${view.turnNo} 回合`;
    $('.turn-who').textContent = view.over ? '對戰結束' : !playing ? '結算中' : view.P[o].done && !P.done ? '對手已結束！' : '雙方同時作答';
    const lastCall = view.P[o].done && !P.done;
    $('.hint').innerHTML = view.over ? '' : !playing ? '📖 結算、公布本回合答案中…'
      : P.done ? `你已結束這回合，等待 ${esc(view.P[o].name)} 作答…（對手最多再 ${view.lastCallSeconds || 60} 秒）`
        : lastCall ? `⏰ <b>${esc(view.P[o].name)} 已結束回合</b>，時間到還沒按「回合結束」，這回合沒答的牌就作廢`
          : P.attackUsed ? '已出攻擊牌，可繼續出防禦／技能牌，或按「回合結束」'
            : '雙方同時作答：每回合可出 <b>1 張攻擊牌</b>，防禦／技能牌不限，回合結束時一起結算';
    $('.blog').innerHTML = view.log.slice(-7).reverse().map(l => `<li class="${l.cls || ''}">${esc(l.text)}</li>`).join('');
    root.querySelector('.timer')?.classList.toggle('last-call', lastCall);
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
    if (!animating && myTurn() === $('.hand').classList.contains('waiting')) render();   // 公布答案結束、時間到時更新可以出牌的狀態
  }

  // ── 操作 ──
  function onCard(id, el) {
    if (!myTurn() || qOpen || animating) return;
    const c = view.P[me()].hand.find(x => x.id === id); if (!c) return;
    if (c.type === 'atk' && view.P[me()].attackUsed) {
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
        sub: (view.winner < 0 ? (view.endReason === 'draw' ? '雙方同時倒下，平手！' : '對戰中止') : win ? '你贏了！' : '再接再厲！') + (reason ? `（${reason}）` : ''),
        stats: [[view.turnNo, '回合'], [P[m].answered, '作答'], [P[m].correct, '答對'], [P[m].answered ? Math.round(P[m].correct / P[m].answered * 100) + '%' : '—', '正確率']],
        gain: view.gain, history: review, players: P, startPi: m, showPlayerTabs: false, chooserFor: () => '你選',
        onBack: () => { destroy(); onExit?.(); },
      });
      if (win) FX.confetti();
    }, 900);
  }

  function destroy() { destroyed = true; clearInterval(timer); conn.close(); window.removeEventListener('resize', onResize); }
  void TYPE; void SKILLS;
  return { destroy };
}
