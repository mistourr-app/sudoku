/** Opaque pause overlay. The board is hidden, not blurred. */

import { BRAND, formatDuration, t } from '../i18n/index.js';
import { createElement } from './icons.js';

export function createPauseView({
  dialog,
  onResume,
  onRestart,
  onNewGame,
  onHome,
  onSettings,
}) {
  const kicker = createElement('p', { class: 'pause__kicker', text: t('pause.kicker') });
  const title = createElement('h2', { class: 'pause__title', id: 'pause-title' });
  const body = createElement('p', { class: 'pause__body', id: 'pause-body' });
  const timer = createElement('div', { class: 'pause__time' });
  const brand = createElement('p', { class: 'pause__brand', text: BRAND.wordmark });
  const resume = createElement('button', {
    type: 'button',
    class: 'btn btn--primary pause__resume',
    text: t('pause.resume'),
  });
  const restart = createElement('button', {
    type: 'button',
    class: 'btn btn--secondary',
    text: t('pause.restart'),
  });
  const newGame = createElement('button', {
    type: 'button',
    class: 'btn btn--secondary',
    text: t('pause.newGame'),
  });
  const home = createElement('button', {
    type: 'button',
    class: 'btn btn--ghost',
    text: t('pause.home'),
  });
  const settings = createElement('button', {
    type: 'button',
    class: 'btn btn--ghost',
    text: t('pause.settings'),
  });

  resume.addEventListener('click', () => onResume?.());
  restart.addEventListener('click', () => onRestart?.());
  newGame.addEventListener('click', () => onNewGame?.());
  home.addEventListener('click', () => onHome?.());
  settings.addEventListener('click', () => onSettings?.());

  const actions = createElement('div', { class: 'pause__actions' }, [
    resume,
    createElement('div', { class: 'pause__grid' }, [restart, newGame, home, settings]),
  ]);

  dialog.replaceChildren(
    createElement('div', { class: 'pause' }, [
      createElement('div', { class: 'pause__head' }, [brand, kicker]),
      title,
      body,
      timer,
      actions,
    ]),
  );
  dialog.setAttribute('aria-labelledby', 'pause-title');
  dialog.setAttribute('aria-describedby', 'pause-body');

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (resume.disabled) return;
    onResume?.();
  });

  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (resume.disabled) return;
    onResume?.();
  });

  function update(state, view = {}) {
    const game = state?.game;
    const rotating = view.rotate === true;
    title.textContent = rotating ? t('pause.rotateTitle') : t('pause.title');
    const reason = view.reason || 'manual';
    body.textContent = rotating
      ? t('pause.rotate')
      : reason === 'auto'
        ? t('pause.auto')
        : reason === 'restored'
          ? t('pause.restored')
          : t('pause.manual');
    resume.disabled = rotating;
    const elapsed = Number(view.elapsedMs) || Number(game?.timer?.elapsedMs) || 0;
    if (state?.settings?.timer === false) {
      timer.textContent = t('game.timerOff');
      timer.setAttribute('aria-label', t('game.timerOff'));
    } else {
      timer.textContent = formatDuration(elapsed);
      timer.setAttribute('aria-label', t('pause.timerAria', { time: formatDuration(elapsed) }));
    }
    dialog.dataset.reason = reason;
    dialog.dataset.rotate = rotating ? 'true' : 'false';
  }

  function open() {
    if (!dialog.open) dialog.showModal();
    requestAnimationFrame(() => {
      if (!resume.disabled) resume.focus({ preventScroll: true });
      else restart.focus({ preventScroll: true });
    });
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  return {
    update,
    open,
    close,
    isOpen: () => dialog.open,
    dialog,
  };
}
