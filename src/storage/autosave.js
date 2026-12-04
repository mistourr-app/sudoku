/**
 * Debounced autosave with a synchronous flush for pagehide / visibilitychange.
 * The autosave does not know what it saves; callers pass a snapshot getter.
 */

export function createAutosave({ save, delayMs = 250, now = Date.now } = {}) {
  if (typeof save !== 'function') throw new TypeError('createAutosave requires a save function.');

  let timer = null;
  let pending = null;
  let lastSavedAt = 0;

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function run(getSnapshot) {
    const getter = getSnapshot || pending;
    pending = null;
    if (typeof getter !== 'function') return false;
    let snapshot;
    try {
      snapshot = getter();
    } catch (error) {
      console.warn('Autosave snapshot failed.', error);
      return false;
    }
    if (snapshot === undefined) return false;
    try {
      const result = save(snapshot);
      lastSavedAt = now();
      return result !== false;
    } catch (error) {
      console.warn('Autosave failed.', error);
      return false;
    }
  }

  function schedule(getSnapshot) {
    pending = getSnapshot;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      run(pending);
    }, Math.max(0, delayMs));
  }

  function flush(getSnapshot) {
    clearTimer();
    return run(getSnapshot);
  }

  function cancel() {
    clearTimer();
    pending = null;
  }

  return {
    schedule,
    flush,
    cancel,
    get pending() {
      return pending !== null;
    },
    get lastSavedAt() {
      return lastSavedAt;
    },
  };
}
