// Entry point: theme, language menu, fullscreen, install, service worker and
// the hash router that lazy-loads each screen.
import { t, lang, langHref, root } from './i18n.js';
import { $, $$, h, toast, confirmDialog } from './dom.js';
let S = null; // store module, loaded on demand
const loadStore = async () => (S ??= await import('./store.js'));

const VIEWS = {
  setup: () => import('./views/setup.js'),
  staff: () => import('./views/staff.js'),
  kiosk: () => import('./views/kiosk.js'),
  display: () => import('./views/display.js'),
  status: () => import('./views/status.js'),
  ticket: () => import('./views/ticket.js'),
};

// ---------- theme ----------
const THEMES = ['system', 'light', 'dark'];
function applyTheme(mode) {
  const r = document.documentElement;
  if (mode === 'system') delete r.dataset.theme;
  else r.dataset.theme = mode;
  const btn = $('#theme-btn');
  if (btn) {
    btn.setAttribute('aria-label', t('theme.' + mode));
    btn.title = t('theme.' + mode);
    btn.querySelector('use')?.setAttribute('href', '#i-' + (mode === 'dark' ? 'moon' : mode === 'light' ? 'sun' : 'contrast'));
  }
  const dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = dark ? '#0b1020' : '#f6f7fb';
}
function currentTheme() {
  try {
    return THEMES.includes(localStorage.getItem('mb:theme')) ? localStorage.getItem('mb:theme') : 'system';
  } catch {
    return 'system';
  }
}
$('#theme-btn')?.addEventListener('click', () => {
  const next = THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length];
  try {
    localStorage.setItem('mb:theme', next);
  } catch {
    /* private mode */
  }
  applyTheme(next);
  toast(t('theme.' + next));
});
applyTheme(currentTheme());

// ---------- language ----------
// Picking from the opened list switches immediately; keyboard users browse with
// the arrow keys and confirm with Enter (no navigation on mere arrow keys, WCAG 3.2.2).
const sel = $('#lang-select');
let browsingByKeys = false;
const switchLang = () => {
  if (!sel || sel.value === lang) return;
  try {
    localStorage.setItem('mb:lang', sel.value);
  } catch {
    /* ignore */
  }
  location.assign(langHref(sel.value) + location.search + location.hash);
};
sel?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    switchLang();
  } else if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.length === 1) browsingByKeys = true;
});
sel?.addEventListener('change', () => {
  if (!browsingByKeys) switchLang();
});
sel?.addEventListener('blur', () => {
  browsingByKeys = false;
  sel.value = lang;
});
// The last language page visited is where the installed app opens next time.
try {
  if (!new URLSearchParams(location.search).has('source')) localStorage.setItem('mb:lang', lang);
} catch {
  /* ignore */
}

// ---------- fullscreen ----------
const fsBtn = $('#fs-btn');
if (fsBtn && !document.fullscreenEnabled) fsBtn.hidden = true;
if (fsBtn && document.fullscreenEnabled) {
  const sync = () => {
    const on = !!document.fullscreenElement;
    fsBtn.setAttribute('aria-pressed', String(on));
    fsBtn.title = t(on ? 'fs.exit' : 'fs.enter');
    fsBtn.querySelector('use')?.setAttribute('href', on ? '#i-shrink' : '#i-expand');
  };
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => toast(t('fs.denied'), 'error'));
  });
  document.addEventListener('fullscreenchange', sync);
  sync();
}
export function enterFullscreen() {
  if (document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

// ---------- install (PWA) ----------
// Offered as a floating banner (position: fixed → no layout shift), once per session.
let installEvt = null;
let installBanner = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  try {
    if (sessionStorage.getItem('mb:installDismissed')) return;
  } catch {
    /* ignore */
  }
  if (installBanner || document.body.dataset.view === 'kiosk' || document.body.dataset.view === 'display') return;
  const go = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, t('pwa.install'));
  const close = h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-icon', 'aria-label': t('common.close') }, '×');
  installBanner = h('div', { class: 'install-banner', role: 'region', 'aria-label': t('pwa.install') }, h('span', null, t('pwa.installHint')), go, close);
  go.addEventListener('click', async () => {
    installBanner.remove();
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    installEvt = null;
  });
  close.addEventListener('click', () => {
    installBanner.remove();
    try {
      sessionStorage.setItem('mb:installDismissed', '1');
    } catch {
      /* ignore */
    }
  });
  // Give people a moment with the page before suggesting installation.
  setTimeout(() => {
    if (installEvt && installBanner && !installBanner.isConnected) document.body.append(installBanner);
  }, 8000);
});
addEventListener('appinstalled', () => {
  installBanner?.remove();
  toast(t('pwa.installed'), 'ok');
});

// ---------- service worker ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // Register once the page has settled, so installing the offline cache never
  // competes with the first render.
  const registerSW = () =>
    navigator.serviceWorker
      .register(root + 'sw.js', { scope: root })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          w?.addEventListener('statechange', () => {
            if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
          });
        });
      })
      .catch(() => {});
  addEventListener('load', () => {
    setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(registerSW, { timeout: 3000 }) : registerSW()), 2500);
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !updateRequested) return;
    reloading = true;
    location.reload();
  });
}
let updateRequested = false;
let waitingWorker = null;
/** Applies a waiting update (reloads the page). The kiosk calls this when idle. */
export function applyUpdate() {
  if (!waitingWorker) return false;
  updateRequested = true;
  waitingWorker.postMessage('skipWaiting');
  waitingWorker = null;
  return true;
}
function showUpdate(worker) {
  waitingWorker = worker;
  // Unattended screens update themselves at a quiet moment instead of showing a prompt.
  const v = document.body.dataset.view;
  if (v === 'display') return applyUpdate();
  if (v === 'kiosk') return;
  const box = $('#toasts');
  const btn = h('button', { class: 'btn btn-sm btn-primary', type: 'button' }, t('pwa.reload'));
  const el = h('div', { class: 'toast toast-info' }, h('span', null, t('pwa.update')), btn);
  btn.addEventListener('click', () => {
    applyUpdate();
    el.remove();
  });
  box?.append(el);
}

// ---------- router ----------
export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return '';
    }
  });
  const params = Object.fromEntries(new URLSearchParams(query));
  return { view: parts[0] || '', arg: parts[1] || '', params };
}

export function go(view, arg, params) {
  const q = params ? '?' + new URLSearchParams(params).toString() : '';
  location.hash = '#/' + [view, arg].filter(Boolean).map(encodeURIComponent).join('/') + q;
}

async function resolveConn(route) {
  const p = route.params;
  const ticket = route.view === 'ticket' ? route.arg : '';
  const { getConn, setConn, validRoom, validKey } = await loadStore();
  if (validRoom(p.room)) {
    if (validKey(p.key)) {
      // A staff / kiosk invite link: remember it on this device and drop the key from the URL.
      const own = getConn();
      if (own.mode === 'cloud' && (own.room !== p.room || own.key !== p.key)) {
        const ok = await confirmDialog(t('conn.switchTitle'), t('conn.switchBody'), t('conn.switchOk'), t('common.cancel'), true);
        if (!ok) {
          history.replaceState(null, '', location.pathname + location.search + '#/');
          return null;
        }
      }
      setConn({ mode: 'cloud', room: p.room, key: p.key });
      const clean = new URLSearchParams(p);
      clean.delete('key');
      clean.delete('room');
      const q = clean.toString();
      history.replaceState(null, '', location.pathname + location.search + '#/' + [route.view, route.arg].filter(Boolean).join('/') + (q ? '?' + q : ''));
      return { mode: 'cloud', room: p.room, key: p.key, ticket };
    }
    const own = getConn();
    if (own.mode === 'cloud' && own.room === p.room) return { ...own, ticket };
    return { mode: 'cloud', room: p.room, ticket };
  }
  return { ...getConn(), ticket };
}

let unmount = null;
let navSeq = 0;
let lastHash = location.hash;
const app = $('#app');

// Skip link: move focus to <main> without touching the hash (the hash is the router).
$('.skip')?.addEventListener('click', (e) => {
  e.preventDefault();
  const main = $('#main');
  main.setAttribute('tabindex', '-1');
  main.focus();
});

async function route() {
  // In-page anchors on the landing page (#how, #faq ...) are not routes.
  if (location.hash && !location.hash.startsWith('#/') && (document.body.dataset.view || 'home') === 'home') {
    lastHash = location.hash;
    return;
  }
  // Let a screen veto leaving (e.g. unsaved settings).
  if (unmount?.canLeave && !unmount.canLeave()) {
    history.replaceState(null, '', lastHash || '#/');
    return;
  }
  lastHash = location.hash;
  const seq = ++navSeq;
  const r = parseHash();
  const view = VIEWS[r.view] ? r.view : '';
  unmount?.();
  unmount = null;
  document.body.dataset.view = view || 'home';
  for (const a of $$('.topnav a')) {
    if (a.getAttribute('href') === '#/' + view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }

  if (!view) {
    app.hidden = true;
    app.replaceChildren();
    document.title = document.documentElement.dataset.title;
    renderMyTickets();
    return;
  }

  const conn = view === 'setup' ? { mode: 'local' } : await resolveConn(r);
  if (seq !== navSeq) return;
  if (!conn) return route();
  if (conn.mode === 'local' && view !== 'setup' && view !== 'ticket' && !(await loadStore()).hasLocalState()) {
    location.replace('#/setup' + (view !== 'staff' ? '?next=' + view : ''));
    return;
  }

  app.hidden = false;
  app.replaceChildren(h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), t('common.loading')));
  let mod;
  try {
    mod = await VIEWS[view]();
  } catch {
    if (seq === navSeq) app.replaceChildren(h('p', { class: 'empty', role: 'alert' }, t('err.offline')));
    return;
  }
  if (seq !== navSeq) return;
  const store = view === 'setup' ? null : (await loadStore()).openStore(conn);
  app.replaceChildren();
  document.title = `${t('title.' + view)} | ${t('app.name')}`;
  unmount = mod.default(app, { store, route: r, conn, go, enterFullscreen, applyUpdate }) || null;
  const heading = app.querySelector('h1, h2');
  if (heading && !app.contains(document.activeElement)) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
  scrollTo(0, 0);
}

function renderMyTickets() {
  const box = $('#my-tickets');
  if (!box) return;
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem('mb:tickets') || '[]').filter((x) => x && typeof x.id === 'string' && typeof x.no === 'string');
  } catch {
    /* ignore */
  }
  box.hidden = !list.length;
  if (!list.length) return box.replaceChildren();
  box.replaceChildren(
    h('h2', { class: 'mt-title' }, t('my.title')),
    h(
      'ul',
      { class: 'mt-list' },
      list.map((x) =>
        h(
          'li',
          null,
          h(
            'a',
            { class: 'mt-item', href: `#/ticket/${encodeURIComponent(x.id)}${x.room ? '?room=' + encodeURIComponent(x.room) : ''}` },
            h('span', { class: 'mt-no' }, x.no),
            h('span', { class: 'mt-store' }, x.store || t('app.name')),
          ),
        ),
      ),
    ),
  );
}

addEventListener('hashchange', route);
route();

// Remember an explicit language choice for the next PWA launch.
try {
  const pref = localStorage.getItem('mb:lang');
  if (pref && pref !== lang && new URLSearchParams(location.search).get('source') === 'pwa' && sel?.querySelector(`option[value="${CSS.escape(pref)}"]`)) {
    location.replace(langHref(pref) + '?source=pwa' + location.hash);
  }
} catch {
  /* ignore */
}
