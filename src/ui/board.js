/**
 * DOM board: 81 gridcells, 9 notes each. The view only paints state; every rule
 * lives in the engine/reducer.
 */

import { createElement } from './icons.js';
import { getLocale } from '../i18n/index.js';
import { isReducedMotion, restartClass } from './motion.js';

const SIZE = 9;
const CELLS = 81;

export function createBoardView({ mount, t, onSelect }) {
  let notesList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });
  let notesLocale = 'en';

  function notesFormatter() {
    const locale = getLocale();
    if (locale !== notesLocale) {
      notesLocale = locale;
      notesList = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
    }
    return notesList;
  }
  const cells = new Array(CELLS);
  const valueNodes = new Array(CELLS);
  const noteGroups = new Array(CELLS);

  const help = createElement('p', {
    id: 'board-help',
    class: 'sr-only',
    text: t('game.boardHelp'),
  });

  const board = createElement('div', {
    class: 'ds-board ds-grid--boxed-3',
    role: 'grid',
    'aria-rowcount': '9',
    'aria-colcount': '9',
    'data-ds-cols': '9',
    'aria-describedby': 'board-help',
    'aria-label': t('game.boardLabel', { difficulty: 'Sudoku' }),
  });

  for (let row = 0; row < SIZE; row += 1) {
    const rowEl = createElement('div', {
      class: 'ds-board__row',
      role: 'row',
      'aria-rowindex': String(row + 1),
    });
    for (let col = 0; col < SIZE; col += 1) {
      const index = row * SIZE + col;
      const cell = createElement('div', {
        class: 'ds-cell',
        role: 'gridcell',
        tabindex: '-1',
        'data-index': String(index),
        'data-row': String(row),
        'data-col': String(col),
        'aria-rowindex': String(row + 1),
        'aria-colindex': String(col + 1),
      });
      const value = createElement('span', { class: 'ds-cell__value', 'aria-hidden': 'true' });
      const notes = createElement('span', { class: 'ds-cell__notes', 'aria-hidden': 'true' });
      for (let digit = 1; digit <= 9; digit += 1) {
        notes.append(
          createElement('span', {
            class: `board-note n${digit}`,
            'data-digit': String(digit),
            text: String(digit),
          }),
        );
      }
      cell.append(value, notes);
      rowEl.append(cell);
      cells[index] = cell;
      valueNodes[index] = value;
      noteGroups[index] = Array.from(notes.children);
    }
    board.append(rowEl);
  }

  mount.replaceChildren(board, help);

  const previousValues = new Uint8Array(CELLS);
  const pendingClear = new Map();
  let hasPainted = false;
  let previousGameId = null;

  function cancelPendingClear(index, { clear = false } = {}) {
    const pending = pendingClear.get(index);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingClear.delete(index);
    pending.node.classList.remove('is-leaving');
    cells[index]?.classList.remove('is-value-leaving');
    if (clear) {
      pending.node.textContent = '';
      pending.node.hidden = true;
    }
  }

  function cancelAllPending({ clear = false } = {}) {
    for (const index of [...pendingClear.keys()]) cancelPendingClear(index, { clear });
  }

  function showValue(index, value) {
    const node = valueNodes[index];
    node.hidden = false;
    const text = String(value);
    if (node.textContent !== text) node.textContent = text;
    node.classList.remove('is-leaving');
    restartClass(node, 'is-entering', 140);
  }

  function hideValue(index) {
    const node = valueNodes[index];
    if (!node.textContent) {
      node.hidden = true;
      return;
    }
    if (isReducedMotion()) {
      node.classList.remove('is-leaving', 'is-entering');
      node.textContent = '';
      node.hidden = true;
      return;
    }
    node.hidden = false;
    node.classList.remove('is-entering');
    cells[index].classList.add('is-value-leaving');
    restartClass(node, 'is-leaving', 120);
    const timer = setTimeout(() => {
      const pending = pendingClear.get(index);
      if (pending?.timer !== timer) return;
      pendingClear.delete(index);
      node.classList.remove('is-leaving');
      cells[index].classList.remove('is-value-leaving');
      node.textContent = '';
      node.hidden = true;
    }, 130);
    pendingClear.set(index, { timer, node });
  }

  let currentSelection = null;
  let currentTabIndex = null;
  let suppressFocusSelect = false;

  function selectIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= CELLS) return;
    suppressFocusSelect = true;
    cells[index].focus({ preventScroll: true });
    onSelect?.(index);
  }

  function handleFocus(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (suppressFocusSelect) {
      suppressFocusSelect = false;
      return;
    }
    if (index !== currentSelection) {
      currentSelection = index;
      onSelect?.(index);
    }
  }

  function handlePointer(event) {
    const index = Number(event.currentTarget.dataset.index);
    suppressFocusSelect = true;
    cells[index].focus({ preventScroll: true });
    onSelect?.(index);
  }

  for (const cell of cells) {
    cell.addEventListener('click', handlePointer);
    cell.addEventListener('focus', handleFocus);
  }

  function peersOf(index) {
    const row = Math.floor(index / 9);
    const col = index % 9;
    const boxRow = Math.floor(row / 3) * 3;
    const boxCol = Math.floor(col / 3) * 3;
    const peers = new Set();
    for (let k = 0; k < 9; k += 1) {
      peers.add(row * 9 + k);
      peers.add(k * 9 + col);
    }
    for (let r = boxRow; r < boxRow + 3; r += 1) {
      for (let c = boxCol; c < boxCol + 3; c += 1) peers.add(r * 9 + c);
    }
    peers.delete(index);
    return peers;
  }

  function cellLabel(index, value, given, mask, conflict) {
    const row = Math.floor(index / 9) + 1;
    const col = (index % 9) + 1;
    const parts = [t('aria.cell', { row, col })];
    if (given) parts.push(t('aria.given', { value }));
    else if (value) parts.push(t('aria.value', { value }));
    else parts.push(t('aria.empty'));
    if (!value && mask) {
      const digits = [];
      for (let digit = 1; digit <= 9; digit += 1) {
        if (mask & (1 << digit)) digits.push(String(digit));
      }
      if (digits.length) parts.push(t('aria.notes', { notes: notesFormatter().format(digits) }));
    }
    if (conflict) parts.push(t('aria.conflict'));
    return parts.join(', ');
  }

  let lastState = null;
  let lastView = {};

  function update(state, view = {}) {
    lastState = state;
    lastView = view;
    const game = state?.game;
    const settings = state?.settings || {};
    const boardState = game?.board;
    const values = boardState?.values || new Uint8Array(81);
    const givens = boardState?.givens || new Uint8Array(81);
    const notes = boardState?.notes || new Uint16Array(81);
    const completed = game?.phase === 'completed';
    const selection =
      Number.isInteger(game?.selection) && game.selection >= 0 && game.selection < 81
        ? game.selection
        : null;
    const conflicts =
      settings.highlightConflicts === false
        ? new Set()
        : view.conflicts instanceof Set
          ? view.conflicts
          : new Set(view.conflicts || []);
    const hintCells = new Set(view.hintCells || []);
    const noteConflicts =
      settings.highlightConflicts === false ? null : view.noteConflicts || null;
    const selectedValue = selection !== null ? values[selection] : 0;
    const sameDigit = new Set();
    if (settings.highlightSameDigits !== false && selectedValue) {
      for (let i = 0; i < CELLS; i += 1) if (values[i] === selectedValue) sameDigit.add(i);
    }
    const peers = selection !== null ? peersOf(selection) : new Set();

    let fallback = -1;
    for (let i = 0; i < CELLS; i += 1) {
      if (!givens[i] && !values[i]) {
        fallback = i;
        break;
      }
    }
    if (fallback < 0) fallback = selection ?? 40;
    const tabIndex = selection ?? fallback;

    board.setAttribute(
      'aria-label',
      t('game.boardLabel', {
        difficulty: game?.puzzle?.difficulty
          ? t(`difficulties.${game.puzzle.difficulty}`)
          : 'Sudoku',
      }),
    );
    board.setAttribute('aria-busy', view.pending ? 'true' : 'false');

    const gameId = game?.id || null;
    const structural = !hasPainted || gameId !== previousGameId;
    const changed = [];
    if (!structural) {
      for (let i = 0; i < CELLS; i += 1) {
        if ((values[i] || 0) !== previousValues[i]) changed.push(i);
      }
    }
    const animateChanges =
      !structural && changed.length > 0 && changed.length <= 8 && !isReducedMotion();
    const changedSet = new Set(changed);
    if (structural || changed.length > 8) cancelAllPending({ clear: true });

    for (let i = 0; i < CELLS; i += 1) {
      const cell = cells[i];
      const value = values[i] || 0;
      const given = Boolean(givens[i]);
      const mask = value ? 0 : Number(notes[i]) || 0;
      const conflict = conflicts.has(i);
      const selected = selection === i;
      const peer = peers.has(i) && !selected;
      const same = sameDigit.has(i) && !selected && !conflict;
      const hinted = hintCells.has(i);

      cell.classList.toggle('is-given', given);
      cell.classList.toggle('is-entered', !given && value > 0);
      cell.classList.toggle('is-peer', peer);
      cell.classList.toggle('is-same', same);
      cell.classList.toggle('is-selected', selected);
      cell.classList.toggle('is-conflict', conflict);
      cell.classList.toggle('is-hint', hinted);
      cell.classList.toggle('is-empty', !value);

      cell.setAttribute('aria-selected', selected ? 'true' : 'false');
      cell.setAttribute('aria-readonly', given || completed ? 'true' : 'false');
      if (conflict) cell.setAttribute('aria-invalid', 'true');
      else cell.removeAttribute('aria-invalid');
      cell.setAttribute('aria-label', cellLabel(i, value, given, mask, conflict));

      const nextTabIndex = i === tabIndex ? '0' : '-1';
      if (cell.getAttribute('tabindex') !== nextTabIndex) {
        cell.setAttribute('tabindex', nextTabIndex);
      }

      const valueNode = valueNodes[i];
      const changedValue = changedSet.has(i);
      const pending = pendingClear.get(i);

      if (changedValue && animateChanges) {
        cancelPendingClear(i);
        if (value > 0) showValue(i, value);
        else hideValue(i);
      } else if (value > 0) {
        if (pending) cancelPendingClear(i, { clear: true });
        const text = String(value);
        if (valueNode.textContent !== text) valueNode.textContent = text;
        valueNode.hidden = false;
        if (changedValue) valueNode.classList.remove('is-entering', 'is-leaving');
      } else if (pending) {
        valueNode.hidden = false;
      } else {
        valueNode.classList.remove('is-entering', 'is-leaving');
        if (valueNode.textContent) valueNode.textContent = '';
        valueNode.hidden = true;
      }

      const noteGroup = noteGroups[i];
      const noteVisible = !value && mask !== 0;
      const conflictMask = noteConflicts ? Number(noteConflicts[i]) || 0 : 0;
      for (let digit = 1; digit <= 9; digit += 1) {
        const on = noteVisible && Boolean(mask & (1 << digit));
        const node = noteGroup[digit - 1];
        if (node.classList.contains('is-on') !== on) node.classList.toggle('is-on', on);
        const noteConflict = on && Boolean(conflictMask & (1 << digit));
        if (node.classList.contains('is-conflict') !== noteConflict) {
          node.classList.toggle('is-conflict', noteConflict);
        }
      }
    }

    previousValues.set(values);
    previousGameId = gameId;
    hasPainted = true;

    currentSelection = selection;
    currentTabIndex = tabIndex;
  }

  function focusCell(index, { select = false } = {}) {
    if (!Number.isInteger(index) || index < 0 || index >= CELLS) return;
    suppressFocusSelect = !select;
    cells[index].focus({ preventScroll: true });
  }

  function focusSelected() {
    if (currentSelection !== null) focusCell(currentSelection, { select: false });
    else focusCell(currentTabIndex ?? 0, { select: false });
  }

  function getCell(index) {
    return cells[index];
  }

  function destroy() {
    cancelAllPending({ clear: true });
    for (const cell of cells) {
      cell.removeEventListener('click', handlePointer);
      cell.removeEventListener('focus', handleFocus);
    }
    mount.replaceChildren();
  }

  /** Re-read the board's static help text, then repaint aria labels. */
  function refresh() {
    help.textContent = t('game.boardHelp');
    if (lastState) update(lastState, lastView);
  }

  return { update, refresh, focusCell, focusSelected, getCell, destroy, board };
}
