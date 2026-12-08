/**
 * A Quiet Sudoku — Quiet Grid 0.4.1 track.loader adapter.
 *
 * Ambient is Ana only. Quiet Grid owns the AudioContext, music bus, fades,
 * visibility and destroy; this adapter owns the transport:
 *
 *   Cache API / fetch -> <audio loop> -> MediaElementSource -> destination
 *
 * There is no procedural room tone, drone, noise bed or fallback sound. If Ana
 * is missing, blocked, offline or unplayable, the adapter stays silent and
 * Quiet Grid reports `unavailable`/`error`. Silence is a valid state.
 */

const TRACK_CACHE_DEFAULT = 'aqs-audio-v1';

function safeCall(callback, value) {
  try {
    callback?.(value);
  } catch {
    // Diagnostics must never break playback.
  }
}

function resolveCandidates(url, alternates) {
  const list = [];
  for (const candidate of [url, ...(Array.isArray(alternates) ? alternates : [])]) {
    if (typeof candidate !== 'string' || !candidate) continue;
    let resolved = candidate;
    try {
      if (typeof document !== 'undefined' && document?.baseURI) {
        resolved = new URL(candidate, document.baseURI).href;
      }
    } catch {
      // Keep the original string; fetch will report a useful error.
    }
    if (!list.includes(resolved)) list.push(resolved);
  }
  return list;
}

/**
 * Build a loader function suitable for `track.loader`.
 * The returned Promise resolves only when Ana is actually ready. A failed
 * fetch leaves the Promise pending so Quiet Grid's `fallbackAfterMs` reports
 * `unavailable` and keeps the game silent; there is nothing to fall back to.
 *
 * @param {{ onStatus?: (status: Object) => void }} [options]
 */
export function createSudokuTrackLoader({ onStatus } = {}) {
  return function loadSudokuTrack({ context, destination, config = {} }) {
    const cacheName = config.cacheName || TRACK_CACHE_DEFAULT;
    const loop = config.loop !== false;
    const candidates = resolveCandidates(config.url, config.alternates);
    const hasTrack = candidates.length > 0;

    let disposed = false;
    let status = hasTrack ? 'loading' : 'unavailable';
    let error = hasTrack ? null : 'Ana is not configured';
    let trackUrl = candidates[0] || null;
    let playing = false;
    let audio = null;
    let source = null;
    let gain = null;
    let objectUrl = null;

    function snapshot() {
      return {
        status,
        playing,
        cacheName,
        error,
        trackUrl,
      };
    }

    function emit() {
      safeCall(onStatus, snapshot());
    }

    function setStatus(next, message = null) {
      status = next;
      error = message;
      emit();
    }

    function disposeMediaElement() {
      if (audio) {
        try {
          audio.pause();
          audio.remove();
        } catch {
          // Best effort.
        }
      }
      try {
        source?.disconnect();
        gain?.disconnect();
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
      audio = null;
      source = null;
      gain = null;
      objectUrl = null;
    }

    function createMediaElement(blob, url) {
      if (disposed || typeof document === 'undefined' || !document.createElement) {
        return false;
      }
      let nextAudio = null;
      let nextSource = null;
      let nextGain = null;
      let nextObjectUrl = null;
      try {
        nextObjectUrl = URL.createObjectURL(blob);
        nextAudio = document.createElement('audio');
        nextAudio.loop = loop;
        nextAudio.preload = 'auto';
        nextAudio.src = nextObjectUrl;
        nextAudio.volume = 1;
        nextAudio.hidden = true;
        nextAudio.setAttribute('aria-hidden', 'true');
        nextAudio.setAttribute('playsinline', '');
        nextAudio.dataset.aqsTrack = url;
        (document.body || document.documentElement).append(nextAudio);
        nextSource = context.createMediaElementSource(nextAudio);
        nextGain = context.createGain();
        nextGain.gain.value = 1;
        nextSource.connect(nextGain);
        nextGain.connect(destination);
        nextAudio.load();
        audio = nextAudio;
        source = nextSource;
        gain = nextGain;
        objectUrl = nextObjectUrl;
        trackUrl = url;
        return true;
      } catch {
        try {
          nextGain?.disconnect();
          nextSource?.disconnect();
          nextAudio?.remove();
        } catch {
          // Best effort.
        }
        if (nextObjectUrl) {
          try {
            URL.revokeObjectURL(nextObjectUrl);
          } catch {
            // Ignore.
          }
        }
        return false;
      }
    }

    async function fetchTrackBlob() {
      let blob = null;
      let sourceUrl = null;

      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(cacheName);
          for (const url of candidates) {
            const response = await cache.match(url);
            if (response) {
              blob = await response.blob();
              sourceUrl = url;
              break;
            }
          }
        } catch {
          // Cache API is optional; continue with the network.
        }
      }

      if (!blob) {
        for (const url of candidates) {
          try {
            const response = await fetch(url, { credentials: 'same-origin' });
            if (!response.ok) continue;
            const copy = response.clone();
            blob = await response.blob();
            sourceUrl = url;
            try {
              if (typeof caches !== 'undefined') {
                const cache = await caches.open(cacheName);
                await cache.put(url, copy);
              }
            } catch {
              // Private mode or quota: the blob still plays this session.
            }
            break;
          } catch {
            // Offline, blocked or missing: try the next candidate.
          }
        }
      }

      return blob ? { blob, sourceUrl } : null;
    }

    async function load() {
      if (disposed) return null;
      if (!hasTrack) {
        setStatus('unavailable', 'Ana is not configured');
        return new Promise(() => {});
      }
      emit();
      const result = await fetchTrackBlob();
      if (disposed) return null;
      if (!result) {
        setStatus('unavailable', 'Ana is not available');
        // Keep the loader pending: Quiet Grid's timeout is the canonical
        // `loading -> unavailable` transition, and there is no source to play.
        return new Promise(() => {});
      }
      if (!createMediaElement(result.blob, result.sourceUrl)) {
        setStatus('unavailable', 'MediaElementSource is unavailable');
        return new Promise(() => {});
      }
      setStatus('ready');
      return {
        start() {
          if (disposed || !audio) return false;
          if (playing) return true;
          try {
            const promise = audio.play();
            playing = true;
            if (promise && typeof promise.catch === 'function') {
              promise.catch((cause) => {
                if (disposed) return;
                playing = false;
                setStatus('error', cause instanceof Error ? cause.message : String(cause));
                try {
                  audio.pause();
                } catch {
                  // Best effort.
                }
              });
            }
            emit();
            return promise || true;
          } catch (cause) {
            playing = false;
            setStatus('error', cause instanceof Error ? cause.message : String(cause));
            return false;
          }
        },
        stop() {
          if (!audio) return;
          playing = false;
          try {
            audio.pause();
          } catch {
            // Best effort.
          }
          if (status !== 'error') status = 'ready';
          emit();
        },
        clearCache: async () => {
          if (typeof caches === 'undefined') return false;
          try {
            return await caches.delete(cacheName);
          } catch {
            return false;
          }
        },
        destroy() {
          if (disposed) return;
          disposed = true;
          playing = false;
          disposeMediaElement();
          status = 'unavailable';
          error = 'Ana track destroyed';
          emit();
        },
        getStatus: snapshot,
      };
    }

    const promise = load();
    return promise;
  };
}
