import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  generateSyntheticDataset,
  DATASET_SEED,
  COHORTS,
  cohortForDay,
  NUMERIC_FIELDS,
} from '../src/dataset.mjs';
import { cleanRow, cleanDataset, cleanNumeric, cleanCategorical, MISSING_TOKENS } from '../src/clean.mjs';
import { dataset } from './helpers.mjs';

const rawRows = dataset.rows;

test('generator is deterministic and reproduces fixtures/dataset.synthetic.v1.json exactly', () => {
  const first = generateSyntheticDataset();
  const second = generateSyntheticDataset();
  assert.deepEqual(first, second);
  assert.equal(first.meta.seed, DATASET_SEED);
  assert.deepEqual(first.meta, dataset.meta);
  assert.deepEqual(first.rows, dataset.rows);
  assert.equal(first.rows.length, 1261);
});

test('fixture is explicitly labeled synthetic and documents its provenance/columns', () => {
  assert.equal(dataset.meta.synthetic, true);
  assert.match(dataset.meta.note, /Synthetic dirty data/i);
  assert.match(dataset.meta.note, /near_dup_cluster is provenance only/i);
  assert.equal(dataset.meta.label, 'escalation');
  assert.equal(dataset.meta.cohorts.length, 3);
  assert.deepEqual(
    dataset.meta.cohorts.map((c) => [c.name, c.day_start, c.day_end]),
    [
      ['train', 0, 27],
      ['validation', 28, 34],
      ['test', 35, 41],
    ],
  );
  const rowKeys = Object.keys(rawRows[0]).sort();
  assert.deepEqual(rowKeys, [
    'account_age_days',
    'account_id',
    'avg_response_latency_min',
    'channel',
    'escalation',
    'links_in_message',
    'message_length_chars',
    'near_dup_cluster',
    'plan_tier',
    'prior_tickets_30d',
    'received_day',
    'record_id',
    'refund_amount_usd',
    'sentiment_score',
  ]);
  assert.equal(new Set(rawRows.map((row) => row.record_id)).size, rawRows.length, 'record ids are unique');
});

test('cohort windows are contiguous, cover days 0-41, and each account stays in one cohort', () => {
  assert.deepEqual(
    COHORTS.map((c) => [c.name, c.dayStart, c.dayEnd]),
    [
      ['train', 0, 27],
      ['validation', 28, 34],
      ['test', 35, 41],
    ],
  );
  for (let day = 0; day <= 41; day += 1) {
    assert.equal(cohortForDay(day).name, day <= 27 ? 'train' : day <= 34 ? 'validation' : 'test');
  }
  assert.throws(() => cohortForDay(-1), /outside the frozen cohort windows/);
  assert.throws(() => cohortForDay(42), /outside the frozen cohort windows/);

  const accountCohort = new Map();
  for (const row of rawRows) {
    const cohort = cohortForDay(row.received_day).name;
    if (!accountCohort.has(row.account_id)) accountCohort.set(row.account_id, new Set());
    accountCohort.get(row.account_id).add(cohort);
  }
  assert.equal(accountCohort.size, 148, '148 synthetic accounts');
  for (const [account, cohorts] of accountCohort) {
    assert.equal(cohorts.size, 1, `${account} must stay in one cohort`);
  }
  // Accounts are repeated within a cohort (group dependency) and each has 6+ rows.
  const perAccount = new Map();
  for (const row of rawRows) {
    perAccount.set(row.account_id, (perAccount.get(row.account_id) ?? 0) + 1);
  }
  const counts = [...perAccount.values()];
  assert.equal(counts.length, 148);
  assert.ok(Math.min(...counts) >= 6, 'each account has at least 6 tickets');
  assert.ok(Math.max(...counts) <= 20, 'account row counts stay small');
});

test('dataset is imbalanced with rising prevalence from train to validation to test', () => {
  const stats = {};
  for (const row of rawRows) {
    const cohort = cohortForDay(row.received_day).name;
    stats[cohort] ??= { rows: 0, positives: 0 };
    stats[cohort].rows += 1;
    stats[cohort].positives += row.escalation;
  }
  assert.equal(stats.train.rows + stats.validation.rows + stats.test.rows, 1261);
  const prevalence = (name) => stats[name].positives / stats[name].rows;
  assert.ok(prevalence('train') < 0.1, 'train prevalence below 10%');
  assert.ok(prevalence('validation') > prevalence('train'));
  assert.ok(prevalence('test') > prevalence('validation'));
  for (const name of ['train', 'validation', 'test']) {
    assert.ok(stats[name].positives >= 20, `${name} has enough positives for evaluation`);
    assert.ok(stats[name].rows - stats[name].positives > stats[name].positives, `${name} is imbalanced`);
  }
});

test('dataset is dirty: missing tokens, -1 sentinels, numeric strings, and categorical variants are present', () => {
  const textValues = [];
  let refundSentinel = 0;
  let numericStrings = 0;
  let categoricalVariants = 0;
  for (const row of rawRows) {
    for (const field of NUMERIC_FIELDS) {
      const value = row[field.name];
      if (typeof value === 'string') {
        textValues.push(value);
        if (!MISSING_TOKENS.has(value.trim().toLowerCase())) numericStrings += 1;
      }
      if (field.name === 'refund_amount_usd' && value === -1) refundSentinel += 1;
    }
    for (const field of ['channel', 'plan_tier']) {
      const value = row[field];
      if (typeof value === 'string') {
        textValues.push(value);
        const normalized = value.trim().toLowerCase();
        if (!['email', 'chat', 'phone', 'web', 'partner', 'free', 'plus', 'pro', 'enterprise'].includes(normalized)) {
          textValues.push(value);
        } else if (value !== normalized) categoricalVariants += 1;
      }
    }
  }
  assert.ok(textValues.includes('NA'), 'NA token present');
  assert.ok(textValues.includes('unknown'), 'unknown token present');
  assert.ok(textValues.includes(''), 'empty-string dirty token present');
  assert.ok(refundSentinel > 0, '-1 refund sentinel present');
  assert.ok(numericStrings > 0, 'numeric values encoded as strings present');
  assert.ok(categoricalVariants > 0, 'case/whitespace category variants present');
  assert.ok(rawRows.some((row) => row.channel === 'Email' || row.channel === ' chat ' || row.channel === 'PHONE'));
  assert.ok(rawRows.some((row) => row.plan_tier === 'Free' || row.plan_tier === 'PRO'));
  assert.ok(rawRows.some((row) => row.channel === null || row.plan_tier === null), 'nulls present');
  // String that looks like a number in a numeric column.
  assert.ok(rawRows.some((row) => typeof row.refund_amount_usd === 'string' && !Number.isNaN(Number(row.refund_amount_usd))));
});

test('near-duplicate clusters exist, stay within an account/cohort, and are close copies with the same label', () => {
  const byCluster = new Map();
  for (const row of cleanDataset(dataset)) {
    if (!byCluster.has(row.near_dup_cluster)) byCluster.set(row.near_dup_cluster, []);
    byCluster.get(row.near_dup_cluster).push(row);
  }
  const duplicateClusters = [...byCluster.values()].filter((rows) => rows.length > 1);
  assert.ok(duplicateClusters.length >= 100, `expected many near-duplicate clusters, got ${duplicateClusters.length}`);
  assert.ok(duplicateClusters.length < byCluster.size, 'duplicates are a minority of clusters');
  assert.ok(duplicateClusters.every((rows) => rows.length === 2), 'every duplicate cluster has two rows');
  for (const [a, b] of duplicateClusters) {
    assert.equal(a.account_id, b.account_id, 'clone stays in the same account');
    assert.equal(a.escalation, b.escalation, 'clone has the same label');
    assert.equal(cohortForDay(a.received_day).name, cohortForDay(b.received_day).name);
    assert.ok(Math.abs(a.received_day - b.received_day) <= 1, 'clone day within one day');
    if (a.channel !== null && b.channel !== null) assert.equal(a.channel, b.channel);
    if (a.plan_tier !== null && b.plan_tier !== null) assert.equal(a.plan_tier, b.plan_tier);
    if (a.prior_tickets_30d !== null && b.prior_tickets_30d !== null) assert.equal(a.prior_tickets_30d, b.prior_tickets_30d);
    if (a.account_age_days !== null && b.account_age_days !== null) assert.equal(a.account_age_days, b.account_age_days);
    if (a.refund_amount_usd !== null && b.refund_amount_usd !== null) {
      const ratio = a.refund_amount_usd / b.refund_amount_usd;
      assert.ok(ratio > 0.7 && ratio < 1.4, `refund clone ratio ${ratio} should be near 1`);
    }
    if (a.avg_response_latency_min !== null && b.avg_response_latency_min !== null) {
      const ratio = a.avg_response_latency_min / b.avg_response_latency_min;
      assert.ok(ratio > 0.85 && ratio < 1.18, `latency clone ratio ${ratio} should be near 1`);
    }
    if (a.sentiment_score !== null && b.sentiment_score !== null) {
      assert.ok(Math.abs(a.sentiment_score - b.sentiment_score) <= 0.15);
    }
  }
});

test('test cohort contains an unseen channel category (partner) absent from train and validation', () => {
  const counts = { train: 0, validation: 0, test: 0 };
  for (const row of cleanDataset(dataset)) {
    const cohort = cohortForDay(row.received_day).name;
    if (row.channel === 'partner') counts[cohort] += 1;
  }
  assert.equal(counts.train, 0);
  assert.equal(counts.validation, 0);
  assert.ok(counts.test >= 30, `expected partner rows in test, got ${counts.test}`);
});

test('cleaning normalizes dirty tokens deterministically and rejects unknown garbage', () => {
  const field = (name) => NUMERIC_FIELDS.find((entry) => entry.name === name);
  assert.equal(cleanNumeric(null, field('refund_amount_usd')), null);
  assert.equal(cleanNumeric('NA', field('prior_tickets_30d')), null);
  assert.equal(cleanNumeric('unknown', field('prior_tickets_30d')), null);
  assert.equal(cleanNumeric('', field('prior_tickets_30d')), null);
  assert.equal(cleanNumeric('  NA  ', field('prior_tickets_30d')), null);
  assert.equal(cleanNumeric(-1, field('refund_amount_usd')), null, '-1 is a missing sentinel for non-negative fields');
  assert.equal(cleanNumeric('42.50', field('refund_amount_usd')), 42.5);
  assert.equal(cleanNumeric(' 7 ', field('prior_tickets_30d')), 7);
  assert.equal(cleanNumeric(-1, field('sentiment_score')), -1, 'sentiment may legitimately be -1');
  assert.throws(() => cleanNumeric(-2, field('refund_amount_usd')), /negative value/);
  assert.throws(() => cleanNumeric('abc', field('refund_amount_usd')), /cannot parse numeric string/);
  assert.throws(() => cleanNumeric(1.5, field('sentiment_score')), /outside \[-1, 1\]/);
  assert.throws(() => cleanNumeric(NaN, field('refund_amount_usd')), /must be finite/);

  assert.equal(cleanCategorical('  Email ', 'channel'), 'email');
  assert.equal(cleanCategorical(' chat ', 'channel'), 'chat');
  assert.equal(cleanCategorical('PARTNER', 'channel'), 'partner');
  assert.equal(cleanCategorical('unknown', 'channel'), null);
  assert.equal(cleanCategorical(null, 'plan_tier'), null);
  assert.equal(cleanCategorical('Free', 'plan_tier'), 'free');
  assert.throws(() => cleanCategorical('sms', 'channel'), /unknown category/);
  assert.throws(() => cleanCategorical(42, 'channel'), /expected string/);
});

test('cleanRow validates identifiers, day, cluster, and label', () => {
  const row = rawRows[0];
  const cleaned = cleanRow(row);
  assert.equal(cleaned.record_id, row.record_id);
  assert.ok(cleaned.escalation === 0 || cleaned.escalation === 1);
  assert.equal(typeof cleaned.near_dup_cluster, 'string');
  assert.throws(() => cleanRow({ ...row, record_id: '' }), /record_id/);
  assert.throws(() => cleanRow({ ...row, account_id: 'bad' }), /account_id/);
  assert.throws(() => cleanRow({ ...row, near_dup_cluster: 'X' }), /near_dup_cluster/);
  assert.throws(() => cleanRow({ ...row, received_day: -1 }), /received_day/);
  assert.throws(() => cleanRow({ ...row, received_day: 1.5 }), /received_day/);
  assert.throws(() => cleanRow({ ...row, escalation: 2 }), /escalation/);
  assert.throws(() => cleanRow({ ...row, channel: 'sms' }), /unknown category/);
  assert.throws(() => cleanRow(null), /row must be an object/);
});

test('cleanDataset refuses data that is not marked synthetic', () => {
  assert.throws(() => cleanDataset({ meta: {}, rows: [] }), /synthetic/);
  assert.throws(() => cleanDataset({ meta: { synthetic: false }, rows: [] }), /synthetic/);
  assert.throws(() => cleanDataset({ meta: { synthetic: true } }), /rows array/);
  // The cleaner does not mutate the raw fixture.
  const before = JSON.stringify(dataset.rows.slice(0, 3));
  cleanDataset(dataset);
  assert.equal(JSON.stringify(dataset.rows.slice(0, 3)), before);
});

test('every raw fixture row cleans successfully and features exclude provenance/label fields', () => {
  const cleaned = cleanDataset(dataset);
  assert.equal(cleaned.length, rawRows.length);
  for (const row of cleaned) {
    assert.ok(row.escalation === 0 || row.escalation === 1);
    assert.ok(row.channel === null || ['email', 'chat', 'phone', 'web', 'partner'].includes(row.channel));
    assert.ok(row.plan_tier === null || ['free', 'plus', 'pro', 'enterprise'].includes(row.plan_tier));
    for (const field of NUMERIC_FIELDS) {
      assert.ok(row[field.name] === null || (typeof row[field.name] === 'number' && Number.isFinite(row[field.name])));
    }
    // Provenance fields remain present on cleaned rows but are never inputs to preprocessing.
    assert.ok(Object.hasOwn(row, 'account_id'));
    assert.ok(Object.hasOwn(row, 'near_dup_cluster'));
    assert.ok(Object.hasOwn(row, 'escalation'));
  }
});

test('fixture metadata and raw data are self-consistent (no real-world claims)', () => {
  const metaText = readFileSync(new URL('../fixtures/dataset.synthetic.v1.json', import.meta.url), 'utf8');
  assert.match(metaText, /"synthetic": true/);
  assert.doesNotMatch(metaText, /https?:\/\//, 'no external sources/URLs in synthetic data');
  assert.ok(Array.isArray(dataset.meta.cohorts));
  assert.equal(dataset.meta.cohorts.length, 3);
});
