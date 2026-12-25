// Experiment tests: determinism, accounting identities, pinned expected output, and
// the tradeoff directions the README claims. The pinned numbers are exact for the
// default seed and the synthetic assumptions in src/scenarios.mjs; if you change those
// assumptions, update the snapshot and the README together.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { draw } from '../src/rng.mjs';
import {
  buildTasks,
  formatReport,
  runExperiment,
} from '../src/simulate.mjs';
import { ASSUMPTIONS, DEFAULT_SEED, SCENARIOS } from '../src/scenarios.mjs';

const CLI_PATH = fileURLToPath(new URL('../src/run-experiment.mjs', import.meta.url));
const EXPECTED_REPORT_PATH = fileURLToPath(new URL('../fixtures/expected-report.txt', import.meta.url));

const EXPECTED = {
  suite: {
    taskCount: 20,
    fieldsPerTask: 4,
    fieldCount: 80,
    easyFields: 56,
    hardFields: 24,
    blindSpotFields: 23,
  },
  scenarioIds: [
    'single-agent',
    'coordinated-independent',
    'coordinated-correlated',
    'coordinated-straggler',
    'coordinated-tight-budget',
  ],
  scenarios: {
    'single-agent': {
      success: 10,
      falseAccept: 9,
      unverified: 1,
      fieldCorrect: 66,
      meanCost: 12.06,
      meanTokens: 10280,
      meanCalls: 8.9,
      meanLatencyMs: 5340,
      p50Ms: 4800,
      p95Ms: 6000,
      maxMs: 7200,
      totalTokens: 205600,
      totalCost: 241.2,
      repairs: 9,
      repairSkipped: 0,
      joinTimeouts: 0,
      stopReasons: { verified: 19, verification_failed: 1 },
    },
    'coordinated-independent': {
      success: 16,
      falseAccept: 2,
      unverified: 2,
      fieldCorrect: 76,
      meanCost: 14.38,
      meanTokens: 11775,
      meanCalls: 10.5,
      meanLatencyMs: 2112.5,
      p50Ms: 1800,
      p95Ms: 3050,
      maxMs: 3050,
      totalTokens: 235500,
      totalCost: 287.5,
      repairs: 5,
      repairSkipped: 0,
      joinTimeouts: 0,
      stopReasons: { verified: 18, verification_failed: 2 },
    },
    'coordinated-correlated': {
      success: 15,
      falseAccept: 3,
      unverified: 2,
      fieldCorrect: 75,
      meanCost: 14.25,
      meanTokens: 11670,
      meanCalls: 10.4,
      meanLatencyMs: 2050,
      p50Ms: 1800,
      p95Ms: 3050,
      maxMs: 3050,
      totalTokens: 233400,
      totalCost: 285,
      repairs: 4,
      repairSkipped: 0,
      joinTimeouts: 0,
      stopReasons: { verified: 18, verification_failed: 2 },
    },
    'coordinated-straggler': {
      success: 14,
      falseAccept: 1,
      unverified: 5,
      fieldCorrect: 72,
      meanCost: 12.87,
      meanTokens: 10516,
      meanCalls: 9.4,
      meanLatencyMs: 2240,
      p50Ms: 1800,
      p95Ms: 3050,
      maxMs: 3050,
      totalTokens: 210320,
      totalCost: 257.36,
      repairs: 4,
      repairSkipped: 0,
      joinTimeouts: 4,
      stopReasons: { verified: 15, join_timeout: 4, verification_failed: 1 },
    },
    'coordinated-tight-budget': {
      success: 13,
      falseAccept: 2,
      unverified: 5,
      fieldCorrect: 73,
      meanCost: 13.75,
      meanTokens: 11250,
      meanCalls: 10,
      meanLatencyMs: 1800,
      p50Ms: 1800,
      p95Ms: 1800,
      maxMs: 1800,
      totalTokens: 225000,
      totalCost: 275,
      repairs: 0,
      repairSkipped: 5,
      joinTimeouts: 0,
      stopReasons: { verified: 15, repair_budget_exhausted: 5 },
    },
  },
};

function byId(result) {
  return Object.fromEntries(result.scenarios.map((scenario) => [scenario.id, scenario]));
}

test('experiment: the default run is deterministic (fixed seed, fixed fake model)', () => {
  const first = runExperiment();
  const second = runExperiment();
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(first.seed, DEFAULT_SEED);
  assert.equal(DEFAULT_SEED, 20261224);
});

test('experiment: the synthetic suite is pinned; seed selects difficulty and blind spots', () => {
  const tasks = buildTasks(ASSUMPTIONS);
  assert.equal(tasks.length, EXPECTED.suite.taskCount);
  const fields = tasks.flatMap((task) => task.fields);
  assert.equal(fields.length, EXPECTED.suite.fieldCount);
  assert.equal(fields.filter((field) => field.difficulty === 'easy').length, EXPECTED.suite.easyFields);
  assert.equal(fields.filter((field) => field.difficulty === 'hard').length, EXPECTED.suite.hardFields);
  assert.equal(fields.filter((field) => field.blindSpot).length, EXPECTED.suite.blindSpotFields);
  assert.deepEqual(tasks[0].fields[0], { id: 'f1', difficulty: 'hard', blindSpot: true });

  const otherSeed = buildTasks({ ...ASSUMPTIONS, seed: 7 });
  assert.equal(otherSeed.length, tasks.length);
  assert.notDeepEqual(otherSeed, tasks, 'a different seed must select different synthetic fields');
  assert.deepEqual(buildTasks({ ...ASSUMPTIONS, seed: DEFAULT_SEED }), tasks);
});

test('experiment: seeded draws are pure and stable', () => {
  assert.equal(draw(DEFAULT_SEED, 'difficulty', 't01', 'f1'), 0.9332167657557875);
  assert.equal(draw(DEFAULT_SEED, 'blind-spot', 't01', 'f1'), 0.389148652786389);
  assert.equal(draw(DEFAULT_SEED, 'single', 'produce', 't01', 'f1'), 0.502673122100532);
  assert.equal(draw(DEFAULT_SEED, 'single', 'produce', 't01', 'f1'), draw(DEFAULT_SEED, 'single', 'produce', 't01', 'f1'));
  assert.notEqual(draw(DEFAULT_SEED, 'single', 'produce', 't01', 'f1'), draw(DEFAULT_SEED, 'single', 'produce', 't01', 'f2'));
  assert.notEqual(draw(DEFAULT_SEED, 'difficulty', 't01', 'f1'), draw(7, 'difficulty', 't01', 'f1'));
  for (const label of ['difficulty', 'blind-spot', 'single']) {
    const value = draw(DEFAULT_SEED, label, 't07', 'f3');
    assert.ok(value >= 0 && value < 1, `${label} draw must be in [0, 1)`);
  }
});

test('experiment: every scenario runs the same 20 x 4 suite and partitions task outcomes', () => {
  const result = runExperiment();
  assert.deepEqual(result.scenarios.map((scenario) => scenario.id), EXPECTED.scenarioIds);
  assert.deepEqual(result.suite, EXPECTED.suite);
  for (const scenario of result.scenarios) {
    assert.equal(scenario.tasks, 20);
    assert.equal(scenario.fields, 80);
    assert.equal(scenario.perTask.length, 20);
    const { verifiedSuccess, falseAccept, unverified } = scenario.counts;
    assert.equal(verifiedSuccess + falseAccept + unverified, 20, `${scenario.id} outcomes must partition the suite`);
    assert.equal(scenario.rates.verifiedSuccess, verifiedSuccess / 20);
    assert.equal(scenario.rates.falseAccept, falseAccept / 20);
    assert.equal(scenario.rates.unverified, unverified / 20);
    assert.equal(scenario.rates.fieldAccuracy, scenario.counts.fieldCorrect / 80);
    const stopTotal = Object.values(scenario.stopReasons).reduce((sum, value) => sum + value, 0);
    assert.equal(stopTotal, 20, `${scenario.id} stop reasons must cover every task`);
  }
});

test('experiment: default-seed headline metrics match the README expected results', () => {
  const scenarios = byId(runExperiment());
  for (const [id, expected] of Object.entries(EXPECTED.scenarios)) {
    const scenario = scenarios[id];
    assert.equal(scenario.counts.verifiedSuccess, expected.success, `${id} success`);
    assert.equal(scenario.counts.falseAccept, expected.falseAccept, `${id} false accepts`);
    assert.equal(scenario.counts.unverified, expected.unverified, `${id} unverified`);
    assert.equal(scenario.counts.fieldCorrect, expected.fieldCorrect, `${id} correct fields`);
    assert.equal(Number(scenario.costUnits.meanPerTask.toFixed(2)), expected.meanCost, `${id} mean cost`);
    assert.ok(Math.abs(scenario.costUnits.total - expected.totalCost) < 1e-9, `${id} total cost`);
    assert.equal(scenario.tokens.meanPerTask, expected.meanTokens, `${id} mean tokens`);
    assert.equal(scenario.tokens.total, expected.totalTokens, `${id} total tokens`);
    assert.equal(scenario.calls.meanPerTask, expected.meanCalls, `${id} mean calls`);
    assert.equal(scenario.latencyMs.mean, expected.meanLatencyMs, `${id} mean latency`);
    assert.equal(scenario.latencyMs.p50, expected.p50Ms, `${id} p50`);
    assert.equal(scenario.latencyMs.p95, expected.p95Ms, `${id} p95`);
    assert.equal(scenario.latencyMs.max, expected.maxMs, `${id} max latency`);
    assert.equal(scenario.events.repairs, expected.repairs, `${id} repairs`);
    assert.equal(scenario.events.repairSkipped, expected.repairSkipped, `${id} skipped repairs`);
    assert.equal(scenario.events.joinTimeouts, expected.joinTimeouts, `${id} join timeouts`);
    assert.deepEqual(scenario.stopReasons, expected.stopReasons, `${id} stop reasons`);
  }
});

test('experiment: under the default assumptions coordination buys verified success with more cost and less latency', () => {
  const { 'single-agent': single, 'coordinated-independent': independent } = byId(runExperiment());
  assert.ok(independent.counts.verifiedSuccess > single.counts.verifiedSuccess, 'coordination must raise verified success');
  assert.ok(independent.rates.falseAccept < single.rates.falseAccept, 'coordination must lower false accepts');
  assert.ok(independent.costUnits.meanPerTask > single.costUnits.meanPerTask, 'coordination must cost more in these assumptions');
  assert.ok(independent.tokens.meanPerTask > single.tokens.meanPerTask, 'coordination must use more tokens in these assumptions');
  assert.ok(independent.latencyMs.mean < single.latencyMs.mean, 'parallel workers must lower mean latency in these assumptions');
  assert.ok(independent.latencyMs.p95 < single.latencyMs.p95, 'parallel workers must lower p95 latency in these assumptions');
});

test('experiment: workers share common random numbers across coordinated scenarios', () => {
  const scenarios = byId(runExperiment());
  const coordinatedIds = ['coordinated-independent', 'coordinated-correlated', 'coordinated-straggler', 'coordinated-tight-budget'];
  const matrix = (scenario) => scenario.perTask.map((task) => task.fieldResults.map((field) => field.initialWrong).join('')).join('|');
  const baseline = matrix(scenarios['coordinated-independent']);
  for (const id of coordinatedIds.slice(1)) {
    assert.equal(matrix(scenarios[id]), baseline, `${id} must reuse the same produce draws`);
  }
});

test('experiment: a correlated verifier erodes the advantage; independent catches are a superset', () => {
  const { 'coordinated-independent': independent, 'coordinated-correlated': correlated } = byId(runExperiment());
  assert.ok(correlated.counts.verifiedSuccess <= independent.counts.verifiedSuccess);
  assert.ok(correlated.counts.falseAccept >= independent.counts.falseAccept);

  let independentOnlyCatches = 0;
  for (let taskIndex = 0; taskIndex < independent.perTask.length; taskIndex += 1) {
    const independentTask = independent.perTask[taskIndex];
    const correlatedTask = correlated.perTask[taskIndex];
    assert.equal(independentTask.taskId, correlatedTask.taskId);
    for (let fieldIndex = 0; fieldIndex < independentTask.fieldResults.length; fieldIndex += 1) {
      const independentField = independentTask.fieldResults[fieldIndex];
      const correlatedField = correlatedTask.fieldResults[fieldIndex];
      if (correlatedField.caught) {
        assert.equal(independentField.caught, true, 'correlated catches must be a subset of independent catches');
      }
      if (independentField.caught && !correlatedField.caught) independentOnlyCatches += 1;
    }
  }
  assert.ok(independentOnlyCatches > 0, 'the default seed must exercise at least one shared blind spot');
  const t01 = independent.perTask.find((task) => task.taskId === 't01');
  assert.ok(t01, 't01 exists');
  const correlatedT01 = correlated.perTask.find((task) => task.taskId === 't01');
  assert.equal(correlatedT01.outcome, 'false_accept', 't01 f1 is the seeded shared blind spot: missed under correlated verification');
  assert.equal(correlatedT01.fieldResults[0].outcome, 'missed');
});

test('experiment: the straggler join times out only tasks with a hard f4 and cancels that branch', () => {
  const tasks = buildTasks(ASSUMPTIONS);
  const hardF4 = tasks.filter((task) => task.fields.find((field) => field.id === 'f4').difficulty === 'hard').map((task) => task.id);
  assert.deepEqual(hardF4, ['t04', 't09', 't14', 't17']);

  const { 'coordinated-straggler': straggler, 'coordinated-independent': independent } = byId(runExperiment());
  assert.equal(straggler.events.joinTimeouts, hardF4.length);
  assert.equal(straggler.events.cancelledSubtasks, hardF4.length);
  const timedOut = straggler.perTask.filter((task) => task.joinTimeout);
  assert.deepEqual(timedOut.map((task) => task.taskId), hardF4);
  for (const task of timedOut) {
    assert.equal(task.outcome, 'unverified');
    assert.equal(task.verified, false);
    assert.equal(task.stopReason, 'join_timeout');
    assert.equal(task.latencyMs, 2750, 'plan 250 ms + join deadline 2,500 ms');
    assert.equal(task.callCount, 5, 'plan + four worker calls; no verifier or merge calls');
    assert.equal(task.cancelledSubtasks, 1);
    assert.equal(task.repairs, 0);
    const missing = task.fieldResults.filter((field) => field.outcome === 'missing');
    assert.deepEqual(missing.map((field) => field.id), ['f4']);
    assert.equal(missing[0].verified, false);
    assert.equal(missing[0].finalWrong, true);
    for (const field of task.fieldResults) {
      if (field.id === 'f4') continue;
      assert.equal(field.outcome, 'not_verified_join_timeout');
      assert.equal(field.verified, false);
    }
  }
  for (const task of straggler.perTask.filter((entry) => !entry.joinTimeout)) {
    assert.equal(task.cancelledSubtasks, 0);
    assert.equal(task.stopReason === 'join_timeout', false);
  }
  assert.ok(straggler.counts.unverified > independent.counts.unverified, 'a straggler converts repairs into lost tasks');
  assert.ok(straggler.counts.verifiedSuccess < independent.counts.verifiedSuccess);
  assert.ok(straggler.latencyMs.mean > independent.latencyMs.mean, 'the join wait outweighs the skipped repair work');
});

test('experiment: the per-subtask token budget binds only in the tight-budget scenario', () => {
  const { 'coordinated-independent': independent, 'coordinated-tight-budget': tight } = byId(runExperiment());
  assert.equal(independent.events.repairSkipped, 0);
  assert.equal(independent.events.repairs, 5);
  assert.equal(tight.events.repairs, 0, 'a worker budget of 1,120 tokens cannot fund a second call');
  assert.equal(tight.events.repairSkipped, 5);
  assert.equal(tight.events.joinTimeouts, 0);

  const skippedFields = tight.perTask.flatMap((task) => task.fieldResults.filter((field) => field.outcome === 'repair_budget_exhausted'));
  assert.equal(skippedFields.length, 5);
  for (const task of tight.perTask.filter((entry) => entry.repairSkipped > 0)) {
    assert.equal(task.outcome, 'unverified');
    assert.equal(task.stopReason, 'repair_budget_exhausted');
    assert.equal(task.repairs, 0);
    assert.equal(task.callCount, 10, 'plan + 4 workers + 4 verifiers + merge, with no repair/recheck calls');
    assert.equal(task.latencyMs, 1800, '250 plan + 800 workers + 450 verify + 300 merge');
    const skippedHere = task.fieldResults.filter((field) => field.outcome === 'repair_budget_exhausted');
    assert.equal(skippedHere.length, task.repairSkipped);
    assert.ok(skippedHere.every((field) => field.verified === false && field.caught === true && field.finalWrong === true));
  }
  for (const task of tight.perTask) {
    const outcomes = task.fieldResults.map((field) => field.outcome);
    assert.equal(outcomes.includes('repaired'), false);
    assert.equal(outcomes.includes('recheck_failed'), false);
    assert.equal(outcomes.includes('recheck_missed'), false);
  }
  assert.ok(tight.counts.verifiedSuccess < independent.counts.verifiedSuccess, 'withholding repair budget costs verified success');
  assert.ok(tight.costUnits.meanPerTask < independent.costUnits.meanPerTask, 'the skipped repairs reduce mean cost');
  assert.ok(tight.latencyMs.max < independent.latencyMs.max, 'the skipped repair stage lowers the worst case');
});

test('experiment: every call is accounted by the budget tree and the simulated cost formula', () => {
  const { pricing } = ASSUMPTIONS;
  const result = runExperiment();
  for (const scenario of result.scenarios) {
    let tokenSum = 0;
    let promptSum = 0;
    let completionSum = 0;
    let costSum = 0;
    let callSum = 0;
    for (const task of scenario.perTask) {
      assert.equal(task.budget.tokens, task.tokens, `${scenario.id}/${task.taskId}: budget and trace tokens`);
      assert.ok(Math.abs(task.budget.costUnits - task.costUnits) < 1e-9, `${scenario.id}/${task.taskId}: budget and trace cost`);
      assert.equal(task.tokens, task.promptTokens + task.completionTokens);
      const expectedCost = (task.promptTokens / 1000) * pricing.inputCostUnitsPer1kTokens
        + (task.completionTokens / 1000) * pricing.completionCostUnitsPer1kTokens;
      assert.ok(Math.abs(task.costUnits - expectedCost) < 1e-9);
      assert.ok(task.callCount >= 5);
      assert.ok(task.latencyMs > 0);
      tokenSum += task.tokens;
      promptSum += task.promptTokens;
      completionSum += task.completionTokens;
      costSum += task.costUnits;
      callSum += task.callCount;
    }
    assert.equal(scenario.tokens.total, tokenSum);
    assert.equal(scenario.tokens.promptTotal, promptSum);
    assert.equal(scenario.tokens.completionTotal, completionSum);
    assert.ok(Math.abs(scenario.costUnits.total - costSum) < 1e-9);
    assert.equal(scenario.calls.total, callSum);
    assert.ok(Math.abs(scenario.tokens.meanPerTask - tokenSum / scenario.tasks) < 1e-9);
  }
});

test('experiment: task outcomes agree with their field verdicts and stop reasons', () => {
  const result = runExperiment();
  const allowedUnverifiedReasons = new Set(['verification_failed', 'join_timeout', 'repair_budget_exhausted']);
  for (const scenario of result.scenarios) {
    for (const task of scenario.perTask) {
      const allVerified = task.fieldResults.every((field) => field.verified === true);
      const allCorrect = task.fieldResults.every((field) => field.finalWrong === false);
      if (task.outcome === 'verified_success') {
        assert.equal(task.verified, true);
        assert.equal(task.correct, true);
        assert.equal(allVerified, true);
        assert.equal(allCorrect, true);
        assert.equal(task.stopReason, 'verified');
      } else if (task.outcome === 'false_accept') {
        assert.equal(task.verified, true);
        assert.equal(task.correct, false);
        assert.equal(allVerified, true);
        assert.equal(allCorrect, false);
        assert.equal(task.stopReason, 'verified');
        const missed = task.fieldResults.filter((field) => ['missed', 'recheck_missed'].includes(field.outcome));
        assert.ok(missed.length > 0, 'a false accept needs an uncaught wrong verdict or missed failed repair');
        assert.ok(missed.every((field) => field.verified === true && field.finalWrong === true));
      } else {
        assert.equal(task.outcome, 'unverified');
        assert.equal(task.verified, false);
        assert.ok(allowedUnverifiedReasons.has(task.stopReason), `unexpected stop reason ${task.stopReason}`);
        const unverifiedFields = task.fieldResults.filter((field) => field.verified !== true);
        assert.ok(unverifiedFields.length > 0, 'unverified tasks must contain a field that did not pass');
      }
    }
  }
});

test('experiment: a different seed changes selections and outcomes while assumptions stay fixed', () => {
  const baseline = runExperiment();
  const seeded = runExperiment({ seed: 7 });
  assert.equal(seeded.seed, 7);
  assert.equal(seeded.assumptions.seed, 7);
  assert.equal(separatelyAssumptionsUnchanged(), true);
  assert.deepEqual(seeded.suite, { taskCount: 20, fieldsPerTask: 4, fieldCount: 80, easyFields: 49, hardFields: 31, blindSpotFields: 22 });
  assert.notDeepEqual(seeded.suite, baseline.suite);
  assert.notEqual(JSON.stringify(seeded.scenarios), JSON.stringify(baseline.scenarios));
  assert.equal(JSON.stringify(runExperiment({ seed: 7 })), JSON.stringify(seeded));
  assert.equal(baseline.seed, DEFAULT_SEED);
});

function separatelyAssumptionsUnchanged() {
  return ASSUMPTIONS.seed === DEFAULT_SEED && SCENARIOS.length === 5 && ASSUMPTIONS.taskCount === 20;
}

test('experiment: the formatted report matches the README table', () => {
  const result = runExperiment();
  const report = formatReport(result);
  assert.equal(report, formatReport(runExperiment()), 'formatting is deterministic');
  assert.match(report, /SIMULATED, not a benchmark/);
  assert.match(report, /seed 20261224 \| 20 tasks x 4 fields = 80 field verdicts \(easy=56, hard=24; blind spots=23\)/);
  assert.match(report, /^scenario\s+verified\s+false_acc\s+unverified\s+mean_cost\s+mean_tok\s+mean_calls\s+mean_ms\s+p95_ms$/m);
  assert.match(report, /single-agent\s+50\.0%\s+45\.0%\s+5\.0%\s+12\.06\s+10280\s+8\.9\s+5340\s+6000/);
  assert.match(report, /coordinated-independent\s+80\.0%\s+10\.0%\s+10\.0%\s+14\.38\s+11775\s+10\.5\s+2113\s+3050/);
  assert.match(report, /coordinated-correlated\s+75\.0%\s+15\.0%\s+10\.0%\s+14\.25\s+11670\s+10\.4\s+2050\s+3050/);
  assert.match(report, /coordinated-straggler\s+70\.0%\s+5\.0%\s+25\.0%\s+12\.87\s+10516\s+9\.4\s+2240\s+3050/);
  assert.match(report, /coordinated-tight-budget\s+65\.0%\s+10\.0%\s+25\.0%\s+13\.75\s+11250\s+10\.0\s+1800\s+1800/);
  assert.match(report, /single-agent: repairs=9, repairs_skipped_budget=0, join_timeouts=0, cancelled_subtasks=0/);
  assert.match(report, /coordinated-straggler: repairs=4, repairs_skipped_budget=0, join_timeouts=4, cancelled_subtasks=4/);
  assert.match(report, /coordinated-tight-budget: repairs=0, repairs_skipped_budget=5, join_timeouts=0, cancelled_subtasks=0/);
  assert.match(report, /Stop reasons:/);
  assert.match(report, /coordinated-straggler: join_timeout=4, verification_failed=1, verified=15/);
  assert.match(report, /coordinated-tight-budget: repair_budget_exhausted=5, verified=15/);
});

test('experiment: CLI default output matches formatReport', () => {
  const run = spawnSync(process.execPath, [CLI_PATH], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
  assert.equal(run.stdout, `${formatReport(runExperiment())}\n`);
});

test('experiment: CLI --json returns the same result as the library', () => {
  const run = spawnSync(process.execPath, [CLI_PATH, '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const parsed = JSON.parse(run.stdout);
  assert.deepEqual(parsed, JSON.parse(JSON.stringify(runExperiment())));
  const customSeed = spawnSync(process.execPath, [CLI_PATH, '--seed', '7', '--json'], { encoding: 'utf8' });
  assert.equal(customSeed.status, 0, customSeed.stderr);
  assert.equal(JSON.parse(customSeed.stdout).seed, 7);
});

test('experiment: CLI rejects unknown arguments and bad seeds with usage', () => {
  const badSeed = spawnSync(process.execPath, [CLI_PATH, '--seed', 'abc'], { encoding: 'utf8' });
  assert.equal(badSeed.status, 1);
  assert.match(badSeed.stderr, /--seed expects an integer/);
  assert.match(badSeed.stderr, /Usage: node labs\/ai\/multi-agent-coordination\/src\/run-experiment\.mjs/);

  const unknown = spawnSync(process.execPath, [CLI_PATH, '--bogus'], { encoding: 'utf8' });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown argument "--bogus"/);
  assert.doesNotMatch(unknown.stderr, /--seed expects an integer/);

  const help = spawnSync(process.execPath, [CLI_PATH, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node labs\/ai\/multi-agent-coordination\/src\/run-experiment\.mjs/);
});

test('experiment: the checked-in expected report fixture matches the current generator', () => {
  assert.equal(`${formatReport(runExperiment())}\n`, readFileSync(EXPECTED_REPORT_PATH, 'utf8'));
});
