// Deterministic pseudo-random draws for the multi-agent coordination lab.
//
// No Math.random, no clocks, and no shared PRNG state: a draw is a pure function of
// (seed, labels...). That gives three properties the experiment relies on:
//   1. Reproducibility: the same seed and labels always yield the same number in [0, 1).
//   2. Common random numbers: different scenarios can reuse the same draw stream for a
//      given (task, field, stage), so differences come from model parameters rather
//      than from luck.
//   3. No ordering sensitivity: drawing an extra value for one field cannot shift the
//      values drawn for another field.

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a 32-bit hash of a string, returned as an unsigned integer. */
export function fnv1a32(text) {
  if (typeof text !== 'string') throw new TypeError('fnv1a32 expects a string');
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

/** One mulberry32 step from a 32-bit state, returning a number in [0, 1). */
export function mulberry32Step(state) {
  let t = (state + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Pure deterministic uniform draw in [0, 1) keyed by a seed and string labels.
 * @param {string|number} seed
 * @param {...(string|number)} labels
 */
export function draw(seed, ...labels) {
  const key = [String(seed), ...labels.map((label) => String(label))].join('|');
  return mulberry32Step(fnv1a32(key));
}
