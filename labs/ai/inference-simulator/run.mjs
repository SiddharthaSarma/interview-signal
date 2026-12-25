#!/usr/bin/env node
// LP-06 — CLI entry point for the inference measurement and scheduling simulator.
// SIMULATED/SYNTHETIC output only: not measured hardware evidence. See README.md.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAllScenarios, runScenario, EVIDENCE_LABEL, CASE1_ANCHORS } from './src/scenarios.mjs';
import { simulate } from './src/simulator.mjs';
import { summarizeRun } from './src/metrics.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASIC_FIXTURE = path.join(HERE, 'fixtures', 'golden', 'basic-trace.json');
const SCENARIO_IDS = ['S1', 'S2', 'S3', 'S4'];

function parseArgs(argv) {
  const args = { scenario: 'all', json: false, help: false, seed: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--json') args.json = true;
    else if (a === '--scenario' || a === '-s') args.scenario = argv[++i];
    else if (a.startsWith('--scenario=')) args.scenario = a.split('=')[1];
    else if (a === '--seed') args.seed = Number(argv[++i] ?? 0);
    else if (a.startsWith('--seed=')) args.seed = Number(a.split('=')[1]);
    else throw new Error(`unknown argument: ${a} (try --help)`);
  }
  if (!['all', 'basic', ...SCENARIO_IDS].includes(args.scenario)) {
    throw new Error(`unknown scenario "${args.scenario}" (expected all|S1|S2|S3|S4|basic)`);
  }
  if (!Number.isFinite(args.seed)) throw new Error('--seed must be a number');
  return args;
}

function help() {
  console.log(`LP-06 — inference measurement and scheduling simulator (SIMULATED data)

Usage:
  node labs/ai/inference-simulator/run.mjs --scenario all
  node labs/ai/inference-simulator/run.mjs --scenario S1|S2|S3|S4
  node labs/ai/inference-simulator/run.mjs --scenario basic
  node labs/ai/inference-simulator/run.mjs --scenario all --json
  node labs/ai/inference-simulator/run.mjs --scenario S1 --seed 7

Scenarios:
  S1  reservation policies (oracle/mean/p95/cap/incremental/quantile-incremental)
      on the Case-1 85/10/5 mix and a 65/10/25 stress variant
  S2  best-of-N fan-out: independent vs shared prefix, wait-all vs early exit
  S3  mixed fan-out fairness/deadlines: request-count vs branch-weighted vs EDF,
      shed-early admission, first-branch reservation
  S4  Case-1-style steady-state summary (TTFT/ITL/goodput/KV/cost)
  basic  hand-checkable golden trace (fixtures/golden/basic-trace.json)

Options:
  --scenario <id>   all | S1 | S2 | S3 | S4 | basic   (default: all)
  --json            print the full JSON result instead of tables
  --seed <n>        small deterministic seed offset for repeat trials (default: 0)
  --help            this message

All output is SIMULATED from synthetic workloads and an illustrative service-time model;
it is not measured hardware evidence. See README.md for assumptions and limits.`);
}

const pad = (s, w) => String(s).padEnd(w);
const padStart = (s, w) => String(s).padStart(w);
const f = (x, d = 1) => (x == null ? 'n/a' : Number(x).toFixed(d));

function table(columns, rows) {
  const header = columns.map((c) => pad(c.label, c.width)).join('  ');
  const sep = columns.map((c) => '-'.repeat(c.width)).join('  ');
  const lines = [header, sep];
  for (const row of rows) {
    lines.push(
      columns
        .map((c) => {
          const v = row[c.key];
          const s = c.align === 'right' ? padStart(v, c.width) : pad(v, c.width);
          return s;
        })
        .join('  '),
    );
  }
  return lines.join('\n');
}

function printS1(sc) {
  const rows = sc.variants.map((v) => {
    const m = v.metrics;
    return {
      variant: v.name,
      goodput: f(m.goodput, 4),
      succ: `${m.succeededRequests}/${m.offeredRequests}`,
      ttft: `${f(m.ttftMs.committed.p50)}/${f(m.ttftMs.committed.p95)}/${f(m.ttftMs.committed.p99)}`,
      itl: `${f(m.itlMs.p50)}/${f(m.itlMs.p95)}`,
      kv: `${m.kv.highWaterTokens} (${f(m.kv.highWaterPctOfPool, 1)}%)`,
      preempt: `${m.preemptions.count}/${m.preemptions.preemptedRequests}`,
      reservation: `${m.reservation.underReservedRequests} under; waste ${Math.round(m.reservation.reservedWasteTokens)}`,
      eng: f(m.work.engineSecondsPerSuccess),
    };
  });
  console.log(`\n${sc.title}`);
  console.log(sc.question);
  console.log(`Pool ${sc.config.common.kvPoolTokens} tokens (reduced illustrative); prefill budget ${sc.config.common.prefillTokensPerSec} tok/s; fixed prefill admission; mean/p95/cap reservations are per branch.`);
  console.log(`Offered requests: base ${sc.workloads.base.requests}, stress ${sc.workloads.stress.requests}; seed 101/111; 2.5 req/s with a 2x burst over 10-13 s; chat deadline 8 s, long-context/long-output 16 s, TTFT target 2 s.`);
  console.log(
    table(
      [
        { key: 'variant', label: 'variant', width: 32 },
        { key: 'goodput', label: 'goodput', width: 7 },
        { key: 'succ', label: 'succ/off', width: 9 },
        { key: 'ttft', label: 'TTFT p50/95/99 ms', width: 20 },
        { key: 'itl', label: 'ITL p50/95 ms', width: 12 },
        { key: 'kv', label: 'KV hi tok (%pool)', width: 17 },
        { key: 'preempt', label: 'preempt n/reqs', width: 13 },
        { key: 'reservation', label: 'reservation (over-reserved reqs; waste)', width: 36 },
        { key: 'eng', label: 'eng-s/succ', width: 10 },
      ],
      rows,
    ),
  );
  console.log(
    'Reading note: P1 mean is cheap and fast in the base mix (goodput 0.9877; 7/81 requests exceed their 1,205/6,405/1,605-token reservations), but in the 65/10/25 stress mix 19/62 requests under-run their reservation, KV high-water hits 100.0% (+3 tokens transient overflow) and preemption starts. P2/P3 reserve more, raise TTFT and cut goodput (stress 0.645 / 0.419). P4 keeps KV at its 88% watermark and pays for preemption/recompute: base goodput 0.926 vs oracle 0.975 (8 preemptions), stress 0.597 with 22 preemptions/20 timeouts and ITL p50 20.5 ms. P5 (under-calibrated 800-token p90 estimate + incremental growth) sits between P4 and P2 on preemptions (6) yet wins stress goodput (0.871). Base goodput differences are small: capacity, not the output estimator, binds there; the stress rows expose the KV difference. A 1-request base gap between mean (80/81) and oracle (79/81) is not a real win: check which requests missed TTFT.',
  );
}

function printS2(sc) {
  const rows = sc.variants.map((v) => {
    const m = v.metrics;
    return {
      variant: v.name,
      goodput: f(m.goodput, 4),
      succ: `${m.succeededRequests}/${m.offeredRequests}`,
      firstTtft: f(m.ttftMs.firstCandidate.p95),
      commTtft: f(m.ttftMs.committed.p95),
      total: `${f(m.totalLatencyMs.p50)}/${f(m.totalLatencyMs.p95)}`,
      prefill: m.work.prefillTokens,
      kv: `${m.kv.highWaterTokens} (${f(m.kv.highWaterPctOfPool, 1)}%)`,
      eng: f(m.work.engineSecondsPerSuccess),
      early: `${m.branches.earlyExitRequests} exits, ${m.branches.falseAcceptRequests} false accepts`,
    };
  });
  console.log(`\n${sc.title}`);
  console.log(sc.question);
  console.log(`Workload: ${sc.variants[0].metrics.offeredRequests} logical fan-out requests; pool ${sc.config.common.kvPoolTokens} tokens (generous illustrative pool).`);
  console.log(
    table(
      [
        { key: 'variant', label: 'variant', width: 24 },
        { key: 'goodput', label: 'goodput', width: 7 },
        { key: 'succ', label: 'succ/off', width: 9 },
        { key: 'firstTtft', label: '1st-cand TTFT p95', width: 17 },
        { key: 'commTtft', label: 'committed TTFT p95', width: 19 },
        { key: 'total', label: 'total p50/95 ms', width: 17 },
        { key: 'prefill', label: 'prefill tok', width: 11 },
        { key: 'kv', label: 'KV hi tok (%pool)', width: 19 },
        { key: 'eng', label: 'eng-s/succ', width: 10 },
        { key: 'early', label: 'early exit', width: 26 },
      ],
      rows,
    ),
  );
  console.log(
    'Reading note: shared-prefix cuts prefill tokens from 116,000 to 16,000 (7.25x for this n=1/4/8/16 mix) and KV high-water from 67,964 to 16,129 tokens; it does not cut per-branch decode. Independent fans suffer n x prefill and TTFT (p95 8.3 s), not just memory. Wait-all total latency is the slowest branch (+ verifier); early exit lowers total latency p50 (shared 2,437 -> 1,640 ms; independent 11,168 -> 4,684 ms) and cost per success (shared 0.92 -> 0.62 eng-s/success; independent 6.74 -> 4.22) but a false accept counts as failure and early rejection can discard a good candidate. Only 8 logical requests: treat this as a deterministic illustration, not a benchmark.',
  );
}

function printS3(sc) {
  const rows = sc.variants.map((v) => {
    const m = v.metrics;
    const w = m.fairness.waitMsByClass;
    const share = m.fairness.serviceShareByTenant;
    return {
      variant: v.name,
      goodput: f(m.goodput, 4),
      succ: `${m.succeededRequests}/${m.offeredRequests}`,
      to: m.timeouts,
      shed: m.shedEarly,
      share: `A ${f((share.A ?? 0) * 100, 0)}% / B ${f((share.B ?? 0) * 100, 0)}%`,
      wait: `single ${Math.round(w.single?.maxMs ?? 0)} / fanout ${Math.round(w['fanout-8']?.maxMs ?? 0)}`,
      starve: m.fairness.starvation.timedOutBeforeAdmission,
      kv: `${m.kv.highWaterTokens} (${f(m.kv.highWaterPctOfPool, 0)}%)`,
      preempt: m.preemptions.count,
      under: m.reservation.underReservedRequests,
      eng: f(m.work.engineSecondsPerSuccess),
    };
  });
  console.log(`\n${sc.title}`);
  console.log(sc.question);
  console.log(`Workload: ${sc.variants[0].metrics.offeredRequests} logical requests; pool ${sc.config.common.kvPoolTokens} tokens; tenant weights A=2, B=1; 256-token tenant-isolated prefix cache.`);
  console.log(
    table(
      [
        { key: 'variant', label: 'variant', width: 30 },
        { key: 'goodput', label: 'goodput', width: 7 },
        { key: 'succ', label: 'succ/off', width: 9 },
        { key: 'to', label: 'timeout', width: 7 },
        { key: 'shed', label: 'shed', width: 5 },
        { key: 'share', label: 'decode share', width: 15 },
        { key: 'wait', label: 'max wait ms by class', width: 30 },
        { key: 'starve', label: 'TO pre-admit', width: 12 },
        { key: 'kv', label: 'KV hi tok (%)', width: 14 },
        { key: 'preempt', label: 'preempt', width: 7 },
        { key: 'under', label: 'under-res', width: 9 },
        { key: 'eng', label: 'eng-s/succ', width: 10 },
      ],
      rows,
    ),
  );
  console.log(
    'Reading note: request-count FCFS counts an n=8 fan-out as one unit, so fan-out bursts crowd out singles and overall goodput collapses (0.23). Branch-weighted WFQ charges n branches / tenant weight to the virtual finish tag: tenant A (weight 2) gets ~72% of decode service (~2:1), singles recover (goodput 0.25 -> 0.50), overall goodput rises to 0.43, but fan-out hits the 12 s deadline before admission (11 pre-admission timeouts: the price of protecting singles at this overloaded burst). EDF gets the best overall goodput (0.61) by serving short-deadline singles first, at the cost of starving fan-out (goodput 0.09) and ignoring tenant weights (~53/47). Shed-early avoids deadline timeouts (30 early sheds), lifts goodput to 0.44 and cuts engine-s/success 0.315 -> 0.292. First-branch reservation admits fan-out on one branch’s promise: KV high-water jumps from 58% to 100.5% (10 transient overflow events, max 37 tokens, resolved by 10 preemption events on 7 requests), 35 requests exceed their reservation, fan-out goodput rises (0.15 -> 0.38), singles gain less than under branch-weighted (0.25 -> 0.42). All simulated; direction and invariants matter, not exact values.',
  );
}

function printS4(sc) {
  const v = sc.variants[0];
  const m = v.metrics;
  console.log(`\n${sc.title}`);
  console.log(sc.question);
  console.log(`Workload: ${m.offeredRequests} logical requests; 85/10/5 Case-1 mix; pool ${sc.config.common.kvPoolTokens} tokens (reduced illustrative); system prefix cache 256 tokens x 3 keys.`);
  console.log(`All values are SIMULATED (${EVIDENCE_LABEL}).`);
  const ttft = m.ttftMs;
  const kv = m.kv;
  const lines = [
    ['Goodput (completed within deadline & TTFT target)', `${f(m.goodput, 4)}  (${m.succeededRequests}/${m.offeredRequests} requests; ${f(m.goodputPerSec, 3)} /s)`],
    ['Failures', `timeouts ${m.timeouts} (${m.timeoutsBeforeAdmission} before admission), shed ${m.shedEarly}, capacity ${m.capacityRejected}; reasons ${JSON.stringify(m.failureReasons)}`],
    ['TTFT committed ms (p50/p95/p99)', `${f(ttft.committed.p50)} / ${f(ttft.committed.p95)} / ${f(ttft.committed.p99)} (n=${ttft.committed.count})`],
    ['TTFT first-candidate ms (p50/p95/p99)', `${f(ttft.firstCandidate.p50)} / ${f(ttft.firstCandidate.p95)} / ${f(ttft.firstCandidate.p99)} (n=${ttft.firstCandidate.count})`],
    ['ITL per branch ms (p50/p95/p99)', `${f(m.itlMs.p50)} / ${f(m.itlMs.p95)} / ${f(m.itlMs.p99)} (n=${m.itlMs.count})`],
    ['Total latency ms p50/p95 (completed)', `${f(m.totalLatencyMs.p50)} / ${f(m.totalLatencyMs.p95)}`],
    ['KV high-water', `${kv.highWaterTokens} tokens = ${f(kv.highWaterGB, 2)} GB aggregate = ${f(kv.highWaterGBPerGpu, 2)} GB/GPU-equiv (${f(kv.highWaterPctOfPool, 1)}% of ${kv.poolTokens}-token pool); time-avg ${kv.timeAvgTokens} tokens; cache ${kv.cacheTokens} tokens`],
    ['Reservation (P5)', `avg ${m.reservation.avgReservedTokens} tokens; ${m.reservation.underReservedRequests} requests over initial reservation; waste ${Math.round(m.reservation.reservedWasteTokens)} tokens; coverage ${m.reservation.coverage}`],
    ['Preemption', `${m.preemptions.count} events across ${m.preemptions.preemptedRequests} requests; recompute-token estimate ${m.preemptions.recomputeTokensEstimate}`],
    ['Work / cost', `prefill ${m.work.prefillTokens} tok, decode ${m.work.decodeTokens} tok, ${m.work.steps} steps, ${m.work.engineSeconds} engine-s; ${f(m.work.engineSecondsPerSuccess, 4)} engine-s/success; ${f(m.work.tokensPerSuccess, 1)} tokens/success; KV ${m.work.kvGBSeconds} GB-s`],
    ['Goodput by class', Object.entries(m.fairness.goodputByClass).map(([c, x]) => `${c}: goodput ${x.goodput}, timeouts ${x.timeouts}`).join('; ')],
    ['Wait by class (max ms)', Object.entries(m.fairness.waitMsByClass).map(([c, x]) => `${c}: ${x.maxMs}`).join('; ')],
  ];
  for (const [k, val] of lines) console.log(`  ${pad(k, 42)} ${val}`);
}

function runBasic(scenarioName) {
  const fixture = JSON.parse(fs.readFileSync(BASIC_FIXTURE, 'utf8'));
  const sim = simulate(fixture.requests, fixture.config);
  const metrics = summarizeRun(sim);
  if (scenarioName === 'json') return { basic: { fixture: 'fixtures/golden/basic-trace.json', config: fixture.config, requests: fixture.requests, metrics } };
  const m = metrics;
  console.log(`\nbasic — hand-checkable golden trace (${fixture.note ?? 'fixtures/golden/basic-trace.json'})`);
  console.log(`SIMULATED: ${EVIDENCE_LABEL}`);
  const recs = sim.records;
  console.log(
    table(
      [
        { key: 'id', label: 'request', width: 8 },
        { key: 'arrival', label: 'arrive', width: 7 },
        { key: 'admit', label: 'admit', width: 7 },
        { key: 'ttft', label: 'TTFT', width: 8 },
        { key: 'total', label: 'latency', width: 8 },
        { key: 'status', label: 'status', width: 9 },
      ],
      recs.map((r) => ({
        id: r.id,
        arrival: f(r.arrivalMs),
        admit: f(r.admittedAt),
        ttft: f(r.committedTtftMs),
        total: f(r.totalLatencyMs),
        status: r.status,
      })),
    ),
  );
  console.log(`KV high-water: ${m.kv.highWaterTokens} tokens; prefill ${m.work.prefillTokens} tok; decode ${m.work.decodeTokens} tok; goodput ${m.goodput}.`);
  return { basic: { metrics, recs } };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    help();
    return;
  }
  if (args.scenario === 'basic') {
    if (args.json) {
      console.log(JSON.stringify({ lab: 'LP-06', evidence: EVIDENCE_LABEL, ...runBasic('json') }, null, 2));
    } else {
      runBasic('basic');
    }
    return;
  }

  if (args.json) {
    let out;
    if (args.scenario === 'all') out = runAllScenarios({ seed: args.seed });
    else {
      const sc = runScenario(args.scenario, { seed: args.seed });
      for (const v of sc.variants) delete v.raw;
      out = { evidence: EVIDENCE_LABEL, generatedBy: 'labs/ai/inference-simulator/run.mjs', scenarios: { [sc.id]: sc } };
    }
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  console.log('LP-06 — inference measurement and scheduling simulator');
  console.log(`EVIDENCE: ${EVIDENCE_LABEL}`);
  console.log('Every metric below is simulated on synthetic workloads with a simulated ms clock; do not quote it as measured hardware throughput.');
  console.log(`Case-1 anchors used for units only: mean prompt ${CASE1_ANCHORS.meanPromptTokens}, mean output ${CASE1_ANCHORS.meanOutputTokens}, mean held ${CASE1_ANCHORS.meanHeldTokens} tokens; 320 KiB/token aggregate; 35 GB/GPU KV budget (${CASE1_ANCHORS.aggregatePoolTokens} tokens for a full replica). Scenario pools are reduced illustrative slices.`);

  const ids = args.scenario === 'all' ? SCENARIO_IDS : [args.scenario];
  for (const id of ids) {
    const sc = runScenario(id, { seed: args.seed });
    for (const v of sc.variants) delete v.raw;
    if (id === 'S1') printS1(sc);
    else if (id === 'S2') printS2(sc);
    else if (id === 'S3') printS3(sc);
    else if (id === 'S4') printS4(sc);
  }
  console.log('\nResidual limitations: illustrative service-time model, reduced pools/rates, no real kernels, cache eviction, retries, speculative decoding, or selector calibration. Use repeated seeds and invariants; validate any policy change with a real load test. See README.md.');
}

main();
