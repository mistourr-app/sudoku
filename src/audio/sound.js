/**
 * A Quiet Sudoku — one-shot sound synthesis.
 *
 * The palette is tactile, not playful: felt, paper, wood and a low room.
 * Everything is synthesised at runtime from oscillators, filtered noise and
 * gain envelopes. There are no samples, no fetches and no AudioWorklet.
 *
 * Public API:
 *   const sound = createSound({ enabled: true, volume: 0.9 });
 *   await sound.unlock();          // call from a user gesture
 *   sound.play('digit');
 *   sound.setEnabled(false);
 *   sound.setVolume(0.2);
 *   sound.destroy();
 *   sound.events.on('play', ({ name }) => { ... });
 *
 * If WebAudio is missing or blocked, every method is a safe no-op.
 * The context is created lazily and is never resumed outside a gesture.
 */

const SAMPLE_RATE_FALLBACK = 44100;
const MAX_VOICES = 24;
const SOFT_KNEE = 0.72;
const SOFT_CEILING = 0.9;
const DEFAULT_VOLUME = 0.9;

/** Cooldowns keep fast input from stacking identical transients. */
const COOLDOWN_MS = Object.freeze({
  digit: 35,
  note: 35,
  erase: 45,
  undo: 55,
  redo: 55,
  conflict: 220,
  hint: 180,
  pause: 120,
  resume: 120,
  completion: 1600,
});

/**
 * The sound map is also the source of truth for the preview renderer and the
 * demo. Times are seconds; gains are relative within an event; `level` sets
 * the event's place in the overall hierarchy.
 *
 * A voice envelope is: linear attack, hold, exponential decay to -80 dB.
 * Filters use BiquadFilterNode semantics (Q is in dB for low/high pass).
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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Perceptual volume control: quiet at the low end, still conservative at 1.
 * 0 is real silence.
 */
export function volumeToGain(volume) {
  const value = clamp(Number(volume) || 0, 0, 1);
  return 0.9 * value ** 1.3;
}

/**
 * A memoryless soft ceiling. Below the knee the curve is transparent; above it
 * the signal bends into a hard cap, so no combination of voices can clip.
 */
export function createSoftClipCurve(size = 2048) {
  const curve = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    const x = (i / (size - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y =
      a <= SOFT_KNEE
        ? a
        : SOFT_KNEE +
          (SOFT_CEILING - SOFT_KNEE) *
            Math.tanh((a - SOFT_KNEE) / (SOFT_CEILING - SOFT_KNEE));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

function getAudioContextCtor() {
  if (typeof globalThis === 'undefined') return null;
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

function createAudioContext() {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

function createEmitter() {
  const listeners = new Map();

  function on(type, listener) {
    if (typeof type !== 'string' || typeof listener !== 'function') return () => {};
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(listener);
    return () => off(type, listener);
  }

  function off(type, listener) {
    const set = listeners.get(type);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) listeners.delete(type);
  }

  function emit(type, detail) {
    const set = listeners.get(type);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(detail);
      } catch {
        // A consumer must never be able to break playback.
      }
    }
  }

  return { on, off, emit, addEventListener: on, removeEventListener: off };
}

function makeNoiseBuffer(ctx) {
  const seconds = 2;
  const length = Math.max(1, Math.floor((ctx.sampleRate || SAMPLE_RATE_FALLBACK) * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate || SAMPLE_RATE_FALLBACK);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function envelopeEnd(voice) {
  return voice.attack + voice.hold + voice.decay;
}

/**
 * @typedef {Object} SoundController
 * @property {() => Promise<boolean>} unlock
 * @property {(name: string) => boolean} play
 * @property {(enabled: boolean) => void} setEnabled
 * @property {(volume: number) => void} setVolume
 * @property {() => void} destroy
 * @property {{ on: Function, off: Function, emit: Function, addEventListener: Function, removeEventListener: Function }} events
 */

/**
 * Create one-shot sound engine.
 * @param {{ enabled?: boolean, volume?: number }} [options]
 * @returns {SoundController}
 */
export function createSound({ enabled = true, volume = DEFAULT_VOLUME } = {}) {
  const events = createEmitter();
  let context = null;
  let input = null;
  let noiseBuffer = null;
  let isEnabled = Boolean(enabled);
  let currentVolume = clamp(Number(volume) || 0, 0, 1);
  let destroyed = false;
  let activeVoices = 0;
  let silentUnlockBuffer = null;
  const lastPlayed = Object.create(null);
  const voiceTimers = new Set();
  const endTimers = new Set();

  function getTargetGain() {
    return isEnabled ? volumeToGain(currentVolume) : 0;
  }

  function applyGain(immediate = false) {
    if (!context || !input) return;
    const now = context.currentTime;
    const target = getTargetGain();
    try {
      input.gain.cancelScheduledValues(now);
      input.gain.setValueAtTime(input.gain.value, now);
      input.gain.linearRampToValueAtTime(target, now + (immediate ? 0.005 : 0.03));
    } catch {
      input.gain.value = target;
    }
  }

  function buildGraph() {
    if (context && input) return true;
    context = createAudioContext();
    if (!context) return false;

    try {
      input = context.createGain();
      input.gain.value = 0;

      const rumble = context.createBiquadFilter();
      rumble.type = 'highpass';
      rumble.frequency.value = 35;
      rumble.Q.value = 0.5;

      const tone = context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 9500;
      tone.Q.value = 0.3;

      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 10;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.25;

      const limiter = context.createWaveShaper();
      limiter.curve = createSoftClipCurve();
      limiter.oversample = '2x';

      input.connect(rumble);
      rumble.connect(tone);
      tone.connect(compressor);
      compressor.connect(limiter);
      limiter.connect(context.destination);

      noiseBuffer = makeNoiseBuffer(context);
      input.gain.value = getTargetGain();
      return true;
    } catch {
      try {
        context.close();
      } catch {
        // Ignore a failed close; there is no graph to keep.
      }
      context = null;
      input = null;
      noiseBuffer = null;
      return false;
    }
  }

  function playSilentUnlock() {
    if (!context || silentUnlockBuffer) return;
    try {
      const source = context.createBufferSource();
      const buffer = context.createBuffer(1, 1, context.sampleRate);
      source.buffer = buffer;
      source.connect(context.destination);
      source.start(0);
      source.stop(0.001);
      silentUnlockBuffer = source;
      source.onended = () => {
        source.disconnect();
        silentUnlockBuffer = null;
      };
    } catch {
      silentUnlockBuffer = null;
    }
  }

  function scheduleVoice(voice, level, start) {
    const peak = Math.max(0.0001, voice.gain * level);
    const end = start + envelopeEnd(voice);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + voice.attack);
    if (voice.hold > 0) gain.gain.setValueAtTime(peak, start + voice.attack + voice.hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    let filter = null;
    if (voice.filter) {
      filter = context.createBiquadFilter();
      filter.type = voice.filter.type;
      filter.frequency.setValueAtTime(
        Math.max(20, voice.filter.freq),
        start,
      );
      if (voice.filter.freqEnd && voice.filter.freqEnd !== voice.filter.freq) {
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(20, voice.filter.freqEnd),
          start + (voice.filter.glide || voice.glide || 0.08),
        );
      }
      filter.Q.value = Number.isFinite(voice.filter.q) ? voice.filter.q : 0.7071;
    }

    let panner = null;
    if (Number.isFinite(voice.pan) && voice.pan !== 0 && typeof context.createStereoPanner === 'function') {
      panner = context.createStereoPanner();
      panner.pan.value = clamp(voice.pan, -1, 1);
    }

    let source;
    if (voice.kind === 'noise') {
      source = context.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      const offset = Math.random() * Math.max(0, noiseBuffer.duration - 0.05);
      source.start(start, offset);
    } else {
      source = context.createOscillator();
      source.type = voice.wave || 'sine';
      source.frequency.setValueAtTime(Math.max(1, voice.freq), start);
      if (voice.freqEnd && voice.freqEnd !== voice.freq) {
        source.frequency.exponentialRampToValueAtTime(
          Math.max(1, voice.freqEnd),
          start + (voice.glide || 0.05),
        );
      }
      source.detune.setValueAtTime((Math.random() * 2 - 1) * 4, start);
      source.start(start);
    }

    let tail = source;
    if (filter) {
      tail.connect(filter);
      tail = filter;
    }
    if (panner) {
      tail.connect(panner);
      tail = panner;
    }
    tail.connect(gain);
    gain.connect(input);

    try {
      source.stop(end + 0.025);
    } catch {
      // Older implementations can reject a stop before start; the call above
      // already scheduled the start, so natural cleanup still applies.
    }

    source.onended = () => {
      try {
        source.disconnect();
        filter?.disconnect();
        panner?.disconnect();
        gain.disconnect();
      } catch {
        // The context may already be closed.
      }
    };
  }

  /**
   * Create/resume the context. This is the only method intended to be called
   * directly from a pointer/keyboard gesture.
   * @returns {Promise<boolean>}
   */
  async function unlock() {
    if (destroyed) return false;
    if (!buildGraph()) return false;
    try {
      if (context.state !== 'running') await context.resume();
    } catch {
      return false;
    }
    if (context.state !== 'running') return false;
    playSilentUnlock();
    applyGain(true);
    events.emit('statechange', { state: context.state, enabled: isEnabled });
    return true;
  }

  /**
   * Play a named event. Safe to call at any time; never throws and never
   * resumes a suspended context on its own beyond a best-effort attempt.
   * @param {string} name
   * @returns {boolean}
   */
  function play(name) {
    if (destroyed || !isEnabled || currentVolume <= 0) return false;
    const spec = SOUND_SPECS[name];
    if (!spec) return false;
    const t = nowMs();
    if (t - (lastPlayed[name] || -Infinity) < (COOLDOWN_MS[name] || 0)) return false;
    if (!buildGraph() || !context) return false;
    if (context.state === 'closed' || context.state !== 'running') return false;
    if (activeVoices + spec.voices.length > MAX_VOICES) return false;

    const start = context.currentTime + 0.006;
    const voiceCount = spec.voices.length;
    activeVoices += voiceCount;

    for (const voice of spec.voices) scheduleVoice(voice, spec.level, start);

    lastPlayed[name] = t;
    events.emit('play', {
      name,
      duration: spec.duration,
      level: spec.level,
      label: spec.label,
    });

    const cleanup = setTimeout(() => {
      voiceTimers.delete(cleanup);
      activeVoices = Math.max(0, activeVoices - voiceCount);
    }, spec.duration * 1000 + 120);
    voiceTimers.add(cleanup);

    const end = setTimeout(() => {
      endTimers.delete(end);
      events.emit('end', { name });
    }, spec.duration * 1000);
    endTimers.add(end);

    return true;
  }

  function setEnabled(value) {
    if (destroyed) return;
    isEnabled = Boolean(value);
    applyGain();
    events.emit('statechange', {
      state: context?.state || 'unavailable',
      enabled: isEnabled,
    });
  }

  function setVolume(value) {
    if (destroyed) return;
    currentVolume = clamp(Number(value) || 0, 0, 1);
    applyGain();
    events.emit('statechange', {
      state: context?.state || 'unavailable',
      enabled: isEnabled,
      volume: currentVolume,
    });
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    isEnabled = false;
    for (const timer of voiceTimers) clearTimeout(timer);
    for (const timer of endTimers) clearTimeout(timer);
    voiceTimers.clear();
    endTimers.clear();
    activeVoices = 0;
    if (context) {
      try {
        context.close();
      } catch {
        // Closing is best effort.
      }
    }
    context = null;
    input = null;
    noiseBuffer = null;
    silentUnlockBuffer = null;
    events.emit('statechange', { state: 'closed', enabled: false });
  }

  return { unlock, play, setEnabled, setVolume, destroy, events };
}
