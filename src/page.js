// Server-side (build-time) renderer for each language's index.html.
// Landing copy is pre-rendered for crawlers / answer engines; the app UI is
// rendered client-side from the inlined app dictionary.

export const SITE = 'https://github30.github.io/opus55-wait/';
export const REPO = 'https://github.com/GitHub30/opus55-wait';
export const LANG_META = {
  ja: { name: '日本語', html: 'ja', og: 'ja_JP', path: '' },
  en: { name: 'English', html: 'en', og: 'en_US', path: 'en/' },
  zh: { name: '简体中文', html: 'zh-Hans', og: 'zh_CN', path: 'zh/' },
  ko: { name: '한국어', html: 'ko', og: 'ko_KR', path: 'ko/' },
  vi: { name: 'Tiếng Việt', html: 'vi', og: 'vi_VN', path: 'vi/' },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const ICONS = {
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 4a4 4 0 0 1 0 8M22 21v-1a6 6 0 0 0-4-5.6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0 1 7-7h2a7 7 0 0 1 7 7v1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 16v-4M13 16V8M18 16v-7"/>',
  settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  tablet: '<rect x="4" y="2" width="16" height="20" rx="2.5"/><path d="M11 18h2"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  megaphone: '<path d="M3 10v4h3l9 5V5L6 10H3Z"/><path d="M6 14l1.5 5h3L9 15.5M19 9v6"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'user-x': '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 4 1.5"/><path d="m17 15 5 5M22 15l-5 5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8Z"/>',
  'cloud-off': '<path d="M7 18a5 5 0 0 1-1.6-9.7M10 6.3A6 6 0 0 1 19 10a4 4 0 0 1 1.7 7.3M3 3l18 18"/>',
  device: '<rect x="4" y="4" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM21 14v.01M14 21h.01M17 21h4v-3"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  alert: '<path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  utensils: '<path d="M5 2v8a2 2 0 0 0 2 2 2 2 0 0 0 2-2V2M7 12v10M17 22V2c-2.5 1-4 4-4 8h4"/>',
  building: '<path d="M4 22V5l8-3 8 3v17"/><path d="M2 22h20M9 9h1M14 9h1M9 13h1M14 13h1M10 22v-4h4v4"/>',
  cross: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"/>',
  ticket: '<path d="M2 9a3 3 0 0 0 0 6v3a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-3a3 3 0 0 1 0-6V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2M13 11v2M13 17v2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  shrink: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  camera: '<path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.5"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  offline: '<path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.7M16.8 11.1a10 10 0 0 1 2.2 1.8M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M2 2l20 20"/>',
  languages: '<path d="M4 5h7M7.5 3v2M5 9c2 4 5 6 7 6M10 5c-1 5-4 8-6 9"/><path d="m13 21 4-9 4 9M14.5 18h5"/>',
  sparkles: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8Z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8Z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
};

export const LOGO_SVG = (id = 'lg') =>
  `<svg class="brand-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#f97316"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#${id})"/><circle cx="17" cy="40" r="6" fill="#fff" fill-opacity=".55"/><circle cx="31" cy="35" r="7.5" fill="#fff" fill-opacity=".8"/><circle cx="47" cy="28" r="9.5" fill="#fff"/></svg>`;

function sprite() {
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>${Object.entries(ICONS)
    .map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`)
    .join('')}</defs></svg>`;
}
const ic = (name, cls = 'i') => `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

export function langUrl(l) {
  return SITE + LANG_META[l].path;
}

export function renderPage({ lang, d, css, appJs, appDict, root, version, themeScript }) {
  const T = (k) => {
    if (d[k] == null) throw new Error(`missing key ${k} for ${lang}`);
    return esc(d[k].replace(/\|/g, ''));
  };
  // Headings: keep phrases together (split at "|" markers and CJK punctuation),
  // a cheap stand-in for word-break: auto-phrase.
  const TP = (k) => {
    const parts = d[k].split('|').flatMap((p) => p.split(/(?<=[、，。！？])/)).filter(Boolean);
    return parts.length > 1 ? parts.map((p) => `<span class="ph">${esc(p)}</span>`).join('') : esc(d[k]);
  };
  const raw = (k) => (k === 'lp.h1' ? d[k] : d[k].replace(/\|/g, ''));
  const meta = LANG_META[lang];
  const url = langUrl(lang);
  const alternates = Object.keys(LANG_META)
    .map((l) => `<link rel="alternate" hreflang="${LANG_META[l].html}" href="${langUrl(l)}">`)
    .concat(`<link rel="alternate" hreflang="x-default" href="${langUrl('en')}">`)
    .join('\n');
  const ogAlt = Object.keys(LANG_META)
    .filter((l) => l !== lang)
    .map((l) => `<meta property="og:locale:alternate" content="${LANG_META[l].og}">`)
    .join('\n');
  const faqs = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ q: raw(`lp.faq${n}.q`), a: raw(`lp.faq${n}.a`) }));
  const steps = [1, 2, 3].map((n) => ({ t: raw(`lp.step${n}.t`), d: raw(`lp.step${n}.d`) }));
  const features = ['kiosk', 'call', 'phone', 'sync', 'lang', 'pwa', 'privacy', 'stats', 'free'];
  const jsonld = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': url + '#website',
        url,
        name: 'Machiban',
        alternateName: raw('app.name'),
        inLanguage: meta.html,
        description: raw('meta.description'),
      },
      {
        '@type': 'WebApplication',
        '@id': url + '#app',
        isPartOf: { '@id': url + '#website' },
        name: 'Machiban',
        alternateName: raw('lp.altName'),
        url,
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Queue management system',
        operatingSystem: 'Any (web browser): Android, iOS, iPadOS, Windows, macOS, ChromeOS, Linux',
        browserRequirements: 'Requires JavaScript. Works offline after first visit (PWA).',
        description: raw('meta.description'),
        inLanguage: Object.values(LANG_META).map((m) => m.html),
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
        featureList: features.map((f) => raw(`lp.f.${f}.t`)),
        screenshot: SITE + 'img/screenshot-wide.png',
        image: SITE + `img/og-${lang}.png`,
        license: 'https://opensource.org/licenses/MIT',
        softwareVersion: version,
      },
      {
        '@type': 'HowTo',
        name: raw('lp.how.title'),
        description: raw('lp.how.lead'),
        totalTime: 'PT3M',
        tool: [{ '@type': 'HowToTool', name: raw('lp.how.tool') }],
        step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.t, text: s.d, url: url + '#how' })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      },
    ],
  };
  const langOptions = Object.entries(LANG_META)
    .map(([l, m]) => `<option value="${l}"${l === lang ? ' selected' : ''} lang="${m.html}">${m.name}</option>`)
    .join('');
  const footLangs = Object.entries(LANG_META)
    .map(([l, m]) => `<li><a href="${root}${m.path}" hreflang="${m.html}" lang="${m.html}"${l === lang ? ' aria-current="page"' : ''}>${m.name}</a></li>`)
    .join('');

  const modes = [
    ['kiosk', 'tablet'],
    ['staff', 'users'],
    ['display', 'monitor'],
    ['status', 'phone'],
  ];
  const featureIcons = { kiosk: 'ticket', call: 'volume', phone: 'phone', sync: 'cloud', lang: 'languages', pwa: 'offline', privacy: 'shield', stats: 'chart', free: 'sparkles' };
  const uses = [
    ['restaurant', 'utensils'],
    ['office', 'building'],
    ['clinic', 'cross'],
    ['event', 'calendar'],
  ];

  return `<!doctype html>
<html lang="${meta.html}" data-lang="${lang}" data-root="${root}" data-title="${T('meta.title')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${T('meta.title')}</title>
<meta name="description" content="${T('meta.description')}">
<meta name="keywords" content="${T('meta.keywords')}">
<meta name="author" content="Machiban">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<meta name="theme-color" content="#f6f7fb" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b1020" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<meta name="application-name" content="Machiban">
<meta name="apple-mobile-web-app-title" content="Machiban">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="format-detection" content="telephone=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' '${themeScript.hash}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://machiban-api.6u.workers.dev wss://machiban-api.6u.workers.dev; manifest-src 'self'; worker-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="canonical" href="${url}">
${alternates}
<link rel="manifest" href="${root}manifest.webmanifest">
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="icon" href="${root}img/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="${root}img/apple-touch-icon.png">
<link rel="alternate" type="text/plain" href="${root}llms.txt" title="llms.txt">
<link rel="sitemap" type="application/xml" href="${root}sitemap.xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Machiban">
<meta property="og:title" content="${T('meta.ogTitle')}">
<meta property="og:description" content="${T('meta.description')}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}img/og-${lang}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${T('meta.ogAlt')}">
<meta property="og:locale" content="${meta.og}">
${ogAlt}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${T('meta.ogTitle')}">
<meta name="twitter:description" content="${T('meta.description')}">
<meta name="twitter:image" content="${SITE}img/og-${lang}.png">
<meta name="twitter:image:alt" content="${T('meta.ogAlt')}">
<script>${themeScript.code}</script>
<style>${css}</style>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>
<script type="module" src="${root}${appJs}"></script>
</head>
<body data-view="home">
<a class="skip" href="#main">${T('a11y.skip')}</a>
<header class="topbar">
  <a class="brand" href="${root}${meta.path}#/" aria-label="${T('a11y.home')}">${LOGO_SVG('lg-top')}<span class="brand-name">Machiban</span></a>
  <nav class="topnav" aria-label="${T('a11y.modes')}">
    <a href="#/staff">${ic('users')}<span class="label">${T('title.staff')}</span><span class="label-short" aria-hidden="true">${T('nav.staff')}</span></a>
    <a href="#/kiosk">${ic('tablet')}<span class="label">${T('title.kiosk')}</span><span class="label-short" aria-hidden="true">${T('nav.kiosk')}</span></a>
    <a href="#/display">${ic('monitor')}<span class="label">${T('title.display')}</span><span class="label-short" aria-hidden="true">${T('nav.display')}</span></a>
    <a href="#/status">${ic('phone')}<span class="label">${T('title.status')}</span><span class="label-short" aria-hidden="true">${T('nav.status')}</span></a>
  </nav>
  <div class="tools">
    <label class="lang">${ic('globe')}<span class="sr-only">${T('lang.label')}</span><select id="lang-select" aria-label="${T('lang.label')}">${langOptions}</select></label>
    <button id="theme-btn" class="icon-btn" type="button" aria-label="${T('theme.system')}">${ic('contrast')}</button>
    <button id="fs-btn" class="icon-btn" type="button" aria-label="${T('fs.enter')}" aria-pressed="false">${ic('expand')}</button>
  </div>
</header>
<main id="main">
<div id="app" hidden></div>
<div id="landing">
  <section class="hero" aria-labelledby="hero-title">
    <div class="hero-text">
      <p class="eyebrow">${T('lp.eyebrow')}</p>
      <h1 id="hero-title">${raw('lp.h1')
        .split('|')
        .map((p, i) => (i === 1 ? `<em>${esc(p)}</em>` : `<span>${esc(p)}</span>`))
        .join('')}</h1>
      <p class="lead">${T('lp.lead')}</p>
      <div class="hero-cta">
        <a class="btn btn-primary btn-lg" href="#/staff">${ic('sparkles')}${T('lp.ctaStart')}</a>
        <a class="btn btn-ghost btn-lg" href="#how">${T('lp.ctaHow')}${ic('arrow')}</a>
      </div>
      <ul class="hero-points">
        <li>${ic('check')}${T('lp.point1')}</li>
        <li>${ic('check')}${T('lp.point2')}</li>
        <li>${ic('check')}${T('lp.point3')}</li>
        <li>${ic('check')}${T('lp.point4')}</li>
      </ul>
    </div>
    <div class="hero-visual" aria-hidden="true">
      <div class="mock-board">
        <p class="mb-head"><span>${T('display.calling')}</span><span>12:30</span></p>
        <div class="mb-grid">
          <div class="mb-tile hot"><b>039</b><span>${T('lp.mockCounter')}</span></div>
          <div class="mb-tile"><b>038</b><span>${T('lp.mockCounter2')}</span></div>
          <div class="mb-tile"><b>036</b><span>${T('lp.mockCounter3')}</span></div>
        </div>
      </div>
      <div class="mock-phone">
        <p class="mp-label">${T('ticket.yourNo')}</p>
        <p class="mp-no">042</p>
        <p class="mp-stats"><span><b>3</b>${T('ticket.ahead')}</span><span><b>12′</b>${T('ticket.est')}</span></p>
        <p class="mp-bar"><span></span></p>
      </div>
    </div>
  </section>
  <section id="my-tickets" hidden aria-live="polite"></section>
  <section class="section" id="modes" aria-labelledby="modes-title">
    <h2 class="section-title" id="modes-title">${TP('lp.modes.title')}</h2>
    <p class="section-lead">${T('lp.modes.lead')}</p>
    <div class="modes">
${modes
  .map(
    ([m, i]) => `      <a class="mode" href="#/${m}">
        <span class="mode-icon">${ic(i, 'i i-lg')}</span>
        <h3>${T('title.' + m)}</h3>
        <p>${T('lp.mode.' + m)}</p>
        <span class="mode-go">${T('lp.open')}${ic('arrow')}</span>
      </a>`,
  )
  .join('\n')}
    </div>
  </section>
  <section class="section" id="features" aria-labelledby="features-title">
    <h2 class="section-title" id="features-title">${TP('lp.features.title')}</h2>
    <p class="section-lead">${T('lp.features.lead')}</p>
    <div class="features">
${features.map((f) => `      <article class="feature"><h3>${ic(featureIcons[f])}${T(`lp.f.${f}.t`)}</h3><p>${T(`lp.f.${f}.d`)}</p></article>`).join('\n')}
    </div>
  </section>
  <section class="section" id="how" aria-labelledby="how-title">
    <h2 class="section-title" id="how-title">${TP('lp.how.title')}</h2>
    <p class="section-lead">${T('lp.how.lead')}</p>
    <ol class="steps">
${steps.map((s) => `      <li><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p></li>`).join('\n')}
    </ol>
  </section>
  <section class="section" id="uses" aria-labelledby="uses-title">
    <h2 class="section-title" id="uses-title">${TP('lp.uses.title')}</h2>
    <div class="uses">
${uses.map(([u, i]) => `      <article class="use"><h3>${ic(i)}${T(`lp.use.${u}.t`)}</h3><p>${T(`lp.use.${u}.d`)}</p></article>`).join('\n')}
    </div>
  </section>
  <section class="section" id="faq" aria-labelledby="faq-title">
    <h2 class="section-title" id="faq-title">${TP('lp.faq.title')}</h2>
    <div class="faq">
${faqs.map((f, i) => `      <details${i === 0 ? ' open' : ''}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n')}
    </div>
  </section>
  <section class="section">
    <div class="cta-band">
      <h2>${TP('lp.cta.title')}</h2>
      <p>${T('lp.cta.body')}</p>
      <a class="btn btn-lg" href="#/staff">${ic('sparkles')}${T('lp.ctaStart')}</a>
    </div>
  </section>
</div>
</main>
<footer class="site-foot">
  <div class="foot-inner">
    <p><strong>Machiban</strong> — ${T('lp.footer.about')}</p>
    <nav aria-label="${T('lang.label')}"><ul class="foot-langs">${footLangs}</ul></nav>
    <p>${T('lp.footer.privacy')}</p>
    <p><a href="${REPO}" rel="noopener">${T('lp.footer.source')}</a> · <a href="${root}llms.txt">llms.txt</a> · © 2026 Machiban</p>
  </div>
</footer>
<div id="toasts" role="status" aria-live="polite"></div>
${sprite()}
<script type="application/json" id="i18n">${JSON.stringify(appDict).replace(/</g, '\\u003c')}</script>
</body>
</html>
`;
}
