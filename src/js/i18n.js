// Runtime i18n. The build inlines the current language's app strings as JSON;
// landing-page copy is pre-rendered into the HTML, so it never ships twice.
import { LANGS, label as pickLabel } from './core.js';

const el = typeof document !== 'undefined' ? document.getElementById('i18n') : null;
const dict = el ? JSON.parse(el.textContent) : {};
export const lang = LANGS.includes(document.documentElement.dataset.lang) ? document.documentElement.dataset.lang : 'ja';
export const LOCALES = { ja: 'ja-JP', en: 'en-US', zh: 'zh-CN', ko: 'ko-KR', vi: 'vi-VN' };
export const locale = LOCALES[lang];
export const root = document.documentElement.dataset.root || './';

export function t(key, params) {
  let s = dict[key];
  if (s == null) return key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] != null ? String(params[k]) : m));
  return s;
}

export const L = (name) => pickLabel(name, lang);

const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', weekday: 'short' });
export const fmtTime = (ts) => (ts ? timeFmt.format(ts) : '');
export const fmtDate = (ts) => dateFmt.format(ts);
export const fmtNum = (n) => new Intl.NumberFormat(locale).format(n);

export function fmtWait(min) {
  if (min <= 0) return t('time.soon');
  if (min < 60) return t('time.min', { n: min });
  return t('time.hm', { h: Math.floor(min / 60), m: min % 60 });
}

export function sinceMin(ts, now = Date.now()) {
  return Math.max(0, Math.floor((now - ts) / 60000));
}

/** URL path of a language's home page, relative to the current page. */
export function langHref(l) {
  return root + (l === 'ja' ? '' : l + '/');
}
