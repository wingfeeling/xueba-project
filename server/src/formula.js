// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 數值公式（只在伺服器上，學生的網頁拿不到）
// 老師、註冊組可以在網站的「數值設定」與教室規則看到這些公式。
//
//   攻擊力 = 攻擊科目的平均
//   防禦力 = 防禦科目的平均 × defMul（預設 0.5）
//   血量   = 血量科目的平均 × hpMul（預設 10）；血量科目沒有勾選時 = 所有有分數的科目
//   「平均」只算有分數的科目：設定幾科、學生有幾科有分數，就除以幾。
// ─────────────────────────────────────────────────────────────

/** 數字型設定 */
export const NUM_SETTINGS = {
  hpMul: 10,        // 血量 = 血量科目平均 × hpMul（平均 100 分 → 1000 血）
  defMul: 0.5,      // 防禦力 = 防禦科目平均 × defMul
  handSize: 7,      // 預設手牌
  handMin: 3,       // 技能影響後的手牌下限
  handMax: 10,      // 技能影響後的手牌上限
  turnSeconds: 120, // 每回合秒數（雙方同時作答）
  lastCallSeconds: 60, // 一方先按「回合結束」後，另一方最多還剩幾秒
  revealSeconds: 5, // 回合結束後看答案的秒數
};
/** 科目設定（註冊組設定全校預設；老師可以在自己的教室另外設定） */
export const DEFAULT_SUBJECTS = {
  atkSubjects: ['國文', '英文'],
  defSubjects: ['數學'],
  hpSubjects: [],   // 空的 = 所有有分數的科目
};
export const DEFAULT_SETTINGS = { ...NUM_SETTINGS, ...DEFAULT_SUBJECTS };

/** 科目名稱比對用：去掉空白和括號；「國語文」「國語」當成國文、「英語文」「英語」當成英文 */
export const normSubject = s => {
  const k = String(s ?? '').replace(/[\s　()（）［］\[\]]/g, '').trim();
  return /^國語文?$/.test(k) ? '國文' : /^英語文?$/.test(k) ? '英文' : k;
};

/** 整理科目清單：去空白、去重複，最多 30 科 */
export function cleanSubjectList(v) {
  const arr = Array.isArray(v) ? v : [];
  const out = [], seen = new Set();
  for (const x of arr) {
    const s = String(x ?? '').replace(/[<>"'`\\\u0000-\u001f]/g, '').trim().slice(0, 20);
    const k = normSubject(s);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(s);
    if (out.length >= 30) break;
  }
  return out;
}

/** 學生的各科分數 { 科目: 分數 }（舊資料只有國文、英文、數學三欄） */
export function scoresOf(g) {
  const out = {};
  if (g && g.scores && typeof g.scores === 'object') {
    for (const [k, v] of Object.entries(g.scores)) if (v !== null && v !== '' && Number.isFinite(Number(v))) out[k] = Number(v);
    return out;
  }
  for (const [k, f] of [['國文', 'chinese'], ['英文', 'english'], ['數學', 'math']]) {
    const v = g?.[f];
    if (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return out;
}

/**
 * 指定科目的平均（只算有分數的科目）
 * 回傳 { avg, used: [實際用到的科目], fallback }；
 * 指定的科目這位學生都沒有分數時，改用他所有有分數的科目（fallback = true）
 */
export function subjectAvg(g, list) {
  const sc = scoresOf(g);
  const all = Object.keys(sc);
  const want = cleanSubjectList(list).map(normSubject);
  let used = want.length ? all.filter(k => want.includes(normSubject(k))) : all;
  let fallback = false;
  if (!used.length && want.length) { used = all; fallback = true; }
  if (!used.length) return { avg: 0, used: [], fallback: true };
  const avg = used.reduce((s, k) => s + sc[k], 0) / used.length;
  return { avg, used, fallback };
}

/** 合併設定：學校設定 + 教室自訂科目 */
export function mergeSettings(school, roomFormula) {
  const s = { ...DEFAULT_SETTINGS, ...(school || {}) };
  for (const k of Object.keys(NUM_SETTINGS)) {
    const v = s[k];
    s[k] = v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : NUM_SETTINGS[k];
  }
  for (const k of Object.keys(DEFAULT_SUBJECTS)) {
    const v = roomFormula && Array.isArray(roomFormula[k]) ? roomFormula[k] : s[k];
    s[k] = Array.isArray(v) ? cleanSubjectList(v) : DEFAULT_SUBJECTS[k];
  }
  if (!s.atkSubjects.length) s.atkSubjects = DEFAULT_SUBJECTS.atkSubjects;
  if (!s.defSubjects.length) s.defSubjects = DEFAULT_SUBJECTS.defSubjects;
  return s;
}

/** 三種平均（老師、註冊組的成績表也會用到） */
export function averagesOf(g, s) {
  s = mergeSettings(s);
  return { atk: subjectAvg(g, s.atkSubjects), def: subjectAvg(g, s.defSubjects), hp: subjectAvg(g, s.hpSubjects) };
}

/**
 * 內部數值（只用在伺服器計算傷害，不送給學生）
 * bonus：學生自己加的能力點數 { atk, def, hp }（升級點數＋精元值灌出來的點數）
 *   攻擊力 = 攻擊科目平均 + 攻擊點數
 *   防禦力 = (防禦科目平均 + 防禦點數 × DEF_PER_POINT) × defMul
 *   血量   = (血量科目平均 + 血量點數) × hpMul
 */
export function statsOf(g, s, bonus) {
  s = mergeSettings(s);
  const a = averagesOf(g, s), b = cleanBonus(bonus);
  return {
    hp: Math.max(1, Math.round((a.hp.avg + b.hp) * s.hpMul)),
    atk: Math.round(a.atk.avg + b.atk),
    def: Math.round((a.def.avg + b.def * DEF_PER_POINT) * s.defMul),
  };
}

/**
 * 分數 → 等級：0～9 分 Lv.1、10～19 分 Lv.2 … 90～100 分 Lv.10；
 * 加了能力點數超過 100 分以後每 10 分再升一級：101～110 → Lv.11、111～120 → Lv.12 …（沒有上限）
 */
export function levelOf(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 1;
  if (n <= 100) return Math.max(1, Math.min(10, Math.floor(n / 10) + 1));
  return 10 + Math.ceil((n - 100) / 10);
}

/** 學生看得到的等級：都用該項科目的平均分數（加上能力點數）換算（防禦也是用平均，不乘倍數） */
export function levelsOf(g, s, bonus) {
  const a = averagesOf(g, s), b = cleanBonus(bonus);
  return { atkLv: levelOf(a.atk.avg + b.atk), defLv: levelOf(a.def.avg + b.def * DEF_PER_POINT), hpLv: levelOf(a.hp.avg + b.hp) };
}

/** 所有有分數科目的總平均（算經驗值倍率用） */
export const totalAvg = g => subjectAvg(g, []).avg;

// ─────────────────────────────────────────────────────────────
// 個人等級（努力等級）與精元值
//   每個人都從 Lv.1 開始，只看經驗值，只升不降。
//   經驗值 = 這場打掉對手的血量 ÷ 10 × 倍率（四捨五入）
//     倍率 = 1 + (對手總平均 − 自己總平均) ÷ 50，最低 0.5、最高 2；對戰電腦時倍率 = 1
//   升級所需經驗：Lv.1→2 要 100，之後每一級 = 上一級的整數 × 1.2 再四捨五入（100、120、144、173、208…）
//   每升一級給 LEVEL_POINTS 點能力點數，可以加在攻擊、防禦、血量
//   精元值 = 答對題目的星數累計（電腦對戰、連線對戰都算）
//   三項能力分開灌：第 1 點要 50，之後每點 = 上一點的整數 × 1.2 再四捨五入（50、60、72、86、103…）
//   灌進去、加下去的點數都不能退回
//   防禦每 1 點等於防禦分數 +DEF_PER_POINT
// growth/{學校代碼|學號} 存：exp、essTotal（累計得到的精元值）、
//   allocAtk/allocDef/allocHp（升級點數加了幾點）、essAtk/essDef/essHp（灌進各能力的精元值累計）
// ─────────────────────────────────────────────────────────────
export const LEVEL_POINTS = 3;
export const DEF_PER_POINT = 2;
export const STAT_KEYS = ['atk', 'def', 'hp'];
const cap = k => k[0].toUpperCase() + k.slice(1);
const nz = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/** 一串「上一個的整數 × 1.2 再四捨五入」的數字：第 i 個（從 0 開始） */
function seq(first) {
  const memo = [first];
  return i => { while (memo.length <= i) memo.push(Math.round(memo[memo.length - 1] * 1.2)); return memo[i]; };
}
/** 從 Lv.n 升到 Lv.n+1 要的經驗值（n 從 1 開始） */
export const expToNext = (() => { const f = seq(100); return n => f(Math.max(1, n) - 1); })();
/** 某項能力的第 n 點要灌多少精元值（n 從 1 開始） */
export const essForPoint = (() => { const f = seq(50); return n => f(Math.max(1, n) - 1); })();

/** 累計經驗 → { level, into（這一級已經有的經驗）, need（這一級要的經驗） } */
export function levelFromExp(exp) {
  let left = nz(exp), level = 1;
  while (left >= expToNext(level) && level < 10000) { left -= expToNext(level); level++; }
  return { level, into: left, need: expToNext(level) };
}
/** 灌進某項能力的精元值累計 → { pts（灌出來的點數）, into, need } */
export function pointsFromEss(ess) {
  let left = nz(ess), pts = 0;
  while (left >= essForPoint(pts + 1) && pts < 10000) { left -= essForPoint(pts + 1); pts++; }
  return { pts, into: left, need: essForPoint(pts + 1) };
}

/** 整理 growth 資料：完整計算結果（伺服器內部用） */
export function growthOf(doc) {
  const d = doc || {};
  const lv = levelFromExp(d.exp);
  const alloc = {}, ess = {}, stat = {};
  for (const k of STAT_KEYS) { alloc[k] = nz(d['alloc' + cap(k)]); ess[k] = nz(d['ess' + cap(k)]); }
  const essSpent = STAT_KEYS.reduce((a, k) => a + ess[k], 0);
  const pointsTotal = (lv.level - 1) * LEVEL_POINTS;
  const allocUsed = STAT_KEYS.reduce((a, k) => a + alloc[k], 0);
  for (const k of STAT_KEYS) {
    const e = pointsFromEss(ess[k]);
    stat[k] = { alloc: alloc[k], infused: e.pts, plus: alloc[k] + e.pts, into: e.into, need: e.need };
  }
  return {
    exp: nz(d.exp), level: lv.level, expInto: lv.into, expNeed: lv.need,
    pointsTotal, pointsFree: Math.max(0, pointsTotal - allocUsed),
    essTotal: nz(d.essTotal), essFree: Math.max(0, nz(d.essTotal) - essSpent), stat,
  };
}
/** 能力點數加成 { atk, def, hp }（點數，不是分數） */
export function bonusOf(doc) {
  const g = growthOf(doc);
  return Object.fromEntries(STAT_KEYS.map(k => [k, g.stat[k].plus]));
}
function cleanBonus(b) {
  const out = {};
  for (const k of STAT_KEYS) out[k] = nz(b && b[k]);
  return out;
}

/** 經驗值倍率：對手總平均比自己高越多，倍率越高（0.5～2）；oppAvg 是 null（電腦對手）時 = 1 */
export function expMultiplier(myAvg, oppAvg) {
  if (oppAvg === null || oppAvg === undefined || !Number.isFinite(Number(oppAvg)) || !Number.isFinite(Number(myAvg))) return 1;
  return Math.max(0.5, Math.min(2, 1 + (Number(oppAvg) - Number(myAvg)) / 50));
}
/** 一場的經驗值：打掉對手的血量 ÷ 10 × 倍率（四捨五入） */
export const expGain = (hpTaken, myAvg, oppAvg) => Math.max(0, Math.round(nz(hpTaken) / 10 * expMultiplier(myAvg, oppAvg)));

const listText = l => (l.length ? l.join('、') : '所有有分數的科目');

/** 公式說明文字：只送給老師、註冊組（網頁程式裡沒有這些文字，學生打開原始碼也看不到） */
export function formulaText(s) {
  s = mergeSettings(s);
  return {
    rules: [
      '能力等級：分數 0～9 → Lv.1、10～19 → Lv.2 … 90～100 → Lv.10，超過 100 每 10 分再升一級（用各項科目的平均＋學生加的能力點數換算）',
      `⚔ 攻擊力 = ${listText(s.atkSubjects)} 的平均 + 攻擊點數`,
      `🛡 防禦力 = (${listText(s.defSubjects)} 的平均 + 防禦點數 × ${DEF_PER_POINT}) × ${s.defMul}`,
      `❤ 血量 = (${listText(s.hpSubjects)} 的平均 + 血量點數) × ${s.hpMul}`,
      '個人等級：每人從 Lv.1 開始，只升不降。經驗值 = 打掉對手的血量 ÷ 10 × 倍率；倍率 = 1 + (對手總平均 − 自己總平均) ÷ 50（0.5～2，對戰電腦 = 1）',
      `升級所需經驗：100、120、144…（上一級 × 1.2 四捨五入）；每升一級 ${LEVEL_POINTS} 點能力點數`,
      '精元值 = 答對題目的星數累計；每項能力分開灌，第 1 點 50，之後每點 × 1.2（四捨五入）；加下去不能退回',
      '平均只算有分數的科目；指定的科目學生都沒有分數時，改用他所有有分數的科目',
      '傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級（最少 0）；一次打掉對方 20% 以上血量顯示「重擊」',
      '治癒：下回合回復「攻擊力 × 星級」血量；強化：下回合攻擊力 + 星級 × 10%',
      '電腦對手的等級和學生一樣，答對機率隨星級降低',
    ],
  };
}
