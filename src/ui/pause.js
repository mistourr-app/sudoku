/** Opaque pause takeover. The board is hidden, not blurred. */

import { formatDuration, t } from '../i18n/index.js';
import { createElement } from './icons.js';

export function createPauseView({
  dialog,
  onResume,
  onRestart,
  onNewGame,
  onHome,
  onSettings,
  onStats,
  onHowToPlay,
}) {
  const kicker = createElement('p', { class: 'ds-pause__kicker', text: t('pause.kicker') });
  const meta = createElement('p', { class: 'ds-pause__meta' });
  const title = createElement('h2', { class: 'ds-pause__title', id: 'pause-title' });
  const body = createElement('p', { class: 'ds-pause__text', id: 'pause-body' });
  const timer = createElement('p', { class: 'ds-pause__timer' });
  const resume = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--primary ds-button--block ds-pause__resume',
    text: t('pause.resume'),
  });
  const newGame = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--secondary',
    text: t('pause.newGame'),
  });
  const restart = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--secondary',
    text: t('pause.restart'),
  });
  const settings = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--secondary',
    text: t('pause.settings'),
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
  });
  const howToPlay = createElement('button', {
    type: 'button',
    class: 'ds-pause__link',
    text: t('pause.howToPlay'),
  });

  resume.addEventListener('click', () => onResume?.());
  restart.addEventListener('click', () => onRestart?.());
  newGame.addEventListener('click', () => onNewGame?.());
  home.addEventListener('click', () => onHome?.());
  settings.addEventListener('click', () => onSettings?.());
  stats.addEventListener('click', () => onStats?.());
  howToPlay.addEventListener('click', () => onHowToPlay?.());

  const actions = createElement('div', { class: 'ds-pause__actions' }, [
    resume,
    createElement('div', { class: 'ds-pause__grid' }, [newGame, restart, settings, home]),
  ]);

  dialog.replaceChildren(
    createElement('div', { class: 'ds-pause' }, [
      createElement('div', { class: 'ds-pause__head' }, [kicker, meta]),
      title,
      body,
      timer,
      actions,
      createElement('div', { class: 'ds-pause__links' }, [stats, howToPlay]),
    ]),
  );
  dialog.setAttribute('aria-labelledby', 'pause-title');
  dialog.setAttribute('aria-describedby', 'pause-body');

  let opener = null;

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (resume.disabled) return;
    onResume?.();
  });

  function update(state, view = {}) {
    const game = state?.game;
    const rotating = view.rotate === true;
    const difficulty = game?.puzzle?.difficulty || state?.settings?.lastDifficulty || 'easy';
    meta.textContent = t(`difficulties.${difficulty}`);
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

  return {
    update,
    open,
    close,
    isOpen: () => dialog.open,
    dialog,
  };
}
