// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 資料存取（頁面只呼叫這裡）
// 所有資料都存在雲端資料庫，經過伺服器的資料 API 讀寫；每個人只拿得到自己有權限的資料。
// ─────────────────────────────────────────────────────────────
import { api } from './net.js';
import { local } from './store.js';

export const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const enc = encodeURIComponent;

// ── 自己 ──
export const me = () => api('GET', 'me');
export const logout = () => api('POST', 'auth/logout').catch(() => { });
export const changePassword = (current, password) => api('POST', 'me/password', { current, password });
export const setNickname = nickname => api('PUT', 'me/nickname', { nickname });
export const bindGoogle = idToken => api('POST', 'me/google', { idToken });
export const unbindGoogle = () => api('DELETE', 'me/google');

let settingsCache = null, formulaCache = null;
export async function settings(force = false) {
  if (!settingsCache || force) { const r = await me(); settingsCache = r.settings || {}; formulaCache = r.formulas || null; }
  return settingsCache;
}
export const settingsNow = () => settingsCache || {};
/** 公式說明（伺服器只給老師、註冊組；學生拿到 null） */
export const formulas = () => formulaCache;
export async function saveSettings(s) { const r = await api('PUT', 'settings', s); settingsCache = r.settings; formulaCache = r.formulas; return settingsCache; }
export const defaultSettings = async () => (await api('GET', 'settings/defaults')).settings;

/** 學生：用升級得到的能力點數、把精元值灌進能力（回傳 { growth, levels }） */
export const allocPoint = (stat, n = 1) => api('POST', 'me/alloc', { stat, n });
export const infuse = (stat, amount) => api('POST', 'me/infuse', { stat, amount });

/** 學生首頁：{ levels:{atkLv,defLv,hpLv}, growth, record:{answered, ok, wrong, battles, wins} } */
export async function studentHome() {
  const r = await me();
  settingsCache = r.settings;
  const s = r.stats || {};
  return { me: r.me, levels: r.levels, growth: r.growth || null, record: { answered: s.answered || 0, ok: s.correct || 0, wrong: (s.answered || 0) - (s.correct || 0), battles: s.battles || 0, wins: s.wins || 0 } };
}

// ── 教室 ──
const RECENT = 'xueba_recent_rooms';
function rememberRoom(r, schoolId) {
  try {
    const list = JSON.parse(local.getItem(RECENT) || '[]').filter(x => x.code !== r.code);
    list.unshift({ code: r.code, name: r.name, bankName: r.bankName || r.bank?.name || '', ownerName: r.ownerName || '', schoolId });
    local.setItem(RECENT, JSON.stringify(list.slice(0, 12)));
  } catch { }
}
/** 學生搜尋教室；沒有輸入時列出「最近進過的教室」 */
export async function searchRooms(q, schoolId) {
  q = String(q || '').trim();
  if (!q) { try { return JSON.parse(local.getItem(RECENT) || '[]').filter(r => r.schoolId === schoolId).map(r => ({ ...r, id: r.code, recent: true })); } catch { return []; } }
  if (/^\d{6}$/.test(q)) { const r = await getRoom(q, schoolId).catch(() => null); return r ? [r] : []; }
  return (await api('GET', 'rooms?q=' + enc(q))).rooms;
}
/** 用 6 位數編號取得教室，含題庫摘要 bank:{name,count,stars} 與 banks[] */
export async function getRoom(code, schoolId) {
  try {
    const r = (await api('GET', 'rooms/' + enc(code))).room;
    rememberRoom(r, schoolId);
    return r;
  } catch (e) { if (e.status === 404 || e.status === 400) return null; throw e; }
}
export const enterRoom = room => api('POST', `rooms/${room.code}/enter`, { roomName: room.name }).catch(() => { });
export async function staffRooms(user) { return (await api('GET', 'rooms' + (user.role === 'admin' ? '?all=1' : ''))).rooms; }
export async function createRoom({ name, bankIds, formula = null, turnSeconds = null }) { return (await api('POST', 'rooms', { name, bankIds, formula, turnSeconds })).room; }
/** 編輯教室：{ name, bankIds, formula, turnSeconds }（turnSeconds = null 表示用學校的設定） */
export async function updateRoom(code, patch) { return (await api('PUT', 'rooms/' + enc(code), patch)).room; }
/** 大廳：這間學校所有的教室 */
export async function schoolRooms() { return (await api('GET', 'rooms?list=1')).rooms; }
/** 登入頁的學校清單（不用登入）：[{ code, name }] */
export async function publicSchools() { return (await api('GET', 'public/schools')).schools; }
/** 老師改教室的數值科目；formula = null 表示改回學校設定 */
export const setRoomFormula = (code, formula) => api('PUT', `rooms/${enc(code)}/formula`, { formula });
export const deleteRoom = room => api('DELETE', 'rooms/' + room.code);

// ── 題庫 ──
export async function listBanks() { return (await api('GET', 'banks')).banks; }
export async function getBank(id) { return (await api('GET', 'banks/' + enc(id))).bank; }
export async function addBank({ name, subject, questions }) { return (await api('POST', 'banks', { name, subject, questions })).bank; }
export const deleteBank = id => api('DELETE', 'banks/' + enc(id));
export const deleteQuestion = (bankId, qid) => api('DELETE', `banks/${enc(bankId)}/questions/${enc(qid)}`);
/** 換某一題的圖：{ img, optImg }（圖的編號；空字串代表拿掉） */
export async function setQuestionImages(bankId, qid, figs) { return (await api('PUT', `banks/${enc(bankId)}/questions/${enc(qid)}`, figs)).question; }

// ── 題目的圖 ──
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const bytesOf = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
/**
 * 上傳圖：list = [{ b64 }]，回傳一樣順序的圖編號（SHA-256）。
 * 伺服器已經有的圖不再上傳；一次送約 1MB，太多就分好幾次。onProgress(已完成, 全部)
 */
export async function uploadImages(list, onProgress = () => { }) {
  const hashes = await Promise.all(list.map(async x => hex(await crypto.subtle.digest('SHA-256', bytesOf(x.b64)))));
  const uniq = [...new Map(hashes.map((h, i) => [h, list[i]])).entries()];
  const missing = new Set();
  for (let i = 0; i < uniq.length; i += 1000) (await api('POST', 'images/missing', { hashes: uniq.slice(i, i + 1000).map(x => x[0]) })).missing.forEach(h => missing.add(h));
  const todo = uniq.filter(([h]) => missing.has(h));
  let batch = [], size = 0, done = 0;
  const send = async () => {
    if (!batch.length) return;
    const r = await api('POST', 'images', { images: batch.map(([, x]) => ({ b64: x.b64 })) });
    if (r.hashes.some((h, k) => h !== batch[k][0])) throw new Error('圖上傳後檢查不一致，請再試一次');
    done += batch.length; onProgress(done, todo.length);
    batch = []; size = 0;
  };
  for (const it of todo) {
    if (size + it[1].b64.length > 900_000) await send();   // 一次約 1MB，伺服器處理時間不會超過免費方案的限制
    batch.push(it); size += it[1].b64.length;
  }
  await send();
  return hashes;
}

// ── 現成練習題庫（各校分享）──
export async function listLibrary() { return (await api('GET', 'library')).library; }
export async function getLibrary(id) { return (await api('GET', 'library/' + enc(id))).bank; }
export const shareBank = ({ bankId, name, note }) => api('POST', 'library', { bankId, name, note });
export const unshareLibrary = id => api('DELETE', 'library/' + enc(id));
export async function copyLibrary(id, name) { return (await api('POST', `library/${enc(id)}/copy`, { name })).bank; }

// ── 成績（註冊組）──
export async function classes() { return (await settings(true)).classes || []; }
export async function listStudents({ className = '', no = '' } = {}) {
  if (!className && !no) return [];
  return (await api('GET', 'grades?' + (no ? 'no=' + enc(no) : 'className=' + enc(className)))).students;
}
/** 匯入成績（每批 400 人）：同時建立學生帳號，回傳新帳號的初始密碼 */
export async function importGrades(records, onProgress = () => { }) {
  let saved = 0; const errors = [], created = [];
  for (let i = 0; i < records.length; i += 400) {
    const r = await api('POST', 'grades', { records: records.slice(i, i + 400) });
    saved += r.saved; errors.push(...r.errors); created.push(...r.created);
    onProgress(Math.min(records.length, i + 400), records.length);
  }
  settingsCache = null;
  return { saved, errors, created };
}

// ── 帳號管理（超級管理員：註冊組；註冊組：老師、學生）──
export async function listAccounts(params) { return (await api('GET', 'accounts?' + new URLSearchParams(params))).accounts; }
export async function addTeacher(o) { return (await api('POST', 'accounts', o)).account; }
export const updateAccount = (id, patch) => api('PUT', 'accounts/' + enc(id), patch);
export const resetAccount = id => api('POST', `accounts/${enc(id)}/reset`);
export const deleteAccount = id => api('DELETE', 'accounts/' + enc(id));

/** 在瀏覽器把密碼做 PBKDF2 加鹽雜湊（和伺服器一樣的算法），明文不會送出這台電腦 */
const PBKDF2_ITER = 50000;
async function hashInBrowser(password) {
  if (!globalThis.crypto?.subtle) throw new Error('這個瀏覽器不能加密密碼，請用新版的 Chrome、Edge 或 Safari，並確認網址是 https 開頭');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  return { s: hex(salt), h: hex(bits), i: PBKDF2_ITER };
}
/** 匯入學生初始密碼（每批 200 人）：records = [{ studentNo, password }]；overwrite = 已改過密碼的學生也換掉 */
export async function importInitPasswords(records, overwrite, onProgress = () => { }) {
  let saved = 0; const errors = [], skipped = [];
  for (let i = 0; i < records.length; i += 200) {
    const part = records.slice(i, i + 200), out = [];
    for (let j = 0; j < part.length; j += 8) {   // 一次加密 8 筆
      out.push(...await Promise.all(part.slice(j, j + 8).map(async x => ({ studentNo: x.studentNo, pass: await hashInBrowser(x.password) }))));
      onProgress(i + Math.min(part.length, j + 8), records.length, '加密中');
    }
    const r = await api('POST', 'accounts/initpass', { records: out, overwrite: !!overwrite });
    saved += r.saved; errors.push(...r.errors); skipped.push(...r.skipped);
    onProgress(Math.min(records.length, i + 200), records.length, '上傳中');
  }
  return { saved, errors, skipped };
}
/**
 * 註冊組匯入老師帳號（每批 200 人）：records = [{ username, name, email, password }]（password 可以空白 = 用系統產生的初始密碼）
 * 密碼一樣在瀏覽器先加密才上傳。overwrite = 已經改過密碼的老師也換成匯入的密碼
 */
export async function importTeachers(records, overwrite, onProgress = () => { }) {
  const out = { created: [], updated: 0, passSet: 0, skipped: [], errors: [] };
  for (let i = 0; i < records.length; i += 200) {
    const part = records.slice(i, i + 200), recs = [];
    for (let j = 0; j < part.length; j += 8) {
      recs.push(...await Promise.all(part.slice(j, j + 8).map(async x => ({ username: x.username, name: x.name, email: x.email, ...(x.password ? { pass: await hashInBrowser(x.password) } : {}) }))));
      onProgress(i + Math.min(part.length, j + 8), records.length, '加密中');
    }
    const r = await api('POST', 'accounts/teachers', { records: recs, overwrite: !!overwrite });
    out.created.push(...r.created); out.updated += r.updated; out.passSet += r.passSet; out.skipped.push(...r.skipped); out.errors.push(...r.errors);
    onProgress(Math.min(records.length, i + 200), records.length, '上傳中');
  }
  return out;
}
export async function initialCodes(params) { return (await api('GET', 'accounts/codes?' + new URLSearchParams(params))).list; }

// ── 學校（超級管理員）──
export async function listSchools() { return (await api('GET', 'schools')).schools; }
export const addSchool = o => api('POST', 'schools', o);
export const updateSchool = (code, patch) => api('PUT', 'schools/' + enc(code), patch);
export async function addRegistrar(code, o) { return (await api('POST', `schools/${enc(code)}/registrars`, o)).account; }

// ── 用量提醒與清理（超級管理員）──
export const opsUsage = () => api('GET', 'ops/usage');
export const saveOps = o => api('PUT', 'ops/settings', o);
export const runCleanup = () => api('POST', 'ops/cleanup');

// ── 對戰電腦（在伺服器上開房）──
export async function startAiBattle(room) { return (await api('POST', 'battle/ai', { roomCode: room.code })).battleId; }

// ── 學習分析 ──
/**
 * 回傳統一格式：
 *   students: 成績列表（含暱稱）
 *   answers:  [{ ts, studentNo, name, className, roomId, roomName, subject, star, cardType, questionText, chosen, correctIndex, correct, timeout, timeMs }]
 *   battles:  [{ ts, studentNo, roomId, roomName, result, opponent, answered, correctCount }]
 *   logins:   { 學號: { count, last } }
 *   reads:    這次查詢用掉的資料庫讀取列數
 */
export async function analytics({ className = '', roomId = '', days = 30 }) {
  const qs = new URLSearchParams({ days: String(days) });
  if (className) qs.set('className', className);
  if (roomId) qs.set('roomCode', roomId);
  const r = await api('GET', 'analytics?' + qs);
  const answers = [], battles = [];
  for (const b of r.battles) {
    const humans = b.players.filter(p => !p.ai);
    for (const p of humans) {
      if (className && p.className !== className) continue;
      const opp = b.players.find(x => x !== p);
      battles.push({ ts: b.endedAt, studentNo: p.studentNo, roomId: b.roomCode, roomName: b.roomName, result: p.result === 'none' ? 'quit' : p.result, opponent: opp?.name || '', answered: p.answered, correctCount: p.correct, mode: b.mode });
    }
    for (const a of b.answers) {
      const p = humans.find(x => x.studentNo === a.studentNo);
      if (!p || (className && p.className !== className)) continue;
      answers.push({ ...a, name: p.name, className: p.className, roomId: b.roomCode, roomName: b.roomName });
    }
  }
  const logins = {};
  for (const [no, s] of Object.entries(r.stats || {})) logins[no] = { count: s.loginCount || 0, last: s.lastLoginAt || 0 };
  let students = r.students;
  const roomOnly = !className && !!roomId;
  if (roomOnly) {   // 只選教室：從對戰紀錄裡整理出學生
    const m = new Map();
    r.battles.forEach(b => b.players.forEach(p => { if (!p.ai && !m.has(p.studentNo)) m.set(p.studentNo, { studentNo: p.studentNo, name: p.name, className: p.className }); }));
    students = [...m.values()];
  }
  // 只選教室時沒有讀學生的累計統計（省讀取），登入次數顯示「—」
  return { students, answers, battles, logins: roomOnly ? null : logins, reads: r._usage?.reads || 0 };
}

/** 某位學生的完整紀錄（時間由新到舊）：[{ ts, type, ...}] type = login / enter_room / battle_end / answer */
export async function studentTimeline(no) {
  const r = await api('GET', `students/${enc(no)}/logs`);
  const out = r.logs.map(l => ({ ...l }));
  for (const b of r.battles) {
    const p = b.players.find(x => x.studentNo === no), opp = b.players.find(x => x !== p);
    out.push({ ts: b.endedAt, type: 'battle_end', result: p?.result === 'none' ? 'quit' : p?.result, roomName: b.roomName, opponent: opp?.name || '', answered: p?.answered, correctCount: p?.correct });
    b.answers.filter(a => a.studentNo === no).forEach(a => out.push({ ...a, type: 'answer', roomName: b.roomName }));
  }
  return out.sort((x, y) => (y.ts || 0) - (x.ts || 0));
}

// ── 資料備份（註冊組）──
export const exportCloud = withBattles => api('GET', 'admin/export' + (withBattles ? '?battles=1' : ''));
