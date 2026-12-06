// ─────────────────────────────────────────────────────────────
// 網站的資料 API（/api/...）：老師、註冊組、學生都經過這裡讀寫資料庫
// 每個請求都要帶 Firebase 登入憑證（Authorization: Bearer …），伺服器驗證後依身分決定能做什麼。
// ─────────────────────────────────────────────────────────────
import { verifyToken } from './auth.js';
import { Store, ConflictError } from './firestore.js';
import { whoami, forgetIdentities } from './identity.js';
import { DEFAULT_SETTINGS, statsOf } from '../../js/formula.js';

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new HttpError(400, msg); };
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isNum = v => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v));
const newId = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const DAY = 86400_000;

/** 主程式：回傳 Response */
export async function handleApi(req, env, url, cors) {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } });
  const store = new Store(env);
  try {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    let who;
    try { who = await verifyToken(token, env); } catch (e) { throw new HttpError(401, e.message); }
    const me = await whoami(who, env, store);
    if (!me) throw new HttpError(403, who.email
      ? `這個帳號（${who.email}）不是本校的學生或老師。學生請用學校帳號登入；如果確定是學校帳號，請註冊組確認成績檔的學號或信箱。`
      : '找不到這個帳號的身分，請用學校帳號登入');
    let body = {};
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      const raw = await req.text();
      if (raw.length > 4_000_000) bad('資料太大，請分批上傳');
      if (raw.trim()) { try { body = JSON.parse(raw); } catch { bad('資料格式錯誤'); } }
    }
    const parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);   // 去掉 'api'
    const out = await route(req.method, parts, url.searchParams, body, me, env, store);
    if (out instanceof Response) return out;
    return json({ ...out, _usage: { reads: store.reads, writes: store.writes } });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: '伺服器發生錯誤：' + (e.message || e) }, 500);
  }
}

const staffOnly = me => { if (me.role !== 'teacher' && me.role !== 'admin') throw new HttpError(403, '只有老師或註冊組可以使用'); };
const adminOnly = me => { if (me.role !== 'admin') throw new HttpError(403, '只有註冊組可以使用'); };
const studentOnly = me => { if (me.role !== 'student') throw new HttpError(403, '只有學生可以使用'); };
const canEdit = (me, doc) => me.role === 'admin' || doc.ownerId === me.uid;

async function settingsOf(store) {
  const s = await store.get('settings/game') || {};
  return { ...DEFAULT_SETTINGS, ...s, classes: s.classes || [], studentEmailPattern: s.studentEmailPattern || '' };
}

async function route(method, [a, b, c, d], q, body, me, env, store) {
  const LIT = new Set(['enter', 'questions', 'logs', 'export', 'import', 'ai']);
  const M = method + ' ' + [a, b, c, d].filter(x => x !== undefined && x !== '').map((x, i) => i === 0 || LIT.has(x) ? x : ':').join('/');
  switch (M) {
    // ── 共用 ──
    case 'GET me': {
      const settings = await settingsOf(store);
      if (me.role !== 'student') return { me, settings };
      const [grade, stats] = await Promise.all([store.get(`grades/${me.studentNo}`), store.get(`studentStats/${me.studentNo}`)]);
      return { me, settings, grade, stats: stats || {} };
    }
    case 'POST login': {   // 按下登入時呼叫一次：記錄登入
      const ts = Date.now();
      const ops = [{ path: `logs/${newId('log')}`, data: { type: 'login', ts, uid: me.uid, role: me.role, name: me.name, studentNo: me.studentNo || '', className: me.className || '' } }];
      await store.batch(ops);
      if (me.role === 'student') await store.increment(`studentStats/${me.studentNo}`, { loginCount: 1 }, { studentNo: me.studentNo, name: me.name, className: me.className, lastLoginAt: ts });
      return { ok: true };
    }

    // ── 教室 ──
    case 'GET rooms': {
      if (q.get('q')) {   // 用名稱開頭搜尋（學生、老師都可以）
        const s = str(q.get('q'), 30);
        const rows = await store.query('rooms', [['name', '>=', s], ['name', '<=', s + '\uf8ff']], 20);
        return { rooms: rows.map(roomOut) };
      }
      staffOnly(me);
      const rows = me.role === 'admin' && q.get('all') ? await store.query('rooms', [], 500) : await store.query('rooms', [['ownerId', '==', me.uid]], 300);
      return { rooms: rows.map(roomOut).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)) };
    }
    case 'GET rooms/:': {
      const code = str(b, 6);
      if (!/^\d{6}$/.test(code)) bad('教室編號是 6 位數字');
      const room = await store.get(`rooms/${code}`);
      if (!room) throw new HttpError(404, '找不到這個教室編號');
      const bank = await store.get(`banks/${room.bankId}`);
      return { room: { ...roomOut({ id: code, ...room }), bank: bank ? bankOut({ id: room.bankId, ...bank }) : null } };
    }
    case 'POST rooms/:/enter': {
      const code = str(b, 6);
      await store.set(`logs/${newId('log')}`, { type: 'enter_room', ts: Date.now(), uid: me.uid, role: me.role, name: me.name, studentNo: me.studentNo || '', className: me.className || '', roomCode: code, roomName: str(body.roomName, 60) });
      return { ok: true };
    }
    case 'POST rooms': {
      staffOnly(me);
      const name = str(body.name, 30), bankId = str(body.bankId, 60);
      if (!name) bad('請輸入教室名稱');
      const bank = await store.get(`banks/${bankId}`);
      if (!bank) bad('找不到這個題庫');
      for (let i = 0; i < 8; i++) {
        const code = String(100000 + Math.floor(Math.random() * 900000));
        const room = { code, name, bankId, bankName: bank.name, ownerId: me.uid, ownerName: me.name, createdAt: Date.now() };
        try { await store.set(`rooms/${code}`, room, { mustNotExist: true }); return { room: roomOut({ id: code, ...room }) }; }
        catch (e) { if (!(e instanceof ConflictError)) throw e; }
      }
      throw new Error('產生教室編號失敗，請再試一次');
    }
    case 'DELETE rooms/:': {
      staffOnly(me);
      const room = await store.get(`rooms/${str(b, 6)}`);
      if (!room) throw new HttpError(404, '找不到這個教室');
      if (!canEdit(me, room)) throw new HttpError(403, '只能刪除自己建立的教室');
      await store.del(`rooms/${str(b, 6)}`);
      return { ok: true };
    }

    // ── 題庫（答案只有老師、註冊組看得到）──
    case 'GET banks': {
      staffOnly(me);
      const rows = await store.query('banks', [], 500);
      return { banks: rows.map(bankOut).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)) };
    }
    case 'GET banks/:': {
      staffOnly(me);
      const [meta, sec] = await Promise.all([store.get(`banks/${b}`), store.get(`bankSecrets/${b}`)]);
      if (!meta) throw new HttpError(404, '找不到這個題庫');
      return { bank: { ...bankOut({ id: b, ...meta }), questions: sec?.questions || [] } };
    }
    case 'POST banks': {
      staffOnly(me);
      const name = str(body.name, 60); if (!name) bad('請輸入題庫名稱');
      const questions = cleanQuestions(body.questions);
      if (!questions.length) bad('沒有可匯入的題目');
      const id = newId('bank');
      const meta = { name, subject: str(body.subject, 20), ownerId: me.uid, ownerName: me.name, createdAt: Date.now(), ...countOf(questions) };
      await store.batch([{ path: `bankSecrets/${id}`, data: { ownerId: me.uid, questions } }, { path: `banks/${id}`, data: meta }]);
      return { bank: bankOut({ id, ...meta }) };
    }
    case 'DELETE banks/:': {
      staffOnly(me);
      const meta = await store.get(`banks/${b}`);
      if (!meta) throw new HttpError(404, '找不到這個題庫');
      if (!canEdit(me, meta)) throw new HttpError(403, '只能刪除自己建立的題庫');
      await store.batch([{ path: `banks/${b}`, delete: true }, { path: `bankSecrets/${b}`, delete: true }]);
      return { ok: true };
    }
    case 'DELETE banks/:/questions/:': {
      staffOnly(me);
      const [meta, sec] = await Promise.all([store.get(`banks/${b}`), store.get(`bankSecrets/${b}`)]);
      if (!meta || !sec) throw new HttpError(404, '找不到這個題庫');
      if (!canEdit(me, meta)) throw new HttpError(403, '只能修改自己建立的題庫');
      const questions = sec.questions.filter(x => x.id !== d);
      await store.batch([{ path: `bankSecrets/${b}`, data: { questions }, merge: true }, { path: `banks/${b}`, data: countOf(questions), merge: true }]);
      return { ok: true, count: questions.length };
    }

    // ── 成績（註冊組）──
    case 'GET grades': {
      staffOnly(me);
      let rows;
      if (q.get('no')) { const g = await store.get(`grades/${str(q.get('no'), 20)}`); rows = g ? [{ id: str(q.get('no'), 20), ...g }] : []; }
      else if (q.get('className')) rows = await store.query('grades', [['className', '==', str(q.get('className'), 30)]], 200);
      else bad('請選擇班級或輸入學號');
      return { students: rows.map(gradeOut).sort((x, y) => x.studentNo.localeCompare(y.studentNo)) };
    }
    case 'POST grades': {
      adminOnly(me);
      const list = Array.isArray(body.records) ? body.records.slice(0, 600) : bad('沒有資料');
      const ops = [], errors = [], classes = new Set();
      const ts = Date.now();
      for (const r of list) {
        const rec = {
          studentNo: str(r.studentNo, 20), name: str(r.name, 30), className: str(r.className, 30),
          chinese: Number(r.chinese), english: Number(r.english), math: Number(r.math),
          total: isNum(r.total) ? Number(r.total) : null, avg: isNum(r.avg) ? Number(r.avg) : null,
          exam: str(r.exam, 30), email: str(r.email, 100).toLowerCase(), updatedAt: ts,
        };
        if (!/^[A-Za-z0-9_-]{1,20}$/.test(rec.studentNo) || !rec.name) { errors.push(`學號「${rec.studentNo}」：學號或姓名不正確`); continue; }
        if ([rec.chinese, rec.english, rec.math].some(x => !Number.isFinite(x))) { errors.push(`學號 ${rec.studentNo}：成績不是數字`); continue; }
        ops.push({ path: `grades/${rec.studentNo}`, data: rec });
        if (rec.email && /^[^@\s/]+@[^@\s/]+$/.test(rec.email)) ops.push({ path: `studentEmails/${rec.email}`, data: { studentNo: rec.studentNo } });
        if (rec.className) classes.add(rec.className);
      }
      if (ops.length) {
        const s = await store.get('settings/game') || {};
        const all = [...new Set([...(s.classes || []), ...classes])].sort((x, y) => x.localeCompare(y, 'zh-Hant'));
        ops.push({ path: 'settings/game', data: { classes: all }, merge: true });
        await store.batch(ops);
        forgetIdentities();
      }
      return { saved: ops.filter(o => o.path.startsWith('grades/')).length, errors };
    }
    case 'DELETE grades/:': {
      adminOnly(me);
      await store.del(`grades/${str(b, 20)}`);
      forgetIdentities();
      return { ok: true };
    }

    // ── 設定（註冊組）──
    case 'PUT settings': {
      adminOnly(me);
      const s = {};
      for (const k of Object.keys(DEFAULT_SETTINGS)) {
        if (!isNum(body[k])) bad('設定值需為數字：' + k);
        s[k] = Number(body[k]);
      }
      if (!(s.handMin <= s.handSize && s.handSize <= s.handMax)) bad('需符合：最少 ≤ 預設 ≤ 最多');
      if (s.subjectCount < 1) bad('科目數至少 1');
      const pat = str(body.studentEmailPattern, 200);
      if (pat) { try { new RegExp(pat); } catch { bad('學生信箱格式不是正確的規則運算式'); } }
      s.studentEmailPattern = pat;
      await store.set('settings/game', s, { merge: true });
      forgetIdentities();
      return { settings: await settingsOf(store) };
    }

    // ── 老師帳號（註冊組）──
    case 'GET staff': {
      adminOnly(me);
      return { staff: (await store.query('staff', [], 500)).map(x => ({ email: x.id, role: x.role, name: x.name || '' })) };
    }
    case 'POST staff': {
      adminOnly(me);
      const email = str(body.email, 100).toLowerCase(), name = str(body.name, 30), role = body.role === 'admin' ? 'admin' : 'teacher';
      if (!/^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(email)) bad('請輸入正確的信箱');
      if (!name) bad('請輸入姓名');
      await store.set(`staff/${email}`, { email, name, role, createdAt: Date.now() });
      forgetIdentities();
      return { ok: true };
    }
    case 'DELETE staff/:': {
      adminOnly(me);
      const email = str(b, 100).toLowerCase();
      if (email === me.email) bad('不能移除自己');
      await store.del(`staff/${email}`);
      forgetIdentities();
      return { ok: true };
    }

    // ── 對戰電腦（學生）：在伺服器開一個有電腦對手的對戰房間 ──
    case 'POST battle/ai': {
      studentOnly(me);
      const code = str(body.roomCode, 6);
      const room = await store.get(`rooms/${code}`);
      if (!room) throw new HttpError(404, '找不到這個教室');
      const battleId = crypto.randomUUID();
      const stub = env.BATTLE.get(env.BATTLE.idFromName(battleId));
      try {
        await stub.init({ battleId, room: { id: code, code, name: room.name, bankId: room.bankId }, players: [{ uid: me.uid, studentNo: me.studentNo, name: me.name, className: me.className }], ai: true });
      } catch (e) { bad('開房失敗：' + (e.message || e)); }
      return { battleId };
    }

    // ── 學習分析（老師、註冊組）──
    case 'GET analytics': {
      staffOnly(me);
      const cls = str(q.get('className'), 30), roomCode = str(q.get('roomCode'), 6);
      const days = Math.min(365, Math.max(1, Number(q.get('days')) || 30));
      if (!cls && !roomCode) bad('請選擇班級或教室');
      const since = Date.now() - days * DAY;
      const [students, stats, battles] = await Promise.all([
        cls ? store.query('grades', [['className', '==', cls]], 200) : Promise.resolve([]),
        cls ? store.query('studentStats', [['className', '==', cls]], 200) : Promise.resolve([]),
        roomCode ? store.query('battles', [['roomCode', '==', roomCode]], 1000) : store.query('battles', [['endedAt', '>=', since]], 2000),
      ]);
      const inClass = bt => !cls || bt.players.some(p => !p.ai && p.className === cls);
      const list = battles.filter(bt => (bt.endedAt || 0) >= since && inClass(bt));
      return { students: students.map(gradeOut), stats: Object.fromEntries(stats.map(s => [s.id, s])), battles: list, since, days };
    }
    case 'GET students/:/logs': {
      staffOnly(me);
      const no = str(b, 20);
      const [logs, battles] = await Promise.all([
        store.query('logs', [['studentNo', '==', no]], 300),
        store.query('battles', [['playerNos', 'array-contains', no]], 200),
      ]);
      return { logs, battles };
    }

    // ── 資料備份（註冊組）──
    case 'GET admin/export': {
      adminOnly(me);
      const cols = ['settings', 'staff', 'grades', 'studentEmails', 'banks', 'bankSecrets', 'rooms', 'studentStats', 'users'];
      const out = { format: 'xueba-cloud-backup', version: 1, exportedAt: Date.now() };
      for (const c of cols) out[c] = Object.fromEntries((await store.query(c, [], 5000)).map(({ id, ...x }) => [id, x]));
      if (q.get('battles')) out.battles = Object.fromEntries((await store.query('battles', [['endedAt', '>=', Date.now() - 365 * DAY]], 5000)).map(({ id, ...x }) => [id, x]));
      return out;
    }
    case 'POST admin/import': {   // 把試玩版「資料備份」的題庫、教室、設定搬上雲端（成績請用成績匯入）
      adminOnly(me);
      const src = body.backup || {};
      if (!Array.isArray(src.banks)) bad('備份檔格式不正確');
      const ops = [], idMap = {}, report = { banks: 0, rooms: 0, settings: false };
      for (const bk of src.banks.slice(0, 200)) {
        const questions = cleanQuestions(bk.questions);
        if (!questions.length) continue;
        const id = newId('bank'); idMap[bk.id] = id;
        ops.push({ path: `bankSecrets/${id}`, data: { ownerId: me.uid, questions } });
        ops.push({ path: `banks/${id}`, data: { name: str(bk.name, 60), subject: str(bk.subject, 20), ownerId: me.uid, ownerName: me.name, createdAt: Date.now(), ...countOf(questions) } });
        report.banks++;
      }
      for (const r of (src.rooms || []).slice(0, 300)) {
        if (!/^\d{6}$/.test(r.code) || !idMap[r.bankId]) continue;
        const bk = src.banks.find(x => x.id === r.bankId);
        ops.push({ path: `rooms/${r.code}`, data: { code: r.code, name: str(r.name, 30), bankId: idMap[r.bankId], bankName: str(bk?.name, 60), ownerId: me.uid, ownerName: me.name, createdAt: Date.now() } });
        report.rooms++;
      }
      if (src.settings) {
        const s = {}; for (const k of Object.keys(DEFAULT_SETTINGS)) if (isNum(src.settings[k])) s[k] = Number(src.settings[k]);
        ops.push({ path: 'settings/game', data: s, merge: true }); report.settings = true;
      }
      await store.batch(ops);
      return { report };
    }
  }
  throw new HttpError(404, '找不到這個功能');
}

function cleanQuestions(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 3000).map(x => ({
    id: str(x.id, 40) || newId('q'), text: str(x.text, 500),
    options: [0, 1, 2, 3].map(i => str(x.options?.[i], 200)),
    answer: Number(x.answer), star: Number(x.star), subject: str(x.subject, 20), explain: str(x.explain, 500),
  })).filter(x => x.text && [0, 1, 2, 3].includes(x.answer) && x.star >= 1 && x.star <= 5 && Number.isInteger(x.star));
}
function countOf(questions) {
  const stars = [0, 0, 0, 0, 0]; questions.forEach(x => stars[x.star - 1]++);
  return { count: questions.length, stars };
}
const roomOut = r => ({ id: r.id, code: r.code || r.id, name: r.name, bankId: r.bankId, bankName: r.bankName || '', ownerId: r.ownerId, ownerName: r.ownerName || '', createdAt: r.createdAt || 0 });
const bankOut = b => ({ id: b.id, name: b.name, subject: b.subject || '', ownerId: b.ownerId, ownerName: b.ownerName || '', count: b.count || 0, stars: b.stars || [0, 0, 0, 0, 0], createdAt: b.createdAt || 0 });
const gradeOut = g => ({ studentNo: g.studentNo || g.id, name: g.name, className: g.className || '', chinese: g.chinese, english: g.english, math: g.math, total: g.total, avg: g.avg, exam: g.exam || '', email: g.email || '' });
export { statsOf };
