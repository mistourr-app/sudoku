/**
 * Minimal synchronous observable store.
 *
 * The reducer is pure. Listeners receive (state, previousState) in registration
 * order. A throwing listener never prevents the remaining listeners from seeing
 * the update; errors are re-thrown asynchronously so the UI can surface them.
 *
 * @param {(state: any, action: any) => any} reducer
 * @param {any} initialState
 */
export function createStore(reducer, initialState) {
  let state = initialState;
  let dispatching = false;
  const listeners = new Set();

  function getState() {
    return state;
  }

  function dispatch(action) {
    if (!action || typeof action.type !== 'string') {
      throw new TypeError('An action must be an object with a string type.');
    }
    if (dispatching) {
      // Reducers must stay pure. Rather than silently corrupting a render, the
      // second dispatch is processed immediately after the first one settles.
      queueMicrotask(() => dispatch(action));
      return state;
    }

    dispatching = true;
    const previous = state;
    try {
      state = reducer(state, action);
      if (state === undefined) {
        throw new Error('The reducer returned undefined.');
      }
    } finally {
      dispatching = false;
    }

    if (state !== previous) {
      for (const listener of listeners) {
        try {
          listener(state, previous, action);
        } catch (error) {
          console.error('Store listener failed:', error);
          queueMicrotask(() => {
            throw error;
          });
        }
      }
    }
    return state;
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { getState, dispatch, subscribe };
}
