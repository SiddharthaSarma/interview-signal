import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCosts,
  validateCapacityRate,
  capacityCount,
  expectedCostUsd,
  costOptimalProbability,
  expectedCostAtThreshold,
  evaluateThreshold,
  selectThreshold,
  oracleAtCapacity,
} from '../src/threshold.mjs';
import { close, COSTS } from './helpers.mjs';

test('cost model constants: cutoff is reviewCost/missedCost and capacityCount floors with a minimum of 1', () => {
  close(costOptimalProbability(COSTS), 6 / 45, 1e-15);
  close(costOptimalProbability(COSTS), 0.13333333333333333, 1e-15);
  assert.equal(capacityCount(364, 0.1), 36);
  assert.equal(capacityCount(219, 0.1), 21);
  assert.equal(capacityCount(10, 0.01), 1, 'minimum capacity is 1');
  assert.equal(capacityCount(10, 1), 10, 'capacity never exceeds n');
  assert.equal(capacityCount(184, 0.1), 18);
  assert.throws(() => capacityCount(0, 0.1), /positive integer/);
  assert.throws(() => capacityCount(10, 0), /in \(0, 1\]/);
  assert.throws(() => capacityCount(10, 1.5), /in \(0, 1\]/);
  assert.throws(() => validateCapacityRate(NaN), /in \(0, 1\]/);
  assert.throws(() => validateCosts({ reviewCostUsd: 0, missedEscalationCostUsd: 45 }), /reviewCostUsd/);
  assert.throws(() => validateCosts({ reviewCostUsd: 6, missedEscalationCostUsd: -1 }), /missedEscalationCostUsd/);
});

test('expectedCostAtThreshold matches hand-worked expected cost and savings', () => {
  // scores 0.9, 0.2, 0.05; threshold 0.5 -> flagged 1, missed probability mass 0.25.
  // expected = 6*1 + 45*0.25 = 17.25; never-review = 45*1.15 = 51.75; savings = 34.50.
  const result = expectedCostAtThreshold([0.9, 0.2, 0.05], 0.5, COSTS);
  assert.equal(result.flagged, 1);
  close(result.flaggedRate, 1 / 3, 1e-12);
  close(result.missedProbabilityMass, 0.25, 1e-12);
  close(result.expectedUsd, 17.25, 1e-12);
  close(result.neverReviewExpectedUsd, 51.75, 1e-12);
  close(result.expectedSavingsVsNeverReviewUsd, 34.5, 1e-12);
  // Every row above the 0.1333 cutoff should be flagged at the unconstrained optimum:
  // flagging 0.2 costs 6 vs not flagging expected 45*0.2=9 -> 6 < 9.
  const all = expectedCostAtThreshold([0.5, 0.2], 0, COSTS);
  close(all.expectedUsd, 12, 1e-12);
  // Invalid inputs.
  assert.throws(() => expectedCostAtThreshold([], 0.5, COSTS), /non-empty/);
  assert.throws(() => expectedCostAtThreshold([0.5], Infinity, COSTS), /finite number/);
  assert.throws(() => expectedCostAtThreshold([1.5], 0.5, COSTS), /\[0, 1\]/);
});

test('selectThreshold: unconstrained expected-cost optimum flags scores above the 13.33% cutoff; capacity binds', () => {
  // scores 0.9, 0.8, 0.7, 0.1, 0.05; capacity 40% of 5 = 2.
  const selection = selectThreshold([0.9, 0.8, 0.7, 0.1, 0.05], { capacityRate: 0.4, ...COSTS });
  assert.equal(selection.n, 5);
  assert.equal(selection.capacityCount, 2);
  assert.equal(selection.capacityBinds, true);
  // Unconstrained: flag 0.9, 0.8, 0.7 (three rows above 13.33%); expected 18 + 45*0.15 = 24.75.
  assert.equal(selection.unconstrained.threshold, 0.7);
  assert.equal(selection.unconstrained.flagged, 3);
  close(selection.unconstrained.expectedUsd, 24.75, 1e-12);
  assert.equal(selection.unconstrained.withinCapacity, false);
  // Constrained: top 2 (0.9, 0.8); expected 12 + 45*0.85 = 50.25.
  assert.equal(selection.selected.threshold, 0.8);
  assert.equal(selection.selected.flagged, 2);
  assert.equal(selection.selected.withinCapacity, true);
  close(selection.selected.expectedUsd, 50.25, 1e-12);
  close(selection.selected.expectedSavingsVsNeverReviewUsd, 64.5, 1e-12);
  close(selection.referenceExpectedCosts.neverReviewUsd, 114.75, 1e-12);
  close(selection.referenceExpectedCosts.alwaysReviewUsd, 30, 1e-12);
  close(selection.costOptimalProbability, 6 / 45, 1e-15);
  // Candidate table is ascending and includes the above-max (flags nobody) candidate.
  assert.deepEqual(
    selection.candidates.map((c) => [c.threshold, c.flagged, c.withinCapacity]),
    [
      [0.05, 5, false],
      [0.1, 4, false],
      [0.7, 3, false],
      [0.8, 2, true],
      [0.9, 1, true],
      [1.9, 0, true],
    ],
  );
});

test('selectThreshold: constant low scores choose the no-review threshold; constant high scores hit tie/capacity behaviour', () => {
  // Constant 0.08 < 13.33%: flagging costs $6 vs expected missed cost $45*0.08=$3.60 -> flag nobody.
  const low = selectThreshold([0.08, 0.08, 0.08], { capacityRate: 0.5, ...COSTS });
  assert.equal(low.costOptimalProbability, 6 / 45);
  assert.equal(low.unconstrained.flagged, 0);
  assert.equal(low.unconstrained.threshold, 1.08);
  assert.equal(low.selected.flagged, 0);
  assert.equal(low.selected.threshold, 1.08);
  assert.equal(low.capacityBinds, false);
  close(low.selected.expectedUsd, 45 * 0.24, 1e-12);
  close(low.referenceExpectedCosts.alwaysReviewUsd, 18, 1e-12);

  // Constant 0.5 > cutoff: unconstrained flags all; capacity is 1 (of 3). Because
  // all scores tie, no cutoff can flag exactly one row: the candidate at 0.5 flags
  // all 3 (infeasible), and the above-max candidate flags 0. Ties at a cutoff are
  // flagged together, so the capacity-feasible optimum flags nobody.
  const high = selectThreshold([0.5, 0.5, 0.5], { capacityRate: 0.5, ...COSTS });
  assert.equal(high.capacityCount, 1);
  assert.equal(high.unconstrained.flagged, 3);
  assert.equal(high.unconstrained.threshold, 0.5);
  assert.equal(high.capacityBinds, true);
  assert.equal(high.selected.flagged, 0);
  assert.equal(high.selected.threshold, 1.5);
  close(high.selected.expectedUsd, 45 * 1.5, 1e-12);
  close(high.referenceExpectedCosts.alwaysReviewUsd, 18, 1e-12);
});

test('selectThreshold: capacity is preserved when scores are distinct, and exact threshold ties are flagged together', () => {
  const scores = [0.9, 0.8, 0.7, 0.5, 0.4];
  const selection = selectThreshold(scores, { capacityRate: 0.4, ...COSTS });
  assert.equal(selection.capacityCount, 2);
  assert.equal(selection.capacityBinds, true);
  // Unconstrained expected-cost optimum flags all five (all > 0.1333): 30.
  assert.equal(selection.unconstrained.flagged, 5);
  close(selection.unconstrained.expectedUsd, 30, 1e-12);
  // Constrained: top 2 at threshold 0.8; expected 12 + 45*(0.7+0.5+0.4)=84.
  assert.equal(selection.selected.threshold, 0.8);
  assert.equal(selection.selected.flagged, 2);
  close(selection.selected.expectedUsd, 84, 1e-12);
  assert.ok(selection.selected.flagged <= selection.capacityCount);

  // Tie at the capacity boundary: scores [0.9, 0.8, 0.8, 0.5], capacity 25% = 1.
  // Threshold 0.8 flags two rows (> capacity) so it is infeasible; threshold 0.9 flags one.
  const ties = selectThreshold([0.9, 0.8, 0.8, 0.5], { capacityRate: 0.25, ...COSTS });
  assert.equal(ties.capacityCount, 1);
  assert.equal(ties.selected.flagged, 1);
  assert.equal(ties.selected.threshold, 0.9);
  assert.ok(ties.selected.flagged <= ties.capacityCount);

  // With capacity 2, the tied 0.8 group still cannot be split: threshold 0.8 flags 3
  // (> capacity), so the selected threshold is 0.9 and one row is flagged.
  const ties2 = selectThreshold([0.9, 0.8, 0.8, 0.5], { capacityRate: 0.5, ...COSTS });
  assert.equal(ties2.capacityCount, 2);
  assert.equal(ties2.selected.flagged, 1);
  assert.equal(ties2.selected.threshold, 0.9);
  // With capacity 3, threshold 0.8 flags exactly 3 (the whole tie group) and is selected.
  const ties3 = selectThreshold([0.9, 0.8, 0.8, 0.5], { capacityRate: 0.75, ...COSTS });
  assert.equal(ties3.capacityCount, 3);
  assert.equal(ties3.selected.flagged, 3);
  assert.equal(ties3.selected.threshold, 0.8);
});

test('selectThreshold picks none if capacity is tiny and all scores are below the cutoff; ties prefer higher threshold', () => {
  const selection = selectThreshold([0.13, 0.12, 0.01], { capacityRate: 0.34, ...COSTS });
  assert.equal(selection.capacityCount, 1);
  // None above the 13.33% cutoff (0.13 < 6/45 = 0.1333...).
  assert.equal(selection.unconstrained.flagged, 0);
  assert.equal(selection.selected.flagged, 0);
  assert.equal(selection.capacityBinds, false);
  close(selection.selected.expectedUsd, 45 * 0.26, 1e-12);
  assert.throws(() => selectThreshold([], { capacityRate: 0.1, ...COSTS }), /non-empty/);
  assert.throws(() => selectThreshold([0.5, 1.2], { capacityRate: 0.1, ...COSTS }), /\[0, 1\]/);
  assert.throws(() => selectThreshold([0.5], { capacityRate: 0, ...COSTS }), /in \(0, 1\]/);
});

test('oracleAtCapacity is a perfect-ranking ceiling at the same capacity and costs', () => {
  // 5 rows, 3 positives, capacity 40% = 2: TP=2, FN=1, FP=0, TN=2.
  const oracle = oracleAtCapacity([1, 0, 1, 1, 0], { capacityRate: 0.4, ...COSTS });
  assert.equal(oracle.capacity, 2);
  assert.deepEqual(oracle.confusion, { tp: 2, fp: 0, fn: 1, tn: 2, n: 5 });
  assert.equal(oracle.costUsd, 6 * 2 + 45 * 1);
  assert.equal(oracle.savingsVsNeverReviewUsd, 45 * 3 - oracle.costUsd);
  assert.equal(oracle.metrics.recall, 2 / 3);
  assert.equal(oracle.metrics.precision, 1);
  // Capacity exceeds positives: flag all positives and no negatives.
  const allPos = oracleAtCapacity([1, 1, 0, 0, 0], { capacityRate: 0.8, ...COSTS });
  assert.equal(allPos.capacity, 4);
  assert.deepEqual(allPos.confusion, { tp: 2, fp: 0, fn: 0, tn: 3, n: 5 });
  assert.equal(allPos.costUsd, 12);
  // No positives: flags nobody, cost 0.
  const none = oracleAtCapacity([0, 0, 0], { capacityRate: 0.5, ...COSTS });
  assert.equal(none.confusion.tp, 0);
  assert.equal(none.costUsd, 0);
  assert.throws(() => oracleAtCapacity([], { capacityRate: 0.5, ...COSTS }), /non-empty/);
  assert.throws(() => oracleAtCapacity([2], { capacityRate: 0.5, ...COSTS }), /binary 0\/1/);
});

test('evaluateThreshold computes actual confusion/metrics/cost and the score-implied expected cost', () => {
  // scores 0.9, 0.6, 0.4, 0.2; threshold 0.6 (0.6 is positive): preds [1,1,0,0].
  const y = [1, 0, 1, 0];
  const scores = [0.9, 0.6, 0.4, 0.2];
  const result = evaluateThreshold(y, scores, 0.6, COSTS);
  assert.deepEqual(result.confusion, { tp: 1, fp: 1, fn: 1, tn: 1, n: 4 });
  assert.equal(result.metrics.precision, 0.5);
  assert.equal(result.metrics.recall, 0.5);
  assert.equal(result.metrics.f1, 0.5);
  close(result.cost.totalUsd, 6 * 2 + 45 * 1, 1e-12);
  close(result.cost.neverReviewUsd, 90, 1e-12);
  close(result.cost.alwaysReviewUsd, 24, 1e-12);
  close(result.cost.savingsVsNeverReviewUsd, 33, 1e-12);
  close(result.cost.savingsVsAlwaysReviewUsd, -33, 1e-12);
  // Expected cost from scores: flagged 2; unflagged mass 0.4 + 0.2 = 0.6 -> 12 + 27 = 39.
  close(result.cost.expectedUsd, 39, 1e-12);
  // Expected never-review cost uses the score sum (2.1): 45 * 2.1 = 94.5; expected savings 94.5 - 39 = 55.5.
  close(result.cost.expectedNeverReviewUsd, 94.5, 1e-12);
  close(result.cost.expectedSavingsVsNeverReviewUsd, 55.5, 1e-12);
  // Threshold above max flags none; threshold 0 flags all.
  const none = evaluateThreshold(y, scores, 1.5, COSTS);
  assert.deepEqual(none.confusion, { tp: 0, fp: 0, fn: 2, tn: 2, n: 4 });
  assert.equal(none.cost.totalUsd, 90);
  // Expected cost uses the score sum (0.9+0.6+0.4+0.2 = 2.1): 45 * 2.1 = 94.5.
  close(none.cost.expectedUsd, 94.5, 1e-12);
  close(none.cost.expectedNeverReviewUsd, 94.5, 1e-12);
  const all = evaluateThreshold(y, scores, 0, COSTS);
  assert.deepEqual(all.confusion, { tp: 2, fp: 2, fn: 0, tn: 0, n: 4 });
  assert.equal(all.cost.totalUsd, 24);
  assert.equal(all.cost.expectedUsd, 24);
  assert.throws(() => evaluateThreshold([1, 0], [0.5], 0.5, COSTS), /align/);
  assert.throws(() => evaluateThreshold([1, 0], [0.5, 0.5], NaN, COSTS), /finite number/);
});
