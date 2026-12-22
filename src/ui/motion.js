/**
 * Shared motion helpers: micro 100–140 ms; structural 240–360 ms.
 *
 * CSS owns the board, dialog and press feedback. JavaScript is only used where
 * a state swap has to be coordinated across elements: screen crossfades,
 * panel entry and restartable one-shot accents. Every helper becomes a no-op
 * under reduced motion so state changes stay immediate.
 */

const classTimers = new WeakMap();
let screenState = null;

/** True when the system or the in-app setting asks for reduced motion. */
export function isReducedMotion() {
  const root = document.documentElement;
  if (root.dataset.motion === 'reduced') return true;
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Restart a one-shot CSS animation class on a single element.
 * The forced reflow is intentional and never touches the 81-cell board loop.
 */
export function restartClass(element, className, duration = 140) {
  if (!element || !className) return;
  const previous = classTimers.get(element);
  if (previous) {
    clearTimeout(previous);
    classTimers.delete(element);
  }
  element.classList.remove(className);
  if (isReducedMotion() || duration <= 0) return;
  void element.offsetWidth;
  element.classList.add(className);
  const timer = setTimeout(() => {
    element.classList.remove(className);
    classTimers.delete(element);
  }, duration + 40);
  classTimers.set(element, timer);
}

/** Fade/slide a panel in only when it just became visible. */
export function enterPanel(element, duration = 280, className = 'is-entering') {
  if (!element || element.hidden) return;
  restartClass(element, className, duration);
}

const shiftStates = new WeakMap();

/**
 * FLIP shift for an element whose position changes because a sibling in the
 * same flex column grew or shrank (the board when the dock swaps keypad and
 * hint). `mutate` applies the DOM change; if that moved `element`, it is
 * translated back to its previous visual position and eased to the new one
 * with a transform-only transition driven by `className` in motion.css.
 * A new call during an unfinished shift resumes from the in-flight position,
 * so rapid open/close never snaps or leaves a stale transform behind.
 */
export function shiftOnLayoutChange(
  element,
  mutate,
  { duration = 280, className = 'is-shifting', beforeTop } = {},
) {
  if (!element) {
    if (mutate) mutate();
    return false;
  }
  // Callers that update the DOM inside `mutate`'s subtree before calling in
  // pass the pre-update visual top as `beforeTop`; otherwise measure here.
  const before = Number.isFinite(beforeTop) ? beforeTop : element.getBoundingClientRect().top;
  const pending = shiftStates.get(element);
  if (pending) pending.cancel();
  element.classList.remove(className);
  if (element.style.transform) element.style.transform = '';
  if (mutate) mutate();
  const after = element.getBoundingClientRect().top;
  const delta = before - after;
  if (isReducedMotion() || duration <= 0 || Math.abs(delta) < 0.5) return false;

  element.style.transform = `translateY(${delta}px)`;
  void element.offsetWidth;
  element.classList.add(className);
  element.style.transform = '';

  let timer = 0;
  const finish = () => {
    const state = shiftStates.get(element);
    if (!state || state.finish !== finish) return;
    shiftStates.delete(element);
    clearTimeout(timer);
    element.removeEventListener('transitionend', onEnd);
    element.classList.remove(className);
    element.style.transform = '';
  };
  const onEnd = (event) => {
    if (event.target !== element || event.propertyName !== 'transform') return;
    finish();
  };
  element.addEventListener('transitionend', onEnd);
  timer = setTimeout(finish, duration + 80);
  shiftStates.set(element, { finish, cancel: finish });
  return true;
}

/** Remove a pending screen crossfade without leaving either screen hidden. */
export function finishScreenSwap() {
  if (!screenState) return;
  const state = screenState;
  screenState = null;
  clearTimeout(state.timer);
  state.from.classList.remove('is-leaving');
  state.to.classList.remove('is-entering');
  state.from.inert = false;
  state.from.removeAttribute('aria-hidden');
  state.to.inert = false;
  state.to.removeAttribute('aria-hidden');
  state.from.hidden = true;
}

export function isScreenSwapping() {
  return Boolean(screenState);
}

/**
 * Crossfade two full-height screens. Both stay in the flow for the duration
 * (they share one grid cell), so the page does not jump. The outgoing screen is
 * made inert immediately; callers move focus to the incoming screen.
 */
export function swapScreens(from, to, { duration = 360 } = {}) {
  finishScreenSwap();
  if (!from || !to || from === to) {
    if (to) {
      to.hidden = false;
      to.inert = false;
      to.removeAttribute('aria-hidden');
    }
    return;
  }

  if (isReducedMotion() || from.hidden) {
    from.hidden = true;
    to.hidden = false;
    to.inert = false;
    to.removeAttribute('aria-hidden');
    return;
  }

  from.hidden = false;
  to.hidden = false;
  from.classList.add('is-leaving');
  to.classList.add('is-entering');
  from.inert = true;
  from.setAttribute('aria-hidden', 'true');
  to.inert = false;
  to.removeAttribute('aria-hidden');

  const finish = () => {
    if (!screenState) return;
    const state = screenState;
    if (state.finish !== finish) return;
    screenState = null;
    clearTimeout(state.timer);
    state.from.classList.remove('is-leaving');
    state.to.classList.remove('is-entering');
    state.from.inert = false;
    state.from.removeAttribute('aria-hidden');
    state.to.inert = false;
    state.to.removeAttribute('aria-hidden');
    state.from.hidden = true;
  };

  const timer = setTimeout(finish, duration + 80);
  screenState = { from, to, timer, finish };
}
