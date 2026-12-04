/**
 * Module worker for puzzle generation and validation.
 * It imports only engine modules; no DOM, storage or i18n.
 */

import { generatePuzzle } from '../engine/generator.js';
import { parseGrid, formatGrid } from '../engine/grid.js';
import { countSolutions } from '../engine/solver.js';
import { rate } from '../engine/rater.js';

const PROTOCOL = 1;
const cancelled = new Set();

function post(message) {
  self.postMessage(message);
}

function progress(id, data) {
  post({
    type: 'progress',
    id,
    phase: data?.phase || 'rate',
    attempt: data?.attempt || 0,
    elapsedMs: data?.elapsedMs || 0,
  });
}

function errorFor(id, error, code = 'generation-failed') {
  post({
    type: 'error',
    id,
    code,
    message: error instanceof Error ? error.message : String(error || 'Generation failed.'),
  });
}

self.addEventListener('message', (event) => {
  const message = event.data;
  if (!message || typeof message.type !== 'string') {
    post({ type: 'error', id: message?.id ?? 0, code: 'bad-request', message: 'Unknown request.' });
    return;
  }

  if (message.type === 'cancel') {
    cancelled.add(message.id);
    // A running synchronous generation cannot observe this until it returns.
    return;
  }

  if (message.type === 'generate') {
    const { id, difficulty, seed, budgetMs = 2500 } = message;
    if (!id || !difficulty || !Number.isFinite(seed)) {
      errorFor(id || 0, 'Invalid generate request.', 'bad-request');
      return;
    }
    if (cancelled.has(id)) {
      cancelled.delete(id);
      post({ type: 'cancelled', id });
      return;
    }
    try {
      const puzzle = generatePuzzle({
        difficulty,
        seed,
        budgetMs,
        onProgress: (data) => {
          if (cancelled.has(id)) return;
          progress(id, data);
        },
      });
      if (cancelled.has(id)) {
        cancelled.delete(id);
        post({ type: 'cancelled', id });
        return;
      }
      post({
        type: 'result',
        id,
        payload: {
          givens: formatGrid(puzzle.givens),
          solution: formatGrid(puzzle.solution),
          difficulty: puzzle.difficulty || difficulty,
          seed: puzzle.seed ?? seed,
          algoVersion: puzzle.algoVersion ?? 1,
          rating: puzzle.rating || null,
          attempts: puzzle.attempts ?? 0,
          elapsedMs: puzzle.elapsedMs ?? 0,
        },
      });
    } catch (error) {
      errorFor(id, error);
    }
    return;
  }

  if (message.type === 'validate') {
    const { id, givens } = message;
    if (!id) {
      errorFor(0, 'Invalid validate request.', 'bad-request');
      return;
    }
    try {
      const values = parseGrid(givens);
      if (!values) {
        post({ type: 'validated', id, unique: false, solutions: 0 });
        return;
      }
      const result = countSolutions(values, 2, { budgetMs: 1500 });
      const unique = result.count === 1;
      let rating = null;
      if (unique) {
        try {
          rating = rate(values);
        } catch {
          rating = null;
        }
      }
      post({ type: 'validated', id, unique, solutions: result.count, rating });
    } catch (error) {
      errorFor(id, error, 'validation-failed');
    }
    return;
  }

  post({
    type: 'error',
    id: message.id ?? 0,
    code: 'bad-request',
    message: `Unknown message type: ${message.type}`,
  });
});

post({ type: 'ready', protocol: PROTOCOL });
