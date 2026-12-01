// Builds the static site into dist/ (GitHub Pages ready):
//  - bundles + minifies JS (code-split per screen) and CSS
//  - pre-renders one index.html per language with hreflang, OGP, JSON-LD
//  - writes per-language web app manifests, service worker, sitemap,
//    robots.txt, llms.txt / llms-full.txt and a 404 page.
import { build, transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { renderPage, LANG_META, SITE, REPO, langUrl } from '../src/page.js';

const OUT = 'dist';
const API = process.env.MACHIBAN_API || 'https://machiban-api.6u.workers.dev';
const TARGET = ['chrome111', 'edge111', 'firefox120', 'safari16.4'];
const LANGS = Object.keys(LANG_META);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'assets'), { recursive: true });

// ---------- JS ----------
const js = await build({
  entryPoints: { app: 'src/js/app.js' },
  bundle: true,
  splitting: true,
  format: 'esm',
  minify: true,
  target: TARGET,
  outdir: join(OUT, 'assets'),
  entryNames: '[name]-[hash]',
  chunkNames: 'c-[hash]',
  metafile: true,
  legalComments: 'none',
  define: { __API__: JSON.stringify(API) },
  logLevel: 'warning',
});
const appJs = relative(OUT, Object.keys(js.metafile.outputs).find((f) => js.metafile.outputs[f].entryPoint === 'src/js/app.js'));

// ---------- CSS ----------
// light-dark() needs Safari 17.5 / Chrome 123. Older kiosk tablets get the same
// palette through classic prefers-color-scheme + [data-theme] overrides.
function lowerLightDark(src) {
  const dark = [];
  const out = src.replace(/(--[\w-]+):\s*light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\);/g, (m, name, a, b) => {
    dark.push(`${name}: ${b};`);
    return `${name}: ${a};`;
  });
  const block = dark.join(' ');
  return `${out}\n@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) { ${block} } }\n:root[data-theme='dark'] { ${block} }\n`;
}
const css = (await transform(lowerLightDark(readFileSync('src/css/app.css', 'utf8')), { loader: 'css', minify: true, target: TARGET })).code.trim();

// ---------- theme bootstrap (runs before first paint, hashed for CSP) ----------
const themeCode = "try{var t=localStorage.getItem('mb:theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}";
const themeScript = { code: themeCode, hash: 'sha256-' + createHash('sha256').update(themeCode).digest('base64') };

// ---------- dictionaries ----------
const dicts = {};
const base = JSON.parse(readFileSync('src/i18n/ja.json', 'utf8'));
for (const l of LANGS) {
  const p = `src/i18n/${l}.json`;
  if (!existsSync(p)) {
    console.warn(`! missing ${p}, falling back to English`);
    dicts[l] = JSON.parse(readFileSync('src/i18n/en.json', 'utf8'));
    continue;
  }
  dicts[l] = JSON.parse(readFileSync(p, 'utf8'));
  const missing = Object.keys(base).filter((k) => !(k in dicts[l]));
  if (missing.length) {
    console.warn(`! ${l}: missing ${missing.join(', ')} (using English)`);
    const en = JSON.parse(readFileSync('src/i18n/en.json', 'utf8'));
    for (const k of missing) dicts[l][k] = en[k];
  }
}
// Copies without the "|" phrase-break markers, for llms.txt and other plain text.
const plainDicts = Object.fromEntries(Object.entries(dicts).map(([l, d]) => [l, Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k === 'lp.h1' ? v.replace('|', '') : v.replace(/\|/g, '')]))]));
const isPageOnly = (k) => k.startsWith('lp.') || k.startsWith('meta.') || k.startsWith('a11y.') || k.startsWith('nav.');

// ---------- static files ----------
cpSync('src/static', OUT, { recursive: true });
writeFileSync(join(OUT, '.nojekyll'), '');

// version = hash of everything that ships
const version = createHash('sha256')
  .update(readFileSync(join(OUT, appJs)))
  .update(css)
  .update(JSON.stringify(dicts))
  .update(readFileSync('src/page.js'))
  .digest('hex')
  .slice(0, 10);

// ---------- pages + manifests ----------
for (const l of LANGS) {
  const meta = LANG_META[l];
  const root = l === 'ja' ? './' : '../';
  const d = dicts[l];
  const appDict = Object.fromEntries(Object.entries(d).filter(([k]) => !isPageOnly(k)));
  const html = renderPage({ lang: l, d, css, appJs, appDict, root, version, themeScript });
  const dir = join(OUT, meta.path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
}

// One manifest for all languages: a single installable app whose start page
// redirects to the language the user last used (see app.js).
{
  const d = dicts.ja;
  const root = './';

  const shortcuts = [
    ['staff', 'title.staff'],
    ['kiosk', 'title.kiosk'],
    ['display', 'title.display'],
    ['status', 'title.status'],
  ].map(([v, k]) => ({ name: d[k], short_name: d[k], url: `./?source=pwa#/${v}`, icons: [{ src: `${root}img/icon-96.png`, sizes: '96x96', type: 'image/png' }] }));
  const manifest = {
    id: '/opus55-wait/',
    name: 'Machiban（マチバン）順番待ち',
    short_name: 'Machiban',
    description: d['meta.description'],
    lang: 'ja',
    dir: 'ltr',
    start_url: './?source=pwa',
    scope: root,
    display: 'fullscreen',
    display_override: ['fullscreen', 'standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#f5f6fb',
    theme_color: '#f5f6fb',
    categories: ['business', 'productivity', 'utilities'],
    icons: [
      { src: `${root}img/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${root}img/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${root}img/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: `${root}favicon.svg`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    screenshots: [
      { src: `${root}img/screenshot-wide.png`, sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: d['title.display'] },
      { src: `${root}img/screenshot-narrow.png`, sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: d['title.ticket'] },
    ],
    shortcuts,
    launch_handler: { client_mode: 'focus-existing' },
    prefer_related_applications: false,
  };
  writeFileSync(join(OUT, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));
}

// ---------- 404 ----------
writeFileSync(
  join(OUT, '404.html'),
  `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>404 | Machiban</title><style>${css}</style></head><body><main class="page narrow center" style="padding-top:15vh"><h1 class="page-title">404</h1><p class="lead"><span lang="ja">ページが見つかりません</span> / <span lang="en">Page not found</span></p><p><a class="btn btn-primary" href="/opus55-wait/">Machiban</a></p></main></body></html>`,
);

// ---------- SEO / AI files ----------
const today = new Date().toISOString().slice(0, 10);
const alt = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${LANG_META[l].html}" href="${langUrl(l)}"/>`).join('\n') + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${langUrl('en')}"/>`;
writeFileSync(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${LANGS.map((l) => `  <url>\n    <loc>${langUrl(l)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${l === 'ja' ? '1.0' : '0.9'}</priority>\n${alt}\n  </url>`).join('\n')}
</urlset>
`,
);

writeFileSync(
  join(OUT, 'robots.txt'),
  `# Machiban — all crawlers (search engines and AI assistants) are welcome.
User-agent: *
Allow: /

User-agent: GPTBot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Claude-SearchBot
Allow: /

User-agent: Claude-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: CCBot
Allow: /

Sitemap: ${SITE}sitemap.xml
`,
);

function llmsSection(l) {
  const d = plainDicts[l];
  const lines = [];
  lines.push(`## ${LANG_META[l].name} — ${d['meta.title']}`, '', `URL: ${langUrl(l)}`, '', d['meta.description'], '');
  lines.push(`### ${d['lp.features.title']}`, '');
  for (const f of ['kiosk', 'call', 'phone', 'sync', 'lang', 'pwa', 'privacy', 'stats', 'free']) lines.push(`- **${d[`lp.f.${f}.t`]}**: ${d[`lp.f.${f}.d`]}`);
  lines.push('', `### ${d['lp.how.title']}`, '');
  [1, 2, 3].forEach((n) => lines.push(`${n}. **${d[`lp.step${n}.t`]}** — ${d[`lp.step${n}.d`]}`));
  lines.push('', `### ${d['lp.uses.title']}`, '');
  for (const u of ['restaurant', 'office', 'clinic', 'event']) lines.push(`- **${d[`lp.use.${u}.t`]}**: ${d[`lp.use.${u}.d`]}`);
  lines.push('', `### ${d['lp.faq.title']}`, '');
  for (let n = 1; n <= 7; n++) lines.push(`**Q: ${d[`lp.faq${n}.q`]}**`, `A: ${d[`lp.faq${n}.a`]}`, '');
  return lines.join('\n');
}

const en = plainDicts.en;
writeFileSync(
  join(OUT, 'llms.txt'),
  `# Machiban

> ${en['meta.description']}

Machiban (マチバン, from Japanese "machi-ban" = "waiting number") is a free, open-source, browser-based queue management system. It replaces ticket dispensers, call-number displays and waitlist apps used by restaurants, city halls and clinics. It needs no account and no installation; it is a Progressive Web App that runs full screen and offline.

## Key facts
- Price: free (no setup or monthly fee). License: MIT. Source: ${REPO}
- Screens: Kiosk (customers take a numbered ticket), Staff console (call next, recall, seated/done, no-show, cancel, stats, CSV export), Call display (big numbers with chime and text-to-speech), Queue status page (customers see groups ahead and estimated wait).
- Presets: Restaurant (table/counter/either seating, party size), Government office (A/B/C numbers per service, counters), Clinic (first/return visit, exam rooms), Simple.
- Sync: single device works offline (localStorage, syncs across tabs/windows); optional real-time cloud sync (WebSocket, Cloudflare Durable Objects) for multiple devices and customer phones via QR code.
- Languages: Japanese, English, Simplified Chinese, Korean, Vietnamese.
- Privacy: names are optional and visible to staff only; cloud rooms are deleted after 30 days without use.

## Pages
${LANGS.map((l) => `- [${LANG_META[l].name}](${langUrl(l)}): ${dicts[l]['meta.ogTitle']}`).join('\n')}

## How to use (English)
${[1, 2, 3].map((n) => `${n}. ${en[`lp.step${n}.t`]} — ${en[`lp.step${n}.d`]}`).join('\n')}

## FAQ (English)
${[1, 2, 3, 4, 5, 6, 7].map((n) => `- Q: ${en[`lp.faq${n}.q`]}\n  A: ${en[`lp.faq${n}.a`]}`).join('\n')}

## Optional
- [Full multilingual description](${SITE}llms-full.txt)
- [Sitemap](${SITE}sitemap.xml)
`,
);
writeFileSync(join(OUT, 'llms-full.txt'), `# Machiban — full description (all languages)\n\n> ${en['meta.description']}\n\n` + LANGS.map(llmsSection).join('\n\n---\n\n') + '\n');

// ---------- service worker ----------
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const precache = walk(OUT)
  .map((p) => relative(OUT, p).split('\\').join('/'))
  .filter((p) => !/^(404\.html|\.nojekyll|robots\.txt|sitemap\.xml|llms(-full)?\.txt)$/.test(p) && !/img\/(og-|screenshot-|blog\/)/.test(p))
  .map((p) => (p.endsWith('index.html') ? p.slice(0, -'index.html'.length) || './' : p));
const sw = readFileSync('src/sw.js', 'utf8').replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(precache));
writeFileSync(join(OUT, 'sw.js'), (await transform(sw, { minify: true, target: TARGET })).code);

const size = (p) => (statSync(join(OUT, p)).size / 1024).toFixed(1) + ' KB';
console.log(`built ${version}: ${appJs} (${size(appJs)}), index.html (${size('index.html')}), ${precache.length} precached files`);
void dirname;
