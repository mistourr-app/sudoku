/**
 * Deterministic PRNG helpers for puzzle generation and tests.
 * No Math.random() is used anywhere in the engine.
 */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text) {
  const source = String(text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function nextInt(rng, n) {
  if (!Number.isInteger(n) || n <= 0) {
    throw new RangeError('nextInt requires a positive integer bound');
  }
  const value = Math.floor(rng() * n);
  return value < 0 ? 0 : value >= n ? n - 1 : value;
}

export function shuffle(rng, array) {
  const result = Array.from(array);
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = nextInt(rng, i + 1);
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}
