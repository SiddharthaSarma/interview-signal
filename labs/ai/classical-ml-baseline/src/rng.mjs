// Deterministic pseudo-random helpers for the classical-ML baseline lab.
//
// 32-bit mulberry32 PRNG. It is NOT cryptographic and is used only to make the
// synthetic dataset, the random-ranking baseline, and the cluster bootstrap
// reproducible across runs and machines. All seeds are integers in
// [0, 2**32).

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

/**
 * Draw standard normal variates from a uniform generator using the
 * Box-Muller transform (one pair per two uniforms). Deterministic given the
 * injected uniform generator; clamps u1 away from zero.
 *
 * @param {() => number} nextUniform
 * @param {number} count
 * @returns {number[]}
 */
export function standardNormals(nextUniform, count) {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('count must be a non-negative integer');
  }
  const out = [];
  while (out.length < count) {
    const u1 = Math.max(nextUniform(), Number.EPSILON);
    const u2 = nextUniform();
    const radius = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    out.push(radius * Math.cos(theta));
    if (out.length < count) out.push(radius * Math.sin(theta));
  }
  return out;
}

/**
 * Fisher-Yates shuffle that returns a new array (does not mutate the input).
 *
 * @template T
 * @param {T[]} items
 * @param {() => number} nextUniform
 * @returns {T[]}
 */
export function shuffle(items, nextUniform) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextUniform() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
