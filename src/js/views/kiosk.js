import { h, icon, clear, keepAwake, confirmDialog, toast } from '../dom.js';
import { t, L, lang, fmtTime, fmtWait, langHref } from '../i18n.js';
import { waitingList, aheadOf, estimateMin, categoryEstimateMin, LANGS } from '../core.js';
import { storeTitle, catName, errMsg, connProblem, loadingView, noAccess, shareUrl } from './common.js';
import { unlockAudio } from '../sound.js';

const LANG_NAMES = { ja: '日本語', en: 'English', zh: '中文', ko: '한국어', vi: 'Tiếng Việt' };
const IDLE_MS = 60000;
const DONE_MS = 30000;

export default function mount(root, ctx) {
  const { store } = ctx;
  let step = 'start';
  let pick = { cat: '', party: 1, name: '' };
  let issued = null;
  let idleTimer = 0;
  let doneTimer = 0;
  let countdown = 0;
  let doneDeadline = 0;

  const clock = h('time', { class: 'kiosk-clock' });
  const title = h('h1', { class: 'kiosk-store' });
  const notice = h('p', { class: 'kiosk-notice', hidden: true });
  const body = h('div', { class: 'kiosk-body', 'aria-live': 'polite' });
  const problem = h('div', { class: 'problem-slot' });
  const exitBtn = h('button', { type: 'button', class: 'kiosk-exit', 'aria-label': t('kiosk.exit'), title: t('kiosk.exitHint') }, icon('logout'));
  const fsBtn = h('button', { type: 'button', class: 'kiosk-exit', 'aria-label': t('fs.enter'), title: t('fs.enter') }, icon('expand'));
  fsBtn.addEventListener('click', () => ctx.enterFullscreen());
  if (!document.fullscreenEnabled) fsBtn.hidden = true;

  const langs = h(
    'nav',
    { class: 'kiosk-langs', 'aria-label': t('lang.label') },
    LANGS.map((l) => h('a', { href: langHref(l) + location.hash, hreflang: l, lang: l, class: l === lang ? 'is-current' : '', 'aria-current': l === lang ? 'true' : null }, LANG_NAMES[l])),
  );

  const section = h(
    'section',
    { class: 'kiosk' },
    h('header', { class: 'kiosk-head' }, h('div', null, title, clock), h('div', { class: 'row gap' }, fsBtn, exitBtn)),
    notice,
    problem,
    body,
    h('footer', { class: 'kiosk-foot' }, langs),
  );

  // Long-press (1.2 s) to leave kiosk mode so customers do not exit by accident.
  let pressTimer = 0;
  const leave = () => ctx.go('staff');
  exitBtn.addEventListener('pointerdown', () => {
    pressTimer = setTimeout(leave, 1200);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => exitBtn.addEventListener(ev, () => clearTimeout(pressTimer)));
  exitBtn.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (await confirmDialog(t('kiosk.exit'), t('kiosk.exitConfirm'), t('kiosk.exit'), t('common.cancel'))) leave();
  });

  function tickClock() {
    clock.textContent = fmtTime(Date.now());
    clock.dateTime = new Date().toISOString();
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    if (step !== 'start' && step !== 'done') idleTimer = setTimeout(restart, IDLE_MS);
  }

  function restart() {
    step = 'start';
    pick = { cat: '', party: 1, name: '' };
    issued = null;
    clearTimeout(doneTimer);
    clearInterval(countdown);
    render();
  }

  function openCats() {
    return store.state.settings.categories.filter((c) => !c.paused);
  }

  function next(from) {
    const s = store.state.settings;
    const order = ['cat', 'party', 'name'];
    for (let i = order.indexOf(from) + 1; i < order.length; i++) {
      const st = order[i];
      if (st === 'party' && s.askParty) return (step = 'party');
      if (st === 'name' && s.askName) return (step = 'name');
    }
    return issue();
  }

  async function issue() {
    step = 'issuing';
    render();
    try {
      const r = await store.op({ type: 'issue', cat: pick.cat, party: pick.party, name: pick.name, src: 'kiosk' });
      issued = r.ticket;
      step = 'done';
      clearTimeout(doneTimer);
      doneDeadline = Date.now() + DONE_MS;
      doneTimer = setTimeout(restart, DONE_MS);
    } catch (e) {
      toast(errMsg(e), 'error', 5000);
      step = 'start';
    }
    render();
  }

  function stepHeader(text, back) {
    const els = [h('h2', { class: 'kiosk-q' }, text)];
    if (back) {
      const b = h('button', { type: 'button', class: 'btn btn-ghost kiosk-back' }, icon('back'), t('common.back'));
      b.addEventListener('click', () => {
        step = back;
        render();
      });
      els.unshift(b);
    }
    return h('div', { class: 'kiosk-step-head' }, els);
  }

  function render() {
    tickClock();
    const st = store.state;
    clear(problem);
    if (!st) {
      clear(body).append(connProblem(store) || loadingView());
      return;
    }
    if (store.mode === 'cloud' && !store.isAdmin) {
      root.replaceChildren(noAccess());
      return;
    }
    const s = st.settings;
    title.textContent = storeTitle(st);
    notice.textContent = s.notice;
    notice.hidden = !s.notice;
    const p = connProblem(store);
    if (p) problem.append(p);
    clear(body);
    resetIdle();

    if (step === 'issuing') return body.append(loadingView());
    if (step === 'done' && issued) return body.append(doneView());

    if (!s.open || !openCats().length) {
      step = 'start';
      return body.append(h('div', { class: 'kiosk-closed' }, icon('moon', 'i i-xl'), h('h2', null, t('kiosk.closed')), h('p', null, t('kiosk.closedBody'))));
    }

    if (step === 'start') {
      const cats = openCats();
      const total = waitingList(st).length;
      const startBtn = h('button', { type: 'button', class: 'kiosk-start' }, icon('ticket', 'i i-xl'), h('span', { class: 'kiosk-start-label' }, t('kiosk.take')), h('span', { class: 'kiosk-start-sub' }, t('kiosk.waitingNow', { n: total })));
      startBtn.addEventListener('click', () => {
        unlockAudio();
        if (cats.length === 1) {
          pick.cat = cats[0].id;
          next('cat');
        } else step = 'cat';
        render();
      });
      return body.append(startBtn);
    }

    if (step === 'cat') {
      const grid = h('div', { class: 'kiosk-grid' });
      for (const c of openCats()) {
        const n = waitingList(st, c.id).length;
        const b = h(
          'button',
          { type: 'button', class: 'kiosk-choice' },
          h('span', { class: 'kc-title' }, c.prefix ? h('span', { class: 'prefix' }, c.prefix) : null, L(c.name)),
          h('span', { class: 'kc-sub' }, t('kiosk.catWait', { n, w: fmtWait(categoryEstimateMin(st, c.id)) })),
        );
        b.addEventListener('click', () => {
          pick.cat = c.id;
          next('cat');
          render();
        });
        grid.append(b);
      }
      return body.append(stepHeader(t(s.preset === 'restaurant' ? 'kiosk.qSeat' : 'kiosk.qCat'), null), grid);
    }

    if (step === 'party') {
      const grid = h('div', { class: 'kiosk-grid kiosk-party' });
      const max = Math.min(s.maxParty, 20);
      for (let n = 1; n <= max; n++) {
        const b = h('button', { type: 'button', class: 'kiosk-choice kc-num', 'aria-label': t('staff.partyN', { n }) }, h('span', { class: 'kc-big' }, String(n)), h('span', { class: 'kc-sub' }, t('kiosk.people')));
        b.addEventListener('click', () => {
          pick.party = n;
          next('party');
          render();
        });
        grid.append(b);
      }
      const back = openCats().length > 1 ? 'cat' : 'start';
      return body.append(stepHeader(t('kiosk.qParty'), back), grid);
    }

    if (step === 'name') {
      const input = h('input', { type: 'text', id: 'kiosk-name', maxlength: 40, autocomplete: 'off', enterkeyhint: 'done', class: 'kiosk-input' });
      input.value = pick.name;
      const form = h(
        'form',
        { class: 'kiosk-name' },
        h('label', { for: 'kiosk-name' }, t('kiosk.nameLabel')),
        input,
        h('p', { class: 'hint' }, t('kiosk.nameHint')),
        h('div', { class: 'row gap center' }, h('button', { type: 'button', class: 'btn btn-ghost btn-lg', value: 'skip' }, t('kiosk.skip')), h('button', { type: 'submit', class: 'btn btn-primary btn-lg' }, icon('ticket'), t('kiosk.issue'))),
      );
      form.querySelector('[value="skip"]').addEventListener('click', () => {
        pick.name = '';
        issue();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        pick.name = input.value;
        issue();
      });
      input.addEventListener('input', resetIdle);
      const back = s.askParty ? 'party' : openCats().length > 1 ? 'cat' : 'start';
      body.append(stepHeader(t('kiosk.qName'), back), form);
      setTimeout(() => input.focus(), 50);
    }
  }

  function doneView() {
    const st = store.state;
    const live = st.tickets.find((x) => x.no === issued.no && x.createdAt === issued.createdAt) || issued;
    const ahead = aheadOf(st, live);
    const est = estimateMin(st, live);
    const s = st.settings;
    const ticketUrl = store.mode === 'cloud' ? shareUrl('ticket', { room: store.room }, issued.id) : '';
    const qrSlot = h('div', { class: 'ticket-qr' });
    if (ticketUrl) {
      import('../qr.js').then(({ qrSvg }) => {
        qrSlot.append(qrSvg(ticketUrl, t('kiosk.qrLabel')), h('p', null, t('kiosk.qrHint')));
      });
    } else {
      qrSlot.append(h('p', { class: 'hint' }, icon('camera'), ' ', t('kiosk.photoHint')));
    }
    const printBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-lg' }, icon('print'), t('kiosk.print'));
    printBtn.addEventListener('click', () => print());
    const okBtn = h('button', { type: 'button', class: 'btn btn-primary btn-lg' }, icon('check'), t('kiosk.ok'));
    okBtn.addEventListener('click', restart);
    const cd = h('p', { class: 'hint center', 'aria-hidden': 'true' });
    const upd = () => (cd.textContent = t('kiosk.returnIn', { n: Math.max(0, Math.ceil((doneDeadline - Date.now()) / 1000)) }));
    clearInterval(countdown);
    countdown = setInterval(upd, 1000);
    upd();
    setTimeout(() => okBtn.focus(), 50);
    return h(
      'div',
      { class: 'kiosk-done' },
      h(
        'article',
        { class: 'ticket print-ticket', 'aria-labelledby': 'issued-no' },
        h('p', { class: 'ticket-store' }, storeTitle(st)),
        h('p', { class: 'ticket-label' }, t('ticket.yourNo')),
        h('p', { class: 'ticket-no', id: 'issued-no' }, issued.no),
        h('p', { class: 'ticket-meta' }, catName(st, issued.cat), s.askParty ? ' · ' + t('staff.partyN', { n: issued.party }) : '', ' · ', fmtTime(issued.createdAt)),
        h('dl', { class: 'ticket-stats' }, h('div', null, h('dt', null, t('ticket.ahead')), h('dd', null, t('ticket.groups', { n: ahead }))), h('div', null, h('dt', null, t('ticket.est')), h('dd', null, fmtWait(est)))),
        qrSlot,
      ),
      h('div', { class: 'row gap center no-print' }, printBtn, okBtn),
      cd,
    );
  }

  ['pointerdown', 'keydown'].forEach((ev) => section.addEventListener(ev, resetIdle));
  root.append(section);
  const off = store.on(() => {
    if (step === 'start' || !store.state) render();
  });
  const clockTimer = setInterval(tickClock, 10000);
  const release = keepAwake();
  render();
  return () => {
    off();
    release();
    clearInterval(clockTimer);
    clearTimeout(idleTimer);
    clearTimeout(doneTimer);
    clearInterval(countdown);
  };
}
