/**
 * Action types and creators.
 *
 * Core gameplay actions mirror the engine contract. Each creator also writes its
 * fields into `payload` so the UI stays compatible with either reducer shape
 * (`action.digit` or `action.payload.digit`).
 */

export const TYPES = Object.freeze({
  BOOT: 'BOOT',
  NEW_GAME_REQUEST: 'NEW_GAME_REQUEST',
  GAME_READY: 'GAME_READY',
  GAME_ERROR: 'GAME_ERROR',
  SELECT: 'SELECT',
  MOVE_SELECTION: 'MOVE_SELECTION',
  INPUT_DIGIT: 'INPUT_DIGIT',
  ERASE: 'ERASE',
  TOGGLE_NOTES_MODE: 'TOGGLE_NOTES_MODE',
  UNDO: 'UNDO',
  REDO: 'REDO',
  PAUSE: 'PAUSE',
  RESUME: 'RESUME',
  TICK: 'TICK',
  HINT: 'HINT',
  APPLY_HINT: 'APPLY_HINT',
  SET_SETTING: 'SET_SETTING',
  OPEN_DIALOG: 'OPEN_DIALOG',
  CLOSE_DIALOG: 'CLOSE_DIALOG',
  RESET_GAME: 'RESET_GAME',
  UPDATE_READY: 'UPDATE_READY',
  CLEAR_ERROR: 'CLEAR_ERROR',
  RESET_STATS: 'RESET_STATS',
});

function make(type, fields = {}) {
  return { type, ...fields, payload: { ...fields } };
}

export const boot = ({ settings, stats, savedGame, now }) =>
  make(TYPES.BOOT, { settings, stats, savedGame, now });

export const newGameRequest = (difficulty) => make(TYPES.NEW_GAME_REQUEST, { difficulty });

export const gameReady = (puzzle, now = Date.now()) => make(TYPES.GAME_READY, { puzzle, now });

export const gameError = (message) => make(TYPES.GAME_ERROR, { message });

export const select = (index) => make(TYPES.SELECT, { index });

export const moveSelection = (dr, dc) => make(TYPES.MOVE_SELECTION, { dr, dc });

export const inputDigit = (digit) => make(TYPES.INPUT_DIGIT, { digit });

export const erase = () => make(TYPES.ERASE, {});

export const toggleNotesMode = () => make(TYPES.TOGGLE_NOTES_MODE, {});

export const undo = () => make(TYPES.UNDO, {});

export const redo = () => make(TYPES.REDO, {});

export const pause = (now = Date.now()) => make(TYPES.PAUSE, { now });

export const resume = (now = Date.now()) => make(TYPES.RESUME, { now });

export const tick = (now = Date.now()) => make(TYPES.TICK, { now });

export const hint = () => make(TYPES.HINT, {});

export const applyHint = () => make(TYPES.APPLY_HINT, {});

export const setSetting = (key, value) => make(TYPES.SET_SETTING, { key, value });

export const openDialog = (name) => make(TYPES.OPEN_DIALOG, { name });

export const closeDialog = () => make(TYPES.CLOSE_DIALOG, {});

export const resetGame = (now = Date.now()) => make(TYPES.RESET_GAME, { now });

export const updateReady = (ready = true) => make(TYPES.UPDATE_READY, { ready });

export const clearError = () => make(TYPES.CLEAR_ERROR, {});

/** App-level statistics reset; the root reducer replaces the stats object. */
export const resetStats = () => make(TYPES.RESET_STATS, {});
