# Distributed Inference and Parallelism

Serving a 70B–405B model is a distribution problem before an optimization problem: weights do not fit one device, KV grows, and each extra GPU adds a link that can be slow, congested, or dead. This chapter covers how inference is partitioned across GPUs and nodes, what communication costs, and how placement, disaggregation, routing, and failure handling fit together. It builds on the byte and FLOP fundamentals in [Napkin Math](ai-inference-napkin-math.md) and the request path traced in [Life of an LLM Call](ai-inference-life-of-a-call.md); the [overview](ai-inference-overview.md) places it in the book's sequence.

**Scope.** The focus is partitioning, communication, and coordination: how work is split, what moves between GPUs, where the bytes travel, and how replicas are routed, scaled, and recovered. Hardware selection, capacity planning, power and cooling, fleet autoscaling, and cost accounting belong to [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md); engine internals are in [Inference Engine Surgery](ai-inference-engine-surgery.md).

## Table of Contents

1. [Mental Model and Scope](#mental-model-and-scope)
2. [The Parallelism Toolkit](#the-parallelism-toolkit)
3. [How Collectives Move Bytes](#how-collectives-move-bytes)
4. [Interconnect Hierarchy and Topology](#interconnect-hierarchy-and-topology)
5. [Worked Placement for 70B Dense](#worked-placement-for-70b-dense)
6. [405B Dense and MoE Placement](#405b-dense-and-moe-placement)
7. [Prefill Decode Disaggregation](#prefill-decode-disaggregation)
8. [Orchestration with Ray and Kubernetes](#orchestration-with-ray-and-kubernetes)
9. [Routing, Stragglers and Tail Latency](#routing-stragglers-and-tail-latency)
10. [Failure Modes and Recovery](#failure-modes-and-recovery)
11. [Lab and Diagnostic Checklist](#lab-and-diagnostic-checklist)
12. [Practice Questions](#practice-questions)
13. [Key Takeaways](#key-takeaways)
14. [Sources and Further Reading](#sources-and-further-reading)

## Mental Model and Scope

One **model replica** is a team of GPUs holding one copy of the model; a gateway spreads requests across replicas, and GPUs inside a replica cooperate on every token. Placement must satisfy **capacity** (weights, KV, activations, workspace, and buffers fit each GPU's HBM), **communication** (per-layer or per-token traffic fits TTFT and TPOT on the fabric), and **coordination** (KV-aware routing, stragglers, failures, and draining without dropping streams).

The heuristic: **keep the most frequent communication in the fastest, most reliable domain.** Per-layer TP collectives belong inside one NVLink node; pipeline handoffs, expert routing, and P/D KV transfer can cross slower links if sized correctly. More GPUs do not automatically speed one request: TP or PP add synchronization that can cancel the gain, and DP never shortens it.

## The Parallelism Toolkit

| Strategy | Split | Replicated | Communication | Single-request effect | Best fit |
|---|---|---|---|---|---|
| **Data parallelism (DP)** | Requests or batches | Whole replica | None between replicas | None | Throughput, availability if it fits |
| **Tensor parallelism (TP)** | Matrices and heads per layer | Small buffers | All-reduce or reduce-scatter/all-gather per layer | Cuts compute time; adds sync each step | Fits one fast node, not one GPU |
| **Pipeline parallelism (PP)** | Layer stages | Each stage once | Point-to-point activations | Adds hops and fill/drain delay | Too big for one node; throughput |
| **Expert parallelism (EP)** | MoE experts | Dense and attention layers | All-to-all per MoE layer | Cuts weight memory; skew-sensitive | Large sparse MoE |
| **Context parallelism (CP)** | Sequence positions and KV | Weights per rank | KV exchange in attention | Long context; extra attention traffic | Extreme contexts |

**TP** splits each layer's projection matrices. Megatron-LM's column- and row-parallel scheme combines each rank's partial result with an all-reduce before the next layer (two per transformer layer in the forward pass). Weights, activations, and attention **KV heads** are normally sharded the same way: with `H_kv` KV heads and TP size `t`, each rank holds `H_kv / t` KV heads, so per-rank KV per token falls by `t` while **aggregate KV for a fixed sequence is unchanged** — each token's keys and values are stored once across the replica, not once per rank. Aggregate KV *headroom across a node* can still rise with TP because sharded weights replace duplicated ones: on eight 80 GB H100s, two TP = 4 replicas hold 264 GB of KV headroom while one TP = 8 replica holds 404 GB (the 70B table below), but that is a weight-duplication effect, not extra KV per sequence.

Two layouts break that invariance, and head divisibility is an **engine/layout constraint, not a mathematical universal**. **KV-head replication:** when TP exceeds the KV-head count — for example, an MQA model with one KV head at TP = 8 — engines commonly replicate heads so every rank gets at least one; each rank then keeps a copy, and aggregate stored KV grows with the replication factor. As of 24 December 2026, vLLM's configuration computes per-GPU KV heads as `max(1, total_kv_heads // tp_size)` — replicating when KV heads are fewer than TP ranks — and its documentation requires the attention-head count to be divisible by TP size (suggesting PP otherwise); other sharding schemes can pad or split matrices differently. **DP attention:** data-parallel engines (used, for example, with expert parallelism for large MoE models) run attention on independent request batches and each engine owns an independent KV cache; a request's KV stays on one engine, so deployment-wide KV is additive across engines and tracks engine count and concurrency rather than being sharded by KV heads inside one replica. Without NVLink, per-layer TP collectives are costly; vLLM's guidance starts with TP when a model fits one node and adds PP across nodes otherwise.

**Numeric memory check** (same 70B GQA layout as the [KV Cache Management](ai-inference-kv-cache.md) worked example): total KV is 320 KiB (327,680 B) per token per sequence, so an 8K (8,192-token) sequence is 2.68 GB. At TP = 4, each rank holds 2 of the 8 KV heads — 80 KiB per token and 0.67 GB per 8K sequence — while the four ranks together still hold 2.68 GB. The kv-cache example's 44-sequence pool agrees: 44 × 2.68 GB ≈ 118 GB aggregate, about 29.5 GB per rank, inside its 120 GB KV pool. At TP = 8, each rank holds 40 KiB per token (0.34 GB per 8K sequence) and aggregate is still 2.68 GB. With MQA (1 KV head) at TP = 8 under head replication, each of the eight ranks keeps the full 40 KiB per token, so the same modeled 8K sequence occupies 0.34 GB per rank and ≈2.68 GB aggregate — eight copies for a model whose true per-sequence KV is 0.34 GB. Always specify whether a KV figure is per rank, per sequence, or replica-aggregate.

**PP** gives each stage a block of layers and passes activations forward. Only boundary activations move, so slower links suffice, but the stages must wait on one another. In a **GPipe-style fill/drain approximation** for `p` equal-duration stages and `m` independent microbatches, each stage is busy for `m` of the `m + p - 1` slots and idle for the other `p - 1`, so the bubble fraction is about `(p - 1) / (m + p - 1)`. That assumes balanced stage times, `m` independent microbatches, and no handoff or scheduler gaps; it models training-style microbatch scheduling (where forward/backward ordering and stage imbalance change the full schedule), not general autoregressive decode. Decode tokens of one sequence arrive sequentially and cannot fill the pipe like independent microbatches; concurrency comes from other sequences' tokens in flight. One decode token still visits every stage in order, so its critical path is the sum of stage times plus `p - 1` handoffs, and with enough concurrent tokens to fill the pipeline, steady-state throughput approaches the slowest stage's rate (or the handoff bandwidth/latency, if that binds instead). KV is sharded by layers across stages, so each stage holds only its own layers' KV and aggregate KV is unchanged.

**EP** spreads MoE experts across ranks. Each layer routes tokens to top-k experts, exchanges tokens with remote owners, and returns results: two all-to-alls per layer. DeepSeek-V3 reports 671B total but only 37B active parameters per token; all experts stay resident. EP often pairs with data-parallel attention; see [Dense, Sparse and MoE Serving](ai-inference-dense-sparse-moe.md).

**CP** splits the sequence; attention then needs KV from other ranks, for example through ring passing, while FFN work stays local. It targets very long contexts. **Hybrids are normal:** TP inside nodes plus PP across nodes for 405B, DP attention with EP for MoE, and DP replicas behind the gateway.

## How Collectives Move Bytes

NVIDIA NCCL defines the core operations. **AllReduce** sums across ranks and gives every rank the result; **AllGather** delivers every shard to every rank; **ReduceScatter** reduces into one shard per rank; **AlltoAll** sends a different chunk from each rank to every peer. ReduceScatter plus AllGather equals AllReduce. With `S` the full tensor in bytes and `p` ranks, a ring moves roughly:

| Operation | What moves | Per-rank bytes (ring) | Where it appears |
|---|---|---|---|
| **AllReduce** | Summed partials to every rank | `2 x (p - 1) / p x S` | TP partial sums |
| **AllGather** | All shards to every rank | `(p - 1) / p x S` | Output gathering; half an AllReduce |
| **ReduceScatter** | Sums, one shard per rank | `(p - 1) / p x S` | Paired with AllGather in TP variants |
| **AlltoAll** | Distinct chunk per peer | `(p - 1) / p x S` | MoE dispatch and combine |
| **Send / Receive** | Tensor to one peer | `S` | PP handoff; P/D KV transfer |

Cost is roughly `fixed latency per collective + per-rank bytes / effective bandwidth`, plus congestion and algorithm variance. **Bandwidth scales with bytes and batch size; fixed latency scales with the number of collectives.** Cross-node TP therefore hurts tail latency even when average bandwidth looks adequate.

**Illustrative TP budget.** With 80 layers, hidden size 8,192, BF16 activations, two all-reduces per layer, TP = 8, and a 32-token decode batch, each all-reduce carries `32 x 8,192 x 2 = 0.5 MiB`; each rank rings `2 x (7/8) x 0.5 = 0.875 MiB` per collective, and 160 collectives means about **140 MiB per rank per decode step**. At an assumed 400 GB/s effective NVLink (H100 peak is 900 GB/s), that is about 0.37 ms; an assumed 5 µs fixed cost per collective adds 0.8 ms, for roughly **1.2 ms per step**. On a 400 Gb/s InfiniBand port (50 GB/s line rate, assume 40 GB/s effective) the traffic takes about 3.7 ms. These are estimates, not measurements.

## Interconnect Hierarchy and Topology

Peak figures come from vendor pages in [Sources](#sources-and-further-reading); re-check current datasheets.

| Domain | Example | Peak bandwidth | Use |
|---|---|---|---|
| **GPU HBM** | H100 SXM, H200 SXM, MI300X | 3.35, 4.8, 5.3 TB/s | Weights, KV, activations; usual decode bottleneck |
| **Scale-up** | NVLink/NVSwitch in an 8-GPU HGX or DGX node | 900 GB/s per H100/H200 GPU | TP collectives, peer KV traffic |
| **Host** | PCIe Gen5 x16 | 128 GB/s per H100/H200 GPU | CPU-GPU, NIC, storage paths |
| **Scale-out** | 400 Gb/s InfiniBand or 400/800 GbE with RDMA | 50 or 100 GB/s line rate per port; multi-rail adds aggregate | PP handoffs, EP all-to-all, P/D KV transfer |
| **Storage** | Local NVMe, network filesystems, object stores | Cluster-dependent | Weight loads, images, logs, KV offload |

An 8-GPU HGX/DGX server puts eight GPUs in one NVSwitch domain, so TP = 8 keeps collectives on NVLink. The H100 page cites 900 GB/s fourth-generation NVLink and NDR InfiniBand; DGX B200 lists eight ConnectX-7 adapters up to 400 Gb/s plus two BlueField-3 DPUs, and GB200 NVL72 joins 72 Blackwell GPUs with 130 TB/s of NVLink Switch bandwidth and liquid cooling. Principles: **TP inside a node, PP across nodes, EP on a fabric with enough all-to-all bandwidth, and P/D placement that minimizes KV transfer distance.**

**GPUDirect RDMA** lets adapters read and write GPU memory directly; vLLM requires settings such as `IPC_LOCK` and shared memory and says to confirm NCCL logs show `NET/IB/GDRDMA` rather than `NET/Socket`. **Topology-aware placement** means reserving whole nodes for a TP group, aligning NIC rails, and keeping bulk traffic off interactive links, or TPOT tails masquerade as compute problems.

## Worked Placement for 70B Dense

**Assumptions (illustrative):** dense 70B, 80 layers, hidden 8,192, grouped-query attention (GQA) with 8 KV heads and head dim 128, BF16 weights and KV. Hardware: 8 x H100 SXM (80 GB, 3.35 TB/s, 989 TFLOPS dense BF16 peak, 900 GB/s NVLink). Reserve 12 GB per GPU for activations, workspace, runtime, and buffers; ignore fragmentation, prefix caches, and scheduler overhead. Decimal GB.

This placement case changes the pool dimension from [Napkin Math](ai-inference-napkin-math.md) ledger L1: 8×H100 on one node with a 12 GB/GPU reserve (404 GB KV headroom), versus L1's 4×H100 with a 10 GB/GPU reserve (140 GB KV budget). It keeps L1's model and KV-per-token rows; do not combine its 404 GB headroom with L1's 140 GB budget.

- **Weights:** `70e9 x 2 = 140 GB`; a 120 GB card or a 2 x 80 GB pair cannot hold this comfortably.
- **KV per token:** `2 x 80 x 8 x 128 x 2 = 327,680 bytes` (0.328 MB per token per sequence).
- **KV per sequence:** 2.68 GB at 8K context, 5.37 GB at 16K, 10.74 GB at 32K.

| Placement | GPUs | Weights per GPU | KV headroom | Max sequences 8K / 32K | Notes |
|---|---|---|---|---|---|
| TP = 2 | 2 x 80 GB | 70 GB | negative after reserve | does not fit | No room for KV |
| TP = 4 | 4 x 80 GB | 35 GB | 132 GB | about 49 / 12 | Two replicas per node give 264 GB KV, but duplicate weights |
| **TP = 8** | 8 x 80 GB | 17.5 GB | **404 GB** | **about 150 / 37** | One replica per node; all collectives on NVLink |
| TP = 4, PP = 2 | 8 x 80 GB, two nodes | 17.5 GB | 404 GB | about 150 / 37 | Same aggregate KV, slower link, two failure domains |

Start with **TP = 8 on one 8-GPU H100 node per replica**: maximum KV per node, no cross-node collectives, one clean failure unit. Run at least two replicas (16 GPUs) behind the gateway so a node can be drained or lost. TP = 4 suits smaller nodes or when two failure domains per node outweigh KV capacity.

KV capacity is not usable concurrency. At the memory limit of about 150 sequences at 8K, one decode step reads 140 GB of weights plus `150 x 2.68 = 403 GB` of KV; at an assumed 70% of aggregate HBM bandwidth (about 18.8 TB/s), that is roughly 29 ms per token, versus about 12 ms at a batch of 32. vLLM's startup log reports its actual `GPU KV cache size` and `Maximum concurrency for N tokens per request`; use those over hand estimates. Prefix sharing and KV quantization shift the balance; see [KV Cache Management](ai-inference-kv-cache.md) and [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md).

## 405B Dense and MoE Placement

**Assumptions (illustrative):** dense 405B (Llama 3's largest is a dense transformer with 405B parameters and up to 128K context), 126 layers, hidden 16,384, GQA with 8 KV heads, head dim 128, BF16 KV, 12 GB reserve per GPU. BF16 weights are `405e9 x 2 = 810 GB`; FP8 weights about `405 GB` before scales, metadata, and workspace, with accuracy and kernel caveats covered elsewhere. KV is `2 x 126 x 8 x 128 x 2 = 516,096 bytes` per token (0.516 MB): **4.23 GB per 8K sequence, 16.92 GB per 32K**. H100 SXM nodes hold 640 GB; H200 SXM (141 GB, 4.8 TB/s, same compute class per NVIDIA's table) nodes hold 1,128 GB.

| Placement | Total HBM | Weights | KV headroom | Max sequences 8K / 32K | Assessment |
|---|---|---|---|---|---|
| 8 x H100, BF16 | 640 GB | 810 GB | does not fit | n/a | Weights exceed node memory |
| 8 x H100, FP8 | 640 GB | 405 GB | 139 GB | about 32 / 8 | One node, little KV for long contexts |
| 8 x H200, BF16 | 1,128 GB | 810 GB | 222 GB | about 52 / 13 | BF16 in one NVLink domain |
| 8 x H200, FP8 | 1,128 GB | 405 GB | 627 GB | about 148 / 37 | Large KV headroom; FP8 caveats |
| 16 x H100, BF16, TP 8 x PP 2 | 1,280 GB | 810 GB | 278 GB | about 65 / 16 | Two nodes; more KV than 8 x H200 BF16; slower handoffs |
| 16 x H100, FP8, TP 8 x PP 2 | 1,280 GB | 405 GB | 683 GB | about 161 / 40 | Most KV on H100s; FP8 plus two-node pipeline |

**BF16 405B needs more than one 8 x 80 GB node.** Use higher-memory GPUs (H200 or newer Blackwell-class capacity) or two H100 nodes with TP = 8 per node and PP = 2; FP8 roughly doubles KV headroom on H100 at the cost of quantization risk. PP lets 405B cross node boundaries: each node holds about half the layers and KV, an 8K sequence occupies about 2.11 GB per stage, and a 16-token inter-stage activation is only `16 x 16,384 x 2 = 0.5 MiB`. The price is pipeline bubbles and an extra hop per token.

Decode speed follows memory bandwidth: each H100 reads its 50.6 GB share of FP8 weights per step in about 21.6 ms at an assumed 70% of 3.35 TB/s (BF16 on 8 x H200: about 30 ms for 101 GB per GPU), before KV reads and collectives. The bottleneck is **reading hundreds of GB of weights per step**, not arithmetic; parallelism spreads reads across HBM channels, while only faster memory or lower precision reduces them.

**MoE contrast (illustrative, not a benchmark):** DeepSeek-V3's report gives 671B total and 37B activated parameters. At FP8, roughly 671 GB of weights must be resident before scales, metadata, KV, and workspace, so it does not fit 8 x H100 (640 GB), though per-token weight compute is only about `2 x 37e9 = 74 GFLOP` versus 810 GFLOP for 405B dense. It fits 8 x H200 or 16 x H100: total parameters drive memory, active parameters drive compute. A 16-rank EP layout all-to-alls every MoE layer. Assume hidden size 7,168, top-k 8, 58 MoE layers, and **32 token rows per rank** (512 tokens across the 16 ranks), with BF16 token payloads. Each token's top-8 dispatch payload is `8 × 7,168 × 2 = 112 KiB`; one rank's 32 tokens therefore send about 3.67 MB of dispatch per layer and receive a comparable combine volume, so budget roughly 7.3 MB per rank per layer for both exchanges. Across 58 layers that is about 425 MB per rank per step: roughly 1.1 ms at an assumed 400 GB/s effective NVLink, versus 10.6 ms at 40 GB/s effective InfiniBand, before imbalance and contention. DeepSeek-V3's MLA also changes KV math; see [KV Cache Management](ai-inference-kv-cache.md) and [Dense, Sparse and MoE Serving](ai-inference-dense-sparse-moe.md).

## Prefill Decode Disaggregation

In a monolithic engine, prefill and decode share GPUs. Large prefill is typically compute-bound and processes prompt tokens in parallel; small-batch decode is usually memory-bandwidth-bound and emits one token per active sequence per step while reading growing KV. Kernel choice, context length, batch size, communication, and runtime can shift which resource binds, so verify the bottleneck per workload rather than assuming it. Long prefills compete with decode and spike TPOT; long outputs hold KV that new prefills need.

**Disaggregated serving** gives each phase its own pool: **prefill (P) workers** compute prompt KV and hand it to **decode (D) workers**, which generate tokens and stream them back. DistServe (OSDI 2024) frames this as eliminating prefill-decoding interference and decoupling the phases' resource-allocation and parallelism plans, so each pool can have its own replica count, TP/PP shape, or GPU type. Ray Serve LLM documents a P/D guide; vLLM lists disaggregated prefilling as experimental with pluggable KV connectors (NIXL, Mooncake, LMCache). Capabilities vary by version.

```mermaid
flowchart LR
    C[Client] --> G[Gateway and admission]
    G --> R[Router]
    R -->|new request| P[Prefill pool]
    P -->|KV blocks over NVLink or RDMA| D[Decode pool]
    D -->|token stream| G
    G -.->|KV or prefix-aware route| D
    P -.->|optional cache| K[KV store]
```

**The KV handoff is the hard part.** Prefill's KV must be serialized, transferred in a layout the decode engine and its TP shards can consume, and acknowledged before decode continues. At an assumed 40 GB/s effective per flow over a 400 Gb/s InfiniBand port:

| Prompt | Model and KV precision | KV bytes | Transfer at 40 GB/s | At 400 GB/s NVLink |
|---|---|---|---|---|
| 8K tokens | 70B-class, BF16 KV | 2.68 GB | 67 ms | 7 ms |
| 8K tokens | 405B-class, BF16 KV | 4.23 GB | 106 ms | 11 ms |
| 32K tokens | 405B-class, BF16 KV | 16.92 GB | 423 ms | 42 ms |
| 32K tokens | 405B-class, FP8 KV | 8.46 GB | 211 ms | 21 ms |

Transfer can be chunked and overlapped as KV blocks become ready, and prefix caching can avoid transfer. Even so, a cross-node handoff of a long 405B prompt can add hundreds of milliseconds to TTFT, while same-node NVLink transfer is an order of magnitude cheaper; put P and D close together.

**When it pays off:** high volume keeps both pools utilized; mixed long-prompt and long-output traffic; tight TTFT and TPOT targets at once; fast east-west networking; a team able to operate an extra state machine. **Avoid it** for small models or short prompts, low or bursty traffic, weak interconnect, or when chunked prefill, separate queues, admission control, and prefix caching already meet SLOs. DistServe's authors report up to 7.4x more requests or 12.6x tighter SLO on their evaluated models and requirements against their tested baselines; these are paper-reported results for their setups, not guarantees for yours. See [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md) and [Production System Design](ai-inference-system-design.md) for a P/D fleet walkthrough.

## Orchestration with Ray and Kubernetes

Ray and Kubernetes solve different layers of the same problem. **Kubernetes** manages machines: it schedules pods onto nodes, exposes GPUs through vendor device plugins (for example `nvidia.com/gpu`), labels node types, enforces quotas, and provisions nodes when pods cannot be placed. **Ray** is a distributed Python runtime that starts workers and places actors; vLLM uses it to launch one TP/PP worker per GPU. **Ray Serve** adds replica-level serving, routing, and autoscaling, with LLM guides for cross-node parallelism, data-parallel attention, KV-aware routing, P/D disaggregation, and gang scheduling; **KubeRay** runs Ray clusters on Kubernetes. Neither makes collectives fast: the engine still owns TP, PP, EP, and CP inside a replica.

| Layer | Examples | Owns | Does not solve |
|---|---|---|---|
| Gateway and control plane | API gateway, admission, auth, quotas, retries | Which replica gets a request; fallback; streaming | Partitioning; GPU placement |
| Serving runtime | Ray Serve, KubeRay, KServe, engine-native multi-node | Replica lifecycle, placement groups, autoscaling, routing hooks | Per-layer sharding; KV transfer layout |
| Cluster scheduler | Kubernetes, node autoscalers, gang schedulers | Nodes, pods, GPUs, labels, quotas, failure domains | Rank placement; request semantics |
| Engine | vLLM, SGLang, TensorRT-LLM, TGI | TP/PP/EP/CP workers, KV allocation, batching, collectives | Cross-replica routing and availability |

vLLM uses Ray for multi-node inference and multiprocessing for one node, with TP size equal to GPUs per node and PP size equal to the number of nodes. Every rank must run before NCCL initializes, so placement groups or gang scheduling avoid half-scheduled hangs. Rank traffic needs direct pod-to-pod networking, not a Service load balancer; containers need IPC, shared memory, and RDMA device access. Device-plugin GPUs are requested whole in limits, so pinning eight GPUs to one NVLink domain means requesting eight with placement constraints; node labels and taints keep accelerator types apart, and mixing generations in one TP group causes unexplained tails. [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md) covers pools and autoscaling; routing and admission are in [Inference Gateways and Streaming](ai-inference-gateway-serving.md).

## Routing, Stragglers and Tail Latency

Replica routing decides how much provisioned capacity is usable. Round-robin ignores request size: a 32K prompt costs far more prefill work and KV than a 500-token question. Better policies track outstanding work, pick the least-loaded replica, and use KV or prefix awareness so repeated system prompts and multi-turn chats return to the replica holding their cache. P/D adds a stage: pick a P worker, then a D worker with room for KV and output. Retries can double load on a saturated pool, so separate retry budgets from capacity.

**Stragglers are a distributed-inference tax.** TP and EP collectives synchronize ranks every layer, so a replica advances at its slowest rank's pace: if one of eight ranks is 20% slower, synchronized steps are roughly 20% slower. Pipeline stages share the problem. Causes include thermal throttling or clock changes, ECC retries, a degraded NVLink or InfiniBand link, host CPU jitter, congested traffic, hot experts, and mixed GPU SKUs.

Diagnose with per-rank step time, collective wait, clocks, temperature, power, ECC/XID, NVLink and IB counters, and scheduler state. A normal p50 with elevated p99 and higher collective wait on specific ranks points to a straggler or fabric issue rather than a kernel regression. Mitigate with homogeneous groups, topology-aware placement, draining suspect nodes, outlier ejection, balanced stages, and EP routing that avoids concentration.

## Failure Modes and Recovery

| Failure or anti-pattern | What users see | Design response |
|---|---|---|
| One rank fails or hangs in a TP/PP/EP group | Replica errors or stalls; NCCL hangs | Replica is the failure unit; timeouts; restart on healthy nodes; retry elsewhere |
| GPU XID, ECC, thermal throttle, degraded link | Rising TPOT or intermittent errors | Per-rank health telemetry; drain and replace; spare capacity |
| Node or rack loss | Sudden capacity drop | N+1 spare across failure domains; anti-affinity; rehearsed failover |
| KV OOM or runaway context | Preemption, recompute, rejected requests | Admission and KV headroom; prompt/output limits; [KV Cache Management](ai-inference-kv-cache.md) eviction policy |
| P/D handoff timeout, lost KV, version skew | TTFT errors, leaked KV blocks, wrong output | Explicit states and cleanup/TTL; pinned model and layout versions; idempotent transfer |
| Cold start or weight-load storm | Replicas not ready for tens of seconds | Warm floor and spares; cached images and weights; readiness only when warm |
| Scale-down kills active streams | Truncated responses | Drain before termination; scale only idle replicas; scale on queue and KV demand, not GPU utilization |
| Live reconfiguration of TP/PP/EP | Restarts or stalled groups | Treat layout changes as redeployments unless the engine documents safe elastic reconfiguration; blue-green groups |

**Checkpoints and state.** Inference weights are static, versioned artifacts: a checkpoint here is a stored model revision (often quantized), not per-token state. Scheduler state and KV are ephemeral; a crashed replica loses in-flight streams and KV. Some engines offload KV to CPU, SSD, or remote stores for prefix reuse or migration; session state that must survive replica loss belongs in a durable store at the gateway. Version identity spans model revision, tokenizer/template, precision and KV layout, engine version, and parallelism shape, because KV handoff or cache reuse across mismatched layouts is unsafe.

**Elastic scaling.** Adding or removing whole replicas is routine in Ray Serve and Kubernetes. Changing a replica's shape (TP = 8 to 4, or EP = 8 to 16) usually requires restarting and reloading weights; batch pools tolerate that, interactive pools need warm spares and draining. vLLM lists an Elastic EP Ray example; verify such features for your version. Cold start bounds scale-out: loading a 405B FP8 checkpoint of about 405 GB at an assumed 25 GB/s takes about 16 seconds before warmup, so scaling on lagging signals is already too late for a burst.

## Lab and Diagnostic Checklist

**Paper lab.** Use the calculator on the placement table: vary context 8K to 32K, KV heads 8 to 4, or precision; then decide what runs out first: weight memory, KV capacity, or the communication budget.

```python
# Illustrative placement and KV-capacity estimate only; not a benchmark.
# Decimal GB. Assumes weights and KV are fully sharded across all GPUs.
def kv_bytes_per_token(layers, kv_heads, head_dim, kv_bytes):
    return 2 * layers * kv_heads * head_dim * kv_bytes

def placement(params_b, weight_bytes, layers, kv_heads, head_dim, kv_bytes,
              context_tokens, gpus, gpu_mem_gb, reserve_gb=12.0):
    weights_gb = params_b * 1e9 * weight_bytes / 1e9
    per_seq = kv_bytes_per_token(layers, kv_heads, head_dim, kv_bytes) * context_tokens / 1e9
    headroom = gpus * (gpu_mem_gb - reserve_gb) - weights_gb
    max_seqs = int(headroom // per_seq) if headroom > 0 else 0
    return {"weights_gb": round(weights_gb, 1), "kv_per_seq_gb": round(per_seq, 2),
            "kv_headroom_gb": round(headroom, 1), "max_seqs": max_seqs}

# 405B-class, FP8 weights, BF16 GQA KV, 32K context, 8 x 80 GB GPUs:
print(placement(405, 1, 126, 8, 128, 2, 32768, 8, 80))
```

**Hardware lab.**

1. Start an engine with TP = 2 or 4 on your GPUs. Record the startup log's KV-cache token capacity and maximum concurrency for your `max_model_len`, compare with the formula, then run a fixed workload at two or three concurrency levels and plot TTFT, TPOT, and throughput.
2. With two nodes, launch a small model at TP = 8 and PP = 2. Run an all-reduce bandwidth test, set `NCCL_DEBUG=TRACE`, and confirm the transport (`NET/IB/GDRDMA` versus `NET/Socket`). Then kill a worker rank and time replica recovery, saturate the east-west link and watch TPOT tails, and add a slow rank to see which metrics separate compute slowness from collective wait.

**Diagnostic checklist.**

- [ ] Weights, KV, reserve, and buffers fit per GPU using the engine's reported KV capacity.
- [ ] TP ranks stay within one NVLink domain; PP or EP uses the fabric it needs.
- [ ] Per-rank step time, collective wait, clocks, temperature, and ECC/XID are tracked.
- [ ] Multi-node transport is confirmed RDMA-capable; topology and NIC rails are documented.
- [ ] Gateway routes by outstanding work and KV/prefix locality; retries cannot overwhelm a saturated pool.
- [ ] Replica failure, node drain, and rolling upgrade are rehearsed; recovery time is measured against SLO.
- [ ] p99 TTFT and TPOT are checked at realistic prompt/output mixes, not only median batch size.

## Practice Questions

1. **70B BF16 fits on one 8 x H100 node; a teammate proposes TP = 16 across two nodes to halve TPOT. What do you expect?** Capacity is solved, so TP = 16 helps only if per-token compute binds. It doubles ranks, puts all-reduces on a much slower link, and doubles straggler exposure. Compare `nccl-tests` and per-collective latency with the 1.2 ms intra-node budget; consider DP replicas or PP instead.
2. **A 405B FP8 service on 8 x H100 handles 8K contexts but OOMs on 32K prompts. Options?** Admit fewer concurrent long requests, use FP8 KV, cache shared prefixes, move to more HBM (8 x H200 or 16 x H100), or use CP. Compute KV per sequence and headroom first; extra GPUs help only if they add HBM.
3. **p99 TPOT doubles on one replica while p50 and kernel times look normal.** Check per-rank step time and collective wait, clocks, power, ECC/XID, NVLink/IB counters, host CPU jitter, and EP skew; compare with healthy replicas, then drain and replace or rebalance.
4. **Can cross-node P/D serve 32K-token 405B-class prompts with BF16 KV over 400 Gb/s InfiniBand?** 16.9 GB of KV takes about 423 ms at 40 GB/s effective, a large TTFT addition even when overlapped. Consider FP8 KV (~211 ms), same-NVLink-domain P/D, prefix sharing, or monolithic chunked prefill with admission control.
5. **Does a 671B-total, 37B-active MoE fit 8 x H100 at FP8? What does EP change?** Resident weights are roughly 671 GB before overhead, so no; start at 8 x H200 or 16 x H100. EP spreads experts, makes per-token compute depend on active parameters, and adds per-layer all-to-all whose cost and balance must be budgeted.

## Key Takeaways

- **Three checks:** fit per GPU (weights + KV + reserve), per-step communication on the right fabric, and failure handling at replica level.
- **DP scales throughput; TP lowers single-request latency until synchronization dominates; PP trades bubbles for memory reach; EP trades dense compute for all-to-all; CP targets extreme contexts.**
- **Keep TP inside one NVLink domain.** A 900 GB/s NVLink domain and 50 GB/s-per-port InfiniBand are different tiers; fixed collective latency punishes cross-node TP on every layer.
- **70B BF16 fits as TP = 8 on 8 x H100** (about 404 GB KV headroom under the stated assumptions); **405B BF16 needs 8 x H200-class memory or two H100 nodes with TP 8 x PP 2**; FP8 fits one H100 node with far less KV room.
- **P/D transfer is first-class:** a 32K, 405B-class BF16 KV cache is about 16.9 GB; place P and D accordingly or stay monolithic. Orchestration is layered: Kubernetes owns machines, Ray and Ray Serve own placement and replicas, the engine owns intra-replica parallelism, and the gateway owns routing; none removes collective cost.

## Sources and Further Reading

Vendor figures are peak specifications as of 24 December 2026; paper results come from the authors' own evaluated setups. Re-verify versions and capabilities before design or procurement decisions.

- [Megatron-LM: Training Multi-Billion Parameter Language Models Using Model Parallelism](https://arxiv.org/abs/1909.08053) — the tensor-parallel scheme (column- and row-parallel layers plus all-reduces) reused by vLLM and others; training-era results, durable mechanism.
- [The Llama 3 Herd of Models](https://arxiv.org/abs/2407.21783) — dense 405B-parameter transformer with context up to 128K, the scale anchor here.
- [DeepSeek-V3 Technical Report](https://arxiv.org/abs/2412.19437) — 671B total and 37B activated parameters per token, Multi-head Latent Attention, and DeepSeekMoE.
- [DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving](https://arxiv.org/abs/2401.09670) — P/D design and placement; the authors report up to 7.4x more requests or 12.6x tighter SLO on their evaluated setups (OSDI 2024).
- [NVIDIA NCCL Collective Operations](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/usage/collectives.html) — definitions of AllReduce, AllGather, ReduceScatter, AlltoAll, and related collectives.
- [vLLM: Parallelism and Scaling](https://docs.vllm.ai/en/latest/serving/parallelism_scaling/) — TP/PP/DP/EP guidance, Ray versus multiprocessing runtimes, the attention-head divisibility rule for TP, GPUDirect RDMA setup, and reading KV capacity from startup logs.
- [vLLM: model configuration](https://github.com/vllm-project/vllm/blob/main/vllm/config/model.py) — as of 24 December 2026, per-GPU KV heads are `max(1, total_kv_heads // tensor_parallel_size)`, replicating when KV heads are fewer than TP ranks; verify the rule for your pinned version.
- [Ray Serve Documentation](https://docs.ray.io/en/latest/serve/index.html) — LLM guides for cross-node parallelism, data-parallel attention, KV- and prefix-aware routing, P/D disaggregation, autoscaling, and gang scheduling; KubeRay links.

For interview drills, pair this with Questions 9 and 10 in [Staff LLM Inference and Architecture](ai-staff-llm-inference.md). For hardware and fleet decisions, continue to [Cluster and Fleet Engineering](ai-inference-cluster-fleet.md).
