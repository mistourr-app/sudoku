/**
 * Composition root. Everything that knows about more than one layer lives here:
 * engine, store, storage, worker, screens, dialogs and browser lifecycle.
 */

import * as A from './state/actions.js';
import { createStore } from './state/store.js';
import { createStorage } from './storage/storage.js';
import { createAutosave } from './storage/autosave.js';
import {
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  cloneSettings,
  cloneStats,
  loadSettings,
  saveSettings,
  loadStats,
  saveStats,
  loadGame,
  saveGame,
  clearGame,
} from './storage/schema.js';
import { BRAND, formatDuration, hintCopy, initI18n, t } from './i18n/index.js';
import { createHomeView } from './ui/home.js';
import { createBoardView } from './ui/board.js';
import { createKeypadView } from './ui/keypad.js';
import { createToolbarView } from './ui/toolbar.js';
import { createStatusView } from './ui/status.js';
import { createHintView } from './ui/hint.js';
import { createResultView } from './ui/result.js';
import { createSettingsView } from './ui/settings.js';
import { createStatsView } from './ui/stats.js';
import { createPauseView } from './ui/pause.js';
import { createSheet } from './ui/sheet.js';
import { createAnnouncer } from './ui/announce.js';
import { createViewport } from './ui/viewport.js';
import { installKeyboard } from './ui/keyboard.js';
import { createIcon, createElement } from './ui/icons.js';
import {
  enterPanel,
  finishScreenSwap,
  isScreenSwapping,
  swapScreens,
} from './ui/motion.js';
import { createSound } from './audio/sound.js';
import { createAmbient } from './audio/ambient.js';
import { MOBY_TRACK_URL, MOBY_TRACK_ALTERNATES, MOBY_CACHE_NAME } from './audio/music.js';
import { createGeneratorClient, CancelledError } from './worker/client.js';

const MAX_HINTS = 3;
const GENERATION_BUDGET_MS = 2500;

function mark(name) {
  try {
    performance.mark(name);
  } catch {
    // Performance API is optional.
  }
}

function safeGridValues(game) {
  return game?.board?.values || new Uint8Array(81);
}

function safeGridGivens(game) {
  return game?.board?.givens || new Uint8Array(81);
}

function firstEmptyIndex(state) {
  const values = safeGridValues(state?.game);
  const givens = safeGridGivens(state?.game);
  for (let i = 0; i < 81; i += 1) {
    if (!givens[i] && !values[i]) return i;
  }
  return 40;
}

function rowColOf(index) {
  return { row: Math.floor(index / 9) + 1, col: (index % 9) + 1 };
}

function fallbackElapsed(game) {
  const timer = game?.timer;
  let ms = Math.max(0, Number(timer?.elapsedMs) || 0);
  if (timer && Number(timer.runningSince)) ms += Math.max(0, Date.now() - Number(timer.runningSince));
  return ms;
}

function fallbackRemaining(game) {
  const values = safeGridValues(game);
  const counts = {};
  for (let digit = 1; digit <= 9; digit += 1) {
    let seen = 0;
    for (let i = 0; i < 81; i += 1) if (values[i] === digit) seen += 1;
    counts[digit] = Math.max(0, 9 - seen);
  }
  return counts;
}

function fallbackCanUndo(state) {
  return Boolean(state?.game?.history?.length);
}

function fallbackCanRedo(state) {
  return Boolean(state?.game?.future?.length);
}

function fallbackCanHint(state) {
  const game = state?.game;
  if (!game || game.phase !== 'playing') return false;
  return (Number(game.hintsUsed) || 0) < MAX_HINTS;
}

function localFindConflicts(values) {
  const conflicts = new Set();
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
    const seen = new Map();
    for (const index of unit) {
      const digit = values?.[index];
      if (!digit) continue;
      if (!seen.has(digit)) seen.set(digit, []);
      seen.get(digit).push(index);
    }
    for (const list of seen.values()) {
      if (list.length > 1) for (const index of list) conflicts.add(index);
    }
  }
  return conflicts;
}

function localRecordStarted(stats, difficulty, now) {
  const next = cloneStats(stats);
  if (difficulty in next.started) next.started[difficulty] += 1;
  return next;
}

function localRecordCompleted(stats, result, now) {
  const next = cloneStats(stats);
  const difficulty = result?.difficulty;
  if (!(difficulty in next.completed)) return next;
  next.completed[difficulty] += 1;
  next.totalHints += Math.max(0, Number(result.hintsUsed) || 0);
  next.totalMistakes += Math.max(0, Number(result.mistakes) || 0);
  next.lastCompletedAt = now;
  const clean =
    result.timerEnabled !== false &&
    Number(result.elapsedMs) > 0 &&
    (Number(result.hintsUsed) || 0) === 0 &&
    (Number(result.reveals) || 0) === 0 &&
    (Number(result.mistakes) || 0) === 0;
  const elapsed = Number(result.elapsedMs) || 0;
  const best = next.bestMs[difficulty];
  if (clean && elapsed > 0 && (best == null || elapsed < best)) next.bestMs[difficulty] = elapsed;
  return next;
}

function normalizeConflicts(result) {
  if (result instanceof Set) return new Set(result);
  if (Array.isArray(result)) return new Set(result);
  if (Array.isArray(result?.conflicts)) return new Set(result.conflicts);
  return new Set();
}

function normalizeHintCells(hint) {
  if (!hint) return [];
  const highlight = hint.highlights || hint.step?.highlights || {};
  const cells = new Set();
  if (Array.isArray(highlight)) for (const index of highlight) cells.add(index);
  if (Array.isArray(highlight.cells)) for (const index of highlight.cells) cells.add(index);
  const placements = hint.placements || hint.step?.placements || [];
  if (Array.isArray(placements)) {
    for (const placement of placements) {
      if (Number.isInteger(placement?.index)) cells.add(placement.index);
      else if (Number.isInteger(placement)) cells.add(placement);
    }
  }
  return [...cells];
}

function isPhoneLandscape() {
  return window.innerWidth > window.innerHeight && window.innerWidth < 900;
}

function prefersDark() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function randomSeed() {
  try {
    const array = new Uint32Array(1);
    crypto.getRandomValues(array);
    return array[0];
  } catch {
    return (Math.random() * 0xffffffff) >>> 0;
  }
}

async function loadEngineModules() {
  const [reducerModule, selectorModule, boardModule, statsModule] = await Promise.all([
    import('./engine/reducer.js'),
    import('./engine/selectors.js'),
    import('./engine/board.js'),
    import('./engine/stats.js').catch(() => null),
  ]);
  if (typeof reducerModule.reducer !== 'function' || typeof reducerModule.createInitialState !== 'function') {
    throw new Error('Engine reducer API is incomplete.');
  }
  return { reducerModule, selectorModule, boardModule, statsModule };
}

function makeEngineApi({ reducerModule, selectorModule, boardModule, statsModule }) {
  return {
    reducer: reducerModule.reducer,
    createInitialState: reducerModule.createInitialState,
    elapsedMs:
      typeof selectorModule.elapsedMs === 'function'
        ? selectorModule.elapsedMs
        : (_game) => fallbackElapsed(_game),
    remainingCounts:
      typeof selectorModule.remainingCounts === 'function'
        ? selectorModule.remainingCounts
        : (game) => fallbackRemaining(game),
    canUndo:
      typeof selectorModule.canUndo === 'function'
        ? selectorModule.canUndo
        : (state) => fallbackCanUndo(state),
    canRedo:
      typeof selectorModule.canRedo === 'function'
        ? selectorModule.canRedo
        : (state) => fallbackCanRedo(state),
    canHint:
      typeof selectorModule.canHint === 'function'
        ? selectorModule.canHint
        : (state) => fallbackCanHint(state),
    resolveTheme:
      typeof selectorModule.resolveTheme === 'function'
        ? selectorModule.resolveTheme
        : (settings, dark) => {
            if (settings?.theme === 'system') return dark ? 'dark' : 'light';
            return settings?.theme === 'light' ? 'light' : 'dark';
          },
    findConflicts:
      typeof boardModule.findConflicts === 'function'
        ? (board) => boardModule.findConflicts(board)
        : () => [],
    recordStarted: statsModule?.recordStarted,
    recordCompleted: statsModule?.recordCompleted,
    emptyStats: statsModule?.emptyStats,
  };
}

export async function createApp({
  root = document.getElementById('app'),
  engine: engineOverride = null,
  previewState = null,
  initialRoute = null,
} = {}) {
  initI18n('en');
  mark('app:boot');

  const preview = Boolean(engineOverride && previewState);
  let engine = engineOverride;
  if (!engine) engine = makeEngineApi(await loadEngineModules());

  const els = {
    homeScreen: document.getElementById('screen-home'),
    gameScreen: document.getElementById('screen-game'),
    homeMount: document.getElementById('home-mount'),
    boardMount: document.getElementById('board-mount'),
    toolbarMount: document.getElementById('toolbar-mount'),
    keypadMount: document.getElementById('keypad-mount'),
    hintMount: document.getElementById('hint-mount'),
    resultMount: document.getElementById('result-mount'),
    status: document.getElementById('game-status'),
    timer: document.getElementById('game-timer'),
    timerWrap: document.getElementById('game-timer-wrap'),
    timerLabel: document.getElementById('game-time-label'),
    difficulty: document.getElementById('game-difficulty'),
    difficultyText: document.getElementById('game-difficulty-text'),
    pauseButton: document.getElementById('game-pause'),
    brand: document.getElementById('game-brand'),
    errorBar: document.getElementById('game-error'),
    errorText: document.getElementById('game-error-text'),
    retry: document.getElementById('game-error-retry'),
    pauseDialog: document.getElementById('dialog-pause'),
    sheetDialog: document.getElementById('dialog-sheet'),
    livePolite: document.getElementById('live-polite'),
    liveAssertive: document.getElementById('live-assertive'),
  };

  if (!root || !els.boardMount) throw new Error('App shell is missing required elements.');

  /* --------------------------------------------------------------- state --- */
  let storage = null;
  let savedGame = null;
  let initialSettings = previewState?.settings ? cloneSettings(previewState.settings) : cloneSettings(DEFAULT_SETTINGS);
  let initialStats = previewState?.stats ? cloneStats(previewState.stats) : cloneStats(DEFAULT_STATS);
  let initialState;

  if (preview) {
    initialState = previewState;
  } else {
    storage = createStorage();
    initialSettings = loadSettings(storage);
    initialStats = loadStats(storage);
    savedGame = loadGame(storage);
    initialState = engine.createInitialState({
      settings: initialSettings,
      stats: initialStats,
      now: Date.now(),
    });
  }

  let workerClient = null;
  let route = initialRoute || 'home';
  let uiPending = null;
  let pendingTimer = null;
  let generationSeq = 0;
  let sheetName = null;
  let pauseReason = preview ? 'restored' : 'manual';
  let dismissedHint = null;
  let completionInfo = null;
  let hasRendered = false;
  let lastRenderedRoute = null;
  let dockVisible = { keypad: false, hint: false, result: false };
  let lastConflictSignature = '';
  let lastAttemptDifficulty = initialSettings.lastDifficulty || 'easy';
  let newGameTarget = 'easy';
  let tickInterval = null;
  let checkpointInterval = null;
  const startedRecording = new Set();
  if (savedGame?.id && Number(savedGame.timer?.elapsedMs) > 0) startedRecording.add(savedGame.id);
  if (previewState?.game?.id && Number(previewState.game.timer?.elapsedMs) > 0) {
    startedRecording.add(previewState.game.id);
  }

  const announcer = createAnnouncer({ polite: els.livePolite, assertive: els.liveAssertive });
  const viewport = createViewport({ root: document.documentElement });

  function elapsedFor(game, now = Date.now()) {
    try {
      return Math.max(0, Number(engine.elapsedMs(game, now)) || 0);
    } catch {
      return fallbackElapsed(game);
    }
  }

  function remainingFor(game) {
    try {
      return engine.remainingCounts(game) || fallbackRemaining(game);
    } catch {
      return fallbackRemaining(game);
    }
  }

  function canUndoFor(state) {
    try {
      return Boolean(engine.canUndo(state));
    } catch {
      return fallbackCanUndo(state);
    }
  }

  function canRedoFor(state) {
    try {
      return Boolean(engine.canRedo(state));
    } catch {
      return fallbackCanRedo(state);
    }
  }

  function canHintFor(state) {
    try {
      return Boolean(engine.canHint(state));
    } catch {
      return fallbackCanHint(state);
    }
  }

  function conflictsFor(state) {
    const game = state?.game;
    if (!game || state?.settings?.highlightConflicts === false) return new Set();
    try {
      return normalizeConflicts(engine.findConflicts(game.board));
    } catch (firstError) {
      try {
        return normalizeConflicts(engine.findConflicts(game.board.values));
      } catch {
        return localFindConflicts(game.board.values);
      }
    }
  }

  function conflictKeyFor(state) {
    const conflicts = conflictsFor(state);
    if (!conflicts.size) return '';
    return [...conflicts].sort((a, b) => a - b).join(',');
  }

  function recordStarted(stats, difficulty, now) {
    if (typeof engine.recordStarted === 'function') {
      try {
        return engine.recordStarted(stats, difficulty, now);
      } catch {
        // fall through
      }
    }
    return localRecordStarted(stats, difficulty, now);
  }

  function recordCompleted(stats, result, now) {
    if (typeof engine.recordCompleted === 'function') {
      try {
        return engine.recordCompleted(stats, result, now);
      } catch {
        // fall through
      }
    }
    return localRecordCompleted(stats, result, now);
  }

  function rootReducer(previous, action) {
    let next;
    try {
      next = engine.reducer(previous, action);
    } catch (error) {
      console.error('Reducer failed.', action?.type, error);
      return previous;
    }
    if (!next || typeof next !== 'object') return previous;

    if (action.type === A.TYPES.RESET_STATS) {
      let empty;
      try {
        empty = typeof engine.emptyStats === 'function' ? engine.emptyStats() : cloneStats(DEFAULT_STATS);
      } catch {
        empty = cloneStats(DEFAULT_STATS);
      }
      return { ...next, stats: cloneStats(empty) };
    }

    if (next.stats === previous.stats) {
      const prevGame = previous.game;
      const nextGame = next.game;
      const now = Number(action.now) || Date.now();

      if (
        prevGame &&
        nextGame &&
        nextGame.phase === 'completed' &&
        prevGame.phase !== 'completed'
      ) {
        const elapsed = elapsedFor(prevGame, now);
        const result = {
          difficulty: nextGame.puzzle?.difficulty || prevGame.puzzle?.difficulty || 'easy',
          elapsedMs: elapsed,
          hintsUsed: Math.max(0, Number(nextGame.hintsUsed) || 0),
          mistakes: Math.max(0, Number(nextGame.mistakes) || 0),
          reveals: Math.max(0, Number(nextGame.reveals) || 0),
          timerEnabled: next.settings?.timer !== false,
        };
        return { ...next, stats: recordCompleted(previous.stats, result, now) };
      }

      if (
        prevGame &&
        nextGame &&
        prevGame.id === nextGame.id &&
        (nextGame.history?.length || 0) > (prevGame.history?.length || 0) &&
        !startedRecording.has(nextGame.id) &&
        !(Number(prevGame.timer?.elapsedMs) > 0)
      ) {
        startedRecording.add(nextGame.id);
        return {
          ...next,
          stats: recordStarted(
            previous.stats,
            nextGame.puzzle?.difficulty || 'easy',
            now,
          ),
        };
      }
    } else if (
      next.game?.timer?.runningSince &&
      (next.game?.history?.length || 0) > 0
    ) {
      startedRecording.add(next.game.id);
    }

    return next;
  }

  const store = createStore(rootReducer, initialState);
  if (!preview) {
    try {
      store.dispatch(
        A.boot({
          settings: initialSettings,
          stats: initialStats,
          savedGame,
          now: Date.now(),
        }),
      );
    } catch (error) {
      console.error('BOOT failed.', error);
    }
    const afterBoot = store.getState();
    if (afterBoot.game?.phase === 'playing' && afterBoot.game?.timer?.runningSince) {
      store.dispatch(A.pause(Date.now()));
    }
  } else if (previewState?.game?.phase === 'completed') {
    const game = previewState.game;
    const difficulty = game.puzzle?.difficulty || 'easy';
    completionInfo = {
      gameId: game.id,
      elapsedMs: Number(game.timer?.elapsedMs) || 0,
      previousBest: previewState.stats?.bestMs?.[difficulty] ?? null,
      bestMs: previewState.stats?.bestMs?.[difficulty] ?? null,
      isNewBest: false,
      timerEnabled: previewState.settings?.timer !== false,
    };
  }

  const currentState = store.getState();

  /* ---------------------------------------------------------------- audio --- */
  const sound = createSound({
    enabled: !preview && initialSettings.sound !== false,
    volume: 0.9,
  });
  const ambient = createAmbient({
    enabled: false,
    volume: 0.18,
    trackUrl: MOBY_TRACK_URL,
    trackAlternates: MOBY_TRACK_ALTERNATES,
    trackCacheName: MOBY_CACHE_NAME,
  });
  let soundUnlocked = false;
  let soundUnlockPromise = null;
  let ambientUnlocked = false;
  let ambientUnlockPromise = null;
  let ambientActive = false;
  let completionSoundGameId = null;

  function soundEnabledIn(state = store.getState()) {
    return state?.settings?.sound !== false;
  }

  function ambientWanted(state = store.getState()) {
    return soundEnabledIn(state) && state?.settings?.ambient === true;
  }

  function ambientShouldPlay(state = store.getState()) {
    return (
      !preview &&
      ambientWanted(state) &&
      route === 'game' &&
      state?.game?.phase === 'playing' &&
      document.visibilityState !== 'hidden'
    );
  }

  function syncAmbient(state = store.getState()) {
    if (preview) return;
    if (!ambientUnlocked) {
      if (ambientActive) {
        ambient.setEnabled(false);
        ambientActive = false;
      }
      return;
    }
    if (ambientShouldPlay(state)) {
      if (!ambientActive) {
        ambient.setEnabled(true);
        ambientActive = true;
      }
    } else if (ambientActive) {
      ambient.setEnabled(false);
      ambientActive = false;
    }
  }

  function unlockSound({ force = false } = {}) {
    if (preview || !soundEnabledIn()) return Promise.resolve(false);
    if (soundUnlocked && !force) return Promise.resolve(true);
    if (soundUnlockPromise) return soundUnlockPromise;
    soundUnlockPromise = sound
      .unlock()
      .then((ok) => {
        soundUnlocked = Boolean(ok);
        return soundUnlocked;
      })
      .catch(() => false)
      .finally(() => {
        soundUnlockPromise = null;
      });
    return soundUnlockPromise;
  }

  function unlockAmbient({ force = false } = {}) {
    if (preview || !ambientWanted()) return Promise.resolve(false);
    if (ambientUnlocked && !force) return Promise.resolve(true);
    if (ambientUnlockPromise) return ambientUnlockPromise;
    ambientUnlockPromise = ambient
      .unlock()
      .then((ok) => {
        ambientUnlocked = Boolean(ok);
        if (ambientUnlocked) syncAmbient();
        return ambientUnlocked;
      })
      .catch(() => false)
      .finally(() => {
        ambientUnlockPromise = null;
      });
    return ambientUnlockPromise;
  }

  function unlockAudio() {
    if (preview) return;
    if (soundEnabledIn()) unlockSound();
    if (ambientWanted()) unlockAmbient();
  }

  function playSound(name) {
    if (preview || !soundEnabledIn()) return;
    if (ambientWanted() && !ambientUnlocked) unlockAmbient();
    if (soundUnlocked) {
      sound.play(name);
      return;
    }
    unlockSound().then((ok) => {
      if (ok) sound.play(name);
    });
  }

  function applyAudioSettings(settings) {
    const soundOn = settings?.sound !== false;
    sound.setEnabled(soundOn);
    if (!soundOn) {
      ambient.setEnabled(false);
      ambientActive = false;
    } else {
      unlockSound();
      if (settings?.ambient === true) unlockAmbient();
    }
    syncAmbient();
  }

  function onFirstAudioGesture() {
    unlockAudio();
  }

  window.addEventListener('pointerdown', onFirstAudioGesture, { capture: true, once: true });
  window.addEventListener('keydown', onFirstAudioGesture, { capture: true, once: true });

  if (new URLSearchParams(location.search).has('debug')) {
    window.__aqsAudio = {
      ambient,
      sound,
      getMode: () => ambient.getMode(),
      getStatus: () => ambient.getStatus(),
      retryTrack: () => ambient.retryTrack(),
    };
  }

  /* ---------------------------------------------------------------- views --- */
  const homeView = createHomeView({
    mount: els.homeMount,
    onContinue: handleContinue,
    onDifficulty: handleHomeDifficulty,
    onStats: () => openStatsSheet(),
    onSettings: () => openSettingsSheet(),
    onRetry: () => {
      const difficulty = lastAttemptDifficulty;
      store.dispatch(A.clearError());
      startNewGame(difficulty, { force: true });
    },
  });

  const boardView = createBoardView({
    mount: els.boardMount,
    t,
    onSelect: (index) => {
      if (route !== 'game') return;
      const state = store.getState();
      if (state.game?.phase !== 'playing' && state.game?.phase !== 'paused') return;
      store.dispatch(A.select(index));
    },
  });

  const keypadView = createKeypadView({
    mount: els.keypadMount,
    t,
    onDigit: handleDigit,
  });

  const toolbarView = createToolbarView({
    mount: els.toolbarMount,
    t,
    onToggleNotes: handleToggleNotes,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onHint: handleHint,
    onErase: handleErase,
    onPause: handlePauseButton,
  });

  const statusView = createStatusView({ mount: els.status, t });
  const hintView = createHintView({
    mount: els.hintMount,
    onApply: handleApplyHint,
    onDismiss: handleDismissHint,
  });
  const resultView = createResultView({
    mount: els.resultMount,
    onNewPuzzle: handleResultNew,
    onMenu: handleResultMenu,
  });

  const settingsMount = document.createElement('div');
  const statsMount = document.createElement('div');
  const settingsView = createSettingsView({
    mount: settingsMount,
    onChange: handleSettingChange,
    onResetStats: () => openResetStatsConfirm(),
  });
  const statsView = createStatsView({
    mount: statsMount,
  });

  const sheet = createSheet({ dialog: els.sheetDialog });
  const pauseView = createPauseView({
    dialog: els.pauseDialog,
    onResume: handleResume,
    onRestart: () => {
      openResetConfirm();
    },
    onNewGame: () => {
      openNewGameSheet();
    },
    onHome: handlePauseHome,
    onSettings: () => {
      openSettingsSheet();
    },
  });

  if (els.pauseButton && !els.pauseButton.firstChild) {
    els.pauseButton.append(createIcon('pause', { size: 20 }));
    els.pauseButton.setAttribute('aria-label', t('game.pauseAria'));
  }
  els.pauseButton?.addEventListener('click', () => handlePauseButton());
  els.difficulty?.addEventListener('click', () => openNewGameSheet());
  if (els.brand) els.brand.textContent = BRAND.wordmark;
  if (els.difficultyText) els.difficultyText.textContent = t('difficulties.easy');
  if (els.timerLabel) els.timerLabel.textContent = t('game.time');
  if (els.retry) {
    els.retry.textContent = t('errors.retry');
    els.retry.addEventListener('click', () => {
      const difficulty = lastAttemptDifficulty;
      store.dispatch(A.clearError());
      startNewGame(difficulty, { force: true });
    });
  }

  /* ---------------------------------------------------------- persistence --- */
  let gameAutosave = null;
  let settingsAutosave = null;
  let statsAutosave = null;
  let storageAvailable = storage ? storage.available : true;

  if (!preview) {
    gameAutosave = createAutosave({
      delayMs: 250,
      save: (game) => {
        if (!game || game.phase === 'completed') {
          clearGame(storage);
          return true;
        }
        const ok = saveGame(storage, game);
        storageAvailable = storage.available;
        return ok;
      },
    });
    settingsAutosave = createAutosave({
      delayMs: 150,
      save: (settings) => {
        const ok = saveSettings(storage, settings);
        storageAvailable = storage.available;
        return ok;
      },
    });
    statsAutosave = createAutosave({
      delayMs: 1000,
      save: (stats) => {
        const ok = saveStats(storage, stats);
        storageAvailable = storage.available;
        return ok;
      },
    });
  }

  function snapshotGame() {
    return store.getState().game || null;
  }

  function snapshotSettings() {
    return store.getState().settings || DEFAULT_SETTINGS;
  }

  function snapshotStats() {
    return store.getState().stats || DEFAULT_STATS;
  }

  function persistGameNow(game = snapshotGame()) {
    if (preview) return;
    if (!game || game.phase === 'completed') clearGame(storage);
    else saveGame(storage, game);
    storageAvailable = storage.available;
  }

  function flushAll() {
    if (preview) return;
    gameAutosave?.flush(snapshotGame);
    settingsAutosave?.flush(snapshotSettings);
    statsAutosave?.flush(snapshotStats);
  }

  function boardChanged(before, after) {
    if (!before || !after) return true;
    if (before.puzzle?.givens !== after.puzzle?.givens) return true;
    const a = before.board;
    const b = after.board;
    if (!a || !b || !a.values || !b.values) return true;
    for (let i = 0; i < 81; i += 1) {
      if (a.values[i] !== b.values[i]) return true;
      if ((a.notes?.[i] || 0) !== (b.notes?.[i] || 0)) return true;
    }
    return false;
  }

  function gameNeedsSave(before, after) {
    if (!after) return Boolean(before);
    if (!before) return true;
    if (before.id !== after.id) return true;
    if (before.phase !== after.phase) return true;
    if (before.hintsUsed !== after.hintsUsed) return true;
    if (before.mistakes !== after.mistakes) return true;
    if (before.reveals !== after.reveals) return true;
    if ((before.timer?.elapsedMs || 0) !== (after.timer?.elapsedMs || 0)) return true;
    if ((before.timer?.runningSince || null) !== (after.timer?.runningSince || null)) return true;
    return boardChanged(before, after);
  }

  /* --------------------------------------------------------------- theme --- */
  function applySettings(settings) {
    const resolved = (() => {
      try {
        return engine.resolveTheme(settings, prefersDark());
      } catch {
        return settings?.theme === 'dark' || (settings?.theme === 'system' && prefersDark())
          ? 'dark'
          : 'light';
      }
    })();
    const html = document.documentElement;
    html.dataset.theme = resolved === 'dark' ? 'dark' : 'light';
    html.style.colorScheme = resolved === 'dark' ? 'dark' : 'light';
    html.dataset.digitSize = settings?.digitSize || 'm';
    const themeColor = resolved === 'dark' ? '#1C1B18' : '#F3EFE4';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor);
    });
    const motionSetting = settings?.reduceMotion || 'system';
    const reduced =
      motionSetting === 'on' ||
      motionSetting === 'reduced' ||
      (motionSetting === 'system' && prefersReducedMotion());
    html.dataset.motion = reduced ? 'reduced' : 'full';
  }

  function syncSystemPreferences() {
    applySettings(store.getState().settings || DEFAULT_SETTINGS);
  }
  const darkMedia = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const motionMedia =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  darkMedia?.addEventListener?.('change', syncSystemPreferences);
  motionMedia?.addEventListener?.('change', syncSystemPreferences);
  applySettings(currentState.settings || DEFAULT_SETTINGS);

  /* ------------------------------------------------------------ rendering --- */
  function updateTimer(state) {
    const game = state?.game;
    const timerEnabled = state?.settings?.timer !== false;
    if (!els.timer) return;
    els.timerWrap?.classList.toggle('is-off', !timerEnabled || !game);
    if (!timerEnabled || !game) {
      els.timer.textContent = timerEnabled ? '00:00' : '';
      els.timer.setAttribute('aria-hidden', timerEnabled ? 'false' : 'true');
      return;
    }
    const ms = elapsedFor(game);
    const text = formatDuration(ms);
    if (els.timer.textContent !== text) els.timer.textContent = text;
    els.timer.setAttribute('aria-hidden', 'false');
  }

  function updateHeader(state) {
    const game = state?.game;
    const difficulty = game?.puzzle?.difficulty || state?.settings?.lastDifficulty || 'easy';
    const label = t(`difficulties.${difficulty}`);
    if (els.difficultyText) els.difficultyText.textContent = label;
    if (els.difficulty) {
      els.difficulty.setAttribute('aria-label', t('game.difficultyAria', { difficulty: label }));
      els.difficulty.disabled = !game || Boolean(uiPending);
    }
    if (els.pauseButton) els.pauseButton.disabled = !game || game.phase !== 'playing' || Boolean(uiPending);
  }

  function updateHintAndDock(state, view) {
    const game = state?.game;
    const completed = game?.phase === 'completed';
    const hintVisible = Boolean(
      view.hint && view.hint !== dismissedHint && game?.phase === 'playing' && !uiPending && !completed,
    );
    const nextVisible = {
      keypad: !hintVisible && !completed,
      hint: hintVisible,
      result: Boolean(completed),
    };
    if (els.keypadMount) els.keypadMount.hidden = !nextVisible.keypad;
    if (els.hintMount) els.hintMount.hidden = !nextVisible.hint;
    if (els.toolbarMount) els.toolbarMount.hidden = completed;
    if (els.resultMount) els.resultMount.hidden = !nextVisible.result;
    if (els.status) els.status.hidden = completed && !uiPending;
    if (els.difficulty) els.difficulty.hidden = completed;
    if (nextVisible.keypad && !dockVisible.keypad) enterPanel(els.keypadMount, 140);
    if (nextVisible.hint && !dockVisible.hint) enterPanel(els.hintMount, 160);
    if (nextVisible.result && !dockVisible.result) enterPanel(els.resultMount, 200);
    dockVisible = nextVisible;
  }

  function updateError(state) {
    const message = state?.error || '';
    const visible = Boolean(message) && route === 'game' && state?.game;
    if (els.errorBar) els.errorBar.hidden = !visible;
    if (els.errorText) els.errorText.textContent = message;
  }

  function screenFor(name) {
    return name === 'home' ? els.homeScreen : els.gameScreen;
  }

  /**
   * Home and Game share one grid cell in CSS. A route change keeps both alive
   * for one 200 ms crossfade, then hides the old screen. The outgoing screen is
   * inert immediately; callers move focus to the incoming screen as before.
   */
  function updateRouteScreens() {
    if (!els.homeScreen || !els.gameScreen) return;
    if (!hasRendered) {
      els.homeScreen.hidden = route !== 'home';
      els.gameScreen.hidden = route !== 'game';
      lastRenderedRoute = route;
      return;
    }
    if (lastRenderedRoute !== route) {
      const from = screenFor(lastRenderedRoute);
      const to = screenFor(route);
      lastRenderedRoute = route;
      swapScreens(from, to, { duration: 200 });
      return;
    }
    if (!isScreenSwapping()) {
      els.homeScreen.hidden = route !== 'home';
      els.gameScreen.hidden = route !== 'game';
    }
  }

  function render(prev = null, next = store.getState(), action = null) {
    if (!next) return;
    if (route === 'game' && !next.game) route = 'home';
    root.dataset.screen = route;
    updateRouteScreens();
    applySettings(next.settings || DEFAULT_SETTINGS);

    const view = {
      conflicts: conflictsFor(next),
      counts: remainingFor(next.game),
      hint: next.hint || null,
      hintCells: normalizeHintCells(next.hint),
      canUndo: canUndoFor(next),
      canRedo: canRedoFor(next),
      canHint: canHintFor(next),
      hintsLeft: Math.max(0, MAX_HINTS - (Number(next.game?.hintsUsed) || 0)),
      pending: uiPending,
      stats: next.stats,
      completion: completionInfo,
      elapsedMs: next.game ? elapsedFor(next.game) : 0,
    };

    homeView.update(next, {
      savedGame: next.game,
      pending: uiPending,
      error: route === 'home' ? next.error : '',
    });

    updateHeader(next);
    updateTimer(next);

    boardView.update(next, {
      conflicts: view.conflicts,
      hintCells: view.hintCells,
      pending: Boolean(uiPending),
    });
    statusView.update(next, {
      conflicts: view.conflicts,
      pending: uiPending,
      error: null,
    });
    keypadView.update(next, { counts: view.counts, pending: Boolean(uiPending) });
    toolbarView.update(next, {
      canUndo: view.canUndo,
      canRedo: view.canRedo,
      canHint: view.canHint,
      hintsLeft: view.hintsLeft,
      pending: Boolean(uiPending),
    });
    hintView.update(next, {
      hint: view.hint,
      hintCells: view.hintCells,
      hintsUsed: next.game?.hintsUsed,
      maxHints: MAX_HINTS,
      dismissed: dismissedHint,
    });
    resultView.update(next, {
      stats: next.stats,
      completion: completionInfo,
      pending: Boolean(uiPending),
    });
    updateHintAndDock(next, view);
    updateError(next);
    syncAmbient(next);

    if (sheetName === 'settings') settingsView.update(next, { storageAvailable });
    if (sheetName === 'stats') statsView.update(next, { stats: next.stats });

    syncPauseDialog(next);

    const conflictSignature =
      view.conflicts.size > 0
        ? [...view.conflicts].sort((a, b) => a - b).join(',')
        : '';
    if (route === 'game' && hasRendered) {
      if (conflictSignature && conflictSignature !== lastConflictSignature) {
        announcer.assertive(t('announce.conflict'));
      }
      lastConflictSignature = conflictSignature;
    }

    if (!hasRendered) {
      hasRendered = true;
      root.dataset.ready = 'true';
      mark('board:mounted');
    }

    scheduleQaReport();
  }

  /* -------------------------------------------------------------- dialogs --- */
  function syncPauseDialog(state = store.getState()) {
    const game = state?.game;
    const shouldOpen =
      route === 'game' &&
      Boolean(game) &&
      game.phase === 'paused' &&
      !sheetName &&
      !uiPending;
    const keepBehindSheet = Boolean(game) && game.phase === 'paused' && Boolean(sheetName);
    const rotate = isPhoneLandscape();
    if (shouldOpen) {
      pauseView.update(state, {
        reason: pauseReason,
        rotate,
        elapsedMs: elapsedFor(game),
      });
      if (!pauseView.isOpen()) pauseView.open();
    } else if (pauseView.isOpen() && !keepBehindSheet) {
      pauseView.close();
    }
  }

  function closeSheet() {
    sheet.close();
  }

  function sheetCloseButton(labelKey) {
    const button = createElement('button', {
      type: 'button',
      class: 'btn btn--secondary',
      text: t(labelKey),
    });
    button.addEventListener('click', () => closeSheet());
    return button;
  }

  function openSettingsSheet() {
    if (route === 'game' && store.getState().game?.phase === 'playing') requestPause('manual');
    sheetName = 'settings';
    settingsView.update(store.getState(), { storageAvailable });
    sheet.open({
      name: 'settings',
      title: t('settings.title'),
      content: settingsMount,
      footer: sheetCloseButton('settings.close'),
      onClose: handleSheetClosed,
    });
  }

  function openStatsSheet() {
    sheetName = 'stats';
    statsView.update(store.getState(), { stats: store.getState().stats });
    sheet.open({
      name: 'stats',
      title: t('stats.title'),
      content: statsMount,
      footer: sheetCloseButton('stats.close'),
      onClose: handleSheetClosed,
    });
  }

  function handleSheetClosed() {
    sheetName = null;
    if (!preview) {
      // The sheet may have been opened from the pause screen. Show pause again
      // instead of dropping the player onto a live board.
      syncPauseDialog();
      render(store.getState(), store.getState());
    }
  }

  function difficultyRow(difficulty, onChoose) {
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'sheet-difficulty',
        'data-difficulty': difficulty,
      },
      [
        createElement('span', {
          class: 'sheet-difficulty__label',
          text: t(`difficulties.${difficulty}`),
        }),
        createIcon('arrowRight', { size: 18, className: 'icon' }),
      ],
    );
    button.addEventListener('click', () => onChoose(difficulty));
    return button;
  }

  function openNewGameSheet() {
    if (route === 'game' && store.getState().game?.phase === 'playing') requestPause('manual');
    newGameTarget = store.getState().game?.puzzle?.difficulty || 'easy';
    const content = createElement('div', { class: 'sheet-stack' }, [
      createElement('p', {
        class: 'sheet__note',
        text: currentGameHasProgress() ? t('newGame.body') : t('newGame.chooseTitle'),
      }),
      createElement(
        'div',
        { class: 'sheet-difficulties' },
        ['easy', 'medium', 'hard', 'expert'].map((difficulty) =>
          difficultyRow(difficulty, (chosen) => {
            newGameTarget = chosen;
            startNewGame(chosen, { force: true });
            closeSheet();
          }),
        ),
      ),
    ]);
    const keep = createElement('button', {
      type: 'button',
      class: 'btn btn--ghost',
      text: t('newGame.keepPlaying'),
    });
    keep.addEventListener('click', () => closeSheet());
    sheetName = 'newgame';
    sheet.open({
      name: 'newgame',
      title: currentGameHasProgress() ? t('newGame.title') : t('newGame.chooseTitle'),
      content,
      footer: keep,
      onClose: handleSheetClosed,
    });
  }

  function openConfirmNew(difficulty) {
    newGameTarget = difficulty;
    const start = createElement('button', {
      type: 'button',
      class: 'btn btn--primary',
      text: t('newGame.start'),
    });
    start.addEventListener('click', () => {
      startNewGame(difficulty, { force: true });
      closeSheet();
    });
    const keep = createElement('button', {
      type: 'button',
      class: 'btn btn--ghost',
      text: t('newGame.keepPlaying'),
    });
    keep.addEventListener('click', () => closeSheet());
    const content = createElement('div', { class: 'sheet-stack' }, [
      createElement('p', { class: 'sheet__note', text: t('newGame.body') }),
      createElement('p', {
        class: 'sheet__choice',
        text: t(`difficulties.${difficulty}`),
      }),
    ]);
    sheetName = 'confirm-new';
    sheet.open({
      name: 'confirm-new',
      title: t('newGame.title'),
      content,
      footer: createElement('div', { class: 'sheet__actions' }, [start, keep]),
      onClose: handleSheetClosed,
    });
  }

  function openResetConfirm() {
    const confirm = createElement('button', {
      type: 'button',
      class: 'btn btn--primary',
      text: t('reset.confirm'),
    });
    const keep = createElement('button', {
      type: 'button',
      class: 'btn btn--ghost',
      text: t('reset.keep'),
    });
    confirm.addEventListener('click', () => {
      const now = Date.now();
      store.dispatch(A.resetGame(now));
      dismissHint();
      closeSheet();
      const state = store.getState();
      if (state.game?.phase === 'paused') store.dispatch(A.resume(Date.now()));
      requestAnimationFrame(() => focusBoard());
      announcer.polite(t('announce.reset'));
    });
    keep.addEventListener('click', () => closeSheet());
    sheetName = 'reset';
    sheet.open({
      name: 'reset',
      title: t('reset.title'),
      content: createElement('div', { class: 'sheet-stack' }, [
        createElement('p', { class: 'sheet__note', text: t('reset.body') }),
      ]),
      footer: createElement('div', { class: 'sheet__actions' }, [confirm, keep]),
      onClose: handleSheetClosed,
    });
  }

  function openResetStatsConfirm() {
    const confirm = createElement('button', {
      type: 'button',
      class: 'btn btn--primary',
      text: t('settings.resetStatsConfirm'),
    });
    const keep = createElement('button', {
      type: 'button',
      class: 'btn btn--ghost',
      text: t('settings.cancel'),
    });
    confirm.addEventListener('click', () => {
      store.dispatch(A.resetStats());
      if (!preview) saveStats(storage, store.getState().stats);
      statsAutosave?.cancel();
      openSettingsSheet();
    });
    keep.addEventListener('click', () => openSettingsSheet());
    sheetName = 'reset-stats';
    sheet.open({
      name: 'reset-stats',
      title: t('settings.resetStatsTitle'),
      content: createElement('div', { class: 'sheet-stack' }, [
        createElement('p', { class: 'sheet__note', text: t('settings.resetStatsBody') }),
      ]),
      footer: createElement('div', { class: 'sheet__actions' }, [confirm, keep]),
      onClose: handleSheetClosed,
    });
  }

  /* -------------------------------------------------------------- actions --- */
  function currentGameHasProgress() {
    const game = store.getState().game;
    if (!game || game.phase === 'completed') return false;
    if (Number(game.timer?.elapsedMs) > 0) return true;
    if ((game.history?.length || 0) > 0) return true;
    const values = game.board?.values;
    const givens = game.board?.givens;
    if (!values || !givens) return false;
    for (let i = 0; i < 81; i += 1) if (values[i] !== givens[i]) return true;
    return false;
  }

  function handleHomeDifficulty(difficulty) {
    lastAttemptDifficulty = difficulty;
    if (currentGameHasProgress()) openConfirmNew(difficulty);
    else startNewGame(difficulty);
  }

  function handleContinue() {
    const state = store.getState();
    if (!state.game || state.game.phase === 'completed') return;
    route = 'game';
    const wasPaused = state.game.phase === 'paused';
    if (wasPaused) {
      store.dispatch(A.resume(Date.now()));
      unlockSound({ force: true }).then((ok) => {
        if (ok) sound.play('resume');
      });
      if (ambientWanted()) unlockAmbient({ force: true });
    }
    render(store.getState(), store.getState());
    if (isPhoneLandscape()) requestPause('auto');
    else requestAnimationFrame(() => focusBoard());
  }

  function handleResume() {
    const state = store.getState();
    const wasPaused = state.game?.phase === 'paused';
    if (wasPaused) {
      store.dispatch(A.resume(Date.now()));
      announcer.polite(t('announce.resumed'));
      unlockSound({ force: true }).then((ok) => {
        if (ok) sound.play('resume');
      });
      if (ambientWanted()) unlockAmbient({ force: true });
    }
    pauseReason = 'manual';
    pauseView.close();
    render(store.getState(), store.getState());
    requestAnimationFrame(() => focusBoard());
  }

  function handlePauseHome() {
    const state = store.getState();
    if (state.game?.phase === 'playing') store.dispatch(A.pause(Date.now()));
    pauseView.close();
    route = 'home';
    if (!preview) flushAll();
    render(store.getState(), store.getState());
    requestAnimationFrame(() => focusHome());
  }

  function requestPause(reason = 'manual') {
    if (preview) {
      pauseReason = reason;
      const state = store.getState();
      if (state.game?.phase === 'playing') store.dispatch(A.pause(Date.now()));
      return;
    }
    const state = store.getState();
    if (!state.game || state.game.phase !== 'playing') return;
    pauseReason = reason;
    store.dispatch(A.pause(Date.now()));
    flushAll();
    announcer.polite(t('announce.paused'));
  }

  function handlePauseButton() {
    const state = store.getState();
    if (state.game?.phase !== 'playing' || uiPending) return;
    requestPause('manual');
    playSound('pause');
  }

  function handleToggleNotes() {
    const state = store.getState();
    if (state.game?.phase !== 'playing' || uiPending) return;
    const before = Boolean(state.game.notesMode);
    store.dispatch(A.toggleNotesMode());
    const after = Boolean(store.getState().game?.notesMode);
    if (after !== before) {
      announcer.polite(after ? t('announce.notesOn') : t('announce.notesOff'));
    }
  }

  function handleDigit(digit, options = {}) {
    const state = store.getState();
    const game = state.game;
    if (!game || game.phase !== 'playing' || uiPending) return;
    if (!Number.isInteger(game.selection)) {
      announcer.assertive(t('announce.noSelection'));
      return;
    }
    const index = game.selection;
    if (game.board?.givens?.[index]) {
      announcer.polite(t('announce.given'));
      return;
    }
    const beforeValue = Number(game.board?.values?.[index]) || 0;
    const beforeNotes = Number(game.board?.notes?.[index]) || 0;
    const beforeConflict = conflictKeyFor(state);
    store.dispatch(A.inputDigit(digit));
    const afterState = store.getState();
    const afterGame = afterState.game;
    if (!afterGame) return;
    const afterValue = Number(afterGame.board?.values?.[index]) || 0;
    const afterNotes = Number(afterGame.board?.notes?.[index]) || 0;
    const afterConflict = conflictKeyFor(afterState);
    const newConflict = Boolean(afterConflict && afterConflict !== beforeConflict);
    const { row, col } = rowColOf(index);
    if (afterValue !== beforeValue) {
      if (afterValue) announcer.polite(t('announce.placed', { digit: afterValue, row, col }));
      else announcer.polite(t('announce.erased'));
    } else if (afterNotes !== beforeNotes) {
      const bit = 1 << Number(digit);
      const added = (afterNotes & bit) !== 0;
      announcer.polite(
        t(added ? 'announce.noteAdded' : 'announce.noteRemoved', { digit, row, col }),
      );
    }
    if (afterGame.phase !== 'completed') {
      if (afterValue !== beforeValue && afterValue) {
        playSound(newConflict ? 'conflict' : 'digit');
      } else if (afterValue !== beforeValue) {
        playSound('erase');
      } else if (afterNotes !== beforeNotes) {
        playSound('note');
      }
    }
    if (options.pointer) {
      requestAnimationFrame(() => boardView.focusCell(store.getState().game?.selection, { select: false }));
    }
  }

  function handleErase() {
    const state = store.getState();
    const game = state.game;
    if (!game || game.phase !== 'playing' || uiPending) return;
    if (!Number.isInteger(game.selection)) {
      announcer.assertive(t('announce.noSelection'));
      return;
    }
    if (game.board?.givens?.[game.selection]) {
      announcer.polite(t('announce.given'));
      return;
    }
    const beforeValue = Number(game.board?.values?.[game.selection]) || 0;
    const beforeNotes = Number(game.board?.notes?.[game.selection]) || 0;
    store.dispatch(A.erase());
    const after = store.getState().game;
    const afterValue = Number(after?.board?.values?.[game.selection]) || 0;
    const afterNotes = Number(after?.board?.notes?.[game.selection]) || 0;
    if (beforeValue !== afterValue || beforeNotes !== afterNotes) {
      announcer.polite(t('announce.erased'));
      playSound('erase');
    }
  }

  function handleUndo() {
    const state = store.getState();
    if (state.game?.phase !== 'playing' || uiPending) return;
    if (!canUndoFor(state)) {
      announcer.assertive(t('announce.noUndo'));
      return;
    }
    store.dispatch(A.undo());
    playSound('undo');
    announcer.polite(t('announce.undone'));
    requestAnimationFrame(() => focusBoard());
  }

  function handleRedo() {
    const state = store.getState();
    if (state.game?.phase !== 'playing' || uiPending) return;
    if (!canRedoFor(state)) {
      announcer.assertive(t('announce.noRedo'));
      return;
    }
    store.dispatch(A.redo());
    playSound('redo');
    announcer.polite(t('announce.redone'));
    requestAnimationFrame(() => focusBoard());
  }

  function handleHint() {
    const state = store.getState();
    if (state.game?.phase !== 'playing' || uiPending) return;
    if (!canHintFor(state)) {
      announcer.assertive(t('announce.noHints'));
      return;
    }
    store.dispatch(A.hint());
    const after = store.getState();
    if (after.hint) {
      dismissedHint = null;
      playSound('hint');
      const copy = hintCopy(after.hint.sayKey, after.hint.params || {});
      announcer.polite(t('announce.hintShown', { title: copy.title, text: copy.text }));
    } else {
      announcer.assertive(t('hint.unavailable'));
    }
  }

  function handleApplyHint() {
    const state = store.getState();
    if (!state.hint || state.game?.phase !== 'playing') return;
    const beforeHistory = state.game?.history?.length || 0;
    store.dispatch(A.applyHint());
    const after = store.getState();
    if (after.game?.phase !== 'completed' && (after.game?.history?.length || 0) > beforeHistory) {
      playSound('digit');
    }
    dismissedHint = null;
    announcer.polite(t('announce.hintApplied'));
    requestAnimationFrame(() => focusBoard());
  }

  function dismissHint() {
    const state = store.getState();
    dismissedHint = state.hint || null;
  }

  function handleDismissHint() {
    const state = store.getState();
    dismissHint();
    const index = Number.isInteger(state.game?.selection)
      ? state.game.selection
      : firstEmptyIndex(state);
    if (state.hint && Number.isInteger(index)) {
      store.dispatch(A.select(index));
    }
    render(store.getState(), store.getState());
    requestAnimationFrame(() => focusBoard());
  }

  function handleSettingChange(key, value) {
    store.dispatch(A.setSetting(key, value));
    applySettings(store.getState().settings || DEFAULT_SETTINGS);
    render(store.getState(), store.getState());
  }

  function handleResultNew() {
    const state = store.getState();
    const difficulty = state.game?.puzzle?.difficulty || 'easy';
    lastAttemptDifficulty = difficulty;
    startNewGame(difficulty);
  }

  function handleResultMenu() {
    route = 'home';
    if (!preview) flushAll();
    render(store.getState(), store.getState());
    requestAnimationFrame(() => focusHome());
  }

  function focusHome() {
    const target =
      document.querySelector('.home__continue:not([hidden])') ||
      document.querySelector('.difficulty') ||
      document.getElementById('home-settings');
    target?.focus({ preventScroll: true });
  }

  function focusBoard() {
    const state = store.getState();
    if (!state.game || route !== 'game') return;
    const index = Number.isInteger(state.game.selection) ? state.game.selection : firstEmptyIndex(state);
    boardView.focusCell(index, { select: false });
  }

  /* -------------------------------------------------------------- generator --- */
  function getWorkerClient() {
    if (preview) return null;
    if (!workerClient) {
      workerClient = createGeneratorClient({
        fallbackGenerate: async (options) => {
          const module = await import('./engine/generator.js');
          return module.generatePuzzle({
            ...options,
            budgetMs: Math.min(Number(options?.budgetMs) || 400, 400),
          });
        },
      });
    }
    return workerClient;
  }

  function clearPendingTimer() {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }

  async function startNewGame(difficulty, { force = false } = {}) {
    if (preview) return;
    if (!difficulty) return;
    if (!force && currentGameHasProgress() && route === 'game') {
      openNewGameSheet();
      return;
    }
    lastAttemptDifficulty = difficulty;
    generationSeq += 1;
    const seq = generationSeq;
    clearPendingTimer();
    uiPending = { difficulty, showProgress: false };
    store.dispatch(A.newGameRequest(difficulty));
    render(store.getState(), store.getState());
    pendingTimer = setTimeout(() => {
      if (seq === generationSeq && uiPending) {
        uiPending = { ...uiPending, showProgress: true };
        render(store.getState(), store.getState());
      }
    }, 150);

    mark('puzzle:request');
    const client = getWorkerClient();
    if (!client) {
      uiPending = null;
      clearPendingTimer();
      return;
    }

    try {
      const puzzle = await client.generate({
        difficulty,
        seed: randomSeed(),
        budgetMs: GENERATION_BUDGET_MS,
      });
      if (seq !== generationSeq) return;
      clearPendingTimer();
      uiPending = null;
      closeSheet();
      if (pauseView.isOpen()) pauseView.close();
      route = 'game';
      dismissedHint = null;
      const now = Date.now();
      store.dispatch(A.gameReady(puzzle, now));
      const state = store.getState();
      if (state.settings?.lastDifficulty !== difficulty) {
        store.dispatch(A.setSetting('lastDifficulty', difficulty));
      }
      if (document.visibilityState === 'hidden') store.dispatch(A.pause(Date.now()));
      persistGameNow(store.getState().game);
      mark('puzzle:ready');
      render(store.getState(), store.getState());
      if (isPhoneLandscape()) requestPause('auto');
      else if (document.visibilityState !== 'hidden') requestAnimationFrame(() => focusBoard());
    } catch (error) {
      if (seq !== generationSeq || error instanceof CancelledError) return;
      console.error('Puzzle generation failed.', error);
      clearPendingTimer();
      uiPending = null;
      store.dispatch(A.gameError(t('errors.generation')));
      if (route === 'game' && store.getState().game?.phase === 'paused') {
        store.dispatch(A.resume(Date.now()));
      }
      render(store.getState(), store.getState());
    }
  }

  /* --------------------------------------------------------------- store --- */
  function onStoreChange(next, previous, action) {
    if (next.settings !== previous.settings) {
      applySettings(next.settings);
      applyAudioSettings(next.settings);
      settingsAutosave?.schedule(snapshotSettings);
    }

    const prevGame = previous.game;
    const nextGame = next.game;
    const completedNow =
      Boolean(nextGame) &&
      nextGame.phase === 'completed' &&
      prevGame?.phase !== 'completed';

    if (completedNow) {
      const difficulty = nextGame.puzzle?.difficulty || 'easy';
      const elapsed = elapsedFor(prevGame, Date.now());
      const previousBest = prevGame && previous.stats?.bestMs
        ? previous.stats.bestMs[difficulty]
        : null;
      const clean =
        Number(elapsed) > 0 &&
        next.settings?.timer !== false &&
        (Number(nextGame.hintsUsed) || 0) === 0 &&
        (Number(nextGame.reveals) || 0) === 0 &&
        (Number(nextGame.mistakes) || 0) === 0;
      completionInfo = {
        gameId: nextGame.id,
        elapsedMs: elapsed,
        previousBest,
        bestMs: next.stats?.bestMs?.[difficulty] ?? previousBest,
        isNewBest: clean && (previousBest == null || elapsed < previousBest),
        timerEnabled: next.settings?.timer !== false,
      };
      if (completionSoundGameId !== nextGame.id) {
        completionSoundGameId = nextGame.id;
        playSound('completion');
      }
      gameAutosave?.cancel();
      if (!preview) {
        clearGame(storage);
        saveStats(storage, next.stats);
        statsAutosave?.cancel();
        storageAvailable = storage.available;
      }
      pauseView.close();
      closeSheet();
      route = 'game';
      dismissedHint = null;
      announcer.assertive(
        t('announce.solved', {
          time: formatDuration(elapsed),
          difficulty: t(`difficulties.${difficulty}`),
        }),
      );
      requestAnimationFrame(() => resultView.focusTitle());
    } else if (nextGame && nextGame.phase !== 'completed' && action?.type !== A.TYPES.TICK) {
      if (gameNeedsSave(prevGame, nextGame)) {
        if (
          !prevGame ||
          prevGame.id !== nextGame.id ||
          prevGame.phase !== nextGame.phase ||
          nextGame.phase === 'paused' ||
          action?.type === A.TYPES.RESET_GAME
        ) {
          gameAutosave?.flush(snapshotGame);
        } else {
          gameAutosave?.schedule(snapshotGame);
        }
      }
    } else if (!nextGame && prevGame) {
      gameAutosave?.cancel();
    }

    if (next.stats !== previous.stats) {
      if (completedNow || nextGame?.phase === 'completed') {
        if (!preview) saveStats(storage, next.stats);
      } else {
        statsAutosave?.schedule(snapshotStats);
      }
    }

    render(previous, next, action);
  }

  store.subscribe(onStoreChange);

  /* ------------------------------------------------------------ lifecycle --- */
  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      if (route === 'game' && store.getState().game?.phase === 'playing') {
        requestPause('auto');
      }
      flushAll();
      syncAmbient();
    }
  }

  function onPageHide() {
    if (route === 'game' && store.getState().game?.phase === 'playing') {
      requestPause('auto');
    }
    flushAll();
    syncAmbient();
  }

  function onBlur() {
    if (preview) return;
    if (document.visibilityState === 'hidden') return;
    if (route === 'game' && store.getState().game?.phase === 'playing') {
      requestPause('auto');
    }
    syncAmbient();
  }

  function onResize() {
    if (preview) return;
    if (route === 'game' && store.getState().game?.phase === 'playing' && isPhoneLandscape()) {
      requestPause('auto');
    } else {
      syncPauseDialog();
      pauseView.update(store.getState(), {
        reason: pauseReason,
        rotate: isPhoneLandscape(),
        elapsedMs: elapsedFor(store.getState().game),
      });
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      const state = store.getState();
      if (route === 'game' && state.game?.phase === 'playing') requestPause('auto');
      else syncPauseDialog();
    }
  });
  window.addEventListener('beforeunload', flushAll);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });

  const keyboard = installKeyboard({
    getState: () => store.getState(),
    isActive: () => route === 'game' && !uiPending,
    boardView,
    onSelect: (index) => {
      if (route !== 'game') return;
      store.dispatch(A.select(index));
      boardView.focusCell(index, { select: false });
    },
    onMove: (dr, dc) => {
      const before = store.getState();
      if (before.game?.phase !== 'playing') return;
      store.dispatch(A.moveSelection(dr, dc));
      const after = store.getState();
      if (Number.isInteger(after.game?.selection)) {
        boardView.focusCell(after.game.selection, { select: false });
      }
    },
    onDigit: (digit) => handleDigit(digit),
    onErase: handleErase,
    onToggleNotes: handleToggleNotes,
    onUndo: handleUndo,
    onRedo: handleRedo,
    onHint: handleHint,
    onPause: handlePauseButton,
    onNeedSelection: () => announcer.assertive(t('announce.noSelection')),
    onGiven: () => announcer.polite(t('announce.given')),
  });

  const tick = () => {
    const state = store.getState();
    if (
      !preview &&
      route === 'game' &&
      state.game?.phase === 'playing' &&
      state.game?.timer?.runningSince &&
      state.settings?.timer !== false
    ) {
      store.dispatch(A.tick(Date.now()));
    }
    const nowState = store.getState();
    updateTimer(nowState);
    if (pauseView.isOpen()) {
      pauseView.update(nowState, {
        reason: pauseReason,
        rotate: isPhoneLandscape(),
        elapsedMs: elapsedFor(nowState.game),
      });
    }
  };
  tickInterval = setInterval(tick, 500);

  checkpointInterval = setInterval(() => {
    if (preview) return;
    const state = store.getState();
    if (route === 'game' && state.game?.phase === 'playing') {
      gameAutosave?.flush(snapshotGame);
      storageAvailable = storage?.available ?? true;
    }
  }, 15000);

  /* ------------------------------------------------------------------ QA ---- */
  function rectOf(selector) {
    const element = document.querySelector(selector);
    if (!element || element.hidden) return null;
    const rect = element.getBoundingClientRect();
    return {
      x: Math.round(rect.x * 10) / 10,
      y: Math.round(rect.y * 10) / 10,
      width: Math.round(rect.width * 10) / 10,
      height: Math.round(rect.height * 10) / 10,
    };
  }

  function scheduleQaReport() {
    if (!new URLSearchParams(location.search).has('qa')) return;
    clearTimeout(scheduleQaReport.timer);
    scheduleQaReport.timer = setTimeout(() => {
      const digits = [...document.querySelectorAll('.key')].filter((el) => !el.closest('[hidden]'));
      const tools = [...document.querySelectorAll('.tool')].filter((el) => !el.closest('[hidden]'));
      const sizes = (nodes) => {
        if (!nodes.length) return null;
        const rects = nodes.map((node) => node.getBoundingClientRect());
        return {
          count: rects.length,
          minWidth: Math.round(Math.min(...rects.map((r) => r.width)) * 10) / 10,
          minHeight: Math.round(Math.min(...rects.map((r) => r.height)) * 10) / 10,
        };
      };
      const rows = [...document.querySelectorAll('.keypad__row')].map(
        (row) => row.querySelectorAll('.key').length,
      );
      const cell = document.querySelector('.cell:not([hidden])');
      const cellStyle = cell ? getComputedStyle(cell) : null;
      const noteStyle = cell ? getComputedStyle(cell.querySelector('.cell__notes')) : null;
      const report = {
        screen: root.dataset.screen,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        horizontalScroll:
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ||
          document.body.scrollWidth > window.innerWidth + 1,
        board: rectOf('.board'),
        cell: rectOf('.cell'),
        keypad: rectOf('.keypad'),
        tools: rectOf('.toolbar'),
        result: rectOf('.result'),
        digitRows: rows,
        digits: sizes(digits),
        toolButtons: sizes(tools),
        cellFontSize: cellStyle?.fontSize || null,
        noteFontSize: noteStyle?.fontSize || null,
        theme: document.documentElement.dataset.theme,
      };
      let reportNode = document.getElementById('qa-report');
      if (!reportNode) {
        reportNode = document.createElement('pre');
        reportNode.id = 'qa-report';
        reportNode.hidden = true;
        document.body.append(reportNode);
      }
      reportNode.textContent = JSON.stringify(report);
      document.documentElement.dataset.qaReady = 'true';
    }, 350);
  }

  /* ---------------------------------------------------------------- start --- */
  if (preview) {
    root.dataset.preview = previewState.previewKind || 'true';
  }
  render(null, store.getState());
  if (preview && route === 'game' && store.getState().game?.phase === 'paused') {
    pauseReason = 'manual';
    syncPauseDialog();
  }
  mark('app:ready');

  return {
    store,
    render: () => render(store.getState(), store.getState()),
    getGeneratorMode: () => (preview ? 'preview' : workerClient?.mode || 'none'),
    destroy() {
      clearInterval(tickInterval);
      clearInterval(checkpointInterval);
      clearPendingTimer();
      finishScreenSwap();
      keyboard.destroy();
      viewport.destroy();
      workerClient?.destroy();
      gameAutosave?.cancel();
      settingsAutosave?.cancel();
      statsAutosave?.cancel();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', flushAll);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.removeEventListener('pointerdown', onFirstAudioGesture, true);
      window.removeEventListener('keydown', onFirstAudioGesture, true);
      if (window.__aqsAudio?.ambient === ambient) delete window.__aqsAudio;
      sound.destroy();
      ambient.destroy();
      darkMedia?.removeEventListener?.('change', syncSystemPreferences);
      motionMedia?.removeEventListener?.('change', syncSystemPreferences);
      announcer.destroy();
    },
  };
}
