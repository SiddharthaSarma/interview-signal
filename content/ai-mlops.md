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

## Deployment Patterns

Deployment patterns expose a new version to reality without betting everything at once: a copy of traffic, a small slice of users, or a controlled experiment. Each pattern trades cost and complexity for evidence, and limits the blast radius if the new version misbehaves.

| Pattern | How it works | Use when | Main risk |
|---------|--------------|----------|-----------|
| Shadow | New version sees copied traffic; output logged, not shown | Validating quality/cost on real inputs | Doubles inference cost; PII handling of mirrored traffic |
| Canary | 1–5% of users get the new bundle; watch gates | Default for most releases | Small samples miss rare failures; needs good metrics |
| Blue-green | Two full environments; switch traffic atomically | Need instant cutover/rollback | Capacity cost of two stacks; stateful index/session cutover |
| A/B | Randomized split measuring a business metric | Choosing between two good options on outcomes | Needs traffic and time for significance; metric selection bias |

For LLM bundles, canary the **whole bundle** (prompt + model + index alias) together; otherwise you can't attribute a regression. Keep the previous bundle hot for the rollback window.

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
| 4. Shadow | 24h mirrored traffic; compare groundedness sample, tool-call accuracy, tokens/request | Shadow dashboard; no user exposure |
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

- Define the queue: what routes there (low confidence, high-impact action, sampled audit, appeals), with explicit SLAs.
- Reviewer UI shows the evidence (sources, tool calls, model version), captures a structured verdict, and writes labels back to the feedback loop.
- Quality of reviewers is itself monitored: gold-set accuracy, agreement, overturn rate, and throughput; train and calibrate continuously.
- Staffing math: review rate × handle time = required hours; if the model improves, re-tune sampling so reviewers focus on the uncertain band instead of rubber-stamping.
- Automate the *next* step: verdicts should change prompts, thresholds, or training data — otherwise the queue is a cost center with no learning.

## GPU, Capacity, and Autoscaling Basics

GPUs are the specialized, expensive hardware that runs trained models, and capacity planning is deciding how much you need before users feel a shortage. Autoscaling adds or removes capacity as load changes, but models can take minutes to load and memory often runs out before compute does, so ordinary web-server signals like CPU are not enough.

- **Sizing:** concurrency ≈ arrival rate × service time (Little's Law). For LLM serving, memory is often the binding constraint: weights + KV cache scale with concurrent tokens; long contexts can OOM before compute saturates.
- **Throughput vs latency:** bigger batches raise tokens/sec/GPU but add queueing delay; continuous batching in the serving engine is the default, and your job is to set max batch delay and concurrency limits.
- **Autoscaling signals:** scale on queue depth, in-flight requests, and GPU utilization/KV-cache pressure — not CPU alone. Account for cold starts (model load can take minutes): keep warm minimum capacity and pre-pull images/weights.
- **Load shedding:** when saturated, reject or defer low-priority/async work first, cap max tokens/context, and route to smaller models — graceful degradation beats timeouts.
- **Capacity planning:** reserve for peak × failover headroom; a region/provider loss should not turn into a full outage.

## Model Optimization

Model optimization means getting the same useful behavior at lower cost or latency, without quietly sacrificing the quality users care about. The techniques below trade one resource for another — memory, throughput, quality, engineering effort — so measure first and know which trade you are making.

| Technique | What it does | Trade-off / caution |
|-----------|--------------|---------------------|
| Quantization | Lower-precision weights/KV cache → less memory, higher throughput | Small quality loss possible; validate on your eval slices, not just perplexity |
| Distillation | Train a small model to imitate a large one on your task distribution | Needs good teacher outputs + evals; narrow-domain wins, broad regressions possible |
| Smaller model routing | Send easy traffic to cheap models | Needs a trustworthy router and sampled quality audits |
| Caching | Exact/semantic response cache, prompt-prefix cache, embedding cache | Correctness scoping, staleness, tenant isolation |
| Batching | Group requests to raise utilization | Latency vs throughput; cap max wait |
| Prompt/context trimming | Fewer input tokens, shorter outputs | Retrieval precision must hold; truncation checks |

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
- [ ] Deployment is shadow/canary/A-B with explicit, rehearsed rollback triggers
- [ ] Monitoring covers quality proxies, drift, retrieval health, latency, errors, saturation, token cost
- [ ] Feedback signals are tied to bundle versions and become labels with QA'd reviewers
- [ ] Runbooks cover safety, quality regression, provider outage, and cost runaway — each leaves a new eval
- [ ] Secrets, RBAC, PII retention/deletion, and prompt-injection defenses are in place
- [ ] Per-tenant/per-feature cost attribution exists with budgets and alerts
