// Drift analysis for the classical-ML baseline lab.
//
// Compares train / validation / test feature distributions and the selected
// model's validation / test score and calibration behaviour. The drift is
// REAL in the sense that the synthetic cohorts were generated with earlier
// cohorts having newer accounts, fewer prior tickets, smaller refunds, faster
// responses, less negative sentiment, and lower escalation prevalence. The
// test cohort also contains a channel unseen in training.
//
// PSI (population stability index):
//   - numeric features: train equal-frequency bins (quintiles); internal edges
//     are the train quantiles at 1/B..(B-1)/B, deduplicated; values below the
//     first edge go to bin 0 and above the last edge to the last bin;
//   - categorical features: train categories plus explicit `__missing__` and
//     `__unseen__` buckets;
//   - PSI = sum (actual - expected) * ln(actual / expected), with proportions
//     clamped to [1e-6, 1] to avoid log(0). Identical distributions give 0.
//   - Heuristic labels only (protocol): >= 0.10 moderate, >= 0.25 significant.
//     PSI is not a hypothesis test and does not account for sampling noise.
//
// Missing-rate drift is reported separately (PSI ignores missingness for
// numeric features); unseen categories show up in the categorical PSI and in
// explicit counts.

import { expectedCalibrationError, quantile } from './metrics.mjs';
import { NUMERIC_FIELDS, CATEGORICAL_FIELDS } from './dataset.mjs';

export const PSI_EPSILON = 1e-6;
export const PSI_MODERATE = 0.1;
export const PSI_SIGNIFICANT = 0.25;

/** PSI from aligned expected/actual bin counts. */
export function psiFromCounts(expectedCounts, actualCounts, epsilon = PSI_EPSILON) {
  if (!Array.isArray(expectedCounts) || !Array.isArray(actualCounts)) {
    throw new TypeError('expectedCounts and actualCounts must be arrays');
  }
  if (expectedCounts.length !== actualCounts.length || expectedCounts.length === 0) {
    throw new RangeError('expectedCounts and actualCounts must be non-empty and aligned');
  }
  let expectedTotal = 0;
  let actualTotal = 0;
  for (let i = 0; i < expectedCounts.length; i += 1) {
    const e = expectedCounts[i];
    const a = actualCounts[i];
    if (!Number.isFinite(e) || !Number.isFinite(a) || e < 0 || a < 0) {
      throw new RangeError('bin counts must be non-negative finite numbers');
    }
    expectedTotal += e;
    actualTotal += a;
  }
  if (expectedTotal === 0 || actualTotal === 0) throw new RangeError('bin counts must have positive totals');
  if (typeof epsilon !== 'number' || !Number.isFinite(epsilon) || epsilon <= 0 || epsilon >= 1) {
    throw new RangeError('epsilon must be in (0, 1)');
  }
  let psi = 0;
  for (let i = 0; i < expectedCounts.length; i += 1) {
    const expected = Math.min(1, Math.max(epsilon, expectedCounts[i] / expectedTotal));
    const actual = Math.min(1, Math.max(epsilon, actualCounts[i] / actualTotal));
    psi += (actual - expected) * Math.log(actual / expected);
  }
  return psi;
}

/** Heuristic PSI label from the frozen protocol thresholds. */
export function psiLevel(psi) {
  if (psi >= PSI_SIGNIFICANT) return 'significant';
  if (psi >= PSI_MODERATE) return 'moderate';
  return 'low';
}

/** Internal quantile edges for numeric PSI bins; duplicate edges are collapsed. */
export function quantileEdges(sortedValues, bins = 5) {
  if (!Array.isArray(sortedValues) || sortedValues.length === 0) {
    throw new RangeError('quantileEdges needs a non-empty sorted array');
  }
  if (!Number.isInteger(bins) || bins < 2) throw new RangeError('bins must be an integer >= 2');
  const edges = [];
  for (let k = 1; k < bins; k += 1) {
    const edge = quantile(sortedValues, k / bins);
    if (edges.length === 0 || edge > edges[edges.length - 1]) edges.push(edge);
  }
  return edges;
}

/** Assign a value to a bin given ascending internal edges. */
export function assignBin(value, edges) {
  for (let i = 0; i < edges.length; i += 1) {
    if (value <= edges[i]) return i;
  }
  return edges.length;
}

function binCounts(values, edges) {
  const counts = new Array(edges.length + 1).fill(0);
  for (const value of values) counts[assignBin(value, edges)] += 1;
  return counts;
}

function meanStd(values) {
  if (values.length === 0) return { mean: 0, std: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, std: Math.sqrt(variance) };
}

function numericDrift(trainRows, actualRows, field, bins) {
  const trainValues = trainRows.map((row) => row[field]).filter((value) => value !== null && value !== undefined);
  const actualValues = actualRows.map((row) => row[field]).filter((value) => value !== null && value !== undefined);
  if (trainValues.length === 0 || actualValues.length === 0) {
    throw new RangeError(`${field}: no non-missing values to compare`);
  }
  const trainSorted = [...trainValues].sort((a, b) => a - b);
  const edges = quantileEdges(trainSorted, bins);
  const expectedCounts = binCounts(trainValues, edges);
  const actualCounts = binCounts(actualValues, edges);
  const trainStats = meanStd(trainValues);
  const actualStats = meanStd(actualValues);
  return {
    psi: psiFromCounts(expectedCounts, actualCounts),
    expectedCounts,
    actualCounts,
    edges,
    trainMean: trainStats.mean,
    trainStd: trainStats.std,
    actualMean: actualStats.mean,
    actualStd: actualStats.std,
    standardizedMeanShift: trainStats.std < 1e-9 ? 0 : (actualStats.mean - trainStats.mean) / trainStats.std,
  };
}

function categoricalDrift(trainRows, actualRows, field) {
  const trainValues = trainRows.map((row) => row[field]);
  const actualValues = actualRows.map((row) => row[field]);
  const categories = [...new Set(trainValues.filter((value) => value !== null))].sort();
  const bucketLabels = [...categories, '__missing__', '__unseen__'];
  const toBucket = (value, { allowUnseen }) => {
    if (value === null || value === undefined) return '__missing__';
    if (categories.includes(value)) return value;
    if (allowUnseen) return '__unseen__';
    return '__unseen__';
  };
  const expectedCounts = new Array(bucketLabels.length).fill(0);
  const actualCounts = new Array(bucketLabels.length).fill(0);
  for (const value of trainValues) expectedCounts[bucketLabels.indexOf(toBucket(value, { allowUnseen: false }))] += 1;
  for (const value of actualValues) actualCounts[bucketLabels.indexOf(toBucket(value, { allowUnseen: true }))] += 1;
  const unseenRows = actualValues.filter((value) => value !== null && !categories.includes(value)).length;
  const missingRows = actualValues.filter((value) => value === null).length;
  return {
    psi: psiFromCounts(expectedCounts, actualCounts),
    categories,
    expectedCounts,
    actualCounts,
    actualUnseenRows: unseenRows,
    actualMissingRows: missingRows,
    actualMissingRate: actualValues.length === 0 ? 0 : missingRows / actualValues.length,
  };
}

function missingRate(rows, field) {
  let missing = 0;
  for (const row of rows) {
    if (row[field] === null || row[field] === undefined) missing += 1;
  }
  return rows.length === 0 ? 0 : missing / rows.length;
}

/** Label prevalence drift across the three frozen splits. */
export function labelDrift({ trainRows, validationRows, testRows }) {
  const summarize = (rows) => {
    const positives = rows.reduce((sum, row) => sum + row.escalation, 0);
    return { rows: rows.length, positives, prevalence: rows.length === 0 ? 0 : positives / rows.length };
  };
  const train = summarize(trainRows);
  const validation = summarize(validationRows);
  const test = summarize(testRows);
  return {
    train,
    validation,
    test,
    testMinusTrainPp: (test.prevalence - train.prevalence) * 100,
    validationMinusTrainPp: (validation.prevalence - train.prevalence) * 100,
    testMinusValidationPp: (test.prevalence - validation.prevalence) * 100,
    testVsTrainRatio: train.prevalence === 0 ? null : test.prevalence / train.prevalence,
  };
}

/** Feature-distribution drift: numeric and categorical fields vs train. */
export function featureDrift({ trainRows, validationRows, testRows, psiBins = 5 }) {
  const features = [];
  for (const field of NUMERIC_FIELDS.map((entry) => entry.name)) {
    const validation = numericDrift(trainRows, validationRows, field, psiBins);
    const test = numericDrift(trainRows, testRows, field, psiBins);
    const trainMissingRate = missingRate(trainRows, field);
    const validationMissingRate = missingRate(validationRows, field);
    const testMissingRate = missingRate(testRows, field);
    features.push({
      field,
      type: 'numeric',
      trainMissingRate,
      validationMissingRate,
      testMissingRate,
      missingDeltaTestVsTrainPp: (testMissingRate - trainMissingRate) * 100,
      trainMean: test.trainMean,
      trainStd: test.trainStd,
      validationMean: validation.actualMean,
      testMean: test.actualMean,
      validationStandardizedMeanShift: validation.standardizedMeanShift,
      testStandardizedMeanShift: test.standardizedMeanShift,
      psiValidationVsTrain: validation.psi,
      psiTestVsTrain: test.psi,
      psiLevelTestVsTrain: psiLevel(test.psi),
    });
  }
  for (const field of CATEGORICAL_FIELDS.map((entry) => entry.name)) {
    const validation = categoricalDrift(trainRows, validationRows, field);
    const test = categoricalDrift(trainRows, testRows, field);
    const trainMissingRate = missingRate(trainRows, field);
    const validationMissingRate = missingRate(validationRows, field);
    const testMissingRate = missingRate(testRows, field);
    features.push({
      field,
      type: 'categorical',
      categories: test.categories,
      trainMissingRate,
      validationMissingRate,
      testMissingRate,
      missingDeltaTestVsTrainPp: (testMissingRate - trainMissingRate) * 100,
      validationUnseenRows: validation.actualUnseenRows,
      testUnseenRows: test.actualUnseenRows,
      psiValidationVsTrain: validation.psi,
      psiTestVsTrain: test.psi,
      psiLevelTestVsTrain: psiLevel(test.psi),
    });
  }
  return features;
}

/** Score-distribution and calibration drift: test vs validation (out-of-sample). */
export function scoreDrift({ validationRows, testRows, validationScores, testScores, bins = 5, calibrationBins = 10 }) {
  if (validationScores.length !== validationRows.length || testScores.length !== testRows.length) {
    throw new RangeError('scores must align with rows');
  }
  const validationSorted = [...validationScores].sort((a, b) => a - b);
  const edges = quantileEdges(validationSorted, bins);
  const expectedCounts = binCounts(validationScores, edges);
  const actualCounts = binCounts(testScores, edges);
  const psi = psiFromCounts(expectedCounts, actualCounts);
  const validationStats = meanStd(validationScores);
  const testStats = meanStd(testScores);
  const validationLabels = validationRows.map((row) => row.escalation);
  const testLabels = testRows.map((row) => row.escalation);
  const validationPrevalence = validationLabels.reduce((a, b) => a + b, 0) / validationLabels.length;
  const testPrevalence = testLabels.reduce((a, b) => a + b, 0) / testLabels.length;
  const validationEce = expectedCalibrationError(validationLabels, validationScores, calibrationBins);
  const testEce = expectedCalibrationError(testLabels, testScores, calibrationBins);
  return {
    psiTestVsValidation: psi,
    psiLevel: psiLevel(psi),
    expectedCounts,
    actualCounts,
    edges,
    validationMean: validationStats.mean,
    validationStd: validationStats.std,
    testMean: testStats.mean,
    testStd: testStats.std,
    standardizedMeanShift: validationStats.std < 1e-9 ? 0 : (testStats.mean - validationStats.mean) / validationStats.std,
    calibration: {
      validationEce,
      testEce,
      eceDelta: testEce - validationEce,
      validationMeanPredicted: validationStats.mean,
      testMeanPredicted: testStats.mean,
      validationObservedPrevalence: validationPrevalence,
      testObservedPrevalence: testPrevalence,
      validationCalibrationGap: validationPrevalence - validationStats.mean,
      testCalibrationGap: testPrevalence - testStats.mean,
    },
  };
}

/**
 * Full drift report for the frozen protocol. `validationScores`/`testScores`
 * are the selected model's out-of-sample scores; train scores are deliberately
 * not used for score drift because they are in-sample.
 */
export function computeDrift({
  trainRows,
  validationRows,
  testRows,
  validationScores,
  testScores,
  psiBins = 5,
  calibrationBins = 10,
}) {
  if (!Array.isArray(trainRows) || !Array.isArray(validationRows) || !Array.isArray(testRows)) {
    throw new TypeError('trainRows, validationRows and testRows must be arrays');
  }
  const labels = labelDrift({ trainRows, validationRows, testRows });
  const features = featureDrift({ trainRows, validationRows, testRows, psiBins });
  const score = scoreDrift({ validationRows, testRows, validationScores, testScores, bins: psiBins, calibrationBins });

  const sortedByPsi = [...features].sort((a, b) => b.psiTestVsTrain - a.psiTestVsTrain || (a.field < b.field ? -1 : 1));
  const sortedByMissing = [...features].sort((a, b) => b.missingDeltaTestVsTrainPp - a.missingDeltaTestVsTrainPp || (a.field < b.field ? -1 : 1));
  const maxPsi = sortedByPsi[0];
  const maxMissing = sortedByMissing[0];

  const flags = [];
  if (Math.abs(labels.testMinusTrainPp) >= 1) {
    flags.push(
      `label prevalence shifted ${labels.testMinusTrainPp >= 0 ? '+' : ''}${labels.testMinusTrainPp.toFixed(1)}pp from train to test (${(labels.train.prevalence * 100).toFixed(1)}% -> ${(labels.test.prevalence * 100).toFixed(1)}%)`,
    );
  }
  for (const feature of sortedByPsi) {
    if (feature.psiTestVsTrain >= PSI_MODERATE) {
      const extra =
        feature.type === 'categorical' && feature.testUnseenRows > 0
          ? `; unseen category rows in test: ${feature.testUnseenRows}`
          : '';
      flags.push(`feature ${feature.field} PSI(test vs train)=${feature.psiTestVsTrain.toFixed(3)} (${feature.psiLevelTestVsTrain})${extra}`);
    }
  }
  for (const feature of sortedByMissing) {
    if (Math.abs(feature.missingDeltaTestVsTrainPp) >= 3) {
      flags.push(
        `missing rate ${feature.field} shifted ${feature.missingDeltaTestVsTrainPp >= 0 ? '+' : ''}${feature.missingDeltaTestVsTrainPp.toFixed(1)}pp (test vs train)`,
      );
    }
  }
  if (score.psiTestVsValidation >= PSI_MODERATE) {
    flags.push(`score PSI(test vs validation)=${score.psiTestVsValidation.toFixed(3)} (${score.psiLevel})`);
  }
  if (Math.abs(score.calibration.eceDelta) >= 0.02) {
    flags.push(
      `calibration gap widened: ECE ${score.calibration.validationEce.toFixed(3)} on validation -> ${score.calibration.testEce.toFixed(3)} on test; mean predicted ${score.calibration.testMeanPredicted.toFixed(3)} vs observed ${score.calibration.testObservedPrevalence.toFixed(3)}`,
    );
  }

  return {
    label: labels,
    features,
    score,
    summary: {
      labelDriftPp: labels.testMinusTrainPp,
      labelDriftRatio: labels.testVsTrainRatio,
      maxFeaturePsi: { field: maxPsi.field, type: maxPsi.type, psi: maxPsi.psiTestVsTrain, level: maxPsi.psiLevelTestVsTrain },
      maxMissingRateDelta: { field: maxMissing.field, deltaPp: maxMissing.missingDeltaTestVsTrainPp },
      scorePsi: { psi: score.psiTestVsValidation, level: score.psiLevel },
      calibration: score.calibration,
      flags,
    },
  };
}
