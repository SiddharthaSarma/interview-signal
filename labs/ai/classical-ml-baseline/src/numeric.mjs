// Stable scalar numerics shared by the baseline models.

/** Numerically stable logistic sigmoid. */
export function sigmoid(z) {
  if (typeof z !== 'number' || Number.isNaN(z)) throw new TypeError('sigmoid needs a number');
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

/** Logit of a probability in (0, 1); clamps tiny/huge probabilities away from 0 and 1. */
export function logit(p, epsilon = 1e-6) {
  if (typeof p !== 'number' || !Number.isFinite(p)) throw new TypeError('logit needs a finite probability');
  const clipped = Math.min(1 - epsilon, Math.max(epsilon, p));
  return Math.log(clipped / (1 - clipped));
}

/** Stable binary log loss (mean) with probability clipping against log(0). */
export function binaryLogLoss(yTrue, scores, epsilon = 1e-12) {
  if (yTrue.length !== scores.length || yTrue.length === 0) {
    throw new RangeError('yTrue and scores must be non-empty and aligned');
  }
  let total = 0;
  for (let i = 0; i < yTrue.length; i += 1) {
    const p = Math.min(1 - epsilon, Math.max(epsilon, scores[i]));
    total += yTrue[i] === 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return total / yTrue.length;
}

/** Clamp a value into an inclusive range. */
export function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}
