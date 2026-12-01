// Generates PNG icons, per-language OGP images and manifest screenshots with
// Playwright. Run after `npm run build` (screenshots use the built app):
//   npm run build && npm run assets && npm run build
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createState, applyOp } from '../src/js/core.js';

const { chromium } = createRequire(import.meta.url)('playwright'); // global install in CI images
const OUT = 'src/static/img';
mkdirSync(OUT, { recursive: true });
const svg = readFileSync('src/static/favicon.svg', 'utf8');
const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

const browser = await chromium.launch();

async function shot(html, w, h, file, scale = 1) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: `${OUT}/${file}`, omitBackground: true });
  await page.close();
}

// icons: "any" (rounded, transparent corners) and maskable / apple (full-bleed)
const rounded = (s) => `<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${s}" height="${s}">${inner}</svg></body></html>`;
const bleed = (s, pad) =>
  `<html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${s}" height="${s}"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs><rect width="64" height="64" fill="url(#g2)"/><g transform="translate(32 32) scale(${pad}) translate(-32 -32)"><circle cx="17" cy="40" r="6" fill="#fff" fill-opacity=".55"/><circle cx="31" cy="35" r="7.5" fill="#fff" fill-opacity=".8"/><circle cx="47" cy="28" r="9.5" fill="#fff"/></g></svg></body></html>`;
await shot(rounded(192), 192, 192, 'icon-192.png');
await shot(rounded(512), 512, 512, 'icon-512.png');
await shot(rounded(96), 96, 96, 'icon-96.png');
await shot(bleed(512, 0.72), 512, 512, 'icon-maskable-512.png');
await shot(bleed(180, 0.9), 180, 180, 'apple-touch-icon.png');

// OGP images
const FONTS = {
  ja: "'DejaVu Sans','IPAGothic','IPAPGothic','WenQuanYi Zen Hei',sans-serif",
  zh: "'DejaVu Sans','WenQuanYi Zen Hei','IPAGothic',sans-serif",
  ko: "'DejaVu Sans','WenQuanYi Zen Hei','IPAGothic',sans-serif",
  en: "'DejaVu Sans','Liberation Sans',Arial,sans-serif",
  vi: "'DejaVu Sans','Liberation Sans',Arial,sans-serif",
};
for (const l of ['ja', 'en', 'zh', 'ko', 'vi']) {
  const d = JSON.parse(readFileSync(`src/i18n/${l}.json`, 'utf8'));
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const [a, b] = d['lp.h1'].split('|');
  const html = `<html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box}body{margin:0;width:1200px;height:630px;font-family:${FONTS[l]};background:radial-gradient(900px 500px at 90% -10%,#2b2f7a,transparent 60%),#0b1020;color:#fff;display:flex;padding:64px;gap:48px;align-items:center}
  .l{flex:1.15}.brand{display:flex;align-items:center;gap:16px;font-size:34px;font-weight:800;margin-bottom:28px}.brand svg{width:64px;height:64px}
  h1{font-size:${l === 'vi' || l === 'en' ? 58 : 62}px;line-height:1.2;margin:0 0 22px;font-weight:900}h1 em{font-style:normal;color:#fdba74}
  p{font-size:25px;line-height:1.5;color:#c7cff7;margin:0}
  .r{flex:.85;display:grid;gap:16px}.board{background:#151d45;border:1px solid #2c3672;border-radius:24px;padding:20px}.lab{color:#b9c3f5;font-size:20px;margin-bottom:12px;font-weight:700}
  .g{display:grid;grid-template-columns:1fr 1fr;gap:12px}.t{background:#1f2a5e;border-radius:16px;padding:12px;text-align:center}.t b{display:block;font:900 54px/1.1 'DejaVu Sans',sans-serif}.t span{font-size:18px;color:#c7cff7}.t.h{background:#fb923c;color:#1a0d02}.t.h span{color:#1a0d02}
  .pill{display:flex;justify-content:space-between;align-items:center;background:#fff;color:#0f172a;border-radius:20px;padding:18px 22px;font-size:22px;font-weight:700}.pill b{font:900 44px/1 'DejaVu Sans',sans-serif;color:#4338ca}
  </style></head><body><div class="l"><div class="brand"><svg viewBox="0 0 64 64">${inner}</svg>Machiban</div><h1>${esc(a)}<em>${esc(b || '')}</em></h1><p>${esc(d['lp.eyebrow'])} · ${esc(d['lp.point2'])} · ${esc(d['lp.point3'])}</p></div>
  <div class="r"><div class="board"><div class="lab">${esc(d['display.calling'])}</div><div class="g"><div class="t h"><b>039</b><span>${esc(d['lp.mockCounter'])}</span></div><div class="t"><b>038</b><span>${esc(d['lp.mockCounter2'])}</span></div></div></div>
  <div class="pill"><span>${esc(d['ticket.yourNo'])}</span><b>042</b></div></div></body></html>`;
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: `${OUT}/og-${l}.png` });
  await page.close();
}

// manifest screenshots from the real app (needs dist/)
const server = spawn(process.execPath, ['scripts/serve.mjs', '4199'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
try {
  const T0 = Date.now() - 50 * 60000;
  let st = createState('office', { storeName: 'みどり市役所 市民課', tz: 'Asia/Tokyo' }, T0);
  const cats = ['a', 'a', 'b', 'a', 'c', 'd', 'a', 'b', 'a', 'c', 'a', 'd', 'a', 'b'];
  cats.forEach((c, i) => (st = applyOp(st, { type: 'issue', cat: c, src: 'kiosk' }, T0 + i * 180000).state));
  const callAt = (cat, counter, dt) => (st = applyOp(st, { type: 'call', cat, counter }, Date.now() - dt).state);
  callAt('a', 'w1', 600000);
  callAt('b', 'w3', 400000);
  callAt('a', 'w2', 120000);
  callAt('c', 'w4', 4000);
  const mine = st.tickets.find((t) => t.status === 'waiting' && t.cat === 'a');
  const state = JSON.stringify(st);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' });
  await ctx.addInitScript((s) => {
    localStorage.setItem('mb:state', s);
    localStorage.setItem('mb:theme', 'light');
  }, state);
  const p = await ctx.newPage();
  await p.goto('http://localhost:4199/opus55-wait/#/display');
  await p.waitForSelector('.disp-tile');
  await p.click('.disp-sound').catch(() => {});
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/screenshot-wide.png` });
  await ctx.close();

  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP' });
  await ctx2.addInitScript((s) => {
    localStorage.setItem('mb:state', s);
    localStorage.setItem('mb:theme', 'light');
  }, state);
  const p2 = await ctx2.newPage();
  await p2.goto(`http://localhost:4199/opus55-wait/#/ticket/${mine.id}`);
  await p2.waitForSelector('.ticket-no');
  await p2.waitForTimeout(400);
  await p2.screenshot({ path: `${OUT}/screenshot-narrow.png` });
  await ctx2.close();
} finally {
  server.kill();
}
await browser.close();
console.log('assets written to', OUT);
