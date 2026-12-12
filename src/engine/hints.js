/**
 * Hint selection and application. Hints never contain English prose: the UI
 * resolves sayKey through the i18n dictionary and passes params to it.
 *
 * A technique hint may internally apply elimination steps to a candidate state
 * until a placement is available. Eliminations are not written into the user's
 * notes; the hint always ends with a concrete number the player can place.
 */

import {
  boxOf,
  CELLS,
  colOf,
  findConflicts,
  popcount,
  rowOf,
  singleDigit,
  UNITS,
} from './grid.js';
import { setValue } from './board.js';
import {
  applyStep,
  createCandidateState,
  findStep,
} from './techniques.js';

export const HINT_LIMIT = 3;

function coords(index) {
  return { row: rowOf(index) + 1, col: colOf(index) + 1 };
}

function unitMeta(unitIndex) {
  if (unitIndex < 9) return { type: 'row', number: unitIndex + 1 };
  if (unitIndex < 18) return { type: 'column', number: unitIndex - 8 };
  return { type: 'box', number: unitIndex - 17 };
}

/**
 * A forced placement in the cell the player has selected. Hints check this
 * before scanning the whole board, so the answer follows the player's focus
 * when the position supports it.
 */
function findCellPlacement(state, index) {
  const { values, masks } = state;
  if (!Number.isInteger(index) || index < 0 || index >= CELLS) return null;
  if (values[index] !== 0) return null;
  const where = coords(index);

  if (popcount(masks[index]) === 1) {
    const digit = singleDigit(masks[index]);
    return {
      tier: 1,
      technique: 'nakedSingle',
      placements: [{ index, digit }],
      eliminations: [],
      highlights: {
        cells: [index],
        units: [rowOf(index), 9 + colOf(index), 18 + boxOf(index)],
        digits: [digit],
      },
      sayKey: 'hint.nakedSingle',
      params: { index, row: where.row, col: where.col, digit },
    };
  }

  const units = [rowOf(index), 9 + colOf(index), 18 + boxOf(index)];
  for (const unitIndex of units) {
    const unit = UNITS[unitIndex];
    for (let digit = 1; digit <= 9; digit += 1) {
      const bit = 1 << digit;
      let seen = false;
      let only = -1;
      let count = 0;
      for (const cell of unit) {
        if (values[cell] === digit) {
          seen = true;
          break;
        }
        if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
          count += 1;
          only = cell;
          if (count > 1) break;
        }
      }
      if (seen || count !== 1 || only !== index) continue;
      const meta = unitMeta(unitIndex);
      return {
        tier: 2,
        technique: 'hiddenSingle',
        placements: [{ index, digit }],
        eliminations: [],
        highlights: { cells: [index], units: [unitIndex], digits: [digit] },
        sayKey: 'hint.hiddenSingle',
        params: {
          unitType: meta.type,
          unitNumber: meta.number,
          row: where.row,
          col: where.col,
          digit,
        },
      };
    }
  }

  return null;
}

function placementParams(step) {
  const params = { ...step.params, count: step.placements.length };
  if (step.placements.length === 1) {
    const index = step.placements[0].index;
    const where = coords(index);
    params.row = where.row;
    params.col = where.col;
    params.digit = step.placements[0].digit;
  }
  return params;
}

export function findHint(game) {
  if (!game || !game.board) return null;
  const conflicts = findConflicts(game.board.values);
  if (conflicts.length > 0) {
    return {
      kind: 'conflict',
      step: null,
      placements: [],
      highlights: { cells: conflicts.slice(), units: [], digits: [] },
      sayKey: 'hint.conflict',
      params: { count: conflicts.length },
    };
  }

  const state = createCandidateState(game.board.values);
  const preferred = Number.isInteger(game.selection) ? game.selection : -1;
  let step = null;
  for (let guard = 0; guard < 200; guard += 1) {
    // Selected cell first, then the first logical step on the whole board.
    if (preferred >= 0) {
      step = findCellPlacement(state, preferred);
      if (step) break;
    }
    step = findStep(state);
    if (!step) break;
    if (step.placements.length > 0) break;
    applyStep(state, step);
  }

  if (step && step.placements.length > 0) {
    return {
      kind: 'technique',
      step,
      placements: step.placements.map((item) => ({ ...item })),
      highlights: {
        cells: step.highlights.cells.slice(),
        units: step.highlights.units.slice(),
        digits: step.highlights.digits.slice(),
      },
      sayKey: step.sayKey,
      params: placementParams(step),
    };
  }

  const solution = game.puzzle && game.puzzle.solution;
  if (!solution || solution.length !== CELLS) return null;

  let index = -1;
  if (
    Number.isInteger(game.selection) &&
    game.selection >= 0 &&
    game.selection < CELLS &&
    game.board.values[game.selection] === 0
  ) {
    index = game.selection;
  } else {
    for (let i = 0; i < CELLS; i += 1) {
      if (game.board.values[i] === 0) {
        index = i;
        break;
      }
    }
  }
  if (index === -1) return null;
  const digit =
    typeof solution === 'string' ? Number(solution[index]) : solution[index];
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) return null;
  const where = coords(index);
  return {
    kind: 'reveal',
    step: null,
    placements: [{ index, digit }],
    highlights: {
      cells: [index],
      units: [rowOf(index), 9 + colOf(index), 18 + boxOf(index)],
      digits: [digit],
    },
    sayKey: 'hint.reveal',
    params: { row: where.row, col: where.col, digit },
  };
}

function mergeChange(map, change) {
  const existing = map.get(change.index);
  if (!existing) {
    map.set(change.index, {
      index: change.index,
      before: { ...change.before },
      after: { ...change.after },
    });
    return;
  }
  existing.after = { ...change.after };
}

export function applyHint(game, hint) {
  if (!game || !hint || hint.kind === 'conflict' || !Array.isArray(hint.placements)) {
    return { board: game ? game.board : null, move: null };
  }

  let board = game.board;
  const changes = new Map();
  for (const placement of hint.placements) {
    const result = setValue(board, placement.index, placement.digit, {
      autoClearNotes: true,
      at: 0,
    });
    if (!result.accepted) continue;
    board = result.board;
    for (const change of result.patch.cells) mergeChange(changes, change);
  }

  if (changes.size === 0) {
    return { board: game.board, move: null };
  }

  const cells = Array.from(changes.values()).sort((a, b) => a.index - b.index);
  return {
    board,
    move: { kind: 'hint', cells, at: 0 },
  };
}
