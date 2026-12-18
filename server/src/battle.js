// ─────────────────────────────────────────────────────────────
// 對戰房間（每場對戰一個）：雙方用 WebSocket 連進來，所有判分與計算都在這裡。
// 省寫入的設計：
//   • 雙方同時作答；一方按「回合結束」，另一方剩下的時間縮短；回合結束時一起結算
//   • 對戰狀態只存在房間自己的儲存空間（每次作答／結算寫 1 筆），不碰資料庫
//   • 「點開題目的時間」記在 WebSocket 附帶資料，不寫儲存
//   • 計時不用鬧鐘：由雙方畫面在時間到時通知，伺服器用自己的時鐘確認
//   • 對戰結束才把整場紀錄一次寫進 D1 資料庫（同一批寫入）
// ─────────────────────────────────────────────────────────────
import { DurableObject } from 'cloudflare:workers';
import * as E from './engine.js';
import { Store } from './db.js';
import { mergeSettings, bonusOf } from './formula.js';

export const masteryKey = (schoolId, studentNo, bankId) => `${schoolId}|${studentNo}|${bankId}`;
const SAFETY_ALARM_MS = 30 * 60_000;   // 每 30 分鐘檢查一次是否有人離線不回來
const CLEANUP_MS = 10 * 60_000;        // 結束 10 分鐘後清掉房間資料

/** 學校設定，再套上教室自訂的數值科目與每回合答題時間 */
function roomSettings(settings, roomDoc, room) {
  const mine = roomDoc && roomDoc.schoolId === room.schoolId ? roomDoc : null;
  const s = mergeSettings(settings || {}, mine ? mine.formula : null);
  const t = Number(mine && mine.turnSeconds);
  if (Number.isFinite(t) && t >= 10 && t <= 300) s.turnSeconds = Math.round(t);
  return s;
}

export class BattleRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.g = null; this.meta = null; this.qmap = null; this.record = null;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async load() {
    if (this.g) return true;
    const m = await this.ctx.storage.get(['g', 'meta', 'bank']);
    if (!m.get('g')) return false;
    this.g = m.get('g'); this.meta = m.get('meta');
    this.qmap = new Map(m.get('bank').map(q => [q.id, q]));
    return true;
  }
  save() { this.g.rows = (this.g.rows || 0) + 1; return this.ctx.storage.put('g', this.g); }   // rows：房間儲存的寫入次數（估算額度用）

  /**
   * 建立對戰（讀資料庫 3～4 筆：設定、題庫、學生成績）
   *   連線對戰：由教室大廳呼叫，players 是兩位學生
   *   對戰電腦：由 /api/battle/ai 呼叫，players 只有一位學生，ai=true；電腦對手的數值和學生本人一樣
   */
  async init({ battleId, room, players, ai = false }) {
    if (await this.load()) throw new Error('房間已存在');
    const store = new Store(this.env);
    // 讀最新的教室資料（老師剛改過題庫、科目、答題時間也會馬上生效；不放進送給學生的房間資料）
    const roomDoc = await store.get(`rooms/${room.code}`);
    const fresh = roomDoc && roomDoc.schoolId === room.schoolId && Array.isArray(roomDoc.bankIds) && roomDoc.bankIds.length ? roomDoc.bankIds : null;
    const ids = fresh || room.bankIds || [];
    if (fresh) room = { ...room, bankIds: ids, name: roomDoc.name || room.name };
    const mastKeys = players.flatMap(p => ids.map(id => masteryKey(room.schoolId, p.studentNo, id)));
    const [settings, banks, mast, growth, ...grades] = await Promise.all([
      store.get(`settings/${room.schoolId}`),
      store.getMany('bankSecrets', ids),
      store.getMany('mastery', mastKeys),   // 每位學生在這些題庫的熟練度（答對的題目少出、答錯的多出）
      store.getMany('growth', players.map(p => `${room.schoolId}|${p.studentNo}`)),   // 學生加的能力點數
      ...players.map(p => store.get(`grades/${room.schoolId}|${p.studentNo}`)),
    ]);
    // 多個題庫合在一起出題（題目編號前面加上題庫編號，避免重複）
    const questions = [];
    for (const id of ids) {
      const b = banks.get(id);
      if (b && b.schoolId === room.schoolId) for (const q of b.questions || []) questions.push({ ...q, id: `${id}:${q.id}` });
    }
    if (!questions.length) throw new Error('這個教室的題庫沒有題目');
    // 題目太多時隨機取 2,500 題（房間儲存每筆上限 2 MB）
    while (questions.length > 2500) questions.splice(Math.floor(Math.random() * questions.length), 1);
    grades.forEach((gr, i) => { if (!gr) throw new Error(`找不到 ${players[i].display || players[i].name} 的成績`); });
    const now = Date.now();
    const bonusOfPlayer = p => { const d = growth.get(`${room.schoolId}|${p.studentNo}`); return d && d.schoolId === room.schoolId ? bonusOf(d) : null; };
    const bonuses = players.map(bonusOfPlayer);
    // 電腦對手的數值（含能力點數）和學生本人一樣
    if (ai) { players = [players[0], { uid: 'ai', studentNo: 'AI', name: '電腦對手', display: '電腦對手', className: '', photo: '', ai: true }]; grades.push(grades[0]); bonuses.push(bonuses[0]); }
    this.qmap = new Map(questions.map(q => [q.id, q]));
    // 熟練度：資料庫存「題庫內的題目編號」，這場對戰用「題庫編號:題目編號」
    const mastOf = p => {
      const out = {};
      for (const id of ids) {
        const d = mast.get(masteryKey(room.schoolId, p.studentNo, id));
        if (d && d.schoolId === room.schoolId && d.q) for (const [k, lv] of Object.entries(d.q)) out[`${id}:${k}`] = lv;
      }
      return out;
    };
    const mastery = players.map(p => p.ai ? {} : mastOf(p));
    this.meta = { battleId, room, mode: ai ? 'ai' : 'online', players: players.map(p => ({ uid: p.uid, studentNo: p.studentNo, name: p.name, display: p.display || p.name, photo: p.photo || '', className: p.className, ai: !!p.ai })) };
    this.g = E.createGame({
      players: players.map((p, i) => ({ ...this.meta.players[i], grade: grades[i], mastery: mastery[i], bonus: bonuses[i] })),
      bank: { questions }, settings: roomSettings(settings, roomDoc, room), now,   // 學校設定 + 教室自訂科目、答題時間
    });
    this.g.aiIndex = ai ? 1 : -1;
    if (ai) this.planAI(now + 1500);
    // 開局給雙方 15 秒連線的時間
    this.g.deadline = now + 15_000 + this.g.S.turnSeconds * 1000;
    this.g.rows = 5;   // 下面這次 put 有 4 個鍵＋1 個鬧鐘
    // mast：開局時的熟練度原始資料（含這場沒抽到的題目），結束時合併寫回
    await this.ctx.storage.put({ g: this.g, meta: this.meta, bank: questions, mast: Object.fromEntries(mast) });
    if (ai) await this.armAI();
    else await this.ctx.storage.setAlarm(now + SAFETY_ALARM_MS);
    return { ok: true };
  }

  async fetch(req) {
    const user = JSON.parse(decodeURIComponent(req.headers.get('x-xueba-user')));
    if (!(await this.load())) return new Response('找不到這場對戰', { status: 404 });
    const pi = this.meta.players.findIndex(p => p.uid === user.uid);
    if (pi < 0) return new Response('你不是這場對戰的玩家', { status: 403 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, ['p' + pi]);
    server.serializeAttachment({ pi, open: null });
    const now = Date.now();
    server.send(JSON.stringify({ t: 'state', view: E.viewFor(this.g, this.qmap, pi, now), room: this.meta.room, mode: this.meta.mode || 'online', online: this.online(), review: this.g.over ? this.review() : undefined }));
    this.notifyPresence();
    return new Response(null, { status: 101, webSocket: client });
  }

  online(except) {
    const on = [false, false];
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) { const a = ws.deserializeAttachment(); if (a) on[a.pi] = true; }
    if (this.g?.aiIndex >= 0) on[this.g.aiIndex] = true;   // 電腦對手永遠在線
    return on;
  }
  get isAI() { return this.g?.aiIndex >= 0; }
  notifyPresence(except) {
    const msg = JSON.stringify({ t: 'presence', online: this.online(except) });
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) try { ws.send(msg); } catch { }
  }
  review() { return this.g.history.map(h => E.reviewItem(h, this.qmap)); }

  /** 送出事件；有 to 的事件只送給那位玩家（自己的作答結果不讓對手看到） */
  broadcast(events) {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      const mine = events.filter(e => e.to === undefined || e.to === a.pi).map(({ to, ...e }) => e);
      try {
        ws.send(JSON.stringify({ t: 'update', events: mine, view: E.viewFor(this.g, this.qmap, a.pi, now), review: this.g.over ? this.review() : undefined }));
      } catch { }
    }
  }
  clearOpen(pi) {
    for (const ws of this.ctx.getWebSockets('p' + pi)) {
      const a = ws.deserializeAttachment(); if (a.open) ws.serializeAttachment({ ...a, open: null });
    }
  }
  openOf(pi) {
    for (const ws of this.ctx.getWebSockets('p' + pi)) { const a = ws.deserializeAttachment(); if (a.open) return a.open; }
    return null;
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 1000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!(await this.load())) return;
    const a = ws.deserializeAttachment(); const pi = a.pi; const g = this.g;
    const now = Date.now();
    const reply = o => ws.send(JSON.stringify(o));
    try {
      switch (m.t) {
        case 'sync':
          return reply({ t: 'state', view: E.viewFor(g, this.qmap, pi, now), online: this.online(), review: g.over ? this.review() : undefined });

        case 'open': {     // 點開卡牌：只記時間，不寫儲存（同時作答，對手看不到你點了哪張）
          const c = E.openCard(g, pi, String(m.card), now);
          ws.serializeAttachment({ ...a, open: { card: c.id, at: now } });
          return reply({ t: 'opened', card: c.id });
        }
        case 'cancel':
          ws.serializeAttachment({ ...a, open: null });
          return;

        case 'answer': {
          const op = a.open && a.open.card === String(m.card) ? a.open : null;
          if (!op) return reply({ t: 'error', code: 'not_open', msg: '請先點開這張卡牌' });
          const events = E.answerCard(g, this.qmap, pi, op.card, Number(m.k), op.at, now);
          this.clearOpen(pi);
          (g.missed = g.missed || [0, 0])[pi] = 0;
          await this.save();
          this.broadcast(events);
          if (g.over) await this.finalize();
          return;
        }
        case 'end': {
          if (this.openOf(pi)) return reply({ t: 'error', code: 'q_open', msg: '請先回答或關掉開著的題目' });
          const events = E.endTurn(g, this.qmap, pi, now);
          (g.missed = g.missed || [0, 0])[pi] = 0;
          if (this.isAI && events.some(e => e.e === 'roundStart')) this.planAI();   // 先排好電腦的牌再存，房間被清出記憶體後也接得上
          await this.save();
          this.broadcast(events);
          if (g.over) return this.finalize();
          if (this.isAI) await this.armAI();
          return;
        }
        case 'tick': {     // 任一方回報「時間到了」→ 伺服器自己確認
          if (g.over || now < g.deadline || now < g.revealUntil) return reply({ t: 'state', view: E.viewFor(g, this.qmap, pi, now), online: this.online() });
          return this.doTimeout(now);
        }
        case 'quit':
          E.forfeit(g, pi, 'quit', now);
          await this.save();
          this.broadcast([{ e: 'quit', pi }]);
          return this.finalize();
      }
    } catch (e) {
      if (e instanceof E.GameError) return reply({ t: 'error', code: e.code, msg: e.message });
      console.error(e);
      return reply({ t: 'error', code: 'server', msg: '伺服器發生錯誤' });
    }
  }

  /** 時間到：還開著的題目記為未作答，雙方一起結算；不在線上又沒按結束的一方連續兩回合超時 → 判定離線落敗 */
  async doTimeout(now) {
    const g = this.g;
    if (g.over || now < g.deadline || now < g.revealUntil) return;
    const on = this.online();
    g.missed = g.missed || [0, 0];
    for (const pi of [0, 1]) {
      const op = pi === g.aiIndex ? g.aiOpen : this.openOf(pi);
      if (op) E.recordTimeout(g, this.qmap, pi, op.card, op.at, now);
      this.clearOpen(pi);
      if (!g.P[pi].done && !on[pi]) g.missed[pi]++;
    }
    g.aiOpen = null;
    const events = E.checkTimeout(g, this.qmap, now) || [];
    if (!g.over) { const gone = [0, 1].find(pi => g.missed[pi] >= 2); if (gone !== undefined) E.forfeit(g, gone, 'abandon', now); }
    if (this.isAI && !g.over) this.planAI();
    await this.save();
    this.broadcast(events);
    if (g.over) return this.finalize();
    if (this.isAI) await this.armAI();
  }

  // ── 電腦對手（只在對戰電腦時使用）──
  // 電腦和學生同時作答：每回合開始時決定要出哪幾張，每張想幾秒（星級越高想越久），出完就按回合結束。
  /** 新回合開始時排好電腦要出的牌；start：第一個動作最早的時間 */
  planAI(start) {
    const g = this.g, p = g.P[g.aiIndex];
    if (!p || g.over) return;
    const plan = [];
    const def = p.hand.filter(c => c.type === 'def').sort((a, b) => b.star - a.star)[0];
    if (def && Math.random() < 0.75) plan.push(def.id);
    const sk = p.hand.find(c => c.type === 'skl');
    if (sk && Math.random() < 0.6) plan.push(sk.id);
    const atks = p.hand.filter(c => c.type === 'atk').sort((a, b) => b.star - a.star);
    if (atks.length) plan.push((Math.random() < 0.6 ? atks[0] : atks[Math.floor(Math.random() * atks.length)]).id);
    // 攻擊牌放中間或最後，順序有點變化
    if (plan.length > 1 && Math.random() < 0.5) plan.reverse();
    g.aiPlan = plan; g.aiOpen = null;
    g.aiNext = Math.max(start || 0, g.revealUntil) + 2500 + Math.floor(Math.random() * 2500);
  }

  /** 設定下一次鬧鐘：電腦的下一個動作，或這回合的截止時間（取早的） */
  armAI() {
    const g = this.g;
    if (g.over) return;
    const times = [g.deadline + 1500];
    if (!g.P[g.aiIndex].done) times.push(g.aiNext || Math.max(Date.now(), g.revealUntil) + 2000);
    g.rows = (g.rows || 0) + 1;   // 設定鬧鐘也算 1 筆寫入
    return this.ctx.storage.setAlarm(Math.max(Date.now() + 200, Math.min(...times)));
  }

  /** 電腦出一步：每次鬧鐘只做一個動作（翻開一張牌／作答／結束回合） */
  async aiStep(now) {
    const g = this.g, ai = g.aiIndex, p = g.P[ai];
    if (p.done || g.over) return this.armAI();
    if (now < g.revealUntil) { g.aiNext = Math.max(g.aiNext || 0, g.revealUntil + 2000); return this.armAI(); }
    if (g.aiOpen) {
      const c = p.hand.find(x => x.id === g.aiOpen.card), q = c && this.qmap.get(c.qid);
      const at = g.aiOpen.at; g.aiOpen = null;
      if (c && q) {
        const prob = Math.max(0.3, Math.min(0.95, 0.92 - 0.11 * (c.star - 1) + (p.atk - 75) / 300));   // 電腦答對機率：題目越難越低
        const wrong = [0, 1, 2, 3].filter(k => k !== q.answer);
        const chosen = Math.random() < prob ? q.answer : wrong[Math.floor(Math.random() * 3)];
        const events = E.answerCard(g, this.qmap, ai, c.id, chosen, at, now);
        g.aiNext = now + 1200 + Math.floor(Math.random() * 1800);
        await this.save();
        this.broadcast(events);
        return this.armAI();
      }
    }
    while (g.aiPlan && g.aiPlan.length) {
      const id = g.aiPlan.shift();
      const c = p.hand.find(x => x.id === id);
      if (!c || (c.type === 'atk' && p.attackUsed)) continue;
      g.aiOpen = { card: c.id, at: now };   // 翻牌只記在記憶體（省寫入）；幾秒後的鬧鐘接著作答
      g.aiNext = now + (g.P[1 - ai].done ? 1500 + Math.floor(Math.random() * 2000) : 3000 + c.star * 1000 + Math.floor(Math.random() * 3000));   // 學生已經結束 → 電腦答快一點
      return this.armAI();
    }
    const events = E.endTurn(g, this.qmap, ai, now);
    g.aiNext = null;
    if (events.some(e => e.e === 'roundStart')) this.planAI();
    await this.save();
    this.broadcast(events);
    if (g.over) return this.finalize();
    return this.armAI();
  }


  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { }
    this.notifyPresence(ws);
  }
  async webSocketError(ws) { this.notifyPresence(ws); }

  /** 對戰結束：整場紀錄一次寫入 D1；失敗就由鬧鐘重試 */
  async finalize() {
    const g = this.g;
    if (g.exported) return;
    this.record = E.exportRecord(g, this.qmap, { battleId: this.meta.battleId, schoolId: this.meta.room.schoolId, mode: this.meta.mode || 'online', roomCode: this.meta.room.code, roomName: this.meta.room.name, bankIds: this.meta.room.bankIds || [] });
    try {
      const mastery = await this.masteryOps();
      await new Store(this.env).saveBattle(this.meta.battleId, this.record, mastery);
      this.savedMastery = mastery;
      g.exported = true;
      g.rows = (g.rows || 0) + 1;
      await this.save();
      await this.ctx.storage.setAlarm(Date.now() + CLEANUP_MS);
    } catch (e) {
      console.error('saveBattle failed', e);
      g.exportTries = (g.exportTries || 0) + 1;
      await this.save();
      await this.ctx.storage.setAlarm(Date.now() + 60_000 * Math.min(30, g.exportTries));
    }
  }

  /** 結束時要寫回的熟練度：只寫這場有作答的（學生, 題庫） */
  async masteryOps() {
    const g = this.g, sid = this.meta.room.schoolId, ids = this.meta.room.bankIds || [];
    const orig = (await this.ctx.storage.get('mast')) || {};
    const ops = [];
    g.P.forEach((p, pi) => {
      if (p.ai) return;
      const touched = new Set(g.history.filter(h => h.pi === pi).map(h => String(h.qid).split(':')[0]));
      for (const bankId of ids) {
        if (!touched.has(bankId)) continue;
        const key = masteryKey(sid, p.studentNo, bankId), pre = bankId + ':';
        const q = { ...((orig[key] && orig[key].schoolId === sid && orig[key].q) || {}) };
        // 這場有載入的題目以對戰結果為準（等級 0 就刪掉）；沒載入的保留原值
        for (const id of this.qmap.keys()) if (id.startsWith(pre)) delete q[id.slice(pre.length)];
        for (const [id, lv] of Object.entries(p.mw || {})) if (id.startsWith(pre) && lv > 0) q[id.slice(pre.length)] = lv;
        ops.push({ key, data: { schoolId: sid, studentNo: p.studentNo, bankId, q, updatedAt: Date.now() } });
      }
    });
    return ops;
  }

  async alarm() {
    if (!(await this.load())) return;
    const g = this.g, now = Date.now();
    if (g.over) {
      if (!g.exported && (g.exportTries || 0) < 20) return this.finalize();
      // 紀錄已存好：清掉房間資料，不佔空間
      for (const ws of this.ctx.getWebSockets()) try { ws.close(1000, 'room closed'); } catch { }
      await this.ctx.storage.deleteAll();
      this.g = null;
      return;
    }
    if (this.isAI) {
      if (now >= g.deadline && now >= g.revealUntil) return this.doTimeout(now);
      // 房間曾被清出記憶體時，翻牌、下一步的時間可能沒存到：鬧鐘響了就直接出下一步
      if (!g.P[g.aiIndex].done && now >= g.revealUntil && (!g.aiNext || now >= g.aiNext - 50)) return this.aiStep(now);
      return this.armAI();
    }
    const on = this.online();
    if (!on[0] && !on[1]) { g.over = true; g.winner = -1; g.endReason = 'abandon'; g.endedAt = now; }
    else if (!on[0] || !on[1]) E.forfeit(g, on[0] ? 1 : 0, 'abandon', now);
    else { await this.ctx.storage.setAlarm(now + SAFETY_ALARM_MS); return; }
    await this.save();
    this.broadcast([{ e: 'abandon' }]);
    await this.finalize();
  }

  /** 本機模擬測試用：取出寫進資料庫的紀錄 */
  async devRecord() { return this.record && { ...this.record, _rows: this.g?.rows, _mastery: this.savedMastery || null }; }
}
