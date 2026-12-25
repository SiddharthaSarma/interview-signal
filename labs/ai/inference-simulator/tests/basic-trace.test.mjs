// LP-06 — hand-checkable golden trace. Exact values come from the tiny service-time model;
// see README "Golden trace" for the derivation.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simulate } from '../src/simulator.mjs';
import { summarizeRun } from '../src/metrics.mjs';

const fixture = JSON.parse(
  fs.readFileSync(new URL('../fixtures/golden/basic-trace.json', import.meta.url), 'utf8'),
);

test('basic golden trace matches the hand-derived timeline and metrics', () => {
  const sim = simulate(fixture.requests, fixture.config);
  const metrics = summarizeRun(sim);
  const byId = Object.fromEntries(sim.records.map((r) => [r.id, r]));
  const exp = fixture.expected;

  for (const [id, e] of Object.entries(exp.records)) {
    const r = byId[id];
    assert.equal(r.admittedAt, e.admittedAt, `${id} admittedAt`);
    assert.equal(r.committedTtftMs, e.committedTtftMs, `${id} committed TTFT`);
    assert.equal(r.totalLatencyMs, e.totalLatencyMs, `${id} total latency`);
    assert.equal(r.status, e.status, `${id} status`);
    assert.equal(r.failureReason, null, `${id} no failure reason`);
    assert.equal(r.admittedCount, 1, `${id} admitted once`);
    assert.equal(r.preemptions, 0, `${id} not preempted`);
  }

  assert.equal(metrics.work.prefillTokens, exp.work.prefillTokens);
  assert.equal(metrics.work.decodeTokens, exp.work.decodeTokens);
  assert.equal(metrics.work.steps, exp.work.steps);
  assert.equal(metrics.work.engineSeconds, exp.work.engineSeconds);
  assert.equal(metrics.kv.highWaterTokens, exp.kv.highWaterTokens);
  assert.equal(metrics.kv.timeAvgTokens, exp.kv.timeAvgTokens);
  assert.equal(metrics.kv.overflowEvents, 0);
  assert.equal(metrics.goodput, exp.goodput);
  assert.equal(metrics.succeededRequests, 2);
  assert.equal(metrics.timeouts, 0);
  assert.equal(metrics.itlMs.count, exp.itlMs.count);
  assert.equal(metrics.itlMs.p50, exp.itlMs.p50);

  // Both requests arrive before the first engine step ends; both finish at 170.
  // TTFT is measured from each request's own arrival: a=110-0, b=170-50=120.
  assert.equal(metrics.ttftMs.committed.count, 2);
  assert.equal(metrics.ttftMs.committed.p50, 110);
  assert.equal(metrics.ttftMs.committed.p95, 120);
  assert.equal(metrics.totalLatencyMs.p50, 120);
  assert.equal(metrics.totalLatencyMs.p95, 170);
});

test('basic golden trace is deterministic across repeated runs', () => {
  const a = JSON.stringify(summarizeRun(simulate(fixture.requests, fixture.config)));
  const b = JSON.stringify(summarizeRun(simulate(fixture.requests, fixture.config)));
  assert.equal(a, b);
});
