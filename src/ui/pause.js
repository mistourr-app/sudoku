/** Opaque pause takeover. The board is hidden, not blurred. */

import { formatDuration, t } from '../i18n/index.js';
import { createElement } from './icons.js';

const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

/**
 * Pure view model for the Director pause screen: title, difficulty · time meta
 * and the sr-only reason that describes the dialog. Tests use it without a DOM.
 */
export function pauseModel(state, view = {}) {
  const game = state?.game;
  const rotating = view.rotate === true;
  const difficulty =
    [game?.puzzle?.difficulty, state?.settings?.lastDifficulty].find((value) =>
      DIFFICULTIES.includes(value),
    ) || 'easy';
  const timerOff = state?.settings?.timer === false;
  const elapsed = Number(view.elapsedMs) || Number(game?.timer?.elapsedMs) || 0;
  const reason = view.reason || 'manual';
  const time = timerOff ? t('game.timerOff') : formatDuration(elapsed);

  let description = t('pause.manual');
  if (rotating) description = t('pause.rotate');
  else if (reason === 'auto') description = t('pause.auto');
  else if (reason === 'restored') description = t('pause.restored');

  return {
    rotating,
    title: rotating ? t('pause.rotateTitle') : t('pause.title'),
    meta: t('pause.meta', { difficulty: t(`difficulties.${difficulty}`), time }),
    description,
    resumeDisabled: rotating,
  };
}

export function createPauseView({
  dialog,
  onResume,
  onRestart,
  onHome,
  onSettings,
  onStats,
  onHowToPlay,
}) {
  const meta = createElement('p', { class: 'ds-pause__meta' });
  const title = createElement('h2', { class: 'ds-pause__title', id: 'pause-title' });
  const body = createElement('p', { class: 'sr-only', id: 'pause-body' });
  const resume = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--primary ds-button--block ds-pause__resume',
    text: t('pause.resume'),
  });
  const restart = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--secondary',
    text: t('pause.restart'),
    'aria-haspopup': 'dialog',
  });
  const home = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--secondary',
    text: t('pause.home'),
  });
  const stats = createElement('button', {
    type: 'button',
    class: 'ds-pause__link',
    text: t('pause.statistics'),
    'aria-haspopup': 'dialog',
  });
  const settings = createElement('button', {
    type: 'button',
    class: 'ds-pause__link',
    text: t('pause.settings'),
    'aria-haspopup': 'dialog',
  });
  const howToPlay = createElement('button', {
    type: 'button',
    class: 'ds-pause__link',
    text: t('pause.howToPlay'),
    'aria-haspopup': 'dialog',
  });

  resume.addEventListener('click', () => onResume?.());
  restart.addEventListener('click', () => onRestart?.());
  home.addEventListener('click', () => onHome?.());
  settings.addEventListener('click', () => onSettings?.());
  stats.addEventListener('click', () => onStats?.());
  howToPlay.addEventListener('click', () => onHowToPlay?.());

  const separator = () =>
    createElement('span', { class: 'ds-pause__dot', text: '·', 'aria-hidden': 'true' });

  const actions = createElement('div', { class: 'ds-pause__actions' }, [
    resume,
    createElement('div', { class: 'ds-pause__grid' }, [home, restart]),
  ]);
  const links = createElement('footer', { class: 'ds-pause__links' }, [
    stats,
    separator(),
    settings,
    separator(),
    howToPlay,
  ]);

  dialog.replaceChildren(
    createElement('div', { class: 'ds-pause ds-pause--top' }, [
      createElement('div', { class: 'ds-pause__art', 'aria-hidden': 'true' }, [
        createElement('div', { class: 'ds-pause__art-image' }),
      ]),
      createElement('div', { class: 'ds-pause__inner' }, [title, meta, body, actions, links]),
    ]),
  );
  dialog.setAttribute('aria-labelledby', 'pause-title');
  dialog.setAttribute('aria-describedby', 'pause-body');

  let opener = null;
  let lastState = null;
  let lastView = {};

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (resume.disabled) return;
    onResume?.();
  });

  function update(state, view = {}) {
    lastState = state;
    lastView = view;
    const model = pauseModel(state, view);
    title.textContent = model.title;
    meta.textContent = model.meta;
    body.textContent = model.description;
    resume.disabled = model.resumeDisabled;
    dialog.dataset.reason = view.reason || 'manual';
    dialog.dataset.rotate = model.rotating ? 'true' : 'false';
  }

  function open() {
    if (!dialog.open) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    }
    requestAnimationFrame(() => {
      if (!resume.disabled) resume.focus({ preventScroll: true });
      else restart.focus({ preventScroll: true });
    });
  }

  function close() {
    if (!dialog.open) return;
    dialog.close();
    const target = opener;
    opener = null;
    if (target && target.isConnected && !target.closest('[hidden]')) {
      requestAnimationFrame(() => target.focus({ preventScroll: true }));
    }
  }

  /** Re-read every static label from the active dictionary, then re-apply. */
  function refresh() {
    resume.textContent = t('pause.resume');
    restart.textContent = t('pause.restart');
    home.textContent = t('pause.home');
    stats.textContent = t('pause.statistics');
    settings.textContent = t('pause.settings');
    howToPlay.textContent = t('pause.howToPlay');
    if (lastState) update(lastState, lastView);
  }

  return {
    update,
    refresh,
    open,
    close,
    isOpen: () => dialog.open,
    dialog,
  };
}
