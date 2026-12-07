// ─────────────────────────────────────────────────────────────
// 學霸 XUEBA — 數值公式（只在伺服器上，學生的網頁拿不到）
// 老師、註冊組可以在網站的「數值設定」與教室規則看到這些公式。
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

/** 內部數值（只用在伺服器計算傷害，不送給學生） */
export function statsOf(stu, s = DEFAULT_SETTINGS) {
  s = { ...DEFAULT_SETTINGS, ...(s || {}) };
  return {
    hp: Math.max(1, Math.round(avgOf(stu, s) * s.hpMul)),
    atk: Math.round((Number(stu.chinese) + Number(stu.english)) / 2),
    def: Math.round(Number(stu.math) * s.defMul),
  };
}

/** 分數 → 等級：0～9 分 Lv.1、10～19 分 Lv.2 … 90～100 分 Lv.10 */
export function levelOf(score) {
  const n = Number(score);
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(10, Math.floor(n / 10) + 1));
}

/** 學生看得到的等級：攻擊看 (國文+英文)÷2、防禦看數學、血量看段考平均 */
export function levelsOf(stu, s = DEFAULT_SETTINGS) {
  return {
    atkLv: levelOf((Number(stu.chinese) + Number(stu.english)) / 2),
    defLv: levelOf(stu.math),
    hpLv: levelOf(avgOf(stu, { ...DEFAULT_SETTINGS, ...(s || {}) })),
  };
}

/** 公式說明文字：只送給老師、註冊組（網頁程式裡沒有這些文字，學生打開原始碼也看不到） */
export function formulaText(s = DEFAULT_SETTINGS) {
  s = { ...DEFAULT_SETTINGS, ...(s || {}) };
  return {
    rules: [
      '等級：分數 0～9 → Lv.1、10～19 → Lv.2 … 90～100 → Lv.10（攻擊看國英平均、防禦看數學、血量看段考平均）',
      `血量 = 段考平均 × ${s.hpMul}；攻擊力 = (國文 + 英文) ÷ 2；防禦力 = 數學 × ${s.defMul}`,
      '傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級（最少 0）；一次打掉對方 20% 以上血量顯示「重擊」',
      '治癒：下回合回復「攻擊力 × 星級」血量；強化：下回合攻擊力 + 星級 × 10%',
      '電腦對手的等級和學生一樣，答對機率隨星級降低',
    ],
    form: {
      hp: '❤ 血量 = 段考平均 ×',
      sub: '成績檔沒有「平均」欄時：平均 = 段考總成績 ÷',
      atk: '⚔ 攻擊力 = (國文 + 英文) ÷ 2',
      def: '🛡 防禦力 = 數學 ×',
      dmg: '傷害 = 攻擊力 × 攻擊星級 − 對方防禦力 × 對方防禦星級',
    },
  };
}
