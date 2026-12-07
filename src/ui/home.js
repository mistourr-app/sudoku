/** Home: wordmark, tagline, continue, four difficulty rows, stats/settings. */

import { BRAND, formatDuration, t } from '../i18n/index.js';
import { createElement, createIcon, createMark } from './icons.js';

const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

export function createHomeView({ mount, onContinue, onDifficulty, onStats, onSettings, onRetry }) {
  const difficultyButtons = new Map();
  const retryButton = createElement('button', {
    type: 'button',
    class: 'home__retry',
    text: t('errors.retry'),
    hidden: true,
  });
  retryButton.addEventListener('click', () => onRetry?.());

  const mark = createMark({ size: 34, className: 'home__mark' });
  const wordmark = createElement('h1', { class: 'home__wordmark' }, [
    createElement('span', { class: 'home__wordmark-a', text: BRAND.wordmarkA }),
    createElement('span', { class: 'home__wordmark-b', text: BRAND.wordmarkB }),
  ]);

  const continueLabel = createElement('span', { class: 'continue__label', text: t('home.continue') });
  const continueMeta = createElement('span', { class: 'continue__meta' });
  const continueButton = createElement(
    'button',
    { type: 'button', class: 'home__continue' },
    [continueLabel, continueMeta, createIcon('arrowRight', { size: 20, className: 'icon continue__arrow' })],
  );
  continueButton.addEventListener('click', () => onContinue?.());

  const list = createElement('div', {
    class: 'home__difficulties',
    role: 'group',
    'aria-label': t('home.chooseDifficulty'),
  });

  DIFFICULTIES.forEach((difficulty, index) => {
    const numberText = String(index + 1).padStart(2, '0');
    const number = createElement('span', {
      class: 'difficulty__number',
      text: numberText,
    });
    const label = createElement('span', {
      class: 'difficulty__label',
      text: t(`difficulties.${difficulty}`),
    });
    const arrow = createIcon('arrowRight', { size: 18, className: 'icon difficulty__arrow' });
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'difficulty',
        'data-difficulty': difficulty,
      },
      [number, label, arrow],
    );
    button.addEventListener('click', () => onDifficulty?.(difficulty));
    list.append(button);
    difficultyButtons.set(difficulty, button);
  });

  const pendingText = createElement('span', { class: 'home__pending-text' });
  const pending = createElement(
    'div',
    {
      class: 'home__pending',
      role: 'status',
      'aria-live': 'polite',
      hidden: true,
    },
    [pendingText, retryButton],
  );

  const statsButton = createElement('button', {
    type: 'button',
    id: 'home-stats',
    class: 'home__link ds-button ds-button--ghost',
    text: t('home.statistics'),
  });
  statsButton.addEventListener('click', () => onStats?.());

  const settingsButton = createElement('button', {
    type: 'button',
    id: 'home-settings',
    class: 'home__link ds-button ds-button--ghost',
    text: t('home.settings'),
  });
  settingsButton.addEventListener('click', () => onSettings?.());

  const footer = createElement('footer', { class: 'home__footer' }, [
    statsButton,
    createElement('span', { class: 'home__dot', text: '·', 'aria-hidden': 'true' }),
    settingsButton,
  ]);

  const top = createElement('div', { class: 'home__top' }, [
    mark,
    wordmark,
    createElement('p', { class: 'home__tagline', text: BRAND.tagline }),
  ]);

  const actionBlock = createElement('div', { class: 'home__actions' }, [
    continueButton,
    list,
    pending,
  ]);

  mount.replaceChildren(createElement('div', { class: 'home__inner' }, [top, actionBlock, footer]));

  function update(state, view = {}) {
    const game = view.savedGame || null;
    const saved = Boolean(game && game.phase !== 'completed');
    continueButton.hidden = !saved;
    if (saved) {
      const difficulty = game.puzzle?.difficulty || state?.settings?.lastDifficulty || 'easy';
      const elapsed = Number(game.timer?.elapsedMs) || 0;
      const time = state?.settings?.timer === false ? t('game.timerOff') : formatDuration(elapsed);
      const difficultyText = t(`difficulties.${difficulty}`);
      continueMeta.textContent = t('home.continueMeta', { difficulty: difficultyText, time });
    }

    const pendingState = view.pending || null;
    const busy = Boolean(pendingState);
    list.setAttribute('aria-busy', busy ? 'true' : 'false');
    for (const [difficulty, button] of difficultyButtons) {
      button.disabled = busy;
      button.classList.toggle(
        'is-last',
        !saved && state?.settings?.lastDifficulty === difficulty,
      );
    }
    continueButton.disabled = busy;
    const error = view.error || '';
    const showPending = busy && pendingState?.showProgress;
    pending.hidden = !showPending && !error;
    pending.classList.toggle('is-error', Boolean(error));
    pendingText.textContent = error || (showPending ? t('home.pending') : '');
    retryButton.hidden = !error;
  }

  return { update };
}
