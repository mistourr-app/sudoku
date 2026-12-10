/** One DS bottom sheet used by settings, statistics, new game and confirmations. */

import { t } from '../i18n/index.js';
import { createElement, createIcon } from './icons.js';

export function createSheet({ dialog }) {
  const title = createElement('h2', { class: 'ds-dialog__title', id: 'sheet-title' });
  const closeButton = createElement(
    'button',
    {
      type: 'button',
      class: 'ds-icon-button ds-dialog__close',
      'aria-label': t('dialogs.close'),
    },
    [createIcon('close', { size: 18, className: 'ds-icon' })],
  );
  const body = createElement('div', { class: 'ds-dialog__body', id: 'sheet-body' });
  const footer = createElement('div', { class: 'ds-dialog__footer' });
  const header = createElement('header', { class: 'ds-dialog__header' }, [title, closeButton]);
  const panel = createElement('div', { class: 'ds-dialog__panel' }, [header, body, footer]);
  dialog.replaceChildren(panel);
  dialog.setAttribute('aria-labelledby', 'sheet-title');

  let onClose = null;
  let currentName = null;

  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    const callback = onClose;
    currentName = null;
    onClose = null;
    callback?.();
  });

  function open({ name, title: titleText, content, footer: footerContent = null, onClose: closeCallback } = {}) {
    currentName = name || null;
    title.textContent = titleText || '';
    body.replaceChildren(content || '');
    footer.replaceChildren(footerContent || '');
    footer.hidden = !footerContent;
    onClose = closeCallback || null;
    dialog.dataset.sheet = currentName || '';
    if (!dialog.open) dialog.showModal();
    requestAnimationFrame(() => {
      const focusable = body.querySelector('button, [href], input, select, textarea, [tabindex="0"]');
      (focusable || closeButton).focus({ preventScroll: true });
    });
  }

  function updateContent(content) {
    if (content) body.replaceChildren(content);
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  function refresh() {
    closeButton.setAttribute('aria-label', t('dialogs.close'));
  }

  return {
    open,
    close,
    refresh,
    updateContent,
    isOpen: () => dialog.open,
    get name() {
      return currentName;
    },
    dialog,
    body,
    footer,
    title,
  };
}
