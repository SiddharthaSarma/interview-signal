// Frozen group+time evaluation split for the classical-ML baseline lab.
//
// The protocol fixture defines three consecutive day windows. A row belongs to
// the split whose window contains its received_day. The `freezeSplit` function
// additionally enforces the group/time and duplicate integrity rules:
//
//   - every account_id appears in exactly one split;
//   - every near_dup_cluster appears in exactly one split;
//   - every row lands in exactly one split.
//
// Cross-split accounts or duplicate clusters are protocol errors, not silent
// drops. `overlapReport` quantifies exactly those violations for arbitrary
// (e.g., deliberately leaky random) splits so learners can see what leakage
// looks like numerically.

export const SPLIT_NAMES = ['train', 'validation', 'test'];

export class SplitIntegrityError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'SplitIntegrityError';
    this.details = details;
  }
}

/** Assign a received_day to a split according to the protocol windows. */
export function assignSplitByDay(day, protocol) {
  if (!Number.isInteger(day)) {
    throw new SplitIntegrityError(`received_day must be an integer (got ${JSON.stringify(day)})`);
  }
  for (const name of SPLIT_NAMES) {
    const window = protocol.splits[name];
    if (day >= window.day_start && day <= window.day_end) return name;
  }
  throw new SplitIntegrityError(`received_day ${day} is outside the protocol windows`);
}

/** Group rows by account and cluster helpers. */
function indexBy(rows, key) {
  const index = new Map();
  for (const row of rows) {
    const value = row[key];
    if (!index.has(value)) index.set(value, []);
    index.get(value).push(row.record_id);
  }
  return index;
}

function splitSets(rows) {
  const accounts = new Map();
  const clusters = new Map();
  for (const row of rows) {
    accounts.set(row.account_id, (accounts.get(row.account_id) ?? 0) + 1);
    clusters.set(row.near_dup_cluster, (clusters.get(row.near_dup_cluster) ?? 0) + 1);
  }
  return { accounts, clusters };
}

/**
 * Split cleaned rows by the frozen day windows and enforce group/time and
 * near-duplicate cluster integrity. Rows inside each split are sorted by
 * record_id so output order does not depend on input order.
 *
 * @param {object[]} rows cleaned rows (see clean.mjs)
 * @param {object} protocol frozen protocol fixture
 * @returns {{train: object[], validation: object[], test: object[]}}
 */
export function freezeSplit(rows, protocol) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new TypeError('rows must be a non-empty array');
  }
  const buckets = Object.fromEntries(SPLIT_NAMES.map((name) => [name, []]));
  for (const row of rows) {
    const name = assignSplitByDay(row.received_day, protocol);
    buckets[name].push(row);
  }
  for (const name of SPLIT_NAMES) {
    if (buckets[name].length === 0) {
      throw new SplitIntegrityError(`split ${name} is empty`);
    }
    buckets[name].sort((a, b) => (a.record_id < b.record_id ? -1 : a.record_id > b.record_id ? 1 : 0));
  }

  // Account integrity: an account must not contribute rows to two splits.
  const accountSplits = new Map();
  for (const name of SPLIT_NAMES) {
    for (const account of splitSets(buckets[name]).accounts.keys()) {
      if (!accountSplits.has(account)) accountSplits.set(account, []);
      accountSplits.get(account).push(name);
    }
  }
  const crossingAccounts = [...accountSplits.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([account, names]) => ({ account, splits: names }));

  // Cluster integrity: near-duplicates must not be on both sides of a split.
  const clusterSplits = new Map();
  for (const name of SPLIT_NAMES) {
    for (const cluster of splitSets(buckets[name]).clusters.keys()) {
      if (!clusterSplits.has(cluster)) clusterSplits.set(cluster, []);
      clusterSplits.get(cluster).push(name);
    }
  }
  const crossingClusters = [...clusterSplits.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([cluster, names]) => ({ cluster, splits: names }));

  if (crossingAccounts.length > 0 || crossingClusters.length > 0) {
    throw new SplitIntegrityError(
      `frozen split violates group/time or duplicate integrity: ${crossingAccounts.length} crossing account(s), ${crossingClusters.length} crossing near-duplicate cluster(s)`,
      { crossingAccounts, crossingClusters },
    );
  }
  return buckets;
}

/**
 * Summary statistics for one split's cleaned rows.
 */
export function splitStats(rows) {
  const positives = rows.reduce((sum, row) => sum + row.escalation, 0);
  const { accounts, clusters } = splitSets(rows);
  const clusterSizes = [...clusters.values()];
  // A row is part of a near-duplicate group if its cluster has >1 row.
  const clustersWithDuplicates = clusterSizes.filter((size) => size > 1);
  const rowsInNearDuplicateClusters = clustersWithDuplicates.reduce((sum, size) => sum + size, 0);
  return {
    rows: rows.length,
    positives,
    negatives: rows.length - positives,
    prevalence: rows.length === 0 ? 0 : positives / rows.length,
    accounts: accounts.size,
    clusters: clusters.size,
    duplicateClusters: clustersWithDuplicates.length,
    rowsInNearDuplicateClusters,
  };
}

/**
 * Quantify leakage for an arbitrary split map (`{train, validation, test}` of
 * cleaned rows), whether or not it obeys the integrity rules. The frozen split
 * has zero in every leakage bucket; a random row split does not.
 */
export function overlapReport(split) {
  for (const name of SPLIT_NAMES) {
    if (!Array.isArray(split[name])) throw new TypeError(`split.${name} must be an array`);
  }
  const accountSplits = new Map();
  const clusterSplits = new Map();
  for (const name of SPLIT_NAMES) {
    for (const account of splitSets(split[name]).accounts.keys()) {
      if (!accountSplits.has(account)) accountSplits.set(account, new Set());
      accountSplits.get(account).add(name);
    }
    for (const cluster of splitSets(split[name]).clusters.keys()) {
      if (!clusterSplits.has(cluster)) clusterSplits.set(cluster, new Set());
      clusterSplits.get(cluster).add(name);
    }
  }
  const accountsInMultipleSplits = [...accountSplits.values()].filter((s) => s.size > 1).length;
  const clustersInMultipleSplits = [...clusterSplits.values()].filter((s) => s.size > 1).length;

  const trainAccounts = new Set(split.train.map((row) => row.account_id));
  const trainClusters = new Set(split.train.map((row) => row.near_dup_cluster));
  const rowsInEvalWithTrainAccount = (rows) =>
    rows.filter((row) => trainAccounts.has(row.account_id)).length;
  const rowsInEvalWithTrainCluster = (rows) =>
    rows.filter((row) => trainClusters.has(row.near_dup_cluster)).length;

  return {
    accountsInMultipleSplits,
    clustersInMultipleSplits,
    validationRowsWithTrainAccount: rowsInEvalWithTrainAccount(split.validation),
    validationRowsWithTrainCluster: rowsInEvalWithTrainCluster(split.validation),
    testRowsWithTrainAccount: rowsInEvalWithTrainAccount(split.test),
    testRowsWithTrainCluster: rowsInEvalWithTrainCluster(split.test),
    clean:
      accountsInMultipleSplits === 0 &&
      clustersInMultipleSplits === 0 &&
      rowsInEvalWithTrainAccount(split.validation) === 0 &&
      rowsInEvalWithTrainCluster(split.validation) === 0 &&
      rowsInEvalWithTrainAccount(split.test) === 0 &&
      rowsInEvalWithTrainCluster(split.test) === 0,
  };
}

/**
 * Human-readable per-split summary rows for the report. Kept as data so tests
 * and the CLI share one source of truth.
 */
export function describeSplit(split, protocol) {
  const names = SPLIT_NAMES;
  return names.map((name) => ({
    split: name,
    day_start: protocol.splits[name].day_start,
    day_end: protocol.splits[name].day_end,
    ...splitStats(split[name]),
  }));
}

// Exposed for tests/maintenance: rows grouped by a key, sorted by key.
export function groupRowsBy(rows, key) {
  const groups = indexBy(rows, key);
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
