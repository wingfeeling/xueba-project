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

  // ../js/formula.js
  var DEFAULT_SETTINGS = {
    hpMul: 10,
    // 血量 = 段考平均 × hpMul（平均 100 分 → 1000 血）
    subjectCount: 5,
    // 成績檔沒有「平均」欄時：平均 = 段考總成績 ÷ 科目數
    defMul: 0.5,
    // 防禦力 = 數學 × defMul
    handSize: 7,
    // 預設手牌
    handMin: 3,
    // 技能影響後的手牌下限
    handMax: 10,
    // 技能影響後的手牌上限
    turnSeconds: 60,
    // 每回合秒數
    revealSeconds: 5
    // 回合結束後看答案的秒數
  };
  var num = (v) => v === "" || v === null || v === void 0 ? NaN : Number(v);
  function avgOf(stu, s = DEFAULT_SETTINGS) {
    const a = num(stu.avg);
    if (Number.isFinite(a)) return a;
    const t = num(stu.total), n = Number(s.subjectCount) || DEFAULT_SETTINGS.subjectCount;
    if (Number.isFinite(t)) return t / n;
    return (Number(stu.chinese) + Number(stu.english) + Number(stu.math)) / 3;
  }
  function statsOf(stu, s = DEFAULT_SETTINGS) {
    s = { ...DEFAULT_SETTINGS, ...s || {} };
    return {
      hp: Math.max(1, Math.round(avgOf(stu, s) * s.hpMul)),
      atk: Math.round((Number(stu.chinese) + Number(stu.english)) / 2),
      def: Math.round(Number(stu.math) * s.defMul)
    };
  }

  // ../js/data.js
  var KEY = "xueba_db_v1";
  var db = null;
  function uid(p = "id") {
    return p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function getDB() {
    if (db) return db;
    try {
      db = JSON.parse(local.getItem(KEY));
    } catch (e) {
      db = null;
    }
    if (!db || !db.version) {
      db = seedDB();
      save();
    }
    db.settings = { ...DEFAULT_SETTINGS, ...db.settings || {} };
    if (!db.settingsRev || db.settingsRev < 2) {
      if (db.settings.handMax === 9) db.settings.handMax = 10;
      db.settingsRev = 2;
      save();
    }
    if (db.settingsRev < 3) {
      db.settings.hpMul = 10;
      db.settings.subjectCount = db.settings.subjectCount || 5;
      db.settingsRev = 3;
      save();
    }
    return db;
  }
  function save() {
    try {
      local.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      window.dispatchEvent(new CustomEvent("xueba-storage-full"));
    }
  }
  function resetDemo() {
    db = seedDB();
    save();
  }
  function replaceDB(obj) {
    db = obj;
    db.settings = { ...DEFAULT_SETTINGS, ...db.settings || {} };
    save();
  }
  function statsOf2(stu, s = getDB().settings) {
    return statsOf(stu, s);
  }
  function findStudent(no) {
    return getDB().students.find((s) => String(s.studentNo) === String(no).trim());
  }
  function parseCSV(text) {
    text = String(text || "").replace(/^﻿/, "");
    const firstLine = text.split(/\r?\n/)[0] || "";
    const delim = firstLine.includes("	") ? "	" : ",";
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
    chinese: ["國文", "國語文", "chinese"],
    english: ["英文", "英語", "english"],
    math: ["數學", "math"],
    total: ["段考總成績", "總成績", "總分", "total"],
    avg: ["平均", "段考平均", "平均成績", "平均分數", "總平均", "avg", "average"],
    email: ["信箱", "電子郵件", "email", "e-mail", "學校信箱"],
    exam: ["考試", "考試名稱", "段考", "exam"]
  };
  function parseGrades(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) return { records: [], errors: ["檔案沒有資料列"] };
    const ix = mapHeaders(rows[0], GRADE_ALIASES);
    const need = ["studentNo", "name", "chinese", "english", "math"];
    const miss = need.filter((k) => ix[k] === void 0);
    if (miss.length) return { records: [], errors: ["缺少欄位：" + miss.map((k) => ({ studentNo: "學號", name: "姓名", chinese: "國文", english: "英文", math: "數學" })[k]).join("、")] };
    const records = [], errors = [];
    rows.slice(1).forEach((r, n) => {
      const get = (k) => ix[k] === void 0 ? "" : String(r[ix[k]] ?? "").trim();
      const rec = {
        studentNo: get("studentNo"),
        name: get("name"),
        className: get("className"),
        chinese: Number(get("chinese")),
        english: Number(get("english")),
        math: Number(get("math")),
        total: get("total") === "" ? null : Number(get("total")),
        avg: get("avg") === "" ? null : Number(get("avg")),
        exam: get("exam"),
        email: get("email").toLowerCase(),
        updatedAt: Date.now()
      };
      if (!rec.studentNo || !rec.name) {
        errors.push(`第 ${n + 2} 列：學號或姓名空白`);
        return;
      }
      if ([rec.chinese, rec.english, rec.math].some(isNaN)) {
        errors.push(`第 ${n + 2} 列：成績不是數字`);
        return;
      }
      if (rec.total !== null && isNaN(rec.total)) {
        errors.push(`第 ${n + 2} 列：總成績不是數字`);
        return;
      }
      if (rec.avg !== null && isNaN(rec.avg)) {
        errors.push(`第 ${n + 2} 列：平均不是數字`);
        return;
      }
      records.push(rec);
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
      questions.push({ id: uid("q"), text: get("text"), options: [get("a"), get("b"), get("c"), get("d")], answer, star, subject: get("subject"), explain: get("explain") });
    });
    return { questions, errors };
  }
  function addBank({ name, subject, questions, ownerId, ownerName }) {
    const d = getDB();
    const bank = { id: uid("bank"), name, subject, ownerId, ownerName, createdAt: Date.now(), questions };
    d.banks.push(bank);
    save();
    return bank;
  }
  function bankStarCount(bank) {
    const c = [0, 0, 0, 0, 0];
    bank.questions.forEach((q) => c[q.star - 1]++);
    return c;
  }
  function createRoom({ name, bankId, ownerId, ownerName }) {
    const d = getDB();
    let code;
    do {
      code = String(Math.floor(1e5 + Math.random() * 9e5));
    } while (d.rooms.some((r) => r.code === code));
    const room = { id: uid("room"), code, name, bankId, ownerId, ownerName, createdAt: Date.now() };
    d.rooms.push(room);
    save();
    return room;
  }
  function searchRooms(q) {
    const d = getDB();
    q = String(q || "").trim();
    if (!q) return d.rooms.slice().reverse();
    return d.rooms.filter((r) => r.code === q || r.name.includes(q)).reverse();
  }
  function addLog(type, user, data = {}) {
    const d = getDB();
    d.logs.push({
      id: uid("log"),
      ts: Date.now(),
      type,
      userId: user?.id || "",
      role: user?.role || "",
      name: user?.name || "",
      studentNo: user?.studentNo || "",
      className: user?.className || "",
      ...data
    });
    save();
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
  var SEED_QUESTIONS = [
    // ★1
    ["「床前明月光」的作者是誰？", "李白", "杜甫", "白居易", "王維", 0, 1, "國文", "出自李白〈靜夜思〉。"],
    ["3 + 5 × 2 = ？", "16", "13", "11", "10", 1, 1, "數學", "先乘除後加減：5×2=10，3+10=13。"],
    ['英文單字 "apple" 的中文意思是？', "香蕉", "蘋果", "橘子", "葡萄", 1, 1, "英文", ""],
    ["一年有幾個月？", "10", "11", "12", "13", 2, 1, "數學", ""],
    ["水的化學式是？", "CO₂", "H₂O", "O₂", "NaCl", 1, 1, "自然", ""],
    ["臺灣最高的山是？", "玉山", "雪山", "阿里山", "合歡山", 0, 1, "社會", "玉山主峰約 3952 公尺。"],
    ["I ___ a student.", "am", "is", "are", "be", 0, 1, "英文", "主詞 I 搭配 am。"],
    ["直角是幾度？", "45°", "90°", "180°", "360°", 1, 1, "數學", ""],
    ["「三人行，必有我師焉」出自哪本書？", "論語", "孟子", "大學", "中庸", 0, 1, "國文", ""],
    ["12 ÷ 4 = ？", "2", "3", "4", "6", 1, 1, "數學", ""],
    // ★2
    ["下列哪個成語形容非常專心？", "心不在焉", "全神貫注", "三心二意", "東張西望", 1, 2, "國文", ""],
    ["She ___ to school every day.", "go", "goes", "going", "gone", 1, 2, "英文", "第三人稱單數現在式動詞加 -es。"],
    ["三角形的內角和是幾度？", "90°", "180°", "270°", "360°", 1, 2, "數學", ""],
    ["植物行光合作用主要會產生哪種氣體？", "氮氣", "二氧化碳", "氧氣", "氫氣", 2, 2, "自然", ""],
    ["2 的 5 次方是多少？", "10", "16", "25", "32", 3, 2, "數學", "2×2×2×2×2=32。"],
    ['The opposite of "cheap" is ___.', "expensive", "small", "easy", "new", 0, 2, "英文", ""],
    ["「春眠不覺曉」的下一句是？", "處處聞啼鳥", "夜來風雨聲", "花落知多少", "低頭思故鄉", 0, 2, "國文", "孟浩然〈春曉〉。"],
    ["圓周率 π 約等於？", "2.14", "3.14", "4.13", "3.41", 1, 2, "數學", ""],
    ["地球繞太陽公轉一圈大約需要多久？", "一天", "一個月", "一年", "十年", 2, 2, "自然", ""],
    ["(−3) + 7 = ？", "−10", "−4", "4", "10", 2, 2, "數學", ""],
    // ★3
    ["解方程式 2x + 6 = 20，x = ？", "5", "6", "7", "8", 2, 3, "數學", "2x=14，x=7。"],
    ["If it ___ tomorrow, we will stay home.", "rain", "rains", "rained", "will rain", 1, 3, "英文", "條件句 if 子句用現在式表未來。"],
    ["〈出師表〉的作者是？", "諸葛亮", "曹操", "司馬遷", "韓愈", 0, 3, "國文", ""],
    ["直角三角形兩股長為 6 和 8，斜邊長為？", "9", "10", "12", "14", 1, 3, "數學", "√(36+64)=10。"],
    ["下列哪一種動物屬於哺乳類？", "鯊魚", "鯨魚", "海龜", "企鵝", 1, 3, "自然", ""],
    ["I have lived here ___ 2015.", "for", "since", "at", "during", 1, 3, "英文", "現在完成式＋since＋時間點。"],
    ["「工欲善其事，必先利其器」中的「其」是什麼意思？", "他的", "那", "大概", "難道", 0, 3, "國文", ""],
    ["某數的 25% 是 15，這個數是多少？", "45", "50", "60", "75", 2, 3, "數學", "15÷0.25=60。"],
    ["牛頓第一運動定律又稱為？", "慣性定律", "作用力與反作用力定律", "萬有引力定律", "能量守恆定律", 0, 3, "自然", ""],
    ["Neither Tom nor I ___ going to the party.", "am", "is", "are", "be", 0, 3, "英文", "neither…nor 的動詞跟最靠近的主詞 I 一致。"],
    // ★4
    ["方程式 x² − 5x + 6 = 0 的解是？", "1 和 6", "2 和 3", "−2 和 −3", "−1 和 6", 1, 4, "數學", "(x−2)(x−3)=0。"],
    ["Had I known the truth, I ___ differently.", "will act", "would act", "would have acted", "acted", 2, 4, "英文", "與過去事實相反的假設語氣（倒裝）。"],
    ["下列哪一句使用了「譬喻」修辭？", "他像一陣風似地跑走了", "花兒對我微笑", "這件事難道你不知道？", "春天來了，春天來了", 0, 4, "國文", "「像」為喻詞。"],
    ["等差數列 3, 7, 11, … 的第 10 項是？", "39", "40", "43", "47", 0, 4, "數學", "3 + 9×4 = 39。"],
    ["化學反應中「催化劑」的作用是？", "增加產物的量", "改變反應速率而本身不被消耗", "提供反應物", "降低產物純度", 1, 4, "自然", ""],
    ["The book, ___ cover is red, is mine.", "which", "that", "whose", "who", 2, 4, "英文", "所有格關係代名詞 whose。"],
    ["「鞠躬盡瘁，死而後已」表達的是哪一種精神？", "忠誠盡責", "悲觀退縮", "驕傲自滿", "隱居避世", 0, 4, "國文", ""],
    ["log₁₀ 1000 = ？", "2", "3", "10", "100", 1, 4, "數學", "10³=1000。"],
    ["地震規模每增加 1，釋放的能量大約增加幾倍？", "2 倍", "10 倍", "32 倍", "100 倍", 2, 4, "自然", "約 31.6 倍。"],
    ["He suggested that she ___ a doctor.", "sees", "see", "saw", "seeing", 1, 4, "英文", "suggest that 子句用原形動詞。"],
    // ★5
    ["sin 30° + cos 60° = ？", "0.5", "1", "√3", "√3 / 2", 1, 5, "數學", "0.5 + 0.5 = 1。"],
    ["函數 f(x) = x³ 的導函數 f′(x) = ？", "x²", "3x", "3x²", "x³ / 3", 2, 5, "數學", ""],
    ["「蒹葭蒼蒼，白露為霜」出自？", "詩經", "楚辭", "樂府詩集", "昭明文選", 0, 5, "國文", "《詩經・秦風・蒹葭》。"],
    ["Not until he came home ___ that he had lost his key.", "he realized", "did he realize", "he did realize", "realized he", 1, 5, "英文", "Not until 放句首需倒裝。"],
    ["從 1 到 100 之間，3 的倍數共有幾個？", "30", "33", "34", "35", 1, 5, "數學", "⌊100÷3⌋=33。"],
    ["理想氣體在定溫下，壓力變為兩倍時，體積會變成？", "兩倍", "不變", "一半", "四倍", 2, 5, "自然", "波以耳定律 PV=定值。"],
    ["下列哪一位不屬於「唐宋古文八大家」？", "韓愈", "柳宗元", "蘇軾", "李白", 3, 5, "國文", ""],
    ["擲兩顆公正骰子，點數和為 7 的機率是？", "1/6", "1/12", "1/36", "7/36", 0, 5, "數學", "6 種組合 / 36 = 1/6。"],
    ["By the time we arrive, the movie ___.", "will start", "will have started", "has started", "started", 1, 5, "英文", "未來完成式。"],
    ["提出 DNA 雙股螺旋結構模型的是？", "孟德爾", "達爾文", "華生與克里克", "巴斯德", 2, 5, "自然", ""]
  ];
  var SEED_STUDENTS = [
    ["11201", "陳冠宇", "一年一班", 82, 76, 91, 412],
    ["11202", "林欣妤", "一年一班", 95, 88, 72, 425],
    ["11203", "黃柏翰", "一年一班", 68, 72, 85, 371],
    ["11204", "張詠晴", "一年一班", 88, 94, 66, 402],
    ["11205", "李承恩", "一年一班", 74, 65, 98, 398],
    ["11206", "王品妍", "一年一班", 90, 81, 88, 438],
    ["11251", "吳宥廷", "一年二班", 77, 83, 79, 389],
    ["11252", "劉語涵", "一年二班", 86, 90, 93, 451],
    ["11253", "蔡宇翔", "一年二班", 63, 70, 74, 342],
    ["11254", "楊子晴", "一年二班", 92, 85, 81, 430],
    ["11255", "許家豪", "一年二班", 71, 78, 95, 405],
    ["11256", "鄭雅婷", "一年二班", 84, 96, 69, 410]
  ];
  function seedDB() {
    const now = Date.now();
    const questions = SEED_QUESTIONS.map((r) => ({ id: uid("q"), text: r[0], options: [r[1], r[2], r[3], r[4]], answer: r[5], star: r[6], subject: r[7], explain: r[8] }));
    const bank = { id: "bank_demo", name: "綜合闖關題庫（示範）", subject: "綜合", ownerId: "t_demo", ownerName: "王老師", createdAt: now, questions };
    const mathBank = { id: "bank_math", name: "數學特訓（示範）", subject: "數學", ownerId: "t_demo", ownerName: "王老師", createdAt: now, questions: questions.filter((q) => q.subject === "數學") };
    return {
      version: 1,
      settings: { ...DEFAULT_SETTINGS },
      users: [
        { id: "a_demo", role: "admin", name: "註冊組 陳組長", account: "admin" },
        { id: "t_demo", role: "teacher", name: "王老師", account: "teacher" },
        { id: "t_demo2", role: "teacher", name: "李老師", account: "teacher2" }
      ],
      students: SEED_STUDENTS.map((r) => ({ studentNo: r[0], name: r[1], className: r[2], chinese: r[3], english: r[4], math: r[5], total: r[6], exam: "第一次段考", updatedAt: now })),
      banks: [bank, mathBank],
      rooms: [
        { id: "room_demo1", code: "520001", name: "一年級綜合擂台", bankId: "bank_demo", ownerId: "t_demo", ownerName: "王老師", createdAt: now },
        { id: "room_demo2", code: "520002", name: "數學道場", bankId: "bank_math", ownerId: "t_demo", ownerName: "王老師", createdAt: now }
      ],
      logs: []
    };
  }

  // ../js/config.js
  var raw = typeof window !== "undefined" && window.XUEBA_CONFIG || {};
  var CONFIG = {
    firebase: { apiKey: "", authDomain: "", projectId: "", appId: "", ...raw.firebase || {} },
    schoolDomain: raw.schoolDomain || "",
    // 伺服器網址：網站和伺服器部署在一起（同一個網址）時用 'same-origin'
    serverUrl: raw.serverUrl || "",
    // 'firebase'：正式環境；'dev'：本機模擬測試（伺服器也要開模擬模式）
    authMode: "firebase"
  };
  if (CONFIG.firebase.apiKey && !CONFIG.serverUrl) CONFIG.serverUrl = "same-origin";
  try {
    const q = new URLSearchParams(location.search);
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      if (q.get("server")) CONFIG.serverUrl = q.get("server");
      if (q.get("auth") === "dev") CONFIG.authMode = "dev";
    }
  } catch {
  }
  var CLOUD = !!CONFIG.serverUrl && (CONFIG.authMode === "dev" || !!CONFIG.firebase.apiKey);

  // ../js/net.js
  var fb = null;
  async function firebaseAuth() {
    if (fb) return fb;
    const v = "10.12.2";
    const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`);
    const A = await import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`);
    const app2 = initializeApp(CONFIG.firebase);
    fb = { A, auth: A.getAuth(app2) };
    await new Promise((r) => {
      const off = A.onAuthStateChanged(fb.auth, () => {
        off();
        r();
      });
    });
    return fb;
  }
  async function signInGoogle() {
    const { A, auth } = await firebaseAuth();
    const provider = new A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account", ...CONFIG.schoolDomain ? { hd: CONFIG.schoolDomain } : {} });
    await A.signInWithPopup(auth, provider);
  }
  function signInDev(id) {
    sess.setItem("xueba_dev_token", "dev:" + id);
  }
  async function signOutAll() {
    sess.removeItem("xueba_dev_token");
    if (CONFIG.authMode !== "dev" && CONFIG.firebase.apiKey) {
      try {
        const { A, auth } = await firebaseAuth();
        await A.signOut(auth);
      } catch {
      }
    }
  }
  async function getToken() {
    if (CONFIG.authMode === "dev") {
      const t = sess.getItem("xueba_dev_token");
      if (!t) throw new Error("請重新登入");
      return t;
    }
    const { auth } = await firebaseAuth();
    if (!auth.currentUser) throw new Error("登入已過期，請重新登入");
    return auth.currentUser.getIdToken();
  }
  var baseUrl = () => (CONFIG.serverUrl === "same-origin" ? location.origin : CONFIG.serverUrl).replace(/\/$/, "");
  async function api(method, path, body) {
    const token = await getToken();
    let r;
    try {
      r = await fetch(`${baseUrl()}/api/${path}`, {
        method,
        headers: { authorization: "Bearer " + token, ...body ? { "content-type": "application/json" } : {} },
        body: body ? JSON.stringify(body) : void 0
      });
    } catch {
      throw Object.assign(new Error("連不上伺服器，請檢查網路"), { status: 0 });
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `伺服器錯誤（${r.status}）`), { status: r.status });
    return j;
  }
  function connect(path, user, { onMessage, onStatus = () => {
  }, reconnect = false }) {
    let ws = null, closedByMe = false, tries = 0, ping = null;
    const base = baseUrl().replace(/^http/, "ws");
    const open = async () => {
      let token;
      try {
        token = await getToken();
      } catch (e) {
        onStatus("failed", "登入失敗：" + (e.message || e));
        return;
      }
      if (closedByMe) return;
      ws = new WebSocket(`${base}${path}?token=${encodeURIComponent(token)}`);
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
  var settingsCache = null;
  async function settings(force = false) {
    if (!CLOUD) return getDB().settings;
    if (!settingsCache || force) settingsCache = (await api("GET", "me")).settings;
    return settingsCache;
  }
  function settingsNow() {
    return CLOUD ? settingsCache || DEFAULT_SETTINGS : getDB().settings;
  }
  async function saveSettings(s) {
    if (!CLOUD) {
      getDB().settings = { ...getDB().settings, ...s };
      save();
      return getDB().settings;
    }
    settingsCache = (await api("PUT", "settings", s)).settings;
    return settingsCache;
  }
  var statsOf3 = (stu) => statsOf2(stu, settingsNow());
  async function studentHome(user) {
    if (!CLOUD) {
      const grade = findStudent(user.studentNo);
      const logs = getDB().logs.filter((l) => l.userId === user.id);
      const ans = logs.filter((l) => l.type === "answer"), ok = ans.filter((l) => l.correct).length;
      const bt = logs.filter((l) => l.type === "battle_end");
      return { grade, record: { answered: ans.length, ok, wrong: ans.length - ok, battles: bt.length, wins: bt.filter((b) => b.result === "win").length } };
    }
    const r = await api("GET", "me");
    settingsCache = r.settings;
    const s = r.stats || {};
    return { grade: r.grade, record: { answered: s.answered || 0, ok: s.correct || 0, wrong: (s.answered || 0) - (s.correct || 0), battles: s.battles || 0, wins: s.wins || 0 } };
  }
  var RECENT = "xueba_recent_rooms";
  function rememberRoom(r) {
    try {
      const list = JSON.parse(local.getItem(RECENT) || "[]").filter((x) => x.code !== r.code);
      list.unshift({ code: r.code, name: r.name, bankName: r.bankName || r.bank?.name || "", ownerName: r.ownerName || "" });
      local.setItem(RECENT, JSON.stringify(list.slice(0, 12)));
    } catch {
    }
  }
  async function searchRooms2(q) {
    q = String(q || "").trim();
    if (!CLOUD) {
      const d = getDB();
      return searchRooms(q).map((r) => {
        const b = d.banks.find((x) => x.id === r.bankId);
        return { ...r, bankName: b?.name || "", count: b ? b.questions.length : 0 };
      });
    }
    if (!q) {
      try {
        return JSON.parse(local.getItem(RECENT) || "[]").map((r) => ({ ...r, id: r.code, recent: true }));
      } catch {
        return [];
      }
    }
    if (/^\d{6}$/.test(q)) {
      const r = await getRoom(q).catch(() => null);
      return r ? [r] : [];
    }
    return (await api("GET", "rooms?q=" + encodeURIComponent(q))).rooms;
  }
  async function getRoom(idOrCode) {
    if (!CLOUD) {
      const d = getDB();
      const room = d.rooms.find((r) => r.id === idOrCode || r.code === idOrCode);
      if (!room) return null;
      const b = d.banks.find((x) => x.id === room.bankId);
      return { ...room, bank: b ? { id: b.id, name: b.name, count: b.questions.length, stars: bankStarCount(b) } : null };
    }
    try {
      const r = (await api("GET", "rooms/" + encodeURIComponent(idOrCode))).room;
      rememberRoom(r);
      return r;
    } catch (e) {
      if (e.status === 404 || e.status === 400) return null;
      throw e;
    }
  }
  async function enterRoom(room, user) {
    if (!CLOUD) return addLog("enter_room", user, { roomId: room.id, roomName: room.name });
    api("POST", `rooms/${room.code}/enter`, { roomName: room.name }).catch(() => {
    });
  }
  async function staffRooms(user) {
    if (!CLOUD) {
      const d = getDB();
      return d.rooms.slice().reverse().map((r) => ({ ...r, bankName: d.banks.find((x) => x.id === r.bankId)?.name || "" }));
    }
    return (await api("GET", "rooms" + (user.role === "admin" ? "?all=1" : ""))).rooms;
  }
  async function createRoom2({ name, bankId }, user) {
    if (!CLOUD) {
      const r = createRoom({ name, bankId, ownerId: user.id, ownerName: user.name });
      addLog("create_room", user, { roomId: r.id, roomName: r.name });
      return r;
    }
    return (await api("POST", "rooms", { name, bankId })).room;
  }
  async function deleteRoom(room) {
    if (!CLOUD) {
      const d = getDB();
      d.rooms = d.rooms.filter((r) => r.id !== room.id);
      save();
      return;
    }
    await api("DELETE", "rooms/" + room.code);
  }
  async function listBanks() {
    if (!CLOUD) return getDB().banks.map((b) => ({ id: b.id, name: b.name, subject: b.subject, ownerId: b.ownerId, ownerName: b.ownerName, count: b.questions.length, stars: bankStarCount(b) }));
    return (await api("GET", "banks")).banks;
  }
  async function getBank(id) {
    if (!CLOUD) return getDB().banks.find((b) => b.id === id) || null;
    return (await api("GET", "banks/" + encodeURIComponent(id))).bank;
  }
  function bankForLocalBattle(id) {
    return getDB().banks.find((b) => b.id === id);
  }
  async function addBank2({ name, subject, questions }, user) {
    if (!CLOUD) {
      const b = addBank({ name, subject, questions, ownerId: user.id, ownerName: user.name });
      addLog("import_bank", user, { count: questions.length });
      return b;
    }
    return (await api("POST", "banks", { name, subject, questions })).bank;
  }
  async function deleteBank(id) {
    if (!CLOUD) {
      const d = getDB();
      d.banks = d.banks.filter((b) => b.id !== id);
      save();
      return;
    }
    await api("DELETE", "banks/" + encodeURIComponent(id));
  }
  async function deleteQuestion(bankId, qid) {
    if (!CLOUD) {
      const b = getDB().banks.find((x) => x.id === bankId);
      b.questions = b.questions.filter((q) => q.id !== qid);
      save();
      return;
    }
    await api("DELETE", `banks/${encodeURIComponent(bankId)}/questions/${encodeURIComponent(qid)}`);
  }
  async function classes() {
    if (!CLOUD) return [...new Set(getDB().students.map((s) => s.className))].filter(Boolean);
    return (await settings(true)).classes || [];
  }
  async function listStudents({ className = "", no = "" } = {}) {
    if (!CLOUD) return getDB().students.filter((s) => (!className || s.className === className) && (!no || s.studentNo === no));
    if (!className && !no) return [];
    return (await api("GET", "grades?" + (no ? "no=" + encodeURIComponent(no) : "className=" + encodeURIComponent(className)))).students;
  }
  async function importGrades(records, user, onProgress = () => {
  }) {
    if (!CLOUD) {
      const d = getDB();
      let added = 0, updated = 0;
      for (const rec of records) {
        const i = d.students.findIndex((s) => s.studentNo === rec.studentNo);
        if (i >= 0) {
          d.students[i] = { ...d.students[i], ...rec };
          updated++;
        } else {
          d.students.push(rec);
          added++;
        }
      }
      save();
      addLog("import_grades", user, { added, updated });
      return { saved: added + updated, errors: [] };
    }
    let saved = 0;
    const errors = [];
    for (let i = 0; i < records.length; i += 400) {
      const r = await api("POST", "grades", { records: records.slice(i, i + 400) });
      saved += r.saved;
      errors.push(...r.errors);
      onProgress(Math.min(records.length, i + 400), records.length);
    }
    settingsCache = null;
    return { saved, errors };
  }
  async function listStaff() {
    if (!CLOUD) return getDB().users.map((u) => ({ id: u.id, name: u.name, role: u.role, email: "" }));
    return (await api("GET", "staff")).staff.map((x) => ({ ...x, id: x.email }));
  }
  async function addStaff({ email, name, role }) {
    if (!CLOUD) {
      getDB().users.push({ id: uid("u"), role, name });
      save();
      return;
    }
    await api("POST", "staff", { email, name, role });
  }
  async function removeStaff(id) {
    if (!CLOUD) {
      const d = getDB();
      d.users = d.users.filter((x) => x.id !== id);
      save();
      return;
    }
    await api("DELETE", "staff/" + encodeURIComponent(id));
  }
  async function startAiBattle(room) {
    return (await api("POST", "battle/ai", { roomCode: room.code })).battleId;
  }
  async function analytics({ className = "", roomId = "", days = 30 }) {
    if (!CLOUD) {
      const d = getDB();
      const since = Date.now() - days * 864e5;
      const logs = d.logs.filter((l) => l.studentNo && l.role === "student" && l.ts >= since);
      const students2 = d.students.filter((s) => !className || s.className === className);
      const inRoom = (l) => (!roomId || l.roomId === roomId) && (!className || l.className === className);
      const logins2 = {};
      logs.filter((l) => l.type === "login").forEach((l) => {
        var _a;
        const x = logins2[_a = l.studentNo] || (logins2[_a] = { count: 0, last: 0 });
        x.count++;
        x.last = Math.max(x.last, l.ts);
      });
      return {
        students: students2,
        answers: logs.filter((l) => l.type === "answer" && inRoom(l)),
        battles: logs.filter((l) => l.type === "battle_end" && inRoom(l)).map((l) => ({ ...l })),
        logins: logins2,
        reads: 0
      };
    }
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
    if (!className) {
      const m = /* @__PURE__ */ new Map();
      battles.forEach((b) => {
        const a = answers.find((x) => x.studentNo === b.studentNo);
        if (!m.has(b.studentNo)) m.set(b.studentNo, { studentNo: b.studentNo, name: a?.name || "", className: a?.className || "" });
      });
      r.battles.forEach((b) => b.players.forEach((p) => {
        if (!p.ai && m.has(p.studentNo)) Object.assign(m.get(p.studentNo), { name: p.name, className: p.className });
      }));
      students = [...m.values()];
    }
    return { students, answers, battles, logins: className ? logins : null, reads: r._usage?.reads || 0 };
  }
  async function studentTimeline(no) {
    if (!CLOUD) return getDB().logs.filter((l) => l.studentNo === no && l.role === "student").slice().reverse();
    const r = await api("GET", `students/${encodeURIComponent(no)}/logs`);
    const out = r.logs.map((l) => ({ ...l }));
    for (const b of r.battles) {
      const p = b.players.find((x) => x.studentNo === no), opp = b.players.find((x) => x !== p);
      out.push({ ts: b.endedAt, type: "battle_end", result: p?.result === "none" ? "quit" : p?.result, roomName: b.roomName, opponent: opp?.name || "", answered: p?.answered, correctCount: p?.correct });
      b.answers.filter((a) => a.studentNo === no).forEach((a) => out.push({ ...a, type: "answer", roomName: b.roomName }));
    }
    return out.sort((x, y) => (y.ts || 0) - (x.ts || 0));
  }
  async function exportCloud(withBattles) {
    return api("GET", "admin/export" + (withBattles ? "?battles=1" : ""));
  }
  async function importDemoBackup(obj) {
    return (await api("POST", "admin/import", { backup: obj })).report;
  }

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
    heal: { name: "治癒", icon: "💚", desc: (s) => `下回合回復「攻擊力×${s}」血量` },
    power: { name: "強化", icon: "🔥", desc: (s) => `下回合攻擊力 +${s * 10}%` }
  };
  function excerpt(t, n = 26) {
    t = String(t || "").replace(/\s+/g, " ").trim();
    return t.length > n ? t.slice(0, n) + "…" : t;
  }
  function cardHTML(c, { idx = "", disabled = false, big = false } = {}) {
    const stars = "★".repeat(c.star) + "<i>" + "★".repeat(5 - c.star) + "</i>";
    const foot = c.type === "atk" ? `⚔ 攻擊 ×${c.star}` : c.type === "def" ? `🛡 防禦 ×${c.star}` : `${SKILLS[c.skill].icon} ${SKILLS[c.skill].name}`;
    return `<button class="card t-${c.type} s${c.star}${disabled ? " disabled" : ""}${big ? " big" : ""}" data-idx="${idx}" type="button" title="${esc(c.type === "skl" ? SKILLS[c.skill].desc(c.star) : TYPE[c.type].name + "卡")}">
    <span class="c-type">${TYPE[c.type].ch}</span>
    <span class="c-star">${stars}</span>
    <span class="c-glyph">${c.type === "atk" ? "⚔" : c.type === "def" ? "🛡" : SKILLS[c.skill].icon}</span>
    <span class="c-text">${esc(excerpt(c.q.text, big ? 60 : 26))}</span>
    <span class="c-foot">${foot}</span>
  </button>`;
  }
  function hueOf(s) {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }
  function avatarHTML(name, cls = "") {
    return `<div class="avatar ${cls}" style="--h:${hueOf(name)}"><span>${esc(String(name || "?").slice(-2, -1) || name[0])}</span></div>`;
  }
  function panelHTML(p, { active, top, handCount, tag = "", status = "" }) {
    const pct3 = clamp(p.hp / p.maxHp * 100, 0, 100);
    const chips = [];
    if (p.defStar) chips.push(`<span class="eff def">🛡 防禦 ${p.defStar}★ 生效中</span>`);
    if (p.cur.atkBuff) chips.push(`<span class="eff pow">🔥 攻擊 +${Math.round(p.cur.atkBuff * 100)}%</span>`);
    if (p.next.handDelta > 0) chips.push(`<span class="eff skl">🃏 下回合手牌 +${p.next.handDelta}</span>`);
    if (p.next.handDelta < 0) chips.push(`<span class="eff bad">🌀 下回合手牌 ${p.next.handDelta}</span>`);
    if (p.next.heal) chips.push(`<span class="eff heal">💚 下回合 +${p.next.heal} HP</span>`);
    if (p.next.atkBuff) chips.push(`<span class="eff pow">🔥 下回合攻擊 +${Math.round(p.next.atkBuff * 100)}%</span>`);
    return `
    <div class="p-row ${active ? "active" : ""}">
      ${avatarHTML(p.name, p.defStar ? "shielded" : "")}
      <div class="p-info">
        <div class="p-name">${esc(p.name)} <small>${esc(p.className || "")}${tag}</small>${active ? '<span class="your-turn">行動中</span>' : ""}${status}</div>
        <div class="hpbar ${pct3 < 25 ? "low" : ""}"><div class="hp-fill" style="width:${pct3}%"></div><span>HP ${p.hp.toLocaleString()} / ${p.maxHp.toLocaleString()}</span></div>
        <div class="p-stats"><span class="st atk">⚔ 攻擊 ${p.atk}</span><span class="st def">🛡 防禦 ${p.def}</span><span class="st">🂠 手牌 ${handCount}</span></div>
        <div class="effs">${chips.join("")}</div>
      </div>
      ${top ? `<div class="backs">${Array.from({ length: handCount }, () => "<i></i>").join("")}</div>` : ""}
    </div>`;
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
    <ul class="rv-opts">${q.options.map((o, k) => `<li class="${k === q.answer ? "right" : ""}${k === h.chosen && k !== q.answer ? " wrong" : ""}"><b>${"ABCD"[k]}</b><span>${esc(o)}</span>${k === q.answer ? "<em>正確答案</em>" : ""}${k === h.chosen ? `<em class="mine">${chooser}</em>` : ""}</li>`).join("")}</ul>
    ${q.explain ? `<div class="rv-ex">💡 ${esc(q.explain)}</div>` : ""}
  </li>`;
  }
  function showReveal(layer, { turnNo, name, items, secs, chooser, isAlive = () => true }) {
    return new Promise((res) => {
      const ok = items.filter((h) => !h.timeout && h.chosen === h.q.answer).length;
      layer.innerHTML = `
      <div class="reveal">
        <div class="rvl-top">
          <div><div class="rvl-title">📖 第 ${turnNo} 回合・答案公布</div><div class="rvl-sub">${esc(name)} 本回合答對 <b>${ok}</b> / ${items.length} 題</div></div>
          <div class="rvl-count"><b>${Math.ceil(secs)}</b><span>秒</span></div>
        </div>
        <div class="rvl-bar"><i style="animation-duration:${secs}s"></i></div>
        <ol class="rv-list">${items.map((h, k) => reviewItemHTML(h, k + 1, chooser)).join("")}</ol>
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
    async function attack(from, to, star, dmg, block) {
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
      if (block > 0) {
        const sh = addFx("shield-break", b.x, b.y);
        setTimeout(() => sh.remove(), 800);
        setTimeout(() => floatNum(to, `🛡 −${block}`, "blk"), 150);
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
      floatNum(to, dmg > 0 ? `−${dmg}` : "擋下了！", dmg > 0 ? "dmg" : "blk big");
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
    function heal(i, amount) {
      const c = centerOf(i);
      for (let k = 0; k < 14; k++) {
        const sp = addFx("spark heal", c.x + rand(100) - 50, c.y + rand(30));
        sp.style.animationDelay = rand(400) + "ms";
        setTimeout(() => sp.remove(), 1600);
      }
      floatNum(i, `+${amount}`, "heal");
    }
    async function miss(c) {
      const st = root.querySelector(".stage");
      st.innerHTML = `<div class="miss-card">${cardHTML(c, { big: true })}<div class="miss-x">MISS</div></div>`;
      await sleep(1e3);
      st.innerHTML = "";
    }
    function confetti() {
      const colors = ["#ffd23f", "#ff4d6d", "#4cc9f0", "#b388ff", "#64f58d"];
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
  var esc2 = esc;
  var STAR_W = { 1: 30, 2: 27, 3: 21, 4: 14, 5: 8 };
  function startBattle(root, cfg) {
    const S = getDB().settings;
    const qs = cfg.bank.questions;
    const starsAvail = [...new Set(qs.map((q) => q.star))].sort();
    const battleId = uid("battle");
    const usedQ = /* @__PURE__ */ new Set();
    let turn = 0, turnNo = 0, timer = null, remain = 0, over = false, busy2 = false, attackUsed = false, destroyed = false;
    let qState = null;
    let resolving = false, endQueued = false, revealing = false;
    const logLines = [];
    const history = [];
    const P = [mkPlayer(cfg.p1, false), mkPlayer(cfg.p2, cfg.mode === "ai")];
    P.forEach((p) => {
      p.handLimit = S.handSize;
      refill(p);
    });
    function mkPlayer(x, ai) {
      const st = statsOf2(x.student);
      return {
        ...st,
        maxHp: st.hp,
        name: x.student.name,
        studentNo: x.student.studentNo,
        className: x.student.className,
        user: x.user,
        ai,
        hand: [],
        defStar: 0,
        handLimit: S.handSize,
        next: { handDelta: 0, heal: 0, atkBuff: 0 },
        cur: { atkBuff: 0 },
        answered: 0,
        correct: 0,
        dmgDealt: 0
      };
    }
    function weighted(pairs) {
      const tot = pairs.reduce((a, p) => a + p[1], 0);
      let r = Math.random() * tot;
      for (const [v, w] of pairs) {
        if ((r -= w) < 0) return v;
      }
      return pairs[pairs.length - 1][0];
    }
    function pickQuestion(star) {
      const pool = qs.filter((q2) => q2.star === star);
      const fresh = pool.filter((q2) => !usedQ.has(q2.id));
      const q = (fresh.length ? fresh : pool)[rand((fresh.length ? fresh : pool).length)];
      usedQ.add(q.id);
      return q;
    }
    function drawCard(forceAtk = false) {
      const type = forceAtk ? "atk" : weighted([["atk", 42], ["def", 32], ["skl", 26]]);
      const star = weighted(starsAvail.map((s) => [s, STAR_W[s]]));
      const c = { uid: uid("c"), type, star, q: pickQuestion(star) };
      if (type === "skl") c.skill = weighted([["draw", 1], ["jam", 1], ["heal", 1], ["power", 1]]);
      return c;
    }
    function refill(p) {
      const need = p.handLimit - p.hand.length;
      for (let i = 0; i < need; i++) {
        const last = i === need - 1;
        p.hand.push(drawCard(last && !p.hand.some((c) => c.type === "atk")));
      }
      if (p.hand.length && !p.hand.some((c) => c.type === "atk")) p.hand[p.hand.length - 1] = drawCard(true);
    }
    root.innerHTML = battleShellHTML({ roomName: cfg.room.name, roomCode: cfg.room.code, modeLabel: cfg.mode === "ai" ? "對戰電腦代打" : "同機雙人" });
    const $ = (s) => root.querySelector(s);
    const FX = makeFx(root);
    const B = FX.B;
    B.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "end") return humanEnd();
      if (act === "quit") return quit();
      const card = e.target.closest(".hand .card");
      if (card) onCardClick(Number(card.dataset.idx), card);
    });
    const viewer = () => cfg.mode === "ai" ? 0 : turn;
    const humanTurn = () => !P[turn].ai;
    function refresh() {
      if (destroyed) return;
      const m = viewer(), o = 1 - m;
      const top = $(".pl.top"), bot = $(".pl.bottom");
      top.dataset.p = o;
      bot.dataset.p = m;
      top.innerHTML = panelHTML(P[o], { active: turn === o, top: true, handCount: P[o].hand.length, tag: P[o].ai ? "・電腦代打" : "" });
      bot.innerHTML = panelHTML(P[m], { active: turn === m, top: false, handCount: P[m].hand.length, tag: P[m].ai ? "・電腦代打" : "" });
      const me = P[m];
      const myTurn = turn === m && humanTurn() && !over && !revealing;
      $(".hand").innerHTML = me.hand.map((c, i) => cardHTML(c, { idx: i, disabled: !myTurn || c.type === "atk" && attackUsed })).join("");
      $(".hand").classList.toggle("waiting", !myTurn);
      $(".end-turn").disabled = !myTurn || busy2;
      $(".turn-no").textContent = `第 ${turnNo} 回合`;
      $(".turn-who").textContent = over ? "對戰結束" : `${P[turn].name} 行動中`;
      $(".hint").innerHTML = revealing ? "📖 公布本回合答案中…" : !myTurn ? P[turn].ai ? "對手行動中…" : "" : attackUsed ? "已出攻擊牌，可繼續出防禦／技能牌，或按「回合結束」" : "點卡牌作答：每回合可出 <b>1 張攻擊牌</b>，防禦／技能牌不限";
      $(".blog").innerHTML = logLines.slice(-7).reverse().map((l) => `<li class="${l.cls || ""}">${l.html}</li>`).join("");
    }
    function blog(html, cls = "") {
      logLines.push({ html, cls });
      refresh();
    }
    const setTimerUI2 = () => setTimerUI(root, remain, S.turnSeconds);
    function startTimer() {
      clearInterval(timer);
      remain = S.turnSeconds;
      setTimerUI2();
      const t0 = Date.now();
      timer = setInterval(() => {
        remain = S.turnSeconds - (Date.now() - t0) / 1e3;
        if (remain <= 0) {
          remain = 0;
          setTimerUI2();
          clearInterval(timer);
          onTimeout();
          return;
        }
        setTimerUI2();
      }, 200);
    }
    function onTimeout() {
      if (over || destroyed) return;
      blog(`⏰ 時間到！${esc2(P[turn].name)}${attackUsed ? "" : " 放棄攻擊"}`, "warn");
      if (qState) qState.resolve(-1, true);
      else if (resolving) endQueued = true;
      else setTimeout(() => endTurn(), 300);
    }
    function startTurn() {
      if (over || destroyed) return;
      turnNo++;
      attackUsed = false;
      busy2 = false;
      resolving = false;
      endQueued = false;
      const p = P[turn];
      const n = p.next;
      p.next = { handDelta: 0, heal: 0, atkBuff: 0 };
      p.cur = { atkBuff: n.atkBuff };
      p.handLimit = clamp(S.handSize + n.handDelta, S.handMin, S.handMax);
      let discarded = 0;
      while (p.hand.length > p.handLimit) {
        p.hand.splice(rand(p.hand.length), 1);
        discarded++;
      }
      refill(p);
      startTimer();
      refresh();
      FX.banner(`第 ${turnNo} 回合`, `${p.name} 的回合`);
      if (n.heal) {
        const before = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + n.heal);
        const idx = turn, got = p.hp - before;
        setTimeout(() => {
          if (got > 0) {
            FX.heal(idx, got);
            blog(`💚 ${esc2(p.name)} 回復 ${got} HP`, "good");
          } else blog(`💚 ${esc2(p.name)} 治癒生效，但血量已滿`, "dim");
        }, 700);
      }
      if (discarded) blog(`🌀 ${esc2(p.name)} 受到干擾，棄掉 ${discarded} 張手牌`, "bad");
      if (n.handDelta > 0) blog(`🃏 ${esc2(p.name)} 增援生效，手牌上限 ${p.handLimit}`, "good");
      if (n.atkBuff) blog(`🔥 ${esc2(p.name)} 強化生效，攻擊力 +${Math.round(n.atkBuff * 100)}%`, "good");
      if (p.ai) setTimeout(aiTurn, 1500);
    }
    async function endTurn() {
      if (over || destroyed || revealing) return;
      clearInterval(timer);
      closeQuestion();
      const cur = P[turn], opp = P[1 - turn];
      const items = history.filter((h) => h.turnNo === turnNo);
      const secs = Number(S.revealSeconds) || 0;
      if (items.length && secs > 0) {
        revealing = true;
        busy2 = true;
        refresh();
        await showReveal($(".qlayer"), { turnNo, name: cur.name, items, secs, chooser: cur.ai ? "對手選" : "你選", isAlive: () => !destroyed });
        revealing = false;
        busy2 = false;
        if (over || destroyed) return;
      }
      if (!attackUsed) blog(`${esc2(cur.name)} 本回合沒有出攻擊牌`, "dim");
      opp.defStar = 0;
      cur.cur = { atkBuff: 0 };
      turn = 1 - turn;
      startTurn();
    }
    function humanEnd() {
      if (!humanTurn() || busy2 || over || revealing) return;
      endTurn();
    }
    function onCardClick(i, el) {
      if (over || busy2) return;
      const p = P[turn];
      if (p.ai || viewer() !== turn) return;
      const c = p.hand[i];
      if (!c) return;
      if (c.type === "atk" && attackUsed) {
        el.classList.remove("nope");
        void el.offsetWidth;
        el.classList.add("nope");
        FX.toastIn("每回合只能使用一張攻擊牌");
        return;
      }
      openQuestion(p, c);
    }
    function openQuestion(p, c) {
      busy2 = true;
      refresh();
      const t0 = Date.now();
      const layer = $(".qlayer");
      layer.innerHTML = questionHTML(c, p);
      layer.classList.add("open");
      setTimerUI2();
      const done = (k, timeout = false) => {
        if (!qState || qState.card !== c) return;
        qState = null;
        const ok = k === c.q.answer;
        markAnswer(layer, k, c.q.answer, c.q.explain, timeout);
        recordAnswer(p, c, k, Date.now() - t0, timeout);
        resolving = true;
        if (timeout) {
          const ix = p.hand.indexOf(c);
          if (ix >= 0) p.hand.splice(ix, 1);
          setTimeout(() => {
            closeQuestion();
            resolving = false;
            endTurn();
          }, 1300);
          return;
        }
        setTimeout(() => {
          closeQuestion();
          resolveCard(p, c, ok);
        }, ok ? 1100 : 1900);
      };
      qState = { card: c, resolve: done };
      layer.querySelectorAll(".opt").forEach((b) => b.addEventListener("click", () => done(Number(b.dataset.k))));
      layer.querySelector(".q-cancel").addEventListener("click", () => {
        qState = null;
        closeQuestion();
        busy2 = false;
        refresh();
      });
    }
    function closeQuestion() {
      const layer = $(".qlayer");
      if (!layer) return;
      layer.classList.remove("open");
      layer.innerHTML = "";
    }
    function recordAnswer(p, c, chosen, ms, timeout) {
      p.answered++;
      if (chosen === c.q.answer) p.correct++;
      history.push({ pi: P.indexOf(p), ai: p.ai, turnNo, type: c.type, star: c.star, skill: c.skill, q: c.q, chosen, timeout: !!timeout });
      if (p.ai) return;
      addLog("answer", p.user, {
        battleId,
        roomId: cfg.room.id,
        roomName: cfg.room.name,
        bankId: cfg.bank.id,
        questionId: c.q.id,
        questionText: c.q.text,
        subject: c.q.subject || "",
        star: c.star,
        cardType: c.type,
        chosen,
        correctIndex: c.q.answer,
        correct: chosen === c.q.answer,
        timeout: !!timeout,
        timeMs: ms
      });
    }
    async function resolveCard(p, c, ok) {
      resolving = true;
      const i = P.indexOf(p);
      const idx = p.hand.indexOf(c);
      if (idx >= 0) p.hand.splice(idx, 1);
      if (c.type === "atk") attackUsed = true;
      refresh();
      if (!ok) {
        await FX.miss(c);
        blog(`✘ ${esc2(p.name)} 答錯，${TYPE[c.type].name}牌失效`, "bad");
      } else if (c.type === "atk") {
        await doAttack(i, c);
      } else if (c.type === "def") {
        p.defStar = Math.max(p.defStar, c.star);
        await FX.shield(i, c.star);
        blog(`🛡 ${esc2(p.name)} 架起 ${c.star}★ 防禦（可抵擋 ${p.def * p.defStar}）`, "def");
      } else {
        const s = c.star, o = P[1 - i];
        if (c.skill === "draw") p.next.handDelta += s >= 4 ? 2 : 1;
        if (c.skill === "jam") o.next.handDelta -= s >= 4 ? 2 : 1;
        if (c.skill === "heal") p.next.heal += p.atk * s;
        if (c.skill === "power") p.next.atkBuff += s * 0.1;
        await FX.skill(c.skill === "jam" ? 1 - i : i, c.skill, s);
        blog(`✨ ${esc2(p.name)} 發動【${SKILLS[c.skill].name}】：${SKILLS[c.skill].desc(s)}`, "skl");
      }
      busy2 = false;
      resolving = false;
      refresh();
      if (endQueued) {
        endQueued = false;
        endTurn();
      }
    }
    async function doAttack(i, c) {
      const a = P[i], o = P[1 - i];
      const atk = Math.round(a.atk * (1 + a.cur.atkBuff));
      const raw2 = atk * c.star, block = o.def * o.defStar;
      const dmg = Math.max(0, raw2 - block);
      await FX.attack(i, 1 - i, c.star, dmg, block);
      o.hp = Math.max(0, o.hp - dmg);
      a.dmgDealt += dmg;
      blog(`⚔ ${esc2(a.name)} 攻擊！${atk} × ${c.star}★ − ${o.defStar ? `${o.def} × ${o.defStar}★` : "0"} = <b>${dmg}</b>`, "atk");
      refresh();
      if (o.hp <= 0) finish(i);
    }
    async function aiTurn() {
      const myNo = turnNo;
      const p = P[turn];
      const alive = () => !over && !destroyed && turnNo === myNo;
      const prob = (c) => clamp(0.92 - 0.11 * (c.star - 1) + (p.atk - 75) / 300, 0.3, 0.95);
      const playAI = async (c) => {
        if (!alive()) return;
        busy2 = true;
        refresh();
        const st = $(".stage");
        st.innerHTML = `<div class="ai-play">${cardHTML(c, { big: true })}<div class="ai-think">對手作答中<i>.</i><i>.</i><i>.</i></div></div>`;
        await sleep(1300 + rand(1300));
        if (!alive()) return;
        const ok = Math.random() < prob(c);
        const chosen = ok ? c.q.answer : [0, 1, 2, 3].filter((k) => k !== c.q.answer)[rand(3)];
        recordAnswer(p, c, chosen, 0, false);
        st.querySelector(".ai-think").innerHTML = ok ? '<b class="ok">答對！</b>' : '<b class="ng">答錯！</b>';
        await sleep(700);
        st.innerHTML = "";
        await resolveCard(p, c, ok);
        await sleep(500);
      };
      const def = p.hand.filter((c) => c.type === "def").sort((a, b) => b.star - a.star)[0];
      if (def && Math.random() < 0.75) await playAI(def);
      const sk = p.hand.find((c) => c.type === "skl");
      if (sk && Math.random() < 0.6) await playAI(sk);
      const atks = p.hand.filter((c) => c.type === "atk");
      if (atks.length) {
        atks.sort((a, b) => b.star - a.star);
        await playAI(Math.random() < 0.6 ? atks[0] : atks[rand(atks.length)]);
      }
      await sleep(700);
      if (alive()) endTurn();
    }
    function finish(winner) {
      over = true;
      clearInterval(timer);
      busy2 = false;
      const w = P[winner];
      P.forEach((p, i) => {
        if (p.ai) return;
        addLog("battle_end", p.user, {
          battleId,
          roomId: cfg.room.id,
          roomName: cfg.room.name,
          result: i === winner ? "win" : "lose",
          opponent: P[1 - i].name,
          opponentAI: P[1 - i].ai,
          turns: turnNo,
          answered: p.answered,
          correctCount: p.correct,
          dmgDealt: p.dmgDealt
        });
      });
      refresh();
      const human = cfg.mode === "ai" ? P[0] : w;
      const win = cfg.mode !== "ai" || winner === 0;
      setTimeout(() => {
        if (destroyed) return;
        showResult($(".qlayer"), {
          win,
          title: win ? "VICTORY" : "DEFEAT",
          sub: cfg.mode === "ai" ? win ? "你贏了！" : "再接再厲！" : w.name + " 獲勝！",
          stats: [[turnNo, "回合"], [human.answered, "作答"], [human.correct, "答對"], [human.dmgDealt, "總傷害"]],
          history,
          players: P,
          startPi: cfg.mode === "ai" ? 0 : winner,
          showPlayerTabs: cfg.mode !== "ai",
          chooserFor: () => "你選",
          onAgain: () => cfg.onRematch?.(),
          onBack: () => cfg.onExit?.()
        });
        if (win) FX.confetti();
      }, 900);
    }
    async function quit() {
      if (!over && !await ask("確定要離開對戰嗎？本場會記錄為中途離開。", { ok: "離開", cancel: "繼續對戰", danger: true })) return;
      if (!over) P.forEach((p) => {
        if (!p.ai) addLog("battle_end", p.user, { battleId, roomId: cfg.room.id, roomName: cfg.room.name, result: "quit", turns: turnNo, answered: p.answered, correctCount: p.correct, dmgDealt: p.dmgDealt });
      });
      destroy();
      cfg.onExit?.();
    }
    function destroy() {
      destroyed = true;
      over = true;
      clearInterval(timer);
    }
    blog(`⚔ 對戰開始！${esc2(P[0].name)} VS ${esc2(P[1].name)}`, "sys");
    startTurn();
    return { destroy };
  }
  function questionHTML(c, p, { atkBuff } = {}) {
    const buff = atkBuff ?? p.cur.atkBuff;
    return `
    <div class="qmodal t-${c.type}">
      <div class="q-card">${cardHTML(c, { big: true })}
        <div class="q-effect">${c.type === "atk" ? `答對：攻擊力 ${Math.round(p.atk * (1 + buff))} × ${c.star}★ − 對方防禦` : c.type === "def" ? `答對：對手下一次攻擊時，扣除你的防禦 ${p.def} × ${c.star}★` : `答對：${SKILLS[c.skill].desc(c.star)}`}</div>
      </div>
      <div class="q-body">
        <div class="q-meta"><span class="chip">${esc2(c.q.subject || "題目")}</span><span class="chip star">${"★".repeat(c.star)}</span><span class="q-timer"></span></div>
        <div class="q-text">${esc2(c.q.text)}</div>
        <div class="q-opts">${c.q.options.map((o, k) => `<button class="opt" data-k="${k}"><b>${"ABCD"[k]}</b><span>${esc2(o)}</span></button>`).join("")}</div>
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
    if (ex) ex.innerHTML = timeout ? "⏰ 時間到，未作答" : ok ? `<b class="ok">✔ 答對了！</b> ${esc2(explain || "")}` : `<b class="ng">✘ 答錯了</b> 正確答案是 ${"ABCD"[answer]}。${esc2(explain || "")}`;
  }

  // ../js/online.js
  function startOnlineBattle(root, { battleId, user, onExit }) {
    let view = null, room = null, review = null, online = [true, true], mode = "online";
    let offset = 0;
    let destroyed = false, animating = false, resultShown = false, lastTick = 0, lastTurnNo = 0;
    let qOpen = null;
    const queue = [];
    let timer = null;
    root.innerHTML = '<div class="online-wait panel"><div class="spinner"></div><p>連線到對戰房間…</p></div>';
    let $ = (s) => root.querySelector(s), FX = null;
    const conn = connect("/ws/battle/" + battleId, user, {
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
    const me = () => view.me, opp = () => 1 - view.me;
    const myTurn = () => view && !view.over && view.turn === me() && now() >= view.revealUntil;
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
      if (m.t === "oppOpen") {
        $(".stage").innerHTML = `<div class="ai-play">${cardHTML(m.card, { big: true })}<div class="ai-think">${esc(view.P[opp()].name)} 作答中<i>.</i><i>.</i><i>.</i></div></div>`;
        return;
      }
      if (m.t === "oppCancel") {
        $(".stage").innerHTML = "";
        return;
      }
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
        const mine = ev.pi === me();
        if (mine && qOpen) {
          markAnswer($(".qlayer"), ev.chosen, ev.answer, ev.explain, false);
          await sleep(ev.ok ? 1100 : 1900);
          closeQuestion();
        } else if (!mine) {
          const st = $(".stage");
          st.innerHTML = `<div class="ai-play">${cardHTML(ev.card, { big: true })}<div class="ai-think">${ev.ok ? '<b class="ok">答對！</b>' : '<b class="ng">答錯！</b>'}</div></div>`;
          await sleep(900);
          st.innerHTML = "";
        }
        const c = ev.card;
        if (!ev.ok) await FX.miss(c);
        else if (c.type === "atk") {
          await FX.attack(ev.pi, 1 - ev.pi, c.star, ev.dmg, ev.block);
          view.P[1 - ev.pi].hp = nextView.P[1 - ev.pi].hp;
          render();
        } else if (c.type === "def") await FX.shield(ev.pi, c.star);
        else await FX.skill(c.skill === "jam" ? 1 - ev.pi : ev.pi, c.skill, c.star);
      } else if (ev.e === "turnEnd") {
        closeQuestion();
        $(".stage").innerHTML = "";
        const left = (nextView.revealUntil - now()) / 1e3;
        if (ev.reveal.length && left > 0.3) {
          view = { ...view, turn: -1 };
          render();
          await showReveal($(".qlayer"), {
            turnNo: ev.turnNo,
            name: view.P[ev.pi].name,
            items: ev.reveal,
            secs: left,
            chooser: ev.pi === me() ? "你選" : "對手選",
            isAlive: () => !destroyed
          });
        }
      } else if (ev.e === "turnStart") {
        FX.banner(`第 ${ev.turnNo} 回合`, ev.pi === me() ? "輪到你了！" : `${nextView.P[ev.pi].name} 的回合`);
      } else if (ev.e === "heal" && ev.amount > 0) FX.heal(ev.pi, ev.amount);
      else if (ev.e === "quit") FX.toastIn(ev.pi === me() ? "你離開了對戰" : "對手離開了對戰");
      else if (ev.e === "abandon") FX.toastIn("對手離線太久，對戰結束");
    }
    function render() {
      if (!FX || destroyed || !view) return;
      const m = me(), o = opp();
      const top = $(".pl.top"), bot = $(".pl.bottom");
      top.dataset.p = o;
      bot.dataset.p = m;
      const off = '<span class="eff bad">📴 離線中</span>';
      top.innerHTML = panelHTML(view.P[o], { active: view.turn === o, top: true, handCount: view.P[o].handCount, status: online[o] ? "" : off });
      bot.innerHTML = panelHTML(view.P[m], { active: view.turn === m, top: false, handCount: view.P[m].hand.length });
      const mine = myTurn();
      $(".hand").innerHTML = view.P[m].hand.map((c) => cardHTML(c, { idx: c.id, disabled: !mine || c.type === "atk" && view.attackUsed })).join("");
      $(".hand").classList.toggle("waiting", !mine);
      $(".end-turn").disabled = !mine || !!qOpen;
      $(".turn-no").textContent = `第 ${view.turnNo} 回合`;
      $(".turn-who").textContent = view.over ? "對戰結束" : view.turn < 0 ? "公布答案中" : `${view.P[view.turn].name} 行動中`;
      $(".hint").innerHTML = view.over ? "" : view.turn < 0 || now() < view.revealUntil ? "📖 公布本回合答案中…" : !mine ? `等待 ${esc(view.P[o].name)} 出牌…` : view.attackUsed ? "已出攻擊牌，可繼續出防禦／技能牌，或按「回合結束」" : "點卡牌作答：每回合可出 <b>1 張攻擊牌</b>，防禦／技能牌不限";
      $(".blog").innerHTML = view.log.slice(-7).reverse().map((l) => `<li class="${l.cls || ""}">${esc(l.text)}</li>`).join("");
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
      if (myTurn() && $(".hand").classList.contains("waiting") && !animating) render();
    }
    function onCard(id, el) {
      if (!myTurn() || qOpen || animating) return;
      const c = view.P[me()].hand.find((x) => x.id === id);
      if (!c) return;
      if (c.type === "atk" && view.attackUsed) {
        el.classList.remove("nope");
        void el.offsetWidth;
        el.classList.add("nope");
        return FX.toastIn("每回合只能使用一張攻擊牌");
      }
      qOpen = { card: id, sent: false };
      conn.send({ t: "open", card: id });
    }
    function showQuestion(id) {
      const c = view.P[me()].hand.find((x) => x.id === id);
      if (!c) return;
      const layer = $(".qlayer");
      layer.innerHTML = questionHTML(c, view.P[me()]);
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
      const m = me(), P = view.P;
      const win = view.winner === m;
      const reason = view.endReason === "quit" ? win ? "對手離開了對戰" : "你離開了對戰" : view.endReason === "abandon" ? win ? "對手離線太久" : "你離線太久" : "";
      setTimeout(() => {
        if (destroyed) return;
        showResult($(".qlayer"), {
          win,
          title: view.winner < 0 ? "DRAW" : win ? "VICTORY" : "DEFEAT",
          sub: (view.winner < 0 ? "對戰中止" : win ? "你贏了！" : "再接再厲！") + (reason ? `（${reason}）` : ""),
          stats: [[view.turnNo, "回合"], [P[m].answered, "作答"], [P[m].correct, "答對"], [P[m].dmgDealt, "總傷害"]],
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
    }
    void TYPE;
    void SKILLS;
    return { destroy };
  }

  // ../js/app.js
  var esc3 = esc;
  var CLOUD2 = CLOUD;
  var app = document.getElementById("app");
  var topbar = document.getElementById("topbar");
  var cleanup = null;
  var pendingBattle = null;
  var navSeq = 0;
  var ROLE = { student: "學生", teacher: "老師", admin: "註冊組" };
  var session = {
    get() {
      try {
        return JSON.parse(sess.getItem("xueba_user"));
      } catch {
        return null;
      }
    },
    set(u) {
      u ? sess.setItem("xueba_user", JSON.stringify(u)) : sess.removeItem("xueba_user");
    }
  };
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
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsText(file, "utf-8");
  });
  var fmtTime = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  var pct2 = pct;
  var loadingHTML = (t = "載入中…") => `<div class="panel loading-box"><div class="spinner"></div><p>${t}</p></div>`;
  var fmt1 = (n) => Number.isFinite(n) ? (Math.round(n * 10) / 10).toString() : "—";
  async function page(fn) {
    const my = ++navSeq;
    const alive = () => my === navSeq;
    try {
      await fn(alive);
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      if (e.status === 401) {
        session.set(null);
        toast("登入已過期，請重新登入", "bad");
        return go("#/");
      }
      app.innerHTML = `<section class="page"><div class="panel warnbox"><b>⚠ ${esc3(e.message || "發生錯誤")}</b><p><button class="btn ghost sm" onclick="location.reload()">重新整理</button></p></div></section>`;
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
  window.addEventListener("xueba-storage-full", () => toast("瀏覽器儲存空間已滿，請到「註冊組 › 資料備份」匯出紀錄後再清除。", "bad"));
  function route() {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    document.getElementById("modal-root").innerHTML = "";
    const user = session.get();
    const [, name = "", arg = ""] = location.hash.split("/");
    renderTop(user, name);
    if (!user) return viewLogin();
    document.body.dataset.view = name || "home";
    switch (name) {
      case "room":
        return viewRoom(decodeURIComponent(arg));
      case "battle":
        return viewBattle();
      case "teacher":
        return user.role === "student" ? go("#/home") : viewTeacher(arg || "rooms");
      case "admin":
        return user.role !== "admin" ? go("#/home") : viewAdmin(arg || "grades");
      case "analytics":
        return user.role === "student" ? go("#/home") : viewAnalyticsPage();
      default:
        if (user.role === "student") return viewStudentHome();
        if (user.role === "teacher") return go("#/teacher/rooms");
        return go("#/admin/grades");
    }
  }
  function renderTop(user, name) {
    document.body.dataset.view = user ? name || "home" : "login";
    if (!user) {
      topbar.innerHTML = "";
      return;
    }
    const links = user.role === "student" ? [["#/home", "🏠 大廳"]] : user.role === "teacher" ? [["#/teacher/rooms", "🏟 教室"], ["#/teacher/banks", "📚 題庫"], ["#/analytics", "📊 學習分析"]] : [["#/admin/grades", "📥 成績匯入"], ["#/admin/settings", "⚙ 數值設定"], ["#/teacher/rooms", "🏟 教室"], ["#/teacher/banks", "📚 題庫"], ["#/analytics", "📊 學習分析"], ["#/admin/data", "💾 資料"]];
    topbar.innerHTML = `
    <a class="logo" href="#/home"><span>學霸</span><small>XUEBA</small></a>
    <nav>${links.map(([h, t]) => `<a href="${h}" class="${location.hash.startsWith(h) ? "on" : ""}">${t}</a>`).join("")}</nav>
    <div class="me"><span class="role r-${user.role}">${ROLE[user.role]}</span><b>${esc3(user.name)}</b><button class="btn ghost sm" id="logout">登出</button></div>`;
    topbar.querySelector("#logout").onclick = async () => {
      if (!CLOUD2) addLog("logout", user);
      session.set(null);
      sess.removeItem("xueba_online_battle");
      await signOutAll();
      go("#/");
    };
  }
  function viewLogin() {
    navSeq++;
    const cards = `
    <div class="login-cards">
      ${cardHTML({ type: "atk", star: 3, q: { text: "解方程式 2x + 6 = 20，x = ？" } })}
      ${cardHTML({ type: "def", star: 4, q: { text: "The book, ___ cover is red, is mine." } })}
      ${cardHTML({ type: "skl", star: 5, skill: "heal", q: { text: "「蒹葭蒼蒼，白露為霜」出自？" } })}
    </div>`;
    const hero = '<div class="hero-logo"><h1 data-text="學霸">學霸</h1><p>XUEBA・用你的實力，打出你的成績</p></div>';
    if (CLOUD2) {
      const dev = CONFIG.authMode === "dev";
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
        try {
          r = await api("GET", "me");
        } catch (e) {
          await signOutAll();
          throw e;
        }
        const m = r.me;
        const u = { id: m.uid, role: m.role, name: m.name, studentNo: m.studentNo || "", className: m.className || "", email: m.email || "" };
        session.set(u);
        api("POST", "login").catch(() => {
        });
        go("#/home");
      };
      if (dev) app.querySelector("#devlogin").onsubmit = (e) => {
        e.preventDefault();
        const btn = e.target.querySelector("button");
        busy(btn, async () => {
          signInDev(String(new FormData(e.target).get("id")).trim());
          await finish();
        });
      };
      else app.querySelector("#glogin").onclick = (e) => busy(e.target, async () => {
        try {
          await signInGoogle();
        } catch (err) {
          if (/popup-closed|cancelled-popup/.test(err.code || "")) return;
          if (/popup-blocked/.test(err.code || "")) throw new Error("瀏覽器擋住了登入視窗，請允許這個網站開啟彈出視窗後再試一次");
          if (/unauthorized-domain/.test(err.code || "")) throw new Error("這個網址還沒加入 Firebase 的「授權網域」，請管理者到 Firebase 主控台設定");
          throw new Error("登入失敗：" + (err.message || err));
        }
        await finish();
      });
      return;
    }
    const staff = getDB().users;
    app.innerHTML = `
  <section class="login">${hero}
    <div class="login-box panel">
      <div class="tabs"><button class="on" data-tab="stu">我是學生</button><button data-tab="staff">老師／註冊組</button></div>
      <form class="tab-body" data-body="stu">
        <label>學號<input name="no" required placeholder="例如 11201" autocomplete="off"></label>
        <label>姓名<input name="name" required placeholder="例如 陳冠宇" autocomplete="off"></label>
        <button class="btn primary big">進入戰場 ⚔</button>
        <p class="note">試玩：學號 <code>11201</code>、姓名 <code>陳冠宇</code>（或 11202 林欣妤…）</p>
        ${local.persistent ? "" : '<p class="note warn-note">⚠ 目前是預覽環境，資料不會保存，重新整理頁面就會回到示範資料。</p>'}
      </form>
      <form class="tab-body hidden" data-body="staff">
        <label>帳號<select name="acc">${staff.map((u) => `<option value="${u.id}">${esc3(u.name)}（${ROLE[u.role]}）</option>`).join("")}</select></label>
        <button class="btn primary big">登入</button>
        <p class="note">試玩版：免密碼直接選帳號。正式版改用學校 Google 帳號登入。</p>
      </form>
    </div>${cards}
  </section>`;
    app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => {
      app.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
      app.querySelectorAll(".tab-body").forEach((f) => f.classList.toggle("hidden", f.dataset.body !== b.dataset.tab));
    });
    app.querySelector('[data-body="stu"]').onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const s = findStudent(f.get("no"));
      if (!s || s.name !== String(f.get("name")).trim()) return toast("查無此學生，請確認學號與姓名", "bad");
      const u = { id: "stu_" + s.studentNo, role: "student", name: s.name, studentNo: s.studentNo, className: s.className };
      session.set(u);
      addLog("login", u);
      go("#/home");
    };
    app.querySelector('[data-body="staff"]').onsubmit = (e) => {
      e.preventDefault();
      const u = staff.find((x) => x.id === new FormData(e.target).get("acc"));
      session.set({ id: u.id, role: u.role, name: u.name });
      addLog("login", u);
      go("#/home");
    };
  }
  function statBlock(stu) {
    const s = settingsNow(), st = statsOf3(stu);
    const avg = avgOf(stu, s);
    const has = (v) => v !== null && v !== void 0 && v !== "" && Number.isFinite(Number(v));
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
    page(async (alive) => {
      const { grade: stu, record: rec } = await studentHome(u);
      if (!alive()) return;
      if (!stu) {
        session.set(null);
        return go("#/");
      }
      app.innerHTML = `
    <section class="page">
      <div class="player-hero panel">
        ${avatarHTML(stu.name, "xl")}
        <div class="ph-info">
          <div class="ph-name">${esc3(stu.name)} <small>${esc3(stu.className)}・${esc3(stu.studentNo)}</small></div>
          <div class="ph-exam">依據：${esc3(stu.exam || "最近一次段考")}</div>
          ${statBlock(stu)}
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
      bindRoomFinder();
    });
  }
  function roomFinderHTML() {
    return `
  <div class="panel">
    <div class="sec-head"><h2>🏟 進入教室</h2>
      <form class="code-join"><input name="code" inputmode="numeric" maxlength="6" placeholder="輸入 6 位數教室編號"><button class="btn primary">進入</button></form>
    </div>
    <input class="search" id="roomq" placeholder="${CLOUD2 ? "🔍 輸入教室名稱的開頭搜尋…" : "🔍 搜尋教室名稱…"}">
    <div class="room-list" id="roomlist"></div>
  </div>`;
  }
  function bindRoomFinder() {
    const list = app.querySelector("#roomlist");
    let seq = 0, timer = null;
    const draw = async (q) => {
      const my = ++seq;
      let rooms;
      try {
        rooms = await searchRooms2(q);
      } catch (e) {
        list.innerHTML = `<p class="empty">${esc3(e.message)}</p>`;
        return;
      }
      if (my !== seq) return;
      const recent = CLOUD2 && !String(q || "").trim();
      list.innerHTML = (recent && rooms.length ? '<p class="note list-note">最近進過的教室</p>' : "") + (rooms.length ? rooms.map((r) => `<a class="room-card" href="#/room/${encodeURIComponent(r.id)}">
        <div class="rc-code">#${esc3(r.code)}</div>
        <div class="rc-name">${esc3(r.name)}</div>
        <div class="rc-meta">📚 ${esc3(r.bankName || "題庫")}${r.count ? `・${r.count} 題` : ""}</div>
        <div class="rc-meta">👩‍🏫 ${esc3(r.ownerName || "")}</div></a>`).join("") : `<p class="empty">${recent ? "輸入老師給的 6 位數教室編號，或用教室名稱搜尋。" : "找不到符合的教室"}</p>`);
    };
    draw("");
    app.querySelector("#roomq").oninput = (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => draw(e.target.value), CLOUD2 ? 400 : 0);
    };
    app.querySelector(".code-join").onsubmit = (e) => {
      e.preventDefault();
      const code = new FormData(e.target).get("code").trim();
      if (!/^\d{6}$/.test(code)) return toast("教室編號是 6 位數字", "bad");
      busy(e.target.querySelector("button"), async () => {
        const r = await getRoom(code);
        if (!r) return toast("找不到這個教室編號", "bad");
        go("#/room/" + encodeURIComponent(r.id));
      });
    };
  }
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
    page(async (alive) => {
      const room = await getRoom(id);
      if (!alive()) return;
      if (!room) {
        toast("教室不存在", "bad");
        return go("#/home");
      }
      if (CLOUD2) await settings();
      if (!alive()) return;
      enterRoom(room, u);
      const s = settingsNow();
      const bank = room.bank;
      const counts = bank?.stars || [0, 0, 0, 0, 0];
      const noQ = !bank || !bank.count;
      const head = `
      <div class="room-head panel">
        <div><div class="rh-code">教室編號 <b>#${esc3(room.code)}</b></div><h1>${esc3(room.name)}</h1>
          <div class="rh-bank">📚 使用題庫：<b>${esc3(bank?.name || "（題庫已刪除）")}</b></div></div>
        <div class="star-dist">${counts.map((c, i) => `<div><span>${"★".repeat(i + 1)}</span><b>${c}</b></div>`).join("")}</div>
      </div>`;
      if (noQ) {
        app.innerHTML = `<section class="page">${head}<div class="panel warnbox">這個教室的題庫沒有題目，請老師先匯入題庫。</div></section>`;
        return;
      }
      if (CLOUD2) return roomCloud(room, u, head, s);
      return roomDemo(room, u, head, s);
    });
  }
  function roomCloud(room, u, head, s) {
    if (u.role !== "student") {
      app.innerHTML = `<section class="page">${head}
      <div class="room-grid"><div class="panel"><h2>👩‍🏫 給老師</h2>
        <p>請學生用自己的學校帳號登入，輸入教室編號 <b class="code">#${esc3(room.code)}</b> 進入。</p>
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
    app.querySelector("#aistart").onclick = (e) => busy(e.target, async () => {
      const battleId = await startAiBattle(room);
      pendingBattle = { online: true, battleId, room: { id: room.id, code: room.code, name: room.name }, mode: "ai" };
      go("#/battle");
    });
    bindLobby(room, u, { list: app.querySelector("#opplist"), onModeChange: (online) => {
      app.querySelector("#aibox").hidden = online;
      app.querySelector("#onlinebox").hidden = !online;
    } });
  }
  function bindLobby(room, u, { list, onModeChange, drawOffline }) {
    let lobby = null, onlineList = [], waitBox = null, incoming = null;
    const lobbyStatus = app.querySelector(".lobby-status");
    const curMode = () => app.querySelector('input[name="mode"]:checked').value;
    const q = () => app.querySelector("#oppq")?.value || "";
    const drawOnline = () => {
      const t = q().trim();
      const arr = onlineList.filter((s) => s.studentNo !== u.studentNo && (!t || s.name.includes(t) || s.studentNo.includes(t) || (s.className || "").includes(t)));
      list.innerHTML = arr.map((s) => `<div class="opp">${avatarHTML(s.name)}<div><b>${esc3(s.name)}</b><small>${esc3(s.className)}・${esc3(s.studentNo)}</small>
        <div class="mini"><span class="online-dot">● 在線上</span></div></div>
        <button class="btn primary sm" data-online="${esc3(s.studentNo)}">挑戰</button></div>`).join("") || '<p class="empty">目前沒有其他同學在這個教室線上。<br>請同學在自己的裝置進入同一個教室，並選「連線對戰」。</p>';
    };
    const redraw = () => curMode() === "online" ? drawOnline() : drawOffline?.(q());
    const closeWait = () => {
      waitBox?.close();
      waitBox = null;
    };
    const startLobby = () => {
      if (lobby) return;
      lobbyStatus.hidden = false;
      lobbyStatus.textContent = "連線到教室大廳…";
      lobby = connect("/ws/lobby/" + room.code, u, {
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
            if (curMode() === "online") redraw();
          } else if (m.t === "challenged") {
            incoming?.close();
            incoming = modal("⚔ 有人向你挑戰！", `<p class="challenge-msg"><b>${esc3(m.from.className)} ${esc3(m.from.name)}</b> 想和你對戰</p>
            <div class="row"><button class="btn primary" id="acc">接受挑戰</button><button class="btn ghost" id="dec">拒絕</button></div>`);
            incoming.from = m.from.studentNo;
            incoming.el.querySelector("#acc").onclick = () => {
              lobby.send({ t: "accept", from: m.from.studentNo });
              incoming.el.innerHTML = '<p class="challenge-msg">開房中…</p>';
            };
            incoming.el.querySelector("#dec").onclick = () => {
              lobby.send({ t: "decline", from: m.from.studentNo });
              incoming.close();
              incoming = null;
            };
          } else if (m.t === "challenge_sent") {
            const who = onlineList.find((s) => s.studentNo === m.to);
            closeWait();
            waitBox = modal("等待回應", `<p class="challenge-msg">已向 <b>${esc3(who?.name || m.to)}</b> 送出挑戰，等待對方接受…</p><div class="row"><button class="btn ghost" id="cxl">取消挑戰</button></div>`);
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
            pendingBattle = { online: true, battleId: m.battleId, room: { id: room.id, code: room.code, name: room.name }, mode: "online" };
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
      redraw();
    });
    if (app.querySelector("#oppq")) app.querySelector("#oppq").oninput = () => redraw();
    list.addEventListener("click", (e) => {
      const on = e.target.closest("[data-online]")?.dataset.online;
      if (on && !lobby?.send({ t: "challenge", to: on })) toast("還沒連上教室大廳", "bad");
    });
  }
  function roomDemo(room, u, head, s) {
    const d = getDB();
    const me = u.role === "student" ? findStudent(u.studentNo) : null;
    const ends = d.logs.filter((l) => l.type === "battle_end" && l.roomId === room.id).slice(-8).reverse();
    const others = d.students.filter((x) => !me || x.studentNo !== me.studentNo);
    app.innerHTML = `
  <section class="page">${head}
    <div class="room-grid">
      <div class="panel">
        <h2>⚔ 選擇對手</h2>
        ${me ? "" : `<label class="pick">我方（玩家 1）<select id="p1">${d.students.map((x) => `<option value="${x.studentNo}">${esc3(x.className)} ${esc3(x.name)}</option>`).join("")}</select></label>`}
        <div class="mode-switch">
          <label><input type="radio" name="mode" value="ai" checked> 🤖 對手由電腦代打</label>
          <label><input type="radio" name="mode" value="local"> 👥 同一台裝置雙人輪流</label>
        </div>
        <input class="search" id="oppq" placeholder="🔍 搜尋同學姓名、學號或班級">
        <div class="opp-list" id="opplist"></div>
      </div>
      <div class="panel">
        <h2>📜 本教室最近戰況</h2>
        ${ends.length ? `<ul class="recent">${ends.map((l) => `<li><span class="res ${l.result}">${{ win: "勝", lose: "敗", quit: "離" }[l.result]}</span><b>${esc3(l.name)}</b> vs ${esc3(l.opponent || "—")}<small>${fmtTime(l.ts)}・答對 ${l.correctCount}/${l.answered}</small></li>`).join("")}</ul>` : '<p class="empty">還沒有人在這裡對戰，搶頭香！</p>'}
        ${rulesHTML(s)}
      </div>
    </div>
  </section>`;
    const list = app.querySelector("#opplist");
    const draw = (q) => {
      q = (q || "").trim();
      const arr = others.filter((x) => !q || x.name.includes(q) || x.studentNo.includes(q) || (x.className || "").includes(q));
      list.innerHTML = arr.map((x) => {
        const st = statsOf3(x);
        return `<div class="opp">${avatarHTML(x.name)}<div><b>${esc3(x.name)}</b><small>${esc3(x.className)}・${esc3(x.studentNo)}</small>
        <div class="mini"><span class="hp">❤ ${st.hp.toLocaleString()}</span><span class="atk">⚔ ${st.atk}</span><span class="def">🛡 ${st.def}</span></div></div>
        <button class="btn primary sm" data-opp="${x.studentNo}">挑戰</button></div>`;
      }).join("") || '<p class="empty">沒有符合的同學</p>';
    };
    draw("");
    app.querySelector("#oppq").oninput = (e) => draw(e.target.value);
    list.onclick = (e) => {
      const no = e.target.closest("[data-opp]")?.dataset.opp;
      if (!no) return;
      const mode = app.querySelector('input[name="mode"]:checked').value;
      const p1s = me || findStudent(app.querySelector("#p1").value);
      const p2s = findStudent(no);
      if (p1s.studentNo === p2s.studentNo) return toast("不能和自己對戰", "bad");
      const asUser = (x) => ({ id: "stu_" + x.studentNo, role: "student", name: x.name, studentNo: x.studentNo, className: x.className });
      const proxy = (x) => ({ ...asUser(x), id: u.id + "_as_" + x.studentNo, role: u.role, name: `${u.name}（代 ${x.name}）` });
      pendingBattle = {
        room,
        bank: bankForLocalBattle(room.bankId),
        mode,
        p1: { student: p1s, user: me ? u : proxy(p1s) },
        p2: { student: p2s, user: mode === "local" ? me ? asUser(p2s) : proxy(p2s) : null }
      };
      go("#/battle");
    };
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
    const u = session.get();
    const back = () => go("#/room/" + encodeURIComponent(cfg.room.id));
    if (cfg.online) {
      sess.setItem("xueba_online_battle", JSON.stringify(cfg));
      app.innerHTML = '<div id="battle-root"></div>';
      const ob = startOnlineBattle(app.querySelector("#battle-root"), { battleId: cfg.battleId, user: u, onExit: () => {
        pendingBattle = null;
        sess.removeItem("xueba_online_battle");
        back();
      } });
      cleanup = () => ob.destroy();
      return;
    }
    cfg.p1.user.id && addLog("battle_start", cfg.p1.user, { roomId: cfg.room.id, roomName: cfg.room.name, opponent: cfg.p2.student.name, mode: cfg.mode });
    if (cfg.mode === "local") addLog("battle_start", cfg.p2.user, { roomId: cfg.room.id, roomName: cfg.room.name, opponent: cfg.p1.student.name, mode: cfg.mode });
    app.innerHTML = '<div id="battle-root"></div>';
    const b = startBattle(app.querySelector("#battle-root"), { ...cfg, onExit: back, onRematch: () => go("#/battle") });
    cleanup = () => b.destroy();
  }
  function tabsHTML(base, tabs, cur) {
    return `<div class="page-tabs">${tabs.map(([k, t]) => `<a href="#/${base}/${k}" class="${k === cur ? "on" : ""}">${t}</a>`).join("")}</div>`;
  }
  function viewTeacher(tab) {
    const u = session.get();
    app.innerHTML = `<section class="page">${tabsHTML("teacher", [["rooms", "🏟 教室管理"], ["banks", "📚 題庫管理"]], tab)}<div id="tview">${loadingHTML()}</div></section>`;
    const v = app.querySelector("#tview");
    page((alive) => (tab === "banks" ? teacherBanks : teacherRooms)(v, u, alive));
  }
  async function teacherRooms(v, u, alive = () => true) {
    const [rooms, banks] = await Promise.all([staffRooms(u), listBanks()]);
    if (!alive()) return;
    const mine = (r) => r.ownerId === u.id || u.role === "admin";
    v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="newroom">
      <h2>➕ 建立教室</h2>
      <label>教室名稱<input name="name" required maxlength="30" placeholder="例如 一年一班 英文擂台"></label>
      <label>使用題庫<select name="bank" required>${banks.map((b) => `<option value="${esc3(b.id)}">${esc3(b.name)}（${b.count} 題）</option>`).join("")}</select></label>
      <button class="btn primary">建立並產生教室編號</button>
      <p class="note">系統會自動產生 6 位數編號，學生可用編號或名稱搜尋進入。</p>
    </form>
    <div class="panel">
      <h2>🏟 ${CLOUD2 && u.role !== "admin" ? "我的教室" : "全部教室"}</h2>
      <table class="tbl"><thead><tr><th>編號</th><th>名稱</th><th>題庫</th><th>建立者</th><th></th></tr></thead><tbody>
      ${rooms.map((r, i) => `<tr><td><b class="code">#${esc3(r.code)}</b></td><td><a href="#/room/${encodeURIComponent(r.id)}">${esc3(r.name)}</a></td><td>${esc3(r.bankName || "—")}</td><td>${esc3(r.ownerName || "")}</td>
          <td>${mine(r) ? `<button class="btn ghost sm" type="button" data-del="${i}">刪除</button>` : ""}</td></tr>`).join("") || '<tr><td colspan="5" class="empty">還沒有教室</td></tr>'}
      </tbody></table>
    </div>
  </div>`;
    v.querySelector("#newroom").onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (!banks.length) return toast("請先匯入題庫", "bad");
      busy(e.target.querySelector("button"), async () => {
        const r = await createRoom2({ name: f.get("name").trim(), bankId: f.get("bank") }, u);
        toast(`教室已建立，編號 #${r.code}`, "good");
        await teacherRooms(v, u);
      });
    };
    v.onclick = async (e) => {
      const i = e.target.closest("[data-del]")?.dataset.del;
      if (i === void 0) return;
      if (!await ask("確定刪除這個教室？（作答紀錄會保留）", { ok: "刪除", danger: true })) return;
      busy(e.target, async () => {
        await deleteRoom(rooms[i]);
        await teacherRooms(v, u);
      });
    };
  }
  async function teacherBanks(v, u, alive = () => true) {
    const banks = await listBanks();
    if (!alive()) return;
    const mine = (b) => b.ownerId === u.id || u.role === "admin";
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
      <div class="bank-list">${banks.map((b, i) => `<div class="bank"><div><b>${esc3(b.name)}</b><small>${esc3(b.subject || "")}・${esc3(b.ownerName || "")}・共 ${b.count} 題</small>
          <div class="star-dist sm">${b.stars.map((n, k) => `<div><span>${k + 1}★</span><b>${n}</b></div>`).join("")}</div></div>
          <div class="bank-btns"><button class="btn ghost sm" type="button" data-vbank="${i}">檢視</button>${mine(b) ? `<button class="btn ghost sm" type="button" data-delbank="${i}">刪除</button>` : ""}</div></div>`).join("") || '<p class="empty">尚無題庫</p>'}</div>
    </div>
  </div>`;
    v.querySelector("#newbank").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const file = f.get("file");
      const text = file && file.size ? await readFile(file) : f.get("paste");
      if (!String(text || "").trim()) return toast("請上傳檔案或貼上內容", "bad");
      const { questions, errors } = parseQuestions(text);
      if (!questions.length) return toast(errors[0] || "沒有可匯入的題目", "bad");
      busy(e.target.querySelector("button"), async () => {
        await addBank2({ name: f.get("name").trim(), subject: f.get("subject").trim(), questions }, u);
        if (errors.length) modal("部分題目未匯入", `<p>成功匯入 ${questions.length} 題，以下 ${errors.length} 列有問題：</p><ul class="errs">${errors.map((x) => `<li>${esc3(x)}</li>`).join("")}</ul>`);
        else toast(`成功匯入 ${questions.length} 題`, "good");
        await teacherBanks(v, u);
      });
    };
    v.onclick = async (e) => {
      const vi = e.target.closest("[data-vbank]")?.dataset.vbank;
      const di = e.target.closest("[data-delbank]")?.dataset.delbank;
      if (di !== void 0) {
        const b2 = banks[di];
        const used = !CLOUD2 && getDB().rooms.some((r) => r.bankId === b2.id);
        const msg = CLOUD2 ? "確定刪除這個題庫？使用這個題庫的教室將無法對戰。" : used ? "有教室正在使用這個題庫，刪除後那些教室將無法對戰。確定刪除？" : "確定刪除這個題庫？";
        if (!await ask(msg, { ok: "刪除", danger: true })) return;
        return busy(e.target, async () => {
          await deleteBank(b2.id);
          await teacherBanks(v, u);
        });
      }
      if (vi === void 0) return;
      const meta = banks[vi];
      const m = modal(esc3(meta.name), loadingHTML("載入題目…"), { wide: true });
      let b;
      try {
        b = await getBank(meta.id);
      } catch (err) {
        m.el.innerHTML = `<p class="empty">${esc3(err.message)}</p>`;
        return;
      }
      m.el.innerHTML = `<table class="tbl qtbl"><thead><tr><th>星級</th><th>題目</th><th>選項</th><th>答案</th><th></th></tr></thead><tbody>
      ${b.questions.slice().sort((x, y) => x.star - y.star).map((q) => `<tr><td class="stars">${"★".repeat(q.star)}</td><td>${esc3(q.text)}<small>${esc3(q.subject || "")}</small></td>
      <td class="opts">${q.options.map((o, k) => `<span class="${k === q.answer ? "ans" : ""}">${"ABCD"[k]}. ${esc3(o)}</span>`).join("")}</td><td><b>${"ABCD"[q.answer]}</b></td>
      <td>${mine(meta) ? `<button class="btn ghost sm" data-delq="${esc3(q.id)}">刪</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
      m.el.onclick = (ev) => {
        const qid = ev.target.closest("[data-delq]")?.dataset.delq;
        if (!qid) return;
        busy(ev.target, async () => {
          await deleteQuestion(meta.id, qid);
          ev.target.closest("tr")?.remove();
          meta.count--;
        });
      };
    };
  }
  function viewAdmin(tab) {
    const u = session.get();
    app.innerHTML = `<section class="page">${tabsHTML("admin", [["grades", "📥 成績匯入"], ["settings", "⚙ 數值設定"], ["accounts", "👩‍🏫 老師帳號"], ["data", "💾 資料備份"]], tab)}<div id="aview">${loadingHTML()}</div></section>`;
    const v = app.querySelector("#aview");
    page((alive) => ({ grades: adminGrades, settings: adminSettings, accounts: adminAccounts, data: adminData }[tab] || adminGrades)(v, u, alive));
  }
  async function adminGrades(v, u, alive = () => true) {
    const [cls] = await Promise.all([classes(), settings()]);
    if (!alive()) return;
    v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="gform">
      <h2>📥 匯入全校段考成績</h2>
      <label>上傳 CSV<input type="file" name="file" accept=".csv,.txt,.tsv"></label>
      <label>或從 Excel 複製貼上<textarea name="paste" rows="6" placeholder="學號,姓名,班級,國文,英文,數學,段考總成績,平均,考試名稱,信箱"></textarea></label>
      <div class="row"><button class="btn primary">匯入／更新</button><a class="btn ghost" href="samples/grades_sample.csv" download>下載範例檔</a></div>
      <p class="note">必要欄位：<b>學號、姓名、國文、英文、數學</b>。血量用<b>平均</b>計算：有「平均」欄就用它，沒有就用「段考總成績 ÷ 科目數」（科目數在數值設定裡調整）。同學號會更新成新成績。</p>
      ${CLOUD2 ? '<p class="note">「信箱」欄可省略：填了學生的學校 Google 信箱，學生登入時就能自動對應到學號。</p>' : ""}
      <div id="gprog" class="note"></div>
    </form>
    <div class="panel">
      <div class="sec-head"><h2>🎓 學生數值</h2>
        <div class="row wrap"><select id="gcls">${CLOUD2 ? "" : '<option value="">全部班級</option>'}${cls.map((c) => `<option>${esc3(c)}</option>`).join("")}</select>
        <input class="search sm" id="sq" placeholder="${CLOUD2 ? "🔍 輸入學號查詢" : "🔍 搜尋"}"></div></div>
      <div class="tbl-wrap"><table class="tbl" id="stbl"></table></div>
    </div>
  </div>`;
    const tbl = v.querySelector("#stbl");
    const s = settingsNow();
    let rows = [], seq = 0;
    const paint = (q) => {
      q = (q || "").trim();
      const list = CLOUD2 ? rows : rows.filter((x) => !q || x.name.includes(q) || x.studentNo.includes(q) || (x.className || "").includes(q));
      tbl.innerHTML = `<thead><tr><th>學號</th><th>姓名</th><th>班級</th><th>國</th><th>英</th><th>數</th><th>總分</th><th>平均</th><th class="hp">血量</th><th class="atk">攻擊</th><th class="def">防禦</th></tr></thead><tbody>
    ${list.map((x) => {
        const st = statsOf3(x);
        return `<tr><td>${esc3(x.studentNo)}</td><td>${esc3(x.name)}</td><td>${esc3(x.className)}</td><td>${x.chinese}</td><td>${x.english}</td><td>${x.math}</td><td>${x.total ?? "—"}</td><td>${fmt1(avgOf(x, s))}</td><td class="hp">${st.hp.toLocaleString()}</td><td class="atk">${st.atk}</td><td class="def">${st.def}</td></tr>`;
      }).join("") || `<tr><td colspan="11" class="empty">${CLOUD2 && !cls.length ? "還沒有成績資料，請先匯入" : "沒有符合的學生"}</td></tr>`}</tbody>`;
    };
    const load = async () => {
      const my = ++seq;
      const no = v.querySelector("#sq").value.trim();
      tbl.innerHTML = '<tbody><tr><td class="empty">載入中…</td></tr></tbody>';
      try {
        rows = await listStudents(CLOUD2 && no ? { no } : { className: v.querySelector("#gcls").value });
      } catch (e) {
        tbl.innerHTML = `<tbody><tr><td class="empty">${esc3(e.message)}</td></tr></tbody>`;
        return;
      }
      if (my === seq) paint(no);
    };
    await load();
    let t = null;
    v.querySelector("#gcls").onchange = () => {
      v.querySelector("#sq").value = "";
      load();
    };
    v.querySelector("#sq").oninput = (e) => {
      if (!CLOUD2) return paint(e.target.value);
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
        const r = await importGrades(records, u, (n, tot) => {
          prog.textContent = `上傳中… ${n} / ${tot}`;
        });
        prog.textContent = "";
        const errs = [...errors, ...r.errors];
        if (errs.length) modal("匯入結果", `<p>已匯入 ${r.saved} 人。以下資料未匯入：</p><ul class="errs">${errs.map((x) => `<li>${esc3(x)}</li>`).join("")}</ul>`);
        else toast(`已匯入 ${r.saved} 人`, "good");
        await adminGrades(v, u);
      });
    };
  }
  async function adminSettings(v, u, alive = () => true) {
    const s = await settings(true);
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
    ${CLOUD2 ? `<hr>
    <label>學生信箱格式（選填）<input name="studentEmailPattern" value="${esc3(s.studentEmailPattern || "")}" placeholder="例如 ^s(\\d+)@abc\\.tp\\.edu\\.tw$"></label>
    <p class="note">學校信箱裡就有學號時填寫，括號裡是學號。例如學號 11201 的信箱是 s11201@abc.tp.edu.tw，就填 <code>^s(\\d+)@abc\\.tp\\.edu\\.tw$</code>。不填也可以，改在成績檔加上「信箱」欄。</p>` : ""}
    <p class="note">修改後，新開始的對戰才會套用。</p>
    <div class="row"><button class="btn primary">儲存</button><button type="button" class="btn ghost" id="sreset">恢復預設</button></div>
  </form>`;
    const f = v.querySelector("#sform");
    const collect = () => {
      const fd = new FormData(f), n = (k) => Number(fd.get(k));
      const ns = { hpMul: n("hpMul"), subjectCount: n("subjectCount"), defMul: n("defMul"), handSize: n("handSize"), handMin: n("handMin"), handMax: n("handMax"), turnSeconds: n("turnSeconds"), revealSeconds: n("revealSeconds") };
      if (CLOUD2) ns.studentEmailPattern = String(fd.get("studentEmailPattern") || "").trim();
      return ns;
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      const ns = collect();
      if (ns.handMin > ns.handSize || ns.handSize > ns.handMax) return toast("需符合：最少 ≤ 預設 ≤ 最多", "bad");
      busy(f.querySelector(".btn.primary"), async () => {
        await saveSettings(ns);
        if (!CLOUD2) addLog("settings", u, ns);
        toast("已儲存", "good");
      });
    };
    v.querySelector("#sreset").onclick = (e) => busy(e.target, async () => {
      await saveSettings({ ...DEFAULT_SETTINGS, ...CLOUD2 ? { studentEmailPattern: s.studentEmailPattern || "" } : {} });
      toast("已恢復預設", "good");
      await adminSettings(v, u);
    });
  }
  async function adminAccounts(v, u, alive = () => true) {
    const list = await listStaff();
    if (!alive()) return;
    v.innerHTML = `
  <div class="room-grid">
    <form class="panel" id="aform"><h2>➕ 新增老師帳號</h2>
      ${CLOUD2 ? '<label>學校 Google 信箱<input name="email" type="email" required placeholder="例如 wang@abc.tp.edu.tw"></label>' : ""}
      <label>姓名<input name="name" required placeholder="例如 張老師"></label>
      <label>身分<select name="role"><option value="teacher">老師</option><option value="admin">註冊組</option></select></label>
      <button class="btn primary">新增</button>
      <p class="note">${CLOUD2 ? "新增後，老師用這個信箱的 Google 帳號登入，就會自動成為老師。" : "試玩版只需要姓名。正式版改用學校信箱，老師用自己的 Google 帳號登入。"}</p>
    </form>
    <div class="panel"><h2>👩‍🏫 帳號列表</h2>
      <table class="tbl"><thead><tr><th>姓名</th>${CLOUD2 ? "<th>信箱</th>" : ""}<th>身分</th><th></th></tr></thead><tbody>
      ${list.map((x, i) => `<tr><td>${esc3(x.name)}</td>${CLOUD2 ? `<td>${esc3(x.email)}</td>` : ""}<td>${ROLE[x.role] || x.role}</td><td>${x.id !== u.id && x.email !== u.email ? `<button class="btn ghost sm" type="button" data-del="${i}">移除</button>` : "（目前登入）"}</td></tr>`).join("")}
      </tbody></table></div>
  </div>`;
    v.querySelector("#aform").onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      busy(e.target.querySelector("button"), async () => {
        await addStaff({ email: String(f.get("email") || "").trim(), name: f.get("name").trim(), role: f.get("role") });
        toast("已新增", "good");
        await adminAccounts(v, u);
      });
    };
    v.onclick = async (e) => {
      const i = e.target.closest("[data-del]")?.dataset.del;
      if (i === void 0 || !await ask("確定移除？", { ok: "移除", danger: true })) return;
      busy(e.target, async () => {
        await removeStaff(list[i].id);
        await adminAccounts(v, u);
      });
    };
  }
  async function adminData(v, u) {
    const stamp = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    if (CLOUD2) {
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
      v.querySelector("#exp").onclick = (e) => busy(e.target, async () => downloadFile(`xueba-cloud-backup-${stamp()}.json`, JSON.stringify(await exportCloud(false), null, 1), "application/json"));
      v.querySelector("#expb").onclick = (e) => busy(e.target, async () => downloadFile(`xueba-cloud-backup-with-battles-${stamp()}.json`, JSON.stringify(await exportCloud(true), null, 1), "application/json"));
      v.querySelector("#imp").onchange = async (e) => {
        let obj;
        try {
          obj = JSON.parse(await readFile(e.target.files[0]));
          if (!Array.isArray(obj.banks)) throw 0;
        } catch {
          return toast("備份檔格式不正確", "bad");
        }
        if (!await ask(`要把 ${obj.banks.length} 個題庫、${(obj.rooms || []).length} 個教室搬上雲端嗎？同編號的教室會被覆蓋。`, { ok: "搬上雲端" })) return;
        try {
          const r = await importDemoBackup(obj);
          toast(`已搬上雲端：題庫 ${r.banks} 個、教室 ${r.rooms} 個${r.settings ? "、數值設定" : ""}`, "good");
        } catch (err) {
          toast(err.message, "bad");
        }
      };
      return;
    }
    const d = getDB();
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
    v.querySelector("#exp").onclick = () => downloadFile(`xueba-backup-${stamp()}.json`, JSON.stringify(d, null, 1), "application/json");
    v.querySelector("#imp").onchange = async (e) => {
      try {
        const obj = JSON.parse(await readFile(e.target.files[0]));
        if (!obj.version || !Array.isArray(obj.students)) throw 0;
        replaceDB(obj);
        session.set(null);
        toast("已匯入備份，請重新登入", "good");
        go("#/");
      } catch {
        toast("備份檔格式不正確", "bad");
      }
    };
    v.querySelector("#clearlogs").onclick = async () => {
      if (await ask("確定清除所有作答與登入紀錄？建議先匯出備份。", { ok: "清除", danger: true })) {
        d.logs = [];
        save();
        adminData(v, u);
      }
    };
    v.querySelector("#reset").onclick = async () => {
      if (await ask("所有資料會被示範資料取代，確定？", { ok: "重設", danger: true })) {
        resetDemo();
        session.set(null);
        go("#/");
      }
    };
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
            <select id="fclass"><option value="">${CLOUD2 ? "選擇班級" : "全部班級"}</option>${classes2.map((c) => `<option>${esc3(c)}</option>`).join("")}</select>
            <select id="froom"><option value="">全部教室</option>${rooms.map((r) => `<option value="${esc3(r.id)}">${esc3(r.name)}（#${esc3(r.code)}）</option>`).join("")}</select>
            <select id="fdays">${[[7, "最近 7 天"], [30, "最近 30 天"], [90, "最近 90 天"], [365, "最近一年"]].map(([d, t]) => `<option value="${d}" ${d === 30 ? "selected" : ""}>${t}</option>`).join("")}</select>
            <button class="btn ghost sm" id="expsum">匯出學生總表 CSV</button>
            <button class="btn ghost sm" id="explog">匯出作答明細 CSV</button>
          </div>
        </div>
        <div id="abody"></div>
        <p class="note">點學生那一列可看完整作答紀錄。紀錄包含：登入、進入教室、每一題的題目、星級、作答選項、對錯與作答秒數、每場對戰結果。${CLOUD2 ? "「登入」是累計次數。" : ""}</p>
      </div>
    </section>`;
      const fc = app.querySelector("#fclass"), fr = app.querySelector("#froom"), fd = app.querySelector("#fdays");
      const body = app.querySelector("#abody");
      let rows = [], data = null, seq = 0;
      const compute = async () => {
        const my = ++seq;
        if (CLOUD2 && !fc.value && !fr.value) {
          rows = [];
          data = null;
          body.innerHTML = '<p class="empty">請先選擇班級或教室。<br><small>（每次查詢大約讀取「學生人數 × 2 ＋ 期間內場數」列資料）</small></p>';
          return;
        }
        body.innerHTML = loadingHTML("統計中…");
        try {
          data = await analytics({ className: fc.value, roomId: fr.value, days: Number(fd.value) });
        } catch (e) {
          if (my === seq) body.innerHTML = `<p class="empty">${esc3(e.message)}</p>`;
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
        ${rows.map((r, i) => `<tr data-i="${i}"><td>${esc3(r.s.studentNo)}</td><td><b>${esc3(r.s.name)}</b></td><td>${esc3(r.s.className)}</td><td>${r.logins}</td><td>${r.last ? fmtTime(r.last) : "—"}</td><td>${r.n}</td><td class="ok">${r.ok}</td><td class="ng">${r.wrong}</td>
          <td><div class="rate"><i style="width:${r.rate}%"></i><span>${r.n ? r.rate + "%" : "—"}</span></div></td>
          ${r.byStar.map(([o, n]) => `<td class="${n ? o / n >= 0.7 ? "good" : o / n < 0.4 ? "weak" : "" : "dim"}">${n ? pct2(o, n) + "%" : "—"}</td>`).join("")}
          <td>${r.avgSec || "—"}</td><td>${r.wins}/${r.battles}</td></tr>`).join("") || '<tr><td colspan="16" class="empty">這段期間沒有資料</td></tr>'}</tbody></table></div>
        ${CLOUD2 ? `<p class="note">這次查詢讀取資料庫 ${data.reads} 列（每天免費 500 萬列）。</p>` : ""}`;
      };
      await compute();
      fc.onchange = compute;
      fr.onchange = compute;
      fd.onchange = compute;
      body.addEventListener("click", async (e) => {
        const tr = e.target.closest("#atbl tr[data-i]");
        if (!tr) return;
        const r = rows[Number(tr.dataset.i)];
        const m = modal(`${esc3(r.s.name)} 的學習紀錄`, loadingHTML(), { wide: true });
        let logs;
        try {
          logs = await studentTimeline(r.s.studentNo);
        } catch (err) {
          m.el.innerHTML = `<p class="empty">${esc3(err.message)}</p>`;
          return;
        }
        const T = { login: "🔑 登入", logout: "🚪 登出", enter_room: "🏟 進入教室", battle_start: "⚔ 開始對戰", battle_end: "🏁 對戰結束", answer: "✏ 作答" };
        const wrongSubj = {};
        logs.filter((l) => l.type === "answer" && !l.correct).forEach((l) => {
          wrongSubj[l.subject || "未分類"] = (wrongSubj[l.subject || "未分類"] || 0) + 1;
        });
        m.el.innerHTML = `
        <div class="kpis sm"><div><b>${r.n}</b><span>作答</span></div><div><b class="ok">${r.ok}</b><span>答對</span></div><div><b class="ng">${r.wrong}</b><span>答錯</span></div><div><b>${r.rate}%</b><span>正確率</span></div><div><b>${r.logins}</b><span>登入次數</span></div></div>
        ${Object.keys(wrongSubj).length ? `<p class="note">答錯最多的科目：${Object.entries(wrongSubj).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${esc3(k)}</b> ${n} 題`).join("、")}</p>` : ""}
        <table class="tbl"><thead><tr><th>時間</th><th>事件</th><th>內容</th></tr></thead><tbody>
        ${logs.map((l) => `<tr><td>${fmtTime(l.ts)}</td><td>${T[l.type] || esc3(l.type)}</td><td>${l.type === "answer" ? `<span class="${l.correct ? "ok" : "ng"}">${l.correct ? "✔" : "✘"}</span> ${"★".repeat(l.star)} ${{ atk: "攻", def: "防", skl: "技" }[l.cardType] || ""}｜${esc3(excerpt(l.questionText, 30))}｜選 ${l.chosen >= 0 ? "ABCD"[l.chosen] : "未答"}／正解 ${"ABCD"[l.correctIndex] || "—"}｜${Math.round((l.timeMs || 0) / 1e3)} 秒` : l.type === "battle_end" ? `${{ win: "勝利", lose: "落敗", quit: "中途離開" }[l.result] || "—"}｜${esc3(l.roomName || "")}｜vs ${esc3(l.opponent || "")}｜答對 ${l.correctCount ?? 0}/${l.answered ?? 0}` : esc3(l.roomName || "")}</td></tr>`).join("") || '<tr><td colspan="3" class="empty">尚無紀錄</td></tr>'}
        </tbody></table>`;
      });
      app.querySelector("#expsum").onclick = () => {
        if (!rows.length) return toast("沒有資料可匯出", "bad");
        downloadFile("學霸_學生總表.csv", toCSV([
          ["學號", "姓名", "班級", "登入次數", "作答題數", "答對", "答錯", "正確率%", "1星正確率", "2星正確率", "3星正確率", "4星正確率", "5星正確率", "平均作答秒數", "對戰場數", "勝場"],
          ...rows.map((r) => [r.s.studentNo, r.s.name, r.s.className, r.logins, r.n, r.ok, r.wrong, r.rate, ...r.byStar.map(([o, n]) => n ? pct2(o, n) : ""), r.avgSec, r.battles, r.wins])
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
  route();
})();
