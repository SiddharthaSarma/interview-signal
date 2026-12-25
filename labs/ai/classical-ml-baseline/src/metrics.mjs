// Classification metrics for the classical-ML baseline lab.
//
// Conventions (pinned in fixtures/eval-protocol.v1.json):
//   - labels are binary integers 0/1; class 1 is the positive class (escalation);
//   - predicted positive iff score >= threshold;
//   - precision/recall/F1/specificity use zero for zero denominators;
//   - PR-AUC is step-wise average precision (average_precision_score-style):
//       sort by score descending, group exact score ties, and add
//       (recall_i - recall_{i-1}) * precision_i whenever recall increases.
//     A constant score gives AP = prevalence; zero positives gives 0.
//   - ROC-AUC is rank-based (Mann-Whitney) with average ranks for ties; it is
//     null when either class is absent (undefined).
//   - calibration: 10 equal-width bins over [0,1]; last bin includes 1.0;
//     ECE = count-weighted mean |observed - mean predicted| over non-empty bins;
//     Brier = mean((p - y)^2).
//   - Wilson 95% intervals are reported for precision/recall as a simple
//     binomial check; the primary uncertainty method is the account-clustered
//     bootstrap in evaluate.mjs because rows are not independent.

export const DEFAULT_CALIBRATION_BINS = 10;

function assertBinaryLabels(labels, name) {
  if (!Array.isArray(labels)) throw new TypeError(`${name} must be an array`);
  for (const value of labels) {
    if (value !== 0 && value !== 1) {
      throw new RangeError(`${name} must contain only binary 0/1 integer labels (got ${JSON.stringify(value)})`);
    }
  }
}

function assertScores(scores, name = 'scores') {
  if (!Array.isArray(scores)) throw new TypeError(`${name} must be an array`);
  if (scores.length === 0) throw new RangeError(`${name} must be non-empty`);
  for (const value of scores) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError(`${name} must contain only finite numbers`);
    }
    if (value < 0 || value > 1) {
      throw new RangeError(`${name} must be probabilities/scores in [0, 1] (got ${value})`);
    }
  }
}

function assertPaired(yTrue, scores) {
  assertBinaryLabels(yTrue, 'yTrue');
  assertScores(scores, 'scores');
  if (yTrue.length !== scores.length) {
    throw new RangeError(`length mismatch: yTrue has ${yTrue.length} rows, scores has ${scores.length}`);
  }
  if (yTrue.length === 0) throw new RangeError('need at least one row');
}

function assertThreshold(threshold) {
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) {
    throw new TypeError(`threshold must be a finite number (got ${JSON.stringify(threshold)})`);
  }
}

/** Binary 0/1 confusion matrix. */
export function confusionMatrix(yTrue, yPred) {
  assertBinaryLabels(yTrue, 'yTrue');
  assertBinaryLabels(yPred, 'yPred');
  if (yTrue.length !== yPred.length) {
    throw new RangeError(`length mismatch: yTrue has ${yTrue.length} rows, yPred has ${yPred.length}`);
  }
  if (yTrue.length === 0) throw new RangeError('confusionMatrix needs at least one row');
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (let i = 0; i < yTrue.length; i += 1) {
    if (yTrue[i] === 1 && yPred[i] === 1) tp += 1;
    else if (yTrue[i] === 0 && yPred[i] === 1) fp += 1;
    else if (yTrue[i] === 1 && yPred[i] === 0) fn += 1;
    else tn += 1;
  }
  return { tp, fp, fn, tn, n: tp + fp + fn + tn };
}

/** Predict binary labels from scores at a fixed threshold (score >= threshold). */
export function predictAtThreshold(scores, threshold) {
  assertScores(scores, 'scores');
  assertThreshold(threshold);
  return scores.map((score) => (score >= threshold ? 1 : 0));
}

/** Derived binary metrics; zero denominators are reported as 0. */
export function binaryMetrics(confusion) {
  const { tp, fp, fn, tn, n } = confusion;
  if (!Number.isInteger(tp + fp + fn + tn) || n !== tp + fp + fn + tn || n <= 0) {
    throw new RangeError('confusion must be a non-empty binary confusion matrix');
  }
  const predictedPositive = tp + fp;
  const actualPositive = tp + fn;
  const precision = predictedPositive === 0 ? 0 : tp / predictedPositive;
  const recall = actualPositive === 0 ? 0 : tp / actualPositive;
  const specificity = tn + fp === 0 ? 0 : tn / (tn + fp);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  const accuracy = (tp + tn) / n;
  return {
    precision,
    recall,
    f1,
    specificity,
    accuracy,
    falsePositiveRate: fp + tn === 0 ? 0 : fp / (fp + tn),
    predictedPositive,
    predictedPositiveRate: predictedPositive / n,
    actualPositive,
    prevalence: actualPositive / n,
  };
}

/** Step-wise average precision (PR-AUC); see module header. */
export function averagePrecision(yTrue, scores) {
  assertPaired(yTrue, scores);
  const positives = yTrue.reduce((sum, value) => sum + value, 0);
  if (positives === 0) return 0;
  const order = yTrue.map((_, index) => index).sort((a, b) => {
    if (scores[a] !== scores[b]) return scores[b] - scores[a];
    return a - b; // deterministic tie order; ties are grouped below
  });
  let tp = 0;
  let fp = 0;
  let previousRecall = 0;
  let ap = 0;
  let i = 0;
  while (i < order.length) {
    const score = scores[order[i]];
    let groupTp = 0;
    let groupFp = 0;
    while (i < order.length && scores[order[i]] === score) {
      if (yTrue[order[i]] === 1) groupTp += 1;
      else groupFp += 1;
      i += 1;
    }
    tp += groupTp;
    fp += groupFp;
    if (groupTp > 0) {
      const recall = tp / positives;
      const precision = tp / (tp + fp);
      ap += (recall - previousRecall) * precision;
      previousRecall = recall;
    }
  }
  return ap;
}

/** Tie-aware ROC-AUC; returns null when either class is absent. */
export function rocAuc(yTrue, scores) {
  assertPaired(yTrue, scores);
  let positives = 0;
  let negatives = 0;
  for (const value of yTrue) {
    if (value === 1) positives += 1;
    else negatives += 1;
  }
  if (positives === 0 || negatives === 0) return null;
  // Average ranks (1-based) over ascending score order.
  const order = yTrue.map((_, index) => index).sort((a, b) => {
    if (scores[a] !== scores[b]) return scores[a] - scores[b];
    return a - b;
  });
  const ranks = new Array(order.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j < order.length && scores[order[j]] === scores[order[i]]) j += 1;
    const averageRank = (i + 1 + j) / 2; // ranks i+1 .. j average
    for (let k = i; k < j; k += 1) ranks[order[k]] = averageRank;
    i = j;
  }
  let positiveRankSum = 0;
  for (let index = 0; index < yTrue.length; index += 1) {
    if (yTrue[index] === 1) positiveRankSum += ranks[index];
  }
  return (positiveRankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

/** Brier score: mean((p - y)^2). */
export function brierScore(yTrue, scores) {
  assertPaired(yTrue, scores);
  let total = 0;
  for (let i = 0; i < yTrue.length; i += 1) total += (scores[i] - yTrue[i]) ** 2;
  return total / yTrue.length;
}

/**
 * Reliability table over equal-width probability bins. Empty bins are kept in
 * the table (count 0, null rates) for a complete reliability diagram and are
 * excluded from ECE.
 */
export function calibrationTable(yTrue, scores, bins = DEFAULT_CALIBRATION_BINS) {
  assertPaired(yTrue, scores);
  if (!Number.isInteger(bins) || bins < 1) throw new RangeError('bins must be a positive integer');
  const table = Array.from({ length: bins }, (_, index) => ({
    bin: index,
    lower: index / bins,
    upper: (index + 1) / bins,
    count: 0,
    positives: 0,
    meanPredicted: null,
    observedRate: null,
    gap: null,
  }));
  const sums = new Array(bins).fill(0);
  for (let i = 0; i < yTrue.length; i += 1) {
    const score = scores[i];
    let index = Math.min(bins - 1, Math.floor(score * bins));
    if (index < 0) index = 0;
    table[index].count += 1;
    table[index].positives += yTrue[i];
    sums[index] += score;
  }
  for (let index = 0; index < bins; index += 1) {
    const entry = table[index];
    if (entry.count > 0) {
      entry.meanPredicted = sums[index] / entry.count;
      entry.observedRate = entry.positives / entry.count;
      entry.gap = entry.observedRate - entry.meanPredicted;
    }
  }
  return table;
}

/** Expected calibration error from a calibration table. */
export function expectedCalibrationError(yTrue, scores, bins = DEFAULT_CALIBRATION_BINS) {
  const table = calibrationTable(yTrue, scores, bins);
  const n = yTrue.length;
  let ece = 0;
  for (const entry of table) {
    if (entry.count > 0) ece += (entry.count / n) * Math.abs(entry.gap);
  }
  return ece;
}

/**
 * Wilson score interval for a binomial proportion. Returns null when the
 * denominator is zero. Default z = 1.959963984540054 (95%).
 */
export function wilsonInterval(successes, total, z = 1.959963984540054) {
  if (!Number.isInteger(successes) || !Number.isInteger(total) || successes < 0 || total < 0 || successes > total) {
    throw new RangeError('Wilson interval needs integer 0 <= successes <= total');
  }
  if (total === 0) return null;
  const p = successes / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const margin = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denominator;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

/** Linear-interpolated quantile of an ascending-sorted numeric array. */
export function quantile(sorted, q) {
  if (!Array.isArray(sorted) || sorted.length === 0) throw new RangeError('quantile needs a non-empty sorted array');
  if (typeof q !== 'number' || !Number.isFinite(q) || q < 0 || q > 1) throw new RangeError('q must be in [0, 1]');
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const fraction = position - lower;
  return sorted[lower] + fraction * (sorted[upper] - sorted[lower]);
}
