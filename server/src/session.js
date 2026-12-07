// ─────────────────────────────────────────────────────────────
// 登入狀態（session）
//   登入成功 → 發一組隨機憑證給瀏覽器；資料庫只存憑證的 SHA-256（sessions/{雜湊}）
//   之後每個請求帶「Authorization: Bearer 憑證」，伺服器查出是哪個帳號
//   帳號被停用、重設密碼或改密碼時 sessVer 加 1，舊的登入全部失效
// 查詢結果在伺服器記憶體快取 60 秒，省資料庫讀取。
// ─────────────────────────────────────────────────────────────
import { randomToken, sha256hex } from './crypto.js';

const cache = new Map();
const TTL = 60_000;
const DAY = 86400_000;

export function forgetSessions() { cache.clear(); }

/** 學生顯示的名字：有暱稱用暱稱，沒有就把姓名第二個字改成 ○ */
export function maskName(name) {
  const a = [...String(name || '')];
  if (a.length < 2) return a.join('');
  a[1] = '○';
  return a.join('');
}
export function displayOf(acc) {
  if (acc.role !== 'student') return acc.name || acc.username;
  return acc.nickname || maskName(acc.name) || acc.username;
}

export async function createSession(store, acc, remember, via = 'password') {
  const token = randomToken(32);
  const exp = Date.now() + (remember ? 30 * DAY : DAY);
  await store.set(`sessions/${await sha256hex(token)}`, { accountId: acc.id, ver: acc.sessVer || 0, exp, via, createdAt: Date.now() });
  return token;
}

export async function dropSession(store, token) {
  const h = await sha256hex(token);
  cache.delete(h);
  await store.del(`sessions/${h}`);
}

/** 由憑證找出目前登入的人；找不到或已失效回傳 null */
export async function currentUser(store, token) {
  if (!token || token.length > 100) return null;
  const h = await sha256hex(token);
  const hit = cache.get(h);
  if (hit && hit.at > Date.now() - TTL) return hit.me;
  const sess = await store.get(`sessions/${h}`);
  if (!sess) return null;
  if (sess.exp < Date.now()) { await store.del(`sessions/${h}`).catch(() => { }); return null; }
  const acc = await store.get(`accounts/${sess.accountId}`);
  if (!acc || acc.disabled || (acc.sessVer || 0) !== sess.ver) return null;
  let school = null;
  if (acc.schoolId) {
    school = await store.get(`schools/${acc.schoolId}`);
    if (!school || school.disabled) return null;
  }
  const me = meOf({ id: sess.accountId, ...acc }, school, sess.via);
  cache.set(h, { me, at: Date.now() });
  if (cache.size > 5000) cache.clear();
  return me;
}

/** 送給網頁的「我是誰」 */
export function meOf(acc, school, via = 'password') {
  return {
    uid: acc.id, role: acc.role, username: acc.username,
    schoolId: acc.schoolId || '', schoolName: school?.name || '',
    name: acc.name || '', nickname: acc.nickname || '', display: displayOf(acc),
    studentNo: acc.studentNo || '', className: acc.className || '',
    email: acc.email || '', photo: acc.photo || '',
    hasPassword: !!acc.pass,
    // 用初始密碼登入的人，要先改成自己的密碼才能使用（用 Gmail 登入的不用）
    mustChange: !acc.pass && via === 'password',
  };
}
