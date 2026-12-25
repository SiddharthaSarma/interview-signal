// Deterministic statistics helpers for the LP-03 lab. Node built-ins only.
// Every estimator is documented where it is defined; all randomness comes from
// mulberry32 streams seeded by the caller.

import { mulberry32, randomInt } from './rng.mjs';

export const Z_95 = 1.96;
export const DEFAULT_RESAMPLES = 2000;
export const DEFAULT_ALPHA = 0.05;

export function sum(values) {
  return values.reduce((acc, value) => acc + value, 0);
}

export function mean(values) {
  if (values.length === 0) throw new RangeError('mean of an empty array is undefined');
  return sum(values) / values.length;
}

export function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Nearest-rank percentile: rank = ceil(p/100 * n), 1-based (returns an observed value). */
export function nearestRankPercentile(values, p) {
  if (values.length === 0) throw new RangeError('percentile of an empty array is undefined');
  if (!(p > 0 && p <= 100)) throw new RangeError('p must be in (0, 100]');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)];
}

/**
 * Linear-interpolation quantile on a sample: position = (n - 1) * q.
 * Used for percentile bootstrap intervals at q = alpha/2 and 1 - alpha/2.
 */
export function quantile(values, q) {
  if (values.length === 0) throw new RangeError('quantile of an empty array is undefined');
  if (q < 0 || q > 1) throw new RangeError('q must be in [0, 1]');
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Wilson score interval for a single binomial proportion.
 * This is a legitimate independent-sample interval for one arm; the lab uses it
 * as the naive comparator when the observation unit is a repeated sample rather
 * than an item or tenant.
 */
export function wilsonInterval(k, n, z = Z_95) {
  if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) {
    throw new RangeError('wilsonInterval expects integers with 0 <= k <= n and n > 0');
  }
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const halfWidth = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, center - halfWidth), Math.min(1, center + halfWidth)];
}

/**
 * Naive two-proportion difference interval (B - A): unpooled Wald, z = 1.96.
 * Treats every sample as an independent Bernoulli draw. It ignores repeated
 * samples on the same item, the A/B pairing, and tenant clustering. Shown in
 * the lab as the wrong-method comparator, never as the release basis.
 */
export function naiveIndependentDiffCI({ kB, nB, kA, nA, z = Z_95 }) {
  for (const [label, k, n] of [
    ['kB', kB, nB],
    ['kA', kA, nA],
  ]) {
    if (!Number.isInteger(k) || !Number.isInteger(n) || n <= 0 || k < 0 || k > n) {
      throw new RangeError(`naiveIndependentDiffCI: invalid ${label}/n`);
    }
  }
  const pB = kB / nB;
  const pA = kA / nA;
  const estimate = pB - pA;
  const se = Math.sqrt((pB * (1 - pB)) / nB + (pA * (1 - pA)) / nA);
  return { estimate, ci: [estimate - z * se, estimate + z * se], se, z };
}

function percentileInterval(stats, alpha) {
  const sorted = [...stats].sort((a, b) => a - b);
  return [quantile(sorted, alpha / 2), quantile(sorted, 1 - alpha / 2)];
}

/**
 * Paired item bootstrap: resample items with replacement and apply `metric` to
 * the resampled items. The metric may be an absolute pass rate or a paired
 * difference; pairing is preserved because both arms of an item move together.
 * Clusters/tenants are NOT respected here (items are treated as iid).
 */
export function pairedBootstrap(items, metric, { resamples = DEFAULT_RESAMPLES, seed = 1, alpha = DEFAULT_ALPHA } = {}) {
  if (items.length === 0) throw new RangeError('pairedBootstrap requires at least one item');
  if (!Number.isInteger(resamples) || resamples < 1) throw new RangeError('resamples must be a positive integer');
  const rng = mulberry32(seed);
  const n = items.length;
  const values = new Array(n);
  for (let b = 0; b < resamples; b += 1) {
    let total = 0;
    for (let i = 0; i < n; i += 1) {
      const picked = items[randomInt(rng, n)];
      total += metric(picked);
    }
    values[b] = total / n;
  }
  return {
    estimate: mean(items.map(metric)),
    ci: percentileInterval(values, alpha),
    method: 'paired item bootstrap (percentile, items resampled with replacement)',
    resamples,
    seed,
    alpha,
  };
}

/**
 * Tenant-cluster bootstrap: resample tenant clusters with replacement, keeping
 * every item of a sampled tenant. The statistic is the item-weighted mean of
 * `metric` over the resampled items. With only a few tenants the bootstrap
 * distribution is coarse/discrete; that limitation is reported, not hidden.
 */
export function clusterBootstrap(items, { clusterKey = 'tenant', metric, resamples = DEFAULT_RESAMPLES, seed = 1, alpha = DEFAULT_ALPHA } = {}) {
  if (items.length === 0) throw new RangeError('clusterBootstrap requires at least one item');
  if (typeof metric !== 'function') throw new TypeError('clusterBootstrap requires a metric function');
  if (!Number.isInteger(resamples) || resamples < 1) throw new RangeError('resamples must be a positive integer');
  const groups = new Map();
  for (const item of items) {
    const key = item[clusterKey];
    if (key === undefined) throw new TypeError(`clusterBootstrap: item is missing cluster key "${clusterKey}"`);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  // Sort cluster ids so resampling order never depends on insertion order.
  const clusterIds = [...groups.keys()].sort();
  const clusters = clusterIds.map((id) => groups.get(id));
  const rng = mulberry32(seed);
  const values = new Array(resamples);
  for (let b = 0; b < resamples; b += 1) {
    let total = 0;
    let count = 0;
    for (let c = 0; c < clusters.length; c += 1) {
      const picked = clusters[randomInt(rng, clusters.length)];
      for (const item of picked) {
        total += metric(item);
        count += 1;
      }
    }
    values[b] = total / count;
  }
  return {
    estimate: mean(items.map(metric)),
    ci: percentileInterval(values, alpha),
    method: 'tenant-cluster bootstrap (percentile, clusters resampled with replacement)',
    clusters: clusterIds.length,
    clusterIds,
    resamples,
    seed,
    alpha,
  };
}

/**
 * Cohen's kappa from a 2x2 confusion matrix relative to the human reference.
 * tp/fp/fn/tn are counts; "positive" means pass.
 * Returns 1 when agreement is perfect and chance agreement is also 1
 * (degenerate single-class case); callers should read kappa alongside base rates.
 */
export function cohenKappa({ tp, fp, fn, tn }) {
  const n = tp + fp + fn + tn;
  if (n <= 0) throw new RangeError('cohenKappa requires a non-empty confusion matrix');
  const observed = (tp + tn) / n;
  const pe =
    ((tp + fp) / n) * ((tp + fn) / n) + ((fn + tn) / n) * ((fp + tn) / n);
  if (1 - pe < 1e-12) return 1;
  return (observed - pe) / (1 - pe);
}

/** Build a confusion matrix from {judge, human} boolean pairs. */
export function confusionMatrix(pairs) {
  const matrix = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (const pair of pairs) {
    const judge = Boolean(pair.judge);
    const human = Boolean(pair.human);
    if (judge && human) matrix.tp += 1;
    else if (judge && !human) matrix.fp += 1;
    else if (!judge && human) matrix.fn += 1;
    else matrix.tn += 1;
  }
  return matrix;
}

/**
 * Agreement/bias summary for one judge against the human reference.
 * - accuracy: raw agreement (can look high when one class dominates);
 * - kappa: chance-corrected agreement;
 * - leniency: judge pass rate minus human pass rate (positive = over-passes).
 */
export function agreementSummary(pairs) {
  const confusion = confusionMatrix(pairs);
  const n = pairs.length;
  const { tp, fp, fn, tn } = confusion;
  const accuracy = (tp + tn) / n;
  const judgePassRate = (tp + fp) / n;
  const humanPassRate = (tp + fn) / n;
  return {
    n,
    confusion,
    accuracy,
    kappa: cohenKappa(confusion),
    judgePassRate,
    humanPassRate,
    leniency: judgePassRate - humanPassRate,
  };
}
