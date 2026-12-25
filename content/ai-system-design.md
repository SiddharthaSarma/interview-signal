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
>
> **Related reading — AI reference expansion:** [Applied ML System Design](ai-ml-system-design.md) for fraud/risk, anomaly detection, forecasting, and delayed labels beyond chat; [Ranking & Recommender Systems](ai-ranking-recommenders.md) for two-stage recommendation, cold start, exploration, and feedback loops; [AI Product & Human Oversight Design](ai-product-human-oversight.md) for decision rights, evidence presentation, abstention UX, editable approvals, appeals, and oversight evaluation; [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md) for the serving-layer view of visual/audio tokens, streaming, jitter, barge-in, and realtime SLOs; [Quality-Aware Cascades](ai-quality-cascades.md) for escalation routing, cost per successful outcome, and benchmark uncertainty.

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

Before using any formula, write down assumptions and units. The rates, prices, and hit rates in the worked examples below are **hypothetical illustrations**, not current provider quotes or benchmarks; replace them with a dated model price sheet, current provider documentation, and measured rates from your own workload.

### The Core Formulas

```
QPS            = (DAU × AI actions per user per day) / 86,400      peak = 2–3 × avg
Tokens/request = input tokens (prompt + retrieved context) + output tokens
Concurrency    ≈ peak QPS × latency per request                         (Little's Law)
Latency (sync) ≈ TTFT + output tokens / tokens-per-second          (+ retrieval, + tools)

Cost/request   ≈ (input_tok × $in + output_tok × $out + rerank_tok × $rerank) / 1M
                 + tool allocation/request + infrastructure allocation/request
                 + retry_rate × retried cost/request
                 − cache_hit_rate × avoided cost/request
```

Here **DAU** = daily active users, **QPS** = queries per second, and **TTFT** = Time To First Token. Token prices (`$in`, `$out`, `$rerank`) are dollars per million tokens; tool and infrastructure allocations are dollars per request; `retry_rate` and `cache_hit_rate` are fractions of requests. "Retried cost" is only the billable portion of a retry (some failures are not billed; check the contract), and "avoided cost" counts only hits that satisfy the reuse conditions in [Caching: Exact and Semantic](#caching-exact-and-semantic). Derive replica/GPU count from measured goodput per replica at the target SLO, workload shape, batching policy, utilization, and failover headroom—not from concurrency alone.

### Worked Example — Document Q&A Feature

Assume 200k DAU, 5 questions/user/day, answers average 1,500 input tokens (system prompt + 4 retrieved chunks) and 300 output tokens. That is 1M requests/day; the cost breakdown below keeps these token assumptions.

| Quantity | Math | Result |
|----------|------|--------|
| Average / peak QPS | 200k × 5 / 86,400; ×3 | ~12/s avg, ~35/s peak |
| Daily tokens | 1M × 1,500 input; 1M × 300 output | 1.5B input + 0.3B output (~1.8B tokens/day) |
| Input:output token ratio | 1,500 : 300 | **5:1 — a token ratio, not a cost ranking** (price it below) |
| Latency budget (p95 < 4s) | retrieval 300ms + TTFT 700ms + 300 tok @ 60 tok/s ≈ 6s | Over budget → stream, or cut context/output |
| Concurrency at peak | 35 QPS × ~6s | ~210 in-flight requests |

Two insights to say out loud:
1. **Token counts are not spend.** Price input, output, retrieval, tool, infrastructure, retry, and cache effects separately. At the 5:1 token ratio above, output spend exceeds input spend when the output price is more than 5× the input price; under the assumed 6× premium below, output is the larger token term.
2. **Streaming changes perceived latency, not total latency.** The ~6s model-plus-retrieval estimate still exceeds the 4s p95 budget and drives the ~210 in-flight requests; streaming improves TTFT and lets users cancel, but capacity still has to absorb the full request lifetime.

### Priced Cost Breakdown (Illustrative)

The 5:1 token ratio alone says nothing about spend. Price each term separately and keep the units explicit. The following assumptions are **hypothetical and for method practice only**, not current prices, benchmarks, or provider capabilities:

- **Requests and tokens:** 1M requests/day; 1,500 input tokens (500 shared system prefix + 100 question + 4 retrieved chunks × 225 tokens); 300 output tokens.
- **Token prices:** $2.00 per 1M input tokens and $12.00 per 1M output tokens (a 6× output premium). Substitute a dated price sheet for the model you actually use.
- **Retrieval:** rerank 20 candidates × 225 tokens = 4,500 rerank tokens/request at $0.20 per 1M rerank tokens, plus $0.00010/request for index serving. Confirm that retrieval plus rerank fits the 300ms allowance in the latency row; if not, the latency budget needs revisiting.
- **Tools:** none in the base document-Q&A workload; the agent variant is priced below. Tool and workflow choices are part of the design, not a fixed per-request constant.
- **Infrastructure:** $0.00050/request for gateway, orchestration, observability, and queueing. This assumes a managed model API, so model compute is in the token terms. Self-hosted GPU cost belongs here and is driven by peak concurrency (~210 in flight), goodput, batching, and headroom — not by average token count.
- **Retry:** 3% of requests are retried once after a token-billed failure, re-paying input, output, and retrieval. Failed calls may not always be billed; verify error and billing terms and measure billed retries from invoices.
- **Cache:** 10% exact-hit rate; a 500-token shared prefix cached at a 50% discount with a 90% hit rate on the remaining requests; $0.00005/request for cache lookup, storage, and invalidation. Prefix-cache availability, discount, and hit accounting are provider/runtime-specific — verify current documentation and measure cached-token usage.

| Daily cost term | Arithmetic | $/day | Share of gross |
|-----------------|------------|-------|----------------|
| Input tokens | 1M × 1,500 × $2.00/1M | $3,000 | ~36% |
| Output tokens | 1M × 300 × $12.00/1M | $3,600 | ~43% |
| Retrieval (rerank + index) | 1M × (4,500 × $0.20/1M + $0.00010) | $1,000 | ~12% |
| Tools (base) | none | $0 | ~0% |
| Infrastructure | 1M × $0.00050 | $500 | ~6% |
| Retry | 30k × ($0.0030 + $0.0036 + $0.0010) | $228 | ~3% |
| **Gross total (base)** | | **$8,328/day** | **~100%** |

Shares are rounded. Retry is estimated on gross request volume before cache; exact-cache hits also avoid retry exposure, which is not credited here (a small conservative bias).

**Tool term:** the base workload makes no tool calls, so tools are $0/day here. For comparison, an agent slice in which 10% of requests call one read tool at $0.002/call adds 100k × $0.002 = $200/day (gross becomes $8,528/day). If that slice fans out to five tool calls per request at the same rate, the tool term is 100k × 5 × $0.002 = $1,000/day — comparable to retrieval. Tool fan-out also adds latency and needs authorization, idempotency, and audit, so cost is not the only reason to bound it.

**Cache effects:**

| Cached effect | Arithmetic | Net $/day |
|---------------|------------|-----------|
| Exact cache (10% of requests hit; avoids input + output + retrieval) | 100k × $0.0076 | +$760 |
| Prefix cache (500-token shared prefix; 90% hit on remaining 900k requests; 50% discount) | 900k × 0.9 × 500 × $2.00/1M × 0.5 | +$405 |
| Cache lookup, storage, and invalidation | 1M × $0.00005 | −$50 |
| **Net cache effect** | $760 + $405 − $50 | **+$1,115/day** |
| **Net daily cost (base)** | $8,328 − $1,115 | **$7,213/day** (≈ $0.0072/request; ≈ $216k per 30-day month) |

**Break-even and what moves the ranking.** Output spend exceeds input spend when the output price premium exceeds the input:output token ratio (`1,500 / 300 = 5`). At an assumed 6× premium ($2.00 vs $12.00 per 1M), output is $3,600/day vs input $3,000/day; at 5× they tie; at 3× (for example $2.00 vs $6.00 per 1M), input is $3,000/day vs output $1,800/day. Retrieval, infrastructure, and retry add $1,728/day (~21% of gross) here, and multi-turn or tool-heavy agent workloads can push those terms much further. Cache savings are conditional on hit rates, provider/runtime prefix-cache terms, and invalidation cost — do not budget them as guaranteed until measured.

### Cost Levers — Conditional, Not Fixed-Rank

There is no universal ranking of cost levers. Rank them by expected dollars saved per unit of quality or latency risk **on the slice you measured**. The same lever can be first in one workload and irrelevant in another.

| Lever | Estimate the saving | Wins when | Can lose when / trade-off |
|-------|---------------------|-----------|---------------------------|
| Route easy traffic to a smaller model | routed share × (current cost/request − small-model cost/request), including retrieval and tools | a cheap, reliable difficulty signal exists; easy traffic is high-volume; a quality floor is measured | routing errors send hard cases to a weak model; an LLM router adds cost; follow-up or rework erases savings. Illustrative upper bound here: if 40% of token spend moved to a model at 25% of current prices, savings are at most 0.4 × 0.75 × $6,600 = $1,980/day before router and quality costs |
| Cut or cap output length | output tokens removed × output price/1M | output price premium is high relative to the input:output token ratio, or generations run long | truncation and incomplete answers trigger follow-ups; caps and stop sequences need completeness checks. At these assumptions, a 30% output cut saves $1,080/day vs $900/day for a 30% input cut |
| Shrink retrieved context or rerank fewer candidates | avoided input tokens × input price/1M + avoided rerank tokens × rerank price/1M | retrieved chunks are marginal, or rerank is expensive relative to the quality it buys | recall and grounding drop; less evidence raises hallucination and escalation. Here, dropping one 225-token chunk saves $450/day; halving rerank candidates (20 → 10) saves $450/day — only if quality holds |
| Exact cache | hit rate × avoided cost/request − cache lookup, storage, and invalidation cost | identical, authorization-equivalent requests repeat within a validity window and invalidation is reliable | stale, unauthorized, or originally wrong answers replay; invalidation misses and audit overhead. Only hits that satisfy the reuse contract count |
| Prefix / prompt cache | cached prefix tokens × input price/1M × hit rate × discount | a long shared prefix exists and the provider/runtime supports prefix caching with safe scoping | availability and discount are provider/runtime-specific; hit rate may be lower; cached tokens still occupy KV and compute. Here $405/day at the assumed 90% hit rate and 50% discount on remaining traffic |
| Reduce retries / fail fast | reduction in retry rate × billed cost per retry | retries are token-billed, re-run retrieval or tools, or hit rate limits | dropping failures without a fallback lowers completion. Each 1 percentage point of retries costs $76/day here (10k × $0.0076) |
| Batch offline or async work | eligible spend × provider batch discount (if offered) or goodput gain (self-hosted) | work is non-interactive with deadline slack and fits provider batch terms | latency; only eligible traffic; discount terms change and must be verified. Self-hosted batching trades per-request latency and tails for throughput |
| Bound tool fan-out or cache read-only tool results | calls removed × per-call cost (plus latency) | agents call the same read-only tools repeatedly | stale tool results or wrong tool choice; write calls still need authorization and idempotency regardless of cost. In the agent variant, removing one read call per request from the 100k-call slice saves $200/day |
| Self-host at sustained scale | provisioned GPU-hours / goodput (successful requests) | sustained utilization and a stable model make unit cost beat API pricing | fixed cost, operations, utilization risk, and capacity sized to peak (~35 QPS, ~210 in flight), not average tokens. See [Napkin Math](ai-inference-napkin-math.md) for serving-side arithmetic |

At the assumptions above, output reduction ($1,080/day) edges input reduction ($900/day), context/retrieval cuts can reach $900/day combined if quality holds, and exact plus prefix caching saves $1,165/day gross at the assumed hit rates (before cache costs). Routing has the largest theoretical upside ($1,980/day upper bound) and the largest quality-eval burden; retry reduction is worth at most $228/day here. Treat that order as a worked example, not a rule: a different price sheet, token mix, hit rate, or tool fan-out reorders it. Infrastructure is only $500/day in this managed-API example; trimming observability is a minor lever unless self-hosting moves GPU compute into that term.

### Measure by Workload Slice

Averages hide the decisions. The same 1,500-input / 300-output average can come from very different requests, and the lever that wins on the average can lose on the slices that matter. Suppose (hypothetically) 20% of requests are deep queries averaging 5,000 input and 600 output tokens, while the other 80% are simple queries averaging 625 input and 225 output tokens; both combine to the same 1,500 input / 300 output average. At the assumed prices:

- Deep slice: 200k × (5,000 × $2.00/1M + 600 × $12.00/1M) = 200k × ($0.0100 + $0.0072) = $3,440/day, about 52% of token spend on 20% of requests.
- Simple slice: 800k × (625 × $2.00/1M + 225 × $12.00/1M) = 800k × ($0.00125 + $0.0027) = $3,160/day.
- Together: $6,600/day, matching the token terms in the cost table.

A 30% input/context cut on the deep slice saves 200k × 5,000 × 0.30 × $2.00/1M = $600/day if quality holds. A 10% output cap across all traffic saves 0.10 × $3,600 = $360/day and risks truncating deep answers. Nothing about the 5:1 ratio tells you which is better; the slice does.

Instrument and report cost by workload slice: tenant, feature/intent, model/route, cache status, retry count, tool calls, and outcome (accepted, escalated, failed). Report cost per successful task or accepted answer too — a cheap answer that is rejected and re-run is not cheap. Attribute before optimizing; an unmeasured "input-first" habit can spend engineering effort on the term with the smallest dollar exposure.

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

A cache hit is a **reuse decision, not a correctness proof**. An exact key can replay a stale, unauthorized, or originally wrong answer; a semantic hit adds the risk of answering a different question. Reuse — exact or semantic — is safe only when all of these hold:

- **Equivalent normalized request** — the rendered request is canonicalized (message roles, template substitutions, decoding parameters, output schema, and tool set) and matches what was previously answered. Raw user text alone is not a request identity.
- **Tenant and principal** — tenant isolation is mandatory, and the entry is scoped to the principal or to a set of principals whose entitlements are known to cover the request.
- **Model and prompt version** — provider/model identity and version, prompt/template version, output-schema version, and decoding settings match; a provider version change is a new cache epoch. If the provider does not expose a stable model version, shorten the validity window and validate sampled hits.
- **Source, index, and tool snapshots** — the retrieval index/corpus and document versions, plus tool schemas and results the answer depends on, match the snapshots that produced the cached answer. Live or mutable tool results generally need their own freshness check rather than answer caching.
- **Authorization and policy scope** — the current authorization scope (roles, groups, resource ACLs, data classification) and safety/policy version permit this principal to receive this content. Re-check authorization at hit time; a valid key does not imply valid access.
- **Validity window and invalidation** — a TTL bounded by source freshness, plus event-driven invalidation on document changes, permission or policy changes, prompt/model/schema version bumps, and reported bad answers. An entry past its window is a miss.
- **Correct prior output** — the cached answer is not known to be wrong. The cache has no truth signal, so sample cached hits for audit and quality review and evict on incident or feedback.

| | Exact cache | Semantic cache |
|---|---|---|
| Key | Digest of the normalized request plus tenant/principal, authorization scope, model/prompt/schema version, source/index/tool snapshot, and policy version | Nearest-neighbor embedding above a threshold; a hit must still satisfy the same tenant/principal, authorization, snapshot, version, and validity conditions as exact reuse |
| Hit quality | Replays a prior answer: correct only while that answer was correct and every reuse condition still holds; otherwise **stale, unauthorized, or originally wrong** | Can return a *plausible but wrong* answer to a different question; similarity does not check dates, entities, constraints, negation, or authorization |
| Use for | Identical retries, repeated dashboard/report queries, repeated FAQs whose answers are stable within the validity window | Low-risk, short-lived FAQ traffic with near-duplicate phrasings and scope-stable answers |
| Guardrails | Versioned key components; TTL plus event invalidation; authorization re-check at hit; sampled audit; never cross tenant; evict on incident | High threshold; tenant + intent + authorization scoping; short TTL; log hits; sampled review; fall back to fresh retrieval/generation when ambiguous |

**Examples where an exact key still goes wrong**

- **Stale key:** at 09:00 a customer asks "What is the refund window?" and the cached answer says 30 days. At 11:00 the policy page changes to 14 days, but the cache key omits the document/index snapshot and the TTL is 24 hours. The same normalized request at 15:00 replays 30 days. Fix: include the source/index snapshot, bound the TTL by freshness, and invalidate on document update. A prompt or model version bump alone would not catch this.
- **Unauthorized hit:** an HR or legal assistant answers an authorized principal from restricted documents, and the key includes tenant, prompt version, and request but not the principal's authorization scope or policy version. After a role change or permission revocation, the same normalized request can replay an answer containing restricted content (or derived from a tool the current principal cannot call). Even within one tenant, identical text does not imply identical entitlement. Fix: include authorization/policy scope in the key, re-check authorization on every hit, and deny or regenerate on mismatch; never share exact or semantic answers across tenants.
- **Previously wrong cached response:** a prompt bug or unverified citation produces a wrong answer at 09:00, and every identical request is served that answer from cache. The cache is working as designed; the answer is still wrong. Fix: evict the entry when a bad answer is reported or an eval/human review flags it, bump the prompt/schema/index version as part of the fix, and sample cached hits in quality evaluation so cached traffic cannot hide a regression.

**Tests to require before trusting a cache**

- **Permission revocation:** prime the cache as an authorized principal; revoke a role, remove a document grant, or change tenant membership; repeat the identical normalized request; assert no restricted content is returned (miss, regeneration with an authorization filter, or explicit denial) and that the audit log records the decision. Also assert cross-tenant misses, and cross-principal misses unless entitlements are proven to cover the request.
- **Previously wrong cached response:** prime an entry with an answer that is wrong or has a fabricated citation (as if it had been cached before the defect was discovered); trigger the correction path (bad-answer report, prompt/index/schema version bump, or incident purge); repeat the request; assert the old entry is not replayed and corrected output is generated or retrieved. Assert eval runs sample or bypass cache hits so a cached wrong answer is detectable.
- **Source/index change:** update or delete a source document and assert invalidation (or TTL expiry) forces regeneration rather than replaying stale evidence.
- **Key/version change:** bump prompt, model, schema, or embedding-model version and assert entries under the old version are not reused.
- **Semantic negatives:** near-miss questions (entity swap, date change, negation, different scope or authorized data) must not hit; threshold changes require a regression comparison of false-hit and miss rates.
- **Reuse contract unit tests:** canonicalization changes and every key component (tenant, principal, authorization scope, snapshot, versions, validity window) should flip the key or fail the hit check.

Also cache **retrieval results** (query → chunk IDs, scoped by authorization and index snapshot) and **embeddings** (text hash → vector, keyed by embedding-model version). Neither exact nor semantic answer caches may cross tenant boundaries, and an answer must not be reused across authorization scopes without a fresh authorization check. Shared system prompts are better handled by prefix caching (where the provider/runtime offers it, under the assumptions in the cost section) than by whole-answer caching, since the answer also depends on the question and retrieved evidence.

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

Route to humans when the model is uncertain (low retrieval score, low self-consistency), the action is high-impact (refund, ban, external send), or policy requires it. The review UI must show the evidence (sources, tool calls), capture a structured verdict, and write it back as labeled data. Measure review rate, overturn rate, and reviewer agreement — if humans always agree with the model, the review step is theater. For the full product-side treatment — decision support vs autonomy, evidence presentation, abstention UX, editable approvals, reviewer ergonomics, appeal/redress, and usability/oversight evaluation — see [AI Product & Human Oversight Design](ai-product-human-oversight.md).

### Data and Feedback Loops

Capture implicit signals (accepted/edited/rejected suggestions, citation clicks, escalations) and explicit ones (ratings with reason codes). Define how each signal becomes eval data or training data, who labels it, and the cadence. Guard the loop: deduplicate, filter PII, and keep a frozen holdout so you can detect regressions instead of training on your own outputs blindly.

### Build vs Buy

| Lean buy (API/managed) when | Lean build (self-host/own) when |
|-----------------------------|----------------------------------|
| Proving product value; volume is modest | Sustained high volume where unit cost dominates |
| No strict data-residency blocker | Data cannot leave your environment |
| Model quality from frontier APIs is the differentiator | You need deep customization, fine-tuning, or latency control |

State the exit cost either way. An internal provider interface — one place for calls such as generate, stream, embed, tool-call, and usage — keeps call sites stable and **reduces migration work**. It does **not** make a provider swap a simple config change: the interface does not by itself normalize prompt behavior, tool dialects, structured-output modes, streaming/cancel semantics, usage accounting, safety filters, quality, latency, cost, privacy terms, or fallback capacity. Budget an adapter per provider and a regression comparison before traffic moves.

**Portability checklist — adapters and regression comparisons**

| Surface | What still differs behind the interface | Adapter + regression comparison before switching |
|---------|-----------------------------------------|---------------------------------------------------|
| Prompts and templates | chat-role and system-message semantics, tokenization and token counts, context limits, model-specific prompt sensitivity | provider-specific template rendering; golden-set task success, token counts, and context-limit checks |
| Tools | tool-schema dialect and strictness, function-calling format, parallel-call and error semantics, description sensitivity | schema translation plus argument validation; tool-selection and argument-accuracy evals |
| Structured output | strict JSON-schema vs function-call vs grammar/regex modes, supported JSON-Schema subset, refusal and truncation behavior | adapter that maps each mode and validates client-side; schema pass-rate and repair/retry tests |
| Streaming and cancel | chunk and event types, finish reasons, usage fields, cancel propagation and whether cancel stops compute or billing | normalized event stream; tests for stop, finish, error, mid-stream failure, and cancellation without silent truncation |
| Usage accounting and limits | token counting, cached-token accounting, rate limits and quotas, batch and tier terms | reconcile client-side token counts with invoices; per-tenant budgets and quotas; load test at peak limits |
| Safety | provider content filters and moderation, abuse monitoring, data-retention and training terms, incident escalation | policy-violating prompt tests and red-team evals; contract and security review; documented data flow |
| Quality | model behavior can change across versions, even within one provider | versioned golden-set eval on real slices; human-review sample; acceptance and escalation rates; canary rollout |
| Latency | TTFT, throughput, p95/p99 tails, rate-limit backoff, region and network path | load test at the target peak (e.g., ~35 QPS and ~210 in-flight) and compare TTFT and completion latency |
| Cost | price sheet, cache and batch terms, retries, tool calls | price both providers by workload slice using [the cost breakdown above](#priced-cost-breakdown-illustrative) and serving-side math in [Napkin Math](ai-inference-napkin-math.md); compare cost per successful task |
| Privacy | residency, retention, logging and subprocessors, deletion, no-training terms | legal and security review; data-flow map; per-provider config; deletion and access tests |
| Fallback capacity | whether the backup provider, region, or model can absorb peak traffic during an outage, and which features degrade | reserve quota or pre-provision capacity, or document the degradation; failover drill; verify fallback quality and mode support |

Do not assume feature parity: a provider-specific caching discount, batch API, context window, or strict-schema mode may have no equivalent on the backup. List these in the adapter contract and decide whether to emulate them or degrade; verify current provider documentation, model versions, and contract terms rather than relying on a past comparison.

**Fallback capacity is part of the portability bill.** A second provider whose quota cannot absorb the ~35 QPS peak — or whose fallback model lacks structured output or tool support — is a smaller degradation path, not a hot standby. Keep it warm only if it is tested; otherwise define a smaller-model, shorter-context, cached-answer, or retrieval-only ladder (see [Fallback and Graceful Degradation](#fallback-and-graceful-degradation)).

Hybrid is common: buy the primary model path while owning retrieval, evaluation data, and a tested fallback. Re-evaluate at scale milestones, not on vibes. Because provider behavior, model versions, limits, and prices change, record the model version and date for every comparison and re-run the regression suite when a pinned version or contract changes.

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

**"How do you keep answers fresh?"** Separate knowledge (index) from behavior (model/prompt). Incremental index updates with document versioning and TTLs; cache keys include tenant/principal, authorization scope, model/prompt version, and source/index snapshot, with a bounded validity window and invalidation on source, permission, or policy changes so stale or unauthorized entries do not replay; show source timestamps in answers; for truly live data, use tools (query the source of truth at request time) instead of re-embedding.

**"How does this scale 10×?"** Stateless orchestration behind a load balancer; cache and retrieval absorb read load; model tier scales via provider quota or GPU autoscaling on queue depth/concurrency; async path absorbs batch work. Identify the actual bottleneck with numbers — usually token throughput or a hot index shard, not the web tier.

**"How do you control cost?"** Attribute cost per tenant, feature, and workload slice first (you can't cut what you can't see), then price input, output, retrieval, tool, infrastructure, retry, and cache effects separately and apply the levers conditionally: output caps when the output price premium is high, context/retrieval cuts where recall and grounding hold, routing where a quality floor is measurable, caching where the reuse conditions hold, and batching only for non-interactive work. Set budgets and alerts; degrade to cheaper tiers at the margin rather than failing.

**"How do you handle privacy?"** Data classification and minimization before anything else; PII redaction where feasible; encryption in transit/at rest; tenant-scoped retrieval and caches; no-training/retention terms with vendors; regional pinning; access-controlled logs with retention limits; deletion propagates to indexes, caches, and backups on a defined schedule.

**"How do you evaluate quality?"** Layer it: component evals (retrieval recall@k, tool-call accuracy), task evals (groundedness, exact match/rubric-graded answers on a versioned golden set), and online evals (acceptance rate, escalation rate, A/B on business metrics). LLM-as-judge is useful for scale but must be calibrated against human labels and re-checked for drift.

---

## Answer Template and Final Checklist

**60-second skeleton to say out loud:**

> "Users/use case: ___. Success metric: ___. Risk if wrong: ___. Scale: ___ QPS, ___ tokens/request, p95 budget ___, cost ceiling ___. Baseline: ___. I'd use ___ (prompt/RAG/fine-tune) because ___. Request path: ___. Sync for ___, async for ___. Cache ___, route ___, stream ___. Quality measured by ___; fallback is ___; human review when ___."

**Final checklist:**

- [ ] Use case, users, success metric, and worst-case risk stated before any model choice
- [ ] Baseline named; every added component justified against it
- [ ] QPS, token volume, latency budget, and cost per request or successful task estimated with visible math and stated assumptions
- [ ] Model approach (prompt/RAG/fine-tune/classical) chosen with a reason
- [ ] Sync/async boundary, streaming, cache reuse conditions, and batching decisions explicit
- [ ] Fallback ladder and degradation behavior defined
- [ ] Tenant and authorization isolation enforced in retrieval, cache, logs, and quotas
- [ ] Evals: offline golden set + online signal + release gate
- [ ] Human review path with feedback captured as labeled data
- [ ] Build-vs-buy stance with a provider interface, per-provider adapters, and regression comparisons that reduce the exit cost
