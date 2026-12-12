/** Inline hint sheet that takes the keypad's place until applied or dismissed. */

import { hintCopy, t } from '../i18n/index.js';
import { createElement } from './icons.js';

const CELLS = 81;

function cellCandidates(values, index) {
  const row = Math.floor(index / 9);
  const col = index % 9;
  const used = new Set();
  for (let i = 0; i < 9; i += 1) {
    used.add(values[row * 9 + i]);
    used.add(values[i * 9 + col]);
  }
  const boxRow = Math.floor(row / 3) * 3;
  const boxCol = Math.floor(col / 3) * 3;
  for (let r = boxRow; r < boxRow + 3; r += 1) {
    for (let c = boxCol; c < boxCol + 3; c += 1) used.add(values[r * 9 + c]);
  }
  const candidates = [];
  for (let digit = 1; digit <= 9; digit += 1) {
    if (!used.has(digit)) candidates.push(digit);
  }
  return candidates;
}

/**
 * A 3 × 3 window around the hinted cell. The window is shifted inward at the
 * board edge so it always has nine cells; the target keeps its own frame.
 */
function renderDiagram({ diagram, values, row, col, digit }) {
  const targetRow = Math.min(8, Math.max(0, row - 1));
  const targetCol = Math.min(8, Math.max(0, col - 1));
  const startRow = Math.min(6, Math.max(0, targetRow - 1));
  const startCol = Math.min(6, Math.max(0, targetCol - 1));
  const targetIndex = targetRow * 9 + targetCol;
  const cells = [];

  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      const index = (startRow + r) * 9 + startCol + c;
      const value = Number(values[index]) || 0;
      const cell = createElement('div', {
        class: 'hint__cell',
        'aria-hidden': 'true',
      });

      if (value > 0) {
        cell.classList.add('is-fixed');
        cell.append(
          createElement('span', {
            class: 'hint__digit',
            text: String(value),
          }),
        );
      } else {
        cell.classList.add('is-candidate');
        const candidates = cellCandidates(values, index);
        const list = createElement('span', { class: 'hint__candidates' });
        for (const candidate of candidates) {
          list.append(
            createElement('span', {
              class:
                candidate === digit
                  ? 'hint__candidate is-fit'
                  : 'hint__candidate',
              text: String(candidate),
            }),
          );
        }
        cell.append(list);
      }

      if (index === targetIndex) cell.classList.add('is-target');
      cells.push(cell);
    }
  }

  diagram.replaceChildren(...cells);
}

export function createHintView({ mount, onApply, onDismiss }) {
  const counter = createElement('span', { class: 'ds-home__meta hint__counter' });
  const title = createElement('h3', { class: 'hint__title', id: 'hint-title' });
  const where = createElement('p', { class: 'hint__where', hidden: true });
  const diagram = createElement('div', {
    class: 'hint__diagram',
    'aria-hidden': 'true',
  });
  const figure = createElement(
    'figure',
    { class: 'hint__figure', hidden: true },
    [diagram],
  );
  const text = createElement('p', { class: 'hint__text', id: 'hint-text' });
  const copy = createElement('div', { class: 'hint__copy' }, [where, text]);
  const body = createElement('div', { class: 'hint__body' }, [figure, copy]);
  const legendItems = [
    ['mark--candidate', 'hint.legendCandidate'],
    ['mark--fit', 'hint.legendOnlyFit'],
    ['mark--fixed', 'hint.legendFixed'],
  ].map(([mark, key]) => {
    const text = createElement('span', { text: t(key) });
    const item = createElement('li', {}, [
      createElement('span', { class: `hint__mark ${mark}` }),
      text,
    ]);
    return { item, text, key };
  });
  const legend = createElement(
    'ul',
    { class: 'hint__legend', 'aria-hidden': 'true', hidden: true },
    legendItems.map((entry) => entry.item),
  );
  const kicker = createElement('span', { class: 'hint__kicker', text: t('hint.panelTitle') });
  const note = createElement('p', { class: 'hint__note', text: t('hint.note') });
  const apply = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--primary ds-button--sm hint__apply',
    text: t('hint.place'),
  });
  const dismiss = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--ghost ds-button--sm hint__dismiss',
    text: t('hint.dismiss'),
  });
  const actions = createElement('div', { class: 'ds-dialog__actions hint__actions' }, [
    apply,
    dismiss,
  ]);
  const panel = createElement(
    'section',
    {
      class: 'ds-panel hint',
      'aria-labelledby': 'hint-title',
      'aria-describedby': 'hint-text',
      hidden: true,
    },
    [
      createElement('div', { class: 'ds-dialog__header hint__head' }, [
        kicker,
        counter,
      ]),
      title,
      body,
      legend,
      note,
      actions,
    ],
  );
  mount.replaceChildren(panel);

  apply.addEventListener('click', () => onApply?.());
  dismiss.addEventListener('click', () => onDismiss?.());

  let lastState = null;
  let lastView = {};

  function update(state, view = {}) {
    lastState = state;
    lastView = view;
    const hint = view.hint || state?.hint || null;
    // Compare identities: after Dismiss the old hint stays in `dismissed` until
    // a new one arrives. A truthy check would hide every later hint until some
    // unrelated render fixed it.
    const visible = Boolean(hint) && hint !== view.dismissed;
    panel.hidden = !visible;
    if (!visible) return;
    const copyText = hintCopy(hint.sayKey, hint.params || {});
    title.textContent = copyText.title;
    text.textContent = copyText.text;
    const params = hint.params || {};
    const row = Number(params.row);
    const col = Number(params.col);
    const digit = Number(params.digit) || 0;
    const values = state?.game?.board?.values;
    const hasDiagram =
      Number.isInteger(row) &&
      row >= 1 &&
      row <= 9 &&
      Number.isInteger(col) &&
      col >= 1 &&
      col <= 9 &&
      values &&
      values.length === CELLS;

    figure.hidden = !hasDiagram;
    legend.hidden = !hasDiagram;
    body.classList.toggle('is-text-only', !hasDiagram);
    if (hasDiagram) {
      renderDiagram({ diagram, values, row, col, digit });
      where.hidden = false;
      where.textContent = digit
        ? t('hint.coord', { row, col, digit })
        : t('hint.coordOnly', { row, col });
    } else {
      diagram.replaceChildren();
      where.hidden = true;
      where.textContent = '';
    }

    const current = Number(view.hintsUsed) || Number(state?.game?.hintsUsed) || 0;
    const total = Number.isFinite(view.maxHints) ? view.maxHints : 3;
    counter.textContent = t('hint.counter', { current: Math.max(1, current), total });
    const canApply =
      hint.kind !== 'conflict' &&
      (hint.kind === 'reveal' ||
        (Array.isArray(hint.placements) && hint.placements.length > 0) ||
        (Array.isArray(hint.step?.placements) && hint.step.placements.length > 0));
    apply.hidden = !canApply;
    apply.disabled = !canApply;
  }

  /** Re-read every static label from the active dictionary, then re-apply. */
  function refresh() {
    kicker.textContent = t('hint.panelTitle');
    note.textContent = t('hint.note');
    apply.textContent = t('hint.place');
    dismiss.textContent = t('hint.dismiss');
    for (const entry of legendItems) entry.text.textContent = t(entry.key);
    if (lastState) update(lastState, lastView);
  }

  return { update, refresh };
}
