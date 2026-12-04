/** Settings sheet body. Controls are native buttons; changes apply immediately. */

import { BRAND, t } from '../i18n/index.js';
import { createElement } from './icons.js';

const THEMES = [
  ['system', 'settings.themeSystem'],
  ['light', 'settings.themeLight'],
  ['dark', 'settings.themeDark'],
];
const SIZES = [
  ['s', 'settings.sizeSmall'],
  ['m', 'settings.sizeMedium'],
  ['l', 'settings.sizeLarge'],
];
const MOTIONS = [
  ['system', 'settings.motionSystem'],
  ['on', 'settings.motionOn'],
  ['off', 'settings.motionOff'],
];

export function createSettingsView({ mount, onChange, onResetStats }) {
  const segmentedButtons = [];
  const toggles = new Map();

  const section = (titleKey) =>
    createElement('h3', { class: 'sheet__section-title', text: t(titleKey) });

  function segmented(key, options, labelKey, helperKey) {
    const group = createElement('div', {
      class: 'segmented',
      role: 'group',
      'aria-label': t(labelKey),
    });
    for (const [value, textKey] of options) {
      const nameKeys = {
        s: 'settings.sizeSmallName',
        m: 'settings.sizeMediumName',
        l: 'settings.sizeLargeName',
      };
      const attrs = {
        type: 'button',
        class: 'segmented__button',
        text: t(textKey),
        'data-setting': key,
        'data-value': value,
      };
      if (key === 'digitSize') attrs['aria-label'] = t(nameKeys[value]);
      const button = createElement('button', attrs);
      button.addEventListener('click', () => onChange?.(key, value));
      group.append(button);
      segmentedButtons.push(button);
    }
    return createElement('div', { class: 'setting__control' }, [group]);
  }

  function row(labelKey, control, helperKey, id) {
    return createElement('div', { class: 'setting' }, [
      createElement('div', { class: 'setting__text' }, [
        createElement('span', { class: 'setting__label', id, text: t(labelKey) }),
        helperKey ? createElement('span', { class: 'setting__helper', text: t(helperKey) }) : null,
      ]),
      control,
    ]);
  }

  function toggle(key, labelKey) {
    const track = createElement('span', { class: 'toggle__track', 'aria-hidden': 'true' }, [
      createElement('span', { class: 'toggle__knob' }),
    ]);
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'toggle',
        role: 'switch',
        'aria-checked': 'false',
        'aria-label': t(labelKey),
        'data-setting': key,
      },
      [track],
    );
    button.addEventListener('click', () => {
      const pressed = button.getAttribute('aria-checked') === 'true';
      onChange?.(key, !pressed);
    });
    toggles.set(key, button);
    return createElement('div', { class: 'setting__control' }, [button]);
  }

  const storageLine = createElement('p', { class: 'sheet__note sheet__note--warning', hidden: true });

  const resetButton = createElement('button', {
    type: 'button',
    class: 'btn btn--ghost settings__reset',
    text: t('settings.resetStatistics'),
  });
  resetButton.addEventListener('click', () => onResetStats?.());

  const version = BRAND.version;
  const build = document.querySelector('meta[name="app-build"]')?.getAttribute('content') || '';
  const versionText = build && build !== '__BUILD_ID__' ? `${version}+${build}` : version;

  const body = createElement('div', { class: 'settings' }, [
    section('settings.appearance'),
    row('settings.theme', segmented('theme', THEMES, 'settings.theme', 'settings.themeHelper'), 'settings.themeHelper', 'setting-theme'),
    row(
      'settings.digitSize',
      segmented('digitSize', SIZES, 'settings.digitSize', null),
      'settings.sizeHelper',
      'setting-size',
    ),
    row('settings.highlightConflicts', toggle('highlightConflicts', 'settings.highlightConflicts'), null, 'setting-conflicts'),
    row('settings.highlightSame', toggle('highlightSameDigits', 'settings.highlightSame'), null, 'setting-same'),
    row(
      'settings.reduceMotion',
      segmented('reduceMotion', MOTIONS, 'settings.reduceMotion', null),
      null,
      'setting-motion',
    ),
    row('settings.timer', toggle('timer', 'settings.timer'), 'settings.timerHelper', 'setting-timer'),
    section('settings.sound'),
    row('settings.sound', toggle('sound', 'settings.sound'), 'settings.soundHelper', 'setting-sound'),
    row(
      'settings.ambient',
      toggle('ambient', 'settings.ambient'),
      'settings.ambientHelper',
      'setting-ambient',
    ),
    section('settings.data'),
    createElement('p', { class: 'sheet__note', text: t('settings.dataLine') }),
    storageLine,
    resetButton,
    section('settings.about'),
    createElement('p', { class: 'sheet__note', text: t('settings.aboutLine') }),
    createElement('p', { class: 'sheet__note sheet__note--meta' }, [
      createElement('a', {
        class: 'sheet__link',
        href: BRAND.privacyUrl,
        text: t('settings.privacy'),
      }),
    ]),
    createElement('p', {
      class: 'sheet__note sheet__note--meta',
      text: t('settings.musicCredit'),
    }),
    createElement('p', { class: 'sheet__note sheet__note--meta', text: t('settings.noAccount') }),
    createElement('p', { class: 'sheet__note sheet__note--meta', text: t('settings.offline') }),
    createElement('p', {
      class: 'sheet__note sheet__note--meta',
      text: `${t('settings.version')} ${versionText}`,
    }),
    createElement('p', { class: 'sheet__note sheet__note--meta', text: t('settings.saved') }),
  ]);

  mount.replaceChildren(body);

  function update(state, view = {}) {
    const settings = state?.settings || {};
    for (const button of segmentedButtons) {
      const key = button.dataset.setting;
      const value = button.dataset.value;
      button.setAttribute('aria-pressed', String(settings[key] === value));
    }
    for (const [key, button] of toggles) {
      button.setAttribute('aria-checked', String(Boolean(settings[key])));
    }
    const available = view.storageAvailable !== false;
    storageLine.hidden = available;
    storageLine.textContent = available ? '' : t('settings.storageUnavailable');
  }

  return { update };
}
