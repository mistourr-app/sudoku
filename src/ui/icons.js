/** Hand-drawn 24 px icon set. Inline SVG only, stroke 1.5, currentColor. */

const PATHS = {
  notes:
    '<path d="M4 20.5 8.2 19 19 8.2 15.8 5 5 15.8 4 20.5Z"/><path d="m13.7 7.1 3.2 3.2"/>',
  undo: '<path d="M9 7H4V2"/><path d="M4 7c2.1-3 5.2-4.3 8.6-3.4 4.1 1 6.4 4.9 5.4 9"/>',
  redo: '<path d="M15 7h5V2"/><path d="M20 7c-2.1-3-5.2-4.3-8.6-3.4-4.1 1-6.4 4.9-5.4 9"/>',
  hint:
    '<path d="M12 3v18"/><path d="M4.2 7.5l15.6 9"/><path d="M4.2 16.5l15.6-9"/>',
  erase:
    '<path d="m4.5 15.5 7-7 6.5 6.5-3.5 3.5H8l-3.5-3Z"/><path d="M8 20h12"/><path d="m9.5 10.5 6.5 6.5"/>',
  pause: '<path d="M9 5v14"/><path d="M15 5v14"/>',
  play: '<path d="M8 5.5 19 12 8 18.5Z" fill="currentColor" stroke="none"/>',
  close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
  chevronDown: '<path d="m7 10 5 5 5-5"/>',
  chevronRight: '<path d="m10 7 5 5-5 5"/>',
  arrowRight: '<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>',
  restart: '<path d="M4.6 9A8 8 0 1 1 4 14"/><path d="M4 4v5h5"/>',
  settings:
    '<path d="M4 7h16"/><path d="M4 17h16"/><path d="M9 4v6"/><path d="M15 14v6"/>',
  home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10.5V20h12v-9.5"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
};

export const ICON_NAMES = Object.keys(PATHS);

export function iconMarkup(name) {
  return PATHS[name] || PATHS.hint;
}

export function createIcon(name, { size = 20, className = 'icon' } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = iconMarkup(name);
  return svg;
}

/** The brand mark: nine points, one filled. */
export function createMark({ size = 40, className = 'wordmark-mark' } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.2');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  const points = [4, 12, 20];
  const dots = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const cx = points[col];
      const cy = points[row];
      const filled = row === 1 && col === 1;
      dots.push(
        `<circle cx="${cx}" cy="${cy}" r="1.55" ${
          filled ? 'fill="var(--ds-accent-primary)" stroke="var(--ds-accent-primary)"' : ''
        }/>`,
      );
    }
  }
  svg.innerHTML = dots.join('');
  return svg;
}

export function createElement(tag, props = {}, children = []) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') element.className = value;
    else if (key === 'text') element.textContent = value;
    else if (key === 'html') element.innerHTML = value;
    else if (key === 'dataset') Object.assign(element.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(element.style, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) element.setAttribute(key, '');
    else element.setAttribute(key, String(value));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}
