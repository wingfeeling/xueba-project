// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 資料存取（頁面只呼叫這裡）
//   試玩模式：資料存在這台電腦的瀏覽器（data.js）
//   正式模式：經過伺服器的資料 API 存在雲端資料庫（每台裝置共用）
// 兩種模式的函式名稱與回傳格式相同，頁面不用分兩套。
// ─────────────────────────────────────────────────────────────
import * as D from './data.js';
import { CLOUD } from './config.js';
import { api } from './net.js';
import { local } from './store.js';

export { CLOUD };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

// ── 設定 ──
let settingsCache = null;
export async function settings(force = false) {
  if (!CLOUD) return D.getDB().settings;
  if (!settingsCache || force) settingsCache = (await api('GET', 'me')).settings;
  return settingsCache;
}
export function settingsNow() { return CLOUD ? (settingsCache || D.DEFAULT_SETTINGS) : D.getDB().settings; }
export async function saveSettings(s) {
  if (!CLOUD) { D.getDB().settings = { ...D.getDB().settings, ...s }; D.save(); return D.getDB().settings; }
  settingsCache = (await api('PUT', 'settings', s)).settings;
  return settingsCache;
}
export const statsOf = stu => D.statsOf(stu, settingsNow());

// ── 學生自己 ──
/** 學生首頁資料：{ grade, record:{answered, ok, wrong, battles, wins} } */
export async function studentHome(user) {
  if (!CLOUD) {
    const grade = D.findStudent(user.studentNo);
    const logs = D.getDB().logs.filter(l => l.userId === user.id);
    const ans = logs.filter(l => l.type === 'answer'), ok = ans.filter(l => l.correct).length;
    const bt = logs.filter(l => l.type === 'battle_end');
    return { grade, record: { answered: ans.length, ok, wrong: ans.length - ok, battles: bt.length, wins: bt.filter(b => b.result === 'win').length } };
  }
  const r = await api('GET', 'me');
  settingsCache = r.settings;
  const s = r.stats || {};
  return { grade: r.grade, record: { answered: s.answered || 0, ok: s.correct || 0, wrong: (s.answered || 0) - (s.correct || 0), battles: s.battles || 0, wins: s.wins || 0 } };
}

// ── 教室 ──
const RECENT = 'xueba_recent_rooms';
function rememberRoom(r) {
  try {
    const list = JSON.parse(local.getItem(RECENT) || '[]').filter(x => x.code !== r.code);
    list.unshift({ code: r.code, name: r.name, bankName: r.bankName || r.bank?.name || '', ownerName: r.ownerName || '' });
    local.setItem(RECENT, JSON.stringify(list.slice(0, 12)));
  } catch { }
}
/** 學生搜尋教室；正式模式沒有輸入時列出「最近進過的教室」 */
export async function searchRooms(q) {
  q = String(q || '').trim();
  if (!CLOUD) {
    const d = D.getDB();
    return D.searchRooms(q).map(r => { const b = d.banks.find(x => x.id === r.bankId); return { ...r, bankName: b?.name || '', count: b ? b.questions.length : 0 }; });
  }
  if (!q) { try { return JSON.parse(local.getItem(RECENT) || '[]').map(r => ({ ...r, id: r.code, recent: true })); } catch { return []; } }
  if (/^\d{6}$/.test(q)) { const r = await getRoom(q).catch(() => null); return r ? [r] : []; }
  return (await api('GET', 'rooms?q=' + encodeURIComponent(q))).rooms;
}
/** 用 id（試玩）或 6 位數編號取得教室，含題庫摘要 bank:{name,count,stars} */
export async function getRoom(idOrCode) {
  if (!CLOUD) {
    const d = D.getDB();
    const room = d.rooms.find(r => r.id === idOrCode || r.code === idOrCode);
    if (!room) return null;
    const b = d.banks.find(x => x.id === room.bankId);
    return { ...room, bank: b ? { id: b.id, name: b.name, count: b.questions.length, stars: D.bankStarCount(b) } : null };
  }
  try {
    const r = (await api('GET', 'rooms/' + encodeURIComponent(idOrCode))).room;
    rememberRoom(r);
    return r;
  } catch (e) { if (e.status === 404 || e.status === 400) return null; throw e; }
}
export async function enterRoom(room, user) {
  if (!CLOUD) return D.addLog('enter_room', user, { roomId: room.id, roomName: room.name });
  api('POST', `rooms/${room.code}/enter`, { roomName: room.name }).catch(() => { });
}
/** 老師／註冊組的教室列表（試玩：全部；正式：老師看自己的，註冊組看全部） */
export async function staffRooms(user) {
  if (!CLOUD) {
    const d = D.getDB();
    return d.rooms.slice().reverse().map(r => ({ ...r, bankName: d.banks.find(x => x.id === r.bankId)?.name || '' }));
  }
  return (await api('GET', 'rooms' + (user.role === 'admin' ? '?all=1' : ''))).rooms;
}
export async function createRoom({ name, bankId }, user) {
  if (!CLOUD) {
    const r = D.createRoom({ name, bankId, ownerId: user.id, ownerName: user.name });
    D.addLog('create_room', user, { roomId: r.id, roomName: r.name });
    return r;
  }
  return (await api('POST', 'rooms', { name, bankId })).room;
}
export async function deleteRoom(room) {
  if (!CLOUD) { const d = D.getDB(); d.rooms = d.rooms.filter(r => r.id !== room.id); D.save(); return; }
  await api('DELETE', 'rooms/' + room.code);
}

// ── 題庫 ──
export async function listBanks() {
  if (!CLOUD) return D.getDB().banks.map(b => ({ id: b.id, name: b.name, subject: b.subject, ownerId: b.ownerId, ownerName: b.ownerName, count: b.questions.length, stars: D.bankStarCount(b) }));
  return (await api('GET', 'banks')).banks;
}
export async function getBank(id) {
  if (!CLOUD) return D.getDB().banks.find(b => b.id === id) || null;
  return (await api('GET', 'banks/' + encodeURIComponent(id))).bank;
}
/** 試玩模式對戰用：完整題庫（含答案）。正式模式不會用到（答案只在伺服器） */
export function bankForLocalBattle(id) { return D.getDB().banks.find(b => b.id === id); }
export async function addBank({ name, subject, questions }, user) {
  if (!CLOUD) { const b = D.addBank({ name, subject, questions, ownerId: user.id, ownerName: user.name }); D.addLog('import_bank', user, { count: questions.length }); return b; }
  return (await api('POST', 'banks', { name, subject, questions })).bank;
}
export async function deleteBank(id) {
  if (!CLOUD) { const d = D.getDB(); d.banks = d.banks.filter(b => b.id !== id); D.save(); return; }
  await api('DELETE', 'banks/' + encodeURIComponent(id));
}
export async function deleteQuestion(bankId, qid) {
  if (!CLOUD) { const b = D.getDB().banks.find(x => x.id === bankId); b.questions = b.questions.filter(q => q.id !== qid); D.save(); return; }
  await api('DELETE', `banks/${encodeURIComponent(bankId)}/questions/${encodeURIComponent(qid)}`);
}

// ── 成績（註冊組）──
export async function classes() {
  if (!CLOUD) return [...new Set(D.getDB().students.map(s => s.className))].filter(Boolean);
  return (await settings(true)).classes || [];
}
/** 學生列表：試玩模式回傳全部；正式模式要指定班級或學號 */
export async function listStudents({ className = '', no = '' } = {}) {
  if (!CLOUD) return D.getDB().students.filter(s => (!className || s.className === className) && (!no || s.studentNo === no));
  if (!className && !no) return [];
  return (await api('GET', 'grades?' + (no ? 'no=' + encodeURIComponent(no) : 'className=' + encodeURIComponent(className)))).students;
}
/** 匯入成績：records 來自 D.parseGrades；正式模式分批上傳（每批 400 人） */
export async function importGrades(records, user, onProgress = () => { }) {
  if (!CLOUD) {
    const d = D.getDB(); let added = 0, updated = 0;
    for (const rec of records) {
      const i = d.students.findIndex(s => s.studentNo === rec.studentNo);
      if (i >= 0) { d.students[i] = { ...d.students[i], ...rec }; updated++; } else { d.students.push(rec); added++; }
    }
    D.save(); D.addLog('import_grades', user, { added, updated });
    return { saved: added + updated, errors: [] };
  }
  let saved = 0; const errors = [];
  for (let i = 0; i < records.length; i += 400) {
    const r = await api('POST', 'grades', { records: records.slice(i, i + 400) });
    saved += r.saved; errors.push(...r.errors);
    onProgress(Math.min(records.length, i + 400), records.length);
  }
  settingsCache = null;
  return { saved, errors };
}

// ── 老師帳號（註冊組）──
export async function listStaff() {
  if (!CLOUD) return D.getDB().users.map(u => ({ id: u.id, name: u.name, role: u.role, email: '' }));
  return (await api('GET', 'staff')).staff.map(x => ({ ...x, id: x.email }));
}
export async function addStaff({ email, name, role }) {
  if (!CLOUD) { D.getDB().users.push({ id: D.uid('u'), role, name }); D.save(); return; }
  await api('POST', 'staff', { email, name, role });
}
export async function removeStaff(id) {
  if (!CLOUD) { const d = D.getDB(); d.users = d.users.filter(x => x.id !== id); D.save(); return; }
  await api('DELETE', 'staff/' + encodeURIComponent(id));
}

// ── 對戰電腦（正式模式在伺服器上開房）──
export async function startAiBattle(room) { return (await api('POST', 'battle/ai', { roomCode: room.code })).battleId; }

// ── 學習分析 ──
/**
 * 回傳統一格式：
 *   students: 成績列表
 *   answers:  [{ ts, studentNo, name, className, roomId, roomName, subject, star, cardType, questionText, chosen, correctIndex, correct, timeout, timeMs }]
 *   battles:  [{ ts, studentNo, roomId, roomName, result, opponent, answered, correctCount }]
 *   logins:   { 學號: { count, last } }
 *   reads:    正式模式這次查詢用掉的資料庫讀取次數
 */
export async function analytics({ className = '', roomId = '', days = 30 }) {
  if (!CLOUD) {
    const d = D.getDB();
    const since = Date.now() - days * 86400_000;
    const logs = d.logs.filter(l => l.studentNo && l.role === 'student' && l.ts >= since);
    const students = d.students.filter(s => !className || s.className === className);
    const inRoom = l => (!roomId || l.roomId === roomId) && (!className || l.className === className);
    const logins = {};
    logs.filter(l => l.type === 'login').forEach(l => { const x = logins[l.studentNo] ||= { count: 0, last: 0 }; x.count++; x.last = Math.max(x.last, l.ts); });
    return {
      students,
      answers: logs.filter(l => l.type === 'answer' && inRoom(l)),
      battles: logs.filter(l => l.type === 'battle_end' && inRoom(l)).map(l => ({ ...l })),
      logins, reads: 0,
    };
  }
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
  if (!className) {   // 只選教室：從對戰紀錄裡整理出學生
    const m = new Map(); battles.forEach(b => { const a = answers.find(x => x.studentNo === b.studentNo); if (!m.has(b.studentNo)) m.set(b.studentNo, { studentNo: b.studentNo, name: a?.name || '', className: a?.className || '' }); });
    r.battles.forEach(b => b.players.forEach(p => { if (!p.ai && m.has(p.studentNo)) Object.assign(m.get(p.studentNo), { name: p.name, className: p.className }); }));
    students = [...m.values()];
  }
  // 只選教室時沒有讀學生的累計統計（省讀取），登入次數顯示「—」
  return { students, answers, battles, logins: className ? logins : null, reads: r._usage?.reads || 0 };
}

/** 某位學生的完整紀錄（時間由新到舊）：[{ ts, type, ...}] type = login / enter_room / battle_end / answer / logout */
export async function studentTimeline(no) {
  if (!CLOUD) return D.getDB().logs.filter(l => l.studentNo === no && l.role === 'student').slice().reverse();
  const r = await api('GET', `students/${encodeURIComponent(no)}/logs`);
  const out = r.logs.map(l => ({ ...l }));
  for (const b of r.battles) {
    const p = b.players.find(x => x.studentNo === no), opp = b.players.find(x => x !== p);
    out.push({ ts: b.endedAt, type: 'battle_end', result: p?.result === 'none' ? 'quit' : p?.result, roomName: b.roomName, opponent: opp?.name || '', answered: p?.answered, correctCount: p?.correct });
    b.answers.filter(a => a.studentNo === no).forEach(a => out.push({ ...a, type: 'answer', roomName: b.roomName }));
  }
  return out.sort((x, y) => (y.ts || 0) - (x.ts || 0));
}

// ── 資料備份（註冊組）──
export async function exportCloud(withBattles) { return api('GET', 'admin/export' + (withBattles ? '?battles=1' : '')); }
export async function importDemoBackup(obj) { return (await api('POST', 'admin/import', { backup: obj })).report; }
export { pct };
