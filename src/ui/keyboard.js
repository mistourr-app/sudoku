/**
 * Global keyboard layer. Digits, undo/redo, notes, hint and pause work from
 * anywhere except dialogs/form controls; arrows only when the board or body owns
 * focus so they do not break button navigation.
 */

export function installKeyboard({
  root = document,
  getState,
  isActive,
  boardView,
  onSelect,
  onMove,
  onDigit,
  onErase,
  onToggleNotes,
  onUndo,
  onRedo,
  onHint,
  onPause,
  onNeedSelection,
  onGiven,
} = {}) {
  function dialogOpen() {
    return Boolean(document.querySelector('dialog[open]'));
  }

  function editable(target) {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(
        'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"]',
      ),
    );
  }

  function boardOwnsFocus() {
    const active = document.activeElement;
    if (!(active instanceof Element)) return true;
    return Boolean(active.closest('.ds-board')) || active === document.body || active === document.documentElement;
  }

  function firstEmpty(state) {
    const game = state?.game;
    if (!game?.board) return 40;
    if (Number.isInteger(game.selection)) return game.selection;
    const { givens, values } = game.board;
    for (let i = 0; i < 81; i += 1) {
      if (!givens?.[i] && !values?.[i]) return i;
    }
    return 40;
  }

  function move(dr, dc) {
    const state = getState();
    if (!Number.isInteger(state?.game?.selection)) {
      onSelect?.(firstEmpty(state));
      return;
    }
    onMove?.(dr, dc);
  }

  function handle(event) {
    if (event.defaultPrevented || event.isComposing) return;
    if (!isActive?.()) return;
    if (dialogOpen() || editable(event.target)) return;

    const state = getState();
    const game = state?.game;
    if (!game || game.phase === 'completed') return;

    const key = event.key;
    const lower = key.toLowerCase();
    const repeat = event.repeat;
    const modifier = event.ctrlKey || event.metaKey;
    const boardContext = boardOwnsFocus();

    if (modifier) {
      if (lower === 'z') {
        event.preventDefault();
        if (repeat) return;
        if (event.shiftKey) onRedo?.();
        else onUndo?.();
        return;
      }
      if (lower === 'y') {
        event.preventDefault();
        if (!repeat) onRedo?.();
      }
      return;
    }
    if (event.altKey) return;

    if (/^[1-9]$/.test(key)) {
      event.preventDefault();
      if (repeat) return;
      if (!Number.isInteger(game.selection)) {
        onNeedSelection?.();
        return;
      }
      if (game.board?.givens?.[game.selection]) {
        onGiven?.();
        return;
      }
      onDigit?.(Number(key));
      return;
    }

    if (key === 'Backspace' || key === 'Delete') {
      event.preventDefault();
      if (!repeat) onErase?.();
      return;
    }

    if (boardContext) {
      let dr = 0;
      let dc = 0;
      if (key === 'ArrowUp' || lower === 'w') dr = -1;
      else if (key === 'ArrowDown' || lower === 's') dr = 1;
      else if (key === 'ArrowLeft' || lower === 'a') dc = -1;
      else if (key === 'ArrowRight' || lower === 'd') dc = 1;
      else if (key === 'Home') {
        event.preventDefault();
        const index = Number.isInteger(game.selection) ? game.selection : firstEmpty(state);
        const target = event.ctrlKey ? 0 : Math.floor(index / 9) * 9;
        onSelect?.(target);
        boardView?.focusCell(target);
        return;
      } else if (key === 'End') {
        event.preventDefault();
        const index = Number.isInteger(game.selection) ? game.selection : firstEmpty(state);
        const target = event.ctrlKey ? 80 : Math.floor(index / 9) * 9 + 8;
        onSelect?.(target);
        boardView?.focusCell(target);
        return;
      }
      if (dr || dc) {
        event.preventDefault();
        move(dr, dc);
        return;
      }
    }

    if (repeat) return;

    if (lower === 'n') {
      event.preventDefault();
      onToggleNotes?.();
      return;
    }
    if (lower === 'u') {
      event.preventDefault();
      onUndo?.();
      return;
    }
    if (lower === 'r') {
      event.preventDefault();
      onRedo?.();
      return;
    }
    if (lower === 'h') {
      event.preventDefault();
      onHint?.();
      return;
    }
    if (lower === 'p') {
      event.preventDefault();
      onPause?.();
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      onPause?.();
    }
  }

  root.addEventListener('keydown', handle);

  return {
    destroy() {
      root.removeEventListener('keydown', handle);
    },
  };
}
