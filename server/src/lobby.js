// ─────────────────────────────────────────────────────────────
// 教室大廳（每個教室編號一個）：顯示誰在線上、送出挑戰、接受後開對戰房間
// 線上名單與挑戰邀請都存在 WebSocket 的附帶資料裡，不寫入任何儲存空間。
// ─────────────────────────────────────────────────────────────
import { DurableObject } from 'cloudflare:workers';
import { Store } from './firestore.js';

const CHALLENGE_TTL = 60_000;

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null; this.roomAt = 0;
    // 心跳（ping）由平台自動回應，不會喚醒房間，也不計費
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** 教室資料只放在記憶體 10 分鐘（老師改了題庫或刪掉教室，最慢 10 分鐘生效），不寫房間儲存 */
  async loadRoom(code) {
    if (this.room && this.roomAt > Date.now() - 10 * 60_000) return this.room;
    const r = await new Store(this.env).get(`rooms/${code}`);
    this.room = r ? { id: code, code, name: r.name, bankId: r.bankId } : null;
    this.roomAt = Date.now();
    return this.room;
  }

  async fetch(req) {
    const user = JSON.parse(decodeURIComponent(req.headers.get('x-xueba-user')));
    const code = new URL(req.url).pathname.split('/').pop();
    const room = await this.loadRoom(code);
    if (!room) return new Response('找不到這個教室', { status: 404 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [user.studentNo]);
    server.serializeAttachment({ user, challenging: null, at: 0 });
    server.send(JSON.stringify({ t: 'hello', me: user, room: { code: room.code, name: room.name } }));
    this.broadcastPresence();
    return new Response(null, { status: 101, webSocket: client });
  }

  online(except) {
    const seen = new Map();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment();
      if (a?.user && !seen.has(a.user.studentNo)) seen.set(a.user.studentNo, { studentNo: a.user.studentNo, name: a.user.name, className: a.user.className });
    }
    return [...seen.values()];
  }
  broadcastPresence(except) {
    const msg = JSON.stringify({ t: 'presence', online: this.online(except) });
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) try { ws.send(msg); } catch { }
  }
  sendTo(studentNo, obj) {
    const msg = JSON.stringify(obj); let n = 0;
    for (const ws of this.ctx.getWebSockets(studentNo)) { try { ws.send(msg); n++; } catch { } }
    return n;
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = ws.deserializeAttachment(); const me = a.user;
    const now = Date.now();

    if (m.t === 'challenge') {
      const to = String(m.to || '');
      if (to === me.studentNo) return ws.send(JSON.stringify({ t: 'error', msg: '不能挑戰自己' }));
      const n = this.sendTo(to, { t: 'challenged', from: { studentNo: me.studentNo, name: me.name, className: me.className } });
      if (!n) return ws.send(JSON.stringify({ t: 'error', msg: '對方已經不在線上' }));
      ws.serializeAttachment({ ...a, challenging: to, at: now });
      ws.send(JSON.stringify({ t: 'challenge_sent', to }));
    }
    else if (m.t === 'cancel') {
      if (a.challenging) this.sendTo(a.challenging, { t: 'challenge_cancelled', from: me.studentNo });
      ws.serializeAttachment({ ...a, challenging: null });
    }
    else if (m.t === 'decline') {
      this.sendTo(String(m.from), { t: 'declined', by: { studentNo: me.studentNo, name: me.name } });
    }
    else if (m.t === 'accept') {
      const from = String(m.from || '');
      // 確認對方真的有向我發出、而且還沒過期的挑戰
      const src = this.ctx.getWebSockets(from).find(s => {
        const x = s.deserializeAttachment();
        return x.challenging === me.studentNo && now - x.at < CHALLENGE_TTL;
      });
      if (!src) return ws.send(JSON.stringify({ t: 'error', msg: '這個挑戰已經失效' }));
      const sa = src.deserializeAttachment();
      for (const s of this.ctx.getWebSockets(from)) s.serializeAttachment({ ...s.deserializeAttachment(), challenging: null });
      const battleId = crypto.randomUUID();
      try {
        const stub = this.env.BATTLE.get(this.env.BATTLE.idFromName(battleId));
        await stub.init({ battleId, room: this.room, players: [sa.user, me] });
      } catch (e) {
        const msg = JSON.stringify({ t: 'error', msg: '開房失敗：' + (e.message || e) });
        ws.send(msg); src.send(msg); return;
      }
      const start = { t: 'start', battleId, players: [sa.user.name, me.name] };
      this.sendTo(from, start); this.sendTo(me.studentNo, start);
    }
  }

  async webSocketClose(ws, code) {
    const a = ws.deserializeAttachment();
    if (a?.challenging) this.sendTo(a.challenging, { t: 'challenge_cancelled', from: a.user.studentNo });
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { }
    this.broadcastPresence(ws);
  }
  async webSocketError(ws) { this.broadcastPresence(ws); }
}
