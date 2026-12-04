/** Result card in the lower zone; the solved board stays visible. */

import { BRAND, formatDuration, t } from '../i18n/index.js';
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
      stroke: 'var(--line)',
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
      stroke: 'var(--line-strong)',
      'stroke-width': 1,
    }),
    svgElement('rect', {
      x: bestX - 1.5,
      y: 6,
      width: 3,
      height: 3,
      fill: 'var(--line-strong)',
    }),
  );

  const currentX = x(elapsed);
  svg.append(
    svgElement('line', {
      x1: currentX,
      y1: 13,
      x2: currentX,
      y2: 21,
      stroke: 'var(--ink)',
      'stroke-width': 1.5,
    }),
    svgElement('rect', {
      x: currentX - 2,
      y: 11,
      width: 4,
      height: 4,
      fill: 'var(--ink)',
    }),
  );

  return svg;
}

export function createResultView({ mount, onNewPuzzle, onMenu }) {
  const title = createElement('h2', {
    class: 'result__title',
    id: 'result-title',
    tabindex: '-1',
    text: t('result.title'),
  });
  const newBest = createElement('p', { class: 'result__best-line', hidden: true });
  const timeValue = createElement('dd', { class: 'result__value' });
  const difficultyValue = createElement('dd', { class: 'result__value result__value--word' });
  const hintsValue = createElement('dd', { class: 'result__value' });
  const bestValue = createElement('dd', { class: 'result__value result__value--best' });

  const stat = (labelKey, value, className = '') =>
    createElement('div', { class: `result__stat ${className}`.trim() }, [
      createElement('dt', { class: 'result__label', text: t(labelKey) }),
      value,
    ]);

  const paceNote = createElement('span', { class: 'result__pace-note' });
  const paceGraphMount = createElement('div', { class: 'result__pace-graph' });
  const pace = createElement('div', { class: 'result__pace' }, [
    createElement('span', {
      class: 'result__micro-label',
      text: t('result.pace'),
    }),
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
  const map = createElement('div', { class: 'result__map' }, [
    createElement('span', {
      class: 'result__micro-label',
      text: t('result.hintMap'),
    }),
    createElement('div', { class: 'result__map-row' }, [mapGrid, mapCount]),
  ]);

  const evidence = createElement('div', { class: 'result__evidence' }, [pace, map]);

  const newButton = createElement(
    'button',
    { type: 'button', class: 'btn btn--primary result__action', text: t('result.newPuzzle') },
  );
  const menuButton = createElement(
    'button',
    { type: 'button', class: 'btn btn--secondary result__action', text: t('result.menu') },
  );
  newButton.addEventListener('click', () => onNewPuzzle?.());
  menuButton.addEventListener('click', () => onMenu?.());

  const card = createElement(
    'section',
    { class: 'result', 'aria-labelledby': 'result-title', hidden: true },
    [
      createElement('span', { class: 'result__rule', 'aria-hidden': 'true' }),
      title,
      createElement('p', { class: 'result__line', text: BRAND.line }),
      createElement('dl', { class: 'result__stats' }, [
        stat('result.time', timeValue),
        stat('result.difficulty', difficultyValue, 'result__stat--difficulty'),
        stat('result.hints', hintsValue),
        stat('result.best', bestValue, 'result__stat--best'),
      ]),
      newBest,
      evidence,
      createElement('div', { class: 'result__actions' }, [newButton, menuButton]),
    ],
  );
  mount.replaceChildren(card);

  function update(state, view = {}) {
    const game = state?.game;
    const completed = game?.phase === 'completed';
    card.hidden = !completed;
    mount.hidden = !completed;
    if (!completed) return;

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
    bestValue.textContent = hasBest ? formatDuration(best) : t('result.noTime');

    if (!timerEnabled) {
      newBest.hidden = true;
    } else if (isNewBest) {
      newBest.hidden = false;
      newBest.textContent = t('result.newBest', { difficulty: t(`difficulties.${difficulty}`) });
      newBest.classList.add('is-best');
    } else if (hasBest) {
      newBest.hidden = false;
      newBest.textContent = t('result.personalBest', { time: formatDuration(best) });
      newBest.classList.remove('is-best');
    } else {
      newBest.hidden = false;
      newBest.textContent = t('result.noBest');
      newBest.classList.remove('is-best');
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
      } else if (placed === 1) {
        mapCount.textContent = t('result.hintMapOne');
      } else {
        mapCount.textContent = t('result.hintMapCount', { count: placed });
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
  }

  function focusTitle() {
    title.focus({ preventScroll: true });
  }

  return { update, focusTitle, card };
}
