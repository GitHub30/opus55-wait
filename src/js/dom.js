// Tiny DOM helpers. Everything user-provided goes through textContent or
// attributes — never innerHTML — so names typed at the kiosk cannot inject markup.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function icon(name, cls = 'i') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export function toast(message, kind = 'info', ms = 3200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  box.append(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

/** Modal dialog built on <dialog>. Resolves with the clicked action value or null. */
export function dialog({ title, body, actions, onOpen, className = '' }) {
  return new Promise((resolve) => {
    const titleId = 'dlg-' + Math.random().toString(36).slice(2);
    const form = h('form', { method: 'dialog', class: 'dlg-form' });
    const d = h('dialog', { class: 'dlg ' + className, 'aria-labelledby': titleId }, form);
    form.append(
      h('h2', { id: titleId, class: 'dlg-title' }, title),
      h('div', { class: 'dlg-body' }, body),
      h(
        'div',
        { class: 'dlg-actions' },
        actions.map((a) => h('button', { class: 'btn ' + (a.class || ''), value: a.value, type: a.submit ? 'submit' : 'submit', formnovalidate: a.novalidate || null }, a.label)),
      ),
    );
    let picked = null;
    form.addEventListener('submit', (e) => {
      const v = e.submitter?.value ?? null;
      const act = actions.find((a) => a.value === v);
      if (act?.validate && !form.reportValidity()) {
        e.preventDefault();
        return;
      }
      picked = v;
    });
    d.addEventListener('close', () => {
      d.remove();
      resolve(picked === 'cancel' ? null : picked);
    });
    document.body.append(d);
    d.showModal();
    onOpen?.(d);
  });
}

export async function confirmDialog(title, message, okLabel, cancelLabel, danger = false) {
  const v = await dialog({
    title,
    body: h('p', null, message),
    actions: [
      { label: cancelLabel, value: 'cancel', class: 'btn-ghost', novalidate: true },
      { label: okLabel, value: 'ok', class: danger ? 'btn-danger' : 'btn-primary' },
    ],
  });
  return v === 'ok';
}

/** Keeps the screen on for kiosk / display screens. */
export function keepAwake() {
  let lock = null;
  let stopped = false;
  const req = async () => {
    if (stopped || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      /* not allowed — ignore */
    }
  };
  const onVis = () => req();
  document.addEventListener('visibilitychange', onVis);
  req();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    lock?.release().catch(() => {});
  };
}

export function download(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function field(labelText, control, hint) {
  const id = control.id || 'f-' + Math.random().toString(36).slice(2);
  control.id = id;
  let hintEl = null;
  if (hint) {
    hintEl = h('p', { class: 'hint', id: id + '-hint' }, hint);
    control.setAttribute('aria-describedby', id + '-hint');
  }
  return h('div', { class: 'field' }, h('label', { for: id }, labelText), control, hintEl);
}

export function toggle(labelText, checked, onChange, hint) {
  const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch-input', checked: !!checked });
  if (onChange) input.addEventListener('change', () => onChange(input.checked));
  const id = 'sw-' + Math.random().toString(36).slice(2);
  input.id = id;
  const wrap = h('div', { class: 'toggle' }, h('label', { for: id, class: 'toggle-label' }, h('span', null, labelText), hint ? h('small', { class: 'hint' }, hint) : null), input);
  wrap.input = input;
  return wrap;
}
