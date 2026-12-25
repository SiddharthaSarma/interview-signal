// Train/validation split reference for content/ai-coding-interviews.md.
// Mirrors the Python contract:
//   - n must be an integer >= 2; valRatio must be in (0, 1)
//   - n_val = min(max(1, round(n * val_ratio)), n - 1)
//   - the returned indices partition 0..n-1 with no overlap
// Two deliberate differences from the NumPy excerpt, documented in the lab README:
//   - JS has no NumPy PCG64 stream; mulberry32 + Fisher-Yates is used instead.
//   - round-half-to-even matches Python's round() instead of JS Math.round().
//     The observable split sizes therefore match the Python formula.

import { mulberry32 } from './rng.mjs';

/** Round half to even, matching Python's round() for finite floats. */
export function roundHalfEven(value) {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (fraction > 0.5) return lower + 1;
  if (fraction < 0.5) return lower;
  return lower % 2 === 0 ? lower : lower + 1;
}

/**
 * @param {number} n total number of examples
 * @param {{ valRatio?: number, seed?: number }} [options]
 * @returns {{ trainIdx: number[], valIdx: number[] }}
 */
export function trainValSplit(n, { valRatio = 0.2, seed = 42 } = {}) {
  if (!Number.isInteger(n) || n < 2) {
    throw new RangeError('n must be an integer >= 2');
  }
  if (typeof valRatio !== 'number' || !Number.isFinite(valRatio) || valRatio <= 0 || valRatio >= 1) {
    throw new RangeError('valRatio must be in (0, 1)');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('seed must be an integer in [0, 2**32)');
  }

  const rng = mulberry32(seed);
  const indices = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  const nVal = Math.min(Math.max(1, roundHalfEven(n * valRatio)), n - 1);
  return {
    trainIdx: indices.slice(nVal),
    valIdx: indices.slice(0, nVal),
  };
}
