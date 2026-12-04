/**
 * Small compatibility shim for iOS/Android dynamic browser chrome. CSS owns the
 * layout; this only supplies --app-height when dvh is missing or visibly wrong.
 */

export function createViewport({ root = document.documentElement } = {}) {
  const supportsDvh =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? CSS.supports('height', '100dvh')
      : false;
  const ios =
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    Boolean(navigator.standalone) ||
    (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);

  let frame = 0;
  let state = {
    height: window.innerHeight,
    offsetTop: 0,
    standalone,
    ios,
  };

  root.dataset.platform = ios ? 'ios' : 'other';
  root.dataset.standalone = standalone ? 'true' : 'false';

  function sync() {
    frame = 0;
    const height = window.visualViewport?.height || window.innerHeight;
    state = {
      height,
      offsetTop: window.visualViewport?.offsetTop || 0,
      standalone,
      ios,
    };
    if (!supportsDvh) root.style.setProperty('--app-height', `${Math.round(height)}px`);
    else root.style.removeProperty('--app-height');
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(sync);
  }

  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', schedule, { passive: true });
  }
  sync();

  return {
    sync,
    get state() {
      return { ...state };
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
    },
  };
}
