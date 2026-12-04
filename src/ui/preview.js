/**
 * Dev-only static preview. Used for layout screenshots before the engine is
 * present and for visual QA afterwards. Never runs without ?preview=....
 *
 * It deliberately contains a puzzle fixture, not an engine: no solving or
 * generation happens here.
 */

import { cloneSettings, DEFAULT_STATS } from '../storage/schema.js';

const PUZZLE = {
  difficulty: 'medium',
  seed: 2874433221,
  givens:
    '530070000600195000098000060800060003400803001700020006060000280000419005000080079',
  solution:
    '534678912672195348198342567859761423426853791713924856961537284287419635345286179',
};

function grid(text) {
  const out = new Uint8Array(81);
  for (let i = 0; i < 81; i += 1) out[i] = Number(text[i]) || 0;
  return out;
}

function valuesWithEntries(conflict = false) {
  const givens = grid(PUZZLE.givens);
  const solution = grid(PUZZLE.solution);
  const values = Uint8Array.from(givens);
  const entries = {
    2: solution[2],
    3: solution[3],
    5: solution[5],
    10: solution[10],
    11: solution[11],
    15: solution[15],
    18: solution[18],
    21: solution[21],
    24: solution[24],
    28: solution[28],
    30: solution[30],
    37: solution[37],
    42: solution[42],
    43: solution[43],
    50: solution[50],
    55: solution[55],
    60: solution[60],
    61: solution[61],
    66: solution[66],
    67: solution[67],
    68: solution[68],
    76: solution[76],
    78: solution[78],
    79: solution[79],
    80: solution[80],
  };
  for (const [index, value] of Object.entries(entries)) values[Number(index)] = value;
  if (conflict) values[7] = 5;
  return values;
}

function notesFor(values) {
  const notes = new Uint16Array(81);
  const draft = {
    40: (1 << 1) | (1 << 4) | (1 << 7),
    58: (1 << 1) | (1 << 9),
    73: (1 << 2) | (1 << 5) | (1 << 6),
  };
  for (const [index, mask] of Object.entries(draft)) {
    if (!values[Number(index)]) notes[Number(index)] = mask;
  }
  return notes;
}

function makeGame({ completed = false, conflict = false } = {}) {
  const givens = grid(PUZZLE.givens);
  const solution = grid(PUZZLE.solution);
  const values = completed ? Uint8Array.from(solution) : valuesWithEntries(conflict);
  const notes = completed ? new Uint16Array(81) : notesFor(values);
  return {
    id: 'preview-game',
    puzzle: {
      ...PUZZLE,
      givens,
      solution,
      algoVersion: 1,
      rating: { tier: 4, label: 'Medium', solved: true, clueCount: 32 },
      createdAt: Date.now() - 25 * 60 * 1000,
    },
    board: { givens, values, notes },
    phase: completed ? 'completed' : 'playing',
    selection: completed ? null : 40,
    notesMode: false,
    mistakes: 0,
    hintsUsed: completed ? 1 : 0,
    reveals: 0,
    timer: { elapsedMs: 754000, runningSince: null },
    history: completed ? [] : [{ kind: 'value' }, { kind: 'note' }, { kind: 'value' }],
    future: completed ? [] : [{ kind: 'value' }],
    startedAt: Date.now() - 26 * 60 * 1000,
    completedAt: completed ? Date.now() - 2 * 60 * 1000 : null,
  };
}

function makeStats() {
  const stats = {
    started: { easy: 12, medium: 7, hard: 3, expert: 1 },
    completed: { easy: 9, medium: 4, hard: 1, expert: 0 },
    bestMs: { easy: 343000, medium: 721000, hard: 1320000, expert: null },
    totalMistakes: 0,
    totalHints: 2,
    lastCompletedAt: Date.now() - 2 * 24 * 60 * 60 * 1000,
  };
  return { ...DEFAULT_STATS, ...stats };
}

function findConflicts(values) {
  const result = new Set();
  const units = [];
  for (let r = 0; r < 9; r += 1) units.push(Array.from({ length: 9 }, (_, c) => r * 9 + c));
  for (let c = 0; c < 9; c += 1) units.push(Array.from({ length: 9 }, (_, r) => r * 9 + c));
  for (let br = 0; br < 3; br += 1) {
    for (let bc = 0; bc < 3; bc += 1) {
      const unit = [];
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 3; c += 1) unit.push((br * 3 + r) * 9 + bc * 3 + c);
      }
      units.push(unit);
    }
  }
  for (const unit of units) {
    const byDigit = new Map();
    for (const index of unit) {
      const value = values[index];
      if (!value) continue;
      if (!byDigit.has(value)) byDigit.set(value, []);
      byDigit.get(value).push(index);
    }
    for (const list of byDigit.values()) {
      if (list.length > 1) for (const index of list) result.add(index);
    }
  }
  return result;
}

function remainingCounts(values) {
  const counts = {};
  for (let digit = 1; digit <= 9; digit += 1) {
    let seen = 0;
    for (let i = 0; i < 81; i += 1) if (values[i] === digit) seen += 1;
    counts[digit] = Math.max(0, 9 - seen);
  }
  return counts;
}

export function createPreview(kind = 'game') {
  const settings = cloneSettings();
  const stats = makeStats();
  let state;

  if (kind === 'home-empty') {
    state = {
      boot: 'ready',
      settings,
      stats,
      game: null,
      pending: null,
      hint: null,
      ui: { dialog: null, updateReady: false },
      error: null,
    };
  } else {
    const completed = kind === 'result';
    const conflict = kind === 'conflict';
    const game = makeGame({ completed, conflict });
    if (kind === 'paused' || kind === 'home') game.phase = 'paused';
    state = {
      boot: 'ready',
      settings,
      stats,
      game,
      pending: null,
      hint: null,
      ui: { dialog: null, updateReady: false },
      error: null,
    };
    if (kind === 'hint') {
      state.hint = {
        kind: 'technique',
        step: {
          tier: 1,
          technique: 'nakedSingle',
          placements: [{ index: 40, digit: 5 }],
          highlights: { cells: [40], units: [4, 12], digits: [5] },
        },
        placements: [{ index: 40, digit: 5 }],
        highlights: { cells: [40], units: [4, 12], digits: [5] },
        sayKey: 'hint.nakedSingle',
        params: { row: 5, col: 5, digit: 5 },
      };
      state.game.hintsUsed = 1;
    }
    if (kind === 'fresh') {
      state.game.selection = null;
      state.game.timer = { elapsedMs: 0, runningSince: null };
      state.game.history = [];
      state.game.future = [];
    }
  }

  const engine = {
    reducer(current, action) {
      if (action.type === 'SELECT') {
        if (!current.game) return current;
        const index = action.index ?? action.payload?.index;
        return { ...current, game: { ...current.game, selection: index } };
      }
      if (action.type === 'SET_SETTING') {
        const key = action.key ?? action.payload?.key;
        const value = action.value ?? action.payload?.value;
        return { ...current, settings: { ...current.settings, [key]: value } };
      }
      if (action.type === 'TOGGLE_NOTES_MODE' && current.game) {
        return { ...current, game: { ...current.game, notesMode: !current.game.notesMode } };
      }
      if (action.type === 'OPEN_DIALOG') return { ...current, ui: { ...current.ui, dialog: action.name } };
      if (action.type === 'CLOSE_DIALOG') return { ...current, ui: { ...current.ui, dialog: null } };
      if (action.type === 'PAUSE' && current.game) {
        return { ...current, game: { ...current.game, phase: 'paused' } };
      }
      if (action.type === 'RESUME' && current.game) {
        return { ...current, game: { ...current.game, phase: 'playing' } };
      }
      if (action.type === 'RESET_STATS') return { ...current, stats: { ...DEFAULT_STATS } };
      return current;
    },
    createInitialState: () => state,
    elapsedMs: (game) => Number(game?.timer?.elapsedMs) || 0,
    remainingCounts: (game) => remainingCounts(game?.board?.values || new Uint8Array(81)),
    canUndo: (game) => Boolean(game?.history?.length),
    canRedo: (game) => Boolean(game?.future?.length),
    canHint: (current) => (current?.game?.hintsUsed || 0) < 3,
    resolveTheme: (currentSettings, prefersDark) => {
      if (currentSettings?.theme === 'system') return prefersDark ? 'dark' : 'light';
      return currentSettings?.theme === 'dark' ? 'dark' : 'light';
    },
    findConflicts: (boardOrGame) =>
      findConflicts(
        boardOrGame?.board?.values || boardOrGame?.values || new Uint8Array(81),
      ),
    recordStarted: (s) => s,
    recordCompleted: (s) => s,
    emptyStats: () => ({ ...DEFAULT_STATS }),
  };

  const route = kind === 'home' || kind === 'home-empty' ? 'home' : 'game';
  if (kind === 'result') {
    state.stats = {
      ...state.stats,
      completed: { ...state.stats.completed, medium: 5 },
      bestMs: { ...state.stats.bestMs, medium: 721000 },
      lastCompletedAt: Date.now() - 60 * 1000,
    };
  }

  return { state, engine, route, kind };
}
