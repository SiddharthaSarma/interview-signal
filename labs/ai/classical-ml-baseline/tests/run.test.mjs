import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadFixtures } from '../src/run-baseline.mjs';
import { runFrozenProtocol, formatSummary, BASELINE_NAMES, LEARNED_MODELS } from '../src/pipeline.mjs';
import { assembleLeakyReport, formatLeakySummary } from '../src/broken.mjs';
import {
  protocol,
  dataset,
  expectedReport,
  expectedLeakyReport,
  expectedSummary,
  expectedLeakySummary,
  close,
} from './helpers.mjs';

const report = runFrozenProtocol({ protocol, dataset });
const leakyReport = assembleLeakyReport({ protocol, dataset, frozenReport: report });

test('frozen report and leaky diagnostics match the pinned expected JSON outputs exactly', () => {
  assert.deepEqual(report, expectedReport);
  assert.deepEqual(leakyReport, expectedLeakyReport);
  // Determinism: running the pipeline again yields the identical report.
  assert.deepEqual(runFrozenProtocol({ protocol, dataset }), report);
});

test('human-readable summaries match the pinned expected text files', () => {
  assert.equal(formatSummary(report), expectedSummary);
  assert.equal(formatLeakySummary(leakyReport), expectedLeakySummary);
  assert.match(expectedSummary, /SYNTHETIC DATA — not a production benchmark/);
  assert.match(expectedSummary, /selected model: logistic-regression/);
  assert.match(expectedLeakySummary, /INVALID EVIDENCE/);
  assert.match(expectedLeakySummary, /SYNTHETIC DATA/);
});

test('CLI commands (default and --json) reproduce the pinned outputs', () => {
  const baselineScript = fileURLToPath(new URL('../src/run-baseline.mjs', import.meta.url));
  const leakyScript = fileURLToPath(new URL('../src/run-leaky.mjs', import.meta.url));
  const summary = execFileSync(process.execPath, [baselineScript], { encoding: 'utf8' });
  assert.equal(summary, expectedSummary);
  const json = execFileSync(process.execPath, [baselineScript, '--json'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(json), expectedReport);
  const leakySummary = execFileSync(process.execPath, [leakyScript], { encoding: 'utf8' });
  assert.equal(leakySummary, expectedLeakySummary);
  // The --json path is the same report object serialized; leaky JSON is pinned by
  // expected/leaky-report.v1.json and checked directly above without a subprocess.
});

test('report is explicitly synthetic, self-documenting, and free of wall-clock timestamps', () => {
  assert.equal(report.lab, 'classical-ml-baseline');
  assert.equal(report.synthetic, true);
  assert.equal(report.protocol.name, 'frozen-eval-v1');
  assert.equal(report.protocol.synthetic, true);
  assert.match(report.protocol.disclaimer, /synthetic teaching artifacts/);
  assert.equal(report.dataset.synthetic, true);
  assert.equal(report.dataset.seed, 20261259);
  assert.equal(report.dataset.rows, 1261);
  assert.equal(report.dataset.label, 'escalation');
  assert.deepEqual(
    report.dataset.splits.train && [report.dataset.splits.train.rows, report.dataset.splits.validation.rows, report.dataset.splits.test.rows],
    [678, 219, 364],
  );
  assert.equal(report.dataset.splitIntegrity.accountsCrossingSplits, 0);
  assert.equal(report.dataset.splitIntegrity.clustersCrossingSplits, 0);
  assert.equal(report.dataset.splitIntegrity.testRowsWithTrainAccount, 0);
  assert.equal(report.dataset.splitIntegrity.testRowsWithTrainCluster, 0);
  assert.equal(report.dataset.unseenCategory.value, 'partner');
  assert.deepEqual(
    [report.dataset.unseenCategory.trainRows, report.dataset.unseenCategory.validationRows, report.dataset.unseenCategory.testRows],
    [0, 0, 52],
  );
  // Dirty data evidence is non-trivial.
  const dq = report.dataset.dataQuality;
  assert.ok(dq.rowsWithAtLeastOneDirtyValue > 0);
  assert.ok(dq.rowsWithAtLeastOneMissingValue > 0);
  assert.ok(dq.numericValuesEncodedAsStrings > 0);
  assert.ok(dq.sentinelNumericCells > 0);
  assert.ok(dq.categoricalCaseOrWhitespaceVariants > 0);
  const text = JSON.stringify(report);
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'no wall-clock timestamps');
  assert.doesNotMatch(text, /duration_ms|elapsed|runtime/i);
  assert.ok(report.protocol.rounding.includes('rounded to 6 decimal places'));
});

test('preprocessing audit proves train-only fitting and excludes provenance/label columns', () => {
  const pre = report.preprocessing;
  assert.equal(pre.fitSplit, 'train');
  assert.equal(pre.fitRowCount, 678);
  assert.equal(pre.featureCount, 26);
  assert.equal(pre.fittedOnRows, 678);
  assert.deepEqual(pre.transformedRows, { train: 678, validation: 219, test: 364 });
  assert.equal(pre.numeric.length, 7);
  assert.equal(pre.categorical.length, 2);
  for (const forbidden of ['escalation', 'account_id', 'received_day', 'near_dup_cluster', 'record_id', 'account_target_rate']) {
    assert.ok(!JSON.stringify(pre).includes(`"${forbidden}"`), `${forbidden} appears in preprocessing audit`);
  }
  const channel = pre.categorical.find((entry) => entry.field === 'channel');
  assert.deepEqual(channel.categories, ['chat', 'email', 'phone', 'web'], 'train vocabulary has no partner category');
  assert.equal(channel.hasMissingColumn, true);
  assert.equal(channel.hasUnseenColumn, true);
  // Medians are train medians, not all-row medians (e.g., refund train median 16.26, all-row 19.09).
  const refund = pre.numeric.find((entry) => entry.field === 'refund_amount_usd');
  close(refund.median, 16.26, 1e-9);
  close(refund.mean, 19.770693, 1e-6);
  assert.ok(refund.missingRate > 0.05 && refund.missingRate < 0.06);
});

test('all baseline confusion matrices, rates, and costs are internally consistent at the test operating point', () => {
  const n = 364;
  for (const name of BASELINE_NAMES) {
    const entry = report.baselines[name];
    const test = entry.test;
    assert.equal(test.confusion.n, n, name);
    assert.equal(test.confusion.tp + test.confusion.fp + test.confusion.fn + test.confusion.tn, n, name);
    assert.equal(test.flagged, test.confusion.tp + test.confusion.fp, name);
    assert.equal(test.capacityCount, 36, name);
    assert.equal(test.withinCapacity, true, `${name} test operating point respects capacity`);
    assert.ok(test.flagged <= 36, name);
    assert.equal(test.threshold, entry.thresholdSelection.test.selected.threshold, name);
    assert.equal(entry.validation.threshold, entry.thresholdSelection.validation.selected.threshold, name);
    assert.equal(entry.validation.capacityCount ?? entry.thresholdSelection.validation.capacityCount, 21);
    assert.ok(entry.thresholdSelection.validation.selected.flagged <= 21, name);
    const expectedPrecision = test.confusion.tp + test.confusion.fp === 0 ? 0 : test.confusion.tp / (test.confusion.tp + test.confusion.fp);
    close(test.metrics.precision, expectedPrecision, 1e-6, `${name} precision`);
    close(test.metrics.recall, test.confusion.tp / (test.confusion.tp + test.confusion.fn), 1e-6, `${name} recall`);
    const expectedCost = 6 * (test.confusion.tp + test.confusion.fp) + 45 * test.confusion.fn;
    close(test.cost.totalUsd, expectedCost, 1e-6, `${name} actual cost`);
    close(test.cost.neverReviewUsd, 45 * (test.confusion.tp + test.confusion.fn), 1e-6, `${name} never-review cost`);
    close(test.cost.alwaysReviewUsd, 6 * n, 1e-6, `${name} always-review cost`);
    close(test.cost.savingsVsNeverReviewUsd, test.cost.neverReviewUsd - test.cost.totalUsd, 1e-6);
    close(test.cost.savingsVsAlwaysReviewUsd, test.cost.alwaysReviewUsd - test.cost.totalUsd, 1e-6);
    assert.equal(test.prAuc >= 0 && test.prAuc <= 1, true, name);
    close(test.prevalence, 55 / 364, 1e-6, `${name} prevalence`);
    // Calibration bins partition the test split and ECE matches its table.
    assert.equal(test.calibration.bins.length, 10);
    assert.equal(test.calibration.bins.reduce((sum, bin) => sum + bin.count, 0), n, name);
    const ece = test.calibration.bins.reduce((sum, bin) => sum + (bin.count / n) * Math.abs(bin.gap ?? 0), 0);
    close(test.calibration.ece, ece, 2e-6, `${name} ECE vs bins`);
    assert.equal(test.calibration.brier >= 0 && test.calibration.brier <= 1, true);
    // Validation metrics are evaluated at the validation-selected threshold.
    assert.equal(entry.validation.confusion.n, 219, name);
    assert.equal(entry.validation.confusion.tp + entry.validation.confusion.fp, entry.thresholdSelection.validation.selected.flagged, name);
  }
});

test('trivial baselines behave as no-skill references and the learned models beat them', () => {
  const constant = report.baselines['trivial-constant'];
  assert.equal(constant.test.flagged, 0, 'constant score below cost cutoff -> reviews nobody');
  assert.equal(constant.test.metrics.recall, 0);
  close(constant.test.prAuc, 55 / 364, 1e-6, 'constant score PR-AUC equals test prevalence');
  assert.ok(Math.abs(constant.validation.prAuc - 24 / 219) < 1e-6, 'validation PR-AUC equals validation prevalence');
  close(constant.test.cost.totalUsd, 45 * 55, 1e-6);
  assert.equal(constant.test.fixedValidationThreshold.flagged, 0);
  assert.equal(constant.test.fixedValidationThreshold.withinCapacity, true);

  const random = report.baselines['trivial-random-ranking'];
  assert.equal(random.test.flagged, 36, 'random priorities are over the cutoff, capacity caps the queue');
  assert.ok(random.test.metrics.recall > 0 && random.test.metrics.recall < 0.25, 'recall near capacity (10%)');
  assert.ok(random.test.metrics.precision > 0.1 && random.test.metrics.precision < 0.25, 'precision near prevalence');
  assert.ok(random.test.prAuc > 0.1 && random.test.prAuc < 0.25, 'PR-AUC near prevalence');
  assert.ok(random.test.cost.totalUsd > constant.test.cost.totalUsd - 100, 'random ranking saves little vs never-review');
  assert.equal(random.test.fixedValidationThreshold.withinCapacity, true, 'validation cutoff at 0.932 flags a small subset');

  const lr = report.baselines['logistic-regression'];
  const gbdt = report.baselines['gbdt-lite'];
  for (const learned of [lr, gbdt]) {
    assert.ok(learned.test.prAuc > random.test.prAuc + 0.2, 'learned model clearly beats no-skill PR-AUC');
    assert.ok(learned.test.metrics.recall > random.test.metrics.recall, 'learned model catches more positives at capacity');
    assert.ok(learned.test.metrics.precision > random.test.metrics.precision, 'learned model is more precise');
    assert.ok(learned.test.cost.totalUsd < constant.test.cost.totalUsd, 'learned model costs less than never-review');
  }
  assert.equal(lr.test.confusion.tp, 23);
  assert.equal(lr.test.confusion.fp, 13);
  assert.equal(lr.test.confusion.fn, 32);
  assert.equal(lr.test.confusion.tn, 296);
  close(lr.test.prAuc, 0.555826, 1e-6);
  close(lr.test.metrics.recall, 23 / 55, 1e-6);
  close(lr.test.metrics.precision, 23 / 36, 1e-6);
  close(lr.test.cost.totalUsd, 1656, 1e-6);
  assert.equal(gbdt.test.flagged, 36);
  close(gbdt.test.prAuc, 0.487324, 1e-6);
  // Negative result: with pre-registered hyperparameters the tree ensemble does
  // not beat the simpler linear model on validation or test here.
  assert.ok(gbdt.validation.prAuc < lr.validation.prAuc);
  assert.ok(gbdt.test.prAuc < lr.test.prAuc);
  assert.ok(gbdt.test.cost.totalUsd > lr.test.cost.totalUsd);
});

test('model selection and threshold selection use validation / unlabeled scores, not test labels', () => {
  // Rule: highest validation PR-AUC; ties prefer logistic-regression.
  const candidates = report.modelSelection.candidates;
  assert.deepEqual(candidates.map((c) => c.model), LEARNED_MODELS);
  for (const candidate of candidates) {
    close(candidate.validationPrAuc, report.baselines[candidate.model].validation.prAuc, 1e-6);
  }
  const best = [...candidates].sort((a, b) => b.validationPrAuc - a.validationPrAuc)[0];
  assert.equal(report.modelSelection.selected, best.model);
  assert.equal(best.model, 'logistic-regression');
  assert.equal(report.decision.model, 'logistic-regression');
  assert.equal(report.decision.threshold, report.baselines['logistic-regression'].test.threshold);
  assert.equal(report.decision.validationCutoff, report.baselines['logistic-regression'].thresholdSelection.validation.selected.threshold);
  assert.equal(report.decision.capacityCount, 36);
  assert.equal(report.decision.flaggedOnTest, 36);
  assert.equal(report.decision.withinTestCapacity, true);
  // Cost accounting at the operating point vs reference/oracle policies.
  close(report.decision.selectedCostUsd, 1656, 1e-6);
  close(report.decision.neverReviewCostUsd, 2475, 1e-6);
  close(report.decision.alwaysReviewCostUsd, 2184, 1e-6);
  close(report.decision.oracleAtCapacityCostUsd, 1071, 1e-6);
  assert.deepEqual(report.decision.oracle.confusion, { tp: 36, fp: 0, fn: 19, tn: 309, n: 364 });
  close(report.decision.oracle.recall, 36 / 55, 1e-6);
  assert.equal(report.decision.oracle.precision, 1);
  close(report.decision.savingsVsNeverReviewUsd, 2475 - 1656, 1e-6);
  close(report.decision.savingsVsAlwaysReviewUsd, 2184 - 1656, 1e-6);
  assert.ok(report.decision.selectedCostUsd >= report.decision.oracleAtCapacityCostUsd);
  assert.ok(report.decision.selectedCostUsd < report.decision.neverReviewCostUsd);
  assert.ok(report.decision.selectedCostUsd < report.decision.alwaysReviewCostUsd);
  // The fixed validation cutoff is a drift diagnostic and violates test capacity.
  const fixed = report.decision.fixedValidationThresholdDrift;
  assert.equal(fixed.withinTestCapacity, false);
  assert.equal(fixed.flaggedOnTest, 87);
  assert.equal(fixed.overCapacityBy, 51);
  assert.equal(fixed.capacityCount, 36);
  assert.equal(fixed.threshold, report.baselines['logistic-regression'].thresholdSelection.validation.selected.threshold);
  close(fixed.costUsd, 6 * 87 + 45 * 18, 1e-6);
  close(fixed.recall, 37 / 55, 1e-6);
  assert.equal(report.baselines['logistic-regression'].test.fixedValidationThreshold.withinCapacity, false);

  // Validation threshold-selection details: expected-cost rule, not actual labels.
  const selection = report.baselines['logistic-regression'].thresholdSelection.validation;
  assert.equal(selection.capacityCount, 21);
  assert.equal(selection.capacityBinds, true, 'unconstrained expected-cost optimum wants more than capacity');
  assert.equal(selection.selected.withinCapacity, true);
  assert.equal(selection.selected.flagged, 21);
  assert.equal(selection.unconstrained.withinCapacity, false);
  close(selection.costOptimalProbability, 6 / 45, 1e-6);
  close(selection.selected.expectedUsd, 846.274497, 1e-6);
  close(selection.referenceExpectedCosts.neverReviewUsd, 982.022937, 1e-6);
  assert.ok(selection.selected.expectedUsd < selection.referenceExpectedCosts.neverReviewUsd);
});

test('test-label perturbation cannot change preprocessing, training, model selection, or any threshold', () => {
  // Flip every test-window label (received_day >= 35) and re-run the full protocol.
  // Preprocessing is fit on train; models are fit on train; model selection and
  // both threshold selections (validation reference and capacity-controlled test
  // operating point) must be score-only and therefore unchanged. Only test-label-
  // dependent metrics/slices/drift should move.
  const perturbed = {
    meta: dataset.meta,
    rows: dataset.rows.map((row) => (row.received_day >= 35 ? { ...row, escalation: row.escalation === 1 ? 0 : 1 } : row)),
  };
  const flipped = runFrozenProtocol({ protocol, dataset: perturbed });
  assert.deepEqual(flipped.preprocessing, report.preprocessing, 'preprocessing unchanged');
  // The modelSelection block also displays each candidate's TEST PR-AUC for the
  // reader; test-label-dependent values may change, but the validation-based rule
  // inputs, selected model, and validation PR-AUC must not.
  assert.equal(flipped.modelSelection.selected, report.modelSelection.selected);
  assert.equal(flipped.modelSelection.rule, report.modelSelection.rule);
  assert.deepEqual(
    flipped.modelSelection.candidates.map((candidate) => [candidate.model, candidate.validationPrAuc]),
    report.modelSelection.candidates.map((candidate) => [candidate.model, candidate.validationPrAuc]),
  );
  assert.notDeepEqual(
    flipped.modelSelection.candidates.map((candidate) => candidate.testPrAuc),
    report.modelSelection.candidates.map((candidate) => candidate.testPrAuc),
  );
  assert.deepEqual(flipped.decision.validationCutoff, report.decision.validationCutoff);
  assert.deepEqual(flipped.decision.threshold, report.decision.threshold, 'capacity-controlled test cutoff is label-free');
  for (const name of BASELINE_NAMES) {
    assert.deepEqual(flipped.baselines[name].training, report.baselines[name].training, `${name} training unchanged`);
    assert.deepEqual(
      flipped.baselines[name].thresholdSelection,
      report.baselines[name].thresholdSelection,
      `${name} validation and test threshold selections unchanged`,
    );
    assert.equal(flipped.baselines[name].test.flagged, report.baselines[name].test.flagged, `${name} flagged count unchanged (scores unchanged)`);
    assert.equal(
      flipped.baselines[name].test.fixedValidationThreshold.flagged,
      report.baselines[name].test.fixedValidationThreshold.flagged,
    );
  }
  // Test metrics themselves must change (labels were flipped), so the perturbation was real.
  const before = report.baselines['logistic-regression'].test;
  const after = flipped.baselines['logistic-regression'].test;
  assert.notEqual(after.prAuc, before.prAuc);
  assert.notEqual(after.confusion.tp, before.confusion.tp);
  assert.notEqual(flipped.slices.summary.overall.positives, report.slices.summary.overall.positives);
  assert.notEqual(flipped.drift.label.test.prevalence, report.drift.label.test.prevalence);
  // Sizes and integrity are unchanged.
  assert.equal(flipped.dataset.rows, report.dataset.rows);
  assert.equal(flipped.dataset.splits.test.positives, 364 - 55);
});

test('held-out uncertainty is a deterministic account-clustered bootstrap and brackets the point estimate', () => {
  const test = report.baselines['logistic-regression'].test;
  const boot = test.uncertainty;
  assert.match(boot.method, /account-clustered/);
  assert.equal(boot.unit, 'account_id');
  assert.equal(boot.resamples, 500);
  assert.equal(boot.seed, 20261259);
  assert.equal(boot.groups, 42);
  assert.equal(boot.degenerateResamples, 0);
  const ci = boot.ci95;
  assert.deepEqual(Object.keys(ci).sort(), ['brier', 'costUsd', 'ece', 'f1', 'prAuc', 'precision', 'recall']);
  for (const key of Object.keys(ci)) {
    assert.equal(ci[key].length, 2);
    assert.ok(Number.isFinite(ci[key][0]) && Number.isFinite(ci[key][1]), `${key} finite`);
    assert.ok(ci[key][0] <= ci[key][1], `${key} ordered`);
  }
  // Point estimates fall inside the percentile intervals (they do for this frozen report).
  assert.ok(ci.prAuc[0] <= test.prAuc && test.prAuc <= ci.prAuc[1]);
  assert.ok(ci.recall[0] <= test.metrics.recall && test.metrics.recall <= ci.recall[1]);
  assert.ok(ci.precision[0] <= test.metrics.precision && test.metrics.precision <= ci.precision[1]);
  assert.ok(ci.f1[0] <= test.metrics.f1 && test.metrics.f1 <= ci.f1[1]);
  assert.ok(ci.brier[0] <= test.calibration.brier && test.calibration.brier <= ci.brier[1]);
  assert.ok(ci.ece[0] <= test.calibration.ece && test.calibration.ece <= ci.ece[1]);
  assert.ok(ci.costUsd[0] <= test.cost.totalUsd && test.cost.totalUsd <= ci.costUsd[1]);
  // CIs are wide (42 accounts); recall CI notably wider than the Wilson sanity check.
  assert.ok(ci.recall[1] - ci.recall[0] > 0.25);
  const wilson = boot.wilson95;
  assert.ok(wilson.recall[0] <= test.metrics.recall && test.metrics.recall <= wilson.recall[1]);
  assert.ok(wilson.precision[0] <= test.metrics.precision && test.metrics.precision <= wilson.precision[1]);
  assert.ok(ci.recall[1] - ci.recall[0] > (wilson.recall[1] - wilson.recall[0]) * 0.9, 'cluster CI is not narrower than naive binomial');
  // Other baselines also get uncertainty intervals.
  for (const name of BASELINE_NAMES) {
    const entry = report.baselines[name].test.uncertainty;
    assert.equal(entry.resamples, 500);
    assert.equal(entry.groups, 42);
    assert.ok(Array.isArray(entry.ci95.prAuc));
  }
});

test('drift report shows label shift, unseen-category/feature drift, score PSI, and calibration degradation', () => {
  const drift = report.drift;
  assert.equal(drift.label.train.positives, 57);
  assert.equal(drift.label.validation.positives, 24);
  assert.equal(drift.label.test.positives, 55);
  close(drift.label.testMinusTrainPp, (55 / 364 - 57 / 678) * 100, 1e-6);
  assert.ok(drift.summary.labelDriftPp > 6 && drift.summary.labelDriftPp < 7);
  assert.equal(drift.summary.maxFeaturePsi.field, 'channel');
  assert.equal(drift.summary.maxFeaturePsi.level, 'significant');
  const channel = drift.features.find((entry) => entry.field === 'channel');
  assert.equal(channel.testUnseenRows, 52);
  assert.equal(channel.testMissingRate > 0.05, true);
  assert.ok(channel.psiTestVsTrain > 1);
  assert.equal(drift.features.find((entry) => entry.field === 'prior_tickets_30d').psiLevelTestVsTrain, 'significant');
  const score = drift.score;
  assert.equal(score.psiLevel, 'significant');
  assert.ok(score.psiTestVsValidation > 0.5);
  assert.ok(score.testMean > score.validationMean, 'scores shifted upward');
  assert.ok(score.calibration.testEce > score.calibration.validationEce, 'calibration degraded on test');
  close(score.calibration.eceDelta, score.calibration.testEce - score.calibration.validationEce, 1e-6);
  close(score.calibration.testObservedPrevalence, 55 / 364, 1e-6);
  close(score.calibration.validationObservedPrevalence, 24 / 219, 1e-6);
  // Flags cover label shift, features, missingness, score PSI, and calibration.
  const flags = drift.summary.flags;
  assert.ok(flags.some((flag) => /label prevalence shifted \+6\.7pp/.test(flag)));
  assert.ok(flags.some((flag) => /feature channel PSI\(test vs train\)=1\.792/.test(flag)));
  assert.ok(flags.some((flag) => /unseen category rows in test: 52/.test(flag)));
  assert.ok(flags.some((flag) => /missing rate avg_response_latency_min shifted \+7\.1pp/.test(flag)));
  assert.ok(flags.some((flag) => /score PSI\(test vs validation\)=0\.646/.test(flag)));
  assert.ok(flags.some((flag) => /calibration gap widened: ECE 0\.018 on validation -> 0\.059 on test/.test(flag)));
});

test('error-slice analysis identifies weak missingness/unseen-channel slices at the operating point', () => {
  const slices = report.slices;
  assert.equal(slices.minSliceSize, 25);
  assert.equal(slices.minPositivesForRanking, 5);
  assert.equal(slices.tables.length, 6);
  // Every slice table partitions the test rows and confusion components.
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
    assert.deepEqual(totals, { n: 364, positives: 55, tp: 23, fp: 13, fn: 32, tn: 296 }, table.group);
    assert.ok(table.slices.every((slice) => slice.n > 0 && slice.positives >= 0));
  }
  const overall = slices.summary.overall;
  assert.deepEqual([overall.n, overall.positives, overall.tp, overall.fp, overall.fn, overall.tn], [364, 55, 23, 13, 32, 296]);
  close(overall.recall, 23 / 55, 1e-6);
  close(overall.precision, 23 / 36, 1e-6);
  close(overall.observedPrevalence, 55 / 364, 1e-6);
  // Worst eligible recall slice: rows with missing prior_tickets_30d (0/5 caught).
  const lowest = slices.summary.lowestRecall[0];
  assert.deepEqual([lowest.group, lowest.slice, lowest.n, lowest.positives, lowest.fn, lowest.recall], ['prior_tickets_band', 'missing', 38, 5, 5, 0]);
  assert.ok(slices.summary.lowestRecall.every((slice) => slice.smallSample === undefined && slice.positives >= 5 && slice.n >= 25));
  // Missingness-heavy rows are also weak: two_plus missing fields recall 1/8.
  const twoPlus = slices.tables.find((table) => table.group === 'missing_fields').slices.find((slice) => slice.slice === 'two_plus');
  assert.deepEqual([twoPlus.n, twoPlus.positives, twoPlus.tp, twoPlus.fn], [44, 8, 1, 7]);
  close(twoPlus.recall, 1 / 8, 1e-6);
  assert.ok(slices.summary.lowestRecall.some((slice) => slice.group === 'missing_fields' && slice.slice === 'two_plus'));
  // Unseen channel partner slice: partner recall 4/12 while precision is high.
  const partner = slices.summary.unseenChannelPartner;
  assert.deepEqual([partner.n, partner.positives, partner.tp, partner.fn, partner.fp], [52, 12, 4, 8, 1]);
  close(partner.recall, 4 / 12, 1e-6);
  close(partner.precision, 4 / 5, 1e-6);
  assert.equal(partner.smallSample, false);
  // Calibration gap is largest for the high-prior-ticket slice (under-predicted risk).
  const gap = slices.summary.largestCalibrationGap[0];
  assert.deepEqual([gap.group, gap.slice, gap.n, gap.positives], ['prior_tickets_band', 'high (5+)', 54, 25]);
  assert.ok(gap.calibrationGap > 0.1);
  // Small slices are explicitly flagged and excluded from rankings.
  assert.deepEqual(
    slices.summary.smallSlices.map((slice) => [slice.group, slice.slice, slice.n]),
    [
      ['channel', 'missing', 21],
      ['plan_tier', 'missing', 20],
      ['account_age_band', 'missing', 20],
    ],
  );
  // False-negative concentration and false-positive contributors.
  const topFn = slices.summary.topFalseNegativeSlices[0];
  assert.deepEqual([topFn.group, topFn.slice, topFn.fn], ['prior_tickets_band', 'mid (3-4)', 19]);
  close(topFn.fnShare, 19 / 32, 1e-6);
  assert.ok(slices.summary.topFalsePositiveSlices.every((slice) => slice.fp > 0));
  assert.equal(slices.summary.topFalsePositiveSlices[0].fp, 13);
});

test('runFrozenProtocol rejects non-synthetic data and wrong protocol versions', () => {
  assert.throws(
    () => runFrozenProtocol({ protocol: { ...protocol, protocol: 'other-protocol' }, dataset }),
    /protocol must be frozen-eval-v1/,
  );
  assert.throws(
    () => runFrozenProtocol({ protocol: { ...protocol, synthetic: false }, dataset }),
    /protocol must be marked synthetic/,
  );
  assert.throws(
    () => runFrozenProtocol({ protocol, dataset: { ...dataset, meta: { ...dataset.meta, synthetic: false } } }),
    /synthetic fixture/,
  );
  assert.throws(() => runFrozenProtocol({ protocol, dataset: { meta: dataset.meta, rows: [] } }), /non-empty/);
  const { protocol: loaded, dataset: loadedDataset } = loadFixtures();
  assert.equal(loaded.protocol, 'frozen-eval-v1');
  assert.equal(loadedDataset.rows.length, 1261);
});
