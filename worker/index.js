// Machiban sync API — Cloudflare Worker + SQLite-backed Durable Object.
// One Durable Object per room holds the authoritative queue state and fans
// out updates over hibernatable WebSockets. All queue rules live in the shared
// core module, so the server validates every op exactly like the browser does.
//
// Roles (decided per connection by the key it presents):
//   admin  — staff devices (room key): every op, full state incl. names
//   kiosk  — ticket kiosks (kiosk key): may only issue tickets, public view
//   viewer — anyone with the room id: public view; may cancel own ticket by
//            its secret id and (if enabled) join the queue online
import { DurableObject } from 'cloudflare:workers';
import { applyOp, normalizeState, publicView, mineView, rollover, OpError, randomId } from '../src/js/core.js';

const DAY = 86400000;
const ROOM_TTL = 30 * DAY; // rooms (and any names in them) are deleted after 30 idle days
const ROOM_RE = /^[a-z0-9]{10}$/;
const CREATE_BODY = 256_000;
const OP_BODY = 16_384;
const MAX_MSG = 16_384;
const MAX_VIEWERS = 400; // sockets that said hello as viewers
const MAX_SOCKETS = 460; // hard cap incl. not-yet-authenticated sockets
const MAX_PER_IP = 40; // a busy shop's guest Wi-Fi can share one IP
const HELLO_MS = 10000;
const REMOTE_PER_IP = 3; // online check-ins per IP per 10 min
const REMOTE_PER_ROOM = 30; // online check-ins per room per 10 min
const REMOTE_WAITING = 100;

const enc = new TextEncoder();
async function sha256(s) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function allowedOrigin(req, env) {
  const origin = req.headers.get('Origin');
  if (!origin) return null; // non-browser client
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return false;
}

function withCors(res, origin) {
  if (!origin || res.status === 101) return res;
  const r = new Response(res.body, res);
  r.headers.set('Access-Control-Allow-Origin', origin);
  r.headers.set('Vary', 'Origin');
  r.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  r.headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Room-Key');
  r.headers.set('Access-Control-Max-Age', '86400');
  return r;
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });

/** Reads a JSON body without ever buffering more than `limit` bytes (chunked uploads included). */
async function readJson(req, limit) {
  const len = Number(req.headers.get('Content-Length') || 0);
  if (len > limit) throw new OpError('too_large');
  if (!req.body) return {};
  const reader = req.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new OpError('too_large');
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(buf) || '{}');
  } catch {
    throw new OpError('bad_json');
  }
}

/** Milliseconds until the next local midnight in `tz` (+2 s margin). */
function msToMidnight(now, tz) {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
        .formatToParts(now)
        .map((p) => [p.type, Number(p.value)]),
    );
    const elapsed = ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000 + (now % 1000);
    return Math.max(60000, DAY - elapsed + 2000);
  } catch {
    return 3600000;
  }
}

export default {
  async fetch(req, env) {
    const origin = allowedOrigin(req, env);
    if (origin === false) return json({ ok: false, error: 'origin' }, 403);
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin);

    try {
      if (url.pathname === '/' || url.pathname === '/api/health') {
        return withCors(json({ ok: true, service: 'machiban-api' }), origin);
      }

      if (url.pathname === '/api/rooms' && req.method === 'POST') {
        const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
        if (env.CREATE_LIMITER) {
          const { success } = await env.CREATE_LIMITER.limit({ key: ip });
          if (!success) return withCors(json({ ok: false, error: 'rate_limited' }, 429), origin);
        }
        const body = await readJson(req, CREATE_BODY);
        const room = randomId(10);
        const key = randomId(28);
        const kioskKey = randomId(28);
        const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
        await stub.init(await sha256(key), await sha256(kioskKey), body.state || null);
        return withCors(json({ ok: true, room, key, kioskKey }), origin);
      }

      const m = url.pathname.match(/^\/api\/rooms\/([^/]+)\/(ws|state|op)$/);
      if (!m || !ROOM_RE.test(m[1])) return withCors(json({ ok: false, error: 'not_found' }, 404), origin);
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      return withCors(await stub.fetch(req), origin);
    } catch (e) {
      if (e instanceof OpError) return withCors(json({ ok: false, error: e.code }, 400), origin);
      console.error(e);
      return withCors(json({ ok: false, error: 'server' }, 500), origin);
    }
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.state = null;
    this.keyHash = null;
    this.kioskHash = null;
    this.remoteHits = new Map();
    this.msgBudget = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const got = await ctx.storage.get(['state', 'keyHash', 'kioskHash']);
      this.state = got.get('state') || null;
      this.keyHash = got.get('keyHash') || null;
      this.kioskHash = got.get('kioskHash') || null;
    });
  }

  // RPC from the Worker when a room is created.
  async init(keyHash, kioskHash, rawState) {
    if (this.keyHash) throw new Error('room_exists');
    const now = Date.now();
    const state = normalizeState(rawState, now);
    // Only carry over what is still live; history stays on the creating device.
    state.tickets = state.tickets.filter((t) => t.status === 'waiting' || t.status === 'called');
    this.keyHash = keyHash;
    this.kioskHash = kioskHash;
    this.state = state;
    await this.ctx.storage.put({ keyHash, kioskHash, state, lastActive: now });
    await this.scheduleAlarm();
    return true;
  }

  async roleFor(key) {
    if (!key || typeof key !== 'string' || key.length > 64) return key ? null : 'viewer';
    const h = await sha256(key);
    if (this.keyHash && safeEqual(h, this.keyHash)) return 'admin';
    if (this.kioskHash && safeEqual(h, this.kioskHash)) return 'kiosk';
    return null; // a key was given but it is wrong
  }

  async fetch(req) {
    const url = new URL(req.url);
    const route = url.pathname.split('/').pop();
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';

    if (!this.state) {
      // Tell sockets explicitly that the room is gone instead of failing the upgrade.
      if (route === 'ws' && req.headers.get('Upgrade') === 'websocket') {
        const [client, server] = Object.values(new WebSocketPair());
        server.accept();
        server.send(JSON.stringify({ type: 'gone' }));
        server.close(4004, 'gone');
        return new Response(null, { status: 101, webSocket: client });
      }
      return json({ ok: false, error: 'not_found' }, 404);
    }
    this.maybeRollover();

    if (route === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ ok: false, error: 'upgrade_required' }, 426);
      const now = Date.now();
      let total = 0;
      let fromIp = 0;
      for (const ws of this.ctx.getWebSockets()) {
        const att = ws.deserializeAttachment() || {};
        if (!att.hello && now - (att.t || 0) > HELLO_MS) {
          try {
            ws.close(4008, 'hello_timeout');
          } catch {
            /* gone */
          }
          continue;
        }
        total++;
        if (att.ip === ip && att.role !== 'admin' && att.role !== 'kiosk') fromIp++;
      }
      if (total >= MAX_SOCKETS || fromIp >= MAX_PER_IP) return json({ ok: false, error: 'busy' }, 503);
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role: 'viewer', ticket: '', ip, hello: false, t: now });
      return new Response(null, { status: 101, webSocket: client });
    }

    const role = await this.roleFor(req.headers.get('X-Room-Key') || '');
    if (!role) return json({ ok: false, error: 'bad_key' }, 403);

    if (route === 'state' && req.method === 'GET') {
      const ticket = (url.searchParams.get('ticket') || '').slice(0, 32);
      return json({ ok: true, ...this.viewFor(role, ticket) });
    }
    if (route === 'op' && req.method === 'POST') {
      const body = await readJson(req, OP_BODY).catch((e) => ({ _err: e.code || 'bad_json' }));
      if (body._err) return json({ ok: false, error: body._err }, 400);
      const res = await this.handleOp(body.op, { role, ip });
      return json(res, res.ok ? 200 : res.status || 400);
    }
    return json({ ok: false, error: 'not_found' }, 404);
  }

  async webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > MAX_MSG) return;
    if (!this.state) return this.closeGone(ws);
    let data;
    try {
      data = JSON.parse(msg);
    } catch {
      return;
    }
    if (!data || typeof data !== 'object') return;
    const att = ws.deserializeAttachment() || {};

    // per-socket flood guard (resets on hibernation, which is fine)
    const now = Date.now();
    const b = this.msgBudget.get(ws) || { t: now, n: 0 };
    if (now - b.t > 10000) {
      b.t = now;
      b.n = 0;
    }
    b.n++;
    this.msgBudget.set(ws, b);
    if (b.n > 40) {
      if (b.n > 200) ws.close(4029, 'rate_limited');
      return ws.send(JSON.stringify({ type: 'ack', req: data.req, ok: false, error: 'rate_limited' }));
    }

    if (data.type === 'hello') {
      const role = await this.roleFor(typeof data.key === 'string' ? data.key : '');
      if (!role) {
        ws.send(JSON.stringify({ type: 'error', error: 'bad_key' }));
        return ws.close(4003, 'bad_key');
      }
      if (role === 'viewer') {
        let viewers = 0;
        for (const s of this.ctx.getWebSockets()) {
          const a = s.deserializeAttachment() || {};
          if (a.hello && a.role === 'viewer') viewers++;
        }
        if (viewers >= MAX_VIEWERS) return ws.close(1013, 'busy');
      }
      const wanted = typeof data.ticket === 'string' ? data.ticket.slice(0, 32) : '';
      // Only follow tickets that exist, so idle sockets can't make broadcasts expensive.
      const ticket = wanted && this.state.tickets.some((t) => t.id === wanted) ? wanted : '';
      const next = { ...att, role, ticket, hello: true };
      ws.serializeAttachment(next);
      ws.send(this.payloadFor(next));
      return;
    }
    if (data.type === 'op') {
      if (!att.hello) return;
      const res = await this.handleOp(data.op, { role: att.role, ip: att.ip, ws });
      ws.send(JSON.stringify({ type: 'ack', req: data.req, ...res }));
      if (res.ok && res.after) res.after();
    }
  }

  webSocketClose(ws, code) {
    this.msgBudget.delete(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  webSocketError(ws) {
    this.msgBudget.delete(ws);
  }

  async handleOp(op, { role, ip, ws }) {
    if (!op || typeof op !== 'object' || typeof op.type !== 'string') return { ok: false, error: 'bad_op' };
    const now = Date.now();
    if (role === 'kiosk') {
      if (op.type !== 'issue') return { ok: false, error: 'forbidden', status: 403 };
      op = { type: 'issue', cat: op.cat, party: op.party, name: op.name, src: 'kiosk' };
    } else if (role !== 'admin') {
      if (op.type === 'issue') {
        if (!this.state.settings.remoteJoin) return { ok: false, error: 'forbidden', status: 403 };
        const hits = (this.remoteHits.get(ip) || []).filter((t) => now - t < 600000);
        const recent = this.state.tickets.filter((t) => t.src === 'remote' && now - t.createdAt < 600000).length;
        const waiting = this.state.tickets.filter((t) => t.src === 'remote' && t.status === 'waiting').length;
        if (hits.length >= REMOTE_PER_IP || recent >= REMOTE_PER_ROOM || waiting >= REMOTE_WAITING) return { ok: false, error: 'rate_limited', status: 429 };
        hits.push(now);
        this.remoteHits.set(ip, hits);
        if (this.remoteHits.size > 5000) this.remoteHits.clear();
        op = { type: 'issue', cat: op.cat, party: op.party, name: op.name, src: 'remote' };
      } else if (op.type === 'cancel') {
        // Check existence first: unknown ids must stay cheap.
        if (typeof op.id !== 'string' || op.id.length < 12 || !this.state.tickets.some((t) => t.id === op.id)) return { ok: false, error: 'not_found', status: 404 };
        op = { type: 'cancel', id: op.id };
      } else {
        return { ok: false, error: 'forbidden', status: 403 };
      }
    }

    if (op.type === 'destroy') {
      for (const s of this.ctx.getWebSockets()) if (s !== ws) this.closeGone(s);
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.state = null;
      this.keyHash = null;
      this.kioskHash = null;
      return { ok: true, result: {}, after: () => ws && this.closeGone(ws) };
    }

    if (op.type === 'rotate') {
      const key = randomId(28);
      const kioskKey = randomId(28);
      this.keyHash = await sha256(key);
      this.kioskHash = await sha256(kioskKey);
      await this.ctx.storage.put({ keyHash: this.keyHash, kioskHash: this.kioskHash });
      const after = () => {
        for (const s of this.ctx.getWebSockets()) {
          const a = s.deserializeAttachment() || {};
          if (s !== ws && (a.role === 'admin' || a.role === 'kiosk')) {
            try {
              s.send(JSON.stringify({ type: 'error', error: 'bad_key' }));
              s.close(4003, 'bad_key');
            } catch {
              /* gone */
            }
          }
        }
      };
      if (!ws) after();
      return { ok: true, result: { key, kioskKey }, after };
    }

    try {
      const { state, result } = applyOp(this.state, op, now);
      this.state = state;
      await this.persist();
      this.broadcast();
      if (role !== 'admin') return { ok: true, result: { ticket: result.ticket ? mineView(state, result.ticket.id) : null } };
      return { ok: true, result };
    } catch (e) {
      if (e instanceof OpError) return { ok: false, error: e.code };
      throw e;
    }
  }

  viewFor(role, ticket) {
    const state = role === 'admin' ? this.state : publicView(this.state);
    return { type: 'state', role, state, mine: ticket ? mineView(this.state, ticket) : undefined };
  }

  payloadFor(att) {
    return JSON.stringify(this.viewFor(att.role, att.ticket));
  }

  broadcast() {
    // Serialize each view once; per-ticket sockets only add their small `mine` part.
    let pub = null;
    let full = null;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() || {};
      if (!att.hello) continue;
      let body;
      if (att.role === 'admin') body = full ??= JSON.stringify(this.state);
      else body = pub ??= JSON.stringify(publicView(this.state));
      const mine = att.ticket ? ',"mine":' + JSON.stringify(mineView(this.state, att.ticket)) : '';
      try {
        ws.send(`{"type":"state","role":"${att.role}"${mine},"state":${body}}`);
      } catch {
        /* socket went away */
      }
    }
  }

  closeGone(ws) {
    try {
      ws.send(JSON.stringify({ type: 'gone' }));
      ws.close(4004, 'gone');
    } catch {
      /* ignore */
    }
  }

  maybeRollover() {
    if (this.state && rollover(this.state, Date.now())) {
      this.ctx.storage.put('state', this.state);
      this.broadcast();
    }
  }

  async persist() {
    await this.ctx.storage.put({ state: this.state, lastActive: Date.now() });
    await this.scheduleAlarm();
  }

  // Wake at the next local midnight (daily reset) or when the room expires.
  async scheduleAlarm() {
    const now = Date.now();
    const lastActive = (await this.ctx.storage.get('lastActive')) || now;
    const next = Math.min(lastActive + ROOM_TTL, now + msToMidnight(now, this.state?.settings.tz));
    const current = await this.ctx.storage.getAlarm();
    if (!current || current > next || current < now) await this.ctx.storage.setAlarm(next);
  }

  async alarm() {
    if (!this.state) return;
    const lastActive = (await this.ctx.storage.get('lastActive')) || 0;
    if (Date.now() - lastActive >= ROOM_TTL) {
      for (const ws of this.ctx.getWebSockets()) this.closeGone(ws);
      await this.ctx.storage.deleteAll();
      this.state = null;
      this.keyHash = null;
      this.kioskHash = null;
      return;
    }
    this.maybeRollover();
    await this.scheduleAlarm();
  }
}
