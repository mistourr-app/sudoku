/**
 * localStorage adapter with an in-memory fallback.
 *
 * The rest of the app never touches localStorage directly. If storage is
 * unavailable (private mode, disabled cookies, quota), the game continues in
 * memory for this session and `available` becomes false.
 */

export function createStorage(backend) {
  let store = backend;
  if (store === undefined) {
    try {
      store = globalThis.localStorage;
    } catch {
      store = null;
    }
  }

  let available = false;
  const memory = new Map();
  const blocked = new Set();

  try {
    if (store && typeof store.getItem === 'function') {
      const probe = 'aqs.probe';
      store.setItem(probe, '1');
      store.removeItem(probe);
      available = true;
    }
  } catch {
    available = false;
  }

  function read(key) {
    if (blocked.has(key)) return null;
    if (!available) return memory.has(key) ? memory.get(key) : null;
    try {
      return store.getItem(key);
    } catch {
      available = false;
      return memory.has(key) ? memory.get(key) : null;
    }
  }

  function write(key, value) {
    if (blocked.has(key)) return false;
    memory.set(key, value);
    if (!available) return false;
    try {
      store.setItem(key, value);
      return true;
    } catch (error) {
      // Quota or a browser policy change. Keep the value in memory and let the
      // interface tell the player that saving is unavailable.
      console.warn('Storage write failed; switching to memory for this session.', error);
      available = false;
      return false;
    }
  }

  function remove(key) {
    memory.delete(key);
    if (!available) return;
    try {
      store.removeItem(key);
    } catch {
      available = false;
    }
  }

  return {
    get available() {
      return available;
    },
    read,
    write,
    remove,
    block(key) {
      blocked.add(key);
    },
    isBlocked(key) {
      return blocked.has(key);
    },
  };
}
