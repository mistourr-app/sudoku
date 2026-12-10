/** Home: DS wordmark, continue, four difficulty rows, footer links. */

import { BRAND, formatDuration, t } from '../i18n/index.js';
import { createElement, createIcon } from './icons.js';

const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

/** Zero-padded position used by the Director home (00 Continue, 01 Easy …). */
export function homeIndex(number) {
  return String(number).padStart(2, '0');
}

/**
 * Pure view model for the home screen. Tests use it without a DOM; createHomeView
 * applies it to the existing nodes so focus and keyboard behaviour survive updates.
 */
export function homeModel(state, view = {}) {
  const game = view.savedGame || null;
  const saved = Boolean(game && game.phase !== 'completed');
  const settings = state?.settings || {};
  const lastDifficulty = DIFFICULTIES.includes(settings.lastDifficulty)
    ? settings.lastDifficulty
    : 'easy';
  const pendingState = view.pending || null;
  const busy = Boolean(pendingState);
  const error = view.error || '';
  const showPending = busy && Boolean(pendingState?.showProgress);

  let continueRow = null;
  if (saved) {
    const difficulty = DIFFICULTIES.includes(game.puzzle?.difficulty)
      ? game.puzzle.difficulty
      : lastDifficulty;
    const elapsed = Number(game.timer?.elapsedMs) || 0;
    const time = settings.timer === false ? t('game.timerOff') : formatDuration(elapsed);
    const difficultyText = t(`difficulties.${difficulty}`);
    continueRow = {
      index: homeIndex(0),
      label: t('home.continue'),
      difficulty: difficultyText,
      time,
      meta: t('home.continueMeta', { difficulty: difficultyText, time }),
      ariaLabel: t('home.continueAria', { difficulty: difficultyText, time }),
    };
  }

  const difficulties = DIFFICULTIES.map((difficulty, position) => {
    const index = homeIndex(position + 1);
    const label = t(`difficulties.${difficulty}`);
    return {
      difficulty,
      index,
      label,
      ariaLabel: t('home.startAria', { number: index, difficulty: label }),
      isLast: !saved && lastDifficulty === difficulty,
    };
  });

  const footer = [
    { id: 'home-stats', action: 'stats', label: t('home.statistics') },
    { id: 'home-settings', action: 'settings', label: t('home.settings') },
    { id: 'home-how-to-play', action: 'howToPlay', label: t('home.howToPlay') },
  ];

  return {
    saved,
    busy,
    error,
    showPending,
    pendingText: error || (showPending ? t('home.pending') : ''),
    continue: continueRow,
    difficulties,
    footer,
  };
}

export function createHomeView({
  mount,
  onContinue,
  onDifficulty,
  onStats,
  onSettings,
  onHowToPlay,
  onRetry,
}) {
  const difficultyButtons = new Map();
  const difficultyLabels = new Map();
  const retryButton = createElement('button', {
    type: 'button',
    class: 'ds-button ds-button--ghost ds-button--sm',
    text: t('errors.retry'),
    hidden: true,
  });
  retryButton.addEventListener('click', () => onRetry?.());

  const wordmark = createElement('h1', {
    class: 'ds-home__wordmark ds-home__wordmark--trim',
    text: BRAND.wordmarkB,
  });

  const continueIndex = createElement('span', {
    class: 'ds-home__index',
    text: homeIndex(0),
  });
  const continueLabel = createElement('span', {
    class: 'ds-home__label',
    text: t('home.continue'),
  });
  const continueMeta = createElement('span', { class: 'ds-home__meta' });
  const continueContent = createElement('span', { class: 'ds-home__content' }, [
    continueLabel,
    continueMeta,
  ]);
  const continueRow = createElement(
    'button',
    {
      type: 'button',
      class: 'ds-home__row ds-home__row--primary',
    },
    [
      continueIndex,
      continueContent,
      createIcon('arrowRight', { size: 18, className: 'ds-icon ds-home__arrow' }),
    ],
  );
  continueRow.addEventListener('click', () => onContinue?.());

  const list = createElement('nav', {
    class: 'ds-home__menu',
    role: 'group',
    'aria-label': t('home.chooseDifficulty'),
  });

  DIFFICULTIES.forEach((difficulty, position) => {
    const indexText = homeIndex(position + 1);
    const number = createElement('span', {
      class: 'ds-home__index',
      text: indexText,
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
        class: 'ds-home__row ds-home__row--difficulty',
        'data-difficulty': difficulty,
        'aria-label': t('home.startAria', {
          number: indexText,
          difficulty: t(`difficulties.${difficulty}`),
        }),
      },
      [number, label, arrow],
    );
    button.addEventListener('click', () => onDifficulty?.(difficulty));
    list.append(button);
    difficultyButtons.set(difficulty, button);
    difficultyLabels.set(difficulty, label);
  });

  const pending = createElement('div', {
    class: 'ds-status ds-home__pending',
    role: 'status',
    'aria-live': 'polite',
    hidden: true,
  });
  pending.append(retryButton);

  function footerButton({ id, action, label }, handler) {
    const button = createElement('button', {
      type: 'button',
      id,
      class: 'ds-home__link',
      text: label,
      'aria-haspopup': 'dialog',
    });
    button.addEventListener('click', () => handler?.());
    button.dataset.action = action;
    return button;
  }

  const statsButton = footerButton(
    { id: 'home-stats', action: 'stats', label: t('home.statistics') },
    onStats,
  );
  const settingsButton = footerButton(
    { id: 'home-settings', action: 'settings', label: t('home.settings') },
    onSettings,
  );
  const howToPlayButton = footerButton(
    { id: 'home-how-to-play', action: 'howToPlay', label: t('home.howToPlay') },
    onHowToPlay,
  );

  const separator = () =>
    createElement('span', { class: 'ds-home__dot', text: '·', 'aria-hidden': 'true' });

  const footer = createElement('footer', { class: 'ds-home__footer' }, [
    statsButton,
    separator(),
    settingsButton,
    separator(),
    howToPlayButton,
  ]);

  const tagline = createElement('p', { class: 'ds-home__tagline', text: t('home.tagline') });
  const brand = createElement('header', { class: 'ds-home__brand' }, [
    createElement('p', { class: 'ds-home__kicker', text: BRAND.wordmarkA }),
    wordmark,
    tagline,
  ]);

  const actionBlock = createElement('div', { class: 'ds-home__actions' }, [
    continueRow,
    list,
    pending,
  ]);

  /* Decorative brand art. Quiet Grid owns the crop, washes and opacity; the
     painting itself is the one game-owned asset in art.css. */
  const art = createElement('div', { class: 'ds-home__art', 'aria-hidden': 'true' }, [
    createElement('div', { class: 'ds-home__art-image' }),
  ]);

  mount.replaceChildren(
    createElement('div', { class: 'ds-home' }, [
      art,
      createElement('div', { class: 'ds-home__inner' }, [brand, actionBlock, footer]),
    ]),
  );

  let lastState = null;
  let lastView = {};

  function update(state, view = {}) {
    lastState = state;
    lastView = view;
    const model = homeModel(state, view);

    continueRow.hidden = !model.saved;
    if (model.continue) {
      continueMeta.textContent = model.continue.meta;
      continueRow.setAttribute('aria-label', model.continue.ariaLabel);
    } else {
      continueMeta.textContent = '';
      continueRow.removeAttribute('aria-label');
    }

    list.setAttribute('aria-busy', model.busy ? 'true' : 'false');
    for (const item of model.difficulties) {
      const button = difficultyButtons.get(item.difficulty);
      if (!button) continue;
      button.disabled = model.busy;
      button.classList.toggle('is-last', item.isLast);
      if (item.isLast) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    continueRow.disabled = model.busy;

    pending.hidden = !model.pendingText;
    pending.classList.toggle('is-error', Boolean(model.error));
    pending.classList.toggle('ds-status--danger', Boolean(model.error));
    pending.textContent = model.pendingText;
    if (model.error) pending.append(retryButton);
    retryButton.hidden = !model.error;
  }

  /** Re-read every static label from the active dictionary, then re-apply. */
  function refresh() {
    continueLabel.textContent = t('home.continue');
    list.setAttribute('aria-label', t('home.chooseDifficulty'));
    tagline.textContent = t('home.tagline');
    retryButton.textContent = t('errors.retry');
    statsButton.textContent = t('home.statistics');
    settingsButton.textContent = t('home.settings');
    howToPlayButton.textContent = t('home.howToPlay');
    DIFFICULTIES.forEach((difficulty, position) => {
      const index = homeIndex(position + 1);
      const label = difficultyLabels.get(difficulty);
      const button = difficultyButtons.get(difficulty);
      if (label) label.textContent = t(`difficulties.${difficulty}`);
      if (button) {
        button.setAttribute(
          'aria-label',
          t('home.startAria', { number: index, difficulty: t(`difficulties.${difficulty}`) }),
        );
      }
    });
    if (lastState) update(lastState, lastView);
  }

  return { update, refresh };
}
