# Napkin Math for AI Inference: Tokens, VRAM, FLOPs, Latency, and Cost

Most inference cost surprises begin as arithmetic that was never done: a model that loads on a laptop falls over on eight GPUs at 3 a.m., and a demo that feels instant costs dollars per task once outputs grow and agents loop. This chapter turns tokens into bytes and FLOPs, those into VRAM and time, and time and traffic into concurrency and cost.

Read this chapter alongside the book's other chapters: the [AI Inference Infrastructure overview](ai-inference-overview.md) maps the full sequence, [Life of an LLM Call](ai-inference-life-of-a-call.md) introduces the request path these quantities describe, and [Inference Gateways & Streaming](ai-inference-gateway-serving.md) comes next. Much later, the [Optimization Playbook](ai-inference-optimization.md) turns this arithmetic into decisions about what to change, and [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) provides deeper interview drills.

Every number in this chapter is an **illustrative calculation under stated assumptions** — not a price quote, benchmark, or guarantee. Replace the assumed bandwidth, utilization, and price figures with measurements from the system you are actually running.

## Table of Contents

1. [The Napkin Math Chain](#the-napkin-math-chain)
2. [Hardware Reference Numbers](#hardware-reference-numbers)
3. [Tokens to Bytes: Weights, KV Cache, and Headroom](#tokens-to-bytes-weights-kv-cache-and-headroom)
4. [FLOPs, Roofline, and Time](#flops-roofline-and-time)
5. [Concurrency and Little's Law](#concurrency-and-littles-law)
6. [Worked Example: 500 Concurrent Users on 4xH100](#worked-example-500-concurrent-users-on-4xh100)
7. [Worked Example: 70B on 120 GB and Why It Is Still Slow](#worked-example-70b-on-120-gb-and-why-it-is-still-slow)
8. [Latency, Throughput, Goodput, and Cost](#latency-throughput-goodput-and-cost)
9. [RAM, Compute, Network, and Storage](#ram-compute-network-and-storage)
10. [Single Turn vs Multi Turn Agentic Economics](#single-turn-vs-multi-turn-agentic-economics)
11. [Failure Modes and Sanity Checks](#failure-modes-and-sanity-checks)
12. [Lab: Build Your Own Cost Calculator](#lab-build-your-own-cost-calculator)
13. [Practice Questions](#practice-questions)
14. [Takeaways Checklist](#takeaways-checklist)
15. [Sources and Further Reading](#sources-and-further-reading)

---

## The Napkin Math Chain

Token math is usually a pricing exercise. Self-hosted inference is different: you buy **GPU-time and memory capacity** and rent them to requests. Ask three questions. **Does it fit?** Weights, KV cache, activations, workspace, and reserve must share HBM. **How fast can it go?** Bytes and FLOPs set roofline bounds; prefill and decode compete for the same hardware; batching trades per-stream latency for aggregate throughput. **What does a good outcome cost?** Arrival rate and latency set in-flight work; in-flight work consumes memory and bandwidth; SLO attainment decides what counts as **goodput**; allocated GPU cost divided by goodput gives cost per request, token, and successful task.

```mermaid
flowchart LR
    A["Request: prompt + expected output tokens"] --> B["Bytes: weights + KV + activations"]
    A --> C["FLOPs: 2 x active params per token + attention"]
    B --> D{"Bandwidth-bound or compute-bound?"}
    C --> D
    D --> E["Time: TTFT + (output tokens - 1) x TPOT + tail"]
    E --> F["Concurrency: Little's law L = lambda x W"]
    F --> G["Cost: GPU-hours per request and per task"]
```

The chain loops: batching lowers cost per token but raises TPOT; higher TPOT raises in-flight count and KV occupancy, which caps batch size. Use it to pick the next experiment, not to predict perfectly. [Life of an LLM Call](ai-inference-life-of-a-call.md) covers the request path.

## Hardware Reference Numbers

Use dense (non-sparse) throughput: serving GEMMs do not rely on 2:4 structured sparsity, while NVIDIA's marketing figures often double the dense number.

| Accelerator | HBM capacity | HBM bandwidth | Dense tensor throughput | Notes |
|---|---|---|---|---|
| **H100 SXM** | 80 GB HBM3 | 3.35 TB/s | BF16/FP16 989 TFLOPS; FP8 1,979 TFLOPS | 900 GB/s NVLink; up to 700 W |
| **H200 SXM** | 141 GB HBM3e | 4.8 TB/s | BF16 989 TFLOPS; FP8 1,979 TFLOPS | Same Hopper compute class; 1.4x H100 bandwidth |
| **B200 / GB200 (Blackwell)** | 180–192 GB HBM3e per GPU, system-dependent | 8 TB/s per GPU | Dense BF16 ~2.5 PFLOPS; dense FP8 ~5 PFLOPS per GPU | GB200 NVL72: 13.4 TB and 576 TB/s across 72 GPUs (~186 GB, 8 TB/s each), 180 PFLOPS dense BF16. DGX B200: 1,440 GB and 64 TB/s across 8 GPUs (180 GB, 8 TB/s each). Verify the SKU |
| **4x H100 SXM (example pool)** | 320 GB total | 13.4 TB/s aggregate | 3.96 PFLOPS dense BF16; 7.92 PFLOPS dense FP8 | Tensor parallelism adds per-layer communication; peaks are not achieved |

Units are decimal throughout (1 GB = 10^9 bytes; 1 TB/s = 10^12 bytes/s); usable HBM is below nominal and tools often report GiB, so do not mix them. Peaks are ceilings: **80% of peak HBM bandwidth** and **40% MFU** (model-FLOPs utilization) for prefill are illustrative effective figures below; replace them with measurements.

## Tokens to Bytes: Weights, KV Cache, and Headroom

**Weights:** `weight_bytes = parameters x bytes_per_parameter`. BF16 uses 2 bytes, FP32 4, FP8/INT8 1, INT4 about 0.5 plus scales or metadata. A 70B dense model is **140 GB in BF16, 70 GB in FP8/INT8, and 35 GB in INT4** — parameters only, before KV, activations, workspace, or reserve. Check the actual checkpoint, since "70B" is nominal. For mixture-of-experts (MoE), memory uses **total resident parameters** while FLOPs use **active parameters** ([Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md)).

**KV cache:** for standard multi-head, grouped-query, or multi-query attention, `kv_bytes_per_token = 2 x L x H_kv x d_head x bytes_per_KV_element`. Here 2 is keys and values; `L` is layers; `H_kv` is key/value heads (not query heads — grouped-query attention [GQA] and multi-query attention [MQA] reduce it); `d_head` is head dimension; `bytes_per_KV_element` is typically 2 for BF16. This is bytes **per token per sequence**: multiply by **all tokens held** (prompt plus generated, not output only), then by sequences in flight. A configuration loosely matching a Llama-2-70B-style dense GQA model (80 layers, 8 KV heads, head dimension 128, BF16 KV) gives `2 x 80 x 8 x 128 x 2 = 327,680 bytes = 0.32768 MB` per token (320 KiB). Check `config.json`; MLA (multi-head latent attention), sliding-window, and linear-attention models differ ([KV Cache Management](ai-inference-kv-cache.md)).

| Context per sequence | BF16 KV | FP8 KV |
|---|---|---|
| 1,500 tokens | 0.49152 GB | 0.24576 GB |
| 3,000 tokens | 0.98304 GB | 0.49152 GB |
| 8,000 tokens | 2.62144 GB | 1.31072 GB |

Every generated token appends KV, so a cache grows until the request finishes. Each decode step also **reads the sequence's whole context KV**: 0.4096 GB per sequence at an average context of 1,250 tokens, 2.62 GB at 8,000. That read matters as much as capacity.

**Reserve:** activations (growing with tokens scheduled per step or prefill chunk), attention workspace, CUDA graphs, communication buffers, fragmentation, and other processes have no clean closed form. Reserve **about 10 GB per GPU** (or 10–15% of capacity), then measure. Fit rule: `weights + KV for in-flight sequences + activations/workspace + reserve <= HBM`, so `KV budget = HBM total - weights - reserve`. When that budget binds, go to the [Optimization Playbook](ai-inference-optimization.md).

## FLOPs, Roofline, and Time

A dense decoder does roughly `2 x N_active` floating-point operations per token for weight matrix multiplies (one multiply-add counted as 2 FLOPs), plus attention and elementwise work. For 70B dense that is **140 GFLOP per token**. Prefill over T prompt tokens is about `140 GFLOP x T`: 1,000 tokens is 140 TFLOP (0.14 PFLOP), 4,000 is 0.56 PFLOP, 8,000 is 1.12 PFLOP; each generated token pays the weight FLOPs again. This omits attention, softmax, normalization, and kernel overheads. For 80 layers and 64 query heads, causal attention adds roughly 1% of weight FLOPs per token at 1,000-token prefill and about 7–8% at 8,000 tokens; decode attention is about 2% at 1,250 context and grows with length.

**Roofline:** arithmetic intensity is FLOPs divided by bytes moved; the ridge point is peak FLOPs divided by peak bandwidth; below the ridge memory bandwidth binds, above it compute binds. H100 SXM's dense BF16 ridge is `989 TFLOPS / 3.35 TB/s = 295 FLOP/byte` (591 for FP8).

| Operation (70B BF16, example config) | FLOPs | Dominant bytes | Intensity | Regime on H100 |
|---|---|---|---|---|
| Prefill 1,000 tokens | 140 TFLOP | 140 GB weights + ~0.33 GB KV | ~1,000 FLOP/byte | Compute-bound |
| Decode, batch 1, context 1,250 | 0.14 TFLOP | 140 GB weights + 0.41 GB KV | ~1.0 FLOP/byte | Strongly bandwidth-bound |
| Decode, batch 32 | 4.48 TFLOP | 140 GB + 13.1 GB KV | ~29 FLOP/byte | Bandwidth-bound |
| Decode, batch 90 | 12.6 TFLOP | 140 GB + 36.9 GB KV | ~71 FLOP/byte | Bandwidth-bound |
| Decode, batch 285 (KV cap) | 39.9 TFLOP | 140 GB + 116.8 GB KV | ~155 FLOP/byte | Still below the theoretical ridge |

Batching amortizes the weight read — weight traffic per generated token falls as `140 GB / batch` — but every sequence re-reads its KV. A 70B BF16 decode stays below H100's theoretical ridge across the practical batch range, though narrow GEMMs and tensor-parallel communication lower achievable compute and can make compute bite earlier. For decode, **bytes moved per token** is the lever; for prefill, **FLOPs and utilization**. Kernel detail is in [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md).

**Time definitions.** **TTFT** (time to first token) is an arrival-to-first-token clock: it runs from the client sending the request to the first user-visible token and includes queueing, tokenization, prefill, sampling and detokenization, and network/gateway delivery. [Life of an LLM Call](ai-inference-life-of-a-call.md) uses this boundary; its worked budget puts the first token at the end of prefill plus that post-prefill delivery work. Engine-side timers often start later — at engine receipt or scheduler admission — and can miss gateway, queue, tokenizer, and network time, so label which clock a number uses and never treat the two as interchangeable. If you instead measure a **post-queue** interval such as prefill-to-first-token, name it and keep it separate from the client SLO. **TPOT** (time per output token) — inter-token latency (ITL) when measured as individual gaps — is the average gap between successive user-visible tokens after the first; client-side gaps include detokenization and delivery, engine-side gaps may not. End-to-end latency is roughly `TTFT + (output_tokens - 1) x TPOT + tail`, where `tail` is the final finish/usage chunk and delivery; downstream tool calls, validation, or rendering add separately. A useful additive breakdown of the client clock is `gateway/network + tokenization + queue + prefill + first-token sampling/detokenization/delivery + (output_tokens - 1) x TPOT + tail`; queueing sits **inside** TTFT, so never add it to TTFT a second time. **Goodput** is SLO-satisfying completed work per unit time. State your measurement boundary.

**Decode is slow because weights stream from HBM, not because multiply-adds are scarce.** Bandwidth-only bounds for one H100-class device at 3.35 TB/s, batch 1:

| 70B weights | Bytes per decode step | Lower bound at 100% / 80% bandwidth | One-stream ceiling at 100% / 80% |
|---|---|---|---|
| BF16 | 140 GB | 41.8 ms / 52.2 ms per token | 23.9 / 19.1 tokens/s |
| FP8 | 70 GB | 20.9 ms / 26.1 ms per token | 47.9 / 38.3 tokens/s |
| INT4 | 35 GB | 10.4 ms / 13.1 ms per token | 95.7 / 76.6 tokens/s |

The compute roof is `140 GFLOP / 989 TFLOPS = 0.14 ms` per token (about 7,000 tokens/s on one GPU), roughly 300x above the BF16 memory roof; attention, kernels, and launch overheads add time. On 4xH100 with tensor parallelism, aggregate bandwidth gives `140 GB / 13.4 TB/s = 10.4 ms` per step at 100% (13.1 ms at 80%), with per-layer all-reduces and launch overhead pushing single-stream latency above that floor; batching amortizes both weights and communication. **Prefill is the opposite shape:** 1,000 tokens is 140 TFLOP, about 88 ms on 4xH100 at 40% MFU (1.58 PFLOPS effective) or about 350 ms on one GPU at 40% MFU. Prefill sets TTFT and competes with decode for SMs and memory; unchunked prefills stall running decodes and spike TPOT ([Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md)).

## Concurrency and Little's Law

`L = lambda x W`: in a stable system, average items in flight equal arrival rate times average time in system — `lambda` in requests/s, `W` in seconds, `L` in requests. It is distribution-free but says nothing about tails; queues and p95/p99 grow sharply as arrival rate nears capacity. Useful forms with the arrival-to-first-token boundary: **in-flight requests** `L = lambda x W`, where `W = TTFT + (output_tokens - 1) x TPOT + tail`; `TTFT` already contains queue wait, so do not write `queue + TTFT`. **Queued requests** `L_queue ≈ lambda x queue_wait`; **active decodes** `L_decode ≈ lambda x (output_tokens - 1) x TPOT`, the post-first-token decode window; **admitted or in-service requests** `L_active ≈ L - L_queue`. **KV occupancy** `KV bytes ≈ L_active x held_context_tokens x kv_bytes_per_token`, plus block slack, because queued requests hold no KV unless admission reserves it and `held_context_tokens` is the average prompt plus tokens generated so far, not the final length. These are different windows over the same request; use the one that matches what you are sizing.

**500 concurrent users is not 500 simultaneous decodes.** If 500 users each send one request every 180 seconds, `lambda = 500 / 180 = 2.78 requests/s`. If a request spends about 9 seconds in the system, `L = 2.78 x 9 ≈ 25` in-flight requests; if peak traffic is twice average and requests take around 16 seconds, `L = 5.56 x 16 ≈ 90`. Concurrency can still surprise: a service that works smoothly on a developer's laptop can run out of memory on eight H100s at 3 a.m. with only eight active users. Those users can each hold very long contexts, generate long outputs, trigger retries, or arrive in a burst while queues build; admission control stands between that and an OOM. Plan with arrival rate, length distributions, and queues — never user count alone ([Gateways & Streaming](ai-inference-gateway-serving.md), [KV Cache Management](ai-inference-kv-cache.md)).

## Worked Example: 500 Concurrent Users on 4xH100

**Assumptions ledger L1 (v1, checked 24 December 2026; illustrative, not measured).** One versioned workload ledger for the book's repeated 70B/500-user example. Later chapters reuse these rows and, when they change the scenario, name the dimension changed (workload mix, cache, precision, or cost) rather than restarting with an inconsistent set of numbers.

| Dimension | Ledger L1 value |
|---|---|
| Model | 70B dense BF16, 80 layers, GQA with 8 KV heads, head dim 128; weights 140 GB; KV 0.32768 MB/token |
| Pool | 4×H100 SXM at TP=4: 320 GB HBM, 13.4 TB/s peak and 10.72 TB/s achieved (80%), 3.96 PFLOPS dense BF16 peak and 1.58 PFLOPS effective prefill (40% MFU) |
| Memory reserve | 10 GB per GPU, leaving **140 GB for KV** |
| Workload | 500 users, one request each every 180 s; mean prompt 1,000 tokens, mean output 500; average decode context 1,250 tokens (0.4096 GB per sequence), maximum context 1,500 tokens (0.49152 GB) |
| Arrival | `lambda_avg = 2.78 req/s`; 2× peak gives `lambda_peak = 5.56 req/s` |
| SLO | TTFT p95 ≤ 2 s; TPOT p95 ≤ 50 ms (at least 20 tokens/s per stream) |
| Omissions and idealization | Attention FLOPs, CPU/tokenizer/network overheads, prefix caching, and p95 effects are omitted; prefill and decode time-share the four GPUs — a strong idealization of chunked scheduling |

**Related scenarios and explicit deviations.** [Production System Design Case 1](ai-inference-system-design.md) keeps L1's model, pool, precision, and KV arithmetic but changes the workload row to 30 s think time, an 8 s mean request target, and a joint mix averaging 1,340 prompt / 405 output tokens (1,542.5-token held context), and assumes 70% achieved bandwidth rather than 80%; its ≈156% prefill-compute result does not contradict L1's ≈49% peak prefill share because the workload is different. The 70B/120 GB example below uses an H100-class memory system for its latency illustrations; Case 2 uses an H200-class device as its stated hardware dimension. Other chapters that restate the 70B arithmetic label their deviations: [KV Cache Management](ai-inference-kv-cache.md) isolates cache sizing with a 15 GB/GPU reserve and peak-bandwidth floors (120 GB pool), [Distributed Inference](ai-inference-distributed.md) changes the pool to 8×H100 with a 12 GB/GPU reserve for TP/PP placement, and [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) uses its own 8×H100, 20 req/s sizing set. Do not merge their KV, reserve, or arrival numbers with L1's.

**1. Token demand.** Output is `lambda x 500`: 1,389 tokens/s average and 2,778/s peak. Prompts are `lambda x 1,000`: 2,778/s average and 5,556/s peak.

**2. KV capacity.** The 140 GB budget holds `140 / 0.49152 ≈ 285` sequences at 1,500-token maximum contexts, but only `140 / 0.98304 ≈ 142` at 3,000-token contexts.

**3. Prefill compute.** A 1,000-token prefill is 140 TFLOP, or `140 TFLOP / 1.58 PFLOPS ≈ 88 ms` of the four-GPU group's time. At peak, `5,556 x 140 GFLOP = 0.778 PFLOP/s` — **49% of effective prefill compute** (25% on average).

**4. Decode time and concurrency, solved together.** At peak, suppose TPOT averages about 32 ms. Little's law gives `5.556 x 499 x 0.032 ≈ 90` decoding sequences. A decode step at batch 90 moves `140 GB weights + 90 x 0.4096 GB KV ≈ 176.9 GB`, about 16.5 ms at 10.72 TB/s. Since prefill consumes about 49% of GPU time, effective TPOT is `16.5 / (1 - 0.49) ≈ 32.4 ms` — consistent. KV at maximum context is `90 x 0.49152 ≈ 44 GB` (31% of budget); aggregate output is `90 / 0.0324 ≈ 2,778 tokens/s`, matching peak demand. At average load the same calculation settles near 26 decoding sequences, ~18.6 ms per token, and 12.8 GB of KV.

**5. Verdict.** Average load is comfortable. Twice-average peak is **feasible on paper but tight**: prefill takes about half of effective GPU time, the 32 ms average TPOT leaves limited room for tails under a 50 ms p95 SLO, and there is no headroom for a lost GPU, a burst, or heavier outputs. TTFT should stay well under 2 s if prefill is scheduled promptly and chunked; an unchunked prefill or deep queue would break it. Treat this as a hypothesis for a load test, not a promise.

**Sensitivity.** With 1,000-token prompts and the same BF16 4xH100 assumptions, "500 users" behaves very differently as think time and output length change:

| Mean think time | Mean output | Peak arrival | Peak output demand | Prefill share | Decode batch (self-consistent) | Average TPOT | Peak KV at max context | Verdict |
|---|---|---|---|---|---|---|---|---|
| 60 s | 500 | 16.7 req/s | 8,333 tok/s | 147% | Not reachable | — | — | Prefill alone exceeds effective compute; queue grows, TTFT SLO breaks |
| **180 s** | **500** | **5.56 req/s** | **2,778 tok/s** | **49%** | **~90** | **~32 ms** | **~44 GB** | **Feasible, tight** |
| 300 s | 500 | 3.33 req/s | 1,667 tok/s | 30% | ~34 | ~20 ms | ~17 GB | Comfortable |
| 180 s | 2,000 | 5.56 req/s | 11,111 tok/s | 49% | >450 unconstrained; KV caps at ~142 | >43 ms at cap | ~140 GB at cap | KV-limited: at the cap, output is ~3,300 tok/s against 11,111 demand; queue grows |
| 300 s | 2,000 | 3.33 req/s | 6,667 tok/s | 30% | ~292 unconstrained; KV caps at ~142 | ~31 ms at cap | ~140 GB at cap | Still KV-limited at peak |
| 180 s (4,000-token prompt) | 500 | 5.56 req/s | 2,778 tok/s | 197% | Not reachable | — | — | Prefill-bound; long prompts and RAG contexts dominate |

**"500 users" is the least useful sizing number in that table.** Prompt tokens/s, output tokens/s, output-length distribution, and think time decide the result. At 180 s and 500-token outputs the risk is prefill compute and TPOT tails; at 2,000-token outputs it is KV capacity and KV-read bandwidth; at 60 s think time prefill dominates again. Levers — output caps, prompt compression, prefix caching, FP8 weights and KV, more GPUs, admission control — are sequenced in the [Optimization Playbook](ai-inference-optimization.md).

## Worked Example: 70B on 120 GB and Why It Is Still Slow

"120 GB of VRAM" is a budget, not a standard single-GPU SKU. Treat it as the memory for one model instance; whether that is one device or a slice of several changes bandwidth and interconnect. For the latency illustrations, assume one H100-class memory system at 3.35 TB/s (about 2.68 TB/s achieved); if your 120 GB spans multiple GPUs, substitute aggregate bandwidth and expect communication overhead.

| 70B precision | Weight bytes | Headroom after 10 GB reserve | Sequences at 1,500-token context | Sequences at 3,000-token context | Verdict |
|---|---|---|---|---|---|
| BF16 | 140 GB | -30 GB | — | — | Does not fit before KV or workspace |
| FP8 / INT8 | 70 GB | 40 GB | ~81 | ~41 | Fits; KV budget depends on reserve and metadata |
| INT4 | 35 GB | 75 GB | ~153 | ~76 | Fits with the most KV room; metadata and kernel support are caveats |

If a 70B model is *using* 120 GB it has already been quantized, sharded, or both; BF16 weights alone are 140 GB. Fitting is necessary but not sufficient. Why it can still be slow:

1. **Decode is bandwidth-bound at the batch you actually run.** On one H100-class device at 80% bandwidth, one FP8 stream has a 26.1 ms/token ceiling (about 38 tokens/s) just reading 70 GB of weights; INT4's 35 GB gives 13.1 ms (about 77 tokens/s). At batch 32 a step moves `70 GB + 32 x 0.4096 GB ≈ 83.1 GB`: 31.0 ms on that device, about 32 tokens/s per stream and ~1,030 tokens/s aggregate. The same FP8 model on 4xH100 at 10.72 TB/s moves 83.1 GB in 7.75 ms — around 129 tokens/s per stream and 4,130 tokens/s aggregate. "It fits" says nothing about tokens per second; **bandwidth x batch efficiency** does.
2. **Batch is capped by KV, not spare HBM.** FP8 at 120 GB leaves ~40 GB for KV: about 81 sequences at 1,500 tokens, only 41 at 3,000-token contexts. INT4 leaves ~75 GB: ~153 or ~76. Once full, the engine queues work, preempts or recomputes running sequences, or swaps KV to CPU — and swap turns PCIe bandwidth into a new bottleneck. Long outputs are punishing because KV grows while the sequence holds a slot.
3. **Quantization does not automatically mean faster kernels.** INT4 weight-only formats dequantize in the critical path; if the engine lacks optimized kernels for your format, or FP8/INT4 GEMMs fall back to slower paths, the bandwidth saving never reaches TPOT. Weight-only INT4 also does not speed up compute-bound prefill the way FP8 W8A8 can. Check accuracy and kernel coverage per model and GPU ([Kernel Engineering & Quantization](ai-inference-kernels-quantization.md)).
4. **Execution gaps and placement add time.** Eager-mode PyTorch, unfused attention, missing CUDA graphs, CPU-side scheduling or detokenization leave the GPU waiting between kernels. If the 120 GB spans GPUs over PCIe or a network, per-layer tensor-parallel all-reduces add latency; tensor parallelism is not a linear single-stream speedup, and a quantized copy on one GPU may beat a BF16 copy split across two for per-stream latency.
5. **Prefill and output length steal from decode.** Long prompts or RAG contexts raise TTFT and, unless chunked, interrupt decoding; at 8,000 tokens KV is 2.62 GB per sequence and attention is material. Output length multiplies everything: 2,000 generated tokens instead of 500 is four times the decode work at the same request count, including reasoning tokens billed as output.

Diagnose in this order: memory budget, achieved HBM bandwidth at the real batch, KV occupancy and preemption rate, TPOT versus batch, kernel coverage, and prefill/decode split. If FP8 fits with 40 GB spare but the service runs at batch 8, the problem is low batch concurrency and bandwidth efficiency, not quantization. The [Optimization Playbook](ai-inference-optimization.md) walks the interventions; [Observability & Profiling](ai-inference-observability-profiling.md) covers instrumentation.

## Latency, Throughput, Goodput, and Cost

Three questions get conflated under "performance". **Throughput** is tokens or requests completed per second regardless of SLO — you can always raise it by batching more and letting latency balloon. **Latency** is TTFT, TPOT/ITL, and end-to-end per request, ideally at p95/p99. **Goodput** is completed work that satisfies the SLO per unit time; if 90% of peak requests meet TTFT and TPOT targets, goodput is 90% of throughput, while the other 10% still cost GPU time and retries. **Cost** is allocated cost per request, per million tokens, or per successful task. Allocated cost spreads the whole fleet bill over actual work; marginal cost per extra token on an already-running batch can be near zero while the bill stays fixed.

`cost_per_request = allocated_dollars_per_hour / requests_per_hour`; `cost_per_million_output_tokens = allocated_dollars_per_hour / (output_tokens_per_hour / 1,000,000)`. Assume an illustrative **$3 per H100 GPU-hour**, so 4xH100 costs $12/hour. Cloud rates vary widely by provider, region, contract, and date; this is a stated assumption for the arithmetic, not a price quote. The table applies $12/hour to ledger L1's 500-user example and excludes storage, egress, gateway, observability, support, idle failover replicas, and failed-request overhead.

| Load scenario | Requests/hour | Output tokens/hour | Prompt tokens/hour | $/request | $/1M output tokens | $/1M prompt tokens | $/1M blended tokens |
|---|---|---|---|---|---|---|---|
| Peak (5.56 req/s; 500 in / 500 out) | 20,000 | 10.0M | 20.0M | $0.00060 | $1.20 | $0.60 | $0.40 |
| Average (2.78 req/s; 500 in / 500 out) | 10,000 | 5.0M | 10.0M | $0.00120 | $2.40 | $1.20 | $0.80 |
| Fleet only 40% utilized by paid traffic | 8,000 | 4.0M | 8.0M | $0.00150 | $3.00 | $1.50 | $1.00 |

Always-on 4xH100 at $12/hour is **$8,760 per month** (730 hours). At average traffic that buys 7.3M requests and 3.65B output tokens; idle capacity and low batch efficiency are folded into the per-token rate. The peak row is the best case: 20,000 requests/hour actually completing within SLO. If only 90% meet SLO, goodput is 18,000/hour and allocated cost per good request rises to `$12 / 18,000 = $0.000667`, about 11% higher; at 50% SLO attainment it doubles. For outcomes, `cost_per_successful_task = total_cost / successful_completions`: a 70% task success rate carries the cost of the 30% of attempts that fail, plus retries. Comparing a self-hosted blended token rate with an API's headline per-token price is misleading unless both become cost per successful outcome under the same quality and SLO bar.

## RAM, Compute, Network, and Storage

Token-price calculators are common, but a per-token bill omits much of what a self-hosted request consumes: host memory, CPU time, interconnect bandwidth, and storage. Each of those resources enters the cost model somewhere in a request's lifecycle:

| Resource | What consumes it | Illustrative napkin estimate | When it binds |
|---|---|---|---|
| **GPU HBM (VRAM)** | Weights, KV, activations, workspace, reserve | 70B: 140/70/35 GB weights (BF16/FP8/INT4); KV 0.32768 MB/token (BF16, example config) | Concurrency and batch limits; OOM under long contexts or prefill spikes |
| **Host RAM and CPU** | Checkpoint loading and sharding, CPU offload, tokenization/detokenization, scheduling, JSON/tool parsing, page cache | 70B BF16 checkpoint is 140 GB on disk; cold load is storage/host-RAM bound; tokenization cost rises with requests/s and payload size | Cold starts, autoscaling, KV swap/offload, high-RPS gateways; CPU gaps show as low GPU utilization |
| **Compute** | Prefill GEMMs and attention; decode GEMMs; TP/EP collectives | 140 GFLOP per token; 140 TFLOP per 1,000-token prefill; effective MFU far below peak (40% assumed for prefill) | Long prompts, high prompt-token rate, low-MFU kernels, communication overhead |
| **Network** | Client ingress/egress, streaming, TP/EP collectives, KV transfer, storage access | Client streaming is small (hundreds of tokens, a few KB); NVLink 900 GB/s on H100; KV transfer is large: 0.49152 GB per 1.5k-token request, ~2.7 GB/s at 5.56 req/s if every request is disaggregated (~5.5 GB/s at 3,000 tokens) | Multi-node TP/EP over slower links, P/D KV transfer over Ethernet, KV offload, cross-zone storage |
| **Storage** | Checkpoints and quantized copies per revision, container images, KV offload, logs/traces, eval data | 70B: 140 GB BF16, 70 GB FP8, 35 GB INT4 per copy; multiple revisions and LoRA adapters add up; traces can hold prompt/response content | Cold start and scale-out time, KV swap latency, retention/compliance, trace bills |

**Network rarely binds simple single-node chat, but becomes first-order for tensor parallelism over slow links, expert parallelism, KV offload, and prefill–decode disaggregation.** Storage and host RAM are not on the steady-state token path, yet they decide cold-start latency and therefore how aggressively you can autoscale ([Cluster & Fleet Engineering](ai-inference-cluster-fleet.md), [Distributed Inference & Parallelism](ai-inference-distributed.md)).

## Single Turn vs Multi Turn Agentic Economics

Agentic workloads make the single-turn calculation look optimistic, and five numbers explain most of the difference between a chat turn and a multi-turn agent: (1) **model calls per task**, including retries, verification calls, and sub-agents; (2) **prompt tokens per call and how they grow** — every call re-sends conversation and tool output; (3) **output tokens per call**, including reasoning tokens, which are generated and billed like output; (4) **tool and failure overhead** — round trips, malformed calls, retries, fallbacks; (5) **critical-path latency and success rate** — sequential calls add up, and completed tasks are what the user pays for.

Compare an illustrative single-turn chat (1,000 prompt + 500 output tokens) with a 10-call agent whose prompts are 2,000; 3,000; ...; 11,000 tokens (prior context grows by about 1,000 tokens per call) with 200 output tokens each: **65,000 prompt and 2,000 output tokens** in total.

| Metric | Single-turn chat | 10-call agent, no prefix reuse | 10-call agent, prefix-cached history |
|---|---|---|---|
| Model calls | 1 | 10 | 10 |
| Prompt tokens processed | 1,000 | 65,000 | 11,000 (2,000 first call + 1,000 new per later call) |
| Output tokens | 500 | 2,000 | 2,000 |
| Total tokens | 1,500 | 67,000 | 13,000 |
| Weight-FLOPs (2 x 70B x total tokens) | 0.21 PFLOP | 9.38 PFLOP | 1.82 PFLOP |
| Ratio to single-turn compute | 1x | ~45x | ~9x |
| KV for the final call (11,200 tokens at 0.32768 MB/token) | 0.49 GB | 3.67 GB | 3.67 GB |

Prefix caching is the dominant agentic lever: reusing KV for the repeated system prompt and prior conversation cuts new prefill tokens from 65,000 to 11,000 here and compute by about 5x — yet cached prefix tokens still occupy KV and are still read during decode. Without reuse, a 10-call agent is a **prefill-heavy** workload consuming roughly 45x the compute of a chat turn; with reuse it is still about 9x, dominated by the first long prompt and each new tool output. Output is only 4x here; agents that reason verbosely or run 30 rounds are far worse. At the average-load blended rate of $0.80 per million tokens, a rough allocated cost is about $0.0012 for the single turn and about $0.054 for the uncached agent's 67,000 tokens (roughly $0.01 after prefix reuse, before KV-read and tool costs) — order-of-magnitude only.

Cap steps and output per call; keep tool outputs compact and truncate or summarize history; enable prefix/radix caching with safe keys and tenant isolation; budget **cost per completed task** and track success rate alongside spend; route easy calls to a smaller model when evaluations allow. [AI Agents & Workflows](ai-agents-workflows.md) covers orchestration patterns.

## Failure Modes and Sanity Checks

| Mistake | Why it misleads | Fix |
|---|---|---|
| Treating 500 users as 500 simultaneous decodes | Over-provisions memory by an order of magnitude, or hides queueing | Convert users to arrival rate; apply Little's law; plan for peak and tails |
| Counting only output tokens in KV | Prompt tokens occupy KV too; long prompts dominate memory | `(prompt + output) x KV bytes/token x sequences` |
| Using peak FLOPs as achieved throughput | Ignores MFU, launch gaps, TP collectives, memory stalls | Use measured effective FLOPs and bandwidth; state them as assumptions |
| Comparing a memory roof with a compute ceiling | "It should do 7,000 tokens/s" ignores that decode is bandwidth-bound | Compute both roofs at the same precision and batch shape |
| Ignoring attention at long context | At 8k+ tokens attention FLOPs and KV reads are material; prefill grows quadratically | Use the KV and roofline tables; measure at your p95 context |
| Mixing GB/GiB, bits/bytes, TB/s and Tb/s | 10–20% errors compound; network specs are often bits/s | Write units at each step; convert once, explicitly |
| Quoting a price, benchmark, or speedup as permanent | Cloud rates, hardware, kernels, and engines change | Label assumptions and dates; re-verify official sources |
| Assuming "fits in VRAM" means fast, or sizing MoE on active parameters | Fitting only says weights are resident; MoE memory uses all resident weights | Measure tokens/s at target batch and TPOT; size memory on total parameters, FLOPs on active |
| Leaving out reserves and failure headroom | Production has fragmentation, prefill spikes, other processes, and N+1 replicas | Reserve ~10 GB/GPU; keep headroom for peak, failures, and a second tenant |

## Lab: Build Your Own Cost Calculator

Write a small calculator where every input is a named assumption. This illustrative snippet implements the formulas above with decimal GB and TB/s:

```python
# Illustrative napkin-math calculator. Assumptions in, estimates out.
def kv_bytes_per_token(layers, kv_heads, head_dim, kv_bytes=2):
    """Bytes of KV cache per token per sequence (standard MHA/GQA/MQA)."""
    return 2 * layers * kv_heads * head_dim * kv_bytes

def decode_step_ms(weight_gb, kv_gb_per_seq, batch, bandwidth_tb_s):
    """Bandwidth-only lower bound for one decode step. GB / (TB/s) = ms."""
    return (weight_gb + kv_gb_per_seq * batch) / bandwidth_tb_s

kv_tok = kv_bytes_per_token(80, 8, 128, 2)          # 327,680 bytes/token (BF16 KV)
kv_max_seq_gb = kv_tok * (1000 + 500) / 1e9         # 0.49152 GB at 1,500 tokens
kv_avg_seq_gb = kv_tok * 1250 / 1e9                 # 0.4096 GB at avg 1,250 tokens
kv_budget_gb = 320 - 140 - 4 * 10                   # 4xH100 BF16 weights, 10 GB/GPU reserve
print(kv_tok, round(kv_max_seq_gb, 5), round(kv_budget_gb, 1))   # 327680 0.49152 140.0
print(round(kv_budget_gb / kv_max_seq_gb, 1))                    # ~284.8 sequences at 1,500 tokens
print(round(decode_step_ms(140, 0.4096, 90, 10.72), 2))          # 16.49 ms for batch 90
```

Run it against your own model config and workload, then compare with a real load test. Refresh the loop: baseline, measure achieved bandwidth/MFU and batch, plug in, revise estimates, choose the next experiment ([Optimization Playbook](ai-inference-optimization.md)).

The cost calculator estimates; it does not generate traffic or expose queueing. The companion lab in `labs/ai/inference-load-test/` is a small deterministic load generator with a mixed-token sample trace, open-loop and closed-loop modes, expected-metric assertions, and a versioned synthetic sample output. Use it to see offered arrival rate versus concurrency and why a closed-loop run self-throttles near capacity; then build your own trace and SLO and compare with a real load test.

## Practice Questions

1. **8B model on a 24 GB GPU.** BF16, 32 layers, 8 KV heads, head dimension 128, BF16 KV. How many concurrent 4,096-token sequences fit after weights and a 3 GB reserve? What if KV is FP8?
   *Strong answer:* weights 16 GB; KV/token = `2 x 32 x 8 x 128 x 2 = 131,072 bytes` (128 KiB); 4,096 tokens = 0.5369 GB per sequence; 24 - 16 - 3 = 5 GB gives about **9 sequences**; FP8 KV halves bytes per token, about 18 sequences.
2. **Why doesn't 70B BF16 fit in 120 GB, and what would you check first if an FP8 copy fits but is slow?**
   *Strong answer:* 140 GB of weights before KV or workspace; a fitting copy is already quantized or sharded. Check achieved HBM bandwidth at the real batch, in-flight decode count, KV occupancy and preemptions, kernel coverage for the quant format, and the prefill/decode split — in that order.
3. **Users versus decodes.** 500 users each send one request every 90 seconds; average request time in the system is 12 seconds. Estimate average in-flight requests and explain why it is not 500.
   *Strong answer:* `lambda = 500 / 90 = 5.56 req/s`; `L = 5.56 x 12 ≈ 67` in-flight requests. Users spend time thinking and reading; concurrency is arrival rate times residence time.
4. **Roofline check.** H100 SXM dense BF16 peak is 989 TFLOPS and HBM bandwidth 3.35 TB/s. Is a BF16 70B decode at batch 32 compute- or memory-bound by the peak roofline? What changes at FP8?
   *Strong answer:* ridge ~295 FLOP/byte; at batch 32 the step moves about 4.78 GB per token for 140 GFLOP, about 29 FLOP/byte, so memory-bound. FP8 halves weight bytes and raises compute to 1,979 TFLOPS, but intensity stays far below the 591 FLOP/byte FP8 ridge; decode remains bandwidth-bound in theory.
5. **Cost per good token.** 4xH100 at an illustrative $2.50 per GPU-hour serve 15M output tokens per day at 92% goodput, with no prefix cache. What is cost per million good output tokens?
   *Strong answer:* $10/hour = $240/day; `$240 / (15M x 0.92) x 1M ≈ $17.39` per million good output tokens. At 60% SLO attainment it rises to about $26.67.

## Takeaways Checklist

- [ ] Convert every workload to **prompt tokens/s, output tokens/s, and arrival rate** before sizing hardware or users.
- [ ] Compute weights, KV (prompt + output), activations/workspace, and reserve; check the KV budget against in-flight sequences.
- [ ] Use `2 x L x H_kv x d_head x bytes` per token; verify `config.json` and note that MLA/linear-attention models differ.
- [ ] Treat `2 x N_active` FLOPs per token as an approximation; add attention and overheads where context is long.
- [ ] Use roofline to decide memory-bound versus compute-bound: batching raises intensity, but KV reads grow with every sequence.
- [ ] Apply Little's law to users, requests, and KV; 500 users is a population, not a decode count.
- [ ] State TTFT, TPOT, end-to-end, and goodput boundaries; cost the fleet per request, per million tokens, and per successful task.
- [ ] Include RAM, compute, network, and storage where they bind — especially cold starts, TP/P-D transfer, and KV offload.
- [ ] Cost single-turn and multi-turn agents separately; prefix caching cuts prefill but not KV footprint or decode reads.
- [ ] Label every price, hardware figure, and utilization assumption as illustrative and time-bounded; validate with a load test.

## Sources and Further Reading

Hardware specifications, prices, and software versions change; verify the current documentation before relying on specific figures or quoting them. The sources below are the primary references used for this chapter's specifications, formulas, and mechanisms.

1. **NVIDIA — H100 Tensor Core GPU** (H100 SXM: 80 GB HBM3, 3.35 TB/s, 989 TFLOPS dense BF16, 1,979 TFLOPS dense FP8, 900 GB/s NVLink, up to 700 W). <https://www.nvidia.com/en-us/data-center/h100/>
2. **NVIDIA — H200 Tensor Core GPU** (141 GB HBM3e, 4.8 TB/s, same Hopper compute class). <https://www.nvidia.com/en-us/data-center/h200/>
3. **NVIDIA — GB200 NVL72 specifications** (72 Blackwell GPUs: 13.4 TB HBM3e, 576 TB/s, 180 PFLOPS dense BF16; per-GPU figures are derived by division and approximate). <https://www.nvidia.com/en-us/data-center/gb200-nvl72/>
4. **NVIDIA — DGX B200** (1,440 GB HBM3e and 64 TB/s across 8 Blackwell GPUs; cross-check for per-GPU memory and bandwidth). <https://www.nvidia.com/en-us/data-center/dgx-b200/>
5. **Williams, Waterman, and Patterson — "Roofline: An Insightful Visual Performance Model for Multicore Architectures"**, *Communications of the ACM* 52(4), 2009. <https://doi.org/10.1145/1498765.1498785>
6. **Little — "A Proof for the Queuing Formula: L = λW"**, *Operations Research* 9(3), 1961. <https://doi.org/10.1287/opre.9.3.383>
7. **Kwon et al. — "Efficient Memory Management for Large Language Model Serving with PagedAttention"**, SOSP 2023 (vLLM; KV memory management and sharing). <https://arxiv.org/abs/2309.06180>
