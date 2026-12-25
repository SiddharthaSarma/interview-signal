# From-Scratch DL/LLM Mechanics Lab (LP-02)

A dependency-light numerical lab that implements the mechanisms behind the
first week of any LLM engineering course — **stable softmax, causal attention
with KV-cache reuse, numerical gradient checks, one optimizer update, byte-level
BPE tokenization, and decoding edge cases** — plus hand-worked
parameter/memory/optimizer arithmetic, shape/dtype/mask assertions, a small
known-answer reference, and five deliberately broken implementations to
diagnose.

- **Lab ID:** `dl-llm-mechanics` (registered lab for LP-02)
- **Runtime:** Node.js v22.22.1 (tested here), ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:fs`, `node:child_process`, global `TextEncoder`/`TextDecoder`, `node:util`-free)
- **Dependencies:** none — no `npm install`, no NumPy/PyTorch, no GPU, no network, no hosted models. Python 3.14 exists in the environment but is **not used**; everything runs on Node built-ins.
- **Status:** deterministic teaching/known-answer reference, **not** a production
  training or inference stack. **All fixtures are synthetic**; memory numbers
  are formula evaluations for hypothetical configs, not measurements. See
  [Residual limitations and assumptions](#residual-limitations-and-assumptions).

---

## Purpose

Interviews and code reviews quickly expose whether someone has actually
mechanized these operations or only read about them: does softmax emit NaN on
`[1000, 1001]`? Does query 0 of a "causal" attention block change when a future
token changes? Does a KV cache actually reproduce full attention at every
decode step? Does the analytic gradient match a central difference, and why can
one Adam step move every parameter by about the learning rate? How many bytes is
a KV cache at 4K context, and why does that change with batch/GQA? Why does
`String.fromCharCode` corrupt UTF-8, and why does `exp(z)` overflow?

This lab turns each of those into runnable, hand-checkable evidence:

1. **Stable softmax + log-sum-exp** (`src/softmax.mjs`): masks via `-Infinity`,
   all-masked rows raise, extreme logits stay finite, and the naive exp version
   in `src/broken.mjs` returns NaN.
2. **Causal attention + KV reuse** (`src/attention.mjs`): single-head scaled
   dot-product attention with additive masks, `queryOffset` alignment, an
   explicit causal mask, and a functional KV cache. Prefill + token-by-token
   decode equals one full causal call; `keyCount` shows past keys are reused.
   The non-causal broken variant leaks future values.
3. **Numerical gradient check** (`src/gradient.mjs`): tanh MLP + softmax
   cross-entropy with hand-derived analytic backprop and central-difference
   checks; a 4-sample batch exposes a missing `1/N` mean in the broken gradient.
4. **One optimizer update** (`src/optim.mjs`): SGD, momentum, and bias-corrected
   Adam on parameter trees; known-answer step 1/step 2; broken Adam without bias
   correction moves ~3.162× too far on step 1. A 300-step SGD run solves XOR.
5. **Memory/parameter/optimizer arithmetic** (`src/memory.mjs`): exact formula
   evaluation for a tiny hand-countable config (328 params) and a hypothetical
   ~6.71B config: parameter breakdown, mixed-precision Adam training state, KV
   cache (2 GiB per 4096-token sequence, 4× smaller with GQA), materialized
   attention scores (1 GiB per layer), and an illustrative 80 GB budget
   comparison.
6. **Tokenizer** (`src/tokenizer.mjs`): from-scratch byte-level BPE training
   with a known 12-merge sequence, rank-order encoding, UTF-8 round-trips,
   special tokens, and malformed UTF-8 fatal/replacement behavior.
7. **Decoding** (`src/decoding.mjs`): greedy, temperature, top-k, top-p
   (nucleus), and seeded sampling with edge fixtures (ties, masks, one-token
   nucleus, topP=1, topK clamping, boundaries).
8. **Shape/dtype/mask assertions + broken diagnosis** (`src/tensor.mjs`,
   `src/broken.mjs`): nested/typed-array shapes, logical dtypes, additive
   `0/-Infinity` masks (boolean masks rejected), token-id validation, and five
   reproducible defects with their correct counterparts.
9. **Known-answer reference** (`KNOWN_ANSWERS.md`, `fixtures/`, `src/report.mjs`):
   every mechanism has hand-verifiable numbers; the report recomputes them and
   is pinned in `expected/report.v1.json`.

The goal is not to memorize outputs. It is to be able to derive/verify each
mechanism on paper or in code, explain why the stable/broken variants differ,
and diagnose a realistic bug from a failing assertion.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | ML/AI engineer, applied scientist, LLM inference/platform engineer, research engineer, or strong full-stack + AI candidate preparing for implementation/mechanics rounds |
| **Level** | Mid-level (2–5 years) for the full lab; senior/staff stretch for the memory arithmetic, KV/GQA tradeoffs, optimizer bias-correction, and diagnosis exercises. The math is intentionally small enough to hand-check. |
| **Prerequisites** | Basic linear algebra (matrix shapes, dot products), derivatives/chain rule, probability (softmax, log), and comfort with JavaScript/Node ESM. Helpful but not required: prior exposure to transformers, BPE, or Adam. No Node test-runner experience, no GPU, no ML framework. |
| **Not required** | Calculus-heavy proofs, autograd frameworks, CUDA, distributed training, real tokenizers, or any real model. |

If you cannot yet explain why softmax subtracts the max, why a causal mask is
additive `0/-Infinity` rather than boolean, or why Adam needs
`1-β^t` correction, start with `KNOWN_ANSWERS.md`, run the report, and return to
the module and its tests.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read this README and `KNOWN_ANSWERS.md` §§1–4 | 20–25 min |
| Run the suite and the report CLI; read the pinned summary/JSON | 10–15 min |
| Work softmax + causal attention + KV reuse by hand; run those tests | 30–40 min |
| Work the gradient check and one/two optimizer steps by hand | 30–40 min |
| Do the memory arithmetic (tiny + 6.71B config, KV, attention scores, Adam state) | 25–35 min |
| Trace tokenizer merges/encodings and decoding fixtures | 25–35 min |
| Diagnose all five broken implementations with `tests/broken.test.mjs` | 20–30 min |
| Add one new edge case/test or a small extension (e.g., GQA/seq-len sweep) | 15–25 min |
| Write up required evidence / self-grade | 15–25 min |
| **Total (self-study)** | **3–4 hours** |

The full test suite takes about **3–4 seconds**; `node src/report.mjs` takes
about **0.2–0.4 seconds**. A timed interview drill should use the mechanisms
and `KNOWN_ANSWERS.md`, not the full suite.

---

## Exact run commands and expected results

Run from the repository root (Node v22.22.1 was used; Node 20+ likely works but
is not what this lab was validated on):

```bash
node --version
# v22.22.1

node --test labs/ai/dl-llm-mechanics/tests/*.test.mjs
```

Or from inside the lab directory:

```bash
cd labs/ai/dl-llm-mechanics
node --test
# equivalent explicit glob: node --test tests/*.test.mjs
```

**Expected result:** all **71** tests pass, no skipped/todo tests, in roughly
3–4 seconds. The TAP summary includes:

```text
1..71
# tests 71
# suites 0
# pass 71
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

Suite breakdown:

| Suite | Tests | What it proves |
|---|---:|---|
| `tests/tensor.test.mjs` | 8 | nested/typed shape inference, logical dtype, finite checks, token-id validation, additive-mask validation, causal mask alignment, deep copy |
| `tests/softmax.test.mjs` | 6 | fixture/reference agreement, shift invariance, extreme-value stability vs NaN, masks, log-sum-exp/log-softmax, row-wise 2-D |
| `tests/attention.test.mjs` | 9 | hand d=1 and scaled d=2 attention, padding masks, `queryOffset`, causal vs non-causal leakage, KV prefill/decode equivalence, functional cache, overflow/shape/mask errors |
| `tests/gradient.test.mjs` | 8 | hand forward/backprop, numerical-check pass, batch gradient check, central differences on multiple trees, `1/N` broken gradient (`N=1` masks it), XOR training, validation |
| `tests/optimizer.test.mjs` | 6 | SGD/Adam known-answer steps, bias correction vs broken step 1/step 2, functional updates and nested trees, momentum, validation |
| `tests/memory.test.mjs` | 7 | tiny/illustrative parameter counts, training-state bytes, KV/GQA/attention-score arithmetic, budget comparison, units, config validation |
| `tests/tokenizer.test.mjs` | 8 | 12-merge known answer + tie-break, rank-order encoding, reverse-order non-equivalence, round-trips, specials, invalid ids/UTF-8, training options, validation |
| `tests/decoding.test.mjs` | 7 | 12 pinned cases, greedy ties/ignores options, temperature, topK/topP boundaries, seeded ascending-id walk, determinism, validation/overflow |
| `tests/broken.test.mjs` | 7 | each defect vs its correct counterpart, `N=1` gradient masking, Adam ratio, UTF-8 mojibake, defect catalogue, report isolation |
| `tests/report.test.mjs` | 5 | pinned JSON/summary + CLI, synthetic/no-network/no-timestamps, independent hand arithmetic, determinism |
| **Total** | **71** | |

Any failing test is a real failure of the stated contract; do not weaken a test
to make it pass. If you intentionally change a fixture or contract, regenerate
the expected report/summary (below) and update the counts/README.

### Known-answer report (pinned)

```bash
node labs/ai/dl-llm-mechanics/src/report.mjs
```

Expected output (pinned in `expected/summary.txt`; `--json` prints the full
report pinned in `expected/report.v1.json`):

```text
dl-llm-mechanics | SYNTHETIC known-answer reference | no network, GPU, or dependencies

softmax: 8 fixture cases; [1000,1001] -> [0.268941, 0.731059] (finite; naive exp overflows to NaN)
attention: hand d=1 row 1 output=[17.3105857863]; KV reuse matches full attention: true (keyCounts 2 -> 3 -> 4); causal row0 stable under future perturbation: true; non-causal leaks: true; masked key value ignored: true
gradient check: hand loss=0.728 maxAbs=1.7e-11 passed=true; batch loss=1.053 maxAbs=9e-12 maxRel=4.362e-9 passed=true
broken gradient (missing 1/N): passed=false maxAbs=0.921 maxRel=0.750
XOR training (300 SGD steps, lr 0.5): loss 0.731 -> 0.009; predictions [0, 1, 1, 0] vs labels [0, 1, 1, 0]
optimizer: SGD [0.95,-1.975,0.5]; Adam step1 [0.900000002,-1.900000004,0.5]; Adam step2 [0.806782040477,-1.905263161684,0.574413680252]; broken Adam step1 [0.683772433983,-1.683772633983,0.5] (move ratio 3.162)

memory arithmetic (HYPOTHETICAL configs; formula evaluation, not hardware measurement):
  tiny config params: 328 (embedding 32 + layers 288 + final norm 8 + head 0)
  illustrative config params: 6705127424 (~6.71B); per layer attention 67108864, MLP 134217728, norms 16384
  training footprint (Adam, fp16 weights+grads, fp32 master + fp32 m/v; no activations): 107.28 GB / 99.91 GiB
  illustrative 80 GB decimal budget: exceeds=true by 27.282 GB (utilization 1.341x)
  KV cache, illustrative 32 layers / 32 kv heads / headDim 128 / fp16: batch1 seq4096 2.15 GB / 2.00 GiB; batch8 seq4096 17.18 GB / 16.00 GiB; GQA kvHeads=8 batch1 0.54 GB / 0.50 GiB; batch8 4.29 GB / 4.00 GiB
  materialized attention scores per layer (fp16): batch1 seq4096 1.07 GB / 1.00 GiB; batch8 seq4096 8.59 GB / 8.00 GiB

tokenizer: vocab=270 (12 merges); low=[264]; lower=[265]; lowers=[265,115]; "low lower lowest new newer newest"=[264,32,265,32,266,32,267,32,268,32,269]
  round-trips: 13/13 exact; specials: [256,264,257] -> "low"; invalid UTF-8: replacement/fatal behavior per fixtures

decoding (greedy / topK / topP / temperature / seeded): greedy-tie-lowest-id=id1; greedy-masked-middle=id0; greedy-ignores-sampling-options=id2; sample-uniform-seed7=id0; sample-topk2-seed11=id3; sample-topp0.8-seed13=id0; sample-topp0.5-tie-seed3=id0; sample-topp1-no-filter-seed5=id2; sample-topk-clamped-seed5=id2; sample-temp0.5-sharpens-seed17=id1; sample-temp2-flattens-seed17=id1; sample-topk-tie-seed2=id1
  all 12 cases match fixtures: true

broken implementations for diagnosis (5): naiveSoftmax, nonCausalAttention, brokenGradients, brokenAdamStep, naiveDecodeUtf8
  see tests/broken.test.mjs; broken code must never be cited as reference results

Reminder: all values are synthetic fixtures/arithmetic; see README and KNOWN_ANSWERS.md for hand derivations.
```

Maintenance commands (only after intentional changes):

```bash
node labs/ai/dl-llm-mechanics/src/report.mjs --write-expected
# rewrites expected/report.v1.json and expected/summary.txt; the tests then
# compare the live report against the pinned files. Update fixtures/KNOWN_ANSWERS/README too.
```

`report.mjs` imports only lab modules and fixtures; it never imports the broken
functions into reference outputs (only `brokenDiagnosis`, which is explicitly
labeled). No wall clock, network, or unseeded randomness is used: seeded
decoding uses a fresh `mulberry32(seed)` per fixture case.

---

## Files map

| Path | Role |
|---|---|
| `src/rng.mjs` | deterministic 32-bit `mulberry32` for seeded decoding fixtures (not cryptographic) |
| `src/tensor.mjs` | `shapeOf`, `dtypeOf`, `assertShape`, `assertDType`, `assertFiniteNumbers`, `assertTokenIds`, `assertAdditiveMask`, `causalMask`, `deepCopy`, `elementCount` |
| `src/softmax.mjs` | `softmax`, `softmaxRows`, `logSumExp`, `logSoftmax`, logit validation |
| `src/attention.mjs` | `causalAttention`, `createKvCache`, `appendKv`, `attentionWithCache` (causal + additive padding masks, `queryOffset`, KV reuse, overflow guard) |
| `src/tree.mjs` | array/object parameter-tree helpers (`mapTree`, `zipTree`, `zerosLike`, `leaves`, `assertSameTree`) |
| `src/gradient.mjs` | toy tanh MLP forward/loss, analytic gradients, central-difference `numericalGradient`, `gradientCheck`, `compareGradients` |
| `src/optim.mjs` | `sgdStep`, `sgdMomentumStep`, `createAdamState`, `adamStep` (bias-corrected), `trainMlpSgd` |
| `src/memory.mjs` | `parameterBreakdown`, `trainingFootprint`, `kvCacheBytes`, `attentionScoreBytes`, `bytesForCount`, units, `compareToBudget` (hypothetical formula arithmetic) |
| `src/tokenizer.mjs` | byte-level BPE `trainBpe`, `encode`, `decodeTokens`, `decodeUtf8`, `utf8Bytes`, `roundTrip`, specials, `summarizeTokenizer` |
| `src/decoding.mjs` | `selectNextToken` (greedy / temperature / topK / topP / seeded sampling) |
| `src/broken.mjs` | **diagnosis-only** broken implementations + `BROKEN_DEFECTS` + `naiveDecodeUtf8`; never imported by reference outputs |
| `src/report.mjs` | `buildReport`, `formatSummary`, CLI (`--json`, `--write-expected`) |
| `fixtures/softmax-cases.json` | 8 softmax cases (masked `-Infinity` encoded as `null`) + expected to 12 decimals |
| `fixtures/attention-cases.json` | hand d=1, scaled d=2, padding-mask, offset-decode, KV-reuse cases |
| `fixtures/gradient-cases.json` | hand single-sample params/gradients, 4-sample batch, XOR training config, broken-gradient expectations |
| `fixtures/optimizer-cases.json` | params + gradients for SGD, Adam step 1/2, broken Adam step 1, ratio |
| `fixtures/memory-calc-cases.json` | tiny + illustrative + GQA configs and expected bytes/counts/budget comparison |
| `fixtures/tokenizer-cases.json` | corpus, 12-merge expected sequence, encode/round-trip/special/UTF-8 cases |
| `fixtures/decoding-cases.json` | 12 greedy/topK/topP/temperature/seeded cases with expected token/probabilities |
| `expected/report.v1.json` | pinned full known-answer report |
| `expected/summary.txt` | pinned human summary printed by `report.mjs` |
| `KNOWN_ANSWERS.md` | hand derivations for every mechanism (softmax, attention/KV, backprop, Adam, memory, BPE, decoding, broken diagnosis) |
| `tests/helpers`-free `tests/*.test.mjs` | 71 `node:test` assertions (see table) |

---

## Mechanism contracts and what each test pins

### Shape, dtype, and mask assertions (`src/tensor.mjs`)

- **Shape:** `shapeOf` walks nested arrays / typed arrays; ragged tensors throw
  with both shapes. Scalar leaves have shape `[]`; `[1,2,3]` → `[3]`;
  `[[1,2],[3,4]]` → `[2,2]`; `[[[1],[2]],[[3],[4]]]` → `[2,2,1]`; a top-level
  `Float64Array` → `[3]`.
- **Logical dtype:** JS numbers are float64. Plain numeric arrays → `float64`
  (even if integer-valued; e.g., logits `0`/`1`); plain boolean arrays → `bool`;
  typed arrays report their constructor (`Float64Array` → `float64`,
  `Float32Array` → `float32`, `Int32Array` → `int32`, `Uint8Array` → `uint8`);
  mixed dtypes throw. No float32 storage path is exercised for plain arrays.
- **Masks:** attention masks are **additive float64** matrices with entries
  exactly `0` (allowed) or `-Infinity` (masked); boolean masks, `+Infinity`,
  `NaN`, `-1`, and other values throw. This matches how the mask is added to
  scores and serialized (`null` in JSON fixtures). `causalMask(T, S, offset)`
  builds lower-triangular masks aligned to absolute query positions.
- **Token ids:** `assertTokenIds` requires safe integers in `[0, vocabSize)`
  (plain array or `Int32Array`/`Float64Array`); negative, fractional, and
  out-of-range ids throw; `Uint8Array` is rejected for token ids.
- **Finite numbers:** activations/masks/parameters reject `NaN`, `±Infinity`
  (except mask sentinels where explicitly allowed), booleans, and strings.

### Stable softmax (`src/softmax.mjs`)

Contract: 1-D non-empty numeric input (float64; integers accepted); finite or
`-Infinity` logits; `NaN`/`+Infinity` rejected; each row needs one finite logit;
masked entries get exactly 0; outputs finite, non-negative, sum to 1. Stability
comes from subtracting the row max; `logSumExp`/`logSoftmax` expose the same
trick. `softmax([1000,1001]) = [0.26894.., 0.73106..]`; naive
`exp` overflows to `[NaN, NaN]`. `[0,-Inf,0] = [0.5,0,0.5]`; all-`-Inf` raises.
`softmaxRows` applies row-wise to rectangular 2-D input. See KNOWN_ANSWERS §1.

### Causal attention with KV reuse (`src/attention.mjs`)

Contract: `q [Tq,d]`, `k [S,d]`, `v [S,dv]`, finite; queries at absolute
positions `queryOffset..queryOffset+Tq-1`; query `i` sees key `j` iff
`j <= queryOffset + i` **and** optional additive `mask[i][j] === 0`; requires
`S >= queryOffset + Tq`. Scores `q·k/sqrt(d)` are checked finite before masking
(score overflow raises instead of masquerading as a mask). Weights are softmax
over visible keys; masked weights are exactly 0; a fully masked row raises.
Output `weights V`.

KV cache: `createKvCache({d,dv})` → empty; `appendKv(cache,kNew,vNew)` validates
shapes, copies rows, and returns a **new** cache (old cache/inputs unchanged);
`attentionWithCache(q, cache, {queryOffset, mask})` runs the same causal
attention against cached rows and returns `keyCount = cache.length` (rows read),
showing past keys are reused rather than recomputed. Prefill with 2 tokens then
append one token at a time (`keyCounts 2 → 3 → 4`) equals one full causal
attention call over the 4-token sequence; final cache keys/values equal the full
K/V once. KV reuse avoids recomputing/re-projecting past K/V; a new query still
reads `O(t)` cached keys. See KNOWN_ANSWERS §2.

### Gradient checks (`src/gradient.mjs`)

Toy tanh MLP: `z1 = xW1+b1`, `h = tanh(z1)`, `logits = hW2+b2`,
`loss = mean(-log softmax(logits)[y])`; analytic backprop as in KNOWN_ANSWERS
§3. `numericalGradient` perturbs every leaf with central differences
`(L(θ+h)-L(θ-h))/(2h)`, `h = 1e-5`; `gradientCheck` compares with
`atol=1e-6`, `rtol=1e-5`, reporting `maxAbsError`, `maxRelError`, worst leaf,
and a pass flag. Hand single-sample: loss 0.728450719955, 12 leaves, errors
~1e-11; 4-sample batch: loss 1.053415618774, 21 leaves, errors ~1e-11.
`brokenGradients` omits `/N`: analytic = `N ×` numeric; max relative error
`(N-1)/N = 0.75` for `N=4`; with `N=1` the bug is invisible. `trainMlpSgd`
(300 steps, lr 0.5) solves XOR, loss 0.731258 → 0.009197. Errors are float64
central-difference artifacts and are bounded, not pinned.

### Optimizer updates (`src/optim.mjs`)

SGD: `θ ← θ - lr·g`. Momentum: `v ← m·v + g`, `θ ← θ - lr·v`. Adam (bias
corrected): `t←t+1`, `m←β1 m+(1-β1)g`, `v←β2 v+(1-β2)g²`, `m̂=m/(1-β1^t)`,
`v̂=v/(1-β2^t)`, `θ←θ - lr·m̂/(√v̂+ε)`. Inputs and prior state are never
mutated; trees may be arrays or objects (`{W1,b1,W2,b2}`) and must align.
Known answers (KNOWN_ANSWERS §4): SGD `[0.95,-1.975,0.5]`; Adam step 1
`[0.900000002,-1.900000004,0.5]` (each leaf moved ~lr); step 2
`[0.806782040477,-1.905263161684,0.574413680252]`. Broken Adam (no bias
correction) step 1 moves ~3.162× further → `[0.683772433983,-1.683772633983,0.5]`.
At step 1 bias correction makes `m̂=g`, `v̂=g²`, so the update is ~`lr·sign(g)`
for `|g| ≫ ε`; without it, `m/√v = 0.1g/(√0.001·|g|) = 3.162·sign(g)`. The
`ε = 1e-8` denominator makes the measured ratio 3.1622757 rather than exactly
3.16227766 (tests use 1e-5 tolerance). Tests cover zero-gradient no-move,
determinism, nested trees, and invalid shapes/betas/state.

### Memory arithmetic (`src/memory.mjs`)

All numbers are formula evaluations for hypothetical configs (KNOWN_ANSWERS §5),
with exact integer bytes and `GB = 1e9`, `GiB = 2^30`:

- **Tiny config:** `vocab 8, d 4, layers 2, dFF 8, heads 2, kvHeads 2, headDim 2,
  tied` → 32 embedding + 2×144 layers + 8 final norm + 0 head = **328** params.
- **Illustrative ~6.71B config:** `vocab 32000, d 4096, layers 32, dFF 16384,
  heads 32, kvHeads 32, headDim 128, untied` → embedding 131,072,000; per layer
  attention 67,108,864 + MLP 134,217,728 + norms 16,384 = 201,342,976; 32 layers
  6,442,975,232; final norm 8,192; head 131,072,000; total **6,705,127,424**.
- **Training footprint (lower bound, excludes activations/score buffers/scratch):**
  Adam + fp16 weights + fp16 grads + fp32 master + fp32 m,v = 16 B/param →
  **107,282,038,784 B = 107.28 GB = 99.91 GiB**. vs illustrative 80 GB decimal
  budget: exceeds by **27.28 GB** (1.341× utilization). SGD no-master/no-state =
  4 B/param → 26.82 GB. int4 = 0.5 B/param with **no** scale/zero metadata.
- **KV cache:** `2·nLayers·batch·nKvHeads·headDim·seqLen·bytes`. Per token at
  fp16: 524,288 B (512 KiB). batch 1 × seq 4096 = **2,147,483,648 B = 2 GiB**;
  batch 8 = **16 GiB**; GQA `nKvHeads=8` = 0.5 GiB (batch 1) / 4 GiB (batch 8);
  4× reduction with GQA.
- **Materialized attention scores (one layer):** `batch·nHeads·T²·bytes`.
  batch 1 × 4096 × 32 heads fp16 = **1,073,741,824 B = 1 GiB**; batch 8 = 8 GiB;
  flash/chunked attention avoids this full `T×T` materialization.
- **Budget comparison:** arithmetic against 80e9 bytes only; not a hardware
  claim, and not used to recommend a deployment.

### Tokenizer (`src/tokenizer.mjs`)

Byte-level BPE: ids `0–255` are raw UTF-8 bytes, `256=BOS`, `257=EOS`, merges
from `258`. Training counts adjacent pairs weighted by corpus count, merges the
most frequent pair left-to-right non-overlapping, ties by smallest `(first id,
second id)`; stops at `numMerges` or below `minFrequency`. Merge order matters:
`lowers` → `[265, 115]` (not `[259,258,114,115]` from reverse order). Corpus 6
words ×2 → 12 merges, vocab **270**; full sequence and rationale in
KNOWN_ANSWERS §6. Encoding is lossless for any valid Unicode string (13 pinned
round-trips: empty, spaces, accents, combining marks, CJK, emoji, newline/tab,
NUL, punctuation). Malformed UTF-8: replacement `U+FFFD` by default; `fatal:
true` throws; valid emoji/euro sequences decode exactly. Specials are added
after merging and skipped by default on decode (`special: 'error'` rejects
them). Invalid ids (negative/fractional/out-of-range) throw. This is a teaching
byte BPE, not GPT-2/tiktoken/SentencePiece (no regex pre-tokenization or
production speed).

### Decoding (`src/decoding.mjs`)

- **Greedy:** argmax on raw logits; ties → smallest id; masked `-Infinity`
  entries can never win; sampling options are ignored; probability 1.
- **Sample:** validate temperature > 0; divide logits by T (overflow raises);
  stable softmax; keep topK (ties by smaller id; K clamped to vocab); keep topP
  tokens in descending-probability order until cumulative ≥ topP (always ≥ 1
  token; topP=1 means no filtering; ties by smaller id); renormalize; call
  `rng()` once (must be in `[0,1)`); walk kept tokens in **ascending id** order
  with cumulative normalized probabilities and choose the interval containing
  the draw (`u < cumulative`). Return `{tokenId, probability (final normalized
  probability of chosen token), kept (ascending id, sums to 1), strategy,
  rngDraw}`.
- **Known answers:** 12 pinned cases; e.g., topK=2 on `[1,2,3,4]` keeps ids
  `[2,3]` with probabilities `[0.26894, 0.73106]`, seed 11 draws
  `u=0.511587` → id 3; topP=0.8 on `[2,1,0]` keeps ids `[0,1]` renormalized to
  `[0.73106, 0.26894]`, seed 13 `u=0.566323` → id 0; temperature 0.5 on
  `[0,2,0]` gives id 1 probability 0.964663; topP=0.5 on `[0,0]` keeps only
  id 0; greedy ties pick the lower id. See KNOWN_ANSWERS §7. Invalid options
  raise. This is single-step sampling; beam search, penalties, stop loops, and
  EOS handling are out of scope.

### Broken implementations (`src/broken.mjs`)

**Diagnosis only** — never import into reference code or cite as results. Five
defects, each paired with a correct counterpart and asserted in
`tests/broken.test.mjs`:

1. `naiveSoftmax`: `exp` without max shift → `NaN` on `[1000,1001]`,
   `[-1000,-1001]`, and all-`-Inf` rows; stable `softmax` stays finite/raises.
2. `nonCausalAttention`: no causal mask → query row 0 sees future keys/values
   (e.g., `q=[1], k=[1,1], v=[0,10]` gives 5 instead of 0); `causalAttention`
   row 0 is unchanged under future perturbation.
3. `brokenGradients`: omits `1/N` → analytic gradient is 4× numeric on the
   4-sample batch (max relative error 0.75; fails the check); N=1 hides it.
4. `brokenAdamStep`: no bias correction → step-1 move ~3.162× too large and
   wrong endpoint (0.68377 vs 0.90000); error compounds at step 2. State `m/v`
   after step 1 is identical; only the correction is missing.
5. `naiveDecodeUtf8`: Latin-1 `String.fromCharCode` → `"é"` decodes as `"Ã©"`,
   emoji as four mojibake chars; ASCII-only inputs look fine. `decodeUtf8`
   round-trips correctly.

`BROKEN_DEFECTS` provides `{defect, bug, symptom, correct}` for each. The report
labels these under `brokenDiagnosis` and records probes (e.g.,
`naiveSoftmaxLarge: [true, true]`, `nonCausalLeaksFuture: true`,
`naiveDecodeEmoji !== '🚀'`), while reference sections use only the correct
implementations. `tests/report.test.mjs` additionally scans `src/*.mjs` for
network/HTTP usage and checks the report has no wall-clock timestamps.

---

## How to study it (suggested order)

1. Read the summary + `KNOWN_ANSWERS.md` §§1–2; hand-derive the softmax shift
   and the d=1 attention rows, then run `tests/softmax.test.mjs` and
   `tests/attention.test.mjs`.
2. Do §3's single-sample forward/backprop on paper; run `tests/gradient.test.mjs`
   and look at `gradientCheck`'s `maxAbsError`/`worst`. Then compare
   `brokenGradients` on the 4-sample batch and explain why `N=1` hides it.
3. Do §4's Adam step 1 and step 2 on paper; run `tests/optimizer.test.mjs`;
   verify the 3.162× move ratio and why `ε` shifts it slightly.
4. Do §5's tiny parameter count and the 6.71B breakdown/KV/attention arithmetic;
   run `tests/memory.test.mjs`; explain why GQA reduces KV but not Q or scores,
   and why the training footprint excludes activations.
5. Trace §6's merge table by hand (especially the tie-break at merge 3 and the
   order-dependence of `lowers`), then run `tests/tokenizer.test.mjs`. Work §7's
   topK/topP/temperature cases and run `tests/decoding.test.mjs`.
6. Run `tests/tensor.test.mjs` and `tests/broken.test.mjs`; diagnose each
   broken implementation from the symptom alone, then from the assertion.
7. Add one edge case or extension of your own (see below).

**Extension ideas** (deterministic; add a test and update counts/expected only
if you intentionally change pinned outputs):

- Add a `softmax` case with two large values differing by 1 ulp or a mask +
  dominant logit; verify shift invariance and exact 0 masked weights.
- Add a KV-cache decode step with a padding mask + `queryOffset` (e.g., pad on
  the left) and compare incremental vs full attention.
- Add a 4-sample gradient check with `N=8` or a second hidden width, or a
  finite-difference epsilon sweep showing the `O(h²)+O(ε/h)` tradeoff.
- Add an Adam step with `β2 = 0.9` or `t=3`, or verify bias-corrected Adam
  with `weight_decay` (not implemented; derive the change first).
- Extend the memory arithmetic: seqLen sweep (2K/4K/8K/16K), batch×context KV
  table, GQA `nKvHeads ∈ {1,2,4,8,32}`, or a per-token KV growth check; or
  compute the same config with `tiedEmbeddings=true` and reconcile the head.
- Add tokenizer edge cases: overlong UTF-8, surrogate-encoded sequences,
  `minFrequency` boundary, a corpus with BOS-like bytes (256/257 never appear
  in text bytes), or a merge that spans a space.
- Add decoding cases: topK+topP interaction, `u = 0`/`u = 1-ε`, `topP` right at
  a cumulative boundary (strict `<`), or `temperature=1e-300` overflow.
- Write a small doctest-style check that every `rng()` call is consumed once
  and that sampling is deterministic across repeated seed streams.

---

## Rubric (100 points)

Use this for self-assessment or as an assignment rubric. "Strong" answers cite
the fixture/hand derivation/test; "hand-wavy" answers name a mechanism without
the arithmetic or failure mode.

| Dimension | Points | Looks like |
|---|---:|---|
| **A. Reproduce and read the evidence** | 10 | Runs the exact commands; all 71 tests pass; points to a specific test/fixture/report field for each claim; explains determinism (fixed seeds, fixtures, no wall clock/network). |
| **B. Softmax, attention, and KV reuse** | 25 | Derives max-shift stability and masked/NaN behavior; hand-computes the d=1 attention rows/weights; explains additive masks and `queryOffset`; proves causal vs non-causal leakage; explains KV prefill/decode equivalence, `keyCount`, cache-once storage, and why attention still reads `O(t)` cached keys. |
| **C. Gradients and optimizer update** | 25 | Derives forward/backprop for the hand sample (or reproduces its numbers), explains central-difference `O(h²)+O(ε/h)` and why the 4-sample batch exposes `1/N`; computes Adam step 1 and step 2, explains bias correction, the ~3.162× broken ratio, and state/functional guarantees; explains the XOR result. |
| **D. Memory and parameter arithmetic** | 15 | Hand-counts the tiny 328-param config; reproduces the 6.71B breakdown; computes 16 B/param, 107.28 GB / 99.91 GiB vs 80 GB, 2 GiB/16 GiB KV, GQA 4×, 1 GiB attention scores; states what is excluded (activations/scratch/scale metadata) and that it is hypothetical arithmetic. |
| **E. Tokenizer and decoding edge cases** | 15 | Explains the 12-merge sequence and tie-break, why `lowers` depends on rank order, UTF-8 losslessness and replacement/fatal behavior, specials; computes topK/topP/temperature renormalization and seeded ascending-id draws; explains boundary `<` and tie rules. |
| **F. Broken diagnosis, extension, and limitations** | 10 | Diagnoses all five defects with symptom + which check catches it; explains why `N=1` hides the gradient bug and why ASCII hides the UTF-8 bug; adds one deterministic edge case/extension with expected outcome; names one thing the lab does not prove for a target stack. |
| **Total** | **100** | Suggested self-check bar: **≥ 80**, with at least 18/25 on B, 18/25 on C, and 10/15 on D. |

A candidate who can explain the concepts but has not run the lab should not claim
dimension A. A candidate who says "the gradient check passed on one sample, so
backprop is right" or "KV cache makes attention O(1)" fails C or B. A candidate
who reports the 6.71B memory numbers as a hardware measurement fails D.

---

## Required evidence (graded exercise or portfolio)

Collect all of the following:

1. **Command transcript:** `node --version`; `node --test labs/ai/dl-llm-mechanics/tests/*.test.mjs` showing `# tests 71`, `# pass 71`, `# fail 0`; `node labs/ai/dl-llm-mechanics/src/report.mjs` (and optionally `--json`). Note date/Node version.
2. **Completed rubric:** each dimension with 1–3 sentences of evidence and one concrete test/fixture/report reference.
3. **Hand-worked softmax + attention:** the `[1000,1001]` derivation; the d=1 attention row weights/outputs; one masked case; the KV prefill/decode equivalence table (`keyCounts 2→3→4`, final cache = K/V once).
4. **Gradient-check evidence:** hand-sample loss/hidden/logits/probs and at least two gradient leaves; central-difference formula and why the errors are ~1e-11; batch check pass + leaf count 21; broken gradient `N=4` ratio and relative error 0.75; why `N=1` masks it.
5. **Optimizer evidence:** SGD step, Adam step 1 and step 2 arithmetic (including `m/v` values), corrected move ≈ lr, broken move ≈ 3.162×lr, and the XOR training loss endpoints.
6. **Memory table (hypothetical, with units):** tiny and 6.71B parameter breakdowns; training-state bytes vs illustrative 80 GB; KV cache for batch 1/8, seq 4096, full heads vs GQA; attention scores per layer; exclusions/assumptions.
7. **Tokenizer evidence:** the 12-merge table with counts, one tie-break explanation, encodings for `low/lower/lowers/sentence`, one round-trip edge, and malformed UTF-8 behavior.
8. **Decoding evidence:** greedy tie/mask, topK and topP renormalization, one temperature case, seeded draw and ascending-id walk, validation errors.
9. **Broken diagnosis:** one line per defect (symptom → failing/asserting test → correct counterpart); confirm the report uses correct reference outputs and labels broken probes.
10. **One added deterministic test/extension** with contract/expected outcome and rationale; note whether counts/expected files changed.
11. **Residual limitations:** at least three things the lab does not establish for your target stack (float32/GPU kernels, real tokenizer/BPE, production autograd, distributed training, hardware memory measurements, etc.).

---

## Residual limitations and assumptions

**Synthetic fixtures only.** Every input/output is a tiny synthetic fixture or
formula evaluation. Scores, losses, gradients, token ids, decoding draws, and
memory numbers describe the toy values/hypothetical configs in `fixtures/` and
`KNOWN_ANSWERS.md`, not any real model, dataset, tokenizer, hardware, or
benchmark. Do not quote them as measured performance.

**Numerics and dtype.** JS numbers are IEEE-754 float64; plain arrays are
treated as float64. There is no float32/bfloat16 storage path, no GPU kernel, no
`torch.autograd`, no `Float32Array` training path, and no low-precision
rounding. `dtypeOf` is a logical classification (plain numeric arrays =
`float64`, booleans = `bool`, typed arrays per constructor); `Float32Array`
values are counted as `float32` dtype but the lab does not run float32
arithmetic through them. Central-difference errors (`~1e-11`) are float64
round-off artifacts; gradient logs/pass flags are deterministic on Node
v22.22.1, but exact error magnitudes are not promised across engines (tests
bound them, fixtures do not pin them). The pinned `expected/report.v1.json`
contains rounded error values; regenerate it with `--write-expected` if a
platform produces different rounded values, and re-verify tolerances.

**Softmax/attention scope.** 1-D softmax and single-head 2-D attention only;
batched/3-D attention, multi-head reshaping, GQA/MQA kernel layout, RoPE,
dropout, sliding-window/chunked masks, and flash attention are not implemented.
Masks are additive `0/-Infinity` (boolean masks rejected by design); a fully
masked row raises rather than producing zeros/NaNs. Scores are checked finite
before masking; overflow from extreme dot products raises. `causalMask` and
`queryOffset` cover left-aligned causal attention and decode steps; left-padding
is expressible through the additive mask, but no padding bookkeeping/position
helper is provided. KV-cache evidence is functional single-head; real serving
caches are paged/quantized/allocated differently and are not modeled.

**Memory arithmetic.** Formula evaluation only:
- Architecture assumptions: no linear biases, no learned positional embeddings,
  two pre-norm LayerNorms per layer, plain 2-matrix MLP, untied head by default.
  A real model may include biases, RoPE tables, QK-norm, GQA head layout, MoE
  experts, sliding-window layers, or tied embeddings; each changes the count.
- Training footprint excludes activations, attention-score buffers,
  optimizer-step temporaries, allocator fragmentation, communication buffers,
  checkpointing overhead, and quantization scale/zero/group metadata. It is a
  lower bound. int4/int8 weight bytes are lower bounds without overhead.
- "Illustrative 80 GB decimal budget" is 80e9 bytes compared arithmetically; it
  is not a claim about any accelerator's usable memory or what fits after
  activations, CUDA context, or fragmentation. KV/score numbers are per formula
  and assume full precision dtype sizing; no allocator/paging behavior is
  modeled.
- Units are exact (`byte`), with decimal GB = 1e9 B and GiB = 2^30 B; the report
  rounds displayed GB/GiB to 3 decimals.

**Optimizer.** The lab implements SGD, SGD+momentum, and bias-corrected Adam
without weight decay, gradient clipping, mixed-precision loss scaling, or LR
schedules. Known answers are one/two steps; XOR training is 4 samples/300 steps.
`epsilon`/`beta` edge values and shape mismatches are validated; training
divergence or large-scale convergence is not explored. Adam's `m/v` are plain
float64 arrays, not fp32 state tensors; the memory module computes state bytes
separately from the optimizer implementation.

**Tokenizer.** A teaching byte-level BPE: training is greedy pair merging on the
provided corpus, not a global optimum; tie-break is by token id (raw byte ids
precede merge ids), which is one of several defensible conventions — another
implementation may produce a different merge list on ties. It has no regex
pre-tokenization, special-token splitting during encoding (BOS/EOS added only
via options), byte-fallback table, normalization, or production speed. The
fixture corpus is six synthetic words; real BPE training depends heavily on
corpus size, pre-tokenizer, and tie policy. UTF-8 decoding uses the platform
`TextDecoder` (fatal vs replacement); behavior for overlong/surrogate/invalid
bytes follows WHATWG UTF-8 decoding, which is reproduced in the fixtures only
for five sequences. Special token ids `256/257` are fixed; `vocabSize` always
includes them plus merges.

**Decoding.** Single next-token selection with greedy, temperature, topK, topP,
and one seeded uniform draw; no beam search, repetition/frequency penalties,
logit bias, grammar constraints, stop sequences, or multi-step EOS loop. The
seeded walk order (ascending token id) is a lab convention so draws are
hand-checkable; real sampling libraries often walk in probability-sorted or
vocab order and use different RNGs, so seeded token ids will not match
production. TopP boundary uses `cumulative >= topP - 1e-12` to include the
crossing token; exact ties follow smaller id. Temperature can overflow scaled
logits (raises) and `rng` must be a single-use function returning `[0,1)`;
no distribution-quality/entropy claims are made. `policy`/probabilities are
single-step finals, not guarantees about sequences.

**Broken artifacts.** `src/broken.mjs` intentionally violates contracts; it is
not production code and must not be imported by reference/report modules (only
`report.mjs`'s `brokenEvidence` probe imports it for diagnostics). Its defects
are simplified single-cause bugs; real training bugs can be subtler (e.g., a
label shift, wrong loss reduction, transposed weight, Adam epsilon placement,
or off-by-one mask that only appears at specific shapes). Tests demonstrate
each defect and its correct counterpart; they do not claim these are the only
failure modes.

**Runtime/network.** Node v22.22.1 ESM with built-ins only; no network, no
install, no GPU, no hosted models. `TextEncoder`/`TextDecoder` are platform
built-ins; UTF-8 error behavior follows the platform implementation and is
pinned only for the listed fixtures. No wall clock is used; seeded decoding
uses `mulberry32`, which is not cryptographic and not suitable for security or
statistical-quality claims. Tests spawn the report CLI via `process.execPath`
and compare exact stdout to the pinned summary; expected files must be
regenerated together with README/KNOWN_ANSWERS if contracts change.

**Out of scope.** This lab does not implement training loops beyond the toy
XOR example, loss functions beyond softmax cross-entropy, backprop through
attention/softmax (only the MLP is differentiated), real BPE training, KV-cache
paging, quantized inference, distributed training, or serving. It is a
mechanics/known-answer reference, not a framework.

---

## Maintenance checklist

If you intentionally change a contract, fixture, or pinned value:

1. Update the relevant fixture (`fixtures/*.json`) and the hand derivation in
   `KNOWN_ANSWERS.md`; verify the change is intentional and mathematically
   correct (do not edit a fixture merely to silence a failing test).
2. Regenerate pinned outputs: `node src/report.mjs --write-expected`; compare the
   diff in `expected/report.v1.json` / `expected/summary.txt` for unintended
   changes (gradient error magnifications can move in the last digits).
3. Run `node --test labs/ai/dl-llm-mechanics/tests/*.test.mjs`; update the
   suite-count table and embedded summary in this README only for intentional
   changes.
4. Keep `src/broken.mjs` importing nothing from reference outputs and keep
   `report.brokenDiagnosis` clearly marked as diagnosis-only; never cite broken
   values as known answers.
5. Keep fixtures deterministic and hand-verifiable: no wall-clock timestamps,
   unseeded randomness, network, GPU, or new dependencies. If a new dependency
   is unavoidable in a future version, pin it and update the runtime section.
6. Re-run `git diff --check`; the lab is not scanned by `npm run validate`.
