// Small, dependency-free deterministic PRNG for reproducible fixtures.
// mulberry32 is a 32-bit state generator: same seed -> same sequence across runs
// and platforms. It is NOT a cryptographic generator and is only used to make
// teaching fixtures deterministic.

/**
 * @param {number} seed non-negative integer, usually in [0, 2**32)
 * @returns {() => number} function returning floats in [0, 1)
 */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
