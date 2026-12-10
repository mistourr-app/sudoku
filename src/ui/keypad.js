/** Digit pad, fixed 5 + 4 layout. Native buttons, 44 px minimum targets. */

import { createElement } from './icons.js';
import { restartClass } from './motion.js';

export function createKeypadView({ mount, t, onDigit }) {
  const keys = new Map();
  const counts = new Map();
  let hasCounts = false;
  const root = createElement('div', {
    class: 'keypad',
    role: 'group',
    'aria-label': t('keypad.group'),
  });
  const digits = createElement('div', {
    class: 'keypad__digits',
    role: 'group',
    'aria-label': t('keypad.digitsGroup'),
  });

  function makeRow(from, to) {
    const row = createElement('div', { class: 'keypad__row' });
    for (let digit = from; digit <= to; digit += 1) {
      const count = createElement('span', { class: 'key__count', 'aria-hidden': 'true' });
      const digitNode = createElement('span', {
        class: 'key__digit',
        text: String(digit),
        'aria-hidden': 'true',
      });
      const key = createElement(
        'button',
        {
          type: 'button',
          class: 'key',
          'data-digit': String(digit),
        },
        [digitNode, count],
      );
      key.addEventListener('click', (event) => {
        onDigit?.(digit, { pointer: event.detail !== 0 });
      });
      row.append(key);
      keys.set(digit, key);
      counts.set(digit, count);
    }
    return row;
  }

  digits.append(makeRow(1, 5), makeRow(6, 9));
  root.append(digits);
  mount.replaceChildren(root);

  function update(state, view = {}) {
    const game = state?.game;
    const settings = state?.settings || {};
    const selected = Number.isInteger(game?.selection) ? game.selection : null;
    const selectedGiven = Boolean(selected !== null && game?.board?.givens?.[selected]);
    const notesMode = Boolean(game?.notesMode);
    const playable = game?.phase === 'playing' && !view.pending;
    const remaining = view.counts || {};

    for (let digit = 1; digit <= 9; digit += 1) {
      const key = keys.get(digit);
      const count = Number.isFinite(remaining[digit]) ? remaining[digit] : remaining[String(digit)];
      const safeCount = Number.isFinite(count) ? Math.max(0, count) : 9;
      const exhausted = !notesMode && safeCount === 0;
      const disabled = !playable || exhausted;

      key.disabled = disabled;
      key.classList.toggle('is-exhausted', exhausted);
      key.classList.toggle('is-dimmed', playable && selectedGiven);
      if (playable && selectedGiven) key.setAttribute('aria-disabled', 'true');
      else key.removeAttribute('aria-disabled');

      const countNode = counts.get(digit);
      const countText = String(safeCount);
      if (countNode.textContent !== countText) {
        countNode.textContent = countText;
        if (hasCounts) restartClass(countNode, 'is-changing', 120);
      }
      key.setAttribute(
        'aria-label',
        exhausted
          ? t('keypad.digitAll', { digit })
          : notesMode
            ? t('keypad.digitNoteAria', { digit })
            : t('keypad.digitAria', { digit, count: safeCount }),
      );
    }

    root.dataset.notes = notesMode ? 'on' : 'off';
    root.dataset.timer = settings.timer === false ? 'off' : 'on';
    hasCounts = true;
  }

  function refresh() {
    root.setAttribute('aria-label', t('keypad.group'));
    digits.setAttribute('aria-label', t('keypad.digitsGroup'));
  }

  function destroy() {
    mount.replaceChildren();
    keys.clear();
  }

  return { update, refresh, destroy, root };
}
