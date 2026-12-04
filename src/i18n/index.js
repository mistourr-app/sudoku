import en, { BRAND } from './en.js';

let dictionary = en;
let activeLocale = 'en';

/**
 * Initialise the UI dictionary. English is the only MVP locale; the signature is
 * intentionally the same as the future RU loader.
 * @param {string} locale
 */
export function initI18n(locale = 'en') {
  activeLocale = 'en';
  dictionary = en;
  return activeLocale;
}

export function getLocale() {
  return activeLocale;
}

export { BRAND };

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
 * Translate a dotted key. Missing keys return the key itself so a missing string
 * is obvious in QA instead of silently becoming an empty label.
 * @param {string} key
 * @param {Record<string, unknown>} [params]
 */
export function t(key, params = {}) {
  const value = resolve(dictionary, key);
  if (typeof value === 'string') return interpolate(value, params);
  return String(key);
}

export function hasTranslation(key) {
  return typeof resolve(dictionary, key) === 'string';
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
 * keys and parameters; all English copy stays here.
 * @param {string | undefined} sayKey
 * @param {Record<string, unknown>} [params]
 * @returns {{title: string, text: string}}
 */
export function hintCopy(sayKey, params = {}) {
  const raw = String(sayKey || '');
  const last = raw.split('.').filter(Boolean).pop() || '';
  const normal = last.toLowerCase().replace(/[^a-z]/g, '');

  if (normal === 'reveal' || normal === 'revealed') {
    return { title: t('hint.revealTitle'), text: t('hint.reveal', params) };
  }
  if (normal === 'conflict') {
    return { title: t('hint.panelTitle'), text: t('hint.conflict', params) };
  }

  const tableKey = TECHNIQUE_ALIASES[normal] || TECHNIQUE_KEYS[normal];
  const technique = tableKey ? dictionary.hint.techniques[tableKey] : null;
  if (technique) {
    return {
      title: interpolate(technique.title, params),
      text: interpolate(technique.text, params),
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

export function formatDate(epochMs, locale = 'en') {
  if (!epochMs) return '—';
  try {
    return new Intl.DateTimeFormat(locale, {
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
