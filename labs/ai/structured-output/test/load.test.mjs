import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateLoad } from '../src/simulator.mjs';

// Exact expected results for fixtures/load-trace.json. These are deterministic
// SIMULATED counts and simulated-millisecond queue waits — never throughput.
const EXPECTED_COUNTS = {
  totalRequests: 14,
  valid: 7,
  validAfterRepair: 3,
  finalValid: 10,
  fallback: 3,
  rejected: 1,
  commits: 10,
  attempts: 19,
  generatedTokens: 280,
  firstPassValid: 7,
  firstPassInvalid: 6,
  repairsAttempted: 6,
  repairedValid: 3
};

test('simulated load: exact deterministic counts, cache/compile accounting, and commit outcomes', async () => {
  const report = await simulateLoad();
  assert.equal(report.simulated, true);
  assert.equal(report.trace, 'simulated-structured-output-trace-v1');
  assert.match(report.label, /SIMULATED/);
  assert.match(report.label, /NOT a throughput or latency measurement/);
  assert.equal(report.unit, 'counts and simulated milliseconds');

  const counts = report.counts;
  for (const [key, value] of Object.entries(EXPECTED_COUNTS)) {
    assert.equal(counts[key], value, `counts.${key}`);
  }
  assert.equal(counts.valid + counts.validAfterRepair, counts.finalValid);
  assert.equal(counts.commits, counts.finalValid, 'exactly one commit per final valid object, none for fallbacks/rejections');
  assert.equal(counts.repairsAttempted, counts.firstPassInvalid, 'every first-pass failure consumed the one repair attempt');
  assert.equal(counts.repairedValid, counts.validAfterRepair);
  assert.ok(Math.abs(counts.fallbackRateAmongDecoded - 3 / 13) < 1e-12);
  assert.ok(Math.abs(counts.fallbackRateOverall - 3 / 14) < 1e-12);
  assert.ok(Math.abs(counts.rejectedRateOverall - 1 / 14) < 1e-12);

  const compile = report.compile;
  assert.equal(compile.lookups, 14);
  assert.equal(compile.hits, 9);
  assert.equal(compile.misses, 5);
  assert.equal(compile.errorHits, 0);
  assert.equal(compile.evictions, 0);
  assert.equal(compile.cacheSize, 6);
  assert.equal(compile.cacheCapacity, 8);
  assert.equal(compile.warmCompiles, 2);
  assert.equal(compile.runCompiles, 4);
  assert.equal(compile.totalCompiles, 6);
  assert.equal(compile.compileRejected, 1);
  assert.equal(compile.compileBudgetMs, 25);
  assert.equal(compile.simulatedCostMsPerCompile, 12);
  assert.equal(compile.simulatedMaxQueueWaitMs, 22);
  assert.equal(compile.simulatedMaxRejectedWaitMs, 33);
  assert.equal(compile.simulatedWorkerFreeAtMs, 58);
  assert.deepEqual(
    compile.compileJobs.map((job) => [job.requestId, job.simulatedStartMs, job.simulatedFinishMs, job.simulatedQueueWaitMs]),
    [
      ['r03', 10, 22, 0],
      ['r04', 22, 34, 11],
      ['r05', 34, 46, 22],
      ['r11', 46, 58, 4]
    ]
  );
});

test('simulated load: per-request outcomes, bounded repair, truncation/drop handling and feedback', async () => {
  const report = await simulateLoad();
  const byId = Object.fromEntries(report.perRequest.map((req) => [req.id, req]));
  assert.equal(report.perRequest.length, 14);

  assert.deepEqual(
    report.perRequest.map((req) => [req.id, req.outcome]),
    [
      ['r01', 'valid'],
      ['r02', 'valid'],
      ['r03', 'valid'],
      ['r04', 'valid'],
      ['r05', 'valid'],
      ['r06', 'rejected'],
      ['r07', 'valid_after_repair'],
      ['r08', 'fallback'],
      ['r09', 'valid_after_repair'],
      ['r10', 'fallback'],
      ['r11', 'valid'],
      ['r12', 'valid_after_repair'],
      ['r13', 'fallback'],
      ['r14', 'valid']
    ]
  );

  // r06: compile miss queue wait 33 simulated ms > 25 ms budget => explicitly rejected at admission;
  // no decode, no attempts, no commit, not counted as a fallback.
  assert.equal(byId.r06.cacheHit, false);
  assert.equal(byId.r06.reason, 'compile_budget_exceeded');
  assert.equal(byId.r06.simulatedCompileWaitMs, 33);
  assert.deepEqual(byId.r06.attempts, []);
  assert.equal(byId.r06.commit, false);
  assert.equal(byId.r06.finalValid, false);

  // r07: schema-valid, semantically rejected; repair receives the semantic error as feedback and succeeds.
  assert.equal(byId.r07.cacheHit, true);
  assert.deepEqual(byId.r07.attempts.map((a) => a.terminalStatus), ['invalid', 'completed']);
  assert.deepEqual(byId.r07.attempts[0].errorCodes, ['E_SEMANTIC_APPROVAL']);
  assert.equal(byId.r07.attempts[0].feedbackUsed, null);
  assert.match(byId.r07.attempts[1].feedbackUsed, /E_SEMANTIC_APPROVAL/);
  assert.equal(byId.r07.attempts[1].validationOk, true);
  assert.equal(byId.r07.commit, true);

  // r08: semantic failure twice => bounded fallback, zero commits.
  assert.equal(byId.r08.outcome, 'fallback');
  assert.deepEqual(byId.r08.attempts.map((a) => a.terminalStatus), ['invalid', 'invalid']);
  assert.ok(byId.r08.attempts.every((a) => a.validationOk === false));
  assert.equal(byId.r08.commit, false);
  assert.equal(byId.r08.finalValid, false);

  // r09: first attempt truncated at maxTokens=3; repair is a fresh attempt, not auto-closing.
  assert.equal(byId.r09.outcome, 'valid_after_repair');
  assert.deepEqual(byId.r09.attempts.map((a) => a.terminalStatus), ['length', 'completed']);
  assert.deepEqual(byId.r09.attempts[0].errorCodes, ['E_TRUNCATED']);
  assert.match(byId.r09.attempts[1].feedbackUsed, /E_TRUNCATED/);
  assert.equal(byId.r09.attempts[0].validationOk, false);
  assert.equal(byId.r09.commit, true);

  // r10: truncated twice => fallback, zero commits.
  assert.equal(byId.r10.outcome, 'fallback');
  assert.deepEqual(byId.r10.attempts.map((a) => a.terminalStatus), ['length', 'length']);
  assert.equal(byId.r10.commit, false);

  // r11: compile miss at t=42 waits 4 simulated ms behind r05's compile and succeeds.
  assert.equal(byId.r11.cacheHit, false);
  assert.equal(byId.r11.simulatedCompileWaitMs, 4);
  assert.equal(byId.r11.outcome, 'valid');
  assert.equal(byId.r11.attempts[0].terminalStatus, 'completed');
  assert.equal(byId.r11.commit, true);

  // r12: transport drop -> incomplete terminal, retried; r13: dropped twice => fallback.
  assert.deepEqual(byId.r12.attempts.map((a) => a.terminalStatus), ['incomplete', 'completed']);
  assert.deepEqual(byId.r12.attempts[0].errorCodes, ['E_TRANSPORT_DROP']);
  assert.match(byId.r12.attempts[1].feedbackUsed, /E_TRANSPORT_DROP/);
  assert.equal(byId.r12.commit, true);
  assert.deepEqual(byId.r13.attempts.map((a) => a.terminalStatus), ['incomplete', 'incomplete']);
  assert.equal(byId.r13.commit, false);

  // Global policy invariants across every request/attempt.
  for (const req of report.perRequest) {
    assert.equal(req.commit, req.finalValid, `${req.id}: commit iff final valid`);
    assert.ok(req.attempts.length <= 1 + 1, `${req.id}: attempts <= 1 + maxRepairs(1)`);
    for (const attempt of req.attempts) {
      assert.ok(!['error', 'cancelled'].includes(attempt.terminalStatus), `${req.id}: no decoder/policy errors in the trace`);
      if (attempt.terminalStatus === 'completed') {
        assert.equal(attempt.validationOk, true, `${req.id}: completed only after validation`);
        assert.equal(req.finalValid, true, `${req.id}: completed attempt implies a final valid request`);
      }
      if (attempt.terminalStatus === 'length') assert.deepEqual(attempt.errorCodes, ['E_TRUNCATED']);
      if (attempt.terminalStatus === 'incomplete') assert.deepEqual(attempt.errorCodes, ['E_TRANSPORT_DROP']);
    }
    if (req.outcome === 'fallback' || req.outcome === 'rejected') {
      assert.equal(req.finalValid, false);
      assert.equal(req.commit, false);
      assert.ok(req.attempts.every((a) => !(a.terminalStatus === 'completed' && a.validationOk)), `${req.id}: no validated completed object on fallback/rejection`);
    }
  }
  // Repairs: 6 requests attempted a second pass, and only the three that succeeded committed.
  const repaired = report.perRequest.filter((req) => req.attempts.length === 2);
  assert.equal(repaired.length, 6);
  assert.deepEqual(repaired.map((req) => req.id), ['r07', 'r08', 'r09', 'r10', 'r12', 'r13']);
  assert.equal(repaired.filter((req) => req.outcome === 'valid_after_repair').length, 3);
});

test('simulated load is deterministic and does not report throughput/latency measurements', async () => {
  const first = await simulateLoad();
  const second = await simulateLoad();
  assert.deepEqual(second, first, 'fixed trace + fixed seed => identical report');
  // The report exposes counts and *simulated* queue fields only; no wall-clock
  // latency or throughput fields are produced.
  const forbidden = ['throughput', 'rps', 'requestsPerSecond', 'p50', 'p95', 'p99', 'latencyMs', 'wallClockMs'];
  for (const key of forbidden) {
    assert.equal(key in first, false, `report must not expose ${key}`);
    assert.equal(key in first.counts, false, `counts must not expose ${key}`);
    assert.equal(key in first.compile, false, `compile must not expose ${key}`);
  }
  // Every timing-like field is explicitly simulated.
  const compileKeys = Object.keys(first.compile).filter((key) => /ms|time|wait|duration|cost/i.test(key));
  for (const key of compileKeys) {
    assert.match(key, /simulated|budget|cost/i, `compile.${key} must be labelled simulated/budget`);
  }
});
