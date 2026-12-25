import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SPLIT_NAMES,
  SplitIntegrityError,
  assignSplitByDay,
  freezeSplit,
  splitStats,
  overlapReport,
  describeSplit,
  groupRowsBy,
} from '../src/split.mjs';
import { cleaned, frozenSplit, protocol } from './helpers.mjs';

test('protocol fixture pins the frozen split windows, capacity, costs, and rules', () => {
  assert.equal(protocol.protocol, 'frozen-eval-v1');
  assert.equal(protocol.synthetic, true);
  assert.deepEqual(protocol.splits, {
    train: { day_start: 0, day_end: 27 },
    validation: { day_start: 28, day_end: 34 },
    test: { day_start: 35, day_end: 41 },
  });
  assert.equal(protocol.decisionPolicy.capacityRate, 0.1);
  assert.equal(protocol.decisionPolicy.reviewCostUsd, 6);
  assert.equal(protocol.decisionPolicy.missedEscalationCostUsd, 45);
  assert.match(protocol.decisionPolicy.costFormula, /reviewCostUsd \* \(TP \+ FP\) \+ missedEscalationCostUsd \* FN/);
  assert.match(protocol.decisionPolicy.expectedCostFormula, /reviewCostUsd \* flagged/);
  assert.match(protocol.decisionPolicy.costOptimalProbability, /0\.133333/);
  assert.deepEqual(protocol.modelSelection.candidates, ['logistic-regression', 'gbdt-lite']);
  assert.match(protocol.modelSelection.rule, /validation PR-AUC/i);
  assert.equal(protocol.bootstrap.resamples, 500);
  assert.equal(protocol.bootstrap.seed, 20261259);
  assert.match(protocol.bootstrap.method, /account_id/);
  assert.equal(protocol.calibration.bins, 10);
  assert.equal(protocol.drift.psiBins, 5);
  assert.equal(protocol.leakyDiagnostics.targetEncodingSmoothing, 1);
  for (const field of ['record_id', 'account_id', 'received_day', 'near_dup_cluster', 'escalation']) {
    assert.ok(Object.hasOwn(protocol.excludedAsFeatures, field), `${field} documented as excluded`);
  }
});

test('assignSplitByDay maps each frozen day window and rejects out-of-range days', () => {
  const expected = [
    [0, 'train'],
    [27, 'train'],
    [28, 'validation'],
    [34, 'validation'],
    [35, 'test'],
    [41, 'test'],
  ];
  for (const [day, name] of expected) assert.equal(assignSplitByDay(day, protocol), name);
  assert.throws(() => assignSplitByDay(-1, protocol), SplitIntegrityError);
  assert.throws(() => assignSplitByDay(42, protocol), SplitIntegrityError);
  assert.throws(() => assignSplitByDay(1.5, protocol), SplitIntegrityError);
});

test('freezeSplit produces the frozen sizes, day ranges, and record-id ordering', () => {
  const split = freezeSplit(cleaned, protocol);
  assert.deepEqual(Object.keys(split).sort(), [...SPLIT_NAMES].sort());
  assert.equal(split.train.length, 678);
  assert.equal(split.validation.length, 219);
  assert.equal(split.test.length, 364);
  assert.equal(split.train.length + split.validation.length + split.test.length, cleaned.length);
  for (const name of SPLIT_NAMES) {
    const ids = split[name].map((row) => row.record_id);
    assert.deepEqual(ids, [...ids].sort(), `${name} rows sorted by record_id`);
    const window = protocol.splits[name];
    for (const row of split[name]) {
      assert.ok(row.received_day >= window.day_start && row.received_day <= window.day_end, `${row.record_id} in ${name} window`);
    }
  }
  // Output does not depend on input row order.
  const reversed = freezeSplit([...cleaned].reverse(), protocol);
  assert.deepEqual(reversed, split);
});

test('frozen split keeps every account and every near-duplicate cluster in exactly one split', () => {
  const split = freezeSplit(cleaned, protocol);
  const accountSplits = new Map();
  const clusterSplits = new Map();
  for (const name of SPLIT_NAMES) {
    for (const row of split[name]) {
      if (!accountSplits.has(row.account_id)) accountSplits.set(row.account_id, new Set());
      accountSplits.get(row.account_id).add(name);
      if (!clusterSplits.has(row.near_dup_cluster)) clusterSplits.set(row.near_dup_cluster, new Set());
      clusterSplits.get(row.near_dup_cluster).add(name);
    }
  }
  assert.equal(accountSplits.size, 148);
  assert.equal(clusterSplits.size, 1099);
  assert.ok([...accountSplits.values()].every((set) => set.size === 1), 'no account crosses splits');
  assert.ok([...clusterSplits.values()].every((set) => set.size === 1), 'no near-duplicate cluster crosses splits');
  // And the frozen split never shares accounts/clusters between train and eval.
  const report = overlapReport(split);
  assert.equal(report.clean, true);
  assert.equal(report.accountsInMultipleSplits, 0);
  assert.equal(report.clustersInMultipleSplits, 0);
  assert.equal(report.testRowsWithTrainAccount, 0);
  assert.equal(report.testRowsWithTrainCluster, 0);
  assert.equal(report.validationRowsWithTrainAccount, 0);
  assert.equal(report.validationRowsWithTrainCluster, 0);
});

test('frozen split positive counts and prevalence match the pinned report values', () => {
  const split = freezeSplit(cleaned, protocol);
  const train = splitStats(split.train);
  const validation = splitStats(split.validation);
  const test = splitStats(split.test);
  assert.deepEqual(
    [train.rows, train.positives, train.accounts, train.clusters, train.duplicateClusters, train.rowsInNearDuplicateClusters],
    [678, 57, 80, 592, 86, 172],
  );
  assert.deepEqual(
    [validation.rows, validation.positives, validation.accounts, validation.clusters, validation.duplicateClusters, validation.rowsInNearDuplicateClusters],
    [219, 24, 26, 193, 26, 52],
  );
  assert.deepEqual(
    [test.rows, test.positives, test.accounts, test.clusters, test.duplicateClusters, test.rowsInNearDuplicateClusters],
    [364, 55, 42, 314, 50, 100],
  );
  assert.ok(Math.abs(train.prevalence - 57 / 678) < 1e-12);
  assert.ok(Math.abs(validation.prevalence - 24 / 219) < 1e-12);
  assert.ok(Math.abs(test.prevalence - 55 / 364) < 1e-12);
  assert.equal(train.negatives, 678 - 57);
  // describeSplit mirrors splitStats + protocol windows.
  const described = describeSplit(split, protocol);
  assert.deepEqual(
    described.map((entry) => [entry.split, entry.day_start, entry.day_end, entry.rows, entry.positives]),
    [
      ['train', 0, 27, 678, 57],
      ['validation', 28, 34, 219, 24],
      ['test', 35, 41, 364, 55],
    ],
  );
});

test('freezeSplit rejects an account that crosses day windows', () => {
  const rows = cleaned.map((row) => ({ ...row }));
  // Take a train-cohort account and move one of its rows into the test window.
  const target = rows.find((row) => row.received_day <= 27);
  const sameAccount = rows.find((row) => row.account_id === target.account_id && row.received_day <= 27);
  assert.ok(sameAccount);
  sameAccount.received_day = 35;
  assert.throws(
    () => freezeSplit(rows, protocol),
    (error) => {
      assert.ok(error instanceof SplitIntegrityError);
      assert.match(error.message, /crossing account/);
      assert.ok(error.details.crossingAccounts.length >= 1);
      assert.ok(error.details.crossingAccounts.some((entry) => entry.account === target.account_id));
      return true;
    },
  );
});

test('freezeSplit rejects a near-duplicate cluster that crosses day windows', () => {
  const rows = cleaned.map((row) => ({ ...row }));
  // Find a clone in train and move it into the test window (account may or may not cross; cluster definitely does).
  const byCluster = new Map();
  for (const row of rows) {
    if (!byCluster.has(row.near_dup_cluster)) byCluster.set(row.near_dup_cluster, []);
    byCluster.get(row.near_dup_cluster).push(row);
  }
  const pair = [...byCluster.values()].find((group) => group.length === 2 && group.every((row) => row.received_day <= 27));
  assert.ok(pair, 'expected a near-duplicate pair in train');
  pair[1].received_day = 38;
  assert.throws(
    () => freezeSplit(rows, protocol),
    (error) => {
      assert.ok(error instanceof SplitIntegrityError);
      assert.match(error.message, /near-duplicate cluster/);
      assert.ok(error.details.crossingClusters.some((entry) => entry.cluster === pair[0].near_dup_cluster));
      return true;
    },
  );
});

test('overlapReport quantifies account/cluster leakage for a random row-level split', () => {
  // Deterministic row-level shuffle, 70/15/15, ignoring accounts/clusters.
  let state = 20261259;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = cleaned.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const n = cleaned.length;
  const trainEnd = Math.floor(0.7 * n);
  const validationEnd = Math.floor(0.85 * n);
  const randomSplit = {
    train: order.slice(0, trainEnd).map((index) => cleaned[index]),
    validation: order.slice(trainEnd, validationEnd).map((index) => cleaned[index]),
    test: order.slice(validationEnd).map((index) => cleaned[index]),
  };
  const report = overlapReport(randomSplit);
  assert.equal(report.clean, false);
  assert.ok(report.accountsInMultipleSplits > 100, 'most accounts appear in more than one split');
  assert.ok(report.clustersInMultipleSplits > 50, 'many near-duplicate clusters cross splits');
  assert.ok(report.testRowsWithTrainAccount > 150, 'almost every test row shares an account with train');
  assert.ok(report.testRowsWithTrainCluster > 20, 'some test rows have a near-duplicate in train');
  assert.equal(report.testRowsWithTrainCluster, 41);
  assert.equal(report.testRowsWithTrainAccount, 190);
  assert.equal(report.accountsInMultipleSplits, 141);
  assert.equal(report.clustersInMultipleSplits, 85);
});

test('overlapReport counts controlled leakage on a tiny hand-built split', () => {
  const rows = [
    { record_id: 'T-1', account_id: 'A-001', near_dup_cluster: 'C-0001' },
    { record_id: 'T-2', account_id: 'A-001', near_dup_cluster: 'C-0001' },
    { record_id: 'T-3', account_id: 'A-002', near_dup_cluster: 'C-0002' },
    { record_id: 'T-4', account_id: 'A-003', near_dup_cluster: 'C-0003' },
  ];
  const report = overlapReport({
    train: [rows[0], rows[2]],
    validation: [rows[1]],
    test: [rows[3]],
  });
  assert.equal(report.accountsInMultipleSplits, 1);
  assert.equal(report.clustersInMultipleSplits, 1);
  assert.equal(report.validationRowsWithTrainAccount, 1);
  assert.equal(report.validationRowsWithTrainCluster, 1);
  assert.equal(report.testRowsWithTrainAccount, 0);
  assert.equal(report.testRowsWithTrainCluster, 0);
  assert.equal(report.clean, false);
  assert.throws(() => overlapReport({ train: rows, validation: null, test: [] }), /split\.validation must be an array/);
});

test('splitStats handles a zero-positive and single-row split, and groupRowsBy sorts groups', () => {
  const allNegative = [
    { account_id: 'A-001', near_dup_cluster: 'C-0001', escalation: 0 },
    { account_id: 'A-001', near_dup_cluster: 'C-0001', escalation: 0 },
    { account_id: 'A-002', near_dup_cluster: 'C-0002', escalation: 0 },
  ];
  const stats = splitStats(allNegative);
  assert.equal(stats.rows, 3);
  assert.equal(stats.positives, 0);
  assert.equal(stats.prevalence, 0);
  assert.equal(stats.accounts, 2);
  assert.equal(stats.clusters, 2);
  assert.equal(stats.duplicateClusters, 1);
  assert.equal(stats.rowsInNearDuplicateClusters, 2);
  const groups = groupRowsBy(
    [
      { account_id: 'A-002', record_id: 'T-2' },
      { account_id: 'A-001', record_id: 'T-1' },
      { account_id: 'A-002', record_id: 'T-3' },
    ],
    'account_id',
  );
  assert.deepEqual(
    groups.map(([key, rows]) => [key, rows.length]),
    [
      ['A-001', 1],
      ['A-002', 2],
    ],
  );
});

test('protocol fixture text has no stale references to the old cost cutoff or threshold-on-actual-cost rule', () => {
  const text = readFileSync(new URL('../fixtures/eval-protocol.v1.json', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /0\.117647/);
  assert.doesNotMatch(text, /minimize expected cost subject to predicted-positive count <= capacity/);
  assert.match(text, /0\.133333/);
  assert.match(text, /servingRule/);
  assert.match(text, /Scores ONLY|SCORES ONLY/);
});
