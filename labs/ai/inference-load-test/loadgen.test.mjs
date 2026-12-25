import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULTS,
  GENERATOR_VERSION,
  SCHEMA_VERSION,
  createRng,
  loadTrace,
  parseCliArgs,
  percentileNearestRank,
  runLoadTest,
  summarize,
  validateTrace,
} from './loadgen.mjs';
import {
  DEFAULT_TRACE_PATH,
  EXPECTED_OUTPUT_PATH,
  SAMPLE_OUTPUT_SCHEMA_VERSION,
  buildSampleSuite,
  readExpectedSampleOutput,
} from './sample-suite.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOADGEN = resolve(HERE, 'loadgen.mjs');
const trace = loadTrace(DEFAULT_TRACE_PATH);

const openTrace = (overrides = {}) => runLoadTest({ trace, mode: 'open', ...overrides });
const openRate = (rate, overrides = {}) => openTrace({ rate, ...overrides });
const closedLoop = (concurrency, overrides = {}) =>
  runLoadTest({ trace, mode: 'closed', concurrency, thinkMs: 0, ...overrides });

test('fixture is a valid illustrative trace with a trace-timed offered rate of 0.1 req/s', () => {
  assert.equal(trace.name, 'sample-mixed-chat-trace');
  assert.equal(trace.arrivalWindowMs, 120000);
  assert.equal(trace.slo.ttftMs, 2000);
  assert.equal(trace.slo.tpotMs, 60);
  assert.equal(trace.requests.length, 12);
  assert.equal(trace.requests[0].arrivalOffsetMs, 0);
  assert.equal(trace.requests.at(-1).arrivalOffsetMs, 110000);
  assert.equal(trace.requests.filter((request) => request.promptTokens === 6000).length, 1);
  assert.equal(trace.requests.filter((request) => request.promptTokens === 1200).length, 1);
  assert.equal(trace.requests.length / (trace.arrivalWindowMs / 1000), 0.1);
});

test('nearest-rank percentiles and summary statistics match the documented method', () => {
  const values = [10, 20, 30, 40];
  assert.equal(percentileNearestRank(values, 0), 10);
  assert.equal(percentileNearestRank(values, 50), 20);
  assert.equal(percentileNearestRank(values, 95), 40);
  assert.equal(percentileNearestRank(values, 99), 40);
  assert.equal(percentileNearestRank(values, 100), 40);
  assert.equal(percentileNearestRank([], 95), null);
  assert.throws(() => percentileNearestRank([1], 101), /in \[0, 100\]/);
  assert.deepEqual(summarize([5, 1, 3]), {
    count: 3,
    min: 1,
    mean: 3,
    p50: 3,
    p95: 5,
    p99: 5,
    max: 5,
  });
  assert.deepEqual(summarize([]), {
    count: 0,
    min: null,
    mean: null,
    p50: null,
    p95: null,
    p99: null,
    max: null,
  });
});

test('trace-timed open loop schedules arrivals in advance and counts queue time once in TTFT', () => {
  const result = openTrace();
  assert.equal(result.schemaVersion, SCHEMA_VERSION);
  assert.match(result.note, /Synthetic simulated output/);
  assert.equal(result.run.arrivalSchedule, 'trace-timed');
  assert.equal(result.run.arrivalWindowMs, 120000);
  assert.deepEqual(
    result.requests.map((request) => request.arrivalMs),
    trace.requests.map((request) => request.arrivalOffsetMs),
  );
  assert.equal(result.metrics.offeredArrivalRateReqPerSec, 0.1);
  assert.equal(result.metrics.achievedRequestRateReqPerSec, 0.089993);
  assert.ok(result.metrics.achievedRequestRateReqPerSec < result.metrics.offeredArrivalRateReqPerSec);
  assert.equal(result.metrics.achievedOverOffered, 0.89993);

  // Hand-check the first request and the first queued request.
  const first = result.requests[0];
  assert.equal(first.arrivalMs, 0);
  assert.equal(first.serviceStartMs, 0);
  assert.equal(first.queueWaitMs, 0);
  assert.equal(first.prefillMs, 64);
  assert.equal(first.ttftMs, 67);
  assert.equal(first.tpotMs, 25);
  assert.equal(first.endToEndMs, 7544);
  const firstQueued = result.requests[4]; // r05 arrives at 40 s while r04 runs until 55.46 s
  assert.equal(firstQueued.arrivalMs, 40000);
  assert.equal(firstQueued.serviceStartMs, 55460);
  assert.equal(firstQueued.queueWaitMs, 15460);
  assert.equal(firstQueued.ttftMs, 15527);
  assert.equal(firstQueued.endToEndMs, 15527 + 299 * 25 + 2);

  // TTFT includes queueing exactly once; end-to-end adds remaining decode plus tail.
  for (const record of result.requests) {
    assert.equal(record.ttftMs, record.queueWaitMs + record.prefillMs + DEFAULTS.firstTokenOverheadMs);
    assert.equal(record.endToEndMs, record.ttftMs + (record.outputTokens - 1) * record.tpotMs + DEFAULTS.tailMs);
    assert.equal(record.endMs, record.arrivalMs + record.endToEndMs);
  }

  assert.equal(result.metrics.completedRequests, 12);
  assert.equal(result.metrics.inSloRequests, 4);
  assert.equal(result.metrics.sloAttainment, 0.333333);
  assert.equal(result.metrics.goodputReqPerSec, 0.029998);
  assert.equal(result.metrics.ttftMs.p50, 13071);
  assert.equal(result.metrics.ttftMs.p95, 25691);
  assert.equal(result.metrics.tpotMs.p95, 25);
  assert.equal(result.metrics.observationWindowMs, 133344);
  assert.equal(result.metrics.maxObservedInFlight, 4);
});

test('open-loop offered rate stays fixed while achieved rate and goodput fall under overload', () => {
  const overloaded = openRate(0.2);
  assert.equal(overloaded.run.arrivalSchedule, 'fixed-rate');
  assert.equal(overloaded.run.arrivalWindowMs, 60000);
  assert.deepEqual(
    overloaded.requests.map((request) => request.arrivalMs),
    [0, 5000, 10000, 15000, 20000, 25000, 30000, 35000, 40000, 45000, 50000, 55000],
  );
  assert.equal(overloaded.metrics.offeredArrivalRateReqPerSec, 0.2);
  assert.equal(overloaded.metrics.achievedRequestRateReqPerSec, 0.095256);
  assert.equal(overloaded.metrics.achievedOverOffered, 0.47628);
  assert.equal(overloaded.metrics.inSloRequests, 1);
  assert.equal(overloaded.metrics.goodputReqPerSec, 0.007938);
  assert.equal(overloaded.metrics.ttftMs.p50, 30703);
  assert.equal(overloaded.metrics.ttftMs.p95, 63499);
  assert.equal(overloaded.metrics.maxObservedInFlight, 8);
  assert.ok(overloaded.metrics.achievedRequestRateReqPerSec < overloaded.metrics.offeredArrivalRateReqPerSec);

  const under = openRate(0.05);
  assert.deepEqual(
    under.requests.map((request) => request.arrivalMs),
    [0, 20000, 40000, 60000, 80000, 100000, 120000, 140000, 160000, 180000, 200000, 220000],
  );
  assert.equal(under.metrics.offeredArrivalRateReqPerSec, 0.05);
  assert.equal(under.metrics.achievedRequestRateReqPerSec, 0.05);
  assert.equal(under.metrics.achievedOverOffered, 1);
  assert.equal(under.metrics.inSloRequests, 10);
  assert.equal(under.metrics.goodputReqPerSec, 0.041667);
  assert.equal(under.metrics.throughputOutputTokensPerSec, 20.833);
  assert.equal(under.metrics.goodputOutputTokensPerSec, 18.333);
  assert.equal(under.metrics.sloAttainment, 0.833333);
  assert.equal(under.metrics.ttftMs.p50, 67);
  assert.equal(under.metrics.ttftMs.p95, 5527);
  assert.equal(under.metrics.observationWindowMs, 240000);
  // r05 and r08 are the two requests that queue beyond the 2 s TTFT SLO.
  assert.deepEqual(
    under.requests.filter((request) => !request.inSlo).map((request) => request.id),
    ['r05', 'r08'],
  );
});

test('closed-loop concurrency is a population control, not an offered arrival rate', () => {
  const closed = closedLoop(2);
  assert.equal(closed.run.arrivalSchedule, 'closed-loop');
  assert.equal(closed.run.concurrency, 2);
  assert.equal(closed.metrics.offeredArrivalRateReqPerSec, null);
  assert.equal(closed.metrics.emergentRequestRateReqPerSec, 0.095256);
  assert.equal(closed.metrics.achievedRequestRateReqPerSec, 0.095256);
  assert.equal(closed.metrics.achievedOverOffered, null);
  assert.equal(closed.metrics.maxObservedInFlight, 2);
  assert.equal(closed.metrics.inFlightLimit, 2);
  assert.equal(closed.metrics.inSloRequests, 1);
  assert.equal(closed.metrics.goodputReqPerSec, 0.007938);
  assert.equal(closed.metrics.ttftMs.p50, 7611);
  assert.equal(closed.metrics.ttftMs.p95, 25527);
  assert.equal(closed.metrics.observationWindowMs, 125976);

  // Two virtual users do not mean two requests/s: the emergent rate is ~capacity.
  const openAtSameNominal = openRate(0.2);
  assert.equal(openAtSameNominal.metrics.offeredArrivalRateReqPerSec, 0.2);
  assert.ok(closed.metrics.emergentRequestRateReqPerSec < openAtSameNominal.metrics.offeredArrivalRateReqPerSec);
  assert.equal(closed.metrics.emergentRequestRateReqPerSec, openAtSameNominal.metrics.achievedRequestRateReqPerSec);

  // Each user waits for its own previous response, plus think time, before sending again.
  for (const userId of [0, 1]) {
    const userRequests = closed.requests
      .filter((request) => request.userId === userId)
      .sort((a, b) => a.arrivalMs - b.arrivalMs);
    assert.equal(userRequests.length, 6);
    assert.equal(userRequests[0].arrivalMs, 0);
    for (let index = 1; index < userRequests.length; index += 1) {
      const previous = userRequests[index - 1];
      assert.equal(userRequests[index].arrivalMs, previous.endMs + 0);
      assert.ok(userRequests[index].serviceStartMs >= userRequests[index].arrivalMs);
    }
  }
  assert.equal(closed.requests[0].userId, 0);
  assert.equal(closed.requests[1].userId, 1);
});

test('closed-loop think time lengthens the user cycle and lowers the emergent request rate', () => {
  // One virtual user cannot keep the worker saturated during think time, so the
  // emergent request rate falls; extra users would refill the queue and mask this.
  const thinking = closedLoop(1, { thinkMs: 5000 });
  const noThinking = closedLoop(1, { thinkMs: 0 });
  assert.ok(thinking.metrics.emergentRequestRateReqPerSec < noThinking.metrics.emergentRequestRateReqPerSec);
  assert.equal(thinking.metrics.maxObservedInFlight, 1);
  assert.equal(noThinking.metrics.maxObservedInFlight, 1);
  const userRequests = thinking.requests.slice().sort((a, b) => a.arrivalMs - b.arrivalMs);
  assert.equal(userRequests.length, 12);
  assert.equal(userRequests[0].arrivalMs, 0);
  for (let index = 1; index < userRequests.length; index += 1) {
    assert.equal(userRequests[index].arrivalMs, userRequests[index - 1].endMs + 5000);
  }
});

test('goodput requires both TTFT and TPOT SLOs and treats the SLO boundary as inclusive', () => {
  const tpotFail = openRate(0.05, { sloTpotMs: 20 });
  assert.equal(tpotFail.metrics.inSloRequests, 0);
  assert.equal(tpotFail.metrics.goodputReqPerSec, 0);
  assert.equal(tpotFail.metrics.sloAttainment, 0);
  assert.deepEqual(tpotFail.metrics.ttftMs, openRate(0.05).metrics.ttftMs);

  const exactTtftBoundary = openRate(0.05, { sloTtftMs: 67, sloTpotMs: 25 });
  assert.equal(exactTtftBoundary.metrics.inSloRequests, 8);
  assert.equal(exactTtftBoundary.metrics.goodputReqPerSec, 0.033333);
  assert.equal(exactTtftBoundary.metrics.sloAttainment, 0.666667);
  assert.equal(exactTtftBoundary.metrics.tpotMs.p95, 25);
});

test('single-token outputs have no TPOT gap and the TPOT SLO is vacuously met', () => {
  const tiny = {
    name: 'single-token',
    arrivalWindowMs: 1000,
    slo: { ttftMs: 1000, tpotMs: 60 },
    requests: [{ id: 'a', arrivalOffsetMs: 0, promptTokens: 100, outputTokens: 1 }],
  };
  const result = runLoadTest({ trace: tiny, mode: 'open' });
  assert.equal(result.requests.length, 1);
  assert.equal(result.requests[0].tpotMs, null);
  assert.equal(result.requests[0].ttftMs, 11);
  assert.equal(result.requests[0].endToEndMs, 13);
  assert.equal(result.metrics.tpotMs.count, 0);
  assert.equal(result.metrics.tpotMs.p50, null);
  assert.equal(result.metrics.inSloRequests, 1);
  assert.equal(result.metrics.offeredArrivalRateReqPerSec, 1);
});

test('seeded jitter is deterministic and does not change the seeded baseline when disabled', () => {
  const first = openRate(0.05, { jitterMs: 40, seed: 7 });
  const second = openRate(0.05, { jitterMs: 40, seed: 7 });
  assert.deepEqual(first, second);
  const differentSeed = openRate(0.05, { jitterMs: 40, seed: 8 });
  assert.notDeepEqual(first.requests, differentSeed.requests);
  assert.equal(first.run.seed, 7);
  assert.equal(first.run.jitterMs, 40);

  // With jitter disabled, the seed has no effect on service times.
  const noJitterA = openRate(0.05, { seed: 7 });
  const noJitterB = openRate(0.05, { seed: 8 });
  assert.deepEqual(noJitterA.requests, noJitterB.requests);
  assert.deepEqual(noJitterA.metrics, noJitterB.metrics);
  assert.equal(openRate(0.05).run.seed, 42);
});

test('versioned sample output matches the deterministic suite and stays labeled synthetic', () => {
  const expected = readExpectedSampleOutput();
  assert.equal(expected.sampleOutputSchemaVersion, SAMPLE_OUTPUT_SCHEMA_VERSION);
  assert.equal(expected.generatorVersion, GENERATOR_VERSION);
  assert.match(expected.note, /Synthetic simulated output/);
  assert.match(expected.note, /not a real benchmark/);
  assert.equal(expected.scenarios.length, 4);
  assert.deepEqual(buildSampleSuite(trace), expected);
  assert.deepEqual(
    expected.scenarios.map((scenario) => scenario.name),
    ['open-trace-0.1rps', 'open-fixed-0.05rps', 'open-fixed-0.20rps', 'closed-concurrency-2'],
  );
  assert.equal(expected.scenarios[0].metrics.offeredArrivalRateReqPerSec, 0.1);
  assert.equal(expected.scenarios[2].metrics.offeredArrivalRateReqPerSec, 0.2);
  assert.equal(expected.scenarios[3].run.concurrency, 2);
  assert.equal(expected.scenarios[3].metrics.offeredArrivalRateReqPerSec, null);
});

test('CLI emits the same JSON and rejects invalid configurations', () => {
  const cliText = execFileSync(
    process.execPath,
    [LOADGEN, '--mode', 'closed', '--trace', DEFAULT_TRACE_PATH, '--concurrency', '2', '--think-ms', '0'],
    { encoding: 'utf8' },
  );
  const cliResult = JSON.parse(cliText);
  assert.deepEqual(
    { run: cliResult.run, metrics: cliResult.metrics, requests: cliResult.requests },
    (() => {
      const result = closedLoop(2);
      return { run: result.run, metrics: result.metrics, requests: result.requests };
    })(),
  );

  const helpText = execFileSync(process.execPath, [LOADGEN, '--help'], { encoding: 'utf8' });
  assert.match(helpText, /offered arrival rate/);
  assert.match(helpText, /--concurrency/);
  assert.match(helpText, /Do not read concurrency as requests\/s/);

  const badMode = spawnSync(process.execPath, [LOADGEN, '--mode', 'bogus', '--trace', DEFAULT_TRACE_PATH], {
    encoding: 'utf8',
  });
  assert.equal(badMode.status, 1);
  assert.match(badMode.stderr, /mode must be "open" or "closed"/);

  const badFlag = spawnSync(process.execPath, [LOADGEN, '--mode', 'open', '--trace', DEFAULT_TRACE_PATH, '--nope', '1'], {
    encoding: 'utf8',
  });
  assert.equal(badFlag.status, 1);
  assert.match(badFlag.stderr, /unknown option/);

  assert.deepEqual(parseCliArgs(['--mode=open', '--trace=x.json', '--rate=0.2', '--seed', '7']), {
    mode: 'open',
    trace: 'x.json',
    rate: 0.2,
    seed: 7,
  });
});

test('invalid traces and incompatible mode controls fail loudly', () => {
  assert.throws(() => runLoadTest({ trace, mode: 'closed' }), /concurrency/);
  assert.throws(() => runLoadTest({ trace, mode: 'open', rate: 0.2, concurrency: 2 }), /closed-loop/);
  assert.throws(() => runLoadTest({ trace, mode: 'closed', concurrency: 1, rate: 0.2 }), /open-loop/);
  assert.throws(() => runLoadTest({ trace, mode: 'open', requests: 6 }), /equal the trace length/);
  assert.throws(() => openRate(0), /greater than 0/);
  assert.throws(() => closedLoop(0), /greater than 0/);

  const duplicate = structuredClone(trace);
  duplicate.requests[1].id = duplicate.requests[0].id;
  assert.throws(() => validateTrace(duplicate), /duplicate request id/);

  const badTokens = structuredClone(trace);
  badTokens.requests[0].promptTokens = 0;
  assert.throws(() => validateTrace(badTokens), /promptTokens/);

  const unsorted = structuredClone(trace);
  unsorted.requests[2].arrivalOffsetMs = 5000;
  assert.throws(() => openTrace({ trace: unsorted }), /non-decreasing/);

  const missingWindow = structuredClone(trace);
  delete missingWindow.arrivalWindowMs;
  assert.throws(() => openTrace({ trace: missingWindow }), /arrivalWindowMs is required/);
});
