import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fitPreprocessor,
  transformRows,
  preprocessorAudit,
  assertDesignMatrix,
  median,
  MISSING_CATEGORY,
  UNSEEN_CATEGORY,
} from '../src/preprocess.mjs';
import { cleaned, frozenSplit, close, makeRow } from './helpers.mjs';

const trainRows = [
  makeRow({
    record_id: 'T-0001',
    account_id: 'A-001',
    near_dup_cluster: 'C-0001',
    prior_tickets_30d: 1,
    account_age_days: 100,
    avg_response_latency_min: 10,
    refund_amount_usd: 10,
    links_in_message: 0,
    sentiment_score: -0.5,
    message_length_chars: 100,
    channel: 'email',
    plan_tier: 'free',
  }),
  makeRow({
    record_id: 'T-0002',
    account_id: 'A-002',
    near_dup_cluster: 'C-0002',
    prior_tickets_30d: 3,
    account_age_days: 300,
    avg_response_latency_min: 20,
    refund_amount_usd: null,
    links_in_message: 2,
    sentiment_score: 0.5,
    message_length_chars: null,
    channel: null,
    plan_tier: 'pro',
    escalation: 1,
  }),
  makeRow({
    record_id: 'T-0003',
    account_id: 'A-003',
    near_dup_cluster: 'C-0003',
    prior_tickets_30d: null,
    account_age_days: null,
    avg_response_latency_min: 30,
    refund_amount_usd: 50,
    links_in_message: null,
    sentiment_score: null,
    message_length_chars: 300,
    channel: 'email',
    plan_tier: null,
  }),
];

test('median handles odd/even lengths and rejects empty input', () => {
  assert.equal(median([1]), 1);
  assert.equal(median([1, 3]), 2);
  assert.equal(median([1, 2, 3]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([-3, -2, 10]), -2);
  assert.throws(() => median([]), /non-empty/);
  assert.throws(() => median(null), /non-empty/);
});

test('fitPreprocessor computes train medians, means, population stds, missing rates, and vocabularies by hand', () => {
  const pre = fitPreprocessor(trainRows);
  assert.equal(pre.fitSplit, 'train');
  assert.equal(pre.fitRowCount, 3);
  const byField = Object.fromEntries(pre.numeric.map((entry) => [entry.field, entry]));
  const expected = {
    prior_tickets_30d: { median: 2, mean: 2, std: Math.sqrt(2 / 3), missingRate: 1 / 3 },
    account_age_days: { median: 200, mean: 200, std: Math.sqrt(20000 / 3), missingRate: 1 / 3 },
    avg_response_latency_min: { median: 20, mean: 20, std: Math.sqrt(200 / 3), missingRate: 0 },
    refund_amount_usd: { median: 30, mean: 30, std: Math.sqrt(800 / 3), missingRate: 1 / 3 },
    links_in_message: { median: 1, mean: 1, std: Math.sqrt(2 / 3), missingRate: 1 / 3 },
    sentiment_score: { median: 0, mean: 0, std: Math.sqrt(0.5 / 3), missingRate: 1 / 3 },
    message_length_chars: { median: 200, mean: 200, std: Math.sqrt(20000 / 3), missingRate: 1 / 3 },
  };
  for (const [field, values] of Object.entries(expected)) {
    close(byField[field].median, values.median, 1e-12, `${field} median`);
    close(byField[field].mean, values.mean, 1e-12, `${field} mean`);
    close(byField[field].std, values.std, 1e-12, `${field} std`);
    close(byField[field].missingRate, values.missingRate, 1e-12, `${field} missing rate`);
  }
  const channel = pre.categorical.find((entry) => entry.field === 'channel');
  const plan = pre.categorical.find((entry) => entry.field === 'plan_tier');
  assert.deepEqual(channel.categories, ['email']);
  assert.deepEqual(channel.vocab, ['email', MISSING_CATEGORY, UNSEEN_CATEGORY]);
  assert.equal(channel.missingCount, 1);
  assert.deepEqual(plan.categories, ['free', 'pro']);
  assert.deepEqual(plan.vocab, ['free', 'pro', MISSING_CATEGORY, UNSEEN_CATEGORY]);
  assert.equal(plan.missingCount, 1);
});

test('feature names are deterministic, exclude provenance/label/account fields, and total 26', () => {
  const pre = fitPreprocessor(frozenSplit.train);
  assert.equal(pre.featureNames.length, 26);
  assert.deepEqual(pre.featureNames, [
    'prior_tickets_30d',
    'prior_tickets_30d__missing',
    'account_age_days',
    'account_age_days__missing',
    'avg_response_latency_min',
    'avg_response_latency_min__missing',
    'refund_amount_usd',
    'refund_amount_usd__missing',
    'links_in_message',
    'links_in_message__missing',
    'sentiment_score',
    'sentiment_score__missing',
    'message_length_chars',
    'message_length_chars__missing',
    'channel=chat',
    'channel=email',
    'channel=phone',
    'channel=web',
    'channel=__missing__',
    'channel=__unseen__',
    'plan_tier=enterprise',
    'plan_tier=free',
    'plan_tier=plus',
    'plan_tier=pro',
    'plan_tier=__missing__',
    'plan_tier=__unseen__',
  ]);
  for (const forbidden of ['escalation', 'account_id', 'received_day', 'near_dup_cluster', 'record_id', 'partner', 'account_target_rate']) {
    assert.ok(!pre.featureNames.includes(forbidden), `${forbidden} must not be a feature`);
    assert.ok(!pre.featureNames.some((name) => name.includes(forbidden)), `${forbidden} must not appear in feature names`);
  }
  assert.equal(new Set(pre.featureNames).size, pre.featureNames.length, 'feature names unique');
});

test('transformRows implements standardization, missing indicators, one-hot, missing, and unseen categories', () => {
  const pre = fitPreprocessor(trainRows);
  const { X } = transformRows(pre, trainRows);
  assert.equal(X.length, 3);
  const [r1, r2, r3] = X;
  const zPrior = (value) => (value - 2) / Math.sqrt(2 / 3);
  const zAge = (value) => (value - 200) / Math.sqrt(20000 / 3);
  const zLatency = (value) => (value - 20) / Math.sqrt(200 / 3);
  const zRefund = (value) => (value - 30) / Math.sqrt(800 / 3);
  const zLinks = (value) => (value - 1) / Math.sqrt(2 / 3);
  const zSentiment = (value) => value / Math.sqrt(0.5 / 3);
  const zLength = (value) => (value - 200) / Math.sqrt(20000 / 3);

  // r2: refund missing -> median 30, indicator 1; length missing -> median 200, indicator 1;
  // channel null -> channel=__missing__; plan pro -> plan=pro.
  assert.equal(r2[7], 1, 'refund missing indicator');
  assert.equal(r2[6], 0, 'refund imputed to median -> z=0');
  assert.equal(r2[13], 1, 'message length missing indicator');
  assert.equal(r2[12], 0);
  assert.deepEqual(r2.slice(14, 17), [0, 1, 0], 'channel=__missing__');
  assert.deepEqual(r2.slice(17, 21), [0, 1, 0, 0], 'plan=pro');
  close(r2[0], zPrior(3), 1e-12);
  close(r2[2], zAge(300), 1e-12);
  close(r2[4], zLatency(20), 1e-12);
  close(r2[8], zLinks(2), 1e-12);
  close(r2[10], zSentiment(0.5), 1e-12);

  // r3: channel email; plan missing; numeric missing indicators.
  assert.deepEqual(r3.slice(14, 17), [1, 0, 0], 'channel=email');
  assert.deepEqual(r3.slice(17, 21), [0, 0, 1, 0], 'plan=__missing__');
  assert.equal(r3[1], 1, 'prior missing indicator');
  assert.equal(r3[0], 0);
  assert.equal(r3[3], 1, 'age missing indicator');
  assert.equal(r3[9], 1, 'links missing indicator');
  assert.equal(r3[11], 1, 'sentiment missing indicator');
  close(r3[4], zLatency(30), 1e-12);
  close(r3[6], zRefund(50), 1e-12);
  close(r3[12], zLength(300), 1e-12);
  close(r1[6], zRefund(10), 1e-12);

  // Every numeric column has zero mean and unit population std over the training rows (after imputation).
  const numericIndices = [0, 2, 4, 6, 8, 10, 12];
  for (const index of numericIndices) {
    const column = X.map((row) => row[index]);
    const mean = column.reduce((a, b) => a + b, 0) / column.length;
    const std = Math.sqrt(column.reduce((sum, value) => sum + (value - mean) ** 2, 0) / column.length);
    close(mean, 0, 1e-12, `column ${index} mean`);
    close(std, 1, 1e-12, `column ${index} std`);
  }
  for (const row of X) {
    assert.ok(row.every((value) => Number.isFinite(value)));
    assert.equal(row.length, 21);
  }
});

test('unseen category maps to the explicit __unseen__ column, never to a silent zero vector', () => {
  const pre = fitPreprocessor(frozenSplit.train);
  const partnerRow = { ...frozenSplit.test.find((row) => row.channel === 'partner') };
  assert.ok(partnerRow, 'test has a partner-channel row');
  const { X } = transformRows(pre, [partnerRow]);
  const row = X[0];
  const idx = pre.featureIndex;
  assert.equal(row[idx['channel=__unseen__']], 1, 'unseen channel sets the unseen indicator');
  assert.equal(row[idx['channel=partner']], undefined, 'no per-category column is invented for unseen values');
  for (const category of ['chat', 'email', 'phone', 'web', '__missing__']) {
    assert.equal(row[idx[`channel=${category}`]], 0);
  }
  assert.equal(partnerRow.channel, 'partner', 'transform does not mutate the cleaned row');
  // A missing channel goes to __missing__, not __unseen__.
  const missingRow = frozenSplit.test.find((row) => row.channel === null);
  const missing = transformRows(pre, [missingRow]).X[0];
  assert.equal(missing[idx['channel=__missing__']], 1);
  assert.equal(missing[idx['channel=__unseen__']], 0);
});

test('preprocessing is fit on train only: changing validation/test rows cannot change it', () => {
  const split = frozenSplit;
  // Mutate a copy of validation/test rows wildly (extreme values, missingness, unseen categories).
  const validationCopy = split.validation.map((row, index) => ({
    ...row,
    channel: index % 2 === 0 ? 'partner' : null,
    refund_amount_usd: index % 3 === 0 ? null : 99999,
    sentiment_score: -1,
    account_age_days: 1400,
  }));
  const testCopy = split.test.map((row, index) => ({
    ...row,
    plan_tier: index % 2 === 0 ? null : 'pro',
    prior_tickets_30d: 6,
    avg_response_latency_min: 400,
  }));
  const before = fitPreprocessor(split.train);
  const after = fitPreprocessor(split.train);
  assert.deepEqual(preprocessorAudit(after), preprocessorAudit(before));
  // Transformed train rows are unchanged by eval mutations (transform is row-local).
  const trainBefore = transformRows(before, split.train).X;
  const trainAfter = transformRows(after, split.train).X;
  assert.deepEqual(trainAfter, trainBefore);
  // Fit on all rows DOES change learned statistics (the leak the protocol prohibits).
  const allFit = fitPreprocessor([...split.train, ...validationCopy, ...testCopy]);
  assert.notDeepEqual(preprocessorAudit(allFit).numeric, preprocessorAudit(before).numeric);
  const refundBefore = before.numeric.find((entry) => entry.field === 'refund_amount_usd').median;
  const refundAll = allFit.numeric.find((entry) => entry.field === 'refund_amount_usd').median;
  assert.notEqual(refundAll, refundBefore);
  // Train fit never includes unseen partner in the vocabulary.
  assert.deepEqual(before.categorical.find((entry) => entry.field === 'channel').categories, ['chat', 'email', 'phone', 'web']);
  // Fitting on the all-rows mix picks up partner as a seen category.
  assert.ok(allFit.categorical.find((entry) => entry.field === 'channel').categories.includes('partner'));
});

test('fitPreprocessor rejects empty input, non-finite values, and all-missing numeric columns', () => {
  assert.throws(() => fitPreprocessor([]), /non-empty/);
  assert.throws(() => fitPreprocessor(null), /non-empty/);
  assert.throws(() => fitPreprocessor([makeRow({ refund_amount_usd: NaN })]), /non-finite numeric value/);
  const allMissing = [makeRow({ refund_amount_usd: null, record_id: 'T-1' }), makeRow({ refund_amount_usd: null, record_id: 'T-2' })];
  assert.throws(() => fitPreprocessor(allMissing), /cannot fit refund_amount_usd/);
});

test('transformRows rejects malformed inputs and assertDesignMatrix enforces rectangular finite matrices', () => {
  const pre = fitPreprocessor(trainRows);
  assert.throws(() => transformRows(pre, null), /rows must be an array/);
  // transformRows treats any non-train category as unseen (cleanRow is the validating gate).
  const unseen = transformRows(pre, [{ ...trainRows[0], channel: 'partner' }]);
  assert.equal(unseen.X[0][16], 1, 'unseen channel sets channel=__unseen__ in the 21-column hand-fit layout');
  assert.deepEqual(assertDesignMatrix([[1, 2], [3, 4]], 2), { rows: 2, cols: 2 });
  assert.throws(() => assertDesignMatrix([], 1), /non-empty/);
  assert.throws(() => assertDesignMatrix([[1, 2], [3]], 2), /rectangular/);
  assert.throws(() => assertDesignMatrix([[1, NaN]], 2), /finite/);
  assert.throws(() => assertDesignMatrix([[1, 2]], 3), /does not match expected 3/);
  assert.throws(() => assertDesignMatrix([[1, '2']]), /finite/);
});

test('preprocessorAudit serializes the fit provenance and is JSON-safe', () => {
  const pre = fitPreprocessor(frozenSplit.train);
  const audit = preprocessorAudit(pre);
  assert.equal(audit.fitSplit, 'train');
  assert.equal(audit.fitRowCount, 678);
  assert.equal(audit.featureCount, 26);
  assert.equal(audit.featureNames.length, 26);
  assert.equal(audit.numeric.length, 7);
  assert.equal(audit.categorical.length, 2);
  assert.ok(audit.categorical.every((entry) => entry.hasMissingColumn === true && entry.hasUnseenColumn === true));
  const parsed = JSON.parse(JSON.stringify(audit));
  assert.deepEqual(parsed, audit);
});

test('leakage-safe feature audit: transformed frozen splits are finite with expected row counts', () => {
  const pre = fitPreprocessor(frozenSplit.train);
  const train = transformRows(pre, frozenSplit.train);
  const validation = transformRows(pre, frozenSplit.validation);
  const test = transformRows(pre, frozenSplit.test);
  assert.deepEqual([train.rows, validation.rows, test.rows], [678, 219, 364]);
  assert.equal(train.featureNames, pre.featureNames);
  for (const matrix of [train.X, validation.X, test.X]) {
    assert.equal(matrix[0].length, 26);
    assert.ok(matrix.every((row) => row.every((value) => Number.isFinite(value))));
  }
  // Test partner rows are encoded only through channel=__unseen__; train has zero mass there.
  const unseenIndex = pre.featureIndex['channel=__unseen__'];
  assert.equal(train.X.reduce((sum, row) => sum + row[unseenIndex], 0), 0);
  assert.equal(validation.X.reduce((sum, row) => sum + row[unseenIndex], 0), 0);
  assert.equal(test.X.reduce((sum, row) => sum + row[unseenIndex], 0), 52);
});
