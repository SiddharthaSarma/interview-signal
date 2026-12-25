# Production AI Interview Questions — Scenario Bank

A companion to the [Interview Question Bank](ai-interview-questions.md) for **senior artificial intelligence (AI) and large language model (LLM) application and platform engineering interviews**. Where the core bank asks "what is it?" and "how would you design it?", this bank adds constrained production scenarios: diagnose a symptom, make a tradeoff under a deadline, do the capacity math, and defend what you would measure.

> **Scope:** this edition covers **Tracks 1–5** (25 constrained scenarios), **Track 6** (3 timed staff scenarios), and **two staff-level design rounds**. It is framework- and provider-neutral by design. Numerical examples are illustrative teaching assumptions, not vendor limits or promises; state your own assumptions, show the arithmetic, and cite current provider documentation for any version-specific claim.

> **How to use this bank:** Give a closed-book answer aloud in 6–8 minutes before reading the model answer. Then answer the follow-up twists without notes. A strong production answer is not a list of technologies—it connects a user-visible outcome to failure modes, controls, fallbacks, evidence, and residual risk. Record gaps and revisit the same question after 48–72 hours with one changed constraint.

> **For model and serving internals:** Use [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) for graphics processing unit (GPU)-level inference math, attention and Mixture-of-Experts (MoE) architecture choices, quantization, speculative decoding, parallelism, and self-hosted serving design. That guide includes an [abbreviations glossary](ai-staff-llm-inference.md).

**Levels (shared L1–L4 rubric):** Both question banks use one rubric. The Tags label is the source level; the mapped `level` field is deterministic: **Core = L1** (solid fundamentals and guided diagnosis—the same meaning in both banks), **Core/Senior = L2** (bridge), **Senior = L2** for explain/derive/code/trace-debug prompts and **L3** for design/incident/behavioral/project prompts (independently owns production systems and their tradeoffs), **Senior/Staff = L3 or L4** depending on format, and **Staff = L4** (sets standards across teams, ambiguous scope, or platform-wide risk). The shared rubric and mapping rules are in `docs/ai-question-taxonomy.md`; the full answer scripts live in the [Interview Question Bank](ai-interview-questions.md).

---

## Table of Contents

1. [How to use this bank](#how-to-use-this-bank)
2. [Production answer spine](#production-answer-spine)
3. [Track 1: Reliability, Latency, and Scale](#track-1-reliability-latency-and-scale)
4. [Track 2: Cost, Capacity, and Inference Economics](#track-2-cost-capacity-and-inference-economics)
5. [Track 3: Deployment, Upgrades, and Rollback](#track-3-deployment-upgrades-and-rollback)
6. [Track 4: Observability and Incident Response](#track-4-observability-and-incident-response)
7. [Track 5: Security, Privacy, and Governance](#track-5-security-privacy-and-governance)
8. [Track 6: Staff Scenarios and Timed Design Prompts](#track-6-staff-scenarios-and-timed-design-prompts)
9. [Design Round 1: Enterprise LLM Gateway](#design-round-1-enterprise-llm-gateway)
10. [Design Round 2: Durable Agent Execution Platform](#design-round-2-durable-agent-execution-platform)
11. [Scoring Rubric for Design Rounds](#scoring-rubric-for-design-rounds)
12. [Final Production Readiness Checklist](#final-production-readiness-checklist)
13. [Standards and Further Reading](#standards-and-further-reading)

---

## How to use this bank

This is a practice bank, not a script to memorize. Each question uses the same structure:

- **Tags and level:** what the scenario probes and the source level label; the shared L1–L4 rubric mapping is in `docs/ai-question-taxonomy.md`.
- **Format, family, domain, and roles:** optional metadata fields on the raw question (`**Domain:**`, `**Format:**`, `**Roles:**`, `**Family:**`, `**Variant of:**`) that the extractor turns into `domain`, `format`, `roles`, `familyId`, and `variantOf`. They mark whether a prompt is an incident, design, trace-debug, or spoken explain exercise, which role tracks it fits, and which questions are variants of the same scenario family. A mock round includes at most one variant per family; long timed prompts are practised in the Answer lab and as written/whiteboard exercises instead.
- **Scenario:** the prompt an interviewer might ask, including constraints. If an interviewer leaves a constraint out, state your assumption and continue.
- **What they are testing:** the judgment behind the question.
- **Strong answer:** the mechanisms, tradeoffs, controls, and metrics a strong response connects. It is deliberately more complete than a 60-second interview answer so you can adapt it to your context.
- **Follow-up twists:** answer these aloud after your first answer. Senior candidates are separated by how they respond when a constraint changes.
- **Red flags:** statements or omissions that signal production risk.
- **Related reading:** the relevant deep-dive chapter in this guide.

**Related core questions:** Use the [Interview Question Bank](ai-interview-questions.md) for spoken model answers and fundamentals: Q13–Q15 for prompting and tool use, Q16–Q19 for Retrieval-Augmented Generation (RAG), Q20–Q25 for agents and harnesses, and Q36–Q41 for production, safety, and reliability. Use this bank for constrained production scenarios and deeper tradeoff math.

## Production answer spine

When you do not know where to start, answer in this order:

1. **Outcome and constraint:** Who is affected, what must remain true, and what is the service-level objective (SLO), budget, or risk boundary? State missing numbers as assumptions.
2. **Failure model and blast radius:** What can fail or be slow, how does it manifest, and who or what does it hit? Distinguish the probabilistic model from deterministic system behavior.
3. **Mechanism and control:** What actually enforces the property? Put authorization, idempotency, budgets, and validation in code and infrastructure, not only in prompts.
4. **Fallback and recovery:** What happens when the mechanism fails or a dependency is slow? Define a ladder that is tested, preserves security, and fails honestly.
5. **Evidence:** Which Service-Level Indicator (SLI), quality signal, audit event, or test proves it works? Include the denominator, slice, and confidence where relevant.
6. **Tradeoff and trigger to revisit:** What does this choice cost in money, latency, complexity, or user experience, and what evidence would change the decision?

---

## Track 1: Reliability, Latency, and Scale

### Q1. The four-second multi-step budget

**Tags:** Senior · Reliability, latency budgets, retries, fallbacks · 8–10 min
**Format:** design
**Family:** fallback-degradation
**Variant of:** ai-bank-q41

**Scenario:** An interactive support assistant has a p95 target of 4 seconds from user submit to completed answer. A request may include authentication, query rewriting, embedding, retrieval, reranking, and up to eight sequential model or tool steps. Design timeout, deadline, cancellation, retry, and fallback behavior. Where do p95 and p99 come from, and how do you keep background work from consuming interactive capacity?

**What they are testing:** Whether you treat latency as an end-to-end budget rather than a per-call timeout, and whether you understand tail amplification and retry feedback loops.

**Strong answer:**

- **Budget in absolute time.** Attach a deadline at admission. Every downstream call receives `min(call_cap, remaining_time - downstream_reserve)`. Pass the deadline and trace context through async queues and tool calls. When time is gone, stop spending more; return the best honest partial or fallback result instead of starting another expensive step.
- **Do the tail math.** If eight sequential steps each have a 95% chance of meeting their individual budget and were independent, the chance that all eight meet it is `0.95^8 ≈ 0.66`—not 95%. End-to-end p95 is measured separately. With parallel fan-out, the request waits for the slowest branch, so the maximum has a heavier tail as branch count grows. Percentile latencies cannot simply be added; measure the composed path under realistic concurrency.
- **Allocate by route.** Use measured per-stage distributions to give each stage a sub-budget and a reserve for validation, network retry, and rendering. Streaming lowers perceived time to first token (TTFT) but not total generation time or your completion deadline.
- **Retry only what is safe.** Retry transient failures on idempotent reads within remaining budget, with a cap, jitter, and a global retry budget. Do not retry validation errors or an ambiguous write. Retrying a slow step increases its tail and adds load; hedging a read can reduce tail latency but duplicates compute and cost, so use it selectively.
- **Cancel end to end.** Client disconnects, deadline expiry, and user cancellation should cancel streaming generation and in-flight tool calls where supported. Cancellation is best-effort; reserve worst-case cost until completion. Do not let a cancelled agent keep running unattended.
- **Isolate capacity.** Separate interactive and batch pools/queues, or use weighted admission that always reserves headroom for latency-sensitive traffic. Apply backpressure and load shedding before queues become unbounded. Degrade by dropping optional work first—reranking, query rewriting, additional agent steps—not security or authorization checks.
- **Measure what users feel.** Track end-to-end p50/p95/p99, TTFT, time per output token (TPOT), queue wait, retries per request, timeout and cancellation rates by route, and deadline misses. Break down by model and tool because an agent's tail is usually a composition of dependency tails.

**Follow-up twists:**

1. One tool already returns 3.5-second p99 results on 2% of calls. Do you raise the overall SLO, cap that tool, cache safe results, or move the route async? Defend the decision using the distribution.
2. Traffic triples. Which degradations happen first, and how do you ensure a large customer cannot consume all interactive headroom?
3. The provider cannot cancel a generation after disconnect. How does that affect capacity planning, billing, and retry logic?

**Red flags:** Setting every call timeout to the full 4 seconds; retrying every timeout without deadline awareness; assuming a fast median is enough; adding prompt instructions such as "be faster"; optimizing average latency while ignoring p99 and retries.

**Related reading:** [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md), [Agent Harness](ai-agent-harness.md).

---

### Q2. Provider overload and a retry storm

**Tags:** Senior · Reliability, backpressure, rate limits, load shedding · 8–10 min
**Format:** incident
**Family:** fallback-degradation
**Variant of:** ai-bank-q41

**Scenario:** During peak traffic your primary provider returns elevated 429 and 503 responses and slow TTFT. Per-tenant traffic is uneven, and one customer's batch workload is affecting interactive users on other tenants. Walk through admission control, retries, fallback, and load shedding. How do you prevent clients from making the overload worse?

**What they are testing:** Whether you understand quota semantics, global versus per-request retry behavior, fairness, and the difference between throttling and failure.

**Strong answer:**

- **Separate signal from cause.** Monitor provider 429/5xx, `Retry-After`, TTFT and completion latency, local token and request quotas, in-flight requests, queue age, and concurrency per provider, region, tenant, and priority. 429 means admission was rejected; a timeout after sending a request is ambiguous and may follow a committed write. Treat those differently.
- **Admission before generation.** Enforce per-tenant/per-tier requests-per-second, input/output tokens, concurrency, and budget limits. Provider quotas are usually shared across a tenant base and expressed in requests and tokens; leave operational headroom and map local quotas below contracted limits. A `Reserve` and reconcile token usage because output length is unknown at admission.
- **Backpressure honestly.** Return 429 with a sensible deadline/retry hint, or queue work for a bounded wait only when the caller can tolerate it. Use per-tenant fair queues and separate pools or weights so one batch customer cannot starve interactive traffic. Stop accepting work before memory queues grow unbounded.
- **Bound retries globally.** Retry transient errors only for idempotent operations, with capped exponential backoff and jitter, honoring `Retry-After`. Add a retry budget shared across callers so a provider brownout does not turn into a multiplicative retry storm. Avoid synchronized retry waves; never retry on an unbounded loop. For writes, reuse the same idempotency key or reconcile before retrying.
- **Break the failure chain.** Use per-provider/per-region circuit breakers so workers stop hammering a failing dependency. When open, route to an evaluated secondary provider/model/region, or degrade: shorter context, fewer agent steps, a smaller model, retrieval-only answers, or human handoff.
- **Reserve and protect.** Route fallback policies differ by data classification and risk. Keep warm reserved capacity for critical routes where the contract allows; do not let every workload fail over simultaneously to a secondary with no capacity. Shed async/low-priority load first. Ramp traffic gradually after recovery to avoid a thundering herd.
- **Close the loop.** Dashboards show goodput versus attempts, throttle rate, retry amplification (`attempts / original requests`), timeout rate, queue age, and per-tenant fairness. Alert on SLO burn and queue age, not only provider error codes. Review capacity in tokens, not only requests.

**Follow-up twists:**

1. The secondary provider has sufficient raw token quota but a lower rate of tokens per second and a different output quality profile. What must be true before you route 30% of traffic there?
2. Your service returns a timeout after a request was accepted upstream. Which retries are safe, and what must the write path provide?
3. Peak traffic is predictable every Monday at 09:00. How would you proactively shape load instead of only reacting?

**Red flags:** Retrying every failed request three times locally with no global budget; unlimited in-process queues; sending all tenants to the cheapest fallback at once; assuming 429 or 503 always means the request did not execute; blaming the provider without instrumenting your own amplification.

**Related reading:** [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md), [Prompting and Tool Use](ai-prompting-tools.md).

---

### Q3. Graceful degradation when a dependency fails

**Tags:** Senior · Reliability, risk-tiered fallback, product behavior · 6–8 min
**Format:** design
**Family:** fallback-degradation
**Variant of:** ai-bank-q41

**Scenario:** A customer-support agent depends on a primary model, a vector index, policy retrieval, an order-lookup tool, and a refund tool. Design a degradation policy for partial outages. Which capabilities remain, which stop, and how do you prove fallbacks are trustworthy?

**What they are testing:** Product-risk judgment, ability to define failure domains, and whether security or quality controls are accidentally weakened during incidents.

**Strong answer:**

- **Tier capabilities by consequence.** Read-only policy answers may tolerate a smaller model, reduced retrieval, or static help-center results. Order lookup may continue with a tested secondary backend. Money-moving writes should fail closed when authorization, policy checks, idempotency, or approval cannot be guaranteed. A read can degrade; a write with uncertain state should stop, reconcile, or escalate.
- **Map dependency failures explicitly.** Primary model down → tested secondary model or region if data policy allows, otherwise transparent "assistant unavailable" with search/human handoff. Vector index down → keyword retrieval or cached authorized content, not ungrounded confident answers when grounding is required. Reranker down → top-k retrieval only if recall was measured without it. Order tool down → read-only status with honest "cannot check account"; never invent an order state. Refund tool down or ambiguous → do not retry blindly; queue only if the user consent and eventual execution semantics are defined.
- **Keep security invariants non-degradable.** Authentication, server-side authorization, tenant filters, output rendering safety, and approval for consequential actions remain enforced on every path. Do not switch to an unapproved provider or bypass retrieval ACLs during an incident.
- **Make fallback selection dynamic but controlled.** Use health checks plus SLO/circuit-breaker state, with an explicit pre-authorized policy per route. A fallback model gets a reduced capability set or stricter output validation, not silent replacement with unknown behavior. Keep warm capacity for the paths that will absorb traffic.
- **Tell the truth in the interface.** Users should know when they are seeing a reduced capability or human handoff. Partial answers should label missing evidence; never silently truncate and present as complete. For writes, preserve the pending state and explain what happens next rather than implying success.
- **Prove fallback quality before the incident.** Run the same golden, safety, and permission-isolation suites against degraded modes. A fallback without evals is an untested product. Exercise failures in game days; measure fallback success, misleading answers, escalation rates, and recovery time after primary restoration.

**Follow-up twists:**

1. The product team says all fallbacks harm conversion. How do you quantify risk and negotiate an acceptable degraded mode for the highest-volume read-only flow?
2. The cheaper fallback model is available only in another region. What privacy, residency, latency, and capacity questions must be answered first?
3. During a partial outage, how do you keep the fallback from becoming the new permanent default without evaluation?

**Red flags:** Disabling guardrails "temporarily" to keep availability; having only a retry as a fallback; routing all refunds to a secondary provider with an untested prompt; assuming a warm fallback has capacity; silently showing an ungrounded answer when retrieval is down.

**Related reading:** [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

### Q4. Validation after tokens have already streamed

**Tags:** Senior · Reliability, streaming, output validation · 6–8 min
**Format:** design
**Family:** structured-output-streaming
**Variant of:** ai-bank-q13

**Scenario:** An assistant streams answers and tool-call proposals to users token by token. A validator can detect schema, citation, policy, or safety failures, but some text may already be visible when it fails. Design validation, filtering, cancellation, and failure behavior for streaming responses and tool calls.

**What they are testing:** Understanding that streaming changes the timing of validation and that already-disclosed content cannot be unsent.

**Strong answer:**

- **Split into layers with different timing.** Validate inputs and authorization before generation. Apply enforceable content controls before bytes leave your system. While streaming, run incremental structural parsing and lightweight safety checks with a bounded holdback buffer. Run full semantic, citation, and policy validation on the completed output. Do not claim the final validator protected content the user already saw.
- **Separate prose from authority.** Free-text tokens can be streamed with safe rendering. Tool-call arguments should be buffered, fully parsed, schema-validated, authorized, and—where required—approved before execution. Never execute a partially streamed function call, and never let streamed text alone authorize an action. If arguments are sensitive or high-impact, show the exact normalized action for approval after validation.
- **Prevent irreversible disclosure up front.** Personal data, secrets, hidden system instructions, and unverified citations need pre-output controls rather than after-the-fact filtering. Treat retrieval and tool output as untrusted data. Markdown/HTML must be sanitized so model output cannot inject active content, and URLs must not be dereferenced by a privileged client.
- **Define mid-stream failure semantics.** On failure, stop upstream generation, send an explicit error/incomplete event, mark or replace rendered output as invalid where the client supports it, and offer retry, escalation, or a safe fallback. Do not silently truncate and end the stream as if successful. Cancellation should propagate to model and tool calls, with cost accounted for.
- **Design the user state machine.** States include generating, validated-complete, failed-incomplete, cancelled, and escalated. The client should not enable downstream actions until the final validated event. Clear any optimistic UI that assumed success. The same rules apply to SSE, WebSockets, and voice output, though audio cannot be visually retracted.
- **Measure the right things.** Track time to first token separately from time to validated completion; validation failures before versus after first token; incomplete responses; retries; user abandonment; escaped unsafe content; and stream cancellation cost. Red-team partial outputs and mid-stream disconnects.

**Follow-up twists:**

1. A post-first-token safety classifier has a 300 ms budget. Where do you hold text back, and what does that do to perceived latency?
2. The answer contains citations generated at the end of a 600-token response. Can you stream the prose before validating citations? Explain the product tradeoff.
3. An interrupted stream produced half a JSON object that the client displays. What should the client and server each guarantee?

**Red flags:** Treating streaming validators as a security boundary for secrets already emitted; streaming tool arguments directly into an executor; silently ending on validation error; only validating at the API gateway; assuming client-side rendering fixes unsafe model output.

**Related reading:** [AI System Design](ai-system-design.md), [Prompting and Tool Use](ai-prompting-tools.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

### Q5. Duplicate refunds after a timeout

**Tags:** Senior · Reliability, idempotency, exactly-once effects · 8–10 min
**Format:** incident
**Family:** refund-idempotency
**Variant of:** ai-bank-q22

**Scenario:** An agent proposes a $40 refund through an internal tool. The downstream payments API commits the refund, then its response is lost to a network timeout. The agent retries; the customer later receives two refunds. Under concurrent retries and worker crashes, diagnose where idempotency broke and redesign the intent, dedupe, and reconciliation path.

**What they are testing:** Whether you know that end-to-end exactly-once delivery over a network is not achievable, and how to build effectively-once business effects.

**Strong answer:**

- **Name the failure precisely.** A timeout is an ambiguous outcome, not a failed operation. If the retry generated a new key—or no key—the downstream API saw two independent commands and correctly performed two refunds. A per-HTTP-attempt UUID does not deduplicate business intent. Crashes between recording intent and calling the tool can also orphan or lose work.
- **Create one identity per business intent.** When a validated refund is approved, persist a stable intent record with `intent_id`, normalized arguments, amount, tenant, order, approver/authorization evidence, and a deterministic idempotency key scoped to the payment operation. Reuse the same key across every retry of that intent. A genuinely new refund requires a new authorized intent—not a new key generated automatically after a timeout.
- **Write intent before the side effect.** Use a durable state machine/outbox: record `PENDING` intent and transition transactionally to `SENDING`; call the tool with the key; record the authoritative result. With concurrent workers, a lease/CAS transition ensures one active executor. If the worker dies after sending, another worker must reconcile before deciding anything.
- **Make dedupe authoritative at the executor.** The payment service should atomically enforce uniqueness of the idempotency key with the ledger write and store the original result for replays. If it already supports idempotency keys, use its documented semantics, key lifetime, request-hash checks, and concurrency behavior; do not build a check-then-act lookup around it. If another tool lacks idempotency, design compensation, a reconciliation/lookup capability, or require manual handling for ambiguous writes.
- **Reconcile unknown outcomes.** After a timeout, query by intent/key or use the downstream lookup API before retrying. Represent states `UNKNOWN`, `CONFIRMED`, `FAILED`, and `COMPENSATION_REQUIRED` explicitly. Only a definitive non-execution may be retried as a fresh send; an unknown stays pending reconciliation. Alert when unknowns exceed an age threshold.
- **Budget and stop.** Cap retries and total time per intent, and stop when an approval expires or policy changes. An agent loop must not treat a tool error as an invitation to invent a new approach to move money. Escalate to a human when the tool is non-idempotent or partially complete sequences cannot be compensated safely.
- **Commit budget before execution.** A crash after an external effect but before local commit can lose the budget event. Use durable intent/outbox records or a reservation/lease pattern so cost and step limits are conservative and reconciled. Do not hold a database transaction open across the model or network call.

**Follow-up twists:**

1. The payment provider has no idempotency API but does expose a read-only ledger search. How does your protocol change, and what latency does it add?
2. Two legitimate refunds of $40 for the same order are requested minutes apart. How do you avoid deduplicating the second valid action?
3. The tool call itself is slow and may be retried by a message broker. Where exactly is the dedupe boundary, and how do you test it?

**Red flags:** Generating a new idempotency key per retry; dedupe only in process memory; check-then-act without a unique constraint or atomic ledger operation; treating compensation as equivalent to an atomic transaction; relying on the model to "remember" it already issued the refund.

**Related reading:** [Agent Harness](ai-agent-harness.md), [Agents and Workflows](ai-agents-workflows.md), [Prompting and Tool Use](ai-prompting-tools.md).

---

## Track 2: Cost, Capacity, and Inference Economics

### Q6. Capacity math for self-hosted inference

**Tags:** Senior · Capacity planning, Little's Law, KV cache, GPU sizing · 10–12 min
**Format:** derive
**Family:** kv-capacity-math

**Scenario:** You are considering self-hosting a decoder-only model. Estimate concurrent sequences, key–value (KV) cache memory, GPU count, and headroom for a peak arrival rate and p95 Time To First Token (TTFT) / Time Per Output Token (TPOT) target. What changes if average context length doubles? What does memory math miss?

**What they are testing:** Whether you can reason quantitatively about concurrency and memory rather than saying "add GPUs," and whether you know the limits of a back-of-envelope calculation.

**Strong answer:**

- **Separate the constraints.** Capacity is limited by at least model weights, KV-cache memory, and compute/bandwidth needed for prefill and decode. Whichever binds first determines throughput for a workload. GPU memory is not interchangeable with GPU compute.
- **Use Little's Law for concurrency.** `L = λ × W`: concurrent requests ≈ arrival rate × time in system. At 50 requests/s peak and a 3-second mean end-to-end service time, about 150 requests are in flight on average. Batches and queues add waiting; use measured peak concurrency or model it explicitly. For bursty traffic, provision against a high percentile or admission-limit concurrency, not just steady average.
- **Estimate KV cache per token.** For a standard multi-head or Grouped-Query Attention (GQA) decoder, cache per token across all layers is approximately `2 × layers × KV_heads × head_dim × bytes_per_KV_element`, where 2 counts keys and values. GQA reduces KV heads relative to query heads. Prompt tokens and generated tokens both occupy the cache while a sequence is active, up to its allocated context.
- **Work an illustrative example.** Assume a model with 32 layers, 8 KV heads, head dimension 128, BF16 KV cache (2 bytes), and no KV quantization. Per token: `2 × 32 × 8 × 128 × 2 B = 131,072 B = 128 KiB`. A 4,096-token sequence uses `128 KiB × 4,096 = 512 MiB`. On an 80 GB GPU with 16 GB weights and 16 GB reserved for runtime/workspace/fragmentation—48 GiB usable for KV—that is at most about 96 full 4K sequences, fewer after allocator overhead and safety margins. Validate against the actual serving stack; paged allocation reduces fragmentation but does not remove the bytes.
- **Combine memory and flow.** If peak arrivals are 25 requests/s with 3 seconds mean duration, expected concurrency is 75. If all 75 might reach 4K context, KV need is roughly `75 × 0.5 GiB = 37.5 GiB`, which fits the illustrative memory pool but still requires compute/bandwidth validation against the TTFT and TPOT targets. At 50 requests/s, expected concurrency is 150 and one GPU is memory-short; a second replica or more KV capacity is required. Add N+1/failure-domain headroom for warm failover and account for tensor-parallel sharding rather than dividing naively.
- **Stress the assumption.** Doubling context to 8K doubles KV bytes per full sequence to about 1 GiB, so a fixed KV pool holds roughly half as many full-length sequences. Prefill attention work also grows superlinearly with sequence length, and long prompts raise TTFT. Tool/retrieval workloads often have a long-tail context distribution: size against a high-percentile context or enforce context caps, not only the mean. Output length also matters for total duration and cache occupancy.
- **Validate before buying.** Benchmark representative prompt/output length mixes and concurrency on the actual model, quantization, serving engine, and GPU. Measure TTFT, TPOT/inter-token latency, throughput, queue wait, OOM rate, and memory utilization. Continuous batching raises utilization but trades queuing delay and tail latency. Keep enough warm capacity for failover; model cold starts can be much slower than starting a web process.

**Follow-up twists:**

1. The workload is 80% short chat and 20% long-document questions. How could scheduling, context limits, or separate pools protect the chat SLO without stranding capacity?
2. Quantizing the KV cache cuts its memory in half. What do you need to re-evaluate before relying on that for capacity?
3. Peak concurrency fits memory, but p95 TPOT misses by 40%. What are the first three hypotheses and their measurements?

**Red flags:** Equating GPU memory with total capacity; forgetting that generated tokens also consume KV cache; using average context for worst-case memory; promising a p95 latency without a benchmark; assuming autoscaling solves model cold-start latency.

**Related reading:** [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md), [LLM Fundamentals](ai-llm-fundamentals.md).

---

### Q7. The bill grew 60%, traffic grew 10%

**Tags:** Core · FinOps, attribution, unit economics · 6–8 min
**Format:** trace-debug

**Scenario:** Monthly LLM spend is up 60% month over month. Request volume is up 10%, and average total tokens per request are up only 5%. Walk through how you would find the cause, which dashboards or queries you would use, and what you would fix first.

**What they are testing:** Structured cost diagnosis, understanding that cost is driven by attempts and mix as well as headline token averages, and observability maturity.

**Strong answer:**

- **Decompose the bill.** Cost is roughly `successful requests × attempts per request × (input tokens × input price + output tokens × output price + cached-token adjustments) + infrastructure`. A 60% rise with 10% volume and 5% average tokens means mix, retry/step multiplier, pricing, or attribution is shifting—not simple traffic growth. Average tokens can hide a rising share of very long requests on a more expensive model.
- **Check the simplest external changes first.** Did prices, provider tiers, committed-use discounts, batch discounts, or a model alias behind the same name change? Did a fallback become active? Did the EUR/INR exchange rate matter if billing currency differs? Is finance allocating another product's usage into the same tag?
- **Break down with telemetry, not monthly aggregates.** Query normalized spend per model/provider/route, input versus cached-input versus output tokens, and median/p95 tokens by feature, tenant, prompt version, and request type. Track requests per user action, agent steps and tool loops per request, failed and cancelled requests, retry counts, and cache-hit rates. Instrument every model call with a usage record tied to a parent request/trace, not only the final response.
- **Test likely internal causes.** A prompt change may add a large few-shot prefix and reduce provider prefix-cache hits; a router change may send simple traffic to a premium model; output verbosity may increase even when input tokens are flat; retries or extra agent loops may add calls per user request; failed or duplicate async replays may call models without shipping value; an expensive reasoning/effort setting may be on by default. Token count growth can also be nonlinear by task type even when the overall average looks small.
- **Quantify unit cost.** Segment cost per accepted answer, per resolved ticket, and per successful task. If volume is flat in outcomes but cost per success is rising, improve efficiency or fix an outcome problem; if the business grew, compare marginal cost per added outcome with forecast. Exclude one-off backfills or migration re-embedding from run-rate unless recurring.
- **Prioritize fixes by impact and risk.** Remove unused retries or steps; cap context/output where evals support it; recover cache efficiency (prompt-prefix placement, safe exact caches); route easy traffic to evaluated cheaper models; batch offline work. Add per-tenant/feature budgets, alerts on cost per success and cost anomalies, and chargeback tags. Validate every lever against quality and latency on the same slices.
- **Close gaps.** Ensure failed and cancelled calls are billed visibly, usage records are emitted once per model response and deduplicated for billing, and price catalogs are versioned. Make cost an alert on the rate of spend, not only a monthly finance review.

**Follow-up twists:**

1. The increase is entirely from one tenant whose request count barely changed. How do you distinguish an abusive workload, a legitimate new use case, and a product bug efficiently?
2. Your provider starts offering discounted cached input tokens. How do prompt layout and tenant isolation interact with capturing that saving?
3. The cheapest fix improves cost per request by 30% but increases retries after validation failure. What is the right metric to decide?

**Red flags:** Looking only at total monthly spend; averaging tokens across wildly different routes; ignoring failed/cancelled calls and agent steps; no owner or tenant attribution; cutting output tokens or context length without quality gates.

**Related reading:** [MLOps](ai-mlops.md), [AI System Design](ai-system-design.md), [Evaluation](ai-evaluation.md).

---

### Q8. Token-aware quotas when usage is known at the end

**Tags:** Senior · Multi-tenancy, quotas, budgets, fairness · 8–10 min
**Format:** design
**Family:** kv-capacity-math
**Variant of:** ai-production-q6

**Scenario:** Design per-tenant budgets and fair rate limits for free and paid tiers. Requests vary from 500 to 100,000 input tokens and output is capped but unknown until generated. One tenant can also run long agents that call tools repeatedly. How do you enforce token and cost quotas without starving other tenants or letting a tenant overspend?

**What they are testing:** Whether you can design admission and accounting for a variable-cost resource, handle postpaid settlement, and separate rate limits from budgets.

**Strong answer:**

- **Authenticate and attribute at the edge.** Derive tenant, user, feature, environment, and price plan from trusted credentials, never request-body fields. Keep separate dimensions for requests per minute, input tokens, output tokens, concurrent generations, agent steps/tool calls, and monetary budget. One limit is not enough: large prompts can exhaust output-token capacity, and runaway loops consume concurrency and money without high QPS.
- **Reserve then settle.** Estimate input tokens before the call and hold a worst-case output allowance (`max_output_tokens`) plus expected tool/step reserve against tenant and feature budgets. Admission is atomic—multiple concurrent requests cannot each see the same remaining balance. After generation, reconcile the reservation with provider usage (actual input, cached input, output, retries); release the unused hold. For streams and long outputs, emit periodic usage events so the control plane can enforce caps mid-generation via a stop signal; otherwise bounded output caps are the backstop.
- **Handle multi-step agents as a whole.** Charge each model and tool call to a parent run with inherited tenant/feature labels. Reserve a bounded run budget or stop admitting new steps when it is exhausted. Retries, regenerations, fallbacks, and manual reruns consume budget too. Tool costs may be measured in API units or GPU time; normalize them into a common cost currency without pretending they are actual dollars.
- **Separate limits from policy.** Free tiers can have low concurrency and route cheap models; paid tiers get higher weights, reserved headroom, or opt-in burst. For provider limits shared across tenants, map total contract quota minus buffer into local pools. Use weighted fair queues and per-tenant concurrency caps so one tenant cannot occupy all workers or an entire upstream connection pool. Protect a shared interactive pool from optional batch work.
- **Define failure and overspend semantics.** Soft limits may route to a cheaper model or queue async work; hard limits reject with clear status and reset time, or stop generation with an incomplete notice. Suspended accounts retain access to billing/support. A reserved-cost model prevents overspend by construction; a postpaid-only alert does not. If upstream returns more usage than reserved, record the discrepancy and page; do not silently borrow another tenant's quota.
- **Make it observable and auditable.** Dashboards show utilization, rejected requests, weighted queue wait by tenant, reservations outstanding, settlement lag, budget exhaustion, and overage incidents. Usage records must be idempotent—retries of metering should not double-charge or lose calls. Test concurrent budget races, streaming disconnects, provider slow responses, and plan changes mid-period.

**Follow-up twists:**

1. Finance wants chargeback reconciled to the provider invoice within 1%. What gaps remain between request-level metering and an invoice?
2. A legitimate enterprise tenant needs a temporary burst for a launch. How do you sell and isolate that without degrading everyone else?
3. A single request can consume a tenant's entire daily budget. How should the API prevent one call from monopolizing shared capacity?

**Red flags:** Only request-per-minute limits; checking quotas in application memory; enforcing limits by asking the model to stop; postpaid alerts with no hard budget; counting only successful requests; sharing provider credentials without local tenant attribution.

**Related reading:** [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

### Q9. When is an LLM cache actually safe and profitable?

**Tags:** Senior · Caching, correctness, privacy, invalidation · 8–10 min
**Format:** explain

**Scenario:** Product wants to cut model spend by enabling exact, semantic, prompt-prefix, embedding, and retrieval caches. Define when each is safe, what belongs in its key, how invalidation works, and how you measure net savings rather than hit rate.

**What they are testing:** Whether you understand the correctness scope of cached state and can tie cache design to authorization, freshness, and economics.

**Strong answer:**

- **Start with the correctness scope.** A cache entry is reusable only when the same output or intermediate is valid for the new request. Key dimensions usually include canonicalized content, tenant and effective authorization scope, model/provider version, prompt/template version, tool/policy configuration, and relevant source-index version. Personalization, locale, time-sensitive facts, and conversation history must be part of the key if they can change the answer. Never share cached private content across authorization boundaries; a shared FAQ cache and a per-user cache are different trust domains.
- **Exact caches are the safest starting point.** Normalize whitespace, case, and irrelevant formatting only when that preserves meaning. Cache deterministic intermediate outputs—embedding of identical text for a pinned preprocessing and embedding-model version, or retrieval IDs for the same query/filter/index version—before caching full answers. For answer caches, exclude side-effecting or account-specific responses and version the full configuration that produced the answer.
- **Prompt-prefix cache is a serving optimization, not an answer cache.** Providers or self-hosted engines can reuse processing when a stable prefix is identical, so place static instructions first and dynamic tenant/user content later. It saves compute, not correctness risk—but don't share a prefix in a way that violates provider data-isolation terms or leaks tenant-specific instructions. Check actual hit rates because routing, whitespace, and dynamic content early in the prompt can defeat reuse.
- **Semantic caches need a narrow eligibility envelope.** Embedding similarity is not logical equivalence. Use only for low-risk, high-duplicate intents where a near-equivalent answer remains correct—not account balances, legal/medical guidance, actions, time-sensitive facts, or answers requiring precise citations. Scope by tenant, intent/classifier, locale, model and policy version, and short TTL. Set and evaluate the similarity threshold on real paraphrases and adversarial near-misses; log hits and sample-audit them. When in doubt, bypass the cache.
- **Invalidate by version and events.** Use immutable version namespaces (prompt v18, index alias `docs_v42`) so deployments cut over to fresh cache namespaces rather than trying to enumerate every key. Invalidate on document edits/deletions, ACL/role changes, policy or model changes, and user logout/revocation where applicable. TTL is a backstop, not the only freshness mechanism. A cache hit for retrieval must still be filtered or proven scoped to current authorization.
- **Measure net value.** Savings = avoided model/retrieval cost and latency for hits minus lookup/embedding overhead, cache storage, evals, invalidation work, and cost of stale/wrong answers. Track hit rate and avoided cost by cache class, false/stale hit rate from audits, p95 added latency on misses, memory spend, and incidents. A high hit rate on trivial requests may save little; a small hit rate on expensive calls may pay off. Provide a tenant/route kill switch and fall back to normal computation on cache service failure without bypassing authorization.

**Follow-up twists:**

1. A document is corrected but the underlying chunk IDs remain in a retrieval cache. What invalidation events and tests catch this?
2. An enterprise customer requires data not to be shared across its own business units. How does that affect "same tenant" cache scope?
3. Semantic cache similarity is lowered from 0.95 to 0.85 and hit rate doubles. What evaluation and rollout would you require before shipping?

**Red flags:** Global answer cache keyed only by the query string; semantic caching for everything; long TTL as the only invalidation strategy; ignoring document or permission changes; quoting hit rate without avoided cost or stale-answer evidence; caching writes or tool calls.

**Related reading:** [RAG](ai-rag.md), [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md).

---

### Q10. API versus self-hosting total cost of ownership

**Tags:** Staff · Build vs buy, unit economics, strategy · 10–12 min
**Format:** explain

**Scenario:** Your product makes about 5 million LLM calls per day with a diurnal peak and strict latency targets. An executive asks whether to move from a frontier API to a self-hosted fine-tuned model to save money. Build the decision framework, the math you would demand, and the migration path.

**What they are testing:** Executive-level judgment, total cost thinking, and whether you can resist a simplistic `$ per million tokens` comparison.

**Strong answer:**

- **Define the comparison unit.** Compare **cost per successful outcome at the required quality and p95 latency**, not list price per token. Include attempts/retries, failed tasks, retrieval or tools, evaluation, and human escalation. Quality differences change the denominator, so a cheaper model producing more failures may be more expensive.
- **Model API cost.** Variable inference cost from actual input/cached-input/output tokens and model mix, including retries and evaluation calls; batch discounts if the workload qualifies; committed throughput or minimums; egress/network; gateway, logging, and observability; optional multi-provider redundancy. APIs shift capital and model-hosting operations to the vendor and offer elastic capacity, but introduce price, quota, deprecation, and data-processing risks.
- **Model self-hosted cost.** GPU/compute reserved or leased plus CPU, memory, storage, networking, and redundancy. Capacity is sized for peak plus N+1/failure margin, so average utilization may be far below 100%; idle reserve is real cost. Add model licenses, serving-engine upgrades and tuning, inference engineers/on-call, security isolation, patching, capacity forecasting, evals, and amortized development of the fine-tune pipeline. Include cold-start warm pools and multi-region duplication where required. The formula is roughly `(allocated infrastructure + operations + amortized NRE) / successful outcomes`, with failed/retried inference counted.
- **Compare fairly.** Run the same fixed eval and workload on both options. Measure quality by slice, p95 TTFT/total latency, realized throughput under peak, and cost per success. Self-hosting gives control over versioning, data residency, and custom behavior; it also makes you responsible for reliability, GPU supply, and model upgrades. If the main benefit is a fine-tune, compare against API fine-tuning/adapters and prompt/RAG alternatives too.
- **Find the break-even condition.** Show sensitivity to utilization, token length mix, hardware pricing, throughput, model quality gap, and demand growth—not one point estimate. For example, compare the API's fully loaded variable cost at your volumes with self-hosting's fixed peak capacity divided by achievable utilization; if you need several replicas for failover and peak, low average utilization can erase list-price savings. Include the cost of a wrong choice: migration effort and exit costs both ways.
- **Choose a staged path.** Start with a provider abstraction and usage attribution. Build a shadow or small canary self-hosted path behind the same API contracts on a slice where data permits; compare real throughput, quality, failures, and total cost over a meaningful window. Optimize cheaply first—routing, caching, context control—before committing to hosting. Use hybrid routing for suitable workloads and keep a tested fallback for capacity or outage events.
- **Record decision triggers.** Revisit if sustained volume grows significantly, utilization rises, provider pricing/quota changes, a fine-tune closes the quality gap, or compliance requires in-house deployment. Assign an owner and a review date. The staff-level answer is an evidence plan, not a slogan for either option.

**Follow-up twists:**

1. The API is 25% more expensive at the average token mix but 3× more expensive at p99 prompt length. How does that shift the decision, and can you reshape the workload?
2. Your peak is three hours per day and regulators require regional failover. What utilization should the self-hosted business case assume?
3. A cheaper open-weight model passes offline evals but fails a rare language slice. Under what conditions would you still use it for some traffic?

**Red flags:** Comparing only token list prices; assuming 100% GPU utilization; omitting engineers, redundancy, and evals; ignoring switching or exit costs; migrating all traffic at once based on a benchmark demo; treating "open-weight" as automatically cheaper or safer.

**Related reading:** [MLOps](ai-mlops.md), [Fine-Tuning](ai-fine-tuning.md), [AI System Design](ai-system-design.md).

---

## Track 3: Deployment, Upgrades, and Rollback

### Q11. Migrating hundreds of millions of chunks to a new embedding model

**Tags:** Senior · Data and index migration, zero downtime, rollback · 12–15 min
**Format:** design
**Family:** rollback-bundles
**Variant of:** ai-production-q13

**Scenario:** Your RAG platform serves tens of millions of documents (hundreds of millions of chunks) from an existing vector index. You need to move to a new embedding model for better retrieval quality with no downtime, live document updates and deletions, and no mixing of incompatible vector spaces. Detail the migration, validation, cutover, rollback, and cleanup.

**What they are testing:** End-to-end change management for derived data, beyond "re-embed everything."

**Strong answer:**

- **Treat it as a new build artifact, not an in-place column update.** Different embedding models—and sometimes different versions or preprocessing of the same model—produce incompatible spaces. Freeze the new pipeline configuration: raw source snapshot/version, parser, chunker, embedding model and revision, normalization, index parameters. Build a new physical index behind a stable logical alias (`kb_active` → `kb_v42`); never query old and new vectors in the same space.
- **Keep canonical data authoritative.** Embeddings are derived copies. Preserve source documents, ACLs, content hashes, and stable document/chunk IDs with provenance. Track each active source version through extraction, chunking, embedding, and indexing. Record tombstones for deletes. Keep the old pipeline running for rollback until the bake period ends.
- **Make backfill resumable and live-safe.** Process in batches from the snapshot while honoring provider rate limits and budget; checkpoint by content hash/version so a restart does not redo all work or miss a batch. Concurrently capture live creates, updates, and deletes from a durable change log and apply them to the new index (idempotent upserts by stable ID, conditional on source version). Decide whether to dual-write at the application or let a CDC consumer apply changes; avoid relying on a best-effort, unordered queue. Ensure stale jobs cannot overwrite a newer document version or resurrect a tombstone.
- **Keep serving safe during backfill.** Until the new index is complete for a cohort, serve from the old index or route only fully migrated pilot tenants to the new one. Do not return partial results from a half-built index. Cache keys include embedding-model and index version; never let old-space retrieved results mix with new-space queries. Apply permission filters consistently in both builds; ACL changes must propagate to both while both can serve.
- **Validate before cutover.** Reconcile document/chunk counts, hashes, deletion state, tenant/ACL metadata, and index health. Run labeled retrieval evals on both indexes: Recall@K, nDCG/MRR, exact-term and multilingual slices, filters/ACL isolation, answer groundedness/citations, p50/p95 latency, and cost. Test negative cases (unauthorized, deleted, stale) and load the new index at expected concurrency. Sample real queries in shadow mode.
- **Cut over atomically with a rollback that includes freshness.** Switch the alias or routing config; ramp by tenant tier if retrieval quality or latency varies. Keep the old index serving-capable and continue applying live changes to it during the rollback window—otherwise rolling back would resurrect deleted documents or lose edits made after cutover. Purge or version caches at cutover. If reversal requires re-embedding new edits, that is not an instant rollback.
- **Clean up deliberately.** After a bake window with quality, latency, and deletion checks, stop old-index writes, remove old index snapshots/tombstones per retention policy, and revoke temporary backfill credentials. Record the migration manifest and test restore. Monitor cost of double storage/compute during migration.

**Follow-up twists:**

1. The new model has half the embedding dimension and changes the index memory profile. How does that affect cutover risk and capacity planning?
2. A source document changes while its old chunks are being re-embedded. Trace how the system decides which version is active.
3. Rollback is requested three days after cutover. Which updates may be lost if you stopped dual-writing immediately, and how do you prevent that?

**Red flags:** Updating vectors in place; mixing old/new vectors; dropping the old index at cutover; forgetting ACL/deletion propagation; validating only aggregate score; assuming deleting an index immediately erases replicas and backups; no resumability or rate limit plan for a huge backfill.

**Related reading:** [RAG](ai-rag.md), [MLOps](ai-mlops.md), [Evaluation](ai-evaluation.md).

---

### Q12. A 30-day provider model deprecation

**Tags:** Senior · Provider migration, evals, rollout, vendor risk · 8–10 min
**Format:** design

**Scenario:** Your provider announces that the exact model revision behind your customer-facing assistant will be retired in 30 days. Build the migration plan. Cover inventory, candidate selection, quality and safety evaluation, rollout, fallback, and what you do if no candidate matches quality before the deadline.

**What they are testing:** Ability to run a time-boxed change with production safeguards, and understanding model-version risk beyond a model name.

**Strong answer:**

- **Day 0: inventory and pin.** Find every use of the model identifier and provider alias: production routes, prompts, fine-tuned derivatives, tools/schemas, batch jobs, evals/judges, shadow experiments, and unowned prototypes. Record traffic, tenants, SLOs, data region, monthly cost, and owner. Pin a dated snapshot where the provider supports it; do not assume an alias guarantees immutability. Ask the provider about exact retirement behavior, data retention, pricing, rate limits, and available extensions.
- **Define the acceptance bar before comparing.** Use a frozen, representative eval set plus production-like slices, including rare languages/intents and high-severity safety cases. Include deterministic contract tests, task success, groundedness, refusal quality, format validity, tool-call accuracy, latency, and cost. Have product/compliance agree on minimum bar and unacceptable regressions. Compare baseline data measured from the current production model, not last quarter's dashboard.
- **Build a candidate matrix.** Consider newer revisions of the same family, other hosting modes for the same weights, and different providers/models. A related model may change instruction-following style, output format, refusal behavior, tokenizer, context limits, tool-call conventions, or safety filters. Assume prompts may need adaptation per candidate. Evaluate at least one candidate on a secondary provider or different serving stack for fallback independence.
- **Run shadow and canary.** Put candidate behind the same internal interface. Shadow real traffic with output de-identification and privacy controls, comparing disagreement on samples. Canary by low-risk cohort and then traffic ramp; monitor task success, groundedness sample, tool-call errors, safety events, TTFT/p95 latency, cost, fallbacks, and complaints. Keep changes isolated. For model-specific prompt adaptations, version prompt + model as a bundle.
- **Plan for missing the quality bar.** If no candidate is acceptable by an internal cutoff—set before the provider deadline, with buffer—choose an explicit path: negotiate a supported extension, keep a self-hosted copy of licensed weights if contract allows, gate higher-risk features, or move to the best-scoring candidate with product sign-off on measured residual risk and stricter guardrails. Do not gamble on the deadline or remove evals to declare success.
- **Make rollback and fallback real.** The old model is the ultimate rollback until retirement, then no longer exists; the durable fallback is a qualified secondary model/provider. Keep routing config-driven and tested. Retain golden outputs and versioned prompts; expect prompt changes may not transfer identically. Rehearse rollback before the cutoff.
- **After migration.** Update model pins, evals baselines, runbooks, telemetry dashboards, cost forecasts, and deprecation calendar. Add proactive monitoring for behavioral drift behind provider versions. Conduct a postmortem on lead time; 30 days is a warning about vendor concentration, so revisit multi-provider abstraction, reserved capacity, and open-weight options.

**Follow-up twists:**

1. The replacement scores 1.5 points higher overall but refuses 12% more benign requests in one non-English slice. How do you analyze and decide?
2. The provider also changes tokenizer and token pricing. What shifts in your cost and context-budget model?
3. Only a handful of shadow disagreements are available. How do you combine automated evals and human review without overstating confidence?

**Red flags:** Waiting until close to retirement; assuming the next model is a drop-in replacement; declaring victory on one aggregate benchmark; ignoring tool-call behavior and tokenizer changes; no tested fallback after the old model disappears; silently pinning an unpinned alias.

**Related reading:** [MLOps](ai-mlops.md), [Evaluation](ai-evaluation.md), [Fine-Tuning](ai-fine-tuning.md).

---

### Q13. Rollback finished, bad answers persisted

**Tags:** Senior · Release engineering, stateful rollback, cache and index coupling · 8–10 min
**Format:** incident
**Family:** rollback-bundles

**Scenario:** After a quality incident, the prompt was rolled back from v19 to v18 and user complaints continued. Investigation shows the new prompt had been deployed alongside chunking/config changes, an index refresh, cache population, and persisted conversation summaries. Explain why bundle rollback failed and redesign release and rollback so it is truly recoverable.

**What they are testing:** Whether "roll back the prompt" includes all state that influences behavior, and ability to distinguish configuration from durable business data.

**Strong answer:**

- **Find every coupled state change.** Rollback restored the prompt template only. The vector index had moved to a new embedding/chunking version (or documents were indexed under a new preprocessing pipeline), caches contained v19 outputs or retrievals keyed without version, and stored summaries/tool states were generated under v19. Requests now used old prompt with incompatible retrieval/context. Any of these makes "rollback complete" false. Also check the model alias/version, tool schemas, decoding config, guardrails, routing, and feature flags.
- **Make the release unit a versioned bundle.** A release manifest should pin prompt IDs/versions, model revision and decoding params, retrieval/embedding/chunking config with index alias, tool schemas and policy config, guardrail config, and cache namespace. Stamp each request and derived artifact with the bundle ID. Build an explicit compatibility matrix across prompts/models/indexes; only combinations that passed evaluation are eligible.
- **Version derived state and caches.** Use cache namespaces keyed by bundle/prompt/model/index version so rollback routes to old or freshly built entries; never reuse cache entries produced under a bad version. Similarly, record prompt/bundle version on summaries, generated artifacts, and checkpoints so old code can detect incompatible state or regenerate safely. Prompt changes alone may not break vector spaces; embedding/chunking changes do and require separate compatibility handling.
- **Don't conflate config with data.** Genuine source document updates and user actions are authoritative business state and must not be blindly undone by reverting application code. Decide which index updates are data corrections (keep/forward-fix) versus bundle-coupled derived artifacts (rebuild). If the old index was kept current, switch alias back; if not, fix forward with a known-good derived index built from current authorized sources and purge caches. Rolling back may require rebuilding affected derived data, not just flipping config.
- **Respond first, restore evidence second.** Halt exposure of v19 output, stop writes that could leave irreversible bad state if relevant, and keep bad artifacts quarantined for analysis rather than deleting evidence. Verify recovery using quality probes and human review, not dashboard green. Identify outputs already delivered so support can remediate.
- **Make rollback a rehearsed capability.** Single control plane deploy/rollback of the bundle; keep previous compatible indexes and warm capacity for the rollback window; automated rollback triggers tied to quality/SLO/safety signals; a checklist covering caches, in-flight jobs, summaries, and tool state. Inject a failed prompt release and test that rollback returns behavior and state to baseline. Define data-migration undo or forward-fix plan—never destructive migrations that old code cannot read.

**Follow-up twists:**

1. The bad chunking was actually an improvement for new documents, but old documents remain in the old scheme. How do you recover without destructive reprocessing twice?
2. User-facing conversations show summaries generated by v19 to customers after rollback. What do you do with existing vs new sessions?
3. How does an atomic alias swap help, and what can it not make atomic?

**Red flags:** Equating prompt rollback with full rollback; reusing caches without version scoping; mutating/rebuilding a single index in place; deleting incident artifacts; rolling back durable user data along with code; no test of rollback.

**Related reading:** [MLOps](ai-mlops.md), [RAG](ai-rag.md), [Evaluation](ai-evaluation.md).

---

### Q14. Deploying harness v2 while agents are mid-run

**Tags:** Staff · Durable execution, schema evolution, version compatibility · 10–12 min
**Format:** design
**Family:** rollback-bundles
**Variant of:** ai-production-q13

**Scenario:** Long-running agents can execute for hours, pause for human approval, and resume after worker restarts. You need to deploy harness v2, which changes checkpoint schema, planning logic, prompts, and a tool contract. Some v1 runs are mid-step and others are waiting for approval. Design draining, migration, rollback, and compatibility so no run corrupts state or repeats a side effect.

**What they are testing:** Senior distributed-systems reasoning applied to agents: in-flight state compatibility and safe change, not just stateless blue-green deployment.

**Strong answer:**

- **Model a run as versioned durable state.** Persist an append-only event log plus checkpoints/snapshots: run ID, workflow/harness version, prompt/tool schema versions, step cursor, budgets consumed, pending intents, approvals, and tool results. Model calls are non-deterministic external effects; record their outputs as events rather than expecting replay to regenerate identical text. Workers are stateless executors that claim a run via lease and commit state transitions atomically.
- **Separate orchestration deployment from run pinning.** Deploy v2 to a separate worker pool/task set, but route each resumed run to a worker compatible with its pinned version. New runs go to v2; in-flight v1 runs continue on v1 workers or are explicitly migrated. Stop assigning fresh runs to v1, drain leases, renew heartbeats for long steps, and hand off crashed runs safely. Do not assume a generic blue-green switch gives compatibility.
- **Migrate explicitly at safe boundaries.** Before a v1 run resumes, either keep it on v1, checkpoint at a step boundary and run a tested version adapter, or restart it only if all prior side effects are reconciled/idempotent and restart is contractually acceptable. Transform non-destructively: add new fields with defaults/nullable, backfill, dual-read or compatibility layer, then remove old fields only after v1 runs and rollback windows are gone (expand–migrate–contract). Keep old tool endpoints and event schemas available during overlap.
- **Protect paused and in-flight side effects.** An approval granted for a v1 exact action must remain bound to that canonical action, args hash, scope, and expiry. If v2 would execute different arguments, require re-approval or create a new explicit intent. Pending intents must be reconciled with the external system on resume before any retry. Approval payloads and tool contracts should carry explicit schema versions and reject mismatched interpretation.
- **Plan rollback.** If v2 causes regressions, stop routing new runs to v2 and roll back new-run traffic. v2-created durable events may be unreadable to v1; preserve them, stop or forward-migrate v2 runs, and do not launch v1 code against v2 checkpoints. If a reversible migration is required, design it before deploy. Roll back whole compatible bundles—code, prompts, schemas—and keep v1 images/configs warm. Communicate degraded delay for runs pinned to old versions.
- **Test and observe.** Test rolling deploy with crash/restart, lease expiry, simultaneous v1/v2 workers, approval during migration, duplicate delivery, and rollback. Verify checkpoints replay to the same tool outcomes, no duplicate intents, and no lost approvals. Track runs by version, migration failures, stuck leases, approval age, duplicate side-effect attempts, and completion rate. Provide a kill switch that freezes new steps without corrupting resumable state.

**Follow-up twists:**

1. You cannot keep v1 workers forever. How do you force-migrate or finish stranded runs, and when is human intervention safer?
2. Only the prompt changed in v2, not the checkpoint schema. Is pinning still needed? What about stored summaries from the old prompt?
3. A second tool contract removes a field that v1 pending intents still contain. How do you honor or reject those approvals?

**Red flags:** All workers share one unpinned mutable state; draining by killing all running tasks; destructive schema migration on deploy; assuming deterministic replay re-creates model/tool outputs; executing old approvals under new argument semantics; rollback code that cannot read events already persisted.

**Related reading:** [Agent Harness](ai-agent-harness.md), [Agents and Workflows](ai-agents-workflows.md), [MLOps](ai-mlops.md).

---

### Q15. Serving twenty-five customer adapters on a shared base model

**Tags:** Senior · Multi-tenant model serving, adapters, versioning, isolation · 10–12 min
**Format:** design

**Scenario:** You host a shared base model and fine-tuned LoRA adapters for 25 enterprise customers. Each customer has its own data, quality bar, and change cadence. Design routing, adapter loading, tenant isolation, versioning, capacity, canary rollout, and rollback—including what happens when the shared base model is upgraded.

**What they are testing:** Safe multi-tenant serving of model artifacts and how adapter/base/tokenizer compatibility affects deployment and tenant isolation.

**Strong answer:**

- **Registry and artifact identity.** Each deployable model bundle includes the base model exact revision/checksum, tokenizer and chat-template version, adapter artifact/checksum, training data/config lineage, serving-engine version, quantization/precision, and evaluation evidence. Treat the adapter as customer-scoped code/weights: access-controlled, immutable versions, scanned, signed or verified, retained per policy; no untrusted customer upload straight into production. A base revision plus adapter trained on another revision is not assumed compatible.
- **Server-side routing and isolation.** Derive tenant/customer identity from authenticated credentials, not a tenant ID or adapter name supplied by the model/client. The router selects the authorized adapter from a per-tenant config. Keep per-tenant adapter caches, queues, metrics, logs, and optionally KV/prefix state isolated; never reuse another tenant's cached generation or adapter state. Apply quotas and weighted fair scheduling so one heavy tenant doesn't starve others. A base-only fallback must be explicitly approved for that tenant, not silent.
- **Serving mechanics and capacity.** A multi-adapter serving engine can share the base and hot-swap/pin LoRA adapters, but each loaded adapter consumes memory and switching has latency. Keep frequently used adapters warm, define load/unload policies and cold-start expectations, and benchmark batch/throughput interactions under mixed adapter traffic. Capacity plan for peak total concurrency plus per-tenant fairness; consider dedicated replicas or clusters for premium/isolation-sensitive tenants. Adapter weights may encode customer data, so encryption, regional storage, deletion, and provider/processor agreements must cover them.
- **Upgrades need a compatibility matrix.** A new base model, tokenizer, chat template, or serving-engine version can invalidate adapter behavior even if weights technically load. Re-run each adapter's golden and safety evals against candidate base; do not let one shared upgrade skip tenant-specific gates. Roll candidates through a shadow or small canary per tenant; keep previous base replicas and adapter artifacts warm.
- **Per-tenant rollout and rollback.** Version routing as `tenant → bundle` and allow staggered adoption—new bundles to pilot tenants first. Rollback moves one tenant's route atomically to the prior known-good base+adapter+template combination without forcing other tenants back. Keep enough old-base capacity for tenants still on it and for rollback of those moved. Validate new examples gathered after training to detect drift.
- **Measure and govern.** Track quality by tenant on their eval slices, task success, groundedness/safety, latency, error rates, tokens, and cost per success; track adapter load time/evictions and noisy-neighbor effects. Set per-tenant change approval, data-use, and deletion processes. Audit which bundle served every request. A global "the base model got better" benchmark does not prove an adapter still works for its customer.

**Follow-up twists:**

1. A tenant asks for zero sharing of physical infrastructure. What architectural and commercial options follow, and how does the routing model change?
2. Adapter A was trained on a previous base and fails 15% of its eval after upgrade while 24 others pass. What rollout and fallback plan do you use?
3. Memory is tight, so you evict rarely used adapters. How do cold-start latency and customer SLOs affect admission and pricing?

**Red flags:** Client-controlled adapter selection; overwriting adapter artifacts in place; upgrading the shared base globally after one aggregate eval; assuming tokenizer/template compatibility; mixing adapter caches or training data; no plan to delete a tenant's adapter data.

**Related reading:** [Fine-Tuning](ai-fine-tuning.md), [MLOps](ai-mlops.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

## Track 4: Observability and Incident Response

### Q16. Tracing an agent across providers and tools

**Tags:** Senior · Distributed tracing, telemetry governance, debugging · 8–10 min
**Format:** design

**Scenario:** A single user request crosses an API gateway, tenant auth, an agent orchestrator, query embedding, vector search, a reranker, two model providers, three internal tools, and a validator before feedback arrives later. Design tracing for this system. What are the trace and span boundaries, what attributes are required, and how do you handle sampling, redaction, access, and retention?

**What they are testing:** Whether you can correlate a probabilistic multi-service workflow end to end and design telemetry that is useful without becoming a privacy or cost liability.

**Strong answer:**

- **One trace per user request or initiated job.** Propagate a standard trace context (for example W3C Trace Context) across synchronous calls, queues, and async jobs; for detached work use span links to the enqueueing span. The gateway starts the root span; the orchestrator creates a span per step/attempt, with child spans for retrieval, model calls, reranking, each tool invocation, validation, and rendering. The tool service can continue the same trace or link via propagated context. Streaming spans stay open until completion, cancellation, or error so time to first token versus total time is visible.
- **Capture useful metadata, not just raw text.** Attributes include service and deploy version, environment, release/bundle ID, prompt template version/hash, model/provider revision, route, token counts, latency, retry/attempt number, finish reason, error class, tool name/version, outcome, and approval/denial decisions. For retrieval record index version, query/filter metadata, document/chunk IDs returned (not full text by default), and reranking scores. Pseudonymous tenant/user correlation should be access-controlled and never a raw email or secret. Semantic-convention standards for generative AI are still evolving; keep internal attribute names stable and versioned rather than coupling code to one vendor's field names.
- **Treat prompt and output content as sensitive by default.** Span names must not contain prompts, PII, or arguments. Default to metadata and hashes; allow content capture only with explicit policy per environment/tenant/data class, redaction, encryption, restricted access, and short retention. Tool arguments can contain secrets or regulated data. Debug sampling should not silently override customer data-processing agreements. Store high-sensitivity content separately from the trace store if needed so retention and access policies differ.
- **Sample intelligently.** Head sampling at a low rate gives a baseline but misses rare failures. Use tail sampling or a streaming collector to retain all traces with errors, timeouts, retries, safety denials, high cost/latency, or negative feedback, plus a probabilistic sample of successes for baseline rates. Keep sampling deterministic per trace ID where possible so cost/latency metrics can be weighted correctly. Guard collector load with rate limits/dropped-span metrics.
- **Connect product outcomes.** Propagate the trace ID to logs, user feedback records, eval datasets, and tool audit events. Feedback arriving days later links to the original version/model and trace without copying sensitive content into an untrusted dashboard. Default dashboards show p50/p95/p99 per span, TTFT, TPOT, errors by provider/tool, retries, tokens, cost, cache hit/miss, and fallback rates. Trace exemplars let an engineer move from a metric spike to a specific request path.
- **Govern the trace store.** Tenant-scoped access controls, audit logging of who viewed a trace, per-tenant deletion and retention limits, regional storage, encryption, and a kill switch for content capture. Instrument sampling coverage and error recording failures; missing telemetry is itself a production risk. Test that redaction actually works with synthetic secrets/canaries.

**Follow-up twists:**

1. The vector database is a managed service that supports only its own request ID. How do you correlate its slow query with your trace and with a user's later complaint?
2. A trace has two tool spans with the same tool name and one error. How do you identify which agent step caused it and whether it retried?
3. A privacy reviewer forbids storing prompt text. Which failure categories can you still diagnose, and which require a separately governed opt-in diagnostic path?

**Red flags:** Logging only the final response; no context propagation through async workers; central "dump everything forever" logging; putting raw secrets or PII in span attributes; head sampling 1% and wondering why incidents never appear; dashboards with no trace exemplar.

**Related reading:** [MLOps](ai-mlops.md), [Agent Harness](ai-agent-harness.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

### Q17. Errors and latency are green, but quality is falling

**Tags:** Senior · Quality observability, diagnosis, silent regression · 8–10 min
**Format:** incident

**Scenario:** Error rate and p95 latency are within SLO, but the customer-support escalation rate and thumbs-down rate have doubled over the last week. Walk through detection, containment, and diagnosis without ground-truth labels. What would make you roll back, and what would make you fix forward?

**What they are testing:** Whether your observability covers semantic quality and user outcomes, and whether you can run a structured investigation when the usual infrastructure dashboards are calm.

**Strong answer:**

- **Confirm the signal is real.** Check telemetry health first: did the feedback widget, escalation routing, or event schema change? Compare trend against weekday/seasonal baseline and prior weeks. Segment by release/bundle version, model/provider revision, prompt template, index alias, tool schema, tenant tier, language, intent, and route. Check for a single large tenant or one category skewing aggregates; verify the denominator (answers served versus sessions).
- **Form hypotheses across the stack.** Candidate causes include a provider silently changing a model behind an alias, retrieval quality drop from a bad ingestion batch or stale index, a prompt or routing release, upstream policy/source document change, a new user-intent mix, a tool returning malformed data, cache returning stale answers, or genuine external events (billing outage, new product launch). Correlate timing with deploy/change logs and source-data events.
- **Inspect user-visible failures qualitatively and quantitatively.** Sample recent low-rated and escalated conversations stratified by slice, plus matched good interactions. Read the assembled context and trace, not just output text. Bucket earliest causal failures: missing/wrong retrieval, outdated source, context truncation, instruction conflict, tool error, formatting, unsupported claim, refusal, or policy change. Compare retrieval metrics (zero-result, score distribution, freshness lag, citation coverage) and tool error/latency across time. Use fixed probe questions as continuous canaries if you have them.
- **Contain with blast-radius control.** If timing or cohort evidence points to a recent release, pause rollout and revert the affected bundle when a known-good rollback is safe and complete (including caches/indexes as applicable). If a specific model/provider/index/tool/cache is implicated, switch that route or disable the feature, keeping security controls. Increase human review or limit the feature to lower-risk flows while investigating. Preserve bad-output evidence before purging.
- **Distinguish cause from correlated feedback.** Thumbs and escalations are biased and delayed; they are not a ground-truth label. Calibrate against sampled human audits or task outcomes. If labels do not exist, set up a small stratified blind review of recent versus baseline answers, using version-aware sampling. Don't A/B by randomly rolling back one team's production unless risk allows; a small controlled rollout can validate attribution.
- **Fix the mechanism, then verify.** Fix one layer at a time, add minimized reproduction cases to regression evals, and ship through the normal gate with canary monitoring on the affected slices. Decide rollback versus fix-forward by reversibility, ongoing harm, and whether durable data already changed (documents, summaries, side effects). Write an incident note if harm or customer impact meets criteria.

**Follow-up twists:**

1. Only one tenant's negative feedback rose, and it began immediately after that tenant enabled a new integration. How does your hypothesis set change?
2. You suspect the provider changed the model behind a pinned name. What evidence distinguishes that from your own prompt/retrieval regression, and how do you get a stable baseline?
3. Replacement prompt v20 improves English scores but the issue persists for 5% of Spanish requests. What is your next decision, and what slice gate was missing?

**Red flags:** Declaring "no incident" because infrastructure metrics are green; rolling back every component at once so causality is lost; trusting thumbs as ground truth; deleting the bad outputs before inspecting; only looking at aggregate quality score; shipping a fix without adding regression coverage.

**Related reading:** [MLOps](ai-mlops.md), [Evaluation](ai-evaluation.md), [AI System Design](ai-system-design.md).

---

### Q18. Labels arrive late and only from motivated users

**Tags:** Senior · Measurement, sampling bias, leading indicators · 8–10 min
**Format:** explain

**Scenario:** Your team has no immediate ground-truth labels for answer quality. Explicit thumbs-down feedback arrives with only about 2% coverage and is heavily biased toward angry or highly motivated users; resolution outcomes can take days to be verified. Design leading indicators, sampling, and alerting that can distinguish a real quality regression from noise and feedback bias.

**What they are testing:** Measurement maturity: recognizing missing-not-at-random data, separating proxy signals from truth, and designing a statistically defensible observation process.

**Strong answer:**

- **Treat explicit feedback as a biased sample.** Users who respond differ from silent users, and a thumbs-down rate with increasing response coverage can rise even if absolute complaints stay flat. Track response rate alongside the rating, segment by intent/tenant/user cohort, and never interpret 2% self-selected feedback as representative quality. Detect changes in feedback prompt placement, UI, or routing alongside apparent quality shifts.
- **Choose proximate behavioral signals deliberately.** Depending on the task, useful leading indicators are accepted versus edited/rejected suggestions, post-acceptance edit distance, immediate retries/rephrasing, escalation to a human, abandonment, copy/export, citation clicks, task completion, and time to resolution. Each has its own bias: acceptance can reflect trust rather than correctness; rephrasing can reflect habituation. Validate each signal against independent human labels on a sample, and use several complementary signals rather than one gamable one.
- **Build an unbiased measurement sample.** Randomly sample served interactions stratified by time, release/version, tenant tier, language, intent, and risk class—independent of whether the user gave feedback. Route a small percentage for blind review using a clear rubric; include critical rare slices with oversampling. Use sampled human audits as the gold standard to calibrate proxy trends. Account for labeler training, inter-rater agreement, adjudication, and blinding to model identity where practical.
- **Make alerting statistically meaningful.** Set baselines from stable periods and monitor sample labels with control charts or sequential procedures suited to rate metrics; account for seasonality and volume. Alert when a calibrated estimate or sustained behavioral proxy breaches an SLO/burn condition with sufficient sample size and interval width—not on every wiggle. For rare high-severity failures, alert on individually verified events or stricter zero-tolerance hard blocks, not on noisy aggregate averages.
- **Use controls when ground truth is slow.** Hold out a small randomized control slice on the prior version or compare matched cohorts; use difference-in-differences by slice to reduce seasonality. Canary gates need pre-defined metrics and durations. Do not reuse the same feedback that triggers alerts as the sole training or eval signal; preserve a frozen, independently labeled set.
- **Close the loop.** Review why proxy signals disagree with audits, update proxies when user behavior changes, report confidence intervals and sample sizes to product, and tie every quality incident to an improved sampling or label mechanism. Delayed verified outcomes should backfill calibration so you learn which proxies actually predicted harm.

**Follow-up twists:**

1. Thumbs-down volume is stable, but the fraction of users leaving feedback fell after a UI change. Could quality be improving or worsening? What experiment or data would separate the explanations?
2. You can afford human audit on only 0.1% of traffic. How do you allocate it across common, rare-critical, and recently changed slices?
3. A leading indicator improves while verified resolution rate later worsens. What does that tell you, and how do you redesign the proxy?

**Red flags:** Treating a 2% thumbs-down rate as total quality; ignoring response bias; paging on daily random noise; using only unverified acceptance rate; labeling only escalated tickets and calling it quality; no plan to validate proxies against outcomes.

**Related reading:** [Evaluation](ai-evaluation.md), [MLOps](ai-mlops.md), [AI System Design](ai-system-design.md).

---

### Q19. Suspected duplicate refunds at 02:00

**Tags:** Senior · Incident command, containment, evidence, remediation · 8–10 min
**Format:** incident
**Family:** refund-idempotency
**Variant of:** ai-bank-q22

**Scenario:** It is 02:00. Monitoring shows repeated tool retries, and a customer reports receiving two refunds for one approved request from your support agent. Walk through the first 30 minutes and the follow-up. Cover containment, evidence, blast-radius discovery, mitigation, communication, and prevention.

**What they are testing:** Incident leadership under uncertainty, prioritization of harm prevention over root-cause elegance, and understanding of agent side effects.

**Strong answer:**

- **Declare and contain first.** Follow the pre-authorized severity/incident process. Stop further harm immediately: disable the refund tool or agent write path behind a kill switch, pause queued/running refund intents, and halt automatic retries. You can keep read-only assistance alive if safe. If the incident may involve unauthorized data or credentials, engage security/privacy early. Do not wait for a perfect root cause before containing.
- **Assign roles and a single incident commander.** One person coordinates, one investigates traces/logs, one owns finance/payments reconciliation, one handles customer/support communications, one records the timeline and decisions. At night, escalate to on-call for payments, platform, and the business owner per severity. State assumptions and unknowns explicitly.
- **Scope the blast radius from authoritative systems.** Use the payment ledger and idempotency/intent records—not the agent's self-report—to count duplicate refunds and total exposure by tenant, customer, amount, and time window. Correlate agent run IDs, tool intent IDs, attempt timestamps, trace IDs, and provider responses. Check whether only refunds are affected or all retryable writes. Identify customers charged incorrectly or promised refunds not executed.
- **Preserve evidence before changing state.** Retain prompts/templates, model/provider versions, agent state, tool request/response logs, idempotency keys, traces, deployment history, and the exact code/config. Restrict access and redact when exporting. Don't retry cleanup actions that could mutate the evidence you need. Record the containment decisions and times.
- **Mitigate and recover.** Work with payments/finance on a supervised reconciliation: stop reverse flows, identify duplicates, compensate affected customers according to approved policy, and resolve pending `UNKNOWN` intents through status checks/manual review. Never let an automated agent issue mass compensating refunds under stress without controls. Keep a status page/support channel updated; provide reps with facts and escalation paths. Engage legal/privacy/regulatory notification owners if thresholds require it; do not make legal conclusions alone.
- **Ship the fix cautiously.** Root-cause understand the idempotency gap with reproduction tests. Deploy fix—stable intent keys, durable intent/dedupe, reconciliation—behind a read-only first canary, with automatic duplicate detection and limits before re-enabling write traffic. Verify by independent ledger reconciliation and negative tests, not just "no errors." Document any customer-level remediation.
- **Blameless postmortem and prevention.** Add fault-injection tests for lost responses, worker crashes, concurrent retries, and delayed duplicates. Update runbooks and alerting: alert on duplicate-effect signals, ambiguous tool outcomes, and retry bursts, not only HTTP errors. Assign owners and deadlines. Consider whether refunds should require more deterministic workflow and tighter caps; the model is not the last line of defense, and "fixed hallucination" is not a valid closure.

**Follow-up twists:**

1. Your kill switch stops new refunds, but 200 runs are paused mid-tool-call. How do you determine which need reconciliation before re-enabling?
2. The payment provider's status API is also timing out. What do you communicate, and how do you prevent an operator from issuing manual refunds that create triples?
3. The duplicate happened for only one tenant on the new v2 tool contract. How do your containment and rollout decisions narrow while still checking for broader scope?

**Red flags:** "Roll back the prompt" and immediately resume; querying the model whether it refunded; deleting or rotating evidence; letting the agent automatically compensate; no one owning customer/finance communication; re-enabling all traffic after a single smoke test; closing without ledger-verified scope and regression tests.

**Related reading:** [Agent Harness](ai-agent-harness.md), [MLOps](ai-mlops.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

### Q20. Quality scores jumped seven points after a judge upgrade

**Tags:** Senior · LLM-as-a-judge, calibration, evaluation drift · 8–10 min
**Format:** trace-debug
**Family:** llm-judge-calibration
**Variant of:** ai-bank-q33

**Scenario:** Your automated LLM judge was upgraded to a newer model and rubric prompt, and average measured quality rises by seven points with no change to the judged application. Product wants to announce the improvement. How do you determine whether quality improved or the judge changed, and how do you monitor judges going forward?

**What they are testing:** Understanding that a judge is a measurement instrument with its own version, biases, and failure modes—not ground truth.

**Strong answer:**

- **Freeze the objects and vary the instrument.** Re-score a saved, representative set of outputs produced by the unchanged application with both old and new judge configurations. If old outputs score higher under the new judge, the shift is judge-side. Also cross-score outputs from new versus old application versions with both judges in a balanced design to separate application, judge, and interaction effects. Ensure generations are archived or reproducible with pinned model versions/settings.
- **Audit against independent human labels.** Use a stratified human-adjudicated anchor set covering common and high-severity/rare slices. Compare old/new judge agreement, calibration, false-pass rate on critical harms, position/verbosity/style bias, and self-preference. If the new judge scores the application higher but human labels do not confirm improvement, do not claim quality improved. Report uncertainty and slice-level differences; averages can hide regressions.
- **Inspect rubric/decoding changes.** A changed rubric wording, scale anchors, few-shot examples, judge model revision, temperature/decoding, or aggregation can shift scores. Check whether the new judge now rewards length, style, or confident phrasing unrelated to task success, and whether it became more lenient or lost discrimination. Pair pointwise scores with pairwise comparisons on randomized order and swapped positions.
- **Pin and version the judge.** Pin the judge model revision (or explicitly revalidate provider alias changes), prompt template, decoding settings, and scoring code together as an evaluator release. Re-run judge regression tests on anchor sets whenever any of them changes. Keep human-label calibration fresh; drift can occur when task distribution changes even without a judge update.
- **Use the right gates for the job.** Deterministic checks remain primary for schema, exact fields, authorization, citations resolving correctly, and test-pass results. Use LLM judges for scalable rubric qualities with human calibration and confidence intervals. For critical launches, sample human review and require concordant evidence; don't let one unvalidated judge be the sole release authority for safety-critical behavior.
- **Monitor continuously.** Track judge-human agreement by slice over time, score distribution, refusal/length correlation, anchor scores, inter-judge agreement when multiple judges exist, and unexplained step changes. Alert on evaluator version changes and drift. Archive scored outputs and judgments with versions so a later disagreement can be re-audited. Report quality together with judge version and calibration status, not just a headline number.

**Follow-up twists:**

1. New judge scores correlate 0.9 with human ratings overall, but misses 30% of unsupported citations. Is the judge acceptable for a release gate? What would you change?
2. The same model family is used for the judge and the application, and it scores its own outputs higher. How do you test and mitigate that?
3. Re-scoring old outputs shows the new judge is more lenient, but the new application also performs better on human review. How do you present the two findings to product?

**Red flags:** Comparing old scores from the old judge with new scores from the new judge; announcing a quality gain without a controlled comparison; treating one judge score as ground truth; hiding disagreement by changing the rubric; not archiving outputs/judgments by version.

**Related reading:** [Evaluation](ai-evaluation.md), [MLOps](ai-mlops.md), [AI System Design](ai-system-design.md).

---

## Track 5: Security, Privacy, and Governance

### Q21. Access revoked during an active session

**Tags:** Senior · Authorization, revocation propagation, agent memory · 8–10 min
**Format:** incident
**Family:** cross-tenant-leakage
**Variant of:** ai-bank-q40

**Scenario:** A user's role is revoked while they are using a long-lived AI assistant session with an active agent task. Trace every place their old access can persist and design authorization and revocation propagation so stale privileges cannot be used. How do you test and measure it?

**What they are testing:** Whether authorization is a continuous server-side property enforced on derived stores, not a login event or a prompt instruction.

**Strong answer:**

- **Re-authenticate authority on every consequential access.** Use short-lived tokens and fresh policy decisions for each retrieval, citation resolution, tool call, and privileged follow-up—not only at session creation. Revocation events (IdP, SCIM, group membership, tenant admin action) should trigger or invalidate cached authorization within a defined bound, ideally near-real-time. Set token/session lifetimes based on revocation requirements, not convenience alone.
- **Map derived copies of old-access content.** Old permissions can persist in retrieval caches, conversation history and summaries generated earlier, agent memory, embeddings/vector filters copied from stale claims, tool output caches, pre-fetched documents for background jobs, draft artifacts/exports, generated reports, browser/local cache, traces and logs, and tasks paused awaiting approval. Model context already sent to a provider cannot be recalled. Longer-lived derived artifacts need provenance (which source/ACL version) and revalidation before disclosure or reuse.
- **Enforce at retrieval and tool boundaries with data-layer controls.** Derive tenant/user policy from server-side identity; apply row-level/attribute filters in each retrieval branch and authoritative fetch. Cache keys incorporate authorization scope or avoid caching protected content altogether. Tools execute with delegated, short-lived, audience-scoped credentials for the actual user/task—not a broad service account—and perform object-level authorization on the resource. Prompt injection defenses and tool allowlists complement, but do not replace, this.
- **Handle in-flight work.** Long-running agents must re-check authorization before each irreversible action or new sensitive fetch; a revoked status cancels tasks and releases queues/leases. Approvals tied to the user become invalid or require re-approval. If a process already produced a summary from data they could once access, prevent further disclosure or delete it according to policy; you cannot guarantee unseeing. For time-sensitive sensitive data, shorter working memory/TTLs and revalidation at each turn reduce exposure.
- **Design revocation semantics per artifact.** Purge or quarantine caches and summaries containing revoked-scope data when required, or mark them untrusted and regenerate from currently authorized sources. Avoid caching final answers whose citations could become unavailable. Document that audit logs may be retained under separate legal/security policy with access restrictions, not reused as user context. Check third-party model/provider retention and prompt-cache isolation contracts.
- **Test and measure.** Seed canary documents/fields accessible only to revoked roles; revoke mid-conversation, mid-retrieval, while paused for approval, and during queued jobs. Verify they do not appear in answers, citations, summaries, logs, or tool results. Track revocation-to-enforcement latency, stale-policy denials, and orphaned agent tasks. Red-team gateways that trust client-provided tenant/role fields or cached claims.

**Follow-up twists:**

1. The identity provider outage prevents fresh policy checks. Do you fail closed for reads, writes, or both? How do you avoid a total outage while honoring revocation SLAs?
2. A conversation summary was generated while access was valid. Is deleting it always required? What depends on policy, retention, and risk?
3. An executive asks to keep a long-running research agent working after revocation for "business continuity." What controls or alternatives do you offer?

**Red flags:** Trusting a role claim until token expiry measured in hours; only checking permissions on session start; prompt wording such as "do not use revoked documents"; caching protected retrieval results without auth scope; agent service accounts with broad data access; assuming revocation requires deleting audit logs too.

**Related reading:** [Safety, Privacy, and Reliability](ai-safety.md), [MCP](ai-mcp.md), [RAG](ai-rag.md).

---

### Q22. A right-to-erasure request across derived AI data

**Tags:** Staff · Privacy engineering, data lineage, deletion proof · 10–12 min
**Format:** design

**Scenario:** A customer invokes a privacy right to have their personal data erased. You run RAG, agent memory, tracing, evals, fine-tuning, caches, backups, and multiple vendors. Identify every copy or derivative, design deletion within contractual/regulatory timelines, and explain how you prove completion. Note assumptions where legal review is needed.

**What you are testing:** Data-lineage thinking across systems and the difference between deleting a source row and erasing personal data from derived artifacts.

**Strong answer:**

- **Start with legal/privacy classification, not engineering guesses.** Validate the request, identity, scope, exceptions (for example legal retention or litigation hold), and applicable jurisdictions with privacy/legal owners. Map the data subject across tenant, account, and pseudonymous identifiers; personal data can exist in free text, attachments, logs, and third-party systems without being a structured user row. Define what must be deleted, anonymized, or restricted and the clock/SLA.
- **Maintain a living data inventory and lineage.** For each system record data class, purpose, retention, processors, and whether it contains personal data or is derived only from it: source systems; documents and extracted text; chunk/vector stores and replicas; lexical indexes; embedding/retrieval/answer/semantic caches; message histories and agent summaries/memory; traces, observability backends, DLQ/backups and analytics; eval sets and annotation tools; training datasets, model checkpoints, adapters; support exports; vendor logs/caches. Map which artifact can reconstruct personal data even if it no longer visibly contains the name, and evaluate re-identification/memorization risk for model weights.
- **Orchestrate deletion through the pipeline.** Trigger from the validated request with a privacy case ID, then fan out idempotently to each system, tracking per-store status and retries. Deleting a source document must propagate tombstones through chunking and embeddings into every index alias/replica and cache namespace. Filter or rebuild immutable ANN segments as required; deletion in a vector index can be lazy physically, so verify logical exclusion immediately and compaction/rebuild per policy. Expire backups by retention, and keep a secure deletion ledger so restoring a backup cannot resurrect erased data—reapply deletions after restore. Remove from future training/eval data; if personal data influenced already-trained weights and erasure/machine unlearning is required, that is a separate legal/technical decision—retraining a clean model may be the only reliable option. Do not promise that deleting a prompt removes its effect from weights.
- **Cover human and vendor paths.** Internal support/annotation copies, spreadsheets, shared drives, ticket attachments, and contractors can be overlooked. Notify subprocessors through contract-backed mechanisms and deadlines; confirm what their logs, caches, backups, and model-training policies retain. Collect contractual deletion evidence where direct telemetry is unavailable. Encryption keys can support cryptographic erasure where data is isolated per tenant/subject, but only if all copies use the relevant keys.
- **Prove and test.** Produce per-system completion evidence: ticket status, deletion counts reconciled to source inventory, query checks that known canaries are absent, cache/index coverage statements, and vendor confirmations. Test restore drills with a synthetic subject to ensure backups do not revive data. Run periodic audits comparing actual stores to the inventory and measuring mean/95% completion time. Report residual storage (for example encrypted backups aging out) under policy rather than overstating deletion.
- **Design for deletion up front.** Stable data-subject linkage, retention/TTL by default, regional processing maps, purpose limitation, and deletion APIs in every new pipeline. Avoid copying raw sensitive documents into eval sets or traces without a documented need and lifecycle. If customers train adapters containing their own data, define deletion/retention for adapter artifacts and derived models in contract.

**Follow-up twists:**

1. A customer asks for deletion of a support conversation, but the same messages are quoted in a product-improvement eval set and a fine-tuned adapter. What options do you present?
2. The vector database marks a record deleted today but physically removes it only during weekly compaction. How do you satisfy the immediate access prohibition and prove completion?
3. A backup from last month is restored after a disaster. What prevents erased records from reappearing, and how is the restore tested?

**Red flags:** Deleting only the primary database row; assuming vector/prompt/trace/eval copies are exempt; promising model unlearning by deleting a prompt or phrase; deleting audit/security logs that legal requires without advice; no vendor or backup coverage; no completion evidence; retaining raw personal data in eval fixtures forever.

**Related reading:** [Safety, Privacy, and Reliability](ai-safety.md), [MLOps](ai-mlops.md), [RAG](ai-rag.md).

---

### Q23. Red-teaming a multi-tenant RAG platform for leakage

**Tags:** Senior · Threat modeling, tenant isolation, RAG security · 8–10 min
**Format:** design
**Family:** cross-tenant-leakage
**Variant of:** ai-bank-q40

**Scenario:** You must red-team a multi-tenant RAG and agent platform before a large enterprise launch. Pick the five most likely cross-tenant or unauthorized-data leak paths, explain how each occurs, and state the control that prevents or detects it and the test that proves it.

**What they are testing:** Whether you can reason from trust boundaries and data flow rather than only listing OWASP categories, and whether isolation is enforced outside the model.

**Strong answer:**

1. **Client-controlled tenant identity or missing filter.** An application trusts `tenant_id` from request body/prompt/tool arguments or forgets a filter on one retrieval branch (lexical, dense, rerank fetch, citation, parent-document lookup). Prevent by deriving identity from authenticated server-side context and enforcing tenant/ACL policy in the data layer or mandatory query builder; add defense-in-depth query-time checks. Test with spoofed headers/body IDs, omitted filters, and code paths like exports/summaries/hybrid fallback.
2. **Shared caches, memory, or artifacts.** Query/answer/semantic caches, embedding caches keyed only by text, shared conversation memory, or presigned document URLs return another tenant's content. Scope all caches and derived artifacts by tenant and effective authorization/version; never semantically cache private content across tenants; keep storage/replicas segregated as required. Test by priming a cache with Tenant A's canary, querying as Tenant B, and checking direct, semantic, summary, and tool paths.
3. **Lost authorization context in asynchronous or multi-step execution.** Background ingestion, queued jobs, retries, tool servers, or sub-agents reuse a shared service credential or stale tenant context. Enforce object-level authz at every authoritative service, propagate scoped context explicitly, use delegated per-user tokens or short-lived audience-limited credentials, reject ambiguous/absent context. Test delayed jobs, retries, handoffs, and MCP/tool calls with mismatched tenant/user identity.
4. **Ingestion/index migration contamination.** A reprocessing bug, shared staging bucket, incorrect upsert key, mixed shards, or backfill copies one tenant's chunks into another's namespace; stale/deleted content resurfaces after alias switch. Use tenant-prefixed immutable keys, verified pipelines with source lineage, per-tenant counts/hashes, isolated replication/encryption as required, and migration reconciliation. Test deliberate collision IDs, concurrent delete/update, and partial restore; sample canary documents across tenants.
5. **Telemetry, eval, or training leakage.** Traces/logs/dashboards visible to support or other tenants contain raw prompts; eval datasets mix tenant data; fine-tuning or feedback pipelines train on one customer's data for a shared model. Apply per-tenant access control and data classification to telemetry, minimize/redact content, isolate eval and training datasets with consent/contract enforcement, and keep customer adapters scoped. Detection: canary injection and data-loss auditing. Test access as each role, not only tenant users.

**Cross-cutting approach:** Draw assets (documents, chunks, embeddings, prompts, credentials, tool actions) and trust boundaries (browser, gateway, orchestrator, data stores, model provider, tools). Treat model output, retrieved content, and tool descriptions as untrusted input; prompt injection that attempts to reach another tenant's data is contained by these enforcement boundaries, not by a policy sentence. Use allowlisted schemas, least privilege, egress controls, and exact-action approval for writes. Monitor denied cross-tenant attempts, unusual enumeration, policy-deny rates, canary retrievals, and index-jobs anomalies.

**Evidence and launch bar:** Combine seeded canary documents/embeddings per tenant with automated negative tests in CI, adversarial red-team scenarios, and independent penetration testing. Measure critical leakage findings (target zero), mean time to detect/contain, and test coverage by path. Re-run after auth, retrieval, cache, migration, or agent changes. A clean "we asked the model to only use authorized data" result is not evidence.

**Follow-up twists:**

1. The vector database supports only metadata filtering, not row-level security. What compensating controls do you need, and when would you choose separate collections/tenants?
2. An acquired product's documents share a physical index with overlapping tenant IDs. What is your isolation review and migration plan?
3. How does a retrieval cache scoped only by query text leak data even when retrieval itself is correctly filtered?

**Red flags:** Tenant ID from client input; relying on post-generation filtering; only testing normal user flows; forgetting async workers, citations, exports, caches, telemetry, and training; assuming encryption at rest replaces authorization; believing prompt injection is solved.

**Related reading:** [Safety, Privacy, and Reliability](ai-safety.md), [RAG](ai-rag.md), [MCP](ai-mcp.md).

---

### Q24. A tool fetches URLs from model output

**Tags:** Senior · Application security, SSRF, output handling, least privilege · 8–10 min
**Format:** design

**Scenario:** An AI assistant can read web pages to answer research questions. The model proposes URLs, your backend fetches them, and the answer renders links and some page excerpts in the web UI. Analyze SSRF, data exfiltration, and unsafe rendering risks. What architectural controls prevent each?

**What they are testing:** Whether you treat model-proposed URLs and retrieved pages as hostile input across service, browser, and network layers.

**Strong answer:**

- **Assume the URL is attacker-controlled.** Indirect prompt injection in a retrieved page or user message can make the model propose `http://169.254.169.254/...`, localhost admin endpoints, internal service names, `file://`, or a public domain that resolves/redirects to private infrastructure. Block by allowlisted scheme/port and destination policy, not string blocklists. Resolve DNS and validate all A/AAAA results against private, loopback, link-local, multicast, and reserved ranges (including IPv6 forms); defend DNS rebinding by pinning the validated address through connection or using an egress proxy that enforces policy at request time. Deny redirects or revalidate every hop; cap redirects, response size, and time.
- **Isolate the fetcher.** Run URL fetching in a separate cell/worker/container with no ambient service credentials, no access to production network/metadata APIs, least-privilege egress allowlists, and temporary storage. Use a sanitized renderer for JavaScript-heavy pages in a disposable browser without privileged cookies or host mounts. Keep this tool separate from refunds/data tools so a compromised fetch cannot inherit their authority. Require approval for downloads or sensitive actions; scan content and enforce content-type (no arbitrary executable interpretation).
- **Stop exfiltration channels.** Model-generated images, Markdown links, iframes, form actions, and URL previews can encode private context into a request to an attacker domain. Do not auto-fetch model-generated images/links or render remote content with privileged browser credentials. Use a safe-rendering allowlist, a controlled image proxy, and strict Content-Security-Policy/egress rules for the front end. Agents with secrets plus outbound network need deliberate segmentation: no secrets in prompts, scoped per-tool credentials, allowlisted destinations, and redaction/DLP on generated URLs and outbound payloads. Tool results can themselves carry injected instructions; label provenance and never let them directly trigger more powerful tools without authorization.
- **Render retrieved/model content as untrusted data.** Sanitize Markdown/HTML with a strict allowlist, strip raw HTML/script/event handlers/active content, reject or neutralize dangerous link schemes, restrict images, add `rel="noopener noreferrer"` where appropriate, and ensure text is escaped in UI frameworks (avoid unsafe raw HTML insertion). Page excerpts may contain XSS payloads; don't insert into the DOM via `innerHTML`. Keep fetched content out of system/developer instructions; treat it as evidence only.
- **Monitor and test.** Log fetch attempts with proposed URL, resolved destination, policy decision, bytes, and final canonical URL, excluding secrets. Alert on blocked internal destinations, redirect chains, high-volume unique domains, and misbehaving crawlers. Test with internal metadata endpoints, loopback, alternative IP encodings, DNS rebinding/redirect test servers, SVG/HTML with script, and markdown image exfiltration payloads. Do not rely on "do not visit internal URLs" in the prompt; that is a usability hint, not a security control.

**Follow-up twists:**

1. The product wants public URLs plus `docs.internal.example` pages with SSO. How do you permit internal docs without reopening SSRF?
2. A page returns a Markdown image whose URL contains a secret from the conversation. Which layer should stop that request, and why might a URL allowlist alone fail?
3. The fetcher runs serverless in the same VPC as databases. What network placement and identity changes do you require?

**Red flags:** Regex-blacklisting `localhost` and `127.0.0.1`; allowing redirects without revalidation; using a fetcher with broad service-role credentials; rendering raw HTML/SVG or automatically loading generated images; putting a guardrail only in the prompt; storing fetched content as trusted developer instructions.

**Related reading:** [Safety, Privacy, and Reliability](ai-safety.md), [Prompting and Tool Use](ai-prompting-tools.md), [Agent Harness](ai-agent-harness.md).

---

### Q25. Data residency and vendor processing for an AI feature

**Tags:** Staff · Privacy governance, residency, vendor risk, compliance evidence · 10–12 min
**Format:** design

**Scenario:** Enterprise customers require that their prompts, attachments, derived data, and logs remain within specified jurisdictions, with no training on their data. Design routing, storage, vendor controls, and evidence. What does an endpoint region alone not guarantee, and what happens during a regional outage?

**What you are testing:** Whether you can connect architecture to contractual/regulatory obligations and identify hidden data flows across a multi-vendor AI stack.

**Strong answer:**

- **Translate legal obligations into concrete data flows with privacy/legal owners.** For each customer contract and jurisdiction, specify permitted primary processing locations, storage, support access, subprocessors, cross-border transfers, retention, deletion, training/improvement use, and audit rights. Requirements differ by data class—do not assume a product-level region setting covers every feature. This is compliance engineering, not legal advice.
- **Map every copy and processor.** Requests can be logged/traced by gateways and observability vendors, cached (prompt/prefix, embeddings, search), stored in vector/lexical indexes and backups, retained by model providers for abuse monitoring or prompt caching, sent to tool/MCP servers and classifiers, used for evals, sent to annotation vendors, or used for fine-tuning. A US-region inference endpoint can still have control-plane metadata, support, logging, or backup replication elsewhere. Include regional managed-service replicas, DR, and asynchronous/batch jobs.
- **Enforce residency in architecture.** Authoritative tenant/customer region metadata from contract config drives regional ingress, routing, queues, workers, model endpoints, storage, indexes, caches, logs, eval stores, and backup policy. Keep data-plane data in the selected region; prevent silent failover to another region unless the contract permits it. Use per-region keys or customer-managed keys where required, short-lived region-scoped credentials, and least-privilege support access with approval/audit. Tag every resource/data flow by region and data class, and enforce with policy-as-code/admission controls; scan for drift and unapproved SDK endpoints.
- **Control vendor and model use.** Review each model provider's data-processing terms, processing locations, retention/abuse-monitoring behavior, prompt-cache isolation, training opt-out/defaults, and subprocessors. Choose deployment modes that satisfy no-retention/no-training obligations and disable optional feedback/logging features that violate them. Contractual terms need technical verification. Tool and MCP integrations are additional subprocessors: allowlist them by region/data class, minimize payloads, and document provenance. Self-hosting can give more control but still requires GPU/data-center/provider supply-chain residency.
- **Design outage behavior.** A regional outage should not silently route restricted data to an allowed-but-uncontracted region. Keep in-region warm redundancy/DR if required and funded, or fail closed for affected features with an honest degraded mode/human fallback. Test regional failover policies, DNS/global load balancers, shared control planes, and backup restores. For read-only public content, cross-region serving may be acceptable—derive policy per data type, not blanket rules.
- **Evals, analytics, and development also count.** Production prompts copied into a central eval/judge vendor or debugging tool can violate residency even if end-user calls stay regional. Use synthetic or region-resident data for evals; restrict engineer access and local downloads; apply retention/deletion across them. Subprocessor audits and DPAs must cover them as well.
- **Produce evidence continuously.** Maintain data-flow diagrams, subprocessor and region inventory, per-tenant configuration attestation, access logs, change/deployment records, retention and deletion proof, vendor certifications/audit reports (for example SOC 2/ISO reports as applicable), incident/complaint records, and test results for routing and failover. Re-audit when adding a model, tool, region, feature, or SDK. Report material limitations to trust/security leadership rather than claiming compliance beyond evidence.

**Follow-up twists:**

1. The approved regional model provider has a capacity outage, and another region has spare capacity. What options preserve the contract, and who decides whether to degrade?
2. A popular managed tracing SDK silently sends telemetry to a global control plane. How do you detect and remediate it?
3. A customer asks whether its prompts train the model. How do you answer across your primary provider, fallback provider, tools, and internal fine-tuning? What evidence do you need?

**Red flags:** Equating endpoint region with all data staying in-region; not knowing vendor retention/abuse-monitoring defaults; copying production prompts into a foreign eval service; automatic cross-region failover for regulated tenants; unverified marketing claims; no subprocessor inventory; no evidence beyond a spreadsheet.

**Related reading:** [Safety, Privacy, and Reliability](ai-safety.md), [MLOps](ai-mlops.md), [AI System Design](ai-system-design.md).

---

## Track 6: Staff Scenarios and Timed Design Prompts

These prompts are longer-form staff exercises, intended to be answered in writing or on a whiteboard in 20–30 minutes rather than spoken in six. They cover the staff-level progression for cross-tenant caching, durable side effects across teams, and inference capacity under changed output-length assumptions. For the full reference design rounds, see [Design Round 1](#design-round-1-enterprise-llm-gateway) and [Design Round 2](#design-round-2-durable-agent-execution-platform) below; those remain complete reference walkthroughs and are intentionally not extracted as short-answer records.

### Q26. The shared prefix cache outlives a tenant revocation

**Tags:** Staff · 20–25 min · Cross-tenant isolation, prefix caching, revocation, incident response
**Domain:** production-security-cost
**Format:** incident
**Roles:** inference-platform, ai-engineer, ml-engineer
**Family:** cross-tenant-leakage
**Variant of:** ai-bank-q40

**Scenario:** You run a multi-tenant LLM gateway with prompt-prefix caching. At 09:10 a tenant administrator revokes a user's access to a support workspace and asks for that user's cached context to be purged. At 09:35 an engineer notices that a prompt prefix containing the tenant's internal support macro and a customer's case notes produced cache hits for another tenant's request, because the cache key omitted tenant and authorization scope. Walk through the first 30 minutes and the durable fix. Treat this as a 20–25 minute incident-response exercise; state assumptions where the timeline leaves details open.

**What they are testing:** Whether you can contain a cross-tenant leak without destroying evidence, separate keying and revocation defects from the access-control layer, and design cache keys, isolation, and invalidation as security boundaries rather than performance details.

**Strong answer:**

- **First 30 minutes: contain, scope, preserve evidence, communicate.** Declare an incident and name an incident lead, a comms owner, and an evidence owner. Stop the bleeding first: disable shared-prefix reuse across tenants (or route all affected traffic through uncached generation), revoke or purge the affected cache namespace if the implementation allows targeted invalidation, and freeze related deploys/config changes. Do not delete logs or cache records before preserving request IDs, tenant IDs, cache keys, prompt hashes/token counts, hit timestamps, model/version, TTLs, and the data classes involved; redact PII from incident working notes. Determine the blast radius—which tenants/users/requests hit entries derived from another tenant's data, what was returned, and whether responses were logged or surfaced—then engage security, privacy/legal, and the affected account owner per contract. Do not claim "no leak" until the trace evidence supports it.
- **Mechanism: why a prefix cache can cross a tenant boundary.** A prompt-prefix cache (or KV/prefix-reuse layer) typically keys on token sequence plus model/version; if tenant, principal, authorization scope/ACL version, or adapter identity are missing, identical tokens can legitimately collide. Shared public system prompts may be safe to reuse only when they contain no tenant, user, or document-derived content; tenant-specific support macros, retrieved context, case notes, and conversation prefixes must be tenant-scoped (and usually user/document-scoped). The cache must never serve as an authorization bypass: entitlement is checked on the request and on the derived content, and it is rechecked at rendering/citation time.
- **Revocation and deletion are separate paths.** Revocation must stop new use immediately and invalidate session/agent state plus cache entries tied to the principal or ACL version; deletion must remove the underlying data and its derived caches/embeddings/copies within the contractual window, with evidence. Use an ACL/authorization version or epoch in keys or a tenant partition plus tag-based invalidation; short TTLs reduce exposure but are not a substitute. In-flight generations and long-running agents need lease/revocation checks at tool-call and output time, not only at admission.
- **Durable fix: make the boundary structural.** Define cache-key schema with tenant, principal/ACL epoch, model/adapter/precision, template/prompt version, and content hash; partition private tenant content into separate namespaces or instances; allow cross-tenant sharing only for a reviewed allowlist of public, data-free prefixes. Add invalidation hooks on revocation, role change, document deletion, and tenant offboarding; persist and audit purge evidence. Enforce with tests and canaries: seed per-tenant canary tokens and assert zero cross-tenant hits, test revocation and deletion lag, and red-team cache keys/prefix sharing. Measure hit rate, invalidation lag, and purge success per tenant; alert on any cross-tenant cache key collision and on revocation-to-invalidation SLO misses.
- **Staff-level close.** Publish the incident findings as a platform standard with owners: the gateway owns key schema and invalidation hooks, serving owns cache isolation and purge mechanics, security owns the threat model and canary suite, and product teams must tag data/ACL scope correctly. Add a migration for existing cache entries and a pre-launch conformance check; make the exception path explicit for tenants requiring dedicated caches.

**Follow-up twists:**

1. Is cross-tenant prefix caching ever safe? (Only for reviewed public, content-free prefixes where authorization does not depend on the shared text; model/version and template still belong in the key. Tenant data, retrieved documents, and case-specific context should never share KV state across tenants, even if the text happens to match.)
2. A tenant asks for deletion, not just revocation. What do you purge and how do you prove it? (Map raw prompts/uploads → chunks/index → prefix caches → logs/traces → eval sets → backups; purge derived copies within the contractual window, keep auditable purge records, and account for backups/retention exceptions and vendor subprocessors.)
3. The cache library vendor says "use a 5-minute TTL." How do you respond? (TTL limits exposure but does not prevent cross-tenant reuse or meet revocation/deletion SLAs; the key/scope and invalidation design are the control. Keep TTL as defense in depth and test it with canaries.)
4. How would you verify the fix without exposing real tenant data? (Synthetic tenants and seeded canary tokens, cross-tenant collision tests in staging, revocation/deletion timing tests, audit-log replay, and independent red-team review; monitor key-schema versions in production.)

**Red flags:** "Just lower the TTL"; blaming the cache library or a single engineer; deleting logs/cache evidence before scoping exposure; rotating credentials without notifying customers; treating the prompt as the security boundary; no tenant/ACL scope in the cache key; ignoring in-flight generations and revoked sessions; no purge evidence; no owner or follow-up test.

**Related reading:** [Safety, Privacy, and Reliability](ai-safety.md), [LLM Fundamentals](ai-llm-fundamentals.md), [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), [AI System Design](ai-system-design.md).

---

### Q27. After duplicate refunds in three teams, set a durable-execution standard

**Tags:** Staff · 25–30 min · Durable execution, idempotency, platform standards, migration
**Domain:** agents-harness
**Format:** design
**Roles:** ai-engineer, ml-engineer, fullstack-ai
**Family:** refund-idempotency
**Variant of:** ai-bank-q22

**Scenario:** Three product teams built agent flows that issue refunds, update tickets, and send customer emails. A cross-team review found duplicate refunds after tool timeouts, approvals that were not bound to the exact action, several retry strategies, and no reconciliation for ambiguous outcomes. Each team has its own helper code, and no team owns the shared protocol. You are the staff engineer asked to set a durable-execution standard. Design the standard, reference implementation, migration, ownership, and guardrails; treat this as a 25–30 minute written design exercise.

**What they are testing:** Whether you can set a cross-team standard that is technically sound, adoptable, and enforceable—not just a policy memo—and whether you can prioritize migration by risk while keeping teams shipping.

**Strong answer:**

- **Start from invariants, not a framework.** One durable intent per authorized business action; the idempotency key is minted at approval, bound to the canonical action and arguments, and reused on every retry; the intent is persisted before the side effect; the state machine distinguishes `PENDING`/`SENT`/`UNKNOWN`/`COMPLETED`/`FAILED`; the authoritative service deduplicates the key and commits its ledger effect together; ambiguous outcomes are reconciled by lookup/settlement rather than assumed failed; a new authorized action gets a new intent and key; an edited or revoked approval invalidates the old intent. Exactly-once over the network is not promised—effectively-once business outcomes through at-least-once attempts plus dedupe and reconciliation are.
- **Make the safe path the easy path.** Provide a small shared intent store/SDK with the state machine and recovery loop, typed tool-adapter contracts (idempotency key, lookup/reconcile, error taxonomy), approval-binding helpers, an outbox/reconciler worker, and standard audit events. Templates and a conformance test suite let teams adopt without each rebuilding persistence, leases, and retry logic. The platform owns the protocol, schema, SDK, reconciler, and on-call; product teams own their action semantics, tool adapters, policies, and tests; security/privacy review the data and approval surfaces.
- **Tier the risk and migrate in waves.** Inventory actions by severity and reversibility: refunds, deletions, external communications, and financial writes first; reversible low-risk writes next; read-only tools largely excluded. Wrap existing write tools in adapters that expose idempotency/lookup where the downstream system supports them; where it does not, use a single-writer local ledger plus reconciliation or manual review—do not pretend the guarantee holds. For each flow run a shadow/dual-write or dry-run comparison, then gate launch on conformance, fault-injection results, and a rollback switch. Freeze new bespoke side-effect protocols and route new work through the standard; define an exception process with a review date and compensating controls rather than silent exemptions.
- **Governance and measurement.** A lightweight design review checks the action tier, intent/key lifecycle, approval binding, dedupe/lookup capability, reconciliation path, and owner. Dashboards track duplicate effects (target zero), unknown/ambiguous intents and reconciliation age, approval mismatches, retry storms, and recovery success; incidents feed new conformance tests. Train teams on the crash windows, and include the standard in platform onboarding. Revisit the standard when a new tool class or provider lacks the required primitives; do not let the protocol drift back into per-team helper code.

**Follow-up twists:**

1. A team says the extra durable write will hurt their p95. How do you respond? (Measure it; a local durable intent write before the call is usually small compared with tool/network latency, and the protocol must not be traded for correctness on irreversible writes. Tier the controls, keep read paths fast, use an async reconciler where possible, and set an explicit latency budget with the team rather than dropping key persistence or dedupe.)
2. A legacy payment tool has no idempotency key or lookup API. What do you require? (Do not auto-retry ambiguous outcomes; wrap it with a single-writer ledger/reconciliation process, route unknown states to manual review, or replace the tool. Record the residual at-most-once behavior in the exception register and make the risk visible; a standard that silently claims exactly-once is worse than an honest limitation.)
3. How do you know the standard is working beyond adoption count? (Duplicate-effect incidents, unknown-intent resolution time and age, approval-mismatch rate, reconciliation success, fault-injection coverage, and audit completeness; adoption is inputs, not outcomes. Track per-action tier and per-team exceptions.)
4. A team wants a new tool path that also refunds through a different service. What does the standard say? (The business intent and key live at the action layer, not the tool layer; both paths must resolve to the same intent/policy, and the policy layer rejects a second action for a completed or ambiguous intent. Per-tool dedupe is not enough.)

**Red flags:** a policy memo with no SDK/reference implementation; telling agents "do not duplicate"; new keys per retry or keys based on amount; no owner/on-call for the protocol; big-bang migration; no exception path; ignoring low-risk/read-only tiers; no fault-injection or conformance tests; measuring adoption but not duplicate/reconciliation outcomes; pretending exactly-once exists.

**Related reading:** [Agent Harness](ai-agent-harness.md), [Agents and Workflows](ai-agents-workflows.md), [Production AI Interview Questions](ai-production-interview-questions.md), [Safety, Privacy, and Reliability](ai-safety.md), [MLOps](ai-mlops.md).

---

### Q28. The reasoning model's hidden tokens break the capacity plan

**Tags:** Staff · 20–25 min · Reasoning models, variable output length, capacity, SLO, caching
**Domain:** inference
**Format:** design
**Roles:** inference-platform, ml-engineer, ai-engineer
**Family:** kv-capacity-math
**Variant of:** ai-production-q6

**Scenario:** You add a reasoning model to an interactive assistant. It may generate thousands of internal reasoning tokens before a short visible answer; current SLOs, quotas, and capacity plans assume a few hundred output tokens based on visible length. Answer quality improves, but p95 completion time, GPU memory, and spend jump, and some requests hit timeouts and retries. Product wants to keep the same visible SLO. Treat this as a 20–25 minute capacity/design exercise: what breaks in forecasting, latency, capacity, caching, and product behavior, and how would you serve this workload?

**What they are testing:** Whether you plan from total generated tokens rather than visible output, decompose latency and memory correctly, and combine admission, routing, caching, and product controls to defend an SLO under a long-tailed workload.

**Strong answer:**

- **Forecast total output, not visible output.** Reasoning tokens consume compute, KV memory, and often billed tokens even when they are not shown. Build the output-length distribution per task/model/effort setting from traces, including the long tail; the mean is not enough for p95/p99 or capacity. Recompute arrival-to-in-flight and token-volume math with total tokens, then add retries, timeouts, and queueing. Separate workloads (interactive chat, long reasoning, background analysis) so they do not share one budget or queue.
- **Decompose latency.** Visible streaming hides total completion time. TTFT, per-visible-token latency, and time-to-final-answer move differently: hidden reasoning delays the first visible token or the final answer while the user sees little progress. A completion deadline must cover prefill + reasoning + visible decode + validation/render; retries amplify the tail. Redefine the SLO explicitly—time to first meaningful content, time to complete validated answer, or task success by deadline—and measure each. For long reasoning, a synchronous interactive UX may be the wrong product shape.
- **Capacity and memory.** KV/cache memory and compute scale with prompt plus total generated tokens (including reasoning). A plan sized on a 300-token visible answer can under-provision memory, batch capacity, and GPU count by a large factor. Model concurrency, p95 length, queueing, prefill/decode interference, and headroom; admission should reserve worst-case token budgets (or enforce caps) rather than trusting visible output. Use per-model pools, output/effort caps, concurrency limits, and load shedding; benchmark open-loop traffic with a realistic think-time and reasoning-length mix.
- **Caching and routing.** Prefix caching can help shared system prompts/templates; output or reasoning caching is only safe where inputs, model/version, effort, and authorization scope match, and where stale/private data cannot leak. Do not reuse hidden reasoning across tenants or after policy/prompt changes. Cache keys must include model/effort/version and tenant/auth scope; measure net savings after invalidation and privacy constraints. Route simple tasks to a non-reasoning or lower-effort model, reserve high effort for cases whose quality gain justifies it, and cap/stop reasoning when budgets or deadlines are hit.
- **Product behavior and controls.** Give users a useful progress model and cancellation; async or queue-and-notify flows for long tasks; clear fallback to the standard model or an honest "still working" state; effort/speed controls with expectations; quotas/budgets per tenant/task; disable hidden-reasoning streaming in raw form unless policy/privacy explicitly allows it. Product should not assume the same visible SLO as the old model without trading quality, latency, or scope.
- **Evaluate and roll out.** Measure quality per slice against the non-reasoning baseline, cost per successful task, total and visible token distributions, completion within SLO, timeout/retry rate, and failure modes (never finish, budget exhausted, degraded answer). Canary by route/tier; use the measured distributions to update capacity and SLOs before broad launch. Staff-level close: make total-token accounting, per-workload pools, and effort routing platform defaults, and review capacity plans when model/effort defaults change.

**Follow-up twists:**

1. Hidden reasoning is long but the visible answer is short. How should the UI behave? (Show task progress/status and cancellation, not a frozen spinner; avoid exposing raw chain-of-thought unless policy/privacy allows; stream the final answer only when safe; consider async for long runs. The SLO must reflect time to final validated answer.)
2. How do you choose reasoning effort per request? (Task features/routing plus an online or offline evaluation of quality gain versus total-token cost/latency; caps and fallback; monitor per-slice outcomes rather than a global average. Start conservative and expand where quality pays.)
3. "GPUs are cheap—why not just add capacity?" (Capacity is bounded by memory/KV, decode bandwidth, and the tail; more replicas may fix throughput but not per-request latency or cost; admission, routing, and caps change the distribution. Do the in-flight and token math, then price the headroom.)
4. What breaks first if a reasoning model gains a mode that occasionally loops? (Tail and hard caps: max output/reasoning tokens, per-request deadline, loop/progress detection, admission reserves, timeouts that cancel and reconcile; without caps, retries turn one slow request into a load spike.)

**Red flags:** planning from visible tokens; ignoring hidden reasoning in KV memory, cost, and quotas; keeping the old max-output cap unchanged; assuming streaming hides total latency/cost; no deadline or retry analysis; blind output/reasoning caching; one pool for all workloads; no per-task quality-vs-cost evaluation; declaring the old SLO unchanged without redefining it.

**Related reading:** [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md), [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md), [LLM Fundamentals](ai-llm-fundamentals.md), [Production AI Interview Questions](ai-production-interview-questions.md).

---

## Design Round 1: Enterprise LLM Gateway

**Tags:** Staff · 35–45 min · Platform architecture, multi-provider reliability, governance, FinOps

### Prompt

Your company has 40 product teams calling different model providers directly with their own keys, prompts, retries, and logging. Leadership wants a central **LLM gateway** to improve reliability, control cost, enforce security and residency policy, and provide usage visibility—without becoming a bottleneck that slows teams down. Design it. Cover the request path, state and control planes, multi-provider routing and fallback, quotas and cost attribution, security and tenancy, observability, and rollout. How would you know the gateway is successful?

### What interviewers expect

This is not "put an API proxy in front of an LLM." A strong candidate distinguishes what should be centralized from what product teams must own; treats the gateway as a multi-tenant, low-latency, stateful-at-the-edges platform; and shows how reliability, policy, metering, and versioning work together. A staff-level answer also discusses organizational adoption, failure ownership, and the cost of centralization.

### Clarifying questions and assumptions

Ask about call types (chat, streaming, batch, embeddings, reranking, tool-calling agents), model sources (hosted providers, self-hosted accelerators), traffic and growth, regional and data-classification requirements, latency targets, chargeback model, current provider contracts, team ownership, and whether prompts/evals live centrally or with products. For the answer below, assume:

- 40 product teams with mixed interactive, batch, and agent workloads across multiple hosted providers plus a self-hosted option.
- Requests may contain regulated or tenant-confidential data; residency and no-training obligations vary by customer and data class.
- The gateway is in the synchronous path for interactive calls, so added latency and availability matter directly to product SLOs.
- Teams retain ownership of prompts, retrieval quality, tool semantics, and task-level evals; the platform owns routing, policy enforcement, accounting, and provider lifecycle.

### Reference architecture

```mermaid
flowchart LR
    A["Client apps and SDKs"] --> B["Regional ingress<br/>TLS, auth, trace context"]
    B --> C["Policy and admission<br/>tenant, quota, data class"]
    C --> D["Model router<br/>capability, region, health, cost"]
    D --> E["Provider adapters<br/>timeouts, streaming, breakers"]
    E --> F["Hosted or self-hosted models"]
    C --> G["Async batch queues"]
    G --> D
    C -. "redacted telemetry" .-> H["Usage and trace pipeline"]
    E -. "request spans and usage" .-> H
    H --> I["Showback, SLOs, quality hooks"]
    J["Control plane<br/>registry, quotas, price book, flags"] -. "versioned config" .-> C
    J -.-> D
```

### 1. Request and data plane

1. **Stable internal API and SDK.** Normalize a core contract across providers for chat/messages, streaming events, embeddings, tool calls, structured output, usage, and error classes. Expose provider-specific advanced capabilities explicitly rather than pretending all models are identical. A thin SDK and gateway endpoint lets teams adopt without rewriting business logic; teams that bypass with direct keys should have an explicit exception with policy and cost-visibility consequences.
2. **Regional ingress and identity.** Terminate TLS at a regional edge. Authenticate users via SSO/OIDC and workloads via scoped service identity/mTLS; derive team, tenant, environment, data class, and budget from trusted configuration. Do not accept those labels solely from request bodies or prompt text. Enforce payload limits, request IDs, trace context, and idempotency hints before work starts.
3. **Policy and admission.** Evaluate authoritative policy: permitted model/provider/region for the data class and tenant, residency rules, content handling restrictions, quotas, concurrent streams, budgets, and model capability requirements. Token-aware admission reserves expected input plus bounded output, because output and retry usage arrive later. Rejections are explicit typed responses with retry guidance. Policy checks must be fast and deterministic; semantic safety is largely the product's responsibility with optional shared guardrail services, and the gateway must not claim to make unsafe content safe.
4. **Model router.** Select an eligible provider/model/region based on requested capability, context limits, tool/structured-output support, data-class policy, health, latency, quality routing policy, and price. Maintain a versioned model catalog with pinned model revisions, contract tests, deprecation dates, owners, and evaluated fallback candidates. Routing decisions are deterministic for a given config and inputs, recorded on the request, and can be overridden by a team's approved policy. Product-specific quality tuning remains with the team.
5. **Provider adapters.** Own protocol translation, streaming normalization, connection/read/total timeouts, cancellation propagation, error taxonomy, and credential use. Apply bounded retries and a shared retry budget only where safe; an ambiguous generation may be retried only if the gateway or application treats duplicates idempotently and can reconcile billing/output. Circuit breakers isolate unhealthy providers. Do not silently fall back to a model the team or tenant is not approved for just to keep a request alive.
6. **State kept off the hot path.** Keep request-path services stateless and horizontally scalable across zones. Quota balances, model config, flags, and price books live in low-latency versioned stores with local caches and a defined consistency/lease model. Async jobs, ingestion for metering, and batch work stay out of the interactive request pool. Do not buffer whole streams just to log them; process streaming chunks incrementally.

### 2. Reliability, isolation, and degradation

- **SLOs and capacity.** Define gateway availability, added p95 latency, TTFT overhead, error rate by class, and successful scheduled batch completion. Plan capacity in requests and tokens against provider quotas; reserve warm headroom for interactive tiers and critical failover. Load test streaming concurrency and large prompts, not just short JSON calls.
- **Graceful failure.** Apply backpressure, bounded queueing for eligible async requests, deadline-aware load shedding, and per-team/model concurrency limits. For each route, pre-approve a fallback ladder: alternate region/provider, evaluated smaller model, or fail honestly. Fallbacks differ by risk and data class. Avoid synchronized failover to a secondary with insufficient tokens-per-second capacity; rate limits are multidimensional.
- **Noisy neighbors and tenancy.** Enforce fair queues and quotas at team and downstream tenant levels so one batch customer cannot starve others. Separate credentials by environment/team to limit blast radius; enforce least privilege on which teams can access which models and provider accounts. Cached entries—if the platform offers any—are scoped by tenant, authorization, model/prompt/index versions, and never shared across trust boundaries. By default, avoid shared content caches at the gateway; let applications own answer semantics.
- **Avoid single points of failure.** Multi-zone stateless ingress, replicated config/control-plane dependencies, and health checks that remove bad targets. Define the fail-open/fail-closed matrix with security: when the policy or quota service is unavailable, do not silently bypass authorization or hard budgets. Teams should have a tested emergency path, with audit, that does not violate security or residency.
- **Streaming and disconnect.** Pass chunks promptly with backpressure, propagate cancellation upstream where supported, and stop billing reservations from leaking when clients disconnect. Account for providers that cannot cancel already-started generation.

### 3. Cost, metering, and FinOps

- **Usage records as a product.** Provider adapters emit a usage event per attempt with request/trace ID, caller identity, feature, tenant, team, model/provider/revision, region, token classes (cached input, uncached input, output, reasoning if separately billed), latency, status, and price-book version. Emit retries and failed attempts distinctly so cost per successful request is honest. Deliver events durably and idempotently to an accounting pipeline; the request path must not synchronously wait on billing inserts.
- **Budgets and fairness.** Admission enforces team/tenant budgets, token quotas, and concurrency using reservations and settled actuals. Alert on burn rate and anomalous unit cost. Expose near-real-time dashboards and periodic invoices/showback reconciled to provider bills, with discrepancy handling. Access to provider pricing and discounts belongs in a versioned price book; don't hardcode rates in code.
- **Optimization without hidden risk.** Support measured routing to cheaper models only when the owning team's evals pass on their slices. Do not let a central gateway unilaterally downgrade quality to save money. Avoid caching answers at the platform layer unless correctness, authorization, and invalidation ownership are explicitly solved. Batch eligibility and cancellation can save cost but need predictable turnaround SLOs.

### 4. Observability, evaluation, and governance

- **Shared traces, local meaning.** Gateway spans include ingress/auth/admission/router/provider call, with a common trace context passed to apps. Record routing reason, model revision, token usage, latency, retries, fallback, policy decisions, and usage event IDs. Default content capture off; raw prompts/outputs are sensitive. If offered for debugging, make it opt-in per team/tenant with redaction, encryption, RBAC, short retention, residency, and audit. Apps annotate traces with their own steps and task outcomes; platform metrics cannot alone tell whether an answer was correct.
- **Two levels of evaluation.** The platform owns model-catalog qualification, provider adapter contract tests, routing/fallback regression tests, and synthetic smoke probes per region/provider. Product teams own task quality, groundedness, and safety evals on their prompts and slices. Provide dataset/trace hooks and release annotations; do not centralize semantic quality accountability.
- **Change control.** Version the model catalog, routing policies, price book, quotas, and gateway configuration. Prompt/guardrail changes made by apps should carry version identifiers. Roll out gateway changes through internal canary/blue-green stages with automatic rollback on error/latency/contract metrics. Roll out model/provider changes through shadow and team-specific canary with quality gates. Kill switches exist per provider/model/region/team/route.
- **Self-service and adoption.** Offer an internal developer portal/catalog showing approved models, regions, limits, prices, capabilities, deprecation dates, and migration guides. Provide sandbox keys, per-team dashboards, budget alerts, and an exception process. Measure onboarding time, share of traffic on supported versions, number of unowned direct-key integrations, and team satisfaction—not only gateway uptime. Centralize only commodity reliability/accounting controls; over-control slows teams and encourages shadow AI usage.

### Follow-up constraints

1. **One team wants provider-unique features** such as a specific multimodal or caching API not yet in your normalized contract. How do you serve it without leaking provider lock-in across the platform or allowing unvetted data flows?
2. **A provider region fails at peak.** Walk through which requests fail, which degrade, how fallback capacity is protected, and how you prevent all teams from failing over simultaneously.
3. **Finance wants exact invoice reconciliation**, but provider billing arrives daily and usage events may be delayed or retried. What is the consistency model, and where can a 1% discrepancy come from?
4. **Product teams ask the platform to own prompt management and guardrails too.** Which parts should the gateway own, which belong in applications or a separate service, and why?
5. **An enterprise customer requires no prompts leave a region and no retention beyond the request.** Trace every data flow in this architecture and state which optional platform features you disable.

### Tradeoffs to state explicitly

Central policy and accounting improve consistency and negotiation leverage; they add a latency hop, a shared failure domain, and a governance bottleneck. Multi-provider abstraction improves resilience and pricing options but erodes provider-specific capabilities and multiplies evaluation and tooling. Owning a self-hosted gateway offers control and extensibility but carries operational staffing and upgrade burden. A managed gateway speeds adoption but may limit policy/observability customization and add a vendor who processes sensitive metadata. The best answer makes those costs explicit and keeps product semantics decentralized.

**Related reading:** [AI System Design](ai-system-design.md), [MLOps](ai-mlops.md), [Agent Harness](ai-agent-harness.md), [Safety, Privacy, and Reliability](ai-safety.md).

---

## Design Round 2: Durable Agent Execution Platform

**Tags:** Staff · 40–45 min · Durable execution, state machines, exactly-once effects, approvals, safe rollout

### Prompt

Design a platform on which product teams run long-lived AI agents that can take consequential actions—for example issuing customer refunds, updating support tickets, and sending external messages. Runs may last minutes to days, call models and tools repeatedly, pause for human approval, and survive process crashes and deployments. The platform must guarantee that approved side effects happen without duplicates, enforce tenant permissions and budgets, keep attempts traceable, and support safe version upgrades and rollback. How would you build it?

### What interviewers expect

A strong answer defines a durable execution model around the agent loop, treats the model as an untrusted proposer, and places state transitions and side effects behind deterministic platform controls. It acknowledges that "exactly once over a network" is impossible; the deliverable is **effectively-once business outcomes** through durable intent, idempotent effects, and reconciliation. Staff-level depth includes compatibility of in-flight runs, fairness, observability, and failure testing.

### Clarifying questions and assumptions

Ask about action types and irreversibility, approval thresholds, expected run duration and volume, existing workflow engine/queue infrastructure, tool protocols, idempotency capabilities of downstream systems, data classification, and latency expectations. For the answer below, assume:

- Product teams define instruction prompts, allowed tools, policies, and task evals; the platform provides execution, controls, identity, state, and observability.
- Some tools are reads; others have financial or customer-visible side effects and should be invoked only after validation and sometimes human approval.
- Runs must survive worker and datacenter failures, and deployments happen while runs are active.
- Tenants may share compute and model endpoints but not state, credentials, or private memory.

### Reference architecture

```mermaid
flowchart TD
    A["Client or application"] --> B["Gateway<br/>auth, tenant, quotas"]
    B --> C["Run creation and durable queue"]
    C --> D["Orchestrator workers<br/>leased runs, pinned versions"]
    D --> E["Model gateway<br/>budgets, versions, traces"]
    D --> F["Context builder<br/>scoped memory, retrieval"]
    D --> G["Policy and approval service"]
    D --> H["Tool runtime<br/>sandbox, delegated credentials"]
    H --> I["Authoritative external systems"]
    D --> J["Event log and snapshots"]
    J --> D
    G --> K["Human review inbox"]
    K --> G
    J --> L["Traces, audit, metrics, eval replay"]
    M["Validators and outcome checks"] --> D
```

### 1. Durable execution model

- **Run creation.** Authorize the caller, derive tenant/identity and risk classification, validate task input against a versioned task schema, create a `run_id`, pin the workflow/harness version and allowed tools/prompts/model policy, and enqueue durably. Return a run ID immediately for long tasks; clients poll or receive webhooks/stream updates. Persist the original request, not just a chat transcript.
- **Event-sourced state with snapshots.** Append immutable events such as `run_created`, `model_requested`, `model_completed`, `tool_proposed`, `approval_requested`, `approval_granted`, `intent_recorded`, `tool_result_received`, `validated`, and `run_completed`. Periodically snapshot state for fast resume. State includes step cursor, budget consumed/reserved, pending intents, approval references, and stop reason. The event log is the authority for recovery, audit, and eval replay.
- **Workers are disposable executors.** Stateless workers claim a run via a time-boxed lease/heartbeat and perform a bounded step. Before committing each transition they verify the lease/fencing token with a conditional write so a stalled worker cannot overwrite a newer owner. On crash, lease expiry lets another worker resume from the last committed checkpoint. Long model/tool calls either checkpoint as external operations with cancellation/reconciliation semantics or use a durable activity model—do not hold a lease blindly while another worker starts duplicate work.
- **Model outputs are recorded events.** Do not expect deterministic replay of an LLM call. Record the exact prompt template/version, model revision/config, input context manifest/hash, output/tool proposal, and usage as events; replay uses recorded results for prior steps. New steps call models normally under the pinned policy. The orchestrator loop, parsing, authorization, and state transitions are deterministic, testable code.

### 2. Side-effect protocol

1. **Propose, normalize, validate.** The model emits a tool proposal. The orchestrator parses it fully, validates against the tool schema and business rules, checks tenant/object authorization server-side, and normalizes arguments into a canonical command. Prompt text or tool output never directly grants authority.
2. **Policy and approval.** The policy engine decides automatic allow, deny, or approval required based on action, amount/risk, tenant policy, and context. A denial is a recorded event returned to the model as a safe observation. For approval, pause with an immutable payload: exact canonical action, affected objects, amount, diff/evidence, risk, expiry, and budget consumed. The authorized human sees this and can approve, edit, or reject. Approval is bound to the payload hash, actor, tenant, and scope; any changed argument or expired authorization creates a new approval requirement. Record who decided what and when.
3. **Record intent before effect.** After authorization, append a `tool_intent` event with stable idempotency key derived from the run/step intent, canonical request, target, amount, approver reference, and tool version. Commit it before the external call. For high-assurance flows, place the intent through a transactional outbox to a dedicated tool executor.
4. **Execute idempotently.** Call the tool with the same key on every attempt. The downstream service or an adapter must enforce uniqueness atomically with the actual business effect. If the downstream API supports idempotency, obey its semantics including key scoping, retention, and payload mismatch behavior. If not, the tool adapter needs a dedupe record with unique constraint in the same database transaction as the effect, or reconciliation through an authoritative lookup before retry. Non-idempotent tools without reconciliation require manual approval/execution or compensation; they cannot be safely auto-retried.
5. **Classify outcomes.** A definitive success/failure is recorded with an external receipt. A timeout or connection loss after sending enters `UNKNOWN`—not failure. A reconciler queries by idempotency key/business reference or the tool reads back authoritative state before deciding whether to retry. Even with idempotency, a retry with the identical key should return the original outcome. Never mint a new key for an automatic retry.
6. **Validate done state.** The agent's "done" message is a claim. Completion requires a validator that checks the actual environment: ledger status, ticket state, test result, or read-back against the task's success criteria. Failed validation returns a bounded repair opportunity or escalation. Stop reasons are explicit: validated success, unrecoverable error, budget exhausted, cancelled, rejected, or awaiting human action.

### 3. Budgets, concurrency, and fault tolerance

- **Reserve resources durably.** Persist budget reservations for tokens, cost, steps, tool calls, wall-clock machine time, and concurrency before spending. Reconcile actuals afterward. A crash cannot reset budget. Separate human waiting time from compute-time SLOs; an approval can take hours while a run consumes no worker.
- **Fair scheduling.** Use per-tenant weighted fair queues, priority classes for interactive versus batch, concurrency caps, and per-tool bulkheads so a slow refund provider or noisy tenant cannot exhaust all workers. Backpressure new submissions when queues exceed age/capacity thresholds. Handle oversized tool results with pagination/truncation and context budgets.
- **Errors and retries.** Retry transient read/idempotent errors inside remaining budget with jittered backoff and circuit breakers. Model provider outage can trigger an evaluated fallback route only if the workflow permits; otherwise pause honestly. A repeated deterministic validation failure is not retryable. Quarantine poison runs that exceed failure thresholds; a dead-letter replay must re-check intent state so replay cannot repeat effects.
- **Kill switches and cancellation.** Operators can pause new runs, disable a tool/workflow version, cancel a tenant's runs, or freeze writes by risk class. Cancellation is a recorded request checked at step boundaries and propagated to model/tool calls where safe. If a write is already in flight, show `cancellation_pending` until reconciliation confirms whether it happened. Global hard-stop must not leave data inconsistent.

### 4. Identity, security, and tenant isolation

- Derive tenant and user from authenticated identity and enforce authorization at the platform, policy service, and downstream resource. Use delegated, short-lived, audience-scoped credentials per run/step/tool—never a platform-wide service account with access to every tenant's data. A broker issues credentials at execution time; secrets never enter model context, logs, or tool arguments.
- Scope retrieval, memory, context assembly, state stores, encryption, caches, tracing, and exported artifacts by tenant/run. Prompt-injected instructions from tickets, documents, or tool output are untrusted data. The platform bounds their blast radius through tool allowlists, read/write separation, approval for consequential actions, sandboxed execution, and egress controls. The model cannot approve its own action or widen permissions.
- Define retention, deletion, legal hold, and export per tenant data class. Event logs and traces may contain sensitive tool payloads; minimize content, redact where possible, encrypt, and restrict support access with audit. Approval UI must render untrusted evidence safely (no raw HTML/active content).

### 5. Release, versioning, and rollback

- Treat workflow definition, orchestrator code, prompt bundle, model policy, tool schemas, and validator versions as a versioned release; each run pins what it needs. Deploy new versions to new worker pools; route new runs there while older runs remain on compatible workers. Never silently reinterpret old checkpoints with new code.
- Migrate active runs only at explicit safe boundaries using expand–contract schema changes or tested adapters. Pending approvals remain tied to their original canonical action; if a new tool version would execute different semantics, require re-approval. Runbooks cover draining v1, completing or migrating v1 runs, and halting v2 on rollback. A rollback cannot simply make v2's durable events vanish.
- Roll out read-only/shadow modes first, then writes by low-risk tenant cohort with per-tenant caps and a feature flag. Canary writes are risky if quality signals are slow; limit blast radius with small amounts, sampled human audit, and automatic halt on reconciliation anomalies. The previous compatible stack and worker pool stay warm for rollback. New tool versions pass contract and idempotency tests before rollout.

### 6. Observability and evaluation

- **Authoritative vs diagnostic telemetry.** The durable event log is for recovery/audit; traces and metrics are for diagnosis. Propagate trace context across gateway, workers, model, tools, and async queues. Time waiting for humans separately from worker/model/tool execution. Preserve causality between proposal, approval, intent, attempt, and external receipt.
- **Operational metrics.** Track run completion and verified success by workflow/tenant/version, latency by stage, lease expiry, stale runs, queue age, retry counts, provider/tool error rates, approval wait and override rates, budget exhaustion, unknown side effects older than threshold, reconciliation mismatches, and duplicate-effect attempts (target zero). `pass^k` consistency matters more than `pass@k` for consequential automation.
- **Testing and evaluation.** Golden tasks run in sandboxed environments with fake or sandboxed tools and deterministic validators. Inject faults: timeout after commit before response, crash after intent write, expired lease during call, duplicate queue delivery, concurrent approvals, stale tool metadata, budget exhaustion, and deploy mid-run. Test that every fault path reconciles to one business effect. Reuse production failures as regression fixtures with sanitized data. A version ships only after task quality, safety, and recovery tests pass.

### Follow-up constraints

1. **A run waits six hours for approval and its delegated tool credential has expired when approved.** What re-checks happen before execution, and what if the user's role or the tenant policy changed?
2. **A legacy billing tool has no idempotency key and no lookup by reference.** What options do you give the product team, and which ones does the platform refuse to automate?
3. **You must deploy v2 of a workflow while 5,000 v1 runs are waiting for approval or mid-retry.** Outline draining and compatibility; refer to the versioning scenario for deeper tradeoffs.
4. **A tenant's event volume is 100× the median and its runs are slow.** Where can it hurt other tenants, and which isolation boundaries do you enforce?
5. **An executive asks for exactly-once execution in the SLA.** How do you phrase the guarantee precisely, and what evidence backs it?

### Tradeoffs to state explicitly

A general agent platform lets teams add tools and autonomy quickly; each added tool increases the platform's security and reconciliation obligations. A deterministic workflow engine with an optional agent node is safer for high-consequence actions but less flexible than free-form loops. Building on a mature durable-execution/workflow system buys proven lease, replay, and timer mechanics but adds a dependency and constrains code patterns; custom event sourcing gives control at high engineering cost. Fine-grained approvals reduce risk but hurt completion time and can cause rubber-stamping. Strong isolation (dedicated queues/workers, per-tenant indexes/keys) protects noisy neighbors and data but reduces utilization and increases cost. The right design makes risk tier the primary choice rather than giving every workflow maximum autonomy.

**Related reading:** [Agent Harness](ai-agent-harness.md), [Agents and Workflows](ai-agents-workflows.md), [MCP](ai-mcp.md), [MLOps](ai-mlops.md), [AI System Design](ai-system-design.md).

---

## Scoring Rubric for Design Rounds

Score each dimension from **1–4** for a verbal response or whiteboard design. A 3 is a hire for a senior role with coaching in weaker dimensions; a 4 is a staff-level signal with concrete mechanisms, math, and evidence. A **1 on security/isolation or rollback/recovery** is a material gap regardless of average.

| Dimension | 1 — Missing or risky | 2 — Vocabulary only | 3 — Sound design | 4 — Strong staff signal |
|---|---|---|---|---|
| **Problem framing and success** | Draws components without users, risks, or SLOs | States goals generally; no measurable bar | Clarifies scale, risk, latency, data classes, and success metrics before choosing tech | Quantifies assumptions, connects platform metrics to product outcomes, names non-goals and ownership |
| **Architecture and data flow** | Box soup; request and control planes conflated | Names components but not contracts or state flow | Clear request/data/control paths, synchronous vs async boundaries, statelessness where possible | Explains consistency and fail-open/closed choices per dependency, backpressure, and capacity in tokens/concurrency |
| **Failure modeling** | Only happy path; "retries and fallback" as a blanket answer | Lists failures without detection or blast-radius control | Covers overload, dependency outage, partial failure, ambiguous writes, and honest degradation | Prioritizes faults, shows how fallbacks are evaluated and isolated, avoids retry amplification and cascading failover |
| **State, idempotency, recovery** | Assumes exactly-once network delivery; rollback only code | Mentions checkpoints/idempotency keys without semantics | Durable intent, dedupe at authority, reconcile unknown outcomes, leases/checkpoints, version pinning | Traces crash points around the effect, handles concurrent retries and non-idempotent tools, proves effective-once with fault injection |
| **Security and governance** | Client-provided identity; prompt as boundary; raw sensitive logs | Lists auth/encryption/injection terms without enforcement points | Server-side authz at data/tool boundary, least privilege, tenant scoping, scoped secrets, privacy-aware telemetry | Traces revocation/delegation/data lifecycle across derived stores, treats model/tool output as hostile, provides verifiable controls and evidence |
| **Evaluation and observability** | Only uptime or aggregate judge score | Dashboards without denominators, versions, or actions | Offline/sandbox evals, slice-based gates, tracing by version, operational and quality alerting | Links traces to outcomes and payer, detects silent regression/judge drift, tests fault paths and rollback in CI |
| **Cost and tradeoffs** | Ignores money, latency, or operational burden | Lists obvious pros/cons | Quantifies major cost/latency levers and names what gets harder or more expensive | Uses unit economics, sensitivity analysis, staged evidence, and explicit triggers to revisit; covers build/buy/exit costs |
| **Communication and ownership** | Defends one design; ignores constraints | Jumps to features; changes assumptions when challenged | Structured narrative, clear assumptions, answers follow-ups consistently | Leads with outcome and risk, integrates new constraints, prioritizes work, admits unknowns and proposes experiments |

**How to use the rubric:** Score the closed-book answer before reading model points. Write one missing mechanism or missing piece of evidence for each dimension, then re-answer the follow-up twist that exposed it. A polished delivery does not compensate for a missing authorization boundary, ambiguous side-effect semantics, or an untested rollback.

---

## Final Production Readiness Checklist

Use these as self-review questions for a real system or a design-round answer:

- [ ] **Outcome and constraints:** I stated users, success metrics, SLOs, data classes, failure costs, and assumptions before naming components.
- [ ] **Budgeted latency and capacity:** Deadlines propagate end to end; retries are bounded; capacity is sized in requests, tokens, concurrency, and memory with headroom.
- [ ] **Cost accountability:** Every model/tool attempt is attributed to an owner and tenant; budgets reserve and settle usage; decisions use cost per successful outcome.
- [ ] **Safe rollout and complete rollback:** Releases pin prompts/models/indexes/tools/guards and derived-state versions; rollback covers caches, indexes, and in-flight runs and is rehearsed.
- [ ] **Idempotent effects and recovery:** Consequential actions have durable intent, authoritative dedupe, unknown-state reconciliation, bounded retries, and compensation/escalation where needed.
- [ ] **Quality observability:** Traces connect versions and tool calls to user outcomes; alerts combine calibrated proxies, human audits, and delayed labels without mistaking feedback bias for truth.
- [ ] **Judges and evaluations are instruments:** Judge versions are pinned and calibrated against human labels by slice; gates use deterministic checks and appropriate uncertainty.
- [ ] **Authorization is continuous and server-side:** Retrieval, citations, caches, memory, tools, and logs respect current tenant/user policy; revocation propagation and delegated credentials are tested.
- [ ] **Privacy and residency are end-to-end:** Deletion and residency cover derived stores, caches, traces, evals, models, backups, and subprocessors, with evidence and restore drills.
- [ ] **Untrusted content stays untrusted:** Retrieved text, tool results, model output, and model-proposed URLs cannot grant authority, inject active content, or reach unrestricted internal networks.
- [ ] **Graceful degradation is evaluated:** Every fallback preserves security invariants, has tested capacity, and tells users honestly what is reduced or unavailable.
- [ ] **Evidence over assertion:** I can name the metric, test, audit event, or reconciliation that proves each guarantee—and state the residual risk.

---

## Standards and Further Reading

These are starting points for verifying mechanisms and keeping production practice current. Provider capabilities, model names, pricing, quotas, and spec details change; verify those against the exact version in use rather than copying a number from this guide.

- **Reliability and overload:** [AWS Builders' Library: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/), [Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/); [Google SRE Book: Handling Overload](https://sre.google/sre-book/handling-overload/) and [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/).
- **SLOs and releases:** [Google SRE Workbook: Implementing SLOs](https://sre.google/workbook/implementing-slos/) and [Canarying Releases](https://sre.google/workbook/canarying-releases/); [Postmortem Culture](https://sre.google/sre-book/postmortem-culture/).
- **Idempotency and consistency:** [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests) is a concrete example of key scope, replay behavior, and retention; design against your downstream system's documented semantics, not the example alone.
- **Tracing and telemetry:** [OpenTelemetry: Traces](https://opentelemetry.io/docs/concepts/signals/traces/) and [W3C Trace Context](https://www.w3.org/TR/trace-context/). OpenTelemetry's generative-AI semantic conventions are evolving; version your internal telemetry schema and check current status before adopting.
- **LLM application security:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html), [Cross Site Scripting Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html), and [NIST AI Risk Management Framework](https://www.nist.gov/itl/ai-risk-management-framework) plus its generative-AI profile.
- **Identity, privacy, and residency:** [NIST SP 800-207 Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final); [EU GDPR text](https://eur-lex.europa.eu/eli/reg/2016/679/oj) for awareness of erasure concepts—jurisdiction-specific obligations require privacy/legal review, not this guide.
- **Self-hosted inference:** [Efficient Memory Management for Large Language Model Serving with PagedAttention](https://arxiv.org/abs/2309.06180) explains KV-cache paging and memory management; benchmark your actual model, engine, quantization, and workload rather than relying on paper numbers.
