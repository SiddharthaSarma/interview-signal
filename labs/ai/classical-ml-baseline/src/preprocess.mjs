// Leakage-safe preprocessing for the classical-ML baseline lab.
//
// The preprocessor is fit on the TRAINING split only and then applied unchanged
// to validation and test:
//
//   - numeric columns: train median imputation, train mean/std standardization
//     (population std, ddof=0, over imputed train values), plus an explicit
//     missing-indicator column per numeric field;
//   - categorical columns: train vocabulary one-hot encoding with an explicit
//     `__missing__` column and an `__unseen__` column that catches categories
//     never seen in training (the synthetic test cohort contains channel
//     "partner", unseen in train);
//   - forbidden fields (record_id, account_id, received_day, near_dup_cluster,
//     escalation) never enter the feature matrix.
//
// Fixing medians/means/vocabularies on train prevents evaluation-statistic
// leakage. Under the deliberately broken/leaky variant (broken.mjs), the same
// functions are fit on all rows (train+validation+test), which is one of the
// diagnosed defects.

import { NUMERIC_FIELDS, CATEGORICAL_FIELDS } from './dataset.mjs';

export const MISSING_CATEGORY = '__missing__';
export const UNSEEN_CATEGORY = '__unseen__';
export const MISSING_INDICATOR_SUFFIX = '__missing';

const CATEGORICAL_NAMES = CATEGORICAL_FIELDS.map((field) => field.name);
const NUMERIC_NAMES = NUMERIC_FIELDS.map((field) => field.name);

function sortedValues(rows, field) {
  const values = [];
  for (const row of rows) {
    const value = row[field];
    if (value !== null && value !== undefined) values.push(value);
  }
  values.sort((a, b) => a - b);
  return values;
}

/** Median with linear interpolation between the two middle values. */
export function median(sorted) {
  if (!Array.isArray(sorted) || sorted.length === 0) {
    throw new RangeError('median needs a non-empty array');
  }
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function populationStd(values, avg) {
  if (values.length === 0) return 1;
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Fit imputers, scalers, and vocabularies on the given rows. Callers must pass
 * the TRAIN split for the frozen protocol; tests assert that changing
 * validation/test rows leaves the result unchanged.
 *
 * @param {object[]} fitRows cleaned rows
 * @returns {object} preprocessor
 */
export function fitPreprocessor(fitRows) {
  if (!Array.isArray(fitRows) || fitRows.length === 0) {
    throw new RangeError('fitPreprocessor needs a non-empty row array');
  }
  for (const row of fitRows) {
    for (const field of NUMERIC_NAMES) {
      if (row[field] !== null && row[field] !== undefined && !Number.isFinite(row[field])) {
        throw new TypeError(`non-finite numeric value in ${field}`);
      }
    }
  }

  const numeric = [];
  const featureNames = [];
  for (const field of NUMERIC_FIELDS) {
    const name = field.name;
    const present = sortedValues(fitRows, name);
    if (present.length === 0) {
      throw new RangeError(`cannot fit ${name}: no non-missing training values`);
    }
    const med = median(present);
    const imputed = fitRows.map((row) => (row[name] === null || row[name] === undefined ? med : row[name]));
    const avg = mean(imputed);
    const std = populationStd(imputed, avg);
    const scale = std < 1e-9 ? 1 : std;
    const missingCount = fitRows.length - present.length;
    numeric.push({
      field: name,
      median: med,
      mean: avg,
      std: scale,
      missingRate: missingCount / fitRows.length,
      min: present[0],
      max: present[present.length - 1],
    });
    featureNames.push(name, `${name}${MISSING_INDICATOR_SUFFIX}`);
  }

  const categorical = [];
  for (const name of CATEGORICAL_NAMES) {
    const categories = [...new Set(fitRows.map((row) => row[name]).filter((value) => value !== null))].sort();
    const vocab = [...categories, MISSING_CATEGORY, UNSEEN_CATEGORY];
    categorical.push({
      field: name,
      categories,
      vocab,
      missingCount: fitRows.filter((row) => row[name] === null).length,
      missingRate: fitRows.filter((row) => row[name] === null).length / fitRows.length,
    });
    for (const value of vocab) featureNames.push(`${name}=${value}`);
  }

  return {
    fitSplit: 'train',
    fitRowCount: fitRows.length,
    numeric,
    categorical,
    featureNames,
    featureIndex: Object.fromEntries(featureNames.map((name, index) => [name, index])),
    numericNames: NUMERIC_NAMES,
    categoricalNames: CATEGORICAL_NAMES,
  };
}

function encodeRow(preprocessor, row) {
  const vector = [];
  const numericByField = Object.fromEntries(preprocessor.numeric.map((entry) => [entry.field, entry]));
  for (const name of preprocessor.numericNames) {
    const entry = numericByField[name];
    const raw = row[name];
    const missing = raw === null || raw === undefined;
    const value = missing ? entry.median : raw;
    vector.push((value - entry.mean) / entry.std);
    vector.push(missing ? 1 : 0);
  }
  for (const entry of preprocessor.categorical) {
    const raw = row[entry.field];
    let encoded;
    if (raw === null || raw === undefined) encoded = MISSING_CATEGORY;
    else if (entry.categories.includes(raw)) encoded = raw;
    else encoded = UNSEEN_CATEGORY;
    for (const value of entry.vocab) vector.push(value === encoded ? 1 : 0);
  }
  if (vector.length !== preprocessor.featureNames.length) {
    throw new Error(`feature width mismatch: ${vector.length} vs ${preprocessor.featureNames.length}`);
  }
  for (const value of vector) {
    if (!Number.isFinite(value)) throw new RangeError('encoded feature value is not finite');
  }
  return vector;
}

/**
 * Transform rows using a preprocessor fit on train. Returns the design matrix
 * and the feature names so callers cannot accidentally lose the column order.
 */
export function transformRows(preprocessor, rows) {
  if (!Array.isArray(rows)) throw new TypeError('rows must be an array');
  return {
    X: rows.map((row) => encodeRow(preprocessor, row)),
    featureNames: preprocessor.featureNames,
    rows: rows.length,
  };
}

/** Compact serializable audit of what was fit on which rows (for the report). */
export function preprocessorAudit(preprocessor) {
  return {
    fitSplit: preprocessor.fitSplit,
    fitRowCount: preprocessor.fitRowCount,
    numeric: preprocessor.numeric.map((entry) => ({
      field: entry.field,
      median: entry.median,
      mean: entry.mean,
      std: entry.std,
      missingRate: entry.missingRate,
    })),
    categorical: preprocessor.categorical.map((entry) => ({
      field: entry.field,
      categories: [...entry.categories],
      missingRate: entry.missingRate,
      hasMissingColumn: entry.vocab.includes(MISSING_CATEGORY),
      hasUnseenColumn: entry.vocab.includes(UNSEEN_CATEGORY),
    })),
    featureNames: [...preprocessor.featureNames],
    featureCount: preprocessor.featureNames.length,
  };
}

/**
 * Verify that a design matrix is finite and has the expected width; used by
 * model entry points and the pipeline.
 */
export function assertDesignMatrix(X, expectedWidth) {
  if (!Array.isArray(X) || X.length === 0) throw new RangeError('X must be a non-empty 2-D array');
  const width = Array.isArray(X[0]) ? X[0].length : -1;
  if (width <= 0) throw new RangeError('X must have at least one column');
  if (expectedWidth !== undefined && width !== expectedWidth) {
    throw new RangeError(`X width ${width} does not match expected ${expectedWidth}`);
  }
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== width) throw new RangeError('X must be rectangular');
    for (const value of row) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new RangeError('X must contain only finite numbers');
      }
    }
  }
  return { rows: X.length, cols: width };
}
