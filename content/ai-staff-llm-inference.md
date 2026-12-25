# Staff LLM Inference & Architecture — Interview Guide

A staff-level guide to the architecture choices and serving mechanics behind large language model (LLM) inference. It assumes the [LLM Fundamentals](ai-llm-fundamentals.md) and [Deep Learning](ai-deep-learning.md) material is already comfortable knowledge. Here the questions are constrained by service-level objectives (SLOs), hardware, money, and failure behavior: **why does this model architecture cost what it costs to serve, which resource binds first, and what would you change under pressure?**

> **Scope:** this is an advanced interview guide, not a pretraining textbook. It is intentionally provider- and hardware-neutral. Numerical examples use clearly illustrative assumptions; real accelerators, kernels, model architectures, and provider limits vary by version and must be benchmarked. Paper links in [Primary Sources](#primary-sources-and-further-reading) are the place to verify evolving specifics. For a deeper, chapter-by-chapter engineering textbook from a single request through multi-node fleets, see [AI Inference Infra — Overview](ai-inference-overview.md).

> **How to practice:** answer each scenario aloud using the production answer spine from [Production AI Interview Questions](ai-production-interview-questions.md): outcome and constraint → failure or bottleneck model → mechanism → fallback → evidence → tradeoff. Use the primer below to refresh vocabulary, then close it and answer the scenario questions from memory.

**Levels:** **Senior** = can independently reason about and operate inference workloads; **Staff** = makes architecture, hardware, and platform decisions across workloads and teams.

---

## Table of Contents

1. [What Staff Inference Interviews Test](#what-staff-inference-interviews-test)
2. [Abbreviations and Full Forms](#abbreviations-and-full-forms)
3. [Metrics and the Prefill Decode Split](#metrics-and-the-prefill-decode-split)
4. [First Principles Formulas](#first-principles-formulas)
5. [Architecture and Serving Levers](#architecture-and-serving-levers)
6. [Staff Scenario Questions](#staff-scenario-questions)
7. [Design Round: Self-Hosted Multi-Tenant Inference Platform](#design-round-self-hosted-multi-tenant-inference-platform)
8. [Rapid-Fire Oral Round](#rapid-fire-oral-round)
9. [Readiness Checklist](#readiness-checklist)
10. [Primary Sources and Further Reading](#primary-sources-and-further-reading)

---

## Abbreviations and Full Forms

Use this table as a decoder for the metrics, architecture names, and serving terms used throughout the guide.

| Abbreviation | Full form |
|---|---|
| **AI / ML / DL** | Artificial Intelligence / Machine Learning / Deep Learning |
| **API** | Application Programming Interface |
| **BF16 / FP8** | Brain Floating-Point 16-bit / 8-bit Floating-Point |
| **CPU / GPU** | Central Processing Unit / Graphics Processing Unit |
| **DP / TP / PP / EP** | Data Parallelism / Tensor Parallelism / Pipeline Parallelism / Expert Parallelism |
| **FFN** | Feed-Forward Network |
| **FLOP(s)** | Floating-Point Operation(s) |
| **GFLOP / TFLOP/s** | Giga (billion) FLOPs / Tera (trillion) FLOPs per second |
| **GQA** | Grouped-Query Attention |
| **HBM** | High-Bandwidth Memory (the GPU's main high-capacity memory) |
| **INT8 / INT4** | 8-bit / 4-bit integer precision |
| **ITL** | Inter-Token Latency (also called TPOT; the gap between successive output tokens) |
| **KV cache** | Key–Value cache: stored attention keys and values from earlier tokens |
| **LLM** | Large Language Model |
| **LoRA / QLoRA** | Low-Rank Adaptation / Quantized Low-Rank Adaptation |
| **MHA / MQA / GQA** | Multi-Head Attention / Multi-Query Attention / Grouped-Query Attention |
| **MLA** | Multi-head Latent Attention |
| **MoE** | Mixture-of-Experts |
| **OOM** | Out Of Memory |
| **P/D** | Prefill/Decode (disaggregated prefill and decode pools) |
| **PCIe** | Peripheral Component Interconnect Express |
| **p50 / p95 / p99** | 50th / 95th / 99th percentile of a latency distribution |
| **RAG** | Retrieval-Augmented Generation |
| **RDMA** | Remote Direct Memory Access |
| **ReLU / GELU** | Rectified Linear Unit / Gaussian Error Linear Unit (activation functions) |
| **RMSNorm / LayerNorm** | Root Mean Square Layer Normalization / Layer Normalization |
| **RoPE / ALiBi** | Rotary Position Embedding / Attention with Linear Biases |
| **SLA** | Service-Level Agreement (the contractual commitment) |
| **SLI / SLO** | Service-Level Indicator (what you measure) / Service-Level Objective (the target) |
| **SRAM** | Static Random-Access Memory (fast on-chip GPU memory used by attention kernels) |
| **SSD** | Solid-State Drive |
| **SSM** | State-Space Model (a recurrent sequence architecture) |
| **SwiGLU / GeGLU** | Swish-Gated Linear Unit / GELU-Gated Linear Unit (gated FFN variants) |
| **TTFT — Time To First Token** | Latency from request arrival or API acceptance to the first user-visible generated token |
| **TPOT — Time Per Output Token** | Average time between successive output tokens after the first (the per-token rate behind ITL) |

**How to read the latency pair:** TTFT is how long the user waits before text starts appearing; TPOT is how fast subsequent tokens arrive once streaming begins. Neither alone describes total latency.

---

## What Staff Inference Interviews Test

Staff interviews rarely stop at "what is a key–value (KV) cache?" They probe whether you can connect model architecture to physical resources and then to a product SLO. Expect some combination of:

- **Quantitative first principles:** derive weights, KV-cache, FLOP, memory-bandwidth, and concurrency needs; identify whether a workload is compute-bound, memory-bandwidth-bound, latency-bound, or queue-bound.
- **Architecture literacy:** explain how grouped-query attention, latent attention, sliding-window or recurrent layers, Mixture-of-Experts, gated feed-forward networks, normalization, and positional encodings change inference cost—not only training accuracy.
- **Serving mechanics:** continuous batching, chunked prefill, paged KV memory, prefix caching, speculative decoding, quantization, parallel placement, disaggregated prefill/decode, admission control, and autoscaling.
- **Production judgment:** define measurable SLOs, evaluate lossy optimizations on task slices, choose safe rollout/fallback, and diagnose latency or throughput shifts from evidence.
- **Economics and scope:** choose between dense, Mixture-of-Experts (MoE), quantized, hosted, and self-hosted options; calculate goodput and cost per successful task; state when a simpler architecture wins.

**Strong staff answers name the binding constraint before proposing a mechanism.** "Enable FlashAttention" or "quantize to INT4" is not an answer until you have said what resource is limiting today, what improvement is expected, how quality and latency will be measured, and what happens when the change underperforms.

## Metrics and the Prefill Decode Split

### Core metrics

| Metric | Definition | Why it matters |
|---|---|---|
| **Prompt tokens** | Tokens in the input context after chat-template and tool-schema serialization | Drive prefill compute and KV-cache growth; hidden templates can add many tokens |
| **Output tokens** | Tokens generated, including reasoning tokens if the model emits them | Drive decode time, cost, and KV occupancy; output length is often highly skewed |
| **TTFT — Time To First Token** | From request arrival—or defined API acceptance point—to the first user-visible generated token | Includes gateway/tokenization, admission queue, prefill, post-prefill first-token work (sampling, detokenization, buffering/delivery), and network to the first visible token. State your boundary; if the timer starts at engine receipt, user-visible latency adds the excluded stages |
| **TPOT — Time Per Output Token / ITL — Inter-Token Latency** | Average time per output token after the first / individual inter-token gaps | Separate averages from p95/p99 gaps; stalled tokens hurt streaming UX more than a smooth average suggests |
| **End-to-end latency** | `TTFT + (output_tokens - 1) × TPOT + tail`, with TTFT measured from arrival to first visible token (so it already includes queueing, tokenization, prefill, and first-token delivery) and tail covering final validation, finish chunk, usage, and network. If TTFT is defined engine-side or post-queue, add the excluded queue/network terms once—never `queue + TTFT` when TTFT starts at arrival ([Life of an LLM Call](ai-inference-life-of-a-call.md)). | TTFT and TPOT are not enough alone; end-to-end contains both and tail effects |
| **Output throughput** | Generated output tokens per second, often per replica or GPU | Throughput without latency hides queues; throughput at a latency SLO is useful |
| **Goodput** | Work that meets its SLO per unit time (for example completed interactive requests or verified tasks) | The real capacity measure for a service bound by a service-level agreement (SLA) |
| **Concurrency / batch shape** | Active sequences and how many prompt/decode tokens are scheduled per iteration | Explains the gap between empty-GPU speed and production speed |
| **Cost per token / per successful outcome** | Allocated GPU or provider cost per useful output or verified completion | Includes idle failover/peak capacity, retries, and failed generations |

### Prefill and decode are different workloads

**Prefill** processes the prompt tokens in parallel. Causal attention prevents each token from attending to future tokens, but a single forward pass still computes representations for the whole prompt and fills a KV cache for every layer. Matrix multiplications reuse loaded weights across many tokens, so a sufficiently large prefill typically has high arithmetic intensity and is **compute-bound**; a short prompt may instead be dominated by kernel-launch or other runtime overhead. It also has transient activation-memory and attention-compute costs that grow with prompt length; attention's `T × T` relationships make long-prompt prefill more than linearly expensive in its attention component. Prefill plus queueing dominates TTFT.

**Decode** produces one next token per active sequence per step, appends its K/V to the cache, and repeats. Each step depends on the previous token, so it is sequential per request. Small-batch decode is usually **memory-bandwidth-bound**: producing one token requires reading model weights and the growing KV cache from high-bandwidth memory (HBM). As batch, context length, or model-parallel communication grows, compute, KV capacity, KV bandwidth, collectives, or runtime overhead can become the binding resource instead. Batching more sequences lets one weight read serve several tokens, raising arithmetic intensity until compute, KV memory, or scheduling limits bind. Decode dominates TPOT and usually most output-generation energy/time.

**Treat that split as a strong default, not a law.** The binding resource depends on prompt length, batch shape, context length, kernel efficiency, communication, and runtime overhead. The [Napkin Math](ai-inference-napkin-math.md) roofline derives the crossover from arithmetic intensity; [Life of an LLM Call](ai-inference-life-of-a-call.md) and [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) apply the same arithmetic to the request path and kernels; the [Optimization Playbook](ai-inference-optimization.md) turns the diagnosis into levers. Confirm the bottleneck with measurements at the target prompt/output mix and concurrency rather than assuming it.

This split explains the standard toolkit:

- Use compute-efficient kernels for prefill; reduce prompt length, prefix-cache reusable prompt tokens, or split prefill so long prompts do not stall decode streams.
- Use weight and KV-cache quantization, fewer KV heads, and efficient attention to cut memory traffic during decode.
- Use continuous batching to keep accelerators full without forcing every request to wait for the longest one.
- Do **not** expect a decode optimization such as speculative decoding to accelerate a prefill-bound long-prompt request.

## First Principles Formulas

Use these as interview back-of-envelope tools, then state what they omit.

**1. Weight memory**

`M_weights ≈ N_parameters × bytes_per_parameter` plus scales, metadata, embedding/output heads, and alignment. For a dense model, all parameters are involved per token. For an MoE model, distinguish **total parameters** (weights that must be resident) from **active parameters** (the subset used per token), and add routing/communication overheads.

Example: 8B parameters in BF16 (16-bit brain floating-point, 2 bytes) ≈ 16 GB of weights, before KV cache or runtime workspace.

**2. KV-cache size**

For standard multi-head attention with `L` layers, `H_kv` KV heads per layer, and head dimension `d_head`, roughly:

`bytes_per_token = 2 × L × H_kv × d_head × bytes_per_KV_element`

The 2 accounts for keys and values. Prompt and generated tokens both occupy KV entries; total cache per sequence grows with total active context (plus any lookahead/draft/padding overhead). Grouped-Query Attention (GQA) reduces `H_kv`; Multi-Query Attention (MQA) sets it to one; Multi-head Latent Attention (MLA) uses a different latent-compression representation. Quantizing the cache reduces bytes per element but changes numerical quality.

**3. Memory needed per GPU**

`GPU memory ≈ weights + KV cache for active sequences + activations/workspace + communication buffers + fragmentation + safety reserve`

Weights and KV compete for the same HBM. Tensor parallelism shards some or all of them; data-parallel replicas duplicate weights. Fitting weights is not the same as having capacity for useful concurrency.

**4. Forward-pass compute**

For a dense decoder, forward FLOPs per token are roughly `2 × N_active_parameters`, plus attention score/value work that grows with context length. Prefill for `T` tokens scales roughly with `2 × N_active × T` plus a term proportional to `T²` in the attention component; decode steps pay that attention term for each new token against the existing context. MoE lowers `N_active` relative to `N_total` but adds routing, gather/scatter, and all-to-all communication.

Using 2 FLOPs per multiply-add is the usual order-of-magnitude convention. Actual effective FLOPs depend on kernel efficiency, masking, padding, precision, and hardware utilization.

**5. Roofline intuition**

`Arithmetic intensity = FLOPs / bytes moved`. A processor's ridge point is approximately `peak_effective_FLOPs / achievable_memory_bandwidth`. Below it, memory bandwidth caps performance; above it, compute caps performance.

- Single-stream BF16 decode is near the memory-bound side: reading 16 GB of weights at an illustrative 2 TB/s gives a lower bound of 8 ms per token, or at most about 125 tokens/s from that constraint alone—before real overheads.
- If illustrative effective compute is 200 TFLOP/s, the compute roof for 16 GFLOP/token is about 12,500 tokens/s aggregate. Those are different operating regions.
- With batching, weights are read once for multiple sequences, so arithmetic intensity increases roughly with batch size until the compute roof, KV reads, or memory capacity binds. KV cache grows and is re-read every decode step, so large batches do not make memory traffic free.

**6. Concurrency and time**

Little's Law: `average in-flight requests L = arrival rate λ × average time in system W`. If 30 requests/s peak each hold a worker for 3 seconds on average, average in-flight count is 90; long-tail durations and queues raise the required reservation. At fixed models and SLOs, capacity is governed by **goodput**, not raw tokens/s.

## Architecture and Serving Levers

### Model architecture levers

| Mechanism | What it changes | Inference benefit | Cost, risk, or misconception |
|---|---|---|---|
| **MHA (multi-head attention) → MQA (multi-query attention) → GQA (grouped-query attention)** | Number of key/value heads relative to query heads | Fewer KV heads reduce KV-cache bytes and decode-time KV reads; GQA usually preserves quality better than MQA at moderate memory savings | Pretrained MHA is not automatically equivalent after head sharing; GQA models are typically trained/uptrained that way. MQA saves most KV memory but may lose quality |
| **Multi-head Latent Attention (MLA)** | Compresses keys/values through low-rank latent projections and reconstructs them on the fly; caches a latent representation plus positional components | Much smaller KV cache and KV traffic per token than caching full K/V heads | Architecture-specific kernels and implementation complexity; latent cache formula differs from `2 × L × H_kv × d_head`; evaluate long-context quality |
| **Sliding-window / local attention and hybrids** | Each token attends to a bounded window; some layers may remain global | Bounds attention compute and KV for local layers | Arbitrary long-range recall may degrade unless global layers, retrieval, or other mechanisms compensate; semantics depend on layer pattern |
| **Linear attention and state-space models (SSMs)** | Replace growing attention cache with a fixed-size recurrent state (or hybrid layers) | Per-token cost and served state can be roughly constant with sequence length | State is a fixed-capacity summary, not exact attention over all past tokens; recall and in-context copying need evaluation; kernels/tooling differ from standard KV serving |
| **RoPE (rotary position embedding) / ALiBi (attention with linear biases) and context extension** | Encode positions in attention (rotary rotations or distance biases; scaling variants extend effective range) | Better relative-position behavior and, with scaling, longer usable contexts | Declared context length is not guaranteed effective quality. RoPE interpolation/rescaling needs training or careful calibration; ALiBi favors extrapolation but not all variants extend equally |
| **Pre-norm / RMSNorm (root mean square layer normalization) / LayerNorm** | Where and how activations are normalized | Pre-norm stabilizes deep optimization; RMSNorm drops mean-centering computation and is common in modern LLMs | Primarily a training/stability and modest efficiency choice, not a substitute for KV or attention optimization |
| **SwiGLU / GeGLU gated FFNs** | Replace a two-matrix ReLU/GELU FFN with gated projections | Often better quality per parameter/compute; expanded gated hidden width is chosen to balance parameter count | Three weight matrices instead of two; more complex kernels and parameter accounting; not a free FLOP reduction at equal quality |
| **MoE (Mixture-of-Experts)** | Router selects a small subset of expert FFNs per token | More total capacity at lower active FLOPs per token; can raise throughput per unit compute | All/most experts usually must be resident; routing adds all-to-all communication and imbalance; low batch can underutilize experts; total weights dominate memory cost |
| **FlashAttention (IO-aware exact attention)** | Tiles attention and uses online softmax to avoid writing large score/probability matrices to HBM | Faster, more memory-efficient exact attention kernels; lowers activation traffic | Still computes quadratic attention and does **not** eliminate the growing KV cache by itself; hardware/kernel support and version matter |
| **KV-cache quantization / compression** | Store K/V in lower precision or compress/evict less-useful entries | More sequences fit and/or less bandwidth per decode token | Quality risk, especially long context; lossy eviction can break recall; kernels and calibration required |
| **Weight quantization (INT8 / FP8 / INT4 and activation variants)** | Lower numeric precision for weights and sometimes activations (integer 8-bit, floating-point 8-bit, integer 4-bit) | Shrinks weight memory and decode bandwidth; lower-precision tensor cores can boost compute-bound throughput when supported | Dequantization overhead, kernel support, calibration bias, and accuracy regressions on some slices; KV remains separate |
| **Speculative decoding and draft heads** | Cheap proposer suggests several tokens; target verifies them together with rejection sampling | Cuts decode latency when target is underutilized and acceptance is high; preserves target distribution under correct implementation | No prefill gain; loses benefit at high batch/compute saturation or low acceptance; extra model/head memory and tuning |

### Serving-system levers

| Mechanism | Primary benefit | Main tradeoff or constraint |
|---|---|---|
| **Continuous / iteration-level batching** | Adds/removes requests at token-step boundaries; high accelerator utilization and lower queueing than static batches | Scheduler complexity; larger mixed batches can raise TPOT and tail latency; needs memory admission control |
| **Chunked prefill** | Splits long prefill into smaller scheduled pieces and can mix them with running decodes | Protects TPOT against long-prompt stalls but can increase TTFT for the chunked request and adds scheduling overhead |
| **Paged KV memory** | Allocates KV in blocks on demand, reducing fragmentation and reservation waste; enables sharing | Block table/bookkeeping and kernel support; does not reduce bytes per token; copy-on-write for shared branches |
| **Prefix / radix caching** | Reuses computed KV for exact token prefixes, cutting redundant prefill and memory for common context | Must key by model/template/adapter/precision/token IDs; cache eviction, correctness, and tenant privacy |
| **Tensor parallelism (TP)** | Shards each layer across GPUs in a group; reduces per-GPU weight/KV memory and latency for large models | Frequent collective communication per layer; needs high-bandwidth low-latency interconnect; stragglers slow every token |
| **Pipeline parallelism (PP)** | Places contiguous layer stages on different devices and streams microbatches | Lower interstage bandwidth than TP but pipeline bubbles, microbatch latency, and scheduling/load-balance complexity |
| **Data parallelism / replicas (DP)** | Independent copies handle different requests | Duplicates full weight memory; easy horizontal throughput and failure isolation when model fits |
| **Expert parallelism (EP)** | Distributes MoE experts across devices; tokens route via all-to-all | Bursty network traffic, hot-expert imbalance, and difficult latency control; often combined with TP/DP |
| **Sequence/context parallelism** | Splits very long sequences across devices for attention work and distributed KV | Cross-device attention communication; mainly relevant for extreme context and prefill; complex decode |
| **Prefill–decode disaggregation (P/D)** | Separate pools sized for compute-heavy prefill and latency-sensitive decode; reduces interference | KV-cache transfer latency/bandwidth, pool imbalance, scheduling, compatibility, extra failure modes; not automatically cheaper |
| **KV offload or recompute/preemption** | Frees HBM by moving KV to CPU/SSD or recomputing/restarting sequences under pressure | PCIe/storage latency, bandwidth bottlenecks, extra compute, visible latency spikes; harms tail SLO |
| **Admission, quotas, priority** | Protects latency for important work and keeps queue bounded under overload | Requires rejecting, queueing, or degrading some traffic; fairness and budget accounting must be designed |

---

## Staff Scenario Questions

### Q1. Roofline sizing for prefill and decode

**Tags:** Staff · Quantitative inference, roofline, batching · 10–12 min

**Scenario:** You must serve a dense 8B-parameter decoder in BF16. For an interview estimate, assume a hypothetical accelerator with 2 TB/s achievable HBM bandwidth, 200 TFLOP/s effective BF16 compute, and enough memory for the example. Estimate a lower bound on single-stream decode latency, the aggregate compute roof, and why batching changes the answer. Then explain what the estimate omits.

**Strong answer:**

- **Separate weight traffic from compute.** BF16 weights are about `16 GB`. Single-stream decode must read essentially all weights per generated token. At an illustrative 2 TB/s, the lower bound is about `16 GB / 2 TB/s = 8 ms/token` (≤125 tokens/s from bandwidth alone). Forward compute is roughly `2 × 8B = 16 GFLOP/token`; at 200 TFLOP/s that is only about 0.08 ms of ideal compute. The single stream is deeply memory-bound. KV-cache reads for the growing context add traffic, and real throughput is lower than the bandwidth bound.
- **Compute roof is an aggregate ceiling, not one stream's speed.** `200 TFLOP/s ÷ 16 GFLOP/token ≈ 12,500 tokens/s` across a perfectly utilized device. You cannot send that through one autoregressive stream at this hypothetical bandwidth; it is reached by batching many active sequences whose tokens share weight reads.
- **Show how batching shifts arithmetic intensity.** With `B` active sequences, one weight read supports roughly `B` token computations (plus KV reads and padding waste). Arithmetic intensity rises roughly linearly from ~1 FLOP/byte toward the machine ridge point `200 TFLOP/s ÷ 2 TB/s = 100 FLOPs/byte`. Around a batch near that ratio—before accounting for KV, attention, and inefficiency—the workload approaches compute-bound. KV capacity, scheduler limits, and tail latency cap practical batch size.
- **Prefill behaves differently.** Processing a prompt of `T` tokens together reuses loaded weights across `T` positions, giving high arithmetic intensity. For sufficiently long prompts, prefill is usually compute-bound: prefill time drives TTFT alongside queue wait; a short prompt may be dominated by launch or runtime overhead. Its total FLOPs include the approximately `2 × N × T` linear work plus attention-score/value work that grows with `T²`; the balance varies by length and model.
- **State the omissions.** Effective bandwidth and FLOPs are workload/kernel-dependent; tensor-core utilization, non-matmul operations, softmax/normalization, communication, scheduling overhead, padding, model parallel sharding, batching inefficiency, KV reads/writes, quantization/dequantization, and thermal/power limits all matter. MoE would use total weights for memory but only active weights for per-token compute, plus routing traffic. Benchmarks on the exact model, engine, precision, sequence mix, and concurrency are the ground truth.
- **Connect to decisions.** If single-stream decode misses TPOT, reduce bytes moved per token (fewer KV heads, cache/weight quantization with quality validation, speculative decoding for underutilized decode) or parallelize across devices. If aggregate capacity misses, raise batch efficiency, reduce token work, add replicas, or trade latency for throughput. Prefill bottleneck responds to prompt compression/prefix reuse and more compute; decode bottleneck responds more to memory traffic.

**Follow-up twists:**

1. A vendor quotes 1,000 TFLOP/s sparse peak. Why is that a weak basis for your capacity plan?
2. Batch size rises from 1 to 64 and TPOT increases even though aggregate tokens/s improves. Explain the tension and how you choose the operating point.
3. The model is switched from dense to an MoE with 47B total and about 13B active parameters. Which terms in your calculation change, and which do not?

**Red flags:** Quoting peak TFLOP/s divided by `2 × total parameters` as single-user token rate; ignoring KV reads; assuming every batch size gives proportionally lower latency; treating BF16 weights fitting on a GPU as sufficient capacity.

---

### Q2. KV-cache memory and attention-head architecture

**Tags:** Staff · KV cache, GQA/MQA/MLA, long context, capacity · 10–12 min

**Scenario:** A 32-layer model has 32 query heads and head dimension 128. Compare BF16 KV-cache memory for standard MHA (`H_kv = 32`), GQA with 8 KV heads, and MQA with 1 KV head. How many concurrent 32K-token sequences fit on one illustrative 80 GB GPU with 16 GB weights and 12 GB reserved for workspace/fragmentation? What if the context doubles? What do paged attention, KV quantization, MLA, sliding windows, and hybrid recurrent layers change?

**Strong answer:**

- **Compute per-token cache.** `2 (K and V) × 32 layers × H_kv × 128 × 2 bytes`. MHA: 512 KiB/token; GQA-8: 128 KiB/token (4× less); MQA: 16 KiB/token (32× less). At 32,768 tokens, per-sequence KV is approximately 16 GiB, 4 GiB, and 512 MiB respectively. These are capacity figures, not per-step bytes read; decode also reads/updates the relevant cache each step.
- **Convert to concurrency.** Illustratively `80 - 16 - 12 = 52 GiB` remains for KV. Ignoring block rounding and mixed lengths, that fits roughly 3 MHA, 13 GQA-8, or 104 MQA sequences at full 32K context. A real workload has a context distribution: capacity is the sum of allocated tokens across active requests, not `max_concurrency × max_context`. With paged blocks it tracks actual lengths plus block rounding. Admission is a policy choice about how much growth to promise before output length is known: reserving prompt plus max output is one conservative option; incremental allocation, watermarks, capped or distribution-based output estimates, and preemption/recompute are alternatives with different tail-risk and utilization tradeoffs (see [KV Cache Management](ai-inference-kv-cache.md)).
- **What changes with architecture.** GQA shares one K/V head across a group of query heads; it cuts cache and KV bandwidth while often preserving quality better than MQA, but normally requires training/uptraining. MQA shares one K/V head across all query heads; maximum savings, larger expressivity risk. The common 32-query-head/8-KV-head pattern gives the 4× saving above. MLA instead caches a compressed low-rank latent plus positional components and reconstructs K/V for attention; its formula and quality/kernel tradeoffs differ, so do not force it into the MHA formula.
- **What serving optimizations change.** PagedAttention reduces waste from over-reserving contiguous maximum-length buffers and enables prefix sharing/copy-on-write, but a long context still consumes roughly linear KV bytes. Quantizing KV to FP8/INT8 cuts capacity/bandwidth roughly with precision but requires accuracy evaluation, especially long context. Offloading or evicting KV trades HBM for slower media or recomputation; lossy eviction risks recall. Sliding-window layers keep only a bounded local history; hybrid models retain periodic global layers. Linear/SSM layers replace growing attention cache with constant recurrent state in those layers, but that fixed state may lose exact distant recall.
- **Context doubling.** KV bytes per token stay constant, total per sequence doubles, so full-length concurrency in a fixed KV pool halves if average context doubles. Prefill attention compute also increases superlinearly in its quadratic component. Effective context quality may degrade before capacity does.
- **Decision.** Choose/train the model architecture for quality and cache efficiency; choose serving kernels for throughput; choose quantized KV/offload only with slice-based quality and tail-latency evidence. Report the formula and assumptions before naming a number of GPUs.

**Follow-up twists:**

1. The model is offered as MHA and you want GQA-8 without retraining. What happens if you simply average or group K/V heads, and how would you validate it?
2. Outputs average 500 tokens but p95 is 12K on a reasoning slice. How do you admit requests without letting the tail evict long-running work?
3. Prefix caching lets 100 tenants share a long system prompt. Which parts of the KV cache are shared, and what privacy questions arise?

**Red flags:** Using the Q-head count for a GQA model's KV size; forgetting K and V or generated tokens; calling PagedAttention a compression method; assuming KV quantization is free quality-wise; budgeting only average context with no tail or headroom.

**Primary sources:** [GQA](https://arxiv.org/abs/2305.13245), [MQA](https://arxiv.org/abs/1911.02150), [DeepSeek-V2/MLA](https://arxiv.org/abs/2405.04434), [PagedAttention](https://arxiv.org/abs/2309.06180).

---

### Q3. Continuous batching, chunked prefill, and scheduler SLOs

**Tags:** Staff · Scheduling, continuous batching, TPOT versus TTFT · 10–12 min

**Scenario:** Your serving stack initially dispatches fixed batches and waits for the longest request in each batch. GPU utilization is low, p95 TTFT is poor, and you plan to support both short chat turns and occasional very long document prompts. Design the scheduling strategy. Explain continuous batching and chunked prefill, what each optimizes, and how you would choose limits.

**Strong answer:**

- **Why static batches waste capacity.** A batch's short requests finish early but keep their slots until the longest request completes. Decode steps then carry padding or inactive sequences, lowering useful throughput and holding new arrivals in queue. Static batching can make sense for offline homogeneous jobs where turnaround is flexible, not latency-sensitive mixed traffic.
- **Continuous batching is iteration-level.** The scheduler adds waiting requests when capacity opens and removes sequences when they finish or are cancelled, at token-step granularity. A request starts decoding sooner, so queueing and TTFT drop while accelerator utilization rises. It relies on memory management—typically paged KV blocks—to admit/remove sequences without wholesale reallocation.
- **Prefill interferes with decode.** A long prompt scheduled as one monolithic prefill consumes compute and memory for a comparatively long interval, stalling active sequences and causing TPOT gaps for everyone. Chunked prefill splits it into token chunks across scheduler iterations and can co-schedule chunks with decode tokens. This protects decode latency and smooths TPOT, often at some cost to that prompt's TTFT and scheduler overhead. It does not reduce total prefill FLOPs.
- **Define the scheduler policy.** Use iteration budgets for prefill tokens and decode tokens (or compute/time cost), priorities/SLO deadlines, per-tenant weights, maximum batch size, maximum context/input, and headroom in KV blocks. Age queued requests so long prompts or low-tier tenants are not starved. Separate interactive and batch pools or use reserved capacity. When KV memory is short, choose among rejecting, queueing, swapping/offloading, or preempting a request and recomputing/restarting later—each affects TTFT/TPOT distribution and fairness.
- **Tune against the right objectives.** Increasing concurrent decode batch improves throughput but raises per-token memory/compute contention and can miss TPOT. Very small chunks smooth TPOT but add overhead and may hurt TTFT/throughput. Measure p95 TTFT and p95/p99 ITL by workload class, goodput at both SLOs, queue age, preemptions, GPU utilization, active tokens, and evictions—not aggregate tokens/s alone.
- **Operate it.** Use load tests with realistic prompt/output length mixtures and arrival bursts. Admit under the chosen KV policy—full prompt + capped output reservation, incremental allocation with an estimate/watermark, or a hybrid with preemption/recompute as the backstop—and cap output/reasoning budgets so worst-case residency is bounded. Observe scheduler decisions per request in traces so a latency spike can be attributed to queueing, prefill chunking, KV pressure, or model compute.

**Follow-up twists:**

1. Ninety percent of traffic is short chat, 10% is 100K-token analysis. How do you prevent the 10% from destroying TPOT for the 90% without stranding GPUs?
2. Long prompts have high cache-hit rates on their first 20K tokens. How does prefix caching change the scheduler's work?
3. Output length is unknown and the KV pool is 95% full. What is your admission and preemption policy, and what user-visible behavior results?

**Red flags:** "Use bigger batches for throughput" with no latency target; claiming continuous batching eliminates queueing; long prefill allowed to monopolize decodes under a strict TPOT SLO; unbounded queue depth; ignoring fairness or preemption cost.

**Primary sources:** [Orca continuous batching](https://www.usenix.org/conference/osdi22/presentation/yu), [PagedAttention/vLLM](https://arxiv.org/abs/2309.06180).

---

### Q4. Speculative decoding: when does it help, and how do you ship it?

**Tags:** Staff · Speculative decoding, acceptance rate, latency economics · 8–10 min

**Scenario:** Interactive code completion is dominated by decode latency on underutilized GPUs with an expensive target model. A teammate proposes speculative decoding. Explain the mechanism, when it produces real speedup, when it hurts, and how you would evaluate and roll it out.

**Strong answer:**

- **Mechanism.** A cheap proposer—small draft model, n-gram/prompt lookup, or trained draft head—generates several candidate tokens. The target model scores/verifies candidates in one forward pass that reuses its computation across positions, then acceptance/rejection sampling keeps only a prefix consistent with the target distribution. With correct implementation including residual distribution correction, the output distribution matches the target (greedy mode gives exact target matches); it is not an approximation that trades quality for speed.
- **Speedup is workload-dependent.** Approximate intuition: more accepted candidate tokens per verification reduce the number of expensive target steps, but each step costs target verification plus draft generation. High acceptance rate, strong domain match between draft and target, cheap drafting, and latency-sensitive low batch are favorable. Gains shrink or vanish when the target is already compute-saturated by large batches (extra candidate computation adds overhead), when acceptance is low, when outputs are unpredictable/creative/multilingual out of draft distribution, or when drafts are expensive and memory competes with target weights/KV. Prefill and TTFT are unaffected; only decode speedups apply.
- **Architecture choices.** A separate draft model adds serving complexity, memory, and another version to manage; draft heads such as Medusa or EAGLE reuse target representations or add lightweight heads, trading training effort and integration for lower draft cost. Prompt lookup is attractive for copying-heavy code/editing but rarely helps novel reasoning. Tree-structured candidates explore multiple continuations, increasing verification work.
- **Measure correctly.** Benchmark target-only vs speculative on real prompt/output length mixes, concurrency levels, and domains. Track acceptance length/rate, draft overhead, verification cost, TPOT p50/p95, throughput at fixed concurrency, TTFT, GPU memory, and cost per output. Validate distributional/quality checks and task evals against the baseline to catch implementation or kernel bugs. A speedup at batch 1 may disappear at production batch 32.
- **Rollout.** Pin compatible target/draft weights, tokenizer, template, precision, and engine versions. Enable per route/model as a feature flag; canary and automatically disable on TPOT or acceptance regression, fall back to target-only. Watch extra GPU memory against KV headroom.

**Follow-up twists:**

1. Acceptance rate is high but TPOT barely improves. What costs would you inspect?
2. Product wants speculative decoding to improve TTFT for long-document questions. What do you tell them?
3. A new draft model raises acceptance but causes slight output differences on an eval. How do you investigate whether the implementation truly preserves the target distribution?

**Red flags:** Claiming speculative decoding always speeds up serving; ignoring batch size/compute saturation; shipping a draft model with no acceptance telemetry; expecting quality gains instead of speed; treating draft/target tokenizer-compatibility as automatic.

**Primary sources:** [Leviathan et al.](https://arxiv.org/abs/2211.17192), [Chen et al.](https://arxiv.org/abs/2302.01318), [Medusa](https://arxiv.org/abs/2401.10774), [EAGLE](https://arxiv.org/abs/2401.15077).

---

### Q5. Production quantization without a silent quality regression

**Tags:** Staff · Quantization, memory bandwidth, quality gates · 10–12 min

**Scenario:** Finance wants inference cost down 40%. A vendor says INT4 weight quantization plus FP8 KV cache delivers that. Explain the quantization choices, where the speedup comes from, and the evaluation and rollout you would require before serving regulated customer traffic.

**Strong answer:**

- **Distinguish quantization targets.** Weight-only integer quantization such as W4A16 (4-bit weights with 16-bit activations) stores weights at 4 bits with scales/zero-points and dequantizes for compute. It mainly shrinks model memory and decode weight bandwidth, helping memory-bound small/medium-batch decode; speed depends on fused dequantization kernels and may not improve compute-bound prefill. W8A8 (8-bit weights and activations) or FP8 (8-bit floating-point) weight-and-activation quantization uses lower-precision arithmetic, potentially speeding compute-heavy workloads, but needs calibration/scaling and supported kernels. KV-cache quantization reduces cache bytes/read traffic, improving long-context memory or concurrency but risking recall. They are separate changes; INT4 weights do not imply a 4-bit KV cache. Mixed precision for sensitive layers/tensors is common.
- **Understand methods and effort.** Post-training approaches such as GPTQ, AWQ, SmoothQuant, and LLM.int8() differ in calibration, activation treatment, and kernels; quantization-aware training or recovery fine-tuning can recover quality at additional cost. QLoRA is a *training* memory technique, not a deployment guarantee. Aggregate perplexity can look fine while structured reasoning, long-context retrieval, code, tool calls, JSON validity, rare languages, or safety refusals regress.
- **Evaluate against the unquantized candidate, not the old release.** Use a frozen, representative held-out suite plus high-risk production slices. Compare task accuracy, calibration/uncertainty where relevant, long-context recall at depth, reasoning consistency, structured/tool-output validity, safety/refusal behavior, and output-length drift. Measure the actual quantized engine on TTFT/TPOT, throughput under target concurrency, GPU memory headroom, and total cost including idle/fallback. Verify that the claimed 40% cost reduction holds at *your* utilization and across prefill/decode mix—quantization may give much more on single-stream decode than on saturated compute-bound prefill.
- **Calibration data is a production artifact.** It must be licensed, representative, versioned, and not leak sensitive customer data across tenants. Calibration bias can skew the model toward dominant styles or languages. Monitor outliers/scale clipping if the method uses it. Store model checksums, quantizer settings, kernels/engine version, and recovery data in the model registry.
- **Roll out reversibly.** Start with shadow/canary by lowest-risk route or tenant; watch quality proxies, sampled audits, safety, schema failures, latency and memory. Keep full-precision (or higher-precision) fallback warm until gates pass; roll back the whole artifact/kernel bundle on regression. Re-evaluate when prompts, tools, context lengths, workload mix, or serving engine change. Document residual quality risk rather than claiming "numerically equivalent."

**Follow-up twists:**

1. Single-stream TPOT improves 30%, but peak-throughput goodput is flat. Why might that happen, and what else would you try?
2. Quality holds on English chat but a rare-language slice loses 12 points. Which quantization layer would you inspect, and what compromise might work?
3. KV cache moved to FP8 while weights remain BF16. Which metrics and tests specifically target the change?

**Red flags:** Equating lower precision with universal speedup; using only perplexity or a handful of prompts as the gate; ignoring kernel/hardware support; quantizing KV and weights together with no attribution; permanently deleting the full-precision baseline; claiming QLoRA proves deployability at 4-bit.

**Primary sources:** [GPTQ](https://arxiv.org/abs/2210.17323), [AWQ](https://arxiv.org/abs/2306.00978), [SmoothQuant](https://arxiv.org/abs/2211.10438), [LLM.int8()](https://arxiv.org/abs/2208.07339).

---

### Q6. FlashAttention, PagedAttention, and long context: what do they actually solve?

**Tags:** Staff · Attention kernels, memory hierarchy, long context · 8–10 min

**Scenario:** An architect says, "Use FlashAttention and PagedAttention and our 200K-token RAG prompts will be cheap and fast." Separate what each technique does from what it cannot do. What actually determines long-context serving cost and quality?

**Strong answer:**

- **FlashAttention is exact input/output (IO)-aware attention.** Standard implementations may materialize `T × T` attention scores/probabilities in GPU high-bandwidth memory (HBM) and read/write them across steps. FlashAttention tiles the computation into on-chip static random-access memory (SRAM), uses online softmax to combine block results, and avoids materializing the large matrices in HBM. It reduces memory traffic and memory spikes, making attention faster; some versions also improve work partitioning/parallelism across heads and sequence. It is not approximate sparse attention, and it does **not** change quadratic FLOPs or shrink a standard per-layer KV cache needed for autoregressive decode. Hardware and kernel support matter.
- **PagedAttention is memory management.** It stores KV cache in fixed-size blocks addressed via block tables, like virtual memory paging. This reduces external fragmentation and over-reservation, allows blocks to be allocated as tokens arrive, and enables sharing/copy-on-write and prefix caches. It lets the serving engine hold more useful sequences in the same HBM. It does not compress each token's KV representation or eliminate linear growth in context.
- **What still costs.** Prefill attention FLOPs grow roughly quadratically for the attention-score component (while linear/FFN work grows with tokens); decode must read/attend over growing history and retain KV per layer. For long prompts, prefill compute often dominates TTFT and can be large. For long contexts and outputs, KV cache consumes memory, limiting concurrency and shifting batches toward memory pressure. The model's training context/effective recall may fail well before resource math is infeasible.
- **Actual levers.** Reduce architecture KV footprint (GQA/MQA/MLA, sliding/hybrid/state-space layers). Use KV quantization/compression with eval evidence. Reuse repeated prefixes through exact prefix caching. Shorten/select context with retrieval and deduplicate sources. Use chunked prefill or disaggregated P/D to manage interference, plus IO-aware kernels. For truly huge corpora, prefer retrieval into a bounded working context over putting everything in one prompt. Evaluate quality by task slice at target lengths, including multi-hop and exact-recall tests.
- **Do the capacity check.** Compute KV bytes/sequence at 200K, multiply by intended concurrency, add weights/workspaces, and compare with GPU memory. Estimate attention FLOPs and TTFT using measured tokens/s at that length; benchmark, because kernel efficiency and long-context patterns change. Short benchmarks at 4K often mislead for 200K.

**Follow-up twists:**

1. FlashAttention-2 improves kernel throughput but the model still OOMs at high concurrency. Which memory consumers do you inspect?
2. PagedAttention enables block sharing. When is sharing a prefix unsafe, and how would you key it?
3. A product asks for 1M-token context for legal discovery. What architecture/product alternatives do you present instead of promising one giant prompt?

**Red flags:** Calling FlashAttention an approximation or saying it removes KV cache; treating PagedAttention as quantization; assuming long context replaces retrieval; quoting quadratic complexity without distinguishing prefill, decode, and FFN work; ignoring quality degradation at depth.

**Primary sources:** [FlashAttention](https://arxiv.org/abs/2205.14135), [FlashAttention-2](https://arxiv.org/abs/2307.08691), [PagedAttention](https://arxiv.org/abs/2309.06180), [SGLang/RadixAttention](https://arxiv.org/abs/2312.07104).

---

### Q7. RoPE, ALiBi, and a context window that doubled on paper

**Tags:** Senior/Staff · Positional encoding, context extension, evaluation · 8–10 min

**Scenario:** A vendor ships the same 8K-trained model with configuration scaled to advertise a 128K context window. Explain how RoPE and ALiBi represent position, how models are extended beyond their trained length, and how you would evaluate whether the larger window is usable in production.

**Strong answer:**

- **RoPE.** Rotary Position Embedding rotates query/key vectors by position-dependent angles before computing attention; the dot product depends on relative offset. It adds no learned absolute position table and fits naturally with relative attention, but models trained to 8K have not necessarily learned stable attention at 128K offsets. Extension methods include position interpolation/rescaling, NTK-aware scaling, and YaRN-style frequency/scaling adjustments, often with continued training or short adaptation. Different frequencies can matter: stretching all positions naively can harm local resolution and short-context performance.
- **ALiBi.** Attention scores receive a bias proportional to query-key distance, typically stronger penalty farther apart, so nearby tokens are favored. It has no positional embeddings and can extrapolate somewhat beyond training length in some settings, but extrapolation is not guaranteed quality and very long-range retrieval may suffer depending on model training.
- **Window size is capacity, not comprehension.** Config `max_position_embeddings` or a longer rotary base defines what the software accepts; effective quality depends on pretraining data, extension tuning, attention pattern, the task, and prompt construction. "Lost in the middle," poor multi-hop aggregation, degraded instruction following, and high cost can all occur at 128K.
- **Evaluate properly.** Use retrieval-at-varying-depth (needle-style with distractors, but not as the only metric), long-document QA with evidence/citations, multi-hop and aggregation/summarization across sections, code/repository tasks, many-shot imitation, language slices, and refusal/abstention when evidence is absent. Sweep lengths around training boundary and deployment target; compare position/depth, not just average. Include benign long irrelevant context to test distraction and measure latency, TTFT, TPOT, KV memory, and cost at target concurrency. Detect extension-induced degradation at ordinary short lengths too.
- **Serve intentionally.** Use actual model/tokenizer/chat-template max length, admission caps, chunking/retrieval, prefix cache config, and exception handling for overlong prompts. Different rotary scaling config or tokenizer revisions can change outputs and cache validity; version them with the model. Validate the chosen extension with representative production traffic, monitor truncation rate (explicit, not silent), and state quality limitations honestly.

**Follow-up twists:**

1. Needle-in-a-haystack passes at 128K, but long legal summarization misses key clauses. What additional evals and possible causes would you investigate?
2. A model advertises 128K but your requests average 6K. How do config choices for RoPE scaling affect your serving economics and short-task quality?
3. You need exact copying of a 50K-token attachment. Would you rely on an extension of an 8K model, retrieval, or fine-tuning/architecture changes? Explain.

**Red flags:** Treating position interpolation as a single config flag with no quality validation; equating one needle test with general long-context capability; ignoring cost and memory at long context; forgetting short-context regression after extension.

**Primary sources:** [RoPE](https://arxiv.org/abs/2104.09864), [ALiBi](https://arxiv.org/abs/2108.12409), [YaRN](https://arxiv.org/abs/2309.00071).

---

### Q8. Serving a Mixture-of-Experts model

**Tags:** Staff · MoE architecture, expert parallelism, throughput versus latency · 10–12 min

**Scenario:** A team wants to replace a dense model with a sparse MoE such as an 8-expert model with roughly 47B total and 13B active parameters. It has better benchmark scores, and the team expects lower serving cost because only about 13B parameters are used per token. What is actually required to serve it well? Cover memory, routing, communication, scheduling, and how you would compare it with a dense alternative.

**Strong answer:**

- **Separate total from active parameters.** Roughly, all expert weights must be resident somewhere for every token's possible routing. BF16 47B total is about 94 GB of weights before KV cache and workspace—already across multiple 80 GB GPUs (illustrative), even though each token's FFN compute touches only the selected experts and resembles ~13B active FLOPs plus attention. Sparse compute savings do not reduce weight capacity unless experts are offloaded, which trades capacity for interconnect/storage latency. KV cache and optimizer state are separate matters; inference does not need optimizer state.
- **Routing is dynamic and per layer/token.** A router scores experts and sends each token to top-k experts; outputs are combined. This introduces gather/scatter/indexing and a dispatch/combine all-to-all when experts span devices. Routing imbalance puts more tokens on some experts, causing stragglers, uneven GPU utilization, and queueing. Training commonly uses auxiliary balance losses/capacity factors; serving still sees skew from different input domains, batch composition, and expert placement.
- **Expert parallelism and topology.** EP shards experts across GPUs/nodes. Communication volume and latency depend on hidden size, top-k, tokens per batch, layers, and interconnect. It is not a free way to add capacity: fine-grained routers/expert counts can change all-to-all patterns, and cross-node links can become the bottleneck. TP for attention/other layers may be combined with EP. Placement should co-locate heavily communicating groups and account for hot experts; replication of popular experts is possible at extra memory/complexity. Packing several experts or replicas on one GPU does not remove synchronization.
- **Batch shape matters strongly.** Decode at tiny batches routes few tokens per layer; each expert sees little work, while total weight capacity and communication overhead remain. Higher concurrency gives each selected expert more tokens to process efficiently and raises aggregate throughput, but comes with normal KV memory and tail-latency limits. Prefill has many tokens to distribute and often utilizes experts better than single-stream decode. Latency SLOs must account for slowest routed path; average active FLOPs can look great while p95 TPOT is poor on an imbalanced batch.
- **Compare on the actual workload.** Benchmark end-to-end against a dense model: quality per slice, TTFT/TPOT at target concurrency, max resident experts/weights, all-to-all bandwidth and congestion, per-expert load/imbalance, GPU memory, throughput and cost per successful task. Raising throughput at huge batch may not help an interactive low-concurrency product. Try weight quantization, better expert placement, routing-aware scheduling, limiting expert parallelism to high-bandwidth domains, or a smaller dense/distilled model. Monitor per-layer routing entropy, dropped capacity (if applicable), rejected requests, and versioned router/eval drift.

**Follow-up twists:**

1. You have a single 80 GB GPU and the MoE weights are ~94 GB BF16. What options exist—quantization, expert offload, smaller model—and which are production-sane?
2. One expert receives 35% of tokens after a domain-specific prompt mix change. What symptoms appear, and how would you mitigate without changing model quality?
3. Why can an MoE with ~13B active parameters be slower per token at batch 1 than a dense 13B model, yet much faster per GPU dollar at high batch?

**Red flags:** Saying only 13B parameters must fit; ignoring all-to-all or load imbalance; assuming router choices are evenly distributed; evaluating aggregate tokens/s at giant batch for an interactive SLO; treating active FLOPs as the only cost.

**Primary sources:** [Switch Transformers](https://arxiv.org/abs/2101.03961), [Mixtral of Experts](https://arxiv.org/abs/2401.04088).

---

### Q9. Parallelism and placement for models that do not fit

**Tags:** Staff · Tensor, pipeline, data, expert and sequence parallelism · 10–12 min

**Scenario:** A dense 70B-parameter model in BF16 needs roughly 140 GB for weights alone, before KV cache. You have multi-GPU servers with fast intra-server links and slower inter-server networking. Explain tensor, pipeline, data, expert, and sequence/context parallelism, then propose a placement for latency-sensitive serving. What changes for throughput-oriented offline inference?

**Strong answer:**

- **Establish the math and baselines.** Dense 70B BF16 weights ≈140 GB; add KV, activations/workspace, communication buffers and headroom. One 80 GB GPU is insufficient. Data parallelism places a complete independent copy on each replica; it scales throughput and failure isolation when weights fit, but cannot make an oversized model fit.
- **Tensor parallelism (TP).** Split weight matrices—attention heads and FFN projections—across GPUs within a layer group; each GPU computes a shard and collectives (for example all-reduce/all-gather) combine results, typically multiple times per layer. Memory is divided across TP ranks and per-token latency can drop versus one device because compute/bandwidth aggregate, but latency-sensitive collective overhead is on every token. Keep TP within the fastest NVLink-class domain where possible; pushing TP across slower inter-server links often destroys TPOT. For illustrative 70B on 8 GPUs, ~17.5 GB weights per GPU before replicated buffers, KV shards, and workspace.
- **Pipeline parallelism (PP).** Assign contiguous layer stages to different devices; stage 0 processes a microbatch then sends activations to stage 1. Interstage traffic is smaller than TP's per-layer collectives, so PP can span slower links. The cost is pipeline bubbles: filling/draining stages, microbatch scheduling, and end-to-end latency for small batches. More microbatches improve throughput at some latency cost. Balance stage memory/computation and account for embeddings/output head.
- **Mixture-of-Experts uses expert parallelism (EP)** for expert weights with token routing all-to-all; it is orthogonal but often combined with TP/DP. Sequence/context parallelism splits very long sequences and their attention/KV across devices, requiring cross-device attention exchange; it targets extreme-context workloads rather than ordinary chat.
- **Latency-oriented placement.** For interactive strict-TPOT serving, use enough intra-node TP to fit weights with KV headroom, replicate that group with DP behind the load balancer, and avoid cross-node TP unless benchmarked. Keep KV fragmentation/headroom and replica failover; if model still needs multiple nodes, combine intra-node TP with inter-node PP carefully and limit batch/microbatch latency. Admission/capacity plan in KV tokens per replica. Multi-tenant fairness and KV headroom suffer if every replica serves one huge model.
- **Throughput-oriented placement.** Offline batch jobs can tolerate larger PP/TP groups across nodes, more microbatches, larger batches, and longer queue waits to maximize utilization/goodput. Right-size the interconnect to avoid oversubscription. For MoE, benchmark EP all-to-all vs TP/EP combinations.
- **Failure and operations matter.** One failed GPU can invalidate an entire TP/PP replica; replicas need fast restart, model-weight load/prefetch, and spare capacity. Tail latency can be dominated by one straggler rank. Collect per-rank timing, collective wait, memory, and temperature/clock; benchmark with the real topology and failure cases. Communication topology and parallelism degree are architecture decisions, not deployment flags.

**Follow-up twists:**

1. TP=8 fits weights on an eight-GPU node, but KV for peak traffic does not. What are the options, and which hurt which SLO?
2. Would you span TP across two eight-GPU servers to serve a larger model? What data would you collect before deciding?
3. A rank occasionally stalls 400 ms. How does that surface to users, and how do you distinguish compute slowness from collective straggler effects?

**Red flags:** Using FSDP/ZeRO training jargon as if it were the only inference choice; assuming more GPUs always reduce latency; ignoring per-layer TP collectives; treating KV cache as replicated fully under TP without understanding sharding; no plan for replica failure or weight reload.

**Primary sources:** [Megatron-LM tensor parallelism](https://arxiv.org/abs/1909.08053), [GPipe pipeline parallelism](https://arxiv.org/abs/1811.06965).

---

### Q10. Prefill–decode disaggregation

**Tags:** Staff · Disaggregated serving, KV transfer, goodput · 10–12 min

**Scenario:** Your inference service mixes long analytical prompts with short interactive chats. Long prefills cause TPOT spikes for ongoing responses, and prefill-heavy and decode-heavy replicas need different amounts of compute and memory. A teammate proposes disaggregated prefill and decode pools. Explain the design, benefits, new failure modes, and when you would avoid it.

**Strong answer:**

- **Separate resources by phase.** In a monolithic engine, a long prefill consumes compute for an extended interval and can stall decode iterations; even with chunked prefill there is interference. Large-prompt prefill is usually compute-bound and needs fast prompt processing/TTFT; small-batch decode is usually memory-bandwidth- or KV-capacity-bound and needs smooth TPOT—though prompt length, batch, kernels, communication, and runtime can shift the binding resource. Disaggregation puts prefill workers and decode workers in separate pools—potentially different hardware counts or types—so each scales independently, is isolated from the other phase's bursts, and can be scheduled for its own SLO. The scheduler sends a request to prefill, then hands KV state to a decode worker for generation.
- **The hard part is transferring KV cache.** A long prompt produces a KV cache of many GiB across layers/TP shards. It must be serialized/transferred quickly from prefill to decode over RDMA/NVLink/high-speed fabric in a compatible layout/precision; transfer time adds directly to TTFT or handoff latency and consumes network bandwidth. KV memory on the prefill worker cannot be freed until transfer completes or can be recomputed/lost. Topology matters: remote transfer across slower links can outweigh interference savings, especially for modest prompts.
- **Capacity and scheduling.** Size separate pools from their actual work: prefill capacity from prompt tokens/s/TTFT; decode capacity from active sequences, output length, KV memory, TPOT/goodput. Maintain a buffer or backpressure between pools so one side doesn't starve while the other queues; prefill:decode ratios change with workload (long inputs, short outputs vs short inputs, long outputs). Idle decode capacity cannot help a prefill pile-up and vice versa. Prefix caching may be local to prefill or need shared/remote reuse; cache hit patterns alter the balance. Elastic reassignment of GPUs between pools is slow and complicates capacity.
- **New failure modes.** Handoff timeout, worker crash after prefill before decode, duplicated or lost KV, incompatible model/kernel versions between pools, network congestion, straggler TP ranks, storage of transfer buffers, and accounting for both pools. Requests need explicit states and cleanup/abort so KV blocks aren't leaked. Security isolation and tenant KV boundaries still apply across the network. Observability spans prefill, transfer, queue-to-decode, and tokens.
- **When to use it.** Strong candidates: large models/TP groups, strict TPOT and TTFT simultaneously, long prompts mixed with long outputs, enough traffic for each pool to stay utilized, and fast KV fabric. First try simpler levers—chunked prefill, priority scheduling, separate queues/pools by workload, prompt optimization, prefix caching. Avoid when model/KV are small, traffic is low or homogeneous, inter-worker bandwidth is weak, or the team cannot operate extra scheduling/failure paths. Compare goodput and cost per successful request against chunked prefill on real traffic; cite [DistServe](https://arxiv.org/abs/2401.09670) as one formal treatment.

**Follow-up twists:**

1. Prefill is now fast, but decode queues grow during a traffic burst. How does the scheduler rebalance, and what user-visible behavior is acceptable?
2. A prompt yields 2 GiB of KV across tensor-parallel shards. What network and memory constraints enter the transfer budget?
3. For a small 3B model on single GPUs, would you disaggregate? Why or why not?

**Red flags:** Treating P/D as free throughput; ignoring KV serialization bytes/latency; assuming fixed pool ratios; no cleanup on failed handoff; adopting it before benchmarking simpler chunked prefill; incompatible versions between pools.

**Primary source:** [DistServe: Disaggregating Prefill and Decoding](https://arxiv.org/abs/2401.09670).

---

### Q11. Prefix caching and multi-tenant privacy

**Tags:** Senior/Staff · Prefix caching, KV reuse, privacy and invalidation · 8–10 min

**Scenario:** Most requests to your assistant start with a large shared system prompt plus tenant-specific documents, and some are multi-turn conversations. You want prefix caching to cut prefill cost and TTFT. Explain how prefix reuse works, what exactly can be shared, how to key and invalidate it, and the privacy and correctness risks.

**Strong answer:**

- **What gets cached.** For exact token prefixes, the attention computation for earlier tokens is identical when model weights/revision, tokenization/chat template, positional encoding config, precision, and applicable adapters are identical. A serving engine can store the KV blocks for that prefix and reuse them for a later request whose tokens match from position 0. Radix-tree/block-level caches share common prefixes; a single changed early token invalidates reuse of the suffix. This is **not semantic caching**: similar meaning with different tokens does not get the same KV reuse.
- **What it saves.** Shared prefix blocks are computed once, reducing prefill FLOPs and TTFT for requests that reuse them, and reference-counted shared blocks reduce duplicated KV memory. It does not reduce the per-step decode compute/KV read over full context, and each unique tenant-specific suffix still consumes cache. Cache entries compete with active KV for HBM and need eviction/TTL policy; very long unique prompts can thrash a cache and add overhead without useful hits. Report hit rate by reusable token volume/avoided prefill, not hit count alone.
- **Safe sharing boundaries.** A generic system prompt/tool schema used across unrelated users may be shareable if its content is genuinely non-sensitive and policy approves; even then confirm the inference provider's cache isolation/tenancy model. Tenant documents, user conversation history, private few-shot examples, credentials, and any prefix containing personal or authorization-scoped data should not be shared across tenants/users. Use separate cache namespaces or salted keys per trust domain and ensure timing/hit patterns cannot reveal that another tenant's document exists. Multi-turn reuse should stay within the appropriate session/user and survive role revocation/deletion per policy. A LoRA adapter or changed chat template can alter computation even with the same text; include it in identity.
- **Keying and invalidation.** Cache identity includes model weight revision, tokenizer/template serialization, adapter IDs/versions, precision/quantization, relevant serving-engine version/config, and exact token IDs. Version namespaces let a prompt/model deploy cut over to a fresh cache; deletion/revocation triggers purge or natural eviction without serving stale private KV. Don't key only by raw text hash with no tenant or role context. Bound entry size/age and verify cache correctness with regression tests for token-template mismatches, long shared prefixes, tenant isolation, and eviction under pressure.
- **Rollout evidence.** Measure TTFT/prefill throughput, cache hit rate and avoided compute, memory allocated to cache versus active sequences, eviction/thrash, effect on tail latency under mixed workloads, and privacy tests with canary tenant prefixes. Keep a per-route kill switch. In a multi-model server, disjoint caches per model version avoid memory and correctness surprises.

**Follow-up twists:**

1. Two tenants have identical copies of the same purchased help-center document. Is sharing its KV safe? What if their chat template embeds a tenant-specific instruction before it?
2. Prefix cache hit rate is 95%, yet TPOT is unchanged. Explain why this can be expected.
3. A user deletes their conversation and revokes access. How do cached KV blocks and session history get invalidated?

**Red flags:** Calling prefix caching semantic caching; sharing user-specific prefixes to boost hit rate; omitting model/template/adapter/tenant from keys; ignoring memory held by idle cached blocks; treating cache reuse as authorization; no path to purge on revocation/deletion.

**Primary sources:** [SGLang: efficient execution with RadixAttention](https://arxiv.org/abs/2312.07104), [PagedAttention/vLLM](https://arxiv.org/abs/2309.06180).

---

### Q12. Diagnosing an inference latency regression

**Tags:** Staff · Diagnosis, SLIs, saturation, tail latency · 10–12 min

**Scenario:** After a routine release and an unrelated-looking traffic change, p95 TTFT at your LLM endpoint doubles while p95 TPOT is roughly stable. Later both TTFT and TPOT rise. Give a structured diagnostic using the phase model and serving telemetry, probable causes in each stage, containment, and the experiments that confirm root cause.

**Strong answer:**

- **Localize before hypothesizing.** Decompose client TTFT (arrival to first visible token) along the [Life of an LLM Call](ai-inference-life-of-a-call.md) path: client-to-gateway + gateway (auth/validation/route) + tokenization + admission/engine queue + prefix miss/prefill + post-prefill first-token work (sampling, detokenization, buffering/delivery) + egress. First-token logits come from prefill unless a separate forward pass really occurs, so do not add a "first decode" term; decode covers the remaining `output_tokens - 1` tokens. Compare p50/p95/p99 and each stage before and after; disaggregate by model revision, route, tenant, prompt-length bucket, cache-hit status, output-length bucket, GPU pool, replica, and batch/decode state. Stable TPOT implicates queue/prefill/scheduling path, not steady-state decode bandwidth. Rising both suggests broader saturation, memory pressure/preemption, degraded hardware, or a heavier workload mix.
- **TTFT-only hypotheses.** Prompt-length mix shifted toward long documents or RAG contexts; prefix-cache hit rate fell because a system prompt/template changed or cache was cold after deploy; prefill batching/chunking policy changed; a provider/model/engine upgrade made prefill kernels slower; admission queue grew due to more arrivals or fewer healthy replicas (deploy in progress, straggler rank); tokenizer change added template tokens. Check prompt token distribution and cache hit ratio before blaming GPU speed.
- **Both-rise hypotheses.** Batch concurrency grew without SLO control; KV-block utilization near capacity causes preemption, recompute, swap, or admission stalls; long output/context requests consume capacity; a noisy co-tenant or model mix changed; tensor-parallel collective delays from one slow GPU, thermal throttling, clocks, ECC; host CPU/storage/network saturated; metric artifacts from load balancer/queueing; memory fragmentation from a config change. Inspect GPU utilization/HBM bandwidth, active sequences, batch token shapes, preemptions, cache block use, queue waits, per-rank timings, and host resources rather than GPU "percent" alone.
- **Contain with evidence.** Freeze or roll back recent model/engine/config changes, shift traffic to healthy replicas or a pinned previous model, pause optional batch jobs or shed low-priority load; raising autoscaling may help genuine added capacity but not a leak/straggler/token bloat. Preserve traces and per-replica metrics before restarting. Check for data-dependent bug: accidental duplicate prompts, runaway reasoning budgets, retries amplifying load.
- **Confirm causality.** Correlate with change logs and per-cohort timelines; reproduce with captured prompt-length/concurrency mix in load tests; A/B replay fixed request traces against old/new config; isolate one suspected tenant/route; inspect stage traces and GPU counters. Fix the driver—length limit/routing, cache key/config, scheduler settings, capacity, bad rank—and add SLO gate on TTFT/TPOT/goodput for representative workload. Post-incident add high-percentile latency warmup/ramp tests, not only steady-state median.

**Follow-up twists:**

1. Only p99 TTFT spikes every few minutes, p50 and p95 normal. What request types and system behaviors would you sample first?
2. Rolling back the engine didn't help, and traffic volume is flat. Which workload-mix measurements could explain the latency rise?
3. Autoscaling adds replicas, but TTFT remains high for ten minutes. What are likely causes and what user-facing safeguard is missing?

**Red flags:** Quoting GPU utilization as diagnosis; tuning prompts as a substitute for measuring queues; restarting everything and losing evidence; treating p95 average and p99 as interchangeable; changing multiple engine knobs at once; ignoring prompt-length/cache-hit distributions.

---

### Q13. SLO-driven capacity and autoscaling

**Tags:** Staff · Capacity, SLOs, autoscaling, goodput, cold start · 10–12 min

**Scenario:** Design capacity management and autoscaling for an internal LLM platform serving several models and mixed workloads. Product targets are p95 TTFT under 800 ms and p95 TPOT under 60 ms for interactive chat; nightly batch summarization can wait. GPU utilization is already high, but users complain. What metrics drive scaling, what capacity do you reserve, and how do you keep scaling from causing outages?

**Strong answer:**

- **SLOs drive admission and capacity.** Track request rates and token distributions, TTFT/TPOT/goodput by class, queue age, prefill tokens/s, output tokens/s, active sequences, KV-block utilization, batch sizes, preemptions, and GPU availability. GPU utilization alone is not a scaling signal: it can be high while throughput is poor due to memory-bound small batches, or low while queues miss SLO because of prefill stalls or unloaded capacity. Scale on leading indicators tied to SLO—queue wait/backlog, active token demand versus measured served tokens/s, KV occupancy, TTFT/TPOT SLO burn—while keeping headroom for forecast bursts.
- **Capacity plan with distributions.** For each model/pool estimate arrival rates, prompt/output length percentiles, cache-hit rate, and service times. Use Little's Law for average concurrency and apply the chosen KV reservation policy—full p95/high-percentile context and output budgets, or incremental allocation with a watermark and preemption backstop—across admitted sequences, stating what happens when an output exceeds its estimate. Add peak factor, N+1/failure-domain headroom, and warm floor. Illustrative: 50 requests/s × average 8 s decode residency gives 400 active sequences—concurrency/memory may bind before theoretical FLOPs. Long outputs and reasoning budgets raise residency; separate offline jobs so they cannot consume all interactive capacity.
- **Architecture isolation.** Use separate GPU pools/queues per workload class or model where SLOs differ; at minimum reserved capacity, weighted fair sharing, admission caps, and preemption/load-shedding policy for batch. Place latency-sensitive models on topology that fits TPOT (fast intra-node TP, protected from cross-node congestion); batch can use pipeline/high-throughput arrangements. Pooling small models on shared GPUs may improve utilization but can create noisy-neighbor and memory coupling; choose explicit isolation vs efficiency.
- **Scaling mechanics.** Add replicas on SLO breach/forecast, but account for model-load cold starts (weights/compiled kernels may take minutes), image pulls, KV warmup, and routing warmup. Keep warm minimum capacity/pools; pre-pull artifacts; scale out ahead of predictable diurnal patterns; use queue backlog rate not just instant utilization. Scale in gradually, drain requests, preserve headroom, and avoid thrashing. Autoscaling across heterogeneous model footprints is easier with per-model pools than one generic pool. In a multi-tenant platform, quotas and admission must stop a retry storm from consuming all scale-out.
- **Graceful overload.** Before GPU is exhausted, enforce max prompt/output budgets, prioritize interactive over batch, shed or queue low-priority work with honest 429/503/eta, degrade optional model features where evaluated, and keep a tested fallback route. Do not allow unbounded queues or cold-start zero interactively. Track rejected/abandoned requests as well as served.
- **Validate and govern.** Load test with realistic prompt/output length distributions and arrival bursts against both SLOs and measure goodput/cost per successful task. Maintain dashboards by model/route/tenant, SLO alerts on burn, capacity forecast reviews, and admission configuration in version control. Success is meeting SLOs at target utilization/cost with safe headroom—not maximizing raw GPU utilization.

**Follow-up twists:**

1. GPU utilization is 95% and tokens/s is at the engine's benchmark maximum, but TTFT still misses SLO. Is more autoscaling enough? What else would you consider?
2. Traffic drops overnight. Why not scale to zero, and what is the cost of your warm floor?
3. A new model needs TP=8 and takes 6 minutes to load. How do you handle a replica failure during peak?

**Red flags:** Autoscaling on CPU/GPU utilization alone with no SLO or queue signals; ignoring KV memory and output-length skew; no cold-start plan; reusing shared pools with no isolation for strict SLO classes; no admission/load shedding; measuring utilization as success rather than goodput/cost.

---

### Q14. Serving reasoning models and highly variable output lengths

**Tags:** Staff · Output-length skew, reasoning budgets, SLO design · 8–10 min

**Scenario:** You add a reasoning model that may generate thousands of internal reasoning tokens before producing a short visible answer, depending on problem difficulty. Your existing SLO assumes a few hundred output tokens. What breaks in forecasting, latency, capacity, caching, and product behavior, and how would you serve this workload well?

**Strong answer:**

- **Make hidden work visible in the model.** Clarify with the provider/engine whether reasoning tokens are streamed, exposed separately, or hidden until final answer; whether they are billed as output; and whether an effort/reasoning budget can cap them. If hidden, a user sees a long initial silence: TTFT as perceived may equal queue+prefill+retrieval+hidden reasoning until first visible token. TPOT for visible tokens may look excellent while total latency and cost are dominated by hidden tokens. Define both first-visible latency and total completion explicitly.
- **Forecast distributions by difficulty slice.** Output tokens are not a fixed max; they are heavy-tailed and correlated with prompt type, tenant, and model effort setting. Capacity model must use distribution/p95 or capped budgets across prompt+hidden+visible output. KV cache continues to grow over all generated tokens, so long reasoning sequences consume memory and concurrency for their whole duration even if final answer is short. A p95 completion SLO and average tokens both hide tail cost.
- **Product controls and routing.** Use effort/reasoning budgets per route; expose progress/status and allow cancel; route simple intents to non-reasoning/smaller models and escalate when uncertainty or validators indicate need. Cap maximum output/hidden reasoning; set per-task/per-tenant budgets. Validate quality by task slice when reducing effort; don't silently truncate reasoning and present incomplete results as success. For batch/offline low-priority work, loosen latency and maximize throughput.
- **Serving choices.** Long decodes are compute-heavy; batching and continuous scheduling matter, but strict streaming TPOT still competes with long autonomous sequences. Speculative decoding/short draft may help only if acceptance remains decent on reasoning text and batches aren't saturated; speculative is not designed to shorten hidden thought needed for correctness. Prefix caching helps shared instructions/tool schemas but not unique reasoning tokens. Quantization gains for decode memory bandwidth need careful quality checks on reasoning-sensitive tasks. Keep reasoning-model pools or quotas separate from ordinary interactive traffic.
- **Measurement and rollout.** Track queue wait to start, time to first *visible* token, hidden reasoning token count where observable, total tokens, visible TPOT, completion latency p50/p95/p99, KV memory/time, success/quality per effort level, first-pass validation, cancellations after long waits, cost per solved task. Set SLO and alerts around completion success, not just stream smoothness. Roll out effort policies and model versions with eval/canary because quality and token usage can shift materially.

**Follow-up twists:**

1. Visible TPOT is 25 ms/token, but customers complain about latency. What additional number would you put on the dashboard, and how might the UI change?
2. Reasoning tokens are hidden and billed at output rate. Finance sees spend triple on the same request count. Which controls and routing choices would you propose?
3. Should a strict interactive SLO require reasoning tokens to stream? What are the product and security tradeoffs of exposing internal reasoning?

**Red flags:** Treating visible output length as total generation; averaging hidden tokens across mixed tasks; autoscaling on visible token throughput only; uncapped reasoning effort for every request; promising TTFT from prefill alone; ignoring quality loss when forcing low reasoning effort.

---

## Design Round: Self-Hosted Multi-Tenant Inference Platform

**Tags:** Staff · 40–45 min · GPU platform architecture, model serving, SLOs, tenancy, operations

### Prompt

You are the staff engineer owning an internal inference platform for a B2B SaaS company. Product teams deploy open-weight models—from roughly 8B dense models to 70B-class dense and sparse MoE models, plus tenant-specific LoRA adapters—on a mix of single-GPU and eight-GPU servers. Workloads include low-latency interactive chat, long-document RAG prompts, streaming assistants, and delay-tolerant batch summarization. Enterprise contracts impose tenant isolation, regional processing, retention, and deletion obligations. Design the platform: GPU pools, request routing and admission, model registry, scheduling, KV management, tenancy, autoscaling, observability, rollout, and cost controls. How do you know it is working?

### Clarifying assumptions

Ask about SLOs by workload tier, prompt/output length distributions, arrival patterns, models and precision, hardware/interconnect, regions and data classes, approved tenant sharing, team ownership of model quality, and budget/chargeback model. For the answer below, assume:

- 8-GPU nodes have high-bandwidth intra-node links and slower inter-node networking; some single-GPU pools serve small replicated models.
- Interactive chat targets p95 TTFT under 800 ms and p95 TPOT under 60 ms. Batch summarization can tolerate minutes to hours.
- Product teams choose and evaluate models and own prompts/tool logic; the platform owns model serving, capacity, isolation, scheduling, rollout of inference artifacts, and infrastructure SLOs.
- No tenant's private KV state, cached prefixes, adapters, or telemetry may be served to another tenant without explicit contract/approval.

### Reference architecture

```mermaid
flowchart TD
    A["Tenant apps and SDKs"] --> B["Regional API gateway<br/>auth, tenant, quotas, trace context"]
    B --> C["Admission and request router"]
    C --> D["Per-model and SLO-class queues"]
    D --> E["Inference scheduler"]
    E --> F["Replicated small-model GPU pools"]
    E --> G["Tensor/pipeline parallel pools<br/>for large dense models"]
    E --> H["Expert-parallel MoE pools"]
    E --> I["Batch and low-priority pool"]
    F --> J["Paged KV cache<br/>tenant-scoped prefix cache"]
    G --> J
    H --> J
    K["Model, adapter, tokenizer and<br/>kernel registry"] -.-> F
    K -.-> G
    K -.-> H
    L["Capacity planner and autoscaler"] -.-> E
    E -. "per-step, per-rank, usage records" .-> M["Traces, goodput, quality, cost"]
    J -. "memory and eviction metrics" .-> M
```

### 1. Workload contract and routing

- Publish an internal inference API that captures model family/revision, input/output contracts, streaming events, tool/structured-output requirements, tokenizer/template bundle, requested SLO class, tenant identity, data region, and usage metadata. Product teams own semantic prompts/evals; the platform owns the serving bundle and reports performance/cost.
- Classify requests into SLO/resource classes—interactive short chat, long-prompt/RAG, streaming long-output/reasoning, offline batch. Use separate pools or reserved capacity where SLOs or memory profiles conflict. The router maps an approved model/experience to a serving pool, not to arbitrary hardware chosen by a client.
- Version the **model serving bundle**: base weights checksum/revision, tokenizer/chat template, positional/context config, precision/quantization recipe, adapters, tokenizer-aware engine settings, kernel/runtime version, and compatibility evidence. A model name alone is not a deployable identity. Maintain a catalog with hardware requirement, context limit, SLO class, region, owner, and rollback bundle.

### 2. GPU pools and placement

- **Small dense models:** replicate whole models on single-GPU or multi-GPU data-parallel replicas behind a load balancer. Packing multiple small models on a GPU can improve utilization but couples memory/failure domains; do it only with admission headroom and measured tail latency. Scale replicas for throughput.
- **Large dense models:** fit with tensor parallelism inside fast intra-node links; size TP for both weights and KV headroom at target concurrency. Use pipeline parallelism across slower links or for throughput-oriented batch with microbatches, accepting bubbles/latency. Keep previous bundle replicas warm for rollback.
- **MoE models:** use expert parallelism (often with TP/replication), place communicating groups on fast fabric, balance hot experts, and monitor all-to-all congestion and per-expert load. Avoid judging capacity from active parameters alone.
- **Batch pool:** dedicate GPUs/queues to offline batch, or use a preemptible class that never evicts interactive sequences. Larger batches and alternate parallel placement maximize tokens per GPU-dollar when deadlines are loose.
- **Adapters:** keep tenant-specific LoRAs in an access-controlled artifact registry tied to compatible base/tokenizer/template versions. The platform selects the adapter server-side from tenant identity, tracks its memory/load state, caches it per tenant/version, and supports per-tenant canary/rollback. Rarely used adapters may cold-load; SLOs/pricing reflect that. Never let one tenant reference another's adapter.

### 3. Admission, scheduling, and KV memory

- **Admission is a policy choice about how much KV to promise before output length is known.** Estimate prompt tokens after template/tools, then choose and state the policy: full prompt + documented output/reasoning-budget reservation minimizes tail risk but holds capacity for outputs that never arrive; incremental block allocation with an output estimate or watermark packs more work into HBM but exposes the pool to longer-than-expected outputs; preemption/recompute is the backstop when either guess is wrong. Pick the policy per SLO/tier from measured output distributions, hold explicit headroom, and enforce per-tenant/model/tier quotas, concurrency, and context caps. Return explicit backpressure or queue low-priority/batch work when the chosen policy says no. The tradeoffs and a numeric decision example are in [KV Cache Management](ai-inference-kv-cache.md); do not present one reservation algorithm as universal.
- **Continuous batching with SLO-aware chunked prefill.** Schedule iteration by iteration; add/remove sequences dynamically; chunk long prefills so they do not freeze TPOT for running decodes. Age/fair-share queues so large tenants and long prompts do not starve others. Per-model engine configs set maximum concurrent tokens/batch sizes and prefill token budget from benchmarks against TTFT/TPOT, not defaults alone.
- **Paged KV with bounded eviction policy.** Allocate KV blocks on demand; prefix caches are scoped by tenant/trust domain and serving bundle identity. Keep headroom for cache blocks versus active sequences; LRU/TTL/size thresholds and per-tenant cache quotas prevent idle history from crowding out live decode. Under memory pressure, prefer explicit backpressure and bounded graceful degradation over hidden global preemption storms; define swap/recompute behavior and never let it silently corrupt state.
- **Advanced serving only with evidence.** Evaluate speculative decoding for low-batch strict-TPOT routes with acceptable acceptance; consider disaggregated P/D when mixed long prompts hurt TPOT and fast KV transfer is available; shard or compress KV only with quality validation. Each adds a failure domain and operational burden—roll it out per pool with before/after goodput and quality.

### 4. Tenancy, privacy, and security

- Derive tenant/user identity from authenticated credentials. Authorization for applications/tools stays server-side; the inference platform enforces model/adapter entitlements, quotas, and data-region routing. Isolate tenant queues, adapter artifacts, KV caches/prefix state, traces, usage records, and logs; revisit physically separate pools/keys for premium/regulated tenants. Raw prompts/outputs are sensitive: default traces are metadata/usage, with governed opt-in content capture.
- Region-pin data-plane resources, model artifacts/adapters, KV and caches, telemetry, and backups per contract. Fail closed or degrade honestly rather than silently crossing a regional boundary. Apply retention/deletion to session KV/cache, adapter artifacts, logs and eval data; revocation terminates or re-authorizes resumable tasks.
- Content/tool security remains the product's responsibility with platform capabilities as defense in depth. Sandboxes and least privilege belong to the application/tool runtime; the inference layer must not reuse one tenant's private KV state for another even with identical text unless explicitly designed and authorized.

### 5. Capacity, reliability, and autoscaling

- Track per-pool goodput and SLOs: TTFT, TPOT/ITL, queue wait, rejected requests, prefill/decode throughput, active tokens, KV-block utilization, batch sizes, preemptions, host/GPU saturation, and per-rank straggler waits. Scale on SLO/queue and token-demand signals with predictive diurnal schedules, not GPU utilization alone.
- Account for cold start. Model loading, kernel compilation/warmup, cache warm-up, and routing can take minutes; keep warm floors for interactive tiers, pre-pull/version artifacts in regional caches, and roll new replicas into service only after warmup probes. Scale in by draining requests and retaining failover headroom.
- Build N+1/replica redundancy at the failure-domain level. A TP/PP group is one replica whose GPUs fail together; a single slow rank affects all tokens. Detect stragglers/ECC/thermal events, cordon/restart the whole group, route to healthy replicas, and shed/queue low-priority work if capacity is lost. Protect against retry amplification with bounded retries at the caller and admission control here.
- Have kill switches and graceful degradation per model/pool/route: stop admitting, reduce batch, disable optional acceleration, serve an evaluated smaller/fallback model or return honest overload. Never silently lower quality or disable tenant isolation to keep a throughput target.

### 6. Observability, evaluation, and change management

- Propagate trace context from API through queue, prefill/decode scheduling, KV allocation, and streaming. Record queue wait, prefill/transfer/decode timing, engine/bundle version, token counts, cache hits, batch shape/rank timing (sampled), and model/provider errors without exposing raw tenant content.
- Product teams evaluate task quality/safety for the model/adapters they own. The platform gates driver/kernel/engine/quantization/artifact changes with representative performance benchmarks and task quality checks supplied or agreed with owners. Keep model artifacts immutable and signed by checksum; registry promotion moves the whole compatible bundle.
- Roll out serving-engine or kernel upgrades through shadow/warm canary replicas or low-risk routes, compare TTFT/TPOT/errors/quality/cost, and keep the old pool warm for rollback. Draining long-running streams is explicit. Schema/config changes (tokenizer, template, RoPE scaling, KV precision) invalidate caches and may change behavior; treat them as releases, not flags.

### 7. Economics and success measures

Attribute GPU-seconds/tokens and memory/cache usage per tenant, feature, model, and bundle; showback/chargeback reconciles reserved, idle high-priority headroom, and utilization. Optimize goodput per dollar and cost per verified successful task, not raw GPU utilization. Levers: right-size replicas and batch placement, continuous batching tuned against SLOs, prefix reuse where safe, evaluated quantization, cache-aware routing, offloading suitable batch work, and retiring unused models/adapters. Report platform SLOs (availability of admitted requests, performance by class), tenant fairness/isolation evidence, change failure/rollback rate, capacity forecast accuracy, and unit cost trends.

### Follow-up constraints

1. **Demand grows 10× in six months while budget grows 3×.** Which levers and architecture changes would you sequence, and what quality evidence gates each?
2. **An enterprise customer demands dedicated GPUs, keys, and in-region deletion.** Which parts of the architecture become a dedicated cell, and how does the control plane route to it?
3. **A GPU generation with a new low-precision format arrives.** What must the registry, quantization pipeline, kernel stack, benchmarks, and rollout plan support before adoption?
4. **A single MoE model consumes half the fleet and its p95 TPOT drifts upward without a deploy.** Walk through diagnosis using scheduler, expert load, fabric, and workload telemetry.
5. **A product team wants to route on raw tokens-per-dollar from an external benchmark.** What workload-specific evidence do you require instead?

Score the design with the eight-dimension [scoring rubric](ai-production-interview-questions.md) in the production question bank, adding inference-specific checks for resource-bound analysis, KV/throughput accounting, topology, and numerical quality gates.

---

## Rapid-Fire Oral Round

Use these for 60–90 second closed-book answers before interviews. If an answer feels like a slogan, return to the corresponding scenario for the mechanism, math, and caveat.

| Prompt | Answer you should be able to give |
|---|---|
| Why is prefill usually compute-bound while small-batch decode is usually memory-bound? | Prefill reuses weights over many prompt tokens; small-batch decode moves weights plus growing KV to produce one token per sequence. Batching decode raises intensity. Treat that as a strong default, not a law: prompt length, batch shape, kernels, communication, and runtime can shift the binding resource, so confirm with the roofline and measurements. |
| Rough FLOPs per token for a dense model? | About `2 × active parameters`, plus attention work growing with context; effective hardware throughput is lower than peak. |
| State TPOT from TTFT and total latency. | For constant-rate idealization, `TPOT ≈ (end-to-end − TTFT) / (output_tokens − 1)`; inspect per-token gaps and tail stalls too. |
| Write the KV-cache per-token formula. | `2 × layers × KV_heads × head_dim × bytes_per_KV_element` for standard MHA-style cache. Generated tokens count too. |
| Name three ways to shrink KV. | Fewer KV heads (GQA/MQA), MLA/low-rank compression, KV quantization—plus bounded-window or recurrent-state architectures with quality/recall tradeoffs. |
| Does PagedAttention compress KV? | No. It reduces fragmentation/over-reservation and enables block sharing; bytes per token stay roughly the same. |
| Does FlashAttention remove quadratic cost or KV cache? | No. It avoids large HBM intermediates via tiling/online softmax for exact attention; FLOPs remain quadratic in the attention component and KV still grows. |
| Continuous versus static batching? | Continuous adds/removes sequences every token iteration; static waits for a batch's longest request and wastes slots/queues short work. |
| Why chunk a long prefill? | Limit how long a long prompt stalls active decodes, protecting TPOT and smooth token streaming; may raise that prompt's TTFT. |
| When does speculative decoding help? | Underutilized decode, high acceptance, cheap proposals; not compute-saturated large batches or prefill. Correct acceptance preserves target distribution. |
| Weight-only quantization main effect? | Less weight memory and decode bandwidth, often helped at low/medium batch; compute-bound prefill and KV bytes need separate levers. |
| What does GQA change? | Fewer KV heads than query heads; smaller KV cache/read traffic, usually better quality than MQA at moderate savings; typically trained that way. |
| What does MLA change? | Compresses K/V into cached low-rank latents plus positional components and reconstructs for attention; smaller cache, architecture-specific kernels. |
| MoE: total versus active parameters? | Weight capacity tracks total experts; compute per token tracks selected experts; add all-to-all and load imbalance. Don't size memory from active parameters. |
| Tensor versus pipeline parallelism? | TP splits every layer and pays frequent collectives (needs fast links); PP splits layers into stages with lower bandwidth and pipeline bubbles/microbatches. |
| Why P/D disaggregation? And its tax? | Independently scale/isolate compute-heavy prefill and latency-sensitive decode; pay KV transfer latency/bandwidth, pool-balancing, and failure complexity. |
| Prefix caching versus semantic caching? | Prefix caching reuses exact token-prefix KV under identical model/template/precision/adapter; semantic similarity does not reuse attention KV. Scope by tenant. |
| RoPE versus ALiBi? | RoPE rotates Q/K by position for relative-offset behavior; ALiBi biases scores by distance. Long-window claims need task-specific effective-context evaluation. |
| What breaks when reasoning tokens are hidden? | Perceived first token and total latency/cost include hidden generation; output budgets and KV occupancy are much larger/unpredictable. Cap effort, route, measure, expose progress. |
| What signals drive inference autoscaling? | SLO queue/backlog, token demand versus served capacity, KV occupancy/preemption, goodput headroom, with cold-start/predictive warm floors—not GPU utilization alone. |

---

## Readiness Checklist

- [ ] I can derive weights, KV-cache, FLOPs, concurrency, and cost from stated assumptions, and identify the binding resource before proposing a fix.
- [ ] I can compute GQA/MQA/MLA KV footprints and explain paged allocation, prefix reuse, quantization, eviction, and their limits.
- [ ] I can explain prefill/decode interference, continuous batching, chunked prefill, fairness, and the TTFT–TPOT–throughput tradeoff.
- [ ] I can explain weight/activation/KV quantization separately and design a quality-and-performance gate for release and rollback.
- [ ] I can reason about FlashAttention, PagedAttention, prefix caching, and speculative decoding without treating any as a free speedup.
- [ ] I can compare dense, MoE, sliding/hybrid, and recurrent architectures on memory, active compute, communication, quality, and serving complexity.
- [ ] I can explain RoPE/ALiBi/context extension and design effective-context evals beyond a single needle test.
- [ ] I can choose tensor, pipeline, data, expert, and sequence parallelism from model size, traffic, topology, and SLO evidence.
- [ ] I can decide when disaggregated prefill/decode or multi-LoRA serving pays for its complexity, and when simpler chunked batching wins.
- [ ] I can define an SLO-driven scheduler/admission/autoscaling design with cold-start, overload, straggler, and failure-domain behavior.
- [ ] I can diagnose a latency or throughput regression from stage traces, workload distributions, memory, batch/rank, kernel, and routing telemetry.
- [ ] I can explain resource and quality tradeoffs for long reasoning outputs and quantify goodput/cost per successful outcome.
- [ ] I can connect model architecture choices to staff-level product and platform consequences without hiding uncertainty behind benchmark names.

---

## Primary Sources and Further Reading

These are primary papers for the mechanisms discussed here. They describe specific model families, hardware at their publication time, and experimental setups; treat their speedup numbers as evidence to reproduce, not universal guarantees. Verify current serving-engine documentation and your hardware's measured performance before making production decisions.

**Transformer foundations and architecture:**

- [Attention Is All You Need](https://arxiv.org/abs/1706.03762) — original Transformer and scaled dot-product attention.
- [GLU Variants Improve Transformer](https://arxiv.org/abs/2002.05202) — SwiGLU/GeGLU gated feed-forward networks.
- [Root Mean Square Layer Normalization](https://arxiv.org/abs/1910.07467) — RMSNorm.
- [RoFormer: Rotary Position Embedding](https://arxiv.org/abs/2104.09864), [Train Short, Test Long with ALiBi](https://arxiv.org/abs/2108.12409), and [YaRN efficient context window extension](https://arxiv.org/abs/2309.00071).
- [Mamba: Linear-Time Sequence Modeling with Selective State Spaces](https://arxiv.org/abs/2312.00752) — representative state-space architecture; serving quality/caching differs from standard attention.

**Attention and KV-cache efficiency:**

- [Fast Transformer Decoding: One Write-Head Is All You Need](https://arxiv.org/abs/1911.02150) — MQA.
- [GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints](https://arxiv.org/abs/2305.13245).
- [DeepSeek-V2](https://arxiv.org/abs/2405.04434) — includes Multi-head Latent Attention and KV-cache analysis.
- [FlashAttention](https://arxiv.org/abs/2205.14135) and [FlashAttention-2](https://arxiv.org/abs/2307.08691) — IO-aware exact attention.
- [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180) — vLLM and KV paging.
- [SGLang: Efficient Execution of Structured Language Model Programs](https://arxiv.org/abs/2312.07104) — RadixAttention and prefix-cache reuse.

**Serving, scheduling, and parallelism:**

- [Orca: A Distributed Serving System for Transformer-Based Generative Models](https://www.usenix.org/conference/osdi22/presentation/yu) — continuous/iteration-level batching.
- [DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving](https://arxiv.org/abs/2401.09670).
- [Megatron-LM: Training Multi-Billion Parameter Language Models Using Model Parallelism](https://arxiv.org/abs/1909.08053) — tensor-parallel foundations.
- [GPipe: Easy Scaling with Micro-Batch Pipeline Parallelism](https://arxiv.org/abs/1811.06965) — pipeline parallelism/bubbles.
- [Switch Transformers](https://arxiv.org/abs/2101.03961) and [Mixtral of Experts](https://arxiv.org/abs/2401.04088) — MoE routing, capacity, and serving considerations.

**Quantization and speculative decoding:**

- [LLM.int8()](https://arxiv.org/abs/2208.07339), [SmoothQuant](https://arxiv.org/abs/2211.10438), [GPTQ](https://arxiv.org/abs/2210.17323), and [AWQ](https://arxiv.org/abs/2306.00978) — representative weight/activation quantization methods; precision, kernels, and quality differ.
- [Fast Inference from Transformers via Speculative Decoding](https://arxiv.org/abs/2211.17192) and [Accelerating Large Language Model Decoding with Speculative Sampling](https://arxiv.org/abs/2302.01318).
- [Medusa: Simple LLM Inference Acceleration Framework with Multiple Decoding Heads](https://arxiv.org/abs/2401.10774) and [EAGLE: Speculative Sampling Requires Rethinking Feature Uncertainty](https://arxiv.org/abs/2401.15077) — draft-head alternatives.
