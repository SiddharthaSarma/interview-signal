// Deterministic simulation comparing one generalist agent with an orchestrated set of
// specialist agents (plus verifier) on a synthetic task suite.
//
// READ THIS FIRST: this is a simulated accounting exercise, not a benchmark. Every
// error rate, token count, latency, and cost weight comes from `scenarios.mjs` and is
// invented to make the tradeoffs explicit and hand-checkable. The fake "models" do
// not call an LLM, read files, or touch a network. Results are exact for the chosen
// seed and assumptions and should not be quoted as evidence about real models.

import { draw } from './rng.mjs';
import {
  Budget,
  BudgetExceededError,
  CancelScope,
  joinAll,
} from './coordination.mjs';
import { ASSUMPTIONS, DEFAULT_SEED, SCENARIOS } from './scenarios.mjs';

/** Token-weighted simulated cost for one model call, in invented cost units. */
export function costUnitsFor(call, pricing) {
  return (
    (call.prompt / 1000) * pricing.inputCostUnitsPer1kTokens
    + (call.completion / 1000) * pricing.completionCostUnitsPer1kTokens
  );
}

/** Nearest-rank percentile over an ascending-sorted array. */
export function percentile(sortedValues, quantile) {
  if (!Array.isArray(sortedValues) || sortedValues.length === 0) return null;
  if (typeof quantile !== 'number' || Number.isNaN(quantile) || quantile < 0 || quantile > 1) {
    throw new TypeError('quantile must be in [0, 1]');
  }
  const index = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil(quantile * sortedValues.length) - 1));
  return sortedValues[index];
}

/**
 * Build the synthetic task suite. Each field is one independent verdict; `difficulty`
 * makes errors more likely on hard fields, and `blindSpot` marks a field whose ground
 * truth is shared by producer and checker if they use the same stale evidence.
 */
export function buildTasks(config = ASSUMPTIONS) {
  if (typeof config.seed !== 'string' && typeof config.seed !== 'number') throw new TypeError('seed must be a string or number');
  if (!Number.isInteger(config.taskCount) || config.taskCount < 1) throw new TypeError('taskCount must be a positive integer');
  if (!Number.isInteger(config.fieldsPerTask) || config.fieldsPerTask < 1) throw new TypeError('fieldsPerTask must be a positive integer');
  const tasks = [];
  for (let taskIndex = 0; taskIndex < config.taskCount; taskIndex += 1) {
    const taskId = `t${String(taskIndex + 1).padStart(2, '0')}`;
    const fields = [];
    for (let fieldIndex = 0; fieldIndex < config.fieldsPerTask; fieldIndex += 1) {
      const fieldId = `f${fieldIndex + 1}`;
      const difficulty = draw(config.seed, 'difficulty', taskId, fieldId) < config.easyProbability ? 'easy' : 'hard';
      const blindSpot = draw(config.seed, 'blind-spot', taskId, fieldId) < config.blindSpotProbability[difficulty];
      fields.push({ id: fieldId, difficulty, blindSpot });
    }
    tasks.push({ id: taskId, fields });
  }
  return tasks;
}

function describeSuite(tasks) {
  const fields = tasks.flatMap((task) => task.fields);
  return {
    taskCount: tasks.length,
    fieldsPerTask: tasks[0]?.fields.length ?? 0,
    fieldCount: fields.length,
    easyFields: fields.filter((field) => field.difficulty === 'easy').length,
    hardFields: fields.filter((field) => field.difficulty === 'hard').length,
    blindSpotFields: fields.filter((field) => field.blindSpot).length,
  };
}

function errorProbabilityFor(role, field, config) {
  return config.errorProbability[role][field.difficulty];
}

function repairErrorProbability(role, field, config) {
  return errorProbabilityFor(role, field, config) * config.errorProbability.repairFactor;
}

/** Catch probability for a checker. Correlated checkers inherit the producer's blind spot. */
export function catchProbability(check, field, config) {
  const base = config.checkCatchProbability[field.difficulty];
  if (check === 'independent') return base;
  if (check === 'correlated') return field.blindSpot ? 0 : base;
  throw new Error(`unknown checker kind "${check}"`);
}

function tallyCalls(calls) {
  return calls.reduce(
    (totals, call) => {
      totals.promptTokens += call.prompt;
      totals.completionTokens += call.completion;
      totals.tokens += call.tokens;
      totals.costUnits += call.costUnits;
      totals.callCount += 1;
      return totals;
    },
    { promptTokens: 0, completionTokens: 0, tokens: 0, costUnits: 0, callCount: 0 },
  );
}

/**
 * Charge one simulated model call to a budget node at simulated time `startMs`.
 * Appends the call to the shared trace list so total tokens/cost/call counts can be
 * recomputed independently of the budget tree (tests assert they agree).
 */
function meterCall(budget, definition, { label, startMs, pricing, calls }) {
  const tokens = definition.prompt + definition.completion;
  const costUnits = costUnitsFor(definition, pricing);
  budget.spend(
    { tokens, costUnits, wallMs: definition.latencyMs, toolCalls: 1 },
    { nowMs: startMs },
  );
  const call = {
    label,
    prompt: definition.prompt,
    completion: definition.completion,
    tokens,
    costUnits,
    latencyMs: definition.latencyMs,
    startMs,
  };
  calls.push(call);
  return call;
}

function finishTask({ task, scenario, fieldResults, latencyMs, calls, root, events }) {
  const totals = tallyCalls(calls);
  const verified = fieldResults.every((field) => field.verified);
  const correct = fieldResults.every((field) => !field.finalWrong);
  const outcome = verified ? (correct ? 'verified_success' : 'false_accept') : 'unverified';
  const stopReasonByOutcome = {
    verified_success: 'verified',
    false_accept: 'verified',
    unverified: events.stopReason,
  };
  return {
    taskId: task.id,
    scenarioId: scenario.id,
    outcome,
    verified,
    correct,
    latencyMs,
    ...totals,
    ...events,
    stopReason: stopReasonByOutcome[outcome],
    budget: { tokens: root.spent.tokens, costUnits: root.spent.costUnits },
    fieldResults,
  };
}

/**
 * Single generalist agent: one context, sequential fields, a self-check after every
 * field (correlated with the producer), and at most one repair + recheck per field.
 */
export function runSingleTask(task, scenario, config = ASSUMPTIONS) {
  if (scenario.kind !== 'single') throw new Error(`runSingleTask expects kind "single", got "${scenario.kind}"`);
  const costs = config.costs.single;
  const root = new Budget({ name: `single:${task.id}`, ...config.rootBudget });
  const calls = [];
  const fieldResults = [];
  let nowMs = 0;
  let repairs = 0;

  for (const field of task.fields) {
    meterCall(root, costs.produce, { label: `produce:${field.id}`, startMs: nowMs, pricing: config.pricing, calls });
    nowMs += costs.produce.latencyMs;
    const initialWrong = draw(config.seed, 'single', 'produce', task.id, field.id)
      < errorProbabilityFor('generalist', field, config);

    meterCall(root, costs.check, { label: `check:${field.id}`, startMs: nowMs, pricing: config.pricing, calls });
    nowMs += costs.check.latencyMs;
    const caught = initialWrong
      && draw(config.seed, 'single', 'check', task.id, field.id) < catchProbability(scenario.check, field, config);
    let finalWrong = initialWrong;
    let verified = true;
    let outcome = initialWrong ? 'missed' : 'passed';
    if (caught) {
      repairs += 1;
      meterCall(root, costs.repair, { label: `repair:${field.id}`, startMs: nowMs, pricing: config.pricing, calls });
      nowMs += costs.repair.latencyMs;
      const retryWrong = draw(config.seed, 'single', 'repair', task.id, field.id)
        < repairErrorProbability('generalist', field, config);
      meterCall(root, costs.recheck, { label: `recheck:${field.id}`, startMs: nowMs, pricing: config.pricing, calls });
      nowMs += costs.recheck.latencyMs;
      const recheckCaught = retryWrong
        && draw(config.seed, 'single', 'recheck', task.id, field.id) < catchProbability(scenario.check, field, config);
      finalWrong = retryWrong;
      if (recheckCaught) {
        verified = false;
        outcome = 'recheck_failed';
      } else if (retryWrong) {
        outcome = 'recheck_missed';
      } else {
        outcome = 'repaired';
      }
    }
    fieldResults.push({
      id: field.id,
      difficulty: field.difficulty,
      blindSpot: field.blindSpot,
      initialWrong,
      caught,
      finalWrong,
      verified,
      outcome,
    });
  }

  root.close();
  return finishTask({
    task,
    scenario,
    fieldResults,
    latencyMs: nowMs,
    calls,
    root,
    events: {
      repairs,
      repairSkipped: 0,
      joinTimeout: false,
      cancelledSubtasks: 0,
      stopReason: 'verification_failed',
    },
  });
}

/**
 * Coordinated run: deterministic orchestrator plans, fans out one specialist per field
 * with an attenuated child budget, joins with a deadline, verifies every field, runs
 * at most one bounded repair + recheck per caught error, and merges the result.
 * Simulated stages are barriers: plan → workers (parallel) → verify (parallel) →
 * repair (parallel, only if needed) → recheck (parallel) → merge.
 */
export function runCoordinatedTask(task, scenario, config = ASSUMPTIONS) {
  if (scenario.kind !== 'coordinated') throw new Error(`runCoordinatedTask expects kind "coordinated", got "${scenario.kind}"`);
  const c = config.costs.coordinated;
  const root = new Budget({ name: `coordinated:${task.id}`, ...config.rootBudget });
  const rootScope = new CancelScope({ name: `task:${task.id}` });
  const calls = [];
  const workerBudgetTokens = scenario.workerBudgetTokens ?? c.workerRepairBudgetTokens;
  const fieldState = new Map();
  let simMs = 0;
  let repairs = 0;
  let repairSkipped = 0;
  let cancelledSubtasks = 0;

  // Plan stage: deterministic orchestrator (one simulated model call).
  meterCall(root, c.plan, { label: 'plan', startMs: 0, pricing: config.pricing, calls });
  simMs = c.plan.latencyMs;

  // Derive attenuated per-subtask budgets and cancellation scopes from the task root.
  const workerStart = simMs;
  const workerBudgets = new Map();
  const workerScopes = new Map();
  for (const field of task.fields) {
    workerScopes.set(field.id, rootScope.child(`worker:${field.id}`));
    workerBudgets.set(field.id, root.child({
      name: `worker:${field.id}`,
      tokens: workerBudgetTokens,
      costUnits: c.workerCostUnits,
      wallMs: c.subtaskWallMs,
      toolCalls: c.subtaskToolCalls,
    }));
  }

  // Worker fan-out: one specialist per field, all in parallel.
  const workerSubtasks = [];
  for (const field of task.fields) {
    let durationMs = c.worker.latencyMs;
    if (scenario.straggler && field.id === c.stragglerField && field.difficulty === 'hard') {
      durationMs = c.stragglerLatencyMs;
    }
    const workerDefinition = { ...c.worker, latencyMs: durationMs };
    meterCall(workerBudgets.get(field.id), workerDefinition, {
      label: `worker:${field.id}`,
      startMs: workerStart,
      pricing: config.pricing,
      calls,
    });
    const initialWrong = draw(config.seed, 'coordinated', 'produce', task.id, field.id)
      < errorProbabilityFor('specialist', field, config);
    fieldState.set(field.id, {
      initialWrong,
      caught: false,
      finalWrong: initialWrong,
      verified: true,
      outcome: 'pending',
    });
    workerSubtasks.push({ id: field.id, durationMs, required: true });
  }

  // Join: all fields are required. A straggler beyond the deadline is missing, and its
  // branch is cancelled at the deadline (the task root stays alive to report partial).
  const join = joinAll(workerSubtasks, { deadlineMs: c.joinDeadlineMs });
  simMs = workerStart + join.elapsedMs;
  for (const missing of join.missing) {
    cancelledSubtasks += workerScopes.get(missing.id).cancel('join_timeout', {
      nowMs: simMs,
      source: rootScope.name,
    }).length;
  }

  const closeWorkerBudgets = () => {
    for (const budget of workerBudgets.values()) {
      if (!budget.closed) budget.close();
    }
  };

  if (join.status === 'incomplete') {
    const missingIds = new Set(join.missingRequired.map((subtask) => subtask.id));
    const fieldResults = task.fields.map((field) => {
      const state = fieldState.get(field.id);
      if (missingIds.has(field.id)) {
        return {
          id: field.id,
          difficulty: field.difficulty,
          blindSpot: field.blindSpot,
          initialWrong: state.initialWrong,
          caught: false,
          finalWrong: true,
          verified: false,
          outcome: 'missing',
        };
      }
      return {
        id: field.id,
        difficulty: field.difficulty,
        blindSpot: field.blindSpot,
        initialWrong: state.initialWrong,
        caught: false,
        finalWrong: state.initialWrong,
        verified: false,
        outcome: 'not_verified_join_timeout',
      };
    });
    closeWorkerBudgets();
    root.close();
    return finishTask({
      task,
      scenario,
      fieldResults,
      latencyMs: simMs,
      calls,
      root,
      events: {
        repairs: 0,
        repairSkipped: 0,
        joinTimeout: true,
        cancelledSubtasks,
        stopReason: 'join_timeout',
      },
    });
  }

  // Verification stage: every field is checked, independently or with shared blind spots.
  const verifyStart = simMs;
  const verifierBudgets = new Map();
  for (const field of task.fields) {
    verifierBudgets.set(field.id, root.child({
      name: `verifier:${field.id}`,
      tokens: c.verifierBudgetTokens,
      costUnits: c.verifierCostUnits,
      wallMs: c.subtaskWallMs,
      toolCalls: c.subtaskToolCalls,
    }));
  }
  for (const field of task.fields) {
    const state = fieldState.get(field.id);
    meterCall(verifierBudgets.get(field.id), c.verify, {
      label: `verify:${field.id}`,
      startMs: verifyStart,
      pricing: config.pricing,
      calls,
    });
    state.caught = state.initialWrong
      && draw(config.seed, 'coordinated', 'verify', task.id, field.id) < catchProbability(scenario.check, field, config);
  }
  simMs = verifyStart + c.verify.latencyMs;

  // Repair stage: one bounded repair per caught field, in parallel. A subtask whose
  // child budget cannot fit a second call skips repair and stays unverified.
  const repairStart = simMs;
  const repairedFields = [];
  for (const field of task.fields) {
    const state = fieldState.get(field.id);
    if (!state.caught) continue;
    try {
      meterCall(workerBudgets.get(field.id), c.repair, {
        label: `repair:${field.id}`,
        startMs: repairStart,
        pricing: config.pricing,
        calls,
      });
    } catch (error) {
      if (error instanceof BudgetExceededError) {
        repairSkipped += 1;
        state.finalWrong = true;
        state.verified = false;
        state.outcome = 'repair_budget_exhausted';
        continue;
      }
      throw error;
    }
    repairs += 1;
    repairedFields.push(field);
  }
  simMs = repairStart + (repairedFields.length > 0 ? c.repair.latencyMs : 0);

  // Recheck stage: repair attempts are always rechecked (in parallel), so a failed
  // repair cannot masquerade as verified without another chance to be caught.
  const recheckStart = simMs;
  for (const field of repairedFields) {
    const state = fieldState.get(field.id);
    const retryWrong = draw(config.seed, 'coordinated', 'repair', task.id, field.id)
      < repairErrorProbability('specialist', field, config);
    meterCall(verifierBudgets.get(field.id), c.recheck, {
      label: `recheck:${field.id}`,
      startMs: recheckStart,
      pricing: config.pricing,
      calls,
    });
    const recheckCaught = retryWrong
      && draw(config.seed, 'coordinated', 'recheck', task.id, field.id) < catchProbability(scenario.check, field, config);
    state.finalWrong = retryWrong;
    if (recheckCaught) {
      state.verified = false;
      state.outcome = 'recheck_failed';
    } else if (retryWrong) {
      state.outcome = 'recheck_missed';
    } else {
      state.outcome = 'repaired';
    }
  }
  simMs = recheckStart + (repairedFields.length > 0 ? c.recheck.latencyMs : 0);

  for (const field of task.fields) {
    const state = fieldState.get(field.id);
    if (!state.caught) state.outcome = state.initialWrong ? 'missed' : 'passed';
  }

  // Merge stage: the orchestrator assembles artifacts and a status, even when a field
  // failed recheck (partial result + stop reason), so the merge call is always charged.
  const mergeStart = simMs;
  meterCall(root, c.merge, { label: 'merge', startMs: mergeStart, pricing: config.pricing, calls });
  simMs = mergeStart + c.merge.latencyMs;

  for (const budget of verifierBudgets.values()) {
    if (!budget.closed) budget.close();
  }
  closeWorkerBudgets();
  root.close();

  const fieldResults = task.fields.map((field) => {
    const state = fieldState.get(field.id);
    return {
      id: field.id,
      difficulty: field.difficulty,
      blindSpot: field.blindSpot,
      initialWrong: state.initialWrong,
      caught: state.caught,
      finalWrong: state.finalWrong,
      verified: state.verified,
      outcome: state.outcome,
    };
  });
  const anyBudgetSkipped = fieldResults.some((field) => field.outcome === 'repair_budget_exhausted');
  return finishTask({
    task,
    scenario,
    fieldResults,
    latencyMs: simMs,
    calls,
    root,
    events: {
      repairs,
      repairSkipped,
      joinTimeout: false,
      cancelledSubtasks,
      stopReason: anyBudgetSkipped ? 'repair_budget_exhausted' : 'verification_failed',
    },
  });
}

export function runTask(task, scenario, config = ASSUMPTIONS) {
  if (scenario.kind === 'single') return runSingleTask(task, scenario, config);
  if (scenario.kind === 'coordinated') return runCoordinatedTask(task, scenario, config);
  throw new Error(`unknown scenario kind "${scenario.kind}"`);
}

function summarizeScenario(scenario, taskResults) {
  const taskCount = taskResults.length;
  const fields = taskResults.flatMap((result) => result.fieldResults);
  const count = (predicate) => taskResults.filter(predicate).length;
  const successes = count((result) => result.outcome === 'verified_success');
  const falseAccepts = count((result) => result.outcome === 'false_accept');
  const unverified = count((result) => result.outcome === 'unverified');
  const fieldCorrect = fields.filter((field) => !field.finalWrong).length;

  const latencies = taskResults.map((result) => result.latencyMs).sort((left, right) => left - right);
  const totalLatency = latencies.reduce((sum, value) => sum + value, 0);
  const totalTokens = taskResults.reduce((sum, result) => sum + result.tokens, 0);
  const totalPrompt = taskResults.reduce((sum, result) => sum + result.promptTokens, 0);
  const totalCompletion = taskResults.reduce((sum, result) => sum + result.completionTokens, 0);
  const totalCost = taskResults.reduce((sum, result) => sum + result.costUnits, 0);
  const totalCalls = taskResults.reduce((sum, result) => sum + result.callCount, 0);

  const stopReasons = {};
  for (const result of taskResults) {
    stopReasons[result.stopReason] = (stopReasons[result.stopReason] ?? 0) + 1;
  }

  return {
    id: scenario.id,
    label: scenario.label,
    kind: scenario.kind,
    check: scenario.check,
    tasks: taskCount,
    fields: fields.length,
    counts: {
      verifiedSuccess: successes,
      falseAccept: falseAccepts,
      unverified,
      fieldCorrect,
    },
    rates: {
      verifiedSuccess: successes / taskCount,
      falseAccept: falseAccepts / taskCount,
      unverified: unverified / taskCount,
      fieldAccuracy: fieldCorrect / fields.length,
    },
    stopReasons,
    events: {
      repairs: taskResults.reduce((sum, result) => sum + result.repairs, 0),
      repairSkipped: taskResults.reduce((sum, result) => sum + result.repairSkipped, 0),
      joinTimeouts: taskResults.filter((result) => result.joinTimeout).length,
      cancelledSubtasks: taskResults.reduce((sum, result) => sum + result.cancelledSubtasks, 0),
    },
    latencyMs: {
      mean: totalLatency / taskCount,
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      max: latencies[latencies.length - 1] ?? null,
    },
    tokens: {
      total: totalTokens,
      meanPerTask: totalTokens / taskCount,
      promptTotal: totalPrompt,
      completionTotal: totalCompletion,
    },
    costUnits: {
      total: totalCost,
      meanPerTask: totalCost / taskCount,
    },
    calls: {
      total: totalCalls,
      meanPerTask: totalCalls / taskCount,
    },
    perTask: taskResults,
  };
}

/**
 * Run every scenario against the same deterministic suite and aggregate results.
 * `seed` overrides the suite/error/repair draw seed; all other assumptions come from
 * `assumptions`.
 */
export function runExperiment({ seed = DEFAULT_SEED, assumptions = ASSUMPTIONS, scenarios = SCENARIOS } = {}) {
  if (!Array.isArray(scenarios) || scenarios.length === 0) throw new TypeError('scenarios must be a non-empty array');
  const config = { ...assumptions, seed };
  const tasks = buildTasks(config);
  return {
    seed: config.seed,
    assumptions: config,
    suite: describeSuite(tasks),
    scenarios: scenarios.map((scenario) => {
      const taskResults = tasks.map((task) => runTask(task, scenario, config));
      return summarizeScenario(scenario, taskResults);
    }),
  };
}

function formatPercent(rate) {
  return `${(rate * 100).toFixed(1)}%`;
}

/** Deterministic plain-text report used by the CLI and README expected output. */
export function formatReport(result) {
  const { suite } = result;
  const lines = [];
  lines.push('Synthetic single-agent vs coordinated-agents experiment — SIMULATED, not a benchmark');
  lines.push(
    `seed ${result.seed} | ${suite.taskCount} tasks x ${suite.fieldsPerTask} fields = ${suite.fieldCount} field verdicts `
    + `(easy=${suite.easyFields}, hard=${suite.hardFields}; blind spots=${suite.blindSpotFields})`,
  );
  lines.push('Cost units are invented: 1 per 1k prompt tokens, 3 per 1k completion tokens. Latency is simulated, not measured.');
  lines.push('');
  const header = [
    'scenario'.padEnd(26),
    'verified'.padStart(9),
    'false_acc'.padStart(10),
    'unverified'.padStart(10),
    'mean_cost'.padStart(10),
    'mean_tok'.padStart(9),
    'mean_calls'.padStart(11),
    'mean_ms'.padStart(8),
    'p95_ms'.padStart(7),
  ].join(' ');
  lines.push(header);
  for (const scenario of result.scenarios) {
    lines.push([
      scenario.id.padEnd(26),
      formatPercent(scenario.rates.verifiedSuccess).padStart(9),
      formatPercent(scenario.rates.falseAccept).padStart(10),
      formatPercent(scenario.rates.unverified).padStart(10),
      scenario.costUnits.meanPerTask.toFixed(2).padStart(10),
      scenario.tokens.meanPerTask.toFixed(0).padStart(9),
      scenario.calls.meanPerTask.toFixed(1).padStart(11),
      scenario.latencyMs.mean.toFixed(0).padStart(8),
      String(scenario.latencyMs.p95).padStart(7),
    ].join(' '));
  }
  lines.push('');
  lines.push('Coordination events (per scenario):');
  for (const scenario of result.scenarios) {
    lines.push(
      `  ${scenario.id}: repairs=${scenario.events.repairs}, `
      + `repairs_skipped_budget=${scenario.events.repairSkipped}, `
      + `join_timeouts=${scenario.events.joinTimeouts}, `
      + `cancelled_subtasks=${scenario.events.cancelledSubtasks}`,
    );
  }
  lines.push('');
  lines.push('Stop reasons:');
  for (const scenario of result.scenarios) {
    const parts = Object.entries(scenario.stopReasons)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([reason, value]) => `${reason}=${value}`);
    lines.push(`  ${scenario.id}: ${parts.join(', ')}`);
  }
  return lines.join('\n');
}
