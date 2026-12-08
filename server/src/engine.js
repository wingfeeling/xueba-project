// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 對戰規則引擎（伺服器權威版）
// 純函式、不碰網路與儲存；房間伺服器（BattleRoom）呼叫它來改變狀態。
// 正確答案只存在這裡與房間伺服器內，送給學生的畫面資料一律去掉答案。
// 血量、攻擊力、防禦力、傷害的實際數字也只在這裡計算，學生的畫面只拿到等級與血量百分比。
// ─────────────────────────────────────────────────────────────

import { DEFAULT_SETTINGS, statsOf, levelsOf, mergeSettings } from './formula.js';
export { DEFAULT_SETTINGS, statsOf };

const STAR_W = { 1: 30, 2: 27, 3: 21, 4: 14, 5: 8 };

// ── 熟練度：答對的題目越來越少出現，答錯再變多（但不會比沒做過的題目多）──
// 每位學生每題記一個熟練等級 0～5（0＝沒做過或還不熟，不存）。
// 答對 +1；答錯或時間到 −2（最低 0）。出題時每題的權重：
//   等級 0：1（和沒做過的題目一樣，這是上限）
//   等級 1：0.5　等級 2：0.25　等級 3：0.12　等級 4：0.06　等級 5：0.03（最低，不會變成 0）
// 例：連續答對 5 次的題目，出現機會約是沒做過題目的 3%；之後答錯一次就回到 0.12。
export const MASTERY_W = [1, 0.5, 0.25, 0.12, 0.06, 0.03];
export const MASTERY_MAX = MASTERY_W.length - 1;
export const masteryWeight = lv => MASTERY_W[clampLv(lv)];
const clampLv = lv => Math.max(0, Math.min(MASTERY_MAX, Number.isInteger(lv) ? lv : 0));
/** 答題後的新等級 */
export const nextMastery = (lv, ok) => ok ? Math.min(MASTERY_MAX, clampLv(lv) + 1) : Math.max(0, clampLv(lv) - 2);
function learn(p, qid, ok) {
  if (p.ai) return;
  const mw = p.mw || (p.mw = {});
  const lv = nextMastery(mw[qid] || 0, ok);
  if (lv) mw[qid] = lv; else delete mw[qid];
}
export const SKILL_KINDS = ['draw', 'jam', 'heal', 'power'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class GameError extends Error {
  constructor(code, msg) { super(msg); this.code = code; }
}

// rng: () => [0,1)；測試時可注入固定亂數
function weighted(pairs, rng) {
  const tot = pairs.reduce((a, p) => a + p[1], 0); let r = rng() * tot;
  for (const [v, w] of pairs) { if ((r -= w) < 0) return v; }
  return pairs[pairs.length - 1][0];
}

/**
 * 建立新對戰
 * @param {object} o { players:[{uid,studentNo,name,className,grade,mastery}], bank:{questions}, settings, now, rng }
 *   mastery：這位學生各題的熟練等級 { 題目編號: 1～5 }（可省略）
 */
export function createGame({ players, bank, settings, now, rng = Math.random }) {
  // 學校設定 + 教室自訂科目（battle.js 已合併好）；數字設定缺的用預設值
  const S = mergeSettings(settings);
  const qs = bank.questions;
  if (!qs || !qs.length) throw new GameError('no_questions', '題庫沒有題目');
  const g = {
    v: 1, S, createdAt: now, turn: rng() < 0.5 ? 0 : 1, turnNo: 0, attackUsed: false,
    deadline: 0, revealUntil: 0, over: false, winner: -1, endReason: '',
    seq: 0, cardSeq: 0, usedQ: [], history: [], log: [],
    starsAvail: [...new Set(qs.map(q => q.star))].sort(),
    P: players.map(p => {
      const st = statsOf(p.grade, S), lv = levelsOf(p.grade, S);
      return {
        uid: p.uid, studentNo: p.studentNo, name: p.name, display: p.display || p.name, photo: p.photo || '', className: p.className || '', ai: !!p.ai,
        hp: st.hp, maxHp: st.hp, atk: st.atk, def: st.def, ...lv,
        hand: [], handLimit: S.handSize, defStar: 0,
        next: { handDelta: 0, heal: 0, atkBuff: 0 }, cur: { atkBuff: 0 },
        answered: 0, correct: 0, dmgDealt: 0,
        mw: p.ai ? {} : cleanMastery(p.mastery, qs),
      };
    }),
  };
  g.P.forEach(p => refill(g, p, qs, rng));
  startTurn(g, qs, now, rng, []);   // 第一回合沒有公布答案
  g.revealUntil = now;
  g.deadline = now + S.turnSeconds * 1000;
  return g;
}

// 只留這場題庫裡有的題目、合法的等級
function cleanMastery(m, qs) {
  const out = {};
  if (!m || typeof m !== 'object') return out;
  for (const q of qs) { const lv = clampLv(m[q.id]); if (lv) out[q.id] = lv; }
  return out;
}

/**
 * 依熟練度出題：每題出現的機會 ∝ 星級權重 ÷ 該星級題數 × 熟練權重。
 * 所以學生沒做過、或答錯退回等級 0 的題目，機會和原本完全一樣；答對過的題目變少，
 * 讓出來的機會自然分給還不熟的題目。同一場已經出過的題目先不重複（題目用完才重複）。
 */
function pickQuestion(g, pool, rng, mw) {
  const fresh = pool.filter(q => !g.usedQ.includes(q.id));
  const from = fresh.length ? fresh : pool;
  const q = weighted(from.map(x => [x, masteryWeight(mw[x.id] || 0)]), rng);
  g.usedQ.push(q.id);
  if (g.usedQ.length > 400) g.usedQ.splice(0, 100);
  return q;
}
function drawCard(g, qs, forceAtk, rng, p) {
  const type = forceAtk ? 'atk' : weighted([['atk', 42], ['def', 32], ['skl', 26]], rng);
  const mw = (p && p.mw) || {};
  const pools = new Map(g.starsAvail.map(s => [s, []]));
  for (const q of qs) pools.get(q.star)?.push(q);
  // 星級的機會＝原本的星級權重 × 這個星級題目的平均熟練權重（全部沒做過時就是原本的星級權重）
  const avail = g.starsAvail.filter(s => pools.get(s).length);
  const star = weighted(avail.map(s => {
    const pool = pools.get(s);
    return [s, STAR_W[s] * pool.reduce((a, q) => a + masteryWeight(mw[q.id] || 0), 0) / pool.length];
  }), rng);
  const c = { id: 'c' + (++g.cardSeq), type, star, qid: pickQuestion(g, pools.get(star), rng, mw).id };
  if (type === 'skl') c.skill = SKILL_KINDS[Math.floor(rng() * 4)];
  return c;
}
// 補滿手牌；手上全是非攻擊牌時，最後一張一定是攻擊牌
function refill(g, p, qs, rng) {
  const need = p.handLimit - p.hand.length;
  for (let i = 0; i < need; i++) {
    const last = i === need - 1;
    p.hand.push(drawCard(g, qs, last && !p.hand.some(c => c.type === 'atk'), rng, p));
  }
  if (p.hand.length && !p.hand.some(c => c.type === 'atk')) p.hand[p.hand.length - 1] = drawCard(g, qs, true, rng, p);
}

function pushLog(g, text, cls = '') { g.log.push({ text, cls }); if (g.log.length > 30) g.log.shift(); }

// 換到 g.turn 這位玩家的新回合（套用上回合技能、棄牌、補牌）
function startTurn(g, qs, now, rng, events) {
  g.turnNo++; g.attackUsed = false;
  const p = g.P[g.turn];
  const n = p.next; p.next = { handDelta: 0, heal: 0, atkBuff: 0 };
  p.cur = { atkBuff: n.atkBuff };
  p.handLimit = clamp(g.S.handSize + n.handDelta, g.S.handMin, g.S.handMax);
  let discarded = 0;
  while (p.hand.length > p.handLimit) { p.hand.splice(Math.floor(rng() * p.hand.length), 1); discarded++; }
  refill(g, p, qs, rng);
  if (n.heal) {
    const before = p.hp; p.hp = Math.min(p.maxHp, p.hp + n.heal);
    events.push({ e: 'heal', pi: g.turn, healed: p.hp > before });
    pushLog(g, p.hp > before ? `💚 ${p.display} 回復了血量` : `💚 ${p.display} 治癒生效，但血量已滿`, 'good');
  }
  if (discarded) pushLog(g, `🌀 ${p.display} 受到干擾，棄掉 ${discarded} 張手牌`, 'bad');
  if (n.handDelta > 0) pushLog(g, `🃏 ${p.display} 增援生效，手牌上限 ${p.handLimit}`, 'good');
  if (n.atkBuff) pushLog(g, `🔥 ${p.display} 強化生效，這回合攻擊提升`, 'good');
  events.push({ e: 'turnStart', pi: g.turn, turnNo: g.turnNo });
}

function assertActive(g, pi, now) {
  if (g.over) throw new GameError('over', '對戰已結束');
  if (g.turn !== pi) throw new GameError('not_your_turn', '還沒輪到你');
  if (now < g.revealUntil - 300) throw new GameError('revealing', '公布答案中，請稍候');
  if (now > g.deadline + 2000) throw new GameError('time_up', '這回合時間到了');
}

/** 學生點開卡牌：回傳不含答案的題目，交給房間伺服器記下開題時間 */
export function openCard(g, pi, cardId, now) {
  assertActive(g, pi, now);
  const c = g.P[pi].hand.find(x => x.id === cardId);
  if (!c) throw new GameError('no_card', '找不到這張卡牌');
  if (c.type === 'atk' && g.attackUsed) throw new GameError('atk_used', '每回合只能使用一張攻擊牌');
  return c;
}

/** 學生作答。回傳 events（給畫面播動畫）。 */
export function answerCard(g, qmap, pi, cardId, chosen, openedAt, now) {
  assertActive(g, pi, now);
  const p = g.P[pi], o = g.P[1 - pi];
  const idx = p.hand.findIndex(x => x.id === cardId);
  if (idx < 0) throw new GameError('no_card', '找不到這張卡牌');
  const c = p.hand[idx];
  if (c.type === 'atk' && g.attackUsed) throw new GameError('atk_used', '每回合只能使用一張攻擊牌');
  const q = qmap.get(c.qid);
  const k = Number.isInteger(chosen) && chosen >= 0 && chosen <= 3 ? chosen : -1;
  const ok = k === q.answer;
  p.hand.splice(idx, 1);
  if (c.type === 'atk') g.attackUsed = true;
  p.answered++; if (ok) p.correct++;
  learn(p, q.id, ok);
  const timeMs = openedAt ? Math.max(0, now - openedAt) : null;
  g.history.push({ pi, turnNo: g.turnNo, type: c.type, star: c.star, skill: c.skill || null, qid: q.id, chosen: k, correct: ok, timeout: false, timeMs, ts: now });

  const ev = { e: 'card', pi, card: publicCard(c, qmap), ok, chosen: k, answer: q.answer, explain: q.explain || '' };
  if (!ok) {
    pushLog(g, `✘ ${p.display} 答錯，${{ atk: '攻擊', def: '防禦', skl: '技能' }[c.type]}牌失效`, 'bad');
  } else if (c.type === 'atk') {
    const atk = Math.round(p.atk * (1 + p.cur.atkBuff));
    const raw = atk * c.star, block = o.def * o.defStar;
    const dmg = Math.max(0, raw - block);
    o.hp = Math.max(0, o.hp - dmg); p.dmgDealt += dmg;
    // 畫面只拿到「打中的程度」，不拿到傷害數字
    const hit = dmg <= 0 ? 'blocked' : dmg >= o.maxHp * 0.2 ? 'crit' : 'hit';
    Object.assign(ev, { hit, shielded: block > 0 });
    pushLog(g, `⚔ ${p.display} ${c.star}★ 攻擊！${hit === 'blocked' ? '被防禦完全擋下' : hit === 'crit' ? '造成重擊' : block > 0 ? '部分被防禦擋下' : '命中'}`, 'atk');
    if (o.hp <= 0) finish(g, pi, 'ko', now);
  } else if (c.type === 'def') {
    p.defStar = Math.max(p.defStar, c.star);
    pushLog(g, `🛡 ${p.display} 架起 ${c.star}★ 防禦`, 'def');
  } else {
    const s = c.star;
    if (c.skill === 'draw') p.next.handDelta += s >= 4 ? 2 : 1;
    if (c.skill === 'jam') o.next.handDelta -= s >= 4 ? 2 : 1;
    if (c.skill === 'heal') p.next.heal += p.atk * s;
    if (c.skill === 'power') p.next.atkBuff += s * 0.1;
    const nm = { draw: '增援', jam: '干擾', heal: '治癒', power: '強化' }[c.skill];
    pushLog(g, `✨ ${p.display} 發動【${nm}】，下回合生效`, 'skl');
  }
  return [ev];
}

/**
 * 結束目前回合。reason: 'end'（按回合結束）、'timeout'（時間到）
 * 回傳 events，其中 'reveal' 帶本回合所有題目的答案（公布 revealSeconds 秒）
 */
export function endTurn(g, qmap, pi, reason, now, rng = Math.random) {
  if (g.over) throw new GameError('over', '對戰已結束');
  if (g.turn !== pi) throw new GameError('not_your_turn', '還沒輪到你');
  const cur = g.P[pi], opp = g.P[1 - pi];
  const events = [];
  if (reason === 'timeout') pushLog(g, `⏰ 時間到！${cur.display}${g.attackUsed ? '' : ' 放棄攻擊'}`, 'warn');
  else if (!g.attackUsed) pushLog(g, `${cur.display} 本回合沒有出攻擊牌`, 'dim');
  const items = g.history.filter(h => h.turnNo === g.turnNo).map(h => reviewItem(h, qmap));
  const secs = items.length ? g.S.revealSeconds : 0;
  events.push({ e: 'turnEnd', pi, reason, turnNo: g.turnNo, reveal: items, revealSeconds: secs });
  opp.defStar = 0;
  cur.cur = { atkBuff: 0 };
  g.turn = 1 - pi;
  g.revealUntil = now + secs * 1000;
  startTurn(g, [...qmap.values()], now, rng, events);
  g.deadline = g.revealUntil + g.S.turnSeconds * 1000;
  return events;
}

/** 時間到時題目還開著：記為「未作答」，卡牌失效 */
export function recordTimeout(g, qmap, pi, cardId, openedAt, now) {
  const p = g.P[pi];
  const idx = p.hand.findIndex(x => x.id === cardId);
  if (idx < 0) return;
  const c = p.hand[idx];
  p.hand.splice(idx, 1);
  p.answered++;
  learn(p, c.qid, false);
  g.history.push({ pi, turnNo: g.turnNo, type: c.type, star: c.star, skill: c.skill || null, qid: c.qid, chosen: -1, correct: false, timeout: true, timeMs: openedAt ? now - openedAt : null, ts: now });
}

/** 任何一方都可以要求檢查是否超時；伺服器用自己的時鐘判斷 */
export function checkTimeout(g, qmap, now, rng) {
  if (g.over || now < g.deadline) return null;
  return endTurn(g, qmap, g.turn, 'timeout', now, rng);
}

export function forfeit(g, pi, reason, now) {
  if (g.over) return;
  pushLog(g, `🏳 ${g.P[pi].display} ${reason === 'abandon' ? '離線太久' : '離開對戰'}`, 'warn');
  finish(g, 1 - pi, reason, now);
}

function finish(g, winner, reason, now) {
  g.over = true; g.winner = winner; g.endReason = reason; g.endedAt = now;
}

export function reviewItem(h, qmap) {
  const q = qmap.get(h.qid) || { text: '（題目已刪除）', options: ['', '', '', ''], answer: -1 };
  return {
    pi: h.pi, turnNo: h.turnNo, type: h.type, star: h.star, skill: h.skill, chosen: h.chosen, correct: h.correct, timeout: h.timeout,
    q: { id: q.id, text: q.text, options: q.options, answer: q.answer, explain: q.explain || '', subject: q.subject || '', ...figOf(q) },
  };
}

/** 給畫面的卡牌：只有題目與選項，沒有答案 */
export function publicCard(c, qmap) {
  const q = qmap.get(c.qid);
  return { id: c.id, type: c.type, star: c.star, skill: c.skill || null, q: { text: q.text, options: q.options, subject: q.subject || '', ...figOf(q) } };
}
/** 題目的圖（圖的編號；畫面用 /api/img/編號 顯示） */
const figOf = q => ({ ...(q.img ? { img: q.img } : {}), ...(Array.isArray(q.optImg) ? { optImg: q.optImg } : {}) });

/** 某位玩家看到的畫面狀態（對手手牌只給張數；血量只給百分比、攻防只給等級） */
export function viewFor(g, qmap, pi, now) {
  return {
    me: pi, turn: g.turn, turnNo: g.turnNo, attackUsed: g.attackUsed,
    deadline: g.deadline, revealUntil: g.revealUntil, serverNow: now,
    turnSeconds: g.S.turnSeconds, over: g.over, winner: g.winner, endReason: g.endReason,
    log: g.log.slice(-8),
    P: g.P.map((p, i) => ({
      name: p.display, photo: p.photo || '', ai: !!p.ai,   // 不給班級、學號（個資）
      hpPct: p.hp <= 0 ? 0 : Math.max(1, Math.round(p.hp / p.maxHp * 1000) / 10),
      hpLv: p.hpLv, atkLv: p.atkLv, defLv: p.defLv, defStar: p.defStar,
      handCount: p.hand.length, handLimit: p.handLimit,
      next: { handDelta: p.next.handDelta, heal: !!p.next.heal, atkBuff: !!p.next.atkBuff }, cur: { atkBuff: !!p.cur.atkBuff },
      answered: p.answered, correct: p.correct,
      hand: i === pi ? p.hand.map(c => publicCard(c, qmap)) : undefined,
    })),
  };
}

/** 對戰結束後寫進資料庫的完整紀錄 */
export function exportRecord(g, qmap, meta) {
  return {
    ...meta,
    createdAt: g.createdAt, endedAt: g.endedAt || null, turns: g.turnNo,
    winner: g.winner >= 0 ? g.P[g.winner].studentNo : null, endReason: g.endReason,
    players: g.P.map((p, i) => ({
      uid: p.uid, studentNo: p.studentNo, name: p.name, display: p.display, className: p.className, ai: !!p.ai,
      result: g.winner < 0 ? 'none' : i === g.winner ? 'win' : 'lose',
      answered: p.answered, correct: p.correct, dmgDealt: p.dmgDealt, hpLeft: p.hp, maxHp: p.maxHp,
    })),
    answers: g.history.filter(h => !g.P[h.pi].ai).map(h => {
      const q = qmap.get(h.qid) || {};
      return {
        studentNo: g.P[h.pi].studentNo, turnNo: h.turnNo, cardType: h.type, star: h.star, skill: h.skill,
        questionId: h.qid, questionText: q.text || '', subject: q.subject || '',
        chosen: h.chosen, correctIndex: q.answer ?? -1, correct: h.correct, timeout: h.timeout, timeMs: h.timeMs, ts: h.ts,
      };
    }),
  };
}
