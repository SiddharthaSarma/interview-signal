// Deliberately leaky / broken diagnostic variants for the classical-ML lab.
//
// NOTHING IN THIS FILE IS VALID EVIDENCE FOR THE SHIP DECISION. Every variant
// here is a common evaluation mistake that makes a model look better than it
// should on held-out data, or an invalid comparator. They exist so learners can
// reproduce the inflation and diagnose the mechanism rather than only reading
// that "leakage is bad".
//
// Design of the paired comparison:
//   - COMMON TEST SET = the group-random split's test rows (184 rows, 26
//     positives, 14.1% prevalence; whole accounts, 21 of them, disjoint from the
//     group-random training accounts).
//   - group-random-split (honest): train/val/test accounts are disjoint, train
//     includes 885 rows; preprocessing and vocabulary fit on its train only.
//   - leaky row-split variants: train on the 882 rows of the random ROW-level
//     70/15/15 split, then score the SAME 184 common test rows. Because the
//     split was row-level, 184/184 common test rows have another row from the
//     same account in the leaky training set and 140/184 share a near-duplicate
//     cluster with it. Training-set sizes are comparable (885 vs 882), so the
//     paired difference isolates leakage rather than data volume.
//   - leaky-row-split-trainprep: row-random split only; preprocessing fit on
//     train only.
//   - leaky-random-split: row-random split + preprocessing fit on ALL rows
//     (train+validation+test) instead of train only (evaluation-statistic leak).
//   - leaky-target-encoding: adds an account-level target-encoding feature
//     (smoothed escalation rate) computed on ALL rows before splitting, so
//     every row's own label enters its feature: label leakage.
//   - test-tuned-threshold: the frozen-protocol model is kept, but the
//     operating threshold is chosen on the TEST split by minimizing ACTUAL
//     test cost under test capacity. The frozen rule uses only scores, costs,
//     and capacity; using test labels to pick the cut is a selection leak.
//
// The random row split's OWN test rows (190 rows, 15 positives, 7.9%) are shown
// in the split-integrity diagnostics to expose account/cluster overlap, but are
// not used for the paired metric comparison (scoring the leaky and honest
// models on different test sets would confound leakage with test-set sampling
// noise and prevalence differences).
//
// `assembleLeakyReport` runs the frozen protocol alongside these variants and
// quantifies overlap, paired prediction inflation, and threshold optimism.
// `run-leaky.mjs` prints the pinned summary.

import { cleanDataset } from './clean.mjs';
import { freezeSplit, overlapReport } from './split.mjs';
import { fitPreprocessor, transformRows, preprocessorAudit } from './preprocess.mjs';
import { fitLogisticRegression, predictScores as predictLogistic } from './models/logistic.mjs';
import { fitGbdt, predictScores as predictGbdt } from './models/gbdt.mjs';
import { selectThreshold, evaluateThreshold, validateCapacityRate, validateCosts, capacityCount } from './threshold.mjs';
import { evaluatePolicy } from './evaluate.mjs';
import { shuffle, mulberry32 } from './rng.mjs';
import { roundDeep } from './round.mjs';

export const VALID_EVIDENCE_DISCLAIMER =
  'INVALID EVIDENCE: these variants are deliberately leaky or broken diagnostics. Never cite them as model performance or use them for the ship decision; the frozen-protocol report is the only valid evidence for the next-cohort decision.';

function randomRowSplit(rows, protocol) {
  const config = protocol.leakyDiagnostics.randomSplit;
  if (!config || !Number.isInteger(config.seed)) throw new Error('protocol.leakyDiagnostics.randomSplit is missing');
  const n = rows.length;
  const trainEnd = Math.floor(config.train * n);
  const validationEnd = Math.floor((config.train + config.validation) * n);
  const rng = mulberry32(config.seed);
  const order = shuffle(
    rows.map((_, index) => index),
    rng,
  );
  return {
    split: {
      train: order.slice(0, trainEnd).map((index) => rows[index]),
      validation: order.slice(trainEnd, validationEnd).map((index) => rows[index]),
      test: order.slice(validationEnd).map((index) => rows[index]),
    },
    ratios: config,
    seed: config.seed,
  };
}

/**
 * Random split at the ACCOUNT level: whole accounts (and therefore whole
 * near-duplicate clusters) are shuffled and assigned to train/validation/test
 * until the 70/15/15 row-count targets are met. Accounts never cross splits,
 * but days/cohorts do (train and test both mix early and late cohorts).
 */
function groupRandomSplit(rows, protocol) {
  const config = protocol.leakyDiagnostics.randomSplit;
  const n = rows.length;
  const trainTarget = Math.floor(config.train * n);
  const validationTarget = Math.floor((config.train + config.validation) * n);
  const byAccount = new Map();
  for (const row of rows) {
    if (!byAccount.has(row.account_id)) byAccount.set(row.account_id, []);
    byAccount.get(row.account_id).push(row);
  }
  const accountIds = shuffle([...byAccount.keys()].sort(), mulberry32(config.seed + 1)); // distinct stream from row split
  const split = { train: [], validation: [], test: [] };
  let trainCount = 0;
  let validationCount = 0;
  for (const account of accountIds) {
    const accountRows = byAccount.get(account);
    if (trainCount < trainTarget) {
      split.train.push(...accountRows);
      trainCount += accountRows.length;
    } else if (trainCount + validationCount < validationTarget) {
      split.validation.push(...accountRows);
      validationCount += accountRows.length;
    } else {
      split.test.push(...accountRows);
    }
  }
  for (const name of ['train', 'validation', 'test']) {
    if (split[name].length === 0) throw new Error(`group random split produced an empty ${name} split`);
    split[name].sort((a, b) => (a.record_id < b.record_id ? -1 : a.record_id > b.record_id ? 1 : 0));
  }
  return { split, seed: config.seed + 1 };
}

function fitAndEvaluateVariant({ split, X, protocol, label, description, evidenceValid, extra = null }) {
  const capacityRate = validateCapacityRate(protocol.decisionPolicy.capacityRate);
  const costs = validateCosts(protocol.decisionPolicy);
  const trainY = split.train.map((row) => row.escalation);
  const validationY = split.validation.map((row) => row.escalation);
  const testY = split.test.map((row) => row.escalation);
  const logistic = fitLogisticRegression(X.train, trainY, protocol.baselines['logistic-regression'].hyperparameters);
  const gbdt = fitGbdt(X.train, trainY, protocol.baselines['gbdt-lite'].hyperparameters);
  const rawScores = {
    'logistic-regression': {
      validation: predictLogistic(logistic, X.validation),
      test: predictLogistic(logistic, X.test),
    },
    'gbdt-lite': {
      validation: predictGbdt(gbdt, X.validation),
      test: predictGbdt(gbdt, X.test),
    },
  };
  const selectionOptions = {
    capacityRate,
    reviewCostUsd: costs.reviewCostUsd,
    missedEscalationCostUsd: costs.missedEscalationCostUsd,
  };
  const models = {};
  for (const name of ['logistic-regression', 'gbdt-lite']) {
    const validationSelection = selectThreshold(rawScores[name].validation, selectionOptions);
    const validationEvaluation = evaluatePolicy({
      yTrue: validationY,
      scores: rawScores[name].validation,
      threshold: validationSelection.selected.threshold,
      costs,
      bins: protocol.calibration.bins,
    });
    // Same capacity-controlled policy as the frozen protocol: cutoff derived
    // from unlabeled test scores using the frozen expected-cost/capacity rule.
    const testSelection = selectThreshold(rawScores[name].test, selectionOptions);
    const testEvaluation = evaluatePolicy({
      yTrue: testY,
      scores: rawScores[name].test,
      threshold: testSelection.selected.threshold,
      costs,
      bins: protocol.calibration.bins,
    });
    models[name] = {
      validationThreshold: validationSelection.selected.threshold,
      validationPrAuc: validationEvaluation.prAuc,
      testThreshold: testSelection.selected.threshold,
      capacityCount: testSelection.capacityCount,
      flagged: testEvaluation.confusion.tp + testEvaluation.confusion.fp,
      testPrAuc: testEvaluation.prAuc,
      testRocAuc: testEvaluation.rocAuc,
      confusion: testEvaluation.confusion,
      precision: testEvaluation.metrics.precision,
      recall: testEvaluation.metrics.recall,
      f1: testEvaluation.metrics.f1,
      costUsd: testEvaluation.cost.totalUsd,
      savingsVsNeverReviewUsd: testEvaluation.cost.savingsVsNeverReviewUsd,
      ece: testEvaluation.calibration.ece,
    };
  }
  return {
    label: label ?? null,
    description,
    evidenceValid,
    ...(extra ?? {}),
    trainRows: split.train.length,
    validationRows: split.validation.length,
    testRows: split.test.length,
    testPositives: testY.reduce((sum, value) => sum + value, 0),
    testPrevalence: testY.reduce((sum, value) => sum + value, 0) / testY.length,
    models,
  };
}

function frozenVariantFromReport(frozenReport) {
  const models = {};
  for (const name of ['logistic-regression', 'gbdt-lite']) {
    const entry = frozenReport.baselines[name];
    const test = entry.test;
    models[name] = {
      validationThreshold: entry.thresholdSelection.validation.selected.threshold,
      validationPrAuc: entry.validation.prAuc,
      testThreshold: test.threshold,
      capacityCount: test.capacityCount,
      flagged: test.flagged,
      testPrAuc: test.prAuc,
      testRocAuc: test.rocAuc,
      confusion: test.confusion,
      precision: test.metrics.precision,
      recall: test.metrics.recall,
      f1: test.metrics.f1,
      costUsd: test.cost.totalUsd,
      savingsVsNeverReviewUsd: test.cost.savingsVsNeverReviewUsd,
      ece: test.calibration.ece,
    };
  }
  return {
    label: 'frozen-protocol',
    evidenceValid: true,
    scope:
      'Honest estimate for the next-cohort decision: group+time split, account/cluster integrity, train-only preprocessing, capacity-controlled operating point re-derived from unlabeled test scores.',
    description:
      'Frozen protocol: group+time split with account/cluster integrity, train-only preprocessing, test labels untouched by fitting/selection/thresholding, capacity-controlled expected-cost cutoff.',
    selectedModel: frozenReport.modelSelection.selected,
    trainRows: frozenReport.dataset.splits.train.rows,
    validationRows: frozenReport.dataset.splits.validation.rows,
    testRows: frozenReport.dataset.splits.test.rows,
    testPositives: frozenReport.dataset.splits.test.positives,
    testPrevalence: frozenReport.dataset.splits.test.prevalence,
    models,
  };
}

/**
 * Broken threshold rule: minimize ACTUAL cost on labelled data under capacity.
 * Used only to show test-set threshold optimism; the frozen rule uses expected
 * cost from scores and never sees labels.
 */
function actualCostThresholdSelection(yTrue, scores, { capacityRate, reviewCostUsd, missedEscalationCostUsd }) {
  const capacity = capacityCount(yTrue.length, capacityRate);
  const costs = { reviewCostUsd, missedEscalationCostUsd };
  const unique = [...new Set(scores)].sort((a, b) => a - b);
  const candidates = [...unique, unique[unique.length - 1] + 1];
  let best = null;
  for (const threshold of candidates) {
    const evaluated = evaluateThreshold(yTrue, scores, threshold, costs);
    const flagged = evaluated.confusion.tp + evaluated.confusion.fp;
    if (flagged > capacity) continue;
    if (
      best === null ||
      evaluated.cost.totalUsd < best.evaluated.cost.totalUsd - 1e-9 ||
      (Math.abs(evaluated.cost.totalUsd - best.evaluated.cost.totalUsd) <= 1e-9 && threshold > best.threshold)
    ) {
      best = { threshold, evaluated, flagged };
    }
  }
  return best;
}

/**
 * Run every leaky/broken variant and assemble the diagnostic report.
 *
 * @param {object} args
 * @param {object} args.protocol frozen protocol fixture
 * @param {{meta: object, rows: object[]}} args.dataset synthetic dirty fixture
 * @param {object} args.frozenReport output of runFrozenProtocol
 */
export function assembleLeakyReport({ protocol, dataset, frozenReport }) {
  if (!protocol || protocol.protocol !== 'frozen-eval-v1' || protocol.synthetic !== true) {
    throw new Error('protocol must be frozen-eval-v1 and marked synthetic');
  }
  if (!frozenReport || frozenReport.lab !== 'classical-ml-baseline') throw new Error('frozenReport must be a classical-ml-baseline report');
  const cleaned = cleanDataset(dataset);
  const frozenSplit = freezeSplit(cleaned, protocol);
  const frozenOverlap = overlapReport(frozenSplit);

  // The random row split (its own test rows are diagnostic only).
  const random = randomRowSplit(cleaned, protocol);
  const leakyOverlap = overlapReport(random.split);

  // The honest random-population comparator: whole accounts, train-only preprocessing.
  const group = groupRandomSplit(cleaned, protocol);
  const groupOverlap = overlapReport(group.split);
  const commonTest = group.split.test;

  // Leaky variants train on the row-random train/validation and are scored on
  // the SAME group-holdout test rows as the honest comparator.
  const pairedLeakySplit = { train: random.split.train, validation: random.split.validation, test: commonTest };
  const pairedLeakOverlap = overlapReport(pairedLeakySplit);

  const capacityRate = validateCapacityRate(protocol.decisionPolicy.capacityRate);
  const costs = validateCosts(protocol.decisionPolicy);
  const smoothing = protocol.leakyDiagnostics.targetEncodingSmoothing;

  // ---- Group-random honest comparator: whole accounts, train-only preprocessing. ----
  const groupPreprocessor = fitPreprocessor(group.split.train);
  const groupX = {
    train: transformRows(groupPreprocessor, group.split.train).X,
    validation: transformRows(groupPreprocessor, group.split.validation).X,
    test: transformRows(groupPreprocessor, group.split.test).X,
  };
  const groupRandomVariant = fitAndEvaluateVariant({
    split: group.split,
    X: groupX,
    protocol,
    label: 'group-random-split',
    evidenceValid: 'random-population only; ignores time drift and is not a substitute for the frozen time split',
    description:
      'Random split at the ACCOUNT level (whole accounts / near-duplicate clusters assigned to one split) with train-only preprocessing. Honest for a random-population split, but train and test mix all time cohorts, so it does not estimate next-cohort performance and cannot replace the frozen protocol. Serves as the honest baseline for the paired leakage comparison.',
    extra: {
      accountLevelSplit: true,
      timeCohortsMixedAcrossSplits: true,
      seed: group.seed,
      overlap: groupOverlap,
      featureCount: groupX.train[0].length,
      testSetSharedWithLeaky: true,
    },
  });

  // ---- 1. Row-random split + train-only preprocessing (isolates split leakage). ----
  const trainOnlyPreprocessor = fitPreprocessor(random.split.train);
  const trainOnlyX = {
    train: transformRows(trainOnlyPreprocessor, random.split.train).X,
    validation: transformRows(trainOnlyPreprocessor, random.split.validation).X,
    test: transformRows(trainOnlyPreprocessor, commonTest).X,
  };
  const rowSplitTrainPrepVariant = fitAndEvaluateVariant({
    split: pairedLeakySplit,
    X: trainOnlyX,
    protocol,
    label: 'leaky-row-split-trainprep',
    evidenceValid: false,
    description:
      'Row-random 70/15/15 split: train on 882 random rows and score the SAME 184 group-holdout test rows as the honest comparator. Accounts and near-duplicate clusters are shared across train/test; preprocessing is fit on train only, isolating the split leak.',
    extra: {
      rowLevelSplit: true,
      allRowPreprocessing: false,
      seed: random.seed,
      overlap: pairedLeakOverlap,
      featureCount: trainOnlyX.train[0].length,
      testSetSharedWithLeaky: true,
    },
  });

  // ---- 2. Row-random split + all-row preprocessing (adds evaluation-statistic leak). ----
  const allPreprocessor = fitPreprocessor(cleaned); // all 1261 rows: train+validation+test
  const allX = {
    train: transformRows(allPreprocessor, random.split.train).X,
    validation: transformRows(allPreprocessor, random.split.validation).X,
    test: transformRows(allPreprocessor, commonTest).X,
  };
  const randomSplitVariant = fitAndEvaluateVariant({
    split: pairedLeakySplit,
    X: allX,
    protocol,
    label: 'leaky-random-split',
    evidenceValid: false,
    description:
      'Row-random 70/15/15 split scored on the SAME 184 group-holdout test rows, and imputers, scalers, and vocabularies fit on ALL 1261 rows (train+validation+test) instead of train only.',
    extra: {
      rowLevelSplit: true,
      allRowPreprocessing: true,
      seed: random.seed,
      overlap: pairedLeakOverlap,
      featureCount: allX.train[0].length,
      testSetSharedWithLeaky: true,
    },
  });

  // ---- Preprocessing leakage comparison vs the frozen preprocessor. ----
  const frozenAudit = frozenReport.preprocessing;
  const allAudit = preprocessorAudit(allPreprocessor);
  const frozenByField = new Map(frozenAudit.numeric.map((entry) => [entry.field, entry]));
  const medianDiffs = [];
  for (const entry of allAudit.numeric) {
    const frozen = frozenByField.get(entry.field);
    if (!frozen) continue;
    const diff = entry.median - frozen.median;
    if (Math.abs(diff) > 1e-12) {
      medianDiffs.push({
        field: entry.field,
        frozenTrainMedian: frozen.median,
        leakyAllRowsMedian: entry.median,
        absoluteDiff: Math.abs(diff),
      });
    }
  }
  const frozenChannel = frozenAudit.categorical.find((entry) => entry.field === 'channel');
  const allChannel = allAudit.categorical.find((entry) => entry.field === 'channel');
  const groupChannel = preprocessorAudit(groupPreprocessor).categorical.find((entry) => entry.field === 'channel');
  const trainOnlyChannel = preprocessorAudit(trainOnlyPreprocessor).categorical.find((entry) => entry.field === 'channel');

  // ---- 3. Full-data account target encoding on top of the row split. ----
  const accountTotals = new Map();
  let globalPositives = 0;
  for (const row of cleaned) {
    globalPositives += row.escalation;
    if (!accountTotals.has(row.account_id)) accountTotals.set(row.account_id, { sum: 0, count: 0 });
    const entry = accountTotals.get(row.account_id);
    entry.sum += row.escalation;
    entry.count += 1;
  }
  const globalPrevalence = globalPositives / cleaned.length;
  const accountRate = new Map();
  for (const [account, entry] of accountTotals.entries()) {
    accountRate.set(account, (entry.sum + smoothing * globalPrevalence) / (entry.count + smoothing));
  }
  const appendTargetFeature = (X, rows) => X.map((row, index) => [...row, accountRate.get(rows[index].account_id)]);
  const targetEncodingVariant = fitAndEvaluateVariant({
    split: pairedLeakySplit,
    X: {
      train: appendTargetFeature(allX.train, random.split.train),
      validation: appendTargetFeature(allX.validation, random.split.validation),
      test: appendTargetFeature(allX.test, commonTest),
    },
    protocol,
    label: 'leaky-target-encoding',
    evidenceValid: false,
    description:
      "Row-random split scored on the SAME 184 group-holdout test rows, all-row preprocessing, plus an account-level smoothed escalation rate computed on ALL 1261 rows before splitting. Every row's own label enters its feature and accounts are shared across splits: label leakage, not a usable feature.",
    extra: {
      rowLevelSplit: true,
      allRowPreprocessing: true,
      targetEncoding: {
        feature: 'account_target_rate__leaky_full_data',
        smoothing,
        globalPrevalence,
        rowsWhoseOwnLabelEntersFeature: cleaned.length,
        computedOnRows: cleaned.length,
        accounts: accountRate.size,
        note: 'A leakage-safe alternative would compute out-of-fold rates on train only or omit the account feature; the frozen protocol excludes account_id entirely.',
      },
      featureCount: allX.train[0].length + 1,
      overlap: pairedLeakOverlap,
      testSetSharedWithLeaky: true,
    },
  });

  // ---- 4. Test-tuned threshold on the frozen model (threshold-selection leak). ----
  const selected = frozenReport.modelSelection.selected;
  const frozenPre = fitPreprocessor(frozenSplit.train);
  const frozenTrainX = transformRows(frozenPre, frozenSplit.train).X;
  const frozenTestX = transformRows(frozenPre, frozenSplit.test).X;
  const frozenTrainY = frozenSplit.train.map((row) => row.escalation);
  const frozenTestY = frozenSplit.test.map((row) => row.escalation);
  const selectedTestScores =
    selected === 'logistic-regression'
      ? predictLogistic(
          fitLogisticRegression(frozenTrainX, frozenTrainY, protocol.baselines['logistic-regression'].hyperparameters),
          frozenTestX,
        )
      : predictGbdt(fitGbdt(frozenTrainX, frozenTrainY, protocol.baselines['gbdt-lite'].hyperparameters), frozenTestX);
  const testTuned = actualCostThresholdSelection(frozenTestY, selectedTestScores, {
    capacityRate,
    reviewCostUsd: costs.reviewCostUsd,
    missedEscalationCostUsd: costs.missedEscalationCostUsd,
  });
  const frozenSelectedTest = frozenReport.baselines[selected].test;
  const frozenTestOperatingCost = frozenSelectedTest.cost.totalUsd;
  const testTunedVariant = {
    evidenceValid: false,
    model: selected,
    description:
      'Frozen-protocol model and preprocessing, but the operating threshold is chosen on the TEST split by minimizing ACTUAL test cost under test capacity (a labelled selection rule). The frozen rule uses only scores, costs, and capacity; choosing on test labels makes reported test cost optimistically low by construction and is not a valid estimate of future performance.',
    selectionRule: 'minimize ACTUAL cost on the labelled test split subject to flagged <= test capacity; ties prefer higher threshold',
    frozenValidationThreshold: frozenSelectedTest.fixedValidationThreshold.threshold,
    frozenOperatingTestThreshold: frozenSelectedTest.threshold,
    frozenTestFlagged: frozenSelectedTest.flagged,
    frozenTestCostUsd: frozenTestOperatingCost,
    frozenTestRecall: frozenSelectedTest.metrics.recall,
    frozenTestPrecision: frozenSelectedTest.metrics.precision,
    testTunedThreshold: testTuned.threshold,
    testTunedFlagged: testTuned.flagged,
    capacityCount: frozenSelectedTest.capacityCount,
    testTunedCostUsd: testTuned.evaluated.cost.totalUsd,
    testTunedRecall: testTuned.evaluated.metrics.recall,
    testTunedPrecision: testTuned.evaluated.metrics.precision,
    testTunedConfusion: testTuned.evaluated.confusion,
    costOptimismUsd: frozenTestOperatingCost - testTuned.evaluated.cost.totalUsd,
    note: 'A test-tuned cut is guaranteed to be at least as cheap on test as the frozen capacity-controlled cut; the apparent gain is selection optimism, not model improvement.',
  };

  const frozenVariant = frozenVariantFromReport(frozenReport);

  // ---- Paired comparison on the SAME group-holdout test rows. ----
  const pairedVariants = [groupRandomVariant, rowSplitTrainPrepVariant, randomSplitVariant, targetEncodingVariant];
  const pairedResults = pairedVariants.map((variant) => ({
    variant: variant.label,
    valid: variant.evidenceValid,
    logisticRegression: {
      testPrAuc: variant.models['logistic-regression'].testPrAuc,
      testRocAuc: variant.models['logistic-regression'].testRocAuc,
    },
    gbdtLite: {
      testPrAuc: variant.models['gbdt-lite'].testPrAuc,
      testRocAuc: variant.models['gbdt-lite'].testRocAuc,
    },
  }));
  const honestResult = pairedResults[0];
  const pairedDeltas = pairedResults.slice(1).map((result) => ({
    variant: result.variant,
    logisticRegression: {
      prAucDeltaVsHonest: result.logisticRegression.testPrAuc - honestResult.logisticRegression.testPrAuc,
      rocAucDeltaVsHonest: result.logisticRegression.testRocAuc - honestResult.logisticRegression.testRocAuc,
    },
    gbdtLite: {
      prAucDeltaVsHonest: result.gbdtLite.testPrAuc - honestResult.gbdtLite.testPrAuc,
      rocAucDeltaVsHonest: result.gbdtLite.testRocAuc - honestResult.gbdtLite.testRocAuc,
    },
  }));
  const pairedComparison = {
    testRows: commonTest.length,
    testPositives: groupRandomVariant.testPositives,
    testPrevalence: groupRandomVariant.testPrevalence,
    testAccounts: new Set(commonTest.map((row) => row.account_id)).size,
    note:
      'All four variants below are trained and evaluated on the SAME group-holdout test rows (same prevalence, 21 whole accounts), and the honest and leaky training sets have comparable size (885 vs 882 rows), so paired differences isolate leakage rather than data volume or test-set sampling noise. The leaky training set still contains other rows from the test accounts and near-duplicate copies, exactly as a row-level random split would.',
    results: pairedResults,
    deltasVsHonest: pairedDeltas,
  };

  const lr = (variant) => variant.models['logistic-regression'];
  const gb = (variant) => variant.models['gbdt-lite'];
  const fmt = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;
  const accountTotal = new Set(cleaned.map((row) => row.account_id)).size;
  const commonTestPositives = pairedComparison.testPositives;

  const diagnoses = [
    `Row-random split: ${leakyOverlap.accountsInMultipleSplits} of ${accountTotal} accounts span multiple splits and ${leakyOverlap.clustersInMultipleSplits} near-duplicate clusters cross splits; in its own test set, ${leakyOverlap.testRowsWithTrainCluster} of ${random.split.test.length} rows share a near-duplicate cluster with a training row and ${leakyOverlap.testRowsWithTrainAccount} share an account. When the leaky training set is scored on the common group-holdout test rows, ${pairedLeakOverlap.testRowsWithTrainAccount}/${commonTest.length} test rows have another row from the same account in the leaky training set and ${pairedLeakOverlap.testRowsWithTrainCluster}/${commonTest.length} share a near-duplicate cluster. Frozen: ${frozenOverlap.testRowsWithTrainAccount}/${frozenOverlap.testRowsWithTrainCluster}; group-random honest: ${groupOverlap.testRowsWithTrainAccount}/${groupOverlap.testRowsWithTrainCluster} (accounts/clusters crossing: frozen ${frozenOverlap.accountsInMultipleSplits}/${frozenOverlap.clustersInMultipleSplits}, group-random ${groupOverlap.accountsInMultipleSplits}/${groupOverlap.clustersInMultipleSplits}).`,
    `Paired leakage inflation on the SAME ${pairedComparison.testRows} test rows (${commonTestPositives} positives, prevalence ${(pairedComparison.testPrevalence * 100).toFixed(1)}%; training sets 885 honest vs 882 leaky): LR PR-AUC honest=${lr(groupRandomVariant).testPrAuc.toFixed(3)}; row split train-only preprocess=${lr(rowSplitTrainPrepVariant).testPrAuc.toFixed(3)} (${fmt(lr(rowSplitTrainPrepVariant).testPrAuc - lr(groupRandomVariant).testPrAuc)}); row split + all-row preprocess=${lr(randomSplitVariant).testPrAuc.toFixed(3)} (${fmt(lr(randomSplitVariant).testPrAuc - lr(groupRandomVariant).testPrAuc)}); target encoding=${lr(targetEncodingVariant).testPrAuc.toFixed(3)} (${fmt(lr(targetEncodingVariant).testPrAuc - lr(groupRandomVariant).testPrAuc)}). GBDT PR-AUC honest=${gb(groupRandomVariant).testPrAuc.toFixed(3)}; row split train-only preprocess=${gb(rowSplitTrainPrepVariant).testPrAuc.toFixed(3)} (${fmt(gb(rowSplitTrainPrepVariant).testPrAuc - gb(groupRandomVariant).testPrAuc)}); row split + all-row preprocess=${gb(randomSplitVariant).testPrAuc.toFixed(3)} (${fmt(gb(randomSplitVariant).testPrAuc - gb(groupRandomVariant).testPrAuc)}); target encoding=${gb(targetEncodingVariant).testPrAuc.toFixed(3)} (${fmt(gb(targetEncodingVariant).testPrAuc - gb(groupRandomVariant).testPrAuc)}). ROC-AUC (honest -> row-split-only -> target-encoding): LR ${lr(groupRandomVariant).testRocAuc.toFixed(3)} -> ${lr(rowSplitTrainPrepVariant).testRocAuc.toFixed(3)} -> ${lr(targetEncodingVariant).testRocAuc.toFixed(3)}; GBDT ${gb(groupRandomVariant).testRocAuc.toFixed(3)} -> ${gb(rowSplitTrainPrepVariant).testRocAuc.toFixed(3)} -> ${gb(targetEncodingVariant).testRocAuc.toFixed(3)}.`,
    `All-row preprocessing: imputers/scalers/vocabularies fit on ${cleaned.length} rows instead of ${frozenSplit.train.length} training rows; ${medianDiffs.length} numeric median(s) changed (e.g. refund_amount_usd ${medianDiffs.find((entry) => entry.field === 'refund_amount_usd')?.frozenTrainMedian ?? 'n/a'} -> ${medianDiffs.find((entry) => entry.field === 'refund_amount_usd')?.leakyAllRowsMedian ?? 'n/a'}); channel vocabularies: frozen [${(frozenChannel?.categories ?? []).join(', ')}], group-random train [${(groupChannel?.categories ?? []).join(', ')}], row-split train-only [${(trainOnlyChannel?.categories ?? []).join(', ')}], all-row [${(allChannel?.categories ?? []).join(', ')}]. Effect on paired test PR-AUC: LR ${lr(rowSplitTrainPrepVariant).testPrAuc === lr(randomSplitVariant).testPrAuc ? 'unchanged' : `${lr(rowSplitTrainPrepVariant).testPrAuc.toFixed(3)} -> ${lr(randomSplitVariant).testPrAuc.toFixed(3)}`}, GBDT ${gb(rowSplitTrainPrepVariant).testPrAuc.toFixed(3)} -> ${gb(randomSplitVariant).testPrAuc.toFixed(3)}. Negative result: fitting on all rows changed medians/vocabularies but did not visibly inflate test PR-AUC here; evaluation-statistic leakage is a protocol violation even when its effect is small, and a lack of visible harm is not permission to fit on test.`,
    `Full-data account target encoding: every row's own label enters its account feature (${cleaned.length} rows; ${accountRate.size} accounts; smoothing=${smoothing}); accounts are shared across splits, so the feature memorises outcomes. Paired test PR-AUC: LR ${lr(randomSplitVariant).testPrAuc.toFixed(3)} -> ${lr(targetEncodingVariant).testPrAuc.toFixed(3)} (${fmt(lr(targetEncodingVariant).testPrAuc - lr(randomSplitVariant).testPrAuc)}), GBDT ${gb(randomSplitVariant).testPrAuc.toFixed(3)} -> ${gb(targetEncodingVariant).testPrAuc.toFixed(3)} (${fmt(gb(targetEncodingVariant).testPrAuc - gb(randomSplitVariant).testPrAuc)}); ROC-AUC LR ${lr(randomSplitVariant).testRocAuc.toFixed(3)} -> ${lr(targetEncodingVariant).testRocAuc.toFixed(3)}, GBDT ${gb(randomSplitVariant).testRocAuc.toFixed(3)} -> ${gb(targetEncodingVariant).testRocAuc.toFixed(3)}. A leaking feature can inflate metrics for the wrong reason, and the estimate is invalid regardless of the direction of the change.`,
    `Test-tuned threshold: choosing the cut on the labelled test split moves it from ${frozenSelectedTest.threshold.toFixed(4)} (capacity-controlled) to ${testTuned.threshold.toFixed(4)} (flags ${testTuned.flagged}/${frozenSelectedTest.capacityCount}) and lowers reported test cost from $${frozenTestOperatingCost.toFixed(2)} to $${testTuned.evaluated.cost.totalUsd.toFixed(2)} (optimism $${(frozenTestOperatingCost - testTuned.evaluated.cost.totalUsd).toFixed(2)}); the frozen rule never uses test labels.`,
    `Group-random-split caveat: it keeps accounts and near-duplicate clusters whole, but train and test both mix all time cohorts (days 0-41); its result (LR PR-AUC=${lr(groupRandomVariant).testPrAuc.toFixed(3)}, GBDT=${gb(groupRandomVariant).testPrAuc.toFixed(3)}; prevalence ${(groupRandomVariant.testPrevalence * 100).toFixed(1)}%) estimates a random-population split only. It is NOT comparable to the frozen next-cohort test (LR=${lr(frozenVariant).testPrAuc.toFixed(3)}, GBDT=${gb(frozenVariant).testPrAuc.toFixed(3)}; prevalence ${(frozenVariant.testPrevalence * 100).toFixed(1)}%, a harder later cohort) and is not a valid substitute for the time-based protocol.`,
    `Near-duplicate copies and account-level latent risk are by construction; the frozen protocol keeps each near-duplicate cluster and account in exactly one split. A learner who only runs a random row split gets an inflated random-population estimate (especially for the tree: GBDT PR-AUC ${fmt(gb(randomSplitVariant).testPrAuc - gb(groupRandomVariant).testPrAuc)}) and never confronts the next-cohort drift that the frozen protocol exposes.`,
  ];

  const report = {
    schemaVersion: 1,
    lab: 'classical-ml-baseline',
    evidenceValid: false,
    synthetic: true,
    disclaimer: VALID_EVIDENCE_DISCLAIMER,
    howToUse:
      'Read this alongside the frozen-protocol report. Reproduce the overlap counts, the paired honest-vs-leaky comparison on the same group-holdout test rows, the preprocessing-vocabulary shift, and the test-tuned threshold optimism; explain each mechanism; never quote these variants in the ship memo as if they were model performance. Only the frozen-protocol report is valid evidence for the next-cohort decision.',
    frozenEvidence: {
      valid: true,
      selectedModel: frozenReport.modelSelection.selected,
      testPrAuc: frozenReport.baselines[frozenReport.modelSelection.selected].test.prAuc,
      testRecall: frozenReport.baselines[frozenReport.modelSelection.selected].test.metrics.recall,
      testPrecision: frozenReport.baselines[frozenReport.modelSelection.selected].test.metrics.precision,
      testCostUsd: frozenReport.baselines[frozenReport.modelSelection.selected].test.cost.totalUsd,
      note: 'Reference values copied from the frozen-protocol report; see expected/report.v1.json.',
    },
    splitDiagnostics: {
      seed: random.seed,
      ratios: { train: random.ratios.train, validation: random.ratios.validation, test: random.ratios.test },
      sizes: {
        frozen: { train: frozenSplit.train.length, validation: frozenSplit.validation.length, test: frozenSplit.test.length },
        groupRandom: { train: group.split.train.length, validation: group.split.validation.length, test: group.split.test.length },
        leakyOwnRandomSplit: { train: random.split.train.length, validation: random.split.validation.length, test: random.split.test.length },
        leakyPaired: { train: random.split.train.length, validation: random.split.validation.length, test: commonTest.length },
      },
      frozenOverlap,
      groupRandomOverlap: groupOverlap,
      leakyOwnRandomOverlap: leakyOverlap,
      pairedLeakOverlap,
      note:
        'The common paired test set is the group-random split test set (whole accounts, disjoint from the group-random training accounts). The leaky variants train on the row-random split and are scored on those same rows; the row-random split\'s own test rows are shown only to expose overlap and are not used for paired metrics.',
    },
    preprocessingLeak: {
      frozen: {
        fitOn: 'train only',
        fitRowCount: frozenAudit.fitRowCount,
        channelCategories: frozenChannel?.categories ?? [],
        unseenChannelColumn: frozenChannel?.hasUnseenColumn ?? false,
      },
      groupRandom: {
        fitOn: 'group-split train only',
        fitRowCount: preprocessorAudit(groupPreprocessor).fitRowCount,
        channelCategories: groupChannel?.categories ?? [],
        unseenChannelColumn: groupChannel?.hasUnseenColumn ?? false,
      },
      leakyTrainOnly: {
        fitOn: 'row-split train only',
        fitRowCount: preprocessorAudit(trainOnlyPreprocessor).fitRowCount,
        channelCategories: trainOnlyChannel?.categories ?? [],
        unseenChannelColumn: trainOnlyChannel?.hasUnseenColumn ?? false,
      },
      leakyAllRows: {
        fitOn: 'all rows (train + validation + test)',
        fitRowCount: allAudit.fitRowCount,
        channelCategories: allChannel?.categories ?? [],
        unseenChannelColumn: allChannel?.hasUnseenColumn ?? false,
      },
      medianDiffs,
    },
    accountTargetEncoding: targetEncodingVariant.targetEncoding,
    pairedComparison,
    variants: {
      'frozen-protocol': frozenVariant,
      'group-random-split': groupRandomVariant,
      'leaky-row-split-trainprep': rowSplitTrainPrepVariant,
      'leaky-random-split': randomSplitVariant,
      'leaky-target-encoding': targetEncodingVariant,
      'test-tuned-threshold': testTunedVariant,
    },
    diagnoses,
  };

  return roundDeep(report, 6);
}

/**
 * Deterministic human-readable leaky-diagnostics summary, pinned in
 * expected/leaky-summary.txt.
 */
export function formatLeakySummary(leaky) {
  const lines = [];
  const num = (value, digits = 3) => (value === null || value === undefined ? 'n/a' : value.toFixed(digits));
  const signed = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;
  lines.push('classical-ml-baseline | leaky/broken diagnostics | INVALID EVIDENCE — do NOT cite as model performance');
  lines.push('SYNTHETIC DATA. These variants reproduce common evaluation mistakes; the frozen-protocol report is the only valid evidence for the next-cohort decision.');
  lines.push('');
  const sd = leaky.splitDiagnostics;
  const fo = sd.frozenOverlap;
  const go = sd.groupRandomOverlap;
  const lo = sd.leakyOwnRandomOverlap;
  const plo = sd.pairedLeakOverlap;
  lines.push('split integrity (accounts / near-duplicate clusters crossing splits; test rows sharing a train account / train cluster):');
  lines.push(`  frozen:              accounts=${fo.accountsInMultipleSplits} clusters=${fo.clustersInMultipleSplits}  testRows(account/cluster)=${fo.testRowsWithTrainAccount}/${fo.testRowsWithTrainCluster}  [${sd.sizes.frozen.train}/${sd.sizes.frozen.validation}/${sd.sizes.frozen.test}]`);
  lines.push(`  group-random honest: accounts=${go.accountsInMultipleSplits} clusters=${go.clustersInMultipleSplits}  testRows(account/cluster)=${go.testRowsWithTrainAccount}/${go.testRowsWithTrainCluster}  [${sd.sizes.groupRandom.train}/${sd.sizes.groupRandom.validation}/${sd.sizes.groupRandom.test}]  whole accounts; time cohorts mixed`);
  lines.push(`  leaky own split:     accounts=${lo.accountsInMultipleSplits} clusters=${lo.clustersInMultipleSplits}  testRows(account/cluster)=${lo.testRowsWithTrainAccount}/${lo.testRowsWithTrainCluster}  [${sd.sizes.leakyOwnRandomSplit.train}/${sd.sizes.leakyOwnRandomSplit.validation}/${sd.sizes.leakyOwnRandomSplit.test}]  row-random split; its own test rows`);
  lines.push(`  leaky train vs common test: testRows(account/cluster)=${plo.testRowsWithTrainAccount}/${plo.testRowsWithTrainCluster} of ${leaky.pairedComparison.testRows}  (train=${sd.sizes.leakyPaired.train}, val=${sd.sizes.leakyPaired.validation}, same group-holdout test)`);
  lines.push('');
  const pl = leaky.preprocessingLeak;
  lines.push(`preprocessing fit: frozen on ${pl.frozen.fitRowCount} train rows vs leaky on ${pl.leakyAllRows.fitRowCount} all rows; channel vocab frozen=[${pl.frozen.channelCategories.join(', ')}] vs leaky all-row=[${pl.leakyAllRows.channelCategories.join(', ')}]`);
  const refundDiff = pl.medianDiffs.find((entry) => entry.field === 'refund_amount_usd');
  lines.push(`median shift from all-row fitting: ${pl.medianDiffs.length} numeric field(s) differ; refund_amount_usd ${refundDiff ? `${num(refundDiff.frozenTrainMedian, 2)} -> ${num(refundDiff.leakyAllRowsMedian, 2)}` : 'unchanged'}`);
  lines.push(`full-data account target encoding: feature=${leaky.accountTargetEncoding.feature}; rows whose own label enters feature=${leaky.accountTargetEncoding.rowsWhoseOwnLabelEntersFeature}/${leaky.accountTargetEncoding.computedOnRows}; smoothing=${leaky.accountTargetEncoding.smoothing}`);
  lines.push('');
  const pc = leaky.pairedComparison;
  lines.push(`paired comparison on the SAME ${pc.testRows} group-holdout test rows (${pc.testPositives} positives, prevalence ${(pc.testPrevalence * 100).toFixed(1)}%, ${pc.testAccounts} accounts; training sets ~equal size):`);
  lines.push('variant                     LR_pr_auc  LR_roc_auc  GBDT_pr_auc  GBDT_roc_auc   evidence');
  const notes = {
    'group-random-split': 'honest random-population comparator (accounts whole)',
    'leaky-row-split-trainprep': 'INVALID: split leak only (row-random train)',
    'leaky-random-split': 'INVALID: split leak + all-row preprocess',
    'leaky-target-encoding': 'INVALID: + full-data label leak',
  };
  for (const result of pc.results) {
    lines.push(
      `${result.variant.padEnd(27)} ${num(result.logisticRegression.testPrAuc).padEnd(10)} ${num(result.logisticRegression.testRocAuc).padEnd(11)} ${num(result.gbdtLite.testPrAuc).padEnd(12)} ${num(result.gbdtLite.testRocAuc).padEnd(13)} ${notes[result.variant] ?? ''}`,
    );
  }
  lines.push('  deltas vs group-random honest (PR-AUC LR / GBDT):');
  for (const d of pc.deltasVsHonest) {
    lines.push(`    ${d.variant.padEnd(27)} ${signed(d.logisticRegression.prAucDeltaVsHonest)} / ${signed(d.gbdtLite.prAucDeltaVsHonest)}`);
  }
  lines.push('');
  lines.push('non-paired reference point (different, later-cohort test set; NOT comparable to the paired rows):');
  const fv = leaky.variants['frozen-protocol'];
  lines.push(`  frozen-protocol (next-cohort; valid): test rows=${fv.testRows}, positives=${fv.testPositives}, prevalence=${(fv.testPrevalence * 100).toFixed(1)}%; LR PR-AUC=${num(fv.models['logistic-regression'].testPrAuc)}, ROC=${num(fv.models['logistic-regression'].testRocAuc)}; GBDT PR-AUC=${num(fv.models['gbdt-lite'].testPrAuc)}, ROC=${num(fv.models['gbdt-lite'].testRocAuc)}`);
  const tt = leaky.variants['test-tuned-threshold'];
  lines.push('');
  lines.push(`test-tuned threshold (frozen model=${tt.model}): capacity-controlled operating threshold=${num(tt.frozenOperatingTestThreshold, 4)} flags=${tt.frozenTestFlagged}/${tt.capacityCount} cost=$${tt.frozenTestCostUsd.toFixed(2)}; test-label-tuned threshold=${num(tt.testTunedThreshold, 4)} flags=${tt.testTunedFlagged}/${tt.capacityCount} cost=$${tt.testTunedCostUsd.toFixed(2)} (test optimism $${tt.costOptimismUsd.toFixed(2)}); validation cutoff=${num(tt.frozenValidationThreshold, 4)}`);
  lines.push('');
  lines.push('diagnoses:');
  for (const diagnosis of leaky.diagnoses) lines.push(`  - ${diagnosis}`);
  lines.push('');
  lines.push('Use this output for the negative-case diagnosis exercise only. The memo must cite the frozen-protocol report.');
  return `${lines.join('\n')}\n`;
}
