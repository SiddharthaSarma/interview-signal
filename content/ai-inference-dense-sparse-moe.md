# Dense, Sparse and MoE Serving

Every large-language-model forward pass multiplies token vectors by trained weights. A **dense** model uses all its weights for every token; **pruned or sparse** models and **Mixture-of-Experts** (MoE) models do less work by removing weights or selecting part of the network. That selection can save compute, but it changes memory residency, routing, communication, and tail latency. This chapter separates what sparsity changes at inference from what only matters in training, then compares dense, sparse, and MoE serving on one ledger: what must stay resident versus what each token computes.

It extends the request-to-token view from [Life of an LLM Call](ai-inference-life-of-a-call.md) and the cost accounting in [Napkin Math](ai-inference-napkin-math.md), and it assumes the attention and KV-cache background from [LLM Fundamentals](ai-llm-fundamentals.md) and [KV Cache Management](ai-inference-kv-cache.md). For adjacent layers, pair it with [Kernel Engineering and Quantization](ai-inference-kernels-quantization.md) on grouped GEMMs and numeric formats, [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md) on batching and prefill/decode mixing, and [Distributed Inference and Parallelism](ai-inference-distributed.md) for the wider parallel-strategy picture; the [staff inference guide](ai-staff-llm-inference.md) adds interview-style drills. The [AI Inference Infra Overview](ai-inference-overview.md) gives the chapter map and suggested reading paths.

## Table of Contents

1. [Three ways to be cheaper than dense](#three-ways-to-be-cheaper-than-dense)
2. [Pruned and sparse models at serving time](#pruned-and-sparse-models-at-serving-time)
3. [Mixture of Experts from first principles](#mixture-of-experts-from-first-principles)
4. [Routing capacity and load balancing](#routing-capacity-and-load-balancing)
5. [Grouped GEMM shared experts and fine-grained experts](#grouped-gemm-shared-experts-and-fine-grained-experts)
6. [Expert parallelism and the all-to-all](#expert-parallelism-and-the-all-to-all)
7. [Prefill and decode behave differently](#prefill-and-decode-behave-differently)
8. [Worked example 70B dense versus a 400B-class MoE](#worked-example-70b-dense-versus-a-400b-class-moe)
9. [Dense versus MoE quality and total cost of ownership](#dense-versus-moe-quality-and-total-cost-of-ownership)
10. [Benchmark guardrails](#benchmark-guardrails)
11. [Failure modes and anti-patterns](#failure-modes-and-anti-patterns)
12. [Lab and diagnostic checklist](#lab-and-diagnostic-checklist)
13. [Practice questions](#practice-questions)
14. [Optional appendix: Serving-framework support (snapshot checked 24 December 2026)](#optional-appendix-serving-framework-support-snapshot-checked-24-december-2026)
15. [Sources and further reading](#sources-and-further-reading)

---

## Three ways to be cheaper than dense

Every MoE mistake starts with mixing two ledgers. **Capacity** is what must be resident: total parameters, KV cache, workspace, and communication buffers. **Per-token work** is the FLOPs and bytes moved per token, set by weights and state actually touched. Active parameters speak to work; total parameters to capacity ([Napkin Math](ai-inference-napkin-math.md) builds the general accounting).

| Family | What changes | Active versus total | Serving consequence | Main risk |
|---|---|---|---|---|
| **Dense** | All parameters used per token; attention may use windows or hybrids | Active ≈ total | Predictable kernels; memory and compute scale together | Cost at scale |
| **Pruned or structured sparse** | Weights, channels, heads, or layers zeroed or removed | Structural pruning shrinks both; unstructured zeros shrink neither unless compressed | Speedup only if shapes or sparse kernels exploit the pattern | Quality loss; kernels may multiply zeros anyway |
| **Sparse attention or sparse FFN** | Fixed or learned patterns skip attention blocks or FFN units | Active compute below full model; weights may stay resident | Can cut attention FLOPs and KV reads; memory saved only if skipped state is dropped | Kernel support; recall or quality loss |
| **Mixture of Experts** | A learned router sends each token to a few expert FFNs per layer | Active ≪ total; all experts usually resident | Active FLOPs fall; weight memory, routing, all-to-all grow | Imbalance, communication, low-batch underutilization |

"MoE is sparse" means sparse **activation**, not storage: every expert still occupies HBM and may be chosen by the next token. Pruned sparsity is the opposite — fixed zeros or removed weights in every token's path — and sparse attention sits between. Keeping these straight avoids the claim that an MoE "only needs" its active parameters in memory.

## Pruned and sparse models at serving time

**Pruning** removes capacity permanently. Unstructured pruning zeroes individual weights but keeps matrix shapes; dense hardware still multiplies the zeros, so it typically saves neither compute nor memory unless the engine stores compressed weights and the kernel skips them. **Structured pruning** removes whole heads, FFN channels, layers, or blocks; the surviving matrices are smaller and dense, so standard kernels apply directly, and weights, FLOPs, and — when heads or layers go — KV cache shrink. The bill is retraining or careful selection plus quality risk on reasoning, code, and long context. **Semi-structured sparsity**, such as 2:4, needs a matching checkpoint pattern, hardware support, and kernels that choose the sparse path. A sparsity percentage is not evidence your stack runs faster: verify which kernels execute, whether the engine densifies weights on load, and whether hidden sizes align with efficient tiles.

**Sparse attention and sparse FFN** models keep roughly the same parameter count but skip computation. Sliding-window local attention bounds lookback; hybrids interleave local and global layers; block-sparse or learned sparse attention attends to a subset of blocks; sparse FFNs activate a subset of neurons. Ask which resource the pattern reduces:

| Pattern | What is skipped | KV capacity saved? | Compute or KV bandwidth saved? | Kernels needed |
|---|---|---|---|---|
| Sliding-window layers, including hybrids | Attention beyond a fixed lookback on local layers | Yes for local layers if old KV is dropped; partial for hybrids | Yes, per local layer | Windowed attention; bounded cache |
| Block or token sparse attention | Unselected blocks or tokens | Only if skipped KV is needed by no query and can be evicted | Yes for skipped blocks | Sparse attention; compatible KV layout |
| Sparse FFN, non-MoE | Inactive neurons or weights | No unless weights are pruned away | Compute only, if kernels exploit the mask | Sparse or structured kernels |
| MoE FFN | Non-selected experts | No; experts stay resident | Compute; weight reads only for selected experts at low batch | Router, grouped GEMM, dispatch and combine |

Sparse attention saves KV memory only when skipped state can be discarded; if another query or a global layer needs those keys and values, the bytes stay in HBM. It also trades exact access to distant tokens, so evaluate copying, retrieval, and long-document reasoning at production lengths. [Kernel Engineering and Quantization](ai-inference-kernels-quantization.md) covers kernel and precision support; [KV Cache Management](ai-inference-kv-cache.md) covers patterns, layout, eviction, and long context.

## Mixture of Experts from first principles

A dense Transformer uses one feed-forward network (FFN) per token. An MoE layer replaces it with **E expert FFNs** — often narrower SwiGLU-style MLPs — plus a **router**. For each token at each MoE layer, the router scores experts and selects the top *k*; selected experts process the token, and a gate-weighted sum combines outputs. Many designs add **shared experts** that process every token and are summed unconditionally. Attention, embeddings, normalization, router, and shared experts stay dense, so an active count includes more than routed experts.

```mermaid
flowchart LR
    A["Token hidden states at a MoE layer"] --> B["Router scores E experts, selects top-k"]
    B --> C["Dispatch: permute tokens by expert owner"]
    C --> D["Grouped GEMMs on each expert's token batch"]
    D --> E["Combine: weight expert outputs by gate scores"]
    E --> F["Sum with shared-expert output, add residual"]
```

If routed experts hold most parameters and a token activates *k* of *E* per layer, the active routed fraction is roughly *k/E*; always-on attention, embeddings, and shared experts add to active count, while the other *E − k* experts add to storage.

| Model | Total | Active per token | Routing per MoE layer | Notes from the paper |
|---|---|---|---|---|
| **Mixtral 8x7B** | ~47B | ~13B | 8 FFN experts, top-2 | Experts replace the layer FFN; attention shared. Not 56B: each expert is not a full 7B model |
| **DeepSeek-V3** | 671B | 37B | 256 routed + 1 shared; 8 routed active | 61 layers, first 3 dense FFN; expert intermediate 2048; at most 4 nodes per token; no token dropping |
| **DeepSeekMoE (study)** | up to 145B | varies | Fine-grained: *mN* experts, activate *mK*, plus *K_s* shared | Tests specialization via finer segmentation and shared-expert isolation |

Sanity check on Mixtral, ignoring router, biases, and embeddings: hidden 4096, intermediate 14336, three matrices per SwiGLU-like expert → about 176M parameters per expert; 8 experts × 32 layers ≈ 45.1B expert-FFN parameters total, top-2 × 32 layers ≈ 11.3B active; attention, embedding, and router bring the paper's roughly 47B and 13B. The [lab](#lab-and-diagnostic-checklist) recomputes this. **Total parameters set residency; active parameters set per-token weight math.**

## Routing capacity and load balancing

Routing is learned and dynamic: each token's hidden state is scored, the top-*k* experts are selected, and gate weights scale their outputs. Training-time balance differs from serving. Switch Transformers used top-1 routing with fixed expert capacity `(tokens per batch / experts) × capacity_factor`: when routing skews, overflow tokens are skipped by that layer (the residual still carries them); larger capacity factors cut drops but waste compute, and an auxiliary load-balancing loss discouraged collapse. Mixtral uses top-2 among eight experts per layer. DeepSeek-V3 instead adds a per-expert bias only to the scores used for top-*k* selection — gate weights still come from the original affinity — and tunes it during training; a small sequence-wise balance loss guards against extreme imbalance within one sequence, tokens are limited to at most four nodes, and no tokens are dropped in training or inference. Learn which rules apply to your checkpoint.

At serving time the learned router and bias are fixed; balance losses are not running. Skew comes from traffic and batches: domain-specialized prompts (code, math, legal, multilingual) favor different experts, shared prefixes or retrieved documents pull batches toward particular experts, and few tokens per batch raise variance. A hot expert's GPU becomes the straggler; with fixed capacity it may also drop tokens. Tail latency is harder to control than average throughput.

Engines respond with **expert-parallel load balancers (EPLB) and redundant experts**. vLLM's documentation as of 24 December 2026 describes an EPLB that collects load statistics every forward pass and periodically rebalances experts, with redundant replicas supported. SGLang's docs describe integrating DeepSeek's EPLB: it analyzes activation statistics and places or replicates experts to reduce GPU-utilization variance, recommending larger batches and periodic rebalancing (their example cites every 1000 requests). DeepSeek-V3 reports duplicating high-load experts and adjusting periodically: 32 redundant experts for prefill, and at decode 64 of 320 GPUs host redundant and shared experts. DeepEP exposes primitives for dynamic redundant experts. These cost replica memory, weight movement, and routing state.

Instrument per layer: tokens per expert, max/mean, coefficient of variation, zero-token experts, dropped tokens where applicable, and straggler time. Watch workload drift; EPLB fixes placement, not a systematically skewed router, and ad-hoc routing changes alter outputs. See [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md).

## Grouped GEMM shared experts and fine-grained experts

After routing, each expert multiplies its assigned tokens by its own weights. Token counts per expert vary by step and layer — dozens, hundreds, or zero. One small GEMM per expert wastes launch time and occupancy; padding every expert to fixed capacity computes zeros and inflates memory. **Grouped GEMM** kernels batch expert matrix multiplies into a few launches with variable-sized token groups: gather tokens by expert, run grouped multiplies on contiguous per-expert segments, then scatter or combine results. Prefill often uses a **contiguous packed layout**; decode uses a padded **masked layout** mapping each token to its top-*k* expert slots. SGLang's expert-parallelism docs as of 24 December 2026 list runner backends such as Triton, DeepGEMM (contiguous for prefill, masked for decode), CUTLASS, and FlashInfer with TensorRT-LLM. Kernel choice matters as much as model choice ([Kernel Engineering and Quantization](ai-inference-kernels-quantization.md)).

**Shared experts** are always-active FFNs. DeepSeekMoE isolates them to absorb common knowledge and reduce redundancy among routed experts; DeepSeek-V3 uses one shared expert per MoE layer beside 256 routed experts. They consume resident HBM and always-on FLOPs, run as ordinary dense GEMMs, and can sometimes overlap with routed-expert communication: SGLang's docs describe overlapping shared experts with DeepEP's combine operation.

**Fine-grained experts** split capacity into more, smaller experts and activate more per token. DeepSeekMoE segments into *mN* experts, activates *mK*, and isolates *K_s* shared experts; DeepSeek-V3's 256 routed experts with 2048-wide intermediates and top-8 is a large example. Finer granularity allows more flexible combinations and spreads load across more buckets, at the cost of a larger routing table, more dispatch boundaries, more small GEMMs at low batch, and node-aware routing. Coarse experts such as Mixtral's eight large FFNs are simpler to dispatch but give fewer, larger expert batches; granularity is a joint quality-and-systems decision.

## Expert parallelism and the all-to-all

Large MoE weights often exceed one GPU, and routing sends different tokens to different experts. **Expert parallelism (EP)** places different experts on different GPUs; attention and embeddings are handled by tensor, data, or sequence/context parallelism ([Distributed Inference and Parallelism](ai-inference-distributed.md) covers the full treatment).

In an EP MoE layer, a token's hidden state is computed on its owning rank, but its experts may live elsewhere. **Dispatch all-to-all** sends token vectors plus routing metadata or gate weights to expert-owning ranks; each rank runs grouped GEMMs for local experts. **Combine all-to-all** returns expert outputs with gate weights, summed with shared-expert output and the residual. Two all-to-all exchanges per MoE layer, plus attention collectives, are EP's defining cost.

```mermaid
sequenceDiagram
    participant R as Token-owning ranks
    participant E as Expert-owning ranks
    R->>E: Dispatch all-to-all with token vectors and gate weights
    E->>E: Grouped GEMMs on each expert's assigned tokens
    E->>R: Combine all-to-all with expert outputs and gate weights
    R->>R: Sum routed and shared outputs, add residual, next layer
```

**Traffic, illustratively.** A DeepSeek-V3-style layer (hidden 7168, top-8 routed experts, BF16 payload) moves `8 × 7168 × 2 bytes = 112 KiB` per token per layer, before metadata, padding, shared, or attention traffic. Across 58 MoE layers (61 minus the first three dense FFNs), an 8K-token prefill dispatches about 0.94 GB per layer one way — roughly 54 GB each way for dispatch and combine, order 109 GB per batch. With 128 token-rows per decode step, dispatch is about 14 MB per layer one way, or roughly 1.7 GB per step across 58 layers both ways. These are illustrative payload floors; FP8 dispatch shrinks bytes. Traffic scales with tokens, top-*k*, hidden size, and layers: prefill is volume-heavy; single-stream decode is latency-heavy because every layer pays two exchanges and synchronization.

**Wide EP** spreads experts across GPUs and nodes, fitting all experts, giving each more tokens as concurrency rises, and raising aggregate HBM bandwidth. DeepSeek-V3's paper describes its deployment: prefill uses 32-way EP with 32 redundant experts (each GPU holds its original 8 experts plus one redundant), overlapping communication with computation; decode uses 40 nodes and 320 GPUs with EP320, one expert per GPU, 64 GPUs hosting redundant and shared experts, attention at TP4 with sequence parallelism and DP80, and point-to-point InfiniBand dispatch and combine using IBGDA. This is a paper-specific configuration, not a requirement for every MoE; it shows EP becoming a cluster-networking problem. DeepEP, DeepSeek's open-source library for this layer, describes, as of 24 December 2026, high-throughput and low-latency all-to-all kernels for dispatch and combine, FP8 dispatch, NVLink exchange for redundant experts, and event hooks for communication–computation overlap. SGLang's docs describe DeepEP and Mooncake normal mode for prefill throughput and low-latency mode for decode latency and CUDA Graph compatibility, with automatic switching.

Wide EP is not automatically faster. Cross-node hops are slower than NVLink, failure and straggler domains grow, and elastic scaling is coarse because expert groups move together. Small EP inside one NVLink domain keeps exchanges fast but may not fit total weights or give experts enough tokens. When experts do not fit in HBM, some engines page or offload expert weights from host memory; every routing miss becomes a host-to-device copy on the decode step — a capacity workaround, not a speedup. Match EP size to weight footprint, concurrency, and fabric; test hot-expert batches, not only uniform routing.

## Prefill and decode behave differently

MoE changes prefill and decode in opposite directions. Prefill processes many tokens together, so each layer routes hundreds or thousands of tokens; decode processes one new token per active sequence, so each layer routes only as many tokens as there are concurrent decodes.

| Aspect | Prefill | Decode |
|---|---|---|
| Tokens routed per layer per step | Many per sequence; chunked or whole prompt | One per active sequence |
| Typical binding resource | Active FLOPs, attention compute, dispatch and combine bandwidth | Weight-read bandwidth for touched experts, KV reads, all-to-all latency, small-GEMM efficiency |
| Routing balance | Many routes smooth toward expected load | Few routes expose variance and hot experts |
| GEMM shape | Large expert batches; packed contiguous grouped GEMM | Tiny per-expert batches; masked or latency-optimized kernels |
| Reported strategy | EP with attention parallelism, overlap, redundant experts; DeepSeek-V3 reports EP32 | Wide EP, low-latency all-to-all, CUDA Graphs, overlap; DeepSeek-V3 reports EP320 |

**Prefill is compute-bound** for long prompts, so lower active FLOPs win when grouped GEMMs run efficiently. Many tokens per expert make expert GEMMs sizable, and overlap plus redundant hot experts hide all-to-all volume. Returns diminish because attention grows quadratically with prompt length and dispatch volume grows with every token and layer.

**Decode is latency- and memory-bound.** At small batch each token reads only selected experts, always-on weights, and KV; as concurrency rises, the union of experts touched per layer approaches all experts, so weight bytes streamed per step approach the **total** weight size even though each token computes only active FLOPs. DeepSeek-V3's report notes that decode batch per expert is usually within 256 tokens, with memory access rather than computation the bottleneck, and overlaps attention of one micro-batch with dispatch, expert compute, and combine of another. Small per-expert batches lower GEMM efficiency, and every layer pays communication latency regardless of batch; active parameters alone therefore predict decode throughput poorly. Speculative decoding can feed several tokens per verification step into routing but adds draft and verification costs ([Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md)).

## Worked example 70B dense versus a 400B-class MoE

**Assumptions (illustrative; not measurements or a product recommendation):** Model A is dense, 70B active, BF16 weights `70B × 2 = 140 GB`, weight math ≈ `2 × 70B = 140 GFLOPs/token`. Model B is a 400B-class MoE, 400B total and 40B active per token (10:1), BF16 weights 800 GB, weight math ≈ `2 × 40B = 80 GFLOPs/token`; active includes always-on attention, router, and shared experts. Attention FLOPs, KV reads, routing, communication, padding, and imbalance are excluded from both. Hardware: H100 SXM 80 GB GPUs at about 3.35 TB/s and 0.99 PFLOP/s dense BF16 peak each; $3 per GPU-hour is an illustrative placeholder, not a price quote. A runs on 4 GPUs (TP4, 320 GB HBM); B on 16 GPUs (EP16, 1,280 GB) so 800 GB fits with KV and workspace headroom. Compute costs assume 45% of peak for both, keeping the comparison clean.

**Memory residency — total parameters govern.** 140 GB versus 800 GB: the MoE is **5.7× larger**. Raw weight bytes require at least 2 GPUs for dense and 10 for the MoE; the deployments above use 4 and 16 after headroom. The MoE's 40B active count does not shrink this. FP8 weights roughly halve both figures, with separate accuracy and kernel questions; expert offload changes location, not total.

**Active compute — active parameters govern.** Per token the MoE does `80/140 ≈ 0.57×` the dense weight FLOPs. Prefill is compute-bound, so that becomes GPU-seconds and cost. An 8K-token prefill costs `8,192 × 140 GFLOPs ≈ 1.15 PFLOP` dense and `8,192 × 80 GFLOPs ≈ 0.66 PFLOP` for the MoE. At 45% of peak: dense takes `1.15 PFLOP / (4 × 0.99 PFLOP/s × 0.45) ≈ 0.64 s`, or 2.57 GPU-seconds — **$0.00215** per 8K prefill and **$0.262 per 1M prefill tokens**; the MoE takes about **0.092 s**, 1.47 GPU-seconds — **$0.00123** per 8K prefill and **$0.150 per 1M prefill tokens**. Compute-only, the MoE is about 43% cheaper per prefill token and about 7× lower latency because 16 GPUs provide more aggregate FLOPs while each token does less work. Equal efficiency is an assumption; communication, imbalance, and small GEMMs can lower MoE utilization, which benchmarking must measure.

**Decode — weight bandwidth and batch change the answer.** Dense reads its 140 GB across four GPUs each step: a bandwidth floor of `140 GB / (4 × 3.35 TB/s) ≈ 10.45 ms` per step, one token per active sequence. Its compute per step is `B × 140 GFLOPs / (4 × 0.99 PFLOP/s) = B × 0.03535 ms`, so it turns compute-bound near **296 tokens per step**, and per-GPU throughput caps at `0.99 PFLOP/s / 140 GFLOPs ≈ 7,071 tokens/s`.

For the MoE at batches of a few hundred tokens, 256 routed experts and top-8 mean the union touched per layer is nearly all 256: at `B = 256`, expected touched is `256 × (1 − (1 − 8/256)^256) ≈ 256`. Each GPU streams roughly its full 50 GB shard each step: `800 GB / (16 × 3.35 TB/s) ≈ 14.93 ms`. Compute per step is `B × 80 GFLOPs / (16 × 0.99 PFLOP/s) = B × 0.00505 ms`, so its ridge batch is about **2,955 tokens per step**, ten times higher.

| Batch B: tokens decoded per step | Dense ms per step | MoE ms per step | Dense tokens/s per GPU | MoE tokens/s per GPU | MoE ÷ dense per-GPU throughput |
|---:|---:|---:|---:|---:|---:|
| 256 | 10.45 | 14.93 | 6,126 | 1,072 | 0.18 |
| 512 | 18.10 | 14.93 | 7,071 | 2,144 | 0.30 |
| 1,024 | 36.20 | 14.93 | 7,071 | 4,288 | 0.61 |
| 2,048 | 72.40 | 14.93 | 7,071 | 8,576 | 1.21 |
| 4,096 | 144.81 | 20.69 | 7,071 | 12,375 | 1.75 |

Read this as a regime map, not a product forecast. At 256 tokens per step, dense is bandwidth-bound at 10.45 ms while the MoE streams 800 GB in 14.93 ms: MoE per-GPU throughput is just 18% of dense. Dense hits its compute roof near 296 and stops improving per GPU; MoE stays bandwidth-bound to about 2,955, overtaking dense per GPU only around **1,700 tokens per step** in this idealized model and reaching the 1.75× active-FLOPs advantage once compute-bound. This is an equal-GPU comparison: 16 dense GPUs could run four replicas and deliver 7,071 tokens/s per GPU to four times the batches.

Below a few hundred tokens per step the "all experts read" premise weakens — a token reads only selected experts, so traffic can be under 800 GB — but per-expert GEMMs are tiny and every layer pays all-to-all latency, so bandwidth-floor arithmetic at B = 1 overstates real MoE speed. Real workloads add KV reads (long context shifts traffic toward KV; MoE designs such as MLA can have very different KV footprints; see [KV Cache Management](ai-inference-kv-cache.md)), imbalance, and communication. The robust conclusion: **MoE is a compute-efficiency play that pays at high utilization and in prefill-heavy work; at modest interactive batch, larger resident weights, extra GPUs, and per-layer communication can make it slower and costlier per GPU than a dense model of similar quality.**

## Dense versus MoE quality and total cost of ownership

Quality comes first. Compare candidates at equal measured task quality, not equal parameter count. Mixtral's authors report the 47B-total, 13B-active model matches or outperforms Llama 2 70B and GPT-3.5 on their evaluated benchmarks; DeepSeek-V3's report presents its 671B-total, 37B-active model as comparable to leading closed models on its suite. These are the papers' setups, not guarantees for your data; a well-trained MoE can reach given quality with fewer active FLOPs per token, which matters for compute-bound serving at scale.

TCO is `(GPU count × $ per GPU-hour) ÷ quality-qualified goodput`, plus memory, interconnect, and operations. Aggregate tokens/s at maximum batch is not goodput unless requests meet SLOs and outputs pass quality checks. Split prefill and decode costs at equal quality, precision, and hardware.

| Cost or constraint | Dense 70B BF16 | 400B-class MoE, 40B active | Pruned or structured sparse |
|---|---|---|---|
| Resident weights | 140 GB | 800 GB | Below base model by removal ratio |
| Active weight math | 140 GFLOPs/token | 80 GFLOPs/token | Lower only if shapes shrink or sparse kernels run |
| Minimum GPUs for weights | 2; 4 with headroom in example | 10; 16 with headroom in example | Fewer than base if physically smaller |
| Extra communication | TP collectives for sharded layers | EP all-to-all every MoE layer, plus attention collectives | None beyond dense plan |
| Tends to win | Low-to-medium batch, strict tail latency, tight memory, simple ops | Prefill-heavy or high-concurrency compute-bound traffic with memory and fast fabric | Where a smaller dense-equivalent model preserves quality |

The hidden term is **utilization**. A 16-GPU EP deployment earns its compute advantage only with enough traffic and batch per expert to approach compute-bound operation; idle wide-EP HBM is expensive. Dense models replicate in small units, while wide-EP groups scale coarsely and share failure domains. Bursty traffic, cold start, tail overprovisioning, quantization and kernel support, debugging difficulty, and on-call expertise belong in the decision. [Optimization Playbook](ai-inference-optimization.md) and [Production System Design and Incidents](ai-inference-system-design.md) give decision frameworks; the latter's MoE case applies this lens.

## Benchmark guardrails

A credible comparison fixes model revisions and tokenizers, precision and quantization recipes, engine and kernel versions, hardware and network topology, and input/output length distributions. Then report:

- **Latency and goodput under SLO:** TTFT and TPOT p50, p95, and p99 at target concurrency; SLO-satisfying requests or tasks per second and per GPU; the latency-versus-throughput curve, not one batch point.
- **Time breakdown:** router, dispatch, expert GEMMs, combine, shared experts, attention, KV reads, and host synchronization. Overlap counts only when total time drops.
- **Load evidence:** tokens per expert, max/mean, touched experts, dropped tokens where applicable, straggler distribution, and EPLB behavior on shifted traffic rather than a warm uniform run.
- **Quality and TCO evidence:** domain-slice metrics and long-context behavior; cost per million prefill tokens, per million decode tokens, and per successful task at the same SLO and GPU budget, including dense replicas scaled to the same GPU count and realistic mixes with cache hits and bursts. Silent token drops, different precision, or warm-cache maximum-batch runs make comparisons misleading.

Measure prefill and decode separately or use disaggregation to isolate them, then validate the combined path on a realistic trace. [Observability and Profiling](ai-inference-observability-profiling.md) covers attribution tools; [Engine Surgery](ai-inference-engine-surgery.md) covers engine instrumentation.

## Failure modes and anti-patterns

- **Sizing memory from active parameters.** "37B active at two bytes is 74 GB" leaves most of a 671B model's weights unaccounted for; total parameters decide residency.
- **Estimating compute from total parameters.** Dividing total FLOPs by peak overstates MoE work, and peak sparse TFLOP/s is not achievable kernel throughput.
- **Assuming training balance guarantees serving balance.** Balance losses and routing biases shape training; traffic mix, batch composition, and fine-tuned domains can still create hot experts and TPOT tails.
- **Misreading token dropping.** Some designs use capacity factors and overflow handling; DeepSeek-V3 per its report drops no tokens at inference. Know your checkpoint and measure the dropped-token counter where one exists.
- **Benchmarking aggregate tokens/s at giant batch.** That is offline throughput, not interactive goodput, and flatters whichever model needs the larger batch to become compute-bound.
- **One small GEMM per expert, or wide EP on a slow fabric.** Without grouped GEMMs and padding-aware layouts GPUs idle; cross-node stragglers can exceed compute savings, and EPLB replicas consume HBM.
- **Treating sparse attention or pruning as automatic speedups.** If kernels compute zeros, engines densify checkpoints, or skipped KV blocks are never evicted, cost stays high while quality may fall.

## Lab and diagnostic checklist

**Lab (illustrative; run on hardware that fits, or simulate the accounting):**

1. **Parameter accounting.** Compute total and active expert parameters for a model you can inspect and compare with the model card. A Mixtral-style estimate, ignoring router, biases, embeddings, and full attention accounting:

```python
# Illustrative SwiGLU-like expert accounting, not a full parameter count
h, intermediate, experts, top_k, layers = 4096, 14336, 8, 2, 32
per_expert = 3 * h * intermediate            # gate, up, and down matrices
print(per_expert / 1e6)                       # 176.16 M parameters per expert
print(experts * per_expert * layers / 1e9)    # 45.10 B in expert FFNs, total
print(top_k * per_expert * layers / 1e9)      # 11.27 B in expert FFNs, active
```

   Remaining attention, embedding, and router weights bring totals toward the paper's roughly 47B total and 13B active; ask which of the 45B non-active parameters still occupy HBM at serving time.

2. **Routing load.** Log expert assignments per layer for a representative prompt mix: tokens per expert, max/mean, coefficient of variation, zero-token experts. Compare with perfect balance, then repeat on another domain. Without a GPU, simulate a skewed router and quantify how one hot expert stretches layer time.

3. **Prefill versus decode curves.** Benchmark prefill latency and decode TPOT and throughput separately as batch or concurrency sweeps upward; plot tokens/s per GPU and p95 TPOT. Identify where each model turns compute-bound, compare with the worked example's ridge estimates, and explain gaps with measured communication and kernel efficiency.

4. **Communication attribution and overlap.** Profile dispatch, expert GEMMs, combine, shared experts, and attention. Where supported, compare overlap on versus off and low-latency versus high-throughput modes for decode. Track per-expert batch sizes and the straggler rank; validate EPLB on shifted traffic, not only warm uniform traces.

**Diagnostic checklist when an MoE underperforms:** confirm weight precision and total HBM per GPU; check per-expert load, max/mean, and dropped tokens; measure dispatch and combine time and host synchronization; confirm grouped-GEMM backend and layout for prefill versus decode; inspect batch per expert and touched experts; check KV headroom per GPU; compare against a dense candidate at equal GPU count, SLO, and quality before blaming the model.

## Practice questions

1. A colleague says a 400B-total, 40B-active MoE should use about half the memory of a 70B dense model. Correct the claim with numbers and state what active and total parameters each govern.
2. Eight 80 GB GPUs must serve an interactive chatbot with about 50 concurrent decodes. Compare BF16 70B dense with BF16 400B/40B MoE on fit, latency risk, and benchmarks; what changes with FP8 weights?
3. A RAG service runs 16K-token prompts at high QPS on a well-utilized EP deployment. Where does the MoE spend time, how does overlap help, and which counters prove it?
4. Aggregate tokens/s look excellent, yet p95 TPOT spikes every few minutes. Distinguish routing skew, network contention, KV pressure, and EPLB side effects in a wide-EP MoE.
5. After domain fine-tuning, expert load skews in production. Why can training-time balancing fail to prevent this, and which serving controls would you try before retraining?
6. A vendor calls a pruned, semi-structured sparse model "2× faster on paper." Design a fair evaluation against the dense baseline, including kernel, memory, quality, and TCO checks.

## Optional appendix: Serving-framework support (snapshot checked 24 December 2026)

**Optional reading.** The engine ecosystem moves quickly; this list is a point-in-time snapshot, not a compatibility guarantee. Verify model, precision, and topology support in the exact version you deploy. As of **24 December 2026**:

- **vLLM** supports expert parallelism, typically alongside data parallelism: expert layers shard across all EP ranks, while attention replicates at TP=1 or shards when TP>1. Its deployment guide describes EP size as `TP × DP`, multi-node deployment with DeepEP, and an Expert Parallel Load Balancer with redundant replicas.
- **SGLang** exposes all-to-all backends (DeepEP, Mooncake, NIXL, MORI, among others), runner backends (Triton, DeepGEMM, CUTLASS, FlashInfer with TensorRT-LLM), DeepEP normal versus low-latency modes, EPLB, shared-expert overlap, and prefill-decode disaggregation.
- **DeepEP** provides high-throughput and low-latency EP dispatch and combine kernels, FP8 dispatch, redundant-expert weight exchange over NVLink, and explicit overlap hooks; its README lists NVIDIA Hopper or newer, NVLink intranode, and RDMA internode as of 24 December 2026.

Other engines such as TensorRT-LLM, TGI, and LMDeploy support MoE to varying degrees. Do not assume a checkpoint with a custom router, shared experts, fine-grained experts, or unusual quantization loads efficiently everywhere; check architecture support, backend selection, multi-node prerequisites, and known limitations.

## Sources and further reading

Sources were checked on 24 December 2026. Paper results reflect their authors' models, hardware, and evaluation setups; reported comparisons and deployment configurations are evidence to reproduce, not universal guarantees; serving docs change by release.

- [Switch Transformers](https://arxiv.org/abs/2101.03961) (Fedus et al.) — top-1 routing, expert capacity and overflow, token dropping, auxiliary load-balancing loss.
- [Mixtral of Experts](https://arxiv.org/abs/2401.04088) (Jiang et al.) — eight FFN experts per layer, top-2 routing, roughly 47B total and 13B active, reported benchmark comparisons.
- [DeepSeekMoE](https://arxiv.org/abs/2401.06066) (Dai et al.) — fine-grained expert segmentation, shared-expert isolation, scaling results.
- [DeepSeek-V3 Technical Report](https://arxiv.org/abs/2412.19437) (DeepSeek-AI) — 671B-total, 37B-active architecture, auxiliary-loss-free balancing, node-limited routing, no token dropping, prefill and decode deployment.
- [SGLang documentation: Expert Parallelism](https://docs.sglang.io/docs/advanced_features/expert_parallelism) — all-to-all and MoE runner backends, DeepEP normal and low-latency modes, grouped GEMM layouts, EPLB, shared-expert overlap.
- [vLLM documentation: Expert Parallel Deployment](https://docs.vllm.ai/en/stable/serving/expert_parallel_deployment/) — EP with DP, DeepEP multi-node deployment, EPLB, redundant experts.
- [DeepEP README](https://github.com/deepseek-ai/DeepEP) — EP dispatch and combine kernels, FP8 dispatch, redundant-expert communication, overlap primitives, hardware requirements.
