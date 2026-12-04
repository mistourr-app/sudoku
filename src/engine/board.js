/**
 * Immutable board operations. A board contains the immutable givens, the
 * current values and 9-bit note masks. A patch describes every changed cell
 * (including notes cleared in peers) so undo/redo can restore exact state.
 */

import {
  CELLS,
  PEERS,
  findConflicts as findGridConflicts,
  isSolved,
  parseGrid,
} from './grid.js';

function toValues(givens) {
  if (typeof givens === 'string') return parseGrid(givens);
  return Uint8Array.from(givens);
}

function copyNotes(notes) {
  if (!notes) return new Uint16Array(CELLS);
  if (notes instanceof Uint16Array) return Uint16Array.from(notes);
  return Uint16Array.from(notes);
}

export function createBoard(givens) {
  const givenValues = toValues(givens);
  return {
    givens: givenValues,
    values: Uint8Array.from(givenValues),
    notes: new Uint16Array(CELLS),
  };
}

function cloneBoard(board) {
  return {
    givens: board.givens,
    values: Uint8Array.from(board.values),
    notes: copyNotes(board.notes),
  };
}

function snapshot(board, index) {
  return { value: board.values[index], notes: board.notes[index] };
}

function cellChange(index, before, after) {
  return { index, before, after };
}

function makePatch(kind, cells, at) {
  return { kind, cells, at: at || 0 };
}

export function isGiven(board, index) {
  return board.givens[index] !== 0;
}

export function setValue(board, index, digit, options = {}) {
  const { autoClearNotes = true, at = 0 } = options;
  if (!Number.isInteger(index) || index < 0 || index >= CELLS) {
    return { board, patch: null, accepted: false, reason: 'index' };
  }
  if (isGiven(board, index)) {
    return { board, patch: null, accepted: false, reason: 'given' };
  }
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) {
    return { board, patch: null, accepted: false, reason: 'digit' };
  }
  if (board.values[index] === digit) {
    return { board, patch: null, accepted: false, reason: 'unchanged' };
  }

  const next = cloneBoard(board);
  const changes = [];
  const before = snapshot(board, index);
  next.values[index] = digit;
  next.notes[index] = 0;
  changes.push(cellChange(index, before, { value: digit, notes: 0 }));

  if (autoClearNotes) {
    const bit = 1 << digit;
    for (const peer of PEERS[index]) {
      if ((next.notes[peer] & bit) === 0) continue;
      const peerBefore = snapshot(board, peer);
      next.notes[peer] &= ~bit;
      changes.push(cellChange(peer, peerBefore, { value: next.values[peer], notes: next.notes[peer] }));
    }
  }

  changes.sort((a, b) => a.index - b.index);
  return {
    board: next,
    patch: makePatch('value', changes, at),
    accepted: true,
  };
}

export function toggleNote(board, index, digit, options = {}) {
  const { at = 0 } = options;
  if (!Number.isInteger(index) || index < 0 || index >= CELLS) {
    return { board, patch: null, accepted: false, reason: 'index' };
  }
  if (isGiven(board, index)) {
    return { board, patch: null, accepted: false, reason: 'given' };
  }
  if (board.values[index] !== 0) {
    return { board, patch: null, accepted: false, reason: 'filled' };
  }
  if (!Number.isInteger(digit) || digit < 1 || digit > 9) {
    return { board, patch: null, accepted: false, reason: 'digit' };
  }

  const next = cloneBoard(board);
  const before = snapshot(board, index);
  next.notes[index] ^= 1 << digit;
  return {
    board: next,
    patch: makePatch('note', [cellChange(index, before, { value: 0, notes: next.notes[index] })], at),
    accepted: true,
  };
}

export function erase(board, index, options = {}) {
  const { at = 0 } = options;
  if (!Number.isInteger(index) || index < 0 || index >= CELLS) {
    return { board, patch: null, accepted: false, reason: 'index' };
  }
  if (isGiven(board, index)) {
    return { board, patch: null, accepted: false, reason: 'given' };
  }
  if (board.values[index] === 0 && board.notes[index] === 0) {
    return { board, patch: null, accepted: false, reason: 'empty' };
  }

  const next = cloneBoard(board);
  const before = snapshot(board, index);
  next.values[index] = 0;
  next.notes[index] = 0;
  return {
    board: next,
    patch: makePatch('erase', [cellChange(index, before, { value: 0, notes: 0 })], at),
    accepted: true,
  };
}

export function applyPatch(board, patch, direction) {
  if (!patch || !Array.isArray(patch.cells)) return board;
  if (direction !== 'before' && direction !== 'after') {
    throw new RangeError("applyPatch direction must be 'before' or 'after'");
  }
  const next = cloneBoard(board);
  for (const cell of patch.cells) {
    const side = cell[direction];
    if (!side) continue;
    next.values[cell.index] = side.value;
    next.notes[cell.index] = side.notes;
  }
  return next;
}

export function findConflicts(board) {
  return findGridConflicts(board.values);
}

export function isComplete(board) {
  return isSolved(board.values);
}

export function notesFor(board, index) {
  const mask = board.notes[index];
  const digits = [];
  for (let digit = 1; digit <= 9; digit += 1) {
    if ((mask & (1 << digit)) !== 0) digits.push(digit);
  }
  return digits;
}
