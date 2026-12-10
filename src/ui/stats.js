/** Statistics sheet: started, solved and best time per difficulty. */

import { formatDate, formatDuration, t } from '../i18n/index.js';
import { createElement } from './icons.js';

const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

export function createStatsView({ mount }) {
  let rows = new Map();
  let empty = null;
  let last = null;

  /** Build the table from the active dictionary; refresh() re-runs it. */
  function build() {
    rows = new Map();
    empty = createElement('p', { class: 'stats__empty', hidden: true }, [
      createElement('strong', { text: t('stats.noSolves') }),
      createElement('span', { text: t('stats.noSolvesBody') }),
    ]);
    last = createElement('p', { class: 'stats__last', hidden: true });

    const tbody = createElement('tbody');
    for (const difficulty of DIFFICULTIES) {
      const started = createElement('td', { class: 'stats__num' });
      const solved = createElement('td', { class: 'stats__num' });
      const best = createElement('td', { class: 'stats__num stats__best' });
      const row = createElement('tr', {}, [
        createElement('th', {
          scope: 'row',
          class: 'stats__diff',
          text: t(`difficulties.${difficulty}`),
        }),
        started,
        solved,
        best,
      ]);
      tbody.append(row);
      rows.set(difficulty, { started, solved, best });
    }

    const table = createElement('table', { class: 'stats__table' }, [
      createElement('caption', { class: 'sr-only', text: t('stats.tableAria') }),
      createElement('thead', {}, [
        createElement('tr', {}, [
          createElement('th', { scope: 'col', text: t('result.difficulty') }),
          createElement('th', { scope: 'col', class: 'stats__num', text: t('stats.started') }),
          createElement('th', { scope: 'col', class: 'stats__num', text: t('stats.solved') }),
          createElement('th', { scope: 'col', class: 'stats__num', text: t('stats.best') }),
        ]),
      ]),
      tbody,
    ]);

    mount.replaceChildren(
      createElement('div', { class: 'stats' }, [
        createElement('p', { class: 'ds-dialog__text', text: t('settings.dataLine') }),
        table,
        empty,
        last,
      ]),
    );
  }

  build();

  function update(state, view = {}) {
    const stats = view.stats || state?.stats || {};
    let totalCompleted = 0;
    for (const difficulty of DIFFICULTIES) {
      const started = Math.max(0, Number(stats?.started?.[difficulty]) || 0);
      const solved = Math.max(0, Number(stats?.completed?.[difficulty]) || 0);
      const best = stats?.bestMs?.[difficulty];
      totalCompleted += solved;
      const cells = rows.get(difficulty);
      cells.started.textContent = String(started);
      cells.started.setAttribute('aria-label', t('stats.startedAria', { difficulty: t(`difficulties.${difficulty}`), count: started }));
      cells.solved.textContent = String(solved);
      cells.solved.setAttribute('aria-label', t('stats.solvedAria', { difficulty: t(`difficulties.${difficulty}`), count: solved }));
      cells.best.textContent = Number.isFinite(best) && best > 0 ? formatDuration(best) : '—';
      cells.best.setAttribute(
        'aria-label',
        Number.isFinite(best) && best > 0
          ? t('stats.bestAria', { difficulty: t(`difficulties.${difficulty}`), time: formatDuration(best) })
          : t('result.noBest'),
      );
    }
    empty.hidden = totalCompleted > 0;
    last.hidden = !stats.lastCompletedAt;
    if (stats.lastCompletedAt) {
      last.textContent = `${t('stats.last')} · ${formatDate(stats.lastCompletedAt)}`;
    }
  }

  /** Re-read every label from the active dictionary (language switch). */
  function refresh() {
    build();
  }

  return { update, refresh };
}
