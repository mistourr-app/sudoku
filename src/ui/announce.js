/** Two polite/assertive live regions. Repeated identical messages are re-announced. */

export function createAnnouncer({ polite, assertive } = {}) {
  let politeTimer = null;
  let assertiveTimer = null;

  function set(el, text, timerName) {
    if (!el) return;
    // Clearing first makes identical consecutive announcements audible.
    el.textContent = '';
    const timer = setTimeout(() => {
      el.textContent = text;
    }, 30);
    if (timerName === 'polite') {
      if (politeTimer) clearTimeout(politeTimer);
      politeTimer = timer;
    } else {
      if (assertiveTimer) clearTimeout(assertiveTimer);
      assertiveTimer = timer;
    }
  }

  return {
    polite(message) {
      if (!message) return;
      set(polite, String(message), 'polite');
    },
    assertive(message) {
      if (!message) return;
      set(assertive, String(message), 'assertive');
    },
    clear() {
      if (polite) polite.textContent = '';
      if (assertive) assertive.textContent = '';
    },
    destroy() {
      if (politeTimer) clearTimeout(politeTimer);
      if (assertiveTimer) clearTimeout(assertiveTimer);
    },
  };
}
