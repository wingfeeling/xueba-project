// ─────────────────────────────────────────────────────────────
// 同時作答的規則（不需要伺服器）：node test/simul.mjs
// 檢查：雙方同一回合都能出牌、作答結果只給自己、結算前不扣血、
//       一方先結束 → 另一方剩 lastCallSeconds 秒、雙方都結束才結算、
//       這回合答對的防禦擋這回合的攻擊、時間到一起結算、同時倒下的勝負
// ─────────────────────────────────────────────────────────────
import * as E from '../src/engine.js';

let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('  ✔', label); } else { fail++; console.log('  ✘', label); } };
const throwsCode = (fn, code) => { try { fn(); return false; } catch (e) { return e.code === code; } };

function rng32(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const grade = { scores: { 國文: 80, 英文: 80, 數學: 60 } };
const qs = Array.from({ length: 60 }, (_, i) => ({ id: 'b:q' + i, text: 'Q' + i, options: ['a', 'b', 'c', 'd'], answer: 0, star: 1 + (i % 5), explain: '解析' + i }));
const qmap = new Map(qs.map(q => [q.id, q]));
const player = (uid, no) => ({ uid, studentNo: no, name: no, className: '', grade, mastery: {} });
const S = { turnSeconds: 120, lastCallSeconds: 60, revealSeconds: 5 };
const newGame = (seed = 1) => E.createGame({ players: [player('a', 's1'), player('b', 's2')], bank: { questions: qs }, settings: S, now: 0, rng: rng32(seed) });
/** 給玩家塞一張指定的牌 */
const give = (g, pi, id, type, star, extra = {}) => { const c = { id, type, star, qid: 'b:q' + (star - 1), ...extra }; g.P[pi].hand.push(c); return c; };

console.log('▶ 同一回合雙方都能出牌');
{
  const g = newGame();
  ok(g.turnNo === 1 && g.deadline === 120_000 && g.P.every(p => !p.done && p.hand.length === 7), '開局：第 1 回合、120 秒、雙方各 7 張');
  give(g, 0, 'A1', 'atk', 3); give(g, 1, 'B1', 'atk', 2);
  const hp = g.P.map(p => p.hp);
  const e0 = E.answerCard(g, qmap, 0, 'A1', 0, 1000, 5000);
  const e1 = E.answerCard(g, qmap, 1, 'B1', 0, 1000, 6000);
  ok(e0.length === 2 && e1.length === 2, '甲、乙同一回合都能作答（不用等對方）');
  const mine = e0.find(e => e.e === 'card'), other = e0.find(e => e.e === 'oppPlayed');
  ok(mine.to === 0 && mine.ok && mine.answer === 0, '作答結果（對錯、正解）只送給作答的人');
  ok(other.to === 1 && other.card === undefined && other.ok === undefined && other.n === 1, '對手只知道「又出了一張」，不知道是哪張、對錯');
  ok(g.P[0].hp === hp[0] && g.P[1].hp === hp[1], '答對攻擊牌，還沒結算前不扣血');
  give(g, 0, 'A2', 'atk', 1);
  ok(throwsCode(() => E.openCard(g, 0, 'A2', 7000), 'atk_used'), '每人每回合只能出 1 張攻擊牌');
  const v1 = E.viewFor(g, qmap, 1, 7000);
  ok(v1.P[1].played.length === 1 && v1.P[1].played[0].ok === true && v1.P[0].played === undefined && v1.P[0].playedCount === 1, '畫面：自己答過的牌和對錯看得到；對手只看得到張數');
  ok(!JSON.stringify(v1).includes('"answer"'), '畫面資料裡沒有正確答案');
}

console.log('▶ 一方先按回合結束');
{
  const g = newGame(2);
  give(g, 0, 'A1', 'def', 2);
  const ev = E.endTurn(g, qmap, 1, 10_000);
  ok(ev.length === 1 && ev[0].e === 'done' && ev[0].pi === 1 && g.deadline === 70_000, '乙在第 10 秒結束 → 甲只剩 60 秒（截止時間從 120 秒變 70 秒）');
  ok(throwsCode(() => E.openCard(g, 1, g.P[1].hand[0].id, 11_000), 'done'), '已經結束的人不能再出牌');
  ok(throwsCode(() => E.endTurn(g, qmap, 1, 11_000), 'done'), '不能重複按回合結束');
  E.answerCard(g, qmap, 0, 'A1', 0, 0, 20_000);
  ok(g.P[0].played.length === 1, '甲在剩下的時間內照樣可以作答');
  const g2 = newGame(3);
  E.endTurn(g2, qmap, 0, 100_000);
  ok(g2.deadline === 120_000, '本來剩不到 60 秒 → 截止時間不變');
  ok(E.checkTimeout(g, qmap, 69_000) === null, '甲的時間還沒到 → 不結算');
  const te = E.checkTimeout(g, qmap, 70_100, rng32(9));
  const re = te.find(e => e.e === 'roundEnd');
  ok(re && re.reason === 'timeout' && g.turnNo === 2, '甲時間到還沒按結束 → 一起結算，進入第 2 回合');
  ok(g.P.every(p => !p.done && p.played.length === 0) && g.deadline === g.revealUntil + 120_000, '新回合：雙方都能再出牌，回合時間重新計算（公布答案後 120 秒）');
}

console.log('▶ 雙方都結束才結算：防禦先、攻擊同時');
{
  const g = newGame(4);
  const a = g.P[0], b = g.P[1];
  give(g, 0, 'A1', 'atk', 3); give(g, 0, 'AD', 'def', 2);
  give(g, 1, 'B1', 'atk', 2); give(g, 1, 'BD', 'def', 4); give(g, 1, 'BS', 'skl', 3, { skill: 'heal' });
  const hp0 = a.hp, hp1 = b.hp;
  E.answerCard(g, qmap, 0, 'A1', 0, 0, 1000);
  E.answerCard(g, qmap, 0, 'AD', 2, 0, 2000);   // 甲的防禦答錯
  E.answerCard(g, qmap, 1, 'BD', 0, 0, 3000);   // 乙的防禦答對（這回合就擋）
  E.answerCard(g, qmap, 1, 'B1', 0, 0, 4000);
  E.answerCard(g, qmap, 1, 'BS', 0, 0, 5000);
  E.endTurn(g, qmap, 0, 6000);
  const ev = E.endTurn(g, qmap, 1, 7000, rng32(5));
  const re = ev.find(e => e.e === 'roundEnd');
  ok(re && re.reason === 'end', '雙方都按結束 → 馬上結算');
  const dmgToB = Math.max(0, a.atk * 3 - b.def * 4), dmgToA = Math.max(0, b.atk * 2 - 0);
  const healB = b.atk * 3;   // 乙的治癒在下一回合開始時回血
  ok(b.hp === Math.min(b.maxHp, Math.max(0, hp1 - dmgToB) + healB) && a.hp === Math.max(0, hp0 - dmgToA), '傷害 = 攻擊力×星級 − 對方這回合的防禦力×防禦星級（甲的防禦答錯，沒有防禦）');
  const c0 = re.clash.find(r => r.pi === 0), c1 = re.clash.find(r => r.pi === 1);
  ok(c0.atk && c0.atk.star === 3 && c0.atk.shielded && c0.def === 0, '結算結果：甲 3★ 攻擊被乙的防禦減傷、甲沒有防禦');
  ok(c1.def === 4 && c1.atk.star === 2 && c1.skills.length === 1 && c1.skills[0].skill === 'heal', '結算結果：乙 4★ 防禦、2★ 攻擊、治癒技能');
  ok(re.reveal.length === 5 && re.reveal.some(h => h.pi === 0) && re.reveal.some(h => h.pi === 1) && re.reveal.every(h => typeof h.q.answer === 'number'), '公布雙方這回合的全部題目和答案');
  ok(!JSON.stringify(re.clash).match(/dmg|hp"/), '結算結果沒有傷害、血量數字');
  ok(ev.some(e => e.e === 'roundStart' && e.turnNo === 2) && ev.some(e => e.e === 'heal' && e.pi === 1), '技能下一回合生效（乙回血）');
}

console.log('▶ 同時倒下');
{
  const g = newGame(6);
  g.P[0].hp = 10; g.P[1].hp = 10; g.P[0].def = 0; g.P[1].def = 0;
  g.P[0].atk = 100; g.P[1].atk = 50;
  give(g, 0, 'A1', 'atk', 1); give(g, 1, 'B1', 'atk', 1);
  E.answerCard(g, qmap, 0, 'A1', 0, 0, 1000); E.answerCard(g, qmap, 1, 'B1', 0, 0, 1000);
  E.endTurn(g, qmap, 0, 2000); E.endTurn(g, qmap, 1, 2000);
  ok(g.over && g.winner === 0 && g.endReason === 'ko', '雙方都打到 0 血：剩餘血量比例高的一方（被打得少的）獲勝');
  const g2 = newGame(7);
  g2.P.forEach(p => { p.hp = 10; p.def = 0; p.atk = 80; p.maxHp = 1000; });
  give(g2, 0, 'A1', 'atk', 1); give(g2, 1, 'B1', 'atk', 1);
  E.answerCard(g2, qmap, 0, 'A1', 0, 0, 1000); E.answerCard(g2, qmap, 1, 'B1', 0, 0, 1000);
  E.endTurn(g2, qmap, 1, 2000); const ev = E.endTurn(g2, qmap, 0, 2000);
  ok(g2.over && g2.winner === -1 && g2.endReason === 'draw' && ev.find(e => e.e === 'roundEnd').revealSeconds === 0, '完全一樣 → 平手，直接進結算畫面');
  const rec = E.exportRecord(g2, qmap, { battleId: 'x' });
  ok(rec.players.every(p => p.result === 'none') && rec.answers.length === 2, '平手的紀錄：雙方都不算輸贏，作答都有記下');
}

console.log('▶ 時間到還開著的題目');
{
  const g = newGame(8);
  const c = g.P[1].hand[0];
  E.recordTimeout(g, qmap, 1, c.id, 1000, 120_000);
  const ev = E.checkTimeout(g, qmap, 120_500, rng32(1));
  const re = ev.find(e => e.e === 'roundEnd');
  ok(re.reveal.length === 1 && re.reveal[0].timeout && re.reveal[0].pi === 1, '開著沒答完的題目記為「未作答」，一起公布');
}

console.log(`\n結果：${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);
