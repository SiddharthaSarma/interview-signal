# Coding Fragments — Self-Test Lab (CP-10)

Executable companion to **Coding & Practical Rounds** (`content/ai-coding-interviews.md`).
This is the canonical, tested reference for the chapter's core coding fragments:
split behavior, classification metrics, cosine/top-k retrieval, item/token batching,
stable softmax + masked attention, and deadline-aware retries with POST
idempotency semantics. The chapter keeps short interview-facing Python/NumPy
excerpts and links here for runnable proof.

> **SYNTHETIC / HAND-CHECKED:** the fixtures and expected values in this lab are deterministic synthetic inputs, hand-checked or derived by independent reference arithmetic — not measurements from real traffic, a production service, or a benchmark. Tests use injected fake transport, clock, and RNG; no network, real model, or live provider is called. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

- **Lab ID:** `coding-fragments` (registered lab for case CP-10)
- **Runtime:** Node.js v22.22.1 (tested here), ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:fs`, `node:perf_hooks`)
- **Dependencies:** none — no `npm install`, no network, no GPU, no model calls
- **Status:** deterministic teaching reference, **not** a production library. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

---

## Purpose

The chapter's code snippets are teaching excerpts; in an interview, the difference
between a passing and a failing answer is usually the edge case the candidate
forgot to validate. This lab turns those edge cases into executable checks:

1. A dependency-light reference implementation for each fragment, with the
   validation and error behavior stated explicitly.
2. Deterministic fixtures and `node:test` assertions for valid inputs, invalid
   inputs, numeric edge cases, and the trickier semantics (macro/micro, ties,
   masks, deadlines, Retry-After, cancellation, POST idempotency).
3. A deliberately broken legacy implementation (`src/broken.mjs`) so a learner can
   diagnose the exact defects the chapter fixes rather than only reading about them.
4. A README that states what is covered, how to run it, what "good" looks like,
   and what the lab deliberately does **not** prove.

The goal is not to memorize the lab. It is to be able to explain and reproduce
these contracts — and to know when an endpoint or operation must not be retried.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | AI/ML engineer, applied scientist, LLM platform/backend engineer, or full-stack + AI candidate preparing for a coding-heavy loop |
| **Algorithms sections** | Entry to mid-level (arrays, metrics, retrieval, softmax, batching) |
| **Retry/idempotency section** | Mid to senior; the "may this POST be retried?" judgment is a staff-level reasoning signal |
| **Prerequisites** | Comfort reading JavaScript arrays/objects and Python/NumPy (chapter excerpts use Python 3.10+ syntax: `|` unions, `zip(strict=True)`); basic probability; the chapter section on each fragment; no prior Node test-runner experience needed |

If you cannot yet explain why `zip(y_true, y_pred)` truncates, why all-masked
softmax rows produce NaN, or why a timeout does not prove a server did not process
a POST, start with the chapter and return to the matching section here.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the chapter sections and the lab map below | 10–15 min |
| Run the suite, read failures/assertions, explore fixtures | 15–20 min |
| Diagnose `src/broken.mjs` against `src/` using `tests/broken.test.mjs` | 15–20 min |
| Add one new edge case/test or fixture of your own | 10–20 min |
| Write the short retry/idempotency answer and note residual limitations | 10 min |
| **Total (self-study)** | **60–90 min** |

Running the existing suite itself takes about 1–2 seconds. A timed interview
drill should use the chapter's snippets only; this lab is for preparation and
verification, not a live-round deliverable.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1; any Node 20+ likely works but is not
what this lab was validated on):

```bash
node --version
# v22.22.1

node --test labs/ai/coding-fragments/tests/*.test.mjs
```

Or from inside the lab directory:

```bash
cd labs/ai/coding-fragments
node --test
# equivalent explicit glob: node --test tests/*.test.mjs
```

Single suite (useful while studying one fragment):

```bash
node --test labs/ai/coding-fragments/tests/retry.test.mjs
node --test labs/ai/coding-fragments/tests/metrics.test.mjs
```

**Expected result:** all 70 tests pass, no skipped/todo tests, in roughly 1–2 s.
The TAP summary includes:

```text
1..70
# tests 70
# suites 0
# pass 70
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

Suite breakdown:

| Suite | Tests | What it proves |
|---|---:|---|
| `tests/split.test.mjs` | 6 | deterministic partition, half-even validation size, clamping, invalid inputs |
| `tests/metrics.test.mjs` | 11 | matrix convention, equal lengths, labels/classes, zero denominators, empty/single-class, macro/micro/weighted |
| `tests/retrieval.test.mjs` | 6 | cosine direction/zero vectors, top-k order, tie-break, k/shape/non-finite errors |
| `tests/batching.test.mjs` | 5 | item batching, teaching tokenizer, token-budget packing, oversized item rejection |
| `tests/softmax.test.mjs` | 7 | shift invariance, saturating/masked rows, fully masked row rejection, attention masks/shapes/reference |
| `tests/retry.test.mjs` | 30 | deadline, per-attempt budgets, bounded attempts, backoff+jitter, Retry-After, cancellation, POST contracts |
| `tests/broken.test.mjs` | 5 | negative/diagnosis checks showing each legacy defect vs the reference |
| **Total** | **70** | |

Any failing test is a real failure of the stated contract; do not weaken a test
to make it pass. If the counts differ from this README, update the README (the
counts are part of the documented expected result).

---

## Map: chapter section → lab sources → tests

| Chapter fragment | Reference source | Fixtures | Tests |
|---|---|---|---|
| Train/validation split | `src/split.mjs` | `fixtures/split-cases.json` | `tests/split.test.mjs` |
| Confusion matrix + precision/recall/F1 + macro/micro/weighted | `src/metrics.mjs` | `fixtures/confusion-cases.json` | `tests/metrics.test.mjs` |
| Cosine similarity + top-k retrieval | `src/retrieval.mjs` | `fixtures/retrieval-cases.json` | `tests/retrieval.test.mjs` |
| Item batching, tokenizer, token-budget batching | `src/batching.mjs` | `fixtures/batching-cases.json` | `tests/batching.test.mjs` |
| Stable softmax + tiny masked attention | `src/softmax.mjs` | `fixtures/softmax-cases.json` | `tests/softmax.test.mjs` |
| Deadline-aware retry, Retry-After, cancellation, POST contract | `src/retry.mjs` | `fixtures/retry-cases.json` | `tests/retry.test.mjs` |
| Deliberately broken legacy fragments | `src/broken.mjs` | reuses `retry-cases.json` | `tests/broken.test.mjs` |

Shared helper: `src/rng.mjs` (32-bit `mulberry32` PRNG for deterministic split
fixtures). It is not cryptographic and is not used for anything security-related.

### Key contracts at a glance

- **Split:** `n >= 2`, `valRatio` in `(0, 1)`, seed in `[0, 2**32)`; validation size is
  `min(max(1, round(n * valRatio)), n - 1)` with Python-style half-to-even rounding;
  train/validation indices partition `0..n-1` with no overlap.
- **Metrics:** rows = actual, columns = predicted; equal lengths are required and
  unmatched labels are an error; `nClasses` must be a positive integer; labels must be
  integers in `[0, nClasses)`; zero denominators yield 0; macro averages over observed
  classes (present in `yTrue` or `yPred`, scikit-learn's default label set); micro
  pools counts and equals accuracy for single-label multiclass; weighted weights by
  support; empty input (equal lengths) yields a zero matrix and zero metrics.
- **Retrieval:** non-empty same-dimension finite vectors; zero vectors are undefined;
  every document is scored; `k` is an integer in `[1, n]`; descending score with
  ascending index tie-break; result is `[{ index, score }]`.
- **Batching:** `batchSize` and `maxTokens` are positive integers; order is preserved;
  the last batch may be smaller; `tokenBatches` never splits an item and rejects an
  item that alone exceeds `maxTokens`; `simpleTokenize` is a teaching tokenizer, not
  a model tokenizer.
- **Softmax/attention:** non-empty real numeric input; logits may be finite or
  `-Infinity` (mask sentinel); NaN/+Infinity are rejected; every softmax row/column
  needs at least one finite logit; attention takes finite 2-D `Q`, `K`, `V` and an
  additive `0`/`-Infinity` mask; attention scores must be finite before the mask is
  applied (overflow to `±Infinity` is rejected, not mistaken for a mask); every query
  row needs at least one valid key; a fully masked row raises instead of returning
  NaNs presented as probabilities.
- **Retry:** positive integer `maxAttempts`; one monotonic deadline; each attempt's
  timeout/connect budget is `min(cap, remaining)`; bounded attempts; capped exponential
  backoff with additive jitter whose total never exceeds `maxDelayMs`; `Retry-After`
  accepts delta-seconds or strict IMF-fixdate GMT, malformed/obsolete values fall back
  to backoff without throwing, and valid values are capped; a backoff/Retry-After that
  does not fit in the remaining deadline fails immediately (no sleep past the
  deadline); cancellation raises `RetryCancelledError`; POST/PATCH retry only under
  `operationContract: 'idempotency-key'` (with a non-empty key sent on every attempt)
  or `'read-only'`; a bare key or the default means at most one attempt.

---

## Fixtures and their conventions

All fixtures are deterministic JSON under `fixtures/`; tests never touch the
network, real time, or random sources without injection.

| Fixture | Notes |
|---|---|
| `split-cases.json` | Expected index arrays are the **lab reference** output for the 32-bit `mulberry32` PRNG, not NumPy `default_rng` output. Includes `n=9, valRatio=0.5` (4.5 → 4) and `n=7` (3.5 → 4) to pin half-to-even rounding, plus validation-error cases. |
| `confusion-cases.json` | Matrices and metric summaries are hand-checked for the asymmetric 3-class case and absent-class cases. Expected metrics are rounded to 12 decimals; tests compare with a `1e-9` tolerance. Includes mismatched lengths, invalid `nClasses`, out-of-range/non-integer labels, non-array input. |
| `retrieval-cases.json` | Scores rounded to 12 decimals, compared with `1e-9`; includes ties at and around the `k` cut-off and dimension/zero-vector errors. NaN/Infinity cases are inline in the test because JSON cannot represent them. |
| `batching-cases.json` | Item batches, tokenizer outputs (ASCII, accents, emoji, apostrophes, underscores), token-budget batches with token counts, and invalid size/item/oversize errors. |
| `softmax-cases.json` | **JSON has no `-Infinity`**, so masked logits/mask entries are encoded as `null` and decoded by the tests. Expected values are rounded to 12 decimals; tests also compare against an independent naive reference within `1e-12`. Includes empty, all-masked, ragged, bad-axis, bad-mask, incompatible-shape, and fully masked attention-row errors. NaN/+Infinity cases are inline. |
| `retry-cases.json` | `retryAfter` uses `nowMs = 1700000000000` (2023-11-14T22:13:20Z); includes delta-seconds, whitespace, leading zeros, future/exact/past HTTP-dates, wrong weekday, impossible date, obsolete RFC 850/asctime forms, malformed/empty/non-string values, cap checks, and huge values. `backoff` pins exponential growth, additive jitter, cap room, RNG clamping, and custom caps. |

### Deliberately broken / negative artifact

`src/broken.mjs` contains legacy fragments marked **DO NOT USE**:

| Legacy function | Defect it reproduces | Correct counterpart |
|---|---|---|
| `naiveConfusionMatrix` | `Math.min`-style zip loop silently ignores unmatched `yTrue`/`yPred` labels | `src/metrics.mjs` `confusionMatrix` throws on unequal lengths |
| `naiveSoftmax` | no edge validation; all-`-Infinity` row returns `[NaN, NaN]`; empty input silently returns `[]` | `src/softmax.mjs` rejects with a specific error |
| `naiveRetryAfter` | `Number()`/`float()`-style parsing throws on HTTP-dates and malformed values; no cap | `src/retry.mjs` `parseRetryAfter` returns a capped delay or `null` |
| `naiveRetryPost` | retries a non-idempotent POST with no contract/deadline/cancellation and an uncapped `Retry-After`; throws on a valid HTTP-date | `src/retry.mjs` `retryRequest` enforces contract, deadline, caps, and cancellation |

`tests/broken.test.mjs` asserts the bad behavior alongside the fixed behavior, so
the negative case is reproducible evidence, not just a comment. To use it as an
exercise: read `src/broken.mjs` first, predict what each test will show, then run
the suite and compare. Do not import `broken.mjs` outside that test.

---

## Rubric (100 points)

Use this for self-assessment or as an assignment rubric. "Strong" answers cite
the test or run a command; "hand-wavy" answers name a concept without the failure
mode or the contract.

| Dimension | Points | Looks like |
|---|---:|---|
| **A. Run and read the evidence** | 10 | Runs the exact commands; all 70 pass; can locate a specific assertion/test for a claim; explains why tests are deterministic (injected clock, RNG, transport, fixtures). |
| **B. Algorithm edge cases** | 25 | Explains equal-length validation, empty/single-class/absent-class behavior, macro vs micro vs weighted, tie-break, token-budget packing, and the softmax mask/`-Infinity` contract; identifies which errors are `RangeError`/`TypeError` and why. |
| **C. Deadline and retry mechanics** | 25 | Explains monotonic deadline, remaining-time attempt budgets, bounded attempts, capped exponential backoff + jitter, valid vs malformed `Retry-After` (including HTTP-date), why a delay that does not fit fails instead of sleeping past the deadline, and where cancellation is checked. |
| **D. POST idempotency judgment** | 20 | States when POST may be retried (server-enforced idempotency key with one stable key per operation, or a documented read-only contract), when it must not (non-idempotent/unknown or unverified dedupe), why a timeout/5xx is an unknown outcome, and the reconcile-via-operation-ID path. Rejects "retry POST on timeout" as a blanket rule. |
| **E. Negative case and extension** | 20 | Diagnoses each `broken.mjs` defect from `tests/broken.test.mjs`; adds at least one new edge-case test/fixture (e.g., a new `Retry-After` form, a zero-support class, a masked attention row, a boundary k) and explains the expected behavior; records one residual limitation the lab does not cover. |
| **Total** | **100** | Suggested self-check bar: **≥ 80**, with at least **18/25** on C and **14/20** on D. |

A candidate who can explain the material but has not run the lab should not claim
dimension A. A candidate who runs the tests but says "retry the POST" without the
contract fails D regardless of the other scores.

---

## Required evidence (for a graded exercise or portfolio)

Collect all of the following in your notes or submission:

1. **Command transcript:** `node --version`, the test command(s), and the summary
   lines showing `# tests 70`, `# pass 70`, `# fail 0`. Note the date/Node version.
2. **Completed rubric:** each dimension with 1–3 sentences of evidence and one
   concrete test name or command reference.
3. **Negative-case diagnosis:** one sentence per `broken.mjs` defect naming the
   correct check that catches it.
4. **One added test or fixture:** a new edge case not already covered, with the
   contract it pins and a short rationale. Keep it deterministic (no real timers,
   network, or unseeded randomness).
5. **Retry/idempotency memo (5–10 lines):** when a POST may be retried, what key
   lifecycle you use, what happens on an ambiguous timeout/5xx without dedupe, and
   how you reconcile or compensate.
6. **Residual limitations:** at least one thing the lab does not prove for your
   target stack (e.g., real HTTP client timeout behavior, provider schema repair,
   real tokenizer boundaries, server-side dedupe enforcement).
7. **Re-run:** after adding a test/fixture, re-run the suite; update the README
   counts only if you intentionally added tests and want to keep the pinned table
   accurate.

---

## Residual limitations and assumptions

**Scope boundary.** This lab is a deterministic, dependency-light teaching
reference. It is not production-ready: no live HTTP, TLS, DNS, proxies, retries
against real providers, rate-limiter/semaphore integration, auth, schema
validation/repair, observability, or real model/tokenizer calls are exercised.

**Language and runtime.** The canonical tested implementations are JavaScript
(Node 22 ESM). The chapter's Python/NumPy snippets are the interview-facing
excerpts and are synchronized by contract, not executed by this suite. NumPy
specifics (float32 vs float64, arbitrary `axis`, `default_rng` PCG64, `np.lexsort`,
`np.divide(..., where=...)`) are therefore not directly tested here.

**Split.** The exact index order is produced by a 32-bit `mulberry32` PRNG +
Fisher–Yates, so it will not match NumPy `default_rng(seed)` indices. Split
sizes use round-half-to-even to match Python's `round()`; partition/disjointness,
determinism, validation, and clamping are the tested properties. Seed range is
pinned to `[0, 2**32)` rather than NumPy's full accepted range.

**Metrics.** Macro is defined over observed classes (union of `yTrue` and
`yPred`), matching scikit-learn's default label set; classes absent from both are
reported as 0 per-class but excluded from macro. If your evaluation convention
averages over all `nClasses` slots (counting absent classes as 0) or over support
only, that is a different convention and must be stated. Single-label multiclass
only: no multilabel, sample weights, thresholds, ROC/PR-AUC, calibration, or
uncertainty intervals. Empty input is deliberately allowed with zero metrics; a
caller that requires non-empty evaluation should reject it before calling.

**Retrieval.** Brute-force scoring and full sort, not ANN/vector indices; no
benchmarking at large `n`; no query/document normalization beyond cosine; raw
scores are returned (identical directions can be `0.9999999999999998`); ties
break by ascending index. `Math.hypot` avoids norm overflow for large-but-finite
entries, but extreme dot products can still be numerically fragile; that is a
teaching edge, not a numerical-analysis guarantee.

**Batching/tokenization.** `simpleTokenize` is a regex teaching approximation of
`\w+|[^\w\s]`, not BPE/SentencePiece/tiktoken. Its Unicode `\p{L}\p{N}_` class
approximates Python's Unicode `\w` and can differ on combining marks, unusual
scripts, and full case-folding; ASCII and common Latin accents are covered by
fixtures. `tokenBatches` accepts arrays only, does not split or truncate an
oversized item (it rejects it), and does not add padding or special tokens.
Token counts are whatever the injected tokenizer returns.

**Softmax/attention.** JS numbers are IEEE-754 float64; there is no float32 path
or dtype-preservation test. The lab supports 1-D and 2-D softmax (`axis` -1 or 0)
and 2-D single-head attention; batched/3-D attention is not implemented, though
the chapter discusses how to extend it. Masks are additive `0`/`-Infinity`; boolean
masks are not accepted. A fully masked row is an error by design — there is no
"return zeros and mark invalid" policy in this lab, and callers must handle
all-masked rows explicitly (fallback, reject, or split the batch). NaN and
`+Infinity` are rejected by softmax; attention rejects any non-finite base score
including overflow to `±Infinity` before applying the mask. No gradients, softmax
cross-entropy, or log-sum-exp tricks are tested.

**Retry.** No real network/client is used: the transport is an injected fake.
The engine computes and passes `timeoutMs`/`connectTimeoutMs` budgets, but the
transport is responsible for enforcing them on the wire; the engine only rejects
a `2xx` that arrives after the overall deadline and bounds when attempts start.
Wiring to real `fetch`/`requests` (including mapping `TypeError: fetch failed`,
socket errors, TLS errors, and cancellations into the transport's error/abort
semantics) is left to the chapter's stack-specific code and must be validated
against that client. For Node `fetch`, note that `AbortSignal.timeout` is a
real-time mechanism; the lab's tests inject fake clock/sleep/transport so there
are no flaky real-time assertions. Cancellation is cooperative: a transport that
ignores the `AbortSignal` cannot be forcibly stopped by this code. `Retry-After`
supports delta-seconds and strict IMF-fixdate GMT only; obsolete RFC 850/asctime
forms, wrong weekdays, impossible dates, and other malformed values fall back to
capped backoff. HTTP-date resolution is seconds and relies on JS UTC parsing +
round-trip validation; timezone/DST beyond GMT is not modeled. Only retryable
response statuses carry `Retry-After`; timeout/network failures use backoff.
Retryable statuses are the fixed policy set `{408, 429, 500, 502, 503, 504}`;
other 5xx (e.g., 501/505) fail fast. The "server dedupes on Idempotency-Key"
part is a contract assumption: no server is exercised here. The default `sleep`
uses real timers and is not exercised by the deterministic tests (they inject
fake sleep/clock). Header names from a `Headers` instance arrive lowercased in
the transport's plain-object headers; the engine adds canonical
`Idempotency-Key` on top.

**Broken artifact.** `naiveRetryPost`'s default sleep uses real timers; tests
always inject fake sleep. The broken functions intentionally corrupt contract
behavior and must not be imported by application code.

**Coverage gap relative to the chapter.** The chapter also contains teaching
material not represented by a runnable reference here: NumPy vectorization/chunking,
RAG service architecture/tenant isolation, prompt assembly, structured-output
schema validation and the bounded repair attempt (the chapter's Pydantic v2
`model_validate` is not installed or exercised here), `requests` client
behavior/timeout semantics, provider-specific client behavior,
rate-limiter/semaphore smoothing, tracing/observability, and the take-home
checklist. Those remain prose/teaching code and are **not** claimed
production-ready by this lab. The chapter's Python/NumPy snippets are focused
excerpts synchronized with the tested contracts; they should be re-verified in
your target stack before production use.

**Assumptions.** Node v22.22.1 ESM with `node:test`/`node:assert/strict`; UTC
RFC 7231/9110 `GMT` dates; fixture numbers rounded to 12 decimals with stated
tolerances; deterministic fakes for transport, model (none), clock, wall clock,
sleep, and RNG. No `npm`/`pip` installs, no network, no GPU, no hosted models.

---

## Maintenance checklist

If you change a contract or algorithm in the chapter:

1. Update the matching module in `src/`, its fixture expectation (if pinned), and
   the assertion in `tests/`.
2. Re-run `node --test labs/ai/coding-fragments/tests/*.test.mjs` and update the
   expected counts in this README only for intentional additions/removals.
3. Keep the deliberately broken fragments in `src/broken.mjs` in sync with the
   defects they are meant to demonstrate, and keep `tests/broken.test.mjs` red-free
   by asserting the defects (not by fixing the broken code).
4. Keep the chapter's excerpts consistent with the contract bullets above; link
   the lab from the chapter by inline path (for example
   `labs/ai/coding-fragments/`), not by a `.md` link.
