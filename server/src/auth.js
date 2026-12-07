import { firebaseProjectId } from './fbconfig.js';
// ─────────────────────────────────────────────────────────────
// Gmail 登入：檢查 Firebase Authentication 發的 ID Token（RS256），取出信箱與頭像
// AUTH_MODE=dev 時只接受「dev:信箱」（本機模擬用），正式環境絕對不能開。
// ─────────────────────────────────────────────────────────────
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwkCache = null;   // { keys: Map(kid → CryptoKey), exp }

function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

async function googleKeys() {
  if (jwkCache && jwkCache.exp > Date.now()) return jwkCache.keys;
  const r = await fetch(JWK_URL);
  if (!r.ok) throw new Error('無法取得 Google 公鑰');
  const maxAge = Number((r.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1] || 3600);
  const { keys } = await r.json();
  const map = new Map();
  for (const k of keys) {
    map.set(k.kid, await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  jwkCache = { keys: map, exp: Date.now() + maxAge * 1000 };
  return map;
}

/** 回傳 { uid, email, emailVerified, picture, name } 或丟出錯誤 */
export async function verifyGoogleToken(token, env) {
  if (!token) throw new Error('缺少 Google 登入憑證');
  if (env.AUTH_MODE === 'dev') {
    // 本機模擬：dev:信箱
    const m = /^dev:([^@\s]+@[^@\s]+)$/.exec(token);
    if (!m) throw new Error('模擬模式的憑證格式是 dev:信箱');
    return { uid: 'dev-' + m[1], email: m[1].toLowerCase(), emailVerified: true, picture: '', name: '' };
  }
  const [h, p, s] = token.split('.');
  if (!s) throw new Error('憑證格式錯誤');
  const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(p)));
  if (header.alg !== 'RS256') throw new Error('憑證演算法錯誤');
  const key = (await googleKeys()).get(header.kid);
  if (!key) throw new Error('憑證金鑰不符');
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(s), new TextEncoder().encode(h + '.' + p));
  if (!ok) throw new Error('憑證簽章錯誤');
  const now = Math.floor(Date.now() / 1000);
  const pid = await firebaseProjectId(env);
  if (payload.aud !== pid || payload.iss !== `https://securetoken.google.com/${pid}`) throw new Error('憑證不屬於這個專案');
  if (!(payload.exp > now) || !(payload.iat <= now + 60) || !payload.sub) throw new Error('憑證已過期，請重新登入');
  const pic = String(payload.picture || '');
  return { uid: payload.sub, email: String(payload.email || '').toLowerCase(), emailVerified: payload.email_verified === true, picture: /^https:\/\//.test(pic) ? pic.slice(0, 500) : '', name: String(payload.name || '') };
}
