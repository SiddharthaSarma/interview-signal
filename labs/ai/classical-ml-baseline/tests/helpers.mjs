// Shared test fixtures/helpers for the classical-ML baseline lab. Not a test
// file itself (not matched by *.test.mjs).

import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { cleanDataset } from '../src/clean.mjs';
import { freezeSplit } from '../src/split.mjs';

export const protocol = JSON.parse(readFileSync(new URL('../fixtures/eval-protocol.v1.json', import.meta.url), 'utf8'));
export const dataset = JSON.parse(readFileSync(new URL('../fixtures/dataset.synthetic.v1.json', import.meta.url), 'utf8'));
export const expectedReport = JSON.parse(readFileSync(new URL('../expected/report.v1.json', import.meta.url), 'utf8'));
export const expectedLeakyReport = JSON.parse(readFileSync(new URL('../expected/leaky-report.v1.json', import.meta.url), 'utf8'));
export const expectedSummary = readFileSync(new URL('../expected/summary.txt', import.meta.url), 'utf8');
export const expectedLeakySummary = readFileSync(new URL('../expected/leaky-summary.txt', import.meta.url), 'utf8');

export const cleaned = cleanDataset(dataset);
export const frozenSplit = freezeSplit(cleaned, protocol);
export const COSTS = { reviewCostUsd: protocol.decisionPolicy.reviewCostUsd, missedEscalationCostUsd: protocol.decisionPolicy.missedEscalationCostUsd };

export function close(actual, expected, tolerance = 1e-9, label = 'value') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ~${expected}, got ${actual} (|diff|=${Math.abs(actual - expected)})`,
  );
}

/** Deterministic tiny cleaned row factory for unit tests. */
export function makeRow(overrides = {}) {
  return {
    record_id: 'T-0001',
    account_id: 'A-001',
    received_day: 0,
    channel: 'email',
    plan_tier: 'free',
    prior_tickets_30d: 2,
    account_age_days: 300,
    avg_response_latency_min: 20,
    refund_amount_usd: 20,
    links_in_message: 1,
    sentiment_score: 0,
    message_length_chars: 200,
    escalation: 0,
    near_dup_cluster: 'C-0001',
    ...overrides,
  };
}

export function makeRows(count, base = {}) {
  return Array.from({ length: count }, (_, index) =>
    makeRow({
      record_id: `T-${String(index + 1).padStart(4, '0')}`,
      account_id: `A-${String(index + 1).padStart(3, '0')}`,
      near_dup_cluster: `C-${String(index + 1).padStart(4, '0')}`,
      ...base,
    }),
  );
}
