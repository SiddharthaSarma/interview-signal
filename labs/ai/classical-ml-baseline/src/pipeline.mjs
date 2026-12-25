// Frozen-protocol runner for the classical-ML baseline lab.
//
// `runFrozenProtocol({dataset, protocol})` is the single source of truth for
// the lab's reported evidence. It:
//   1. cleans the dirty synthetic rows (fixed domain rules; no learned stats);
//   2. splits by the frozen group+time windows and enforces account / near-dup
//      cluster integrity (throws on violation);
//   3. fits imputers, scalers, and category vocabularies on TRAIN only;
//   4. fits four baselines on train: trivial-constant, trivial-random-ranking,
//      logistic-regression, gbdt-lite;
//   5. selects each baseline's threshold on VALIDATION under capacity and cost;
//   6. selects the learned model by highest VALIDATION PR-AUC (ties -> logistic);
//   7. evaluates the frozen operating point on TEST with account-clustered
//      bootstrap uncertainty, calibration table, cost accounting, error slices,
//      and drift analysis.
//
// The test split is never consulted for preprocessing, fitting, model
// selection, or thresholding. `tests/run.test.mjs` checks this by perturbing
// test labels and verifying model selection, thresholds, and preprocessing are
// unchanged while test metrics change.

import { cleanDataset, MISSING_TOKENS } from './clean.mjs';
import { NUMERIC_FIELDS, CATEGORICAL_FIELDS } from './dataset.mjs';
import { freezeSplit, describeSplit, overlapReport } from './split.mjs';
import { fitPreprocessor, transformRows, preprocessorAudit } from './preprocess.mjs';
import { fitLogisticRegression, predictScores as predictLogistic, logisticCoefficients } from './models/logistic.mjs';
import { fitGbdt, predictScores as predictGbdt, gbdtStructure } from './models/gbdt.mjs';
import {
  selectThreshold,
  oracleAtCapacity,
  validateCapacityRate,
  validateCosts,
} from './threshold.mjs';
import { evaluatePolicy } from './evaluate.mjs';
import { computeSlices } from './slices.mjs';
import { computeDrift } from './drift.mjs';
import { mulberry32 } from './rng.mjs';
import { roundDeep } from './round.mjs';

export const PROTOCOL_NAME = 'frozen-eval-v1';
export const BASELINE_NAMES = ['trivial-constant', 'trivial-random-ranking', 'logistic-regression', 'gbdt-lite'];
export const LEARNED_MODELS = ['logistic-regression', 'gbdt-lite'];
export const MIN_SLICE_SIZE = 25;
export const ROUNDING_NOTE =
  'Reported numbers are rounded to 6 decimal places for display; splits, thresholds, predictions, costs, and metrics are computed on full-precision values. Unrounded thresholds/scores are not included in the report.';

// Fixed-floor rules that define slice bands; documented in slices.mjs.

function validateProtocol(protocol) {
  if (!protocol || protocol.protocol !== PROTOCOL_NAME) {
    throw new Error(`protocol must be ${PROTOCOL_NAME}`);
  }
  if (protocol.synthetic !== true) throw new Error('protocol must be marked synthetic');
  for (const splitName of ['train', 'validation', 'test']) {
    const window = protocol.splits?.[splitName];
    if (!window || !Number.isInteger(window.day_start) || !Number.isInteger(window.day_end)) {
      throw new Error(`protocol.splits.${splitName} is missing integer day bounds`);
    }
  }
  validateCapacityRate(protocol.decisionPolicy.capacityRate);
  validateCosts(protocol.decisionPolicy);
  if (!Number.isInteger(protocol.bootstrap.resamples) || protocol.bootstrap.resamples < 1) {
    throw new Error('protocol.bootstrap.resamples must be a positive integer');
  }
  if (!Number.isInteger(protocol.bootstrap.seed)) throw new Error('protocol.bootstrap.seed must be an integer');
  for (const name of BASELINE_NAMES) {
    if (!protocol.baselines?.[name]) throw new Error(`protocol.baselines.${name} is missing`);
  }
  if (!Array.isArray(protocol.modelSelection.candidates)) throw new Error('protocol.modelSelection.candidates missing');
}

/**
 * Count dirty encodings that the cleaning rules had to repair, so the report
 * can show the dataset is actually dirty (not just described as dirty).
 */
export function dataQualityAudit(rawRows, cleanedRows) {
  if (rawRows.length !== cleanedRows.length) throw new RangeError('raw/cleaned row count mismatch');
  const numericFields = new Map(NUMERIC_FIELDS.map((field) => [field.name, field]));
  const audit = {
    rows: rawRows.length,
    nullNumericCells: 0,
    sentinelNumericCells: 0,
    missingTokenNumericCells: 0,
    numericValuesEncodedAsStrings: 0,
    nullCategoricalCells: 0,
    missingTokenCategoricalCells: 0,
    categoricalCaseOrWhitespaceVariants: 0,
    rowsWithAtLeastOneDirtyValue: 0,
    rowsWithAtLeastOneMissingValue: 0,
  };
  let dirtyRows = 0;
  let missingRows = 0;
  for (let i = 0; i < rawRows.length; i += 1) {
    const raw = rawRows[i];
    const cleaned = cleanedRows[i];
    let dirty = false;
    let missing = false;
    for (const field of NUMERIC_FIELDS) {
      const value = raw[field.name];
      if (value === null || value === undefined) {
        audit.nullNumericCells += 1;
        missing = true;
      } else if (typeof value === 'string') {
        const token = value.trim().toLowerCase();
        if (MISSING_TOKENS.has(token)) {
          audit.missingTokenNumericCells += 1;
          dirty = true;
          missing = true;
        } else {
          audit.numericValuesEncodedAsStrings += 1;
          dirty = true;
        }
      } else if (typeof value === 'number' && value === -1 && numericFields.get(field.name).nonNegative) {
        audit.sentinelNumericCells += 1;
        dirty = true;
        missing = true;
      }
      if (cleaned[field.name] === null) missing = true;
    }
    for (const field of CATEGORICAL_FIELDS) {
      const value = raw[field.name];
      if (value === null || value === undefined) {
        audit.nullCategoricalCells += 1;
        missing = true;
      } else if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (MISSING_TOKENS.has(normalized)) {
          audit.missingTokenCategoricalCells += 1;
          dirty = true;
          missing = true;
        } else if (value !== normalized) {
          audit.categoricalCaseOrWhitespaceVariants += 1;
          dirty = true;
        }
      }
    }
    if (dirty) dirtyRows += 1;
    if (missing) missingRows += 1;
  }
  audit.rowsWithAtLeastOneDirtyValue = dirtyRows;
  audit.rowsWithAtLeastOneMissingValue = missingRows;
  return audit;
}

function selectionSummary(selection) {
  return {
    decisionRule: selection.decisionRule,
    expectedCostModel: selection.expectedCostModel,
    capacityRate: selection.capacityRate,
    capacityCount: selection.capacityCount,
    capacityBinds: selection.capacityBinds,
    costOptimalProbability: selection.costOptimalProbability,
    selected: selection.selected,
    unconstrained: selection.unconstrained,
    referenceExpectedCosts: selection.referenceExpectedCosts,
  };
}

function fixedThresholdDrift(fixedEvaluation, validationThreshold, testCapacityCount) {
  const flagged = fixedEvaluation.confusion.tp + fixedEvaluation.confusion.fp;
  return {
    threshold: validationThreshold,
    flagged,
    capacityCount: testCapacityCount,
    withinCapacity: flagged <= testCapacityCount,
    overCapacityBy: Math.max(0, flagged - testCapacityCount),
    confusion: fixedEvaluation.confusion,
    precision: fixedEvaluation.metrics.precision,
    recall: fixedEvaluation.metrics.recall,
    f1: fixedEvaluation.metrics.f1,
    costUsd: fixedEvaluation.cost.totalUsd,
    expectedCostUsd: fixedEvaluation.cost.expectedUsd,
    note:
      flagged <= testCapacityCount
        ? 'Applying the validation-selected cutoff unchanged to test stays within test capacity.'
        : 'Applying the validation-selected cutoff unchanged to test exceeds test capacity (drift shifted scores upward); this fixed-cutoff point is a drift diagnostic and is not the deployable operating point.',
  };
}

function randomRankingScores(rows, seed) {
  const rng = mulberry32(seed);
  return rows.map(() => rng());
}

/**
 * Run the frozen protocol and return the full report object (unrounded).
 *
 * @param {object} args
 * @param {{meta: object, rows: object[]}} args.dataset synthetic dirty fixture
 * @param {object} args.protocol frozen protocol fixture
 * @param {object|null} [args.bootstrapOverride] optional {resamples, seed} for tests
 */
export function runFrozenProtocol({ dataset, protocol, bootstrapOverride = null }) {
  validateProtocol(protocol);
  if (!dataset || dataset.meta?.synthetic !== true) {
    throw new Error('dataset must be a synthetic fixture with meta.synthetic === true');
  }
  if (!Array.isArray(dataset.rows) || dataset.rows.length === 0) throw new Error('dataset.rows must be non-empty');

  const rawRows = dataset.rows;
  const cleaned = cleanDataset(dataset);
  const split = freezeSplit(cleaned, protocol);
  const overlap = overlapReport(split);
  if (!overlap.clean) throw new Error('frozen split reports overlap; this should have been rejected by freezeSplit');
  const { train, validation, test } = split;

  const capacityRate = protocol.decisionPolicy.capacityRate;
  const costs = validateCosts({
    reviewCostUsd: protocol.decisionPolicy.reviewCostUsd,
    missedEscalationCostUsd: protocol.decisionPolicy.missedEscalationCostUsd,
  });
  const bootstrap = bootstrapOverride ?? {
    resamples: protocol.bootstrap.resamples,
    seed: protocol.bootstrap.seed,
  };
  const calibrationBins = protocol.calibration.bins;
  const psiBins = protocol.drift.psiBins;

  const trainY = train.map((row) => row.escalation);
  const validationY = validation.map((row) => row.escalation);
  const testY = test.map((row) => row.escalation);
  const trainPrevalence = trainY.reduce((sum, value) => sum + value, 0) / trainY.length;

  // ---- Preprocessing: fit on TRAIN only, then transform each split. ----
  const preprocessor = fitPreprocessor(train);
  const trainX = transformRows(preprocessor, train).X;
  const validationX = transformRows(preprocessor, validation).X;
  const testX = transformRows(preprocessor, test).X;

  // ---- Fit learned baselines on TRAIN only. ----
  const logisticModel = fitLogisticRegression(trainX, trainY, protocol.baselines['logistic-regression'].hyperparameters);
  const gbdtModel = fitGbdt(trainX, trainY, protocol.baselines['gbdt-lite'].hyperparameters);

  const randomSeed = protocol.baselines['trivial-random-ranking'].seed;
  const scores = {
    'trivial-constant': {
      validation: validation.map(() => trainPrevalence),
      test: test.map(() => trainPrevalence),
    },
    'trivial-random-ranking': {
      validation: randomRankingScores(validation, randomSeed),
      test: randomRankingScores(test, randomSeed),
    },
    'logistic-regression': {
      validation: predictLogistic(logisticModel, validationX),
      test: predictLogistic(logisticModel, testX),
    },
    'gbdt-lite': {
      validation: predictGbdt(gbdtModel, validationX),
      test: predictGbdt(gbdtModel, testX),
    },
  };

  // ---- Validation threshold selection, test operating point, drift diagnostic. ----
  const testGroups = test.map((row) => row.account_id);
  const baselines = {};
  for (const name of BASELINE_NAMES) {
    const validationScores = scores[name].validation;
    const testScores = scores[name].test;

    // Validation: select the cutoff from scores, expected cost, and capacity
    // only (no labels), then evaluate actual validation metrics at that cutoff.
    const validationSelection = selectThreshold(validationScores, {
      capacityRate,
      reviewCostUsd: costs.reviewCostUsd,
      missedEscalationCostUsd: costs.missedEscalationCostUsd,
    });
    const validationThreshold = validationSelection.selected.threshold;
    const validationEvaluation = evaluatePolicy({
      yTrue: validationY,
      scores: validationScores,
      threshold: validationThreshold,
      costs,
      bins: calibrationBins,
    });

    // Test operating point: re-apply the frozen capacity-controlled rule to
    // the UNLABELED test scores. Because the rule uses only scores, costs, and
    // capacity, no test labels are consulted when choosing the cutoff.
    const testSelection = selectThreshold(testScores, {
      capacityRate,
      reviewCostUsd: costs.reviewCostUsd,
      missedEscalationCostUsd: costs.missedEscalationCostUsd,
    });
    const testThreshold = testSelection.selected.threshold;
    const testEvaluation = evaluatePolicy({
      yTrue: testY,
      scores: testScores,
      threshold: testThreshold,
      costs,
      groups: testGroups,
      bootstrap,
      bins: calibrationBins,
    });

    // Drift diagnostic: apply the validation-selected cutoff unchanged to test.
    // If drift pushed scores up, this flags more than test capacity; it is
    // reported for the drift finding, not used as the operating point.
    const fixedEvaluation = evaluatePolicy({
      yTrue: testY,
      scores: testScores,
      threshold: validationThreshold,
      costs,
      bins: calibrationBins,
    });
    const fixed = fixedThresholdDrift(fixedEvaluation, validationThreshold, testSelection.capacityCount);
    const flaggedOnTest = testEvaluation.confusion.tp + testEvaluation.confusion.fp;

    let training;
    if (name === 'trivial-constant') {
      training = {
        notes: protocol.baselines['trivial-constant'].description,
        trainRows: train.length,
        trainPrevalence,
        fittedParameters: 0,
      };
    } else if (name === 'trivial-random-ranking') {
      training = {
        notes: protocol.baselines['trivial-random-ranking'].description,
        seed: randomSeed,
        trainRows: train.length,
        trainPrevalence,
        fittedParameters: 0,
      };
    } else if (name === 'logistic-regression') {
      training = {
        notes: protocol.baselines['logistic-regression'].description,
        trainRows: logisticModel.trainRows,
        trainPrevalence: logisticModel.trainPrevalence,
        featureCount: logisticModel.featureCount,
        fittedParameters: logisticModel.weights.length + 1,
        hyperparameters: logisticModel.options,
        optimizer: logisticModel.optimizer,
        trainLogLoss: logisticModel.trainLogLoss,
        trainObjective: logisticModel.trainObjective,
        bias: logisticModel.bias,
        coefficients: logisticCoefficients(logisticModel, preprocessor.featureNames),
      };
    } else {
      training = {
        notes: protocol.baselines['gbdt-lite'].description,
        trainRows: gbdtModel.trainRows,
        trainPrevalence: gbdtModel.trainPrevalence,
        featureCount: gbdtModel.featureCount,
        fittedParameters: gbdtModel.structure.nodeCount,
        structure: gbdtStructure(gbdtModel),
        hyperparameters: gbdtModel.options,
        baseScore: gbdtModel.baseScore,
        trainLogLoss: gbdtModel.trainLogLoss,
      };
    }

    baselines[name] = {
      family: name.startsWith('trivial-') ? 'trivial' : 'learned',
      description: protocol.baselines[name].description,
      training,
      capacityRate,
      thresholdSelection: {
        validation: selectionSummary(validationSelection),
        test: selectionSummary(testSelection),
      },
      validation: validationEvaluation,
      test: {
        ...testEvaluation,
        policy: 'capacity-controlled: expected-cost cutoff + capacity cap re-derived from unlabeled test scores using the frozen rule (no test labels consulted)',
        flagged: flaggedOnTest,
        capacityCount: testSelection.capacityCount,
        withinCapacity: flaggedOnTest <= testSelection.capacityCount,
        fixedValidationThreshold: fixed,
      },
    };
  }

  // ---- Learned model selection: highest VALIDATION PR-AUC; ties -> logistic. ----
  const candidates = LEARNED_MODELS.map((name) => ({
    model: name,
    validationPrAuc: baselines[name].validation.prAuc,
    testPrAuc: baselines[name].test.prAuc,
  }));
  let selectedCandidate = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (candidate.validationPrAuc > selectedCandidate.validationPrAuc + 1e-12) selectedCandidate = candidate;
  }
  const selectedModel = selectedCandidate.model;
  const modelSelection = {
    rule: protocol.modelSelection.rule,
    candidates,
    selected: selectedModel,
    selectedValidationPrAuc: selectedCandidate.validationPrAuc,
  };

  const selectedValidationScores = scores[selectedModel].validation;
  const selectedTestScores = scores[selectedModel].test;
  const selectedTestThreshold = baselines[selectedModel].test.threshold;

  // ---- Slices and drift for the selected model at the capacity-controlled operating point. ----
  const slices = computeSlices(test, {
    scores: selectedTestScores,
    threshold: selectedTestThreshold,
    minSliceSize: MIN_SLICE_SIZE,
  });
  const drift = computeDrift({
    trainRows: train,
    validationRows: validation,
    testRows: test,
    validationScores: selectedValidationScores,
    testScores: selectedTestScores,
    psiBins,
    calibrationBins,
  });

  const oracle = oracleAtCapacity(testY, {
    capacityRate,
    reviewCostUsd: costs.reviewCostUsd,
    missedEscalationCostUsd: costs.missedEscalationCostUsd,
  });
  const selectedTest = baselines[selectedModel].test;
  const fixed = selectedTest.fixedValidationThreshold;
  const decision = {
    model: selectedModel,
    operatingPoint: 'capacity-controlled expected-cost selection on unlabeled test scores (frozen rule); test labels are not consulted',
    validationCutoff: baselines[selectedModel].thresholdSelection.validation.selected.threshold,
    threshold: selectedTestThreshold,
    capacityRate,
    capacityCount: selectedTest.capacityCount,
    capacityCountUnit: 'test rows (floor(capacityRate * n))',
    flaggedOnTest: selectedTest.flagged,
    withinTestCapacity: selectedTest.withinCapacity,
    selectedCostUsd: selectedTest.cost.totalUsd,
    neverReviewCostUsd: selectedTest.cost.neverReviewUsd,
    alwaysReviewCostUsd: selectedTest.cost.alwaysReviewUsd,
    oracleAtCapacityCostUsd: oracle.costUsd,
    savingsVsNeverReviewUsd: selectedTest.cost.savingsVsNeverReviewUsd,
    savingsVsAlwaysReviewUsd: selectedTest.cost.savingsVsAlwaysReviewUsd,
    oracle: {
      capacity: oracle.capacity,
      confusion: oracle.confusion,
      recall: oracle.metrics.recall,
      precision: oracle.metrics.precision,
      costUsd: oracle.costUsd,
      note: oracle.note,
    },
    fixedValidationThresholdDrift: {
      threshold: fixed.threshold,
      flaggedOnTest: fixed.flagged,
      capacityCount: selectedTest.capacityCount,
      withinTestCapacity: fixed.withinCapacity,
      overCapacityBy: fixed.overCapacityBy,
      costUsd: fixed.costUsd,
      recall: fixed.recall,
      precision: fixed.precision,
      note: fixed.note,
    },
    referencePoliciesNote:
      'never-review (flags 0) respects capacity; always-review (flags all test rows) and an uncapped fixed validation cutoff violate capacity and are reference/diagnostic points only. The oracle is a perfect-ranking ceiling at the same capacity and costs.',
    note: 'Cost alone is not the ship decision: weigh capacity compliance, drift, calibration, slice weak spots, and cluster-bootstrap uncertainty.',
  };

  // ---- Dataset / data-quality / integrity evidence. ----
  const rawByRecord = new Map(rawRows.map((row) => [row.record_id, row]));
  const cleanedOrderedForAudit = cleaned.map((row) => row);
  const audit = dataQualityAudit(cleanedOrderedForAudit.map((row) => rawByRecord.get(row.record_id)), cleanedOrderedForAudit);
  const unseenChannel = {
    field: 'channel',
    value: 'partner',
    trainRows: train.filter((row) => row.channel === 'partner').length,
    validationRows: validation.filter((row) => row.channel === 'partner').length,
    testRows: test.filter((row) => row.channel === 'partner').length,
  };

  const splitDescriptions = describeSplit(split, protocol);
  const trainingSplitDescription = splitDescriptions.find((entry) => entry.split === 'train');
  const validationSplitDescription = splitDescriptions.find((entry) => entry.split === 'validation');
  const testSplitDescription = splitDescriptions.find((entry) => entry.split === 'test');

  const report = {
    schemaVersion: 1,
    lab: 'classical-ml-baseline',
    synthetic: true,
    protocol: {
      name: PROTOCOL_NAME,
      synthetic: true,
      disclaimer:
        'All rows, labels, costs, and metrics are synthetic teaching artifacts. This is not a production benchmark and says nothing about real ticket populations.',
      splits: protocol.splits,
      splitRule: protocol.splitRule,
      excludedAsFeatures: protocol.excludedAsFeatures,
      decisionPolicy: protocol.decisionPolicy,
      modelSelection: protocol.modelSelection,
      bootstrap: protocol.bootstrap,
      calibration: protocol.calibration,
      prAucDefinition: protocol.prAucDefinition,
      rocAucDefinition: protocol.rocAucDefinition,
      drift: protocol.drift,
      nearDuplicateRule: protocol.nearDuplicateRule,
      rounding: ROUNDING_NOTE,
    },
    dataset: {
      synthetic: dataset.meta.synthetic,
      seed: dataset.meta.seed,
      generator: dataset.meta.generator,
      rows: cleaned.length,
      label: dataset.meta.label,
      task: dataset.meta.task,
      splits: {
        train: trainingSplitDescription,
        validation: validationSplitDescription,
        test: testSplitDescription,
      },
      splitIntegrity: {
        rule: protocol.splitRule,
        accountsCrossingSplits: overlap.accountsInMultipleSplits,
        clustersCrossingSplits: overlap.clustersInMultipleSplits,
        testRowsWithTrainAccount: overlap.testRowsWithTrainAccount,
        testRowsWithTrainCluster: overlap.testRowsWithTrainCluster,
        validationRowsWithTrainAccount: overlap.validationRowsWithTrainAccount,
        validationRowsWithTrainCluster: overlap.validationRowsWithTrainCluster,
      },
      nearDuplicates: {
        note: 'Synthetic near-duplicate clusters are kept whole inside the frozen split; singleton rows are clusters of size 1. near_dup_cluster is provenance only and is never a feature.',
        duplicateClusters: {
          train: trainingSplitDescription.duplicateClusters,
          validation: validationSplitDescription.duplicateClusters,
          test: testSplitDescription.duplicateClusters,
        },
        rowsInNearDuplicateClusters: {
          train: trainingSplitDescription.rowsInNearDuplicateClusters,
          validation: validationSplitDescription.rowsInNearDuplicateClusters,
          test: testSplitDescription.rowsInNearDuplicateClusters,
        },
      },
      dataQuality: audit,
      unseenCategory: unseenChannel,
    },
    preprocessing: {
      ...preprocessorAudit(preprocessor),
      rule: 'fit on train only: median imputation, train mean/std standardization (population std), train category vocabularies with explicit __missing__ and __unseen__ columns; no provenance or label fields.',
      fittedOnRows: train.length,
      transformedRows: { train: trainX.length, validation: validationX.length, test: testX.length },
    },
    baselines,
    modelSelection,
    decision,
    slices,
    drift,
    limitations: [
      'All rows, labels, costs, and metrics are synthetic; absolute numbers describe the generator, not a real triage queue.',
      'The synthetic drift is deliberately strong and monotone across three cohorts; real drift is often subtler, non-monotone, and partially unobserved.',
      'Capacity rate (10% of tickets) and the $6 review / $45 missed-escalation costs are hypothetical. Different costs or capacity move the cost-optimal cutoff and the operating point.',
      'One frozen split, not cross-validation or repeated time folds. The account-clustered bootstrap reflects test-account sampling variation only, not model-selection or threshold-selection variance.',
      'Only two simple learned baselines with pre-registered hyperparameters; no calibration recalibration, feature engineering, or hyperparameter search is attempted.',
      'Near-duplicate clusters and cohort membership are synthetic construction metadata; real duplicate detection is approximate and would require its own audit.',
      'Slices smaller than 25 rows are flagged and excluded from rankings; no formal subgroup significance test or multiple-comparison correction is done.',
      'The decision is whether a human reviewer should inspect a ticket, not an automated adverse action; legal/fairness/regulatory review is out of scope for this lab.',
      'Leaky variants in src/broken.mjs are diagnostic only and are never valid evidence for the ship decision.',
    ],
  };

  return roundDeep(report, 6);
}

/**
 * Deterministic human-readable summary of a frozen-protocol report. Printed by
 * run-baseline.mjs and pinned in expected/summary.txt, so README commands and
 * expected output stay in sync.
 */
export function formatSummary(report) {
  const lines = [];
  const pct = (value) => `${(value * 100).toFixed(1)}%`;
  const num = (value, digits = 3) => (value === null || value === undefined ? 'n/a' : value.toFixed(digits));
  lines.push('classical-ml-baseline | frozen-eval-v1 | SYNTHETIC DATA — not a production benchmark');
  lines.push('');
  const ds = report.dataset;
  lines.push(`rows: ${ds.rows} | train=${ds.splits.train.rows} validation=${ds.splits.validation.rows} test=${ds.splits.test.rows}`);
  lines.push(
    `prevalence: train=${pct(ds.splits.train.prevalence)} validation=${pct(ds.splits.validation.prevalence)} test=${pct(ds.splits.test.prevalence)}`,
  );
  lines.push(
    `accounts: train=${ds.splits.train.accounts} validation=${ds.splits.validation.accounts} test=${ds.splits.test.accounts} | near-dup clusters kept whole: ${ds.splitIntegrity.clustersCrossingSplits === 0 ? 'yes' : 'NO'}`,
  );
  lines.push(
    `missing cells: ${ds.dataQuality.nullNumericCells} null numeric, ${ds.dataQuality.sentinelNumericCells} -1 sentinels, ${ds.dataQuality.missingTokenNumericCells} numeric token cells, ${ds.dataQuality.numericValuesEncodedAsStrings} numeric-as-string, ${ds.dataQuality.categoricalCaseOrWhitespaceVariants} categorical case/space variants`,
  );
  lines.push(`features: ${report.preprocessing.featureCount} (train fit only; test channel=partner unseen rows: ${ds.unseenCategory.testRows})`);
  lines.push('');
  lines.push('baselines (validation-selected cutoff reference; test operating point = capacity-controlled top-k from unlabeled test scores):');
  lines.push('model                     val_pr_auc  test_pr_auc  flagged/cap  test_thr  recall  precision  f1     cost_usd  savings_vs_never');
  for (const name of BASELINE_NAMES) {
    const entry = report.baselines[name];
    const row = [
      name.padEnd(25),
      num(entry.validation.prAuc).padEnd(11),
      num(entry.test.prAuc).padEnd(12),
      `${entry.test.flagged}/${entry.test.capacityCount}`.padEnd(12),
      num(entry.test.threshold, 4).padEnd(9),
      num(entry.test.metrics.recall).padEnd(7),
      num(entry.test.metrics.precision).padEnd(10),
      num(entry.test.metrics.f1).padEnd(6),
      num(entry.test.cost.totalUsd, 2).padEnd(9),
      num(entry.test.cost.savingsVsNeverReviewUsd, 2),
    ];
    lines.push(row.join(' '));
  }
  lines.push('');
  const sel = report.modelSelection.selected;
  const selEntry = report.baselines[sel];
  const selTest = selEntry.test;
  const selValSel = selEntry.thresholdSelection.validation;
  const selTestSel = selEntry.thresholdSelection.test;
  const fixed = selTest.fixedValidationThreshold;
  const ci = selTest.uncertainty.ci95;
  lines.push(`selected model: ${sel} (highest validation PR-AUC; test PR-AUC=${num(selTest.prAuc)})`);
  lines.push(
    `operating point (capacity-controlled; no test labels): threshold=${num(selTest.threshold, 4)}; flagged=${selTest.flagged}/${selTest.capacityCount} capacity; expected-cost cutoff p>${num(selTestSel.costOptimalProbability, 4)}`,
  );
  lines.push(
    `validation reference: threshold=${num(selValSel.selected.threshold, 4)} flags=${selValSel.selected.flagged}/${selValSel.capacityCount}; expected cost $${selValSel.selected.expectedUsd.toFixed(2)} vs never-review $${selValSel.referenceExpectedCosts.neverReviewUsd.toFixed(2)}; unconstrained expected-cost optimum would flag ${selValSel.unconstrained.flagged} (capacity binds: ${selValSel.capacityBinds})`,
  );
  lines.push(
    `test confusion @ operating point: TP=${selTest.confusion.tp} FP=${selTest.confusion.fp} FN=${selTest.confusion.fn} TN=${selTest.confusion.tn} | precision=${num(selTest.metrics.precision)} recall=${num(selTest.metrics.recall)} f1=${num(selTest.metrics.f1)}`,
  );
  lines.push(
    `test uncertainty (account-cluster bootstrap, B=${selTest.uncertainty.resamples}, groups=${selTest.uncertainty.groups}): PR-AUC ${num(ci.prAuc[0])}..${num(ci.prAuc[1])}; recall ${num(ci.recall[0])}..${num(ci.recall[1])}; precision ${num(ci.precision[0])}..${num(ci.precision[1])}; cost $${ci.costUsd[0].toFixed(2)}..$${ci.costUsd[1].toFixed(2)}`,
  );
  lines.push(
    `cost: operating $${selTest.cost.totalUsd.toFixed(2)} | oracle@capacity $${report.decision.oracleAtCapacityCostUsd.toFixed(2)} | never-review $${selTest.cost.neverReviewUsd.toFixed(2)} | always-review $${selTest.cost.alwaysReviewUsd.toFixed(2)} (flags all ${selTest.confusion.n} rows; violates capacity)`,
  );
  lines.push(
    `  savings vs never-review $${selTest.cost.savingsVsNeverReviewUsd.toFixed(2)}; vs always-review $${selTest.cost.savingsVsAlwaysReviewUsd.toFixed(2)} (not capacity-feasible)`,
  );
  lines.push(
    `fixed validation cutoff drift check: threshold=${num(fixed.threshold, 4)} flags ${fixed.flagged}/${fixed.capacityCount} on test${fixed.withinCapacity ? ' (within capacity)' : ` (OVER capacity by ${fixed.overCapacityBy}: ${pct(fixed.flagged / selTest.confusion.n)} of test rows vs ${pct(fixed.capacityCount / selTest.confusion.n)} capacity; uncapped cost $${fixed.costUsd.toFixed(2)}, recall=${num(fixed.recall)}, precision=${num(fixed.precision)}; not deployable as-is)`}`,
  );
  lines.push(
    `calibration: validation ECE=${num(selEntry.validation.calibration.ece)} vs test ECE=${num(selTest.calibration.ece)} | test Brier=${num(selTest.calibration.brier)} | test mean predicted=${num(selTest.meanScore)} vs observed=${num(selTest.prevalence)}`,
  );
  lines.push('');
  const drift = report.drift.summary;
  lines.push(`drift: label ${drift.labelDriftPp >= 0 ? '+' : ''}${drift.labelDriftPp.toFixed(1)}pp (train->test); score PSI(test vs validation)=${num(drift.scorePsi.psi)} (${drift.scorePsi.level}); max feature PSI=${num(drift.maxFeaturePsi.psi)} on ${drift.maxFeaturePsi.field} (${drift.maxFeaturePsi.level})`);
  for (const flag of drift.flags) lines.push(`  - ${flag}`);
  lines.push('');
  const slice = report.slices.summary;
  if (slice.lowestRecall.length > 0) {
    const worst = slice.lowestRecall[0];
    lines.push(
      `slices (n>=${report.slices.minSliceSize}; small slices excluded): lowest recall ${worst.group}=${worst.slice} (${worst.fn}/${worst.positives} missed, recall=${num(worst.recall)}, n=${worst.n})`,
    );
  }
  if (slice.largestCalibrationGap.length > 0) {
    const gap = slice.largestCalibrationGap[0];
    const signed = gap.calibrationGap >= 0 ? '+' : '';
    lines.push(`  largest calibration gap: ${gap.group}=${gap.slice} (${signed}${gap.calibrationGap.toFixed(3)}, n=${gap.n})`);
  }
  if (slice.unseenChannelPartner) {
    const partner = slice.unseenChannelPartner;
    lines.push(
      `  unseen channel=partner: n=${partner.n}, positives=${partner.positives}, tp=${partner.tp}, fn=${partner.fn}, fp=${partner.fp}, recall=${num(partner.recall)}, precision=${num(partner.precision)}${partner.smallSample ? ' (small sample)' : ''}`,
    );
  }
  lines.push(`  false negatives: ${slice.overall.fn} of ${slice.overall.positives} positives missed; false positives: ${slice.overall.fp}`);
  lines.push('');
  lines.push('Reminder: leaky/broken diagnostics live in run-leaky.mjs and are NOT valid evidence.');
  lines.push('Reference memo (do-not-ship-automation / pilot recommendation): memo/REFERENCE-MEMO.md');
  return `${lines.join('\n')}\n`;
}

export { roundDeep };
