# Multi-Agent Coordination Lab (AP-19)

Executable companion to **AI Agents & Workflows** (`content/ai-agents-workflows.md`).
It turns the chapter's coordination mechanics into two runnable pieces:

1. A small **simulated experiment** comparing one generalist agent with an orchestrated
   set of specialist agents plus a verifier, on a fixed synthetic task suite. It reports
   correctness, token/cost accounting, and simulated latency for five scenarios.
2. **Mechanism drills** (`node:test`) for per-subtask budgets, cancellation trees,
   shared-state fencing/dedupe, and deadline-bounded joins with partial results.

> **This lab is synthetic.** The "models" are deterministic fake functions; error
> rates, token counts, latencies, and cost weights are invented teaching parameters.
> Nothing here is a benchmark, a measurement of a real model, or a provider price
> quote. Read [Residual limitations and assumptions](#residual-limitations-and-assumptions)
> before reusing a number anywhere.

- **Lab ID:** `multi-agent-coordination` (AP-19)
- **Runtime:** Node.js v22.22.1 (tested here), ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:child_process`, `node:fs`, `node:url`)
- **Dependencies:** none — no `npm install`, no network, no GPU, no hosted model
- **Status:** deterministic teaching lab, **not** a production coordination library
- **Data:** synthetic/simulated only; fixed seed `20261224`

---

## Purpose

After working through the chapter's multi-agent material, you should be able to
answer *when* coordination is worth its overhead and *which mechanism* produces each
claimed benefit. This lab makes that concrete:

- **Separate the levers.** Context isolation, parallelism, verification independence,
  join deadlines, and per-subtask budgets each move different metrics. The five
  scenarios isolate them one at a time so you can attribute changes.
- **Do the accounting.** Every simulated model call is charged to a budget node and to
  a trace. The tests assert that budget-tree spend, trace totals, and the cost formula
  agree, so "coordination costs more" becomes a number you can derive, not a slogan.
- **Show the failure modes.** A correlated verifier does not remove blind spots; a
  straggler turns a parallel fan-out into a timed-out partial result; a tight subtask
  budget prevents repair. The experiment reports these rather than hiding them.
- **Practice the mechanics.** The drills exercise the invariants you would test in a
  real implementation: attenuation, reservation/release, cancellation propagation,
  fencing with a newer lease, duplicate-delivery dedupe, and required-versus-optional
  joins.

The experiment does **not** try to prove that multi-agent systems are better. Under
the default assumptions coordination buys verified success at higher token cost and
lower latency; the sensitivity scenarios show how quickly that advantage erodes.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | AI/LLM engineer, agent-platform or orchestration engineer, backend engineer on agent systems, staff/principal candidates designing multi-agent or tool-heavy workflows |
| **Level** | Mid to senior; the accounting and failure-mode judgment is staff-level material |
| **Prerequisites** | Read `content/ai-agents-workflows.md` (multi-agent, orchestration, task/artifact contracts, budgets, cancellation, joins, shared state, verifier tests). `content/ai-agent-harness.md` is useful background for intent/idempotency. Comfort reading small JavaScript/ESM modules and `node:test` output; basic arithmetic for cost/latency tables; no prior multi-agent framework or Node test-runner experience required |

If you cannot yet explain why two agents sharing the same context can produce a
**correlated** wrong answer, why a timed-out cancellation is not a rollback, or why a
fencing token beats "check the lock before writing", read the chapter sections first.

---

## Prerequisites

- **Chapter reading:** the multi-agent, orchestration, task/artifact contracts, budgets/permissions, cancellation, join, shared-state, and correlated-verifier sections of `content/ai-agents-workflows.md`. `content/ai-agent-harness.md` is useful background for intent/idempotency/approval mechanics.
- **Tooling:** Node.js v22.22.1 (validated here; Node 20+ likely works). No install step, network, GPU, or API key; the lab uses Node built-ins only.
- **Skills:** comfortable reading small ESM modules and basic arithmetic; no prior Node test-runner or multi-agent framework experience required. Probability basics help with the chapter's expected-maximum and verifier-miss calculations but are not needed to run the lab.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the chapter's multi-agent and coordination sections | 20–30 min |
| Run the experiment and read the output wave by wave | 10–15 min |
| Read `src/scenarios.mjs` and `src/simulate.mjs`; hand-check one task's tokens/latency | 20–25 min |
| Read and run the mechanism drills; trace one budget and one fencing scenario | 15–20 min |
| Do the changed-constraint exercises (at least two) and record what moved | 25–35 min |
| Write the short "when would I coordinate?" answer with assumptions and limits | 10–15 min |
| **Total (self-study)** | **90–130 min** |

Running the existing experiment takes well under a second; the full test suite takes
roughly 1–2 seconds. A timed interview drill should use the chapter and your memo, not
the lab itself.

---

## Repository map

```text
labs/ai/multi-agent-coordination/
├── README.md                          # this file
├── fixtures/
│   └── expected-report.txt            # checked-in default CLI output (test-verified)
├── src/
│   ├── rng.mjs                        # pure hash-keyed deterministic draws
│   ├── scenarios.mjs                  # every invented parameter + scenario definitions
│   ├── coordination.mjs               # Budget, CancelScope, SharedState, joinAll
│   ├── simulate.mjs                   # single/coordinated runners, aggregation, report
│   └── run-experiment.mjs             # CLI (--seed, --json, --help)
└── tests/
    ├── coordination.test.mjs          # 23 mechanism tests
    └── experiment.test.mjs            # 18 determinism/accounting/tradeoff/CLI tests
```

---

## The synthetic experiment

### Workload

A task asks for **four independent field verdicts** (`f1`–`f4`), one per short source
document. Ground truth is known to the simulator (it is generated from the seed); a
field is either `easy` (60% prior) or `hard` (40%). A `blindSpot` flag marks a field
whose answer depends on stale evidence shared by producer and checker (10% prior on
easy fields, 45% on hard fields). There are **20 tasks × 4 fields = 80 field verdicts**.

- **Single agent:** one generalist context holds all four sources and processes fields
  sequentially. After every field it runs a self-check, and a caught error triggers one
  repair + recheck. Self-check shares the producer's context, so it inherits blind
  spots (`correlated` checker).
- **Coordinated agents:** a deterministic orchestrator plans, fans out one specialist
  per field in parallel (each with one source and a scoped instruction), joins with a
  deadline, verifies every field, runs at most one repair per caught error and always
  rechecks repaired fields, then merges the artifacts and returns a status. Specialists
  in the correlated scenario are identical; only the verifier changes.
- Both systems return one of three outcomes: **verified success** (marked verified and
  actually correct), **false accept** (marked verified but at least one final field is
  wrong), or **unverified** (the checker rejected the field at recheck, the join timed
  out, or a repair budget blocked the repair). `stopReason` records why.

### Fake-model parameters (all invented)

| Parameter | Value | Meaning in the simulation |
|---|---|---|
| Generalist error probability | easy 0.10, hard 0.40 | chance a produced verdict is wrong |
| Specialist error probability | easy 0.05, hard 0.20 | same, with a smaller scoped context |
| Repair error factor | 0.5× | one hinted repair attempt is half as likely to fail |
| Independent checker catch | easy 0.90, hard 0.75 | chance a checker catches a wrong verdict with fresh evidence |
| Correlated checker catch | 0 on blind-spot fields, otherwise independent rate | self-check or verifier sharing the producer's stale summary |
| Blind-spot prior | easy 0.10, hard 0.45 | fields where a correlated checker shares the producer's mistake |

**Common random numbers:** all four coordinated scenarios reuse the same
`(task, field)` draw for producing a verdict, for repair retries, and for check
randomness. The correlated/independent difference is therefore attributable to the
checker's blind-spot behavior, not to different random luck. The single-agent baseline
uses its own draw stream because it has a different role and only one production call
per field.

### Simulated per-call tokens and latency

`prompt`/`completion` are simulated tokens; `latencyMs` is a fixed simulated duration.
No call touches a network, model, or real clock.

| Call | prompt | completion | latency (ms) |
|---|---:|---:|---:|
| **Single agent** produce (`f1`–`f4`, each) | 1,000 | 120 | 700 |
| single self-check | 1,100 | 80 | 500 |
| single repair | 1,100 | 120 | 700 |
| single recheck | 1,100 | 80 | 500 |
| **Coordinated** plan | 800 | 200 | 250 |
| worker produce | 1,000 | 120 | 800 (straggler: 4,200) |
| verifier check | 900 | 80 | 450 |
| worker repair | 1,000 | 120 | 800 |
| verifier recheck | 900 | 80 | 450 |
| merge | 1,600 | 250 | 300 |

**Simulated cost units:** `1` unit per 1,000 prompt tokens and `3` units per 1,000
completion tokens. These are arbitrary accounting weights, not any provider's prices.
The root budget is deliberately loose; the only binding controls are the join deadline
(straggler scenario) and the worker token ceiling (tight-budget scenario).

**Latency model:** single-agent calls are sequential, so its task latency is the sum of
its calls. Coordinated stages are barriers: `plan + join wait + verify + (repair) +
(recheck) + merge`. Workers, verifiers, repairs, and rechecks each run in parallel, so
a stage costs its longest member. A timed-out join waits exactly `joinDeadlineMs`.

### Scenarios

| Scenario id | What changes | Question it isolates |
|---|---|---|
| `single-agent` | one generalist context, correlated self-check | What does the no-coordination baseline look like? |
| `coordinated-independent` | orchestrator + parallel specialists + independent verifier | What does coordination buy, and what does it cost? |
| `coordinated-correlated` | same, but the verifier shares worker blind spots | How much of the gain is verification independence? |
| `coordinated-straggler` | independent verifier; worker for a hard `f4` takes 4,200 ms; join deadline is 2,500 ms | What happens when a subtask misses the join deadline? |
| `coordinated-tight-budget` | independent verifier; each worker's child budget is 1,120 tokens (one call, no repair) | What does per-subtask budget propagation do to repair and cost? |

### Coordination controls exercised

- **Per-subtask budget propagation:** each worker gets a child `Budget` derived from the
  task root (normal: 2,400 tokens = produce + one repair; tight: 1,120 tokens = produce
  only). Verifiers get their own child budget. Child ceilings are clamped to the
  parent's unreserved headroom and deadlines cannot exceed the parent's.
- **Join with deadline and partial result:** all four fields are required. A worker
  beyond 2,500 ms is missing; its branch is cancelled at the deadline and the task
  returns an explicit `join_timeout` partial result instead of fabricating `f4`.
- **Cancellation tree:** each task has a root `CancelScope` and one child scope per
  worker. Timeout cancels only the straggler branch; the task root stays alive to
  report the partial result. The drills additionally test ancestor cancellation,
  child isolation, first-cancel-wins, and late-attached children.
- **One bounded repair + recheck:** a caught error gets one repair attempt, which is
  always rechecked; a task is marked verified only if every field passes. That is why
  the tight budget (which cannot fund a repair) leaves caught errors unverified.
- **Fencing and dedupe** are exercised by the mechanism drills (`SharedState`), not by
  the task simulation: the simulation is single-writer per field and does not model
  concurrent writers or duplicate delivery. Do not infer fencing behavior from the
  experiment's numbers.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1; any Node 20+ likely works, but this lab was
validated on v22.22.1):

```bash
node --version
# v22.22.1

# Default experiment (fixed seed 20261224, deterministic)
node labs/ai/multi-agent-coordination/src/run-experiment.mjs

# Full result as JSON, including per-task traces
node labs/ai/multi-agent-coordination/src/run-experiment.mjs --json

# Change only the seed (same assumptions, different synthetic fields)
node labs/ai/multi-agent-coordination/src/run-experiment.mjs --seed 7

# All tests
node --test labs/ai/multi-agent-coordination/tests/*.test.mjs
```

Or from inside the lab directory:

```bash
cd labs/ai/multi-agent-coordination
node src/run-experiment.mjs
node --test
```

### Expected experiment output

The default run is checked in at `fixtures/expected-report.txt` and asserted by
`tests/experiment.test.mjs`. It should match exactly:

```text
Synthetic single-agent vs coordinated-agents experiment — SIMULATED, not a benchmark
seed 20261224 | 20 tasks x 4 fields = 80 field verdicts (easy=56, hard=24; blind spots=23)
Cost units are invented: 1 per 1k prompt tokens, 3 per 1k completion tokens. Latency is simulated, not measured.

scenario                    verified  false_acc unverified  mean_cost  mean_tok  mean_calls  mean_ms  p95_ms
single-agent                   50.0%      45.0%       5.0%      12.06     10280         8.9     5340    6000
coordinated-independent        80.0%      10.0%      10.0%      14.38     11775        10.5     2113    3050
coordinated-correlated         75.0%      15.0%      10.0%      14.25     11670        10.4     2050    3050
coordinated-straggler          70.0%       5.0%      25.0%      12.87     10516         9.4     2240    3050
coordinated-tight-budget       65.0%      10.0%      25.0%      13.75     11250        10.0     1800    1800

Coordination events (per scenario):
  single-agent: repairs=9, repairs_skipped_budget=0, join_timeouts=0, cancelled_subtasks=0
  coordinated-independent: repairs=5, repairs_skipped_budget=0, join_timeouts=0, cancelled_subtasks=0
  coordinated-correlated: repairs=4, repairs_skipped_budget=0, join_timeouts=0, cancelled_subtasks=0
  coordinated-straggler: repairs=4, repairs_skipped_budget=0, join_timeouts=4, cancelled_subtasks=4
  coordinated-tight-budget: repairs=0, repairs_skipped_budget=5, join_timeouts=0, cancelled_subtasks=0

Stop reasons:
  single-agent: verification_failed=1, verified=19
  coordinated-independent: verification_failed=2, verified=18
  coordinated-correlated: verification_failed=2, verified=18
  coordinated-straggler: join_timeout=4, verification_failed=1, verified=15
  coordinated-tight-budget: repair_budget_exhausted=5, verified=15
```

Columns: `verified` = verified success rate; `false_acc` = false accepts / all tasks
(a subset of the tasks marked verified); `unverified` = tasks not marked verified;
`mean_cost` = simulated cost units per task; `mean_tok` = simulated tokens per task;
`mean_calls` = simulated model calls per task; `mean_ms` and `p95_ms` = simulated task
latency (p95 is nearest-rank over 20 tasks, so it is the second-largest value and coarse
by construction). `--json` adds `p50`, `max`, raw totals, suite composition, full
assumptions, and every per-task field trace.

### Expected test result

From the repository root:

```bash
node --test labs/ai/multi-agent-coordination/tests/*.test.mjs
```

Expected summary: **41 tests, 41 pass, 0 fail, 0 skipped, 0 cancelled** (about 1–2 s).
The two suites are:

| Suite | Tests | What it proves |
|---|---:|---|
| `tests/coordination.test.mjs` | 23 | budget attenuation/reservation/release/deadline, cancellation propagation, fencing/dedupe/conflict, required/optional joins |
| `tests/experiment.test.mjs` | 18 | determinism, pinned suite and headline results, common random numbers, verifier-independence subset, straggler/budget behavior, accounting identities, fixture and CLI behavior |

`node --test` from inside the lab directory discovers the same 41 tests.

---

## How to read the default results

These are outputs of the invented parameters, not facts about real systems. For **this
seed and these assumptions**:

1. **Coordination raised verified success from 10/20 to 16/20 and cut false accepts from
   9 to 2, at about 19% more cost units (12.06 → 14.38) and 60% lower mean simulated
   latency (5,340 → 2,113 ms; 2,112.5 exact).** The correctness gain comes from two separate
   mechanisms: lower specialist error rates (context isolation) and an independent
   checker catching more of the remaining errors. The latency gain comes from parallel
   workers, not from correctness. The cost increase comes from planning, verification,
   merge, and repairs.
2. **The correlated verifier erodes the gain.** It uses the same worker error draws as
   the independent scenario, so the only difference is shared blind spots. Verified
   success falls 16 → 15 and false accepts rise 2 → 3; task `t01`/`f1` is caught and
   repaired under independent verification but missed under the correlated checker. "More
   agents" did not fix correlation; the checker's independence did. The experiment's
   unit test also asserts that every correlated catch is a subset of the independent
   catches for this seed.
3. **The straggler converts repairs into lost tasks.** Tasks `t04`, `t09`, `t14`, and
   `t17` have a hard `f4`, whose worker takes 4,200 ms and misses the 2,500 ms join
   deadline. Each times out at `250 + 2500 = 2750 ms` after only planning and four
   worker calls; its `f4` artifact is missing, its other fields are never verified, the
   branch is cancelled, and the task returns an unverified `join_timeout` partial
   result. Verified success drops to 14/20 and unverified rises to 5/20. Mean cost is
   numerically *lower* than the independent scenario (12.87 vs 14.38) because timed-out
   tasks skip verification, repair, and merge — **cancelled attempted work is not free
   accounting-wise and saved work is not success**. The deadline caps latency but
   spends correctness when the required field is the straggler.
4. **The tight subtask budget binds on repair.** With a 1,120-token worker budget, a
   worker can afford its produce call but not the 1,120-token repair call. Five caught
   errors have no repair headroom (`repairs_skipped_budget=5`), so those fields stay
   unverified and verified success falls to 13/20 (65%), while mean cost is 13.75 and
   mean latency is 1,800 ms because the repair/recheck stages never run. Reserving
   repair budget is part of buying correctness; a tighter ceiling is a policy choice,
   not a free win.
5. **p95 is coarse and not a universal win.** Independent, correlated, and straggler
   all have p95 = 3,050 ms because any task needing a repair pays
   `250 + 800 + 450 + 800 + 450 + 300 = 3,050 ms`; timed-out tasks are 2,750 ms. Single
   agent's p95 is 6,000 ms. With 20 tasks and one seed, do not treat a one-value p95
   difference as statistically established.

**What would change the conclusion?** Make specialists no more accurate than the
generalist, make the checker highly correlated with workers, add verification/merge
overhead, make subtasks dependent, or make stragglers common. The exercises below let
you change the parameters and watch which direction breaks.

---

## Mechanism drills (`tests/coordination.test.mjs`)

The experiment uses the budget tree and join/cancellation primitives; the drills test
the contracts directly, including cases the simulation does not exercise.

| Area | Primitives | Tests | Invariants exercised |
|---|---|---:|---|
| Per-subtask budgets | `Budget`, `BudgetExceededError` | 8 | child ceilings clamp to parent's unreserved headroom; siblings cannot oversubscribe; child deadlines never exceed parent's; all-or-nothing spend with the exhausted dimension; parent direct spend cannot eat child reservations; unused reservation released on close; parent spend updated only on close; open-child close rejected; closed nodes reject spend/derivation |
| Cancellation trees | `CancelScope`, `CancelledError` | 4 | root cancel reaches descendants; child cancel isolates parent/siblings; first cancel wins; later ancestor cancel preserves earlier child reason/timestamp; idempotent repeats; late-attached children born cancelled and inherit root cause; `throwIfCancelled` is checked before side effects |
| Shared-state fencing/dedupe | `SharedState`, `LeaseHeldError`, `StaleFenceError`, `DeliveryConflictError` | 6 | live lease blocks claim; expiry grants a higher fence; stale writer rejected after takeover; duplicate delivery of same attempt/fence/payload applied once and deduped; conflicting payload on same fence rejected; commit requires current owner/fence; new lease creates a new version only through its own fence; stale repeat loses to newer fence |
| Joins and timeouts | `joinAll` | 5 | required straggler makes join incomplete at deadline; optional straggler reported without failing join; deadline boundary inclusive; elapsed = last completion or deadline; deterministic tie-break; empty join immediate; invalid inputs rejected |

Two modeling notes that matter when reading the drills:

- **Fencing vs lease expiry:** `SharedState.commit` accepts the current fence holder
  even if its lease has expired, because no newer claim has superseded it. Expiry only
  *allows* a takeover; a new `claim` increments the fence, after which the old holder is
  stale. That is the fencing-token contract: storage rejects tokens older than the
  latest granted fence.
- **Cancellation is not rollback:** a cancelled scope stops future checks, but a
  committed effect stays committed. Compensation/reconciliation is the chapter's
  idempotency and recovery material, not something `CancelScope` does.

---

## Exercises (changed constraints)

Work on a scratch copy or accept that the pinned tests and fixture will fail until you
update them. If you change `src/scenarios.mjs`, update `EXPECTED` in
`tests/experiment.test.mjs`, regenerate `fixtures/expected-report.txt`, and refresh the
README table as one deliberate change; never edit only the expected output to make a
test pass.

1. **Correlation is the lever.** Set both blind-spot priors to 0 and run the
   correlated scenario (or explain by hand what happens): the correlated and
   independent scenarios should produce identical per-task outcomes, costs, and
   latencies because their draws and catch rates now match (only the scenario id
   differs). Then set them to 1.0 and describe what remains of the coordination gain.
2. **Is the specialist advantage real?** Set specialist error rates equal to
   generalist rates. Does coordination still beat the single agent on verified success?
   Which terms determine the answer (checker independence, parallel latency, extra
   calls)?
3. **Budget headroom.** In the tight-budget scenario, workers get 1,120 tokens. Raise
   that to 2,240, then to 2,400. Explain the effect on repairs attempted, verified
   success, mean cost, and mean latency. If your per-task cap were 10,000 tokens, how
   much repair headroom would you reserve per subtask, and what would you give up?
4. **Join policy.** Shorten `joinDeadlineMs` (for example, the straggler scenario with
   a 2,000 ms deadline), or change the join logic in a copy so `f4` is optional rather
   than required. Compare returning three verified fields plus an explicit gap against
   failing the whole task. Which policy would you use for a refund decision versus a
   research summary, and why?
5. **Design a correlated-verifier test.** A parameter flag is not a test. Sketch a test
   that injects known wrong verdicts (with and without a shared blind spot) and measures
   checker detection rate, false-accept rate, and agreement with an independent
   evidence checker. State the denominator, sample size, and what a high agreement
   number would *not* prove. This is the chapter's "correlated-verifier tests" section
   applied to a concrete verifier.
6. **Map to protocols.** A2A models a task with `contextId`, `taskId`, states
   (`SUBMITTED`, `WORKING`, `COMPLETED`, `FAILED`, `CANCELED`, `REJECTED`,
   `INPUT_REQUIRED`, `AUTH_REQUIRED`), artifacts, and `CancelTask`; MCP models
   agent-to-tool/resource calls, with long-running work moved to an extension in the
   2026-07-28 revision. Draw the boundary for this lab: which fields are protocol-level
   and which are still your application's task/artifact contract, authorization, budget
   policy, and acceptance criteria?

---

## Rubric

Use this to self-assess or to structure an interview answer. Levels are cumulative.

| Criterion | 1 — Recall | 2 — Working | 3 — Interview-ready |
|---|---|---|---|
| **Coordination mechanisms** | Names orchestrator/handoff, budget, cancellation, join, fencing, verifier independence | Explains each with an invariant and a failure it prevents; distinguishes cancellation from rollback and fencing from lease expiry | Applies them to a concrete design, chooses policies (required vs optional, repair headroom, ownership), and names the state/transition records needed |
| **Experiment literacy** | Runs the lab and reads the table | Hand-checks one task's tokens/cost/latency; explains common random numbers, the three outcomes, and why timed-out cost can be lower | States which conclusions are parameter-dependent, which are modeling artifacts, and what a real benchmark would need to establish them |
| **Failure diagnosis** | Identifies the correlated-verifier and straggler rows | Predicts which tasks/fields fail and ties each to the mechanism (`t01/f1`, hard `f4` timeouts, 5 skipped repairs) | Proposes a fix for each (independent evidence, optional field/partial policy, reserved repair budget) with its cost and residual risk |
| **Design judgment** | Says multi-agent is not a default | Names conditions where coordination pays and where a single agent or deterministic workflow wins | Quantifies the tradeoff, states three assumptions that would flip it, and refuses to infer real-world benefit from the lab |
| **Evidence & limits** | Ran the commands | Ran tests and default experiment; results match the fixture | Records outputs, seeds, changed assumptions, and residual limitations; does not quote synthetic numbers as benchmark evidence |

**Interview-ready bar:** level 2 on every row, level 3 on at least three rows, plus one
changed-constraint experiment with observed numbers. A strong answer can also explain
why the correlated scenario's result is *not* evidence that verification is useless —
it identifies when verification is not independent enough.

---

## Required evidence

Keep or submit:

1. **Reproduction:** terminal output of `node --version`, the default
   `node labs/ai/multi-agent-coordination/src/run-experiment.mjs`, and
   `node --test labs/ai/multi-agent-coordination/tests/*.test.mjs` (41 pass). The
   default report should match `fixtures/expected-report.txt`.
2. **One hand-checked task:** choose any task from `--json` output and derive its
   tokens, cost units, calls, and latency from the parameter table. For example, a
   coordinated task with no repair uses `plan + 4 workers + 4 verifiers + merge`
   (`1,000 + 4×1,120 + 4×980 + 1,850 = 11,250`) tokens and
   `250 + 800 + 450 + 300 = 1,800 ms`; a task with one caught error adds the repair
   call (`1,000 + 120`) plus the recheck call (`900 + 80`) = `2,100` tokens, and
   `800 + 450 = 1,250 ms`, for `13,350` tokens and `3,050 ms` total. Show your
   arithmetic.
3. **Two changed-constraint runs:** which parameter you changed, the exact command, the
   before/after metrics, and whether the direction of the tradeoff changed. If you edit
   the pinned assumptions, include the updated snapshot/fixture changes.
4. **A short written answer (about one page):** "When would I use a coordinated
   multi-agent design for this workload, and when would I not?" Include the
   correctness/cost/latency tradeoff, the correlated-verifier and straggler failure
   modes, the budget policy you would set, and at least three assumptions that would
   change your conclusion.
5. **A 60-second spoken version** plus two follow-ups you would expect: "How do you
   know the verifier is independent?" and "A required subtask misses its join deadline —
   what does the user see?"

---

## Residual limitations and assumptions

**Synthetic by construction.** There are no real models, tools, services, network
calls, or wall-clock measurements. The error rates, catch rates, token counts, latencies,
and cost weights are invented so the arithmetic can be checked; they are not calibrated
to any provider, benchmark, or workload. Numbers must be labeled simulated and must not
be cited as evidence about real multi-agent systems.

**Error and verification model.**

- Errors are independent Bernoulli draws with fixed per-field probabilities; there is
  no task-level difficulty, domain structure, multi-turn correction, ambiguity, or
  context compression. Hard/easy and blind spot are the only field traits.
- Shared blind spots are modeled as a bit: a correlated checker has a 0% catch rate on
  those fields and the independent rate elsewhere. Real correlation is continuous,
  asymmetric, and can affect error *generation* too, not just detection.
- Verification always inspects every field; a caught error gets one repair and one
  recheck; there is no second repair, no escalation, no human review, and no adaptive
  verifier. Repair hints are abstracted into a 0.5× error factor.
- `false_accept` means a task was marked verified while at least one field is wrong;
  the model does not penalize false accepts more heavily than unverified failures, which
  a real release policy would.

**Workload and systems model.**

- The task suite is 20 tasks × 4 independent fields for one seed. Rates are quantized
  in 5% steps; p95 is the second-largest of 20 simulated latencies; there are no
  repeated trials, confidence intervals, or significance tests. The lab is an
  accounting/sensitivity exercise, not an inferential experiment.
- Subtasks are independent by construction; the single agent's context load is
  represented only by higher fixed error rates. Parallel stages are barriers with
  fixed durations: no queueing, rate limits, variable tool I/O, network jitter, retries
  from transient errors, GPU contention, or adaptive concurrency.
- Workers, verifiers, and the orchestrator are fake deterministic functions; no
  framework, model API, or protocol is exercised. The experiment does not model
  malformed artifacts, schema violations, partial artifacts, or streaming.

**Coordination primitives.**

- `Budget`, `CancelScope`, `SharedState`, and `joinAll` are in-memory teaching
  implementations. They assume atomic local operations; real deployments need
  transactional compare-and-set, durable logs, process/thread cancellation, and
  reconciliation. No real timers or clocks are used.
- The experiment wires the budget tree, the join deadline, and straggler-branch
  cancellation. It does **not** wire `SharedState` fencing/dedupe or deep cancellation
  trees into the task simulation; those are covered only by the mechanism drills.
  The lab therefore cannot show how a stale writer changes end-to-end metrics.
- Cancellation stops future checks in the model; it does not kill processes or undo
  committed work. Compensation, human approvals, intent/idempotency records, and
  audit are out of scope and belong to the chapter's harness and recovery material.
- `SharedState` dedupes on `(key, attemptId, fence, payloadHash)` and models a
  single-key single-writer store; multi-key transactions, multi-tenant isolation,
  authorization, and cross-writer conflict resolution are not modeled. Lease expiry
  alone does not reject a still-current writer; a newer claim does.

**Cost and latency accounting.**

- Cost units cover simulated model call tokens only. They exclude orchestrator
  infrastructure, queued/running compute, transport retries, observability/eval cost,
  human review, engineering maintenance, and the cost of wrong or late answers.
- Latency excludes real network, queueing, tool execution (except as folded into the
  fixed worker duration), and client rendering. "Mean latency" is simulated stage
  arithmetic, not a service-level expectation.
- The root budget is deliberately loose; only the join deadline and tight worker token
  budget bind. The simulated worker that times out is still charged for its produce
  call, a conservative simplification of cancellation accounting.

**What this lab is not.** It is not a production coordinator, a benchmark harness, a
statistical evaluation, or evidence that adding agents helps. It is a reproducible
place to check that your mental accounting of correctness, cost, and latency matches
the mechanisms you claim.
