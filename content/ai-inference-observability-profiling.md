# Observability and Profiling for AI Inference

Inference services fail in ways ordinary dashboards miss: the GPU looks busy, requests complete, and users still wait seconds for a first token. Observability is an evidence chain — metrics show an SLO is burning, traces localize the time to a stage, and profilers explain the CPU or GPU reason inside it.

This chapter builds that chain for LLM serving. It assumes the request lifecycle described in [Life of an LLM Call](ai-inference-life-of-a-call.md) and pairs with [Kernel Engineering and Quantization](ai-inference-kernels-quantization.md), which explains what the profilers used here are measuring inside the GPU. The [overview](ai-inference-overview.md) maps the chapters and their dependencies.

## Table of Contents

1. [Why Observability and Profiling Matter](#why-observability-and-profiling-matter)
2. [The Metrics That Matter](#the-metrics-that-matter)
3. [Request Level Tracing Across the Stack](#request-level-tracing-across-the-stack)
4. [The Profiling Toolchain](#the-profiling-toolchain)
5. [Load Testing Without Lying to Yourself](#load-testing-without-lying-to-yourself)
6. [Worked Example Diagnosing a TTFT Regression](#worked-example-diagnosing-a-ttft-regression)
7. [Diagnosis Playbook](#diagnosis-playbook)
8. [A Profiling Plan and Lab](#a-profiling-plan-and-lab)
9. [Practice Questions](#practice-questions)
10. [Final Checklist](#final-checklist)
11. [Sources and Further Reading](#sources-and-further-reading)

## Why Observability and Profiling Matter

Three questions need different evidence: **Is the service meeting its objectives?** (production telemetry); **Where did one request spend its time?** (traces and logs); **Why is that stage slow?** (profilers on a controlled reproduction). The common failure is jumping to the third: a team sees "p95 TTFT doubled", tunes a GEMM kernel for a week, while the real cause was a prompt-template change that destroyed prefix-cache reuse and tripled prefill tokens. **Localize before you optimize.** Telemetry tells you where to look; profilers tell you what to change.

## The Metrics That Matter

Metrics are definitions plus measurement boundaries. Two "p95 TTFT" dashboards can differ by a second if one starts at gateway acceptance and the other at engine scheduling, so record the boundary beside every metric.

- **TTFT (Time To First Token):** request arrival or API acceptance to the first user-visible token; includes tokenization, queue wait, prefill, and the post-prefill work that emits the first token — sampling, detokenization, buffering, and network/gateway delivery. In the [Life of an LLM Call](ai-inference-life-of-a-call.md) model, first-token logits come from prefill and no second forward pass is implied; if an engine really does run extra work before first visible content, verify and name that stage rather than calling it a "first decode."
- **TPOT (Time Per Output Token):** average time per token after the first, `(time_last − time_first) / (N_out − 1)`. State whether this uses client-visible tokens (includes delivery and any chunk coalescing) or engine token emissions; buffering or coalescing can make the two differ.
- **ITL (Inter-Token Latency):** each gap between streamed tokens. A 40 ms TPOT average can hide 400 ms stalls.
- **End-to-end latency:** roughly `TTFT + (N_out − 1) × TPOT + tail`, where `tail` is the final finish/usage chunk and delivery; tool calls, validation, or rendering after the stream add separately. First-token detokenization is already inside TTFT, and per-token detokenization is inside the TPOT gaps; do not count either again.

As of 24 December 2026, vLLM exposes `vllm:request_queue_time_seconds` (WAITING phase), `vllm:request_prefill_time_seconds`, `vllm:request_decode_time_seconds`, `vllm:time_to_first_token_seconds`, `vllm:inter_token_latency_seconds`, and `vllm:e2e_request_latency_seconds`; names change by version, so scrape `/metrics` and pin dashboards to your version. These are engine-clock timers, not automatically the client-visible number: depending on the version and where its clock starts, engine TTFT can exclude gateway, tokenizer, waiting-queue, or network time that client TTFT includes. Use queue/prefill/decode timings to explain an engine-side value, and compare it with client timestamps before treating them as the same metric. Two traps follow. **Non-streaming APIs expose only end-to-end latency to the client:** if the gateway buffers the completion, client-side "TTFT" is really end-to-end latency, and TTFT/TPOT must come from engine metrics or traces, labeled as engine-side. **Averages hide shape:** report p50, p95, and p99 separately for TTFT, TPOT, and ITL over a stated window and minimum sample count.

### Throughput Goodput and Errors

**Output throughput** (tokens/s) and **completion rate** count work performed, not work that satisfied the user. **Goodput** counts only work meeting every latency objective per unit time:

`goodput (req/s) = |{completed requests with TTFT ≤ SLO_TTFT and TPOT ≤ SLO_TPOT}| / wall-clock seconds`

Raw throughput can stay flat while goodput collapses when TTFT slows but decode throughput holds, as the worked example shows; report both. Track errors separately: 4xx versus 5xx, timeouts, disconnects, cancelled streams, engine rejections, corrupted outputs (vLLM's `vllm:corrupted_requests` counts requests with NaNs in logits), and finish reasons. A timeout is an SLO miss, not a missing data point; otherwise retries inflate apparent performance.

### Saturation Cache and GPU Health

Watch queue depth and `vllm:num_requests_waiting` (a leading indicator of TTFT breach), running sequences and tokens per iteration (whether utilization is useful work), `vllm:kv_cache_usage_perc` and `vllm:num_preemptions` (full KV causes preemption, recompute, swap, or admission stalls), and prefix-cache hit tokens (`vllm:prefix_cache_hits` / `vllm:prefix_cache_queries`), which cut prefill work and move TTFT.

NVIDIA DCGM and its Prometheus exporter supply GPU health for data-center deployments. As of 24 December 2026, exporter defaults cover clocks, GPU/memory utilization ratios, framebuffer bytes, board power, energy, temperature, XID errors, NVLink throughput, PCIe replay counters, and optional tensor-pipe and DRAM profiling ratios; field names change by release. **Do not treat GPU utilization as a KPI:** a memory-bandwidth-bound decode step can peg utilization at modest tokens/s, and a launch-bound engine can show low utilization while host CPUs are saturated. Utilization measures activity, not SLO attainment.

## Request Level Tracing Across the Stack

A trace is one request's story: a root span at the gateway and child spans per stage, linked by a trace identifier propagated over HTTP (for example the W3C Trace Context `traceparent` header).

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant S as Scheduler
    participant E as Engine Worker
    participant K as GPU Kernels
    C->>G: POST chat completions with trace context
    Note over G: gateway span for auth quota route
    G->>S: admit request
    Note over S: queue wait span
    S->>E: schedule prefill chunks
    E->>K: projection and attention kernels
    K-->>E: prefill complete; first-token logits
    Note over E: sample, detokenize, buffer first token
    E-->>G: stream first token
    G-->>C: first visible token ends TTFT
    loop each decode step
        S->>E: schedule decode batch
        E->>K: attention and projection kernels
        K-->>E: next-token logits
        Note over E: sample and detokenize
        E-->>G: stream token delta
        G-->>C: token arrives updates ITL
    end
```

**Span design.** Gateway spans cover receipt, auth, quota/admission, routing, first upstream byte, first token, and cancel; the gap between admission and scheduling is queue time as the user experiences it. Scheduler spans cover enqueue, batch selection, preemption/recompute, and chunked prefill, with `queue_wait_ms`, running/waiting counts, and KV occupancy as attributes. Engine spans cover tokenize, prefill (cached versus computed tokens), first-token sampling/detokenization/buffering, decode steps, and final finish/usage delivery; first-token logits come from prefill, so do not label post-prefill sampling work as "first decode." NVTX ranges around prefill and decode align an Nsight Systems timeline with the trace; per-kernel production spans belong in profiler runs.

**Propagation, sampling, and cardinality.** Inject context at the gateway and forward it through the queue so async work stays linked. Head sampling gives a baseline; tail sampling keeps slow and errored traces. Request IDs, tenant IDs, prompt lengths, and cache flags belong in traces and logs, not as Prometheus labels, where unbounded values explode series counts.

**Engine capabilities as of 24 December 2026.** vLLM exposes Prometheus metrics and can emit OpenTelemetry traces through an OTLP endpoint: its docs show `--otlp-traces-endpoint` with a W3C-trace-context client and optional FastAPI auto-instrumentation. It also offers per-request timing via `--enable-per-request-metrics`, returned in API responses alongside server-level histograms, with a documented overhead caveat at high concurrency. Other engines have their own hooks; prefer standard context so spans join into one trace.

**Logs.** Emit one structured event per request or stage with trace ID, model revision, tenant, token counts, cached prompt tokens, finish reason, error class, and timings. Do not log raw prompts or completions by default: they are user data and expensive to store. Sample, redact, and set retention limits.

## The Profiling Toolchain

No single profiler sees the whole stack. Use each at its scope with a clear question.

| Tool | Sees and when to use it | Overhead and blind spots |
|---|---|---|
| **PyTorch profiler (`torch.profiler`)** | CPU ops plus CUDA kernels via CUPTI, shapes, memory, stacks, Chrome/TensorBoard traces. Use for framework overhead, a slow op, copies, or op-to-kernel attribution | Moderate; shapes and stacks add overhead and may hold tensor references. Blind to fleet behavior and cross-node NCCL |
| **Nsight Systems (`nsys`)** | System-wide timeline of CPU threads, CUDA API, kernels, CUDA graphs, NCCL, NVTX, GPU metrics sampling, Python backtraces. Use for launch gaps, idle GPUs, collective stalls, CPU/GPU out of phase | Low enough for representative runs, still a trace. Blind to per-kernel microarchitectural counters |
| **Nsight Compute (`ncu`)** | Per-kernel speed-of-light, memory workload, roofline, occupancy, warp stalls; replays kernels. Use on a confirmed hot kernel needing a memory/compute/occupancy verdict | High; serializes kernels and distorts live serving. Blind to how the kernel batches in the real engine |
| **Triton Proton** | Triton scopes, launch metadata, GPU kernel metrics, optional CUPTI PC sampling and intra-kernel instrumentation. Use when tuning your own Triton kernel | Low to moderate. Blind to vendor CUDA kernels and host scheduling |
| **DCGM and DCGM Exporter** | Continuous GPU telemetry: clocks, utilization, memory, power, energy, temperature, XID/ECC, NVLink/PCIe, profiling fields. Use for fleet health, throttling, capacity, per-GPU baselines | Low; built for always-on monitoring. Blind to which request or stage caused a slowdown |
| **py-spy** | Out-of-process Python sampling profiler; no code change or restart. Use when host CPU is hot in tokenizer, parsing, scheduler bookkeeping, or serialization | Low. Blind to GPU kernel time; CPU busy may mean waiting on the GPU |
| **eBPF** | Linux kernel tracing via bpftrace/bcc: syscalls, scheduler, off-CPU time, TCP drops/retransmits, disk and network latency. Use for host or network stalls | Low when sampling; needs Linux and privileges. Blind to GPU internals |
| **Prometheus, Grafana, OpenTelemetry** | Metrics storage, queries, dashboards, alerts; OTel adds vendor-neutral traces, metrics, logs, and propagation. Use for SLIs, SLO alerts, segment dashboards, cross-service traces | Low at scrape/export rates; trace storage scales with sampling. Blind to root cause inside a kernel |

State the expected finding before running a tool: "If prefix-cache loss is the cause, prefill time should rise while TPOT stays flat and cache hits fall." A run that cannot distinguish your hypotheses wastes a maintenance window.

## Load Testing Without Lying to Yourself

A load test is an experiment, and the generator is part of the instrument.

This section is the shared reference for open-loop testing, workload fidelity, and percentile aggregation. [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) and [Practice & Interview Readiness](ai-inference-practice-interviews.md) keep short application-specific reminders and link back here rather than restating the full method.

### Open Loop Versus Closed Loop

In a **closed-loop** test each virtual user waits for its response before sending the next; when the server slows, fewer requests arrive, so no queue builds and reported latency omits the wait real users would see — **coordinated omission**. In an **open-loop** test arrivals are scheduled independently of completion, so slowdowns build a queue and queued latency appears. A fixed arrival schedule with an in-flight cap is a hybrid: the cap protects the server, but `client_queue_time` must be counted.

vLLM's `bench serve` (as of 24 December 2026) supports open-loop and trace-timed load: `--request-rate` generates Poisson or gamma arrivals unless infinite, `--max-concurrency` caps in-flight requests, `--burstiness` shapes regularity, `timed_trace` replays recorded timestamps, and `--probe-request-rate` sends probes for whether heavy load stalls unrelated traffic. It reports `ttft`, `tpot`, `itl`, `e2el`, `client_queue_time`, and `e2el_including_client_queue` percentiles, and computes goodput against SLOs passed with `--goodput` (for example `ttft:2000 tpot:80`, in milliseconds). NVIDIA GenAI-Perf and Triton's perf analyzer are alternatives. State which clock latency uses and whether timeouts count.

### Workload Fidelity and Percentile Traps

- **Lengths, cache, arrivals.** Prompts and especially outputs are skewed; long outputs hold KV and decode slots. Match production's cache hit rate (hot and cold) and test bursts, not only steady Poisson rates. Separate cold start (model load, kernel compilation, CUDA-graph recording) from steady state. vLLM's random dataset exposes `--random-input-len`, `--random-output-len`, and a range ratio; ShareGPT-style sets approximate conversations.
- **Concurrency and failures.** "500 concurrent users" is a population with think time, not 500 simultaneous decodes; translate users into arrival rate and active sequences via Little's law (`L = λW`). Retries, timeouts, cancellation, and load shedding are part of capacity; a retry storm can turn a mild slowdown into an outage. See [Napkin Math](ai-inference-napkin-math.md) and [Scheduling, Batching and Concurrency](ai-inference-scheduling-concurrency.md).
- **Small samples and averaged percentiles lie.** With 100 requests, p99 is essentially one sample; state sample counts and whether you use nearest-rank or interpolation. Never average per-replica percentiles: the mean of ten p95 values is not the fleet p95. Prometheus summaries precompute quantiles per process and cannot be aggregated; histogram buckets can be summed, so prefer histograms (native histograms add resolution where supported).
- **Histogram quantiles are estimates.** Classic histograms interpolate inside the bucket containing the quantile, with error bounded by bucket width. Put boundaries at SLO thresholds (for example 0.5, 1, 2, 5 s for TTFT) and prefer the fraction of requests meeting the SLO. For fleet percentiles, aggregate buckets before calling `histogram_quantile(0.95, sum by (le) (rate(vllm:time_to_first_token_seconds_bucket[5m])))`; confirm names in `/metrics`, since summaries and native histograms need different queries.
- **Watch request segments, clocks, and failures.** A blended p50 of 2 s can hide fast requests at 0.7 s and long-prompt requests at 4 s; split by prompt bucket, cache hit, model, and tenant. Engine-side TTFT may start at engine receipt or admission and exclude gateway, tokenizer, waiting-queue, or network time; client-side TTFT includes them until a buffering endpoint turns it into end-to-end latency. Verify the timer boundary before comparing the two. For streaming, measure time to first rendered token, not headers, because proxy buffering or a CDN can hide delay. Put timeouts, cancellations, and 5xx in the SLO denominator and every latency report.

### Reading a Load-Test Result

Report a curve, not a number: sweep offered request rate and record latency percentiles, completion rate, goodput at the SLO, GPU utilization, KV occupancy, queue depth, and errors. Before the knee, latency is roughly stable as throughput rises; past it, queueing grows and goodput flattens or falls. Compare configurations at equal goodput, not each one's maximum throughput; the fastest configuration is often the one that violates the SLO for the requests that matter most.

## Worked Example Diagnosing a TTFT Regression

*Synthesized for illustration; numbers are assumptions, not measurements from any real deployment.*

**Situation.** One replica serves a 70B dense model with tensor parallelism across four 80 GB H100 SXM GPUs. p95 TTFT rose sharply; p95 TPOT is flat. A 40-second open-loop test offered 100 requests at 2.5 requests/s (average 1,000 prompt tokens, 300 output tokens); SLO: TTFT ≤ 2.0 s and TPOT ≤ 80 ms. A prompt-template change deployed shortly before.

| Metric | Before template change | After template change |
|---|---|---|
| Completed successfully / failed or timed out | 99 / 1 | 99 / 1 |
| Completed requests meeting both SLOs | 92 | 76 |
| Completion throughput | 2.475 req/s | 2.475 req/s |
| **Goodput at SLO** | **2.30 req/s** (92 / 40 s) | **1.90 req/s** (76 / 40 s) |
| Output tokens from in-SLO requests | 27,600 → 690 tok/s | 22,800 → 570 tok/s |
| TTFT p50 / p95 / p99 | 0.85 s / 1.10 s / 3.10 s | 1.99 s / 3.30 s / 4.20 s |
| TPOT p50 / p95 | 55 ms / 64 ms | 54 ms / 62 ms |

Raw completion throughput did not move. Goodput fell about 17%, and in-SLO output tokens fell 17% (690 → 570 tokens/s), because 16 more requests missed TTFT (SLO attainment among completed: 92.9% → 76.8%). A throughput-only dashboard would have shown no regression.

**Step 1 — Decompose a slow trace.** Before, the p50 request's TTFT was `0.04 gateway/network + 0.10 queue + 0.02 tokenize + 0.60 prefill + 0.09 first-token sampling, detokenization, buffering, and stream delivery = 0.85 s`; after, `0.04 + 0.35 + 0.02 + 1.50 + 0.08 = 1.99 s`. Prefill grew 2.5× and dominates; queue grew 3.5× as a consequence of longer prefill occupancy, while gateway, tokenize, and first-token delivery barely moved. The 0.09/0.08 s is post-prefill work that turns the first logits into a visible chunk; in the Life of a Call model no additional decode forward pass is needed to explain it, unless this engine explicitly runs one before first content — verify that before blaming a decode kernel. TPOT is unchanged at 54–55 ms, so decode-step speed is not the regression; that deprioritizes decode-kernel, weight-quantization, and GPU-clock hypotheses and points at prefill and the queue feeding it.

**Step 2 — Check prefill with engine metrics.** `vllm:prefix_cache_hits / vllm:prefix_cache_queries` fell from about 0.60 to 0.02. Previously ~600 of 1,000 prompt tokens came from cache, leaving ~400 to prefill; now nearly all ~1,000 are computed. `vllm:prompt_tokens` per request rises ~400 → ~980, and p50 `vllm:request_prefill_time_seconds` rises 0.60 → 1.50 s, almost exactly the 2.5× token ratio. Longer prefill holds scheduler and KV resources longer, so waiting requests and queue time rise as a second-order effect; TPOT stays flat because decode still reads the same weights at a similar batch.

**Step 3 — Sanity-check the arithmetic.** A p50 request's end-to-end time is `0.85 + 299 × 0.055 ≈ 17.3 s`; at 2.475 completions/s, Little's law gives `L = λW ≈ 43` in-flight requests. With an illustrative Llama-3-70B-like KV layout (80 layers, 8 KV heads, head dimension 128, BF16), each token costs `2 × 80 × 8 × 128 × 2 = 327,680 B = 0.3125 MiB`, so 43 sequences × ~1,300 slots × 0.3125 MiB is about 17 GiB — plausible beside 140 GB of weights on 320 GB HBM. The numbers are physically consistent, so no hidden capacity problem is needed to explain them. See [Napkin Math](ai-inference-napkin-math.md).

**Step 4 — Fix and verify.** Restore a stable, cache-friendly prefix (static instructions first, variable content last), which should return cache hits near 0.60, then re-run the identical test. Expect prefill p50 ~0.60 s, queue ~0.10 s, TTFT p95 ~1.10 s, and goodput ~2.30 req/s at unchanged TPOT. If goodput does not recover, check cache capacity or eviction, or whether prompt-length mix shifted.

**Branches to rule out:** rising TPOT implicates decode — batch size, KV pressure and preemptions, GPU clocks or power throttling, a straggler TP rank, or a decode-kernel change. Rising queue with flat prefill implicates arrivals above capacity, fewer healthy replicas, or scheduler/admission changes. Rising client TTFT with flat engine-side TTFT implicates gateway buffering, network, or the generator.

## Diagnosis Playbook

| Bottleneck | Signature | Confirm and first fixes |
|---|---|---|
| **Queueing and admission** | TTFT rises, TPOT stable; waiting requests and queue time rise first; goodput falls before raw throughput | Confirm with waiting/running ratio, queue-time histogram, offered load versus completion rate, trace queue span. Fix: cut prompt/prefill work, add capacity, admission caps or priorities, route by SLO, shed low-priority load |
| **CPU or kernel-launch bound** | GPU gaps; CUDA API and launch intervals dominate; high host CPU; low GPU utilization despite queue growth | Confirm with Nsight Systems timeline plus py-spy/perf/eBPF, PyTorch profiler CPU ops, CUDA-graph recording checks. Fix: fuse ops, more work per kernel, CUDA graphs, fix Python hot paths, remove per-token host sync |
| **Memory-bandwidth bound** | Decode TPOT tracks memory traffic; SM compute not saturated but HBM reads near peak; batching helps tokens/s only modestly | Confirm with Nsight Compute DRAM throughput and memory workload, roofline ceiling, TPOT versus weight bytes/bandwidth. Fix: quantize weights or KV, cut KV traffic, better attention kernels, batch more, check dtype and copies |
| **Compute bound** | Prefill or large-batch decode dominated by tensor-core time; high SM/tensor activity near peak; scales with tokens or batch FLOPs | Confirm with Nsight Compute speed-of-light and roofline, tensor-pipe activity, FLOPs-versus-peak estimate. Fix: better GEMM/attention kernels, FP8 where supported, larger GEMM shapes, cut non-matmul overhead |
| **Communication stalls** | TP/EP/PP ranks wait on collectives; per-rank timings diverge; NCCL activity and gaps; throughput drops with TP degree or topology change | Confirm with Nsight Systems NCCL trace, per-rank timelines, NCCL logs, NVLink versus PCIe/IB path. Fix: straggler rank, topology-aware placement, overlap collectives with compute, check NVLink/IB health |
| **KV-cache pressure** | KV occupancy pinned near capacity; preemptions, recomputed tokens, swaps; both TTFT and TPOT degrade as context or batch grows | Confirm with `kv_cache_usage_perc`, `num_preemptions`, per-request preemption counts, waiting-by-reason, long-context request bucket. Fix: admit less, cap output/context, chunked prefill, prefix caching, KV quantization/offload, scale out |
| **Stragglers and hardware** | One replica or rank slower; p99 fleet exceeds most replicas; clock drop, power/thermal throttle, XID/ECC, NVLink errors; regression with no code change | Confirm with per-replica and per-rank percentiles, DCGM clocks, power, throttle time, temperature, XID/ECC, drain test. Fix: drain or replace the node, reset clocks, separate noisy co-tenants, fix cooling/power limits |
| **Client, gateway, or network** | Client TTFT differs from engine-side TTFT; long gap before the engine sees the request or after it emits; retries climb | Confirm with client versus server timestamps, trace spans, proxy buffering, eBPF TCP retransmits/drops, end-to-end streaming checks. Fix: disable response buffering, fix load-balancer timeouts, correct streaming headers, DNS/retry policy |

**Triage order.** First establish scope: fleet-wide changes usually mean workload, config, capacity, or a shared dependency; single-replica changes mean hardware, co-tenants, or a bad rollout. Split TTFT from TPOT, then queue from service time; only then choose a profiler. A regression coinciding with a deploy is a change-management question first: correlate deploy times, config diffs, model revisions, and prompt templates. A regression with no code change and flat traffic is a workload or environment question first. Related docs: [Inference Engine Surgery](ai-inference-engine-surgery.md), [KV Cache Management](ai-inference-kv-cache.md), [Distributed Inference and Parallelism](ai-inference-distributed.md), and [Production System Design and Incidents](ai-inference-system-design.md).

## A Profiling Plan and Lab

### Profiling Plan

1. **State the question and SLO.** "Why did p95 TTFT rise from 1.1 s to 3.3 s for 1k-token chat requests?" is profiler-ready; "make it faster" is not.
2. **Baseline** with production-like telemetry at known offered load; record engine version, model revision, hardware, and config.
3. **Localize with traces:** one slow and one normal request per affected segment; rank hypotheses.
4. **Reproduce under controlled load:** re-run the traffic mix, not a single synthetic prompt; hold generator and SLO fixed across comparisons.
5. **Profile the narrowest suspect:** timeline first, then kernel counters only for a confirmed hot kernel; DCGM to exclude throttling and hardware events; py-spy or eBPF when host CPU or network remains suspect.
6. **Change one variable, re-measure, guard the rollout.** Retain the profile with the change; validate quality and SLOs under load; canary on a replica; keep rollback ready. See [Optimization Playbook](ai-inference-optimization.md) and [MLOps for ML and LLM Systems](ai-mlops.md).

### Lab Find Where One Request Spends Its Time

Use a small served model on one GPU — Phi-3-mini or TinyLlama, for example — and any engine exposing Prometheus metrics and per-request timings. Write outputs to throwaway paths outside the repository.

1. **Generate open-loop load and hold the workload fixed.** With a vLLM-style engine, run `bench serve` with a random prompt/output mix, enough requests for a stable p95, and SLOs; as of 24 December 2026 it accepts `--request-rate`, `--max-concurrency`, `--random-input-len`, `--random-output-len`, `--percentile-metrics ttft,tpot,itl,e2el,client_queue_time`, and `--goodput ttft:2000 tpot:80`.
2. **Recompute percentiles and goodput yourself** from the benchmark JSON or gateway logs: one record per request with TTFT, TPOT, output tokens, and success, keeping timeouts as `ok=False`. Use nearest-rank percentiles over completed requests and count only requests meeting both SLOs for goodput. With eight samples a p95 is simply the largest value, so state sample counts and prefer goodput over small-sample tails; the worked example above is the arithmetic to reproduce.
3. **Record one short framework profile.** Scrape `/metrics` during the run, then wrap several steps of the model or engine loop with `torch.profiler` after warmup, export a Chrome trace, and inspect the largest CPU ops and CUDA kernels:

```python
from torch.profiler import ProfilerActivity, profile, schedule

def on_trace(p):
    p.export_chrome_trace("/tmp/observe-kernels-trace.json")

with profile(
    activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA],
    schedule=schedule(wait=2, warmup=2, active=3, repeat=1),
    on_trace_ready=on_trace,
    profile_memory=True,
    with_stack=False,
) as prof:
    for _ in range(12):
        run_one_step()  # illustrative: your engine iteration or model forward
        prof.step()
```

   Keep `record_shapes=False` and `with_stack=False` for a first pass; the PyTorch docs note shape and stack tracing add overhead, and `record_shapes` temporarily holds tensor references. Compare queue versus prefill versus decode histograms, waiting/running counts, KV occupancy, prefill tokens served from cache, and preemptions to decide whether the queue or the service time moved. Many tiny kernels with gaps suggest launch or framework overhead; one or two dominant kernels are candidates for the next step.
4. **Take a timeline and perturb one thing.** Record a brief Nsight Systems profile around steady-state requests: look for CPU gaps between launches, synchronizations, copies, NCCL waits, and CUDA-graph usage. If one GEMM or attention kernel dominates, profile a single launch with Nsight Compute and read speed-of-light, memory workload, occupancy, and roofline views. Then double prompt length, disable prefix caching, change batch size, or switch off CUDA graphs; predict the direction first, then verify. Exclude thermal or power effects with DCGM clocks, power, temperature, and throttle time; use py-spy or eBPF if host CPU or network remains suspect.

## Practice Questions

1. **"GPU utilization is 98%, so we are compute-bound." What is wrong, and what three measurements would you add?** *Separate activity from useful work; check achieved bandwidth and tensor-pipe activity; compare goodput and tokens/s with a roofline estimate.*
2. **p95 TTFT doubled overnight while p95 TPOT stayed flat and traffic is unchanged. First five checks?** *Scope by replica; queue versus prefill time; prompt-length distribution; prefix-cache hit rate; recent template or scheduler changes. Decode and hardware rank lower because TPOT is stable.*
3. **Why can a fixed-concurrency load test under-report latency, and how do you change the generator?** *Closed-loop arrivals cause coordinated omission; use open-loop Poisson or trace-timed arrivals, or count client queue time, keeping a bounded in-flight cap.*
4. **Your dashboard computes p99 from a summary metric per replica. Is fleet p99 the average of those values?** *No: summary quantiles are precomputed per process and not aggregatable. Aggregate histograms or native histograms, and account for sample counts and bucket resolution.*
5. **A user waits 4 s for the first token while engine-side TTFT p95 is 1.1 s. Where are the missing seconds, and which tools locate them?** *Compare gateway/network traces and client timestamps; check proxy buffering, streaming headers, load-balancer or DNS delays, retries, and request-body time. Rendering or a non-streaming endpoint can also explain the gap.*
6. **Design a 10-minute profiling exercise for a kernel regression that appears only at high batch size.** *Baseline at production-like batch and length mix; Nsight Systems timeline at the target batch; Nsight Compute on the dominant kernel for memory versus compute throughput and occupancy; vary batch only; confirm with a re-run and goodput check.*

**Capstone tie-in:** for a capstone or production serving path, define its SLI/SLO set, trace span tree, one dashboard with goodput and saturation signals, and one profiler experiment that would explain an SLO breach. State what your metrics do not cover.

## Final Checklist

- [ ] Every latency metric has a stated boundary and percentile method; TTFT and TPOT/ITL are tracked separately by prompt length, output length, cache hit, model, and replica.
- [ ] Goodput is computed against explicit SLOs, with timeouts and failures in the denominator.
- [ ] Queue, prefill, and decode time are visible alongside waiting/running counts, KV occupancy, preemptions, and cache hits.
- [ ] GPU utilization is shown with memory, power, clocks, throttle time, and hardware errors — never used alone to conclude "compute-bound".
- [ ] Traces propagate context gateway-to-engine; slow and failed requests are retained; high-cardinality fields stay out of metric labels.
- [ ] Load tests are open-loop or explicitly account for client queue time, and state arrival process, length distributions, cache state, and warmup handling.
- [ ] Percentiles aggregate distributions with adequate samples; histogram buckets sit at SLO thresholds; every claim has a controlled before/after at equal load with retained profiler artifacts.

## Sources and Further Reading

Tool documentation, metric names, and flags evolve with each release; verify them against the version you run.

- **[torch.profiler — PyTorch documentation](https://docs.pytorch.org/docs/stable/profiler.html)** — CPU/CUDA activities, CUPTI kernel tracing, `schedule`, `record_shapes`, `profile_memory`, `with_stack`, Chrome trace export, and overhead notes.
- **[NVIDIA Nsight Systems User Guide](https://docs.nvidia.com/nsight-systems/UserGuide/index.html)** — system-wide CPU/GPU timelines, CUDA/NCCL tracing, NVTX ranges, GPU metrics sampling, and Python backtrace sampling.
- **[NVIDIA Nsight Compute documentation](https://docs.nvidia.com/nsight-compute/NsightCompute/index.html)** — the `ncu` kernel profiler, Speed Of Light, Memory Workload Analysis, roofline charts, occupancy, source counters, and replay modes.
- **[NVIDIA DCGM User Guide](https://docs.nvidia.com/datacenter/dcgm/latest/user-guide/index.html)** — GPU monitoring, diagnostics, and telemetry; DCGM Exporter, a separate repository, exposes this telemetry to Prometheus.
- **[vLLM Production Metrics](https://docs.vllm.ai/en/latest/usage/metrics.html)** — TTFT, inter-token latency, queue/prefill/decode timing, prefix-cache, KV-cache, preemption, and request counters; names track the engine version.
- **[Triton Proton](https://github.com/triton-lang/triton/tree/main/third_party/proton)** — Triton's lightweight profiler: Python scopes, launch metadata, GPU kernel metrics, CUPTI PC sampling, and intra-kernel instrumentation.
- **[Prometheus: Histograms and Summaries](https://prometheus.io/docs/practices/histograms/)** — why summary quantiles cannot be aggregated, how histogram quantiles are estimated from buckets, and when native histograms help.
