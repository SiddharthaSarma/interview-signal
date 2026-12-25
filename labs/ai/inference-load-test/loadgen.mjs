#!/usr/bin/env node
/**
 * Deterministic open-loop / closed-loop toy load generator.
 *
 * This is a teaching instrument, not a benchmark harness. It models a single
 * FIFO worker whose service time is prompt prefill + one token per TPOT gap +
 * a small first-token and tail delivery cost. A single worker is deliberate:
 * batching, scheduling, KV memory, and engine internals are out of scope here.
 *
 * Definitions used throughout:
 *   offered arrival rate (open loop) = scheduled arrivals / scheduled arrival window.
 *     Arrivals are fixed in advance and do not wait for completions.
 *   concurrency (closed loop) = virtual users; each user sends its next request
 *     only after the previous response completes plus think time. The request
 *     rate is an outcome, not a control; there is no independent offered rate.
 *   TTFT = request arrival to first visible token: queue wait + prefill +
 *     first-token sampling/detokenization/buffering/delivery. Queueing is inside
 *     TTFT and is not added again.
 *   TPOT = average gap between user-visible tokens after the first.
 *   end-to-end = TTFT + (outputTokens - 1) * TPOT + tail.
 *   goodput = requests meeting both SLOs per observed wall-clock second.
 *
 * The simulated clock is deterministic milliseconds; the seeded PRNG is used
 * only for optional per-request service jitter (default 0). No real time, GPU,
 * network, or model is involved.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA_VERSION = 1;
export const GENERATOR_VERSION = '1.0.0';
export const NOTE =
  'Synthetic simulated output from a single-worker FIFO toy model; not a real benchmark, capacity estimate, or measurement of any engine or model.';

export const DEFAULTS = {
  prefillMsPerToken: 0.08, // 800 prompt tokens -> 64 ms; 6,000 -> 480 ms
  tpotMs: 25,
  firstTokenOverheadMs: 3, // sampling, detokenization, buffering, first-chunk delivery
  tailMs: 2, // final finish/usage chunk and delivery
  jitterMs: 0, // optional deterministic 0..jitterMs prefill jitter
  seed: 42,
  thinkMs: 0,
};

export const USAGE = `Deterministic open/closed-loop toy load generator

Usage:
  node loadgen.mjs --mode open   --trace <path> [--rate <req/s>] [--requests <n>]
  node loadgen.mjs --mode closed --trace <path> --concurrency <n> [--think-ms <ms>] [--requests <n>]
  node loadgen.mjs --help

Modes:
  open    Arrivals follow the trace arrivalOffsetMs values (trace-timed replay) unless
          --rate is given, which schedules arrivals every 1/rate seconds. Offered
          arrival rate is fixed in advance and is independent of completions.
  closed  --concurrency virtual users each send the next request only after the
          previous response completes plus --think-ms. The achieved request rate is
          an outcome of concurrency, think time, and latency; there is no independent
          offered arrival rate. Do not read concurrency as requests/s.

Definitions:
  offered arrival rate  Scheduled arrivals / scheduled arrival window for open-loop
                        mode. Arrivals are independent of completions.
  concurrency           Virtual users in closed-loop mode; achieved rate is an
                        outcome, not a control. Do not read concurrency as requests/s.

Options:
  --mode <open|closed>              required
  --trace <path>                    required; JSON fixture with requests + SLO
  --rate <req/s>                    open-loop fixed-rate offered arrival rate
  --concurrency <n>                 closed-loop virtual users (required for closed)
  --think-ms <ms>                   closed-loop think time between completion and next send (default 0)
  --requests <n>                    number of requests (default: trace length; trace-timed replay requires trace length)
  --seed <int>                      PRNG seed for optional jitter (default 42)
  --jitter-ms <ms>                  max deterministic prefill jitter per request (default 0)
  --prefill-ms-per-token <ms>       toy prefill cost (default 0.08)
  --tpot-ms <ms>                    toy TPOT per request (default 25)
  --first-token-overhead-ms <ms>    sampling/detok/buffering/delivery after prefill (default 3)
  --tail-ms <ms>                    final finish/usage chunk + delivery (default 2)
  --slo-ttft-ms <ms>                TTFT SLO (default from trace; else 2000)
  --slo-tpot-ms <ms>                TPOT SLO (default from trace; else 60)

TTFT boundary: arrival -> first visible token, including queue wait, prefill, and
post-prefill sampling/detokenization/buffering/delivery. First-token logits come
from prefill; no second forward pass is simulated. TPOT starts after the first
token. "Simulated" means synthetic; do not present this output as a real benchmark.
`;

const RECOGNIZED = new Set([
  'mode',
  'trace',
  'rate',
  'concurrency',
  'thinkMs',
  'requests',
  'seed',
  'jitterMs',
  'prefillMsPerToken',
  'tpotMs',
  'firstTokenOverheadMs',
  'tailMs',
  'sloTtftMs',
  'sloTpotMs',
  'help',
]);

const CLI_KEYS = {
  '--mode': 'mode',
  '--trace': 'trace',
  '--rate': 'rate',
  '--concurrency': 'concurrency',
  '--think-ms': 'thinkMs',
  '--requests': 'requests',
  '--seed': 'seed',
  '--jitter-ms': 'jitterMs',
  '--prefill-ms-per-token': 'prefillMsPerToken',
  '--tpot-ms': 'tpotMs',
  '--first-token-overhead-ms': 'firstTokenOverheadMs',
  '--tail-ms': 'tailMs',
  '--slo-ttft-ms': 'sloTtftMs',
  '--slo-tpot-ms': 'sloTpotMs',
  '--help': 'help',
};

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function requireFinite(value, name, { min = 0, integer = false, exclusiveMin = false } = {}) {
  if (!isFiniteNumber(value)) {
    throw new Error(`${name} must be a finite number`);
  }
  if (integer && !Number.isInteger(value)) {
    throw new Error(`${name} must be an integer`);
  }
  if (exclusiveMin ? value <= min : value < min) {
    throw new Error(`${name} must be ${exclusiveMin ? 'greater than' : 'at least'} ${min}`);
  }
  return value;
}

function round(value, digits = 6) {
  if (value === null || value === undefined) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Deterministic PRNG (mulberry32); used only for optional service jitter. */
export function createRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Nearest-rank percentile: rank = ceil(p/100 * n), 1-indexed. */
export function percentileNearestRank(values, p) {
  if (!Array.isArray(values)) throw new Error('values must be an array');
  if (!isFiniteNumber(p) || p < 0 || p > 100) throw new Error('percentile p must be in [0, 100]');
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index];
}

export function summarize(values) {
  if (values.length === 0) {
    return { count: 0, min: null, mean: null, p50: null, p95: null, p99: null, max: null };
  }
  const sum = values.reduce((acc, value) => acc + value, 0);
  return {
    count: values.length,
    min: Math.min(...values),
    mean: sum / values.length,
    p50: percentileNearestRank(values, 50),
    p95: percentileNearestRank(values, 95),
    p99: percentileNearestRank(values, 99),
    max: Math.max(...values),
  };
}

export function validateTrace(trace) {
  if (!trace || typeof trace !== 'object') throw new Error('trace must be a JSON object');
  if (!Array.isArray(trace.requests) || trace.requests.length === 0) {
    throw new Error('trace.requests must be a non-empty array');
  }
  const ids = new Set();
  trace.requests.forEach((request, index) => {
    const where = `trace.requests[${index}]`;
    if (!request || typeof request !== 'object') throw new Error(`${where} must be an object`);
    if (typeof request.id !== 'string' || request.id.length === 0) {
      throw new Error(`${where}.id must be a non-empty string`);
    }
    if (ids.has(request.id)) throw new Error(`duplicate request id "${request.id}"`);
    ids.add(request.id);
    requireFinite(request.arrivalOffsetMs, `${where}.arrivalOffsetMs`);
    requireFinite(request.promptTokens, `${where}.promptTokens`, { min: 0, integer: true, exclusiveMin: true });
    requireFinite(request.outputTokens, `${where}.outputTokens`, { min: 0, integer: true, exclusiveMin: true });
  });
  if (trace.arrivalWindowMs !== undefined) {
    requireFinite(trace.arrivalWindowMs, 'trace.arrivalWindowMs', { min: 0, exclusiveMin: true });
  }
  if (trace.slo !== undefined) {
    if (!trace.slo || typeof trace.slo !== 'object') throw new Error('trace.slo must be an object');
    requireFinite(trace.slo.ttftMs, 'trace.slo.ttftMs', { min: 0, exclusiveMin: true });
    requireFinite(trace.slo.tpotMs, 'trace.slo.tpotMs', { min: 0, exclusiveMin: true });
  }
  return trace;
}

export function loadTrace(path) {
  if (typeof path !== 'string' || path.length === 0) throw new Error('a trace path is required');
  const raw = readFileSync(path, 'utf8');
  let trace;
  try {
    trace = JSON.parse(raw);
  } catch (error) {
    throw new Error(`could not parse trace JSON at ${path}: ${error.message}`);
  }
  validateTrace(trace);
  return trace;
}

function buildRequests(trace, count) {
  const base = trace.requests;
  const requests = [];
  for (let index = 0; index < count; index += 1) {
    const source = base[index % base.length];
    const cycle = Math.floor(index / base.length);
    requests.push({
      id: cycle === 0 ? source.id : `${source.id}~${cycle + 1}`,
      promptTokens: source.promptTokens,
      outputTokens: source.outputTokens,
      sourceArrivalOffsetMs: cycle === 0 ? source.arrivalOffsetMs : null,
    });
  }
  return requests;
}

function makeStats(records, key) {
  const values = records.map((record) => record[key]).filter((value) => value !== null && value !== undefined);
  const summary = summarize(values);
  return {
    count: summary.count,
    mean: round(summary.mean, 3),
    p50: round(summary.p50, 3),
    p95: round(summary.p95, 3),
    p99: round(summary.p99, 3),
    max: round(summary.max, 3),
  };
}

/**
 * Run one simulated load scenario.
 *
 * Required: mode ("open" | "closed"), trace (validated trace object).
 * Open-loop: omit rate for trace-timed replay, or pass rate for fixed-rate arrivals.
 * Closed-loop: pass concurrency and optionally thinkMs.
 */
export function runLoadTest(options = {}) {
  const { trace, mode } = options;
  if (mode !== 'open' && mode !== 'closed') {
    throw new Error('mode must be "open" or "closed"');
  }
  validateTrace(trace);
  const traceName = options.traceName ?? trace.name ?? 'unnamed-trace';

  const count = options.requests ?? trace.requests.length;
  requireFinite(count, 'requests', { min: 0, integer: true, exclusiveMin: true });

  const rate = options.rate ?? null;
  const concurrency = options.concurrency ?? null;
  if (mode === 'open' && concurrency !== null) {
    throw new Error('--concurrency is a closed-loop control; use --rate for open-loop offered load');
  }
  if (mode === 'closed' && rate !== null) {
    throw new Error('--rate is an open-loop control; use --concurrency for a closed-loop population');
  }

  if (mode === 'closed') {
    requireFinite(concurrency, 'concurrency', { min: 0, integer: true, exclusiveMin: true });
  }
  if (rate !== null) {
    requireFinite(rate, 'rate', { min: 0, exclusiveMin: true });
  }

  const thinkMs = options.thinkMs ?? DEFAULTS.thinkMs;
  requireFinite(thinkMs, 'thinkMs');

  const engine = {
    prefillMsPerToken: options.prefillMsPerToken ?? DEFAULTS.prefillMsPerToken,
    tpotMs: options.tpotMs ?? DEFAULTS.tpotMs,
    firstTokenOverheadMs: options.firstTokenOverheadMs ?? DEFAULTS.firstTokenOverheadMs,
    tailMs: options.tailMs ?? DEFAULTS.tailMs,
    jitterMs: options.jitterMs ?? DEFAULTS.jitterMs,
    seed: options.seed ?? DEFAULTS.seed,
  };
  requireFinite(engine.prefillMsPerToken, 'prefillMsPerToken');
  requireFinite(engine.tpotMs, 'tpotMs');
  requireFinite(engine.firstTokenOverheadMs, 'firstTokenOverheadMs');
  requireFinite(engine.tailMs, 'tailMs');
  requireFinite(engine.jitterMs, 'jitterMs');
  requireFinite(engine.seed, 'seed', { integer: true });

  const sloTtftMs = options.sloTtftMs ?? trace.slo?.ttftMs ?? 2000;
  const sloTpotMs = options.sloTpotMs ?? trace.slo?.tpotMs ?? 60;
  requireFinite(sloTtftMs, 'sloTtftMs', { min: 0, exclusiveMin: true });
  requireFinite(sloTpotMs, 'sloTpotMs', { min: 0, exclusiveMin: true });

  const requests = buildRequests(trace, count);
  const rng = createRng(engine.seed);
  const jitters = requests.map(() =>
    engine.jitterMs > 0 ? Math.floor(rng() * (engine.jitterMs + 1)) : 0,
  );

  let serverAvailableMs = 0;
  const records = new Array(count);

  function serve(index, arrivalMs, userId = null) {
    const request = requests[index];
    const startMs = Math.max(arrivalMs, serverAvailableMs);
    const prefillMs = request.promptTokens * engine.prefillMsPerToken + jitters[index];
    const firstTokenAtMs = startMs + prefillMs + engine.firstTokenOverheadMs;
    const tpotMs = request.outputTokens > 1 ? engine.tpotMs : null;
    const decodeMs = request.outputTokens > 1 ? (request.outputTokens - 1) * engine.tpotMs : 0;
    const endMs = firstTokenAtMs + decodeMs + engine.tailMs;
    const ttftMs = firstTokenAtMs - arrivalMs;
    const record = {
      id: request.id,
      userId,
      promptTokens: request.promptTokens,
      outputTokens: request.outputTokens,
      arrivalMs,
      serviceStartMs: startMs,
      queueWaitMs: startMs - arrivalMs,
      prefillMs,
      ttftMs,
      tpotMs,
      endToEndMs: endMs - arrivalMs,
      endMs,
      inSlo: false,
    };
    record.inSlo = record.ttftMs <= sloTtftMs && (record.tpotMs === null || record.tpotMs <= sloTpotMs);
    serverAvailableMs = endMs;
    return record;
  }

  let arrivalSchedule;
  let arrivalWindowMs = null;
  let offeredArrivalRateReqPerSec = null;

  if (mode === 'open') {
    if (rate === null) {
      // Trace-timed replay: arrivals come from the fixture and are independent of completions.
      if (count !== trace.requests.length) {
        throw new Error(
          'trace-timed open-loop replay requires --requests to equal the trace length; pass --rate for a fixed-rate schedule',
        );
      }
      if (!isFiniteNumber(trace.arrivalWindowMs)) {
        throw new Error('trace.arrivalWindowMs is required for trace-timed open-loop replay');
      }
      const offsets = trace.requests.map((request) => request.arrivalOffsetMs);
      if (offsets[0] !== 0) {
        throw new Error('trace-timed replay expects the first arrivalOffsetMs to be 0');
      }
      for (let i = 1; i < offsets.length; i += 1) {
        if (offsets[i] < offsets[i - 1]) {
          throw new Error('trace-timed replay expects non-decreasing arrivalOffsetMs values');
        }
      }
      if (offsets[offsets.length - 1] > trace.arrivalWindowMs) {
        throw new Error('arrivalOffsetMs values must fall within trace.arrivalWindowMs');
      }
      arrivalSchedule = 'trace-timed';
      arrivalWindowMs = trace.arrivalWindowMs;
      const arrivals = offsets;
      const order = arrivals.map((_, index) => index).sort((a, b) => arrivals[a] - arrivals[b] || a - b);
      for (const index of order) {
        records[index] = serve(index, arrivals[index], null);
      }
    } else {
      arrivalSchedule = 'fixed-rate';
      arrivalWindowMs = (count * 1000) / rate;
      for (let index = 0; index < count; index += 1) {
        records[index] = serve(index, (index * 1000) / rate, null);
      }
    }
    offeredArrivalRateReqPerSec = round(count / (arrivalWindowMs / 1000), 6);
  } else {
    arrivalSchedule = 'closed-loop';
    const pending = Array.from({ length: concurrency }, () => []);
    for (let index = 0; index < count; index += 1) {
      pending[index % concurrency].push(index);
    }
    const nextArrivalMs = new Array(concurrency).fill(0);
    let processed = 0;
    while (processed < count) {
      let chosenUser = -1;
      for (let user = 0; user < concurrency; user += 1) {
        if (pending[user].length === 0) continue;
        if (
          chosenUser === -1 ||
          nextArrivalMs[user] < nextArrivalMs[chosenUser] ||
          (nextArrivalMs[user] === nextArrivalMs[chosenUser] && user < chosenUser)
        ) {
          chosenUser = user;
        }
      }
      if (chosenUser === -1) throw new Error('internal error: closed-loop scheduler found no pending request');
      const index = pending[chosenUser].shift();
      const record = serve(index, nextArrivalMs[chosenUser], chosenUser);
      records[index] = record;
      processed += 1;
      nextArrivalMs[chosenUser] = record.endMs + thinkMs;
    }
  }

  const minArrivalMs = Math.min(...records.map((record) => record.arrivalMs));
  const maxEndMs = Math.max(...records.map((record) => record.endMs));
  const observationWindowMs =
    mode === 'open' ? Math.max(arrivalWindowMs, maxEndMs - minArrivalMs) : maxEndMs - minArrivalMs;
  if (!(observationWindowMs > 0)) throw new Error('observation window must be positive');
  const windowSec = observationWindowMs / 1000;

  // Maximum requests that have arrived but not yet completed.
  const events = [];
  for (const record of records) {
    events.push({ timeMs: record.arrivalMs, delta: 1, phase: 1 });
    events.push({ timeMs: record.endMs, delta: -1, phase: 0 });
  }
  events.sort((a, b) => a.timeMs - b.timeMs || a.phase - b.phase);
  let inFlight = 0;
  let maxObservedInFlight = 0;
  for (const event of events) {
    inFlight += event.delta;
    if (inFlight > maxObservedInFlight) maxObservedInFlight = inFlight;
  }

  const completedRequests = records.length;
  const inSloRequests = records.filter((record) => record.inSlo).length;
  const totalOutputTokens = records.reduce((sum, record) => sum + record.outputTokens, 0);
  const inSloOutputTokens = records
    .filter((record) => record.inSlo)
    .reduce((sum, record) => sum + record.outputTokens, 0);
  const achievedRequestRateReqPerSec = round(completedRequests / windowSec, 6);
  const emergentRequestRateReqPerSec = mode === 'closed' ? round(completedRequests / windowSec, 6) : null;
  const achievedOverOffered =
    mode === 'open' ? round(achievedRequestRateReqPerSec / offeredArrivalRateReqPerSec, 6) : null;

  const metrics = {
    observationWindowMs,
    scheduledRequests: count,
    completedRequests,
    inSloRequests,
    failedRequests: 0,
    offeredArrivalRateReqPerSec,
    emergentRequestRateReqPerSec,
    achievedRequestRateReqPerSec,
    achievedOverOffered,
    sloAttainment: round(inSloRequests / completedRequests, 6),
    goodputReqPerSec: round(inSloRequests / windowSec, 6),
    goodputOutputTokensPerSec: round(inSloOutputTokens / windowSec, 3),
    throughputOutputTokensPerSec: round(totalOutputTokens / windowSec, 3),
    maxObservedInFlight,
    inFlightLimit: mode === 'closed' ? concurrency : null,
    queueWaitMs: makeStats(records, 'queueWaitMs'),
    ttftMs: makeStats(records, 'ttftMs'),
    tpotMs: makeStats(records, 'tpotMs'),
    endToEndMs: makeStats(records, 'endToEndMs'),
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    note: NOTE,
    run: {
      mode,
      arrivalSchedule,
      traceName,
      requestedRequests: count,
      arrivalWindowMs,
      concurrency: mode === 'closed' ? concurrency : null,
      thinkMs: mode === 'closed' ? thinkMs : null,
      seed: engine.seed,
      jitterMs: engine.jitterMs,
      engine: {
        model: 'single-worker-fifo-toy',
        prefillMsPerToken: engine.prefillMsPerToken,
        tpotMs: engine.tpotMs,
        firstTokenOverheadMs: engine.firstTokenOverheadMs,
        tailMs: engine.tailMs,
      },
      slo: { ttftMs: sloTtftMs, tpotMs: sloTpotMs },
    },
    requests: records,
    metrics,
  };
}

function parseNumberFlag(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${flag} expects a numeric value, got "${raw}"`);
  return value;
}

export function parseCliArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    let token = argv[index];
    let inlineValue;
    const equalsAt = token.indexOf('=');
    if (equalsAt !== -1) {
      inlineValue = token.slice(equalsAt + 1);
      token = token.slice(0, equalsAt);
    }
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    const key = CLI_KEYS[token];
    if (!key) throw new Error(`unknown option "${token}"; run --help`);
    if (key === 'mode' || key === 'trace') {
      const value = inlineValue ?? argv[++index];
      if (value === undefined || value.startsWith('--')) throw new Error(`${token} requires a value`);
      args[key] = value;
      continue;
    }
    let raw = inlineValue;
    if (raw === undefined) raw = argv[++index];
    if (raw === undefined || raw.startsWith('--')) throw new Error(`${token} requires a value`);
    args[key] = parseNumberFlag(token, raw);
  }
  for (const key of Object.keys(args)) {
    if (!RECOGNIZED.has(key)) throw new Error(`internal error: unrecognized option key ${key}`);
  }
  return args;
}

function main(argv) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (!args.mode) throw new Error('--mode is required; run --help');
  if (!args.trace) throw new Error('--trace is required; run --help');
  const trace = loadTrace(args.trace);
  const result = runLoadTest({
    trace,
    traceName: trace.name,
    mode: args.mode,
    rate: args.rate,
    concurrency: args.concurrency,
    thinkMs: args.thinkMs,
    requests: args.requests,
    seed: args.seed,
    jitterMs: args.jitterMs,
    prefillMsPerToken: args.prefillMsPerToken,
    tpotMs: args.tpotMs,
    firstTokenOverheadMs: args.firstTokenOverheadMs,
    tailMs: args.tailMs,
    sloTtftMs: args.sloTtftMs,
    sloTpotMs: args.sloTpotMs,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`loadgen: ${error.message}\n`);
    process.exitCode = 1;
  }
}
