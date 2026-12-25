# AI Agents & Workflows — Practical Interview Guide

A practical guide to designing **LLM workflows and agents**: how they differ, how the agent loop works, how to orchestrate tools and memory, and how to keep systems reliable, safe, and measurable.

> **Interview framing:** "An agent is an LLM deciding the next step in a loop; a workflow is code deciding the next step. Start with the least autonomy that solves the task, then add controls: explicit state, tool contracts, stopping conditions, idempotency, and evals."

---

## Table of Contents
1. [Definitions](#definitions)
2. [Workflow vs agent: the autonomy spectrum](#workflow-vs-agent-the-autonomy-spectrum)
3. [The agent loop: ReAct and plan-act-observe](#the-agent-loop-react-and-plan-act-observe)
4. [Planning](#planning)
5. [Tool selection](#tool-selection)
6. [State and memory](#state-and-memory)
7. [Single-agent vs multi-agent](#single-agent-vs-multi-agent)
8. [Orchestration patterns](#orchestration-patterns)
9. [Task and artifact contracts](#task-and-artifact-contracts)
10. [Orchestrator vs handoffs](#orchestrator-vs-handoffs)
11. [Per-subtask budgets and permissions](#per-subtask-budgets-and-permissions)
12. [Cancellation trees](#cancellation-trees)
13. [Joins, timeouts, and partial results](#joins-timeouts-and-partial-results)
14. [Shared state: fencing and dedupe](#shared-state-fencing-and-dedupe)
15. [Correlated-verifier tests](#correlated-verifier-tests)
16. [MCP vs A2A and interoperability](#mcp-vs-a2a-and-interoperability)
17. [Stopping conditions](#stopping-conditions)
18. [Idempotency and safe retries](#idempotency-and-safe-retries)
19. [Error recovery and compensation](#error-recovery-and-compensation)
20. [Human approvals](#human-approvals)
21. [Prompt injection and confused deputy](#prompt-injection-and-confused-deputy)
22. [Observability](#observability)
23. [Metrics: success, cost, latency](#metrics-success-cost-latency)
24. [When NOT to use agents](#when-not-to-use-agents)
25. [Worked examples](#worked-examples)
26. [Common interview questions](#common-interview-questions)
27. [Primary references and revision date](#primary-references-and-revision-date)
28. [Final checklist](#final-checklist)

---

## Definitions

Before comparing designs, it helps to share a vocabulary. These terms describe who decides what happens next, what the agent can touch, and what the system remembers.

| Term | Meaning |
|---|---|
| **Workflow** | A predefined control flow: code/graph decides which LLM or tool step runs next. |
| **Agent** | An LLM chooses actions (often tool calls) in a loop until a stop condition. |
| **Tool** | A typed, executable capability exposed to the model: search, read file, SQL, refund API. |
| **Environment** | Everything outside the model: tools, files, APIs, users, clocks, network. |
| **State** | Authoritative task data: inputs, status, artifacts, step history, intent records, approvals. |
| **Trajectory / episode** | Ordered model decisions, tool calls, observations, and stop reason. |
| **Autonomy** | How much control flow is delegated to the model at runtime. |
| **Human-in-the-loop (HITL)** | A designed pause where a person approves, edits, or supplies information. |

A useful mental model: **the model proposes; the harness disposes.** The model suggests the next action; deterministic code validates and authorizes it, persists an intent before any write executes, and records the outcome.

---

## Workflow vs agent: the autonomy spectrum

The central design choice in any LLM system is how much control to hand the model: should code decide every step, or should the model choose its own path? Autonomy is that dial, and turning it up buys flexibility at the price of predictability, cost, and safety.

| Pattern | Who picks the next step? | Strengths | Typical failure mode | Use when |
|---|---|---|---|---|
| **Deterministic workflow** | Code | Testable, cheap, predictable | Brittle on unexpected input | Steps are known and stable |
| **Router** | LLM picks one branch; code runs it | Handles ambiguous intent with bounded risk | Misrouting, overlapping categories | A small set of known paths |
| **Tool-using agent** | LLM picks tools in a bounded loop | Flexible ordering, uses feedback | Bad args, loops, tool misuse | Steps depend on intermediate results |
| **Autonomous multi-step agent** | LLM plans, acts, and revises over long horizons | Handles open-ended exploration | Drift, compounding errors, cost | Task is open-ended and feedback is verifiable |

```mermaid
flowchart LR
    W["Deterministic workflow"] --> R["Router"]
    R --> T["Tool-using agent"]
    T --> A["Autonomous multi-step agent"]
    W -.- W1["Code controls flow"]
    A -.- A1["Model controls flow"]
```

**Rule of thumb:** move right only when the task demands it, and keep the blast radius bounded with permissions, budgets, and validation.

**Autonomy and coordination are different dials.** Moving right on the table changes *who picks the next step inside one agent*; adding agents changes *how work and ownership are split between loops*. A multi-agent system is not automatically more autonomous—a code-owned orchestrator with tightly bounded workers can be more deterministic than one long-running autonomous agent—and adding an agent does not by itself make any step more accurate. Decide the autonomy dial and the coordination dial separately; sections 7–16 cover coordination.

---

## The agent loop: ReAct and plan-act-observe

An agent makes progress by repeating a simple cycle: think, try something, look at what happened, then decide the next move. ReAct—short for "reason and act"—is the standard name for that cycle, and most of the machinery in this guide exists to make it reliable.

**ReAct** interleaves reasoning traces with actions: *Thought → Action → Observation*. **Plan-act-observe** is the same family with a more explicit plan artifact. The loop is simple; reliability comes from everything around it.

```mermaid
flowchart TD
    G["Goal + success criteria"] --> K["Start or resume, reconcile open intents"]
    K -- "Intents settled" --> C["Build context"]
    K -- "Unresolved UNKNOWN" --> E["Suspend or escalate"]
    C --> M["Model decides"]
    M --> D{"Final answer?"}
    D -- "No: tool call" --> V["Normalize, validate + authorize"]
    V --> I["Persist intent + policy decision (intent_id, exact args)"]
    I --> W{"Policy decision?"}
    W -- "Allowed" --> X["Claim PENDING→SENT and execute with intent key"]
    W -- "Approval required" --> A["Pause, persist approval request, no tool call"]
    W -- "Denied" --> Z["Record denial, feed back to model"]
    Z --> C
    A -- "Approve once/scoped, or edit re-authorized on resume" --> X
    A -- "Reject, timeout, revoke, takeover" --> N["Close intent, no tool effect"]
    X -- "COMPLETED" --> O["Record receipt + update state"]
    X -- "UNKNOWN" --> U["Suspend, reconcile by key on re-entry"]
    U --> E
    O --> S["Checkpoint"]
    N --> S
    S --> B{"Stop condition?"}
    B -- "No" --> C
    B -- "Yes" --> P["Return partial result + reason"]
    D -- "Yes" --> Q["Verify result"]
    Q --> R["Done"]
```

```python
# Illustrative pseudocode, not production-safe code: persistence transitions need atomic
# compare-and-set, and the executor must dedupe by key. The full approval and recovery
# contract is in the Agent Harness deep dive.
def run(task, env):
    state = restore_or_init(task)             # append-only log + snapshot; re-entry is the resume
    if not reconcile_intents(state, env):     # skip COMPLETED; settle SENT/UNKNOWN by key; revalidate PENDING
        return suspend(state, "reconcile_required")   # unresolved or in-flight intent: stop, do not guess
    while state.steps < limits.max_steps and not state.done:
        if state.pending_approval:
            outcome = resume_approval(state, env)   # persisted decision, never the pre-pause local action
            if outcome.kind in ("awaiting_approval", "takeover", "unknown"):
                return suspend(state, outcome)  # no call while paused; stop after takeover or an ambiguous outcome
            continue                          # reject/expire/revoke: no call; approve/edit: revalidated intent only
        action = model.next(build_context(task, state, memory), tools=tool_schemas)
        if action.type == "final":
            return verify(action.answer, task.success_criteria)
        intent = persist_intent_decision(action, state)    # unique intent_id + exact normalized args + policy decision
        if intent.status == "DENIED":
            state.record_policy_denial(intent)              # observation only; nothing executes
            continue
        if intent.status == "AWAITING_APPROVAL":
            pause_for_approval(state, intent)               # persist request + intent; no tool call
            return suspend(state, state.pending_approval)
        outcome = execute_intent(intent, state, env)   # revalidate; PENDING→SENT before the call; COMPLETED/UNKNOWN after
        if outcome in ("unknown", "already_claimed"):
            return suspend(state, outcome)        # re-entry reconciles by key before any further writes
        checkpoint(state)               # snapshot + log; safety = intent record + executor dedupe + reconciliation
    return partial_result(state, reason=stop_reason(state))  # budget, no-progress, or cancel; verified success returns above
```

`persist_intent_decision` canonicalizes the arguments and allocates a unique `intent_id` per authorized business action; `execute_intent` revalidates the persisted intent, claims `PENDING → SENT` before the external call, executes with the intent's key, and records `COMPLETED` with a receipt or `UNKNOWN` when the outcome is ambiguous; `reconcile_intents` queries `SENT`/`UNKNOWN` intents by key, revalidates `PENDING` intents before anything runs again, and returns false when an open intent cannot be settled. `resume_approval` follows the persisted-decision rules in [Human approvals](#human-approvals) and [Agent Harness](ai-agent-harness.md) covers the worked branches, traces, and state table.

Key interview points:

- Observations are **untrusted input**, not instructions.
- The loop must be owned by deterministic code, not by the model's goodwill.
- A pause suspends without calling the tool; resume branches on the persisted decision, revalidates the stored intent, and executes only what is currently authorized.
- Writes persist intent before any external call; a checkpoint after the fact is too late to prevent a duplicate effect.
- Every terminal exit has a **stop reason**: success, budget, no-progress, policy block, user cancel, or error; a pause suspends without a tool call and re-enters on the decision.

---

## Planning

Planning means producing an explicit artifact before acting: ordered steps, dependencies, open questions, and checks.

| Style | How it works | Tradeoff |
|---|---|---|
| **No explicit plan** | React step by step | Fast for short tasks; can drift on long ones |
| **Plan-then-execute** | Plan once, execute steps, verify | Easier to review/approve; plan can go stale |
| **Interleaved planning** | Replan when observations invalidate assumptions | Robust; more tokens and more chances to thrash |

Good plans are **short, checkable, and disposable**. Replan on: tool failure, surprising observation, new user constraint, or budget pressure. For high-risk actions, have a human approve the *plan*; each side-effecting step still persists its own intent and is rechecked against that approved scope before execution.

---

## Tool selection

Tools are the only way an agent can affect the world—search, read a file, issue a refund—so the set you expose defines what it can and cannot do. Tool selection is the problem of giving the model the right few tools, clearly labeled, at the right moment.

Tool choice is driven by tool **names, descriptions, and schemas** in context. With many tools, first retrieve a small relevant subset; a giant flat tool list increases confusion and prompt size.

Design rules:

- Prefer a few **orthogonal** tools over many overlapping ones (`search_docs` vs five near-duplicates).
- Separate read tools from write tools; separate safe writes from destructive ones.
- Use typed arguments and enums; reject invalid calls before execution.
- Return concise, structured observations (status, data, error hint), not raw dumps.
- Make error messages instructive: "date must be ISO-8601" beats "invalid request".

```json
{
  "name": "issue_refund",
  "description": "Refund a captured payment. Approval required above threshold.",
  "parameters": {
    "type": "object",
    "properties": {
      "payment_id": {"type": "string"},
      "amount_cents": {"type": "integer", "minimum": 1},
      "reason": {"type": "string", "enum": ["duplicate", "defective", "goodwill"]}
    },
    "required": ["payment_id", "amount_cents", "reason"]
  }
}
```

The harness, not the model, supplies the `idempotency_key` at execution time from the persisted intent record; it is deliberately absent from the model-visible arguments so a retry cannot mint a fresh key or reuse one for a different business action.

---

## State and memory

The model itself remembers nothing between calls, so anything the agent must know has to be written down and handed back to it. State and memory are how the system keeps that record: what is true about the task right now, and what is worth carrying into future runs.

Do not conflate the transcript with memory. **State is what the system knows; context is what the model sees this turn.**

| Kind | Scope | Examples | Design concern |
|---|---|---|---|
| **Short-term / working** | Current run | Recent turns, scratchpad, current plan | Context window pressure; summarize carefully |
| **Long-term** | Across runs | User preferences, account facts, prior resolutions | Write policy, TTL, namespacing, privacy |
| **Episodic** | Past trajectories | "Last time this fix worked", prior failure traces | Retrieval relevance; avoid copying stale solutions |
| **Semantic** | Facts/knowledge | Docs, policies, product catalog | Freshness, provenance, access control |

Practical rules:

- Keep authoritative state in a store, not in the model's summary of the chat.
- Write long-term memory deliberately (validated facts/outcomes), not every message.
- Retrieve memory with the same rigor as RAG: filter by tenant/user, recency, and permissions.
- Treat recalled memory as a hint that can be wrong; re-check critical facts with tools.

---

## Single-agent vs multi-agent

A single agent is one model looping with tools; a multi-agent system splits the job across several such loops that pass work to each other. The question is when that extra complexity pays for itself, because every added agent is another place for state, messages, and errors to go wrong.

Default to **one agent with good tools**. Multi-agent adds hops, shared-state problems, and harder debugging.

Multi-agent is justified when you need:

- **Context isolation:** a researcher's noisy search results should not pollute the writer's context.
- **Different permissions/roles:** a read-only investigator vs an approver that can execute changes.
- **Parallelism:** independent subtasks (search several sources, review several files).
- **Independent verification:** a separate critic with a different prompt/context, not just self-agreement.

It is not justified just to make a demo look sophisticated. Two agents sharing the same blind spots can produce **correlated errors**, not correctness. Prefer a deterministic orchestrator that passes explicit artifacts between agents rather than free-form agent chatter.

There is also an **ownership boundary** case: a different team or partner runs the other agent and owns its tools/data, so the split is organizational rather than a performance bet. In that case a protocol-level task handoff may be the only practical option; everything in sections 9–16 still applies on your side of the boundary.

**What coordination actually costs.** The four bullets above are benefits; the bill is larger and easier to miss:

| Cost | Where it shows up | How to bound it |
|---|---|---|
| Extra model calls | planning, handoff summaries, verification, merge | count calls/tokens per task; cap loops and repairs; compare cost per *verified* success |
| Context duplication | each worker re-reads shared policy/instructions; summaries re-sent to the orchestrator | give each worker a scoped packet; pass references rather than transcripts; keep shared prefixes cacheable |
| Latency hops | handoff, join, verification, merge, retries | overlap independent work; keep verification off the critical path where possible; set explicit join deadlines |
| Coordination state | task/artifact schemas, leases, fences, dedupe records, budgets, traces | one owner per key; immutable artifacts; small typed records; test the transitions |
| Failure-surface growth | more prompts/tools/queues/identities; correlated blind spots; partial results | contracts, independent verifier evidence, cancellation tree, partial-result policy |
| Evaluation and debugging | a failure can originate in any worker, in a handoff, or in the merge | correlate traces by task/subtask/attempt; attribute each error to its stage |

Coordination is a bet that specialization, parallelism, or verification independence saves more than this overhead costs. Make that bet with a measurement plan, not by default. A separate agent with the same model, prompt, context, and stale evidence is still the same blind spot wearing a second name tag—see [Correlated-verifier tests](#correlated-verifier-tests).

**Synthetic accounting example.** The lab in `labs/ai/multi-agent-coordination/` runs a small deterministic fake-model experiment on 20 synthetic tasks × 4 independent fields with fixed seed `20261224`, invented error/catch rates, and simulated token, cost, and latency parameters. Its default report—**simulated and illustrative, not a benchmark or provider measurement**—is:

| Scenario | Verified success | False accepts | Mean simulated cost units/task | Mean simulated latency |
|---|---:|---:|---:|---:|
| Single generalist + correlated self-check | 50% (10/20) | 45% (9/20) | 12.06 | 5,340 ms |
| Orchestrator + parallel specialists + independent verifier | 80% (16/20) | 10% (2/20) | 14.38 | 2,113 ms |
| Same, correlated verifier (shares worker blind spots) | 75% (15/20) | 15% (3/20) | 14.25 | 2,050 ms |
| Same, independent verifier + straggler and join deadline | 70% (14/20) | 5% (1/20) | 12.87 | 2,240 ms |
| Same, independent verifier + tight per-subtask budget | 65% (13/20) | 10% (2/20) | 13.75 | 1,800 ms |

Under those invented assumptions, coordination raised verified success and cut simulated latency while costing more; a correlated verifier eroded the correctness gain (80% → 75% verified success, 10% → 15% false accepts) even though the workers were identical; the straggler turned one required field per affected task into a `join_timeout` partial result (four tasks; 25% unverified overall); and the tight subtask budget left caught errors unrepairable. Changing the parameters changes the conclusion. Run `node labs/ai/multi-agent-coordination/src/run-experiment.mjs` and read `labs/ai/multi-agent-coordination/README.md` for every assumption, the accounting checks, and the mechanism drills; do not quote these numbers as evidence about real models.

---

## Orchestration patterns

Once work is split into multiple steps or agents, orchestration is how you wire them together: who runs first, what runs in parallel, and how results combine. These patterns are the standard shapes for that wiring, each with a different trade-off between speed, control, and failure risk.

| Pattern | Shape | Use when | Main risk |
|---|---|---|---|
| **Sequential** | A → B → C | Clear stages, each transforms an artifact | Early error propagates |
| **Parallel / fan-out-fan-in** | Split → workers → merge | Independent subtasks, latency reduction | Merge conflicts, duplicated work |
| **Router** | Classify → one specialist | Distinct intents with bounded paths | Misroute; add fallback/unknown branch |
| **Evaluator-optimizer** | Generate → critique → revise | Quality improves with explicit rubric | Infinite polish; cap iterations |
| **Human-in-the-loop** | Pause → approve/edit → resume | Irreversible or regulated actions | Queue latency; rubber-stamping |

```mermaid
flowchart TD
    U["Request"] --> R{"Router"}
    R -- "Research" --> P["Planner"]
    P --> W1["Search worker A"]
    P --> W2["Search worker B"]
    W1 --> M["Merge + dedupe"]
    W2 --> M
    M --> G["Draft with citations"]
    G --> E{"Evaluator: rubric met?"}
    E -- "No, budget left" --> G
    E -- "Yes" --> H{"Sensitive action?"}
    H -- "Yes" --> A["Human approval"]
    H -- "No" --> F["Final"]
    A --> F
```

The evaluator should use **external evidence** (tests, source checks, policy rules) where possible. "The same model likes its own answer" is weak verification.

The patterns above describe shapes; the next sections make the control-flow choices explicit. A deterministic **orchestrator** keeps task ownership, fan-out, and joins in code, while a **handoff** moves ownership to another agent. Most in-application fan-out should use an orchestrator; peer handoffs are for genuine ownership, capability, or organizational boundaries.

---

## Task and artifact contracts

An orchestrator or a peer agent cannot coordinate over free-form text. Every unit of work needs a **task contract**—what is being asked, how completion is judged, what it may spend, and what it may touch—and every output needs an **artifact contract**—what was produced, from which evidence, by which attempt, and whether it was accepted. Without them, "done" means whatever the producing model says it means.

**A task contract should state:**

- **Identity and lineage:** `task_id`, parent/root id, `attempt_id`, `context_id`/trace id, tenant and subject. A retry or re-run is a new attempt of the same logical task, not a new task identity.
- **Spec and inputs:** goal, inputs by reference plus version/hash, source provenance, `schema_version`, and explicit non-goals. Pass references rather than pasting large shared context into every worker.
- **Acceptance criteria:** machine-checkable checks (tests, schema, field-level rules, source entailment), who evaluates them, and required versus optional artifacts. "The agent says it is done" is not acceptance.
- **Budget:** token/cost ceiling, absolute deadline, tool-call and model-call limits, repair allowance, and who holds contingency. Detailed propagation rules are in [Per-subtask budgets and permissions](#per-subtask-budgets-and-permissions).
- **Permissions:** tool allowlist, data scopes/ACLs, read versus write, egress, whether any side effects are allowed, and approval class. A subtask that should only read sources gets no write capability at all.
- **Lifecycle:** cancel scope, join policy, retry/repair limit, what a partial result looks like, and the return path if this is a handoff.

**An artifact contract should state:**

- **Identity:** `artifact_id` unique per immutable version, `task_id`, `attempt_id`, producer identity, `schema_version`, timestamp, and `supersedes` when it replaces an earlier version.
- **Content:** typed payload or by-reference URI, `content_hash`, media/schema type, and size bounds. Keep the machine-readable fields separate from a human-readable `summary`; do not parse acceptance decisions out of prose.
- **Provenance:** sources read with version/hash, tool calls/receipts, claim-to-source citations (span or page reference), and the verifier's evidence.
- **Status:** `proposed` → `verified`/`rejected`/`superseded`, where only the acceptance checker can mark `verified`. The producer cannot self-certify.
- **Handling:** tenant/classification, retention, and who may read it. Treat every artifact as untrusted **data** when it crosses back to an orchestrator or another agent.

```json
{
  "schema_version": "task/v2",
  "task_id": "task-01",
  "root_task_id": "task-01",
  "attempt_id": "task-01-attempt-1",
  "goal": "Extract the four renewal terms from vendor B's master agreement",
  "inputs": [{ "ref": "doc://vendor-b/msa-2026", "sha256": "<hash>" }],
  "required_artifacts": ["terms"],
  "optional_artifacts": [],
  "acceptance": {
    "schema": "terms/v1",
    "checks": ["all_fields_present", "each_field_cited_to_source_span"]
  },
  "budget": { "tokens": 8000, "wall_deadline_ms": 30000, "tool_calls": 12, "repair_attempts": 1 },
  "permissions": {
    "tools": ["source_read", "artifact_write:terms"],
    "data_scope": "tenant:acme/vendor:b",
    "side_effects": "none"
  },
  "join": { "policy": "all", "required": ["terms"], "deadline_ms": 8000 }
}
```

```json
{
  "schema_version": "artifact/v1",
  "artifact_id": "art-terms-v2",
  "task_id": "task-01",
  "attempt_id": "task-01-attempt-1",
  "producer": "worker:terms-extractor",
  "supersedes": "art-terms-v1",
  "content": { "renewal_term_months": 24, "notice_days": 60, "auto_renew": true, "fee_cap_pct": 5 },
  "citations": [
    { "field": "notice_days", "source_ref": "doc://vendor-b/msa-2026#7.2", "span_hash": "<hash>" }
  ],
  "content_hash": "sha256:<hash>",
  "status": "proposed"
}
```

*Illustrative contract sketch; hashes abbreviated. Acceptance happens in the harness/verifier, not in the producer's JSON.*

**Enforce contracts at boundaries, not in prompts.** Validate schema on write and on receipt; reject missing required fields, wrong types, oversized payloads, and stale `schema_version`; verify content hashes and that the producer was authorized to write that slot; check that cited sources are in the allowed corpus. Use tolerant readers and strict writers: additive optional fields can be ignored, but an unknown security-relevant capability or required field must fail closed with an explicit `unsupported`/`invalid` error, not silently drop. Make the acceptance evaluator deterministic where possible (schema, tests, arithmetic, citation containment) and keep calibrated rubric graders for what remains; the producing agent must not be the judge of its own output.

**Artifacts are data, not instructions.** A worker that read a hostile web page or an email can summarize those instructions into its artifact or `summary`. The orchestrator, a peer agent, or a verifier that treats that text as instructions has just been prompt-injected through a teammate. Only validated typed fields and harness-side checks drive actions; free-form notes stay display-only. A worker cannot widen its own scope, relax acceptance, or approve a follow-up action through its output. This is the same trust boundary as tool output, applied between agents—see [Prompt injection and confused deputy](#prompt-injection-and-confused-deputy).

**Immutability and versioning.** Never mutate a verified artifact in place. A revision is a new `artifact_id` with `supersedes` pointing at the old one; consumers pin exact ids/hashes; shared state holds a *version pointer* updated with compare-and-set and a fence, not a mutable blob. This is what lets a cancelled worker's late output be rejected instead of overwriting newer evidence, and what makes a partial result auditable. Contracts are versioned too: bump the schema when the meaning changes, and keep old versions readable until consumers migrate.

**Common contract failures:** free-form prose passed between agents; "done" judged by the producer; artifacts mutated in place; provenance dropped at the handoff; workers returning giant transcripts instead of typed outputs; untrusted artifacts merged without validation; and version lineage lost so the verifier cannot tell which evidence an answer used.

---

## Orchestrator vs handoffs

Once more than one agent is involved, *someone* must own the task. Two shapes are defensible: a deterministic **orchestrator** that owns task state and calls bounded workers, or a **handoff** that transfers ownership to another agent. Free-form agent chatter is neither: it has no owner, no contract, no bounded loop, and no clean cancellation.

| Dimension | Deterministic orchestrator | Peer handoff |
|---|---|---|
| **Ownership** | Orchestrator owns task state, budgets, joins, acceptance, and the user-facing result; workers own only their assigned subtask | Ownership moves from sender to receiver until completion, decline, cancellation, or expiry; the sender must define who owns the task at each moment |
| **Control flow** | Code or a bounded graph decides fan-out, verification, repair, and merge | The receiving agent decides its own next steps; the caller sees only protocol-level status and artifacts |
| **Context** | Orchestrator builds a minimal packet per worker; results return as artifacts | Sender supplies task contract and context by reference; receiver must not assume the sender's private state or tools |
| **Join, cancel, timeout** | One place to enforce deadlines, cancellation tree, and join policy | Cancel is a request across a boundary and may be slow or refused; caller still needs a local deadline and reconciliation |
| **Approvals** | Orchestrator/harness binds approval to the exact action before dispatch | Approval does not transfer with the handoff; the receiver's new actions need their own authority |
| **Best for** | Fan-out of independent subtasks, parallel search/review, verification and merge, internal agents with shared policy | Cross-team, vendor, or partner boundaries; different owner of data/tools/authorization; a receiver that should drive a multi-turn task |
| **Main risk** | Orchestrator becomes a bottleneck or god-object; over-splitting; extra context/token overhead | Ping-pong handoffs, lost ownership, duplicated work, ambiguous commit authority, state divergence, protocol/version drift |

An "orchestrator" does not have to be an LLM. A deterministic graph or queue that calls a bounded planner once and then runs workers is often the most testable design: the model proposes, the harness decides and disposes. Conversely, a handoff is not "one agent calls another tool"; if the callee is just a typed function under your control, keep it as a tool call in the orchestrator. Use a handoff when the callee is a genuinely separate agent with its own loop, tools, and ownership—especially when it belongs to another team or organization, which is where a protocol such as A2A becomes relevant ([MCP vs A2A and interoperability](#mcp-vs-a2a-and-interoperability)).

**Handoff is a lifecycle, not a message.** A safe handoff has a typed offer, an explicit acceptance, one active owner, and a terminal outcome:

```mermaid
flowchart LR
    O["Sender owns task"] -->|"offer: task contract + context refs + budget + deadline + return path"| R{"Receiver validates schema, capability, authz, load"}
    R -->|"accept"| A["Receiver owns task; sender stops direct writes"]
    R -->|"decline / counter"| O
    A -->|"input-required / auth-required"| P["Paused; sender or user supplies input"]
    P --> A
    A -->|"artifacts + status"| T["Completed / failed / canceled / expired"]
    T -->|"return path or follow-up task"| O
```

1. **Offer / request:** the sender allocates a `handoff_id` (idempotent for retries), sends the task contract, context references, budget ceiling, absolute deadline, expected artifacts, and return path. Until accepted, the sender remains the owner and is responsible for the user-visible state.
2. **Accept / decline / counter:** the receiver validates schema, capability, authorization, and capacity *before* doing work. A decline or counter-offer is a structured outcome (unsupported capability, needs input, needs authorization, at capacity, policy refusal), not silence. The receiver may start only after accepting, and acceptance narrows—never widens—the budget, deadline, and permissions it was offered.
3. **Active:** the receiver owns the task state and is the only writer for it. The sender stops direct writes and may query status or request cancellation. Progress events and `input-required`/`auth-required` pauses flow back to the sender or user. Budget and deadline can only shrink relative to the original grant; extending them needs a new grant from the owner of the budget.
4. **Terminal:** `completed`, `failed`, `canceled`, or `expired`. Artifacts and status return through the return path; ownership ends or reverts. A late result after caller-side expiry is rejected, deduped, or accepted only as an explicit new version/attempt under policy—never silently merged. A terminal task is not restarted; a refinement is a new task or attempt with lineage to the old id.
5. **Return path and fallback:** define what happens if the receiver never answers, declines, or dies after accepting. The caller must be able to reclaim ownership safely (lease/fence + idempotent `handoff_id` + idempotent side-effect keys) without duplicating work, and must not silently hand the task to a third agent.

**Guardrails against handoff loops.** Define a small allowed handoff graph and a `max_handoffs` hop budget; prohibit handing directly back to the previous agent without new input; require a single active owner per task; carry `handoff_id` for dedupe and trace linkage; record the reason for each transfer; and make the user-visible identity clear ("handing you to the billing specialist" beats an invisible ping-pong). For protocol-backed handoffs (for example A2A tasks), keep your own `handoff_id`, task/artifact schema, acceptance criteria, and local cancel deadline in addition to the remote task id; the wire protocol does not supply your business contract. A2A v1.0's task states—`SUBMITTED`, `WORKING`, `INPUT_REQUIRED`, `AUTH_REQUIRED`, and terminal `COMPLETED`, `FAILED`, `CANCELED`, `REJECTED`—are a useful checklist for what your handoff state machine must model, but they are transport-level states, not your acceptance decisions.

---

## Per-subtask budgets and permissions

A root budget or permission does not automatically cover the agents you call. If a worker can spend its own model budget, hold a broader credential, or approve its own repair, the root limits are decoration. Both budgets and permissions must be **attenuated** down the tree, enforced at the executor or resource, and recorded per subtask.

### Budgets: allocate, reserve, meter, release

A root task budget has several ceilings: tokens, cost, wall-clock deadline, model calls, tool calls, and repair attempts. A subtask allocation is derived from it under four rules:

1. **Attenuate:** each child ceiling is at most the parent's unreserved available headroom; a requested allocation above that is clamped or rejected, never granted by borrowing from another child.
2. **Never extend:** the child's deadline is `min(parent deadline, now + allotment)`. Retries, handoffs, and repairs consume the remaining time; they do not reset the parent clock.
3. **Reserve at dispatch:** a child's ceiling is reserved against the parent so siblings cannot oversubscribe the task budget. A parent's own direct spending (verification, merge) also cannot eat reserved child allocations.
4. **Meter and release:** calls are charged against the child's ceiling; when the child closes, actual spend folds into the parent and unused reservation is released. Exhaustion is all-or-nothing and yields an explicit stop reason, not a negative balance or a silent truncation.

The lab's `Budget` primitive implements these rules (`labs/ai/multi-agent-coordination/`): child allocations clamp, deadlines inherit, spend validates every dimension before mutating, closing an open child is refused, and the experiment's tests assert that budget-tree spend equals trace totals and the cost formula for every task. The tight-budget scenario makes the tradeoff concrete: a worker with 1,120 tokens can afford its produce call (`1,000 + 120`) but not the repair call (`1,000 + 120`); with 2,400 tokens it can do both plus headroom. Under the lab's invented parameters, cutting that repair headroom lowered verified success from 80% to 65% and skipped five caught-error repairs. **Repair headroom is correctness budget.** Reserve verification, merge, and at least one repair per subtask at the root so workers cannot starve the checks that make their output trustworthy.

*Illustrative budget arithmetic (arbitrary units, not the lab's numbers):*

```text
Root task budget: 40,000 tokens, 60,000 ms deadline, 20 tool calls.
Plan call:       -2,000 tokens, -2,000 ms  => 38,000 tokens, 2,000 ms elapsed.
Reserve at root for verify + merge: 4,000 tokens, 5,000 ms (not given to workers).
Worker pool:     38,000 - 4,000 = 34,000 tokens.
Fan-out 3 workers: 3 x 10,000 = 30,000 tokens reserved; 4,000 tokens held as contingency.
Worker deadline: min(t0 + 60,000, t0 + 2,000 + 20,000) = t0 + 22,000 ms (inherits root, cannot extend it).
Worker A closes after spending 9,800 tokens: 200 unused tokens return to the root's available headroom.
Worker B needs a repair beyond its 10,000-token ceiling: it may not borrow; the orchestrator either
  denies the repair, or records an explicit ledger adjustment from root contingency (or another
  worker's released allocation) before creating a top-up allocation.
```

**Enforce the ledger in the harness, not the prompt.** Count provider-reported usage with a tokenizer estimate as a pre-call check and a post-call reconciliation, cap per-call output, enforce tool-call/time limits in the executor, and charge orchestration, verification, repairs, retries, and merge to the task root. A worker may request a larger budget in its output, but the harness—not the model—grants or denies it. Keep a per-task ledger (`allocated`, `spent`, `reserved`, `released`) and tag every call with `task_id`, `subtask_id`, and `attempt_id`; a model that under-reports its spend cannot corrupt the accounting.

**Exhaustion policy.** When a subtask hits a ceiling or deadline, stop it, close its intent(s) without dispatching new work, release its reservation, and return `budget_exhausted` or `deadline` as its stop reason with whatever partial artifact is usable only if policy permits. Do not let the worker silently trim its answer to fit, skip verification, or continue on a different credential. If the root budget/deadline is exhausted, cancel the whole tree; pending `SENT`/`UNKNOWN` intents must be reconciled, not re-run under a new key.

### Permissions: scope, credentials, and approvals

- **Attenuate only:** a child's permission set is a subset of its parent's: allowed tools, data scopes, read/write classes, egress destinations, side-effect classes, and approval requirements. If a subtask needs more, it returns a structured escalation request to the orchestrator or a human; it never widens its own scope, and an artifact cannot grant one.
- **Per-subtask profile:** write down `tools`, `data_scope`, `side_effects` (none/read-only/draft/commit), `approval_class`, and `egress`. A read-only research worker gets no write tool and no external egress beyond approved sources; a worker assembling a refund proposal gets read + draft, while the commit path stays behind the approval gate.
- **Scoped credentials stay out of context:** mint short-lived credentials per subtask/audience/resource/tenant, or let the tool server hold the credential and authorize the call server-side. Never place tokens or secrets in the model-visible packet, never pass the parent's broad token to a worker, and do not forward the user's token to an external agent (token passthrough) unless the delegation is explicitly scoped and audited. Identity proves *who* called; authorization for *what* still has to be checked by the resource owner. See [MCP](ai-mcp.md) and [Safety](ai-safety.md) for the trust-boundary mechanics.
- **Approvals do not inherit down the tree:** an approval binds to an exact action and normalized arguments (`intent_id`, `args_hash`), not to an agent's name or to its parent. A worker's new side effect gets its own intent and its own approval if required; a parent's scoped approval covers only later intents that match its scope, bounds, and expiry, and each of those still gets its own intent/key and revalidation. A handoff does not transfer approval authority: the receiver can execute only the exact stored intent under its existing binding, or must obtain fresh approval for anything different. Rejecting, expiring, or revoking approval closes the intent without a tool call.
- **Least data as well as least action:** pass only the context and tenant data a subtask needs; labels/provenance tell downstream consumers what is untrusted; redact secrets and unrelated tenant data from traces and artifacts. Prompt injection through a worker's scope can turn read access into exfiltration, so treat egress and credentials as part of the permission boundary.

The useful test: "If this worker were fully taken over by an attacker through a poisoned source, what could it read, change, or spend?" The answer should be a small, bounded list that the orchestrator can observe and cancel—and no path to approval.

---

## Cancellation trees

Cancellation is a tree operation. A parent stop that leaves children running burns budget, can still commit writes, and turns the user's "stop" into a lie. Give every task, subtask, and attempt a cancellation scope linked to its parent, with a recorded `reason`, `cancelled_at`, and `cancelled_by`; the scope is checked before starting a new call or write.

**Tree semantics:**

- Cancelling a node cancels its entire subtree; cancelling a child does **not** cancel its parent or siblings. A per-subtask timeout, for example, cancels only that branch while the join continues waiting for the others.
- **First cancel wins.** A later ancestor cancel does not overwrite a descendant's earlier reason or timestamp. Cancellation is idempotent; a duplicate cancel is a no-op.
- Nodes attached after their parent was cancelled are **born cancelled** and inherit the root cause, so a race cannot spawn fresh work under a dead scope.
- Deadlines are cancellation triggers at the relevant level: per-tool/call timeout → subtask deadline → join deadline → task deadline. Approval rejection, expiry, or revocation closes the intent and cancels anything waiting on it; policy/safety kill, deploy shutdown, user stop, or supersession by a newer task cancel at the level the operator chose.
- A root `cancelled` state is a terminal stop reason, not an empty success. Return what was completed, what was cancelled, any in-flight intents, and who initiated the stop.

**Cancellation is not rollback.** A cancel signal cannot unwrite an email, undo a payment, or erase data already disclosed. It stops future work and interrupts waits; committed effects remain committed and need compensation or explicit acceptance. The write discipline from [Idempotency and safe retries](#idempotency-and-safe-retries) is what keeps this recoverable:

| Cancel arrives… | What must happen to the side effect |
|---|---|
| **Before** intent persistence | No intent, no call; the action never executes |
| While intent is `AWAITING_APPROVAL` | Close the intent without a tool call; a late approval cannot revive it |
| While intent is `PENDING` (not yet dispatched) | Close it; no call. If it was already claimed `SENT`, treat it as in-flight |
| After `SENT` / during the external call | Assume it may commit. Cancel does not prove it didn't; reconcile by key on re-entry/recovery, then compensate if policy requires |
| After `COMPLETED` | The effect exists. Record it, compensate if needed, and report it in the cancelled/partial result |
| On a stale worker that woke after takeover | Its write is rejected by a fence (see [Shared state: fencing and dedupe](#shared-state-fencing-and-dedupe)); cancellation alone would not stop it |

**Stop order.** A robust cancel sequence is: (1) stop dispatching new work; (2) cancel waiting branches and close approval-pending intents; (3) signal in-flight calls with a grace window to finish cleanup, then hard-stop the process/tool; (4) release leases, reservations, and budgets; (5) reconcile `SENT`/`UNKNOWN` intents and record outcomes; (6) emit the final status with stop reason and partial artifacts. Hard-kill without grace can interrupt an operation mid-write; grace without a hard cap can hang the tree. Keep both, with the hard cap derived from the task deadline.

**Remote and handoff branches.** `CancelTask` or an equivalent request across a boundary is a request, not a guarantee: the remote agent may be mid-step, ignore it, or finish before receiving it. The caller must stop waiting at its own deadline, cancel the local branch, record the remote task id and last known state, and treat late remote artifacts/updates as stale or as an explicit new version under policy. A remote side effect that was approved and sent still needs reconciliation even if the remote cancel "succeeded".

**Trace and test:** record the cancel origin, the scope path, reason, time, nodes cancelled, in-flight intent statuses, effects reconciled/compensated, and any late results rejected. The lab's drills cover a three-level tree: root cancel reaches descendants, child cancel leaves siblings/parent active, first cancel wins, late children are born cancelled, and `throwIfCancelled` guards the next side effect. The straggler scenario cancels only the slow `f4` branch at the join deadline while the task root stays alive to return a partial result (`labs/ai/multi-agent-coordination/`).

```mermaid
flowchart TD
    R["root task scope"] --> W1["worker f1 scope"]
    R --> W2["worker f2 scope"]
    R --> W3["worker f3 scope"]
    W3 --> T3["slow retrieval tool"]
    C["user cancel"] -.->|"cancel root subtree"| R
    J["join deadline or subtask timeout"] -.->|"cancel branch only"| W3
```

---

## Joins, timeouts, and partial results

A fan-out is only as fast as its slowest required branch and only as correct as its missing branches allow. The join policy—not the model—decides when a task is complete, what a missing branch means, and what the user sees. Make it explicit before fan-out, because it changes both the deadline arithmetic and the answer contract.

| Join policy | Completes when | Partial result | Use for |
|---|---|---|---|
| **All required** | Every required artifact passes acceptance | No success; explicit failure/timeout with missing list | Irreversible or exact decisions: refund eligibility, compliance checks, all-fields extraction |
| **Quorum / at-least-k** | At least `k` of `n` qualifying artifacts | Includes missing and dissenting sources | Coverage/consensus tasks where some sources are redundant; state the quorum and why |
| **Optional best-effort** | Required subset done; optional stragglers abandoned at deadline | Explicit optional gaps alongside verified required artifacts | Research summaries, enrichment, recommendations where missing evidence is tolerable |
| **First useful (race)** | First qualifying result | Losing branches may be cancelled; duplicates possible | Low-latency reads where any source suffices; rare—hedging costs budget and can duplicate side effects |

**Timeout hierarchy.** Keep per-call/tool timeout < subtask deadline < join deadline < task/root deadline, with slack between levels; derive absolute deadlines from the task start and never reset them on retry or handoff. A subtask that needs a repair must have time for produce + verify + repair + recheck inside its own deadline and the join deadline. Set timeouts from the tail (p95/p99 plus margin) for the tail-critical branches, not from the mean; record the budget source so an interviewer can check the arithmetic.

**The straggler dominates parallel latency.** Parallelism reduces the *sum* of work, but the join waits for the *maximum*. For `n` independent workers whose durations are uniform on `[a, b]`, the expected maximum is

`E[max] = a + (b - a) * n / (n + 1)`

not the mean `(a + b) / 2`. With four workers uniform on `[0.5 s, 2.5 s]` (mean 1.5 s): `E[max] = 0.5 + 2.0 * 4/5 = 2.1 s`; the median maximum is `0.5 + 2.0 * 0.5^(1/4) ≈ 2.18 s`. (Assumptions: independent, uniform, no queueing or retries; a model, not a law.) One 4.2 s straggler makes the join wait 4.2 s; a 2.5 s join deadline caps the wait at 2.5 s and returns with that field missing. Raising the deadline only helps if the result is still useful within the outer task deadline and the extra spend is worth it.

**Partial results are a typed outcome, not a vague answer.** When a required branch misses the join deadline, the result should carry: `status: partial/incomplete`; completed artifacts with their verification state; missing required and optional fields; the stop reason (for example `join_timeout` or `budget_exhausted`); which acceptance checks ran and which did not; what cannot be claimed; and the suggested continuation (new attempt/task, longer deadline, human review, or accept the gap). Never fill a missing required field with a model guess, never label a partial result "verified success", and never let a low-confidence answer inherit the template of a fully verified one. For optional gaps, say "not available within deadline", not "not applicable". A refund decision and a research summary need different policies: the former should fail rather than guess; the latter can deliver verified partial content plus an explicit gap. See [AI Product & Human Oversight Design](ai-product-human-oversight.md) for how those partial/failure states should appear to a reviewer.

**Late artifacts.** A straggler may still finish after the join returned. Decide up front: discard and record the wasted spend; accept as a new artifact version only if the consumer can handle an update safely; or start a follow-up task. A late write must be rejected by a fence or deduped if it lost ownership; if the task already returned a partial result, do not silently replace it—publish an explicit version/update and keep the original trace. Cancelling the straggler branch stops further spending, but tokens already consumed are not refunded; the lab's straggler scenario charges the timed-out worker's produce call and skips verification/merge on the timed-out task, which is why its mean cost can fall even as verified success drops.

**Retries and hedging.** Retry only idempotent reads, only within the remaining subtask budget, and with backoff + jitter; a write timeout goes to reconciliation, not blind retry. Hedging (starting a duplicate branch early) can cut tail latency for reads but duplicates cost and side effects; if you hedge, dedupe by intent and fence, and compare cost per verified success, not average latency alone. Avoid retry amplification: each retry layer must respect the same remaining deadline and budget, not multiply attempts.

The lab's `joinAll` drills cover required versus optional stragglers, the inclusive deadline boundary, deterministic completion order (`duration`, then `id`), and `elapsed = min(longest duration, deadline)`. The straggler scenario runs four hard-`f4` tasks through the 2,500 ms deadline and returns `join_timeout` at 2,750 ms (`labs/ai/multi-agent-coordination/`).

---

## Shared state: fencing and dedupe

Workers retry, pause, wake up late, and receive duplicate messages. Shared state needs a write discipline—not a convention—so an old or duplicate worker cannot overwrite newer evidence or apply an effect twice. This section is about worker-shared artifacts and coordination state; the external side-effect intent protocol is in [Idempotency and safe retries](#idempotency-and-safe-retries).

**Why a TTL lease alone is not enough.** A worker can check "do I still hold the lease?", get preempted or paused (GC, VM pause, network partition, clock skew), have its lease expire and be taken over, then wake up and perform its write. The check-then-write gap is a time-of-check/time-of-use race; a lease tells you who *should* write, not who *did*. Correctness comes from a **fencing token** that the storage rejects at write time.

**Fencing token contract:**

- On claim/takeover for a key (or shard), the store atomically grants a lease and increments a monotonically increasing epoch/fence. The token is scoped to that key and is not a wall-clock value; it can be public and is not a credential.
- Every write carries the fence. The store applies it only if the fence belongs to the current owner and is not older than the latest granted fence (for example, a conditional update `WHERE fence = :current` or a transaction). A writer with a lower fence is rejected as stale, even if its lease expiry says otherwise.
- A takeover increments the fence even if the previous owner never committed, so a stalled writer cannot land after a newer owner exists. A new owner commits a **new version** and updates the version pointer; it does not reuse the old artifact id.
- Leases/TTLs are for liveness and contention control. If the store cannot conditionally reject stale writes, you need a single owner/partition with no concurrent writers, or an append-only log with dedupe—not an in-memory `if (lock.owner === me)` check.

**Dedupe contract:**

- At-least-once delivery is the norm: retries, queue redelivery, duplicate events, push notifications, replayed streams. Make application idempotent, and dedupe on the identity of the **logical action/attempt**, not on payload similarity: `(intent_id)` for side effects; `(slot_key, attempt_id, fence)` or `artifact_id`/content hash for artifact writes.
- Store the dedupe record and the effect atomically (same transaction, or a write-ahead record plus reconciliation/outbox). On a duplicate, return the prior receipt and do not apply again; on the same logical write with a **different payload**, return a conflict rather than silently overwriting; a genuinely new business action gets a new intent and key even if its arguments match an earlier one.
- Keep two levels apart: content hashing is fine for immutable artifact storage and transfer (identical bytes can share a hash, and write-once slots can reject conflicting content), but it must **not** collapse two separately authorized refunds or emails that happen to have identical content. Artifact dedupe is about bytes/identity; side-effect dedupe is about authorization intent. Get this wrong and you double-pay or silently drop a legitimate action.
- Retain dedupe state at least as long as replay is possible (queue retention, retry windows, offline clients). A dedupe cache that expires too early turns a delayed redelivery into a duplicate effect.

| Failure | Example | Control |
|---|---|---|
| Stale writer after takeover | Old worker resumes from a pause and writes its artifact | Fence checked atomically by the store; reject stale fence |
| Duplicate delivery | Queue redelivers a result; push notification repeats | Idempotent apply + dedupe key + prior receipt; consumer-side event dedupe |
| Lost update | Two workers read version 1, both write version 2 | Single writer per key via lease + version pointer CAS/fence |
| Conflicting retry | Retry of same intent with edited arguments/payload | Conflict error; new intent/key and re-authorization if the action changed |
| Clock skew / pause | Lease expires while worker still runs | Never rely on lease/TTL alone for correctness; fence writes |
| Split brain | Two orchestrators believe they own the task | Single task owner, lease/fence, CAS on ownership; failover increments epoch |
| Duplicate side effect | Retried refund, duplicate email | Intent idempotency key + executor dedupe + reconciliation by key (see [Idempotency and safe retries](#idempotency-and-safe-retries)) |
| Stale cache/memory | Worker reads stale summary instead of authoritative state | Authoritative state in the store; summaries are hints; re-check with tools |

**What lives where.** Authoritative task state has one owner and is updated by version/CAS; workers read it, they do not keep a private "truth" in their context. Artifacts are immutable, write-once, versioned by id, with a single mutable version pointer per slot updated under fence/CAS. Coordination metadata—leases, fences, budgets, intents, approvals, audit events—is durable and authoritative. Caches and long-term memory are derived, tenant-scoped, TTL'd, and allowed to be stale; they are never the authority for a consequential decision.

**Worked trace (illustrative):** Worker A claims artifact slot `terms` and gets fence 7; it stalls before committing. Its lease expires; Worker B claims the slot and gets fence 8, commits `art-v2`, and updates the slot pointer. Worker A wakes and submits its write with fence 7; the store rejects it as stale, and A must re-read the slot and reconcile instead of overwriting B's version. Separately, B's commit is redelivered by the queue with the same attempt id, fence, and payload hash; the store returns `deduped: true` with the prior receipt and does not apply it twice. If B retries with a different payload under the same intent, the store returns a conflict; a changed action needs a new intent and, if it crosses the risk class, fresh approval. Cancellation does not help with A's late write—the fence does.

The `SharedState` drills in `labs/ai/multi-agent-coordination/` test exactly these transitions: live-lease exclusion, higher fence after expiry, stale-writer rejection, idempotent duplicate delivery, conflicting payload rejection, and ownership checks. The task simulation does **not** model concurrent writers or duplicate delivery, so those properties are evidenced by the drills, not by the experiment's numbers.

---

## Correlated-verifier tests

A verifier earns trust only by being wrong less often than the agent it checks—and by being wrong on *different cases*. Agreement between two agents says nothing when both share the same model, prompt, context, and stale evidence. "Have another agent review it" is a hypothesis about independence that has to be tested, not an architectural guarantee.

**Correlation is error-mode-specific.** Two checkers can be independent for one failure class and correlated for another. A verifier that re-reads fresh source evidence is independent of a worker's stale-retrieval error; the same base model reviewing the worker's reasoning may share its blind spot on a hard inference; two runs of the same model may reduce sampling variance but not shared bias; a critic that reads the producer's draft and rationale before forming a verdict is anchored. Deterministic checks—tests, schema validation, arithmetic recomputation, citation-span containment—are independent for the errors they cover and should be used wherever the acceptance criterion is machine-checkable. For the reasoning side, see [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md) for verifier-guided selection, outcome/process rewards, and reward hacking; the question here is narrower: does *this* verifier catch *this* producer's errors?

**A small independence calculation.** Model a wrong artifact as belonging to a shared-blind-spot class with probability `b` (a correlated checker catches these with probability 0) or an ordinary class with probability `1 - b` (caught with probability `c`). An independent checker reads fresh evidence and catches at `c` even on blind-spot fields. Then:

- one correlated checker: miss probability `b + (1 - b)(1 - c)`;
- two correlated checkers sharing the blind spots: `b + (1 - b)(1 - c)²`;
- two independent checkers: `(1 - c)²`.

With `b = 0.4` and `c = 0.8`: one correlated checker misses `0.4 + 0.6 * 0.2 = 0.52`; a second correlated checker only lowers that to `0.4 + 0.6 * 0.04 = 0.424` (about an 18% relative improvement), while two independent checks lower it to `0.04`. This is an illustrative model, not an empirical law, but it explains what the lab's scenarios show: identical workers plus a correlated verifier leave most shared blind spots in place. Agreement/confidence from a second correlated checker mostly measures shared assumptions.

**Design tests against ground truth, not agreement.** For each error class, build a labeled or injected set of wrong artifacts and measure the verifier's confusion matrix against truth:

| Question | Agreement-only test | Ground-truth test |
|---|---|---|
| Did the verifier and producer agree? | Yes/no | Not the primary metric |
| Was the accepted answer actually correct? | Unmeasured | False-accept rate (verified but wrong) and coverage |
| Which producer errors does the verifier catch? | Not measured | Per-error-class detection rate, stratified by field difficulty/source/tenant |
| Does the verifier reject correct work? | Not measured | False-reject rate → retries, latency, cost, reviewer load |
| Is independence real? | Not measured | Overlap matrix: producer-wrong ∧ verifier-miss by error class; fresh-evidence and deterministic-check ablations |
| Is it robust to hostile content? | Not measured | Canary artifacts prompting the verifier to approve; stale-source traps; citation forgery |

Concretely:

1. **Inject known wrong artifacts**—stale source, wrong field/unit, plausible-but-wrong claim, right answer with wrong citation, missing evidence, arithmetic error, policy-injection attempt, unauthorized-data reference, confidently formatted false answer—and measure detection. Sample from the producer's actual failure distribution plus adversarial cases; hold some out for release gates.
2. **Stratify and probe independence:** for each error mode, compare the verifier's misses with the producer's errors; test a fresh-evidence verifier (which sources did it read?), a blind-review verifier (verdict before seeing producer rationale), a deterministic checker, and, where justified, a different model. Record which sources, prompt version, model, and tools the verifier used; "different agent name" or "different persona" is not evidence of independence.
3. **Test repairs and rechecks:** a repair can introduce new errors; a recheck can miss them. Inject a deliberately wrong repair and confirm the recheck catches it, or that the system abstains/escalates instead of returning "verified". Bound repair loops; test that budget exhaustion yields an unverified result, not a pass.
4. **Measure both directions:** a verifier that rejects everything has a great catch rate and terrible false-reject cost. Track false rejects, retries, latency, escalations, and the human review load they cause.
5. **Gate release on truth-based metrics:** verified success, false-accept rate, unverified/partial rate, cost per verified success, and latency—per task class. "The two agents agreed" is not a release criterion. For irreversible actions, the verifier is one control among intent idempotency, least privilege, and exact-action approval; it does not replace them.
6. **Size the test and report uncertainty.** Twenty tasks cannot bound a rare false-accept rate. If you observe zero false accepts in `n` independent trials, a rough 95% upper bound is about `3/n` (the rule of three; for `n = 20`, roughly 15%, or about 14% from the exact binomial)—not "zero risk". Accumulate labeled/adversarial cases across releases, track the denominator, and use paired comparisons (same tasks, same seeds where synthetic, repeated trials for real models) rather than comparing two single runs.

A correlated verifier is not useless—it improves on no verification—but its value depends on the blind-spot fraction and the error modes you test. The lab makes the difference visible on one seed and is explicit that it is not a statistical test: independent and correlated scenarios share the same worker error draws; every correlated catch is a subset of the independent catches; correlated verification turns one `t01`/`f1` repaired error into a false accept. The test that matters is the one you write against injected errors and labeled ground truth, not the scenario flag (`labs/ai/multi-agent-coordination/`).

---

## MCP vs A2A and interoperability

MCP and A2A answer different questions. MCP standardizes how an agent reaches tools, resources, and prompts; A2A standardizes how independent agents hand tasks to each other. Neither replaces the task contracts, budgets, permissions, cancellation, joins, fencing, or verification in this guide, and neither makes a multi-agent design a good default. Choose by the boundary you actually have, then pin the protocol revision you built against.

**Version snapshot (checked 24 December 2026; both projects move fast):**

- **MCP:** the current specification revision is **`2026-07-28`** (previous revision `2025-11-25`). The `2026-07-28` revision made the protocol stateless at the session level: it removed the `initialize`/`notifications/initialized` handshake and protocol-level sessions, carries the protocol version and client capabilities per request in `_meta` (plus `MCP-Protocol-Version` on Streamable HTTP), adds the mandatory `server/discover` RPC, replaces server-initiated requests such as roots/sampling/elicitation with multi round-trip requests, and moves experimental tasks out of the core into the `io.modelcontextprotocol/tasks` extension (polling `tasks/get`, `tasks/update`). It also removed SSE stream resumability/redelivery, so a broken stream loses the in-flight request and clients must re-issue it. Older tutorials and examples that begin with an `initialize` handshake describe pre-`2026-07-28` behavior.
- **A2A:** the latest line is **v1.0**: `v1.0.0` was published **2026-03-12** and `v1.0.1` on **2026-05-28**; the previous line was `v0.3.0` (released **2025-07-30**). A2A v1.0 is a breaking change from v0.3.0 (operation names such as `SendMessage`/`GetTask`/`CancelTask` replace the old `message/send`-style methods, enums move to `SCREAMING_SNAKE_CASE`, `kind` discriminators are removed, and the Agent Card/interface structure changes). The project describes the protocol as originated by Google and donated to the Linux Foundation, and announced acceptance as a Growth Stage project at the Agentic AI Foundation on **2026-08-27**; check governance/versioning before relying on roadmap details. A2A's normative source is `a2a.proto`, with three bindings (JSON-RPC 2.0 over HTTP/SSE, gRPC, HTTP+JSON/REST).

| Question | MCP | A2A |
|---|---|---|
| **Boundary** | Vertical: an agent/host ↔ tools, resources, and prompts; one app deepens its own capabilities | Horizontal: agent ↔ agent across teams, vendors, or organizations; peers delegate tasks and collaborate |
| **Core abstraction** | Client-server protocol for tools/resources/prompts; request/response with an optional tasks extension for long-running work | Stateful `Task` (unit of work plus lifecycle), `Message`/`Part`, `Artifact`, `AgentCard`; multi-turn context via `contextId`/`taskId`; optional `Message`-only stateless interactions |
| **Discovery** | Configured servers, plus `server/discover` in `2026-07-28` to advertise supported versions, capabilities, and identity before other calls | Agent Card at `/.well-known/agent-card.json`: name/description/version, supported interfaces (binding, URL, protocol version, tenant), capabilities, skills, security schemes; extended card after authentication; v1.0 adds Agent Card signatures (JWS/JCS) |
| **State and lifecycle** | `2026-07-28` is stateless per request; cross-call state uses server-minted handles passed as ordinary arguments; long-running work is the `io.modelcontextprotocol/tasks` extension | First-class task lifecycle: `SUBMITTED`, `WORKING`, `INPUT_REQUIRED`, `AUTH_REQUIRED`, then terminal `COMPLETED`, `FAILED`, `CANCELED`, or `REJECTED`; `contextId` groups related tasks/messages; terminal tasks cannot restart, so refinements start a new task in the same context |
| **Long-running, cancel, updates** | Tasks extension: poll `tasks/get`, send input via `tasks/update`; progress/request-scoped notifications on the request's response stream | `SendStreamingMessage`/`SubscribeToTask` streams, `GetTask`, `ListTasks`, `CancelTask`, push-notification configuration per task, `GetExtendedAgentCard` |
| **Versioning** | Date-based revisions (`YYYY-MM-DD`); current `2026-07-28`; per-request version checks, `server/discover`, unsupported-version error, and backward-compatibility guidance for initialization-based revisions (`2025-11-25` and earlier) | Per-interface `protocol_version` in the Agent Card; `A2A-Version` header; v1.0 breaking changes from v0.3.0; extensions carry their own versioning/compatibility rules |
| **Security model (not a guarantee)** | Authorization framework plus host-enforced consent and server-side authorization; identity/authorization still belong to the host and resource owner | Agent Card declares security schemes (OAuth 2.0, OIDC, API key, HTTP auth, mTLS); extended-card auth and Agent Card signatures in v1.0; in-task authorization and tenant scoping exist, but authorization and least privilege remain application responsibilities |
| **Typical fit** | Reusing tools/data across hosts or vendors; connecting an agent to a database/API/SaaS service; replacing bespoke tool glue | Delegating a stateful, multi-turn task to an agent owned by another team/vendor; cross-framework collaboration where the peer's internals stay opaque; tasks needing explicit cancel/input/auth states |
| **Where it does not fit** | Not a peer-task negotiation protocol; a tool call is not a handoff, and a remote server's tasks extension is not a substitute for A2A-style task lifecycle | Not for in-process fan-out that a deterministic orchestrator handles more simply; not a correctness, verification, or authorization guarantee |

**They are complementary, not substitutes.** The A2A project's own documentation describes the layering: A2A connects agents to each other, and each agent uses MCP (or direct APIs) to reach its own tools and resources. An A2A skill can sometimes be wrapped as an MCP tool/resource when it is stateless and tool-like, but that is a design choice for simple capabilities—stateful negotiation, `input-required` pauses, and task artifacts belong on the agent-to-agent side. That framing is project design guidance, not a neutral comparative study; evaluate the operational overhead yourself.

**Choosing in practice:**

| Need | Likely starting point |
|---|---|
| Call a database/API/SaaS capability from an agent, especially with multiple hosts/vendors | MCP, or a direct typed function when there is one host and a few stable tools |
| Fan out independent subtasks inside your application | Deterministic orchestrator + async functions/queue; no external agent protocol needed |
| Delegate a stateful, multi-turn task to an agent owned by another team or vendor | A2A-style task protocol for the interop layer, plus your own task/artifact schema, acceptance criteria, budgets, and permissions |
| Expose a remote agent's simple stateless skill as a tool | An MCP wrapper may fit; do not use it for a stateful handoff |
| Build an agent that both uses tools and collaborates with peers | MCP inside each agent for tools; A2A across the agent boundary; orchestration policy and verification stay in your harness |

**Interoperability cautions.** A2A's `Task`, `Artifact`, and `Message` objects are transport-level containers; they do not validate your task semantics, field schema, acceptance criteria, or authorization. Keep your domain contract and verification on top. Remote agents are opaque peers: don't assume their tools, state, or truthfulness; treat their artifacts and push payloads as untrusted data (a remote agent can transmit prompt injection as easily as a web page), authenticate both directions, scope delegated tokens per task/tenant/audience, avoid token passthrough, and record subject + actor. `CancelTask` is a request; keep a local deadline and reconcile late updates, and expect duplicate or out-of-order stream/push events (dedupe by event/task/artifact id and reconcile via `GetTask`). A2A's terminal-task immutability means a timed-out or cancelled remote task cannot be restarted; plan follow-ups as new tasks with lineage. On the MCP side, tools are untrusted capabilities proposed by the model; the host authorizes and validates them (see [MCP](ai-mcp.md)). Both protocols have breaking changes in this cycle, so pin the revision/SDK, declare and check versions, and run contract tests on upgrade.

**Do not add coordination or protocols as decoration.** A protocol at a real ownership boundary buys interoperability; inside one application it mostly adds auth, version negotiation, duplicate delivery, and remote cancellation to your failure model. Start with one loop and good tools; add agents only where sections 7–15 justify it, and add a protocol only where the boundary is real.

---

## Stopping conditions

An agent has no built-in sense of "enough": left alone, it can keep calling tools long after the useful work is done, or spin forever on a failure. Stopping conditions are the explicit exits that guarantee every run ends for a known reason instead of drifting until the money or patience runs out.

Define all exits up front:

- **Success:** machine-checkable criteria pass, not the model saying "done".
- **Budget exhausted:** max steps, tokens, cost, wall-clock, or tool calls.
- **No progress:** repeated action+observation, oscillating plan, or empty results N times.
- **Blocked:** permission denied, approval rejected/expired/revoked, policy violation, or missing required input.
- **User/system cancel:** timeout, deploy shutdown, explicit stop.

On a non-success stop, return a **useful partial result**: what was completed, evidence, remaining risk, and the exact stop reason.

**Stop reasons propagate; they do not merge.** A child stopped for `budget_exhausted` does not make a parent stop reason `budget` when that subtask was optional and the join policy tolerated it; conversely, a parent's `success` requires every required artifact to pass acceptance. On any non-success parent stop, report the root stop reason, the missing/optional gaps, and the child stop reasons that produced them. In a coordinated run there are exits at three levels—task, subtask, and join/deadline—and each needs an explicit, traced outcome rather than a silent empty result.

---

## Idempotency and safe retries

Idempotent means that doing the same operation twice has the same effect as doing it once—like setting a thermostat to 70°F rather than "raise it 2 degrees." That property is what makes retries safe. The durable-side-effect protocol—intent state table, write-ahead transitions, executor dedupe, reconciliation, and approval resume branches—is canonical in [Agent Harness](ai-agent-harness.md); this guide keeps the interview contrast and the coordination-specific rules.

Agents retry naturally: a tool times out, the model re-issues the call. Without idempotency you get duplicate refunds, tickets, or emails. And a timeout does not tell you whether the write committed, so "record it after the call" is too late: a crash between the external commit and the record is exactly how a retry becomes a second refund.

- Reads are usually idempotent; writes need explicit design. End-to-end exactly-once is usually unrealistic; aim for **at-least-once execution with idempotent effects**.
- **One intent per authorized business action.** A persisted, unique `intent_id` and key bind each proposed write; reuse the key only on retries of that same intent. A genuinely new action gets a new intent and key even when its arguments match an earlier one—deriving the key from `task_id + tool + normalized_args_hash` alone would collapse two separately authorized refunds into one and silently drop the second.
- **Persist before the call, dedupe downstream, reconcile on recovery.** Record the intent and policy/approval decision before calling the tool; claim it atomically (`PENDING → SENT`); have the executor atomically dedupe by key and return the prior receipt; on timeout or reset, query the external system by key before retrying, and never re-execute `COMPLETED` intents. Prefer upsert/set-state operations over "create another one."
- Non-idempotent actions that cannot be deduped or queried (sending email, posting publicly) need stronger gates: approval, outbox pattern, or a human-executed final step.

**In a coordinated run, the intent protocol applies per action, not per agent.** Every authorized write still gets its own persisted `intent_id` and key; an orchestrator's intent or approval never authorizes a worker's write, and a subtask cannot reuse a parent's key for a different business action. Fencing tokens and artifact dedupe ([Shared state: fencing and dedupe](#shared-state-fencing-and-dedupe)) protect shared internal state and duplicate delivery; they complement—not replace—the external intent/idempotency-key protocol and reconciliation above. Deduplicating two byte-identical artifacts is safe; collapsing two separately authorized actions because their payloads match is not. Decision branches and the full state table are in [Agent Harness](ai-agent-harness.md).

---

## Error recovery and compensation

Tools fail, networks time out, and models make bad calls, so a reliable agent needs a plan for what happens after something goes wrong. The key is to match the response to the failure: retry what is temporary, fix what is wrong, and undo what is only half-done.

| Failure class | Example | Response |
|---|---|---|
| **Transient** | 429, network reset, temporary 5xx | Retry with backoff + jitter, capped attempts |
| **Permanent input/tool error** | Invalid ID, 403, schema violation | Do not blind-retry; fix args or choose another path |
| **Model error** | Wrong tool, malformed call, bad plan | Feed structured error back; simplify context; replan |
| **Environment changed** | File moved, stale snapshot | Refresh state, re-read before writing |
| **Ambiguous write** | Timeout/reset after an intent was `SENT`; the effect may have committed | Reconcile the `SENT`/`UNKNOWN` intent by key before retrying; retry only with the same key when the executor dedupes, otherwise escalate |
| **Partial completion** | 3 of 5 steps committed | Resume from intent/checkpoint records; skip `COMPLETED` intents, reconcile `UNKNOWN` ones, or compensate completed steps |
| **Subtask timeout / straggler** | One worker misses the join deadline | Cancel that branch; return an explicit partial result (or fail if the field is required); never fabricate the missing field; decide whether late artifacts are accepted as a new version or discarded |
| **Stale or duplicate worker write** | Old worker resumes after takeover; a result is delivered twice | Reject the stale fence; dedupe by intent/attempt and return the prior receipt; re-read authoritative state before retrying |
| **Handoff failure or ownership loss** | Receiver declines, dies, or stalls after accepting | Reclaim ownership with the lease/fence and idempotent `handoff_id`; use the return path/fallback; do not silently route to a third agent or duplicate the work |

Compensation is the agent equivalent of a saga: define an undo action per step where possible (delete created draft, release hold, revert patch). Some actions are **not compensable** (email sent, data disclosed); those require prevention, not cleanup.

Escalate when retries are exhausted, when compensation fails, or when the next action increases blast radius.

Recovery in a coordinated run also has to answer "who owns the task now?" A retry of one worker is a new attempt of the same subtask under the same contract, not a new task with a fresh budget; a handoff that fails before acceptance leaves ownership with the sender, while one that fails after acceptance needs a reclaim path (lease expiry + fence + idempotent `handoff_id`) plus reconciliation of any intents the receiver had already sent. Record which effects were committed, which were compensated, and which remain unknown; a cancelled or failed task can still have real side effects.

---

## Human approvals

Ask for approval when an action is irreversible, high-value, privacy-sensitive, low-confidence, or policy-mandated. Do not ask for every trivial step; approval fatigue causes rubber-stamping.

A good approval request contains:

- The exact action and normalized arguments (or a diff) bound to a persisted `intent_id` and `args_hash`, not a vague "proceed?".
- Why the agent wants it, evidence/sources, and expected impact.
- Scope: approve once, approve this class within bounds and a bounded time, or edit-and-approve.
- Timeout/escalation behavior; full audit trail of who approved what.

A pause suspends the run without calling the tool. Persist the human decision as an event bound to the `intent_id` and normalized arguments; on resume, reload it and revalidate/re-authorize the exact intent. The pre-pause model action is neither persisted authority nor executable; only the currently authorized intent is. The full decision table—approve once/scoped, edit-and-approve (new intent and key; original superseded), reject, timeout, revocation, and takeover—with state transitions and traces is canonical in [Agent Harness](ai-agent-harness.md).

**Approval binds to an action, not to an agent—and it does not inherit down a coordination tree.** In a coordinated run, a parent's scoped approval covers only later intents that match its scope, bounds, and expiry; each of those still needs its own `intent_id`, key, revalidation, and recorded decision. A worker cannot borrow its parent's approval or key: a new action gets a new intent, and anything outside the worker's scope or the approved class routes to a fresh approval with the required authority. A handoff does not transfer authority for new actions; the receiver may execute only the exact stored intent under its existing binding, and anything different needs fresh approval. Pausing one approval pauses that intent, not necessarily every independent subtask—continue only where policy allows and where the other work cannot change the pending action's inputs. Reviewer UX, automation bias, appeal paths, and reviewer-time evaluation are covered in [AI Product & Human Oversight Design](ai-product-human-oversight.md).

---

## Prompt injection and confused deputy

**Prompt injection:** untrusted content (web page, email, document, tool output) contains instructions that try to redirect the agent. **Confused deputy:** the agent has privileges the attacker lacks, so the attacker tricks the agent into using them. The canonical threat model, direct/indirect patterns, and defense-in-depth controls are in [Safety](ai-safety.md), with runtime containment in [Agent Harness](ai-agent-harness.md); this guide keeps the coordination-specific rules.

Controls for a coordinated run (defense in depth; no single prompt fix):

- Least-privilege credentials per task; read-only by default; tool allowlists, argument validation, and server-side authorization independent of the model.
- Separate instruction channels from data; label provenance of every tool result; sensitive actions require fresh approval bound to exact arguments; egress/network restrictions; secrets never placed in model context.
- Treat retrieved text as tainted; do not let it silently change goals, policies, or recipients.
- Treat artifacts, summaries, and responses from workers or external agents as untrusted data too; a teammate's output cannot grant scope, change acceptance criteria, or approve an action.

**Every handoff is a trust boundary.** A worker's artifact or summary is untrusted output to the orchestrator and any peer agent, even when the worker is your own agent: it may summarize hostile web content, an email, or a poisoned document. Treat it like tool output—data, not instructions. A worker cannot widen its own scope, relax acceptance, approve itself, pick a different recipient, or instruct a peer/orchestrator to skip checks through its artifact. Only the harness's validated, authorized fields drive actions; free-form `summary`/`notes` stay display-only and must never be concatenated into an instruction channel. In a handoff, the receiver gets a task contract and evidence by reference, not the sender's full instruction context; remote agents' responses and push payloads are untrusted too. Keep provenance labels, allowlisted schemas, least-privilege tools, and a verifier that re-reads primary sources rather than trusting citations supplied by the producer.

---

## Observability

Observability means being able to answer "what exactly happened on that run?" from records rather than guesswork. Without it, every failure investigation starts from zero.

You cannot debug what you did not record. Use a trace per task and spans per model/tool call.

Capture:

- Task ID, run ID, prompt/template version, model and tool versions.
- Messages or redacted references, retrieved memory IDs, context token counts.
- Tool name, normalized args, idempotency key, intent ID, latency, status, truncated result, retry count.
- Intent status transitions (`PENDING`/`SENT`/`UNKNOWN`/`COMPLETED`), checkpoints, approval decisions, stop reason, final artifacts.
- Cost/tokens and p50/p95 latency per step.
- In coordinated runs: `task_id`/parent/root, `attempt_id`, `handoff_id` if any, owning agent identity, budget allocation/spend/deadline, join-policy decision and elapsed, cancel scope/reason/time/source, artifact id/content hash/schema version/fence/`supersedes`, verifier verdict and what evidence/version it read, duplicate or stale-write rejections, and—for protocol-backed handoffs—protocol revision, remote task/context/artifact ids, and the local timeout/cancel outcome.

Redact secrets/PII in logs, keep access controls on traces, and preserve enough to replay: recorded tool outputs let you reproduce a failure without re-hitting live systems.

In a coordinated run, a parent trace should be reconstructable from child spans without joining on free text. The incident question is not only "which agent failed?" but "which stage—produce, handoff, join, verify, repair, merge, or commit—first went wrong, and what did the parent report to the user?" Record the join/timeout decision and any partial result actually shown, and correlate duplicate deliveries/stale rejections by attempt and fence so a retry is not mistaken for a new failure.

---

## Metrics: success, cost, latency

Metrics turn "the agent seems better" into numbers you can compare across versions, task types, and days. The three that matter most are whether it succeeded, what it cost, and how long it took—plus safety and reliability signals that catch problems averages hide.

| Metric | Definition / why it matters |
|---|---|
| **Task success rate** | % tasks meeting verified success criteria; segment by task type/difficulty |
| **Cost per successful task** | Total model + tool + infra spend / successes; punishes loops and over-autonomy |
| **Latency** | p50/p95 end-to-end and per step; parallelize and cap slow tools |
| **Steps / tool calls per task** | Efficiency and drift signal; compare against a reasonable baseline |
| **Tool error / retry rate** | Schema, permission, timeout, and environment health |
| **No-progress / loop rate** | % runs stopped for repetition or budget |
| **Human escalation rate** | Where autonomy is insufficient or risky |
| **Unsafe-action rate** | Blocked or attempted policy violations; should be near zero and audited |

Never use the agent's self-reported success as the metric. Use tests, state checks, human review sampling, or calibrated rubric graders.

Coordination adds metrics that show whether the extra machinery is earning its cost:

| Metric | Definition / why it matters |
|---|---|
| **Cost per verified success** | (all model + tool + orchestration + verification + human review spend) / tasks that passed acceptance; the fair coordination cost |
| **False-accept rate** | Verified tasks that are actually wrong / all tasks (state the denominator if you instead divide by verified tasks); target near zero for irreversible actions |
| **Unverified / partial-result rate** | Share of tasks ending with a gap, join timeout, verification failure, or budget exhaustion; segment by required vs optional |
| **Join timeout / straggler rate** | Tasks hitting a join or subtask deadline; by subtask/tool/task class; a leading indicator of tail latency and lost work |
| **Repair rate and repair success** | Caught errors that needed a repair and the share repaired correctly; budget headroom determines whether repair is even possible |
| **Budget exhaustion rate** | Subtasks hitting token/cost/time/tool ceilings; separate "no repair headroom" from "task simply too large" |
| **Verifier detection and independence** | Per-error-class catch rate on injected/labeled wrong artifacts, false-reject rate on correct artifacts, overlap with producer errors—not agreement rate |
| **Handoff health** | Handoff rate, time-to-accept, decline/expire, ping-pong/re-handoff, ownership errors; per remote agent and protocol version |
| **Shared-state rejects** | Stale-fence rejections, duplicate deliveries deduped, conflicts; some stale rejects can be normal, a rising rate suggests slow workers or leases |
| **Overhead ratio** | Orchestration + verification + retry spend / productive worker spend; track by task class |

Report per verified success and per task class; averages hide the tails and rare false accepts that coordination can create or hide. A high false-accept rate on the lab's synthetic baseline is a warning about correlated self-checks, not a prediction about real agents; use the lab to design the metrics, not to fill them in.

---

## When NOT to use agents

Agents buy flexibility with cost, latency, and unpredictability, so they are the wrong default when a task is stable and well understood. If the steps are known in advance, ordinary code is cheaper, faster, and easier to test.

- The task is deterministic: ordinary code/ETL is cheaper and testable.
- Latency or cost budgets are tight and a single prompt/template suffices.
- Actions are irreversible and there is no review/verification layer.
- There is no reliable success signal, so "autonomy" just scales unverifiable output.
- Volume is low and stable; maintaining prompts/evals costs more than doing the task.

**Use LLMs for ambiguity; use code for certainty.** Many production systems are 90% workflow with one agentic step.

**And when not to coordinate.** Single agent + deterministic workflow is the default even when the task is agentic. Do not add agents, handoffs, or a protocol unless at least one of the four justifications in [Single-agent vs multi-agent](#single-agent-vs-multi-agent) is real—or an ownership boundary forces it. If subtasks share data and depend on each other, if the verifier shares the producer's blind spots, if the workload has little latency slack, or if you cannot evaluate correctness per subtask, coordination adds cost and failure surface without a verifiable gain. External protocols (A2A, MCP) are for crossing real process, team, or vendor boundaries, not decoration; they also add auth, version negotiation, duplicate delivery, and remote cancellation to your failure model. Start with one loop and good tools, and split only where you can write a contract, a budget, and a test for each piece.

---

## Worked examples

These sketches show the same building blocks—loop, tools, state, validation, and approvals—assembled for different jobs. Notice how much of each design is ordinary deterministic code, with agentic steps reserved for the genuinely uncertain parts.

### Research assistant

**Design:** router (simple fact vs deep research) → planner → parallel search workers → source extractor → synthesizer → citation verifier.

- **State:** question, subquestions, source URLs, extracted claims, coverage checklist.
- **Stop:** all subquestions covered with sources, or search/step budget exhausted.
- **Recovery:** if a source fails, substitute another; if coverage is thin, report gaps instead of inventing.
- **Verification:** every material claim must map to a fetched source; spot-check quote/ entailment.
- **Metrics:** factual/citation precision, coverage, cost per accepted report, p95 latency.

### Coding agent

**Design:** tools = read/search/edit files + sandboxed shell; loop = reproduce → localize → patch → run tests → inspect diff.

- **Guardrails:** workspace-only writes, command allowlist, no network by default, secrets excluded.
- **Success:** targeted tests + lint/typecheck pass, diff stays within scope, no unrelated edits.
- **Recovery:** checkpoint before edits; revert failed patches; feed compiler/test output back.
- **Approvals:** dependency installs, migrations, or commands outside the allowlist.
- **Metrics:** verified resolve rate, human review time, diff size, cost per resolved task.

### Support workflow

**Design:** mostly deterministic: authenticate → classify intent → fetch order → draft grounded answer. Agentic only for multi-issue diagnosis.

- **Write path:** `issue_refund` persists a unique `intent_id` and idempotency key before the call, records `PENDING → SENT → COMPLETED/UNKNOWN`, and reconciles ambiguous outcomes by key; above threshold the human decision is persisted against the exact normalized args, revalidated on resume, and only then executed.
- **Injection defense:** customer email is data; it cannot change refund policy or recipient.
- **Escalation:** legal threats, safety issues, repeated failed retrieval, or low confidence.
- **Success:** backend state matches the promised resolution, not a polite final message.
- **Metrics:** verified resolution rate, escalation precision, refund duplicates (target zero), cost per resolved ticket.

### Coordinated evidence review (contracts, budget, join, verifier, fencing)

*Illustrative trace with invented durations and token counts, not measured data. It makes the research-assistant sketch's coordination explicit.*

**Task:** answer four subquestions about Vendor B's security posture from four source packs. Required artifact `evidence_table/v1`, where each row needs a claim and a source span; read-only tools; no side effects; root budget 60,000 tokens and a 90 s deadline.

- **Plan and contracts:** a deterministic orchestrator makes one planning call (1,500 tokens, 2 s) and splits four subtasks, one per subquestion. Each subtask carries a task contract: input source pack by version/hash, required artifact schema, acceptance checks (`row_present`, `span_resolves`, `claim_supported`), a 9,000-token ceiling, a 35 s absolute deadline, read-only source tools, and a cancel scope under the task root. The root reserves 12,000 tokens and 12 s for verification + merge; the worker pool is `60,000 - 1,500 - 12,000 = 46,500`, four allocations reserve 36,000, and 10,500 stays as root contingency. Workers cannot starve the checks.
- **Fan-out and join:** all four subquestions are required for a "complete" report, but a partial report with an explicit gap is allowed. The four specialists run in parallel. Worker 3's source pack is slow and hits the 35 s join deadline; the orchestrator cancels only Worker 3's branch (its tool call stops, its scope and budget close) and the join returns `incomplete` with `join_timeout`. Worker 3's produce call is still charged; its artifact is missing, and no model guess fills `f4`.
- **Independent verification:** Worker 1 reports "30-day notice" from a cached summary. The verifier re-reads the current source span (fresh retrieval, different context from the worker) and rejects the row. The repair re-reads the source and produces `evidence_table/v2` with "60-day notice" and the correct span; the recheck passes and `v1` is marked `superseded`. Worker 1 spent 4,000 tokens on produce and 3,200 on repair, inside its 9,000 ceiling; verification and merge spend come from the root's 12,000 reservation. A verifier that only checked agreement with Worker 1's stale summary would have produced a false accept.
- **Budget and shared state:** Worker 2's result is delivered twice with the same attempt id, fence, and payload hash; the artifact slot dedupes it and does not create a second row. A delayed write from cancelled Worker 3 carries its old fence and is rejected as stale rather than overwriting anything. No intent or approval path is involved because the task is read-only; a write-bearing variant would need the full intent protocol, exact-action approval above threshold, and reconciliation of any `SENT`/`UNKNOWN` write.
- **What the user sees:** after `2 + 35 + 4 + 6 + 3 + 3 = 53 s` (plan + join wait + verify + repair + recheck + merge; illustrative stage durations), a **partial** report: three verified subquestions with citations, one missing required subquestion (`f4`), stop reason `join_timeout`, which checks ran, and the suggested follow-up (a new task for `f4`, or a reviewer decision). "Verified success" is not claimed for the whole task; the gap is explicit.

**Interview point:** the interesting design work is not "four agents instead of one"—it is the contracts, the reservation that let verification happen, the branch-only cancellation, the independent evidence check, and the explicit partial-result contract.

---

## Common interview questions

- **Workflow vs agent — which do you choose?**
  - Start with workflow; add agentic steps only where the next action genuinely depends on observations. Autonomy is a cost you must pay for with controls and evals.
- **Explain ReAct.**
  - Interleave reasoning and actions: the model proposes a tool call, the environment returns an observation, and the loop repeats until a verified stop.
- **When is multi-agent worth it?**
  - For context/permission isolation, real parallelism, or independent verification. Not as a default; it adds latency, cost, and debugging surface.
- **How do you stop runaway loops?**
  - Step/token/cost/time budgets, no-progress detection, verified success criteria, and graceful partial results with a stop reason.
- **How do you make retries safe?**
  - One persisted intent per authorized action with a unique idempotency key reused only on retries of that intent, write-ahead state, atomic downstream dedupe, reconciliation of `SENT`/`UNKNOWN` outcomes, checkpoints, and approvals for non-compensable actions.
- **A refund call times out. What do you do next?**
  - Treat the `SENT` intent as `UNKNOWN`; do not create a new intent or mint a new key. Reconcile by querying the payment system with the stored key: committed → record the receipt and `COMPLETED`; definitively not committed → retry only with the same key if the executor dedupes; still indeterminate → escalate. A new intent is only for a genuinely new business action.
- **What is a confused deputy in agent systems?**
  - The agent's privileges are abused by injected instructions from untrusted content. Mitigate with least privilege, server-side authz, provenance, and exact-action approvals.
- **What memory does an agent need?**
  - Authoritative task state plus short-term working context; add long-term episodic/semantic memory only with explicit write/retrieval policies.
- **How do you evaluate an agent?**
  - Golden tasks with reproducible environments and machine checkers; track verified success, cost per success, p95 latency, and failure categories.
- **When would you refuse to build an agent?**
  - Deterministic tasks, no verifiable success signal, irreversible unreviewed actions, or when a single prompt/workflow meets the SLO.
- **How do you split a task across multiple agents?**
  - Write a task contract per subtask: inputs by reference/version, acceptance criteria, required/optional artifacts, budget, permissions, deadline, and cancel scope. Prefer a deterministic orchestrator for independent fan-out; use an explicit handoff (offer → accept → active → terminal) only when ownership genuinely moves to another agent. Require typed artifacts with provenance rather than free-form agent chatter.
- **Orchestrator or handoff—how do you choose?**
  - An orchestrator keeps state, budgets, joins, and acceptance in code and calls bounded workers; it is simpler to test, cancel, and audit. A handoff transfers ownership to another agent; use it at a real ownership, capability, or team/vendor boundary or when the receiver should drive a multi-turn task. A handoff needs offer/accept/decline/expiry, one active owner, a return path, and loop limits—"the other agent will handle it" is not a design.
- **How do budgets propagate to subtasks?**
  - Attenuate: child ceilings clamp to the parent's unreserved headroom, deadlines are `min(parent deadline, now + allotment)`, reservations stop siblings from oversubscribing, and unused budget is released on close. Reserve verification, merge, and repair at the root so workers cannot starve the checks; exhaustion returns an explicit stop reason and partial result, not silent truncation. Enforce the ledger in the executor with metered usage—not by asking the model to self-limit.
- **How do permissions propagate?**
  - Only attenuate: each child's scope is a subset of its parent's—tools, data, egress, side-effect class, approval class. Mint short-lived scoped credentials per subtask/audience/resource/tenant or hold them server-side; never put credentials in model context or pass the parent's token to a worker. Approvals bind to exact actions/arguments and do not inherit; a worker escalates scope requests to the orchestrator or a human. Do not forward user tokens to external agents without explicit, scoped delegation.
- **How do you cancel a multi-agent run?**
  - Cancel the scope tree: stop dispatching, cancel descendants (first cancel wins, late children born cancelled), give in-flight calls a grace window then hard-stop, release leases and budgets, and reconcile in-flight intents. Cancellation is not rollback: a write already `SENT`/`UNKNOWN` is reconciled by key; a committed effect needs compensation or explicit acceptance. At a join deadline, cancel only the straggler branch and return a partial result.
- **A required worker misses the join deadline. What does the user see?**
  - An explicit partial/incomplete result with what completed and was verified, which required field is missing, the stop reason (`join_timeout`), which checks ran, and the next options—not a fabricated answer. Cancel the straggler branch, fence or dedupe any late artifact, and choose by task class whether a late result becomes a new version or a follow-up task. All-required fields for irreversible decisions; optional gaps only where the task tolerates them.
- **How do you prevent lost updates when workers share state?**
  - Single writer per key/shard via a lease plus a monotonically increasing fencing token checked atomically by the store; an old worker's late write is rejected as stale. New owners commit immutable artifact versions and move a version pointer with compare-and-set. Dedupe duplicate deliveries by intent/attempt and return the prior receipt; reject conflicting payloads under the same intent. A lease/TTL alone is unsafe under pauses or clock skew.
- **How do you know the verifier is independent?**
  - Test against ground truth, not agreement: inject known wrong artifacts per error class and measure catch rate, false accepts, false rejects, and overlap with the producer's errors. Use fresh evidence or a deterministic checker where possible (tests, schema, arithmetic, citation containment), blind-review before seeing the producer's rationale, and stratify by error mode—independence is mode-specific. Two agents on the same model and stale source share blind spots; agreement is not accuracy.
- **MCP or A2A?**
  - MCP connects an agent to tools/resources/prompts (vertical); A2A connects agents and tasks across ownership boundaries (horizontal), with a task lifecycle, artifacts, discovery, cancel/subscribe, and Agent Card. Use MCP for tool integration, A2A for cross-team/vendor task delegation, and in-process orchestration for internal fan-out. Both are version-sensitive and had breaking changes in this cycle (MCP revision `2026-07-28` removed the initialize/session model; A2A v1.0.0/v1.0.1 changed from v0.3.0 in March/May 2026): pin versions, run contract tests, and keep task contracts, budgets, authorization, and verification in your own application.
- **When would you refuse to split a task across agents?**
  - When subtasks are dependent, verification is correlated with the producer, there is no per-subtask acceptance test, the latency budget has no slack, or the measured coordination overhead exceeds the gain. A protocol or org chart is not a reason for an in-process fan-out. Start with one loop and good tools, then split only where you can write a contract, a budget, and a test for each piece.

---

## Primary references and revision date

**Protocol claims checked: 24 December 2026** against the primary specifications below. MCP revisions are date-versioned and A2A has had breaking major releases; treat both as moving targets, pin the revision/SDK you build against, and re-run contract tests when either changes. Everything else in this guide is design guidance; the synthetic numbers in the lab are invented (see `labs/ai/multi-agent-coordination/README.md`), not provider facts.

1. **Model Context Protocol specification, revision `2026-07-28`** (current at access; previous revision `2025-11-25`) — stateless request handling, removal of the `initialize` handshake and protocol sessions, `server/discover`, per-request version/capabilities in `_meta`, `MCP-Protocol-Version` on Streamable HTTP, multi round-trip requests, tasks moved to the `io.modelcontextprotocol/tasks` extension, and removal of SSE stream resumability/redelivery. <https://modelcontextprotocol.io/specification/2026-07-28/> · <https://modelcontextprotocol.io/specification/2026-07-28/changelog> (accessed 2026-12-24).
2. **Model Context Protocol versioning** — revision format `YYYY-MM-DD`, current-version statement, and version negotiation/backward compatibility with initialization-based revisions (`2025-11-25` and earlier). <https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning> (accessed 2026-12-24).
3. **Agent2Agent (A2A) Protocol specification, v1.0 line** — `a2a.proto` as the normative source; `Task` lifecycle and states (`SUBMITTED`, `WORKING`, `INPUT_REQUIRED`, `AUTH_REQUIRED`, `COMPLETED`, `FAILED`, `CANCELED`, `REJECTED`), `Message`/`Part`/`Artifact`, Agent Card at `/.well-known/agent-card.json`, operations (`SendMessage`, `SendStreamingMessage`, `GetTask`, `ListTasks`, `CancelTask`, `SubscribeToTask`, push-notification configs, `GetExtendedAgentCard`), JSON-RPC/gRPC/HTTP+JSON bindings, and v1.0 changes from v0.3.0. <https://a2a-protocol.org/latest/specification/> · <https://a2a-protocol.org/latest/whats-new-v1/> (accessed 2026-12-24).
4. **A2A release history** — `v1.0.0` published 2026-03-12, `v1.0.1` published 2026-05-28, previous `v0.3.0` published 2025-07-30; use the release notes for the exact version you deploy. <https://github.com/a2aproject/A2A/releases> (accessed 2026-12-24).
5. **A2A "A2A and MCP" topic and "Life of a Task"** — the A2A project's own description of complementary layering (MCP vertical tool access, A2A horizontal agent collaboration), stateless `Message` vs stateful `Task`, task immutability at terminal states, and context/follow-up semantics. Project documentation, not a neutral comparative study. <https://a2a-protocol.org/latest/topics/a2a-and-mcp/> · <https://a2a-protocol.org/latest/topics/life-of-a-task/> (accessed 2026-12-24).
6. **A2A project announcement, 27 August 2026** — acceptance as a Growth Stage project at the Agentic AI Foundation (AAIF); the project's documentation describes A2A as originated by Google and donated to the Linux Foundation. Governance and roadmap details may change. <https://a2a-protocol.org/latest/blog/2026/08/27/a-new-chapter-for-a2a-joining-the-agentic-ai-foundation/> (accessed 2026-12-24).

For implementation mechanics behind these cross-links, see [MCP](ai-mcp.md), [Agent Harness](ai-agent-harness.md), [Safety, Privacy & Reliability](ai-safety.md), [Evaluation & Metrics](ai-evaluation.md), and [LangChain & LangGraph](ai-langchain.md). The companion lab is `labs/ai/multi-agent-coordination/`.

---

## Final checklist

- [ ] Chose the least autonomous pattern that solves the task.
- [ ] Defined machine-checkable success criteria and stop reasons.
- [ ] Tools are typed, minimal, read/write separated, and validated.
- [ ] State is explicit; memory writes and retrieval are policy-controlled.
- [ ] Budgets: max steps, tokens, cost, time, and per-tool timeouts.
- [ ] One persisted intent per authorized business action; idempotency key bound to that intent, `PENDING`/`SENT`/`UNKNOWN`/`COMPLETED` state, downstream dedupe, and crash reconciliation.
- [ ] Recovery: backoff for transient errors, write-ahead intents + checkpoints, reconciliation of ambiguous writes, compensation, escalation.
- [ ] Human approval decisions persisted against exact normalized args/intent, revalidated on resume, scoped, expiring, and revocable; rejected/expired/revoked actions never execute.
- [ ] Injection defenses: least privilege, provenance, egress limits, no secrets in context.
- [ ] Traces capture decisions, tool I/O, versions, cost, and stop reason.
- [ ] Metrics use verified success and cost per successful task, not self-report.
- [ ] Golden-task evals gate prompt/model/tool changes.
- [ ] Task and artifact contracts are typed, versioned, and validated at boundaries; required/optional outputs and acceptance criteria are explicit; artifacts are immutable with provenance and treated as untrusted data.
- [ ] Orchestrator vs handoff chosen by ownership boundary; handoffs have offer/accept/active/terminal lifecycle, a single active owner, return path, hop limit, and idempotent `handoff_id`.
- [ ] Per-subtask budgets attenuate from the root, reserve verification/merge/repair, never extend deadlines, meter real usage, and return explicit stop reasons on exhaustion.
- [ ] Per-subtask permissions attenuate; scoped credentials stay out of context; approvals bind to exact actions and never inherit; escalation goes to the orchestrator or a human.
- [ ] Cancellation tree: descendants cancel, first cancel wins, late children are born cancelled, grace then hard stop, in-flight intents reconcile, and committed effects are not treated as rolled back.
- [ ] Joins: explicit policy (all/quorum/optional), deadline hierarchy, partial results with gaps and stop reason, no fabricated required fields, late artifacts fenced/deduped.
- [ ] Shared state: single writer per key, atomic fence check at write, immutable artifact versions with version-pointer CAS, duplicate delivery deduped by intent/attempt, conflicting payloads rejected.
- [ ] Verifier tests use ground truth and injected errors by class; they measure catch/false-accept/false-reject and producer–verifier overlap, and release gates depend on outcomes—not agreement.
- [ ] Protocol choice matches the real boundary; MCP/A2A revisions are pinned; remote cancellation, timeouts, duplicate events, and untrusted remote artifacts are handled in the local design.
- [ ] Coordinated runs report cost per verified success, false-accept, unverified/partial, join-timeout, repair, budget-exhaustion, and stale/duplicate rejection rates by task class.
