# Structured-Output Lab — Deterministic Constrained-Decoding Mechanics and Simulated Load Test (AP-22)

Executable companion to **Constrained & Structured Decoding**
(`content/ai-constrained-structured-decoding.md`). The chapter explains the systems
layer (schema → grammar → token mask → decode → validate → repair/fallback); this
lab makes the decoder/policy invariants executable and tests them with fixed
fixtures. It is the lab referenced by the chapter's “Deterministic
structured-output load test” section.

> **Simulated, synthetic world — no fabricated throughput.** Everything here runs
> in memory against toy schemas, a toy tokenizer, a fixed trace, and simulated
> milliseconds. There is no model, GPU, network, or wall-clock timer. The load
> run reports **counts and policy outcomes**; it deliberately does not produce
> requests/second or latency percentiles. Never quote the demo's counts or
> simulated waits as throughput or benchmark measurements.

- **Lab ID:** `structured-output` (registered lab for AP-22; `labs/ai/structured-output/`)
- **Runtime:** Node.js v22.22.1, ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:crypto`, `node:fs`)
- **Dependencies:** none — no `npm install`, network, GPU, hosted model, or installs of any kind
- **Status:** deterministic teaching reference / diagnostic, **not** a grammar compiler, decoder, or benchmark. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

---

## Purpose

“Return JSON” is a prompt hope; constrained decoding is a decoding-system property
with a compiler, a cache, per-request grammar states, token masks, streaming
semantics, and bounded repair. This lab lets you verify those mechanics rather
than only read about them:

1. **Schema → finite language → prefix-trie FSM/trie.** A documented JSON-Schema
   subset compiles to the exact finite set of canonical compact JSON strings and a
   prefix trie. Unsupported/unbounded/malformed schemas fail at compile time with
   explicit error codes (no silently weakened grammar).
2. **Tokenizer alignment → token mask.** A fixed toy vocabulary includes
   multi-character tokens and a deliberately misaligned token. Masks are
   prefix-closed (every allowed token keeps the prefix inside the language),
   EOS is allowed only in accepting states, and every live state has a non-empty
   mask. Hand-checked masks pin the mechanics for one schema/vocabulary pair.
3. **Constrained decode toy.** Deterministic synthetic policies (target-matching
   and fixed-seed) emit tokens under the mask. `maxTokens` cuts produce terminal
   `length`; transport drops produce terminal `incomplete`; cancellation produces
   terminal `cancelled`. Only a terminal `completed` event (EOS in an accepting
   state **and** passing schema + semantic validation) is marked final.
4. **Compile cache and heterogeneous schemas.** Cache identity is (canonical
   schema, tokenizer hash, compiler version). Repeated schemas compile once,
   concurrent identical misses single-flight, the cache is LRU-bounded, negative
   results are cached, and tokenizer/compiler-version changes invalidate entries.
   Mixed-schema requests compile and decode with their own grammar state/masks.
5. **Streaming partial objects.** Provisional `delta` events and optional
   `field_complete` hints are never final. A number is not complete until a
   delimiter arrives (`1` may become `12`); a truncated object is never
   auto-closed or accepted. No side effect commits before validation.
6. **Bounded repair/fallback and cost arithmetic.** A repair ladder does attempt 1
   + at most `maxRepairs` fresh attempts with the previous validation error as
   feedback, then falls back. Reproduces the chapter's illustrative expected-cost
   arithmetic (q, s, C) for one and two repairs.
7. **Simulated load with correctness assertions.** A fixed arrival trace (simulated
   ms) mixes cache hits/misses, compile-budget rejection, semantic rejection,
   truncation, transport drops, and repairs. Tests assert exact counts, commit
   outcomes, cache/compile accounting, and all invariants. `src/broken.mjs`
   provides negative fixtures that fail the invariants on purpose.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | Inference/platform engineer owning structured outputs or reliability; applied AI engineer owning tool/JSON contracts; staff-level system-design candidate |
| **Level** | Senior to staff for the scheduling/cache/repair reasoning; mid-level can run the tests and walk the hand-checked masks |
| **Prerequisites** | Read `content/ai-constrained-structured-decoding.md` (especially “From schema to mask”, “Token masks, tries, and FSM mechanics”, “Compilation caching”, “Streaming partial objects”, “Bounded repair and fallback cost”, and the lab's load-test section); comfort with JavaScript objects/arrays and JSON; no Node test-runner experience required |

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the chapter sections and this README | 15–20 min |
| Run the suite and the simulated demo; inspect fixtures | 15–20 min |
| Trace the hand-checked mask table against `src/mask.mjs` | 15 min |
| Walk the cache/repair code and the negative fixtures in `src/broken.mjs` | 20–25 min |
| Modify one fixture (e.g., add a schema or trace request) and re-run assertions | 15–25 min |
| Explain the invariants and residual limitations out loud | 10 min |
| **Total (self-study)** | **90–120 min** |

The existing suite runs in a couple of seconds. This lab is for preparation and
verification, not a live-round deliverable.

---

## Exact run commands and expected results

Run from the repository root. The lab was validated on Node v22.22.1; Node 20+ is
likely to work but is not what was validated.

```bash
node --version
# v22.22.1
```

### 1. All tests

```bash
node --test labs/ai/structured-output/test/*.test.mjs
```

Expected summary (exact pass/fail counts; duration varies):

```text
# tests 43
# pass 43
# fail 0
```

Per-file test counts (all passing): `compiler.test.mjs` 9, `mask.test.mjs` 6,
`decode-stream.test.mjs` 8, `cache-heterogeneous.test.mjs` 6, `repair.test.mjs` 7,
`load.test.mjs` 3, `broken.test.mjs` 4.

### 2. Simulated load report

```bash
node labs/ai/structured-output/demo.mjs
```

Expected output (deterministic; simulated clock, not a throughput report):

```text
SIMULATED structured-output load run
NOTE: simulated clock + fixed trace; counts are correctness/policy outcomes, NOT throughput.
trace=simulated-structured-output-trace-v1 seed=20261224
counts: requests=14 valid=7 valid_after_repair=3 final_valid=10 fallback=3 rejected=1 commits=10
counts: attempts=19 generated_tokens=280 first_pass_valid=7 first_pass_invalid=6 repairs_attempted=6 repaired_valid=3
rates: fallback_among_decoded=0.23076923076923078 fallback_overall=0.21428571428571427 rejected_overall=0.07142857142857142
compile: lookups=14 hits=9 misses=5 warm_compiles=2 run_compiles=4 total_compiles=6 compile_rejected=1 evictions=0 cache_size=6/8
simulated_queue: cost_ms_per_compile=12 budget_ms=25 max_accepted_wait_ms=22 max_rejected_wait_ms=33 worker_free_at_ms=58
per-request outcomes:
  r01 schema=status_ok arrival_ms=0 cache=hit wait_ms=0 outcome=valid attempts=[#1:completed:valid] commit=true
  r02 schema=range arrival_ms=0 cache=hit wait_ms=0 outcome=valid attempts=[#1:completed:valid] commit=true
  r03 schema=nested arrival_ms=10 cache=miss wait_ms=0 outcome=valid attempts=[#1:completed:valid] commit=true
  r04 schema=large_enum arrival_ms=11 cache=miss wait_ms=11 outcome=valid attempts=[#1:completed:valid] commit=true
  r05 schema=ticket arrival_ms=12 cache=miss wait_ms=22 outcome=valid attempts=[#1:completed:valid] commit=true
  r06 schema=status3 arrival_ms=13 cache=miss wait_ms=33 outcome=rejected(compile_budget_exceeded) attempts=[-] commit=false
  r07 schema=range arrival_ms=20 cache=hit wait_ms=0 outcome=valid_after_repair attempts=[#1:invalid:E_SEMANTIC_APPROVAL #2:completed:valid] commit=true
  r08 schema=range arrival_ms=20 cache=hit wait_ms=0 outcome=fallback attempts=[#1:invalid:E_SEMANTIC_APPROVAL #2:invalid:E_SEMANTIC_APPROVAL] commit=false
  r09 schema=nested arrival_ms=25 cache=hit wait_ms=0 outcome=valid_after_repair attempts=[#1:length:E_TRUNCATED #2:completed:valid] commit=true
  r10 schema=large_enum arrival_ms=30 cache=hit wait_ms=0 outcome=fallback attempts=[#1:length:E_TRUNCATED #2:length:E_TRUNCATED] commit=false
  r11 schema=status3 arrival_ms=42 cache=miss wait_ms=4 outcome=valid attempts=[#1:completed:valid] commit=true
  r12 schema=ticket arrival_ms=50 cache=hit wait_ms=0 outcome=valid_after_repair attempts=[#1:incomplete:E_TRANSPORT_DROP #2:completed:valid] commit=true
  r13 schema=nested arrival_ms=55 cache=hit wait_ms=0 outcome=fallback attempts=[#1:incomplete:E_TRANSPORT_DROP #2:incomplete:E_TRANSPORT_DROP] commit=false
  r14 schema=range arrival_ms=60 cache=hit wait_ms=0 outcome=valid attempts=[#1:completed:valid] commit=true
```

**How to read this without overclaiming:** this trace is a deliberately
stress-weighted correctness fixture, not a representative traffic mix and not a
benchmark. `first_pass_valid=7`, `first_pass_invalid=6` describe these 14 scripted
requests only. `fallback_among_decoded=3/13` and `fallback_overall=3/14` are
deterministic counts for this trace, not estimates of production failure rates;
`rejected=1` is `r06`, whose simulated compile queue wait (33 simulated ms) exceeds
the configured 25 simulated ms budget. The `simulated_queue` line contains only
simulated milliseconds for the toy compile worker — do not derive requests/second
or percentiles from it. `generated_tokens=280` is the deterministic token count
emitted across all attempts (a count, not a timing measurement).

---

## What is real vs simulated vs adapted

| Piece | Status | Notes |
|---|---|---|
| JSON-Schema subset validation (`src/validate.mjs`) | Real, plain JS | Same subset the compiler accepts; semantic rules are toy application rules |
| Finite-language enumeration + prefix trie (`src/grammar.mjs`) | Toy, real code | Enumerates all outputs for the finite subset; **not** a CFG/FSM compiler for arbitrary schemas |
| Tokenizer (`src/tokenizer.mjs`, fixtures) | Synthetic toy | Printable-ASCII single tokens + selected multi-character tokens; not BPE, no real tokenizer revision |
| Token mask / trie walk (`src/mask.mjs`) | Real algorithm over the toy trie | Prefix-closure, EOS-in-accepting, non-empty live mask are implemented and exhaustively tested |
| Hand-checked masks (`fixtures/hand-masks.mjs`) | Hand-derived fixture | Independent expected table; tests compare every state/token |
| Decoder + streaming events (`src/decoder.mjs`, `src/streaming.mjs`) | Deterministic toy | Target-matching or seeded sampler; provisional deltas/hints; terminal status; no real engine |
| Compile cache (`src/cache.mjs`) | Logic is real; timing is not modelled | LRU, single-flight, canonical key, negative caching; simulated compile queue lives in `src/simulator.mjs` |
| Repair/fallback (`src/repair.mjs`) | Logic is real; cost numbers illustrative | Ladder + cost arithmetic; `C`, `q`, `s` are assumed inputs, not measurements |
| Load run (`src/simulator.mjs`, `fixtures/load-trace.json`) | **Simulated** | Simulated arrival/compile milliseconds, fixed seed, deterministic failures; counts only |
| `src/broken.mjs` | Deliberately broken | Negative fixtures; they are supposed to fail the invariants |
| Real engine/provider structured-output guarantees | **Not modelled / not proven** | Verify with engine-level tests and production validation counters (see chapter) |

No throughput numbers are fabricated, and the tests assert that the report does
not expose wall-clock latency/throughput fields.

---

## Schema subset and compiler limits

`src/grammar.mjs` deliberately supports a small, documented subset whose language
of canonical compact JSON is finite and can be enumerated to a prefix trie. This
makes the mechanics hand-checkable; it is **not** a claim about JSON Schema
coverage in real engines.

| Schema node | Supported keywords | Boundedness requirement |
|---|---|---|
| `object` | `type`, `properties` (emitted in schema order), `required`, `additionalProperties:false`, metadata `title`/`description` | `additionalProperties` must be `false`; property order fixes emitted key order; optional properties are omitted or emitted in place |
| `array` | `type`, `items`, `minItems` (default 0), `maxItems` | `maxItems` required (toy cap 8); items must themselves be bounded |
| `string` | `type`, `enum` **or** anchored `pattern` | String is unbounded without `enum`/`pattern`; pattern must be fully anchored `^...$` |
| `integer` | `type`, `enum` **or** `minimum` + `maximum` | Both bounds required (span cap 1000); no `exclusive*`, `multipleOf` |
| `boolean` | `type` (emits `true`/`false`) | Always finite |
| metadata | `title`, `description` ignored for compilation | — |

Regex subset for `pattern` (`src/grammar.mjs` `expandPattern`): literals (punctuation
may be escaped with `\`), character classes `[a-z0-9]` without negation, groups
`(a|b)`, alternation `|`, `?`, `{n}`, `{n,m}` (`max <= 6`), `+` (bounded to 6).
Unbounded `*`, unanchored patterns, `.`, lookarounds/backreferences and other
constructs are rejected with `E_UNSUPPORTED_PATTERN`. The fixture pattern is
`^(ok|retry)-[0-9]$` (20 strings).

**Compile-time limits** (`LIMITS`): schema bytes 4096, depth 8, enum values 64,
numeric span 1000, pattern strings 512, pattern repeat 6, language strings 2000,
trie nodes 20000. Limits are overrideable per compile for tests.

**Explicit compile errors** (a rejected schema never becomes a silently weaker
grammar): `E_PARSE` (malformed JSON), `E_SCHEMA_INVALID` (bad structure, e.g.,
non-integer `minimum`, unknown `required` property), `E_UNSUPPORTED_KEYWORD`
(`oneOf`, `format`, `$ref`, `allOf`, `patternProperties`, …), `E_UNSUPPORTED_TYPE`,
`E_UNSUPPORTED_PATTERN`, `E_UNBOUNDED_STRING`, `E_UNBOUNDED_NUMBER`,
`E_UNBOUNDED_ARRAY`, `E_UNBOUNDED_OBJECT`, `E_LIMIT_ENUM`, `E_LIMIT_RANGE`,
`E_LIMIT_ARRAY` (maxItems > 8), `E_LIMIT_PATTERN`, `E_LIMIT_LANGUAGE`,
`E_LIMIT_TRIE`, `E_LIMIT_DEPTH`, `E_LIMIT_SCHEMA_SIZE`, `E_UNREPRESENTABLE_CHAR` (a character in the generated
output has no single-character token in the tokenizer).

### Fixtures

`fixtures/schemas.json`:

| Fixture | Purpose | Language size |
|---|---|---:|
| `status_ok` | Small enum object | 2 |
| `status3` | Slightly larger enum object | 3 |
| `range` | Numeric range `0..25` + boolean | 52 |
| `nested` | Nested object + bounded array of objects (`minItems:1`, `maxItems:2`) | 60 |
| `large_enum` | 12-value enum | 12 |
| `ticket` | Anchored regex pattern + enum + integer range | 160 |
| `unsupported_oneof`, `unsupported_format`, `unsupported_pattern` | Unsupported keywords/regex constructs → compile error | — |
| `oversized` | Cartesian expansion > 2000 → `E_LIMIT_LANGUAGE` | — |
| `unbounded_string`, `unbounded_object`, `bad_minimum` | Unbounded/invalid schema → compile error | — |
| `malformed.malformed_json`, `malformed.missing_required_property` | Parse/structure errors | — |

`fixtures/semantic-rules.json` adds application-level checks **after** schema
validation, showing that schema-valid output can still be semantically rejected:
`range` (`approved=true` only for `amount <= 5`), `nested` (total `qty <= 3`),
`large_enum` (tenant-allowed regions), `ticket` (known ticket registry; `retry-*`
requires `priority=urgent`). These are toy stand-ins for ID existence,
entitlements, cross-field consistency and policy.

---

## Mechanics implemented

### 1. Grammar, masks, and the hand-checked table

A prefix-trie node represents a legal output prefix; accepting nodes are exactly
the complete strings. A token is allowed from state `s` iff every byte of the
token walks existing trie nodes from `s`; EOS is allowed iff `s` is accepting.
This gives:

- **Prefix-closure:** any allowed token leaves the accumulated prefix in the trie
  (a prefix of at least one language string). A token that starts legally but
  continues illegally (e.g., `{"status":"x` in the misaligned fixture) is rejected.
- **Terminal validity:** only EOS at an accepting state can yield `completed`;
  `maxTokens` or transport drop cannot.
- **Non-empty live mask:** every node with children has at least one allowed
  token, because the toy tokenizer includes a single-character token for every
  character in the generated language.

`fixtures/hand-masks.mjs` pins 23 reachable prefix states for schema `status_ok`
with the `hand` vocabulary, listing the exact allowed token set and EOS flag at
each state (e.g., at `{"status":` allowed = `"`, `"ok"`, `"ok"}`, `"retry"`,
`"retry"}`; at `{"status":"ok` allowed = `"`, `"}`; EOS only at the two complete
objects). `test/mask.test.mjs` asserts every row, then runs an exhaustive audit of
all trie states for every valid schema.

`test/mask.test.mjs` also checks the misaligned vocabulary: the correct root mask
excludes `{"status":"x`; `maskFirstByteOnly` in `src/broken.mjs` includes it and
`checkPrefixClosure` reports `E_ALLOWED_TOKEN_LEAVES_TRIE`.

### 2. Constrained decode and streaming events

`decodeConstrained` (`src/decoder.mjs`) emits, in order:

| Event | Fields | Final? | Meaning |
|---|---|---|---|
| `delta` | `seq`, `tokenId`, `token`, `text`, `provisional:true` | never | Provisional bytes appended; not a valid object |
| `field_complete` | `seq`, `field`, `text`, `hint:true`, `provisional:true` | never | Optional syntactic-boundary **hint** for a top-level field; not validated |
| `terminal` | `status` (`completed`/`length`/`incomplete`/`invalid`/`error`/`cancelled`), `finishReason`, `text`, `errors`, `tokenCount` | only `completed` has `final:true` | Terminal outcome |

`completed` requires EOS in an accepting state **and** the supplied validator
(schema + semantics) passing; otherwise the terminal is `invalid` (or
`length`/`incomplete`/`error`/`cancelled`), never final. `decode` never executes a
side effect; committing is the caller's separate step after validation
(`repair.mjs`).

**Field-complete hint rules (`src/streaming.mjs`)** for this canonical compact
JSON: string values complete at their closing quote; containers at their balanced
close; numbers/booleans only at a following delimiter (`,` or `}`). This is a tiny
scanner, not a general incremental JSON parser. Tests assert
`completedTopLevelFields('{"amount":1', range) === []` and
`('{"amount":12', range) === []`, while `('{"amount":12,', range) === ['amount']`
— the “`1` may become `12`” boundary. The streamed target
`{"amount":12,"approved":false}` produces the `amount` hint only at
`{"amount":12,` and the `approved` hint at the complete object.

**Truncation test:** decoding `{"status":"ok"}` with `maxTokens` set to exactly
the full token count yields terminal `length` even though the accumulated bytes
parse and validate; the validator is not called, no event is final, and the
repair ladder treats it as invalid. This is the “never auto-close/accept a
truncated object” rule.

### 3. Compile cache and heterogeneous schemas

`src/cache.mjs`:

- **Key** = SHA-256 over `canonicalizeSchemaForCache(schema) | tokenizer.hash |
  compilerVersion`, truncated to 24 hex chars. Canonicalization sorts keyword
  keys and the `required` set, but preserves `properties` declaration order
  (which fixes emitted key order). Tests verify keyword-order/`required`-order
  equivalence while property-order changes produce a different key.
- **Single-flight:** `getOrCompile` shares one in-flight promise per key;
  concurrent identical misses run one compile (`stats.joined`), sequential calls
  hit (`stats.hits`).
- **Negative cache:** compile failures are stored as `{ok:false, error}` and
  counted via `compileErrors`/`errorHits`; they also single-flight.
- **LRU bound:** `capacity` entries; touches move a hit to most-recent; eviction
  increments `evictions`. Tests assert an evicted schema recompiles later.
- **Invalidation:** changing `compilerVersion` or tokenizer/vocabulary hash
  changes the key, so no stale artifact can be reused across tokenizer/compiler
  upgrades.
- **Burst / compile budget (simulated):** in the load run, a cache miss is queued
  on one simulated compile worker at a simulated 12 ms/compile with a 25 ms
  admission budget. Requests whose simulated queue wait exceeds the budget are
  explicitly rejected (`compile_budget_exceeded`) without decoding; `r05` (22 ms
  wait) is served, `r06` (33 ms wait) is rejected, and `r11` later waits 4 ms and
  compiles.

Heterogeneous schemas (`test/cache-heterogeneous.test.mjs`) compile six distinct
schemas in one cache and decode one target per schema, asserting each completed
output validates against **its own** schema and semantic rules (the cache is
shared; grammar states/masks are per request).

### 4. Bounded repair/fallback and illustrative cost arithmetic

`runRepairLadder` runs attempt 1 plus at most `maxRepairs` fresh attempts (bounded
by available scripted attempts), passing the last validation error as feedback;
non-repairable errors fall back immediately. It commits at most once, only after
`completed` + passing validation; fallback always has zero commits.

Repair feedback in the simulated trace is visible and asserted, e.g. `r07`:

```text
attempt 1: terminal=invalid, error=E_SEMANTIC_APPROVAL
attempt 2 feedback: "E_SEMANTIC_APPROVAL at $.amount: approved=true with amount=22 exceeds approvedMaxAmount=5"
attempt 2: terminal=completed, validationOk=true, commit=true
```

`src/repair.mjs` also contains the chapter's illustrative arithmetic (not
measurements; `C` is any consistent cost unit, tests use `C=100`, `q=0.10`):

- One repair, `s=0.70`: expected attempts `1+q = 1.10`; final success
  `(1−q)+q·s = 0.97`; fallback `q(1−s) = 0.03`; cost per valid object
  `C·(1+q)/((1−q)+q·s) = 100·1.10/0.97 = 113.40` units (`1.134×`, table rounds to
  `1.13×`).
- Two repairs (`q=0.10, s1=0.70, s2=0.50`): expected attempts
  `1+q+q(1−s1) = 1.13`; final success `0.985`; fallback `0.015`; cost per valid
  `100·1.13/0.985 = 114.72` units (`1.147×`, table rounds to `1.15×`). A second
  repair lowers fallback from 3.0% to 1.5% but raises expected attempts and
  cost-per-valid and adds a second full generation to the tail.
- Tests pin the chapter's one-repair table rows (`q=2%/10%/25%`, `s=90%/70%/50%`
  → rounded multipliers `1.02×`, `1.13×`, `1.43×`) and the two-repair sensitivity
  case to within floating-point tolerance.

Trace counts are **not** estimates of `q` or `s`: they are a scripted stress mix.
The cost formulas are the tools for turning measured `q`, `s`, and `C` from your
own system into a budget; this lab does not measure them.

### 5. Deterministic simulated load

`fixtures/load-trace.json` fixes arrival times (simulated ms), schema IDs, scripted
attempt targets, `maxTokens` cuts, and `dropAfterTokens` drops. Warm schemas
(`status_ok`, `range`) are precompiled at deploy time (2 warm compiles, not
charged to the run worker). `simulateLoad` processes requests in
`(arrivalMs, fixture order)`, models one compile worker for misses, runs the
bounded ladder, and records commits/fallbacks/rejections. Expected counts for the
14 requests are in the demo output above and pinned in `test/load.test.mjs`:

- outcomes: `valid=7`, `valid_after_repair=3`, `fallback=3`, `rejected=1`;
  final valid `10`; commits `10`;
- first-pass: `first_pass_valid=7`, `first_pass_invalid=6` (semantic 2, truncation
  2, transport drop 2); repairs attempted `6`, repaired valid `3`, fallbacks `3`;
- compile: lookups `14` = hits `9` + misses `5`; run compiles `4` + warm `2` =
  total `6`; compile rejected `1`; evictions `0`; cache size `6/8`;
- simulated queue: accepted waits `0, 11, 22, 4` simulated ms; rejected wait `33`
  simulated ms; worker free at simulated 58 ms;
- attempts `19`; generated tokens `280`.

Tests also assert determinism (two runs deep-equal), that `commit` is true iff
`finalValid`, that no fallback/rejection has a validated completed attempt, and
that no throughput/latency field is exposed.

### 6. Negative fixtures (`src/broken.mjs`)

| Broken variant | Defect | Test shows |
|---|---|---|
| `maskFirstByteOnly` | Checks only first byte of a token | With the misaligned vocabulary it allows `{"status":"x`; prefix-closure reports `E_ALLOWED_TOKEN_LEAVES_TRIE`; the correct mask rejects it |
| `eosAlwaysAllowedMask` | Allows EOS in every state | At non-accepting `{"status":`, EOS becomes legal, turning a prefix into a false terminal; JSON parse fails |
| `runUnboundedRepair` | Ignores repair budget | Always-invalid target retried 6 times vs budget `1+1=2`; `budgetRespected=false` |
| `runEagerSideEffect` | Commits as soon as bytes parse | Commits a semantically invalid object (`validationOk=false`, `finalValid=false`); the bounded ladder commits zero on the same invalid attempt and commits once only after repair |

---

## What the lab proves — and what it does not prove

**It does prove (for the toy):**

- JSON-Schema subset compilation is deterministic, rejects unsupported/unbounded/
  malformed schemas at compile time, and produces the expected finite language.
- Masks are prefix-closed, allow EOS only in accepting states, never leave a live
  state empty, and honor multi-character token alignment (hand table + exhaustive
  audit + misaligned negative fixture).
- Constrained decoding with either policy only emits mask-allowed tokens; a
  completed object is schema+semantic valid; truncation/drop/cancellation/invalid
  semantics are never marked final.
- `field_complete` hints are provisional and respect the number-delimiter
  boundary; partial events are never final.
- Cache key/invalidations, LRU bound, single-flight, negative caching, and
  compile-budget rejection behave as specified.
- Bounded repair/fallback respects `1 + maxRepairs`, passes error feedback, and
  commits only after validation; cost arithmetic reproduces the chapter's
  illustrative table.
- The simulated trace yields exact, reproducible counts and policy outcomes with
  no fabricated throughput.

**It does not prove:**

- That a real engine's grammar compiler, tokenizer alignment, mask kernel, or
  speculative-decoding integration is correct. Those need engine-level tests and
  production validation counters.
- That a provider's structured-output mode enforces your schema or semantics.
  Providers differ; validate outside the model and track validity/repair rates.
- Any latency, throughput, queue, or cost measurement. All times in the load run
  are simulated; `C`, `q`, `s` are assumed; the trace is scripted.
- Coverage of the full JSON Schema spec, whitespace-tolerant JSON, arbitrary
  nesting, or general regex. The toy subset is intentionally finite and canonical.
- Speculation, chunked prefill, heterogeneous batching latency, or mask-kernel
  performance. The chapter reasons about those; this lab does not simulate them.
- That repair is always safe or desirable. Repair is bounded and validated here;
  whether to repair or fall back is a product/policy decision (see chapter).

---

## Required evidence and rubric

To show you can use this lab as an interview diagnostic, produce:

1. **Run output:** exact `node --test` summary (`43 pass, 0 fail`) and the demo's
   simulated counts; note explicitly that the demo is simulated and not throughput.
2. **Mask explanation:** walk one state from `fixtures/hand-masks.mjs`, explain
   why each listed token is allowed/disallowed and why EOS is or is not allowed;
   explain why `{"status":"x` exposes first-byte-only alignment.
3. **Truncation diagnosis:** explain why `maxTokens` exactly at the full token
   count is still `length`/invalid even though the bytes parse; connect to the
   chapter's terminal-status table and repair ladder.
4. **Cache/capacity answer:** give the cache key ingredients, why tokenizer or
   compiler updates must invalidate artifacts, and how the simulated compile
   budget rejection (`r06`) vs later service (`r11`) arises from queue wait
   arithmetic. State that the queue times are simulated.
5. **Repair/cost answer:** compute `C_per_valid` for a chosen `q`, `s`, `C` using
   the chapter formula and show the two-repair trade-off; label the assumptions
   and do not present `q`/`s` from this trace as production estimates.
6. **One change + negative check:** modify a fixture or policy (e.g., remove a
   required field or add a misaligned token), predict the failing test/invariant,
   then show it. Note which broken fixture is the closest analogue.

| Criterion | Strong answer | Weak answer |
|---|---|---|
| Correctness invariants | Names prefix-closure, EOS-in-accepting, terminal-vs-partial, validation-before-side-effect, bounded attempts | “Parse the JSON after generation” |
| Tokenizer alignment | Explains full-token path vs first-byte check; ties to a concrete token | “The compiler handles tokenizers” |
| Cache reasoning | Key includes canonical schema + tokenizer hash + compiler version; LRU/single-flight/negative/budget rejection; compile CPU is capacity | “Hash the schema” only |
| Streaming semantics | Provisional deltas/hints, number-delimiter boundary, length/drop/cancel terminals, no auto-close | “Stream JSON” without completion contract |
| Repair/fallback | Bounded attempts, error feedback, fallback path, expected-cost arithmetic with stated assumptions | “Retry until valid” |
| Load/claims honesty | Counts and simulated clock labelled; no throughput/percentile claims; trace is stress-weighted | Quotes simulated counts as throughput |
| Failure diagnosis | Uses `broken.mjs`/negative tests to show what a defect looks like | Treats passing happy-path tests as sufficient |

---

## Residual limitations and assumptions

- **Toy compiler subset only.** Objects require `additionalProperties:false` and
  emit keys in schema property order; optional properties branch; arrays are
  bounded (`maxItems`); strings need `enum` or an anchored pattern from the
  documented regex subset; integers need `enum` or `minimum`+`maximum`. Unsupported
  keywords are rejected, not approximated.
- **Canonical compact JSON only.** No whitespace, escaped strings beyond simple
  JSON stringification, duplicate keys, or non-canonical ordering. Real grammars
  often allow whitespace, which changes token sets and token counts.
- **Toy tokenizer.** Printable-ASCII single-character tokens plus selected
  multi-character tokens; `hash` is derived from this fixture vocabulary, not a
  real tokenizer revision. `tokenize()` uses greedy longest-match (only
  completeness for fixtures is claimed). The compiler requires every generated
  character to have a single-character token; real tokenizers need not.
- **Enumerating the language** is what makes the trie compile simple; it does not
  scale to realistic schemas. Real engines compile CFG/FSM artifacts without
  enumerating outputs. Language/trie limits model admission rejection, not an
  engine's real capacity.
- **Prefix trie is the FSM.** Nested/bounded structures are regular here because
  the finite subset is bounded. Unbounded nesting would need pushdown/CFG state;
  the lab rejects unbounded schemas rather than approximating them.
- **`field_complete` is a toy scanner** for canonical compact JSON; it is
  optional and provisional. Do not treat a hint as validation or as a complete
  incremental JSON parser for arbitrary schemas/whitespace/escapes.
- **Load timing is simulated.** Compile cost is a fixed 12 simulated ms per
  compile on one worker; decode time, network, queueing contention, and real
  scheduler behavior are not modelled. No throughput or latency conclusion may be
  drawn from the counts or simulated waits.
- **Semantic rules and trace are fixtures.** The 14-request trace is
  stress-weighted to exercise every failure class; its rates are not estimates of
  production `q`/`s` or provider validity. The cost arithmetic uses assumed
  inputs; tests pin the chapter's illustrative table.
- **No real provider/engine validation, no speculation/chunked-scheduling
  simulation.** The chapter covers those; the lab does not.
- **Single simulated worker, FIFO compile queue, fixed per-key single-flight at
  the cache layer.** The load simulator does not model an in-flight join for
  duplicate misses (the cache unit test does); the trace avoids that case.
- **Node built-ins only.** No external dependencies, no `zod`/ajv/grammar
  libraries; the schema validator and regex expansion are hand-written for the
  subset.

---

## Fixtures and source map

| Path | Role |
|---|---|
| `fixtures/schemas.json` | Valid schemas + invalid/unbounded/malformed fixtures |
| `fixtures/semantic-rules.json` | Toy post-schema semantic/application rules |
| `fixtures/tokenizers.json` | Base/hand/misaligned/missing-dash vocabulary fixtures |
| `fixtures/hand-masks.mjs` | Hand-derived expected masks for `status_ok` + `hand` vocabulary |
| `fixtures/load-trace.json` | Fixed simulated arrival/attempt/failure trace |
| `src/tokenizer.mjs` | Toy tokenizer + vocabulary hash |
| `src/grammar.mjs` | Schema subset validator, finite-language generator, prefix-trie compiler |
| `src/mask.mjs` | Token masks, transitions, prefix-closure and exhaustive invariant audit |
| `src/decoder.mjs` | Constrained decode loop, target/seeded policies, events |
| `src/streaming.mjs` | Provisional field-complete hints with number-delimiter rule |
| `src/validate.mjs` | Structural JSON-Schema subset validation + semantic rules |
| `src/cache.mjs` | Canonical cache key, LRU cache, single-flight, negative cache |
| `src/repair.mjs` | Bounded repair/fallback ladder + illustrative cost arithmetic |
| `src/simulator.mjs` | Deterministic simulated load runner + report |
| `src/broken.mjs` | Deliberately broken negative fixtures |
| `demo.mjs` | Runs the simulated trace and prints exact expected counts |
| `test/*.test.mjs` | 43 `node:test` assertions across compiler, masks, decode/stream, cache, repair, load, broken |

**Primary references:** the systems framing, provider/engine caveats, and the
illustrative repair-cost table come from `content/ai-constrained-structured-decoding.md`
and its primary-reference list (XGrammar, Outlines, vLLM Structured Outputs docs,
OpenAI Structured Outputs announcement, Grammar-Aligned Decoding, Tam et al.).
This lab's own fixtures and simulated numbers are synthetic and not sourced from
those references.
