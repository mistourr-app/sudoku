/**
 * Locale registry, lookup and formatting.
 *
 * English is the source locale and the fallback: a key that exists in `en` but
 * not in the active dictionary still renders English instead of a raw key.
 * Russian ships as the second full dictionary (`ru.js`).
 */

import en, { BRAND } from './en.js';
import ru from './ru.js';

export const LOCALES = Object.freeze(['en', 'ru']);
export const DEFAULT_LOCALE = 'en';

const DICTIONARIES = Object.freeze({ en, ru });

let activeLocale = DEFAULT_LOCALE;
let dictionary = DICTIONARIES[activeLocale];

/** Anything that is not a known locale falls back to English. */
export function normalizeLocale(locale) {
  return locale === 'ru' ? 'ru' : 'en';
}

/**
 * Select the UI dictionary. Safe to call more than once; switching locale does
 * not touch the game state, the caller re-renders the views afterwards.
 * @param {string} locale
 */
export function initI18n(locale = DEFAULT_LOCALE) {
  activeLocale = normalizeLocale(locale);
  dictionary = DICTIONARIES[activeLocale];
  return activeLocale;
}

export function getLocale() {
  return activeLocale;
}

export { BRAND };

/**
 * URL of the public privacy page for a locale. English stays the primary page
 * (`privacy.html`); Russian points at the translated copy (`privacy.ru.html`).
 * @param {string} [locale]
 */
export function privacyUrl(locale = activeLocale) {
  const brand = DICTIONARIES[normalizeLocale(locale)].brand;
  return (brand && brand.privacyUrl) || BRAND.privacyUrl;
}

function resolve(object, path) {
  if (!object || !path) return undefined;
  const parts = String(path).split('.');
  let cursor = object;
  for (const part of parts) {
    if (cursor == null || typeof cursor !== 'object') return undefined;
    cursor = cursor[part];
  }
  return cursor;
}

function interpolate(template, params) {
  if (!params) return template;
  return String(template).replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (match, key) => {
    const value = params[key];
    return value === undefined || value === null ? match : String(value);
  });
}

/**
 * Translate a dotted key. The active dictionary wins, English is the fallback;
 * a key missing everywhere returns itself so QA sees the gap instead of ''.
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 */
export function t(key, params = {}) {
  const value = resolve(dictionary, key);
  if (typeof value === 'string') return interpolate(value, params);
  if (activeLocale !== DEFAULT_LOCALE) {
    const fallback = resolve(DICTIONARIES[DEFAULT_LOCALE], key);
    if (typeof fallback === 'string') return interpolate(fallback, params);
  }
  return String(key);
}

/** True when `key` resolves to a string in the current (or given) locale. */
export function hasTranslation(key, locale = activeLocale) {
  return typeof resolve(DICTIONARIES[normalizeLocale(locale)], key) === 'string';
}

/**
 * Choose a plural form for `count` in the active locale.
 *
 * Russian needs three forms (1 подсказка / 2 подсказки / 5 подсказок, with the
 * 11–14 exception); English only distinguishes one/other, so `few` is unused
 * there. `{count}` and any passed params are interpolated into the chosen text.
 *
 * @param {number} count
 * @param {string} one
 * @param {string} few
 * @param {string} many
 * @param {Record<string, unknown>} [params]
 */
export function plural(count, one, few, many, params = {}) {
  const n = Math.abs(Math.trunc(Number(count) || 0));
  let chosen;
  if (activeLocale === 'ru') {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) chosen = one;
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) chosen = few;
    else chosen = many;
  } else {
    chosen = n === 1 ? one : many;
  }
  return interpolate(chosen, { count: n, ...params });
}

const TECHNIQUE_ALIASES = {
  nakedsingle: 'nakedSingle',
  hiddensingle: 'hiddenSingle',
  lockedcandidate: 'lockedCandidates',
  lockedcandidates: 'lockedCandidates',
  pointing: 'pointingPair',
  pointingpair: 'pointingPair',
  claiming: 'claiming',
  nakedpair: 'nakedPair',
  hiddenpair: 'hiddenPair',
  nakedtriple: 'nakedTriple',
  hiddentriple: 'hiddenTriple',
  xwing: 'xWing',
  xywing: 'xyWing',
  swordfish: 'swordfish',
};

const TECHNIQUE_KEYS = {
  nakedsingle: 'nakedSingle',
  hiddensingle: 'hiddenSingle',
  lockedcandidates: 'lockedCandidates',
  pointingpair: 'pointingPair',
  claiming: 'claiming',
  nakedpair: 'nakedPair',
  hiddenpair: 'hiddenPair',
  nakedtriple: 'nakedTriple',
  hiddentriple: 'hiddenTriple',
  xwing: 'xWing',
  xywing: 'xyWing',
  swordfish: 'swordfish',
};

/**
 * Turn an engine hint's sayKey into a title and body. The engine only provides
 * keys and parameters; all copy stays in the dictionaries.
 * @param {string | undefined} sayKey
 * @param {Record<string, unknown>} [params]
 * @returns {{title: string, text: string}}
 */
export function hintCopy(sayKey, params = {}) {
  const raw = String(sayKey || '');
  const last = raw.split('.').filter(Boolean).pop() || '';
  const normal = last.toLowerCase().replace(/[^a-z]/g, '');

  if (normal === 'reveal' || normal === 'revealed' || normal === 'revealselected') {
    const key = normal === 'revealselected' ? 'hint.revealSelected' : 'hint.reveal';
    return { title: t('hint.revealTitle'), text: t(key, params) };
  }
  if (normal === 'conflict') {
    return { title: t('hint.panelTitle'), text: t('hint.conflict', params) };
  }

  const tableKey = TECHNIQUE_ALIASES[normal] || TECHNIQUE_KEYS[normal];
  const technique = tableKey ? resolve(dictionary, `hint.techniques.${tableKey}`) : null;
  const fallbackTechnique = tableKey
    ? resolve(DICTIONARIES[DEFAULT_LOCALE], `hint.techniques.${tableKey}`)
    : null;
  const copy = technique || fallbackTechnique;
  if (copy) {
    return {
      title: interpolate(copy.title, params),
      text: interpolate(copy.text, params),
    };
  }

  const direct = t(raw, params);
  if (direct !== raw) return { title: t('hint.genericTitle'), text: direct };
  return { title: t('hint.genericTitle'), text: t('hint.generic', params) };
}

/**
 * mm:ss, switching to h:mm:ss after 99:59 as specified in the build contract.
 * @param {number} ms
 */
export function formatDuration(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (total >= 100 * 60) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(Math.floor(total / 60))}:${pad(seconds)}`;
}

/** Locale-aware short date; follows the active UI locale by default. */
export function formatDate(epochMs, locale = activeLocale) {
  if (!epochMs) return '—';
  try {
    return new Intl.DateTimeFormat(locale || DEFAULT_LOCALE, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs).toISOString().slice(0, 10);
  }
}

export function difficultyLabel(difficulty) {
  return t(`difficulties.${difficulty}`, {});
}
