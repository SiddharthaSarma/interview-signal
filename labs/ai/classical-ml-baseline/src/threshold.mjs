// Threshold selection and cost accounting for the classical-ML baseline lab.
//
// Decision policy (frozen in fixtures/eval-protocol.v1.json):
//   - predict positive iff score >= threshold; score is the model's probability
//     of escalation;
//   - cost(threshold) = reviewCostUsd * (TP + FP) + missedEscalationCostUsd * FN;
//   - expected cost under the model's own scores:
//         reviewCostUsd * (#flagged) + missedEscalationCostUsd * sum(p_i for unflagged rows)
//     (a flagged row costs one review; an unflagged row costs missedCost with
//     probability p_i);
//   - flagging a row is therefore expected-cost reducing iff
//     p_i > reviewCostUsd / missedEscalationCostUsd. With the frozen values
//     ($6 review, $45 missed escalation) that cutoff is 6/45 = 13.33%;
//   - capacity = max(1, floor(capacityRate * n)) reviews per evaluation window;
//   - threshold selection minimizes expected cost subject to flagged <= capacity,
//     with ties preferring the higher threshold (fewer reviews). It uses only
//     scores, costs, and capacity: no labels. Model selection uses validation
//     PR-AUC; threshold selection uses expected cost and capacity.
//
// Two operating points are reported for the test split:
//   - capacity-controlled (primary): the frozen rule is re-applied to the
//     unlabeled test scores (expected-cost cutoff + capacity cap). Because
//     drift shifts the score distribution upward, a fixed cutoff chosen on
//     validation can over-run the reviewer capacity; the capacity-controlled
//     policy is the deployable one and never exceeds capacity;
//   - fixed validation threshold (drift diagnostic): the validation-selected
//     cutoff applied unchanged to test. It is not necessarily capacity-feasible
//     on test and is reported to make the drift consequence explicit.
// Neither uses test labels.

import {
  binaryMetrics,
  confusionMatrix,
  predictAtThreshold,
  averagePrecision,
  rocAuc,
} from './metrics.mjs';

export function validateCosts({ reviewCostUsd, missedEscalationCostUsd }) {
  if (typeof reviewCostUsd !== 'number' || !Number.isFinite(reviewCostUsd) || reviewCostUsd <= 0) {
    throw new RangeError('reviewCostUsd must be a positive finite number');
  }
  if (
    typeof missedEscalationCostUsd !== 'number' ||
    !Number.isFinite(missedEscalationCostUsd) ||
    missedEscalationCostUsd <= 0
  ) {
    throw new RangeError('missedEscalationCostUsd must be a positive finite number');
  }
  return { reviewCostUsd, missedEscalationCostUsd };
}

export function validateCapacityRate(capacityRate) {
  if (typeof capacityRate !== 'number' || !Number.isFinite(capacityRate) || capacityRate <= 0 || capacityRate > 1) {
    throw new RangeError('capacityRate must be in (0, 1]');
  }
  return capacityRate;
}

/** Capacity in tickets: max(1, floor(rate * n)), never more than n. */
export function capacityCount(n, capacityRate) {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError('n must be a positive integer');
  validateCapacityRate(capacityRate);
  return Math.min(n, Math.max(1, Math.floor(capacityRate * n)));
}

/** Expected cost of a confusion matrix under the frozen linear cost model. */
export function expectedCostUsd(confusion, costs) {
  const { reviewCostUsd, missedEscalationCostUsd } = validateCosts(costs);
  return reviewCostUsd * (confusion.tp + confusion.fp) + missedEscalationCostUsd * confusion.fn;
}

/**
 * Cost-optimal probability cutoff before the capacity constraint:
 * flag a row iff p > reviewCostUsd / missedEscalationCostUsd.
 */
export function costOptimalProbability(costs) {
  const { reviewCostUsd, missedEscalationCostUsd } = validateCosts(costs);
  return reviewCostUsd / missedEscalationCostUsd;
}

function validateScores(scores) {
  if (!Array.isArray(scores) || scores.length === 0) throw new RangeError('scores must be a non-empty array');
  for (const value of scores) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError('scores must be finite numbers in [0, 1]');
    }
  }
}

function validateLabels(yTrue, scores) {
  if (!Array.isArray(yTrue) || yTrue.length === 0) throw new RangeError('yTrue must be a non-empty array');
  if (!Array.isArray(scores) || scores.length !== yTrue.length) {
    throw new RangeError('scores must align with yTrue');
  }
  for (const value of yTrue) {
    if (value !== 0 && value !== 1) throw new RangeError('yTrue must be binary 0/1');
  }
  validateScores(scores);
}

/**
 * Expected cost of a threshold under the model's own scores.
 * flagged rows cost reviewCostUsd each; unflagged rows cost missedCost * p_i.
 */
export function expectedCostAtThreshold(scores, threshold, costs) {
  validateScores(scores);
  const costConfig = validateCosts(costs);
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    throw new TypeError('threshold must be a finite number');
  }
  let flagged = 0;
  let missedProbabilityMass = 0;
  for (const score of scores) {
    if (score >= threshold) flagged += 1;
    else missedProbabilityMass += score;
  }
  const expectedUsd = costConfig.reviewCostUsd * flagged + costConfig.missedEscalationCostUsd * missedProbabilityMass;
  const neverReviewUsd = costConfig.missedEscalationCostUsd * scores.reduce((sum, value) => sum + value, 0);
  return {
    threshold,
    flagged,
    flaggedRate: flagged / scores.length,
    missedProbabilityMass,
    expectedUsd,
    neverReviewExpectedUsd: neverReviewUsd,
    expectedSavingsVsNeverReviewUsd: neverReviewUsd - expectedUsd,
  };
}

/**
 * Evaluate one fixed threshold on labelled data: actual confusion matrix,
 * binary metrics, actual cost, and the expected cost implied by the scores.
 */
export function evaluateThreshold(yTrue, scores, threshold, costs) {
  validateLabels(yTrue, scores);
  const costConfig = validateCosts(costs);
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    throw new TypeError('threshold must be a finite number');
  }
  const predictions = predictAtThreshold(scores, threshold);
  const confusion = confusionMatrix(yTrue, predictions);
  const metrics = binaryMetrics(confusion);
  const n = yTrue.length;
  const actualPositive = confusion.tp + confusion.fn;
  const actualUsd = expectedCostUsd(confusion, costConfig);
  const neverReviewUsd = costConfig.missedEscalationCostUsd * actualPositive;
  const alwaysReviewUsd = costConfig.reviewCostUsd * n;
  const expected = expectedCostAtThreshold(scores, threshold, costConfig);
  return {
    threshold,
    confusion,
    metrics,
    cost: {
      reviewCostUsd: costConfig.reviewCostUsd,
      missedEscalationCostUsd: costConfig.missedEscalationCostUsd,
      totalUsd: actualUsd,
      costPerRowUsd: actualUsd / n,
      neverReviewUsd,
      alwaysReviewUsd,
      savingsVsNeverReviewUsd: neverReviewUsd - actualUsd,
      savingsVsAlwaysReviewUsd: alwaysReviewUsd - actualUsd,
      formula: 'reviewCostUsd * (TP + FP) + missedEscalationCostUsd * FN',
      expectedUsd: expected.expectedUsd,
      expectedNeverReviewUsd: expected.neverReviewExpectedUsd,
      expectedSavingsVsNeverReviewUsd: expected.expectedSavingsVsNeverReviewUsd,
      expectedFormula: 'reviewCostUsd * flagged + missedEscalationCostUsd * sum(score for unflagged rows)',
    },
  };
}

function candidateThresholds(scores) {
  const unique = [...new Set(scores)].sort((a, b) => a - b);
  return [...unique, unique[unique.length - 1] + 1]; // last candidate flags nobody
}

function summarizeCandidate(scores, threshold, costs, capacity) {
  const expected = expectedCostAtThreshold(scores, threshold, costs);
  return {
    ...expected,
    capacity,
    withinCapacity: expected.flagged <= capacity,
    savingsVsNeverReviewExpectedUsd: expected.neverReviewExpectedUsd - expected.expectedUsd,
  };
}

/**
 * Select an operating threshold from SCORES ONLY (no labels), minimizing
 * expected cost under the model's scores subject to capacity.
 *
 * @param {number[]} scores model scores in [0,1]
 * @param {object} options
 * @param {number} options.capacityRate fraction of rows reviewers can inspect
 * @param {number} options.reviewCostUsd
 * @param {number} options.missedEscalationCostUsd
 */
export function selectThreshold(scores, { capacityRate, reviewCostUsd, missedEscalationCostUsd }) {
  validateScores(scores);
  const costs = validateCosts({ reviewCostUsd, missedEscalationCostUsd });
  const n = scores.length;
  const capacity = capacityCount(n, capacityRate);
  const candidates = candidateThresholds(scores).map((threshold) => summarizeCandidate(scores, threshold, costs, capacity));

  const better = (candidate, current) => {
    if (current === null) return true;
    if (candidate.expectedUsd < current.expectedUsd - 1e-9) return true;
    if (Math.abs(candidate.expectedUsd - current.expectedUsd) <= 1e-9) {
      return candidate.threshold > current.threshold; // ties: fewer reviews
    }
    return false;
  };

  let unconstrained = null;
  let constrained = null;
  for (const candidate of candidates) {
    if (better(candidate, unconstrained)) unconstrained = candidate;
    if (candidate.withinCapacity && better(candidate, constrained)) constrained = candidate;
  }
  if (constrained === null) {
    // Only possible if capacity is 0, which capacityCount prevents.
    throw new Error('no capacity-feasible threshold candidate');
  }

  const neverReviewExpectedUsd = costs.missedEscalationCostUsd * scores.reduce((sum, value) => sum + value, 0);
  const alwaysReviewExpectedUsd = costs.reviewCostUsd * n;
  const compact = (candidate) => ({
    threshold: candidate.threshold,
    flagged: candidate.flagged,
    flaggedRate: candidate.flaggedRate,
    withinCapacity: candidate.withinCapacity,
    expectedUsd: candidate.expectedUsd,
    expectedSavingsVsNeverReviewUsd: candidate.savingsVsNeverReviewExpectedUsd,
  });

  return {
    n,
    capacityRate,
    capacityCount: capacity,
    decisionRule: 'predict positive iff score >= threshold; minimize expected cost subject to flagged <= capacity; ties prefer higher threshold',
    expectedCostModel: 'reviewCostUsd * flagged + missedEscalationCostUsd * sum(score for unflagged rows)',
    costOptimalProbability: costOptimalProbability(costs),
    capacityBinds: unconstrained.flagged > capacity,
    selected: compact(constrained),
    unconstrained: compact({ ...unconstrained, withinCapacity: unconstrained.flagged <= capacity }),
    referenceExpectedCosts: {
      neverReviewUsd: neverReviewExpectedUsd,
      alwaysReviewUsd: alwaysReviewExpectedUsd,
    },
    // Candidate table is kept for tests/diagnostics but not included in reports.
    candidates: candidates.map((candidate) => ({
      threshold: candidate.threshold,
      flagged: candidate.flagged,
      withinCapacity: candidate.withinCapacity,
      expectedUsd: candidate.expectedUsd,
    })),
  };
}

/**
 * Oracle upper bound at the capacity budget: with a perfect ranking, flag up to
 * `capacity` true positives and no false positives. It is a ceiling for what
 * any ranking policy can achieve under the same capacity and costs, not a
 * deployable baseline.
 */
export function oracleAtCapacity(yTrue, { capacityRate, reviewCostUsd, missedEscalationCostUsd }) {
  if (!Array.isArray(yTrue) || yTrue.length === 0) throw new RangeError('yTrue must be non-empty');
  for (const value of yTrue) {
    if (value !== 0 && value !== 1) throw new RangeError('yTrue must be binary 0/1');
  }
  const costs = validateCosts({ reviewCostUsd, missedEscalationCostUsd });
  const n = yTrue.length;
  const capacity = capacityCount(n, capacityRate);
  const positives = yTrue.reduce((sum, value) => sum + value, 0);
  const tp = Math.min(capacity, positives);
  const fn = positives - tp;
  const fp = 0;
  const tn = n - positives;
  const confusion = { tp, fp, fn, tn, n };
  const metrics = binaryMetrics(confusion);
  const totalUsd = expectedCostUsd(confusion, costs);
  return {
    note: 'Oracle ceiling: perfect ranking, same capacity budget and review/missed costs; not deployable.',
    capacity,
    confusion,
    metrics,
    costUsd: totalUsd,
    savingsVsNeverReviewUsd: costs.missedEscalationCostUsd * positives - totalUsd,
  };
}

/** Quick score-only diagnostics used by tests/diagnostics. */
export function scoreAucs(yTrue, scores) {
  return { prAuc: averagePrecision(yTrue, scores), rocAuc: rocAuc(yTrue, scores) };
}
