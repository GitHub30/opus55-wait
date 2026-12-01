import { h, icon } from '../dom.js';
import { t, L, lang, langHref } from '../i18n.js';
import { catById, counterById } from '../core.js';
import { getConn, setConn } from '../store.js';

export const storeTitle = (state) => state?.settings.storeName || t('app.defaultStore');
export const catName = (state, id) => L(catById(state, id)?.name) || '—';
export const counterName = (state, id) => (id ? L(counterById(state, id)?.name) : '');

export function errMsg(e) {
  const code = e?.code || 'server';
  const msg = t('err.' + code);
  return msg === 'err.' + code ? t('err.server') : msg;
}

const STATUS_ICON = { online: 'cloud', connecting: 'refresh', reconnecting: 'refresh', offline: 'cloud-off', gone: 'alert', bad_key: 'alert' };
export function connBadge(store) {
  if (store.mode === 'local') return h('span', { class: 'badge badge-muted', title: t('conn.localHint') }, icon('device'), t('conn.local'));
  const st = store.status;
  const cls = st === 'online' ? 'badge-ok' : st === 'offline' || st === 'gone' || st === 'bad_key' ? 'badge-danger' : 'badge-warn';
  return h('span', { class: 'badge ' + cls, role: 'status' }, icon(STATUS_ICON[st] || 'cloud'), t('conn.' + st));
}

/** Banner for blocking connection problems; returns null when all is fine. */
export function connProblem(store) {
  if (store.mode !== 'cloud') return null;
  if (store.status === 'gone' || store.status === 'bad_key') {
    const own = getConn();
    const box = h('div', { class: 'notice notice-danger', role: 'alert' }, icon('alert'), h('span', null, t(store.status === 'gone' ? 'conn.goneLong' : 'conn.badKeyLong')));
    if (own.mode === 'cloud' && own.room === store.room) {
      const b = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, icon('device'), t('conn.toLocal'));
      b.addEventListener('click', () => {
        setConn({ mode: 'local' });
        dispatchEvent(new HashChangeEvent('hashchange'));
      });
      box.append(b);
    }
    return box;
  }
  if (store.status === 'offline' || store.status === 'reconnecting') return h('div', { class: 'notice notice-warn', role: 'status' }, icon('cloud-off'), t('conn.offlineLong'));
  return null;
}

export function loadingView() {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), t('common.loading'));
}

export function statusChip(status) {
  return h('span', { class: 'chip chip-' + status }, t('status.' + status));
}

export function spokenNo(ticket, state) {
  const prefix = catById(state, ticket.cat)?.prefix || '';
  return (prefix ? prefix + ' ' : '') + ticket.n;
}

export function announcement(ticket, state, l = lang) {
  const counter = counterName(state, ticket.counter);
  const no = spokenNo(ticket, state);
  if (counter) return t('say.counter', { no, counter });
  return t(state.settings.preset === 'restaurant' ? 'say.seat' : 'say.plain', { no });
}

/** Absolute URL for sharing / QR codes, in the current language. */
export function shareUrl(view, params = {}, arg = '') {
  const base = new URL(langHref(lang), location.href);
  base.search = '';
  const q = new URLSearchParams(params).toString();
  base.hash = '#/' + [view, arg].filter(Boolean).map(encodeURIComponent).join('/') + (q ? '?' + q : '');
  return base.href;
}

/** Screen shown when a viewer link is used on a staff-only screen. */
export function noAccess() {
  return h(
    'section',
    { class: 'page narrow center' },
    h('h1', { class: 'page-title' }, t('access.title')),
    h('p', { class: 'lead' }, t('access.body')),
    h('a', { class: 'btn btn-primary', href: '#/' }, t('common.home')),
  );
}

let pendingKey = '';
/** Remember which control had focus before it gets disabled / re-rendered. */
export function rememberFocus(el) {
  if (el && el === document.activeElement && el.dataset?.k) pendingKey = el.dataset.k;
}

/** Re-renders while keeping keyboard focus on the "same" control (matched by data-k).
 * If that control is gone, focus moves to `fallback` instead of being lost to <body>. */
export function preserveFocus(container, render, fallback) {
  const active = document.activeElement;
  const lost = !active || active === document.body;
  const within = !!active && container.contains(active) && active !== container;
  const key = (within ? active.dataset?.k : '') || (lost ? pendingKey : '');
  const inside = !!key || within;
  pendingKey = '';
  render();
  if (!inside) return;
  const el = key ? container.querySelector(`[data-k="${CSS.escape(key)}"]`) : null;
  if (el && !el.disabled) el.focus({ preventScroll: true });
  else if (fallback && !container.contains(document.activeElement)) fallback.focus({ preventScroll: true });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function busy(btn, fn) {
  return async (...args) => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    try {
      await fn(...args);
    } finally {
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
    }
  };
}
