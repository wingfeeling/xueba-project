// 由前端的示範資料產生本機模擬用的 mockdata.js：node tools/gen-mock.mjs（開發者用，正式部署不需要）
import { SEED_QUESTIONS, SEED_STUDENTS } from '../../js/data.js';
import { DEFAULT_SETTINGS } from '../../js/formula.js';
import { writeFileSync } from 'node:fs';
const qs = SEED_QUESTIONS.map((r, i) => ({ id: 'q' + (i + 1), text: r[0], options: [r[1], r[2], r[3], r[4]], answer: r[5], star: r[6], subject: r[7], explain: r[8] }));
const stars = list => { const c = [0, 0, 0, 0, 0]; list.forEach(q => c[q.star - 1]++); return c; };
const math = qs.filter(q => q.subject === '數學');
const now = Date.now();
const MOCK = {
  // 本機模擬：回合 20 秒、看答案 2 秒、血量倍率 10，讓測試幾分鐘內打完一場（正式環境用註冊組的設定）
  settings: { game: { ...DEFAULT_SETTINGS, turnSeconds: 20, revealSeconds: 2, hpMul: 10, classes: [...new Set(SEED_STUDENTS.map(r => r[2]))], studentEmailPattern: '' } },
  staff: {
    'admin@dev.local': { email: 'admin@dev.local', role: 'admin', name: '註冊組 陳組長' },
    'teacher@dev.local': { email: 'teacher@dev.local', role: 'teacher', name: '王老師' },
  },
  grades: Object.fromEntries(SEED_STUDENTS.map(r => [r[0], { studentNo: r[0], name: r[1], className: r[2], chinese: r[3], english: r[4], math: r[5], total: r[6], avg: null, exam: '第一次段考' }])),
  users: Object.fromEntries(SEED_STUDENTS.map(r => ['dev-' + r[0], { role: 'student', studentNo: r[0] }])),
  banks: {
    bank_demo: { name: '綜合闖關題庫（示範）', subject: '綜合', ownerId: 'dev-teacher', ownerName: '王老師', createdAt: now, count: qs.length, stars: stars(qs) },
    bank_math: { name: '數學特訓（示範）', subject: '數學', ownerId: 'dev-teacher', ownerName: '王老師', createdAt: now, count: math.length, stars: stars(math) },
  },
  bankSecrets: {
    bank_demo: { ownerId: 'dev-teacher', questions: qs },
    bank_math: { ownerId: 'dev-teacher', questions: math },
  },
  rooms: {
    520001: { code: '520001', name: '一年級綜合擂台', bankId: 'bank_demo', bankName: '綜合闖關題庫（示範）', ownerId: 'dev-teacher', ownerName: '王老師', createdAt: now },
    520002: { code: '520002', name: '數學道場', bankId: 'bank_math', bankName: '數學特訓（示範）', ownerId: 'dev-teacher', ownerName: '王老師', createdAt: now },
  },
};
writeFileSync(new URL('../src/mockdata.js', import.meta.url),
  '// 本機模擬測試用的示範資料（由 tools/gen-mock.mjs 產生，DATA_MODE=mock 時才會用到）\nexport const MOCK = ' + JSON.stringify(MOCK, null, 1) + ';\n');
console.log('mockdata.js written:', qs.length, 'questions');
