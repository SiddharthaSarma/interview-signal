// Explicit, synthetic assumptions for the single-agent vs coordinated-agents
// experiment. Every number below is an invented teaching parameter: none is a
// measurement of a real model, provider, workload, or price list. Change them,
// re-run the experiment, and the tradeoff changes with them.

export const DEFAULT_SEED = 20261224;

/** Simulated latency values are fixed constants in milliseconds, not timings. */
export const ASSUMPTIONS = {
  seed: DEFAULT_SEED,

  // Task suite: each task asks for four independent field verdicts, one per source.
  // A single agent carries all four sources in one context; a specialist carries one.
  taskCount: 20,
  fieldsPerTask: 4,
  easyProbability: 0.6,
  blindSpotProbability: { easy: 0.1, hard: 0.45 },

  // Probability that a produced field verdict is wrong. Specialists see less
  // irrelevant context than the generalist; the repair attempt gets a verifier hint
  // and is therefore half as likely to fail.
  errorProbability: {
    generalist: { easy: 0.1, hard: 0.4 },
    specialist: { easy: 0.05, hard: 0.2 },
    repairFactor: 0.5,
  },

  // Probability that a checker catches a wrong field. The independent checker reads
  // fresh source evidence; a correlated checker (self-check or a verifier sharing the
  // worker's context/stale summary) has a 0% catch rate on a shared-blind-spot field.
  checkCatchProbability: { easy: 0.9, hard: 0.75 },

  // Simulated per-call token counts and latency. `prompt`/`completion` are tokens;
  // `latencyMs` is a fixed simulated duration.
  costs: {
    single: {
      produce: { prompt: 1000, completion: 120, latencyMs: 700 },
      check: { prompt: 1100, completion: 80, latencyMs: 500 },
      repair: { prompt: 1100, completion: 120, latencyMs: 700 },
      recheck: { prompt: 1100, completion: 80, latencyMs: 500 },
    },
    coordinated: {
      plan: { prompt: 800, completion: 200, latencyMs: 250 },
      worker: { prompt: 1000, completion: 120, latencyMs: 800 },
      verify: { prompt: 900, completion: 80, latencyMs: 450 },
      repair: { prompt: 1000, completion: 120, latencyMs: 800 },
      recheck: { prompt: 900, completion: 80, latencyMs: 450 },
      merge: { prompt: 1600, completion: 250, latencyMs: 300 },
      // Per-subtask worker budget: one produce call (1,120 tokens) plus one repair
      // call (1,120 tokens) with 160 tokens of headroom.
      workerRepairBudgetTokens: 2400,
      // Per-subtask verifier budget: one verify call (980) plus one recheck (980).
      verifierBudgetTokens: 2000,
      // The other child dimensions are explicit so siblings cannot claim all remaining
      // headroom in an unspecified dimension; they are loose except where noted.
      workerCostUnits: 10,
      verifierCostUnits: 10,
      subtaskWallMs: 5000,
      subtaskToolCalls: 16,
      // Workers fan out in parallel; the join waits at most this long.
      joinDeadlineMs: 2500,
      // In the straggler scenario, the worker for this field takes much longer when
      // the field is hard (a simulated slow retrieval).
      stragglerField: 'f4',
      stragglerLatencyMs: 4200,
    },
  },

  // Simulated cost accounting: 1 cost unit per 1,000 prompt tokens and 3 cost units
  // per 1,000 completion tokens (a 3x output weighting). These are invented units,
  // not any provider's prices.
  pricing: {
    inputCostUnitsPer1kTokens: 1.0,
    completionCostUnitsPer1kTokens: 3.0,
  },

  // Root per-task budget is deliberately loose: only the tight-budget scenario makes
  // a subtask budget bind, and the straggler scenario makes the join deadline bind.
  rootBudget: {
    tokens: 1000000,
    costUnits: 10000,
    wallMs: 100000,
    toolCalls: 1000,
    deadlineMs: 60000,
  },
};

export const SCENARIOS = [
  {
    id: 'single-agent',
    label: 'One generalist agent + correlated self-check',
    kind: 'single',
    check: 'correlated',
  },
  {
    id: 'coordinated-independent',
    label: 'Orchestrator + parallel specialists + independent verifier',
    kind: 'coordinated',
    check: 'independent',
  },
  {
    id: 'coordinated-correlated',
    label: 'Same, but the verifier shares worker blind spots',
    kind: 'coordinated',
    check: 'correlated',
  },
  {
    id: 'coordinated-straggler',
    label: 'Same, independent verifier + one slow subtask and the join deadline',
    kind: 'coordinated',
    check: 'independent',
    straggler: true,
  },
  {
    id: 'coordinated-tight-budget',
    label: 'Same, independent verifier + per-subtask budget with no repair headroom',
    kind: 'coordinated',
    check: 'independent',
    workerBudgetTokens: 1120,
  },
];
