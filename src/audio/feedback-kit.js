/**
 * A Quiet Sudoku — Quiet Grid feedback cue kit.
 *
 * One kit for the ten game cues the player can hear. The recipes are ported
 * voice-for-voice from the original `sound.js` palette; only the container
 * changed (Quiet Grid recipe schema instead of a bespoke synth graph).
 *
 * Quiet Grid owns mixing, unlock, settings, lifecycle, haptics and the one
 * AudioContext. This module owns Sudoku's identity: felt, paper, wood and a low
 * room. UI clicks are deliberately silent and have no haptic metadata.
 *
 * Event mapping is pure and cheap because Quiet Grid may call it twice: once
 * for audio and once for haptics.
 */

export const SOUND_ORDER = Object.freeze([
  'digit',
  'note',
  'erase',
  'undo',
  'redo',
  'conflict',
  'hint',
  'pause',
  'resume',
  'completion',
]);

/**
 * Source palette. Kept in the original shape for the offline WAV renderer and
 * for parity tests. Runtime playback reads `FEEDBACK_KIT.cues[*].recipe`.
 *
 * Times are seconds; gains are relative within an event; `level` sets the
 * event's place in the overall hierarchy.
 */
export const SOUND_SPECS = Object.freeze({
  digit: {
    label: 'Digit placed',
    description: 'Felt-and-wood tick',
    duration: 0.085,
    level: 0.85,
    voices: [
      {
        kind: 'osc',
        wave: 'triangle',
        freq: 196,
        freqEnd: 174,
        glide: 0.055,
        gain: 0.6,
        attack: 0.006,
        hold: 0.006,
        decay: 0.06,
        filter: { type: 'lowpass', freq: 1200, freqEnd: 1050, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 392,
        freqEnd: 372,
        glide: 0.04,
        gain: 0.13,
        attack: 0.004,
        hold: 0.003,
        decay: 0.036,
        filter: { type: 'lowpass', freq: 1900, q: 0.4 },
      },
      {
        kind: 'noise',
        gain: 0.095,
        attack: 0.003,
        hold: 0.002,
        decay: 0.022,
        filter: { type: 'bandpass', freq: 720, freqEnd: 620, q: 2.2 },
      },
    ],
  },

  note: {
    label: 'Note toggled',
    description: 'Paper tick',
    duration: 0.05,
    level: 0.8,
    voices: [
      {
        kind: 'noise',
        gain: 0.38,
        attack: 0.002,
        hold: 0.001,
        decay: 0.027,
        filter: { type: 'bandpass', freq: 2100, freqEnd: 1850, q: 1.2 },
      },
      {
        kind: 'noise',
        gain: 0.1,
        attack: 0.002,
        hold: 0.001,
        decay: 0.018,
        filter: { type: 'highpass', freq: 900, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 330,
        freqEnd: 315,
        glide: 0.02,
        gain: 0.06,
        attack: 0.002,
        hold: 0.001,
        decay: 0.018,
        filter: { type: 'lowpass', freq: 1500, q: 0.4 },
      },
    ],
  },

  erase: {
    label: 'Erase',
    description: 'Soft felt brush',
    duration: 0.15,
    level: 0.85,
    voices: [
      {
        kind: 'noise',
        gain: 0.38,
        attack: 0.022,
        hold: 0.008,
        decay: 0.1,
        filter: { type: 'lowpass', freq: 1500, freqEnd: 800, q: 0.5 },
      },
      {
        kind: 'noise',
        gain: 0.1,
        attack: 0.018,
        hold: 0.004,
        decay: 0.07,
        filter: { type: 'highpass', freq: 300, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 128,
        freqEnd: 112,
        glide: 0.06,
        gain: 0.1,
        attack: 0.012,
        hold: 0.008,
        decay: 0.075,
        filter: { type: 'lowpass', freq: 320, q: 0.4 },
      },
    ],
  },

  undo: {
    label: 'Undo',
    description: 'Paper turn, down',
    duration: 0.105,
    level: 0.85,
    voices: [
      {
        kind: 'noise',
        gain: 0.28,
        attack: 0.008,
        hold: 0.004,
        decay: 0.075,
        filter: { type: 'bandpass', freq: 2100, freqEnd: 950, q: 0.9 },
      },
      {
        kind: 'noise',
        gain: 0.1,
        attack: 0.006,
        hold: 0.003,
        decay: 0.045,
        filter: { type: 'bandpass', freq: 700, freqEnd: 460, q: 1.1 },
      },
      {
        kind: 'osc',
        wave: 'triangle',
        freq: 220,
        freqEnd: 182,
        glide: 0.05,
        gain: 0.09,
        attack: 0.005,
        hold: 0.003,
        decay: 0.05,
        filter: { type: 'lowpass', freq: 800, q: 0.4 },
      },
    ],
  },

  redo: {
    label: 'Redo',
    description: 'Paper turn, up',
    duration: 0.1,
    level: 0.9,
    voices: [
      {
        kind: 'noise',
        gain: 0.32,
        attack: 0.006,
        hold: 0.003,
        decay: 0.065,
        filter: { type: 'bandpass', freq: 950, freqEnd: 2050, q: 0.9 },
      },
      {
        kind: 'noise',
        gain: 0.09,
        attack: 0.005,
        hold: 0.002,
        decay: 0.04,
        filter: { type: 'bandpass', freq: 500, freqEnd: 860, q: 1.1 },
      },
      {
        kind: 'osc',
        wave: 'triangle',
        freq: 182,
        freqEnd: 220,
        glide: 0.05,
        gain: 0.09,
        attack: 0.005,
        hold: 0.003,
        decay: 0.05,
        filter: { type: 'lowpass', freq: 850, q: 0.4 },
      },
    ],
  },

  conflict: {
    label: 'Conflict',
    description: 'Low, soft thud',
    duration: 0.16,
    level: 0.78,
    voices: [
      {
        kind: 'osc',
        wave: 'sine',
        freq: 84,
        freqEnd: 71,
        glide: 0.1,
        gain: 0.52,
        attack: 0.014,
        hold: 0.018,
        decay: 0.105,
        filter: { type: 'lowpass', freq: 220, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'triangle',
        freq: 126,
        freqEnd: 108,
        glide: 0.08,
        gain: 0.1,
        attack: 0.016,
        hold: 0.012,
        decay: 0.085,
        filter: { type: 'lowpass', freq: 420, q: 0.4 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 168,
        freqEnd: 156,
        glide: 0.06,
        gain: 0.07,
        attack: 0.018,
        hold: 0.008,
        decay: 0.06,
        filter: { type: 'lowpass', freq: 600, q: 0.4 },
      },
      {
        kind: 'noise',
        gain: 0.06,
        attack: 0.02,
        hold: 0.01,
        decay: 0.06,
        filter: { type: 'lowpass', freq: 260, q: 0.5 },
      },
    ],
  },

  hint: {
    label: 'Hint',
    description: 'Warm, low breath',
    duration: 0.36,
    level: 0.72,
    voices: [
      {
        kind: 'osc',
        wave: 'sine',
        freq: 174.61,
        gain: 0.3,
        attack: 0.03,
        hold: 0.055,
        decay: 0.245,
        filter: { type: 'lowpass', freq: 900, freqEnd: 700, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'triangle',
        freq: 87.31,
        gain: 0.09,
        attack: 0.032,
        hold: 0.05,
        decay: 0.235,
        filter: { type: 'lowpass', freq: 360, q: 0.4 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 261.63,
        gain: 0.05,
        attack: 0.04,
        hold: 0.035,
        decay: 0.205,
        filter: { type: 'lowpass', freq: 1200, q: 0.4 },
      },
      {
        kind: 'noise',
        gain: 0.05,
        attack: 0.04,
        hold: 0.02,
        decay: 0.2,
        filter: { type: 'bandpass', freq: 620, freqEnd: 430, q: 0.7 },
      },
    ],
  },

  pause: {
    label: 'Pause',
    description: 'Felt mute',
    duration: 0.12,
    level: 0.8,
    voices: [
      {
        kind: 'noise',
        gain: 0.24,
        attack: 0.014,
        hold: 0.006,
        decay: 0.085,
        filter: { type: 'lowpass', freq: 1100, freqEnd: 420, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 146.83,
        freqEnd: 116.54,
        glide: 0.07,
        gain: 0.13,
        attack: 0.012,
        hold: 0.005,
        decay: 0.08,
        filter: { type: 'lowpass', freq: 500, q: 0.4 },
      },
    ],
  },

  resume: {
    label: 'Resume',
    description: 'Soft inhale',
    duration: 0.115,
    level: 0.85,
    voices: [
      {
        kind: 'noise',
        gain: 0.26,
        attack: 0.012,
        hold: 0.005,
        decay: 0.08,
        filter: { type: 'lowpass', freq: 380, freqEnd: 1100, q: 0.5 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 116.54,
        freqEnd: 146.83,
        glide: 0.07,
        gain: 0.13,
        attack: 0.012,
        hold: 0.004,
        decay: 0.08,
        filter: { type: 'lowpass', freq: 520, q: 0.4 },
      },
    ],
  },

  completion: {
    label: 'Puzzle solved',
    description: 'Low, open chord',
    duration: 2.35,
    level: 0.95,
    voices: [
      {
        kind: 'osc',
        wave: 'sine',
        freq: 73.42,
        gain: 0.16,
        attack: 0.1,
        hold: 0.42,
        decay: 1.6,
        filter: { type: 'lowpass', freq: 260, q: 0.4 },
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 146.83,
        gain: 0.2,
        attack: 0.12,
        hold: 0.38,
        decay: 1.6,
        filter: { type: 'lowpass', freq: 900, q: 0.4 },
        pan: -0.12,
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 147.0,
        gain: 0.055,
        attack: 0.14,
        hold: 0.32,
        decay: 1.5,
        filter: { type: 'lowpass', freq: 900, q: 0.4 },
        pan: 0.12,
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 220,
        gain: 0.13,
        attack: 0.15,
        hold: 0.32,
        decay: 1.55,
        filter: { type: 'lowpass', freq: 1000, q: 0.4 },
        pan: 0.1,
      },
      {
        kind: 'osc',
        wave: 'sine',
        freq: 293.66,
        gain: 0.065,
        attack: 0.18,
        hold: 0.25,
        decay: 1.4,
        filter: { type: 'lowpass', freq: 1200, q: 0.4 },
        pan: -0.08,
      },
      {
        kind: 'osc',
        wave: 'triangle',
        freq: 329.63,
        gain: 0.04,
        attack: 0.22,
        hold: 0.22,
        decay: 1.3,
        filter: { type: 'lowpass', freq: 1400, q: 0.4 },
        pan: 0.08,
      },
      {
        kind: 'noise',
        gain: 0.018,
        attack: 0.3,
        hold: 0.2,
        decay: 1.6,
        filter: { type: 'lowpass', freq: 500, freqEnd: 380, q: 0.4 },
      },
    ],
  },
});

/**
 * Cue metadata. Haptics are game feedback only: the app never vibrates for a
 * settings row, a sheet, a toolbar chrome tap or any other UI affordance.
 *
 *   digit        felt tick under the finger          tap  (8 ms)
 *   note/erase   lighter paper ticks                 tick (6 ms)
 *   undo/redo    paper turns                         tap  (8 ms)
 *   conflict     low thud, priority above place      lose (two pulses: 35/90/35 ms)
 *   hint         one warm pulse                      nudge (12 ms)
 *   pause/resume silent, as the old palette was      none
 *   completion   three-beat win pattern              win
 */
const CUE_META = Object.freeze({
  digit: {
    family: 'place',
    cooldownMs: 35,
    priority: 2,
    haptic: 'tap',
  },
  note: {
    family: 'place',
    cooldownMs: 35,
    priority: 1,
    haptic: 'tick',
  },
  erase: {
    family: 'place',
    cooldownMs: 45,
    priority: 1,
    haptic: 'tick',
  },
  undo: {
    family: 'plan',
    cooldownMs: 55,
    priority: 2,
    haptic: 'tap',
  },
  redo: {
    family: 'plan',
    cooldownMs: 55,
    priority: 2,
    haptic: 'tap',
  },
  conflict: {
    family: 'feedback',
    cooldownMs: 220,
    priority: 5,
    // A double pulse reads clearly as a warning on a phone, unlike the single
    // short `tap` used for a plain digit. `lose` is [35, 90, 35] ms.
    haptic: 'lose',
  },
  hint: {
    family: 'discovery',
    cooldownMs: 180,
    priority: 3,
    haptic: 'nudge',
  },
  pause: {
    family: 'ui',
    cooldownMs: 120,
    priority: 1,
    haptic: 'none',
  },
  resume: {
    family: 'ui',
    cooldownMs: 120,
    priority: 1,
    haptic: 'none',
  },
  completion: {
    family: 'outcome',
    cooldownMs: 1600,
    priority: 6,
    duck: 0.45,
    haptic: 'win',
  },
});

function toRecipe(spec) {
  return Object.freeze({
    duration: spec.duration,
    level: spec.level,
    voices: Object.freeze(spec.voices.map((voice) => Object.freeze({ ...voice }))),
  });
}

const CUES = Object.freeze(
  Object.fromEntries(
    SOUND_ORDER.map((name) => [
      name,
      Object.freeze({
        kind: 'oneShot',
        ...CUE_META[name],
        recipe: toRecipe(SOUND_SPECS[name]),
      }),
    ]),
  ),
);

/**
 * Event vocabulary. The app can keep calling `play('digit')` for direct
 * control, while tests, previews and future input layers can resolve the same
 * intent from an event object.
 */
const EVENT_CUES = Object.freeze({
  digit: 'digit',
  'digit.place': 'digit',
  'digit.placed': 'digit',
  'digit.conflict': 'conflict',
  note: 'note',
  'note.toggle': 'note',
  'note.toggled': 'note',
  erase: 'erase',
  'cell.erase': 'erase',
  'cell.erased': 'erase',
  undo: 'undo',
  'history.undo': 'undo',
  redo: 'redo',
  'history.redo': 'redo',
  conflict: 'conflict',
  hint: 'hint',
  'hint.shown': 'hint',
  pause: 'pause',
  'game.pause': 'pause',
  'game.paused': 'pause',
  resume: 'resume',
  'game.resume': 'resume',
  'game.resumed': 'resume',
  completion: 'completion',
  solved: 'completion',
  'game.completed': 'completion',
  'puzzle.completed': 'completion',
});

export function cueForEvent(event) {
  if (!event) return null;
  if (typeof event === 'string') return EVENT_CUES[event] || null;
  if (typeof event !== 'object') return null;
  const type = typeof event.type === 'string' ? event.type : '';
  if (!type) return null;
  if (type === 'digit' && event.conflict === true) return 'conflict';
  if ((type === 'digit' || type === 'digit.place') && event.conflict === true) {
    return 'conflict';
  }
  return EVENT_CUES[type] || null;
}

/**
 * Quiet Grid cue kit. Version is intentionally numeric: the kit is game-owned
 * and can change without a DS release.
 */
export const FEEDBACK_KIT = Object.freeze({
  id: 'sudoku',
  version: 1,
  trim: 0.9,
  cues: CUES,
  events(event) {
    const cue = cueForEvent(event);
    return cue ? [cue] : [];
  },
});
