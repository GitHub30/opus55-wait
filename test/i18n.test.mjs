import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (l) => JSON.parse(readFileSync(new URL(`../src/i18n/${l}.json`, import.meta.url), 'utf8'));
const ja = load('ja');
const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join();

for (const l of ['en', 'zh', 'ko', 'vi']) {
  test(`${l} dictionary matches ja keys and placeholders`, () => {
    const d = load(l);
    assert.deepEqual(Object.keys(d).filter((k) => !(k in ja)), [], 'extra keys');
    assert.deepEqual(Object.keys(ja).filter((k) => !(k in d)), [], 'missing keys');
    const bad = Object.keys(ja).filter((k) => k !== 'ticket.groups' && ph(ja[k]) !== ph(d[k]));
    assert.deepEqual(bad, [], 'placeholder mismatch');
    assert.equal((d['lp.h1'].match(/\|/g) || []).length, 1);
    for (const [k, v] of Object.entries(d)) assert.ok(typeof v === 'string' && v.trim(), `empty ${k}`);
  });
}

test('every t() key used in the app exists', () => {
  const src = ['app.js', 'views/common.js', 'views/staff.js', 'views/kiosk.js', 'views/display.js', 'views/status.js', 'views/ticket.js', 'views/setup.js']
    .map((f) => readFileSync(new URL(`../src/js/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  const keys = [...src.matchAll(/\bt\('([a-zA-Z0-9_.]+)'\s*[,)]/g)].map((m) => m[1]);
  const missing = [...new Set(keys)].filter((k) => !(k in ja));
  assert.deepEqual(missing, []);
});
