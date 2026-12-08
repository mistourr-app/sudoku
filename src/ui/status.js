/** The 18 px line between the board and the tools. */

export function createStatusView({ mount, t }) {
  function update(state, view = {}) {
    const game = state?.game;
    let text = '';
    let tone = 'muted';

    if (view.pending?.showProgress) {
      text = t('status.preparing');
    } else if (view.error) {
      text = view.error;
      tone = 'error';
    } else if (game && game.phase !== 'completed') {
      const history = Array.isArray(game.history) ? game.history.length : 0;
      const started = history > 0 || Number(game.timer?.elapsedMs) > 0 || game.timer?.runningSince;
      if (view.conflicts?.size) {
        text = t('status.conflict');
        tone = 'error';
      } else if (!started) {
        text = t('status.tap');
      }
    }

    mount.textContent = text;
    mount.dataset.tone = tone;
    mount.classList.toggle('ds-status--danger', tone === 'error');
    mount.classList.toggle('ds-status--accent', tone === 'accent');
    mount.hidden = false;
  }

  return { update };
}
