# SLA, Error Budgets & Overload Economics

Inference reliability is bought in GPU-hours and paid for in user-visible outcomes. An internal SLO is a target, an SLA is a contract with money or trust attached, and the error budget is the bridge between them: it says how much unreliability the service is allowed to spend before reliability work and release velocity must change. Getting the definitions and denominators right is not paperwork; it decides whether a service reports 99.91% while customers experience 99.75%, whether overload sheds a batch tenant or the paying tier, and whether an extra replica is cheaper than the credits and churn it prevents.

This chapter extends the existing production material instead of re-teaching it. Admission, retries, deadlines, queueing, and tier-aware shedding are in [Inference Gateways & Streaming](ai-inference-gateway-serving.md) and [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md); capacity and headroom math are in [Napkin Math](ai-inference-napkin-math.md) and [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md); the design-and-incident method is in [Production System Design & Incidents](ai-inference-system-design.md); optimization and rollout guards are in [Inference Optimization Playbook](ai-inference-optimization.md) and [MLOps for ML and LLM Systems](ai-mlops.md). Here we define inference-specific SLIs, work the denominator and burn-rate arithmetic, price overload and tier degradation, separate goodput from contractual measurement, and cost the N+1 spare. Every numeric example is **illustrative arithmetic under stated assumptions**, not a market quote, contract, or benchmark.

> **Role, level, and prerequisites.** Senior or staff inference/platform engineer, SRE, or technical product/operations owner for an inference service. Read after [Inference Optimization Playbook](ai-inference-optimization.md), [Production System Design & Incidents](ai-inference-system-design.md), and [Inference Gateways & Streaming](ai-inference-gateway-serving.md). Allow 45–60 minutes.

## Learning contract

| You should be able to | Evidence you can produce |
|---|---|
| Write an inference SLI family and distinguish SLI, SLO, and SLA | A table of SLIs with numerator, denominator, exclusions, measurement boundary, owner, window, and consequence; why the internal target is stricter than the contract |
| Classify every outcome before computing a rate | Mutually exclusive outcome ledger covering good, slow, timeout, server error, overload rejection, quota rejection, invalid input, cancellation, and quality failure |
| Compute error budgets and multi-window burn rates | Budget in events/time, burn rate, budget consumed, time to exhaustion, and the 14.4×/6×/1× page/ticket rules for a 99.9% SLO |
| Design tenant-tier degradation under overload | Shedding order, goodput and bad-rate effects per tier, capacity arithmetic, and why "queue everyone" and "shed early" produce different contract outcomes |
| Reconcile goodput with contractual measurement | A mapping from internal SLIs to contract metrics, divergence tests, and a plan for evidence and credits |
| Cost N+1 availability and overload decisions | Redundancy availability arithmetic, cost multiplier, credits vs spare capacity, and correlated-failure limits |

**Non-goals:** generic SRE definitions and culture (link the SRE book/workbook primary sources); admission-control, queueing, and retry mechanics (linked, not re-derived); hardware/capacity sizing (linked); drafting legal contracts or quoting vendor SLA terms as permanent facts; a general reliability glossary.

## Table of Contents

1. [Three instruments, not one number](#three-instruments-not-one-number)
2. [Defining the denominator](#defining-the-denominator)
3. [Worked example: one month of inference outcomes](#worked-example-one-month-of-inference-outcomes)
4. [Error budgets and multi-window burn rates](#error-budgets-and-multi-window-burn-rates)
5. [Tenant tiers and overload economics](#tenant-tiers-and-overload-economics)
6. [Goodput versus contractual measurement](#goodput-versus-contractual-measurement)
7. [N+1 availability and the cost of nines](#n1-availability-and-the-cost-of-nines)
8. [Baselines, metrics, and failure analysis](#baselines-metrics-and-failure-analysis)
9. [Security, privacy, reliability, and cost tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
10. [Changed-constraint exercises and one negative result](#changed-constraint-exercises-and-one-negative-result)
11. [Spoken answer, follow-ups, and red flags](#spoken-answer-follow-ups-and-red-flags)
12. [Primary references](#primary-references)

---

## Three instruments, not one number

**Mental model.** One outcome ledger at the contract boundary is the source for two instruments: internal SLIs (which engineers tune) and the contractual measurement (which customers and finance see). Error budgets turn those measurements into release and overload decisions, and capacity choices — tier shedding, degradation, spares, cross-region reserve — price the remaining gap. If the ledger, the contract mapping, or the release policy is missing, the numbers become theater.

```mermaid
flowchart LR
    O["Outcome ledger<br/>contract boundary, reason codes"] --> I["Internal SLIs<br/>availability, latency, quality, goodput"]
    O --> X["Contractual measurement<br/>exclusions, window, credits"]
    I --> B["Error budgets and burn rates<br/>page / ticket / release freeze"]
    B --> D["Release and overload policy<br/>tier shed, degrade, spares"]
    X --> E["Reliability economics<br/>credits, churn, cost of nines"]
    D --> E
    E -. "review assumptions and expected outage cost" .-> D
```

| Instrument | Question it answers | Inference example | Owner | Consequence if missed |
|---|---|---|---|---|
| **SLI** (indicator) | What was measured, at which boundary, over which events? | Fraction of contract-eligible requests that completed without error and within TTFT/TPOT targets; fraction of structured outputs valid on first pass | Platform/data team defines; jointly reviewed | None by itself; it is a measurement |
| **SLO** (objective) | What target, window, scope, exclusions, and error budget are we managing to? | "99.9% of eligible requests complete successfully, 30-day window, per route and premium tier; internal target 99.95%" | Service owner and product agree | Error budget burns; release/rollout policy triggers; internal review |
| **SLA** (agreement) | What did we promise externally, how is it measured, and what remedy applies? | "Monthly availability ≥ 99.9% as measured at the API edge; 10% service credit below 99.9%, 25% below 99.0%; excludes customer misuse and verified client cancels" | Business/legal with engineering; measured at the contract boundary | Credits, churn, escalation, breach |

Three design principles follow.

- **Prefer ratios of good events to valid events over averages.** "p95 TTFT ≤ 2 s" is an SLO; the SLI is "fraction of eligible requests whose TTFT ≤ 2 s", targeted at 95% (or a stricter internal 99%). A mean TTFT of 1.2 s can hide a long tail; a ratio with a stated denominator and threshold is auditable.
- **Model the user outcome, not one stage.** A request that returns 200 with an 8-second TTFT, a truncated JSON body, or a wrong refund is not a good request even if the gateway recorded `200`. Define a **good request** SLI as the joint condition — completed, within latency, no server error, output valid/semantically acceptable — in addition to per-dimension SLIs. One composite budget plus separate diagnostic budgets usually beats five numbers that no one owns.
- **Keep the internal SLO stricter than the external SLA.** The contract may measure at a different boundary (client or edge), exclude classes differently, use calendar-month windows, sample quality, or ignore latency and quality altogether. Internal targets must absorb those gaps: for example, internal 99.95% availability and a 99.5% good-request target to protect an external 99.9% availability SLA.

| Dimension | Typical internal SLI | Typical external SLA | Gap to manage |
|---|---|---|---|
| Availability / completion | No server/overload/timeout/truncation failure | Often "not 5xx/not unreachable", sometimes counts 429/503 | Contract wording and exclusions; edge vs server boundary |
| Latency | Fraction within TTFT/TPOT/end-to-end thresholds | Often no latency term, or only support response | Internal latency SLO can burn while SLA credits stay zero |
| Quality | First-pass validity; sampled semantic/task pass | Usually none, or correctness/security clauses | Goodput lower than "available"; trust and regulatory exposure |
| Support / communication | Time to acknowledge and update | Explicit support SLA | Separate budget and owner |
| Remedy | Release freeze, incident review, error-budget policy | Credits, termination rights, escalation | Credits rarely equal churn or engineering cost |

## Defining the denominator

Every rate needs an outcome ledger with **mutually exclusive** classes, measured at a **named boundary** (client-observed, edge/contract, gateway, engine) with a **reason code** and a **clock**. Get the ledger right and SLIs are simple; get it wrong and every dashboard is an argument.

| Outcome class | Count in contract-eligible denominator? | Counted as bad for availability/fulfillment? | Notes |
|---|---|---|---|
| Good: completed, no error, within latency, output valid | Yes | No | The only class that counts as good throughput and good contract delivery |
| Slow success: completed without error but missed TTFT/TPOT/end-to-end | Yes | No for availability, **yes** for latency/good-request SLI | Hidden if you only monitor errors |
| Timeout (client-observed before completion) | Yes | Yes | Client gave up; server may still finish and log 200 — reconcile or the dashboards lie |
| Server error / stream reset / empty response | Yes | Yes | Includes 5xx and broken streams after first byte |
| Overload rejection (503/429 caused by our capacity or shared-pool saturation) | Yes | Yes | Our failure; do not relabel as "admission control" or "customer throttling" |
| Customer quota/rate-limit 429 | Typically excluded if genuinely customer-caused and within policy | No | Same status code, different cause; requires distinct reason codes and audit |
| Invalid request / unsupported feature (4xx) | Excluded | No | Customer error; still monitor for SDK/config regressions and abuse |
| Verified client cancellation | Usually excluded from contract availability; **track separately** | No for availability | Pre-first-token and mid-stream cancels differ; high abandonment is a product failure signal even when excluded |
| Quality failure (invalid output, semantic fail, safety/policy block that should have been answered) | Yes for good-request/quality SLI | Depends on product: quality SLO | Policy-compliant refusal can be a good safe outcome; define it explicitly |
| Retries | Logical request vs attempt | User-visible outcome vs attempt outcome | Count both: logical outcome for contract, attempts and error rate for capacity and reliability |

**Timeouts and retries are where denominators go wrong.** A client timeout is a bad user outcome even if the engine eventually completes; count it as bad at the client/contract boundary, and use the server's completion only to reconcile race conditions. A transparent retry that succeeds may be a good user-visible outcome, but it still consumed extra GPU time and increased load; keep logical-request SLIs and attempt-level error/retry SLIs side by side. Retrying at more than one layer multiplies attempts (`1 + p + p²` for two retries at failure probability `p`), which is why retry budgets belong to overload policy, not only to client SDKs ([Inference Gateways & Streaming](ai-inference-gateway-serving.md)). And a retry after a side-effecting tool call must be idempotent; otherwise the "good" logical request may have executed twice.

**Cancellations.** A clean user cancel before work begins is customer-caused and excluded from the availability denominator, but report cancellation rate and time-to-cancel by route. A mid-stream cancel is ambiguous: the user may have left because latency was poor or output was bad. Do not let server timeouts or abandoned streams be reclassified as "client cancel" to protect the availability rate; separate reason codes and an audit sample are cheap insurance.

**Quality needs its own denominator and cadence.** Structural validity can be checked on every structured response; semantic/task success is usually sampled or evaluated offline and should have a minimum sample size per slice. A quality SLI of "99.5% of sampled outputs pass the semantic gate" is not comparable to "99.9% of requests return HTTP 200". Keep the two budgets separate and say which one gates releases.

## Worked example: one month of inference outcomes

**Assumptions (illustrative).** A premium inference tier with 1,000,000 authenticated requests received at the edge over 30 days (720 hours). Contract availability SLA: ≥ 99.9% monthly, measured at the edge, with 10% service credit for 99.0–99.9% and 25% below 99.0%; excludes customer 4xx, customer-quota 429, and verified client cancels; counts overload 503, timeouts, 5xx, and invalid/truncated output. Internal SLOs: availability 99.9% (budget 0.1%), latency/good-response 99.0% (budget 1%), quality 99.5% (budget 0.5%). Monthly allocated fleet cost $50,000; premium tier monthly revenue $500,000. Retries and other tiers are ignored here to isolate the arithmetic.

| Ledger row | Count | Treatment |
|---|---:|---|
| Requests received at edge | 1,000,000 | Starting count, not a denominator |
| Invalid request (4xx) | 2,000 | Excluded (customer error) |
| Customer-quota 429 | 5,000 | Excluded (customer-caused; audited) |
| Verified client cancels (pre-first-token 1,500 + mid-stream 1,000) | 2,500 | Excluded from contract availability; reported separately as 0.25% abandonment |
| **Contract-eligible denominator** | **990,500** | `1,000,000 − 2,000 − 5,000 − 2,500` |
| Good: completed, no error, TTFT ≤ 2 s, TPOT ≤ 60 ms, valid output | 958,000 | Good for every SLI and for goodput |
| Slow success: completed without error but missed latency target | 30,000 | Available; bad for latency/good-request SLI |
| Invalid/truncated output | 600 | Bad for availability and quality; not a good request |
| Server 5xx / stream reset / empty | 300 | Bad for availability |
| Client-observed timeout | 400 | Bad for availability |
| Overload rejection 503 | 1,200 | Bad for availability (our capacity failure) |
| **Check: bad outcomes** | **32,500** | `30,000 + 600 + 300 + 400 + 1,200`; good `= 990,500 − 32,500 = 958,000` |

**SLIs and budgets.**

- **Availability SLI** = good completions without server/overload/timeout/truncation failure = `(990,500 − 2,500) / 990,500 = 988,000 / 990,500 = 99.748%`. Bad = 2,500; 99.9% budget = 990.5 requests; consumed = `2,500 / 990.5 = 252%`; burn rate = `0.2524% / 0.1% = 2.52×`; sustained at that rate the 30-day budget exhausts in `30 / 2.52 ≈ 11.9 days`. In full-outage-equivalent time: `0.2524% × 43,200 min ≈ 109 minutes` (the budget itself is 43.2 minutes).
- **Latency / good-response SLI** = `958,000 / 990,500 = 96.72%` (budget 1% = 9,905 requests; bad 32,500 → consumed `328%`, burn `3.28×`). If you condition only on successful completions, `958,000 / 988,000 = 96.96%` — still a breach, but a friendlier number; the joint denominator is more honest because erroring and timing-out requests also failed the user.
- **Quality SLI** (successful completions only, after excluding the 600 invalid outputs already counted as completion failures) = `987,400 / 988,000 = 99.939%`. Budget 0.5% = 4,940; bad 600 → consumed `12.1%`, burn `0.12×`. Quality is within budget even though availability and latency are badly over.
- **Composite good-request SLI** = `958,000 / 990,500 = 96.72%`; used for internal goodput and unit economics.
- **Contractual availability** = `988,000 / 990,500 = 99.748%` → below 99.9%, above 99.0% → **10% service credit = $50,000** on $500,000 monthly revenue. Internal 2.52× burn and a 10% credit are the same event measured by two instruments.
- **Goodput and cost.** Goodput = 958,000 good requests over 30 days (`≈ 31,933/day`, 0.370/s average); raw offered rate = 1,000,000/30 days (0.386/s). Allocated cost is `$50,000 / 1,000,000 = $0.050` per raw request, `$50,000 / 990,500 = $0.0505` per eligible request, and `$50,000 / 958,000 = $0.0522` per good request — about 4.4% above the raw per-request number because failed and slow work still consumed GPUs. If 3% of logical requests also ran a retry, attempt-level cost is higher than the $50,000 ledger suggests; track attempts separately.

**The denominator game.** Suppose the internal dashboard excludes overload 503s as "admission control" and timeouts as "client-side", leaving only 5xx and invalid output: bad = `300 + 600 = 900`, availability = `989,600 / 990,500 = 99.909%` — a green 99.9%+ while the customer measured 99.748% and earned a $50,000 credit. The fix is not a new dashboard; it is one outcome ledger at the contract boundary, with internal views derived from it and a reconciliation report that flags every internal-vs-contract difference. If the contract truly excludes overload rejections (for example, a pre-negotiated maintenance or capacity-protection clause), that exclusion must be written, bounded, and reported — not silently applied only on the internal dashboard.

## Error budgets and multi-window burn rates

For an SLO target `S` over window `W`:

- **Error budget fraction:** `b = 1 − S`. For 99.9%, `b = 0.001` (0.1%); for 99%, `b = 0.01` (1%).
- **Budget in events:** `b × eligible requests`. **Budget in time** (useful for full-outage equivalence): `b × W`; for 30 days (43,200 min) at 99.9%, that is **43.2 minutes** of complete unavailability. At 99.5% it is 216 minutes; at 99.95%, 21.6 minutes; at 99.99%, 4.32 minutes.
- **Observed bad fraction:** `bad / eligible`. **Burn rate:** `B = (bad / eligible) / b`. `B = 1` means you will exhaust the budget exactly at the end of `W`; a sustained `B` exhausts it in `W / B`; over a shorter window `w`, budget consumed is `B × w / W`.
- **Common misread:** `B = 14.4` is not a 14.4% error rate. For a 99.9% SLO it is `14.4 × 0.1% = 1.44%`; for a 99% SLO it is 14.4%. Always show the observed bad fraction in the alert description so responders know what is actually happening.

**Multiwindow, multi-burn-rate alerts.** The Google SRE Workbook's recommended starting parameters for a 99.9% SLO are a page at 2% budget consumed in one hour (burn 14.4), a page at 5% in six hours (burn 6), and a ticket at 10% in three days (burn 1). Adding a short window — one-twelfth of the long window — and requiring both long and short windows to exceed the threshold improves reset time: once an outage ends, the alert stops firing in about 5 minutes, not an hour.

| Severity | Long window | Short window | Burn `B` | Budget consumed | Observed bad at 99.9% SLO | Observed bad at 99% latency SLO |
|---|---|---:|---:|---:|---:|---:|
| Page | 1 hour | 5 minutes | 14.4 | 2% | 1.44% | 14.4% |
| Page | 6 hours | 30 minutes | 6 | 5% | 0.6% | 6% |
| Ticket | 3 days | 6 hours | 1 | 10% | 0.1% | 1% |

*Derivation:* `B × long window / W`. For the 30-day SLO window: `14.4 × 1/720 = 2%`; `6 × 6/720 = 5%`; `1 × 72/720 = 10%`. The short window does not change the consumed fraction; it suppresses alerts that have already stopped and clears them quickly once the error rate returns within threshold. Suppress duplicate notifications when several conditions fire from one incident (a 100% outage satisfies all three).

**Apply the same machinery to each SLI.** Availability burn uses completion failures as bad events; latency burn uses eligible requests that miss the latency target (or good-response misses); quality burn uses sampled quality failures. A single root cause (for example, an overload window) can burn availability and latency budgets simultaneously; do not multiply pages for correlated SLIs — group alerts by service or by one composite good-request budget, and keep per-SLI budgets for diagnosis and release policy.

**Low-traffic routes are a trap.** At 10 eligible requests/hour, one failure is a 10% error rate; for a 99.9% SLO that is a **100× burn**, and one hour of that consumes `100/720 = 13.9%` of the 30-day budget. Paging on every single failed request in a low-traffic tier destroys on-call attention; the SRE Workbook's low-traffic guidance is to aggregate related services or routes, generate synthetic probe traffic, use longer windows or minimum denominators, and lower the SLO if a single failure is not worth paging for. In multi-tenant inference, track per-tenant attainment with minimum volumes, but base pages on fleet or route-level signals; a single tenant's bad hour should not page unless it is large enough to threaten the contract or product.

**Error-budget policy.** Budgets only change behavior if exhaustion has a pre-agreed consequence: for example, freeze risky model, prompt, routing, or capacity changes when the four-week budget is exhausted (exceptions for P0/security), require a postmortem when one incident consumes >20% of the budget, and review recurring causes quarterly (Google SRE Workbook Appendix B is a model). In AI inference, a "release" includes model weights, chat template, prompt, structured-output schema, quantization, routing weights, and admission caps — all can burn budgets and all should be under the same policy. The policy is a control mechanism to make room for reliability work, not a punishment; exceptions must be explicit and logged.

## Tenant tiers and overload economics

Overload means offered demand exceeds the capacity that can be served **within the SLO**. Every response to overload moves the pain somewhere: queue it (latency misses), reject it early (availability misses or excluded by contract, depending on wording), degrade it (quality/latency loss via a smaller model, shorter output cap, fewer tools, lower resolution), or preempt/shift lower-criticality work. There is no policy that makes all SLIs green at 130% of SLO capacity; the job is to choose who suffers, measure it, and align it with the contract.

**Worked shed arithmetic (illustrative).** SLO-compliant capacity = 100 units/s (a unit is a weighted request or token budget, not necessarily one request). Offered load = 130 units/s (30% over). Traffic mix: premium interactive 70% = 91 units/s; standard 20% = 26 units/s; batch 10% = 13 units/s. To protect the premium tier, shed all 13 batch units and 17 standard units (65% of standard, 0% of premium); admitted work is 91 premium + 9 standard = 100, inside SLO. Premium availability and latency are protected; standard burns its internal SLO; batch is best effort and should have no SLA. If the mix is premium 95% (123.5), batch 5% (6.5), and no standard tier, shedding batch alone leaves 123.5 premium vs 100 capacity: you must shed 23.5 units (19%) of premium or degrade premium to a faster/cheaper path. "Premium first" does not create capacity.

**Worked premium overload vs capacity (illustrative).** Take the 95%-premium example. A six-hour overload at 130% causes `(6 h / 720 h) × 19% = 0.158%` monthly bad fraction → availability 99.842%, below 99.9% → 10% credit = $50,000 on $500,000 revenue, plus churn risk and support load. An active-active fifth node costs an assumed `$20/h × 730 h = $14,600/month` (2.9% of revenue) and adds 25 units of N-SLO capacity (125 total); carrying all 130 units still needs a sixth node (another $14,600/month), a baseline buffer, or a small degraded/shed slice. If such six-hour overloads happen more than about once a quarter, extra capacity or a pre-evaluated degrade route is likely cheaper than credits and churn; if they happen once a year, expected credits (about `$50,000 / 12 ≈ $4,200/month`) may not justify a full extra node, and the honest plan is early shedding plus customer communication. The arithmetic is an order-of-magnitude check, not a quote. The decision is expected cost, not "SLA credits will cover it": credits are capped, slow, and do not restore trust.

**Degrade before reject where the product allows it.** A smaller/faster model that doubles effective capacity (200 units from the same 100 unit pool, illustrative) can serve all 130 units while quality/latency drops on the degraded slice. That is a quality-budget decision: route only intents that meet a quality floor to the smaller model, keep safety/authorization gates identical, measure quality on the degraded route, and show which requests were degraded. Degrading silently on a premium SLA-backed route may itself breach a quality or correctness clause; get the degraded mode agreed before the incident.

**Queueing vs shedding depends on the contract.** At 130 offered versus 100 SLO capacity:

| Overload policy | Completed within SLO (goodput) | Availability bad (of 130) | Latency bad (of 130) | User experience and contract |
|---|---:|---:|---:|---|
| Queue everything | At most 100 if latency SLO is hard; 30 wait and miss, some hit client timeouts | Low if no timeouts; higher once timeouts become errors | ~23% miss latency | Users hang; timeouts convert latency into availability failures; retry storms |
| Shed 30 early (429/503 + `Retry-After`) | ~100; excess fails fast | 23% if contract counts overload rejections; 0 if contract excludes them | Rejected requests are not slow; admitted ones meet target | Fast feedback and no retry storm; availability SLA may breach unless shedding is pre-agreed |
| Tier-aware: shed batch/standard first | ~100 with premium protected | Concentrated in tiers without SLA / internal budgets | Premium within target | Fair only if per-tier SLOs are explicit and communicated; lowest tier may churn |
| Degrade selected traffic | Serves 130 at reduced quality/latency | Low | Depends on degraded path | Quality/budget impact; needs eval and routing |

SRE's overload guidance is to reject low-criticality work first and fail fast so callers can retry elsewhere or degrade, and to bound retries with per-request and per-client budgets. Inference adds two twists: a "request" may hold KV and GPU for seconds, so queueing is expensive and shedding early is kinder; and the contract may reward "availability" defined only as non-error, making queue-everything look compliant while users suffer. Engineering and product should pick the overload mode before launch, write it into the contract/runbook, and rehearse it; the [gateway](ai-inference-gateway-serving.md) and [system design](ai-inference-system-design.md) chapters cover the mechanisms.

## Goodput versus contractual measurement

Internal goodput and contract measurement answer different questions. **Goodput** is completed work that satisfies the internal SLOs per unit time (and it should use the joint good-request definition). **Contractual measurement** is whatever the SLA says, measured the way it says, at the boundary it names, with its exclusions and remedy schedule. They must be mapped explicitly, or the business will learn about unreliability through credits instead of dashboards.

| Dimension | Internal goodput SLI | Typical contractual measurement | Divergence risk |
|---|---|---|---|
| Boundary | Client-observed or edge + server reconciliation; named per SLI | Usually API edge or provider status view | Server logs 200 after client timeout; edge sees failure |
| Denominator | Eligible requests defined in the SLI spec | Contract's "eligible requests" or time buckets | Exclusions (429, cancels, invalid) differ silently |
| Success definition | Completed, no error, within TTFT/TPOT, valid output | Often non-5xx or "available"; latency/quality may be absent | 100% "available" with terrible latency or wrong outputs |
| Retries | Logical request and attempt-level SLIs | Often logical/user-visible only | Transparent retries hide failure and inflate load |
| Quality | Structural + sampled semantic/task pass | Rarely measured; sometimes correctness clause | Goodput lower than availability; trust/regulatory risk |
| Window | Rolling 30 days or 28 days | Calendar month or billing period | One bad week hidden by a good month, or vice versa |
| Scope | Per route, tier, tenant, region | Per service/account, sometimes aggregated | Fleet average hides one tenant or route outage |
| Remedy | Release freeze, incident review, error-budget policy | Credits, termination, escalation | Engineering feels green while finance pays credits |

**Reconciliation design.** One immutable outcome record per request at the contract boundary: request ID, tenant/tier, route, model/version, region, timestamps (arrival, first token, completion), outcome class, reason code, finish status, quality-gate result, attempt/retry linkage, and the measurement version. Derive both internal SLIs and contractual metrics from it; keep an independent audit sample and a monthly reconciliation that flags any difference in denominators, exclusions, or totals. The ledger should be minimal and PII-light (IDs, status, timings; not prompt content). Where the contract is measured by the customer or a third party, compare their number to yours before credits are invoiced; disputes are cheaper with a reason-coded ledger.

**Divergence tests to run before you promise an SLA:**

1. Return an error body with HTTP 200 and verify the counter treats it as a failure.
2. Client timeout while the server completes: verify the logical outcome is bad at the contract boundary and reconcile the server's 200.
3. Overload 503s, customer-quota 429s, and client cancels: verify each maps to the contractual treatment, with counts by reason code.
4. Transparent retry success: verify the logical request counts once, attempts and cost count twice, and error-rate SLIs show the attempt effect.
5. Quality-gate failure on a 200 response: verify goodput and quality SLIs treat it as bad, and check whether the SLA does too.
6. Calendar-month boundary and a one-hour outage: verify burn rate and credit calculation match a hand calculation.

## N+1 availability and the cost of nines

**Model.** Let a unit (replica or node) be "up" with probability `A` over the measurement window, and assume failures are independent and failover is immediate. To carry peak load you need `N` units and provision `N + R`; the service is available if at most `R` units are down:

`A_system(R) = Σ_{k=0}^{R} C(N+R, k) × (1 − A)^k × A^{N+R−k}`

With no spare (`R = 0`), `A_system = A^N`. Cost multiplier versus the `N`-unit baseline is `(N + R) / N`, assuming all units are provisioned; whether the spare is idle or active-active changes latency and utilization, not the provisioned capacity cost. (A cold standby may be cheaper if it can be powered down, but failover time then adds downtime and misses the model.)

**Worked example (illustrative).** `N = 4` nodes needed at peak; each node has `A = 0.99` (1% of the time unavailable for serving, e.g., repair, reboot, load failure — an assumption to replace with observed data). Node cost is an assumed `$20/hour` = `$175,200/year` (`8 × $2.50 per GPU-hour`). "Annual down" is `8,760 × (1 − A_system)`.

| Spares `R` | Units | Provisioned cost index | Annual cost | Modeled availability | Annual down | Monthly down (average) |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 4 | 100% | $700,800 | 96.06% | ≈ 345 h | ≈ 28.8 h |
| 1 (N+1) | 5 | 125% | $876,000 | **99.90%** | ≈ 8.6 h | ≈ 43 min |
| 2 (N+2) | 6 | 150% | $1,051,200 | **99.998%** | ≈ 10 min | ≈ 0.84 min |
| 3 | 7 | 175% | $1,226,400 | ≈ 99.99997% | ≈ 11 s | ≈ 1 s |

*Arithmetic check for N+1:* `0.99^5 + 5 × 0.01 × 0.99^4 = 0.95099 + 0.04803 = 0.99902` → 99.90%. For N+2: `0.99^6 + 6 × 0.01 × 0.99^5 + 15 × 0.0001 × 0.99^4 = 0.94148 + 0.05706 + 0.00144 = 0.99998` → 99.998%. Moving from 4 to 5 units (+25% cost) turns 96.06% into 99.90%; the next spare (+$175,200/year) adds about two nines, to 99.998%; the third buys 99.99997%. Each extra nine is a capacity purchase, not a config flag.

**Buy availability from the unit, not only from spares.** If better health checks, fast repair, blue-green warm-standby, and disciplined rollouts raise per-unit availability from 0.99 to 0.999, the same four-node pool moves from 96.06% to 99.60%, and N+1 reaches about 99.999% (5 units, ≈ 5 minutes/year) — better than the 0.99-unit pool with N+2 (6 units, ≈ 10 minutes/year) at lower cost. Unit availability is often the cheapest lever, but it competes with engineering time and depends on mean time to repair and how quickly a bad replica is detected and ejected. Report both.

**Availability is not latency.** The N+1 table counts capacity present, not SLO-compliant goodput. With `N = 4` active nodes planned at 60% of effective compute at peak, an idle standby as the fifth unit means that after one active node fails, the three survivors carry `5.6 / (3 × 2.37) = 79%` of effective compute — above the 60% planning target, so p95 latency rises even though requests still finish. An **active-active** fifth node spreads peak load at about 47% per node, and after one failure the remaining four run at about 59%, inside the target. The two designs have the same provisioned availability number and very different latency under failure; see [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) for the sizing example. N+1 "availability" is only as good as the failover time and the headroom that absorbs the failed unit's work.

**Correlated failures break the independence assumption.** The formula assumes one unit fails at a time. A bad model or engine rollout can take out every replica; a rack power or network event can take out several; shared storage, control plane, or a region outage can defeat N+1 entirely. Mitigations are failure-domain spreading, canaries and rollback, pre-warmed standbys, cross-pool or cross-region reserve, and rehearsed failover — not more copies of the same broken bundle. Maintenance also consumes a spare: an N+1 pool with one node drained is effectively unprotected; plan maintenance windows with N+2 or a temporary capacity dip and state it. The formula's `A = 0.99` may also be too optimistic if availability depends on cold-start and cache-warm time; a cold standby that takes 8 minutes to load weights is not "up" when it is needed.

**Reliability unit economics.** At the illustrative `$500,000/month` premium revenue, one extra node is `$14,600/month` (2.9% of revenue). A single month at 99.75% triggers a `$50,000` credit under the example schedule; the spare pays for itself if it prevents one such month every few months, before counting churn. But N+2 at `$29,200/month` must be justified by a stricter contract (for example 99.99%) or by churn and regulatory exposure, not by "more nines are better". The cost of reliability should appear explicitly in unit economics: allocated cost per good request should include spare capacity, failure waste, and credits — otherwise the service looks cheaper than it is and reliability work is always the first cut. "Headroom is insurance, not free" ([Cluster & Fleet Engineering](ai-inference-cluster-fleet.md)).

## Baselines, metrics, and failure analysis

**Baseline first.** Before changing SLOs or adding capacity, reconstruct last month's outcome ledger from raw telemetry (or a sampled audit if the ledger is incomplete), compute each SLI by hand, and compare with dashboards and any customer-reported numbers. A backfilled ledger with reason codes is the artifact that makes the rest of the chapter checkable.

| Metric | What it tells you | Segment by |
|---|---|---|
| Good-request fraction and bad-event counts by class | Where the budget goes | SLI, route, tier, tenant, model version |
| Burn rate by long/short window; budget remaining | Whether to page and whether releases should pause | SLI, service, tier |
| Availability vs latency vs quality budget | Which failure mode is actually hurting | SLI; e.g., overload vs slow success vs bad output |
| Goodput vs raw throughput vs offered load | How much capacity produces useful work | Route, tier, pool |
| Shed/reject rate, queue age, timeout rate, retry attempts, abandonment | Overload and client behavior | Tier, route, client |
| Contractual vs internal measurement; credits accrued | SLA exposure and reconciliation gap | SLI, contract period |
| Spare capacity cost and utilization; failure-domain availability | Cost of nines and whether the spare is real | Pool, region |
| Alert precision/recall/reset time | Whether burn-rate alerts are usable | SLO |

**Uncertainty.** Low-volume routes have noisy rates; a single failure can dominate a small denominator. Quality SLIs are sampled and need intervals; do not claim a target is met from a handful of judgments. Tail-latency SLIs (p95/p99) need enough events per window and per slice to be stable. Client clocks and device/network mixtures add variance; align clocks with server timestamps and report the measurement boundary. When a contract and an internal dashboard disagree, the disagreement is a finding, not a rounding error.

**Failure analysis.**

| Symptom | Likely cause | First check |
|---|---|---|
| Internal 99.91%, contract 99.75%, credits owed | Exclusions/denominator differ; server vs edge boundary | Reconcile ledger; inspect reason-code mapping and 503/timeout handling |
| Burn alert never fires during a real outage | Denominator excludes the failing class; low traffic; window too long | Test alert rules with synthetic failures; verify bad-event counters |
| Page storm during one incident | Correlated SLIs each alert; short-window churn | Group by service/composite SLI; add suppression; check alert reset |
| Budget exhausted, releases continue | No error-budget policy or no owner; exceptions unlogged | Enforce policy, record exceptions, review incident cause >20% budget |
| Availability fine, users angry | 200 responses with slow or wrong output; quality excluded | Good-request SLI, latency/quality slices, abandonment and support signals |
| Spare doesn't help during failure | Cold standby, failover time, no headroom, spare under maintenance | Failover drill timing; per-unit load after failure; maintenance plan |
| Outage despite N+1 | Correlated rollout/rack/network failure; independence assumption false | Canary/rollback, failure-domain spread, cross-pool reserve |
| Credits exceed spare budget forecast | SLA schedule/expected outage frequency mis-modeled; credits plus churn | Expected-value model; contract review; capacity plan |

## Security, privacy, reliability, and cost tradeoffs

| Dimension | Surface | Controls and tradeoffs |
|---|---|---|
| Evidence and privacy | Outcome ledger with tenant, route, timings, status; potentially prompt/output references | Minimal PII; IDs and reason codes only by default; redact; access-controlled, tamper-evident retention; sample audit; customer-facing reports allowlisted |
| Measurement integrity | Status-code games, silently excluded classes, retries hiding failures, server-completion after client timeout, sampling bias in quality gates | Single contract-boundary ledger; reason codes; reconciliation; independent audit sample; test rules with synthetic failures; publish exclusions and their caps |
| Overload and abuse | 429/503 classification, quota abuse, denial-of-service traffic consuming capacity and budget | Distinct customer-quota vs our-capacity reason codes; rate limits and abuse exclusion policy; don't let unverifiable "client cancel" erase failures; incident review for abnormal bad-event spikes |
| Reliability | Independence assumption, correlated releases, maintenance, cold starts, failover, cross-region | Failure domains, canary/rollback, warm standbys, N+2 for strict SLOs, drills, cross-pool reserve; report actual repair and failover times |
| Contract and fairness | SLA credits, tier degradation, exceptions, free vs paid treatment, transparency | Pre-agreed overload/degrade policy per tier; credits schedule sized to expected cost; customer communication; don't sell a latency/quality guarantee you do not measure; legal review of wording |
| Cost | Spare capacity, overprovisioning, credits, churn, engineering time, reliability work vs feature velocity | Explicit cost of nines; include spare and failure waste in cost per good request; expected-value comparison of spare vs credits vs degrade; release policy tied to budgets |

## Changed-constraint exercises and one negative result

Answer each as a diff to your design, naming the first metric that moves and the first decision owner:

1. **Premium SLA tightens from 99.9% to 99.95%.** The 30-day budget halves from 43.2 to 21.6 minutes; N+1 at 99.90% no longer meets the target. You need better unit availability, N+2, active-active headroom, or a narrower contract scope; the cost-of-nines conversation is now mandatory.
2. **Client timeout drops from 30 s to 8 s.** More requests become client-observed timeouts; availability bad rate rises and retry attempts may rise; re-tune admission and output caps, and reconcile server completions after timeout. Latency budget burns faster even if the server is healthy.
3. **Traffic doubles while capacity is fixed.** Overload policy activates; decide which tier sheds, whether to degrade, and what the contract counts as a failure. Goodput at SLO cannot exceed capacity; queue-everything turns latency misses into timeouts and retry amplification.
4. **The free tier is removed and only premium remains.** The denominator shrinks by the removed tier; SLA exposure per unit of traffic rises; spare and overload arithmetic change; old aggregate availability numbers are not comparable across the change.
5. **Retries are enabled at the gateway.** Attempt-level load rises by `1 + p`; logical availability may improve while capacity and cost worsen; an attempt-level error SLI and retry budget are needed. Retry amplification can turn a slowdown into an outage.
6. **A quality gate is added to the good-request definition.** Quality gets a budget and an owner; sampled evidence may take time to mature; release decisions must account for quality burn, and the customer report must say whether the SLA covers quality.
7. **One region or shared storage fails.** Independence is violated; N+1 in-region does not help; cross-region failover and data staleness become the constraints. Recompute availability by failure domain and rehearse the failover.
8. **The contract starts counting 503 overload rejections as failures.** The internal "capacity protection" exclusion disappears; overload windows now buy credits; re-price spare capacity and degrade routes against expected overload frequency.

**Negative result (illustrative, not a measured study).** A team adds one idle N+1 spare to a four-node pool. Modeled availability rises from 96.06% to 99.90%, so the availability dashboard looks compliant. But the four active nodes were planned at 59% of effective compute at peak; when one fails, the three survivors carry 79% — above the 60% planning target — so p95 TPOT misses and the latency budget burns even though requests complete. If the spare had been active-active and sharing load before the failure, five nodes would run at about 47% each and four survivors at about 59%, keeping the latency target. The lesson is not "N+1 is bad"; it is that **availability and SLO-compliant goodput are different quantities**. Count capacity present, failover time, and post-failure load in the same plan, and state in the contract/report whether the availability number assumes instant failover with SLO-preserving capacity.

## Spoken answer, follow-ups, and red flags

**60–90 second spoken answer.** "I separate three instruments: SLIs are ratios of good to eligible events at a stated boundary, SLOs set targets, windows, scope, exclusions, and error budgets, and SLAs are the external contract with remedies. I build one mutually exclusive outcome ledger at the contract boundary: good, slow success, timeout, server error, overload rejection, customer quota rejection, invalid input, verified cancellation, and quality failure — with reason codes, because a 429 or a timeout can be classified several ways. A timeout is a bad user outcome even if the server finishes later; transparent retries count once logically but as extra attempts; quality has its own denominator and cadence. From the ledger I compute budget remaining, burn rate, and multi-window alerts: for 99.9% over 30 days the budget is 43.2 minutes; page at 14.4× over 1h and 5m (2% budget), 6× over 6h and 30m (5%), ticket at 1× over 3d and 6h (10%). Under overload I decide who sheds or degrades by tier, because queueing everyone turns latency into timeouts and retry storms, while shedding early may count against an availability SLA; the contract decides. I reconcile internal goodput with contractual measurement and test the denominator with synthetic failures. For N+1 I model availability as at most one unit down, price the spare, and check that post-failure capacity still meets the latency target — availability without headroom is not goodput."

**Likely follow-ups.**

- *Why not just use one "availability" number?* It hides slow successes, wrong outputs, and retries. Use one composite good-request SLI for product health plus diagnostic SLIs for availability, latency, and quality, and map them to the contract.
- *How do you set the SLO vs the SLA?* Start from what the business promises externally, account for boundary/exclusion/latency/quality gaps, then set internal targets stricter than the contract so normal variance does not trigger credits. Test the mapping with last month's ledger.
- *Is a 503 overload rejection an error?* For the customer, yes: they did not get served. For the contract, only if the contract says so; if it excludes capacity protection, that clause must be explicit, bounded, and reported. Do not relabel internally.
- *How do you handle a single tenant's outage inside a healthy fleet?* Per-tenant SLIs with minimum volumes and separate budgets; fleet pages should not fire for one small tenant, but the tenant's contract may still require a report or credit. Track both.
- *Why multi-window burn rates instead of a fixed error-rate alert?* They tie alerting to budget consumption, give good recall with better precision, and the short window gives fast reset. A raw error-rate alert fires on harmless blips and can miss sustained low burns.
- *What does N+1 really buy?* Capacity presence under one independent failure if failover is fast and the survivors can carry the load within SLO; it does not buy latency headroom, correlated-failure tolerance, or maintenance protection. Price N+2 and better unit availability against credits and churn.
- *How do credits fit into the reliability budget?* Credits are a symptom and a cash cost, not the whole cost; include churn, support load, and engineering time. Size spares/degrade routes with expected outage frequency, and negotiate credits with legal/finance using the same ledger.
- *How do you keep this from becoming SLO theater?* Make the ledger authoritative and audited, test the rules with synthetic failures, publish exclusions, tie budget exhaustion to a real release policy, and review the assumptions (unit availability, failover time, overload frequency) quarterly.

**Red flags:** Optimizing a single availability number while latency and quality burn; excluding overload 429/503 or client timeouts internally while the contract counts them; server-side SLI without client/edge reconciliation; reporting post-retry or post-fallback success as first-pass validity; paging on one failed request in a low-traffic tier; error-budget policy that exists on paper but has no exceptions or owner; promising 99.99% with N+1 and no failover drill; assuming independence across a shared rollout or rack; ignoring spare cost in unit economics; treating SLA credits as the only cost of downtime.

## Primary references

SLO/SLA terminology, burn-rate parameters, low-traffic guidance, overload handling, and error-budget policy are from the Google SRE primary sources below; inference-specific denominators, numbers, tier examples, and N+1 arithmetic are illustrative and must be adapted to the actual contract, telemetry, and hardware. Vendor SLA terms and cloud prices change; inspect the current contract and invoices rather than relying on any quoted schedule.

1. **Google SRE Book, "Embracing Risk"** — error budgets, risk tolerance, and balancing reliability against feature velocity. <https://sre.google/sre-book/embracing-risk/>
2. **Google SRE Book, "Service Level Objectives"** — SLIs, SLOs, SLAs, windows, and good/valid event ratios. <https://sre.google/sre-book/service-level-objectives/>
3. **Google SRE Book, "Handling Overload"** — criticality-aware shedding, fail-fast, and retry amplification. <https://sre.google/sre-book/handling-overload/>
4. **Google SRE Workbook, "Implementing SLOs"** — choosing SLIs, setting targets, and SLO documentation. <https://sre.google/workbook/implementing-slos/>
5. **Google SRE Workbook, Chapter 5, "Alerting on SLOs"** — burn-rate arithmetic and the multiwindow, multi-burn-rate page/ticket parameters (14.4×/1h+5m, 6×/6h+30m, 1×/3d+6h), plus low-traffic caveats. <https://sre.google/workbook/alerting-on-slos/>
6. **Google SRE Workbook, Chapter 17, "Identifying and Recovering from Overload"** — managing load and overload response. <https://sre.google/workbook/overload/>
7. **Google SRE Workbook, Appendix B, "Example Error Budget Policy"** — release freeze, incident/postmortem triggers, and exceptions as a model policy. <https://sre.google/workbook/error-budget-policy/>
8. **Google SRE Workbook, Chapter 16, "Canarying Releases"** — representative canaries and release risk, relevant to model/prompt/schema rollouts. <https://sre.google/workbook/canarying-releases/>
9. **Internal companions:** [Production System Design & Incidents](ai-inference-system-design.md), [Inference Gateways & Streaming](ai-inference-gateway-serving.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md), [Napkin Math](ai-inference-napkin-math.md), [Inference Optimization Playbook](ai-inference-optimization.md), [Observability & Profiling](ai-inference-observability-profiling.md), [MLOps for ML and LLM Systems](ai-mlops.md), and [Constrained & Structured Decoding](ai-constrained-structured-decoding.md) for quality/validity SLI design.
