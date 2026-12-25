# MLOps for ML and LLM Systems — Interview Guide

## Table of Contents
1. [What MLOps Interviews Test](#what-mlops-interviews-test)
2. [The ML/LLM Lifecycle](#the-mlllm-lifecycle)
3. [Registries and Reproducibility](#registries-and-reproducibility)
4. [Experiment Tracking](#experiment-tracking)
5. [CI/CD/CT for ML and LLM Systems](#cicdct-for-ml-and-llm-systems)
6. [Feature and Embedding Pipelines](#feature-and-embedding-pipelines)
7. [Evaluation Gates: Offline and Online](#evaluation-gates-offline-and-online)
8. [Deployment Patterns](#deployment-patterns)
9. [Rollback](#rollback)
10. [Worked Example: Shipping a Model + Prompt Change](#worked-example-shipping-a-model--prompt-change)
11. [Monitoring and Drift](#monitoring-and-drift)
12. [Feedback Loops and Labeling](#feedback-loops-and-labeling)
13. [Incident Response and Runbooks](#incident-response-and-runbooks)
14. [Human Review Operations](#human-review-operations)
15. [GPU, Capacity, and Autoscaling Basics](#gpu-capacity-and-autoscaling-basics)
16. [Model Optimization](#model-optimization)
17. [Security, Access Control, and Cost Attribution](#security-access-control-and-cost-attribution)
18. [Common Anti-Patterns](#common-anti-patterns)
19. [Common Interview Questions](#common-interview-questions)
20. [Final Checklist](#final-checklist)

---

> **Interview framing**: MLOps is the discipline of shipping model-driven systems that can be **reproduced, evaluated, deployed safely, observed, and rolled back**. For LLM systems the same discipline applies, but the "model" is often a bundle: **prompt + model version + retrieval index + tools + guardrails**. If you can't version and roll back that whole bundle, you don't have MLOps — you have hope.

> **Read alongside:** [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) covers the statistical design behind online tests (estimands, power/MDE, guardrails, non-inferiority, sequential monitoring, interference); [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) covers variance, covariance, log loss, and calibration math. For delayed labels, backtesting, and non-chat applied ML systems, see [Applied ML System Design](ai-ml-system-design.md); for training-side memory, parallelism, and checkpointing, see [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md).

## What MLOps Interviews Test

MLOps interviews test whether you can operate a model safely after the notebook stage. The focus is not a particular tool; it is whether you can make results reproducible, releases reversible, and production quality observable.

| Signal | What good looks like |
|--------|----------------------|
| Lifecycle thinking | You connect data → training/eval → registry → deployment → monitoring → feedback |
| Reproducibility | Any past result can be rebuilt from versioned inputs, code, config, and seeds |
| Safe delivery | Nothing reaches users without passing gates; rollout is gradual; rollback is rehearsed |
| Observability | You monitor quality (not just uptime) and can attribute cost and regressions |
| Pragmatism | You automate what hurts, keep humans where judgment is required, and avoid tooling theater |

## The ML/LLM Lifecycle

Before a model reaches users, it moves through a loop: prepare data, build a candidate, evaluate it, store it, roll it out, watch it, and feed what you learn back into the next version. A model is never truly “done” — data, users, and upstream providers change — so this lifecycle is what keeps quality from quietly decaying. The table below maps the same stages for classical ML and LLM applications.

```mermaid
flowchart LR
    A[Data sources] --> B[Versioned datasets] --> C[Train / prompt / index build]
    C --> D[Offline evaluation] --> E{Gate}
    E -->|pass| F[Registry] --> G[Shadow / canary / A-B] --> H[Production]
    E -->|fail| C
    H --> I[Monitoring + feedback] --> J[Labeling + error analysis] --> B
    H -.rollback.-> F
```

| Stage | Classical ML | LLM application |
|-------|--------------|-----------------|
| Artifact | Trained weights + features | Prompt/config + base model pin + index snapshot + tool schemas |
| "Training" | Fit on labeled data | Prompt iteration, fine-tuning, or index construction |
| Evaluation | Held-out metrics | Golden sets, rubric/LLM-judged evals, task success |
| Deploy unit | Model version | The whole versioned bundle, promoted together |
| Retraining trigger | Scheduled / drift | Prompt change, model upgrade, index rebuild, eval regression |

The key interview line: **in LLM systems, a "release" is a bundle, not a file.** A prompt change without an index change can still regress; both must move through the same pipeline.

## Registries and Reproducibility

A registry is a versioned catalog of the ingredients behind a result: the data, the model, the prompts, and the search index. Reproducibility means you can rebuild a past result from those records, like cooking the same dish again because you wrote down the exact recipe and sources — it turns “we think this version is better” into something you can prove.

### The Five Registries (Conceptual)

| Registry | Stores | Why it matters |
|----------|--------|----------------|
| Data | Immutable dataset snapshots, schemas, lineage, consent/PII tags | "What did we train/evaluate on?" |
| Model | Weights or provider model pins, signatures, metrics, owner | Promotion and rollback unit |
| Prompt | Templates, variables, version, eval results, approver | Prompts are code — review and roll them back like code |
| Index | Embedding model version, chunking config, source snapshot, build ID | Retrieval behavior changes when any of these change |
| Feature (if applicable) | Feature definitions, transformations, online/offline parity version | Prevents training/serving skew |

### Reproducibility Checklist

A result is reproducible when you can name: **code commit + dependency lock + data snapshot + config/hyperparameters + random seeds + hardware/runtime notes + eval set version**. For LLM apps: base model identifier and date, decoding params (temperature, top-p, max tokens), full prompt template, retrieval config (top-k, reranker version), and tool schemas. If a provider silently updates a model, your pin and your eval baseline are what detect it.

## Experiment Tracking

Experiment tracking is the lab notebook of model development: every run records what changed, which data it saw, and how it scored. Without it, comparisons are unreliable — a higher score may just mean a different eval set or a lucky sample, not a real improvement.

Track every run with: parameters, dataset/index version, metrics (quality, latency, cost), artifacts (outputs on a sample set), and a link to the code commit. Practical rules:

- Compare runs on the **same frozen eval set**; never trust a metric without its dataset version.
- Log *failure slices*, not just aggregates — a flat average hides the regression on one language or intent.
- For prompt experiments, store full input/output traces on a sample so a reviewer can diff behavior, not just scores.
- Promote the winner by referencing its run ID; the registry entry should point back to the experiment.

## CI/CD/CT for ML and LLM Systems

CI, CD, and CT are automation loops for shipping changes safely: continuous integration checks every change, continuous delivery releases approved changes gradually, and continuous training rebuilds the model or index when new data justifies it. Think of a conveyor belt with an inspector at each station — nothing reaches users because someone remembered to run a notebook.

| Stage | Runs | Typical checks |
|-------|------|-----------------|
| CI (every change) | Unit tests, prompt/template lint, schema validation, small smoke eval | Tool contracts, JSON output parses, retrieval returns expected IDs on fixtures |
| CD (on merge/approval) | Full offline eval, package bundle, staged rollout | Quality gate vs baseline, cost/latency budget, safety suite |
| CT (continuous training) | Scheduled or trigger-based rebuild | New labels, drift threshold, new base model, index refresh |

Design points worth stating in an interview:

- **The eval suite is part of CI.** A prompt tweak that can't be evaluated automatically is not shippable.
- Keep a **fast gate** (minutes, small sample) for iteration and a **full gate** (larger, slower) before promotion — otherwise people bypass the pipeline.
- Triggers for CT should be explicit: data volume/drift thresholds, scheduled cadence, or a detected provider model change — not "whenever someone remembers."
- Infrastructure as code and immutable artifacts: the thing you tested is the thing you deploy.

Retraining triggers and validation often depend on delayed labels, retrospective holdouts, and backtesting; [Applied ML System Design](ai-ml-system-design.md) covers those and non-chat decision systems.

## Feature and Embedding Pipelines

A feature is an input signal a model uses, like a customer's average order value; an embedding is a list of numbers that captures meaning, so similar texts land near each other. A pipeline turns raw data into those inputs repeatably — and if training and serving compute them differently, or an index mixes embedding models, quality can degrade without any obvious error.

**Classical features:** define transformations once and reuse them offline and online (feature store or shared library) to prevent training/serving skew. Validate schema and distributions at ingestion; late or missing features need a defined default, not a silent null.

**Embeddings/indexes:** treat the index as a built artifact with a pipeline:

1. Ingest → clean/dedup → chunk (versioned chunking config) → embed (pinned model) → build → validate → publish atomically.
2. Publish by **alias swap** (e.g., `index_v42` behind a stable alias) so rollback is instant and readers never see a half-built index.
3. Changing the embedding model or chunking means a **new index and backfill**, not an in-place mutation — vectors from different models are not comparable.
4. Freshness: choose incremental upserts vs full rebuilds, and record source snapshot IDs so you can answer "why did this document's answer change?"

## Evaluation Gates: Offline and Online

An evaluation gate is an automatic checkpoint a new version must pass before moving forward, like a quality inspector on an assembly line. Offline gates run on fixed test data before release; online gates measure real user outcomes afterward. Together they stop a single average score from hiding a serious failure.

| Layer | Examples | Gate behavior |
|-------|----------|---------------|
| Component | Retrieval recall@k, reranker normalized Discounted Cumulative Gain (nDCG), tool-call accuracy, automatic speech recognition (ASR) word error rate (WER) | Block if below threshold on any critical slice |
| Task quality | Groundedness, citation precision, exact match/F1, rubric-graded answers | Block on regression vs current production baseline |
| Safety/policy | Personally Identifiable Information (PII) leakage, jailbreak suite, toxicity, refusal correctness | Hard block; no "ship and fix" |
| Operational | p95 latency, tokens/request, cost/1k requests, error rate | Block or require explicit sign-off |
| Online | A/B on acceptance rate, resolution rate, escalation, revenue/CSAT | Promote only on statistically credible wins |

Rules that make gates real: version the golden set and protect it from training contamination; calibrate any LLM-as-judge against human labels and re-check periodically; define **slice-level** gates (language, tenant tier, intent) so averages can't hide harm; and record who can override a gate and why.

**Read next:** designing the test behind a gate—estimand, MDE, guardrail non-inferiority, sequential looks, and interference—is covered in [Experimentation & Causal Inference](ai-experimentation-causal-inference.md); the underlying variance/covariance and calibration math is in [Mathematics, Probability & Statistics for ML](ai-math-foundations.md).

## Deployment Patterns

Deployment patterns expose a new version to reality without betting everything at once: a copy of traffic, a small slice of users, or a controlled experiment. Each pattern trades cost and complexity for evidence, and limits the blast radius if the new version misbehaves.

| Pattern | How it works | Use when | Main risk |
|---------|--------------|----------|-----------|
| Shadow | New version sees copied traffic; output logged, not shown. For agents, writes must be mocked/disabled or run in a separate non-production environment (see below) | Validating quality/cost on real inputs | Doubles inference cost; PII handling of mirrored traffic; agents can duplicate tool calls or cause real side effects if writes are not blocked |
| Canary | 1–5% of users get the new bundle; watch gates | Default for most releases | Small samples miss rare failures; needs good metrics |
| Blue-green | Two full environments; switch traffic atomically | Need instant cutover/rollback | Capacity cost of two stacks; stateful index/session cutover |
| A/B | Randomized split measuring a business metric | Choosing between two good options on outcomes | Needs traffic and time for significance; metric selection bias |

For LLM bundles, canary the **whole bundle** (prompt + model + index alias) together; otherwise you can't attribute a regression. Keep the previous bundle hot for the rollback window.

A/B is a designed experiment, not just a traffic split: power/MDE, guardrails, non-inferiority, peeking, and interference are covered in [Experimentation & Causal Inference](ai-experimentation-causal-inference.md).

### Shadowing Agents Without Side Effects

A text model in shadow only produces an answer; an agent in shadow also produces **tool calls**. If the shadow agent can execute those calls against production, the "shadow" can issue a second refund, send another email, or change an account for a request the live agent is already handling. The default rule is therefore: **shadow agents must use mocked/disabled writes or run in a separate non-production environment**; copied live traffic must never issue real refunds, emails, account changes, or other external effects. Enforce this at the tool, egress, and credential layers — deny production write scopes to the shadow, allow-list destinations, and give it separate service accounts — rather than relying on a prompt instruction, a feature flag, or a "dry-run" argument chosen by the model. [Safety](ai-safety.md) covers tool authorization and least privilege; [Agent Harness](ai-agent-harness.md) covers intent, idempotency, and durable side effects.

- **Mock writes and mediate reads.** Point write-capable tools at stubs that record intended calls and return fixtures; use record/replay or synthetic inputs where realistic traffic is not required. If the shadow must read live data, use read-only credentials with rate limits and data-scope restrictions, and never share credentials, queues, webhooks, idempotency keys, or state stores with the live agent. Review each tool for hidden effects: payments/refunds, email/SMS, account and order mutations, ticket updates, calendar invites, file/config writes, and code or infrastructure changes are all writes, even when the tool name says "sync" or "update".
- **Watch duplicated tool calls and retries.** Replaying copied traffic next to the live agent means the same request may trigger identical reads and side-effecting calls in both paths, and retries multiply the count. Deduplicate by request/trace/operation ID, prefer captured responses over live calls, and make sure shadow and live cannot both claim the same effect; if a write is recorded rather than executed, audit the intended call against the live outcome. Track blocked write attempts, tool-call diffs, retries, queue contention, and rate-limit consumption: a shadow that steals production read quota or causes duplicate notifications is an incident even when no write committed.
- **Treat mirrored traffic as production data.** Copies can carry credentials, tokens, PII, payment details, and tenant-confidential content. Replay only where policy and consent allow; minimize, redact, or tokenize sensitive fields before the shadow path; keep shadow logs, traces, and fixtures in the approved region, access control, and retention class; and delete on the same schedule as production. Use separate shadow secrets rather than copying live credentials, never log raw prompts, tool arguments, or results to broad dashboards, and restrict who can inspect shadow data.
- **Evaluate task success without an authoritative production write.** Do not score the shadow by "the refund was paid" or "the account changed" — it must not have been. Evaluate what it *would* have done: whether the proposed tool calls and arguments are correct (amounts, recipients, IDs, date ranges), whether required approvals and confirmations were respected, whether policy checks passed, and whether the mocked or simulated state transition reaches the task goal. Compare proposed actions against the live authoritative outcome where available or against labeled expected outcomes, with rubric graders calibrated to human labels, simulated-state assertions, and sampled human review. Report decision/plan quality, policy compliance, and predicted outcome separately from online outcomes such as resolution rate, CSAT, or revenue, which shadow cannot measure; test those in a bounded canary with real writes, a kill switch, caps, and compensating rollback. Label shadow-derived success rates as proxy estimates.

## Rollback

Rollback is the “undo button” for production: return users to the last known-good version when a release misbehaves. For ML and LLM systems that means more than old code — prompts, indexes, and provider model versions must move back together, and the process only counts if you have rehearsed it.

- Roll back the **bundle**, not just weights: prompt version, model pin, index alias, tool schemas, guardrail config.
- Triggers: eval-gate breach in canary, quality-proxy drop (acceptance, groundedness sample), error/latency SLO burn, cost spike, safety incident.
- Mechanics: alias swap for indexes, config/flag flip for prompts and routing, previous deployment kept warm until the window closes.
- Data caution: if the new version wrote data (labels, user-visible artifacts, fine-tunes), define whether rollback also reverts or quarantines it.
- Rehearse it. An untested rollback is a plan, not a capability.

## Worked Example: Shipping a Model + Prompt Change

Scenario: support copilot moves to a new base model and a rewritten system prompt. The safe path:

| Step | Action | Evidence produced |
|------|--------|-------------------|
| 1. Pin and diff | New bundle ID: model pin, prompt v18, same index alias, same tools | Reviewable diff of prompt + config |
| 2. Fast CI | Contract tests, JSON/tool-schema validation, 50-case smoke eval | Pass/fail in minutes |
| 3. Full offline gate | 2,000-case golden set, sliced by language/intent/tenant tier; safety suite; cost and p95 budget | Gate report vs production baseline |
| 4. Shadow | 24h mirrored traffic, with agent writes mocked/disabled; compare groundedness sample, tool-call accuracy against mocked tools, tokens/request | Shadow dashboard; no user exposure or real side effects |
| 5. Canary | 5% of one tenant tier; auto-halt on SLO burn, quality-proxy drop, or cost anomaly | Canary metrics vs control |
| 6. Ramp | 25% → 50% → 100% with bake time at each step | Signed-off release record |
| 7. Post-release | Watch drift and feedback for a week; keep old bundle warm 72h | Incident-free closeout or rollback |

The interview point: each step exists because it catches a failure the previous step cannot. Offline gates miss live distribution shift; shadow misses user-behavior effects; canary catches those at bounded blast radius.

## Monitoring and Drift

A live model can get worse without any code changing: users ask new questions, inputs shift, and the world moves on from what the model learned. Monitoring is how you notice; “drift” is the mismatch between what the model expects and what it now sees. Uptime can be green while answer quality quietly falls, which is why the signals below go beyond system health.

| Category | Signals | Notes |
|----------|---------|-------|
| Quality proxies | Acceptance/edit rate, thumbs with reasons, escalation/overturn rate, sampled groundedness | The closest thing to "is it still good?" without labels |
| Data drift | Input embedding distribution, language/length mix, new intents, OOV/rare-token rate | Often the leading indicator before quality drops |
| Concept drift | P(outcome \| input) changes: same features, different correct answer | Needs fresh labels; detected via sampled review, not dashboards alone |
| Retrieval health | Zero-result rate, score distribution, index freshness lag, citation coverage | LLM-specific and frequently ignored |
| Latency | Time To First Token (TTFT), tokens/sec, p50/p95/p99 end-to-end, queue wait | Split model time from retrieval/tool time |
| Errors | 4xx/5xx, tool failures, schema-validation failures, timeouts, retries | Track retry storms explicitly |
| Saturation | GPU utilization/memory, key–value (KV) cache pressure, queue depth, concurrency vs quota | Drives autoscaling and load shedding |
| Token cost | Tokens in/out per request, $ per tenant/feature, cache hit rate | Alert on unit-cost anomalies, not just totals |

Alert on **symptoms users feel** (quality proxy, SLO burn) and use drift metrics as diagnostic context; paging on every distribution wiggle creates noise.

## Feedback Loops and Labeling

A feedback loop turns real usage into the next improvement: users accept, edit, or reject outputs, and those signals become labeled examples — human judgments of what should have happened. Those labels become regression tests first and training data later, so you fix whole failure categories instead of chasing anecdotes.

1. Capture implicit signals (accept/edit/reject, copy, escalation) and explicit ones (rating + reason code), always tied to the bundle version that produced the output.
2. Triage by error analysis: bucket failures (retrieval miss, reasoning, format, policy, stale data). Fix the bucket, not anecdotes.
3. Label with clear guidelines, gold questions for reviewer calibration, and inter-annotator agreement checks; adjudicate disagreements.
4. Feed labels into eval sets first (to prevent regressions), then into fine-tuning/prompts when volume justifies it.
5. Protect the loop: dedup, PII scrub, quarantine suspicious coordinated feedback, and keep a frozen holdout so you never grade on your own unchecked outputs.

## Incident Response and Runbooks

An incident is a production event that hurts users, exposes data, or burns money faster than normal operations can absorb. A runbook is the pre-written first-response checklist, so responders are not inventing a plan while the system is on fire; the examples below pair common failures with first moves.

| Severity example | First moves |
|------------------|-------------|
| Safety/privacy breach (leak, cross-tenant data) | Kill switch for the feature/tool; preserve logs; page security/privacy; follow disclosure process |
| Quality regression after release | Halt rollout → roll back bundle → confirm recovery on quality proxies → bisect the bundle diff |
| Provider/model outage or quota exhaustion | Fail over provider/region or degrade (smaller model, cached/read-only mode); communicate status |
| Cost runaway (looping agent, retry storm) | Rate-limit and cap concurrency; disable the offending tool/route; fix idempotency/budgets before re-enable |

A useful runbook entry contains: symptom and detection signal, blast-radius assessment, immediate mitigation (flag/rollback/kill switch), verification steps, owner and escalation path, and a post-incident review that adds an eval case for the failure. **Every incident should leave behind a regression test.**

## Human Review Operations

Some outputs are too uncertain or consequential to ship without a person checking them, so the system routes those cases to a review queue. Human review operations is the discipline of running that queue well — routing, tooling, reviewer quality, and staffing — so verdicts improve the system instead of becoming an expensive rubber stamp.

- Define the queue: what routes there (low confidence, high-impact action, sampled audit, appeals), with explicit service-level agreements (SLAs).
- Reviewer UI shows the evidence (sources, tool calls, model version), captures a structured verdict, and writes labels back to the feedback loop.
- Review quality is measured directly: seeded gold cases with known verdicts (including hard boundary cases), inter-rater agreement with adjudication, overturn/appeal rate, false-approve and false-reject rates by slice, time-to-verdict, and throughput; train and calibrate reviewers continuously.
- Sampling is not a substitute for that measurement: as model metrics improve, re-tune routing so reviewers focus on the uncertain and high-impact band instead of rubber-stamping, but do not simply shrink the sample. Keep a random audit sample of high-confidence and auto-approved cases to estimate residual error and detect drift, check that verdicts actually change thresholds, prompts, or labels, and lower review rates only when online evidence, calibrated confidence, and audit results justify the residual risk.
- Staffing is workload arithmetic, not a headcount guess: start from reviewer-hours of work, then convert through utilization, shrinkage, and interval coverage (see the worked example below).
- Automate the *next* step: verdicts should change prompts, thresholds, or training data — otherwise the queue is a cost center with no learning.

### Staffing: Reviewer-Hours to Headcount

Start with the work content:

`reviewer-hours/day = cases/day × review fraction × average handle hours`

Here `cases/day` is incoming cases for the queue, `review fraction` is the share routed to human review (including sampled audits), and `average handle hours` is measured reviewer time per case in hours — reading evidence, applying the rubric, and recording the verdict. That is **work content**, not headcount: the result is reviewer-hours per day.

Convert work content to paid coverage in stages, choosing definitions so the same time is not counted twice:

- **Productive utilization (`U`):** share of attended shift time actually spent on case work; the remainder is meetings, breaks, coaching, tooling, and queue admin. `attended reviewer-hours = reviewer-hours ÷ U`.
- **Shrinkage (`S`):** share of scheduled hours not attended — paid time off (PTO), sickness, training, attrition gaps, ramp time. `scheduled reviewer-hours = attended reviewer-hours ÷ (1 − S)`.
- **SLA and peak coverage:** a daily total is not a schedule. Staff per interval (hour/shift) against the arrival curve and each queue's SLA, including peak windows, weekends/holidays, and handovers; a peak can need far more concurrent seats than the daily average implies.
- **Concurrent queues and queueing:** expected cases in review at any instant ≈ `arrival cases/hour × handle hours` (Little's Law), which is busy reviewers when each works one case at a time. Bursty arrivals and variable handle time make wait-time SLAs sensitive as utilization approaches capacity, so add headroom using interval-level arrivals or simulation. Separate skill, tenant-tier, or priority queues that run concurrently need their own SLA checks or explicit pooling/cross-training rules, or a small specialized queue starves behind the aggregate. Track backlog, time-to-first-review, and cases in progress alongside throughput.
- **Headcount:** `FTE = scheduled reviewer-hours/week ÷ scheduled hours per FTE per week`, where FTE is a full-time equivalent. Round to whole shifts, add the queueing buffer, and note that part-time schedules, shift length, and ramp time change the mix even when total hours match.

Worked example (illustrative assumptions, not measured values): a 24×7 queue receives 24,000 cases/day, 10% route to human review, average handle time is 5 minutes, productive utilization is 75% of attended time, shrinkage is 10% of scheduled hours, half of daily cases arrive in an 8-hour peak window, and a full-time schedule is 40 scheduled hours/week across 7-day coverage.

| Step | Arithmetic | Result |
|------|------------|--------|
| Review work content | `24,000 cases/day × 0.10 × (5 ÷ 60) h/case` | `200 reviewer-hours/day` |
| Attended hours | `200 ÷ 0.75` | `≈267 attended reviewer-hours/day` |
| Scheduled hours | `267 ÷ (1 − 0.10)` | `≈296 scheduled reviewer-hours/day` |
| Headcount | `296 h/day × 7 days/week ÷ 40 scheduled h/FTE/week` | `≈52 FTE` |
| Peak-window seats | `(1,200 cases ÷ 8 h) × (5 ÷ 60) h = 12.5 busy; 12.5 ÷ (0.75 × 0.90)` | `≈18.5 → 19 scheduled reviewers in the peak window` |

The 200 reviewer-hours/day is not 25 reviewer-shifts (`200 ÷ 8`) or 35 FTE (`200 × 7 ÷ 40`); those figures assume every scheduled hour is attended and productive. After utilization and shrinkage, the work needs about 296 scheduled reviewer-hours/day, or roughly 52 FTE at 40 scheduled hours/week before shift rounding and queueing buffer. Peak coverage is a separate check: the daily total averages about 12.3 scheduled reviewers (`296 ÷ 24`), but the 8-hour peak needs about 18.5 concurrent scheduled seats for expected load. Rounding that to whole shifts — about 19 peak seats and 10 off-peak, where off-peak demand is about 9.3 unrounded — gives about 312 scheduled hours/day, or roughly 55 FTE under these assumptions; a queueing buffer for the wait-time SLA adds more. An evenly spread roster at the 12.3 average would queue during peak and idle elsewhere. Replace these assumptions with measured handle times, arrival curves, and utilization before committing staff.

## GPU, Capacity, and Autoscaling Basics

GPUs are the specialized, expensive hardware that runs trained models, and capacity planning is deciding how much you need before users feel a shortage. Autoscaling adds or removes capacity as load changes, but models can take minutes to load and memory often runs out before compute does, so ordinary web-server signals like CPU are not enough.
For training-side memory, parallelism, and checkpointing, see [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md).

- **Sizing:** concurrency ≈ arrival rate × service time (Little's Law). For LLM serving, memory is often the binding constraint: weights + KV cache scale with concurrent tokens; long contexts can OOM before compute saturates.
- **Throughput vs latency:** bigger batches raise tokens/sec/GPU but add queueing delay; continuous batching in the serving engine is the default, and your job is to set max batch delay and concurrency limits.
- **Autoscaling signals:** scale on queue depth, in-flight requests, and GPU utilization/KV-cache pressure — not CPU alone. Account for cold starts (model load can take minutes): keep warm minimum capacity and pre-pull images/weights.
- **Load shedding:** when saturated, reject or defer low-priority/async work first, cap max tokens/context, and route to smaller models — graceful degradation beats timeouts.
- **Capacity planning:** reserve for peak × failover headroom; a region/provider loss should not turn into a full outage.

## Model Optimization

Model optimization means getting the same useful behavior at lower cost or latency, without quietly sacrificing the quality users care about. The techniques below trade one resource for another — memory, throughput, quality, engineering effort — so measure first and know which trade you are making; lower resource use is not automatically a latency or quality win.

| Technique | What it does | Trade-off / caution |
|-----------|--------------|---------------------|
| Quantization | Lower-precision weights, activations, and/or KV cache → smaller weight/KV footprint and fewer bytes stored or read per step | Fewer bytes ≠ faster requests: actual latency/throughput depends on weight-only vs activation quantization, supported kernels, hardware, batch/context shape, dequantization, memory pressure, and workload mix. Quality loss is model-, layer-, and data-dependent; require task-quality and end-to-end measurements before claiming a win |
| Distillation | Train a small model to imitate a large one on your task distribution | Needs good teacher outputs + evals; narrow-domain wins, broad regressions possible |
| Smaller model routing | Send easy traffic to cheap models | Needs a trustworthy router and sampled quality audits |
| Caching | Exact/semantic response cache, prompt-prefix cache, embedding cache | Correctness scoping, staleness, tenant isolation |
| Batching | Group requests to raise utilization | Latency vs throughput; cap max wait |
| Prompt/context trimming | Fewer input tokens, shorter outputs | Retrieval precision must hold; truncation checks |

### Quantization: When Bytes Become Time

Quantization changes how many bytes are stored and read; it does not by itself guarantee faster requests. Whether it helps latency or throughput depends on what the workload is waiting on and whether the precision change survives quality gates.

- **Storage and bandwidth are inputs, not the result.** Lower precision cuts checkpoint size and bytes moved per step. On a bandwidth-bound step, that can reduce time spent reading weights or KV; it does not directly cut queueing, prefill compute, attention traffic, or non-quantized layers. Savings also matter differently under memory pressure: freeing GPU memory (HBM) can allow larger batches, longer contexts, or more concurrent sequences and raise goodput even if a single request's latency barely moves, while with ample headroom the win may be smaller footprint or cost rather than speed.
- **Weight-only, activation, and KV quantization optimize different things.** Weight-only formats (for example W4A16) primarily cut weight storage and decode weight-read bandwidth; prefill is often compute-bound and may gain little or even slow down once dequantization overhead is exposed. Activation quantization (for example INT8 or FP8 W8A8) also reduces activation bytes and can use faster matrix instructions where the kernel stack supports them, so it can help compute-bound prefill as well as decode; outliers, calibration, and format support drive both accuracy and kernel risk. KV-cache quantization targets KV capacity and decode KV bytes, with extra quality sensitivity on long contexts. [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) covers formats and mechanics.
- **Kernels, hardware, and shape decide whether saved bytes become saved time.** The checkpoint format must match a fast kernel path on the actual serving engine, backend, and accelerator generation; a missing or incompatible path can fall back to a generic or dequantizing implementation and erase the bandwidth gain. Dequantization — unpacking weights, applying scales/zeros, and converting before the matrix multiply — competes for compute and instruction issue, especially as batch grows and a step stops being purely bandwidth-bound. Batch/context shape and workload mix (prefill versus decode, batch and concurrency, prompt/output length distribution, and long-context share) determine which resource binds, so a win on one shape can shrink or reverse on another. Supported formats and fast paths vary by engine, library, and hardware release; record the exact stack and re-verify on upgrades.
- **Require quality and end-to-end performance evidence before calling it a win.** Compare the quantized artifact with the same baseline model, tokenizer, prompt template, and tool schemas on held-out production-like quality slices — structured output, tool-call validity, code/math, long context, multilingual, and refusal/safety — with thresholds set before the run; perplexity alone is not enough. Measure end-to-end under production-like load: time to first token (TTFT), time per output token/inter-token latency (TPOT), end-to-end p50/p95, goodput — requests meeting the service-level objective (SLO) per unit time — memory/OOM/preemption behavior, error/retry/format-failure rates, and cost per request or task. A checkpoint-size reduction, a single-kernel microbenchmark, or a result from another stack is not a win claim; validate in shadow/canary with the previous precision bundle ready for rollback. [Evaluation](ai-evaluation.md) and [Observability & Profiling](ai-inference-observability-profiling.md) cover the gates and measurements.

Order of operations: measure unit cost and the quality/latency curve first, then take the cheapest safe win — usually routing, caching, and context trimming before custom kernels or distillation.

## Security, Access Control, and Cost Attribution

Security here means controlling who can touch data, prompts, indexes, and deployment controls, and treating retrieved content as potentially hostile. Cost attribution means tagging usage so you can say which tenant or feature spent the money, instead of staring at one large provider bill. Both are far easier to build in than to retrofit after an incident or a surprise invoice.

- **Secrets:** model/provider keys and tool credentials live in a secrets manager, are injected at runtime, rotated, and never logged; separate keys per environment and per tenant tier where blast radius matters.
- **Access control:** Role-Based Access Control (RBAC) and Attribute-Based Access Control (ABAC) on datasets, prompts, indexes, and deployment actions; production promotion requires review; audit every human and agent action.
- **Data protection:** encrypt in transit/at rest; classify and minimize PII; enforce retention and deletion across raw data, indexes, caches, logs, and backups; vendor no-training/retention terms where required.
- **LLM-specific threats:** treat retrieved content and tool output as untrusted input (prompt injection); allow-list tools, validate arguments, sandbox execution, and require confirmation for high-impact writes.
- **Multi-tenant cost attribution:** emit usage records per request (tenant, feature, bundle version, tokens in/out, retrieval/infra units), aggregate to $/tenant and $/feature, and use them for budgets, alerts, chargeback/showback, and pricing. Untagged spend is the enemy — enforce tags at the gateway.

## Common Anti-Patterns

Anti-patterns are habits that feel productive in the moment but create failures later, usually discovered the hard way. The table names the ones that come up most often in MLOps interviews and gives the corrective habit.

| Anti-pattern | Why it hurts | Fix |
|--------------|--------------|-----|
| "The model is the release" | Prompt/index/tool changes ship untracked and unrollbackable | Version and promote the full bundle |
| One aggregate quality score | Slice regressions hide in the average | Slice-level gates and dashboards |
| Eval set reused for tuning | Contamination inflates scores; regressions ship | Frozen holdout + rotating fresh sets |
| Manual hotfix in prod console | No review, no reproducibility, no rollback | All changes through the pipeline; break-glass is logged and back-ported |
| Alerts on every metric | On-call fatigue; real incidents get missed | Page on user-facing symptoms; dashboards for diagnostics |
| Human review as a rubber stamp | Cost with no learning; reviewers drift | Gold questions, agreement metrics, verdicts feed evals |
| Autoscaling on CPU for GPU serving | Wrong signal; OOM or idle capacity | Scale on queue depth, concurrency, KV-cache pressure |
| Untagged shared inference spend | No accountability; optimization is guesswork | Enforce tenant/feature tags at the gateway |

## Common Interview Questions

**"How do you version an LLM application?"** As a bundle: prompt templates, base model pin + decoding params, retrieval config + index snapshot/alias, tool schemas, and guardrail config — all referenced by one release ID, with eval results attached. Rollback moves the whole bundle.

**"How is CI/CD different for ML vs normal software?"** The artifact includes data-dependent behavior, so tests must include statistical eval gates, not just unit tests; you need dataset/model registries, reproducible pipelines, gradual rollout because offline metrics don't guarantee online wins, and monitoring for drift after deploy. CT adds automated rebuilding when data or the world changes.

**"Offline evals pass but online metrics drop — why?"** Eval-set mismatch or contamination, distribution shift, slice regressions hidden by averages, LLM-judge drift, latency/UX effects, or novelty effects in A/B. Response: segment the online drop, sample real failures into the eval set, and tighten gates.

**"How do you detect and respond to drift?"** Monitor input distributions and quality proxies; confirm with sampled human labels; respond by refreshing data/index, re-tuning prompts/thresholds, retraining, and adding the failure slice to the eval gate. Drift without a labeling path is just an interesting graph.

**"Design a safe rollout for a model/provider upgrade."** Pin and diff the new version in shadow, run full offline gates including safety and cost, canary by tenant slice with automatic halt on SLO/quality breach, keep the old bundle warm, and define rollback triggers and a comms plan before starting.

**"How do you control GPU cost without hurting latency?"** Right-size models via routing/distillation, raise utilization with continuous batching and concurrency limits, autoscale on queue/KV-cache signals with warm floors, cache aggressively where correct, cap context/output, and shed async/low-priority load first.

## Final Checklist

- [ ] One release ID versions the full bundle: data, prompt, model, index, tools, guardrails
- [ ] Any past result is reproducible from commit + lockfile + snapshot + config + seeds
- [ ] CI runs contract tests + a fast eval; CD runs the full quality/safety/cost gate
- [ ] Golden sets are versioned, contamination-checked, and sliced by language/tenant/intent
- [ ] Deployment is shadow/canary/A-B with explicit, rehearsed rollback triggers; shadow agents have writes mocked/disabled or run in a non-production environment
- [ ] Monitoring covers quality proxies, drift, retrieval health, latency, errors, saturation, token cost
- [ ] Feedback signals are tied to bundle versions and become labels with QA'd reviewers
- [ ] Runbooks cover safety, quality regression, provider outage, and cost runaway — each leaves a new eval
- [ ] Secrets, RBAC, PII retention/deletion, and prompt-injection defenses are in place
- [ ] Per-tenant/per-feature cost attribution exists with budgets and alerts
- [ ] Online tests are sized for an MDE and read with guardrail non-inferiority and pre-registered stopping rules ([Experimentation & Causal Inference](ai-experimentation-causal-inference.md))
- [ ] Retraining and evaluation account for delayed labels and backtesting where applicable ([Applied ML System Design](ai-ml-system-design.md))
