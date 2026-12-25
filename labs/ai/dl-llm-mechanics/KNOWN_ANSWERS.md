# Known-answer reference — hand derivations

Every number here is **synthetic** and hand-checkable, or an exact formula
evaluation for a **hypothetical** configuration. Nothing is a hardware
measurement, a real checkpoint, or a benchmark. Fixtures in `fixtures/` pin
these values; `src/report.mjs` recomputes them; `tests/` cross-check them
against independent references. Symbols: `e = 2.718281828459045...`,
`ln 2 = 0.6931471805599453...`, `sqrt(2) = 1.4142135623730951...`.

---

## 1. Stable softmax and log-sum-exp

For logits `z_1..z_n`, softmax is `exp(z_i) / sum_j exp(z_j)`. Computing
`exp(z_i)` directly overflows when `z_i` is large (above ~709 in float64) and
underflows to 0 when very negative, giving `Infinity/Infinity` or `0/0` → NaN.
The stable form subtracts `m = max_j z_j` first:

```
softmax(z)_i = exp(z_i - m) / sum_j exp(z_j - m)
```

`exp(z_i - m) <= 1` for every term, at least one term is `exp(0) = 1`, and the
result is mathematically identical. `logSumExp(z) = m + ln(sum_j exp(z_j - m))`;
`logSoftmax(z) = z - logSumExp(z)`.

| Input | Stable result | Notes |
|---|---|---|
| `[0, 0]` | `[0.5, 0.5]` | symmetric |
| `[1, 2, 3]` | `[0.090030573170, 0.244728471055, 0.665240955775]` | `e/(1+e+e^2)`, `e^2/(...)`, `e^3/(...)`; max shifted gives `[e^-2, e^-1, 1]/(...)` |
| `[1000, 1001]` | `[0.268941421370, 0.731058578630]` | shift by 1001 → `[e^-1, 1]/(1+e^-1)` = `[1/(1+e), e/(1+e)]`; naive `exp(1000)/exp(1001)` both `Infinity` → `NaN` |
| `[-1000, -1001]` | `[0.731058578630, 0.268941421370]` | shift by −1000; naive `exp(-1000) = 0` → `0/0 = NaN` |
| `[0, -Infinity, 0]` | `[0.5, 0, 0.5]` | masked entry has weight exactly 0 |
| `[-Infinity, -Infinity]` | **RangeError** | no finite logit → no valid distribution; never return NaNs as probabilities |

Inputs: `NaN` and `+Infinity` are rejected; `-Infinity` is the mask sentinel;
empty input raises. `exp(logSoftmax(z)) = softmax(z)` for finite entries, and
masked entries stay `-Infinity`.

---

## 2. Causal attention with KV reuse

Single-head scaled dot-product attention: `scores = Q K^T / sqrt(d)`, apply the
additive causal mask (`0` allowed, `-Infinity` masked), softmax each query row,
then `output = weights V`. Query row `i` may attend to key `j` iff
`j <= queryOffset + i`.

### Hand case (`d = 1`, so `sqrt(d) = 1`)

`Q = [[1], [1]]`, `K = [[1], [2], [3]]`, `V = [[10], [20], [30]]`.
Raw scores `q·k`: row 0 = `[1, 2, 3]`, row 1 = `[1, 2, 3]`. Causal mask: row 0
sees key 0 only; row 1 sees keys 0 and 1.

- Row 0: masked scores `[1, -Inf, -Inf]` → weights `[1, 0, 0]` → output
  `1*10 = 10`.
- Row 1: masked scores `[1, 2, -Inf]` → shift by max 2 → `[e^-1, 1]` → weights
  `[1/(1+e), e/(1+e), 0] = [0.268941421370, 0.731058578630, 0]`.
  Output = `10/(1+e) + 20e/(1+e) = 10*(1+2e)/(1+e) = 17.3105857863`.

`weights[1][2]` is exactly 0: the future key 2 is masked. Perturbing `K[2]` or
`V[2]` leaves rows 0 and 1 unchanged (tested); the deliberately non-causal
`broken.nonCausalAttention` uses `[1, 2, 3]` for row 0 and leaks the future.

### Scaled case (`d = 2`)

`Q = K = [[1,0],[0,1],[1,1]]`, `V = [[1,2],[3,4],[5,6]]`, scale `sqrt(2)`.
Raw scores / sqrt(2):

- Row 0: key 0 `1/sqrt(2) = 0.70710678`; keys 1–2 masked → weights `[1,0,0]`,
  output `V[0] = [1, 2]`.
- Row 1: raw `[0, 1/sqrt(2)]` → weights `[1/(1+e^{1/sqrt2}), e^{1/sqrt2}/(1+e^{1/sqrt2}), 0]`
  = `[0.330238, 0.669762, 0]`; output `0.330238*[1,2] + 0.669762*[3,4] = [2.339523, 3.339523]`.
- Row 2: raw `[0, 1/sqrt(2), sqrt(2)]` → weights
  `[0.248255, 0.248255, 0.503490]`; output `[3.510470, 4.510470]`.
- Padding mask `[0,0,-Inf]` for every row hides key 2; row 2 then only sees keys
  0–1 → weights `[0.5, 0.5, 0]`, output `[2, 3]`.

`queryOffset`: two queries at absolute positions 1 and 2 over 3 keys give
weights masks `[1,1,0]` and `[1,1,1]` (query 0 sees keys 0–1; query 1 sees 0–2).
Decode step for token 2: `queryOffset = 2`, one query sees all three keys.

### KV-cache equivalence (`T = 4`)

`Q = [[0.5,-0.25],[1.0,0.5],[-0.5,1.0],[0.25,0.75]]`,
`K = [[1,0],[0,1],[1,1],[-1,0.5]]`, `V = [[2,-1],[0,3],[4,4],[6,2]]`.

- Full causal attention output:
  `[[2,-1], [1.174958, 0.650084], [1.709227, 2.666708], [2.835951, 2.361798]]`.
- Prefill with tokens 0–1: append `K[0:2], V[0:2]`; query `Q[0:2]` with
  `queryOffset=0` → 2 cached key rows read; outputs rows 0–1 match.
- For `i = 2, 3`: append `K[i], V[i]` (cache length 3, then 4), query
  `Q[i]` with `queryOffset=i`; keyCount read is 3, then 4; outputs match full
  rows 2–3.
- `keyCounts = [2, 3, 4]`; final cache length 4 equals `T`; final `cache.keys`
  and `cache.values` equal `K` and `V` (each past row stored once, never
  recomputed). Attention still reads `O(t)` cached keys per new query; KV reuse
  avoids recomputing/re-projecting past K/V, not the read.

State accounting for one `T × T` attention step: scores `T^2` per head; with KV
reuse a new query only needs `1 × t` scores per head against the cache, and the
cache itself is `2 * nLayers * batch * nKvHeads * headDim * t` values (see §5).

---

## 3. Numerical gradient check and one full backprop pass

Toy tanh MLP: `z1 = x W1 + b1`, `h = tanh(z1)`, `logits = h W2 + b2`,
`p = softmax(logits)`, `loss = mean_n(-log p_n[y_n])`.
`tanh'(z) = 1 - tanh(z)^2`; softmax + cross-entropy gives
`dlogits_n = (p_n - onehot(y_n)) / N`. Backprop:

```
dW2 = h^T dlogits            db2 = sum_n dlogits_n
dz1_n = (dlogits_n W2^T) * (1 - h_n^2)
dW1 = X^T dz1                 db1 = sum_n dz1_n
```

### Hand single-sample case

`x = [0.5, -1.0]`, `y = 0`;
`W1 = [[0.2, -0.3], [0.4, 0.1]]`, `b1 = [0.1, -0.2]`;
`W2 = [[0.5, -0.2], [-0.1, 0.3]]`, `b2 = [0.0, 0.1]`.

Forward:

- `x W1 = [0.5*0.2 + (-1)*0.4, 0.5*(-0.3) + (-1)*0.1] = [-0.3, -0.25]`;
  `+ b1 = [-0.2, -0.45]`;
  `h = tanh([-0.2, -0.45]) = [-0.197375320225, -0.421899005250]`.
- `logits = h W2 + b2 = [-0.197375*0.5 - (-0.421899)*0.1, -0.197375*(-0.2) + (-0.421899)*0.3 + 0.1]`
  `= [-0.056497759587, 0.012905362470]`.
- `p = softmax(logits) = [0.482656180726, 0.517343819274]`;
  `loss = -ln(0.482656180726) = 0.728450719955`.
- `dlogits = [p0 - 1, p1] = [-0.517343819274, 0.517343819274]`
  (N = 1, so the 1/N mean is invisible here).
- `dW2[0] = h0 * dlogits = [-0.197375*(-0.517344), -0.197375*0.517344] = [0.102110901996, -0.102110901996]`;
  `dW2[1] = h1 * dlogits = [0.218266842724, -0.218266842724]`; `db2 = dlogits`.
- For `h0`: `dlogits W2[0] = (-0.517344)(0.5) + (0.517344)(-0.2) = -0.3621407`;
  `dz0 = -0.3621407 * (1 - 0.197375^2) = -0.348032753106`; `db1[0] = dz0`;
  `dW1[0][0] = 0.5*dz0 = -0.174016376553`; `dW1[1][0] = -1*dz0 = 0.348032753106`.
- For `h1`: `dlogits W2[1] = (-0.517344)(-0.1) + (0.517344)(0.3) = 0.2070932`;
  `dz1 = 0.2070932 * (1 - 0.421899^2) = 0.170102902180`; `db1[1] = dz1`;
  `dW1[0][1] = 0.5*dz1 = 0.085051451090`; `dW1[1][1] = -dz1 = -0.170102902180`.

These are the values in `fixtures/gradient-cases.json` `handOneSample.expected`.

### Numerical check

Central difference for scalar parameter `θ`:
`g_num(θ) = (L(θ + h) - L(θ - h)) / (2h)`, `h = 1e-5`. Truncation error
`O(h^2)` plus round-off `O(eps/h)`: for this toy, observed max absolute errors
are ~1e-11 (hand sample) and ~1e-11 (batch) on Node 22.22.1 — orders of
magnitude below `atol = 1e-6` / `rtol = 1e-5`. The batch check compares 21
leaves (2×3 W1 + 3 b1 + 3×3 W2 + 3 b2). Exact errors depend on float64
rounding and are not pinned as fixtures; only the pass flag and `atol`/`rtol`
are. The hand sample (`N = 1`) passes trivially for the 1/N bug; the 4-sample
batch exposes it.

### Broken gradient (missing 1/N)

`brokenGradients` computes `dlogits_n = p_n - onehot(y_n)` without `/N`, so
every leaf is `N = 4` times the correct mean-loss gradient (and 4× the numerical
gradient). Comparing broken analytic vs numerical: relative error
`|4c - c| / max(|4c|, |c|) = 3/4 = 0.75` for any leaf whose true gradient `c` is
non-negligible — observed `maxRelError = 0.750`, `passed = false`. With `N = 1`
the broken gradient equals the correct one, which is why gradient checks on a
single example can miss a mean-reduction bug.

### XOR training (optimizer + gradient tie-in)

`X = [[-1,-1], [-1,1], [1,-1], [1,1]]`, `y = [0, 1, 1, 0]`, 2–3–2 tanh MLP
with fixture init, full-batch SGD, 300 steps, lr 0.5: loss
`0.731258 → 0.009197`, predictions `[0, 1, 1, 0]` (4/4). A linear model cannot
separate XOR; the hidden layer can. Nine input/activation values fit in a few
lines of arithmetic; the pinned endpoints are deterministic given the fixture.

---

## 4. One optimizer update (SGD and Adam, with the bias-correction effect)

Parameters `θ = [1.0, -2.0, 0.5]`, lr `0.1`, `β1 = 0.9`, `β2 = 0.999`,
`ε = 1e-8`. Step 1 gradients `g1 = [0.5, -0.25, 0.0]`; step 2 gradients
`g2 = [0.25, 0.25, -0.5]`.

**SGD:** `θ ← θ - lr*g` → `[1.0-0.05, -2.0+0.025, 0.5-0] = [0.95, -1.975, 0.5]`.

**Adam step 1** (from `m = 0, v = 0, t = 1`):

- `m1 = 0.9*0 + 0.1*g = 0.1g`; `v1 = 0.999*0 + 0.001*g^2 = 0.001 g^2`.
- Bias correction: `m̂ = m1/(1-0.9^1) = 0.1g/0.1 = g`;
  `v̂ = v1/(1-0.999^1) = 0.001g^2/0.001 = g^2`.
- Update `= lr * m̂ / (sqrt(v̂) + ε) = 0.1 * g / (|g| + 1e-8)`.
  - `g = 0.5`: `0.1*0.5/(0.5+1e-8) = 0.099999998` → `θ0 = 0.900000002`.
  - `g = -0.25`: `0.1*(-0.25)/(0.25+1e-8) = -0.049999999` → `θ1 = -2.0 - (-0.05) = -1.900000004`.
  - `g = 0`: update 0 → `θ2 = 0.5`.
- So with bias correction, step 1 moves every leaf by ~`lr * sign(g)` **regardless
  of |g|**; the state is `m = [0.05, -0.025, 0]`, `v = [0.00025, 0.0000625, 0]`.

**Adam step 2** (from step-1 params/state, `g2`):

- `m2 = 0.9*m1 + 0.1*g2 = [0.045+0.025, -0.0225+0.025, 0+(-0.05)] = [0.07, 0.0025, -0.05]`.
- `v2 = 0.999*v1 + 0.001*g2^2 = [0.00024975+0.0000625, 0.0000624375+0.0000625, 0+0.00025] = [0.00031225, 0.0001249375, 0.00025]`.
- Bias correction at `t = 2`: `1-β1^2 = 0.19`, `1-β2^2 = 0.001999`.
  - `m̂ = [0.36842105, 0.01315789, -0.26315789]`; `v̂ = [0.15620310, 0.0625, 0.12506253]`; `sqrt(v̂) = [0.39522539, 0.25, 0.35364195]`.
  - Updates: `[0.09321796, 0.00526316, -0.07441369]`.
  - `θ2 = [0.900000002 - 0.09321796, -1.900000004 - 0.00526316, 0.5 - (-0.07441369)]`
    `= [0.80678204, -1.90526316, 0.57441368]` (fixture: `[0.806782040477, -1.905263161684, 0.574413680252]`).

**Broken Adam (no bias correction):** on step 1, `m/sqrt(v) = 0.1g / (sqrt(0.001)|g|) = 0.1/sqrt(0.001) * sign(g) = 3.16227766 * sign(g)`.
Update `= lr * 3.16227766 * sign(g) = 0.31622777 * sign(g)`:

- `θ0 = 1.0 - 0.31622777 = 0.68377223`; `θ1 = -2.0 + 0.31622777 = -1.68377223`; `θ2 = 0.5`.
- Node's exact values with `ε` in the denominator: `[0.683772433983, -1.683772633983, 0.5]`.
- Move ratio (broken/corrected) ≈ `0.31622743 / 0.099999998 ≈ 3.1622757`, i.e.
  `(1-β1)/sqrt(1-β2) = 0.1/sqrt(0.001) = 3.16227766` up to the `ε` correction.
- The state `m, v` after step 1 is identical to corrected Adam; only the
  normalization is missing, so the error compounds at step 2: feeding `g2` into
  the same uncorrected rule gives broken `θ = [0.287634, -1.706139, 0.816228]`
  vs the reference `[0.806782, -1.905263, 0.574414]` (the uncorrected step moves
  `θ0` by 0.396 instead of 0.093).

Why bias correction exists: at early steps `m` and `v` are initialized at 0 and
decay toward their true magnitudes as `1-β^t`; without dividing by `1-β^t`, the
step is far too large when `β2` is close to 1 (here `sqrt(0.001)` in the
denominator amplifies by ~31.6× while `0.1` in `m` shrinks by 10× → 3.16× net).

---

## 5. Memory, parameter, and KV-cache arithmetic (hypothetical configs)

**Architecture assumption (not a real checkpoint):** dense decoder-only
transformer with no biases in attention/MLP projections, no learned positional
embeddings (RoPE-style), two pre-norm LayerNorms per layer (each `2d` scalars),
a plain 2-matrix MLP (`2*d*dFF`), one final LayerNorm (`2d`), and an output head
`vocab*d` unless `tiedEmbeddings = true`. Per layer:
`4d^2` (Q,K,V,O) + `2 d dFF` (MLP) + `4d` (two LayerNorms).

### Tiny config (known answer)

`vocab = 8, d = 4, nLayers = 2, dFF = 8, nHeads = 2, nKvHeads = 2, headDim = 2,
tied = true`.

| Part | Arithmetic | Params |
|---|---|---:|
| Embedding | `8 * 4` | 32 |
| Attention / layer | `4 * 4^2` | 64 |
| MLP / layer | `2 * 4 * 8` | 64 |
| LayerNorms / layer | `4 * 4` | 16 |
| Per layer | `64 + 64 + 16` | 144 |
| 2 layers | `2 * 144` | 288 |
| Final norm | `2 * 4` | 8 |
| Output head | tied → `0` | 0 |
| **Total** | `32 + 288 + 8` | **328** |

Untied adds `8*4 = 32` → 360.

### Illustrative 6.71B-class config

`vocab = 32000, d = 4096, nLayers = 32, dFF = 16384, nHeads = 32, nKvHeads = 32,
headDim = 128, tied = false` (checks: `32*128 = 4096`).

| Part | Arithmetic | Params |
|---|---|---:|
| Embedding | `32000 * 4096` | 131,072,000 |
| Attention / layer | `4 * 4096^2` | 67,108,864 |
| MLP / layer | `2 * 4096 * 16384` | 134,217,728 |
| LayerNorms / layer | `4 * 4096` | 16,384 |
| Per layer | sum | 201,342,976 |
| 32 layers | `32 * 201,342,976` | 6,442,975,232 |
| Final norm | `2 * 4096` | 8,192 |
| Output head | `32000 * 4096` | 131,072,000 |
| **Total** | | **6,705,127,424** ≈ 6.71B |

### Training-state footprint (lower bound; excludes activations/scratch)

Bytes per parameter: fp16 weights 2 + fp16 grads 2 + fp32 master 4 + Adam m,v
2×4 = 8 → **16 B/param**:

- weights: `6,705,127,424 * 2 = 13,410,254,848 B` (13.41 GB / 12.49 GiB)
- grads: `13,410,254,848 B` (13.41 GB)
- master fp32: `26,820,509,696 B` (26.82 GB)
- Adam m+v: `53,641,019,392 B` (53.64 GB)
- **total: `107,282,038,784 B` = 107.28 GB decimal = 99.91 GiB**

Versus an **illustrative 80 GB decimal budget** (80,000,000,000 B; arithmetic
only, not a hardware claim): exceeds by `27,282,038,784 B` = 27.28 GB,
utilization `1.341×` — with zero room for activations or score buffers.
SGD with no master weights and no optimizer state is 4 B/param:
`26,820,509,696 B` (26.82 GB); SGD+momentum with fp32 velocity is 8 B/param
(53.64 GB); Adam without master weights is 12 B/param (80.46 GB). int4 weights
are counted as 0.5 B/param with **no** scale/zero/group metadata (lower bound,
and an odd element count rounds up to a whole byte).

### KV cache (per sequence / batch)

`bytes = 2 (K,V) * nLayers * batch * nKvHeads * headDim * seqLen * bytesPerElement`.

Per token (batch 1, fp16): `2 * 32 * 32 * 128 * 2 = 524,288 B = 512 KiB`.

| Config | Arithmetic | Bytes | Units |
|---|---|---:|---|
| batch 1, seq 4096, full heads | `524288 * 4096` | 2,147,483,648 | 2.147 GB / **2.00 GiB** |
| batch 8, seq 4096, full heads | `8 * 2 GiB` | 17,179,869,184 | 17.18 GB / **16.00 GiB** |
| GQA `nKvHeads = 8`, batch 1 | `2 GiB / 4` | 536,870,912 | 0.537 GB / **0.50 GiB** |
| GQA `nKvHeads = 8`, batch 8 | `4 * 0.5 GiB` | 4,294,967,296 | 4.29 GB / **4.00 GiB** |

GQA/MQA cuts KV memory in proportion to `nHeads/nKvHeads` (here 4×), without
changing Q or the attention-score matrix.

### Materialized attention scores (one layer)

`bytes = batch * nHeads * seqLen^2 * bytesPerElement`:

- batch 1, seq 4096, 32 heads, fp16: `32 * 4096^2 * 2 = 1,073,741,824 B` = **1.00 GiB**
  (1.07 GB) per layer.
- batch 8: `8 * 1 GiB = 8,589,934,592 B` = **8.00 GiB** per layer.
- Doubling context quadruples this; flash/chunked attention avoids materializing
  the full `T × T` matrix, which is why this number is tracked separately from
  KV cache.

All units: decimal GB = `1e9` bytes, GiB = `2^30` bytes. These formulas are
exact and asserted in `tests/memory.test.mjs`; they are **not** measurements of
any GPU, allocator, or serving stack.

---

## 6. Byte-level BPE tokenizer known answers

Corpus (synthetic, counts 2 each): `low`, `lower`, `lowest`, `new`, `newer`,
`newest`. Ids: bytes `0–255`; `BOS = 256`, `EOS = 257`; merges from `258`.
Pair counts are weighted by word count; ties choose the pair with the smallest
first token id, then smallest second id. Raw byte ids (0–255) are smaller than
every merge id (258+), so raw-pair ties beat merged-pair ties. `minFrequency = 2`.

Merge sequence (12 merges):

| # | Pair (ids) | Count | New id | Bytes | Why this pair |
|---:|---|---:|---:|---|---|
| 0 | (119,101) `w e` | 8 | 258 | `we` | highest count (`lower,lowest,newer,newest` ×2) |
| 1 | (108,111) `l o` | 6 | 259 | `lo` | tie at 6 with `n e`; 108 < 110 |
| 2 | (110,101) `n e` | 6 | 260 | `ne` | remaining 6-count pair |
| 3 | (115,116) `s t` | 4 | 261 | `st` | five-way tie at 4; raw 115 < 258 so `st` beats `we+r` |
| 4 | (258,114) `we r` | 4 | 262 | `wer` | smallest first id 258, then 114 < 261 |
| 5 | (258,261) `we st` | 4 | 263 | `west` | 258,261 beats (259,258) and (260,258) |
| 6 | (259,119) `lo w` | 2 | 264 | `low` | tie at 2; 259 wins first; 119 < 258 < 262 |
| 7 | (259,262) `lo wer` | 2 | 265 | `lower` | 259,262 |
| 8 | (259,263) `lo west` | 2 | 266 | `lowest` | 259,263 |
| 9 | (260,119) `ne w` | 2 | 267 | `new` | 260,119 |
| 10 | (260,262) `ne wer` | 2 | 268 | `newer` | 260,262 |
| 11 | (260,263) `ne west` | 2 | 269 | `newest` | 260,263 |

`vocabSize = 258 + 12 = 270`. Encodings (merge ranks applied in order,
non-overlapping, left-to-right):

| Text | Token ids | Derivation |
|---|---|---|
| `low` | `[264]` | `lo`→`low` |
| `lower` | `265`, `[265]` | `lo`+`wer`→`lower` |
| `lowest` | `[266]` | `lo`+`west`→`lowest` |
| `new` / `newer` / `newest` | `[267]` / `[268]` / `[269]` | `ne`+`w` / `wer` / `west` |
| `lowers` | `[265, 115]` | `l,o,w,e,r,s` → `we` → `lo` → `lo,wer,s` → `lower,s` |
| `low lower` | `[264, 32, 265]` | space is raw byte 32 |
| six-word corpus sentence | `[264,32,265,32,266,32,267,32,268,32,269]` | 11 tokens for 6 words (12 words' worth incl. spaces) |

Order matters: applying the 12 merges in reverse order to `lowers` yields
`[259, 258, 114, 115]` (`lo, we, r, s`), not `[265, 115]`; the learned rank order
is part of the tokenizer. Unknown words fall back to raw bytes (`zebra` →
`[122,101,98,114,97]`); a byte-level tokenizer can encode any valid UTF-8.

UTF-8 decoding edge cases (`decodeTokens` treats byte ids as bytes, specials as
non-text):

| Byte sequence | Non-fatal | `fatal: true` |
|---|---|---|
| `[0xE2, 0x82]` (truncated `€`) | `"\uFFFD"` | throws |
| `[0xC0, 0xAF]` (overlong `/`) | `"\uFFFD\uFFFD"` | throws |
| `[0xFF]` (invalid byte) | `"\uFFFD"` | throws |
| `[0xF0, 0x9F, 0x9A, 0x80]` | `"🚀"` | `"🚀"` |
| `[0x41, 0xE2, 0x82, 0xAC]` | `"A€"` | `"A€"` |

Valid strings round-trip exactly: 13 fixture strings (empty, whitespace runs,
`héllo`, combining `e\u0301`, CJK, emoji, newline/tab, NUL, punctuation,
`naïve café`, …) all return identical text. Specials: `encode('low',
{addBos, addEos}) = [256, 264, 257]`; `decodeTokens` skips them by default
(`"low"`) and raises with `special: 'error'`.

---

## 7. Decoding strategies known answers

Logits → (temperature-scaled) softmax → optional topK → optional topP →
renormalize → one seeded rng draw walked in ascending token-id order.

- **Greedy:** argmax, ties → smallest token id. `[0.2, 0.9, 0.9, 0.1]` → id 1.
  `[0.8, -Inf, 0.8]` → id 0. Greedy ignores temperature/topK/topP/rng.
- **topK, logits `[1,2,3,4]`:** probabilities `[0.0321, 0.0871, 0.2369, 0.6439]`
  (all four: `e^1..e^4 / sum`). `topK = 2` keeps ids 3 and 2. Renormalized:
  id 2 `= e^3/(e^3+e^4) = 1/(1+e) = 0.268941421370`;
  id 3 `= e/(1+e) = 0.731058578630`. Seed 11 gives `u = 0.511587048648`:
  ascending ids `[2, 3]`, cumulative after id 2 is `0.26894 < u`, so the draw
  lands on **id 3**.
- **topP, logits `[2,1,0]`:** probs for ids `[0,1,2]` are
  `[0.665240955775, 0.244728471055, 0.090030573170]` (note: index 0 has the
  largest logit). `topP = 0.8`: include id 0 (`0.6652 < 0.8`), include id 1
  (`0.6652+0.2447 = 0.9100 ≥ 0.8`), stop; kept `{0,1}` renormalized:
  id 0 `= 0.665241/0.909969 = 0.731058578630`, id 1 `= 0.268941421370` (same
  ratio as the topK case because the dropped id 2 carried the remaining 0.09).
  Seed 13 gives `u = 0.566322649363 < 0.731058...` → **id 0**.
  `topP = 0.6`: only id 0 (cumulative 0.6652 already ≥ 0.6) → kept `{0}` with
  probability 1 → any draw picks id 0.
  `topP = 1`: no filtering (all finite tokens kept). `topP = 0.5` with `[0,0]`:
  id 0 alone reaches 0.5 → kept `{0}`, prob 1.
- **Temperature, logits `[0,2,0]`:** T=1 → probs `[1, e^2, 1]/(2+e^2)` → id 1
  `= e^2/(2+e^2) = 0.787`; T=0.5 → logits `[0,4,0]` → id 1 `= e^4/(2+e^4)
  = 0.964663155972`; T=2 → logits `[0,1,0]` → id 1 `= e/(2+e) = 0.576116884766`.
  Lower temperature sharpens; higher flattens. Seed 17 gives `u = 0.677150296047`
  in all three, so the chosen id stays 1 while its probability changes.
- **Sampling walk (ascending id):** kept ids `[2,3]` with `[0.26894, 0.73106]`;
  `u < 0.26894` → id 2; otherwise id 3. For three uniform tokens, `u=0` → id 0,
  `u=0.3334` → id 1, `u=0.6668` → id 2; `u = 1/3` exactly belongs to id 1
  (`u < cumulative` is strict).
- **Tie behavior:** topK tie at the boundary keeps smaller ids
  (`[0,0,0], topK=2` → ids 0,1); topP tie starts from smaller ids; greedy ties
  pick the smallest id. A missing `rng`, `rng` outside `[0,1)`, temperature ≤ 0
  or non-finite, `topK < 1`, `topP ∉ (0,1]`, or logit overflow after
  temperature scaling all raise.

---

## 8. Broken-implementation diagnosis cheat sheet

| Defect (`src/broken.mjs`) | Bug | Reproducible symptom | Correct counterpart |
|---|---|---|---|
| `naiveSoftmax` | `exp(z)` without max shift | `[1000,1001]` / `[-1000,-1001]` → `[NaN,NaN]`; all `-Inf` → NaNs instead of raising | `softmax` |
| `nonCausalAttention` | no causal mask; every query sees every key | query row 0 output/weights change when future K/V are perturbed; `q=[1], k=[1,1], v=[0,10]` → `5` instead of `0` | `causalAttention` |
| `brokenGradients` | omits `1/N` in `dlogits` | analytic = `N ×` numerical on an N-sample batch (N=4: +0.75 relative error, `passed=false`); N=1 masks the bug | `mlpGradients` |
| `brokenAdamStep` | uses `m/sqrt(v)` without bias correction | step 1 move ≈ `3.162 × lr × sign(g)` (0.316 vs 0.100) and lands at ~0.684 vs 0.900; error compounds at step 2 | `adamStep` |
| `naiveDecodeUtf8` | `String.fromCharCode` on UTF-8 bytes (Latin-1) | `[195,169]` → `"Ã©"` not `"é"`; 4-byte emoji → four Latin-1 chars; ASCII-only tests pass | `decodeUtf8` / `decodeTokens` |

`tests/broken.test.mjs` asserts both the wrong behavior and the correct
counterpart, and verifies the report uses only correct reference outputs
(`report.gradient.brokenGradient.passed === false`,
`report.brokenDiagnosis.probe.*` are diagnostics). Broken functions must never
be imported by reference/report code or cited as results.
