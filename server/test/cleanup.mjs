// 自動清理與用量計算的測試：用本機模擬的 D1（不用啟動伺服器）
//   node test/cleanup.mjs
import { getPlatformProxy } from 'wrangler';
import { Store } from '../src/db.js';
import { runMaintenance, evaluate, saveOpsConfig, opsConfig } from '../src/usage.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔ ' + m); } else { fail++; console.log('  ✘ ' + m); } };
const DAY = 86400000, now = Date.now();
const proxy = await getPlatformProxy({ persist: { path: `/tmp/xueba-cleanup-${now}` } });
const env = proxy.env;
const store = new Store(env);

console.log('── 準備資料：新舊對戰紀錄、登入紀錄、登入憑證');
const battle = (id, endedAt) => store.saveBattle(id, { schoolId: 'abc', roomCode: '123456', endedAt, players: [{ studentNo: 's1', name: '王小明', result: 'win' }, { studentNo: 's2', name: '李小華', result: 'lose' }], answers: [{ studentNo: 's1', correct: true, star: 2, timeMs: 3000 }] });
for (let i = 0; i < 5; i++) await battle(`old-${i}`, now - (200 + i) * DAY);
for (let i = 0; i < 3; i++) await battle(`new-${i}`, now - i * DAY);
await store.batch([
  { path: 'logs/l-old', data: { sk: 'abc|s1', type: 'login', ts: now - 300 * DAY } },
  { path: 'logs/l-new', data: { sk: 'abc|s1', type: 'login', ts: now - DAY } },
  { path: 'sessions/expired', data: { accountId: 'x', exp: now - 1000 } },
  { path: 'sessions/alive', data: { accountId: 'x', exp: now + DAY } },
]);
const statsBefore = await store.get('studentStats/abc|s1');
ok(statsBefore?.battles === 8, '學生累計成績有 8 場');

console.log('── 預設設定');
const cfg = await opsConfig(store);
ok(cfg.plan === 'free' && cfg.battleDays === 180 && cfg.logDays === 180, '預設免費方案、保存 180 天');
const c2 = await saveOpsConfig(store, { battleDays: 5, logDays: 99999, plan: 'nope' });
ok(c2.battleDays === 30 && c2.logDays === 730 && c2.plan === 'free', '保存天數限制在 30～730 天，未知方案不接受');
await saveOpsConfig(store, { battleDays: 180, logDays: 180 });

console.log('── 每次最多清 2 筆（模擬舊資料很多、分天清）');
let snap = await runMaintenance(env, { now, max: 2 });
ok(snap.lastCleanup.battles === 2 && snap.lastCleanup.more === true, '第一次清 2 筆，標示還有剩');
snap = await runMaintenance(env, { now, max: 1000 });
ok(snap.lastCleanup.battles === 3 && !snap.lastCleanup.more, '第二次清完剩下 3 筆');
ok(!(await store.get('logs/l-old')) && !(await store.get('sessions/expired')), '舊的登入紀錄、過期的登入憑證被清掉');
ok(snap.dbBytes > 0, `讀得到資料庫大小（${snap.dbBytes} bytes）`);

console.log('── 結果');
const left = await store.query('battles', [['endedAt', '>', 0]], 100);
ok(left.length === 3 && left.every(b => b.id.startsWith('new-')), '只留下 180 天內的 3 場對戰');
const mine = await store.query('battles', [['playerNos', 'array-contains', 'abc|s1']], 100);
ok(mine.length === 3, '學生的對戰清單也只剩 3 場（battle_players 一起清掉）');
const bp = (await env.DB.prepare('SELECT COUNT(*) AS n FROM battle_players').all()).results[0].n;
ok(bp === 6, 'battle_players 沒有留下孤兒資料');
ok(!!(await store.get('logs/l-new')) && !!(await store.get('sessions/alive')), '新的登入紀錄、還沒過期的登入不受影響');
const statsAfter = await store.get('studentStats/abc|s1');
ok(statsAfter?.battles === 8 && statsAfter?.correct === 8, '學生累計成績不受影響（還是 8 場、答對 8 題）');
ok(snap.cols.battles?.n === 3 && snap.history.length === 1, '記下各種資料的筆數與每天的大小紀錄');

console.log('── 提醒等級');
const fake = { history: [{ d: '2026-12-01', dbBytes: 300e6 }, { d: '2026-12-06', dbBytes: 350e6 }, { d: '2026-12-11', dbBytes: 400e6 }], dbBytes: 400e6 };
const ev = evaluate('free', fake, { configured: true, values: { d1Write: 95000, d1Read: 1e6, workerReq: 75000 } });
const lv = k => ev.items.find(x => x.key === k).level;
ok(lv('d1Write') === 'bad' && lv('workerReq') === 'warn' && lv('d1Read') === 'ok', '90% 以上快到上限、70% 以上注意、其他正常');
ok(lv('dbBytes') === 'warn' && lv('doReq') === 'unknown', '沒接 Cloudflare 的項目顯示沒有資料，資料庫大小用排程記下的');
ok(ev.forecast.daysLeft === 10, '每天長 10 MB、剩 100 MB → 大約 10 天後滿');
const evPaid = evaluate('paid', fake, { configured: true, values: { d1Write: 95000 } });
ok(evPaid.items.find(x => x.key === 'd1Write').level === 'ok' && evPaid.items.find(x => x.key === 'dbBytes').level === 'ok', '付費方案用每月內含量和 10 GB 上限判斷');

await proxy.dispose();
console.log(`\n${fail ? '✘' : '✔'} 清理與用量 ${pass} 項通過${fail ? `，${fail} 項失敗` : ''}`);
process.exit(fail ? 1 : 0);
