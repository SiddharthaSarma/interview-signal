# Durable Streaming & Event-Sourced Resume Lab (AP-15)

Executable companion to **Agent Harness — Deep Dive for AI Engineering Interviews**
(`content/ai-agent-harness.md`). It makes the streaming/resume section concrete:
run/step/event IDs, per-run monotonic sequence numbers and cursors, heartbeat gap
detection, reconnect/replay/backfill, UI dedupe, fragmented tool arguments,
cancellation races, and commit-versus-checkpoint recovery.

> **Synthetic, simulated world.** Everything here runs in memory against fake
> executor/network/time components: no real payments, tickets, queues, networks,
> model calls, or wall-clock timers. Fixture IDs such as `pay_syn_1001` and
> timestamps from `SimClock` are fictional. Do **not** cite the demo output as a
> benchmark or production measurement. The point is the ordering and recovery
> contract, not throughput.

- **Lab ID:** `durable-streaming` (registered lab for AP-15; `labs/ai/durable-streaming/`)
- **Runtime:** Node.js v22.22.1, ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:crypto`, `node:fs`, `node:path`)
- **Dependencies:** none — no `npm install`, no network, no GPU, no hosted models
- **Status:** deterministic teaching reference, **not** a production durability layer. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

---

## Purpose

An agent run has two different "resume" problems that are easy to conflate:

1. **Durable run resume** — the worker died or was interrupted. The harness reloads
   the event log/snapshot, settles open intents (including unknown external outcomes),
   and continues the run without duplicating writes.
2. **Client stream resume** — a browser/UI lost its connection (or reloaded). It
   reconnects with a cursor and backfills missed or partially received events into
   its own render state. It **never** executes tools or settles intents.

This lab gives you both sides and a shared event log between them:

- a fictional append-only **event store** with per-run `seq`, `event_id`, cursor reads,
  replay-unit planning, and a CAS-style intent claim;
- a **durable runner** that emits write-ahead intent events, claims before dispatch,
  records `COMPLETED`/`UNKNOWN`, reconciles by idempotency key, and handles
  cancellation at both sides of the claim linearization point;
- a **fake external executor** with idempotency-key dedupe, ambiguous timeouts/resets,
  by-key reconciliation, and a deterministic synthetic clock;
- a **stream client** that dedupes, buffers out-of-order events, assembles fragmented
  tool arguments, detects heartbeat gaps, and keeps terminal state immutable;
- a deliberately broken client (`src/broken.mjs`) whose defects are pinned by tests.

After this lab you should be able to:

- explain why `seq` is the ordering authority and `event_id` is the dedupe key, and
  why "last seq arrived" is not a cursor;
- distinguish an event log rewind (incomplete unit) from duplicate delivery and from a
  stale old event, and say what a client should do with each;
- describe why the `PENDING → SENT` claim is the cancellation linearization point:
  before it, a cancel means no effect; after it, the write may commit and must be
  recorded, not rewritten as cancelled;
- explain why a timeout/reset after a claim is `UNKNOWN`, how by-key reconciliation
  resolves committed vs not-committed, and why an indeterminate outcome stops the run
  without minting a new key;
- trace commit-before-checkpoint recovery and prove no second external effect;
- point to executable evidence for duplicate delivery, late events, cancellation,
  fragmented arguments, and unknown tool outcomes.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | AI/agent platform engineer, backend/distributed-systems engineer on an LLM product, ML infrastructure engineer, senior AI engineer owning run orchestration |
| **Level** | Mid-level to senior. The coding mechanics are approachable at mid-level; the cancellation/unknown-outcome/recovery reasoning is staff-level interview signal |
| **Interview loops** | Agent harness deep dives, "make this agent resumable", "stream tool calls to a UI without duplicates", reliability/incident follow-ups, coding rounds on event ordering |
| **Prerequisites** | Read the Agent Harness note's *Execution loop*, *Security isolation*, *Resumability and idempotency*, and *Streaming & durable execution* sections (the local file is `content/ai-agent-harness.md`); comfort with JavaScript objects/Maps/Promises-free synchronous control flow; basic idea of idempotency keys and at-least-once delivery. No prior `node:test` experience required. |

If you have not yet read the harness note's write-ahead intent protocol, start there:
this lab assumes one persisted `intent_id` per authorized action, an idempotency key
bound to that intent, and reconciliation by key.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the harness note's streaming/resume sections and this README | 10–15 min |
| Run the suite and the demo, read the event trace | 10–15 min |
| Work through the fragmented-args and reconnect cases | 15–20 min |
| Work through unknown outcomes and commit-before-checkpoint recovery | 15–20 min |
| Diagnose `src/broken.mjs` against `tests/broken.test.mjs` | 10–15 min |
| Add one new injection/test and write the evidence memo | 15–20 min |
| **Total (self-study)** | **75–105 min** |

The test suite itself runs in roughly 1–2 seconds; the demo is instantaneous. This
is a preparation/verification lab, not a live-round deliverable.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1; other Node 20+ versions likely work but
were not validated):

```bash
node --version
# v22.22.1

node --test labs/ai/durable-streaming/tests/*.test.mjs

node labs/ai/durable-streaming/demo.mjs
```

From inside the lab directory the test command is equivalent to `node --test`:

```bash
cd labs/ai/durable-streaming
node --test
```

**Expected test result:** all **49 tests pass**, no skipped/todo tests, in roughly
1–2 s:

```text
1..49
# tests 49
# suites 0
# pass 49
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

| Test file | Tests | What it proves |
|---|---:|---|
| `tests/duplicate-delivery.test.mjs` | 8 | same event twice is applied once; executor dedupes by key; separate actions keep separate keys; duplicate resume no-op; event IDs/seq/cursor validation; replay rewind boundaries; fresh rebuild |
| `tests/fragmented-args.test.mjs` | 8 | fragment-by-index reassembly; surrogate-pair split; schema/JSON rejection before intent; validator cases; reconnect rewind restores lost buffers; negative tail-only gap; conflicting-fragment protocol error |
| `tests/unknown-outcomes.test.mjs` | 6 | timeout-after-commit; timeout-before-commit retry with same key; indeterminate escalation and operator resolution; bounded retries; definite tool failure; claim CAS |
| `tests/cancellation.test.mjs` | 6 | cancel before claim; cancel after claim; cancel across crash recovery; cancel while `UNKNOWN`; idempotent/terminal cancel; between-step cancel |
| `tests/recovery.test.mjs` | 4 | commit-before-checkpoint; crash after claim before execute; crash with `PENDING` intent; no new keys on reconcile |
| `tests/reconnect-replay.test.mjs` | 6 | heartbeat gap detection; liveness/stale heartbeats; mid-fragment gap + rewind; pageSize=1 backfill; cursor-ahead rejection; malformed frame rejection |
| `tests/late-events.test.mjs` | 5 | out-of-order buffering; early terminal held; post-terminal late events immutable; stale/old events; buffer seq conflict |
| `tests/broken.test.mjs` | 6 | each `NaiveStreamClient` defect contrasted with `StreamClient`; client replay cannot execute tools |
| **Total** | **49** | |

Any failing test is a real failure of the stated contract; do not weaken a test to
make it pass. If you intentionally add/remove tests, update this table.

### Expected demo output (synthetic, deterministic)

`node labs/ai/durable-streaming/demo.mjs` prints a 26-event trace for
`refund_and_notify`, a disconnect/replay, and a commit-before-checkpoint recovery.
The key lines are:

```text
run run_refund_01: status=completed, effects=2
...
client disconnects at cursor 11 (mid-run); trace has 26 events
heartbeat last_seq=26 -> client says 'replay_needed'
reconnect: cursor 11 -> 26, pages=4, received=15, duplicates=0
client: status=completed, calls=2, intents=2, assembly_gaps=0, integrity_errors=0
effects in fake external world: 2
intents: call_refund_a=COMPLETED, call_refund_b=COMPLETED

== Commit-before-checkpoint crash and resume ==
process died: SimulatedCrash (after_external_commit_before_checkpoint)
after crash: effects=1, terminal=false, intent_a=SENT
client stream resume only: status=running, terminal=false, effects still=1 (no tool executed by client)
durable run resume: status=completed, effects=2, attempts=call_refund_a:commit call_refund_b:commit, reconcile_calls=1
client catches up: status=completed, cursor=26, reconciled intent=call_refund_a
```

The full event list and exact lines can be diffed against this description; IDs and
counts are deterministic. The clock is `SimClock` (default anchor 2025-01-01T00:00:00Z)
and is advanced only by the demo/test, never by real time.

---

## Files and module map

| Path | Role |
|---|---|
| `src/clock.mjs` | `SimClock`: simulated monotonic time in integer milliseconds |
| `src/canonical.mjs` | canonical JSON (sorted keys), `sha256` args hash |
| `src/ids.mjs` | deterministic synthetic IDs for run/step/event/intent/key; production IDs must be collision-resistant and server-allocated |
| `src/tools.mjs` | tool arg validation; malformed proposals never become intents |
| `src/projection.mjs` | pure projections over the event log (intents, terminal, committed/unsettled effects, step completion) |
| `src/event-store.mjs` | append-only in-memory log, `seq`/`event_id`, raw cursor reads, replay planning with unit rewind, intent claim CAS, heartbeat frame |
| `src/fake-executor.mjs` | fictional external world: effects keyed by idempotency key, ambiguous outcomes, by-key reconcile |
| `src/durable-run.mjs` | event-sourced runner: fragments → validated args → write-ahead intent → claim → execute → reconcile; cancellation; terminal events |
| `src/stream-client.mjs` | UI stream consumer: cursor, dedupe, out-of-order buffer, fragment assembly, heartbeat/liveness, terminal immutability, reconnect |
| `src/broken.mjs` | **DO NOT USE** naive client used only to pin defects |
| `fixtures/run-scenarios.json` | deterministic synthetic plans (refund/note/invalid/cancel) |
| `tests/helpers.mjs` | shared test world/loaders; not a test file |
| `tests/*.test.mjs` | `node:test` suites listed above |
| `demo.mjs` | deterministic walkthrough (crash/recovery and reconnect) |

### What the fake external world is

`FakeTool` models the part the harness cannot roll back: a map from `idempotency_key`
to a committed receipt (`effect_id`, `idempotency_key`, `tool`, `args_hash`,
`committed_at`). `execute(intent)` can commit, commit-then-throw an ambiguous
timeout/reset, throw an ambiguous timeout *without* committing, or throw a definite
non-ambiguous `ToolExecutionError`. `reconcile(intent)` answers by key:
`committed` (return the stored receipt), `not_committed` (safe to retry with the same
key when idempotent), or `indeterminate` (the query cannot tell; the lab models this
with `reconcileModes: { call_id: 'indeterminate' }`). No network or database is touched.

### Event taxonomy

Every persisted event has `run_id`, per-run monotonic `seq`, a unique `event_id`
(scoped to the run in this lab), `step_id` where applicable, a simulated `ts`, `type`,
and frozen `data`.

| Event | Meaning |
|---|---|
| `run.started` | run accepted; task/plan version referenced (never secret args) |
| `step.started` | next step begins (`index`, `kind`, optional `call_id`/`tool`) |
| `tool_call.start` | fragmented argument unit starts (`call_id`, `tool`, `arg_mode`) |
| `tool_call.args_delta` | one fragment (`fragment_index`, `fragment`, `final:boolean`) |
| `tool_call.assembled` | all fragments joined and validated; full normalized `args`, `args_hash`, `fragment_count` |
| `tool_call.rejected` | assembly/validation failed (`json_parse_error`/`schema_invalid`/`unknown_tool`); no intent, no effect |
| `intent.persisted` | write-ahead intent: one `intent_id` per action, exact args/`args_hash`, `idempotency_key`, policy decision `PENDING` |
| `intent.sent` | atomic claim `PENDING → SENT`; the linearization point before dispatch |
| `intent.unknown` | ambiguous outcome (`timeout_after_commit`, `timeout_before_commit`, `connection_reset_after_commit`) |
| `intent.retry` | reconcile proved not committed and the intent is idempotent; returns to `PENDING` with the **same** key |
| `intent.completed` | receipt recorded (`reconciled:true` when produced by reconciliation) |
| `intent.closed` | terminal without effect: `CANCELLED`, `FAILED` (definite tool error), or other closed status |
| `step.completed` | step outcome recorded (`effect`, `rejected`, `cancelled`) |
| `cancel.requested` | durable, idempotent cancellation request; not a rollback |
| `run.completed` / `run.failed` / `run.cancelled` | terminal events; carry `effects_committed` (confirmed receipts) and a reason/result |
| heartbeat | **transport frame**, not persisted, consumes no `seq`: `{type:'heartbeat', run_id, last_seq, ts}` |

Intent states used here: `PENDING`, `SENT`, `UNKNOWN`, `COMPLETED`, plus
closed-without-effect states (`CANCELLED`, `FAILED`, and the approval states from the
harness note that this lab does not exercise). `FAILED` covers a definite
non-ambiguous tool error: no effect committed, the intent is closed before the terminal
`run.failed` so no open intent is left behind.

### IDs, sequence, cursor, and unit rewind

- `seq` is per-run, starts at 1, increases by 1 per persisted event. It is the
  ordering authority.
- `event_id` is the dedupe key for at-least-once delivery. In production it is a
  globally unique opaque ID; here it is deterministic per `(run_id, seq)` so fixtures
  and duplicate re-delivery are reproducible.
- A **client cursor** is the last *contiguously applied* `seq` — never "last seq
  arrived". Out-of-order events are buffered until the gap closes; old events do not
  move the cursor backwards; duplicates do not move it at all.
- **Replay unit:** a `tool_call.start … tool_call.assembled/rejected` fragment sequence
  is one reassembly unit. `EventStore.planReplay(runId, afterSeq)` normally starts at
  `afterSeq + 1`. If `afterSeq` sits inside an incomplete unit, it rewinds to that
  unit's `tool_call.start`. A client that reconnects uses `planReplay` + paged
  `readRange`, dedupes by `event_id`, and **re-applies** duplicate fragment events to
  repair volatile buffers for calls that are still assembling. Completed units are not
  rewound; their events are simply skipped as duplicates.
- **Cursor-only tail resume requires matching state.** A client reconnecting with
  cursor `K` must already hold the state produced by events `1..K` (or persist a
  snapshot at `K`). A fresh page with no state must rebuild from seq 0 (or from a
  persisted snapshot); replaying only the tail would throw
  `protocol_error:intent_event_without_persisted` rather than invent missing history.
- **Heartbeats** carry the server's current `last_seq`. If `last_seq > cursor`, the
  client must backfill even if no event frame arrived. A heartbeat with
  `last_seq < cursor` is stale, not a gap. Liveness uses a simulated clock: no
  heartbeat for more than `heartbeatIntervalMs × missedHeartbeatLimit` (default
  1000 ms × 2) means `stale` → reconnect.
- **Terminal immutability:** once `run.completed`, `run.failed`, or `run.cancelled` is
  applied, the rendered state is frozen. Any later-ordered event advances the cursor
  (so replay does not stall) but is recorded in `lateIgnored` and never mutates
  status, result, cards, intents, or effects. A correct harness never appends after a
  terminal; the lab tests the client anyway.

### Cancellation races

Cancellation is a durable request (`cancel.requested`), not an undo. It is idempotent
before terminal and ignored after terminal.

| When cancel is observed | What happens |
|---|---|
| Before `PENDING → SENT` claim | Intent closes `CANCELLED` (`cancelled_before_dispatch`); no tool call; later steps skipped; `run.cancelled` with no effects |
| After claim, while in flight / after commit | The claimed write completes and is recorded as `COMPLETED`; the run stops further steps and emits `run.cancelled` with `effects_committed` listing it. It is never rewritten as cancelled |
| After commit, before completion event, across a crash | Resume first reconciles the `SENT` intent by key (records the committed receipt), then observes the persisted cancel and stops; the effect is neither lost nor repeated |
| While `UNKNOWN` and reconcile proves not committed | Retry is skipped; intent closes `CANCELLED` (`cancelled_before_retry`); no effect |
| After a terminal event | Returned as `{requested:false, reason:'terminal'}`; no event appended |

The runner's `beforeClaim` / `afterClaim` hooks let tests place the cancel request on
either side of the claim deterministically. Compensation for an already-committed
effect is out of scope for this lab (see limitations).

### Fragmented tool arguments

The model streams tool arguments; the UI may render partial text but **must not treat
partial fragments as ready arguments**. The harness concatenates fragments by
`fragment_index` in index order until the `final` fragment, parses JSON, validates
against the tool schema, computes `args_hash`, and only then records
`tool_call.assembled` and a write-ahead intent. Fragments are JavaScript strings and
may split a UTF-16 surrogate pair (the `fragmented_unicode` fixture splits a receipt
emoji `🧾`); reassembly is by concatenation and validation happens on the joined
string. A conflicting fragment at an already-seen index is a protocol error; an
identical retry is idempotent. When reassembling, the client compares the joined
fragments with the `tool_call.assembled` args and `args_hash`; a missing gap is
reported in `assembly_gaps`/`missing_fragments` instead of being hidden (the negative
tail-only test shows why unit rewind matters).

### Commit-versus-checkpoint and unknown outcomes

- **Commit-before-checkpoint:** the external effect commits, then the worker dies
  before appending `intent.completed`/`step.completed`. The log shows `SENT` (not
  `COMPLETED`); the external world already has the effect. Resume reconciles by the
  intent's key, records the existing receipt (`reconciled:true`), marks the step done,
  and continues. No second execute call.
- **Ambiguous outcome after commit:** `intent.unknown` is recorded; immediate
  reconciliation by key finds the receipt and records `COMPLETED` without a retry.
- **Ambiguous outcome before commit:** reconcile reports not committed; retry uses
  the same `intent_id` and key, bounded by `maxAttemptsPerIntent` (default 2). One
  effect commits at most.
- **Indeterminate:** reconcile cannot tell. The run returns `reconcile_required` with
  `unknown_intents` (which may already have committed) and no terminal event. It does
  not retry, mint a new key, or start the next step. A later resume re-queries; when
  the by-key lookup becomes available, the receipt is recorded and the run continues.
- **Definite failure:** a non-ambiguous tool error closes the intent `FAILED`, emits
  `run.failed`, and is not retried. Unknown is not failure, and failure is not unknown.

---

## Fixtures and their conventions

`fixtures/run-scenarios.json` is deterministic JSON. Every value is synthetic.

| Scenario | Purpose |
|---|---|
| `refund_and_notify` | two `issue_refund` calls (different payments/amounts) + final; fragment sizes `[13,7,11,5]` and `[9,6,12]`; used for most tests |
| `fragmented_unicode` | `update_customer_note` with `café 🧾 退款 — customer asked to split delivery`; `[15,9,7,12,6,10]` splits the receipt emoji's surrogate pair and yields 7 fragments over a 75-code-unit canonical JSON string |
| `schema_invalid` | fragments that join to valid JSON with `amount_cents: -50`, rejected before intent persistence |
| `cancel_before_claim` | two calls + final; cancel drill where the first intent may be cancelled before dispatch and the second must never run |

Plans stream **canonical JSON** (object keys sorted) so fragment boundaries and
`args_hash` are reproducible. Each plan step is either
`{kind:'tool', call_id, tool, args | arg_fragments, fragment_sizes?}` or
`{kind:'final', text}`. `call_id`s are unique per run; intent ID and idempotency key are
derived deterministically from `(run_id, call_id)`. A genuinely new action must use a new
`call_id` → new `intent_id` + new key; two calls with identical args still get two keys
and two effects.

### Deliberately broken artifact

`src/broken.mjs` exports `NaiveStreamClient` marked **DO NOT USE**. `tests/broken.test.mjs`
asserts its defects alongside `StreamClient` behavior:

| Broken behavior | Consequence | Reference behavior |
|---|---|---|
| No `event_id`/`seq` dedupe; appends cards/intents on every arrival | Duplicate start creates two cards; duplicate deltas duplicate fragment text; duplicate intents/results | One card per call, one intent per intent_id, one receipt per completion |
| Cursor = last arrived `seq` | An old event moves the cursor backwards; out-of-order events are applied in arrival order | Cursor is last contiguous applied `seq` and is monotonic |
| No fragment buffering | First fragment is exposed as ready args; previews are duplicated | `args` stays null until assembled; full reassembly is checked |
| No terminal immutability | Terminal can be applied before its events; late events mutate state afterwards | Terminal is buffered until contiguous; post-terminal events are late/ignored |
| No heartbeat handling / no reconnect | Missed events are invisible; no backfill path | Heartbeat `last_seq > cursor` returns `replay_needed`; reconnect backfills with unit rewind |

Read `src/broken.mjs` first, predict each test, then run the suite. Do not import it
outside `tests/broken.test.mjs`.

---

## Rubric (100 points)

| Dimension | Points | Looks like |
|---|---:|---|
| **A. Run and evidence** | 10 | Runs the exact commands; all 49 pass; locates a test for each claim; explains what is simulated and why the suite is deterministic (injected clock, fake executor, in-memory store). |
| **B. Ordering, dedupe, cursor, replay** | 25 | Explains `seq` vs `event_id`, contiguous cursor, out-of-order buffering, stale events, duplicate delivery, stable ordering of rewind, why rewind happens only for incomplete units, and the state requirement for cursor-only resume. |
| **C. Fragmented arguments and UI state** | 15 | Explains fragment-by-index assembly, surrogate-pair split, validation-before-intent, why partial args are not dispatched/rendered as complete, conflict handling, and the missing-fragment diagnostic. |
| **D. Cancellation races** | 15 | Places the linearization point at the claim; distinguishes before/after claim; explains that committed effects are recorded, not cancelled; covers cancel across recovery and while `UNKNOWN`; notes idempotent and post-terminal cancels. |
| **E. Unknown outcomes and recovery** | 20 | Distinguishes ambiguous vs definite failure; explains by-key reconcile (committed / not committed+idempotent retry / indeterminate escalation); shows commit-before-checkpoint recovery without re-execution; explains bounded retries and why no new key is minted. |
| **F. Broken artifact and extension** | 15 | Diagnoses each `NaiveStreamClient` defect; adds one new test/hook scenario (for example a new ambiguous behavior or heartbeat/backfill edge); records at least one residual limitation. |
| **Total** | **100** | Suggested self-check bar: **≥ 80**, with at least **15/25** on B, **12/20** on E, and **10/15** on D. |

A candidate who has not run the lab should not claim A. A candidate who says "the
client retries the tool" or "cancellation prevents the refund" without the
claim/reconcile reasoning fails D and E regardless of other points.

---

## Required evidence (for a graded exercise or portfolio)

1. **Command transcript:** Node version; the test command and TAP summary showing
   `# tests 49`, `# pass 49`, `# fail 0`; demo output with the key lines above.
2. **Completed rubric:** one to three sentences per dimension, each citing a test name
   or command.
3. **Trace interpretation (5–10 lines):** for the commit-before-checkpoint demo,
   identify the `SENT` intent, the external effect, the reconcile event, the absence of
   a second execute call, and the client's separate reconnect.
4. **Race matrix:** a compact table of cancel-before-claim vs cancel-after-claim vs
   cancel-across-recovery vs cancel-during-`UNKNOWN`, with the resulting intent status
   and effect count.
5. **Broken-client diagnosis:** one sentence per `broken.mjs` defect naming the
   reference check that catches it.
6. **One added test or fixture:** a new edge case not already covered (for example:
   `commit_then_hard_error` if you extend the fake, a heartbeat arriving while a
   fragment unit is open, a second cancel after a commit-before-checkpoint resume, or a
   client reconnect with persisted state). Keep it deterministic and explain the
   contract it pins.
7. **Residual limitations:** at least one thing the lab does not prove for your target
   stack (for example atomic DB claims, real SSE/WebSocket semantics, executor
   enforcement of idempotency, or reconnect during a model stream).
8. **Re-run:** after adding a test, re-run the suite and update README counts only if
   you intentionally change the pinned totals.

---

## Residual limitations and assumptions

**Simulation boundary.** The event store, executor, network, and clock are in-memory
fakes. There is no real durable storage, replication, transaction isolation, message
queue, WebSocket/SSE transport, encryption-at-rest, authentication, or tenant
isolation. `seq` is assigned in a single event loop; concurrent multi-worker appends
to the same run are not modeled. `claimIntent` is a single-process fake CAS; a real
implementation needs an atomic conditional write/unique constraint and a durable
outbox or equivalent so the claim survives crashes.

**Execution and transport.** The runner is synchronous and deterministic. There is no
real concurrency, so cancellation races are injected at explicit hooks
(`beforeClaim`, `afterClaim`, `afterExternalCommit`) rather than racing OS threads.
The linearization point is chosen at the claim; a different system may define it at
dispatch, which changes which side of the race an in-flight cancel falls on.
Heartbeats are simulated frames; reconnect is a direct in-process read of the store,
not a network handshake with backoff, cursor negotiation, compression, or
backpressure. The client does not persist its UI state to storage; the cursor-plus-
state rule and replay-from-zero rebuild are tested, not a snapshot serializer.

**Recovery scope.** Tested: crash after `PENDING` persist, crash after claim before
execute, crash after external commit before completion event, ambiguous
timeout/reset with committed/not-committed/indeterminate reconcile, duplicate resume,
duplicate delivery, and cancel across recovery. Not tested: crash *during* fragment
emission (the runner would restart the step and re-emit `tool_call.start` + fragments;
the client resets that call's partial buffers on a new start, but there is no
specific crash hook/test for it), concurrent second worker claiming/executing, partial
history retention/compaction of the log, approval pauses (`AWAITING_APPROVAL`), or
compensation actions after a late cancellation. The lab closes a definite pre-commit
tool error as `intent.closed` with status `FAILED` (then emits `run.failed`), matching
the harness note's closed-without-effect set; approval-closed statuses from the note
are not exercised here.

**External-world semantics.** `FakeTool` enforces idempotency-key dedupe and by-key
reconciliation itself. If the real downstream system cannot dedupe or be queried by
key, the harness must gate with an outbox/approval/human step instead; this lab does
not exercise such a system. An indeterminate outcome may have committed a real effect;
the lab reports `unknown_intents`/`effect_may_have_committed` but does not decide an
operator policy (retry, compensate, escalate) for you. `reconciled:true` means the
receipt came from a by-key lookup, not that the original call returned normally.

**Fragmentation.** Fragments are strings, not bytes; transport-level encoding, SSE
chunking, UTF-8 byte splitting, compression, and JSON-escaping of lone surrogates are
not modeled. The surrogate-pair split is a JS string-level edge case. `args_hash` uses
sha256 over canonical JSON of validated args; it is not a signature and provides no
authentication. Schema validation is the small hand-written validator in
`src/tools.mjs`, not JSON Schema/Pydantic; it is strict about unknown fields and ranges
only for the two synthetic tools.

**Client behavior.** The client is a reference model of UI state, not a rendering
layer. It dedupes by `event_id` and `seq`, buffers out-of-order frames, repairs
incomplete fragment units during replay, and ignores post-terminal events. It does not
handle log compaction/snapshot cursors, event schema version upgrades, clock skew
between server heartbeat timestamps and client time, or malicious event payloads
(beyond basic shape checks). A client that resumes from a cursor but lost earlier state
must rebuild from seq 0 or a snapshot; tail-only replay throws a clear protocol error.

**Assumptions.** Node v22.22.1 ESM with `node:test`/`node:assert/strict`; default
`SimClock` anchor `2025-01-01T00:00:00Z`; fixture IDs/amounts/tickets are synthetic;
`refund_and_notify` has 26 events; `fragmented_unicode` has 7 fragments. No npm/pip
installs, no network, no GPU, no hosted model.

---

## Maintenance checklist

1. Change one contract at a time (event type, ordering rule, state transition), update
   `src/` and the matching test + fixture, then re-run
   `node --test labs/ai/durable-streaming/tests/*.test.mjs`.
2. Keep `src/broken.mjs` broken on purpose; update `tests/broken.test.mjs` only to
   assert the intended defects.
3. Keep `content/ai-agent-harness.md`'s streaming/resume section aligned with the event
   taxonomy and cursor/replay contract above; link this lab from the note by inline
   path (`labs/ai/durable-streaming/`), never as a `.md` link.
4. Update the pinned test counts in this README only for intentional additions/removals.
   Re-run the demo and update the expected-output block if the trace changes.
