(() => {
  // ../js/store.js
  function make(getStore) {
    let s = null;
    try {
      s = getStore();
      const k = "__xueba_test";
      s.setItem(k, "1");
      s.removeItem(k);
    } catch {
      s = null;
    }
    const mem = /* @__PURE__ */ new Map();
    return {
      persistent: !!s,
      getItem: (k) => {
        try {
          return s ? s.getItem(k) : mem.has(k) ? mem.get(k) : null;
        } catch {
          return null;
        }
      },
      setItem: (k, v) => {
        if (s) s.setItem(k, v);
        else mem.set(k, String(v));
      },
      removeItem: (k) => {
        try {
          s ? s.removeItem(k) : mem.delete(k);
        } catch {
        }
      }
    };
  }
  var local = make(() => window.localStorage);
  var sess = make(() => window.sessionStorage);
  var sandboxed = (() => {
    try {
      return self.origin === "null";
    } catch {
      return true;
    }
  })();

  // ../js/dialog.js
  function overlay(inner) {
    const el = document.createElement("div");
    el.className = "dlg-back";
    el.innerHTML = `<div class="dlg">${inner}</div>`;
    document.body.appendChild(el);
    return el;
  }
  function ask(msg, { ok = "確定", cancel = "取消", danger = false } = {}) {
    return new Promise((res) => {
      const el = overlay(`<p class="dlg-msg">${esc(msg)}</p>
      <div class="dlg-btns"><button class="btn ghost" data-v="0">${esc(cancel)}</button><button class="btn ${danger ? "danger" : "primary"}" data-v="1">${esc(ok)}</button></div>`);
      const done = (v) => {
        el.remove();
        document.removeEventListener("keydown", key);
        res(v);
      };
      const key = (e) => {
        if (e.key === "Escape") done(false);
      };
      document.addEventListener("keydown", key);
      el.addEventListener("click", (e) => {
        const b = e.target.closest("[data-v]");
        if (b) done(b.dataset.v === "1");
        else if (e.target === el) done(false);
      });
      el.querySelector('[data-v="1"]').focus();
    });
  }
  function showText(title, text) {
    const el = overlay(`<h3 class="dlg-title">${esc(title)}</h3>
    <p class="dlg-msg small">這個預覽環境不能直接下載檔案，請全選後複製，貼到記事本或 Excel 另存。</p>
    <textarea class="dlg-text" readonly></textarea>
    <div class="dlg-btns"><button class="btn ghost" data-copy>複製全部</button><button class="btn primary" data-close>關閉</button></div>`);
    const ta = el.querySelector("textarea");
    ta.value = text;
    el.querySelector("[data-close]").onclick = () => el.remove();
    el.querySelector("[data-copy]").onclick = async () => {
      ta.select();
      try {
        await navigator.clipboard.writeText(text);
        el.querySelector("[data-copy]").textContent = "已複製";
      } catch {
        try {
          document.execCommand("copy");
          el.querySelector("[data-copy]").textContent = "已複製";
        } catch {
        }
      }
    };
  }

  // ../js/official.js
  var uid = (p = "id") => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function looksOfficial(text) {
    const t = String(text || "");
    return /[①②③④]/.test(t) && /\d{1,4}\s*[.．、]\s*[（(]\s*[1-4]{1,4}\s*[)）]/.test(t);
  }
  var NOISE = [
    /^\s*\d{5}\s*\S.*(共同科目|甲級|乙級|丙級|單一級|不分級)\s*$/,
    // 職類表頭，例如「90006 職業安全衛生共同科目 不分級」
    /^\s*第\s*\d+\s*頁/,
    /^\s*[-–—]?\s*\d+\s*[-–—]?\s*$/,
    /^\s*\d+\s*\/\s*\d+\s*$/,
    /^\s*(單選題|複選題|選擇題)\s*[:：]?\s*$/,
    // 學科測試試題的頁首、頁尾，例如「在校生工業類丙級專案技能檢定」「115 建築製圖應用─手繪圖 丙 1-3(序001)」
    /^\s*\S*技能檢定\s*$/,
    /^\s*\d{2,3}\s*\S.*[甲乙丙]\s*\d+\s*-\s*\d+\s*[（(]\s*序[\d\s]+[)）]\s*$/,
    /技能檢定學科測試試題\s*$/
  ];
  var CJK = "[\\u2e80-\\u9fff\\uff00-\\uffef①②③④。，、；：？！（）「」]";
  var joinCJK = (s) => s.replace(new RegExp(`(${CJK})\\s+(?=${CJK})`, "g"), "$1").replace(/\s+/g, " ").trim();
  var TOK = /\u0002(\d+)\u0002/g;
  var noTok = (s) => s.replace(TOK, " ");
  var FIG_WORDS = /(如|下|右|左|上|附)\s*圖|圖\s*示\s*為/;
  var RADICAL = { "⺠": "民", "⻑": "長", "⻄": "西", "⻘": "青", "⻝": "食", "⺟": "母", "⻆": "角", "⻤": "鬼", "⻣": "骨", "⻨": "麥", "⻩": "黃", "⻭": "齒", "⻯": "龍", "⻜": "飛", "⻢": "馬", "⻰": "龍", "⺩": "王", "⺮": "竹", "⺶": "羊", "⻌": "辶", "⻍": "辶" };
  function parseOfficialBank(text) {
    const lines = String(text || "").replace(/[\u2e80-\u2fdf]/g, (c) => RADICAL[c] || c.normalize("NFKC")).replace(/\r/g, "").split("\n");
    const parts = [];
    for (const line of lines) {
      if (NOISE.some((r) => r.test(noTok(line)))) continue;
      const m2 = line.match(/工作項目\s*(\d+)\s*[:：]\s*(.*)$/);
      if (m2) {
        const before = line.slice(0, m2.index);
        if (before.trim() && !NOISE.some((r) => r.test(before))) parts.push(before);
        parts.push(`${m2[2].trim()}`);
        continue;
      }
      parts.push(line);
    }
    const all = parts.join("\n");
    const re = /(^|[\s。．？?！!）)\u0001\u0002])(\d{1,4})\s*[.．、]\s*[（(]\s*([1-4]{1,4})\s*[)）]/g;
    const anchors = [];
    let m, prev = 0;
    while (m = re.exec(all)) {
      const n = +m[2];
      if (n !== prev + 1 && n !== 1) continue;
      anchors.push({ n, ans: m[3], start: m.index + m[1].length, body: m.index + m[0].length });
      prev = n;
    }
    const subjectAt = (pos) => {
      const i = all.lastIndexOf("", pos - 1);
      if (i < 0) return "";
      const j = all.lastIndexOf("", i - 1);
      return j < 0 ? "" : all.slice(j + 1, i);
    };
    const questions = [], errors = [], skipped = { multi: 0, figure: 0, bad: 0 };
    anchors.forEach((a, k) => {
      const end = k + 1 < anchors.length ? anchors[k + 1].start : all.length;
      const raw2 = all.slice(a.body, end).replace(/\u0001[^\u0001]*\u0001/g, " ");
      const subject = joinCJK(subjectAt(a.start)).slice(0, 20);
      const where = `${subject ? subject + " " : ""}第 ${a.n} 題`;
      if (a.ans.length > 1) {
        skipped.multi++;
        return;
      }
      const pos = ["①", "②", "③", "④"].map((s) => raw2.indexOf(s));
      if (pos.some((p) => p < 0) || pos.some((p, i) => i && p < pos[i - 1])) {
        skipped.bad++;
        errors.push(`${where}：找不到四個選項 ①～④`);
        return;
      }
      const fig = { stem: [], opts: [[], [], [], []] }, tail = [];
      for (const t of raw2.matchAll(TOK)) {
        const n = +t[1], at = t.index;
        if (at < pos[0]) {
          fig.stem.push(n);
          continue;
        }
        const i = pos.filter((p) => p <= at).length - 1;
        const before = noTok(raw2.slice(pos[i] + 1, at));
        if (i === 3 && /[。．]\s*$/.test(before)) fig.stem.push(n);
        else if (i === 3 && before.trim()) tail.push(n);
        else fig.opts[i].push(n);
      }
      if (tail.length) {
        if (fig.opts.slice(0, 3).some((o) => o.length)) fig.opts[3].push(...tail);
        else fig.stem.push(...tail);
      }
      const qtext = joinCJK(noTok(raw2.slice(0, pos[0])));
      const options = pos.map((p, i) => joinCJK(noTok(raw2.slice(p + 1, i < 3 ? pos[i + 1] : void 0))).replace(/[。．\s]+$/, ""));
      if (!qtext) {
        skipped.bad++;
        errors.push(`${where}：題目空白`);
        return;
      }
      const hasFig2 = fig.stem.length || fig.opts.some((o) => o.length);
      const optsOk = options.every((o, i) => o || fig.opts[i].length);
      if (!optsOk || !hasFig2 && FIG_WORDS.test(qtext)) {
        skipped.figure++;
        return;
      }
      const q = { id: uid("q"), text: qtext.slice(0, 500), options: options.map((o) => o.slice(0, 200)), answer: +a.ans - 1, star: 0, subject, explain: "" };
      if (hasFig2) q.fig = fig;
      questions.push(q);
    });
    const order = questions.map((q, i) => [i, (q.text + q.options.join("")).length + (q.fig ? q.fig.opts.filter((o) => o.length).length * 10 : 0)]).sort((x, y) => x[1] - y[1]);
    const cut = [0.25, 0.5, 0.7, 0.88];
    order.forEach(([i], r) => {
      const p = order.length > 1 ? r / order.length : 0;
      questions[i].star = 1 + cut.filter((c) => p >= c).length;
    });
    if (!anchors.length) errors.push("找不到「1. (3) 題目①…②…③…④…」格式的題目");
    return { questions, errors, skipped, figures: questions.filter((q) => q.fig).length };
  }
  var PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  var pdfjsP = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return pdfjsP || (pdfjsP = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = PDFJS + "pdf.min.js";
      s.onload = () => {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
        res(window.pdfjsLib);
      };
      s.onerror = () => {
        pdfjsP = null;
        rej(new Error("PDF 讀取工具載入失敗，請檢查網路後再試"));
      };
      document.head.appendChild(s);
    }));
  }
  var mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  var apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  async function pageImages(lib, page2, vp) {
    const O = lib.OPS, ops = await page2.getOperatorList();
    const PAINT = new Set([O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintJpegXObject, O.paintImageXObjectRepeat, O.paintImageMaskXObjectRepeat].filter((x) => x !== void 0));
    const out = [], stack = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const area = vp.width * vp.height;
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], args = ops.argsArray[i];
      if (fn === O.save) stack.push(ctm);
      else if (fn === O.restore) ctm = stack.pop() || ctm;
      else if (fn === O.transform) ctm = mul(ctm, args);
      else if (fn === O.paintFormXObjectBegin) {
        stack.push(ctm);
        if (Array.isArray(args[0]) && args[0].length === 6) ctm = mul(ctm, args[0]);
      } else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
      else if (PAINT.has(fn)) {
        const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => vp.convertToViewportPoint(...apply(ctm, x, y)));
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const w = r[2] - r[0], h = r[3] - r[1];
        if (w < 4 || h < 4 || w * h > area * 0.6) continue;
        out.push(r);
      }
    }
    return out;
  }
  async function pdfExtract(file, { images = true } = {}) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const out = [], imgs = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page2 = await pdf.getPage(p);
      const vp = page2.getViewport({ scale: 1 });
      const items = [];
      for (const it of (await page2.getTextContent()).items) {
        if (!it.str || !it.str.trim()) continue;
        const t = it.transform, h = Math.hypot(t[2], t[3]) || it.height || 10;
        const [x, y] = vp.convertToViewportPoint(t[4], t[5]);
        items.push({ x, top: y - h, bot: y + h * 0.15, s: it.str });
      }
      if (images) for (const r of await pageImages(lib, page2, vp)) {
        items.push({ x: r[0], top: r[1], bot: r[3], img: imgs.length });
        imgs.push({ page: p, r });
      }
      items.sort((a, b) => a.top - b.top || a.x - b.x);
      const lines = [];
      for (const it of items) {
        const ov = (L2) => Math.min(L2.bot, it.bot) - Math.max(L2.top, it.top);
        const L = lines.slice(-6).find((L2) => ov(L2) >= 0.5 * Math.min(L2.bot - L2.top, it.bot - it.top));
        if (!L) {
          lines.push({ top: it.top, bot: it.bot, txt: it.img === void 0, items: [it] });
          continue;
        }
        L.items.push(it);
        if (it.img === void 0) {
          if (L.txt) {
            L.top = Math.min(L.top, it.top);
            L.bot = Math.max(L.bot, it.bot);
          } else Object.assign(L, { top: it.top, bot: it.bot, txt: true });
        }
      }
      lines.sort((a, b) => a.top - b.top);
      for (const L of lines) out.push(L.items.sort((a, b) => a.x - b.x).map((it) => it.img === void 0 ? it.s : ` ${it.img} `).join(""));
    }
    return { text: out.join("\n"), images: imgs, pdf };
  }
  var toB64 = (buf) => {
    let s = "";
    const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  };
  var blobOf = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
  async function cropImages(ex, groups, { maxSide = 1e3, onProgress = () => {
  } } = {}) {
    const res = new Array(groups.length).fill(null);
    const byPage = /* @__PURE__ */ new Map();
    groups.forEach((g, k) => {
      const page2 = ex.images[g[0]].page;
      const rs = g.map((i) => ex.images[i]).filter((x) => x.page === page2).map((x) => x.r);
      const r = [Math.min(...rs.map((x) => x[0])), Math.min(...rs.map((x) => x[1])), Math.max(...rs.map((x) => x[2])), Math.max(...rs.map((x) => x[3]))];
      if (!byPage.has(page2)) byPage.set(page2, []);
      byPage.get(page2).push({ k, r });
    });
    let done = 0;
    for (const [p, list] of byPage) {
      const page2 = await ex.pdf.getPage(p);
      const base = page2.getViewport({ scale: 1 });
      const S = Math.min(4, 5e3 / Math.max(base.width, base.height));
      const vp = page2.getViewport({ scale: S });
      const cv = document.createElement("canvas");
      cv.width = Math.ceil(vp.width);
      cv.height = Math.ceil(vp.height);
      const ctx = cv.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page2.render({ canvasContext: ctx, viewport: vp }).promise;
      for (const { k, r } of list) {
        const pad = 0;
        const x = Math.max(0, Math.floor((r[0] - pad) * S)), y = Math.max(0, Math.floor((r[1] - pad) * S));
        const w = Math.min(cv.width - x, Math.ceil((r[2] - r[0] + pad * 2) * S)), h = Math.min(cv.height - y, Math.ceil((r[3] - r[1] + pad * 2) * S));
        const f = Math.min(1, maxSide / Math.max(w, h));
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(w * f));
        out.height = Math.max(1, Math.round(h * f));
        const oc = out.getContext("2d");
        oc.fillStyle = "#fff";
        oc.fillRect(0, 0, out.width, out.height);
        oc.imageSmoothingQuality = "high";
        oc.drawImage(cv, x, y, w, h, 0, 0, out.width, out.height);
        let blob = await blobOf(out, "image/png");
        if (blob.size > 3e5) blob = await blobOf(out, "image/jpeg", 0.85);
        res[k] = { type: blob.type, b64: toB64(await blob.arrayBuffer()) };
        onProgress(++done, groups.length);
      }
      cv.width = cv.height = 0;
    }
    return res;
  }

  // ../js/data.js
  function uid2(p = "id") {
    return p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function parseCSV(text) {
    text = String(text || "").replace(/^﻿/, "");
    const head = text.split(/\r?\n/).slice(0, 10);
    const delim = head.some((l) => l.includes("	")) ? "	" : ",";
    const rows = [];
    let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            f += '"';
            i++;
          } else q = false;
        } else f += c;
      } else if (c === '"') q = true;
      else if (c === delim) {
        row.push(f);
        f = "";
      } else if (c === "\n") {
        row.push(f);
        rows.push(row);
        row = [];
        f = "";
      } else if (c !== "\r") f += c;
    }
    if (f !== "" || row.length) {
      row.push(f);
      rows.push(row);
    }
    return rows.filter((r) => r.some((x) => x.trim() !== ""));
  }
  function toCSV(rows) {
    return "\uFEFF" + rows.map((r) => r.map((v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(",")).join("\n");
  }
  function mapHeaders(header, aliases) {
    const idx = {};
    header.forEach((h, i) => {
      const k = h.trim().toLowerCase().replace(/[\s（）()]/g, "");
      for (const [key, list] of Object.entries(aliases)) {
        if (idx[key] === void 0 && list.some((a) => k === a.toLowerCase())) idx[key] = i;
      }
    });
    return idx;
  }
  var GRADE_ALIASES = {
    studentNo: ["學號", "studentno", "id"],
    name: ["姓名", "name"],
    className: ["班級", "class", "classname"],
    email: ["信箱", "電子郵件", "email", "e-mail", "學校信箱", "gmail"],
    exam: ["考試", "考試名稱", "段考", "exam"]
  };
  var NOT_SUBJECT = /^(座號|號碼|序號|編號|性別|身分證.*|生日|出生.*|.*密碼.*|帳號|password|總分|總成績|段考總成績|總計|合計|平均|.*平均.*|名次|.*排名|.*排|等第|.*等級|備註|說明|學分.*|班導.*|導師|total|sum|avg|average|rank|no|seat|note|remark)$/i;
  function scoreOf(v) {
    const t = String(v ?? "").replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248));
    const m = /\d+(?:\.\d+)?/.exec(t);
    return m ? Number(m[0]) : null;
  }
  function parseGrades(text) {
    const rows = parseCSV(text);
    let h = -1, ix = {};
    for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
      const m = mapHeaders(rows[i], GRADE_ALIASES);
      if (m.studentNo !== void 0 && m.name !== void 0) {
        h = i;
        ix = m;
      }
    }
    if (h < 0) return { records: [], subjects: [], errors: ["找不到標題列：需要有「學號」和「姓名」這兩欄"] };
    const header = rows[h].map((x) => String(x ?? "").trim());
    const meta = new Set(Object.values(ix));
    let subjCols = header.map((name, i) => ({ name, i })).filter((c) => c.name && !meta.has(c.i) && !NOT_SUBJECT.test(c.name.replace(/[\s()（）]/g, "")));
    const body = rows.slice(h + 1);
    subjCols = subjCols.filter((c) => body.some((r) => scoreOf(r[c.i]) !== null));
    if (!subjCols.length) return { records: [], subjects: [], errors: ["找不到任何科目的分數"] };
    const records = [], errors = [];
    body.forEach((r) => {
      const get = (k) => ix[k] === void 0 ? "" : String(r[ix[k]] ?? "").trim();
      const rec = { studentNo: get("studentNo").replace(/\s/g, ""), name: get("name"), className: get("className"), exam: get("exam"), email: get("email").toLowerCase(), scores: {} };
      if (!rec.studentNo && !rec.name) return;
      if (!rec.studentNo || !rec.name) {
        errors.push(`${rec.studentNo ? "學號 " + rec.studentNo : rec.name}：學號或姓名空白`);
        return;
      }
      for (const c of subjCols) {
        const v = scoreOf(r[c.i]);
        if (v !== null) rec.scores[c.name] = v;
      }
      if (!Object.keys(rec.scores).length) {
        errors.push(`學號 ${rec.studentNo}（${rec.name}）：沒有任何科目分數`);
        return;
      }
      records.push(rec);
    });
    return { records, subjects: subjCols.map((c) => c.name), errors };
  }
  function parsePasswords(text) {
    const rows = parseCSV(text);
    let h = -1, ix = {};
    for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
      const m = mapHeaders(rows[i], { studentNo: ["學號", "帳號", "studentno", "id", "username"], password: ["初始密碼", "密碼", "預設密碼", "password"], name: ["姓名", "name"] });
      if (m.studentNo !== void 0 && m.password !== void 0) {
        h = i;
        ix = m;
      }
    }
    if (h < 0) return { records: [], errors: ["找不到標題列：需要有「學號」和「初始密碼」這兩欄"] };
    const records = [], errors = [], seen = /* @__PURE__ */ new Set();
    rows.slice(h + 1).forEach((r) => {
      const get = (k) => ix[k] === void 0 ? "" : String(r[ix[k]] ?? "").trim();
      const studentNo = get("studentNo").replace(/\s/g, ""), password = get("password"), who = studentNo + (get("name") ? `（${get("name")}）` : "");
      if (!studentNo && !password) return;
      if (!studentNo) {
        errors.push(`密碼「${"*".repeat(Math.min(password.length, 8))}」那一列沒有學號`);
        return;
      }
      if (!password) {
        errors.push(`學號 ${who}：密碼空白`);
        return;
      }
      if (password.length < 6) {
        errors.push(`學號 ${who}：密碼至少 6 個字`);
        return;
      }
      if (password.length > 64) {
        errors.push(`學號 ${who}：密碼最多 64 個字`);
        return;
      }
      if (password.toLowerCase() === studentNo.toLowerCase()) {
        errors.push(`學號 ${who}：密碼不能和帳號（學號）一樣`);
        return;
      }
      if (seen.has(studentNo.toLowerCase())) {
        errors.push(`學號 ${who}：檔案裡重複出現`);
        return;
      }
      seen.add(studentNo.toLowerCase());
      records.push({ studentNo, password });
    });
    return { records, errors };
  }
  function parseTeachers(text) {
    const rows = parseCSV(text);
    let h = -1, ix = {};
    for (let i = 0; i < Math.min(rows.length, 10) && h < 0; i++) {
      const m = mapHeaders(rows[i], { username: ["帳號", "老師帳號", "教師帳號", "登入帳號", "username", "account", "id"], name: ["姓名", "老師姓名", "教師姓名", "name"], email: ["gmail", "信箱", "電子郵件", "email", "e-mail"], password: ["初始密碼", "密碼", "預設密碼", "password"] });
      if (m.username !== void 0) {
        h = i;
        ix = m;
      }
    }
    if (h < 0) return { records: [], errors: ["找不到標題列：至少要有「帳號」這一欄（新老師還要有「姓名」）"] };
    const records = [], errors = [], seen = /* @__PURE__ */ new Set();
    rows.slice(h + 1).forEach((r) => {
      const get = (k) => ix[k] === void 0 ? "" : String(r[ix[k]] ?? "").trim();
      const username = get("username").replace(/\s/g, "").toLowerCase(), name = get("name"), email = get("email").toLowerCase(), password = get("password");
      const who = username + (name ? `（${name}）` : "");
      if (!username && !name && !password) return;
      if (!username) {
        errors.push(`「${name || "（沒有姓名）"}」那一列沒有帳號`);
        return;
      }
      if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(username)) {
        errors.push(`帳號 ${who}：只能用小寫英文、數字、. _ -，2～32 個字`);
        return;
      }
      if (password && password.length < 6) {
        errors.push(`帳號 ${who}：密碼至少 6 個字`);
        return;
      }
      if (password.length > 64) {
        errors.push(`帳號 ${who}：密碼最多 64 個字`);
        return;
      }
      if (password && password.toLowerCase() === username) {
        errors.push(`帳號 ${who}：密碼不能和帳號一樣`);
        return;
      }
      if (seen.has(username)) {
        errors.push(`帳號 ${who}：檔案裡重複出現`);
        return;
      }
      seen.add(username);
      records.push({ username, name, email, password });
    });
    return { records, errors };
  }
  var Q_ALIASES = {
    text: ["題目", "題幹", "question"],
    a: ["a", "選項a", "選項1"],
    b: ["b", "選項b", "選項2"],
    c: ["c", "選項c", "選項3"],
    d: ["d", "選項d", "選項4"],
    answer: ["答案", "正解", "answer"],
    star: ["星級", "難度", "star", "level"],
    subject: ["科目", "subject"],
    explain: ["解析", "說明", "explanation"]
  };
  function parseQuestions(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return { questions: [], errors: ["檔案沒有資料列"] };
    const ix = mapHeaders(rows[0], Q_ALIASES);
    const miss = ["text", "a", "b", "c", "d", "answer", "star"].filter((k) => ix[k] === void 0);
    if (miss.length) return { questions: [], errors: ["缺少欄位：" + miss.join("、") + "（需要：題目、選項A~D、答案、星級）"] };
    const questions = [], errors = [];
    rows.slice(1).forEach((r, n) => {
      const get = (k) => ix[k] === void 0 ? "" : String(r[ix[k]] ?? "").trim();
      const ansRaw = get("answer").toUpperCase().replace("Ａ", "A").replace("Ｂ", "B").replace("Ｃ", "C").replace("Ｄ", "D");
      const answer = "ABCD".indexOf(ansRaw) >= 0 && ansRaw.length === 1 ? "ABCD".indexOf(ansRaw) : ["1", "2", "3", "4"].indexOf(ansRaw);
      const star = parseInt(get("star"), 10);
      if (!get("text")) {
        errors.push(`第 ${n + 2} 列：題目空白`);
        return;
      }
      if (answer < 0) {
        errors.push(`第 ${n + 2} 列：答案需為 A~D`);
        return;
      }
      if (!(star >= 1 && star <= 5)) {
        errors.push(`第 ${n + 2} 列：星級需為 1~5`);
        return;
      }
      questions.push({ id: uid2("q"), text: get("text"), options: [get("a"), get("b"), get("c"), get("d")], answer, star, subject: get("subject"), explain: get("explain") });
    });
    return { questions, errors };
  }
  function answerOf(v) {
    if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v <= 3 ? v : -1;
    const t = String(v ?? "").trim().toUpperCase().replace(/[Ａ-Ｄ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[()（）]/g, "");
    if (/^[ABCD]$/.test(t)) return "ABCD".indexOf(t);
    if (/^[1-4]$/.test(t)) return Number(t) - 1;
    return -1;
  }
  var IMG_HASH = /^[0-9a-f]{64}$/;
  var DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,/i;
  function parseBankJSON(obj) {
    if (Array.isArray(obj)) obj = { questions: obj };
    if (!obj || typeof obj !== "object" || !Array.isArray(obj.questions)) return { questions: [], errors: ["JSON 裡找不到 questions（題目清單）"] };
    const pool = obj.images && typeof obj.images === "object" ? obj.images : {};
    const errors = [], questions = [], images = /* @__PURE__ */ new Set();
    const imgOf = (v, where) => {
      if (v === null || v === void 0 || v === "") return "";
      let t = String(v).trim();
      if (!DATA_URL.test(t) && !IMG_HASH.test(t) && typeof pool[t] === "string") t = pool[t].trim();
      if (DATA_URL.test(t)) {
        images.add(t);
        return t;
      }
      if (IMG_HASH.test(t)) return t;
      errors.push(`${where}：圖「${String(v).slice(0, 30)}」看不懂（要用 data:image/png;base64,… 或 images 裡的代號）`);
      return null;
    };
    obj.questions.forEach((x, n) => {
      const at = `第 ${n + 1} 題`;
      if (!x || typeof x !== "object") {
        errors.push(`${at}：格式不正確`);
        return;
      }
      const text = String(x.text ?? x["題目"] ?? "").trim();
      let opts = Array.isArray(x.options) ? x.options : Array.isArray(x["選項"]) ? x["選項"] : ["A", "B", "C", "D"].map((k) => x[k] ?? x["選項" + k]);
      opts = [0, 1, 2, 3].map((i) => String(opts[i] ?? "").trim());
      const answer = answerOf(x.answer ?? x["答案"]);
      const starRaw = x.star ?? x["星級"] ?? x["難度"];
      const star = starRaw === void 0 || starRaw === "" || starRaw === null ? 3 : Number(starRaw);
      const img = imgOf(x.img ?? x["題目圖"], at);
      const optSrc = Array.isArray(x.optImg) ? x.optImg : Array.isArray(x["選項圖"]) ? x["選項圖"] : [];
      const optImg = [0, 1, 2, 3].map((i) => imgOf(optSrc[i], `${at} 選項 ${"ABCD"[i]}`));
      if (img === null || optImg.includes(null)) return;
      if (!text) {
        errors.push(`${at}：題目空白`);
        return;
      }
      if (text.length > 500) {
        errors.push(`${at}：題目超過 500 個字`);
        return;
      }
      if (answer < 0) {
        errors.push(`${at}：答案要是 A～D`);
        return;
      }
      if (!(Number.isInteger(star) && star >= 1 && star <= 5)) {
        errors.push(`${at}：星級要是 1～5 的整數`);
        return;
      }
      if (opts.some((o, i) => !o && !optImg[i])) {
        errors.push(`${at}：四個選項都要有文字或圖`);
        return;
      }
      if (opts.some((o) => o.length > 200)) {
        errors.push(`${at}：選項超過 200 個字`);
        return;
      }
      const q = { id: uid2("q"), text, options: opts, answer, star, subject: String(x.subject ?? x["科目"] ?? "").trim().slice(0, 20), explain: String(x.explain ?? x["解析"] ?? "").trim().slice(0, 500) };
      if (img) q.img = img;
      if (optImg.some(Boolean)) q.optImg = optImg;
      questions.push(q);
    });
    return { name: String(obj.name ?? obj["題庫名稱"] ?? "").trim(), subject: String(obj.subject ?? obj["科目"] ?? "").trim(), questions, errors, images: [...images] };
  }
  function downloadFile(name, content, mime = "text/csv;charset=utf-8") {
    if (sandboxed) return showText(name, String(content).replace(/^\ufeff/, ""));
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2e3);
  }

  // ../js/config.js
  var raw = typeof window !== "undefined" && window.XUEBA_CONFIG || {};
  var CONFIG = {
    firebase: { apiKey: "", authDomain: "", projectId: "", appId: "", ...raw.firebase || {} },
    // 伺服器網址：網站和伺服器部署在一起（同一個網址）時用 'same-origin'
    serverUrl: raw.serverUrl || "same-origin",
    // 'firebase'：正式環境；'dev'：本機模擬測試（Gmail 登入改成輸入信箱）
    authMode: "firebase"
  };
  try {
    const q = new URLSearchParams(location.search);
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      if (q.get("server")) CONFIG.serverUrl = q.get("server");
      if (q.get("auth") === "dev") CONFIG.authMode = "dev";
    }
  } catch {
  }
  var GOOGLE = CONFIG.authMode === "dev" || !!(CONFIG.firebase.apiKey && CONFIG.firebase.projectId);

  // ../js/net.js
  var KEY = "xueba_token";
  var token = {
    get() {
      return sess.getItem(KEY) || local.getItem(KEY) || "";
    },
    set(t, remember) {
      sess.removeItem(KEY);
      local.removeItem(KEY);
      if (t) (remember ? local : sess).setItem(KEY, t);
    },
    /** 換一組新的憑證（改密碼後），保持原本記住或不記住 */
    replace(t) {
      const remember = !!local.getItem(KEY);
      this.set(t, remember);
    }
  };
  var baseUrl = () => (CONFIG.serverUrl === "same-origin" ? location.origin : CONFIG.serverUrl).replace(/\/$/, "");
  var imgUrl = (h) => `${baseUrl()}/api/img/${h}`;
  async function api(method, path, body) {
    const t = token.get();
    let r;
    try {
      r = await fetch(`${baseUrl()}/api/${path}`, {
        method,
        headers: { ...t ? { authorization: "Bearer " + t } : {}, ...body ? { "content-type": "application/json" } : {} },
        body: body ? JSON.stringify(body) : void 0
      });
    } catch {
      throw Object.assign(new Error("連不上伺服器，請檢查網路"), { status: 0 });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `伺服器錯誤（${r.status}）`), { status: r.status });
    return j;
  }
  var fb = null;
  async function firebaseAuth() {
    if (fb) return fb;
    const v = "10.12.2";
    const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`);
    const A = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`);
    const app2 = initializeApp(CONFIG.firebase);
    fb = { A, auth: A.getAuth(app2) };
    return fb;
  }
  async function googleIdToken() {
    if (CONFIG.authMode === "dev") {
      const email = prompt("本機模擬：輸入 Gmail 信箱");
      if (!email) throw Object.assign(new Error("取消"), { code: "popup-closed" });
      return "dev:" + email.trim();
    }
    const { A, auth } = await firebaseAuth();
    const provider = new A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    try {
      const cred = await A.signInWithPopup(auth, provider);
      return await cred.user.getIdToken();
    } catch (err) {
      const c = err.code || "";
      if (/popup-closed|cancelled-popup/.test(c)) throw Object.assign(new Error("取消"), { code: "popup-closed" });
      if (/popup-blocked/.test(c)) throw new Error("瀏覽器擋住了登入視窗，請允許這個網站開啟彈出視窗後再試一次");
      if (/unauthorized-domain/.test(c)) throw new Error("這個網址還沒加入 Firebase 的「授權網域」，請管理者到 Firebase 主控台設定");
      if (/operation-not-allowed/.test(c)) throw new Error("Firebase 還沒開啟 Google 登入，請管理者到 Firebase 主控台設定");
      throw new Error("Google 登入失敗：" + (err.message || err));
    } finally {
      try {
        await A.signOut(auth);
      } catch {
      }
    }
  }
  function connect(path, { onMessage, onStatus = () => {
  }, reconnect = false }) {
    let ws = null, closedByMe = false, tries = 0, ping = null;
    const base = baseUrl().replace(/^http/, "ws");
    const open = () => {
      if (closedByMe) return;
      const t = token.get();
      if (!t) {
        onStatus("failed", "登入已過期，請重新登入");
        return;
      }
      ws = new WebSocket(`${base}${path}?token=${encodeURIComponent(t)}`);
      ws.onopen = () => {
        tries = 0;
        onStatus("open");
        clearInterval(ping);
        ping = setInterval(() => {
          try {
            ws.send("ping");
          } catch {
          }
        }, 25e3);
      };
      ws.onmessage = (e) => {
        if (e.data === "pong") return;
        try {
          onMessage(JSON.parse(e.data));
        } catch (err) {
          console.error(err);
        }
      };
      ws.onclose = () => {
        clearInterval(ping);
        if (closedByMe) return;
        if (reconnect && tries < 20) {
          tries++;
          onStatus("retrying", tries);
          setTimeout(open, Math.min(8e3, 800 * tries));
        } else onStatus("closed");
      };
    };
    open();
    return {
      send(o) {
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify(o));
          return true;
        }
        return false;
      },
      close() {
        closedByMe = true;
        clearInterval(ping);
        try {
          ws?.close();
        } catch {
        }
      }
    };
  }

  // ../js/repo.js
  var pct = (a, b) => b ? Math.round(a / b * 100) : 0;
  var enc = encodeURIComponent;
  var me = () => api("GET", "me");
  var logout = () => api("POST", "auth/logout").catch(() => {
  });
  var changePassword = (current, password) => api("POST", "me/password", { current, password });
  var setNickname = (nickname) => api("PUT", "me/nickname", { nickname });
  var bindGoogle = (idToken) => api("POST", "me/google", { idToken });
  var unbindGoogle = () => api("DELETE", "me/google");
  var settingsCache = null;
  var formulaCache = null;
  async function settings(force = false) {
    if (!settingsCache || force) {
      const r = await me();
      settingsCache = r.settings || {};
      formulaCache = r.formulas || null;
    }
    return settingsCache;
  }
  var formulas = () => formulaCache;
  async function saveSettings(s) {
    const r = await api("PUT", "settings", s);
    settingsCache = r.settings;
    formulaCache = r.formulas;
    return settingsCache;
  }
  var defaultSettings = async () => (await api("GET", "settings/defaults")).settings;
  var allocPoint = (stat, n = 1) => api("POST", "me/alloc", { stat, n });
  var infuse = (stat, amount) => api("POST", "me/infuse", { stat, amount });
  async function studentHome() {
    const r = await me();
    settingsCache = r.settings;
    const s = r.stats || {};
    return { me: r.me, levels: r.levels, growth: r.growth || null, record: { answered: s.answered || 0, ok: s.correct || 0, wrong: (s.answered || 0) - (s.correct || 0), battles: s.battles || 0, wins: s.wins || 0 } };
  }
  var RECENT = "xueba_recent_rooms";
  function rememberRoom(r, schoolId) {
    try {
      const list = JSON.parse(local.getItem(RECENT) || "[]").filter((x) => x.code !== r.code);
      list.unshift({ code: r.code, name: r.name, bankName: r.bankName || r.bank?.name || "", ownerName: r.ownerName || "", schoolId });
      local.setItem(RECENT, JSON.stringify(list.slice(0, 12)));
    } catch {
    }
  }
  async function searchRooms(q, schoolId) {
    q = String(q || "").trim();
    if (!q) {
      try {
        return JSON.parse(local.getItem(RECENT) || "[]").filter((r) => r.schoolId === schoolId).map((r) => ({ ...r, id: r.code, recent: true }));
      } catch {
        return [];
      }
    }
    if (/^\d{6}$/.test(q)) {
      const r = await getRoom(q, schoolId).catch(() => null);
      return r ? [r] : [];
    }
    return (await api("GET", "rooms?q=" + enc(q))).rooms;
  }
  async function getRoom(code, schoolId) {
    try {
      const r = (await api("GET", "rooms/" + enc(code))).room;
      rememberRoom(r, schoolId);
      return r;
    } catch (e) {
      if (e.status === 404 || e.status === 400) return null;
      throw e;
    }
  }
  var enterRoom = (room) => api("POST", `rooms/${room.code}/enter`, { roomName: room.name }).catch(() => {
  });
  async function staffRooms(user) {
    return (await api("GET", "rooms" + (user.role === "admin" ? "?all=1" : ""))).rooms;
  }
  async function createRoom({ name, bankIds, formula = null, turnSeconds = null }) {
    return (await api("POST", "rooms", { name, bankIds, formula, turnSeconds })).room;
  }
  async function updateRoom(code, patch) {
    return (await api("PUT", "rooms/" + enc(code), patch)).room;
  }
  async function schoolRooms() {
    return (await api("GET", "rooms?list=1")).rooms;
  }
  async function publicSchools() {
    return (await api("GET", "public/schools")).schools;
  }
  var deleteRoom = (room) => api("DELETE", "rooms/" + room.code);
  async function listBanks() {
    return (await api("GET", "banks")).banks;
  }
  async function getBank(id) {
    return (await api("GET", "banks/" + enc(id))).bank;
  }
  async function addBank({ name, subject, questions }) {
    return (await api("POST", "banks", { name, subject, questions })).bank;
  }
  var deleteBank = (id) => api("DELETE", "banks/" + enc(id));
  var deleteQuestion = (bankId, qid) => api("DELETE", `banks/${enc(bankId)}/questions/${enc(qid)}`);
  async function setQuestionImages(bankId, qid, figs) {
    return (await api("PUT", `banks/${enc(bankId)}/questions/${enc(qid)}`, figs)).question;
  }
  var hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
  var bytesOf = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  async function uploadImages(list, onProgress = () => {
  }) {
    const hashes = await Promise.all(list.map(async (x) => hex(await crypto.subtle.digest("SHA-256", bytesOf(x.b64)))));
    const uniq = [...new Map(hashes.map((h, i) => [h, list[i]])).entries()];
    const missing = /* @__PURE__ */ new Set();
    for (let i = 0; i < uniq.length; i += 1e3) (await api("POST", "images/missing", { hashes: uniq.slice(i, i + 1e3).map((x) => x[0]) })).missing.forEach((h) => missing.add(h));
    const todo = uniq.filter(([h]) => missing.has(h));
    let batch = [], size = 0, done = 0;
    const send = async () => {
      if (!batch.length) return;
      const r = await api("POST", "images", { images: batch.map(([, x]) => ({ b64: x.b64 })) });
      if (r.hashes.some((h, k) => h !== batch[k][0])) throw new Error("圖上傳後檢查不一致，請再試一次");
      done += batch.length;
      onProgress(done, todo.length);
      batch = [];
      size = 0;
    };
    for (const it of todo) {
      if (size + it[1].b64.length > 9e5) await send();
      batch.push(it);
      size += it[1].b64.length;
    }
    await send();
    return hashes;
  }
  async function listLibrary() {
    return (await api("GET", "library")).library;
  }
  async function getLibrary(id) {
    return (await api("GET", "library/" + enc(id))).bank;
  }
  var shareBank = ({ bankId, name, note }) => api("POST", "library", { bankId, name, note });
  var unshareLibrary = (id) => api("DELETE", "library/" + enc(id));
  async function copyLibrary(id, name) {
    return (await api("POST", `library/${enc(id)}/copy`, { name })).bank;
  }
  async function classes() {
    return (await settings(true)).classes || [];
  }
  async function listStudents({ className = "", no = "" } = {}) {
    if (!className && !no) return [];
    return (await api("GET", "grades?" + (no ? "no=" + enc(no) : "className=" + enc(className)))).students;
  }
  async function importGrades(records, onProgress = () => {
  }) {
    let saved = 0;
    const errors = [], created = [];
    for (let i = 0; i < records.length; i += 400) {
      const r = await api("POST", "grades", { records: records.slice(i, i + 400) });
      saved += r.saved;
      errors.push(...r.errors);
      created.push(...r.created);
      onProgress(Math.min(records.length, i + 400), records.length);
    }
    settingsCache = null;
    return { saved, errors, created };
  }
  async function listAccounts(params) {
    return (await api("GET", "accounts?" + new URLSearchParams(params))).accounts;
  }
  async function addTeacher(o) {
    return (await api("POST", "accounts", o)).account;
  }
  var updateAccount = (id, patch) => api("PUT", "accounts/" + enc(id), patch);
  var resetAccount = (id) => api("POST", `accounts/${enc(id)}/reset`);
  var deleteAccount = (id) => api("DELETE", "accounts/" + enc(id));
  var PBKDF2_ITER = 5e4;
  async function hashInBrowser(password) {
    if (!globalThis.crypto?.subtle) throw new Error("這個瀏覽器不能加密密碼，請用新版的 Chrome、Edge 或 Safari，並確認網址是 https 開頭");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITER }, key, 256);
    const hex2 = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
    return { s: hex2(salt), h: hex2(bits), i: PBKDF2_ITER };
  }
  async function importInitPasswords(records, overwrite, onProgress = () => {
  }) {
    let saved = 0;
    const errors = [], skipped = [];
    for (let i = 0; i < records.length; i += 200) {
      const part = records.slice(i, i + 200), out = [];
      for (let j = 0; j < part.length; j += 8) {
        out.push(...await Promise.all(part.slice(j, j + 8).map(async (x) => ({ studentNo: x.studentNo, pass: await hashInBrowser(x.password) }))));
        onProgress(i + Math.min(part.length, j + 8), records.length, "加密中");
      }
      const r = await api("POST", "accounts/initpass", { records: out, overwrite: !!overwrite });
      saved += r.saved;
      errors.push(...r.errors);
      skipped.push(...r.skipped);
      onProgress(Math.min(records.length, i + 200), records.length, "上傳中");
    }
    return { saved, errors, skipped };
  }
  async function importTeachers(records, overwrite, onProgress = () => {
  }) {
    const out = { created: [], updated: 0, passSet: 0, skipped: [], errors: [] };
    for (let i = 0; i < records.length; i += 200) {
      const part = records.slice(i, i + 200), recs = [];
      for (let j = 0; j < part.length; j += 8) {
        recs.push(...await Promise.all(part.slice(j, j + 8).map(async (x) => ({ username: x.username, name: x.name, email: x.email, ...x.password ? { pass: await hashInBrowser(x.password) } : {} }))));
        onProgress(i + Math.min(part.length, j + 8), records.length, "加密中");
      }
      const r = await api("POST", "accounts/teachers", { records: recs, overwrite: !!overwrite });
      out.created.push(...r.created);
      out.updated += r.updated;
      out.passSet += r.passSet;
      out.skipped.push(...r.skipped);
      out.errors.push(...r.errors);
      onProgress(Math.min(records.length, i + 200), records.length, "上傳中");
    }
    return out;
  }
  async function initialCodes(params) {
    return (await api("GET", "accounts/codes?" + new URLSearchParams(params))).list;
  }
  async function listSchools() {
    return (await api("GET", "schools")).schools;
  }
  var addSchool = (o) => api("POST", "schools", o);
  var updateSchool = (code, patch) => api("PUT", "schools/" + enc(code), patch);
  async function addRegistrar(code, o) {
    return (await api("POST", `schools/${enc(code)}/registrars`, o)).account;
  }
  var opsUsage = () => api("GET", "ops/usage");
  var saveOps = (o) => api("PUT", "ops/settings", o);
  var runCleanup = () => api("POST", "ops/cleanup");
  async function startAiBattle(room) {
    return (await api("POST", "battle/ai", { roomCode: room.code })).battleId;
  }
  async function analytics({ className = "", roomId = "", days = 30 }) {
    const qs = new URLSearchParams({ days: String(days) });
    if (className) qs.set("className", className);
    if (roomId) qs.set("roomCode", roomId);
    const r = await api("GET", "analytics?" + qs);
    const answers = [], battles = [];
    for (const b of r.battles) {
      const humans = b.players.filter((p) => !p.ai);
      for (const p of humans) {
        if (className && p.className !== className) continue;
        const opp = b.players.find((x) => x !== p);
        battles.push({ ts: b.endedAt, studentNo: p.studentNo, roomId: b.roomCode, roomName: b.roomName, result: p.result === "none" ? "quit" : p.result, opponent: opp?.name || "", answered: p.answered, correctCount: p.correct, mode: b.mode });
      }
      for (const a of b.answers) {
        const p = humans.find((x) => x.studentNo === a.studentNo);
        if (!p || className && p.className !== className) continue;
        answers.push({ ...a, name: p.name, className: p.className, roomId: b.roomCode, roomName: b.roomName });
      }
    }
    const logins = {};
    for (const [no, s] of Object.entries(r.stats || {})) logins[no] = { count: s.loginCount || 0, last: s.lastLoginAt || 0 };
    let students = r.students;
    const roomOnly = !className && !!roomId;
    if (roomOnly) {
      const m = /* @__PURE__ */ new Map();
      r.battles.forEach((b) => b.players.forEach((p) => {
        if (!p.ai && !m.has(p.studentNo)) m.set(p.studentNo, { studentNo: p.studentNo, name: p.name, className: p.className });
      }));
      students = [...m.values()];
    }
    return { students, answers, battles, logins: roomOnly ? null : logins, reads: r._usage?.reads || 0 };
  }
  async function studentTimeline(no) {
    const r = await api("GET", `students/${enc(no)}/logs`);
    const out = r.logs.map((l) => ({ ...l }));
    for (const b of r.battles) {
      const p = b.players.find((x) => x.studentNo === no), opp = b.players.find((x) => x !== p);
      out.push({ ts: b.endedAt, type: "battle_end", result: p?.result === "none" ? "quit" : p?.result, roomName: b.roomName, opponent: opp?.name || "", answered: p?.answered, correctCount: p?.correct });
      b.answers.filter((a) => a.studentNo === no).forEach((a) => out.push({ ...a, type: "answer", roomName: b.roomName }));
    }
    return out.sort((x, y) => (y.ts || 0) - (x.ts || 0));
  }
  var exportCloud = (withBattles) => api("GET", "admin/export" + (withBattles ? "?battles=1" : ""));

  // ../js/battle-ui.js
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var rand = (n) => Math.floor(Math.random() * n);
  var clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  var TYPE = {
    atk: { ch: "攻", name: "攻擊" },
    def: { ch: "防", name: "防禦" },
    skl: { ch: "技", name: "技能" }
  };
  var SKILLS = {
    draw: { name: "增援", icon: "🃏", desc: (s) => `下回合手牌上限 +${s >= 4 ? 2 : 1}` },
    jam: { name: "干擾", icon: "🌀", desc: (s) => `對手下回合手牌上限 −${s >= 4 ? 2 : 1}` },
    heal: { name: "治癒", icon: "💚", desc: (s) => `下回合回復血量（${s}★，星級越高回越多）` },
    power: { name: "強化", icon: "🔥", desc: (s) => `下回合攻擊提升（${s}★，星級越高越強）` }
  };
  function excerpt(t, n = 26) {
    t = String(t || "").replace(/\s+/g, " ").trim();
    return t.length > n ? t.slice(0, n) + "…" : t;
  }
  function figHTML(h, cls = "", zoom = true) {
    return h ? `<img class="fig ${cls}" src="${esc(imgUrl(h))}" alt="圖" loading="lazy" decoding="async"${zoom ? ` data-zoom="${esc(h)}"` : ""}>` : "";
  }
  function optBodyHTML(text, h, zoom = false) {
    return `${h ? figHTML(h, "opt-fig", zoom) : ""}${text ? `<span class="ot">${esc(text)}</span>` : ""}`;
  }
  var hasFig = (q) => !!(q && (q.img || (q.optImg || []).some(Boolean)));
  if (typeof document !== "undefined") {
    document.addEventListener("click", (e) => {
      const z = e.target.closest?.("[data-zoom]");
      if (!z) return;
      e.preventDefault();
      e.stopPropagation();
      const box = document.createElement("div");
      box.className = "fig-zoom";
      box.innerHTML = `<img src="${esc(imgUrl(z.dataset.zoom))}" alt="放大的圖"><span>點一下關閉</span>`;
      box.onclick = (ev) => {
        ev.stopPropagation();
        box.remove();
      };
      document.body.appendChild(box);
    }, true);
  }
  function cardHTML(c, { idx = "", disabled = false, big = false, played = "", fresh = false } = {}) {
    const stars = "★".repeat(c.star) + "<i>" + "★".repeat(5 - c.star) + "</i>";
    const foot2 = c.type === "atk" ? `⚔ 攻擊 ${c.star}★` : c.type === "def" ? `🛡 防禦 ${c.star}★` : `${SKILLS[c.skill].icon} ${SKILLS[c.skill].name}`;
    const pl = played ? ` played ${played === "ok" ? "ok" : "ng"}${fresh ? " fresh" : ""}` : "";
    const tip = played ? played === "ok" ? "答對了：回合結束時發動" : "答錯了：這張牌不會發動" : c.type === "skl" ? SKILLS[c.skill].desc(c.star) : TYPE[c.type].name + "卡";
    return `<button class="card t-${c.type} s${c.star}${disabled ? " disabled" : ""}${big ? " big" : ""}${pl}" data-idx="${idx}" type="button" title="${esc(tip)}"${played ? ' tabindex="-1"' : ""}>
    ${played ? `<span class="c-mark">${played === "ok" ? "✔" : "✘"}</span>` : ""}
    <span class="c-type">${TYPE[c.type].ch}</span>
    <span class="c-star">${stars}</span>
    <span class="c-glyph">${c.type === "atk" ? "⚔" : c.type === "def" ? "🛡" : SKILLS[c.skill].icon}</span>
    <span class="c-text">${hasFig(c.q) ? "🖼 " : ""}${esc(excerpt(c.q.text, big ? 60 : 26))}</span>
    <span class="c-foot">${foot2}</span>
  </button>`;
  }
  function hueOf(s) {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }
  function avatarHTML(name, cls = "", photo = "") {
    const n = String(name || "?");
    const ch = n.includes("○") ? [...n].pop() : [...n][0] || "?";
    const img = /^https:\/\//.test(photo || "") ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : "";
    return `<div class="avatar ${cls}" style="--h:${hueOf(n)}"><span>${esc(ch)}</span>${img}</div>`;
  }
  function levelHTML(kind, lv) {
    const t = { atk: ["⚔", "攻擊"], def: ["🛡", "防禦"], hp: ["❤", "血量"] }[kind];
    return `<span class="lv ${kind}">${t[0]} ${t[1]} <b>Lv.${lv || 1}</b></span>`;
  }
  function panelHTML(p, { active, top, handCount, tag = "", status = "" }) {
    const pct3 = clamp(Number(p.hpPct) || 0, 0, 100);
    const chips = [];
    if (p.defStar) chips.push(`<span class="eff def">🛡 防禦 ${p.defStar}★ 生效中</span>`);
    if (p.cur?.atkBuff) chips.push('<span class="eff pow">🔥 攻擊強化中</span>');
    if (p.next?.handDelta > 0) chips.push(`<span class="eff skl">🃏 下回合手牌 +${p.next.handDelta}</span>`);
    if (p.next?.handDelta < 0) chips.push(`<span class="eff bad">🌀 下回合手牌 ${p.next.handDelta}</span>`);
    if (p.next?.heal) chips.push('<span class="eff heal">💚 下回合回復血量</span>');
    if (p.next?.atkBuff) chips.push('<span class="eff pow">🔥 下回合攻擊提升</span>');
    return `
    <div class="p-row ${active ? "active" : ""}">
      ${avatarHTML(p.name, p.defStar ? "shielded" : "", p.photo)}
      <div class="p-info">
        <div class="p-name"><span class="nm">${esc(p.name)}</span> <small>${tag}</small>${status}</div>
        <div class="hpbar ${pct3 < 25 ? "low" : ""}" title="血量"><div class="hp-fill" style="width:${pct3}%"></div></div>
        <div class="p-stats">${levelHTML("hp", p.hpLv)}${levelHTML("atk", p.atkLv)}${levelHTML("def", p.defLv)}<span class="st">🂠 手牌 ${handCount}</span></div>
        <div class="effs">${chips.join("")}</div>
      </div>
      ${top ? `<div class="backs">${Array.from({ length: handCount }, () => "<i></i>").join("")}</div>` : ""}
    </div>`;
  }
  function fitHand(root) {
    const wrap = root.querySelector(".hand-wrap"), hand = root.querySelector(".hand");
    if (!wrap || !hand) return;
    const n = hand.children.length || 1;
    const W = wrap.clientWidth - 8, H = wrap.clientHeight - 14;
    if (W <= 0 || H <= 0) return;
    const gap = 8, ratio = 168 / 118;
    let best = 0, bestCols = n;
    for (let cols = n; cols >= Math.ceil(n / 3); cols--) {
      const rows = Math.ceil(n / cols);
      const w2 = Math.min((W - gap * (cols - 1)) / cols, (H - gap * (rows - 1)) / rows / ratio);
      if (w2 > best + 0.5) {
        best = w2;
        bestCols = cols;
      }
    }
    const w = clamp(best, 56, 132);
    hand.style.setProperty("--cw", w.toFixed(1) + "px");
    hand.style.maxWidth = bestCols * (w + gap) + "px";
  }
  function battleShellHTML({ roomName, roomCode, modeLabel }) {
    return `
  <div class="battle">
    <div class="b-head">
      <div class="b-room">🏟 ${esc(roomName)} <span class="chip">#${esc(roomCode)}</span> <span class="chip ghost">${esc(modeLabel)}</span></div>
      <button class="btn ghost sm" data-act="quit">離開對戰</button>
    </div>
    <div class="pl top"></div>
    <div class="arena">
      <div class="turn-info"><div class="turn-no"></div><div class="turn-who"></div></div>
      <div class="timer"><svg viewBox="0 0 100 100"><circle class="tr-bg" cx="50" cy="50" r="44"/><circle class="tr-fg" cx="50" cy="50" r="44"/></svg><b></b></div>
      <div class="stage"></div>
      <ul class="blog"></ul>
    </div>
    <div class="pl bottom"></div>
    <div class="hand-wrap"><div class="hand"></div></div>
    <div class="b-ctrl">
      <div class="hint"></div>
      <button class="btn primary end-turn" data-act="end">回合結束 ▶</button>
    </div>
    <div class="fx"></div>
    <div class="qlayer"></div>
  </div>`;
  }
  function setTimerUI(root, remain, total) {
    const el = root.querySelector(".timer");
    if (!el) return;
    const frac = clamp(remain / total, 0, 1);
    el.querySelector(".tr-fg").style.strokeDashoffset = String(276.5 * (1 - frac));
    el.querySelector("b").textContent = Math.ceil(Math.max(0, remain));
    el.classList.toggle("warn", remain <= 20 && remain > 10);
    el.classList.toggle("danger", remain <= 10);
    const qt = root.querySelector(".q-timer");
    if (qt) qt.textContent = `⏱ ${Math.ceil(Math.max(0, remain))} 秒`;
  }
  function reviewItemHTML(h, n, chooser = "你選") {
    const q = h.q, ok = !h.timeout && h.chosen === q.answer;
    const status = h.timeout ? '<span class="rv-st to">⏰ 未作答</span>' : ok ? '<span class="rv-st ok">✔ 答對</span>' : '<span class="rv-st ng">✘ 答錯</span>';
    const kind = h.type === "skl" ? `${SKILLS[h.skill].icon} ${SKILLS[h.skill].name}` : TYPE[h.type].name;
    return `<li class="rv-item ${h.timeout ? "rv-to" : ok ? "rv-ok" : "rv-ng"}">
    <div class="rv-head"><span class="rv-n">${n}</span><span class="rv-kind t-${h.type}">${TYPE[h.type].ch}</span><span class="rv-meta">${kind}・${"★".repeat(h.star)}・第 ${h.turnNo} 回合</span>${status}</div>
    <div class="rv-q">${esc(q.text)}</div>
    ${q.img ? `<div class="rv-fig">${figHTML(q.img)}</div>` : ""}
    <ul class="rv-opts">${q.options.map((o, k) => `<li class="${k === q.answer ? "right" : ""}${k === h.chosen && k !== q.answer ? " wrong" : ""}"><b>${"ABCD"[k]}</b><span class="ob">${optBodyHTML(o, (q.optImg || [])[k], true)}</span>${k === q.answer ? "<em>正確答案</em>" : ""}${k === h.chosen ? `<em class="mine">${chooser}</em>` : ""}</li>`).join("")}</ul>
    ${q.explain ? `<div class="rv-ex">💡 ${esc(q.explain)}</div>` : ""}
  </li>`;
  }
  function showReveal(layer, { turnNo, name, items, secs, chooser, groups, isAlive = () => true }) {
    groups = groups || [{ name, items, chooser }];
    const nOk = (list) => list.filter((h) => !h.timeout && h.chosen === h.q.answer).length;
    return new Promise((res) => {
      layer.innerHTML = `
      <div class="reveal">
        <div class="rvl-top">
          <div><div class="rvl-title">📖 第 ${turnNo} 回合・答案公布</div><div class="rvl-sub">${groups.map((g) => `${esc(g.name)} 答對 <b>${nOk(g.items)}</b> / ${g.items.length} 題`).join("　")}</div></div>
          <div class="rvl-count"><b>${Math.ceil(secs)}</b><span>秒</span></div>
        </div>
        <div class="rvl-bar"><i style="animation-duration:${secs}s"></i></div>
        <div class="rvl-groups${groups.length > 1 ? " two" : ""}">${groups.map((g) => `
          <section class="rvl-group">${groups.length > 1 ? `<h4>${esc(g.name)}</h4>` : ""}
            ${g.items.length ? `<ol class="rv-list">${g.items.map((h, k) => reviewItemHTML(h, k + 1, g.chooser)).join("")}</ol>` : '<p class="empty">這回合沒有作答</p>'}
          </section>`).join("")}</div>
      </div>`;
      layer.classList.add("open");
      const t0 = Date.now(), cnt = layer.querySelector(".rvl-count b");
      const iv = setInterval(() => {
        if (!isAlive()) {
          clearInterval(iv);
          return res();
        }
        const left = Math.ceil(secs - (Date.now() - t0) / 1e3);
        if (cnt) cnt.textContent = Math.max(0, left);
        if (left <= 0) {
          clearInterval(iv);
          layer.classList.remove("open");
          layer.innerHTML = "";
          res();
        }
      }, 200);
    });
  }
  function showResult(layer, o) {
    const resultHTML = `
    <div class="result ${o.win ? "win" : "lose"}">
      <div class="r-title">${o.title}</div>
      <div class="r-sub">${esc(o.sub)}</div>
      <div class="r-stats">${o.stats.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join("")}</div>
      ${o.gain ? `<div class="r-gain"><span>⭐ 經驗值 <b>+${o.gain.exp}</b></span><span>💠 精元值 <b>+${o.gain.ess}</b></span></div>` : ""}
      <button class="btn review-btn" data-r="review">📖 查看本場題目與答案</button>
      <div class="r-btns">${o.onAgain ? `<button class="btn primary" data-r="again">${o.againLabel || "再戰一場"}</button>` : ""}<button class="btn ghost" data-r="back">返回教室</button></div>
    </div>`;
    const bindResult = () => {
      layer.innerHTML = resultHTML;
      layer.classList.add("open");
      const again = layer.querySelector('[data-r="again"]');
      if (again) again.onclick = () => o.onAgain();
      layer.querySelector('[data-r="back"]').onclick = () => o.onBack();
      layer.querySelector('[data-r="review"]').onclick = () => showReview(o.startPi, "all");
    };
    const showReview = (pi, filter) => {
      const mine = o.history.filter((h) => h.pi === pi);
      const isOk = (h) => !h.timeout && h.chosen === h.q.answer;
      const list = mine.filter((h) => filter === "all" || (filter === "ok" ? isOk(h) : !isOk(h)));
      const nOk = mine.filter(isOk).length;
      layer.innerHTML = `
      <div class="review">
        <div class="rvw-top">
          <div class="rvl-title">📖 本場題目回顧</div>
          <button class="btn ghost sm" data-r="close">← 返回結算</button>
        </div>
        ${o.showPlayerTabs ? `<div class="rvw-tabs pl-tabs">${o.players.map((p, i) => `<button class="tab ${i === pi ? "on" : ""}" data-pi="${i}">${esc(p.name)}</button>`).join("")}</div>` : ""}
        <div class="rvw-sum">${esc(o.players[pi].name)} 共作答 <b>${mine.length}</b> 題，答對 <b class="ok">${nOk}</b> 題，答錯 <b class="ng">${mine.length - nOk}</b> 題${mine.length ? `，正確率 <b>${Math.round(nOk / mine.length * 100)}%</b>` : ""}</div>
        <div class="rvw-tabs">${[["all", "全部"], ["ok", "答對"], ["ng", "答錯"]].map(([k, t]) => `<button class="tab ${k === filter ? "on" : ""}" data-f="${k}">${t}</button>`).join("")}</div>
        ${list.length ? `<ol class="rv-list">${list.map((h) => reviewItemHTML(h, mine.indexOf(h) + 1, o.chooserFor(pi))).join("")}</ol>` : '<p class="empty">這裡沒有題目。</p>'}
      </div>`;
      layer.querySelector('[data-r="close"]').onclick = bindResult;
      layer.querySelectorAll("[data-f]").forEach((b) => b.onclick = () => showReview(pi, b.dataset.f));
      layer.querySelectorAll("[data-pi]").forEach((b) => b.onclick = () => showReview(Number(b.dataset.pi), filter));
    };
    bindResult();
  }
  function makeFx(root) {
    const B = root.querySelector(".battle");
    const fx = () => root.querySelector(".fx");
    function centerOf(i) {
      const el = root.querySelector(`.pl[data-p="${i}"] .avatar`);
      const br = B.getBoundingClientRect();
      if (!el) return { x: br.width / 2, y: br.height / 2 };
      const r = el.getBoundingClientRect();
      return { x: r.left - br.left + r.width / 2, y: r.top - br.top + r.height / 2 };
    }
    function addFx(cls, x, y, html = "") {
      const el = document.createElement("div");
      el.className = "fxel " + cls;
      el.style.left = x + "px";
      el.style.top = y + "px";
      el.innerHTML = html;
      fx().appendChild(el);
      return el;
    }
    function floatNum(i, text, cls) {
      const c = centerOf(i);
      const el = addFx("float-num " + cls, Math.max(c.x + 40, 90), c.y - 20, text);
      setTimeout(() => el.remove(), 1600);
    }
    function hitPanel(i, cls = "hit") {
      const el = root.querySelector(`.pl[data-p="${i}"]`);
      if (!el) return;
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 700);
    }
    function banner(t, s) {
      const el = document.createElement("div");
      el.className = "turn-banner";
      el.innerHTML = `<b>${esc(t)}</b><span>${esc(s)}</span>`;
      fx().appendChild(el);
      setTimeout(() => el.remove(), 1700);
    }
    function toastIn(t) {
      const el = document.createElement("div");
      el.className = "b-toast";
      el.textContent = t;
      fx().appendChild(el);
      setTimeout(() => el.remove(), 1600);
    }
    async function attack(from, to, star, hit, shielded) {
      const a = centerOf(from), b = centerOf(to);
      const size = 26 + star * 8;
      const n = Math.min(star, 3);
      for (let k = 0; k < n; k++) {
        const orb = addFx("proj", a.x, a.y);
        orb.style.setProperty("--s", size + "px");
        orb.animate([
          { transform: "translate(-50%,-50%) scale(.4)", opacity: 0 },
          { transform: "translate(-50%,-50%) scale(1)", opacity: 1, offset: 0.15 },
          { transform: `translate(calc(-50% + ${b.x - a.x}px), calc(-50% + ${b.y - a.y}px)) scale(1.1)`, opacity: 1 }
        ], { duration: 480, easing: "cubic-bezier(.5,0,.9,.6)", fill: "forwards" });
        setTimeout(() => orb.remove(), 520);
        await sleep(130);
      }
      await sleep(360);
      const burst = addFx("burst", b.x, b.y);
      burst.style.setProperty("--s", 80 + star * 22 + "px");
      setTimeout(() => burst.remove(), 700);
      for (let k = 0; k < star; k++) {
        const sl = addFx("slash", b.x, b.y);
        sl.style.setProperty("--r", -35 + k * 28 + rand(10) + "deg");
        sl.style.animationDelay = k * 70 + "ms";
        setTimeout(() => sl.remove(), 700 + k * 70);
      }
      if (shielded) {
        const sh = addFx("shield-break", b.x, b.y);
        setTimeout(() => sh.remove(), 800);
        if (hit !== "blocked") setTimeout(() => floatNum(to, "🛡 減傷", "blk"), 150);
      }
      hitPanel(to, "hit");
      B.classList.remove("flash");
      void B.offsetWidth;
      B.classList.add("flash");
      if (star >= 4) {
        B.classList.remove("quake");
        void B.offsetWidth;
        B.classList.add("quake");
      }
      floatNum(to, hit === "blocked" ? "擋下了！" : hit === "crit" ? "重擊！" : "命中！", hit === "blocked" ? "blk big" : hit === "crit" ? "dmg crit" : "dmg");
      await sleep(650);
    }
    async function shield(i, star) {
      const c = centerOf(i);
      const el = addFx("shield-fx", c.x, c.y, `<svg viewBox="0 0 200 200"><polygon points="100,8 180,54 180,146 100,192 20,146 20,54"/><polygon class="in" points="100,34 157,67 157,133 100,166 43,133 43,67"/></svg><b>防禦 ×${star}</b>`);
      el.style.setProperty("--s", 120 + star * 14 + "px");
      hitPanel(i, "guard");
      await sleep(1100);
      el.remove();
    }
    async function skill(i, kind, star) {
      const c = centerOf(i);
      const el = addFx("magic " + kind, c.x, c.y, `
      <svg viewBox="0 0 200 200">
        <circle cx="100" cy="100" r="92" class="r1"/><circle cx="100" cy="100" r="74" class="r2"/>
        <polygon points="100,18 171,141 29,141" class="tri"/><polygon points="100,182 29,59 171,59" class="tri"/>
        <text x="100" y="12" class="rune">✦ 學 ✦ 霸 ✦</text>
      </svg><b>${SKILLS[kind].icon}</b><em>${SKILLS[kind].name}</em>`);
      el.style.setProperty("--s", 130 + star * 12 + "px");
      for (let k = 0; k < 12; k++) {
        const sp = addFx("spark " + kind, c.x + rand(120) - 60, c.y + rand(40));
        sp.style.animationDelay = rand(500) + "ms";
        setTimeout(() => sp.remove(), 1700);
      }
      if (kind === "jam") hitPanel(i, "dizzy");
      await sleep(1300);
      el.remove();
    }
    function heal(i) {
      const c = centerOf(i);
      for (let k = 0; k < 14; k++) {
        const sp = addFx("spark heal", c.x + rand(100) - 50, c.y + rand(30));
        sp.style.animationDelay = rand(400) + "ms";
        setTimeout(() => sp.remove(), 1600);
      }
      floatNum(i, "回復！", "heal");
    }
    async function miss(c) {
      const st = root.querySelector(".stage");
      st.innerHTML = `<div class="miss-card">${cardHTML(c, { big: true })}<div class="miss-x">MISS</div></div>`;
      await sleep(1e3);
      st.innerHTML = "";
    }
    function confetti() {
      const colors = ["#ffb703", "#ef476f", "#118ab2", "#8e6cf0", "#06d6a0"];
      for (let k = 0; k < 70; k++) {
        const el = addFx("confetti", rand(B.clientWidth), -20);
        el.style.background = colors[k % colors.length];
        el.style.setProperty("--dx", rand(200) - 100 + "px");
        el.style.animationDuration = 1.8 + Math.random() * 1.6 + "s";
        el.style.animationDelay = rand(600) + "ms";
        setTimeout(() => el.remove(), 4200);
      }
    }
    return { B, attack, shield, skill, heal, miss, confetti, banner, toastIn, hitPanel, floatNum };
  }

  // ../js/battle.js
  function questionHTML(c, p) {
    const eff = c.type === "atk" ? `答對：發動 ${c.star}★ 攻擊${p?.cur?.atkBuff ? "（強化中）" : ""}，星級越高威力越大` : c.type === "def" ? `答對：架起 ${c.star}★ 防禦，減少對手下一次攻擊的傷害` : `答對：${SKILLS[c.skill].desc(c.star)}`;
    const oi = c.q.optImg || [];
    return `
    <div class="qmodal t-${c.type}">
      <div class="q-card">${cardHTML(c, { big: true })}
        <div class="q-effect">${eff}</div>
      </div>
      <div class="q-body">
        <div class="q-meta"><span class="chip">${esc(c.q.subject || "題目")}</span><span class="chip star">${"★".repeat(c.star)}</span><span class="q-timer"></span></div>
        <div class="q-text">${esc(c.q.text)}</div>
        ${c.q.img ? `<div class="q-fig">${figHTML(c.q.img)}<small>點圖可以放大</small></div>` : ""}
        <div class="q-opts${oi.some(Boolean) ? " pics" : ""}">${c.q.options.map((o, k) => `<button class="opt" data-k="${k}"><b>${"ABCD"[k]}</b><span class="ob">${optBodyHTML(o, oi[k])}</span>${oi[k] ? `<i class="zoom" data-zoom="${esc(oi[k])}" title="放大">🔍</i>` : ""}</button>`).join("")}</div>
        <div class="q-explain"></div>
        <button class="btn ghost sm q-cancel">先不出這張</button>
      </div>
    </div>`;
  }
  function markAnswer(layer, k, answer, explain, timeout) {
    layer.querySelector(".q-cancel")?.remove();
    const ok = k === answer;
    layer.querySelectorAll(".opt").forEach((b, j) => {
      b.disabled = true;
      if (j === answer) b.classList.add("right");
      else if (j === k) b.classList.add("wrong");
    });
    const ex = layer.querySelector(".q-explain");
    if (ex) ex.innerHTML = timeout ? "⏰ 時間到，未作答" : ok ? `<b class="ok">✔ 答對了！</b> ${esc(explain || "")}` : `<b class="ng">✘ 答錯了</b> 正確答案是 ${"ABCD"[answer]}。${esc(explain || "")}`;
  }

  // ../js/online.js
  function startOnlineBattle(root, { battleId, user, onExit }) {
    let view = null, room = null, review = null, online = [true, true], mode = "online";
    let offset = 0;
    let destroyed = false, animating = false, resultShown = false, lastTick = 0, lastTurnNo = 0;
    let qOpen = null;
    let justPlayed = null;
    const queue = [];
    let timer = null;
    root.innerHTML = '<div class="online-wait panel"><div class="spinner"></div><p>連線到對戰房間…</p></div>';
    let $ = (s) => root.querySelector(s), FX = null;
    const onResize = () => {
      if (FX && !destroyed) fitHand(root);
    };
    window.addEventListener("resize", onResize);
    const conn = connect("/ws/battle/" + battleId, {
      reconnect: true,
      onMessage: (m) => {
        queue.push(m);
        pump();
      },
      onStatus: (s, info) => {
        const bar = root.querySelector(".net-status");
        if (s === "open") {
          bar?.remove();
          conn?.send({ t: "sync" });
        } else if (s === "retrying") setStatus(`⚠ 連線中斷，重新連線中…（第 ${info} 次）`);
        else if (s === "failed" || s === "closed") setStatus(typeof info === "string" ? info : "⚠ 無法連線到對戰房間，請重新整理頁面");
      }
    });
    function setStatus(t) {
      let bar = root.querySelector(".net-status");
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "net-status";
        (root.querySelector(".battle") || root).prepend(bar);
      }
      bar.textContent = t;
    }
    function build() {
      root.innerHTML = battleShellHTML({ roomName: room?.name || "連線對戰", roomCode: room?.code || "", modeLabel: mode === "ai" ? "🤖 對戰電腦" : "🌐 連線對戰" });
      FX = makeFx(root);
      FX.B.addEventListener("click", (e) => {
        const act = e.target.closest("[data-act]")?.dataset.act;
        if (act === "end") return endTurn();
        if (act === "quit") return quit();
        const el = e.target.closest(".hand .card");
        if (el) onCard(el.dataset.idx, el);
      });
      clearInterval(timer);
      timer = setInterval(tickTimer, 250);
    }
    const now = () => Date.now() + offset;
    const me2 = () => view.me, opp = () => 1 - view.me;
    const revealing = () => view && now() < view.revealUntil;
    const myTurn = () => view && !view.over && !revealing() && !view.P[me2()].done && now() < view.deadline + 1500;
    async function pump() {
      if (animating || destroyed) return;
      animating = true;
      while (queue.length && !destroyed) {
        const m = queue.shift();
        try {
          await handle(m);
        } catch (e) {
          console.error(e);
        }
      }
      animating = false;
    }
    async function handle(m) {
      if (m.view) offset = m.view.serverNow - Date.now();
      if (m.t === "state") {
        if (!FX) {
          room = m.room || room;
          mode = m.mode || mode;
          view = m.view;
          build();
        }
        view = m.view;
        if (m.online) online = m.online;
        if (m.review) review = m.review;
        if (view.turnNo !== lastTurnNo) {
          lastTurnNo = view.turnNo;
        }
        render();
        if (view.over) return finish();
        return;
      }
      if (!FX) return;
      if (m.t === "presence") {
        online = m.online;
        return render();
      }
      if (m.t === "opened") return showQuestion(m.card);
      if (m.t === "error") {
        if (qOpen && !qOpen.sent) closeQuestion();
        if (qOpen && qOpen.sent) {
          qOpen = null;
          closeQuestion();
        }
        FX.toastIn(m.msg || "操作失敗");
        return render();
      }
      if (m.t === "update") {
        if (m.review) review = m.review;
        for (const ev of m.events) await playEvent(ev, m.view);
        view = m.view;
        render();
        if (view.over) return finish();
      }
    }
    async function playEvent(ev, nextView) {
      if (ev.e === "card") {
        if (qOpen) {
          markAnswer($(".qlayer"), ev.chosen, ev.answer, ev.explain, false);
          await sleep(ev.ok ? 1e3 : 1800);
          closeQuestion();
        }
        justPlayed = ev.card.id;
      } else if (ev.e === "oppPlayed") {
      } else if (ev.e === "done") {
        if (ev.pi === opp() && !view.P[me2()].done) {
          const left = Math.max(0, Math.round((ev.deadline - now()) / 1e3));
          FX.banner(`${view.P[opp()].name} 已結束回合`, `你還剩 ${left} 秒作答`);
        }
      } else if (ev.e === "roundEnd") {
        closeQuestion();
        $(".stage").innerHTML = "";
        view = { ...view, revealUntil: Number.MAX_SAFE_INTEGER };
        render();
        await playClash(ev, nextView);
        const left = (nextView.revealUntil - now()) / 1e3;
        if (ev.reveal.length && left > 0.3) {
          const m = me2(), o = opp();
          await showReveal($(".qlayer"), {
            turnNo: ev.turnNo,
            secs: left,
            isAlive: () => !destroyed,
            groups: [
              { name: "你", items: ev.reveal.filter((h) => h.pi === m), chooser: "你選" },
              { name: view.P[o].name, items: ev.reveal.filter((h) => h.pi === o), chooser: "對手選" }
            ]
          });
        }
      } else if (ev.e === "roundStart") {
        FX.banner(`第 ${ev.turnNo} 回合`, "雙方同時作答！");
      } else if (ev.e === "heal" && ev.healed) FX.heal(ev.pi);
      else if (ev.e === "quit") FX.toastIn(ev.pi === me2() ? "你離開了對戰" : "對手離開了對戰");
      else if (ev.e === "abandon") FX.toastIn("對手離線太久，對戰結束");
    }
    async function playClash(ev, nextView) {
      const cl = ev.clash || [];
      FX.banner(`第 ${ev.turnNo} 回合結算`, ev.reason === "timeout" ? "時間到！" : "雙方都結束了");
      await sleep(900);
      const defs = cl.filter((r) => r.def);
      if (defs.length) await Promise.all(defs.map((r) => FX.shield(r.pi, r.def)));
      const atks = cl.filter((r) => r.atk);
      if (atks.length) {
        await Promise.all(atks.map((r, k) => sleep(k * 250).then(() => FX.attack(r.pi, 1 - r.pi, r.atk.star, r.atk.hit, r.atk.shielded))));
      } else {
        FX.toastIn("雙方都沒有發動攻擊");
        await sleep(900);
      }
      [0, 1].forEach((i) => {
        view.P[i].hpPct = nextView.P[i].hpPct;
      });
      render();
      const sk = cl.flatMap((r) => r.skills.map((s) => ({ ...s, pi: r.pi })));
      for (const s of sk) await FX.skill(s.skill === "jam" ? 1 - s.pi : s.pi, s.skill, s.star);
    }
    function render() {
      if (!FX || destroyed || !view) return;
      const m = me2(), o = opp();
      const top = $(".pl.top"), bot = $(".pl.bottom");
      top.dataset.p = o;
      bot.dataset.p = m;
      const off = '<span class="eff bad">📴 離線中</span>';
      const playing = !view.over && !revealing();
      const prog = (p) => playing ? p.done ? '<span class="eff done">✅ 已結束回合</span>' : `<span class="eff skl">✍ 作答中・已出 ${p.playedCount || 0} 張</span>` : "";
      top.innerHTML = panelHTML(view.P[o], { active: playing && !view.P[o].done, top: true, handCount: view.P[o].handCount, status: (online[o] ? "" : off) + prog(view.P[o]) });
      bot.innerHTML = panelHTML(view.P[m], { active: playing && !view.P[m].done, top: false, handCount: view.P[m].hand.length, status: prog(view.P[m]) });
      const mine = myTurn(), P = view.P[m];
      const played = (P.played || []).map((c) => cardHTML(c, { idx: "", played: c.ok ? "ok" : "ng", fresh: c.id === justPlayed })).join("");
      justPlayed = null;
      $(".hand").innerHTML = played + P.hand.map((c) => cardHTML(c, { idx: c.id, disabled: !mine || c.type === "atk" && P.attackUsed })).join("");
      $(".hand").classList.toggle("waiting", !mine);
      fitHand(root);
      const btn = $(".end-turn");
      btn.disabled = !mine || !!qOpen;
      btn.textContent = playing && P.done ? "已結束，等待對手…" : "回合結束 ▶";
      $(".turn-no").textContent = `第 ${view.turnNo} 回合`;
      $(".turn-who").textContent = view.over ? "對戰結束" : !playing ? "結算中" : view.P[o].done && !P.done ? "對手已結束！" : "雙方同時作答";
      const lastCall = view.P[o].done && !P.done;
      $(".hint").innerHTML = view.over ? "" : !playing ? "📖 結算、公布本回合答案中…" : P.done ? `你已結束這回合，等待 ${esc(view.P[o].name)} 作答…（對手最多再 ${view.lastCallSeconds || 60} 秒）` : lastCall ? `⏰ <b>${esc(view.P[o].name)} 已結束回合</b>，時間到還沒按「回合結束」，這回合沒答的牌就作廢` : P.attackUsed ? "已出攻擊牌，可繼續出防禦／技能牌，或按「回合結束」" : "雙方同時作答：每回合可出 <b>1 張攻擊牌</b>，防禦／技能牌不限，回合結束時一起結算";
      $(".blog").innerHTML = view.log.slice(-7).reverse().map((l) => `<li class="${l.cls || ""}">${esc(l.text)}</li>`).join("");
      root.querySelector(".timer")?.classList.toggle("last-call", lastCall);
    }
    function tickTimer() {
      if (!view || destroyed || !FX) return;
      const tot = view.turnSeconds;
      const start = Math.max(view.revealUntil, view.deadline - tot * 1e3);
      const remain = view.over ? 0 : Math.min(tot, (view.deadline - Math.max(now(), start)) / 1e3);
      setTimerUI(root, remain, tot);
      if (!view.over && now() >= view.deadline + 300 && Date.now() - lastTick > 2500) {
        lastTick = Date.now();
        conn.send({ t: "tick" });
      }
      if (!animating && myTurn() === $(".hand").classList.contains("waiting")) render();
    }
    function onCard(id, el) {
      if (!myTurn() || qOpen || animating) return;
      const c = view.P[me2()].hand.find((x) => x.id === id);
      if (!c) return;
      if (c.type === "atk" && view.P[me2()].attackUsed) {
        el.classList.remove("nope");
        void el.offsetWidth;
        el.classList.add("nope");
        return FX.toastIn("每回合只能使用一張攻擊牌");
      }
      qOpen = { card: id, sent: false };
      conn.send({ t: "open", card: id });
    }
    function showQuestion(id) {
      const c = view.P[me2()].hand.find((x) => x.id === id);
      if (!c) return;
      const layer = $(".qlayer");
      layer.innerHTML = questionHTML(c, view.P[me2()]);
      layer.classList.add("open");
      layer.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => {
        if (!qOpen || qOpen.sent) return;
        qOpen.sent = true;
        layer.querySelectorAll(".opt").forEach((x) => {
          x.disabled = true;
        });
        b.classList.add("picked");
        layer.querySelector(".q-cancel")?.remove();
        conn.send({ t: "answer", card: id, k: Number(b.dataset.k) });
      }));
      layer.querySelector(".q-cancel").addEventListener("click", () => {
        conn.send({ t: "cancel" });
        closeQuestion();
        render();
      });
      render();
    }
    function closeQuestion() {
      qOpen = null;
      const layer = $(".qlayer");
      if (!layer || resultShown) return;
      layer.classList.remove("open");
      layer.innerHTML = "";
    }
    function endTurn() {
      if (myTurn() && !qOpen) conn.send({ t: "end" });
    }
    async function quit() {
      if (view && !view.over) {
        if (!await ask("確定要離開對戰嗎？離開會判定為輸。", { ok: "離開", cancel: "繼續對戰", danger: true })) return;
        conn.send({ t: "quit" });
      }
      destroy();
      onExit?.();
    }
    function finish() {
      if (resultShown || !review) return;
      resultShown = true;
      clearInterval(timer);
      const m = me2(), P = view.P;
      const win = view.winner === m;
      const reason = view.endReason === "quit" ? win ? "對手離開了對戰" : "你離開了對戰" : view.endReason === "abandon" ? win ? "對手離線太久" : "你離線太久" : "";
      setTimeout(() => {
        if (destroyed) return;
        showResult($(".qlayer"), {
          win,
          title: view.winner < 0 ? "DRAW" : win ? "VICTORY" : "DEFEAT",
          sub: (view.winner < 0 ? view.endReason === "draw" ? "雙方同時倒下，平手！" : "對戰中止" : win ? "你贏了！" : "再接再厲！") + (reason ? `（${reason}）` : ""),
          stats: [[view.turnNo, "回合"], [P[m].answered, "作答"], [P[m].correct, "答對"], [P[m].answered ? Math.round(P[m].correct / P[m].answered * 100) + "%" : "—", "正確率"]],
          gain: view.gain,
          history: review,
          players: P,
          startPi: m,
          showPlayerTabs: false,
          chooserFor: () => "你選",
          onBack: () => {
            destroy();
            onExit?.();
          }
        });
        if (win) FX.confetti();
      }, 900);
    }
    function destroy() {
      destroyed = true;
      clearInterval(timer);
      conn.close();
      window.removeEventListener("resize", onResize);
    }
    void TYPE;
    void SKILLS;
    return { destroy };
  }

  // ../js/app.js
  var esc2 = esc;
  var pct2 = pct;
  var app = document.getElementById("app");
  var topbar = document.getElementById("topbar");
  var cleanup = null;
  var pendingBattle = null;
  var navSeq = 0;
  var ROLE = { super: "超級管理員", admin: "註冊組", teacher: "老師", student: "學生" };
  var session = {
    get() {
      try {
        return JSON.parse(sess.getItem("xueba_me"));
      } catch {
        return null;
      }
    },
    set(u) {
      u ? sess.setItem("xueba_me", JSON.stringify(u)) : sess.removeItem("xueba_me");
    }
  };
  function signedOut() {
    session.set(null);
    token.set("");
    sess.removeItem("xueba_online_battle");
  }
  function toast(msg, type = "") {
    const el = document.createElement("div");
    el.className = "toast " + type;
    el.textContent = msg;
    document.getElementById("toast-root").appendChild(el);
    setTimeout(() => el.classList.add("out"), 3200);
    setTimeout(() => el.remove(), 3700);
  }
  function modal(title, html, { wide = false } = {}) {
    const root = document.getElementById("modal-root");
    root.innerHTML = `<div class="modal-back"><div class="modal ${wide ? "wide" : ""}"><div class="m-head"><h3>${title}</h3><button class="x" aria-label="關閉">✕</button></div><div class="m-body">${html}</div></div></div>`;
    const close = () => {
      root.innerHTML = "";
    };
    root.querySelector(".x").onclick = close;
    root.querySelector(".modal-back").onclick = (e) => {
      if (e.target.classList.contains("modal-back")) close();
    };
    return { el: root.querySelector(".m-body"), close };
  }
  var readFile = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        res(new TextDecoder("utf-8", { fatal: true }).decode(r.result));
      } catch {
        try {
          res(new TextDecoder("big5").decode(r.result));
        } catch (e) {
          rej(e);
        }
      }
    };
    r.onerror = rej;
    r.readAsArrayBuffer(file);
  });
  var fmtTime = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  var loadingHTML = (t = "載入中…") => `<div class="panel loading-box"><div class="spinner"></div><p>${t}</p></div>`;
  var stamp = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  async function page(fn) {
    const my = ++navSeq;
    const alive = () => my === navSeq;
    try {
      await fn(alive);
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      if (e.status === 401) {
        signedOut();
        toast("登入已過期，請重新登入", "bad");
        return go("#/");
      }
      app.innerHTML = `<section class="page"><div class="panel warnbox"><b>⚠ ${esc2(e.message || "發生錯誤")}</b><p><button class="btn ghost sm" onclick="location.reload()">重新整理</button></p></div></section>`;
    }
  }
  async function busy(btn, fn) {
    if (btn?.disabled) return;
    const t = btn?.textContent;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "處理中…";
    }
    try {
      return await fn();
    } catch (e) {
      if (e.code === "popup-closed") return;
      if (e.status === 401) {
        signedOut();
        toast("登入已過期，請重新登入", "bad");
        return go("#/");
      }
      toast(e.message || "操作失敗", "bad");
    } finally {
      if (btn && btn.isConnected) {
        btn.disabled = false;
        btn.textContent = t;
      }
    }
  }
  function go(h) {
    if (location.hash === h) route();
    else location.hash = h;
  }
  window.addEventListener("hashchange", route);
  async function refreshMe() {
    const r = await me();
    session.set(r.me);
    return r.me;
  }
  function route() {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    document.getElementById("modal-root").innerHTML = "";
    const [, name = "", arg = ""] = location.hash.split("/");
    if (name === "setup") {
      renderTop(null);
      return viewSetup(arg === "reset");
    }
    let user = session.get();
    if (!user && token.get()) {
      renderTop(null);
      app.innerHTML = loadingHTML("登入中…");
      page(async (alive) => {
        try {
          await refreshMe();
        } catch (e) {
          if (e.status === 401) {
            signedOut();
          } else throw e;
        }
        if (alive()) route();
      });
      return;
    }
    renderTop(user, name);
    if (!user) return viewLogin();
    if (user.mustChange) return viewFirstPassword(user);
    document.body.dataset.view = name || "home";
    const staff = user.role === "teacher" || user.role === "admin";
    switch (name) {
      case "profile":
        return viewProfile();
      case "room":
        return user.role === "super" ? go("#/") : viewRoom(decodeURIComponent(arg));
      case "battle":
        return user.role === "student" ? viewBattle() : go("#/");
      case "growth":
        return user.role === "student" ? viewGrowth() : go("#/");
      case "teacher":
        return staff ? viewTeacher(arg || "rooms") : go("#/");
      case "admin":
        return user.role === "admin" ? viewAdmin(arg || "grades") : go("#/");
      case "analytics":
        return staff ? viewAnalyticsPage() : go("#/");
      case "super":
        return user.role === "super" ? viewSuper() : go("#/");
      case "usage":
        return user.role === "super" ? viewUsage() : go("#/");
      default:
        if (user.role === "student") return viewStudentHome();
        if (user.role === "teacher") return go("#/teacher/rooms");
        if (user.role === "admin") return go("#/admin/grades");
        return go("#/super");
    }
  }
  function renderTop(user, name) {
    document.body.dataset.view = user ? name || "home" : "login";
    if (!user || user.mustChange) {
      topbar.innerHTML = "";
      return;
    }
    const links = {
      student: [["#/home", "🏠 大廳"], ["#/growth", "💪 我的能力"]],
      teacher: [["#/teacher/rooms", "🏟 教室"], ["#/teacher/banks", "📚 題庫"], ["#/analytics", "📊 學習分析"]],
      admin: [["#/admin/grades", "📥 成績匯入"], ["#/admin/accounts", "👥 帳號管理"], ["#/admin/settings", "⚙ 數值設定"], ["#/teacher/rooms", "🏟 教室"], ["#/teacher/banks", "📚 題庫"], ["#/analytics", "📊 學習分析"], ["#/admin/data", "💾 資料備份"]],
      super: [["#/super", "🏫 學校管理"], ["#/usage", "📈 用量"]]
    }[user.role] || [];
    const here = { "#/admin": "#/admin/grades", "#/teacher": "#/teacher/rooms" }[location.hash.replace(/\/$/, "")] || location.hash;
    topbar.innerHTML = `
    <a class="logo" href="#/home"><span>學霸</span><small>XUEBA</small></a>
    <nav>${links.map(([h, t]) => `<a href="${h}" class="${here.startsWith(h) ? "on" : ""}">${t}</a>`).join("")}</nav>
    <div class="me">
      <a class="me-link ${location.hash.startsWith("#/profile") ? "on" : ""}" href="#/profile" title="個人設定">${avatarHTML(user.display, "xs", user.photo)}<b>${esc2(user.display)}</b></a>
      <span class="role r-${user.role}">${user.schoolName ? esc2(user.schoolName) + "・" : ""}${ROLE[user.role]}</span>
      <button class="btn ghost sm" id="logout">登出</button>
    </div>`;
    topbar.querySelector("#logout").onclick = async (e) => {
      await busy(e.target, () => logout());
      signedOut();
      go("#/");
    };
  }
  var HERO = '<div class="hero-logo"><h1>學霸</h1><p>XUEBA・用你的實力，打出你的成績</p></div>';
  var LOGIN_CARDS = `
  <div class="login-cards" aria-hidden="true">
    ${cardHTML({ type: "atk", star: 3, q: { text: "解方程式 2x + 6 = 20，x = ？" } })}
    ${cardHTML({ type: "def", star: 4, q: { text: "The book, ___ cover is red, is mine." } })}
    ${cardHTML({ type: "skl", star: 5, skill: "heal", q: { text: "「蒹葭蒼蒼，白露為霜」出自？" } })}
  </div>`;
  async function afterLogin(r, remember) {
    token.set(r.token, remember);
    session.set(r.me);
    go("#/home");
  }
  function viewLogin() {
    navSeq++;
    const lastSchool = local.getItem("xueba_school") || "";
    const qSchool = new URLSearchParams(location.search).get("school") || "";
    app.innerHTML = `
  <section class="login">${HERO}
    <div class="login-box panel">
      <form id="pwlogin" autocomplete="on">
        <div class="field"><label for="schoolq">學校</label>
          <div class="combo"><input id="schoolq" value="${esc2(qSchool || lastSchool)}" placeholder="輸入校名關鍵字，例如 高工" autocomplete="off" autocapitalize="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list">
          <div class="combo-list" role="listbox" hidden></div></div></div>
        <label>帳號<input name="username" required placeholder="學生請輸入學號" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
        <label>密碼<input name="password" type="password" required autocomplete="current-password"></label>
        <label class="check"><input type="checkbox" name="remember" ${local.getItem("xueba_remember") === "0" ? "" : "checked"}> 在這台裝置保持登入（公用電腦請不要勾）</label>
        <button class="btn primary big">登入</button>
      </form>
      ${GOOGLE ? `<div class="or"><span>或</span></div>
      <button class="btn google big" id="glogin"><span class="g">G</span> 用 Gmail 登入</button>
      <p class="note">Gmail 要先綁定帳號：第一次請用帳號密碼登入，到「個人設定」綁定；或請註冊組登記你的信箱。</p>` : ""}
      <p class="note center">忘記密碼請找學校註冊組重設。</p>
    </div>
    ${LOGIN_CARDS}
    <p class="setup-link" hidden><a href="#/setup">第一次架設：建立超級管理員 →</a></p>
  </section>`;
    api("GET", "setup").then((r) => {
      if (r.needed) {
        const p = app.querySelector(".setup-link");
        if (p) p.hidden = false;
      }
    }).catch(() => {
    });
    const f = app.querySelector("#pwlogin");
    const pickSchool = schoolCombo(f.querySelector(".combo"), qSchool || lastSchool);
    f.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const school = pickSchool();
      if (school === null) return toast("請從清單選擇你的學校（可以輸入校名的關鍵字）", "bad");
      const remember = !!fd.get("remember");
      busy(f.querySelector("button"), async () => {
        const r = await api("POST", "auth/login", { school, username: String(fd.get("username")).trim(), password: String(fd.get("password")), remember });
        local.setItem("xueba_school", school);
        local.setItem("xueba_remember", remember ? "1" : "0");
        await afterLogin(r, remember);
      });
    };
    const g = app.querySelector("#glogin");
    if (g) g.onclick = () => busy(g, async () => {
      const remember = !!f.querySelector('[name="remember"]').checked;
      const idToken = await googleIdToken();
      const r = await api("POST", "auth/google", { idToken, remember });
      await afterLogin(r, remember);
    });
  }
  function schoolCombo(box, initCode) {
    const inp = box.querySelector("input"), list = box.querySelector(".combo-list");
    let schools = null, picked = "", shown = [], hi = -1;
    const label = (x) => `${x.name}（${x.code}）`;
    const norm = (t) => String(t || "").trim().toLowerCase();
    const matches = (t) => {
      t = norm(t);
      if (!schools) return [];
      if (!t) return schools;
      const words = t.split(/\s+/);
      return schools.filter((x) => words.every((w) => x.name.toLowerCase().includes(w) || x.code.includes(w)));
    };
    const close = () => {
      list.hidden = true;
      inp.setAttribute("aria-expanded", "false");
      hi = -1;
    };
    const draw = () => {
      if (!schools) return;
      const t = inp.value;
      shown = matches(picked && t === label(schools.find((x) => x.code === picked) || {}) ? "" : t).slice(0, 60);
      list.innerHTML = shown.length ? shown.map((x, i) => `<div class="combo-item ${i === hi ? "on" : ""} ${x.code === picked ? "sel" : ""}" role="option" data-i="${i}"><b>${esc2(x.name)}</b><small>${esc2(x.code)}</small></div>`).join("") : `<div class="combo-empty">${norm(t) ? "找不到符合的學校" : "還沒有學校"}</div>`;
      list.hidden = false;
      inp.setAttribute("aria-expanded", "true");
    };
    const choose = (x) => {
      picked = x.code;
      inp.value = label(x);
      close();
    };
    publicSchools().then((arr) => {
      schools = arr;
      const cur = schools.find((x) => x.code === norm(initCode));
      if (cur) {
        picked = cur.code;
        inp.value = label(cur);
      }
      if (document.activeElement === inp) draw();
    }).catch(() => {
      schools = null;
      inp.placeholder = "學校代碼，例如 abc";
    });
    inp.onfocus = () => {
      inp.select();
      draw();
    };
    inp.oninput = () => {
      picked = "";
      hi = 0;
      draw();
    };
    inp.onkeydown = (e) => {
      if (list.hidden || !shown.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
        draw();
        list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && hi >= 0 && shown[hi]) {
        e.preventDefault();
        choose(shown[hi]);
      } else if (e.key === "Escape") close();
    };
    list.onmousedown = (e) => e.preventDefault();
    list.onclick = (e) => {
      const i = e.target.closest("[data-i]")?.dataset.i;
      if (i !== void 0) choose(shown[+i]);
    };
    inp.onblur = () => setTimeout(close, 120);
    return () => {
      const t = norm(inp.value);
      if (!t) return "";
      if (!schools) return t;
      if (picked) return picked;
      const exact = schools.find((x) => x.code === t || x.name.toLowerCase() === t);
      if (exact) return exact.code;
      const m = matches(t);
      return m.length === 1 ? m[0].code : null;
    };
  }
  function viewSetup(reset) {
    navSeq++;
    app.innerHTML = loadingHTML();
    page(async () => {
      const st = await api("GET", "setup");
      if (!reset && !st.needed) {
        toast("已經建立過超級管理員，請直接登入", "good");
        return go("#/");
      }
      app.innerHTML = `
    <section class="login">${HERO}
      <form class="login-box panel" id="setup">
        <h2>${reset ? "🔑 重設超級管理員密碼" : "🛠 第一次架設：建立超級管理員"}</h2>
        ${st.ready ? "" : '<p class="warnbox panel">⚠ 伺服器還沒有設定安裝碼。請到 Cloudflare › Workers & Pages › xueba › 設定 › 變數和機密，新增「秘密」<code>SETUP_CODE</code>，部署完成後再回來。</p>'}
        <label>安裝碼（Cloudflare 上設定的 SETUP_CODE）<input name="code" type="password" required autocomplete="off"></label>
        ${reset ? "" : `<label>超級管理員帳號<input name="username" required placeholder="例如 boss" autocapitalize="off" spellcheck="false"></label>
        <label>姓名<input name="name" placeholder="例如 王大明"></label>`}
        <label>${reset ? "新密碼" : "密碼"}（至少 6 個字）<input name="password" type="password" required autocomplete="new-password"></label>
        <label>再輸入一次<input name="password2" type="password" required autocomplete="new-password"></label>
        <button class="btn primary big">${reset ? "重設密碼" : "建立"}</button>
        <p class="note">超級管理員可以建立學校和各校註冊組的帳號。登入時「學校代碼」留空。</p>
        <p class="note center"><a href="#/">← 回登入頁</a>${reset ? "" : '　<a href="#/setup/reset">忘記超級管理員密碼</a>'}</p>
      </form>
    </section>`;
      const f = app.querySelector("#setup");
      f.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        if (fd.get("password") !== fd.get("password2")) return toast("兩次輸入的密碼不一樣", "bad");
        busy(f.querySelector("button"), async () => {
          if (reset) {
            const r = await api("POST", "setup/reset", { code: fd.get("code"), password: fd.get("password") });
            toast(`已重設，請用帳號「${r.username}」登入（學校代碼留空）`, "good");
          } else {
            await api("POST", "setup", { code: fd.get("code"), username: String(fd.get("username")).trim(), name: fd.get("name"), password: fd.get("password") });
            toast("超級管理員已建立，請登入（學校代碼留空）", "good");
          }
          local.setItem("xueba_school", "");
          go("#/");
        });
      };
    });
  }
  function viewFirstPassword(user) {
    navSeq++;
    app.innerHTML = `
  <section class="login">${HERO}
    <div class="login-box panel">
      <h2>👋 ${esc2(user.name || user.username)}，歡迎！</h2>
      <p class="note">這是第一次登入，請把初始密碼改成你自己的密碼。</p>
      ${passwordFormHTML(false)}
      ${GOOGLE ? `<div class="or"><span>或</span></div>
      <button class="btn google big" id="gbind"><span class="g">G</span> 綁定 Gmail，之後用 Gmail 登入</button>` : ""}
      <p class="note center"><a href="#/" id="out">登出</a></p>
    </div>
  </section>`;
    bindPasswordForm(app.querySelector("#pwform"), async () => {
      await refreshMe();
      toast("密碼已設定", "good");
      go("#/home");
    });
    const g = app.querySelector("#gbind");
    if (g) g.onclick = () => busy(g, async () => {
      await bindGoogle(await googleIdToken());
      toast("已綁定 Gmail，請用 Gmail 重新登入", "good");
      await logout();
      signedOut();
      go("#/");
    });
    app.querySelector("#out").onclick = async (e) => {
      e.preventDefault();
      await logout();
      signedOut();
      route();
    };
  }
  function passwordFormHTML(needCurrent) {
    return `<form id="pwform">
    ${needCurrent ? '<label>目前的密碼<input name="current" type="password" required autocomplete="current-password"></label>' : ""}
    <label>新密碼（至少 6 個字）<input name="password" type="password" required autocomplete="new-password"></label>
    <label>再輸入一次<input name="password2" type="password" required autocomplete="new-password"></label>
    <button class="btn primary">設定密碼</button>
  </form>`;
  }
  function bindPasswordForm(f, done) {
    f.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      if (fd.get("password") !== fd.get("password2")) return toast("兩次輸入的密碼不一樣", "bad");
      busy(f.querySelector("button"), async () => {
        const r = await changePassword(fd.get("current") || "", fd.get("password"));
        token.replace(r.token);
        f.reset();
        await done();
      });
    };
  }
  function viewProfile() {
    app.innerHTML = loadingHTML();
    page(async (alive) => {
      const u = await refreshMe();
      if (!alive()) return;
      renderTop(u, "profile");
      const stu = u.role === "student";
      app.innerHTML = `
    <section class="page">
      <div class="panel profile-head">
        ${avatarHTML(u.display, "xl", u.photo)}
        <div><div class="ph-name">${esc2(u.display)}</div>
          <div class="note">${ROLE[u.role]}${u.schoolName ? "・" + esc2(u.schoolName) : ""}${stu ? "" : `・帳號 <code>${esc2(u.username)}</code>`}</div>
          ${stu ? `<div class="note">姓名：${esc2(u.name)}（同學看到的是「${esc2(u.display)}」）</div>` : ""}
        </div>
      </div>
      <div class="room-grid">
        ${stu ? `<form class="panel" id="nickform">
          <h2>😎 暱稱</h2>
          <label>暱稱（最多 12 個字）<input name="nickname" maxlength="12" value="${esc2(u.nickname)}" placeholder="例如 數學小霸王"></label>
          <div class="row"><button class="btn primary">儲存</button>${u.nickname ? '<button type="button" class="btn ghost" id="nickclear">不用暱稱</button>' : ""}</div>
          <p class="note">同學在對戰時會看到你的暱稱；沒有設定時，會看到名字第二個字換成 ○ 的「${esc2([...u.name].map((c, i) => i === 1 ? "○" : c).join(""))}」。請不要用不雅的字，老師和註冊組可以清除暱稱。</p>
        </form>` : ""}
        <div class="panel"><h2>🔒 密碼</h2>${passwordFormHTML(u.hasPassword)}
          ${u.hasPassword ? "" : '<p class="note">你目前用 Gmail 登入，也可以另外設定密碼。</p>'}
          <p class="note">改密碼後，其他裝置上的登入會自動登出。</p></div>
        <div class="panel"><h2>📧 Gmail 登入</h2>
          ${!GOOGLE ? '<p class="note">學校還沒有開啟 Gmail 登入。</p>' : u.email ? `<p>已綁定：<b>${esc2(u.email)}</b></p><p class="note">${stu ? "頭像會用 Gmail 的照片。" : ""}可以直接用這個 Gmail 登入。</p>
            <div class="row wrap"><button class="btn ghost" id="gbind">改綁其他 Gmail</button><button class="btn ghost" id="gunbind">解除綁定</button></div>` : `<p class="note">綁定後就能用 Gmail 一鍵登入${stu ? "，頭像也會換成 Gmail 的照片" : ""}。</p><button class="btn google" id="gbind"><span class="g">G</span> 綁定 Gmail</button>`}
        </div>
      </div>
    </section>`;
      bindPasswordForm(app.querySelector("#pwform"), async () => {
        toast("密碼已更新", "good");
        viewProfile();
      });
      const nf = app.querySelector("#nickform");
      if (nf) {
        nf.onsubmit = (e) => {
          e.preventDefault();
          busy(nf.querySelector(".primary"), async () => {
            await setNickname(new FormData(nf).get("nickname"));
            toast("暱稱已更新", "good");
            viewProfile();
          });
        };
        const c = nf.querySelector("#nickclear");
        if (c) c.onclick = () => busy(c, async () => {
          await setNickname("");
          toast("已改回顯示姓名", "good");
          viewProfile();
        });
      }
      const gb = app.querySelector("#gbind");
      if (gb) gb.onclick = () => busy(gb, async () => {
        await bindGoogle(await googleIdToken());
        toast("已綁定 Gmail", "good");
        viewProfile();
      });
      const gu = app.querySelector("#gunbind");
      if (gu) gu.onclick = async () => {
        if (await ask("解除綁定後就不能用這個 Gmail 登入，確定？", { ok: "解除", danger: true })) busy(gu, async () => {
          await unbindGoogle();
          toast("已解除綁定", "good");
          viewProfile();
        });
      };
    });
  }
  var STAT_NAME = { hp: ["❤", "血量"], atk: ["⚔", "攻擊"], def: ["🛡", "防禦"] };
  var lvBarHTML = (lv) => `<div class="lvbar ${lv > 10 ? "over" : ""}">${Array.from({ length: 10 }, (_, i) => `<i class="${i < lv ? "on" : ""}"></i>`).join("")}</div>`;
  function levelCard(kind, lv, plus) {
    const t = STAT_NAME[kind];
    return `<div class="stat ${kind}"><span>${t[0]} ${t[1]}${plus ? ` <em class="plus">+${plus}</em>` : ""}</span><b>Lv.${lv}</b>${lvBarHTML(lv)}</div>`;
  }
  function myLevelHTML(g) {
    if (!g) return "";
    return `<div class="mylv"><span class="mylv-badge">Lv.<b>${g.level}</b></span>
    <div class="mylv-bar"><div class="xpbar"><i style="width:${Math.min(100, g.expInto / g.expNeed * 100)}%"></i></div>
    <small>經驗值 ${g.expInto.toLocaleString()} / ${g.expNeed.toLocaleString()}</small></div></div>`;
  }
  function viewStudentHome() {
    app.innerHTML = loadingHTML();
    page(async (alive) => {
      const { me: u, levels: lv, growth: gr, record: rec } = await studentHome();
      if (!alive()) return;
      session.set(u);
      renderTop(u, "home");
      app.innerHTML = `
    <section class="page">
      <div class="player-hero panel">
        ${avatarHTML(u.display, "xl", u.photo)}
        <div class="ph-info">
          <div class="ph-name">${esc2(u.display)}</div>
          ${myLevelHTML(gr)}
          <div class="ph-exam">${lv ? "" : "⚠ 還沒有你的成績資料，請洽註冊組　"}<a href="#/growth">💪 我的能力${gr && (gr.pointsFree || gr.essFree >= 50) ? ' <span class="dot-new">可以加點</span>' : ""}</a>　<a href="#/profile">✏ 設定暱稱</a></div>
          ${lv ? `<div class="statgrid">${["hp", "atk", "def"].map((k) => levelCard(k, lv[k + "Lv"], gr?.stat?.[k]?.plus)).join("")}</div>` : ""}
        </div>
        <div class="ph-rec">
          <div><b>${rec.answered}</b><span>作答題數</span></div>
          <div><b class="ok">${rec.ok}</b><span>答對</span></div>
          <div><b class="ng">${rec.wrong}</b><span>答錯</span></div>
          <div><b>${pct2(rec.ok, rec.answered)}%</b><span>正確率</span></div>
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
    const list = app.querySelector("#roomlist");
    let seq = 0, timer = null, all = null;
    const card = (r) => `<a class="room-card" href="#/room/${encodeURIComponent(r.code)}">
        <div class="rc-code">#${esc2(r.code)}</div>
        <div class="rc-name">${esc2(r.name)}</div>
        <div class="rc-meta">📚 ${esc2(r.bankName || r.bank?.name || "題庫")}</div>
        <div class="rc-meta">👩‍🏫 ${esc2(r.ownerName || "")}${r.turnSeconds ? `　⏱ ${r.turnSeconds} 秒` : ""}</div></a>`;
    const draw = async (q) => {
      const my = ++seq;
      const blank = !String(q || "").trim();
      if (blank) {
        const recentP = searchRooms("", u.schoolId);
        if (!all) {
          try {
            all = await schoolRooms();
          } catch (e) {
            all = null;
          }
        }
        const recent0 = await recentP;
        if (my !== seq) return;
        const exist = all ? new Set(all.map((r) => r.code)) : null;
        const recent = recent0.filter((r) => !exist || exist.has(r.code)).map((r) => (all || []).find((x) => x.code === r.code) || r);
        list.innerHTML = (recent.length ? `<p class="note list-note">🕘 最近進過的教室</p>${recent.map(card).join("")}` : "") + (all === null ? '<p class="empty">暫時讀不到全校的教室，可以輸入教室編號進入。</p>' : all.length ? `<p class="note list-note">🏫 本校所有教室（${all.length}）</p>${all.map(card).join("")}` : '<p class="empty">學校還沒有老師建立教室。</p>');
        return;
      }
      let rooms;
      const t = String(q).trim().toLowerCase();
      const local2 = all ? all.filter((r) => [r.code, r.name, r.bankName, r.ownerName].join(" ").toLowerCase().includes(t)) : [];
      if (local2.length) rooms = local2;
      else {
        try {
          rooms = await searchRooms(q, u.schoolId);
        } catch (e) {
          list.innerHTML = `<p class="empty">${esc2(e.message)}</p>`;
          return;
        }
      }
      if (my !== seq) return;
      list.innerHTML = rooms.length ? rooms.map(card).join("") : '<p class="empty">找不到符合的教室</p>';
    };
    draw("");
    app.querySelector("#roomq").oninput = (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => draw(e.target.value), 400);
    };
    app.querySelector(".code-join").onsubmit = (e) => {
      e.preventDefault();
      const code = new FormData(e.target).get("code").trim();
      if (!/^\d{6}$/.test(code)) return toast("教室編號是 6 位數字", "bad");
      busy(e.target.querySelector("button"), async () => {
        const r = await getRoom(code, u.schoolId);
        if (!r) return toast("找不到這個教室編號", "bad");
        go("#/room/" + encodeURIComponent(r.code));
      });
    };
  }
  function viewGrowth() {
    app.innerHTML = loadingHTML();
    page(async (alive) => {
      const r = await studentHome();
      if (!alive()) return;
      session.set(r.me);
      renderTop(r.me, "growth");
      let G = r.growth, LV = r.levels;
      if (!G) {
        app.innerHTML = '<section class="page"><div class="panel empty">暫時讀不到你的能力資料，請重新整理。</div></section>';
        return;
      }
      const KEYS = ["hp", "atk", "def"];
      app.innerHTML = `
    <section class="page growth">
      <div class="panel g-head">
        ${avatarHTML(r.me.display, "lg", r.me.photo)}
        <div class="g-info">
          <div class="ph-name">${esc2(r.me.display)}</div>
          <div id="g-mylv"></div>
        </div>
        <div class="g-wallet">
          <div class="g-pts"><b id="g-pts">0</b><span>剩餘能力點數</span></div>
          <div class="g-ess"><b id="g-ess">0</b><span>💠 精元值</span></div>
        </div>
      </div>
      <div class="g-cards">
        ${KEYS.map((k) => `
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
        </div>`).join("")}
      </div>
      <div class="panel note g-help">
        <p>⭐ 對戰打掉對手越多血量，得到的經驗值越多；挑戰比你強的同學，經驗值更多。每升一級可以得到能力點數。</p>
        <p>💠 每答對一題就能得到精元值，題目星級越高越多。長按「灌精元」把精元值灌進能力，按越久灌越快。灌滿一格，能力就 +1。</p>
        <p>加下去的點數、灌進去的精元值都不能退回，想清楚再加喔！</p>
      </div>
    </section>`;
      const $ = (s) => app.querySelector(s);
      const cardOf = (k) => app.querySelector(`.g-card[data-k="${k}"]`);
      const pressing = {}, pending = { hp: 0, atk: 0, def: 0 };
      let queue = Promise.resolve(), inflight = 0, lvTimer = null;
      const idle = () => !inflight && !KEYS.some((k) => pending[k] || pressing[k]);
      function draw() {
        $("#g-mylv").innerHTML = myLevelHTML(G);
        $("#g-pts").textContent = G.pointsFree;
        $("#g-ess").textContent = G.essFree.toLocaleString();
        for (const k of KEYS) {
          const c = cardOf(k), st = G.stat[k], lv = LV ? LV[k + "Lv"] : null;
          c.querySelector(".g-lv b").textContent = lv ?? "—";
          c.querySelector(".g-lvbar").innerHTML = lv ? lvBarHTML(lv) : "";
          c.querySelector(".g-plus").textContent = "+" + st.plus;
          c.querySelector(".g-need-t").textContent = `${st.into.toLocaleString()} / ${st.need.toLocaleString()}`;
          c.querySelector(".xpbar.ess i").style.width = Math.min(100, st.into / st.need * 100) + "%";
          c.querySelector(".g-alloc").disabled = G.pointsFree < 1;
          c.querySelector(".g-infuse").classList.toggle("empty", G.essFree < 1);
        }
        app.querySelector(".g-head").classList.toggle("has-pts", G.pointsFree > 0);
      }
      function celebrate(k) {
        const c = cardOf(k);
        c.classList.remove("glow");
        void c.offsetWidth;
        c.classList.add("glow");
        const fl = document.createElement("span");
        fl.className = "g-float";
        fl.textContent = "+1";
        c.querySelector(".g-plus-wrap").appendChild(fl);
        setTimeout(() => fl.remove(), 1200);
        setTimeout(() => c.classList.remove("glow"), 1300);
      }
      function apply2(res) {
        if (res.levels) {
          const old = LV;
          LV = res.levels;
          clearTimeout(lvTimer);
          lvTimer = setTimeout(() => {
            for (const k of KEYS) if (old && LV[k + "Lv"] > old[k + "Lv"]) {
              const b = cardOf(k).querySelector(".g-lv");
              b.classList.remove("up");
              void b.offsetWidth;
              b.classList.add("up");
            }
          }, 50);
        }
        if (idle()) G = res.growth;
        draw();
      }
      function send(fn) {
        inflight++;
        queue = queue.then(fn).then((res) => {
          inflight--;
          apply2(res);
        }).catch(async (e) => {
          inflight--;
          toast(e.message || "儲存失敗", "bad");
          KEYS.forEach((k) => {
            pending[k] = 0;
            pressing[k] = null;
          });
          try {
            const x = await studentHome();
            G = x.growth;
            LV = x.levels;
            draw();
          } catch {
          }
        });
      }
      function flush(k) {
        const n = pending[k];
        if (!n) return;
        pending[k] = 0;
        send(() => infuse(k, n));
      }
      for (const k of KEYS) {
        const c = cardOf(k);
        c.querySelector(".g-alloc").onclick = () => {
          if (G.pointsFree < 1) return;
          G.pointsFree--;
          G.stat[k].plus++;
          draw();
          celebrate(k);
          send(() => allocPoint(k, 1));
        };
        const btn = c.querySelector(".g-infuse");
        btn.oncontextmenu = (e) => e.preventDefault();
        const stop = () => {
          if (!pressing[k]) return;
          cancelAnimationFrame(pressing[k].raf);
          clearInterval(pressing[k].iv);
          pressing[k] = null;
          btn.classList.remove("on");
          c.classList.remove("pouring");
          flush(k);
        };
        btn.onpointerdown = (e) => {
          if (e.button !== void 0 && e.button !== 0) return;
          e.preventDefault();
          if (G.essFree < 1) return toast("精元值不夠了，多答對題目就能累積", "bad");
          try {
            btn.setPointerCapture(e.pointerId);
          } catch {
          }
          const t0 = performance.now();
          let last = t0, acc = 0;
          const p = pressing[k] = { raf: 0, iv: setInterval(() => flush(k), 700) };
          btn.classList.add("on");
          c.classList.add("pouring");
          const step = (now) => {
            if (pressing[k] !== p) return;
            const dt = Math.min(0.1, (now - last) / 1e3), sec = (now - t0) / 1e3;
            last = now;
            const rate = 12 * Math.pow(1 + sec * 1.3, 2);
            acc += rate * dt;
            let n = Math.min(Math.floor(acc), G.essFree);
            if (n > 0) {
              acc -= n;
              G.essFree -= n;
              pending[k] += n;
              const st = G.stat[k];
              st.into += n;
              while (st.into >= st.need) {
                st.into -= st.need;
                st.plus++;
                st.need = Math.round(st.need * 1.2);
                celebrate(k);
              }
              draw();
            }
            if (G.essFree < 1) {
              stop();
              toast("精元值用完了", "");
              return;
            }
            p.raf = requestAnimationFrame(step);
          };
          p.raf = requestAnimationFrame(step);
        };
        btn.onpointerup = btn.onpointercancel = btn.onlostpointercapture = stop;
      }
      const leave = () => KEYS.forEach((k) => {
        if (pressing[k]) {
          cancelAnimationFrame(pressing[k].raf);
          clearInterval(pressing[k].iv);
          pressing[k] = null;
        }
        flush(k);
      });
      cleanup = leave;
      window.addEventListener("pagehide", leave, { once: true });
      draw();
    });
  }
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
    ${staff && (room?.formulaRules || formulas()) ? `<h3 class="staff-only">🔒 數值公式（只有老師、註冊組看得到）${room?.formula ? "・這個教室自訂科目" : ""}</h3>
    <ul class="staff-only">${(room?.formulaRules || formulas().rules).map((x) => `<li>${esc2(x)}</li>`).join("")}</ul>` : ""}
  </div>`;
  }
  function viewRoom(code) {
    const u = session.get();
    app.innerHTML = loadingHTML();
    page(async (alive) => {
      const [room, s0] = await Promise.all([getRoom(code, u.schoolId), settings(true)]);
      const s = room?.turnSeconds ? { ...s0, turnSeconds: room.turnSeconds } : s0;
      if (!alive()) return;
      if (!room) {
        toast("找不到這個教室", "bad");
        return go("#/home");
      }
      enterRoom(room);
      const bank = room.bank || { stars: [0, 0, 0, 0, 0], count: 0 };
      const head = `
      <div class="room-head panel">
        <div><div class="rh-code">教室編號 <b>#${esc2(room.code)}</b></div><h1>${esc2(room.name)}</h1>
          <div class="rh-bank">📚 題庫：${room.banks.length ? room.banks.map((b) => `<span class="chip ghost">${esc2(b.name)}（${b.count}）</span>`).join(" ") : "<b>（題庫已刪除）</b>"}</div></div>
        <div class="star-dist">${bank.stars.map((c, i) => `<div><span>${"★".repeat(i + 1)}</span><b>${c}</b></div>`).join("")}</div>
      </div>`;
      if (!bank.count) {
        app.innerHTML = `<section class="page">${head}<div class="panel warnbox">這個教室的題庫沒有題目，請老師先匯入題庫。</div></section>`;
        return;
      }
      if (u.role !== "student") {
        app.innerHTML = `<section class="page">${head}
        <div class="room-grid"><div class="panel"><h2>👩‍🏫 給老師</h2>
          <p>請學生用自己的帳號登入，輸入教室編號 <b class="code">#${esc2(room.code)}</b> 進入。</p>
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
      app.querySelector("#aistart").onclick = (e) => busy(e.target, async () => {
        const battleId = await startAiBattle(room);
        pendingBattle = { battleId, room: { code: room.code, name: room.name }, mode: "ai" };
        go("#/battle");
      });
      bindLobby(room, u, { list: app.querySelector("#opplist"), onModeChange: (online) => {
        app.querySelector("#aibox").hidden = online;
        app.querySelector("#onlinebox").hidden = !online;
      } });
    });
  }
  function bindLobby(room, u, { list, onModeChange }) {
    let lobby = null, onlineList = [], waitBox = null, incoming = null;
    const lobbyStatus = app.querySelector(".lobby-status");
    const curMode = () => app.querySelector('input[name="mode"]:checked').value;
    const q = () => app.querySelector("#oppq")?.value || "";
    const drawOnline = () => {
      const t = q().trim();
      const arr = onlineList.filter((s) => s.uid !== u.uid && (!t || s.name.includes(t)));
      list.innerHTML = arr.map((s) => `<div class="opp">${avatarHTML(s.name, "", s.photo)}<div><b>${esc2(s.name)}</b>
        <div class="mini"><span class="online-dot">● 在線上</span></div></div>
        <button class="btn primary sm" data-online="${esc2(s.uid)}">挑戰</button></div>`).join("") || '<p class="empty">目前沒有其他同學在這個教室線上。<br>請同學在自己的裝置進入同一個教室，並選「連線對戰」。</p>';
    };
    const closeWait = () => {
      waitBox?.close();
      waitBox = null;
    };
    const startLobby = () => {
      if (lobby) return;
      lobbyStatus.hidden = false;
      lobbyStatus.textContent = "連線到教室大廳…";
      lobby = connect("/ws/lobby/" + room.code, {
        reconnect: true,
        onStatus: (st, info) => {
          if (st === "open") {
            lobbyStatus.textContent = "🟢 已連線，等待挑戰或選一位線上同學";
          } else if (st === "retrying") lobbyStatus.textContent = "⚠ 連線中斷，重新連線中…";
          else lobbyStatus.textContent = typeof info === "string" ? info : "⚠ 無法連線到教室大廳";
        },
        onMessage: (m) => {
          if (m.t === "presence") {
            onlineList = m.online;
            if (curMode() === "online") drawOnline();
          } else if (m.t === "challenged") {
            incoming?.close();
            incoming = modal("⚔ 有人向你挑戰！", `<div class="challenge-msg">${avatarHTML(m.from.name, "", m.from.photo)}<p><b>${esc2(m.from.name)}</b> 想和你對戰</p></div>
            <div class="row center"><button class="btn primary" id="acc">接受挑戰</button><button class="btn ghost" id="dec">拒絕</button></div>`);
            incoming.from = m.from.uid;
            incoming.el.querySelector("#acc").onclick = () => {
              lobby.send({ t: "accept", from: m.from.uid });
              incoming.el.innerHTML = '<p class="challenge-msg">開房中…</p>';
            };
            incoming.el.querySelector("#dec").onclick = () => {
              lobby.send({ t: "decline", from: m.from.uid });
              incoming.close();
              incoming = null;
            };
          } else if (m.t === "challenge_sent") {
            const who = onlineList.find((s) => s.uid === m.to);
            closeWait();
            waitBox = modal("等待回應", `<p class="challenge-msg">已向 <b>${esc2(who?.name || "同學")}</b> 送出挑戰，等待對方接受…</p><div class="row center"><button class="btn ghost" id="cxl">取消挑戰</button></div>`);
            waitBox.el.querySelector("#cxl").onclick = () => {
              lobby.send({ t: "cancel" });
              closeWait();
            };
          } else if (m.t === "declined") {
            closeWait();
            toast(`${m.by.name} 拒絕了挑戰`, "bad");
          } else if (m.t === "challenge_cancelled") {
            if (incoming?.from === m.from) {
              incoming.close();
              incoming = null;
              toast("對方取消了挑戰");
            }
          } else if (m.t === "error") {
            closeWait();
            toast(m.msg, "bad");
          } else if (m.t === "start") {
            closeWait();
            incoming?.close();
            pendingBattle = { battleId: m.battleId, room: { code: room.code, name: room.name }, mode: "online" };
            lobby.close();
            lobby = null;
            go("#/battle");
          }
        }
      });
    };
    cleanup = () => {
      lobby?.close();
      lobby = null;
    };
    app.querySelectorAll('input[name="mode"]').forEach((r) => r.onchange = () => {
      const on = curMode() === "online";
      if (on) startLobby();
      else {
        lobby?.close();
        lobby = null;
        lobbyStatus.hidden = true;
      }
      onModeChange?.(on);
      if (on) drawOnline();
    });
    app.querySelector("#oppq").oninput = () => drawOnline();
    list.addEventListener("click", (e) => {
      const on = e.target.closest("[data-online]")?.dataset.online;
      if (on && !lobby?.send({ t: "challenge", to: on })) toast("還沒連上教室大廳", "bad");
    });
  }
  function viewBattle() {
    navSeq++;
    if (!pendingBattle) {
      try {
        pendingBattle = JSON.parse(sess.getItem("xueba_online_battle"));
      } catch {
      }
    }
    if (!pendingBattle) return go("#/home");
    const cfg = pendingBattle;
    const back = () => go("#/room/" + encodeURIComponent(cfg.room.code));
    sess.setItem("xueba_online_battle", JSON.stringify(cfg));
    app.innerHTML = '<div id="battle-root"></div>';
    const ob = startOnlineBattle(app.querySelector("#battle-root"), { battleId: cfg.battleId, onExit: () => {
      pendingBattle = null;
      sess.removeItem("xueba_online_battle");
      back();
    } });
    cleanup = () => ob.destroy();
  }
  function viewTeacher(tab) {
    const u = session.get();
    app.innerHTML = `<section class="page"><div id="tview">${loadingHTML()}</div></section>`;
    const v = app.querySelector("#tview");
    page((alive) => (tab === "banks" ? teacherBanks : teacherRooms)(v, u, alive));
  }
  function bankPickHTML(banks, checked = []) {
    return `<input class="search sm full" data-bankq placeholder="🔍 篩選題庫">
      <div class="bank-pick">${banks.map((b) => `<label class="pick-row"><input type="checkbox" name="bank" value="${esc2(b.id)}" ${checked.includes(b.id) ? "checked" : ""}><span><b>${esc2(b.name)}</b><small>${esc2(b.subject || "")}${b.subject ? "・" : ""}${b.count} 題・${esc2(b.ownerName || "")}</small></span></label>`).join("")}</div>
      <p class="note" data-picksum></p>`;
  }
  function bindBankPick(root, banks) {
    const sum = root.querySelector("[data-picksum]"), bq = root.querySelector("[data-bankq]");
    const picked = () => [...root.querySelectorAll('input[name="bank"]:checked')].map((x) => x.value);
    const upd = () => {
      if (!sum) return;
      const ids = picked(), sel = banks.filter((b) => ids.includes(b.id));
      sum.textContent = ids.length ? `已選 ${ids.length} 個題庫，共 ${sel.reduce((s, b) => s + b.count, 0)} 題` : "還沒選題庫";
    };
    root.addEventListener("change", upd);
    upd();
    if (bq) bq.oninput = () => {
      const t = bq.value.trim();
      root.querySelectorAll(".bank-pick .pick-row").forEach((r) => {
        r.hidden = !!t && !r.textContent.includes(t);
      });
    };
    return picked;
  }
  function turnPickHTML(st, cur) {
    return `<div class="field-label">⏱ 每回合答題時間</div>
    <label class="pick-row"><input type="radio" name="tmode" value="school" ${cur ? "" : "checked"}><span><b>用學校的設定（${st.turnSeconds} 秒）</b><small>註冊組在「數值設定」改了，這個教室也會跟著改</small></span></label>
    <label class="pick-row"><input type="radio" name="tmode" value="custom" ${cur ? "checked" : ""}><span><b>這個教室自訂</b>
      <span class="turn-input"><input type="number" name="turnSeconds" min="10" max="300" step="1" value="${cur || st.turnSeconds}"> 秒（10～300）</span></span></label>`;
  }
  function pickedTurn(root) {
    if (root.querySelector('input[name="tmode"]:checked')?.value !== "custom") return { turnSeconds: null };
    const n = Number(root.querySelector('input[name="turnSeconds"]').value);
    if (!Number.isInteger(n) || n < 10 || n > 300) return { error: "每回合答題時間需在 10～300 秒（整數）" };
    return { turnSeconds: n };
  }
  var roomFormulaOf = (root) => ({ atkSubjects: pickedSubjects(root, "atkSubjects"), defSubjects: pickedSubjects(root, "defSubjects"), hpSubjects: pickedSubjects(root, "hpSubjects") });
  var formulaProblem = (x) => !x.atkSubjects.length ? "請至少勾選一個攻擊力科目" : !x.defSubjects.length ? "請至少勾選一個防禦力科目" : "";
  async function teacherRooms(v, u, alive = () => true) {
    const [rooms, banks, st] = await Promise.all([staffRooms(u), listBanks(), settings(true)]);
    if (!alive()) return;
    const mine = (r) => r.ownerId === u.uid || u.role === "admin";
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
      <button class="btn primary" ${banks.length ? "" : "disabled"}>建立並產生教室編號</button>
      <p class="note">系統會自動產生 6 位數編號，學生可用編號或名稱搜尋進入。建好之後可以按「✏ 編輯」改名稱、題庫、答題時間和數值科目。</p>
    </form>
    <div class="panel">
      <h2>🏟 ${u.role === "admin" ? "全校教室" : "我的教室"}</h2>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>編號</th><th>名稱</th><th>題庫</th><th>答題時間</th><th>數值科目</th><th>建立者</th><th></th></tr></thead><tbody>
      ${rooms.map((r, i) => `<tr><td><b class="code">#${esc2(r.code)}</b></td><td><a href="#/room/${encodeURIComponent(r.code)}">${esc2(r.name)}</a></td><td>${esc2(r.bankName || "—")}</td>
          <td>${r.turnSeconds ? `<span class="tag ok">${r.turnSeconds} 秒</span>` : `<span class="tag">學校設定 ${st.turnSeconds} 秒</span>`}</td>
          <td>${r.custom ? '<span class="tag ok">自訂</span>' : '<span class="tag">學校設定</span>'}</td><td>${esc2(r.ownerName || "")}</td>
          <td>${mine(r) ? `<div class="row wrap acts"><button class="btn ghost sm" type="button" data-edit="${i}">✏ 編輯</button><button class="btn ghost sm" type="button" data-del="${i}">刪除</button></div>` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="empty">還沒有教室</td></tr>'}
      </tbody></table></div>
    </div>
  </div>`;
    const f = v.querySelector("#newroom");
    const picked = banks.length ? bindBankPick(f, banks) : () => [];
    const fc = v.querySelector("#fcustom"), fp = v.querySelector("#fpick");
    if (fc) {
      fc.onchange = () => {
        fp.hidden = !fc.checked;
      };
      bindSubjectPicker(fp);
    }
    f.onsubmit = (e) => {
      e.preventDefault();
      const ids = picked();
      if (!ids.length) return toast("請至少選一個題庫", "bad");
      const t = pickedTurn(f);
      if (t.error) return toast(t.error, "bad");
      const formula = fc?.checked ? roomFormulaOf(fp) : null;
      if (formula && formulaProblem(formula)) return toast(formulaProblem(formula), "bad");
      busy(f.querySelector("button.primary"), async () => {
        const r = await createRoom({ name: new FormData(f).get("name").trim(), bankIds: ids, formula, turnSeconds: t.turnSeconds });
        toast(`教室已建立，編號 #${r.code}`, "good");
        await teacherRooms(v, u);
      });
    };
    v.onclick = async (e) => {
      const ei = e.target.closest("[data-edit]")?.dataset.edit;
      if (ei !== void 0) return busy(e.target, () => editRoom(rooms[ei], banks, st, () => teacherRooms(v, u)));
      const i = e.target.closest("[data-del]")?.dataset.del;
      if (i === void 0) return;
      if (!await ask("確定刪除這個教室？（作答紀錄會保留）", { ok: "刪除", danger: true })) return;
      busy(e.target, async () => {
        await deleteRoom(rooms[i]);
        await teacherRooms(v, u);
      });
    };
  }
  async function editRoom(room, banks, st, reload) {
    const full = await getRoom(room.code, session.get()?.schoolId);
    if (!full) throw new Error("找不到這個教室（可能已經刪除）");
    const cur = full.formula || null;
    const m = modal(`✏ 編輯教室 #${esc2(room.code)}`, `<form id="rf" class="room-edit">
    <label>教室名稱<input name="name" required maxlength="30" value="${esc2(full.name)}"></label>
    <div class="field-label">📚 使用題庫（可以選很多個）</div>
    ${bankPickHTML(banks, full.bankIds || [])}
    ${turnPickHTML(st, full.turnSeconds)}
    <div class="field-label">⚙ 數值科目</div>
    <label class="pick-row"><input type="radio" name="mode" value="school" ${cur ? "" : "checked"}><span><b>用學校的設定</b><small>${esc2((formulas()?.rules || []).slice(1, 4).join("；"))}</small></span></label>
    <label class="pick-row"><input type="radio" name="mode" value="custom" ${cur ? "checked" : ""}><span><b>這個教室自訂科目</b></span></label>
    <div id="rfp" ${cur ? "" : "hidden"}>${subjectPickerHTML(subjectUniverse(st, cur ? [...cur.atkSubjects, ...cur.defSubjects, ...cur.hpSubjects] : []), cur || st)}</div>
    <p class="note">修改後，新開始的對戰才會套用；正在進行的對戰不受影響。教室編號不會改變。倍數（血量 ×${st.hpMul}、防禦 ×${st.defMul}）用學校的設定。</p>
    <button class="btn primary">儲存</button></form>`, { wide: true });
    const f = m.el.querySelector("#rf"), p = m.el.querySelector("#rfp");
    const picked = bindBankPick(f, banks);
    bindSubjectPicker(p);
    f.addEventListener("change", () => {
      p.hidden = f.querySelector('input[name="mode"]:checked').value !== "custom";
    });
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const name = String(new FormData(f).get("name") || "").trim();
      if (!name) return toast("請輸入教室名稱", "bad");
      const ids = picked();
      if (!ids.length) return toast("請至少選一個題庫", "bad");
      const t = pickedTurn(f);
      if (t.error) return toast(t.error, "bad");
      const custom = f.querySelector('input[name="mode"]:checked').value === "custom";
      const formula = custom ? roomFormulaOf(p) : null;
      if (formula && formulaProblem(formula)) return toast(formulaProblem(formula), "bad");
      busy(f.querySelector(".btn.primary"), async () => {
        await updateRoom(room.code, { name, bankIds: ids, turnSeconds: t.turnSeconds, formula });
        m.close();
        toast("教室已更新", "good");
        reload();
      });
    };
  }
  var PRESET_BANKS = [
    { name: "建築製圖應用-電腦繪圖 丙級（115 學科試題）", subject: "建築製圖", file: "official-建築製圖應用-電腦繪圖.json", count: 80, figs: 10, official: true },
    { name: "建築製圖應用-手繪圖 丙級（115 學科試題）", subject: "建築製圖", file: "official-建築製圖應用-手繪圖.json", count: 80, figs: 10, official: true },
    { name: "汽車修護 丙級（115 學科試題）", subject: "汽車修護", file: "official-汽車修護.json", count: 80, figs: 3, official: true },
    { name: "機器腳踏車修護 丙級（115 學科試題）", subject: "機車修護", file: "official-機器腳踏車修護.json", count: 80, figs: 2, official: true },
    { name: "建築製圖-手繪圖", subject: "建築製圖", file: "建築製圖-手繪圖.csv", count: 46 },
    { name: "建築製圖-電腦繪圖", subject: "建築製圖", file: "建築製圖-電腦繪圖.csv", count: 44 },
    { name: "共同科目（90006～90009）", subject: "共同科目", file: "共同科目-90006~90009.csv", count: 60 }
  ];
  async function presetQuestions(pb) {
    const r = await fetch(`samples/banks/${encodeURIComponent(pb.file)}`);
    if (!r.ok) throw new Error("題庫檔讀取失敗");
    return /\.json$/.test(pb.file) ? (await r.json()).questions : parseQuestions(await r.text()).questions;
  }
  var blobToDataURL = (blob) => new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
  var b64Of = (buf) => {
    let s = "";
    const u = new Uint8Array(buf);
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(s);
  };
  async function imageFileB64(file) {
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) throw new Error("請選 PNG、JPG、GIF 或 WebP 的圖");
    if (file.size <= 4e5) return { b64: b64Of(await file.arrayBuffer()) };
    const bmp = await createImageBitmap(file);
    const f = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * f);
    c.height = Math.round(bmp.height * f);
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(bmp, 0, 0, c.width, c.height);
    let blob = await new Promise((r) => c.toBlob(r, "image/png"));
    if (blob.size > 4e5) blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    return { b64: b64Of(await blob.arrayBuffer()) };
  }
  async function attachFigures(questions, ex, say) {
    const groups = [], key = /* @__PURE__ */ new Map();
    const gid = (g) => {
      if (!g.length) return -1;
      const k = g.join(",");
      if (!key.has(k)) {
        key.set(k, groups.length);
        groups.push(g);
      }
      return key.get(k);
    };
    const refs = questions.map((q) => q.fig ? { stem: gid(q.fig.stem), opts: q.fig.opts.map(gid) } : null);
    say("剪下圖片…");
    const crops = await cropImages(ex, groups, { onProgress: (n, t) => say(`剪下圖片 ${n}/${t}`) });
    say("上傳圖片…");
    const hashes = await uploadImages(crops, (n, t) => say(`上傳圖片 ${n}/${t}`));
    questions.forEach((q, i) => {
      const r = refs[i];
      delete q.fig;
      if (!r) return;
      if (r.stem >= 0) q.img = hashes[r.stem];
      if (r.opts.some((x) => x >= 0)) q.optImg = r.opts.map((x) => x >= 0 ? hashes[x] : "");
    });
  }
  function qTableHTML(questions, { del = false, figs = false } = {}) {
    return `<div class="tbl-wrap"><table class="tbl qtbl"><thead><tr><th>星級</th><th>題目</th><th>選項</th><th>答案</th>${del || figs ? "<th></th>" : ""}</tr></thead><tbody>
    ${questions.slice().sort((x, y) => x.star - y.star).map((q) => `<tr data-q="${esc2(q.id)}"><td class="stars">${"★".repeat(q.star)}</td>
      <td>${esc2(q.text)}${q.img ? `<br>${figHTML(q.img)}` : ""}<small>${esc2(q.subject || "")}</small></td>
      <td class="opts">${q.options.map((o, k) => `<span class="${k === q.answer ? "ans" : ""}">${"ABCD"[k]}. ${figHTML((q.optImg || [])[k])}${esc2(o)}</span>`).join("")}</td><td><b>${"ABCD"[q.answer]}</b></td>
      ${del || figs ? `<td><div class="row wrap acts">${figs ? `<button class="btn ghost sm" data-figq="${esc2(q.id)}" title="加圖、換圖">🖼 圖</button>` : ""}${del ? `<button class="btn ghost sm" data-delq="${esc2(q.id)}">刪</button>` : ""}</div></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
  }
  function editFigs(meta, q, back) {
    const cur = { img: q.img || "", optImg: [0, 1, 2, 3].map((k) => (q.optImg || [])[k] || "") };
    const files = {};
    const preview = {};
    const rows = [["img", "題目", q.text], ...[0, 1, 2, 3].map((k) => [k, `選項 ${"ABCD"[k]}${k === q.answer ? " ✔" : ""}`, q.options[k]])];
    const m = modal(`🖼 圖：${esc2(excerpt(q.text, 24))}`, `<div class="fig-edit">${rows.map(([key, label, txt]) => `<div class="fe-row" data-key="${key}"><b>${label}</b>
      <div><div class="fe-img"></div><div class="fe-txt">${esc2(excerpt(txt || "（沒有文字）", 40))}</div></div>
      <div class="fe-btns"><button class="btn ghost sm" type="button" data-pick>選圖</button><button class="btn ghost sm" type="button" data-clear>拿掉</button></div></div>`).join("")}
    <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden id="fefile">
    <p class="note">選項沒有文字時一定要有圖。圖會縮小到適合手機看的大小。</p>
    <div class="row wrap"><button class="btn primary" type="button" id="fesave">儲存</button><button class="btn ghost" type="button" id="feback">← 回題目列表</button></div></div>`, { wide: true });
    const get = (key) => key === "img" ? cur.img : cur.optImg[key];
    const set = (key, v) => {
      if (key === "img") cur.img = v;
      else cur.optImg[key] = v;
    };
    const paint = () => m.el.querySelectorAll(".fe-row").forEach((r) => {
      const key = r.dataset.key === "img" ? "img" : +r.dataset.key;
      r.querySelector(".fe-img").innerHTML = preview[key] ? `<img class="fig" src="${preview[key]}" alt="新的圖">` : get(key) ? figHTML(get(key)) : '<span class="dim">沒有圖</span>';
    });
    paint();
    let picking = null;
    const fi = m.el.querySelector("#fefile");
    fi.onchange = async () => {
      const f = fi.files[0];
      fi.value = "";
      if (!f || picking === null) return;
      try {
        files[picking] = await imageFileB64(f);
        preview[picking] = URL.createObjectURL(f);
        set(picking, "new");
        paint();
      } catch (e) {
        toast(e.message, "bad");
      }
    };
    m.el.onclick = (e) => {
      const r = e.target.closest(".fe-row");
      if (!r) return;
      const key = r.dataset.key === "img" ? "img" : +r.dataset.key;
      if (e.target.closest("[data-pick]")) {
        picking = key;
        fi.click();
      }
      if (e.target.closest("[data-clear]")) {
        delete files[key];
        delete preview[key];
        set(key, "");
        paint();
      }
    };
    m.el.querySelector("#feback").onclick = back;
    m.el.querySelector("#fesave").onclick = (e) => busy(e.target, async () => {
      if (q.options.some((o, k) => !o && !cur.optImg[k])) throw new Error("沒有文字的選項一定要有圖");
      const keys = Object.keys(files).map((k) => k === "img" ? "img" : +k);
      if (keys.length) {
        const hs = await uploadImages(keys.map((k) => files[k]));
        keys.forEach((k, i) => set(k, hs[i]));
      }
      const saved = await setQuestionImages(meta.id, q.id, { img: cur.img, optImg: cur.optImg });
      Object.assign(q, { img: saved.img, optImg: saved.optImg });
      if (!saved.img) delete q.img;
      if (!saved.optImg) delete q.optImg;
      toast("已儲存", "good");
      back();
    });
  }
  async function teacherBanks(v, u, alive = () => true) {
    const [banks, library] = await Promise.all([listBanks(), listLibrary().catch(() => null)]);
    if (!alive()) return;
    const mine = (b) => b.ownerId === u.uid || u.role === "admin";
    const sharedOf = (b) => (library || []).find((x) => x.srcBankId === b.id && x.schoolId === u.schoolId);
    const libMine = (x) => x.schoolId === u.schoolId && (x.ownerId === u.uid || u.role === "admin");
    const figTag = (n) => n ? `・🖼 ${n} 題有圖` : "";
    const day = (ts) => {
      const d = new Date(ts);
      return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    };
    const item = (key, x, sub, extra = "") => `<div class="lib-item" data-s="${esc2([x.name, x.subject, x.schoolName, x.ownerName, x.note].join(" "))}">
      <b>${esc2(x.name)}</b><small>${esc2(x.subject || "")}${x.subject ? "・" : ""}${x.count} 題${figTag(x.figs)}</small>${sub ? `<small>${sub}</small>` : ""}
      ${x.note ? `<div class="lib-note">${esc2(x.note)}</div>` : ""}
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
      <div class="row wrap"><button class="btn primary">匯入</button><a class="btn ghost" href="samples/${encodeURIComponent("題庫匯入範例.json")}" download="題庫匯入範例.json">下載範例＋格式說明（JSON，可含圖）</a><a class="btn ghost" href="samples/questions_sample.csv" download>CSV 範例</a></div>
      <p class="note">📄 <b>題庫 JSON</b>（建議）：可以含題目和選項的圖，「⬇ 匯出」下載的檔案就是這個格式，可以直接再匯入（例如搬到別的學校）。範例檔裡的「說明」寫了完整的格式；其他格式的題庫（Word、Excel、別的網站…）連同範例檔交給 AI，請它照說明轉成這個格式就能匯入。</p>
      <p class="note">📂 <b>一次可以選很多個檔案</b>（JSON、CSV、PDF 可以混在一起），全部合成<b>一個題庫</b>；不同檔案裡一模一樣的題目只留一題。</p>
      <p class="note">CSV 欄位：<b>題目、選項A、選項B、選項C、選項D、答案（A~D）、星級（1~5）</b>，科目與解析可省略。星級越高代表題目越難。Excel 請另存「CSV UTF-8」。</p>
      <p class="note">🏅 <b>技能檢定學科題庫</b>：勞動部技能檢定中心的題庫 PDF 或學科測試試題 PDF 可以直接上傳，<b>看圖題的圖會一起匯入</b>（題目的圖、A～D 選項的圖都可以）。「工作項目」會當成科目；複選題不匯入（遊戲是四選一）；官方沒有難度，星級依題目長短自動分。從 PDF 複製貼上的文字沒有圖，看圖題會略過，請直接上傳 PDF。</p>
      <p class="note">匯入後在「檢視」裡可以幫題目加圖、換圖。</p>
    </form>
    <div class="panel">
      <h2>📚 全校題庫</h2>
      <div class="bank-list">${banks.map((b, i) => `<div class="bank"><div><b>${esc2(b.name)}</b><small>${esc2(b.subject || "")}${b.subject ? "・" : ""}${esc2(b.ownerName || "")}・共 ${b.count} 題${figTag(b.figs)}${sharedOf(b) ? '・<span class="tag ok">已分享</span>' : ""}</small>
          <div class="star-dist sm">${b.stars.map((n, k) => `<div><span>${k + 1}★</span><b>${n}</b></div>`).join("")}</div></div>
          <div class="bank-btns"><button class="btn ghost sm" type="button" data-vbank="${i}">檢視</button><button class="btn ghost sm" type="button" data-xbank="${i}" title="下載題庫檔（JSON 含圖／CSV）">⬇ 匯出</button>${mine(b) && library ? `<button class="btn ghost sm" type="button" data-share="${i}" title="分享到現成練習題庫，其他學校也能用">${sharedOf(b) ? "🔄 更新分享" : "📤 分享"}</button>` : ""}${mine(b) ? `<button class="btn ghost sm" type="button" data-delbank="${i}">刪除</button>` : ""}</div></div>`).join("") || '<p class="empty">尚無題庫</p>'}</div>
    </div>
    <div class="panel lib">
      <div class="lib-head"><h2>📦 現成練習題庫</h2><input class="search sm" id="libq" placeholder="🔍 找題庫、科目、學校"></div>
      <p class="note">按「＋ 加入」會複製一份到全校題庫，之後可以自己刪題、換圖，不會影響別人。自己學校的題庫按「📤 分享」，<b>每間學校</b>的老師都能在這裡看到並加入使用（學生看不到題庫）。</p>
      <h3 class="lib-sec">🏅 技能檢定學科試題（官方題目，含看圖題）</h3>
      <div class="lib-list">${official.map(([p, i]) => item("p" + i, p, "網站內建")).join("")}</div>
      <h3 class="lib-sec">🏫 各校分享</h3>
      ${library === null ? '<p class="empty">暫時讀不到各校分享的題庫，請稍後重新整理。</p>' : library.length ? `<div class="lib-list">${library.map((x, i) => item(
      "l" + i,
      x,
      `${esc2(x.schoolName)}・${esc2(x.ownerName)}・${day(x.updatedAt || x.createdAt)}`,
      libMine(x) ? `<button class="btn ghost sm" type="button" data-unshare="${i}">取消分享</button>` : ""
    )).join("")}</div>` : '<p class="empty">還沒有學校分享題庫。在「全校題庫」按「📤 分享」，就會出現在這裡。</p>'}
      <h3 class="lib-sec">✏️ 自編練習題（依學科範圍編寫，不是官方題目）</h3>
      <div class="lib-list">${own.map(([p, i]) => item("p" + i, p, "網站內建")).join("")}</div>
    </div>
  </div>`;
    const reload = () => teacherBanks(v, u);
    const libOf = (key) => key[0] === "p" ? { preset: PRESET_BANKS[+key.slice(1)] } : { lib: library[+key.slice(1)] };
    const lq = v.querySelector("#libq");
    lq.oninput = () => {
      const t = lq.value.trim().toLowerCase();
      v.querySelectorAll(".lib-item").forEach((r) => {
        r.hidden = !!t && !r.dataset.s.toLowerCase().includes(t);
      });
    };
    async function uploadDataImages(urls, say) {
      const map = /* @__PURE__ */ new Map();
      if (!urls.length) return map;
      const list = [];
      for (let i = 0; i < urls.length; i++) {
        say(`處理圖片 ${i + 1}/${urls.length}`);
        try {
          list.push(await imageFileB64(await (await fetch(urls[i])).blob()));
        } catch (err) {
          throw new Error(`第 ${i + 1} 張圖讀不出來：${err.message || err}`);
        }
      }
      say("上傳圖片…");
      const hashes = await uploadImages(list, (n, t) => say(`上傳圖片 ${n}/${t}`));
      urls.forEach((u2, i) => map.set(u2, hashes[i]));
      return map;
    }
    async function readSource(src, say) {
      let text, ex = null;
      const isPdf = src.file && (/\.pdf$/i.test(src.file.name) || src.file.type === "application/pdf");
      try {
        if (isPdf) {
          say("讀取 PDF…");
          ex = await pdfExtract(src.file);
          text = ex.text;
        } else text = src.file ? await readFile(src.file) : src.text;
      } catch (err) {
        throw new Error(isPdf ? `PDF 讀不出來：${err.message || err}` : "檔案讀不出來");
      }
      text = String(text || "").replace(/^\ufeff/, "");
      if (!text.replace(/\u0002\d+\u0002/g, "").trim()) throw new Error(isPdf ? "PDF 裡沒有文字（可能是掃描圖檔）" : "內容是空的");
      if (!isPdf && /^\s*[[{]/.test(text)) {
        let obj;
        try {
          obj = JSON.parse(text);
        } catch (err) {
          throw new Error("JSON 格式錯誤：" + (err.message || err));
        }
        const r = parseBankJSON(obj);
        if (r.questions.length) {
          const map = await uploadDataImages(r.images, say);
          const fix = (v2) => v2 && map.has(v2) ? map.get(v2) : v2 || "";
          r.questions.forEach((q) => {
            if (q.img) q.img = fix(q.img);
            if (q.optImg) q.optImg = q.optImg.map(fix);
          });
        }
        return { questions: r.questions, errors: r.errors, notes: [], name: r.name, subject: r.subject, auto: false };
      }
      const official2 = isPdf || looksOfficial(text);
      const { questions, errors, skipped, figures } = official2 ? parseOfficialBank(text) : parseQuestions(text);
      if (questions.length && figures && ex) await attachFigures(questions, ex, say);
      else questions.forEach((q) => delete q.fig);
      const notes = skipped ? [skipped.multi && `略過複選題 ${skipped.multi} 題`, skipped.figure && `略過找不到圖的看圖題 ${skipped.figure} 題${isPdf ? "" : "（從 PDF 複製貼上的文字沒有圖，請直接上傳 PDF）"}`].filter(Boolean) : [];
      if (!questions.length && !errors.length && skipped && skipped.multi + skipped.figure) errors.push("都是複選題或沒有圖的看圖題，沒有可匯入的題目");
      return { questions, errors, notes, name: "", subject: "", auto: official2 };
    }
    v.querySelector("#newbank").onsubmit = async (e) => {
      e.preventDefault();
      const form = e.target, f = new FormData(form);
      const files = [...form.querySelector('input[name="file"]').files || []].filter((x) => x.size);
      const paste = String(f.get("paste") || "");
      const srcs = files.length ? files.map((file) => ({ file, label: file.name })) : paste.trim() ? [{ text: paste, label: "貼上的內容" }] : [];
      if (!srcs.length) return toast("請上傳檔案或貼上內容", "bad");
      const btn = form.querySelector("button");
      busy(btn, async () => {
        const multi = srcs.length > 1;
        const all = [], report = [], seen = /* @__PURE__ */ new Set(), ids = /* @__PURE__ */ new Set();
        let name = f.get("name").trim(), subject = f.get("subject").trim(), dup = 0, auto = false;
        for (let i = 0; i < srcs.length; i++) {
          const src = srcs[i];
          const say = (t) => {
            btn.textContent = multi ? `(${i + 1}/${srcs.length}) ${t}` : t;
          };
          let r;
          try {
            r = await readSource(src, say);
          } catch (err) {
            if (!multi) return toast(err.message, "bad");
            report.push({ label: src.label, n: 0, errors: [err.message], notes: [] });
            continue;
          }
          let n = 0, d = 0, fg = 0;
          for (const q of r.questions) {
            const key = JSON.stringify([q.text, q.options, q.answer, q.img || "", q.optImg || []]);
            if (seen.has(key)) {
              dup++;
              d++;
              continue;
            }
            seen.add(key);
            if (!q.id || ids.has(q.id)) q.id = uid2("q");
            ids.add(q.id);
            all.push(q);
            n++;
            if (q.img || q.optImg) fg++;
          }
          if (!name && r.name) name = r.name;
          if (!subject && r.subject) subject = r.subject;
          if (r.auto) auto = true;
          report.push({ label: src.label, n, errors: r.errors, notes: d ? [...r.notes, i ? `${d} 題和前面的檔案重複，只留一題` : `檔案裡重複的 ${d} 題只留一題`] : r.notes, figs: fg });
        }
        if (!all.length) {
          const first = report.find((x) => x.errors.length);
          return multi ? modal("沒有匯入任何題目", reportHTML(report), { wide: true }) : toast(first?.errors[0] || "沒有可匯入的題目", "bad");
        }
        if (all.length > 3e3) return toast(`一個題庫最多 3000 題（這次共有 ${all.length} 題），請分成幾個題庫匯入`, "bad");
        if (!name) name = files.length ? files[0].name.replace(/\.[^.]+$/, "") + (multi ? ` 等 ${files.length} 個檔案` : "") : "";
        if (!name) return toast("請輸入題庫名稱", "bad");
        btn.textContent = "儲存題目…";
        await addBank({ name, subject, questions: all });
        const figs = all.filter((q) => q.img || q.optImg).length;
        const head = `<p>「${esc2(name)}」成功匯入 <b>${all.length}</b> 題${figs ? `，其中 ${figs} 題有圖` : ""}${dup ? `；重複的題目 ${dup} 題只留一題` : ""}。</p>
        ${auto ? `<p class="note">技能檢定題庫沒有難度，星級依題目長短自動分：${[1, 2, 3, 4, 5].map((s) => `${s}★ ${all.filter((q) => q.star === s).length}`).join("、")}。</p>` : ""}
        ${figs && auto ? '<p class="note">🖼 PDF 的圖是依位置自動對到題目和選項的，請在「檢視」看一下；對錯的可以按「🖼 圖」換掉。</p>' : ""}`;
        const problems = report.some((x) => x.errors.length || x.notes.length);
        if (multi || problems || figs && auto) modal(report.some((x) => x.errors.length) ? "匯入完成（部分題目未匯入）" : "匯入完成", head + (multi || problems ? reportHTML(report) : ""), { wide: multi });
        else toast(`成功匯入 ${all.length} 題${figs ? `（${figs} 題有圖）` : ""}`, "good");
        form.reset();
        await reload();
      });
    };
    const reportHTML = (report) => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>檔案</th><th>匯入</th><th>說明</th></tr></thead><tbody>
    ${report.map((x) => `<tr><td>${esc2(x.label)}</td><td><b>${x.n}</b> 題${x.figs ? `<small>（${x.figs} 題有圖）</small>` : ""}</td><td>${[...x.notes.map(esc2), ...x.errors.length ? [`有 ${x.errors.length} 筆問題：<ul class="errs">${x.errors.slice(0, 100).map((t) => `<li>${esc2(t)}</li>`).join("")}</ul>`] : []].join("<br>") || "—"}</td></tr>`).join("")}
    </tbody></table></div>`;
    const exportBank = (meta) => {
      const m = modal(`⬇ 匯出「${esc2(meta.name)}」`, `
      <p><b>題庫 JSON</b>：題目、答案、解析和圖全部在一個檔案裡，可以在這個網站（或別的學校）用「匯入題庫」直接匯入。</p>
      <p><b>CSV</b>：可以用 Excel 開來看、修改，再匯入；<b>不含圖</b>，有圖的題目會在「圖」欄註明。</p>
      <div class="row wrap"><button class="btn primary" id="xjson">下載題庫 JSON（含圖）</button><button class="btn ghost" id="xcsv">下載 CSV</button></div>
      <p class="note" id="xprog"></p>`);
      const fileName = (ext) => `${meta.name.replace(/[\\/:*?"<>|#%]/g, "_")}_${stamp()}.${ext}`;
      const prog = m.el.querySelector("#xprog");
      m.el.querySelector("#xcsv").onclick = (e) => busy(e.target, async () => {
        const b = await getBank(meta.id);
        const figNote = (q) => [q.img && "題目有圖", ...(q.optImg || []).map((h, k) => h && `選項${"ABCD"[k]}有圖`)].filter(Boolean).join("、");
        downloadFile(fileName("csv"), toCSV([
          ["題目", "選項A", "選項B", "選項C", "選項D", "答案", "星級", "科目", "解析", "圖"],
          ...b.questions.map((q) => [q.text, ...q.options, "ABCD"[q.answer], q.star, q.subject || "", q.explain || "", figNote(q)])
        ]));
      });
      m.el.querySelector("#xjson").onclick = (e) => busy(e.target, async () => {
        const b = await getBank(meta.id);
        const hs = [...new Set(b.questions.flatMap((q) => [q.img, ...q.optImg || []]).filter(Boolean))];
        const key = new Map(hs.map((h, i) => [h, "圖" + (i + 1)])), images = {};
        for (let i = 0; i < hs.length; i++) {
          prog.textContent = `下載圖片 ${i + 1}/${hs.length}…`;
          const r = await fetch(imgUrl(hs[i]));
          if (!r.ok) throw new Error(`有一張圖讀不到（${r.status}），請稍後再試`);
          images[key.get(hs[i])] = await blobToDataURL(await r.blob());
        }
        prog.textContent = "";
        const out = {
          format: "xueba-bank",
          version: 1,
          "說明": "學霸 XUEBA 題庫檔。在「題庫管理 › 匯入題庫」上傳這個檔案就能匯入（含圖）。完整的格式說明請下載匯入頁的「範例＋格式說明」。",
          name: meta.name,
          subject: b.subject || meta.subject || "",
          exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
          questions: b.questions.map((q) => {
            const x = { text: q.text, options: q.options, answer: "ABCD"[q.answer], star: q.star, subject: q.subject || "", explain: q.explain || "" };
            if (q.img) x.img = key.get(q.img);
            if (q.optImg && q.optImg.some(Boolean)) x.optImg = q.optImg.map((h) => h ? key.get(h) : "");
            return x;
          }),
          images
        };
        downloadFile(fileName("json"), JSON.stringify(out, null, 1), "application/json");
      });
    };
    const openBank = async (meta) => {
      const m = modal(esc2(meta.name), loadingHTML("載入題目…"), { wide: true });
      let b;
      try {
        b = await getBank(meta.id);
      } catch (err) {
        m.el.innerHTML = `<p class="empty">${esc2(err.message)}</p>`;
        return;
      }
      const show = () => {
        const mm = modal(esc2(meta.name), `${mine(meta) ? '<p class="note">按「🖼 圖」可以幫題目或選項加圖、換圖。</p>' : ""}${qTableHTML(b.questions, { del: mine(meta), figs: mine(meta) })}`, { wide: true });
        mm.el.onclick = (ev) => {
          const fq = ev.target.closest("[data-figq]")?.dataset.figq;
          if (fq) return editFigs(meta, b.questions.find((x) => x.id === fq), show);
          const qid = ev.target.closest("[data-delq]")?.dataset.delq;
          if (!qid) return;
          busy(ev.target, async () => {
            await deleteQuestion(meta.id, qid);
            b.questions = b.questions.filter((x) => x.id !== qid);
            ev.target.closest("tr")?.remove();
            meta.count--;
          });
        };
      };
      show();
    };
    const shareBank2 = (b) => {
      const s = sharedOf(b);
      const m = modal(s ? "🔄 更新分享" : "📤 分享到現成練習題庫", `<form id="shf">
      <label>名稱<input name="name" maxlength="60" value="${esc2(s?.name || b.name)}" required></label>
      <label>說明（選填）<input name="note" maxlength="200" value="${esc2(s?.note || "")}" placeholder="例如 115 年度學科試題，含看圖題"></label>
      <p class="note">分享後，<b>所有學校</b>的老師和註冊組都看得到這個題庫的題目和答案，也能加入自己學校使用（學生看不到）。會顯示你的學校和名字。</p>
      ${s ? '<p class="note">更新後會換成這個題庫現在的題目；已經加入的學校，他們的那一份不會改變。</p>' : '<p class="note">之後題目有修改，再按一次「🔄 更新分享」就會換成最新的題目。</p>'}
      <button class="btn primary">${s ? "更新" : "分享"}</button></form>`);
      const f = m.el.querySelector("#shf");
      f.onsubmit = (ev) => {
        ev.preventDefault();
        const d = new FormData(f);
        busy(f.querySelector(".btn.primary"), async () => {
          const r = await shareBank({ bankId: b.id, name: String(d.get("name")).trim(), note: String(d.get("note")).trim() });
          m.close();
          toast(r.updated ? "已更新分享的題目" : "已分享，其他學校現在可以加入這個題庫", "good");
          await reload();
        });
      };
    };
    v.onclick = async (e) => {
      const pk = e.target.closest("[data-lprev]")?.dataset.lprev;
      if (pk) {
        const { preset, lib } = libOf(pk);
        const m = modal(esc2((preset || lib).name), loadingHTML("載入題目…"), { wide: true });
        try {
          const qs = preset ? await presetQuestions(preset) : (await getLibrary(lib.id)).questions;
          m.el.innerHTML = `${preset?.official ? '<p class="note">勞動部技能檢定學科測試試題，題目和答案照官方版本；看圖題的圖從試題 PDF 擷取。</p>' : ""}${qTableHTML(qs)}`;
        } catch (err) {
          m.el.innerHTML = `<p class="empty">${esc2(err.message)}</p>`;
        }
        return;
      }
      const ak = e.target.closest("[data-ladd]")?.dataset.ladd;
      if (ak) {
        const { preset, lib } = libOf(ak);
        const x = preset || lib;
        if (banks.some((b) => b.name === x.name) && !await ask(`全校題庫已經有「${x.name}」，還要再加入一份嗎？`, { ok: "再加入一份" })) return;
        return busy(e.target, async () => {
          if (preset) await addBank({ name: preset.name, subject: preset.subject, questions: await presetQuestions(preset) });
          else await copyLibrary(lib.id);
          toast(`已加入「${x.name}」${x.count} 題`, "good");
          await reload();
        });
      }
      const ui = e.target.closest("[data-unshare]")?.dataset.unshare;
      if (ui !== void 0) {
        const x = library[ui];
        if (!await ask(`取消分享「${x.name}」？其他學校就看不到了（已經加入的學校不受影響）。`, { ok: "取消分享", danger: true })) return;
        return busy(e.target, async () => {
          await unshareLibrary(x.id);
          toast("已取消分享", "good");
          await reload();
        });
      }
      const si = e.target.closest("[data-share]")?.dataset.share;
      if (si !== void 0) return shareBank2(banks[si]);
      const di = e.target.closest("[data-delbank]")?.dataset.delbank;
      if (di !== void 0) {
        const b = banks[di];
        if (!await ask(`確定刪除這個題庫？使用這個題庫的教室將不會再出這個題庫的題目。${sharedOf(b) ? "（已分享到現成練習題庫的那一份會保留，要停止分享請在下面按「取消分享」）" : ""}`, { ok: "刪除", danger: true })) return;
        return busy(e.target, async () => {
          await deleteBank(b.id);
          await reload();
        });
      }
      const xi = e.target.closest("[data-xbank]")?.dataset.xbank;
      if (xi !== void 0) return exportBank(banks[xi]);
      const vi = e.target.closest("[data-vbank]")?.dataset.vbank;
      if (vi !== void 0) return openBank(banks[vi]);
    };
  }
  function showCodes(title, list, schoolCode, schoolName) {
    if (!list.length) return toast("沒有需要發的初始密碼（大家都已經設定自己的密碼）", "good");
    const IMP = "（註冊組匯入的密碼）", pw = (x) => x.imported ? IMP : x.code;
    const m = modal(title, `
    <p class="note">初始密碼只用在第一次登入，登入後系統會要求改成自己的密碼。忘記時請在「帳號管理」重設。</p>
    ${list.some((x) => x.imported) ? '<p class="note">🔑 註冊組匯入的初始密碼只存加密後的結果，系統顯示不出來，請用你匯入時的名單發給學生。</p>' : ""}
    <div class="row wrap"><button class="btn primary" id="cdl">下載 CSV</button><button class="btn ghost" id="cprint">🖨 列印帳號單</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>班級</th><th>姓名</th><th>學校代碼</th><th>帳號</th><th>初始密碼</th></tr></thead><tbody>
    ${list.map((x) => `<tr><td>${esc2(x.className || "")}</td><td>${esc2(x.name)}</td><td><code>${esc2(schoolCode)}</code></td><td><code>${esc2(x.username)}</code></td><td>${x.imported ? '<span class="dim">註冊組匯入的密碼</span>' : `<code>${esc2(x.code)}</code>`}</td></tr>`).join("")}
    </tbody></table></div>`, { wide: true });
    m.el.querySelector("#cdl").onclick = () => downloadFile(`學霸_初始密碼_${stamp()}.csv`, toCSV([["網址", "學校代碼", "班級", "學號", "姓名", "帳號", "初始密碼"], ...list.map((x) => [location.origin, schoolCode, x.className || "", x.studentNo || "", x.name, x.username, pw(x)])]));
    m.el.querySelector("#cprint").onclick = () => {
      const w = window.open("", "_blank");
      if (!w) return toast("瀏覽器擋住了新視窗，請改用「下載 CSV」", "bad");
      w.document.write(`<!doctype html><meta charset="utf-8"><title>學霸 帳號單</title><style>
      body{font-family:"Noto Sans TC",sans-serif;margin:12mm}.g{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
      .s{border:1px dashed #999;border-radius:6px;padding:4mm 5mm;break-inside:avoid;font-size:11pt;line-height:1.7}
      .s b{font-size:13pt}code{font-size:13pt;font-weight:700;letter-spacing:.08em}.u{color:#666;font-size:9pt}</style>
      <div class="g">${list.map((x) => `<div class="s"><b>學霸 XUEBA</b>　${esc2(schoolName || "")}<br>${esc2(x.className || "")} ${esc2(x.name)}<br>
      學校代碼：<code>${esc2(schoolCode)}</code><br>帳號：<code>${esc2(x.username)}</code><br>初始密碼：${x.imported ? esc2(IMP) : `<code>${esc2(x.code)}</code>`}<br><span class="u">${esc2(location.origin)}　第一次登入後請改成自己的密碼</span></div>`).join("")}</div>`);
      w.document.close();
      setTimeout(() => w.print(), 300);
    };
  }
  function viewAdmin(tab) {
    const u = session.get();
    app.innerHTML = `<section class="page"><div id="aview">${loadingHTML()}</div></section>`;
    const v = app.querySelector("#aview");
    page((alive) => ({ grades: adminGrades, accounts: adminAccounts, settings: adminSettings, data: adminData }[tab] || adminGrades)(v, u, alive));
  }
  async function adminGrades(v, u, alive = () => true) {
    const cls = await classes();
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
        <div class="row wrap"><select id="gcls"><option value="">選擇班級</option>${cls.map((c) => `<option>${esc2(c)}</option>`).join("")}</select>
        <input class="search sm" id="sq" placeholder="🔍 輸入學號查詢"></div></div>
      <p class="note">🔒 學生只看得到等級（Lv.1～10），看不到下面的分數和內部數值。數值用的科目在「⚙ 數值設定」更改。</p>
      <div class="tbl-wrap"><table class="tbl" id="stbl"></table></div>
    </div>
  </div>`;
    const tbl = v.querySelector("#stbl");
    let seq = 0;
    const load = async () => {
      const my = ++seq;
      const no = v.querySelector("#sq").value.trim(), c = v.querySelector("#gcls").value;
      if (!no && !c) {
        tbl.innerHTML = `<tbody><tr><td class="empty">${cls.length ? "請選擇班級或輸入學號" : "還沒有成績資料，請先匯入"}</td></tr></tbody>`;
        return;
      }
      tbl.innerHTML = '<tbody><tr><td class="empty">載入中…</td></tr></tbody>';
      let rows;
      try {
        rows = await listStudents(no ? { no } : { className: c });
      } catch (e) {
        tbl.innerHTML = `<tbody><tr><td class="empty">${esc2(e.message)}</td></tr></tbody>`;
        return;
      }
      if (my !== seq) return;
      const subs = [...new Set(rows.flatMap((x) => Object.keys(x.scores || {})))];
      const cols = 6 + subs.length;
      tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>班級</th>${subs.map((k) => `<th>${esc2(k)}</th>`).join("")}<th class="hp">血量</th><th class="atk">攻擊</th><th class="def">防禦</th></tr></thead><tbody>
    ${rows.map((x) => `<tr><td>${esc2(x.studentNo)}</td><td>${esc2(x.name)}${x.fallback.length ? ` <small class="warn-t" title="指定的科目沒有分數，改用所有科目的平均">⚠ ${esc2(x.fallback.join("、"))}用全部科目</small>` : ""}</td><td>${esc2(x.className)}</td>
      ${subs.map((k) => `<td>${x.scores[k] ?? '<span class="dim">—</span>'}</td>`).join("")}
      <td class="hp">${x.hp.toLocaleString()} <small>平均 ${x.hpAvg}・Lv.${x.hpLv}</small></td><td class="atk">${x.atk} <small>Lv.${x.atkLv}</small></td><td class="def">${x.def} <small>平均 ${x.defAvg}・Lv.${x.defLv}</small></td></tr>`).join("") || `<tr><td colspan="${cols}" class="empty">沒有符合的學生</td></tr>`}</tbody>`;
    };
    await load();
    let t = null;
    v.querySelector("#gcls").onchange = () => {
      v.querySelector("#sq").value = "";
      load();
    };
    v.querySelector("#sq").oninput = () => {
      clearTimeout(t);
      t = setTimeout(load, 500);
    };
    v.querySelector("#gform").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const file = f.get("file");
      const text = file && file.size ? await readFile(file) : f.get("paste");
      if (!String(text || "").trim()) return toast("請上傳檔案或貼上內容", "bad");
      const { records, errors } = parseGrades(text);
      if (!records.length) return toast(errors[0] || "沒有可匯入的資料", "bad");
      const prog = v.querySelector("#gprog");
      busy(e.target.querySelector("button"), async () => {
        const r = await importGrades(records, (n, tot) => {
          prog.textContent = `上傳中… ${n} / ${tot}`;
        });
        prog.textContent = "";
        const errs = [...errors, ...r.errors];
        await adminGrades(v, u);
        if (r.created.length) showCodes(`已匯入 ${r.saved} 人，新建 ${r.created.length} 個學生帳號`, r.created, u.schoolId, u.schoolName);
        if (errs.length) modal("匯入結果", `<p>已匯入 ${r.saved} 人${r.created.length ? `（新帳號的初始密碼可以在「帳號管理」再下載）` : ""}。以下資料未匯入：</p><ul class="errs">${errs.map((x) => `<li>${esc2(x)}</li>`).join("")}</ul>`);
        else if (!r.created.length) toast(`已更新 ${r.saved} 人的成績`, "good");
      });
    };
  }
  function accountActions(a) {
    return `<div class="row wrap acts">
    <button class="btn ghost sm" data-act="edit" data-id="${esc2(a.id)}">編輯</button>
    <button class="btn ghost sm" data-act="reset" data-id="${esc2(a.id)}">重設密碼</button>
    ${a.role === "student" && a.nickname ? `<button class="btn ghost sm" data-act="nick" data-id="${esc2(a.id)}">清除暱稱</button>` : ""}
    <button class="btn ghost sm" data-act="${a.disabled ? "enable" : "disable"}" data-id="${esc2(a.id)}">${a.disabled ? "啟用" : "停用"}</button>
    <button class="btn ghost sm danger-t" data-act="del" data-id="${esc2(a.id)}">刪除</button></div>`;
  }
  var statusHTML = (a) => a.disabled ? '<span class="tag bad">已停用</span>' : a.hasPassword ? '<span class="tag ok">已設密碼</span>' : a.importedPass ? '<span class="tag">匯入密碼・尚未改密碼</span>' : a.email && a.lastLoginAt ? '<span class="tag ok">Gmail 登入</span>' : '<span class="tag">尚未登入</span>';
  function bindAccountActions(root, list, reload, schoolCode) {
    root.onclick = async (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const a = list().find((x) => x.id === b.dataset.id);
      if (!a) return;
      const act = b.dataset.act;
      if (act === "reset") {
        if (!await ask(`重設「${a.name}」的密碼？舊密碼會失效，所有裝置會被登出。`, { ok: "重設" })) return;
        return busy(b, async () => {
          const r = await resetAccount(a.id);
          showCodes("新的初始密碼", [{ ...a, code: r.code }], schoolCode || a.schoolId);
          reload();
        });
      }
      if (act === "nick") return busy(b, async () => {
        await updateAccount(a.id, { clearNickname: true });
        toast("已清除暱稱", "good");
        reload();
      });
      if (act === "disable" || act === "enable") {
        if (act === "disable" && !await ask(`停用「${a.name}」？停用後不能登入，資料會保留。`, { ok: "停用", danger: true })) return;
        return busy(b, async () => {
          await updateAccount(a.id, { disabled: act === "disable" });
          reload();
        });
      }
      if (act === "del") {
        if (!await ask(`刪除「${a.name}」的帳號？${a.role === "student" ? "這位學生的成績也會一起刪除（作答紀錄保留）。" : ""}這個動作無法復原。`, { ok: "刪除", danger: true })) return;
        return busy(b, async () => {
          await deleteAccount(a.id);
          toast("已刪除", "good");
          reload();
        });
      }
      if (act === "edit") {
        const m = modal(`編輯「${esc2(a.name)}」`, `<form id="ed">
        <label>姓名<input name="name" required value="${esc2(a.name)}"></label>
        <label>Gmail（可以用 Gmail 登入；留空表示不綁定）<input name="email" type="email" value="${esc2(a.email)}" placeholder="例如 someone@gmail.com"></label>
        <button class="btn primary">儲存</button></form>`);
        const f = m.el.querySelector("#ed");
        f.onsubmit = (ev) => {
          ev.preventDefault();
          const fd = new FormData(f);
          busy(f.querySelector("button"), async () => {
            await updateAccount(a.id, { name: fd.get("name"), email: fd.get("email") });
            m.close();
            toast("已儲存", "good");
            reload();
          });
        };
      }
    };
  }
  function importPasswordsDialog(done) {
    const m = modal("🔑 匯入學生初始密碼", `<form id="pform">
    <p class="note">需要兩欄：<b>學號</b>、<b>初始密碼</b>（例如生日 <code>950312</code>）。學生要先在「成績匯入」建立帳號。</p>
    <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
    <label>或從 Excel 複製貼上（含標題列）<textarea name="paste" rows="6" placeholder="學號　初始密碼"></textarea></label>
    <label class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" name="overwrite" style="width:auto;margin-top:4px"> <span>已經改過自己密碼的學生也換成這組密碼（他們的舊密碼會失效、所有裝置會被登出）</span></label>
    <div class="row wrap"><button class="btn primary">匯入</button><button type="button" class="btn ghost" id="psample">下載範例檔</button></div>
    <p class="note">密碼至少 6 個字，不能和學號一樣。密碼會在這台電腦先加密才上傳，系統之後也顯示不出來，請自己保留名單。</p>
    <p class="note">學生用這組密碼第一次登入後，系統一樣會要求改成自己的密碼。忘記時用「重設密碼」會改回系統產生的初始密碼。</p>
    <div id="pprog" class="note"></div></form>`);
    const f = m.el.querySelector("#pform");
    m.el.querySelector("#psample").onclick = () => downloadFile("學霸_初始密碼範例.csv", toCSV([["學號", "姓名", "初始密碼"], ["11201", "陳冠宇", "950312"], ["11202", "林欣妤", "951105"]]));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f), file = fd.get("file");
      const text = file && file.size ? await readFile(file) : fd.get("paste");
      if (!String(text || "").trim()) return toast("請上傳檔案或貼上內容", "bad");
      const { records, errors } = parsePasswords(text);
      if (!records.length) return toast(errors[0] || "沒有可匯入的資料", "bad");
      const overwrite = !!fd.get("overwrite");
      if (overwrite && !await ask(`確定要連已經改過密碼的學生也一起換掉？他們會被登出，要用這組密碼重新登入。`, { ok: "確定", danger: true })) return;
      const prog = m.el.querySelector("#pprog");
      busy(f.querySelector("button"), async () => {
        const r = await importInitPasswords(records, overwrite, (n, tot, what) => {
          prog.textContent = `${what}… ${n} / ${tot}`;
        });
        const errs = [...errors, ...r.errors];
        m.close();
        done && done();
        const skip = r.skipped.length ? `<p>${r.skipped.length} 位學生已經改過自己的密碼，沒有更換：${esc2(r.skipped.slice(0, 30).join("、"))}${r.skipped.length > 30 ? " …" : ""}</p>` : "";
        if (errs.length || skip) modal("匯入結果", `<p>已設定 ${r.saved} 位學生的初始密碼。</p>${skip}${errs.length ? `<p>以下資料未匯入：</p><ul class="errs">${errs.map((x) => `<li>${esc2(x)}</li>`).join("")}</ul>` : ""}`);
        else toast(`已設定 ${r.saved} 位學生的初始密碼`, "good");
      });
    };
  }
  function importTeachersDialog(u, done) {
    const m = modal("📥 匯入老師帳號／初始密碼", `<form id="tiform">
    <p class="note">欄位：<b>帳號</b>（必要，小寫英文、數字）、<b>姓名</b>（新老師必要）、<b>Gmail</b>（選填）、<b>初始密碼</b>（選填）。</p>
    <p class="note">・新的帳號會建立老師帳號；初始密碼空白時，由系統產生，匯入後可以下載或列印帳號單。<br>・已經有的帳號會更新姓名、Gmail；有填初始密碼就換成這組密碼。<br>・只要幫老師設定初始密碼，填「帳號、初始密碼」兩欄就可以。</p>
    <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
    <label>或從 Excel 複製貼上（含標題列）<textarea name="paste" rows="6" placeholder="帳號　姓名　Gmail　初始密碼"></textarea></label>
    <label class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" name="overwrite" style="width:auto;margin-top:4px"> <span>已經改過自己密碼的老師也換成匯入的初始密碼（他們的舊密碼會失效、所有裝置會被登出）</span></label>
    <div class="row wrap"><button class="btn primary">匯入</button><button type="button" class="btn ghost" id="tisample">下載範例檔</button></div>
    <p class="note">密碼至少 6 個字，不能和帳號一樣。密碼會在這台電腦先加密才上傳，系統之後也顯示不出來，請自己保留名單。老師用初始密碼第一次登入後，系統會要求改成自己的密碼。</p>
    <div id="tiprog" class="note"></div></form>`);
    const f = m.el.querySelector("#tiform");
    m.el.querySelector("#tisample").onclick = () => downloadFile("學霸_老師帳號範例.csv", toCSV([["帳號", "姓名", "Gmail", "初始密碼"], ["wang", "王小明", "wang@gmail.com", "Wang2026"], ["lin", "林美華", "", "lin-0312"], ["chen", "陳志強", "", ""]]));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f), file = fd.get("file");
      const text = file && file.size ? await readFile(file) : fd.get("paste");
      if (!String(text || "").trim()) return toast("請上傳檔案或貼上內容", "bad");
      const { records, errors } = parseTeachers(text);
      if (!records.length) return toast(errors[0] || "沒有可匯入的資料", "bad");
      const overwrite = !!fd.get("overwrite");
      if (overwrite && !await ask("確定要連已經改過密碼的老師也一起換掉？他們會被登出，要用新的初始密碼重新登入。", { ok: "確定", danger: true })) return;
      const prog = m.el.querySelector("#tiprog");
      busy(f.querySelector("button"), async () => {
        const r = await importTeachers(records, overwrite, (n, tot, what) => {
          prog.textContent = `${what}… ${n} / ${tot}`;
        });
        const errs = [...errors, ...r.errors];
        m.close();
        await done();
        const sum = [r.created.length && `新增 ${r.created.length} 位老師`, r.updated && `更新 ${r.updated} 位老師的資料`, r.passSet && `設定 ${r.passSet} 位老師的初始密碼`].filter(Boolean).join("、") || "沒有資料需要變更";
        const withCode = r.created.filter((x) => !x.imported);
        if (withCode.length) showCodes(`${sum}；以下是系統產生的初始密碼`, withCode, u.schoolId, u.schoolName);
        const skip = r.skipped.length ? `<p>${r.skipped.length} 位老師已經改過自己的密碼，沒有更換：${esc2(r.skipped.slice(0, 30).join("、"))}${r.skipped.length > 30 ? " …" : ""}</p>` : "";
        const more = `${skip}${errs.length ? `<p>以下資料未匯入：</p><ul class="errs">${errs.map((x) => `<li>${esc2(x)}</li>`).join("")}</ul>` : ""}`;
        if (withCode.length) {
          if (more) document.querySelector("#modal-root .m-body")?.insertAdjacentHTML("afterbegin", `<div class="panel warnbox">${more}</div>`);
        } else if (more) modal("匯入結果", `<p>${sum}。</p>${more}`);
        else toast(sum, "good");
      });
    };
  }
  async function adminAccounts(v, u, alive = () => true) {
    const cls = await classes();
    if (!alive()) return;
    v.innerHTML = `
  <div class="page-tabs sub"><button class="on" data-sub="teacher">👩‍🏫 老師</button><button data-sub="student">🎓 學生</button></div>
  <div id="accv"></div>`;
    const box = v.querySelector("#accv");
    const show = (sub) => {
      v.querySelectorAll("[data-sub]").forEach((b) => b.classList.toggle("on", b.dataset.sub === sub));
      (sub === "student" ? studentsPane : teachersPane)();
    };
    v.querySelectorAll("[data-sub]").forEach((b) => b.onclick = () => show(b.dataset.sub));
    async function teachersPane() {
      box.innerHTML = loadingHTML();
      const list = await listAccounts({ role: "teacher" });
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
        ${list.map((a) => `<tr><td><code>${esc2(a.username)}</code></td><td>${esc2(a.name)}</td><td>${esc2(a.email || "—")}</td><td>${statusHTML(a)}</td><td>${fmtTime(a.lastLoginAt)}</td><td>${accountActions(a)}</td></tr>`).join("") || '<tr><td colspan="6" class="empty">還沒有老師帳號</td></tr>'}
        </tbody></table></div></div>
    </div>`;
      const f = box.querySelector("#tform");
      f.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        busy(f.querySelector("button"), async () => {
          const a = await addTeacher({ username: String(fd.get("username")).trim(), name: fd.get("name"), email: fd.get("email") });
          await teachersPane();
          showCodes("老師帳號已建立", [a], u.schoolId, u.schoolName);
        });
      };
      box.querySelector("#timport").onclick = () => importTeachersDialog(u, teachersPane);
      box.querySelector("#tcodes").onclick = (e) => busy(e.target, async () => showCodes("未登入老師的初始密碼", await initialCodes({}), u.schoolId, u.schoolName));
      bindAccountActions(box.querySelector(".tbl"), () => list, teachersPane, u.schoolId);
    }
    async function studentsPane() {
      box.innerHTML = `
    <div class="panel">
      <div class="sec-head"><h2>🎓 學生帳號</h2>
        <div class="row wrap"><select id="acls"><option value="">全校學生</option>${cls.map((c) => `<option>${esc2(c)}</option>`).join("")}</select>
          <input class="search sm" id="ano" placeholder="🔍 輸入學號查詢">
          <button class="btn ghost sm" id="scodes" disabled>下載／列印本班初始密碼</button>
          <button class="btn ghost sm" id="spass">🔑 匯入初始密碼</button></div></div>
      <p class="note">學生帳號在「成績匯入」時自動建立（帳號 = 學號）。刪除學生帳號會一起刪除成績。</p>
      <p class="note" id="scount"></p>
      <div class="tbl-wrap"><table class="tbl" id="atbl"></table></div>
    </div>`;
      let list = [], seq = 0;
      const tbl = box.querySelector("#atbl");
      const load = async () => {
        const my = ++seq;
        const no = box.querySelector("#ano").value.trim(), c = box.querySelector("#acls").value;
        box.querySelector("#scodes").disabled = !c;
        tbl.innerHTML = '<tbody><tr><td class="empty">載入中…</td></tr></tbody>';
        try {
          list = await listAccounts(no ? { role: "student", no } : c ? { role: "student", className: c } : { role: "student" });
        } catch (e) {
          tbl.innerHTML = `<tbody><tr><td class="empty">${esc2(e.message)}</td></tr></tbody>`;
          return;
        }
        if (my !== seq) return;
        tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>暱稱</th><th>班級</th><th>Gmail</th><th>狀態</th><th>最後登入</th><th></th></tr></thead><tbody>
      ${list.map((a) => `<tr><td>${esc2(a.studentNo)}</td><td><div class="who">${avatarHTML(a.name, "xs", a.photo)}${esc2(a.name)}</div></td><td>${esc2(a.nickname || "—")}</td><td>${esc2(a.className)}</td><td>${esc2(a.email || "—")}</td><td>${statusHTML(a)}</td><td>${fmtTime(a.lastLoginAt)}</td><td>${accountActions(a)}</td></tr>`).join("") || '<tr><td colspan="8" class="empty">沒有符合的學生</td></tr>'}</tbody>`;
        box.querySelector("#scount").textContent = list.length ? `共 ${list.length} 位學生` : "";
      };
      let t = null;
      box.querySelector("#acls").onchange = () => {
        box.querySelector("#ano").value = "";
        load();
      };
      box.querySelector("#ano").oninput = () => {
        clearTimeout(t);
        t = setTimeout(load, 500);
      };
      box.querySelector("#scodes").onclick = (e) => busy(e.target, async () => showCodes(`${box.querySelector("#acls").value} 初始密碼（尚未改密碼的學生）`, await initialCodes({ className: box.querySelector("#acls").value }), u.schoolId, u.schoolName));
      box.querySelector("#spass").onclick = () => importPasswordsDialog(load);
      bindAccountActions(tbl, () => list, load, u.schoolId);
      await load();
    }
    await teachersPane();
  }
  var normSubj = (x) => {
    const k = String(x ?? "").replace(/[\s　()（）［］\[\]]/g, "").trim();
    return /^國語文?$/.test(k) ? "國文" : /^英語文?$/.test(k) ? "英文" : k;
  };
  function subjectUniverse(s, extra = []) {
    const seen = /* @__PURE__ */ new Set(), out = [];
    for (const x of [...s.subjects || [], "國文", "英文", "數學", ...s.atkSubjects || [], ...s.defSubjects || [], ...s.hpSubjects || [], ...extra]) {
      const k = String(x || "").trim(), n = normSubj(k);
      if (!k || seen.has(n)) continue;
      seen.add(n);
      out.push(k);
    }
    return out;
  }
  function subjectPickerHTML(all, f) {
    const group = (key, title, note) => `<div class="subj-group" data-key="${key}"><div class="field-label">${title}</div>
    <div class="subj-pick">${all.map((k) => `<label class="chip-check"><input type="checkbox" name="${key}" value="${esc2(k)}" ${(f[key] || []).some((x) => normSubj(x) === normSubj(k)) ? "checked" : ""}><span>${esc2(k)}</span></label>`).join("")}</div>
    ${note ? `<p class="note">${note}</p>` : ""}</div>`;
    return `${group("atkSubjects", "⚔ 攻擊力 = 勾選科目的平均")}
    ${group("defSubjects", "🛡 防禦力 = 勾選科目的平均 × 防禦倍數")}
    ${group("hpSubjects", "❤ 血量 = 勾選科目的平均 × 血量倍數", "血量都不勾 = 用學生<b>所有有分數的科目</b>（預設）。")}
    <div class="row wrap add-subj"><input class="sm" placeholder="還沒匯入過的科目，例如 物理" maxlength="20"><button type="button" class="btn ghost sm">＋ 加入科目</button></div>
    <p class="note">平均只算學生<b>有分數</b>的科目：勾幾科、他有幾科有分數就除以幾。勾選的科目學生都沒有分數時，改用他所有科目的平均。</p>`;
  }
  function bindSubjectPicker(root) {
    const add = root.querySelector(".add-subj");
    if (!add) return;
    add.querySelector("button").onclick = () => {
      const inp = add.querySelector("input"), k = inp.value.trim().slice(0, 20);
      if (!k) return;
      root.querySelectorAll(".subj-group").forEach((g) => {
        if ([...g.querySelectorAll("input")].some((x) => normSubj(x.value) === normSubj(k))) return;
        const l = document.createElement("label");
        l.className = "chip-check";
        l.innerHTML = `<input type="checkbox" name="${g.dataset.key}" value="${esc2(k)}"><span>${esc2(k)}</span>`;
        g.querySelector(".subj-pick").appendChild(l);
      });
      inp.value = "";
    };
  }
  var pickedSubjects = (root, key) => [...root.querySelectorAll(`input[name="${key}"]:checked`)].map((x) => x.value);
  async function adminSettings(v, u, alive = () => true) {
    const s = await settings(true);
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
    const f = v.querySelector("#sform");
    bindSubjectPicker(f);
    f.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(f), n = (k) => Number(fd.get(k));
      const ns = {
        hpMul: n("hpMul"),
        defMul: n("defMul"),
        handSize: n("handSize"),
        handMin: n("handMin"),
        handMax: n("handMax"),
        turnSeconds: n("turnSeconds"),
        lastCallSeconds: n("lastCallSeconds"),
        revealSeconds: n("revealSeconds"),
        atkSubjects: pickedSubjects(f, "atkSubjects"),
        defSubjects: pickedSubjects(f, "defSubjects"),
        hpSubjects: pickedSubjects(f, "hpSubjects"),
        subjects: subjectUniverse(s, [...f.querySelectorAll('.subj-group[data-key="atkSubjects"] input')].map((x) => x.value))
      };
      if (!ns.atkSubjects.length) return toast("請至少勾選一個攻擊力科目", "bad");
      if (!ns.defSubjects.length) return toast("請至少勾選一個防禦力科目", "bad");
      if (ns.handMin > ns.handSize || ns.handSize > ns.handMax) return toast("需符合：最少 ≤ 預設 ≤ 最多", "bad");
      busy(f.querySelector(".btn.primary"), async () => {
        await saveSettings(ns);
        toast("已儲存", "good");
      });
    };
    v.querySelector("#sreset").onclick = (e) => busy(e.target, async () => {
      await saveSettings(await defaultSettings());
      toast("已恢復預設", "good");
      await adminSettings(v, u);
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
    v.querySelector("#exp").onclick = (e) => busy(e.target, async () => downloadFile(`xueba-backup-${stamp()}.json`, JSON.stringify(await exportCloud(false), null, 1), "application/json"));
    v.querySelector("#expb").onclick = (e) => busy(e.target, async () => downloadFile(`xueba-backup-with-battles-${stamp()}.json`, JSON.stringify(await exportCloud(true), null, 1), "application/json"));
  }
  function viewSuper() {
    app.innerHTML = loadingHTML();
    page(async (alive) => {
      const schools = await listSchools();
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
          <div class="school-list">${schools.map((s) => `
            <div class="school ${s.disabled ? "off" : ""}">
              <div class="sec-head"><div><b>${esc2(s.name)}</b> <code>${esc2(s.code)}</code> ${s.disabled ? '<span class="tag bad">已停用</span>' : ""}</div>
                <div class="row wrap"><button class="btn ghost sm" data-sact="rename" data-code="${esc2(s.code)}">改名</button>
                <button class="btn ghost sm" data-sact="addreg" data-code="${esc2(s.code)}">＋ 註冊組帳號</button>
                <button class="btn ghost sm" data-sact="${s.disabled ? "enable" : "disable"}" data-code="${esc2(s.code)}">${s.disabled ? "啟用學校" : "停用學校"}</button></div></div>
              <div class="tbl-wrap"><table class="tbl"><tbody>${s.registrars.map((a) => `<tr><td><code>${esc2(a.username)}</code></td><td>${esc2(a.name)}</td><td>${esc2(a.email || "")}</td><td>${statusHTML(a)}</td><td>${fmtTime(a.lastLoginAt)}</td><td>${accountActions(a)}</td></tr>`).join("") || '<tr><td class="empty">還沒有註冊組帳號</td></tr>'}</tbody></table></div>
            </div>`).join("") || '<p class="empty">還沒有學校</p>'}</div>
        </div>
      </div>
    </section>`;
      const f = app.querySelector("#newschool");
      f.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        const o = Object.fromEntries(["code", "name", "regUsername", "regName", "regEmail"].map((k) => [k, String(fd.get(k) || "").trim()]));
        busy(f.querySelector("button"), async () => {
          const r = await addSchool(o);
          viewSuper();
          if (r.registrar) showCodes(`「${o.name}」已建立，註冊組帳號如下`, [r.registrar], o.code.toLowerCase(), o.name);
        });
      };
      usageAlert(app.querySelector("#usage-alert"));
      const allRegs = schools.flatMap((s) => s.registrars);
      bindAccountActions(app.querySelector(".school-list"), () => allRegs, viewSuper);
      app.querySelector(".school-list").addEventListener("click", async (e) => {
        const b = e.target.closest("[data-sact]");
        if (!b) return;
        const s = schools.find((x) => x.code === b.dataset.code);
        const act = b.dataset.sact;
        if (act === "disable" || act === "enable") {
          if (act === "disable" && !await ask(`停用「${s.name}」？該校所有帳號都不能登入，資料會保留。`, { ok: "停用", danger: true })) return;
          return busy(b, async () => {
            await updateSchool(s.code, { disabled: act === "disable" });
            viewSuper();
          });
        }
        if (act === "rename") {
          const m = modal("學校改名", `<form id="rn"><label>學校名稱<input name="name" required value="${esc2(s.name)}"></label><button class="btn primary">儲存</button></form>`);
          const rf = m.el.querySelector("#rn");
          rf.onsubmit = (ev) => {
            ev.preventDefault();
            busy(rf.querySelector("button"), async () => {
              await updateSchool(s.code, { name: new FormData(rf).get("name") });
              m.close();
              viewSuper();
            });
          };
        }
        if (act === "addreg") {
          const m = modal(`新增「${esc2(s.name)}」註冊組帳號`, `<form id="ar">
          <label>帳號<input name="username" required autocapitalize="off" spellcheck="false"></label>
          <label>姓名<input name="name" required></label>
          <label>Gmail（選填）<input name="email" type="email"></label>
          <button class="btn primary">新增</button></form>`);
          const af = m.el.querySelector("#ar");
          af.onsubmit = (ev) => {
            ev.preventDefault();
            const fd = new FormData(af);
            busy(af.querySelector("button"), async () => {
              const a = await addRegistrar(s.code, { username: String(fd.get("username")).trim(), name: fd.get("name"), email: fd.get("email") });
              m.close();
              viewSuper();
              showCodes("註冊組帳號已建立", [a], s.code, s.name);
            });
          };
        }
      });
    });
  }
  var fmtNum = (n) => n == null ? "—" : Math.round(n).toLocaleString("zh-TW");
  var fmtBytes = (n) => n == null ? "—" : n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : (n / 1e3).toFixed(0) + " KB";
  var fmtUsed = (it, v) => v == null ? "—" : it.unit === "bytes" ? fmtBytes(v) : fmtNum(v) + " " + it.unit;
  var LEVEL = { ok: ["ok", "正常"], warn: ["warn", "注意"], bad: ["bad", "快到上限"], unknown: ["", "沒有資料"] };
  var COL_NAME = { battles: "對戰紀錄", logs: "登入／進教室紀錄", sessions: "登入憑證", images: "題目的圖", bankSecrets: "題庫題目", banks: "題庫摘要", librarySecrets: "分享題庫題目", library: "分享題庫摘要", accounts: "帳號", grades: "成績", studentStats: "學生累計成績", mastery: "熟練度", rooms: "教室", schools: "學校", logins: "登入名稱", emails: "Gmail 綁定", settings: "設定" };
  function usageWarnings(u) {
    const out = u.items.filter((x) => x.level === "warn" || x.level === "bad").map((x) => ({ level: x.level, text: `${x.label}已用 ${x.pct}%${x.soft ? "（超過內含量會開始計費）" : ""}` }));
    const d = u.forecast?.daysLeft;
    if (d != null && d < 60) out.push({ level: d < 14 ? "bad" : "warn", text: `照最近的成長速度，資料庫大約 ${d} 天後會滿` });
    const at = u.snapshot?.at;
    if (!at || Date.now() - at > 2 * 864e5) out.push({ level: "warn", text: at ? "每天的自動清理已經超過兩天沒有執行" : "還沒有執行過自動清理（部署後第一個凌晨會自動執行，也可以到「用量」頁按「立即清理」）" });
    return out;
  }
  async function usageAlert(box) {
    try {
      const u = await opsUsage();
      const w = usageWarnings(u);
      if (!w.length || !box.isConnected) return;
      const bad = w.some((x) => x.level === "bad");
      box.innerHTML = `<div class="usage-banner ${bad ? "bad" : "warn"}"><b>${bad ? "⚠ 用量快到上限" : "⚠ 用量提醒"}</b><ul>${w.map((x) => `<li>${esc2(x.text)}</li>`).join("")}</ul><a class="btn ghost sm" href="#/usage">查看用量</a></div>`;
    } catch {
    }
  }
  function viewUsage() {
    app.innerHTML = loadingHTML("向 Cloudflare 查詢用量…");
    page(async (alive) => {
      const u = await opsUsage();
      if (!alive()) return;
      const snap = u.snapshot, cf = u.cf, w = usageWarnings(u);
      const daily = u.period === "day";
      const bar = (x) => x.pct == null ? '<div class="ubar"><i style="width:0"></i></div>' : `<div class="ubar ${x.level}"><i style="width:${Math.min(100, x.pct)}%"></i></div>`;
      const cols = snap ? Object.entries(snap.cols || {}).sort((a, b) => b[1].bytes - a[1].bytes) : [];
      const lc = snap?.lastCleanup;
      const f = u.forecast || {};
      app.innerHTML = `
    <section class="page">
      ${w.length ? `<div class="usage-banner ${w.some((x) => x.level === "bad") ? "bad" : "warn"}"><b>需要注意</b><ul>${w.map((x) => `<li>${esc2(x.text)}</li>`).join("")}</ul></div>` : '<div class="usage-banner ok"><b>✓ 目前各項用量都正常</b></div>'}
      <div class="panel">
        <div class="sec-head"><h2>📈 Cloudflare 用量（${esc2(u.plans[u.cfg.plan])}，${daily ? "今天" : "這個月"}）</h2><button class="btn ghost sm" id="u-reload">重新整理</button></div>
        <p class="note">${daily ? "免費方案的每日額度在台灣時間每天早上 8 點重置。用完之後，當天剩下的時間網站會連不上資料庫。" : "付費方案沒有每日上限；超過每月內含量的部分，Cloudflare 會向綁定的付款方式按用量收費。"}70% 以上顯示「注意」，90% 以上顯示「快到上限」。</p>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>項目</th><th>已使用</th><th>${daily ? "每日上限" : "上限／每月內含量"}</th><th style="min-width:140px">比例</th><th>狀態</th></tr></thead><tbody>
        ${u.items.map((x) => `<tr><td>${esc2(x.label)}${x.note ? `<div class="note">${esc2(x.note)}</div>` : ""}</td><td>${fmtUsed(x, x.used)}</td><td>${fmtUsed(x, x.limit)}${x.soft ? '<div class="note">內含量</div>' : ""}</td><td>${bar(x)}${x.pct == null ? "" : `<small>${x.pct}%</small>`}</td><td><span class="tag ${LEVEL[x.level][0]}">${LEVEL[x.level][1]}</span></td></tr>`).join("")}
        </tbody></table></div>
        ${!cf.configured ? `<p class="note">目前只看得到資料庫大小。要看每天的讀寫量和請求數，請在 Cloudflare 網頁（Workers & Pages › xueba › 設定 › 變數和機密）加上變數 <code>CF_ACCOUNT_ID</code>（帳戶 ID）和秘密 <code>CF_API_TOKEN</code>（API 權杖，權限只要「帳戶分析：讀取」）。步驟見架設說明。</p>` : ""}
        ${cf.configured && Object.keys(cf.errors || {}).length ? `<p class="note">有些項目查不到：${Object.values(cf.errors).map(esc2).join("；")}。請確認 API 權杖有「帳戶分析：讀取」權限、帳戶 ID 正確。</p>` : ""}
        ${f.perDay != null ? `<p class="note">最近資料庫每天大約${f.perDay >= 0 ? "增加" : "減少"} ${fmtBytes(Math.abs(f.perDay))}${f.daysLeft != null ? `，照這個速度大約 <b>${f.daysLeft} 天</b>後會到上限` : ""}。</p>` : ""}
      </div>
      <div class="room-grid">
        <form class="panel" id="ops">
          <h2>⚙ 方案與自動清理</h2>
          <label>目前的 Cloudflare 方案（用來判斷上限）<select name="plan">${Object.entries(u.plans).map(([k, v]) => `<option value="${k}" ${k === u.cfg.plan ? "selected" : ""}>${esc2(v)}</option>`).join("")}</select></label>
          <label>對戰紀錄保存天數（30～730）<input name="battleDays" type="number" min="30" max="730" value="${u.cfg.battleDays}"></label>
          <label>登入、進教室紀錄保存天數（30～730）<input name="logDays" type="number" min="30" max="730" value="${u.cfg.logDays}"></label>
          <button class="btn primary">儲存</button>
          <p class="note">每天台灣時間凌晨 3:17 自動清掉超過保存天數的紀錄，還有過期的登入憑證。學生的累計成績和題目熟練度另外存，不會被清掉；學習分析只看得到保存天數以內的對戰明細。<br>為了不一次用掉太多寫入額度，每天每種紀錄最多清 1,000 筆，舊資料很多時會分幾天清完。清掉後空出來的空間會先拿來放新資料，資料庫大小不一定馬上變小，但不會再一直長大。</p>
        </form>
        <div class="panel">
          <div class="sec-head"><h2>🧹 資料庫內容</h2><button class="btn ghost sm" id="u-clean">立即清理並重新計算</button></div>
          <p class="note">${snap ? `上次計算：${fmtTime(snap.at)}　資料庫大小：<b>${fmtBytes(snap.dbBytes)}</b>` : "還沒有計算過。部署後第一個凌晨會自動執行，也可以按右上角的按鈕。"}</p>
          ${lc ? `<p class="note">上次清理：${fmtTime(lc.at)}，清掉對戰紀錄 ${fmtNum(lc.battles)} 筆、登入／進教室紀錄 ${fmtNum(lc.logs)} 筆、過期登入 ${fmtNum(lc.sessions)} 筆${lc.more ? "（還有舊資料，明天會繼續清）" : ""}。</p>` : ""}
          ${cols.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>資料</th><th>筆數</th><th>大小</th></tr></thead><tbody>${cols.map(([k, v]) => `<tr><td>${esc2(COL_NAME[k] || k)}</td><td>${fmtNum(v.n)}</td><td>${fmtBytes(v.bytes)}</td></tr>`).join("")}</tbody></table></div>` : ""}
        </div>
      </div>
    </section>`;
      app.querySelector("#u-reload").onclick = () => viewUsage();
      const of = app.querySelector("#ops");
      of.onsubmit = (e) => {
        e.preventDefault();
        const fd = new FormData(of);
        busy(of.querySelector("button"), async () => {
          await saveOps({ plan: fd.get("plan"), battleDays: Number(fd.get("battleDays")), logDays: Number(fd.get("logDays")) });
          toast("已儲存", "good");
          viewUsage();
        });
      };
      app.querySelector("#u-clean").onclick = async (e) => {
        if (!await ask(`現在清掉超過保存天數的紀錄（對戰 ${u.cfg.battleDays} 天、登入 ${u.cfg.logDays} 天）並重新計算資料庫大小？清掉的紀錄無法復原。`, { ok: "清理" })) return;
        busy(e.target, async () => {
          const r = await runCleanup();
          const c = r.snapshot.lastCleanup;
          toast(`已清掉對戰紀錄 ${c.battles} 筆、登入紀錄 ${c.logs} 筆、過期登入 ${c.sessions} 筆`, "good");
          viewUsage();
        });
      };
    });
  }
  function viewAnalyticsPage() {
    const u = session.get();
    app.innerHTML = loadingHTML();
    page(async (alive) => {
      const [classes2, rooms] = await Promise.all([classes(), staffRooms(u)]);
      if (!alive()) return;
      app.innerHTML = `
    <section class="page">
      <div class="panel">
        <div class="sec-head"><h2>📊 學習分析</h2>
          <div class="row wrap">
            <select id="fclass"><option value="">全校</option>${classes2.map((c) => `<option>${esc2(c)}</option>`).join("")}</select>
            <select id="froom"><option value="">全部教室</option>${rooms.map((r) => `<option value="${esc2(r.code)}">${esc2(r.name)}（#${esc2(r.code)}）</option>`).join("")}</select>
            <select id="fdays">${[[7, "最近 7 天"], [30, "最近 30 天"], [90, "最近 90 天"], [365, "最近一年"]].map(([d, t]) => `<option value="${d}" ${d === 30 ? "selected" : ""}>${t}</option>`).join("")}</select>
            <button class="btn ghost sm" id="expsum">匯出學生總表 CSV</button>
            <button class="btn ghost sm" id="explog">匯出作答明細 CSV</button>
          </div>
        </div>
        <div id="abody"></div>
        <p class="note">點學生那一列可看完整作答紀錄。紀錄包含：登入、進入教室、每一題的題目、星級、作答選項、對錯與作答秒數、每場對戰結果。「登入」是累計次數。</p>
      </div>
    </section>`;
      const fc = app.querySelector("#fclass"), fr = app.querySelector("#froom"), fd = app.querySelector("#fdays");
      const body = app.querySelector("#abody");
      let rows = [], data = null, seq = 0;
      const compute = async () => {
        const my = ++seq;
        body.innerHTML = loadingHTML("統計中…");
        try {
          data = await analytics({ className: fc.value, roomId: fr.value, days: Number(fd.value) });
        } catch (e) {
          if (my === seq) body.innerHTML = `<p class="empty">${esc2(e.message)}</p>`;
          return;
        }
        if (my !== seq) return;
        const { students, answers: ans, battles, logins } = data;
        rows = students.map((s) => {
          const mine = ans.filter((l) => l.studentNo === s.studentNo);
          const ok = mine.filter((l) => l.correct).length;
          const lg = logins ? logins[s.studentNo] || { count: 0, last: 0 } : { count: "—", last: 0 };
          const btl = battles.filter((b) => b.studentNo === s.studentNo);
          const byStar = [1, 2, 3, 4, 5].map((k) => {
            const a = mine.filter((l) => l.star === k);
            return [a.filter((l) => l.correct).length, a.length];
          });
          const avgSec = mine.length ? Math.round(mine.reduce((a, l) => a + (l.timeMs || 0), 0) / mine.length / 100) / 10 : 0;
          return { s, n: mine.length, ok, wrong: mine.length - ok, rate: pct2(ok, mine.length), logins: lg.count, last: lg.last, battles: btl.length, wins: btl.filter((b) => b.result === "win").length, byStar, avgSec };
        });
        const totN = rows.reduce((a, r) => a + r.n, 0), totOk = rows.reduce((a, r) => a + r.ok, 0);
        const active = logins ? rows.filter((r) => r.logins).length : "—";
        const star = [1, 2, 3, 4, 5].map((k) => {
          const a = ans.filter((l) => l.star === k);
          return [a.filter((l) => l.correct).length, a.length];
        });
        body.innerHTML = `
        <div class="kpis">
          <div><b>${active}${logins ? "/" + rows.length : ""}</b><span>曾登入人數</span></div>
          <div><b>${totN}</b><span>總作答題數</span></div>
          <div><b class="ok">${totOk}</b><span>答對</span></div>
          <div><b class="ng">${totN - totOk}</b><span>答錯</span></div>
          <div><b>${pct2(totOk, totN)}%</b><span>整體正確率</span></div>
        </div>
        <div class="bystar"><h3>各星級正確率</h3>${star.map(([o, n], i) => `
          <div class="bar-row"><span>${"★".repeat(i + 1)}</span><div class="bar"><i style="width:${pct2(o, n)}%"></i></div><b>${n ? pct2(o, n) + "%" : "—"}</b><small>${o}/${n}</small></div>`).join("")}</div>
        <div class="tbl-wrap"><table class="tbl clickable" id="atbl"><thead><tr><th>學號</th><th>姓名</th><th>班級</th><th>登入</th><th>最後登入</th><th>作答</th><th>對</th><th>錯</th><th>正確率</th><th>1★</th><th>2★</th><th>3★</th><th>4★</th><th>5★</th><th>平均秒數</th><th>勝/場</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr data-i="${i}"><td>${esc2(r.s.studentNo)}</td><td><b>${esc2(r.s.name)}</b>${r.s.nickname ? `<small class="nick">${esc2(r.s.nickname)}</small>` : ""}</td><td>${esc2(r.s.className)}</td><td>${r.logins}</td><td>${r.last ? fmtTime(r.last) : "—"}</td><td>${r.n}</td><td class="ok">${r.ok}</td><td class="ng">${r.wrong}</td>
          <td><div class="rate"><i style="width:${r.rate}%"></i><span>${r.n ? r.rate + "%" : "—"}</span></div></td>
          ${r.byStar.map(([o, n]) => `<td class="${n ? o / n >= 0.7 ? "good" : o / n < 0.4 ? "weak" : "" : "dim"}">${n ? pct2(o, n) + "%" : "—"}</td>`).join("")}
          <td>${r.avgSec || "—"}</td><td>${r.wins}/${r.battles}</td></tr>`).join("") || '<tr><td colspan="16" class="empty">這段期間沒有資料</td></tr>'}</tbody></table></div>
        <p class="note">這次查詢讀取資料庫 ${data.reads} 列（每天免費 500 萬列）。</p>`;
      };
      await compute();
      fc.onchange = compute;
      fr.onchange = compute;
      fd.onchange = compute;
      body.addEventListener("click", async (e) => {
        const tr = e.target.closest("#atbl tr[data-i]");
        if (!tr) return;
        const r = rows[Number(tr.dataset.i)];
        const m = modal(`${esc2(r.s.name)} 的學習紀錄`, loadingHTML(), { wide: true });
        let logs;
        try {
          logs = await studentTimeline(r.s.studentNo);
        } catch (err) {
          m.el.innerHTML = `<p class="empty">${esc2(err.message)}</p>`;
          return;
        }
        const T = { login: "🔑 登入", enter_room: "🏟 進入教室", battle_end: "🏁 對戰結束", answer: "✏ 作答" };
        const wrongSubj = {};
        logs.filter((l) => l.type === "answer" && !l.correct).forEach((l) => {
          wrongSubj[l.subject || "未分類"] = (wrongSubj[l.subject || "未分類"] || 0) + 1;
        });
        m.el.innerHTML = `
        <div class="kpis sm"><div><b>${r.n}</b><span>作答</span></div><div><b class="ok">${r.ok}</b><span>答對</span></div><div><b class="ng">${r.wrong}</b><span>答錯</span></div><div><b>${r.rate}%</b><span>正確率</span></div><div><b>${r.logins}</b><span>登入次數</span></div></div>
        ${Object.keys(wrongSubj).length ? `<p class="note">答錯最多的科目：${Object.entries(wrongSubj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${esc2(k)}</b> ${n} 題`).join("、")}</p>` : ""}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>時間</th><th>事件</th><th>內容</th></tr></thead><tbody>
        ${logs.map((l) => `<tr><td>${fmtTime(l.ts)}</td><td>${T[l.type] || esc2(l.type)}</td><td>${l.type === "answer" ? `<span class="${l.correct ? "ok" : "ng"}">${l.correct ? "✔" : "✘"}</span> ${"★".repeat(l.star)} ${{ atk: "攻", def: "防", skl: "技" }[l.cardType] || ""}｜${esc2(excerpt(l.questionText, 30))}｜選 ${l.chosen >= 0 ? "ABCD"[l.chosen] : "未答"}／正解 ${"ABCD"[l.correctIndex] || "—"}｜${Math.round((l.timeMs || 0) / 1e3)} 秒` : l.type === "battle_end" ? `${{ win: "勝利", lose: "落敗", quit: "中途離開" }[l.result] || "—"}｜${esc2(l.roomName || "")}｜vs ${esc2(l.opponent || "")}｜答對 ${l.correctCount ?? 0}/${l.answered ?? 0}` : l.type === "login" ? l.via === "google" ? "Gmail" : "帳號密碼" : esc2(l.roomName || "")}</td></tr>`).join("") || '<tr><td colspan="3" class="empty">尚無紀錄</td></tr>'}
        </tbody></table></div>`;
      });
      app.querySelector("#expsum").onclick = () => {
        if (!rows.length) return toast("沒有資料可匯出", "bad");
        downloadFile("學霸_學生總表.csv", toCSV([
          ["學號", "姓名", "暱稱", "班級", "登入次數", "作答題數", "答對", "答錯", "正確率%", "1星正確率", "2星正確率", "3星正確率", "4星正確率", "5星正確率", "平均作答秒數", "對戰場數", "勝場"],
          ...rows.map((r) => [r.s.studentNo, r.s.name, r.s.nickname || "", r.s.className, r.logins, r.n, r.ok, r.wrong, r.rate, ...r.byStar.map(([o, n]) => n ? pct2(o, n) : ""), r.avgSec, r.battles, r.wins])
        ]));
      };
      app.querySelector("#explog").onclick = () => {
        if (!data?.answers.length) return toast("沒有資料可匯出", "bad");
        downloadFile("學霸_作答明細.csv", toCSV([
          ["時間", "學號", "姓名", "班級", "教室", "科目", "星級", "卡牌", "題目", "作答", "正解", "對錯", "超時", "作答秒數"],
          ...data.answers.map((l) => [new Date(l.ts).toLocaleString("zh-TW"), l.studentNo, l.name, l.className, l.roomName, l.subject, l.star, { atk: "攻擊", def: "防禦", skl: "技能" }[l.cardType], l.questionText, l.chosen >= 0 ? "ABCD"[l.chosen] : "", "ABCD"[l.correctIndex] || "", l.correct ? "對" : "錯", l.timeout ? "是" : "", Math.round((l.timeMs || 0) / 100) / 10])
        ]));
      };
    });
  }
  var foot = document.getElementById("foot");
  if (foot) foot.textContent = `© ${(/* @__PURE__ */ new Date()).getFullYear()} wingfeeling`;
  if (token.get()) {
    session.set(null);
  }
  route();
})();
