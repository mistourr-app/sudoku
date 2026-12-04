/**
 * Seeded puzzle generator.
 *
 * A full grid is built with randomised MRV backtracking, then clues are removed
 * while uniqueness (limit = 2) is preserved. The final puzzle must be solvable
 * by the supported logical techniques and land in the tier range of the
 * requested profile. If that cannot be achieved within the budget the generator
 * throws instead of pretending the puzzle has the requested tier.
 */

import { ALL_DIGITS, CELLS, digitsOf, popcount } from './grid.js';
import { labelForTier, rate } from './rater.js';
import { countSolutions } from './solver.js';
import { mulberry32, shuffle } from './rng.js';

export const ALGO_VERSION = 1;

export const PROFILES = Object.freeze({
  easy: Object.freeze({
    difficulty: 'easy',
    minTier: 1,
    maxTier: 1,
    minClues: 52,
    maxClues: 56,
    maxAttempts: 16,
  }),
  medium: Object.freeze({
    difficulty: 'medium',
    minTier: 1,
    maxTier: 2,
    minClues: 48,
    maxClues: 50,
    maxAttempts: 16,
  }),
  hard: Object.freeze({
    difficulty: 'hard',
    minTier: 3,
    maxTier: 4,
    minClues: 30,
    maxClues: 38,
    maxAttempts: 200,
  }),
  expert: Object.freeze({
    difficulty: 'expert',
    minTier: 5,
    maxTier: 6,
    minClues: 26,
    maxClues: 34,
    maxAttempts: 200,
  }),
});

export class GenerationError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'GenerationError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Build a complete valid grid with randomized MRV backtracking. This produces
 * a wider variety of solution grids than permuting one base pattern, which
 * matters for reaching the higher difficulty tiers honestly.
 */
export function fillGrid(rng) {
  if (typeof rng !== 'function') throw new TypeError('fillGrid requires an RNG function');
  const values = new Uint8Array(CELLS);
  const rowMasks = new Uint16Array(9);
  const colMasks = new Uint16Array(9);
  const boxMasks = new Uint16Array(9);

  const boxIndex = (index) => Math.floor(index / 27) * 3 + Math.floor((index % 9) / 3);

  const search = () => {
    let bestCell = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let index = 0; index < CELLS; index += 1) {
      if (values[index] !== 0) continue;
      const row = Math.floor(index / 9);
      const col = index % 9;
      const mask =
        ALL_DIGITS & ~(rowMasks[row] | colMasks[col] | boxMasks[boxIndex(index)]);
      const count = popcount(mask);
      if (count === 0) return false;
      if (count < bestCount) {
        bestCell = index;
        bestMask = mask;
        bestCount = count;
        if (count === 1) break;
      }
    }
    if (bestCell === -1) return true;

    const row = Math.floor(bestCell / 9);
    const col = bestCell % 9;
    const box = boxIndex(bestCell);
    const digits = shuffle(rng, digitsOf(bestMask));
    for (const digit of digits) {
      const bit = 1 << digit;
      values[bestCell] = digit;
      rowMasks[row] |= bit;
      colMasks[col] |= bit;
      boxMasks[box] |= bit;
      if (search()) return true;
      values[bestCell] = 0;
      rowMasks[row] &= ~bit;
      colMasks[col] &= ~bit;
      boxMasks[box] &= ~bit;
    }
    return false;
  };

  if (!search()) throw new Error('fillGrid failed to build a complete grid');
  return values;
}

function countClues(givens) {
  let count = 0;
  for (let i = 0; i < CELLS; i += 1) if (givens[i] !== 0) count += 1;
  return count;
}

function removalOrder(rng) {
  const pairs = [];
  for (let i = 0; i < 40; i += 1) pairs.push([i, 80 - i]);
  const pairOrder = shuffle(rng, pairs);
  const singles = shuffle(
    rng,
    Array.from({ length: CELLS }, (_, index) => index),
  ).map((cell) => [cell]);
  return [...pairOrder, [40], ...singles];
}

function tryUnique(givens, deadline, checkBudgetMs = 160) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return false;
  const result = countSolutions(givens, 2, {
    budgetMs: Math.max(1, Math.min(checkBudgetMs, remaining)),
  });
  return !result.aborted && result.count === 1;
}

function removeGroup(givens, group) {
  let changed = false;
  for (const cell of group) {
    if (givens[cell] !== 0) {
      givens[cell] = 0;
      changed = true;
    }
  }
  return changed;
}

function restoreGroup(givens, solution, group) {
  for (const cell of group) givens[cell] = solution[cell];
}

function makeCandidate(solution, givens, rating, clues) {
  return {
    solution,
    givens,
    rating: {
      tier: rating.tier,
      label: rating.label,
      solved: rating.solved,
      clueCount: clues,
    },
    clueCount: clues,
  };
}

function tierDistance(rating, profile) {
  if (!rating.solved) return 100;
  if (rating.tier < profile.minTier) return profile.minTier - rating.tier;
  if (rating.tier > profile.maxTier) return rating.tier - profile.maxTier;
  return 0;
}

function inProfile(candidate, profile) {
  return (
    candidate.rating.solved &&
    candidate.rating.tier >= profile.minTier &&
    candidate.rating.tier <= profile.maxTier &&
    candidate.clueCount >= profile.minClues &&
    candidate.clueCount <= profile.maxClues
  );
}

function buildAttempt(profile, rng, deadline, onProgress, attempt, start) {
  const solution = fillGrid(rng);
  onProgress?.({ phase: 'fill', attempt, elapsedMs: Date.now() - start });
  const givens = Uint8Array.from(solution);
  const order = removalOrder(rng);
  const removed = [];
  let next = 0;
  let clues = 81;

  const tryRemove = () => {
    while (next < order.length) {
      const group = order[next];
      next += 1;
      if (clues - group.length < profile.minClues) continue;
      const removable = group.some((cell) => givens[cell] !== 0);
      if (!removable) continue;
      if (Date.now() > deadline) return false;
      if (!removeGroup(givens, group)) continue;
      if (tryUnique(givens, deadline)) {
        clues = countClues(givens);
        removed.push(group);
        return true;
      }
      restoreGroup(givens, solution, group);
    }
    return false;
  };

  // Dig to the profile's clue floor. Starting from the hardest version of the
  // grid lets the local search add clues back to land exactly on a tier.
  while (clues > profile.minClues) {
    if (!tryRemove()) break;
  }

  onProgress?.({ phase: 'dig', attempt, elapsedMs: Date.now() - start });
  let rating = rate(givens);
  onProgress?.({ phase: 'rate', attempt, elapsedMs: Date.now() - start });

  let best = makeCandidate(solution, Uint8Array.from(givens), rating, clues);
  if (inProfile(best, profile)) return best;
  if (clues > profile.maxClues) return best;
  if (rating.solved && rating.tier < profile.minTier) return best;

  const cellsRemoved = [];
  for (const group of removed) {
    for (const cell of group) cellsRemoved.push(cell);
  }

  // Too hard or not solvable by the supported techniques: try adding one
  // removed clue at a time. This is the step that reliably turns a nearly
  // minimal puzzle into a hard (5-6) or medium (3-4) puzzle.
  for (let i = cellsRemoved.length - 1; i >= 0; i -= 1) {
    if (Date.now() > deadline) break;
    const cell = cellsRemoved[i];
    if (givens[cell] !== 0) continue;
    givens[cell] = solution[cell];
    const nextRating = rate(givens);
    const candidate = makeCandidate(solution, Uint8Array.from(givens), nextRating, clues + 1);
    if (inProfile(candidate, profile)) return candidate;
    if (tierDistance(candidate.rating, profile) < tierDistance(best.rating, profile)) best = candidate;
    givens[cell] = 0;
  }

  // A whole removed pair can also change the required tier.
  for (let i = removed.length - 1; i >= 0; i -= 1) {
    if (Date.now() > deadline) break;
    const group = removed[i];
    if (group.length < 2) continue;
    if (group.some((cell) => givens[cell] !== 0)) continue;
    restoreGroup(givens, solution, group);
    const nextRating = rate(givens);
    const candidate = makeCandidate(
      solution,
      Uint8Array.from(givens),
      nextRating,
      clues + group.length,
    );
    if (inProfile(candidate, profile)) return candidate;
    if (tierDistance(candidate.rating, profile) < tierDistance(best.rating, profile)) best = candidate;
    for (const cell of group) givens[cell] = 0;
  }

  return best;
}

export function generatePuzzle(options = {}) {
  const {
    difficulty,
    seed,
    budgetMs = 1500,
    onProgress,
  } = options;

  const profile = PROFILES[difficulty];
  if (!profile) {
    throw new GenerationError('INVALID_DIFFICULTY', `unknown difficulty: ${String(difficulty)}`, {
      difficulty,
    });
  }
  if (seed === undefined || seed === null || seed === '') {
    throw new GenerationError('SEED_REQUIRED', 'generatePuzzle requires a uint32 seed');
  }
  const seedNumber = Number(seed);
  if (!Number.isFinite(seedNumber)) {
    throw new GenerationError('SEED_REQUIRED', 'generatePuzzle requires a uint32 seed', { seed });
  }
  const normalizedSeed = seedNumber >>> 0;
  const rng = mulberry32(normalizedSeed);
  const start = Date.now();
  const budget = Number.isFinite(budgetMs) ? Math.max(0, budgetMs) : 1500;
  const deadline = start + budget;
  if (budget <= 0) {
    throw new GenerationError('NO_PUZZLE', `could not generate a ${difficulty} puzzle within the budget`, {
      difficulty,
      seed: normalizedSeed,
      attempts: 0,
      elapsedMs: 0,
      bestTier: null,
      bestClueCount: null,
    });
  }

  let attempts = 0;
  let best = null;

  for (let attempt = 1; attempt <= profile.maxAttempts; attempt += 1) {
    if (Date.now() > deadline) break;
    attempts = attempt;
    const candidate = buildAttempt(profile, rng, deadline, onProgress, attempt, start);
    if (inProfile(candidate, profile)) {
      return {
        givens: candidate.givens,
        solution: candidate.solution,
        difficulty,
        seed: normalizedSeed,
        algoVersion: ALGO_VERSION,
        rating: candidate.rating,
        attempts,
        elapsedMs: Date.now() - start,
      };
    }
    if (
      best === null ||
      tierDistance(candidate.rating, profile) < tierDistance(best.rating, profile)
    ) {
      best = candidate;
    }
  }

  throw new GenerationError(
    'NO_PUZZLE',
    `could not generate a ${difficulty} puzzle within the budget`,
    {
      difficulty,
      seed: normalizedSeed,
      attempts,
      elapsedMs: Date.now() - start,
      bestTier: best ? best.rating.tier : null,
      bestClueCount: best ? best.clueCount : null,
    },
  );
}

export function ratingLabel(tier) {
  return labelForTier(tier);
}
