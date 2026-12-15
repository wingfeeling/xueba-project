// 資料 API 自動測試：架設 → 建學校 → 註冊組 → 匯入成績（自動建學生帳號）→ 登入 → 題庫 → 多題庫教室 → 對戰電腦
//   先啟動本機伺服器（npm run dev），再執行 node test/api.mjs
import WebSocket from 'ws';
const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SETUP = process.env.SETUP_CODE || 'dev-setup-code-for-local-test';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔ ' + m); } else { fail++; console.log('  ✘ ' + m); } };
async function call(method, path, body, token) {
  const r = await fetch(`${BASE}/api/${path}`, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...j };
}
const login = (school, username, password) => call('POST', 'auth/login', { school, username, password });

console.log('── 架設');
let r = await call('GET', 'setup');
ok(r.needed === true && r.ready === true, '還沒有超級管理員、伺服器有安裝碼');
r = await call('POST', 'setup', { code: 'wrong', username: 'boss', password: 'boss-pass-1' });
ok(r.status === 403, '安裝碼錯誤會被拒絕');
r = await call('POST', 'setup', { code: SETUP, username: 'boss', name: '總管', password: 'boss-pass-1' });
ok(r.ok, '建立超級管理員');
r = await call('POST', 'setup', { code: SETUP, username: 'boss2', password: 'boss-pass-1' });
ok(r.status === 403, '不能再建第二個超級管理員');
r = await login('', 'boss', 'boss-pass-1');
ok(r.token && r.me.role === 'super', '超級管理員登入');
const SUPER = r.token;

console.log('── 學校與註冊組');
r = await call('POST', 'schools', { code: 'abc', name: 'ABC 高中', regUsername: 'reg', regName: '陳組長' }, SUPER);
ok(r.ok && r.registrar?.code?.length === 8, '建立學校＋註冊組（拿到 8 碼初始密碼）');
const regCode = r.registrar.code;
r = await call('POST', 'schools', { code: 'xyz', name: 'XYZ 國中', regUsername: 'reg', regName: '林組長' }, SUPER);
ok(r.ok, '另一間學校可以用同樣的帳號名稱');
const xyzCode = r.registrar.code;
r = await call('GET', 'schools', null, SUPER);
ok(r.schools?.length === 2 && r.schools[0].registrars.length === 1, '學校列表含註冊組');
r = await login('abc', 'reg', 'wrongpass');
ok(r.status === 403, '錯誤密碼不能登入');
r = await login('abc', 'reg', regCode.toUpperCase());
ok(r.token && r.me.mustChange, '初始密碼登入（大小寫不分），要求改密碼');
let REG = r.token;
r = await call('GET', 'banks', null, REG);
ok(r.status === 403, '還沒改密碼不能使用其他功能');
r = await call('POST', 'me/password', { password: 'reg-pass-1' }, REG);
ok(r.ok && r.token, '設定自己的密碼');
r = await call('GET', 'me', null, REG);
ok(r.status === 401, '改密碼後舊的登入失效');
REG = (await login('abc', 'reg', 'reg-pass-1')).token;
ok(!!REG, '用新密碼登入');
r = await call('GET', 'me', null, REG);
ok(r.me.role === 'admin' && r.me.schoolName === 'ABC 高中' && r.settings.hpMul === 10, '註冊組看得到數值設定');

console.log('── 老師帳號');
r = await call('POST', 'accounts', { username: 'wang', name: '王老師', email: 'wang@gmail.com' }, REG);
ok(r.account?.code, '新增老師（含 Gmail）');
r = await call('POST', 'accounts', { username: 'wang', name: '王老師2' }, REG);
ok(r.status === 400, '同校帳號不能重複');
let T = (await login('abc', 'wang', r.account?.code || '')).token;
r = await call('POST', 'auth/google', { idToken: 'dev:wang@gmail.com' });
ok(r.token && r.me.role === 'teacher' && !r.me.mustChange, '老師用 Gmail 登入（不用先改密碼）');
T = r.token;

console.log('── 匯入成績（自動建立學生帳號）');
const recs = [
  { studentNo: '11201', name: '陳冠宇', className: '一年一班', chinese: 95, english: 88, math: 72, avg: 85, email: 'chen@gmail.com' },
  { studentNo: '11202', name: '林欣妤', className: '一年一班', chinese: 9, english: 5, math: 100, avg: 100 },
  { studentNo: '11203', name: '張', className: '一年二班', chinese: 50, english: 50, math: 50 },
  { studentNo: 'wang', name: '撞名', className: '一年二班', chinese: 50, english: 50, math: 50 },
];
r = await call('POST', 'grades', { records: recs }, REG);
ok(r.saved === 3 && r.created.length === 3 && r.errors.length === 1, `匯入 3 人、擋下和老師帳號撞名的 1 人（${r.errors[0]}）`);
const codes = Object.fromEntries(r.created.map(x => [x.studentNo, x.code]));
r = await call('POST', 'grades', { records: [{ ...recs[0], math: 80 }] }, REG);
ok(r.saved === 1 && r.created.length === 0, '再次匯入同學號只更新成績，不重建帳號');
r = await call('GET', 'grades?className=' + encodeURIComponent('一年一班'), null, REG);
const g1 = r.students?.find(x => x.studentNo === '11202');
ok(g1 && g1.atkLv === 1 && g1.defLv === 10 && g1.hpLv === 4 && g1.atk === 7 && g1.def === 50 && g1.hp === 380, '註冊組看得到等級與內部數值（攻 = 國英平均 7、防 = 數學 100 × 0.5、血 = 三科平均 38 × 10）');
r = await call('GET', 'accounts/codes?className=' + encodeURIComponent('一年一班'), null, REG);
ok(r.list?.length === 2 && r.list.find(x => x.studentNo === '11202').code === codes['11202'], '可以重新下載初始密碼');

console.log('── 各科分數：只取數字、空白代表沒有分數、每班科目不同');
r = await call('POST', 'grades', { records: [
  { studentNo: '11204', name: '黃柏翰', className: '一年二班', scores: { 國文: '58*', 英文: '', 數學: '＊45', 專業科目: '90', 實習: '缺考' } },
  { studentNo: '11205', name: '空白生', className: '一年二班', scores: { 國文: '', 英文: '*' } },
] }, REG);
ok(r.saved === 1 && r.errors.length === 1 && /沒有任何科目分數/.test(r.errors[0]), '全部空白的學生不匯入，其他照常');
r = await call('GET', 'grades?no=11204', null, REG);
let g4 = r.students?.[0];
ok(g4 && JSON.stringify(g4.scores) === JSON.stringify({ 國文: 58, 數學: 45, 專業科目: 90 }), '58* → 58、＊45 → 45，空白和「缺考」沒有分數');
ok(g4 && g4.atk === 58 && g4.def === 23 && g4.hp === 643, '攻擊只用有分數的國文、防禦 45 × 0.5、血量 = 三科平均 64.3 × 10');
r = await call('GET', 'me', null, REG);
ok(['國文', '英文', '數學', '專業科目'].every(k => r.settings.subjects.includes(k)) && !r.settings.subjects.includes('實習'), '學校的科目清單記下匯入過的科目（整欄沒分數的不算）');
r = await call('PUT', 'settings', { ...r.settings, atkSubjects: ['國文', '英文', '數學'], defSubjects: ['專業科目'], hpSubjects: ['國文', '數學'] }, REG);
ok(r.settings?.atkSubjects?.length === 3 && r.formulas.rules.some(x => x.includes('國文、英文、數學 的平均')), '註冊組改數值科目');
r = await call('GET', 'grades?no=11204', null, REG); g4 = r.students?.[0];
ok(g4 && g4.atk === 52 && g4.def === 45 && g4.hp === 515 && g4.defLv === 10, '改科目後：攻 (58+45)÷2、防 90 × 0.5、血 (58+45)÷2 × 10');
r = await call('GET', 'grades?no=11202', null, REG);
ok(r.students?.[0]?.fallback.includes('防禦') && r.students[0].def === 19, '指定的科目沒分數時改用全部科目，並在表格標示');
r = await call('PUT', 'settings', { ...(await call('GET', 'settings/defaults', null, REG)).settings }, REG);
ok(r.settings?.atkSubjects?.join() === '國文,英文' && r.settings.hpSubjects.length === 0, '恢復預設（國英／數學／全部科目）');
r = await call('PUT', 'settings', { ...r.settings, atkSubjects: [] }, REG);
ok(r.status === 400, '攻擊科目不能全部不勾');
r = await call('PUT', 'settings', { ...r.settings, atkSubjects: ['國文'] }, T);
ok(r.status === 403, '老師不能改全校設定');

console.log('── 學生');
r = await login('abc', '11201', codes['11201']);
let S1 = r.token;
ok(r.me.display === '陳○宇', '學生名字第二個字顯示 ○');
await call('POST', 'me/password', { password: 'stu-pass-1' }, S1).then(x => { S1 = x.token; });
r = await call('GET', 'me', null, S1);
ok(r.levels && r.levels.atkLv === 10 && r.levels.defLv === 9 && r.levels.hpLv === 9 && r.levels.atk === undefined, '學生只拿到等級（攻 Lv.10、防 Lv.9、血 Lv.9）');
ok(r.settings.hpMul === undefined && r.grade === undefined, '學生拿不到公式設定和原始分數');
r = await call('PUT', 'me/nickname', { nickname: '冠軍宇宙' }, S1);
ok(r.ok && r.display === '冠軍宇宙', '設定暱稱');
r = await call('PUT', 'me/nickname', { nickname: '智障' }, S1);
ok(r.status === 400, '不適當的暱稱會被擋');
r = await call('POST', 'auth/google', { idToken: 'dev:chen@gmail.com' });
ok(r.token && r.me.display === '冠軍宇宙', '學生用註冊組登記的 Gmail 登入');
r = await call('POST', 'auth/google', { idToken: 'dev:nobody@gmail.com' });
ok(r.status === 403, '沒綁定的 Gmail 不能登入');
let S2 = (await login('abc', '11202', codes['11202'])).token;
r = await call('POST', 'me/google', { idToken: 'dev:lin@gmail.com' }, S2);
ok(r.ok, '學生自己綁定 Gmail');
S2 = (await call('POST', 'me/password', { password: 'stu-pass-2' }, S2)).token;
r = await call('GET', 'banks', null, S1);
ok(r.status === 403, '學生不能看題庫');

console.log('── 跨校隔離');
const X = (await login('xyz', 'reg', xyzCode)).token;
const X2 = (await call('POST', 'me/password', { password: 'xyz-pass-1' }, X)).token;
r = await call('GET', 'grades?no=11201', null, X2);
ok(r.students?.length === 0, '別校看不到這間學校的成績');

console.log('── 題庫與多題庫教室');
const q = (t, star) => ({ text: t, options: ['甲', '乙', '丙', '丁'], answer: 0, star });
r = await call('POST', 'banks', { name: '汽車', subject: '汽修', questions: [q('A1', 1), q('A2', 2), q('A3', 3)] }, T);
const b1 = r.bank?.id; ok(b1, '老師匯入題庫一');
r = await call('POST', 'banks', { name: '機車', subject: '機修', questions: [q('B1', 4), q('B2', 5)] }, T);
const b2 = r.bank?.id; ok(b2, '老師匯入題庫二');
r = await call('POST', 'rooms', { name: '修護擂台', bankIds: [b1, b2] }, T);
const code = r.room?.code; ok(code && r.room.bankIds.length === 2, '建立教室時選兩個題庫');
r = await call('POST', 'rooms', { name: '專業擂台', bankIds: [b1], formula: { atkSubjects: ['專業科目'], defSubjects: ['數學'], hpSubjects: ['國文', '英文', '數學'] } }, T);
const code2 = r.room?.code; ok(code2 && r.room.custom, '老師建教室時自訂數值科目');
r = await call('GET', 'rooms/' + code2, null, T);
ok(r.room?.formula?.atkSubjects[0] === '專業科目' && r.room.formulaRules.some(x => x.includes('專業科目 的平均')), '老師看得到這個教室的公式');
r = await call('PUT', `rooms/${code2}/formula`, { formula: null }, T);
ok(r.ok && r.formula === null, '老師把教室改回學校設定');
r = await call('PUT', `rooms/${code2}/formula`, { formula: { atkSubjects: ['國文'], defSubjects: ['數學'], hpSubjects: [] } }, T);
ok(r.ok && r.formula.atkSubjects[0] === '國文', '老師再改成自訂');
r = await call('PUT', `rooms/${code2}/formula`, { formula: { atkSubjects: ['國文'], defSubjects: [] } }, T);
ok(r.status === 400, '防禦科目不能全部不勾');
r = await call('GET', 'rooms/' + code, null, S1);
ok(r.room?.bank.count === 5 && r.room.bank.stars.join() === '1,1,1,1,1', '學生看到合併後的題目數與星級分布');
ok(r.room && r.room.formula === undefined && r.room.formulaRules === undefined, '學生拿不到教室的公式');
r = await call('GET', 'rooms/' + code, null, X2);
ok(r.status === 404, '別校找不到這個教室');
r = await call('GET', 'rooms?q=' + encodeURIComponent('修護'), null, S2);
ok(r.rooms?.length === 1, '用名稱搜尋教室');

console.log('── 登入頁學校清單、大廳全部教室、編輯教室、答題時間');
r = await call('GET', 'public/schools');
ok(r.schools?.some(x => x.code === 'abc' && x.name === 'ABC 高中') && r.schools.every(x => Object.keys(x).sort().join() === 'code,name'), '不用登入就拿得到學校代碼和校名（只有這兩個欄位）');
r = await call('GET', 'rooms?list=1', null, S2);
ok(r.rooms?.length === 2 && r.rooms.every(x => x.code && x.name && x.ownerName), '學生在大廳看得到全校所有教室');
r = await call('GET', 'rooms?list=1', null, X2);
ok(r.rooms?.length === 0, '別校看不到這間學校的教室');
r = await call('POST', 'rooms', { name: '快問快答', bankIds: [b1], turnSeconds: 20 }, T);
const code3 = r.room?.code; ok(code3 && r.room.turnSeconds === 20, '建教室時改這個教室的答題時間');
r = await call('POST', 'rooms', { name: '太快', bankIds: [b1], turnSeconds: 5 }, T);
ok(r.status === 400, '答題時間不能少於 10 秒');
r = await call('PUT', 'rooms/' + code3, { name: '快問快答２', bankIds: [b1, b2], turnSeconds: 45, formula: { atkSubjects: ['國文'], defSubjects: ['數學'], hpSubjects: [] } }, T);
ok(r.room?.name === '快問快答２' && r.room.bankIds.length === 2 && r.room.turnSeconds === 45 && r.room.custom && r.room.code === code3, '老師編輯教室：名稱、題庫、答題時間、數值科目（編號不變）');
r = await call('GET', 'rooms/' + code3, null, T);
ok(r.room?.bank.count === 5 && r.room.bankName === '汽車、機車' && r.room.formula?.atkSubjects[0] === '國文', '編輯後教室的題庫和科目都更新');
r = await call('PUT', 'rooms/' + code3, { turnSeconds: null }, T);
ok(r.room && r.room.turnSeconds === null && r.room.name === '快問快答２' && r.room.custom, '答題時間改回學校設定，其他設定不變');
r = await call('PUT', 'rooms/' + code3, { turnSeconds: 30 }, S1);
ok(r.status === 403, '學生不能編輯教室');
r = await call('PUT', 'rooms/' + code3, { turnSeconds: 30 }, X2);
ok(r.status === 404, '別校找不到這個教室');
r = await call('PUT', 'rooms/' + code3, { bankIds: [] }, T);
ok(r.status === 400, '編輯時題庫不能全部不選');
r = await call('PUT', 'rooms/' + code3, { turnSeconds: 30 }, REG);
ok(r.room?.turnSeconds === 30, '註冊組可以編輯全校的教室');
r = await call('POST', 'battle/ai', { roomCode: code3 }, S1);
const st0 = await new Promise((res, rej) => {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/battle/${r.battleId}?token=${encodeURIComponent(S1)}`, { headers: { origin: BASE } });
  ws.on('message', m => { const x = JSON.parse(m); if (x.t === 'state') { ws.close(); res(x); } });
  ws.on('error', rej); setTimeout(() => rej(new Error('timeout')), 8000);
});
ok(st0.view.turnSeconds === 30, '對戰用教室自訂的答題時間（30 秒）');

console.log('── 對戰電腦');
r = await call('POST', 'battle/ai', { roomCode: code }, S1);
ok(r.battleId, '開始對戰電腦');
const state = await new Promise((res, rej) => {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/battle/${r.battleId}?token=${encodeURIComponent(S1)}`, { headers: { origin: BASE } });
  ws.on('message', m => { const x = JSON.parse(m); if (x.t === 'state') { ws.close(); res(x); } });
  ws.on('error', rej); setTimeout(() => rej(new Error('timeout')), 8000);
});
const P = state.view.P;
ok(P[0].name === '冠軍宇宙' && P[1].name === '電腦對手', '對戰畫面顯示暱稱');
ok(P[0].hp === undefined && P[0].atk === undefined && P[0].def === undefined && P[0].hpPct === 100 && P[0].atkLv === 10, '對戰畫面沒有血量、攻擊、防禦數字，只有等級與百分比');
ok(P[0].hand.length >= 3 && P[0].hand.every(c => c.q && c.q.answer === undefined), '手牌沒有答案');
ok(P.every(p => p.className === undefined && p.studentNo === undefined), '對戰畫面沒有班級、學號');

// 對戰電腦也是同時作答：學生出牌時電腦也在出牌；學生先結束，等電腦出完就一起結算
{
  r = await call('POST', 'battle/ai', { roomCode: code }, S1);
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/battle/${r.battleId}?token=${encodeURIComponent(S1)}`, { headers: { origin: BASE } });
  const inbox = []; let view = null;
  ws.on('message', m => { const x = JSON.parse(m); if (x.view) view = x.view; inbox.push(x); });
  const wait = (pred, ms = 60000) => new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const i = inbox.findIndex(pred); if (i >= 0) { clearInterval(iv); res(inbox.splice(i, 1)[0]); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error('等待逾時')); } }, 50); });
  await new Promise(res => ws.on('open', res));
  await wait(m => m.t === 'state');
  const c = view.P[0].hand.find(x => x.type === 'atk');
  ws.send(JSON.stringify({ t: 'open', card: c.id })); await wait(m => m.t === 'opened');
  ws.send(JSON.stringify({ t: 'answer', card: c.id, k: 0 }));
  const mine = await wait(m => m.t === 'update' && m.events.some(e => e.e === 'card'));
  ok(mine.view.P[0].played.length === 1 && mine.view.turnNo === 1, '對戰電腦：學生作答後，牌移到「這回合已出」，還在第 1 回合');
  const aiPlayed = await wait(m => m.t === 'update' && m.events.some(e => e.e === 'oppPlayed'), 40000);
  ok(aiPlayed.view.turnNo === 1 && !aiPlayed.events.some(e => e.e === 'card') && aiPlayed.view.P[1].playedCount >= 1, '電腦在同一回合也出牌，學生只看得到張數');
  ws.send(JSON.stringify({ t: 'end' }));
  const re = await wait(m => m.t === 'update' && m.events.some(e => e.e === 'roundEnd'), 90000);
  const ev = re.events.find(e => e.e === 'roundEnd');
  ok(ev.reveal.some(h => h.pi === 0) && ev.reveal.some(h => h.pi === 1) && re.view.turnNo === 2, '學生先結束，電腦出完就一起結算，公布雙方的題目，進入第 2 回合');
  ws.close();
}
r = await call('POST', 'battle/ai', { roomCode: code2 }, S1);
const st2 = await new Promise((res, rej) => {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/battle/${r.battleId}?token=${encodeURIComponent(S1)}`, { headers: { origin: BASE } });
  ws.on('message', m => { const x = JSON.parse(m); if (x.t === 'state') { ws.close(); res(x); } });
  ws.on('error', rej); setTimeout(() => rej(new Error('timeout')), 8000);
});
ok(st2.view.turnSeconds === 120 && st2.view.lastCallSeconds === 60, '沒有自訂答題時間的教室用學校的設定（預設 120 秒；對手先結束後剩 60 秒）');
ok(st2.view.P[0].atkLv === 10 && st2.view.P[0].defLv === 9 && st2.view.P[0].hpLv === 9 && st2.room.formula === undefined, '自訂科目的教室：攻擊只看國文（95 → Lv.10），學生拿不到公式');

console.log('── 看圖題（題目、選項的圖）');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const { createHash } = await import('node:crypto');
const H = createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex');
r = await call('POST', 'images/missing', { hashes: [H, 'zz'] }, T);
ok(r.missing?.length === 1 && r.missing[0] === H, '先問哪些圖還沒上傳（格式不對的編號忽略）');
r = await call('POST', 'images', { images: [{ b64: PNG }, { b64: PNG }] }, T);
ok(r.hashes?.length === 2 && r.hashes[0] === H && r.hashes[1] === H, '上傳圖，編號是 SHA-256（同一張只存一份）');
r = await call('POST', 'images/missing', { hashes: [H] }, T);
ok(r.missing?.length === 0, '上傳過的圖不用再傳');
r = await call('POST', 'images', { images: [{ b64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64') }] }, T);
ok(r.status === 400, '不是 PNG／JPG／GIF／WebP 的檔案會被拒絕（例如 SVG）');
r = await call('POST', 'images', { images: [{ b64: PNG }] }, S1);
ok(r.status === 403, '學生不能上傳圖');
let res = await fetch(`${BASE}/api/img/${H}`);
let buf = Buffer.from(await res.arrayBuffer());
ok(res.status === 200 && res.headers.get('content-type') === 'image/png' && buf.toString('base64') === PNG && /immutable/.test(res.headers.get('cache-control')) && res.headers.get('x-content-type-options') === 'nosniff', '不用登入就能顯示圖（<img> 用），內容一致、瀏覽器長期快取');
res = await fetch(`${BASE}/api/img/${'0'.repeat(64)}`);
ok(res.status === 404, '沒有的圖回 404');
const presetImg = (await import('node:fs')).readdirSync(new URL('../../samples/banks/img/', import.meta.url)).find(f => f.endsWith('.png'));
res = await fetch(`${BASE}/api/img/${presetImg.slice(0, 64)}`);
ok(res.status === 200 && res.headers.get('content-type') === 'image/png', '網站內建題庫的圖（samples/banks/img）也能用同一個網址顯示');
const fq = (t, extra = {}) => ({ text: t, options: ['', '', '', ''], optImg: [H, H, H, H], answer: 1, star: 2, ...extra });
r = await call('POST', 'banks', { name: '看圖', subject: '製圖', questions: [fq('F1', { img: H }), fq('F2'), fq('F3'), { text: '壞的', options: ['', 'b', 'c', 'd'], optImg: [], answer: 0, star: 1 }, { text: '壞的2', options: ['a', '', 'c', 'd'], optImg: [H, '', H, H], answer: 0, star: 1 }, { text: '亂填', options: ['a', 'b', 'c', 'd'], img: 'not-a-hash', answer: 0, star: 1 }] }, T);
const bf = r.bank?.id;
ok(bf && r.bank.count === 5 && r.bank.figs === 3, '有圖的題目可以匯入；有選項圖的題目，沒文字的選項一定要有圖；不合格的圖編號會被拿掉');
r = await call('GET', 'banks/' + bf, null, T);
const F1 = r.bank?.questions.find(x => x.text === 'F1');
ok(F1?.img === H && F1.optImg.join() === [H, H, H, H].join() && r.bank.questions.find(x => x.text === '亂填').img === undefined, '題庫存著題目和選項的圖');
r = await call('PUT', `banks/${bf}/questions/${F1.id}`, { img: '' }, T);
ok(r.question && r.question.img === undefined && r.question.optImg.length === 4, '老師拿掉題目的圖');
r = await call('PUT', `banks/${bf}/questions/${F1.id}`, { optImg: ['', H, H, H] }, T);
ok(r.status === 400, '選項沒有文字時不能拿掉圖');
r = await call('PUT', `banks/${bf}/questions/${F1.id}`, { img: 'a'.repeat(64) }, T);
ok(r.status === 400, '還沒上傳的圖不能用');
r = await call('PUT', `banks/${bf}/questions/${F1.id}`, { img: presetImg.slice(0, 64) }, T);
ok(r.question?.img === presetImg.slice(0, 64), '可以用網站內建題庫的圖');
r = await call('PUT', `banks/${bf}/questions/${F1.id}`, { img: H }, X2);
ok(r.status === 404, '別校不能改這個題庫的圖');
r = await call('POST', 'banks', { name: '看圖二', questions: ['G1', 'G2', 'G3', 'G4'].map(t => fq(t, { img: H })) }, T);
r = await call('POST', 'rooms', { name: '看圖擂台', bankIds: [r.bank.id] }, T);
r = await call('POST', 'battle/ai', { roomCode: r.room.code }, S1);
const st3 = await new Promise((res, rej) => {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/ws/battle/${r.battleId}?token=${encodeURIComponent(S1)}`, { headers: { origin: BASE } });
  ws.on('message', m => { const x = JSON.parse(m); if (x.t === 'state') { ws.close(); res(x); } });
  ws.on('error', rej); setTimeout(() => rej(new Error('timeout')), 8000);
});
const figCards = st3.view.P[0].hand.filter(c => c.q.optImg);
ok(figCards.length >= 3 && figCards.length === st3.view.P[0].hand.length && figCards.every(c => c.q.img === H) && figCards.every(c => c.q.optImg.length === 4 && c.q.answer === undefined), '對戰時手牌帶著題目和選項的圖，沒有答案');

console.log('── 現成練習題庫（各校分享）');
r = await call('POST', 'library', { bankId: bf, note: '含看圖題' }, T);
const L1 = r.item?.id;
ok(L1 && r.item.schoolName === 'ABC 高中' && r.item.count === 5 && r.item.figs === 3 && !r.updated, '老師分享自己的題庫');
r = await call('POST', 'library', { bankId: bf }, X2);
ok(r.status === 404, '別校不能分享這間學校的題庫');
r = await call('GET', 'library', null, X2);
ok(r.library?.some(x => x.id === L1 && x.note === '含看圖題' && x.ownerName), '別校看得到分享的題庫（學校、老師、說明）');
r = await call('GET', 'library/' + L1, null, X2);
ok(r.bank?.questions.length === 5 && r.bank.questions.some(x => x.optImg), '別校可以預覽題目（含圖）');
r = await call('GET', 'library', null, S1);
ok(r.status === 403, '學生看不到現成題庫');
r = await call('POST', `library/${L1}/copy`, {}, X2);
const xb = r.bank?.id;
ok(xb && r.bank.count === 5 && r.bank.figs === 3, '別校加入一份到自己的題庫');
r = await call('GET', 'banks', null, X2);
ok(r.banks?.some(x => x.id === xb), '加入後出現在別校的全校題庫');
r = await call('GET', 'banks/' + xb, null, T);
ok(r.status === 404, '原本的學校看不到別校那一份');
r = await call('DELETE', 'library/' + L1, null, X2);
ok(r.status === 403, '別校不能取消別人的分享');
await call('DELETE', `banks/${bf}/questions/${F1.id}`, null, T);
r = await call('POST', 'library', { bankId: bf }, T);
ok(r.updated && r.item.id === L1 && r.item.count === 4, '再分享一次 = 更新成最新的題目（不會多一份）');
r = await call('GET', 'banks/' + xb, null, X2);
ok(r.bank?.questions.length === 5, '已經加入的學校那一份不受影響');
r = await call('GET', 'library', null, SUPER);
ok(r.library?.some(x => x.id === L1), '超級管理員也看得到');
r = await call('DELETE', 'library/' + L1, null, T);
ok(r.ok, '老師取消自己的分享');
r = await call('GET', 'library/' + L1, null, X2);
ok(r.status === 404, '取消後別校就看不到');

console.log('── 帳號管理');
r = await call('GET', 'accounts?role=student&className=' + encodeURIComponent('一年一班'), null, REG);
const a1 = r.accounts?.find(x => x.studentNo === '11201');
ok(a1 && a1.nickname === '冠軍宇宙' && a1.email === 'chen@gmail.com', '註冊組看得到學生暱稱與信箱');
r = await call('PUT', 'accounts/' + a1.id, { clearNickname: true }, REG);
ok(r.ok, '註冊組清除不當暱稱');
r = await call('POST', 'accounts/' + a1.id + '/reset', null, REG);
ok(r.code?.length === 8, '註冊組重設學生密碼');
r = await call('GET', 'me', null, S1);
ok(r.status === 401, '重設後學生的登入失效');
r = await login('abc', '11201', 'stu-pass-1');
ok(r.status === 403, '舊密碼不能用');
r = await call('PUT', 'accounts/' + a1.id, { disabled: true }, X2);
ok(r.status === 404, '別校註冊組不能管這個帳號');
r = await call('GET', 'accounts', null, T);
ok(r.status === 403, '老師不能管理帳號');

console.log('── 註冊組匯入學生初始密碼');
const { webcrypto: wc } = await import('node:crypto');
const hx = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function hashPw(pw) {   // 和網頁 js/repo.js 一樣：在瀏覽器雜湊後才上傳
  const salt = wc.getRandomValues(new Uint8Array(16));
  const key = await wc.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return { s: hx(salt), h: hx(await wc.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 50000 }, key, 256)), i: 50000 };
}
r = await call('POST', 'accounts/initpass', { records: [
  { studentNo: '11203', pass: await hashPw('950312') },
  { studentNo: '11202', pass: await hashPw('951105') },
  { studentNo: '99999', pass: await hashPw('999999') },
  { studentNo: '11204', pass: { s: 'xx', h: 'yy', i: 5 } },
] }, REG);
ok(r.saved === 1 && r.skipped.join() === '11202' && r.errors.length === 2, '匯入初始密碼：已改過密碼的略過、找不到的學號和壞掉的資料擋下');
r = await call('POST', 'accounts/initpass', { records: [{ studentNo: '11203', pass: await hashPw('950312') }] }, T);
ok(r.status === 403, '老師不能匯入初始密碼');
r = await call('POST', 'accounts/initpass', { records: [{ studentNo: '11203', pass: await hashPw('950312') }] }, X2);
ok(r.saved === 0 && r.errors.length === 1, '別校註冊組改不到這間學校的學生');
r = await login('abc', '11203', codes['11203']);
ok(r.status === 403, '匯入後，系統產生的初始密碼不能再用');
r = await login('abc', '11203', ' 950312 ');
ok(r.token && r.me.mustChange, '用匯入的初始密碼登入，仍要求改密碼');
let S3 = r.token;
r = await call('GET', 'accounts/codes?className=' + encodeURIComponent('一年二班'), null, REG);
const c3 = r.list?.find(x => x.studentNo === '11203');
ok(c3 && c3.imported && c3.code === '', '帳號單標示「匯入的密碼」，不會回傳密碼');
r = await call('GET', 'accounts?role=student&no=11203', null, REG);
ok(r.accounts?.[0]?.importedPass === true && r.accounts[0].hasPassword === false, '帳號列表看得到「匯入密碼・尚未改密碼」');
S3 = (await call('POST', 'me/password', { password: 'stu-pass-3' }, S3)).token;
r = await login('abc', '11203', '950312');
ok(r.status === 403, '改成自己的密碼後，匯入的初始密碼失效');
r = await call('POST', 'accounts/initpass', { records: [{ studentNo: '11203', pass: await hashPw('newinit1') }], overwrite: true }, REG);
ok(r.saved === 1 && !r.skipped.length, '勾選「已改過密碼的也換掉」');
r = await call('GET', 'me', null, S3);
ok(r.status === 401, '換掉後學生的登入失效');
ok((await login('abc', '11203', 'stu-pass-3')).status === 403 && (await login('abc', '11203', 'newinit1')).me?.mustChange, '舊密碼失效，用新的初始密碼登入');
r = await call('GET', 'accounts?role=student&no=11203', null, REG);
r = await call('POST', 'accounts/' + r.accounts[0].id + '/reset', null, REG);
ok((await login('abc', '11203', 'newinit1')).status === 403 && (await login('abc', '11203', r.code)).token, '重設密碼後改回系統產生的初始密碼');

console.log('── 註冊組匯入老師帳號、老師初始密碼');
r = await call('POST', 'accounts/teachers', { records: [
  { username: 'lin', name: '林老師', email: 'lin.teacher@gmail.com', pass: await hashPw('lin-init-1') },
  { username: 'chen', name: '陳老師' },
  { username: 'nobody' },
  { username: '11201', name: '撞學號' },
  { username: 'BAD NAME', name: 'x' },
] }, REG);
ok(r.created?.length === 2 && r.created.find(x => x.username === 'lin').imported && r.created.find(x => x.username === 'chen').code.length === 8, '匯入老師：有初始密碼的用匯入的，沒有的由系統產生');
ok(r.errors?.length === 3, '新帳號沒有姓名、和學生帳號重複、帳號格式錯誤 → 列出錯誤');
r = await login('abc', 'lin', 'lin-init-1');
ok(r.token && r.me.role === 'teacher' && r.me.mustChange, '老師用匯入的初始密碼登入，要先改密碼');
let L = (await call('POST', 'me/password', { password: 'lin-own-1' }, r.token)).token;
r = await call('POST', 'accounts/teachers', { records: [{ username: 'lin', pass: await hashPw('lin-init-2') }, { username: 'chen', name: '陳志強', pass: await hashPw('chen-init-1') }] }, REG);
ok(r.passSet === 1 && r.skipped.join() === 'lin' && r.updated === 1, '已經改過密碼的老師預設不換；只填帳號＋密碼可以幫老師設初始密碼');
ok((await login('abc', 'chen', 'chen-init-1')).me?.mustChange, '用匯入的初始密碼登入');
r = await call('GET', 'accounts', null, REG);
ok(r.accounts?.find(x => x.username === 'chen')?.name === '陳志強', '已經有的老師更新姓名');
r = await call('POST', 'accounts/teachers', { records: [{ username: 'lin', pass: await hashPw('lin-init-2') }], overwrite: true }, REG);
ok(r.passSet === 1 && (await call('GET', 'me', null, L)).status === 401 && (await login('abc', 'lin', 'lin-init-2')).me?.mustChange, '勾選換掉：舊登入失效，用新的初始密碼登入');
r = await call('POST', 'accounts/teachers', { records: [{ username: 'zhao', name: '趙老師' }] }, T);
ok(r.status === 403, '老師不能匯入老師帳號');
r = await call('POST', 'accounts/teachers', { records: [{ username: 'lin', name: '別校' }] }, X2);
ok(r.created?.length === 1 && (await login('abc', 'lin', 'lin-init-2')).token, '別校可以有同名帳號，不影響這間學校');

console.log('── 沒選班級：全校學生');
r = await call('GET', 'accounts?role=student', null, REG);
ok(r.accounts?.length >= 2 && r.accounts.every(x => x.role === 'student' && x.schoolId === r.accounts[0].schoolId) && r.accounts.some(x => x.studentNo === '11201'), '帳號管理沒選班級：列出全校學生，不含老師');
r = await call('GET', 'accounts?role=student', null, X2);
ok(Array.isArray(r.accounts) && !r.accounts.some(x => x.studentNo === '11201'), '別校看不到這間學校的學生');
r = await call('GET', 'analytics?days=30', null, T);
ok(r.students?.some(x => x.studentNo === '11201') && r.stats && Array.isArray(r.battles), '學習分析沒選班級、教室：列出全校學生');
r = await call('GET', 'analytics?days=30', null, X2);
ok(Array.isArray(r.students) && !r.students.some(x => x.studentNo === '11201'), '學習分析全校只含自己學校');

console.log('── 用量提醒與清理（超級管理員）');
r = await call('GET', 'ops/usage', null, REG);
ok(r.status === 403, '註冊組不能看用量');
r = await call('GET', 'ops/usage', null, SUPER);
ok(r.cfg?.plan === 'free' && r.cf?.configured === false && r.items?.length === 6, '超級管理員看得到用量（沒設定 Cloudflare 權杖時只有資料庫大小）');
r = await call('PUT', 'ops/settings', { plan: 'paid', battleDays: 120 }, SUPER);
ok(r.cfg?.plan === 'paid' && r.cfg.battleDays === 120 && r.cfg.logDays === 180, '改方案與保存天數');
r = await call('POST', 'ops/cleanup', {}, SUPER);
ok(r.snapshot?.cols?.accounts?.n >= 1 && r.snapshot.lastCleanup.battles === 0 && r.snapshot.lastCleanup.logs === 0 && r.snapshot.dbBytes > 0, '立即清理：近期的紀錄不會被清掉，算出各資料筆數與資料庫大小');
r = await call('GET', 'ops/usage', null, SUPER);
ok(r.period === 'month' && r.snapshot?.at > 0, '付費方案改看每月用量');
await call('PUT', 'ops/settings', { plan: 'free' }, SUPER);

console.log('── 密碼錯太多次');
for (let i = 0; i < 8; i++) await login('abc', '11202', 'bad' + i);
r = await login('abc', '11202', 'stu-pass-2');
ok(r.status === 403 && /分鐘/.test(r.error), '錯 8 次後暫時鎖住');

console.log(`\n結果：${pass} 項通過，${fail} 項失敗`);
process.exit(fail ? 1 : 0);
