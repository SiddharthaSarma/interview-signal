// LP-06 — distribution-aware metrics for simulated runs.
// Nearest-rank percentiles are used to stay consistent with the Case-1 chapter's convention.

export function round(x, digits = 3) {
  if (x == null || Number.isNaN(x)) return null;
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

export function nearestRank(sortedValues, p) {
  const n = sortedValues.length;
  if (!n) return null;
  const rank = Math.ceil((p / 100) * n);
  const idx = Math.min(n - 1, Math.max(0, rank - 1));
  return sortedValues[idx];
}

export function summarize(values) {
  const vals = values.filter((v) => v != null && Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (!vals.length) return { count: 0, mean: null, p50: null, p95: null, p99: null, max: null };
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  return {
    count: vals.length,
    mean: round(mean, 3),
    p50: round(nearestRank(vals, 50), 3),
    p95: round(nearestRank(vals, 95), 3),
    p99: round(nearestRank(vals, 99), 3),
    max: round(vals[vals.length - 1], 3),
  };
}

function tally(values) {
  const out = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

function meanOf(values) {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
}

// Build the public metrics object from a raw simulate() result.
// Latency percentiles are over status === 'completed' logical requests only; timed-out, shed,
// and capacity-rejected requests are excluded from TTFT/ITL/total-latency distributions and
// are counted through goodput/timeout rates instead. See README.
export function summarizeRun(sim) {
  const cfg = sim.config;
  const recs = sim.records;
  const offered = recs.length;
  const byStatus = tally(recs.map((r) => r.status));
  const completed = recs.filter((r) => r.status === 'completed');
  const succeeded = completed.filter((r) => r.failureReason === null);
  const timeouts = recs.filter((r) => r.status === 'timeout');
  const shed = recs.filter((r) => r.status === 'shed');
  const capacity = recs.filter((r) => r.status === 'capacity');
  const failureReasons = tally(recs.filter((r) => r.failureReason != null).map((r) => r.failureReason));
  const simEndSec = Math.max(0.001, sim.simEndMs / 1000);
  const goodput = offered ? succeeded.length / offered : 0;

  const committedTtft = completed.map((r) => r.committedTtftMs);
  const firstCandidateTtft = completed.map((r) => r.firstCandidateTtftMs);
  const totalLatency = completed.map((r) => r.totalLatencyMs);
  const itls = sim.itls.map((i) => i.ms);

  const kv = sim.kv;
  const bytesPerGb = 1e9;
  const kvHighWaterGB = (kv.highWaterTokens * cfg.kvTokenBytes) / bytesPerGb;
  const timeAvgTokens = sim.simEndMs > 0 ? kv.areaTokenMs / sim.simEndMs : 0;
  const kvTimeAvgGB = (timeAvgTokens * cfg.kvTokenBytes) / bytesPerGb;
  const kvAreaSec = kv.areaTokenMs / 1000;
  const kvGBSeconds = (kvAreaSec * cfg.kvTokenBytes) / bytesPerGb;

  const admitted = recs.filter((r) => r.admittedAt != null);
  const reservedVals = admitted.map((r) => r.reservedTokens).filter((v) => v != null);
  const reservedByClass = {};
  for (const r of admitted) {
    if (r.reservedTokens == null) continue;
    (reservedByClass[r.class] ??= []).push(r.reservedTokens);
  }
  const avgReservedByClass = {};
  for (const [cls, vals] of Object.entries(reservedByClass)) avgReservedByClass[cls] = round(meanOf(vals), 1);
  const waste = admitted.reduce((s, r) => s + Math.max(0, (r.reservedTokens ?? 0) - r.actualPeakKvTokens), 0);
  const underReserved = admitted.filter((r) => r.actualPeakKvTokens > (r.reservedTokens ?? 0));
  const underReservedTokens = underReserved.reduce((s, r) => s + (r.actualPeakKvTokens - (r.reservedTokens ?? 0)), 0);

  const workTokens = sim.work.prefillTokens + sim.work.decodeTokens;
  const engineSeconds = sim.work.busyMs / 1000;
  const prefillPerSuccess = succeeded.length ? sim.work.prefillTokens / succeeded.length : null;

  // Fairness / starvation views
  const classes = [...new Set(recs.map((r) => r.class))].sort();
  const waitByClass = {};
  const goodputByClass = {};
  for (const cls of classes) {
    const subset = recs.filter((r) => r.class === cls);
    const succeededCls = subset.filter((r) => r.status === 'completed' && r.failureReason === null);
    const waits = subset.map((r) => r.waitedMs).filter((v) => v != null);
    waitByClass[cls] = {
      count: subset.length,
      meanMs: round(meanOf(waits), 3),
      p99Ms: round(nearestRank(waits.slice().sort((a, b) => a - b), 99), 3),
      maxMs: waits.length ? round(Math.max(...waits), 3) : null,
    };
    goodputByClass[cls] = {
      offered: subset.length,
      succeeded: succeededCls.length,
      goodput: round(subset.length ? succeededCls.length / subset.length : 0, 4),
      timeouts: subset.filter((r) => r.status === 'timeout').length,
      shed: subset.filter((r) => r.status === 'shed').length,
    };
  }

  const tenants = [...new Set(recs.map((r) => r.tenant))].sort();
  const decodeByTenant = {};
  let decodeSum = 0;
  for (const t of tenants) {
    const v = sim.tenantDecodeTokens[t] ?? 0;
    decodeByTenant[t] = v;
    decodeSum += v;
  }
  const serviceShareByTenant = {};
  for (const t of tenants) serviceShareByTenant[t] = round(decodeSum ? decodeByTenant[t] / decodeSum : 0, 4);

  return {
    simulated: true,
    evidence: sim.evidence,
    offeredRequests: offered,
    byStatus,
    completedRequests: completed.length,
    succeededRequests: succeeded.length,
    failedRequests: offered - succeeded.length,
    goodput: round(goodput, 4),
    goodputPerSec: round(succeeded.length / simEndSec, 4),
    timeouts: timeouts.length,
    timeoutsBeforeAdmission: timeouts.filter((r) => r.admittedAt == null).length,
    shedEarly: shed.length,
    capacityRejected: capacity.length,
    failureReasons,
    // Latency distributions (completed only; nearest-rank percentiles)
    ttftMs: {
      committed: summarize(committedTtft),
      firstCandidate: summarize(firstCandidateTtft),
      scope: 'status=completed logical requests (timeouts/shed/capacity excluded)',
    },
    itlMs: summarize(itls),
    totalLatencyMs: summarize(totalLatency),
    // KV occupancy
    kv: {
      poolTokens: cfg.kvPoolTokens,
      poolGB: round((cfg.kvPoolTokens * cfg.kvTokenBytes) / bytesPerGb, 3),
      highWaterTokens: kv.highWaterTokens,
      highWaterGB: round(kvHighWaterGB, 3),
      highWaterGBPerGpu: round(kvHighWaterGB / 4, 3),
      highWaterPctOfPool: round(cfg.kvPoolTokens ? (kv.highWaterTokens / cfg.kvPoolTokens) * 100 : 0, 2),
      timeAvgTokens: round(timeAvgTokens, 3),
      timeAvgGB: round(kvTimeAvgGB, 3),
      cacheTokens: kv.cacheTokens,
      overflowEvents: kv.overflowEvents,
      overflowMaxTokens: kv.overflowMaxTokens,
    },
    // Reservation behaviour
    reservation: {
      avgReservedTokens: round(meanOf(reservedVals), 1),
      maxReservedTokens: reservedVals.length ? Math.max(...reservedVals) : null,
      avgReservedTokensByClass: avgReservedByClass,
      reservedWasteTokens: round(waste, 1),
      underReservedRequests: underReserved.length,
      underReservedTokens: round(underReservedTokens, 1),
      coverage: round(admitted.length ? 1 - underReserved.length / admitted.length : 0, 4),
      scope: 'initial admission reservation vs per-request peak actual KV; incremental policies reserve only a floor',
    },
    preemptions: {
      count: sim.preemptions.count,
      preemptedRequests: sim.preemptions.preemptedRequests,
      recomputeTokensEstimate: sim.work.recomputeTokens,
      byClass: sim.preemptions.byClass,
    },
    // Work + cost
    work: {
      prefillTokens: sim.work.prefillTokens,
      decodeTokens: sim.work.decodeTokens,
      recomputeTokens: sim.work.recomputeTokens,
      steps: sim.work.steps,
      engineSeconds: round(engineSeconds, 3),
      engineSecondsPerOffered: round(offered ? engineSeconds / offered : 0, 4),
      engineSecondsPerSuccess: round(succeeded.length ? engineSeconds / succeeded.length : null, 4),
      tokensPerSuccess: round(succeeded.length ? workTokens / succeeded.length : null, 1),
      prefillTokensPerSuccess: round(prefillPerSuccess, 1),
      kvGBSeconds: round(kvGBSeconds, 3),
      kvGBSecondsPerSuccess: round(succeeded.length ? kvGBSeconds / succeeded.length : null, 4),
      verifierCalls: sim.work.verifierCalls,
      simEndMs: round(sim.simEndMs, 3),
    },
    branches: {
      planned: recs.reduce((s, r) => s + r.branches, 0),
      finished: recs.reduce((s, r) => s + r.branchesFinished, 0),
      rejectedByVerifier: recs.reduce((s, r) => s + r.branchesRejected, 0),
      earlyExitRequests: recs.filter((r) => r.earlyExit).length,
      falseAcceptRequests: recs.filter((r) => r.falseAccept).length,
      waitAllSelections: recs.filter((r) => r.status === 'completed' && !r.earlyExit && r.success).length,
    },
    fairness: {
      waitMsByClass: waitByClass,
      goodputByClass,
      serviceShareByTenant,
      decodeTokensByTenant: decodeByTenant,
      starvation: {
        timedOutBeforeAdmission: timeouts.filter((r) => r.admittedAt == null).length,
        timedOutBeforeAdmissionByClass: tally(
          timeouts.filter((r) => r.admittedAt == null).map((r) => r.class),
        ),
        timedOutBeforeFirstToken: timeouts.filter((r) => r.firstCandidateTtftMs == null).length,
        maxWaitMs: round(recs.reduce((m, r) => Math.max(m, r.waitedMs ?? 0), 0), 3),
      },
    },
  };
}

// Compact, deterministic digest used by the golden fixture tests and README checks.
// Covers every scenario variant on the metrics that matter for the lab's assertions.
export function goldenDigest(all) {
  const out = {};
  for (const [sid, sc] of Object.entries(all.scenarios)) {
    out[sid] = {};
    for (const v of sc.variants) {
      const m = v.metrics;
      const goodputByClass = {};
      const waitMaxByClass = {};
      for (const [cls, x] of Object.entries(m.fairness.goodputByClass)) goodputByClass[cls] = x.goodput;
      for (const [cls, x] of Object.entries(m.fairness.waitMsByClass)) waitMaxByClass[cls] = x.maxMs;
      out[sid][v.name] = {
        offered: m.offeredRequests,
        succeeded: m.succeededRequests,
        goodput: m.goodput,
        goodputPerSec: m.goodputPerSec,
        timeouts: m.timeouts,
        shedEarly: m.shedEarly,
        ttft: { p50: m.ttftMs.committed.p50, p95: m.ttftMs.committed.p95, p99: m.ttftMs.committed.p99 },
        itl: { p50: m.itlMs.p50, p95: m.itlMs.p95 },
        total: { p50: m.totalLatencyMs.p50, p95: m.totalLatencyMs.p95 },
        kv: {
          highWaterTokens: m.kv.highWaterTokens,
          highWaterPctOfPool: m.kv.highWaterPctOfPool,
          overflowEvents: m.kv.overflowEvents,
          cacheTokens: m.kv.cacheTokens,
        },
        reservation: {
          avgReservedTokens: m.reservation.avgReservedTokens,
          maxReservedTokens: m.reservation.maxReservedTokens,
          avgReservedTokensByClass: m.reservation.avgReservedTokensByClass,
          underReservedRequests: m.reservation.underReservedRequests,
          reservedWasteTokens: m.reservation.reservedWasteTokens,
        },
        preemptions: {
          count: m.preemptions.count,
          preemptedRequests: m.preemptions.preemptedRequests,
          recomputeTokensEstimate: m.preemptions.recomputeTokensEstimate,
        },
        work: {
          prefillTokens: m.work.prefillTokens,
          decodeTokens: m.work.decodeTokens,
          engineSeconds: m.work.engineSeconds,
          engineSecondsPerSuccess: m.work.engineSecondsPerSuccess,
          tokensPerSuccess: m.work.tokensPerSuccess,
        },
        branches: {
          planned: m.branches.planned,
          finished: m.branches.finished,
          rejectedByVerifier: m.branches.rejectedByVerifier,
          earlyExitRequests: m.branches.earlyExitRequests,
          falseAcceptRequests: m.branches.falseAcceptRequests,
        },
        fairness: {
          serviceShareByTenant: m.fairness.serviceShareByTenant,
          timedOutBeforeAdmission: m.fairness.starvation.timedOutBeforeAdmission,
          timedOutBeforeAdmissionByClass: m.fairness.starvation.timedOutBeforeAdmissionByClass,
          goodputByClass,
          waitMaxByClass,
        },
      };
    }
  }
  return out;
}
