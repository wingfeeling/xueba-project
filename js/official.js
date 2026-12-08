// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 技能檢定官方學科題庫（勞動部技能檢定中心 PDF，或從 PDF 複製的文字）
// 官方格式：「1. (3) 題目①選項②選項③選項④選項。」；「工作項目 01：名稱」是分類（當成科目）。
// 題庫 PDF 和學科測試試題（80 題那種）都可以。
// 看圖題：從 PDF 匯入時，系統會把 PDF 裡的圖依位置對回題目或 ①～④ 選項，一起存進題庫。
// 從 PDF 複製貼上的文字沒有圖，所以看圖題還是會略過。
// 遊戲是四選一，複選題（答案像 (124)）不匯入。
// 官方題庫沒有難度，星級依題目長短自動分（短的 1★、長的 5★），匯入後可以刪掉不要的題目。
//
// 這個檔案不依賴網頁的其他程式，伺服器測試也直接拿來用。
// ─────────────────────────────────────────────────────────────

const uid = (p = 'id') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** 看起來是官方題庫的文字（有「1. (3)」這種題號和 ①～④） */
export function looksOfficial(text) {
  const t = String(text || '');
  return /[①②③④]/.test(t) && /\d{1,4}\s*[.．、]\s*[（(]\s*[1-4]{1,4}\s*[)）]/.test(t);
}

const NOISE = [
  /^\s*\d{5}\s*\S.*(共同科目|甲級|乙級|丙級|單一級|不分級)\s*$/,   // 職類表頭，例如「90006 職業安全衛生共同科目 不分級」
  /^\s*第\s*\d+\s*頁/, /^\s*[-–—]?\s*\d+\s*[-–—]?\s*$/, /^\s*\d+\s*\/\s*\d+\s*$/,
  /^\s*(單選題|複選題|選擇題)\s*[:：]?\s*$/,
  // 學科測試試題的頁首、頁尾，例如「在校生工業類丙級專案技能檢定」「115 建築製圖應用─手繪圖 丙 1-3(序001)」
  /^\s*\S*技能檢定\s*$/,
  /^\s*\d{2,3}\s*\S.*[甲乙丙]\s*\d+\s*-\s*\d+\s*[（(]\s*序[\d\s]+[)）]\s*$/,
  /技能檢定學科測試試題\s*$/,
];
const CJK = '[\\u2e80-\\u9fff\\uff00-\\uffef①②③④。，、；：？！（）「」]';
const joinCJK = s => s.replace(new RegExp(`(${CJK})\\s+(?=${CJK})`, 'g'), '$1').replace(/\s+/g, ' ').trim();
const TOK = /\u0002(\d+)\u0002/g;   // PDF 裡的圖在文字中的位置：\u0002 第幾張圖 \u0002
const noTok = s => s.replace(TOK, ' ');
const FIG_WORDS = /(如|下|右|左|上|附)\s*圖|圖\s*示\s*為/;

// 部首補充區的字沒有標準對應，常見的自己換
const RADICAL = { '⺠': '民', '⻑': '長', '⻄': '西', '⻘': '青', '⻝': '食', '⺟': '母', '⻆': '角', '⻤': '鬼', '⻣': '骨', '⻨': '麥', '⻩': '黃', '⻭': '齒', '⻯': '龍', '⻜': '飛', '⻢': '馬', '⻰': '龍', '⺩': '王', '⺮': '竹', '⺶': '羊', '⻌': '辶', '⻍': '辶' };

/**
 * text：PDF 抽出來的文字（一行一行，圖的位置是 \u0002N\u0002）或使用者貼上的文字
 * 回傳 { questions, errors, skipped: { multi, figure, bad }, figures }
 * 有圖的題目會多一個 fig: { stem: [圖號…], opts: [[圖號…] ×4] }，匯入前要換成存好的圖（見 app.js）
 */
export function parseOfficialBank(text) {
  // PDF 常把「工、日、入」等字抽成長得一樣的部首字元（⼯ ⽇ ⼊），先換回一般的字
  const lines = String(text || '').replace(/[\u2e80-\u2fdf]/g, c => RADICAL[c] || c.normalize('NFKC')).replace(/\r/g, '').split('\n');
  // 1) 去掉表頭頁碼；「工作項目 01：名稱」換成標記（記錄科目）
  const parts = [];
  for (const line of lines) {
    if (NOISE.some(r => r.test(noTok(line)))) continue;   // 頁首頁尾整行拿掉（連同旁邊的標誌圖）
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
  const re = /(^|[\s。．？?！!）)\u0001\u0002])(\d{1,4})\s*[.．、]\s*[（(]\s*([1-4]{1,4})\s*[)）]/g;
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
    // 圖：在 ① 前面的是題目的圖；在某個選項後面、中間沒有文字的是那個選項的圖；
    //     在整題結束（④ 選項的「。」）之後的，也是題目的圖（PDF 常把「如下圖」的圖排在選項下面）
    const fig = { stem: [], opts: [[], [], [], []] }, tail = [];
    for (const t of raw.matchAll(TOK)) {
      const n = +t[1], at = t.index;
      if (at < pos[0]) { fig.stem.push(n); continue; }
      const i = pos.filter(p => p <= at).length - 1;
      const before = noTok(raw.slice(pos[i] + 1, at));
      if (i === 3 && /[。．]\s*$/.test(before)) fig.stem.push(n);
      else if (i === 3 && before.trim()) tail.push(n);   // ④ 有文字、後面才出現的圖：先記著，下面再判斷
      else fig.opts[i].push(n);
    }
    // ④ 的文字後面出現圖，但其他選項都沒有圖：多半是題目的圖（「如下圖」）
    if (tail.length) { if (fig.opts.slice(0, 3).some(o => o.length)) fig.opts[3].push(...tail); else fig.stem.push(...tail); }
    const qtext = joinCJK(noTok(raw.slice(0, pos[0])));
    const options = pos.map((p, i) => joinCJK(noTok(raw.slice(p + 1, i < 3 ? pos[i + 1] : undefined))).replace(/[。．\s]+$/, ''));
    if (!qtext) { skipped.bad++; errors.push(`${where}：題目空白`); return; }
    const hasFig = fig.stem.length || fig.opts.some(o => o.length);
    const optsOk = options.every((o, i) => o || fig.opts[i].length);
    if (!optsOk || (!hasFig && FIG_WORDS.test(qtext))) { skipped.figure++; return; }
    const q = { id: uid('q'), text: qtext.slice(0, 500), options: options.map(o => o.slice(0, 200)), answer: +a.ans - 1, star: 0, subject, explain: '' };
    if (hasFig) q.fig = fig;
    questions.push(q);
  });
  // 3) 星級：依題目＋選項長短分 5 級（短的比較簡單）；看圖的選項當成 10 個字
  const order = questions.map((q, i) => [i, (q.text + q.options.join('')).length + (q.fig ? q.fig.opts.filter(o => o.length).length * 10 : 0)]).sort((x, y) => x[1] - y[1]);
  const cut = [0.25, 0.5, 0.7, 0.88];
  order.forEach(([i], r) => { const p = order.length > 1 ? r / order.length : 0; questions[i].star = 1 + cut.filter(c => p >= c).length; });
  if (!anchors.length) errors.push('找不到「1. (3) 題目①…②…③…④…」格式的題目');
  return { questions, errors, skipped, figures: questions.filter(q => q.fig).length };
}

// ── 讀 PDF（只在瀏覽器用；PDF 工具第一次用到時才從 CDN 載入）──────────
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

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** 找出這一頁畫了哪些圖、畫在哪裡（網頁座標，左上角是原點） */
async function pageImages(lib, page, vp) {
  const O = lib.OPS, ops = await page.getOperatorList();
  const PAINT = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintJpegXObject, O.paintImageXObjectRepeat, O.paintImageMaskXObjectRepeat].filter(x => x !== undefined));
  const out = [], stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const area = vp.width * vp.height;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], args = ops.argsArray[i];
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() || ctm;
    else if (fn === O.transform) ctm = mul(ctm, args);
    else if (fn === O.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(args[0]) && args[0].length === 6) ctm = mul(ctm, args[0]); }
    else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (PAINT.has(fn)) {
      const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => vp.convertToViewportPoint(...apply(ctm, x, y)));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const w = r[2] - r[0], h = r[3] - r[1];
      if (w < 4 || h < 4 || w * h > area * 0.6) continue;   // 太小的點、整頁的背景圖不算
      out.push(r);
    }
  }
  return out;
}

/**
 * 讀 PDF：回傳 { text, images: [{ page, r: [左, 上, 右, 下] }], pdf }
 * text 依版面由上到下、由左到右排成一行一行；圖的位置以 \u0002N\u0002 標在文字裡（N 是 images 的索引）
 */
export async function pdfExtract(file, { images = true } = {}) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = [], imgs = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const items = [];
    for (const it of (await page.getTextContent()).items) {
      if (!it.str || !it.str.trim()) continue;
      const t = it.transform, h = Math.hypot(t[2], t[3]) || it.height || 10;
      const [x, y] = vp.convertToViewportPoint(t[4], t[5]);
      items.push({ x, top: y - h, bot: y + h * 0.15, s: it.str });
    }
    if (images) for (const r of await pageImages(lib, page, vp)) {
      items.push({ x: r[0], top: r[1], bot: r[3], img: imgs.length });
      imgs.push({ page: p, r });
    }
    // 排成一行一行：上下重疊一半以上的算同一行（選項的小圖和 ①②③④ 在同一行）
    items.sort((a, b) => a.top - b.top || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const ov = L => Math.min(L.bot, it.bot) - Math.max(L.top, it.top);
      const L = lines.slice(-6).find(L => ov(L) >= 0.5 * Math.min(L.bot - L.top, it.bot - it.top));
      if (!L) { lines.push({ top: it.top, bot: it.bot, txt: it.img === undefined, items: [it] }); continue; }
      L.items.push(it);
      if (it.img === undefined) {   // 行的高度只看文字，避免一張大圖把上下好幾行黏在一起
        if (L.txt) { L.top = Math.min(L.top, it.top); L.bot = Math.max(L.bot, it.bot); }
        else Object.assign(L, { top: it.top, bot: it.bot, txt: true });
      }
    }
    lines.sort((a, b) => a.top - b.top);
    for (const L of lines) out.push(L.items.sort((a, b) => a.x - b.x).map(it => it.img === undefined ? it.s : ` \u0002${it.img}\u0002 `).join(''));
  }
  return { text: out.join('\n'), images: imgs, pdf };
}

const toB64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const blobOf = (c, type, q) => new Promise(res => c.toBlob(res, type, q));

/**
 * 把圖剪下來：groups 是 [[圖號…], …]，同一組的圖合成一張（同一頁的範圍取聯集）
 * 回傳和 groups 一樣順序的 [{ type, b64 }]；onProgress(已完成, 全部)
 */
export async function cropImages(ex, groups, { maxSide = 1000, onProgress = () => { } } = {}) {
  const res = new Array(groups.length).fill(null);
  const byPage = new Map();
  groups.forEach((g, k) => {
    const page = ex.images[g[0]].page;
    const rs = g.map(i => ex.images[i]).filter(x => x.page === page).map(x => x.r);
    const r = [Math.min(...rs.map(x => x[0])), Math.min(...rs.map(x => x[1])), Math.max(...rs.map(x => x[2])), Math.max(...rs.map(x => x[3]))];
    if (!byPage.has(page)) byPage.set(page, []);
    byPage.get(page).push({ k, r });
  });
  let done = 0;
  for (const [p, list] of byPage) {
    const page = await ex.pdf.getPage(p);
    const base = page.getViewport({ scale: 1 });
    const S = Math.min(4, 5000 / Math.max(base.width, base.height));   // 放大到約 4 倍再剪，線條才清楚
    const vp = page.getViewport({ scale: S });
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    for (const { k, r } of list) {
      const pad = 0;
      const x = Math.max(0, Math.floor((r[0] - pad) * S)), y = Math.max(0, Math.floor((r[1] - pad) * S));
      const w = Math.min(cv.width - x, Math.ceil((r[2] - r[0] + pad * 2) * S)), h = Math.min(cv.height - y, Math.ceil((r[3] - r[1] + pad * 2) * S));
      const f = Math.min(1, maxSide / Math.max(w, h));
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(w * f)); out.height = Math.max(1, Math.round(h * f));
      const oc = out.getContext('2d');
      oc.fillStyle = '#fff'; oc.fillRect(0, 0, out.width, out.height);
      oc.imageSmoothingQuality = 'high';
      oc.drawImage(cv, x, y, w, h, 0, 0, out.width, out.height);
      let blob = await blobOf(out, 'image/png');
      if (blob.size > 300_000) blob = await blobOf(out, 'image/jpeg', 0.85);   // 照片類的圖改用 JPEG，檔案小很多
      res[k] = { type: blob.type, b64: toB64(await blob.arrayBuffer()) };
      onProgress(++done, groups.length);
    }
    cv.width = cv.height = 0;
  }
  return res;
}

/** 純文字（舊的用法；貼上的文字、或只要文字時） */
export async function pdfToText(file) { return (await pdfExtract(file, { images: false })).text; }
