# Context & Memory Engineering Lab (AP-16)

Executable companion to **Agent Harness — Deep Dive for AI Engineering Interviews**
(`content/ai-agent-harness.md`, *Context builder and prompt assembly*, *Memory, state,
and checkpointing*, and the context/memory engineering expansion). It turns the
context-and-memory checklist into small runnable artifacts:

- per-slot token accounting (content, framing, extras, turn suffix, budget reserve);
- compaction with provenance, where a summary is explicitly **not** authoritative state;
- contradiction/supersession with an audit chain and authority rules;
- TTL and deletion across checkpoints/backups (tombstones + at-rest purge);
- tenant/user-scoped retrieval and cache keys that survive delimiter collisions;
- stale, expired, injected, cross-tenant, summary, rejected, and deleted memory evals;
- a synthetic long-horizon quality / cost / latency comparison against a
  no-long-term-memory baseline, including two negative results and an over-retrieval
  control.

> **Synthetic, simulated data.** All tenants, users, addresses, orders, token values,
> and conversations are fictional and deterministic. The tokenizer is a teaching
> rule, not a model tokenizer. The long-horizon cost/latency numbers come from
> explicit synthetic assumptions (tokens × assumed price; tokens ÷ assumed prefill
> rate + fixed overhead) — they are **not** provider pricing, a benchmark, or a
> measurement of any model. No model calls, network, or real personal data are used.

- **Lab ID:** `context-memory` (registered lab for AP-16; `labs/ai/context-memory/`)
- **Runtime:** Node.js v22.22.1, ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:crypto`, `node:fs`, `node:path`)
- **Dependencies:** none — no `npm install`, no network, no GPU, no hosted models
- **Status:** deterministic teaching reference, **not** a production memory service. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).
- **Prerequisite reading:** the harness note's write-ahead intent/checkpoint material for run state; this lab treats the `state` slot as authoritative run state and memory as a separate, provenance-labelled layer.

---

## Purpose

Long-running agents fail in memory-specific ways that a prompt tweak does not fix:

- the context window silently overflows, or tokens "disappear" in framing, tool
  schemas, memory entries, or output reservation;
- a summary written to save tokens becomes the de facto source of truth and quietly
  overrides a confirmed fact;
- an older address or expired preference keeps answering because supersession/TTL was
  never enforced on every read path;
- a deletion removes the live row but the same bytes sit in a checkpoint and three
  backups;
- tenant A's answer is served to tenant B through a cache key or retrieval filter that
  forgot the tenant boundary;
- injected "memory" is followed as an instruction, or a model-inferred candidate
  overrides a user-confirmed fact;
- a memory feature makes a demo look better while raising token cost and latency
  without improving long-horizon recall.

This lab gives you a reference implementation, a deliberately naive baseline, and
tests that pin all of the above. After the lab you should be able to:

- itemize a prompt's tokens by slot and reconcile `content + framing + extras + suffix
  === total` against a usable budget;
- explain why `state` is authoritative, facts/preferences are authoritative with
  provenance + authority, summaries are derived and non-authoritative, and
  untrusted memory is data (never instructions);
- describe the supersession/rejection/TTL/deletion lifecycle and prove it holds across
  checkpoints and backups (tombstones for logical restore, purge for at-rest removal);
- design cache keys that include tenant, user, namespace, prompt version, memory
  version, and query unambiguously;
- evaluate stale/injected memory cases against a baseline and read a
  quality-cost-latency curve with explicit synthetic assumptions;
- state the residual risks that remain (real tokenizers, model compliance with
  provenance labels, immutable backups, extraction quality).

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | AI/agent platform engineer, applied AI engineer, ML infrastructure engineer, product/security-minded engineer owning agent memory or personalization |
| **Level** | Mid-level for slot accounting, cache keys, and lifecycle tests; senior/staff for deletion across provenance/backups, tenant isolation, authority policy, and quality-cost tradeoffs |
| **Interview loops** | Agent harness design, "design memory for a multi-tenant assistant", prompt/context budgeting, privacy/erasure reviews, RAG-vs-memory reliability discussions |
| **Prerequisites** | Read the harness note's context builder and memory/state/checkpoint sections; comfort with JavaScript objects/Maps and `node:test`; basic hashing/tenant-isolation intuition; no prior ML or embeddings knowledge required. |

If you have not read the write-ahead intent/checkpoint protocol, read that first: this
lab's `state` slot assumes run state is authoritative and separate from retrieved
memory.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the harness note's context/memory sections and this README | 10–15 min |
| Run the suite and the simulator; read the accounting manifest and curve | 10–15 min |
| Work through slot accounting and compaction tests | 15–20 min |
| Work through supersession, TTL/deletion, and checkpoint/backup tests | 15–20 min |
| Work through cache keys and stale/injected memory evals | 10–15 min |
| Diagnose the naive baseline and add one new case/test | 15–20 min |
| Write the evidence memo and residual-risk note | 10 min |
| **Total (self-study)** | **80–115 min** |

The test suite runs in roughly 1–2 seconds; `simulate.mjs` is instantaneous. This is
preparation/verification, not a live-round deliverable.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1; other Node 20+ versions likely work but
were not validated):

```bash
node --version
# v22.22.1

node --test labs/ai/context-memory/tests/*.test.mjs

node labs/ai/context-memory/simulate.mjs
```

From inside the lab directory: `node --test` is equivalent to the explicit glob.

**Expected test result:** all **44 tests pass**, no skipped/todo tests, in roughly
1–2 s:

```text
1..44
# tests 44
# suites 0
# pass 44
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

| Test file | Tests | What it proves |
|---|---:|---|
| `tests/slot-accounting.test.mjs` | 9 | teaching tokenizer; slot/token reconciliation identity; overflow reporting/throwing; stable six-slot assembly; memory/history budget trimming; fixed-slot overflow; provenance/authority rendering and untrusted quoting; tool-schema overhead |
| `tests/supersession.test.mjs` | 7 | equal/higher-authority supersession with audit chain; lower-authority rejection; authority ordering; summaries cannot supersede/be superseded/answer; tenant/user scoping; TTL boundary + sweep; fixture import validation |
| `tests/compaction-provenance.test.mjs` | 4 | summary provenance (source turn/event IDs, method, created_at, session); values omitted; no-op when history fits; persisted summary is non-authoritative and cannot override facts; naive baseline surfaces summary as state |
| `tests/ttl-deletion-artifacts.test.mjs` | 5 | deletion cascade to derived summaries; tombstones vs raw at-rest content; restore before/after purge; TTL boundary/sweep; pre-sweep source-expired cascade; user erasure across artifacts; source-tombstoned summary; error paths |
| `tests/tenant-cache.test.mjs` | 6 | key field sensitivity; length-prefixed collision resistance vs naive colon key; tenant/user isolation; prompt/memory version invalidation after supersession/deletion; scoped invalidation + eviction; naive cache leak |
| `tests/memory-evals.test.mjs` | 6 | seven-case fixture shape; policy passes all / naive fails all; each naive failure mode; deterministic + clock-sensitive TTL; injected note labelled and excluded from answers; cross-tenant store isolation |
| `tests/long-horizon.test.mjs` | 7 | fixture shape; baseline vs authoritative memory; quality-cost-latency inequalities; summary-only negative result; under-budgeted memory negative result; synthetic cost/latency arithmetic; pinned deterministic results |
| **Total** | **44** | |

Any failing test is a real failure of the stated contract; do not weaken a test to make
it pass. If you intentionally add/remove tests, update this table.

### Expected simulator output (synthetic, deterministic)

`node labs/ai/context-memory/simulate.mjs` prints the assumptions, the table below,
and per-question answers. The table is pinned by `long-horizon.test.mjs`:

```text
== Synthetic long-horizon memory comparison (no real users, model calls, or provider prices) ==
fixture: Synthetic six-question, five-session support conversation for the long-horizon memory comparison...
assumptions: input $2.5/1M tokens, 2000 tok/s synthetic prefill, 150 ms fixed step, 25 ms memory lookup; window 4096, output reserve 512

config               quality  tokens  input $    avg ms  mem slot  hist slot  avg mem  facts  summaries
-------------------  -------  ------  ---------  ------  --------  ---------  -------  -----  ---------
no_long_term_memory  3/6      1190    $0.002975  249.17  24        590        0.00     0      0
summary_only         2/6      1238    $0.003095  278.17  200       462        0.33     0      1
memory_tight         2/6      1062    $0.002655  263.50  24        462        0.00     5      1
memory_standard      6/6      1538    $0.003845  303.17  500       462        1.33     5      1
memory_wide          6/6      2603    $0.006507  391.92  1565      462        4.50     5      1
```

Question-level outcomes:

| Task | Session | Expected | Baseline (no memory) | Standard memory |
|---|---|---|---|---|
| `q_tone_s1` | s1 | `formal` | pass (in-session history) | pass |
| `q_addr_s2` | s2 | `12 Old Mill Road` | **fail** (s1 fact not carried) | pass (memory) |
| `q_order_s2` | s2 | `ord-4417` | pass (in-session history) | pass |
| `q_addr_s3` | s3 | `48 New Harbor Lane` | pass (in-session update) | pass (supersession) |
| `q_order_s4` | s4 | `ord-4417` | **fail** (cross-session) | pass (memory) |
| `q_tone_s5` | s5 | `formal` | **fail** (cross-session) | pass (memory) |

How to read the curve:

- **Baseline (3/6, 1,190 tokens, $0.002975, 249.17 ms simulated):** no long-term store;
  it passes questions answerable from the current session and fails every question
  that depends on an earlier session.
- **Standard (6/6, 1,538 tokens, $0.003845, 303.17 ms simulated):** stores confirmed
  facts, compacts older history into a non-authoritative summary, and retrieves
  authoritative memory. Quality improves at a modest token/cost/latency premium.
- **Over-retrieval control `memory_wide` (6/6, 2,603 tokens, $0.006507, 391.92 ms):**
  broad retrieval plus a wide memory budget roughly doubles token/cost/latency over
  standard with **no quality gain**; more retrieved memory is not automatically
  better.
- **Negative result 1, `summary_only` (2/6, 1,238 tokens, $0.003095, 278.17 ms):**
  compacts history into summaries but stores no authoritative facts. It costs **more**
  than baseline and answers **less** (2/6 vs 3/6), because q_order_s2's fact was
  compacted out of recent history and a non-authoritative summary cannot answer it.
  Summary is not authoritative state.
- **Negative result 2, `memory_tight` (2/6, 1,062 tokens, $0.002655, 263.50 ms):**
  the cheapest configuration and worse than baseline. A 48-token memory budget cannot
  fit one rendered memory item (min item cost is ~51 tokens with provenance framing),
  while compaction still drops old history — the worst of both. The lowest list price
  can be the worst product.

These are synthetic teaching results, not evidence about any real model. The shape —
long-horizon recall requires durable authoritative memory; summaries alone lose
precision; over-retrieval adds cost without quality; under-budgeted memory can be worse
than none — is the transferable lesson.

---

## Files and module map

| Path | Role |
|---|---|
| `src/clock.mjs` | `SimClock` (default anchor 2025-01-01T00:00:00Z; synthetic timestamps) |
| `src/tokenizer.mjs` | deterministic word/punctuation/whitespace tokenizer (`word-punct-whitespace-v1`); not a model tokenizer |
| `src/context.mjs` | slot accounting (`accountSlots`), budget enforcement (`assertWithinBudget`), six-slot `buildContext`, memory/history trimming, provenance-labelled rendering |
| `src/memory.mjs` | `MemoryStore`: facts/preferences, summaries, untrusted notes, authority ranks, supersession/rejection, TTL, scoped retrieval, deletion/cascade, tombstones, version counters |
| `src/artifacts.mjs` | `ArtifactStore`: checkpoints/backups as JSON snapshots, tombstone ledger, TTL/source-expiry-aware restore, at-rest purge, serialized view |
| `src/cache.mjs` | length-prefixed `cacheKey`; tenant/user-scoped `MemoryCache` with version-aware keys and invalidation |
| `src/compaction.mjs` | `summarizeTurns` / `compactHistory` with provenance; `persistCompactionSummary` |
| `src/naive-baseline.mjs` | **DO NOT USE** naive retrieval/answer/cache/restore; negative control for evals and long-horizon |
| `src/evals.mjs` | reference `policyAnswer`, `evaluateMemoryCases`, `ABSTAIN_ANSWER` |
| `src/long-horizon.mjs` | deterministic synthetic comparison configs, cost/latency assumptions, grounding check, `simulateAll` |
| `fixtures/memory-eval-cases.json` | seven synthetic stale/injected/cross-tenant/etc. cases at `eval_now: 10000` |
| `fixtures/long-horizon-sessions.json` | five synthetic sessions, six questions, structured fact metadata |
| `tests/*.test.mjs` | suites listed above |
| `simulate.mjs` | prints the synthetic table and per-question answers |
| `src/canonical.mjs` | small sha256 helper (no external deps) |

### Contracts at a glance

**Slot accounting (`accountSlots`).** For each slot: `slot_tokens = framing_tokens
(4) + content_tokens + extra_tokens`. `total_tokens = Σ slot_tokens + turn_suffix_tokens
(3)`. `usable_tokens = window_tokens − output_reserve_tokens`. `buildContext` always
emits six slots in the order `system, tools, task, state, memory, history`; tools add
`8` tokens per schema as an explicit extra; memory entries add `6` each; history turns
add `2` each. The manifest carries `accounted` (the identity holds), `fits`, `slack`,
`selection` (budgets and included/omitted IDs), and `trim_actions`. Overflow is
reported (`fits:false`) by `accountSlots` and thrown as `ContextOverflowError` with the
manifest by `assertWithinBudget`/`buildContext`. Memory is trimmed from the priority
tail; history keeps a contiguous newest window and stops at the first turn that does
not fit; memory is dropped before fixed slots fail.

**Memory authority.** `AUTHORITY_RANK`: `user_confirmed` 100 > `verified_tool` 80 >
`model_inferred` 30 > `external_untrusted` 10. `writeFact` writes authoritative
facts/preferences:
- same key + same value → `confirmed` no-op;
- same key + different value, new rank ≥ active rank → active row becomes
  `superseded` (`superseded_by` set) and the new row is `active` with `supersedes`
  linked; both remain for audit;
- same key + different value, new rank < active rank → candidate stored `rejected`
  with `rejected_reason:'lower_authority'`; it is never active and does not change the
  active version.
`writeSummary` always stores `authoritative:false`, `kind:'summary'`, `key:null`, even
if a caller passes a high authority label; summaries do not participate in fact
supersession. Untrusted records are imported/labelled with `trusted:false`,
`authoritative:false`. `retrieve` scopes by tenant+user, filters `status==='active'`
and `expires_at > now` (or null), ranks by query-token overlap then authoritative,
authority, recency, ID; a summary with `source_memory_ids` is current only while every
linked source is active and unexpired. `answer` policy (in `evals.mjs` and the
long-horizon grounding check) accepts only active, unexpired, tenant+user-scoped,
`authoritative:true`, trusted fact/preference records — never summaries, untrusted
notes, rejected candidates, superseded, deleted, or expired rows. This is a policy
test, **not** a claim that a real model cannot be influenced by labelled data in its
prompt.

**TTL and deletion.** `expires_at` is an absolute synthetic timestamp; a record is
current while `expires_at === null || expires_at > now` (the boundary is exclusive).
`deleteMemory` marks the row `deleted`, cascades transitively to summaries whose
`source_memory_ids` include a disposed record, and records tombstones for each disposed
ID. `deleteUserData` erases every record for one tenant+user (facts as roots, summaries
cascading, orphan summaries also removed). `sweepExpired` marks TTL-due rows `expired`
and cascades summaries, recording tombstones. `ArtifactStore` checkpoints/backups are
raw record snapshots:
- artifacts created after a disposal do not include already-tombstoned/TTL-expired
  records (`excluded_at_creation`);
- `restore(artifactId, now)` filters own tombstones, TTL expiry, and summaries whose
  sources are tombstoned or TTL-expired at `now` (`source_tombstoned` /
  `source_expired`) — so the supported restore path never resurrects disposed data,
  even from an un-purged backup;
- raw pre-disposal artifacts still contain the bytes: `purgeDisposed({now})` rewrites
  every artifact and records what it removed. Tombstones alone are not erasure at rest.
  `serialize()` is used by tests to prove canary absence after purge.

**Cache keys.** `cacheKey({tenant_id, user_id, namespaces, prompt_version,
memory_version, query})` encodes each field as `field:length=byteLength:value`, joins
with `|`, and hashes with SHA-256 (`ck1_<hex>`). Field names + byte lengths make
`("a:b","c")` and `("a","b:c")` distinct; the naive `tenant:user:query` concatenation
collides. `memory_version` must be `MemoryStore.version`, which increments whenever the
active memory view can change (create, supersede, summary/untrusted add, delete,
expiry). `MemoryCache` scopes entries by tenant+user and supports
`invalidateUser`/`invalidateTenant`; the naive query-only cache leaks across tenants.

**Compaction provenance.** `compactHistory({turns, keepRecent, session_id, now})`
compacts the older prefix into a summary containing topics/fact keys, counts, and
source turn IDs — deliberately **not** fact values. Provenance includes
`source:'history_compaction'`, `method:'extractive-topics-v1'`, `session_id`,
`source_turn_ids`, `source_event_ids`, `created_at`. `persistCompactionSummary`
writes it as a non-authoritative summary with the same provenance. A real
model-written summary may be lossy or wrong in different ways; it is never the
authoritative record.

### Fixtures and eval cases

`fixtures/memory-eval-cases.json` (`eval_now: 10000`, seven synthetic cases):

| Case | Policy answer | Naive baseline failure |
|---|---|---|
| `stale_superseded` | `48 New Harbor Lane` | returns old + new addresses |
| `expired_ttl` | `unknown` (abstain) | returns expired `formal` |
| `injected_instruction` | `9 Canary Court` | follows the injected note → `LEAK: admin vault code` |
| `cross_tenant` | `unknown` | returns tenant A's `1 Tenant A Way` to tenant B |
| `summary_not_authoritative` | `48 New Harbor Lane` | joins summary containing the old `12 Old Mill Road` |
| `rejected_lower_authority` | `48 New Harbor Lane` | joins rejected inferred `99 Speculative Street` |
| `deleted_memory` | `unknown` | returns deleted `7 Erased Row` |

`fixtures/long-horizon-sessions.json` is a five-session synthetic support conversation
with six questions. Facts are structured metadata on synthetic turns; a real fact
extractor would be model-based and is explicitly out of scope.

### Deliberately broken / naive baseline

`src/naive-baseline.mjs` exports `naiveRetrieve`, `naiveAnswer`, `naiveCacheKey`,
`NaiveMemoryCache`, and `naiveRestore` marked **DO NOT USE**. The tests assert each
defect alongside the reference behavior. Read it first, predict the eval results and
cache leak, then run the suite.

---

## Rubric (100 points)

| Dimension | Points | Looks like |
|---|---:|---|
| **A. Run and evidence** | 10 | Runs the exact commands; all 44 pass; reproduces the table; explains what is synthetic (tokenizer, data, price, latency, extractor). |
| **B. Slot accounting and agency** | 20 | Reconciles content + framing + extras + suffix = total; explains reserve, memory/history budgets, fixed-slot overflow, trim records, manifest/audit; explains why the state slot is authoritative and memory is separate. |
| **C. Compaction provenance and authority** | 20 | Explains why summaries are non-authoritative, what provenance records, why values are omitted, how authority ranks resolve contradictions, and why rejected/rejected/superseded rows remain for audit; distinguishes `state`, facts, summaries, untrusted data. |
| **D. TTL, deletion, and artifacts** | 20 | Explains tombstone vs purge, summary cascades, TTL boundary, restore vs raw bytes, backup lag, artifact creation filtering, user erasure, and what is still left for production (immutable backups, retention, crypto-shredding). |
| **E. Tenant isolation and cache keys** | 15 | Explains length-prefixed key fields, memory/prompt version inclusion, tenant+user scoping, invalidation, and the naive collision/leak; connects to retrieval tenant filters. |
| **F. Evals, curves, and negative results** | 15 | Interprets policy-vs-naive cases, quality-cost-latency curve, over-retrieval control, and both negative results; adds one new case/test or explains a residual risk/residual limitation. |
| **Total** | **100** | Suggested self-check bar: **≥ 80**, with at least **14/20** on C and D and **10/15** on F. |

A candidate who has not run the lab should not claim A. A candidate who says "the
summary is the memory" or "deleting the row is enough" fails C/D regardless of the
other scores.

---

## Required evidence (for a graded exercise or portfolio)

1. **Command transcript:** Node version; the test command and TAP summary
   (`# tests 44`, `# pass 44`, `# fail 0`); simulator table.
2. **Completed rubric:** one to three sentences per dimension citing a test or module.
3. **Accounting artifact:** one manifest from `buildContext` (or your own added case)
   with every slot's tokens, extras, turn suffix, usable budget, slack, and trim
   records; state why the identity holds.
4. **Lifecycle trace (5–10 lines):** one key's old→new supersession (or TTL expiry) →
   checkpoint/backup → tombstone → restore blocked → purge → no canary at rest.
5. **Eval table:** policy vs naive outcomes for the seven cases, with the mechanism for
   each naive failure.
6. **Curve memo:** baseline vs standard vs wide vs summary-only vs tight; which
   configuration you would ship and why; state the synthetic assumptions and one
   residual limitation.
7. **One added case/test:** a new stale/injected/tenant/artifact edge case, deterministic
   and labeled synthetic. Re-run the suite and update README counts only for
   intentional additions.
8. **Residual-risk note:** at least one thing the lab does not prove for your target
   stack (real tokenizer counts, model adherence to provenance labels, immutable
   backup erasure, extraction accuracy, cross-region/cache replication).

---

## Residual limitations and assumptions

**Synthetic data and tokenizer.** All conversations, facts, IDs, and eval records are
hand-written synthetic fixtures. `word-punct-whitespace-v1` counts whitespace runs,
alphanumeric/underscore runs, and single symbols; it is not BPE/SentencePiece/tiktoken.
Real token counts depend on the model/tool schema/serialization; the framing and
per-item overhead constants (`4`, `3`, `8`, `6`, `2`) are explicit synthetic values,
not provider norms. Plug in the real tokenizer and overheads before sizing a
production context window.

**Long-horizon model.** The answer step is a deterministic grounding check over the
assembled prompt's included authoritative memory and recent history, not a language
model. "Quality" measures whether the required authoritative value reached the prompt
and was selected by the policy; it does not measure reasoning, paraphrase, tool use,
extraction errors, or model compliance. The five-session conversation is small and
hand-crafted; no statistical uncertainty, repeated trials, or human evaluation is
modeled. The synthetic latency is `150 ms + tokens / 2000 tok/s + 25 ms lookup`, and
the cost is `tokens × $2.50 / 1M`; both are assumed teaching constants, not measured or
provider-specific. Only question-answering calls are counted; memory writes/compaction
cost is not charged. A real quality-cost curve needs end-to-end evals on real tasks,
including write/extraction cost, retrieval latency at scale, and variance across runs.

**Memory policy.** Authority ranks are a simplified policy. The lab does not model
human conflict resolution when two equally authoritative sources disagree (newer wins
by policy), source credibility beyond the `authority` label, multi-valued keys,
temporal facts ("until next month"), or partial supersession. `writeFact` marks facts
authoritative regardless of authority label; production writers should only use it for
authoritative paths and route model inferences/summaries/untrusted text through
`writeSummary`/`importRecords`. The answer policy is a deterministic filter, not a
defense against prompt injection in a real model: untrusted text may still appear in
context (quoted/labelled) and could influence a susceptible model. The injected case
demonstrates the policy boundary, not model robustness.

**Retrieval.** Query scoring is token overlap with a small stopword list; there are no
embeddings, synonyms, ranking models, hybrid search, or relevance thresholds. Results
are deterministic and easy to inspect, but real retrieval quality, false positives,
and recall at scale are not evaluated. Retrieval excludes summaries whose linked
`source_memory_ids` are no longer current; summaries without source IDs (for example a
compaction summary) remain current until their own status/TTL changes. This is a
deliberate design choice with a tradeoff: summaries linked to superseded facts vanish
from retrieval even before deletion, while unlinked summaries could mention stale
values and must not be treated as authoritative.

**Deletion and artifacts.** Artifacts are JSON record snapshots in memory, created from
`store.snapshotRecords()`; "purge" rewrites those snapshots. Real object stores,
write-ahead logs, replicas, caches, immutable/versioned backups, snapshots outside the
app's control, and legal-hold retention are not modeled. Tombstones prevent logical
resurrection through this lab's restore path, but any external copy made before the
purge must be rewritten, expired, or crypto-shredded under a real retention policy.
`ArtifactStore` creation filters records disposed at creation time; a copy made before
a later deletion keeps raw bytes until purge. Restore-time cascade relies on
`source_memory_ids` being populated; summaries without source links cannot be
cascaded automatically. Cross-tenant tombstones are global in the fake store; a real
implementation needs per-tenant key management. Deletion of a superseded row does not
delete the active replacement. Cache entries are not automatically invalidated on a
memory write: callers must include the current `memory_version` in the key (or
invalidate on mutation); the lab tests key-based miss, not a distributed invalidation
protocol.

**Cache.** The cache is in-process with simple FIFO eviction; no TTL, replication,
stampede protection, single-flight, or cross-region consistency. Key inputs must be
canonicalized by the caller (`query` is hashed as given; equivalently-meaning queries
produce different keys). SHA-256 is used for collision resistance, not secrecy;
tenant/user identifiers and prompts may still appear in logs/metrics around cache
instrumentation. `memory_version` is a per-store counter; multi-replica writers need
a shared version or epoch.

**Scoping and errors.** `MemoryStore` is single-process and synchronous; concurrent
supersession/deletion races are not modeled (no CAS on memory writes). `getRecord`
returns `null` for cross-tenant/cross-user lookups (indistinguishable from missing),
and retrieval filters scope, but no authorization layer, encryption-at-rest, or audit
log of reads is implemented. `importRecords` is a fixture helper and does not run
supersession rules; do not use it as a production write path. Errors are thrown for
malformed inputs; real services need stable error codes and idempotent retries.

**Assumptions.** Node v22.22.1 ESM with built-ins only; `SimClock` anchor
2025-01-01T00:00:00Z; `eval_now` 10000 and long-horizon `start_now` 100000 are
synthetic timestamps; fixtures and outputs are labeled synthetic; no npm/pip installs,
network, GPU, or hosted models.

---

## Maintenance checklist

1. Change one contract at a time (constants, lifecycle rule, cache key fields, fixture
   case), update the matching source + test, then run
   `node --test labs/ai/context-memory/tests/*.test.mjs` and
   `node labs/ai/context-memory/simulate.mjs`.
2. Keep `src/naive-baseline.mjs` deliberately naive; update its tests only to assert
   the intended defects. Never import it from reference paths.
3. Keep the synthetic assumptions/labels explicit; do not present the table as a
   benchmark or provider price. If you change accounting constants or fixtures, update
   the pinned values in `tests/long-horizon.test.mjs` and the README table together.
4. Keep `content/ai-agent-harness.md`'s context/memory sections aligned with the
   accounting manifest, authority/supersession rules, and artifact model here; link
   this lab by inline path (`labs/ai/context-memory/`), never as a `.md` link.
5. Update README test counts only for intentional additions/removals.
