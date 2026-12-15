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

/** 內部數值（只用在伺服器計算傷害，不送給學生） */
export function statsOf(g, s) {
  s = mergeSettings(s);
  const a = averagesOf(g, s);
  return {
    hp: Math.max(1, Math.round(a.hp.avg * s.hpMul)),
    atk: Math.round(a.atk.avg),
    def: Math.round(a.def.avg * s.defMul),
  };
}

/** 分數 → 等級：0～9 分 Lv.1、10～19 分 Lv.2 … 90～100 分 Lv.10 */
export function levelOf(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(10, Math.floor(n / 10) + 1));
}

/** 學生看得到的等級：都用該項科目的平均分數換算（防禦也是用平均，不乘倍數） */
export function levelsOf(g, s) {
  const a = averagesOf(g, s);
  return { atkLv: levelOf(a.atk.avg), defLv: levelOf(a.def.avg), hpLv: levelOf(a.hp.avg) };
}

const listText = l => (l.length ? l.join('、') : '所有有分數的科目');

/** 公式說明文字：只送給老師、註冊組（網頁程式裡沒有這些文字，學生打開原始碼也看不到） */
export function formulaText(s) {
  s = mergeSettings(s);
  return {
    rules: [
      '等級：分數 0～9 → Lv.1、10～19 → Lv.2 … 90～100 → Lv.10（用各項科目的平均換算）',
      `⚔ 攻擊力 = ${listText(s.atkSubjects)} 的平均`,
      `🛡 防禦力 = ${listText(s.defSubjects)} 的平均 × ${s.defMul}`,
      `❤ 血量 = ${listText(s.hpSubjects)} 的平均 × ${s.hpMul}`,
      '平均只算有分數的科目；指定的科目學生都沒有分數時，改用他所有有分數的科目',
      '傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級（最少 0）；一次打掉對方 20% 以上血量顯示「重擊」',
      '治癒：下回合回復「攻擊力 × 星級」血量；強化：下回合攻擊力 + 星級 × 10%',
      '電腦對手的等級和學生一樣，答對機率隨星級降低',
    ],
  };
}
