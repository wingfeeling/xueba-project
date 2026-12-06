// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 數值公式（網頁和房間伺服器共用同一份）
// ─────────────────────────────────────────────────────────────
export const DEFAULT_SETTINGS = {
  hpMul: 10,        // 血量 = 段考平均 × hpMul（平均 100 分 → 1000 血）
  subjectCount: 5,  // 成績檔沒有「平均」欄時：平均 = 段考總成績 ÷ 科目數
  defMul: 0.5,      // 防禦力 = 數學 × defMul
  handSize: 7,      // 預設手牌
  handMin: 3,       // 技能影響後的手牌下限
  handMax: 10,      // 技能影響後的手牌上限
  turnSeconds: 60,  // 每回合秒數
  revealSeconds: 5, // 回合結束後看答案的秒數
};

const num = v => (v === '' || v === null || v === undefined ? NaN : Number(v));

/** 段考平均：有「平均」欄就用它；否則 總成績 ÷ 科目數；都沒有就用國英數三科平均 */
export function avgOf(stu, s = DEFAULT_SETTINGS) {
  const a = num(stu.avg);
  if (Number.isFinite(a)) return a;
  const t = num(stu.total), n = Number(s.subjectCount) || DEFAULT_SETTINGS.subjectCount;
  if (Number.isFinite(t)) return t / n;
  return (Number(stu.chinese) + Number(stu.english) + Number(stu.math)) / 3;
}

export function statsOf(stu, s = DEFAULT_SETTINGS) {
  s = { ...DEFAULT_SETTINGS, ...(s || {}) };
  return {
    hp: Math.max(1, Math.round(avgOf(stu, s) * s.hpMul)),
    atk: Math.round((Number(stu.chinese) + Number(stu.english)) / 2),
    def: Math.round(Number(stu.math) * s.defMul),
  };
}
