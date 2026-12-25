import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePolicy, clusterBootstrap } from '../src/evaluate.mjs';
import { wilsonInterval } from '../src/metrics.mjs';
import { close, COSTS } from './helpers.mjs';

const Y = [1, 0, 1, 0, 1, 0];
const SCORES = [0.9, 0.8, 0.7, 0.4, 0.3, 0.1];
const GROUPS = ['a', 'a', 'b', 'b', 'c', 'c'];

test('evaluatePolicy matches hand-computed confusion, metrics, PR-AUC, ROC-AUC, cost, calibration', () => {
  const result = evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0.5, costs: COSTS, bins: 10 });
  assert.deepEqual(result.confusion, { tp: 2, fp: 1, fn: 1, tn: 2, n: 6 });
  close(result.metrics.precision, 2 / 3, 1e-12);
  close(result.metrics.recall, 2 / 3, 1e-12);
  close(result.metrics.f1, 2 / 3, 1e-12);
  close(result.metrics.accuracy, 4 / 6, 1e-12);
  close(result.metrics.predictedPositiveRate, 3 / 6, 1e-12);
  close(result.prevalence, 0.5, 1e-12);
  close(result.meanScore, (0.9 + 0.8 + 0.7 + 0.4 + 0.3 + 0.1) / 6, 1e-12);
  // PR-AUC hand: 0.9 pos (+1/3); 0.8 neg; 0.7 pos (P=2/3 -> +2/9); 0.4 neg; 0.3 pos (P=3/5 -> +1/5) = 34/45.
  close(result.prAuc, 34 / 45, 1e-12);
  // ROC-AUC hand: positive ranks 2,4,6 -> (12 - 6) / 9 = 2/3.
  close(result.rocAuc, 2 / 3, 1e-12);
  // Actual cost: 6*3 + 45*1 = 63; never 135; always 36; savings 72; expected 6*3 + 45*0.8 = 54.
  close(result.cost.totalUsd, 63, 1e-12);
  close(result.cost.neverReviewUsd, 135, 1e-12);
  close(result.cost.alwaysReviewUsd, 36, 1e-12);
  close(result.cost.savingsVsNeverReviewUsd, 72, 1e-12);
  close(result.cost.expectedUsd, 54, 1e-12);
  // Expected never-review cost uses the score sum (3.2): 45 * 3.2 = 144; expected savings 144 - 54 = 90.
  close(result.cost.expectedNeverReviewUsd, 144, 1e-12);
  close(result.cost.expectedSavingsVsNeverReviewUsd, 90, 1e-12);
  // Calibration hand: bins 9,8,7,4,3,1; gaps .1,-.8,.3,-.4,.7,-.1 -> ECE 2.4/6 = 0.4; Brier 1.4/6.
  close(result.calibration.ece, 0.4, 1e-12);
  close(result.calibration.brier, 1.4 / 6, 1e-12);
  assert.equal(result.calibration.bins.length, 10);
  assert.equal(result.calibration.bins.reduce((sum, bin) => sum + bin.count, 0), 6);
  assert.equal(result.uncertainty, null, 'no bootstrap unless requested');
  assert.equal(result.threshold, 0.5);
  assert.equal(result.threshold, result.threshold);
});

test('evaluatePolicy adds Wilson intervals and account-clustered bootstrap intervals', () => {
  const result = evaluatePolicy({
    yTrue: Y,
    scores: SCORES,
    threshold: 0.5,
    costs: COSTS,
    groups: GROUPS,
    bootstrap: { resamples: 100, seed: 7 },
    bins: 10,
  });
  assert.ok(result.uncertainty);
  assert.match(result.uncertainty.method, /account-clustered bootstrap/);
  assert.equal(result.uncertainty.unit, 'account_id');
  assert.equal(result.uncertainty.resamples, 100);
  assert.equal(result.uncertainty.seed, 7);
  assert.equal(result.uncertainty.groups, 3);
  assert.equal(result.uncertainty.degenerateResamples, 0, 'each group has one positive and one negative');
  assert.deepEqual(result.uncertainty.wilson95.precision, wilsonInterval(2, 3));
  assert.deepEqual(result.uncertainty.wilson95.recall, wilsonInterval(2, 3));
  const ci = result.uncertainty.ci95;
  assert.deepEqual(Object.keys(ci).sort(), ['brier', 'costUsd', 'ece', 'f1', 'prAuc', 'precision', 'recall']);
  for (const key of Object.keys(ci)) {
    const [low, high] = ci[key];
    assert.ok(Array.isArray(ci[key]) && ci[key].length === 2, `${key} CI shape`);
    assert.ok(Number.isFinite(low) && Number.isFinite(high), `${key} finite`);
    assert.ok(low <= high, `${key} ordered`);
  }
  // Point estimates should fall inside the percentile intervals for this well-behaved toy.
  assert.ok(ci.recall[0] <= result.metrics.recall + 1e-12 && result.metrics.recall <= ci.recall[1] + 1e-12);
  assert.ok(ci.precision[0] <= result.metrics.precision + 1e-12 && result.metrics.precision <= ci.precision[1] + 1e-12);
  assert.ok(ci.costUsd[0] <= result.cost.totalUsd + 1e-9 && result.cost.totalUsd <= ci.costUsd[1] + 1e-9);
  for (const key of ['precision', 'recall', 'f1', 'prAuc', 'brier', 'ece']) {
    assert.ok(ci[key][0] >= 0 && ci[key][1] <= 1.0000001, `${key} within [0,1]`);
  }
  assert.ok(ci.costUsd[0] >= 0);
  // Determinism: same seed -> identical intervals; different seed -> different stream.
  const again = evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0.5, costs: COSTS, groups: GROUPS, bootstrap: { resamples: 100, seed: 7 } });
  assert.deepEqual(again.uncertainty, result.uncertainty);
  const otherSeed = evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0.5, costs: COSTS, groups: GROUPS, bootstrap: { resamples: 100, seed: 8 } });
  assert.notDeepEqual(otherSeed.uncertainty.ci95, result.uncertainty.ci95);
});

test('cluster bootstrap reuses the frozen threshold and resamples whole groups', () => {
  // Groups a=[pos, neg], b=[pos, neg], c=[neg, neg]. Resampling groups can yield
  // a no-positive resample when c is drawn for all three slots; record it.
  const y = [1, 0, 1, 0, 0, 0];
  const scores = [0.9, 0.2, 0.8, 0.1, 0.3, 0.05];
  const groups = ['a', 'a', 'b', 'b', 'c', 'c'];
  // threshold 0.5 flags the three positives? 0.9, 0.8 are >= .5; 0.3, 0.2, 0.1, 0.05 are not.
  const bootstrap = clusterBootstrap({ yTrue: y, scores, groups, threshold: 0.5, costs: COSTS, resamples: 200, seed: 3 });
  assert.equal(bootstrap.resamples, 200);
  assert.equal(bootstrap.groups, 3);
  assert.ok(bootstrap.degenerateResamples > 0, 'some resamples draw only the all-negative group');
  assert.ok(bootstrap.ci95.recall[0] <= 0.5 + 1e-12 && bootstrap.ci95.recall[1] >= 0.5);
  assert.match(bootstrap.note, /Reuses frozen threshold/);
  assert.throws(
    () => clusterBootstrap({ yTrue: y, scores, groups, threshold: 0.5, costs: COSTS, resamples: 0, seed: 1 }),
    /resamples must be a positive integer/,
  );
  assert.throws(
    () => clusterBootstrap({ yTrue: y, scores, groups: null, threshold: 0.5, costs: COSTS, resamples: 10, seed: 1 }),
    /groups must align/,
  );
  assert.throws(
    () => clusterBootstrap({ yTrue: y, scores, groups, threshold: 0.5, costs: COSTS, resamples: 10, seed: -1 }),
    /seed/,
  );
});

test('evaluatePolicy validates inputs and handles thresholds outside the score range', () => {
  assert.throws(() => evaluatePolicy({ yTrue: Y, scores: SCORES.slice(1), threshold: 0.5, costs: COSTS }), /align/);
  assert.throws(() => evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0.5, costs: COSTS, groups: GROUPS.slice(1), bootstrap: { resamples: 10, seed: 1 } }), /align/);
  assert.throws(() => evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0.5, costs: COSTS, bootstrap: { resamples: 10, seed: 1 } }), /needs aligned group ids/);
  assert.throws(() => evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0.5, costs: COSTS, bins: 0 }), /positive integer/);
  assert.throws(() => evaluatePolicy({ yTrue: [0, 1], scores: [0.5, 1.2], threshold: 0.5, costs: COSTS }), /\[0, 1\]/);
  // Threshold above all scores -> flags nobody; threshold of 0 -> flags everyone.
  const none = evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 1.5, costs: COSTS });
  assert.equal(none.metrics.recall, 0);
  assert.equal(none.metrics.precision, 0);
  assert.equal(none.cost.totalUsd, 45 * 3);
  const all = evaluatePolicy({ yTrue: Y, scores: SCORES, threshold: 0, costs: COSTS });
  assert.equal(all.metrics.recall, 1);
  assert.equal(all.cost.totalUsd, 6 * 6);
  // n = 1 degenerate calibration: single row puts all mass in one bin.
  const single = evaluatePolicy({ yTrue: [1], scores: [0.5], threshold: 0.5, costs: COSTS });
  assert.equal(single.confusion.tp, 1);
  assert.equal(single.prAuc, 1);
  assert.equal(single.rocAuc, null, 'ROC-AUC undefined with one class');
  assert.equal(single.calibration.bins.reduce((sum, bin) => sum + bin.count, 0), 1);
});
