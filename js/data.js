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
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delim = firstLine.includes('\t') ? '\t' : ',';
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
  chinese: ['國文', '國語文', 'chinese'],
  english: ['英文', '英語', 'english'],
  math: ['數學', 'math'],
  total: ['段考總成績', '總成績', '總分', 'total'],
  avg: ['平均', '段考平均', '平均成績', '平均分數', '總平均', 'avg', 'average'],
  email: ['信箱', '電子郵件', 'email', 'e-mail', '學校信箱'],
  exam: ['考試', '考試名稱', '段考', 'exam'],
};

/** 解析成績 CSV（不存檔），回傳 { records, errors } */
export function parseGrades(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { records: [], errors: ['檔案沒有資料列'] };
  const ix = mapHeaders(rows[0], GRADE_ALIASES);
  const need = ['studentNo', 'name', 'chinese', 'english', 'math'];
  const miss = need.filter(k => ix[k] === undefined);
  if (miss.length) return { records: [], errors: ['缺少欄位：' + miss.map(k => ({ studentNo: '學號', name: '姓名', chinese: '國文', english: '英文', math: '數學' }[k])).join('、')] };
  const records = [], errors = [];
  rows.slice(1).forEach((r, n) => {
    const get = k => ix[k] === undefined ? '' : String(r[ix[k]] ?? '').trim();
    const rec = {
      studentNo: get('studentNo'), name: get('name'), className: get('className'),
      chinese: Number(get('chinese')), english: Number(get('english')), math: Number(get('math')),
      total: get('total') === '' ? null : Number(get('total')), avg: get('avg') === '' ? null : Number(get('avg')),
      exam: get('exam'), email: get('email').toLowerCase(), updatedAt: Date.now(),
    };
    if (!rec.studentNo || !rec.name) { errors.push(`第 ${n + 2} 列：學號或姓名空白`); return; }
    if ([rec.chinese, rec.english, rec.math].some(isNaN)) { errors.push(`第 ${n + 2} 列：成績不是數字`); return; }
    if (rec.total !== null && isNaN(rec.total)) { errors.push(`第 ${n + 2} 列：總成績不是數字`); return; }
    if (rec.avg !== null && isNaN(rec.avg)) { errors.push(`第 ${n + 2} 列：平均不是數字`); return; }
    records.push(rec);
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

export function downloadFile(name, content, mime = 'text/csv;charset=utf-8') {
  if (sandboxed) return showText(name, String(content).replace(/^\ufeff/, ''));
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
