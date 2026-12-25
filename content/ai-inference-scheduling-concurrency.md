# Scheduling, Batching & Concurrency — Filling the GPU Without Missing the SLO

An inference scheduler decides, token by token, who gets the GPU and who waits. It allocates three scarce resources — compute time, key–value (KV) memory, and latency budget — and its real output is not tokens per second but **goodput**: work that meets a service-level objective (SLO) per unit time. This chapter covers static versus continuous batching, chunked prefill, speculative decoding, prefill/decode mixing and disaggregation, priority and fairness, admission control, concurrency at three levels, and load balancing; [Inference Engine Surgery](ai-inference-engine-surgery.md) covers where these mechanisms live inside an engine.

**Prerequisites and next steps.** Read [Life of an LLM Call](ai-inference-life-of-a-call.md) for the request path and [Inference Engine Surgery](ai-inference-engine-surgery.md) for the scheduler's place inside an engine. [KV Cache Management](ai-inference-kv-cache.md), [Napkin Math](ai-inference-napkin-math.md), [Inference Gateways & Streaming](ai-inference-gateway-serving.md), and [Distributed Inference](ai-inference-distributed.md) supply the memory, capacity, routing, and parallelism background used here; the [overview](ai-inference-overview.md) maps the full chapter sequence.

Numbers throughout are illustrative and rest on stated assumptions; paper results are the authors' own and do not transfer automatically to other hardware or workloads. Engine flags, defaults, and router policies reflect published documentation as of 24 December 2026; verify them against the version you run.

## Table of Contents

1. [The Scheduler as a Resource Allocator](#the-scheduler-as-a-resource-allocator)
2. [Static vs Continuous Batching](#static-vs-continuous-batching)
3. [Chunked Prefill and the Iteration Budget](#chunked-prefill-and-the-iteration-budget)
4. [Worked Example with 64 Decodes and a Long Prompt](#worked-example-with-64-decodes-and-a-long-prompt)
5. [Speculative Decoding](#speculative-decoding)
6. [Mixing vs Disaggregating Prefill and Decode](#mixing-vs-disaggregating-prefill-and-decode)
7. [Priority Fairness Admission and Queueing](#priority-fairness-admission-and-queueing)
8. [Concurrency at Three Levels](#concurrency-at-three-levels)
9. [Load Balancing and KV Aware Routing](#load-balancing-and-kv-aware-routing)
10. [SLO Aware Scheduling and Goodput](#slo-aware-scheduling-and-goodput)
11. [Failure Modes and Anti-Patterns](#failure-modes-and-anti-patterns)
12. [Lab and Diagnostic Checklist](#lab-and-diagnostic-checklist)
13. [Practice Questions](#practice-questions)
14. [Optional Appendix: Speculative-Decoding Engine Support (snapshot checked 24 December 2026)](#optional-appendix-speculative-decoding-engine-support-snapshot-checked-24-december-2026)
15. [Sources and Further Reading](#sources-and-further-reading)

---

## The Scheduler as a Resource Allocator

Every iteration decides **which** requests run, **how many tokens** each contributes, and **what gives when a resource runs out**, under a token/compute budget, a pool of KV blocks, and per-request latency promises.

**Prefill is usually compute-bound; decode at small or moderate batch is usually memory-bandwidth-bound.** Prefill runs `T` prompt tokens in parallel, so one weight read serves `T` positions: about `2 × N × T` FLOPs plus attention work growing roughly with `T²`. High arithmetic intensity makes it tensor-core-bound, and it drives time to first token (TTFT). Decode runs one token per active sequence, rereading weights and each sequence's KV per step while doing one token of weight math per sequence; at small batch it is bandwidth-bound and drives time per output token (TPOT) and inter-token latency (ITL). Batching raises arithmetic intensity by sharing weight reads — but KV reads grow with `batch × context`.

**Illustrative roofline, 70B dense BF16 on 4×H100 SXM (decimal GB; 1 GB = 10⁹ B):** assumptions are 140 GB of BF16 weights read once per step (`70e9 × 2 B`), 320 KiB (327,680 B) of GQA KV per token per sequence (80 layers, 8 KV heads, head dimension 128, BF16; formula in [KV Cache Management](ai-inference-kv-cache.md)) read once per active sequence per step, `2 × 70e9 = 140 GFLOP` of weight math per token, ~13.4 TB/s aggregate nominal bandwidth (4 × 3.35 TB/s), and ~4 PFLOP/s dense BF16 peak (4 × 989 TFLOPS, about 3.96 PFLOP/s). That gives a nominal ridge near 295–300 FLOP/byte (`3.96 PFLOP/s ÷ 13.4 TB/s ≈ 295 FLOP/byte`, or ≈300 using the rounded ~4 PFLOP/s). Attention FLOPs, activations, collectives, and overhead are excluded. A 4,000-token prefill does `2 × 70e9 × 4,000 = 560 TFLOP` while reading weights once; even counting only 140 GB of weights gives `560 TFLOP ÷ 140 GB = 4,000 FLOP/byte`, far above the ridge — compute-bound.

For decode, the ledger is weights plus one context read per active sequence, with `B` active sequences at context `C`:

`bytes ≈ 140e9 B + B × C × 327,680 B`; `FLOPs ≈ B × 140e9 FLOP`; `intensity ≈ FLOPs ÷ bytes` FLOP/byte.

At `C = 4,000`, `B = 64`: `140 GB + 64 × 4,000 × 327,680 B ≈ 140 GB + 84 GB = 224 GB` for `64 × 140 GFLOP ≈ 9.0 TFLOP` → ~40 FLOP/byte, far below the ridge, so bandwidth-bound. At `C = 4,000`, `B = 97`: `140 GB + 97 × 4,000 × 327,680 B ≈ 140 GB + 127 GB = 267 GB` for `97 × 140 GFLOP ≈ 13.6 TFLOP` → **~51 FLOP/byte, not ~300**. More generally, each active 4,000-token sequence adds `4,000 × 327,680 B ≈ 1.31 GB` of KV read for at most 140 GFLOP of weight math, so even after the weight read is fully amortized across a huge batch the intensity approaches `140 GFLOP ÷ 1.31 GB ≈ 107 FLOP/byte`. **Under these assumptions this decode layout cannot reach the ~300 FLOP/byte ridge at 4,000-token contexts at any batch**; KV bandwidth binds (and KV capacity then limits batch).

At 1,000-token contexts the arithmetic differs: `B = 1,024` reads `140 GB + 1,024 × 1,000 × 327,680 B ≈ 140 GB + 336 GB = 476 GB` for `1,024 × 140 GFLOP ≈ 143 TFLOP`, giving ~301 FLOP/byte, at the ridge. That is arithmetic on the stated ideal assumptions, not a measured crossover. More batch helps until compute, KV traffic, or KV capacity binds, and that point moves with context length. Derivations: [Napkin Math](ai-inference-napkin-math.md), [Staff LLM Inference](ai-staff-llm-inference.md).

| Phase | Work per iteration | Usually bound by | Grows with | SLO it dominates |
|---|---|---|---|---|
| **Prefill** | `T` prompt tokens, parallel | Tensor-core compute for long prompts | `T`, `T²` attention, model size | TTFT |
| **Decode** | 1 token × `D` active sequences | HBM bandwidth at small or moderate `D`; compute at large `D` with short context | Weight read per step, KV bytes, `D`, context | TPOT and ITL |

## Static vs Continuous Batching

**Static batching** runs a fixed batch to completion: if one request generates 50 tokens and another 500, the short one's slot idles for 450 iterations, and new arrivals wait for the whole batch. **Continuous batching** (iteration-level scheduling) decides every iteration: finished sequences leave, waiting ones join, running ones contribute their next token. Orca introduced iteration-level scheduling and selective batching; its authors reported 36.9× throughput at the same latency over FasterTransformer on GPT-3 175B in their evaluation ([Orca, OSDI '22](https://www.usenix.org/conference/osdi22/presentation/yu)). Paged KV made admission and retirement practical without contiguous reservation, and engines such as vLLM V1 and SGLang now schedule at iteration granularity.

The schedule below assumes A, B, and C are already prefilled into a three-slot batch at iteration 1, and D arrives before iteration 2; prefills are omitted, though a real newly admitted request first consumes prompt tokens.

| Iteration | Static batch (3 slots) | Continuous batch |
|---|---|---|
| 1 | A, B, C | A, B, C |
| 2 | A, B, — (C slot idle) | A, B, D |
| 3 | A, —, — | A, D |
| 4 | A, —, — | A |
| 5 | D, —, — | — |
| 6 | D, —, — | — |

A (4 output tokens), B (2), and C (1) finish together; D (2) starts at iteration 5 under static batching and iteration 2 under continuous. Static batching still fits offline, homogeneous jobs — evaluation sweeps, batch scoring, data generation — where lengths are similar and turnaround matters less; for interactive mixed traffic it turns every length difference into idle GPU time. Continuous batching is not free: iterations mix prefill and decode work, new requests need KV blocks immediately, and larger batches raise per-stream latency — hence chunked prefill, admission control, and preemption policies.

## Chunked Prefill and the Iteration Budget

A long prompt is a large compute job. As one monolithic prefill in an iteration that also carries decodes, it makes every active stream wait for the whole chunk before its next token — a visible ITL spike. **Chunked prefill** spreads prompts across iterations, mixing compute-heavy prefill with bandwidth-heavy decode. Sarathi-Serve splits prefill into near-equal chunks and builds "stall-free" schedules that add new requests without stalling ongoing decodes; its authors reported 2.6× higher serving capacity for Mistral-7B on one A100 and 3.7× for Yi-34B on two A100s versus vLLM, and up to 5.6× with pipeline parallelism on Falcon-180B, under their own tail-latency constraints ([Sarathi-Serve](https://arxiv.org/abs/2403.02310)). Those are 2024 paper results on a specific setup, not a current benchmark.

The **iteration token budget** is the main knob. If an iteration processes `B` tokens, `D` running decodes consume `D` and pending prefills share `B − D`, chunked as needed. Larger `B` means fewer iterations, less scheduling overhead, and usually better TTFT and throughput — but longer iterations mean bigger inter-token gaps for decodes riding in them. Smaller `B` smooths ITL at the cost of more iterations, lower GPU efficiency on small chunks, and possibly worse TTFT. Chunked prefill does **not** reduce total prefill FLOPs or attention's `T²` term; it redistributes when that work runs and protects generating streams.

As of 24 December 2026, vLLM V1 enables chunked prefill by default "whenever possible": it schedules pending decodes first and fills leftover `max_num_batched_tokens` with prefills. Its tuning documentation notes that smaller budgets (such as 2,048) improve ITL, larger budgets improve TTFT, and values above 8,192 are suggested for throughput on smaller models and large GPUs; with chunking disabled, the budget must cover the maximum model length ([vLLM Optimization and Tuning](https://docs.vllm.ai/en/latest/configuration/optimization/)). SGLang's server-argument reference exposes `--chunked-prefill-size` (`-1` disables chunking) and `--enable-mixed-chunk` to mix prefill and decode in a batch when chunking is active. The scheduler's real trade: **TTFT for the new prompt, ITL for running streams, and GPU efficiency for the fleet.**

## Worked Example with 64 Decodes and a Long Prompt

An illustrative, simplified cost model — not a measurement. Assumptions:

- **Hardware and model:** one replica of four H100 SXM GPUs (TP=4), 70B dense BF16 GQA (80 layers, 8 KV heads, head dimension 128). Weights are 140 GB (35 GB per GPU); KV is 320 KiB per token, so a 4,000-token context is 1.22 GiB per sequence. Aggregate bandwidth is 13.4 TB/s; assume 70% achievable (9.38 TB/s) and 50% of the 4 PFLOP/s peak (2 PFLOP/s → 70 µs per scheduled token at 140 GFLOP/token).
- **Step-time model:** `t_step ≈ max(bytes ÷ 9.38 TB/s, tokens × 70 µs)`, with `bytes ≈ 140 GB weights + D × C × 320 KiB` for `D` decodes at context `C`, plus small prefill KV writes. This ignores TP communication, kernel inefficiency, attention's quadratic term, and launch overhead; results are directional.
- **Workload:** 64 decode streams at 4,000-token contexts, and a new 4,000-token prompt. The KV pool is 160 GiB: decodes occupy `64 × 1.22 GiB ≈ 78 GiB`, the prompt holds 1.22 GiB, and reserving 1,024 output tokens adds ~0.31 GiB — about 80 GiB, so admission succeeds. At 8,000-token contexts those 64 streams would occupy ~156 GiB, nearly the whole pool: long contexts make KV capacity, not token budget, the binding constraint.

**Decode-only baseline.** With `D=64`, a step moves `140 GB + 64 × 1.31 GB ≈ 224 GB` at 9.38 TB/s, about **23.9 ms**, while compute is only `64 × 70 µs ≈ 4.5 ms`. TPOT is ~24 ms (about 42 tokens/s per stream) despite using only 64 of the 2,048 token budget: the batch is bandwidth-bound, not budget-bound.

**Mixed steps by budget.** Decodes take 64 tokens first; prefills receive `B − 64` tokens per iteration, chunked. Each mixed step is compute-limited at `B × 70 µs` until the final partial chunk, which is memory-limited at 23.9 ms.

| Token budget `B` | Prefill tokens per mixed step | Iterations to prefill 4,000 tokens | Prefill completion (TTFT from admission) | ITL gap for running chats | Per-stream rate during prefill |
|---|---|---|---|---|---|
| 512 | 448 | 9: eight full steps + 416-token tail | ~320 ms (`8 × 35.8 + 33.6 ms`) | **35.8 ms** | ~28 tokens/s |
| 1,024 | 960 | 5: four full steps + 160-token tail | ~311 ms (`4 × 71.7 + 23.9 ms`) | **71.7 ms** | ~14 tokens/s |
| 2,048 | 1,984 | 3: two full steps + 32-token tail | ~311 ms (`2 × 143.4 + 23.9 ms`) | **143.4 ms** | ~7 tokens/s |

**Reading the table.** In this single-prompt scenario TTFT is nearly flat (~311–320 ms), because total prefill work is roughly invariant and smaller budgets just run more iterations alongside slightly more decode tokens. The decisive difference is **tail ITL**: against a 50 ms chat TPOT target only budget 512 passes; at 100 ms both 512 and 1,024 pass; at 2,048 even 100 ms fails for three consecutive gaps. If the TTFT target were 300 ms, all three would miss, and the fix would be more prefill compute or a separate prefill pool — not a scheduler tweak. The model also ignores the efficiency gains larger batches usually bring; with many prompts contending, larger budgets often improve throughput and TTFT enough to justify a higher ITL target or separate pool. **Budget size sets the trade between tail ITL and prefill efficiency; the SLO decides which side wins.**

## Speculative Decoding

### Draft Verify and Accept

Speculative decoding trades cheap computation for fewer expensive sequential target steps. A **draft** proposes `γ` candidate tokens ahead; the **target** scores them in one forward pass; an **acceptance rule** keeps the longest prefix consistent with the target distribution and discards the rest, guaranteeing at least one token per round. With correct rejection sampling and residual correction, outputs match the target distribution; greedy decoding is exact. Leviathan et al. introduced draft-model speculative decoding ([arXiv:2211.17192](https://arxiv.org/abs/2211.17192)); Chen et al. developed the rejection-sampling view called speculative sampling ([arXiv:2302.01318](https://arxiv.org/abs/2302.01318)). Draft and target need compatible tokenizers; a mismatch destroys acceptance.

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant D as Draft model
    participant T as Target model
    S->>D: propose gamma tokens autoregressively
    D-->>S: draft tokens with probabilities
    S->>T: one forward pass over the draft tokens
    T-->>S: target distributions at each position
    S->>S: accept longest valid prefix and correct on first rejection
    S-->>D: commit accepted tokens and continue from accepted state
```

The win: target weights are read once while evaluating `γ+1` positions. Bandwidth-bound, that costs about one decode step and can return several tokens; compute-bound, the extra positions cost proportionally more, and the trick works against you.

### Acceptance Math and When It Pays

Model the draft as `γ` proposals accepted independently with probability `α` (a simplification — real acceptance is context-dependent). At least `k` drafts survive with probability `α^k`, and the target emits one extra token after the last accepted position, so expected tokens per verification round are `E = 1 + α + … + α^γ = (1 − α^(γ+1)) / (1 − α)`. For a **memory-bound target**, verifying `γ+1` positions costs about one target step `T_t` because weights are read once; with draft-token cost `c × T_t`, `Speedup ≈ E / (1 + γc)`. For a **compute-bound target**, verification costs about `γ+1` token-computations, so `Speedup ≈ E / ((γ+1) + γc)` — typically below 1. Break-even acceptance rises with `γ`.

```python
def spec_speedup(alpha, gamma, draft_cost_ratio):
    """Memory-bound target: expected accepted tokens per round divided by round cost."""
    expected = (1 - alpha ** (gamma + 1)) / (1 - alpha)
    return expected / (1 + gamma * draft_cost_ratio)

for g in (1, 2, 4, 8):
    print(g, round(spec_speedup(0.8, g, 1 / 16), 2))
# 1 1.69 / 2 2.17 / 4 2.69 / 8 2.89
```

**Illustrative numbers.** Take 8 decodes on the 70B replica (D=8, 4,000-token contexts): the baseline step moves `140 GB + 8 × 1.31 GB ≈ 150.5 GB`, about **16.0 ms** at 9.38 TB/s, while compute is under 1 ms. Assume a verification pass of `γ+1` tokens costs ~16.5 ms and a small 1.5B BF16 draft costs ~1 ms per draft token, so `c ≈ 1/16 = 0.0625`:

| Acceptance `α` | γ=1 | γ=2 | γ=4 | γ=8 |
|---|---|---|---|---|
| 0.3 | 1.22× | 1.24× | 1.14× | **0.95×** |
| 0.5 | 1.41× | 1.56× | 1.55× | 1.33× |
| 0.6 | 1.51× | 1.74× | 1.84× | 1.65× |
| 0.8 | 1.69× | 2.17× | **2.69×** | 2.89× |

At `α=0.8, γ=4`, a round costs `16.5 + 4 ≈ 20.5 ms` and yields `E ≈ 3.36` tokens: ~6.1 ms per token versus 16 ms baseline, a 2.6× TPOT improvement. At `α=0.3, γ=8`, a round yields only ~1.43 tokens for ~24.5 ms — slower than baseline. Break-even acceptance is about 6% for γ=1, 11% for γ=2, 20% for γ=4, and 33% for γ=8 here. Compute-bound, `α=0.8, γ=4` gives `3.36 ÷ 5.25 ≈ 0.64×`: verification multiplies target compute. In practice acceptance is context-dependent (EAGLE-2 built dynamic trees around that), verification grows costlier with `γ`, the target may be partly compute-bound even at modest batch, and draft weights and KV compete with target KV. Use the formula as a sanity check, then measure acceptance length per route.

### Draft Heads and Trees

A proposer can offer a **tree** of candidate continuations verified together with tree attention masks: more branches raise the chance of one long accepted path, at the cost of more verification tokens, draft memory, and tuning (`top-k`, tree depth, draft-token count).

- **Medusa** adds decoding heads that predict several future positions in parallel from the backbone's hidden states, then uses tree-based attention to build and verify multiple continuations in one step; Medusa-1 fine-tunes heads on a frozen backbone, Medusa-2 fine-tunes jointly with capability-preserving recipes ([Medusa](https://arxiv.org/abs/2401.10774)).
- **EAGLE** drafts at the feature level (second-to-top-layer features), advancing a token sequence by one time step to reduce uncertainty ([EAGLE](https://arxiv.org/abs/2401.15077)); its authors reported 2.7–3.5× latency speedup and roughly doubled throughput for LLaMA2-Chat 70B.
- **EAGLE-2** adds context-aware dynamic draft trees using draft confidence; authors report 3.05×–4.26× speedup, 20–40% over EAGLE-1, with the target distribution unchanged ([EAGLE-2](https://arxiv.org/abs/2406.16858)).
- **EAGLE-3** switches to direct token prediction and fuses multi-layer features via a training-time test; authors report up to 6.5× speedup, ~1.4× over EAGLE-2, and 1.38× throughput at batch size 64 in SGLang ([EAGLE-3](https://arxiv.org/abs/2503.01840)). Even strong drafters can keep some benefit at moderate batch; gains are workload-, model-, and hardware-specific.

Lightweight **n-gram or suffix** drafting needs no extra model and can help copy-heavy work such as code editing or RAG quoting; vLLM calls these modest speedups that add no workload at peak traffic. A point-in-time inventory of which engine supports which speculation method is in the [optional appendix](#optional-appendix-speculative-decoding-engine-support-snapshot-checked-24-december-2026) below; verify feature names against the release you run ([Inference Engine Surgery](ai-inference-engine-surgery.md)).

### Prefill vs Decode and Guardrails

Speculative decoding accelerates **decode only**; it does not shorten prefill, TTFT, or queueing, and a draft can add latency or memory pressure around prefill. It favors memory-bound decode at low-to-medium queries per second (QPS) with high acceptance and a cheap drafter — code completion, structured or repetitive output, summarization, in-domain traffic. It erodes in compute-saturated batches, at low acceptance (open-ended creative, out-of-distribution, multilingual), with draft lengths beyond the predictable horizon, or when draft weights and KV crowd out target KV; vLLM scopes it to "medium-to-low QPS, memory-bound workloads." Guardrails: measure accepted tokens per round and acceptance per route and batch regime; compare TPOT p50/p95, throughput, and goodput against target-only at production concurrency; watch draft memory and KV headroom; pin tokenizer, template, precision, and versions; prefer adaptive or dynamic speculation when available; canary with target-only fallback. Links: [Observability & Profiling](ai-inference-observability-profiling.md), [Optimization Playbook](ai-inference-optimization.md).

## Mixing vs Disaggregating Prefill and Decode

**Unified (mixed) serving** keeps both phases on the same replicas: no KV transfer, high utilization, and — with chunked prefill plus a tuned budget — acceptable ITL for many services. Its weakness is tail behavior: bursts of long prompts still lengthen decode steps, and the right chunk size is workload-dependent. vLLM's disaggregated-prefill docs say chunked prefill with a proper chunk size can control tail ITL too, but choosing that value is hard in practice, whereas separating phases is more reliable — and they state disaggregated prefill "does not improve throughput" by itself.

**Prefill/decode disaggregation** gives each phase its own workers and parallelism: prefill might use more tensor parallelism to cut TTFT, decode sized for KV capacity and bandwidth to hold TPOT. DistServe separates the phases onto different GPUs to remove interference, co-optimizes resource allocation and parallelism for each under TTFT/TPOT requirements, and places phases by cluster bandwidth; its authors report 7.4× more requests or 12.6× tighter SLOs than state-of-the-art systems while within latency constraints for over 90% of requests ([DistServe](https://arxiv.org/abs/2401.09670)). Splitwise places compute-intensive prompt computation and memory-intensive token generation on differently provisioned machines and transfers state over fast interconnects; its authors report 1.4× throughput at 20% lower cost, or 2.35× throughput at the same cost and power ([Splitwise](https://arxiv.org/abs/2311.18677)).

**The bill arrives as KV transfer.** A 4,000-token prompt at 320 KiB per token is 1.31 GB of KV that must reach the decode worker before or while decoding starts: at an illustrative 50 GB/s effective interconnect that is ~26 ms, at 100 GB/s ~13 ms — comparable to a decode step, and linear in prompt length. Unoverlapped, it lands on TTFT; if decode reserves destination KV too early, long prefills hold slots while decode waits (SGLang documents a `prefill_complete` decode-allocation policy for this). Pool sizing is coupled: prefill outrunning decode fills decode KV and queues work between pools; idle decode leaves prefill workers underused. SGLang documents PD disaggregation with Mooncake, NIXL, Mori, or Ascend transport, naming prefill interruption and data-parallel-attention imbalance as the problems ([SGLang PD docs](https://docs.sglang.ai/advanced_features/pd_disaggregation.html)); vLLM labels disaggregated prefilling experimental, with NIXL, Mooncake, LMCache, and offloading connectors.

| Approach | Optimizes | Main cost or risk | Best fit |
|---|---|---|---|
| Static batching | Simplicity, offline throughput | Idle slots, head-of-line waiting | Homogeneous offline jobs |
| Unified continuous + chunked prefill | Utilization, general online serving | Tail ITL under long prompts; budget tuning | Most interactive services |
| Unified + priority or class isolation | Protects an important class | Policy complexity; possible starvation | Mixed SLAs on one fleet |
| Prefill/decode disaggregation | Independent TTFT/TPOT control, isolation | KV transfer latency and bandwidth, pool imbalance, more failure modes | Long prompts plus strict TPOT at scale |
| Speculative decoding | Lower TPOT in memory-bound decode | Extra compute, memory, version coupling | Low-to-medium QPS interactive decode |

## Priority Fairness Admission and Queueing

Queueing follows Little's Law, `L = λ × W`: in-flight requests equal arrival rate times time in system. As utilization nears capacity, wait grows nonlinearly and bursts become long tails. Service time is roughly prefill plus `output_tokens × TPOT`; because output lengths are heavy-tailed and unknown at admission, reserve or cap rather than assume the mean. **Admission control** estimates work — prompt tokens, output budget, KV blocks, expected duration — and admits only if KV and scheduling capacity exist; otherwise queue with a bound, route to a batch tier, or reject early (429/503 with a retry hint, owned by the [gateway](ai-inference-gateway-serving.md)). Capping `max_tokens` or reasoning budgets shrinks reservation and worst-case duration. Shed early rather than admit work that times out or triggers preemption storms; bound queue length in tokens and age, not just requests.

- **FCFS.** vLLM's default and SGLang's documented default as of 24 December 2026: simple and starvation-free for equal-cost requests, but a long prompt at the head delays short ones and large requests get disproportionate share.
- **Priority.** As of 24 December 2026, vLLM runs smaller integer values first, breaks ties by arrival, and preempts the largest `(priority, arrival_time)` when KV runs out. SGLang's `--enable-priority-scheduling` runs higher integer values first by default, `--schedule-low-priority-values-first` reverses direction, a threshold gates priority preemption, and KV-full retraction is `length` or `priority`. Priority isolates important work; it is not fairness — without aging, quotas, or reserved capacity, low tiers starve.
- **Fair-share by work.** Weighting by tokens rather than requests reflects real cost. The Virtual Token Counter (VTC) defines fairness over input plus output tokens, proves a 2× tight upper bound on the service difference between two backlogged clients, and remains work-conserving ([VTC](https://arxiv.org/abs/2401.00588)). Weighted fair queueing or deficit-round-robin variants give the intuition.
- **Shortest-prefill-first, HRRN, aging, cache-aware orderings.** They reduce average wait or raise cache hits but need aging against starvation; SGLang's policy list and aging knobs illustrate the tradeoffs.

**Preemption** is the backstop when admission guesses wrong. vLLM V1 defaults to recompute: free the victim's blocks, reset progress, requeue, and recompute later (a prefix cache or KV connector may restore part); frequent preemption means repeated wasted prefill. SGLang retracts short-output/long-input requests (`length`) or lower-priority ones (`priority`). Watch preemption counts and KV high-water marks. **KV-aware and token-budget scheduling** binds it together: the token budget shapes each iteration; the KV pool decides how many sequences live and how long contexts grow. Reserve KV including expected output or a hard cap, prefer requests with cached prefixes (fewer prefill tokens), and avoid admitting work that cannot finish before its deadline ([KV Cache Management](ai-inference-kv-cache.md), [Inference Engine Surgery](ai-inference-engine-surgery.md)).

## Concurrency at Three Levels

Concurrency is not one number. "500 concurrent users" is a workload with think time and output lengths, not 500 simultaneous decode streams.

The shared method for turning users into offered load—open-loop versus closed-loop arrival generation and percentile aggregation—is in [Observability & Profiling](ai-inference-observability-profiling.md) ("Load Testing Without Lying to Yourself"); this section keeps the scheduler-specific reminder.

Two worked workload rows recur in this book: [Production System Design Case 1](ai-inference-system-design.md) uses 30 s think time (≈16.7 req/s from 500 users), while [Napkin Math](ai-inference-napkin-math.md) ledger L1 uses 180 s (≈2.78 req/s); same "500 users", very different offered load.

- **Request level.** What matters is active requests and remaining output tokens. With 500 users and an illustrative 30 s think time, arrivals are about `500 / 30 ≈ 16.7` per second. If each request spends ~12 s in the system (roughly 500 output tokens at 24 ms TPOT plus TTFT), Little's Law puts about `16.7 × 12 ≈ 200` requests in flight on average before queueing. A single 4×H100 replica that could hold ~64 streams on KV and bandwidth alone is still undersized because prefill compute binds first at this mix: [Production System Design Case 1](ai-inference-system-design.md) puts the average workload at ≈156% of four H100s' effective prefill compute (≈44–72 sequences decoding at once under the SLO-credible ceiling) and needs about three TP=4 replicas; the 2× burst is worse. Levers: output caps, replicas, shorter contexts, prefix reuse, stream caps, or queueing. Full estimates: [Napkin Math](ai-inference-napkin-math.md) ledger L1 (180 s think) and [Production System Design Case 1](ai-inference-system-design.md) (30 s think).
- **Model level.** Replicas (data parallelism) multiply independent schedulers; per-model queues and model routing separate SLO classes; LoRA adapters share a base model but complicate batching and cache keys; model version and precision must match within a batch. Concurrency here means how many engine instances serve a model and how requests are routed among them.
- **Hardware level.** Within one replica, concurrency is bounded by KV capacity in HBM, decode bandwidth, prefill compute, kernel efficiency, and CPU-side launch, tokenization, and detokenization. Tensor, pipeline, and expert parallelism change which resources are local and add communication; CUDA graphs and fused kernels change per-step overhead. More streams than KV supports causes preemption; more streams than bandwidth supports shows up as TPOT growth. Links: [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [Distributed Inference](ai-inference-distributed.md).

| Level | Concurrency means | Bound by | Main levers | Typical failure |
|---|---|---|---|---|
| Request | Active requests and output tokens | Demand, SLO, output length | Admission, output caps, batching, replicas | Unbounded queue, timeouts |
| Model | Engine replicas and routes | Placement, weights, adapters, routing | Replicas, per-model pools, routing policy | Hot replica, skew, idle capacity |
| Hardware | Sequences per replica and GPU | KV capacity, HBM bandwidth, compute, interconnect | KV budget, TP/PP/EP, batch, kernels | Preemption thrash, TPOT inflation |

## Load Balancing and KV Aware Routing

Routing by GPU utilization is a weak default: a GPU can look busy while a long queue waits, or idle while blocked on memory or communication. Modern routers use a **load vector** of engine-reported signals. As of 24 December 2026, SGLang's `sgl-router` README describes `power_of_two` as the default on its current routing path — sample two engines and pick the less loaded: unified and prefill engines compare estimated prefill queue time, waiting uncached tokens, waiting requests, running requests, then in-flight requests; decode engines compare waiting and running requests, then KV usage. It also documents `cache_aware` (prefer the engine holding the longest cached prefix, subject to a minimum matched-token threshold and optional match ratio, for plain and prefill groups) and `session_aware` (same session header to the same engine). Both fall back to `power_of_two` when the preferred engine is unavailable or refuses admission; default `prefer` affinity takes an admitted preferred engine, while `balanced` switches only when the preferred engine's load exceeds an alternative by configured factors ([sgl-router README](https://github.com/sgl-project/sglang/blob/main/sgl-router/README.md)).

The tension: **cache-aware routing raises prefix-cache hit rates and cuts prefill work, but can hotspot one replica** when many requests share a popular prefix; load-aware routing spreads load but scatters prefixes and loses reuse. Mitigate with a minimum matched-token benefit before overriding load, load-aware fallback when the preferred replica is saturated, replicated or sharded hot prefixes, session affinity only where continuity matters, and monitoring queue depth and hit rate together. Never route a long prefill to a decode-only worker, and route both phases for P/D. Llumnix goes further, migrating requests and their in-memory KV state across instances to improve load balancing, isolation, and priority/SLO differentiation; its authors report order-of-magnitude tail-latency gains, up to 1.5× faster high-priority requests, and up to 36% cost savings at similar tails ([Llumnix](https://arxiv.org/abs/2406.03243)) — at the price of live KV migration bandwidth and systems complexity. Pace autoscaling on queue wait, KV occupancy, and token arrival versus service rate per pool, not raw GPU utilization; treat client retries as extra load. Links: [Gateways & Streaming](ai-inference-gateway-serving.md), [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md).

## SLO Aware Scheduling and Goodput

SLOs turn scheduling into an optimization with a testable answer. Define them per class with explicit boundaries: for interactive chat, TTFT from request acceptance to first visible token and TPOT or p95/p99 ITL after it; for batch work, completion deadline or cost per job. End-to-end latency follows the [Life of an LLM Call](ai-inference-life-of-a-call.md) identity, `end_to_end ≈ TTFT + (output_tokens − 1) × TPOT + tail`: TTFT (client arrival to first visible token) already includes ingress, gateway, tokenization, queue wait, prefill and any P/D KV transfer, plus first-token sampling, detokenization, buffering, and delivery; `tail` covers the finish chunk, usage/finalization, and final network delivery. Do not add queue wait or prefill again when TTFT starts at arrival; name the timer boundary (client arrival vs engine admission) before comparing numbers. **Goodput** counts only completed work that meets the SLO per unit time; fast requests that miss their latency target are waste, and throughput can rise while goodput falls.

Return to the worked example: chat streams have a 50 ms TPOT SLO and the 4,000-token prompt has a 500 ms TTFT SLO. With a 2,048-token budget the prompt finishes in ~311 ms (passes TTFT), but running chats see three consecutive 143 ms gaps (fail TPOT). The 512-token budget finishes in ~320 ms and keeps chat gaps at 35.8 ms (both pass in this model). If the chat SLO were 100 ms, both 512 and 1,024 would pass; if the TTFT SLO were 300 ms, none would, and the answer would be more prefill compute or disaggregation. Averages hide this: over a 300-token response, three 143 ms gaps add roughly `(143 − 24) × 3 / 300 ≈ 1.2 ms` to average TPOT, so mean TPOT (~25 ms) looks fine while p95/p99 ITL and the SLO fail. Track tails per class, not fleet averages.

| Objective | Primary levers | Secondary levers | What to watch |
|---|---|---|---|
| TTFT | Prefill compute and chunk size, queue priority, prefix caching, P/D pools | Budget, scheduling policy | Long-prompt queue wait, tail prefill chunks |
| TPOT / ITL | Decode batch and budget, chunk cap, mixed versus separate pools, speculation | KV caching and bandwidth, kernels | p95/p99 gaps, preemptions, prefill mixing |
| Throughput and cost | Larger budgets and batches, prefix reuse, quantization, pool utilization | P/D right-sizing, autoscaling | SLO misses hidden by tokens/s |
| Fairness | Token-based accounting, quotas, aging, reserved pools | Class isolation | Starvation, priority inversion |

Class-based scheduling is how these objectives coexist. Interactive requests get tight TTFT and TPOT targets, priority or reserved capacity, and protection from long prefills; batch or agentic jobs tolerate higher latency, run with larger prefill chunks or on a separate pool, and consume spare capacity. Admission should test whether a request can plausibly meet its SLO: if projected wait plus service already exceeds the deadline, reject or route it elsewhere rather than letting it consume a slot and miss. Autoscaling follows the same logic — scale decode capacity on active streams, TPOT, and KV occupancy; prefill capacity on queued prompt tokens and TTFT; treat preemptions as a leading indicator.

## Failure Modes and Anti-Patterns

| Failure mode | Mechanism | Mitigation |
|---|---|---|
| **Unbounded queue and optimistic admission** | Requests admitted until KV exhausts; preemption and recompute thrash; p99 collapses | Reserve KV for prompt plus output budget; bound queue by tokens and age; shed early with 429/503; tune batch limits |
| **Long-prompt head-of-line blocking** | Static batches, monolithic prefills, or huge budgets let one prompt stall every decode stream | Chunked prefill, smaller budgets or chunk caps, priority or a separate pool for long documents |
| **Speculation at the wrong operating point** | Verifying `γ+1` positions on a compute-saturated batch, or low acceptance, turns speedup negative | Measure acceptance and TPOT by batch regime; adaptive or dynamic speculation; disable above a batch or QPS threshold |
| **Starvation and priority inversion** | Strict priority or shortest-first ordering lets some classes delay others indefinitely; preemption repeats on the same victims | Aging, quotas, reserved capacity, preemption thresholds, fair-share token accounting |
| **P/D pool imbalance** | Decode KV fills while prefill waits, or prefill outruns decode; transfer bandwidth saturates | Size pools from arrival and service rates; overlap transfer; admission between phases; monitor both queues |
| **Cache-aware hotspotting** | Prefix affinity routes every request sharing a popular prompt to one replica | Minimum match threshold, load-aware fallback, replicated prefixes, session affinity only where needed |
| **Retry amplification and bad load signals** | Clients retry slow requests; routers chase GPU utilization instead of queue and KV pressure | Retry budgets and backoff in the gateway; load vectors with queue time, waiting tokens, running/waiting, KV usage |
| **Measuring the wrong thing** | Closed-loop benchmarks hide queueing; average TPOT hides 140 ms gaps; tokens/s ignores SLO misses | Open-loop or realistic concurrency tests; per-class p50/p95/p99; goodput; preemption and KV metrics |

## Lab and Diagnostic Checklist

**Lab: budget, speculation, and routing.** (1) Reproduce the worked example in a spreadsheet or short simulation: vary the budget from 256 to 4,096 with 64 decodes at 4,000 tokens and one 4,000-token prompt; plot TTFT and maximum ITL versus budget and mark where your SLO flips. (2) On a real vLLM or SGLang deployment, send a mixed trace (for example 70% short chats, 30% long prompts) and sweep `max_num_batched_tokens` on vLLM or `--chunked-prefill-size` and `--enable-mixed-chunk` on SGLang; record p50/p95/p99 TTFT and ITL, preemptions, and KV high-water mark. (3) Compare target-only with an available speculative method at batch sizes 1, 8, 32, and 64; log accepted tokens per round and compare measured TPOT with the formula. (4) With two replicas and repeated-prefix traffic, compare round-robin or `power_of_two` routing against `cache_aware`; measure hit rate, TTFT, and load skew. (5) Overload the queue with and without admission limits; compare goodput, 503 rate, and p99. Use `vllm bench` or SGLang's scripts under `python/sglang/benchmark/`; tooling details in [Observability & Profiling](ai-inference-observability-profiling.md).

- [ ] I can explain why prefill is compute-bound and small-batch decode is bandwidth-bound using bytes and FLOPs, and when batching crosses the ridge.
- [ ] I can contrast static and continuous batching and show where continuous admission reduces waiting.
- [ ] I can explain why chunked prefill protects ITL and what it costs in TTFT or overhead.
- [ ] I can compute expected accepted tokens and speedup for given acceptance, draft length, and draft cost, and explain where the formula breaks.
- [ ] I can state the priority direction and preemption default for vLLM and SGLang at a pinned version.
- [ ] I can size a KV transfer for a prompt and say whether it fits under TTFT.
- [ ] I can use Little's Law to turn users and think time into in-flight requests and compare with stream capacity.
- [ ] I can name load signals beyond GPU utilization and the hotspot risk of cache-aware routing.
- [ ] I can map a TTFT/TPOT SLO pair to levers and compute goodput from load-test data.

## Practice Questions

**1. Protect TPOT from long documents.** Ninety percent of traffic is short chat with a 50 ms TPOT target; ten percent is 100K-token analysis where TTFT matters less. Keep long prompts from destroying chat TPOT without stranding capacity. *Strong answer:* chunked prefill with a budget or chunk cap sized to 50 ms; prefix caching for repeated document headers; a separate priority class or reserved capacity; optionally a disaggregated prefill pool; admission and output caps; measure per-class p95 ITL and document-tier TTFT, and verify the 10% still gets useful throughput.

**2. Output length is unknown and the KV pool is 95% full.** State your admission and preemption policy and the user-visible behavior. *Strong answer:* reject or queue new requests by KV reservation for prompt plus a capped output budget; shed early with 429/503 and a retry hint; cap `max_tokens` or reasoning budget; preempt lowest-priority or long-input victims with recompute; consider a batch tier or another replica; monitor preemptions and p99; communicate degradation instead of timing out silently.

**3. The speculation paradox.** Speculative decoding measures 2.5× faster decode at batch 1 but 0.9× baseline at production batch 32. Explain and fix. *Strong answer:* at batch 1 the target is bandwidth-bound, so one weight read verifies several candidates; at batch 32 it is closer to compute-bound and verifying `γ+1` positions multiplies compute, so speedup follows `E / ((γ+1) + γc)`. Acceptance may also fall; draft KV competes with target KV. Measure acceptance and TPOT across batch regimes, use adaptive or dynamic speculation or disable above a threshold, route it to low-QPS interactive traffic, and benchmark target-only at production batch.

**4. Cache-aware routing raises prefix hits but worsens p99.** Hit rate improves from 20% to 60%, yet p99 TTFT gets worse. Diagnose and fix. *Strong answer:* popular prefixes send traffic to whichever replica holds them, creating queue hotspots while others idle. Check per-replica queue depth, running/waiting, KV pressure, and hit rate; require a minimum matched-token benefit before overriding load; use load-aware fallback or `balanced` affinity; replicate hot prefixes or shard by prefix; confirm session affinity is not pinning conversations to a saturated worker.

## Optional Appendix: Speculative-Decoding Engine Support (snapshot checked 24 December 2026)

**Optional reading.** Engine feature lists move quickly. The mechanisms, acceptance math, and guardrails above are durable; this list is only a point-in-time snapshot. As of **24 December 2026**: vLLM supports EAGLE, MTP, draft models, n-gram, suffix, dynamic speculation, adaptive verification, and per-request acceptance metrics; SGLang adds EAGLE-2/3, MTP, UNO, DFLASH, drafts, n-gram, and adaptive methods; TensorRT LLM has draft/target, EAGLE-3, dynamic trees, and runtime controls that adapt draft length or disable speculation. Engine-level detail is in the [Engine Internals and Landscape appendix](ai-inference-engine-surgery.md); re-check feature names and availability against the release you deploy.

## Sources and Further Reading

1. **Yu et al., "Orca: A Distributed Serving System for Transformer-Based Generative Models" (OSDI '22)** — [usenix.org/conference/osdi22/presentation/yu](https://www.usenix.org/conference/osdi22/presentation/yu). Iteration-level scheduling and selective batching; throughput reported by the authors.
2. **vLLM documentation, "Optimization and Tuning"** — [docs.vllm.ai/en/latest/configuration/optimization/](https://docs.vllm.ai/en/latest/configuration/optimization/). Chunked-prefill defaults, budget tuning for ITL vs TTFT, and preemption guidance.
3. **Agrawal et al., "Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve"** — [arXiv:2403.02310](https://arxiv.org/abs/2403.02310). Chunked prefills and stall-free scheduling; capacity results are the authors'.
4. **Leviathan et al., "Fast Inference from Transformers via Speculative Decoding"** — [arXiv:2211.17192](https://arxiv.org/abs/2211.17192). Draft-then-verify speculative decoding and exactness via rejection sampling.
5. **Cai et al., "Medusa: Simple LLM Inference Acceleration Framework with Multiple Decoding Heads"** — [arXiv:2401.10774](https://arxiv.org/abs/2401.10774). Extra decoding heads and tree-based verification.
6. **Li et al., "EAGLE-3: Scaling up Inference Acceleration of Large Language Models via Training-Time Test"** — [arXiv:2503.01840](https://arxiv.org/abs/2503.01840). Feature-level drafting lineage, EAGLE-3 design, reported speedups; EAGLE and EAGLE-2 linked inline.
7. **Zhong et al., "DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving"** — [arXiv:2401.09670](https://arxiv.org/abs/2401.09670). Prefill/decode disaggregation optimizing TTFT and TPOT; gains reported by the authors.
