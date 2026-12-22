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
import { BRAND, formatDuration, getLocale, hintCopy, initI18n, t } from './i18n/index.js';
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
  shiftOnLayoutChange,
  swapScreens,
} from './ui/motion.js';
import { createFeedback } from './styles/vendor/quiet-grid/quiet-grid-feedback.js';
import { FEEDBACK_KIT } from './audio/feedback-kit.js';
import { createSudokuTrackLoader } from './audio/track-loader.js';
import { MOBY_TRACK_URL, MOBY_TRACK_ALTERNATES, MOBY_CACHE_NAME } from './audio/music.js';
import { createGeneratorClient, CancelledError } from './worker/client.js';

const MAX_HINTS = 3;
const GENERATION_BUDGET_MS = 2500;

/**
 * QA escape hatch: `?lang=ru` (or `?lang=en`) overrides the stored locale for
 * this load and is written back through the normal settings autosave.
 */
function localeFromUrl() {
  try {
    const value = new URLSearchParams(location.search).get('lang');
    return value === 'ru' || value === 'en' ? value : null;
  } catch {
    return null;
  }
}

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
    noteConflictsFor:
      typeof selectorModule.noteConflictsFor === 'function'
        ? selectorModule.noteConflictsFor
        : () => new Uint16Array(81),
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
    status: document.getElementById('game-status'),
    timer: document.getElementById('game-timer'),
    timerWrap: document.getElementById('game-timer-wrap'),
    timerLabel: document.getElementById('game-time-label'),
    difficulty: document.getElementById('game-difficulty'),
    difficultyText: document.getElementById('game-difficulty-text'),
    brand: document.getElementById('game-brand'),
    errorBar: document.getElementById('game-error'),
    errorText: document.getElementById('game-error-text'),
    retry: document.getElementById('game-error-retry'),
    pauseDialog: document.getElementById('dialog-pause'),
    sheetDialog: document.getElementById('dialog-sheet'),
    resultDialog: document.getElementById('dialog-result'),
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
  const urlLocale = localeFromUrl();
  if (urlLocale) initialSettings = { ...initialSettings, locale: urlLocale };

  if (preview) {
    previewState.settings = { ...(previewState.settings || DEFAULT_SETTINGS), locale: initialSettings.locale };
    initialState = previewState;
  } else {
    storage = createStorage();
    initialSettings = loadSettings(storage);
    if (urlLocale) initialSettings = { ...initialSettings, locale: urlLocale };
    initialStats = loadStats(storage);
    savedGame = loadGame(storage);
    initialState = engine.createInitialState({
      settings: initialSettings,
      stats: initialStats,
      now: Date.now(),
    });
  }

  // The dictionary must be active before any view below captures its copy.
  initI18n(initialSettings.locale);

  let workerClient = null;
  let route = initialRoute || 'home';
  let uiPending = null;
  let pendingTimer = null;
  let generationSeq = 0;
  let sheetName = null;
  let pauseReason = preview ? 'restored' : 'manual';
  let dismissedHint = null;
  let completionInfo = null;
  let completionCueGameId = null;
  let hasRendered = false;
  let lastRenderedRoute = null;
  let dockVisible = { keypad: false, hint: false };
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

  function noteConflictsFor(state) {
    const game = state?.game;
    if (!game || state?.settings?.highlightConflicts === false) return new Uint16Array(81);
    if (typeof engine.noteConflictsFor === 'function') {
      try {
        return engine.noteConflictsFor(game, state.settings);
      } catch {
        // fall through
      }
    }
    return new Uint16Array(81);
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
  let trackRuntimeStatus = null;
  let trackHandle = null;
  const trackLoader = createSudokuTrackLoader({
    onStatus: (status) => {
      trackRuntimeStatus = status;
    },
  });

  const feedback = createFeedback({
    cueKit: FEEDBACK_KIT,
    track: {
      enabled: !preview,
      url: MOBY_TRACK_URL,
      alternates: MOBY_TRACK_ALTERNATES,
      cacheName: MOBY_CACHE_NAME,
      loop: true,
      gain: 0.53,
      fadeIn: 1.8,
      fadeOut: 1.5,
      fallbackAfterMs: 4000,
      loader: async (input) => {
        const handle = await trackLoader(input);
        trackHandle = handle;
        return handle;
      },
    },
    storage: {
      load() {
        return store.getState().settings || initialSettings;
      },
      save(next) {
        // The app store remains the single settings envelope. Only fields that
        // actually differ are dispatched, so feedback's own persist cannot
        // cause a render loop.
        const current = store.getState().settings || {};
        const patch = {};
        for (const key of ['sound', 'music', 'haptics', 'volume']) {
          if (next[key] !== undefined && current[key] !== next[key]) patch[key] = next[key];
        }
        for (const [key, value] of Object.entries(patch)) {
          store.dispatch(A.setSetting(key, value));
        }
      },
    },
    sound: !preview && initialSettings.sound !== false,
    music: !preview && initialSettings.music !== false,
    haptics: initialSettings.haptics !== false,
    volume: initialSettings.volume ?? 100,
    onStatus: (state) => {
      if (new URLSearchParams(location.search).has('debug')) {
        window.__aqsAudioState = state;
      }
    },
  });

  let unlockPromise = null;
  let ambientRequested = false;

  function soundEnabledIn(state = store.getState()) {
    return state?.settings?.sound !== false;
  }

  function musicWanted(state = store.getState()) {
    return soundEnabledIn(state) && state?.settings?.music === true;
  }

  function ambientShouldPlay(state = store.getState()) {
    // Visibility is Quiet Grid's job: it fades and suspends on hidden, then
    // restores the same intent on visible. Keeping the route/phase intent here
    // means a hidden tab never clears Ambient for the next visible minute.
    return (
      !preview &&
      musicWanted(state) &&
      route === 'game' &&
      state?.game?.phase === 'playing'
    );
  }

  function syncAmbient(state = store.getState()) {
    if (preview) return;
    const wanted = ambientShouldPlay(state);
    if (wanted === ambientRequested) return;
    ambientRequested = wanted;
    feedback.setAmbient(wanted);
  }

  function unlockAudio() {
    if (preview || !soundEnabledIn()) return Promise.resolve(false);
    if (!unlockPromise) {
      unlockPromise = feedback
        .unlock()
        .then((ok) => {
          if (!ok) unlockPromise = null;
          return ok;
        })
        .catch(() => {
          unlockPromise = null;
          return false;
        });
    }
    return unlockPromise;
  }

  /**
   * Play one game cue. Haptics are deliberately independent of sound and
   * volume: a silent phone with haptics on still feels the move. The retry
   * covers the very first digit typed in the same gesture that unlocked audio.
   */
  function play(cue) {
    if (preview || !cue) return false;
    const played = feedback.play(cue);
    if (!played) {
      const audio = feedback.getState();
      const needsResume =
        soundEnabledIn() &&
        audio.supported &&
        (!audio.unlocked || audio.contextState !== 'running');
      if (needsResume) {
        // A context suspended after a tab switch is resumed from this gesture;
        // a still-pending first unlock keeps its existing promise.
        if (audio.unlocked) unlockPromise = null;
        unlockAudio().then((ok) => {
          if (ok && !preview) feedback.play(cue);
        });
      }
    }
    feedback.vibrate(cue);
    return played;
  }

  function applyAudioSettings(settings) {
    if (preview) return;
    const current = feedback.getSettings();
    const sound = settings?.sound !== false;
    const music = settings?.music === true;
    const haptics = settings?.haptics !== false;
    if (current.sound !== sound || current.music !== music || current.haptics !== haptics) {
      feedback.setEnabled({ sound, music, haptics });
    }
    const volume = Math.max(
      0,
      Math.min(100, Math.round(Number(settings?.volume ?? 100) || 0)),
    );
    if (current.volume !== volume) feedback.setVolume(volume);
  }

  function onFirstAudioGesture() {
    if (soundEnabledIn()) unlockAudio();
  }

  window.addEventListener('pointerdown', onFirstAudioGesture, { capture: true, once: true });
  window.addEventListener('keydown', onFirstAudioGesture, { capture: true, once: true });

  applyAudioSettings(store.getState().settings || initialSettings);

  if (new URLSearchParams(location.search).has('debug')) {
    window.__aqsAudio = {
      feedback,
      getState: () => feedback.getState(),
      getMode: () => trackRuntimeStatus?.status || feedback.getState().track.status,
      getStatus: () => ({
        ...feedback.getState(),
        runtime: trackRuntimeStatus,
        handle: trackHandle?.getStatus?.() || null,
      }),
      clearTrackCache: () => trackHandle?.clearCache?.() ?? false,
    };
  }

  /* ---------------------------------------------------------------- views --- */
  const homeView = createHomeView({
    mount: els.homeMount,
    onContinue: handleContinue,
    onDifficulty: handleHomeDifficulty,
    onStats: () => openStatsSheet(),
    onSettings: () => openSettingsSheet(),
    onHowToPlay: () => openHowToPlaySheet(),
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
    dialog: els.resultDialog,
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
    onHome: handlePauseHome,
    onSettings: () => {
      openSettingsSheet();
    },
    onStats: () => openStatsSheet(),
    onHowToPlay: () => openHowToPlaySheet(),
  });

  if (els.brand) els.brand.textContent = BRAND.shortName;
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
    const locale = settings?.locale === 'ru' ? 'ru' : 'en';
    if (getLocale() !== locale) initI18n(locale);
    html.lang = locale;
    const themeColor = resolved === 'dark' ? '#1C1B18' : '#F3EFE4';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor);
    });
    const motionSetting = settings?.reduceMotion || 'off';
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
    if (els.timerWrap) els.timerWrap.style.visibility = !timerEnabled || !game ? 'hidden' : '';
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
  }

  function updateHintAndDock(state, view, boardTopBefore) {
    const game = state?.game;
    const completed = game?.phase === 'completed';
    const hintVisible = Boolean(
      view.hint && view.hint !== dismissedHint && game?.phase === 'playing' && !uiPending && !completed,
    );
    const nextVisible = {
      keypad: !hintVisible && !completed,
      hint: hintVisible,
    };
    const previousVisible = dockVisible;
    const applyVisibility = () => {
      if (els.keypadMount) els.keypadMount.hidden = !nextVisible.keypad;
      if (els.hintMount) els.hintMount.hidden = !nextVisible.hint;
      if (els.toolbarMount) els.toolbarMount.hidden = completed || hintVisible;
      if (els.status) els.status.hidden = hintVisible || (completed && !uiPending);
      if (els.difficulty) els.difficulty.hidden = completed;
    };
    // Swapping keypad <-> hint changes the dock height, so the board above it
    // shifts in the flex column. Ease that shift with a transform FLIP only
    // for a live hint open/close while playing: never on first paint, route
    // change, pause or completion, and the helper skips it when the board did
    // not actually move (height-capped T/D where .game__air is already 0).
    const liveHintSwap =
      hasRendered &&
      route === 'game' &&
      game?.phase === 'playing' &&
      previousVisible.hint !== nextVisible.hint &&
      previousVisible.keypad !== nextVisible.keypad;
    if (liveHintSwap) {
      shiftOnLayoutChange(els.boardMount, applyVisibility, {
        duration: 280,
        beforeTop: boardTopBefore,
      });
    } else {
      applyVisibility();
    }
    if (nextVisible.keypad && !previousVisible.keypad) enterPanel(els.keypadMount, 280);
    if (nextVisible.hint && !previousVisible.hint) enterPanel(els.hintMount, 280);
    dockVisible = { keypad: nextVisible.keypad, hint: nextVisible.hint };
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
   * for one 360 ms crossfade, then hides the old screen. The outgoing screen is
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
      swapScreens(from, to, { duration: 360 });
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
      noteConflicts: noteConflictsFor(next),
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
      noteConflicts: view.noteConflicts,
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
    // hintView.update may hide or fill the hint panel before the dock toggles
    // `hidden`, so the board's pre-transition visual position must be read now.
    const boardTopBefore = els.boardMount && route === 'game' && !els.gameScreen?.hidden;
    const boardTop = boardTopBefore ? els.boardMount.getBoundingClientRect().top : null;
    hintView.update(next, {
      hint: view.hint,
      hintCells: view.hintCells,
      // The counter names the hint on screen; it is not spent until applied.
      hintsUsed:
        (Number(next.game?.hintsUsed) || 0) + (next.hint ? 1 : 0),
      maxHints: MAX_HINTS,
      dismissed: dismissedHint,
    });
    resultView.update(next, {
      stats: next.stats,
      completion: completionInfo,
      pending: Boolean(uiPending),
      visible: route === 'game',
    });
    updateHintAndDock(next, view, boardTop);
    updateError(next);
    syncAmbient(next);

    if (sheetName === 'settings') {
      settingsView.update(next, {
        storageAvailable,
        haptics: feedback.getState().haptics,
      });
    }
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
      class: 'ds-button ds-button--secondary ds-button--block',
      text: t(labelKey),
    });
    button.addEventListener('click', () => closeSheet());
    return button;
  }

  function openSettingsSheet() {
    if (route === 'game' && store.getState().game?.phase === 'playing') requestPause('manual');
    sheetName = 'settings';
    settingsView.update(store.getState(), {
      storageAvailable,
      haptics: feedback.getState().haptics,
    });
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

  function openHowToPlaySheet() {
    const content = createElement('div', { class: 'ds-prose' });
    content.innerHTML = t('howToPlay.body');
    sheetName = 'how-to-play';
    sheet.open({
      name: 'how-to-play',
      title: t('howToPlay.title'),
      content,
      footer: sheetCloseButton('dialogs.close'),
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
        class: 'ds-setting',
        'data-difficulty': difficulty,
      },
      [
        createElement('span', {
          class: 'ds-setting__label',
          text: t(`difficulties.${difficulty}`),
        }),
        createIcon('arrowRight', { size: 18, className: 'ds-icon' }),
      ],
    );
    button.addEventListener('click', () => onChoose(difficulty));
    return button;
  }

  function openNewGameSheet() {
    if (route === 'game' && store.getState().game?.phase === 'playing') requestPause('manual');
    newGameTarget = store.getState().game?.puzzle?.difficulty || 'easy';
    const content = createElement('div', { class: 'settings__group' }, [
      createElement('p', {
        class: 'ds-dialog__text',
        text: currentGameHasProgress() ? t('newGame.body') : t('newGame.chooseTitle'),
      }),
      createElement(
        'div',
        { class: 'ds-settings' },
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
      class: 'ds-button ds-button--ghost ds-button--block',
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
      class: 'ds-button ds-button--primary',
      text: t('newGame.start'),
    });
    start.addEventListener('click', () => {
      startNewGame(difficulty, { force: true });
      closeSheet();
    });
    const keep = createElement('button', {
      type: 'button',
      class: 'ds-button ds-button--ghost',
      text: t('newGame.keepPlaying'),
    });
    keep.addEventListener('click', () => closeSheet());
    const content = createElement('div', { class: 'settings__group' }, [
      createElement('p', { class: 'ds-dialog__text', text: t('newGame.body') }),
      createElement('p', {
        class: 'ds-dialog__text',
        text: t(`difficulties.${difficulty}`),
      }),
    ]);
    sheetName = 'confirm-new';
    sheet.open({
      name: 'confirm-new',
      title: t('newGame.title'),
      content,
      footer: createElement('div', { class: 'ds-dialog__actions' }, [start, keep]),
      onClose: handleSheetClosed,
    });
  }

  function openResetConfirm() {
    const confirm = createElement('button', {
      type: 'button',
      class: 'ds-button ds-button--primary',
      text: t('reset.confirm'),
    });
    const keep = createElement('button', {
      type: 'button',
      class: 'ds-button ds-button--ghost',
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
      content: createElement('div', { class: 'settings__group' }, [
        createElement('p', { class: 'ds-dialog__text', text: t('reset.body') }),
      ]),
      footer: createElement('div', { class: 'ds-dialog__actions' }, [confirm, keep]),
      onClose: handleSheetClosed,
    });
  }

  function openResetStatsConfirm() {
    const confirm = createElement('button', {
      type: 'button',
      class: 'ds-button ds-button--danger',
      text: t('settings.resetStatsConfirm'),
    });
    const keep = createElement('button', {
      type: 'button',
      class: 'ds-button ds-button--ghost',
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
      content: createElement('div', { class: 'settings__group' }, [
        createElement('p', { class: 'ds-dialog__text', text: t('settings.resetStatsBody') }),
      ]),
      footer: createElement('div', { class: 'ds-dialog__actions' }, [confirm, keep]),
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
      play('resume');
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
      play('resume');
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
    play('pause');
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
        play(newConflict ? 'conflict' : 'digit');
      } else if (afterValue !== beforeValue) {
        play('erase');
      } else if (afterNotes !== beforeNotes) {
        play('note');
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
      play('erase');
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
    play('undo');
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
    play('redo');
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
    // The store renders inside dispatch. Clear the previous dismissal first so
    // the new panel is not compared against the hint the player just hid.
    dismissedHint = null;
    store.dispatch(A.hint());
    const after = store.getState();
    if (after.hint) {
      play('hint');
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
    dismissedHint = null;
    store.dispatch(A.applyHint());
    const after = store.getState();
    if (after.game?.phase !== 'completed' && (after.game?.history?.length || 0) > beforeHistory) {
      play('digit');
    }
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

  function refreshLocale() {
    const locale = getLocale();
    document.documentElement.lang = locale;
    document.title = t('meta.title');
    const description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', t('meta.description'));

    homeView.refresh?.();
    boardView.refresh?.();
    keypadView.refresh?.();
    toolbarView.refresh?.();
    hintView.refresh?.();
    resultView.refresh?.();
    pauseView.refresh?.();
    settingsView.refresh?.();
    statsView.refresh?.();
    sheet.refresh?.();

    if (els.brand) els.brand.textContent = BRAND.shortName;
    if (els.retry) els.retry.textContent = t('errors.retry');
    if (els.timerLabel) els.timerLabel.textContent = t('game.time');

    // The settings sheet stays open across a language switch: retranslate its
    // chrome too, then let the next render repaint the rows.
    if (sheetName === 'settings') {
      sheet.title.textContent = t('settings.title');
      const closeButton = sheet.footer.querySelector('button');
      if (closeButton) closeButton.textContent = t('settings.close');
    }
  }

  function handleSettingChange(key, value) {
    const previousLocale = getLocale();
    store.dispatch(A.setSetting(key, value));
    applySettings(store.getState().settings || DEFAULT_SETTINGS);
    if (key === 'locale' && getLocale() !== previousLocale) refreshLocale();
    if ((key === 'sound' || key === 'music') && value === true) unlockAudio();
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
      document.querySelector('.ds-home__row--primary:not([hidden])') ||
      document.querySelector('.ds-home__row:not(:disabled)') ||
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
      if (completionCueGameId !== nextGame.id) {
        completionCueGameId = nextGame.id;
        play('completion');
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
    }
  }

  function onPageHide() {
    if (route === 'game' && store.getState().game?.phase === 'playing') {
      requestPause('auto');
    }
    flushAll();
  }

  function onBlur() {
    if (preview) return;
    if (document.visibilityState === 'hidden') return;
    if (route === 'game' && store.getState().game?.phase === 'playing') {
      requestPause('auto');
    }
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
      const cell = document.querySelector('.ds-cell:not([hidden])');
      const cellStyle = cell ? getComputedStyle(cell) : null;
      const noteStyle = cell ? getComputedStyle(cell.querySelector('.ds-cell__notes')) : null;
      const report = {
        screen: root.dataset.screen,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        documentScrollWidth: document.documentElement.scrollWidth,
        documentClientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        horizontalScroll:
          document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ||
          document.body.scrollWidth > window.innerWidth + 1,
        board: rectOf('.ds-board'),
        cell: rectOf('.ds-cell'),
        keypad: rectOf('.keypad'),
        tools: rectOf('.toolbar'),
        result: rectOf('.ds-result'),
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
      if (window.__aqsAudio?.feedback === feedback) delete window.__aqsAudio;
      if (window.__aqsAudioState) delete window.__aqsAudioState;
      feedback.destroy();
      trackHandle = null;
      darkMedia?.removeEventListener?.('change', syncSystemPreferences);
      motionMedia?.removeEventListener?.('change', syncSystemPreferences);
      announcer.destroy();
    },
  };
}
