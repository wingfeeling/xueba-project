// ─────────────────────────────────────────────────────────────
// 由登入帳號判斷身分：註冊組／老師／學生
//   註冊組、老師：staff/{學校信箱}（註冊組在網站「老師帳號」頁新增）
//                 第一位註冊組用 Cloudflare 的 ADMIN_EMAILS 設定，第一次登入時自動建立
//   學生：依序找 users/{uid} → studentEmails/{信箱}（成績檔的「信箱」欄）→ 信箱格式（設定頁的「學生信箱格式」）
// 結果在伺服器記憶體快取 5 分鐘，省 Firestore 讀取。
// ─────────────────────────────────────────────────────────────
const cache = new Map();
const TTL = 5 * 60_000;

export function forgetIdentities() { cache.clear(); }

export async function whoami(who, env, store) {
  const hit = cache.get(who.uid);
  if (hit && hit.exp > Date.now()) return hit.v;
  const v = await resolve(who, env, store);
  if (v) cache.set(who.uid, { v, exp: Date.now() + TTL });
  if (cache.size > 5000) cache.clear();
  return v;
}

async function resolve(who, env, store) {
  const email = String(who.email || '').toLowerCase();
  const verified = who.emailVerified;
  if (email && verified) {
    let staff = await store.get(`staff/${email}`);
    const admins = String(env.ADMIN_EMAILS || '').toLowerCase().split(/[,\s]+/).filter(Boolean);
    if (!staff && admins.includes(email)) {
      staff = { role: 'admin', name: email.split('@')[0], email, createdAt: Date.now() };
      await store.set(`staff/${email}`, staff);
    }
    if (staff && (staff.role === 'admin' || staff.role === 'teacher')) {
      return { uid: who.uid, email, role: staff.role, name: staff.name || email };
    }
  }
  // 學生
  const u = await store.get(`users/${who.uid}`);
  let no = u?.role === 'student' && u.studentNo ? String(u.studentNo) : null, linked = !!no;
  if (!no && email && verified) {
    const m = await store.get(`studentEmails/${email}`);
    if (m?.studentNo) no = String(m.studentNo);
  }
  if (!no && email && verified) {
    const settings = await store.get('settings/game');
    const pat = settings?.studentEmailPattern || env.STUDENT_EMAIL_PATTERN;
    if (pat) {
      try { const m = new RegExp(pat, 'i').exec(email); if (m && m[1]) no = m[1]; } catch { }
    }
  }
  if (!no) return null;
  const g = await store.get(`grades/${no}`);
  if (!g) return null;
  if (!linked) await store.set(`users/${who.uid}`, { role: 'student', studentNo: no, email, linkedAt: Date.now() });
  return { uid: who.uid, email, role: 'student', studentNo: no, name: g.name || '', className: g.className || '' };
}
