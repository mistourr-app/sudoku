/** Home: DS wordmark, continue, four difficulty rows, stats/settings. */

import { BRAND, formatDuration, t } from '../i18n/index.js';
import { createElement, createIcon } from './icons.js';

const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

export function createHomeView({ mount, onContinue, onDifficulty, onStats, onSettings, onRetry }) {
  const difficultyButtons = new Map();
  const retryButton = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--ghost ds-button--sm',
    text: t('errors.retry'),
    hidden: true,
  });
  retryButton.addEventListener('click', () => onRetry?.());

  const wordmark = createElement('h1', {
    class: 'ds-home__wordmark',
    text: BRAND.wordmarkB,
  });

  const continueButton = createElement(
    'button',
    {
      type: 'button',
      class: 'ds-button ds-button--primary ds-button--block ds-home__continue',
    },
    [
      createElement('span', { text: t('home.continue') }),
      createIcon('arrowRight', { size: 18, className: 'ds-icon' }),
    ],
  );
  continueButton.addEventListener('click', () => onContinue?.());

  const continueMeta = createElement('p', { class: 'ds-home__meta', hidden: true });

  const list = createElement('nav', {
    class: 'ds-home__menu',
    role: 'group',
    'aria-label': t('home.chooseDifficulty'),
  });

  DIFFICULTIES.forEach((difficulty, index) => {
    const numberText = String(index + 1).padStart(2, '0');
    const number = createElement('span', {
      class: 'ds-home__index',
      text: numberText,
    });
    const label = createElement('span', {
      class: 'ds-home__label',
      text: t(`difficulties.${difficulty}`),
    });
    const arrow = createIcon('arrowRight', { size: 18, className: 'ds-icon ds-home__arrow' });
    const button = createElement(
      'button',
      {
        type: 'button',
        class: 'ds-home__row',
        'data-difficulty': difficulty,
        'aria-label': t('home.startAria', {
          number: numberText,
          difficulty: t(`difficulties.${difficulty}`),
        }),
      },
      [number, label, arrow],
    );
    button.addEventListener('click', () => onDifficulty?.(difficulty));
    list.append(button);
    difficultyButtons.set(difficulty, button);
  });

  const pending = createElement('div', {
    class: 'ds-status ds-home__pending',
    role: 'status',
    'aria-live': 'polite',
    hidden: true,
  });
  pending.append(retryButton);

  const statsButton = createElement('button', {
    type: 'button',
    id: 'home-stats',
    class: 'ds-home__link',
    text: t('home.statistics'),
  });
  statsButton.addEventListener('click', () => onStats?.());

  const settingsButton = createElement('button', {
    type: 'button',
    id: 'home-settings',
    class: 'ds-home__link',
    text: t('home.settings'),
  });
  settingsButton.addEventListener('click', () => onSettings?.());

  const footer = createElement('footer', { class: 'ds-home__footer' }, [
    statsButton,
    createElement('span', { class: 'ds-home__dot', text: '·', 'aria-hidden': 'true' }),
    settingsButton,
  ]);

  const brand = createElement('header', { class: 'ds-home__brand' }, [
    createElement('p', { class: 'ds-home__kicker', text: BRAND.wordmarkA }),
    wordmark,
    createElement('p', { class: 'ds-home__tagline', text: BRAND.tagline }),
  ]);

  const actionBlock = createElement('div', { class: 'ds-home__actions' }, [
    continueButton,
    continueMeta,
    list,
    pending,
  ]);

  mount.replaceChildren(
    createElement('div', { class: 'ds-home' }, [
      createElement('div', { class: 'ds-home__inner' }, [brand, actionBlock, footer]),
    ]),
  );

  function update(state, view = {}) {
    const game = view.savedGame || null;
    const saved = Boolean(game && game.phase !== 'completed');
    continueButton.hidden = !saved;
    continueMeta.hidden = !saved;
    if (saved) {
      const difficulty = game.puzzle?.difficulty || state?.settings?.lastDifficulty || 'easy';
      const elapsed = Number(game.timer?.elapsedMs) || 0;
      const time = state?.settings?.timer === false ? t('game.timerOff') : formatDuration(elapsed);
      const difficultyText = t(`difficulties.${difficulty}`);
      const meta = t('home.continueMeta', { difficulty: difficultyText, time });
      continueMeta.textContent = meta;
      continueButton.setAttribute('aria-label', t('home.continueAria', { difficulty: difficultyText, time }));
    } else {
      continueMeta.textContent = '';
      continueButton.removeAttribute('aria-label');
    }

    const pendingState = view.pending || null;
    const busy = Boolean(pendingState);
    list.setAttribute('aria-busy', busy ? 'true' : 'false');
    for (const [difficulty, button] of difficultyButtons) {
      button.disabled = busy;
      const last = !saved && state?.settings?.lastDifficulty === difficulty;
      button.classList.toggle('is-last', last);
      if (last) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    continueButton.disabled = busy;
    const error = view.error || '';
    const showPending = busy && pendingState?.showProgress;
    pending.hidden = !showPending && !error;
    pending.classList.toggle('is-error', Boolean(error));
    pending.classList.toggle('ds-status--danger', Boolean(error));
    pending.textContent = error || (showPending ? t('home.pending') : '');
    if (error) pending.append(retryButton);
    retryButton.hidden = !error;
  }

  return { update };
}
