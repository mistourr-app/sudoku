/** Result card in the lower zone; the solved board stays visible. */

import { formatDuration, plural, t } from '../i18n/index.js';
import { createElement } from './icons.js';

const CELLS = 81;
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

function rowCol(index) {
  return {
    row: Math.floor(index / 9) + 1,
    col: (index % 9) + 1,
  };
}

/** Real hint locations from applied hint moves. Conflicts are not stored. */
function hintCellsFromHistory(history) {
  const cells = new Set();
  if (!Array.isArray(history)) return [];
  for (const move of history) {
    if (!move || move.kind !== 'hint') continue;
    if (!Array.isArray(move.cells)) continue;
    for (const cell of move.cells) {
      const index = Number.isInteger(cell) ? cell : cell?.index;
      if (Number.isInteger(index) && index >= 0 && index < CELLS) cells.add(index);
    }
  }
  return [...cells].sort((a, b) => a - b);
}

/**
 * One honest scale: current time against the previous best. No segment times
 * are invented; the line only carries the two values we actually store.
 */
function paceGraph(elapsed, best) {
  const svg = svgElement('svg', {
    viewBox: '0 0 96 24',
    width: '96',
    height: '24',
    'aria-hidden': 'true',
    focusable: 'false',
    class: 'result__pace-svg',
  });
  const max = Math.max(elapsed, best, 1);
  const x = (value) => 2 + (Math.max(0, value) / max) * 92;

  svg.append(
    svgElement('line', {
      x1: 0,
      y1: 21,
      x2: 96,
      y2: 21,
      stroke: 'var(--ds-border-line)',
      'stroke-width': 1,
    }),
  );

  const bestX = x(best);
  svg.append(
    svgElement('line', {
      x1: bestX,
      y1: 8,
      x2: bestX,
      y2: 21,
      stroke: 'var(--ds-border-strong)',
      'stroke-width': 1,
    }),
    svgElement('rect', {
      x: bestX - 1.5,
      y: 6,
      width: 3,
      height: 3,
      fill: 'var(--ds-border-strong)',
    }),
  );

  const currentX = x(elapsed);
  svg.append(
    svgElement('line', {
      x1: currentX,
      y1: 13,
      x2: currentX,
      y2: 21,
      stroke: 'var(--ds-text-primary)',
      'stroke-width': 1.5,
    }),
    svgElement('rect', {
      x: currentX - 2,
      y: 11,
      width: 4,
      height: 4,
      fill: 'var(--ds-text-primary)',
    }),
  );

  return svg;
}

export function createResultView({ dialog, onNewPuzzle, onMenu }) {
  const title = createElement('h2', {
    class: 'ds-result__title',
    id: 'result-title',
    tabindex: '-1',
    text: t('result.title'),
  });
  const newBest = createElement('p', { class: 'ds-result__kicker', hidden: true });
  const bestLine = createElement('p', { class: 'ds-result__best' });
  const timeValue = createElement('dd', { class: 'ds-result__value' });
  const difficultyValue = createElement('dd', { class: 'ds-result__value ds-result__value--word' });
  const hintsValue = createElement('dd', { class: 'ds-result__value' });

  const statLabels = new Map();
  const stat = (labelKey, value, className = '') => {
    const label = createElement('dt', { class: 'ds-result__label', text: t(labelKey) });
    statLabels.set(labelKey, label);
    return createElement('div', { class: `ds-result__stat ${className}`.trim() }, [
      label,
      value,
    ]);
  };

  const paceNote = createElement('span', { class: 'result__pace-note' });
  const paceGraphMount = createElement('div', { class: 'result__pace-graph' });
  const paceLabel = createElement('span', {
    class: 'result__micro-label',
    text: t('result.pace'),
  });
  const pace = createElement('div', { class: 'result__pace' }, [
    paceLabel,
    paceGraphMount,
    paceNote,
  ]);

  const mapGrid = createElement('div', {
    class: 'result__map-grid',
    role: 'img',
  });
  const mapCells = [];
  for (let index = 0; index < CELLS; index += 1) {
    const cell = createElement('span', { class: 'result__map-cell' });
    mapCells.push(cell);
    mapGrid.append(cell);
  }
  const mapCount = createElement('span', { class: 'result__map-count' });
  const mapLabel = createElement('span', {
    class: 'result__micro-label',
    text: t('result.hintMap'),
  });
  const map = createElement('div', { class: 'result__map' }, [
    mapLabel,
    createElement('div', { class: 'result__map-row' }, [mapGrid, mapCount]),
  ]);

  const evidence = createElement('div', { class: 'result__evidence' }, [pace, map]);

  const newButton = createElement(
    'button',
    {
      type: 'button',
      class: 'ds-button ds-button--primary',
      text: t('result.newPuzzle'),
    },
  );
  const menuButton = createElement(
    'button',
    {
      type: 'button',
      class: 'ds-button ds-button--secondary',
      text: t('result.menu'),
    },
  );
  newButton.addEventListener('click', () => {
    close();
    onNewPuzzle?.();
  });
  menuButton.addEventListener('click', () => {
    close();
    onMenu?.();
  });

  const line = createElement('p', { class: 'ds-result__line', text: t('result.line') });
  const card = createElement(
    'section',
    { class: 'ds-result', 'aria-labelledby': 'result-title' },
    [
      createElement('span', { class: 'ds-result__rule', 'aria-hidden': 'true' }),
      title,
      line,
      newBest,
      createElement('dl', { class: 'ds-result__stats' }, [
        stat('result.time', timeValue),
        stat('result.difficulty', difficultyValue),
        stat('result.hints', hintsValue),
      ]),
      bestLine,
      evidence,
    ],
  );

  const sheetTitle = createElement('h2', {
    class: 'ds-dialog__title',
    id: 'result-sheet-title',
    text: t('result.sheetTitle'),
  });
  const body = createElement('div', { class: 'ds-dialog__body' }, [card]);
  const footer = createElement('footer', { class: 'ds-dialog__footer' }, [
    createElement('div', { class: 'ds-dialog__actions' }, [newButton, menuButton]),
  ]);
  const panel = createElement('div', { class: 'ds-dialog__panel' }, [
    createElement('header', { class: 'ds-dialog__header' }, [sheetTitle]),
    body,
    footer,
  ]);
  dialog.replaceChildren(panel);
  dialog.setAttribute('aria-labelledby', 'result-sheet-title');
  dialog.addEventListener('cancel', (event) => event.preventDefault());

  function close() {
    if (dialog.open) dialog.close();
  }

  let lastState = null;
  let lastView = {};

  function update(state, view = {}) {
    lastState = state;
    lastView = view;
    const game = state?.game;
    const completed = game?.phase === 'completed';
    const visible = completed && !view.pending && view.visible !== false;
    if (!visible) {
      close();
      return;
    }

    newButton.disabled = Boolean(view.pending);
    menuButton.disabled = Boolean(view.pending);
    card.setAttribute('aria-busy', view.pending ? 'true' : 'false');

    const timerEnabled = state?.settings?.timer !== false;
    const difficulty = game.puzzle?.difficulty || 'easy';
    const elapsed =
      Number(view.completion?.elapsedMs) ||
      Number(game.timer?.elapsedMs) ||
      0;
    const hints = Math.max(0, Number(game.hintsUsed) || 0);
    const reveals = Math.max(0, Number(game.reveals) || 0);
    const mistakes = Math.max(0, Number(game.mistakes) || 0);
    const best = Number(view.completion?.bestMs ?? view.stats?.bestMs?.[difficulty]);
    const hasBest = timerEnabled && Number.isFinite(best) && best > 0;
    const isNewBest = Boolean(view.completion?.isNewBest);
    let previousBest = Number(view.completion?.previousBest);
    if (!Number.isFinite(previousBest) || previousBest <= 0) {
      previousBest = !isNewBest && hasBest ? best : 0;
    }
    const clean =
      timerEnabled &&
      elapsed > 0 &&
      hints === 0 &&
      reveals === 0 &&
      mistakes === 0;

    timeValue.textContent = timerEnabled ? formatDuration(elapsed) : t('result.timerOff');
    difficultyValue.textContent = t(`difficulties.${difficulty}`);
    hintsValue.textContent = String(hints);
    bestLine.textContent = hasBest
      ? t('result.personalBest', { time: formatDuration(best) })
      : t('result.noBest');
    bestLine.classList.toggle('is-best', timerEnabled && isNewBest);

    if (timerEnabled && isNewBest) {
      newBest.hidden = false;
      newBest.textContent = t('result.newBest', { difficulty: t(`difficulties.${difficulty}`) });
    } else {
      newBest.hidden = true;
    }

    pace.hidden = !timerEnabled || elapsed <= 0;
    paceNote.classList.remove('is-best');
    if (!pace.hidden) {
      if (previousBest > 0) {
        paceGraphMount.hidden = false;
        paceGraphMount.replaceChildren(paceGraph(elapsed, previousBest));
        if (isNewBest) {
          paceNote.textContent = t('result.paceNewBest', { time: formatDuration(elapsed) });
          paceNote.classList.add('is-best');
        } else {
          const diff = elapsed - previousBest;
          if (diff === 0) {
            paceNote.textContent = t('result.paceMatch');
          } else if (diff > 0) {
            paceNote.textContent = t('result.paceBehind', { time: formatDuration(diff) });
          } else {
            paceNote.textContent = t('result.paceAhead', { time: formatDuration(-diff) });
          }
        }
      } else {
        paceGraphMount.hidden = true;
        paceGraphMount.replaceChildren();
        if (clean) {
          paceNote.textContent = t('result.paceFirstClean', { time: formatDuration(elapsed) });
          paceNote.classList.add('is-best');
        } else {
          paceNote.textContent = t('result.paceNoBest');
        }
      }
    }

    const hintCells = hintCellsFromHistory(game.history);
    map.hidden = hintCells.length === 0;
    if (map.hidden) {
      mapGrid.removeAttribute('aria-label');
    } else {
      const placed = hintCells.length;
      for (let index = 0; index < CELLS; index += 1) {
        mapCells[index].classList.toggle('is-hint', hintCells.includes(index));
      }
      if (hints > placed) {
        mapCount.textContent = t('result.hintMapPartial', { placed, used: hints });
      } else {
        mapCount.textContent = plural(
          placed,
          t('result.hintMapForms.one'),
          t('result.hintMapForms.few'),
          t('result.hintMapForms.many'),
        );
      }
      const coordinates = hintCells
        .map((index) => {
          const { row, col } = rowCol(index);
          return `R${row}C${col}`;
        })
        .join(', ');
      mapGrid.setAttribute(
        'aria-label',
        t('result.hintMapAria', { count: placed, cells: coordinates }),
      );
    }

    evidence.hidden = pace.hidden && map.hidden;

    card.setAttribute(
      'aria-label',
      t('result.aria', {
        time: timerEnabled ? formatDuration(elapsed) : t('result.timerOff'),
        difficulty: t(`difficulties.${difficulty}`),
        hints,
      }),
    );

    if (!dialog.open) dialog.showModal();
  }

  /** Re-read every static label from the active dictionary, then re-apply. */
  function refresh() {
    title.textContent = t('result.title');
    sheetTitle.textContent = t('result.sheetTitle');
    line.textContent = t('result.line');
    for (const [key, node] of statLabels) node.textContent = t(key);
    paceLabel.textContent = t('result.pace');
    mapLabel.textContent = t('result.hintMap');
    newButton.textContent = t('result.newPuzzle');
    menuButton.textContent = t('result.menu');
    if (lastState) update(lastState, lastView);
  }

  function focusTitle() {
    if (dialog.open) title.focus({ preventScroll: true });
  }

  return { update, refresh, focusTitle, card, dialog };
}
