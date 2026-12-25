# Production System Design and Incident Response

Application design treats the model as one expensive, probabilistic box. Inference system design opens it and finds a memory hierarchy, a scheduler, a bandwidth budget, and a queue. The engineering challenge is to tie a product service-level objective (SLO) to those physical resources and defend the architecture when traffic doubles, a prompt grows, or a replica disappears.

This chapter develops a repeatable design method, five reference architectures, five worked design cases, and four incident postmortems to rehearse under pressure. It assumes the request path from [Life of an LLM Call](ai-inference-life-of-a-call.md) and the formulas in [Napkin Math](ai-inference-napkin-math.md); for the broader map of the book, see the [overview](ai-inference-overview.md). Readers coming from an application-design background may also find [AI System Design](ai-system-design.md) and [Production AI Interview Questions](ai-production-interview-questions.md) useful, while [Staff LLM Inference](ai-staff-llm-inference.md) drills the underlying serving fundamentals.

## Table of Contents

1. [How an Inference Architect Designs](#how-an-inference-architect-designs)
2. [Reference Architectures](#reference-architectures)
3. [Worked Design Cases](#worked-design-cases)
4. [Failure Modes and Anti-Patterns](#failure-modes-and-anti-patterns)
5. [Synthesized Incident Case Studies](#synthesized-incident-case-studies)
6. [Incident Response Flow](#incident-response-flow)
7. [Design and Incident Prompts](#design-and-incident-prompts)
8. [Scoring Rubric](#scoring-rubric)
9. [Checklist and Takeaways](#checklist-and-takeaways)
10. [Sources and Further Reading](#sources-and-further-reading)

---

## How an Inference Architect Designs

Order matters: contract, workload, memory, placement, ceiling, request path, then attack the design.

1. **Pin the contract.** Name workload classes (interactive, long-document, batch, agentic) and targets for time to first token (TTFT), time per output token (TPOT, or inter-token latency), end-to-end latency, errors, and quality at p50 and p95/p99. Add cost ceiling, tenant isolation, overload policy (fail fast, queue, or degrade), and where TTFT starts and ends.
2. **Turn users into work.** Convert users to arrival rate, in-flight requests, and tokens. Little's Law (`L = λ × W`) turns think time into concurrency; gather prompt and output length distributions separately, plus prefix reuse, retries, and agentic multiplication. **500 users is a workload, not 500 decodes.**
3. **Draw the memory ledger.** Weights are `parameters × bytes/param` (70B dense ≈ 140 GB BF16, 70 GB FP8, 35 GB INT4 before scales). KV per token is `2 × L × H_kv × d_head × bytes`; multiply by prompt plus generated tokens per active sequence. Add workspace, communication, fragmentation, and reserve; the rest is KV budget, and dividing by bytes per admitted request gives a concurrency ceiling ([KV Cache Management](ai-inference-kv-cache.md) covers MLA exceptions).
4. **Place and parallelize.** Tensor parallelism (TP) shards layers for per-device memory and latency; data-parallel (DP) replicas copy the model for throughput and isolation; pipeline or expert parallelism (EP) suits deep or sparse models; prefill/decode (P/D) separation isolates phases. Each changes traffic, communication, scaling unit, and blast radius.
5. **Compute the ceiling, then discount it.** Forward compute is about `2 × N_active` FLOPs/token plus attention. Below the roofline ridge (`peak FLOPs/s ÷ memory bandwidth`) bandwidth binds; above it, compute binds. Prefill is usually compute-bound; small-batch decode is usually bandwidth-bound. Divide effective compute and bandwidth by work per token, then calibrate to measured tokens/s; capacity is goodput at the SLO, not raw tokens/s ([Napkin Math](ai-inference-napkin-math.md)).
6. **Design data and control planes.** Data: admission, routing, streaming, bounded retries, fallback. Engine: batching, chunked prefill, paged KV, prefix caching, preemption. Control: registry, config, health, autoscaling, rollout. Deep dives: [gateway](ai-inference-gateway-serving.md), [scheduling](ai-inference-scheduling-concurrency.md), [distributed](ai-inference-distributed.md), [cluster](ai-inference-cluster-fleet.md).
7. **Attack your design.** What breaks first at 2× traffic, 4× context, one lost replica, a cold cache, a slow link, or a tenfold tenant jump? Choose the overload policy up front; validate with trace-driven load tests and staged rollout.

## Reference Architectures

Choose the simplest shape that meets the SLO and failure requirements, then justify each added component by the pressure it removes.

| Pattern | Fits when | Shape and mechanisms | Costs and risks to state |
|---|---|---|---|
| **Single replica, in-process batching** | Prototype or low bursty traffic; model fits a device or TP group | One engine, continuous batching, one KV pool | Single failure domain; no isolation; scale = bigger device or new replica |
| **Stateless gateway plus replicas** | Interactive chat; model fits a device or TP group; throughput scales | Auth, quotas, rate limits, streaming; routes to independent DP replicas | Duplicated weights; cold cache per replica; unbudgeted retries amplify overload |
| **Prefix-aware multi-tenant gateway** | Tenants share long prompts, templates, or retrieval preambles | Tokenize, estimate work, route by prefix locality plus load, admit on tenant and global KV budgets; engines cache prefixes | Hard-affinity hotspots; eviction thrash; cache privacy and key versioning; tokenizer mismatch |
| **P/D-disaggregated fleet** | Long prompts stall decodes; phases need different hardware or scaling | Prefill pool for compute and TTFT; decode pool for KV and TPOT; KV over fast fabric; placement-aware scheduler | KV transfer latency; pool imbalance; partition and metadata failures; total KV unchanged |
| **Expert-parallel MoE cluster** | Sparse model total weights exceed a device, or active compute is attractive | Experts sharded; router all-to-all; headroom for hot experts; grouped GEMM | All experts resident; network bursts, stragglers; small batches underutilize experts; memory uses total weights |

The table is the architecture menu; the [gateway](ai-inference-gateway-serving.md), [scheduling](ai-inference-scheduling-concurrency.md), [distributed](ai-inference-distributed.md), and [cluster](ai-inference-cluster-fleet.md) chapters supply the mechanisms, and the worked cases below show the choices under pressure.

## Worked Design Cases

Each case states its illustrative assumptions so the arithmetic is checkable; every number is a teaching input, not a benchmark. Start with the SLO and binding resource, then defend the topology.

### Case 1 - 500 Users on Four H100 GPUs

**Assumptions (illustrative):** 70B dense, 80 layers, 8 KV heads, dim 128, BF16 weights and KV → 320 KiB KV/token across the tensor-parallel group, 80 KiB per GPU at TP=4. 4×H100 SXM 80 GB, one replica: 320 GB HBM, ≈13.4 TB/s aggregate bandwidth, ≈4 PFLOP/s dense BF16 peak before losses. The model, pool, precision, and KV rows follow ledger L1 in [Napkin Math](ai-inference-napkin-math.md); the workload row is deliberately different (30 s think time, 8 s mean-request target, joint prompt/output mix, 70% achieved bandwidth), so this case is a self-contained assumption set and its ≈156% prefill verdict applies to this mix, not to L1's 180 s scenario. Workload: 500 users on average, each with at most one request in flight, ≈30 s think time, and a target average request time of ≈8 s — a workload assumption for converting users to arrivals, not an SLO. That gives a ≈38 s user cycle, ≈13.2 requests/s average, and ≈105 requests in flight; a 2× busy-period burst from ≈1,000 users in the same cycle gives ≈26.3 requests/s and ≈210 requests in flight before queueing. A common summary of this workload is "prompts 800 p50 / 6,000 p95; outputs 300 p50 / 1,000 p95." The joint mix below reproduces those marginals under nearest-rank percentiles, but the means are not the percentiles:

| Class | Share | Prompt tokens | Output tokens | Mean held context during decode (tokens) |
|---|---:|---:|---:|---:|
| Chat | 85% | 800 | 300 | 950 |
| Long-context | 10% | 6,000 | 1,000 | 6,500 |
| Long-output | 5% | 1,200 | 1,000 | 1,700 |
| **Mean** | | **1,340** | **405** | **1,542.5** |

The longest request is 7,000 tokens and the shortest is 1,100 (chat prompt + output). Held context is prompt plus the average generated tokens during decode (`P + O/2`), so a request's KV footprint grows while it streams. SLO: TTFT p95 ≤ 2 s from client arrival to first visible token, TPOT p95 ≤ 60 ms (≈17 tokens/s). Attention FLOPs, CPU/network overheads, prefix caching, and admission-tail effects are omitted; prefill and decode time-share the four GPUs, as in the [Napkin Math](ai-inference-napkin-math.md) model.

**Concurrency and token demand.** Little's Law at the 8 s target gives `500 × 8 ÷ 38 ≈ 105` requests in flight on average (`13.16 × 8`) and `1,000 × 8 ÷ 38 ≈ 210` at burst (`26.32 × 8`). Mean output demand is `13.16 × 405 ≈ 5,330` tokens/s average and `26.32 × 405 ≈ 10,660`/s at burst — not the ≈3,950/s you get by multiplying arrival rate by the 300-token output **median**. Mean prompt demand is `13.16 × 1,340 ≈ 17,600` tokens/s average and `26.32 × 1,340 ≈ 35,300`/s at burst. The 8 s target is also feedback: if requests take longer, a closed-loop user population sends fewer of them, while open-loop clients and retries keep offering 13.2 req/s. Size against offered rate and report achieved rate separately; the 105/210 concurrency follows from the assumed 8 s, not from the 500-user label.

**Memory ledger.** Weights are `140 ÷ 4 = 35 GB` per GPU; 8 GB for workspace, graphs, collectives, and activations plus 2 GB reserve leaves ≈35 GB for KV. Each GPU holds one quarter of KV heads: 80 KiB/token, so the pool is `35 GB ÷ 81,920 B ≈ 427,000` tokens per GPU. At the mean held context of 1,542.5 tokens, a sequence occupies ≈0.126 GB per GPU and the pool holds ≈277; at the 7,000-token maximum one occupies ≈0.57 GB per GPU and ≈61 fit; at the 1,100-token median pair ≈388 fit. **None of those alone sizes capacity.** A p95-context or maximum-length footprint is a tail reservation, not an average: the ≈61-sequence figure applies only if every resident sequence were long-context, while the 105–210 in-flight requests mix classes. Conversely, ≈388 at the 1,100-token median ignores the 10% long-context tail and understates the 405-token mean output. Capacity is set by the concurrent joint mix and admission policy, not by p50 output or p95 context alone. If every in-flight request at the 105/210 offered concurrency were admitted and holding its mean footprint, KV would be `105 × 0.126 ≈ 13.3 GB` per GPU on average and ≈26.6 GB at burst, inside the 35 GB budget with ≈8 GB headroom. Queued requests hold no KV unless admission reserves it; at the SLO-credible compute ceiling below only roughly 44–72 sequences decode at once, using ≈6–9 GB per GPU (≈130 and ≈16 GB at the 60 ms bound), while the rest of `L` waits. A burst of long-context requests (≈0.57 GB per GPU each) or a higher long-context share consumes that headroom first, so reserve prompt plus bounded output per request and cap long-context admission. **KV is not the binding resource in this case; prefill compute is.**

**Compute ceiling.** Prefill is the first wall. Each request needs `1,340 × 140 GFLOP ≈ 187.6 TFLOP = 0.1876 PFLOP` of weight FLOPs; 4×H100 at 40% MFU deliver `4 × 0.990 × 0.40 ≈ 1.58 PFLOP/s`, so each request takes ≈0.118 s of the group's prefill time. At 13.2 req/s, prefill alone wants `0.118 × 13.2 ≈ 1.56` group-seconds per second — 156% of the four GPUs — and at 26.3 req/s it wants ≈3.1×. A decode-only comparison can make the average look comfortable: 5,330 output tokens/s is well below the bandwidth-limited aggregate output throughput of a large decode batch. That comparison never charges prefill against the same GPUs; with this prompt mix, even the average workload cannot be prefilled on four H100s.

Decode shares those GPUs. Mean held KV per sequence is 0.505 GB; a decode step over `b` sequences moves ≈`140 + 0.505b` GB and takes ≈`14.9 + 0.054b` ms at 70% of 13.4 TB/s. With prefill consuming fraction `f ≈ 0.118 × R` of group time and time-sharing, `TPOT ≈ step_time ÷ (1 − f)` with `b ≈ R × 405 × TPOT`. Solving for the offered rate `R` at a mean-TPOT target:

| Mean TPOT target | Offered request rate | Prefill GPU-time share | Decode batch | Output tokens/s |
|---:|---:|---:|---:|---:|
| 30 ms | ≈3.6/s | ≈42% | ≈44 | ≈1,450 |
| 40 ms | ≈4.5/s | ≈53% | ≈72 | ≈1,810 |
| 60 ms | ≈5.4/s | ≈63% | ≈130 | ≈2,170 |

At a 60 ms **mean**, p95 TPOT exceeds the 60 ms SLO, so the SLO-credible ceiling is nearer 3.6–4.5 req/s; the 60 ms row is a bound, not a target. Either way, four H100s serve roughly a quarter to a third of the 13.2 req/s average, and the 2× burst is far out of reach. At the ceiling, KV is ≈6–16 GB per GPU (≈6–9 GB at the SLO-credible 30–40 ms rows, ≈16 GB at the 60 ms bound), confirming memory is not what binds.

**Decision and cost.** One TP=4 replica cannot meet the 500-user, 30 s-think workload. Carrying the corrected mix at 13.2 req/s average needs about **three TP=4 replicas (12 GPUs)**: with per-replica load ≈4.4 req/s, each would run ≈39 ms mean TPOT at ≈52% prefill share, ≈69 decoding sequences, ≈16 s mean request time, and ≈9 GB KV per GPU. An open-loop generator at 13.2 req/s would then see ≈210 requests in flight (13.2 × 16 ≈ 210), while closed-loop users would send less often; either way the 8 s target is not met. The 2× burst needs ≈six replicas to hold that per-replica load (24 GPUs). With four fixed GPUs, admit on prompt-compute tokens (≈3.6–4.5 req/s), queue or shed the excess, and expect the 8 s target and the TTFT/TPOT tails to fail; the honest alternatives are more GPUs, prefix caching or context shortening for repeated prompts, or output caps. FP8 KV halves KV bytes and KV-read traffic but does not reduce prefill FLOPs and does not fix a KV headroom that is not binding; FP8 weights cut weight-read bytes and can help decode, not active prefill FLOPs. Prefix caching attacks the binding resource when prompts share prefixes; measure the hit rate. Failure domains also change with topology: a single TP=4 replica loses the route when one GPU fails, and replicating TP=4 units trades duplicate weights and cold caches for independent failure domains.

At illustrative $3 per GPU-hour, four GPUs cost $12/h. At the 40 ms-mean-TPOT ceiling (≈4.5 req/s, ≈1,810 output tokens/s = 6.5 M/h), allocated cost is ≈$1.84 per million output tokens (≈$0.56/M prompt tokens, ≈$0.00075/request; GPU time only) — but that serves about one third of the requested workload, so it is not a valid price for it. Dividing $12/h by the 3,950 output tokens/s that the 300-token median implies gives ≈$0.84/M, but that rate is not reachable while the prompts are also prefilled, and the 300-token median is not the mean. Three replicas cost $36/h, or ≈$1.88/M output tokens at the average workload (≈$0.57/M prompt tokens, ≈$0.00076/request); paying for six replicas year-round to cover the burst raises allocated average cost to ≈$3.75/M unless capacity is elastic, batch work fills the trough, or the overload policy sheds or queues burst traffic.

**Sensitivity.** A 180 s think time — the arrival pattern in the [Napkin Math](ai-inference-napkin-math.md) worked example — cuts arrival to 2.78 req/s average and 5.56/s at 2×. Average then fits one 4-GPU replica at ≈25 ms mean TPOT and ≈33% prefill share; the 2× burst still misses the 60 ms TPOT SLO on paper (≈68 ms mean TPOT, ≈66% prefill share) and needs a load test. Napkin Math's own 180 s example gets a lower peak TPOT because it assumes a smaller mean prompt (1,000 vs 1,340 tokens, with mean output 500) and 80% aggregate bandwidth, whereas this sensitivity keeps the heavier joint mix above and 70%; compare the assumptions, not just the "500 users" label. The 500-user result is therefore mostly about the assumed think time, token mix, and achieved bandwidth; at 30 s think time and 6,000-token prompts, four H100s are not the right size.

### Case 2 - The 70B Model on 120 GB That Is Still Slow

**Start with arithmetic.** A 70B dense model at ≈120 GB is probably not fully resident BF16: those weights alone are ≈140 GB. More likely FP8 (≈70 GB before scales and metadata), INT4 with a large KV pool and workspace, a sharded deployment whose memory is summed across devices, or offloaded layers. Capacity is not bandwidth; fitting weights is only the entry ticket.

This case changes the hardware dimension from [Napkin Math](ai-inference-napkin-math.md) ledger L1: the single-device latency floors below use an H200-class device (≈4.8 TB/s peak, 80% achieved = 3.84 TB/s), while Napkin Math's 120 GB example uses an H100-class memory system (≈3.35 TB/s, 2.68 TB/s achieved). Keep the device assumption explicit when comparing the two.

**Why it is slow.** Single-stream decode reads weights and relevant KV every token. On one H200-class device (≈4.8 TB/s peak, assumed 80% achieved = 3.84 TB/s), FP8 70 GB needs ≥`70 ÷ 3,840 ≈ 18 ms`/token (≈55 tokens/s) from weights alone; INT4 35 GB ≈9 ms (≈110 tokens/s); BF16 140 GB would need 36 ms if it fit. KV reads add more: at 8,192 tokens the cache is `8,192 × 320 KiB ≈ 2.68 GB` per sequence, so batch 32 reads ≈86 GB of KV per step, more than the FP8 weights. At long context and high batch, KV traffic dominates. If the **first** token is slow, prefill compute binds: 6,000 tokens need `2 × 70B × 6,000 ≈ 0.84 PFLOP`, ≈2.1 s at an illustrative 400 TFLOP/s effective, before attention and queueing.

**What to do.** Separate queue delay from prefill; measure step time, achieved bandwidth, and KV occupancy; confirm dtype, kernels, parallelism, and context length from config. FP8 KV headroom is `120 − 72 − 8 − 4 ≈ 36 GB`: ≈110,000 tokens at 320 KiB/token, or 13 full 8K sequences. Validated FP8 KV roughly doubles that; shorter retrieval context raises it further. Then match the lever: weight bandwidth → validated lower precision, KV efficiency, or TP across more devices; prefill compute → shorter or reused prefixes, chunked prefill, more compute, or P/D; tail stalls → scheduling. Speculative decoding helps only when decode is underutilized with good acceptance; it never fixes prefill. See [Optimization Playbook](ai-inference-optimization.md).

### Case 3 - A Multi-Tenant Gateway with KV-Aware Routing and Admission

**Scenario (illustrative):** three replicas of an 8B-class model serve 40 tenants with long system prompts or retrieval preambles, mostly interactive chat plus one nightly batch tenant. The gateway protects paid-tier TTFT and TPOT, contains a noisy tenant, attributes cost, and isolates private cached state.

**Routing is scoring, not hashing.** Round-robin ignores locality; least-queue or least-KV protects latency but sends cacheable requests cold; hard affinity maximizes hits until that tenant becomes a hotspot. Use **soft cache-aware routing**: prefer the replica holding the longest matching prefix, penalize queue delay and KV pressure, and spill over when saved prefill no longer justifies the wait.

```python
"""Illustrative pseudocode. Only fully computed blocks matching the cache key hit."""
def choose_replica(req, replicas, tenant):
    if tenant.kv_active + req.kv_reserve > tenant.kv_budget:
        return None                          # queue, throttle, or 429
    eligible = [r for r in replicas if r.ready and r.kv_free >= req.kv_reserve]
    if not eligible:
        return None
    def score(r):
        saved = r.prefix_match_tokens(req.prompt_ids)   # exact full blocks only
        return W_CACHE * saved - W_QUEUE * r.queue_delay(req) - W_KV * r.kv_pressure
    return max(eligible, key=score)
```

**Admission starts from tokens.** Tokenize with the engine's tokenizer and template, estimate prefill, and reserve KV for prompt plus expected output and a guardrail, or enforce an output cap so the reservation is bounded. Prompt-only admission is preempted when outputs grow. Per-tenant concurrency and KV-token budgets, weighted queues, and a separate batch pool bound fairness. When short, choose among queueing with a deadline, `429` with `Retry-After`, degrading to a smaller model, or preempting low-tier work.

**Cache correctness and economics.** Keys must match exact post-template token IDs, model weights and version, adapter, positional settings, and KV precision. Scope private prefixes to their tenant unless policy allows sharing; reuse only fully computed blocks with copy-on-write on divergence. An 8B-class model (32 layers, 8 KV heads, dim 128, BF16) needs 128 KiB/token, so a 3,000-token prompt occupies ≈375 MiB of KV per replica. A hit prefills only the 200 unique tokens; a miss prefills all 3,200 — **16 times the prefill work**. Cache health is capacity; imbalance becomes Incident 3. See [KV Cache Management](ai-inference-kv-cache.md) and [Inference Gateways & Streaming](ai-inference-gateway-serving.md).

### Case 4 - Serving a Mixture-of-Experts Model

**Illustrative assumptions:** 8-expert MoE, ≈47B total and 13B active parameters, top-2 routing, 32 layers, 8 KV heads, dim 128, BF16. This simplified case has no shared experts and no training-style capacity factor or token dropping; if the checkpoint adds shared experts they are always read and computed, and if serving pads each expert to a capacity factor that adds weight traffic and compute. All experts are resident: weights are `47B × 2 ≈ 94 GB`; active compute is `2 × 13B = 26 GFLOP`/token versus 140 GFLOP for dense 70B. **Total parameters determine what must stay resident; per-step weight traffic follows the union of experts the batch routes to, which can be well below total at small batch — neither active parameters nor total alone gives the traffic.** On 2×H100 80 GB with TP=2, each GPU holds 47 GB of weights; 10 GB workspace/communication and 3 GB reserve leave ≈20 GB KV per GPU. At 128 KiB/token total (64 KiB per GPU), that is ≈305,000 token slots per GPU: ≈76 sequences at 4K or 19 at 16K.

**Weight traffic is a touched-expert union.** Under uniform, independent top-2 routing over eight experts, one token touches 2 experts and `B` tokens touch on average `8 × (1 − (1 − 2/8)^B)` distinct experts: ≈5.5 at B=4, ≈7.2 at B=8, ≈7.9 at B=16, and effectively all 8 by B=32. At batch 1, each layer reads only the two selected experts, a fraction of the shard, while attention, router, and embedding weights are always read and any shared experts are always read and computed; per-expert GEMMs are tiny and every layer still pays routing and collective/all-to-all latency. At B=32 or with routing skew, the union approaches all eight experts, so the per-step read approaches the full 47 GB shard per GPU (94 GB total) even though each token computes only 26 GFLOP; padded capacity-factor layouts can push traffic toward all experts even at small batch. [Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md) works the same asymptote for 256 experts at B=256; measure the touched-expert union and per-expert token counts rather than assuming either always-total or always-active traffic.

**Where the difficulty moves.** With TP, every GPU shards every expert and reads its share of the experts the batch touches, so imbalance lives inside the batch. With EP, each rank processes a variable number of routed tokens; a hot expert becomes a straggler and all-to-all arrives in bursts. Small batches underutilize expert GEMMs and touch a smaller union of experts; large batches make saturation and full-union traffic likelier. Total weights govern residency, the touched-expert union governs weight traffic, active compute and utilization govern throughput, and routing balance plus interconnect govern tail.

**Decision.** Choose MoE when quality at available active compute beats a dense model you can serve, and you can afford total weight memory, fast interconnect, and mature kernels. Dense often wins when memory is tight, traffic is long-context and KV-heavy, or routing is beyond the team. Compare whole-fleet cost at equal SLO, including imbalance and network; benchmark on domain traffic and record per-expert token counts, touched-expert weight bytes per step, straggler ratio, all-to-all time, TTFT, and TPOT. See [Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md).

### Case 5 - A Prefill and Decode Disaggregated Fleet

**Scenario (illustrative):** long-document Q&A, 8K–32K prompts, 300–800 token outputs, TTFT p95 ≤ 3 s, TPOT p95 ≤ 50 ms; colocated replicas show long prefills stalling decode. Model: 70B dense BF16, 320 KiB KV/token, TP=4 per worker. Peak: 2 requests/s, averaging 16,000 prompt + 500 output tokens.

**Decode pool: sized by KV.** A finished request holds `16,500 × 320 KiB ≈ 5.0 GiB` (≈5.4 GB). At 30 ms TPOT, output takes 15 s, so Little's Law gives ≈30 concurrent decodes holding `30 × 5.0 GiB ≈ 150 GiB`. A 4-GPU worker has 320 GB; after 140 GB weights and ≈20 GB overhead, ≈160 GB remains for KV — about 29–30 such requests. Two workers give headroom; three survive losing one. Validated FP8 KV halves the footprint and roughly doubles requests per worker. Disaggregation does not reduce KV bytes.

**Prefill pool: sized by prompt compute and TTFT.** A 16K prefill needs `2 × 70B × 16,000 ≈ 2.24 PFLOP` plus attention. At ≈1.4 PFLOP/s effective per 4-GPU worker, that is ≈1.6 s per request; 2 requests/s needs ≥3.2 worker-seconds per second, so four workers leave no burst headroom. Prefill scales with prompt tokens/s; decode with concurrent sequences and KV bytes.

**Price the KV transfer.** ≈5.3 GB per request at 25 GB/s effective takes ≈0.2 s, within a 3 s TTFT budget; at 5 GB/s over 1 s; at 1.25 GB/s (10 Gbit/s) ≈4.5 s, blowing the budget before decode starts. Disaggregation belongs on high-bandwidth fabric. The scheduler must track which prefill produced which KV, retry or recompute failed transfers, and rebalance as lengths shift (DistServe co-designs per-phase parallelism and placement; see [Distributed Inference & Parallelism](ai-inference-distributed.md)). For short prompts or modest load, chunked prefill on colocated replicas is simpler.

## Failure Modes and Anti-Patterns

| Anti-pattern | Why it fails | Better move |
|---|---|---|
| **Sizing from GPU utilization or raw tokens/s** | High utilization hides KV pressure, queueing, preemptions, and retries | Track goodput at the SLO, KV headroom, queue delay, preemption |
| **Treating users as simultaneous decodes** | Wrong by large factors; parallel agent calls break the assumption | Convert arrival rate and service time to in-flight work; include bursts |
| **Prompt-only admission** | Output growth exhausts KV mid-flight; the scheduler preempts or aborts | Reserve prompt plus bounded output and guardrail; per-tenant KV budgets |
| **Hard affinity and unbounded tenant concurrency** | Skewed tenant traffic creates a hotspot, evicts cache, raises fleet prefill | Soft scoring, spillover, admission caps, separate batch pool |
| **Shipping on a short-prompt microbenchmark** | Mixed batches, long prompts, and cold caches expose different limits | Representative canary by version; per-slice p95/p99 gates |
| **Retrying timeouts and 503s immediately** | A saturated fleet gets more work; a slowdown becomes an outage | Retry budgets, jittered backoff, circuit breakers, early shedding |
| **P/D, MoE, or quantization assumed a win; one replica with no fallback** | Each shifts the bottleneck and adds risk; one GPU loss takes the route down | Name the binding resource and validation gate; design failure domains and warm fallback |

## Synthesized Incident Case Studies

> **Teaching note: the cases below are hypothetical.** All four incidents, including their companies, teams, timelines, metrics, and quoted details, are original scenarios invented for practice. They are not accounts of real events or real organizations, and the numbers are illustrative rather than measured. Treat them as exercises in diagnosis and incident response, not as citable evidence.

Each follows a postmortem shape: signal, what happened, contributing causes, mitigation, prevention. In every case the first visible symptom is a headline SLO; the real constraint sits one step deeper.

### Incident 1 - The 3am KV Out of Memory

*Synthesized, hypothetical.* **Signal:** at 03:05, p95 TTFT on a 70B chat route rises from 1.8 s to 9 s, then 5xx; two of four replicas restart. **What happened:** a new "extended reasoning" mode raised the maximum output from 800 to 4,000 tokens, while admission still reserved KV from prompt length alone. A nightly agent tenant sent ≈60 requests per replica averaging 2,000 prompt tokens. Each replica ran FP8 on 2×H100 with ≈35 GB KV headroom per GPU at 160 KiB/token; a request reaching 6,000 total tokens holds ≈0.98 GB (≈0.92 GiB) of KV per GPU, so about 28 such requests reach the 80% KV mark (28 GB of 35 GB). Preemption and recompute began; requests failed, retries pushed KV into allocator failures, and replicas restarted. **Causes and fixes:** output-unaware admission, no per-tenant KV budget, unbudgeted retries, and no KV or preemption alerts. Flipping the flag, shedding the tenant, pausing retries, and draining replicas restored service. Prevention: reserve prompt plus bounded output, per-tier output caps, KV-headroom and preemption alerts, output-distribution load tests, and client retry budgets.

### Incident 2 - The Faster Benchmark

*Synthesized, hypothetical.* **Signal:** two hours after a serving-bundle upgrade (quantized weights plus a new attention kernel), mean TPOT is slightly better, yet p95 TTFT rose from 1.4 s to 2.3 s and long-context TPOT p95 from 64 ms to 78 ms. **What happened:** the offline benchmark used 256-token prompts and 128-token outputs at batch 1, where the new decode path was ≈25% faster. Production prompts averaged 5,000 tokens and mixed prefills with decodes; the new kernel's long-context path was slower, and weight quantization did nothing for the unchanged BF16 KV traffic that dominates those steps. A 2% internal canary saw short prompts and looked healthy; full rollout crossed into the morning peak. **Causes and fixes:** a non-representative microbenchmark, canary traffic unlike control, a mean-TPOT gate, and no warm old-version capacity. Roll back weights, engine, and kernel as one pinned bundle, routing long-context traffic to old replicas; benchmark across prompt and output lengths, concurrency, and mixed batches; canary against a concurrent control at the same traffic mix; gate on TTFT, TPOT, and quality by context slice; keep the previous bundle warm.

### Incident 3 - The Hot Prefix

*Synthesized, hypothetical.* **Signal:** p95 TTFT climbs across all tenants during a nightly batch window; one replica is saturated while others are merely busy. **What happened:** hard prefix affinity keyed on tenant plus the first 2,048 tokens pinned a tenant's batch job — grown from 4 to 30 requests/s, each a 3,000-token system prompt plus ≈500 unique tokens — to replica C. Its KV filled with growing outputs and cached prefix blocks were evicted; hit rate fell from ≈80% to 20%, so prefill per request jumped from ≈500 to 3,500 tokens. Spillover sent requests to replicas A and B with cold caches, which paid the full prefill too. **Causes and fixes:** hard affinity with no load or capacity term, no per-tenant concurrency or KV quota, shared batch and interactive pools, and a cluster-averaged hit rate masking replica C. Move the batch tenant to a dedicated pool or throttle it, disable hard affinity, and verify per-replica hit rate and KV before re-enabling caching; then adopt soft scoring, per-tenant budgets, per-replica cache and KV dashboards, and shared-prefix burst tests.

### Incident 4 - The Rolling Update That Rolled Over Capacity

*Synthesized, hypothetical.* **Signal:** from 06:20, p95 TTFT breaches its 2 s objective and stays high; one replica cycles through restarts. **What happened:** an engine upgrade on four replicas used a rolling policy allowing half the fleet unavailable, aiming to finish before the morning peak. Each new replica pulled and loaded ≈70 GB of weights cold; at an illustrative 150 MB/s effective that is ≈8 minutes before initialization and warm-up, and two replicas shared a node storage link. Only two old replicas carried the ramp to peak, and liveness probes restarted new replicas before loading completed. Rollback recreated old pods that also loaded weights cold, causing a second dip. **Causes and fixes:** a rollout blind to replacement lead time, no pre-pulled weights or surge capacity, probes treating slow loading as a hang, a window too close to peak, and a rollback path with the same cold-start cost. Pause the rollout, restore old replicas, pre-warm weights, extend probe grace, and route overflow to a fallback; then use capacity-aware rollout (surge-one or blue-green with full spare capacity), pre-pulled weights, warm-up-aware probes, representative canaries, freeze windows around peak, and rehearsed cold rollback.

## Incident Response Flow

Inference incidents surface as latency, tail, error, or quality symptoms while the root cause sits in memory, scheduling, caching, or a recent change. Declare early, assign roles, and **mitigate impact before fully understanding the cause**. The Incident Commander coordinates; an Operations Lead drives technical actions; a Communications Lead owns stakeholders and the timeline.

```mermaid
flowchart TD
    A["Detect: SLO burn, errors, KV or queue alerts"] --> B["Declare: IC, Ops, Comms; open timeline doc"]
    B --> C["Stabilize: freeze change, rollback, shed or reroute traffic"]
    C --> D["Diagnose: correlate deploy and config with traces, KV, queue, hardware"]
    D --> E{"Impact mitigated?"}
    E -- "No" --> C
    E -- "Yes" --> F["Recover: warm capacity, drain queues, ramp admission slowly"]
    F --> G["Review: blameless postmortem, owned actions, drills"]
```

**First fifteen minutes.** Confirm impact: affected routes and tenants, SLO budget burn, and whether errors, latency, or wrong output are involved. Check recent changes: weights, engine and kernel versions, gateway config, routing tables, flags, quotas, autoscaling. Declare with roles and a timeline even if the cause is unknown. Stabilize with the least destructive lever that removes pressure: halt or roll back the rollout; disable the new flag; pause batch traffic; tighten admission; route around a bad replica or pool; stop retry amplification at gateway or client. Preserve evidence before it rolls off: exemplar traces, token lengths, KV occupancy, preemption and eviction, queue delay, cache hits by replica and tenant, GPU errors, retransmits, the change diff. Set an update cadence.

**Inference triage.** Rising TTFT with high GPU utilization and KV occupancy means KV or queue pressure, not idle hardware: check admission, output growth, preemption. Restarts or out-of-memory events point to memory accounting, a leak, or a config change. Healthy TTFT but worse long-context TPOT after a deploy points to a kernel, precision, or scheduling regression; compare by version and length slice. Errors confined to one pool after a topology change point to networking, discovery, or KV transfer; fail over to a healthy or colocated pool.

**Recovery is a second risk window.** Cold caches, a backlog, and synchronized retries can recreate overload. Restore capacity gradually, pre-warm prefixes and weights, ramp admission as headroom returns, keep fallback warm until SLOs are stable, then close. A blameless postmortem records impact, timeline, contributing causes, what went well, and owned actions with dates; an unreviewed postmortem is wasted learning. The SRE chapters in the sources are canonical references.

## Design and Incident Prompts

Closed-book: 25–35 minutes per design prompt, 10–15 minutes per incident drill. State assumptions first; a different defensible number is fine.

**Design prompts**

1. **Scale and failure:** From Case 1, meet TTFT p95 ≤ 1.5 s at 2× peak and survive one GPU failure. Choose precision, topology, admission, fallback, and cost per thousand requests.
2. **Gateway:** Redesign Case 3 for 200 tenants — half share a public 4,000-token template, half have private prompts. Key and isolate caches, set budgets, and protect paid chat from a noisy batch tenant.
3. **P/D or colocated:** 32K-context Q&A at 5 requests/s peak on a fixed 16×H200 budget. Compare colocated and P/D designs, including KV transfer, pool sizing, and the first experiment.

**Incident drills**

1. Long-context p95 TPOT has doubled since a 01:30 "performance-only" kernel release, throughput unchanged. Give the first fifteen minutes, two likely mechanisms, and the rollback call.
2. After a routing change, one replica's cache-hit rate falls from 75% to 20%, utilization is flat, and TTFT rises. What evidence separates a hotspot from a tokenizer or template mismatch?
3. A network partition isolates decode from prefill; existing decodes continue, new requests never get a first token. Describe user-visible behavior, safe degradation, and recovery order.

## Scoring Rubric

Score each dimension 1 (missing or risky) to 4 (strong, evidence-backed), multiply by weight, sum to 100. A 3 on every dimension is a solid senior signal; 4s need concrete mechanisms and arithmetic. A 1 on SLO framing or failure behavior warrants a re-answer. Broader AI design rounds are covered by the [Production AI Interview Questions](ai-production-interview-questions.md) rubric.

| Dimension | Weight | Strong signal (4) | Weak signal (1–2) |
|---|---|---|---|
| **Requirements and SLOs** | 15 | Named workload classes; separate TTFT, TPOT, tail, quality, and cost targets; boundary and non-goals | "Fast and cheap"; users equal concurrency; no tail or quality bar |
| **Capacity model** | 20 | Weights, KV/token, per-request footprint, concurrency ceiling, effective compute/bandwidth, goodput; labeled assumptions and sensitivity | Peak TOPS or "80 GB fits"; forgets K/V, output growth, workspace; no units |
| **Mechanisms and architecture** | 15 | Each component maps to a binding resource; routing, caching, batching, parallelism correct; planes separated | Name-dropping products; PagedAttention called compression; FlashAttention said to remove KV |
| **Failure and overload** | 15 | Names what breaks first at 2× load, 4× context, replica loss, cold cache, slow link; bounded queues, retries, fallback, blast radius | "Retries and fallback" without budgets; no failure domain; autoscaling as cure |
| **Validation and operability** | 15 | Trace-driven load tests; representative canary by version; per-slice SLO gates; KV and queue telemetry; rollback rehearsal | One synthetic prompt; mean-latency gates; no rollback or cache-version plan |
| **Cost and trade-offs** | 10 | Cost per request, token, and successful task at realistic utilization; what worsens; revisit trigger | Ignores idle headroom, retries, or KV cost; generic pros and cons |
| **Communication and ownership** | 10 | Assumptions and unknowns first; consistent follow-ups; names the next experiment | Defends one design; shifts assumptions; hides unknowns |

## Checklist and Takeaways

- [ ] I turned users into arrival rate, in-flight sequences, token distributions, cache locality, and bursts before naming hardware.
- [ ] I can draw the weights, KV, and workspace ledger and state its concurrency ceiling.
- [ ] I justified precision, topology, or P/D choices by memory traffic, latency, failure domain, and scaling unit.
- [ ] I bounded capacity with effective compute and bandwidth, then calibrated to measured goodput at the SLO.
- [ ] I designed admission, routing, retries, fallback, and tenant isolation with explicit overload behavior.
- [ ] I can say what breaks first at 2× traffic, 4× context, one replica lost, cold cache, or a slow link.
- [ ] I can run an incident: mitigate first, preserve evidence, communicate, and write a blameless postmortem with owned actions.
- [ ] I label illustrative numbers as assumptions and never present a synthesized incident as a real company event.

## Sources and Further Reading

These are primary references for the mechanisms in this chapter. Papers report results from their own evaluated settings and hardware, not guarantees for your workload; verify current details against the versions you operate.

- [Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention" (SOSP 2023)](https://arxiv.org/abs/2309.06180) — paged KV allocation, sharing, and how KV waste limits batch size.
- [Zheng et al., "SGLang: Efficient Execution of Structured Language Model Programs" (2023/2024)](https://arxiv.org/abs/2312.07104) — RadixAttention for KV-cache reuse across calls, the basis of prefix-aware serving.
- [Zhong et al., "DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving" (OSDI 2024)](https://arxiv.org/abs/2401.09670) — phase interference, per-phase resource and parallelism co-design, KV placement by cluster bandwidth.
- [vLLM documentation: Automatic Prefix Caching](https://docs.vllm.ai/en/stable/features/automatic_prefix_caching/) — how a production engine exposes prefix caching, hit-rate measurement, and limits; details change by version.
- [Google SRE Book, Chapter 15: Postmortem Culture — Learning from Failure](https://sre.google/sre-book/postmortem-culture/) — blameless postmortems, review, and action tracking.
- [Google SRE Workbook, Chapter 9: Incident Response](https://sre.google/workbook/incident-response/) — incident command roles, mitigation-first response, and drills.
- [Google SRE Workbook, Chapter 16: Canarying Releases](https://sre.google/workbook/canarying-releases/) — representative canary populations, per-version metrics, and why before/after comparisons mislead.
