// LP-06 — small hand-checkable simulator cases: fan-out sharing, wait-all vs early exit,
// false accepts, deadlines, preemption/recompute, reservation scope, prefix cache, truncation.

import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../src/simulator.mjs';
import { summarizeRun } from '../src/metrics.mjs';

const BASE = {
  kvPoolTokens: 10000,
  prefillTokensPerSec: 1000,
  prefillChunkTokens: 1000,
  decodeBaseMs: 1,
  decodePerBranchMs: 0,
  maxPrefillingUnits: 4,
  maxBatchBranches: 8,
  verifierMs: 0,
  highWatermark: 0.9,
  lowWatermark: 0.7,
  maxPreemptionsPerRequest: 2,
  reservationPolicy: 'oracle',
  meanOutputTokens: 405,
  p95OutputTokens: 1000,
  capOutputTokens: 2000,
  minReserveOutputTokens: 64,
  p90EstimateOutputTokens: 800,
  fanoutReservation: 'all-branches',
  admissionOrder: 'fcfs',
  tenantWeights: {},
  shedEarly: false,
  earlyExit: false,
  sharedPrefixWithinRequest: true,
  selectorAccuracy: 0.9,
  falseAcceptRate: 0.02,
};

function req(id, { prompt = 100, outputs = [3], arrival = 0, good = true, u = 0.5, shared = false, deadline = 5000, klass = 'chat', tenant = 'default' } = {}) {
  return {
    id,
    class: klass,
    tenant,
    arrivalMs: arrival,
    promptTokens: prompt,
    branches: outputs.map((outputTokens, i) => ({ outputTokens, good: good[i] ?? true, u: u[i] ?? 0.5 })),
    deadlineMs: deadline,
    ttftDeadlineMs: deadline,
    sharedPrefix: shared,
    prefixKey: null,
    cacheablePrefixTokens: 0,
    selectU: 0,
  };
}

test('shared-prefix fan-out computes prefill once and holds one prompt KV copy; independent branches do not', () => {
  const run = (shared) => {
    const sim = simulate([req('fan', { prompt: 100, outputs: [2, 3], shared: true })], {
      ...BASE,
      sharedPrefixWithinRequest: shared,
    });
    return summarizeRun(sim);
  };
  const shared = run(true);
  const indep = run(false);

  // shared: 1 step prefill 100 (duration 1+100=101), first token for both at 101;
  // decode to 102 (branch0 done), 103 (branch1 done). total = 103; KV peak 100+2+3 = 105.
  assert.equal(shared.work.prefillTokens, 100);
  assert.equal(shared.work.decodeTokens, 5);
  assert.equal(shared.kv.highWaterTokens, 105);
  assert.equal(shared.ttftMs.committed.p50, 101);
  assert.equal(shared.totalLatencyMs.p50, 103);
  assert.equal(shared.goodput, 1);
  assert.equal(shared.branches.finished, 2);
  assert.equal(shared.branches.waitAllSelections, 1);

  // independent: prefill 100 per branch in the same step (duration 1+200=201); total = 203;
  // KV peak 2*100 + 2 + 3 = 205.
  assert.equal(indep.work.prefillTokens, 200);
  assert.equal(indep.work.decodeTokens, 5);
  assert.equal(indep.kv.highWaterTokens, 205);
  assert.equal(indep.ttftMs.committed.p50, 201);
  assert.equal(indep.totalLatencyMs.p50, 203);
  assert.ok(shared.work.prefillTokens < indep.work.prefillTokens);
  assert.ok(shared.kv.highWaterTokens < indep.kv.highWaterTokens);
  assert.ok(shared.ttftMs.committed.p50 < indep.ttftMs.committed.p50);
});

test('wait-all total latency is the slowest branch (+ verifier); early exit completes on the first accepted candidate', () => {
  const branches = {
    prompt: 100,
    outputs: [2, 10, 3],
    shared: true,
    good: [true, false, true],
    u: [0.1, 0.5, 0.5], // branch 0 good and u < 0.9 => accepted immediately
  };
  const wait = summarizeRun(simulate([req('fan', branches)], { ...BASE, earlyExit: false, verifierMs: 20 }));
  const early = summarizeRun(simulate([req('fan', branches)], { ...BASE, earlyExit: true, verifierMs: 20 }));

  // Wait-all: all three branches run; branch1 (10 tokens) is slowest: first token 101,
  // 10 tokens => finishes at 110; verifier 20 => total 130.
  assert.equal(wait.branches.finished, 3);
  assert.equal(wait.branches.waitAllSelections, 1);
  assert.equal(wait.kv.highWaterTokens, 115);
  assert.equal(wait.work.decodeTokens, 15);

  // Early exit: branch 0 finishes at 102, accepted; branches 1 and 2 are abandoned;
  // verifier 20 => total 122, which is earlier than the wait-all total of 130.
  assert.equal(early.branches.finished, 1);
  assert.equal(early.branches.earlyExitRequests, 1);
  assert.equal(early.branches.waitAllSelections, 0);
  assert.equal(early.kv.highWaterTokens, 106);
  assert.equal(early.work.decodeTokens, 6);
  assert.equal(early.goodput, 1);
  assert.equal(wait.totalLatencyMs.p50, 130);
  assert.equal(early.totalLatencyMs.p50, 122);
  assert.ok(early.totalLatencyMs.p50 < wait.totalLatencyMs.p50);
  assert.ok(early.kv.highWaterTokens < wait.kv.highWaterTokens);
  assert.equal(early.ttftMs.committed.p50, 101);
  assert.equal(early.ttftMs.firstCandidate.p50, 101);
});

test('a false accept is a quality failure and never counts as goodput', () => {
  // Both branches: branch 0 is bad but its u=0.99 >= 1 - falseAcceptRate => verifier accepts it.
  const r = req('fan', { prompt: 100, outputs: [2, 10], shared: true, good: [false, true], u: [0.99, 0.1] });
  const m = summarizeRun(simulate([r], { ...BASE, earlyExit: true, selectorAccuracy: 0.9, falseAcceptRate: 0.02 }));
  assert.equal(m.goodput, 0);
  assert.equal(m.succeededRequests, 0);
  assert.equal(m.completedRequests, 1);
  assert.deepEqual(m.failureReasons, { quality: 1 });
  assert.equal(m.branches.falseAcceptRequests, 1);
  assert.equal(m.timeouts, 0);
  assert.equal(m.branches.earlyExitRequests, 1);
});

test('a request that completes after its total deadline is a timeout and is excluded from latency distributions', () => {
  // Prompt 100 + decodeBase 1: first token at 101; deadline 50 => aborted at the 101 step end.
  const m = summarizeRun(simulate([req('late', { prompt: 100, outputs: [2], deadline: 50 })], BASE));
  assert.equal(m.goodput, 0);
  assert.equal(m.timeouts, 1);
  assert.equal(m.timeoutsBeforeAdmission, 0);
  assert.equal(m.completedRequests, 0);
  assert.deepEqual(m.failureReasons, { 'deadline-exceeded': 1 });
  assert.equal(m.ttftMs.committed.count, 0);
  assert.equal(m.totalLatencyMs.count, 0);
  assert.equal(m.failedRequests, 1);
});

test('shed-early rejects a request that cannot meet its deadline without doing any work', () => {
  // Estimated min service = prompt 100 ms + mean output 405 * 1 ms > deadline 50 ms.
  const m = summarizeRun(
    simulate([req('late', { prompt: 100, outputs: [2], deadline: 50 })], {
      ...BASE,
      reservationPolicy: 'mean',
      shedEarly: true,
    }),
  );
  assert.equal(m.goodput, 0);
  assert.equal(m.shedEarly, 1);
  assert.equal(m.timeouts, 0);
  assert.deepEqual(m.failureReasons, { 'shed-early': 1 });
  assert.equal(m.work.prefillTokens, 0);
  assert.equal(m.work.decodeTokens, 0);
  assert.equal(m.kv.highWaterTokens, 0);
});

test('mean reservation under a tight pool preempts, recomputes, and exposes the stall in ITL', () => {
  // Pool 380, incremental floor; high watermark 190. Two identical requests arrive at 0.
  // Step 1 prefills both (200 tokens, 201 ms): transient KV 202 > 190 => preempt 'b'.
  // 'b' loses prompt+1 token = 101 tokens of work, waits, is re-admitted at 203, and finishes at 306.
  const cfg = {
    ...BASE,
    kvPoolTokens: 380,
    highWatermark: 0.5,
    lowWatermark: 0.25,
    reservationPolicy: 'incremental',
    verifierMs: 0,
  };
  const sim = simulate([req('a'), req('b')], cfg);
  const m = summarizeRun(sim);
  const byId = Object.fromEntries(sim.records.map((r) => [r.id, r]));

  assert.equal(m.preemptions.count, 1);
  assert.equal(m.preemptions.preemptedRequests, 1);
  assert.equal(m.preemptions.byClass.chat, 1);
  assert.equal(m.preemptions.recomputeTokensEstimate, 101);
  assert.equal(byId.a.preemptions, 0);
  assert.equal(byId.b.preemptions, 1);
  assert.equal(byId.a.totalLatencyMs, 203);
  assert.equal(byId.b.totalLatencyMs, 306);
  assert.equal(byId.b.admittedCount, 2);
  assert.equal(byId.a.admittedAt, 0);
  assert.equal(byId.b.admittedAt, 0);
  assert.equal(m.work.prefillTokens, 300); // 200 first attempt + 100 recomputed prompt
  assert.equal(m.work.decodeTokens, 7); // 3 + (1 first attempt + 3 recomputed)
  assert.equal(m.kv.highWaterTokens, 202); // transient peak before preemption
  assert.equal(m.kv.overflowEvents, 0);
  assert.equal(m.work.steps, 6);
  assert.equal(m.work.engineSeconds, 0.306);
  // The 103 ms gap between 'b'\'s first token at 201 and its recomputed token at 304 is an ITL sample.
  assert.equal(m.itlMs.count, 5);
  assert.equal(m.itlMs.p50, 1);
  assert.equal(m.itlMs.max, 103);
  assert.equal(m.goodput, 1);
});

test('fanoutReservation first-branch admits a fan-out on one branch\'s promise; all-branches rejects it when the full promise does not fit', () => {
  // prompt 100, two branches: mean reserve = 100 + 2*405 = 910 (all) vs 100 + 405 = 505 (first).
  const fan = req('fan', { prompt: 100, outputs: [2, 2], shared: true });
  const all = summarizeRun(
    simulate([structuredClone(fan)], { ...BASE, kvPoolTokens: 900, reservationPolicy: 'mean', fanoutReservation: 'all-branches' }),
  );
  assert.equal(all.goodput, 0);
  assert.equal(all.capacityRejected, 1);
  assert.deepEqual(all.byStatus, { capacity: 1 });
  assert.equal(all.work.prefillTokens, 0);

  const first = summarizeRun(
    simulate([structuredClone(fan)], { ...BASE, kvPoolTokens: 900, reservationPolicy: 'mean', fanoutReservation: 'first-branch' }),
  );
  assert.equal(first.goodput, 1);
  assert.equal(first.capacityRejected, 0);
  assert.equal(first.reservation.avgReservedTokens, 505);
  // This fan-out's actual peak (104) is far below its 505-token first-branch promise, so it
  // does not count as under-reserved here; S3's larger fan-out tails are where it does.
  assert.equal(first.reservation.underReservedRequests, 0);
  assert.equal(first.reservation.underReservedTokens, 0);
  assert.equal(first.kv.highWaterTokens, 104);
  assert.equal(first.work.prefillTokens, 100);
});

test('a shared cross-request prefix is prefilled once and cached for later requests (cache locality)', () => {
  const mk = (id, arrival) => {
    const r = req(id, { prompt: 100, outputs: [1], arrival });
    r.prefixKey = 'sys-a';
    r.cacheablePrefixTokens = 40;
    return r;
  };
  const cfg = { ...BASE, reservationPolicy: 'oracle', verifierMs: 0 };
  const sim = simulate([mk('c1', 0), mk('c2', 500)], cfg);
  const m = summarizeRun(sim);
  // First request prefills 100; second (cache hit) prefills only 100 - 40 = 60.
  assert.equal(m.work.prefillTokens, 160);
  assert.equal(m.kv.cacheTokens, 40);
  // req1: 101 ms total; req2: admitted at 500, first token 561 => TTFT 61, total 61.
  assert.equal(m.ttftMs.committed.count, 2);
  assert.equal(m.ttftMs.committed.p50, 61);
  assert.equal(m.ttftMs.committed.p95, 101);
  assert.equal(m.totalLatencyMs.p50, 61);
  assert.equal(m.totalLatencyMs.p95, 101);
  assert.equal(m.kv.highWaterTokens, 101); // 40 cached + 60 prompt + 1 generated
  assert.equal(m.reservation.avgReservedTokens, 61); // prompt KV 60 + true output 1
  assert.equal(m.goodput, 1);
});

test('outputs beyond the model cap are truncated and never count as goodput', () => {
  const r = req('t', { prompt: 100, outputs: [5] });
  const sim = simulate([r], { ...BASE, capOutputTokens: 3, verifierMs: 0 });
  const m = summarizeRun(sim);
  assert.equal(sim.records[0].truncated, true);
  assert.equal(m.goodput, 0);
  assert.deepEqual(m.failureReasons, { truncated: 1 });
  assert.equal(m.work.decodeTokens, 3);
  assert.equal(m.work.prefillTokens, 100);
});

test('TTFT target misses fail goodput but remain in the completed latency distributions', () => {
  // Output 2, prompt 100: first token at 101; deadline 5000 but TTFT target 50 => ttft-slo.
  const r = req('slow', { prompt: 100, outputs: [1], deadline: 5000 });
  r.ttftDeadlineMs = 50;
  const m = summarizeRun(simulate([r], { ...BASE, verifierMs: 0 }));
  assert.equal(m.goodput, 0);
  assert.equal(m.timeouts, 0);
  assert.deepEqual(m.failureReasons, { 'ttft-slo': 1 });
  assert.equal(m.completedRequests, 1);
  assert.equal(m.ttftMs.committed.count, 1);
  assert.equal(m.ttftMs.committed.p50, 101);
  assert.equal(m.totalLatencyMs.p50, 101); // output length 1: first token is also the last
});
