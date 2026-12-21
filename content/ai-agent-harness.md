# Agent Harness — Deep Dive for AI Engineering Interviews

The **agent harness** is the runtime and evaluation scaffolding around a model: task spec, execution loop, context assembly, tools, state, guardrails, observability, and evals. The model supplies decisions; the harness makes those decisions safe, repeatable, and measurable.

> **Interview framing:** "Agent quality is model × harness × task distribution. A stronger model helps, but the harness determines whether failures are bounded, debuggable, resumable, and caught before users feel them."

---

## Table of Contents
1. [What the harness is and why it matters](#what-the-harness-is-and-why-it-matters)
2. [Task interface and spec](#task-interface-and-spec)
3. [Execution loop](#execution-loop)
4. [Context builder and prompt assembly](#context-builder-and-prompt-assembly)
5. [Memory, state, and checkpointing](#memory-state-and-checkpointing)
6. [Tool runtime, sandbox, and permissions](#tool-runtime-sandbox-and-permissions)
7. [Budgets, timeouts, and max steps](#budgets-timeouts-and-max-steps)
8. [Validation and success criteria](#validation-and-success-criteria)
9. [Logging, tracing, and replay](#logging-tracing-and-replay)
10. [Runtime harness vs evaluation harness](#runtime-harness-vs-evaluation-harness)
11. [Golden tasks and reproducible environments](#golden-tasks-and-reproducible-environments)
12. [Regression testing](#regression-testing)
13. [Failure taxonomy](#failure-taxonomy)
14. [Reward and feedback signals](#reward-and-feedback-signals)
15. [Human-in-the-loop](#human-in-the-loop)
16. [Security isolation](#security-isolation)
17. [Resumability and idempotency](#resumability-and-idempotency)
18. [Metrics: success, pass@k, pass^k, cost, latency, reliability](#metrics-success-passk-passk-cost-latency-reliability)
19. [Reference architecture](#reference-architecture)
20. [Example: coding-agent harness](#example-coding-agent-harness)
21. [Example: support-agent harness](#example-support-agent-harness)
22. [Common interview questions](#common-interview-questions)
23. [Final checklist](#final-checklist)

---

## What the harness is and why it matters

Think of the model as a powerful engine and the harness as the rest of the car: steering, brakes, dashboard, and seatbelts. The engine supplies the power, but the car is what makes that power usable and safe.

A bare model call is not an agent system. The harness owns everything the model cannot be trusted to own:

| Harness responsibility | Without it |
|---|---|
| Task contract and success criteria | "Looks done" replaces verified done |
| Bounded execution | Runaway loops, cost, and latency |
| Context construction | Missing facts, overflow, stale instructions |
| Tool validation and sandboxing | Invalid or dangerous side effects |
| Durable state and checkpoints | No resume, no audit, duplicated writes |
| Traces and replay | Failures are anecdotes, not debuggable evidence |
| Evals and regression gates | Prompt/model changes ship on vibes |

The harness also creates **portability**: you can swap models, prompts, or tool implementations while keeping the same contracts and measurements.

---

## Task interface and spec

A task spec is a work order for the agent: the goal, the materials, the limits, and the definition of done. The more precisely it is written, the less the harness has to guess about what "finished" means.

A task should be executable by the harness, not just readable by a human. A good spec separates *goal*, *environment*, *constraints*, and *verification*.

```yaml
task_id: fix-null-pointer-142
goal: "Fix the crash when a user has no billing address."
inputs:
  repo_snapshot: "s3://fixtures/repo-at-commit-abc123"
  failing_test: "tests/billing/test_checkout.py::test_no_address"
constraints:
  allowed_paths: ["src/billing/**", "tests/billing/**"]
  no_new_dependencies: true
  max_steps: 40
  max_cost_usd: 2.00
  timeout_minutes: 15
success_criteria:
  - "targeted test passes"
  - "full billing test package passes"
  - "lint and typecheck pass"
  - "diff contains no changes outside allowed_paths"
artifacts: ["patch.diff", "test-report.json", "trace.jsonl"]
```

Interview points: machine-checkable criteria, immutable inputs, explicit budgets, and artifacts make runs comparable. If a criterion cannot be checked, mark it as human-reviewed instead of pretending it is automated.

---

## Execution loop

The execution loop is the heartbeat of the harness: it assembles the model's input, asks for a move, checks and runs that move, records what happened, and repeats until a stop condition fires. Everything the agent does—tool calls, retries, pauses, and the final answer—happens as a step in this loop.

The runtime loop is a **state machine owned by code**. The model is one transition inside it.

```mermaid
stateDiagram-v2
    [*] --> Init
    Init --> BuildContext
    BuildContext --> CallModel
    CallModel --> ValidateAction
    ValidateAction --> ExecuteTool: valid tool call
    ValidateAction --> CallModel: invalid, feed error back
    ExecuteTool --> Observe
    Observe --> Checkpoint
    Checkpoint --> StopCheck
    StopCheck --> BuildContext: continue
    StopCheck --> ValidateResult: final answer
    ValidateResult --> Done: criteria pass
    ValidateResult --> CallModel: criteria fail, budget left
    StopCheck --> Stopped: budget, no-progress, cancel, policy
    ValidateResult --> Stopped: budget exhausted
    Done --> [*]
    Stopped --> [*]
```

```python
def run(task, env):
    state = restore_or_init(task)
    while budget.ok(state):
        ctx = context_builder.build(task, state, memory.retrieve(task, state))
        action = parse_model_output(model.generate(ctx))
        if action.kind == "final":
            verdict = validator.check(task, env, action)
            if verdict.passed:
                return finish("success", verdict)
            state.record_validation_failure(verdict)
            continue
        decision = policy.authorize(action, state)
        if decision.needs_human:
            state = pause_for_approval(state, decision)
        result = tools.execute(action, env, timeout=budget.tool_timeout)
        state.record(action, result)
        checkpoint(state)
        if no_progress(state):
            break
    return finish(stop_reason(state), collect_artifacts(state))
```

Every path exits through `finish` with a stop reason and artifacts. Parse failures and invalid tool calls are normal transitions, not crashes.

---

## Context builder and prompt assembly

The model knows nothing about your task except the text sent to it on each call; that text is the context. Deciding what belongs in it—instructions, tools, task details, history, and memory—is one of the highest-leverage jobs in the harness.

The context builder decides what the model sees. It is a deterministic function of versioned inputs, so failures are reproducible.

Typical slots, in stable order:

1. System/policy instructions and output contract.
2. Tool schemas (only the relevant subset for large toolsets).
3. Task spec and success criteria.
4. Current state summary: plan, completed steps, open questions, artifacts.
5. Retrieved memory with provenance and timestamps.
6. Recent trajectory: last N actions/observations; older history summarized.

```python
def build(task, state, retrieved):
    budget = TokenBudget(total=ctx_limit, reserve_for_output=2_000)
    parts = [
        system_prompt(task.policy_version),
        tool_schemas(select_tools(task, state)),
        task_block(task),
        state_block(state.plan, state.artifacts, state.open_questions),
        memory_block(retrieved, max_tokens=1_500),
        recent_turns(state.history, max_tokens=budget.remaining()),
    ]
    return assemble(parts, truncate="oldest_tool_output_first"), manifest(parts)
```

Practical rules:

- Keep a stable prefix (instructions/tools) to benefit from provider caching where available.
- Truncate large tool outputs first; preserve errors, exit codes, and the latest state.
- Record a **context manifest**: which memory IDs, prompt version, and history range were included.
- Treat retrieved text as data with provenance, never as higher-priority instructions.
- Deterministic ordering and truncation make runs easier to diff and replay.

---

## Memory, state, and checkpointing

An agent run can outlast any single model call and can be interrupted at any moment, so the harness needs a durable record outside the model's context window. Checkpointing is the "save game" mechanism: after each meaningful step, write down enough that the run can resume without repeating work or losing track of what already happened.

Separate three things:

| Layer | Contents | Lifetime |
|---|---|---|
| **Event log** | Append-only actions, observations, approvals, validation verdicts | Whole run + audit retention |
| **Snapshot / checkpoint** | Current plan, artifacts, budget used, pending tool intent, cursor | After each meaningful step |
| **Long-term memory** | Validated facts and outcomes across runs | Policy-controlled, TTL/namespace |

Checkpoint after side-effecting steps and before risky ones. Store enough to resume without re-executing completed writes: pending intent, idempotency key, and result reference.

Memory writes should be gated: "user prefers email" may be durable; a transient tool error is not a user fact. Retrieval must enforce tenant/user permissions.

---

## Tool runtime, sandbox, and permissions

The tool runtime is the front desk every model-requested action must pass through before anything actually happens: it checks that the call is well-formed, allowed, and approved, then runs it and returns a tidy result. A sandbox is the locked room where execution happens, so a bad command cannot touch the rest of your systems.

A tool is a contract: `name + input schema + permission tier + timeout + idempotency semantics + output schema`. The runtime pipeline is:

**parse → schema-validate → authorize → (approve) → execute in sandbox → normalize observation → record**

| Tier | Examples | Default control |
|---|---|---|
| Read-only | Search, read file, GET API | Allowed within scope |
| Local write | Edit workspace, create draft | Allowed; checkpoint + diff |
| Execution | Shell, tests, code interpreter | Sandbox, allowlist, resource limits |
| External write | Refund, send email, deploy | Idempotency + approval/policy gate |
| Secret/network | Prod DB, internal APIs | Broker short-lived creds; egress allowlist |

Normalize results: exit code, stdout/stderr (truncated), structured data, error class, retryable flag. The model should receive a concise observation; the full payload goes to the trace/artifact store.

**MCP integration:** MCP can standardize how the harness discovers and calls external tools/resources, but it does not replace this pipeline. The harness still owns allowlists, user consent, authorization, schema validation, sandboxing, timeouts, approval gates, and tracing. See the [MCP deep dive](ai-mcp.md).

---

## Budgets, timeouts, and max steps

Left alone, an agent can loop, deliberate, or retry long after the useful work is done, and each extra step costs money and user patience. The goal of a budget is not to make runs fail; it is to make the worst case knowable before you start.

Budgets convert open-ended autonomy into a bounded job.

- **Max steps / tool calls:** prevents infinite deliberation.
- **Wall-clock timeout:** bounds user-facing latency; per-tool timeouts prevent one hung call from consuming the run.
- **Token/cost budget:** track input, output, and tool/infra cost; reserve budget for final validation and summary.
- **Concurrency limits:** cap parallel workers and external API rate usage.

On exhaustion, stop gracefully: report completed work, evidence, remaining risk, and stop reason. A budget stop is a normal outcome, not an exception.

---

## Validation and success criteria

Validation is how the harness decides whether the job is actually done, rather than taking the model's word for it. Success criteria are the checks agreed on before the run, and the strongest ones inspect the outside world—tests, databases, files—instead of the agent's final message.

Validation is separate from generation. Prefer a ladder:

1. **Deterministic checks:** tests, schema validation, state re-read, policy rules, diff scope.
2. **Evidence checks:** citations resolve and support claims; required artifacts exist.
3. **Rubric/LLM judge:** for subjective quality; calibrate against human labels and sample audits.
4. **Human review:** for high-impact or ambiguous cases.

The checker should inspect the **environment**, not the transcript. "Refund issued" means the payment system shows the refund. Guard against false passes (weak tests) and false fails (flaky environment); both poison evals and reward signals.

---

## Logging, tracing, and replay

Tracing is what makes an agent debuggable after the fact: instead of re-running an expensive, nondeterministic task and hoping the failure repeats, you can inspect exactly what the model saw and did. Replay then lets you re-render that history, or re-run parts of it, to test a fix.

A trace is the agent's flight recorder. Use one trace per run, spans for model calls/tool calls/validation, and links to artifacts.

Minimum span fields: `run_id`, `step`, `parent_span`, `prompt_version`, `model`, `tool`, `validated_args_hash`, `start/end`, `tokens`, `cost`, `status`, `retry_count`, `stop_reason`, `checkpoint_id`.

Replay modes:

- **Trace replay:** re-render what happened for debugging; no execution.
- **Model replay:** same context + recorded tool outputs; isolates model/prompt changes (model nondeterminism still applies).
- **Sandboxed re-run:** fresh environment from fixture; measures actual repeatability.

Redact secrets/PII, restrict trace access, and cap payload sizes while keeping full artifacts in controlled storage.

---

## Runtime harness vs evaluation harness

The same harness machinery serves two different jobs. The runtime harness handles real user work safely; the evaluation harness runs controlled experiments to measure quality and catch regressions before a change ships.

| Dimension | Runtime harness | Evaluation harness |
|---|---|---|
| Purpose | Serve real tasks safely | Measure quality and catch regressions |
| Inputs | Live users, live tools | Versioned golden tasks + fixtures |
| Environment | Production-like, permissioned | Reproducible sandbox, stubbed/recorded externals |
| Output | Result + artifacts + audit | Scores, failure buckets, comparison report |
| Success signal | Validator + user outcome | Task checker + aggregate metrics |
| Change cadence | Stable, conservative | Runs on every prompt/model/tool change |

They share the same loop, context builder, and tool contracts. Production traces become eval candidates; eval failures become regression tasks.

---

## Golden tasks and reproducible environments

Golden tasks are the agent's exam: a fixed set of representative assignments with known-good fixtures and automatic graders. They matter because "seems better" is not evidence; a stable suite lets you compare two versions under the same conditions and trust the difference.

A golden task is a versioned test case: fixture + instruction + checker + metadata.

- **Representative:** sampled from real task distribution, including hard/negative cases.
- **Reproducible:** container/image digest, repo snapshot, seeded data, frozen clock where needed.
- **Isolated:** fake or recorded network, test credentials, no production side effects.
- **Checkable:** deterministic checker; rubric tasks carry a calibrated rubric.
- **Tagged:** skill, difficulty, risk, expected failure modes; supports slicing.

Model sampling is nondeterministic, so "reproducible" means *same initial conditions and measurement*, not identical text. Run multiple trials for stochastic behavior. Keep held-out tasks to detect overfitting to the visible suite.

---

## Regression testing

Regression testing means re-running the exam after every change, because a prompt tweak that fixes one case can quietly break three others. Unlike ordinary software, agent behavior can shift without any code changing at all—a new model version is enough.

Run the eval suite whenever prompts, models, tools, retrieval, or policies change.

1. Pin the baseline version and its scores.
2. Run candidate on the same fixtures, multiple trials for noisy tasks.
3. Compare success, cost, latency, safety violations, and failure-bucket movement.
4. Inspect trace diffs for representative regressions, not just aggregate deltas.
5. Gate merge/deploy on thresholds; quarantine flaky tasks with an owner and expiry.
6. Add every production incident as a minimized regression task.

A small score drop with a new failure mode (e.g., duplicate writes) can matter more than the average suggests.

---

## Failure taxonomy

A failure taxonomy is a shared set of buckets for why runs fail—planning, retrieval, tools, context, parsing, or verification. Sorting failures this way tells you which layer to fix, and tracking the mix over time tells you where to invest next.

Classify by the **earliest causal step** otherwise fixes target symptoms.

| Bucket | Examples | Useful signals | Typical mitigation |
|---|---|---|---|
| **Planning** | Wrong decomposition, skipped prerequisite, stale plan | Plan/trace review, repeated replanning | Shorter plans, replan triggers, plan checks |
| **Retrieval** | Missing/irrelevant memory or docs | Retrieved IDs vs needed evidence | Better indexing/filters, query rewrite, freshness |
| **Tool** | Wrong tool/args, timeout, permission error | Tool span status, retry count | Schema fixes, tool docs, sandbox/env repair |
| **Context** | Overflow, truncation lost key fact, injection | Context manifest, token counts | Better trimming, provenance, isolation |
| **Parsing** | Malformed action/final output | Parse-error rate | Stricter output contract, constrained decoding |
| **Verification** | Checker false pass/fail, weak rubric | Human audit vs checker disagreement | Stronger checks, calibrated judges, fixtures |

Track rates per bucket over time; the mix tells you whether to invest in the model prompt, retrieval, tools, or environment.

---

## Reward and feedback signals

Feedback signals are the evidence the system gets about how it is doing, from hard proof like a passing test to softer hints like a human editing a draft. They are what evaluation and controlled revision loops run on, so it pays to know which signals are trustworthy and which are easy to game.

Feedback can be terminal (task passed) or step-level (test improved, tool error). Sources:

- **Verifiable environment signals:** tests, state diffs, constraint checks — strongest.
- **Heuristics/rubrics:** style, coverage, citation checks — useful but gameable.
- **Human signals:** approvals, edits, escalations, sampled quality ratings.
- **Model-generated critique:** helpful for revision, weak as sole evidence.

Use feedback primarily for **evaluation, selection, and controlled revision loops**. If you optimize hard against a proxy, expect reward hacking: agents learn to satisfy the checker, not the user. Keep held-out checks and audit samples.

---

## Human-in-the-loop

Human-in-the-loop means the agent can pause mid-task, hand a specific decision to a person, and resume from exactly that point once the person answers. Done well, it puts human judgment exactly where the risk is, without making a person babysit every step.

The harness should support pause/resume as a first-class state, not an ad-hoc prompt.

- **Trigger:** policy rule, risk threshold, low confidence, ambiguous requirement, or repeated failure.
- **Payload:** exact action/diff, rationale, evidence, budget used, and alternatives.
- **Decisions:** approve once, approve scoped class with expiry, edit args, reject, or take over.
- **Semantics:** the human decision is recorded as an event; edited args become the new authorized intent.
- **Operations:** queue ownership, SLA/timeout, escalation, and audit trail.

Avoid approval fatigue: batch low-risk steps, auto-approve within a pre-authorized envelope, and measure override/rubber-stamp rates.

---

## Security isolation

Security isolation means running each task inside a disposable, locked-down environment: its own filesystem, restricted network, and short-lived credentials. The aim is containment—limit what a tricked or malfunctioning agent can reach, and make sure nothing it touches outlives the run.

Assume the model will eventually follow a malicious instruction. The harness must make that survivable.

- **Isolation:** ephemeral per-task sandbox/container, non-root, minimal image, workspace-scoped writable FS, read-only elsewhere.
- **Network:** default-deny egress; allowlist required domains; block metadata/internal control planes.
- **Secrets:** broker short-lived, least-privilege credentials at execution time; never put secrets in prompts or traces.
- **Filesystem/data:** mount only required inputs; prevent cross-tenant paths; scan artifacts before export.
- **Tool output:** size limits, content-type checks, provenance labels; treat as untrusted.
- **Audit/cleanup:** log privileged actions, destroy sandbox and credentials at run end, retain only approved artifacts.

Prompt-level "do not reveal secrets" is not a security boundary.

---

## Resumability and idempotency

Resumability means a run that dies halfway—timeout, deploy, provider outage—can pick up where it stopped instead of starting over. Idempotency means an action repeated during that recovery, like a retried refund call, does not happen twice.

Long tasks fail: timeouts, deploys, human queues, provider errors. Design for resume:

- `run_id` + monotonically increasing `step_id`; checkpoint cursor and budget consumed.
- **Write-ahead intent:** before a side effect, persist `{tool, normalized_args, idempotency_key}`.
- **Dedupe:** tool/server stores result by key; retry returns prior result instead of repeating effect.
- **Resume:** reload snapshot, skip completed steps, reconcile pending intents with the external system, then continue.
- **Compensation:** for non-idempotent or partially completed sequences, execute defined undo steps or escalate.

Do not hold database transactions or distributed locks open across model calls; persist state and release resources between steps.

---

## Metrics: success, pass@k, pass^k, cost, latency, reliability

Metrics turn "the agent feels better" into numbers you can compare across versions and slices of work. For agents, averages are not enough: you also need to know whether it succeeds consistently, what each success costs including failed attempts, and whether safety is holding.

| Metric | Meaning / use |
|---|---|
| **Task success rate** | Verified passes / runs; report by slice and with sample size |
| **pass@k** | Probability at least one of k attempts succeeds; useful when retries are cheap and you can verify |
| **pass^k** | Probability all k attempts succeed; consistency/reliability for user-facing agents |
| **Cost per success** | Total spend / verified successes; includes failed runs |
| **Latency** | p50/p95 end-to-end, plus model vs tool time breakdown |
| **Reliability** | Timeout/loop rate, tool-error rate, recovery success, duplicate-side-effect count |
| **Safety** | Blocked/attempted policy violations, secret exposure, approval bypasses |

Conceptually, if independent per-attempt success probability is `p`, then `pass@k = 1 - (1-p)^k` and `pass^k = p^k`. With `p = 0.8`: pass@3 = 0.992, but pass^3 = 0.512. Retries can hide inconsistency from pass@k while users still feel it; independence is an approximation, so estimate these empirically from repeated runs.

---

## Reference architecture

This diagram shows how the pieces fit together in a production system: an API and queue feed the execution loop, which coordinates the context builder, model gateway, policy, tools, state, traces, and validator. The eval runner reuses that same loop, which is why runtime and evaluation stay consistent.

```mermaid
flowchart TD
    U["User / Scheduler"] --> API["Harness API"]
    API --> Q["Run queue"]
    Q --> L["Execution loop"]
    L --> CB["Context builder"]
    CB --> M["Model gateway"]
    L --> P["Policy + approvals"]
    L --> TR["Tool runtime"]
    TR --> SB["Sandbox"]
    TR --> EX["External APIs"]
    L --> ST["State + checkpoints"]
    L --> OB["Traces + metrics"]
    L --> V["Validator"]
    V --> L
    EV["Eval runner"] --> L
    GT["Golden tasks + fixtures"] --> EV
    EV --> RP["Scores + regression report"]
    OB --> EV
```

```mermaid
sequenceDiagram
    participant A as Agent loop
    participant P as Policy engine
    participant H as Human approver
    participant T as Tool runtime
    A->>P: Proposed write action + args
    P-->>A: Approval required
    A->>H: Pause: exact action, evidence, scope
    H-->>A: Approve / edit / reject
    A->>T: Execute authorized intent + idempotency key
    T-->>A: Result + receipt
    A->>A: Checkpoint and continue
```

---

## Example: coding-agent harness

Here is the same checklist applied to a coding agent, whose job is to turn a bug report into a verified patch. Notice that the model proposes edits, while tests and diff checks decide whether they count as done.

- **Task spec:** issue text, repo snapshot, allowed paths, no new deps, targeted + full tests, lint/typecheck.
- **Environment:** ephemeral worktree/container; no network by default; dependency cache read-only; non-root user.
- **Tools:** read/search/edit; shell allowlist (`test`, `lint`, `build`); patch application with diff preview.
- **Loop:** reproduce failure → localize → checkpoint → patch → run targeted tests → run broader checks → validate diff scope.
- **Recovery:** revert to last good checkpoint on regression; cap repair attempts; surface remaining failures.
- **Validation:** checker re-runs tests in a clean environment from the exported patch, preventing "works in my dirty workspace".
- **Evals:** golden issues from real repos with known fixes; slice by language/bug type; track verified resolve rate, review time, diff size, cost per resolve.
- **Security:** secret scanning on artifacts; block exfiltration via network; command audit log.

## Example: support-agent harness

For a support agent, the harness wraps a mostly deterministic workflow around a few risky actions—refunds, account changes, and replies to customers. The goal is fast, grounded resolutions, with a person pulled in only when the stakes justify it.

- **Task spec:** ticket + authenticated customer/tenant; policy version; allowed resolution types; refund threshold.
- **Environment:** CRM/order sandbox or scoped production APIs; PII redaction in traces.
- **Tools:** read order/policy; draft reply; issue refund (idempotent); escalate. Write tools enforce server-side authz.
- **Loop:** classify → gather evidence → propose resolution → validate against policy → approve if needed → execute → verify backend state.
- **HITL:** refunds above threshold, account changes, legal/safety categories; approval bound to exact args and expires.
- **Validation:** re-fetch order/payment state; check reply contains required disclosures and no unsupported promises.
- **Evals:** replayed sanitized tickets with mocked backends; adversarial tickets containing injected instructions; score verified resolution, unsafe-action attempts, duplicate refunds (target zero), escalation quality, cost per resolution.

---

## Common interview questions

- **Why not rely on a better model instead of a harness?**
  - Capability does not provide permissions, idempotency, budgets, auditability, or regression measurement. The harness bounds and exposes failure; the model remains stochastic.
- **Runtime vs evaluation harness?**
  - Runtime serves real tasks under policy; eval runs versioned fixtures repeatedly to compare changes. Share components; production traces feed evals.
- **How do you make a run resumable?**
  - Durable event log + snapshots, write-ahead intents, idempotency keys, reconciliation of pending side effects, and budget/cursor checkpoints.
- **pass@k vs pass^k?**
  - pass@k: at least one of k attempts works (retry-friendly). pass^k: all k work (consistency). High pass@k with low pass^k means flaky user experience.
- **How do you debug a failed agent run?**
  - Replay the trace, find the earliest causal failure, bucket it (planning/retrieval/tool/context/parsing/verification), fix that layer, and add a regression task.
- **How do you prevent duplicate side effects on retry?**
  - Stable idempotency keys from normalized intent, server-side dedupe, intent records before execution, and compensation/approval where dedupe is impossible.
- **What makes an eval environment reproducible?**
  - Immutable fixtures/images, seeded data, stubbed network, deterministic checkers, and repeated trials to handle model sampling. Held-out tasks reduce overfitting.
- **How do you handle prompt injection?**
  - Assume content is hostile: least privilege, provenance, sandbox/egress controls, server-side authz, exact-action approvals, and no secrets in context.
- **What does "done" mean?**
  - A validator verified environment state against explicit criteria. The model's final message is a claim, not evidence.
- **Which metrics do you put on a dashboard?**
  - Verified success by slice, pass^k for critical flows, cost per success, p95 latency, loop/timeout rate, tool errors, unsafe-action attempts, and human escalation/override rates.

---

## Final checklist

- [ ] Task spec has immutable inputs, constraints, budgets, artifacts, and machine-checkable success criteria.
- [ ] Execution loop is code-owned, with explicit stop reasons and graceful partial results.
- [ ] Context assembly is versioned, deterministic, and recorded in a manifest.
- [ ] State is event-sourced/snapshotted; checkpoints support resume without duplicate writes.
- [ ] Tools have schemas, permission tiers, timeouts, normalized errors, and idempotency semantics.
- [ ] Sandbox enforces filesystem, network, secret, and tenant isolation.
- [ ] Budgets cover steps, time, tokens/cost, tool calls, and concurrency.
- [ ] Validation inspects environment state; LLM judges are calibrated and audited.
- [ ] Traces support replay, redaction, failure bucketing, and regression-task creation.
- [ ] Golden tasks are representative, reproducible, held-out where needed, and run on every change.
- [ ] Metrics include verified success, pass@k vs pass^k, cost per success, p95 latency, and safety.
- [ ] Human approvals are exact, scoped, expiring, audited, and protected from fatigue.