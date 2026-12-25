// LP-06 — synthetic workload anchors and determinism.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CASE1_ANCHORS } from '../src/scenarios.mjs';
import {
  CASE1_MIX,
  CASE1_STRESS_MIX,
  makeCase1Workload,
  makeFanoutWorkload,
  makeMixedFanoutWorkload,
  generateArrivals,
} from '../src/workload.mjs';
import { makeRng } from '../src/rng.mjs';

test('Case-1 anchors are consistent with content/ai-inference-system-design.md', () => {
  assert.equal(CASE1_MIX.meanPrompt, 1340);
  assert.equal(CASE1_MIX.meanOutput, 405);
  assert.equal(CASE1_MIX.meanHeld, 1542.5);
  assert.ok(Math.abs(CASE1_MIX.classes.reduce((s, c) => s + c.share, 0) - 1) < 1e-12);
  // Stress variant: 65% chat / 10% long-context / 25% long-output (AP-25 hypothetical shift).
  assert.equal(CASE1_STRESS_MIX.meanPrompt, 1420);
  assert.equal(CASE1_STRESS_MIX.meanOutput, 545);
  assert.equal(CASE1_STRESS_MIX.meanHeld, 1692.5);
  // Units: 320 KiB/token aggregate; 35 GB per GPU => 427,246 logical tokens for a full replica.
  assert.equal(CASE1_ANCHORS.tokenBytesAggregate, 327680);
  assert.equal(CASE1_ANCHORS.tokenBytesPerGpu, 81920);
  assert.equal(CASE1_ANCHORS.aggregatePoolTokens, 427246);
  assert.equal(CASE1_ANCHORS.aggregateKvBudgetGB, 140);
});

test('Case-1 workload preserves class lengths, ordering, and per-seed determinism', () => {
  const opts = {
    seed: 101,
    ratePerSec: 2.5,
    durationMs: 24000,
    burst: { startMs: 10000, endMs: 13000, multiplier: 2 },
  };
  const a = makeCase1Workload(opts);
  const b = makeCase1Workload(opts);
  const c = makeCase1Workload({ ...opts, seed: 102 });
  assert.deepEqual(a.requests, b.requests);
  assert.notDeepEqual(a.requests, c.requests);
  assert.equal(a.requests.length, 81);
  assert.ok(a.requests.every((r, i) => i === 0 || r.arrivalMs >= a.requests[i - 1].arrivalMs));
  const byClass = Object.fromEntries(CASE1_MIX.classes.map((x) => [x.klass, x]));
  for (const r of a.requests) {
    const cls = byClass[r.class];
    assert.ok(cls, `unexpected class ${r.class}`);
    assert.equal(r.promptTokens, cls.prompt);
    assert.equal(r.branches.length, 1);
    assert.equal(r.branches[0].outputTokens, cls.output);
    assert.equal(r.branches[0].good, true);
    assert.equal(r.deadlineMs, r.class === 'chat' ? 8000 : 16000);
    assert.equal(r.ttftDeadlineMs, 2000);
    assert.ok(r.branches[0].u >= 0 && r.branches[0].u < 1);
  }
});

test('burst window raises arrival rate deterministically', () => {
  const mk = (burst) =>
    generateArrivals(makeRng(7), { ratePerSec: 4, durationMs: 12000, burst });
  const base = mk(null);
  const burst = mk({ startMs: 4000, endMs: 8000, multiplier: 3 });
  assert.ok(burst.length > base.length);
  const inWindow = burst.filter((t) => t >= 4000 && t < 8000).length;
  const baseInWindow = base.filter((t) => t >= 4000 && t < 8000).length;
  assert.ok(inWindow > baseInWindow);
  assert.deepEqual(generateArrivals(makeRng(7), { ratePerSec: 4, durationMs: 12000, burst: { startMs: 4000, endMs: 8000, multiplier: 3 } }), burst);
});

test('fan-out workload cycles n in {1,4,8,16} with heavy-tailed branch lengths', () => {
  const w = makeFanoutWorkload({ seed: 202, count: 8, ratePerSec: 1.5, deadlineMs: 18000 });
  assert.equal(w.requests.length, 8);
  assert.deepEqual(w.requests.map((r) => r.branches.length), [1, 4, 8, 16, 1, 4, 8, 16]);
  for (const r of w.requests) {
    assert.equal(r.promptTokens, 2000);
    assert.equal(r.sharedPrefix, r.branches.length > 1);
    assert.equal(r.deadlineMs, 18000);
    for (const b of r.branches) {
      assert.ok(b.outputTokens >= 8 && b.outputTokens <= 1000);
      assert.equal(typeof b.good, 'boolean');
    }
  }
  assert.ok(w.requests.some((r) => r.branches.some((b) => b.outputTokens > 400)), 'tail is present');
  assert.deepEqual(makeFanoutWorkload({ seed: 202, count: 8, ratePerSec: 1.5, deadlineMs: 18000 }).requests, w.requests);
});

test('mixed fan-out workload is balanced 80/20 and tenant-isolated for the prefix cache', () => {
  const w = makeMixedFanoutWorkload({
    seed: 303,
    ratePerSec: 10,
    durationMs: 14000,
    burst: { startMs: 4000, endMs: 8000, multiplier: 2.5 },
    singleShare: 0.8,
    fanoutN: 8,
    branchShape: { scale: 50, alpha: 2, min: 8, max: 500 },
  });
  assert.equal(w.requests.length, 175);
  const fanout = w.requests.filter((r) => r.branches.length === 8);
  const singles = w.requests.filter((r) => r.branches.length === 1);
  assert.equal(fanout.length, 34);
  assert.equal(singles.length, 141);
  assert.equal(fanout.length + singles.length, w.requests.length);
  const a = w.requests.filter((r) => r.tenant === 'A');
  const b = w.requests.filter((r) => r.tenant === 'B');
  assert.equal(a.length, 88);
  assert.equal(b.length, 87);
  assert.equal(a.filter((r) => r.branches.length === 8).length, 17);
  assert.equal(b.filter((r) => r.branches.length === 8).length, 17);
  for (const r of w.requests) {
    assert.equal(r.prefixKey, `sys-${r.tenant}`);
    assert.equal(r.cacheablePrefixTokens, 256);
    if (r.branches.length === 8) {
      assert.equal(r.class, 'fanout-8');
      assert.equal(r.deadlineMs, 12000);
      assert.equal(r.promptTokens, 600);
      assert.equal(r.sharedPrefix, true);
    } else {
      assert.equal(r.class, 'single');
      assert.equal(r.deadlineMs, 6000);
      assert.equal(r.promptTokens, 500);
    }
  }
});
