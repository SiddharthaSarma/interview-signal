// Held-out evaluation and clustered uncertainty for the classical-ML lab.
//
// Point estimates are computed on the full split. Uncertainty uses an
// account-clustered bootstrap: the test accounts are resampled with replacement
// (all rows of a resampled account travel together), the frozen threshold and
// model are reused, and metrics are recomputed on each resample. Resampling
// accounts rather than rows respects the within-account correlation that the
// synthetic dataset deliberately contains. The interval is the 95% percentile
// interval over `resamples` deterministic draws.
//
// Wilson intervals for precision/recall are also reported as a simple
// binomial sanity check; they are narrower than the cluster bootstrap when
// accounts are correlated and should NOT be used as the primary interval.

import {
  averagePrecision,
  binaryMetrics,
  brierScore,
  calibrationTable,
  confusionMatrix,
  expectedCalibrationError,
  predictAtThreshold,
  rocAuc,
  wilsonInterval,
  quantile,
} from './metrics.mjs';
import { evaluateThreshold } from './threshold.mjs';
import { mulberry32 } from './rng.mjs';

function validatePolicyInputs(yTrue, scores, groups) {
  if (!Array.isArray(yTrue) || yTrue.length === 0) throw new RangeError('yTrue must be a non-empty array');
  if (!Array.isArray(scores) || scores.length !== yTrue.length) throw new RangeError('scores must align with yTrue');
  for (const value of yTrue) {
    if (value !== 0 && value !== 1) throw new RangeError('yTrue must be binary 0/1');
  }
  for (const value of scores) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError('scores must be finite numbers in [0, 1]');
    }
  }
  if (groups !== null && groups !== undefined) {
    if (!Array.isArray(groups) || groups.length !== yTrue.length) throw new RangeError('groups must align with yTrue');
    for (const group of groups) {
      if (typeof group !== 'string' || group.length === 0) throw new RangeError('groups must be non-empty strings');
    }
  }
}

function pointSummary(yTrue, scores, threshold, costs, bins) {
  const predictions = predictAtThreshold(scores, threshold);
  const confusion = confusionMatrix(yTrue, predictions);
  const operatingMetrics = binaryMetrics(confusion);
  const cost = evaluateThreshold(yTrue, scores, threshold, costs).cost;
  let scoreSum = 0;
  for (const value of scores) scoreSum += value;
  const positives = yTrue.reduce((sum, value) => sum + value, 0);
  return {
    prAuc: averagePrecision(yTrue, scores),
    rocAuc: rocAuc(yTrue, scores),
    prevalence: positives / yTrue.length,
    meanScore: scoreSum / yTrue.length,
    point: {
      prAuc: averagePrecision(yTrue, scores),
      precision: operatingMetrics.precision,
      recall: operatingMetrics.recall,
      f1: operatingMetrics.f1,
      brier: brierScore(yTrue, scores),
      ece: expectedCalibrationError(yTrue, scores, bins),
      costUsd: cost.totalUsd,
    },
  };
}

/**
 * Evaluate a fixed operating point on one split.
 *
 * @param {object} args
 * @param {number[]} args.yTrue binary labels
 * @param {number[]} args.scores model scores in [0,1]
 * @param {number} args.threshold frozen threshold (predict positive iff >=)
 * @param {object} args.costs { reviewCostUsd, missedEscalationCostUsd }
 * @param {string[]|null} [args.groups] aligned account ids for cluster bootstrap
 * @param {object|null} [args.bootstrap] { resamples, seed, ciLevel? }
 * @param {number} [args.bins] calibration bin count
 */
export function evaluatePolicy({
  yTrue,
  scores,
  threshold,
  costs,
  groups = null,
  bootstrap = null,
  bins = 10,
}) {
  validatePolicyInputs(yTrue, scores, groups);
  if (!Number.isInteger(bins) || bins < 1) throw new RangeError('bins must be a positive integer');
  const predictions = predictAtThreshold(scores, threshold);
  const confusion = confusionMatrix(yTrue, predictions);
  const metrics = binaryMetrics(confusion);
  const cost = evaluateThreshold(yTrue, scores, threshold, costs).cost;
  const calibrationBins = calibrationTable(yTrue, scores, bins);
  const positives = yTrue.reduce((sum, value) => sum + value, 0);
  let scoreSum = 0;
  for (const value of scores) scoreSum += value;

  const wilson = {
    precision: wilsonInterval(confusion.tp, confusion.tp + confusion.fp),
    recall: wilsonInterval(confusion.tp, confusion.tp + confusion.fn),
  };

  let uncertainty = null;
  if (bootstrap !== null) {
    if (!groups) throw new RangeError('cluster bootstrap needs aligned group ids');
    if (!Number.isInteger(bootstrap.resamples) || bootstrap.resamples < 1) {
      throw new RangeError('bootstrap.resamples must be a positive integer');
    }
    uncertainty = clusterBootstrap({
      yTrue,
      scores,
      groups,
      threshold,
      costs,
      resamples: bootstrap.resamples,
      seed: bootstrap.seed,
      bins,
    });
    uncertainty.wilson95 = wilson;
  }

  return {
    threshold,
    prAuc: averagePrecision(yTrue, scores),
    rocAuc: rocAuc(yTrue, scores),
    prevalence: positives / yTrue.length,
    meanScore: scoreSum / yTrue.length,
    confusion,
    metrics,
    cost,
    calibration: {
      ece: expectedCalibrationError(yTrue, scores, bins),
      brier: brierScore(yTrue, scores),
      bins: calibrationBins,
    },
    uncertainty,
  };
}

function percentileInterval(values, level = 0.95) {
  const clean = values.filter((value) => value !== null && value !== undefined && Number.isFinite(value));
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  const alpha = (1 - level) / 2;
  return [quantile(sorted, alpha), quantile(sorted, 1 - alpha)];
}

/**
 * Account-clustered bootstrap. Resamples unique groups with replacement from a
 * deterministic PRNG stream; reused threshold/costs; no model refitting.
 */
export function clusterBootstrap({ yTrue, scores, groups, threshold, costs, resamples, seed, bins = 10 }) {
  if (!Array.isArray(groups) || !Array.isArray(yTrue) || groups.length !== yTrue.length) {
    throw new RangeError('groups must align with yTrue');
  }
  if (!Number.isInteger(resamples) || resamples < 1) throw new RangeError('resamples must be a positive integer');
  if (!Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32) throw new RangeError('seed must be in [0, 2**32)');
  validatePolicyInputs(yTrue, scores, groups);
  const groupIndex = new Map();
  for (let i = 0; i < groups.length; i += 1) {
    if (!groupIndex.has(groups[i])) groupIndex.set(groups[i], []);
    groupIndex.get(groups[i]).push(i);
  }
  const groupIds = [...groupIndex.keys()].sort();
  const rng = mulberry32(seed);
  const collected = {
    prAuc: [],
    precision: [],
    recall: [],
    f1: [],
    brier: [],
    ece: [],
    costUsd: [],
  };
  let degenerate = 0;

  for (let b = 0; b < resamples; b += 1) {
    const rows = [];
    for (let g = 0; g < groupIds.length; g += 1) {
      const chosen = groupIds[Math.floor(rng() * groupIds.length)];
      for (const index of groupIndex.get(chosen)) rows.push(index);
    }
    const y = rows.map((index) => yTrue[index]);
    const s = rows.map((index) => scores[index]);
    const positives = y.reduce((sum, value) => sum + value, 0);
    const negatives = y.length - positives;
    if (positives === 0 || negatives === 0) degenerate += 1;
    if (positives === 0) {
      collected.prAuc.push(0);
      collected.precision.push(0);
      collected.recall.push(0);
      collected.f1.push(0);
      collected.brier.push(brierScore(y, s));
      collected.ece.push(expectedCalibrationError(y, s, bins));
    } else {
      const point = pointSummary(y, s, threshold, costs, bins);
      collected.prAuc.push(point.point.prAuc);
      collected.precision.push(point.point.precision);
      collected.recall.push(point.point.recall);
      collected.f1.push(point.point.f1);
      collected.brier.push(point.point.brier);
      collected.ece.push(point.point.ece);
    }
    collected.costUsd.push(evaluateThreshold(y, s, threshold, costs).cost.totalUsd);
  }

  const ci95 = {};
  for (const key of Object.keys(collected)) ci95[key] = percentileInterval(collected[key]);
  return {
    method: 'account-clustered bootstrap (resample accounts with replacement; keep all rows of each account)',
    unit: 'account_id',
    resamples,
    seed,
    groups: groupIds.length,
    degenerateResamples: degenerate,
    ci95,
    note: 'Reuses frozen threshold and costs; no model refitting. Percentile interval; degenerate resamples with no positives contribute zero AP/recall and zero-denominator precision.',
  };
}
