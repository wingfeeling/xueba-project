// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 頁面與路由
// 資料一律透過 repo.js 存取（試玩模式存在瀏覽器，正式模式經過伺服器存在雲端）
// ─────────────────────────────────────────────────────────────
import * as D from './data.js';
import * as R from './repo.js';
import { CONFIG } from './config.js';
import { startBattle, cardHTML, avatarHTML, excerpt } from './battle.js';
import { startOnlineBattle } from './online.js';
import { connect, api, signInGoogle, signInDev, signOutAll } from './net.js';
import { local, sess } from './store.js';
import { ask } from './dialog.js';

const esc = D.esc;
const CLOUD = R.CLOUD;
const app = document.getElementById('app');
const topbar = document.getElementById('topbar');
let cleanup = null;
let pendingBattle = null;
let navSeq = 0;

const ROLE = { student: '學生', teacher: '老師', admin: '註冊組' };

const session = {
  get() { try { return JSON.parse(sess.getItem('xueba_user')); } catch { return null; } },
  set(u) { u ? sess.setItem('xueba_user', JSON.stringify(u)) : sess.removeItem('xueba_user'); },
};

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

const readFile = file => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file, 'utf-8');
});

const fmtTime = ts => { if (!ts) return '—'; const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const pct = R.pct;
const loadingHTML = (t = '載入中…') => `<div class="panel loading-box"><div class="spinner"></div><p>${t}</p></div>`;
const fmt1 = n => Number.isFinite(n) ? (Math.round(n * 10) / 10).toString() : '—';

/** 執行非同步的頁面：失敗時顯示錯誤；換頁後舊的結果不會蓋掉新頁面 */
async function page(fn) {
  const my = ++navSeq;
  const alive = () => my === navSeq;
  try { await fn(alive); }
  catch (e) {
    if (!alive()) return;
    console.error(e);
    if (e.status === 401) { session.set(null); toast('登入已過期，請重新登入', 'bad'); return go('#/'); }
    app.innerHTML = `<section class="page"><div class="panel warnbox"><b>⚠ ${esc(e.message || '發生錯誤')}</b><p><button class="btn ghost sm" onclick="location.reload()">重新整理</button></p></div></section>`;
  }
}
/** 按鈕送出時鎖住，避免連按 */
async function busy(btn, fn) {
  if (btn?.disabled) return;
  const t = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = '處理中…'; }
  try { return await fn(); }
  catch (e) { toast(e.message || '操作失敗', 'bad'); }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = t; } }
}

// ── 路由 ──────────────────────────────────────────────────
function go(h) { if (location.hash === h) route(); else location.hash = h; }
window.addEventListener('hashchange', route);
window.addEventListener('xueba-storage-full', () => toast('瀏覽器儲存空間已滿，請到「註冊組 › 資料備份」匯出紀錄後再清除。', 'bad'));

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  document.getElementById('modal-root').innerHTML = '';
  const user = session.get();
  const [, name = '', arg = ''] = location.hash.split('/');
  renderTop(user, name);
  if (!user) return viewLogin();
  document.body.dataset.view = name || 'home';
  switch (name) {
    case 'room': return viewRoom(decodeURIComponent(arg));
    case 'battle': return viewBattle();
    case 'teacher': return user.role === 'student' ? go('#/home') : viewTeacher(arg || 'rooms');
    case 'admin': return user.role !== 'admin' ? go('#/home') : viewAdmin(arg || 'grades');
    case 'analytics': return user.role === 'student' ? go('#/home') : viewAnalyticsPage();
    default:
      if (user.role === 'student') return viewStudentHome();
      if (user.role === 'teacher') return go('#/teacher/rooms');
      return go('#/admin/grades');
  }
}

function renderTop(user, name) {
  document.body.dataset.view = user ? (name || 'home') : 'login';
  if (!user) { topbar.innerHTML = ''; return; }
  const links = user.role === 'student'
    ? [['#/home', '🏠 大廳']]
    : user.role === 'teacher'
      ? [['#/teacher/rooms', '🏟 教室'], ['#/teacher/banks', '📚 題庫'], ['#/analytics', '📊 學習分析']]
      : [['#/admin/grades', '📥 成績匯入'], ['#/admin/settings', '⚙ 數值設定'], ['#/teacher/rooms', '🏟 教室'], ['#/teacher/banks', '📚 題庫'], ['#/analytics', '📊 學習分析'], ['#/admin/data', '💾 資料']];
  topbar.innerHTML = `
    <a class="logo" href="#/home"><span>學霸</span><small>XUEBA</small></a>
    <nav>${links.map(([h, t]) => `<a href="${h}" class="${location.hash.startsWith(h) ? 'on' : ''}">${t}</a>`).join('')}</nav>
    <div class="me"><span class="role r-${user.role}">${ROLE[user.role]}</span><b>${esc(user.name)}</b><button class="btn ghost sm" id="logout">登出</button></div>`;
  topbar.querySelector('#logout').onclick = async () => {
    if (!CLOUD) D.addLog('logout', user);
    session.set(null); sess.removeItem('xueba_online_battle');
    await signOutAll();
    go('#/');
  };
}

// ── 登入 ──────────────────────────────────────────────────
function viewLogin() {
  navSeq++;
  const cards = `
    <div class="login-cards">
      ${cardHTML({ type: 'atk', star: 3, q: { text: '解方程式 2x + 6 = 20，x = ？' } })}
      ${cardHTML({ type: 'def', star: 4, q: { text: 'The book, ___ cover is red, is mine.' } })}
      ${cardHTML({ type: 'skl', star: 5, skill: 'heal', q: { text: '「蒹葭蒼蒼，白露為霜」出自？' } })}
    </div>`;
  const hero = '<div class="hero-logo"><h1 data-text="學霸">學霸</h1><p>XUEBA・用你的實力，打出你的成績</p></div>';

  if (CLOUD) {
    const dev = CONFIG.authMode === 'dev';
    app.innerHTML = `
    <section class="login">${hero}
      <div class="login-box panel">
        ${dev ? `<form class="tab-body" id="devlogin">
          <label>模擬登入（本機測試）<input name="id" required placeholder="學號，或 admin、teacher" autocomplete="off"></label>
          <button class="btn primary big">登入</button>
          <p class="note">本機模擬模式：學號 <code>11201</code>、<code>11202</code>…；註冊組 <code>admin</code>；老師 <code>teacher</code></p>
        </form>` : `<div class="tab-body">
          <button class="btn primary big" id="glogin">🔑 用學校 Google 帳號登入</button>
          <p class="note">學生、老師、註冊組都用學校的 Google 帳號登入，系統會自動判斷身分。</p>
        </div>`}
      </div>${cards}
    </section>`;
    const finish = async () => {
      let r;
      try { r = await api('GET', 'me'); }
      catch (e) { await signOutAll(); throw e; }
      const m = r.me;
      const u = { id: m.uid, role: m.role, name: m.name, studentNo: m.studentNo || '', className: m.className || '', email: m.email || '' };
      session.set(u);
      api('POST', 'login').catch(() => { });
      go('#/home');
    };
    if (dev) app.querySelector('#devlogin').onsubmit = e => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      busy(btn, async () => { signInDev(String(new FormData(e.target).get('id')).trim()); await finish(); });
    };
    else app.querySelector('#glogin').onclick = e => busy(e.target, async () => {
      try { await signInGoogle(); }
      catch (err) {
        if (/popup-closed|cancelled-popup/.test(err.code || '')) return;
        if (/popup-blocked/.test(err.code || '')) throw new Error('瀏覽器擋住了登入視窗，請允許這個網站開啟彈出視窗後再試一次');
        if (/unauthorized-domain/.test(err.code || '')) throw new Error('這個網址還沒加入 Firebase 的「授權網域」，請管理者到 Firebase 主控台設定');
        throw new Error('登入失敗：' + (err.message || err));
      }
      await finish();
    });
    return;
  }

  const staff = D.getDB().users;
  app.innerHTML = `
  <section class="login">${hero}
    <div class="login-box panel">
      <div class="tabs"><button class="on" data-tab="stu">我是學生</button><button data-tab="staff">老師／註冊組</button></div>
      <form class="tab-body" data-body="stu">
        <label>學號<input name="no" required placeholder="例如 11201" autocomplete="off"></label>
        <label>姓名<input name="name" required placeholder="例如 陳冠宇" autocomplete="off"></label>
        <button class="btn primary big">進入戰場 ⚔</button>
        <p class="note">試玩：學號 <code>11201</code>、姓名 <code>陳冠宇</code>（或 11202 林欣妤…）</p>
        ${local.persistent ? '' : '<p class="note warn-note">⚠ 目前是預覽環境，資料不會保存，重新整理頁面就會回到示範資料。</p>'}
      </form>
      <form class="tab-body hidden" data-body="staff">
        <label>帳號<select name="acc">${staff.map(u => `<option value="${u.id}">${esc(u.name)}（${ROLE[u.role]}）</option>`).join('')}</select></label>
        <button class="btn primary big">登入</button>
        <p class="note">試玩版：免密碼直接選帳號。正式版改用學校 Google 帳號登入。</p>
      </form>
    </div>${cards}
  </section>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
    app.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
    app.querySelectorAll('.tab-body').forEach(f => f.classList.toggle('hidden', f.dataset.body !== b.dataset.tab));
  });
  app.querySelector('[data-body="stu"]').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const s = D.findStudent(f.get('no'));
    if (!s || s.name !== String(f.get('name')).trim()) return toast('查無此學生，請確認學號與姓名', 'bad');
    const u = { id: 'stu_' + s.studentNo, role: 'student', name: s.name, studentNo: s.studentNo, className: s.className };
    session.set(u); D.addLog('login', u); go('#/home');
  };
  app.querySelector('[data-body="staff"]').onsubmit = e => {
    e.preventDefault();
    const u = staff.find(x => x.id === new FormData(e.target).get('acc'));
    session.set({ id: u.id, role: u.role, name: u.name }); D.addLog('login', u); go('#/home');
  };
}

// ── 學生大廳 ──────────────────────────────────────────────
function statBlock(stu) {
  const s = R.settingsNow(), st = R.statsOf(stu);
  const avg = D.avgOf(stu, s);
  const has = v => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  const avgNote = has(stu.avg) ? `段考平均 ${fmt1(avg)}` : has(stu.total) ? `平均 ${fmt1(avg)}（總成績 ${stu.total} ÷ ${s.subjectCount}）` : `三科平均 ${fmt1(avg)}`;
  return `
    <div class="statgrid">
      <div class="stat hp"><span>❤ 血量</span><b>${st.hp.toLocaleString()}</b><small>${avgNote} × ${s.hpMul}</small></div>
      <div class="stat atk"><span>⚔ 攻擊力</span><b>${st.atk}</b><small>(國文 ${stu.chinese} + 英文 ${stu.english}) ÷ 2</small></div>
      <div class="stat def"><span>🛡 防禦力</span><b>${st.def}</b><small>數學 ${stu.math} × ${s.defMul}</small></div>
    </div>`;
}

function viewStudentHome() {
  const u = session.get();
  app.innerHTML = loadingHTML();
  page(async alive => {
    const { grade: stu, record: rec } = await R.studentHome(u);
    if (!alive()) return;
    if (!stu) { session.set(null); return go('#/'); }
    app.innerHTML = `
    <section class="page">
      <div class="player-hero panel">
        ${avatarHTML(stu.name, 'xl')}
        <div class="ph-info">
          <div class="ph-name">${esc(stu.name)} <small>${esc(stu.className)}・${esc(stu.studentNo)}</small></div>
          <div class="ph-exam">依據：${esc(stu.exam || '最近一次段考')}</div>
          ${statBlock(stu)}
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
    bindRoomFinder();
  });
}

function roomFinderHTML() {
  return `
  <div class="panel">
    <div class="sec-head"><h2>🏟 進入教室</h2>
      <form class="code-join"><input name="code" inputmode="numeric" maxlength="6" placeholder="輸入 6 位數教室編號"><button class="btn primary">進入</button></form>
    </div>
    <input class="search" id="roomq" placeholder="${CLOUD ? '🔍 輸入教室名稱的開頭搜尋…' : '🔍 搜尋教室名稱…'}">
    <div class="room-list" id="roomlist"></div>
  </div>`;
}
function bindRoomFinder() {
  const list = app.querySelector('#roomlist');
  let seq = 0, timer = null;
  const draw = async q => {
    const my = ++seq;
    let rooms;
    try { rooms = await R.searchRooms(q); } catch (e) { list.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    if (my !== seq) return;
    const recent = CLOUD && !String(q || '').trim();
    list.innerHTML = (recent && rooms.length ? '<p class="note list-note">最近進過的教室</p>' : '') + (rooms.length ? rooms.map(r => `<a class="room-card" href="#/room/${encodeURIComponent(r.id)}">
        <div class="rc-code">#${esc(r.code)}</div>
        <div class="rc-name">${esc(r.name)}</div>
        <div class="rc-meta">📚 ${esc(r.bankName || '題庫')}${r.count ? `・${r.count} 題` : ''}</div>
        <div class="rc-meta">👩‍🏫 ${esc(r.ownerName || '')}</div></a>`).join('')
      : `<p class="empty">${recent ? '輸入老師給的 6 位數教室編號，或用教室名稱搜尋。' : '找不到符合的教室'}</p>`);
  };
  draw('');
  app.querySelector('#roomq').oninput = e => { clearTimeout(timer); timer = setTimeout(() => draw(e.target.value), CLOUD ? 400 : 0); };
  app.querySelector('.code-join').onsubmit = e => {
    e.preventDefault();
    const code = new FormData(e.target).get('code').trim();
    if (!/^\d{6}$/.test(code)) return toast('教室編號是 6 位數字', 'bad');
    busy(e.target.querySelector('button'), async () => {
      const r = await R.getRoom(code);
      if (!r) return toast('找不到這個教室編號', 'bad');
      go('#/room/' + encodeURIComponent(r.id));
    });
  };
}

// ── 教室 ──────────────────────────────────────────────────
function rulesHTML(s) {
  return `<div class="rules">
    <h3>規則速覽</h3>
    <ul>
      <li>點卡牌 → 回答四選一題目，答對才發動。</li>
      <li>每回合只能出 <b>1 張攻擊牌</b>，防禦、技能牌不限。</li>
      <li>傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級。</li>
      <li>按「回合結束」後，對手有 <b>${s.turnSeconds} 秒</b>，超時視同放棄攻擊。</li>
      <li>技能牌在下一回合生效。</li>
      <li>每回合結束會公布本回合的答案 ${s.revealSeconds} 秒；對戰結束後可以回顧整場題目。</li>
    </ul></div>`;
}

function viewRoom(id) {
  const u = session.get();
  app.innerHTML = loadingHTML();
  page(async alive => {
    const room = await R.getRoom(id);
    if (!alive()) return;
    if (!room) { toast('教室不存在', 'bad'); return go('#/home'); }
    if (CLOUD) await R.settings();
    if (!alive()) return;
    R.enterRoom(room, u);
    const s = R.settingsNow();
    const bank = room.bank;
    const counts = bank?.stars || [0, 0, 0, 0, 0];
    const noQ = !bank || !bank.count;
    const head = `
      <div class="room-head panel">
        <div><div class="rh-code">教室編號 <b>#${esc(room.code)}</b></div><h1>${esc(room.name)}</h1>
          <div class="rh-bank">📚 使用題庫：<b>${esc(bank?.name || '（題庫已刪除）')}</b></div></div>
        <div class="star-dist">${counts.map((c, i) => `<div><span>${'★'.repeat(i + 1)}</span><b>${c}</b></div>`).join('')}</div>
      </div>`;
    if (noQ) { app.innerHTML = `<section class="page">${head}<div class="panel warnbox">這個教室的題庫沒有題目，請老師先匯入題庫。</div></section>`; return; }
    if (CLOUD) return roomCloud(room, u, head, s);
    return roomDemo(room, u, head, s);
  });
}

/** 正式模式的教室：學生可以「對戰電腦」或「連線對戰」；老師只能查看 */
function roomCloud(room, u, head, s) {
  if (u.role !== 'student') {
    app.innerHTML = `<section class="page">${head}
      <div class="room-grid"><div class="panel"><h2>👩‍🏫 給老師</h2>
        <p>請學生用自己的學校帳號登入，輸入教室編號 <b class="code">#${esc(room.code)}</b> 進入。</p>
        <p class="note">學生可以選「對戰電腦」或「連線對戰」。老師帳號沒有段考成績，不能下場對戰；對戰結果可以在「學習分析」查看。</p>
      </div><div class="panel">${rulesHTML(s)}</div></div></section>`;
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
          <p>電腦對手的血量、攻擊、防禦和你一樣，題目從這個教室的題庫出。</p>
          <button class="btn primary big" id="aistart">開始對戰電腦 ⚔</button>
        </div>
        <div class="lobby-status" hidden></div>
        <div id="onlinebox" hidden>
          <input class="search" id="oppq" placeholder="🔍 搜尋同學姓名、學號或班級">
          <div class="opp-list" id="opplist"></div>
        </div>
      </div>
      <div class="panel">${rulesHTML(s)}</div>
    </div>
  </section>`;
  app.querySelector('#aistart').onclick = e => busy(e.target, async () => {
    const battleId = await R.startAiBattle(room);
    pendingBattle = { online: true, battleId, room: { id: room.id, code: room.code, name: room.name }, mode: 'ai' };
    go('#/battle');
  });
  bindLobby(room, u, { list: app.querySelector('#opplist'), onModeChange: online => { app.querySelector('#aibox').hidden = online; app.querySelector('#onlinebox').hidden = !online; } });
}

/** 連線對戰的教室大廳：線上名單、挑戰、接受 */
function bindLobby(room, u, { list, onModeChange, drawOffline }) {
  let lobby = null, onlineList = [], waitBox = null, incoming = null;
  const lobbyStatus = app.querySelector('.lobby-status');
  const curMode = () => app.querySelector('input[name="mode"]:checked').value;
  const q = () => app.querySelector('#oppq')?.value || '';
  const drawOnline = () => {
    const t = q().trim();
    const arr = onlineList.filter(s => s.studentNo !== u.studentNo && (!t || s.name.includes(t) || s.studentNo.includes(t) || (s.className || '').includes(t)));
    list.innerHTML = arr.map(s => `<div class="opp">${avatarHTML(s.name)}<div><b>${esc(s.name)}</b><small>${esc(s.className)}・${esc(s.studentNo)}</small>
        <div class="mini"><span class="online-dot">● 在線上</span></div></div>
        <button class="btn primary sm" data-online="${esc(s.studentNo)}">挑戰</button></div>`).join('')
      || '<p class="empty">目前沒有其他同學在這個教室線上。<br>請同學在自己的裝置進入同一個教室，並選「連線對戰」。</p>';
  };
  const redraw = () => (curMode() === 'online' ? drawOnline() : drawOffline?.(q()));
  const closeWait = () => { waitBox?.close(); waitBox = null; };
  const startLobby = () => {
    if (lobby) return;
    lobbyStatus.hidden = false; lobbyStatus.textContent = '連線到教室大廳…';
    lobby = connect('/ws/lobby/' + room.code, u, {
      reconnect: true,
      onStatus: (st, info) => {
        if (st === 'open') { lobbyStatus.textContent = '🟢 已連線，等待挑戰或選一位線上同學'; }
        else if (st === 'retrying') lobbyStatus.textContent = '⚠ 連線中斷，重新連線中…';
        else lobbyStatus.textContent = typeof info === 'string' ? info : '⚠ 無法連線到教室大廳';
      },
      onMessage: m => {
        if (m.t === 'presence') { onlineList = m.online; if (curMode() === 'online') redraw(); }
        else if (m.t === 'challenged') {
          incoming?.close();
          incoming = modal('⚔ 有人向你挑戰！', `<p class="challenge-msg"><b>${esc(m.from.className)} ${esc(m.from.name)}</b> 想和你對戰</p>
            <div class="row"><button class="btn primary" id="acc">接受挑戰</button><button class="btn ghost" id="dec">拒絕</button></div>`);
          incoming.from = m.from.studentNo;
          incoming.el.querySelector('#acc').onclick = () => { lobby.send({ t: 'accept', from: m.from.studentNo }); incoming.el.innerHTML = '<p class="challenge-msg">開房中…</p>'; };
          incoming.el.querySelector('#dec').onclick = () => { lobby.send({ t: 'decline', from: m.from.studentNo }); incoming.close(); incoming = null; };
        }
        else if (m.t === 'challenge_sent') {
          const who = onlineList.find(s => s.studentNo === m.to);
          closeWait();
          waitBox = modal('等待回應', `<p class="challenge-msg">已向 <b>${esc(who?.name || m.to)}</b> 送出挑戰，等待對方接受…</p><div class="row"><button class="btn ghost" id="cxl">取消挑戰</button></div>`);
          waitBox.el.querySelector('#cxl').onclick = () => { lobby.send({ t: 'cancel' }); closeWait(); };
        }
        else if (m.t === 'declined') { closeWait(); toast(`${m.by.name} 拒絕了挑戰`, 'bad'); }
        else if (m.t === 'challenge_cancelled') { if (incoming?.from === m.from) { incoming.close(); incoming = null; toast('對方取消了挑戰'); } }
        else if (m.t === 'error') { closeWait(); toast(m.msg, 'bad'); }
        else if (m.t === 'start') {
          closeWait(); incoming?.close();
          pendingBattle = { online: true, battleId: m.battleId, room: { id: room.id, code: room.code, name: room.name }, mode: 'online' };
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
    redraw();
  });
  if (app.querySelector('#oppq')) app.querySelector('#oppq').oninput = () => redraw();
  list.addEventListener('click', e => {
    const on = e.target.closest('[data-online]')?.dataset.online;
    if (on && !lobby?.send({ t: 'challenge', to: on })) toast('還沒連上教室大廳', 'bad');
  });
}

/** 試玩模式的教室：電腦代打／同機雙人 */
function roomDemo(room, u, head, s) {
  const d = D.getDB();
  const me = u.role === 'student' ? D.findStudent(u.studentNo) : null;
  const ends = d.logs.filter(l => l.type === 'battle_end' && l.roomId === room.id).slice(-8).reverse();
  const others = d.students.filter(x => !me || x.studentNo !== me.studentNo);
  app.innerHTML = `
  <section class="page">${head}
    <div class="room-grid">
      <div class="panel">
        <h2>⚔ 選擇對手</h2>
        ${me ? '' : `<label class="pick">我方（玩家 1）<select id="p1">${d.students.map(x => `<option value="${x.studentNo}">${esc(x.className)} ${esc(x.name)}</option>`).join('')}</select></label>`}
        <div class="mode-switch">
          <label><input type="radio" name="mode" value="ai" checked> 🤖 對手由電腦代打</label>
          <label><input type="radio" name="mode" value="local"> 👥 同一台裝置雙人輪流</label>
        </div>
        <input class="search" id="oppq" placeholder="🔍 搜尋同學姓名、學號或班級">
        <div class="opp-list" id="opplist"></div>
      </div>
      <div class="panel">
        <h2>📜 本教室最近戰況</h2>
        ${ends.length ? `<ul class="recent">${ends.map(l => `<li><span class="res ${l.result}">${{ win: '勝', lose: '敗', quit: '離' }[l.result]}</span><b>${esc(l.name)}</b> vs ${esc(l.opponent || '—')}<small>${fmtTime(l.ts)}・答對 ${l.correctCount}/${l.answered}</small></li>`).join('')}</ul>` : '<p class="empty">還沒有人在這裡對戰，搶頭香！</p>'}
        ${rulesHTML(s)}
      </div>
    </div>
  </section>`;
  const list = app.querySelector('#opplist');
  const draw = q => {
    q = (q || '').trim();
    const arr = others.filter(x => !q || x.name.includes(q) || x.studentNo.includes(q) || (x.className || '').includes(q));
    list.innerHTML = arr.map(x => {
      const st = R.statsOf(x);
      return `<div class="opp">${avatarHTML(x.name)}<div><b>${esc(x.name)}</b><small>${esc(x.className)}・${esc(x.studentNo)}</small>
        <div class="mini"><span class="hp">❤ ${st.hp.toLocaleString()}</span><span class="atk">⚔ ${st.atk}</span><span class="def">🛡 ${st.def}</span></div></div>
        <button class="btn primary sm" data-opp="${x.studentNo}">挑戰</button></div>`;
    }).join('') || '<p class="empty">沒有符合的同學</p>';
  };
  draw('');
  app.querySelector('#oppq').oninput = e => draw(e.target.value);
  list.onclick = e => {
    const no = e.target.closest('[data-opp]')?.dataset.opp; if (!no) return;
    const mode = app.querySelector('input[name="mode"]:checked').value;
    const p1s = me || D.findStudent(app.querySelector('#p1').value);
    const p2s = D.findStudent(no);
    if (p1s.studentNo === p2s.studentNo) return toast('不能和自己對戰', 'bad');
    const asUser = x => ({ id: 'stu_' + x.studentNo, role: 'student', name: x.name, studentNo: x.studentNo, className: x.className });
    // 學生本人登入 → 用本人帳號記錄；老師試玩 → 不記到學生名下
    const proxy = x => ({ ...asUser(x), id: u.id + '_as_' + x.studentNo, role: u.role, name: `${u.name}（代 ${x.name}）` });
    pendingBattle = {
      room, bank: R.bankForLocalBattle(room.bankId), mode,
      p1: { student: p1s, user: me ? u : proxy(p1s) },
      p2: { student: p2s, user: mode === 'local' ? (me ? asUser(p2s) : proxy(p2s)) : null },
    };
    go('#/battle');
  };
}

function viewBattle() {
  navSeq++;
  // 連線對戰中重新整理頁面 → 回到同一場
  if (!pendingBattle) { try { pendingBattle = JSON.parse(sess.getItem('xueba_online_battle')); } catch { } }
  if (!pendingBattle) return go('#/home');
  const cfg = pendingBattle;
  const u = session.get();
  const back = () => go('#/room/' + encodeURIComponent(cfg.room.id));
  if (cfg.online) {
    sess.setItem('xueba_online_battle', JSON.stringify(cfg));
    app.innerHTML = '<div id="battle-root"></div>';
    const ob = startOnlineBattle(app.querySelector('#battle-root'), { battleId: cfg.battleId, user: u, onExit: () => { pendingBattle = null; sess.removeItem('xueba_online_battle'); back(); } });
    cleanup = () => ob.destroy();
    return;
  }
  cfg.p1.user.id && D.addLog('battle_start', cfg.p1.user, { roomId: cfg.room.id, roomName: cfg.room.name, opponent: cfg.p2.student.name, mode: cfg.mode });
  if (cfg.mode === 'local') D.addLog('battle_start', cfg.p2.user, { roomId: cfg.room.id, roomName: cfg.room.name, opponent: cfg.p1.student.name, mode: cfg.mode });
  app.innerHTML = '<div id="battle-root"></div>';
  const b = startBattle(app.querySelector('#battle-root'), { ...cfg, onExit: back, onRematch: () => go('#/battle') });
  cleanup = () => b.destroy();
}

// ── 老師：教室／題庫 ─────────────────────────────────────
function tabsHTML(base, tabs, cur) {
  return `<div class="page-tabs">${tabs.map(([k, t]) => `<a href="#/${base}/${k}" class="${k === cur ? 'on' : ''}">${t}</a>`).join('')}</div>`;
}

function viewTeacher(tab) {
  const u = session.get();
  app.innerHTML = `<section class="page">${tabsHTML('teacher', [['rooms', '🏟 教室管理'], ['banks', '📚 題庫管理']], tab)}<div id="tview">${loadingHTML()}</div></section>`;
  const v = app.querySelector('#tview');
  page(alive => (tab === 'banks' ? teacherBanks : teacherRooms)(v, u, alive));
}

async function teacherRooms(v, u, alive = () => true) {
  const [rooms, banks] = await Promise.all([R.staffRooms(u), R.listBanks()]);
  if (!alive()) return;
  const mine = r => r.ownerId === u.id || u.role === 'admin';
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="newroom">
      <h2>➕ 建立教室</h2>
      <label>教室名稱<input name="name" required maxlength="30" placeholder="例如 一年一班 英文擂台"></label>
      <label>使用題庫<select name="bank" required>${banks.map(b => `<option value="${esc(b.id)}">${esc(b.name)}（${b.count} 題）</option>`).join('')}</select></label>
      <button class="btn primary">建立並產生教室編號</button>
      <p class="note">系統會自動產生 6 位數編號，學生可用編號或名稱搜尋進入。</p>
    </form>
    <div class="panel">
      <h2>🏟 ${CLOUD && u.role !== 'admin' ? '我的教室' : '全部教室'}</h2>
      <table class="tbl"><thead><tr><th>編號</th><th>名稱</th><th>題庫</th><th>建立者</th><th></th></tr></thead><tbody>
      ${rooms.map((r, i) => `<tr><td><b class="code">#${esc(r.code)}</b></td><td><a href="#/room/${encodeURIComponent(r.id)}">${esc(r.name)}</a></td><td>${esc(r.bankName || '—')}</td><td>${esc(r.ownerName || '')}</td>
          <td>${mine(r) ? `<button class="btn ghost sm" type="button" data-del="${i}">刪除</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">還沒有教室</td></tr>'}
      </tbody></table>
    </div>
  </div>`;
  v.querySelector('#newroom').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (!banks.length) return toast('請先匯入題庫', 'bad');
    busy(e.target.querySelector('button'), async () => {
      const r = await R.createRoom({ name: f.get('name').trim(), bankId: f.get('bank') }, u);
      toast(`教室已建立，編號 #${r.code}`, 'good');
      await teacherRooms(v, u);
    });
  };
  v.onclick = async e => {
    const i = e.target.closest('[data-del]')?.dataset.del; if (i === undefined) return;
    if (!(await ask('確定刪除這個教室？（作答紀錄會保留）', { ok: '刪除', danger: true }))) return;
    busy(e.target, async () => { await R.deleteRoom(rooms[i]); await teacherRooms(v, u); });
  };
}

async function teacherBanks(v, u, alive = () => true) {
  const banks = await R.listBanks();
  if (!alive()) return;
  const mine = b => b.ownerId === u.id || u.role === 'admin';
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="newbank">
      <h2>📥 匯入題庫</h2>
      <label>題庫名稱<input name="name" required placeholder="例如 英文第三課 文法"></label>
      <label>科目<input name="subject" placeholder="例如 英文"></label>
      <label>上傳 CSV（可用 Excel 另存「CSV UTF-8」）<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
      <label>或直接從 Excel 複製貼上<textarea name="paste" rows="5" placeholder="題目,選項A,選項B,選項C,選項D,答案,星級,科目,解析"></textarea></label>
      <div class="row"><button class="btn primary">匯入</button><a class="btn ghost" href="samples/questions_sample.csv" download>下載範例檔</a></div>
      <p class="note">欄位：<b>題目、選項A、選項B、選項C、選項D、答案（A~D）、星級（1~5）</b>，科目與解析可省略。星級越高代表題目越難。</p>
    </form>
    <div class="panel">
      <h2>📚 題庫列表</h2>
      <div class="bank-list">${banks.map((b, i) => `<div class="bank"><div><b>${esc(b.name)}</b><small>${esc(b.subject || '')}・${esc(b.ownerName || '')}・共 ${b.count} 題</small>
          <div class="star-dist sm">${b.stars.map((n, k) => `<div><span>${k + 1}★</span><b>${n}</b></div>`).join('')}</div></div>
          <div class="bank-btns"><button class="btn ghost sm" type="button" data-vbank="${i}">檢視</button>${mine(b) ? `<button class="btn ghost sm" type="button" data-delbank="${i}">刪除</button>` : ''}</div></div>`).join('') || '<p class="empty">尚無題庫</p>'}</div>
    </div>
  </div>`;
  v.querySelector('#newbank').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const file = f.get('file');
    const text = file && file.size ? await readFile(file) : f.get('paste');
    if (!String(text || '').trim()) return toast('請上傳檔案或貼上內容', 'bad');
    const { questions, errors } = D.parseQuestions(text);
    if (!questions.length) return toast(errors[0] || '沒有可匯入的題目', 'bad');
    busy(e.target.querySelector('button'), async () => {
      await R.addBank({ name: f.get('name').trim(), subject: f.get('subject').trim(), questions }, u);
      if (errors.length) modal('部分題目未匯入', `<p>成功匯入 ${questions.length} 題，以下 ${errors.length} 列有問題：</p><ul class="errs">${errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
      else toast(`成功匯入 ${questions.length} 題`, 'good');
      await teacherBanks(v, u);
    });
  };
  v.onclick = async e => {
    const vi = e.target.closest("[data-vbank]")?.dataset.vbank;
    const di = e.target.closest('[data-delbank]')?.dataset.delbank;
    if (di !== undefined) {
      const b = banks[di];
      const used = !CLOUD && D.getDB().rooms.some(r => r.bankId === b.id);
      const msg = CLOUD ? '確定刪除這個題庫？使用這個題庫的教室將無法對戰。' : used ? '有教室正在使用這個題庫，刪除後那些教室將無法對戰。確定刪除？' : '確定刪除這個題庫？';
      if (!(await ask(msg, { ok: '刪除', danger: true }))) return;
      return busy(e.target, async () => { await R.deleteBank(b.id); await teacherBanks(v, u); });
    }
    if (vi === undefined) return;
    const meta = banks[vi];
    const m = modal(esc(meta.name), loadingHTML('載入題目…'), { wide: true });
    let b;
    try { b = await R.getBank(meta.id); } catch (err) { m.el.innerHTML = `<p class="empty">${esc(err.message)}</p>`; return; }
    m.el.innerHTML = `<table class="tbl qtbl"><thead><tr><th>星級</th><th>題目</th><th>選項</th><th>答案</th><th></th></tr></thead><tbody>
      ${b.questions.slice().sort((x, y) => x.star - y.star).map(q => `<tr><td class="stars">${'★'.repeat(q.star)}</td><td>${esc(q.text)}<small>${esc(q.subject || '')}</small></td>
      <td class="opts">${q.options.map((o, k) => `<span class="${k === q.answer ? 'ans' : ''}">${'ABCD'[k]}. ${esc(o)}</span>`).join('')}</td><td><b>${'ABCD'[q.answer]}</b></td>
      <td>${mine(meta) ? `<button class="btn ghost sm" data-delq="${esc(q.id)}">刪</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
    m.el.onclick = ev => {
      const qid = ev.target.closest('[data-delq]')?.dataset.delq; if (!qid) return;
      busy(ev.target, async () => { await R.deleteQuestion(meta.id, qid); ev.target.closest('tr')?.remove(); meta.count--; });
    };
  };
}

// ── 註冊組 ────────────────────────────────────────────────
function viewAdmin(tab) {
  const u = session.get();
  app.innerHTML = `<section class="page">${tabsHTML('admin', [['grades', '📥 成績匯入'], ['settings', '⚙ 數值設定'], ['accounts', '👩‍🏫 老師帳號'], ['data', '💾 資料備份']], tab)}<div id="aview">${loadingHTML()}</div></section>`;
  const v = app.querySelector('#aview');
  page(alive => ({ grades: adminGrades, settings: adminSettings, accounts: adminAccounts, data: adminData }[tab] || adminGrades)(v, u, alive));
}

async function adminGrades(v, u, alive = () => true) {
  const [cls] = await Promise.all([R.classes(), R.settings()]);
  if (!alive()) return;
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="gform">
      <h2>📥 匯入全校段考成績</h2>
      <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
      <label>或從 Excel 複製貼上<textarea name="paste" rows="6" placeholder="學號,姓名,班級,國文,英文,數學,段考總成績,平均,考試名稱,信箱"></textarea></label>
      <div class="row"><button class="btn primary">匯入／更新</button><a class="btn ghost" href="samples/grades_sample.csv" download>下載範例檔</a></div>
      <p class="note">必要欄位：<b>學號、姓名、國文、英文、數學</b>。血量用<b>平均</b>計算：有「平均」欄就用它，沒有就用「段考總成績 ÷ 科目數」（科目數在數值設定裡調整）。同學號會更新成新成績。</p>
      ${CLOUD ? '<p class="note">「信箱」欄可省略：填了學生的學校 Google 信箱，學生登入時就能自動對應到學號。</p>' : ''}
      <div id="gprog" class="note"></div>
    </form>
    <div class="panel">
      <div class="sec-head"><h2>🎓 學生數值</h2>
        <div class="row wrap"><select id="gcls">${CLOUD ? '' : '<option value="">全部班級</option>'}${cls.map(c => `<option>${esc(c)}</option>`).join('')}</select>
        <input class="search sm" id="sq" placeholder="${CLOUD ? '🔍 輸入學號查詢' : '🔍 搜尋'}"></div></div>
      <div class="tbl-wrap"><table class="tbl" id="stbl"></table></div>
    </div>
  </div>`;
  const tbl = v.querySelector('#stbl');
  const s = R.settingsNow();
  let rows = [], seq = 0;
  const paint = q => {
    q = (q || '').trim();
    const list = CLOUD ? rows : rows.filter(x => !q || x.name.includes(q) || x.studentNo.includes(q) || (x.className || '').includes(q));
    tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>班級</th><th>國</th><th>英</th><th>數</th><th>總分</th><th>平均</th><th class="hp">血量</th><th class="atk">攻擊</th><th class="def">防禦</th></tr></thead><tbody>
    ${list.map(x => { const st = R.statsOf(x); return `<tr><td>${esc(x.studentNo)}</td><td>${esc(x.name)}</td><td>${esc(x.className)}</td><td>${x.chinese}</td><td>${x.english}</td><td>${x.math}</td><td>${x.total ?? '—'}</td><td>${fmt1(D.avgOf(x, s))}</td><td class="hp">${st.hp.toLocaleString()}</td><td class="atk">${st.atk}</td><td class="def">${st.def}</td></tr>`; }).join('') || `<tr><td colspan="11" class="empty">${CLOUD && !cls.length ? '還沒有成績資料，請先匯入' : '沒有符合的學生'}</td></tr>`}</tbody>`;
  };
  const load = async () => {
    const my = ++seq;
    const no = v.querySelector('#sq').value.trim();
    tbl.innerHTML = '<tbody><tr><td class="empty">載入中…</td></tr></tbody>';
    try { rows = await R.listStudents(CLOUD && no ? { no } : { className: v.querySelector('#gcls').value }); }
    catch (e) { tbl.innerHTML = `<tbody><tr><td class="empty">${esc(e.message)}</td></tr></tbody>`; return; }
    if (my === seq) paint(no);
  };
  await load();
  let t = null;
  v.querySelector('#gcls').onchange = () => { v.querySelector('#sq').value = ''; load(); };
  v.querySelector('#sq').oninput = e => { if (!CLOUD) return paint(e.target.value); clearTimeout(t); t = setTimeout(load, 500); };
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
      const r = await R.importGrades(records, u, (n, tot) => { prog.textContent = `上傳中… ${n} / ${tot}`; });
      prog.textContent = '';
      const errs = [...errors, ...r.errors];
      if (errs.length) modal('匯入結果', `<p>已匯入 ${r.saved} 人。以下資料未匯入：</p><ul class="errs">${errs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
      else toast(`已匯入 ${r.saved} 人`, 'good');
      await adminGrades(v, u);
    });
  };
}

async function adminSettings(v, u, alive = () => true) {
  const s = await R.settings(true);
  if (!alive()) return;
  v.innerHTML = `
  <form class="panel narrow" id="sform">
    <h2>⚙ 數值設定</h2>
    <div class="formula"><b>❤ 血量</b> = 段考平均 × <input type="number" step="0.1" name="hpMul" value="${s.hpMul}"></div>
    <div class="formula sub">成績檔沒有「平均」欄時：平均 = 段考總成績 ÷ <input type="number" name="subjectCount" min="1" max="15" value="${s.subjectCount}"> 科</div>
    <div class="formula"><b>⚔ 攻擊力</b> = (國文 + 英文) ÷ 2</div>
    <div class="formula"><b>🛡 防禦力</b> = 數學 × <input type="number" step="0.1" name="defMul" value="${s.defMul}"></div>
    <hr>
    <div class="formula"><b>預設手牌</b><input type="number" name="handSize" min="1" max="12" value="${s.handSize}"> 張</div>
    <div class="formula"><b>技能影響後最少</b><input type="number" name="handMin" min="1" max="12" value="${s.handMin}"> 張，<b>最多</b><input type="number" name="handMax" min="1" max="15" value="${s.handMax}"> 張</div>
    <div class="formula"><b>回合結束看答案</b><input type="number" name="revealSeconds" min="0" max="30" value="${s.revealSeconds}"> 秒</div>
    <div class="formula"><b>每回合時間</b><input type="number" name="turnSeconds" min="10" max="300" value="${s.turnSeconds}"> 秒</div>
    ${CLOUD ? `<hr>
    <label>學生信箱格式（選填）<input name="studentEmailPattern" value="${esc(s.studentEmailPattern || '')}" placeholder="例如 ^s(\\d+)@abc\\.tp\\.edu\\.tw$"></label>
    <p class="note">學校信箱裡就有學號時填寫，括號裡是學號。例如學號 11201 的信箱是 s11201@abc.tp.edu.tw，就填 <code>^s(\\d+)@abc\\.tp\\.edu\\.tw$</code>。不填也可以，改在成績檔加上「信箱」欄。</p>` : ''}
    <p class="note">修改後，新開始的對戰才會套用。</p>
    <div class="row"><button class="btn primary">儲存</button><button type="button" class="btn ghost" id="sreset">恢復預設</button></div>
  </form>`;
  const f = v.querySelector('#sform');
  const collect = () => {
    const fd = new FormData(f), n = k => Number(fd.get(k));
    const ns = { hpMul: n('hpMul'), subjectCount: n('subjectCount'), defMul: n('defMul'), handSize: n('handSize'), handMin: n('handMin'), handMax: n('handMax'), turnSeconds: n('turnSeconds'), revealSeconds: n('revealSeconds') };
    if (CLOUD) ns.studentEmailPattern = String(fd.get('studentEmailPattern') || '').trim();
    return ns;
  };
  f.onsubmit = e => {
    e.preventDefault();
    const ns = collect();
    if (ns.handMin > ns.handSize || ns.handSize > ns.handMax) return toast('需符合：最少 ≤ 預設 ≤ 最多', 'bad');
    busy(f.querySelector('.btn.primary'), async () => { await R.saveSettings(ns); if (!CLOUD) D.addLog('settings', u, ns); toast('已儲存', 'good'); });
  };
  v.querySelector('#sreset').onclick = e => busy(e.target, async () => {
    await R.saveSettings({ ...D.DEFAULT_SETTINGS, ...(CLOUD ? { studentEmailPattern: s.studentEmailPattern || '' } : {}) });
    toast('已恢復預設', 'good'); await adminSettings(v, u);
  });
}

async function adminAccounts(v, u, alive = () => true) {
  const list = await R.listStaff();
  if (!alive()) return;
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="aform"><h2>➕ 新增老師帳號</h2>
      ${CLOUD ? '<label>學校 Google 信箱<input name="email" type="email" required placeholder="例如 wang@abc.tp.edu.tw"></label>' : ''}
      <label>姓名<input name="name" required placeholder="例如 張老師"></label>
      <label>身分<select name="role"><option value="teacher">老師</option><option value="admin">註冊組</option></select></label>
      <button class="btn primary">新增</button>
      <p class="note">${CLOUD ? '新增後，老師用這個信箱的 Google 帳號登入，就會自動成為老師。' : '試玩版只需要姓名。正式版改用學校信箱，老師用自己的 Google 帳號登入。'}</p>
    </form>
    <div class="panel"><h2>👩‍🏫 帳號列表</h2>
      <table class="tbl"><thead><tr><th>姓名</th>${CLOUD ? '<th>信箱</th>' : ''}<th>身分</th><th></th></tr></thead><tbody>
      ${list.map((x, i) => `<tr><td>${esc(x.name)}</td>${CLOUD ? `<td>${esc(x.email)}</td>` : ''}<td>${ROLE[x.role] || x.role}</td><td>${x.id !== u.id && x.email !== u.email ? `<button class="btn ghost sm" type="button" data-del="${i}">移除</button>` : '（目前登入）'}</td></tr>`).join('')}
      </tbody></table></div>
  </div>`;
  v.querySelector('#aform').onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target);
    busy(e.target.querySelector('button'), async () => {
      await R.addStaff({ email: String(f.get('email') || '').trim(), name: f.get('name').trim(), role: f.get('role') });
      toast('已新增', 'good'); await adminAccounts(v, u);
    });
  };
  v.onclick = async e => {
    const i = e.target.closest('[data-del]')?.dataset.del; if (i === undefined || !(await ask('確定移除？', { ok: '移除', danger: true }))) return;
    busy(e.target, async () => { await R.removeStaff(list[i].id); await adminAccounts(v, u); });
  };
}

async function adminData(v, u) {
  const stamp = () => new Date().toISOString().slice(0, 10);
  if (CLOUD) {
    v.innerHTML = `
    <div class="panel narrow">
      <h2>💾 資料備份</h2>
      <p>資料存在雲端資料庫，所有裝置共用。建議每次段考後下載一份備份。</p>
      <div class="row wrap">
        <button class="btn primary" id="exp">下載雲端備份（JSON）</button>
        <button class="btn ghost" id="expb">備份含最近一年的對戰紀錄</button>
      </div>
      <p class="note">備份會讀取整個資料庫：學生 1,000 人大約讀取幾千列，D1 每天的免費額度是 500 萬列，不用擔心。</p>
      <hr>
      <h3>從試玩版搬資料</h3>
      <p class="note">在試玩版的「註冊組 › 資料備份」匯出的檔案，可以把<b>題庫、教室（保留原本的編號）、數值設定</b>搬上雲端。成績請用「成績匯入」上傳原始的 CSV。</p>
      <label class="btn ghost">選擇試玩版備份檔<input type="file" id="imp" accept=".json" hidden></label>
    </div>`;
    v.querySelector('#exp').onclick = e => busy(e.target, async () => D.downloadFile(`xueba-cloud-backup-${stamp()}.json`, JSON.stringify(await R.exportCloud(false), null, 1), 'application/json'));
    v.querySelector('#expb').onclick = e => busy(e.target, async () => D.downloadFile(`xueba-cloud-backup-with-battles-${stamp()}.json`, JSON.stringify(await R.exportCloud(true), null, 1), 'application/json'));
    v.querySelector('#imp').onchange = async e => {
      let obj;
      try { obj = JSON.parse(await readFile(e.target.files[0])); if (!Array.isArray(obj.banks)) throw 0; }
      catch { return toast('備份檔格式不正確', 'bad'); }
      if (!(await ask(`要把 ${obj.banks.length} 個題庫、${(obj.rooms || []).length} 個教室搬上雲端嗎？同編號的教室會被覆蓋。`, { ok: '搬上雲端' }))) return;
      try { const r = await R.importDemoBackup(obj); toast(`已搬上雲端：題庫 ${r.banks} 個、教室 ${r.rooms} 個${r.settings ? '、數值設定' : ''}`, 'good'); }
      catch (err) { toast(err.message, 'bad'); }
    };
    return;
  }
  const d = D.getDB();
  v.innerHTML = `
  <div class="panel narrow">
    <h2>💾 資料備份</h2>
    <p>試玩版的資料存在這台電腦的瀏覽器裡。正式版會存在雲端資料庫，所有裝置共用。</p>
    <ul class="kv"><li>學生<b>${d.students.length}</b></li><li>題庫<b>${d.banks.length}</b></li><li>教室<b>${d.rooms.length}</b></li><li>紀錄<b>${d.logs.length}</b></li></ul>
    <div class="row wrap">
      <button class="btn primary" id="exp">匯出完整備份（JSON）</button>
      <label class="btn ghost">匯入備份<input type="file" id="imp" accept=".json" hidden></label>
      <button class="btn danger" id="clearlogs">清除所有紀錄</button>
      <button class="btn danger" id="reset">重設為示範資料</button>
    </div>
    <p class="note">正式版上線後，在正式網站的「註冊組 › 資料備份」選這個備份檔，就能把題庫和教室搬上雲端。</p>
  </div>`;
  v.querySelector('#exp').onclick = () => D.downloadFile(`xueba-backup-${stamp()}.json`, JSON.stringify(d, null, 1), 'application/json');
  v.querySelector('#imp').onchange = async e => {
    try {
      const obj = JSON.parse(await readFile(e.target.files[0]));
      if (!obj.version || !Array.isArray(obj.students)) throw 0;
      D.replaceDB(obj); session.set(null); toast('已匯入備份，請重新登入', 'good'); go('#/');
    } catch { toast('備份檔格式不正確', 'bad'); }
  };
  v.querySelector('#clearlogs').onclick = async () => { if (await ask('確定清除所有作答與登入紀錄？建議先匯出備份。', { ok: '清除', danger: true })) { d.logs = []; D.save(); adminData(v, u); } };
  v.querySelector('#reset').onclick = async () => { if (await ask('所有資料會被示範資料取代，確定？', { ok: '重設', danger: true })) { D.resetDemo(); session.set(null); go('#/'); } };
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
            <select id="fclass"><option value="">${CLOUD ? '選擇班級' : '全部班級'}</option>${classes.map(c => `<option>${esc(c)}</option>`).join('')}</select>
            <select id="froom"><option value="">全部教室</option>${rooms.map(r => `<option value="${esc(r.id)}">${esc(r.name)}（#${esc(r.code)}）</option>`).join('')}</select>
            <select id="fdays">${[[7, '最近 7 天'], [30, '最近 30 天'], [90, '最近 90 天'], [365, '最近一年']].map(([d, t]) => `<option value="${d}" ${d === 30 ? 'selected' : ''}>${t}</option>`).join('')}</select>
            <button class="btn ghost sm" id="expsum">匯出學生總表 CSV</button>
            <button class="btn ghost sm" id="explog">匯出作答明細 CSV</button>
          </div>
        </div>
        <div id="abody"></div>
        <p class="note">點學生那一列可看完整作答紀錄。紀錄包含：登入、進入教室、每一題的題目、星級、作答選項、對錯與作答秒數、每場對戰結果。${CLOUD ? '「登入」是累計次數。' : ''}</p>
      </div>
    </section>`;
    const fc = app.querySelector('#fclass'), fr = app.querySelector('#froom'), fd = app.querySelector('#fdays');
    const body = app.querySelector('#abody');
    let rows = [], data = null, seq = 0;
    const compute = async () => {
      const my = ++seq;
      if (CLOUD && !fc.value && !fr.value) { rows = []; data = null; body.innerHTML = '<p class="empty">請先選擇班級或教室。<br><small>（每次查詢大約讀取「學生人數 × 2 ＋ 期間內場數」列資料）</small></p>'; return; }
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
        ${rows.map((r, i) => `<tr data-i="${i}"><td>${esc(r.s.studentNo)}</td><td><b>${esc(r.s.name)}</b></td><td>${esc(r.s.className)}</td><td>${r.logins}</td><td>${r.last ? fmtTime(r.last) : '—'}</td><td>${r.n}</td><td class="ok">${r.ok}</td><td class="ng">${r.wrong}</td>
          <td><div class="rate"><i style="width:${r.rate}%"></i><span>${r.n ? r.rate + '%' : '—'}</span></div></td>
          ${r.byStar.map(([o, n]) => `<td class="${n ? (o / n >= .7 ? 'good' : o / n < .4 ? 'weak' : '') : 'dim'}">${n ? pct(o, n) + '%' : '—'}</td>`).join('')}
          <td>${r.avgSec || '—'}</td><td>${r.wins}/${r.battles}</td></tr>`).join('') || '<tr><td colspan="16" class="empty">這段期間沒有資料</td></tr>'}</tbody></table></div>
        ${CLOUD ? `<p class="note">這次查詢讀取資料庫 ${data.reads} 列（每天免費 500 萬列）。</p>` : ''}`;
    };
    await compute();
    fc.onchange = compute; fr.onchange = compute; fd.onchange = compute;
    body.addEventListener('click', async e => {
      const tr = e.target.closest('#atbl tr[data-i]'); if (!tr) return;
      const r = rows[Number(tr.dataset.i)];
      const m = modal(`${esc(r.s.name)} 的學習紀錄`, loadingHTML(), { wide: true });
      let logs;
      try { logs = await R.studentTimeline(r.s.studentNo); } catch (err) { m.el.innerHTML = `<p class="empty">${esc(err.message)}</p>`; return; }
      const T = { login: '🔑 登入', logout: '🚪 登出', enter_room: '🏟 進入教室', battle_start: '⚔ 開始對戰', battle_end: '🏁 對戰結束', answer: '✏ 作答' };
      const wrongSubj = {};
      logs.filter(l => l.type === 'answer' && !l.correct).forEach(l => { wrongSubj[l.subject || '未分類'] = (wrongSubj[l.subject || '未分類'] || 0) + 1; });
      m.el.innerHTML = `
        <div class="kpis sm"><div><b>${r.n}</b><span>作答</span></div><div><b class="ok">${r.ok}</b><span>答對</span></div><div><b class="ng">${r.wrong}</b><span>答錯</span></div><div><b>${r.rate}%</b><span>正確率</span></div><div><b>${r.logins}</b><span>登入次數</span></div></div>
        ${Object.keys(wrongSubj).length ? `<p class="note">答錯最多的科目：${Object.entries(wrongSubj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${esc(k)}</b> ${n} 題`).join('、')}</p>` : ''}
        <table class="tbl"><thead><tr><th>時間</th><th>事件</th><th>內容</th></tr></thead><tbody>
        ${logs.map(l => `<tr><td>${fmtTime(l.ts)}</td><td>${T[l.type] || esc(l.type)}</td><td>${l.type === 'answer'
          ? `<span class="${l.correct ? 'ok' : 'ng'}">${l.correct ? '✔' : '✘'}</span> ${'★'.repeat(l.star)} ${({ atk: '攻', def: '防', skl: '技' })[l.cardType] || ''}｜${esc(excerpt(l.questionText, 30))}｜選 ${l.chosen >= 0 ? 'ABCD'[l.chosen] : '未答'}／正解 ${'ABCD'[l.correctIndex] || '—'}｜${Math.round((l.timeMs || 0) / 1000)} 秒`
          : l.type === 'battle_end' ? `${{ win: '勝利', lose: '落敗', quit: '中途離開' }[l.result] || '—'}｜${esc(l.roomName || '')}｜vs ${esc(l.opponent || '')}｜答對 ${l.correctCount ?? 0}/${l.answered ?? 0}`
            : esc(l.roomName || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">尚無紀錄</td></tr>'}
        </tbody></table>`;
    });
    app.querySelector('#expsum').onclick = () => {
      if (!rows.length) return toast('沒有資料可匯出', 'bad');
      D.downloadFile('學霸_學生總表.csv', D.toCSV([['學號', '姓名', '班級', '登入次數', '作答題數', '答對', '答錯', '正確率%', '1星正確率', '2星正確率', '3星正確率', '4星正確率', '5星正確率', '平均作答秒數', '對戰場數', '勝場'],
      ...rows.map(r => [r.s.studentNo, r.s.name, r.s.className, r.logins, r.n, r.ok, r.wrong, r.rate, ...r.byStar.map(([o, n]) => n ? pct(o, n) : ''), r.avgSec, r.battles, r.wins])]));
    };
    app.querySelector('#explog').onclick = () => {
      if (!data?.answers.length) return toast('沒有資料可匯出', 'bad');
      D.downloadFile('學霸_作答明細.csv', D.toCSV([['時間', '學號', '姓名', '班級', '教室', '科目', '星級', '卡牌', '題目', '作答', '正解', '對錯', '超時', '作答秒數'],
      ...data.answers.map(l => [new Date(l.ts).toLocaleString('zh-TW'), l.studentNo, l.name, l.className, l.roomName, l.subject, l.star, ({ atk: '攻擊', def: '防禦', skl: '技能' })[l.cardType], l.questionText, l.chosen >= 0 ? 'ABCD'[l.chosen] : '', 'ABCD'[l.correctIndex] || '', l.correct ? '對' : '錯', l.timeout ? '是' : '', Math.round((l.timeMs || 0) / 100) / 10])]));
    };
  });
}

route();
