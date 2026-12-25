import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleLeakyReport, VALID_EVIDENCE_DISCLAIMER } from '../src/broken.mjs';
import { runFrozenProtocol } from '../src/pipeline.mjs';
import { protocol, dataset, expectedReport, expectedLeakyReport, close } from './helpers.mjs';

const frozenReport = runFrozenProtocol({ protocol, dataset });
const leaky = assembleLeakyReport({ protocol, dataset, frozenReport });

test('leaky diagnostics are labeled invalid evidence and never masquerade as the frozen report', () => {
  assert.deepEqual(leaky, expectedLeakyReport, 'leaky diagnostics are pinned in expected/leaky-report.v1.json');
  assert.equal(leaky.evidenceValid, false);
  assert.equal(leaky.synthetic, true);
  assert.equal(leaky.disclaimer, VALID_EVIDENCE_DISCLAIMER);
  assert.match(leaky.disclaimer, /INVALID EVIDENCE/);
  assert.match(leaky.howToUse, /frozen-protocol report is valid evidence/);
  assert.equal(leaky.frozenEvidence.valid, true);
  assert.equal(leaky.frozenEvidence.selectedModel, 'logistic-regression');
  assert.equal(leaky.frozenEvidence.testPrAuc, expectedReport.baselines['logistic-regression'].test.prAuc);
  assert.deepEqual(leaky.variants['frozen-protocol'].models['logistic-regression'].confusion, expectedReport.baselines['logistic-regression'].test.confusion);
  // Assembling leaky diagnostics does not mutate the frozen report.
  assert.deepEqual(frozenReport, expectedReport);
  // Only the frozen protocol and the narrow group-random comparator are flagged valid.
  assert.equal(leaky.variants['frozen-protocol'].evidenceValid, true);
  assert.match(leaky.variants['group-random-split'].evidenceValid, /random-population only/);
  for (const name of ['leaky-row-split-trainprep', 'leaky-random-split', 'leaky-target-encoding', 'test-tuned-threshold']) {
    assert.equal(leaky.variants[name].evidenceValid, false, `${name} is invalid evidence`);
  }
});

test('split integrity: frozen and group-random splits are clean; the row-random split leaks accounts and duplicate clusters', () => {
  const sd = leaky.splitDiagnostics;
  const fo = sd.frozenOverlap;
  assert.equal(fo.clean, true);
  assert.deepEqual(
    [fo.accountsInMultipleSplits, fo.clustersInMultipleSplits, fo.testRowsWithTrainAccount, fo.testRowsWithTrainCluster],
    [0, 0, 0, 0],
  );
  const go = sd.groupRandomOverlap;
  assert.equal(go.clean, true);
  assert.deepEqual(
    [go.accountsInMultipleSplits, go.clustersInMultipleSplits, go.testRowsWithTrainAccount, go.testRowsWithTrainCluster],
    [0, 0, 0, 0],
  );
  assert.equal(leaky.variants['group-random-split'].accountLevelSplit, true);
  assert.equal(leaky.variants['group-random-split'].timeCohortsMixedAcrossSplits, true);

  const lo = sd.leakyOwnRandomOverlap;
  assert.equal(lo.clean, false);
  assert.deepEqual(
    [lo.accountsInMultipleSplits, lo.clustersInMultipleSplits, lo.testRowsWithTrainAccount, lo.testRowsWithTrainCluster],
    [141, 85, 190, 41],
  );
  close(sd.leakyOwnRandomOverlap.testRowsWithTrainAccount / sd.sizes.leakyOwnRandomSplit.test, 1, 1e-12);
  // The ranked split sizes match the frozen protocol (678/219/364) and the random 70/15/15 split.
  assert.deepEqual(sd.sizes.frozen, { train: 678, validation: 219, test: 364 });
  assert.deepEqual(sd.sizes.leakyOwnRandomSplit, { train: 882, validation: 189, test: 190 });
  assert.deepEqual(sd.sizes.leakyPaired, { train: 882, validation: 189, test: 184 });
  assert.deepEqual(sd.sizes.groupRandom, { train: 885, validation: 192, test: 184 });
  assert.equal(sd.seed, 20261259);
  // When the leaky training set is scored on the common group-holdout test rows,
  // every test row shares an account with training and most share a duplicate cluster.
  const po = sd.pairedLeakOverlap;
  assert.deepEqual([po.testRowsWithTrainAccount, po.testRowsWithTrainCluster], [184, 140]);
  assert.equal(po.clean, false);
  assert.match(sd.note, /common paired test set is the group-random split test set/);
});

test('paired comparison on identical group-holdout test rows shows leakage inflation and a negative preprocessing result', () => {
  const pc = leaky.pairedComparison;
  assert.equal(pc.testRows, 184);
  assert.equal(pc.testPositives, 26);
  close(pc.testPrevalence, 26 / 184, 1e-6);
  assert.equal(pc.testAccounts, 21);
  assert.deepEqual(
    pc.results.map((result) => result.variant),
    ['group-random-split', 'leaky-row-split-trainprep', 'leaky-random-split', 'leaky-target-encoding'],
  );
  const [honest, splitOnly, splitPrep, targetEncoding] = pc.results;
  // Honest random-population reference.
  close(honest.logisticRegression.testPrAuc, 0.45251, 1e-6);
  close(honest.logisticRegression.testRocAuc, 0.757546, 1e-6);
  close(honest.gbdtLite.testPrAuc, 0.400989, 1e-6);
  close(honest.gbdtLite.testRocAuc, 0.749148, 1e-6);
  // Row-random split alone (same training-set size ~882 vs 885, same test rows) inflates both models.
  for (const key of ['logisticRegression', 'gbdtLite']) {
    assert.ok(splitOnly[key].testPrAuc > honest[key].testPrAuc, `${key}: split leak inflates PR-AUC`);
    assert.ok(splitOnly[key].testRocAuc > honest[key].testRocAuc, `${key}: split leak inflates ROC-AUC`);
    assert.ok(splitPrep[key].testPrAuc > honest[key].testPrAuc, `${key}: split+all-row prep inflates PR-AUC`);
    assert.ok(targetEncoding[key].testPrAuc > honest[key].testPrAuc, `${key}: target encoding inflates PR-AUC`);
  }
  // GBDT is hit harder by the split leak: +0.16 PR-AUC and +0.054 ROC-AUC.
  close(splitPrep.gbdtLite.testPrAuc - honest.gbdtLite.testPrAuc, 0.162449, 1e-6);
  close(splitPrep.logisticRegression.testPrAuc - honest.logisticRegression.testPrAuc, 0.040965, 1e-6);
  // Full-data label leakage adds more inflation on top of the split leak.
  assert.ok(targetEncoding.logisticRegression.testPrAuc > splitPrep.logisticRegression.testPrAuc);
  assert.ok(targetEncoding.gbdtLite.testPrAuc > splitPrep.gbdtLite.testPrAuc);
  close(targetEncoding.logisticRegression.testPrAuc - honest.logisticRegression.testPrAuc, 0.057348, 2e-6);
  close(targetEncoding.gbdtLite.testPrAuc - honest.gbdtLite.testPrAuc, 0.225997, 2e-6);
  // Deltas table agrees with results.
  assert.deepEqual(
    pc.deltasVsHonest.map((delta) => delta.variant),
    ['leaky-row-split-trainprep', 'leaky-random-split', 'leaky-target-encoding'],
  );
  for (const delta of pc.deltasVsHonest) {
    assert.ok(delta.logisticRegression.prAucDeltaVsHonest > 0);
    assert.ok(delta.gbdtLite.prAucDeltaVsHonest > 0);
  }
  close(pc.deltasVsHonest[0].logisticRegression.prAucDeltaVsHonest, splitOnly.logisticRegression.testPrAuc - honest.logisticRegression.testPrAuc, 1e-6);
  // Negative result: fitting preprocessing on all rows instead of train only changed
  // medians and vocabularies but moved paired test PR-AUC by less than 0.01 for both models.
  const prepDeltaLr = splitPrep.logisticRegression.testPrAuc - splitOnly.logisticRegression.testPrAuc;
  const prepDeltaGbdt = splitPrep.gbdtLite.testPrAuc - splitOnly.gbdtLite.testPrAuc;
  assert.ok(Math.abs(prepDeltaLr) < 0.01, `all-row preprocessing LR delta ${prepDeltaLr}`);
  assert.ok(Math.abs(prepDeltaGbdt) < 0.01, `all-row preprocessing GBDT delta ${prepDeltaGbdt}`);
  close(prepDeltaLr, 0.000552, 1e-6);
  close(prepDeltaGbdt, 0.002444, 1e-6);
  assert.match(pc.note, /SAME group-holdout test rows/);
  assert.match(pc.note, /training sets have comparable size/);
});

test('all-row preprocessing leakage is visible in fit counts, medians, and category vocabularies', () => {
  const pl = leaky.preprocessingLeak;
  assert.equal(pl.frozen.fitOn, 'train only');
  assert.equal(pl.frozen.fitRowCount, 678);
  assert.equal(pl.leakyAllRows.fitOn, 'all rows (train + validation + test)');
  assert.equal(pl.leakyAllRows.fitRowCount, 1261);
  assert.equal(pl.leakyTrainOnly.fitRowCount, 882);
  assert.equal(pl.groupRandom.fitRowCount, 885);
  assert.deepEqual(pl.frozen.channelCategories, ['chat', 'email', 'phone', 'web']);
  for (const entry of [pl.groupRandom, pl.leakyTrainOnly, pl.leakyAllRows]) {
    assert.ok(entry.channelCategories.includes('partner'), 'splits that mix time cohorts see the partner category');
  }
  assert.equal(pl.medianDiffs.length, 6);
  const refund = pl.medianDiffs.find((entry) => entry.field === 'refund_amount_usd');
  assert.deepEqual(refund, { field: 'refund_amount_usd', frozenTrainMedian: 16.26, leakyAllRowsMedian: 19.09, absoluteDiff: 2.83 });
  const prior = pl.medianDiffs.find((entry) => entry.field === 'prior_tickets_30d');
  assert.equal(prior.frozenTrainMedian, 2);
  assert.equal(prior.leakyAllRowsMedian, 3);
  assert.ok(pl.medianDiffs.every((entry) => entry.absoluteDiff > 0));
  // The all-row channel vocabulary includes partner even though the frozen one does not;
  // the unseen indicator column still exists in both (it is structural).
  assert.equal(pl.frozen.unseenChannelColumn, true);
  assert.equal(pl.leakyAllRows.unseenChannelColumn, true);
});

test('full-data account target encoding leaks every row label and is present only in the leaky variant', () => {
  const te = leaky.accountTargetEncoding;
  assert.equal(te.feature, 'account_target_rate__leaky_full_data');
  assert.equal(te.smoothing, 1);
  assert.equal(te.rowsWhoseOwnLabelEntersFeature, 1261);
  assert.equal(te.computedOnRows, 1261);
  assert.equal(te.accounts, 148);
  close(te.globalPrevalence, 0.107851, 1e-6);
  assert.match(te.note, /leakage-safe alternative/i);
  // All-row preprocessing sees the partner channel as a seen category, so the
  // leaky base matrix grows from 26 to 27 columns; the account rate makes it 28.
  assert.equal(leaky.variants['leaky-random-split'].featureCount, 27);
  assert.equal(leaky.variants['leaky-row-split-trainprep'].featureCount, 27);
  assert.equal(leaky.variants['leaky-target-encoding'].featureCount, 28, '27 leaky-preprocess features + the leaking account rate');
  assert.equal(leaky.variants['group-random-split'].featureCount, 27, 'group train mixes cohorts, so partner is a seen category (27 columns)');
  assert.ok(!expectedReport.preprocessing.featureNames.some((name) => name.includes('account_target_rate')));
  // Both models are inflated by the label-leaking feature (vs their own row-split scores).
  const splitPrep = leaky.variants['leaky-random-split'].models;
  const targetEncoding = leaky.variants['leaky-target-encoding'].models;
  close(targetEncoding['logistic-regression'].testPrAuc - splitPrep['logistic-regression'].testPrAuc, 0.016382, 1e-6);
  close(targetEncoding['gbdt-lite'].testPrAuc - splitPrep['gbdt-lite'].testPrAuc, 0.063548, 1e-6);
  assert.ok(targetEncoding['logistic-regression'].testRocAuc > splitPrep['logistic-regression'].testRocAuc);
  assert.ok(targetEncoding['gbdt-lite'].testRocAuc > splitPrep['gbdt-lite'].testRocAuc);
});

test('test-tuned threshold shows selection optimism and violates the frozen label-free rule', () => {
  const tt = leaky.variants['test-tuned-threshold'];
  assert.equal(tt.evidenceValid, false);
  assert.equal(tt.model, 'logistic-regression');
  assert.match(tt.description, /chosen on the TEST split/);
  assert.match(tt.selectionRule, /ACTUAL cost on the labelled test split/);
  // Frozen reference: capacity-controlled threshold 0.3042 flags 36/36 at $1656.
  close(tt.frozenOperatingTestThreshold, 0.304214, 1e-6);
  assert.equal(tt.frozenTestFlagged, 36);
  assert.equal(tt.frozenTestCostUsd, 1656);
  close(tt.frozenValidationThreshold, 0.214264, 1e-6);
  // Broken rule: choose cut with actual test labels; flags 34/36 and reports $1644.
  assert.equal(tt.testTunedFlagged, 34);
  assert.equal(tt.testTunedFlagged <= tt.capacityCount, true);
  assert.equal(tt.capacityCount, 36);
  close(tt.testTunedThreshold, 0.309643, 1e-6);
  assert.ok(tt.testTunedThreshold !== tt.frozenOperatingTestThreshold);
  assert.equal(tt.testTunedCostUsd, 1644);
  close(tt.costOptimismUsd, 12, 1e-6);
  close(tt.costOptimismUsd, tt.frozenTestCostUsd - tt.testTunedCostUsd, 1e-6);
  assert.ok(tt.costOptimismUsd >= 0, 'test-tuned cut is at least as cheap on test by construction');
  assert.deepEqual(tt.testTunedConfusion, { tp: 23, fp: 11, fn: 32, tn: 298, n: 364 });
  close(tt.testTunedRecall, 23 / 55, 1e-6);
  close(tt.testTunedPrecision, 23 / 34, 1e-6);
  // The optimism is small here because the frozen rule already flags near capacity;
  // the defect is that the test-tuned cut used labels the frozen rule never sees.
  assert.match(tt.note, /selection optimism/);
});

test('diagnoses are populated with the measured overlap, inflation, leakage, and optimism numbers', () => {
  assert.equal(leaky.diagnoses.length, 7);
  const text = leaky.diagnoses.join('\n');
  assert.match(text, /141 of 148 accounts span multiple splits and 85 near-duplicate clusters cross splits/);
  assert.match(text, /41 of 190 rows share a near-duplicate cluster/);
  assert.match(text, /184\/184 test rows have another row from the same account/);
  assert.match(text, /140\/184 share a near-duplicate cluster/);
  assert.match(text, /LR PR-AUC honest=0\.453; row split train-only preprocess=0\.493 \(\+0\.040\)/);
  assert.match(text, /GBDT PR-AUC honest=0\.401; row split train-only preprocess=0\.561 \(\+0\.160\)/);
  assert.match(text, /target encoding=0\.627 \(\+0\.226\)/);
  assert.match(text, /6 numeric median\(s\) changed/);
  assert.match(text, /did not visibly inflate test PR-AUC here/);
  assert.match(text, /every row's own label enters its account feature \(1261 rows; 148 accounts; smoothing=1\)/);
  assert.match(text, /optimism \$12\.00/);
  assert.match(text, /Group-random-split caveat/);
  assert.match(text, /random-population split only/);
  assert.match(text, /inflated random-population estimate/);
  // The frozen protocol remains the valid next-cohort evidence and is distinguished from random splits.
  assert.match(text, /frozen next-cohort test/);
  assert.ok(!text.includes('frozen protocol has leakage'));
});

test("leaky variants keep the frozen protocol's test set/scores separate from the paired test set", () => {
  const group = leaky.variants['group-random-split'];
  const leakySplit = leaky.variants['leaky-random-split'];
  const te = leaky.variants['leaky-target-encoding'];
  assert.equal(group.testRows, 184);
  assert.equal(leakySplit.testRows, 184);
  assert.equal(te.testRows, 184);
  assert.equal(group.testPositives, 26);
  assert.equal(leakySplit.testPositives, 26);
  assert.equal(te.testPositives, 26);
  // Frozen-protocol evidence stays on the 364-row test split.
  const fv = leaky.variants['frozen-protocol'];
  assert.equal(fv.testRows, 364);
  assert.equal(fv.testPositives, 55);
  assert.notEqual(fv.testPrevalence, group.testPrevalence);
  assert.equal(group.testSetSharedWithLeaky, true);
  assert.equal(leakySplit.testSetSharedWithLeaky, true);
  assert.equal(te.testSetSharedWithLeaky, true);
  // The leaky-row-split variants do not carry the frozen protocol's fixed-cutoff diagnostic.
  assert.equal(leakySplit.fixedValidationThreshold, undefined);
  assert.equal(leakySplit.overlap.testRowsWithTrainCluster, 140);
  assert.equal(leakySplit.allRowPreprocessing, true);
  assert.equal(leaky.variants['leaky-row-split-trainprep'].allRowPreprocessing, false);
});

test('assembleLeakyReport validates protocol/dataset and is deterministic', () => {
  const again = assembleLeakyReport({ protocol, dataset, frozenReport });
  assert.deepEqual(again, leaky);
  assert.throws(() => assembleLeakyReport({ protocol: { ...protocol, protocol: 'x' }, dataset, frozenReport }), /protocol/);
  assert.throws(() => assembleLeakyReport({ protocol, dataset: { ...dataset, meta: { ...dataset.meta, synthetic: false } }, frozenReport }), /synthetic/);
});
