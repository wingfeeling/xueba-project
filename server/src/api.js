// ─────────────────────────────────────────────────────────────
// 網站的資料 API（/api/...）
//   不用登入：/api/setup（第一次架設建立超級管理員）、/api/auth/login、/api/auth/google
//   其他都要帶登入憑證（Authorization: Bearer …），伺服器依身分決定能做什麼：
//     super   超級管理員：建立學校、管理各校註冊組帳號
//     admin   註冊組：管理自己學校的老師、學生帳號、成績、數值設定
//     teacher 老師：教室、題庫、學習分析
//     student 學生：對戰
//   每筆資料都記著 schoolId，只能讀寫自己學校的資料。
// ─────────────────────────────────────────────────────────────
import { opsConfig, saveOpsConfig, runMaintenance, cloudflareUsage, evaluate, PLANS } from './usage.js';
import { verifyGoogleToken } from './auth.js';
import { Store, ConflictError } from './db.js';
import { currentUser, createSession, dropSession, forgetSessions, meOf, maskName } from './session.js';
import { hashPassword, checkPassword, codeMaker, passwordProblem, safeEqual, cleanPassRecord } from './crypto.js';
import { DEFAULT_SETTINGS, NUM_SETTINGS, DEFAULT_SUBJECTS, statsOf, levelsOf, averagesOf, scoresOf, formulaText, mergeSettings, cleanSubjectList, normSubject, growthOf, bonusOf, STAT_KEYS } from './formula.js';

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new HttpError(400, msg); };
const deny = msg => { throw new HttpError(403, msg); };
const notFound = msg => { throw new HttpError(404, msg); };
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isNum = v => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v));
const newId = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const DAY = 86400_000;
const EMAIL = /^[^@\s/|]+@[^@\s/|]+\.[^@\s/|]+$/;
const USERNAME = /^[a-z0-9][a-z0-9._-]{1,31}$/;
const SCHOOL = /^[a-z0-9]{2,16}$/;
const LOCK_AFTER = 8, LOCK_MS = 10 * 60_000;
const HIGH = '\uf8ff';

/** 主程式：回傳 Response */
export async function handleApi(req, env, url, cors) {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } });
  const store = new Store(env);
  try {
    // 題目的圖：不用登入（<img> 帶不了登入憑證），網址是圖的 SHA-256，猜不到也不會變
    const img = /^\/api\/img\/([0-9a-f]{64})$/.exec(url.pathname);
    if (img && (req.method === 'GET' || req.method === 'HEAD')) return await serveImage(img[1], env, store, url, cors);
    let body = {};
    if (req.method !== 'GET' && req.method !== 'DELETE') {
      const raw = await req.text();
      if (raw.length > 4_000_000) bad('資料太大，請分批上傳');
      if (raw.trim()) { try { body = JSON.parse(raw); } catch { bad('資料格式錯誤'); } }
    }
    const parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);   // 去掉 'api'
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');

    // 不用登入的功能
    const pub = await publicRoute(req.method, parts, body, env, store);
    if (pub) return json(pub);

    const me = await currentUser(store, token);
    if (!me) throw new HttpError(401, '登入已過期，請重新登入');
    // 還在用初始密碼：只能改密碼、綁定 Gmail、登出
    if (me.mustChange && !['GET me', 'POST me/password', 'POST me/google', 'POST auth/logout'].includes(`${req.method} ${parts.join('/')}`)) {
      deny('請先設定自己的密碼');
    }
    const out = await route(req.method, parts, url.searchParams, body, me, env, store, token, url);
    return json({ ...out, _usage: { reads: store.reads, writes: store.writes } });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof ConflictError) return json({ error: '資料已存在，請換一個' }, 409);
    console.error(e);
    return json({ error: '伺服器發生錯誤：' + (e.message || e) }, 500);
  }
}

// ── 不用登入：架設、登入 ─────────────────────────────────────
const setupTries = { n: 0, at: 0 };
function checkSetupCode(env, code) {
  if (!env.SETUP_CODE) bad('伺服器還沒設定 SETUP_CODE（Cloudflare › 設定 › 變數和機密）');
  if (Date.now() - setupTries.at > 10 * 60_000) { setupTries.n = 0; setupTries.at = Date.now(); }
  if (++setupTries.n > 10) deny('嘗試太多次，請 10 分鐘後再試');
  if (!safeEqual(str(code, 200), String(env.SETUP_CODE))) deny('安裝碼不正確');
}

async function publicRoute(method, parts, body, env, store) {
  const M = method + ' ' + parts.join('/');
  if (M === 'GET setup') {
    const s = await store.get('settings/_super');
    return { needed: !s, ready: !!env.SETUP_CODE };
  }
  if (M === 'POST setup') {   // 第一次架設：建立超級管理員
    checkSetupCode(env, body.code);
    if (await store.get('settings/_super')) deny('已經建立過超級管理員；忘記密碼請用「重設超級管理員密碼」');
    const username = str(body.username, 32).toLowerCase(), name = str(body.name, 30) || '超級管理員';
    if (!USERNAME.test(username)) bad('帳號只能用小寫英文、數字、. _ -，2～32 個字');
    const p = passwordProblem(body.password, username); if (p) bad(p);
    const id = newId('acc');
    await store.batch([
      { path: 'settings/_super', data: { accountId: id }, mustNotExist: true },
      { path: `logins/|${username}`, data: { accountId: id }, mustNotExist: true },
      { path: `accounts/${id}`, data: { schoolId: '', role: 'super', username, name, pass: await hashPassword(body.password), sessVer: 0, createdAt: Date.now() } },
    ]);
    return { ok: true };
  }
  if (M === 'POST setup/reset') {   // 忘記超級管理員密碼：用安裝碼重設
    checkSetupCode(env, body.code);
    const s = await store.get('settings/_super'); if (!s) bad('還沒有超級管理員');
    const acc = await store.get(`accounts/${s.accountId}`); if (!acc) bad('找不到超級管理員帳號');
    const p = passwordProblem(body.password, acc.username); if (p) bad(p);
    await store.set(`accounts/${s.accountId}`, { pass: await hashPassword(body.password), sessVer: (acc.sessVer || 0) + 1, failCount: 0, lockUntil: 0 }, { merge: true });
    forgetSessions();
    return { ok: true, username: acc.username };
  }
  if (M === 'GET public/schools') {   // 登入頁的學校下拉選單：只給代碼和校名（停用的學校不列出）
    const rows = await store.query('schools', [], 2000);
    return { schools: rows.filter(x => !x.disabled).map(x => ({ code: x.id, name: x.name || x.id })).sort((x, y) => x.name.localeCompare(y.name, 'zh-Hant')) };
  }
  if (M === 'POST auth/login') {
    const school = str(body.school, 16).toLowerCase(), username = str(body.username, 32).toLowerCase();
    const password = String(body.password ?? '');
    const fail = () => deny('學校代碼、帳號或密碼不正確');
    if (!username || !password || password.length > 64) fail();
    const map = await store.get(`logins/${school}|${username}`);
    if (!map) fail();
    const acc = await store.get(`accounts/${map.accountId}`);
    if (!acc) fail();
    if (acc.lockUntil > Date.now()) deny(`密碼錯太多次，請 ${Math.ceil((acc.lockUntil - Date.now()) / 60000)} 分鐘後再試`);
    let ok = false;
    if (acc.pass) ok = await checkPassword(password, acc.pass);
    else if (acc.initPass) ok = await checkPassword(password.trim(), acc.initPass);   // 註冊組匯入的初始密碼
    else if (env.SETUP_CODE) ok = safeEqual(password.trim().toLowerCase(), await (await codeMaker(env))(map.accountId, acc.resetN));
    if (!ok) {
      const n = (acc.failCount || 0) + 1;
      await store.set(`accounts/${map.accountId}`, n >= LOCK_AFTER ? { failCount: 0, lockUntil: Date.now() + LOCK_MS } : { failCount: n }, { merge: true });
      fail();
    }
    return finishLogin(store, { id: map.accountId, ...acc }, !!body.remember, 'password');
  }
  if (M === 'POST auth/google') {
    let g;
    try { g = await verifyGoogleToken(str(body.idToken, 4000), env); } catch (e) { throw new HttpError(401, e.message); }
    if (!g.email || !g.emailVerified) deny('這個 Google 帳號沒有已驗證的信箱');
    const map = await store.get(`emails/${g.email}`);
    if (!map) deny(`${g.email} 還沒有綁定帳號。請先用帳號密碼登入，到「個人設定」綁定 Gmail；或請學校註冊組登記你的信箱。`);
    const acc = await store.get(`accounts/${map.accountId}`);
    if (!acc) deny('找不到這個信箱綁定的帳號');
    if (g.picture && g.picture !== acc.photo) { acc.photo = g.picture; await store.set(`accounts/${map.accountId}`, { photo: g.picture }, { merge: true }); }
    return finishLogin(store, { id: map.accountId, ...acc }, !!body.remember, 'google');
  }
  return null;
}

async function finishLogin(store, acc, remember, via) {
  if (acc.disabled) deny('這個帳號已停用，請洽學校註冊組');
  let school = null;
  if (acc.schoolId) {
    school = await store.get(`schools/${acc.schoolId}`);
    if (!school || school.disabled) deny('這間學校的帳號目前停用中');
  }
  const token = await createSession(store, acc, remember, via);
  const ts = Date.now();
  const ops = [{ path: `accounts/${acc.id}`, data: { lastLoginAt: ts, failCount: 0, lockUntil: 0 }, merge: true }];
  if (acc.role === 'student') {
    ops.push({ path: `logs/${newId('log')}`, data: { schoolId: acc.schoolId, sk: skOf(acc.schoolId, acc.studentNo), type: 'login', ts, via, studentNo: acc.studentNo, name: acc.name, className: acc.className || '' } });
  }
  await store.batch(ops);
  if (acc.role === 'student') await store.increment(`studentStats/${skOf(acc.schoolId, acc.studentNo)}`, { loginCount: 1 }, { schoolId: acc.schoolId, studentNo: acc.studentNo, name: acc.name, className: acc.className || '', classKey: classKey(acc.schoolId, acc.className), lastLoginAt: ts });
  return { token, me: meOf(acc, school, via) };
}

// ── 權限 ────────────────────────────────────────────────────
const staffOnly = me => { if (me.role !== 'teacher' && me.role !== 'admin') deny('只有老師或註冊組可以使用'); };
const adminOnly = me => { if (me.role !== 'admin') deny('只有註冊組可以使用'); };
const superOnly = me => { if (me.role !== 'super') deny('只有超級管理員可以使用'); };
const studentOnly = me => { if (me.role !== 'student') deny('只有學生可以使用'); };
const canEdit = (me, doc) => me.role === 'admin' || doc.ownerId === me.uid;
/** 誰可以管理哪個帳號：超級管理員管各校註冊組；註冊組管自己學校的老師與學生 */
function canManage(me, acc) {
  if (me.role === 'super') return acc.role === 'admin';
  if (me.role === 'admin') return acc.schoolId === me.schoolId && (acc.role === 'teacher' || acc.role === 'student');
  return false;
}
const sameSchool = (me, doc) => !!doc && doc.schoolId === me.schoolId;
const skOf = (school, no) => `${school}|${no}`;
const classKey = (school, cls) => `${school}|${cls || ''}`;

async function settingsOf(store, schoolId) {
  const s = await store.get(`settings/${schoolId}`) || {};
  return { ...mergeSettings(s), classes: s.classes || [], subjects: s.subjects || [] };
}
/** 教室自訂的數值科目（老師設定）；沒有自訂時回傳 null，用學校的設定 */
function cleanRoomFormula(f) {
  if (!f || typeof f !== 'object') return null;
  const out = {};
  for (const k of Object.keys(DEFAULT_SUBJECTS)) out[k] = cleanSubjectList(f[k]);
  if (!out.atkSubjects.length) bad('請至少勾選一個攻擊力科目');
  if (!out.defSubjects.length) bad('請至少勾選一個防禦力科目');
  return out;
}
/** 教室自訂的每回合答題秒數（10～300 秒）；空白或沒有填 = 用學校的設定，回傳 null */
function cleanTurnSeconds(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 10 || n > 300) bad('每回合答題時間需在 10～300 秒');
  return n;
}
/** 教室使用的題庫：檢查都是自己學校的，回傳 { ids, names } */
async function roomBanks(store, me, bankIds) {
  const ids = [...new Set((Array.isArray(bankIds) ? bankIds : [bankIds]).map(x => str(x, 60)).filter(Boolean))].slice(0, 20);
  if (!ids.length) bad('請至少選一個題庫');
  const banks = await store.getMany('banks', ids);
  const list = ids.map(id => sameSchool(me, banks.get(id)) ? { id, ...banks.get(id) } : null);
  if (list.some(x => !x)) bad('找不到選擇的題庫');
  return { ids, names: list.map(x => x.name) };
}
/** 學生只拿得到和規則有關的設定，看不到數值公式 */
const publicSettings = s => ({ turnSeconds: s.turnSeconds, lastCallSeconds: s.lastCallSeconds, revealSeconds: s.revealSeconds, handSize: s.handSize, classes: [], subjects: [] });

function cleanNickname(v) {
  const s = str(v, 40).replace(/[<>"'`\\\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  if ([...s].length > 12) bad('暱稱最多 12 個字');
  if (/幹|靠北|靠杯|白癡|白痴|智障|腦殘|垃圾|fuck|shit|bitch|操你|去死/i.test(s)) bad('暱稱有不適當的字，請換一個');
  return s;
}

const accountOut = a => ({
  id: a.id, role: a.role, schoolId: a.schoolId || '', username: a.username, name: a.name || '', nickname: a.nickname || '',
  studentNo: a.studentNo || '', className: a.className || '', email: a.email || '', photo: a.photo || '',
  disabled: !!a.disabled, hasPassword: !!a.pass, importedPass: !a.pass && !!a.initPass, lastLoginAt: a.lastLoginAt || 0, createdAt: a.createdAt || 0,
});

async function createStaffAccount(store, env, { schoolId, role, username, name, email }) {
  username = str(username, 32).toLowerCase(); name = str(name, 30); email = str(email, 100).toLowerCase();
  if (!USERNAME.test(username)) bad('帳號只能用小寫英文、數字、. _ -，2～32 個字');
  if (!name) bad('請輸入姓名');
  if (email && !EMAIL.test(email)) bad('信箱格式不正確');
  const code = await codeMaker(env);   // 沒設定 SETUP_CODE 時先擋下來，不建立帳號
  const id = newId('acc');
  const ops = [
    { path: `logins/${schoolId}|${username}`, data: { accountId: id }, mustNotExist: true },
    { path: `accounts/${id}`, data: { schoolId, role, username, name, email, resetN: 0, sessVer: 0, createdAt: Date.now() } },
  ];
  if (email) ops.push({ path: `emails/${email}`, data: { accountId: id }, mustNotExist: true });
  try { await store.batch(ops); }
  catch (e) { if (e instanceof ConflictError) bad(`帳號「${username}」${email ? '或信箱' : ''}已經有人使用`); throw e; }
  return { id, username, name, role, schoolId, code: await code(id, 0) };
}

// ── 需要登入的功能 ─────────────────────────────────────────────
async function route(method, [a, b, c, d], q, body, me, env, store, token, url) {
  const LIT = new Set(['enter', 'questions', 'logs', 'export', 'ai', 'password', 'nickname', 'google', 'reset', 'codes', 'logout', 'registrars', 'defaults', 'formula', 'initpass', 'teachers', 'images', 'missing', 'copy', 'alloc', 'infuse']);
  const M = method + ' ' + [a, b, c, d].filter(x => x !== undefined && x !== '').map((x, i) => i === 0 || LIT.has(x) ? x : ':').join('/');
  const sid = me.schoolId;
  switch (M) {
    // ── 自己 ──
    case 'GET me': {
      if (me.role === 'super') return { me };
      const settings = await settingsOf(store, sid);
      if (me.role !== 'student') return { me, settings, formulas: formulaText(settings) };
      const [grade, stats, growth] = await Promise.all([store.get(`grades/${skOf(sid, me.studentNo)}`), store.get(`studentStats/${skOf(sid, me.studentNo)}`), myGrowth(store, me)]);
      // 學生只看得到等級，看不到原始分數和內部數值
      return { me, settings: publicSettings(settings), levels: grade ? levelsOf(grade, settings, bonusOf(growth)) : null, stats: statsForStudent(stats), growth: growthForStudent(growthOf(growth)) };
    }
    // ── 學生：用升級得到的能力點數（每次 1～50 點）──
    case 'POST me/alloc': {
      studentOnly(me);
      const k = statKey(body.stat), n = Math.floor(Number(body.n) || 1);
      if (n < 1 || n > 50) bad('點數不正確');
      const g = growthOf(await myGrowth(store, me));
      if (g.pointsFree < n) bad('能力點數不夠');
      if (!(await store.growthSpend(skOf(sid, me.studentNo), 'alloc' + k, n, g.pointsTotal))) bad('能力點數不夠');
      return growthReply(store, me);
    }
    // ── 學生：把精元值灌進某項能力（灌進去就不能退回）──
    case 'POST me/infuse': {
      studentOnly(me);
      const k = statKey(body.stat), n = Math.floor(Number(body.amount) || 0);
      if (n < 1 || n > 1_000_000) bad('精元值不正確');
      const g = growthOf(await myGrowth(store, me));
      if (g.essFree < n) bad('精元值不夠');
      if (!(await store.growthSpend(skOf(sid, me.studentNo), 'ess' + k, n))) bad('精元值不夠');
      return growthReply(store, me);
    }
    case 'POST auth/logout': { await dropSession(store, token); return { ok: true }; }
    case 'POST me/password': {
      const acc = await store.get(`accounts/${me.uid}`);
      if (acc.pass && !(await checkPassword(String(body.current ?? ''), acc.pass))) bad('目前的密碼不正確');
      const p = passwordProblem(body.password, acc.username); if (p) bad(p);
      const ver = (acc.sessVer || 0) + 1;
      await store.set(`accounts/${me.uid}`, { pass: await hashPassword(body.password), initPass: null, sessVer: ver }, { merge: true });
      forgetSessions();
      // 其他裝置的登入全部登出，這台換一組新的憑證
      const newToken = await createSession(store, { ...acc, id: me.uid, sessVer: ver }, true, 'password');
      return { ok: true, token: newToken };
    }
    case 'PUT me/nickname': {
      studentOnly(me);
      const nickname = cleanNickname(body.nickname);
      await store.set(`accounts/${me.uid}`, { nickname }, { merge: true });
      forgetSessions();
      return { ok: true, display: nickname || maskName(me.name) };
    }
    case 'POST me/google': {   // 綁定 Gmail（之後可以用 Gmail 登入，頭像用 Gmail 的照片）
      let g;
      try { g = await verifyGoogleToken(str(body.idToken, 4000), env); } catch (e) { bad(e.message); }
      if (!g.email || !g.emailVerified) bad('這個 Google 帳號沒有已驗證的信箱');
      const acc = await store.get(`accounts/${me.uid}`);
      const cur = await store.get(`emails/${g.email}`);
      if (cur && cur.accountId !== me.uid) bad(`${g.email} 已經綁定在別的帳號`);
      const ops = [{ path: `emails/${g.email}`, data: { accountId: me.uid } }, { path: `accounts/${me.uid}`, data: { email: g.email, photo: g.picture || '' }, merge: true }];
      if (acc.email && acc.email !== g.email) ops.push({ path: `emails/${acc.email}`, delete: true });
      await store.batch(ops);
      forgetSessions();
      return { ok: true, email: g.email, photo: g.picture || '' };
    }
    case 'DELETE me/google': {
      const acc = await store.get(`accounts/${me.uid}`);
      if (!acc.pass) bad('請先設定密碼，再解除 Gmail 綁定（不然會無法登入）');
      const ops = [{ path: `accounts/${me.uid}`, data: { email: '', photo: '' }, merge: true }];
      if (acc.email) ops.push({ path: `emails/${acc.email}`, delete: true });
      await store.batch(ops);
      forgetSessions();
      return { ok: true };
    }

    // ── 超級管理員：學校 ──
    case 'GET schools': {
      superOnly(me);
      const [schools, admins] = await Promise.all([store.query('schools', [], 2000), store.query('accounts', [['role', '==', 'admin']], 5000)]);
      return {
        schools: schools.map(s => ({ code: s.id, name: s.name, disabled: !!s.disabled, createdAt: s.createdAt || 0, registrars: admins.filter(x => x.schoolId === s.id).map(accountOut) }))
          .sort((x, y) => x.code.localeCompare(y.code)),
      };
    }
    case 'POST schools': {
      superOnly(me);
      const code = str(body.code, 16).toLowerCase(), name = str(body.name, 40);
      if (!SCHOOL.test(code)) bad('學校代碼只能用小寫英文和數字，2～16 個字');
      if (!name) bad('請輸入學校名稱');
      if (str(body.regUsername)) await codeMaker(env);   // 沒設定 SETUP_CODE 時先擋下來
      try { await store.set(`schools/${code}`, { name, createdAt: Date.now() }, { mustNotExist: true }); }
      catch (e) { if (e instanceof ConflictError) bad(`學校代碼「${code}」已經有人使用`); throw e; }
      let registrar = null;
      if (str(body.regUsername)) {
        try { registrar = await createStaffAccount(store, env, { schoolId: code, role: 'admin', username: body.regUsername, name: body.regName, email: body.regEmail }); }
        catch (e) { await store.del(`schools/${code}`); throw e; }
      }
      return { ok: true, registrar };
    }
    case 'PUT schools/:': {
      superOnly(me);
      const code = str(b, 16);
      const s = await store.get(`schools/${code}`); if (!s) notFound('找不到這間學校');
      const patch = {};
      if (body.name !== undefined) { patch.name = str(body.name, 40); if (!patch.name) bad('請輸入學校名稱'); }
      if (body.disabled !== undefined) patch.disabled = !!body.disabled;
      await store.set(`schools/${code}`, patch, { merge: true });
      forgetSessions();
      return { ok: true };
    }
    case 'POST schools/:/registrars': {
      superOnly(me);
      const code = str(b, 16);
      if (!(await store.get(`schools/${code}`))) notFound('找不到這間學校');
      return { account: await createStaffAccount(store, env, { schoolId: code, role: 'admin', username: body.username, name: body.name, email: body.email }) };
    }

    // ── 超級管理員：用量提醒與清理 ──
    case 'GET ops/:': case 'PUT ops/:': case 'POST ops/:': {
      superOnly(me);
      const op = `${method} ${a}/${b}`;
      if (op === 'GET ops/usage') {
        const [cfg, snap] = await Promise.all([opsConfig(store), store.get('settings/_usage')]);
        const cf = await cloudflareUsage(env, cfg.plan);
        return { cfg, plans: Object.fromEntries(Object.entries(PLANS).map(([k, v]) => [k, v.name])), period: PLANS[cfg.plan].period, snapshot: snap || null, cf, ...evaluate(cfg.plan, snap, cf) };
      }
      if (op === 'PUT ops/settings') return { cfg: await saveOpsConfig(store, body || {}) };
      if (op === 'POST ops/cleanup') return { snapshot: await runMaintenance(env) };
      notFound('找不到這個功能');
    }

    // ── 帳號管理（超級管理員管註冊組；註冊組管老師、學生）──
    case 'GET accounts': {
      if (me.role !== 'super' && me.role !== 'admin') deny('沒有權限');
      const role = str(q.get('role'), 10);
      let rows;
      if (me.role === 'super') {
        rows = await store.query('accounts', [['role', '==', 'admin'], ...(q.get('school') ? [['schoolId', '==', str(q.get('school'), 16)]] : [])], 2000);
      } else if (role === 'student') {
        const cls = str(q.get('className'), 30), no = str(q.get('no'), 20).toLowerCase();
        if (no) { const m = await store.get(`logins/${sid}|${no}`); const acc = m && await store.get(`accounts/${m.accountId}`); rows = acc && acc.role === 'student' ? [{ id: m.accountId, ...acc }] : []; }
        else if (cls) rows = await store.query('accounts', [['classKey', '==', classKey(sid, cls)]], 300);
        else rows = await store.query('accounts', [['schoolId', '==', sid], ['role', '==', 'student']], 5000);   // 沒選班級：全校學生
      } else {
        rows = await store.query('accounts', [['schoolId', '==', sid], ['role', '==', 'teacher']], 1000);
      }
      return { accounts: rows.map(accountOut).sort((x, y) => (x.className || '').localeCompare(y.className || '', 'zh-Hant', { numeric: true }) || (x.studentNo || x.username).localeCompare(y.studentNo || y.username)) };
    }
    case 'POST accounts': {   // 註冊組新增老師帳號
      adminOnly(me);
      return { account: await createStaffAccount(store, env, { schoolId: sid, role: 'teacher', username: body.username, name: body.name, email: body.email }) };
    }
    case 'GET accounts/codes': {   // 還沒改密碼的帳號的初始密碼（給註冊組列印、發給學生）
      if (me.role !== 'super' && me.role !== 'admin') deny('沒有權限');
      let rows;
      if (me.role === 'super') rows = await store.query('accounts', [['role', '==', 'admin'], ['schoolId', '==', str(q.get('school'), 16)]], 500);
      else if (q.get('className')) rows = await store.query('accounts', [['classKey', '==', classKey(sid, str(q.get('className'), 30))]], 300);
      else rows = await store.query('accounts', [['schoolId', '==', sid], ['role', '==', 'teacher']], 1000);
      const code = await codeMaker(env);
      const list = [];
      // 註冊組匯入的初始密碼只存雜湊，這裡拿不到，標示 imported（註冊組手上有自己的名單）
      for (const r of rows.filter(x => !x.pass && canManage(me, x))) list.push({ username: r.username, name: r.name, studentNo: r.studentNo || '', className: r.className || '', role: r.role, schoolId: r.schoolId, imported: !!r.initPass, code: r.initPass ? '' : await code(r.id, r.resetN) });
      return { list: list.sort((x, y) => (x.studentNo || x.username).localeCompare(y.studentNo || y.username)) };
    }
    case 'PUT accounts/:': {
      const acc = await store.get(`accounts/${b}`);
      if (!acc || !canManage(me, acc)) notFound('找不到這個帳號');
      const patch = {}, ops = [];
      if (body.name !== undefined) { patch.name = str(body.name, 30); if (!patch.name) bad('請輸入姓名'); }
      if (body.disabled !== undefined) { patch.disabled = !!body.disabled; patch.sessVer = (acc.sessVer || 0) + 1; }
      if (body.clearNickname) patch.nickname = '';
      if (body.email !== undefined) {
        const email = str(body.email, 100).toLowerCase();
        if (email && !EMAIL.test(email)) bad('信箱格式不正確');
        if (email !== (acc.email || '')) {
          if (acc.email) ops.push({ path: `emails/${acc.email}`, delete: true });
          if (email) ops.push({ path: `emails/${email}`, data: { accountId: b }, mustNotExist: true });
          patch.email = email; if (!email) patch.photo = '';
        }
      }
      ops.push({ path: `accounts/${b}`, data: patch, merge: true });
      if (patch.name && acc.role === 'student') ops.push({ path: `grades/${skOf(acc.schoolId, acc.studentNo)}`, data: { name: patch.name }, merge: true });
      try { await store.batch(ops); }
      catch (e) { if (e instanceof ConflictError) bad('這個信箱已經綁定在別的帳號'); throw e; }
      forgetSessions();
      return { ok: true };
    }
    case 'POST accounts/:/reset': {   // 重設成新的初始密碼，舊密碼與所有登入失效
      const acc = await store.get(`accounts/${b}`);
      if (!acc || !canManage(me, acc)) notFound('找不到這個帳號');
      const code = await codeMaker(env);
      const n = (acc.resetN || 0) + 1;
      const next = { ...acc, resetN: n, sessVer: (acc.sessVer || 0) + 1, failCount: 0, lockUntil: 0 };
      delete next.pass; delete next.initPass;
      await store.set(`accounts/${b}`, next);
      forgetSessions();
      return { ok: true, username: acc.username, code: await code(b, n) };
    }
    case 'POST accounts/initpass': return importInitPasswords(body, me, store);
    case 'POST accounts/teachers': return importTeachers(body, me, env, store);
    case 'DELETE accounts/:': {
      const acc = await store.get(`accounts/${b}`);
      if (!acc || !canManage(me, acc)) notFound('找不到這個帳號');
      const ops = [{ path: `accounts/${b}`, delete: true }, { path: `logins/${acc.schoolId}|${acc.username}`, delete: true }];
      if (acc.email) ops.push({ path: `emails/${acc.email}`, delete: true });
      if (acc.role === 'student') ops.push({ path: `grades/${skOf(acc.schoolId, acc.studentNo)}`, delete: true });
      await store.batch(ops);
      forgetSessions();
      return { ok: true };
    }

    // ── 教室 ──
    case 'GET rooms': {
      if (me.role === 'super') deny('超級管理員沒有教室');
      if (q.get('q')) {   // 用名稱開頭搜尋（同一間學校）
        const s = str(q.get('q'), 30);
        const rows = await store.query('rooms', [['name', '>=', s], ['name', '<=', s + HIGH], ['schoolId', '==', sid]], 20);
        return { rooms: rows.map(roomOut) };
      }
      if (q.get('list')) {   // 大廳：列出這間學校所有老師建立的教室（學生也可以看）
        const rows = await store.query('rooms', [['schoolId', '==', sid]], 1000);
        return { rooms: rows.map(roomOut).sort((x, y) => x.name.localeCompare(y.name, 'zh-Hant') || x.code.localeCompare(y.code)) };
      }
      staffOnly(me);
      const rows = me.role === 'admin' && q.get('all') ? await store.query('rooms', [['schoolId', '==', sid]], 1000) : await store.query('rooms', [['ownerId', '==', me.uid]], 300);
      return { rooms: rows.map(roomOut).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)) };
    }
    case 'GET rooms/:': {
      const code = str(b, 6);
      if (!/^\d{6}$/.test(code)) bad('教室編號是 6 位數字');
      const room = await store.get(`rooms/${code}`);
      if (!sameSchool(me, room)) notFound('找不到這個教室編號');
      const ids = bankIdsOf(room);
      const banks = await store.getMany('banks', ids);
      const list = ids.map(id => sameSchool(me, banks.get(id)) ? bankOut({ id, ...banks.get(id) }) : null).filter(Boolean);
      const stars = [0, 0, 0, 0, 0]; list.forEach(x => x.stars.forEach((n, i) => { stars[i] += n; }));
      const out = { ...roomOut({ id: code, ...room }), banks: list, bank: { name: list.map(x => x.name).join('、'), count: list.reduce((s, x) => s + x.count, 0), stars } };
      if (me.role === 'teacher' || me.role === 'admin') {   // 公式只給老師、註冊組
        out.formula = room.formula || null;
        out.formulaRules = formulaText(mergeSettings(await store.get(`settings/${sid}`) || {}, room.formula)).rules;
      }
      return { room: out };
    }
    case 'POST rooms/:/enter': {
      const code = str(b, 6);
      if (me.role !== 'student') return { ok: true };
      await store.set(`logs/${newId('log')}`, { schoolId: sid, sk: skOf(sid, me.studentNo), type: 'enter_room', ts: Date.now(), studentNo: me.studentNo, name: me.name, className: me.className, roomCode: code, roomName: str(body.roomName, 60) });
      return { ok: true };
    }
    case 'POST rooms': {
      staffOnly(me);
      const name = str(body.name, 30);
      if (!name) bad('請輸入教室名稱');
      const turnSeconds = cleanTurnSeconds(body.turnSeconds);
      const formula = cleanRoomFormula(body.formula);
      const { ids, names } = await roomBanks(store, me, Array.isArray(body.bankIds) ? body.bankIds : [body.bankId]);
      for (let i = 0; i < 8; i++) {
        const code = String(100000 + Math.floor(Math.random() * 900000));
        const room = { schoolId: sid, code, name, bankIds: ids, bankNames: names, ownerId: me.uid, ownerName: me.name, createdAt: Date.now(), formula, turnSeconds };
        try { await store.set(`rooms/${code}`, room, { mustNotExist: true }); return { room: roomOut({ id: code, ...room }) }; }
        catch (e) { if (!(e instanceof ConflictError)) throw e; }
      }
      throw new Error('產生教室編號失敗，請再試一次');
    }
    case 'PUT rooms/:': {   // 編輯教室：名稱、題庫、數值科目、每回合答題時間（只改有送來的欄位）
      staffOnly(me);
      const code = str(b, 6);
      const room = await store.get(`rooms/${code}`);
      if (!sameSchool(me, room)) notFound('找不到這個教室');
      if (!canEdit(me, room)) deny('只能修改自己建立的教室');
      const patch = {};
      if (body.name !== undefined) { patch.name = str(body.name, 30); if (!patch.name) bad('請輸入教室名稱'); }
      if (body.turnSeconds !== undefined) patch.turnSeconds = cleanTurnSeconds(body.turnSeconds);
      if (body.formula !== undefined) patch.formula = cleanRoomFormula(body.formula);
      if (body.bankIds !== undefined) { const { ids, names } = await roomBanks(store, me, body.bankIds); patch.bankIds = ids; patch.bankNames = names; delete room.bankId; }
      const next = { ...room, ...patch };
      await store.set(`rooms/${code}`, next);
      return { room: roomOut({ id: code, ...next }) };
    }
    case 'PUT rooms/:/formula': {   // 老師改自己教室的數值科目（formula = null 表示改回學校設定）
      staffOnly(me);
      const code = str(b, 6);
      const room = await store.get(`rooms/${code}`);
      if (!sameSchool(me, room)) notFound('找不到這個教室');
      if (!canEdit(me, room)) deny('只能修改自己建立的教室');
      const formula = cleanRoomFormula(body.formula);
      await store.set(`rooms/${code}`, { formula }, { merge: true });
      return { ok: true, formula };
    }
    case 'DELETE rooms/:': {
      staffOnly(me);
      const room = await store.get(`rooms/${str(b, 6)}`);
      if (!sameSchool(me, room)) notFound('找不到這個教室');
      if (!canEdit(me, room)) deny('只能刪除自己建立的教室');
      await store.del(`rooms/${str(b, 6)}`);
      return { ok: true };
    }

    // ── 題庫（答案只有老師、註冊組看得到）──
    case 'GET banks': {
      staffOnly(me);
      const rows = await store.query('banks', [['schoolId', '==', sid]], 1000);
      return { banks: rows.map(bankOut).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)) };
    }
    case 'GET banks/:': {
      staffOnly(me);
      const [meta, sec] = await Promise.all([store.get(`banks/${b}`), store.get(`bankSecrets/${b}`)]);
      if (!sameSchool(me, meta)) notFound('找不到這個題庫');
      return { bank: { ...bankOut({ id: b, ...meta }), questions: sec?.questions || [] } };
    }
    case 'POST banks': {
      staffOnly(me);
      const name = str(body.name, 60); if (!name) bad('請輸入題庫名稱');
      const questions = cleanQuestions(body.questions);
      if (!questions.length) bad('沒有可匯入的題目');
      const id = newId('bank');
      const meta = { schoolId: sid, name, subject: str(body.subject, 20), ownerId: me.uid, ownerName: me.name, createdAt: Date.now(), ...countOf(questions) };
      await store.batch([{ path: `bankSecrets/${id}`, data: { schoolId: sid, ownerId: me.uid, questions } }, { path: `banks/${id}`, data: meta }]);
      return { bank: bankOut({ id, ...meta }) };
    }
    case 'DELETE banks/:': {
      staffOnly(me);
      const meta = await store.get(`banks/${b}`);
      if (!sameSchool(me, meta)) notFound('找不到這個題庫');
      if (!canEdit(me, meta)) deny('只能刪除自己建立的題庫');
      await store.batch([{ path: `banks/${b}`, delete: true }, { path: `bankSecrets/${b}`, delete: true }]);
      return { ok: true };
    }
    case 'DELETE banks/:/questions/:': {
      staffOnly(me);
      const [meta, sec] = await Promise.all([store.get(`banks/${b}`), store.get(`bankSecrets/${b}`)]);
      if (!sameSchool(me, meta) || !sec) notFound('找不到這個題庫');
      if (!canEdit(me, meta)) deny('只能修改自己建立的題庫');
      const questions = sec.questions.filter(x => x.id !== d);
      await store.batch([{ path: `bankSecrets/${b}`, data: { questions }, merge: true }, { path: `banks/${b}`, data: countOf(questions), merge: true }]);
      return { ok: true, count: questions.length };
    }

    case 'PUT banks/:/questions/:': {   // 換題目或選項的圖（img：題目的圖；optImg：A～D 的圖；空字串代表拿掉）
      staffOnly(me);
      const [meta, sec] = await Promise.all([store.get(`banks/${b}`), store.get(`bankSecrets/${b}`)]);
      if (!sameSchool(me, meta) || !sec) notFound('找不到這個題庫');
      if (!canEdit(me, meta)) deny('只能修改自己建立的題庫');
      const i = sec.questions.findIndex(x => x.id === d);
      if (i < 0) notFound('找不到這一題');
      const old = sec.questions[i];
      const next = cleanQuestions([{ ...old, img: body.img !== undefined ? body.img : old.img, optImg: body.optImg !== undefined ? body.optImg : old.optImg }])[0];
      if (!next) bad('每個選項要有文字或圖');
      for (const h of [next.img, ...(next.optImg || [])].filter(Boolean)) {
        if (h !== old.img && !(old.optImg || []).includes(h) && !(await imageExists(store, env, url, h))) bad('圖還沒上傳完成，請再試一次');
      }
      const questions = sec.questions.slice(); questions[i] = next;
      await store.batch([{ path: `bankSecrets/${b}`, data: { questions }, merge: true }, { path: `banks/${b}`, data: countOf(questions), merge: true }]);
      return { question: next };
    }

    // ── 題目的圖（老師、註冊組上傳；存在資料庫，用 SHA-256 當編號，同一張圖只存一份）──
    case 'POST images/missing': {   // 先問哪些圖還沒存，沒存的才上傳（省流量和寫入額度）
      staffOnly(me);
      const hs = [...new Set((Array.isArray(body.hashes) ? body.hashes : []).map(String).filter(h => HASH.test(h)))].slice(0, 2000);
      const got = await store.getMany('images', hs);
      return { missing: hs.filter(h => !got.has(h)) };
    }
    case 'POST images': {
      staffOnly(me);
      const list = Array.isArray(body.images) ? body.images.slice(0, 200) : [];
      if (!list.length) bad('沒有圖');
      const hashes = [], ops = [];
      for (const x of list) {
        const im = await checkImage(x && x.b64);
        hashes.push(im.hash);
        if (!ops.some(o => o.path === `images/${im.hash}`)) ops.push({ path: `images/${im.hash}`, data: { type: im.type, b64: im.b64, size: im.size, schoolId: sid, at: Date.now() } });
      }
      const got = await store.getMany('images', ops.map(o => o.path.slice(7)));
      const todo = ops.filter(o => !got.has(o.path.slice(7)));
      if (todo.length) await store.batch(todo);
      return { hashes };
    }

    // ── 現成練習題庫：各校老師把自己的題庫分享出來，每間學校都能加入一份到自己的題庫 ──
    case 'GET library': {
      libraryReader(me);
      const rows = await store.query('library', [], 2000);
      return { library: rows.map(libOut).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)) };
    }
    case 'GET library/:': {
      libraryReader(me);
      const [meta, sec] = await Promise.all([store.get(`library/${b}`), store.get(`librarySecrets/${b}`)]);
      if (!meta || !sec) notFound('找不到這個現成題庫（可能已經取消分享）');
      return { bank: { ...libOut({ id: b, ...meta }), questions: sec.questions || [] } };
    }
    case 'POST library': {   // 分享自己學校的題庫（同一個題庫再分享一次 = 更新成最新的題目）
      staffOnly(me);
      const bid = str(body.bankId, 60);
      const [meta, sec, school] = await Promise.all([store.get(`banks/${bid}`), store.get(`bankSecrets/${bid}`), store.get(`schools/${sid}`)]);
      if (!sameSchool(me, meta) || !sec) notFound('找不到這個題庫');
      if (!canEdit(me, meta)) deny('只能分享自己建立的題庫');
      const questions = cleanQuestions(sec.questions);
      if (!questions.length) bad('這個題庫沒有題目');
      const old = (await store.query('library', [['srcBankId', '==', bid]], 5)).find(x => x.schoolId === sid);
      const id = old ? old.id : newId('lib');
      const lib = {
        name: str(body.name, 60) || meta.name, subject: str(body.subject, 20) || meta.subject || '', note: str(body.note, 200),
        schoolId: sid, schoolName: school?.name || sid, ownerId: me.uid, ownerName: me.name, srcBankId: bid,
        createdAt: old?.createdAt || Date.now(), updatedAt: Date.now(), ...countOf(questions),
      };
      await store.batch([{ path: `librarySecrets/${id}`, data: { questions } }, { path: `library/${id}`, data: lib }]);
      return { item: libOut({ id, ...lib }), updated: !!old };
    }
    case 'DELETE library/:': {
      const meta = await store.get(`library/${b}`);
      if (!meta) notFound('找不到這個現成題庫');
      if (me.role !== 'super' && !(sameSchool(me, meta) && canEdit(me, meta))) deny('只能取消自己分享的題庫');
      await store.batch([{ path: `library/${b}`, delete: true }, { path: `librarySecrets/${b}`, delete: true }]);
      return { ok: true };
    }
    case 'POST library/:/copy': {   // 把現成題庫加入自己學校的題庫（複製一份，之後各改各的）
      staffOnly(me);
      const [meta, sec] = await Promise.all([store.get(`library/${b}`), store.get(`librarySecrets/${b}`)]);
      if (!meta || !sec) notFound('找不到這個現成題庫（可能已經取消分享）');
      const questions = cleanQuestions(sec.questions);
      const id = newId('bank');
      const bank = { schoolId: sid, name: str(body.name, 60) || meta.name, subject: meta.subject || '', ownerId: me.uid, ownerName: me.name, createdAt: Date.now(), fromLibrary: b, ...countOf(questions) };
      await store.batch([{ path: `bankSecrets/${id}`, data: { schoolId: sid, ownerId: me.uid, questions } }, { path: `banks/${id}`, data: bank }]);
      return { bank: bankOut({ id, ...bank }) };
    }

    // ── 成績（註冊組匯入；老師可查）──
    case 'GET grades': {
      staffOnly(me);
      let rows;
      if (q.get('no')) { const g = await store.get(`grades/${skOf(sid, str(q.get('no'), 20))}`); rows = g ? [g] : []; }
      else if (q.get('className')) rows = await store.query('grades', [['classKey', '==', classKey(sid, str(q.get('className'), 30))]], 300);
      else bad('請選擇班級或輸入學號');
      const s = await settingsOf(store, sid);
      return { students: rows.map(g => gradeOut(g, s)).sort((x, y) => x.studentNo.localeCompare(y.studentNo)) };
    }
    case 'POST grades': return importGrades(body, me, env, store);

    // ── 數值設定（註冊組）──
    case 'PUT settings': {
      adminOnly(me);
      const s = {};
      for (const k of Object.keys(NUM_SETTINGS)) {
        if (k === 'lastCallSeconds' && (body[k] === undefined || body[k] === null || body[k] === '')) body[k] = NUM_SETTINGS[k];   // 舊版畫面沒有這欄
        if (!isNum(body[k])) bad('設定值需為數字：' + k);
        s[k] = Number(body[k]);
      }
      for (const k of Object.keys(DEFAULT_SUBJECTS)) s[k] = cleanSubjectList(body[k] ?? DEFAULT_SUBJECTS[k]);
      if (!s.atkSubjects.length) bad('請至少勾選一個攻擊力科目');
      if (!s.defSubjects.length) bad('請至少勾選一個防禦力科目');
      if (!(s.hpMul > 0 && s.hpMul <= 1000) || !(s.defMul >= 0 && s.defMul <= 100)) bad('倍數超出範圍');
      if (body.subjects !== undefined) s.subjects = cleanSubjectList(body.subjects);
      if (!(s.handMin <= s.handSize && s.handSize <= s.handMax)) bad('需符合：最少 ≤ 預設 ≤ 最多');
      if (s.turnSeconds < 10 || s.turnSeconds > 300) bad('每回合時間需在 10～300 秒');
      if (!(s.lastCallSeconds >= 10 && s.lastCallSeconds <= 300)) bad('對手結束後的剩餘時間需在 10～300 秒');
      await store.set(`settings/${sid}`, s, { merge: true });
      const ns = await settingsOf(store, sid);
      return { settings: ns, formulas: formulaText(ns) };
    }
    case 'GET settings/defaults': { staffOnly(me); return { settings: DEFAULT_SETTINGS }; }

    // ── 對戰電腦（學生）：在伺服器開一個有電腦對手的對戰房間 ──
    case 'POST battle/ai': {
      studentOnly(me);
      const code = str(body.roomCode, 6);
      const room = await store.get(`rooms/${code}`);
      if (!sameSchool(me, room)) notFound('找不到這個教室');
      const battleId = crypto.randomUUID();
      const stub = env.BATTLE.get(env.BATTLE.idFromName(battleId));
      try {
        await stub.init({ battleId, room: roomForBattle(code, room), players: [playerOf(me)], ai: true });
      } catch (e) { bad('開房失敗：' + (e.message || e)); }
      return { battleId };
    }

    // ── 學習分析（老師、註冊組）──
    case 'GET analytics': {
      staffOnly(me);
      const cls = str(q.get('className'), 30), roomCode = str(q.get('roomCode'), 6);
      const days = Math.min(365, Math.max(1, Number(q.get('days')) || 30));
      const all = !cls && !roomCode;   // 班級、教室都沒選：全校學生
      const since = Date.now() - days * DAY;
      const [students, stats, accts, battles] = await Promise.all([
        cls ? store.query('grades', [['classKey', '==', classKey(sid, cls)]], 300) : all ? store.query('grades', [['schoolId', '==', sid]], 5000) : Promise.resolve([]),
        cls ? store.query('studentStats', [['classKey', '==', classKey(sid, cls)]], 300) : all ? store.query('studentStats', [['schoolId', '==', sid]], 5000) : Promise.resolve([]),
        cls ? store.query('accounts', [['classKey', '==', classKey(sid, cls)]], 300) : all ? store.query('accounts', [['schoolId', '==', sid], ['role', '==', 'student']], 5000) : Promise.resolve([]),
        roomCode ? store.query('battles', [['roomCode', '==', roomCode], ['schoolId', '==', sid]], 1000) : store.query('battles', [['endedAt', '>=', since], ['schoolId', '==', sid]], 3000),
      ]);
      const nick = Object.fromEntries(accts.map(x => [x.studentNo, x.nickname || '']));
      const inClass = bt => !cls || bt.players.some(p => !p.ai && p.className === cls);
      const list = battles.filter(bt => (bt.endedAt || 0) >= since && inClass(bt));
      const s = await settingsOf(store, sid);
      return { students: students.map(g => ({ ...gradeOut(g, s), nickname: nick[g.studentNo] || '' })).sort((x, y) => (x.className || '').localeCompare(y.className || '', 'zh-Hant', { numeric: true }) || String(x.studentNo).localeCompare(String(y.studentNo))), stats: Object.fromEntries(stats.map(x => [x.studentNo, x])), battles: list, since, days };
    }
    case 'GET students/:/logs': {
      staffOnly(me);
      const sk = skOf(sid, str(b, 20));
      const [logs, battles] = await Promise.all([
        store.query('logs', [['sk', '==', sk]], 300),
        store.query('battles', [['playerNos', 'array-contains', sk]], 200),
      ]);
      return { logs, battles };
    }

    // ── 資料備份（註冊組：只含自己學校）──
    case 'GET admin/export': {
      adminOnly(me);
      const out = { format: 'xueba-school-backup', version: 2, schoolId: sid, exportedAt: Date.now() };
      out.settings = await store.get(`settings/${sid}`) || {};
      out.accounts = (await store.query('accounts', [['schoolId', '==', sid]], 20000)).map(accountOut);
      for (const col of ['grades', 'banks', 'bankSecrets', 'rooms', 'studentStats', 'growth']) {
        out[col] = Object.fromEntries((await store.query(col, [['schoolId', '==', sid]], 20000)).map(({ id, ...x }) => [id, x]));
      }
      if (q.get('battles')) out.battles = Object.fromEntries((await store.query('battles', [['endedAt', '>=', Date.now() - 365 * DAY], ['schoolId', '==', sid]], 20000)).map(({ id, ...x }) => [id, x]));
      return out;
    }
  }
  throw new HttpError(404, '找不到這個功能');
}

/** 學生自己的成長資料（同校才算） */
async function myGrowth(store, me) {
  const d = await store.get(`growth/${skOf(me.schoolId, me.studentNo)}`);
  return d && d.schoolId === me.schoolId ? d : null;
}
const statKey = v => { const k = String(v || ''); if (!STAT_KEYS.includes(k)) bad('不正確的能力'); return k[0].toUpperCase() + k.slice(1); };
/** 加點／灌精元之後：回傳新的成長資料和三項能力等級 */
async function growthReply(store, me) {
  const [growth, grade, settings] = await Promise.all([myGrowth(store, me), store.get(`grades/${skOf(me.schoolId, me.studentNo)}`), settingsOf(store, me.schoolId)]);
  return { ok: true, growth: growthForStudent(growthOf(growth)), levels: grade ? levelsOf(grade, settings, bonusOf(growth)) : null };
}
/** 學生看得到的成長資料：等級、經驗條、點數、精元值；不含任何能力的實際數值與公式 */
function growthForStudent(g) {
  return {
    level: g.level, expInto: g.expInto, expNeed: g.expNeed, pointsFree: g.pointsFree, essFree: g.essFree,
    stat: Object.fromEntries(STAT_KEYS.map(k => [k, { plus: g.stat[k].plus, into: g.stat[k].into, need: g.stat[k].need }])),
  };
}

/** 學生自己的戰績（只有次數與正確率，沒有內部數值） */
function statsForStudent(s) {
  s = s || {};
  return { answered: s.answered || 0, correct: s.correct || 0, battles: s.battles || 0, wins: s.wins || 0 };
}

/** 匯入成績：同時建立或更新學生帳號（帳號＝學號，初始密碼由系統產生） */
async function importGrades(body, me, env, store) {
  adminOnly(me);
  const sid = me.schoolId;
  const list = Array.isArray(body.records) ? body.records.slice(0, 400) : bad('沒有資料');
  const code = await codeMaker(env);
  const errors = [], recs = [], seen = new Set();
  const ts = Date.now();
  for (const r of list) {
    const rec = {
      schoolId: sid, studentNo: str(r.studentNo, 20), name: str(r.name, 30), className: str(r.className, 30),
      scores: cleanScores(r), exam: str(r.exam, 30), updatedAt: ts,
    };
    const email = str(r.email, 100).toLowerCase();
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(rec.studentNo) || !rec.name) { errors.push(`學號「${rec.studentNo}」：學號或姓名不正確`); continue; }
    if (!Object.keys(rec.scores).length) { errors.push(`學號 ${rec.studentNo}：沒有任何科目分數`); continue; }
    if (email && !EMAIL.test(email)) { errors.push(`學號 ${rec.studentNo}：信箱格式不正確`); continue; }
    const username = rec.studentNo.toLowerCase();
    if (seen.has(username)) { errors.push(`學號 ${rec.studentNo}：檔案裡重複出現`); continue; }
    seen.add(username);
    rec.classKey = classKey(sid, rec.className);
    recs.push({ rec, email, username });
  }
  const [logins, emails] = await Promise.all([
    store.getMany('logins', recs.map(x => `${sid}|${x.username}`)),
    store.getMany('emails', recs.filter(x => x.email).map(x => x.email)),
  ]);
  const existing = await store.getMany('accounts', [...logins.values()].map(x => x.accountId));
  const ops = [], created = [], classes = new Set(), subjects = new Set(), usedEmails = new Set();
  let saved = 0;
  for (const { rec, email, username } of recs) {
    const login = logins.get(`${sid}|${username}`);
    const acc = login && existing.get(login.accountId);
    if (login && (!acc || acc.role !== 'student')) { errors.push(`學號 ${rec.studentNo}：帳號「${username}」已經被老師或其他人使用`); continue; }
    const accountId = login ? login.accountId : 'acc_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    const emailOwner = email && emails.get(email);
    if (email && ((emailOwner && emailOwner.accountId !== accountId) || usedEmails.has(email))) { errors.push(`學號 ${rec.studentNo}：信箱 ${email} 已經綁定在別的帳號`); continue; }
    if (email) usedEmails.add(email);
    ops.push({ path: `grades/${skOf(sid, rec.studentNo)}`, data: { ...rec, accountId } });
    const info = { name: rec.name, className: rec.className, classKey: rec.classKey };
    if (acc) {
      if (email && email !== acc.email) {
        if (acc.email) ops.push({ path: `emails/${acc.email}`, delete: true });
        ops.push({ path: `emails/${email}`, data: { accountId } });
        info.email = email;
      }
      ops.push({ path: `accounts/${accountId}`, data: info, merge: true });
    } else {
      ops.push({ path: `logins/${sid}|${username}`, data: { accountId } });
      ops.push({ path: `accounts/${accountId}`, data: { schoolId: sid, role: 'student', username, studentNo: rec.studentNo, ...info, email: email || '', resetN: 0, sessVer: 0, createdAt: ts } });
      if (email) ops.push({ path: `emails/${email}`, data: { accountId } });
      created.push({ username, name: rec.name, studentNo: rec.studentNo, className: rec.className, code: await code(accountId, 0) });
    }
    if (rec.className) classes.add(rec.className);
    Object.keys(rec.scores).forEach(k => subjects.add(k));
    saved++;
  }
  if (ops.length) {
    const s = await store.get(`settings/${sid}`) || {};
    const all = [...new Set([...(s.classes || []), ...classes])].sort((x, y) => x.localeCompare(y, 'zh-Hant'));
    // 記下學校出現過的科目，數值設定頁可以直接勾選
    const subj = cleanSubjectList([...(s.subjects || []), ...subjects]);
    ops.push({ path: `settings/${sid}`, data: { classes: all, subjects: subj }, merge: true });
    await store.batch(ops);
    forgetSessions();
  }
  return { saved, created, errors };
}

/**
 * 註冊組匯入學生的初始密碼：records = [{ studentNo, pass: { s, h, i } }]（每批最多 400 人）
 *   密碼在註冊組的瀏覽器先雜湊，伺服器不會拿到明文；學生用它第一次登入後必須改成自己的密碼。
 *   已經改過自己密碼的學生預設略過；overwrite = true 時也一起換掉（舊密碼和所有登入失效）。
 */
async function importInitPasswords(body, me, store) {
  adminOnly(me);
  const sid = me.schoolId, overwrite = !!body.overwrite;
  const list = Array.isArray(body.records) ? body.records.slice(0, 400) : bad('沒有資料');
  const errors = [], skipped = [], recs = [], seen = new Set();
  for (const r of list) {
    const no = str(r.studentNo, 20), username = no.toLowerCase();
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(no)) { errors.push(`學號「${no}」格式不正確`); continue; }
    if (seen.has(username)) { errors.push(`學號 ${no}：檔案裡重複出現`); continue; }
    seen.add(username);
    const pass = cleanPassRecord(r.pass);
    if (!pass) { errors.push(`學號 ${no}：密碼資料不正確`); continue; }
    recs.push({ no, username, pass });
  }
  const logins = await store.getMany('logins', recs.map(x => `${sid}|${x.username}`));
  const accts = await store.getMany('accounts', [...logins.values()].map(x => x.accountId));
  const ops = [];
  for (const { no, username, pass } of recs) {
    const login = logins.get(`${sid}|${username}`);
    const acc = login && accts.get(login.accountId);
    if (!acc || acc.role !== 'student' || acc.schoolId !== sid) { errors.push(`學號 ${no}：找不到這位學生的帳號（請先匯入成績）`); continue; }
    if (acc.pass && !overwrite) { skipped.push(no); continue; }
    ops.push({ path: `accounts/${login.accountId}`, merge: true, data: { initPass: pass, pass: null, sessVer: (acc.sessVer || 0) + 1, failCount: 0, lockUntil: 0 } });
  }
  if (ops.length) { await store.batch(ops); forgetSessions(); }
  return { saved: ops.length, skipped, errors };
}

/**
 * 註冊組匯入老師帳號：records = [{ username, name, email, pass: { s, h, i } }]（每批最多 400 人）
 *   新帳號：建立老師帳號；有 pass（在註冊組瀏覽器先雜湊的初始密碼）就用它，沒有就用系統產生的初始密碼。
 *   已經有的老師帳號：更新姓名、Gmail（有填才改）；有 pass 時換成匯入的初始密碼
 *     （已經改過自己密碼的老師預設略過；overwrite = true 時一起換，舊密碼和所有登入失效）。
 */
async function importTeachers(body, me, env, store) {
  adminOnly(me);
  const sid = me.schoolId, overwrite = !!body.overwrite;
  const list = Array.isArray(body.records) ? body.records.slice(0, 400) : bad('沒有資料');
  const code = await codeMaker(env);
  const errors = [], skipped = [], recs = [], seen = new Set();
  for (const r of list) {
    const username = str(r.username, 32).toLowerCase(), name = str(r.name, 30), email = str(r.email, 100).toLowerCase();
    if (!USERNAME.test(username)) { errors.push(`帳號「${username}」：只能用小寫英文、數字、. _ -，2～32 個字`); continue; }
    if (seen.has(username)) { errors.push(`帳號 ${username}：檔案裡重複出現`); continue; }
    seen.add(username);
    if (email && !EMAIL.test(email)) { errors.push(`帳號 ${username}：信箱格式不正確`); continue; }
    let pass = null;
    if (r.pass) { pass = cleanPassRecord(r.pass); if (!pass) { errors.push(`帳號 ${username}：密碼資料不正確`); continue; } }
    recs.push({ username, name, email, pass });
  }
  const [logins, emails] = await Promise.all([
    store.getMany('logins', recs.map(x => `${sid}|${x.username}`)),
    store.getMany('emails', recs.filter(x => x.email).map(x => x.email)),
  ]);
  const accts = await store.getMany('accounts', [...logins.values()].map(x => x.accountId));
  const ops = [], created = [], usedEmails = new Set(), ts = Date.now();
  let updated = 0, passSet = 0;
  for (const { username, name, email, pass } of recs) {
    const login = logins.get(`${sid}|${username}`);
    const acc = login && accts.get(login.accountId);
    if (login && (!acc || acc.role !== 'teacher' || acc.schoolId !== sid)) { errors.push(`帳號 ${username}：已經被學生或其他人使用`); continue; }
    const accountId = login ? login.accountId : newId('acc');
    const owner = email && emails.get(email);
    if (email && ((owner && owner.accountId !== accountId) || usedEmails.has(email))) { errors.push(`帳號 ${username}：信箱 ${email} 已經綁定在別的帳號`); continue; }
    if (email) usedEmails.add(email);
    if (!acc) {
      if (!name) { errors.push(`帳號 ${username}：新帳號要有姓名`); continue; }
      ops.push({ path: `logins/${sid}|${username}`, data: { accountId } });
      ops.push({ path: `accounts/${accountId}`, data: { schoolId: sid, role: 'teacher', username, name, email, resetN: 0, sessVer: 0, createdAt: ts, ...(pass ? { initPass: pass } : {}) } });
      if (email) ops.push({ path: `emails/${email}`, data: { accountId } });
      created.push({ id: accountId, username, name, role: 'teacher', imported: !!pass, code: pass ? '' : await code(accountId, 0) });
      if (pass) passSet++;
      continue;
    }
    const patch = {};
    if (name && name !== acc.name) patch.name = name;
    if (email && email !== (acc.email || '')) {
      if (acc.email) ops.push({ path: `emails/${acc.email}`, delete: true });
      ops.push({ path: `emails/${email}`, data: { accountId } });
      patch.email = email;
    }
    if (pass) {
      if (acc.pass && !overwrite) skipped.push(username);
      else { Object.assign(patch, { initPass: pass, pass: null, sessVer: (acc.sessVer || 0) + 1, failCount: 0, lockUntil: 0 }); passSet++; }
    }
    if (Object.keys(patch).length) { ops.push({ path: `accounts/${accountId}`, data: patch, merge: true }); updated++; }
  }
  if (ops.length) { await store.batch(ops); forgetSessions(); }
  return { created, updated, passSet, skipped, errors };
}

/** 各科分數：{ 科目: 分數 }。分數只取數字的部分（58* → 58），沒有數字的格子代表沒有分數 */
const scoreNum = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = /\d+(?:\.\d+)?/.exec(String(v ?? '').replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
  return m ? Number(m[0]) : null;
};
function cleanScores(r) {
  const src = r.scores && typeof r.scores === 'object' ? Object.entries(r.scores)
    : [['國文', r.chinese], ['英文', r.english], ['數學', r.math]];   // 舊格式
  const out = {};
  for (const [k, v] of src.slice(0, 40)) {
    const name = cleanSubjectList([k])[0], n = scoreNum(v);
    if (!name || n === null || n > 1000) continue;
    if (Object.keys(out).length >= 30) break;
    out[name] = n;
  }
  return out;
}

// 題目可以有圖：img 是題目的圖、optImg 是 A～D 選項的圖（都是圖的 SHA-256；沒有圖就不存這個欄位）
// 選項有圖時，文字可以空白
const HASH = /^[0-9a-f]{64}$/;
const hashOf = v => (typeof v === 'string' && HASH.test(v) ? v : '');
function cleanQuestions(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 3000).map(x => {
    const q = {
      id: str(x.id, 40) || newId('q'), text: str(x.text, 500),
      options: [0, 1, 2, 3].map(i => str(x.options?.[i], 200)),
      answer: Number(x.answer), star: Number(x.star), subject: str(x.subject, 20), explain: str(x.explain, 500),
    };
    const img = hashOf(x.img), optImg = [0, 1, 2, 3].map(i => hashOf(Array.isArray(x.optImg) ? x.optImg[i] : ''));
    if (img) q.img = img;
    if (optImg.some(Boolean)) q.optImg = optImg;
    return q;
  }).filter(x => x.text && [0, 1, 2, 3].includes(x.answer) && x.star >= 1 && x.star <= 5 && Number.isInteger(x.star)
    && (!x.optImg || x.options.every((o, i) => o || x.optImg[i])));
}
function countOf(questions) {
  const stars = [0, 0, 0, 0, 0]; questions.forEach(x => stars[x.star - 1]++);
  return { count: questions.length, stars, figs: questions.filter(x => x.img || x.optImg).length };
}

// ── 圖 ──
/** base64 → 位元組（新版執行環境有內建的快速版本，省 CPU 時間） */
const fromB64 = b64 => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};
const IMG_MAX = 600_000;   // 一張圖最大 600KB（題目的線條圖通常 5～50KB）
function sniff(u) {
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return 'image/gif';
  if (u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) return 'image/webp';
  return '';
}
async function checkImage(b64) {
  let u;
  try { u = fromB64(String(b64 || '').replace(/\s/g, '')); }
  catch { bad('圖的資料格式錯誤'); }
  if (!u.length) bad('圖是空的');
  if (u.length > IMG_MAX) bad(`有一張圖太大（${Math.round(u.length / 1024)}KB），請縮小到 ${IMG_MAX / 1000}KB 以下`);
  const type = sniff(u);
  if (!type) bad('只能用 PNG、JPG、GIF、WebP 的圖');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map(x => x.toString(16).padStart(2, '0')).join('');
  return { hash, type, size: u.length, b64: String(b64).replace(/\s/g, '') };
}
/** 網站內建的現成題庫，圖是網站裡的檔案（samples/banks/img/雜湊.png），不在資料庫 */
const assetImage = (env, url, h) => env.ASSETS && url ? env.ASSETS.fetch(new Request(new URL(`/samples/banks/img/${h}.png`, url))) : null;
async function imageExists(store, env, url, h) {
  if (await store.get(`images/${h}`)) return true;
  const r = await assetImage(env, url, h);
  return !!(r && r.ok);
}
async function serveImage(h, env, store, url, cors) {
  const headers = { 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", ...cors };
  const im = await store.get(`images/${h}`);
  if (im) {
    return new Response(fromB64(im.b64), { headers: { ...headers, 'content-type': im.type } });
  }
  const r = await assetImage(env, url, h);
  if (r && r.ok) return new Response(r.body, { headers: { ...headers, 'content-type': 'image/png' } });
  return new Response('not found', { status: 404, headers: { 'cache-control': 'no-store', ...cors } });
}

// ── 現成練習題庫 ──
const libraryReader = me => { if (!['teacher', 'admin', 'super'].includes(me.role)) deny('只有老師或註冊組可以使用'); };
const libOut = x => ({ id: x.id, name: x.name, subject: x.subject || '', note: x.note || '', schoolId: x.schoolId, schoolName: x.schoolName || '', ownerId: x.ownerId, ownerName: x.ownerName || '', srcBankId: x.srcBankId || '', count: x.count || 0, stars: x.stars || [0, 0, 0, 0, 0], figs: x.figs || 0, createdAt: x.createdAt || 0, updatedAt: x.updatedAt || 0 });
const bankIdsOf = r => (Array.isArray(r.bankIds) && r.bankIds.length ? r.bankIds : r.bankId ? [r.bankId] : []);
const roomOut = r => ({
  id: r.id, code: r.code || r.id, name: r.name, bankIds: bankIdsOf(r), bankName: (r.bankNames || [r.bankName || '']).filter(Boolean).join('、'),
  ownerId: r.ownerId, ownerName: r.ownerName || '', createdAt: r.createdAt || 0, custom: !!r.formula, turnSeconds: r.turnSeconds || null,
});
export const roomForBattle = (code, r) => ({ id: code, code, name: r.name, schoolId: r.schoolId, bankIds: bankIdsOf(r) });
export const playerOf = me => ({ uid: me.uid, studentNo: me.studentNo, name: me.name, display: me.display, photo: me.photo || '', className: me.className, schoolId: me.schoolId });
const bankOut = b => ({ id: b.id, name: b.name, subject: b.subject || '', ownerId: b.ownerId, ownerName: b.ownerName || '', count: b.count || 0, stars: b.stars || [0, 0, 0, 0, 0], figs: b.figs || 0, createdAt: b.createdAt || 0 });
/** 老師、註冊組看到的成績：原始分數＋等級＋內部數值 */
function gradeOut(g, s) {
  const st = statsOf(g, s), lv = levelsOf(g, s), a = averagesOf(g, s);
  const r1 = x => Math.round(x * 10) / 10;
  return {
    studentNo: g.studentNo, name: g.name, className: g.className || '', exam: g.exam || '', scores: scoresOf(g),
    atkAvg: r1(a.atk.avg), defAvg: r1(a.def.avg), hpAvg: r1(a.hp.avg),
    fallback: [a.atk.fallback && '攻擊', a.def.fallback && '防禦', a.hp.fallback && '血量'].filter(Boolean),
    ...st, ...lv,
  };
}
