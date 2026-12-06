// ─────────────────────────────────────────────────────────────
// 模擬兩台裝置連線對戰（需先啟動本機伺服器：npm run dev）
//   node test/sim.mjs [伺服器網址，預設 http://127.0.0.1:8787]
// 會檢查：登入驗證、非玩家擋下、題目不含答案、一回合一張攻擊牌、
//         回合結束公布答案、超時判定、打到分出勝負、結束後寫入的紀錄。
// ─────────────────────────────────────────────────────────────
import WebSocket from 'ws';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const WS = BASE.replace(/^http/, 'ws');
const ORIGIN = 'http://localhost:8080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('  ✔', label); } else { fail++; console.log('  ✘', label); } };

function connect(path, token) {
  return new Promise((res, rej) => {
    const ws = new WebSocket(`${WS}${path}?token=${encodeURIComponent(token)}`, { headers: { origin: ORIGIN } });
    const c = { ws, inbox: [], waiters: [] };
    ws.on('message', d => {
      const m = JSON.parse(d.toString());
      const w = c.waiters.find(w => w.pred(m));
      if (w) { c.waiters.splice(c.waiters.indexOf(w), 1); w.res(m); } else c.inbox.push(m);
      if (m.view) c.view = m.view;
      if (m.review) c.review = m.review;
    });
    ws.on('open', () => res(c));
    ws.on('unexpected-response', (_, r) => rej(new Error('HTTP ' + r.statusCode)));
    ws.on('error', rej);
    c.send = o => ws.send(JSON.stringify(o));
    c.req = (o, pred, ms) => { c.inbox.length = 0; c.send(o); return c.wait(pred, ms); };   // 清掉舊訊息再送
    c.wait = (pred, ms = 8000) => {
      const i = c.inbox.findIndex(pred);
      if (i >= 0) return Promise.resolve(c.inbox.splice(i, 1)[0]);
      return new Promise((res, rej) => {
        const w = { pred, res }; c.waiters.push(w);
        setTimeout(() => { if (c.waiters.includes(w)) { c.waiters.splice(c.waiters.indexOf(w), 1); rej(new Error('等待逾時')); } }, ms);
      });
    };
  });
}
const has = (o, key) => JSON.stringify(o).includes(`"${key}"`);

console.log('▶ 1. 伺服器與登入驗證');
const h = await (await fetch(BASE + '/health')).json();
ok(h.ok && h.mode === 'dev', '伺服器在線（模擬模式）');
try { await connect('/ws/lobby/520001', ''); ok(false, '沒有登入應被拒絕'); } catch (e) { ok(/401/.test(e.message), '沒有登入憑證 → 拒絕（401）'); }

console.log('▶ 2. 教室大廳：上線、挑戰、接受');
const A = await connect('/ws/lobby/520001', 'dev:11201');
const B = await connect('/ws/lobby/520001', 'dev:11202');
const hello = await A.wait(m => m.t === 'hello');
ok(hello.room.name === '一年級綜合擂台', '進入教室「一年級綜合擂台」');
const pres = await A.wait(m => m.t === 'presence' && m.online.length === 2);
ok(pres.online.map(x => x.name).sort().join() === ['陳冠宇', '林欣妤'].sort().join(), '線上名單看得到兩位同學');
A.send({ t: 'challenge', to: '11202' });
const ch = await B.wait(m => m.t === 'challenged');
ok(ch.from.name === '陳冠宇', '林欣妤收到陳冠宇的挑戰');
B.send({ t: 'accept', from: '11201' });
const [sa, sb] = await Promise.all([A.wait(m => m.t === 'start'), B.wait(m => m.t === 'start')]);
ok(sa.battleId && sa.battleId === sb.battleId, '雙方拿到同一個對戰房間');
const battleId = sa.battleId;

console.log('▶ 3. 進入對戰房間');
try { await connect('/ws/battle/' + battleId, 'dev:11203'); ok(false, '非玩家應被拒絕'); } catch (e) { ok(/403/.test(e.message), '不是這場的同學連不進來（403）'); }
const P = [await connect('/ws/battle/' + battleId, 'dev:11201'), await connect('/ws/battle/' + battleId, 'dev:11202')];
await Promise.all(P.map(p => p.wait(m => m.t === 'state')));
ok(P[0].view.me === 0 && P[1].view.me === 1, '雙方各自拿到自己的畫面');
ok(P[0].view.P[0].hand.length === 7 && P[0].view.P[1].hand === undefined, '自己看得到 7 張手牌，看不到對方的牌');
ok(!has(P[0].view, 'answer') && !has(P[1].view, 'answer'), '送到瀏覽器的題目裡沒有答案');
ok(P[0].view.P[0].hp === 824 && P[0].view.P[0].atk === 79 && P[0].view.P[0].def === 46, '數值照公式：陳冠宇 平均 412÷5=82.4，HP 82.4×10 = 824、攻 (82+76)÷2=79、防 91×0.5=46');

console.log('▶ 4. 出牌規則');
let me = P[0].view.turn, cur = P[me], other = P[1 - me];
await sleep(300);
const atks = cur.view.P[me].hand.filter(c => c.type === 'atk');
cur.send({ t: 'answer', card: atks[0].id, k: 0 });
ok((await cur.wait(m => m.t === 'error')).code === 'not_open', '沒有點開卡牌就直接作答 → 擋下');
other.send({ t: 'open', card: atks[0].id });
ok((await other.wait(m => m.t === 'error')).code === 'not_your_turn', '不是自己的回合不能出牌');
cur.send({ t: 'open', card: atks[0].id });
await cur.wait(m => m.t === 'opened');
const seen = await other.wait(m => m.t === 'oppOpen');
ok(seen.card.q.text && !has(seen, 'answer'), '對手看得到「正在作答」的題目，但沒有答案');
cur.send({ t: 'answer', card: atks[0].id, k: 1 });
const up = await cur.wait(m => m.t === 'update');
const ev = up.events.find(e => e.e === 'card');
ok(ev && typeof ev.answer === 'number', `作答後公布結果（${ev.ok ? '答對' : '答錯'}，正解 ${'ABCD'[ev.answer]}）`);
const atk2 = cur.view.P[me].hand.find(c => c.type === 'atk');
if (atk2) {
  cur.send({ t: 'open', card: atk2.id });
  ok((await cur.wait(m => m.t === 'error')).code === 'atk_used', '同一回合第二張攻擊牌 → 擋下');
}
cur.send({ t: 'end' });
const te = (await other.wait(m => m.t === 'update' && m.events.some(e => e.e === 'turnEnd'))).events.find(e => e.e === 'turnEnd');
ok(te.reveal.length === 1 && typeof te.reveal[0].q.answer === 'number' && te.revealSeconds === 2, '回合結束：公布本回合 1 題的答案（模擬設定 2 秒）');
const nextP = other.view.turn;
ok(nextP === 1 - me, '換對手的回合');
other.send({ t: 'open', card: other.view.P[nextP].hand[0].id });
ok((await other.wait(m => m.t === 'error')).code === 'revealing', '公布答案的時間內，對手還不能出牌');

console.log('▶ 5. 超時判定（回合 20 秒，模擬時縮短）');
cur.send({ t: 'tick' });
await cur.wait(m => m.t === 'state');
ok(cur.view.turn === nextP, '時間還沒到就回報超時 → 伺服器不理會');
await sleep(Math.max(0, other.view.revealUntil - other.view.serverNow) + 100);
const idleCard = other.view.P[nextP].hand[0];
await other.req({ t: 'open', card: idleCard.id }, m => m.t === 'opened');   // 點開題目後不作答
const waitMs = other.view.deadline - other.view.serverNow + 300;
console.log(`    （等待 ${Math.round(waitMs / 1000)} 秒，讓 ${other.view.P[nextP].name} 的回合超時）`);
await sleep(waitMs);
const tu = await cur.req({ t: 'tick' }, m => m.t === 'update' && m.events.some(e => e.e === 'turnEnd'));
const tev = tu.events.find(e => e.e === 'turnEnd');
ok(tev.reason === 'timeout' && cur.view.turn === me, '時間到 → 視為放棄攻擊，換回來');
ok(tev.reveal.length === 1 && tev.reveal[0].timeout, '題目開著沒答完 → 記為「未作答」並公布答案');

console.log('▶ 6. 打到分出勝負');
let rounds = 0;
const learned = new Map();   // 從公布的答案學起來（模擬程式本身拿不到答案）
while (!P[0].view.over && rounds < 300) {
  rounds++;
  await P[0].req({ t: 'sync' }, m => m.t === 'state');
  if (P[0].view.over) break;
  const t = P[0].view.turn, c = P[t];
  await sleep(Math.max(0, P[0].view.revealUntil - P[0].view.serverNow) + 50);
  await c.req({ t: 'sync' }, m => m.t === 'state');
  const hand = c.view.P[t].hand;
  const plays = [hand.find(x => x.type === 'def'), hand.find(x => x.type === 'skl'), hand.find(x => x.type === 'atk')].filter(Boolean);
  for (const card of plays) {
    if (c.view.over) break;
    const r = await c.req({ t: 'open', card: card.id }, m => m.t === 'opened' || m.t === 'error');
    if (r.t === 'error') { console.log('    open error', r.code); continue; }
    // 模擬程式拿不到答案（伺服器不給）：沒看過的題目隨機猜，看過答案的就答對
    const k = learned.has(card.q.text) ? learned.get(card.q.text) : Math.floor(Math.random() * 4);
    const ra = await c.req({ t: 'answer', card: card.id, k }, m => m.t === 'update' || m.t === 'error');
    const ce = ra.events?.find(e => e.e === 'card'); if (ce) learned.set(card.q.text, ce.answer);
    if (ra.t === 'error') console.log('    answer error', ra);
  }
  if (!c.view.over) { const re = await c.req({ t: 'end' }, m => m.t === 'update' || m.t === 'error'); if (re.t === 'error') console.log('    end error', re); }
}
const v = P[0].view;
ok(v.over && v.winner >= 0, `第 ${v.turnNo} 回合分出勝負：${v.P[v.winner]?.name} 獲勝（HP ${v.P[0].hp} vs ${v.P[1].hp}）`);
await sleep(300);
ok(Array.isArray(P[0].review) && P[0].review.length === v.P[0].answered + v.P[1].answered, `結算可回顧全場 ${P[0].review.length} 題（含答案）`);

console.log('▶ 7. 寫進資料庫的紀錄');
await sleep(500);
const rec = await (await fetch(`${BASE}/dev/record/${battleId}`)).json();
ok(rec && rec.answers.length === P[0].review.length, `對戰紀錄含每一題作答（${rec?.answers.length} 筆）`);
ok(rec.players.every(p => ['win', 'lose'].includes(p.result)), '雙方勝負已記錄');
ok(rec.answers.some(a => a.timeout), '超時未作答也有記錄');
const totalCorrect = rec.answers.filter(a => a.correct).length;
ok(totalCorrect === v.P[0].correct + v.P[1].correct, `答對題數一致（${totalCorrect} 題）`);
console.log(`\n  📊 本場：${v.turnNo} 回合、${rec.answers.length} 題`);
console.log(`     房間儲存寫入 ${rec._rows} 筆；Firestore：進大廳每人讀 2 次＋開局讀 4 次，結束寫 3 次`);

P.forEach(p => p.ws.close()); A.ws.close(); B.ws.close();
console.log(`\n結果：${pass} 項通過，${fail} 項失敗`);
export const result = { pass, fail };
if (!process.env.NO_EXIT) process.exit(fail ? 1 : 0);
