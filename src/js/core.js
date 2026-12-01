// Machiban core — pure queue logic shared by the browser (local mode) and the
// Cloudflare Worker (cloud sync). No DOM, no I/O. Every op is validated here so
// the server can trust nothing but this module.

export const LANGS = ['ja', 'en', 'zh', 'ko', 'vi'];
export const STATUSES = ['waiting', 'called', 'done', 'noshow', 'cancelled'];
export const MAX_TICKETS = 2000;
export const MAX_CATEGORIES = 12;
export const MAX_COUNTERS = 24;
const HOUR = 3600000;

const L = (ja, en, zh, ko, vi) => ({ ja, en, zh, ko, vi });

export const PRESET_IDS = ['restaurant', 'office', 'clinic', 'general'];

const PRESETS = {
  restaurant: {
    numbering: 'shared', askParty: true, maxParty: 12, askName: true,
    counters: [],
    categories: [
      { id: 'table', name: L('テーブル席', 'Table', '餐桌', '테이블석', 'Bàn'), prefix: '', minutes: 6 },
      { id: 'counter', name: L('カウンター席', 'Counter seat', '吧台座位', '카운터석', 'Ghế quầy'), prefix: '', minutes: 4 },
      { id: 'any', name: L('どちらでも', 'Either is fine', '都可以', '상관없음', 'Chỗ nào cũng được'), prefix: '', minutes: 4, flex: true },
    ],
  },
  office: {
    numbering: 'category', askParty: false, maxParty: 1, askName: false,
    counters: [1, 2, 3, 4].map((n) => ({ id: 'w' + n, name: L(`${n}番窓口`, `Counter ${n}`, `${n}号窗口`, `${n}번 창구`, `Quầy số ${n}`) })),
    categories: [
      { id: 'a', name: L('証明書の発行', 'Certificates', '证明书办理', '증명서 발급', 'Cấp giấy chứng nhận'), prefix: 'A', minutes: 4 },
      { id: 'b', name: L('転入・転出・転居', 'Moving in / out', '迁入・迁出・迁居', '전입・전출・이사', 'Chuyển đến / chuyển đi'), prefix: 'B', minutes: 12 },
      { id: 'c', name: L('マイナンバーカード', 'My Number Card', '个人编号卡', '마이넘버 카드', 'Thẻ My Number'), prefix: 'C', minutes: 10 },
      { id: 'd', name: L('その他のご相談', 'Other inquiries', '其他咨询', '기타 상담', 'Tư vấn khác'), prefix: 'D', minutes: 8 },
    ],
  },
  clinic: {
    numbering: 'shared', askParty: false, maxParty: 1, askName: false,
    counters: [
      { id: 'r1', name: L('診察室1', 'Exam room 1', '1号诊室', '진료실 1', 'Phòng khám 1') },
      { id: 'r2', name: L('診察室2', 'Exam room 2', '2号诊室', '진료실 2', 'Phòng khám 2') },
      { id: 'pay', name: L('会計', 'Payment desk', '收费处', '수납', 'Quầy thanh toán') },
    ],
    categories: [
      { id: 'first', name: L('初診', 'First visit', '初诊', '초진', 'Khám lần đầu'), prefix: '', minutes: 12 },
      { id: 'return', name: L('再診', 'Return visit', '复诊', '재진', 'Tái khám'), prefix: '', minutes: 7 },
    ],
  },
  general: {
    numbering: 'shared', askParty: true, maxParty: 10, askName: false,
    counters: [],
    categories: [{ id: 'main', name: L('受付', 'Reception', '接待', '접수', 'Tiếp nhận'), prefix: '', minutes: 5 }],
  },
};

export const DEFAULT_SETTINGS = {
  preset: 'restaurant',
  storeName: '',
  notice: '',
  open: true,
  numbering: 'shared',
  startNumber: 1,
  askParty: true,
  maxParty: 12,
  askName: true,
  categories: [],
  counters: [],
  voice: true,
  chime: true,
  nearAlert: 3,
  dailyReset: true,
  remoteJoin: false,
  pin: '',
  tz: 'Asia/Tokyo',
};

const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

// ---------- small validators ----------
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;
export function str(v, max) {
  if (v == null) return '';
  return String(v).replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
export function int(v, min, max, def) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}
const bool = (v, def) => (typeof v === 'boolean' ? v : def);
const ID_RE = /^[a-z0-9_-]{1,16}$/;
// Rejects ids that collide with Object.prototype members (e.g. __proto__, constructor).
const okId = (id) => typeof id === 'string' && ID_RE.test(id) && !(id in Object.prototype);

export function randomId(len = 16) {
  const abc = 'abcdefghijkmnopqrstuvwxyz23456789'; // no l/1/0 for readability
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += abc[bytes[i] % abc.length];
  return out;
}

export function validTz(tz) {
  if (typeof tz !== 'string' || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function dayKey(now, tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

function sanitizeName(v, fallback) {
  const out = {};
  if (typeof v === 'string') {
    const s = str(v, 30);
    if (s) for (const l of LANGS) out[l] = s;
  } else if (v && typeof v === 'object') {
    for (const l of LANGS) {
      const s = str(v[l], 30);
      if (s) out[l] = s;
    }
  }
  if (!Object.keys(out).length && fallback) return sanitizeName(fallback);
  return out;
}

export function sanitizeSettings(input, prev = DEFAULT_SETTINGS) {
  const i = input && typeof input === 'object' ? input : {};
  const p = { ...DEFAULT_SETTINGS, ...prev };
  const s = {};
  s.preset = PRESET_IDS.includes(i.preset) ? i.preset : PRESET_IDS.includes(p.preset) ? p.preset : 'general';
  s.storeName = 'storeName' in i ? str(i.storeName, 40) : str(p.storeName, 40);
  s.notice = 'notice' in i ? str(i.notice, 120) : str(p.notice, 120);
  s.open = bool(i.open, bool(p.open, true));
  s.numbering = ['shared', 'category'].includes(i.numbering) ? i.numbering : p.numbering === 'category' ? 'category' : 'shared';
  s.startNumber = int(i.startNumber ?? p.startNumber, 1, 9000, 1);
  s.askParty = bool(i.askParty, bool(p.askParty, true));
  s.maxParty = int(i.maxParty ?? p.maxParty, 1, 50, 12);
  s.askName = bool(i.askName, bool(p.askName, false));
  s.voice = bool(i.voice, bool(p.voice, true));
  s.chime = bool(i.chime, bool(p.chime, true));
  s.nearAlert = int(i.nearAlert ?? p.nearAlert, 0, 20, 3);
  s.dailyReset = bool(i.dailyReset, bool(p.dailyReset, true));
  s.remoteJoin = bool(i.remoteJoin, bool(p.remoteJoin, false));
  const pin = 'pin' in i ? i.pin : p.pin;
  s.pin = typeof pin === 'string' && /^\d{4,8}$/.test(pin) ? pin : '';
  s.tz = validTz(i.tz) ? i.tz : validTz(p.tz) ? p.tz : 'UTC';

  const rawCats = Array.isArray(i.categories) ? i.categories : Array.isArray(p.categories) ? p.categories : [];
  const seen = new Set();
  s.categories = [];
  for (const c of rawCats.slice(0, MAX_CATEGORIES)) {
    if (!c || typeof c !== 'object') continue;
    let id = okId(c.id) && !seen.has(c.id) ? c.id : randomId(6);
    seen.add(id);
    const name = sanitizeName(c.name);
    if (!Object.keys(name).length) continue;
    s.categories.push({
      id,
      name,
      prefix: str(c.prefix, 2).toUpperCase().replace(/[^A-Z0-9]/g, ''),
      minutes: int(c.minutes, 1, 120, 5),
      flex: c.flex === true,
      paused: c.paused === true,
    });
  }
  if (!s.categories.length) s.categories = clone(PRESETS.general.categories);
  // A flex ("either") category only makes sense with at least one fixed category.
  if (s.categories.every((c) => c.flex)) s.categories[0].flex = false;

  const rawCounters = Array.isArray(i.counters) ? i.counters : Array.isArray(p.counters) ? p.counters : [];
  const seenC = new Set();
  s.counters = [];
  for (const c of rawCounters.slice(0, MAX_COUNTERS)) {
    if (!c || typeof c !== 'object') continue;
    const id = okId(c.id) && !seenC.has(c.id) ? c.id : randomId(6);
    seenC.add(id);
    const name = sanitizeName(c.name);
    if (Object.keys(name).length) s.counters.push({ id, name });
  }
  return s;
}

export function presetSettings(preset, extra = {}) {
  const base = PRESETS[preset] || PRESETS.general;
  return sanitizeSettings({ ...DEFAULT_SETTINGS, ...clone(base), preset, ...extra });
}

export function createState(preset = 'restaurant', extra = {}, now = Date.now()) {
  const settings = presetSettings(preset, extra);
  return { v: 1, rev: 1, day: dayKey(now, settings.tz), settings, seq: {}, tickets: [] };
}

// Repairs anything malformed (old versions, hand-edited backups, hostile input).
export function normalizeState(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || !raw.settings) return createState('restaurant', {}, now);
  const settings = sanitizeSettings(raw.settings);
  const catIds = new Set(settings.categories.map((c) => c.id));
  const tickets = [];
  const ids = new Set();
  for (const t of Array.isArray(raw.tickets) ? raw.tickets.slice(-MAX_TICKETS) : []) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || ids.has(t.id)) continue;
    if (!STATUSES.includes(t.status)) continue;
    ids.add(t.id);
    tickets.push({
      id: str(t.id, 32),
      no: str(t.no, 12),
      n: int(t.n, 0, 999999, 0),
      cat: catIds.has(t.cat) ? t.cat : settings.categories[0].id,
      party: int(t.party, 1, 50, 1),
      name: str(t.name, 40),
      note: str(t.note, 200),
      src: ['kiosk', 'staff', 'remote'].includes(t.src) ? t.src : 'staff',
      status: t.status,
      createdAt: int(t.createdAt, 0, 9e15, now),
      calledAt: t.calledAt ? int(t.calledAt, 0, 9e15, 0) : 0,
      callAt: t.callAt ? int(t.callAt, 0, 9e15, 0) : 0,
      doneAt: t.doneAt ? int(t.doneAt, 0, 9e15, 0) : 0,
      counter: typeof t.counter === 'string' ? str(t.counter, 16) : '',
      calls: int(t.calls, 0, 999, 0),
      by: catIds.has(t.by) ? t.by : '',
    });
  }
  const seq = {};
  if (raw.seq && typeof raw.seq === 'object') {
    for (const [k, v] of Object.entries(raw.seq)) if (okId(k)) seq[k] = int(v, 0, 999999, 0);
  }
  return {
    v: 1,
    rev: int(raw.rev, 0, 1e12, 1),
    day: typeof raw.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.day) ? raw.day : dayKey(now, settings.tz),
    settings,
    seq,
    tickets,
  };
}

// ---------- helpers ----------
export const catById = (state, id) => state.settings.categories.find((c) => c.id === id);
export const counterById = (state, id) => state.settings.counters.find((c) => c.id === id);
export function label(name, lang) {
  if (!name) return '';
  if (typeof name === 'string') return name;
  return name[lang] || name.en || name.ja || Object.values(name).find(Boolean) || '';
}
export function formatNo(prefix, n) {
  return (prefix || '') + String(n).padStart(3, '0');
}
const isFlex = (state, catId) => !!catById(state, catId)?.flex;
const byQueueOrder = (a, b) => a.createdAt - b.createdAt || a.n - b.n;

/** Waiting tickets in queue order. When catId is given, only tickets that a
 * "call next" on that category may take (its own + flexible "either" tickets). */
export function waitingList(state, catId) {
  const list = state.tickets.filter((t) => t.status === 'waiting');
  const filtered = catId ? list.filter((t) => t.cat === catId || (isFlex(state, t.cat) && !isFlex(state, catId))) : list;
  return filtered.sort(byQueueOrder);
}

export function calledList(state) {
  return state.tickets.filter((t) => t.status === 'called').sort((a, b) => (b.callAt || b.calledAt) - (a.callAt || a.calledAt));
}

/** Number of groups that will (most likely) be served before `ticket`. */
export function aheadOf(state, ticket) {
  if (!ticket || ticket.status !== 'waiting') return 0;
  const earlier = state.tickets.filter((t) => t.status === 'waiting' && byQueueOrder(t, ticket) < 0);
  if (isFlex(state, ticket.cat)) {
    const flexAhead = earlier.filter((t) => isFlex(state, t.cat)).length;
    const fixed = state.settings.categories.filter((c) => !c.flex && !c.paused);
    if (!fixed.length) return flexAhead;
    return flexAhead + Math.min(...fixed.map((c) => earlier.filter((t) => t.cat === c.id).length));
  }
  return earlier.filter((t) => t.cat === ticket.cat || isFlex(state, t.cat)).length;
}

/** Average time between calls for a category (ms), learned from today's calls. */
export function intervalMs(state, catId) {
  if (state.iv && state.iv[catId]) return state.iv[catId];
  const cat = catById(state, catId);
  const fallback = (cat ? cat.minutes : 5) * 60000;
  // A call belongs to the category that made it (`by`); flexible tickets called
  // by another category must not speed up this category's estimate.
  const relevant = (t) => t.calledAt && (t.by ? t.by === catId : t.cat === catId);
  const times = state.tickets.filter(relevant).map((t) => t.calledAt).sort((a, b) => a - b).slice(-9);
  const gaps = [];
  for (let k = 1; k < times.length; k++) {
    const d = times[k] - times[k - 1];
    if (d > 0 && d < HOUR) gaps.push(d);
  }
  if (gaps.length < 3) return fallback;
  const learned = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  // Blend with the configured value so one burst of calls does not collapse the estimate.
  return Math.round(learned * 0.7 + fallback * 0.3);
}

export function estimateMin(state, ticket) {
  if (!ticket || ticket.status !== 'waiting') return 0;
  const ahead = aheadOf(state, ticket);
  return Math.ceil((ahead * intervalMs(state, ticket.cat)) / 60000);
}

/** Groups a new ticket in this category would have ahead of it (mirrors aheadOf). */
export function queueLength(state, catId) {
  if (!isFlex(state, catId)) return waitingList(state, catId).length;
  const waiting = state.tickets.filter((t) => t.status === 'waiting');
  const flexN = waiting.filter((t) => isFlex(state, t.cat)).length;
  const fixed = state.settings.categories.filter((c) => !c.flex && !c.paused);
  if (!fixed.length) return flexN;
  return flexN + Math.min(...fixed.map((c) => waiting.filter((t) => t.cat === c.id).length));
}

export function categoryEstimateMin(state, catId) {
  return Math.ceil((queueLength(state, catId) * intervalMs(state, catId)) / 60000);
}

export function stats(state) {
  const t = state.tickets;
  const called = t.filter((x) => x.calledAt);
  const waits = called.map((x) => x.calledAt - x.createdAt).filter((d) => d >= 0);
  const byHour = new Array(24).fill(0);
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone: state.settings.tz, hour: 'numeric', hourCycle: 'h23' });
  } catch {
    fmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23' });
  }
  for (const x of t) {
    const h = Number(fmt.format(x.createdAt));
    if (h >= 0 && h < 24) byHour[h]++;
  }
  return {
    issued: t.length,
    waiting: t.filter((x) => x.status === 'waiting').length,
    called: t.filter((x) => x.status === 'called').length,
    done: t.filter((x) => x.status === 'done').length,
    noshow: t.filter((x) => x.status === 'noshow').length,
    cancelled: t.filter((x) => x.status === 'cancelled').length,
    people: t.filter((x) => x.status !== 'cancelled').reduce((a, x) => a + x.party, 0),
    avgWaitMin: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length / 60000) : 0,
    maxWaitMin: waits.length ? Math.round(Math.max(...waits) / 60000) : 0,
    byHour,
  };
}

const PUBLIC_FIELDS = ['no', 'n', 'cat', 'party', 'status', 'createdAt', 'calledAt', 'callAt', 'doneAt', 'counter', 'calls'];
const pick = (t) => Object.fromEntries(PUBLIC_FIELDS.map((k) => [k, t[k]]));

/** Redacted state safe for anyone holding the room id: no names, notes or ticket ids. */
export function publicView(state) {
  const live = state.tickets.filter((t) => t.status === 'waiting' || t.status === 'called');
  const recent = state.tickets
    .filter((t) => t.status === 'done' || t.status === 'noshow')
    .sort((a, b) => b.doneAt - a.doneAt)
    .slice(0, 12);
  const iv = {};
  for (const c of state.settings.categories) iv[c.id] = intervalMs(state, c.id);
  const st = stats(state);
  return {
    v: 1,
    pub: true,
    rev: state.rev,
    day: state.day,
    seq: {},
    tickets: [...live, ...recent].map(pick),
    settings: { ...state.settings, pin: '' },
    iv,
    served: st.done,
  };
}

/** The holder's own ticket (by secret id) with live position. */
export function mineView(state, id) {
  const t = state.tickets.find((x) => x.id === id);
  if (!t) return null;
  return { ...pick(t), id: t.id, ahead: aheadOf(state, t), est: estimateMin(state, t) };
}

// ---------- reducer ----------
export class OpError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export function rollover(state, now = Date.now()) {
  const today = dayKey(now, state.settings.tz);
  if (state.day === today) return false;
  state.day = today;
  if (state.settings.dailyReset) {
    state.tickets = [];
    state.seq = {};
  }
  state.rev++;
  return true;
}

function prune(state) {
  if (state.tickets.length <= MAX_TICKETS) return;
  const finished = state.tickets.filter((t) => t.status !== 'waiting' && t.status !== 'called').sort((a, b) => a.doneAt - b.doneAt);
  const drop = new Set(finished.slice(0, state.tickets.length - MAX_TICKETS).map((t) => t.id));
  state.tickets = state.tickets.filter((t) => !drop.has(t.id));
}

function need(state, id, statuses) {
  const t = state.tickets.find((x) => x.id === id);
  if (!t) throw new OpError('not_found');
  if (statuses && !statuses.includes(t.status)) throw new OpError('bad_status');
  return t;
}

function counterArg(state, counter) {
  if (typeof counter !== 'string' || !counter) return '';
  return counterById(state, counter) ? counter : '';
}

/**
 * Applies an operation and returns { state, result }. Never mutates the input.
 * Throws OpError for invalid requests.
 */
export function applyOp(input, op, now = Date.now()) {
  if (!op || typeof op !== 'object' || typeof op.type !== 'string') throw new OpError('bad_op');
  const state = clone(input);
  rollover(state, now);
  const s = state.settings;
  let result = {};

  switch (op.type) {
    case 'issue': {
      const src = ['kiosk', 'staff', 'remote'].includes(op.src) ? op.src : 'staff';
      if (!s.open && src !== 'staff') throw new OpError('closed');
      const cat = catById(state, op.cat);
      if (!cat) throw new OpError('bad_category');
      if (cat.paused && src !== 'staff') throw new OpError('closed');
      if (state.tickets.filter((t) => t.status === 'waiting').length >= 999) throw new OpError('full');
      const key = s.numbering === 'category' ? cat.id : '_';
      const last = state.seq[key] || 0;
      let n = Math.max(last + 1, s.startNumber);
      if (n > 9999) n = s.startNumber; // wrap after 9999
      state.seq[key] = n;
      const ticket = {
        id: randomId(16),
        no: formatNo(cat.prefix, n),
        n,
        cat: cat.id,
        party: s.askParty ? int(op.party, 1, s.maxParty, 1) : 1,
        name: str(op.name, 40),
        note: str(op.note, 200),
        src,
        status: 'waiting',
        createdAt: now,
        calledAt: 0,
        callAt: 0,
        doneAt: 0,
        counter: '',
        calls: 0,
        by: '',
      };
      state.tickets.push(ticket);
      prune(state);
      result = { ticket: { ...ticket } };
      break;
    }
    case 'call': {
      let t;
      if (op.id) t = need(state, op.id, ['waiting']);
      else {
        if (op.cat && !catById(state, op.cat)) throw new OpError('bad_category');
        t = waitingList(state, op.cat || null)[0];
        if (!t) throw new OpError('empty');
      }
      t.status = 'called';
      t.calledAt = now;
      t.callAt = now;
      t.calls = 1;
      t.counter = counterArg(state, op.counter);
      t.by = op.cat && catById(state, op.cat) ? op.cat : t.cat;
      result = { ticket: { ...t } };
      break;
    }
    case 'recall': {
      const t = need(state, op.id, ['called']);
      t.callAt = now;
      t.calls = Math.min(999, t.calls + 1);
      if (op.counter !== undefined) t.counter = counterArg(state, op.counter);
      result = { ticket: { ...t } };
      break;
    }
    case 'done':
    case 'noshow': {
      const t = need(state, op.id, op.type === 'done' ? ['called', 'waiting'] : ['called']);
      if (!t.calledAt) t.calledAt = now;
      t.status = op.type;
      t.doneAt = now;
      result = { ticket: { ...t } };
      break;
    }
    case 'cancel': {
      const t = need(state, op.id, ['waiting', 'called']);
      t.status = 'cancelled';
      t.doneAt = now;
      result = { ticket: { ...t } };
      break;
    }
    case 'requeue': {
      const t = need(state, op.id, ['called', 'done', 'noshow', 'cancelled']);
      t.status = 'waiting';
      t.calledAt = 0;
      t.callAt = 0;
      t.doneAt = 0;
      t.calls = 0;
      t.counter = '';
      t.by = '';
      result = { ticket: { ...t } };
      break;
    }
    case 'edit': {
      const t = need(state, op.id);
      if ('name' in op) t.name = str(op.name, 40);
      if ('note' in op) t.note = str(op.note, 200);
      if ('party' in op) t.party = int(op.party, 1, 50, t.party);
      result = { ticket: { ...t } };
      break;
    }
    case 'settings': {
      state.settings = sanitizeSettings(op.patch, s);
      const ids = new Set(state.settings.categories.map((c) => c.id));
      const fallback = state.settings.categories[0].id;
      for (const t of state.tickets) if (!ids.has(t.cat)) t.cat = fallback;
      const cids = new Set(state.settings.counters.map((c) => c.id));
      for (const t of state.tickets) if (t.counter && !cids.has(t.counter)) t.counter = '';
      if (state.settings.numbering !== s.numbering) {
        const seq = {};
        for (const t of state.tickets) {
          const key = state.settings.numbering === 'category' ? t.cat : '_';
          seq[key] = Math.max(seq[key] || 0, t.n);
        }
        state.seq = seq;
      }
      state.day = dayKey(now, state.settings.tz);
      break;
    }
    case 'preset': {
      if (!PRESET_IDS.includes(op.preset)) throw new OpError('bad_preset');
      const keep = { storeName: s.storeName, notice: s.notice, tz: s.tz, voice: s.voice, chime: s.chime, remoteJoin: s.remoteJoin, open: s.open };
      state.settings = presetSettings(op.preset, keep);
      state.tickets = [];
      state.seq = {};
      break;
    }
    case 'reset': {
      state.tickets = [];
      state.seq = {};
      break;
    }
    default:
      throw new OpError('bad_op');
  }
  state.rev++;
  return { state, result };
}
