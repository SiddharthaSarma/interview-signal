# AI Inference Infrastructure: From Request to Fleet

*A practical textbook for engineers who build, optimize, and operate large language model serving systems.*

Large language model inference is where a trained model becomes a product. A prompt arrives at an API, is rendered and tokenized, waits for admission, is prefilled in parallel, and then produces text one token at a time while a key–value cache grows in GPU memory. Every one of those steps has a latency cost, a memory cost, and a price. This book follows that path from the first request to a fleet of replicas, explaining the mechanisms and giving you the arithmetic to reason about them.

The chapters are written for people who need to make decisions: which engine to run, how much memory a model needs, why latency is high at 3 p.m., how many users one GPU can serve, when quantization helps, how to shard a 405B-parameter model, and what to do when a replica disappears during peak traffic. Each mechanism is tied to the resource it changes, the metric it moves, and the failure it can cause.

> **How to use this book.** Read this overview first for the map and the conventions. Then follow the reading plan, or jump directly to the chapters for the problem in front of you. Every chapter is a self-contained unit with explanatory prose, worked examples, diagrams, checklists, practice prompts, and primary references for going deeper.

## Table of Contents

1. [Why inference engineering matters](#why-inference-engineering-matters)
2. [Who this book is for](#who-this-book-is-for)
3. [What you will learn](#what-you-will-learn)
4. [How this book is organized](#how-this-book-is-organized)
5. [A suggested reading plan](#a-suggested-reading-plan)
6. [How to read a chapter](#how-to-read-a-chapter)
7. [Capstone project](#capstone-project)
8. [Conventions and assumptions](#conventions-and-assumptions)
9. [Sources and further reading](#sources-and-further-reading)

---

## Why inference engineering matters

A model that responds accurately but slowly is hard to use. A service that is fast for one request and collapses under load is not ready for production. An open-weight model that looks cheap on a price sheet can be expensive once idle GPUs, low utilization, and retries are counted. The gap between a working demo and a dependable, affordable inference service is the subject of this book.

Most engineers meet the model through an API boundary: send messages, receive tokens. That abstraction hides a stack. Below the endpoint sit a tokenizer, a scheduler that decides which requests run together, a memory allocator that manages a growing KV cache, GPU kernels that read weights and cache at different rates during prefill and decode, and a fleet that connects many replicas across nodes. Trouble usually begins where two of those layers disagree — when admission assumes short outputs, when a long prompt stalls active streams, when a new kernel is faster on a benchmark but slower at production context lengths, or when a hot prefix sends too much traffic to one replica.

Four questions recur throughout the chapters:

- Why does a 70B-parameter model consume most of a 120 GB memory budget and still produce tokens slowly?
- How many concurrent users can four H100 GPUs support at a given latency target, and what does that capacity cost per million output tokens?
- What do FlashAttention, PagedAttention, and tensor parallelism each change inside the machine?
- When does serving an open-weight model cost less than paying per token, and what has to be true for that to hold?

The answers are not vendor slogans or one-line tricks. They come from a small set of durable ideas: prefill and decode have different bottlenecks; memory is a shared budget for weights, KV cache, activations, and workspace; batching trades per-stream latency for aggregate throughput; and every optimization moves the constraint somewhere else. Learning to reason with those ideas is more valuable than memorizing the current defaults of any single engine.

## Who this book is for

This book is for engineers who own, or are about to own, an inference system. That includes backend and platform engineers running model endpoints, ML engineers moving from notebooks to production serving, infrastructure and solutions architects choosing accelerators and serving topologies, and technical leads who need to review capacity plans, cost models, and incident postmortems.

The explanations assume that you can program in Python, are comfortable with the command line, and have seen the basics of the Transformer: attention, feed-forward layers, and next-token prediction. You should be able to load and run a small model with Hugging Face Transformers or PyTorch. You do not need prior experience writing CUDA kernels, operating Kubernetes clusters, or administering multi-node training jobs; the chapters introduce those topics from the point of view of inference.

If any of the foundations feel thin, start with [LLM Fundamentals](ai-llm-fundamentals.md) and [Deep Learning](ai-deep-learning.md), and use [Python Fundamentals](python-fundamentals.md) for syntax refreshers. For a shorter, interview-focused treatment of serving architecture, see [Staff LLM Inference & Architecture](ai-staff-llm-inference.md); the present book goes deeper into how to build, measure, and operate the system.

## What you will learn

By the end of the book you should be able to:

- **Trace a request end to end.** Explain how an HTTP call becomes token IDs, how prefill and decode differ, where time to first token and time per output token are spent, and how streaming changes what the user experiences. Start with [Life of an LLM Call](ai-inference-life-of-a-call.md).
- **Size from first principles.** Estimate weight memory, KV-cache bytes, FLOPs, bandwidth needs, concurrency, latency floors, and cost per successful task on the back of an envelope — and state which assumption would change the conclusion. See [Napkin Math](ai-inference-napkin-math.md) and [KV Cache Management](ai-inference-kv-cache.md).
- **Understand the serving engine.** Read a scheduler loop, a paged KV allocator, and a prefix cache; build a working toy engine; and navigate the internals of vLLM and SGLang alongside the broader engine landscape. See [Inference Engine Surgery](ai-inference-engine-surgery.md) and [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md).
- **Measure instead of guess.** Define service-level objectives, decompose latency with traces, read a profiler timeline, and use load tests that do not lie about the tails. See [Observability & Profiling](ai-inference-observability-profiling.md).
- **Optimize in the right order.** Choose between kernel, precision, cache, batching, speculation, model-architecture, and parallelism levers based on which resource binds, while keeping quality and rollback under control. See [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md), and [Optimization Playbook](ai-inference-optimization.md).
- **Place and scale models.** Select hardware, plan headroom, route requests, and serve 70B to 405B models across multiple GPUs and nodes with data, tensor, pipeline, expert, and context parallelism. See [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) and [Distributed Inference & Parallelism](ai-inference-distributed.md).
- **Design for production.** Turn requirements into reference architectures, anticipate overload and failure, and write a postmortem that fixes the system rather than the blame. See [Production System Design & Incidents](ai-inference-system-design.md).
- **Present your judgment.** Practice profiling, take-home, and interview scenarios, and defend an end-to-end project with evidence. See [Practice & Interview Readiness](ai-inference-practice-interviews.md).

## How this book is organized

The chapters are grouped into four parts that widen the scope step by step: from one request, to one engine, to a set of accelerators, to a fleet that must stay healthy.

- **Part I — Following a Request (Chapters 1–5).** What happens from prompt to streamed tokens; the arithmetic of memory, time, and cost; the gateway and streaming layer; the engine's internal components; and the measurements that make the system observable.
- **Part II — Making Inference Efficient (Chapters 6–9).** How kernels and numeric formats spend GPU time and memory; how the KV cache is allocated, shared, evicted, and moved; how scheduling and batching fill the device without missing latency targets; and how dense, sparse, and Mixture-of-Experts models change the economics.
- **Part III — From Device to Fleet (Chapters 10–12).** How to select hardware and plan capacity for real traffic; how model parallelism and collectives turn independent GPUs into a replica; and a synthesis chapter that ties all the optimization levers into a decision process.
- **Part IV — Operating and Practicing (Chapters 13–14).** System design under production constraints, incident response, and a practice part with applied labs, interview preparation, and the capstone presentation rubric.

The diagram below shows the main dependencies between chapters. It is a reading aid, not a lock: once you have Chapter 1 and Chapter 2, most chapters can be read on their own.

```mermaid
flowchart TD
    C1["1 Life of an LLM Call"] --> C2["2 Napkin Math"]
    C1 --> C3["3 Inference Gateways and Streaming"]
    C1 --> C4["4 Inference Engine Surgery"]
    C2 --> C4
    C4 --> C5["5 Observability and Profiling"]
    C4 --> C6["6 Kernel Engineering and Quantization"]
    C6 --> C7["7 KV Cache Management"]
    C7 --> C8["8 Scheduling, Batching and Concurrency"]
    C8 --> C9["9 Dense, Sparse and MoE Serving"]
    C6 --> C10["10 Cluster and Fleet Engineering"]
    C7 --> C11["11 Distributed Inference and Parallelism"]
    C9 --> C11
    C10 --> C11
    C8 --> C12["12 Optimization Playbook"]
    C10 --> C12
    C11 --> C12
    C12 --> C13["13 Production System Design and Incidents"]
    C13 --> C14["14 Practice and Interview Readiness"]
```

### Chapter map

| Part | Chapter | What it covers |
|---|---|---|
| I · Following a Request | [1 · Life of an LLM Call](ai-inference-life-of-a-call.md) | The full request path: chat templates and tokenization, admission, prefill, decode, sampling, streaming, TTFT and TPOT, and a first single-GPU deployment |
| I · Following a Request | [2 · Napkin Math: Tokens, VRAM & Cost](ai-inference-napkin-math.md) | Weight, KV-cache, activation, FLOP, bandwidth, latency, concurrency, and cost arithmetic; worked 70B/120 GB and 500-user/4×H100 analyses under a versioned assumptions ledger |
| I · Following a Request | [3 · Inference Gateways & Streaming](ai-inference-gateway-serving.md) | Endpoint and model management, authentication and quotas, routing, retries and fallbacks, SSE and WebSockets, backpressure, admission, and a runnable gateway lab |
| I · Following a Request | [4 · Inference Engine Surgery](ai-inference-engine-surgery.md) | Build a miniature inference engine, then read vLLM and SGLang internals and compare TensorRT-LLM, TGI, llama.cpp, LMDeploy, MLC, and Ollama |
| I · Following a Request | [5 · Observability & Profiling](ai-inference-observability-profiling.md) | SLIs and SLOs, latency decomposition, tracing, profiling tools, load-test methodology, bottleneck diagnosis, and a TTFT-regression case |
| II · Making Inference Efficient | [6 · Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) | GPU execution hierarchy, GEMM and attention kernels, fused operators, PagedAttention, CUDA/Triton/CUTLASS, precision formats, quantization methods, calibration, and accuracy gates |
| II · Making Inference Efficient | [7 · KV Cache Management](ai-inference-kv-cache.md) | KV accounting, paged blocks and block tables, prefix caching and RadixAttention, safe sharing, eviction, quantization, offloading, preemption, and KV-aware routing |
| II · Making Inference Efficient | [8 · Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) | Static versus continuous batching, chunked prefill, speculative decoding, prefill/decode mixing and disaggregation, admission and fairness, three levels of concurrency, and goodput |
| II · Making Inference Efficient | [9 · Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md) | Pruned and sparse models, sparse attention and FFNs, MoE routing and capacity, grouped GEMMs, expert parallelism and all-to-all, dense-versus-MoE cost, and benchmark design |
| III · From Device to Fleet | [10 · Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) | Accelerator selection, host and fabric, rack power and cooling, model–hardware fit, capacity headroom, autoscaling signals, Kubernetes and Ray operations, health, multi-tenancy, and cost accounting |
| III · From Device to Fleet | [11 · Distributed Inference & Parallelism](ai-inference-distributed.md) | Data, tensor, pipeline, expert, and context parallelism; collectives and interconnect hierarchies; placement for 70B and 405B models; prefill/decode disaggregation; routing, elasticity, and recovery |
| III · From Device to Fleet | [12 · Optimization Playbook](ai-inference-optimization.md) | A measure-first optimization loop, compute and memory technique menus, a decision matrix, a worked optimization ladder, hardware-fit analysis, and quality and rollout guardrails |
| IV · Operating and Practicing | [13 · Production System Design & Incidents](ai-inference-system-design.md) | A design method, reference architectures, five worked design cases, anti-patterns, four hypothetical production incidents, incident response, design prompts, and a scoring rubric |
| IV · Operating and Practicing | [14 · Practice & Interview Readiness](ai-inference-practice-interviews.md) | Applied practice modules, production-readiness skills, profiling test versus production, take-home and case-study patterns, an inference and solutions-architecture question bank, the capstone rubric, and a readiness checklist |

## A suggested reading plan

The chapters are designed to build on one another, but you can adapt the order to your background and goals. A nine-week plan at roughly four to eight hours per week gives each major idea time to settle through reading, calculation, and a small lab.

| Week | Focus | Read and build |
|---|---|---|
| **1** | The request path | Read this overview and [Life of an LLM Call](ai-inference-life-of-a-call.md). Serve a tiny model on one GPU if you have access to one; otherwise draw the request path from memory and write a TTFT/TPOT budget. |
| **2** | Arithmetic and the entry point | Read [Napkin Math](ai-inference-napkin-math.md) and [Inference Gateways & Streaming](ai-inference-gateway-serving.md). Size a 70B model by hand and design a small streaming gateway with admission limits. |
| **3** | Engine internals and measurement | Read [Inference Engine Surgery](ai-inference-engine-surgery.md) and [Observability & Profiling](ai-inference-observability-profiling.md). Run the toy engine, benchmark a small deployment, and identify what binds. |
| **4** | Compute and precision | Read [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md). Compare BF16 with a validated FP8 or INT4 configuration on memory, throughput, and quality where hardware allows. |
| **5** | KV memory | Read [KV Cache Management](ai-inference-kv-cache.md). Compute per-token KV bytes for a grouped-query model and estimate the concurrency a fixed memory pool can admit. |
| **6** | Scheduling and model shapes | Read [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) and [Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md). Work the scheduling example and a dense-versus-MoE cost comparison. |
| **7** | Platforms and scale-out | Read [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) and [Distributed Inference & Parallelism](ai-inference-distributed.md). Produce a placement and capacity plan for a 70B or 405B model. |
| **8** | Optimization and design | Read [Optimization Playbook](ai-inference-optimization.md) and [Production System Design & Incidents](ai-inference-system-design.md). Complete one design case and write one incident postmortem. |
| **9** | Consolidation | Read [Practice & Interview Readiness](ai-inference-practice-interviews.md), finish the capstone, and rehearse its design and cost defense aloud. |

**Short paths for specific goals:**

- **One week, end to end:** [Life of an LLM Call](ai-inference-life-of-a-call.md) → [Napkin Math](ai-inference-napkin-math.md) → [KV Cache Management](ai-inference-kv-cache.md) → [Optimization Playbook](ai-inference-optimization.md) → [Production System Design & Incidents](ai-inference-system-design.md).
- **Serving and platform engineering:** add [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), [Inference Gateways & Streaming](ai-inference-gateway-serving.md), and [Observability & Profiling](ai-inference-observability-profiling.md) to the core path.
- **Large-model infrastructure:** go deep on [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md), and [Distributed Inference & Parallelism](ai-inference-distributed.md), then use [Optimization Playbook](ai-inference-optimization.md) to connect them.
- **Interview preparation:** read [Life of an LLM Call](ai-inference-life-of-a-call.md), [Napkin Math](ai-inference-napkin-math.md), [Optimization Playbook](ai-inference-optimization.md), and [Production System Design & Incidents](ai-inference-system-design.md), then drill with [Practice & Interview Readiness](ai-inference-practice-interviews.md) and [Staff LLM Inference & Architecture](ai-staff-llm-inference.md).

## How to read a chapter

Technical chapters reward three passes:

1. **Orientation.** Read the introduction, scan the headings, look at the diagrams and tables, and note the one-sentence takeaway. You are building the map before filling in details.
2. **Working.** Read with a calculator or notebook open. Re-derive each worked example, change one assumption, and see how the result moves. Do the short labs where you have hardware; where you do not, write the experiment plan and the result you expect.
3. **Defense.** Answer the practice prompts and design questions aloud or in writing. A useful test is whether you can state the binding resource, the mechanism that changes it, the tradeoff it introduces, and the evidence that would tell you whether it worked.

Each chapter uses the same broad shape: the problem, the mental model, the mechanisms, worked examples with explicit assumptions, failure modes and anti-patterns, a lab or diagnostic checklist, practice prompts, and a list of sources. You can read the mechanism sections in any order, but the worked examples usually compose with the reference model and hardware introduced in [Life of an LLM Call](ai-inference-life-of-a-call.md) and [Napkin Math](ai-inference-napkin-math.md).

Do not treat the numbers as facts about your workload. Treat them as demonstrations of a method. Hardware peaks, kernel efficiencies, model architectures, and serving-engine features change quickly; each chapter notes where the volatility lies and cites the primary source for the version it describes.

## Capstone project

The book closes with a project that brings the chapters together. The aim is to prove decisions with measurements rather than repeat definitions. You can run the capstone on one GPU with a small model, on a larger deployment you already operate, or as a detailed design and simulation when hardware is not available.

**Mission:** design, build, profile, and defend an open-model inference service under an explicit service-level objective and budget.

| Phase | Deliverable | Evidence it worked |
|---|---|---|
| **1. Baseline** | Serve a small open-weight model with a documented endpoint, chat template, streaming protocol, and health checks | A reproducible request trace with TTFT, TPOT, throughput, and memory use |
| **2. Size and model** | A capacity model for weights, KV cache, activations, workspace, headroom, concurrency, and cost per request, token, and task | Predictions for a 70B target — including the 120 GB question — and an explicit rationale for the chosen hardware and precision |
| **3. Profile** | An instrumented queue, scheduler, GPU, and request path, with at least one bottleneck diagnosis backed by real tools | A before-and-after measurement tied to the binding resource, not just a tool screenshot |
| **4. Optimize** | Optimizations applied in a justified order, such as continuous batching, prefix caching, KV quantization, weight quantization, or speculative decoding | Measured latency, throughput, quality, and cost deltas with a rollback plan for regressions |
| **5. Scale** | A gateway with admission control and cache-aware routing, plus a multi-node or multi-GPU placement design for a 70B–405B target using Ray and Kubernetes roles | A capacity and placement plan, failure-mode analysis, and evidence that requests route safely |
| **6. Operate and design** | A design document for a 500-users-on-4×H100 case and one incident postmortem | Clear SLOs, decisions, tradeoffs, guardrails, and a rehearsed response to a simulated failure |

**A note on the 500-user case.** "500 users on 4×H100" has no single verdict: it depends on think time and token mix. [Production System Design Case 1](ai-inference-system-design.md) uses 30 s think time and a joint prompt/output mix whose average demand alone needs ≈156% of four H100s' effective prefill compute, so one TP=4 replica is under-sized: carrying the average workload needs about three replicas (12 GPUs) and the 2× burst about six; with four fixed GPUs, admission must cap near the prefill ceiling (≈3.6–4.5 req/s) and the 8 s target plus TTFT/TPOT tails fail. The [Napkin Math](ai-inference-napkin-math.md) assumptions ledger L1 (180 s think time, 1,000-token mean prompt, 500-token mean output, 80% achieved bandwidth) is feasible but tight at 2× peak. Defend the verdict under stated assumptions rather than assuming "fits comfortably".

**Presentation rubric (suggested):** 20% problem framing and SLOs; 20% quantitative correctness; 20% measured evidence; 20% tradeoff and failure reasoning; 20% communication and reproducibility. The rubric, rehearsal questions, and readiness checklist are developed further in [Practice & Interview Readiness](ai-inference-practice-interviews.md).

## Conventions and assumptions

A few conventions apply throughout the book unless a chapter says otherwise:

- **Decimal units.** Storage and bandwidth use decimal units: 1 GB = 10⁹ bytes, 1 TB/s = 10¹² bytes/s, and KV sizes are often also shown in GiB for intuition. Nominal HBM capacity is not usable capacity; runtime overhead and fragmentation matter.
- **The 70B reference model.** Unless another architecture is stated, "70B" means a dense decoder with 80 layers, grouped-query attention with 8 KV heads, head dimension 128, and hidden size 8,192. In BF16 its weights are about 140 GB, and its KV cache costs about 320 KiB (327,680 bytes) per token. Other layers, head layouts, and attention variants change the numbers.
- **The 4×H100 reference pool.** Four H100 SXM GPUs provide 320 GB of nominal HBM, about 13.4 TB/s of aggregate HBM bandwidth, and about 4 PFLOP/s of dense BF16 peak before utilization losses. Vendor pages often quote sparse figures; this book uses dense figures and says so.
- **One assumptions ledger for repeated scenarios.** The worked 70B/500-user scenarios share the versioned assumptions ledger L1 in [Napkin Math](ai-inference-napkin-math.md) (v1, checked 24 December 2026). Chapters that change the workload, reserve, precision, or pool state that dimension explicitly—for example Case 1's 30 s think-time mix, or KV Cache Management's 15 GB/GPU cache-sizing reserve—so numbers from different rows should not be mixed.
- **Approximations.** Forward compute is approximated as `2 × N_active` FLOPs per token over weights, plus attention and overheads. Memory is `weights + KV cache + activations/workspace + reserves`. These are planning tools, not substitutes for measurement.
- **Illustrative economics.** Dollar figures use explicitly stated per-GPU-hour or per-token assumptions. They are arithmetic placeholders, not price quotes or benchmarks. Recompute them with your own rates.
- **Version-sensitive software.** Engine features, flags, defaults, and kernel support move quickly. Details are dated at the point of use (mostly checked 24 December 2026, or against a pinned release where stated); verify them against the release you actually run.

## Sources and further reading

This book synthesizes primary papers, official documentation, and public source code. Each chapter ends with its own sources and further reading; the entries below are the foundations worth keeping close while reading.

- [vLLM documentation](https://docs.vllm.ai/) and [SGLang documentation](https://docs.sglang.ai/) — serving-engine architecture, scheduling, caching, quantization, and parallelism features discussed in the engine and KV chapters.
- [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180) and [FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness](https://arxiv.org/abs/2205.14135) — the primary papers behind paged KV memory and IO-aware attention.
- [Ray documentation](https://docs.ray.io/) and [Kubernetes documentation](https://kubernetes.io/docs/) — orchestration foundations for the fleet and distributed chapters.
- **Foundations and related notes on this site:** [LLM Fundamentals](ai-llm-fundamentals.md), [Deep Learning](ai-deep-learning.md), [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), [AI System Design](ai-system-design.md), [MLOps & Production](ai-mlops.md), and [Evaluation & Metrics](ai-evaluation.md).
