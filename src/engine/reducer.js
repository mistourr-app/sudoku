/**
 * Game reducer. It is deterministic when actions carry `now`; tests always do.
 * The current UI action creators omit `now` for digit/erase/hint actions, so
 * actionNow has a Date.now compatibility fallback. Storage and DOM are never
 * touched here.
 */

import {
  CELLS,
  colOf,
  isSolved,
  parseGrid,
  rowOf,
  sameValues,
} from './grid.js';
import {
  createBoard,
  erase as eraseCell,
  isGiven,
  setValue,
  toggleNote,
} from './board.js';
import { HISTORY_LIMIT, pushMove, redo as redoHistory, undo as undoHistory } from './history.js';
import { HINT_LIMIT, applyHint, findHint } from './hints.js';
import {
  DIFFICULTIES,
  emptyStats,
  recordCompleted,
  recordStarted,
} from './stats.js';

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system',
  digitSize: 'm',
  highlightConflicts: true,
  highlightSameDigits: true,
  autoClearNotes: true,
  reduceMotion: 'system',
  timer: true,
  sound: true,
  music: true,
  haptics: true,
  volume: 100,
  locale: 'en',
  lastDifficulty: 'easy',
});

const DIALOGS = new Set(['new', 'settings', 'result', 'reset', 'pause']);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function normalizeValues(input) {
  if (typeof input === 'string') return parseGrid(input);
  if (input && input.length === CELLS) return Uint8Array.from(input);
  return null;
}

function normalizePuzzle(puzzle) {
  if (!puzzle || typeof puzzle !== 'object') throw new TypeError('puzzle is required');
  const givens = normalizeValues(puzzle.givens);
  const solution = normalizeValues(puzzle.solution);
  if (!givens) throw new TypeError('puzzle.givens must contain 81 cells');
  if (!solution) throw new TypeError('puzzle.solution must contain 81 cells');
  let clueCount = 0;
  for (let i = 0; i < CELLS; i += 1) if (givens[i] !== 0) clueCount += 1;
  const rating = puzzle.rating || {
    tier: null,
    label: null,
    solved: false,
    clueCount,
  };
  return {
    ...puzzle,
    givens,
    solution,
    rating: { ...rating, clueCount: rating.clueCount ?? clueCount },
  };
}

function normalizeNotes(input) {
  if (!input) return new Uint16Array(CELLS);
  if (input instanceof Uint16Array) return Uint16Array.from(input);
  if (input.length !== CELLS) return null;
  return Uint16Array.from(input);
}

function normalizeSavedGame(saved) {
  if (!saved || typeof saved !== 'object') return null;
  if (saved.phase === 'completed') return null;
  let puzzle;
  try {
    puzzle = normalizePuzzle(saved.puzzle);
  } catch {
    return null;
  }
  const values = saved.board ? normalizeValues(saved.board.values) : null;
  const notes = saved.board ? normalizeNotes(saved.board.notes) : null;
  if (!values || !notes) return null;

  const elapsed = Number.isFinite(saved.timer && saved.timer.elapsedMs)
    ? Math.max(0, saved.timer.elapsedMs)
    : 0;
  let hasNotes = false;
  for (let i = 0; i < CELLS; i += 1) {
    if (notes[i] !== 0) {
      hasNotes = true;
      break;
    }
  }
  const hasProgress =
    saved.startCounted === true ||
    elapsed > 0 ||
    hasNotes ||
    (saved.hintsUsed || 0) > 0 ||
    (saved.mistakes || 0) > 0 ||
    !sameValues(values, puzzle.givens);

  return {
    ...saved,
    puzzle,
    board: { givens: puzzle.givens, values, notes },
    phase: 'paused',
    selection: null,
    history: [],
    future: [],
    hint: null,
    timer: { elapsedMs: elapsed, runningSince: null, started: saved.timer?.started === true || elapsed > 0 },
    startCounted: hasProgress,
    completedAt: null,
    startedAt: saved.startedAt || 0,
    mistakes: saved.mistakes || 0,
    hintsUsed: saved.hintsUsed || 0,
    reveals: saved.reveals || 0,
  };
}

function mergeSettings(settings) {
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

export function createInitialState({ settings, stats, now, savedGame } = {}) {
  void now;
  return {
    boot: 'ready',
    settings: mergeSettings(settings),
    stats: stats || emptyStats(),
    game: normalizeSavedGame(savedGame),
    pending: null,
    hint: null,
    ui: { dialog: null, updateReady: false },
    error: null,
  };
}

function elapsedFor(game, now) {
  if (!game) return 0;
  const timer = game.timer || { elapsedMs: 0, runningSince: null };
  const base = Math.max(0, timer.elapsedMs || 0);
  if (timer.runningSince === null || timer.runningSince === undefined) return base;
  return base + Math.max(0, now - timer.runningSince);
}

function startTimer(game, stats, now) {
  let next = game;
  let nextStats = stats;
  if (!next.timer.started) {
    next = {
      ...next,
      timer: { ...next.timer, started: true, runningSince: now },
    };
  } else if (next.timer.runningSince === null) {
    next = {
      ...next,
      timer: { ...next.timer, runningSince: now },
    };
  }
  if (!next.startCounted) {
    nextStats = recordStarted(nextStats, next.puzzle.difficulty, now);
    next = { ...next, startCounted: true };
  }
  return { game: next, stats: nextStats };
}

function solutionMatches(board, puzzle) {
  if (puzzle.solution && puzzle.solution.length === CELLS) {
    return sameValues(board.values, puzzle.solution);
  }
  return isSolved(board.values);
}

function finishIfSolved(state, game, stats, now) {
  let nextGame = game;
  let nextStats = stats;
  if (!solutionMatches(nextGame.board, nextGame.puzzle)) {
    return { game: nextGame, stats: nextStats };
  }
  const elapsedMs = elapsedFor(nextGame, now);
  nextGame = {
    ...nextGame,
    phase: 'completed',
    completedAt: now,
    timer: { elapsedMs, runningSince: null, started: true },
  };
  nextStats = recordCompleted(
    nextStats,
    {
      difficulty: nextGame.puzzle.difficulty,
      elapsedMs,
      hintsUsed: nextGame.hintsUsed,
      reveals: nextGame.reveals,
      mistakes: nextGame.mistakes,
      timerEnabled: state.settings.timer !== false,
    },
    now,
  );
  return { game: nextGame, stats: nextStats };
}

function commitMove(state, game, move, now) {
  const pushed = pushMove(game.history, game.future, { ...move, at: now });
  let nextGame = {
    ...game,
    board: game.board,
    history: pushed.history,
    future: pushed.future,
  };
  const started = startTimer(nextGame, state.stats, now);
  nextGame = started.game;
  const finished = finishIfSolved(state, nextGame, started.stats, now);
  return {
    ...state,
    game: finished.game,
    stats: finished.stats,
    hint: null,
    error: null,
  };
}

function actionNow(action, state) {
  const now = read(action, 'now');
  if (Number.isFinite(now)) return now;
  // Compatibility: the current UI action creators omit `now` for digit/erase
  // and hint actions. Prefer explicit action.now; this fallback keeps the
  // timer usable until those actions pass it.
  return Date.now();
}

function read(action, key) {
  if (action[key] !== undefined) return action[key];
  if (action.payload && action.payload[key] !== undefined) return action.payload[key];
  return undefined;
}

function isPlaying(state) {
  return state.game && state.game.phase === 'playing';
}

export function reducer(state, action) {
  if (!action || typeof action.type !== 'string') return state;

  switch (action.type) {
    case 'BOOT': {
      const savedGame = read(action, 'savedGame');
      let game = null;
      if (savedGame) {
        game = normalizeSavedGame(savedGame);
      } else if (state.game) {
        game = state.game;
      }
      return {
        ...state,
        boot: 'ready',
        settings: mergeSettings(read(action, 'settings') ?? state.settings),
        stats: read(action, 'stats') || state.stats,
        game,
        pending: null,
        hint: null,
        ui: { ...state.ui, dialog: null },
        error: null,
      };
    }

    case 'NEW_GAME_REQUEST': {
      const difficulty = read(action, 'difficulty');
      if (!DIFFICULTIES.includes(difficulty)) return state;
      const now = read(action, 'now');
      return {
        ...state,
        pending: {
          difficulty,
          startedAt: Number.isFinite(now) ? now : 0,
        },
        hint: null,
        error: null,
        ui: { ...state.ui, dialog: null },
      };
    }

    case 'GAME_READY': {
      let puzzle;
      try {
        puzzle = normalizePuzzle(read(action, 'puzzle'));
      } catch (error) {
        return {
          ...state,
          pending: null,
          error: error instanceof Error ? error.message : 'invalid puzzle',
        };
      }
      const now = read(action, 'now');
      const readyAt = Number.isFinite(now) ? now : 0;
      const game = {
        id: puzzle.id || `g${puzzle.seed ?? 0}-${readyAt.toString(36)}`,
        puzzle,
        board: createBoard(puzzle.givens),
        phase: 'playing',
        selection: null,
        notesMode: false,
        mistakes: 0,
        hintsUsed: 0,
        reveals: 0,
        timer: { elapsedMs: 0, runningSince: null, started: false },
        history: [],
        future: [],
        startCounted: false,
        startedAt: readyAt,
        completedAt: null,
      };
      return {
        ...state,
        game,
        pending: null,
        hint: null,
        error: null,
        ui: { ...state.ui, dialog: null },
      };
    }

    case 'GAME_ERROR': {
      return {
        ...state,
        pending: null,
        error: read(action, 'message') || 'generation failed',
      };
    }

    case 'SELECT': {
      const index = read(action, 'index');
      if (!isPlaying(state)) return state;
      if (!Number.isInteger(index) || index < 0 || index >= CELLS) {
        return state;
      }
      if (state.game.selection === index && !state.hint) return state;
      return {
        ...state,
        game: { ...state.game, selection: index },
        hint: null,
      };
    }

    case 'MOVE_SELECTION': {
      if (!isPlaying(state)) return state;
      const dr = Number.isInteger(read(action, 'dr')) ? read(action, 'dr') : 0;
      const dc = Number.isInteger(read(action, 'dc')) ? read(action, 'dc') : 0;
      if (dr === 0 && dc === 0) return state;
      const current = state.game.selection ?? 0;
      const row = clamp(rowOf(current) + dr, 0, 8);
      const col = clamp(colOf(current) + dc, 0, 8);
      const index = row * 9 + col;
      return {
        ...state,
        game: { ...state.game, selection: index },
        hint: null,
      };
    }

    case 'INPUT_DIGIT': {
      if (!isPlaying(state)) return state;
      const digit = read(action, 'digit');
      if (!Number.isInteger(digit) || digit < 1 || digit > 9) return state;
      const index = state.game.selection;
      if (index === null || index === undefined) return state;
      if (isGiven(state.game.board, index)) return state;
      const now = actionNow(action, state);
      let result;
      if (state.game.notesMode) {
        result = toggleNote(state.game.board, index, digit, { at: now });
      } else if (state.game.board.values[index] === digit) {
        result = eraseCell(state.game.board, index, { at: now });
      } else {
        result = setValue(state.game.board, index, digit, {
          autoClearNotes: state.settings.autoClearNotes !== false,
          at: now,
        });
      }
      if (!result.accepted) return state;
      return commitMove(state, { ...state.game, board: result.board }, result.patch, now);
    }

    case 'ERASE': {
      if (!isPlaying(state)) return state;
      const index = state.game.selection;
      if (index === null || index === undefined) return state;
      if (isGiven(state.game.board, index)) return state;
      const now = actionNow(action, state);
      const result = eraseCell(state.game.board, index, { at: now });
      if (!result.accepted) return state;
      return commitMove(state, { ...state.game, board: result.board }, result.patch, now);
    }

    case 'TOGGLE_NOTES_MODE': {
      if (!isPlaying(state)) return state;
      return {
        ...state,
        game: { ...state.game, notesMode: !state.game.notesMode },
        hint: null,
      };
    }

    case 'UNDO': {
      if (!state.game || state.game.phase === 'completed') return state;
      if (!Array.isArray(state.game.history) || state.game.history.length === 0) return state;
      const game = undoHistory(state.game);
      return { ...state, game, hint: null, error: null };
    }

    case 'REDO': {
      if (!state.game || state.game.phase === 'completed') return state;
      if (!Array.isArray(state.game.future) || state.game.future.length === 0) return state;
      const game = redoHistory(state.game);
      return { ...state, game, hint: null, error: null };
    }

    case 'PAUSE': {
      if (!state.game || state.game.phase !== 'playing') return state;
      const now = actionNow(action, state);
      const elapsedMs = elapsedFor(state.game, now);
      return {
        ...state,
        game: {
          ...state.game,
          phase: 'paused',
          timer: { elapsedMs, runningSince: null, started: state.game.timer.started },
        },
        hint: null,
      };
    }

    case 'RESUME': {
      if (!state.game || state.game.phase !== 'paused') return state;
      const now = actionNow(action, state);
      return {
        ...state,
        game: {
          ...state.game,
          phase: 'playing',
          timer: {
            ...state.game.timer,
            runningSince: state.game.timer.started ? now : null,
          },
        },
        hint: null,
        error: null,
      };
    }

    case 'TICK':
      return state;

    case 'HINT': {
      if (!isPlaying(state)) return state;
      if (state.game.hintsUsed >= HINT_LIMIT) return state;
      if (state.hint) return state;
      const hint = findHint(state.game);
      if (!hint) return state;
      // The counter belongs to applied hints. Merely showing or dismissing a
      // hint must not spend one of the three.
      return { ...state, hint, error: null };
    }

    case 'APPLY_HINT': {
      if (!isPlaying(state) || !state.hint) return state;
      const now = actionNow(action, state);
      const result = applyHint(state.game, state.hint);
      if (!result.move) {
        return { ...state, hint: null };
      }
      return commitMove(
        state,
        {
          ...state.game,
          board: result.board,
          hintsUsed: state.game.hintsUsed + 1,
          reveals: state.game.reveals + (state.hint.kind === 'reveal' ? 1 : 0),
        },
        result.move,
        now,
      );
    }

    case 'SET_SETTING': {
      const key = read(action, 'key');
      if (!key) return state;
      const value = read(action, 'value');
      const validators = {
        theme: (v) => v === 'system' || v === 'light' || v === 'dark',
        digitSize: (v) => v === 's' || v === 'm' || v === 'l',
        highlightConflicts: (v) => typeof v === 'boolean',
        highlightSameDigits: (v) => typeof v === 'boolean',
        autoClearNotes: (v) => typeof v === 'boolean',
        reduceMotion: (v) => v === 'system' || v === 'on' || v === 'off' || v === 'reduced',
        timer: (v) => typeof v === 'boolean',
        sound: (v) => typeof v === 'boolean',
        music: (v) => typeof v === 'boolean',
        haptics: (v) => typeof v === 'boolean',
        volume: (v) => Number.isInteger(v) && v >= 0 && v <= 100,
        locale: (v) => v === 'en' || v === 'ru',
        lastDifficulty: (v) => DIFFICULTIES.includes(v),
      };
      if (!validators[key] || !validators[key](value)) return state;
      return {
        ...state,
        settings: { ...state.settings, [key]: value },
      };
    }

    case 'OPEN_DIALOG': {
      const name = read(action, 'name');
      if (!DIALOGS.has(name)) return state;
      return { ...state, ui: { ...state.ui, dialog: name } };
    }

    case 'CLOSE_DIALOG':
      return { ...state, ui: { ...state.ui, dialog: null } };

    case 'RESET_GAME': {
      if (!state.game) return state;
      const now = read(action, 'now');
      const resetAt = Number.isFinite(now) ? now : 0;
      return {
        ...state,
        game: {
          ...state.game,
          board: createBoard(state.game.puzzle.givens),
          phase: 'playing',
          selection: null,
          notesMode: false,
          mistakes: 0,
          hintsUsed: 0,
          reveals: 0,
          timer: { elapsedMs: 0, runningSince: null, started: false },
          history: [],
          future: [],
          startedAt: resetAt,
          completedAt: null,
          startCounted: state.game.startCounted,
        },
        hint: null,
        error: null,
        ui: { ...state.ui, dialog: null },
      };
    }

    case 'UPDATE_READY': {
      const value = read(action, 'value');
      const ready = value === undefined ? read(action, 'ready') : value;
      return {
        ...state,
        ui: { ...state.ui, updateReady: Boolean(ready) },
      };
    }

    case 'CLEAR_ERROR':
      return state.error === null ? state : { ...state, error: null };

    default:
      return state;
  }
}

export { HISTORY_LIMIT, HINT_LIMIT };
