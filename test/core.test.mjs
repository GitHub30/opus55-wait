import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createState, applyOp, waitingList, aheadOf, estimateMin, publicView, mineView, normalizeState,
  sanitizeSettings, rollover, stats, intervalMs, OpError, dayKey,
} from '../src/js/core.js';

const T0 = Date.UTC(2026, 11, 1, 1, 0, 0); // 10:00 JST
const run = (state, ops) => ops.reduce((acc, [op, dt = 0]) => applyOp(acc.state, op, T0 + dt), { state, result: {} });

test('issue numbers sequentially (shared numbering)', () => {
  let s = createState('restaurant', {}, T0);
  const a = applyOp(s, { type: 'issue', cat: 'table', party: 3, src: 'kiosk' }, T0);
  const b = applyOp(a.state, { type: 'issue', cat: 'counter', party: 1, src: 'kiosk' }, T0 + 1);
  assert.equal(a.result.ticket.no, '001');
  assert.equal(b.result.ticket.no, '002');
  assert.equal(b.result.ticket.party, 1);
  assert.equal(b.state.tickets.length, 2);
  assert.equal(s.tickets.length, 0, 'input not mutated');
});

test('per-category numbering uses prefixes', () => {
  const s = createState('office', {}, T0);
  const { state } = run(s, [[{ type: 'issue', cat: 'a', src: 'kiosk' }], [{ type: 'issue', cat: 'b', src: 'kiosk' }, 1], [{ type: 'issue', cat: 'a', src: 'kiosk' }, 2]]);
  assert.deepEqual(state.tickets.map((t) => t.no), ['A001', 'B001', 'A002']);
  assert.equal(state.tickets[0].party, 1, 'party ignored when askParty=false');
});

test('call next respects category and flexible tickets', () => {
  const s = createState('restaurant', {}, T0);
  const { state } = run(s, [
    [{ type: 'issue', cat: 'table', party: 4, src: 'kiosk' }, 0],
    [{ type: 'issue', cat: 'any', party: 2, src: 'kiosk' }, 1000],
    [{ type: 'issue', cat: 'counter', party: 1, src: 'kiosk' }, 2000],
  ]);
  const c1 = applyOp(state, { type: 'call', cat: 'counter' }, T0 + 5000);
  assert.equal(c1.result.ticket.no, '002', 'flexible ticket is taken by counter');
  const c2 = applyOp(c1.state, { type: 'call', cat: 'counter' }, T0 + 6000);
  assert.equal(c2.result.ticket.no, '003');
  assert.throws(() => applyOp(c2.state, { type: 'call', cat: 'counter' }, T0 + 7000), (e) => e instanceof OpError && e.code === 'empty');
  const c3 = applyOp(c2.state, { type: 'call' }, T0 + 8000);
  assert.equal(c3.result.ticket.no, '001');
});

test('ahead and estimate', () => {
  const s = createState('general', {}, T0);
  const { state } = run(s, [0, 1, 2, 3].map((i) => [{ type: 'issue', cat: 'main', src: 'kiosk' }, i * 1000]));
  const last = state.tickets[3];
  assert.equal(aheadOf(state, last), 3);
  assert.equal(estimateMin(state, last), 15); // 3 * 5 min default
  const mine = mineView(state, last.id);
  assert.equal(mine.ahead, 3);
  assert.equal(mine.no, '004');
});

test('learned interval blends with configured minutes', () => {
  let s = createState('general', {}, T0);
  for (let i = 0; i < 8; i++) s = applyOp(s, { type: 'issue', cat: 'main', src: 'kiosk' }, T0 + i).state;
  for (let i = 0; i < 5; i++) s = applyOp(s, { type: 'call', cat: 'main' }, T0 + 60000 * (i + 1)).state; // 1 min apart
  const iv = intervalMs(s, 'main');
  assert.equal(iv, Math.round(60000 * 0.7 + 300000 * 0.3));
});

test('recall / done / noshow / requeue / cancel lifecycle', () => {
  const s = createState('general', {}, T0);
  let { state } = applyOp(s, { type: 'issue', cat: 'main', src: 'kiosk' }, T0);
  const id = state.tickets[0].id;
  state = applyOp(state, { type: 'call', id }, T0 + 1).state;
  state = applyOp(state, { type: 'recall', id }, T0 + 2).state;
  assert.equal(state.tickets[0].calls, 2);
  state = applyOp(state, { type: 'noshow', id }, T0 + 3).state;
  assert.equal(state.tickets[0].status, 'noshow');
  state = applyOp(state, { type: 'requeue', id }, T0 + 4).state;
  assert.equal(state.tickets[0].status, 'waiting');
  state = applyOp(state, { type: 'cancel', id }, T0 + 5).state;
  assert.equal(state.tickets[0].status, 'cancelled');
  assert.throws(() => applyOp(state, { type: 'done', id }, T0 + 6), /bad_status/);
  assert.throws(() => applyOp(state, { type: 'done', id: 'nope' }, T0 + 6), /not_found/);
});

test('closed store rejects kiosk/remote but not staff', () => {
  let s = createState('general', { open: false }, T0);
  assert.throws(() => applyOp(s, { type: 'issue', cat: 'main', src: 'kiosk' }, T0), /closed/);
  assert.equal(applyOp(s, { type: 'issue', cat: 'main', src: 'staff' }, T0).result.ticket.no, '001');
});

test('public view hides names, notes and secret ids', () => {
  const s = createState('restaurant', {}, T0);
  const { state } = applyOp(s, { type: 'issue', cat: 'table', party: 2, name: 'Yamada', note: 'baby chair', src: 'kiosk' }, T0);
  const pub = publicView(state);
  const json = JSON.stringify(pub);
  assert.ok(!json.includes('Yamada'));
  assert.ok(!json.includes('baby chair'));
  assert.ok(!json.includes(state.tickets[0].id));
  assert.equal(pub.tickets[0].no, '001');
  assert.ok(pub.iv.table > 0);
});

test('daily rollover clears tickets when enabled', () => {
  const s = createState('general', {}, T0);
  const { state } = applyOp(s, { type: 'issue', cat: 'main', src: 'kiosk' }, T0);
  const next = applyOp(state, { type: 'issue', cat: 'main', src: 'kiosk' }, T0 + 24 * 3600000);
  assert.equal(next.state.tickets.length, 1);
  assert.equal(next.result.ticket.no, '001');
  const keep = applyOp(state, { type: 'settings', patch: { dailyReset: false } }, T0).state;
  const r = structuredClone(keep);
  assert.equal(rollover(r, T0 + 24 * 3600000), true);
  assert.equal(r.tickets.length, 1);
});

test('settings sanitization rejects hostile input', () => {
  const s = sanitizeSettings({
    storeName: '<script>alert(1)</script>'.repeat(10),
    categories: [{ id: '../../x', name: { ja: 'A‮B', xx: 'bad' }, prefix: 'zz9!', minutes: 9999, flex: 'yes' }],
    counters: 'nope',
    tz: 'Mars/Olympus',
    maxParty: -5,
  });
  assert.equal(s.storeName.length, 40);
  assert.equal(s.categories.length, 1);
  assert.notEqual(s.categories[0].id, '../../x');
  assert.equal(s.categories[0].prefix, 'ZZ');
  assert.equal(s.categories[0].minutes, 120);
  assert.equal(s.categories[0].flex, false);
  assert.ok(!('xx' in s.categories[0].name));
  assert.ok(!s.categories[0].name.ja.includes('‮'));
  assert.deepEqual(s.counters, []);
  assert.equal(s.tz, 'Asia/Tokyo');
  assert.equal(s.maxParty, 1);
});

test('normalizeState repairs garbage', () => {
  const st = normalizeState({ settings: {}, tickets: [{ id: 'x', status: 'weird' }, { id: 'y', status: 'waiting', cat: 'zzz', party: 999 }, null], seq: { '__proto__': 5, ok: 3 } });
  assert.equal(st.tickets.length, 1);
  assert.equal(st.tickets[0].party, 50);
  assert.equal(st.seq.ok, 3);
  assert.equal(normalizeState(null).v, 1);
});

test('unknown ops are rejected', () => {
  const s = createState('general', {}, T0);
  assert.throws(() => applyOp(s, { type: '__proto__' }, T0), /bad_op/);
  assert.throws(() => applyOp(s, null, T0), /bad_op/);
  assert.throws(() => applyOp(s, { type: 'issue', cat: 'nope' }, T0), /bad_category/);
});

test('stats and dayKey', () => {
  const s = createState('general', {}, T0);
  const { state } = applyOp(s, { type: 'issue', cat: 'main', src: 'kiosk' }, T0);
  const st = stats(state);
  assert.equal(st.issued, 1);
  assert.equal(st.byHour[10], 1);
  assert.equal(dayKey(T0, 'Asia/Tokyo'), '2026-12-01');
  assert.equal(waitingList(state).length, 1);
});

// ---- regressions found in the adversarial review ----
import { queueLength, categoryEstimateMin } from '../src/js/core.js';

test('flex ("either") queue length mirrors aheadOf', () => {
  let s = createState('restaurant', {}, T0);
  for (let i = 0; i < 5; i++) s = applyOp(s, { type: 'issue', cat: 'table', src: 'kiosk' }, T0 + i).state;
  for (let i = 0; i < 5; i++) s = applyOp(s, { type: 'issue', cat: 'counter', src: 'kiosk' }, T0 + 10 + i).state;
  assert.equal(queueLength(s, 'any'), 5);
  const flex = applyOp(s, { type: 'issue', cat: 'any', src: 'kiosk' }, T0 + 100);
  assert.equal(aheadOf(flex.state, flex.state.tickets.at(-1)), 5);
  assert.ok(categoryEstimateMin(s, 'any') > 0);
});

test('calls made by another category do not skew estimates', () => {
  let s = createState('restaurant', {}, T0);
  for (let i = 0; i < 12; i++) s = applyOp(s, { type: 'issue', cat: i < 6 ? 'table' : 'any', src: 'kiosk' }, T0 + i).state;
  for (let i = 0; i < 4; i++) s = applyOp(s, { type: 'call', cat: 'table' }, T0 + 600000 * (i + 1)).state; // tables every 10 min
  const before = intervalMs(s, 'table');
  for (let i = 0; i < 6; i++) s = applyOp(s, { type: 'call', cat: 'counter' }, T0 + 2400000 + 60000 * (i + 1)).state;
  assert.equal(intervalMs(s, 'table'), before);
});

test('switching numbering mode never reissues a number', () => {
  let s = createState('office', {}, T0);
  s = applyOp(s, { type: 'settings', patch: { numbering: 'shared' } }, T0).state;
  for (let i = 0; i < 3; i++) s = applyOp(s, { type: 'issue', cat: 'a', src: 'kiosk' }, T0 + i).state;
  s = applyOp(s, { type: 'settings', patch: { numbering: 'category' } }, T0 + 5).state;
  const r = applyOp(s, { type: 'issue', cat: 'a', src: 'kiosk' }, T0 + 6);
  assert.equal(r.result.ticket.no, 'A004');
});

test('finished tickets can be put back in line', () => {
  let s = createState('general', {}, T0);
  s = applyOp(s, { type: 'issue', cat: 'main', src: 'kiosk' }, T0).state;
  const id = s.tickets[0].id;
  s = applyOp(s, { type: 'call', id }, T0 + 1).state;
  s = applyOp(s, { type: 'done', id }, T0 + 2).state;
  assert.equal(applyOp(s, { type: 'requeue', id }, T0 + 3).state.tickets[0].status, 'waiting');
});

test('prototype-named ids are rejected and the PIN never reaches viewers', () => {
  const st = sanitizeSettings({ categories: [{ id: '__proto__', name: 'A' }, { id: 'constructor', name: 'B' }], pin: '1234' });
  assert.ok(st.categories.every((c) => c.id !== '__proto__' && c.id !== 'constructor'));
  assert.equal(st.pin, '1234');
  assert.equal(sanitizeSettings({ pin: '12a4' }).pin, '');
  const s = createState('general', { pin: '9876' }, T0);
  assert.equal(publicView(s).settings.pin, '');
  assert.equal(s.settings.pin, '9876');
});

test('partial settings patches keep other fields', () => {
  let s = createState('general', { storeName: 'A' }, T0);
  s = applyOp(s, { type: 'settings', patch: { open: false } }, T0).state;
  s = applyOp(s, { type: 'settings', patch: { storeName: 'B' } }, T0).state;
  assert.equal(s.settings.open, false);
  assert.equal(s.settings.storeName, 'B');
});
