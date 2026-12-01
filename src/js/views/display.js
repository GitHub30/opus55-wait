import { h, icon, clear, keepAwake } from '../dom.js';
import { t, L, lang, fmtTime, fmtDate, fmtWait } from '../i18n.js';
import { waitingList, calledList, categoryEstimateMin } from '../core.js';
import { storeTitle, counterName, catName, connProblem, loadingView, shareUrl, announcement } from './common.js';
import { chime, speak, unlockAudio, audioReady } from '../sound.js';

const NEW_MS = 15000;

export default function mount(root, ctx) {
  const { store } = ctx;
  const seen = new Map();
  let primed = false;
  const queue = [];
  let speaking = false;
  let alive = true;

  const title = h('h1', { class: 'disp-store' });
  const clock = h('time', { class: 'disp-clock' });
  const date = h('p', { class: 'disp-date' });
  const calledBox = h('div', { class: 'disp-called-grid' });
  const waitingBox = h('div', { class: 'disp-wait' });
  const notice = h('p', { class: 'disp-notice' });
  const qrSlot = h('div', { class: 'disp-qr' });
  const live = h('p', { class: 'sr-only', 'aria-live': 'assertive' });
  const problem = h('div', { class: 'problem-slot' });
  const popup = h('div', { class: 'disp-popup', hidden: true, 'aria-hidden': 'true' });
  const soundBtn = h('button', { type: 'button', class: 'disp-sound', hidden: true }, icon('volume'), h('span', null, t('display.enableSound')));
  soundBtn.addEventListener('click', async () => {
    await unlockAudio();
    updateSoundBtn();
  });
  const fsBtn = h('button', { type: 'button', class: 'kiosk-exit', 'aria-label': t('fs.enter'), title: t('fs.enter') }, icon('expand'));
  fsBtn.addEventListener('click', () => ctx.enterFullscreen());
  if (!document.fullscreenEnabled) fsBtn.hidden = true;
  const backLink = h('a', { class: 'kiosk-exit', href: '#/', 'aria-label': t('common.home'), title: t('common.home') }, icon('logout'));

  const section = h(
    'section',
    { class: 'display' },
    h('header', { class: 'disp-head' }, h('div', null, title, date), h('div', { class: 'row gap' }, clock, fsBtn, backLink)),
    problem,
    h(
      'div',
      { class: 'disp-main' },
      h('section', { class: 'disp-called', 'aria-labelledby': 'disp-called-h' }, h('h2', { id: 'disp-called-h' }, icon('bell'), t('display.calling')), calledBox),
      h('section', { class: 'disp-waiting', 'aria-labelledby': 'disp-wait-h' }, h('h2', { id: 'disp-wait-h' }, icon('users'), t('display.waiting')), waitingBox),
    ),
    h('footer', { class: 'disp-foot' }, notice, qrSlot),
    live,
    popup,
    soundBtn,
  );

  function updateSoundBtn() {
    const s = store.state?.settings;
    soundBtn.hidden = !s || (!s.voice && !s.chime) || audioReady();
  }

  function tick() {
    const now = Date.now();
    clock.textContent = fmtTime(now);
    clock.dateTime = new Date(now).toISOString();
    date.textContent = fmtDate(now);
  }

  let qrFor = '';
  function renderQr() {
    const want = store.mode === 'cloud' ? shareUrl('status', { room: store.room }) : '';
    if (want === qrFor) return;
    qrFor = want;
    clear(qrSlot);
    if (!want) return;
    import('../qr.js').then(({ qrSvg }) => qrSlot.append(qrSvg(want, t('display.qrLabel')), h('p', null, t('display.qrHint'))));
  }

  function render() {
    tick();
    clear(problem);
    const st = store.state;
    if (!st) {
      clear(calledBox).append(connProblem(store) || loadingView());
      return;
    }
    const p = connProblem(store);
    if (p) problem.append(p);
    const s = st.settings;
    title.textContent = storeTitle(st);
    notice.textContent = s.open ? s.notice : [t('kiosk.closed'), s.notice].filter(Boolean).join(' · ');
    notice.hidden = !notice.textContent;
    updateSoundBtn();
    renderQr();

    const now = Date.now();
    const called = calledList(st).slice(0, 8);
    clear(calledBox);
    if (!called.length) calledBox.append(h('p', { class: 'disp-empty' }, t('display.none')));
    for (const x of called) {
      const isNew = now - x.callAt < NEW_MS;
      calledBox.append(
        h(
          'div',
          { class: 'disp-tile' + (isNew ? ' is-new' : '') },
          h('span', { class: 'disp-no' }, x.no),
          h('span', { class: 'disp-where' }, counterName(st, x.counter) || catName(st, x.cat)),
        ),
      );
    }

    clear(waitingBox);
    const cats = s.categories.filter((c) => !c.flex || waitingList(st).some((x) => x.cat === c.id));
    for (const c of cats) {
      const list = st.tickets.filter((x) => x.status === 'waiting' && x.cat === c.id).sort((a, b) => a.createdAt - b.createdAt);
      waitingBox.append(
        h(
          'article',
          { class: 'disp-cat' },
          h(
            'div',
            { class: 'disp-cat-head' },
            h('h3', null, L(c.name)),
            h('p', null, h('strong', null, t('display.groups', { n: list.length })), c.flex ? null : ' · ' + t('staff.est', { w: fmtWait(categoryEstimateMin(st, c.id)) })),
          ),
          list.length ? h('ol', { class: 'disp-next' }, list.slice(0, 10).map((x) => h('li', null, x.no))) : h('p', { class: 'disp-empty small' }, t('display.noWait')),
        ),
      );
    }

    // Detect new calls / recalls. Compare against the newest call in the data
    // (server time), not this device's clock, so a skewed clock can't mute calls.
    const all = calledList(st);
    const newest = all.reduce((m, x) => Math.max(m, x.callAt), 0);
    for (const x of all) {
      const k = x.no + '@' + x.createdAt;
      const prev = seen.get(k) || 0;
      if (primed && x.callAt > prev && newest - x.callAt < 60000) enqueue(x, st);
      seen.set(k, x.callAt);
    }
    primed = true;
  }

  function enqueue(x, st) {
    const text = announcement(x, st);
    live.textContent = text;
    queue.push({ x, text, s: st.settings, where: counterName(st, x.counter) });
    if (!speaking) drain();
  }

  async function drain() {
    speaking = true;
    while (queue.length && alive) {
      const { x, text, s, where } = queue.shift();
      showPopup(x.no, where);
      if (s.chime && alive) await chime();
      if (s.voice && alive) await speak(text, lang);
      await new Promise((r) => setTimeout(r, 1500));
    }
    popup.hidden = true;
    speaking = false;
  }

  function showPopup(no, where) {
    popup.replaceChildren(h('div', { class: 'disp-popup-card' }, h('p', { class: 'dp-label' }, t('display.nowCalling')), h('p', { class: 'dp-no' }, no), where ? h('p', { class: 'dp-where' }, icon('pin'), where) : null));
    popup.hidden = false;
    clearTimeout(showPopup.timer);
    showPopup.timer = setTimeout(() => {
      if (!speaking || !queue.length) popup.hidden = true;
    }, 7000);
  }

  root.append(section);
  const off = store.on(render);
  const timer = setInterval(() => {
    tick();
    // drop the "new" highlight once it is stale
    if (calledBox.querySelector('.is-new')) render();
  }, 5000);
  const release = keepAwake();
  render();
  return () => {
    alive = false;
    queue.length = 0;
    off();
    clearInterval(timer);
    release();
    clearTimeout(showPopup.timer);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  };
}
