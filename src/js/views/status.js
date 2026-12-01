import { h, icon, clear, toast, field } from '../dom.js';
import { t, L, fmtWait } from '../i18n.js';
import { calledList, waitingList, aheadOf, estimateMin, categoryEstimateMin } from '../core.js';
import { storeTitle, counterName, catName, connProblem, loadingView, errMsg, statusChip } from './common.js';
import { rememberTicket, myTickets } from '../store.js';

export default function mount(root, ctx) {
  const { store } = ctx;
  const head = h('div', { class: 'status-head' });
  const problem = h('div', { class: 'problem-slot' });
  const nowBox = h('section', { class: 'card', 'aria-labelledby': 'st-now' });
  const catsBox = h('div', { class: 'status-cats' });
  const lookupResult = h('div', { class: 'lookup-result', 'aria-live': 'polite' });
  const joinBox = h('div');
  const mineBox = h('div');
  let lookupValue = '';

  const input = h('input', { type: 'text', id: 'lookup', inputmode: 'text', autocomplete: 'off', maxlength: 8, placeholder: '012', class: 'lookup-input' });
  const lookup = h(
    'form',
    { class: 'card lookup', role: 'search', 'aria-labelledby': 'st-lookup' },
    h('h2', { id: 'st-lookup', class: 'card-title' }, icon('search'), t('status.lookup')),
    h('div', { class: 'row gap' }, h('label', { for: 'lookup', class: 'sr-only' }, t('status.lookupLabel')), input, h('button', { type: 'submit', class: 'btn btn-primary' }, t('status.check'))),
    lookupResult,
  );
  lookup.addEventListener('submit', (e) => {
    e.preventDefault();
    lookupValue = input.value;
    renderLookup();
  });

  root.append(h('section', { class: 'page status' }, head, problem, nowBox, catsBox, lookup, joinBox, mineBox));

  // Live region: only touch it when the message actually changes.
  let lookupShown = '';
  function setLookup(node) {
    const text = node ? node.textContent : '';
    if (text === lookupShown) return;
    lookupShown = text;
    clear(lookupResult);
    if (node) lookupResult.append(node);
  }

  function renderLookup() {
    const q = lookupValue.trim().toUpperCase().replace(/\s|-/g, '');
    if (!q || !store.state) return setLookup(null);
    const st = store.state;
    const norm = (no) => no.toUpperCase();
    const padded = /^\d+$/.test(q) ? q.padStart(3, '0') : q.replace(/^([A-Z]+)(\d+)$/, (m, a, d) => a + d.padStart(3, '0'));
    const x = st.tickets.find((tk) => norm(tk.no) === padded);
    if (!x) return setLookup(h('p', { class: 'notice' }, icon('info'), t('status.notFound', { no: q })));
    const where = counterName(st, x.counter);
    let msg;
    if (x.status === 'waiting') msg = t('status.waitingMsg', { no: x.no, n: aheadOf(st, x), w: fmtWait(estimateMin(st, x)) });
    else if (x.status === 'called') msg = where ? t('status.calledAt', { no: x.no, where }) : t('status.calledMsg', { no: x.no });
    else msg = t('status.finishedMsg', { no: x.no });
    setLookup(h('p', { class: 'notice ' + (x.status === 'called' ? 'notice-accent' : 'notice-info') }, statusChip(x.status), ' ', msg));
  }

  function render() {
    const st = store.state;
    clear(problem);
    if (!st) {
      clear(nowBox).append(connProblem(store) || loadingView());
      return;
    }
    const p = connProblem(store);
    if (p) problem.append(p);
    const s = st.settings;
    clear(head).append(
      ...[
        h('p', { class: 'eyebrow' }, t('title.status')),
        h('h1', { class: 'page-title' }, storeTitle(st)),
        s.notice ? h('p', { class: 'notice notice-info' }, icon('info'), s.notice) : null,
        !s.open ? h('p', { class: 'notice notice-warn' }, icon('moon'), t('kiosk.closed')) : null,
      ].filter(Boolean),
    );

    const called = calledList(st).slice(0, 12);
    clear(nowBox).append(
      h('h2', { id: 'st-now', class: 'card-title' }, icon('bell'), t('display.calling')),
      called.length
        ? h('ul', { class: 'now-list' }, called.map((x) => h('li', { class: 'now-item' }, h('span', { class: 'now-no' }, x.no), h('span', { class: 'now-where' }, counterName(st, x.counter) || catName(st, x.cat)))))
        : h('p', { class: 'empty' }, t('display.none')),
    );

    clear(catsBox).append(
      ...s.categories
        .filter((c) => !c.flex)
        .map((c) =>
          h(
            'article',
            { class: 'card stat-card' },
            h('h2', { class: 'stat-cat' }, L(c.name)),
            h('p', { class: 'stat-big' }, t('display.groups', { n: waitingList(st, c.id).length })),
            h('p', { class: 'muted' }, t('staff.est', { w: fmtWait(categoryEstimateMin(st, c.id)) })),
          ),
        ),
    );

    renderLookup();
    renderJoin();
    renderMine();
  }

  let joinRendered = false;
  function renderJoin() {
    const s = store.state.settings;
    const can = store.mode === 'cloud' && s.remoteJoin && s.open;
    if (!can) {
      joinRendered = false;
      return clear(joinBox);
    }
    if (joinRendered) return;
    joinRendered = true;
    const cats = s.categories.filter((c) => !c.paused);
    const cat = h('select', { required: true }, cats.map((c) => h('option', { value: c.id }, L(c.name))));
    const party = h('input', { type: 'number', min: 1, max: s.maxParty, value: 2, inputmode: 'numeric', required: true });
    const name = h('input', { type: 'text', maxlength: 40, autocomplete: 'nickname' });
    const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-lg' }, icon('ticket'), t('status.join'));
    const form = h(
      'form',
      { class: 'card join', 'aria-labelledby': 'st-join' },
      h('h2', { id: 'st-join', class: 'card-title' }, icon('phone'), t('status.joinTitle')),
      h('p', { class: 'hint' }, t('status.joinHint')),
      field(t('col.cat'), cat),
      s.askParty ? field(t('col.party'), party) : null,
      s.askName ? field(t('field.name'), name, t('kiosk.nameHint')) : null,
      submit,
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        const r = await store.op({ type: 'issue', cat: cat.value, party: Number(party.value) || 1, name: name.value, src: 'remote' });
        const tk = r.ticket;
        rememberTicket({ id: tk.id, room: store.room, no: tk.no, store: storeTitle(store.state) });
        ctx.go('ticket', tk.id, { room: store.room });
      } catch (err) {
        toast(errMsg(err), 'error', 5000);
        submit.disabled = false;
      }
    });
    clear(joinBox).append(form);
  }

  function renderMine() {
    const room = store.mode === 'cloud' ? store.room : undefined;
    const list = myTickets().filter((x) => x.room === room);
    clear(mineBox);
    if (!list.length) return;
    mineBox.append(
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'st-mine' },
        h('h2', { id: 'st-mine', class: 'card-title' }, icon('ticket'), t('my.title')),
        h(
          'ul',
          { class: 'mt-list' },
          list.map((x) => h('li', null, h('a', { class: 'mt-item', href: `#/ticket/${encodeURIComponent(x.id)}${room ? '?room=' + room : ''}` }, h('span', { class: 'mt-no' }, x.no), h('span', { class: 'mt-store' }, x.store)))),
        ),
      ),
    );
  }

  const off = store.on(render);
  render();
  return off;
}
