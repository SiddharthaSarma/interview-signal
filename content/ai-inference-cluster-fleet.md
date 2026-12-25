# Cluster and Fleet Engineering

Cluster and fleet engineering turns inference into an infrastructure business: choose accelerators, fit models to them, and operate pools of capacity without overpaying for idle GPUs or missing latency objectives. This chapter covers hardware selection, model fit, capacity, autoscaling signals, health and maintenance, multi-tenancy, and cost accounting. It assumes the byte, KV, and roofline fundamentals from [Napkin Math](ai-inference-napkin-math.md); if you are new to the book, the [overview](ai-inference-overview.md) maps the chapters and their dependencies.

**Scope.** The focus here is hardware, capacity, and fleet operations. Rank placement, collectives, P/D transfer, and intra-replica parallelism are covered in [Distributed Inference and Parallelism](ai-inference-distributed.md). Vendor specifications are peak figures as of 24 December 2026 and vary by SKU and generation; re-verify current datasheets before designing or purchasing.

## Table of Contents

1. [Fleet Mental Model](#fleet-mental-model)
2. [Hardware Classes and What They Buy](#hardware-classes-and-what-they-buy)
3. [Host Fabric Storage and Racks](#host-fabric-storage-and-racks)
4. [Model Hardware Fit and Bottleneck Prediction](#model-hardware-fit-and-bottleneck-prediction)
5. [Capacity Planning and Headroom](#capacity-planning-and-headroom)
6. [Worked Sizing Example for 70B](#worked-sizing-example-for-70b)
7. [Autoscaling on KV and Queue Demand](#autoscaling-on-kv-and-queue-demand)
8. [Kubernetes and Ray in Fleet Operations](#kubernetes-and-ray-in-fleet-operations)
9. [Health Maintenance and Failure Domains](#health-maintenance-and-failure-domains)
10. [Multi Tenancy and Cost Accounting](#multi-tenancy-and-cost-accounting)
11. [Failure Modes and Anti Patterns](#failure-modes-and-anti-patterns)
12. [Lab and Diagnostic Checklist](#lab-and-diagnostic-checklist)
13. [Practice Questions](#practice-questions)
14. [Key Takeaways](#key-takeaways)
15. [Sources and Further Reading](#sources-and-further-reading)

## Fleet Mental Model

A **fleet** is a portfolio of **pools**: interchangeable placements sharing a model, engine, hardware class, SLO, and tenant set. For large models, one placement is usually one node holding one model replica (for example, TP = 8 on eight GPUs). Fleet engineering runs four loops: **select** hardware, **fit** models and predict the bottleneck, **plan capacity** for peak, failure, and growth, and **operate** through scheduling, autoscaling, health, maintenance, tenancy, and cost.

A GPU-hour is not a unit of useful work; SLO-satisfying output tokens or completed tasks per hour (goodput) is. Fleets also fail at the seams — power, cooling, network, storage, host CPU, and the control plane — not only in the model.

## Hardware Classes and What They Buy

Accelerators trade five resources: HBM **capacity** (what fits, KV, concurrency), HBM **bandwidth** (decode speed), **compute** (prefill, large-batch decode, TTFT), **interconnect** (how many GPUs cooperate), and **power/form factor** (deployment density). Vendor peaks are ceilings; kernels, software support, and availability decide what you reach.

| Accelerator or system | HBM capacity | HBM bandwidth | Dense compute peak | Power and interconnect | Role |
|---|---|---|---|---|---|
| **NVIDIA H100 SXM** | 80 GB HBM3 | 3.35 TB/s | 989 TFLOPS BF16; 1,979 TFLOPS FP8 | Up to 700 W; NVLink 900 GB/s; PCIe Gen5 128 GB/s; MIG up to 7 x 10 GB | Compute-dense workhorse |
| **NVIDIA H200 SXM** | 141 GB HBM3e | 4.8 TB/s | 989 TFLOPS BF16; 1,979 TFLOPS FP8 | Up to 700 W; NVLink 900 GB/s; MIG up to 7 x 18 GB | Long context and 405B-class weights |
| **AMD Instinct MI300X** | 192 GB HBM3 | 5.3 TB/s | 1.3 PFLOPS FP16; 2.61 PFLOPS FP8 | 750 W peak TBP; OAM; Infinity Fabric; ROCm | Memory-rich; verify engine support |
| **NVIDIA DGX B200 (8-GPU)** | 1,440 GB total HBM3e | 64 TB/s aggregate | Blackwell Tensor Cores, FP4 class (SKU-dependent) | About 14.3 kW max; 10 RU; NVLink 14.4 TB/s aggregate; 8 x ConnectX-7 up to 400 Gb/s plus 2 x BlueField-3 DPUs | Newer, higher-capacity node |

NVIDIA's Tensor Core figures are published "with sparsity" for BF16 and FP8, so dense values above are half the sparse numbers; MI300X dense peaks are from AMD's table. DGX B200 is a system figure, not a per-GPU SKU; compare vendors only after checking sparsity and clocks. Rack-scale GB200 NVL72 (72 Blackwell GPUs, 13.4 TB HBM3e, 576 TB/s, 130 TB/s NVLink Switch, liquid-cooled) enlarges the domain further, though facility readiness varies. Re-verify before ordering.

**Memory capacity buys fit:** 70B BF16 needs about 140 GB of weights, so one 80 GB card cannot host it while an 8 x 80 GB node holds one replica with KV room; 405B BF16 needs about 810 GB, pointing to 8 x 141 GB nodes or multiple nodes. **Bandwidth buys decode speed:** at small batch each token reads weights, so a 4.8 TB/s H200 reads a shard faster than a 3.35 TB/s H100 of the same compute class. **Compute buys prefill and large-batch decode**; **interconnect and form factor** decide whether eight GPUs act as one node and fit the facility.

Model classes map to pools: small models such as Phi-3-mini or TinyLlama, which fit on a single consumer GPU, use single GPUs or MIG slices; 7B–70B models fit one 8-GPU node with TP; 405B-class dense models need high-memory nodes or multi-node TP plus PP; large MoE models need resident capacity and a fabric for all-to-all traffic.

## Host Fabric Storage and Racks

**Host CPU and memory are part of the serving path.** Tokenization and detokenization, chat templates, HTTP/gRPC streaming, scheduling, logging, KV offload, and weight loading run on the host. Too few cores per GPU or an unpinned tokenizer thread leaves GPUs idle while CPU queues grow; host DRAM holds page cache and staging buffers. DGX B200, for example, lists two Xeon Platinum 8570 CPUs (112 cores), 2 TB system memory (to 4 TB), and eight internal 3.84 TB NVMe drives. Profile host CPU per GPU as seriously as GPU utilization.

| Fabric or path | Peak (illustrative) | Role | Watch-outs |
|---|---|---|---|
| **HBM** | 3.35 to 5.3 TB/s per GPU | Weight, KV, activation traffic | Capacity and bandwidth are separate limits |
| **NVLink/NVSwitch** | 900 GB/s per H100/H200 GPU; DGX B200 14.4 TB/s aggregate; GB200 NVL72 130 TB/s | Scale-up TP/EP and peer KV | Keep TP groups inside one domain |
| **PCIe Gen5 x16** | 128 GB/s per H100/H200 GPU | Host-GPU, NIC, storage; slower fallback for GPU-GPU transfers | Shared with host traffic; avoid for performance-critical TP collectives when NVLink/RDMA is available |
| **Scale-out IB or Ethernet with RDMA** | 400 Gb/s = 50 GB/s per port; 800 Gb/s = 100 GB/s; multi-rail aggregates | PP handoffs, EP all-to-all, P/D KV, replicas | Oversubscription, congestion, rail alignment; keep frontend traffic off east-west links |
| **Local NVMe and shared storage** | Cluster-dependent | Weight cache, images, logs, KV offload | Cold-start stampedes |

**PCIe is not incapable of collectives — it is the slow fallback.** NCCL and other runtimes can carry GPU-to-GPU collectives over PCIe, and can fall back further to shared-memory or socket transports when direct peer transfer or RDMA is unavailable (`NET/Socket` in NCCL logs is the warning sign; see GPUDirect RDMA below). But PCIe is shared with host traffic and offers far less bandwidth than an NVLink domain, so performance-critical TP collectives should normally use an appropriately sized NVLink fabric inside the node or RDMA between nodes; otherwise collective latency and congestion can dominate TPOT. Treat transport selection as something to validate rather than assume; the topology and transport checks below exist to keep collectives on the intended path.

**Storage sizing follows weight size.** A 70B BF16 checkpoint is about 140 GB, 405B FP8 about 405 GB, and 671B FP8 MoE about 671 GB before scales and metadata. At an assumed 25 GB/s effective shared-storage read, 405 GB loads in about 16 seconds before initialization and warmup; at 10 GB/s, about 40.5 seconds. Ten replicas starting at once read 4 TB, so cache weights on local NVMe, prefetch to warm pools, rate-limit rollouts, and include image pulls in cold-start budgets; version and content-address model artifacts and tokenizers.

**Power, cooling, and racks often decide how many GPUs you can deploy.** An H100/H200 SXM draws up to 700 W and an MI300X has 750 W peak board power; eight 700 W GPUs alone are 5.6 kW before CPUs, DRAM, NICs, fans, and PSU losses. DGX B200 lists about 14.3 kW maximum system power in 10 RU. Illustrative arithmetic: four such nodes per rack is 57.2 kW IT load, or about 74 kW facility power and matching heat at an assumed power usage effectiveness of 1.3. Many air-cooled racks cannot support that; rack-scale Blackwell systems use liquid cooling. Check PDU and breaker capacity, cooling type, inlet temperature, airflow, floor loading, and switch ports with facilities before ordering. Lower-power variants (H100 NVL at 350 to 400 W; H200 NVL up to 600 W, air-cooled) trade peak performance for deployability; measure any power-capping SLO effect. **Stranded capacity** is any resource — power, cooling, ports, IP addresses, storage bandwidth, rack units — that blocks GPUs you own.

## Model Hardware Fit and Bottleneck Prediction

**Step 1: does it fit?** Add weights, KV, activations and workspace, communication buffers, runtime overhead, and fragmentation headroom, and compare with usable HBM. Approximate weights as `parameters x bytes per parameter` (BF16 = 2, FP8/INT8 = 1, INT4 roughly 0.5 plus scales) and KV per token as `2 x layers x KV heads x head dim x bytes per KV element`. In the placement examples used in this book, a 70B-class GQA model needs about 0.328 MB of KV per token (2.68 GB per 8K sequence), and a 405B-class model at 0.516 MB per token needs about 4.23 GB per 8K sequence and 16.92 GB at 32K. Concurrency and output length multiply KV; prefix caches compete for memory. Reserve explicitly (12 GB per GPU is an illustrative start) and prefer the engine's reported KV capacity over hand estimates. See [Napkin Math](ai-inference-napkin-math.md) and [Distributed Inference and Parallelism](ai-inference-distributed.md).

**Step 2: what binds?** The roofline ridge point is `dense compute peak / HBM bandwidth`: about 295 FLOP per byte for H100 SXM (989 TFLOPS / 3.35 TB/s), 206 for H200 SXM (989 / 4.8), and about 245 for MI300X (1,300 / 5.3). BF16 decode of weights does 2 FLOPs per 2 bytes, near 1 FLOP per byte per token; a `B`-token batch reaches about `B` before KV reads add bytes, far below the ridge, so small-batch decode is usually memory-bandwidth-bound. Prefill over `T` tokens reuses weights across `T` tokens, so long prefills are usually compute-bound. KV reads grow with concurrency and context, so long-context decode can become KV-capacity- or KV-bandwidth-bound even when weights fit. Kernels, collectives, and padding shift the line.

| Regime | Usually binds | Evidence to check | Fleet lever |
|---|---|---|---|
| Short-context small-batch decode | HBM bandwidth | TPOT vs batch; HBM counters; tokens/s per GPU | Higher-bandwidth GPUs, weight quantization, larger batch within SLO |
| Long-context or high-concurrency decode | KV capacity, then KV bandwidth | KV occupancy; preemptions; TPOT vs context | More HBM, KV quantization or offload, more replicas, admission limits |
| Long-prompt prefill or large-batch serving | Tensor-core compute | TTFT vs prompt length; prefill backlog; MFU | Compute-dense GPUs, P/D pools, chunked prefill |
| MoE inference | Weight capacity plus all-to-all bandwidth | Per-expert tokens; all-to-all time; load imbalance | Wide fast fabric, EP/DP layout, routing tests |
| Multi-node TP or PP | Inter-node fabric and collective latency | Per-rank step time and wait; NCCL transport; straggler spread | Keep TP in NVLink; PP across nodes; homogeneous groups |

Predict with the roofline, then **confirm with a load test at the target prompt/output mix and concurrency** and watch which counter saturates first. Peak FLOPS says little about decode-heavy service; memory capacity says little about TTFT for long prompts.

## Capacity Planning and Headroom

Plan capacity in **SLO-satisfying work per unit time**, not GPUs. For interactive pools that is output tokens per second (or completed requests per second) at p95 TTFT and TPOT targets, measured per replica with realistic prompt and output lengths; long-context pools also track usable KV tokens. Two estimates bracket capacity: a compute lens (`required FLOPs/s / effective FLOPs/s per replica`) and a memory/bandwidth lens (KV capacity and bytes per step). Calibrate efficiency with a load test, pick the binding lens, and state margin explicitly.

| Headroom | Covers | Illustrative approach |
|---|---|---|
| **Performance uncertainty** | Lower-than-assumed MFU, kernel regressions, mix drift | Plan peak at no more than about 60% of assumed effective compute until validated; re-benchmark releases |
| **Burst** | Peak-to-average traffic, diurnal spikes, retries | Size active replicas for peak; autoscale between average and peak |
| **Failure (N+1, N+2)** | Nodes or replicas down, correlated failures, repair time | One spare replica per pool for N+1; N+2 or cross-pool reserve for strict SLOs or long repairs |
| **Maintenance** | Drains, rolling deploys, driver updates, warmup | One replica down at a time; surge if upgrades must preserve full peak |
| **Growth** | Traffic growth, longer prompts and outputs, new tenants | Check 12-month runway at the same efficiency; 30% growth may need another active replica |
| **Site reserve** | Regional outage, shared storage or network failure | Reserve capacity in another failure domain |

The 60% peak policy and N+1 spare below are explicit and not silently multiplied. Capacity is also bounded by power, cooling, switch ports, and storage read bandwidth; fitting in GPU count but not rack power is not a plan.

## Worked Sizing Example for 70B

**Assumptions (illustrative, not measured):** 70B-class dense BF16 on 8 x H100 SXM nodes (80 GB, 3.35 TB/s, 989 TFLOPS dense BF16 peak). For continuity with the placement examples in [Distributed Inference and Parallelism](ai-inference-distributed.md), assume 80 layers, hidden 8,192, GQA with 8 KV heads, head dim 128; weights 140 GB; KV 0.328 MB per token per sequence; 12 GB reserve per GPU, leaving about 404 GB of KV headroom per node. Peak traffic 20 requests/s, average request 1,500 prompt plus 500 output tokens; p95 TTFT at most 3 s and p95 TPOT at most 50 ms. Assume effective compute at 30% of dense BF16 peak, ignoring attention FLOPs and kernel overhead; peak-to-average traffic 2.5x; growth 30% over 12 months; GPU cost an assumed USD 2.50 per GPU-hour (not a market quote).

This is a separate illustrative assumption set from [Napkin Math](ai-inference-napkin-math.md) ledger L1 and [Production System Design Case 1](ai-inference-system-design.md): it changes the pool (8×H100 nodes), arrival rate (20 req/s), prompt mix (1,500/500), and assumed efficiency (30%). Do not combine its concurrency, KV, or verdict numbers with theirs; the shared method is the two-lens capacity check.

| Step | Calculation | Result |
|---|---|---|
| Token demand at peak | 20 requests/s x (1,500 + 500) tokens | 40,000 tokens/s (30,000 prompt, 10,000 output) |
| Weight FLOPs at peak | 2 x 70e9 FLOPs/token x 40,000 tokens/s | 5.6 PFLOP/s |
| Effective compute per node | 8 x 989 TFLOPS x 0.30 | about 2.37 PFLOP/s |
| Raw minimum | 5.6 / 2.37 | 2.36, so 3 nodes before headroom |
| Active replicas at 60% peak policy | 5.6 / (2.37 x 0.60) | 3.94, so 4 active replicas |
| Availability spare | 4 active + 1 spare (N+1) | 5 nodes, 40 GPUs |
| KV check at 4 active | 5 requests/s per node x about 14 s in system, about 70 sequences at an average 1,750 tokens | about 40 GB of 404 GB, roughly 10% |
| Bandwidth check | 140 GB weights + about 40 GB KV per decode step; 70% of 26.8 TB/s aggregate | about 9.6 ms per step, below the 50 ms SLO |

At peak, four active nodes use `5.6 / (4 x 2.37) = 59%` of assumed effective compute, matching the 60% policy. KV is about 10% occupied and the decode-step estimate (~10 ms) is well inside the 50 ms TPOT target, so **compute binds here**, driven by the assumed 30% efficiency on all prompt and output tokens. If one node fails, three active nodes carry 5.6 PFLOP/s at `5.6 / (3 x 2.37) = 79%` of assumed effective capacity, above the 60% target, so expect higher latency until the spare returns; add a second spare or cross-pool reserve if the SLO cannot absorb that.

**Sensitivity:** at 20% effective compute, each node gives about 1.58 PFLOP/s and the 60% policy calls for `5.6 / (1.58 x 0.60) = 5.9`, or 6 active plus a spare (7 nodes, 56 GPUs); at 40%, 3 active plus a spare suffice. A 30% traffic increase raises peak to about 7.28 PFLOP/s, 77% of four active nodes' assumed effective capacity, so add a fifth active node before then. Re-run both lenses if prompts move toward 8K or outputs toward 2,000 tokens.

## Autoscaling on KV and Queue Demand

GPU utilization is what the scheduler produces, not what users experience. Continuous batching keeps GPUs busy while queues grow; a bandwidth-bound decode pool can show high utilization while TPOT slips; a pool near its KV limit may show moderate utilization before preemptions. Utilization is lagging and ambiguous. **Scale on leading demand signals with lead time at least as long as cold start, and use SLO outcomes as guardrails.**

```mermaid
flowchart LR
    T[Traffic arrival and token lengths] --> Q[Gateway queue and admission]
    Q --> E[Engine replicas]
    E --> M[Telemetry: KV occupancy, running and waiting, TTFT, TPOT]
    M --> A[Autoscaler: target KV or ongoing requests]
    A -->|scale out| W[Warm pool and weight load]
    W --> E
    A -->|drain and scale in| E
    M --> G[Goodput and SLO guardrail]
    G --> A
```

| Signal | What it tells you | Timing | Pitfall |
|---|---|---|---|
| **GPU utilization** | Whether a GPU is busy | Lagging, ambiguous | High utilization can mean healthy batching or latency collapse; ignores KV headroom and queue |
| **KV cache occupancy and free blocks** | Memory headroom for active and queued sequences | Leading for KV-bound long-context pools | Irrelevant when compute binds; prefix caches occupy blocks too |
| **Queue depth and age, waiting sequences** | Demand versus service rate; pre-work wait | Leading for TTFT if measured before admission | Thresholds differ by pool; gateway queues may lag engine queues |
| **TTFT and TPOT p95, goodput** | Actual user outcome | Lagging | By the time it degrades, cold-start scale-out is too late |
| **Arrival rate times forecast tokens** | Future work | Leading | Needs forecasts for diurnal patterns and retries |

Ray Serve's autoscaler monitors queue sizes and ongoing requests: `target_ongoing_requests` is the average ongoing requests per replica it aims for, bounded by `min_replicas` and `max_replicas`; its docs suggest `max_replicas` around 20% above expected peak and `min_replicas` of 0 only when long idle periods justify extra upscale tail latency. It is application-level above the Ray autoscaler: it asks for replica actors, and Ray requests more nodes when resources are missing. Kubernetes' node autoscaler provisions nodes for pending Pods from scheduling requests and constraints, not actual running utilization, and consolidates idle nodes; autoscaling on actual usage requires combining workload-level and node autoscaling. Wire gateway queue and engine KV telemetry to replica scaling, pending replicas to node provisioning, and a warm minimum pool to hide weight-load time. Use hysteresis, drain before removing replicas, and reserve scale-to-zero for pools where cold-start latency is acceptable.

**Illustrative KV-driven scaling.** A long-context pool serving 32K-token requests on the same 70B-class node: KV is about 10.74 GB per sequence and usable headroom 404 GB, so a node holds at most about 37 sequences, and an 80% KV target means about 30 concurrent. At an assumed 30 seconds in system per request, Little's law gives `30 / 30 = 1` request/s per replica; peak 6 requests/s needs about 6 replicas by KV alone. A GPU-utilization trigger might never fire, because bandwidth-bound decode at that concurrency can look moderately busy while KV nears its ceiling. A short-context sibling (about 0.7 GB of KV per 2K-token request) holds hundreds of sequences per node, so compute or queue age binds first; pick the trigger from the pool's expected binding resource.

## Kubernetes and Ray in Fleet Operations

**Kubernetes** owns nodes and Pods: node pools and labels identify hardware classes, taints keep general workloads off GPU nodes, vendor device plugins expose accelerators as schedulable resources (for example `nvidia.com/gpu` or `amd.com/gpu`), and Node Feature Discovery can label detected hardware. GPUs are requested in Pod resource limits, with requests matched to limits; whole-GPU requests are the default and MIG slices are exposed where configured. **Ray** owns distributed placement and serving: actors, placement groups for gang-scheduled TP/PP groups, Ray Serve deployments, replica autoscaling, and LLM-aware routing; **KubeRay** runs Ray clusters as Kubernetes resources. [Distributed Inference and Parallelism](ai-inference-distributed.md) covers rank placement; the gateway owns admission and routing.

| Function | Kubernetes side | Ray, Ray Serve, or engine side |
|---|---|---|
| Node identity and placement | Node pools, labels, taints, affinity, topology spread, disruption budgets | Placement groups; gang scheduling for multi-node replicas; replica spread |
| Accelerator allocation | Device plugins, `nvidia.com/gpu`-style limits, MIG, scheduling GPUs | Ray actor GPU resources; fractional GPU serving for small models where supported |
| Scaling | Workload autoscaling plus node autoscaling for pending Pods; consolidation | Ray Serve replica autoscaling on queue and ongoing requests; Ray autoscaler node requests |
| Failure handling | Probes, restarts, node conditions, cordon and drain | Actor restart policy, replica health, Ray Serve and KubeRay controller fault tolerance |

Keep accelerator classes in separate labeled, tainted node pools so Pods do not land on the wrong GPU generation; request whole nodes for multi-GPU replicas; expose IB/RDMA devices and shared memory to containers; make readiness depend on model load and warmup; and keep the control plane off the data path, since a Ray or Kubernetes outage should not stop running replicas from serving. Image pull, weight load, and warmup mean inference needs warm capacity and lead time; see [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md) and [Inference Gateways and Streaming](ai-inference-gateway-serving.md).

## Health Maintenance and Failure Domains

**Health is layered.** Liveness checks whether the process is alive; startup probes allow minutes for weight loading; readiness should be true only when weights are loaded, the KV allocator is ready, a warmup generation succeeds, and any NCCL group is formed. Deep checks cover a periodic canary generation, ECC/XID events, GPU clocks, temperature and power, NVLink/InfiniBand counters, host pressure, and storage reads. A "ready" replica that is still warming up corrupts SLO measurements.

**Maintenance is a fleet capability.** Cordon and drain a node, move traffic to healthy replicas, repair, pre-warm, and return it only after acceptance tests. New or repaired nodes should pass burn-in: HBM bandwidth and capacity, an all-reduce over the target fabric, ECC, thermal soak at expected load, and a canary generation. Pin drivers, CUDA/ROCm, NCCL, and engine versions per pool, and roll out changes through a canary pool. Keep spares or an RMA buffer sized to failure rate and repair time.

| Failure domain | Blast radius | Design response |
|---|---|---|
| **GPU** | One rank; a TP/PP/EP replica fails or stalls | Per-GPU health and ECC/XID; drain node; replace; retry elsewhere |
| **Node** | Eight GPUs, host, NICs, local weight cache | Replica anti-affinity; N+1 spare; cordon and drain |
| **Rack, PDU, or cooling** | Several nodes lose power or throttle | Spread replicas across racks and feeds; monitor inlet temperature and power |
| **Network leaf or rail** | Attached nodes see congestion, loss, or isolation | Redundant rails; separate east-west RDMA from frontend and storage; watch IB counters |
| **Control plane (Kubernetes, Ray head)** | Scheduling and observability degrade; running replicas may keep serving | Highly available control plane; keep the data plane independent; rehearse recovery |
| **Storage, registry, or software** | New replicas cannot load; a global rollout can affect the pool | Local NVMe weight cache, staged rollouts, canary pools, version pins, rollback |

**Illustrative arithmetic:** five nodes with one spare tolerate one failure. At an illustrative 5% chance per node-month of needing repair, five nodes expect 0.25 failures/month and 40 nodes about 2/month; if repair takes two days, a second failure in the pool exceeds N+1, so strict SLOs need N+2 or cross-pool reserve. Use observed data.

## Multi Tenancy and Cost Accounting

**Multi-tenancy** lets teams, models, or customers share a fleet without one degrading another. Isolation escalates in cost: shared replica with per-tenant quotas and admission (best packing, weakest isolation); separate replicas or pools per tenant class; MIG slices or single-GPU placements for small models; dedicated nodes or racks for strict data or latency needs. Prefix caches and KV state must be namespaced by trust domain; see [KV Cache Management](ai-inference-kv-cache.md) and [Inference Gateways and Streaming](ai-inference-gateway-serving.md). Noisy-neighbor channels include shared HBM bandwidth on time-sliced GPUs, east-west links, storage during cold starts, and host CPU for tokenization. Set per-tenant rate limits and priority, measure p95 TTFT and TPOT by tenant, keep a dedicated pool for workloads that must not share, and label workloads with tenant, model, pool, and environment from day one.

**Cost accounting** reports fully loaded cost per useful unit: `cost per million output tokens = total fleet cost per hour / output tokens served per hour`, with the numerator covering idle and spare capacity, power and cooling, networking, storage, software, and operations, or clearly stating what is excluded. Also report blended cost per million total tokens (prompt plus output) and per successful request, because prompt-heavy workloads look cheap per output token while consuming prefill and KV. Track marginal and fully loaded cost separately; capacity decisions use fully loaded.

Using five 8-GPU nodes at an illustrative USD 2.50 per GPU-hour, each node costs USD 20 per hour and the fleet USD 100 per hour (USD 2,400 per day). At 2.5x peak-to-average, average arrival is 8 requests/s, or 4,000 output tokens/s and 16,000 total tokens/s: 14.4 million output and 57.6 million total tokens per hour. Fully loaded cost is `100 / 14.4 = USD 6.94 per million output tokens` and `100 / 57.6 = USD 1.74 per million total tokens`, about USD 0.0035 per 500-output-token request. Excluded: networking, storage, power beyond the GPU price, support, and software. At USD 4.00 per GPU-hour all three costs rise by 60%; if average traffic halves with the same fleet, cost per output token doubles. Headroom is insurance, not free.

**Levers with tradeoffs:** raise goodput per GPU via batching, prefix caching, and P/D where justified; lower bytes per token with weight and KV quantization (accuracy and kernel risk; see [Optimization Playbook](ai-inference-optimization.md)); right-size models and precision per route; reuse older GPUs for batch; reserve capacity for predictable interactive load and use preemptible capacity only for batch or retry-tolerant work; segment SLOs so latency-tolerant jobs share efficient pools. Report idle and spare cost separately. Chargeback by GPU-hours alone encourages hoarding; by tokens alone hides provisioned idle cost; charge for allocated capacity and consumed work, or start with showback.

## Failure Modes and Anti Patterns

| Anti-pattern | Why it fails | Better practice |
|---|---|---|
| Sizing on memory alone | Ignores bandwidth, compute, and fabric; fits but misses SLOs | Roofline plus load test at target mix; plan tokens/s and KV tokens |
| Autoscaling on GPU or CPU utilization | Lagging and ambiguous; busy GPUs hide queues; scale-out arrives after the spike | KV occupancy, queue age, arrival forecast, warm floor; SLO guardrails |
| Treating a node as a GPU; no N+1 | One node removes a whole replica; a single replica is an outage | Replica-level capacity, anti-affinity, spares, failure drills |
| Mixing GPU generations without labels | Pods land on wrong hardware; TP groups straggle; driver mismatch | Separate labeled node pools; homogeneous TP groups |
| Ignoring power, cooling, or ports | GPUs arrive but cannot be powered, cooled, or connected | Facility sign-off on PDU, cooling, rack units, ports, and weight before ordering |
| Cold-start stampede | Replicas read shared weights at once; image pulls queue | Local NVMe cache, prefetch, warm pools, rate-limited rollouts |
| Chargeback only by GPU-hours or tokens | Hoarding or hidden idle cost | Fully loaded cost per useful unit, showback, separate idle/spare reporting |
| Time-slicing or MIG for latency-critical large models | Shared HBM and copy engines create noisy neighbors | Dedicated pools; MIG only where the model fits the slice |

## Lab and Diagnostic Checklist

**Paper lab.** Reproduce the sizing example, then vary effective compute (20%, 30%, 40%), output length (500 vs 2,000 tokens), and context (2K vs 32K). For each case compute the compute and bandwidth/KV lenses and state which binds; the snippet estimates one decode step.

```python
# Illustrative single-step bottleneck estimate for one replica; not a benchmark.
def decode_step(params_b, weights_gb, kv_bytes_per_token, batch, avg_context,
                n_gpus, bw_tb_s=3.35, dense_tflops=989.0, bw_eff=0.70, mfu=0.30):
    kv_read_gb = batch * avg_context * kv_bytes_per_token / 1e9
    bytes_gb = weights_gb + kv_read_gb
    mem_ms = bytes_gb / (n_gpus * bw_tb_s * 1000 * bw_eff) * 1000
    comp_ms = (2 * params_b * 1e9 * batch) / (n_gpus * dense_tflops * 1e12 * mfu) * 1000
    return {"kv_read_gb": round(kv_read_gb, 1), "mem_ms": round(mem_ms, 2),
            "compute_ms": round(comp_ms, 2),
            "binding": "memory" if mem_ms > comp_ms else "compute"}

print(decode_step(70, 140, 327680, 70, 1750, 8))
```

**Hardware lab.**

1. On one 8-GPU node, run the model at three concurrency levels with fixed prompt and output lengths. Measure TTFT, TPOT, and tokens/s; estimate achieved MFU and HBM bandwidth from counters or profiles and compare with plan assumptions. Recompute sizing with measured efficiency.
2. If two accelerator classes are available, serve the same model on each and record what bites first: KV fill time, TPOT at fixed concurrency, or prefill TTFT. Then cordon and drain one node, time replacement from start to ready, and note whether the SLO held with N+1; repeat with a cold cache to see the stampede.
3. Compute fully loaded cost per million output and total tokens at peak and average traffic, including the spare, and reconcile with the provider bill.

**Diagnostic checklist.**

- [ ] Capacity is expressed as SLO-satisfying tokens/s and usable KV tokens, not only GPUs or utilization.
- [ ] Peak planning target and N+1 (or N+2) spare are explicit; maintenance and growth headroom are stated once each.
- [ ] Autoscaling uses KV occupancy, queue age, or arrival forecasts plus warm replicas; SLO metrics are guardrails.
- [ ] Rack power, cooling, ports, storage read bandwidth, and host CPU were checked against the plan.
- [ ] Readiness implies weights loaded, warmup passed, KV allocator ready, and collective groups formed.
- [ ] Drain, replacement, failure, and storage-stampede drills were run; time-to-ready and recovery were measured.
- [ ] Per-tenant quotas, cache isolation, priority, and chargeback labels exist; idle and spare cost is reported separately.

## Practice Questions

1. **A product manager asks for "500 concurrent users on 4 x H100s." How do you turn that into a capacity plan?** Users are not simultaneous decodes. Establish think time and request rate, prompt/output lengths, and SLOs; convert to tokens/s and in-flight sequences with Little's law, then check **both** ceilings — HBM capacity/KV and prefill compute — on the offered prompt mix. Four H100s give 320 GB HBM: 70B BF16 weights (about 140 GB) leave limited KV after reserve, and prefill can bind before memory does. In [Production System Design Case 1](ai-inference-system-design.md), the 30 s-think, mean-1,340-prompt mix needs ≈156% of four H100s' effective prefill compute at average demand (≈3.1× at 2× burst) and about three TP=4 replicas; under the lighter 180 s think-time ledger in [Napkin Math](ai-inference-napkin-math.md), twice-average peak sits near 49% prefill share and is feasible but tight. State which workload you were given, never quote "fits comfortably" from user count alone, and load-test for goodput per replica.
2. **Pool A shows 55% GPU utilization, 85% KV occupancy, and rising queue age. Pool B shows 95% utilization, 30% KV occupancy, and rising TTFT. What signals and actions do you use?** Pool A is KV-capacity-bound: scale on KV occupancy and queue age, bound admission, consider more HBM or KV compression. Pool B is likely compute- or prefill-bound: inspect prefill backlog and batch shape, then add replicas or prefill capacity. GPU utilization alone looks healthy in both.
3. **You must serve a 405B dense model. What do you evaluate before choosing H200, MI300X, or two H100 nodes?** Whether BF16 fits (about 810 GB) or FP8 (about 405 GB) is acceptable; KV headroom at target context and concurrency; memory bandwidth; engine and kernel support per vendor and precision; fabric for TP plus PP; power and facility fit; availability and price. Quantify placement first, then benchmark the actual engine.
4. **Fleet A has 40 GPUs at 80% average utilization and meets its SLO; Fleet B has 24 GPUs at 100% and misses its SLO. Which is cheaper per good token?** Compare fully loaded cost divided by SLO-satisfying tokens, including spares and idle capacity. Fleet B may be cheaper per GPU-hour yet costlier per good token once SLO violations, retries, and abandoned requests count; 100% utilization with rising latency is saturation.
5. **One tenant's long prompts cause TPOT spikes for others on a shared replica. What isolation options and tradeoffs exist?** Admission limits and per-tenant priority or queueing first; separate replicas or pools next; MIG or dedicated nodes for strict tenants or small models; tenant-scoped KV and prefix caches; network and storage isolation where shared. Each step reduces packing efficiency and raises cost, so match isolation to SLO and sensitivity.

## Key Takeaways

- **A fleet is a portfolio of pools**; the unit of capacity is SLO-satisfying tokens or tasks, not GPU-hours or utilization.
- **Hardware buys five things:** HBM capacity for fit and concurrency, bandwidth for decode, compute for prefill and large batches, fast scale-up fabric for cooperation, and power/form factor for deployability. Vendor peaks are ceilings.
- **Fit, predict, then size.** For the illustrative 70B case at 40,000 tokens/s, 5.6 PFLOP/s of weight compute at 30% assumed efficiency gives four active 8 x H100 nodes plus one spare; KV is about 10% used, and the result swings with measured efficiency.
- **Headroom has named parts:** performance uncertainty (peak at about 60% of assumed effective compute), burst, N+1/N+2 failure, maintenance, growth, and site reserve; do not silently multiply them.
- **Autoscale on leading demand:** KV occupancy, queue age, running versus waiting, and arrival times token forecast, with a warm floor and drain-before-scale-in. GPU utilization is an outcome, not a trigger.
- **Racks, power, cooling, network, storage, and host CPU are first-class;** a 10 RU, 14.3 kW DGX B200 shows why facility sign-off precedes ordering. Operate for failure with layered readiness, cordon/drain, burn-in, and failure-domain-aware placement.
- **Multi-tenancy is isolation plus accounting:** quotas, priority, cache namespaces, and dedicated pools; chargeback reports fully loaded cost per useful unit with idle and spare capacity separated.

## Sources and Further Reading

Vendor figures are peak specifications as of 24 December 2026 and change with SKUs and generations; consult current datasheets and benchmark your workload before purchase or design decisions.

- [NVIDIA H100 Tensor Core GPU](https://www.nvidia.com/en-us/data-center/h100/) — H100 SXM and H100 NVL memory, bandwidth, dense and sparse Tensor Core figures, TDP, interconnect, and MIG.
- [NVIDIA H200 Tensor Core GPU](https://www.nvidia.com/en-us/data-center/h200/) — 141 GB HBM3e at 4.8 TB/s, H200 SXM and NVL power and interconnect, and the shared Hopper compute table.
- [NVIDIA DGX B200](https://www.nvidia.com/en-us/data-center/dgx-b200/) — eight-GPU Blackwell system: 1,440 GB HBM3e, 64 TB/s aggregate, NVLink, ConnectX-7 and BlueField-3 networking, host, storage, 10 RU, and about 14.3 kW maximum system power.
- [AMD Instinct MI300X](https://www.amd.com/en/products/accelerators/instinct/mi300/mi300x.html) — 192 GB HBM3, 5.3 TB/s peak bandwidth, FP16 and FP8 peak figures, 750 W peak board power, and OAM/Infinity Fabric platform details.
- [Ray Serve Autoscaling](https://docs.ray.io/en/latest/serve/autoscaling-guide.html) — queue- and ongoing-request-based replica autoscaling, target and maximum ongoing requests, replica bounds, and the application-level autoscaler above Ray node autoscaling.
- [Kubernetes: Schedule GPUs](https://kubernetes.io/docs/tasks/manage-gpus/scheduling-gpus/) — device plugins for AMD and NVIDIA GPUs, `nvidia.com/gpu`-style resources, limits/requests semantics, node labels and selectors, and Node Feature Discovery.
- [Kubernetes: Node Autoscaling](https://kubernetes.io/docs/concepts/cluster-administration/cluster-autoscaling/) — node provisioning and consolidation for pending Pods from requests and constraints rather than actual usage, and combining workload and node autoscaling.

For token economics, pair this with [Napkin Math](ai-inference-napkin-math.md); for staff-level interview drills, use Questions 13 and the design round in [Staff LLM Inference and Architecture](ai-staff-llm-inference.md), alongside [MLOps and Production](ai-mlops.md). For rank placement and P/D design, continue to [Distributed Inference and Parallelism](ai-inference-distributed.md).
