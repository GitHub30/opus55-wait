// Runs Lighthouse (mobile + desktop) against every language page of the local
// build and prints the four category scores. Needs `lighthouse` installed
// (npx) and Chrome; set CHROME_PATH if Chrome is not on the default path.
//   node scripts/serve.mjs & node scripts/lighthouse.mjs [baseUrl]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:4173/opus55-wait/';
const LH = process.env.LIGHTHOUSE_BIN || 'lighthouse';
const pages = ['', 'en/', 'zh/', 'ko/', 'vi/'];
const only = process.env.LH_PAGES ? process.env.LH_PAGES.split(',') : pages;
const presets = (process.env.LH_PRESETS || 'mobile,desktop').split(',');
mkdirSync('.lighthouse', { recursive: true });
let worst = 100;
for (const preset of presets) {
  for (const p of only) {
    const out = `.lighthouse/${preset}-${p.replace('/', '') || 'ja'}.json`;
    const args = [base + p, '--quiet', '--output=json', `--output-path=${out}`, `--chrome-flags=--headless=new --no-sandbox ${process.env.LH_EXTRA_FLAGS || ''}`, '--only-categories=performance,accessibility,best-practices,seo'];
    if (preset === 'desktop') args.push('--preset=desktop');
    execFileSync(LH, args, { stdio: 'inherit' });
    const r = JSON.parse(readFileSync(out, 'utf8'));
    const s = Object.fromEntries(Object.entries(r.categories).map(([k, v]) => [k, Math.round(v.score * 100)]));
    worst = Math.min(worst, ...Object.values(s));
    const fails = Object.values(r.audits).filter((a) => a.score !== null && a.score < 1 && a.scoreDisplayMode !== 'informative' && a.scoreDisplayMode !== 'notApplicable' && a.scoreDisplayMode !== 'manual');
    console.log(`${preset.padEnd(7)} /${p.padEnd(4)} perf ${s.performance}  a11y ${s.accessibility}  bp ${s['best-practices']}  seo ${s.seo}  FCP ${r.audits['first-contentful-paint'].displayValue}  LCP ${r.audits['largest-contentful-paint'].displayValue}  TBT ${r.audits['total-blocking-time'].displayValue}  CLS ${r.audits['cumulative-layout-shift'].displayValue}`);
    for (const a of fails) console.log(`    ✗ ${a.id}: ${a.title}${a.displayValue ? ' — ' + a.displayValue : ''}`);
  }
}
process.exitCode = worst === 100 ? 0 : 1;
