// Deterministic helpers for the DL/LLM mechanics lab (sampling and fixtures).
// 32-bit mulberry32 is not cryptographic; it exists only so seeded decoding
// fixtures reproduce across runs and machines.

/** @param {number} seed */
export function mulberry32(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32) {
    throw new RangeError('seed must be an integer in [0, 2**32)');
  }
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draw `count` deterministic uniform values in [0,1) from a seeded stream. */
export function uniformDraws(seed, count) {
  if (!Number.isInteger(count) || count < 0) throw new RangeError('count must be a non-negative integer');
  const rng = mulberry32(seed);
  return Array.from({ length: count }, () => rng());
}
