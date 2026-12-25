// Confusion-matrix and classification-metric reference for
// content/ai-coding-interviews.md ("Core Implementations: Split and Metrics").
//
// Conventions (kept identical in the chapter):
//   - rows = actual class, columns = predicted class
//   - yTrue and yPred must have equal length; unmatched values are never ignored
//   - nClasses must be a positive integer; labels must be integers in [0, nClasses)
//   - zero denominators (absent classes) yield 0 for precision/recall/F1
//   - macro averages over OBSERVED classes: classes present in yTrue or yPred
//     (this is scikit-learn's default label set). Classes absent from both are
//     still reported as 0 in the per-class arrays but are not averaged.
//   - weighted averages weight per-class metrics by support (row total)
//   - micro pools TP/FP/FN across classes; for single-label multiclass it equals
//     accuracy (each example has exactly one actual and one predicted label)
//   - empty input is valid only because the lengths match: it yields a zero
//     matrix and all metrics are defined as 0 (deliberate zero denominators)

/** @param {unknown} cm */
export function assertValidConfusionMatrix(cm) {
  if (!Array.isArray(cm) || cm.length === 0) {
    throw new RangeError('confusion matrix must be a non-empty square matrix');
  }
  const n = cm.length;
  for (const row of cm) {
    if (!Array.isArray(row) || row.length !== n) {
      throw new RangeError('confusion matrix must be a non-empty square matrix');
    }
    for (const count of row) {
      if (!Number.isInteger(count) || count < 0) {
        throw new RangeError('confusion matrix counts must be non-negative integers');
      }
    }
  }
}

/**
 * Build a rows=actual, columns=predicted confusion matrix.
 * @param {number[]} yTrue
 * @param {number[]} yPred
 * @param {number} nClasses
 * @returns {number[][]}
 */
export function confusionMatrix(yTrue, yPred, nClasses) {
  if (!Array.isArray(yTrue) || !Array.isArray(yPred)) {
    throw new TypeError('yTrue and yPred must be arrays');
  }
  if (!Number.isInteger(nClasses) || nClasses <= 0) {
    throw new RangeError(`nClasses must be a positive integer (got ${String(nClasses)})`);
  }
  if (yTrue.length !== yPred.length) {
    throw new RangeError(
      `yTrue and yPred must have equal length (got ${yTrue.length} and ${yPred.length})`,
    );
  }

  const cm = Array.from({ length: nClasses }, () => new Array(nClasses).fill(0));
  for (let i = 0; i < yTrue.length; i += 1) {
    const actual = yTrue[i];
    const predicted = yPred[i];
    if (!Number.isInteger(actual) || !Number.isInteger(predicted)) {
      throw new RangeError(`labels must be integers (got yTrue[${i}]=${String(actual)}, yPred[${i}]=${String(predicted)})`);
    }
    if (actual < 0 || actual >= nClasses || predicted < 0 || predicted >= nClasses) {
      throw new RangeError(
        `label out of range for nClasses=${nClasses} (got yTrue[${i}]=${actual}, yPred[${i}]=${predicted})`,
      );
    }
    cm[actual][predicted] += 1;
  }
  return cm;
}

/**
 * Per-class precision, recall, and F1. Zero denominators yield 0.
 * @param {number[][]} cm
 * @returns {{ precision: number[], recall: number[], f1: number[] }}
 */
export function precisionRecallF1(cm) {
  assertValidConfusionMatrix(cm);
  const n = cm.length;
  const precision = new Array(n).fill(0);
  const recall = new Array(n).fill(0);
  const f1 = new Array(n).fill(0);

  for (let c = 0; c < n; c += 1) {
    let tp = cm[c][c];
    let fp = 0;
    let fn = 0;
    for (let r = 0; r < n; r += 1) {
      if (r !== c) fp += cm[r][c]; // predicted c but actually r
      if (r !== c) fn += cm[c][r]; // actually c but predicted r
    }
    precision[c] = tp + fp > 0 ? tp / (tp + fp) : 0;
    recall[c] = tp + fn > 0 ? tp / (tp + fn) : 0;
    f1[c] = precision[c] + recall[c] > 0
      ? (2 * precision[c] * recall[c]) / (precision[c] + recall[c])
      : 0;
  }
  return { precision, recall, f1 };
}

/**
 * Per-class metrics plus macro, weighted, micro, and accuracy summaries.
 * @param {number[][]} cm
 */
export function summarizeMetrics(cm) {
  assertValidConfusionMatrix(cm);
  const perClass = precisionRecallF1(cm);
  const n = cm.length;
  const support = cm.map((row) => row.reduce((sum, count) => sum + count, 0));
  const predicted = Array.from({ length: n }, (_, c) => cm.reduce((sum, row) => sum + row[c], 0));
  const observed = support.map((s, c) => s > 0 || predicted[c] > 0);
  const total = support.reduce((sum, s) => sum + s, 0);
  const tp = cm.reduce((sum, row, c) => sum + row[c], 0);

  const meanObserved = (values) => {
    const present = values.filter((_, c) => observed[c]);
    return present.length > 0 ? present.reduce((sum, v) => sum + v, 0) / present.length : 0;
  };
  const supportWeighted = (values) => (
    total > 0 ? values.reduce((sum, v, c) => sum + v * support[c], 0) / total : 0
  );

  const micro = total > 0 ? tp / total : 0;
  return {
    perClass: { ...perClass, support },
    observed,
    macro: {
      precision: meanObserved(perClass.precision),
      recall: meanObserved(perClass.recall),
      f1: meanObserved(perClass.f1),
    },
    weighted: {
      precision: supportWeighted(perClass.precision),
      recall: supportWeighted(perClass.recall),
      f1: supportWeighted(perClass.f1),
    },
    micro: { precision: micro, recall: micro, f1: micro },
    accuracy: micro,
  };
}
