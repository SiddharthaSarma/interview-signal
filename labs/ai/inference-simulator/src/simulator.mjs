// LP-06 — deterministic discrete-event inference simulator.
// SIMULATED ONLY: this is an illustrative service-time/scheduling model, not measured hardware.
//
// Model summary (see README for full assumptions):
//  - Engine steps are atomic. One step may process chunked prefill tokens (evenly shared across
//    pending prefill units) and one decode token per branch that is already decoding.
//  - Step duration (ms) = decodeBaseMs + decodePerBranchMs * decodingBranches
//                         + (1000 / prefillTokensPerSec) * prefillTokensPlanned.
//  - KV is charged in aggregate tokens at 320 KiB/token (Case 1), allocated at step boundaries:
//    prompt KV as prefill progresses, output KV as tokens are generated.
//  - Admission reserves KV according to the reservation policy; actual KV grows per token.
//    Incremental policies preempt at the high watermark; any policy preempts on hard overflow.
//  - A preempted request loses progress and is re-queued (recompute work is counted).
//  - Deadlines are checked at event boundaries; a completion after its deadline is a timeout.
//  - All randomness (arrivals, lengths, candidate quality, verifier draws) is pre-drawn in the
//    workload, so policies compared on one workload are paired and deterministic.

export const SIM_LABEL =
  'SIMULATED — synthetic workloads + illustrative service-time model; not measured hardware evidence';

export const BASE_CONFIG = {
  // KV pool is in aggregate tokens (4-GPU-equivalent footprint at 320 KiB/token).
  kvPoolTokens: 48000,
  kvTokenBytes: 327680, // 320 KiB aggregate per token (80 KiB/GPU at TP=4)
  prefillTokensPerSec: 8040, // fixed prefill compute budget; 8040 = 6 req/s x Case-1 mean prompt 1340
  prefillChunkTokens: 128,
  decodeBaseMs: 4,
  decodePerBranchMs: 0.06,
  // Max concurrent prefill units (a shared-prefix fan-out is one unit; independent fan-out
  // branches and single requests are one unit each). Bounds chunked-prefill churn.
  maxPrefillingUnits: 8,
  maxBatchBranches: 128,
  verifierMs: 40,
  highWatermark: 0.88,
  lowWatermark: 0.72,
  maxPreemptionsPerRequest: 2,
  // Reservation policies: oracle | mean | p95 | cap | incremental | quantile-incremental
  reservationPolicy: 'p95',
  meanOutputTokens: 405, // Case 1 mean output
  p95OutputTokens: 1000, // Case 1 p95 output
  capOutputTokens: 2000, // cap policy reservation (also model-wide output truncation bound)
  minReserveOutputTokens: 64, // initial per-branch floor for incremental policies
  // P5's estimator is deliberately under-calibrated: it reserves an illustrative p90 estimate
  // of 800 output tokens/branch (true p90 is 1,000 in the Case-1 mix), then grows
  // incrementally to the 2,000 cap and preempts at the watermark.
  p90EstimateOutputTokens: 800,
  // Fan-out reservation scope: all-branches | first-branch
  fanoutReservation: 'all-branches',
  // Admission order: fcfs (request-count) | weighted (branch-weighted WFQ) | edf
  admissionOrder: 'fcfs',
  tenantWeights: {},
  shedEarly: false,
  // Fan-out selection model
  earlyExit: false,
  sharedPrefixWithinRequest: true,
  selectorAccuracy: 0.9,
  falseAcceptRate: 0.02,
  scenarioLabel: '',
};

export function simulate(inputRequests, config = {}) {
  const cfg = { ...BASE_CONFIG, ...config };
  const pool = cfg.kvPoolTokens;
  const highWm = Math.floor(pool * cfg.highWatermark);
  const lowWm = Math.floor(pool * cfg.lowWatermark);
  const prefillMsPerToken = 1000 / cfg.prefillTokensPerSec;
  const incremental = cfg.reservationPolicy === 'incremental' || cfg.reservationPolicy === 'quantile-incremental';
  const tenantWeights = { ...cfg.tenantWeights };
  const weightOf = (tenant) => tenantWeights[tenant] ?? 1;

  const arrivals = inputRequests
    .slice()
    .sort((a, b) => a.arrivalMs - b.arrivalMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const waiting = [];
  const running = [];
  const records = [];
  const itls = [];
  const cache = new Map();
  const tenantDecodeTokens = {};
  const preemptionsByClass = {};
  const tenantLastTag = new Map();

  let cacheTokens = 0;
  let prefillTokens = 0;
  let decodeTokens = 0;
  let recomputeTokens = 0;
  let steps = 0;
  let busyMs = 0;
  let kvAreaTokenMs = 0;
  let kvHighWater = 0;
  let preemptionsTotal = 0;
  let verifierCalls = 0;
  let overflowEvents = 0;
  let overflowMaxTokens = 0;
  // ---- request state -------------------------------------------------------
  function createState(spec) {
    const n = spec.branches.length;
    const prefix = spec.cacheablePrefixTokens || 0;
    const promptKvTarget = spec.promptTokens - prefix;
    const state = {
      id: spec.id,
      class: spec.class,
      tenant: spec.tenant ?? 'default',
      arrivalMs: spec.arrivalMs,
      promptTokens: spec.promptTokens,
      cacheablePrefixTokens: prefix,
      prefixKey: spec.prefixKey ?? null,
      promptKvTarget,
      prefillTarget: promptKvTarget,
      deadlineMs: spec.deadlineMs,
      ttftDeadlineMs: spec.ttftDeadlineMs,
      sharedPrefix: !!spec.sharedPrefix && cfg.sharedPrefixWithinRequest && n > 1,
      branches: spec.branches.map((b, index) => {
        const eff = Math.min(b.outputTokens, cfg.capOutputTokens);
        return {
          index,
          req: null,
          outputTokens: b.outputTokens,
          effectiveOutput: eff,
          good: !!b.good,
          u: b.u ?? 1,
          prefillDone: 0,
          prefillComplete: false,
          generated: 0,
          finished: false,
          freed: false,
          rejected: false,
          everFinished: false,
          firstTokenAt: null,
          lastTokenAt: null,
        };
      }),
      n,
      selectU: spec.selectU ?? 1,
      truncated: spec.branches.some((b) => b.outputTokens > cfg.capOutputTokens),
      admittedAt: null,
      admittedCount: 0,
      firstAdmittedAt: null,
      reservedTokens: 0,
      initialReservedTokens: null,
      sharedPrefillDone: 0,
      actualPeakKv: 0,
      preemptions: 0,
      status: null,
      failureReason: null,
      success: false,
      selectedBranch: null,
      earlyExitAccepted: false,
      falseAccept: false,
      completionAt: null,
      terminalAt: null,
      committedTtftMs: null,
      totalLatencyMs: null,
      waitedMs: null,
      fairTag: null,
    };
    for (const b of state.branches) b.req = state;
    return state;
  }

  // ---- KV accounting -------------------------------------------------------
  function kvOfReq(req) {
    let kv = 0;
    if (req.sharedPrefix) {
      kv += Math.min(req.sharedPrefillDone, req.promptKvTarget);
      for (const b of req.branches) if (!b.freed) kv += b.generated;
    } else {
      for (const b of req.branches) {
        if (!b.freed) kv += Math.min(b.prefillDone, req.promptKvTarget) + b.generated;
      }
    }
    return kv;
  }

  function computeKv() {
    let kv = cacheTokens;
    for (const r of running) kv += kvOfReq(r);
    return kv;
  }

  function trackKv() {
    const kv = computeKv();
    if (kv > kvHighWater) kvHighWater = kv;
    for (const r of running) {
      const own = kvOfReq(r);
      if (own > r.actualPeakKv) r.actualPeakKv = own;
    }
  }

  // ---- reservation ---------------------------------------------------------
  function reserveOutputFor(req) {
    const n = req.n;
    const firstOnly = cfg.fanoutReservation === 'first-branch' && n > 1;
    switch (cfg.reservationPolicy) {
      case 'oracle':
        return req.branches.reduce((s, b, i) => s + (firstOnly && i > 0 ? 0 : b.effectiveOutput), 0);
      case 'mean':
        return cfg.meanOutputTokens * (firstOnly ? 1 : n);
      case 'p95':
        return cfg.p95OutputTokens * (firstOnly ? 1 : n);
      case 'cap':
        return cfg.capOutputTokens * (firstOnly ? 1 : n);
      case 'incremental':
        return cfg.minReserveOutputTokens * (firstOnly ? 1 : n);
      case 'quantile-incremental':
        return cfg.p90EstimateOutputTokens * (firstOnly ? 1 : n);
      default:
        throw new Error(`LP-06: unknown reservation policy "${cfg.reservationPolicy}"`);
    }
  }

  function reservationFor(req) {
    const promptBase = req.sharedPrefix ? req.promptKvTarget : req.promptKvTarget * req.n;
    return promptBase + reserveOutputFor(req);
  }

  // ---- records / finishing -------------------------------------------------
  function pushRecord(state) {
    const firsts = state.branches.map((b) => b.firstTokenAt).filter((v) => v != null);
    const first = firsts.length ? Math.min(...firsts) : null;
    const firstCandidateTtftMs = first != null ? first - state.arrivalMs : null;
    records.push({
      id: state.id,
      class: state.class,
      tenant: state.tenant,
      branches: state.n,
      arrivalMs: state.arrivalMs,
      admittedAt: state.firstAdmittedAt,
      admittedCount: state.admittedCount,
      completedAt: state.completionAt,
      terminalAt: state.terminalAt,
      status: state.status,
      failureReason: state.failureReason,
      success: state.success,
      selectedBranch: state.selectedBranch,
      earlyExit: state.earlyExitAccepted,
      falseAccept: state.falseAccept,
      firstCandidateTtftMs,
      committedTtftMs: state.committedTtftMs,
      totalLatencyMs: state.totalLatencyMs,
      waitedMs: state.waitedMs,
      reservedTokens: state.initialReservedTokens,
      actualPeakKvTokens: state.actualPeakKv,
      preemptions: state.preemptions,
      branchesFinished: state.branches.filter((b) => b.everFinished).length,
      branchesRejected: state.branches.filter((b) => b.rejected).length,
      truncated: state.truncated,
    });
  }

  function finishWithoutAdmission(state, status, reason, atMs) {
    state.status = status;
    state.failureReason = reason;
    state.terminalAt = atMs;
    state.completionAt = null;
    state.totalLatencyMs = atMs - state.arrivalMs;
    state.waitedMs = (state.firstAdmittedAt ?? atMs) - state.arrivalMs;
    for (const b of state.branches) b.freed = true;
    pushRecord(state);
  }

  function completeRequest(state, t1, selected, success) {
    const idx = running.indexOf(state);
    if (idx >= 0) running.splice(idx, 1);
    state.actualPeakKv = Math.max(state.actualPeakKv, kvOfReq(state));
    state.success = !!success;
    state.selectedBranch = selected ? selected.index : null;
    state.earlyExitAccepted = cfg.earlyExit && !!selected;
    state.falseAccept = cfg.earlyExit && !!selected && !success;
    state.completionAt = t1 + cfg.verifierMs;
    state.terminalAt = state.completionAt;
    state.firstCandidateAt = null;
    state.committedTtftMs =
      selected && selected.firstTokenAt != null ? selected.firstTokenAt - state.arrivalMs : null;
    state.totalLatencyMs = state.completionAt - state.arrivalMs;
    state.waitedMs = (state.firstAdmittedAt ?? state.arrivalMs) - state.arrivalMs;
    for (const b of state.branches) b.freed = true;
    if (state.completionAt > state.arrivalMs + state.deadlineMs + 1e-9) {
      state.status = 'timeout';
      state.failureReason = 'deadline-exceeded';
    } else {
      state.status = 'completed';
      if (!state.success) state.failureReason = 'quality';
      else if (state.committedTtftMs != null && state.committedTtftMs > state.ttftDeadlineMs + 1e-9)
        state.failureReason = 'ttft-slo';
      else if (state.truncated) state.failureReason = 'truncated';
      else state.failureReason = null;
    }
    pushRecord(state);
  }

  function abortRequest(state, now) {
    const idx = running.indexOf(state);
    if (idx >= 0) running.splice(idx, 1);
    state.actualPeakKv = Math.max(state.actualPeakKv, kvOfReq(state));
    for (const b of state.branches) b.freed = true;
    state.status = 'timeout';
    state.failureReason = 'deadline-exceeded';
    state.terminalAt = now;
    state.completionAt = null;
    state.totalLatencyMs = now - state.arrivalMs;
    state.waitedMs = (state.firstAdmittedAt ?? now) - state.arrivalMs;
    pushRecord(state);
  }

  // ---- precedence / admission ----------------------------------------------
  // Virtual finish tags for branch-weighted WFQ: each request is charged n branches / tenant
  // weight against the tenant's virtual time, starting no earlier than the current min tag so
  // an idle tenant cannot bank unbounded credit. (No cross-tenant "global = last admitted".)
  function currentMinTag() {
    let min = Infinity;
    for (const r of running) if (r.fairTag != null && r.fairTag < min) min = r.fairTag;
    for (const r of waiting) if (r.fairTag != null && r.fairTag < min) min = r.fairTag;
    return min === Infinity ? 0 : min;
  }

  function assignFairTag(state) {
    // Flow = tenant x class (e.g. single vs fan-out), so one fan-out request cannot inflate the
    // virtual time of that tenant's later single-sample requests. Tenant weight scales the cost.
    const flow = `${state.tenant}:${state.n > 1 ? 'fanout' : 'single'}`;
    const start = Math.max(tenantLastTag.get(flow) ?? 0, currentMinTag());
    const tag = start + state.n / weightOf(state.tenant);
    tenantLastTag.set(flow, tag);
    state.fairTag = tag;
  }

  function admissionCmp(a, b) {
    if (cfg.admissionOrder === 'weighted') {
      return (a.fairTag ?? 0) - (b.fairTag ?? 0) || a.arrivalMs - b.arrivalMs || (a.id < b.id ? -1 : 1);
    }
    if (cfg.admissionOrder === 'edf') {
      return a.arrivalMs + a.deadlineMs - (b.arrivalMs + b.deadlineMs) || a.arrivalMs - b.arrivalMs || (a.id < b.id ? -1 : 1);
    }
    return a.arrivalMs - b.arrivalMs || (a.id < b.id ? -1 : 1);
  }

  function estimateMinServiceMs(req) {
    const prompt = req.promptTokens - req.cacheablePrefixTokens;
    const stepMs = cfg.decodeBaseMs + cfg.decodePerBranchMs * req.n;
    return prompt * prefillMsPerToken + cfg.meanOutputTokens * stepMs;
  }

  function activeBranchCount() {
    let count = 0;
    for (const r of running) for (const b of r.branches) if (!b.freed && !b.finished) count += 1;
    return count;
  }

  function prefillUnitsInUse() {
    let units = 0;
    for (const r of running) {
      if (r.sharedPrefix) {
        if (r.sharedPrefillDone < r.prefillTarget - 1e-9) units += 1;
      } else {
        for (const b of r.branches) if (!b.freed && !b.finished && !b.prefillComplete) units += 1;
      }
    }
    return units;
  }

  function candidatePrefillUnits(req) {
    return req.sharedPrefix ? 1 : req.n;
  }

  // Static reservation policies promise capacity up front, so admission must account for
  // outstanding reservations (not only current actual KV). Incremental policies reserve only
  // a floor; their actual growth is policed by the watermark preemption loop.
  function reservedInUse() {
    let reserved = cacheTokens;
    for (const r of running) reserved += r.reservedTokens;
    return reserved;
  }

  function canAdmit(req) {
    const prefix = req.cacheablePrefixTokens;
    const cacheAdd = prefix > 0 && req.prefixKey != null && !cache.has(req.prefixKey) ? prefix : 0;
    if (incremental) {
      // Incremental policies reserve only a floor; admit only while actual KV plus the
      // immediate prompt/floor footprint stays under the high watermark. Growth beyond it
      // is resolved by watermark preemption instead of admission.
      const promptBase = req.sharedPrefix ? req.promptKvTarget : req.promptKvTarget * req.n;
      return computeKv() + promptBase + reserveOutputFor(req) + cacheAdd <= highWm;
    }
    return reservedInUse() + reservationFor(req) + cacheAdd <= pool;
  }

  function admit(req, now) {
    const prefix = req.cacheablePrefixTokens;
    const cacheHit = prefix > 0 && req.prefixKey != null && cache.has(req.prefixKey);
    req.prefillTarget = cacheHit ? req.promptKvTarget : req.promptTokens;
    if (prefix > 0 && req.prefixKey != null && !cacheHit) {
      cache.set(req.prefixKey, prefix);
      cacheTokens += prefix;
    }
    req.reservedTokens = reservationFor(req);
    if (req.initialReservedTokens == null) req.initialReservedTokens = req.reservedTokens;
    req.firstAdmittedAt = req.firstAdmittedAt ?? now;
    req.admittedAt = now;
    req.admittedCount += 1;
    running.push(req);
  }

  function admissionPass(now) {
    if (cfg.shedEarly) {
      for (let i = waiting.length - 1; i >= 0; i--) {
        const r = waiting[i];
        if (now - r.arrivalMs + estimateMinServiceMs(r) > r.deadlineMs) {
          waiting.splice(i, 1);
          finishWithoutAdmission(r, 'shed', 'shed-early', now);
        }
      }
    }
    if (!waiting.length) return;
    const ordered = waiting.slice().sort(admissionCmp);
    for (const cand of ordered) {
      const idx = waiting.indexOf(cand);
      if (idx < 0) continue;
      if (prefillUnitsInUse() + candidatePrefillUnits(cand) > cfg.maxPrefillingUnits) continue;
      if (activeBranchCount() + cand.n > cfg.maxBatchBranches) continue;
      if (!canAdmit(cand)) continue;
      waiting.splice(idx, 1);
      admit(cand, now);
    }
  }

  // ---- preemption ----------------------------------------------------------
  function preemptOne(now, { force = false } = {}) {
    const candidates = running.filter((r) => force || r.preemptions < cfg.maxPreemptionsPerRequest);
    if (!candidates.length) return false;
    candidates.sort(
      (a, b) =>
        kvOfReq(b) - kvOfReq(a) ||
        b.arrivalMs - a.arrivalMs ||
        (a.id < b.id ? 1 : -1),
    );
    const victim = candidates[0];
    victim.actualPeakKv = Math.max(victim.actualPeakKv, kvOfReq(victim));
    const promptRedo = victim.sharedPrefix ? victim.prefillTarget : victim.prefillTarget * victim.n;
    const genSoFar = victim.branches.reduce((s, b) => s + b.generated, 0);
    recomputeTokens += promptRedo + genSoFar;
    victim.preemptions += 1;
    preemptionsTotal += 1;
    preemptionsByClass[victim.class] = (preemptionsByClass[victim.class] ?? 0) + 1;
    victim.sharedPrefillDone = 0;
    for (const b of victim.branches) {
      b.generated = 0;
      b.prefillDone = 0;
      b.prefillComplete = false;
      b.finished = false;
      b.freed = false;
      b.rejected = false;
      // firstTokenAt / lastTokenAt are kept: delivered tokens stay delivered and the
      // streaming gap across a preemption is visible in ITL.
    }
    victim.reservedTokens = 0;
    const idx = running.indexOf(victim);
    if (idx >= 0) running.splice(idx, 1);
    victim.admittedAt = null;
    waiting.push(victim);
    return true;
  }

  function enforceKvPressure(now) {
    let guard = 0;
    while (computeKv() > pool && guard++ < 200) {
      if (!preemptOne(now, { force: true })) break;
    }
    if (incremental) {
      guard = 0;
      while (computeKv() > highWm && guard++ < 200) {
        if (computeKv() <= lowWm) break;
        if (!preemptOne(now, { force: false })) break;
      }
    }
    const kv = computeKv();
    if (kv > pool) {
      overflowEvents += 1;
      overflowMaxTokens = Math.max(overflowMaxTokens, kv - pool);
    }
  }

  // ---- engine step ---------------------------------------------------------
  function planStep() {
    const prefillUnits = [];
    const decoders = [];
    for (const req of running) {
      if (req.sharedPrefix) {
        if (req.sharedPrefillDone < req.prefillTarget - 1e-9) {
          prefillUnits.push({ kind: 'shared', req, remaining: req.prefillTarget - req.sharedPrefillDone });
        }
        for (const b of req.branches) {
          if (!b.freed && b.prefillComplete && b.generated < b.effectiveOutput) decoders.push(b);
        }
      } else {
        for (const b of req.branches) {
          if (b.freed || b.finished) continue;
          if (!b.prefillComplete) {
            prefillUnits.push({ kind: 'branch', req, branch: b, remaining: req.prefillTarget - b.prefillDone });
          } else if (b.generated < b.effectiveOutput) {
            decoders.push(b);
          }
        }
      }
    }
    if (!prefillUnits.length && !decoders.length) return null;

    // Chunked prefill, oldest unit first: each unit gets up to prefillChunkTokens, and the
    // per-step budget is prefillChunkTokens. (FIFO chunking keeps long prompts from being
    // stretched by concurrency; later units queue behind it.)
    let budget = cfg.prefillChunkTokens;
    const allocations = new Array(prefillUnits.length).fill(0);
    for (let i = 0; i < prefillUnits.length && budget > 0; i++) {
      const a = Math.min(prefillUnits[i].remaining, budget);
      allocations[i] = a;
      budget -= a;
    }
    const plannedPrefill = allocations.reduce((s, a) => s + a, 0);
    const durationMs =
      cfg.decodeBaseMs + cfg.decodePerBranchMs * decoders.length + prefillMsPerToken * plannedPrefill;
    return { allocations, prefillUnits, decoders, durationMs, kvAtStart: computeKv() };
  }

  function generateToken(branch, t1, first) {
    const gap = branch.lastTokenAt != null ? t1 - branch.lastTokenAt : null;
    if (gap != null) {
      itls.push({ requestId: branch.req.id, class: branch.req.class, tenant: branch.req.tenant, ms: gap });
    }
    branch.lastTokenAt = t1;
    if (first && branch.firstTokenAt == null) branch.firstTokenAt = t1;
    branch.generated += 1;
    decodeTokens += 1;
    tenantDecodeTokens[branch.req.tenant] = (tenantDecodeTokens[branch.req.tenant] ?? 0) + 1;
    if (branch.generated >= branch.effectiveOutput) {
      branch.finished = true;
      branch.everFinished = true;
    }
  }

  function commitStep(plan, t1) {
    const { allocations, prefillUnits, decoders, durationMs } = plan;
    steps += 1;
    busyMs += durationMs;
    // KV is piecewise constant between step boundaries; integrate the state held during this step.
    kvAreaTokenMs += plan.kvAtStart * durationMs;

    const newFirstBranches = [];
    for (let i = 0; i < prefillUnits.length; i++) {
      const a = allocations[i];
      if (!a) continue;
      const u = prefillUnits[i];
      if (u.kind === 'shared') {
        u.req.sharedPrefillDone += a;
        if (u.req.sharedPrefillDone >= u.req.prefillTarget - 1e-9) {
          for (const b of u.req.branches) {
            if (!b.freed) {
              b.prefillComplete = true;
              newFirstBranches.push(b);
            }
          }
        }
      } else {
        u.branch.prefillDone += a;
        if (u.branch.prefillDone >= u.req.prefillTarget - 1e-9) {
          u.branch.prefillComplete = true;
          newFirstBranches.push(u.branch);
        }
      }
    }
    prefillTokens += allocations.reduce((s, a) => s + a, 0);

    // Branches already decoding at step start emit one token.
    for (const b of decoders) {
      if (b.freed || b.finished) continue;
      generateToken(b, t1, false);
    }
    // Branches whose prefill finished in this step emit their first token in the same step.
    for (const b of newFirstBranches) {
      if (b.freed || b.finished) continue;
      generateToken(b, t1, true);
    }

    for (const r of running) {
      const own = kvOfReq(r);
      if (own > r.actualPeakKv) r.actualPeakKv = own;
    }
    // Transient peak: this step's token growth before completed requests release their KV.
    // It is the occupancy that must physically fit (or be preempted down); the steady-state
    // high-water after completions/preemption is tracked by trackKv().
    const kvAfterTokens = computeKv();
    if (kvAfterTokens > kvHighWater) kvHighWater = kvAfterTokens;
    if (kvAfterTokens > pool) {
      overflowEvents += 1;
      overflowMaxTokens = Math.max(overflowMaxTokens, kvAfterTokens - pool);
    }

    finalizeCompletions(t1);
    enforceKvPressure(t1);
    trackKv();
  }

  function finalizeCompletions(t1) {
    const snapshot = running.slice().sort((a, b) => a.arrivalMs - b.arrivalMs || (a.id < b.id ? -1 : 1));
    for (const req of snapshot) {
      if (!running.includes(req)) continue;
      if (cfg.earlyExit) {
        for (const b of req.branches) {
          if (!running.includes(req)) break;
          if (b.finished && !b.rejected && !b.freed) {
            verifierCalls += 1;
            const accept = b.good ? b.u < cfg.selectorAccuracy : b.u >= 1 - cfg.falseAcceptRate;
            if (accept) {
              completeRequest(req, t1, b, b.good);
            } else {
              b.rejected = true;
              b.freed = true;
            }
          }
        }
        if (running.includes(req) && req.branches.every((b) => b.finished || b.freed)) {
          // Fallback when no candidate was accepted: logical request fails (not goodput).
          verifierCalls += 1;
          completeRequest(req, t1, null, false);
        }
      } else if (req.branches.every((b) => b.finished)) {
        verifierCalls += 1;
        const goods = req.branches.filter((b) => b.good);
        const success = goods.length > 0 && req.selectU < cfg.selectorAccuracy;
        const selected = success ? goods[0] : req.branches[0];
        completeRequest(req, t1, selected, success);
      }
    }
  }

  function expireWaiting(now) {
    for (let i = waiting.length - 1; i >= 0; i--) {
      const r = waiting[i];
      if (now >= r.arrivalMs + r.deadlineMs - 1e-9) {
        waiting.splice(i, 1);
        finishWithoutAdmission(r, 'timeout', 'deadline-waiting', now);
      }
    }
  }

  function expireRunning(now) {
    for (const r of running.slice()) {
      if (now >= r.arrivalMs + r.deadlineMs - 1e-9) abortRequest(r, now);
    }
  }

  // ---- event loop ----------------------------------------------------------
  let now = 0;
  let nextArrivalIndex = 0;
  let step = null;
  let stepEnd = null;
  let guard = 0;
  const lastArrival = arrivals.length ? arrivals[arrivals.length - 1].arrivalMs : 0;
  let maxDeadline = 0;
  for (const r of arrivals) maxDeadline = Math.max(maxDeadline, r.deadlineMs);
  const endLimit = lastArrival + maxDeadline + cfg.verifierMs + 2000;

  while (true) {
    if (++guard > 400000) throw new Error('LP-06 simulator exceeded event guard');
    let nextT = Infinity;
    if (nextArrivalIndex < arrivals.length) nextT = Math.min(nextT, arrivals[nextArrivalIndex].arrivalMs);
    if (stepEnd != null) nextT = Math.min(nextT, stepEnd);
    if (nextT === Infinity) nextT = now;

    if (nextT > endLimit) {
      now = endLimit;
      for (const r of running.slice()) abortRequest(r, now);
      for (const r of waiting.slice()) finishWithoutAdmission(r, 'timeout', 'deadline-waiting', now);
      waiting.length = 0;
      break;
    }
    now = nextT;

    while (nextArrivalIndex < arrivals.length && arrivals[nextArrivalIndex].arrivalMs <= now + 1e-9) {
      const st = createState(arrivals[nextArrivalIndex++]);
      if (cfg.admissionOrder === 'weighted') assignFairTag(st);
      waiting.push(st);
    }

    if (stepEnd != null && stepEnd <= now + 1e-9) {
      const plan = step;
      step = null;
      stepEnd = null;
      commitStep(plan, now);
    }

    expireWaiting(now);
    expireRunning(now);
    admissionPass(now);

    if (stepEnd == null && running.length > 0) {
      const plan = planStep();
      if (plan) {
        step = plan;
        stepEnd = now + plan.durationMs;
      } else {
        // Defensive: running work with nothing schedulable should not happen.
        for (const r of running.slice()) abortRequest(r, now);
      }
    }

    if (nextArrivalIndex >= arrivals.length && stepEnd == null && running.length === 0 && waiting.length === 0) {
      break;
    }
    if (
      stepEnd == null &&
      running.length === 0 &&
      nextArrivalIndex >= arrivals.length &&
      waiting.length > 0
    ) {
      // No future arrivals and nothing running: waiters cannot fit the KV pool / reservation.
      for (const r of waiting.slice()) finishWithoutAdmission(r, 'capacity', 'capacity-unfit', now);
      waiting.length = 0;
      break;
    }
  }

  let simEndMs = now;
  for (const r of records) {
    simEndMs = Math.max(simEndMs, r.completedAt ?? 0, r.terminalAt ?? 0);
  }
  const preemptedRequests = records.filter((r) => r.preemptions > 0).length;

  return {
    simulated: true,
    evidence: SIM_LABEL,
    scenario: cfg.scenarioLabel,
    config: cfg,
    records,
    itls,
    work: { prefillTokens, decodeTokens, recomputeTokens, steps, busyMs, verifierCalls },
    kv: {
      poolTokens: pool,
      highWaterTokens: kvHighWater,
      areaTokenMs: kvAreaTokenMs,
      cacheTokens,
      overflowEvents,
      overflowMaxTokens,
    },
    preemptions: { count: preemptionsTotal, byClass: preemptionsByClass, preemptedRequests },
    tenantDecodeTokens,
    simEndMs,
    offered: records.length,
  };
}
