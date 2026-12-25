// LP-06 — synthetic workloads shared by the simulator scenarios.
// Lengths and arrivals are generated from fixed seeds; nothing here is real traffic.

import { makeRng, pickWeighted, paretoBranchTokens } from './rng.mjs';

// Case 1 joint mix, content/ai-inference-system-design.md. Held context = P + O/2 during decode.
export const CASE1_CLASSES = [
  { klass: 'chat', share: 0.85, prompt: 800, output: 300, held: 950 },
  { klass: 'long-context', share: 0.10, prompt: 6000, output: 1000, held: 6500 },
  { klass: 'long-output', share: 0.05, prompt: 1200, output: 1000, held: 1700 },
];

// AP-25 stress variant: long-output share 5% -> 25% (hypothetical shift, not Case 1).
export const CASE1_STRESS_CLASSES = [
  { klass: 'chat', share: 0.65, prompt: 800, output: 300, held: 950 },
  { klass: 'long-context', share: 0.10, prompt: 6000, output: 1000, held: 6500 },
  { klass: 'long-output', share: 0.25, prompt: 1200, output: 1000, held: 1700 },
];

export function mixMeans(classes) {
  const r = (x) => Math.round(x * 1000) / 1000;
  return {
    meanPrompt: r(classes.reduce((s, c) => s + c.share * c.prompt, 0)),
    meanOutput: r(classes.reduce((s, c) => s + c.share * c.output, 0)),
    meanHeld: r(classes.reduce((s, c) => s + c.share * c.held, 0)),
  };
}

export const CASE1_MIX = { name: 'case-1', classes: CASE1_CLASSES, ...mixMeans(CASE1_CLASSES) };
export const CASE1_STRESS_MIX = { name: 'case-1-stress-variant', classes: CASE1_STRESS_CLASSES, ...mixMeans(CASE1_STRESS_CLASSES) };

// Lab-assumed total deadlines (ms from arrival) and TTFT target.
// Case 1 states TTFT p95 <= 2 s and TPOT p95 <= 60 ms, plus an ~8 s average request target;
// the per-class total deadlines below are a lab simplification so goodput has a clear cutoff.
export const CASE1_DEADLINES_MS = { chat: 8000, 'long-context': 16000, 'long-output': 16000 };
export const CASE1_TTFT_DEADLINE_MS = 2000;

// System-prompt prefix shared across requests in S4 (cross-request prefix cache locality).
export const SYSTEM_PREFIX = { tokens: 256, keys: ['sys-a', 'sys-b', 'sys-c'] };

function makeBranch(rng, outputTokens, goodProb) {
  const good = goodProb >= 1 ? true : rng.next() < goodProb;
  const u = rng.next();
  return { outputTokens, good, u };
}

function baseRequest(id, fields) {
  return {
    id,
    class: fields.klass,
    tenant: fields.tenant ?? 'default',
    arrivalMs: fields.arrivalMs,
    promptTokens: fields.promptTokens,
    branches: fields.branches,
    deadlineMs: fields.deadlineMs,
    ttftDeadlineMs: fields.ttftDeadlineMs,
    sharedPrefix: fields.sharedPrefix ?? false,
    prefixKey: fields.prefixKey ?? null,
    cacheablePrefixTokens: fields.cacheablePrefixTokens ?? 0,
    selectU: fields.selectU ?? 0,
  };
}

// Piecewise-rate Poisson arrivals: `ratePerSec` normally, `burst.multiplier x` during burst window.
export function generateArrivals(rng, { ratePerSec, durationMs, burst = null }) {
  const times = [];
  let t = 0;
  for (let guard = 0; guard < 100000; guard++) {
    const inBurst = burst && t >= burst.startMs && t < burst.endMs;
    const rate = inBurst ? ratePerSec * burst.multiplier : ratePerSec;
    t += rng.expIntervalMs(rate);
    if (t >= durationMs) break;
    times.push(t);
  }
  return times;
}

// S1 / S4: Case-1-style 85/10/5 joint mix, optionally the 65/10/25 stress variant.
export function makeCase1Workload({
  seed = 42,
  ratePerSec = 6,
  durationMs = 20000,
  burst = { startMs: 8000, endMs: 11000, multiplier: 2 },
  mix = CASE1_MIX,
  deadlines = CASE1_DEADLINES_MS,
  ttftDeadlineMs = CASE1_TTFT_DEADLINE_MS,
  goodProb = 1,
  systemPrefix = null,
} = {}) {
  const rng = makeRng(seed);
  const arrivals = generateArrivals(rng, { ratePerSec, durationMs, burst });
  const shares = mix.classes.map((c) => c.share);
  const requests = arrivals.map((arrivalMs, i) => {
    const cls = mix.classes[pickWeighted(rng, shares)];
    let prefixKey = null;
    let cacheablePrefixTokens = 0;
    if (systemPrefix && rng.next() < (systemPrefix.share ?? 1)) {
      prefixKey = systemPrefix.keys[Math.floor(rng.next() * systemPrefix.keys.length)];
      cacheablePrefixTokens = systemPrefix.tokens;
    }
    const branches = [makeBranch(rng, cls.output, goodProb)];
    return baseRequest(`r-${String(i + 1).padStart(4, '0')}`, {
      klass: cls.klass,
      arrivalMs,
      promptTokens: cls.prompt,
      branches,
      deadlineMs: deadlines[cls.klass] ?? 15000,
      ttftDeadlineMs,
      prefixKey,
      cacheablePrefixTokens,
    });
  });
  return { name: `${mix.name}-workload`, mix: { name: mix.name, meanPrompt: mix.meanPrompt, meanOutput: mix.meanOutput, meanHeld: mix.meanHeld }, ratePerSec, durationMs, burst, requests };
}

// S2: best-of-N fan-out. One logical request has n branches sharing a prompt (the simulator's
// sharedPrefixWithinRequest switch decides whether they actually share prompt KV/prefill).
// Branch lengths are heavy-tailed; candidate quality is pre-drawn so policies stay paired.
export function makeFanoutWorkload({
  seed = 43,
  count = 12,
  ratePerSec = 1.2,
  promptTokens = 2000,
  branchCounts = [1, 4, 8, 16],
  deadlineMs = 15000,
  ttftDeadlineMs = 2500,
  goodProb = 0.9,
  branchShape = { scale: 80, alpha: 2, min: 8, max: 1000 },
} = {}) {
  const rng = makeRng(seed);
  const requests = [];
  let t = 0;
  for (let i = 0; i < count; i++) {
    t += rng.expIntervalMs(ratePerSec);
    const n = branchCounts[i % branchCounts.length];
    const branches = [];
    for (let b = 0; b < n; b++) {
      branches.push(makeBranch(rng, paretoBranchTokens(rng, branchShape), goodProb));
    }
    const selectU = rng.next();
    requests.push(
      baseRequest(`f-${String(i + 1).padStart(3, '0')}`, {
        klass: `fanout-${n}`,
        arrivalMs: t,
        promptTokens,
        branches,
        deadlineMs,
        ttftDeadlineMs,
        sharedPrefix: n > 1,
        selectU,
      }),
    );
  }
  return { name: 'fanout-workload', ratePerSec, promptTokens, branchShape, goodProb, requests };
}

// S3: mixed fan-out / deadlines / tenancy. 80% single-sample requests, 20% best-of-8.
// Tenant A has weight 2, tenant B weight 1; each tenant has its own 256-token cached system prefix.
export const S3_TENANT_WEIGHTS = { A: 2, B: 1 };

export function makeMixedFanoutWorkload({
  seed = 44,
  ratePerSec = 6,
  durationMs = 16000,
  burst = { startMs: 6000, endMs: 9000, multiplier: 2 },
  singleShare = 0.8,
  fanoutN = 8,
  goodProb = 0.9,
  branchShape = { scale: 80, alpha: 2, min: 8, max: 1000 },
  systemPrefixTokens = 256,
} = {}) {
  const rng = makeRng(seed);
  const arrivals = generateArrivals(rng, { ratePerSec, durationMs, burst });
  const requests = arrivals.map((arrivalMs, i) => {
    const tenant = i % 2 === 0 ? 'A' : 'B';
    // Balanced deterministic fan-out pattern: every k-th pair of arrivals (one A, one B) is a
    // best-of-N pair, so both tenants see the same 80/20 mix and fan-out arrives in small bursts.
    const pair = Math.floor(i / 2);
    const period = Math.max(1, Math.round(1 / (1 - singleShare)));
    const isFanout = singleShare < 1 && pair % period === period - 1;
    const n = isFanout ? fanoutN : 1;
    const promptTokens = isFanout ? 600 : 500;
    const branches = [];
    for (let b = 0; b < n; b++) {
      branches.push(makeBranch(rng, paretoBranchTokens(rng, branchShape), goodProb));
    }
    const selectU = rng.next();
    return baseRequest(`m-${String(i + 1).padStart(4, '0')}`, {
      klass: isFanout ? `fanout-${fanoutN}` : 'single',
      tenant,
      arrivalMs,
      promptTokens,
      branches,
      deadlineMs: isFanout ? 12000 : 6000,
      ttftDeadlineMs: 2000,
      sharedPrefix: isFanout,
      prefixKey: `sys-${tenant}`,
      cacheablePrefixTokens: systemPrefixTokens,
      selectU,
    });
  });
  return { name: 'mixed-fanout-workload', ratePerSec, durationMs, burst, singleShare, fanoutN, requests };
}
