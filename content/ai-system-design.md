# AI System Design — Interview Guide

## Table of Contents
1. [What AI System Design Interviews Test](#what-ai-system-design-interviews-test)
2. [The 8-Step Interview Framework](#the-8-step-interview-framework)
3. [Capacity, Latency, and Cost Estimation](#capacity-latency-and-cost-estimation)
4. [Core Serving Decisions](#core-serving-decisions)
   - [Sync vs Async](#sync-vs-async)
   - [Model Routing](#model-routing)
   - [Caching: Exact and Semantic](#caching-exact-and-semantic)
   - [Queueing and Batching](#queueing-and-batching)
   - [Streaming](#streaming)
   - [Fallback and Graceful Degradation](#fallback-and-graceful-degradation)
5. [Cross-Cutting Concerns](#cross-cutting-concerns)
   - [Multi-Tenant Isolation](#multi-tenant-isolation)
   - [Human Review](#human-review)
   - [Data and Feedback Loops](#data-and-feedback-loops)
   - [Build vs Buy](#build-vs-buy)
6. [Case Studies](#case-studies)
7. [Common Deep-Dive Questions](#common-deep-dive-questions)
8. [Answer Template and Final Checklist](#answer-template-and-final-checklist)

---

> **Interview framing**: AI system design is not "draw a box labeled LLM." It is a normal system design problem where the core component is **probabilistic, expensive, slow, and sometimes wrong**. Your job is to show that you can wrap that component in a system that is measurable, affordable, and safe — and that you know *where the model ends and the system begins*.
>
> **Serving & infra companion:** for GPU capacity math, scheduling, KV cache, and self-hosted serving architecture, see [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) and [Production System Design & Incidents](ai-inference-system-design.md).

## What AI System Design Interviews Test

This round asks you to design a product feature whose hardest component is a model that is probabilistic, slow, costly, and occasionally wrong. It is still a system design interview — the model is one box — but the interviewer wants to see how you make the whole system useful and safe despite that box. Imagine designing a workflow around a brilliant but unreliable new hire: your job is to give them clear inputs, check their work, and have a backup plan.

| Signal | What the interviewer is listening for |
|--------|----------------------------------------|
| Scoping | You define users, use case, and what "good" means before picking models |
| Judgment | You start from a simple baseline and add complexity only with justification |
| Numbers | You estimate tokens, queries per second (QPS), latency, and cost before drawing the architecture |
| Realism | You treat model output as untrusted: validate, ground, evaluate, fall back |
| Trade-offs | Every choice (Retrieval-Augmented Generation [RAG] vs fine-tune, sync vs async, big vs small model) has a stated cost |
| Operations | You have a story for evals, monitoring, feedback, and failure — not just the happy path |

The distinguishing habit: **for every model call in your diagram, state its input, output contract, latency budget, failure mode, and how you measure quality.**

---

## The 8-Step Interview Framework

A 45–60 minute interview can sprawl, so use this checklist to move from vague product idea to an operable design in a deliberate order. The order matters: clarify what "good" means before picking a model, and estimate scale before drawing boxes. Think of it as a pilot's preflight checklist — not a script to recite, but a way to avoid skipping the step that causes the incident.

```mermaid
flowchart LR
    A["1. Clarify<br/>use case · users · success · risk"] --> B["2. Constraints<br/>scale · latency · cost · privacy"]
    B --> C["3. Baseline<br/>simplest thing that works"]
    C --> D["4. Data<br/>sources · rights · freshness"]
    D --> E["5. Model / approach<br/>prompt · RAG · fine-tune"]
    E --> F["6. Architecture<br/>serving path · async · cache"]
    F --> G["7. Evals<br/>offline · online · gates"]
    G --> H["8. Operations<br/>monitoring · feedback · incidents"]
```

### Step 1 — Clarify Use Case, Users, Success, Risk

| Question | Why it changes the design |
|----------|---------------------------|
| "Who uses it and in what workflow?" | A draft suggestion vs an auto-sent reply needs different quality bars |
| "What does success look like numerically?" | "Reduce handle time 20%" beats "be helpful" |
| "What is the cost of a wrong answer?" | Annoyance → legal/medical liability; sets the human-review bar |
| "Is output advisory or does it take actions?" | Tool-using agents need permissions, idempotency, and audit logs |
| "What must never happen?" | Data leakage, toxic output, fabricated citations — design guardrails first |

### Step 2 — Constraints

Pin down: QPS and peak factor, p95 latency target, cost per request or per user per month, data residency, retention, and whether inputs/outputs may leave your VPC. **Restate and get a nod before designing.**

### Step 3 — Baseline

Always name the boring baseline first and design *upward* from it:

- Search problem → keyword/Best Matching 25 (BM25) before embeddings.
- Generation problem → one well-prompted hosted model before RAG, agents, or fine-tuning.
- Classification → a small fine-tuned encoder or even rules before an LLM.

This signals judgment. Complexity must earn its place against the baseline's measured quality and cost.

### Step 4 — Data

Sources, ownership, personally identifiable information (PII), labeling strategy, volume, update cadence, and the feedback loop (what user actions become training/eval data). Retrieval systems: chunking, indexing, and freshness belong here.

### Step 5 — Model / Approach

| Option | Choose when | Main cost |
|--------|-------------|-----------|
| Prompting only | Behavior is within the base model's ability | Per-token cost, prompt fragility |
| RAG | Knowledge is private, large, or fast-changing; citations needed | Retrieval quality, index ops |
| Fine-tuning | Stable behavior/format/style at volume; smaller model can match quality | Data curation, retraining, eval burden |
| Classical ML / rules | The task is classification, ranking, or filtering | Usually cheapest — don't skip it |

### Step 6 — Architecture

Draw the request path end to end: gateway → auth/tenant context → orchestration → retrieval/tools → model serving → output validation → response. Mark what is sync, what is queued, what is cached, and what streams. See [Core Serving Decisions](#core-serving-decisions).

### Step 7 — Evals

Define the quality metric *before* launch: task success, groundedness/citation accuracy, retrieval recall@k, human acceptance rate, safety violation rate. Offline eval set + online signal (A/B, thumbs, escalation rate) + a release gate that blocks regressions.

### Step 8 — Operations

Monitoring (quality proxies, drift, latency, errors, saturation, token spend), rollback plan, feedback/labeling loop, incident runbooks, and the human-review queue where automation stops.

---

## Capacity, Latency, and Cost Estimation

Before committing to an architecture, estimate whether it can meet the latency target and stay within budget at real traffic levels. These back-of-envelope calculations use rough constants, but they expose impossible designs early — a feature that looks elegant on the whiteboard may cost more per month than the product earns. Interviewers care more about a clear method than about memorizing exact prices.

Do the math out loud. Interviewers care more about the method than the exact constants.

### The Core Formulas

```
QPS            = (DAU × AI actions per user per day) / 86,400      peak = 2–3 × avg
Tokens/request = input tokens (prompt + retrieved context) + output tokens
Cost/request   = (input tokens × $in + output tokens × $out) / 1M  + retrieval/infra
Latency (sync) ≈ TTFT + output tokens / tokens-per-second          (+ retrieval, + tools)
GPU capacity   ≈ peak QPS × latency per request / target utilization   (Little's Law)
```

Here **DAU** = daily active users, **QPS** = queries per second, **TTFT** = Time To First Token, and **GPU** = graphics processing unit.

### Worked Example — Document Q&A Feature

Assume 200k DAU, 5 questions/user/day, answers average 1,500 input tokens (system prompt + 4 retrieved chunks) and 300 output tokens.

| Quantity | Math | Result |
|----------|------|--------|
| Average / peak QPS | 200k × 5 / 86,400; ×3 | ~12/s avg, ~35/s peak |
| Daily tokens | 1M requests × (1,500 + 300) | ~1.8B tokens/day |
| Input:output ratio | 1,500 : 300 | **5:1 — optimize input first** |
| Latency budget (p95 < 4s) | retrieval 300ms + TTFT 700ms + 300 tok @ 60 tok/s ≈ 5s | Over budget → stream, or cut context/output |
| Concurrency at peak | 35 QPS × ~3s | ~105 in-flight requests |

Two insights to say out loud: (1) **input tokens dominate cost** — shrinking retrieved context and caching the system prompt beats negotiating output length; (2) **streaming changes perceived latency, not total latency** — TTFT is the number users feel.

### Cost Levers, Ranked by Usual Impact

| Lever | Effect | Trade-off |
|-------|--------|-----------|
| Route easy traffic to a smaller model | Large | Needs a reliable difficulty signal + quality eval |
| Cache (exact, then semantic) | Large on repeated workloads | Staleness, tenant-scoped correctness |
| Reduce retrieved context / prompt size | Medium–large | Retrieval precision must hold quality |
| Batch async/offline work | Medium | Latency; only for non-interactive paths |
| Cap output tokens, stop sequences | Small–medium | Truncation risk; validate completeness |

---

## Core Serving Decisions

Serving is everything between a user's request and the model's response: how the call is made, which model handles it, what gets reused, and what happens when things go wrong. These choices are like designing a restaurant's service — counter service, queuing, batching, and a backup plan when the kitchen is slammed — and they often matter more for user experience and cost than the model choice itself.

### Sync vs Async

| Use sync (request/response) when | Use async (queue + job/callback) when |
|----------------------------------|----------------------------------------|
| User is waiting and result < ~10–30s | Work takes minutes (batch summarization, video, re-indexing) |
| Streaming can carry the wait | Fan-out to many items (moderate 10k posts) |
| Result is needed to continue a flow | Downstream is rate-limited or spiky and needs smoothing |

**Hybrid is the common answer:** accept sync, return a job ID immediately if a deadline is exceeded, and deliver via webhook/SSE/polling. Never hold a web connection open on an unbounded model call.

### Model Routing

Route each request to the cheapest model that meets quality: rules/small model for easy intents, large model for hard ones, specialized models (code, vision) by type. Design points: the router itself must be cheap (classifier or heuristics, not an LLM call per request), routing decisions must be logged for eval, and you need a **quality floor check** — sample routed traffic to the big model to detect when the small one silently degrades.

### Caching: Exact and Semantic

| | Exact cache | Semantic cache |
|---|---|---|
| Key | Hash of normalized request + tenant + model/prompt version | Embedding of request; hit if similarity > threshold |
| Hit quality | Always correct | Can return a *plausible but wrong* answer to a different question |
| Use for | Identical retries, shared system prompts, repeated dashboard queries | FAQ-like traffic, near-duplicate phrasings |
| Guardrails | Include tenant + version in key | High threshold, scope by tenant + intent, short TTL, log hits for audit |

Also cache **retrieval results** (query → chunk IDs) and **embeddings** (text hash → vector). Never let a semantic cache cross tenant boundaries.

### Queueing and Batching

- **Queue** to absorb bursts, enforce per-tenant fairness, apply backpressure, and retry with idempotency keys. Add a dead-letter queue and a max age — a stale answer is often worse than none.
- **Batch** at two levels: *request batching* for offline jobs (one call with N items, or provider batch APIs at lower cost) and *continuous batching* inside the inference server, which is a serving-engine concern you mention but don't build.
- Trade-off: batching raises throughput and waits. State the max batch delay (e.g., 50ms) you'd tolerate.

### Streaming

Use SSE/WebSocket token streaming for any interactive generation. It improves perceived latency (TTFT) and lets users cancel early — a real cost saver. Design consequences: you cannot fully validate before the first token, so stream through a lightweight filter, buffer tool calls until complete, and define behavior on mid-stream failure (send an error event; never silently truncate).

### Fallback and Graceful Degradation

Design the ladder before the happy path:

1. Retry with backoff + jitter on transient errors (idempotent calls only).
2. Fall back across model/provider/region; keep a second path warm.
3. Degrade: smaller model, shorter context, cached answer, or "retrieval-only" mode (show sources without a generated answer).
4. Fail honestly: a clear "unavailable" beats a confident wrong answer.

Every fallback must preserve tenant isolation and be covered by evals — an untested fallback is a second, unknown product.

---

## Cross-Cutting Concerns

These concerns apply no matter which model or architecture you pick, and they are where otherwise strong designs quietly fail. "Multi-tenant," for example, means many customers share the same system, like tenants in an apartment building: one customer's data must never leak to another, and one customer's traffic spike must not degrade everyone else's service. Expect interviewers to probe at least one of these before you finish.

### Multi-Tenant Isolation

Enforce tenant context at the gateway and propagate it everywhere: retrieval filters (namespace/row-level), cache keys, prompt assembly, log access, and per-tenant rate limits/quotas. Decide the noisy-neighbor story: per-tenant concurrency limits and queue fairness. For enterprise tiers, mention dedicated indexes or deployments and contractual no-training-on-data terms.

### Human Review

Route to humans when the model is uncertain (low retrieval score, low self-consistency), the action is high-impact (refund, ban, external send), or policy requires it. The review UI must show the evidence (sources, tool calls), capture a structured verdict, and write it back as labeled data. Measure review rate, overturn rate, and reviewer agreement — if humans always agree with the model, the review step is theater.

### Data and Feedback Loops

Capture implicit signals (accepted/edited/rejected suggestions, citation clicks, escalations) and explicit ones (ratings with reason codes). Define how each signal becomes eval data or training data, who labels it, and the cadence. Guard the loop: deduplicate, filter PII, and keep a frozen holdout so you can detect regressions instead of training on your own outputs blindly.

### Build vs Buy

| Lean buy (API/managed) when | Lean build (self-host/own) when |
|-----------------------------|----------------------------------|
| Proving product value; volume is modest | Sustained high volume where unit cost dominates |
| No strict data-residency blocker | Data cannot leave your environment |
| Model quality from frontier APIs is the differentiator | You need deep customization, fine-tuning, or latency control |

State the exit cost either way: abstract the model behind an internal interface so a provider swap is a config change, not a rewrite. Re-evaluate at scale milestones, not on vibes.

---

## Case Studies

These are worked examples of the framework applied to common interview prompts, not scripts to memorize. Each "path" is the request's journey through the system, and the trade-offs are the decisions worth saying out loud. Use them to practice connecting the same building blocks — retrieval, tools, queues, evals, and human review — to different product constraints.

### 1. Document Q&A with Citations

**Path:** upload → parse/OCR → chunk → embed → index; query → retrieve (hybrid BM25 + vector) → rerank → prompt with numbered chunks → answer with citations → verify each citation supports its claim.

```mermaid
flowchart LR
    Q[Question] --> R[Hybrid retrieve] --> RR[Rerank top-k] --> P[Prompt + numbered sources] --> M[LLM] --> V[Citation verifier] --> A[Answer + citations]
```

**Key trade-offs:** chunk size (context completeness vs retrieval precision); top-k (recall vs token cost/latency); strict citation verification adds a second model call — often worth it because fabricated citations are the #1 trust killer; index freshness vs re-embedding cost (incremental upserts, versioned indexes).

### 2. Support Copilot with Tools

**Path:** agent reads the ticket, retrieves policy/docs, and calls tools (order lookup, refund, ticket update) behind a permission layer. Read tools run automatically; write tools require confirmation or policy checks; every call is logged for audit.

**Key trade-offs:** autonomy vs blast radius (start read-only, graduate write tools with limits); tool schema quality matters more than prompt cleverness; idempotency keys on every write; full transcript replay for debugging; measure resolution rate *and* escalation/overturn rate, since a copilot that confidently mis-resolves is worse than none.

### 3. Semantic Search

**Path:** query understanding → embed → Approximate Nearest Neighbor (ANN) search with metadata filters → rerank → results; index pipeline handles dedup, chunking, and embedding-model versioning.

**Key trade-offs:** embeddings alone miss exact IDs and rare terms — hybrid with BM25 is the default answer; embedding model upgrades require dual-indexing and backfill (you can't mix vector spaces); freshness (near-real-time index vs batch); evaluate with recall@k and normalized Discounted Cumulative Gain (nDCG) on judged query sets, not vibes. Usually the cheapest, most defensible AI design because there is no generation to hallucinate.

### 4. Content Moderation

**Path:** cheap classifier first → LLM review for the uncertain band → human queue for appeals and edge cases; actions are tiered (allow, limit, remove, escalate).

**Key trade-offs:** precision vs recall per harm category (false positives on speech are a product/legal risk, not just a metric); latency budget depends on whether moderation is pre-publish (blocking) or post-publish (async); multilingual and adversarial drift require continuous sampling; keep policy versioned with the model so decisions are explainable and appealable.

### 5. Meeting Summarizer

**Path:** audio → ASR with diarization → chunked transcript → hierarchical summarize (per-segment, then merge) → action items with owners/timestamps → human confirm before distribution.

**Key trade-offs:** long context vs map-reduce summarization (cost and cross-segment coherence); speaker attribution errors propagate into "who owns this action"; consent/retention for recordings is a first-class requirement; evaluate with factuality checks against the transcript, not ROUGE alone; async by nature — queue and notify.

### 6. Coding Assistant

**Path:** IDE context (open files, cursor, repo retrieval) → low-latency model → streamed completion or diff → accept/reject telemetry; chat mode adds tools (search, test runner) with sandboxing.

**Key trade-offs:** latency is the product — small/local models for autocomplete, large models only for hard chat; context selection beats context size (repo map + relevant symbols); privacy drives self-hosting and no-retention terms; measure acceptance rate and *post-acceptance edit distance*, since accepted-then-rewritten code is a failure; sandbox any execution with resource limits.

---

## Common Deep-Dive Questions

After the high-level design, interviewers usually drill into one or two of these recurring questions. Strong answers combine a concrete mechanism with the metric that proves it works, rather than naming a technique and stopping.

**"How do you reduce hallucinations?"** You don't "fix" them; you bound them. Ground answers in retrieved evidence and require citations; constrain output to a schema and validate; let the model abstain ("not in the sources"); add a verification pass for high-stakes claims; route low-confidence cases to humans; and measure groundedness on a fixed eval set so every change is judged by data.

**"How do you keep answers fresh?"** Separate knowledge (index) from behavior (model/prompt). Incremental index updates with document versioning and TTLs; cache keys include index/prompt version so stale entries die on deploy; show source timestamps in answers; for truly live data, use tools (query the source of truth at request time) instead of re-embedding.

**"How does this scale 10×?"** Stateless orchestration behind a load balancer; cache and retrieval absorb read load; model tier scales via provider quota or GPU autoscaling on queue depth/concurrency; async path absorbs batch work. Identify the actual bottleneck with numbers — usually token throughput or a hot index shard, not the web tier.

**"How do you control cost?"** Attribute cost per tenant/feature first (you can't cut what you can't see), then apply the ranked levers: routing, caching, context reduction, batching, output caps. Set budgets and alerts; degrade to cheaper tiers at the margin rather than failing.

**"How do you handle privacy?"** Data classification and minimization before anything else; PII redaction where feasible; encryption in transit/at rest; tenant-scoped retrieval and caches; no-training/retention terms with vendors; regional pinning; access-controlled logs with retention limits; deletion propagates to indexes, caches, and backups on a defined schedule.

**"How do you evaluate quality?"** Layer it: component evals (retrieval recall@k, tool-call accuracy), task evals (groundedness, exact match/rubric-graded answers on a versioned golden set), and online evals (acceptance rate, escalation rate, A/B on business metrics). LLM-as-judge is useful for scale but must be calibrated against human labels and re-checked for drift.

---

## Answer Template and Final Checklist

**60-second skeleton to say out loud:**

> "Users/use case: ___. Success metric: ___. Risk if wrong: ___. Scale: ___ QPS, ___ tokens/request, p95 budget ___, cost ceiling ___. Baseline: ___. I'd use ___ (prompt/RAG/fine-tune) because ___. Request path: ___. Sync for ___, async for ___. Cache ___, route ___, stream ___. Quality measured by ___; fallback is ___; human review when ___."

**Final checklist:**

- [ ] Use case, users, success metric, and worst-case risk stated before any model choice
- [ ] Baseline named; every added component justified against it
- [ ] QPS, token volume, latency budget, and $/request estimated with visible math
- [ ] Model approach (prompt/RAG/fine-tune/classical) chosen with a reason
- [ ] Sync/async boundary, streaming, caching, and batching decisions explicit
- [ ] Fallback ladder and degradation behavior defined
- [ ] Tenant isolation enforced in retrieval, cache, logs, and quotas
- [ ] Evals: offline golden set + online signal + release gate
- [ ] Human review path with feedback captured as labeled data
- [ ] Build-vs-buy stance with an abstraction that keeps the exit cheap
