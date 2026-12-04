/**
 * A Quiet Sudoku — optional room tone.
 *
 * The controller can run two sources through one API:
 *   1. A track-backed ambient (default: "Ana" from mobygratis, whole file,
 *      unmodified, <audio loop>), loaded only when Ambient is enabled and
 *      cached at runtime in the Cache API bucket `aqs-audio-v1`.
 *   2. A procedural low drone with filtered noise and sub-audio LFOs.
 *
 * If the track is missing, blocked, offline without cache or fails to play,
 * the procedural fallback starts silently. The game never shows an audio
 * error and never blocks on the track.
 *
 * Public API:
 *   const tone = createAmbient({ enabled: false, volume: 0.2 });
 *   await tone.unlock();   // call from a user gesture
 *   tone.setEnabled(true); // track or procedural fallback, fade in
 *   tone.setEnabled(false);// fade out, pause
 *   tone.destroy();
 *
 * The preview renderer imports AMBIENT_PARAMS so the WAV excerpt and the
 * procedural graph stay in the same neighbourhood.
 */

const DEFAULT_VOLUME = 0.2;
const FADE_IN_SECONDS = 2.6;
const FADE_OUT_SECONDS = 1.4;
const SOFT_KNEE = 0.72;
const SOFT_CEILING = 0.9;
const TRACK_FADE_IN_SECONDS = 1.8;
const TRACK_FADE_OUT_SECONDS = 1.5;
const TRACK_GAIN_MIN = 0.05;
const TRACK_GAIN_MAX = 0.12;
const TRACK_GAIN_FACTOR = 0.5;
const DEFAULT_TRACK_CACHE = 'aqs-audio-v1';

const DETUNE_CENTS = 2;
const DETUNED_ROOT = 55 * 2 ** (DETUNE_CENTS / 1200);

export const AMBIENT_PARAMS = Object.freeze({
  label: 'Room tone',
  description: 'Low drone and filtered air',
  layers: Object.freeze([
    Object.freeze({ freq: 55, gain: 0.05, wave: 'sine' }),
    Object.freeze({ freq: DETUNED_ROOT, gain: 0.0225, wave: 'sine' }),
    Object.freeze({ freq: 82.4069, gain: 0.0275, wave: 'sine' }),
    Object.freeze({ freq: 110, gain: 0.014, wave: 'sine' }),
    Object.freeze({ freq: 164.8138, gain: 0.006, wave: 'sine' }),
  ]),
  noiseGain: 0.0225,
  noiseLowpassHz: 320,
  masterLowpassHz: 420,
  masterHighpassHz: 38,
  filterSwingHz: 80,
  filterLfoHz: 0.031,
  breatheLfoHz: 0.017,
  breatheDepth: 0.012,
  loopSeconds: 10,
  fadeInSeconds: FADE_IN_SECONDS,
  fadeOutSeconds: FADE_OUT_SECONDS,
});

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Same curve as sound.js: transparent below the knee, capped above it. */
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

/** Same conservative curve as the one-shot engine. */
export function volumeToGain(volume) {
  const value = clamp(Number(volume) || 0, 0, 1);
  return 0.9 * value ** 1.3;
}

function getAudioContextCtor() {
  if (typeof globalThis === 'undefined') return null;
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

function createAudioContext() {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'playback' });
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
        // Consumers must never break the room tone.
      }
    }
  }

  return { on, off, emit, addEventListener: on, removeEventListener: off };
}

function makeNoiseBuffer(ctx) {
  const seconds = 4;
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/**
 * @typedef {Object} AmbientController
 * @property {() => Promise<boolean>} unlock
 * @property {() => boolean} start
 * @property {() => void} stop
 * @property {(enabled: boolean) => void} setEnabled
 * @property {(volume: number) => void} setVolume
 * @property {() => string} getMode
 * @property {() => Object} getStatus
 * @property {() => boolean} retryTrack
 * @property {() => void} destroy
 * @property {{ on: Function, off: Function, emit: Function, addEventListener: Function, removeEventListener: Function }} events
 */

/**
 * @param {{
 *   enabled?: boolean,
 *   volume?: number,
 *   trackUrl?: string|null,
 *   trackAlternates?: string[],
 *   trackCacheName?: string,
 * }} [options]
 * @returns {AmbientController}
 */
export function createAmbient({
  enabled = false,
  volume = DEFAULT_VOLUME,
  trackUrl = null,
  trackAlternates = [],
  trackCacheName = DEFAULT_TRACK_CACHE,
} = {}) {
  const events = createEmitter();
  let context = null;
  let output = null;
  let mix = null;
  let breath = null;
  let toneFilter = null;
  let compressor = null;
  let limiter = null;
  let noiseBuffer = null;
  let graph = null;
  let isEnabled = Boolean(enabled);
  let currentVolume = clamp(Number(volume) || 0, 0, 1);
  let destroyed = false;
  let stopTimer = null;
  let silentUnlockBuffer = null;

  const hasDocument = typeof document !== 'undefined';
  const trackCandidates = hasDocument && trackUrl
    ? [...new Set([trackUrl, ...(Array.isArray(trackAlternates) ? trackAlternates : [])])]
        .filter((url) => typeof url === 'string' && url.length > 0)
        .map((url) => {
          try {
            return new URL(url, document.baseURI).href;
          } catch {
            return url;
          }
        })
    : [];
  const hasTrack = trackCandidates.length > 0;
  let trackState = hasTrack ? 'idle' : 'none';
  let trackLoadPromise = null;
  let trackElement = null;
  let trackSource = null;
  let trackGain = null;
  let trackBlobUrl = null;
  let trackStopTimer = null;
  let trackActive = false;
  let proceduralActive = false;

  function ensureContext() {
    if (context) return true;
    context = createAudioContext();
    if (!context) return false;

    try {
      output = context.createGain();
      output.gain.value = 0;

      breath = context.createGain();
      breath.gain.value = 1;

      mix = context.createGain();
      mix.gain.value = 1;

      const rumble = context.createBiquadFilter();
      rumble.type = 'highpass';
      rumble.frequency.value = AMBIENT_PARAMS.masterHighpassHz;
      rumble.Q.value = 0.5;

      toneFilter = context.createBiquadFilter();
      toneFilter.type = 'lowpass';
      toneFilter.frequency.value = AMBIENT_PARAMS.masterLowpassHz;
      toneFilter.Q.value = 0.4;

      compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -20;
      compressor.knee.value = 10;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.02;
      compressor.release.value = 0.5;

      limiter = context.createWaveShaper();
      limiter.curve = createSoftClipCurve();
      limiter.oversample = '2x';

      mix.connect(breath);
      breath.connect(rumble);
      rumble.connect(toneFilter);
      toneFilter.connect(output);
      output.connect(compressor);
      compressor.connect(limiter);
      limiter.connect(context.destination);

      noiseBuffer = makeNoiseBuffer(context);
      return true;
    } catch {
      try {
        context.close();
      } catch {
        // No graph to preserve.
      }
      context = null;
      output = null;
      mix = null;
      breath = null;
      toneFilter = null;
      compressor = null;
      limiter = null;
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

  function buildGraph() {
    if (graph && !graph.stopped) return graph;
    if (!ensureContext()) return null;

    const sources = [];
    const nodes = [];

    for (const layer of AMBIENT_PARAMS.layers) {
      const osc = context.createOscillator();
      osc.type = layer.wave;
      osc.frequency.value = layer.freq;
      const gain = context.createGain();
      gain.gain.value = layer.gain;
      osc.connect(gain);
      gain.connect(mix);
      osc.start();
      sources.push(osc);
      nodes.push(osc, gain);
    }

    const noise = context.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const noiseFilter = context.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = AMBIENT_PARAMS.noiseLowpassHz;
    noiseFilter.Q.value = 0.5;
    const noiseGain = context.createGain();
    noiseGain.gain.value = AMBIENT_PARAMS.noiseGain;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(mix);
    noise.start();
    sources.push(noise);
    nodes.push(noise, noiseFilter, noiseGain);

    const filterLfo = context.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.value = AMBIENT_PARAMS.filterLfoHz;
    const filterDepth = context.createGain();
    filterDepth.gain.value = AMBIENT_PARAMS.filterSwingHz;
    filterLfo.connect(filterDepth);
    filterDepth.connect(toneFilter.frequency);
    filterLfo.start();
    sources.push(filterLfo);
    nodes.push(filterLfo, filterDepth);

    const breathLfo = context.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = AMBIENT_PARAMS.breatheLfoHz;
    const breathDepth = context.createGain();
    breathDepth.gain.value = AMBIENT_PARAMS.breatheDepth;
    breathLfo.connect(breathDepth);
    breathDepth.connect(breath.gain);
    breathLfo.start();
    sources.push(breathLfo);
    nodes.push(breathLfo, breathDepth);

    graph = { sources, nodes, stopped: false };
    output.gain.cancelScheduledValues(context.currentTime);
    output.gain.setValueAtTime(0, context.currentTime);
    return graph;
  }

  function startNodes() {
    if (!context || context.state !== 'running') {
      return false;
    }
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (!graph || graph.stopped) {
      if (!buildGraph()) return false;
    }
    if (!graph) return false;
    const now = context.currentTime;
    try {
      output.gain.cancelScheduledValues(now);
      output.gain.setValueAtTime(output.gain.value, now);
      output.gain.linearRampToValueAtTime(volumeToGain(currentVolume), now + FADE_IN_SECONDS);
    } catch {
      output.gain.value = volumeToGain(currentVolume);
    }
    proceduralActive = true;
    events.emit('statechange', { enabled: true, state: context.state });
    return true;
  }

  function teardownGraph() {
    if (!graph) return;
    for (const source of graph.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    for (const node of graph.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    graph = null;
  }

  function stopNodes({ immediate = false, notify = true } = {}) {
    proceduralActive = false;
    if (!context || !output) {
      return;
    }
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    const now = context.currentTime;
    const fade = immediate ? 0.02 : FADE_OUT_SECONDS;
    try {
      output.gain.cancelScheduledValues(now);
      output.gain.setValueAtTime(output.gain.value, now);
      output.gain.linearRampToValueAtTime(0, now + fade);
    } catch {
      output.gain.value = 0;
    }
    if (immediate) {
      teardownGraph();
      return;
    }
    stopTimer = setTimeout(() => {
      stopTimer = null;
      teardownGraph();
    }, (fade + 0.1) * 1000);
    if (notify) events.emit('statechange', { enabled: false, state: context?.state || 'closed' });
  }

  function trackTargetGain() {
    if (!isEnabled || currentVolume <= 0) return 0;
    return clamp(currentVolume * TRACK_GAIN_FACTOR, TRACK_GAIN_MIN, TRACK_GAIN_MAX);
  }

  function rampTrackGain(target, seconds) {
    if (!trackGain || !context) return;
    const now = context.currentTime;
    try {
      trackGain.gain.cancelScheduledValues(now);
      trackGain.gain.setValueAtTime(trackGain.gain.value, now);
      trackGain.gain.linearRampToValueAtTime(target, now + seconds);
    } catch {
      trackGain.gain.value = target;
    }
  }

  function startProcedural() {
    if (!context || context.state !== 'running') return false;
    if (proceduralActive) return true;
    return startNodes();
  }

  function stopProcedural() {
    if (!proceduralActive && !graph) return;
    stopNodes({ notify: false });
  }

  function onTrackError() {
    if (destroyed) return;
    trackState = 'unavailable';
    trackActive = false;
    if (trackGain) rampTrackGain(0, 0.2);
    if (trackElement && !trackElement.paused) {
      try {
        trackElement.pause();
      } catch {
        // Ignore.
      }
    }
    if (isEnabled) startProcedural();
  }

  function onTrackEnded() {
    if (destroyed || !isEnabled || !trackElement) return;
    try {
      trackElement.currentTime = 0;
      const promise = trackElement.play();
      if (promise && typeof promise.catch === 'function') promise.catch(onTrackError);
    } catch {
      onTrackError();
    }
  }

  function createTrackElement(blob, sourceUrl) {
    if (destroyed || !hasDocument || !ensureContext()) return false;
    let audio = null;
    let source = null;
    let gain = null;
    let objectUrl = null;
    try {
      objectUrl = URL.createObjectURL(blob);
      audio = document.createElement('audio');
      audio.loop = true;
      audio.preload = 'auto';
      audio.src = objectUrl;
      audio.volume = 1;
      audio.hidden = true;
      audio.setAttribute('aria-hidden', 'true');
      audio.setAttribute('playsinline', '');
      audio.dataset.aqsTrack = sourceUrl;
      (document.body || document.documentElement).append(audio);

      source = context.createMediaElementSource(audio);
      gain = context.createGain();
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(context.destination);

      audio.addEventListener('error', onTrackError);
      audio.addEventListener('ended', onTrackEnded);
      audio.load();

      trackElement = audio;
      trackSource = source;
      trackGain = gain;
      trackBlobUrl = objectUrl;
      trackState = 'ready';
      return true;
    } catch {
      try {
        if (gain) gain.disconnect();
        if (source) source.disconnect();
        if (audio) audio.remove();
      } catch {
        // Best effort.
      }
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore.
        }
      }
      trackState = 'unavailable';
      return false;
    }
  }

  function ensureTrack() {
    if (!hasTrack) return Promise.resolve(false);
    if (trackState === 'ready') return Promise.resolve(true);
    if (trackState === 'unavailable') return Promise.resolve(false);
    if (trackLoadPromise) return trackLoadPromise;

    trackState = 'loading';
    trackLoadPromise = (async () => {
      let blob = null;
      let sourceUrl = null;

      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(trackCacheName);
          for (const url of trackCandidates) {
            const response = await cache.match(url);
            if (response) {
              blob = await response.blob();
              sourceUrl = url;
              break;
            }
          }
        } catch {
          // Cache API is optional; continue to the network.
        }
      }

      if (!blob) {
        for (const url of trackCandidates) {
          try {
            const response = await fetch(url, { credentials: 'same-origin' });
            if (!response.ok) continue;
            const copy = response.clone();
            blob = await response.blob();
            sourceUrl = url;
            try {
              if (typeof caches !== 'undefined') {
                const cache = await caches.open(trackCacheName);
                await cache.put(url, copy);
              }
            } catch {
              // A cache write may fail in private mode or under quota; the
              // fetched blob can still be played for this session.
            }
            break;
          } catch {
            // Offline, blocked or missing file: try the next candidate.
          }
        }
      }

      if (!blob) {
        trackState = 'unavailable';
        return false;
      }
      if (destroyed) {
        trackState = 'unavailable';
        return false;
      }

      return createTrackElement(blob, sourceUrl);
    })()
      .catch(() => {
        trackState = 'unavailable';
        return false;
      })
      .finally(() => {
        trackLoadPromise = null;
      });

    return trackLoadPromise;
  }

  function playTrack() {
    if (
      !isEnabled ||
      !trackElement ||
      !trackGain ||
      !context ||
      context.state !== 'running'
    ) {
      return false;
    }
    if (trackActive && !trackElement.paused) return true;

    if (trackStopTimer) {
      clearTimeout(trackStopTimer);
      trackStopTimer = null;
    }
    if (trackElement.ended) trackElement.currentTime = 0;

    let promise;
    try {
      promise = trackElement.play();
    } catch {
      onTrackError();
      return false;
    }

    trackActive = true;
    rampTrackGain(trackTargetGain(), TRACK_FADE_IN_SECONDS);

    if (promise && typeof promise.then === 'function') {
      promise
        .then(() => {
          if (destroyed || !isEnabled || !trackActive) return;
          if (proceduralActive) stopNodes({ notify: false });
        })
        .catch(() => {
          if (destroyed) return;
          trackActive = false;
          if (trackGain) rampTrackGain(0, 0.2);
          if (isEnabled) startProcedural();
        });
    } else if (proceduralActive) {
      stopNodes({ notify: false });
    }
    return true;
  }

  function stopTrack({ immediate = false } = {}) {
    if (trackStopTimer) {
      clearTimeout(trackStopTimer);
      trackStopTimer = null;
    }
    trackActive = false;
    if (trackGain) rampTrackGain(0, immediate ? 0.02 : TRACK_FADE_OUT_SECONDS);
    const finish = () => {
      if (!trackActive && trackElement && !trackElement.paused) {
        try {
          trackElement.pause();
        } catch {
          // Ignore.
        }
      }
    };
    if (immediate) {
      finish();
      return;
    }
    trackStopTimer = setTimeout(() => {
      trackStopTimer = null;
      finish();
    }, (TRACK_FADE_OUT_SECONDS + 0.1) * 1000);
  }

  function activate() {
    if (destroyed) return false;
    if (!context || context.state !== 'running') return false;
    if (trackState === 'unavailable') {
      // A missing/blocked/failed track must not become a permanent verdict.
      // Every explicit enable/resume gets one fresh attempt.
      trackState = 'idle';
    }
    if (trackActive) return true;

    if (trackState === 'ready') {
      if (playTrack()) return true;
      return startProcedural();
    }

    if (trackState === 'idle' || trackState === 'loading') {
      const fallbackStarted = startProcedural();
      ensureTrack().then((ok) => {
        if (!ok || destroyed || !isEnabled || trackActive) return;
        playTrack();
      });
      return fallbackStarted;
    }

    return startProcedural();
  }

  function retryTrack() {
    if (destroyed || !hasTrack) return false;
    if (trackState === 'loading') return false;
    if (trackState === 'ready') {
      return isEnabled && context?.state === 'running' ? activate() : false;
    }
    trackState = 'idle';
    return isEnabled && context?.state === 'running' ? activate() : false;
  }

  function getStatus() {
    return {
      mode: getMode(),
      trackState,
      trackActive,
      proceduralActive,
      hasTrack,
      enabled: isEnabled,
      contextState: context?.state || 'none',
      trackUrl: trackElement?.dataset?.aqsTrack || trackCandidates[0] || null,
      paused: trackElement ? trackElement.paused : null,
      loop: trackElement ? trackElement.loop : null,
      currentTime: trackElement ? trackElement.currentTime : null,
      duration:
        trackElement && Number.isFinite(trackElement.duration) ? trackElement.duration : null,
      cacheName: trackCacheName,
      cacheApi: typeof caches !== 'undefined',
    };
  }

  async function unlock() {
    if (destroyed) return false;
    if (!ensureContext()) return false;
    try {
      if (context.state !== 'running') await context.resume();
    } catch {
      return false;
    }
    if (context.state !== 'running') return false;
    playSilentUnlock();
    events.emit('statechange', { state: context.state, enabled: isEnabled });
    if (isEnabled) activate();
    return true;
  }

  function start() {
    if (destroyed) return false;
    isEnabled = true;
    if (!ensureContext()) return false;
    if (context.state !== 'running') {
      events.emit('statechange', { enabled: true, state: context.state });
      return false;
    }
    return activate();
  }

  function stop() {
    if (destroyed) return;
    isEnabled = false;
    stopTrack();
    stopProcedural();
    events.emit('statechange', { enabled: false, state: context?.state || 'closed' });
  }

  function setEnabled(value) {
    if (destroyed) return;
    const next = Boolean(value);
    if (!next) {
      isEnabled = false;
      stopTrack();
      stopProcedural();
      events.emit('statechange', { enabled: false, state: context?.state || 'unavailable' });
      return;
    }

    if (isEnabled && (trackActive || proceduralActive)) {
      if (trackState === 'unavailable') {
        trackState = 'idle';
        if (context?.state === 'running') activate();
      } else if (trackActive) {
        rampTrackGain(trackTargetGain(), 0.2);
      }
      return;
    }

    isEnabled = true;
    if (context?.state !== 'running') {
      events.emit('statechange', { enabled: true, state: context?.state || 'unavailable' });
      return;
    }
    activate();
  }

  function setVolume(value) {
    if (destroyed) return;
    currentVolume = clamp(Number(value) || 0, 0, 1);
    if (proceduralActive && context && output) {
      const now = context.currentTime;
      try {
        output.gain.cancelScheduledValues(now);
        output.gain.setValueAtTime(output.gain.value, now);
        output.gain.linearRampToValueAtTime(volumeToGain(currentVolume), now + 0.05);
      } catch {
        output.gain.value = volumeToGain(currentVolume);
      }
    }
    if (trackActive) rampTrackGain(trackTargetGain(), 0.2);
    events.emit('statechange', {
      enabled: isEnabled,
      state: context?.state || 'unavailable',
      volume: currentVolume,
    });
  }

  function getMode() {
    if (!isEnabled) return 'off';
    if (trackActive) return 'track';
    if (trackState === 'loading' || trackState === 'idle') return 'loading';
    if (proceduralActive) return trackState === 'unavailable' ? 'procedural-fallback' : 'procedural';
    return trackState === 'unavailable' ? 'procedural-fallback' : 'off';
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    isEnabled = false;
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (trackStopTimer) {
      clearTimeout(trackStopTimer);
      trackStopTimer = null;
    }
    stopTrack({ immediate: true });
    teardownGraph();
    if (trackElement) {
      try {
        trackElement.pause();
        trackElement.remove();
      } catch {
        // Best effort.
      }
    }
    try {
      trackSource?.disconnect();
      trackGain?.disconnect();
    } catch {
      // Best effort.
    }
    if (trackBlobUrl) {
      try {
        URL.revokeObjectURL(trackBlobUrl);
      } catch {
        // Ignore.
      }
    }
    if (context) {
      try {
        context.close();
      } catch {
        // Best effort.
      }
    }
    context = null;
    output = null;
    mix = null;
    breath = null;
    toneFilter = null;
    compressor = null;
    limiter = null;
    noiseBuffer = null;
    silentUnlockBuffer = null;
    trackElement = null;
    trackSource = null;
    trackGain = null;
    trackBlobUrl = null;
    trackState = 'unavailable';
    events.emit('statechange', { enabled: false, state: 'closed' });
  }

  return {
    unlock,
    start,
    stop,
    setEnabled,
    setVolume,
    getMode,
    getStatus,
    retryTrack,
    destroy,
    events,
  };
}
