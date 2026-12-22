/**
 * Derived view data. Selectors never mutate state.
 */

import { ALL_DIGITS, CELLS, PEERS, findConflicts, digitsOf } from './grid.js';
import { HINT_LIMIT } from './hints.js';

const conflictCache = new WeakMap();

function conflictsFor(board) {
  const cached = conflictCache.get(board);
  if (cached) return cached;
  const set = new Set(findConflicts(board.values));
  conflictCache.set(board, set);
  return set;
}

/** Difficulties where note/given conflicts are surfaced. */
export const NOTE_CONFLICT_DIFFICULTIES = new Set(['easy', 'medium']);

const noteConflictCache = new WeakMap();

/**
 * Per-cell mask of note digits that duplicate a given in the same row, column
 * or box. Only givens count (never player-entered values or hints), and only
 * for easy/medium puzzles. Returns a zeroed mask otherwise.
 */
export function noteConflictsFor(game, settings) {
  if (settings && settings.highlightConflicts === false) return new Uint16Array(CELLS);
  const board = game && game.board;
  const difficulty = game && game.puzzle && game.puzzle.difficulty;
  if (!board || !NOTE_CONFLICT_DIFFICULTIES.has(difficulty)) return new Uint16Array(CELLS);

  const cached = noteConflictCache.get(board);
  if (cached && cached.difficulty === difficulty) return cached.masks;

  const masks = new Uint16Array(CELLS);
  for (let i = 0; i < CELLS; i += 1) {
    if (board.values[i] !== 0) continue;
    const notes = board.notes[i];
    if (!notes) continue;
    let mask = 0;
    const peers = PEERS[i];
    for (let k = 0; k < peers.length; k += 1) {
      const peer = peers[k];
      if (board.givens[peer] === 0) continue;
      const digit = board.values[peer];
      if (digit !== 0 && (notes & (1 << digit)) !== 0) mask |= 1 << digit;
    }
    masks[i] = mask;
  }
  noteConflictCache.set(board, { difficulty, masks });
  return masks;
}

export function elapsedMs(game, now) {
  if (!game) return 0;
  const timer = game.timer || { elapsedMs: 0, runningSince: null };
  const base = Math.max(0, timer.elapsedMs || 0);
  if (timer.runningSince === null || timer.runningSince === undefined) return base;
  return base + Math.max(0, now - timer.runningSince);
}

export function remainingCounts(game) {
  const counts = {};
  for (let digit = 1; digit <= 9; digit += 1) counts[digit] = 9;
  if (game && game.board) {
    for (let i = 0; i < CELLS; i += 1) {
      const value = game.board.values[i];
      if (value >= 1 && value <= 9 && counts[value] > 0) counts[value] -= 1;
    }
  }
  return counts;
}

export function cellView(state, index) {
  const game = state && state.game;
  const fallback = {
    value: 0,
    notes: [],
    notesMask: 0,
    noteConflicts: 0,
    given: false,
    conflict: false,
    selected: false,
    peer: false,
    sameDigit: false,
    editable: false,
  };
  if (!game || index < 0 || index >= CELLS) return fallback;

  const value = game.board.values[index];
  const notesMask = game.board.notes[index];
  const selected = game.selection === index;
  const hasSelection =
    Number.isInteger(game.selection) && game.selection >= 0 && game.selection < CELLS;
  const peer = hasSelection && !selected && PEERS[game.selection].includes(index);
  const sameDigit =
    hasSelection &&
    !selected &&
    value !== 0 &&
    game.board.values[game.selection] !== 0 &&
    value === game.board.values[game.selection];

  return {
    value,
    notes: digitsOf(notesMask & ALL_DIGITS),
    notesMask,
    noteConflicts: noteConflictsFor(game, state.settings)[index] || 0,
    given: game.board.givens[index] !== 0,
    conflict: conflictsFor(game.board).has(index),
    selected,
    peer,
    sameDigit,
    editable: game.board.givens[index] === 0 && game.phase === 'playing',
  };
}

export function canUndo(state) {
  const game = state && state.game;
  if (!game || game.phase === 'completed') return false;
  return Array.isArray(game.history) && game.history.length > 0;
}

export function canRedo(state) {
  const game = state && state.game;
  if (!game || game.phase === 'completed') return false;
  return Array.isArray(game.future) && game.future.length > 0;
}

export function canHint(state) {
  const game = state && state.game;
  if (!game || game.phase !== 'playing') return false;
  if (state.hint) return false;
  return (game.hintsUsed || 0) < HINT_LIMIT;
}

export function resolveTheme(settings, prefersDark) {
  const theme = settings && settings.theme;
  if (theme === 'light') return 'light';
  if (theme === 'dark') return 'dark';
  return prefersDark ? 'dark' : 'light';
}
