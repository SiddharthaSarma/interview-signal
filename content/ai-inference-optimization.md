# AI Inference Optimization Playbook: From Baseline to Binding Resource

Optimization is a decision process, not a checklist of tricks. The questions are always the same: is this workload bound by compute or by memory, which interventions relieve that constraint, which hardware fits the model and the traffic, and where does each model–hardware combination hit its next bottleneck? This chapter turns those questions into a repeatable loop: define the baseline and SLO, profile, name the binding resource, apply the cheapest intervention that moves it, and prove the change with quality and rollout guardrails.

This chapter is the experimental counterpart to [Napkin Math](ai-inference-napkin-math.md): that chapter supplies the arithmetic, and this one decides what to do with it, **synthesizing and linking** the mechanism chapters rather than re-teaching kernels, KV cache, scheduling, or parallelism. It assumes the profiling habits developed in [Observability & Profiling](ai-inference-observability-profiling.md) and draws on [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [KV Cache Management](ai-inference-kv-cache.md), and [Distributed Inference & Parallelism](ai-inference-distributed.md). After this chapter, [Production System Design & Incidents](ai-inference-system-design.md) applies the same tradeoffs to end-to-end designs, and [Practice & Interview Readiness](ai-inference-practice-interviews.md) turns them into interview preparation; the [AI Inference Infrastructure overview](ai-inference-overview.md) places the chapter in the full sequence.

Gains, thresholds, and utilization figures are **illustrative**; replace them with measurements on your workload. For deeper staff-level interview drills, pair this chapter with [Staff LLM Inference & Architecture](ai-staff-llm-inference.md).

## Table of Contents

1. [Why Optimization Is a Decision Process](#why-optimization-is-a-decision-process)
2. [Step 1: Baseline and the SLO Contract](#step-1-baseline-and-the-slo-contract)
3. [Step 2: Profile and Identify the Binding Resource](#step-2-profile-and-identify-the-binding-resource)
4. [Step 3: Apply Compute Optimizations, Then Memory Optimizations](#step-3-apply-compute-optimizations-then-memory-optimizations)
5. [Decision Matrix: Techniques, Gains, Costs, and Risks](#decision-matrix-techniques-gains-costs-and-risks)
6. [Worked Optimization Ladder: 70B on 4xH100](#worked-optimization-ladder-70b-on-4xh100)
7. [Hardware Fit and Bottleneck Prediction](#hardware-fit-and-bottleneck-prediction)
8. [Quality, Regression, and Rollout Guardrails](#quality-regression-and-rollout-guardrails)
9. [Failure Modes and Anti Patterns](#failure-modes-and-anti-patterns)
10. [Lab: Profile, Hypothesize, Intervene, Prove](#lab-profile-hypothesize-intervene-prove)
11. [Practice Questions and Capstone Prompts](#practice-questions-and-capstone-prompts)
12. [Takeaways Checklist](#takeaways-checklist)
13. [Sources and Further Reading](#sources-and-further-reading)

---

## Why Optimization Is a Decision Process

Every inference change trades one resource for another: quantization cuts bytes but may cost accuracy; batching raises throughput but raises TPOT; prefix caching saves prefill but consumes KV and adds cache-key and privacy hazards. Removing one bottleneck exposes the next — prefill compute, KV capacity, launch overhead, interconnect, or the SLO. **Know which resource binds before spending the week.**

Define success as **SLO-satisfying goodput per dollar**, not peak tokens per second or GPU utilization. Doubling throughput while tripling p95 TPOT is a regression for interactive products; a faster model that loses points on a critical evaluation is not optimized; a GPU at 95% utilization may be spinning in memory stalls.

A sensible default is to apply **compute management first, then memory management including KV cache and quantization**: scheduling and kernel changes are usually reversible, while quantization changes numerics and earns heavier quality gates. It is not dogma: if weights or KV cannot fit, fix capacity first. [Napkin Math](ai-inference-napkin-math.md) is the paper model; this is the experimental loop.

```mermaid
flowchart TD
    A["Baseline at the target SLO"] --> B["Profile: metrics, traces, timelines"]
    B --> C{"Which resource binds?"}
    C -->|"Queue grows, prefill SMs saturated"| D["Compute: scheduling, kernels, precision"]
    C -->|"HBM full, KV preemptions, TPOT up"| E["Memory: KV, weights, capacity"]
    C -->|"GPU idle, kernel gaps, CPU or comms stalls"| F["Overheads: launch, binding, interconnect"]
    C -->|"SLO met but cost high"| G["Utilization and right-sizing"]
    D --> H["Change one variable, re-measure"]
    E --> H
    F --> H
    G --> H
    H --> I{"Quality holds and goodput per dollar up?"}
    I -->|"Yes"| J["Canary, then ramp"]
    I -->|"No"| B
```

## Step 1: Baseline and the SLO Contract

Pin the **workload contract** and the **SLO** before touching a flag:

- **Stack identity:** model and revision, tokenizer and chat template, quantization, engine and kernel versions, hardware and topology, parallelism, and sampling defaults (`temperature`, `top_p`, `max_tokens`, stop sequences). A different chat template is a different workload; a different kernel can be a different latency.
- **Traffic shape:** prompt and output token distributions at p50/p95/p99 (means hide the tail that causes OOM), arrival pattern (open-loop rate and burstiness, or users and think time), cache-hit rate, streaming versus batch, tool/agent rounds, and tenant mix.
- **SLO:** TTFT p95, TPOT/ITL p95, end-to-end p95, error/timeout/OOM rate, availability, quality bar, and cost budget in dollars per million output tokens, per request, per successful task, and per GPU-hour; state the measurement boundary for each metric.
- **Baseline hygiene:** warm up; report cold start separately; use an open-loop generator so queueing is visible (closed-loop clients slow their own arrivals when responses stall and hide overload); hold prompt mix, output caps, and sampling fixed; repeat trials and report distributions.

`goodput` is completed requests meeting the SLO per unit time: with arrival rate λ and SLO-attainment fraction `a`, goodput is `a x λ`. The baseline dashboard covers **quality** (task success, judge win rate, structured-output exact match, long-context recall, safety/refusal, tool-call validity); **latency and reliability** (TTFT, TPOT, end-to-end, errors, OOM); **capacity** (output tokens/s, requests/s, goodput, queue depth, KV blocks, preemptions, cache hit rate); and **resource and cost** (GPU utilization, achieved HBM bandwidth, MFU, batch size, allocated dollars per good request and per successful task). [Observability & Profiling](ai-inference-observability-profiling.md) covers metrics and tools; [MLOps](ai-mlops.md) and [Evaluation](ai-evaluation.md) cover evaluation gates and rollout hygiene.

## Step 2: Profile and Identify the Binding Resource

Profile in three layers, cheapest to most forensic.

1. **Black-box load test and engine metrics.** Run at several arrival rates, up to and beyond the SLO limit. Engines in the vLLM, SGLang, TensorRT-LLM, and TGI families commonly expose running and waiting sequences, TTFT/TPOT histograms, KV utilization, prefix hit rate, preemption counts, queue time, and throughput. Watch whether time goes to **waiting** (queue depth, prefill backlog) or **executing** (long decode steps at full batch), and separate gateway queue time from engine time.
2. **Traces and timelines.** NVIDIA Nsight Systems shows kernel gaps, CPU launch stalls, copies, and collective communication; Nsight Compute and kernel profilers show whether hot kernels are memory- or compute-bound; PyTorch profiler and sampling profilers help on the host. Profile steady state and an overload window, not only the first cold request ([Observability & Profiling](ai-inference-observability-profiling.md), [Inference Engine Surgery](ai-inference-engine-surgery.md)).
3. **Controlled experiments.** Change one variable at a time, hold arrival rate and workload constant, and re-measure. A profile shows where time or memory goes; an experiment shows whether changing it moves the product metric.

**Predict on paper, then confirm.** Use the [Napkin Math](ai-inference-napkin-math.md) chain: do weights + KV at the required in-flight count + reserve fit HBM? Does prefill compute fit effective FLOPs? Does decode bandwidth fit achieved HBM bandwidth? Is the service queueing because arrival exceeds capacity at the SLO, or simply expensive because the batch is small? The profile confirms which predicted limit appears.

| Profile observation | Likely binding resource | First checks and interventions |
|---|---|---|
| Queue grows, running batch capped, prefill SMs busy at high MFU | **Compute**, often prefill | Prefix caching, prompt reduction, chunked prefill, FP8, kernels, more compute or replicas, admission ([Scheduling](ai-inference-scheduling-concurrency.md), [Kernels & Quantization](ai-inference-kernels-quantization.md)) |
| HBM near full, KV blocks near full, preemptions or KV swap, TPOT spikes with context | **Memory capacity**, especially KV | Admission, output/context caps, prefix sharing, KV quant or compression, weight quant to free HBM, more HBM or replicas ([KV Cache](ai-inference-kv-cache.md)) |
| High TPOT at large batch while HBM bandwidth is near peak | **Memory bandwidth**, decode | Weight/KV quant, fewer KV reads, speculation only if compute has slack, smaller batch with more replicas, more bandwidth ([Napkin Math](ai-inference-napkin-math.md)) |
| Low GPU utilization, shallow queue, timeline gaps between small kernels | **Host/launch overhead** or scheduling inefficiency | CUDA graphs, fused kernels, larger or continuous batches, fewer synchronizations, move tokenization/detokenization off the critical path ([Kernels & Quantization](ai-inference-kernels-quantization.md), [Engine Surgery](ai-inference-engine-surgery.md)) |
| Gaps align with collectives or KV transfer; TPOT worsens with more TP ranks | **Interconnect** | Topology-aware placement, fewer TP ranks or larger per-GPU fit, communication overlap, RDMA/NVLink for P/D ([Distributed Inference](ai-inference-distributed.md)) |
| TTFT p95 high while TPOT is fine | **Queue or prefill** | Prefix caching, chunked prefill, prompt compression, admission and priority, P/D, separate prefill capacity ([Scheduling](ai-inference-scheduling-concurrency.md), [Gateways & Streaming](ai-inference-gateway-serving.md)) |
| SLO met but cost per token or task is high | **Underutilization or poor fit** | Right-size hardware and model, consolidate, autoscale on queue/KV demand rather than GPU utilization, batch offline traffic, route easy requests to a smaller model ([Cluster & Fleet](ai-inference-cluster-fleet.md)) |

Two cautions: **the binding resource can differ by request class** — long-prompt RAG may be prefill-bound while chat is decode-bound, and agentic calls are prefill-heavy — so profile the mix; and **near-saturated is not binding**: a prefill share of 49% leaves room, 98% does not. Use ratios to the effective limit, not raw percentages ([Production System Design & Incidents](ai-inference-system-design.md) applies this to full system designs).

## Step 3: Apply Compute Optimizations, Then Memory Optimizations

Start with the resource that binds. These tables are menus, not recipes; mechanics and failure cases live in the linked deep dives.

### Compute-side menu

| Technique | What it changes | Best when | Deep dive |
|---|---|---|---|
| **Continuous batching + chunked prefill** | Schedules decode and prefill per iteration; chunks long prompts so they do not stall decode streams | Batch below useful size, idle steps, or long prompts spiking TPOT | [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) |
| **Kernels and runtime** | Fused attention (FlashAttention-style tiling and online softmax, FlashDecoding split-K), fused norms and activations, tuned GEMMs, CUDA graphs, compiled graphs | Kernel gaps, low small-batch occupancy, long-context attention traffic | [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [Engine Surgery](ai-inference-engine-surgery.md) |
| **FP8 W8A8 precision** | Halves weight and activation bytes; doubles dense tensor throughput on H100/H200-class hardware where kernels support it | Prefill-compute- or weight-bandwidth-bound, and accuracy passes held-out slices | [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) |
| **Speculative decoding** | Cheap draft proposes tokens; target verifies several in one pass, trading spare compute for fewer weight reads | Decode is bandwidth-bound with idle compute at low-to-medium batch; acceptance is high | [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) |
| **Parallelism and disaggregation** | Tensor/expert parallelism spends more GPUs per request; P/D separates phases with different bottlenecks | Model does not fit or needs more compute or bandwidth; colocated prefill and decode miss TTFT and TPOT SLOs | [Distributed Inference](ai-inference-distributed.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) |

### Memory-side menu

| Technique | What it changes | Best when | Deep dive |
|---|---|---|---|
| **Paged KV and prefix caching** | Allocates KV in blocks on demand, avoids over-reservation and fragmentation, shares KV for exact repeated prefixes | Admission limited by reserved KV, or repeated prefill on shared system prompts and histories | [KV Cache Management](ai-inference-kv-cache.md), [Engine Surgery](ai-inference-engine-surgery.md) |
| **Weight quantization** | FP8/INT8 or INT4 weight-only formats (AWQ, GPTQ, and similar) cut weight bytes and decode bandwidth, free HBM for KV, and with W8A8 can accelerate compute | Weights dominate HBM or decode traffic; optimized kernels exist for the format; accuracy gates pass | [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) |
| **KV quantization, compression, eviction, offload** | Lower-precision KV, compressed or evicted less-useful entries, blocks moved to CPU or SSD | KV capacity or KV-read bandwidth binds; long context or high concurrency is the constraint | [KV Cache Management](ai-inference-kv-cache.md) |
| **Hardware and model fit** | Match HBM capacity, bandwidth, and compute to the workload; route to a smaller or distilled model where evaluations allow | Current pool passes fit but fails throughput or vice versa; spend dominated by idle or oversized hardware | [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md), [Hardware fit below](#hardware-fit-and-bottleneck-prediction) |

**How to sequence the work.** First, make it fit and stay up: if HBM cannot hold weights plus KV for the required in-flight count plus reserve, fix that with KV-aware admission limits, shorter contexts or prompts, prefix sharing, memory-fixing quantization, or more HBM before tuning anything else. Second, treat compute: keep the batch useful, remove kernel and launch gaps, then adopt FP8 where hardware and accuracy permit. Third, treat memory beyond paging and prefix reuse: weight quantization, KV quantization or offload, then larger or different hardware. Paging and prefix reuse are usually higher-leverage and lower-risk than lossy KV compression; weight quantization often beats KV quantization because weights are the larger decode-time read. Re-profile after each change; a new resource will bind.

**Beware Amdahl's law across phases.** If decode is 75% of GPU time and prefill 25%, halving decode yields at most `1 / (0.25 + 0.75 / 2) = 1.6x`, not 2x. If prefill is 49% of effective compute at peak, speeding decode alone does not remove the prefill ceiling. Speed the dominant phase, then re-check what fraction remains.

## Decision Matrix: Techniques, Gains, Costs, and Risks

Ranges are **illustrative directions**, not promises; published results depend on model, hardware, workload, baseline, and SLO. Use them to rank experiments, then measure against your baseline.

| Technique | Relieves | Illustrative effect | Cost / complexity | Main risk | Verify with |
|---|---|---|---|---|---|
| **Continuous batching + paged KV + chunked prefill** | Idle SMs, unamortized weight reads, reservation waste, prefill–decode interference | Large: 5–10x+ over naive or tiny static batches is plausible. PagedAttention's authors reported 2–4x over prior systems at equal latency; Sarathi-Serve's authors reported up to 2.6x serving capacity on their Mistral-7B single-A100 setup versus vLLM | Modern engine; scheduler and chunk tuning | TPOT tails at large batch; KV preemption; chunked prefill may raise that request's TTFT | Goodput at SLO, TTFT/TPOT p95, preemption rate |
| **Prefix/radix caching** | Redundant prefill compute; duplicated KV for shared prefixes | Proportional to hit rate: 60% of prompt tokens hitting cuts new prefill FLOPs by 60%, lowering TTFT and interference | Engine feature plus key discipline | Mis-keyed or cross-tenant cache, PII exposure, eviction churn, stale entries after deploy | Hit rate, TTFT, prefill time, cache memory |
| **FlashAttention-style kernels, fused ops, CUDA graphs** | Kernel gaps, activation memory, attention HBM traffic | Modest to large depending on baseline: often a meaningful share of latency at long context or small batch; little effect if already kernel-optimized | Engine/model support and version pinning | Unsupported shapes fall back; verify outputs and long-context evals | Kernel timeline, TTFT/TPOT, long-context evals |
| **FP8 W8A8 weights and activations** | Weight bandwidth and compute-bound prefill | About 2x weight-traffic reduction and about 2x dense tensor throughput on H100/H200 when kernels are used | Calibration, kernel coverage, eval cost | Accuracy loss on outlier or sensitive slices; unsupported ops falling back to BF16 | Held-out quality slices, achieved bandwidth/MFU, TPOT |
| **INT4 weight-only (AWQ/GPTQ-style)** | Weight bandwidth and HBM footprint | Up to about 4x smaller weights than BF16 and much more KV headroom; helps decode-bound and capacity-bound cases; may not speed compute-bound prefill | Quantization pipeline, kernel support, quality testing | Largest quality risk of common formats; dequant overhead can erase speedups; format lock-in | Accuracy slices, TPOT versus batch, kernel coverage |
| **Speculative decoding** | Decode latency or throughput at memory-bound batch sizes | Up to roughly 1.2–2x effective decode speed at low-to-medium batch with decent acceptance; the original paper reported 2–3x on T5-XXL with identical outputs; no prefill gain | Draft model/head, draft-length tuning, extra memory | Acceptance collapses on some domains; draft cost may exceed savings; tail latency | Acceptance rate, accepted tokens per step, TPOT p95 |
| **Tensor/expert parallelism; P/D disaggregation** | Capacity, compute, and prefill–decode interference | Enables larger models and tighter SLOs; DistServe's authors reported 7.4x more requests or 12.6x tighter SLO versus their baselines, meeting constraints for over 90% of requests | Multi-GPU topology, KV transfer, scheduling, ops | Communication overhead, pool imbalance, KV-transfer failure, higher fixed cost | Per-phase TTFT/TPOT, goodput, interconnect load, failure tests |
| **Routing, distillation, right-sizing, autoscaling** | Cost per token or task at fixed quality | Large when a smaller model clears the quality bar for part of the traffic, or when idle capacity is the main cost | Product and eval work; autoscaling signals and warm pools | Quality drift on routed traffic; cold starts; complexity | Per-segment quality, dollars per successful task, utilization |

## Worked Optimization Ladder: 70B on 4xH100

Reuse ledger L1 in [Napkin Math](ai-inference-napkin-math.md) unchanged (70B dense BF16 on 4xH100 SXM at TP=4, 80% achieved bandwidth = 10.72 TB/s, 40% MFU prefill = 1.58 PFLOPS effective, 10 GB/GPU reserve, KV 0.32768 MB/token, mean prompt 1,000 and output 500, 500 users each requesting every 180 s, `lambda_avg = 2.78 req/s`, peak 2× = `5.56 req/s`, SLO TTFT p95 ≤ 2 s and TPOT p95 ≤ 50 ms). This ladder adds only the optimization rungs — cache, precision, speculation, and topology — rather than a new workload; the 49% peak prefill share below is L1's 180 s result, not [Production System Design Case 1](ai-inference-system-design.md)'s ≈156% at 30 s think time. Operating points come from the same resource-time model as Napkin Math: prefill and decode share GPU time, and a fixed point relates batch, TPOT, and in-flight work. They are **illustrative, not measured**; rung 0's throughput is hypothetical, not a benchmark.

| Rung | Change | Binding resource addressed | Illustrative operating point at peak (λ = 5.56 req/s) | Main risk or new bottleneck |
|---|---|---|---|---|
| **0. Baseline** | Single-request loop or small static batches, eager PyTorch, no paged KV or prefix cache | Unamortized weight reads, idle SMs, queueing | Hypothetical ~300–400 output tokens/s against 1,389 average and 2,778 peak demand; queue grows | Measure the real baseline; long-tail requests hold static batches |
| **1. Continuous batching + paged KV** | Iteration-level scheduling; paged KV removes reservation waste | Idle SMs and weight-bandwidth inefficiency | Batch ~90, average TPOT ~32 ms, KV ~44 GB at max context, prefill ~49% of effective compute; meets peak on paper, tightly | TPOT p95 under a 50 ms SLO; no headroom for bursts, failures, or heavier outputs |
| **2. Prefix caching** | 60% of prompt tokens hit a shared cached prefix; 400 new prompt tokens prefilled per request | Prefill compute and prefill–decode interference | Batch ~52, average TPOT ~18.7 ms (modelled indirect gain from less prefill interference; TPOT is workload-dependent, see note below), KV ~26 GB, prefill ~20% of effective compute | Real hit rate; cache keys, tenant isolation, eviction, first-token misses; TPOT effect is indirect and may be flat |
| **3. FP8 W8A8 + tuned attention/GEMM kernels and CUDA graphs** | Weights 70 GB; FP8 tensor throughput about 2x BF16; fewer launch gaps | Weight bandwidth, compute, and kernel overhead | Batch ~23, average TPOT ~8.2 ms, KV ~11 GB, prefill ~10% of effective compute; roughly 2x more traffic headroom before TPOT or KV binds | Calibration and accuracy gates; kernel coverage; cannot reuse a BF16 KV cache across formats |
| **4. Speculative decoding** | Draft proposes tokens; target verifies several per step | Decode latency where compute has slack | Draft length 4 with acceptance 0.5–0.7 gives `(1 - a^5) / (1 - a)` ≈ 1.9–2.8 target tokens per step; a 1.2–1.8x effective decode gain is plausible, less at high batch; no prefill gain | Acceptance drifts by domain; draft memory and verify compute; tail latency |
| **5. P/D disaggregation** | Separate prefill and decode pools remove interference and let each phase size its hardware | Prefill–decode interference at fleet level | After FP8 (70 GB/copy), 2 decode GPUs leave ~70 GB for KV while 2 prefill GPUs supply compute. With BF16 (140 GB/copy), a 2-GPU decode pool leaves ~0 GB for KV, so P/D needs more GPUs | KV transfer latency and bandwidth, pool imbalance, more failure modes, higher fixed cost |

- **Rung 0 to 1** is usually the largest and cheapest win; if the engine already batches continuously, rung 1 is your baseline. Measure the slow static-batch baseline before claiming a multiple.
- **Rung 2** is worth trying before lossy compression when prompts share system instructions, few-shot examples, RAG boilerplate, or multi-turn history. At a 60% hit rate it cuts new prefill FLOPs by 60% and roughly halves the interference share here, buying TPOT tail headroom; at a near-zero hit rate, skip it. **The TPOT gain is indirect and workload-dependent** (see the qualification in [KV Cache Management](ai-inference-kv-cache.md)): prefix caching does not reduce intrinsic decode KV reads, so at a bandwidth-saturated full batch with unique suffixes TPOT can stay flat; it lowers mean or tail TPOT only when prefill interference, KV pressure, or preemption was perturbing decode, and if cache hits let the scheduler admit more sequences, per-stream TPOT can even rise while throughput improves. The ~32 ms → ~18.7 ms row is the time-sharing model's response to less prefill interference; attribute a measured gain with cache on/off under the same arrival process and output distribution, checking hit tokens, prefill tokens per iteration, decode KV bytes read, batch size, and preemption counts.
- **Rung 3** is where memory and compute optimizations meet. FP8 W8A8 helps both on H100/H200-class hardware; INT4 weight-only is an alternative for capacity or bandwidth pressure, but leaves prefill compute at BF16 speed (prefill share stays ~20%) and carries more accuracy risk. Gains appear only when the engine runs quantized kernels.
- **Rung 4** converts spare compute into fewer weight reads. Estimate it with `expected tokens per target step ≈ (1 - a^(k+1)) / (1 - a)` for acceptance `a` and `k` draft tokens, then divide by the measured step-time ratio including draft and verification. If SLO is already met at rung 3, speculation mostly adds complexity and tail risk.
- **Rung 5** is a fleet-level topology decision. On 4xH100 with BF16 70B, memory arithmetic makes P/D impractical; after FP8 it becomes feasible on the same four GPUs, and on larger fleets (8+ GPUs) it is a serious option when TTFT and TPOT cannot both be met by colocated scheduling. DistServe's 7.4x/12.6x figures come from its evaluated setups, not your workload.

**When to stop:** p95 TTFT and TPOT meet SLO with headroom for peak and failures, quality is within tolerance, and cost per successful task is within budget. Do not add rungs 4–5 merely because they exist. Re-run the load test after each rung and record hypothesis, expected versus observed effect, quality delta, and rollback plan ([Production System Design & Incidents](ai-inference-system-design.md) shows these tradeoffs in end-to-end designs).

## Hardware Fit and Bottleneck Prediction

Model–hardware fit is a two-filter problem. **Capacity filter:** with the chosen precision, do weights + reserve + KV for the required in-flight sequences fit in aggregate HBM? **Throughput filter:** do aggregate bandwidth and effective compute cover peak token demand within the SLO? A pool can pass the first and fail the second. Fit arithmetic must use the concurrency from Little's law at peak, the p95 prompt-plus-output context (not the mean), and the KV precision you will actually run.

The table applies the ladder's assumptions (70B dense, peak λ = 5.56 req/s, prompt 1,000, output 500, SLO TTFT p95 ≤ 2 s / TPOT p95 ≤ 50 ms, 80% of peak HBM bandwidth, 40% MFU, 10 GB/GPU reserve, BF16 KV at 0.32768 MB/token, 0.49152 GB per sequence at 1,500 tokens) to candidate pools. It is **illustrative fit arithmetic, not a purchasing recommendation**; prices, availability, and per-SKU specs change. B200/GB200 HBM is system-dependent (see "Hardware Reference Numbers" in [Napkin Math](ai-inference-napkin-math.md)); 186 GB per GPU is used here.

| Pool and precision | HBM total; KV budget after weights and reserve | Sequences at 1,500 tokens | 80% aggregate HBM bandwidth | Effective prefill compute at 40% MFU | Prediction at peak load | Role |
|---|---|---|---|---|---|---|
| **1x H100 80 GB, INT4** | 80 GB; 35 GB | ~71 | 2.68 TB/s | 0.40 PFLOPS (BF16) | Prefill alone needs ~197% of effective compute; weight-only INT4 does not fix compute; not feasible at peak | Small pilot or low-traffic endpoint only |
| **1x H200 141 GB, FP8** | 141 GB; 61 GB | ~124 | 3.84 TB/s | 0.79 PFLOPS (FP8) | Prefill needs ~98% of effective compute at peak; not feasible within SLO | Single-GPU FP8 for much lighter or prefix-cached traffic |
| **2x H200 282 GB, FP8 (TP=2)** | 282 GB; 192 GB | ~390 | 7.68 TB/s | 1.58 PFLOPS (FP8) | Feasible: batch ~70, average TPOT ~25 ms, KV ~34 GB; with 60% prefix caching, modelled TPOT ~14 ms via less prefill interference (indirect, workload-dependent; see rung 2 note) | Comfortable FP8 option with fewer GPUs and less TP communication |
| **4x H100 320 GB, BF16 (TP=4)** | 320 GB; 140 GB | ~285 | 10.72 TB/s | 1.58 PFLOPS (BF16) | Feasible but tight: batch ~90, average TPOT ~32 ms, KV ~44 GB, prefill ~49% | Baseline example; add prefix caching or FP8 for headroom |
| **1x B200 186 GB, BF16** | 186 GB; 36 GB | ~73 | 6.40 TB/s | 1.00 PFLOPS (BF16) | Fits weights, but KV caps at ~73 sequences and prefill needs ~78% of effective compute; cannot hold peak within 50 ms TPOT | Single-GPU BF16 for modest concurrency, not this peak |
| **1x B200 186 GB, FP8** | 186 GB; 106 GB | ~215 | 6.40 TB/s | 2.00 PFLOPS (FP8) | Feasible: batch ~70, average TPOT ~25 ms, KV ~34 GB, prefill ~39% | One-GPU FP8 option for this peak, if accuracy and kernels pass |
| **2x B200 372 GB, BF16 (TP=2)** | 372 GB; 212 GB | ~431 | 12.80 TB/s | 2.00 PFLOPS (BF16) | Feasible comfortably: batch ~58, average TPOT ~21 ms, KV ~28 GB, prefill ~39% | Ample KV and compute headroom; cost and SKU availability unknown |

A useful contrast: **2x H200 with BF16** fits the model (KV budget 122 GB, about 248 sequences) but offers only 0.79 PFLOPS effective at 40% MFU, so prefill alone needs ~98% of effective compute at peak — capacity passes, throughput fails. The same two GPUs with **FP8** pass both because compute doubles and weights halve. Meanwhile **1x B200 with BF16** fits weights but has too little KV and bandwidth for this peak; **1x B200 with FP8** passes. Precision choices change which hardware is viable more than raw FLOPs suggest.

Rules for comparing options:

- **Capacity passes, prefill share near or above 70–80% of effective compute:** predict a compute-bound peak. Levers: fewer new prompt tokens (prefix caching, prompt compression), FP8 W8A8 with supported kernels, more compute, or routing to smaller models.
- **Capacity passes, self-consistent batch exceeds the KV sequence cap:** predict KV capacity or KV-read bandwidth binding. Levers: KV quantization or compression, weight quantization to free HBM, shorter outputs and contexts, prefix sharing, more HBM.
- **Both pass, but average TPOT is near or above ~30–35 ms against a 50 ms p95 target:** predict latency/tail binding. Levers: FP8, faster kernels, fewer prefill interruptions, or a different batch/SLO tradeoff; prefix caching helps here only indirectly by relieving prefill–decode interference (rung 2 note), not by reducing decode KV reads.
- **Capacity fails on a cheaper pool:** quantization or sharding must come first; do not buy a pool that cannot hold KV for peak concurrency and expect batching to save it.

Every number here moves with measured bandwidth and MFU, prefix-hit rate, prompt/output distributions, engine efficiency, and p95 tails. Use the table to eliminate clearly wrong options and choose two candidates, then benchmark both on a replay of production traffic. [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) covers acquisition, topology, power, and fleet-level cost.

## Quality, Regression, and Rollout Guardrails

Speed gains do not ship until quality and reliability are proven. Freeze the evidence before rollout and attach it to the release.

**Quality gates.** Build a versioned evaluation suite with production-like prompts and slices: task accuracy or rubric win rate, exact match for structured outputs, long-context recall, multilingual and low-resource cases, safety and refusal behavior, and tool-call or JSON validity. For any model, KV, or precision change, compare the candidate with the current baseline on identical prompts with a pre-declared non-inferiority margin (for example, no critical slice worse by more than a small, risk-owned amount) on held-out data, not the calibration set. Quantization needs extra care on outlier-sensitive tasks, long context, and low-resource languages; AWQ, GPTQ, and similar methods trade different errors, so evaluate the actual format your engine will run ([Kernel Engineering & Quantization](ai-inference-kernels-quantization.md)). For speculative decoding, verify the implementation preserves the target distribution when sampling is enabled and test with fixed seeds; for prefix caching, key on model, tokenizer/chat template, adapter, and precision, enforce tenant isolation, and never share KV across tenants or security domains. [Evaluation](ai-evaluation.md) and [Safety](ai-safety.md) cover evaluation design and safety testing.

**Performance gates.** Re-run the benchmark matrix at the arrival rates and prompt/output percentiles that matter, with warm and cold caches, and report p50/p95/p99 TTFT, TPOT, end-to-end, goodput at SLO, error/OOM/preemption rates, achieved bandwidth/MFU, and allocated cost per successful task. Compare like with like: same hardware, engine and kernel versions, sampling parameters, and load generator; repeat trials. Make the regression threshold explicit — for example, block rollout if p95 TTFT or TPOT regresses beyond an agreed tolerance, if goodput at SLO drops, or if any critical quality slice fails — and assign an owner.

**Rollout sequence.** (1) **Offline:** candidate passes the quality suite and benchmark matrix; artifacts and configs are pinned. (2) **Shadow:** replay or mirror production traffic while the current path still serves users; compare outputs and latency without exposing users. (3) **Canary:** serve a small randomized or tenant-scoped slice (for example 1–5%) with automatic guardrail checks on SLO, error rate, and quality proxies; keep the old path warm. (4) **Ramp:** 25%, 50%, 100% under the same guardrails with a named rollback trigger. For incompatible changes — a new KV format, quantization scheme, or engine version — use a blue/green switch and re-key or invalidate prefix caches so stale KV is never reused; clear tenant-data caches on deploy where required. [MLOps](ai-mlops.md) covers canary, rollback, and change management; [Production System Design & Incidents](ai-inference-system-design.md) covers latency regressions after kernel or quantization updates. Cost guardrails belong here too: per-route and per-tenant budgets, alerts on dollars per successful task, and hard caps on output/reasoning tokens and admission limits.

## Failure Modes and Anti Patterns

| Anti-pattern | Why it hurts | Better practice |
|---|---|---|
| Optimizing the wrong resource | Quantizing when the timeline shows CPU launch gaps, or adding speculative decoding to a prefill-bound service, buys risk without gain | Profile first; tie every change to a named binding resource and a predicted effect |
| Benchmarking one stream or closed-loop clients, then extrapolating | Hides queueing, batching effects, and overload behavior; production is bursty and shares GPUs | Open-loop load tests at target arrival rates; report p95/p99 and goodput at SLO |
| Chasing raw throughput or 100% GPU utilization | Throughput can rise by letting latency balloon; high utilization can mean stalled kernels or memory spinning | Optimize goodput at the SLO and cost per successful task; inspect achieved bandwidth and MFU |
| Stacking several changes at once | Cannot attribute gains or regressions; rollback becomes ambiguous | One variable per experiment; keep a log; re-profile between changes |
| Shipping quantization on aggregate evals alone | Averages hide slice regressions; calibration data leaks into the gate; unsupported ops fall back silently | Held-out, slice-level gates with a declared margin; verify kernel coverage and fallbacks |
| Treating an engine upgrade or flag as "just performance" | Kernel and scheduler changes can alter numerics, tokenization defaults, cache behavior, or latency tails | Pin versions; shadow and canary; compare outputs as well as latency |
| Mis-keyed or shared prefix caches | Cross-tenant leakage, wrong-template reuse, stale KV after model changes | Key on model, tokenizer/template, adapter, precision; isolate tenants; invalidate on deploy |
| Autoscaling on GPU utilization | Utilization lags queue and KV pressure; long outputs and bursts OOM before it moves | Scale on queue depth, KV occupancy, and arrival demand; keep warm capacity and admission control |
| Treating a vendor benchmark as your capacity plan | Different models, batch shape, prompt lengths, precision, hardware, and SLOs; benchmark dates and stacks drift | Re-measure with your trace; use MLPerf-style context only to compare like conditions; label assumptions and dates |
| Buying hardware before exhausting software levers, or vice versa | Over-provisioned or over-complex fleets; large batching, caching, and precision gains left on the table | Do the ladder in order; buy hardware when fit or throughput genuinely requires it |

## Lab: Profile, Hypothesize, Intervene, Prove

Run this on a small model and one GPU first, then repeat the reasoning on a multi-GPU 70B deployment if you have access. The goal is the loop, not the model.

1. **Define the contract.** Pick a model, precision, engine, and representative prompt mix. Set SLOs (for example, TTFT p95 ≤ 2 s, TPOT p95 ≤ 50 ms) and a quality gate.
2. **Measure the baseline at three arrival rates.** Use an open-loop load generator; warm up the engine; record TTFT, TPOT, end-to-end latency, goodput at SLO, errors, KV usage, preemption count, achieved bandwidth, and cost per good request.
3. **Profile one steady-state window and one overload window.** Read engine metrics, then take a timeline (Nsight Systems or the engine's profiler) to separate prefill, decode, CPU launch gaps, and communication. Write down where time and memory actually go.
4. **Predict with the Napkin Math chain.** Compute weights, KV, prefill FLOPs versus effective compute, and decode bytes versus achieved bandwidth. Name the predicted binding resource and the expected effect of one intervention.
5. **Change one variable.** Examples: enable prefix caching; raise a batch or token cap; enable FP8 or a quantized checkpoint; switch on CUDA graphs; change max output tokens. Keep everything else fixed.
6. **Re-measure and score.** Compare goodput at SLO, p95 latency, quality, and cost per good request against the baseline. The illustrative scorer below works from a load-test trace.

```python
# Illustrative scorer. One record per finished request:
# {"ok": bool, "ttft_s": float, "tpot_s": float, "output_tokens": int}.
# window_s is the wall-clock length of the measured run.
def score(records, window_s, gpu_hours, dollars_per_gpu_hour,
          ttft_slo=2.0, tpot_slo=0.05):
    good = [r for r in records
            if r["ok"] and r["ttft_s"] <= ttft_slo and r["tpot_s"] <= tpot_slo]
    allocated = gpu_hours * dollars_per_gpu_hour      # whole run, not just good requests
    return {
        "slo_attainment": round(len(good) / len(records), 3),
        "goodput_req_s": round(len(good) / window_s, 2),
        "cost_per_good_request": round(allocated / len(good), 4) if good else None,
        "cost_per_attempt": round(allocated / len(records), 4),
    }
```

7. **Decide.** If quality passes and goodput per dollar improves, record the change, expected versus observed effect, and rollback trigger; proceed to shadow and canary. Otherwise revert the single change and update the hypothesis.
8. **Repeat until stopping conditions hold.** Keep an optimization log: baseline, hypothesis, intervention, measured result, quality delta, cost delta, owner, and rollback plan. A change that cannot be rolled back in minutes is not ready for production traffic.

Write-up checklist: pinned stack; representative trace; steady-state window; named binding resource; one-variable intervention; p95 and goodput reported; quality slices evaluated on held-out data; cost per good request and per successful task computed; cold start measured separately; rollback tested; assumptions and dates labelled.

## Practice Questions and Capstone Prompts

1. **Low utilization, high TPOT.** GPU utilization is 35%, the queue is shallow, TPOT is high, and an Nsight Systems timeline shows many small kernels with gaps. What is binding, and what are your first three moves?
   *Strong answer:* host/launch or scheduling overhead, not tensor-core compute. First: CUDA graphs and fused kernels; continuous batching with a larger token budget if the scheduler is under-filled; check CPU-side tokenization, detokenization, and synchronizations and move them off the critical path. Re-measure TPOT and goodput, then watch for a new bandwidth or compute limit.
2. **TTFT versus TPOT.** TTFT p95 is 6 s and TPOT p95 is 25 ms for 8,000-token prompts. What helps TTFT without wrecking TPOT, and what is the tradeoff?
   *Strong answer:* TTFT is queue wait plus prefill plus post-prefill first-token work (sampling, detokenization, buffering, and delivery to the client). Prefix caching for repeated prefixes and prompt compression reduce prefill work; admission and priority protect the queue; chunked prefill protects running decodes from prefill stalls but can lengthen TTFT for the chunked request; P/D disaggregation separates the phases if the fleet allows. Split TTFT into queue wait, prefill execution, and first-token delivery overhead before choosing.
3. **Quantization versus quality.** FP8 W8A8 raises decode throughput by 1.7x and cuts p95 TPOT by 25%, but exact-match on a SQL-generation slice drops 2.5 points while aggregate quality is flat. Do you ship, and what do you try next?
   *Strong answer:* Do not ship on aggregate alone if the SQL slice matters. Inspect calibration and outliers, try a different quantization recipe or per-channel scaling, evaluate on held-out SQL prompts, and consider routing that slice to BF16 or a larger model. If the gate fails, keep BF16 and pursue prefix caching or scheduling instead; document the tradeoff.
4. **The ladder.** A 70B BF16 service on 4xH100 meets average-load latency but breaches TPOT p95 at 2x peak, with prefill about half of GPU time and prefix hit rate around 5%. Propose the lowest-risk ladder up to FP8 and the conditions for stopping at each rung.
   *Strong answer:* Confirm the baseline and headroom; try prefix caching or prompt reduction (small gain at 5% hit rate, so do not expect much), tune scheduling and batch/token caps to protect TPOT tails, enable kernels and CUDA graphs, then FP8 with calibration and held-out quality gates. Speculative decoding only if decode is latency-bound with spare compute; P/D only after FP8 frees memory or on a larger fleet. Stop when p95 TTFT and TPOT meet SLO with peak and failure headroom and cost per successful task meets budget.
5. **Vendor claims.** A vendor reports "5x faster inference" for the same model. What do you check before believing it applies to you?
   *Strong answer:* workload (prompt and output lengths, arrival pattern, batch or concurrency), precision and quantization, hardware and SKU, engine and kernel versions and date, metric (raw throughput versus goodput at an SLO), latency tails, quality, cold versus warm cache, and whether measured features are enabled. Reproduce with your own trace and a pinned baseline.

**Capstone prompts.** (a) *Optimization plan:* given a hypothetical profile for ledger L1's 500-user 70B workload at its 2× peak — for example, 4xH100 BF16, p95 TTFT 1.4 s, p95 TPOT 60 ms, batch ~80, KV 42 GB, prefill ~50% of effective compute, prefix hit rate 5% — prioritize three interventions with expected effect, risk, measurement, and rollback. State that this profile reuses L1's 180 s think-time workload (mean prompt 1,000 / output 500, 80% achieved bandwidth); it is **not** [Production System Design Case 1](ai-inference-system-design.md), whose 30 s think time and heavier 1,340-token mean prompt mix put prefill at ≈156% of four H100s' effective compute at average demand. If given the Case 1 profile instead, the first interventions are capacity or prompt-work reduction (more GPUs, prefix reuse, prompt compression) plus admission, not latency tuning. (b) *Hardware-fit review:* compare 70B INT4 on 1xH100, FP8 on 2xH200, and BF16 on 4xH100 for the same peak, state every assumption (including whether the workload is L1 or Case 1), and recommend one with conditions under which you would change the recommendation. Both profiles are synthesized for practice; they are not measured facts.

## Takeaways Checklist

- [ ] I can state the workload contract, the SLO, and the measurement boundary before any tuning begins.
- [ ] My baseline is open-loop, warmed up, repeated, and reports p95/p99, goodput at SLO, and cost per good request.
- [ ] I profile both waiting time (queue) and executing time (timeline) and name one binding resource with evidence.
- [ ] I predict a change on paper with weights, KV, FLOPs, bandwidth, and Little's law before running it.
- [ ] I change one variable at a time and know the expected gain, cost, and risk of each technique.
- [ ] Compute-side fixes (batching, kernels, precision) come before structural memory changes unless capacity blocks service.
- [ ] Memory-side fixes start with paging and prefix reuse, then weight quantization, then KV compression or offload.
- [ ] I re-profile after each change because the bottleneck moves; Amdahl's law keeps me from speeding a minor phase.
- [ ] Quality gates cover held-out slices, long context, structured outputs, and safety; performance gates cover p95 and goodput.
- [ ] Rollout is shadow, then canary, then ramp, with pinned versions, cache invalidation, and a rehearsed rollback.
- [ ] Every hardware, price, and gain figure is labelled illustrative and time-bounded; no vendor number is treated as my capacity.

## Sources and Further Reading

Hardware specifications, software versions, and reported results change; verify the current documentation before relying on them. These papers are the primary sources for the mechanisms and reported results cited above; their speedups come from their own setups and are not guarantees for your workload.

1. **Kwon et al. — "Efficient Memory Management for Large Language Model Serving with PagedAttention"**, SOSP 2023. Paged KV memory and sharing; reports 2–4x throughput over prior serving systems at similar latency. <https://arxiv.org/abs/2309.06180>
2. **Dao, Fu, Ermon, Rudra, and Ré — "FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness"**, 2022. Tiling and online softmax to reduce HBM reads/writes; exact attention, not an approximation. <https://arxiv.org/abs/2205.14135>
3. **Leviathan, Kalman, and Matias — "Fast Inference from Transformers via Speculative Decoding"**, ICML 2023. Draft-and-verify decoding; reports 2–3x acceleration on T5-XXL with identical outputs. <https://arxiv.org/abs/2211.17192>
4. **Lin et al. — "AWQ: Activation-aware Weight Quantization for LLM Compression and Acceleration"**, MLSys 2024. Weight-only low-bit quantization protecting salient channels; reports 4-bit results and speedups over an FP16 Hugging Face baseline on desktop and mobile GPUs. <https://arxiv.org/abs/2306.00978>
5. **Agrawal et al. — "Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve"**, OSDI 2024. Chunked prefills and stall-free scheduling; reported serving-capacity gains versus vLLM in the paper's configurations. <https://arxiv.org/abs/2403.02310>
6. **Zhong et al. — "DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving"**, OSDI 2024. Prefill–decode disaggregation; reports serving more requests or meeting tighter SLOs than its baselines while staying within latency constraints for over 90% of requests. <https://arxiv.org/abs/2401.09670>
7. **MLCommons — MLPerf Inference: Datacenter**. Standardized scenarios, load patterns, and metrics for comparing systems and software stacks; useful context for benchmark hygiene, not a substitute for measuring your own workload. <https://mlcommons.org/benchmarks/inference-datacenter/>
