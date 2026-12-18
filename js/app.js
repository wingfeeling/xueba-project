// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 頁面與路由
// 資料一律透過 repo.js 經過伺服器存取；誰能看到什麼由伺服器決定。
// ─────────────────────────────────────────────────────────────
import * as D from './data.js';
import * as R from './repo.js';
import { GOOGLE } from './config.js';
import { cardHTML, avatarHTML, excerpt, figHTML } from './battle.js';
import { startOnlineBattle } from './online.js';
import { api, connect, token, googleIdToken, imgUrl } from './net.js';
import { local, sess } from './store.js';
import { ask } from './dialog.js';

const esc = D.esc;
const pct = R.pct;
const app = document.getElementById('app');
const topbar = document.getElementById('topbar');
let cleanup = null;
let pendingBattle = null;
let navSeq = 0;

const ROLE = { super: '超級管理員', admin: '註冊組', teacher: '老師', student: '學生' };

// 目前登入的人（每個分頁快取一份；重新整理時向伺服器確認）
const session = {
  get() { try { return JSON.parse(sess.getItem('xueba_me')); } catch { return null; } },
  set(u) { u ? sess.setItem('xueba_me', JSON.stringify(u)) : sess.removeItem('xueba_me'); },
};
function signedOut() { session.set(null); token.set(''); sess.removeItem('xueba_online_battle'); }

function toast(msg, type = '') {
  const el = document.createElement('div'); el.className = 'toast ' + type; el.textContent = msg;
  document.getElementById('toast-root').appendChild(el);
  setTimeout(() => el.classList.add('out'), 3200); setTimeout(() => el.remove(), 3700);
}

function modal(title, html, { wide = false } = {}) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-back"><div class="modal ${wide ? 'wide' : ''}"><div class="m-head"><h3>${title}</h3><button class="x" aria-label="關閉">✕</button></div><div class="m-body">${html}</div></div></div>`;
  const close = () => { root.innerHTML = ''; };
  root.querySelector('.x').onclick = close;
  root.querySelector('.modal-back').onclick = e => { if (e.target.classList.contains('modal-back')) close(); };
  return { el: root.querySelector('.m-body'), close };
}

/** 讀文字檔：先當 UTF-8 讀，讀不通（Excel 存的 Big5 CSV）再改用 Big5 */
const readFile = file => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => {
    try { res(new TextDecoder('utf-8', { fatal: true }).decode(r.result)); }
    catch { try { res(new TextDecoder('big5').decode(r.result)); } catch (e) { rej(e); } }
  };
  r.onerror = rej; r.readAsArrayBuffer(file);
});

const fmtTime = ts => { if (!ts) return '—'; const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const loadingHTML = (t = '載入中…') => `<div class="panel loading-box"><div class="spinner"></div><p>${t}</p></div>`;
const stamp = () => new Date().toISOString().slice(0, 10);

/** 執行非同步的頁面：失敗時顯示錯誤；換頁後舊的結果不會蓋掉新頁面 */
async function page(fn) {
  const my = ++navSeq;
  const alive = () => my === navSeq;
  try { await fn(alive); }
  catch (e) {
    if (!alive()) return;
    console.error(e);
    if (e.status === 401) { signedOut(); toast('登入已過期，請重新登入', 'bad'); return go('#/'); }
    app.innerHTML = `<section class="page"><div class="panel warnbox"><b>⚠ ${esc(e.message || '發生錯誤')}</b><p><button class="btn ghost sm" onclick="location.reload()">重新整理</button></p></div></section>`;
  }
}
/** 按鈕送出時鎖住，避免連按 */
async function busy(btn, fn) {
  if (btn?.disabled) return;
  const t = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  try { return await fn(); }
  catch (e) {
    if (e.code === 'popup-closed') return;
    if (e.status === 401) { signedOut(); toast('登入已過期，請重新登入', 'bad'); return go('#/'); }
    toast(e.message || '操作失敗', 'bad');
  }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = t; } }
}

// ── 路由 ──────────────────────────────────────────────────
function go(h) { if (location.hash === h) route(); else location.hash = h; }
window.addEventListener('hashchange', route);

/** 有登入憑證但這個分頁還沒有身分資料 → 問伺服器 */
async function refreshMe() {
  const r = await R.me();
  session.set(r.me);
  return r.me;
}

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  document.getElementById('modal-root').innerHTML = '';
  const [, name = '', arg = ''] = location.hash.split('/');
  if (name === 'setup') { renderTop(null); return viewSetup(arg === 'reset'); }
  let user = session.get();
  if (!user && token.get()) {
    renderTop(null);
    app.innerHTML = loadingHTML('登入中…');
    page(async alive => {
      try { await refreshMe(); } catch (e) { if (e.status === 401) { signedOut(); } else throw e; }
      if (alive()) route();
    });
    return;
  }
  renderTop(user, name);
  if (!user) return viewLogin();
  if (user.mustChange) return viewFirstPassword(user);
  document.body.dataset.view = name || 'home';
  const staff = user.role === 'teacher' || user.role === 'admin';
  switch (name) {
    case 'profile': return viewProfile();
    case 'room': return user.role === 'super' ? go('#/') : viewRoom(decodeURIComponent(arg));
    case 'battle': return user.role === 'student' ? viewBattle() : go('#/');
    case 'growth': return user.role === 'student' ? viewGrowth() : go('#/');
    case 'teacher': return staff ? viewTeacher(arg || 'rooms') : go('#/');
    case 'admin': return user.role === 'admin' ? viewAdmin(arg || 'grades') : go('#/');
    case 'analytics': return staff ? viewAnalyticsPage() : go('#/');
    case 'super': return user.role === 'super' ? viewSuper() : go('#/');
    case 'usage': return user.role === 'super' ? viewUsage() : go('#/');
    default:
      if (user.role === 'student') return viewStudentHome();
      if (user.role === 'teacher') return go('#/teacher/rooms');
      if (user.role === 'admin') return go('#/admin/grades');
      return go('#/super');
  }
}

function renderTop(user, name) {
  document.body.dataset.view = user ? (name || 'home') : 'login';
  if (!user || user.mustChange) { topbar.innerHTML = ''; return; }
  const links = {
    student: [['#/home', '🏠 大廳'], ['#/growth', '💪 我的能力']],
    teacher: [['#/teacher/rooms', '🏟 教室'], ['#/teacher/banks', '📚 題庫'], ['#/analytics', '📊 學習分析']],
    admin: [['#/admin/grades', '📥 成績匯入'], ['#/admin/accounts', '👥 帳號管理'], ['#/admin/settings', '⚙ 數值設定'], ['#/teacher/rooms', '🏟 教室'], ['#/teacher/banks', '📚 題庫'], ['#/analytics', '📊 學習分析'], ['#/admin/data', '💾 資料備份']],
    super: [['#/super', '🏫 學校管理'], ['#/usage', '📈 用量']],
  }[user.role] || [];
  // 目前所在的頁面（#/admin、#/teacher 沒寫分頁時，等於第一個分頁）
  const here = { '#/admin': '#/admin/grades', '#/teacher': '#/teacher/rooms' }[location.hash.replace(/\/$/, '')] || location.hash;
  topbar.innerHTML = `
    <a class="logo" href="#/home"><span>學霸</span><small>XUEBA</small></a>
    <nav>${links.map(([h, t]) => `<a href="${h}" class="${here.startsWith(h) ? 'on' : ''}">${t}</a>`).join('')}</nav>
    <div class="me">
      <a class="me-link ${location.hash.startsWith('#/profile') ? 'on' : ''}" href="#/profile" title="個人設定">${avatarHTML(user.display, 'xs', user.photo)}<b>${esc(user.display)}</b></a>
      <span class="role r-${user.role}">${user.schoolName ? esc(user.schoolName) + '・' : ''}${ROLE[user.role]}</span>
      <button class="btn ghost sm" id="logout">登出</button>
    </div>`;
  topbar.querySelector('#logout').onclick = async e => {
    await busy(e.target, () => R.logout());
    signedOut();
    go('#/');
  };
}

// ── 登入 ──────────────────────────────────────────────────
const HERO = '<div class="hero-logo"><h1>學霸</h1><p>XUEBA・用你的實力，打出你的成績</p></div>';
const LOGIN_CARDS = `
  <div class="login-cards" aria-hidden="true">
    ${cardHTML({ type: 'atk', star: 3, q: { text: '解方程式 2x + 6 = 20，x = ？' } })}
    ${cardHTML({ type: 'def', star: 4, q: { text: 'The book, ___ cover is red, is mine.' } })}
    ${cardHTML({ type: 'skl', star: 5, skill: 'heal', q: { text: '「蒹葭蒼蒼，白露為霜」出自？' } })}
  </div>`;

async function afterLogin(r, remember) {
  token.set(r.token, remember);
  session.set(r.me);
  go('#/home');
}

function viewLogin() {
  navSeq++;
  const lastSchool = local.getItem('xueba_school') || '';
  const qSchool = new URLSearchParams(location.search).get('school') || '';
  app.innerHTML = `
  <section class="login">${HERO}
    <div class="login-box panel">
      <form id="pwlogin" autocomplete="on">
        <div class="field"><label for="schoolq">學校</label>
          <div class="combo"><input id="schoolq" value="${esc(qSchool || lastSchool)}" placeholder="輸入校名關鍵字，例如 高工" autocomplete="off" autocapitalize="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list">
          <div class="combo-list" role="listbox" hidden></div></div></div>
        <label>帳號<input name="username" required placeholder="學生請輸入學號" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
        <label>密碼<input name="password" type="password" required autocomplete="current-password"></label>
        <label class="check"><input type="checkbox" name="remember" ${local.getItem('xueba_remember') === '0' ? '' : 'checked'}> 在這台裝置保持登入（公用電腦請不要勾）</label>
        <button class="btn primary big">登入</button>
      </form>
      ${GOOGLE ? `<div class="or"><span>或</span></div>
      <button class="btn google big" id="glogin"><span class="g">G</span> 用 Gmail 登入</button>
      <p class="note">Gmail 要先綁定帳號：第一次請用帳號密碼登入，到「個人設定」綁定；或請註冊組登記你的信箱。</p>` : ''}
      <p class="note center">忘記密碼請找學校註冊組重設。</p>
    </div>
    ${LOGIN_CARDS}
    <p class="setup-link" hidden><a href="#/setup">第一次架設：建立超級管理員 →</a></p>
  </section>`;
  // 還沒建立超級管理員時，顯示架設連結
  api('GET', 'setup').then(r => { if (r.needed) { const p = app.querySelector('.setup-link'); if (p) p.hidden = false; } }).catch(() => { });
  const f = app.querySelector('#pwlogin');
  const pickSchool = schoolCombo(f.querySelector('.combo'), qSchool || lastSchool);
  f.onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(f);
    const school = pickSchool();
    if (school === null) return toast('請從清單選擇你的學校（可以輸入校名的關鍵字）', 'bad');
    const remember = !!fd.get('remember');
    busy(f.querySelector('button'), async () => {
      const r = await api('POST', 'auth/login', { school, username: String(fd.get('username')).trim(), password: String(fd.get('password')), remember });
      local.setItem('xueba_school', school); local.setItem('xueba_remember', remember ? '1' : '0');
      await afterLogin(r, remember);
    });
  };
  const g = app.querySelector('#glogin');
  if (g) g.onclick = () => busy(g, async () => {
    const remember = !!f.querySelector('[name="remember"]').checked;
    const idToken = await googleIdToken();
    const r = await api('POST', 'auth/google', { idToken, remember });
    await afterLogin(r, remember);
  });
}

/**
 * 登入頁的學校選單：輸入校名關鍵字（或學校代碼）會跳出符合的學校，點一下選擇。
 * 回傳一個函式：取得選好的學校代碼（超級管理員留空 → ''；沒選到學校 → null）
 */
function schoolCombo(box, initCode) {
  const inp = box.querySelector('input'), list = box.querySelector('.combo-list');
  let schools = null, picked = '', shown = [], hi = -1;
  const label = x => `${x.name}（${x.code}）`;
  const norm = t => String(t || '').trim().toLowerCase();
  const matches = t => {
    t = norm(t);
    if (!schools) return [];
    if (!t) return schools;
    const words = t.split(/\s+/);
    return schools.filter(x => words.every(w => x.name.toLowerCase().includes(w) || x.code.includes(w)));
  };
  const close = () => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); hi = -1; };
  const draw = () => {
    if (!schools) return;
    const t = inp.value;
    shown = matches(picked && t === label(schools.find(x => x.code === picked) || {}) ? '' : t).slice(0, 60);
    list.innerHTML = shown.length ? shown.map((x, i) => `<div class="combo-item ${i === hi ? 'on' : ''} ${x.code === picked ? 'sel' : ''}" role="option" data-i="${i}"><b>${esc(x.name)}</b><small>${esc(x.code)}</small></div>`).join('')
      : `<div class="combo-empty">${norm(t) ? '找不到符合的學校' : '還沒有學校'}</div>`;
    list.hidden = false; inp.setAttribute('aria-expanded', 'true');
  };
  const choose = x => { picked = x.code; inp.value = label(x); close(); };
  R.publicSchools().then(arr => {
    schools = arr;
    const cur = schools.find(x => x.code === norm(initCode));
    if (cur) { picked = cur.code; inp.value = label(cur); }
    if (document.activeElement === inp) draw();
  }).catch(() => { schools = null; inp.placeholder = '學校代碼，例如 abc'; });
  inp.onfocus = () => { inp.select(); draw(); };
  inp.oninput = () => { picked = ''; hi = 0; draw(); };
  inp.onkeydown = e => {
    if (list.hidden || !shown.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; draw(); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter' && hi >= 0 && shown[hi]) { e.preventDefault(); choose(shown[hi]); }
    else if (e.key === 'Escape') close();
  };
  list.onmousedown = e => e.preventDefault();   // 點選單時輸入框不要先失去焦點
  list.onclick = e => { const i = e.target.closest('[data-i]')?.dataset.i; if (i !== undefined) choose(shown[+i]); };
  inp.onblur = () => setTimeout(close, 120);
  return () => {
    const t = norm(inp.value);
    if (!t) return '';   // 超級管理員：學校留空
    if (!schools) return t;   // 讀不到學校清單時，直接當成學校代碼
    if (picked) return picked;
    const exact = schools.find(x => x.code === t || x.name.toLowerCase() === t);
    if (exact) return exact.code;
    const m = matches(t);
    return m.length === 1 ? m[0].code : null;
  };
}

/** 第一次架設：用 Cloudflare 上設定的安裝碼（SETUP_CODE）建立超級管理員；也可以重設超級管理員密碼 */
function viewSetup(reset) {
  navSeq++;
  app.innerHTML = loadingHTML();
  page(async () => {
    const st = await api('GET', 'setup');
    if (!reset && !st.needed) { toast('已經建立過超級管理員，請直接登入', 'good'); return go('#/'); }
    app.innerHTML = `
    <section class="login">${HERO}
      <form class="login-box panel" id="setup">
        <h2>${reset ? '🔑 重設超級管理員密碼' : '🛠 第一次架設：建立超級管理員'}</h2>
        ${st.ready ? '' : '<p class="warnbox panel">⚠ 伺服器還沒有設定安裝碼。請到 Cloudflare › Workers & Pages › xueba › 設定 › 變數和機密，新增「秘密」<code>SETUP_CODE</code>，部署完成後再回來。</p>'}
        <label>安裝碼（Cloudflare 上設定的 SETUP_CODE）<input name="code" type="password" required autocomplete="off"></label>
        ${reset ? '' : `<label>超級管理員帳號<input name="username" required placeholder="例如 boss" autocapitalize="off" spellcheck="false"></label>
        <label>姓名<input name="name" placeholder="例如 王大明"></label>`}
        <label>${reset ? '新密碼' : '密碼'}（至少 6 個字）<input name="password" type="password" required autocomplete="new-password"></label>
        <label>再輸入一次<input name="password2" type="password" required autocomplete="new-password"></label>
        <button class="btn primary big">${reset ? '重設密碼' : '建立'}</button>
        <p class="note">超級管理員可以建立學校和各校註冊組的帳號。登入時「學校代碼」留空。</p>
        <p class="note center"><a href="#/">← 回登入頁</a>${reset ? '' : '　<a href="#/setup/reset">忘記超級管理員密碼</a>'}</p>
      </form>
    </section>`;
    const f = app.querySelector('#setup');
    f.onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(f);
      if (fd.get('password') !== fd.get('password2')) return toast('兩次輸入的密碼不一樣', 'bad');
      busy(f.querySelector('button'), async () => {
        if (reset) {
          const r = await api('POST', 'setup/reset', { code: fd.get('code'), password: fd.get('password') });
          toast(`已重設，請用帳號「${r.username}」登入（學校代碼留空）`, 'good');
        } else {
          await api('POST', 'setup', { code: fd.get('code'), username: String(fd.get('username')).trim(), name: fd.get('name'), password: fd.get('password') });
          toast('超級管理員已建立，請登入（學校代碼留空）', 'good');
        }
        local.setItem('xueba_school', '');
        go('#/');
      });
    };
  });
}

/** 用初始密碼登入後：先設定自己的密碼 */
function viewFirstPassword(user) {
  navSeq++;
  app.innerHTML = `
  <section class="login">${HERO}
    <div class="login-box panel">
      <h2>👋 ${esc(user.name || user.username)}，歡迎！</h2>
      <p class="note">這是第一次登入，請把初始密碼改成你自己的密碼。</p>
      ${passwordFormHTML(false)}
      ${GOOGLE ? `<div class="or"><span>或</span></div>
      <button class="btn google big" id="gbind"><span class="g">G</span> 綁定 Gmail，之後用 Gmail 登入</button>` : ''}
      <p class="note center"><a href="#/" id="out">登出</a></p>
    </div>
  </section>`;
  bindPasswordForm(app.querySelector('#pwform'), async () => { await refreshMe(); toast('密碼已設定', 'good'); go('#/home'); });
  const g = app.querySelector('#gbind');
  if (g) g.onclick = () => busy(g, async () => {
    await R.bindGoogle(await googleIdToken());
    toast('已綁定 Gmail，請用 Gmail 重新登入', 'good');
    await R.logout(); signedOut(); go('#/');
  });
  app.querySelector('#out').onclick = async e => { e.preventDefault(); await R.logout(); signedOut(); route(); };
}

function passwordFormHTML(needCurrent) {
  return `<form id="pwform">
    ${needCurrent ? '<label>目前的密碼<input name="current" type="password" required autocomplete="current-password"></label>' : ''}
    <label>新密碼（至少 6 個字）<input name="password" type="password" required autocomplete="new-password"></label>
    <label>再輸入一次<input name="password2" type="password" required autocomplete="new-password"></label>
    <button class="btn primary">設定密碼</button>
  </form>`;
}
function bindPasswordForm(f, done) {
  f.onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(f);
    if (fd.get('password') !== fd.get('password2')) return toast('兩次輸入的密碼不一樣', 'bad');
    busy(f.querySelector('button'), async () => {
      const r = await R.changePassword(fd.get('current') || '', fd.get('password'));
      token.replace(r.token);
      f.reset();
      await done();
    });
  };
}

// ── 個人設定 ──────────────────────────────────────────────
function viewProfile() {
  app.innerHTML = loadingHTML();
  page(async alive => {
    const u = await refreshMe();
    if (!alive()) return;
    renderTop(u, 'profile');
    const stu = u.role === 'student';
    app.innerHTML = `
    <section class="page">
      <div class="panel profile-head">
        ${avatarHTML(u.display, 'xl', u.photo)}
        <div><div class="ph-name">${esc(u.display)}</div>
          <div class="note">${ROLE[u.role]}${u.schoolName ? '・' + esc(u.schoolName) : ''}${stu ? '' : `・帳號 <code>${esc(u.username)}</code>`}</div>
          ${stu ? `<div class="note">姓名：${esc(u.name)}（同學看到的是「${esc(u.display)}」）</div>` : ''}
        </div>
      </div>
      <div class="room-grid">
        ${stu ? `<form class="panel" id="nickform">
          <h2>😎 暱稱</h2>
          <label>暱稱（最多 12 個字）<input name="nickname" maxlength="12" value="${esc(u.nickname)}" placeholder="例如 數學小霸王"></label>
          <div class="row"><button class="btn primary">儲存</button>${u.nickname ? '<button type="button" class="btn ghost" id="nickclear">不用暱稱</button>' : ''}</div>
          <p class="note">同學在對戰時會看到你的暱稱；沒有設定時，會看到名字第二個字換成 ○ 的「${esc([...u.name].map((c, i) => i === 1 ? '○' : c).join(''))}」。請不要用不雅的字，老師和註冊組可以清除暱稱。</p>
        </form>` : ''}
        <div class="panel"><h2>🔒 密碼</h2>${passwordFormHTML(u.hasPassword)}
          ${u.hasPassword ? '' : '<p class="note">你目前用 Gmail 登入，也可以另外設定密碼。</p>'}
          <p class="note">改密碼後，其他裝置上的登入會自動登出。</p></div>
        <div class="panel"><h2>📧 Gmail 登入</h2>
          ${!GOOGLE ? '<p class="note">學校還沒有開啟 Gmail 登入。</p>'
        : u.email ? `<p>已綁定：<b>${esc(u.email)}</b></p><p class="note">${stu ? '頭像會用 Gmail 的照片。' : ''}可以直接用這個 Gmail 登入。</p>
            <div class="row wrap"><button class="btn ghost" id="gbind">改綁其他 Gmail</button><button class="btn ghost" id="gunbind">解除綁定</button></div>`
          : `<p class="note">綁定後就能用 Gmail 一鍵登入${stu ? '，頭像也會換成 Gmail 的照片' : ''}。</p><button class="btn google" id="gbind"><span class="g">G</span> 綁定 Gmail</button>`}
        </div>
      </div>
    </section>`;
    bindPasswordForm(app.querySelector('#pwform'), async () => { toast('密碼已更新', 'good'); viewProfile(); });
    const nf = app.querySelector('#nickform');
    if (nf) {
      nf.onsubmit = e => { e.preventDefault(); busy(nf.querySelector('.primary'), async () => { await R.setNickname(new FormData(nf).get('nickname')); toast('暱稱已更新', 'good'); viewProfile(); }); };
      const c = nf.querySelector('#nickclear');
      if (c) c.onclick = () => busy(c, async () => { await R.setNickname(''); toast('已改回顯示姓名', 'good'); viewProfile(); });
    }
    const gb = app.querySelector('#gbind');
    if (gb) gb.onclick = () => busy(gb, async () => { await R.bindGoogle(await googleIdToken()); toast('已綁定 Gmail', 'good'); viewProfile(); });
    const gu = app.querySelector('#gunbind');
    if (gu) gu.onclick = async () => { if (await ask('解除綁定後就不能用這個 Gmail 登入，確定？', { ok: '解除', danger: true })) busy(gu, async () => { await R.unbindGoogle(); toast('已解除綁定', 'good'); viewProfile(); }); };
  });
}

// ── 學生大廳 ──────────────────────────────────────────────
const STAT_NAME = { hp: ['❤', '血量'], atk: ['⚔', '攻擊'], def: ['🛡', '防禦'] };
/** 等級格：超過 Lv.10 時格子全亮並發光 */
const lvBarHTML = lv => `<div class="lvbar ${lv > 10 ? 'over' : ''}">${Array.from({ length: 10 }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</div>`;
function levelCard(kind, lv, plus) {
  const t = STAT_NAME[kind];
  return `<div class="stat ${kind}"><span>${t[0]} ${t[1]}${plus ? ` <em class="plus">+${plus}</em>` : ''}</span><b>Lv.${lv}</b>${lvBarHTML(lv)}</div>`;
}
/** 個人等級＋經驗條 */
function myLevelHTML(g) {
  if (!g) return '';
  return `<div class="mylv"><span class="mylv-badge">Lv.<b>${g.level}</b></span>
    <div class="mylv-bar"><div class="xpbar"><i style="width:${Math.min(100, g.expInto / g.expNeed * 100)}%"></i></div>
    <small>經驗值 ${g.expInto.toLocaleString()} / ${g.expNeed.toLocaleString()}</small></div></div>`;
}

function viewStudentHome() {
  app.innerHTML = loadingHTML();
  page(async alive => {
    const { me: u, levels: lv, growth: gr, record: rec } = await R.studentHome();
    if (!alive()) return;
    session.set(u); renderTop(u, 'home');
    app.innerHTML = `
    <section class="page">
      <div class="player-hero panel">
        ${avatarHTML(u.display, 'xl', u.photo)}
        <div class="ph-info">
          <div class="ph-name">${esc(u.display)}</div>
          ${myLevelHTML(gr)}
          <div class="ph-exam">${lv ? '' : '⚠ 還沒有你的成績資料，請洽註冊組　'}<a href="#/growth">💪 我的能力${gr && (gr.pointsFree || gr.essFree >= 50) ? ' <span class="dot-new">可以加點</span>' : ''}</a>　<a href="#/profile">✏ 設定暱稱</a></div>
          ${lv ? `<div class="statgrid">${['hp', 'atk', 'def'].map(k => levelCard(k, lv[k + 'Lv'], gr?.stat?.[k]?.plus)).join('')}</div>` : ''}
        </div>
        <div class="ph-rec">
          <div><b>${rec.answered}</b><span>作答題數</span></div>
          <div><b class="ok">${rec.ok}</b><span>答對</span></div>
          <div><b class="ng">${rec.wrong}</b><span>答錯</span></div>
          <div><b>${pct(rec.ok, rec.answered)}%</b><span>正確率</span></div>
          <div><b>${rec.wins}/${rec.battles}</b><span>勝場</span></div>
        </div>
      </div>
      ${roomFinderHTML()}
    </section>`;
    bindRoomFinder(u);
  });
}

function roomFinderHTML() {
  return `
  <div class="panel">
    <div class="sec-head"><h2>🏟 進入教室</h2>
      <form class="code-join"><input name="code" inputmode="numeric" maxlength="6" placeholder="6 位數教室編號"><button class="btn primary">進入</button></form>
    </div>
    <input class="search" id="roomq" placeholder="🔍 輸入教室名稱或編號搜尋…">
    <div class="room-list" id="roomlist"></div>
  </div>`;
}
function bindRoomFinder(u) {
  const list = app.querySelector('#roomlist');
  let seq = 0, timer = null, all = null;
  const card = r => `<a class="room-card" href="#/room/${encodeURIComponent(r.code)}">
        <div class="rc-code">#${esc(r.code)}</div>
        <div class="rc-name">${esc(r.name)}</div>
        <div class="rc-meta">📚 ${esc(r.bankName || r.bank?.name || '題庫')}</div>
        <div class="rc-meta">👩‍🏫 ${esc(r.ownerName || '')}${r.turnSeconds ? `　⏱ ${r.turnSeconds} 秒` : ''}</div></a>`;
  const draw = async q => {
    const my = ++seq;
    const blank = !String(q || '').trim();
    if (blank) {
      // 沒有輸入：最近進過的教室，下面列出全校老師建立的所有教室
      const recentP = R.searchRooms('', u.schoolId);
      if (!all) { try { all = await R.schoolRooms(); } catch (e) { all = null; } }
      const recent0 = await recentP;
      if (my !== seq) return;
      const exist = all ? new Set(all.map(r => r.code)) : null;
      const recent = recent0.filter(r => !exist || exist.has(r.code)).map(r => (all || []).find(x => x.code === r.code) || r);
      list.innerHTML = (recent.length ? `<p class="note list-note">🕘 最近進過的教室</p>${recent.map(card).join('')}` : '')
        + (all === null ? '<p class="empty">暫時讀不到全校的教室，可以輸入教室編號進入。</p>'
          : all.length ? `<p class="note list-note">🏫 本校所有教室（${all.length}）</p>${all.map(card).join('')}`
            : '<p class="empty">學校還沒有老師建立教室。</p>');
      return;
    }
    let rooms;
    const t = String(q).trim().toLowerCase();
    const local = all ? all.filter(r => [r.code, r.name, r.bankName, r.ownerName].join(' ').toLowerCase().includes(t)) : [];
    if (local.length) rooms = local;   // 名稱任何一段都可以搜尋（不只開頭）
    else { try { rooms = await R.searchRooms(q, u.schoolId); } catch (e) { list.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; } }
    if (my !== seq) return;
    list.innerHTML = rooms.length ? rooms.map(card).join('') : '<p class="empty">找不到符合的教室</p>';
  };
  draw('');
  app.querySelector('#roomq').oninput = e => { clearTimeout(timer); timer = setTimeout(() => draw(e.target.value), 400); };
  app.querySelector('.code-join').onsubmit = e => {
    e.preventDefault();
    const code = new FormData(e.target).get('code').trim();
    if (!/^\d{6}$/.test(code)) return toast('教室編號是 6 位數字', 'bad');
    busy(e.target.querySelector('button'), async () => {
      const r = await R.getRoom(code, u.schoolId);
      if (!r) return toast('找不到這個教室編號', 'bad');
      go('#/room/' + encodeURIComponent(r.code));
    });
  };
}

// ── 我的能力（學生）────────────────────────────────────────
// 個人等級、剩餘能力點數、精元值；三項能力各有「加點」與「長按灌精元」按鈕。
// 只顯示等級和「+N」，不顯示任何實際數值與公式（都在伺服器上計算）。
function viewGrowth() {
  app.innerHTML = loadingHTML();
  page(async alive => {
    const r = await R.studentHome();
    if (!alive()) return;
    session.set(r.me); renderTop(r.me, 'growth');
    let G = r.growth, LV = r.levels;
    if (!G) { app.innerHTML = '<section class="page"><div class="panel empty">暫時讀不到你的能力資料，請重新整理。</div></section>'; return; }
    const KEYS = ['hp', 'atk', 'def'];
    app.innerHTML = `
    <section class="page growth">
      <div class="panel g-head">
        ${avatarHTML(r.me.display, 'lg', r.me.photo)}
        <div class="g-info">
          <div class="ph-name">${esc(r.me.display)}</div>
          <div id="g-mylv"></div>
        </div>
        <div class="g-wallet">
          <div class="g-pts"><b id="g-pts">0</b><span>剩餘能力點數</span></div>
          <div class="g-ess"><b id="g-ess">0</b><span>💠 精元值</span></div>
        </div>
      </div>
      <div class="g-cards">
        ${KEYS.map(k => `
        <div class="panel g-card ${k}" data-k="${k}">
          <div class="g-top"><span class="g-name">${STAT_NAME[k][0]} ${STAT_NAME[k][1]}</span><span class="g-lv">Lv.<b>1</b></span></div>
          <div class="g-plus-wrap"><span class="g-plus">+0</span></div>
          <div class="g-lvbar"></div>
          <div class="g-next"><span>下一點需要精元值</span><b class="g-need-t">0 / 0</b></div>
          <div class="xpbar ess"><i></i></div>
          <div class="g-btns">
            <button class="btn ghost g-alloc" title="用 1 點能力點數">＋1 能力點</button>
            <button class="btn primary g-infuse">💠 長按灌精元</button>
          </div>
        </div>`).join('')}
      </div>
      <div class="panel note g-help">
        <p>⭐ 對戰打掉對手越多血量，得到的經驗值越多；挑戰比你強的同學，經驗值更多。每升一級可以得到能力點數。</p>
        <p>💠 每答對一題就能得到精元值，題目星級越高越多。長按「灌精元」把精元值灌進能力，按越久灌越快。灌滿一格，能力就 +1。</p>
        <p>加下去的點數、灌進去的精元值都不能退回，想清楚再加喔！</p>
      </div>
    </section>`;
    const $ = s => app.querySelector(s);
    const cardOf = k => app.querySelector(`.g-card[data-k="${k}"]`);
    const pressing = {}, pending = { hp: 0, atk: 0, def: 0 };
    let queue = Promise.resolve(), inflight = 0, lvTimer = null;
    const idle = () => !inflight && !KEYS.some(k => pending[k] || pressing[k]);

    function draw() {
      $('#g-mylv').innerHTML = myLevelHTML(G);
      $('#g-pts').textContent = G.pointsFree;
      $('#g-ess').textContent = G.essFree.toLocaleString();
      for (const k of KEYS) {
        const c = cardOf(k), st = G.stat[k], lv = LV ? LV[k + 'Lv'] : null;
        c.querySelector('.g-lv b').textContent = lv ?? '—';
        c.querySelector('.g-lvbar').innerHTML = lv ? lvBarHTML(lv) : '';
        c.querySelector('.g-plus').textContent = '+' + st.plus;
        c.querySelector('.g-need-t').textContent = `${st.into.toLocaleString()} / ${st.need.toLocaleString()}`;
        c.querySelector('.xpbar.ess i').style.width = Math.min(100, st.into / st.need * 100) + '%';
        c.querySelector('.g-alloc').disabled = G.pointsFree < 1;
        c.querySelector('.g-infuse').classList.toggle('empty', G.essFree < 1);
      }
      app.querySelector('.g-head').classList.toggle('has-pts', G.pointsFree > 0);
    }
    /** 能力 +1：發光、+N 跳一下 */
    function celebrate(k) {
      const c = cardOf(k);
      c.classList.remove('glow'); void c.offsetWidth; c.classList.add('glow');
      const fl = document.createElement('span'); fl.className = 'g-float'; fl.textContent = '+1';
      c.querySelector('.g-plus-wrap').appendChild(fl);
      setTimeout(() => fl.remove(), 1200);
      setTimeout(() => c.classList.remove('glow'), 1300);
    }
    /** 伺服器回傳的最新資料：沒有還在灌、還沒送出的精元時才整個換掉 */
    function apply(res) {
      if (res.levels) {
        const old = LV; LV = res.levels;
        clearTimeout(lvTimer);
        lvTimer = setTimeout(() => {
          for (const k of KEYS) if (old && LV[k + 'Lv'] > old[k + 'Lv']) { const b = cardOf(k).querySelector('.g-lv'); b.classList.remove('up'); void b.offsetWidth; b.classList.add('up'); }
        }, 50);
      }
      if (idle()) G = res.growth;
      draw();
    }
    function send(fn) {
      inflight++;
      queue = queue.then(fn).then(res => { inflight--; apply(res); }).catch(async e => {
        inflight--;
        toast(e.message || '儲存失敗', 'bad');
        KEYS.forEach(k => { pending[k] = 0; pressing[k] = null; });
        try { const x = await R.studentHome(); G = x.growth; LV = x.levels; draw(); } catch { }
      });
    }
    function flush(k) {
      const n = pending[k]; if (!n) return;
      pending[k] = 0;
      send(() => R.infuse(k, n));
    }

    // ── 用能力點數 ──
    for (const k of KEYS) {
      const c = cardOf(k);
      c.querySelector('.g-alloc').onclick = () => {
        if (G.pointsFree < 1) return;
        G.pointsFree--; G.stat[k].plus++;
        draw(); celebrate(k);
        send(() => R.allocPoint(k, 1));
      };

      // ── 長按灌精元：按越久灌越快 ──
      const btn = c.querySelector('.g-infuse');
      btn.oncontextmenu = e => e.preventDefault();
      const stop = () => {
        if (!pressing[k]) return;
        cancelAnimationFrame(pressing[k].raf); clearInterval(pressing[k].iv);
        pressing[k] = null; btn.classList.remove('on'); c.classList.remove('pouring');
        flush(k);
      };
      btn.onpointerdown = e => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        if (G.essFree < 1) return toast('精元值不夠了，多答對題目就能累積', 'bad');
        try { btn.setPointerCapture(e.pointerId); } catch { }
        const t0 = performance.now(); let last = t0, acc = 0;
        const p = pressing[k] = { raf: 0, iv: setInterval(() => flush(k), 700) };
        btn.classList.add('on'); c.classList.add('pouring');
        const step = now => {
          if (pressing[k] !== p) return;
          const dt = Math.min(0.1, (now - last) / 1000), sec = (now - t0) / 1000; last = now;
          const rate = 12 * Math.pow(1 + sec * 1.3, 2);    // 每秒灌多少：一開始慢，越按越快
          acc += rate * dt;
          let n = Math.min(Math.floor(acc), G.essFree);
          if (n > 0) {
            acc -= n; G.essFree -= n; pending[k] += n;
            const st = G.stat[k];
            st.into += n;
            while (st.into >= st.need) { st.into -= st.need; st.plus++; st.need = Math.round(st.need * 1.2); celebrate(k); }
            draw();
          }
          if (G.essFree < 1) { stop(); toast('精元值用完了', ''); return; }
          p.raf = requestAnimationFrame(step);
        };
        p.raf = requestAnimationFrame(step);
      };
      btn.onpointerup = btn.onpointercancel = btn.onlostpointercapture = stop;
    }
    const leave = () => KEYS.forEach(k => { if (pressing[k]) { cancelAnimationFrame(pressing[k].raf); clearInterval(pressing[k].iv); pressing[k] = null; } flush(k); });
    cleanup = leave;
    window.addEventListener('pagehide', leave, { once: true });
    draw();
  });
}

// ── 教室 ──────────────────────────────────────────────────
/** 規則說明：學生只看玩法；老師、註冊組另外看得到數值公式 */
function rulesHTML(s, staff, room) {
  return `<div class="rules">
    <h3>規則速覽</h3>
    <ul>
      <li>點卡牌 → 回答四選一題目，答對才發動。</li>
      <li><b>雙方同時作答</b>：每回合只能出 <b>1 張攻擊牌</b>，防禦、技能牌不限。</li>
      <li>卡牌星級越高，題目越難、效果越強。</li>
      <li>多答題、多對戰就能升級、累積精元值，到「💪 我的能力」把點數加在血量、攻擊、防禦上，越努力越強。</li>
      <li>每回合 <b>${s.turnSeconds || 120} 秒</b>。一方先按「回合結束」，另一方最多只剩 <b>${s.lastCallSeconds || 60} 秒</b>；時間到還沒按，沒答的牌就作廢。</li>
      <li>作答時只看得到自己答對或答錯：答過的牌移到最前面，答對發亮、答錯變灰。</li>
      <li>雙方都結束（或時間到）才一起結算：先套用這回合答對的防禦，再同時計算攻擊。雙方同時倒下時，剩餘血量比例高的贏。</li>
      <li>技能牌在下一回合生效。</li>
      <li>每回合結束會公布本回合的答案 ${s.revealSeconds ?? 5} 秒；對戰結束後可以回顧整場題目。</li>
    </ul>
    ${staff && (room?.formulaRules || R.formulas()) ? `<h3 class="staff-only">🔒 數值公式（只有老師、註冊組看得到）${room?.formula ? '・這個教室自訂科目' : ''}</h3>
    <ul class="staff-only">${(room?.formulaRules || R.formulas().rules).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
  </div>`;
}

function viewRoom(code) {
  const u = session.get();
  app.innerHTML = loadingHTML();
  page(async alive => {
    const [room, s0] = await Promise.all([R.getRoom(code, u.schoolId), R.settings(true)]);
    const s = room?.turnSeconds ? { ...s0, turnSeconds: room.turnSeconds } : s0;   // 教室自訂的答題時間
    if (!alive()) return;
    if (!room) { toast('找不到這個教室', 'bad'); return go('#/home'); }
    R.enterRoom(room);
    const bank = room.bank || { stars: [0, 0, 0, 0, 0], count: 0 };
    const head = `
      <div class="room-head panel">
        <div><div class="rh-code">教室編號 <b>#${esc(room.code)}</b></div><h1>${esc(room.name)}</h1>
          <div class="rh-bank">📚 題庫：${room.banks.length ? room.banks.map(b => `<span class="chip ghost">${esc(b.name)}（${b.count}）</span>`).join(' ') : '<b>（題庫已刪除）</b>'}</div></div>
        <div class="star-dist">${bank.stars.map((c, i) => `<div><span>${'★'.repeat(i + 1)}</span><b>${c}</b></div>`).join('')}</div>
      </div>`;
    if (!bank.count) { app.innerHTML = `<section class="page">${head}<div class="panel warnbox">這個教室的題庫沒有題目，請老師先匯入題庫。</div></section>`; return; }
    if (u.role !== 'student') {
      app.innerHTML = `<section class="page">${head}
        <div class="room-grid"><div class="panel"><h2>👩‍🏫 給老師</h2>
          <p>請學生用自己的帳號登入，輸入教室編號 <b class="code">#${esc(room.code)}</b> 進入。</p>
          <p class="note">學生可以選「對戰電腦」或「連線對戰」。老師帳號沒有段考成績，不能下場對戰；對戰結果可以在「學習分析」查看。</p>
        </div><div class="panel">${rulesHTML(s, true, room)}</div></div></section>`;
      return;
    }
    app.innerHTML = `
    <section class="page">${head}
      <div class="room-grid">
        <div class="panel">
          <h2>⚔ 選擇對戰方式</h2>
          <div class="mode-switch">
            <label><input type="radio" name="mode" value="ai" checked> 🤖 對戰電腦</label>
            <label><input type="radio" name="mode" value="online"> 🌐 連線對戰（和同學）</label>
          </div>
          <div id="aibox" class="ai-box">
            <p>電腦對手的等級和你一樣，題目從這個教室的題庫出。</p>
            <button class="btn primary big" id="aistart">開始對戰電腦 ⚔</button>
          </div>
          <div class="lobby-status" hidden></div>
          <div id="onlinebox" hidden>
            <input class="search" id="oppq" placeholder="🔍 搜尋同學暱稱">
            <div class="opp-list" id="opplist"></div>
          </div>
        </div>
        <div class="panel">${rulesHTML(s, false)}</div>
      </div>
    </section>`;
    app.querySelector('#aistart').onclick = e => busy(e.target, async () => {
      const battleId = await R.startAiBattle(room);
      pendingBattle = { battleId, room: { code: room.code, name: room.name }, mode: 'ai' };
      go('#/battle');
    });
    bindLobby(room, u, { list: app.querySelector('#opplist'), onModeChange: online => { app.querySelector('#aibox').hidden = online; app.querySelector('#onlinebox').hidden = !online; } });
  });
}

/** 連線對戰的教室大廳：線上名單、挑戰、接受（同學之間只看得到暱稱和頭像，看不到班級、學號） */
function bindLobby(room, u, { list, onModeChange }) {
  let lobby = null, onlineList = [], waitBox = null, incoming = null;
  const lobbyStatus = app.querySelector('.lobby-status');
  const curMode = () => app.querySelector('input[name="mode"]:checked').value;
  const q = () => app.querySelector('#oppq')?.value || '';
  const drawOnline = () => {
    const t = q().trim();
    const arr = onlineList.filter(s => s.uid !== u.uid && (!t || s.name.includes(t)));
    list.innerHTML = arr.map(s => `<div class="opp">${avatarHTML(s.name, '', s.photo)}<div><b>${esc(s.name)}</b>
        <div class="mini"><span class="online-dot">● 在線上</span></div></div>
        <button class="btn primary sm" data-online="${esc(s.uid)}">挑戰</button></div>`).join('')
      || '<p class="empty">目前沒有其他同學在這個教室線上。<br>請同學在自己的裝置進入同一個教室，並選「連線對戰」。</p>';
  };
  const closeWait = () => { waitBox?.close(); waitBox = null; };
  const startLobby = () => {
    if (lobby) return;
    lobbyStatus.hidden = false; lobbyStatus.textContent = '連線到教室大廳…';
    lobby = connect('/ws/lobby/' + room.code, {
      reconnect: true,
      onStatus: (st, info) => {
        if (st === 'open') { lobbyStatus.textContent = '🟢 已連線，等待挑戰或選一位線上同學'; }
        else if (st === 'retrying') lobbyStatus.textContent = '⚠ 連線中斷，重新連線中…';
        else lobbyStatus.textContent = typeof info === 'string' ? info : '⚠ 無法連線到教室大廳';
      },
      onMessage: m => {
        if (m.t === 'presence') { onlineList = m.online; if (curMode() === 'online') drawOnline(); }
        else if (m.t === 'challenged') {
          incoming?.close();
          incoming = modal('⚔ 有人向你挑戰！', `<div class="challenge-msg">${avatarHTML(m.from.name, '', m.from.photo)}<p><b>${esc(m.from.name)}</b> 想和你對戰</p></div>
            <div class="row center"><button class="btn primary" id="acc">接受挑戰</button><button class="btn ghost" id="dec">拒絕</button></div>`);
          incoming.from = m.from.uid;
          incoming.el.querySelector('#acc').onclick = () => { lobby.send({ t: 'accept', from: m.from.uid }); incoming.el.innerHTML = '<p class="challenge-msg">開房中…</p>'; };
          incoming.el.querySelector('#dec').onclick = () => { lobby.send({ t: 'decline', from: m.from.uid }); incoming.close(); incoming = null; };
        }
        else if (m.t === 'challenge_sent') {
          const who = onlineList.find(s => s.uid === m.to);
          closeWait();
          waitBox = modal('等待回應', `<p class="challenge-msg">已向 <b>${esc(who?.name || '同學')}</b> 送出挑戰，等待對方接受…</p><div class="row center"><button class="btn ghost" id="cxl">取消挑戰</button></div>`);
          waitBox.el.querySelector('#cxl').onclick = () => { lobby.send({ t: 'cancel' }); closeWait(); };
        }
        else if (m.t === 'declined') { closeWait(); toast(`${m.by.name} 拒絕了挑戰`, 'bad'); }
        else if (m.t === 'challenge_cancelled') { if (incoming?.from === m.from) { incoming.close(); incoming = null; toast('對方取消了挑戰'); } }
        else if (m.t === 'error') { closeWait(); toast(m.msg, 'bad'); }
        else if (m.t === 'start') {
          closeWait(); incoming?.close();
          pendingBattle = { battleId: m.battleId, room: { code: room.code, name: room.name }, mode: 'online' };
          lobby.close(); lobby = null;
          go('#/battle');
        }
      },
    });
  };
  cleanup = () => { lobby?.close(); lobby = null; };
  app.querySelectorAll('input[name="mode"]').forEach(r => r.onchange = () => {
    const on = curMode() === 'online';
    if (on) startLobby();
    else { lobby?.close(); lobby = null; lobbyStatus.hidden = true; }
    onModeChange?.(on);
    if (on) drawOnline();
  });
  app.querySelector('#oppq').oninput = () => drawOnline();
  list.addEventListener('click', e => {
    const on = e.target.closest('[data-online]')?.dataset.online;
    if (on && !lobby?.send({ t: 'challenge', to: on })) toast('還沒連上教室大廳', 'bad');
  });
}

function viewBattle() {
  navSeq++;
  // 對戰中重新整理頁面 → 回到同一場
  if (!pendingBattle) { try { pendingBattle = JSON.parse(sess.getItem('xueba_online_battle')); } catch { } }
  if (!pendingBattle) return go('#/home');
  const cfg = pendingBattle;
  const back = () => go('#/room/' + encodeURIComponent(cfg.room.code));
  sess.setItem('xueba_online_battle', JSON.stringify(cfg));
  app.innerHTML = '<div id="battle-root"></div>';
  const ob = startOnlineBattle(app.querySelector('#battle-root'), { battleId: cfg.battleId, onExit: () => { pendingBattle = null; sess.removeItem('xueba_online_battle'); back(); } });
  cleanup = () => ob.destroy();
}

// ── 老師：教室／題庫 ─────────────────────────────────────
function viewTeacher(tab) {
  const u = session.get();
  app.innerHTML = `<section class="page"><div id="tview">${loadingHTML()}</div></section>`;
  const v = app.querySelector('#tview');
  page(alive => (tab === 'banks' ? teacherBanks : teacherRooms)(v, u, alive));
}

/** 選題庫的勾選清單（建立教室、編輯教室共用） */
function bankPickHTML(banks, checked = []) {
  return `<input class="search sm full" data-bankq placeholder="🔍 篩選題庫">
      <div class="bank-pick">${banks.map(b => `<label class="pick-row"><input type="checkbox" name="bank" value="${esc(b.id)}" ${checked.includes(b.id) ? 'checked' : ''}><span><b>${esc(b.name)}</b><small>${esc(b.subject || '')}${b.subject ? '・' : ''}${b.count} 題・${esc(b.ownerName || '')}</small></span></label>`).join('')}</div>
      <p class="note" data-picksum></p>`;
}
function bindBankPick(root, banks) {
  const sum = root.querySelector('[data-picksum]'), bq = root.querySelector('[data-bankq]');
  const picked = () => [...root.querySelectorAll('input[name="bank"]:checked')].map(x => x.value);
  const upd = () => {
    if (!sum) return;
    const ids = picked(), sel = banks.filter(b => ids.includes(b.id));
    sum.textContent = ids.length ? `已選 ${ids.length} 個題庫，共 ${sel.reduce((s, b) => s + b.count, 0)} 題` : '還沒選題庫';
  };
  root.addEventListener('change', upd); upd();
  if (bq) bq.oninput = () => { const t = bq.value.trim(); root.querySelectorAll('.bank-pick .pick-row').forEach(r => { r.hidden = !!t && !r.textContent.includes(t); }); };
  return picked;
}
/** 每回合答題時間：用學校的設定，或這個教室自訂秒數 */
function turnPickHTML(st, cur) {
  return `<div class="field-label">⏱ 每回合答題時間</div>
    <label class="pick-row"><input type="radio" name="tmode" value="school" ${cur ? '' : 'checked'}><span><b>用學校的設定（${st.turnSeconds} 秒）</b><small>註冊組在「數值設定」改了，這個教室也會跟著改</small></span></label>
    <label class="pick-row"><input type="radio" name="tmode" value="custom" ${cur ? 'checked' : ''}><span><b>這個教室自訂</b>
      <span class="turn-input"><input type="number" name="turnSeconds" min="10" max="300" step="1" value="${cur || st.turnSeconds}"> 秒（10～300）</span></span></label>`;
}
function pickedTurn(root) {
  if (root.querySelector('input[name="tmode"]:checked')?.value !== 'custom') return { turnSeconds: null };
  const n = Number(root.querySelector('input[name="turnSeconds"]').value);
  if (!Number.isInteger(n) || n < 10 || n > 300) return { error: '每回合答題時間需在 10～300 秒（整數）' };
  return { turnSeconds: n };
}
const roomFormulaOf = root => ({ atkSubjects: pickedSubjects(root, 'atkSubjects'), defSubjects: pickedSubjects(root, 'defSubjects'), hpSubjects: pickedSubjects(root, 'hpSubjects') });
const formulaProblem = x => !x.atkSubjects.length ? '請至少勾選一個攻擊力科目' : !x.defSubjects.length ? '請至少勾選一個防禦力科目' : '';

async function teacherRooms(v, u, alive = () => true) {
  const [rooms, banks, st] = await Promise.all([R.staffRooms(u), R.listBanks(), R.settings(true)]);
  if (!alive()) return;
  const mine = r => r.ownerId === u.uid || u.role === 'admin';
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="newroom">
      <h2>➕ 建立教室</h2>
      <label>教室名稱<input name="name" required maxlength="30" placeholder="例如 汽修科 期中複習擂台"></label>
      <div class="field-label">使用題庫（可以選很多個，題目會合在一起出）</div>
      ${banks.length ? bankPickHTML(banks) : '<p class="empty">還沒有題庫，請先到「題庫管理」匯入。</p>'}
      ${turnPickHTML(st, null)}
      <details class="room-formula"><summary>⚙ 這個教室自訂數值科目（選填）</summary>
        <p class="note">不勾「自訂」時，用學校註冊組設定的科目。例如這個教室只看國、英、數，可以在這裡改。</p>
        <label class="pick-row"><input type="checkbox" id="fcustom"><span><b>這個教室用自訂科目</b></span></label>
        <div id="fpick" hidden>${subjectPickerHTML(subjectUniverse(st), st)}</div>
      </details>
      <button class="btn primary" ${banks.length ? '' : 'disabled'}>建立並產生教室編號</button>
      <p class="note">系統會自動產生 6 位數編號，學生可用編號或名稱搜尋進入。建好之後可以按「✏ 編輯」改名稱、題庫、答題時間和數值科目。</p>
    </form>
    <div class="panel">
      <h2>🏟 ${u.role === 'admin' ? '全校教室' : '我的教室'}</h2>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>編號</th><th>名稱</th><th>題庫</th><th>答題時間</th><th>數值科目</th><th>建立者</th><th></th></tr></thead><tbody>
      ${rooms.map((r, i) => `<tr><td><b class="code">#${esc(r.code)}</b></td><td><a href="#/room/${encodeURIComponent(r.code)}">${esc(r.name)}</a></td><td>${esc(r.bankName || '—')}</td>
          <td>${r.turnSeconds ? `<span class="tag ok">${r.turnSeconds} 秒</span>` : `<span class="tag">學校設定 ${st.turnSeconds} 秒</span>`}</td>
          <td>${r.custom ? '<span class="tag ok">自訂</span>' : '<span class="tag">學校設定</span>'}</td><td>${esc(r.ownerName || '')}</td>
          <td>${mine(r) ? `<div class="row wrap acts"><button class="btn ghost sm" type="button" data-edit="${i}">✏ 編輯</button><button class="btn ghost sm" type="button" data-del="${i}">刪除</button></div>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">還沒有教室</td></tr>'}
      </tbody></table></div>
    </div>
  </div>`;
  const f = v.querySelector('#newroom');
  const picked = banks.length ? bindBankPick(f, banks) : () => [];
  const fc = v.querySelector('#fcustom'), fp = v.querySelector('#fpick');
  if (fc) { fc.onchange = () => { fp.hidden = !fc.checked; }; bindSubjectPicker(fp); }
  f.onsubmit = e => {
    e.preventDefault();
    const ids = picked();
    if (!ids.length) return toast('請至少選一個題庫', 'bad');
    const t = pickedTurn(f);
    if (t.error) return toast(t.error, 'bad');
    const formula = fc?.checked ? roomFormulaOf(fp) : null;
    if (formula && formulaProblem(formula)) return toast(formulaProblem(formula), 'bad');
    busy(f.querySelector('button.primary'), async () => {
      const r = await R.createRoom({ name: new FormData(f).get('name').trim(), bankIds: ids, formula, turnSeconds: t.turnSeconds });
      toast(`教室已建立，編號 #${r.code}`, 'good');
      await teacherRooms(v, u);
    });
  };
  v.onclick = async e => {
    const ei = e.target.closest('[data-edit]')?.dataset.edit;
    if (ei !== undefined) return busy(e.target, () => editRoom(rooms[ei], banks, st, () => teacherRooms(v, u)));
    const i = e.target.closest('[data-del]')?.dataset.del; if (i === undefined) return;
    if (!(await ask('確定刪除這個教室？（作答紀錄會保留）', { ok: '刪除', danger: true }))) return;
    busy(e.target, async () => { await R.deleteRoom(rooms[i]); await teacherRooms(v, u); });
  };
}

/** 編輯教室：名稱、題庫、每回合答題時間、數值科目（老師：自己的教室；註冊組：全校教室） */
async function editRoom(room, banks, st, reload) {
  const full = await R.getRoom(room.code, session.get()?.schoolId);
  if (!full) throw new Error('找不到這個教室（可能已經刪除）');
  const cur = full.formula || null;
  // 教室用到、但目前題庫清單裡沒有的（例如已刪除）不列出
  const m = modal(`✏ 編輯教室 #${esc(room.code)}`, `<form id="rf" class="room-edit">
    <label>教室名稱<input name="name" required maxlength="30" value="${esc(full.name)}"></label>
    <div class="field-label">📚 使用題庫（可以選很多個）</div>
    ${bankPickHTML(banks, full.bankIds || [])}
    ${turnPickHTML(st, full.turnSeconds)}
    <div class="field-label">⚙ 數值科目</div>
    <label class="pick-row"><input type="radio" name="mode" value="school" ${cur ? '' : 'checked'}><span><b>用學校的設定</b><small>${esc((R.formulas()?.rules || []).slice(1, 4).join('；'))}</small></span></label>
    <label class="pick-row"><input type="radio" name="mode" value="custom" ${cur ? 'checked' : ''}><span><b>這個教室自訂科目</b></span></label>
    <div id="rfp" ${cur ? '' : 'hidden'}>${subjectPickerHTML(subjectUniverse(st, cur ? [...cur.atkSubjects, ...cur.defSubjects, ...cur.hpSubjects] : []), cur || st)}</div>
    <p class="note">修改後，新開始的對戰才會套用；正在進行的對戰不受影響。教室編號不會改變。倍數（血量 ×${st.hpMul}、防禦 ×${st.defMul}）用學校的設定。</p>
    <button class="btn primary">儲存</button></form>`, { wide: true });
  const f = m.el.querySelector('#rf'), p = m.el.querySelector('#rfp');
  const picked = bindBankPick(f, banks);
  bindSubjectPicker(p);
  f.addEventListener('change', () => { p.hidden = f.querySelector('input[name="mode"]:checked').value !== 'custom'; });
  f.onsubmit = ev => {
    ev.preventDefault();
    const name = String(new FormData(f).get('name') || '').trim();
    if (!name) return toast('請輸入教室名稱', 'bad');
    const ids = picked();
    if (!ids.length) return toast('請至少選一個題庫', 'bad');
    const t = pickedTurn(f);
    if (t.error) return toast(t.error, 'bad');
    const custom = f.querySelector('input[name="mode"]:checked').value === 'custom';
    const formula = custom ? roomFormulaOf(p) : null;
    if (formula && formulaProblem(formula)) return toast(formulaProblem(formula), 'bad');
    busy(f.querySelector('.btn.primary'), async () => { await R.updateRoom(room.code, { name, bankIds: ids, turnSeconds: t.turnSeconds, formula }); m.close(); toast('教室已更新', 'good'); reload(); });
  };
}

// ── 題庫管理 ───────────────────────────────────────────────
// 網站內建的現成題庫（samples/banks/）：
//   official：勞動部技能檢定學科測試試題（題目、答案照官方，含看圖題，圖在 samples/banks/img/）
//   其他：依技能檢定學科範圍自編的練習題，不是官方題目
const PRESET_BANKS = [
  { name: '建築製圖應用-電腦繪圖 丙級（115 學科試題）', subject: '建築製圖', file: 'official-建築製圖應用-電腦繪圖.json', count: 80, figs: 10, official: true },
  { name: '建築製圖應用-手繪圖 丙級（115 學科試題）', subject: '建築製圖', file: 'official-建築製圖應用-手繪圖.json', count: 80, figs: 10, official: true },
  { name: '汽車修護 丙級（115 學科試題）', subject: '汽車修護', file: 'official-汽車修護.json', count: 80, figs: 3, official: true },
  { name: '機器腳踏車修護 丙級（115 學科試題）', subject: '機車修護', file: 'official-機器腳踏車修護.json', count: 80, figs: 2, official: true },
  { name: '建築製圖-手繪圖', subject: '建築製圖', file: '建築製圖-手繪圖.csv', count: 46 },
  { name: '建築製圖-電腦繪圖', subject: '建築製圖', file: '建築製圖-電腦繪圖.csv', count: 44 },
  { name: '共同科目（90006～90009）', subject: '共同科目', file: '共同科目-90006~90009.csv', count: 60 },
];
async function presetQuestions(pb) {
  const r = await fetch(`samples/banks/${encodeURIComponent(pb.file)}`);
  if (!r.ok) throw new Error('題庫檔讀取失敗');
  return /\.json$/.test(pb.file) ? (await r.json()).questions : D.parseQuestions(await r.text()).questions;
}

const blobToDataURL = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
const b64Of = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
/** 老師自己選的圖：太大就縮小（最長邊 1200px），回傳 { b64 } */
async function imageFileB64(file) {
  if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) throw new Error('請選 PNG、JPG、GIF 或 WebP 的圖');
  if (file.size <= 400_000) return { b64: b64Of(await file.arrayBuffer()) };
  const bmp = await createImageBitmap(file);
  const f = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
  let blob = await new Promise(r => c.toBlob(r, 'image/png'));
  if (blob.size > 400_000) blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  return { b64: b64Of(await blob.arrayBuffer()) };
}

/** PDF 裡的圖：剪下來、上傳，換成題目的 img / optImg */
async function attachFigures(questions, ex, say) {
  const groups = [], key = new Map();
  const gid = g => { if (!g.length) return -1; const k = g.join(','); if (!key.has(k)) { key.set(k, groups.length); groups.push(g); } return key.get(k); };
  const refs = questions.map(q => (q.fig ? { stem: gid(q.fig.stem), opts: q.fig.opts.map(gid) } : null));
  say('剪下圖片…');
  const crops = await D.cropImages(ex, groups, { onProgress: (n, t) => say(`剪下圖片 ${n}/${t}`) });
  say('上傳圖片…');
  const hashes = await R.uploadImages(crops, (n, t) => say(`上傳圖片 ${n}/${t}`));
  questions.forEach((q, i) => {
    const r = refs[i]; delete q.fig;
    if (!r) return;
    if (r.stem >= 0) q.img = hashes[r.stem];
    if (r.opts.some(x => x >= 0)) q.optImg = r.opts.map(x => (x >= 0 ? hashes[x] : ''));
  });
}

/** 題目表格（檢視題庫、預覽現成題庫共用） */
function qTableHTML(questions, { del = false, figs = false } = {}) {
  return `<div class="tbl-wrap"><table class="tbl qtbl"><thead><tr><th>星級</th><th>題目</th><th>選項</th><th>答案</th>${del || figs ? '<th></th>' : ''}</tr></thead><tbody>
    ${questions.slice().sort((x, y) => x.star - y.star).map(q => `<tr data-q="${esc(q.id)}"><td class="stars">${'★'.repeat(q.star)}</td>
      <td>${esc(q.text)}${q.img ? `<br>${figHTML(q.img)}` : ''}<small>${esc(q.subject || '')}</small></td>
      <td class="opts">${q.options.map((o, k) => `<span class="${k === q.answer ? 'ans' : ''}">${'ABCD'[k]}. ${figHTML((q.optImg || [])[k])}${esc(o)}</span>`).join('')}</td><td><b>${'ABCD'[q.answer]}</b></td>
      ${del || figs ? `<td><div class="row wrap acts">${figs ? `<button class="btn ghost sm" data-figq="${esc(q.id)}" title="加圖、換圖">🖼 圖</button>` : ''}${del ? `<button class="btn ghost sm" data-delq="${esc(q.id)}">刪</button>` : ''}</div></td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

/** 加圖、換圖：題目和 A～D 各一張 */
function editFigs(meta, q, back) {
  const cur = { img: q.img || '', optImg: [0, 1, 2, 3].map(k => (q.optImg || [])[k] || '') };
  const files = {};   // 'img' 或 0～3 → { b64 }（還沒上傳的新圖）
  const preview = {}; // 新圖的預覽網址
  const rows = [['img', '題目', q.text], ...[0, 1, 2, 3].map(k => [k, `選項 ${'ABCD'[k]}${k === q.answer ? ' ✔' : ''}`, q.options[k]])];
  const m = modal(`🖼 圖：${esc(excerpt(q.text, 24))}`, `<div class="fig-edit">${rows.map(([key, label, txt]) => `<div class="fe-row" data-key="${key}"><b>${label}</b>
      <div><div class="fe-img"></div><div class="fe-txt">${esc(excerpt(txt || '（沒有文字）', 40))}</div></div>
      <div class="fe-btns"><button class="btn ghost sm" type="button" data-pick>選圖</button><button class="btn ghost sm" type="button" data-clear>拿掉</button></div></div>`).join('')}
    <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden id="fefile">
    <p class="note">選項沒有文字時一定要有圖。圖會縮小到適合手機看的大小。</p>
    <div class="row wrap"><button class="btn primary" type="button" id="fesave">儲存</button><button class="btn ghost" type="button" id="feback">← 回題目列表</button></div></div>`, { wide: true });
  const get = key => (key === 'img' ? cur.img : cur.optImg[key]);
  const set = (key, v) => { if (key === 'img') cur.img = v; else cur.optImg[key] = v; };
  const paint = () => m.el.querySelectorAll('.fe-row').forEach(r => {
    const key = r.dataset.key === 'img' ? 'img' : +r.dataset.key;
    r.querySelector('.fe-img').innerHTML = preview[key] ? `<img class="fig" src="${preview[key]}" alt="新的圖">` : get(key) ? figHTML(get(key)) : '<span class="dim">沒有圖</span>';
  });
  paint();
  let picking = null;
  const fi = m.el.querySelector('#fefile');
  fi.onchange = async () => {
    const f = fi.files[0]; fi.value = '';
    if (!f || picking === null) return;
    try { files[picking] = await imageFileB64(f); preview[picking] = URL.createObjectURL(f); set(picking, 'new'); paint(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  m.el.onclick = e => {
    const r = e.target.closest('.fe-row'); if (!r) return;
    const key = r.dataset.key === 'img' ? 'img' : +r.dataset.key;
    if (e.target.closest('[data-pick]')) { picking = key; fi.click(); }
    if (e.target.closest('[data-clear]')) { delete files[key]; delete preview[key]; set(key, ''); paint(); }
  };
  m.el.querySelector('#feback').onclick = back;
  m.el.querySelector('#fesave').onclick = e => busy(e.target, async () => {
    if (q.options.some((o, k) => !o && !cur.optImg[k])) throw new Error('沒有文字的選項一定要有圖');
    const keys = Object.keys(files).map(k => (k === 'img' ? 'img' : +k));
    if (keys.length) {
      const hs = await R.uploadImages(keys.map(k => files[k]));
      keys.forEach((k, i) => set(k, hs[i]));
    }
    const saved = await R.setQuestionImages(meta.id, q.id, { img: cur.img, optImg: cur.optImg });
    Object.assign(q, { img: saved.img, optImg: saved.optImg });
    if (!saved.img) delete q.img;
    if (!saved.optImg) delete q.optImg;
    toast('已儲存', 'good');
    back();
  });
}

async function teacherBanks(v, u, alive = () => true) {
  const [banks, library] = await Promise.all([R.listBanks(), R.listLibrary().catch(() => null)]);
  if (!alive()) return;
  const mine = b => b.ownerId === u.uid || u.role === 'admin';
  const sharedOf = b => (library || []).find(x => x.srcBankId === b.id && x.schoolId === u.schoolId);
  const libMine = x => x.schoolId === u.schoolId && (x.ownerId === u.uid || u.role === 'admin');
  const figTag = n => (n ? `・🖼 ${n} 題有圖` : '');
  const day = ts => { const d = new Date(ts); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
  const item = (key, x, sub, extra = '') => `<div class="lib-item" data-s="${esc([x.name, x.subject, x.schoolName, x.ownerName, x.note].join(' '))}">
      <b>${esc(x.name)}</b><small>${esc(x.subject || '')}${x.subject ? '・' : ''}${x.count} 題${figTag(x.figs)}</small>${sub ? `<small>${sub}</small>` : ''}
      ${x.note ? `<div class="lib-note">${esc(x.note)}</div>` : ''}
      <div class="bank-btns"><button class="btn ghost sm" type="button" data-lprev="${key}">預覽</button><button class="btn primary sm" type="button" data-ladd="${key}">＋ 加入</button>${extra}</div></div>`;
  const official = PRESET_BANKS.map((p, i) => [p, i]).filter(([p]) => p.official), own = PRESET_BANKS.map((p, i) => [p, i]).filter(([p]) => !p.official);
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="newbank">
      <h2>📥 匯入題庫</h2>
      <label>題庫名稱<input name="name" placeholder="例如 汽車修護丙級（沒填時用 JSON 裡的名稱或第一個檔名）"></label>
      <label>科目<input name="subject" placeholder="例如 汽修"></label>
      <label>上傳題庫 JSON、CSV 或技能檢定題庫 PDF（可以一次選很多個檔案，會合成一個題庫）<input type="file" name="file" multiple accept=".json,.csv,.txt,.tsv,.pdf"></label>
      <label>或直接從 Excel（或題庫 PDF）複製貼上<textarea name="paste" rows="5" placeholder="題目,選項A,選項B,選項C,選項D,答案,星級,科目,解析"></textarea></label>
      <div class="row wrap"><button class="btn primary">匯入</button><a class="btn ghost" href="samples/${encodeURIComponent('題庫匯入範例.json')}" download="題庫匯入範例.json">下載範例＋格式說明（JSON，可含圖）</a><a class="btn ghost" href="samples/questions_sample.csv" download>CSV 範例</a></div>
      <p class="note">📄 <b>題庫 JSON</b>（建議）：可以含題目和選項的圖，「⬇ 匯出」下載的檔案就是這個格式，可以直接再匯入（例如搬到別的學校）。範例檔裡的「說明」寫了完整的格式；其他格式的題庫（Word、Excel、別的網站…）連同範例檔交給 AI，請它照說明轉成這個格式就能匯入。</p>
      <p class="note">📂 <b>一次可以選很多個檔案</b>（JSON、CSV、PDF 可以混在一起），全部合成<b>一個題庫</b>；不同檔案裡一模一樣的題目只留一題。</p>
      <p class="note">CSV 欄位：<b>題目、選項A、選項B、選項C、選項D、答案（A~D）、星級（1~5）</b>，科目與解析可省略。星級越高代表題目越難。Excel 請另存「CSV UTF-8」。</p>
      <p class="note">🏅 <b>技能檢定學科題庫</b>：勞動部技能檢定中心的題庫 PDF 或學科測試試題 PDF 可以直接上傳，<b>看圖題的圖會一起匯入</b>（題目的圖、A～D 選項的圖都可以）。「工作項目」會當成科目；複選題不匯入（遊戲是四選一）；官方沒有難度，星級依題目長短自動分。從 PDF 複製貼上的文字沒有圖，看圖題會略過，請直接上傳 PDF。</p>
      <p class="note">匯入後在「檢視」裡可以幫題目加圖、換圖。</p>
    </form>
    <div class="panel">
      <h2>📚 全校題庫</h2>
      <div class="bank-list">${banks.map((b, i) => `<div class="bank"><div><b>${esc(b.name)}</b><small>${esc(b.subject || '')}${b.subject ? '・' : ''}${esc(b.ownerName || '')}・共 ${b.count} 題${figTag(b.figs)}${sharedOf(b) ? '・<span class="tag ok">已分享</span>' : ''}</small>
          <div class="star-dist sm">${b.stars.map((n, k) => `<div><span>${k + 1}★</span><b>${n}</b></div>`).join('')}</div></div>
          <div class="bank-btns"><button class="btn ghost sm" type="button" data-vbank="${i}">檢視</button><button class="btn ghost sm" type="button" data-xbank="${i}" title="下載題庫檔（JSON 含圖／CSV）">⬇ 匯出</button>${mine(b) && library ? `<button class="btn ghost sm" type="button" data-share="${i}" title="分享到現成練習題庫，其他學校也能用">${sharedOf(b) ? '🔄 更新分享' : '📤 分享'}</button>` : ''}${mine(b) ? `<button class="btn ghost sm" type="button" data-delbank="${i}">刪除</button>` : ''}</div></div>`).join('') || '<p class="empty">尚無題庫</p>'}</div>
    </div>
    <div class="panel lib">
      <div class="lib-head"><h2>📦 現成練習題庫</h2><input class="search sm" id="libq" placeholder="🔍 找題庫、科目、學校"></div>
      <p class="note">按「＋ 加入」會複製一份到全校題庫，之後可以自己刪題、換圖，不會影響別人。自己學校的題庫按「📤 分享」，<b>每間學校</b>的老師都能在這裡看到並加入使用（學生看不到題庫）。</p>
      <h3 class="lib-sec">🏅 技能檢定學科試題（官方題目，含看圖題）</h3>
      <div class="lib-list">${official.map(([p, i]) => item('p' + i, p, '網站內建')).join('')}</div>
      <h3 class="lib-sec">🏫 各校分享</h3>
      ${library === null ? '<p class="empty">暫時讀不到各校分享的題庫，請稍後重新整理。</p>'
        : library.length ? `<div class="lib-list">${library.map((x, i) => item('l' + i, x, `${esc(x.schoolName)}・${esc(x.ownerName)}・${day(x.updatedAt || x.createdAt)}`,
          libMine(x) ? `<button class="btn ghost sm" type="button" data-unshare="${i}">取消分享</button>` : '')).join('')}</div>`
          : '<p class="empty">還沒有學校分享題庫。在「全校題庫」按「📤 分享」，就會出現在這裡。</p>'}
      <h3 class="lib-sec">✏️ 自編練習題（依學科範圍編寫，不是官方題目）</h3>
      <div class="lib-list">${own.map(([p, i]) => item('p' + i, p, '網站內建')).join('')}</div>
    </div>
  </div>`;
  const reload = () => teacherBanks(v, u);
  const libOf = key => (key[0] === 'p' ? { preset: PRESET_BANKS[+key.slice(1)] } : { lib: library[+key.slice(1)] });
  const lq = v.querySelector('#libq');
  lq.oninput = () => { const t = lq.value.trim().toLowerCase(); v.querySelectorAll('.lib-item').forEach(r => { r.hidden = !!t && !r.dataset.s.toLowerCase().includes(t); }); };

  /** 上傳 data URL 的圖，回傳 data URL → 圖編號 */
  async function uploadDataImages(urls, say) {
    const map = new Map();
    if (!urls.length) return map;
    const list = [];
    for (let i = 0; i < urls.length; i++) {
      say(`處理圖片 ${i + 1}/${urls.length}`);
      try { list.push(await imageFileB64(await (await fetch(urls[i])).blob())); }
      catch (err) { throw new Error(`第 ${i + 1} 張圖讀不出來：${err.message || err}`); }
    }
    say('上傳圖片…');
    const hashes = await R.uploadImages(list, (n, t) => say(`上傳圖片 ${n}/${t}`));
    urls.forEach((u, i) => map.set(u, hashes[i]));
    return map;
  }

  /**
   * 讀一個來源（一個檔案或貼上的文字），回傳 { questions, errors, notes, name, subject, auto }
   *   圖會先上傳，題目裡放的是圖編號。讀不出來時丟出錯誤（訊息給使用者看）。
   */
  async function readSource(src, say) {
    let text, ex = null;
    const isPdf = src.file && (/\.pdf$/i.test(src.file.name) || src.file.type === 'application/pdf');
    try {
      if (isPdf) { say('讀取 PDF…'); ex = await D.pdfExtract(src.file); text = ex.text; }
      else text = src.file ? await readFile(src.file) : src.text;
    } catch (err) { throw new Error(isPdf ? `PDF 讀不出來：${err.message || err}` : '檔案讀不出來'); }
    text = String(text || '').replace(/^\ufeff/, '');
    if (!text.replace(/\u0002\d+\u0002/g, '').trim()) throw new Error(isPdf ? 'PDF 裡沒有文字（可能是掃描圖檔）' : '內容是空的');
    if (!isPdf && /^\s*[[{]/.test(text)) {   // 學霸題庫 JSON（可含圖）
      let obj;
      try { obj = JSON.parse(text); } catch (err) { throw new Error('JSON 格式錯誤：' + (err.message || err)); }
      const r = D.parseBankJSON(obj);
      if (r.questions.length) {
        const map = await uploadDataImages(r.images, say);
        const fix = v => (v && map.has(v) ? map.get(v) : v || '');
        r.questions.forEach(q => { if (q.img) q.img = fix(q.img); if (q.optImg) q.optImg = q.optImg.map(fix); });
      }
      return { questions: r.questions, errors: r.errors, notes: [], name: r.name, subject: r.subject, auto: false };
    }
    const official = isPdf || D.looksOfficial(text);
    const { questions, errors, skipped, figures } = official ? D.parseOfficialBank(text) : D.parseQuestions(text);
    if (questions.length && figures && ex) await attachFigures(questions, ex, say);
    else questions.forEach(q => delete q.fig);
    const notes = skipped ? [skipped.multi && `略過複選題 ${skipped.multi} 題`, skipped.figure && `略過找不到圖的看圖題 ${skipped.figure} 題${isPdf ? '' : '（從 PDF 複製貼上的文字沒有圖，請直接上傳 PDF）'}`].filter(Boolean) : [];
    if (!questions.length && !errors.length && skipped && skipped.multi + skipped.figure) errors.push('都是複選題或沒有圖的看圖題，沒有可匯入的題目');
    return { questions, errors, notes, name: '', subject: '', auto: official };
  }

  // 匯入：可以一次選很多個檔案（JSON、CSV、PDF 都可以混在一起），全部合成一個題庫
  v.querySelector('#newbank').onsubmit = async e => {
    e.preventDefault();
    const form = e.target, f = new FormData(form);
    const files = [...(form.querySelector('input[name="file"]').files || [])].filter(x => x.size);
    const paste = String(f.get('paste') || '');
    const srcs = files.length ? files.map(file => ({ file, label: file.name })) : paste.trim() ? [{ text: paste, label: '貼上的內容' }] : [];
    if (!srcs.length) return toast('請上傳檔案或貼上內容', 'bad');
    const btn = form.querySelector('button');
    busy(btn, async () => {
      const multi = srcs.length > 1;
      const all = [], report = [], seen = new Set(), ids = new Set();
      let name = f.get('name').trim(), subject = f.get('subject').trim(), dup = 0, auto = false;
      for (let i = 0; i < srcs.length; i++) {
        const src = srcs[i];
        const say = t => { btn.textContent = multi ? `(${i + 1}/${srcs.length}) ${t}` : t; };
        let r;
        try { r = await readSource(src, say); }
        catch (err) { if (!multi) return toast(err.message, 'bad'); report.push({ label: src.label, n: 0, errors: [err.message], notes: [] }); continue; }
        let n = 0, d = 0, fg = 0;
        for (const q of r.questions) {
          const key = JSON.stringify([q.text, q.options, q.answer, q.img || '', q.optImg || []]);
          if (seen.has(key)) { dup++; d++; continue; }   // 不同檔案裡一模一樣的題目只留一題
          seen.add(key);
          if (!q.id || ids.has(q.id)) q.id = D.uid('q');
          ids.add(q.id); all.push(q); n++; if (q.img || q.optImg) fg++;
        }
        if (!name && r.name) name = r.name;
        if (!subject && r.subject) subject = r.subject;
        if (r.auto) auto = true;
        report.push({ label: src.label, n, errors: r.errors, notes: d ? [...r.notes, i ? `${d} 題和前面的檔案重複，只留一題` : `檔案裡重複的 ${d} 題只留一題`] : r.notes, figs: fg });
      }
      if (!all.length) {
        const first = report.find(x => x.errors.length);
        return multi ? modal('沒有匯入任何題目', reportHTML(report), { wide: true }) : toast(first?.errors[0] || '沒有可匯入的題目', 'bad');
      }
      if (all.length > 3000) return toast(`一個題庫最多 3000 題（這次共有 ${all.length} 題），請分成幾個題庫匯入`, 'bad');
      if (!name) name = files.length ? files[0].name.replace(/\.[^.]+$/, '') + (multi ? ` 等 ${files.length} 個檔案` : '') : '';
      if (!name) return toast('請輸入題庫名稱', 'bad');
      btn.textContent = '儲存題目…';
      await R.addBank({ name, subject, questions: all });
      const figs = all.filter(q => q.img || q.optImg).length;
      const head = `<p>「${esc(name)}」成功匯入 <b>${all.length}</b> 題${figs ? `，其中 ${figs} 題有圖` : ''}${dup ? `；重複的題目 ${dup} 題只留一題` : ''}。</p>
        ${auto ? `<p class="note">技能檢定題庫沒有難度，星級依題目長短自動分：${[1, 2, 3, 4, 5].map(s => `${s}★ ${all.filter(q => q.star === s).length}`).join('、')}。</p>` : ''}
        ${figs && auto ? '<p class="note">🖼 PDF 的圖是依位置自動對到題目和選項的，請在「檢視」看一下；對錯的可以按「🖼 圖」換掉。</p>' : ''}`;
      const problems = report.some(x => x.errors.length || x.notes.length);
      if (multi || problems || (figs && auto)) modal(report.some(x => x.errors.length) ? '匯入完成（部分題目未匯入）' : '匯入完成', head + (multi || problems ? reportHTML(report) : ''), { wide: multi });
      else toast(`成功匯入 ${all.length} 題${figs ? `（${figs} 題有圖）` : ''}`, 'good');
      form.reset();
      await reload();
    });
  };
  /** 每個檔案的匯入結果 */
  const reportHTML = report => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>檔案</th><th>匯入</th><th>說明</th></tr></thead><tbody>
    ${report.map(x => `<tr><td>${esc(x.label)}</td><td><b>${x.n}</b> 題${x.figs ? `<small>（${x.figs} 題有圖）</small>` : ''}</td><td>${[...x.notes.map(esc), ...(x.errors.length ? [`有 ${x.errors.length} 筆問題：<ul class="errs">${x.errors.slice(0, 100).map(t => `<li>${esc(t)}</li>`).join('')}</ul>`] : [])].join('<br>') || '—'}</td></tr>`).join('')}
    </tbody></table></div>`;

  /** 匯出題庫：JSON（含圖，可以再匯入）或 CSV（用 Excel 開，不含圖） */
  const exportBank = meta => {
    const m = modal(`⬇ 匯出「${esc(meta.name)}」`, `
      <p><b>題庫 JSON</b>：題目、答案、解析和圖全部在一個檔案裡，可以在這個網站（或別的學校）用「匯入題庫」直接匯入。</p>
      <p><b>CSV</b>：可以用 Excel 開來看、修改，再匯入；<b>不含圖</b>，有圖的題目會在「圖」欄註明。</p>
      <div class="row wrap"><button class="btn primary" id="xjson">下載題庫 JSON（含圖）</button><button class="btn ghost" id="xcsv">下載 CSV</button></div>
      <p class="note" id="xprog"></p>`);
    const fileName = ext => `${meta.name.replace(/[\\/:*?"<>|#%]/g, '_')}_${stamp()}.${ext}`;
    const prog = m.el.querySelector('#xprog');
    m.el.querySelector('#xcsv').onclick = e => busy(e.target, async () => {
      const b = await R.getBank(meta.id);
      const figNote = q => [q.img && '題目有圖', ...(q.optImg || []).map((h, k) => h && `選項${'ABCD'[k]}有圖`)].filter(Boolean).join('、');
      D.downloadFile(fileName('csv'), D.toCSV([['題目', '選項A', '選項B', '選項C', '選項D', '答案', '星級', '科目', '解析', '圖'],
        ...b.questions.map(q => [q.text, ...q.options, 'ABCD'[q.answer], q.star, q.subject || '', q.explain || '', figNote(q)])]));
    });
    m.el.querySelector('#xjson').onclick = e => busy(e.target, async () => {
      const b = await R.getBank(meta.id);
      const hs = [...new Set(b.questions.flatMap(q => [q.img, ...(q.optImg || [])]).filter(Boolean))];
      const key = new Map(hs.map((h, i) => [h, '圖' + (i + 1)])), images = {};
      for (let i = 0; i < hs.length; i++) {
        prog.textContent = `下載圖片 ${i + 1}/${hs.length}…`;
        const r = await fetch(imgUrl(hs[i]));
        if (!r.ok) throw new Error(`有一張圖讀不到（${r.status}），請稍後再試`);
        images[key.get(hs[i])] = await blobToDataURL(await r.blob());
      }
      prog.textContent = '';
      const out = {
        format: 'xueba-bank', version: 1,
        '說明': '學霸 XUEBA 題庫檔。在「題庫管理 › 匯入題庫」上傳這個檔案就能匯入（含圖）。完整的格式說明請下載匯入頁的「範例＋格式說明」。',
        name: meta.name, subject: b.subject || meta.subject || '', exportedAt: new Date().toISOString(),
        questions: b.questions.map(q => {
          const x = { text: q.text, options: q.options, answer: 'ABCD'[q.answer], star: q.star, subject: q.subject || '', explain: q.explain || '' };
          if (q.img) x.img = key.get(q.img);
          if (q.optImg && q.optImg.some(Boolean)) x.optImg = q.optImg.map(h => (h ? key.get(h) : ''));
          return x;
        }),
        images,
      };
      D.downloadFile(fileName('json'), JSON.stringify(out, null, 1), 'application/json');
    });
  };

  const openBank = async meta => {
    const m = modal(esc(meta.name), loadingHTML('載入題目…'), { wide: true });
    let b;
    try { b = await R.getBank(meta.id); } catch (err) { m.el.innerHTML = `<p class="empty">${esc(err.message)}</p>`; return; }
    const show = () => {
      const mm = modal(esc(meta.name), `${mine(meta) ? '<p class="note">按「🖼 圖」可以幫題目或選項加圖、換圖。</p>' : ''}${qTableHTML(b.questions, { del: mine(meta), figs: mine(meta) })}`, { wide: true });
      mm.el.onclick = ev => {
        const fq = ev.target.closest('[data-figq]')?.dataset.figq;
        if (fq) return editFigs(meta, b.questions.find(x => x.id === fq), show);
        const qid = ev.target.closest('[data-delq]')?.dataset.delq; if (!qid) return;
        busy(ev.target, async () => { await R.deleteQuestion(meta.id, qid); b.questions = b.questions.filter(x => x.id !== qid); ev.target.closest('tr')?.remove(); meta.count--; });
      };
    };
    show();
  };

  const shareBank = b => {
    const s = sharedOf(b);
    const m = modal(s ? '🔄 更新分享' : '📤 分享到現成練習題庫', `<form id="shf">
      <label>名稱<input name="name" maxlength="60" value="${esc(s?.name || b.name)}" required></label>
      <label>說明（選填）<input name="note" maxlength="200" value="${esc(s?.note || '')}" placeholder="例如 115 年度學科試題，含看圖題"></label>
      <p class="note">分享後，<b>所有學校</b>的老師和註冊組都看得到這個題庫的題目和答案，也能加入自己學校使用（學生看不到）。會顯示你的學校和名字。</p>
      ${s ? '<p class="note">更新後會換成這個題庫現在的題目；已經加入的學校，他們的那一份不會改變。</p>' : '<p class="note">之後題目有修改，再按一次「🔄 更新分享」就會換成最新的題目。</p>'}
      <button class="btn primary">${s ? '更新' : '分享'}</button></form>`);
    const f = m.el.querySelector('#shf');
    f.onsubmit = ev => {
      ev.preventDefault();
      const d = new FormData(f);
      busy(f.querySelector('.btn.primary'), async () => {
        const r = await R.shareBank({ bankId: b.id, name: String(d.get('name')).trim(), note: String(d.get('note')).trim() });
        m.close(); toast(r.updated ? '已更新分享的題目' : '已分享，其他學校現在可以加入這個題庫', 'good'); await reload();
      });
    };
  };

  v.onclick = async e => {
    const pk = e.target.closest('[data-lprev]')?.dataset.lprev;
    if (pk) {
      const { preset, lib } = libOf(pk);
      const m = modal(esc((preset || lib).name), loadingHTML('載入題目…'), { wide: true });
      try {
        const qs = preset ? await presetQuestions(preset) : (await R.getLibrary(lib.id)).questions;
        m.el.innerHTML = `${preset?.official ? '<p class="note">勞動部技能檢定學科測試試題，題目和答案照官方版本；看圖題的圖從試題 PDF 擷取。</p>' : ''}${qTableHTML(qs)}`;
      } catch (err) { m.el.innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
      return;
    }
    const ak = e.target.closest('[data-ladd]')?.dataset.ladd;
    if (ak) {
      const { preset, lib } = libOf(ak);
      const x = preset || lib;
      if (banks.some(b => b.name === x.name) && !(await ask(`全校題庫已經有「${x.name}」，還要再加入一份嗎？`, { ok: '再加入一份' }))) return;
      return busy(e.target, async () => {
        if (preset) await R.addBank({ name: preset.name, subject: preset.subject, questions: await presetQuestions(preset) });
        else await R.copyLibrary(lib.id);
        toast(`已加入「${x.name}」${x.count} 題`, 'good');
        await reload();
      });
    }
    const ui = e.target.closest('[data-unshare]')?.dataset.unshare;
    if (ui !== undefined) {
      const x = library[ui];
      if (!(await ask(`取消分享「${x.name}」？其他學校就看不到了（已經加入的學校不受影響）。`, { ok: '取消分享', danger: true }))) return;
      return busy(e.target, async () => { await R.unshareLibrary(x.id); toast('已取消分享', 'good'); await reload(); });
    }
    const si = e.target.closest('[data-share]')?.dataset.share;
    if (si !== undefined) return shareBank(banks[si]);
    const di = e.target.closest('[data-delbank]')?.dataset.delbank;
    if (di !== undefined) {
      const b = banks[di];
      if (!(await ask(`確定刪除這個題庫？使用這個題庫的教室將不會再出這個題庫的題目。${sharedOf(b) ? '（已分享到現成練習題庫的那一份會保留，要停止分享請在下面按「取消分享」）' : ''}`, { ok: '刪除', danger: true }))) return;
      return busy(e.target, async () => { await R.deleteBank(b.id); await reload(); });
    }
    const xi = e.target.closest('[data-xbank]')?.dataset.xbank;
    if (xi !== undefined) return exportBank(banks[xi]);
    const vi = e.target.closest('[data-vbank]')?.dataset.vbank;
    if (vi !== undefined) return openBank(banks[vi]);
  };
}

// ── 初始密碼：顯示、下載、列印帳號單 ─────────────────────
/** list: [{ username, name, className, studentNo, code }] */
function showCodes(title, list, schoolCode, schoolName) {
  if (!list.length) return toast('沒有需要發的初始密碼（大家都已經設定自己的密碼）', 'good');
  const IMP = '（註冊組匯入的密碼）', pw = x => x.imported ? IMP : x.code;
  const m = modal(title, `
    <p class="note">初始密碼只用在第一次登入，登入後系統會要求改成自己的密碼。忘記時請在「帳號管理」重設。</p>
    ${list.some(x => x.imported) ? '<p class="note">🔑 註冊組匯入的初始密碼只存加密後的結果，系統顯示不出來，請用你匯入時的名單發給學生。</p>' : ''}
    <div class="row wrap"><button class="btn primary" id="cdl">下載 CSV</button><button class="btn ghost" id="cprint">🖨 列印帳號單</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>班級</th><th>姓名</th><th>學校代碼</th><th>帳號</th><th>初始密碼</th></tr></thead><tbody>
    ${list.map(x => `<tr><td>${esc(x.className || '')}</td><td>${esc(x.name)}</td><td><code>${esc(schoolCode)}</code></td><td><code>${esc(x.username)}</code></td><td>${x.imported ? '<span class="dim">註冊組匯入的密碼</span>' : `<code>${esc(x.code)}</code>`}</td></tr>`).join('')}
    </tbody></table></div>`, { wide: true });
  m.el.querySelector('#cdl').onclick = () => D.downloadFile(`學霸_初始密碼_${stamp()}.csv`, D.toCSV([['網址', '學校代碼', '班級', '學號', '姓名', '帳號', '初始密碼'], ...list.map(x => [location.origin, schoolCode, x.className || '', x.studentNo || '', x.name, x.username, pw(x)])]));
  m.el.querySelector('#cprint').onclick = () => {
    const w = window.open('', '_blank');
    if (!w) return toast('瀏覽器擋住了新視窗，請改用「下載 CSV」', 'bad');
    w.document.write(`<!doctype html><meta charset="utf-8"><title>學霸 帳號單</title><style>
      body{font-family:"Noto Sans TC",sans-serif;margin:12mm}.g{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
      .s{border:1px dashed #999;border-radius:6px;padding:4mm 5mm;break-inside:avoid;font-size:11pt;line-height:1.7}
      .s b{font-size:13pt}code{font-size:13pt;font-weight:700;letter-spacing:.08em}.u{color:#666;font-size:9pt}</style>
      <div class="g">${list.map(x => `<div class="s"><b>學霸 XUEBA</b>　${esc(schoolName || '')}<br>${esc(x.className || '')} ${esc(x.name)}<br>
      學校代碼：<code>${esc(schoolCode)}</code><br>帳號：<code>${esc(x.username)}</code><br>初始密碼：${x.imported ? esc(IMP) : `<code>${esc(x.code)}</code>`}<br><span class="u">${esc(location.origin)}　第一次登入後請改成自己的密碼</span></div>`).join('')}</div>`);
    w.document.close(); setTimeout(() => w.print(), 300);
  };
}

// ── 註冊組 ────────────────────────────────────────────────
function viewAdmin(tab) {
  const u = session.get();
  app.innerHTML = `<section class="page"><div id="aview">${loadingHTML()}</div></section>`;
  const v = app.querySelector('#aview');
  page(alive => ({ grades: adminGrades, accounts: adminAccounts, settings: adminSettings, data: adminData }[tab] || adminGrades)(v, u, alive));
}

async function adminGrades(v, u, alive = () => true) {
  const cls = await R.classes();
  if (!alive()) return;
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="gform">
      <h2>📥 匯入段考成績</h2>
      <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
      <label>或從 Excel 複製貼上（含標題列）<textarea name="paste" rows="6" placeholder="學號　姓名　班級　國文　英文　數學　…"></textarea></label>
      <div class="row wrap"><button class="btn primary">匯入／更新</button><a class="btn ghost" href="samples/grades_sample.csv" download>下載範例檔</a></div>
      <p class="note">必要欄位：<b>學號、姓名</b>；其他欄位都當成科目，<b>每班的科目可以不一樣</b>。總分、平均、名次這類欄位會自動略過。</p>
      <p class="note">分數只取數字的部分：<code>58*</code>、<code>＊45</code> 都會讀成數字；<b>空白的格子代表那科沒有分數</b>，不會算進平均。同學號會更新成新成績。</p>
      <p class="note">✅ 匯入時會<b>自動建立學生帳號</b>：帳號是學號，系統產生初始密碼，匯入後可以下載或列印帳號單發給學生。</p>
      <p class="note">「信箱」欄可省略：填了學生的 Gmail，學生就能直接用 Gmail 登入。</p>
      <div id="gprog" class="note"></div>
    </form>
    <div class="panel">
      <div class="sec-head"><h2>🎓 學生數值</h2>
        <div class="row wrap"><select id="gcls"><option value="">選擇班級</option>${cls.map(c => `<option>${esc(c)}</option>`).join('')}</select>
        <input class="search sm" id="sq" placeholder="🔍 輸入學號查詢"></div></div>
      <p class="note">🔒 學生只看得到等級（Lv.1～10），看不到下面的分數和內部數值。數值用的科目在「⚙ 數值設定」更改。</p>
      <div class="tbl-wrap"><table class="tbl" id="stbl"></table></div>
    </div>
  </div>`;
  const tbl = v.querySelector('#stbl');
  let seq = 0;
  const load = async () => {
    const my = ++seq;
    const no = v.querySelector('#sq').value.trim(), c = v.querySelector('#gcls').value;
    if (!no && !c) { tbl.innerHTML = `<tbody><tr><td class="empty">${cls.length ? '請選擇班級或輸入學號' : '還沒有成績資料，請先匯入'}</td></tr></tbody>`; return; }
    tbl.innerHTML = '<tbody><tr><td class="empty">載入中…</td></tr></tbody>';
    let rows;
    try { rows = await R.listStudents(no ? { no } : { className: c }); }
    catch (e) { tbl.innerHTML = `<tbody><tr><td class="empty">${esc(e.message)}</td></tr></tbody>`; return; }
    if (my !== seq) return;
    const subs = [...new Set(rows.flatMap(x => Object.keys(x.scores || {})))];
    const cols = 6 + subs.length;
    tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>班級</th>${subs.map(k => `<th>${esc(k)}</th>`).join('')}<th class="hp">血量</th><th class="atk">攻擊</th><th class="def">防禦</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td>${esc(x.studentNo)}</td><td>${esc(x.name)}${x.fallback.length ? ` <small class="warn-t" title="指定的科目沒有分數，改用所有科目的平均">⚠ ${esc(x.fallback.join('、'))}用全部科目</small>` : ''}</td><td>${esc(x.className)}</td>
      ${subs.map(k => `<td>${x.scores[k] ?? '<span class="dim">—</span>'}</td>`).join('')}
      <td class="hp">${x.hp.toLocaleString()} <small>平均 ${x.hpAvg}・Lv.${x.hpLv}</small></td><td class="atk">${x.atk} <small>Lv.${x.atkLv}</small></td><td class="def">${x.def} <small>平均 ${x.defAvg}・Lv.${x.defLv}</small></td></tr>`).join('') || `<tr><td colspan="${cols}" class="empty">沒有符合的學生</td></tr>`}</tbody>`;
  };
  await load();
  let t = null;
  v.querySelector('#gcls').onchange = () => { v.querySelector('#sq').value = ''; load(); };
  v.querySelector('#sq').oninput = () => { clearTimeout(t); t = setTimeout(load, 500); };
  v.querySelector('#gform').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const file = f.get('file');
    const text = file && file.size ? await readFile(file) : f.get('paste');
    if (!String(text || '').trim()) return toast('請上傳檔案或貼上內容', 'bad');
    const { records, errors } = D.parseGrades(text);
    if (!records.length) return toast(errors[0] || '沒有可匯入的資料', 'bad');
    const prog = v.querySelector('#gprog');
    busy(e.target.querySelector('button'), async () => {
      const r = await R.importGrades(records, (n, tot) => { prog.textContent = `上傳中… ${n} / ${tot}`; });
      prog.textContent = '';
      const errs = [...errors, ...r.errors];
      await adminGrades(v, u);
      if (r.created.length) showCodes(`已匯入 ${r.saved} 人，新建 ${r.created.length} 個學生帳號`, r.created, u.schoolId, u.schoolName);
      if (errs.length) modal('匯入結果', `<p>已匯入 ${r.saved} 人${r.created.length ? `（新帳號的初始密碼可以在「帳號管理」再下載）` : ''}。以下資料未匯入：</p><ul class="errs">${errs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
      else if (!r.created.length) toast(`已更新 ${r.saved} 人的成績`, 'good');
    });
  };
}

/** 帳號表格的操作按鈕（註冊組管老師、學生；超級管理員管註冊組） */
function accountActions(a) {
  return `<div class="row wrap acts">
    <button class="btn ghost sm" data-act="edit" data-id="${esc(a.id)}">編輯</button>
    <button class="btn ghost sm" data-act="reset" data-id="${esc(a.id)}">重設密碼</button>
    ${a.role === 'student' && a.nickname ? `<button class="btn ghost sm" data-act="nick" data-id="${esc(a.id)}">清除暱稱</button>` : ''}
    <button class="btn ghost sm" data-act="${a.disabled ? 'enable' : 'disable'}" data-id="${esc(a.id)}">${a.disabled ? '啟用' : '停用'}</button>
    <button class="btn ghost sm danger-t" data-act="del" data-id="${esc(a.id)}">刪除</button></div>`;
}
const statusHTML = a => a.disabled ? '<span class="tag bad">已停用</span>' : a.hasPassword ? '<span class="tag ok">已設密碼</span>' : a.importedPass ? '<span class="tag">匯入密碼・尚未改密碼</span>' : a.email && a.lastLoginAt ? '<span class="tag ok">Gmail 登入</span>' : '<span class="tag">尚未登入</span>';

/** 綁定帳號操作按鈕；list() 取得目前列表，reload() 重新整理 */
function bindAccountActions(root, list, reload, schoolCode) {
  root.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = list().find(x => x.id === b.dataset.id); if (!a) return;
    const act = b.dataset.act;
    if (act === 'reset') {
      if (!(await ask(`重設「${a.name}」的密碼？舊密碼會失效，所有裝置會被登出。`, { ok: '重設' }))) return;
      return busy(b, async () => { const r = await R.resetAccount(a.id); showCodes('新的初始密碼', [{ ...a, code: r.code }], schoolCode || a.schoolId); reload(); });
    }
    if (act === 'nick') return busy(b, async () => { await R.updateAccount(a.id, { clearNickname: true }); toast('已清除暱稱', 'good'); reload(); });
    if (act === 'disable' || act === 'enable') {
      if (act === 'disable' && !(await ask(`停用「${a.name}」？停用後不能登入，資料會保留。`, { ok: '停用', danger: true }))) return;
      return busy(b, async () => { await R.updateAccount(a.id, { disabled: act === 'disable' }); reload(); });
    }
    if (act === 'del') {
      if (!(await ask(`刪除「${a.name}」的帳號？${a.role === 'student' ? '這位學生的成績也會一起刪除（作答紀錄保留）。' : ''}這個動作無法復原。`, { ok: '刪除', danger: true }))) return;
      return busy(b, async () => { await R.deleteAccount(a.id); toast('已刪除', 'good'); reload(); });
    }
    if (act === 'edit') {
      const m = modal(`編輯「${esc(a.name)}」`, `<form id="ed">
        <label>姓名<input name="name" required value="${esc(a.name)}"></label>
        <label>Gmail（可以用 Gmail 登入；留空表示不綁定）<input name="email" type="email" value="${esc(a.email)}" placeholder="例如 someone@gmail.com"></label>
        <button class="btn primary">儲存</button></form>`);
      const f = m.el.querySelector('#ed');
      f.onsubmit = ev => { ev.preventDefault(); const fd = new FormData(f); busy(f.querySelector('button'), async () => { await R.updateAccount(a.id, { name: fd.get('name'), email: fd.get('email') }); m.close(); toast('已儲存', 'good'); reload(); }); };
    }
  };
}

/** 註冊組匯入學生的初始密碼（學號＋初始密碼），密碼在瀏覽器加密後才上傳 */
function importPasswordsDialog(done) {
  const m = modal('🔑 匯入學生初始密碼', `<form id="pform">
    <p class="note">需要兩欄：<b>學號</b>、<b>初始密碼</b>（例如生日 <code>950312</code>）。學生要先在「成績匯入」建立帳號。</p>
    <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
    <label>或從 Excel 複製貼上（含標題列）<textarea name="paste" rows="6" placeholder="學號　初始密碼"></textarea></label>
    <label class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" name="overwrite" style="width:auto;margin-top:4px"> <span>已經改過自己密碼的學生也換成這組密碼（他們的舊密碼會失效、所有裝置會被登出）</span></label>
    <div class="row wrap"><button class="btn primary">匯入</button><button type="button" class="btn ghost" id="psample">下載範例檔</button></div>
    <p class="note">密碼至少 6 個字，不能和學號一樣。密碼會在這台電腦先加密才上傳，系統之後也顯示不出來，請自己保留名單。</p>
    <p class="note">學生用這組密碼第一次登入後，系統一樣會要求改成自己的密碼。忘記時用「重設密碼」會改回系統產生的初始密碼。</p>
    <div id="pprog" class="note"></div></form>`);
  const f = m.el.querySelector('#pform');
  m.el.querySelector('#psample').onclick = () => D.downloadFile('學霸_初始密碼範例.csv', D.toCSV([['學號', '姓名', '初始密碼'], ['11201', '陳冠宇', '950312'], ['11202', '林欣妤', '951105']]));
  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f), file = fd.get('file');
    const text = file && file.size ? await readFile(file) : fd.get('paste');
    if (!String(text || '').trim()) return toast('請上傳檔案或貼上內容', 'bad');
    const { records, errors } = D.parsePasswords(text);
    if (!records.length) return toast(errors[0] || '沒有可匯入的資料', 'bad');
    const overwrite = !!fd.get('overwrite');
    if (overwrite && !(await ask(`確定要連已經改過密碼的學生也一起換掉？他們會被登出，要用這組密碼重新登入。`, { ok: '確定', danger: true }))) return;
    const prog = m.el.querySelector('#pprog');
    busy(f.querySelector('button'), async () => {
      const r = await R.importInitPasswords(records, overwrite, (n, tot, what) => { prog.textContent = `${what}… ${n} / ${tot}`; });
      const errs = [...errors, ...r.errors];
      m.close(); done && done();
      const skip = r.skipped.length ? `<p>${r.skipped.length} 位學生已經改過自己的密碼，沒有更換：${esc(r.skipped.slice(0, 30).join('、'))}${r.skipped.length > 30 ? ' …' : ''}</p>` : '';
      if (errs.length || skip) modal('匯入結果', `<p>已設定 ${r.saved} 位學生的初始密碼。</p>${skip}${errs.length ? `<p>以下資料未匯入：</p><ul class="errs">${errs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`);
      else toast(`已設定 ${r.saved} 位學生的初始密碼`, 'good');
    });
  };
}

/** 註冊組匯入老師帳號（可以一起匯入初始密碼；只填帳號＋初始密碼 = 幫已經有的老師換初始密碼） */
function importTeachersDialog(u, done) {
  const m = modal('📥 匯入老師帳號／初始密碼', `<form id="tiform">
    <p class="note">欄位：<b>帳號</b>（必要，小寫英文、數字）、<b>姓名</b>（新老師必要）、<b>Gmail</b>（選填）、<b>初始密碼</b>（選填）。</p>
    <p class="note">・新的帳號會建立老師帳號；初始密碼空白時，由系統產生，匯入後可以下載或列印帳號單。<br>・已經有的帳號會更新姓名、Gmail；有填初始密碼就換成這組密碼。<br>・只要幫老師設定初始密碼，填「帳號、初始密碼」兩欄就可以。</p>
    <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
    <label>或從 Excel 複製貼上（含標題列）<textarea name="paste" rows="6" placeholder="帳號　姓名　Gmail　初始密碼"></textarea></label>
    <label class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" name="overwrite" style="width:auto;margin-top:4px"> <span>已經改過自己密碼的老師也換成匯入的初始密碼（他們的舊密碼會失效、所有裝置會被登出）</span></label>
    <div class="row wrap"><button class="btn primary">匯入</button><button type="button" class="btn ghost" id="tisample">下載範例檔</button></div>
    <p class="note">密碼至少 6 個字，不能和帳號一樣。密碼會在這台電腦先加密才上傳，系統之後也顯示不出來，請自己保留名單。老師用初始密碼第一次登入後，系統會要求改成自己的密碼。</p>
    <div id="tiprog" class="note"></div></form>`);
  const f = m.el.querySelector('#tiform');
  m.el.querySelector('#tisample').onclick = () => D.downloadFile('學霸_老師帳號範例.csv', D.toCSV([['帳號', '姓名', 'Gmail', '初始密碼'], ['wang', '王小明', 'wang@gmail.com', 'Wang2026'], ['lin', '林美華', '', 'lin-0312'], ['chen', '陳志強', '', '']]));
  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f), file = fd.get('file');
    const text = file && file.size ? await readFile(file) : fd.get('paste');
    if (!String(text || '').trim()) return toast('請上傳檔案或貼上內容', 'bad');
    const { records, errors } = D.parseTeachers(text);
    if (!records.length) return toast(errors[0] || '沒有可匯入的資料', 'bad');
    const overwrite = !!fd.get('overwrite');
    if (overwrite && !(await ask('確定要連已經改過密碼的老師也一起換掉？他們會被登出，要用新的初始密碼重新登入。', { ok: '確定', danger: true }))) return;
    const prog = m.el.querySelector('#tiprog');
    busy(f.querySelector('button'), async () => {
      const r = await R.importTeachers(records, overwrite, (n, tot, what) => { prog.textContent = `${what}… ${n} / ${tot}`; });
      const errs = [...errors, ...r.errors];
      m.close(); await done();
      const sum = [r.created.length && `新增 ${r.created.length} 位老師`, r.updated && `更新 ${r.updated} 位老師的資料`, r.passSet && `設定 ${r.passSet} 位老師的初始密碼`].filter(Boolean).join('、') || '沒有資料需要變更';
      const withCode = r.created.filter(x => !x.imported);
      if (withCode.length) showCodes(`${sum}；以下是系統產生的初始密碼`, withCode, u.schoolId, u.schoolName);
      const skip = r.skipped.length ? `<p>${r.skipped.length} 位老師已經改過自己的密碼，沒有更換：${esc(r.skipped.slice(0, 30).join('、'))}${r.skipped.length > 30 ? ' …' : ''}</p>` : '';
      const more = `${skip}${errs.length ? `<p>以下資料未匯入：</p><ul class="errs">${errs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
      if (withCode.length) { if (more) document.querySelector('#modal-root .m-body')?.insertAdjacentHTML('afterbegin', `<div class="panel warnbox">${more}</div>`); }   // 帳號單和匯入結果放在同一個視窗
      else if (more) modal('匯入結果', `<p>${sum}。</p>${more}`);
      else toast(sum, 'good');
    });
  };
}

async function adminAccounts(v, u, alive = () => true) {
  const cls = await R.classes();
  if (!alive()) return;
  v.innerHTML = `
  <div class="page-tabs sub"><button class="on" data-sub="teacher">👩‍🏫 老師</button><button data-sub="student">🎓 學生</button></div>
  <div id="accv"></div>`;
  const box = v.querySelector('#accv');
  const show = sub => {
    v.querySelectorAll('[data-sub]').forEach(b => b.classList.toggle('on', b.dataset.sub === sub));
    (sub === 'student' ? studentsPane : teachersPane)();
  };
  v.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => show(b.dataset.sub));

  async function teachersPane() {
    box.innerHTML = loadingHTML();
    const list = await R.listAccounts({ role: 'teacher' });
    box.innerHTML = `
    <div class="room-grid">
      <form class="panel" id="tform"><h2>➕ 新增老師帳號</h2>
        <label>帳號（小寫英文、數字）<input name="username" required placeholder="例如 wang" autocapitalize="off" spellcheck="false"></label>
        <label>姓名<input name="name" required placeholder="例如 王老師"></label>
        <label>Gmail（選填，填了就能用 Gmail 登入）<input name="email" type="email" placeholder="例如 wang@gmail.com"></label>
        <button class="btn primary">新增</button>
        <p class="note">新增後會產生初始密碼，老師第一次登入時要改成自己的密碼。</p>
      </form>
      <div class="panel"><div class="sec-head"><h2>👩‍🏫 老師帳號（${list.length}）</h2><div class="row wrap"><button class="btn ghost sm" id="timport">📥 匯入老師帳號／初始密碼</button><button class="btn ghost sm" id="tcodes">下載未登入老師的初始密碼</button></div></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>帳號</th><th>姓名</th><th>Gmail</th><th>狀態</th><th>最後登入</th><th></th></tr></thead><tbody>
        ${list.map(a => `<tr><td><code>${esc(a.username)}</code></td><td>${esc(a.name)}</td><td>${esc(a.email || '—')}</td><td>${statusHTML(a)}</td><td>${fmtTime(a.lastLoginAt)}</td><td>${accountActions(a)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">還沒有老師帳號</td></tr>'}
        </tbody></table></div></div>
    </div>`;
    const f = box.querySelector('#tform');
    f.onsubmit = e => {
      e.preventDefault(); const fd = new FormData(f);
      busy(f.querySelector('button'), async () => {
        const a = await R.addTeacher({ username: String(fd.get('username')).trim(), name: fd.get('name'), email: fd.get('email') });
        await teachersPane();
        showCodes('老師帳號已建立', [a], u.schoolId, u.schoolName);
      });
    };
    box.querySelector('#timport').onclick = () => importTeachersDialog(u, teachersPane);
    box.querySelector('#tcodes').onclick = e => busy(e.target, async () => showCodes('未登入老師的初始密碼', await R.initialCodes({}), u.schoolId, u.schoolName));
    bindAccountActions(box.querySelector('.tbl'), () => list, teachersPane, u.schoolId);
  }

  async function studentsPane() {
    box.innerHTML = `
    <div class="panel">
      <div class="sec-head"><h2>🎓 學生帳號</h2>
        <div class="row wrap"><select id="acls"><option value="">全校學生</option>${cls.map(c => `<option>${esc(c)}</option>`).join('')}</select>
          <input class="search sm" id="ano" placeholder="🔍 輸入學號查詢">
          <button class="btn ghost sm" id="scodes" disabled>下載／列印本班初始密碼</button>
          <button class="btn ghost sm" id="spass">🔑 匯入初始密碼</button></div></div>
      <p class="note">學生帳號在「成績匯入」時自動建立（帳號 = 學號）。刪除學生帳號會一起刪除成績。</p>
      <p class="note" id="scount"></p>
      <div class="tbl-wrap"><table class="tbl" id="atbl"></table></div>
    </div>`;
    let list = [], seq = 0;
    const tbl = box.querySelector('#atbl');
    const load = async () => {
      const my = ++seq;
      const no = box.querySelector('#ano').value.trim(), c = box.querySelector('#acls').value;
      box.querySelector('#scodes').disabled = !c;
      tbl.innerHTML = '<tbody><tr><td class="empty">載入中…</td></tr></tbody>';
      try { list = await R.listAccounts(no ? { role: 'student', no } : c ? { role: 'student', className: c } : { role: 'student' }); }
      catch (e) { tbl.innerHTML = `<tbody><tr><td class="empty">${esc(e.message)}</td></tr></tbody>`; return; }
      if (my !== seq) return;
      tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>暱稱</th><th>班級</th><th>Gmail</th><th>狀態</th><th>最後登入</th><th></th></tr></thead><tbody>
      ${list.map(a => `<tr><td>${esc(a.studentNo)}</td><td><div class="who">${avatarHTML(a.name, 'xs', a.photo)}${esc(a.name)}</div></td><td>${esc(a.nickname || '—')}</td><td>${esc(a.className)}</td><td>${esc(a.email || '—')}</td><td>${statusHTML(a)}</td><td>${fmtTime(a.lastLoginAt)}</td><td>${accountActions(a)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">沒有符合的學生</td></tr>'}</tbody>`;
      box.querySelector('#scount').textContent = list.length ? `共 ${list.length} 位學生` : '';
    };
    let t = null;
    box.querySelector('#acls').onchange = () => { box.querySelector('#ano').value = ''; load(); };
    box.querySelector('#ano').oninput = () => { clearTimeout(t); t = setTimeout(load, 500); };
    box.querySelector('#scodes').onclick = e => busy(e.target, async () => showCodes(`${box.querySelector('#acls').value} 初始密碼（尚未改密碼的學生）`, await R.initialCodes({ className: box.querySelector('#acls').value }), u.schoolId, u.schoolName));
    box.querySelector('#spass').onclick = () => importPasswordsDialog(load);
    bindAccountActions(tbl, () => list, load, u.schoolId);
    await load();
  }
  await teachersPane();
}

/** 科目名稱比對（和伺服器一樣）：去空白括號；國語文＝國文、英語文＝英文 */
const normSubj = x => { const k = String(x ?? '').replace(/[\s　()（）［］\[\]]/g, '').trim(); return /^國語文?$/.test(k) ? '國文' : /^英語文?$/.test(k) ? '英文' : k; };
/** 數值科目用到的科目清單：學校匯入過的科目優先（用學校成績單上的名稱）+ 預設 + 已經選的，同一科只出現一次 */
function subjectUniverse(s, extra = []) {
  const seen = new Set(), out = [];
  for (const x of [...(s.subjects || []), '國文', '英文', '數學', ...(s.atkSubjects || []), ...(s.defSubjects || []), ...(s.hpSubjects || []), ...extra]) {
    const k = String(x || '').trim(), n = normSubj(k); if (!k || seen.has(n)) continue; seen.add(n); out.push(k);
  }
  return out;
}
/** 三組科目勾選（攻擊、防禦、血量）＋ 新增科目 */
function subjectPickerHTML(all, f) {
  const group = (key, title, note) => `<div class="subj-group" data-key="${key}"><div class="field-label">${title}</div>
    <div class="subj-pick">${all.map(k => `<label class="chip-check"><input type="checkbox" name="${key}" value="${esc(k)}" ${(f[key] || []).some(x => normSubj(x) === normSubj(k)) ? 'checked' : ''}><span>${esc(k)}</span></label>`).join('')}</div>
    ${note ? `<p class="note">${note}</p>` : ''}</div>`;
  return `${group('atkSubjects', '⚔ 攻擊力 = 勾選科目的平均')}
    ${group('defSubjects', '🛡 防禦力 = 勾選科目的平均 × 防禦倍數')}
    ${group('hpSubjects', '❤ 血量 = 勾選科目的平均 × 血量倍數', '血量都不勾 = 用學生<b>所有有分數的科目</b>（預設）。')}
    <div class="row wrap add-subj"><input class="sm" placeholder="還沒匯入過的科目，例如 物理" maxlength="20"><button type="button" class="btn ghost sm">＋ 加入科目</button></div>
    <p class="note">平均只算學生<b>有分數</b>的科目：勾幾科、他有幾科有分數就除以幾。勾選的科目學生都沒有分數時，改用他所有科目的平均。</p>`;
}
function bindSubjectPicker(root) {
  const add = root.querySelector('.add-subj');
  if (!add) return;
  add.querySelector('button').onclick = () => {
    const inp = add.querySelector('input'), k = inp.value.trim().slice(0, 20);
    if (!k) return;
    root.querySelectorAll('.subj-group').forEach(g => {
      if ([...g.querySelectorAll('input')].some(x => normSubj(x.value) === normSubj(k))) return;
      const l = document.createElement('label'); l.className = 'chip-check';
      l.innerHTML = `<input type="checkbox" name="${g.dataset.key}" value="${esc(k)}"><span>${esc(k)}</span>`;
      g.querySelector('.subj-pick').appendChild(l);
    });
    inp.value = '';
  };
}
const pickedSubjects = (root, key) => [...root.querySelectorAll(`input[name="${key}"]:checked`)].map(x => x.value);

async function adminSettings(v, u, alive = () => true) {
  const s = await R.settings(true);
  if (!alive()) return;
  v.innerHTML = `
  <form class="panel narrow" id="sform">
    <h2>⚙ 數值設定</h2>
    <p class="note">🔒 這頁的公式只有老師、註冊組看得到，學生只看到等級（Lv.1～10）。這裡是全校的預設，老師可以在自己的教室另外指定科目。</p>
    ${subjectPickerHTML(subjectUniverse(s), s)}
    <div class="formula"><b>❤ 血量倍數</b>平均 ×<input type="number" step="0.1" min="0.1" name="hpMul" value="${s.hpMul}"></div>
    <div class="formula"><b>🛡 防禦倍數</b>平均 ×<input type="number" step="0.1" min="0" name="defMul" value="${s.defMul}"></div>
    <div class="formula sub">傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級</div>
    <hr>
    <div class="formula"><b>預設手牌</b><input type="number" name="handSize" min="1" max="12" value="${s.handSize}"> 張</div>
    <div class="formula"><b>技能影響後最少</b><input type="number" name="handMin" min="1" max="12" value="${s.handMin}"> 張，<b>最多</b><input type="number" name="handMax" min="1" max="15" value="${s.handMax}"> 張</div>
    <div class="formula"><b>回合結束看答案</b><input type="number" name="revealSeconds" min="0" max="30" value="${s.revealSeconds}"> 秒</div>
    <div class="formula"><b>每回合時間</b><input type="number" name="turnSeconds" min="10" max="300" value="${s.turnSeconds}"> 秒</div>
    <div class="formula"><b>對手先結束後，最多再</b><input type="number" name="lastCallSeconds" min="10" max="300" value="${s.lastCallSeconds ?? 60}"> 秒</div>
    <div class="formula sub">雙方同時作答：一方先按「回合結束」，另一方剩下的時間縮成這個秒數（本來剩的比較少就不變）。</div>
    <p class="note">修改後，新開始的對戰才會套用。</p>
    <div class="row"><button class="btn primary">儲存</button><button type="button" class="btn ghost" id="sreset">恢復預設</button></div>
  </form>`;
  const f = v.querySelector('#sform');
  bindSubjectPicker(f);
  f.onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(f), n = k => Number(fd.get(k));
    const ns = { hpMul: n('hpMul'), defMul: n('defMul'), handSize: n('handSize'), handMin: n('handMin'), handMax: n('handMax'), turnSeconds: n('turnSeconds'), lastCallSeconds: n('lastCallSeconds'), revealSeconds: n('revealSeconds'),
      atkSubjects: pickedSubjects(f, 'atkSubjects'), defSubjects: pickedSubjects(f, 'defSubjects'), hpSubjects: pickedSubjects(f, 'hpSubjects'),
      subjects: subjectUniverse(s, [...f.querySelectorAll('.subj-group[data-key="atkSubjects"] input')].map(x => x.value)) };
    if (!ns.atkSubjects.length) return toast('請至少勾選一個攻擊力科目', 'bad');
    if (!ns.defSubjects.length) return toast('請至少勾選一個防禦力科目', 'bad');
    if (ns.handMin > ns.handSize || ns.handSize > ns.handMax) return toast('需符合：最少 ≤ 預設 ≤ 最多', 'bad');
    busy(f.querySelector('.btn.primary'), async () => { await R.saveSettings(ns); toast('已儲存', 'good'); });
  };
  v.querySelector('#sreset').onclick = e => busy(e.target, async () => {
    await R.saveSettings(await R.defaultSettings());
    toast('已恢復預設', 'good'); await adminSettings(v, u);
  });
}

async function adminData(v) {
  v.innerHTML = `
  <div class="panel narrow">
    <h2>💾 資料備份</h2>
    <p>資料存在雲端資料庫，所有裝置共用。建議每次段考後下載一份備份。備份只包含你們學校的資料，不含任何密碼。</p>
    <div class="row wrap">
      <button class="btn primary" id="exp">下載備份（JSON）</button>
      <button class="btn ghost" id="expb">備份含最近一年的對戰紀錄</button>
    </div>
    <p class="note">D1 資料庫每天免費讀取 500 萬列，備份全校資料大約讀取幾千到幾萬列，不用擔心。</p>
  </div>`;
  v.querySelector('#exp').onclick = e => busy(e.target, async () => D.downloadFile(`xueba-backup-${stamp()}.json`, JSON.stringify(await R.exportCloud(false), null, 1), 'application/json'));
  v.querySelector('#expb').onclick = e => busy(e.target, async () => D.downloadFile(`xueba-backup-with-battles-${stamp()}.json`, JSON.stringify(await R.exportCloud(true), null, 1), 'application/json'));
}

// ── 超級管理員：學校與註冊組 ──────────────────────────────
function viewSuper() {
  app.innerHTML = loadingHTML();
  page(async alive => {
    const schools = await R.listSchools();
    if (!alive()) return;
    app.innerHTML = `
    <section class="page">
      <div id="usage-alert"></div>
      <div class="room-grid">
        <form class="panel" id="newschool">
          <h2>🏫 新增學校</h2>
          <label>學校代碼（小寫英文、數字，登入時要輸入）<input name="code" required maxlength="16" placeholder="例如 tpvs" autocapitalize="off" spellcheck="false"></label>
          <label>學校名稱<input name="name" required placeholder="例如 臺北市立○○高工"></label>
          <hr>
          <div class="field-label">註冊組長帳號</div>
          <label>帳號<input name="regUsername" required value="admin" autocapitalize="off" spellcheck="false"></label>
          <label>姓名<input name="regName" required placeholder="例如 陳組長"></label>
          <label>Gmail（選填）<input name="regEmail" type="email"></label>
          <button class="btn primary">建立學校與註冊組帳號</button>
          <p class="note">建立後會顯示註冊組的初始密碼，請交給該校註冊組長。註冊組長可以管理他們學校所有老師與學生的帳號。</p>
        </form>
        <div class="panel">
          <h2>🏫 學校列表（${schools.length}）</h2>
          <div class="school-list">${schools.map(s => `
            <div class="school ${s.disabled ? 'off' : ''}">
              <div class="sec-head"><div><b>${esc(s.name)}</b> <code>${esc(s.code)}</code> ${s.disabled ? '<span class="tag bad">已停用</span>' : ''}</div>
                <div class="row wrap"><button class="btn ghost sm" data-sact="rename" data-code="${esc(s.code)}">改名</button>
                <button class="btn ghost sm" data-sact="addreg" data-code="${esc(s.code)}">＋ 註冊組帳號</button>
                <button class="btn ghost sm" data-sact="${s.disabled ? 'enable' : 'disable'}" data-code="${esc(s.code)}">${s.disabled ? '啟用學校' : '停用學校'}</button></div></div>
              <div class="tbl-wrap"><table class="tbl"><tbody>${s.registrars.map(a => `<tr><td><code>${esc(a.username)}</code></td><td>${esc(a.name)}</td><td>${esc(a.email || '')}</td><td>${statusHTML(a)}</td><td>${fmtTime(a.lastLoginAt)}</td><td>${accountActions(a)}</td></tr>`).join('') || '<tr><td class="empty">還沒有註冊組帳號</td></tr>'}</tbody></table></div>
            </div>`).join('') || '<p class="empty">還沒有學校</p>'}</div>
        </div>
      </div>
    </section>`;
    const f = app.querySelector('#newschool');
    f.onsubmit = e => {
      e.preventDefault(); const fd = new FormData(f);
      const o = Object.fromEntries(['code', 'name', 'regUsername', 'regName', 'regEmail'].map(k => [k, String(fd.get(k) || '').trim()]));
      busy(f.querySelector('button'), async () => {
        const r = await R.addSchool(o);
        viewSuper();
        if (r.registrar) showCodes(`「${o.name}」已建立，註冊組帳號如下`, [r.registrar], o.code.toLowerCase(), o.name);
      });
    };
    usageAlert(app.querySelector('#usage-alert'));
    const allRegs = schools.flatMap(s => s.registrars);
    bindAccountActions(app.querySelector('.school-list'), () => allRegs, viewSuper);
    app.querySelector('.school-list').addEventListener('click', async e => {
      const b = e.target.closest('[data-sact]'); if (!b) return;
      const s = schools.find(x => x.code === b.dataset.code);
      const act = b.dataset.sact;
      if (act === 'disable' || act === 'enable') {
        if (act === 'disable' && !(await ask(`停用「${s.name}」？該校所有帳號都不能登入，資料會保留。`, { ok: '停用', danger: true }))) return;
        return busy(b, async () => { await R.updateSchool(s.code, { disabled: act === 'disable' }); viewSuper(); });
      }
      if (act === 'rename') {
        const m = modal('學校改名', `<form id="rn"><label>學校名稱<input name="name" required value="${esc(s.name)}"></label><button class="btn primary">儲存</button></form>`);
        const rf = m.el.querySelector('#rn');
        rf.onsubmit = ev => { ev.preventDefault(); busy(rf.querySelector('button'), async () => { await R.updateSchool(s.code, { name: new FormData(rf).get('name') }); m.close(); viewSuper(); }); };
      }
      if (act === 'addreg') {
        const m = modal(`新增「${esc(s.name)}」註冊組帳號`, `<form id="ar">
          <label>帳號<input name="username" required autocapitalize="off" spellcheck="false"></label>
          <label>姓名<input name="name" required></label>
          <label>Gmail（選填）<input name="email" type="email"></label>
          <button class="btn primary">新增</button></form>`);
        const af = m.el.querySelector('#ar');
        af.onsubmit = ev => {
          ev.preventDefault(); const fd = new FormData(af);
          busy(af.querySelector('button'), async () => {
            const a = await R.addRegistrar(s.code, { username: String(fd.get('username')).trim(), name: fd.get('name'), email: fd.get('email') });
            m.close(); viewSuper(); showCodes('註冊組帳號已建立', [a], s.code, s.name);
          });
        };
      }
    });
  });
}

// ── 用量提醒（超級管理員）──────────────────────────────────
const fmtNum = n => n == null ? '—' : Math.round(n).toLocaleString('zh-TW');
const fmtBytes = n => n == null ? '—' : n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : (n / 1e3).toFixed(0) + ' KB';
const fmtUsed = (it, v) => v == null ? '—' : it.unit === 'bytes' ? fmtBytes(v) : fmtNum(v) + ' ' + it.unit;
const LEVEL = { ok: ['ok', '正常'], warn: ['warn', '注意'], bad: ['bad', '快到上限'], unknown: ['', '沒有資料'] };
const COL_NAME = { battles: '對戰紀錄', logs: '登入／進教室紀錄', sessions: '登入憑證', images: '題目的圖', bankSecrets: '題庫題目', banks: '題庫摘要', librarySecrets: '分享題庫題目', library: '分享題庫摘要', accounts: '帳號', grades: '成績', studentStats: '學生累計成績', mastery: '熟練度', rooms: '教室', schools: '學校', logins: '登入名稱', emails: 'Gmail 綁定', settings: '設定' };

/** 需要提醒的項目（給學校管理頁上方的提示條用） */
function usageWarnings(u) {
  const out = u.items.filter(x => x.level === 'warn' || x.level === 'bad').map(x => ({ level: x.level, text: `${x.label}已用 ${x.pct}%${x.soft ? '（超過內含量會開始計費）' : ''}` }));
  const d = u.forecast?.daysLeft;
  if (d != null && d < 60) out.push({ level: d < 14 ? 'bad' : 'warn', text: `照最近的成長速度，資料庫大約 ${d} 天後會滿` });
  const at = u.snapshot?.at;
  if (!at || Date.now() - at > 2 * 86400000) out.push({ level: 'warn', text: at ? '每天的自動清理已經超過兩天沒有執行' : '還沒有執行過自動清理（部署後第一個凌晨會自動執行，也可以到「用量」頁按「立即清理」）' });
  return out;
}
async function usageAlert(box) {
  try {
    const u = await R.opsUsage();
    const w = usageWarnings(u);
    if (!w.length || !box.isConnected) return;
    const bad = w.some(x => x.level === 'bad');
    box.innerHTML = `<div class="usage-banner ${bad ? 'bad' : 'warn'}"><b>${bad ? '⚠ 用量快到上限' : '⚠ 用量提醒'}</b><ul>${w.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul><a class="btn ghost sm" href="#/usage">查看用量</a></div>`;
  } catch { }
}

function viewUsage() {
  app.innerHTML = loadingHTML('向 Cloudflare 查詢用量…');
  page(async alive => {
    const u = await R.opsUsage();
    if (!alive()) return;
    const snap = u.snapshot, cf = u.cf, w = usageWarnings(u);
    const daily = u.period === 'day';
    const bar = x => x.pct == null ? '<div class="ubar"><i style="width:0"></i></div>' : `<div class="ubar ${x.level}"><i style="width:${Math.min(100, x.pct)}%"></i></div>`;
    const cols = snap ? Object.entries(snap.cols || {}).sort((a, b) => b[1].bytes - a[1].bytes) : [];
    const lc = snap?.lastCleanup;
    const f = u.forecast || {};
    app.innerHTML = `
    <section class="page">
      ${w.length ? `<div class="usage-banner ${w.some(x => x.level === 'bad') ? 'bad' : 'warn'}"><b>需要注意</b><ul>${w.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : '<div class="usage-banner ok"><b>✓ 目前各項用量都正常</b></div>'}
      <div class="panel">
        <div class="sec-head"><h2>📈 Cloudflare 用量（${esc(u.plans[u.cfg.plan])}，${daily ? '今天' : '這個月'}）</h2><button class="btn ghost sm" id="u-reload">重新整理</button></div>
        <p class="note">${daily ? '免費方案的每日額度在台灣時間每天早上 8 點重置。用完之後，當天剩下的時間網站會連不上資料庫。' : '付費方案沒有每日上限；超過每月內含量的部分，Cloudflare 會向綁定的付款方式按用量收費。'}70% 以上顯示「注意」，90% 以上顯示「快到上限」。</p>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>項目</th><th>已使用</th><th>${daily ? '每日上限' : '上限／每月內含量'}</th><th style="min-width:140px">比例</th><th>狀態</th></tr></thead><tbody>
        ${u.items.map(x => `<tr><td>${esc(x.label)}${x.note ? `<div class="note">${esc(x.note)}</div>` : ''}</td><td>${fmtUsed(x, x.used)}</td><td>${fmtUsed(x, x.limit)}${x.soft ? '<div class="note">內含量</div>' : ''}</td><td>${bar(x)}${x.pct == null ? '' : `<small>${x.pct}%</small>`}</td><td><span class="tag ${LEVEL[x.level][0]}">${LEVEL[x.level][1]}</span></td></tr>`).join('')}
        </tbody></table></div>
        ${!cf.configured ? `<p class="note">目前只看得到資料庫大小。要看每天的讀寫量和請求數，請在 Cloudflare 網頁（Workers & Pages › xueba › 設定 › 變數和機密）加上變數 <code>CF_ACCOUNT_ID</code>（帳戶 ID）和秘密 <code>CF_API_TOKEN</code>（API 權杖，權限只要「帳戶分析：讀取」）。步驟見架設說明。</p>` : ''}
        ${cf.configured && Object.keys(cf.errors || {}).length ? `<p class="note">有些項目查不到：${Object.values(cf.errors).map(esc).join('；')}。請確認 API 權杖有「帳戶分析：讀取」權限、帳戶 ID 正確。</p>` : ''}
        ${f.perDay != null ? `<p class="note">最近資料庫每天大約${f.perDay >= 0 ? '增加' : '減少'} ${fmtBytes(Math.abs(f.perDay))}${f.daysLeft != null ? `，照這個速度大約 <b>${f.daysLeft} 天</b>後會到上限` : ''}。</p>` : ''}
      </div>
      <div class="room-grid">
        <form class="panel" id="ops">
          <h2>⚙ 方案與自動清理</h2>
          <label>目前的 Cloudflare 方案（用來判斷上限）<select name="plan">${Object.entries(u.plans).map(([k, v]) => `<option value="${k}" ${k === u.cfg.plan ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
          <label>對戰紀錄保存天數（30～730）<input name="battleDays" type="number" min="30" max="730" value="${u.cfg.battleDays}"></label>
          <label>登入、進教室紀錄保存天數（30～730）<input name="logDays" type="number" min="30" max="730" value="${u.cfg.logDays}"></label>
          <button class="btn primary">儲存</button>
          <p class="note">每天台灣時間凌晨 3:17 自動清掉超過保存天數的紀錄，還有過期的登入憑證。學生的累計成績和題目熟練度另外存，不會被清掉；學習分析只看得到保存天數以內的對戰明細。<br>為了不一次用掉太多寫入額度，每天每種紀錄最多清 1,000 筆，舊資料很多時會分幾天清完。清掉後空出來的空間會先拿來放新資料，資料庫大小不一定馬上變小，但不會再一直長大。</p>
        </form>
        <div class="panel">
          <div class="sec-head"><h2>🧹 資料庫內容</h2><button class="btn ghost sm" id="u-clean">立即清理並重新計算</button></div>
          <p class="note">${snap ? `上次計算：${fmtTime(snap.at)}　資料庫大小：<b>${fmtBytes(snap.dbBytes)}</b>` : '還沒有計算過。部署後第一個凌晨會自動執行，也可以按右上角的按鈕。'}</p>
          ${lc ? `<p class="note">上次清理：${fmtTime(lc.at)}，清掉對戰紀錄 ${fmtNum(lc.battles)} 筆、登入／進教室紀錄 ${fmtNum(lc.logs)} 筆、過期登入 ${fmtNum(lc.sessions)} 筆${lc.more ? '（還有舊資料，明天會繼續清）' : ''}。</p>` : ''}
          ${cols.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>資料</th><th>筆數</th><th>大小</th></tr></thead><tbody>${cols.map(([k, v]) => `<tr><td>${esc(COL_NAME[k] || k)}</td><td>${fmtNum(v.n)}</td><td>${fmtBytes(v.bytes)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
      </div>
    </section>`;
    app.querySelector('#u-reload').onclick = () => viewUsage();
    const of = app.querySelector('#ops');
    of.onsubmit = e => {
      e.preventDefault(); const fd = new FormData(of);
      busy(of.querySelector('button'), async () => { await R.saveOps({ plan: fd.get('plan'), battleDays: Number(fd.get('battleDays')), logDays: Number(fd.get('logDays')) }); toast('已儲存', 'good'); viewUsage(); });
    };
    app.querySelector('#u-clean').onclick = async e => {
      if (!(await ask(`現在清掉超過保存天數的紀錄（對戰 ${u.cfg.battleDays} 天、登入 ${u.cfg.logDays} 天）並重新計算資料庫大小？清掉的紀錄無法復原。`, { ok: '清理' }))) return;
      busy(e.target, async () => {
        const r = await R.runCleanup(); const c = r.snapshot.lastCleanup;
        toast(`已清掉對戰紀錄 ${c.battles} 筆、登入紀錄 ${c.logs} 筆、過期登入 ${c.sessions} 筆`, 'good');
        viewUsage();
      });
    };
  });
}

// ── 學習分析 ──────────────────────────────────────────────
function viewAnalyticsPage() {
  const u = session.get();
  app.innerHTML = loadingHTML();
  page(async alive => {
    const [classes, rooms] = await Promise.all([R.classes(), R.staffRooms(u)]);
    if (!alive()) return;
    app.innerHTML = `
    <section class="page">
      <div class="panel">
        <div class="sec-head"><h2>📊 學習分析</h2>
          <div class="row wrap">
            <select id="fclass"><option value="">全校</option>${classes.map(c => `<option>${esc(c)}</option>`).join('')}</select>
            <select id="froom"><option value="">全部教室</option>${rooms.map(r => `<option value="${esc(r.code)}">${esc(r.name)}（#${esc(r.code)}）</option>`).join('')}</select>
            <select id="fdays">${[[7, '最近 7 天'], [30, '最近 30 天'], [90, '最近 90 天'], [365, '最近一年']].map(([d, t]) => `<option value="${d}" ${d === 30 ? 'selected' : ''}>${t}</option>`).join('')}</select>
            <button class="btn ghost sm" id="expsum">匯出學生總表 CSV</button>
            <button class="btn ghost sm" id="explog">匯出作答明細 CSV</button>
          </div>
        </div>
        <div id="abody"></div>
        <p class="note">點學生那一列可看完整作答紀錄。紀錄包含：登入、進入教室、每一題的題目、星級、作答選項、對錯與作答秒數、每場對戰結果。「登入」是累計次數。</p>
      </div>
    </section>`;
    const fc = app.querySelector('#fclass'), fr = app.querySelector('#froom'), fd = app.querySelector('#fdays');
    const body = app.querySelector('#abody');
    let rows = [], data = null, seq = 0;
    const compute = async () => {
      const my = ++seq;
      body.innerHTML = loadingHTML('統計中…');
      try { data = await R.analytics({ className: fc.value, roomId: fr.value, days: Number(fd.value) }); }
      catch (e) { if (my === seq) body.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
      if (my !== seq) return;
      const { students, answers: ans, battles, logins } = data;
      rows = students.map(s => {
        const mine = ans.filter(l => l.studentNo === s.studentNo);
        const ok = mine.filter(l => l.correct).length;
        const lg = logins ? (logins[s.studentNo] || { count: 0, last: 0 }) : { count: '—', last: 0 };
        const btl = battles.filter(b => b.studentNo === s.studentNo);
        const byStar = [1, 2, 3, 4, 5].map(k => { const a = mine.filter(l => l.star === k); return [a.filter(l => l.correct).length, a.length]; });
        const avgSec = mine.length ? Math.round(mine.reduce((a, l) => a + (l.timeMs || 0), 0) / mine.length / 100) / 10 : 0;
        return { s, n: mine.length, ok, wrong: mine.length - ok, rate: pct(ok, mine.length), logins: lg.count, last: lg.last, battles: btl.length, wins: btl.filter(b => b.result === 'win').length, byStar, avgSec };
      });
      const totN = rows.reduce((a, r) => a + r.n, 0), totOk = rows.reduce((a, r) => a + r.ok, 0);
      const active = logins ? rows.filter(r => r.logins).length : '—';
      const star = [1, 2, 3, 4, 5].map(k => { const a = ans.filter(l => l.star === k); return [a.filter(l => l.correct).length, a.length]; });
      body.innerHTML = `
        <div class="kpis">
          <div><b>${active}${logins ? '/' + rows.length : ''}</b><span>曾登入人數</span></div>
          <div><b>${totN}</b><span>總作答題數</span></div>
          <div><b class="ok">${totOk}</b><span>答對</span></div>
          <div><b class="ng">${totN - totOk}</b><span>答錯</span></div>
          <div><b>${pct(totOk, totN)}%</b><span>整體正確率</span></div>
        </div>
        <div class="bystar"><h3>各星級正確率</h3>${star.map(([o, n], i) => `
          <div class="bar-row"><span>${'★'.repeat(i + 1)}</span><div class="bar"><i style="width:${pct(o, n)}%"></i></div><b>${n ? pct(o, n) + '%' : '—'}</b><small>${o}/${n}</small></div>`).join('')}</div>
        <div class="tbl-wrap"><table class="tbl clickable" id="atbl"><thead><tr><th>學號</th><th>姓名</th><th>班級</th><th>登入</th><th>最後登入</th><th>作答</th><th>對</th><th>錯</th><th>正確率</th><th>1★</th><th>2★</th><th>3★</th><th>4★</th><th>5★</th><th>平均秒數</th><th>勝/場</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr data-i="${i}"><td>${esc(r.s.studentNo)}</td><td><b>${esc(r.s.name)}</b>${r.s.nickname ? `<small class="nick">${esc(r.s.nickname)}</small>` : ''}</td><td>${esc(r.s.className)}</td><td>${r.logins}</td><td>${r.last ? fmtTime(r.last) : '—'}</td><td>${r.n}</td><td class="ok">${r.ok}</td><td class="ng">${r.wrong}</td>
          <td><div class="rate"><i style="width:${r.rate}%"></i><span>${r.n ? r.rate + '%' : '—'}</span></div></td>
          ${r.byStar.map(([o, n]) => `<td class="${n ? (o / n >= .7 ? 'good' : o / n < .4 ? 'weak' : '') : 'dim'}">${n ? pct(o, n) + '%' : '—'}</td>`).join('')}
          <td>${r.avgSec || '—'}</td><td>${r.wins}/${r.battles}</td></tr>`).join('') || '<tr><td colspan="16" class="empty">這段期間沒有資料</td></tr>'}</tbody></table></div>
        <p class="note">這次查詢讀取資料庫 ${data.reads} 列（每天免費 500 萬列）。</p>`;
    };
    await compute();
    fc.onchange = compute; fr.onchange = compute; fd.onchange = compute;
    body.addEventListener('click', async e => {
      const tr = e.target.closest('#atbl tr[data-i]'); if (!tr) return;
      const r = rows[Number(tr.dataset.i)];
      const m = modal(`${esc(r.s.name)} 的學習紀錄`, loadingHTML(), { wide: true });
      let logs;
      try { logs = await R.studentTimeline(r.s.studentNo); } catch (err) { m.el.innerHTML = `<p class="empty">${esc(err.message)}</p>`; return; }
      const T = { login: '🔑 登入', enter_room: '🏟 進入教室', battle_end: '🏁 對戰結束', answer: '✏ 作答' };
      const wrongSubj = {};
      logs.filter(l => l.type === 'answer' && !l.correct).forEach(l => { wrongSubj[l.subject || '未分類'] = (wrongSubj[l.subject || '未分類'] || 0) + 1; });
      m.el.innerHTML = `
        <div class="kpis sm"><div><b>${r.n}</b><span>作答</span></div><div><b class="ok">${r.ok}</b><span>答對</span></div><div><b class="ng">${r.wrong}</b><span>答錯</span></div><div><b>${r.rate}%</b><span>正確率</span></div><div><b>${r.logins}</b><span>登入次數</span></div></div>
        ${Object.keys(wrongSubj).length ? `<p class="note">答錯最多的科目：${Object.entries(wrongSubj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${esc(k)}</b> ${n} 題`).join('、')}</p>` : ''}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>時間</th><th>事件</th><th>內容</th></tr></thead><tbody>
        ${logs.map(l => `<tr><td>${fmtTime(l.ts)}</td><td>${T[l.type] || esc(l.type)}</td><td>${l.type === 'answer'
          ? `<span class="${l.correct ? 'ok' : 'ng'}">${l.correct ? '✔' : '✘'}</span> ${'★'.repeat(l.star)} ${({ atk: '攻', def: '防', skl: '技' })[l.cardType] || ''}｜${esc(excerpt(l.questionText, 30))}｜選 ${l.chosen >= 0 ? 'ABCD'[l.chosen] : '未答'}／正解 ${'ABCD'[l.correctIndex] || '—'}｜${Math.round((l.timeMs || 0) / 1000)} 秒`
          : l.type === 'battle_end' ? `${{ win: '勝利', lose: '落敗', quit: '中途離開' }[l.result] || '—'}｜${esc(l.roomName || '')}｜vs ${esc(l.opponent || '')}｜答對 ${l.correctCount ?? 0}/${l.answered ?? 0}`
            : l.type === 'login' ? (l.via === 'google' ? 'Gmail' : '帳號密碼') : esc(l.roomName || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">尚無紀錄</td></tr>'}
        </tbody></table></div>`;
    });
    app.querySelector('#expsum').onclick = () => {
      if (!rows.length) return toast('沒有資料可匯出', 'bad');
      D.downloadFile('學霸_學生總表.csv', D.toCSV([['學號', '姓名', '暱稱', '班級', '登入次數', '作答題數', '答對', '答錯', '正確率%', '1星正確率', '2星正確率', '3星正確率', '4星正確率', '5星正確率', '平均作答秒數', '對戰場數', '勝場'],
      ...rows.map(r => [r.s.studentNo, r.s.name, r.s.nickname || '', r.s.className, r.logins, r.n, r.ok, r.wrong, r.rate, ...r.byStar.map(([o, n]) => n ? pct(o, n) : ''), r.avgSec, r.battles, r.wins])]));
    };
    app.querySelector('#explog').onclick = () => {
      if (!data?.answers.length) return toast('沒有資料可匯出', 'bad');
      D.downloadFile('學霸_作答明細.csv', D.toCSV([['時間', '學號', '姓名', '班級', '教室', '科目', '星級', '卡牌', '題目', '作答', '正解', '對錯', '超時', '作答秒數'],
      ...data.answers.map(l => [new Date(l.ts).toLocaleString('zh-TW'), l.studentNo, l.name, l.className, l.roomName, l.subject, l.star, ({ atk: '攻擊', def: '防禦', skl: '技能' })[l.cardType], l.questionText, l.chosen >= 0 ? 'ABCD'[l.chosen] : '', 'ABCD'[l.correctIndex] || '', l.correct ? '對' : '錯', l.timeout ? '是' : '', Math.round((l.timeMs || 0) / 100) / 10])]));
    };
  });
}

// ── 頁尾版權 ──
const foot = document.getElementById('foot');
if (foot) foot.textContent = `© ${new Date().getFullYear()} wingfeeling`;

// 開啟網站時：有登入憑證就先向伺服器確認身分（權限可能已經改了）
if (token.get()) { session.set(null); }
route();
