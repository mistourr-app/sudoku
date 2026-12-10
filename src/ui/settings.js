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
const MOTIONS = [
  ['system', 'settings.motionSystem'],
  ['on', 'settings.motionOn'],
  ['off', 'settings.motionOff'],
];
const LOCALES = [
  ['en', 'settings.localeEnglish'],
  ['ru', 'settings.localeRussian'],
];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createSettingsView({ mount, onChange, onResetStats }) {
  let segmentedButtons = [];
  let toggles = new Map();
  let helpers = new Map();
  let hapticsView = { supported: true, reason: 'api' };
  let volumeInput = null;
  let volumeOutput = null;
  let pendingVolume = null;
  let volumeFrame = 0;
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

  function staticRow(labelKey, control, helperKey, id) {
    return createElement('div', { class: 'ds-setting ds-setting--static' }, [
      createElement('div', { class: 'ds-setting__text' }, [
        createElement('span', { class: 'ds-setting__label', id, text: t(labelKey) }),
        helperKey ? createElement('span', { class: 'ds-setting__helper', text: t(helperKey) }) : null,
      ]),
      createElement('div', { class: 'ds-setting__control' }, [control]),
    ]);
  }

  function toggleRow(key, labelKey, helperKey, id) {
    const helperId = helperKey ? `${id}-helper` : undefined;
    const helper = helperKey
      ? createElement('span', { class: 'ds-setting__helper', id: helperId, text: t(helperKey) })
      : null;
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'ds-setting',
        role: 'switch',
        'aria-checked': 'false',
        'aria-labelledby': id,
        'aria-describedby': helperId,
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
    if (helper) helpers.set(key, { node: helper, textKey: helperKey });
    return button;
  }

  function paintVolume(value) {
    if (!volumeInput || !volumeOutput) return;
    const number = Math.round(clamp(Number(value) || 0, 0, 100));
    volumeInput.value = String(number);
    volumeInput.style.setProperty('--_fill', `${number}%`);
    volumeInput.setAttribute('aria-valuetext', `${number}%`);
    volumeOutput.textContent = `${number}%`;
  }

  function flushVolume() {
    if (volumeFrame) {
      cancelAnimationFrame(volumeFrame);
      volumeFrame = 0;
    }
    if (pendingVolume === null) return;
    const value = pendingVolume;
    pendingVolume = null;
    onChange?.('volume', value);
  }

  function rangeRow(labelKey, helperKey, id) {
    const outputId = `${id}-value`;
    const labelId = `${id}-label`;
    volumeOutput = createElement('output', {
      class: 'ds-range__value',
      id: outputId,
      for: id,
      'data-ds-range-output': id,
      text: '100%',
    });
    volumeInput = createElement('input', {
      class: 'ds-range',
      id,
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: '100',
      'data-ds-output': outputId,
      'data-ds-suffix': '%',
      'aria-labelledby': labelId,
    });
    volumeInput.addEventListener('input', () => {
      const value = Math.round(clamp(Number(volumeInput.value) || 0, 0, 100));
      paintVolume(value);
      pendingVolume = value;
      if (!volumeFrame) {
        volumeFrame = requestAnimationFrame(() => {
          volumeFrame = 0;
          if (pendingVolume === null) return;
          const next = pendingVolume;
          pendingVolume = null;
          onChange?.('volume', next);
        });
      }
    });
    volumeInput.addEventListener('change', () => {
      pendingVolume = Math.round(clamp(Number(volumeInput.value) || 0, 0, 100));
      flushVolume();
    });
    const row = createElement('label', {
      class: 'ds-setting ds-setting--static ds-setting--stack',
      for: id,
    }, [
      createElement('span', { class: 'ds-setting__head' }, [
        createElement('span', { class: 'ds-setting__label', id: labelId, text: t(labelKey) }),
        volumeOutput,
      ]),
      createElement('span', { class: 'ds-setting__helper', text: t(helperKey) }),
      volumeInput,
    ]);
    return row;
  }

  function hapticsHelper(reason) {
    if (reason === 'ios') return t('settings.hapticsUnavailableIos');
    if (reason === 'android-firefox') return t('settings.hapticsUnavailableFirefox');
    return t('settings.hapticsUnavailable');
  }

  /**
   * Build the whole sheet from the active dictionary. Called on creation and
   * again by refresh() when the language changes, so every label is re-read.
   */
  function build() {
    segmentedButtons = [];
    toggles = new Map();
    helpers = new Map();
    volumeInput = null;
    volumeOutput = null;

    const language = createElement('div', { class: 'ds-settings' }, [
      staticRow(
        'settings.language',
        segmented('locale', LOCALES, 'settings.language'),
        null,
        'setting-language',
      ),
    ]);

    const appearance = createElement('div', { class: 'ds-settings' }, [
      staticRow(
        'settings.theme',
        segmented('theme', THEMES, 'settings.theme'),
        'settings.themeHelper',
        'setting-theme',
      ),
      staticRow(
        'settings.digitSize',
        segmented('digitSize', SIZES, 'settings.digitSize'),
        'settings.sizeHelper',
        'setting-size',
      ),
      toggleRow('highlightConflicts', 'settings.highlightConflicts', null, 'setting-conflicts'),
      toggleRow('highlightSameDigits', 'settings.highlightSame', null, 'setting-same'),
      staticRow(
        'settings.reduceMotion',
        segmented('reduceMotion', MOTIONS, 'settings.reduceMotion'),
        null,
        'setting-motion',
      ),
      toggleRow('timer', 'settings.timer', 'settings.timerHelper', 'setting-timer'),
    ]);

    const sound = createElement('div', { class: 'ds-settings' }, [
      toggleRow('sound', 'settings.sound', 'settings.soundHelper', 'setting-sound'),
      toggleRow('music', 'settings.ambient', 'settings.ambientHelper', 'setting-ambient'),
      toggleRow('haptics', 'settings.haptics', 'settings.hapticsHelper', 'setting-haptics'),
      rangeRow('settings.volume', 'settings.volumeHelper', 'setting-volume'),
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
      const helper = helpers.get('haptics');
      if (helper) {
        helper.node.textContent = hapticsSupported
          ? t(helper.textKey)
          : hapticsHelper(hapticsView.reason);
      }
    }
    paintVolume(settings.volume);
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
