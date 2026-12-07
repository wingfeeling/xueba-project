// ─────────────────────────────────────────────────────────────
// 密碼、登入憑證、初始密碼
//   • 自己設定的密碼：PBKDF2-SHA256 加鹽雜湊，資料庫裡沒有明文
//   • 登入憑證（session）：隨機 256 位元，資料庫只存它的 SHA-256
//   • 初始密碼：由 Cloudflare 機密 SETUP_CODE 和帳號 ID 算出來（HMAC），不存在資料庫；
//     註冊組可以隨時重新下載，學生第一次登入後必須改成自己的密碼
//   • 註冊組匯入的初始密碼：在註冊組的瀏覽器先做 PBKDF2 雜湊，伺服器只存雜湊（initPass），
//     一樣只能用來第一次登入，登入後必須改成自己的密碼
// ─────────────────────────────────────────────────────────────
const enc = new TextEncoder();
export const PBKDF2_ITER = 50000;
const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';   // 去掉容易看錯的 0 o 1 l i

const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
export const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function randomToken(n = 32) { return b64url(crypto.getRandomValues(new Uint8Array(n))); }
export async function sha256hex(s) { return toHex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }

/** 長度相同時逐字比對，不因為比對到哪裡而改變時間 */
export function safeEqual(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

async function pbkdf2(password, saltBytes, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter }, key, 256));
}
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { s: toHex(salt), h: await pbkdf2(password, salt, PBKDF2_ITER), i: PBKDF2_ITER };
}
/** 檢查瀏覽器送來的密碼雜湊格式（{ s: 鹽 32 個 16 進位字, h: 雜湊 64 個字, i: 次數 }） */
export function cleanPassRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const s = String(rec.s || ''), h = String(rec.h || ''), i = Number(rec.i);
  // Cloudflare Workers 的 PBKDF2 最多 10 萬次
  if (!/^[0-9a-f]{32}$/.test(s) || !/^[0-9a-f]{64}$/.test(h) || !Number.isInteger(i) || i < 10000 || i > 100000) return null;
  return { s, h, i };
}
export async function checkPassword(password, rec) {
  if (!rec?.s || !rec?.h) return false;
  return safeEqual(await pbkdf2(password, fromHex(rec.s), rec.i || PBKDF2_ITER), rec.h);
}

/**
 * 初始密碼產生器（8 碼小寫英數）：const code = await codeMaker(env); await code(帳號ID, resetN)
 * resetN 每重設一次加 1，舊的初始密碼就失效
 */
export async function codeMaker(env) {
  const secret = String(env.SETUP_CODE || '');
  if (!secret) throw new Error('伺服器還沒設定 SETUP_CODE，無法產生初始密碼');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return async (accountId, resetN = 0) => {
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`init|${accountId}|${resetN || 0}`)));
    let out = '';
    for (let i = 0; i < 8; i++) out += CODE_ALPHABET[sig[i] % CODE_ALPHABET.length];
    return out;
  };
}

export function passwordProblem(pw, username = '') {
  pw = String(pw || '');
  if (pw.length < 6) return '密碼至少 6 個字';
  if (pw.length > 64) return '密碼最多 64 個字';
  if (username && pw.toLowerCase() === String(username).toLowerCase()) return '密碼不能和帳號一樣';
  return '';
}
