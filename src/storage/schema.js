/**
 * Storage keys, defaults, envelope handling, validation and game serialisation.
 *
 * This module is deliberately independent of the DOM and the engine internals.
 * It knows the documented serialisation format from the tech plan and validates
 * every field before a saved game is trusted.
 */

export const KEYS = Object.freeze({
  settings: 'aqs.settings',
  game: 'aqs.game',
  stats: 'aqs.stats',
});

export const SCHEMA = Object.freeze({
  settings: 4,
  game: 1,
  stats: 1,
});

export const LIMITS = Object.freeze({
  settings: 8 * 1024,
  game: 32 * 1024,
  stats: 16 * 1024,
});

export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard', 'expert']);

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

export const DEFAULT_STATS = Object.freeze({
  started: Object.freeze({ easy: 0, medium: 0, hard: 0, expert: 0 }),
  completed: Object.freeze({ easy: 0, medium: 0, hard: 0, expert: 0 }),
  bestMs: Object.freeze({ easy: null, medium: null, hard: null, expert: null }),
  totalMistakes: 0,
  totalHints: 0,
  lastCompletedAt: null,
});

const NOTE_MASK = 0x3fe;
const THEMES = new Set(['system', 'light', 'dark']);
const DIGIT_SIZES = new Set(['s', 'm', 'l']);
const MOTION = new Set(['system', 'on', 'off', 'reduced']);

export function normalizeVolume(value, fallback = DEFAULT_SETTINGS.volume) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(100, Math.max(0, Math.round(number)));
}

function schemaNameFor(key) {
  if (key === KEYS.settings) return 'settings';
  if (key === KEYS.game) return 'game';
  if (key === KEYS.stats) return 'stats';
  return key;
}

export function cloneSettings(value = DEFAULT_SETTINGS) {
  return {
    theme: THEMES.has(value.theme) ? value.theme : DEFAULT_SETTINGS.theme,
    digitSize: DIGIT_SIZES.has(value.digitSize) ? value.digitSize : DEFAULT_SETTINGS.digitSize,
    highlightConflicts:
      typeof value.highlightConflicts === 'boolean'
        ? value.highlightConflicts
        : DEFAULT_SETTINGS.highlightConflicts,
    highlightSameDigits:
      typeof value.highlightSameDigits === 'boolean'
        ? value.highlightSameDigits
        : DEFAULT_SETTINGS.highlightSameDigits,
    autoClearNotes:
      typeof value.autoClearNotes === 'boolean'
        ? value.autoClearNotes
        : DEFAULT_SETTINGS.autoClearNotes,
    reduceMotion: MOTION.has(value.reduceMotion)
      ? value.reduceMotion === 'reduced'
        ? 'on'
        : value.reduceMotion
      : DEFAULT_SETTINGS.reduceMotion,
    timer: typeof value.timer === 'boolean' ? value.timer : DEFAULT_SETTINGS.timer,
    sound: typeof value.sound === 'boolean' ? value.sound : DEFAULT_SETTINGS.sound,
    music:
      typeof value.music === 'boolean'
        ? value.music
        : typeof value.ambient === 'boolean'
          ? value.ambient
          : DEFAULT_SETTINGS.music,
    haptics:
      typeof value.haptics === 'boolean' ? value.haptics : DEFAULT_SETTINGS.haptics,
    volume: normalizeVolume(value.volume, DEFAULT_SETTINGS.volume),
    // Enum, not a free string: old saves predate the field and land on 'en'.
    locale: value.locale === 'ru' ? 'ru' : DEFAULT_SETTINGS.locale,
    lastDifficulty: DIFFICULTIES.includes(value.lastDifficulty)
      ? value.lastDifficulty
      : DEFAULT_SETTINGS.lastDifficulty,
  };
}

export function cloneStats(value = DEFAULT_STATS) {
  const started = {};
  const completed = {};
  const bestMs = {};
  for (const difficulty of DIFFICULTIES) {
    const s = value?.started?.[difficulty];
    const c = value?.completed?.[difficulty];
    const b = value?.bestMs?.[difficulty];
    started[difficulty] = Number.isInteger(s) && s >= 0 ? s : 0;
    completed[difficulty] = Number.isInteger(c) && c >= 0 ? c : 0;
    bestMs[difficulty] = Number.isInteger(b) && b > 0 ? b : null;
  }
  return {
    started,
    completed,
    bestMs,
    totalMistakes:
      Number.isInteger(value?.totalMistakes) && value.totalMistakes >= 0
        ? value.totalMistakes
        : 0,
    totalHints:
      Number.isInteger(value?.totalHints) && value.totalHints >= 0 ? value.totalHints : 0,
    lastCompletedAt:
      Number.isFinite(value?.lastCompletedAt) && value.lastCompletedAt > 0
        ? value.lastCompletedAt
        : null,
  };
}

function backupCorrupt(storage, key, raw) {
  try {
    storage.write(`aqs.corrupt.${key}`, raw);
  } catch {
    // A backup is a courtesy, never a reason to fail boot.
  }
}

function readEnvelope(storage, key) {
  const raw = storage.read(key);
  if (raw == null) return { ok: false, reason: 'missing' };
  const schemaName = schemaNameFor(key);
  const version = SCHEMA[schemaName];

  let envelope;
  try {
    envelope = JSON.parse(raw);
  } catch {
    console.warn(`Ignoring corrupt ${key}.`);
    backupCorrupt(storage, key, raw);
    storage.remove(key);
    return { ok: false, reason: 'corrupt' };
  }

  if (
    !envelope ||
    typeof envelope !== 'object' ||
    !Number.isInteger(envelope.v) ||
    envelope.v < 1 ||
    !('data' in envelope)
  ) {
    console.warn(`Ignoring invalid envelope in ${key}.`);
    backupCorrupt(storage, key, raw);
    storage.remove(key);
    return { ok: false, reason: 'invalid' };
  }

  if (envelope.v > version) {
    // A newer version of the app has written this key. Do not clobber it.
    storage.block(key);
    console.warn(`${key} was written by a newer version; saving is paused for this key.`);
    return { ok: false, reason: 'future' };
  }

  let data = envelope.data;
  if (envelope.v < version) {
    try {
      data = migrate(schemaName, envelope.v, data);
    } catch (error) {
      console.warn(`Migration failed for ${key}.`, error);
      return { ok: false, reason: 'migration' };
    }
  }

  return { ok: true, data, savedAt: Number(envelope.savedAt) || 0, raw };
}

function writeEnvelope(storage, key, data, savedAt = Date.now()) {
  const schemaName = schemaNameFor(key);
  const version = SCHEMA[schemaName];
  let serialised;
  try {
    serialised = JSON.stringify({ v: version, savedAt, data });
  } catch {
    return false;
  }
  if (serialised.length > LIMITS[schemaName]) {
    console.warn(`${key} exceeds its ${LIMITS[schemaName]} byte budget; write skipped.`);
    return false;
  }
  return storage.write(key, serialised);
}

/* ------------------------------------------------------------------ settings */

export function loadSettings(storage) {
  const result = readEnvelope(storage, KEYS.settings);
  if (!result.ok || !result.data || typeof result.data !== 'object') {
    return cloneSettings();
  }
  return cloneSettings(result.data);
}

export function saveSettings(storage, settings) {
  return writeEnvelope(storage, KEYS.settings, cloneSettings(settings));
}

/* ---------------------------------------------------------------------- game */

function formatGrid(values) {
  let text = '';
  for (let i = 0; i < 81; i += 1) text += String(values?.[i] || 0);
  return text;
}

function parseGrid(text) {
  if (typeof text !== 'string' || !/^[0-9]{81}$/.test(text)) return null;
  const values = new Uint8Array(81);
  for (let i = 0; i < 81; i += 1) values[i] = text.charCodeAt(i) - 48;
  return values;
}

function hasConflicts(values) {
  for (let unit = 0; unit < 27; unit += 1) {
    const seen = new Set();
    for (let k = 0; k < 9; k += 1) {
      const index =
        unit < 9
          ? unit * 9 + k
          : unit < 18
            ? k * 9 + (unit - 9)
            : Math.floor((unit - 18) / 3) * 27 + ((unit - 18) % 3) * 3 + Math.floor(k / 3) * 9 + (k % 3);
      const value = values[index];
      if (!value) continue;
      if (seen.has(value)) return true;
      seen.add(value);
    }
  }
  return false;
}

function isSolvedGrid(values) {
  if (!values || values.length !== 81) return false;
  if (values.some((value) => value < 1 || value > 9)) return false;
  return !hasConflicts(values);
}

function sanitiseRating(rating) {
  if (!rating || typeof rating !== 'object') return null;
  return {
    tier: Number.isFinite(rating.tier) ? rating.tier : null,
    label: typeof rating.label === 'string' ? rating.label : null,
    solved: Boolean(rating.solved),
    clueCount: Number.isInteger(rating.clueCount) ? rating.clueCount : null,
  };
}

export function encodeGame(game) {
  if (!game || !game.puzzle || !game.board) return null;
  const { puzzle, board, timer } = game;
  if (!puzzle.givens || !puzzle.solution || !board.values) return null;

  const running = Number(timer?.runningSince);
  const elapsedMs = Math.max(
    0,
    Math.round((Number(timer?.elapsedMs) || 0) + (running ? Date.now() - running : 0)),
  );

  return {
    id: String(game.id || makeId('game')),
    difficulty: puzzle.difficulty,
    seed: Number(puzzle.seed) || 0,
    algoVersion: Number(puzzle.algoVersion) || 1,
    givens: formatGrid(puzzle.givens),
    solution: formatGrid(puzzle.solution),
    values: formatGrid(board.values),
    notes: Array.from(board.notes || new Uint16Array(81), (mask) => (Number(mask) || 0) & NOTE_MASK),
    elapsedMs,
    mistakes: Math.max(0, Math.round(Number(game.mistakes) || 0)),
    hintsUsed: Math.max(0, Math.round(Number(game.hintsUsed) || 0)),
    reveals: Math.max(0, Math.round(Number(game.reveals) || 0)),
    phase: 'paused',
    startedAt: Number(game.startedAt) || Date.now(),
    completedAt: null,
    startCounted: Boolean(game.startCounted),
    timerStarted: Boolean(game.timer?.started),
    rating: sanitiseRating(puzzle.rating),
    createdAt: Number(puzzle.createdAt) || Number(game.startedAt) || Date.now(),
  };
}

export function decodeGame(data, now = Date.now()) {
  if (!data || typeof data !== 'object') return null;

  const givens = parseGrid(data.givens);
  const solution = parseGrid(data.solution);
  const values = parseGrid(data.values);
  if (!givens || !solution || !values) return null;
  if (!isSolvedGrid(solution)) return null;
  if (hasConflicts(givens)) return null;

  for (let i = 0; i < 81; i += 1) {
    if (givens[i] && givens[i] !== solution[i]) return null;
    if (givens[i] && values[i] !== givens[i]) return null;
    if (values[i] > 9) return null;
  }

  if (!Array.isArray(data.notes) || data.notes.length !== 81) return null;
  const notes = new Uint16Array(81);
  for (let i = 0; i < 81; i += 1) {
    const mask = data.notes[i];
    if (!Number.isInteger(mask) || mask < 0 || mask > NOTE_MASK) return null;
    if (mask && values[i] !== 0) return null;
    notes[i] = mask & NOTE_MASK;
  }

  if (!DIFFICULTIES.includes(data.difficulty)) return null;

  const elapsedMs = Math.max(0, Number(data.elapsedMs) || 0);
  if (elapsedMs > 30 * 24 * 60 * 60 * 1000) return null;
  const startedAt = Number(data.startedAt);
  const createdAt = Number(data.createdAt) || startedAt;
  if (!Number.isFinite(startedAt) || startedAt <= 0) return null;
  if (startedAt > now + 60 * 60 * 1000 || createdAt > now + 60 * 60 * 1000) return null;

  const id = typeof data.id === 'string' && data.id ? data.id : makeId('game');
  const rating = sanitiseRating(data.rating);
  const puzzle = {
    difficulty: data.difficulty,
    seed: Number(data.seed) || 0,
    algoVersion: Number(data.algoVersion) || 1,
    givens,
    solution,
    rating,
    createdAt,
  };

  return {
    id,
    puzzle,
    board: {
      givens,
      values,
      notes,
    },
    phase: 'paused',
    selection: null,
    notesMode: false,
    mistakes: Math.max(0, Math.round(Number(data.mistakes) || 0)),
    hintsUsed: Math.max(0, Math.round(Number(data.hintsUsed) || 0)),
    reveals: Math.max(0, Math.round(Number(data.reveals) || 0)),
    timer: {
      elapsedMs,
      runningSince: null,
      started: Boolean(data.timerStarted || elapsedMs > 0),
    },
    history: [],
    future: [],
    startCounted: Boolean(data.startCounted || data.timerStarted || elapsedMs > 0),
    startedAt,
    completedAt: null,
  };
}

export function loadGame(storage, now = Date.now()) {
  const result = readEnvelope(storage, KEYS.game);
  if (!result.ok) return null;
  const game = decodeGame(result.data, now);
  if (!game) {
    console.warn('Saved game failed validation; starting without it.');
    storage.remove(KEYS.game);
    return null;
  }
  return game;
}

export function saveGame(storage, game) {
  if (!game || game.phase === 'completed') return false;
  const data = encodeGame(game);
  if (!data) return false;
  return writeEnvelope(storage, KEYS.game, data);
}

export function clearGame(storage) {
  storage.remove(KEYS.game);
}

/* --------------------------------------------------------------------- stats */

export function loadStats(storage) {
  const result = readEnvelope(storage, KEYS.stats);
  if (!result.ok || !result.data || typeof result.data !== 'object') {
    return cloneStats();
  }
  return cloneStats(result.data);
}

export function saveStats(storage, stats) {
  return writeEnvelope(storage, KEYS.stats, cloneStats(stats));
}

/* ----------------------------------------------------------------- migration */

const MIGRATIONS = {
  settings: {
    2: (data) => ({
      ...data,
      sound: typeof data.sound === 'boolean' ? data.sound : DEFAULT_SETTINGS.sound,
    }),
    // 2026-12-04: music is now on by default; turn ambient on for existing saves.
    3: (data) => ({ ...data, ambient: true }),
    // 2026-12-07 (schema v4): ambient becomes music; haptics and a 0..100
    // master volume join the schema. A legacy 0.9 volume is 90 %, not 1 %.
    4: (data) => {
      const source = data && typeof data === 'object' ? data : {};
      const { ambient, ...rest } = source;
      const legacyVolume = source.volume;
      let volume = DEFAULT_SETTINGS.volume;
      if (
        legacyVolume !== null &&
        legacyVolume !== undefined &&
        legacyVolume !== '' &&
        Number.isFinite(Number(legacyVolume))
      ) {
        const number = Number(legacyVolume);
        volume = number > 0 && number <= 1 ? Math.round(number * 100) : normalizeVolume(number);
      }
      return {
        ...rest,
        music:
          typeof source.music === 'boolean'
            ? source.music
            : typeof ambient === 'boolean'
              ? ambient
              : DEFAULT_SETTINGS.music,
        haptics:
          typeof source.haptics === 'boolean' ? source.haptics : DEFAULT_SETTINGS.haptics,
        volume,
      };
    },
  },
  game: {},
  stats: {},
};

export function migrate(key, fromVersion, data) {
  let current = data;
  const table = MIGRATIONS[key] || {};
  const version = SCHEMA[key];
  for (let v = fromVersion + 1; v <= version; v += 1) {
    const step = table[v];
    if (typeof step === 'function') current = step(current);
  }
  return current;
}

/* -------------------------------------------------------------------- helpers */

export function makeId(prefix = 'game') {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch {
    // fall through
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Exposed for tests and QA tooling. */
export const internals = { parseGrid, formatGrid, hasConflicts, isSolvedGrid };
