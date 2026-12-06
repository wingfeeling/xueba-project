// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 資料層
// 原型版：資料存在瀏覽器 localStorage。
// 正式版：把這個檔案的函式換成 Firebase Firestore 呼叫即可（介面相同）。
// ─────────────────────────────────────────────────────────────

import { local, sandboxed } from './store.js';
import { showText } from './dialog.js';
import { DEFAULT_SETTINGS, statsOf as statsFormula, avgOf } from './formula.js';
export { avgOf };

const KEY = 'xueba_db_v1';

export { DEFAULT_SETTINGS };

let db = null;

export function uid(p = 'id') {
  return p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function getDB() {
  if (db) return db;
  try { db = JSON.parse(local.getItem(KEY)); } catch (e) { db = null; }
  if (!db || !db.version) { db = seedDB(); save(); }
  db.settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) };
  // v2：手牌上限由 9 改為 10，並新增「回合結束看答案秒數」
  if (!db.settingsRev || db.settingsRev < 2) {
    if (db.settings.handMax === 9) db.settings.handMax = 10;
    db.settingsRev = 2; save();
  }
  // v3：血量改為「段考平均 × 10」
  if (db.settingsRev < 3) { db.settings.hpMul = 10; db.settings.subjectCount = db.settings.subjectCount || 5; db.settingsRev = 3; save(); }
  return db;
}

export function save() {
  try { local.setItem(KEY, JSON.stringify(db)); }
  catch (e) { window.dispatchEvent(new CustomEvent('xueba-storage-full')); }
}

export function resetDemo() { db = seedDB(); save(); }

/** 用備份檔取代全部資料 */
export function replaceDB(obj) { db = obj; db.settings = { ...DEFAULT_SETTINGS, ...(db.settings || {}) }; save(); }

// ── 數值公式 ───────────────────────────────────────────────
export function statsOf(stu, s = getDB().settings) { return statsFormula(stu, s); }

export function findStudent(no) {
  return getDB().students.find(s => String(s.studentNo) === String(no).trim());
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

export function importGrades(text) {
  const { records, errors } = parseGrades(text);
  const d = getDB(); let added = 0, updated = 0;
  for (const rec of records) {
    const old = d.students.findIndex(s => s.studentNo === rec.studentNo);
    if (old >= 0) { d.students[old] = { ...d.students[old], ...rec }; updated++; }
    else { d.students.push(rec); added++; }
  }
  save();
  return { added, updated, errors };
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

export function addBank({ name, subject, questions, ownerId, ownerName }) {
  const d = getDB();
  const bank = { id: uid('bank'), name, subject, ownerId, ownerName, createdAt: Date.now(), questions };
  d.banks.push(bank); save(); return bank;
}

export function bankStarCount(bank) {
  const c = [0, 0, 0, 0, 0];
  bank.questions.forEach(q => c[q.star - 1]++);
  return c;
}

// ── 教室 ──────────────────────────────────────────────────
export function createRoom({ name, bankId, ownerId, ownerName }) {
  const d = getDB(); let code;
  do { code = String(Math.floor(100000 + Math.random() * 900000)); } while (d.rooms.some(r => r.code === code));
  const room = { id: uid('room'), code, name, bankId, ownerId, ownerName, createdAt: Date.now() };
  d.rooms.push(room); save(); return room;
}

export function searchRooms(q) {
  const d = getDB(); q = String(q || '').trim();
  if (!q) return d.rooms.slice().reverse();
  return d.rooms.filter(r => r.code === q || r.name.includes(q)).reverse();
}

// ── 紀錄（學習分析的原始資料）────────────────────────────────
export function addLog(type, user, data = {}) {
  const d = getDB();
  d.logs.push({
    id: uid('log'), ts: Date.now(), type,
    userId: user?.id || '', role: user?.role || '', name: user?.name || '',
    studentNo: user?.studentNo || '', className: user?.className || '',
    ...data,
  });
  save();
}

export function downloadFile(name, content, mime = 'text/csv;charset=utf-8') {
  if (sandboxed) return showText(name, String(content).replace(/^\ufeff/, ''));
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ── 範例資料 ───────────────────────────────────────────────
export const SEED_QUESTIONS = [
  // ★1
  ['「床前明月光」的作者是誰？', '李白', '杜甫', '白居易', '王維', 0, 1, '國文', '出自李白〈靜夜思〉。'],
  ['3 + 5 × 2 = ？', '16', '13', '11', '10', 1, 1, '數學', '先乘除後加減：5×2=10，3+10=13。'],
  ['英文單字 "apple" 的中文意思是？', '香蕉', '蘋果', '橘子', '葡萄', 1, 1, '英文', ''],
  ['一年有幾個月？', '10', '11', '12', '13', 2, 1, '數學', ''],
  ['水的化學式是？', 'CO₂', 'H₂O', 'O₂', 'NaCl', 1, 1, '自然', ''],
  ['臺灣最高的山是？', '玉山', '雪山', '阿里山', '合歡山', 0, 1, '社會', '玉山主峰約 3952 公尺。'],
  ['I ___ a student.', 'am', 'is', 'are', 'be', 0, 1, '英文', '主詞 I 搭配 am。'],
  ['直角是幾度？', '45°', '90°', '180°', '360°', 1, 1, '數學', ''],
  ['「三人行，必有我師焉」出自哪本書？', '論語', '孟子', '大學', '中庸', 0, 1, '國文', ''],
  ['12 ÷ 4 = ？', '2', '3', '4', '6', 1, 1, '數學', ''],
  // ★2
  ['下列哪個成語形容非常專心？', '心不在焉', '全神貫注', '三心二意', '東張西望', 1, 2, '國文', ''],
  ['She ___ to school every day.', 'go', 'goes', 'going', 'gone', 1, 2, '英文', '第三人稱單數現在式動詞加 -es。'],
  ['三角形的內角和是幾度？', '90°', '180°', '270°', '360°', 1, 2, '數學', ''],
  ['植物行光合作用主要會產生哪種氣體？', '氮氣', '二氧化碳', '氧氣', '氫氣', 2, 2, '自然', ''],
  ['2 的 5 次方是多少？', '10', '16', '25', '32', 3, 2, '數學', '2×2×2×2×2=32。'],
  ['The opposite of "cheap" is ___.', 'expensive', 'small', 'easy', 'new', 0, 2, '英文', ''],
  ['「春眠不覺曉」的下一句是？', '處處聞啼鳥', '夜來風雨聲', '花落知多少', '低頭思故鄉', 0, 2, '國文', '孟浩然〈春曉〉。'],
  ['圓周率 π 約等於？', '2.14', '3.14', '4.13', '3.41', 1, 2, '數學', ''],
  ['地球繞太陽公轉一圈大約需要多久？', '一天', '一個月', '一年', '十年', 2, 2, '自然', ''],
  ['(−3) + 7 = ？', '−10', '−4', '4', '10', 2, 2, '數學', ''],
  // ★3
  ['解方程式 2x + 6 = 20，x = ？', '5', '6', '7', '8', 2, 3, '數學', '2x=14，x=7。'],
  ['If it ___ tomorrow, we will stay home.', 'rain', 'rains', 'rained', 'will rain', 1, 3, '英文', '條件句 if 子句用現在式表未來。'],
  ['〈出師表〉的作者是？', '諸葛亮', '曹操', '司馬遷', '韓愈', 0, 3, '國文', ''],
  ['直角三角形兩股長為 6 和 8，斜邊長為？', '9', '10', '12', '14', 1, 3, '數學', '√(36+64)=10。'],
  ['下列哪一種動物屬於哺乳類？', '鯊魚', '鯨魚', '海龜', '企鵝', 1, 3, '自然', ''],
  ['I have lived here ___ 2015.', 'for', 'since', 'at', 'during', 1, 3, '英文', '現在完成式＋since＋時間點。'],
  ['「工欲善其事，必先利其器」中的「其」是什麼意思？', '他的', '那', '大概', '難道', 0, 3, '國文', ''],
  ['某數的 25% 是 15，這個數是多少？', '45', '50', '60', '75', 2, 3, '數學', '15÷0.25=60。'],
  ['牛頓第一運動定律又稱為？', '慣性定律', '作用力與反作用力定律', '萬有引力定律', '能量守恆定律', 0, 3, '自然', ''],
  ['Neither Tom nor I ___ going to the party.', 'am', 'is', 'are', 'be', 0, 3, '英文', 'neither…nor 的動詞跟最靠近的主詞 I 一致。'],
  // ★4
  ['方程式 x² − 5x + 6 = 0 的解是？', '1 和 6', '2 和 3', '−2 和 −3', '−1 和 6', 1, 4, '數學', '(x−2)(x−3)=0。'],
  ['Had I known the truth, I ___ differently.', 'will act', 'would act', 'would have acted', 'acted', 2, 4, '英文', '與過去事實相反的假設語氣（倒裝）。'],
  ['下列哪一句使用了「譬喻」修辭？', '他像一陣風似地跑走了', '花兒對我微笑', '這件事難道你不知道？', '春天來了，春天來了', 0, 4, '國文', '「像」為喻詞。'],
  ['等差數列 3, 7, 11, … 的第 10 項是？', '39', '40', '43', '47', 0, 4, '數學', '3 + 9×4 = 39。'],
  ['化學反應中「催化劑」的作用是？', '增加產物的量', '改變反應速率而本身不被消耗', '提供反應物', '降低產物純度', 1, 4, '自然', ''],
  ['The book, ___ cover is red, is mine.', 'which', 'that', 'whose', 'who', 2, 4, '英文', '所有格關係代名詞 whose。'],
  ['「鞠躬盡瘁，死而後已」表達的是哪一種精神？', '忠誠盡責', '悲觀退縮', '驕傲自滿', '隱居避世', 0, 4, '國文', ''],
  ['log₁₀ 1000 = ？', '2', '3', '10', '100', 1, 4, '數學', '10³=1000。'],
  ['地震規模每增加 1，釋放的能量大約增加幾倍？', '2 倍', '10 倍', '32 倍', '100 倍', 2, 4, '自然', '約 31.6 倍。'],
  ['He suggested that she ___ a doctor.', 'sees', 'see', 'saw', 'seeing', 1, 4, '英文', 'suggest that 子句用原形動詞。'],
  // ★5
  ['sin 30° + cos 60° = ？', '0.5', '1', '√3', '√3 / 2', 1, 5, '數學', '0.5 + 0.5 = 1。'],
  ['函數 f(x) = x³ 的導函數 f′(x) = ？', 'x²', '3x', '3x²', 'x³ / 3', 2, 5, '數學', ''],
  ['「蒹葭蒼蒼，白露為霜」出自？', '詩經', '楚辭', '樂府詩集', '昭明文選', 0, 5, '國文', '《詩經・秦風・蒹葭》。'],
  ['Not until he came home ___ that he had lost his key.', 'he realized', 'did he realize', 'he did realize', 'realized he', 1, 5, '英文', 'Not until 放句首需倒裝。'],
  ['從 1 到 100 之間，3 的倍數共有幾個？', '30', '33', '34', '35', 1, 5, '數學', '⌊100÷3⌋=33。'],
  ['理想氣體在定溫下，壓力變為兩倍時，體積會變成？', '兩倍', '不變', '一半', '四倍', 2, 5, '自然', '波以耳定律 PV=定值。'],
  ['下列哪一位不屬於「唐宋古文八大家」？', '韓愈', '柳宗元', '蘇軾', '李白', 3, 5, '國文', ''],
  ['擲兩顆公正骰子，點數和為 7 的機率是？', '1/6', '1/12', '1/36', '7/36', 0, 5, '數學', '6 種組合 / 36 = 1/6。'],
  ['By the time we arrive, the movie ___.', 'will start', 'will have started', 'has started', 'started', 1, 5, '英文', '未來完成式。'],
  ['提出 DNA 雙股螺旋結構模型的是？', '孟德爾', '達爾文', '華生與克里克', '巴斯德', 2, 5, '自然', ''],
];

export const SEED_STUDENTS = [
  ['11201', '陳冠宇', '一年一班', 82, 76, 91, 412], ['11202', '林欣妤', '一年一班', 95, 88, 72, 425],
  ['11203', '黃柏翰', '一年一班', 68, 72, 85, 371], ['11204', '張詠晴', '一年一班', 88, 94, 66, 402],
  ['11205', '李承恩', '一年一班', 74, 65, 98, 398], ['11206', '王品妍', '一年一班', 90, 81, 88, 438],
  ['11251', '吳宥廷', '一年二班', 77, 83, 79, 389], ['11252', '劉語涵', '一年二班', 86, 90, 93, 451],
  ['11253', '蔡宇翔', '一年二班', 63, 70, 74, 342], ['11254', '楊子晴', '一年二班', 92, 85, 81, 430],
  ['11255', '許家豪', '一年二班', 71, 78, 95, 405], ['11256', '鄭雅婷', '一年二班', 84, 96, 69, 410],
];

function seedDB() {
  const now = Date.now();
  const questions = SEED_QUESTIONS.map(r => ({ id: uid('q'), text: r[0], options: [r[1], r[2], r[3], r[4]], answer: r[5], star: r[6], subject: r[7], explain: r[8] }));
  const bank = { id: 'bank_demo', name: '綜合闖關題庫（示範）', subject: '綜合', ownerId: 't_demo', ownerName: '王老師', createdAt: now, questions };
  const mathBank = { id: 'bank_math', name: '數學特訓（示範）', subject: '數學', ownerId: 't_demo', ownerName: '王老師', createdAt: now, questions: questions.filter(q => q.subject === '數學') };
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    users: [
      { id: 'a_demo', role: 'admin', name: '註冊組 陳組長', account: 'admin' },
      { id: 't_demo', role: 'teacher', name: '王老師', account: 'teacher' },
      { id: 't_demo2', role: 'teacher', name: '李老師', account: 'teacher2' },
    ],
    students: SEED_STUDENTS.map(r => ({ studentNo: r[0], name: r[1], className: r[2], chinese: r[3], english: r[4], math: r[5], total: r[6], exam: '第一次段考', updatedAt: now })),
    banks: [bank, mathBank],
    rooms: [
      { id: 'room_demo1', code: '520001', name: '一年級綜合擂台', bankId: 'bank_demo', ownerId: 't_demo', ownerName: '王老師', createdAt: now },
      { id: 'room_demo2', code: '520002', name: '數學道場', bankId: 'bank_math', ownerId: 't_demo', ownerName: '王老師', createdAt: now },
    ],
    logs: [],
  };
}
