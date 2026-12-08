// ─────────────────────────────────────────────────────────────
// 熟練度出題（不需要伺服器）：node test/mastery.mjs
// 檢查：答對的題目少出、答錯的題目變多但不超過沒做過的題目、最低不會是 0、
//       電腦對手不受影響、作答後等級正確變化
// ─────────────────────────────────────────────────────────────
import * as E from '../src/engine.js';

let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('  ✔', label); } else { fail++; console.log('  ✘', label); } };

// 固定亂數，結果可重現
function rng32(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const grade = { scores: { 國文: 80, 英文: 70, 數學: 60 } };
const qs = Array.from({ length: 40 }, (_, i) => ({ id: 'b:q' + i, text: 'Q' + i, options: ['a', 'b', 'c', 'd'], answer: 0, star: 1 + (i % 5) }));
const player = (mastery, extra = {}) => ({ uid: 'u', studentNo: 's1', name: '甲', className: '', grade, mastery, ...extra });

/** 開很多場，統計每題被抽進手牌的次數 */
function countDraws(mastery, games = 3000, seed = 7) {
  const rng = rng32(seed), cnt = {};
  for (let i = 0; i < games; i++) {
    const g = E.createGame({ players: [player(mastery), player({}, { uid: 'v', studentNo: 's2' })], bank: { questions: qs }, settings: {}, now: 0, rng });
    for (const c of g.P[0].hand) cnt[c.qid] = (cnt[c.qid] || 0) + 1;
  }
  return cnt;
}

console.log('▶ 等級與權重');
ok(E.masteryWeight(0) === 1 && E.masteryWeight(E.MASTERY_MAX) > 0, `沒做過的權重 1，最熟的題目權重 ${E.masteryWeight(E.MASTERY_MAX)}（不是 0）`);
ok(E.MASTERY_W.every((w, i) => i === 0 || w < E.MASTERY_W[i - 1]), '越熟權重越小');
ok(E.nextMastery(0, true) === 1 && E.nextMastery(E.MASTERY_MAX, true) === E.MASTERY_MAX, '答對 +1，最高到上限');
ok(E.nextMastery(4, false) === 2 && E.nextMastery(1, false) === 0 && E.nextMastery(0, false) === 0, '答錯 −2，最低 0（權重最多回到沒做過的程度）');

console.log('▶ 抽題機率');
const base = countDraws({});
const target = 'b:q0';   // 1★
const mastered = countDraws({ [target]: E.MASTERY_MAX });
const avgSame = qid => { const star = qs.find(q => q.id === qid).star; const ids = qs.filter(q => q.star === star && q.id !== qid).map(q => q.id); return ids.reduce((a, id) => a + (base[id] || 0), 0) / ids.length; };
const r = (mastered[target] || 0) / avgSame(target);
ok(r > 0 && r < 0.08, `連續答對 ${E.MASTERY_MAX} 次的題目出現機會約為原本的 ${(r * 100).toFixed(1)}%（不是 0）`);
const half = countDraws({ [target]: 1 });
const r1 = (half[target] || 0) / avgSame(target);
ok(r1 > 0.35 && r1 < 0.65, `答對 1 次的題目約為原本的 ${(r1 * 100).toFixed(0)}%`);
// 其他題目都熟了，還不熟的題目機會不會比「全部都沒做過」時低
const allButOne = Object.fromEntries(qs.filter(q => q.id !== target).map(q => [q.id, 3]));
const rest = countDraws(allButOne);
ok((rest[target] || 0) > (base[target] || 0) * 2, `其他題目都熟了，還不熟的題目出現得更多（${base[target]} → ${rest[target]} 次）`);
// 每題權重最多 1：給不合法的大數字或負數也一樣
const weird = countDraws({ [target]: -5, 'b:q5': 99, 'b:q10': 2.5, 'x:zzz': 3 });
ok(Math.abs((weird[target] || 0) - (base[target] || 0)) < base[target] * 0.25, '不合法的等級當成沒做過（不會超過預設機率）');

console.log('▶ 對戰中更新');
{
  const g = E.createGame({ players: [player({}), player({}, { uid: 'v', studentNo: 's2', ai: true })], bank: { questions: qs }, settings: {}, now: 0, rng: rng32(3) });
  const qmap = new Map(qs.map(q => [q.id, q]));
  const pi = g.turn, p = g.P[pi];
  const c = p.hand[0];
  E.answerCard(g, qmap, pi, c.id, 0, 0, 100);
  ok(p.mw[c.qid] === (pi === 0 ? 1 : undefined) || (p.ai && !Object.keys(p.mw).length), p.ai ? '電腦對手不記熟練度' : '答對後這題變成等級 1');
  const p0 = g.P[0];
  if (!p0.ai) {
    p0.mw['b:q1'] = 3;
    const g2 = g; g2.turn = 0; g2.revealUntil = 0; g2.deadline = 1e12;
    const c2 = { id: 'cx', type: 'def', star: 2, qid: 'b:q1' }; p0.hand.push(c2);
    E.answerCard(g2, qmap, 0, 'cx', 2, 0, 200);   // 答錯
    ok(p0.mw['b:q1'] === 1, '答錯後等級 3 → 1');
    const c3 = { id: 'cy', type: 'def', star: 2, qid: 'b:q2' }; p0.hand.push(c3);
    E.recordTimeout(g2, qmap, 0, 'cy', 0, 300);
    ok(!('b:q2' in p0.mw), '時間到算答錯，等級 0 不另外記');
  }
  const ai = g.P[1]; ai.hand.push({ id: 'cz', type: 'def', star: 2, qid: 'b:q3' }); g.turn = 1;
  E.answerCard(g, qmap, 1, 'cz', 0, 0, 400);
  ok(!Object.keys(ai.mw).length, '電腦對手作答不影響熟練度');
}

console.log(`\n結果：${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);
