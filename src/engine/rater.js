/**
 * Difficulty rating by the hardest technique actually required.
 * A puzzle that cannot be finished with the supported techniques is not
 * rated: { solved: false, tier: null }.
 */

import { CELLS, findConflicts } from './grid.js';
import { applyStep, createCandidateState, findStep } from './techniques.js';

const LABELS = [null, 'easy', 'easy', 'medium', 'medium', 'hard', 'hard', 'expert', 'expert'];

export function labelForTier(tier) {
  if (!Number.isInteger(tier) || tier < 1 || tier > 8) return null;
  return LABELS[tier];
}

function allFilled(values) {
  for (let i = 0; i < CELLS; i += 1) {
    if (values[i] === 0) return false;
  }
  return true;
}

export function rate(values) {
  const clueCount = values.reduce((count, value) => count + (value === 0 ? 0 : 1), 0);
  if (findConflicts(values).length > 0) {
    return {
      tier: null,
      label: null,
      solved: false,
      clueCount,
      steps: [],
      counts: {},
      maxTier: 0,
    };
  }

  const state = createCandidateState(values);
  const steps = [];
  const counts = {};
  let maxTier = 0;
  let guard = 0;
  let invalid = false;

  while (!allFilled(state.values)) {
    let hasEmpty = false;
    for (let i = 0; i < CELLS; i += 1) {
      if (state.values[i] === 0) {
        hasEmpty = true;
        if (state.masks[i] === 0) {
          invalid = true;
          break;
        }
      }
    }
    if (invalid || !hasEmpty) break;

    const step = findStep(state);
    if (!step) break;

    applyStep(state, step);
    steps.push(step);
    counts[step.technique] = (counts[step.technique] || 0) + 1;
    if (step.tier > maxTier) maxTier = step.tier;

    guard += 1;
    if (guard > 2000) {
      invalid = true;
      break;
    }
  }

  const solved = !invalid && allFilled(state.values) && findConflicts(state.values).length === 0;

  return {
    tier: solved ? maxTier : null,
    label: solved ? labelForTier(maxTier) : null,
    solved,
    clueCount,
    steps,
    counts,
    maxTier,
  };
}

export function nextStep(values) {
  const state = createCandidateState(values);
  return findStep(state);
}
