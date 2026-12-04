/**
 * In-memory undo/redo history. Each entry is a board patch. History is not
 * persisted; after a reload the board position is restored but the stack is
 * intentionally empty.
 */

import { applyPatch } from './board.js';

export const HISTORY_LIMIT = 200;

export function pushMove(history, future, move) {
  const next = Array.isArray(history) ? history.slice() : [];
  next.push(move);
  if (next.length > HISTORY_LIMIT) {
    next.splice(0, next.length - HISTORY_LIMIT);
  }
  return { history: next, future: [] };
}

export function undo(game) {
  if (!game || !Array.isArray(game.history) || game.history.length === 0) return game;
  const move = game.history[game.history.length - 1];
  const board = applyPatch(game.board, move, 'before');
  return {
    ...game,
    board,
    history: game.history.slice(0, -1),
    future: [move, ...(game.future || [])],
  };
}

export function redo(game) {
  if (!game || !Array.isArray(game.future) || game.future.length === 0) return game;
  const move = game.future[0];
  const board = applyPatch(game.board, move, 'after');
  return {
    ...game,
    board,
    history: [...(game.history || []), move].slice(-HISTORY_LIMIT),
    future: game.future.slice(1),
  };
}
