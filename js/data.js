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

// ── 技能檢定官方學科題庫（勞動部技能檢定中心 PDF，或從 PDF 複製的文字）──
// 官方格式：「1. (3) 題目①選項②選項③選項④選項。」；「工作項目 01：名稱」是分類（當成科目）。
// 遊戲是四選一，所以複選題（答案像 (124)）和需要看圖的題目不匯入，會列出略過幾題。
// 官方題庫沒有難度，星級依題目長短自動分（短的 1★、長的 5★），匯入後可以刪掉不要的題目。

/** 看起來是官方題庫的文字（有「1. (3)」這種題號和 ①～④） */
export function looksOfficial(text) {
  const t = String(text || '');
  return /[①②③④]/.test(t) && /\d{1,4}\s*[.．、]\s*[（(]\s*[1-4]{1,4}\s*[)）]/.test(t);
}

const NOISE = [
  /^\s*\d{5}\s*\S.*(共同科目|甲級|乙級|丙級|單一級|不分級)\s*$/,   // 職類表頭，例如「90006 職業安全衛生共同科目 不分級」
  /^\s*第\s*\d+\s*頁/, /^\s*[-–—]?\s*\d+\s*[-–—]?\s*$/, /^\s*\d+\s*\/\s*\d+\s*$/,
  /^\s*(單選題|複選題|選擇題)\s*[:：]?\s*$/,
];
const CJK = '[\\u2e80-\\u9fff\\uff00-\\uffef①②③④。，、；：？！（）「」]';
const joinCJK = s => s.replace(new RegExp(`(${CJK})\\s+(?=${CJK})`, 'g'), '$1').replace(/\s+/g, ' ').trim();

// 部首補充區的字沒有標準對應，常見的自己換
const RADICAL = { '⺠': '民', '⻑': '長', '⻄': '西', '⻘': '青', '⻝': '食', '⺟': '母', '⻆': '角', '⻤': '鬼', '⻣': '骨', '⻨': '麥', '⻩': '黃', '⻭': '齒', '⻯': '龍', '⻜': '飛', '⻢': '馬', '⻰': '龍', '⺩': '王', '⺮': '竹', '⺶': '羊', '⻌': '辶', '⻍': '辶' };
/**
 * text：PDF 抽出來的文字（一行一行）或使用者貼上的文字
 * 回傳 { questions, errors, skipped: { multi, figure, bad } }
 */
export function parseOfficialBank(text) {
  // PDF 常把「工、日、入」等字抽成長得一樣的部首字元（⼯ ⽇ ⼊），先換回一般的字
  const lines = String(text || '').replace(/[\u2e80-\u2fdf]/g, c => RADICAL[c] || c.normalize('NFKC')).replace(/\r/g, '').split('\n');
  // 1) 去掉表頭頁碼；「工作項目 01：名稱」換成標記（記錄科目）
  const parts = [];
  for (const line of lines) {
    if (NOISE.some(r => r.test(line))) continue;
    const m = line.match(/工作項目\s*(\d+)\s*[:：]\s*(.*)$/);
    if (m) {
      const before = line.slice(0, m.index);
      if (before.trim() && !NOISE.some(r => r.test(before))) parts.push(before);
      parts.push(`\u0001${m[2].trim()}\u0001`);
      continue;
    }
    parts.push(line);
  }
  const all = parts.join('\n');
  // 2) 找題號：「12. (3)」；題號必須接續上一題（或從 1 重新開始），避免把題目裡的數字當成題號
  const re = /(^|[\s。．？?！!）)\u0001])(\d{1,4})\s*[.．、]\s*[（(]\s*([1-4]{1,4})\s*[)）]/g;
  const anchors = []; let m, prev = 0;
  while ((m = re.exec(all))) {
    const n = +m[2];
    if (n !== prev + 1 && n !== 1) continue;
    anchors.push({ n, ans: m[3], start: m.index + m[1].length, body: m.index + m[0].length });
    prev = n;
  }
  const subjectAt = pos => { const i = all.lastIndexOf('\u0001', pos - 1); if (i < 0) return ''; const j = all.lastIndexOf('\u0001', i - 1); return j < 0 ? '' : all.slice(j + 1, i); };
  const questions = [], errors = [], skipped = { multi: 0, figure: 0, bad: 0 };
  anchors.forEach((a, k) => {
    const end = k + 1 < anchors.length ? anchors[k + 1].start : all.length;
    const raw = all.slice(a.body, end).replace(/\u0001[^\u0001]*\u0001/g, ' ');
    const subject = joinCJK(subjectAt(a.start)).slice(0, 20);
    const where = `${subject ? subject + ' ' : ''}第 ${a.n} 題`;
    if (a.ans.length > 1) { skipped.multi++; return; }
    const pos = ['①', '②', '③', '④'].map(s => raw.indexOf(s));
    if (pos.some(p => p < 0) || pos.some((p, i) => i && p < pos[i - 1])) { skipped.bad++; errors.push(`${where}：找不到四個選項 ①～④`); return; }
    const qtext = joinCJK(raw.slice(0, pos[0]));
    const options = pos.map((p, i) => joinCJK(raw.slice(p + 1, i < 3 ? pos[i + 1] : undefined)).replace(/[。．\s]+$/, ''));
    if (!qtext) { skipped.bad++; errors.push(`${where}：題目空白`); return; }
    if (/(如|下|右|左|上|附)\s*圖|圖\s*示\s*為/.test(qtext) || options.some(o => !o)) { skipped.figure++; return; }
    questions.push({ id: uid('q'), text: qtext.slice(0, 500), options: options.map(o => o.slice(0, 200)), answer: +a.ans - 1, star: 0, subject, explain: '' });
  });
  // 3) 星級：依題目＋選項長短分 5 級（短的比較簡單）
  const order = questions.map((q, i) => [i, (q.text + q.options.join('')).length]).sort((x, y) => x[1] - y[1]);
  const cut = [0.25, 0.5, 0.7, 0.88];
  order.forEach(([i], r) => { const p = order.length > 1 ? r / order.length : 0; questions[i].star = 1 + cut.filter(c => p >= c).length; });
  if (!anchors.length) errors.push('找不到「1. (3) 題目①…②…③…④…」格式的題目');
  return { questions, errors, skipped };
}

/** 從技能檢定 PDF 抽出文字（一行一行）。PDF 工具第一次用到時才從 CDN 載入。 */
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let pdfjsP = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return pdfjsP || (pdfjsP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = PDFJS + 'pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; res(window.pdfjsLib); };
    s.onerror = () => { pdfjsP = null; rej(new Error('PDF 讀取工具載入失敗，請檢查網路後再試')); };
    document.head.appendChild(s);
  }));
}
export async function pdfToText(file) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    let line = '', y = null;
    for (const it of tc.items) {
      const iy = it.transform ? it.transform[5] : y;
      if (y !== null && iy !== null && Math.abs(iy - y) > 2 && line) { out.push(line); line = ''; }
      line += it.str; y = iy;
      if (it.hasEOL) { out.push(line); line = ''; y = null; }
    }
    if (line) out.push(line);
  }
  return out.join('\n');
}

export function downloadFile(name, content, mime = 'text/csv;charset=utf-8') {
  if (sandboxed) return showText(name, String(content).replace(/^\ufeff/, ''));
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
