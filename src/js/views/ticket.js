import { h, icon, clear, toast, confirmDialog } from '../dom.js';
import { t, lang, fmtTime, fmtWait } from '../i18n.js';
import { calledList } from '../core.js';
import { storeTitle, counterName, catName, connProblem, loadingView, errMsg, statusChip, preserveFocus } from './common.js';
import { rememberTicket, forgetTicket, storage } from '../store.js';
import { unlockAudio, audioReady, chime, alertBeep, vibrate, speak } from '../sound.js';

export default function mount(root, ctx) {
  const { store } = ctx;
  const id = ctx.route.arg;
  const box = h('section', { class: 'page narrow ticket-page' });
  const live = h('p', { class: 'sr-only', 'aria-live': 'assertive' });
  root.append(box, live);
  let remembered = false;
  let lastCallAt = storage.get('mb:lastAlert:' + id, 0);
  let nearNotified = storage.get('mb:near:' + id, false);
  let firstState = true;

  function notify(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    navigator.serviceWorker?.ready
      .then((reg) => reg.showNotification(title, { body, tag: 'machiban-' + id, renotify: true, requireInteraction: true, icon: document.querySelector('link[rel="icon"][sizes]')?.href }))
      .catch(() => {
        try {
          new Notification(title, { body, tag: 'machiban-' + id });
        } catch {
          /* unsupported */
        }
      });
  }

  function alertCalled(mine, st) {
    const where = counterName(st, mine.counter);
    const msg = where ? t('ticket.calledWhere', { where }) : t('ticket.calledMsg');
    live.textContent = `${t('ticket.calledTitle')} ${msg}`;
    vibrate([400, 150, 400, 150, 800]);
    if (audioReady()) {
      alertBeep();
      setTimeout(() => chime().then(() => speak(t('ticket.calledTitle') + ' ' + msg, lang)), 900);
    }
    notify(t('ticket.calledTitle') + ' ' + mine.no, msg);
  }

  function render() {
    preserveFocus(box, renderInner);
  }

  function renderInner() {
    const st = store.state;
    clear(box);
    const p = connProblem(store);
    if (!st) {
      box.append(p || loadingView());
      return;
    }
    if (p) box.append(p);
    const mine = store.mine;
    if (!mine) {
      box.append(
        h('h1', { class: 'page-title' }, t('ticket.notFound')),
        h('p', { class: 'lead' }, t('ticket.notFoundBody')),
        h('div', { class: 'row gap' }, h('a', { class: 'btn btn-primary', href: '#/' }, t('common.home'))),
      );
      forgetTicket(id);
      return;
    }
    if (!remembered) {
      remembered = true;
      rememberTicket({ id, room: store.mode === 'cloud' ? store.room : undefined, no: mine.no, store: storeTitle(st) });
    }

    // alerts (once per call; survives reloads)
    if (mine.status === 'called' && mine.callAt > lastCallAt) {
      lastCallAt = mine.callAt;
      storage.set('mb:lastAlert:' + id, lastCallAt);
      if (!firstState || Date.now() - mine.callAt < 120000) alertCalled(mine, st);
    }
    const near = st.settings.nearAlert;
    if (mine.status === 'waiting' && near > 0 && mine.ahead > 0 && mine.ahead <= near && !nearNotified) {
      nearNotified = true;
      storage.set('mb:near:' + id, true);
      if (!firstState) {
        vibrate([200, 100, 200]);
        notify(t('ticket.nearTitle'), t('ticket.nearBody', { n: mine.ahead }));
        live.textContent = t('ticket.nearBody', { n: mine.ahead });
      }
    }
    firstState = false;

    const where = counterName(st, mine.counter);
    const ticket = h(
      'article',
      { class: 'ticket ticket-live is-' + mine.status, 'aria-labelledby': 'my-no-label' },
      h('p', { class: 'ticket-store' }, storeTitle(st)),
      h('h1', { class: 'ticket-label', id: 'my-no-label' }, t('ticket.yourNo')),
      h('p', { class: 'ticket-no' }, mine.no),
      h('p', { class: 'ticket-meta' }, statusChip(mine.status), ' ', catName(st, mine.cat), st.settings.askParty ? ' · ' + t('staff.partyN', { n: mine.party }) : '', ' · ', t('ticket.issuedAt', { time: fmtTime(mine.createdAt) })),
    );

    if (mine.status === 'waiting') {
      const dots = h('div', { class: 'dots', 'aria-hidden': 'true' });
      for (let i = 0; i < Math.min(mine.ahead, 12); i++) dots.append(h('span', { class: 'dot' }));
      if (mine.ahead > 12) dots.append(h('span', { class: 'dot-more' }, '+' + (mine.ahead - 12)));
      dots.append(h('span', { class: 'dot dot-me' }, icon('user')));
      ticket.append(
        h('dl', { class: 'ticket-stats' }, h('div', null, h('dt', null, t('ticket.ahead')), h('dd', null, t('ticket.groups', { n: mine.ahead }))), h('div', null, h('dt', null, t('ticket.est')), h('dd', null, fmtWait(mine.est)))),
        dots,
      );
      if (near > 0 && mine.ahead <= near) ticket.append(h('p', { class: 'notice notice-accent' }, icon('bell'), mine.ahead === 0 ? t('ticket.next') : t('ticket.nearBody', { n: mine.ahead })));
    } else if (mine.status === 'called') {
      ticket.append(h('div', { class: 'called-banner', role: 'alert' }, icon('bell', 'i i-lg'), h('strong', null, t('ticket.calledTitle')), h('span', null, where ? t('ticket.calledWhere', { where }) : t('ticket.calledMsg'))));
    } else {
      ticket.append(h('p', { class: 'notice notice-info' }, icon('info'), t('ticket.final.' + mine.status)));
    }
    box.append(ticket);

    // now calling
    const called = calledList(st).slice(0, 6);
    box.append(
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'tk-now' },
        h('h2', { id: 'tk-now', class: 'card-title' }, icon('megaphone'), t('display.calling')),
        called.length ? h('ul', { class: 'now-list' }, called.map((x) => h('li', { class: 'now-item' + (x.no === mine.no ? ' is-me' : '') }, h('span', { class: 'now-no' }, x.no), h('span', { class: 'now-where' }, counterName(st, x.counter) || catName(st, x.cat))))) : h('p', { class: 'empty' }, t('display.none')),
      ),
    );

    // alerts & actions
    if (mine.status === 'waiting' || mine.status === 'called') {
      const tools = h('section', { class: 'card', 'aria-labelledby': 'tk-alerts' }, h('h2', { id: 'tk-alerts', class: 'card-title' }, icon('bell'), t('ticket.alerts')), h('p', { class: 'hint' }, t('ticket.keepOpen')));
      const row = h('div', { class: 'row gap wrap' });
      if ('Notification' in window && Notification.permission !== 'granted' && Notification.permission !== 'denied') {
        const nb = h('button', { type: 'button', class: 'btn btn-primary', 'data-k': 'notify' }, icon('bell'), t('ticket.enableNotify'));
        nb.addEventListener('click', async () => {
          await unlockAudio();
          const r = await Notification.requestPermission().catch(() => 'denied');
          toast(r === 'granted' ? t('ticket.notifyOn') : t('ticket.notifyOff'), r === 'granted' ? 'ok' : 'info');
          render();
        });
        row.append(nb);
      } else if ('Notification' in window && Notification.permission === 'granted') {
        row.append(h('span', { class: 'badge badge-ok' }, icon('check'), t('ticket.notifyOn')));
      }
      if (!audioReady()) {
        const sb = h('button', { type: 'button', class: 'btn btn-ghost', 'data-k': 'sound' }, icon('volume'), t('ticket.enableSound'));
        sb.addEventListener('click', async () => {
          await unlockAudio();
          chime();
          render();
        });
        row.append(sb);
      } else row.append(h('span', { class: 'badge badge-ok' }, icon('volume'), t('ticket.soundOn')));
      tools.append(row);
      box.append(tools);

      if (mine.status === 'waiting') {
        const cancel = h('button', { type: 'button', class: 'btn btn-ghost btn-danger-text', 'data-k': 'cancel' }, icon('x'), t('ticket.cancel'));
        cancel.addEventListener('click', async () => {
          if (!(await confirmDialog(t('ticket.cancel'), t('ticket.cancelConfirm', { no: mine.no }), t('ticket.cancel'), t('common.back'), true))) return;
          try {
            await store.op({ type: 'cancel', id });
            toast(t('ticket.cancelled'), 'ok');
          } catch (e) {
            toast(errMsg(e), 'error');
          }
        });
        box.append(h('div', { class: 'row center' }, cancel));
      }
    }
    if (store.mode === 'cloud') box.append(h('p', { class: 'center' }, h('a', { href: `#/status?room=${store.room}` }, icon('chart'), ' ', t('ticket.seeStatus'))));
  }

  const off = store.on(render);
  render();
  return off;
}
