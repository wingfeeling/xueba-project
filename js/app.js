// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 頁面與路由
// ─────────────────────────────────────────────────────────────
import * as D from './data.js';
import { startBattle, cardHTML, avatarHTML, excerpt } from './battle.js';

const esc = D.esc;
const app = document.getElementById('app');
const topbar = document.getElementById('topbar');
let cleanup = null;
let pendingBattle = null;

const ROLE = { student: '學生', teacher: '老師', admin: '註冊組' };

const session = {
  get() { try { return JSON.parse(sessionStorage.getItem('xueba_user')); } catch { return null; } },
  set(u) { u ? sessionStorage.setItem('xueba_user', JSON.stringify(u)) : sessionStorage.removeItem('xueba_user'); },
};

function toast(msg, type = '') {
  const el = document.createElement('div'); el.className = 'toast ' + type; el.textContent = msg;
  document.getElementById('toast-root').appendChild(el);
  setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3100);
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

const fmtTime = ts => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

// ── 路由 ──────────────────────────────────────────────────
function go(h) { if (location.hash === h) route(); else location.hash = h; }
window.addEventListener('hashchange', route);

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  document.getElementById('modal-root').innerHTML = '';
  const user = session.get();
  const [, name = '', arg = ''] = location.hash.split('/');
  renderTop(user, name);
  if (!user) return viewLogin();
  document.body.dataset.view = name || 'home';
  switch (name) {
    case 'room': return viewRoom(arg);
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
  topbar.querySelector('#logout').onclick = () => { D.addLog('logout', user); session.set(null); go('#/'); };
}

// ── 登入 ──────────────────────────────────────────────────
function viewLogin() {
  const d = D.getDB();
  const staff = d.users;
  app.innerHTML = `
  <section class="login">
    <div class="hero-logo"><h1 data-text="學霸">學霸</h1><p>XUEBA・用你的實力，打出你的成績</p></div>
    <div class="login-box panel">
      <div class="tabs"><button class="on" data-tab="stu">我是學生</button><button data-tab="staff">老師／註冊組</button></div>
      <form class="tab-body" data-body="stu">
        <label>學號<input name="no" required placeholder="例如 11201" autocomplete="off"></label>
        <label>姓名<input name="name" required placeholder="例如 陳冠宇" autocomplete="off"></label>
        <button class="btn primary big">進入戰場 ⚔</button>
        <p class="note">試玩：學號 <code>11201</code>、姓名 <code>陳冠宇</code>（或 11202 林欣妤…）</p>
      </form>
      <form class="tab-body hidden" data-body="staff">
        <label>帳號<select name="acc">${staff.map(u => `<option value="${u.id}">${esc(u.name)}（${ROLE[u.role]}）</option>`).join('')}</select></label>
        <button class="btn primary big">登入</button>
        <p class="note">原型版：免密碼直接選帳號。正式版改用 Firebase 帳號登入。</p>
      </form>
    </div>
    <div class="login-cards">
      ${cardHTML({ type: 'atk', star: 3, q: { text: '解方程式 2x + 6 = 20，x = ？' } })}
      ${cardHTML({ type: 'def', star: 4, q: { text: 'The book, ___ cover is red, is mine.' } })}
      ${cardHTML({ type: 'skl', star: 5, skill: 'heal', q: { text: '「蒹葭蒼蒼，白露為霜」出自？' } })}
    </div>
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
  const st = D.statsOf(stu), s = D.getDB().settings;
  return `
    <div class="statgrid">
      <div class="stat hp"><span>❤ 血量</span><b>${st.hp.toLocaleString()}</b><small>段考總成績 ${stu.total} × ${s.hpMul}</small></div>
      <div class="stat atk"><span>⚔ 攻擊力</span><b>${st.atk}</b><small>(國文 ${stu.chinese} + 英文 ${stu.english}) ÷ 2</small></div>
      <div class="stat def"><span>🛡 防禦力</span><b>${st.def}</b><small>數學 ${stu.math} × ${s.defMul}</small></div>
    </div>`;
}

function myRecord(userId) {
  const logs = D.getDB().logs.filter(l => l.userId === userId);
  const ans = logs.filter(l => l.type === 'answer');
  const ok = ans.filter(l => l.correct).length;
  const battles = logs.filter(l => l.type === 'battle_end');
  return { answered: ans.length, ok, wrong: ans.length - ok, battles: battles.length, wins: battles.filter(b => b.result === 'win').length };
}

function viewStudentHome() {
  const u = session.get();
  const stu = D.findStudent(u.studentNo);
  if (!stu) { session.set(null); return go('#/'); }
  const rec = myRecord(u.id);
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
}

function roomFinderHTML() {
  return `
  <div class="panel">
    <div class="sec-head"><h2>🏟 進入教室</h2>
      <form class="code-join"><input name="code" inputmode="numeric" maxlength="6" placeholder="輸入 6 位數教室編號"><button class="btn primary">進入</button></form>
    </div>
    <input class="search" id="roomq" placeholder="🔍 搜尋教室名稱…">
    <div class="room-list" id="roomlist"></div>
  </div>`;
}
function bindRoomFinder() {
  const d = D.getDB();
  const list = app.querySelector('#roomlist');
  const draw = q => {
    const rooms = D.searchRooms(q);
    list.innerHTML = rooms.length ? rooms.map(r => {
      const b = d.banks.find(x => x.id === r.bankId);
      return `<a class="room-card" href="#/room/${r.id}">
        <div class="rc-code">#${esc(r.code)}</div>
        <div class="rc-name">${esc(r.name)}</div>
        <div class="rc-meta">📚 ${esc(b?.name || '題庫已刪除')}・${b ? b.questions.length : 0} 題</div>
        <div class="rc-meta">👩‍🏫 ${esc(r.ownerName || '')}</div></a>`;
    }).join('') : '<p class="empty">找不到符合的教室</p>';
  };
  draw('');
  app.querySelector('#roomq').oninput = e => draw(e.target.value);
  app.querySelector('.code-join').onsubmit = e => {
    e.preventDefault();
    const code = new FormData(e.target).get('code').trim();
    const r = d.rooms.find(x => x.code === code);
    if (!r) return toast('找不到這個教室編號', 'bad');
    go('#/room/' + r.id);
  };
}

// ── 教室 ──────────────────────────────────────────────────
function viewRoom(id) {
  const d = D.getDB(), u = session.get();
  const room = d.rooms.find(r => r.id === id);
  if (!room) { toast('教室不存在', 'bad'); return go('#/home'); }
  const bank = d.banks.find(b => b.id === room.bankId);
  D.addLog('enter_room', u, { roomId: room.id, roomName: room.name });
  const counts = bank ? D.bankStarCount(bank) : [0, 0, 0, 0, 0];
  const me = u.role === 'student' ? D.findStudent(u.studentNo) : null;
  const ends = d.logs.filter(l => l.type === 'battle_end' && l.roomId === room.id).slice(-8).reverse();
  const others = d.students.filter(s => !me || s.studentNo !== me.studentNo);

  app.innerHTML = `
  <section class="page">
    <div class="room-head panel">
      <div><div class="rh-code">教室編號 <b>#${esc(room.code)}</b></div><h1>${esc(room.name)}</h1>
        <div class="rh-bank">📚 使用題庫：<b>${esc(bank?.name || '（題庫已刪除）')}</b></div></div>
      <div class="star-dist">${counts.map((c, i) => `<div><span>${'★'.repeat(i + 1)}</span><b>${c}</b></div>`).join('')}</div>
    </div>
    ${!bank || !bank.questions.length ? '<div class="panel warnbox">這個教室的題庫沒有題目，請老師先匯入題庫。</div>' : `
    <div class="room-grid">
      <div class="panel">
        <h2>⚔ 選擇對手</h2>
        ${me ? '' : `<label class="pick">我方（玩家 1）<select id="p1">${d.students.map(s => `<option value="${s.studentNo}">${esc(s.className)} ${esc(s.name)}</option>`).join('')}</select></label>`}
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
        <div class="rules">
          <h3>規則速覽</h3>
          <ul>
            <li>點卡牌 → 回答四選一題目，答對才發動。</li>
            <li>每回合只能出 <b>1 張攻擊牌</b>，防禦、技能牌不限。</li>
            <li>傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級。</li>
            <li>按「回合結束」後，對手有 <b>${d.settings.turnSeconds} 秒</b>，超時視同放棄攻擊。</li>
            <li>技能牌在下一回合生效。</li>
            <li>每回合結束會公布本回合的答案 ${d.settings.revealSeconds} 秒；對戰結束後可以回顧整場題目。</li>
          </ul>
        </div>
      </div>
    </div>`}
  </section>`;
  if (!bank || !bank.questions.length) return;

  const list = app.querySelector('#opplist');
  const draw = q => {
    q = (q || '').trim();
    const arr = others.filter(s => !q || s.name.includes(q) || s.studentNo.includes(q) || (s.className || '').includes(q));
    list.innerHTML = arr.map(s => {
      const st = D.statsOf(s);
      return `<div class="opp">${avatarHTML(s.name)}<div><b>${esc(s.name)}</b><small>${esc(s.className)}・${esc(s.studentNo)}</small>
        <div class="mini"><span class="hp">❤ ${st.hp.toLocaleString()}</span><span class="atk">⚔ ${st.atk}</span><span class="def">🛡 ${st.def}</span></div></div>
        <button class="btn primary sm" data-opp="${s.studentNo}">挑戰</button></div>`;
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
    const asUser = s => ({ id: 'stu_' + s.studentNo, role: 'student', name: s.name, studentNo: s.studentNo, className: s.className });
    // 學生本人登入 → 用本人帳號記錄；老師試玩 → 不記到學生名下
    const proxy = s => ({ ...asUser(s), id: u.id + '_as_' + s.studentNo, role: u.role, name: `${u.name}（代 ${s.name}）` });
    const p1user = me ? u : proxy(p1s);
    pendingBattle = {
      room, bank, mode,
      p1: { student: p1s, user: p1user },
      p2: { student: p2s, user: mode === 'local' ? (me ? asUser(p2s) : proxy(p2s)) : null },
    };
    go('#/battle');
  };
}

function viewBattle() {
  if (!pendingBattle) return go('#/home');
  const cfg = pendingBattle;
  const u = session.get();
  cfg.p1.user.id && D.addLog('battle_start', cfg.p1.user, { roomId: cfg.room.id, roomName: cfg.room.name, opponent: cfg.p2.student.name, mode: cfg.mode });
  if (cfg.mode === 'local') D.addLog('battle_start', cfg.p2.user, { roomId: cfg.room.id, roomName: cfg.room.name, opponent: cfg.p1.student.name, mode: cfg.mode });
  app.innerHTML = '<div id="battle-root"></div>';
  const b = startBattle(app.querySelector('#battle-root'), {
    ...cfg,
    onExit: () => go('#/room/' + cfg.room.id),
    onRematch: () => go('#/battle'),
  });
  cleanup = () => b.destroy();
  void u;
}

// ── 老師：教室／題庫 ─────────────────────────────────────
function tabsHTML(base, tabs, cur) {
  return `<div class="page-tabs">${tabs.map(([k, t]) => `<a href="#/${base}/${k}" class="${k === cur ? 'on' : ''}">${t}</a>`).join('')}</div>`;
}

function viewTeacher(tab) {
  const u = session.get();
  app.innerHTML = `<section class="page">${tabsHTML('teacher', [['rooms', '🏟 教室管理'], ['banks', '📚 題庫管理']], tab)}<div id="tview"></div></section>`;
  const v = app.querySelector('#tview');
  if (tab === 'banks') return teacherBanks(v, u);
  return teacherRooms(v, u);
}

function teacherRooms(v, u) {
  const d = D.getDB();
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="newroom">
      <h2>➕ 建立教室</h2>
      <label>教室名稱<input name="name" required maxlength="30" placeholder="例如 一年一班 英文擂台"></label>
      <label>使用題庫<select name="bank" required>${d.banks.map(b => `<option value="${b.id}">${esc(b.name)}（${b.questions.length} 題）</option>`).join('')}</select></label>
      <button class="btn primary">建立並產生教室編號</button>
      <p class="note">系統會自動產生 6 位數編號，學生可用編號或名稱搜尋進入。</p>
    </form>
    <div class="panel">
      <h2>🏟 全部教室</h2>
      <table class="tbl"><thead><tr><th>編號</th><th>名稱</th><th>題庫</th><th>建立者</th><th></th></tr></thead><tbody>
      ${d.rooms.slice().reverse().map(r => {
    const b = d.banks.find(x => x.id === r.bankId);
    return `<tr><td><b class="code">#${esc(r.code)}</b></td><td><a href="#/room/${r.id}">${esc(r.name)}</a></td><td>${esc(b?.name || '—')}</td><td>${esc(r.ownerName || '')}</td>
          <td>${r.ownerId === u.id || u.role === 'admin' ? `<button class="btn ghost sm" data-del="${r.id}">刪除</button>` : ''}</td></tr>`;
  }).join('')}
      </tbody></table>
    </div>
  </div>`;
  v.querySelector('#newroom').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (!d.banks.length) return toast('請先匯入題庫', 'bad');
    const r = D.createRoom({ name: f.get('name').trim(), bankId: f.get('bank'), ownerId: u.id, ownerName: u.name });
    D.addLog('create_room', u, { roomId: r.id, roomName: r.name });
    toast(`教室已建立，編號 #${r.code}`, 'good');
    teacherRooms(v, u);
  };
  v.onclick = e => {
    const id = e.target.closest('[data-del]')?.dataset.del; if (!id) return;
    if (!confirm('確定刪除這個教室？（作答紀錄會保留）')) return;
    d.rooms = d.rooms.filter(r => r.id !== id); D.save(); teacherRooms(v, u);
  };
}

function teacherBanks(v, u) {
  const d = D.getDB();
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
      <div class="bank-list">${d.banks.map(b => {
    const c = D.bankStarCount(b);
    return `<div class="bank"><div><b>${esc(b.name)}</b><small>${esc(b.subject || '')}・${esc(b.ownerName || '')}・共 ${b.questions.length} 題</small>
          <div class="star-dist sm">${c.map((n, i) => `<div><span>${i + 1}★</span><b>${n}</b></div>`).join('')}</div></div>
          <div class="bank-btns"><button class="btn ghost sm" data-view="${b.id}">檢視</button>${b.ownerId === u.id || u.role === 'admin' ? `<button class="btn ghost sm" data-delbank="${b.id}">刪除</button>` : ''}</div></div>`;
  }).join('') || '<p class="empty">尚無題庫</p>'}</div>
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
    D.addBank({ name: f.get('name').trim(), subject: f.get('subject').trim(), questions, ownerId: u.id, ownerName: u.name });
    D.addLog('import_bank', u, { count: questions.length });
    if (errors.length) modal('部分題目未匯入', `<p>成功匯入 ${questions.length} 題，以下 ${errors.length} 列有問題：</p><ul class="errs">${errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
    else toast(`成功匯入 ${questions.length} 題`, 'good');
    teacherBanks(v, u);
  };
  v.onclick = e => {
    const vid = e.target.closest('[data-view]')?.dataset.view;
    const did = e.target.closest('[data-delbank]')?.dataset.delbank;
    if (did) {
      if (d.rooms.some(r => r.bankId === did) && !confirm('有教室正在使用這個題庫，刪除後那些教室將無法對戰。確定刪除？')) return;
      if (!d.rooms.some(r => r.bankId === did) && !confirm('確定刪除這個題庫？')) return;
      d.banks = d.banks.filter(b => b.id !== did); D.save(); teacherBanks(v, u); return;
    }
    if (!vid) return;
    const b = d.banks.find(x => x.id === vid);
    const m = modal(esc(b.name), `<table class="tbl qtbl"><thead><tr><th>星級</th><th>題目</th><th>選項</th><th>答案</th><th></th></tr></thead><tbody>
      ${b.questions.slice().sort((x, y) => x.star - y.star).map(q => `<tr><td class="stars">${'★'.repeat(q.star)}</td><td>${esc(q.text)}<small>${esc(q.subject || '')}</small></td>
      <td class="opts">${q.options.map((o, k) => `<span class="${k === q.answer ? 'ans' : ''}">${'ABCD'[k]}. ${esc(o)}</span>`).join('')}</td><td><b>${'ABCD'[q.answer]}</b></td>
      <td>${b.ownerId === u.id || u.role === 'admin' ? `<button class="btn ghost sm" data-delq="${q.id}">刪</button>` : ''}</td></tr>`).join('')}</tbody></table>`, { wide: true });
    m.el.onclick = ev => {
      const qid = ev.target.closest('[data-delq]')?.dataset.delq; if (!qid) return;
      b.questions = b.questions.filter(q => q.id !== qid); D.save();
      ev.target.closest('tr').remove();
    };
  };
}

// ── 註冊組 ────────────────────────────────────────────────
function viewAdmin(tab) {
  const u = session.get();
  app.innerHTML = `<section class="page">${tabsHTML('admin', [['grades', '📥 成績匯入'], ['settings', '⚙ 數值設定'], ['accounts', '👩‍🏫 老師帳號'], ['data', '💾 資料備份']], tab)}<div id="aview"></div></section>`;
  const v = app.querySelector('#aview');
  ({ grades: adminGrades, settings: adminSettings, accounts: adminAccounts, data: adminData }[tab] || adminGrades)(v, u);
}

function adminGrades(v, u) {
  const d = D.getDB();
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="gform">
      <h2>📥 匯入全校段考成績</h2>
      <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
      <label>或從 Excel 複製貼上<textarea name="paste" rows="6" placeholder="學號,姓名,班級,國文,英文,數學,段考總成績,考試名稱"></textarea></label>
      <div class="row"><button class="btn primary">匯入／更新</button><a class="btn ghost" href="samples/grades_sample.csv" download>下載範例檔</a></div>
      <p class="note">必要欄位：<b>學號、姓名、國文、英文、數學</b>；建議附上 <b>段考總成績</b>（沒有時以三科加總計算）。同學號會更新成新成績。</p>
    </form>
    <div class="panel">
      <div class="sec-head"><h2>🎓 學生數值（${d.students.length} 人）</h2><input class="search sm" id="sq" placeholder="🔍 搜尋"></div>
      <div class="tbl-wrap"><table class="tbl" id="stbl"></table></div>
    </div>
  </div>`;
  const tbl = v.querySelector('#stbl');
  const draw = q => {
    q = (q || '').trim();
    tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>班級</th><th>國</th><th>英</th><th>數</th><th>總分</th><th class="hp">血量</th><th class="atk">攻擊</th><th class="def">防禦</th></tr></thead><tbody>
    ${d.students.filter(s => !q || s.name.includes(q) || s.studentNo.includes(q) || (s.className || '').includes(q)).map(s => {
      const st = D.statsOf(s);
      return `<tr><td>${esc(s.studentNo)}</td><td>${esc(s.name)}</td><td>${esc(s.className)}</td><td>${s.chinese}</td><td>${s.english}</td><td>${s.math}</td><td>${s.total}</td><td class="hp">${st.hp.toLocaleString()}</td><td class="atk">${st.atk}</td><td class="def">${st.def}</td></tr>`;
    }).join('')}</tbody>`;
  };
  draw('');
  v.querySelector('#sq').oninput = e => draw(e.target.value);
  v.querySelector('#gform').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const file = f.get('file');
    const text = file && file.size ? await readFile(file) : f.get('paste');
    if (!String(text || '').trim()) return toast('請上傳檔案或貼上內容', 'bad');
    const r = D.importGrades(text);
    D.addLog('import_grades', u, { added: r.added, updated: r.updated });
    if (r.errors.length) modal('匯入結果', `<p>新增 ${r.added} 人、更新 ${r.updated} 人。以下資料未匯入：</p><ul class="errs">${r.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`);
    else toast(`新增 ${r.added} 人、更新 ${r.updated} 人`, 'good');
    adminGrades(v, u);
  };
}

function adminSettings(v, u) {
  const s = D.getDB().settings;
  v.innerHTML = `
  <form class="panel narrow" id="sform">
    <h2>⚙ 數值設定</h2>
    <div class="formula"><b>❤ 血量</b> = 段考總成績 × <input type="number" step="0.1" name="hpMul" value="${s.hpMul}"></div>
    <div class="formula"><b>⚔ 攻擊力</b> = (國文 + 英文) ÷ 2</div>
    <div class="formula"><b>🛡 防禦力</b> = 數學 × <input type="number" step="0.1" name="defMul" value="${s.defMul}"></div>
    <hr>
    <div class="formula"><b>預設手牌</b><input type="number" name="handSize" min="1" max="12" value="${s.handSize}"> 張</div>
    <div class="formula"><b>技能影響後最少</b><input type="number" name="handMin" min="1" max="12" value="${s.handMin}"> 張，<b>最多</b><input type="number" name="handMax" min="1" max="15" value="${s.handMax}"> 張</div>
    <div class="formula"><b>回合結束看答案</b><input type="number" name="revealSeconds" min="0" max="30" value="${s.revealSeconds}"> 秒</div>
    <div class="formula"><b>每回合時間</b><input type="number" name="turnSeconds" min="10" max="300" value="${s.turnSeconds}"> 秒</div>
    <div class="row"><button class="btn primary">儲存</button><button type="button" class="btn ghost" id="sreset">恢復預設</button></div>
  </form>`;
  const f = v.querySelector('#sform');
  f.onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(f), n = k => Number(fd.get(k));
    const ns = { hpMul: n('hpMul'), defMul: n('defMul'), handSize: n('handSize'), handMin: n('handMin'), handMax: n('handMax'), turnSeconds: n('turnSeconds'), revealSeconds: n('revealSeconds') };
    if (ns.handMin > ns.handSize || ns.handSize > ns.handMax) return toast('需符合：最少 ≤ 預設 ≤ 最多', 'bad');
    D.getDB().settings = ns; D.save(); D.addLog('settings', u, ns); toast('已儲存', 'good');
  };
  v.querySelector('#sreset').onclick = () => { D.getDB().settings = { ...D.DEFAULT_SETTINGS }; D.save(); adminSettings(v, u); toast('已恢復預設', 'good'); };
}

function adminAccounts(v, u) {
  const d = D.getDB();
  v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="aform"><h2>➕ 新增老師帳號</h2>
      <label>姓名<input name="name" required placeholder="例如 張老師"></label>
      <label>身分<select name="role"><option value="teacher">老師</option><option value="admin">註冊組</option></select></label>
      <button class="btn primary">新增</button>
      <p class="note">正式版會改成寄送邀請信，由老師用學校信箱登入（Firebase Authentication）。</p>
    </form>
    <div class="panel"><h2>👩‍🏫 帳號列表</h2>
      <table class="tbl"><thead><tr><th>姓名</th><th>身分</th><th></th></tr></thead><tbody>
      ${d.users.map(x => `<tr><td>${esc(x.name)}</td><td>${ROLE[x.role]}</td><td>${x.id !== u.id ? `<button class="btn ghost sm" data-del="${x.id}">移除</button>` : '（目前登入）'}</td></tr>`).join('')}
      </tbody></table></div>
  </div>`;
  v.querySelector('#aform').onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target);
    d.users.push({ id: D.uid('u'), role: f.get('role'), name: f.get('name').trim() }); D.save(); adminAccounts(v, u);
  };
  v.onclick = e => {
    const id = e.target.closest('[data-del]')?.dataset.del; if (!id || !confirm('確定移除？')) return;
    d.users = d.users.filter(x => x.id !== id); D.save(); adminAccounts(v, u);
  };
}

function adminData(v, u) {
  const d = D.getDB();
  v.innerHTML = `
  <div class="panel narrow">
    <h2>💾 資料備份</h2>
    <p>原型版的資料存在這台電腦的瀏覽器裡。正式版會存在雲端資料庫，所有裝置共用。</p>
    <ul class="kv"><li>學生<b>${d.students.length}</b></li><li>題庫<b>${d.banks.length}</b></li><li>教室<b>${d.rooms.length}</b></li><li>紀錄<b>${d.logs.length}</b></li></ul>
    <div class="row wrap">
      <button class="btn primary" id="exp">匯出完整備份（JSON）</button>
      <label class="btn ghost">匯入備份<input type="file" id="imp" accept=".json" hidden></label>
      <button class="btn danger" id="clearlogs">清除所有紀錄</button>
      <button class="btn danger" id="reset">重設為示範資料</button>
    </div>
  </div>`;
  v.querySelector('#exp').onclick = () => D.downloadFile(`xueba-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(d, null, 1), 'application/json');
  v.querySelector('#imp').onchange = async e => {
    try {
      const obj = JSON.parse(await readFile(e.target.files[0]));
      if (!obj.version || !Array.isArray(obj.students)) throw 0;
      localStorage.setItem('xueba_db_v1', JSON.stringify(obj)); location.reload();
    } catch { toast('備份檔格式不正確', 'bad'); }
  };
  v.querySelector('#clearlogs').onclick = () => { if (confirm('確定清除所有作答與登入紀錄？建議先匯出備份。')) { d.logs = []; D.save(); adminData(v, u); } };
  v.querySelector('#reset').onclick = () => { if (confirm('所有資料會被示範資料取代，確定？')) { D.resetDemo(); session.set(null); location.hash = '#/'; location.reload(); } };
}

// ── 學習分析 ──────────────────────────────────────────────
function viewAnalyticsPage() {
  const d = D.getDB();
  const classes = [...new Set(d.students.map(s => s.className))].filter(Boolean);
  app.innerHTML = `
  <section class="page">
    <div class="panel">
      <div class="sec-head"><h2>📊 學習分析</h2>
        <div class="row wrap">
          <select id="fclass"><option value="">全部班級</option>${classes.map(c => `<option>${esc(c)}</option>`).join('')}</select>
          <select id="froom"><option value="">全部教室</option>${d.rooms.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>
          <button class="btn ghost sm" id="expsum">匯出學生總表 CSV</button>
          <button class="btn ghost sm" id="explog">匯出作答明細 CSV</button>
        </div>
      </div>
      <div id="kpis" class="kpis"></div>
      <div id="bystar" class="bystar"></div>
      <div class="tbl-wrap"><table class="tbl clickable" id="atbl"></table></div>
      <p class="note">點學生那一列可看完整作答紀錄。紀錄包含：登入、進入教室、每一題的題目、星級、作答選項、對錯與作答秒數、每場對戰結果。</p>
    </div>
  </section>`;
  const fc = app.querySelector('#fclass'), fr = app.querySelector('#froom');
  let rows = [];
  const compute = () => {
    const cls = fc.value, room = fr.value;
    const studs = d.students.filter(s => !cls || s.className === cls);
    const logs = d.logs.filter(l => l.studentNo && l.role === 'student');
    const ans = logs.filter(l => l.type === 'answer' && (!room || l.roomId === room));
    rows = studs.map(s => {
      const mine = ans.filter(l => l.studentNo === s.studentNo);
      const ok = mine.filter(l => l.correct).length;
      const logins = logs.filter(l => l.studentNo === s.studentNo && l.type === 'login');
      const btl = logs.filter(l => l.studentNo === s.studentNo && l.type === 'battle_end' && (!room || l.roomId === room));
      const byStar = [1, 2, 3, 4, 5].map(k => { const a = mine.filter(l => l.star === k); return [a.filter(l => l.correct).length, a.length]; });
      const avgSec = mine.length ? Math.round(mine.reduce((a, l) => a + (l.timeMs || 0), 0) / mine.length / 100) / 10 : 0;
      return { s, n: mine.length, ok, wrong: mine.length - ok, rate: pct(ok, mine.length), logins: logins.length, last: logins.length ? logins[logins.length - 1].ts : 0, battles: btl.length, wins: btl.filter(b => b.result === 'win').length, byStar, avgSec };
    });
    const totN = rows.reduce((a, r) => a + r.n, 0), totOk = rows.reduce((a, r) => a + r.ok, 0);
    const active = rows.filter(r => r.logins).length;
    app.querySelector('#kpis').innerHTML = `
      <div><b>${active}/${rows.length}</b><span>曾登入人數</span></div>
      <div><b>${totN}</b><span>總作答題數</span></div>
      <div><b class="ok">${totOk}</b><span>答對</span></div>
      <div><b class="ng">${totN - totOk}</b><span>答錯</span></div>
      <div><b>${pct(totOk, totN)}%</b><span>整體正確率</span></div>`;
    const star = [1, 2, 3, 4, 5].map(k => { const a = ans.filter(l => l.star === k && (!cls || l.className === cls)); return [a.filter(l => l.correct).length, a.length]; });
    app.querySelector('#bystar').innerHTML = '<h3>各星級正確率</h3>' + star.map(([o, n], i) => `
      <div class="bar-row"><span>${'★'.repeat(i + 1)}</span><div class="bar"><i style="width:${pct(o, n)}%"></i></div><b>${n ? pct(o, n) + '%' : '—'}</b><small>${o}/${n}</small></div>`).join('');
    app.querySelector('#atbl').innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>班級</th><th>登入</th><th>最後登入</th><th>作答</th><th>對</th><th>錯</th><th>正確率</th><th>1★</th><th>2★</th><th>3★</th><th>4★</th><th>5★</th><th>平均秒數</th><th>勝/場</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr data-i="${i}"><td>${esc(r.s.studentNo)}</td><td><b>${esc(r.s.name)}</b></td><td>${esc(r.s.className)}</td><td>${r.logins}</td><td>${r.last ? fmtTime(r.last) : '—'}</td><td>${r.n}</td><td class="ok">${r.ok}</td><td class="ng">${r.wrong}</td>
        <td><div class="rate"><i style="width:${r.rate}%"></i><span>${r.n ? r.rate + '%' : '—'}</span></div></td>
        ${r.byStar.map(([o, n]) => `<td class="${n ? (o / n >= .7 ? 'good' : o / n < .4 ? 'weak' : '') : 'dim'}">${n ? pct(o, n) + '%' : '—'}</td>`).join('')}
        <td>${r.avgSec || '—'}</td><td>${r.wins}/${r.battles}</td></tr>`).join('')}</tbody>`;
  };
  compute();
  fc.onchange = compute; fr.onchange = compute;
  app.querySelector('#atbl').onclick = e => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    const r = rows[Number(tr.dataset.i)];
    const logs = d.logs.filter(l => l.studentNo === r.s.studentNo && l.role === 'student').slice().reverse();
    const T = { login: '🔑 登入', logout: '🚪 登出', enter_room: '🏟 進入教室', battle_start: '⚔ 開始對戰', battle_end: '🏁 對戰結束', answer: '✏ 作答' };
    const wrongSubj = {};
    logs.filter(l => l.type === 'answer' && !l.correct).forEach(l => { wrongSubj[l.subject || '未分類'] = (wrongSubj[l.subject || '未分類'] || 0) + 1; });
    modal(`${esc(r.s.name)} 的學習紀錄`, `
      <div class="kpis sm"><div><b>${r.n}</b><span>作答</span></div><div><b class="ok">${r.ok}</b><span>答對</span></div><div><b class="ng">${r.wrong}</b><span>答錯</span></div><div><b>${r.rate}%</b><span>正確率</span></div><div><b>${r.logins}</b><span>登入次數</span></div></div>
      ${Object.keys(wrongSubj).length ? `<p class="note">答錯最多的科目：${Object.entries(wrongSubj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${esc(k)}</b> ${n} 題`).join('、')}</p>` : ''}
      <table class="tbl"><thead><tr><th>時間</th><th>事件</th><th>內容</th></tr></thead><tbody>
      ${logs.map(l => `<tr><td>${fmtTime(l.ts)}</td><td>${T[l.type] || l.type}</td><td>${l.type === 'answer'
      ? `<span class="${l.correct ? 'ok' : 'ng'}">${l.correct ? '✔' : '✘'}</span> ${'★'.repeat(l.star)} ${({ atk: '攻', def: '防', skl: '技' })[l.cardType]}｜${esc(excerpt(l.questionText, 30))}｜選 ${l.chosen >= 0 ? 'ABCD'[l.chosen] : '未答'}／正解 ${'ABCD'[l.correctIndex]}｜${Math.round((l.timeMs || 0) / 1000)} 秒`
      : l.type === 'battle_end' ? `${{ win: '勝利', lose: '落敗', quit: '中途離開' }[l.result]}｜${esc(l.roomName || '')}｜vs ${esc(l.opponent || '')}｜答對 ${l.correctCount}/${l.answered}`
        : esc(l.roomName || '')}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">尚無紀錄</td></tr>'}
      </tbody></table>`, { wide: true });
  };
  app.querySelector('#expsum').onclick = () => {
    D.downloadFile('學霸_學生總表.csv', D.toCSV([['學號', '姓名', '班級', '登入次數', '作答題數', '答對', '答錯', '正確率%', '1星正確率', '2星正確率', '3星正確率', '4星正確率', '5星正確率', '平均作答秒數', '對戰場數', '勝場'],
    ...rows.map(r => [r.s.studentNo, r.s.name, r.s.className, r.logins, r.n, r.ok, r.wrong, r.rate, ...r.byStar.map(([o, n]) => n ? pct(o, n) : ''), r.avgSec, r.battles, r.wins])]));
  };
  app.querySelector('#explog').onclick = () => {
    const ans = d.logs.filter(l => l.type === 'answer' && l.role === 'student');
    D.downloadFile('學霸_作答明細.csv', D.toCSV([['時間', '學號', '姓名', '班級', '教室', '科目', '星級', '卡牌', '題目', '作答', '正解', '對錯', '超時', '作答秒數'],
    ...ans.map(l => [new Date(l.ts).toLocaleString('zh-TW'), l.studentNo, l.name, l.className, l.roomName, l.subject, l.star, ({ atk: '攻擊', def: '防禦', skl: '技能' })[l.cardType], l.questionText, l.chosen >= 0 ? 'ABCD'[l.chosen] : '', 'ABCD'[l.correctIndex], l.correct ? '對' : '錯', l.timeout ? '是' : '', Math.round((l.timeMs || 0) / 100) / 10])]));
  };
}

route();
