import { h, icon, clear, toast, dialog, confirmDialog, download, field, toggle } from '../dom.js';
import { t, L, lang, locale, fmtTime, fmtDate, fmtWait, sinceMin, fmtNum } from '../i18n.js';
import { waitingList, calledList, stats, categoryEstimateMin, PRESET_IDS, MAX_CATEGORIES, MAX_COUNTERS } from '../core.js';
import { storage, setConn, getConn, createRoom } from '../store.js';
import { storeTitle, catName, counterName, errMsg, connBadge, connProblem, loadingView, statusChip, noAccess, preserveFocus, rememberFocus, shareUrl, copyText, announcement } from './common.js';
import { chime, speak, unlockAudio } from '../sound.js';

const TABS = ['queue', 'history', 'stats', 'settings'];

export default function mount(root, ctx) {
  const { store } = ctx;
  let tab = TABS.includes(ctx.route.arg) ? ctx.route.arg : 'queue';
  let settingsDirty = false;
  let settingsShown = false;
  let settingsSeen = '';
  let lastSeenCall = 0;

  const head = h('div', { class: 'staff-head' });
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('staff.tabs') });
  const panel = h('div', { class: 'tabpanel', role: 'tabpanel', id: 'staff-panel', tabindex: '-1' });
  const problem = h('div', { class: 'problem-slot' });
  const section = h('section', { class: 'page staff' }, head, problem, tabs, panel);

  for (const id of TABS) {
    const b = h('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'staff-panel', class: 'tab' }, icon(TAB_ICONS[id]), h('span', null, t('staff.tab.' + id)));
    b.addEventListener('click', () => selectTab(id));
    b.addEventListener('keydown', (e) => {
      const i = TABS.indexOf(id);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
        selectTab(next);
        tabs.querySelector('#tab-' + next).focus();
      }
    });
    tabs.append(b);
  }

  function selectTab(id) {
    if (tab === 'settings' && id !== 'settings' && settingsDirty) {
      if (!confirm(t('settings.unsaved'))) return;
    }
    tab = id;
    settingsDirty = false;
    history.replaceState(null, '', location.pathname + location.search + '#/staff' + (id === 'queue' ? '' : '/' + id));
    render(true);
  }

  function render(force = false) {
    if (!store.state) {
      clear(panel).append(connProblem(store) || loadingView());
      return;
    }
    if (store.mode === 'cloud' && !store.isAdmin) {
      root.replaceChildren(noAccess());
      return;
    }
    preserveFocus(
      section,
      () => {
        renderHead();
        clear(problem);
        const p = connProblem(store);
        if (p) problem.append(p);
        for (const b of tabs.children) {
          const on = b.id === 'tab-' + tab;
          b.setAttribute('aria-selected', String(on));
          b.tabIndex = on ? 0 : -1;
        }
        panel.setAttribute('aria-labelledby', 'tab-' + tab);
        // Never clobber a settings form being edited; refresh it only when the
        // settings changed elsewhere and nothing here is unsaved.
        const settingsNow = JSON.stringify(store.state.settings);
        if (tab === 'settings' && !force && settingsShown && (settingsDirty || settingsNow === settingsSeen)) return;
        settingsShown = tab === 'settings';
        settingsSeen = settingsNow;
        clear(panel);
        if (tab === 'queue') renderQueue();
        else if (tab === 'history') renderHistory();
        else if (tab === 'stats') renderStats();
        else renderSettings();
      },
      panel,
    );
    maybeSpeak();
  }

  // ---------- header ----------
  function renderHead() {
    const s = store.state.settings;
    const openSwitch = toggle(t('staff.open'), s.open, async (v) => {
      try {
        await store.op({ type: 'settings', patch: { open: v } });
        toast(v ? t('staff.openedToast') : t('staff.closedToast'), 'ok');
      } catch (e) {
        toast(errMsg(e), 'error');
      }
    });
    openSwitch.classList.add('open-switch', s.open ? 'is-open' : 'is-closed');
    openSwitch.input.dataset.k = 'open';
    const addBtn = h('button', { type: 'button', class: 'btn btn-primary', 'data-k': 'add' }, icon('plus'), t('staff.add'));
    addBtn.addEventListener('click', () => addTicketDialog());
    clear(head).append(
      h('div', { class: 'staff-title' }, h('h1', null, storeTitle(store.state)), h('p', { class: 'sub' }, t('staff.title'), ' · ', fmtDate(Date.now()), ' ', connBadge(store))),
      h('div', { class: 'staff-tools' }, openSwitch, addBtn, launchMenu()),
    );
  }

  function launchMenu() {
    const items = [
      ['kiosk', 'tablet', t('title.kiosk')],
      ['display', 'monitor', t('title.display')],
      ['status', 'phone', t('title.status')],
    ];
    return h(
      'div',
      { class: 'launch' },
      items.map(([v, ic, label]) => h('a', { class: 'btn btn-ghost btn-sm', href: '#/' + v, target: '_blank', rel: 'noopener', title: t('staff.openNew', { name: label }), 'data-k': 'launch:' + v }, icon(ic), h('span', { class: 'label' }, label))),
    );
  }

  // ---------- queue tab ----------
  function renderQueue() {
    const st = store.state;
    const s = st.settings;
    const counters = s.counters;
    let myCounter = storage.get('mb:counter', '');
    if (myCounter && !counters.some((c) => c.id === myCounter)) myCounter = '';
    if (!myCounter && counters.length) myCounter = counters[0].id;

    const bar = h('div', { class: 'queue-bar' });
    if (counters.length) {
      const sel = h('select', { id: 'my-counter', 'data-k': 'my-counter' }, counters.map((c) => h('option', { value: c.id, selected: c.id === myCounter }, L(c.name))));
      sel.addEventListener('change', () => storage.set('mb:counter', sel.value));
      bar.append(h('div', { class: 'field inline' }, h('label', { for: 'my-counter' }, icon('pin'), t('staff.myCounter')), sel));
    }
    const voiceHere = toggle(t('staff.voiceHere'), storage.get('mb:staffVoice', false), (v) => {
      storage.set('mb:staffVoice', v);
      if (v) unlockAudio();
    });
    voiceHere.input.dataset.k = 'voice-here';
    bar.append(voiceHere);
    panel.append(bar);

    // call-next cards
    const callable = s.categories.filter((c) => !c.flex);
    const grid = h('div', { class: 'call-grid' });
    for (const c of callable) {
      const list = waitingList(st, c.id);
      const next = list[0];
      const people = list.reduce((a, x) => a + x.party, 0);
      const btn = h(
        'button',
        { type: 'button', class: 'btn btn-call', disabled: !next, 'data-k': 'next:' + c.id },
        icon('megaphone'),
        h('span', null, t('staff.callNext')),
        next ? h('span', { class: 'next-no' }, next.no) : null,
      );
      btn.addEventListener('click', () => doOp(btn, { type: 'call', cat: c.id, counter: currentCounter() }, (r) => toast(t('staff.calledToast', { no: r.ticket.no }), 'ok')));
      grid.append(
        h(
          'article',
          { class: 'call-card' + (c.paused ? ' is-paused' : '') },
          h('h2', { class: 'call-cat' }, L(c.name), c.prefix ? h('span', { class: 'prefix' }, c.prefix) : null, c.paused ? h('span', { class: 'chip chip-cancelled' }, t('staff.paused')) : null),
          h(
            'p',
            { class: 'call-meta' },
            h('strong', null, t('staff.waitingN', { n: list.length })),
            s.askParty ? h('span', null, t('staff.peopleN', { n: people })) : null,
            h('span', null, t('staff.est', { w: fmtWait(categoryEstimateMin(st, c.id)) })),
          ),
          btn,
        ),
      );
    }
    panel.append(grid);

    // called now
    const called = calledList(st);
    const calledBox = h('section', { class: 'block', 'aria-labelledby': 'h-called' }, h('h2', { id: 'h-called', class: 'block-title' }, icon('bell'), t('staff.calledNow'), h('span', { class: 'count' }, called.length)));
    if (!called.length) calledBox.append(h('p', { class: 'empty' }, t('staff.noneCalled')));
    else {
      calledBox.append(
        h(
          'ul',
          { class: 'called-list' },
          called.map((x) => {
            const actions = [
              ['recall', 'refresh', t('act.recall'), 'btn-ghost'],
              ['done', 'check', t(s.preset === 'restaurant' ? 'act.seated' : 'act.done'), 'btn-ok'],
              ['noshow', 'user-x', t('act.noshow'), 'btn-ghost'],
              ['requeue', 'undo', t('act.requeue'), 'btn-ghost'],
            ].map(([type, ic, label, cls]) => {
              const b = h('button', { type: 'button', class: 'btn btn-sm ' + cls, 'data-k': type + ':' + x.id, 'aria-label': `${label} ${x.no}` }, icon(ic), h('span', null, label));
              b.addEventListener('click', () => doOp(b, { type, id: x.id, counter: type === 'recall' ? currentCounter() || x.counter : undefined }));
              return b;
            });
            return h(
              'li',
              { class: 'called-item' },
              h('div', { class: 'called-no' }, x.no),
              h(
                'div',
                { class: 'called-info' },
                h('span', { class: 'chip chip-cat' }, catName(st, x.cat)),
                x.counter ? h('span', { class: 'chip chip-called' }, icon('pin'), counterName(st, x.counter)) : null,
                h('span', { class: 'muted' }, t('staff.calledAt', { time: fmtTime(x.callAt), n: sinceMin(x.callAt) })),
                x.calls > 1 ? h('span', { class: 'chip chip-warn' }, t('staff.callsN', { n: x.calls })) : null,
                x.name ? h('span', { class: 'who' }, x.name) : null,
              ),
              h('div', { class: 'called-actions' }, actions),
            );
          }),
        ),
      );
    }
    panel.append(calledBox);

    // waiting list
    const waiting = waitingList(st);
    const wBox = h('section', { class: 'block', 'aria-labelledby': 'h-waiting' }, h('h2', { id: 'h-waiting', class: 'block-title' }, icon('users'), t('staff.waiting'), h('span', { class: 'count' }, waiting.length)));
    if (!waiting.length) wBox.append(h('p', { class: 'empty' }, t('staff.noneWaiting')));
    else {
      const rows = waiting.map((x) => {
        const callB = h('button', { type: 'button', class: 'btn btn-sm btn-primary', 'data-k': 'call:' + x.id, 'aria-label': `${t('act.call')} ${x.no}` }, icon('megaphone'), h('span', null, t('act.call')));
        callB.addEventListener('click', () => doOp(callB, { type: 'call', id: x.id, counter: currentCounter() }));
        const editB = h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-icon', 'data-k': 'edit:' + x.id, 'aria-label': `${t('act.edit')} ${x.no}`, title: t('act.edit') }, icon('edit'));
        editB.addEventListener('click', () => editDialog(x));
        const cancelB = h('button', { type: 'button', class: 'btn btn-sm btn-ghost btn-icon', 'data-k': 'cancel:' + x.id, 'aria-label': `${t('act.cancel')} ${x.no}`, title: t('act.cancel') }, icon('x'));
        cancelB.addEventListener('click', async () => {
          if (await confirmDialog(t('act.cancel'), t('staff.cancelConfirm', { no: x.no }), t('act.cancel'), t('common.back'), true)) doOp(cancelB, { type: 'cancel', id: x.id });
        });
        const waited = sinceMin(x.createdAt);
        return h(
          'tr',
          null,
          h('th', { scope: 'row', class: 'no' }, x.no),
          h('td', null, h('span', { class: 'chip chip-cat' }, catName(st, x.cat)), x.src === 'remote' ? h('span', { class: 'chip chip-remote' }, t('src.remote')) : null),
          s.askParty ? h('td', { class: 'num' }, t('staff.partyN', { n: x.party })) : null,
          h('td', { class: 'who' }, x.name || '', x.note ? h('small', { class: 'note' }, x.note) : null),
          h('td', { class: 'time' + (waited >= 30 ? ' late' : '') }, fmtTime(x.createdAt), h('small', null, t('staff.waitedN', { n: waited }))),
          h('td', { class: 'actions' }, callB, editB, cancelB),
        );
      });
      wBox.append(
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'table' },
            h('caption', { class: 'sr-only' }, t('staff.waiting')),
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', { scope: 'col' }, t('col.no')),
                h('th', { scope: 'col' }, t('col.cat')),
                s.askParty ? h('th', { scope: 'col' }, t('col.party')) : null,
                h('th', { scope: 'col' }, t('col.name')),
                h('th', { scope: 'col' }, t('col.time')),
                h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, t('col.actions'))),
              ),
            ),
            h('tbody', null, rows),
          ),
        ),
      );
    }
    panel.append(wBox);
  }

  function currentCounter() {
    const counters = store.state.settings.counters;
    const v = storage.get('mb:counter', '');
    if (counters.some((c) => c.id === v)) return v;
    return counters[0]?.id || '';
  }

  async function doOp(btn, op, onOk) {
    rememberFocus(btn);
    if (btn) btn.disabled = true;
    try {
      const r = await store.op(op);
      onOk?.(r);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      if (btn && btn.isConnected) btn.disabled = false;
    }
  }

  // Optional voice on the staff device (single-screen setups).
  function maybeSpeak() {
    const latest = calledList(store.state)[0];
    const at = latest ? latest.callAt : 0;
    if (lastSeenCall && at > lastSeenCall && storage.get('mb:staffVoice', false)) {
      const s = store.state.settings;
      (s.chime ? chime() : Promise.resolve()).then(() => s.voice && speak(announcement(latest, store.state), lang));
    }
    lastSeenCall = Math.max(lastSeenCall, at) || Date.now();
  }

  // ---------- dialogs ----------
  async function addTicketDialog() {
    const st = store.state;
    const s = st.settings;
    const cat = h('select', { required: true }, s.categories.map((c) => h('option', { value: c.id }, L(c.name))));
    const party = h('input', { type: 'number', min: 1, max: s.maxParty, value: 1, inputmode: 'numeric' });
    const name = h('input', { type: 'text', maxlength: 40, autocomplete: 'off' });
    const note = h('input', { type: 'text', maxlength: 200, autocomplete: 'off' });
    const body = h('div', { class: 'stack' }, field(t('col.cat'), cat), s.askParty ? field(t('col.party'), party) : null, field(t('field.name'), name), field(t('field.note'), note, t('field.noteHint')));
    const v = await dialog({
      title: t('staff.add'),
      body,
      actions: [
        { label: t('common.cancel'), value: 'cancel', class: 'btn-ghost', novalidate: true },
        { label: t('staff.issue'), value: 'ok', class: 'btn-primary' },
      ],
    });
    if (v !== 'ok') return;
    try {
      const r = await store.op({ type: 'issue', cat: cat.value, party: Number(party.value) || 1, name: name.value, note: note.value, src: 'staff' });
      toast(t('staff.issuedToast', { no: r.ticket.no }), 'ok');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  async function editDialog(x) {
    const s = store.state.settings;
    const party = h('input', { type: 'number', min: 1, max: 50, value: x.party, inputmode: 'numeric' });
    const name = h('input', { type: 'text', maxlength: 40, value: x.name, autocomplete: 'off' });
    const note = h('input', { type: 'text', maxlength: 200, value: x.note, autocomplete: 'off' });
    const v = await dialog({
      title: t('staff.editTitle', { no: x.no }),
      body: h('div', { class: 'stack' }, s.askParty ? field(t('col.party'), party) : null, field(t('field.name'), name), field(t('field.note'), note)),
      actions: [
        { label: t('common.cancel'), value: 'cancel', class: 'btn-ghost', novalidate: true },
        { label: t('common.save'), value: 'ok', class: 'btn-primary' },
      ],
    });
    if (v !== 'ok') return;
    try {
      await store.op({ type: 'edit', id: x.id, name: name.value, note: note.value, party: Number(party.value) || x.party });
      toast(t('common.saved'), 'ok');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  }

  // ---------- history ----------
  function renderHistory() {
    const st = store.state;
    const done = st.tickets.filter((x) => ['done', 'noshow', 'cancelled'].includes(x.status)).sort((a, b) => b.doneAt - a.doneAt).slice(0, 300);
    const box = h('section', { class: 'block', 'aria-labelledby': 'h-hist' }, h('h2', { id: 'h-hist', class: 'block-title' }, icon('clock'), t('staff.tab.history'), h('span', { class: 'count' }, done.length)));
    if (!done.length) {
      box.append(h('p', { class: 'empty' }, t('staff.noHistory')));
      return panel.append(box);
    }
    box.append(
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h('caption', { class: 'sr-only' }, t('staff.tab.history')),
          h(
            'thead',
            null,
            h('tr', null, [t('col.no'), t('col.cat'), t('col.status'), t('col.name'), t('col.issued'), t('col.called'), t('col.finished')].map((c) => h('th', { scope: 'col' }, c)), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, t('col.actions')))),
          ),
          h(
            'tbody',
            null,
            done.map((x) => {
              const b = h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-k': 'requeue:' + x.id, 'aria-label': `${t('act.requeue')} ${x.no}` }, icon('undo'), h('span', null, t('act.requeue')));
              b.addEventListener('click', () => doOp(b, { type: 'requeue', id: x.id }, () => toast(t('staff.requeuedToast', { no: x.no }), 'ok')));
              return h(
                'tr',
                null,
                h('th', { scope: 'row', class: 'no' }, x.no),
                h('td', null, catName(st, x.cat)),
                h('td', null, statusChip(x.status)),
                h('td', { class: 'who' }, x.name || ''),
                h('td', { class: 'time' }, fmtTime(x.createdAt)),
                h('td', { class: 'time' }, fmtTime(x.calledAt)),
                h('td', { class: 'time' }, fmtTime(x.doneAt)),
                h('td', { class: 'actions' }, b),
              );
            }),
          ),
        ),
      ),
    );
    panel.append(box);
  }

  // ---------- stats ----------
  function renderStats() {
    const st = store.state;
    const s = stats(st);
    const tiles = [
      ['issued', s.issued],
      ['done', s.done],
      ['waiting', s.waiting],
      ['noshow', s.noshow],
      ['cancelled', s.cancelled],
      ['people', s.people],
      ['avgWait', fmtWait(s.avgWaitMin)],
      ['maxWait', fmtWait(s.maxWaitMin)],
    ];
    const csvBtn = h('button', { type: 'button', class: 'btn btn-ghost', 'data-k': 'csv' }, icon('download'), t('stats.csv'));
    csvBtn.addEventListener('click', () => exportCsv());
    panel.append(
      h(
        'section',
        { class: 'block', 'aria-labelledby': 'h-stats' },
        h('div', { class: 'row between wrap' }, h('h2', { id: 'h-stats', class: 'block-title' }, icon('chart'), t('stats.today'), h('span', { class: 'muted small' }, st.day)), csvBtn),
        h(
          'dl',
          { class: 'tiles' },
          tiles.map(([k, v]) => h('div', { class: 'tile' }, h('dt', null, t('stats.' + k)), h('dd', null, typeof v === 'number' ? fmtNum(v) : v))),
        ),
      ),
    );
    const max = Math.max(1, ...s.byHour);
    const hourFmt = new Intl.DateTimeFormat(locale, { hour: 'numeric' });
    const hourLabel = (i) => hourFmt.format(new Date(2000, 0, 1, i));
    const hours = s.byHour.map((n, i) => ({ n, i })).filter((x, i, arr) => x.n > 0 || (i >= 8 && i <= 21));
    panel.append(
      h(
        'section',
        { class: 'block', 'aria-labelledby': 'h-hours' },
        h('h2', { id: 'h-hours', class: 'block-title' }, t('stats.byHour')),
        h(
          'div',
          { class: 'bars' },
          hours.map(({ n, i }) =>
            h(
              'div',
              { class: 'bar', title: `${hourLabel(i)}: ${n}` },
              h('span', { class: 'bar-n' }, n || ''),
              h('span', { class: 'bar-fill', style: { height: Math.round((n / max) * 100) + '%' } }),
              h('span', { class: 'bar-h' }, String(i)),
            ),
          ),
        ),
        h(
          'table',
          { class: 'sr-only' },
          h('caption', null, t('stats.byHour')),
          h('tbody', null, hours.map(({ n, i }) => h('tr', null, h('th', { scope: 'row' }, hourLabel(i)), h('td', null, n)))),
        ),
      ),
    );
  }

  function exportCsv() {
    const st = store.state;
    const esc = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formulas
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const iso = (ts) => (ts ? new Date(ts).toLocaleString(locale, { timeZone: st.settings.tz }) : '');
    const head = [t('col.no'), t('col.cat'), t('col.party'), t('col.name'), t('field.note'), t('col.status'), t('col.counter'), t('col.issued'), t('col.called'), t('col.finished'), t('col.waitMin'), t('col.source')];
    const lines = [head.map(esc).join(',')];
    for (const x of [...st.tickets].sort((a, b) => a.createdAt - b.createdAt)) {
      lines.push(
        [x.no, catName(st, x.cat), x.party, x.name, x.note, t('status.' + x.status), counterName(st, x.counter), iso(x.createdAt), iso(x.calledAt), iso(x.doneAt), x.calledAt ? Math.round((x.calledAt - x.createdAt) / 60000) : '', t('src.' + x.src)]
          .map(esc)
          .join(','),
      );
    }
    download(`machiban-${st.day}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  // ---------- settings ----------
  function renderSettings() {
    const st = store.state;
    const draft = structuredClone(st.settings);
    const snapshot = structuredClone(st.settings);
    const markDirty = () => (settingsDirty = true);
    const form = h('form', { class: 'settings', novalidate: false });
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);

    const inp = (key, attrs = {}) => {
      const el = h(attrs.tag || 'input', { ...attrs, tag: null, name: key });
      if (attrs.tag !== 'textarea') el.value = draft[key];
      else el.value = draft[key];
      el.addEventListener('input', () => (draft[key] = attrs.type === 'number' ? Number(el.value) : el.value));
      return el;
    };
    const tog = (key, labelKey, hintKey) => toggle(t(labelKey), draft[key], (v) => (draft[key] = v), hintKey ? t(hintKey) : null);

    // basics
    form.append(
      h(
        'fieldset',
        { class: 'card' },
        h('legend', null, t('settings.basic')),
        field(t('settings.storeName'), inp('storeName', { type: 'text', maxlength: 40, placeholder: t('app.defaultStore') })),
        field(t('settings.notice'), inp('notice', { tag: 'textarea', maxlength: 120, rows: 2 }), t('settings.noticeHint')),
        field(t('settings.pin'), inp('pin', { type: 'text', inputmode: 'numeric', pattern: '[0-9]{4,8}', maxlength: 8, autocomplete: 'off' }), t('settings.pinHint')),
      ),
    );

    // reception
    const numbering = h('select', { name: 'numbering' }, ['shared', 'category'].map((v) => h('option', { value: v, selected: draft.numbering === v }, t('settings.numbering.' + v))));
    numbering.addEventListener('change', () => (draft.numbering = numbering.value));
    form.append(
      h(
        'fieldset',
        { class: 'card' },
        h('legend', null, t('settings.reception')),
        tog('askParty', 'settings.askParty'),
        field(t('settings.maxParty'), inp('maxParty', { type: 'number', min: 1, max: 50, inputmode: 'numeric' })),
        tog('askName', 'settings.askName', 'settings.askNameHint'),
        field(t('settings.numbering'), numbering),
        field(t('settings.startNumber'), inp('startNumber', { type: 'number', min: 1, max: 9000, inputmode: 'numeric' }), t('settings.startNumberHint')),
        tog('dailyReset', 'settings.dailyReset', 'settings.dailyResetHint'),
        store.mode === 'cloud' ? tog('remoteJoin', 'settings.remoteJoin', 'settings.remoteJoinHint') : null,
      ),
    );

    // categories
    const catBox = h('div', { class: 'rows' });
    const renderCats = () => {
      clear(catBox);
      draft.categories.forEach((c, i) => {
        const name = h('input', { type: 'text', maxlength: 30, required: true, value: c.name[lang] || L(c.name), 'aria-label': t('settings.catName') + ' ' + (i + 1) });
        name.addEventListener('input', () => (c.name = { [lang]: name.value }));
        const prefix = h('input', { type: 'text', maxlength: 2, value: c.prefix, class: 'w-xs', 'aria-label': t('settings.prefix') + ' ' + (i + 1), autocapitalize: 'characters' });
        prefix.addEventListener('input', () => (c.prefix = prefix.value.toUpperCase()));
        const minutes = h('input', { type: 'number', min: 1, max: 120, value: c.minutes, class: 'w-sm', inputmode: 'numeric', 'aria-label': t('settings.minutes') + ' ' + (i + 1) });
        minutes.addEventListener('input', () => (c.minutes = Number(minutes.value)));
        const flex = toggle(t('settings.flex'), c.flex, (v) => (c.flex = v));
        const paused = toggle(t('settings.pause'), c.paused, (v) => (c.paused = v));
        catBox.append(
          h(
            'div',
            { class: 'edit-row' },
            h('div', { class: 'edit-main' }, h('label', { class: 'mini' }, t('settings.catName'), name), h('label', { class: 'mini' }, t('settings.prefix'), prefix), h('label', { class: 'mini' }, t('settings.minutes'), minutes)),
            h('div', { class: 'edit-flags' }, flex, paused),
            rowTools(draft.categories, i, renderCats, draft.categories.length > 1),
          ),
        );
      });
    };
    renderCats();
    const addCat = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('plus'), t('settings.addCat'));
    addCat.addEventListener('click', () => {
      if (draft.categories.length >= MAX_CATEGORIES) return toast(t('settings.limit'), 'error');
      draft.categories.push({ id: 'c' + Date.now().toString(36).slice(-6), name: { [lang]: t('settings.newCat') }, prefix: '', minutes: 5, flex: false, paused: false });
      markDirty();
      renderCats();
      catBox.lastElementChild?.querySelector('input')?.focus();
    });
    form.append(h('fieldset', { class: 'card' }, h('legend', null, t('settings.categories')), h('p', { class: 'hint' }, t('settings.categoriesHint')), catBox, addCat));

    // counters
    const cBox = h('div', { class: 'rows' });
    const renderCounters = () => {
      clear(cBox);
      if (!draft.counters.length) cBox.append(h('p', { class: 'empty small' }, t('settings.noCounters')));
      draft.counters.forEach((c, i) => {
        const name = h('input', { type: 'text', maxlength: 30, required: true, value: c.name[lang] || L(c.name), 'aria-label': t('settings.counterName') + ' ' + (i + 1) });
        name.addEventListener('input', () => (c.name = { [lang]: name.value }));
        cBox.append(h('div', { class: 'edit-row compact' }, h('div', { class: 'edit-main' }, name), rowTools(draft.counters, i, renderCounters, true)));
      });
    };
    renderCounters();
    const addCounter = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('plus'), t('settings.addCounter'));
    addCounter.addEventListener('click', () => {
      if (draft.counters.length >= MAX_COUNTERS) return toast(t('settings.limit'), 'error');
      draft.counters.push({ id: 'w' + Date.now().toString(36).slice(-6), name: { [lang]: t('settings.newCounter', { n: draft.counters.length + 1 }) } });
      markDirty();
      renderCounters();
      cBox.lastElementChild?.querySelector('input')?.focus();
    });
    form.append(h('fieldset', { class: 'card' }, h('legend', null, t('settings.counters')), h('p', { class: 'hint' }, t('settings.countersHint')), cBox, addCounter));

    // calling
    const test = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('volume'), t('settings.test'));
    test.addEventListener('click', async () => {
      await unlockAudio();
      const fake = { no: '012', n: 12, cat: draft.categories[0]?.id, counter: draft.counters[0]?.id || '' };
      const fakeState = { settings: draft };
      if (draft.chime) await chime();
      if (draft.voice) speak(announcement(fake, fakeState), lang);
    });
    form.append(
      h(
        'fieldset',
        { class: 'card' },
        h('legend', null, t('settings.calling')),
        tog('voice', 'settings.voice', 'settings.voiceHint'),
        tog('chime', 'settings.chime'),
        field(t('settings.nearAlert'), inp('nearAlert', { type: 'number', min: 0, max: 20, inputmode: 'numeric' }), t('settings.nearAlertHint')),
        test,
      ),
    );

    const save = h('button', { type: 'submit', class: 'btn btn-primary btn-lg' }, icon('check'), t('common.save'));
    form.append(h('div', { class: 'save-bar' }, save));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      // Send only the fields edited here, so changes made meanwhile on other
      // devices (or via the open/closed switch) are not reverted.
      const patch = {};
      for (const k of Object.keys(draft)) if (JSON.stringify(draft[k]) !== JSON.stringify(snapshot[k])) patch[k] = draft[k];
      save.disabled = true;
      try {
        if (Object.keys(patch).length) await store.op({ type: 'settings', patch });
        settingsDirty = false;
        toast(t('common.saved'), 'ok');
        render(true);
      } catch (err) {
        toast(errMsg(err), 'error');
      } finally {
        save.disabled = false;
      }
    });

    panel.append(form, cloudCard(), dataCard());
  }

  function rowTools(list, i, rerender, canDelete) {
    const mk = (ic, label, fn, disabled) => {
      const b = h('button', { type: 'button', class: 'btn btn-ghost btn-icon btn-sm', 'aria-label': label, title: label, disabled }, icon(ic));
      b.addEventListener('click', () => {
        fn();
        settingsDirty = true;
        rerender();
      });
      return b;
    };
    return h(
      'div',
      { class: 'edit-tools' },
      mk('up', t('settings.up'), () => ([list[i - 1], list[i]] = [list[i], list[i - 1]]), i === 0),
      mk('down', t('settings.down'), () => ([list[i + 1], list[i]] = [list[i], list[i + 1]]), i === list.length - 1),
      mk('trash', t('settings.remove'), () => list.splice(i, 1), !canDelete),
    );
  }

  // ---------- multi-device (cloud) ----------
  function cloudCard() {
    const card = h('section', { class: 'card', 'aria-labelledby': 'h-cloud' }, h('h2', { id: 'h-cloud', class: 'card-title' }, icon('cloud'), t('cloud.title')));
    if (store.mode === 'local') {
      const start = h('button', { type: 'button', class: 'btn btn-primary' }, icon('cloud'), t('cloud.start'));
      start.addEventListener('click', async () => {
        if (!(await confirmDialog(t('cloud.start'), t('cloud.startConfirm'), t('cloud.startOk'), t('common.cancel')))) return;
        start.disabled = true;
        try {
          const { room, key, kioskKey } = await createRoom(store.state);
          setConn({ mode: 'cloud', room, key, kioskKey });
          toast(t('cloud.started'), 'ok');
          dispatchEvent(new HashChangeEvent('hashchange'));
        } catch (e) {
          toast(errMsg(e), 'error');
          start.disabled = false;
        }
      });
      card.append(h('p', null, t('cloud.localBody')), h('ul', { class: 'checks' }, ['cloud.p1', 'cloud.p2', 'cloud.p3'].map((k) => h('li', null, icon('check'), t(k)))), start);
      return card;
    }
    const room = store.room;
    const key = store.key;
    const own = getConn();
    const kioskKey = own.mode === 'cloud' && own.room === room ? own.kioskKey : '';
    const links = [
      ['staff', { room, key }, 'cloud.linkStaff', 'cloud.linkStaffHint', true],
      kioskKey ? ['kiosk', { room, key: kioskKey }, 'cloud.linkKiosk', 'cloud.linkKioskHint', true] : null,
      ['display', { room }, 'cloud.linkDisplay', 'cloud.linkDisplayHint', false],
      ['status', { room }, 'cloud.linkStatus', 'cloud.linkStatusHint', false],
    ];
    card.append(
      h('p', null, t('cloud.onBody'), ' ', h('code', null, room)),
      h(
        'ul',
        { class: 'share-list' },
        links.filter(Boolean).map(([view, params, labelKey, hintKey, secret]) => {
          const url = shareUrl(view, params);
          const copy = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('copy'), t('common.copy'));
          copy.addEventListener('click', async () => toast((await copyText(url)) ? t('common.copied') : url, 'ok'));
          const qr = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('qr'), t('common.qr'));
          qr.addEventListener('click', () => showQr(t(labelKey), url, secret));
          return h(
            'li',
            { class: 'share-item' },
            h('div', null, h('strong', null, t(labelKey)), secret ? h('span', { class: 'chip chip-warn' }, icon('lock'), t('cloud.secret')) : null, h('p', { class: 'hint' }, t(hintKey))),
            h('div', { class: 'row gap' }, copy, qr),
          );
        }),
      ),
    );
    const leave = h('button', { type: 'button', class: 'btn btn-ghost' }, icon('device'), t('cloud.leave'));
    leave.addEventListener('click', async () => {
      if (!(await confirmDialog(t('cloud.leave'), t('cloud.leaveConfirm'), t('cloud.leave'), t('common.cancel')))) return;
      setConn({ mode: 'local' });
      dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const destroy = h('button', { type: 'button', class: 'btn btn-danger' }, icon('trash'), t('cloud.destroy'));
    destroy.addEventListener('click', async () => {
      if (!(await confirmDialog(t('cloud.destroy'), t('cloud.destroyConfirm'), t('cloud.destroy'), t('common.cancel'), true))) return;
      try {
        await store.op({ type: 'destroy' });
      } catch {
        /* the socket closes as the room disappears */
      }
      setConn({ mode: 'local' });
      toast(t('cloud.destroyed'), 'ok');
      dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const rotate = h('button', { type: 'button', class: 'btn btn-ghost' }, icon('refresh'), t('cloud.rotate'));
    rotate.addEventListener('click', async () => {
      if (!(await confirmDialog(t('cloud.rotate'), t('cloud.rotateConfirm'), t('cloud.rotate'), t('common.cancel'), true))) return;
      try {
        const r = await store.op({ type: 'rotate' });
        setConn({ mode: 'cloud', room, key: r.key, kioskKey: r.kioskKey });
        toast(t('cloud.rotated'), 'ok');
        dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (e) {
        toast(errMsg(e), 'error');
      }
    });
    if (!kioskKey) card.append(h('p', { class: 'notice notice-warn' }, icon('info'), t('cloud.needRotate')));
    card.append(h('div', { class: 'row gap wrap' }, rotate, leave, destroy));
    return card;
  }

  async function showQr(title, url, secret) {
    const { qrSvg } = await import('../qr.js');
    await dialog({
      title,
      body: h('div', { class: 'qr-box' }, qrSvg(url, title), h('p', { class: 'url' }, url), secret ? h('p', { class: 'notice notice-warn' }, icon('lock'), t('cloud.secretHint')) : null),
      actions: [{ label: t('common.close'), value: 'cancel', class: 'btn-primary' }],
    });
  }

  // ---------- data ----------
  function dataCard() {
    const st = store.state;
    const backup = h('button', { type: 'button', class: 'btn btn-ghost' }, icon('download'), t('data.backup'));
    backup.addEventListener('click', () => download(`machiban-backup-${st.day}.json`, JSON.stringify(store.state, null, 2), 'application/json'));
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'restore-file' });
    const restoreLabel = h('label', { for: 'restore-file', class: 'btn btn-ghost' }, icon('upload'), t('data.restore'));
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f || f.size > 5_000_000) return;
      let raw;
      try {
        raw = JSON.parse(await f.text());
      } catch {
        return toast(t('data.badFile'), 'error');
      }
      if (!raw || typeof raw !== 'object' || !raw.settings) return toast(t('data.badFile'), 'error');
      if (!(await confirmDialog(t('data.restore'), t(store.mode === 'local' ? 'data.restoreConfirm' : 'data.restoreCloud'), t('data.restore'), t('common.cancel'), true))) return;
      try {
        if (store.mode === 'local') store.restore(raw);
        else await store.op({ type: 'settings', patch: raw.settings });
        toast(t('common.saved'), 'ok');
        render(true);
      } catch (e) {
        toast(errMsg(e), 'error');
      }
    });
    const reset = h('button', { type: 'button', class: 'btn btn-danger' }, icon('trash'), t('data.reset'));
    reset.addEventListener('click', async () => {
      if (!(await confirmDialog(t('data.reset'), t('data.resetConfirm'), t('data.reset'), t('common.cancel'), true))) return;
      try {
        await store.op({ type: 'reset' });
        toast(t('data.resetDone'), 'ok');
      } catch (e) {
        toast(errMsg(e), 'error');
      }
    });
    const presetSel = h('select', { id: 'preset-sel' }, PRESET_IDS.map((p) => h('option', { value: p, selected: p === st.settings.preset }, t('preset.' + p))));
    const presetBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, icon('refresh'), t('data.applyPreset'));
    presetBtn.addEventListener('click', async () => {
      if (!(await confirmDialog(t('data.applyPreset'), t('data.presetConfirm'), t('data.applyPreset'), t('common.cancel'), true))) return;
      try {
        await store.op({ type: 'preset', preset: presetSel.value });
        settingsDirty = false;
        toast(t('common.saved'), 'ok');
        render(true);
      } catch (e) {
        toast(errMsg(e), 'error');
      }
    });
    return h(
      'section',
      { class: 'card', 'aria-labelledby': 'h-data' },
      h('h2', { id: 'h-data', class: 'card-title' }, icon('database'), t('data.title')),
      h('div', { class: 'row gap wrap' }, backup, file, restoreLabel),
      h('div', { class: 'row gap wrap end-align' }, field(t('data.preset'), presetSel), presetBtn),
      h('div', { class: 'row gap wrap' }, reset),
      h('p', { class: 'hint' }, store.mode === 'local' ? t('data.localNote') : t('data.cloudNote')),
    );
  }

  root.append(section);
  const off = store.on(() => render(false));
  const offTick = store.onTick(() => {
    if (!section.contains(document.activeElement)) render(false);
  });
  render(true);
  const beforeUnload = (e) => {
    if (settingsDirty) e.preventDefault();
  };
  addEventListener('beforeunload', beforeUnload);
  const cleanup = () => {
    off();
    offTick();
    removeEventListener('beforeunload', beforeUnload);
  };
  cleanup.canLeave = () => !settingsDirty || confirm(t('settings.unsaved'));
  return cleanup;
}

const TAB_ICONS = { queue: 'users', history: 'clock', stats: 'chart', settings: 'settings' };
