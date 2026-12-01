// Machiban sync API — Cloudflare Worker + SQLite-backed Durable Object.
// One Durable Object per room holds the authoritative queue state and fans
// out updates over hibernatable WebSockets. All queue rules live in the shared
// core module, so the server validates every op exactly like the browser does.
import { DurableObject } from 'cloudflare:workers';
import { applyOp, normalizeState, publicView, mineView, rollover, OpError, randomId } from '../src/js/core.js';

const DAY = 86400000;
const ROOM_TTL = 30 * DAY; // rooms (and any names in them) are deleted after 30 idle days
const ROOM_RE = /^[a-z0-9]{10}$/;
const MAX_BODY = 1_000_000;
const MAX_MSG = 16_384;
const MAX_SOCKETS = 400;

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

async function readJson(req) {
  const len = Number(req.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw new OpError('too_large');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new OpError('too_large');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new OpError('bad_json');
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
        const body = await readJson(req);
        const room = randomId(10);
        const key = randomId(28);
        const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
        await stub.init(await sha256(key), body.state || null);
        return withCors(json({ ok: true, room, key }), origin);
      }

      const m = url.pathname.match(/^\/api\/rooms\/([^/]+)\/(ws|state|op)$/);
      if (!m) return withCors(json({ ok: false, error: 'not_found' }, 404), origin);
      if (!ROOM_RE.test(m[1])) return withCors(json({ ok: false, error: 'not_found' }, 404), origin);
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
    this.remoteHits = new Map();
    this.msgBudget = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const got = await ctx.storage.get(['state', 'keyHash']);
      this.state = got.get('state') || null;
      this.keyHash = got.get('keyHash') || null;
    });
  }

  // RPC from the Worker when a room is created.
  async init(keyHash, rawState) {
    if (this.keyHash) throw new Error('room_exists');
    this.keyHash = keyHash;
    const now = Date.now();
    this.state = normalizeState(rawState, now);
    await this.ctx.storage.put({ keyHash, state: this.state, lastActive: now });
    await this.ctx.storage.setAlarm(now + ROOM_TTL);
    return true;
  }

  async isAdmin(key) {
    if (!key || typeof key !== 'string' || key.length > 64 || !this.keyHash) return false;
    return safeEqual(await sha256(key), this.keyHash);
  }

  async fetch(req) {
    if (!this.state) return json({ ok: false, error: 'not_found' }, 404);
    const url = new URL(req.url);
    const route = url.pathname.split('/').pop();
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    this.maybeRollover();

    if (route === 'ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ ok: false, error: 'upgrade_required' }, 426);
      if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return json({ ok: false, error: 'busy' }, 503);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ admin: false, ticket: '', ip, hello: false });
      this.scheduleAlarm();
      return new Response(null, { status: 101, webSocket: client });
    }

    const key = req.headers.get('X-Room-Key') || '';
    const admin = await this.isAdmin(key);
    if (key && !admin) return json({ ok: false, error: 'bad_key' }, 403);

    if (route === 'state' && req.method === 'GET') {
      const ticket = (url.searchParams.get('ticket') || '').slice(0, 32);
      return json({ ok: true, ...this.viewFor({ admin, ticket }) });
    }
    if (route === 'op' && req.method === 'POST') {
      const body = await readJson(req).catch(() => ({}));
      const res = await this.handleOp(body.op, { admin, ip });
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

    // crude per-socket flood guard (resets on hibernation, which is fine)
    const now = Date.now();
    const b = this.msgBudget.get(ws) || { t: now, n: 0 };
    if (now - b.t > 10000) {
      b.t = now;
      b.n = 0;
    }
    b.n++;
    this.msgBudget.set(ws, b);
    if (b.n > 60) return ws.send(JSON.stringify({ type: 'ack', req: data.req, ok: false, error: 'rate_limited' }));

    if (data.type === 'hello') {
      const key = typeof data.key === 'string' ? data.key : '';
      const admin = await this.isAdmin(key);
      if (key && !admin) {
        ws.send(JSON.stringify({ type: 'error', error: 'bad_key' }));
        return ws.close(4003, 'bad_key');
      }
      const ticket = typeof data.ticket === 'string' ? data.ticket.slice(0, 32) : '';
      const next = { ...att, admin, ticket, hello: true };
      ws.serializeAttachment(next);
      ws.send(JSON.stringify(this.viewFor(next)));
      return;
    }
    if (data.type === 'op') {
      if (!att.hello) return;
      const res = await this.handleOp(data.op, { admin: !!att.admin, ip: att.ip });
      ws.send(JSON.stringify({ type: 'ack', req: data.req, ...res }));
    }
  }

  webSocketClose(ws, code) {
    this.msgBudget.delete(ws);
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  webSocketError(ws) {
    this.msgBudget.delete(ws);
  }

  async handleOp(op, { admin, ip }) {
    if (!op || typeof op !== 'object' || typeof op.type !== 'string') return { ok: false, error: 'bad_op' };
    if (!admin) {
      if (op.type === 'issue') {
        if (!this.state.settings.remoteJoin) return { ok: false, error: 'forbidden', status: 403 };
        const now = Date.now();
        const hits = (this.remoteHits.get(ip) || []).filter((t) => now - t < 600000);
        const remoteWaiting = this.state.tickets.filter((t) => t.src === 'remote' && t.status === 'waiting').length;
        if (hits.length >= 3 || remoteWaiting >= 150) return { ok: false, error: 'rate_limited', status: 429 };
        hits.push(now);
        this.remoteHits.set(ip, hits);
        op = { type: 'issue', cat: op.cat, party: op.party, name: op.name, src: 'remote' };
      } else if (op.type === 'cancel') {
        if (typeof op.id !== 'string' || op.id.length < 12) return { ok: false, error: 'forbidden', status: 403 };
        op = { type: 'cancel', id: op.id };
      } else {
        return { ok: false, error: 'forbidden', status: 403 };
      }
    }

    if (op.type === 'destroy') {
      for (const ws of this.ctx.getWebSockets()) this.closeGone(ws);
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.state = null;
      this.keyHash = null;
      return { ok: true, result: {} };
    }

    try {
      const { state, result } = applyOp(this.state, op, Date.now());
      this.state = state;
      await this.persist();
      this.broadcast();
      if (!admin) return { ok: true, result: { ticket: result.ticket ? mineView(state, result.ticket.id) : null } };
      return { ok: true, result };
    } catch (e) {
      if (e instanceof OpError) return { ok: false, error: e.code };
      throw e;
    }
  }

  viewFor(att) {
    const state = att.admin ? this.state : publicView(this.state);
    return { type: 'state', role: att.admin ? 'admin' : 'viewer', state, mine: att.ticket ? mineView(this.state, att.ticket) : undefined };
  }

  broadcast() {
    let pub = null;
    let full = null;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() || {};
      if (!att.hello) continue;
      let payload;
      if (att.admin) {
        full ??= JSON.stringify({ type: 'state', role: 'admin', state: this.state });
        payload = full;
      } else if (att.ticket) {
        payload = JSON.stringify(this.viewFor(att));
      } else {
        pub ??= JSON.stringify({ type: 'state', role: 'viewer', state: publicView(this.state) });
        payload = pub;
      }
      try {
        ws.send(payload);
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
    const now = Date.now();
    await this.ctx.storage.put({ state: this.state, lastActive: now });
    this.scheduleAlarm();
  }

  // While screens are connected wake up hourly (to roll the day over); otherwise
  // sleep until the room expires.
  async scheduleAlarm() {
    const lastActive = (await this.ctx.storage.get('lastActive')) || Date.now();
    const expiry = lastActive + ROOM_TTL;
    const next = this.ctx.getWebSockets().length ? Math.min(expiry, Date.now() + 3600000) : expiry;
    const current = await this.ctx.storage.getAlarm();
    if (!current || current > next + 60000 || current < Date.now()) await this.ctx.storage.setAlarm(next);
  }

  async alarm() {
    if (!this.state) return;
    const lastActive = (await this.ctx.storage.get('lastActive')) || 0;
    if (Date.now() - lastActive >= ROOM_TTL) {
      for (const ws of this.ctx.getWebSockets()) this.closeGone(ws);
      await this.ctx.storage.deleteAll();
      this.state = null;
      this.keyHash = null;
      return;
    }
    this.maybeRollover();
    await this.scheduleAlarm();
  }
}
