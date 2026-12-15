// 一鍵本機模擬：啟動本機伺服器 → 跑兩人對戰模擬 → 關閉伺服器
//   node test/run-local.mjs
import { spawn } from 'node:child_process';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const wr = spawn('npx', ['wrangler', 'dev', '--port', '8787', '--ip', '127.0.0.1', '--env-file', '.dev.vars.example', '--persist-to', `/tmp/xueba-test-${Date.now()}`], { cwd: new URL('..', import.meta.url).pathname, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
const stop = () => { try { process.kill(-wr.pid, 'SIGTERM'); } catch { } };   // 連同 wrangler 啟動的子程序一起關掉
process.on('SIGINT', () => { stop(); process.exit(130); });
let out = ''; wr.stdout.on('data', d => out += d); wr.stderr.on('data', d => out += d);
let up = false;
for (let i = 0; i < 60 && !up; i++) { await sleep(1000); try { up = (await fetch('http://127.0.0.1:8787/health')).ok; } catch { } }
if (!up) { console.log('本機伺服器啟動失敗：\n' + out.slice(-2000)); stop(); process.exit(1); }
let code = 0;
for (const t of (process.env.ONLY ? [process.env.ONLY] : ['./api.mjs', './sim.mjs'])) {   // 帳號與資料 API → 連線對戰
  console.log(`\n══ ${t === './sim.mjs' ? '連線對戰（兩台裝置）' : '帳號、資料 API ＋ 對戰電腦'} ══`);
  const p = spawn(process.execPath, [new URL(t, import.meta.url).pathname], { stdio: 'inherit' });
  code = (await new Promise(r => p.on('exit', r))) || code;
}
if (process.env.SHOW_SERVER_LOG) console.log(out.slice(-3000));
stop(); await sleep(800);
process.exit(code);
