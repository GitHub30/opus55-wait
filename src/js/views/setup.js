import { h, icon, confirmDialog } from '../dom.js';
import { t } from '../i18n.js';
import { openStore, setConn, hasLocalState } from '../store.js';
import { PRESET_IDS } from '../core.js';

const ICONS = { restaurant: 'utensils', office: 'building', clinic: 'cross', general: 'ticket' };

export default function mount(root, { go, route }) {
  const existing = hasLocalState();
  let preset = 'restaurant';

  const cards = PRESET_IDS.map((id) => {
    const input = h('input', { type: 'radio', name: 'preset', value: id, class: 'sr-only', checked: id === preset });
    input.addEventListener('change', () => {
      preset = id;
      name.placeholder = t('setup.namePh.' + id);
    });
    return h(
      'label',
      { class: 'preset' },
      input,
      h('span', { class: 'preset-icon' }, icon(ICONS[id], 'i i-lg')),
      h('span', { class: 'preset-title' }, t('preset.' + id)),
      h('span', { class: 'preset-desc' }, t('preset.' + id + '.desc')),
    );
  });

  const name = h('input', { type: 'text', id: 'setup-name', maxlength: 40, autocomplete: 'organization', placeholder: t('setup.namePh.restaurant'), 'aria-describedby': 'setup-name-hint' });

  const form = h(
    'form',
    { class: 'setup card' },
    h('fieldset', { class: 'presets' }, h('legend', null, t('setup.choose')), cards),
    h('div', { class: 'field' }, h('label', { for: 'setup-name' }, t('setup.name')), name, h('p', { class: 'hint', id: 'setup-name-hint' }, t('setup.nameHint'))),
    existing ? h('p', { class: 'notice notice-warn' }, icon('alert'), t('setup.overwrite')) : null,
    h(
      'div',
      { class: 'row gap end' },
      existing ? h('a', { class: 'btn btn-ghost', href: '#/staff' }, t('setup.keep')) : null,
      h('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, icon('check'), t('setup.start')),
    ),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (existing && !(await confirmDialog(t('setup.overwriteTitle'), t('setup.overwrite'), t('setup.start'), t('common.cancel'), true))) return;
    setConn({ mode: 'local' });
    let tz = 'Asia/Tokyo';
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz;
    } catch {
      /* default */
    }
    openStore({ mode: 'local' }).init(preset, { storeName: name.value.trim(), tz });
    const next = ['kiosk', 'display', 'status'].includes(route.params.next) ? route.params.next : 'staff';
    go(next);
  });

  root.append(
    h(
      'section',
      { class: 'page narrow' },
      h('h1', { class: 'page-title' }, t('setup.title')),
      h('p', { class: 'lead' }, t('setup.lead')),
      form,
      h('p', { class: 'hint center' }, icon('link'), ' ', t('setup.joinHint')),
    ),
  );
}
