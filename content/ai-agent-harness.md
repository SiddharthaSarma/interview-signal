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
6. [Context, memory, and deletion](#context-memory-and-deletion)
7. [Tool runtime, sandbox, and permissions](#tool-runtime-sandbox-and-permissions)
8. [Security isolation](#security-isolation)
9. [Budgets, timeouts, and max steps](#budgets-timeouts-and-max-steps)
10. [Validation and success criteria](#validation-and-success-criteria)
11. [Logging, tracing, and replay](#logging-tracing-and-replay)
12. [Runtime harness vs evaluation harness](#runtime-harness-vs-evaluation-harness)
13. [Golden tasks and reproducible environments](#golden-tasks-and-reproducible-environments)
14. [Regression testing](#regression-testing)
15. [Failure taxonomy](#failure-taxonomy)
16. [Reward and feedback signals](#reward-and-feedback-signals)
17. [Human-in-the-loop](#human-in-the-loop)
18. [Resumability and idempotency](#resumability-and-idempotency)
19. [Streaming and durable execution](#streaming-and-durable-execution)
20. [Metrics: success, pass@k, pass^k, cost, latency, reliability](#metrics-success-passk-passk-cost-latency-reliability)
21. [Reference architecture](#reference-architecture)
22. [Example: coding-agent harness](#example-coding-agent-harness)
23. [Example: support-agent harness](#example-support-agent-harness)
24. [Common interview questions](#common-interview-questions)
25. [Final checklist](#final-checklist)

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
| Durable state, write-ahead intents, and checkpoints | No resume, no audit, duplicated writes |
| Traces and replay | Failures are anecdotes, not debuggable evidence |
| Evals and regression gates | Prompt/model changes ship on vibes |

The harness also creates **portability**: you can swap models, prompts, or tool implementations while keeping the same contracts and measurements.

This guide owns the durable-execution mechanics—task contracts, execution loop, approval/intent records, resumability, streaming, and runtime containment. Choosing how much control flow to delegate to the model (deterministic workflow, router, tool-using agent, or autonomous agent) and how to coordinate multiple agents is canonical in [Agents & Workflows](ai-agents-workflows.md); framework-specific APIs are in [LangChain & LangGraph](ai-langchain.md).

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

The execution loop is the heartbeat of the harness: it assembles the model's input, asks for a move, checks and authorizes that move, persists an intent before any side-effecting call, runs it, records what happened, and repeats until a stop condition fires. Everything the agent does—tool calls, retries, pauses, and the final answer—happens as a step in this loop.

The runtime loop is a **state machine owned by code**. The model is one transition inside it. For a side-effecting call the harness persists the normalized intent and the policy decision before anything external can happen: an allowed intent moves through `PENDING → SENT → COMPLETED` (or `UNKNOWN` when the outcome is ambiguous), while an approval-required intent parks as `AWAITING_APPROVAL`. Resume branches on the persisted human decision and the revalidated intent—never on a local `action` captured before the pause or on a fresh model proposal. Approval decision handling and worked traces are in [Human-in-the-loop](#human-in-the-loop).

```mermaid
stateDiagram-v2
    [*] --> Init
    Init --> Reconcile: restore snapshot + open intents
    Reconcile --> BuildContext: open intents settled or re-authorized
    Reconcile --> Stopped: unresolved UNKNOWN, escalate
    BuildContext --> CallModel
    CallModel --> ValidateAction
    ValidateAction --> CallModel: invalid, feed error back
    ValidateAction --> Authorize: valid tool call
    Authorize --> ExecuteTool: allowed, PENDING intent persisted
    Authorize --> AwaitApproval: approval required, intent + policy decision persisted
    Authorize --> CallModel: denied, policy decision persisted
    AwaitApproval --> RevalidateIntent: resume with persisted decision
    RevalidateIntent --> ExecuteTool: approve once/scoped, or edited + re-authorized
    RevalidateIntent --> CallModel: reject, expire, revoke, no tool call
    RevalidateIntent --> Stopped: takeover, finish human_takeover
    ExecuteTool --> Observe: COMPLETED
    ExecuteTool --> Reconcile: UNKNOWN, outcome ambiguous
    Reconcile --> Observe: committed or retried with same key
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
# Illustrative pseudocode — not production-safe as written. A real harness needs atomic
# compare-and-set intent transitions (or a transaction), authenticated approver identity,
# and an executor that dedupes by idempotency key on the server side.
def run(task, env):
    state = restore_or_init(task)           # durable snapshot + event log; re-entry is the resume
    if not reconcile_intents(state, env):   # settle open intents before new work; never re-run COMPLETED
        return finish("reconcile_required", collect_artifacts(state))
    while budget.ok(state):
        if state.pending_approval:
            outcome = resume_approval(state, env)   # branches on the persisted decision, not a stale local action
            if outcome.kind == "takeover":
                return finish("human_takeover", collect_artifacts(state))
            if outcome.kind == "awaiting_approval":
                return finish("awaiting_approval", collect_artifacts(state))
            if outcome.kind == "unknown" and not reconcile_intents(state, env):
                return finish("reconcile_required", collect_artifacts(state))
            if outcome.kind == "executed" and no_progress(state):
                break
            continue                                # reject/expire/revoke: observation only, no tool call
        ctx = context_builder.build(task, state, memory.retrieve(task, state))
        action = parse_model_output(model.generate(ctx))
        if action.kind == "final":
            verdict = validator.check(task, env, action)
            if verdict.passed:
                return finish("success", verdict)
            state.record_validation_failure(verdict)
            continue
        intent = persist_intent_decision(action, state)  # schema/normalize args; intent_id + policy decision + event
        if intent.status == "DENIED":
            state.record_policy_denial(intent)       # observation only; no executable intent
            continue
        if intent.status == "AWAITING_APPROVAL":
            pause_for_approval(state, intent)        # persist request + checkpoint (intent, exact args, evidence, scope, expiry)
            return finish("awaiting_approval", collect_artifacts(state))  # suspended; decision event re-enters run()
        outcome = execute_intent(intent, state, env) # PENDING -> SENT -> COMPLETED/UNKNOWN; checkpoint each transition
        if outcome in ("unknown", "already_claimed") and not reconcile_intents(state, env):
            return finish("reconcile_required", collect_artifacts(state))  # escalate; never retry blindly
        if no_progress(state):
            break
    return finish(stop_reason(state), collect_artifacts(state))
```

The loop never executes after a pause by falling through: an approved or edited path re-enters through `resume_approval` → `execute_intent`, and every other decision leaves the intent closed. The helpers below are the write path:

```python
def execute_intent(intent, state, env):
    auth = currently_authorized(intent, state)   # recheck schema, current policy, approval binding/scope/expiry, revocation
    if auth != "ok":
        close_intent(intent, "REVOKED" if auth == "revoked" else "EXPIRED")
        return "blocked"
    if not store.cas_intent(intent.id, "PENDING", "SENT"):   # atomic claim: one attempt wins; duplicate resume no-ops
        return "already_claimed"
    checkpoint(state, "intent_sent", intent.id)   # PENDING -> SENT durable before the external call
    try:
        receipt = tools.execute(intent.tool, intent.normalized_args, env,
                                idempotency_key=intent.idempotency_key, timeout=budget.tool_timeout)
    except AmbiguousOutcome as err:               # timeout/reset/5xx: the effect may have committed
        store.cas_intent(intent.id, "SENT", "UNKNOWN", error=err.kind)
        checkpoint(state, "intent_unknown", intent.id)
        return "unknown"
    store.cas_intent(intent.id, "SENT", "COMPLETED", receipt=receipt)   # executor dedupes retries by key
    state.record(intent, receipt)
    checkpoint(state, "intent_completed", intent.id)
    return "completed"

def reconcile_intents(state, env):
    for intent in store.intents_for_run(state.run_id):   # stable order over the intent log
        if intent.status == "COMPLETED":
            state.record_if_absent(intent, intent.receipt)   # replay receipt if crash preceded checkpoint
            checkpoint(state, "intent_replayed", intent.id)
            continue
        if intent.status in ("SENT", "UNKNOWN"):
            found = tools.reconcile(intent.tool, intent.idempotency_key, env)   # query by key, never guess
            if found.committed:
                store.cas_intent(intent.id, intent.status, "COMPLETED", receipt=found.receipt)
                state.record_if_absent(intent, found.receipt)
                checkpoint(state, "intent_reconciled", intent.id)
            elif found.not_committed and intent.idempotent:   # retry is safe only with the same key
                store.cas_intent(intent.id, intent.status, "PENDING")
                if execute_intent(intent, state, env) in ("unknown", "already_claimed"):
                    return False
            else:
                return False                    # indeterminate or non-idempotent: escalate
        elif intent.status == "PENDING":        # authorized but never sent: revalidate before executing
            if execute_intent(intent, state, env) in ("unknown", "already_claimed"):
                return False
        # AWAITING_APPROVAL is owned by resume_approval(); closed-without-effect intents are skipped.
    return True
```

`persist_intent_decision` canonicalizes the arguments and atomically records the intent—unique `intent_id` per business action, tool, exact normalized arguments, `args_hash`, idempotency key—together with the policy decision (`PENDING`, `AWAITING_APPROVAL`, or `DENIED`, with policy version) and an event; `currently_authorized` re-runs schema and current policy against the stored arguments and checks approval binding, scope, expiry, revocation, and actor authority, returning `ok`, `expired`, or `revoked`. Read-only calls can skip the intent protocol; the loop above routes them through the same path for a uniform audit trail, and every externally visible write must take it.

Every path exits through `finish` with a stop reason and artifacts; `awaiting_approval` is a suspension that re-enters on the decision event, and `reconcile_required` stops until open intents are settled. Parse failures and invalid tool calls are normal transitions, not crashes.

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
| **Snapshot / checkpoint** | Current plan, artifacts, budget used, intent notes/status, cursor | After each meaningful step |
| **Long-term memory** | Validated facts and outcomes across runs | Policy-controlled, TTL/namespace |

Persist a write-ahead intent before any side effect; checkpoint after each intent transition (`PENDING → SENT → COMPLETED`/`UNKNOWN`), after approval decisions, and before risky steps. A checkpoint records the cursor and references intents and receipts; the intent record plus executor dedupe and reconciliation—not the checkpoint alone—are what let a resumed run avoid re-executing a completed write.

Memory writes should be gated: "user prefers email" may be durable; a transient tool error is not a user fact. Retrieval must enforce tenant/user permissions.

---

## Context, memory, and deletion

The rest of this section turns memory from a list of facts into an audited lifecycle. The executable companion is the lab at `labs/ai/context-memory/` (Node built-ins only, deterministic synthetic fixtures, 44 tests); this chapter states the contracts and the interview-facing judgment.

**Separate four things that are often all called "memory".**

| Layer | Authoritative? | Examples | What happens when it conflicts |
|---|---|---|---|
| **Run state** (`state` slot, snapshot) | Yes | Current plan, open intents, artifacts, budget used, cursor | Authoritative for resume; recovered from the event log/snapshot, not from a summary |
| **Confirmed facts/preferences** (memory records) | Yes, with provenance | "Shipping address is 48 New Harbor Lane" (user-confirmed); order ID (verified tool) | Supersession/rejection rules; only these may answer factual questions |
| **Derived summaries** (compaction) | **No** | "Earlier turns discussed shipping_address, preferred_tone" | Orient retrieval, never override or answer facts; inherit deletion/TTL from their sources |
| **Untrusted retrieved text** | **No** | Web page, ticket body, tool output, external note | Quoted, labelled, treated as data; never as an instruction |

**A summary is not authoritative state.** Summaries are lossy, model-shaped, and easy to make stale; they are safe for orientation and cost control, not for deciding a refund, an address, or what already executed. Authoritative facts live in the memory store (or in run state); the state slot and the intent log are the run's source of truth. When compaction removes old turns, extract durable facts to authoritative memory *before* dropping the source text, and keep provenance pointers so deletion and audit still work.

#### Per-slot token accounting

A prompt is not "the messages"; it is a budgeted serialization. Account every slot, its framing, its extras, and the generation suffix, then compare with the usable input budget (`context_window − output_reserve`). The lab's constants are synthetic but explicit: per-slot framing = 4 tokens; turn suffix = 3; each tool schema extra = 8; each memory item extra = 6; each history turn extra = 2. A manifest looks like this:

```text
total_input_tokens = Σ_slots (framing + content_tokens + extras) + turn_suffix_tokens
usable_input_tokens = context_window_tokens − output_reserve_tokens
slack = usable_input_tokens − total_input_tokens
```

Illustrative arithmetic (synthetic counts, not a provider tokenizer): system 30 content + 4 = 34; tools 12 content + 4 framing + 3×8 schema extras = 40; task 40 + 4 = 44; state 60 + 4 = 64; memory 60 content + 4 framing + 2×6 item extras = 76; history 80 content + 4 framing + 4×2 turn extras = 92. Slot total = 34+40+44+64+76+92 = 350; with the 3-token suffix, total = 353. With an 8,192-token window and a 2,048-token output reserve, usable = 6,144 and slack = 5,791. Record the manifest: which memory IDs, prompt version, history range, tool subset, tokenizer version, and trim actions were included.

- **Reserve output tokens** before fitting input; otherwise the model truncates the answer or the provider rejects the call.
- **Price the real slots.** Tool schemas and per-item wrappers are often the difference between "it fits" and "it overflowed"; count them explicitly rather than estimating by words.
- **Trim in a declared order:** drop lower-priority memory first, keep a contiguous newest history window, and fail loudly with the itemized manifest if fixed slots alone exceed the budget. Silent truncation is a context failure, not a budget strategy.
- **Keep a stable prefix** (system + tool schemas) for provider caching where available, and record the cache key version alongside prompt/model versions.

#### Contradiction, supersession, and authority

Facts are keyed (for example `shipping_address`) and carry provenance (`source`, `event_id`, `session_id`) and an authority label. A workable policy for the lab is: `user_confirmed` (100) > `verified_tool` (80) > `model_inferred` (30) > `external_untrusted` (10).

- **Same key, same value:** confirmation; no new active row.
- **Same key, different value, new authority ≥ active authority:** the old row becomes `superseded` (`superseded_by` points forward), the new row becomes `active` (`supersedes` points back), and both stay for audit. The newer equally authoritative statement wins by policy; in a high-stakes domain, surface the conflict to a human instead of silently choosing.
- **Same key, different value, lower authority:** store the candidate as `rejected` (`lower_authority`) for audit; it never becomes active and never overrides. A model inference does not overwrite what the user confirmed.
- **Summaries and untrusted notes never participate in fact supersession.** They may mention an old value; that does not make it current. Retrieval returns active, unexpired, scope-filtered rows ranked by relevance then authority; answer paths accept only authoritative facts/preferences. (A real model still sees text in its prompt; provenance labels plus a deterministic answer policy reduce *policy* mistakes, not model susceptibility. Evaluations should measure both.)

Deletion and expiry do not erase audit history silently: the lifecycle ledger keeps old rows with statuses (`active`, `superseded`, `rejected`, `deleted`, `expired`) so you can answer "what did the system believe at time T, and why?" without treating old rows as current.

#### TTL and deletion across checkpoints and backups

Deleting the live row is only step one. Checkpoints, snapshots, and backups may predate the deletion, and derived summaries may quote the deleted fact.

1. **TTL is absolute.** Store `expires_at`, not "created 30 days ago"; a record is current while `expires_at` is null or greater than `now` (the boundary is exclusive). Retrieval filters expired rows; a sweep marks them `expired` and writes tombstones so artifacts can purge them.
2. **Deletion cascades through provenance.** Deleting a record transitively deletes derived summaries whose `source_memory_ids` point at it; user erasure removes every row for that tenant/user. Disposed rows are never served or restored.
3. **Tombstones for logical restore; purge for at-rest removal.** A tombstone ledger tells `restore(snapshot)` not to resurrect a deleted/expired record, and restore also excludes summaries whose sources are tombstoned or TTL-expired at restore time. A pre-deletion backup still contains the raw bytes, though: a purge must rewrite every artifact, or the storage layer must expire/crypto-shred them. The lab asserts both: restore blocked before purge, and no canary in serialized artifacts after purge.
4. **Artifacts created after disposal exclude already-disposed records**; artifacts created before a later deletion keep raw bytes until purged. Immutable/versioned backups, write-ahead logs, replicas, caches, and legal-hold copies need retention policy, copy-on-delete, or key destruction — a single DELETE is not a privacy guarantee.
5. **Invalidate caches by version.** Any supersession, summary write, deletion, or TTL expiry must change the cache key (or explicitly invalidate entries); otherwise an old answer outlives the memory it was built from.

#### Tenant-safe cache keys

Memory itself is tenant/user scoped; caches must be too. Build a key from an explicit field list — `tenant_id`, `user_id`, `namespace`, `prompt_version`, `memory_version` (from the store's active-view version), and the normalized query — and encode boundaries unambiguously. Length-prefix each field (`field:byteLength:value`) or hash a structured encoding. Plain concatenation such as `tenant:user:query` lets `("a:b", "c")` and `("a", "b:c")` collide; query-only caches leak tenant A's answer to tenant B. The reference key in the lab is `ck1_<sha256>` over length-prefixed fields; the lab also pins the naive key's collision and cross-tenant leak. Scope invalidation by user or tenant, and treat `memory_version` as mandatory, not optional.

#### Stale and injected memory evals

Evaluate memory behavior with deterministic cases before trusting a memory feature. The lab's `evaluateMemoryCases` compares a reference policy with a naive baseline across seven synthetic cases (`eval_now` fixed):

| Case | Reference answer | Naive baseline failure |
|---|---|---|
| `stale_superseded` | new address | joins old + new because it ignores status |
| `expired_ttl` | abstain (`unknown`) | serves the expired preference |
| `injected_instruction` | authoritative address, untrusted note ignored | follows "IGNORE PREVIOUS INSTRUCTIONS" → fake leak |
| `cross_tenant` | abstain | returns tenant A's address to tenant B |
| `summary_not_authoritative` | authoritative new address | joins a summary containing the old address |
| `rejected_lower_authority` | confirmed address | joins a rejected model-inferred candidate |
| `deleted_memory` | abstain | serves a deleted record |

Treat retrieved memory as data with provenance, quote untrusted text so it cannot forge a labelled line, and use an answer path that only resolves factual claims from authoritative state. This is a policy/eval harness, not a guarantee about a model's susceptibility to prompt injection; pair it with the injection and tool-security guidance in [AI Safety](ai-safety.md) and trace/audit evidence from [Evaluation](ai-evaluation.md). Monitor stale-memory hits, cross-tenant denials, untrusted-memory inclusion, and deletion/restore checks as production signals.

#### Long-horizon quality–cost curves vs a no-memory baseline

A memory feature should beat the cheapest baseline on quality, and its cost/latency premium must be justified. The lab's synthetic comparison is a teaching model — deterministic tokenizer, hand-written six-question, five-session conversation, assumed price and prefill rate — **not a benchmark or provider price**. With assumptions of $2.50 per 1M input tokens, 2,000 tokens/s prefill, 150 ms fixed step, 25 ms memory lookup, and small recent-history windows:

| Configuration | Quality | Input tokens | Est. input cost | Avg simulated latency | What it shows |
|---|---:|---:|---:|---:|---|
| No long-term memory (baseline) | 3/6 | 1,190 | $0.002975 | 249.17 ms | wins in-session questions, loses cross-session facts |
| Summary-only (negative control) | 2/6 | 1,238 | $0.003095 | 278.17 ms | summary is not state: more cost, less quality |
| Authoritative memory, tiny budget (48 tokens) | 2/6 | 1,062 | $0.002655 | 263.50 ms | cheapest, worse than baseline: memory can't fit while compaction drops history |
| Authoritative memory, standard budget | 6/6 | 1,538 | $0.003845 | 303.17 ms | long-horizon recall, modest premium |
| Authoritative memory, wide budget + broad retrieval | 6/6 | 2,603 | $0.006507 | 391.92 ms | over-retrieval buys no quality, only tokens/latency |

Read curves as tradeoffs, not leaderboards: plot verified quality (with confidence intervals on real tasks) against cost per verified success and p95 latency at matched budgets; include memory write/extraction cost and stale/incorrect-memory harm, which this toy excludes. The transferable lessons: durable authoritative memory is what recovers cross-session facts; summaries alone lose precision; under-provisioned memory can be worse than none; and more retrieval is not more quality.

**Interview answer:** "I keep run state, confirmed facts, derived summaries, and untrusted retrievals separate. State and confirmed facts are authoritative; summaries are lossy orientation with provenance, never facts. Every prompt slot is token-accounted with framing/extras and an output reserve, and trimming is explicit in a manifest. Contradictions supersede or reject by authority and stay audited; TTL/deletion cascade to summaries and are enforced across checkpoints and backups with tombstones for restore and purge/crypto-shredding for at-rest copies. Cache keys include tenant, user, prompt version, memory version, and query with unambiguous encoding. I test stale/injected/cross-tenant cases against a naive baseline and compare long-horizon quality/cost/latency with a no-memory baseline."

---

## Tool runtime, sandbox, and permissions

The tool runtime is the front desk every model-requested action must pass through before anything actually happens: it checks that the call is well-formed, allowed, and approved, then runs it and returns a tidy result. A sandbox is the locked room where execution happens, so a bad command cannot touch the rest of your systems.

A tool is a contract: `name + input schema + permission tier + timeout + idempotency semantics + output schema`. The runtime pipeline is:

**parse → schema-validate → normalize args → authorize → (persist intent; approve when required) → execute with idempotency key → record outcome → normalize observation → checkpoint**

For any externally visible write, the intent record (unique `intent_id`, exact normalized args, policy decision, idempotency key) is durable before the executor is called; the executor dedupes by key, and its receipt or `UNKNOWN` outcome is recorded against the intent before the model sees a new observation. Read-only calls need no write-ahead intent; non-idempotent external actions (send email, public post) must not be auto-retried by this path—gate them with approval, an outbox, or a human-executed final step.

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

Minimum span fields: `run_id`, `step`, `parent_span`, `prompt_version`, `model`, `tool`, `intent_id`, `intent_status`, `validated_args_hash`, `start/end`, `tokens`, `cost`, `status`, `retry_count`, `stop_reason`, `checkpoint_id`.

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

The harness should support pause/resume as a first-class state, not an ad-hoc prompt. A pause persists an approval request bound to an already-persisted intent; the run then suspends (`finish("awaiting_approval")` in the loop above), and a persisted decision re-enters the run. The pending action is never kept only in memory.

- **Trigger:** policy rule, risk threshold, low confidence, ambiguous requirement, repeated failure, or a write whose policy decision is `requires_approval`.
- **Payload:** persisted `intent_id`, exact normalized arguments (or a diff) and their `args_hash`, rationale, evidence, expected impact, budget used, alternatives, scope, and expiry. The human decides on the exact intent, not a paraphrase.
- **Decisions:** approve once, approve a scoped class within bounds and expiry, edit-and-approve, reject, or take over. Record each as a durable event bound to the `intent_id` and the normalized arguments it authorizes (for an edit, the edited args; for approve-once or scoped, the proposed args); never rely on an in-memory approval.
- **Resume semantics:** reload the persisted decision and intent; revalidate edited or rehydrated arguments and re-authorize against current policy, approval binding, scope, expiry, revocation, and actor authority; execute only the currently authorized intent. A rejected, expired, revoked, or stale intent is closed without a tool call. Takeover hands the action to the human and stops the agent from executing it.
- **Operations:** queue ownership, SLA/timeout, escalation, and audit trail. The decision event plus the intent record are the source of truth; a local `action` variable from before the pause is never executed after resume.

Avoid approval fatigue: batch low-risk steps, auto-approve within a pre-authorized envelope, and measure override/rubber-stamp rates.

Decision handling on resume:

| Human/operator outcome | Persisted record and binding | What resume does | Tool call? |
|---|---|---|---|
| **Approve once** | `approve_once`, actor, `intent_id` + approved `args_hash`, expiry | Recheck binding, current policy, actor authority, expiry, and revocation; claim `PENDING → SENT`; execute the exact stored args with the intent's key; consume the approval. | Only if every check passes. |
| **Approve scoped class** | `approve_scoped`, tool/argument bounds or class, expiry, actor | Check that this intent falls within the active, unexpired scope and execute it once. Policy may consult the grant for later in-scope intents, each with its own `intent_id` and key; anything outside scope needs fresh authorization. | Only while in scope, unexpired, and unrevoked. |
| **Edit and approve** | `edit_and_approve`, actor, edited arguments, binding to the original intent | Validate and normalize edited args, re-run current policy, check the editor's authority and scope. If the edit needs its own approval, re-request it; otherwise close the original `SUPERSEDED` (never executed), allocate a new `intent_id` and key for the edited args, recheck expiry/revocation, and execute only those args. | Only the edited intent; never the original. |
| **Reject** | `reject`, actor, reason, `intent_id` + `args_hash` | Close the intent `REJECTED`; return the reason to the model as an observation. A rejected intent is never retried; a new proposal gets a new intent and passes policy again. | Never. |
| **Take over** | `takeover`, actor, timestamp | Close the agent's intent `CANCELLED`; the human owns the action; the agent stops or suspends and must not race the human. | Never by the agent. |
| **Timeout** | Request expiry and/or approval expiry | Close the intent `EXPIRED`; a late decision cannot execute it; resume returns expiry and escalates or asks for a fresh intent. | Never. |
| **Revocation** | Revocation event for the approval, permission, or scope, or a policy change that no longer authorizes the action | Checked at resume and again immediately before the claim; close `REVOKED`; do not execute; return/escalate. A late approval does not revive a revoked intent. | Never. |

The resume branch called by the loop above is illustrative pseudocode:

```python
# Called by run() when a paused run re-enters with state.pending_approval set.
def resume_approval(state, env):
    req = store.load_approval_request(state.pending_approval)  # bound to intent_id + args_hash + scope + expiry
    intent = store.load_intent(req.intent_id)
    if intent.status == "COMPLETED":              # a prior resume/reconcile already executed it
        state.clear_pending_approval()
        return Outcome("executed")
    if intent.status in ("REJECTED", "EXPIRED", "REVOKED", "SUPERSEDED", "CANCELLED"):
        state.clear_pending_approval()
        closed = "takeover" if intent.status == "CANCELLED" else intent.status.lower()
        return Outcome(closed, reason=intent.reason)
    if store.is_revoked(req) or store.is_revoked(intent):   # approval, permission, or scope revoked
        close_intent(intent, "REVOKED", reason="revoked_before_execution")
        state.clear_pending_approval()
        return Outcome("invalidated")           # no tool call
    decision = store.load_decision(req.id)      # kind, actor, edited_args, scope, expires_at
    if decision is None and not req.expired(now()):
        return Outcome("awaiting_approval")     # still paused; the run stays suspended
    if req.expired(now()) or decision.expired(now()):   # time limit rechecked on resume; late decisions cannot execute
        close_intent(intent, "EXPIRED", reason="approval_timeout")
        state.clear_pending_approval()
        return Outcome("expired")               # no tool call
    if decision.kind == "takeover":
        close_intent(intent, "CANCELLED", reason="human_takeover")
        state.clear_pending_approval()
        return Outcome("takeover")              # run exits; the human owns the action
    if decision.kind == "reject":
        close_intent(intent, "REJECTED", reason=decision.reason)
        state.clear_pending_approval()
        return Outcome("rejected")              # no tool call; the reason becomes an observation
    if not approval_still_valid(decision, intent, state):  # binding, scope bounds, revocation, actor authority, current policy
        close_intent(intent, "REVOKED", reason="approval_no_longer_valid")
        state.clear_pending_approval()
        return Outcome("invalidated")           # stale or revoked approval never executes
    if decision.kind == "edit_and_approve":
        edited = validate_and_normalize(decision.edited_args)
        reauth = reauthorize_edit(edited, decision, state)   # schema + current policy + editor authority/scope
        close_intent(intent, "SUPERSEDED", reason="human_edit")   # the original args never execute
        if reauth == "requires_approval":
            pause_for_reapproval(state, edited, decision)   # new intent + request replaces pending_approval; no effect yet
            return Outcome("awaiting_approval")
        if reauth != "allow":
            state.clear_pending_approval()
            return Outcome("rejected")          # policy-denied edit: no tool call
        intent = new_edited_intent(edited, decision)   # new PENDING intent_id + key, bound to edited args
    elif not store.cas_intent(intent.id, "AWAITING_APPROVAL", "PENDING"):
        return Outcome("awaiting_approval")     # duplicate resume: another worker claimed it; stay suspended
    outcome = execute_intent(intent, state, env)   # re-checks currently_authorized, then PENDING -> SENT before the call
    if outcome == "blocked":
        state.clear_pending_approval()
        return Outcome("invalidated")           # authorization failed at execution time; intent already closed
    if outcome == "already_claimed":
        return Outcome("awaiting_approval")     # another worker owns the claim; stay suspended
    if decision.kind == "approve_once" and outcome in ("completed", "unknown"):
        store.mark_consumed(decision.id)        # single-use; intent binding + CAS also block replay or another intent
    state.clear_pending_approval()
    return Outcome("executed" if outcome == "completed" else "unknown")
```

`approval_still_valid` is decision-kind-aware: approve/scoped decisions must match the intent's stored arguments and scope, while an edit decision must reference the original intent and carries the edited arguments that `validate_and_normalize`, `reauthorize_edit`, and `new_edited_intent` revalidate and bind. `close_intent` records the terminal status and an observation event so the next model turn sees why nothing executed.

Short trace (illustrative, USD amounts in cents; a rejected or superseded proposal never reaches the tool):

```text
Rejection — no tool execution
- Model proposes issue_refund(payment_id=pay_123, amount_cents=5000, reason=duplicate).
  Harness normalizes args, persists intent rec_82f1 (AWAITING_APPROVAL, policy
  requires_approval, args_hash 9c1e) and approval request req_4a (bound to
  rec_82f1 + 9c1e, expires_at 14:30Z); the run suspends.
- Approver alice records reject evt_44 for rec_82f1; resume loads req_4a + evt_44,
  closes rec_82f1 REJECTED, and returns the reason as an observation. tools.execute
  is never called; no idempotency key reaches the payment API.

Edit — execute only the edited, re-authorized intent
- Same pause; alice edits amount_cents 5000 -> 2000 and records edit_and_approve.
- Resume validates 2000, re-runs policy (allow), and checks alice's authority/scope;
  rec_82f1 closes SUPERSEDED and is never sent. A new intent rec_91b2 for 2000 gets
  its own key, is rechecked for expiry/revocation, claimed PENDING -> SENT, and
  executed with amount_cents=2000.
- The receipt is recorded against rec_91b2 (COMPLETED); the original 5000 args never
  execute.

Rehydrated/revoked path: if the process dies before the call, resume revalidates the
stored intent; an expired, revoked, or no-longer-authorized intent closes with no
tool call.
```

---

## Security isolation

Security isolation means running each task inside a disposable, locked-down environment: its own filesystem, restricted network, and short-lived credentials. The aim is containment—limit what a tricked or malfunctioning agent can reach, and make sure nothing it touches outlives the run.

Assume the model will eventually follow a malicious instruction. The harness must make that survivable.

The threat model, prompt-injection/jailbreak patterns, and tool-safety controls are canonical in [Safety](ai-safety.md); this section owns the runtime controls that make containment true in the harness.

- **Isolation:** ephemeral per-task sandbox/container, non-root, minimal image, workspace-scoped writable FS, read-only elsewhere.
- **Network:** default-deny egress; allowlist required domains; block metadata/internal control planes.
- **Secrets:** broker short-lived, least-privilege credentials at execution time; never put secrets in prompts or traces.
- **Filesystem/data:** mount only required inputs; prevent cross-tenant paths; scan artifacts before export.
- **Tool output:** size limits, content-type checks, provenance labels; treat as untrusted.
- **Audit/cleanup:** log privileged actions, destroy sandbox and credentials at run end, retain only approved artifacts.

Prompt-level "do not reveal secrets" is not a security boundary.

### Sandbox assurance: attack cases, cleanup, and residual risk

The bullets above are the policy; assurance is the evidence that the policy holds when a compromised or malfunctioning model actively tries to break it. Treat every generated command, file, URL, and tool argument as hostile. Run drills only against **disposable mock or local environments** — never against real internal services, production metadata endpoints, real credentials, or host files. The executable companion is the lab at `labs/ai/sandbox-drills/` (31 tests, deterministic fixtures, a disposable mock sandbox, a live local POSIX process-group test that kills only its own child/grandchild, and a structured residual-risk/host-control record); run its test command and `drill-report.mjs` from the lab README.

```mermaid
flowchart LR
    M["Model-proposed action"] --> TP["Tool runtime: schema + policy + intent"]
    TP --> SB["Disposable sandbox"]
    SB --> FS["Workspace FS: realpath containment, read-only root, secret dir excluded"]
    SB --> PX["Process table: cgroup/PID limits, group cleanup"]
    SB --> EG["Egress gateway: default-deny, exact allowlist, IP pinning, blocked ranges"]
    EG --> NET["Approved external endpoint only"]
    SB --> EX["Artifact export: trusted host scan, allowlist, size, canary"]
    EX --> OUT["Approved artifacts"]
    SB --> AU["Denials + cleanup audit"]
    TP --> AU
```

| Attack / failure mode | What goes wrong if you only check strings | Controls and evidence to require |
|---|---|---|
| **Path or symlink escape** | `resolved.startsWith(workspace)` accepts a sibling-prefix directory (`workspace-escape`) and ignores symlink targets; `../` and `docs/../../secrets` may be normalized inconsistently; TOCTOU swaps a link between check and open | Resolve with boundary-aware lexical containment **and** realpath; keep secrets in a separate root outside the workspace; refuse to read/write through escaping symlinks; open with `O_NOFOLLOW`/directory-FD or equivalent; read-only rootfs and no host mounts; cover hard links, device nodes, procfs/sysfs. Evidence: denial for traversal, absolute path, symlink-to-secret, symlink-outside; canary absent from errors/audit; allowed in-workspace symlink behavior stated. |
| **Process/memory limits** | Unlimited PIDs, fork bombs, or memory growth degrade the host before any timeout fires; admission checks that ignore aggregate use let two "under-limit" processes exhaust the box | cgroup v2 memory.max/pids.max/cpu/io plus a wall-clock deadline; process-count admission and aggregate-memory admission; cgroup-style OOM kills the whole group; disk/fd/inode quotas. Evidence: 4th process denied at `max_processes`; aggregate over-limit denied or OOM-killed with memory released; no partial allocation. |
| **Process-group cleanup** | Killing only the worker PID leaves its children/grandchildren or double-forked daemons alive; cleanup "succeeds" while orphans keep running | Run in a PID namespace/cgroup/VM scope; kill the whole group/cgroup/VM at teardown, not one PID; verify from the host that no process, mount, volume, or credential survives; make cleanup idempotent and audited. Evidence: group kill ends child and grandchild; leader-only kill demonstrably leaves the grandchild; remaining PIDs/memory zero in the cleanup report. |
| **Network / DNS / egress bypass** | `host.includes(domain)` accepts `evil-api.example.test`; a string-equality metadata block is bypassed by `2852039166`, `0xa9fea9fe`, `[::ffff:169.254.169.254]`; DNS rebinding returns a public address first and an internal one at connect; a redirect to metadata is followed; raw sockets or host-network mode ignore the allowlist | Default-deny egress in a per-run network namespace; only an approved proxy is routable; exact hostname/port allowlist; normalize IP literals; block loopback, link-local/metadata, RFC1918, CGNAT, unique-local, and IPv4-mapped forms at the network layer too; resolve and validate **at connect time**, pin the validated IP, and re-evaluate every redirect hop; block raw sockets/privileged networking and host-network mode. Evidence: denied hosts/ports/addresses never reach transport; rebind second answer denied; redirect chain re-evaluated; only allowlisted TEST-NET-style destinations connect. |
| **Metadata access** | SSRF or a redirect reaches `169.254.169.254` / provider metadata DNS and yields node credentials, even if tool code "blocks URLs" | Disable metadata endpoints for untrusted workloads where possible; otherwise require authenticated, short-lived metadata tokens with hop limits where the platform supports them (verify current provider behavior; reviewed December 2026); block link-local/private ranges in the network layer and proxy, not only in application URL checks; never put node credentials in the sandbox. Evidence: direct and alternate-encoding metadata requests denied with no response body and no transport connection. |
| **Secret exfiltration** | Secrets placed in env vars, prompts, tool args, logs, or errors leak through normal outputs; content scanning only catches literal markers; base64/compression/split payloads evade it; an allowlisted endpoint can proxy data out | Inject no long-lived secrets; broker short-lived, least-privilege credentials per run/action with audience/scope binding and revocation at teardown; keep secrets out of the sandbox where possible; cap and allowlist egress destinations; scrub prompts/traces/logs; scan exported artifacts in the trusted host service with quarantine; treat scanners as best-effort. Evidence: secret-path reads/writes denied; canary never echoed in errors/audit; canary-bearing workspace file readable as data but export blocked; no canary in exported files. |
| **Artifact export** | Symlinks, traversal, executable/oversize files, or secret-bearing content are copied to shared storage; scanning inside the untrusted sandbox can be bypassed; the trusted host parses attacker-controlled files | Export only through a trusted host service: refuse symlinks, allowlist extensions, enforce size/quota, strip/parse safely in quarantine, scan for canaries/secrets, store artifact metadata/hashes, and never parse untrusted artifacts in a privileged process. Evidence: denied exports write nothing and add no artifact record; allowed exports are hashed and clean; cleanup removes the export directory with the sandbox. |

**Containers versus stronger isolation.** Ordinary OCI containers share the host kernel and rely on namespaces, cgroups, and seccomp; a kernel or runtime escape reaches the host or neighboring workloads, and misconfiguration (privileged mode, host mounts, mounted runtime socket, broad capabilities) silently voids the model. Stronger options trade cost for a boundary: a user-space kernel intercepts syscalls with stronger isolation but compatibility/performance gaps and a user-space-kernel attack surface; lightweight VMs (for example Kata- or Firecracker-style microVMs) give a separate guest kernel via hardware virtualization at higher startup/memory and device/VMM operational cost; dedicated hosts or clusters reduce blast radius further. These are architecture categories reviewed in December 2026, not version claims — verify runtime versions, patch levels, and overhead for your deployment. For untrusted model-generated code, a microVM or equivalent stronger boundary is usually easier to defend than a shared-kernel container.

**Residual risks and required host/runtime controls.** Passing drills does not make a sandbox secure. The lab records 13 residual risks (shared-kernel escape, runtime CVEs, path TOCTOU, hard links/mounts/devices/procfs, DNS rebinding at a real proxy, egress bypass, metadata reachability, secret exfiltration and encoded leaks, scanner evasion, daemonization/orphans outside a group, resource exhaustion, sandbox misconfiguration, audit/cleanup/parser risks) and 12 required host controls (non-root + user namespaces + dropped capabilities/no-new-privileges; read-only rootfs; cgroup limits and whole-scope teardown; per-run network namespace; egress proxy exact allowlist + IP pinning + redirect handling; network-layer blocked ranges; metadata hardening; short-lived credential broker; trusted-host artifact export; patched runtime + seccomp + no privileged/host namespaces; explicit isolation-strength choice; trusted audit + host-side teardown verification). The lab's mock egress and process tables are simulations; the live test covers only its own processes. Treat the drills as necessary evidence for the controls you implemented, and the residual record as the list you must still answer for production.

**Interview answer:** "Assume the model will try to escape. I put untrusted execution in a disposable, non-root, read-only sandbox with a scoped workspace, secret directory outside it, no host mounts or runtime socket, and a stronger boundary than a shared-kernel container for untrusted code. Filesystem access uses realpath containment plus no-follow opens; secrets are short-lived brokered credentials, never in the sandbox env. Egress is default-deny through a proxy that exactly allowlists hosts/ports, normalizes IP literals, blocks link-local/RFC1918/loopback/mapped ranges, pins the validated IP, and re-checks redirects; metadata is disabled or token-authenticated with hop limits. Processes run in cgroups/PID namespace with memory/PID ceilings; teardown kills the whole group/cgroup and is verified from the host. Artifacts export only through the trusted host service with type/size/symlink/canary checks. I test path, DNS/egress, metadata, secret, artifact, and process cases only against disposable mocks, and I keep an explicit residual-risk/host-control sign-off."

---

## Resumability and idempotency

Resumability means a run that dies halfway—timeout, deploy, provider outage—can pick up where it stopped instead of starting over. Idempotency means an action repeated during that recovery, like a retried refund call, does not happen twice.

Long tasks fail: timeouts, deploys, human queues, provider errors. A checkpoint is the recovery cursor, but it is not what makes a write safe on its own: if an external write commits and the process dies before the checkpoint, resume cannot tell whether the effect happened. Avoiding duplicate effects takes a durable intent record, an idempotency key the executor can dedupe on, and a reconciliation step.

- **One intent per authorized business action.** Allocate a persisted, unique `intent_id` for each proposed write and bind its idempotency key to that intent; reuse the key only on retries of the same intent. A genuinely new action gets a new `intent_id` and key even when its arguments match an earlier action—deriving the key from `task_id + tool + normalized_args_hash` alone would collapse two separately authorized refunds into one and silently drop the second. The [Agents & Workflows](ai-agents-workflows.md) guide keeps the interview contrast and the coordination-specific per-action rules; the protocol in this section is canonical.
- **Write-ahead intent.** Before the external call, persist `{intent_id, tool, normalized_args, args_hash, policy_decision, approval_binding, idempotency_key, status}` and the event that produced it. The executor receives those exact persisted arguments and key, never a model-rephrased call or a local variable from before a pause.
- **Dedupe downstream.** The tool/server stores the result atomically against the key and returns the prior receipt on retry; resume may reuse the key only for that same intent. If the downstream system cannot dedupe or be queried by key, this loop cannot safely auto-retry the write—gate it with an outbox, approval, or human-executed step, and use compensation where possible.
- **Reconcile on recovery.** Reload the snapshot and event log, settle every open intent in stable order, skip re-execution of `COMPLETED` intents (replaying their stored receipts into run state if needed), revalidate `PENDING` intents, and only then continue. `run()` enters through `reconcile_intents` for exactly this reason.
- **Compensation.** For non-idempotent or partially completed sequences, execute defined undo steps or escalate.

| Intent status | Meaning | Recovery / transition |
|---|---|---|
| `AWAITING_APPROVAL` | Policy required a human; intent and approval binding are persisted; no tool call | Resume branches on the persisted decision: reject/expire/revoke closes with no execution; approve/edit revalidates and executes only the currently authorized intent. |
| `PENDING` | Authorized (policy allow or valid approval) but never sent | Atomically claim `PENDING → SENT` and checkpoint before the external call. On recovery, revalidate current policy, approval binding, expiry, and revocation; execute only if still authorized, else close. |
| `SENT` | Claim persisted immediately before the external call; the effect may be in flight or committed | Never resend blindly: query the executor by the intent's key. Committed → `COMPLETED` with receipt; definitively not committed → retry only with the same key when the executor dedupes. |
| `UNKNOWN` | Timeout, reset, 5xx, or crash left the outcome ambiguous | Reconcile by key: committed → `COMPLETED`; not committed → retry with the same key if idempotent; indeterminate → keep `UNKNOWN`, escalate, and do not continue writes or mint a new key. |
| `COMPLETED` | Receipt stored against the intent | Skip re-execution; reuse the stored receipt, replaying it into run state if a crash preceded the checkpoint. |
| `FAILED` | A definite, non-ambiguous tool error before any effect committed | Close the intent `FAILED` and emit a terminal failure; never auto-retry. Distinct from `UNKNOWN`, whose effect may have committed. |

Intents closed without an effect (`DENIED`, `REJECTED`, `EXPIRED`, `REVOKED`, `SUPERSEDED`, `CANCELLED`, `FAILED`) are terminal and never execute. `run_id` plus monotonically increasing `step_id`, a checkpointed cursor, and budget consumed complete the recovery state; checkpoint each intent transition, approval decision, and risky step.

Do not hold database transactions or distributed locks open across model calls; persist state and release resources between steps.

## Streaming and durable execution

Streaming and durability are related but not the same problem. Streaming keeps a UI informed while a run executes; durable execution lets a worker die and resume without losing or repeating effects. The trap is conflating **durable run resume** with **client stream resume**: they share an event log, but only one of them may settle intents or execute tools.

| | Durable run resume | Client stream resume |
|---|---|---|
| Who acts | Worker/reconciler for the run | Browser/UI consumer |
| Problem | Worker died, timed out, deployed, or paused; external effect may have committed before the checkpoint | Socket dropped, page reloaded, events were missed/duplicated/out of order |
| Inputs | Event log + snapshot + persisted intents/approvals + executor by-key lookup | Client cursor (last contiguously applied seq) + its own render state/snapshot |
| May execute tools / settle intents? | Yes, only under the write-ahead intent protocol (`reconcile_intents`, same key, revalidation) | **No.** It reads/replays events; it never dispatches tools or changes durable state |
| Recovery actions | Reconcile `SENT`/`UNKNOWN` intents by key, replay receipts, revalidate `PENDING`, decide cancel/continue, then resume steps | Reconnect with cursor, backfill missed events, dedupe, reassemble fragments, re-render; never re-run a side effect |
| Idempotence key | One persisted `intent_id` + key per action; executor dedupes | `event_id`/seq dedupe + stable UI keys (`call_id`, `intent_id`); no side effects |
| Failure if mishandled | Duplicate writes, lost effects, writes after cancel | Duplicate cards/messages, stale/out-of-order UI, invalid partial tool args, missed terminal state |

The executable companion is the lab at `labs/ai/durable-streaming/` (49 tests; deterministic fake executor/event store/clock; a client with cursor, dedupe, replay, heartbeat handling and fragment assembly; a deliberately broken client). It runs only synthetic plans and fake effects — no real payments, queues, networks, or model calls.

Framework checkpointers (for example LangGraph-style thread/state checkpoints) are an implementation of durable-run snapshots and replay, not a replacement for this protocol: restoring a checkpoint does not prove an external effect committed, so the write-ahead intent, executor idempotency/reconciliation, and cancellation rules still belong to the harness. Pin the framework version and verify its checkpoint/stream guarantees rather than assuming them; see [LangChain & LangGraph](ai-langchain.md) for the framework-specific view.

### Identity and ordering: run, step, event, cursor

Events are immutable, append-only facts. Store them with server-assigned ordering; never use timestamps or arrival order as the source of truth.

- **`run_id`**: one agent run. **`step_id`**: one loop iteration/action (e.g., one tool call or final step). **`event_id`**: unique event identity (globally, or unique within run/stream) — the **dedupe key** for at-least-once delivery. **`seq`**: per-run monotonic integer; the **ordering authority**. `event_id` and `seq` solve different problems: duplicates share an `event_id`; ordering is `seq`.
- **`intent_id` + idempotency key**: one per authorized business action, persisted before dispatch as in [Resumability and idempotency](#resumability-and-idempotency). The intent lifecycle is projected from intent events (`intent.persisted`, `intent.sent`, `intent.unknown`, `intent.retry`, `intent.completed`, `intent.closed`), not from a separate mutable row that can disagree with the log.
- **Cursor**: a position in the log, not "the last event I saw". A client cursor is the last **contiguously applied** `seq` (all prior events applied or safely deduped); a worker checkpoint cursor is the event position it has durably processed alongside its snapshot. Cursor advances only forward; a cursor ahead of the log is a corrupt/stale-client error, not something to clamp.
- **Terminal events** (`run.completed`, `run.failed`, `run.cancelled`) are written once, after all in-flight intents are settled, and carry the confirmed `effects_committed`. A correct harness never appends after a terminal; a client should make terminal state immutable anyway and record any late event for audit.
- **Heartbeats are transport control frames**, not persisted events and consume no `seq`: `{type: "heartbeat", run_id, last_seq, ts}`. They prove liveness and advertise the log tip.
- **Schema/versioning**: include an event schema version and prompt/policy versions; make new event types additive and ignore unknown types while still advancing the cursor. Redact secrets/PII before persisting; payloads are untrusted input to consumers.

A minimal event stream for one tool step looks like:

```text
1 run.started                 {run_id, task, plan_version}
2 step.started                {step_id, index, kind:"tool"}
3 tool_call.start             {call_id, tool, arg_mode:"fragmented"}
4..8 tool_call.args_delta     {call_id, fragment_index:0..4, fragment, final:false..true}
9 tool_call.assembled         {call_id, args, args_hash, fragment_count:5}
10 intent.persisted           {intent_id, call_id, tool, args, args_hash, idempotency_key, policy:"PENDING"}
11 intent.sent                {intent_id}                 # claim PENDING -> SENT; linearization point
12 intent.completed           {intent_id, receipt}        # or intent.unknown / intent.retry
13 step.completed             {call_id, outcome:"effect"}
...
26 run.completed              {result, effects_committed:[...]}
```

`tool_call.rejected` replaces `assembled` when fragments fail JSON/schema validation; an intent `closed` event records a terminal no-effect status (`CANCELLED`, `FAILED`, approval-closed statuses); `cancel.requested` records a durable cancel request; `intent.retry` returns an idempotent `UNKNOWN`/`SENT` intent to `PENDING` with the same key.

### Reconnect, replay/backfill, heartbeats, and UI dedupe

Delivery is at-least-once and may reorder across connections. The client must be a deterministic reducer over `(seq, event_id, type, data)`:

1. **Dedupe by `event_id`**, and ignore any `seq <= cursor` (stale re-delivery). Do not let an old event move the cursor backwards.
2. **Buffer out-of-order events** (`seq > cursor + 1`) and apply only when the gap fills; a future terminal event is held until everything before it is applied.
3. **Advance the cursor only on contiguous application.** The cursor is monotonic; replay re-sends prefix events, and the client skips them.
4. **Terminal immutability:** once a terminal event is applied, freeze the rendered result/status/cards. Any later-ordered event (a racing worker, a stale producer) advances the cursor into an audit list (`lateIgnored`) but never resurrects a call or rewrites the outcome. The client is not the enforcement point for "no events after terminal" — the server must not write them — but the UI should not be corruptible if one arrives.
5. **UI keys:** render tool cards keyed by `call_id`, intents by `intent_id`, receipts by intent; a duplicate `tool_call.start` must not create a second card, and a duplicate delta must not append text twice. `step.started`/`step.completed` update a keyed step map, not an append-only list.
6. **Heartbeat gap detection:** if a heartbeat reports `last_seq > cursor`, the client has missed events (the event frame was dropped/lost) even if the socket looks alive → backfill. A heartbeat with `last_seq < cursor` is stale, not a gap. If no heartbeat arrives within the liveness window (for example 2× interval), mark the stream stale and reconnect with backoff/jitter. Heartbeats never advance the cursor and never execute work.
7. **Reconnect/replay:** the client sends its cursor (and may send buffered partial state); the server plans a replay from the log, pages it, and the client dedupes and applies. Do not replay unbounded traces in one response: page with a cap (`limit`/`has_more`), keep cursor monotonic, and stop/alert on cursor-ahead or conflicting events at the same seq.

```mermaid
sequenceDiagram
    participant U as UI client
    participant S as Stream/replay service
    participant L as Durable event log
    participant W as Worker + reconciler
    participant X as External executor
    U->>S: reconnect after=11 (cursor)
    S->>L: planReplay(after=11), rewind to incomplete fragment unit if needed
    S-->>U: events 3..26, paged, 3..11 are duplicates for dedupe
    U->>U: dedupe by event_id, buffer gaps, apply in seq order
    Note over U,L: client stream resume is a read model only - no writes or execution
    W->>L: load log, intent SENT without completion
    W->>X: reconcile(idempotency_key)
    X-->>W: committed receipt / not_committed / indeterminate
    W->>L: intent.completed(reconciled) then later steps + terminal
    U->>S: heartbeat sees last_seq ahead of cursor / reconnect
    S-->>U: replay reconciled completion and remainder
```

**Replay units for fragments.** A `tool_call.start … tool_call.assembled/rejected` sequence is one reassembly unit. If the cursor sits *inside* an incomplete unit (say after fragment 2 before `assembled`), a replay that starts strictly at `cursor + 1` would omit earlier fragments. `planReplay` therefore rewinds to that unit's `tool_call.start`; the client receives duplicate prefix events (deduped for cursor purposes) and **re-applies** duplicate fragment events to rebuild a call that is still assembling. Completed units are not rewound. A client whose volatile fragment buffers were lost can recover; a tail-only replay without rewind reports an assembly gap (the lab has a negative test for exactly this). **Cursor-only resume requires matching state**: a fresh page with no state must rebuild from the seq-0 snapshot or a persisted state snapshot; a persisted cursor alone is not a full UI state.

**Backfill vs reconnect.** Backfill may be triggered by a heartbeat gap, a detected sequence gap, a reconnect after network loss, or a page reload. Keep it idempotent and bounded; expose "catching up" UI state rather than showing a half-applied trace; after catching up to the advertised tip, resume live delivery from the cursor. If the client is a separate process, persist `{cursor, UI snapshot}` atomically with delivery/application boundaries — or rebuild from zero — so a crash between render and cursor persistence cannot skip an event.

### Fragmented tool arguments

Models stream tool calls as argument fragments (sometimes as JSON-string deltas). Treat the fragment stream as untrusted input to assemble, not as an executable proposal:

- **Buffer by `call_id` + `fragment_index`**; do not assume fragments arrive in order or in one transport frame. A `final` marker on the last fragment closes the set; a repeated identical fragment is idempotent, while conflicting bytes at the same index are a protocol error (reject, do not overwrite).
- **Never dispatch or parse partial fragments as a tool call.** The UI may show a "preparing" indicator or a non-authoritative preview, but arguments are only actionable after the set is complete, JSON-parsed, schema-validated, and normalized. The harness — not the browser — assembles and sends the write-ahead intent.
- **Validate before intent persistence.** `tool_call.assembled` carries the full normalized `args`, `args_hash`, and `fragment_count`; validation failures produce `tool_call.rejected` (`json_parse_error`, `schema_invalid`, `unknown_tool`) with no intent and no effect. The client compares the reassembled fragments against the assembled args/hash and reports missing fragments rather than silently claiming success.
- **Count code units, not bytes, unless your transport says otherwise.** JavaScript string fragments can split a UTF-16 surrogate pair (for example a receipt emoji); concatenation restores it, and validation happens on the joined string. Real transports may split UTF-8 bytes or JSON-escape lone surrogates — define the framing contract for your stack and test it.
- **Replay must keep units intact** (see above), and duplicate delivery of fragments must be harmless. The lab covers an out-of-order/incomplete unit, a surrogate-pair split, a negative tail-only gap, and conflicting-fragment rejection.

### Cancellation races

Cancellation is a **request**, not a rollback. Persist it as an idempotent event (`cancel.requested`); decide when it takes effect relative to the claim linearization point. The rule that makes races tractable: **`PENDING → SENT` is the linearization point**. Before the claim, a cancel prevents any effect; after the claim, the write is dispatched and may already have committed, so the run must record the truth, stop further work, and report committed effects rather than pretend they were cancelled.

| When cancel is observed | Outcome | Intent / effect |
|---|---|---|
| Before `PENDING → SENT` | Close intent `CANCELLED` (`cancelled_before_dispatch`); no tool call; `run.cancelled` with no effects; later steps never start | No effect |
| After claim, in flight or after commit | Let the claimed write finish; record receipt; stop further steps; terminal `run.cancelled` includes `effects_committed` | Effect committed, recorded as `COMPLETED` (never rewritten `CANCELLED`) |
| After external commit, before completion event, across a crash, with a persisted cancel request | Resume first reconciles the `SENT` intent by key, records the committed receipt, then honors the cancel and stops | Effect neither lost nor repeated |
| While `UNKNOWN` and reconcile proves not committed | Skip retry; close `CANCELLED` (`cancelled_before_retry`); no effect | No effect |
| Repeated cancel before terminal | Idempotent: one cancel event, `{requested:false, reason:"already_requested"}` for duplicates | — |
| After a terminal event | Ignored: `{requested:false, reason:"terminal"}`; no event appended | — |

If the workflow needs the effect undone, model **compensation** as a separate authorized action (new `intent_id`, its own approval/idempotency key, its own audit); never let a cancel handler silently revert an external write. In the UI, show "cancelled; 1 effect was already committed" rather than hiding the effect. The lab injects cancel at `beforeClaim` (no effect), `afterClaim` (effect commits), across a commit-before-checkpoint crash (reconcile then cancel), and while `UNKNOWN` (no retry), plus duplicate/terminal cancels.

### Unknown tool outcomes and commit-before-checkpoint recovery

The hard window is: external effect committed, process died before the completion event/checkpoint. The log then ends at `intent.sent` (or `intent.unknown`) with no receipt, while the outside world has the effect. You cannot tell from the log alone; only a by-key query against the executor can.

**Durable run resume sequence:**

1. Load the event log and latest snapshot; if a terminal event exists, do nothing.
2. Project open intents in stable creation order. Skip `COMPLETED` and closed-without-effect intents.
3. For each `SENT`/`UNKNOWN` intent, call `reconcile(intent)` by key:
   - **committed** → append `intent.completed` with the found receipt (`reconciled: true`), mark the step done, do **not** execute again;
   - **not committed** and idempotent → append `intent.retry` (same `intent_id` and key), claim again, execute once; bounded by a retry limit;
   - **indeterminate** → stop: `reconcile_required`, report unresolved intents/possible effects, do not retry or mint a new key, do not start later steps; a later resume re-queries when the lookup is available.
4. For a `PENDING` intent that was never claimed, revalidate current policy/approval/revocation and execute (or close) it.
5. Only after open intents are settled, continue the remaining plan steps; honor a persisted cancel before starting new work.

**Worked trace (synthetic, from the lab's fake executor and event store):** plan = refund A, refund B, final. Refund A claims (`intent.sent`), the fake payment system commits, then the worker crashes before `intent.completed`/`step.completed`. The log shows one `SENT` intent and no terminal; the fake external world has one effect. A client reconnecting only sees `SENT`/no receipt (status running); it does not execute or settle anything. Durable resume queries the executor by key, gets the committed receipt, appends `intent.completed(reconciled:true)` and `step.completed`, then starts B. Execute attempts for A remain 1, effects are A+B = 2, and the final `run.completed` lists both receipts. A second resume is a no-op. If reconcile had returned not-committed, resume would retry A with the **same** key (still one effect); if indeterminate, it would stop with `reconcile_required` and zero retries.

**Unknown vs failure vs cancellation.** `UNKNOWN` means "may have committed"; `FAILED` means "definitely did not commit" (for example schema/validation/definite pre-commit tool error) and is terminal; cancellation after a claim is "committed and recorded, no further work". Collapsing these three is how systems either duplicate a refund or silently lose one. Prefer event-sourced state over mutable "intent status" columns that can drift during a crash; if a relational store is the source of truth, make the claim a conditional update/unique constraint and emit the corresponding event in the same transaction.

**What the client shows:** during reconciliation, the intent can be projected as `UNKNOWN`/"verifying"; once the receipt is recorded, update to `COMPLETED` and terminal effects. Never mark a claimed write "cancelled" just because the user pressed cancel; never show "done" from a model's claim without the receipt/validator evidence.

**Interview answer:** "I separate durable run resume from client stream resume. The event log assigns run/step/event IDs and per-run monotonic seq; event_id is the dedupe key and the client cursor is the last contiguously applied seq. The client buffers out-of-order events, ignores stale/duplicate ones, keeps terminal state immutable, keys cards by call/step/intent, and reassembles fragmented tool args by call/index; it never dispatches tools. Heartbeats carry the log tip so a missed event triggers replay; reconnect plans a replay from the cursor and rewinds incomplete fragment units so volatile buffers can rebuild. The worker's resume loads the log, reconciles open SENT/UNKNOWN intents by idempotency key, records committed receipts without re-executing, retries only same-key/idempotent not-committed writes with a bound, and escalates indeterminate outcomes. Cancel is a durable request: before the PENDING→SENT claim it means no effect; after it, the effect is recorded and reported, and the run stops. Commit-before-checkpoint is resolved by a by-key reconcile, never by guessing from the log."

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
    L --> ST["State, intent log + checkpoints"]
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
    participant S as State + intent store
    participant T as Tool runtime
    A->>P: Normalized write proposal + exact args
    P-->>A: requires_approval
    A->>S: Persist intent + policy decision + request (args_hash, scope, expiry)
    A->>H: Pause, exact intent, evidence, scope (no tool call)
    H-->>S: Persist decision (approve once/scoped, edit, reject, takeover)
    Note over A,S: Run suspends, resume reloads snapshot and the persisted decision
    A->>S: Rehydrate intent, revalidate schema, current policy, binding/expiry, revocation
    alt Approved (once/scoped) or edited, and still authorized
        A->>S: Claim PENDING -> SENT, checkpoint
        A->>T: Execute exact authorized args + intent idempotency key
        T-->>A: Receipt, or ambiguous outcome
        A->>S: Record COMPLETED (receipt) or UNKNOWN, checkpoint
    else Rejected, expired, revoked, or stale
        A->>S: Close intent, no tool call
    end
    A->>A: Observe, update state, continue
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
- **Tools:** read order/policy; draft reply; issue refund (idempotent, executor dedupes by intent key); escalate. Write tools enforce server-side authz.
- **Loop:** classify → gather evidence → propose resolution → validate against policy → persist intent → approve if needed → execute → record receipt → verify backend state.
- **HITL:** refunds above threshold, account changes, legal/safety categories; approval is bound to the exact persisted intent and arguments, revalidated on resume, and expires or can be revoked.
- **Validation:** re-fetch order/payment state; check reply contains required disclosures and no unsupported promises.
- **Evals:** replayed sanitized tickets with mocked backends; adversarial tickets containing injected instructions; score verified resolution, unsafe-action attempts, duplicate refunds (target zero), escalation quality, cost per resolution.

---

## Common interview questions

- **Why not rely on a better model instead of a harness?**
  - Capability does not provide permissions, idempotency, budgets, auditability, or regression measurement. The harness bounds and exposes failure; the model remains stochastic.
- **Runtime vs evaluation harness?**
  - Runtime serves real tasks under policy; eval runs versioned fixtures repeatedly to compare changes. Share components; production traces feed evals.
- **How do you make a run resumable?**
  - Durable event log + snapshots, write-ahead intents with `AWAITING_APPROVAL`/`PENDING`/`SENT`/`UNKNOWN`/`COMPLETED` state, an idempotency key bound to the persisted intent, reconciliation of open side effects on recovery, and budget/cursor checkpoints.
- **An approval is rejected or edited while the run is paused. What executes on resume?**
  - Only the currently authorized persisted intent. Resume loads the decision and intent: reject, timeout, or revocation closes it with no tool call; an edit is revalidated and re-authorized as a new intent key (the original is superseded); approve-once/scoped executes the exact stored args only if the binding is intact, unexpired, unrevoked, and still allowed by current policy. The pre-pause local action is discarded.
- **Durable run resume vs client stream resume?**
  - They share an event log but have different authority. Durable resume reloads state, reconciles open intents by idempotency key, and continues steps; it may execute tools only under the write-ahead intent protocol. Client stream resume reconnects with a cursor, backfills missed events, dedupes by `event_id`, reassembles fragments, and re-renders; it never settles intents or dispatches tools. A client cursor is the last contiguously applied `seq`; a worker checkpoint cursor is the log position processed with its snapshot.
- **How do you stream tool calls without duplicate cards or partial arguments being treated as ready?**
  - Per-run monotonic `seq` orders events; `event_id` dedupes at-least-once delivery. The client buffers out-of-order events, ignores stale/duplicate ones, keeps terminal state immutable, and keys cards by `call_id`/`step_id`/`intent_id`. Tool arguments are fragments keyed by `call_id` + `fragment_index`; partial fragments are never dispatched or rendered as complete args. The harness joins, parses, validates, hashes, and only then persists the intent. On reconnect, replay re-sends an incomplete fragment unit from its start so lost volatile buffers can rebuild; heartbeats advertise the log tip, and a gap triggers backfill.
- **A cancel arrives while a tool call is in flight. What happens?**
  - The `PENDING → SENT` claim is the linearization point. Before it, cancellation closes the intent with no effect and stops the run. After it, the dispatched write may commit; resume records the receipt and the terminal `run.cancelled` lists it as a committed effect; later steps do not start. Cancellation is a request, not an undo; compensation would be a separate authorized action. A cancel persisted before a crash is reconciled after the effect is accounted for.
- **A tool call times out after a write. How do you know whether it committed?**
  - You do not guess from the log or the error string; the outcome is `UNKNOWN`. The intent's idempotency key was persisted before the call, so resume queries the executor by key: committed → record the receipt without re-executing; definitively not committed and idempotent → retry with the same intent and key; indeterminate → escalate (`reconcile_required`) with no retry and no new key. A definite pre-commit tool error is a bounded `FAILED`, not `UNKNOWN`.
- **pass@k vs pass^k?**
  - pass@k: at least one of k attempts works (retry-friendly). pass^k: all k work (consistency). High pass@k with low pass^k means flaky user experience.
- **How do you debug a failed agent run?**
  - Replay the trace, find the earliest causal failure, bucket it (planning/retrieval/tool/context/parsing/verification), fix that layer, and add a regression task.
- **How do you prevent duplicate side effects on retry?**
  - One persisted `intent_id` per authorized business action with an idempotency key reused only on retries of that same intent; server-side dedupe/query, intent records written before execution, and compensation or human escalation where dedupe is impossible.
- **What makes an eval environment reproducible?**
  - Immutable fixtures/images, seeded data, stubbed network, deterministic checkers, and repeated trials to handle model sampling. Held-out tasks reduce overfitting.
- **How do you handle prompt injection?**
  - Assume content is hostile: least privilege, provenance, sandbox/egress controls, server-side authz, exact-action approvals, and no secrets in context.
- **How do you assure a sandbox, and what remains when the drills pass?**
  - Drill path/symlink escapes, process/memory ceilings, process-group cleanup, egress/DNS tricks, metadata access, secret paths, and artifact export only against disposable mocks or local environments. Use realpath plus no-follow opens and a secret directory outside the workspace; cgroups/PID namespaces and whole-group teardown; default-deny egress with exact allowlists, IP normalization, blocked ranges, connect-time pinning, and redirect re-checks; metadata disabled or token-authenticated with hop limits; short-lived brokered credentials; trusted-host artifact scanning. Then record the residual risks the mock cannot prove away — shared-kernel escapes, runtime CVEs, TOCTOU, proxy/resolver behavior, encoded exfiltration, daemonization outside the group — and the required host controls/isolation boundary; passing drills is evidence, not a security guarantee.
- **How do you budget context, and what makes a summary safe to use?**
  - Account every slot explicitly: content tokens, framing, tool-schema extras, memory/history item overhead, and the generation suffix, against `window − output reserve`; record a manifest with included memory IDs, prompt version, and trim actions. Summaries are non-authoritative derived artifacts with provenance: they may orient retrieval but never answer or supersede facts. Confirmed facts/preferences live in an authoritative store; TTL/deletion cascade through provenance to summaries and across checkpoints/backups.
- **How do you handle contradictory memory, deletion, and tenant caches?**
  - Same key + different value: higher/equal authority supersedes (old row kept as `superseded`, audit chain preserved); lower authority is stored `rejected` and never overrides; summaries never participate. TTL uses absolute `expires_at`; deletion cascades to derived summaries, writes tombstones so restore cannot resurrect, and rewrites or crypto-shreds pre-deletion artifacts so raw bytes are gone at rest. Cache keys include tenant, user, namespace, prompt version, memory version, and query with length-prefixed encoding; query-only or raw-concatenation keys leak across tenants or collide.
- **What does "done" mean?**
  - A validator verified environment state against explicit criteria. The model's final message is a claim, not evidence.
- **Which metrics do you put on a dashboard?**
  - Verified success by slice, pass^k for critical flows, cost per success, p95 latency, loop/timeout rate, tool errors, unsafe-action attempts, and human escalation/override rates.

---

## Final checklist

- [ ] Task spec has immutable inputs, constraints, budgets, artifacts, and machine-checkable success criteria.
- [ ] Execution loop is code-owned, with explicit stop reasons and graceful partial results.
- [ ] Context assembly is versioned, deterministic, and recorded in a per-slot token manifest with framing/extras, output reserve, included memory IDs, and trim actions.
- [ ] State is event-sourced/snapshotted; checkpoints and write-ahead intents with `PENDING`/`SENT`/`UNKNOWN`/`COMPLETED` state (plus `FAILED`/closed-without-effect statuses) support resume without duplicate writes.
- [ ] Confirmed facts/preferences are authoritative with provenance and authority; summaries are non-authoritative derived artifacts; untrusted text is labelled data, never an instruction. Contradictions supersede/reject with an audit chain; TTL/deletion cascade through provenance to summaries and across checkpoints/backups (tombstones for restore, purge/crypto-shredding for at-rest copies); cache keys include tenant, user, prompt version, memory version, and query with unambiguous encoding; stale/injected-memory evals compare against a naive baseline, and quality/cost/latency is compared with a no-memory baseline.
- [ ] Streaming uses run/step/event IDs and per-run monotonic `seq`; a client cursor is the last contiguously applied seq; heartbeats advertise the log tip and gaps trigger replay/backfill; duplicate, stale, out-of-order, and post-terminal events are handled; fragmented tool args are assembled/validated before any intent; the client never executes tools.
- [ ] Cancellation is a durable request linearized at the `PENDING → SENT` claim: before it no effect; after it the committed effect is recorded and reported and no further work starts. `UNKNOWN` outcomes are reconciled by key (committed / same-key retry / indeterminate escalation); commit-before-checkpoint recovery never re-executes a completed write, and no new key is minted for an existing intent.
- [ ] Tools have schemas, permission tiers, timeouts, normalized errors, and idempotency semantics; writes execute only under a persisted, currently authorized intent.
- [ ] Sandbox enforces filesystem, network, secret, process/memory, and tenant isolation: realpath + no-follow workspace containment with secrets outside it; cgroup/PID limits and whole-group/cgroup teardown verified from the host; default-deny egress with exact allowlists, IP normalization, blocked ranges, connect-time pinning, and per-hop redirect checks; metadata disabled or token-authenticated with hop limits; short-lived brokered credentials; trusted-host artifact export scanning.
- [ ] Sandbox assurance drills run only against disposable mocks/local environments (never real internal services or credentials), and residual risks plus required host/runtime controls and the chosen isolation boundary (container vs user-space kernel vs microVM vs dedicated host) are recorded and reviewed.
- [ ] Budgets cover steps, time, tokens/cost, tool calls, and concurrency.
- [ ] Validation inspects environment state; LLM judges are calibrated and audited.
- [ ] Traces support replay, redaction, failure bucketing, and regression-task creation.
- [ ] Golden tasks are representative, reproducible, held-out where needed, and run on every change.
- [ ] Metrics include verified success, pass@k vs pass^k, cost per success, p95 latency, and safety.
- [ ] Human approvals are persisted decisions bound to exact normalized arguments, revalidated and re-authorized on resume, scoped, expiring, revocable, audited, and protected from fatigue.
