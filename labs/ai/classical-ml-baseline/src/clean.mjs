// Dirty-data cleaning for the classical-ML baseline lab.
//
// The synthetic fixture stores dirty encodings (nulls, "NA"/"unknown"/"" tokens,
// -1 sentinels for non-negative counters, numeric values encoded as strings,
// and case/whitespace variants of categories). This module is the ONLY place
// that converts raw fixture rows into typed rows. Cleaning rules are fixed and
// domain-level (not learned from data), so they do not leak evaluation
// statistics; learned preprocessing (medians, means, vocabularies) lives in
// preprocess.mjs and is fit on the training split only.
//
// Cleaning rules:
//   - numeric: null/undefined or (after trim/lowercase) "", "na", "n/a",
//     "unknown", "none", "null", "nan" -> missing; numeric strings are parsed;
//     -1 for non-negative fields is a missing sentinel; non-finite values,
//     unparseable strings, negative values for non-negative fields, and
//     sentiment outside [-1, 1] are errors.
//   - categorical: null or missing tokens -> null; trim + lowercase; values
//     outside the documented categories are errors (the cleaning rule does not
//     invent a category for typos it does not know).
//   - label: integer 0 or 1.

import { NUMERIC_FIELDS } from './dataset.mjs';

export const MISSING_TOKENS = new Set(['', 'na', 'n/a', 'unknown', 'none', 'null', 'nan']);
export const ALLOWED_CATEGORIES = {
  channel: new Set(['email', 'chat', 'phone', 'web', 'partner']),
  plan_tier: new Set(['free', 'plus', 'pro', 'enterprise']),
};

function toMissingIfToken(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const token = value.trim().toLowerCase();
    if (MISSING_TOKENS.has(token)) return null;
    return token;
  }
  return value;
}

/**
 * Clean one numeric cell.
 *
 * @param {unknown} raw
 * @param {{name: string, nonNegative: boolean}} field
 * @returns {number | null}
 */
export function cleanNumeric(raw, field) {
  if (raw === null || raw === undefined) return null;
  let value;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (MISSING_TOKENS.has(trimmed.toLowerCase())) return null;
    value = Number(trimmed);
    if (!Number.isFinite(value)) {
      throw new RangeError(`${field.name}: cannot parse numeric string ${JSON.stringify(raw)}`);
    }
  } else if (typeof raw === 'number') {
    value = raw;
  } else {
    throw new TypeError(`${field.name}: expected number, numeric string, or missing token`);
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`${field.name}: value must be finite`);
  }
  if (field.nonNegative && value === -1) return null; // documented sentinel
  if (field.nonNegative && value < 0) {
    throw new RangeError(`${field.name}: negative value ${value} (only -1 is a missing sentinel)`);
  }
  if (field.name === 'sentiment_score' && (value < -1 || value > 1)) {
    throw new RangeError(`sentiment_score: value ${value} outside [-1, 1]`);
  }
  return value;
}

/**
 * Clean one categorical cell.
 *
 * @param {unknown} raw
 * @param {'channel' | 'plan_tier'} name
 * @returns {string | null}
 */
export function cleanCategorical(raw, name) {
  const value = toMissingIfToken(raw);
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new TypeError(`${name}: expected string or missing token`);
  }
  if (!ALLOWED_CATEGORIES[name].has(value)) {
    throw new RangeError(`${name}: unknown category ${JSON.stringify(raw)}`);
  }
  return value;
}

/**
 * Clean one raw fixture row into the typed row shape used everywhere else.
 * `received_day`, `record_id`, `account_id`, and `near_dup_cluster` are
 * provenance/split fields and are validated, never used as model features.
 */
export function cleanRow(raw) {
  if (raw === null || typeof raw !== 'object') {
    throw new TypeError('row must be an object');
  }
  if (typeof raw.record_id !== 'string' || raw.record_id.length === 0) {
    throw new TypeError('record_id must be a non-empty string');
  }
  if (typeof raw.account_id !== 'string' || !/^A-\d{3}$/.test(raw.account_id)) {
    throw new TypeError(`account_id: invalid value ${JSON.stringify(raw.account_id)}`);
  }
  if (!Number.isInteger(raw.received_day) || raw.received_day < 0) {
    throw new RangeError(`received_day: invalid value ${JSON.stringify(raw.received_day)}`);
  }
  if (typeof raw.near_dup_cluster !== 'string' || !/^C-\d{4}$/.test(raw.near_dup_cluster)) {
    throw new TypeError(`near_dup_cluster: invalid value ${JSON.stringify(raw.near_dup_cluster)}`);
  }
  if (raw.escalation !== 0 && raw.escalation !== 1) {
    throw new RangeError(`escalation: expected 0 or 1, got ${JSON.stringify(raw.escalation)}`);
  }
  const cleaned = {
    record_id: raw.record_id,
    account_id: raw.account_id,
    received_day: raw.received_day,
    channel: cleanCategorical(raw.channel, 'channel'),
    plan_tier: cleanCategorical(raw.plan_tier, 'plan_tier'),
    escalation: raw.escalation,
    near_dup_cluster: raw.near_dup_cluster,
  };
  for (const field of NUMERIC_FIELDS) {
    cleaned[field.name] = cleanNumeric(raw[field.name], field);
  }
  return cleaned;
}

/** Clean a full fixture (object with synthetic metadata + rows). */
export function cleanDataset(dataset) {
  if (!dataset || dataset.meta?.synthetic !== true || !Array.isArray(dataset.rows)) {
    throw new Error('dataset must be a synthetic fixture with meta.synthetic === true and a rows array');
  }
  return dataset.rows.map(cleanRow);
}

/** True when the cleaned value is absent for a feature cell. */
export function isMissing(cleanedRow, field) {
  return cleanedRow[field] === null || cleanedRow[field] === undefined;
}
