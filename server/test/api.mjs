// ─────────────────────────────────────────────────────────────
// 資料 API ＋ 對戰電腦 測試（需先啟動本機伺服器：npm run dev）
//   node test/api.mjs [伺服器網址，預設 http://127.0.0.1:8787]
// ─────────────────────────────────────────────────────────────
import WebSocket from 'ws';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const WS = BASE.replace(/^http/, 'ws');
const ORIGIN = 'http://localhost:8080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; console.log('  ✔', label); } else { fail++; console.log('  ✘', label); } };
const has = (o, key) => JSON.stringify(o).includes(`"${key}"`);

async function api(token, method, path, body) {
  const r = await fetch(BASE + '/api/' + path, {
    method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json', origin: ORIGIN },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json()) };
}
const ADMIN = 'dev:admin', TEACHER = 'dev:teacher', STU = 'dev:11201';

console.log('▶ 1. 登入與身分');
ok((await api('', 'GET', 'me')).status === 401, '沒有登入 → 401');
const meA = await api(ADMIN, 'GET', 'me');
ok(meA.me?.role === 'admin', '註冊組帳號 → admin');
ok((await api(TEACHER, 'GET', 'me')).me?.role === 'teacher', '老師帳號 → teacher');
const meS = await api(STU, 'GET', 'me');
ok(meS.me?.role === 'student' && meS.grade?.name === '陳冠宇', '學生帳號 → 讀到自己的成績');
ok((await api('dev:99999', 'GET', 'me')).status === 403, '不在成績檔裡的帳號 → 403');
ok((await api(STU, 'POST', 'login')).ok, '記錄登入');

console.log('▶ 2. 權限');
ok((await api(STU, 'GET', 'banks')).status === 403, '學生不能看題庫（答案）');
ok((await api(STU, 'POST', 'grades', { records: [] })).status === 403, '學生不能匯入成績');
ok((await api(TEACHER, 'PUT', 'settings', meA.settings)).status === 403, '老師不能改數值設定');
ok((await api(TEACHER, 'GET', 'staff')).status === 403, '老師不能管理帳號');

console.log('▶ 3. 註冊組：成績、設定、老師帳號');
const g = await api(ADMIN, 'POST', 'grades', { records: [
  { studentNo: '11301', name: '測試甲', className: '一年三班', chinese: 90, english: 80, math: 70, total: 420, avg: 84, exam: '第二次段考', email: 'S11301@school.test' },
  { studentNo: '11302', name: '測試乙', className: '一年三班', chinese: 60, english: 70, math: 80, total: 350, exam: '第二次段考' },
  { studentNo: '', name: '壞資料', chinese: 1, english: 1, math: 1 },
] });
ok(g.saved === 2 && g.errors.length === 1, '匯入成績：2 筆成功、1 筆錯誤被擋下');
const cls = await api(ADMIN, 'GET', 'grades?className=' + encodeURIComponent('一年三班'));
ok(cls.students.length === 2, '依班級查到 2 位學生');
ok((await api(ADMIN, 'GET', 'me')).settings.classes.includes('一年三班'), '班級清單自動加入「一年三班」');
const s2 = { ...meA.settings, revealSeconds: 2, studentEmailPattern: '^s(\\d+)@school\\.test$' };
ok((await api(ADMIN, 'PUT', 'settings', s2)).settings?.studentEmailPattern === s2.studentEmailPattern, '儲存設定（含學生信箱格式）');
ok((await api(ADMIN, 'PUT', 'settings', { ...s2, handMin: 9 })).status === 400, '不合理的手牌設定被擋下');
ok((await api(ADMIN, 'POST', 'staff', { email: 'NewTeacher@school.test', name: '新老師', role: 'teacher' })).ok, '新增老師帳號');
ok((await api(ADMIN, 'GET', 'staff')).staff.some(x => x.email === 'newteacher@school.test'), '帳號列表看得到新老師（信箱轉小寫）');
ok((await api(ADMIN, 'DELETE', 'staff/' + encodeURIComponent('newteacher@school.test'))).ok, '移除老師帳號');

console.log('▶ 4. 老師：題庫、教室');
const qs = [];
for (let s = 1; s <= 5; s++) for (let i = 0; i < 4; i++) qs.push({ text: `第${s}星第${i + 1}題：1+${s}=？`, options: [String(1 + s), '0', '99', '-1'], answer: 0, star: s, subject: '數學', explain: '' });
const nb = await api(TEACHER, 'POST', 'banks', { name: '測試題庫', subject: '數學', questions: [...qs, { text: '壞題', options: ['a'], answer: 9, star: 1 }] });
ok(nb.bank?.count === 20, '匯入題庫：20 題（壞題被擋下）');
const full = await api(TEACHER, 'GET', 'banks/' + nb.bank.id);
ok(full.bank.questions.length === 20 && full.bank.questions[0].answer === 0, '老師看得到題目與答案');
const nr = await api(TEACHER, 'POST', 'rooms', { name: '測試擂台', bankId: nb.bank.id });
ok(/^\d{6}$/.test(nr.room?.code), `建立教室，編號 #${nr.room?.code}`);
const code = nr.room.code;
const rs = await api(STU, 'GET', 'rooms/' + code);
ok(rs.room?.name === '測試擂台' && rs.room.bank.count === 20 && !has(rs, 'answer') && !has(rs, 'questions'), '學生用編號進教室：看得到題數，看不到題目答案');
ok((await api(STU, 'GET', 'rooms?q=' + encodeURIComponent('測試'))).rooms.some(r => r.code === code), '學生用名稱搜尋得到教室');
ok((await api(TEACHER, 'GET', 'rooms')).rooms.some(r => r.code === code), '老師的教室列表有這個教室');
ok((await api(ADMIN, 'DELETE', 'rooms/999999')).status === 404, '刪除不存在的教室 → 404');
ok((await api(STU, 'POST', 'rooms/' + code + '/enter', { roomName: '測試擂台' })).ok, '記錄進入教室');

console.log('▶ 5. 對戰電腦（電腦對手在伺服器上）');
const ab = await api(STU, 'POST', 'battle/ai', { roomCode: code });
ok(/^[0-9a-f-]{36}$/.test(ab.battleId), '開好對戰電腦的房間');
const ws = new WebSocket(`${WS}/ws/battle/${ab.battleId}?token=${encodeURIComponent(STU)}`, { headers: { origin: ORIGIN } });
const inbox = []; let view = null, review = null, mode = null;
let sawAiCard = false, aiOpenHasAnswer = false;
ws.on('message', d => { const m = JSON.parse(d.toString()); inbox.push(m); if (m.t === 'update' && m.events.some(e => e.e === 'card' && e.pi === 1)) sawAiCard = true; if (m.t === 'oppOpen' && has(m, 'answer')) aiOpenHasAnswer = true; if (m.view) view = m.view; if (m.review) review = m.review; if (m.mode) mode = m.mode; });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
const send = o => ws.send(JSON.stringify(o));
const waitFor = async (pred, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; await sleep(50); } throw new Error('等待逾時'); };
await waitFor(m => m.t === 'state');
ok(mode === 'ai' && view.P[1].name === '電腦對手' && view.P[1].ai, '對手是「電腦對手」');
ok(view.P[1].hp === view.P[0].hp && view.P[0].hp === 824, `電腦的數值和自己一樣（HP ${view.P[0].hp}）`);
ok(!has(view, 'answer'), '畫面資料裡沒有答案');
let sawAiOpen = false, turns = 0;
const learned = new Map();
while (!view.over && turns < 80) {
  turns++;
  if (view.turn === 1) {   // 電腦的回合：等它自己出牌、結束
    const m = await waitFor(x => x.t === 'oppOpen' || (x.t === 'update' && (x.events.some(e => e.e === 'turnEnd') || x.view.over)), 30000);
    if (m.t === 'oppOpen') { sawAiOpen = true; continue; }
    continue;
  }
  await sleep(Math.max(0, view.revealUntil - view.serverNow) + 60);
  inbox.length = 0; send({ t: 'sync' }); await waitFor(m => m.t === 'state');
  if (view.over || view.turn !== 0) continue;
  const hand = view.P[0].hand;
  const plays = [hand.find(x => x.type === 'def'), hand.find(x => x.type === 'skl'), hand.find(x => x.type === 'atk')].filter(Boolean);
  for (const c of plays) {
    if (view.over) break;
    send({ t: 'open', card: c.id }); const r = await waitFor(m => m.t === 'opened' || m.t === 'error');
    if (r.t === 'error') { if (process.env.DBG) console.log('    open error', r.code, r.msg); continue; }
    send({ t: 'answer', card: c.id, k: learned.get(c.q.text) ?? 0 });
    const u = await waitFor(m => m.t === 'update' || m.t === 'error');
    const ce = u.events?.find(e => e.e === 'card'); if (ce) learned.set(c.q.text, ce.answer);
  }
  if (!view.over) { send({ t: 'end' }); await waitFor(m => m.t === 'update' && m.events.some(e => e.e === 'turnEnd')); }
}
ok(sawAiOpen && !aiOpenHasAnswer, '看得到電腦「作答中」的題目，但沒有答案');
ok(sawAiCard, '電腦會自己答題、出牌');
if (process.env.DBG) console.log('    end', view.endReason, view.P.map(p => p.answered + '/' + p.hp));
ok(view.over && view.winner >= 0, `第 ${view.turnNo} 回合分出勝負：${view.P[view.winner]?.name} 獲勝`);
await sleep(800);
const rec = await (await fetch(`${BASE}/dev/record/${ab.battleId}`)).json();
ok(rec?.mode === 'ai' && rec.answers.length && rec.answers.every(a => a.studentNo === '11201'), `對戰紀錄只記學生本人的作答（${rec?.answers.length} 題），電腦的不算`);
console.log(`    （本場 ${view.turnNo} 回合，房間儲存寫入約 ${rec._rows} 筆）`);
ws.close();

console.log('▶ 6. 學習分析');
const an = await api(TEACHER, 'GET', 'analytics?roomCode=' + code + '&days=7');
ok(an.battles?.length === 1 && an.battles[0].answers.length === rec.answers.length, '依教室查到這場對戰與每一題');
const an2 = await api(TEACHER, 'GET', 'analytics?className=' + encodeURIComponent('一年一班') + '&days=7');
const st = an2.stats?.['11201'];
ok(st && st.battles >= 1 && st.loginCount >= 1 && st.answered >= rec.answers.length, `陳冠宇的累計統計：${st?.battles} 場、作答 ${st?.answered} 題、登入 ${st?.loginCount} 次`);
const lg = await api(TEACHER, 'GET', 'students/11201/logs');
ok(lg.logs.some(l => l.type === 'login') && lg.logs.some(l => l.type === 'enter_room') && lg.battles.length >= 1, '學生紀錄：登入、進入教室、對戰');
ok((await api(STU, 'GET', 'analytics?className=x')).status === 403, '學生不能看學習分析');

console.log('▶ 7. 資料備份');
const ex = await api(ADMIN, 'GET', 'admin/export');
ok(ex.format === 'xueba-cloud-backup' && ex.grades['11301'] && ex.bankSecrets[nb.bank.id], '匯出雲端備份（含成績與題庫）');
const im = await api(ADMIN, 'POST', 'admin/import', { backup: { version: 1, banks: [{ id: 'b1', name: '舊題庫', questions: qs.slice(0, 5) }], rooms: [{ code: '777777', name: '舊教室', bankId: 'b1' }], settings: { hpMul: 10 } } });
ok(im.report?.banks === 1 && im.report.rooms === 1, '試玩版備份搬上雲端：題庫 1、教室 1');
ok((await api(STU, 'GET', 'rooms/777777')).room?.name === '舊教室', '搬上來的教室可以用原本的編號進入');
ok((await api(TEACHER, 'DELETE', 'banks/' + nb.bank.id)).ok, '老師刪除自己的題庫');

console.log(`\n結果：${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);
