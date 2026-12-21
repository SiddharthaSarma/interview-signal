# KV Cache Management

The key-value (KV) cache makes autoregressive decoding practical: rather than recomputing attention over the whole prefix for each new token, the model stores each layer's keys and values and reads them back. That trade turns compute into memory — resident bytes grow with every token in flight, and every decode step re-reads them. KV cache management decides which state lives where, for how long, in what precision, and on which device.

Read this chapter after the prefill-versus-decode treatment in [Life of an LLM Call](ai-inference-life-of-a-call.md) and the attention basics in [LLM Fundamentals](ai-llm-fundamentals.md). Its mechanisms connect downward to the kernels and numeric formats in [Kernel Engineering and Quantization](ai-inference-kernels-quantization.md), forward to the request-level policies in [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md), and across to [Dense, Sparse and MoE Serving](ai-inference-dense-sparse-moe.md), where weight residency and expert routing reshape the same memory budget. The [AI Inference Infra Overview](ai-inference-overview.md) gives the chapter map and suggested reading paths.

## Table of Contents

1. [Where the KV budget goes](#where-the-kv-budget-goes)
2. [Paged KV memory and block tables](#paged-kv-memory-and-block-tables)
3. [Prefix caching and RadixAttention](#prefix-caching-and-radixattention)
4. [Sharing KV safely](#sharing-kv-safely)
5. [Eviction compression quantization and offloading](#eviction-compression-quantization-and-offloading)
6. [Recompute versus swap and migration](#recompute-versus-swap-and-migration)
7. [Cache-aware scheduling and KV-aware routing](#cache-aware-scheduling-and-kv-aware-routing)
8. [Long context changes the arithmetic](#long-context-changes-the-arithmetic)
9. [Worked example sizing a 70B GQA cache](#worked-example-sizing-a-70b-gqa-cache)
10. [Metrics and admission control](#metrics-and-admission-control)
11. [Failure modes and anti-patterns](#failure-modes-and-anti-patterns)
12. [Lab and diagnostic checklist](#lab-and-diagnostic-checklist)
13. [Practice questions](#practice-questions)
14. [Sources and further reading](#sources-and-further-reading)

---

## Where the KV budget goes

For standard multi-head, grouped-query, and multi-query attention (MHA, GQA, MQA):

**KV bytes per token = 2 × L × H_kv × d_head × b**

Here **2** is one key and one value vector per layer; **L** layers cache attention state; **H_kv** is key/value heads (fewer than query heads in GQA and MQA — using query heads is the most common sizing bug); **d_head** is head dimension; **b** is bytes per element (2 BF16/FP16, 1 FP8/INT8, ~0.5 INT4 plus scales). These are bytes **per token per sequence**: multiply by prompt plus generated tokens and concurrent sequences, not output tokens alone. MLA, linear-attention, and recurrent layers differ; see the [staff guide](ai-staff-llm-inference.md) and [Napkin Math](ai-inference-napkin-math.md).

KV is written at prefill, grows one token's worth per decode step, is read in full by each layer's attention every step, then is freed, cached, or reclaimed.

```mermaid
flowchart LR
    A["Prefill: allocate blocks, write KV"] --> B["Decode: append token, read context KV"]
    B --> C{"Finished?"}
    C -- "no" --> B
    C -- "yes" --> D["Release block references"]
    D --> E{"Reusable prefix?"}
    E -- "yes" --> F["Keep in prefix cache"]
    E -- "no" --> G["Free pool"]
    F -- "pressure" --> H["Evict or offload idle blocks"]
```

Every decode step, each active sequence reads its whole cached context, so aggregate KV reads are roughly `bytes/token × sum of active context lengths`. Weights dominate at small batch; KV reads become first-order as batch or context grows. The [worked example](#worked-example-sizing-a-70b-gqa-cache) puts KV at about 46% of bytes read per step in a full four-GPU pool of 8K sequences.

## Paged KV memory and block tables

Early serving systems reserved a contiguous KV buffer sized to each request's maximum length, wasting **reserved slots** for tokens never generated, **internal fragmentation** when sequences ended far below reservation, and **external fragmentation** from variable allocations. In the PagedAttention paper's profiling, prior systems stored actual token states in only 20.4%–38.2% of their KV memory — its experimental finding, not a universal constant.

PagedAttention borrows virtual memory. A KV pool splits into equal-sized **physical blocks** (16 tokens each for illustration). A request's **block table** maps logical blocks to physical block IDs and records filled positions. Blocks are allocated on demand as prefill and decode append; attention gathers keys and values via the table, not contiguous storage. Reference counts enable sharing; copy-on-write duplicates a shared partial block before one sequence writes it. [Engine Surgery](ai-inference-engine-surgery.md) builds a block manager from scratch.

| Aspect | Contiguous max-length reservation | Equal-sized paged blocks |
|---|---|---|
| Future tokens | Maximum reserved up front | Allocate as tokens arrive |
| Internal fragmentation | Up to the full reservation | Only unused tail of last block |
| External fragmentation | Variable allocations leave holes | None between fixed-size blocks |
| Sharing | Copies or special cases | Map many logical blocks to one block |
| Main cost | Waste limits batch size | Block tables, gather overhead, metadata |

With 16-token blocks, a 500-token sequence uses 32 blocks (512 slots): 12 unused positions, 2.4% overhead; 1,000 tokens use 63 blocks (1,008 slots), 0.8%; 8,192 tokens divides exactly. Average tail slack is about half a block per sequence, so many short requests waste more than a few long ones. Smaller blocks cut rounding waste but add bookkeeping and can hurt kernel efficiency; the paper studies that tradeoff. Check the served block size in engine logs.

**Paged KV is not compression**: bytes per token are unchanged; it removes waste and enables sharing. Admission still bounds how many blocks a growing sequence may consume (see [metrics and admission](#metrics-and-admission-control)).

## Prefix caching and RadixAttention

If two requests begin with identical token IDs under the same model bundle, their prefix keys and values are identical. A **prefix cache** keeps computed KV blocks after a request finishes so a later request reuses them and prefills only the uncached suffix — exact-token reuse, not semantic or response caching.

vLLM's documentation describes Automatic Prefix Caching as reusing **the longest run of full blocks at the prompt start already cached**. Each block's hash covers every token before it, so a prompt differing at one token invalidates that block and all later blocks even if later text matches; hits are block-aligned and position-sensitive. At the time of writing it is enabled with `enable_prefix_caching=True`.

SGLang's RadixAttention is broader. The runtime retains KV for prompts **and generated results** in a radix tree keyed by token sequences, supporting prefix search, insertion, reuse, and eviction. Its LRU policy evicts the least-recently-used leaf first, so common ancestors survive until they become leaves; running requests' reference counts protect their nodes. Multi-turn history, branching agent trajectories, and multiple samples of one prefix all share state. SGLang's paper also describes **cache-aware scheduling** favoring requests with longer matched prefixes to avoid thrash.

| Mechanism | Reused | Keyed by | Shines when | Watch out |
|---|---|---|---|---|
| Block prefix cache (vLLM APC) | Completed full blocks at prompt start | Token-ID hash chain plus model bundle | Shared system prompts, RAG preambles, templates | One differing token forfeits that block and later ones |
| Radix tree cache (RadixAttention) | Prompt and generated prefixes across calls | Token-sequence radix tree plus model bundle | Multi-turn chat, agents, branching, best-of-N | Idle blocks compete with active KV; unique prompts thrash |

**Illustrative calculation** with the worked example's 70B GQA layout (320 KiB/token): 48 concurrent requests share a 10,000-token preamble, then add 200 unique prompt tokens and up to 500 output tokens each. Without sharing, each preamble is 3.28 GB of KV, so 48 copies need 157 GB — more than the 120 GB pool — and prefilling them costs about 67 PFLOP, roughly 38 s of GPU time at 1.78 PFLOP/s effective. Sharing one 3.28 GB preamble copy, with about 11 GB of unique prompt-plus-output suffixes, means only 200 unique prompt tokens per request need prefill — about 1.3 PFLOP, under one second. Decode still reads full context every step, so prefix caching improves **TTFT, prefill throughput, and capacity**, not TPOT.

## Sharing KV safely

Cache identity covers everything that changes computation: model weights and revision, tokenizer and chat-template serialization, adapters, positional configuration, KV precision, and cache version; private data needs a tenant namespace. A system prompt or tool schema genuinely shared by unrelated users may be reusable if non-sensitive and approved. Tenant documents, conversation history, private few-shot examples, credentials, and authorization-scoped prefixes must not cross trust boundaries. Scope multi-turn reuse to its session, provide purge paths for deletion or revocation, and move model cutovers to a fresh namespace. A cache hit is not authorization: reuse must never expose another tenant's KV or reveal through timing that a private prefix exists. [Inference Gateways and Streaming](ai-inference-gateway-serving.md) covers tenant policy; the [staff guide](ai-staff-llm-inference.md) drills privacy scenarios.

## Eviction compression quantization and offloading

When active KV, cached blocks, and reservations approach the pool limit, these levers differ in what they free and what they cost.

| Lever | Frees HBM | Cuts decode KV bytes | Cost or risk | When reasonable |
|---|---|---|---|---|
| Evict idle prefix blocks | Yes, immediately | No | Later miss and recomputation | Prefix unlikely to recur soon |
| Preempt and swap KV to host or peer | Yes | Temporarily | Link and host memory; transfer latency | Long contexts, idle links, saturated compute |
| Quantize KV, for example FP8 | Roughly 2× KV capacity | Roughly 2× if kernels read quantized state | Accuracy, calibration, kernel support | Memory- or KV-bandwidth-bound, quality validated |
| Evict tokens or bound attention | Yes | Yes | Recall loss; not exact attention | Bounded-memory tasks, not exact retrieval |

Preemption may also recompute instead of swapping (next section); when no lever frees capacity fast enough, the remaining option is to queue or reject new work.

**Evicting cached prefixes.** SGLang's documentation describes the mechanics: when the pool is full, the radix cache evicts cached prefixes. Only **evictable leaves** count — nodes with KV present, unlocked by in-flight requests, and not shadowed by a child that still holds KV; the root never goes. A policy scores candidates and evicts the lowest score; once a leaf goes, its parent may become a leaf, so reclamation walks from branch tips toward the root. The policy only scores: it does not decide how much to free and cannot pin KV — a protected node is still evicted if reclaiming everything else is insufficient. LRU is the default; alternatives trade recency for hit frequency, reuse history, or request priority.

**Compressing inside a sequence.** Token-eviction heuristics keep recent tokens plus those with high accumulated attention mass; sliding-window attention bounds lookback per layer; MLA stores a compressed latent plus positional components instead of full K/V heads. These are lossy or architecture-specific and need recall-heavy slice evaluation (copying, needle retrieval, long-document QA); compression only pays if the attention kernel consumes it directly.

**KV quantization.** FP8, INT8, or INT4 KV cuts bytes per token — about 2× for FP8 over BF16 before scales and metadata. vLLM's documentation describes FP8 KV cache with per-tensor or per-attention-head scales: default scales of 1.0 need no calibration, while calibrated scales can be estimated from a dataset; some attention backends run attention in the quantized domain with queries quantized too. Dequantizing before attention can erase bandwidth savings, and naive per-tensor scaling may mishandle outlier channels. Validate task metrics at production lengths, not only short prompts; see [Evaluation](ai-evaluation.md) and [Kernel Engineering and Quantization](ai-inference-kernels-quantization.md).

**Offloading and tiered caches.** vLLM's KV offloading guide describes an `OffloadingConnector` that extends the prefix cache by offloading **completed** KV blocks to larger, slower tiers — pinned CPU host memory plus optional secondary tiers — and promoting hits back to GPU on demand. GPU-to-CPU copies use asynchronous DMA alongside compute; in tiered setups the CPU tier stages secondary-tier traffic. Per-request caps can limit how many tokens reload from offload, recomputing the rest. It targets reusable prefix blocks, not faster active decode: host-link bandwidth, latency, host memory, promotion policy, and hit rate decide whether offload pays, and a working set that misses constantly only pays extra copies. Parts are marked experimental at the time of writing; verify status for your version.

## Recompute versus swap and migration

Under pressure an active sequence can be **preempted**: blocks are reclaimed and later KV is rebuilt by replaying prompt plus generated tokens (**recompute**) or restored from saved blocks (**swap**). Moving KV is the same primitive as **migration** between engines for KV-aware routing or prefill-decode disaggregation.

- **Transfer:** `t_transfer ≈ S_KV / BW_effective + fixed overhead`, where `S_KV = tokens × bytes/token`; effective bandwidth depends on contention and transfer granularity.
- **Recompute:** `t_rebuild ≈ (2 × N_active × T_rebuild) / F_effective` plus attention and kernel overheads; `T_rebuild` includes generated tokens.

With 320 KiB/token, an 8K sequence holds 2.68 GB. At an illustrative 24 GB/s effective host link, one-way transfer is about 112 ms and a write-then-read round trip about 224 ms. Recomputing 8K tokens costs about 1.15 PFLOP of weight math — about 0.64 s at 45% of peak on four H100-class GPUs, or 0.29 s at peak. On an idle link, moving a long context can beat rebuilding. But 40 such preemptions mean 107 GB of host traffic (about 4.5 s) competing with decode bandwidth, while recomputation burns roughly 26 s of GPU time that live traffic also needs.

Short sequences reverse this: fixed latency, launch overhead, and fragmented small copies inflate transfer cost, while rebuilding is cheap. The PagedAttention paper reports swapping had excessive overhead at small block sizes, recomputation was more efficient there, swapping at large block sizes, and comparable end-to-end performance at medium block sizes of 16–64 in its setup.

**Migration** adds layout constraints: the destination must accept model revision, adapters, precision, head sharding under tensor parallelism, block format, and positional metadata, and transfer sits on the critical path. A 1K-token prefix is 335 MB — about 13 ms at an illustrative 25 GB/s versus roughly 80 ms to recompute at 45% of peak. Prefill-decode disaggregation makes KV transfer a first-class path ([Distributed Inference and Parallelism](ai-inference-distributed.md)); KV derives from user input, so it crosses trust boundaries only within policy.

## Cache-aware scheduling and KV-aware routing

Inside one engine, the scheduler picks requests each iteration under a KV budget. Prefix reuse is not automatic: interleaving unrelated prompts evicts cached blocks before reuse. SGLang's paper favors waiting requests with longer matched prefixes, raising hit rate at the risk of starving unmatched work; priority, output caps, and prefill/decode mixing interact. [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md) covers the machinery.

Across replicas, a KV-aware router picks an engine from live load plus cached-prefix knowledge. SGLang's router README at the time of writing describes a slim KV-aware router choosing an engine by live load, global KV-cache prefix match, or session affinity, with prefill-decode disaggregation support. Its default `power_of_two` policy samples two engines and takes the less loaded; `cache_aware` prefers the engine holding the longest cached prefix above a matched-token threshold and optional ratio, with load still part of admission. Admission limits cover in-flight and waiting requests, pending prefill tokens, running usage, and KV usage. Names and flags change by release; the pattern is durable.

```mermaid
flowchart TD
    A["Tokenized request reaches router"] --> B{"Long cached prefix on healthy engine?"}
    B -- "yes, within limits" --> C["Route to holder: share blocks, prefill suffix"]
    B -- "no or overloaded" --> D["Pick engine by load and KV headroom"]
    C --> E{"Reserve prompt plus output budget?"}
    D --> E
    E -- "yes" --> F["Admit; decode appends blocks under pressure policy"]
    E -- "no" --> G["Queue, cap output, route elsewhere, or reject 429"]
```

| Policy | Primary signal | Wins when | Fails when |
|---|---|---|---|
| Round robin or least loaded | Queue depth, running requests | Prompts mostly unique | Long shared preamble: every engine pays full prefill |
| Prefix or cache aware | Cached prefix length per engine | Long shared prompts, RAG preambles, templates | Popular prefix sends all traffic to one holder |
| Session affinity | Session or conversation ID | Multi-turn chat, agents growing history on one engine | Skewed or reconnecting sessions; failover loses cache |
| KV-aware plus migration | Prefix match plus transfer cost | Long prefixes, disaggregated prefill/decode pools | Transfer or layout overhead exceeds rebuild time |

Affinity and load balance pull in opposite directions. A healthy router bounds affinity's queueing penalty — spilling when the holder is full, slow, or short on KV — and reports how often the preferred engine was overloaded. Warm replicas for hot prefixes or partition affinity by tenant or session. For autoscaling, KV utilization, pending prefill tokens, and queue wait beat GPU utilization alone; [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md) covers capacity planning.

## Long context changes the arithmetic

At 320 KiB/token, sequence KV is 2.68 GB at 8K, 10.74 GB at 32K, and 42.95 GB at 128K; the worked example's pool holds 44, 11, and 2 full-length sequences. Full-attention prefill cost includes an attention term growing with prompt length squared, so TTFT rises faster than prompt length; decode reads growing KV every step, so latency and KV bandwidth climb while weights stay constant. FlashAttention-style kernels cut activation memory and HBM traffic for attention, not KV size. Long shared preambles make caching and offload more valuable; long unique prompts thrash the cache. KV quantization and token eviction grow riskier at length because low-attention-mass distant tokens may be what retrieval or summarization needs. A declared context window is a positional and capacity limit, not a quality guarantee. Isolate long-context traffic in its own pool or admission class and cap output so one 128K request cannot consume the headroom protecting interactive decode.

## Worked example sizing a 70B GQA cache

**Assumptions (illustrative; the same 70B GQA layout is used in the prefix-sharing example above):** 70B dense decoder, **80 layers, 64 query heads, 8 KV heads, head dimension 128**, BF16 KV, full attention on every layer (no MLA, sliding window, or recurrent layers). Four H100 SXM 80 GB GPUs, treated as 320 GB nominal HBM, about 3.35 TB/s and 0.99 PFLOP/s dense BF16 peak each. BF16 weights are 70B × 2 = 140 GB; reserve 60 GB total (15 GB per GPU) for activations, workspace, communication buffers, CUDA graphs, and framework, leaving **120 GB for KV**. Capacities are decimal bytes; block rounding, metadata, and prefix sharing are ignored. Real architectures and utilizations differ.

`KV bytes/token = 2 × 80 × 8 × 128 × 2 = 327,680 bytes = 320 KiB`

```python
# Illustrative capacity and block-rounding check
KV_BYTES_PER_TOKEN = 2 * 80 * 8 * 128 * 2   # 327,680 bytes, BF16 GQA-8
POOL_BYTES, BLOCK = 120e9, 16               # 120 GB KV pool; 16 tokens per block

def allocated(tokens: int) -> int:
    return ((tokens + BLOCK - 1) // BLOCK) * BLOCK

for tokens in (8_192, 32_768, 131_072):
    kv_bytes = allocated(tokens) * KV_BYTES_PER_TOKEN
    print(tokens, f"{kv_bytes / 1e9:.2f} GB", f"{POOL_BYTES / kv_bytes:.2f} sequences")
# 8192 2.68 GB 44.70; 32768 10.74 GB 11.18; 131072 42.95 GB 2.79
```

| KV layout, 120 GB pool | Bytes per token | Token slots | Full 8K | Full 32K | Full 128K |
|---|---:|---:|---:|---:|---:|
| MHA, 64 KV heads, BF16 | 2,621,440 B (2.5 MiB) | 45,776 | 5 | 1 | 0 |
| **GQA-8, BF16 (baseline)** | **327,680 B (320 KiB)** | **366,211** | **44** | **11** | **2** |
| MQA, 1 KV head, BF16 | 40,960 B (40 KiB) | 2,929,688 | 357 | 89 | 22 |
| GQA-8, FP8 KV, scales excluded | 163,840 B (160 KiB) | 732,422 | 89 | 22 | 5 |

GQA-8 needs one-eighth MHA's KV and fits eight times as many tokens; MQA saves a further 8× but shares K/V more coarsely and is an architecture choice. FP8 KV roughly doubles capacity and halves read bytes **if** the kernel reads FP8 state directly and quality holds on your slices. GQA is trained or uptrained; latent-attention designs such as DeepSeek-V2 use a different formula — see the [staff guide](ai-staff-llm-inference.md).

**Bandwidth at 8K context, tensor parallelism 4.** Each GPU holds two of the 8 KV heads: 80 KiB per token, or 640 MiB per 8K sequence, beside a 35 GB weight shard. One sequence reads 35.67 GB per GPU per step — about 10.7 ms at 3.35 TB/s, an ideal floor — for roughly 94 tokens/s. With 44 sequences, each GPU reads 35 GB of weights plus 44 × 0.67 GB of KV, about 64.5 GB per step or 19.3 ms: aggregate throughput rises to about 2,280 tokens/s, per-stream TPOT worsens from 10.7 to 19.3 ms, and KV reaches about 46% of bytes read. These are bandwidth-only bounds; all-reduces, attention compute, KV writes, kernel inefficiency, and scheduling sit on top.

## Metrics and admission control

KV health is not visible from GPU utilization alone:

- **Capacity:** used, free, reserved blocks; active versus cached KV; rounding waste; preemptions; swapped or offloaded bytes; host-tier hit rate.
- **Prefix cache:** hit tokens over prompt tokens; avoided prefill tokens and GPU time; evictions and thrash; occupancy; TTFT for hits versus misses.
- **Decode and attention:** TPOT/ITL p50, p95, p99; batch size; context distribution; KV bytes read per step; HBM throughput; attention share of step time.
- **Routing and admission:** queue wait; queued, rejected, or redirected requests; per-engine KV utilization; matched prefix length; overflow from the preferred engine.
- **Quality:** task metrics and long-context recall after KV quantization, token eviction, or model changes.

Report hit rate by **tokens saved**, not hits alone: one 10,000-token hit outweighs a hundred 10-token hits. High hit rate can coexist with unchanged TPOT — prefix reuse removes prefill work, not decode reads — and a hit can still wait in a long queue.

**Admission** reserves KV before work: `reserve = bytes/token × (prompt_tokens + max_new_tokens) + rounding/metadata + safety margin`. Accept only if `free − outstanding_reservations ≥ reserve`; otherwise queue with a deadline, cap output, route to another pool, or reject with 429. In the worked example, an 8K total-token reservation needs 2.68 GB: 44 by raw pool, or 40 with a 10% safety margin (108 GB usable); 4K leaves about 80, 10K about 32, 32K about 10. Admitting on average length over-commits and triggers preemption when outputs run long. SGLang's router documentation lists limits on in-flight and waiting requests, pending prefill tokens, running usage, and KV usage. Pair reservation with priority classes and tenant quotas so one workload cannot evict another's active decode; [Inference Gateways and Streaming](ai-inference-gateway-serving.md) and [Production System Design and Incidents](ai-inference-system-design.md) build on this.

## Failure modes and anti-patterns

- **Sizing from output tokens only.** Prompt tokens dominate KV for RAG and long-context chat; multiply by prompt plus generated tokens.
- **Using query-head count for GQA.** Overstates KV by the group ratio (8× here), buying needless hardware or over-quantizing.
- **Calling PagedAttention compression.** It cuts waste and enables sharing; bytes per token are unchanged.
- **Admitting on averages.** Average output length hides the p95 tail; once the pool fills, preemption turns latency into a cliff.
- **Cache keys missing identity or tenancy.** Model, template, adapter, precision, or tenant mismatch causes wrong reuse, silent quality bugs, or privacy incidents.
- **Unbounded prefix affinity.** A popular preamble pins traffic to one engine or fills its KV with idle blocks while others idle and active work is preempted.
- **Unvalidated quantized KV, token eviction, or risky swapping.** Perplexity can look fine while long-context retrieval regresses; saturated or fragmented links collapse effective bandwidth; a cache hit is never authorization.

## Lab and diagnostic checklist

**Lab** (one consumer GPU or small hosted slice, using a tiny Phi-3-mini- or TinyLlama-class checkpoint):

1. Read the model config; predict `bytes/token` from `L`, `H_kv`, `d_head`, and dtype. Compare with reported KV-cache size and block count at startup; explain gaps (uncached layers, alignment, workspace).
2. Run an engine with prefix caching on and off. Send the same long preamble with short suffixes; record cold and warm TTFT, hit tokens, and occupancy from logs or metrics. Confirm decode speed is roughly unchanged on hits.
3. Rerun the calculation with your model's dimensions and GPU budget. Compute maximum concurrency for 4K, 16K, and 32K reserved tokens; compare with what the scheduler admits.
4. Create pressure with a reduced KV budget or a burst of long prompts. Observe queueing, preemptions, evictions, and recovery; label measurements with concurrency, prompt/output mix, model, precision, and engine version.

**Diagnostic checklist when latency or OOM appears:** check context distribution and reserved headroom; split KV utilization into active versus cached blocks; read preemption and eviction counters; compare KV bytes read per step against the bandwidth floor; verify block size and rounding waste; recheck cache keys after model or template changes; inspect hit tokens and TTFT hit versus miss; for routing incidents, compare per-engine KV utilization, queue wait, and matched prefix length before blaming the model.

## Practice questions

1. A 70B model has 8 KV heads instead of 64. Quantify the capacity difference and explain which metrics change and which do not.
2. Hit rate rises from 20% to 90%, yet TPOT is flat and TTFT improves only for some traffic. Explain both and what you would measure next.
3. You must serve 500 users on 4×H100s. Convert users to active sequences, estimate how many 8K-token reservations fit after weights and headroom, and choose an admission policy protecting p95.
4. KV pool utilization hits 95% at 03:00 and p95 TPOT doubles. Compare evicting idle prefixes, swapping, recomputing, and refusing work; what evidence comes first?
5. A router sends every request with a popular preamble to the one engine that warmed it. What symptoms appear, and how do you keep the benefit without a hotspot?

## Sources and further reading

Sources were checked at the time of writing. Paper results reflect their authors' hardware and workloads; engine docs describe features at the time of writing and change by release.

- [PagedAttention paper: Efficient Memory Management for Large Language Model Serving](https://arxiv.org/abs/2309.06180) (Kwon et al., SOSP 2023) — paged KV blocks, block tables, copy-on-write, waste analysis, swapping versus recomputation.
- [SGLang paper: Efficient Execution of Structured Language Model Programs](https://arxiv.org/abs/2312.07104) (Zheng et al.) — RadixAttention prefix tree, LRU leaf eviction with reference counts, cache-aware scheduling.
- [vLLM documentation: Automatic Prefix Caching](https://docs.vllm.ai/en/stable/features/automatic_prefix_caching/) — block-hash prefix reuse, full-block granularity, configuration.
- [SGLang documentation: Radix Cache Eviction Policies](https://docs.sglang.io/docs/advanced_features/radix_eviction_policy) — evictable leaves, scoring policies, limits of policy protection.
- [vLLM documentation: KV Offloading Usage Guide](https://docs.vllm.ai/en/stable/features/kv_offloading_usage/) — completed-block offload to CPU and secondary tiers, async DMA, per-request caps.
- [vLLM documentation: Quantized KV Cache](https://docs.vllm.ai/en/stable/features/quantization/quantized_kvcache/) — FP8 KV cache, per-tensor versus per-head scaling, calibration, quantized attention.
- [SGLang Router README](https://github.com/sgl-project/sglang/tree/main/sgl-router) — KV-aware engine selection, cache-aware and power-of-two policies, session affinity, admission limits.
