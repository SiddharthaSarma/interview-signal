// LP-06 — scenario definitions: S1 reservation under heavy tails, S2 best-of-N fan-out,
// S3 mixed fan-out fairness/deadlines, S4 Case-1-style steady state.
// All results are SIMULATED on synthetic workloads; see MODEL_ASSUMPTIONS and README.

import { simulate } from './simulator.mjs';
import { summarizeRun, goldenDigest } from './metrics.mjs';
import {
  CASE1_MIX,
  CASE1_STRESS_MIX,
  CASE1_DEADLINES_MS,
  CASE1_TTFT_DEADLINE_MS,
  SYSTEM_PREFIX,
  S3_TENANT_WEIGHTS,
  makeCase1Workload,
  makeFanoutWorkload,
  makeMixedFanoutWorkload,
} from './workload.mjs';

export const EVIDENCE_LABEL =
  'SIMULATED — synthetic workloads + illustrative service-time model; not measured hardware evidence';

// Case 1 anchor constants (content/ai-inference-system-design.md), for units and consistency checks.
export const CASE1_ANCHORS = {
  meanPromptTokens: 1340,
  meanOutputTokens: 405,
  meanHeldTokens: 1542.5,
  p95OutputTokens: 1000,
  tokenBytesAggregate: 327680, // 320 KiB across TP=4
  tokenBytesPerGpu: 81920, // 80 KiB per GPU
  perGpuKvBudgetGB: 35,
  aggregateKvBudgetGB: 140,
  aggregatePoolTokens: Math.floor(35e9 / 81920), // 427,246 logical tokens for the full replica
  aggregatePoolGB: 140,
};

export const MODEL_ASSUMPTIONS = {
  label: EVIDENCE_LABEL,
  clock: 'integer/float simulated milliseconds; no wall-clock timing in assertions',
  kv: {
    unit: 'aggregate logical KV tokens at 320 KiB/token (4 x 80 KiB/GPU at TP=4); GB are decimal GB',
    case1FullReplicaPoolTokens: CASE1_ANCHORS.aggregatePoolTokens,
    case1FullReplicaPoolGB: CASE1_ANCHORS.aggregateKvBudgetGB,
    reducedCapacity:
      'S1: 34,000 tokens (11.14 GB aggregate, 2.79 GB/GPU-equiv ≈ 8% of one Case-1 GPU KV budget); S2: 120,000 tokens (39.3 GB aggregate, 9.8 GB/GPU-equiv ≈ 28%) to isolate fan-out; S3: 8,000 tokens (2.62 GB aggregate, 0.66 GB/GPU-equiv ≈ 1.9%) as a tight tenant slice; S4: 48,000 tokens (15.7 GB aggregate, 3.9 GB/GPU-equiv ≈ 11%). All are illustrative reduced capacities, NOT the Case-1 replica.',
  },
  serviceTime:
    'stepMs = decodeBaseMs(4) + decodePerBranchMs(0.06) * decodingBranches + (1000/prefillTokensPerSec) * prefillTokensPlanned; prefillTokensPerSec is a fixed compute budget, not measured kernels (simulated ITL is bimodal: decode-only steps ~4-6 ms, prefill-carrying steps ~20 ms)',
  prefill: 'chunked prefill, oldest prefill unit first: up to prefillChunkTokens(128) tokens per step at prefillTokensPerSec=8040, so a long prompt (6,000 tokens) needs ~47 steps and blocks later prefills; continuous batching; first token piggybacks on the prefill-completing step',
  reservation:
    'static policies (oracle/mean/p95/cap) reserve prompt KV + per-branch output KV at admission and admission checks outstanding reservations; incremental policies (P4/P5) reserve only a floor, admit while actual KV + immediate footprint stays under highWatermark(0.88), and preempt at the watermark down to lowWatermark(0.72); any policy preempts on hard pool overflow; preempted requests lose progress, re-queue, and recompute. P5 reserves an under-calibrated p90 estimate of 800 output tokens/branch (true p90 = 1,000) plus incremental growth to a 2,000 cap.',
  fanout:
    'shared-prefix fans prefill the prompt once and hold one prompt KV copy plus per-branch output KV; independent fans prefill and hold the prompt per branch (branch prompts are prefilled FIFO one branch at a time within the shared budget); wait-all keeps all branches to selection; early exit verifies each finished branch and frees rejected branch KV; candidate quality and verifier draws are pre-drawn per branch so policy comparisons stay paired',
  quality:
    'fan-out scenarios draw candidate quality (good with goodProb=0.9) and a verifier draw per branch; selectorAccuracy=0.9, falseAcceptRate=0.02; a false accept counts as failure for goodput. S1/S4 use goodProb=1 and selectorAccuracy=1 so goodput isolates scheduling and timeouts',
  deadlines:
    'S1/S4 Case-1-style mix: chat total deadline 8,000 ms, long-context/long-output 16,000 ms, TTFT target 2,000 ms (lab-assumed SLO cutoffs derived from Case-1 notes, not measured SLOs); S2: 18,000 ms total / 2,500 ms TTFT; S3: single 6,000 ms, best-of-8 12,000 ms, TTFT 2,000 ms',
  excluded:
    'no kernel/network/CPU overhead, no attention FLOPs, no cache contention or eviction, no retries, no speculative decoding, no beam/tree dedupe, no real tokenizer; ITL and step times are model outputs, not hardware evidence',
};

const S1_COMMON = {
  kvPoolTokens: 34000,
  prefillTokensPerSec: 8040,
  p90EstimateOutputTokens: 800,
  admissionOrder: 'fcfs',
  fanoutReservation: 'all-branches',
  earlyExit: false,
  sharedPrefixWithinRequest: true,
  selectorAccuracy: 1,
  falseAcceptRate: 0,
  tenantWeights: {},
};

const S1_POLICIES = [
  { label: 'P0-oracle', reservationPolicy: 'oracle' },
  { label: 'P1-mean', reservationPolicy: 'mean' },
  { label: 'P2-p95', reservationPolicy: 'p95' },
  { label: 'P3-cap', reservationPolicy: 'cap' },
  { label: 'P4-incremental', reservationPolicy: 'incremental' },
  { label: 'P5-quantile-incremental', reservationPolicy: 'quantile-incremental' },
];

const S2_COMMON = {
  kvPoolTokens: 120000,
  prefillTokensPerSec: 8040,
  maxPrefillingUnits: 16,
  reservationPolicy: 'incremental',
  admissionOrder: 'fcfs',
  fanoutReservation: 'all-branches',
  earlyExit: false,
  sharedPrefixWithinRequest: true,
  selectorAccuracy: 0.9,
  falseAcceptRate: 0.02,
  maxBatchBranches: 128,
  verifierMs: 40,
  tenantWeights: {},
};

const S2_VARIANTS = [
  { label: 'independent-wait-all', sharedPrefixWithinRequest: false, earlyExit: false },
  { label: 'independent-early-exit', sharedPrefixWithinRequest: false, earlyExit: true },
  { label: 'shared-wait-all', sharedPrefixWithinRequest: true, earlyExit: false },
  { label: 'shared-early-exit', sharedPrefixWithinRequest: true, earlyExit: true },
];

const S3_COMMON = {
  kvPoolTokens: 8000,
  prefillTokensPerSec: 8040,
  reservationPolicy: 'mean',
  admissionOrder: 'fcfs',
  fanoutReservation: 'all-branches',
  earlyExit: false,
  sharedPrefixWithinRequest: true,
  selectorAccuracy: 0.9,
  falseAcceptRate: 0.02,
  maxBatchBranches: 96,
  verifierMs: 40,
  highWatermark: 0.85,
  lowWatermark: 0.7,
  tenantWeights: S3_TENANT_WEIGHTS,
};

const S3_VARIANTS = [
  { label: 'request-count', admissionOrder: 'fcfs', fanoutReservation: 'all-branches', shedEarly: false },
  { label: 'branch-weighted', admissionOrder: 'weighted', fanoutReservation: 'all-branches', shedEarly: false },
  { label: 'branch-weighted-shed-early', admissionOrder: 'weighted', fanoutReservation: 'all-branches', shedEarly: true },
  { label: 'edf', admissionOrder: 'edf', fanoutReservation: 'all-branches', shedEarly: false },
  { label: 'request-count-first-branch', admissionOrder: 'fcfs', fanoutReservation: 'first-branch', shedEarly: false },
];

const S4_COMMON = {
  kvPoolTokens: 48000,
  prefillTokensPerSec: 8040,
  p90EstimateOutputTokens: 800,
  reservationPolicy: 'quantile-incremental',
  admissionOrder: 'fcfs',
  fanoutReservation: 'all-branches',
  earlyExit: false,
  sharedPrefixWithinRequest: true,
  selectorAccuracy: 1,
  falseAcceptRate: 0,
  tenantWeights: {},
};

function scenarioMeta() {
  return {
    lab: 'LP-06 — inference measurement and scheduling simulator',
    evidence: EVIDENCE_LABEL,
    note: 'Every number below is simulated/synthetic, generated deterministically from fixed seeds and a simulated ms clock. It is not measured hardware evidence and must not be quoted as a production benchmark.',
    model: MODEL_ASSUMPTIONS,
    case1Anchors: CASE1_ANCHORS,
  };
}

function runVariant(requests, common, overrides, label) {
  const cfg = { ...common, ...overrides, scenarioLabel: label };
  const sim = simulate(requests, cfg);
  return { name: label, overrides, metrics: summarizeRun(sim), raw: sim };
}

export function runScenario(id, options = {}) {
  const seed = options.seed ?? 0;
  if (id === 'S1') {
    const baseWorkload = makeCase1Workload({
      seed: 101 + seed,
      ratePerSec: 2.5,
      durationMs: 24000,
      burst: { startMs: 10000, endMs: 13000, multiplier: 2 },
      mix: CASE1_MIX,
      deadlines: CASE1_DEADLINES_MS,
      ttftDeadlineMs: CASE1_TTFT_DEADLINE_MS,
    });
    const stressWorkload = makeCase1Workload({
      seed: 111 + seed,
      ratePerSec: 2.5,
      durationMs: 24000,
      burst: { startMs: 10000, endMs: 13000, multiplier: 2 },
      mix: CASE1_STRESS_MIX,
      deadlines: CASE1_DEADLINES_MS,
      ttftDeadlineMs: CASE1_TTFT_DEADLINE_MS,
    });
    const variants = [];
    for (const [wk, workload] of [['base', baseWorkload], ['stress', stressWorkload]]) {
      for (const policy of S1_POLICIES) {
        variants.push(
          runVariant(workload.requests, S1_COMMON, { reservationPolicy: policy.reservationPolicy }, `${wk}/${policy.label}`),
        );
      }
    }
    return {
      id: 'S1',
      title: 'S1 — Unknown-output reservation under heavy-tailed arrivals',
      question:
        'With fixed prefill compute and a reduced illustrative KV pool, how do mean/p95/cap/incremental+watermark reservations differ on TTFT, ITL, goodput, KV high-water and preemption? Base = Case-1 85/10/5 joint mix; stress = 65/10/25 variant.',
      config: {
        common: S1_COMMON,
        workloads: {
          base: { seed: 101 + seed, mix: 'Case-1 85/10/5', means: { prompt: 1340, output: 405, held: 1542.5 }, ratePerSec: 2.5, durationMs: 24000, burst: '2x over 10-13 s' },
          stress: { seed: 111 + seed, mix: '65/10/25 stress variant', means: { prompt: 1420, output: 545, held: 1692.5 }, ratePerSec: 2.5, durationMs: 24000, burst: '2x over 10-13 s' },
        },
        policyReservations: {
          oracle: 'prompt + true output per branch',
          mean: 'prompt + 405 per branch',
          p95: 'prompt + 1,000 per branch',
          cap: 'prompt + 2,000 per branch',
          incremental: 'prompt + 64 per branch, grows with actual, preempts at watermark',
          'quantile-incremental': 'prompt + 800 per branch (under-calibrated p90 estimate), grows with actual to the 2,000 cap, preempts at watermark',
        },
      },
      workloads: { base: { requests: baseWorkload.requests.length }, stress: { requests: stressWorkload.requests.length } },
      variants,
    };
  }

  if (id === 'S2') {
    const workload = makeFanoutWorkload({
      seed: 202 + seed,
      count: 8,
      ratePerSec: 1.5,
      promptTokens: 2000,
      branchCounts: [1, 4, 8, 16],
      deadlineMs: 18000,
      ttftDeadlineMs: 2500,
      goodProb: 0.9,
    });
    const variants = S2_VARIANTS.map((v) =>
      runVariant(workload.requests, S2_COMMON, v, v.label),
    );
    return {
      id: 'S2',
      title: 'S2 — Best-of-N: shared prefix vs independent branches, wait-all vs early exit',
      question:
        'A 2,000-token prompt fans out to n in {1,4,8,16} branches with heavy-tailed branch lengths. Compare independent vs shared-prefix prefill/KV and wait-all vs early-exit selection on latency, goodput, prefill tokens and cost per success.',
      config: {
        common: S2_COMMON,
        workload: {
          seed: 202 + seed,
          count: 8,
          promptTokens: 2000,
          branchCounts: [1, 4, 8, 16],
          branchShape: 'Pareto(scale=80, alpha=2), clamped [8, 1000] tokens',
          goodProb: 0.9,
          selectorAccuracy: 0.9,
          falseAcceptRate: 0.02,
          deadlineMs: 18000,
          ttftDeadlineMs: 2500,
          ratePerSec: 1.5,
        },
        poolNote: '120,000-token illustrative pool (39.3 GB aggregate, 9.8 GB/GPU-equiv) sized to hold independent n=16 fans plus other work so fan-out effects dominate admission limits.',
      },
      variants,
    };
  }

  if (id === 'S3') {
    const workload = makeMixedFanoutWorkload({
      seed: 303 + seed,
      ratePerSec: 10,
      durationMs: 14000,
      burst: { startMs: 4000, endMs: 8000, multiplier: 2.5 },
      singleShare: 0.8,
      fanoutN: 8,
      goodProb: 0.9,
      branchShape: { scale: 50, alpha: 2, min: 8, max: 500 },
    });
    const variants = S3_VARIANTS.map((v) => runVariant(workload.requests, S3_COMMON, v, v.label));
    return {
      id: 'S3',
      title: 'S3 — Mixed fan-out, deadlines, and fairness across tenants',
      question:
        '80% single-sample (6 s deadline) + 20% best-of-8 (12 s deadline), tenants A (weight 2) and B (weight 1), bursty arrivals, tight 8,000-token pool. Compare request-count FCFS, branch-weighted WFQ, EDF, shed-early admission, and first-branch reservation.',
      config: {
        common: S3_COMMON,
        workload: {
          seed: 303 + seed,
          ratePerSec: 10,
          durationMs: 14000,
          burst: '2.5x over 4-8 s',
          singleShare: 0.8,
          fanoutN: 8,
          tenantWeights: S3_TENANT_WEIGHTS,
          fanoutPattern: 'balanced deterministic 80/20: every 5th A/B arrival pair is a best-of-8 pair',
          systemPrefix: '256-token tenant-isolated prefix cache (sys-A / sys-B)',
          promptTokens: 'single 500, fan-out 600 (includes the 256-token prefix)',
          branchShape: 'Pareto(scale=50, alpha=2), clamped [8, 500] tokens',
          deadlines: 'single 6,000 ms; fan-out 12,000 ms; TTFT target 2,000 ms',
        },
        poolNote: '8,000-token illustrative tenant slice (2.62 GB aggregate, 0.66 GB/GPU-equiv, ~1.9% of the Case-1 35 GB per-GPU budget) so KV, admission, and fairness interact under the burst. Reservation policy is mean (prompt KV excluding the cached prefix + 405/branch); first-branch reserves prompt KV + 405 once for the whole fan-out.',
      },
      variants,
    };
  }

  if (id === 'S4') {
    const workload = makeCase1Workload({
      seed: 404 + seed,
      ratePerSec: 4,
      durationMs: 24000,
      burst: { startMs: 9000, endMs: 11000, multiplier: 2 },
      mix: CASE1_MIX,
      deadlines: CASE1_DEADLINES_MS,
      ttftDeadlineMs: CASE1_TTFT_DEADLINE_MS,
      systemPrefix: { ...SYSTEM_PREFIX, share: 1 },
    });
    const variant = runVariant(
      workload.requests,
      S4_COMMON,
      { scenarioLabel: 'steady-state' },
      'steady-state-P5-quantile-incremental',
    );
    return {
      id: 'S4',
      title: 'S4 — Case-1-style mix steady state: TTFT/ITL/goodput/KV/cost summary',
      question:
        'Run the Case-1 85/10/5 joint mix at 4 req/s with a 2x burst and an illustrative reduced 48,000-token pool, using P5 (under-calibrated 800-token p90 estimate + incremental growth to the 2,000 cap + watermark preemption), a 256-token cached system prefix, and goodput isolated to scheduling/timeouts. Summarize TTFT, ITL, timeout-inclusive goodput, KV high-water and cost per success.',
      config: {
        common: S4_COMMON,
        workload: {
          seed: 404 + seed,
          mix: 'Case-1 85/10/5',
          means: { prompt: 1340, output: 405, held: 1542.5 },
          ratePerSec: 4,
          durationMs: 24000,
          burst: '2x over 9-11 s',
          systemPrefix: '256-token prefix cached per sys-a/sys-b/sys-c key',
          deadlines: CASE1_DEADLINES_MS,
          ttftDeadlineMs: CASE1_TTFT_DEADLINE_MS,
        },
        reducedCapacityNote:
          '48,000-token aggregate pool = 15.7 GB aggregate / 3.9 GB per-GPU-equivalent, about 11% of Case 1’s 35 GB per-GPU KV budget; arrival rate 4 req/s is a scaled-down offered load, not Case 1’s 13.2 req/s. All results remain simulated.',
      },
      variants: [variant],
    };
  }

  throw new Error(`LP-06: unknown scenario "${id}"`);
}

export function runAllScenarios(options = {}) {
  const meta = scenarioMeta();
  const scenarios = {};
  for (const id of ['S1', 'S2', 'S3', 'S4']) {
    const sc = runScenario(id, options);
    // Strip raw simulation state from the public result; tests can call simulate() directly.
    for (const v of sc.variants) delete v.raw;
    scenarios[id] = sc;
  }
  return { ...meta, generatedBy: 'labs/ai/inference-simulator/run.mjs', scenarios };
}

export { goldenDigest };
