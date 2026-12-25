import test from 'node:test';
import assert from 'node:assert/strict';
import {
  psiFromCounts,
  psiLevel,
  quantileEdges,
  assignBin,
  labelDrift,
  featureDrift,
  scoreDrift,
  computeDrift,
} from '../src/drift.mjs';
import { computeSlices, MIN_POSITIVES_FOR_RANKING, SLICE_DEFINITIONS } from '../src/slices.mjs';
import { close, makeRow } from './helpers.mjs';

test('psiFromCounts: identical distributions give 0, hand-worked shift gives 0.8789, empty cells are smoothed', () => {
  assert.equal(psiFromCounts([50, 50], [50, 50]), 0);
  assert.equal(psiFromCounts([10, 20, 30], [10, 20, 30]), 0);
  // [50,50] expected vs [90,10] actual: 0.4*ln(1.8) - 0.4*ln(0.2) = 0.878889...
  close(psiFromCounts([50, 50], [90, 10]), 0.4 * Math.log(1.8) - 0.4 * Math.log(0.2), 1e-12);
  close(psiFromCounts([50, 50], [90, 10]), 0.8788899, 1e-6);
  // Complete category turnover: expected [100,0], actual [0,100] -> large, finite.
  const turnover = psiFromCounts([100, 0], [0, 100]);
  assert.ok(turnover > 25 && Number.isFinite(turnover));
  // Symmetry.
  close(psiFromCounts([90, 10], [50, 50]), psiFromCounts([50, 50], [90, 10]), 1e-12);
  // Validation.
  assert.throws(() => psiFromCounts([1, 2], [1]), /aligned/);
  assert.throws(() => psiFromCounts([], []), /non-empty/);
  assert.throws(() => psiFromCounts([1, -1], [1, 1]), /non-negative/);
  assert.throws(() => psiFromCounts([0, 0], [1, 1]), /positive totals/);
  assert.throws(() => psiFromCounts([1, 2], [1, 2], 0), /epsilon/);
  assert.throws(() => psiFromCounts([1, 2], [1, 2], 1), /epsilon/);
});

test('psiLevel uses the frozen heuristic thresholds', () => {
  assert.equal(psiLevel(0), 'low');
  assert.equal(psiLevel(0.0999), 'low');
  assert.equal(psiLevel(0.1), 'moderate');
  assert.equal(psiLevel(0.249), 'moderate');
  assert.equal(psiLevel(0.25), 'significant');
  assert.equal(psiLevel(3), 'significant');
});

test('quantileEdges/assignBin build train-derived bins and collapse duplicate edges', () => {
  const edges = quantileEdges([1, 2, 3, 4, 5], 5);
  assert.equal(edges.length, 4);
  assert.ok(edges[0] < edges[1] && edges[1] < edges[2] && edges[2] < edges[3]);
  assert.deepEqual(edges, [1.8, 2.6, 3.4, 4.2]);
  // Values on the boundary go to the lower bin; above the last edge goes to the last bin.
  assert.equal(assignBin(1, edges), 0);
  assert.equal(assignBin(1.8, edges), 0);
  assert.equal(assignBin(1.81, edges), 1);
  assert.equal(assignBin(5, edges), 4);
  // Duplicated quantiles are collapsed: [1,1,1,1,2,2,2,2] -> edges [1, 2] (3 bins).
  assert.deepEqual(quantileEdges([1, 1, 1, 1, 2, 2, 2, 2], 5), [1, 2]);
  assert.equal(assignBin(0.5, [1, 2]), 0);
  assert.equal(assignBin(1, [1, 2]), 0);
  assert.equal(assignBin(1.5, [1, 2]), 1);
  assert.equal(assignBin(2, [1, 2]), 1);
  assert.equal(assignBin(9, [1, 2]), 2);
  assert.throws(() => quantileEdges([], 5), /non-empty/);
  assert.throws(() => quantileEdges([1, 2], 1), />= 2/);
});

test('labelDrift computes prevalence shifts in percentage points and ratio', () => {
  const rows = (positives) =>
    Array.from({ length: 10 }, (_, index) =>
      makeRow({ record_id: `T-${index}`, account_id: `A-${index}`, near_dup_cluster: `C-${index}`, escalation: index < positives ? 1 : 0 }),
    );
  const drift = labelDrift({ trainRows: rows(1), validationRows: rows(2), testRows: rows(3) });
  assert.equal(drift.train.prevalence, 0.1);
  assert.equal(drift.validation.prevalence, 0.2);
  assert.equal(drift.test.prevalence, 0.3);
  close(drift.testMinusTrainPp, 20, 1e-12);
  close(drift.validationMinusTrainPp, 10, 1e-12);
  close(drift.testMinusValidationPp, 10, 1e-12);
  close(drift.testVsTrainRatio, 3, 1e-12);
  assert.equal(drift.train.positives, 1);
  assert.equal(drift.test.rows, 10);
});

test('featureDrift detects unseen categories, missing-rate drift, and numeric distribution shift', () => {
  const trainRows = Array.from({ length: 10 }, (_, index) =>
    makeRow({
      record_id: `T-${index}`,
      account_id: `A-${index}`,
      near_dup_cluster: `C-${index}`,
      refund_amount_usd: 10 * (index + 1),
      sentiment_score: -1 + 0.2 * index,
    }),
  );
  // Validation mirrors train; test is shifted up and uses unseen channel "partner".
  const validationRows = trainRows.map((row) => ({ ...row }));
  const testRows = Array.from({ length: 10 }, (_, index) =>
    makeRow({
      record_id: `T-${index}`,
      account_id: `A-${index}`,
      near_dup_cluster: `C-${index}`,
      refund_amount_usd: 10 * (index + 6),
      sentiment_score: -0.8 + 0.2 * index,
      channel: 'partner',
      escalation: index < 3 ? 1 : 0,
    }),
  );
  testRows[0].refund_amount_usd = null;
  const features = featureDrift({ trainRows, validationRows, testRows, psiBins: 5 });
  assert.equal(features.length, 9);
  const byField = Object.fromEntries(features.map((entry) => [entry.field, entry]));
  assert.equal(byField.refund_amount_usd.type, 'numeric');
  assert.equal(byField.refund_amount_usd.psiValidationVsTrain, 0, 'identical numeric distributions -> PSI 0');
  assert.ok(byField.refund_amount_usd.psiTestVsTrain > 0.25, 'shifted refunds -> significant PSI');
  assert.equal(byField.refund_amount_usd.psiLevelTestVsTrain, 'significant');
  assert.ok(byField.refund_amount_usd.testStandardizedMeanShift > 0);
  assert.ok(byField.refund_amount_usd.testMissingRate > 0, 'one missing refund in test');
  close(byField.refund_amount_usd.missingDeltaTestVsTrainPp, 10, 1e-12);
  assert.equal(byField.channel.type, 'categorical');
  assert.equal(byField.channel.psiValidationVsTrain, 0);
  assert.equal(byField.channel.testUnseenRows, 10);
  assert.ok(byField.channel.psiTestVsTrain > 1, 'unseen channel category drives categorical PSI');
  assert.deepEqual(byField.channel.categories, ['email']);
  assert.equal(byField.channel.validationUnseenRows, 0);
  // Fields that are identical across splits show no drift.
  assert.equal(byField.plan_tier.psiTestVsTrain, 0);
  assert.equal(byField.prior_tickets_30d.psiTestVsTrain, 0);
  close(byField.prior_tickets_30d.missingDeltaTestVsTrainPp, 0, 1e-12);
});

test('scoreDrift compares test scores/calibration against validation using validation-quantile bins', () => {
  const labels = [1, 0, 0, 1, 0, 0, 0, 0, 0, 0]; // 2 positives / 10 = 0.2
  const rows = (y) => y.map((escalation, index) => makeRow({ record_id: `T-${index}`, account_id: `A-${index}`, near_dup_cluster: `C-${index}`, escalation }));
  const validationRows = rows(labels);
  const testRows = rows(labels); // same labels and prevalence as validation
  const validationScores = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95];
  // Identical score distribution -> PSI 0 and identical calibration.
  const same = scoreDrift({ validationRows, testRows, validationScores, testScores: [...validationScores], bins: 5, calibrationBins: 10 });
  assert.equal(same.psiTestVsValidation, 0);
  assert.equal(same.psiLevel, 'low');
  assert.equal(same.standardizedMeanShift, 0);
  assert.equal(same.calibration.eceDelta, 0);
  close(same.calibration.validationCalibrationGap, 0.2 - 0.5, 1e-12);
  // Shifted-up test scores -> positive PSI and mean shift.
  const shiftedScores = validationScores.map((score) => Math.min(1, score + 0.1));
  const shifted = scoreDrift({ validationRows, testRows, validationScores, testScores: shiftedScores, bins: 5, calibrationBins: 10 });
  assert.ok(shifted.psiTestVsValidation > 0);
  assert.ok(shifted.psiLevel === 'moderate' || shifted.psiLevel === 'significant');
  close(shifted.validationMean, 0.5, 1e-12);
  // The top score 0.95 + 0.10 is clamped to 1.0, so the test mean is 0.595, not 0.6.
  close(shifted.testMean, 0.595, 1e-12);
  close(shifted.standardizedMeanShift, 0.095 / same.validationStd, 1e-9);
  assert.ok(shifted.calibration.testCalibrationGap < shifted.calibration.validationCalibrationGap, 'shifted scores make the calibration gap more negative');
  assert.ok(shifted.calibration.testCalibrationGap < 0, 'test mean predicted exceeds observed prevalence -> negative gap');
  assert.equal(shifted.calibration.eceDelta, shifted.calibration.testEce - shifted.calibration.validationEce);
  assert.throws(() => scoreDrift({ validationRows, testRows, validationScores, testScores: [0.5], bins: 5 }), /align/);
});

test('computeDrift assembles label, feature, and score drift with flags and summary', () => {
  const trainRows = Array.from({ length: 10 }, (_, index) =>
    makeRow({ record_id: `T-${index}`, account_id: `A-${index}`, near_dup_cluster: `C-${index}`, refund_amount_usd: 10 * (index + 1), channel: 'email', escalation: index === 0 ? 1 : 0 }),
  );
  const validationRows = trainRows.map((row, index) => ({ ...row, escalation: index < 2 ? 1 : 0 }));
  const testRows = trainRows.map((row, index) => ({
    ...row,
    refund_amount_usd: 10 * (index + 6),
    channel: 'partner',
    escalation: index < 3 ? 1 : 0,
  }));
  testRows[7].refund_amount_usd = null;
  const validationScores = validationRows.map((_, index) => 0.05 + 0.09 * index);
  const testScores = testRows.map((_, index) => 0.08 + 0.09 * index);
  const drift = computeDrift({ trainRows, validationRows, testRows, validationScores, testScores, psiBins: 5, calibrationBins: 10 });
  assert.equal(drift.label.train.prevalence, 0.1);
  assert.equal(drift.label.validation.prevalence, 0.2);
  assert.equal(drift.label.test.prevalence, 0.3);
  close(drift.summary.labelDriftPp, 20, 1e-12);
  assert.equal(drift.summary.maxFeaturePsi.field, 'channel');
  assert.equal(drift.summary.maxFeaturePsi.level, 'significant');
  assert.equal(drift.summary.maxFeaturePsi.psi, drift.features.find((entry) => entry.field === 'channel').psiTestVsTrain);
  assert.equal(drift.summary.maxMissingRateDelta.field, 'refund_amount_usd');
  close(drift.summary.maxMissingRateDelta.deltaPp, 10, 1e-12);
  assert.ok(drift.summary.flags.some((flag) => /missing rate refund_amount_usd shifted \+10\.0pp/.test(flag)));
  assert.ok(drift.summary.flags.some((flag) => /label prevalence shifted \+20\.0pp/.test(flag)));
  assert.ok(drift.summary.flags.some((flag) => /feature channel PSI/.test(flag)));
  assert.ok(drift.summary.flags.some((flag) => /feature refund_amount_usd PSI/.test(flag)));
  assert.ok(Number.isFinite(drift.summary.scorePsi.psi) && drift.summary.scorePsi.psi >= 0);
  assert.ok(Array.isArray(drift.summary.flags));
  assert.ok(drift.summary.flags.length >= 3);
  assert.throws(() => computeDrift({ trainRows: null, validationRows, testRows, validationScores, testScores }), /must be arrays/);
});

// ---- Slices ----

function sliceFixture() {
  // 10 rows at threshold 0.5: 6 email + 4 partner.
  // email:  labels [1,1,0,0,1,0], scores [0.9,0.6,0.4,0.2,0.8,0.1] -> tp 3, fn 0, fp 0.
  // partner: labels [1,0,1,0],    scores [0.45,0.4,0.3,0.2]       -> tp 0, fn 2, fp 0.
  const rows = [
    makeRow({ record_id: 'T-01', account_id: 'A-001', near_dup_cluster: 'C-0001', channel: 'email', refund_amount_usd: 10, escalation: 1 }),
    makeRow({ record_id: 'T-02', account_id: 'A-002', near_dup_cluster: 'C-0002', channel: 'email', refund_amount_usd: 20, escalation: 1 }),
    makeRow({ record_id: 'T-03', account_id: 'A-003', near_dup_cluster: 'C-0003', channel: 'email', refund_amount_usd: 40, escalation: 0 }),
    makeRow({ record_id: 'T-04', account_id: 'A-004', near_dup_cluster: 'C-0004', channel: 'email', refund_amount_usd: null, escalation: 0 }),
    makeRow({ record_id: 'T-05', account_id: 'A-005', near_dup_cluster: 'C-0005', channel: 'email', refund_amount_usd: 20, escalation: 1 }),
    makeRow({ record_id: 'T-06', account_id: 'A-006', near_dup_cluster: 'C-0006', channel: 'email', refund_amount_usd: 40, escalation: 0 }),
    makeRow({ record_id: 'T-07', account_id: 'A-007', near_dup_cluster: 'C-0007', channel: 'partner', plan_tier: 'pro', refund_amount_usd: 10, escalation: 1 }),
    makeRow({ record_id: 'T-08', account_id: 'A-008', near_dup_cluster: 'C-0008', channel: 'partner', plan_tier: 'pro', refund_amount_usd: 20, escalation: 0 }),
    makeRow({ record_id: 'T-09', account_id: 'A-009', near_dup_cluster: 'C-0009', channel: 'partner', plan_tier: 'pro', refund_amount_usd: null, escalation: 1 }),
    makeRow({ record_id: 'T-10', account_id: 'A-010', near_dup_cluster: 'C-0010', channel: 'partner', plan_tier: 'pro', refund_amount_usd: 40, escalation: 0 }),
  ];
  const scores = [0.9, 0.6, 0.4, 0.2, 0.8, 0.1, 0.45, 0.4, 0.3, 0.2];
  return { rows, scores };
}

test('computeSlices produces per-slice confusion/recall/precision/calibration at the operating threshold', () => {
  const { rows, scores } = sliceFixture();
  const slices = computeSlices(rows, { scores, threshold: 0.5, minSliceSize: 3, minPositivesForRanking: 2 });
  assert.equal(slices.minSliceSize, 3);
  assert.equal(slices.minPositivesForRanking, 2);
  assert.equal(slices.tables.length, SLICE_DEFINITIONS.length);
  const channel = slices.tables.find((table) => table.group === 'channel');
  assert.deepEqual(channel.slices.map((slice) => slice.slice), ['email', 'partner']);
  const email = channel.slices[0];
  assert.deepEqual([email.n, email.positives, email.tp, email.fp, email.fn, email.tn], [6, 3, 3, 0, 0, 3]);
  assert.equal(email.recall, 1);
  assert.equal(email.precision, 1);
  close(email.calibrationGap, 0, 1e-12);
  const partner = channel.slices[1];
  assert.deepEqual([partner.n, partner.positives, partner.tp, partner.fp, partner.fn, partner.tn], [4, 2, 0, 0, 2, 2]);
  assert.equal(partner.recall, 0);
  assert.equal(partner.precision, 0);
  close(partner.meanScore, 1.35 / 4, 1e-12);
  close(partner.calibrationGap, 0.5 - 0.3375, 1e-12);
  assert.equal(partner.reviewRate, 0);

  // Slices partition the split: counts and confusion components add up to the overall totals.
  for (const table of slices.tables) {
    const totals = table.slices.reduce(
      (acc, slice) => {
        acc.n += slice.n;
        acc.positives += slice.positives;
        acc.tp += slice.tp;
        acc.fp += slice.fp;
        acc.fn += slice.fn;
        acc.tn += slice.tn;
        return acc;
      },
      { n: 0, positives: 0, tp: 0, fp: 0, fn: 0, tn: 0 },
    );
    assert.deepEqual(totals, { n: 10, positives: 5, tp: 3, fp: 0, fn: 2, tn: 5 }, table.group);
  }
  assert.equal(slices.summary.overall.n, 10);
  assert.equal(slices.summary.overall.recall, 0.6);
  assert.equal(slices.summary.overall.precision, 1);
  close(slices.summary.overall.calibrationGap, 0.5 - 0.435, 1e-12);
  assert.equal(slices.summary.overall.fn, 2);
  assert.equal(slices.summary.overall.fp, 0);
});

test('slice error rankings respect small-sample and minimum-positive rules', () => {
  const { rows, scores } = sliceFixture();
  // Everything is too small for the default thresholds -> rankings empty, smallSlices reported.
  const tiny = computeSlices(rows, { scores, threshold: 0.5 });
  assert.equal(tiny.minSliceSize, 25);
  assert.equal(tiny.minPositivesForRanking, MIN_POSITIVES_FOR_RANKING);
  assert.deepEqual(tiny.summary.lowestRecall, []);
  assert.deepEqual(tiny.summary.largestCalibrationGap, []);
  assert.deepEqual(tiny.summary.topFalseNegativeSlices, []);
  assert.deepEqual(tiny.summary.topFalsePositiveSlices, []);
  assert.ok(tiny.summary.smallSlices.length > 0);
  assert.ok(tiny.summary.smallSlices.every((slice) => slice.n < 25 && slice.n > 0));
  assert.equal(tiny.summary.unseenChannelPartner.recall, 0);
  assert.equal(tiny.summary.unseenChannelPartner.smallSample, true);

  // Relaxed thresholds: partner has the lowest recall and the largest calibration gap.
  const relaxed = computeSlices(rows, { scores, threshold: 0.5, minSliceSize: 3, minPositivesForRanking: 2 });
  const lowest = relaxed.summary.lowestRecall[0];
  assert.equal(lowest.group, 'channel');
  assert.equal(lowest.slice, 'partner');
  assert.equal(lowest.recall, 0);
  assert.equal(lowest.fnShare, 1, 'both overall false negatives are partner rows');
  close(lowest.positiveShare, 2 / 5, 1e-12);
  // partner's gap (+0.1625) is large; refund_band low also has a large gap, so
  // assert ranking order rather than a unique winner.
  const gap = relaxed.summary.largestCalibrationGap[0];
  assert.ok(Math.abs(gap.calibrationGap) >= 0.1625 - 1e-12, 'largest |gap| is at least partner size');
  assert.ok(relaxed.summary.largestCalibrationGap.some((entry) => entry.group === 'channel' && entry.slice === 'partner'));
  const partnerGap = relaxed.summary.largestCalibrationGap.find((entry) => entry.group === 'channel' && entry.slice === 'partner');
  close(partnerGap.calibrationGap, 0.1625, 1e-12);
  // All overall FNs (2) are partner rows; other slices with the same fn count tie on
  // fnShare, so check the partner entry is present rather than relying on tie order.
  assert.ok(relaxed.summary.topFalseNegativeSlices.every((entry) => entry.fn === 2 && entry.fnShare === 1));
  const fn = relaxed.summary.topFalseNegativeSlices.find((entry) => entry.group === 'channel' && entry.slice === 'partner');
  assert.ok(fn, 'partner slice is a top false-negative contributor');
  assert.equal(fn.fn, 2);
  close(fn.positiveShare, 2 / 5, 1e-12);
  assert.deepEqual(relaxed.summary.topFalsePositiveSlices, [], 'no false positives in this fixture');
  const unseen = relaxed.summary.unseenChannelPartner;
  assert.deepEqual(
    [unseen.n, unseen.positives, unseen.tp, unseen.fn, unseen.fp, unseen.recall, unseen.precision, unseen.smallSample],
    [4, 2, 0, 2, 0, 0, 0, false],
  );
  assert.equal(relaxed.summary.missingChannel, null, 'no missing-channel slice exists in this fixture');

  // A slice with positives below the minimum-positive threshold is excluded from rankings.
  const strictPos = computeSlices(rows, { scores, threshold: 0.5, minSliceSize: 3, minPositivesForRanking: 3 });
  // Only slices with >= 3 positives: channel email (3) and prior_tickets low (5).
  assert.ok(strictPos.summary.lowestRecall.every((slice) => slice.positives >= 3));
  assert.ok(!strictPos.summary.lowestRecall.some((slice) => slice.slice === 'partner'));
});
