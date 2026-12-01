// State containers. LocalStore keeps everything in this browser (and syncs
// between tabs/windows of the same device). CloudStore talks to the Machiban
// sync API so several devices — staff tablet, kiosk, wall display and the
// customers' phones — see the same queue in real time.
import { applyOp, createState, normalizeState, mineView, rollover, OpError } from './core.js';

export const API = (typeof __API__ !== 'undefined' && __API__) || 'https://machiban-api.6u.workers.dev';
const STATE_KEY = 'mb:state';
const CONN_KEY = 'mb:conn';
const TICKETS_KEY = 'mb:tickets';

export const storage = {
  get(k, def = null) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? def : JSON.parse(v);
    } catch {
      return def;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
  del(k) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

const ROOM_RE = /^[a-z0-9]{10}$/;
const KEY_RE = /^[a-z0-9]{20,64}$/;
export const validRoom = (r) => typeof r === 'string' && ROOM_RE.test(r);
export const validKey = (k) => typeof k === 'string' && KEY_RE.test(k);

/** This device's own (staff) connection: local, or a cloud room with the admin key. */
export function getConn() {
  const c = storage.get(CONN_KEY);
  if (c && c.mode === 'cloud' && validRoom(c.room) && validKey(c.key)) return { mode: 'cloud', room: c.room, key: c.key, kioskKey: validKey(c.kioskKey) ? c.kioskKey : '' };
  return { mode: 'local' };
}
export function setConn(c) {
  if (c.mode === 'cloud') storage.set(CONN_KEY, { mode: 'cloud', room: c.room, key: c.key, kioskKey: c.kioskKey || '' });
  else storage.del(CONN_KEY);
}
export const hasLocalState = () => !!storage.get(STATE_KEY);

export function myTickets() {
  const list = storage.get(TICKETS_KEY, []);
  return Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string') : [];
}
export function rememberTicket(entry) {
  const list = myTickets().filter((x) => x.id !== entry.id);
  list.unshift({ ...entry, at: Date.now() });
  storage.set(TICKETS_KEY, list.slice(0, 8));
}
export function forgetTicket(id) {
  storage.set(TICKETS_KEY, myTickets().filter((x) => x.id !== id));
}

class BaseStore extends EventTarget {
  state = null;
  mine = null;
  role = 'viewer';
  status = 'connecting';
  error = null;
  emit() {
    this.dispatchEvent(new Event('change'));
  }
  on(fn) {
    this.addEventListener('change', fn);
    return () => this.removeEventListener('change', fn);
  }
  /** Fires every ~20 s so screens can refresh "waited N min" labels. */
  onTick(fn) {
    this.addEventListener('tick', fn);
    return () => this.removeEventListener('tick', fn);
  }
  tickNow() {
    this.dispatchEvent(new Event('tick'));
  }
  get isAdmin() {
    return this.role === 'admin';
  }
  /** Admins and kiosks may issue tickets. */
  get canIssue() {
    return this.role === 'admin' || this.role === 'kiosk';
  }
}

export class LocalStore extends BaseStore {
  mode = 'local';
  role = 'admin';
  status = 'online';

  constructor({ ticket } = {}) {
    super();
    this.ticket = ticket || '';
    this.read();
    if ('BroadcastChannel' in self) {
      this.bc = new BroadcastChannel('machiban');
      this.bc.onmessage = () => this.refresh();
    }
    this.onStorage = (e) => {
      if (e.key === STATE_KEY) this.refresh();
    };
    addEventListener('storage', this.onStorage);
    this.timer = setInterval(() => this.tick(), 20000);
  }

  read() {
    const raw = storage.get(STATE_KEY);
    this.state = raw ? normalizeState(raw) : null;
    this.mine = this.state && this.ticket ? mineView(this.state, this.ticket) : null;
  }
  refresh() {
    this.read();
    this.emit();
  }
  save(state) {
    if (!storage.set(STATE_KEY, state)) throw new OpError('storage');
    this.state = state;
    this.mine = this.ticket ? mineView(state, this.ticket) : null;
    this.bc?.postMessage(state.rev);
    this.emit();
  }
  tick() {
    if (this.state) {
      const next = structuredClone(this.state);
      if (rollover(next)) return this.save(next);
    }
    this.tickNow();
  }
  init(preset, extra) {
    this.save(createState(preset, extra));
  }
  restore(raw) {
    this.save(normalizeState(raw));
  }
  async op(op) {
    const run = () => {
      const raw = storage.get(STATE_KEY);
      if (!raw) throw new OpError('no_state');
      const { state, result } = applyOp(normalizeState(raw), op);
      this.save(state);
      return result;
    };
    if (navigator.locks?.request) return navigator.locks.request('machiban-state', run);
    return run();
  }
  close() {
    clearInterval(this.timer);
    removeEventListener('storage', this.onStorage);
    this.bc?.close();
  }
}

export class CloudStore extends BaseStore {
  mode = 'cloud';

  constructor({ room, key, ticket }) {
    super();
    this.room = room;
    this.key = key || '';
    this.ticket = ticket || '';
    this.pending = new Map();
    this.seq = 0;
    this.retry = 0;
    this.closed = false;
    this.onOnline = () => this.reconnectNow();
    this.onVisible = () => {
      if (document.visibilityState === 'visible') this.reconnectNow();
    };
    addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisible);
    this.tickTimer = setInterval(() => this.tickNow(), 20000);
    this.connect();
  }

  connect() {
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    this.status = this.state ? 'reconnecting' : 'connecting';
    this.emit();
    let ws;
    try {
      ws = new WebSocket(API.replace(/^http/, 'ws') + `/api/rooms/${this.room}/ws`);
    } catch {
      return this.scheduleReconnect();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify({ type: 'hello', key: this.key || undefined, ticket: this.ticket || undefined }));
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => ws.readyState === 1 && ws.send('ping'), 25000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let d;
      try {
        d = JSON.parse(e.data);
      } catch {
        return;
      }
      if (d.type === 'state') {
        this.state = normalizeIncoming(d.state);
        this.role = ['admin', 'kiosk'].includes(d.role) ? d.role : 'viewer';
        if (this.ticket) this.mine = d.mine || (this.state.pub ? null : mineView(this.state, this.ticket));
        this.status = 'online';
        this.error = null;
        this.emit();
      } else if (d.type === 'ack') {
        const p = this.pending.get(d.req);
        if (!p) return;
        this.pending.delete(d.req);
        clearTimeout(p.timer);
        if (d.ok) p.resolve(d.result || {});
        else p.reject(new OpError(d.error || 'server'));
      } else if (d.type === 'error') {
        this.error = d.error;
        if (d.error === 'bad_key') this.fail('bad_key');
      } else if (d.type === 'gone') {
        this.fail('gone');
      }
    };
    ws.onclose = (e) => {
      // Only fail ops that were sent on this socket; a superseded socket must
      // not reject ops already in flight on its replacement.
      for (const [req, p] of this.pending) {
        if (p.ws !== ws) continue;
        clearTimeout(p.timer);
        this.pending.delete(req);
        p.reject(new OpError('offline'));
      }
      if (this.ws !== ws || this.closed) return;
      clearInterval(this.pingTimer);
      if (e.code === 4004) return this.fail('gone');
      if (e.code === 4003) return this.fail('bad_key');
      this.status = 'offline';
      this.emit();
      this.scheduleReconnect();
    };
  }

  fail(code) {
    this.closed = true;
    this.status = code;
    this.error = code;
    this.ws?.close();
    this.emit();
  }

  scheduleReconnect() {
    if (this.closed) return;
    const delay = Math.min(15000, 600 * 2 ** this.retry) + Math.random() * 600;
    this.retry = Math.min(this.retry + 1, 6);
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  reconnectNow() {
    if (this.closed) return;
    if (!this.ws || this.ws.readyState > 1) {
      this.retry = 0;
      this.connect();
    }
  }

  async op(op) {
    if (this.closed) throw new OpError(this.status);
    if (this.ws && this.ws.readyState === 1) {
      return new Promise((resolve, reject) => {
        const req = ++this.seq;
        const timer = setTimeout(() => {
          this.pending.delete(req);
          reject(new OpError('timeout'));
        }, 10000);
        this.pending.set(req, { resolve, reject, timer, ws: this.ws });
        this.ws.send(JSON.stringify({ type: 'op', req, op }));
      });
    }
    // Fallback while the socket reconnects.
    let res;
    try {
      res = await fetch(`${API}/api/rooms/${this.room}/op`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(this.key ? { 'X-Room-Key': this.key } : {}) },
        body: JSON.stringify({ op }),
      });
    } catch {
      throw new OpError('offline');
    }
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new OpError(data.error || 'server');
    return data.result || {};
  }

  close() {
    this.closed = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    clearInterval(this.tickTimer);
    removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.ws?.close();
  }
}

// Public views carry precomputed intervals (iv); full admin state is repaired.
function normalizeIncoming(s) {
  if (s && s.pub) return s;
  return normalizeState(s);
}

export async function createRoom(state) {
  let res;
  try {
    res = await fetch(`${API}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
    });
  } catch {
    throw new OpError('offline');
  }
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new OpError(data.error || 'server');
  return { room: data.room, key: data.key, kioskKey: data.kioskKey || '' };
}

let current = null;
let currentSig = '';
/** Returns a shared store for the given connection, reusing it across screens. */
export function openStore(conn) {
  const sig = conn.mode === 'cloud' ? `c:${conn.room}:${conn.key || ''}:${conn.ticket || ''}` : `l:${conn.ticket || ''}`;
  if (current && sig === currentSig && !current.closed) return current;
  current?.close();
  current = conn.mode === 'cloud' ? new CloudStore(conn) : new LocalStore(conn);
  currentSig = sig;
  return current;
}
