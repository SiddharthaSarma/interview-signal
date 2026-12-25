# Practice and Interview Readiness

Inference engineering is learned by building, measuring, and defending decisions about real workloads. This part of the book turns the preceding chapters into practice: five applied modules that move from pipeline economics to serving at scale, end-to-end request tracing, production engineering habits, and back-of-the-envelope cost modeling, followed by guidance on performance measurement, take-home exercises, interviews, and the optional end-of-book capstone. Each module states what it covers, develops the mechanisms, and closes with a lab and a key idea.

The modules assume the vocabulary of [Life of an LLM Call](ai-inference-life-of-a-call.md) and [Napkin Math](ai-inference-napkin-math.md); the [overview](ai-inference-overview.md) maps how the chapters fit together. Readers preparing for interviews can use the question bank and readiness checklist near the end as a diagnostic, then return to the modules and chapters that address their gaps.

## Table of Contents

1. [How This Part Works](#how-this-part-works)
2. [Module 1 Inference in AI Applications](#module-1-inference-in-ai-applications)
3. [Module 2 LLM Serving at Scale](#module-2-llm-serving-at-scale)
4. [Module 3 What Happens When You Make an LLM Call](#module-3-what-happens-when-you-make-an-llm-call)
5. [Module 4 What Comes Next for AI Engineers](#module-4-what-comes-next-for-ai-engineers)
6. [Module 5 Napkin Maths for Model Costs](#module-5-napkin-maths-for-model-costs)
7. [Career Shift and the Interview Bar](#career-shift-and-the-interview-bar)
8. [Profiling Test Versus Production](#profiling-test-versus-production)
9. [Take-Home and Case-Study Patterns](#take-home-and-case-study-patterns)
10. [Inference and Solutions Architect Question Bank](#inference-and-solutions-architect-question-bank)
11. [Capstone Presentation Rubric](#capstone-presentation-rubric)
12. [Readiness Checklist](#readiness-checklist)
13. [Sources and Further Reading](#sources-and-further-reading)

---

## How This Part Works

Each module opens with what it covers and what you should be able to do afterward, then develops the mechanisms behind the topic, walks through a worked example, and closes with a lab and a key idea. The modules are written to be read with a terminal open, but each also stands alone. The first three are diagnostic: they show where an inference pipeline loses time, money, and reliability. The last two connect those mechanisms to production engineering practice and to cost modeling. The later sections turn the same material toward measurement, take-home exercises, interviews, and the capstone.

| Module | Focus | Core question | Read first |
|---|---|---|---|
| **1 Inference in AI Applications** | Pipeline economics and failure points | Where do AI pipelines fail and leak token money? | [Life of an LLM Call](ai-inference-life-of-a-call.md), [Napkin Math](ai-inference-napkin-math.md) |
| **2 LLM Serving at Scale** | Why one request is easy and thousands are not | What limits throughput and latency under load? | [Scheduling & Concurrency](ai-inference-scheduling-concurrency.md), [KV Cache Management](ai-inference-kv-cache.md) |
| **3 What Happens When You Make an LLM Call** | Full stack trace from HTTP to token | Which stage owns the latency, and how do you diagnose it? | [Life of an LLM Call](ai-inference-life-of-a-call.md), [Observability & Profiling](ai-inference-observability-profiling.md) |
| **4 What Comes Next for AI Engineers** | The production engineering skill set | What does an employer expect beyond a working demo? | [Staff LLM Inference](ai-staff-llm-inference.md), [Production System Design](ai-inference-system-design.md) |
| **5 Napkin Maths for Model Costs** | Five numbers for real workloads | What does this workload actually cost at scale? | [Napkin Math](ai-inference-napkin-math.md), [Optimization Playbook](ai-inference-optimization.md) |

## Module 1 Inference in AI Applications

**What this module covers.** Most AI features are pipelines built around a model call, and most of their cost, latency, and failures are introduced by the pipeline rather than the model. By the end of this module you should be able to trace a feature from retrieval through generation and name where tokens, latency, and failures enter; audit a prompt's token budget by segment; estimate the monthly token volume of a production feature and identify the highest-leverage cuts; and explain why retries, fallbacks, and streaming behavior belong to pipeline design, not just client settings.

**The pipeline is the product.** An AI feature is a chain of transformations around a model call: retrieval, reranking, prompt assembly (system instructions, few-shot examples, chat history, tool schemas, retrieved chunks), the call itself, output validation, and often a second call for repair or reflection. The model call is frequently a minority of wall-clock time and the majority of variable cost. Every stage can add tokens, latency, or a failure mode that looks like a "model problem."

- **Token bloat.** Hidden chat templates and tool schemas add hundreds of tokens; full history is resent each turn; retrieved chunks overlap or get duplicated; verbosity instructions produce long outputs. Input tokens are paid on every call even when identical.
- **Amplification.** Automatic retries on timeout or `429`, fallback models that rerun the whole prompt, reflection loops, and multi-step agents each multiply calls. A request that times out after generating for seconds may have paid for compute and then pays again on retry.
- **Latency and streaming mismatches.** A client timeout shorter than p99 TTFT plus generation cancels useful work; a proxy that buffers server-sent events turns a smooth stream into one late chunk; a naive retry on a saturated backend converts a slowdown into an outage. Timeout, retry, and buffering settings belong to the pipeline, not just the client.

**Worked token audit (illustrative).** Suppose a support assistant is called 1,000 times per day and sends a 4,500-token prompt: 1,200 tokens of system instructions and policy, 800 of few-shot examples, 1,500 of retrieved context, and 1,000 of history and user input. Output averages 250 tokens. In a 30-day month that is `4,500 × 30,000 = 135 million` input tokens and `7.5 million` output tokens. A prompt-hygiene pass removes duplicated retrieved chunks and stale history, bringing the prompt to 1,700 tokens: `51 million` input tokens per month, a 62% cut in input tokens with the same model. A prefix cache on the fixed 1,200-token instruction prefix avoids re-prefilling that portion where the serving stack supports exact-prefix reuse. A concise-by-default output policy trims decode cost, but output caps must be assessed against answer quality. Prompt compression is not a substitute for good retrieval; hold a small quality set and check that answers did not regress.

**What to instrument.** Input and output tokens by prompt segment; calls, retries, and fallbacks per request; cost per request and per successful outcome (for example per resolved ticket, not per API call); TTFT and end-to-end latency separately; timeout, parse-failure, and escalation rates. These are the measurements a forward-deployed engineer can take to a customer without touching GPU internals.

**Lab.** Instrument a toy retrieval-augmented generation (RAG) script to log segment-level token counts and calls per request for 20 sample queries. Identify the largest contributor, cut it in half, and compare answer quality on 10 examples before and after. Then read [Life of an LLM Call](ai-inference-life-of-a-call.md), [Napkin Math](ai-inference-napkin-math.md), [Inference Gateways & Streaming](ai-inference-gateway-serving.md), and the [RAG guide](ai-rag.md) for the mechanics.

**Key idea:** the model call is a pipeline; optimize tokens, calls, and reliability per successful outcome, not prompt wording in isolation.

## Module 2 LLM Serving at Scale

**What this module covers.** A single request can look fast while a busy service feels slow or expensive. This module explains why. By the end you should be able to explain why prefill and decode are different workloads and which metric each drives; describe how continuous batching, paged KV memory, and prefix reuse make high concurrency possible; define goodput and explain why utilization or throughput alone can mislead; and reason about where serving systems are heading without chasing product names.

**One request is a latency problem; thousands are a scheduling and memory problem.** Large language model (LLM) inference splits into two workloads with opposite resource profiles. **Prefill** processes the prompt tokens in parallel; its matrix multiplications reuse loaded weights across many tokens, so it is usually compute-bound and dominates time to first token (TTFT). **Decode** generates one token per active sequence per step; at small batch it must reread the weights and growing key-value (KV) cache every token, so it is usually memory-bandwidth-bound and sets time per output token (TPOT). The standard optimizations follow from that split: batching amortizes weight reads, IO-aware attention kernels cut memory traffic, weight and KV quantization reduce bytes moved, speculative decoding accelerates underutilized decode, and chunked prefill spreads long prompts across iterations so they limit — but do not remove — interference with active decodes, trading tail ITL against the new prompt's TTFT.

**Why serving thousands is different.** A single stream only needs one sequence to run fast. A server must keep many sequences moving while each grows a KV cache, arrives at a different time, and expects a bounded tail. Continuous batching, introduced in the Orca work on iteration-level scheduling, lets the scheduler admit and retire requests at token-step boundaries so short requests do not wait for the longest one in a fixed batch. Paged KV memory, popularized by vLLM's PagedAttention, allocates cache in blocks so partial sequences do not reserve their maximum length; it also enables sharing. The economics then depend on **goodput** — work completed within TTFT and TPOT objectives per unit time — not on raw tokens per second. A server at high utilization with a long queue can post excellent throughput and fail every objective a user cares about.

**Worked intuition (illustrative).** An 8B-parameter model in BF16 has roughly 16 GB of weights. On a device with an assumed 2.0 TB/s achieved bandwidth, one stream must read 16 GB per token, a floor of about 8 ms per token, or up to 125 tokens/s before KV reads and overheads. With 32 sequences in one decode batch, the same weight read serves 32 tokens, so aggregate throughput rises sharply until compute, KV traffic, or memory capacity binds; individual TPOT still rises with batch because attention reads more KV and the step does more work. Serving a product is then mostly arithmetic on arrivals and lengths: 500 users with 30 s think time and 8 s requests put roughly `500 × 8 ÷ 38 ≈ 105` requests in flight, not 500 decodes. The full walkthrough is [Production System Design Case 1](ai-inference-system-design.md), which also shows that this arrival rate and token mix exceed what one four-GPU replica can prefill, so the concurrency count alone does not prove the fleet fits.

**Where the field is heading, durably.** Expect more IO-aware and hardware-specialized kernels, tighter prefix and state reuse, quantized KV caches, disaggregated prefill and decode pools, structured-output and constrained decoding in the engine, and scheduling that treats memory, cache locality, and service objectives as first-class. Each direction trades generality for efficiency and adds an operational failure mode. Product names change faster than these mechanisms; [Inference Engine Surgery](ai-inference-engine-surgery.md) and [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) are the places to learn them, with [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) for hardware choices.

**Lab.** Serve any small model at concurrency 1, 8, 32, and 64 with a fixed prompt and output length. Plot TTFT p95, TPOT p95, aggregate output tokens/s, and goodput under a stated SLO. Explain the knee in each curve and which resource binds on either side. Then read [KV Cache Management](ai-inference-kv-cache.md) and [Optimization Playbook](ai-inference-optimization.md).

**Key idea:** fast serving is not one trick; it is matching batching, memory management, and kernels to the prefill-decode split and optimizing goodput at an explicit SLO.

## Module 3 What Happens When You Make an LLM Call

**What this module covers.** This module follows one request from the client to the streamed token and back. By the end you should be able to trace the request through gateway, tokenizer, scheduler, engine, and GPU; describe the role of each layer and the tools commonly found there; separate queue, prefill, decode, and network time when latency moves; and choose the right class of inference engine for a workload.

**A request's life, with tools in their places.** A client sends an HTTP request; a gateway or API server authenticates it, checks quotas, renders the chat template (including special tokens and tool schemas), and tokenizes the text into integer IDs. A serving engine's scheduler admits the request when KV memory and compute budget allow, runs prefill over the prompt, emits a first token, then loops over decode steps while appending KV entries and streaming detokenized deltas back. Knowing which layer owns each step tells you where to look when latency moves.

| Stage | What happens | What drives its time or cost | Typical failure |
|---|---|---|---|
| **Client and network** | Request sent, server-sent events or WebSocket stream received | RTT, proxy buffering, client timeouts | Stream appears all at once or cuts off early |
| **Gateway** | Auth, quota, model routing, template rendering, tokenization | Prompt size, tokenizer CPU, retries | Retry storms, mismatched template or tokenizer, quota races |
| **Engine scheduler** | Admission against KV and batch limits, priority, chunking | Queue depth, active sequences, KV headroom, chunk size | Long prompts stall decodes; KV preemption |
| **GPU worker** | Prefill matrix multiplies and attention; decode steps; sampling | Prompt length, active tokens, weight and KV bytes, kernel efficiency | Memory-bound decode; compute-bound long prefill; out of memory |
| **Streaming and detokenize** | Incremental detokenization, validation, output moderation | Token boundary handling, post-processing | Broken multi-byte characters, buffered chunks, slow guards |

**Where the named tools fit.** Hugging Face Transformers provides model definitions, weights, tokenizers, and a straightforward Python path to load and run a model; it is an excellent correctness baseline. PyTorch is the tensor runtime and GPU kernel layer beneath most serving engines; inference uses its forward path, not training's autograd machinery. vLLM is a serving engine that adds scheduling, paged KV memory, continuous batching, and prefix caching around models. Ray distributes actors and services across a cluster, which is how multi-node inference components and fleets are often orchestrated. CUDA is the GPU programming model and kernel layer that makes the low-level operations run. A serving stack can use all five, each at a different level. Engine selection follows the workload: latency-sensitive online chat generally favors a continuous-batching engine with paged KV; throughput-oriented offline scoring favors a batch engine tuned for total work; edge or CPU-only settings favor runtimes built for those targets. Verify current engine features against their documentation rather than assuming a name guarantees a capability.

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant E as Engine scheduler
    participant W as GPU worker
    C->>G: POST chat completion, stream on
    G->>G: auth, quota, template, tokenize
    G->>E: token IDs, max output, priority
    E->>W: schedule prefill
    W-->>E: KV filled, first token
    E-->>G: first token delta
    G-->>C: SSE first token
    loop Decode steps
        E->>W: run batch iteration
        W-->>E: next token
        E-->>G: token delta
        G-->>C: SSE delta
    end
    E-->>G: finish reason
    G-->>C: stream end
```

**Case study you can run on paper.** TTFT p95 is 4 s, TPOT p95 is 35 ms, aggregate GPU utilization is 40%, and traces show 2.5 s of the first-token time is queue wait; p95 prompts are 9,000 tokens. The binding symptom is queueing plus long prefill, not decode speed. Forty percent utilization does not mean there is headroom: batch or KV limits may be capping active work. Three moves: reduce waiting by shortening or reusing prompts (retrieval selection, exact prefix caching), adopt chunked prefill with an iteration budget that bounds running decodes' ITL — accepting a longer TTFT for the long prompt — and add capacity or tighten admission so the queue stays bounded. Instrument tokenization, queue time, prefill time, decode gaps, and detokenization as separate spans. [Observability & Profiling](ai-inference-observability-profiling.md) covers the tools; [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) explains what changes inside the GPU.

**Lab.** Take one real call through a small local server. Record time for tokenization, time to first token, inter-token gaps, and stream completion; break the first-token latency into queue versus prefill using engine logs or metrics. Then change only the prompt length or output cap and explain which numbers moved. Read [Life of an LLM Call](ai-inference-life-of-a-call.md) and [Inference Engine Surgery](ai-inference-engine-surgery.md).

**Key idea:** name the stage that owns the latency; "the model is slow" is not a diagnosis.

## Module 4 What Comes Next for AI Engineers

**What this module covers.** AI engineering is increasingly about systems that serve models rather than models alone. This module maps the production-ready skill set that hiring for inference, platform, and architecture roles now probes. By the end you should be able to explain how production interviews differ from demo-oriented ones; connect resource profiling, test-versus-production measurement, capacity modeling, reliability, and communication to concrete artifacts; and audit your own portfolio for the evidence those roles require.

**The shift, stated plainly.** Application-era interviews often ask whether you can assemble a working feature: call a model, retrieve documents, wire tools, and show a demo. Inference-era interviews ask whether you can own a service: what does it cost per successful task, what breaks at ten times the traffic or four times the context, where does the tail come from, how does a new quantization or kernel change quality and latency, and what is your rollback? Framework proficiency proves you can build; it does not prove you can operate.

| A demo proves | Production interviews probe | Evidence to bring |
|---|---|---|
| RAG answers questions with citations | Retrieval and prefill cost under load, cache reuse, grounding and refusal quality by slice, timeout behavior | Trace with TTFT/TPOT, retrieval latency, token counts, a small evaluation slice, cost per query |
| An agent completes a workflow | Retries, tool errors, budget caps, growing multi-turn context, parallel calls, idempotency, timeouts | A run trace, call counts per task, budget and retry policy, failure-injection notes |
| A fine-tune or quantized model scores well | Latency and memory on your engine, quality on high-risk slices, kernel support, rollback path | Benchmark matrix by length and concurrency, quality delta, artifact and rollback plan |
| You know LangGraph, Pydantic, or CrewAI | How you would design admission, routing, KV budgets, rollout, and incident response when the framework is not the bottleneck | A served endpoint with metrics, a capacity model, a postmortem or design document |

**Production-ready skills to build.** Resource profiling (where time and memory actually go); performance measurement that distinguishes a clean test from production traffic; napkin capacity and cost modeling; reading a trace or profiler output; designing admission, routing, retries, and fallback; safe rollout and rollback for models, prompts, kernels, and configuration; incident mitigation and blameless postmortems; and written tradeoff communication for technical and business audiences. The [Staff LLM Inference guide](ai-staff-llm-inference.md) drills the serving fundamentals; the [Production AI Interview Questions](ai-production-interview-questions.md) bank drills the broader production answer spine; [AI System Design](ai-system-design.md) covers the application-level design method.

**Lab.** Take a demo you built and write a one-page "production readiness delta": five failure modes under real traffic, three measurements you do not currently have, two dominant cost drivers, one quality regression you could cause with an optimization, and the rollback you would need. Attach it to your portfolio as evidence of systems thinking. The sections below turn the test-versus-production and take-home themes into concrete practice.

**Key idea:** your differentiator is measured, operable systems judgment; frameworks are vocabulary, not evidence.

## Module 5 Napkin Maths for Model Costs

**What this module covers.** Token prices alone hide most of what a workload costs. This module teaches the back-of-the-envelope arithmetic that connects a product feature to tokens, calls, concurrency, memory, latency, and money. By the end you should be able to estimate tokens per call and calls per task for single-turn and agentic workflows; convert those into peak concurrency, memory, latency, and monthly cost with labeled assumptions; explain why a laptop demo can run while a large GPU fleet is exhausted by a handful of long-context users; and compare self-hosting with API pricing using utilization and break-even.

**Five numbers do most of the work.** (1) **Tokens per model call**, counting input (template, tool schemas, history, retrieved context) and output (including reasoning tokens if emitted). (2) **Calls per successful task**, counting turns, tool results fed back, retries, and reflection. (3) **In-flight concurrency at peak**: arrival rate times time in system via Little's Law, including parallel calls per user or agent. (4) **Memory per replica and device**: weights plus KV at the p95 context plus workspace and reserve; this decides what fits and how many sequences share it. (5) **Cost and elapsed time per task**: GPU-hours at realistic utilization and headroom, or provider prices, multiplied across every call and retry. Network and storage join the napkin when KV moves between pools, context is offloaded, or retrieval and egress are significant.

| Number | Single-turn chat | Multi-turn or agentic workflow |
|---|---|---|
| **1. Tokens per call** | One prompt plus one completion; template overhead is the hidden extra | Each call carries prior turns and tool output; input grows through the run; intermediate output includes plans and JSON |
| **2. Calls per task** | One call (plus retries) | Several tool-use or planning calls, sometimes branching or looping; retries add more |
| **3. Concurrency at peak** | Roughly users in the middle of a response | Users plus parallel branches; a user waiting on a long run still holds state and may retry |
| **4. Memory** | Weights plus KV for the concurrent prompt/output mix at target concurrency, with headroom for the long-context tail rather than p50 or p95 alone | Long histories increase per-sequence KV or cache pressure; prefix reuse of the system prompt and shared documents matters |
| **5. Cost and time per task** | Often output-dominated; latency is one TTFT plus one decode | Input tokens across calls plus serial latency: total time ≈ calls × (TTFT + (output tokens − 1) × TPOT); cost per success includes failed or abandoned runs |

**Worked example: the ticket that costs eight times what you think (illustrative).** A support automation resolves 2,000 tickets per day over an eight-hour window. The naive single-turn estimate assumes one call of 1,500 input and 300 output tokens: 3 million input and 0.6 million output tokens per day. Instrumentation shows the real workflow averages six calls per ticket, including planning, three tool calls with their results fed back, and a final answer. Across those calls it consumes about 21,000 input and 1,200 output tokens per ticket: **42 million input and 2.4 million output tokens per day**, 14 times the assumed input and four times the assumed output. In a 30-day month the naive model predicts 90 million input and 18 million output tokens; the measured workflow needs 1.26 billion input and 72 million output tokens. The cost gap is roughly eightfold because output tokens are priced higher than input tokens; in the naive estimate, output is the larger share of the bill.

**Latency and memory check.** If each call takes about 0.6 s to first token and 1.0 s to generate, six serial calls take roughly 9.6 s per ticket. At 2,000 tickets per day over eight hours, average arrival is about 0.07 tickets/s, so average in-flight work is `0.07 × 9.6 ≈ 0.7` workflows; a peak factor of four gives roughly three, each with at most one call executing at a time unless tools fan out. Memory: an 8B-class BF16 model takes about 16 GB of weights plus 128 KiB of KV per token; three concurrent workflows with long histories, say 32,000 tokens each, hold `3 × 32,768 × 128 KiB = 12 GiB` of KV, plus workspace — fine on an 80 GB GPU, tight or impossible on a 24 GB card once reserve and fragmentation are counted. The MacBook worked because the demo was one short request at a time.

**Cost check (illustrative unit prices only — substitute your own quotes).** Suppose one always-on H100-class GPU costs an illustrative $3 per GPU-hour, or about $2,190 per month. Suppose API prices are an illustrative $0.20 per million input tokens and $1.20 per million output tokens. For 2,000 tickets per day, the API estimate is `42 × $0.20 + 2.4 × $1.20 = $11.28` per day, about $338 per month. One dedicated GPU at $2,190 per month is roughly six times more expensive at that volume, before counting engineering time, on-call, and idle headroom. Break-even is near `2,000 × 2,190 ÷ 338 ≈ 13,000` tickets per day for this single-GPU comparison; at 20,000 tickets per day the API estimate reaches about $3,384 per month while one GPU that fits and meets the SLO stays flat. A 70B model needs several GPUs, shifting break-even much higher. The point is not that self-hosting is bad; it is that utilization, fit, and task structure decide, and token-only calculators hide it.

**Why eight users can exhaust eight H100s.** Picture a 70B dense BF16 model on 8×H100 80 GB, tensor-parallel degree 8: 140 GB of weights become about 17.5 GB per GPU, and 320 KiB of KV per token becomes 40 KiB per token per GPU. After weights, workspace, and reserve, assume about 50 GB per GPU remains for KV; at 40 KiB per token that is about 1.25 million tokens. Eight users with 128K-token conversations hold `8 × 131,072 = 1,048,576` tokens, or about 43 GB per GPU — roughly 85% of the KV budget before any output growth, ninth request, or parallel branch. One more long context tips the pool into preemption or failure. The user count was eight; the token count was over a million. On a laptop, eight users meant eight short, serial requests.

**Lab.** Build a five-number sheet for a workflow you know. Double the calls per task and the average output, recompute peak concurrency, KV memory, elapsed time per task, and monthly cost, then find which assumption changes the decision most. Read [Napkin Math](ai-inference-napkin-math.md) for the formulas, [KV Cache Management](ai-inference-kv-cache.md) for the cache lifecycle, and [Optimization Playbook](ai-inference-optimization.md) for reducing the bill. [Production System Design Cases 1 and 2](ai-inference-system-design.md) work the 500-user and 120 GB questions in full.

**Key idea:** count every call, every token, every resident byte, and every idle hour; the surprise is almost always in call count, output growth, or KV capacity, not in the price per token.

## Career Shift and the Interview Bar

The move from application engineering to inference engineering is a change in the unit of work, not just a job title. Application work centers on whether a feature works; inference work centers on whether a service keeps meeting latency, quality, cost, and reliability objectives while a model runs on hardware you understand.

| Dimension | Application-era conversation | Inference-era conversation |
|---|---|---|
| **Unit of work** | Feature, prompt, retrieval chain, agent graph | Service with workload classes, SLOs, token distributions, concurrency, hardware, budget |
| **Evidence** | Demo, evaluation score, framework diagram | Measured TTFT/TPOT tails, goodput, memory ledger, cost per task, quality by slice |
| **Depth** | "We used vLLM" or "we used an API" | Why paged KV and continuous batching matter; when prefill/decode disaggregation helps; what breaks under quantization |
| **Debugging** | Prompt tweaks and re-runs | Traces across gateway, queue, engine, GPU, and network; symptoms separated from causes |
| **Cost** | Monthly API bill | Unit economics per request, token, and successful task; utilization, break-even, headroom |
| **Ownership** | Ship the prototype | Rollout gates, rollback, on-call, incident command, postmortem, iteration on evidence |

**Roles and what each emphasizes.** *Inference Engineer*: engines, schedulers, KV memory, kernels, quantization, performance profiling; expects quantitative systems depth. *ML Platform or Infrastructure Engineer*: multi-tenant serving platform, GPU fleets, Kubernetes/Ray, reliability, cost; expects architecture at scale and operations. *Solutions or Forward-Deployed Architect*: translating a customer workload into capacity, cost, hardware, and design choices, then defending them to technical and business stakeholders; expects breadth, napkin math, and communication. *Production AI Engineer*: application, retrieval or agents, evaluation, serving integration, and reliability together; expects end-to-end ownership with evidence. Titles vary by company; listen for the actual scope.

**How to prepare honestly.** Build one project you can defend with measurements rather than five tutorials: a served open model, a memory and cost model, a bottleneck experiment with before/after numbers, a quality check, and a rollback or failure story. Rehearse the [question bank](#inference-and-solutions-architect-question-bank) aloud, use the [Staff LLM Inference guide](ai-staff-llm-inference.md) for full model answers on serving fundamentals, use [AI Interview Prep](ai-interview-prep.md) for the broader roadmap, and use the [overview](ai-inference-overview.md) to see how the chapters fit together. Do not claim kernel-authoring or fleet-scale experience you lack; say what you measured, on which hardware, with which engine version, and what you would test next. Senior candidates are separated by honest uncertainty and a concrete next experiment, not by certainty.

## Profiling Test Versus Production

Performance measurement in a clean test environment and performance measurement in production are two different experiments. Many regressions, and many candidates, fail at this boundary: a local benchmark measures a different system from the one users hit.

**Six ways a passing test misleads.**

1. **Traffic mix.** Benchmarks use a handful of fixed prompts. Production has heavy-tailed prompt and output lengths, repeated shared prefixes, varied tenants, and retries. A change can win on 256-token prompts and lose on 5,000-token ones, as the synthesized incident in [Production System Design](ai-inference-system-design.md) illustrates.
2. **Arrival process and concurrency.** Closed-loop load generators keep a fixed number of virtual users, each sending the next request only after the previous response returns. As latency rises, offered load falls, so the generator can hide saturation. Open-loop generators issue requests at a fixed rate regardless of completion and expose queueing; ignoring the difference is coordinated omission. In production, users retry, open parallel requests, and arrive in bursts. The shared open-loop method is in [Observability & Profiling](ai-inference-observability-profiling.md); this is the application reminder.
3. **Cache and warm-up state.** A benchmark may hit a warm prefix cache, preloaded weights, pre-instantiated CUDA graphs, and clean memory. Production includes cold starts, evictions, fragmented KV, new tenants with no cached prefix, and noisy neighbors.
4. **Isolation.** Single-tenant tests omit contention from other models, batch jobs, storage, and network. They also miss shared failure domains such as a node storage link that slows weight loads or KV offload.
5. **What is measured.** A mean or a throughput number can improve while p95 TTFT and TPOT regress. Client-perceived latency includes network, proxy buffering, tokenization, and post-processing; engine-side numbers may stop at token emission. Report both boundaries and use goodput at the SLO. [Observability & Profiling](ai-inference-observability-profiling.md) covers timer boundaries and percentile aggregation in depth.
6. **Environment drift.** Driver, engine, kernel, precision, model revision, and clock or thermal state all matter. A result without those recorded is not reproducible.

**Queueing intuition (illustrative).** In a simple single-server queue with random arrivals and service times, mean waiting time before service grows as `ρ ÷ (1 − ρ)` times mean service time for utilization `ρ`. At 50% utilization the wait is about one service time; at 80% it is four; at 90% it is nine; at 95% it is nineteen. Real LLM schedulers batch and manage memory, so this is intuition rather than a model of your engine, but the shape is right and real service-time variability makes tails worse. A test at closed-loop concurrency that only ever reaches 60% utilization looks comfortable; production arriving at 15% above the tested capacity can turn a small latency increase into multi-second queues. Utilization is not headroom; latency is a leading indicator of saturation.

| Stage of evidence | What it can tell you | What it misses | Gate before trusting it |
|---|---|---|---|
| **Microbenchmark** (kernel, engine, fixed batch) | Relative speed of one path; regression against a baseline | Real prompt mix, queueing, cache state, mixed batches | Matrix across prompt and output lengths, concurrency, and precision; compare to baseline |
| **Single-tenant load test** with replayed traces | Goodput, TTFT/TPOT tails, KV pressure, capacity knee, admission limits | Noisy tenants, cold caches, network and downstream effects, real arrival bursts | Open-loop fixed rate; p95/p99 at the SLO; state documented and reset between runs |
| **Shadow or traffic tee** | Real input distribution and output/quality differences | Stateful caches and side effects; duplicated writes; inflated hit rates if caches are shared | Copy only what is safe; compare outputs and scores, not only latency |
| **Canary by version** against a concurrent control | Real traffic with real failure modes at limited blast radius | Sampling noise, shared failure domains, time-of-day effects | Representative population, per-version metrics, SLO and quality gates, automatic rollback |
| **Production continuous profiling** | Actual SLO burn, saturation, drift, slow tenants and slices | Causality without traces and change history | Traces correlated with deploys; alerts on symptoms and imminent saturation |

**Practical profiling stack.** At the request level, trace gateway, queue, prefill, each decode gap, and detokenization, tagging model, precision, engine version, prompt length bucket, output length bucket, and cache-hit status. At the engine level, use exposed metrics and logs: vLLM's documentation includes a production metrics reference; exact metric names and availability vary by version. At the GPU level, use telemetry for utilization, memory, power, and clock, and profilers such as Nsight Systems, Nsight Compute, or the PyTorch profiler for kernel-level questions. At the system level, correlate deployments and configuration changes with dashboards. [Observability & Profiling](ai-inference-observability-profiling.md) goes deeper on tools and diagnosis; the Google SRE monitoring and canary chapters in the sources explain symptoms versus causes and representative canaries.

**Lab.** Take a benchmark result you trust and list five ways its traffic or environment differs from production. Then design one open-loop replay test with p95 gates and a canary plan against a control. Run the deterministic load generator in `labs/ai/inference-load-test/` (the companion to the [Napkin Math](ai-inference-napkin-math.md) cost-calculator lab) and compare a closed-loop concurrency run with open-loop load offered at the closed-loop run's **emergent request rate**, recording offered and achieved rates separately.

**Key idea:** benchmark the distribution, state, and SLO you will actually serve; validate changes with a representative canary against a concurrent control, not with a mean from a friendly test.

## Take-Home and Case-Study Patterns

Take-home exercises and case-study interviews are common in hiring for inference, platform, and solutions-architecture roles. The formats below are practice patterns synthesized for this book, not actual employer questions or leaked assessments. Evaluators judge reasoning and evidence, not how many product names you cite.

| Format | What it tests | Common trap | Strong response |
|---|---|---|---|
| **Napkin capacity and cost memo** — given workload and SLO, estimate memory, hardware, and unit cost | Assumption discipline, arithmetic, judgment | Quoting peak TFLOPS or ignoring KV and output growth | Labeled assumptions; weights and KV ledger; concurrency ceiling; effective compute/bandwidth; goodput; sensitivity to peak factor and length; clear "what would change the answer" |
| **Serving design** — multi-tenant gateway, RAG platform, or model fleet | Architecture, mechanisms, failure behavior | Box soup with no admission, isolation, or rollback | Request path and control plane; routing and caching policy; per-tenant budgets; overload behavior; metrics; rollout and failure domains |
| **Debug or optimize a repository** — slow or out-of-memory service | Measurement method and debugging | Guessing, flipping flags, changing several variables at once | Reproduce; baseline; trace queue vs prefill vs decode vs memory; one change at a time; before/after on latency, throughput, memory, and quality; state noise and rollback |
| **Benchmark critique** — given a results table, find the flaws and design the next experiment | Experimental judgment | Accepting means, short prompts, or closed-loop numbers at face value | Compare traffic mix, concurrency, cache state, hardware; ask for tails and goodput; propose a matrix and a canary |
| **Build versus buy or model-selection memo** for a decision-maker | Economics and communication | Knee-jerk "self-host is cheaper" or "just use the API" | Five numbers; break-even with utilization; hidden operating costs; quality and vendor risk; staged path with measurable triggers |
| **Incident role-play or postmortem** | Mitigation, prioritization, communication | Jumping to root cause while users are still failing | Confirm impact; declare roles; stabilize; preserve evidence; timeline; contributing causes; owned prevention actions |

**A 90-minute answer skeleton for a design take-home.** Spend 0–10 minutes restating the goal, users, workloads, SLOs, constraints, and assumptions. Spend 10–25 on the napkin model: tokens, calls, arrivals, concurrency, weights, KV, compute, bandwidth. Spend 25–45 on the architecture and the mechanisms that address the binding resource. Spend 45–60 on failure modes, overload, rollout, and observability. Spend 60–75 on cost, alternatives, and what you would measure first. Spend 75–90 writing the one-page summary, checking units and arithmetic, and naming what you did not measure. For asynchronous take-homes, deliver a reproducible artifact: one diagram, one capacity spreadsheet or script, one short memo, and an appendix of assumptions and sources. A clean, honest model that identifies its own weak assumption beats an impressive-looking model with hidden ones.

**Lab.** Pick one prompt from the [Production System Design](ai-inference-system-design.md) prompts, set a 35-minute timer, and produce a one-page memo plus one diagram. Then score it with the rubric in that chapter and list the first experiment you would run.

**Key idea:** in a take-home, the model of the system is the deliverable; show the arithmetic, the failing case, and the experiment that would change your mind.

## Inference and Solutions Architect Question Bank

Concise outlines for closed-book practice, not model answers. Give each aloud in 60–90 seconds, then check the linked chapter. Full model answers for serving fundamentals live in the [Staff LLM Inference guide](ai-staff-llm-inference.md); full designs are in [Production System Design](ai-inference-system-design.md).

| Question | Answer outline | Go deeper |
|---|---|---|
| **1. Walk me through an LLM call from HTTP request to streamed token.** | Auth, quota, chat template, tokenization → admission to scheduler → prefill → first token → decode loop with growing KV → incremental detokenization over server-sent events; name where TTFT and TPOT accrue. | [Life of an LLM Call](ai-inference-life-of-a-call.md), [Gateway & Streaming](ai-inference-gateway-serving.md) |
| **2. What determines TTFT versus TPOT, and which levers move each?** | TTFT (arrival to first visible token) is tokenization, queue, prefill, post-prefill first-token work (sampling, detokenization, buffering, delivery), and network; TPOT is batch shape, memory traffic, and per-token decode/sampling work. Prefix caching cuts prefill work and TTFT. **Chunked prefill primarily protects running streams' ITL** by spreading a long prompt across iterations; it does not reduce total prefill work and **may lengthen the new prompt's TTFT**. The iteration token budget sets the trade: in the scheduling example, budgets of 512 and 2,048 tokens traded ~36 ms versus ~143 ms tail ITL for running chats while single-prompt TTFT stayed ~0.31–0.32 s; smaller budgets help ITL, larger ones help TTFT and GPU efficiency. Continuous batching, quantized weights/KV, and speculative decoding (when decode is underutilized) help TPOT/throughput, with batch-size tail costs. Name the SLO tradeoff and measure it under open-loop load: sweep the iteration budget and compare TTFT p95/p99 for new prompts, ITL p95/p99 for running streams, goodput meeting both SLOs, prefill/decode tokens per iteration, and GPU efficiency. | [Scheduling & Concurrency](ai-inference-scheduling-concurrency.md), [Optimization Playbook](ai-inference-optimization.md) |
| **3. Why is decode memory-bandwidth-bound, and what changes with batching?** | Each step reads weights plus KV; at small batch, arithmetic intensity is low. Batching amortizes weight reads and raises intensity toward the roofline ridge; KV reads and compute then grow, so TPOT can rise while aggregate throughput improves. Capacity is goodput. | [Napkin Math](ai-inference-napkin-math.md), [KV Cache Management](ai-inference-kv-cache.md) |
| **4. Size the KV cache for 32 layers, 8 KV heads, head dimension 128, BF16. What fits on an 80 GB GPU with 16 GB of weights?** | `2 × 32 × 128 × 8 × 2 = 131,072 B = 128 KiB` per token; 32K tokens = 4 GiB per sequence. With 16 GB weights and, say, 12 GB workspace and reserve, about 52 GB remains: roughly 12 sequences at full 32K (≈4.3 GB each), or many more at average context. State output growth and block rounding. | [KV Cache Management](ai-inference-kv-cache.md), [Napkin Math](ai-inference-napkin-math.md) |
| **5. FlashAttention, PagedAttention, and prefix caching: what does each solve?** | FlashAttention is exact IO-aware attention that tiles on-chip and avoids materializing the full score matrix; it does not remove KV or quadratic FLOPs. PagedAttention manages KV in blocks, reducing waste and enabling sharing; it is memory management, not compression. Prefix caching reuses computed KV for identical prefixes under an exact key. | [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [KV Cache Management](ai-inference-kv-cache.md) |
| **6. A 70B model is using 120 GB of VRAM and is still slow. Diagnose it.** | BF16 weights alone are about 140 GB, so check dtype and topology first. A slow single stream is bounded by weights plus KV traffic over memory bandwidth; long context and batch make KV reads dominant. Slow first token points to prefill compute or queue. Then choose the matching lever and validate. | [Production System Design Case 2](ai-inference-system-design.md), [Optimization Playbook](ai-inference-optimization.md) |
| **7. How would you serve 500 concurrent users on 4×H100s without going broke?** | Convert users to arrivals and in-flight work with think time; gather the joint prompt/output distribution, not p50/p95 marginals; ledger weights, KV, workspace, headroom; compute the **prefill-compute and decode-bandwidth ceilings together** against peak demand; admit on token budgets; use prefix caching, output caps, validated FP8 KV where it helps, and plan failure domains. Case 1 (30 s think, mean 1,340-token prompts) shows four H100s cannot prefill 13.2 req/s for its mix; Napkin Math ledger L1 (180 s think, 1,000-token mean prompt, 80% achieved bandwidth) is the lighter, feasible-but-tight row at 2× peak (~49% prefill share). State which workload row you were given; size by the binding ceiling and priced goodput, not user count. Report cost per million tokens and per successful task. | [Production System Design Case 1](ai-inference-system-design.md), [Napkin Math](ai-inference-napkin-math.md) |
| **8. Design routing and admission for a multi-tenant gateway with prefix caching.** | Soft cache-aware scoring: saved prefill versus queue delay and KV pressure; spill over when affinity would overload a replica. Per-tenant concurrency and KV budgets; cache key includes exact tokens, model/version, adapter, precision; private prefixes tenant-scoped; choose queue, `429`, or degrade explicitly. | [Production System Design Case 3](ai-inference-system-design.md), [Gateway & Streaming](ai-inference-gateway-serving.md) |
| **9. When does prefill/decode disaggregation help, and what does it not fix?** | It helps when long prefills interfere with decode latency or phases need different hardware and scaling. Costs: KV transfer bandwidth and latency, pool imbalance, placement and partition failure modes. It does not reduce total KV bytes. Verify fabric bandwidth against the transfer time budget. | [Distributed Inference & Parallelism](ai-inference-distributed.md), [Production System Design Case 5](ai-inference-system-design.md) |
| **10. Why did INT4 quantization not make serving four times faster?** | Weight-only quantization shrinks memory and decode read traffic, helping memory-bound small-batch decode when fused dequant kernels are efficient. It does not accelerate compute-bound prefill, leaves KV traffic unchanged, may add dequant overhead, and risks quality on sensitive slices. Gate on quality and measure the actual bottleneck. | [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md), [Optimization Playbook](ai-inference-optimization.md) |
| **11. What changes when you serve a mixture-of-experts model?** | Memory uses total parameters (all experts resident); compute uses active parameters; tail is sensitive to expert routing imbalance and all-to-all. Small batches underutilize experts. Compare whole-fleet cost and benchmark per-expert load and stragglers. | [Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md) |
| **12. A customer wants four times the traffic in 60 days at flat cost. What do you propose?** | Start with measured goodput and unit economics at the SLO. Rank levers by effort and impact: prompt and output hygiene, prefix caching, batching and admission tuning, cache-aware routing, validated quantization, then hardware or topology changes. Give a staged plan with expected gains, quality gates, rollback, and what must be true for each step. | [Optimization Playbook](ai-inference-optimization.md), [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md), [Napkin Math](ai-inference-napkin-math.md) |
| **13. A benchmark says 30% faster, yet production p95 regressed. What do you check?** | Compare traffic mix, prompt and output lengths, concurrency, cache state, and hardware between benchmark and production. Check for a representative canary against a concurrent control, mean-versus-tail gates, and a changed kernel, precision, or default. Roll back the pinned bundle, then run a length and concurrency matrix. | [Profiling Test Versus Production](#profiling-test-versus-production), [Observability & Profiling](ai-inference-observability-profiling.md) |
| **14. At 03:00, p95 TTFT is burning the error budget. What are your first fifteen minutes?** | Confirm impact and affected routes and tenants; check recent changes; declare roles and a timeline; stabilize by rolling back, disabling a flag, shedding batch traffic, or tightening admission; preserve traces, KV, queue, and hardware evidence; then diagnose and communicate. | [Incident Response Flow](ai-inference-system-design.md), [Production AI Interview Questions](ai-production-interview-questions.md) |
| **15. Self-host or API? What five numbers drive the call?** | Tokens per call, calls per successful task, peak concurrency, memory and hardware fit, cost and time per task. Then utilization and break-even, hidden operating costs and on-call, quality and vendor risk, and the option to stage or exit. | [Module 5](#module-5-napkin-maths-for-model-costs), [Napkin Math](ai-inference-napkin-math.md) |

**How to drill.** Cycle through the bank in sets of five, answering aloud before checking the outline. For any question you miss, name the missing quantity or mechanism and re-answer the linked design prompt after 48 hours. In solutions-architect rounds, practice drawing the diagram while speaking and ending with a recommendation, a cost or risk statement, and a next step; interviewers remember clear tradeoff framing longer than a list of features.

## Capstone Presentation Rubric

The [overview](ai-inference-overview.md) describes an optional end-of-book capstone: design, build, profile, and defend a small open-model inference service under an explicit SLO and budget. The rubric below expands five equally weighted dimensions into descriptors you can score yourself against. Use it to rehearse the defense and to spot gaps before you present; a capstone is a portfolio project, not a formal examination.

| Dimension (20% each) | Exemplary (4) | Adequate (3) | Weak (1–2) |
|---|---|---|---|
| **Problem framing and SLOs** | Workload classes, token distributions, separate TTFT/TPOT/tail/quality/cost targets, measurement boundary, non-goals, and constraints stated crisply and used throughout | Goals and metrics present, some assumptions vague or unstated | No measurable SLO; "fast and cheap"; users equated with concurrency |
| **Quantitative correctness** | Memory ledger, effective compute and bandwidth, concurrency, and cost are derived with labeled assumptions and checked against measurements; sensitivity shown | Main arithmetic right, some terms or overheads omitted | Peak specs quoted as achievable; KV or output growth forgotten; units inconsistent |
| **Measured evidence** | Baseline and instrumentation; at least one bottleneck experiment tied to the binding resource with before/after latency, throughput, memory, and a quality check; noise or variance acknowledged | Measurements exist but are thin, mean-only, or not tied to a clear hypothesis | Screenshots, vendor numbers, or a demo without a baseline |
| **Tradeoff and failure reasoning** | Alternatives rejected with reasons; names what breaks first at higher load or longer context; rollout and rollback are concrete and were rehearsed | Some tradeoffs and failure modes named, plans sketchy | One design defended as obviously best; no overload or rollback story |
| **Communication and reproducibility** | Clear narrative, one diagram, one chart that proves the key decision; another engineer could reproduce the setup; limitations and next experiment stated | Understandable but missing reproduction steps or limitations | Reads like a feature pitch; hides unknowns; cannot explain its own numbers |

**Ten-minute defense outline.** (1) Problem, workload, SLO, and non-goals, 1 minute. (2) Workload numbers and the memory and capacity ledger, 2 minutes. (3) Architecture and why each component exists, 2 minutes. (4) The bottleneck experiment: hypothesis, instrumentation, change, before/after, and quality evidence, 2.5 minutes. (5) Failure modes, overload behavior, and rollback, 1.5 minutes. (6) Cost, alternatives, limitations, and next experiment, 1 minute. Show one chart that would change a skeptic's mind and state plainly which numbers are measured versus modeled. Expect questions such as "why this precision?", "what happens to p95 at twice the traffic?", "how do you know quality did not regress?", "what did you try that failed?", and "what would you do with another week?" Rehearse those answers aloud; the [Production System Design rubric](ai-inference-system-design.md) is useful for scoring the design content, and [Observability & Profiling](ai-inference-observability-profiling.md) helps you present evidence cleanly.

## Readiness Checklist

Use this as a self-audit before interviews or a capstone defense. An unchecked box points to a chapter to revisit; a checked box should be provable with an artifact or a whiteboard derivation.

**Foundations and napkin math**

- [ ] I can derive weights, KV per token, per-request memory, FLOPs, and bandwidth lower bounds on a whiteboard.
- [ ] I can convert users, think time, and task durations into in-flight requests and peak load using Little's Law.
- [ ] I can explain why decode is usually memory-bandwidth-bound and prefill usually compute-bound, and how batching shifts the balance.
- [ ] I can compute cost per request, per million tokens, and per successful task with labeled assumptions.

**Serving mechanics**

- [ ] I can explain continuous batching, chunked prefill, paged KV, prefix caching, and speculative decoding, and which metric each moves.
- [ ] I can describe when tensor, data, expert, or pipeline parallelism and P/D disaggregation help, and their failure modes.
- [ ] I can state what quantization does to memory, bandwidth, compute, and quality, and how I would gate it.
- [ ] I can point to a measured before/after optimization tied to a diagnosed bottleneck, not just a configuration change.

**Production and operations**

- [ ] I can design admission, routing, retries, fallback, and per-tenant isolation with explicit overload behavior.
- [ ] I can list what breaks first at 2× traffic, 4× context, one lost replica, a cold cache, or a slow network link.
- [ ] I can walk through the first fifteen minutes of an incident and write a blameless postmortem with owned actions.
- [ ] I can name what a benchmark misses and design a representative canary against a concurrent control.
- [ ] I have traced one real request end to end and separated queue, prefill, decode, tokenization, and network time.

**Career and communication**

- [ ] I can present a ten-minute capstone with an SLO, a capacity model, measured evidence, tradeoffs, and limitations.
- [ ] I can answer "self-host or API?" or "four times the traffic at flat cost?" with numbers and a staged plan.
- [ ] I can state honestly what I have not measured and the next experiment I would run.

If most boxes are checked, you are ready to practice under time pressure with the [Production System Design](ai-inference-system-design.md) prompts, the [Staff LLM Inference guide](ai-staff-llm-inference.md) scenarios, and the [Production AI Interview Questions](ai-production-interview-questions.md) bank. If several are open, pick one measured project and one chapter per week rather than reading everything passively.

## Sources and Further Reading

The sources below are primary references for the mechanisms discussed in this part: reliability and measurement practice, the serving-systems papers behind continuous batching and paged KV memory, and tokenizer tooling. Engine metrics, tokenizers, and serving systems change; verify specifics against the versions you use.

- [Google SRE Book, Chapter 6: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) — the four golden signals, symptoms versus causes, tail latency, and saturation as leading indicators.
- [Google SRE Workbook, Chapter 16: Canarying Releases](https://sre.google/workbook/canarying-releases/) — representative canary populations, per-version metrics, and why synthetic load and before/after comparisons miss stateful effects.
- [Yu et al., "Orca: A Distributed Serving System for Transformer-Based Generative Models" (OSDI 2022)](https://www.usenix.org/conference/osdi22/presentation/yu) — iteration-level scheduling and selective batching, an origin point for continuous batching.
- [Kwon et al., "Efficient Memory Management for Large Language Model Serving with PagedAttention" (SOSP 2023)](https://arxiv.org/abs/2309.06180) — paged KV memory, sharing, and the serving bottleneck it addresses.
- [vLLM documentation: Production Metrics](https://docs.vllm.ai/en/stable/usage/metrics/) — the metrics a production serving engine exposes; consult the version you run for exact names and semantics.
- [Zhong et al., "DistServe: Disaggregating Prefill and Decoding for Goodput-optimized Large Language Model Serving" (OSDI 2024)](https://arxiv.org/abs/2401.09670) — prefill/decode interference and co-designing resources and parallelism under TTFT and TPOT constraints.
- [openai/tiktoken](https://github.com/openai/tiktoken) — a fast byte-pair-encoding tokenizer for OpenAI models; a reminder that token counts and token economics are tokenizer- and model-specific.
