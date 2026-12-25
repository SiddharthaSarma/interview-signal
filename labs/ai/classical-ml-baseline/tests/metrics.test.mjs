import test from 'node:test';
import assert from 'node:assert/strict';
import {
  confusionMatrix,
  predictAtThreshold,
  binaryMetrics,
  averagePrecision,
  rocAuc,
  brierScore,
  calibrationTable,
  expectedCalibrationError,
  wilsonInterval,
  quantile,
} from '../src/metrics.mjs';
import { close } from './helpers.mjs';

test('confusionMatrix counts TP/FP/FN/TN with rows=actual, columns=predicted', () => {
  const conf = confusionMatrix([1, 1, 0, 0, 1], [1, 0, 0, 0, 1]);
  assert.deepEqual(conf, { tp: 2, fp: 0, fn: 1, tn: 2, n: 5 });
  const conf2 = confusionMatrix([0, 0, 1, 1], [1, 0, 1, 1]);
  assert.deepEqual(conf2, { tp: 2, fp: 1, fn: 0, tn: 1, n: 4 });
});

test('confusionMatrix and predictAtThreshold validate inputs and use score >= threshold', () => {
  assert.throws(() => confusionMatrix([1, 0], [1]), /length mismatch/);
  assert.throws(() => confusionMatrix([], []), /at least one row/);
  assert.throws(() => confusionMatrix([2, 0], [1, 0]), /binary 0\/1/);
  assert.throws(() => confusionMatrix([1, 0], [1, -1]), /binary 0\/1/);
  assert.throws(() => confusionMatrix('10', [1]), /must be an array/);
  // Equal to threshold counts as positive.
  assert.deepEqual(predictAtThreshold([0.9, 0.5, 0.49, 0.1], 0.5), [1, 1, 0, 0]);
  assert.throws(() => predictAtThreshold([0.5], NaN), /finite number/);
  assert.throws(() => predictAtThreshold([1.2], 0.5), /\[0, 1\]/);
  assert.throws(() => predictAtThreshold([], 0.5), /non-empty/);
});

test('binaryMetrics computes P/R/F1/specificity/accuracy with zero-denominator rules', () => {
  const metrics = binaryMetrics({ tp: 2, fp: 1, fn: 1, tn: 2, n: 6 });
  close(metrics.precision, 2 / 3, 1e-12);
  close(metrics.recall, 2 / 3, 1e-12);
  close(metrics.f1, 2 / 3, 1e-12);
  close(metrics.specificity, 2 / 3, 1e-12);
  close(metrics.accuracy, 4 / 6, 1e-12);
  close(metrics.falsePositiveRate, 1 / 3, 1e-12);
  assert.equal(metrics.predictedPositive, 3);
  close(metrics.predictedPositiveRate, 0.5, 1e-12);
  assert.equal(metrics.actualPositive, 3);
  close(metrics.prevalence, 0.5, 1e-12);

  // Predicts nobody: precision and recall are 0; specificity/accuracy are defined.
  const noFlags = binaryMetrics({ tp: 0, fp: 0, fn: 4, tn: 6, n: 10 });
  assert.equal(noFlags.precision, 0);
  assert.equal(noFlags.recall, 0);
  assert.equal(noFlags.f1, 0);
  assert.equal(noFlags.specificity, 1);
  close(noFlags.accuracy, 0.6, 1e-12);
  assert.equal(noFlags.falsePositiveRate, 0);

  // Everything flagged: specificity has a zero denominator -> 0, FPR 1.
  const allFlags = binaryMetrics({ tp: 4, fp: 6, fn: 0, tn: 0, n: 10 });
  assert.equal(allFlags.precision, 0.4);
  assert.equal(allFlags.recall, 1);
  assert.equal(allFlags.specificity, 0);
  assert.equal(allFlags.falsePositiveRate, 1);
  assert.equal(allFlags.f1, 2 * 0.4 * 1 / (1.4));

  // Actual all negative: recall has a zero denominator -> 0; accuracy defined.
  const noPositives = binaryMetrics({ tp: 0, fp: 1, fn: 0, tn: 4, n: 5 });
  assert.equal(noPositives.recall, 0);
  assert.equal(noPositives.f1, 0);
  assert.equal(noPositives.precision, 0);
  assert.throws(() => binaryMetrics({ tp: 0, fp: 0, fn: 0, tn: 0, n: 0 }), /non-empty/);
});

test('averagePrecision matches hand-computed step-wise PR-AUC cases', () => {
  // Perfect ranking.
  assert.equal(averagePrecision([1, 1, 0, 0], [0.9, 0.8, 0.7, 0.6]), 1);
  // Hand-worked: positives at 0.9 and 0.7, negatives at 0.8 and 0.6.
  // 0.9: P=1,R=.5 -> +.5; 0.8: delta R=0; 0.7: P=2/3,R=1 -> +.5*2/3 = .3333 -> 5/6.
  close(averagePrecision([1, 0, 1, 0], [0.9, 0.8, 0.7, 0.6]), 5 / 6, 1e-12);
  // Tied scores at a boundary: group 0.9 = {pos, neg}, group 0.5 = {pos}.
  // .9: P=.5,R=.5 -> .25; .5: P=2/3,R=1 -> +.5*2/3 -> .583333.
  close(averagePrecision([1, 0, 1], [0.9, 0.9, 0.5]), 0.25 + 1 / 3, 1e-12);
  // Constant score gives prevalence; all tied gives prevalence.
  close(averagePrecision([1, 0], [0.5, 0.5]), 0.5, 1e-12);
  close(averagePrecision([0, 0, 1, 1], [0.5, 0.5, 0.5, 0.5]), 0.5, 1e-12);
  close(averagePrecision([1, 0, 0, 0], [0.3, 0.3, 0.3, 0.3]), 0.25, 1e-12);
  // No positives -> 0; all positives -> 1.
  assert.equal(averagePrecision([0, 0, 0], [0.9, 0.5, 0.1]), 0);
  assert.equal(averagePrecision([1, 1, 1], [0.4, 0.4, 0.4]), 1);
  // Score ordering is descending regardless of row order. Positives at 0.9 and 0.6 with
  // two negatives in between: 0.9 -> P=1,R=.5 (+.5); 0.6 -> P=2/4,R=1 (+.5*.5) -> .75.
  close(averagePrecision([1, 0, 1, 0], [0.6, 0.7, 0.9, 0.8]), 0.75, 1e-12);
  assert.throws(() => averagePrecision([1, 0], [0.5]), /length mismatch/);
  assert.throws(() => averagePrecision([1, 2], [0.5, 0.5]), /binary 0\/1/);
  assert.throws(() => averagePrecision([1, 0], [0.5, 1.2]), /\[0, 1\]/);
});

test('rocAuc uses average ranks for ties, handles single-class splits, and validates input', () => {
  assert.equal(rocAuc([1, 1, 0, 0], [0.9, 0.8, 0.7, 0.6]), 1);
  assert.equal(rocAuc([0, 0, 1, 1], [0.9, 0.8, 0.7, 0.6]), 0);
  assert.equal(rocAuc([1, 0, 1, 0], [0.9, 0.8, 0.7, 0.6]), 0.75);
  // All tied: every pair is a half-win -> 0.5.
  assert.equal(rocAuc([1, 0, 1, 0], [0.5, 0.5, 0.5, 0.5]), 0.5);
  // Hand cases with ties: positives at 0.5,0.5; negatives at 0.5,0.1.
  // Pairs: pos(0.5) vs neg(0.1) both win (2), pos(0.5) vs neg(0.5) ties (2 * 0.5 = 1) -> 3/4 = 0.75.
  assert.equal(rocAuc([1, 1, 0, 0], [0.5, 0.5, 0.5, 0.1]), 0.75);
  assert.equal(rocAuc([0, 0], [0.5, 0.5]), null);
  assert.equal(rocAuc([1, 1], [0.5, 0.5]), null);
  assert.throws(() => rocAuc([1, 0], [0.5]), /length mismatch/);
});

test('brierScore and calibration table/ECE match hand computations', () => {
  assert.equal(brierScore([1, 0], [1, 0]), 0);
  close(brierScore([1, 0], [0.5, 0.5]), 0.25, 1e-12);
  // Probs 0.95 (y=1), 0.15 (y=0), 0.5 (y=1): bins 9, 1, 5.
  const y = [1, 0, 1];
  const p = [0.95, 0.15, 0.5];
  close(brierScore(y, p), (0.0025 + 0.0225 + 0.25) / 3, 1e-12);
  const table = calibrationTable(y, p, 10);
  assert.equal(table.length, 10);
  assert.equal(table[9].count, 1);
  close(table[9].meanPredicted, 0.95, 1e-12);
  close(table[9].observedRate, 1, 1e-12);
  close(table[9].gap, 0.05, 1e-12);
  assert.equal(table[1].count, 1);
  close(table[1].gap, -0.15, 1e-12);
  assert.equal(table[5].count, 1);
  close(table[5].gap, 0.5, 1e-12);
  assert.equal(table[0].count, 0);
  assert.equal(table[0].meanPredicted, null);
  assert.equal(table[0].gap, null);
  close(expectedCalibrationError(y, p, 10), (0.05 + 0.15 + 0.5) / 3, 1e-12);
  // Perfectly calibrated toy: predicted probabilities are 0 or 1 and match the labels -> ECE 0.
  close(expectedCalibrationError([1, 1, 0, 0], [1, 1, 0, 0], 10), 0, 1e-12);
  // Boundary: p = 1.0 goes into the last bin; p = 0 goes into bin 0.
  const edge = calibrationTable([1, 0], [1, 0], 10);
  assert.equal(edge[9].count, 1);
  assert.equal(edge[0].count, 1);
  assert.throws(() => calibrationTable([1], [0.5], 0), /positive integer/);
});

test('wilsonInterval matches the known value for 5/10 and returns null for zero trials', () => {
  const [low, high] = wilsonInterval(5, 10);
  assert.ok(Math.abs(low - 0.2365906) < 1e-5, `low=${low}`);
  assert.ok(Math.abs(high - 0.7634094) < 1e-5, `high=${high}`);
  assert.equal(wilsonInterval(0, 0), null);
  const zero = wilsonInterval(0, 10);
  assert.equal(zero[0], 0);
  assert.ok(zero[1] > 0 && zero[1] < 0.35);
  const all = wilsonInterval(10, 10);
  close(all[1], 1, 1e-12);
  assert.ok(all[0] > 0.65 && all[0] < 0.75);
  assert.throws(() => wilsonInterval(11, 10), /0 <= successes <= total/);
  assert.throws(() => wilsonInterval(1.5, 10), /integer/);
  assert.throws(() => wilsonInterval(-1, 10), /0 <= successes <= total/);
});

test('quantile linearly interpolates order statistics and validates range', () => {
  assert.equal(quantile([1, 2, 3, 4], 0), 1);
  assert.equal(quantile([1, 2, 3, 4], 1), 4);
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(quantile([5], 0.5), 5);
  assert.throws(() => quantile([], 0.5), /non-empty/);
  assert.throws(() => quantile([1, 2], 1.5), /in \[0, 1\]/);
});
