/**
 * Deterministic sudoku solver: constraint propagation (naked and hidden
 * singles) plus MRV backtracking. Digits are always tried in ascending order.
 */

import {
  ALL_DIGITS,
  CELLS,
  PEERS,
  UNITS,
  digitsOf,
  findConflicts,
  popcount,
  singleDigit,
} from './grid.js';

const ABORT = Symbol('solver-abort');

function createState(values) {
  const givens = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i += 1) {
    const value = values[i];
    if (!Number.isInteger(value) || value < 0 || value > 9) {
      return { error: true };
    }
    givens[i] = value;
  }
  if (findConflicts(givens).length > 0) return { error: true };

  const masks = new Uint16Array(CELLS);
  for (let i = 0; i < CELLS; i += 1) {
    if (givens[i] !== 0) continue;
    let mask = ALL_DIGITS;
    const peers = PEERS[i];
    for (let p = 0; p < peers.length; p += 1) {
      const digit = givens[peers[p]];
      if (digit !== 0) mask &= ~(1 << digit);
    }
    if (mask === 0) return { error: true };
    masks[i] = mask;
  }
  return { values: givens, masks, error: false };
}

function trailMark(trail) {
  return trail.length;
}

function assign(state, index, digit, trail) {
  const { values, masks } = state;
  const bit = 1 << digit;
  if (values[index] !== 0 || (masks[index] & bit) === 0) return false;

  trail.push(index, values[index], masks[index]);
  values[index] = digit;
  masks[index] = 0;

  const peers = PEERS[index];
  for (let p = 0; p < peers.length; p += 1) {
    const peer = peers[p];
    if (values[peer] !== 0) continue;
    const oldMask = masks[peer];
    if ((oldMask & bit) !== 0) {
      const nextMask = oldMask & ~bit;
      trail.push(peer, 0, oldMask);
      masks[peer] = nextMask;
      if (nextMask === 0) return false;
    }
  }
  return true;
}

function restore(state, trail, mark) {
  for (let i = trail.length - 3; i >= mark; i -= 3) {
    const cell = trail[i];
    state.values[cell] = trail[i + 1];
    state.masks[cell] = trail[i + 2];
  }
  trail.length = mark;
}

function propagate(state, trail) {
  const { values, masks } = state;
  for (;;) {
    let assigned = false;

    for (let i = 0; i < CELLS; i += 1) {
      if (values[i] !== 0) continue;
      const count = popcount(masks[i]);
      if (count === 0) return false;
      if (count === 1) {
        const digit = singleDigit(masks[i]);
        if (!assign(state, i, digit, trail)) return false;
        assigned = true;
        break;
      }
    }

    if (!assigned) {
      for (let u = 0; u < UNITS.length; u += 1) {
        const unit = UNITS[u];
        let present = 0;
        for (let k = 0; k < unit.length; k += 1) {
          const digit = values[unit[k]];
          if (digit !== 0) present |= 1 << digit;
        }
        const missing = ALL_DIGITS & ~present;
        if (missing === 0) continue;
        let rest = missing;
        while (rest !== 0) {
          const bit = rest & -rest;
          const digit = 31 - Math.clz32(bit);
          let position = -1;
          let count = 0;
          for (let k = 0; k < unit.length; k += 1) {
            const cell = unit[k];
            if (values[cell] === 0 && (masks[cell] & bit) !== 0) {
              position = cell;
              count += 1;
              if (count > 1) break;
            }
          }
          if (count === 0) return false;
          if (count === 1) {
            if (!assign(state, position, digit, trail)) return false;
            assigned = true;
            break;
          }
          rest ^= bit;
        }
        if (assigned) break;
      }
    }

    if (!assigned) return true;
  }
}

function pickCell(state) {
  const { values, masks } = state;
  let best = -1;
  let bestCount = 10;
  for (let i = 0; i < CELLS; i += 1) {
    if (values[i] !== 0) continue;
    const count = popcount(masks[i]);
    if (count < bestCount) {
      best = i;
      bestCount = count;
      if (count === 2) break;
    }
  }
  return { index: best, count: bestCount };
}

function search(state, ctx) {
  const { values, masks } = state;
  ctx.nodes += 1;

  if (ctx.nodes === 1 || (ctx.nodes & 31) === 0) {
    if (ctx.maxNodes !== null && ctx.nodes > ctx.maxNodes) throw ABORT;
    if (ctx.budgetMs !== null && Date.now() >= ctx.deadline) throw ABORT;
  }
  if (ctx.maxNodes !== null && ctx.nodes > ctx.maxNodes) throw ABORT;

  const picked = pickCell(state);
  if (picked.index === -1) {
    if (ctx.solutions.length >= ctx.limit) return 0;
    ctx.solutions.push(Uint8Array.from(values));
    return 1;
  }
  if (picked.count === 0) return 0;

  let total = 0;
  const digits = digitsOf(masks[picked.index]);
  for (let d = 0; d < digits.length; d += 1) {
    if (ctx.solutions.length >= ctx.limit) break;
    const mark = trailMark(ctx.trail);
    if (assign(state, picked.index, digits[d], ctx.trail) && propagate(state, ctx.trail)) {
      total += search(state, ctx);
      if (ctx.solutions.length >= ctx.limit) {
        restore(state, ctx.trail, mark);
        return total;
      }
    }
    restore(state, ctx.trail, mark);
  }
  return total;
}

function run(values, limit, options) {
  const start = Date.now();
  const budgetMs = options.budgetMs === undefined ? 1000 : options.budgetMs;
  const maxNodes = options.maxNodes === undefined ? null : options.maxNodes;
  const ctx = {
    solutions: [],
    nodes: 0,
    limit,
    budgetMs: Number.isFinite(budgetMs) && budgetMs >= 0 ? budgetMs : null,
    deadline: start + (Number.isFinite(budgetMs) && budgetMs >= 0 ? budgetMs : 0),
    maxNodes: Number.isFinite(maxNodes) ? maxNodes : null,
    trail: [],
  };

  const state = createState(values);
  if (state.error) {
    return {
      status: 'unsolvable',
      solutions: [],
      nodes: 0,
      elapsedMs: Date.now() - start,
      aborted: false,
    };
  }

  let aborted = false;
  try {
    if (propagate(state, ctx.trail)) {
      let full = true;
      for (let i = 0; i < CELLS; i += 1) {
        if (state.values[i] === 0) {
          full = false;
          break;
        }
      }
      if (full) {
        ctx.solutions.push(Uint8Array.from(state.values));
      } else {
        search(state, ctx);
      }
    }
  } catch (error) {
    if (error !== ABORT) throw error;
    aborted = true;
  }

  return {
    status: ctx.solutions.length > 0 ? 'solved' : aborted ? 'aborted' : 'unsolvable',
    solutions: ctx.solutions,
    nodes: ctx.nodes,
    elapsedMs: Date.now() - start,
    aborted,
  };
}

export function solve(values, options = {}) {
  const result = run(values, 1, options);
  const solution = result.solutions.length > 0 ? result.solutions[0] : null;
  return {
    status: result.status,
    solution,
    nodes: result.nodes,
    elapsedMs: result.elapsedMs,
  };
}

export function countSolutions(values, limit = 2, options = {}) {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 1;
  const result = run(values, safeLimit, options);
  return {
    count: result.solutions.length,
    aborted: result.aborted,
    nodes: result.nodes,
    elapsedMs: result.elapsedMs,
  };
}

export function hasUniqueSolution(values, options = {}) {
  const result = countSolutions(values, 2, options);
  return !result.aborted && result.count === 1;
}
