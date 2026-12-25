# Multi-LoRA & Adaptive Model Serving — Interview Guide

Serving many fine-tuned variants of one base model is a memory-ledger problem before it is a routing problem. A LoRA adapter is megabytes; the base weights are gigabytes; the KV cache is tens of gigabytes; and the hard cases are the adapter that is not resident, the tenant whose cache blocks are not isolated, and the request that reached the wrong version. This chapter works the base-plus-adapter ledger, GPU/CPU residency, hot-swap and cold-load policy, adapter-aware routing and batching, quotas, cache identity, and deletion/versioning. Numbers are **illustrative arithmetic under stated assumptions**, not benchmarks; engine flags and defaults are dated snapshots to verify against your pinned version.

> **Role, level, and prerequisites.** Senior or staff ML platform, inference, or applied-ML engineer; mid-level engineers should be able to reason about the mechanisms. Read [Fine-Tuning](ai-fine-tuning.md) for what LoRA and QLoRA train and how a serving bundle is versioned, [Inference Gateways & Streaming](ai-inference-gateway-serving.md) for aliases, deployments, and quota admission, [KV Cache Management](ai-inference-kv-cache.md) for prefix-cache identity, and [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) for continuous batching and adapter-aware placement. Allow 40–45 minutes.

> **Terms.** LoRA = Low-Rank Adaptation; adapter or `ΔW` = the low-rank update; HBM = GPU memory; **hot** = adapter resident on the GPU; **warm** = adapter in host RAM or a local tier; **cold** = adapter only in remote storage; **slot** = an engine buffer sized for one adapter; `max_device_loras` / `max_loras` = per-batch adapter-slot limit; `max_host_loras` / `max_cpu_loras` = host-tier limit; SLO = service-level objective; TTFT = time to first token; TPOT/ITL = time per output token / inter-token latency.

## Table of Contents

1. [What Multi-LoRA Interviews Test](#what-multi-lora-interviews-test)
2. [Learning Contract and Non-Goals](#learning-contract-and-non-goals)
3. [Mental Model: One Base, Three Residency Tiers](#mental-model-one-base-three-residency-tiers)
4. [The Base-Plus-Adapter Memory Ledger](#the-base-plus-adapter-memory-ledger)
5. [GPU and CPU Residency, Hot Swap, and Cold Load](#gpu-and-cpu-residency-hot-swap-and-cold-load)
6. [Worked Capacity Example: Warm Set, Cold Tail, and the TTFT SLO](#worked-capacity-example-warm-set-cold-tail-and-the-ttft-slo)
7. [Adapter-Aware Routing, Batching, and Kernels](#adapter-aware-routing-batching-and-kernels)
8. [Fairness and Quotas](#fairness-and-quotas)
9. [Cache Identity, Isolation, and Deletion](#cache-identity-isolation-and-deletion)
10. [Failure Cases: Wrong Adapter, Leaked Cache, Cold-Load SLO](#failure-cases-wrong-adapter-leaked-cache-cold-load-slo)
11. [Baselines, Metrics, and Uncertainty](#baselines-metrics-and-uncertainty)
12. [Security, Privacy, Reliability, and Cost Tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
13. [Changed-Constraint Exercises and a Negative Result](#changed-constraint-exercises-and-a-negative-result)
14. [Spoken Answer, Follow-Ups, and Red Flags](#spoken-answer-follow-ups-and-red-flags)
15. [Primary References and Revision Date](#primary-references-and-revision-date)

---

## What Multi-LoRA Interviews Test

The question is rarely "what is LoRA?" It is whether you can keep many variants correct, affordable, and on time when they share one base model.

| Signal | What good looks like |
|---|---|
| Memory accounting | Separates base weights, slot-sized adapters, KV, workspace, host tiers, and object storage; does not price adapters at actual bytes when the engine sizes slots at `max_lora_rank` |
| Residency policy | Names what is hot, warm, and cold; states what a cold request does to TTFT; knows pinning, eviction, and prewarm consequences |
| Batching/kernel awareness | Explains why distinct adapters per batch change weight-read traffic, why naive per-adapter groups multiply base reads, and how grouped kernels fix it |
| Correctness and isolation | Treats adapter identity, version, tenant scope, and cache salt as part of the cache key and the routing contract |
| Fairness and lifecycle | Charges adapter slots, loads, and memory to tenants; has a plan for versioning, rollback, base upgrades, and deletion across every tier |
| Failure reasoning | Diagnoses wrong-adapter routing, cross-tenant KV reuse, and cold-load SLO misses from traces and metrics, not from intuition |

## Learning Contract and Non-Goals

**By the end of this chapter you should be able to:** derive an adapter's parameter and byte count from base-model dimensions and rank; build a base-plus-adapter memory ledger for a single replica and a fleet; estimate host and object-store cold-load latency and say whether a cold request can meet a TTFT SLO; compare pinning, LRU, prewarm, routing, and merging policies; compute the weight-read penalty of distinct adapters in a batch; design quotas over shared adapter slots and cold-load I/O; specify cache keys and deletion/versioning behavior; and present the three headline failure cases with detection and controls.

**Non-goals:** LoRA training theory, hyperparameter tuning, and when to fine-tune versus prompt or retrieve ([Fine-Tuning](ai-fine-tuning.md) owns those); base-model routing economics and cascade quality gates ([Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md)); the full gateway contract ([Inference Gateways & Streaming](ai-inference-gateway-serving.md)); re-deriving paged-attention or prefix-cache mechanics ([KV Cache Management](ai-inference-kv-cache.md)); and vendor-specific benchmark performance. It does not claim that one engine flag set is production-safe.

## Mental Model: One Base, Three Residency Tiers

A multi-LoRA service is one base model with many small delta weights, arranged in a residency hierarchy. The request picks a tenant-authorized adapter version, then the router picks a replica where that adapter is hot, warm, or loadable within the deadline.

```mermaid
flowchart LR
    R["Request: tenant, adapter alias, prompt, deadline"] --> G["Gateway: auth, alias to immutable version, quota, admission"]
    G --> RT["Router: adapter residency, load, KV headroom, prefix match"]
    RT --> E["Engine replica: base weights + hot adapter slots + KV"]
    E --> W["Host warm tier: adapters in RAM, LRU"]
    W --> C["Object store and registry: immutable versions, access control"]
    C -. "fetch on miss" .-> W
    W -. "promote on demand" .-> E
    E -. "evict when slots fill" .-> W
```

Three laws carry the interview:

1. **The base is shared; the adapters are not.** Base weight-read and compute are amortized across every adapter in a batch only if the kernel supports heterogeneous adapters. Adapter bytes are small relative to the base, but adapter *slots*, distinct adapters per batch, and residency are where capacity and latency are won or lost.
2. **Cold-ness is a latency decision, not just a memory tier.** An adapter on disk is not free capacity: the first request after eviction pays fetch, host-to-GPU transfer, and setup before prefill can start. Any request whose load time exceeds its remaining TTFT budget is a guaranteed SLO miss unless admission delays or rejects it.
3. **Identity travels with the request.** Base revision, adapter version, tokenizer/template, and tenant salt belong in the routing key, the batching metadata, and the KV cache key. A hit or a batch slot is never authorization.

**Adaptive serving has two distinct meanings; say which you mean.** One is *adaptive placement*: choosing replicas and load state by adapter residency, queue, KV, and deadline. The other is *adaptive model selection*: choosing which adapter (or base model) should answer a request at all, based on intent, tenant, or a quality gate. The first is a serving problem covered here and in [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md); the second is a product-quality and cost problem covered in [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md). Good answers separate them before designing either.

## The Base-Plus-Adapter Memory Ledger

**Adapter size is arithmetic, not a mystery.** For a low-rank update `ΔW = B A` with rank `r` on a weight matrix of shape `d_out × d_in`, the trainable parameters are `r × (d_in + d_out)`. Assume an illustrative 8B-class dense GQA configuration: 32 layers, hidden 4,096, intermediate 14,336, 8 KV heads × 128 = 1,024 for K/V, BF16 weights and adapters. This is representative of an 8B Llama-class model, not a claim about your checkpoint.

| Target modules | `d_in + d_out` per matrix | Params per layer at rank 16 | Total for 32 layers | BF16 bytes |
|---|---:|---:|---:|---:|
| `q_proj`, `o_proj` | 8,192 each | 2 × 16 × 8,192 = 262,144 | — | — |
| `k_proj`, `v_proj` | 5,120 each | 2 × 16 × 5,120 = 163,840 | — | — |
| `gate_proj`, `up_proj`, `down_proj` | 18,432 each | 3 × 16 × 18,432 = 884,736 | — | — |
| **All seven projections** | | **1,310,720** | **41,943,040 ≈ 41.9M** | **83.9 MB** |
| Attention only (`q,k,v,o`) | | 425,984 | 13,631,488 ≈ 13.6M | 27.3 MB |

So a rank-16 all-linear adapter is **84 MB** in BF16, about **0.52%** of the 16.0 GB base weights (`8e9 × 2 B`). Rank scales the adapter linearly: a rank-64 all-linear adapter is 167.8M params, **335.5 MB**. Attention-only adapters are roughly a third of all-linear at the same rank. A single rank-64 adapter in a fleet raises `max_lora_rank` for that deployment: engines size adapter slots for the configured maximum rank (vLLM's docs warn that using a much larger `max_lora_rank` than needed wastes memory and can hurt performance), so **price every slot at the configured maximum, not at each adapter's actual bytes**. Target-module restrictions and embedding modules change the size too: vLLM skips embedding-module weights unless explicitly enabled and lets you restrict LoRA to chosen modules, while enabling LoRA on extra modules adds overhead (SGLang docs).

**Replica ledger (illustrative).** One 80 GB H100-class GPU per replica; 8B base at 16.0 GB; 4.0 GB assigned to workspace, graphs, activations, collectives, and fragmentation; 8.1 GB assigned to the adapter pool (96 slots at 84 MB: 95 adapter slots plus one base slot); the rest, 51.9 GB, to KV. KV per token for this 8B layout is `2 × 32 × 8 × 128 × 2 B = 131,072 B = 128 KiB/token` (same layout used in [Life of an LLM Call](ai-inference-life-of-a-call.md) and [Inference Gateways & Streaming](ai-inference-gateway-serving.md)).

| Ledger item | Rule | Illustrative value |
|---|---|---|
| Base weights | params × bytes/param | 8B × 2 B = 16.0 GB |
| Runtime reserve | workspaces, graphs, activations, fragmentation | 4.0 GB (assigned, not measured) |
| Adapter hot pool | slots × slot bytes | 8.1 GB → 96 slots at 84 MB (95 adapter slots + one base slot) at rank 16; 24 slots at 336 MB (23 adapter slots + one base slot) at rank 64 |
| KV pool | `tokens × 128 KiB` | 51.9 GB → ≈396,000 tokens → ≈264 sequences at 1,500 held tokens (`51.9e9 ÷ 131,072 ≈ 395,966`; `÷ 1,500 ≈ 264`) |
| **HBM total** | 16 + 4 + 8.1 + 51.9 | **80.0 GB** |
| Host warm tier | adapters held in RAM | 8.4 GB → 100 adapters at 84 MB; 16.0 GB → 190 |
| Cold tier | all adapters, every immutable version | 240 adapters × 84 MB = 20.2 GB actual bytes (plus old versions) |

Two things the table makes explicit. First, **one replica cannot hold the whole adapter fleet hot** unless the fleet is small: 240 adapters are only 20.2 GB of bytes, but a 16 GB warm tier and an 8.1 GB hot pool are deliberate allocations, and the 51.9 GB KV pool is doing the heavy lifting. Second, **the fleet multiplies the tiers**: two replicas for availability each need their own base copy (16 GB), hot slots, and host tier; hot adapters you want available on both replicas are paid for twice. State whether the design is per-replica or fleet-wide; most "it fits" mistakes come from silently adding one replica's numbers to a multi-replica fleet.

The adapter pool is not free KV. Every 1 GB moved from KV to adapter slots removes `1e9 ÷ 131,072 ≈ 7,630` tokens of KV headroom — about five sequences at 1,500 held tokens. That is the trade to price when someone asks for "just a few more pinned adapters."

## GPU and CPU Residency, Hot Swap, and Cold Load

**Tiers, on the ledger above.**

| Tier | What lives there | Access path | Illustrative latency | Eviction / policy |
|---|---|---|---|---|
| GPU hot | Adapters in active and recently active batch slots | Kernel reads during the step | Step-time work; no separate fetch | LRU or FIFO slot eviction; pinned slots exempt (SGLang docs) |
| Host warm | Adapters kept in CPU RAM, including adapters not currently hot | Load 84 MB host → GPU | Transfer ≈4 ms at an illustrative 20 GB/s effective link, plus deserialization/setup, so ≈30–100 ms | LRU; `max_host_loras` limits count (SGLang); `max_cpu_loras` in vLLM |
| Object store cold | All immutable adapter versions, access-controlled | Fetch 84 MB over network, stage, then host → GPU | At 200 MB/s effective (uncontended), 84 MB takes ≈0.42 s; at 100 MB/s, ≈0.84 s; at 32 MB/s, ≈2.6 s | Read-through; do not load unboundedly in parallel |
| Model registry / control plane | Alias → immutable version, base digest, tokenizer/template, owner, eval report, state | Metadata lookup | Milliseconds; must not be on the token critical path | Versioned, audited |

**Cold load is usually much larger than prefill.** Prefilling 1,000 tokens on the 8B base costs `2 × 8e9 × 1,000 = 16 TFLOP`; at an illustrative 400 TFLOP/s effective that is **40 ms**. A cold miss adds roughly 0.42–0.84 s of fetch before that 40 ms can start — ten to twenty times the prefill. That ratio is the reason a cold tail can dominate p95 even when it is a small share of traffic.

**Hot-swap policies.**

| Policy | Mechanism | Cold-request cost | Memory / trade-off | Good fit and failure |
|---|---|---|---|---|
| **Pinned slots** | Adapter permanently occupies a GPU slot and is never evicted; SGLang supports `pinned` adapters and limits pinned count to `max_device_loras - 1` so at least one slot remains for unpinned/base work | None for pinned adapters | HBM for every pinned slot; pinned slots are never drained, so they shrink the pool available to everyone else | Paid tenants or a tiny hot set; failure is tail starvation when pins crowd out unpinned adapters |
| **Warm host + LRU GPU + prewarm** | Preload a chosen hot set; promote from host on demand; fetch from object store on host miss | Host promotion ≈30–100 ms; object-store miss ≈0.42 s+ | Host RAM for warm set; load I/O and slot churn | General multi-tenant default; failure is a host tier too small, making the cold tail large |
| **Load on demand, wait** | Admit the request, block until the adapter loads | Full cold-load latency on the request's TTFT | Minimal spare memory | Batch, best-effort, or generous deadlines; failure under tight TTFT SLOs and onboarding storms |
| **Adapter-aware routing** | Send the request to a replica where the adapter is hot or warm, subject to queue and KV headroom | Queue wait instead of load, or load if none is warm | Duplicated copies across replicas; hotspot risk when one adapter dominates | Replicated fleets with skewed adapter traffic; failure is hard affinity pinning a hot tenant to one replica |
| **Batch preload** | Load every adapter a job or tenant needs before enabling its traffic | Predictable cold cost paid up front | Startup / I/O burst; some adapters never used | Offline jobs, evals, new-tenant onboarding, canaries |
| **Merge into a dedicated model** | Compute `W' = W + ΔW` and deploy the merged weights as a single-adapter model | No adapter switch or slot | A full 16 GB weight copy per merged variant; loses the shared base and multi-tenant pooling | One adapter dominates a dedicated deployment; never for 240 small tenants |

**Overlap loading is not automatically a win.** SGLang documents `enable_lora_overlap_loading` to overlap host-to-GPU adapter copies with compute, but notes that it requires pinned host memory (and limits `max_host_loras` to at most 2× `max_device_loras`), and that adapters becoming ready at different times can reduce the scheduler's ability to form multi-adapter prefill batches. Its documentation example: four adapters, 2 ms to load each, 20 ms prefill per adapter. Synchronous loading then one combined prefill is `4 × 2 + 20 = 28 ms`; with overlap and no cross-adapter prefill batching, the worst case is `2 + 4 × 20 = 82 ms`. That is a documentation illustration, not a benchmark, but it is the right mental model: **loading faster is worthless if it fragments the batch.**

**Engine snapshot (documented; verify against your pinned version).** These are the knobs this chapter's arithmetic refers to. vLLM's LoRA documentation (updated 1 December 2026) describes per-request adapters via `LoRARequest` or by naming the adapter in the `model` field, `--enable-lora`, `--lora-modules name=path`, `max_loras`, `max_lora_rank`, `max_cpu_loras`, `--lora-target-modules`, and dynamic `/v1/load_lora_adapter` / `/v1/unload_lora_adapter` endpoints gated by `VLLM_ALLOW_RUNTIME_LORA_UPDATING=True`; the docs warn that dynamic loading "comes with security risks" and should not be used in production outside an isolated, fully trusted environment. SGLang's LoRA documentation (last modified 18 December 2026) describes per-request adapters via the `model:adapter` syntax or `lora_path`, `max_device_loras` (GPU pool slots, including one for base requests; default 8), `max_host_loras` (host LRU, unset means no limit), `device_lora_eviction_policy` (`lru` default or `fifo`; host tier always LRU), `lora_backend` (`triton` or chunked `csgmv`), `max_lora_rank`, `lora_target_modules`, `lora_drain_wait_threshold` (default `0`, disabled; best effort), pinned adapters, and admin-key-protected `/load_lora_adapter` / `/unload_lora_adapter` endpoints (without an admin key they answer 403; a regular API key does not unlock them). Both docs should be re-checked before you quote a default.

## Worked Capacity Example: Warm Set, Cold Tail, and the TTFT SLO

**Assumptions (illustrative).** Three replicas, each with the ledger above: one 80 GB GPU, 8.1 GB adapter pool, 100-adapter host warm tier, 51.9 GB KV. Fleet peak traffic 20 req/s; each request's mean prompt is 1,000 tokens and mean output is 1,000 tokens, so held context averages 1,500 tokens. `max_lora_rank = 16`, `max_device_loras = 96` (95 adapter slots plus one slot for base-model requests, since SGLang's pool counts the base slot in that limit), all adapters rank-16 all-linear at 84 MB; `96 × 84 MB ≈ 8.06 GB`, which fits the 8.1 GB pool. 240 tenant adapters exist. Traffic is Zipf-like: top 20 adapters carry **55%** of requests; next 40 carry **25%** (top 60 = **80%**); next 60 carry **12%** (top 120 = **92%**); the last 120 carry **8%**. TTFT SLO is **p95 ≤ 0.6 s**; prefill is 40 ms using the 400 TFLOP/s illustrative figure; queue wait and network are omitted unless stated. Cold fetch is 84 MB at an effective **200 MB/s shared object-store egress budget** for the fleet → **0.42 s** uncontended; warm host promotion is ~50–100 ms; hot has no fetch. Traffic is spread across the three replicas; the object-store path, not a single replica, is the shared bottleneck. Object-store fetch time and prefill time are the load-bearing assumptions.

**Coverage and cold share.** Prewarm the top 95 adapters into each replica's GPU pool: that is 95 × 84 MB = 7.98 GB, and covers 55% + 25% + 35/60 × 12% = **87%** of requests. The host tier holds 100 adapters (top 100, 8.4 GB), covering 55% + 25% + 40/60 × 12% = **88%**; at most five of those are warm-but-not-hot. The remaining **140 adapters are cold**, covering the last 20 of the 60-group (4%) plus the last 120 (8%) = **12%** of requests.

**Cold-load SLO arithmetic.** At 20 req/s peak, cold requests arrive at `0.12 × 20 = 2.4 req/s`; each needs 84 MB, so fleet-wide cold egress demand is `2.4 × 84 MB = 201.6 MB/s` — at the assumed 200 MB/s shared egress budget. Load service rate is `200 MB/s ÷ 84 MB ≈ 2.38 loads/s`, just below the 2.4 req/s arrival rate, so even before any burst or scan the cold-load queue grows slowly; loader concurrency slots and host→GPU copies add waits on top. A cold request's TTFT is at least `0.42 s fetch + 0.04 s prefill ≈ 0.46 s` before queueing, and a second queued load pushes it past 0.8 s. Because 12% of requests are cold — well above 5% — **the p95 TTFT is a cold-request quantile, not a warm one**; the SLO fails even though the average wait is small. At a slower 100 MB/s effective fetch, cold service drops to 1.19 loads/s against 2.4 req/s, the queue grows without bound, and p95 rises to seconds.

**What the fix costs.** Expanding the host warm tier to 16 GB holds 190 adapters (top 190 ≈ 97% of requests) for 16 GB of host RAM per replica. The cold tail falls to 50 adapters ≈ 3% of traffic: `0.03 × 20 = 0.6 req/s`, or `0.6 × 84 MB ≈ 50 MB/s`, comfortably inside 200 MB/s, and the p95 now lands in the warm-host path (~50–100 ms promotion + 40 ms prefill ≈ 0.1–0.2 s) instead of the cold path. The 3% cold tail still sets **p99** and the first-touch experience; it does not disappear. The alternative fixes are to accept a separate first-touch SLO, prewarm during tenant onboarding before traffic is enabled, or add load-aware admission: admit a cold-adapter request only if `load_estimate + queue + prefill` fits its remaining TTFT deadline; otherwise preload and retry later, or return a fast 503 with `Retry-After`. Do not "fix" it by admitting cold requests and hoping: that converts a known load cost into an SLO miss priced at p95.

**A second check: is KV or prefill binding?** At the peak 20 req/s with a 1,000-token mean prompt, prefill demand is `20 × 40 ms = 0.8` GPU-seconds per second, or 80% of one GPU before decode gets any of it; the three-replica fleet splits that to ≈0.27 per GPU, and the SLO-credible admission cap, not the 20 req/s offer, sets goodput. (This is the same lesson as Case 1 in [Production System Design and Incident Response](ai-inference-system-design.md): an offered rate is not a served rate.) The adapter arithmetic above is deliberately independent of that admission decision; in a real design, hold offered load fixed and size the hours of prefill, decode, KV, and adapter residency together.

## Adapter-Aware Routing, Batching, and Kernels

**Routing is a score, not a hash.** The gateway resolves the adapter alias to an immutable version, verifies that the tenant may use it and that it is compatible with the target base revision, then ranks eligible replicas. A practical score is:

`score(r) = W_hot × hot(r) − W_queue × queue_wait(r) − W_kv × kv_pressure(r) + W_prefix × matched_prefix(r) − W_load × load_estimate(r)`

where `hot(r)` is 1 if the adapter is resident on replica `r`, `load_estimate` is ~0 for hot, ~50–100 ms warm, and ≈0.42 s+ cold, and the other terms reuse the load signals from [Inference Gateways & Streaming](ai-inference-gateway-serving.md). Hard tenant-to-replica affinity is the anti-pattern: a tenant that grows becomes a hotspot while other replicas idle. If a hot adapter is concentrated on one replica, replicate it: two warm copies turn one hot spot into load-balanced capacity at the cost of one more slot plus a prewarm. Do not route a request to a cold adapter's replica merely because the tenant has historical affinity; route for residency and load, and let admission decide whether the cold load fits the deadline. As of 24 December 2026, the Kubernetes Gateway API Inference Extension describes endpoint selection that includes adapter availability and prefix-cache status alongside load signals; the same "score a load vector" principle applies whether or not you adopt that stack.

**Batching: distinct adapters change the traffic, not the base read.** In a decode step with `b` sequences and `d` distinct adapters, the bytes moved are approximately `base weights + b × context × bytes/token + d × adapter_bytes` (ignoring attention work and kernel inefficiencies). The base read is shared across all `b` sequences; each distinct adapter's bytes are read once per step. Using the ledger above with a 1,500-token mean held context and `b = 32`, `d = 16` or `32`, at 70% of an illustrative 3.35 TB/s (2.345 TB/s effective):

| Case | Base | KV (`32 × 1,500 × 128 KiB`) | Adapters (`d × 84 MB` or `d × 336 MB`) | Bytes/step | Step time |
|---|---:|---:|---:|---:|---:|
| Rank 16, `d = 16` | 16.0 GB | 6.29 GB | 1.34 GB | 23.6 GB | ≈10.1 ms |
| Rank 16, `d = 32` | 16.0 GB | 6.29 GB | 2.69 GB | 25.0 GB | ≈10.7 ms |
| Rank 64, `d = 32` | 16.0 GB | 6.29 GB | 10.7 GB | 33.0 GB | ≈14.1 ms |

So distinct rank-16 adapters add only ~6% to step bytes at this batch size, while rank-64 adapters add ~40%: the adapter penalty scales with **slot size × distinct adapters**, not with the number of requests. That is why `max_lora_rank` and `lora_target_modules` are throughput knobs, not just memory knobs.

**Naive per-adapter grouping is the expensive alternative.** Without a kernel that batches heterogeneous adapters (Punica's segmented gather-matrix-vector multiplication, SGMV, is the canonical mechanism; S-LoRA adds unified paging for adapter weights and KV plus custom kernels and tensor parallelism), an engine that serves one adapter per batch or splits into per-adapter groups reads the 16 GB base once per group. For `b = 32`, `d = 8` groups of 4, each group reads `16.0 GB base + 4 × 0.1966 GB KV + 0.084 GB adapter ≈ 16.87 GB`; eight groups move ≈**135 GB per token step**, versus ≈25 GB when the base is shared — roughly **5.7× the weight traffic** in this simplified model. The real break-even depends on kernel efficiency and group sizes, but the direction is not subtle. Punica's authors reported 12× higher throughput at a fixed cluster size versus prior serving systems, with about 2 ms added per token in their evaluation; S-LoRA's authors describe serving thousands of concurrent adapters by storing adapters in host memory and paging the active ones to the GPU. Those are the authors' results on their setups, not guarantees for your fleet.

**Engine consequences to state.** SGLang's `max_device_loras` bounds **distinct adapters per batch** (default 8, including a slot for base requests); adding slots reserves more HBM and lets a batch carry more distinct adapters. Even if 95 adapters fit in the pool, a batch configured for 8 slots can hold at most 8 slots' worth of distinct adapters (including a base slot when base requests are present); the 96th adapter's request waits for a slot or is scheduled in a later batch. `lora_drain_wait_threshold` exists to let the scheduler drain an unpinned running adapter when a waiting request for another adapter has waited too long; it is best effort and disabled by default. Pinned adapters are never drained. This is the seam where fairness and batching meet: batching wants to group by adapter, fairness wants the rare adapter not to wait forever.

**Adaptive selection across adapters.** If the service also decides *which* adapter answers (tenant default vs intent-specialized adapter vs base), treat that as a quality gate: each adapter has its own golden set and slice metrics, routing decisions are logged with adapter version, and the fallback when the chosen adapter is unavailable is explicit. Serving the base model silently when a tenant adapter is missing is not a fallback; it is a wrong answer with an audit trail problem.

## Fairness and Quotas

Adapter slots, host RAM, loader bandwidth, and base compute are shared, so fairness is not only about requests. Name the resource and the quota that bounds it.

| Shared resource | Why one tenant can take too much | Quota or control |
|---|---|---|
| GPU adapter slots | A tenant with many adapters, or one hot adapter, crowds the pool; pinning never drains | Max pinned adapters per tenant; per-tenant slot-time or adapter count; keep pins within `max_device_loras - 1`; separate pools for pinned heavy hitters |
| Per-batch adapter diversity | Many distinct adapters break batching and raise per-token cost | Cap distinct adapters per batch; schedule batches by adapter affinity; aging/drain for rare adapters |
| Host warm tier | A tenant's large working set evicts others' adapters from LRU | Per-tenant host entry quotas; pin the paid hot set separately; reserve capacity for small tenants |
| Cold-load I/O and loader slots | A scan or onboarding burst of cold adapters saturates host links and object-store egress | Cap concurrent cold loads per tenant; per-tenant cold-load rate; prewarm out of band; shed or queue cold requests that cannot meet deadline |
| KV and active streams | Long-context requests consume KV and decode bandwidth | Per-tenant concurrency and KV budgets; token-weighted fair queueing rather than request counting (see [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md)) |
| Base compute | All tenants share the same base weights and batch | Weighted fair queueing by tokens; separate batch or interactive pools; priority with aging — not bare priority |

**Charge what is consumed.** A tenant's cost is base GPU time (tokens and batch slots), adapter HBM rent (slot-seconds, including idle pinned slots), host RAM, cold-load bandwidth, and control-plane overhead. A request-count quota misses the tenant that runs long contexts or scans through 50 adapters. If two tenants have the same token volume but one churns 40 cold adapters per minute, their infrastructure cost and their impact on other tenants differ; expose both in the quota model. Per-tenant queueing and reserved pools are the isolation backstop when shared scheduling is not enough, and they are also what the [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md) chapter prices at the contract boundary.

## Cache Identity, Isolation, and Deletion

**An adapter changes KV, so adapter identity belongs in the cache key.** Under a LoRA adapter, the hidden states at adapted layers are `W x + ΔW x`; a block's keys and values computed under adapter A are not the values that adapter B or the base would produce for the same token IDs. Reusing A's KV for B is a wrong-output bug even if no tenant boundary is crossed. vLLM's Automatic Prefix Caching design document states the block hash components as the parent hash, the exact block tokens, and "extra hashes" that include LoRA IDs, multimodal-input hashes, and cache salts; only full blocks are cached, and SHA-256 is the default hash as of v0.11 (the doc warns that non-cryptographic options increase collision and multi-tenant leak risk). The gateway and KV chapters reach the same conclusion from the routing side: a prefix hit must match model bundle, adapter, precision, template, and tenant scope.

| Key component | Why it must be in the key | Failure if omitted |
|---|---|---|
| Base weights digest and revision | A base upgrade changes every layer's outputs | Old KV reused under new weights; silent wrong answers |
| Adapter identity and immutable version | `ΔW` changes K/V at adapted layers; v1 and v2 of the same alias differ | Cross-adapter or stale-version cache hits |
| Tokenizer and chat-template serialization | Same raw text can tokenize to different IDs | False matches or missed hits; template changes shift positions |
| Positional configuration and KV precision | RoPE settings and KV quantization change stored values | Reused blocks are numerically wrong |
| Tenant namespace / cache salt | Private prefixes and histories must not cross trust boundaries | Cross-tenant content leak and timing side channel |
| Cache-formula or engine version | Hash and layout changes make old blocks invalid | Corruption after upgrade; best treated as a fresh namespace |

**Isolation is not only about the key string.** vLLM's `cache_salt` is injected into the first block's hash so only requests agreeing on the same salt can reuse blocks; the docs describe this as limiting sharing to a trust group and protecting against timing-based inference of cached content. Use it when tenants share an adapter or a common system prompt but have private conversation history. A shared, non-sensitive system preamble may be reusable by a trust group that explicitly agrees on a namespace; tenant documents, conversation history, and authorization-scoped prefixes may not. A cache hit is never authorization: check tenant and principal at the gateway before considering a hit, and purge or rotate the namespace when a tenant leaves, an adapter is deleted, or a breach is suspected.

**Versioning, deletion, and rollback.** Treat an adapter as an immutable, content-addressed artifact plus a mutable alias. The registry record pins the adapter digest, compatible base digest and revision, tokenizer/template, rank/target modules/precision requirements, training-data lineage, owner, eval report, and lifecycle state (`staged`, `canary`, `active`, `deprecated`, `deleted`). Requests are pinned to an immutable version for their lifetime; a rollout shifts traffic by alias or canary key; rollback points the alias at the previous version. Never mutate a live alias in place, and never assume an adapter trained on one base revision is valid on another: base upgrades require revalidation, a dual-base deployment, and a fresh cache namespace. SGLang's docs note that dynamically loaded adapters must share the rank and target-module shape configured at startup (or be "smaller"); vLLM's `max_lora_rank` guidance has the same implication: if you cannot load it inside the configured slots, you cannot hot-load it at all.

**Deletion is distributed.** Removing the adapter file is not deleting the adapter. A complete deletion must: stop new admissions and drain in-flight requests that pinned the version; remove it from GPU hot slots and host warm tier; delete artifacts and derived caches in object storage; remove or invalidate every KV block keyed by that adapter identity or tenant salt (rotate the namespace if blocks may still be resident); delete any merged weights derived from it; revoke access grants; and retain only the audit record required by policy. If the adapter learned tenant data, the weights themselves may be sensitive: deletion obligations attach to every copy and derivative, and an in-flight or cached copy left in HBM is still a copy while it exists. Test deletion by attempting to route a request to the deleted version and asserting a hard 404/403, then scanning tiers for the digest.

## Failure Cases: Wrong Adapter, Leaked Cache, Cold-Load SLO

These three are hypothetical, illustrative incidents; numbers follow the ledger and traffic model above.

**1. Wrong-adapter routing.** A tenant's `claims-v2` alias is partially rolled out; one replica still has `claims-v1` loaded, another has no `claims` adapter and is configured to fall back to the base model. A gateway bug also drops the explicit version from the request key during a retry path. For 40 minutes, an assumed 3% of that tenant's requests run on the wrong adapter or base, concentrated on the specialist slice where adapter quality matters most; the aggregate quality dashboard barely moves because 97% of traffic is on the right version. *Detection:* log the resolved base digest, adapter ID, and immutable version on every request and response; run a per-adapter golden probe that fails loudly on wrong-model output; audit the batch composition for a smoke test where two adapters share a batch and each request's segment is checked. *Controls:* reject unknown or unready adapters instead of silently serving base; resolve aliases once and pin the version end to end (gateway → scheduler → kernel metadata → cache key); canary new versions against the old one on the same prompts; make "wrong adapter" a paging alert, not a dashboard footnote. In a batch with mixed adapters, verify the segment mapping directly — a kernel or slot-accounting bug that applies adapter A's `ΔW` to B's tokens is a cross-tenant correctness incident, not a routing glitch.

**2. Tenant cache leakage.** A gateway renders tenant-specific context (retrieved documents, account history, account-specific instructions) into the prompt, but the prefix cache is keyed on the raw user text before that injection, or a shared deployment omits the tenant salt. Tenant B asks the same question as tenant A, the key collides on the raw text, and B's request inherits KV computed over A's private context — authorization-scoped content reused for a principal who was never entitled to it. Even when exact tokens differ, a timing difference in TTFT can reveal whether another tenant's private prefix is cached; a weak or non-cryptographic hash adds collision risk; and a key that omits the adapter ID reuses base-model KV under an adapter, producing subtly wrong outputs. *Detection:* canary prompts per tenant with unique private markers; assert no cross-tenant cache hit; compare TTFT distributions for private vs never-seen prompts; audit what exactly is hashed; monitor hit rates by adapter and salt namespace. *Controls:* hash the rendered token IDs (after template, retrieval, and tenant-context injection), not the raw user message; include tenant salt/namespace and adapter version; default private prefixes to per-tenant namespaces; use a strong hash; rotate salts on suspicion; purge on offboarding and adapter deletion; never let a shared trust group include tenants that have not explicitly agreed to share. A cache hit is never authorization: re-check the principal and entitlement before reuse, and treat "the hash includes the adapter" as necessary but not sufficient — two tenants on the same adapter still need their private prefixes isolated.

**3. Cold-load SLO violation.** With the 100-adapter host tier, 12% of peak traffic is cold. The first burst after a replica restart, or after a traffic shift toward the tail adapters, sends cold loads at 2.4 req/s against ~2.38 loads/s of egress-limited service; a few concurrent loads queue behind the loader (or use the overlap path and fragment prefill batches). Even uncontended, a cold request starts at ≈0.46 s before queueing, so at 12% cold share the p95 is a cold request and the 0.6 s TTFT SLO fails. *Detection:* TTFT split by adapter residency (hot / warm / cold), first-touch latency, cold-load queue depth and wait, loader utilization, egress throughput, per-adapter first-request latency, and a rolling count of cold-share versus SLO attainment. *Controls:* prewarm the top set and top up after evictions or restarts; size the host tier and object-store egress from the cold arrival rate; admit cold requests only when the projected load fits their deadline (otherwise preload and re-route or 503 with `Retry-After`); cap concurrent cold loads per tenant; prewarm on onboarding before enabling traffic; and publish a separate first-touch SLO if the tail must remain cold. The rolling-update cold-start incident in [Production System Design and Incident Response](ai-inference-system-design.md) is the same lead-time problem for 70 GB base weights; adapters shrink the bytes, not the principle.

## Baselines, Metrics, and Uncertainty

Measure the *residency* dimension separately; an aggregate TTFT hides the cold tail, and an aggregate adapter hit rate hides which tenant is cold.

| Metric | Definition / unit | Why it matters |
|---|---|---|
| Hot hit rate | Requests served with the adapter already GPU-resident ÷ requests | Primary driver of no-load TTFT; report by tenant and adapter |
| Warm-only share | Requests promoted from host ÷ requests | Shows how much latency sits between hot and cold |
| Cold-load count and time | Loads per minute; fetch, transfer, and setup separately, p50/p95 | Exposes egress saturation and slow object-store paths |
| TTFT p50/p95/p99 by residency | Hot, warm, cold, per adapter and tenant | The only honest way to see the SLO tail |
| TPOT/ITL by distinct adapters per batch | Batch composition and step time | Connects occupancy to adapter-aware kernel cost |
| Slot pressure | Requests waiting for an adapter slot; drops; drain events; evictions | Fairness and batching bottleneck; pinned-slot saturation |
| Load failures and partial loads | Failed, timed-out, or partial adapter loads | Onboarding/scan storms; a failed load must not fall back silently |
| Goodput | Requests meeting TTFT/TPOT SLOs per unit time | Cold misses that miss SLO are not goodput |
| Quality by adapter | Golden-set task score and slice scores per adapter version | Correctness of the adapter fleet, not just the base |
| Wrong-adapter audit rate | Sampled responses whose logged adapter/version differs from resolved intent | Detection for routing and batch contamination |
| Adapter residency cost | Slot-seconds, host GB-hours, load bytes, object-store reads | Chargeback and capacity planning |

**Uncertainty and estimation discipline.** The traffic shares above are a model, not a measurement. Estimate the hot-set coverage from a sufficiently long window of per-adapter request counts, and treat it as changing: a new tenant, a campaign, or a failover can reorder the Zipf curve faster than a weekly re-plan. Cold-load latency is heavy-tailed because object storage and host links are shared; sample first-touch latencies and loader queue waits instead of using the mean of a quiet period. Small cold shares make p95 noisy: if 2% of traffic is cold, p95 may contain almost no cold samples and p99 is where the tail lives; report the number of samples at each quantile. When you compare a policy change (prewarm set size, pinned count, LRU vs FIFO), hold the workload trace fixed, run repeated trials, and compare TTFT p95, goodput, slot wait, and cold-load queue — not just average latency. Validate the memory ledger against the engine's reported adapter-pool occupancy and configured rank; if the fitted numbers diverge from the ledger, the slot sizing or the KV accounting is wrong, and the ledger should be corrected before it is used to defend an SLO.

## Security, Privacy, Reliability, and Cost Tradeoffs

| Dimension | Trade-off | Practical control |
|---|---|---|
| Artifact access and integrity | Adapters are tenant assets and may contain memorized data; a malicious or corrupted adapter can alter outputs; dynamic loading is a privileged operation | Authenticate and authorize load/unload; admin-only endpoints with separate keys; immutable signed artifacts; validate base digest, rank/targets, size, and safe serialization; never auto-load arbitrary remote repositories from untrusted tenants; vLLM's docs explicitly warn against production runtime loading outside a trusted environment |
| Tenant isolation | Shared base, shared batch, shared host cache; one tenant's adapter or KV must not serve another | Per-tenant adapter namespaces and access checks; cache salt/tenant scope; verified no-cross-tenant-hit tests; purge on offboarding |
| Deletion and residency | Adapter weights may encode tenant data; deletion must reach GPU, host, object store, cache blocks, merged models, and backups | Content-addressed versions; purge workflow with audit; rotate cache namespace; legal/retention review for training data lineage; do not merge tenant adapters into shared weights without explicit rights |
| Reliability | Cold loads, slot exhaustion, load storms, replica loss, base upgrades, control-plane partitions | Prewarm and headroom; loader concurrency caps and fairness; fail-closed for unknown adapters; tested fallback (base or smaller model) with per-slice risk stated; keep an old version warm during rollout; pre-pull adapter artifacts before surge |
| Quality | Adapter overfit, stale adapter, wrong version, batch contamination; a missing adapter silently served by base | Per-adapter golden sets and slice floors; canary old vs new; alias rollback; audit logged resolved adapter; fail loudly on missing assets |
| Cost | HBM rent for hot slots, host RAM, duplicate hot copies across replicas, cold-load egress, base duplication in separate pools | Shared base plus bounded hot pool; host tier sized from cold rate; replicate only what the SLO needs; merge only dedicated heavy tenants; charge adapter slot-time and loads; compare against full-model copies: 240 adapters × 16 GB would be 3.84 TB of weights, versus one 16 GB base per replica plus 20.2 GB of adapter bytes |
| Operational complexity | More tiers, more aliases, more caches and failure modes; per-adapter eval and rollback | Keep the state machine small and auditable; alias→version pinning; one owner per adapter; runbooks for wrong-adapter and cache-leak incidents; test deletion and rollback regularly |

## Changed-Constraint Exercises and a Negative Result

**Exercise 1 — traffic doubles and one tenant grows 10×.** The top-20 share rises from 55% to 75%, and one tenant's adapters jump from 3% to 30% of requests. Rework the coverage curve: the prewarmed set now covers far less of the tail, the hot adapter is a single-replica hotspot under residency routing, and cold egress demand can exceed the loader budget. Decide what to replicate (hot copies), what to pin (only the top set), what to quota (per-tenant slots and cold-load rate), and whether the tenant needs a dedicated pool rather than a bigger shared one.

**Exercise 2 — base revision upgrade.** The base moves from revision `r1` to `r2` with a new tokenizer or template. Every adapter must be revalidated against `r2`; KV caches keyed by `r1` are cold; requests pinned to `r1` must keep draining; and an adapter that cannot load on `r2` needs an explicit fallback or a hard error. Design the dual-base rollout (staged alias, canary by tenant, old base warm, old cache namespace retained until drain), and state what happens to tenants whose adapters fail validation.

**Exercise 3 — host RAM is cut from 16 GB to 8 GB.** The warm tier drops from 190 to 100 adapters; the cold share rises. Rather than accepting a p95 SLO miss, choose among: a separate first-touch/cold SLO for the tail; admitting cold requests only when they can finish; adding host RAM (a smaller hot set does not create host memory — different resources); a per-tenant warm minimum; or prewarming plus a queue for first-touch. Compute the new cold arrival rate and compare it to loader/egress capacity; state which quantile the cold tail now occupies.

**Exercise 4 — compliance forbids silent base fallback.** If the tenant's adapter is unavailable, the service may not answer with base or another adapter, because the regulated behavior is not guaranteed. Make routing fail closed; define a 503 with `Retry-After` for cold loads beyond the deadline; keep the adapter warm for compliance-critical tenants; monitor the refusal rate as an SLO; and test the no-fallback path rather than discovering it during a capacity incident.

**Negative result (illustrative; hypothetical).** A team runs the worked example with all 240 adapters at rank 16 and a configured `max_lora_rank = 16`: an 8.1 GB adapter pool gives 96 slots (95 adapters plus a base slot), and a 16 GB host tier fixes the cold tail. Months later, a large tenant onboards rank-64 all-linear adapters. To load them, the fleet restarts with `max_lora_rank = 64`. Slot buffers are now priced at 335.5 MB; keeping 95 adapter slots (plus a base slot) would require `96 × 0.3355 ≈ 32.2 GB` of HBM for the adapter pool — cutting KV from 51.9 GB to about 27.8 GB, or ~141 sequences at 1,500 held tokens instead of ~264. The team keeps the 95 slots and accepts the KV cut. At peak, the decode/KV working set exceeds the reduced pool; preemption and queueing push p95 TTFT from around the 0.6 s target to multi-second levels, and the rank-16 tenants pay for a rank-64 tenant's slot padding even though their adapters never changed. The fix was not "more GPUs": it was to run separate pools by rank — a rank-16 pool that keeps 96 slots and 51.9 GB KV, and a small rank-64 pool sized for the few tenants that need it — or to standardize the shared tier on rank 16. **Lesson:** adapter capacity is priced in *configured slots*, not at each adapter's actual bytes; a single higher-rank tenant can invalidate the memory ledger for everyone else, and the change should be caught in the pre-onboarding arithmetic before a restarted `max_lora_rank` lands in production.

## Spoken Answer, Follow-Ups, and Red Flags

**60–90 second spoken answer.** "I'd start from the memory ledger: base weights, slot-sized adapters at the configured maximum rank, KV, workspace, and the host and cold tiers. For a typical 8B model, a rank-16 all-linear adapter is about 84 MB; where it sits matters more than its size. I'd keep a bounded hot set on the GPU with `max_lora_rank` and target modules chosen deliberately, a host warm tier sized by the cold-tail rate, and admission that only admits a cold-adapter request if the load plus queue plus prefill fits its TTFT deadline. Routing prefers a replica where the adapter is hot or warm, subject to load and KV headroom; I replicate hot adapters instead of pinning tenants to replicas. Batching uses adapter-aware kernels so the base weights are read once per step; distinct rank-64 adapters add much more traffic than rank-16 ones, and naive per-adapter groups multiply base reads. Cache keys include base revision, adapter version, tokenizer/template, precision, and tenant salt; an adapter changes KV, so cross-adapter reuse is a correctness bug and cross-tenant reuse is a privacy incident. Fairness is quota over adapter slots, host memory, cold-load I/O, and KV, charged by token and slot-time. Lifecycle is immutable versions plus aliases: pin in-flight requests, roll back by alias, revalidate on base upgrades, and purge from GPU, host, object store, cache namespaces, and merged weights on deletion. I'd measure TTFT and goodput split by hot/warm/cold and adapter, slot wait, cold-load queue, and per-adapter quality."

**Follow-ups:** What happens to p95 when only 3% of requests are cold, and why? How do you size host RAM? Why not pin every adapter? What breaks if one adapter is rank 64? How do you prove tenant A's cache blocks are never served to tenant B? Where does the version live in the request path, and what does a retry do? What does a batch with two adapters need to get right? Which metrics page someone at 3 a.m.?

**Red flags:** "We'll just load the adapter on each request"; pricing adapters at actual bytes while the engine sizes slots at max rank; ignoring `max_device_loras` and assuming the hot pool is the per-batch limit; pinning every adapter and then wondering why the tail starves; routing purely by tenant affinity; silently serving the base model when an adapter is missing; cache keys that omit adapter or tenant; treating a cache hit as authorization; hot-loading arbitrary remote adapters in production; "deleting" an adapter by deleting its file; one aggregate TTFT or hit-rate number with no residency or adapter slice.

## Primary References and Revision Date

Links and docs accessed **24 December 2026**. Engine flags, defaults, and naming change; pin the versions you actually run. Volatile claims below are tied to the cited documentation snapshot; paper results are the authors' own and do not transfer automatically.

- **LoRA:** Hu et al., "LoRA: Low-Rank Adaptation of Large Language Models," 2021 — <https://arxiv.org/abs/2106.09685>. Low-rank update formulation used in the adapter-size arithmetic.
- **Multi-tenant LoRA kernels and serving:** Chen et al., "Punica: Multi-Tenant LoRA Serving," 2023 — <https://arxiv.org/abs/2310.18547>. SGMV batched heterogeneous-adapter kernel; authors report 12× higher throughput at a fixed cluster size versus prior serving systems with about 2 ms added per token in their evaluation.
- **Adapter paging and scale:** Sheng et al., "S-LoRA: Serving Thousands of Concurrent LoRA Adapters," 2023 — <https://arxiv.org/abs/2311.03285>. Host-resident adapters, unified paging for adapter weights and KV, tensor parallelism, and custom kernels.
- **vLLM LoRA documentation:** "LoRA Adapters," vLLM docs, updated 1 December 2026 — <https://docs.vllm.ai/en/stable/features/lora.html>. Per-request adapters, `max_loras` / `max_lora_rank` / `max_cpu_loras`, target-module and embedding-module behavior, dynamic load/unload and its security warning.
- **vLLM prefix caching:** "Automatic Prefix Caching," vLLM design documents — <https://docs.vllm.ai/en/stable/design/prefix_caching.html>. Block-hash components including LoRA IDs and cache salts; SHA-256 default as of v0.11; `cache_salt` isolation and timing-attack motivation.
- **SGLang LoRA documentation:** "LoRA Serving," SGLang docs, last modified 18 December 2026 — <https://docs.sglang.io/docs/advanced_features/lora>. `max_device_loras`, `max_host_loras`, eviction policies, pinning, overlap-loading caveats and example, drain threshold, admin-key-protected load/unload, backend options.
- **Batching, prefix reuse, and gateways:** [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), [KV Cache Management](ai-inference-kv-cache.md), [Inference Gateways & Streaming](ai-inference-gateway-serving.md), and [Inference Engine Surgery](ai-inference-engine-surgery.md) cover the mechanisms this chapter builds on; PagedAttention is Kwon et al., SOSP 2023 — <https://arxiv.org/abs/2309.06180>. Gateway API Inference Extension (adapter and prefix-cache signals in endpoint picking): <https://gateway-api-inference-extension.sigs.k8s.io/>.
- **Quality and cost of routing across model variants:** [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md) and [Fine-Tuning](ai-fine-tuning.md) (serving-bundle versioning and serving-cost checklist).
