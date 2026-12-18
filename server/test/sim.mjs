// ─────────────────────────────────────────────────────────────
// 模擬兩台裝置連線對戰（需先啟動本機伺服器：npm run dev）
//   node test/sim.mjs [伺服器網址，預設 http://127.0.0.1:8787]
// 會檢查：登入驗證、非玩家擋下、題目不含答案、雙方同時作答、作答結果只給自己、
//         一方先結束另一方時間縮短、一起結算、超時判定、打到分出勝負、結束後寫入的紀錄。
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
const has = (o, key) => JSON.stringify(o).includes(`"${key}":`);

async function call(method, path, body, token) {
  const r = await fetch(`${BASE}/api/${path}`, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
}
const SETUP = process.env.SETUP_CODE || 'dev-setup-code-for-local-test';
/** 先登入、再把初始密碼改成自己的密碼，回傳新的登入憑證 */
async function firstLogin(school, user, code, pw) {
  const r = await call('POST', 'auth/login', { school, username: user, password: code });
  return (await call('POST', 'me/password', { password: pw }, r.token)).token;
}

console.log('▶ 0. 準備：學校、註冊組、學生、題庫、教室');
if ((await call('GET', 'setup')).needed) await call('POST', 'setup', { code: SETUP, username: 'boss', password: 'boss-pass-1' });
const SUPER = (await call('POST', 'auth/login', { school: '', username: 'boss', password: 'boss-pass-1' })).token;
const sch = 'sim' + Date.now().toString(36).slice(-5);
const reg = (await call('POST', 'schools', { code: sch, name: '模擬高中', regUsername: 'reg', regName: '註冊組' }, SUPER)).registrar;
const REG = await firstLogin(sch, 'reg', reg.code, 'reg-pass-1');
await call('PUT', 'settings', { hpMul: 10, subjectCount: 5, defMul: 0.5, handSize: 7, handMin: 3, handMax: 10, turnSeconds: 20, lastCallSeconds: 10, revealSeconds: 2 }, REG);
const imp = await call('POST', 'grades', { records: [
  { studentNo: '11201', name: '陳冠宇', className: '一年一班', chinese: 82, english: 76, math: 91, total: 412 },
  { studentNo: '11202', name: '林欣妤', className: '一年一班', chinese: 90, english: 95, math: 64, total: 430 },
  { studentNo: '11203', name: '王小明', className: '一年二班', chinese: 70, english: 70, math: 70, total: 350 },
] }, REG);
const code = Object.fromEntries(imp.created.map(x => [x.studentNo, x.code]));
const TK = {};
for (const no of ['11201', '11202', '11203']) TK[no] = await firstLogin(sch, no, code[no], 'stu-pass-' + no);
const qs = Array.from({ length: 40 }, (_, i) => ({ text: `第 ${i + 1} 題：${i} + 1 = ?`, options: [String(i + 1), String(i + 2), String(i), String(i + 3)], answer: 0, star: (i % 5) + 1, subject: '數學' }));
const bank = (await call('POST', 'banks', { name: '模擬題庫', questions: qs }, REG)).bank;
const room = (await call('POST', 'rooms', { name: '一年級綜合擂台', bankIds: [bank.id] }, REG)).room;
ok(room?.code && Object.keys(TK).length === 3, `建立教室 #${room?.code}，3 位學生已登入`);
const ROOM = '/ws/lobby/' + room.code;

console.log('▶ 1. 伺服器與登入驗證');
const h = await (await fetch(BASE + '/health')).json();
ok(h.ok && h.mode === 'dev', '伺服器在線（模擬模式）');
try { await connect(ROOM, ''); ok(false, '沒有登入應被拒絕'); } catch (e) { ok(/401/.test(e.message), '沒有登入憑證 → 拒絕（401）'); }
try { await connect(ROOM, REG); ok(false, '註冊組不能進對戰大廳'); } catch (e) { ok(/403/.test(e.message), '老師／註冊組不能進對戰大廳（403）'); }

console.log('▶ 2. 教室大廳：上線、挑戰、接受');
const A = await connect(ROOM, TK['11201']);
const B = await connect(ROOM, TK['11202']);
const hello = await A.wait(m => m.t === 'hello');
ok(hello.room.name === '一年級綜合擂台', '進入教室「一年級綜合擂台」');
const pres = await A.wait(m => m.t === 'presence' && m.online.length === 2);
ok(pres.online.map(x => x.name).sort().join() === ['陳○宇', '林○妤'].sort().join(), '線上名單看得到兩位同學（名字第二個字是 ○）');
ok(!JSON.stringify(pres).includes('11202') && !JSON.stringify(pres).includes('林欣妤'), '線上名單沒有學號和完整姓名');
const bUid = pres.online.find(x => x.name === '林○妤').uid;
A.send({ t: 'challenge', to: bUid });
const ch = await B.wait(m => m.t === 'challenged');
ok(ch.from.name === '陳○宇', '林○妤收到陳○宇的挑戰');
B.send({ t: 'accept', from: ch.from.uid });
const [sa, sb] = await Promise.all([A.wait(m => m.t === 'start'), B.wait(m => m.t === 'start')]);
ok(sa.battleId && sa.battleId === sb.battleId, '雙方拿到同一個對戰房間');
const battleId = sa.battleId;

console.log('▶ 3. 進入對戰房間');
try { await connect('/ws/battle/' + battleId, TK['11203']); ok(false, '非玩家應被拒絕'); } catch (e) { ok(/403/.test(e.message), '不是這場的同學連不進來（403）'); }
const P = [await connect('/ws/battle/' + battleId, TK['11201']), await connect('/ws/battle/' + battleId, TK['11202'])];
await Promise.all(P.map(p => p.wait(m => m.t === 'state')));
ok(P[0].view.me === 0 && P[1].view.me === 1, '雙方各自拿到自己的畫面');
ok(P[0].view.P[0].hand.length === 7 && P[0].view.P[1].hand === undefined, '自己看得到 7 張手牌，看不到對方的牌');
ok(!has(P[0].view, 'answer') && !has(P[1].view, 'answer'), '送到瀏覽器的題目裡沒有答案');
const p0 = P[0].view.P[0];
ok(p0.hpLv === 9 && p0.atkLv === 8 && p0.defLv === 10 && p0.hpPct === 100, '等級照分數：平均 82.4 → 血 Lv.9、(82+76)÷2=79 → 攻 Lv.8、數學 91 → 防 Lv.10');
ok(!has(P[0].view, 'hp') && !has(P[0].view, 'atk') && !has(P[0].view, 'def') && !has(P[0].view, 'dmgDealt'), '畫面資料裡沒有血量、攻擊、防禦、傷害的數字');

console.log('▶ 4. 同時作答');
await sleep(300);
const [X, Y] = P;
const hx = X.view.P[0].hand, hy = Y.view.P[1].hand;
const ax = hx.find(c => c.type === 'atk'), ay = hy.find(c => c.type === 'atk');
X.send({ t: 'answer', card: ax.id, k: 0 });
ok((await X.wait(m => m.t === 'error')).code === 'not_open', '沒有點開卡牌就直接作答 → 擋下');
// 雙方同時點開、同時作答
const [ox, oy] = await Promise.all([X.req({ t: 'open', card: ax.id }, m => m.t === 'opened' || m.t === 'error'), Y.req({ t: 'open', card: ay.id }, m => m.t === 'opened' || m.t === 'error')]);
ok(ox.t === 'opened' && oy.t === 'opened', '雙方同一時間都能點開自己的牌（不用輪流）');
await sleep(200);
ok(!X.inbox.some(m => m.t === 'oppOpen') && !Y.inbox.some(m => m.t === 'oppOpen'), '對手看不到你點開了哪張牌');
const hpBefore = X.view.P[1].hpPct;
X.inbox.length = 0; Y.inbox.length = 0;
X.send({ t: 'answer', card: ax.id, k: 1 });
const ux = await X.wait(m => m.t === 'update');
const uy = await Y.wait(m => m.t === 'update');
const ev = ux.events.find(e => e.e === 'card');
ok(ev && typeof ev.answer === 'number', `作答後馬上知道對錯（${ev.ok ? '答對' : '答錯'}，正解 ${'ABCD'[ev.answer]}）`);
ok(!uy.events.some(e => e.e === 'card') && uy.events.some(e => e.e === 'oppPlayed') && !has(uy, 'answer') && uy.view.P[0].played === undefined && uy.view.P[0].playedCount === 1, '對手只收到「出了 1 張」，看不到題目、對錯和答案');
ok(X.view.P[0].played.length === 1 && X.view.P[0].played[0].id === ax.id && typeof X.view.P[0].played[0].ok === 'boolean', '答過的牌放在「這回合已出」，標示對錯（畫面會移到最前面）');
ok(X.view.P[1].hpPct === hpBefore, '還沒結算，不扣血');
const ry = await Y.req({ t: 'answer', card: ay.id, k: 0 }, m => m.t === 'update' || m.t === 'error');
ok(ry.t === 'update', '乙同一回合也能作答');
const ax2 = X.view.P[0].hand.find(c => c.type === 'atk');
if (ax2) ok((await X.req({ t: 'open', card: ax2.id }, m => m.t === 'error')).code === 'atk_used', '每人每回合第二張攻擊牌 → 擋下');
const dl0 = X.view.deadline;
await X.req({ t: 'end' }, m => m.t === 'update');
const de = await Y.wait(m => m.t === 'update' && m.events.some(e => e.e === 'done'));
ok(Y.view.deadline < dl0 && Y.view.deadline - Y.view.serverNow <= 10_000 + 500, '甲先按回合結束 → 乙剩下的時間縮短（模擬設定 10 秒）');
ok((await X.req({ t: 'open', card: X.view.P[0].hand[0].id }, m => m.t === 'error')).code === 'done', '已經結束的人不能再出牌');
void de;
await Y.req({ t: 'end' }, m => m.t === 'update' && m.events.some(e => e.e === 'roundEnd'));
const re = (await X.wait(m => m.t === 'update' && m.events.some(e => e.e === 'roundEnd'))).events.find(e => e.e === 'roundEnd');
ok(re.reveal.length === 2 && re.reveal.some(h => h.pi === 0) && re.reveal.some(h => h.pi === 1) && re.revealSeconds === 2, '雙方都結束 → 一起結算，公布雙方的題目和答案（模擬設定 2 秒）');
ok(re.clash.length === 2 && re.clash.every(r => !has(r, 'dmg')), '結算結果只有攻擊、防禦、技能的星級與打中的程度，沒有數字');
ok(X.view.turnNo === 2 && !X.view.P[0].done && !X.view.P[1].done, '進入第 2 回合，雙方重新作答');
ok((await X.req({ t: 'open', card: X.view.P[0].hand[0].id }, m => m.t === 'error' || m.t === 'opened')).code === 'revealing', '公布答案的時間內，誰都還不能出牌');

console.log('▶ 5. 超時判定（回合 20 秒，模擬時縮短）');
X.send({ t: 'tick' });
await X.wait(m => m.t === 'state');
ok(X.view.turnNo === 2, '時間還沒到就回報超時 → 伺服器不理會');
await sleep(Math.max(0, X.view.revealUntil - X.view.serverNow) + 100);
await X.req({ t: 'sync' }, m => m.t === 'state'); await Y.req({ t: 'sync' }, m => m.t === 'state');
const idleCard = Y.view.P[1].hand[0];
await Y.req({ t: 'open', card: idleCard.id }, m => m.t === 'opened');   // 乙點開題目後不作答
await X.req({ t: 'end' }, m => m.t === 'update');
const waitMs = Y.view.deadline - Y.view.serverNow + 300;
console.log(`    （等待 ${Math.round(waitMs / 1000)} 秒，讓乙的時間用完）`);
await sleep(waitMs);
const tu = await X.req({ t: 'tick' }, m => m.t === 'update' && m.events.some(e => e.e === 'roundEnd'));
const tev = tu.events.find(e => e.e === 'roundEnd');
ok(tev.reason === 'timeout' && X.view.turnNo === 3, '甲已結束、乙時間到還沒按 → 一起結算，進入第 3 回合');
ok(tev.reveal.length === 1 && tev.reveal[0].timeout && tev.reveal[0].pi === 1, '乙開著沒答完的題目 → 記為「未作答」並公布答案');

console.log('▶ 6. 打到分出勝負（雙方同時出牌）');
let rounds = 0;
const learned = new Map();   // 從公布的答案學起來（模擬程式本身拿不到答案）
for (const c of P) c.ws.on('message', d => { const m = JSON.parse(d.toString()); for (const e of m.events || []) if (e.e === 'roundEnd') for (const h of e.reveal) learned.set(h.q.text, h.q.answer); });
async function playRound(c, pi) {
  await c.req({ t: 'sync' }, m => m.t === 'state');
  if (c.view.over) return;
  await sleep(Math.max(0, c.view.revealUntil - c.view.serverNow) + 50);
  await c.req({ t: 'sync' }, m => m.t === 'state');
  const turn = c.view.turnNo;
  const hand = c.view.P[pi].hand;
  const plays = [hand.find(x => x.type === 'def'), hand.find(x => x.type === 'skl'), hand.find(x => x.type === 'atk')].filter(Boolean);
  for (const card of plays) {
    if (c.view.over || c.view.turnNo !== turn) return;
    const r = await c.req({ t: 'open', card: card.id }, m => m.t === 'opened' || m.t === 'error');
    if (r.t === 'error') continue;
    const k = learned.has(card.q.text) ? learned.get(card.q.text) : Math.floor(Math.random() * 4);
    await c.req({ t: 'answer', card: card.id, k }, m => m.t === 'update' || m.t === 'error');
  }
  if (!c.view.over && c.view.turnNo === turn) await c.req({ t: 'end' }, m => m.t === 'update' || m.t === 'error');
}
while (!P[0].view.over && rounds < 200) {
  rounds++;
  await Promise.all([playRound(P[0], 0), playRound(P[1], 1)]);   // 雙方同時作答
  await sleep(100);
  await P[0].req({ t: 'sync' }, m => m.t === 'state');
}
const v = P[0].view;
ok(v.over && (v.winner >= 0 || v.endReason === 'draw'), `第 ${v.turnNo} 回合分出勝負：${v.P[v.winner]?.name} 獲勝（血量 ${v.P[0].hpPct}% vs ${v.P[1].hpPct}%）`);
ok(v.log.every(l => !/\d{2,}/.test(l.text)), '對戰紀錄文字裡沒有傷害或血量數字');
await sleep(300);
ok(Array.isArray(P[0].review) && P[0].review.length === v.P[0].answered + v.P[1].answered, `結算可回顧全場 ${P[0].review.length} 題（含答案）`);

console.log('▶ 7. 寫進資料庫的紀錄');
await sleep(500);
const rec = await (await fetch(`${BASE}/dev/record/${battleId}`)).json();
ok(rec && rec.answers.length === P[0].review.length, `對戰紀錄含每一題作答（${rec?.answers.length} 筆）`);
ok(rec.players.every(p => ['win', 'lose'].includes(p.result)) || rec.endReason === 'draw', '雙方勝負已記錄');
ok(rec.answers.some(a => a.timeout), '超時未作答也有記錄');
const totalCorrect = rec.answers.filter(a => a.correct).length;
ok(totalCorrect === v.P[0].correct + v.P[1].correct, `答對題數一致（${totalCorrect} 題）`);
// 熟練度：每位學生在這個題庫的等級＝依作答順序重算的結果（答對 +1、答錯或時間到 −2，0～5）
{
  const ms = rec._mastery || [];
  ok(ms.length === 2 && ms.every(m => m.key === `${sch}|${m.data.studentNo}|${bank.id}` && m.data.bankId === bank.id), `結束時寫回 2 位學生在這個題庫的熟練度`);
  let same = true;
  for (const m of ms) {
    const exp = {};
    for (const a of rec.answers.filter(a => a.studentNo === m.data.studentNo)) {
      const k = a.questionId.split(':')[1], lv = exp[k] || 0;
      exp[k] = a.correct ? Math.min(5, lv + 1) : Math.max(0, lv - 2);
    }
    Object.keys(exp).forEach(k => { if (!exp[k]) delete exp[k]; });
    if (JSON.stringify(Object.entries(exp).sort()) !== JSON.stringify(Object.entries(m.data.q).sort())) same = false;
  }
  ok(same && ms.some(m => Object.keys(m.data.q).length), '熟練度與作答結果一致（答對的題目記下等級，題目編號不含題庫編號）');
}
console.log('▶ 8. 個人等級、精元值');
{
  const { growthOf, expGain, totalAvg } = await import('../src/formula.js');
  const gr = Object.fromEntries((imp.records || []).map(x => [x.studentNo, x]));
  const essOk = rec.players.every(p => p.gain.ess === rec.answers.filter(a => a.studentNo === p.studentNo && a.correct).reduce((s, a) => s + a.star, 0));
  ok(essOk, '精元值 = 這場答對題目的星數加總：' + rec.players.map(p => `${p.name} +${p.gain.ess}`).join('、'));
  ok(rec.players.every(p => p.hpTaken <= p.dmgDealt && p.hpTaken > 0) && rec.players.some(p => p.hpTaken < p.dmgDealt || rec.players.every(x => x.hpLeft > 0)), '經驗值只算真的打掉的血量（最後一擊多出來的傷害不算）：' + rec.players.map(p => `${p.name} 傷害 ${p.dmgDealt}、打掉 ${p.hpTaken}`).join('、'));
  ok(rec.players.every(p => p.gain.exp >= 0 && Number.isInteger(p.gain.exp)), '經驗值：' + rec.players.map(p => `${p.name} 打掉 ${p.hpTaken} 血 → +${p.gain.exp}`).join('、'));
  ok(P[0].view.gain && P[0].view.gain.exp === rec.players[0].gain.exp && P[1].view.gain.ess === rec.players[1].gain.ess, '結算畫面拿到自己的經驗值、精元值');
  const no = rec.players[0].studentNo, tk = TK[no];
  let me = await call('GET', 'me', null, tk);
  const g = me.growth;
  ok(g && g.essFree === rec.players[0].gain.ess && g.level >= 1 && g.expInto + (g.level > 1 ? 1 : 0) >= 0, `學生拿到自己的成長資料：Lv.${g?.level}、精元值 ${g?.essFree}`);
  ok(!JSON.stringify(me).match(/"(exp|essTotal|atk|def|hp)":\s*\d/), '學生拿不到經驗值累計、能力實際數值');
  let r = await call('POST', 'me/alloc', { stat: 'atk', n: 1 }, tk);
  ok(g.pointsFree ? r.ok : r.status === 400, g.pointsFree ? '有能力點數可以加點' : '沒有能力點數時不能加點');
  r = await call('POST', 'me/infuse', { stat: 'atk', amount: g.essFree + 1 }, tk);
  ok(r.status === 400, '精元值不夠時灌不進去');
  if (g.essFree >= 2) {
    r = await call('POST', 'me/infuse', { stat: 'hp', amount: 1 }, tk);
    const r2 = await call('POST', 'me/infuse', { stat: 'def', amount: g.essFree - 1 }, tk);
    ok(r.ok && r2.ok && r2.growth.essFree === 0 && r2.growth.stat.hp.into === 1 && r2.growth.stat.def.into + 50 * r2.growth.stat.def.plus >= 0, '灌精元值：精元值扣掉、進度增加');
    const both = await Promise.all([call('POST', 'me/infuse', { stat: 'atk', amount: 1 }, tk), call('POST', 'me/infuse', { stat: 'atk', amount: 1 }, tk)]);
    ok(both.every(x => x.status === 400), '精元值用完後同時送出也不會多扣');
  }
  r = await call('POST', 'me/infuse', { stat: 'mp', amount: 1 }, tk);
  ok(r.status === 400, '不正確的能力會被拒絕');
  r = await call('POST', 'me/alloc', { stat: 'atk' }, REG);
  ok(r.status === 403, '只有學生可以加點');
  // 公式
  ok(growthOf({ exp: 100 }).level === 2 && growthOf({ exp: 99 }).level === 1 && growthOf({ exp: 220 }).level === 3 && growthOf({ exp: 220 }).pointsTotal === 6, '升級：100 經驗升 Lv.2、再 120 升 Lv.3，每級 3 點');
  ok(growthOf({ essTotal: 200, essAtk: 110 }).stat.atk.plus === 2 && growthOf({ essTotal: 200, essAtk: 110 }).essFree === 90, '精元值：第 1 點 50、第 2 點 60');
  ok(expGain(500, 70, 80) === 60 && expGain(500, 40, 95) === 100 && expGain(500, 95, 40) === 25 && expGain(500, 70, null) === 50, '經驗值倍率：弱挑戰強最多 ×2、強打弱最少 ×0.5、電腦 ×1');
  void gr; void totalAvg;
}
console.log(`\n  📊 本場：${v.turnNo} 回合、${rec.answers.length} 題`);
console.log(`     房間儲存寫入 ${rec._rows} 筆；D1：開局讀約 4 列，結束時寫入整場紀錄與統計`);

P.forEach(p => p.ws.close()); A.ws.close(); B.ws.close();
console.log(`\n結果：${pass} 項通過，${fail} 項失敗`);
export const result = { pass, fail };
if (!process.env.NO_EXIT) process.exit(fail ? 1 : 0);
