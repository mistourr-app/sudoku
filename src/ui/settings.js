/** Settings sheet body. DS rows; changes apply immediately. */

import { BRAND, privacyUrl, t } from '../i18n/index.js';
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
const LOCALES = [
  ['en', 'settings.localeEnglish'],
  ['ru', 'settings.localeRussian'],
];

export function createSettingsView({ mount, onChange, onResetStats }) {
  let segmentedButtons = [];
  let toggles = new Map();
  let helpers = new Map();
  let hapticsView = { supported: true, reason: 'api' };
  let storageLine = null;
  let resetButton = null;

  const section = (titleKey) =>
    createElement('h3', { class: 'ds-section-label', text: t(titleKey) });

  function segmented(key, options, labelKey) {
    const group = createElement('div', {
      class: 'ds-segmented ds-segmented--inline',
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
        class: 'ds-segmented__button',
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
    return group;
  }

  function staticRow(labelKey, control, id) {
    return createElement('div', { class: 'ds-setting ds-setting--static' }, [
      createElement('div', { class: 'ds-setting__text' }, [
        createElement('span', { class: 'ds-setting__label', id, text: t(labelKey) }),
      ]),
      createElement('div', { class: 'ds-setting__control' }, [control]),
    ]);
  }

  function toggleRow(key, labelKey, id, { reasonHelper = false } = {}) {
    const helperId = reasonHelper ? `${id}-helper` : undefined;
    const helper = reasonHelper
      ? createElement('span', { class: 'ds-setting__helper', id: helperId, hidden: true })
      : null;
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'ds-setting',
        role: 'switch',
        'aria-checked': 'false',
        'aria-labelledby': id,
        'data-setting': key,
      },
      [
        createElement('span', { class: 'ds-setting__text' }, [
          createElement('span', { class: 'ds-setting__label', id, text: t(labelKey) }),
          helper,
        ]),
        createElement('span', { class: 'ds-setting__control' }, [
          createElement('span', { class: 'ds-switch', 'aria-hidden': 'true' }, [
            createElement('span', { class: 'ds-switch__knob' }),
          ]),
        ]),
      ],
    );
    button.addEventListener('click', () => {
      const pressed = button.getAttribute('aria-checked') === 'true';
      onChange?.(key, !pressed);
    });
    toggles.set(key, button);
    if (helper) helpers.set(key, { node: helper, button });
    return button;
  }

  function hapticsReasonText(reason) {
    if (reason === 'ios') return t('settings.hapticsUnavailableIos');
    if (reason === 'android-firefox') return t('settings.hapticsUnavailableFirefox');
    return t('settings.hapticsUnavailable');
  }

  function paintHapticsReason() {
    const hapticsSupported = hapticsView.supported !== false;
    const helper = helpers.get('haptics');
    if (!helper) return;
    const reasonText = hapticsSupported ? '' : hapticsReasonText(hapticsView.reason);
    helper.node.textContent = reasonText;
    helper.node.hidden = !reasonText;
    if (reasonText) helper.button.setAttribute('aria-describedby', helper.node.id);
    else helper.button.removeAttribute('aria-describedby');
  }

  /**
   * Build the whole sheet from the active dictionary. Called on creation and
   * again by refresh() when the language changes, so every label is re-read.
   */
  function build() {
    segmentedButtons = [];
    toggles = new Map();
    helpers = new Map();

    const language = createElement('div', { class: 'ds-settings' }, [
      staticRow(
        'settings.language',
        segmented('locale', LOCALES, 'settings.language'),
        'setting-language',
      ),
    ]);

    const appearance = createElement('div', { class: 'ds-settings' }, [
      staticRow('settings.theme', segmented('theme', THEMES, 'settings.theme'), 'setting-theme'),
      staticRow(
        'settings.digitSize',
        segmented('digitSize', SIZES, 'settings.digitSize'),
        'setting-size',
      ),
      toggleRow('highlightConflicts', 'settings.highlightConflicts', 'setting-conflicts'),
      toggleRow('highlightSameDigits', 'settings.highlightSame', 'setting-same'),
      toggleRow('timer', 'settings.timer', 'setting-timer'),
    ]);

    const sound = createElement('div', { class: 'ds-settings' }, [
      toggleRow('sound', 'settings.sound', 'setting-sound'),
      toggleRow('music', 'settings.ambient', 'setting-ambient'),
      toggleRow('haptics', 'settings.haptics', 'setting-haptics', { reasonHelper: true }),
    ]);

    storageLine = createElement('p', {
      class: 'ds-status ds-status--wrap ds-status--warning settings__note',
      hidden: true,
    });

    resetButton = createElement('button', {
      type: 'button',
      class: 'ds-button ds-button--ghost ds-button--block settings__reset',
      text: t('settings.resetStatistics'),
    });
    resetButton.addEventListener('click', () => onResetStats?.());

    const data = createElement('div', { class: 'settings__group' }, [
      createElement('p', { class: 'ds-dialog__text settings__note', text: t('settings.dataLine') }),
      storageLine,
      resetButton,
    ]);

    const version = BRAND.version;
    const buildId = document.querySelector('meta[name="app-build"]')?.getAttribute('content') || '';
    const versionText = buildId && buildId !== '__BUILD_ID__' ? `${version}+${buildId}` : version;

    const about = createElement('div', { class: 'settings__group' }, [
      createElement('p', { class: 'ds-dialog__text settings__note', text: t('settings.aboutLine') }),
      createElement('p', { class: 'ds-dialog__text settings__note' }, [
        createElement('a', {
          class: 'settings__link',
          href: privacyUrl(),
          text: t('settings.privacy'),
        }),
      ]),
      createElement('p', {
        class: 'ds-dialog__text settings__note',
        text: t('settings.musicCredit'),
      }),
      createElement('p', { class: 'ds-dialog__text settings__note', text: t('settings.noAccount') }),
      createElement('p', { class: 'ds-dialog__text settings__note', text: t('settings.offline') }),
      createElement('p', {
        class: 'ds-dialog__text settings__note',
        text: `${t('settings.version')} ${versionText}`,
      }),
      createElement('p', { class: 'ds-dialog__text settings__note', text: t('settings.saved') }),
    ]);

    const body = createElement('div', { class: 'settings' }, [
      createElement('section', { class: 'settings__group' }, [
        section('settings.language'),
        language,
      ]),
      createElement('section', { class: 'settings__group' }, [
        section('settings.appearance'),
        appearance,
      ]),
      createElement('section', { class: 'settings__group' }, [section('settings.sound'), sound]),
      createElement('section', { class: 'settings__group' }, [section('settings.data'), data]),
      createElement('section', { class: 'settings__group' }, [section('settings.about'), about]),
    ]);

    mount.replaceChildren(body);
    paintHapticsReason();
  }

  build();

  function update(state, view = {}) {
    const settings = state?.settings || {};
    hapticsView = view.haptics || hapticsView;
    for (const button of segmentedButtons) {
      const key = button.dataset.setting;
      const value = button.dataset.value;
      button.setAttribute('aria-pressed', String(settings[key] === value));
    }
    for (const [key, button] of toggles) {
      if (key === 'haptics') continue;
      button.setAttribute('aria-checked', String(Boolean(settings[key])));
    }
    const hapticsButton = toggles.get('haptics');
    const hapticsSupported = hapticsView.supported !== false;
    if (hapticsButton) {
      hapticsButton.disabled = !hapticsSupported;
      hapticsButton.setAttribute('aria-disabled', String(!hapticsSupported));
      hapticsButton.setAttribute(
        'aria-checked',
        String(hapticsSupported && Boolean(settings.haptics)),
      );
      paintHapticsReason();
    }
    const available = view.storageAvailable !== false;
    storageLine.hidden = available;
    storageLine.textContent = available ? '' : t('settings.storageUnavailable');
  }

  /** Re-read every label from the active dictionary (language switch). */
  function refresh() {
    build();
  }

  return { update, refresh };
}
