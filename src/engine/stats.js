/**
 * Pure statistics updates. Storage is responsible for persisting the result.
 */

export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard', 'expert']);

function emptyCounts() {
  return { easy: 0, medium: 0, hard: 0, expert: 0 };
}

function emptyBests() {
  return { easy: null, medium: null, hard: null, expert: null };
}

export function emptyStats() {
  return {
    started: emptyCounts(),
    completed: emptyCounts(),
    bestMs: emptyBests(),
    totalMistakes: 0,
    totalHints: 0,
    lastCompletedAt: null,
  };
}

function assertDifficulty(difficulty) {
  if (!DIFFICULTIES.includes(difficulty)) {
    throw new RangeError(`unknown difficulty: ${String(difficulty)}`);
  }
}

export function recordStarted(stats, difficulty, now) {
  assertDifficulty(difficulty);
  void now;
  return {
    ...stats,
    started: { ...stats.started, [difficulty]: stats.started[difficulty] + 1 },
  };
}

export function recordCompleted(stats, result, now) {
  const { difficulty } = result;
  assertDifficulty(difficulty);
  const next = {
    ...stats,
    completed: { ...stats.completed },
    bestMs: { ...stats.bestMs },
  };
  next.completed[difficulty] += 1;
  next.totalMistakes += result.mistakes || 0;
  next.totalHints += result.hintsUsed || 0;
  next.lastCompletedAt = now;

  const clean =
    (result.hintsUsed || 0) === 0 &&
    (result.reveals || 0) === 0 &&
    (result.mistakes || 0) === 0;
  const timerEnabled = result.timerEnabled !== false;
  const elapsedMs = Number.isFinite(result.elapsedMs) ? result.elapsedMs : null;

  if (clean && timerEnabled && elapsedMs !== null && elapsedMs > 0) {
    const best = next.bestMs[difficulty];
    if (best === null || best === undefined || elapsedMs < best) {
      next.bestMs[difficulty] = elapsedMs;
    }
  }
  return next;
}
