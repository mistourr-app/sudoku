/*
 * Quiet Grid behaviors: dialogs, switches, roving grid focus, ranges, meters,
 * tooltips, popovers and toasts.
 * Classic script (no modules) so every vanilla game can use it with one <script>.
 */
(function (global) {
  'use strict';

  let suppressDialogCancelUntil = 0;

  function suppressNextDialogCancel() {
    suppressDialogCancelUntil = Date.now() + 300;
  }

  function guardDialogCancel(dialog) {
    if (!dialog || dialog.__dsCancelGuard) return;
    dialog.__dsCancelGuard = true;
    dialog.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (tooltipTrigger) {
        event.preventDefault();
        event.stopPropagation();
        hideTooltip();
        return;
      }
      if (openPopover) {
        event.preventDefault();
        event.stopPropagation();
        closePopover(true);
      }
    }, true);
    dialog.addEventListener('cancel', function (event) {
      if (Date.now() < suppressDialogCancelUntil) {
        event.preventDefault();
        return;
      }
      if (tooltipTrigger) {
        event.preventDefault();
        hideTooltip();
        return;
      }
      if (openPopover) {
        event.preventDefault();
        closePopover(true);
      }
    });
  }

  function initDialogs(root) {
    const scope = root || document;
    if (scope.__dsDialogsReady) return;
    scope.__dsDialogsReady = true;
    scope.querySelectorAll('dialog').forEach(guardDialogCancel);

    scope.addEventListener('click', function (event) {
      const opener = event.target.closest('[data-ds-open]');
      if (opener) {
        const id = opener.getAttribute('data-ds-open');
        const dialog = document.getElementById(id);
        if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
          guardDialogCancel(dialog);
          dialog.__dsOpener = opener;
          dialog.showModal();
        }
        return;
      }

      const closer = event.target.closest('[data-ds-close]');
      if (closer) {
        const dialog = closer.closest('dialog');
        if (dialog && dialog.open) dialog.close();
        return;
      }

      if (event.target instanceof HTMLDialogElement && event.target.open) {
        event.target.close();
      }
    });

    scope.addEventListener('close', function (event) {
      const dialog = event.target;
      if (!(dialog instanceof HTMLDialogElement)) return;
      hideTooltip();
      closePopover(false);
      if (dialog.__dsOpener && typeof dialog.__dsOpener.focus === 'function') {
        dialog.__dsOpener.focus();
      }
      dialog.__dsOpener = null;
    }, true);
  }

  function initSwitches(root) {
    const scope = root || document;
    scope.querySelectorAll('.ds-switch[role="switch"], .ds-setting[role="switch"], [data-ds-switch]').forEach(function (el) {
      if (el.__dsSwitchReady) return;
      el.__dsSwitchReady = true;
      if (!el.hasAttribute('aria-checked')) el.setAttribute('aria-checked', 'false');
      el.addEventListener('click', function () {
        const next = el.getAttribute('aria-checked') !== 'true';
        el.setAttribute('aria-checked', String(next));
        el.dispatchEvent(new CustomEvent('ds:switchchange', { bubbles: true, detail: { checked: next } }));
      });
    });
  }

  function gridColumns(grid) {
    const attr = grid.getAttribute('data-ds-cols');
    if (attr) return Math.max(1, parseInt(attr, 10) || 1);
    const value = getComputedStyle(grid).getPropertyValue('--ds-grid-cols').trim();
    return Math.max(1, parseInt(value, 10) || 9);
  }

  function initGrid(root) {
    const scope = root || document;
    scope.querySelectorAll('.ds-grid, .ds-board').forEach(function (grid) {
      if (grid.__dsGridReady) return;
      grid.__dsGridReady = true;
      const cells = Array.from(grid.querySelectorAll('.ds-cell'));
      if (cells.length === 0) return;
      const cols = gridColumns(grid);
      let active = cells.findIndex(function (cell) { return cell.classList.contains('is-selected'); });
      if (active < 0) active = 0;

      function setActive(index, focus) {
        const target = Math.max(0, Math.min(cells.length - 1, index));
        cells.forEach(function (cell, i) {
          cell.tabIndex = i === target ? 0 : -1;
        });
        active = target;
        if (focus) cells[target].focus();
      }

      cells.forEach(function (cell, i) {
        cell.tabIndex = i === active ? 0 : -1;
        cell.addEventListener('focus', function () { setActive(i, false); });
        cell.addEventListener('keydown', function (event) {
          let next = null;
          if (event.key === 'ArrowRight') next = i + 1;
          else if (event.key === 'ArrowLeft') next = i - 1;
          else if (event.key === 'ArrowDown') next = i + cols;
          else if (event.key === 'ArrowUp') next = i - cols;
          else if (event.key === 'Home') next = i - (i % cols);
          else if (event.key === 'End') next = i + (cols - 1 - (i % cols));
          else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            cell.click();
            return;
          } else if (event.key === 'f' || event.key === 'F') {
            event.preventDefault();
            grid.dispatchEvent(new CustomEvent('ds:cellmark', { bubbles: true, detail: { cell: cell, index: i } }));
            return;
          } else {
            return;
          }
          if (next !== null && next >= 0 && next < cells.length) {
            event.preventDefault();
            setActive(next, true);
          }
        });
      });

      setActive(active, false);
    });
  }

  /* Range ------------------------------------------------------------------ */

  function rangePercent(input) {
    const min = input.min === '' ? 0 : parseFloat(input.min);
    const max = input.max === '' ? 100 : parseFloat(input.max);
    const value = parseFloat(input.value);
    if (!isFinite(min) || !isFinite(max) || !isFinite(value) || max <= min) return 0;
    return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  }

  function rangeOutput(input) {
    const explicit = input.getAttribute('data-ds-output');
    if (explicit) return document.getElementById(explicit);
    if (input.id) {
      const id = global.CSS && CSS.escape ? CSS.escape(input.id) : input.id;
      return document.querySelector('[data-ds-range-output="' + id + '"]');
    }
    return null;
  }

  function initRanges(root) {
    const scope = root || document;
    scope.querySelectorAll('.ds-range').forEach(function (input) {
      if (input.__dsRangeReady) return;
      input.__dsRangeReady = true;
      const output = rangeOutput(input);
      const suffix = input.getAttribute('data-ds-suffix') || '';
      if (output && input.id && !output.hasAttribute('for')) output.setAttribute('for', input.id);

      function update() {
        const percent = rangePercent(input);
        input.style.setProperty('--_fill', percent.toFixed(2) + '%');
        if (output) output.textContent = input.value + suffix;
        if (suffix) input.setAttribute('aria-valuetext', input.value + suffix);
        input.dispatchEvent(new CustomEvent('ds:rangeinput', {
          bubbles: true,
          detail: { value: Number(input.value), percent: percent },
        }));
      }

      input.addEventListener('input', update);
      update();
    });
  }

  /* Meter ------------------------------------------------------------------ */

  function meterTrack(meter) {
    return meter.classList.contains('ds-meter__track')
      ? meter
      : meter.querySelector('.ds-meter__track');
  }

  function setMeter(meter, value) {
    const root = meter.classList.contains('ds-meter') ? meter : meter.closest('.ds-meter');
    if (!root) return;
    const track = meterTrack(root);
    const min = parseFloat((track && track.getAttribute('aria-valuemin')) || root.getAttribute('aria-valuemin') || '0');
    const max = parseFloat((track && track.getAttribute('aria-valuemax')) || root.getAttribute('aria-valuemax') || '100');
    const number = Math.max(min, Math.min(max, Number(value) || 0));
    const percent = max > min ? ((number - min) / (max - min)) * 100 : 0;
    root.style.setProperty('--_value', percent.toFixed(2) + '%');
    if (track) track.setAttribute('aria-valuenow', String(number));
    root.setAttribute('data-ds-value', String(number));
    const output = root.querySelector('[data-ds-meter-value]');
    if (output) {
      output.textContent = root.getAttribute('data-ds-format') === 'percent'
        ? Math.round(percent) + '%'
        : String(number);
    }
  }

  function initMeters(root) {
    const scope = root || document;
    scope.querySelectorAll('.ds-meter').forEach(function (meter) {
      if (meter.__dsMeterReady) return;
      meter.__dsMeterReady = true;
      const track = meterTrack(meter);
      const initial = meter.getAttribute('data-ds-value')
        || (track && track.getAttribute('aria-valuenow'))
        || meter.getAttribute('aria-valuenow');
      if (initial !== null && initial !== '') setMeter(meter, Number(initial));
    });
  }

  /* Tooltip ---------------------------------------------------------------- */

  let tooltipEl = null;
  let tooltipTrigger = null;
  let tooltipDocsReady = false;

  function tooltipRoot(trigger) {
    return trigger.closest('dialog[open]') || document.body;
  }

  function getTooltip() {
    if (tooltipEl) return tooltipEl;
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'ds-tooltip';
    tooltipEl.id = 'ds-tooltip';
    tooltipEl.setAttribute('role', 'tooltip');
    tooltipEl.hidden = true;
    document.body.appendChild(tooltipEl);
    return tooltipEl;
  }

  function addDescribedBy(trigger) {
    const ids = (trigger.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    if (!ids.includes('ds-tooltip')) {
      ids.push('ds-tooltip');
      trigger.setAttribute('aria-describedby', ids.join(' '));
      trigger.__dsTooltipDescribed = true;
    }
  }

  function removeDescribedBy(trigger) {
    if (!trigger || !trigger.__dsTooltipDescribed) return;
    const ids = (trigger.getAttribute('aria-describedby') || '').split(/\s+/).filter(function (id) {
      return id && id !== 'ds-tooltip';
    });
    if (ids.length) trigger.setAttribute('aria-describedby', ids.join(' '));
    else trigger.removeAttribute('aria-describedby');
    trigger.__dsTooltipDescribed = false;
  }

  function positionTooltip(trigger) {
    const el = getTooltip();
    const gap = 8;
    const edge = 8;
    const rect = trigger.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    let placement = 'top';
    let top = rect.top - box.height - gap;
    if (top < edge) {
      placement = 'bottom';
      top = rect.bottom + gap;
    }
    let left = rect.left + rect.width / 2 - box.width / 2;
    left = Math.max(edge, Math.min(left, window.innerWidth - box.width - edge));
    if (top + box.height > window.innerHeight - edge) {
      top = Math.max(edge, window.innerHeight - box.height - edge);
    }
    el.style.top = Math.round(top) + 'px';
    el.style.left = Math.round(left) + 'px';
    el.setAttribute('data-placement', placement);
  }

  function showTooltip(trigger) {
    const text = trigger.getAttribute('data-ds-tooltip');
    if (!text) return;
    if (tooltipTrigger && tooltipTrigger !== trigger) hideTooltip();
    const el = getTooltip();
    const root = tooltipRoot(trigger);
    if (el.parentElement !== root) root.appendChild(el);
    el.textContent = text;
    el.hidden = false;
    el.style.visibility = 'hidden';
    positionTooltip(trigger);
    el.style.visibility = '';
    addDescribedBy(trigger);
    tooltipTrigger = trigger;
  }

  function hideTooltip() {
    if (!tooltipTrigger) return;
    removeDescribedBy(tooltipTrigger);
    tooltipTrigger = null;
    if (tooltipEl) tooltipEl.hidden = true;
  }

  function initTooltipDocs() {
    if (tooltipDocsReady) return;
    tooltipDocsReady = true;
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || !tooltipTrigger) return;
      event.preventDefault();
      suppressNextDialogCancel();
      hideTooltip();
    });
    document.addEventListener('pointerdown', function (event) {
      if (tooltipTrigger && !tooltipTrigger.contains(event.target) && !tooltipEl.contains(event.target)) {
        hideTooltip();
      }
    }, true);
    window.addEventListener('scroll', hideTooltip, true);
    window.addEventListener('resize', hideTooltip);
  }

  function initTooltips(root) {
    const scope = root || document;
    initTooltipDocs();
    scope.querySelectorAll('[data-ds-tooltip]').forEach(function (trigger) {
      if (trigger.__dsTooltipReady) return;
      trigger.__dsTooltipReady = true;
      let hoverTimer = null;
      let longPressTimer = null;
      let hideTimer = null;
      let suppressFocus = false;

      function cancelHover() {
        if (hoverTimer) clearTimeout(hoverTimer);
        hoverTimer = null;
      }

      function cancelLongPress() {
        if (longPressTimer) clearTimeout(longPressTimer);
        longPressTimer = null;
      }

      function cancelHide() {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = null;
      }

      trigger.addEventListener('mouseenter', function () {
        cancelHide();
        cancelHover();
        hoverTimer = setTimeout(function () { showTooltip(trigger); }, 250);
      });

      trigger.addEventListener('mouseleave', function () {
        cancelHover();
        hideTooltip();
      });

      trigger.addEventListener('focus', function () {
        if (suppressFocus) {
          suppressFocus = false;
          return;
        }
        cancelHide();
        showTooltip(trigger);
      });

      trigger.addEventListener('blur', function () {
        cancelHover();
        cancelLongPress();
        hideTooltip();
      });

      trigger.addEventListener('pointerdown', function (event) {
        cancelHide();
        if (event.pointerType === 'mouse') return;
        suppressFocus = true;
        cancelLongPress();
        longPressTimer = setTimeout(function () {
          showTooltip(trigger);
          trigger.__dsTooltipLongPress = true;
        }, 500);
      });

      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (type) {
        trigger.addEventListener(type, function () {
          cancelLongPress();
          if (trigger.__dsTooltipLongPress) {
            trigger.__dsTooltipLongPress = false;
            cancelHide();
            hideTimer = setTimeout(hideTooltip, 2500);
          }
        });
      });

      trigger.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') hideTooltip();
      });

      trigger.addEventListener('contextmenu', function (event) {
        if (longPressTimer || trigger.__dsTooltipLongPress) event.preventDefault();
      });
    });
  }

  /* Popover ---------------------------------------------------------------- */

  let openPopover = null;
  let popoverDocsReady = false;

  function popoverPanel(trigger) {
    const id = trigger.getAttribute('data-ds-popover');
    return id ? document.getElementById(id) : null;
  }

  function popoverFocusable(panel) {
    return panel.querySelector(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
      'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
  }

  function positionPopover(trigger, panel) {
    const gap = 8;
    const edge = 8;
    const rect = trigger.getBoundingClientRect();
    panel.style.visibility = 'hidden';
    panel.style.left = '0px';
    panel.style.top = '0px';
    const box = panel.getBoundingClientRect();
    let placement = 'bottom';
    let top = rect.bottom + gap;
    if (top + box.height > window.innerHeight - edge) {
      placement = 'top';
      top = rect.top - box.height - gap;
    }
    if (top < edge) top = edge;
    if (top + box.height > window.innerHeight - edge) {
      top = Math.max(edge, window.innerHeight - box.height - edge);
    }
    let left = rect.left;
    if (left + box.width > window.innerWidth - edge) left = window.innerWidth - box.width - edge;
    if (left < edge) left = edge;
    panel.style.top = Math.round(top) + 'px';
    panel.style.left = Math.round(left) + 'px';
    panel.setAttribute('data-placement', placement);
    panel.style.visibility = '';
  }

  function openPopoverPanel(trigger, panel) {
    closePopover(false);
    hideTooltip();
    const dialog = trigger.closest('dialog[open]');
    if (dialog && !dialog.contains(panel)) dialog.appendChild(panel);
    trigger.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    openPopover = { trigger: trigger, panel: panel };
    positionPopover(trigger, panel);
    const target = popoverFocusable(panel);
    if (target) {
      target.focus({ preventScroll: true });
    } else {
      if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
      panel.focus({ preventScroll: true });
    }
  }

  function closePopover(restoreFocus) {
    if (!openPopover) return;
    const state = openPopover;
    openPopover = null;
    state.panel.hidden = true;
    state.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && typeof state.trigger.focus === 'function') {
      state.trigger.focus({ preventScroll: true });
    }
  }

  function initPopoverDocs() {
    if (popoverDocsReady) return;
    popoverDocsReady = true;
    document.addEventListener('pointerdown', function (event) {
      if (!openPopover) return;
      if (!openPopover.panel.contains(event.target) && !openPopover.trigger.contains(event.target)) {
        closePopover(false);
      }
    }, true);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && openPopover) {
        event.preventDefault();
        suppressNextDialogCancel();
        closePopover(true);
      }
    });
    document.addEventListener('focusin', function (event) {
      if (!openPopover) return;
      if (!openPopover.panel.contains(event.target) && !openPopover.trigger.contains(event.target)) {
        closePopover(false);
      }
    });
    document.addEventListener('click', function (event) {
      const closer = event.target.closest('[data-ds-popover-close]');
      if (closer && openPopover) {
        event.preventDefault();
        closePopover(true);
      }
    });
    window.addEventListener('resize', function () {
      if (openPopover) positionPopover(openPopover.trigger, openPopover.panel);
    });
    window.addEventListener('scroll', function () {
      if (openPopover) positionPopover(openPopover.trigger, openPopover.panel);
    }, true);
  }

  function initPopovers(root) {
    const scope = root || document;
    initPopoverDocs();
    scope.querySelectorAll('[data-ds-popover]').forEach(function (trigger) {
      if (trigger.__dsPopoverReady) return;
      const panel = popoverPanel(trigger);
      if (!panel) return;
      trigger.__dsPopoverReady = true;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-controls', panel.id);
      if (!trigger.hasAttribute('aria-haspopup')) trigger.setAttribute('aria-haspopup', 'dialog');
      if (!panel.hasAttribute('role')) panel.setAttribute('role', 'dialog');
      panel.hidden = true;
      trigger.addEventListener('click', function (event) {
        event.preventDefault();
        if (openPopover && openPopover.trigger === trigger) closePopover(true);
        else openPopoverPanel(trigger, panel);
      });
    });
  }

  /* Toast ------------------------------------------------------------------ */

  function toastRegion() {
    let region = document.querySelector('.ds-toast-region');
    if (!region) {
      region = document.createElement('div');
      region.className = 'ds-toast-region';
      region.id = 'ds-toast-region';
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'false');
      document.body.appendChild(region);
    }
    return region;
  }

  function toast(message, options) {
    const opts = typeof message === 'string' ? (options || {}) : (message || {});
    const text = typeof message === 'string' ? message : opts.text;
    if (!text) return null;
    const region = toastRegion();
    const node = document.createElement('div');
    node.className = 'ds-toast';
    if (opts.tone === 'danger') node.classList.add('ds-toast--danger');
    if (opts.tone === 'inverse') node.classList.add('ds-toast--inverse');
    if (opts.inline) node.classList.add('ds-toast--inline');
    node.setAttribute('role', opts.tone === 'danger' ? 'alert' : 'status');

    const body = document.createElement('span');
    body.className = 'ds-toast__text';
    body.textContent = text;
    node.appendChild(body);

    const actions = document.createElement('span');
    actions.className = 'ds-toast__actions';
    let closed = false;
    let timer = null;
    let remaining = typeof opts.duration === 'number' ? opts.duration : 5000;
    let started = 0;

    function dismiss() {
      if (closed) return;
      closed = true;
      if (timer) clearTimeout(timer);
      node.classList.add('is-leaving');
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 160);
    }

    function startTimer() {
      if (remaining <= 0) return;
      started = Date.now();
      timer = setTimeout(dismiss, remaining);
    }

    function pauseTimer() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      remaining = Math.max(0, remaining - (Date.now() - started));
    }

    function resumeTimer() {
      if (!closed) startTimer();
    }

    if (opts.action && opts.action.label) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'ds-toast__action';
      action.textContent = opts.action.label;
      action.addEventListener('click', function () {
        if (typeof opts.action.onClick === 'function') opts.action.onClick();
        dismiss();
      });
      actions.appendChild(action);
    }

    if (remaining <= 0 || opts.dismissible) {
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'ds-icon-button ds-toast__close';
      close.setAttribute('aria-label', opts.closeLabel || 'Close');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'ds-icon');
      icon.setAttribute('viewBox', '0 0 24 24');
      icon.setAttribute('fill', 'none');
      icon.setAttribute('stroke', 'currentColor');
      icon.setAttribute('stroke-width', '2');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M6 6l12 12M18 6L6 18');
      icon.appendChild(path);
      close.appendChild(icon);
      close.addEventListener('click', dismiss);
      actions.appendChild(close);
    }

    if (actions.childNodes.length) node.appendChild(actions);

    node.addEventListener('mouseenter', pauseTimer);
    node.addEventListener('mouseleave', resumeTimer);
    node.addEventListener('focusin', pauseTimer);
    node.addEventListener('focusout', function (event) {
      if (!node.contains(event.relatedTarget)) resumeTimer();
    });

    region.appendChild(node);
    startTimer();
    return { dismiss: dismiss, element: node };
  }

  function init(root) {
    initDialogs(root);
    initSwitches(root);
    initGrid(root);
    initRanges(root);
    initMeters(root);
    initTooltips(root);
    initPopovers(root);
  }

  const api = {
    initDialogs,
    initSwitches,
    initGrid,
    initRanges,
    initMeters,
    initTooltips,
    initPopovers,
    setMeter,
    toast,
    init,
  };
  global.QuietGrid = api;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { init(document); });
  } else {
    init(document);
  }
})(window);
