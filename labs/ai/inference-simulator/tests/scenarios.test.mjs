// LP-06 — golden digest equality plus direction/invariant assertions on the four scenarios.
// Exact values are pinned in fixtures/golden/expected-digest.json; this file asserts the
// relationships a reviewer should be able to defend in an interview.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runAllScenarios, runScenario, goldenDigest, EVIDENCE_LABEL, CASE1_ANCHORS } from '../src/scenarios.mjs';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const golden = JSON.parse(
  fs.readFileSync(new URL('../fixtures/golden/expected-digest.json', import.meta.url), 'utf8'),
);
const all = runAllScenarios();
const M = (sid, name) => {
  const sc = all.scenarios[sid];
  const v = sc.variants.find((x) => x.name === name);
  assert.ok(v, `missing variant ${sid}/${name}`);
  return v.metrics;
};

test('scenario output matches the committed golden digest exactly', () => {
  assert.deepEqual(goldenDigest(all), golden);
  assert.ok(all.evidence.includes('SIMULATED'));
  assert.equal(EVIDENCE_LABEL, all.evidence);
  assert.equal(CASE1_ANCHORS.meanPromptTokens, 1340);
  assert.equal(CASE1_ANCHORS.meanOutputTokens, 405);
  assert.equal(CASE1_ANCHORS.meanHeldTokens, 1542.5);
  assert.equal(CASE1_ANCHORS.aggregatePoolTokens, 427246);
  for (const [sid, sc] of Object.entries(all.scenarios)) {
    assert.equal(sc.variants[0].metrics.simulated, true, `${sid} simulated flag`);
    assert.ok(sc.variants[0].metrics.evidence.includes('not measured hardware evidence'), `${sid} evidence label`);
    assert.ok(sc.variants.every((v) => v.metrics.offeredRequests > 0), `${sid} has offered requests`);
  }
});

test('S1: reservation ordering, under-reservation, preemption and KV invariants', () => {
  for (const wk of ['base', 'stress']) {
    const cap = M('S1', `${wk}/P3-cap`);
    const p95 = M('S1', `${wk}/P2-p95`);
    const p5 = M('S1', `${wk}/P5-quantile-incremental`);
    const mean = M('S1', `${wk}/P1-mean`);
    const oracle = M('S1', `${wk}/P0-oracle`);

    // Per-branch reservation: cap (2,000) > p95 (1,000) > P5 estimate (800) > mean (405).
    for (const cls of ['chat', 'long-context', 'long-output']) {
      const c = cap.reservation.avgReservedTokensByClass[cls];
      const q = p95.reservation.avgReservedTokensByClass[cls];
      const e = p5.reservation.avgReservedTokensByClass[cls];
      const m = mean.reservation.avgReservedTokensByClass[cls];
      assert.ok(c > q && q > e && e > m, `${wk}/${cls} reservation order cap>p95>P5>mean`);
    }
    assert.ok(cap.reservation.avgReservedTokens > p95.reservation.avgReservedTokens);
    assert.ok(p95.reservation.avgReservedTokens > p5.reservation.avgReservedTokens);
    assert.ok(p5.reservation.avgReservedTokens > mean.reservation.avgReservedTokens);

    // Over-reservation waste: cap > p95; mean under-reserves the tail, oracle/p95/cap never do.
    assert.ok(cap.reservation.reservedWasteTokens > p95.reservation.reservedWasteTokens);
    assert.equal(oracle.reservation.underReservedRequests, 0);
    assert.equal(p95.reservation.underReservedRequests, 0);
    assert.equal(cap.reservation.underReservedRequests, 0);
    assert.ok(mean.reservation.underReservedRequests > 0, `${wk} mean under-reserves`);
    assert.ok(mean.reservation.underReservedTokens > 0);
    // Mean still wastes reservation on chat (1,205 reserved vs ~1,100 actual) while under-reserving
    // long classes; that mix of waste and under-coverage is the point of the policy comparison.
    assert.ok(mean.reservation.reservedWasteTokens > 0);
    assert.ok(mean.reservation.reservedWasteTokens < cap.reservation.reservedWasteTokens);

    // Static policies with exact/sufficient promises stay inside the pool.
    for (const [name, m] of [['oracle', oracle], ['p95', p95], ['cap', cap]]) {
      assert.equal(m.kv.overflowEvents, 0, `${wk}/${name} no overflow`);
      assert.ok(m.kv.highWaterTokens <= m.kv.poolTokens, `${wk}/${name} KV high-water <= pool`);
    }
    // Reserve-more -> fewer concurrent requests -> higher TTFT and lower goodput in stress.
    assert.ok(p95.ttftMs.committed.p95 > mean.ttftMs.committed.p95, `${wk} p95 reserves raise TTFT vs mean`);
    assert.ok(cap.ttftMs.committed.p95 > p95.ttftMs.committed.p95, `${wk} cap reserves raise TTFT vs p95`);
    assert.ok(mean.goodput > p95.goodput, `${wk} mean goodput > p95 goodput`);
    assert.ok(p95.goodput > cap.goodput, `${wk} p95 goodput > cap goodput`);
  }

  // Base: incremental preempts more than P5, which preempts more than p95 (zero).
  assert.equal(M('S1', 'base/P2-p95').preemptions.count, 0);
  assert.equal(M('S1', 'base/P5-quantile-incremental').preemptions.count, 3);
  assert.equal(M('S1', 'base/P4-incremental').preemptions.count, 8);
  assert.ok(M('S1', 'base/P4-incremental').preemptions.count > M('S1', 'base/P5-quantile-incremental').preemptions.count);
  assert.equal(M('S1', 'base/P4-incremental').kv.overflowEvents, 0);
  assert.ok(M('S1', 'base/P4-incremental').kv.highWaterTokens <= 0.9 * 34000 + 200);

  // Stress: mean preemptions >= p95; P4 > P5 > p95; mean KV transiently overflows the pool.
  const sMean = M('S1', 'stress/P1-mean');
  const sP95 = M('S1', 'stress/P2-p95');
  const sP4 = M('S1', 'stress/P4-incremental');
  const sP5 = M('S1', 'stress/P5-quantile-incremental');
  assert.ok(sMean.preemptions.count >= sP95.preemptions.count);
  assert.equal(sP95.preemptions.count, 0);
  assert.ok(sP4.preemptions.count > sP5.preemptions.count);
  assert.ok(sP5.preemptions.count > sP95.preemptions.count);
  assert.ok(sMean.kv.highWaterTokens > sMean.kv.poolTokens, 'mean transiently overcommits the pool in stress');
  assert.ok(sMean.kv.overflowEvents > 0);
  assert.ok(sMean.kv.overflowMaxTokens <= 10);
  assert.ok(sMean.kv.highWaterTokens <= sMean.kv.poolTokens + sMean.kv.overflowMaxTokens);
  assert.ok(sMean.reservation.underReservedRequests > M('S1', 'base/P1-mean').reservation.underReservedRequests);
  // Incremental policies stay at their watermark despite transient step growth.
  for (const m of [sP4, sP5, M('S1', 'base/P4-incremental'), M('S1', 'base/P5-quantile-incremental')]) {
    assert.ok(m.kv.highWaterTokens <= 0.9 * 34000 + 200, 'watermark keeps KV near 88%');
    assert.equal(m.kv.overflowEvents, 0);
    assert.ok(m.reservation.underReservedRequests > 0, 'incremental reserves only a floor');
  }
  // P5 is not strictly between P4 and P2 on stress goodput in this trace; it wins it. Report, don't hide.
  assert.ok(sP5.goodput > sP4.goodput);
  assert.ok(sP5.goodput > sP95.goodput);
  assert.ok(sP4.goodput < M('S1', 'stress/P0-oracle').goodput, 'preemption/recompute is not free');
  // ITL inflation from recompute is visible for P4 in stress (prefill-carrying steps dominate).
  assert.ok(sP4.itlMs.p50 > sP95.itlMs.p50 * 2, 'P4 stress ITL p50 reflects recompute-heavy prefill steps');
});

test('S2: shared prefix cuts prefill and KV; early exit cuts latency/cost; wait-all waits for the slowest branch', () => {
  const iw = M('S2', 'independent-wait-all');
  const ie = M('S2', 'independent-early-exit');
  const sw = M('S2', 'shared-wait-all');
  const se = M('S2', 'shared-early-exit');

  // 8 logical requests = 2 cycles of n=1,4,8,16 => 58 branches.
  assert.equal(sw.work.prefillTokens, 8 * 2000);
  assert.equal(iw.work.prefillTokens, 58 * 2000);
  assert.equal(se.work.prefillTokens, 8 * 2000);
  assert.ok(ie.work.prefillTokens < iw.work.prefillTokens, 'early exit abandons loser prefills');
  assert.ok(sw.work.prefillTokens < iw.work.prefillTokens);
  assert.equal(iw.branches.planned, 58);
  assert.equal(iw.branches.finished, 58);
  assert.equal(sw.branches.finished, 58);

  // KV high-water: independent n*(P+O) >> shared P + sum(O); early exit frees losers earlier.
  assert.ok(sw.kv.highWaterTokens < iw.kv.highWaterTokens);
  assert.ok(se.kv.highWaterTokens < sw.kv.highWaterTokens);
  assert.ok(ie.kv.highWaterTokens < iw.kv.highWaterTokens);
  for (const m of [iw, ie, sw, se]) {
    assert.equal(m.kv.overflowEvents, 0);
    assert.ok(m.kv.highWaterTokens <= m.kv.poolTokens);
  }

  // Early exit helps latency and cost per success under the same prefix mode.
  assert.equal(sw.totalLatencyMs.p50, 2436.94);
  assert.ok(se.totalLatencyMs.p50 < sw.totalLatencyMs.p50);
  assert.ok(ie.totalLatencyMs.p50 < iw.totalLatencyMs.p50);
  assert.ok(se.work.engineSecondsPerSuccess < sw.work.engineSecondsPerSuccess);
  assert.ok(ie.work.engineSecondsPerSuccess < iw.work.engineSecondsPerSuccess);
  assert.ok(se.work.prefillTokensPerSuccess < sw.work.prefillTokensPerSuccess);

  // Shared prefix raises goodput: independent fan-out is limited by n x prefill / TTFT.
  assert.equal(se.goodput, 1);
  assert.ok(sw.goodput > iw.goodput);
  assert.ok(sw.goodput > 0.8);
  assert.ok(iw.goodput < 0.5);
  assert.ok(se.goodput >= sw.goodput);
  assert.equal(se.branches.earlyExitRequests, 8);
  assert.equal(ie.branches.earlyExitRequests, 8);
  assert.equal(sw.branches.earlyExitRequests, 0);
  assert.equal(se.branches.falseAcceptRequests, 0);
  assert.equal(ie.branches.falseAcceptRequests, 0);
  assert.ok(se.branches.finished < sw.branches.finished);
  assert.ok(ie.branches.finished < iw.branches.finished);
  assert.ok(ie.branches.rejectedByVerifier > 0, 'some independent candidates were rejected');
  assert.ok(sw.branches.waitAllSelections > 0);
});

test('S3: branch-weighted fairness vs request-count vs EDF, shed-early, starvation, first-branch overcommit', () => {
  const fcfs = M('S3', 'request-count');
  const w = M('S3', 'branch-weighted');
  const ws = M('S3', 'branch-weighted-shed-early');
  const edf = M('S3', 'edf');
  const first = M('S3', 'request-count-first-branch');

  // Tenant weight 2:1 shows up only under branch-weighted WFQ; request-count and EDF ignore it.
  assert.ok(w.fairness.serviceShareByTenant.A > fcfs.fairness.serviceShareByTenant.A + 0.1);
  const ratio = w.fairness.serviceShareByTenant.A / w.fairness.serviceShareByTenant.B;
  assert.ok(ratio > 1.6 && ratio < 3.0, `A:B decode share tracks weight 2:1 (got ${ratio.toFixed(2)})`);
  assert.ok(Math.abs(edf.fairness.serviceShareByTenant.A - 0.5) < 0.06, 'EDF ignores tenant weights');
  assert.ok(ws.fairness.serviceShareByTenant.A >= w.fairness.serviceShareByTenant.A);

  // Branch-weighted fairness raises overall goodput and single-sample goodput, but pushes fan-out
  // onto (and past) its 12 s deadline at this overloaded burst: starvation is measured, not hidden.
  assert.ok(w.goodput > fcfs.goodput * 1.5);
  assert.ok(w.fairness.goodputByClass.single.goodput > fcfs.fairness.goodputByClass.single.goodput);
  assert.ok(w.fairness.goodputByClass['fanout-8'].goodput <= fcfs.fairness.goodputByClass['fanout-8'].goodput);
  assert.ok(w.fairness.starvation.timedOutBeforeAdmission > 0);
  assert.deepEqual(Object.keys(w.fairness.starvation.timedOutBeforeAdmissionByClass), ['fanout-8']);
  assert.equal(fcfs.fairness.starvation.timedOutBeforeAdmission, 0);

  // Waits are bounded by the class deadline (+ at most one engine step of expiry slack).
  for (const m of [fcfs, w, ws, edf, first]) {
    assert.ok(m.fairness.waitMsByClass.single.maxMs <= 6000 + 100, 'single wait bounded');
    assert.ok(m.fairness.waitMsByClass['fanout-8'].maxMs <= 12000 + 100, 'fan-out wait bounded');
    assert.equal(m.kv.overflowEvents === 0 || m === first, true, 'only the first-branch variant overflows');
    assert.ok(m.kv.highWaterTokens <= m.kv.poolTokens + (m.kv.overflowMaxTokens ?? 0) + 1);
  }

  // EDF: best overall goodput (short-deadline singles first) but worst fan-out goodput.
  assert.ok(edf.goodput > w.goodput);
  assert.ok(edf.fairness.goodputByClass.single.goodput > w.fairness.goodputByClass.single.goodput);
  assert.ok(edf.fairness.goodputByClass['fanout-8'].goodput < w.fairness.goodputByClass['fanout-8'].goodput);

  // Shed-early: no deadline timeouts, fewer wasted engine-seconds, slightly higher goodput.
  assert.equal(ws.timeouts, 0);
  assert.ok(ws.shedEarly > 0);
  assert.equal(ws.fairness.starvation.timedOutBeforeAdmission, 0);
  assert.ok(ws.goodput >= w.goodput);
  assert.ok(ws.work.engineSecondsPerSuccess < w.work.engineSecondsPerSuccess);
  assert.ok(ws.fairness.goodputByClass.single.goodput > w.fairness.goodputByClass.single.goodput);

  // First-branch reservation overcommits KV: high-water ~100% (10 transient overflow events),
  // preemption starts, requests exceed their reservation, fan-out goodput jumps, singles gain less.
  assert.ok(first.kv.highWaterTokens > fcfs.kv.highWaterTokens * 1.5);
  assert.ok(first.kv.highWaterPctOfPool > 99);
  assert.ok(first.kv.overflowEvents > 0);
  assert.ok(first.preemptions.count > 0);
  assert.ok(first.preemptions.recomputeTokensEstimate > 0);
  assert.ok(first.reservation.underReservedRequests > fcfs.reservation.underReservedRequests);
  assert.ok(first.fairness.goodputByClass['fanout-8'].goodput > fcfs.fairness.goodputByClass['fanout-8'].goodput);
  assert.ok(first.fairness.goodputByClass.single.goodput > fcfs.fairness.goodputByClass.single.goodput);
  assert.ok(first.fairness.goodputByClass.single.goodput < w.fairness.goodputByClass.single.goodput);
  assert.ok(Math.abs(first.fairness.serviceShareByTenant.A - 0.5) < 0.08, 'request-count ordering keeps tenants near 50/50');
  assert.ok(first.fairness.serviceShareByTenant.A < w.fairness.serviceShareByTenant.A);

  // The tenant-isolated prefix cache is resident in all variants.
  for (const m of [fcfs, w, ws, edf, first]) assert.equal(m.kv.cacheTokens, 512);
});

test('S4: Case-1-style steady state stays inside the illustrative pool and its TTFT/ITL targets', () => {
  const m = M('S4', 'steady-state-P5-quantile-incremental');
  assert.equal(m.offeredRequests, 105);
  assert.equal(m.succeededRequests, 100);
  assert.equal(m.goodput, 0.9524);
  assert.ok(m.timeouts <= 5);
  assert.equal(m.shedEarly, 0);
  assert.equal(m.capacityRejected, 0);
  assert.ok(m.ttftMs.committed.p95 < 2000, 'TTFT p95 inside the 2 s lab target');
  assert.ok(m.ttftMs.committed.p99 < 2000);
  assert.ok(m.itlMs.p95 < 60, 'ITL p95 inside the 60 ms Case-1 TPOT target');
  assert.ok(m.itlMs.p50 < m.itlMs.p95, 'bimodal ITL: decode-only steps faster than prefill-carrying steps');
  assert.ok(m.kv.highWaterTokens <= m.kv.poolTokens);
  assert.equal(m.kv.overflowEvents, 0);
  assert.ok(m.kv.highWaterPctOfPool >= 85 && m.kv.highWaterPctOfPool <= 90, 'watermark-controlled KV use');
  assert.equal(m.kv.cacheTokens, 768); // 3 x 256-token system prefixes
  assert.ok(m.preemptions.count > 0);
  assert.ok(m.reservation.underReservedRequests > 0, 'P5 estimate is deliberately under-calibrated');
  assert.equal(m.fairness.goodputByClass.chat.goodput, 1);
  assert.equal(m.fairness.goodputByClass['long-output'].goodput, 1);
  assert.equal(m.fairness.goodputByClass['long-context'].goodput, 0.5);
  assert.ok(m.fairness.waitMsByClass['long-context'].maxMs <= 16000);
  assert.ok(m.work.engineSecondsPerSuccess > 0);
  assert.ok(m.goodputPerSec > 0);
  assert.ok(m.work.prefillTokens > 0 && m.work.decodeTokens > 0);
});

test('scenario runs are deterministic and seed offsets produce different synthetic traces', () => {
  const again = runScenario('S2', { seed: 0 });
  for (const v of again.variants) delete v.raw;
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(all.scenarios.S2)));
  const shifted = runScenario('S2', { seed: 3 });
  for (const v of shifted.variants) delete v.raw;
  assert.equal(shifted.variants[0].metrics.offeredRequests, 8);
  assert.notEqual(JSON.stringify(shifted.variants[0].metrics), JSON.stringify(all.scenarios.S2.variants[0].metrics));
  for (const v of shifted.variants) {
    assert.ok(v.metrics.kv.highWaterTokens <= v.metrics.kv.poolTokens);
    assert.ok(v.metrics.goodput >= 0 && v.metrics.goodput <= 1);
  }
});

test('CLI: basic trace and JSON output work as documented', () => {
  const run = (args) =>
    execFileSync(process.execPath, ['run.mjs', ...args], { cwd: HERE, encoding: 'utf8' });
  const basic = run(['--scenario', 'basic']);
  assert.ok(basic.includes('SIMULATED'));
  assert.ok(basic.includes('KV high-water: 153 tokens'));
  assert.ok(basic.includes('prefill 150 tok'));
  const s4 = JSON.parse(run(['--scenario', 'S4', '--json']));
  assert.ok(s4.evidence.includes('SIMULATED'));
  assert.equal(s4.scenarios.S4.variants[0].metrics.goodput, 0.9524);
  const help = run(['--help']);
  assert.ok(help.includes('--scenario') && help.includes('SIMULATED'));
  assert.throws(() => run(['--scenario', 'S9']));
});
