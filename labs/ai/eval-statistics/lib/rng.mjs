// Tiny deterministic PRNG helpers for the LP-03 lab (Node built-ins only).
// No crypto, no Math.random: every number in the fixture and every bootstrap
// resample is reproducible from the seeds declared in the fixture/generator.

/** Mulberry32: 32-bit seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draw an integer in [0, n) from a seeded PRNG stream. */
export function randomInt(rng, n) {
  return Math.floor(rng() * n);
}

/**
 * Pick one value from `entries` = [[value, weight], ...].
 * Weights need not sum to 1; they must be non-negative and not all zero.
 */
export function weightedChoice(rng, entries) {
  const total = entries.reduce((acc, [, weight]) => acc + weight, 0);
  if (!(total > 0)) throw new Error('weightedChoice requires a positive total weight');
  let r = rng() * total;
  for (const [value, weight] of entries) {
    r -= weight;
    if (r < 0) return value;
  }
  return entries[entries.length - 1][0];
}

/** Return a shuffled copy (Fisher-Yates) using the supplied PRNG stream. */
export function shuffled(rng, values) {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Build one repeated-sample sequence: `count` slots with exactly `passes`
 * ones, placed in a seeded random order. Fixed counts keep the synthetic
 * fixture's aggregate pass@1 exactly controllable; the seeds make the order
 * (and therefore item-level bootstrap variability) deterministic.
 */
export function samplePasses(rng, passes, count) {
  if (!Number.isInteger(passes) || passes < 0 || passes > count) {
    throw new RangeError(`passes must be an integer in [0, ${count}]`);
  }
  return shuffled(rng, [...Array(count - passes).fill(0), ...Array(passes).fill(1)]);
}
