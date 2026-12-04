/**
 * Generator RPC client.
 *
 * Cancellation is implemented by terminating the worker: a synchronous worker
 * cannot read a `cancel` message while it is generating. The protocol message is
 * still sent for completeness and for requests that have not started yet.
 */

export const PROTOCOL = 1;

export class CancelledError extends Error {
  constructor(message = 'Generation cancelled.') {
    super(message);
    this.name = 'CancelledError';
  }
}

export class GenerationError extends Error {
  constructor(message, code = 'generation-failed') {
    super(message);
    this.name = 'GenerationError';
    this.code = code;
  }
}

function toGrid(value) {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value, (n) => Number(n) || 0);
  if (typeof value === 'string') {
    const text = value.replace(/[^0-9]/g, '');
    if (text.length !== 81) throw new Error('Invalid grid payload.');
    const grid = new Uint8Array(81);
    for (let i = 0; i < 81; i += 1) grid[i] = text.charCodeAt(i) - 48;
    return grid;
  }
  throw new Error('Invalid grid payload.');
}

function normalisePuzzle(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Empty generation result.');
  const puzzle = {
    ...payload,
    givens: toGrid(payload.givens),
    solution: toGrid(payload.solution),
  };
  if (puzzle.givens.length !== 81 || puzzle.solution.length !== 81) {
    throw new Error('Invalid generated puzzle length.');
  }
  return puzzle;
}

function nextFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

export function createGeneratorClient({
  workerFactory,
  fallbackGenerate,
  readyTimeoutMs = 1500,
  resultTimeoutMs = 3000,
  protocol = PROTOCOL,
} = {}) {
  const canUseWorker = typeof Worker === 'function' || typeof workerFactory === 'function';

  let mode = canUseWorker ? 'worker' : 'main';
  let worker = null;
  let readyPromise = null;
  let resolveReady = null;
  let rejectReady = null;
  let readyTimer = null;
  let nextId = 1;
  let active = null;
  let destroyed = false;

  const makeWorker =
    workerFactory ||
    (() => new Worker(new URL('./generator.worker.js', import.meta.url), { type: 'module' }));

  function clearReadyTimer() {
    if (readyTimer !== null) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
  }

  function settleReady(value, error) {
    clearReadyTimer();
    if (error) {
      if (rejectReady) rejectReady(error);
    } else if (resolveReady) {
      resolveReady(value);
    }
    resolveReady = null;
    rejectReady = null;
  }

  function degradeToMain(reason) {
    if (mode === 'main') return;
    mode = 'main';
    if (reason) console.warn('Generator worker unavailable; using the main thread.', reason);
    if (active) {
      const request = active;
      active = null;
      request.reject(new GenerationError('The generator worker stopped.', 'worker-failed'));
    }
    terminateWorker();
    settleReady(false);
  }

  function terminateWorker() {
    clearReadyTimer();
    settleReady(false);
    if (!worker) return;
    try {
      worker.terminate();
    } catch {
      // already dead
    }
    worker = null;
    readyPromise = null;
  }

  function onMessage(event) {
    const message = event.data;
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'ready') {
      settleReady(true);
      return;
    }

    const request = active && active.id === message.id ? active : null;

    switch (message.type) {
      case 'progress':
        if (request?.onProgress) {
          request.onProgress({
            phase: message.phase,
            attempt: message.attempt,
            elapsedMs: message.elapsedMs,
          });
        }
        break;
      case 'result':
        if (!request) return;
        active = null;
        clearTimeout(request.timer);
        try {
          request.resolve(normalisePuzzle(message.payload));
        } catch (error) {
          request.reject(error);
        }
        break;
      case 'validated':
        if (!request) return;
        active = null;
        clearTimeout(request.timer);
        request.resolve({
          unique: Boolean(message.unique),
          solutions: Number(message.solutions) || 0,
          rating: message.rating || null,
        });
        break;
      case 'cancelled':
        if (!request) return;
        active = null;
        clearTimeout(request.timer);
        request.reject(new CancelledError());
        break;
      case 'error':
        if (!request) return;
        active = null;
        clearTimeout(request.timer);
        request.reject(
          new GenerationError(message.message || 'Puzzle generation failed.', message.code),
        );
        break;
      default:
        break;
    }
  }

  function onWorkerError(event) {
    console.error('Generator worker error.', event?.message || event);
    degradeToMain(event?.message || 'worker error');
  }

  function spawnWorker() {
    if (destroyed || mode === 'main') return;
    terminateWorker();
    try {
      worker = makeWorker();
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onWorkerError);
      worker.addEventListener('messageerror', onWorkerError);
    } catch (error) {
      degradeToMain(error);
      return;
    }

    readyPromise = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    // A rejected ready promise is consumed by ensureReady(); this extra handler
    // prevents an unhandled rejection if the worker dies while idle.
    readyPromise.catch(() => {});

    readyTimer = setTimeout(() => {
      degradeToMain('ready timeout');
    }, readyTimeoutMs);
  }

  async function ensureReady() {
    if (mode === 'main') return false;
    if (!worker) spawnWorker();
    if (!worker) return false;
    if (!readyPromise) return false;
    try {
      return await readyPromise;
    } catch {
      return false;
    }
  }

  async function fallback(options) {
    if (typeof fallbackGenerate !== 'function') {
      throw new GenerationError('No generator is available.', 'no-fallback');
    }
    await nextFrame();
    const result = await fallbackGenerate(options);
    return normalisePuzzle(result);
  }

  async function generate({ difficulty, seed, budgetMs = 2500, onProgress } = {}) {
    if (destroyed) throw new GenerationError('The generator client was destroyed.', 'destroyed');
    if (!difficulty) throw new GenerationError('A difficulty is required.', 'bad-request');

    if (active) cancel();

    if (mode === 'main') {
      return fallback({ difficulty, seed, budgetMs, onProgress });
    }

    const ready = await ensureReady();
    if (!ready) {
      return fallback({ difficulty, seed, budgetMs, onProgress });
    }

    if (!worker) return fallback({ difficulty, seed, budgetMs, onProgress });

    return new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        if (active?.id === id) {
          active = null;
          terminateWorker();
          reject(new GenerationError('Puzzle generation timed out.', 'timeout'));
        }
      }, Math.max(resultTimeoutMs, budgetMs + 1200));

      active = {
        id,
        resolve,
        reject,
        onProgress,
        timer,
        kind: 'generate',
      };

      try {
        worker.postMessage({ type: 'generate', id, difficulty, seed, budgetMs });
      } catch (error) {
        clearTimeout(timer);
        active = null;
        reject(new GenerationError(error.message, 'post-failed'));
      }
    });
  }

  async function validate(givens) {
    if (mode === 'main') {
      throw new GenerationError('Validation requires the worker.', 'no-worker');
    }
    const ready = await ensureReady();
    if (!ready || !worker) throw new GenerationError('Validation requires the worker.', 'no-worker');
    if (active) cancel();

    return new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      const timer = setTimeout(() => {
        if (active?.id === id) {
          active = null;
          terminateWorker();
          reject(new GenerationError('Validation timed out.', 'timeout'));
        }
      }, 4000);
      active = { id, resolve, reject, onProgress: null, timer, kind: 'validate' };
      try {
        worker.postMessage({ type: 'validate', id, givens });
      } catch (error) {
        clearTimeout(timer);
        active = null;
        reject(new GenerationError(error.message, 'post-failed'));
      }
    });
  }

  function cancel() {
    const request = active;
    active = null;
    if (request) {
      clearTimeout(request.timer);
      try {
        worker?.postMessage({ type: 'cancel', id: request.id });
      } catch {
        // worker may already be gone
      }
      request.reject(new CancelledError());
    }
    if (mode === 'worker') {
      terminateWorker();
    }
  }

  function destroy() {
    destroyed = true;
    cancel();
    mode = 'main';
  }

  // Start the worker eagerly so the ready handshake is usually complete before
  // the first difficulty tap. Failure simply degrades to the main thread.
  if (mode === 'worker') spawnWorker();

  return {
    generate,
    validate,
    cancel,
    destroy,
    get mode() {
      return mode;
    },
    get busy() {
      return active !== null;
    },
    protocol,
  };
}
