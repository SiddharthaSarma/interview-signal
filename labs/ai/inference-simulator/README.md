# LP-06 — Inference measurement and scheduling simulator

## Purpose

**SIMULATED / SYNTHETIC:** every number this lab prints comes from fixed-seed synthetic workloads and an illustrative service-time model on a simulated millisecond clock. It is **not measured hardware evidence**, not a load test, and must not be quoted as production throughput or latency. The point is to make scheduling/measurement assumptions explicit and checkable before spending GPU time.

Executable companion for LP-06 (`docs/ai-reference-content-review.md`) and for the scenario designs in AP-25 [Unknown-Output Scheduling](../../../content/ai-unknown-output-scheduling.md) and AP-26 [Quality-Aware Cascades](../../../content/ai-quality-cascades.md). Those chapters defer scenario names, flags, fixtures, and commands to this README; treat their designs as questions to test and this file as the source of truth for what is runnable.

## Target role / level

Inference/platform, ML systems, or applied-scientist candidates (mid-to-senior) who must reason about KV budgets, unknown output lengths, continuous batching, fan-out, fair queueing, and timeout-inclusive goodput.

## Prerequisites

Case 1 in [Inference System Design](../../../content/ai-inference-system-design.md) (mean prompt 1,340, mean output 405, mean held 1,542.5 tokens, 320 KiB/token aggregate, 35 GB KV per GPU at TP=4), TTFT/TPOT/ITL/goodput vocabulary, and enough JavaScript to read an event loop. **Requirements:** Node v22.22.1 built-ins only (`node:test`, `node:assert`, ESM `.mjs`); no installs, network, GPU, hosted model, or wall-clock assertions.

## Time budget

15 min to run and read the tables; 45-75 min to answer the rubric questions and probe a scenario with `--seed` and `--json`. The RNG is seeded mulberry32; the clock is simulated ms (floats rounded to 3 decimals in output).

## Run commands

```bash
node labs/ai/inference-simulator/run.mjs --scenario all        # S1-S4 tables + summary
node labs/ai/inference-simulator/run.mjs --scenario S1         # reservation policies
node labs/ai/inference-simulator/run.mjs --scenario S2         # best-of-N fan-out
node labs/ai/inference-simulator/run.mjs --scenario S3         # fairness / deadlines / shed
node labs/ai/inference-simulator/run.mjs --scenario S4         # Case-1-style summary
node labs/ai/inference-simulator/run.mjs --scenario basic      # hand-checkable golden trace
node labs/ai/inference-simulator/run.mjs --scenario all --json # full JSON result
node labs/ai/inference-simulator/run.mjs --scenario S1 --seed 7 # repeat trial (seed offset)
node --test labs/ai/inference-simulator/tests/*.test.mjs       # 27 deterministic tests
```

Flags: `--scenario <all|S1|S2|S3|S4|basic>` (default `all`), `--json` (JSON only, no banner), `--seed <n>` (default 0; offsets trace seeds, does not change scenario config), `--help`.

## Files

| Path | Purpose |
|---|---|
| `src/rng.mjs` | seeded mulberry32 PRNG, exponential arrivals, Pareto branch lengths |
| `src/workload.mjs` | Case-1 85/10/5 and 65/10/25 mixes, bursty arrivals, fan-out/mixed workloads, prefix-cache keys |
| `src/simulator.mjs` | discrete-event engine: chunked prefill, continuous batching, fan-out, prefix cache, reservations, preemption, deadlines, fairness, early exit |
| `src/metrics.mjs` | nearest-rank TTFT/ITL/total percentiles, goodput, KV high-water/time-avg, reservation coverage/waste, preemption, fairness, cost; golden digest |
| `src/scenarios.mjs` | S1-S4 configs, policies/variants, `runAllScenarios`, model-assumption metadata |
| `run.mjs` | CLI tables / JSON / basic trace |
| `fixtures/golden/basic-trace.json` | hand-checkable two-request trace with expected timings/KV |
| `fixtures/golden/expected-digest.json` | exact golden digest for all 22 scenario variants |
| `tests/*.test.mjs` | basic trace, workloads/anchors, hand-checked simulator cases, percentiles, scenario invariants + golden digest + CLI |

## Model assumptions and units (see `MODEL_ASSUMPTIONS` in `src/scenarios.mjs`)

- **Engine step:** `stepMs = 4 + 0.06 x decodingBranches + (1000 / prefillTokensPerSec) x prefillTokensPlanned`; prefill budget is fixed at 8,040 token/s (`= 6 req/s x 1,340`). Chunked prefill is FIFO, up to 128 tokens/step, so a 6,000-token prompt needs ~47 steps and blocks later prefills. Branches decoding at step start emit one token; branches whose prefill finishes in this step emit their first token in the same step. ITL is bimodal: ~4.6-5.4 ms on decode-only steps, ~20-21 ms on prefill-carrying steps.
- **KV units:** 320 KiB/token aggregate (4 x 80 KiB/GPU at TP=4); GB are decimal GB, per-GPU figures divide aggregate by 4. Case 1's full replica pool is 427,246 tokens (140 GB aggregate). Scenario pools are **reduced illustrative slices, not Case 1:** S1 34,000 tokens (11.14 GB aggregate, 2.79 GB/GPU-equiv, ~8% of the 35 GB per-GPU budget); S2 120,000 (39.3 GB, 9.8 GB/GPU, ~28%); S3 8,000 (2.62 GB, 0.66 GB/GPU, ~1.9%); S4 48,000 (15.7 GB, 3.9 GB/GPU, ~11%).
- **KV accounting:** prompt KV appears as prefill progresses; output KV grows one token at a time; completed/rejected branches release KV at the step boundary. `kv.highWaterTokens` is the peak including transient token growth before completions release KV; transient over-pool is reported as `kv.overflowEvents` / `overflowMaxTokens`, not hidden. `kv.timeAvgTokens` integrates step-boundary occupancy.
- **Reservations:** P0 oracle reserves true output; P1 mean 405/branch; P2 p95 1,000/branch; P3 cap 2,000/branch. The model caps outputs at 2,000 (truncation fails goodput); all scenario outputs are <= 1,000, so the cap shows up as P3's reservation cost. P4 incremental reserves a 64-token/branch floor; P5 quantile-incremental reserves an **under-calibrated 800-token p90 estimate** (true p90 in Case 1 is 1,000), grows to the 2,000 cap, and preempts at the watermark. Static policies (P0-P3) reserve up front and admission checks outstanding reservations between requests (prompt KV excluding cached prefix, plus output per branch). P4/P5 admit only while actual KV + prompt KV + their per-branch floor (P4 64, P5 800) + new cached-prefix KV stays under `highWatermark` (0.88); they preempt at the watermark down to `lowWatermark` (0.72). Any policy preempts on hard pool overflow; preemption loses progress, re-queues the request, and is counted as recompute. `reservation.coverage`/`underReserved*` compare initial reservation to each request's peak actual KV — for incremental policies the reservation is only a floor, so high under-reserved counts are expected.
- **Fan-out / selection:** a logical request owns n branches. Shared-prefix prefill is one prompt pass and one prompt-KV copy plus per-branch output KV; independent prefill/KV are per branch (branch prompts are prefilled FIFO within the shared budget). Wait-all retains every branch until the slowest finishes, then selects (+`verifierMs=40`). Early exit verifies each finished branch: accept a good branch with `selectorAccuracy=0.9`, accept a bad branch with `falseAcceptRate=0.02`; a false accept is a quality failure and never goodput; rejected branches are freed. Branch lengths, candidate quality, and verifier draws are pre-drawn, so policies compared on one workload are paired and deterministic.
- **Deadlines / goodput:** goodput counts logical requests that are `completed`, `success`, have committed TTFT <= TTFT target, and finish <= total deadline. Timeout/shed/capacity-rejected and truncated requests are never goodput; rejected/shed requests are never counted as goodput. `goodput = succeededRequests / offeredRequests`; `goodputPerSec` divides by simulated run seconds. Percentiles are nearest-rank (as in Case 1) over **completed** requests only (timed-out/shed excluded); see `ttftMs.scope`.
- **Lab-assumed deadlines** (not Case-1 SLOs): S1/S4 chat 8,000 ms, long-context/long-output 16,000 ms, TTFT 2,000 ms (derived from Case 1's ~8 s average target and 2 s TTFT p95); S2 18,000 ms / 2,500 ms; S3 single 6,000 ms, best-of-8 12,000 ms, TTFT 2,000 ms.
- **Excluded:** real kernel/network/CPU timing, attention FLOPs, cache contention/eviction, retries, speculative decoding, beams/tree dedupe, real tokenizer/verifier, per-GPU scheduling. Simulated step/ITL values are hypotheses to validate with `labs/ai/inference-load-test/` and a real trace. Use `--seed` repeats and invariants; one point estimate is not a result.

## Scenarios, policies, and flags

- **S1 — reservation under heavy-tailed arrivals.** Case-1 85/10/5 base mix (seed 101, 81 requests) and AP-25's hypothetical 65/10/25 stress variant (seed 111, 62 requests; mean prompt 1,420, output 545, held 1,692.5); 2.5 req/s with a 2x burst over 10-13 s; pool 34,000; fixed prefill budget. Variants `base|stress / P0-oracle, P1-mean, P2-p95, P3-cap, P4-incremental, P5-quantile-incremental`.
- **S2 — best-of-N (n in {1,4,8,16}; 2,000-token prompt; 8 logical requests; 1.5 req/s; branch lengths Pareto(80, alpha=2) clamped 8-1,000; goodProb 0.9; pool 120,000).** Variants `independent-wait-all`, `independent-early-exit`, `shared-wait-all`, `shared-early-exit`.
- **S3 — mixed fan-out / fairness / deadlines (80% single, 20% best-of-8; tenants A weight 2, B weight 1; every 5th A/B arrival pair is a fan-out pair; 10 req/s with a 2.5x burst over 4-8 s; pool 8,000; mean reservation; branch lengths Pareto(50, alpha=2) clamped 8-500; each tenant has a 256-token cached prefix `sys-A`/`sys-B`).** Variants: `request-count` (FCFS, fan-out counts as one unit), `branch-weighted` (flow = tenant x class virtual finish tag, cost n/weight; WFQ), `branch-weighted-shed-early` (reject a waiting request once `wait + estimated min service > deadline`), `edf` (earliest total deadline, ignores weights), `request-count-first-branch` (FCFS with `fanoutReservation: first-branch`: admission reserves prompt KV excluding the cached prefix + one branch's mean output, not all n).
- **S4 — Case-1-style steady state.** 85/10/5 mix, 4 req/s with a 2x burst over 9-11 s, pool 48,000, P5, all requests carry one of three 256-token cached system prefixes (`sys-a/b/c`), candidate quality disabled (`goodProb=1`, `selectorAccuracy=1`) so goodput isolates scheduling/timeouts. One variant: `steady-state-P5-quantile-incremental`.
- **basic — hand-checkable trace** (`fixtures/golden/basic-trace.json`, two requests, 3 outputs). Step 1 at 0->110 ms (10 base + 100 prefill) gives `a` its first token; `b` arrives at 50, is admitted then, and joins the next step; step 2 at 110->170 ms (10 + 50 prefill) gives `a` its second token and `b` its only token. `a`: TTFT 110, total 170; `b`: TTFT 170-50=120, total 120; prefill 150, decode 3; transient KV 100+2 + 50+1 = 153; time-avg = 101 x 60 / 170 = 35.647. See `tests/basic-trace.test.mjs` and `tests/simulator.test.mjs` for hand-checked shared/independent, early-exit/wait-all, false-accept, deadline, preemption, and cache cases.

## Expected results (SIMULATED; exact values pinned in `fixtures/golden/expected-digest.json`)

S1 table from `--scenario all` (pool 34,000):

| variant | goodput | succ/off | TTFT p50/95/99 ms | ITL p50/95 ms | KV hi tok (%pool) | preempt n/reqs | under-reserved |
|---|---:|---|---|---|---|---|---:|
| base/P0-oracle | 0.9753 | 79/81 | 248/1,094/3,247 | 4.8/20.8 | 30,360 (89.3%) | 0/0 | 0 |
| base/P1-mean | 0.9877 | 80/81 | 274/1,214/2,498 | 4.8/20.8 | 33,558 (98.7%) | 0/0 | 7 |
| base/P2-p95 | 0.8889 | 72/81 | 786/2,340/4,176 | 4.6/20.6 | 27,853 (81.9%) | 0/0 | 0 |
| base/P3-cap | 0.8765 | 71/81 | 538/2,551/8,788 | 4.6/20.5 | 22,809 (67.1%) | 0/0 | 0 |
| base/P4-incremental | 0.9259 | 75/81 | 315/1,830/3,231 | 5.3/20.9 | 30,031 (88.3%) | 8/4 | 81 |
| base/P5-quantile-incremental | 0.9506 | 77/81 | 274/1,354/3,710 | 5.0/20.8 | 30,023 (88.3%) | 3/3 | 7 |
| stress/P0-oracle | 0.8548 | 53/62 | 1,006/5,985/6,409 | 4.8/20.6 | 30,568 (89.9%) | 0/0 | 0 |
| stress/P1-mean | 0.7903 | 49/62 | 1,149/4,631/7,151 | 4.8/20.7 | 34,003 (100.0%) | 1/1 | 19 |
| stress/P2-p95 | 0.6452 | 40/62 | 1,428/5,888/6,581 | 4.8/20.6 | 28,730 (84.5%) | 0/0 | 0 |
| stress/P3-cap | 0.4194 | 26/62 | 2,543/6,099/6,191 | 4.5/20.4 | 22,262 (65.5%) | 0/0 | 0 |
| stress/P4-incremental | 0.5968 | 37/62 | 1,107/3,000/4,856 | 20.5/21.3 | 30,064 (88.4%) | 22/14 | 62 |
| stress/P5-quantile-incremental | 0.8710 | 54/62 | 943/2,438/3,893 | 5.2/21.3 | 30,017 (88.3%) | 6/3 | 16 |

**S1 findings:** P1 mean is cheap and fast in base (7/81 requests exceed their reservation) but in the 65/10/25 stress mix 19/62 under-run it, KV high-water reaches 100.0% (+3 tokens transient overflow), and preemption starts. P2/P3 reserve more, raise TTFT, and cut goodput (stress 0.645 / 0.419). P4 keeps KV at its 88% watermark and pays for recompute: base 0.926 vs oracle 0.975 (8 preemptions), stress 0.597 with 22 preemptions/20 timeouts and ITL p50 20.5 ms. P5 lands between P4 and P2 on preemptions (6) yet wins stress goodput (0.871). Base goodput gaps are small — capacity, not the estimator, binds there; the 1-request mean-vs-oracle gap is not a real win. **The base/stress split is the lesson: report a null and go find the binding resource.**

**S2 (pool 120,000):** independent-wait-all goodput 0.375 (3/8), prefill 116,000, KV 67,964 (56.6%), eng-s/succ 6.7, total p50/p95 11,169/14,811 ms; independent-early-exit 0.375 (3/8), prefill 78,480, KV 24,986 (20.8%), eng-s/succ 4.2, total 4,684/11,416 ms, 8 exits; shared-wait-all 0.875 (7/8), prefill 16,000, KV 16,129 (13.4%), eng-s/succ 0.9, total 2,437/3,111 ms; shared-early-exit 1.000 (8/8), prefill 16,000, KV 14,474 (12.1%), eng-s/succ 0.6, total 1,640/2,981 ms, 8 exits. TTFT p95: 8,264 ms independent vs 567 ms shared. No false accepts on this seed (that path is unit-tested). **Shared prefix cuts prefill 7.25x and KV high-water, not per-branch decode; independent fans are limited by n x prefill/TTFT; early exit helps latency/cost, not prefill.**

**S3 (pool 8,000):** request-count goodput 0.2286 (40/175), timeouts 21, decode share A 52%/B 48%, max wait single/fan-out 3,415/11,775 ms, KV 4,684 (59%), 0 preemptions, 1 under-reserved; branch-weighted 0.4286 (75/175), timeouts 35 (11 before admission, all fan-out), share A 72%/B 28%, waits 5,942/12,012 ms, KV 3,991 (50%), 2 under-reserved; branch-weighted-shed-early 0.4400 (77/175), 0 timeouts, 30 sheds, share A 73%/B 27%, waits 4,346/10,147 ms, eng-s/succ 0.292; edf 0.6057 (106/175), timeouts 21, share A 53%/B 47%, waits 2,126/11,775 ms, fan-out goodput 0.088; request-count-first-branch 0.4114 (72/175), timeouts 1, KV 8,037 (100.5%, 10 transient overflow events, max 37 tokens), 10 preemption events on 7 requests, 35 under-reserved, fan-out goodput 0.382 vs 0.147 for request-count. **Request-count lets fan-out bursts crowd singles; branch-weighted honors 2:1 tenant weight while protecting singles but starves some fan-out past the 12 s deadline at this overloaded burst (starvation is measured, not assumed away); EDF maximizes overall goodput by starving fan-out and ignoring weights; shed-early trades deadline timeouts for early rejects and cuts waste; first-branch overcommits KV to raise fan-out goodput.**

**S4 summary:** goodput **0.9524** (100/105; 2.955/s); 4 timeouts + 1 TTFT-SLO miss; TTFT committed p50/p95/p99 **335.2 / 1,417.2 / 1,659.3 ms**; ITL per branch **5.4 / 21.2 / 21.3 ms**; total latency p50/p95 4,148.5 / 11,795.7 ms; KV high-water **42,348 tokens = 13.88 GB aggregate = 3.47 GB/GPU-equiv (88.2% of 48,000)**; time-avg 31,748.6; cache 768; P5 avg reserved 1,873.5, 17 over initial reservation, waste 43,361; 5 preemption events / 5 requests, recompute estimate 31,847; 142,208 prefill + 45,897 decode tokens in 3,315 steps = 33.695 engine-s (0.3369 engine-s/success, 1,881.1 tokens/success, 352.089 GB-s); goodput by class chat 1.0, long-context 0.5 (4 timeouts), long-output 1.0.

## Rubric (100 points; simulated evidence is expected, not an excuse for vagueness)

- **Run + explain the model (20):** runs tests/CLI; states what the engine step, KV accounting, reservation check, and timeout-inclusive goodput count are.
- **S1 reservation reasoning (25):** why mean is cheap but under-reserves the 1,000-token tail; why p95/cap raise TTFT and cut goodput; why P4's preemption is not free; why a near-null base gap means capacity binds.
- **S2 fan-out reasoning (20):** shared prefix cuts prefill 7.25x and KV, not decode; wait-all = max-of-n; early exit lowers latency/cost but risks false accepts/discarding good candidates; independent is prefill/TTFT-bound.
- **S3 fairness/deadline reasoning (20):** request-count lets fan-out bursts crowd singles; branch-weighted honors 2:1 weight at the cost of fan-out deadline misses; EDF maximizes overall goodput while starving fan-out; shed-early cuts waste; first-branch overcommits KV.
- **Evidence honesty + limitations (10):** labels everything simulated; names reduced pools/rates, omitted kernels/cache/retries, selector assumptions, small S2 sample; proposes load-test/trace validation and repeat seeds.
- **Tests/golden trace (5):** can defend the hand-derived basic trace and the invariant tests.

## Required evidence

1. `node --test labs/ai/inference-simulator/tests/*.test.mjs` passes (27 tests) and `node labs/ai/inference-simulator/run.mjs --scenario all` matches the tables above; `fixtures/golden/expected-digest.json` is the exact regression contract.
2. A short written analysis: which resource binds in S1 base vs stress; which reservation policy you would ship and what you would alert on; wait-all vs early exit for best-of-N at a total-latency deadline; what branch-weighted fairness did to singles and fan-out; whether first-branch reservation is acceptable; which claims are simulated vs measured (all are simulated); the next load-test/trace experiment.
3. One `--seed` repeat and a note on what moved (seed offsets change the synthetic trace; exact values then differ, invariants should hold; golden pins seed 0 only).

## Residual limitations and assumptions

- One illustrative single-replica engine; no per-GPU layout, TP/SP mechanics, kernel or network timing, no CPU/tokenizer/verifier cost beyond `verifierMs=40`.
- Reduced, hand-chosen pools and rates (`2.5/4/10 req/s`, S2 `1.5 req/s`) instead of Case 1's 13.2 req/s and 427,246-token replica; S2 has 8 logical requests and S1/S3 have 62-175 synthetic requests, so p95/p99 tails are coarse and seed-sensitive.
- Chunked prefill is FIFO (one 128-token chunk per step) with a fixed 8,040 token/s budget; a real scheduler interleaves differently and prefill/decode costs are not additive like this.
- Prefix caching is simplified: cached prefixes stay resident for the run (no eviction/TTL); hit/miss is decided at admission (no in-flight sharing); cache KV is charged once per key; keys include tenant in S3 but S2 only shares within a request.
- Candidate quality/verifier is a toy model (`goodProb=0.9`, `selectorAccuracy=0.9`, `falseAcceptRate=0.02`, false accept = failure); no selector calibration, tree/beam/dedupe, speculative decoding, retries, or truncation-vs-quality tradeoff beyond the cap.
- Preemption is recompute-only (no swap); victims are the largest-KV requests; each request can be preempted at most twice. The recompute-token estimate is work redone at preemption time and is counted in prefill/decode work. Transient KV may exceed the pool by a step's growth before preemption/completion; that is reported as overflow, not clamped silently.
- Fairness uses per-tenant-x-class virtual finish tags with min-tag clamping; no EDF aging, per-request caps, or priority inheritance. `shedEarly` uses a mean-output service estimate.
- All outputs are simulated. Validate any policy change against a real trace/load test (see `labs/ai/inference-load-test/` and `content/ai-inference-observability-profiling.md`) before quoting a number; report paired seeds and intervals, not one run.
