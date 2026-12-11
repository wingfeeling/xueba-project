// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 共用小工具：文字跳脫、CSV 讀寫、下載檔案
// （資料一律存在雲端資料庫，經過伺服器存取，見 repo.js）
// ─────────────────────────────────────────────────────────────
import { sandboxed } from './store.js';
import { showText } from './dialog.js';

export function uid(p = 'id') {
  return p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ── CSV ────────────────────────────────────────────────────
export function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  // 從 Excel 複製貼上是用 Tab 分隔；看前 10 行判斷（第一行可能是沒有分隔的表頭文字）
  const head = text.split(/\r?\n/).slice(0, 10);
  const delim = head.some(l => l.includes('\t')) ? '\t' : ',';
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}

export function toCSV(rows) {
  return '﻿' + rows.map(r => r.map(v => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\n');
}

function mapHeaders(header, aliases) {
  const idx = {};
  header.forEach((h, i) => {
    const k = h.trim().toLowerCase().replace(/[\s（）()]/g, '');
    for (const [key, list] of Object.entries(aliases)) {
      if (idx[key] === undefined && list.some(a => k === a.toLowerCase())) idx[key] = i;
    }
  });
  return idx;
}

const GRADE_ALIASES = {
  studentNo: ['學號', 'studentno', 'id'],
  name: ['姓名', 'name'],
  className: ['班級', 'class', 'classname'],
  email: ['信箱', '電子郵件', 'email', 'e-mail', '學校信箱', 'gmail'],
  exam: ['考試', '考試名稱', '段考', 'exam'],
};
/** 不是科目的欄位：總分、平均、名次之類（不會被當成科目） */
const NOT_SUBJECT = /^(座號|號碼|序號|編號|性別|身分證.*|生日|出生.*|.*密碼.*|帳號|password|總分|總成績|段考總成績|總計|合計|平均|.*平均.*|名次|.*排名|.*排|等第|.*等級|備註|說明|學分.*|班導.*|導師|total|sum|avg|average|rank|no|seat|note|remark)$/i;

/** 分數只取數字的部分：「58*」→ 58、「＊45」→ 45；沒有數字（空白、缺考）代表沒有分數 */
export function scoreOf(v) {
  const t = String(v ?? '').replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  const m = /\d+(?:\.\d+)?/.exec(t);
  return m ? Number(m[0]) : null;
}

/**
 * 解析成績（CSV 檔或從 Excel 複製貼上，不存檔），回傳 { records, subjects, errors }
 * 學號、姓名、班級、信箱、考試名稱以外的欄位都當成科目（總分、平均、名次除外），
 * 不同班的科目可以不一樣；空白的格子代表那科沒有分數。
 */
export function parseGrades(text) {
  const rows = parseCSV(text);
  // 找標題列：前 10 列裡第一個同時有「學號」和「姓名」的（Excel 上方可能有表頭文字）
  let h = -1, ix = {};
  for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
    const m = mapHeaders(rows[i], GRADE_ALIASES);
    if (m.studentNo !== undefined && m.name !== undefined) { h = i; ix = m; }
  }
  if (h < 0) return { records: [], subjects: [], errors: ['找不到標題列：需要有「學號」和「姓名」這兩欄'] };
  const header = rows[h].map(x => String(x ?? '').trim());
  const meta = new Set(Object.values(ix));
  let subjCols = header.map((name, i) => ({ name, i })).filter(c => c.name && !meta.has(c.i) && !NOT_SUBJECT.test(c.name.replace(/[\s()（）]/g, '')));
  const body = rows.slice(h + 1);
  // 整欄都沒有數字的（例如文字備註欄）不算科目
  subjCols = subjCols.filter(c => body.some(r => scoreOf(r[c.i]) !== null));
  if (!subjCols.length) return { records: [], subjects: [], errors: ['找不到任何科目的分數'] };
  const records = [], errors = [];
  body.forEach(r => {
    const get = k => ix[k] === undefined ? '' : String(r[ix[k]] ?? '').trim();
    const rec = { studentNo: get('studentNo').replace(/\s/g, ''), name: get('name'), className: get('className'), exam: get('exam'), email: get('email').toLowerCase(), scores: {} };
    if (!rec.studentNo && !rec.name) return;   // 空白列
    if (!rec.studentNo || !rec.name) { errors.push(`${rec.studentNo ? '學號 ' + rec.studentNo : rec.name}：學號或姓名空白`); return; }
    for (const c of subjCols) { const v = scoreOf(r[c.i]); if (v !== null) rec.scores[c.name] = v; }
    if (!Object.keys(rec.scores).length) { errors.push(`學號 ${rec.studentNo}（${rec.name}）：沒有任何科目分數`); return; }
    records.push(rec);
  });
  return { records, subjects: subjCols.map(c => c.name), errors };
}

/**
 * 解析學生初始密碼（CSV 檔或從 Excel 複製貼上）：必要欄位「學號」「初始密碼」（或「密碼」）
 * 回傳 { records: [{ studentNo, password }], errors }
 */
export function parsePasswords(text) {
  const rows = parseCSV(text);
  let h = -1, ix = {};
  for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
    const m = mapHeaders(rows[i], { studentNo: ['學號', '帳號', 'studentno', 'id', 'username'], password: ['初始密碼', '密碼', '預設密碼', 'password'], name: ['姓名', 'name'] });
    if (m.studentNo !== undefined && m.password !== undefined) { h = i; ix = m; }
  }
  if (h < 0) return { records: [], errors: ['找不到標題列：需要有「學號」和「初始密碼」這兩欄'] };
  const records = [], errors = [], seen = new Set();
  rows.slice(h + 1).forEach(r => {
    const get = k => ix[k] === undefined ? '' : String(r[ix[k]] ?? '').trim();
    const studentNo = get('studentNo').replace(/\s/g, ''), password = get('password'), who = studentNo + (get('name') ? `（${get('name')}）` : '');
    if (!studentNo && !password) return;   // 空白列
    if (!studentNo) { errors.push(`密碼「${'*'.repeat(Math.min(password.length, 8))}」那一列沒有學號`); return; }
    if (!password) { errors.push(`學號 ${who}：密碼空白`); return; }
    if (password.length < 6) { errors.push(`學號 ${who}：密碼至少 6 個字`); return; }
    if (password.length > 64) { errors.push(`學號 ${who}：密碼最多 64 個字`); return; }
    if (password.toLowerCase() === studentNo.toLowerCase()) { errors.push(`學號 ${who}：密碼不能和帳號（學號）一樣`); return; }
    if (seen.has(studentNo.toLowerCase())) { errors.push(`學號 ${who}：檔案裡重複出現`); return; }
    seen.add(studentNo.toLowerCase());
    records.push({ studentNo, password });
  });
  return { records, errors };
}

/**
 * 解析老師帳號（CSV 檔或從 Excel 複製貼上）：必要欄位「帳號」；新帳號要有「姓名」；
 * 「Gmail」「初始密碼」可省略（密碼空白 = 系統產生）。回傳 { records: [{ username, name, email, password }], errors }
 */
export function parseTeachers(text) {
  const rows = parseCSV(text);
  let h = -1, ix = {};
  for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
    const m = mapHeaders(rows[i], { username: ['帳號', '老師帳號', '教師帳號', '登入帳號', 'username', 'account', 'id'], name: ['姓名', '老師姓名', '教師姓名', 'name'], email: ['gmail', '信箱', '電子郵件', 'email', 'e-mail'], password: ['初始密碼', '密碼', '預設密碼', 'password'] });
    if (m.username !== undefined) { h = i; ix = m; }
  }
  if (h < 0) return { records: [], errors: ['找不到標題列：至少要有「帳號」這一欄（新老師還要有「姓名」）'] };
  const records = [], errors = [], seen = new Set();
  rows.slice(h + 1).forEach(r => {
    const get = k => ix[k] === undefined ? '' : String(r[ix[k]] ?? '').trim();
    const username = get('username').replace(/\s/g, '').toLowerCase(), name = get('name'), email = get('email').toLowerCase(), password = get('password');
    const who = username + (name ? `（${name}）` : '');
    if (!username && !name && !password) return;   // 空白列
    if (!username) { errors.push(`「${name || '（沒有姓名）'}」那一列沒有帳號`); return; }
    if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(username)) { errors.push(`帳號 ${who}：只能用小寫英文、數字、. _ -，2～32 個字`); return; }
    if (password && password.length < 6) { errors.push(`帳號 ${who}：密碼至少 6 個字`); return; }
    if (password.length > 64) { errors.push(`帳號 ${who}：密碼最多 64 個字`); return; }
    if (password && password.toLowerCase() === username) { errors.push(`帳號 ${who}：密碼不能和帳號一樣`); return; }
    if (seen.has(username)) { errors.push(`帳號 ${who}：檔案裡重複出現`); return; }
    seen.add(username);
    records.push({ username, name, email, password });
  });
  return { records, errors };
}

const Q_ALIASES = {
  text: ['題目', '題幹', 'question'],
  a: ['a', '選項a', '選項1'], b: ['b', '選項b', '選項2'], c: ['c', '選項c', '選項3'], d: ['d', '選項d', '選項4'],
  answer: ['答案', '正解', 'answer'],
  star: ['星級', '難度', 'star', 'level'],
  subject: ['科目', 'subject'],
  explain: ['解析', '說明', 'explanation'],
};

export function parseQuestions(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { questions: [], errors: ['檔案沒有資料列'] };
  const ix = mapHeaders(rows[0], Q_ALIASES);
  const miss = ['text', 'a', 'b', 'c', 'd', 'answer', 'star'].filter(k => ix[k] === undefined);
  if (miss.length) return { questions: [], errors: ['缺少欄位：' + miss.join('、') + '（需要：題目、選項A~D、答案、星級）'] };
  const questions = [], errors = [];
  rows.slice(1).forEach((r, n) => {
    const get = k => ix[k] === undefined ? '' : String(r[ix[k]] ?? '').trim();
    const ansRaw = get('answer').toUpperCase().replace('Ａ', 'A').replace('Ｂ', 'B').replace('Ｃ', 'C').replace('Ｄ', 'D');
    const answer = 'ABCD'.indexOf(ansRaw) >= 0 && ansRaw.length === 1 ? 'ABCD'.indexOf(ansRaw) : (['1', '2', '3', '4'].indexOf(ansRaw));
    const star = parseInt(get('star'), 10);
    if (!get('text')) { errors.push(`第 ${n + 2} 列：題目空白`); return; }
    if (answer < 0) { errors.push(`第 ${n + 2} 列：答案需為 A~D`); return; }
    if (!(star >= 1 && star <= 5)) { errors.push(`第 ${n + 2} 列：星級需為 1~5`); return; }
    questions.push({ id: uid('q'), text: get('text'), options: [get('a'), get('b'), get('c'), get('d')], answer, star, subject: get('subject'), explain: get('explain') });
  });
  return { questions, errors };
}

// ── 題庫 JSON（學霸題庫格式，可含圖）───────────────────────
// 格式說明寫在 samples/題庫匯入範例.json 的「說明」欄位，匯出的檔案也是這個格式。
/** 答案：建議寫 "A"～"D"；字串 "1"～"4" 代表第 1～4 個；JSON 數字 0～3 代表第 1～4 個（舊版匯出檔） */
function answerOf(v) {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 3 ? v : -1;
  const t = String(v ?? '').trim().toUpperCase().replace(/[Ａ-Ｄ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[()（）]/g, '');
  if (/^[ABCD]$/.test(t)) return 'ABCD'.indexOf(t);
  if (/^[1-4]$/.test(t)) return Number(t) - 1;
  return -1;
}
const IMG_HASH = /^[0-9a-f]{64}$/;
const DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,/i;
/**
 * 解析學霸題庫 JSON。回傳 { name, subject, questions, errors, images }
 *   questions[].img / optImg[] 先放「圖的來源」：data:image/...;base64,...（或資料庫裡已有的圖的 SHA-256），
 *   匯入時再上傳、換成 SHA-256。images 是用到的 data URL 清單（不重複）。
 */
export function parseBankJSON(obj) {
  if (Array.isArray(obj)) obj = { questions: obj };
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.questions)) return { questions: [], errors: ['JSON 裡找不到 questions（題目清單）'] };
  const pool = obj.images && typeof obj.images === 'object' ? obj.images : {};
  const errors = [], questions = [], images = new Set();
  const imgOf = (v, where) => {
    if (v === null || v === undefined || v === '') return '';
    let t = String(v).trim();
    if (!DATA_URL.test(t) && !IMG_HASH.test(t) && typeof pool[t] === 'string') t = pool[t].trim();   // 用 images 裡的代號
    if (DATA_URL.test(t)) { images.add(t); return t; }
    if (IMG_HASH.test(t)) return t;
    errors.push(`${where}：圖「${String(v).slice(0, 30)}」看不懂（要用 data:image/png;base64,… 或 images 裡的代號）`);
    return null;
  };
  obj.questions.forEach((x, n) => {
    const at = `第 ${n + 1} 題`;
    if (!x || typeof x !== 'object') { errors.push(`${at}：格式不正確`); return; }
    const text = String(x.text ?? x['題目'] ?? '').trim();
    let opts = Array.isArray(x.options) ? x.options : Array.isArray(x['選項']) ? x['選項'] : ['A', 'B', 'C', 'D'].map(k => x[k] ?? x['選項' + k]);
    opts = [0, 1, 2, 3].map(i => String(opts[i] ?? '').trim());
    const answer = answerOf(x.answer ?? x['答案']);
    const starRaw = x.star ?? x['星級'] ?? x['難度'];
    const star = starRaw === undefined || starRaw === '' || starRaw === null ? 3 : Number(starRaw);
    const img = imgOf(x.img ?? x['題目圖'], at);
    const optSrc = Array.isArray(x.optImg) ? x.optImg : Array.isArray(x['選項圖']) ? x['選項圖'] : [];
    const optImg = [0, 1, 2, 3].map(i => imgOf(optSrc[i], `${at} 選項 ${'ABCD'[i]}`));
    if (img === null || optImg.includes(null)) return;
    if (!text) { errors.push(`${at}：題目空白`); return; }
    if (text.length > 500) { errors.push(`${at}：題目超過 500 個字`); return; }
    if (answer < 0) { errors.push(`${at}：答案要是 A～D`); return; }
    if (!(Number.isInteger(star) && star >= 1 && star <= 5)) { errors.push(`${at}：星級要是 1～5 的整數`); return; }
    if (opts.some((o, i) => !o && !optImg[i])) { errors.push(`${at}：四個選項都要有文字或圖`); return; }
    if (opts.some(o => o.length > 200)) { errors.push(`${at}：選項超過 200 個字`); return; }
    const q = { id: uid('q'), text, options: opts, answer, star, subject: String(x.subject ?? x['科目'] ?? '').trim().slice(0, 20), explain: String(x.explain ?? x['解析'] ?? '').trim().slice(0, 500) };
    if (img) q.img = img;
    if (optImg.some(Boolean)) q.optImg = optImg;
    questions.push(q);
  });
  return { name: String(obj.name ?? obj['題庫名稱'] ?? '').trim(), subject: String(obj.subject ?? obj['科目'] ?? '').trim(), questions, errors, images: [...images] };
}

// 技能檢定官方學科題庫（PDF、看圖題）在 official.js
export { looksOfficial, parseOfficialBank, pdfExtract, cropImages, pdfToText } from './official.js';

export function downloadFile(name, content, mime = 'text/csv;charset=utf-8') {
  if (sandboxed) return showText(name, String(content).replace(/^\ufeff/, ''));
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
