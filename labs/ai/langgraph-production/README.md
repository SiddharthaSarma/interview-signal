# LangGraph in Production — Version-Pinned State, Checkpoint, Interrupt, and Authorization Lab (AP-20)

Executable companion to the **Version-pinned implementation guide: December 2026
snapshot** section of [LangChain & LangGraph — Interview Guide](../../../content/ai-langchain.md).
The guide's earlier chapters stay framework-neutral and conceptual; this lab is
the one complete, dated, version-pinned example for:

- typed tools and a governed model-tool-call path;
- `StateGraph` state channels, reducers, and conditional routing;
- a checkpointer plus interrupt/resume;
- **model-independent write authorization** (the model proposes, deterministic
  policy and a human gate decide, application code creates the write grant);
- idempotent side effects (write-ahead intent, idempotency key, provider
  dedupe/reconciliation, replay on resume);
- **fine-grained ephemeral stream events** vs **durable run events**, including
  checkpoint/commit crash recovery and client-disconnect-vs-cancellation;
- provider differences for tool calling, structured output, streaming, and
  cancellation (dated snapshot; see `fixtures/provider-differences.json`).

> **Adapted harness, real invariants.** The repository has no
> `@langchain/langgraph` / `@langchain/core` packages installed and AP-20 forbids
> new installs. The lab therefore ships a **small documented adapter** that
> mirrors the pinned `@langchain/langgraph@1.8.2` contract (`Annotation`,
> `StateGraph`, `MemorySaver`, `interrupt`, `Command`, `START`/`END`, `streamMode`
> shapes) and a deterministic fake chat model. The graph, policy, tools,
> authorization, idempotency, crash, and event-ordering logic are real code
> tested by `node:test`; only the framework runtime, model provider, payment
> provider, and persistence are in-memory fakes. **What is real vs adapted is
> itemized below**, along with the exact pinned packages to install to run the
> verbatim provider path.

- **Lab ID:** `langgraph-production` (registered lab for AP-20; `labs/ai/langgraph-production/`)
- **Runtime:** Node.js v22.22.1, ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:async_hooks`, `node:fs`)
- **Dependencies:** none installed/required — no `npm install`, network, GPU, hosted model, or real payment provider
- **Status:** deterministic teaching reference, **not** a production runtime or payment integration. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

---

## Purpose

Interview answers about LangGraph often stop at "state + checkpointer +
interrupt". This lab makes the claims testable end to end on a refund workflow:

1. **A typed-tool boundary.** Read-only tools (`lookup_order`,
   `get_refund_policy`) are bound to the model and validated against argument
   schemas. The write tool (`issue_refund`) is **not model-visible**; a
   hallucinated model call to it is refused by a governed executor and returned
   to the model as a safe error.
2. **State as explicit channels.** `RefundState` declares append reducers
   (`messages`, `audit`, `toolErrors`), a numeric reducer (`attempts` is shown in
   the reducer unit test), and last-value channels (`order`, `proposal`,
   `decision`, `approval`, `refund`, …). Conditional edges route on deterministic
   state, not on model prose.
3. **Checkpointing and interrupt/resume.** Each superstep saves a checkpoint.
   `approval_gate` calls `interrupt(payload)`; the run pauses with `next:
   ["approval_gate"]` and `tasks[].interrupts[]`. `new Command({ resume })`
   re-runs only that node and continues. Duplicate resume after completion is a
   no-op.
4. **Write authorization outside the model.** `check_policy` computes
   eligibility, entitlement amount, approval triggers, and the idempotency key
   from deterministic facts. The model's `recommendation` may only *add* caution
   (`deny` => no write; `escalate` => human review); `selfReportedConfidence` is
   logged and never used in a condition. `createAuthorizationGrant()` in
   application code mints a frozen, symbol-tagged grant; `issue_refund` refuses
   plain objects and mismatched grants.
5. **Idempotent side effects.** `execute_refund` uses a deterministic
   idempotency key persisted in state, records a write-ahead ledger intent,
   reconciles with the payment provider by key, dispatches once, and replays on
   retry. Simulated crashes after intent, after provider commit (unknown
   outcome), and after side effect but before checkpoint are all tested.
6. **Stream vs durable-run events.** `graph.stream(..., {streamMode})` emits
   fine-grained ephemeral events (`messages`, `custom`, `updates`,
   `checkpoints`, `values`). The `RunEventLog` separately records durable
   lifecycle events with per-run monotonic `seq`/`eventId` and cursor replay.
   Token deltas/custom hints never enter the durable log; resuming a paused run
   does not replay old tokens; a client stream disconnect does not cancel the
   durable run, while an explicit `AbortSignal` does.
7. **Provider differences.** Tool argument delivery, structured-output support,
   streaming event shapes, and cancellation caveats differ across OpenAI,
   Anthropic, Gemini, and vLLM; the dated comparison is a fixture with primary
   source URLs, and the fake model explicitly normalizes what real providers do
   not.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | Senior/staff AI platform or backend engineer, AI system-design candidate, or applied engineer who owns agent workflows with side effects |
| **Level** | Senior to staff for authorization/idempotency/recovery reasoning; mid-level can run the lab and trace the graph with the guide section open |
| **Prerequisites** | Read the guide's **Version-pinned implementation guide: December 2026 snapshot** section and the conceptual sections on tool calling, streaming, graph agents, and testing; comfort with async/await JavaScript and JSON; no LangChain/LangGraph installation or prior framework experience required |

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the guide section, this README, and the refund graph source | 15–20 min |
| Run the suite and the demo; inspect fixtures | 15–20 min |
| Trace the interrupt/resume checkpoint and the stream-vs-durable event tests | 20–25 min |
| Walk the crash matrix (`execute_refund`, ledger points) and policy/grant tests | 20–25 min |
| Change one policy rule, model script, or crash point and re-run | 15–20 min |
| Explain the design and residual limitations out loud | 10 min |
| **Total (self-study)** | **90–120 min** |

The existing suite runs in about one second. This is a preparation and
verification lab, not a live-round deliverable.

---

## Exact run commands and expected results

Run from the repository root. Validated on Node v22.22.1; Node 20+ is likely to
work but is not what was validated.

```bash
node --version
# v22.22.1
```

### 1. All tests

```bash
node --test labs/ai/langgraph-production/tests/*.test.mjs
```

Expected summary (exact pass/fail counts; duration varies):

```text
# tests 34
# pass 34
# fail 0
```

Per-file test counts (all passing): `typed-tools.test.mjs` 6,
`state-reducers.test.mjs` 5, `policy-authorization.test.mjs` 7,
`checkpoint-interrupt.test.mjs` 9, `stream-durable.test.mjs` 5,
`provider-differences.test.mjs` 2.

### 2. Deterministic demo

```bash
node labs/ai/langgraph-production/demo.mjs
```

Expected output (deterministic; adapted in-memory runtime, no network/timings):

```text
LangGraph production example — deterministic demo (SIMULATED / ADAPTED runtime, no network or real provider)
snapshot=2026-12-24 target pins: @langchain/langgraph@1.8.2, @langchain/core@1.5.7, @langchain/langgraph-checkpoint@1.2.3, langchain@1.6.14

[1] auto-approved small refund (req-1001, order ord_1001, $25.00 <= $50.00 limit)
  result: status=completed final_state=refunded refund=rf_001/2500c response="Refund rf_001 for $25.00 was issued for order ord_1001."
  stream: updates=6 custom=3 messages=3 checkpoints=7 (ephemeral; not in durable log)
  durable events: count=21 unique=checkpoint_saved,node_finished,node_started,run_completed,run_started
  ledger evidence: intent_recorded -> dispatch -> committed; provider dispatches=1

[2] high-value refund requiring human approval (req-1002, order ord_1002, $180.00 > $50.00 limit)
  before approval: status=interrupted interrupt=approval_gate amount=18000c triggers=amount_over_auto_limit; dispatches=0 ledger=0
  after approve: status=completed final_state=refunded refund=rf_001 dispatches=1 ledger=intent_recorded -> dispatch -> committed
  duplicate resume: status=completed duplicate=true dispatches=1

[3] simulated crash AFTER refund commit, BEFORE checkpoint (execute_refund)
  crash=checkpoint_after_execute_refund next=execute_refund state.refund=undefined; before_resume dispatches=1 ledger=intent_recorded -> dispatch -> committed
  resume: status=completed final_state=refunded refund=rf_001 execute_audit=refund_replayed; dispatches=1 ledger=intent_recorded -> dispatch -> committed -> idempotent_replay

[4] simulated crash AFTER provider commit, BEFORE ledger commit record (unknown outcome)
  crash=after_provider_commit; after_crash dispatches=1 ledger=intent_recorded -> dispatch
  resume: status=completed final_state=refunded refund=rf_001 execute_audit=refund_reconciled; dispatches=1 provider_lookups=2
  ledger: intent_recorded -> dispatch -> intent_reused -> reconciled_from_provider

[5] simulated crash AFTER write-ahead intent, BEFORE provider dispatch
  after_crash dispatches=0 intents=1 refunds=0
  resume: status=completed refund=rf_001; dispatches=1 ledger=intent_recorded -> intent_reused -> dispatch -> committed

[6] model says approve with confidence 0.99 on a shipped (ineligible) order
  result: status=completed final_state=denied policy=deny reasons=not_delivered refund=none dispatches=0

provider differences matrix: openai, anthropic, google-gemini, vllm-self-hosted (sources accessed 2026-12-24; see fixtures/provider-differences.json)
```

The demo does not print wall-clock durations. IDs (`rf_001`, `run-…-1`,
`cp-…-N`) are deterministic for a fresh in-memory app.

---

## Version pins and snapshot (2026-12-24)

The repo has **no** LangChain/LangGraph packages in `node_modules`; nothing was
installed. The lab targets these exact versions, with npm registry metadata
fetched on **2026-12-24** (`src/pinned-versions.mjs`; registry URLs and publish
timestamps are also asserted by `provider-differences.test.mjs`):

| Package | Pinned version | Registry `latest` publish time (UTC) | Registry source |
|---|---|---|---|
| `@langchain/langgraph` | `1.8.2` | `2026-12-22T15:20:05.676Z` | <https://registry.npmjs.org/@langchain/langgraph> |
| `@langchain/core` | `1.5.7` | `2026-12-22T15:37:37.336Z` | <https://registry.npmjs.org/@langchain/core> |
| `@langchain/langgraph-checkpoint` | `1.2.3` | `2026-11-17T00:24:44.474Z` | <https://registry.npmjs.org/@langchain/langgraph-checkpoint> |
| `langchain` | `1.6.14` | `2026-12-22T15:30:10.982Z` | <https://registry.npmjs.org/langchain> |

**Runtime validated:** Node.js `v22.22.1` (built-ins only).

**Documentation consulted on 2026-12-24** (version-sensitive; re-verify):
LangGraph JS overview, interrupts, checkpointers, streaming at
`docs.langchain.com/oss/javascript/langgraph/*` (URLs in `PRIMARY_DOCS`); provider
docs are listed in `fixtures/provider-differences.json`.

**Python note:** the lab targets the JavaScript packages because this repository
is a Node project. Python LangGraph (`langgraph`, `langchain-core`) mirrors the
state/checkpointer/interrupt/streaming concepts, but its PyPI versions are **not
pinned or executed here**; pin and verify them separately if you use Python.

### Running the verbatim provider path (not done in this repo)

The adapter was written against the `@langchain/langgraph@1.8.2` type
declarations (fetched from the registry tarball on the snapshot date):
`Annotation`/`Annotation.Root`, `StateGraph` with `addNode`/`addEdge`/
`addConditionalEdges`/`compile`, `START`/`END`, `Command({resume})`, `interrupt`,
`MemorySaver`/checkpointer `getTuple`/`put`, `Runtime` second-argument
`writer`/`interrupt`/`signal`, `streamMode` values and stream payload shapes.
To run the **real** provider path in a scratch project (not this repo):

1. Install the exact pins: `npm install --save-exact @langchain/langgraph@1.8.2 @langchain/core@1.5.7 @langchain/langgraph-checkpoint@1.2.3 langchain@1.6.14` plus a provider package/model adapter you have verified.
2. Replace the adapter imports in `src/refund-graph.mjs` and
   `src/langgraph-adapter.mjs` with the real packages: `Annotation`, `StateGraph`,
   `START`, `END`, `interrupt`, `Command`, `MemorySaver` from
   `@langchain/langgraph` (or `@langchain/langgraph-checkpoint`); model binding and
   structured output from `@langchain/core` + a provider client.
3. Swap `FakeChatModel` for a real chat model bound to the read-only tools and
   configured for structured output; wire token callbacks to the runtime's
   message stream. Keep `FakePaymentProvider`/`RefundLedger` or replace with a
   real payment client that supports idempotency keys and lookup-by-key.
4. Keep the application policy/grant/idempotency logic unchanged; adapt the
   mapping differences listed below.

**Not executed here.** The verbatim provider path has not been run in this repo
(no packages installed, no credentials/network model calls). Treat the pinned
versions and adapter mapping as a dated target contract; run contract tests
against the real packages before relying on them.

### Adapter/real-package mapping and known differences

| Lab API (adapted) | Closest pinned JS API | Notes / difference |
|---|---|---|
| `Annotation`, `Annotation.Root`, `StateGraph`, `START`, `END`, `Command`, `interrupt` | Same names exported by `@langchain/langgraph@1.8.2` | Lab imports from `src/langgraph-adapter.mjs`; real nodes receive `(state, runtime)` where runtime has `writer`, `interrupt`, `signal` |
| `MemorySaver` | Same name (`@langchain/langgraph-checkpoint`, re-exported) | Lab `getTuple`/`put` keyed by `thread_id` only; checkpoint fields are adapted (`values`, `next`, `step`, `runId`, `status`, `interrupt`) and `getState` adds a convenience top-level `interrupt` (real `StateSnapshot` exposes interrupts under `tasks[].interrupts[]`) |
| `graph.invoke(input, {configurable:{thread_id}})` | Same | Lab `invoke` requires `configurable.thread_id`; real checkpointer config also supports `checkpoint_ns`/`checkpoint_id` |
| `graph.resume(threadId)` | **Not a real API** — adapter convenience for `invoke(null, config)` | For a paused interrupt use `new Command({resume})`; for a crashed run, resume by invoking with `null`/no new input on the same thread (verify in pinned docs) |
| `graph.getState(config)` | `getState` / `getState(config)` (verify signature) | Lab returns `{values, next, config, metadata, tasks, interrupt}`; real `StateSnapshot` fields differ in detail (`createdAt`, task paths, etc.) |
| `graph.stream(input, {streamMode, ...})` | Same, stream modes `values`, `updates`, `custom`, `messages`, `checkpoints` (also `debug`, `tasks`, `tools`, `messages`; lab implements five) | Single mode yields payload directly; multiple modes yield `[mode, payload]`. `messages` payload is `[assistantMessageLike, metadata]`; `updates` is `{[node]: update}`; `checkpoints` is `{values, next, config, metadata, tasks}`. Lab does not implement `debug`/`tasks`/`tools`, subgraphs, or `text/event-stream` encoding |
| `runtime.emitToken(token)` | Real streaming models emit chunks through callbacks / `.stream()` and LangGraph's `messages` mode forwards them | Lab nodes bridge tokens explicitly to the adapter's `messages` emitter; do not assume a provider adapter exposes the same bridge |
| `new Command({resume})` as input | Same | Lab rejects `Command({goto})`/`Command({update})` (`E_UNSUPPORTED_COMMAND`); real API supports more |
| Graph execution | Pregel supersteps, parallel branches/`Send`, subgraphs, retries, per-node policies, store | Lab executes one next node per superstep, supports single interrupt per node, no parallel branches/subgraphs/retry policies/store |
| Checkpointer / event log / ledger / payment provider | Real persistence/external services | All in memory; simulated crash+resume happens in one process. In production, persistence/event log/ledger must be durable and the provider idempotency must be real |

---

## What is real vs adapted vs simulated

| Piece | Status | Evidence / notes |
|---|---|---|
| `RefundState` channels/reducers and conditional routing (`src/refund-graph.mjs`) | Real application logic | Reducer/order tests; state assertions on runs |
| Typed tool schemas + argument validation (`src/schemas.mjs`, `src/tools.mjs`) | Real, hand-written validator for the lab subset | Tool argument tests, not-found/not-owned/extra-key tests |
| Governed model tool-call path (`ToolRegistry.executeModelToolCall`) | Real logic | Adversarial `issue_refund` model call refused (`E_TOOL_NOT_MODEL_VISIBLE`); write tool not in `boundTools` |
| Deterministic policy, approval validation, AuthorizationGrant (`src/policy.mjs`) | Real logic; policy constants illustrative | Confidence-invariance tests, grant forgery/denial tests, graph denial tests |
| Idempotent ledger + fake payment provider (`src/side-effects.mjs`) | Real ledger logic; fake provider | Crash matrix, replay/reconcile tests; provider dedupe by idempotency key |
| LangGraph-compatible runtime (`src/langgraph-adapter.mjs`) | **Adapted** in-memory implementation | Mirrors pinned API surface; simplified execution model; **not** the real package |
| Fake chat model (`src/fake-model.mjs`) | **Adapted deterministic** model | Null `boundTools` excludes writes; scripted turns/tokens; AbortSignal honored |
| Checkpoint store, durable event log, payment provider, crash injection | **Simulated / in-memory** | Deterministic IDs and sequences; no wall-clock or network |
| Refund policy constants ($50 auto-approve limit, reasons, policy version `refund-policy-2026-12-24`) | Illustrative | Not a legal/payments policy; change and re-test |
| Provider comparison (`fixtures/provider-differences.json`) | Dated documentation snapshot (2026-12-24) | Source URLs + accessed dates; volatile — re-verify |
| Real provider behavior, real package execution, real persistence, production payments | **Not exercised** | See limitations and the verbatim-path steps above |

---

## The graph

```mermaid
flowchart TD
    S(["START"]) --> C["classify<br/>model: structured classification"]
    C -->|"intent=refund"| L["lookup_order<br/>typed read-only tool"]
    C -->|"other / classification failed"| R["respond<br/>deterministic template"]
    L -->|"order found"| P["propose_refund<br/>model + read-only tools<br/>streams rationale tokens"]
    L -->|"not found / not owned"| R
    P --> K["check_policy<br/>deterministic eligibility, amount,<br/>approval triggers, idempotency key"]
    K -->|"authorized, no approval needed"| X["execute_refund<br/>AuthorizationGrant + issue_refund<br/>write-ahead intent, reconcile, idempotent"]
    K -->|"authorized, approval required"| A["approval_gate<br/>interrupt(payload) -> human resume"]
    K -->|"denied"| R
    A -->|"valid approve"| X
    A -->|"deny / invalid"| R
    X --> R
    R --> E(["END"])
```

Nodes write state updates through reducers; conditional edges route on state.
The model never calls `execute_refund` or `issue_refund`; it cannot see the write
tool, and the write tool refuses anything but a code-created grant.

### State channels

| Channel | Reducer | Purpose |
|---|---|---|
| `messages` | append | Conversation/audit summary of classification, proposal, final response |
| `audit` | append | Structured audit trail: node events, policy reasons/triggers, tool-call rejections, approval results, refund event |
| `toolErrors` | append | Safe tool/authorization error codes (e.g., `E_ORDER_NOT_FOUND`, `E_TOOL_NOT_MODEL_VISIBLE`) |
| `request` | last value | `{requestId, userId, message, modelScript, orderId?, reason?}` |
| `intent`, `order`, `proposal` | last value | Model classification, looked-up order, validated proposal |
| `decision` | last value | Deterministic policy decision (outcome, reasons, triggers, `authorizedCents`, `modelAdvisory`, facts) |
| `idempotencyKey` | last value | Deterministic key persisted **before** the write; reused on retry/resume |
| `approval` | last value | Validated human approval, or `{decision:"invalid", valid:false}` |
| `refund` | last value | Committed refund from the ledger/provider |
| `response`, `status` | last value | Deterministic user-facing text and final status (`refunded`, `denied`, `approval_denied`, `approval_invalid`, `order_lookup_failed`, `classification_failed`, `write_blocked`, `refund_unknown`, …) |

`attempts`/numeric reducers are covered by the reducer unit test in
`state-reducers.test.mjs`.

---

## Model-independent write authorization

Authority is layered so no single model output can move money:

1. **Model output is validated, then treated as advice.** `classify` and
   `propose_refund` validate structured output against
   `CLASSIFICATION_SCHEMA`/`PROPOSAL_SCHEMA`; invalid or missing output is
   handled as a denial/fallback. `selfReportedConfidence` is stored in audit and
   the policy's `modelAdvisory` only.
2. **Deterministic policy (`evaluatePolicy`).** Checks ownership, `delivered`
   status, `alreadyRefunded`, allowed reason, positive entitlement, and that the
   proposed amount equals the order's `eligibleRefundCents`. The authorized
   amount is the **deterministic entitlement**, never a model-chosen number.
   Approval triggers are deterministic facts (`amount_over_auto_limit` above
   $50.00, `risk_flags`, `billing_dispute`) plus an explicit
   `model_requested_escalation`.
   - `recommendation: "deny"` => no write (the model may veto with caution).
   - `recommendation: "escalate"` => human review required even for small amounts.
   - `recommendation: "approve"` grants nothing; required gates remain.
3. **Human gate (`approval_gate`).** Only for authorized decisions needing
   approval. `interrupt(payload)` pauses the run; the reviewer's resume payload
   is validated against the request: `orderId`, `amountCents`, and
   `policyVersion` must match exactly; `decision` must be `approve` or `deny`.
   Wrong amount/order, malformed decision, or denial => `approval_invalid` /
   `approval_denied`, no write, `execute_refund` is never reached.
4. **Code-created grant.** `execute_refund` calls `createAuthorizationGrant`
   with the policy decision, validated approval, order, request, and
   idempotency key. It throws `E_WRITE_NOT_AUTHORIZED` / `E_APPROVAL_REQUIRED` /
   `E_APPROVAL_DENIED` / `E_APPROVAL_MISMATCH` / `E_GRANT_MISMATCH` when the
   preconditions fail. The grant is frozen and carries a non-enumerable symbol;
   plain objects (including anything a model could emit) fail
   `assertAuthorizedGrant`.
5. **Write tool refuses everything else.** `issue_refund` validates its typed
   args, calls `assertAuthorizedGrant`, and is not exposed to the model
   (`modelVisible: false`). `execute_refund` is the only node that calls it.
6. **Approval cannot be bypassed by resume tricks.** `Command({resume})` is
   rejected if the checkpoint is not interrupted; an interrupted thread cannot
   be resumed with `null`; unsupported `goto`/`update` are rejected; duplicate
   resume after completion appends no events and writes nothing.

Tests that pin this: `policy-authorization.test.mjs` (confidence 0.01 vs 0.99
produce identical decisions/approval requests; model approve cannot grant on a
shipped order or inflate the amount; model deny vetoes; deny/invalid approvals
move no money; code-created grant checks), and `typed-tools.test.mjs`
(hallucinated `issue_refund` refused; graph executes the one real write).

---

## Idempotent side effects and the crash matrix

One logical refund per `(orderId, requestId, policyVersion)`:

`idempotencyKey = refund:<orderId>:<requestId>:<policyVersion>`.

`execute_refund` builds a grant for that key and invokes `issue_refund`:

1. verify grant/args; abort if cancelled before any side effect;
2. if the ledger already has a committed refund for the key => return it
   (`idempotent_replay`), **no provider call**;
3. otherwise record/verify a **write-ahead intent** (conflicting order/amount
   under the same key => `E_IDEMPOTENCY_CONFLICT`);
4. reconcile: `provider.getByIdempotencyKey(key)`; if found => record the
   committed refund (`reconciled_from_provider`), no dispatch;
5. dispatch once with the key; the fake provider is idempotent by key
   (`createRefund` dedupes); then record the committed refund and evidence.

`RefundLedger.crashAt` and a `CrashOnceSaver` checkpoint wrapper simulate three
failure points. Tests pin exact counts and evidence:

| Simulated failure | After crash (before resume) | Resume behavior | Provider dispatches |
|---|---|---|---|
| Checkpoint write fails **after** `execute_refund` committed | Provider refund exists; ledger committed; checkpoint still `next:["execute_refund"]`, state has no `refund` | `execute_refund` re-runs; ledger hits `idempotent_replay`; audit `refund_replayed`; no new model calls | **1** |
| Provider committed, ledger write of outcome lost (`after_provider_commit`) | Provider refund exists; ledger intent pending; evidence `intent_recorded -> dispatch` | Re-runs; intent reused; `reconciled_from_provider`; audit `refund_reconciled`; no second dispatch | **1** |
| Intent recorded, crash before provider dispatch (`after_intent`) | Intent pending; no provider refund; evidence `intent_recorded` | Re-runs; intent reused; provider lookup finds none; one dispatch; `committed` | **1** |

Other idempotency checks: same grant/key invoked twice directly => one dispatch,
second `replayed: true`; conflicting intent under the same key => refused before
dispatch; duplicate resume after completion => no events, no checkpoint, no
provider call; admission before approval => no intent/ledger/provider activity at
all (not even a write-ahead intent, because authorization is not yet complete).

The ledger checks **per-key** idempotency. Preventing two different logical
request IDs for the same order from both refunding depends on the order's
`alreadyRefunded` state/entitlement and on provider/business-level uniqueness;
this lab's orders are static fixtures and do not update after a refund. See
limitations.

---

## Interrupt/resume and checkpoints

- **Pause:** `approval_gate` writes a custom `approval_requested` hint, then
  calls `interrupt(payload)`. The adapter catches `GraphInterrupt`, saves a
  checkpoint with the pre-node values, `next:["approval_gate"]`, `status:
  "interrupted"`, and `interrupt:{node, value}`, logs durable `interrupt` +
  `checkpoint_saved`, and returns `{status:"interrupted", interrupt, next,
  tasks}`. `getState` shows `next:["approval_gate"]` and
  `tasks[0].interrupts[0].value`; state has `decision` set but `approval`/`refund`
  unset.
- **Resume:** `graph.invoke(new Command({resume: approval}), config)` loads the
  latest checkpoint, logs `run_resumed`, re-runs **only** `approval_gate`.
  `interrupt()` returns the resume value; the node validates it against the
  payload. Valid `approve` continues to `execute_refund`; valid `deny` and
  invalid payloads route to `respond`. Upstream model nodes are not re-run
  (asserted via `model.calls` unchanged and no re-emitted proposal tokens).
- **Duplicate resume:** `invoke(null, config)`/`resume(threadId)` after
  completion returns the completed state with `duplicateResume: true`, no new
  events/checkpoints, no provider call.
- **Errors:** resuming a thread with no checkpoint (`E_NO_CHECKPOINT`), with a
  `Command` but no pending interrupt (`E_NO_PENDING_INTERRUPT`), or with `null`/
  `resume()` while interrupted (`E_PENDING_INTERRUPT`) are explicit errors.
  `Command({goto|update})` is unsupported by this adapter.
- **Checkpoints:** one initial checkpoint + one per completed node (7 for the
  auto-approve flow). `getState` returns values/next/config/metadata/tasks;
  `checkpointer.getTuple` can address a prior `checkpoint_id`;
  `checkpointer.puts` records metadata (`source: input|node|interrupt`, `node`,
  `step`) and deterministic IDs `cp-<thread>-<n>`. Different threads are
  isolated.

`checkpoint-interrupt.test.mjs` pins the pause snapshot, resume behavior,
duplicate no-op, error contracts, crash/resume matrix, direct idempotent write,
and cancellation.

---

## Fine-grained stream vs durable-run events

Two records with different guarantees:

| | Ephemeral stream (`graph.stream`) | Durable run events (`RunEventLog`) |
|---|---|---|
| Examples | `messages` token deltas; `custom` progress/decision/approval hints; `updates` per completed node; `checkpoints` snapshots; `values` | `run_started`, `node_started`, `node_finished`, `checkpoint_saved`, `interrupt`, `run_resumed`, `run_completed`, `run_crashed`, `run_cancelled` |
| Persisted? | No — best-effort live consumption; not replayed on resume | Yes (in memory here; durable store in production); replayable |
| Identity/ordering | Arrival order; `messages` metadata carries `{node, step, runId, threadId}`; `custom`/`updates` payloads as emitted | `runId`, per-run monotonic `seq` from 1, `eventId = <runId>:<seq>`, `threadId`, `step`, `node`, `durable: true`; `read(runId, afterSeq)` cursor |
| Token/custom payloads | Present | **Never present** (asserted: no token text, no `policy_decision`, no `updates` in durable log) |
| Resume | New stream emits only new events; old tokens are not replayed | `run_resumed` appended; prior events remain; `read(runId, oldSeq)` returns only new events |
| Client disconnects mid-stream | Does **not** cancel the durable run; run completes, tokens lost to that client, state/durable log remain | Run continues; `getState`/replay rebuild from checkpoint/durable log |
| Explicit `AbortSignal` | Cancels: `run_cancelled` durable event, no node executes after the signal is observed, no write; pre-aborted run emits only initial checkpoint | `run_cancelled`; completion does not occur |
| Pause | Stream ends at the interrupt; no update for the interrupted node; ephemeral `approval_requested`/tokens seen before the pause | Durable `interrupt` + checkpoint (with task payload) preserved; `run_completed` absent |

Stream modes and payload shapes implemented (mirroring `@langchain/langgraph`
1.8.2 semantics as adapted): single mode yields the payload directly; multiple
modes yield `[mode, payload]` tuples.

- `updates`: `{ [nodeName]: update }` after each completed node.
- `custom`: whatever the node writes via `runtime.writer(...)`:
  `progress` (lookup), `policy_decision`, `approval_requested`,
  `refund_committed`.
- `messages`: `[assistantChunkLike, metadata]`; 3 tokens for `small_auto`'s
  proposal rationale (`Auto-approval path: `, `$25.00 `, `refund eligible.`).
- `checkpoints`: `{values, next, config, metadata, tasks}`; initial checkpoint
  (`source: input`, `node: START`) then one per completed node (and interrupt
  checkpoints).
- `values`: full state after each node (not exercised in the main ordering test).

`stream-durable.test.mjs` pins single-mode shapes, multi-mode ordering (tokens
during a node before its update and checkpoint; custom hints before updates;
initial checkpoint first), durable ID/seq/cursor contract, absence of ephemeral
events from the durable log, interrupt/resume stream isolation, client
disconnect vs cancellation, and pre-aborted cancellation.

---

## Provider differences (dated snapshot: 2026-12-24)

Full matrix with primary sources and accessed dates:
`fixtures/provider-differences.json`. **These are version-sensitive; re-verify
against the pinned docs/API versions you deploy.** The lab's fake model
normalizes tool arguments as objects and token deltas through a callback; real
providers/adapters do not all behave that way.

| Provider (docs checked 2026-12-24) | Tool calling | Structured output | Streaming | Cancellation |
|---|---|---|---|---|
| **OpenAI** | Tools declared with JSON-Schema parameters; assistant messages carry one or more tool calls whose arguments are JSON (fragmented while streaming); caller executes and returns results; parallel calls documented | JSON-schema-constrained responses and strict tool schemas documented; provider/model/endpoint feature; still validate schema and policy outside the model | SSE incremental deltas; tool args/structured fields can fragment; accumulate and inspect terminal/finish reason | Client abort/close stops consumption; don't assume it stops server-side generation/billing or prevents an already-dispatched side effect; server-side cancel varies by endpoint/version |
| **Anthropic** | `tools` with `input_schema`; response `stop_reason:"tool_use"` with one or more `tool_use` blocks (`id`, `name`, parsed `input`); caller returns `tool_result`; parallel tool use documented | Docs describe JSON outputs (`output_config.format`) + strict tool use, usable independently or together; behavior differs for Claude 5.5 and earlier per docs | SSE `content_block_delta`: `text_delta` and partial JSON strings for `tool_use.input`; final `input` is an object; parse after block close | Abort/close the stream; verify server-side stop/billing for pinned version; treat disconnect as failure; reconcile by idempotency key |
| **Google Gemini** | Function declarations; model returns function-call steps/parts (name + arguments); caller returns results. Docs show Interactions API with function-call/result steps; older surfaces use `functionCall`/`functionResponse` — verify pinned version | Docs show `response_format` with `mime_type: application/json` + `schema` (Interactions API); older surfaces used `responseMimeType`/`responseSchema` (OpenAPI subset) or `responseJsonSchema` — version-sensitive | SSE step/function-call argument deltas; accumulate partial JSON; check terminal status | Abort/close; server-side cancellation/billing version-dependent; keep writes gated/idempotent |
| **vLLM (self-hosted)** | Auto tool calling requires `--enable-auto-tool-choice` + matching `--tool-call-parser` and chat template; parser support depends on model/template; tool calls remain proposals | Guided/structured output via `structured_outputs` (json/regex/choice/grammar/structural_tag) with backends (xgrammar/guidance/outlines). Docs consulted note old `guided_*` fields removed in **v0.12.0** and `guided_decoding_backend` removed in **v0.35.0**; compiler/tokenizer support depends on engine/model | SSE deltas; tool args can fragment; grammar enforced per token, but truncation/terminal reason still determines validity | Client disconnect/abort; whether compute stops and billing accounting are engine/version-specific — verify under load; idempotency/reconciliation downstream |

Takeaways the tests enforce in the fixture: streamed tool arguments are
fragmented somewhere (accumulate, don't parse per chunk); tool calls require
authorization; structured output requires validation outside the model; and
cancellation guidance names idempotency.

---

## Fixtures and source map

| Path | Role |
|---|---|
| `fixtures/orders.json` | Deterministic orders: delivered/shipped, entitlement, risk flags, already-refunded, ownership |
| `fixtures/requests.json` | 13 scripted support requests with thread IDs, user/order scenarios, and model script keys |
| `fixtures/model-scripts.json` | Deterministic classify/propose turns: tool calls, structured JSON, streamed rationale tokens |
| `fixtures/approvals.json` | Reviewer approval/deny payloads, wrong-amount/wrong-order/malformed negatives |
| `fixtures/provider-differences.json` | Dated provider matrix with tool/structured/streaming/cancellation fields and source URLs |
| `src/pinned-versions.mjs` | Snapshot date, exact package pins, publish timestamps, docs URLs, Python note |
| `src/langgraph-adapter.mjs` | Adapted `Annotation`/`StateGraph`/`CompiledGraph`/`MemorySaver`/`interrupt`/`Command`, stream modes, checkpoints, durable events |
| `src/durable-events.mjs` | Append-only run event log with per-run seq, event IDs, cursor replay |
| `src/errors.mjs` | Typed errors (`GraphInterrupt`, `SimulatedCrashError`, `ToolError`, `AuthorizationError`, cancellation/model errors) |
| `src/schemas.mjs` | Typed tool-argument, classification, proposal, approval schemas + validator |
| `src/tools.mjs` | Typed tools, registry, read-only model binding, governed model tool-call execution |
| `src/fake-model.mjs` | Deterministic scripted chat model (`bindTools`, `invoke`, `stream`, abort, structured/tool turns) |
| `src/policy.mjs` | Deterministic refund policy, approval validation, AuthorizationGrant creation/assertion |
| `src/side-effects.mjs` | `FakePaymentProvider`, `RefundLedger`, idempotent `issueRefund`, write-ahead/reconcile/replay |
| `src/refund-graph.mjs` | `RefundState`, nodes, routing, graph assembly, fixture/input helpers |
| `demo.mjs` | Deterministic end-to-end demo (6 scenarios + pins + matrix summary) |
| `tests/*.test.mjs` | 34 `node:test` tests across typed tools, state/reducers, policy/grants, checkpoints/interrupts/crashes, stream vs durable events, provider pins/matrix |

---

## Required evidence and rubric

Produce:

1. **Run output:** `34 pass, 0 fail` and the deterministic demo output; state
   explicitly that the runtime is adapted/in-memory and the provider path was
   not run.
2. **Graph walk:** draw the refund flow, name state channels/reducers, and point
   to where each side effect can occur (only `execute_refund`) and where the human
   gate sits (`approval_gate`).
3. **Authorization argument:** explain why a model emitting
   `recommendation:"approve"` with confidence `0.99` cannot grant a write, how
   `createAuthorizationGrant` prevents forged grants, and what a wrong-amount or
   denied approval does. Name the gates in order.
4. **Idempotency proof:** explain the `intent -> reconcile -> dispatch ->
   commit` ordering and walk the three crash points with before/after evidence
   and provider dispatch counts; say why checkpointing alone does not prevent
   duplicate refunds.
5. **Event contract:** separate ephemeral stream events from durable run events;
   explain resume/replay/dedupe, why token deltas are not durable, what happens
   when a client stream disconnects vs an explicit cancel, and how interrupt
   resume avoids replaying old tokens.
6. **Provider differences:** give one concrete difference each for tool calling,
   structured output, streaming, and cancellation, cite the dated sources, and
   say what stays application-owned (validation, authorization, idempotency).
7. **Version pins + adaptation:** name exact package versions/snapshot date, list
   what is adapted/fake, and state what would need installing/testing for the
   verbatim provider path.

| Criterion | Strong answer | Weak answer |
|---|---|---|
| Authority boundary | Model proposes; deterministic policy + approval decide; code-created grant; write tool non-model-visible; confidence logged only | "The model decides whether to refund" or "high confidence skips approval" |
| State/checkpointer | Typed channels + reducers; checkpoint per superstep; next/tasks/interrupt payload; resume re-runs only interrupted node; duplicate resume no-op | "Checkpointer saves memory" without interrupt/task semantics |
| Idempotency/recovery | Write-ahead intent, deterministic key, provider dedupe/lookup, replay/reconcile; explains checkpoint-only gap; walks crash points | "Retry the refund" / "checkpoint prevents duplicates" |
| Streaming vs durable | Distinguishes ephemeral token/custom events from durable seq/event log; no token replay; disconnect vs cancel; durable rebuild | Conflates a stream cursor with durable run resume or assumes closing the stream cancels work |
| Provider differences | Names concrete current facts with dated sources and caveats; knows what is provider/version-dependent | Overgeneralizes "all providers support X" or claims untested cancellation behavior |
| Testing | Fake model + scripted tool calls, interrupt/resume, crash injection, negative fixtures, deterministic assertions | Only happy-path auto-approve test or relies on real model/network |
| Version honesty | Exact pins, snapshot date, adapter/real-package mapping, "not run here" caveat | Claims the real LangGraph packages were tested or gives floating versions |

---

## Residual limitations and assumptions

- **The real LangChain/LangGraph packages are not installed or executed.** The
  adapter mirrors the pinned `@langchain/langgraph@1.8.2` surface from its type
  declarations and docs; actual runtime behavior (checkpoint payloads, stream
  shapes, resume details, errors) must be verified once real packages are
  installed. The verbatim provider path is untested here.
- **Sequential execution only.** The adapter runs one next node per superstep;
  it does not implement parallel branches/`Send`, subgraphs, joins, node retry
  policies, timeouts, `store`, or `Command({goto, update})`. Multi-interrupt nodes
  and `updateState` are not implemented. Stream modes `debug`, `tasks`, `tools`,
  and `text/event-stream` encoding are not implemented.
- **In-memory persistence and simulated crashes.** Checkpointer, durable event
  log, refund ledger, and payment provider are in memory; crash injection happens
  in the same process. A real deployment needs durable/transactional persistence,
  a durable event log, and a real provider whose idempotency-key and
  lookup-by-key semantics are verified. The demo's "durable" events are only
  durable within the process lifetime.
- **The fake model is deterministic and normalized.** Real providers stream
  fragmented JSON/tool-argument deltas, may return parsed vs string arguments,
  differ in parallel tool calls, strict-schema support, terminal reasons, and
  cancellation/billing behavior (see provider matrix). Real tool-call loops need
  provider-specific accumulation/parsing, and strict schemas still require
  application validation.
- **Policy constants are illustrative.** `$50.00` auto-approve limit,
  `refund-policy-2026-12-24`, reason list, and triggers are toy constants, not a
  payments/legal policy. Changing them requires re-running the tests (some
  expected numbers are pinned for the fixture values).
- **Cross-request duplicate refunds.** Idempotency is per logical request key
  `(orderId, requestId, policyVersion)` and the ledger is per key. The order
  fixture's `alreadyRefunded` flag is static; the lab does not update order state
  after a refund or enforce one-refund-per-order across distinct request IDs.
  Production systems need order-state/unique-constraint enforcement and
  reconciliation as well; a second request for the same order with a different
  `requestId` would otherwise be a new logical refund. The approval/invalid
  paths and model-tool-call refusals are tested; cross-request order uniqueness is
  explicitly out of scope.
- **Approval semantics are simplified.** No reviewer identity provider, expiry
  window, step-up auth, separation-of-duties, or multi-approver rules; the
  approval payload is trusted only after exact order/amount/policy-version match
  and schema validation. A real system must authenticate the reviewer and audit
  that identity (the fixture's `reviewerId` is synthetic).
- **Re-emission on resume.** `approval_requested` is an ephemeral custom event
  and is emitted again when `approval_gate` re-runs on resume; clients should
  key it by `requestId` and dedupe. Durable `interrupt` is emitted once. Old token
  deltas are not replayed. UIs must also handle the case where the pause happened
  after some tokens were shown; durable state (not stream history) is
  authoritative.
- **`getState` shape is adapted.** Real `StateSnapshot` tasks/paths/metadata
  differ; the lab's `interrupt` convenience field and `tasks` shape should be
  re-mapped when switching to the real package.
- **Provider matrix is a dated docs snapshot.** URLs were checked on 2026-12-24;
  feature names (e.g., Gemini's Interactions API surface, Anthropic's
  `output_config.format`, vLLM's versioned `structured_outputs` changes) are
  volatile. Re-verify against pinned docs before relying on a row; the lab does
  not call any provider.
- **No wall-clock/timing claims.** All IDs and ordering are deterministic; no
  latency/throughput measurement is made. `seq`/`step` are logical counters, not
  time.
- **Python not covered.** The pinned packages and adapter are JavaScript-only;
  Python LangGraph version pins and runtime tests are out of scope.

---

## Primary references (accessed 2026-12-24)

- npm registry metadata: <https://registry.npmjs.org/@langchain/langgraph>,
  <https://registry.npmjs.org/@langchain/core>,
  <https://registry.npmjs.org/@langchain/langgraph-checkpoint>,
  <https://registry.npmjs.org/langchain> — exact versions/publish timestamps in
  `src/pinned-versions.mjs`.
- LangGraph JS docs: overview <https://docs.langchain.com/oss/javascript/langgraph/overview>,
  interrupts <https://docs.langchain.com/oss/javascript/langgraph/interrupts>,
  checkpointers <https://docs.langchain.com/oss/javascript/langgraph/checkpointers>,
  streaming <https://docs.langchain.com/oss/javascript/langgraph/streaming>.
- Provider docs with per-page accessed dates: see
  `fixtures/provider-differences.json` (`sources[]`).
- The repository's [LangChain & LangGraph guide](../../../content/ai-langchain.md)
  and its linked notes for tool calling, structured output, evaluation, and
  agent workflows.
