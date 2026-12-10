/** Six tools above the digit pad, 44 px minimum targets. */

import { createElement, createIcon } from './icons.js';

const TOOLS = [
  { key: 'notes', icon: 'notes', label: 'tools.notes' },
  { key: 'undo', icon: 'undo', label: 'tools.undo' },
  { key: 'redo', icon: 'redo', label: 'tools.redo' },
  { key: 'hint', icon: 'hint', label: 'tools.hint' },
  { key: 'erase', icon: 'erase', label: 'tools.erase' },
  { key: 'pause', icon: 'pause', label: 'tools.pause' },
];

export function createToolbarView({ mount, t, onToggleNotes, onUndo, onRedo, onHint, onErase, onPause }) {
  const buttons = new Map();
  const labels = new Map();
  const root = createElement('div', {
    class: 'toolbar',
    role: 'group',
    'aria-label': t('tools.group'),
  });

  const handlers = {
    notes: onToggleNotes,
    undo: onUndo,
    redo: onRedo,
    hint: onHint,
    erase: onErase,
    pause: onPause,
  };

  for (const tool of TOOLS) {
    const label = createElement('span', { class: 'tool__label', text: t(tool.label) });
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'tool',
        'data-tool': tool.key,
        'aria-label': t(tool.label),
      },
      [createIcon(tool.icon, { size: 18, className: 'icon tool__icon' }), label],
    );
    button.addEventListener('click', () => handlers[tool.key]?.());
    root.append(button);
    buttons.set(tool.key, button);
    labels.set(tool.key, label);
  }

  mount.replaceChildren(root);

  /** Re-read every static label from the active dictionary. */
  function refresh() {
    root.setAttribute('aria-label', t('tools.group'));
    for (const tool of TOOLS) {
      const label = labels.get(tool.key);
      const button = buttons.get(tool.key);
      if (label) label.textContent = t(tool.label);
      if (button) button.setAttribute('aria-label', t(tool.label));
    }
  }

  function update(state, view = {}) {
    const game = state?.game;
    const playable = game?.phase === 'playing' && !view.pending;
    const selected = Number.isInteger(game?.selection) ? game.selection : null;
    const selectedGiven = Boolean(selected !== null && game?.board?.givens?.[selected]);
    const notesMode = Boolean(game?.notesMode);
    const canUndo = Boolean(view.canUndo);
    const canRedo = Boolean(view.canRedo);
    const canHint = Boolean(view.canHint);
    const hintsLeft = Number.isFinite(view.hintsLeft) ? Math.max(0, view.hintsLeft) : 3;

    const notes = buttons.get('notes');
    notes.disabled = !playable || selectedGiven;
    notes.setAttribute('aria-pressed', notesMode ? 'true' : 'false');
    notes.classList.toggle('is-active', notesMode);

    const undo = buttons.get('undo');
    undo.disabled = !playable || !canUndo;
    undo.setAttribute('aria-label', t('tools.undoAria'));

    const redo = buttons.get('redo');
    redo.disabled = !playable || !canRedo;
    redo.setAttribute('aria-label', t('tools.redoAria'));

    const hint = buttons.get('hint');
    hint.disabled = !playable || !canHint;
    hint.setAttribute(
      'aria-label',
      hintsLeft > 0 ? t('tools.hintAria', { count: hintsLeft }) : t('tools.hintAriaNone'),
    );

    const erase = buttons.get('erase');
    erase.disabled = !playable || selected === null || selectedGiven;
    erase.setAttribute('aria-label', t('tools.eraseAria'));

    const pause = buttons.get('pause');
    pause.disabled = !playable;
    pause.setAttribute('aria-label', t('tools.pauseAria'));
  }

  function destroy() {
    mount.replaceChildren();
    buttons.clear();
    labels.clear();
  }

  return { update, refresh, destroy, root };
}
