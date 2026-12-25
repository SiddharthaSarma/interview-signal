# Inference Load-Test Lab: Open Loop, Closed Loop, and Offered Arrival Rate

This lab is the executable companion to the [Napkin Math cost calculator](../../../content/ai-inference-napkin-math.md) and the open-loop-versus-closed-loop discussion in [Observability and Profiling](../../../content/ai-inference-observability-profiling.md). It gives you a small, deterministic load generator with a synthetic mixed-token trace so you can see the difference between an **offered arrival rate** and **concurrency**, and between **open-loop** and **closed-loop** load, without needing a GPU or a hosted model.

> **Synthetic, simulated output.** The generator models a toy single FIFO worker, not an inference engine. Its numbers are not a real benchmark, a capacity estimate, or a measurement of any model, engine, or provider. Do not present its output as measured production data. The point is the generator's arrival process and metric boundaries; absolute latencies and request rates follow from the toy parameters in `loadgen.mjs`.

## Purpose

After this lab you should be able to:

- define an open-loop generator's **offered arrival rate** and a closed-loop generator's **concurrency**, and explain why they are not interchangeable;
- explain why a closed-loop run can stay near capacity while an open-loop run offered at the same nominal load builds a queue;
- compute TTFT, TPOT, end-to-end latency, and SLO goodput at a stated measurement boundary, with queueing counted once inside TTFT;
- read the synthetic sample output and reproduce it deterministically;
- state the limitations of a toy generator and what a real benchmark would need instead.

## Target role and level

Useful for candidates and practitioners targeting **inference engineer, ML platform/infrastructure engineer, production AI engineer, or solutions/forward-deployed architect** roles, at mid-level through senior. It is a measurement-methodology exercise, not a kernel or scheduler implementation exercise. It pairs well with interview questions about load-test critique, goodput, coordinated omission, and tail latency.

## Prerequisites

- **Node.js v22.22.1** (the version this lab is written for) with built-in `node:test` and `node:assert`. No installs, no `node_modules`, no network for the deterministic baseline.
- Familiarity with TTFT, TPOT/ITL, end-to-end latency, Little's Law, and goodput from [Life of an LLM Call](../../../content/ai-inference-life-of-a-call.md), [Napkin Math](../../../content/ai-inference-napkin-math.md), and [Observability & Profiling](../../../content/ai-inference-observability-profiling.md).
- A terminal and a way to view/diff JSON. A GPU is optional and out of scope: this lab never calls a model.
- Optional: [Production System Design Case 1](../../../content/ai-inference-system-design.md) shows how the same token distributions feed a capacity model; the authoritative bounded cases are in the chapters, not this toy.

## Time budget

About **45–60 minutes**:

| Step | Time |
|---|---|
| Read this README and the fixture/toy assumptions | 10 min |
| Run the tests and the four sample scenarios | 10 min |
| Hand-check one scenario and compare open versus closed load | 15–20 min |
| Change one input, record the effect, and write the short memo/evidence | 10–15 min |

## Files

| Path | Role |
|---|---|
| `loadgen.mjs` | Deterministic generator, toy worker, metrics, and CLI |
| `fixtures/sample-trace.json` | Synthetic 12-request mixed-token trace with trace-timed arrivals and SLO |
| `sample-suite.mjs` | Runs the four sample scenarios and emits the versioned expected output |
| `expected/sample-output.v1.json` | Versioned synthetic sample output compared by the tests |
| `loadgen.test.mjs` | `node:test` assertions for metric definitions, determinism, sample output, CLI, and invalid inputs |

## Definitions and measurement boundaries

### Open loop versus closed loop

- **Open loop:** the generator fixes the arrival schedule in advance. A new request is sent at its scheduled time regardless of whether earlier requests have completed. If the server slows, arrivals do not slow and a queue can build; queued time appears in client-visible TTFT.
- **Closed loop:** a fixed number of **virtual users** (the concurrency) each send one request, wait for its response, wait for the think time, and only then send the next request. If the server slows, each user's next send moves later, so the achieved request rate is an outcome of concurrency, think time, and latency. The generator never offers a rate above what its users can generate.
- **Hybrid (not implemented here):** fixed open-loop arrivals plus an in-flight cap. The cap protects the server, but the generator must then report `client_queue_time` and end-to-end latency including that client-side wait. A real load test must state whether its latency clock includes it.

### Offered arrival rate versus concurrency

For open loop, `offered arrival rate = scheduled requests ÷ scheduled arrival window`. In this lab, fixed-rate mode schedules request `i` at `i / rate` seconds and defines the arrival window as `requests ÷ rate`; trace-timed mode replays the fixture's `arrivalOffsetMs` values and divides the request count by the fixture's `arrivalWindowMs`. The rate is a control: it stays at `0.20 req/s` even when the server can complete only about `0.095 req/s`.

For closed loop, **concurrency** is the control. There is **no independent offered arrival rate**; the generator reports `emergentRequestRateReqPerSec` (requests offered/sent per observed second) alongside `achievedRequestRateReqPerSec` (completions per observed second). This toy has no timeouts or failures, so every request eventually completes and the two numbers are equal; the useful comparison is against an open-loop *offered* rate at the same target load. **Do not read concurrency as requests/s:** two users waiting on a slow server may generate about 0.1 req/s, while an open-loop generator at 0.2 req/s keeps sending into the queue.

To compare open and closed at the same offered load, run the closed-loop configuration first, measure its emergent rate, then run open loop at that rate and compare tails and goodput. At or above capacity the closed-loop run cannot offer more than it completes, so there is no closed-loop setting that produces the same offered rate as an overloaded open-loop run.

### Latency and goodput definitions

- **TTFT:** request arrival at the generator to the first visible token. It is `queue_wait + prefill + first_token_overhead`, where `first_token_overhead` represents sampling, detokenization, buffering, and first-chunk delivery after the prefill logits. First-token logits come from prefill in the Life of a Call model; the toy model runs no second forward pass. Queueing is inside TTFT and is never added again.
- **TPOT:** the average gap after the first token. The toy model sets one constant `tpotMs` per request, so `tpot = 25 ms` when `outputTokens > 1` and `TPOT` is not defined (`null`) when `outputTokens = 1`.
- **End-to-end latency:** `TTFT + (outputTokens - 1) × TPOT + tail`, where `tail` is the final finish/usage chunk and delivery (2 ms in the toy model). This matches the identity used in [Life of an LLM Call](../../../content/ai-inference-life-of-a-call.md).
- **Goodput:** only completed requests that meet **both** SLOs count. A request is in SLO when `TTFT ≤ 2000 ms` and `TPOT ≤ 60 ms` (configuration defaults; the fixture supplies the same SLO). Goodput is `in-SLO completions ÷ observed wall-clock seconds`; output-token goodput and completion throughput are reported separately.
- **Observation window:** for open loop, the longer of the scheduled arrival window and the time from the first arrival to the last completion; for closed loop, the time from the first arrival to the last completion. Goodput and achieved/completion rates use this window, so the denominator includes tail drain time.
- **Percentiles:** nearest-rank over the observed requests (`rank = ceil(p/100 × n)`). With 12 requests, p95 and p99 are both the largest observed value; that is a sample-size property, not a tail estimate. A real benchmark needs enough independent requests for the tail you intend to claim, and state the method and sample count.

## Toy model and its assumptions

The worker processes one request at a time, FIFO, and is busy from its first token through its final chunk; the next request starts at `max(arrival, previous end)`. Service time for a request with prompt `P` and output `O` is:

```text
prefill    = P × 0.08 ms                       (800 tokens -> 64 ms; 6,000 -> 480 ms)
first-token overhead = 3 ms                    (sampling, detokenization, buffering, delivery)
decode     = (O - 1) × 25 ms                   (TPOT; one 300-token stream -> 7,475 ms)
tail       = 2 ms                              (finish/usage chunk, delivery)
```

All parameters are overridable by CLI flags and are **illustrative toy constants**, chosen to make the arithmetic easy and the simulation instantaneous. They are not calibrated to any engine, GPU, model, or production service. With the sample trace, total service time is 125,976 ms across 12 requests, so the single worker's average service time is 10,498 ms and its capacity is about 0.095 requests/s. The scenario rates are chosen around that toy capacity to expose queueing and coordinated omission.

The clock is simulated in integer milliseconds. The seed (`--seed`, default 42) drives an optional deterministic per-request prefill jitter of `0..jitterMs` (default `jitterMs = 0`). With the default jitter disabled, the seed does not change service times; with jitter enabled, the same seed reproduces the same output. No real time, random arrival process, network, or GPU is involved.

## Exact run commands

Run from the repository root:

```bash
cd /root/projects/interview-signal

# 1. Automated tests (Node built-ins only)
node --test labs/ai/inference-load-test/loadgen.test.mjs

# 2. Trace-timed open-loop replay (offered arrival rate 0.1 req/s from the fixture)
node labs/ai/inference-load-test/loadgen.mjs \
  --mode open --trace labs/ai/inference-load-test/fixtures/sample-trace.json

# 3. Fixed-rate open-loop at 0.20 req/s (offered load; about 2x the toy capacity)
node labs/ai/inference-load-test/loadgen.mjs \
  --mode open --trace labs/ai/inference-load-test/fixtures/sample-trace.json --rate 0.2

# 4. Closed-loop with 2 virtual users and zero think time
node labs/ai/inference-load-test/loadgen.mjs \
  --mode closed --trace labs/ai/inference-load-test/fixtures/sample-trace.json \
  --concurrency 2 --think-ms 0

# 5. Print the full versioned sample suite (four scenarios)
node labs/ai/inference-load-test/sample-suite.mjs

# 6. Help, including the offered-rate and concurrency definitions
node labs/ai/inference-load-test/loadgen.mjs --help
```

Useful options: `--requests <n>` (default trace length), `--jitter-ms <ms>`, `--slo-ttft-ms <ms>`, `--slo-tpot-ms <ms>`, and the toy engine flags shown by `--help`. Trace-timed open-loop replay requires `--requests` to equal the trace length; pass `--rate` if you want a different number of requests or a different offered rate. To write output to a file, redirect stdout:

```bash
node labs/ai/inference-load-test/loadgen.mjs --mode open \
  --trace labs/ai/inference-load-test/fixtures/sample-trace.json --rate 0.2 \
  > /tmp/inference-load-test-open-0.20.json
```

The sample suite can be compared with the versioned file without rewriting it:

```bash
node labs/ai/inference-load-test/sample-suite.mjs \
  | diff -u labs/ai/inference-load-test/expected/sample-output.v1.json -
```

To regenerate the versioned sample output after a deliberate scenario or model change, run `node labs/ai/inference-load-test/sample-suite.mjs > labs/ai/inference-load-test/expected/sample-output.v1.json` and update this README's expected-results table and the tests. Treat that as a reviewed change, not a routine refresh.

## Expected results

The following are the **synthetic sample results** from `expected/sample-output.v1.json` (seed 42, jitter 0, fixture SLO TTFT ≤ 2,000 ms and TPOT ≤ 60 ms). They are not benchmarks.

| Scenario | Control | Offered rate | Emergent rate | Achieved rate | In-SLO | Goodput | TTFT p50 / p95 | Max in flight |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `open-trace-0.1rps` | trace-timed open loop | 0.100/s | n/a | 0.089993/s | 4/12 | 0.029998/s | 13,071 / 25,691 ms | 4 |
| `open-fixed-0.05rps` | fixed-rate open loop | 0.050/s | n/a | 0.050000/s | 10/12 | 0.041667/s | 67 / 5,527 ms | 2 |
| `open-fixed-0.20rps` | fixed-rate open loop | 0.200/s | n/a | 0.095256/s | 1/12 | 0.007938/s | 30,703 / 63,499 ms | 8 |
| `closed-concurrency-2` | 2 virtual users, think 0 | n/a | 0.095256/s | 0.095256/s | 1/12 | 0.007938/s | 7,611 / 25,527 ms | 2 |

What to notice:

- **Trace-timed 0.1 req/s** is at the toy capacity. The long-context and long-output requests (`r04` at 30 s and `r07` at 60 s) make the queue grow; only the first four requests meet the 2 s TTFT SLO even though the offered rate is about the average capacity.
- **Fixed-rate 0.05 req/s** is below capacity. Offered and achieved rates agree; most requests meet the SLO, and the two misses (`r05`, `r08`, TTFT 5,527 ms and 5,143 ms) come from transient queueing behind the 25.5 s long requests.
- **Fixed-rate 0.20 req/s** keeps offering 0.20 req/s even though the worker completes only 0.095 req/s. The queue grows; achieved rate is 48% of offered, and goodput falls to 0.008 req/s. This is the open-loop overload signal.
- **Closed loop with concurrency 2** never offers 0.20 req/s. Its emergent rate equals the worker's capacity (0.095 req/s), and at most two requests are ever in flight. Comparing "2 users" with "0.2 req/s" as if they were the same load is the mistake the lab is designed to expose.
- **Same throughput, different tails:** closed concurrency 2 and open 0.20 req/s both complete 12 requests in 125.976 s, but open loop's TTFT p95 is 63,499 ms (arrivals keep piling up) while closed loop's is 25,527 ms (only two users can be waiting). Neither is a real benchmark, but the difference demonstrates coordinated omission and why the generator's arrival process must be reported.

Hand-check the first request in the open scenarios: `prefill = 800 × 0.08 = 64 ms`; `TTFT = 0 + 64 + 3 = 67 ms`; `TPOT = 25 ms`; `end-to-end = 67 + 299 × 25 + 2 = 7,544 ms`. The second request of the trace-timed run arrives at 10,000 ms after the first completes at 7,544 ms, so its queue wait is 0; the `r05` request that arrives at 40,000 ms waits until `r04` finishes at 55,460 ms, so `queue_wait = 15,460 ms` and `TTFT = 15,460 + 64 + 3 = 15,527 ms`.

`open-trace-0.1rps` has a 120,000 ms arrival window but its last completion is at 133,344 ms; its observation window is therefore 133,344 ms, which is why `0.089993/s` achieved is lower than the `0.1/s` offered rate. `open-fixed-0.05rps` completes all requests before its 240,000 ms arrival window ends, so offered and achieved both equal `0.05/s`.

## Exercises and required evidence

Do these after running the tests and scenarios. Keep a short memo (one or two paragraphs plus the table/output) with:

1. **Reproduce the sample.** Run tests and `sample-suite.mjs`; confirm the test summary and the four scenario values match the table above (or diff against `expected/sample-output.v1.json`).
2. **Explain the control difference.** In your own words: why is closed concurrency 2 not an offered load of 2 req/s, and what would an operator misread if they compared it to open loop at 0.20 req/s? Name the coordinated-omission mechanism and the metric(s) that reveal it.
3. **Hand-check one trace.** Compute `r05`'s queue wait and TTFT from the fixture and confirm them in the `open-trace-0.1rps` JSON. Verify that queueing appears once in TTFT and that end-to-end adds the remaining decode and tail.
4. **Change one variable.** Pick one: raise the TTFT SLO (for example `--slo-ttft-ms 6000`), change the offered rate (for example `0.10`), or change `--concurrency` in closed loop from 2 to 3 or 1. Record the before/after offered/emergent/achieved rates, in-SLO count, goodput, and TTFT p50/p95. Explain which metric moved and why.
5. **State what the toy cannot tell you.** List the three most important differences between this generator/toy worker and a real inference load test, and name one measurement you would add in a real test for each.

Required evidence to bring to a review or interview: your test output, the scenario metrics table, the hand-check arithmetic, the one-variable experiment, and a short statement of the synthetic nature of the tool and its limitations. A strong answer connects the observed behavior to real load-test practice (offered versus achieved rate, client queue time, SLO goodput, small-sample tails, generator clocks).

## Rubric

Score each dimension 1 (weak) to 4 (strong); a solid pass is 3+ on every dimension and a clear explanation of the control difference. This is a practice rubric, not a formal grade.

| Dimension | 4 — strong | 3 — adequate | 1–2 — weak |
|---|---|---|---|
| **Definitions and boundaries** | Correctly defines TTFT (arrival to first visible token, queue inside once), TPOT, end-to-end, offered arrival rate, concurrency, goodput, and the observation window; names engine versus client clocks | Defines most terms correctly but mixes a boundary or queue/residence term | Conflates users with decodes or concurrency with requests/s; adds queue twice; calls synthetic output a benchmark |
| **Open versus closed loop** | Explains independent arrivals, self-throttling, coordinated omission, and why the same nominal load is not the same offered rate; uses observed numbers | Names the difference but does not connect it to the observed metrics or coordinated omission | Assumes fixed concurrency equals fixed offered rate, or treats one mode as inherently better |
| **Metric arithmetic and verification** | Hand-checks at least one request and the window/goodput arithmetic; verifies tests and sample output; explains p95 at n=12 | Runs the lab and reports metrics but checks little by hand | Cannot explain where a metric came from or reports values inconsistent with the output |
| **Judgment, validity, and next experiment** | States the toy's limitations and the synthetic-data boundary; proposes a concrete real-benchmark addition and a one-variable follow-up | Acknowledges limitations and suggests a follow-up loosely | Presents toy rates as capacity or as provider/engine claims; no limitations or next step |

## Residual limitations

This lab deliberately stays small. It does **not** model:

- **Batching and scheduling.** One FIFO worker processes one request at a time; there is no continuous batching, chunked prefill, prefill/decode interference, admission control, preemption, fairness, or queue priority. Real engines overlap requests and trade per-stream latency for throughput; the toy's capacity is a single-stream service rate.
- **KV cache, memory, weights, or kernels.** No KV occupancy, preemption, cache reuse, or GPU/network/communication time. The [KV Cache](../../../content/ai-inference-kv-cache.md), [Scheduling & Concurrency](../../../content/ai-inference-scheduling-concurrency.md), and [Napkin Math](../../../content/ai-inference-napkin-math.md) chapters cover those mechanics; use the separate scheduling/inference-simulator material in the book's lab pack for those questions.
- **Real latency components.** No tokenizer, gateway, queue composition beyond one FIFO wait, network, TLS, proxy buffering, or sampling variation. `first_token_overhead` is one constant standing in for post-prefill work; it is not a model of any engine's implementation.
- **Arrival realism.** Arrivals are deterministic: trace-timed or fixed-rate, with optional seeded jitter only on prefill, not on interarrival times. There are no Poisson/gamma arrivals, bursts, retries, cancellations, timeouts, duplicate requests, or failures; every scheduled request runs to completion. Real open-loop tests need timeouts and must keep failures in the denominator.
- **Warm-up and steady state.** The run starts cold at t=0, with no warm-up, connection setup, or model load; all requests are included.
- **Small-sample tails.** Twelve requests make p95/p99 equal to the maximum; nearest-rank is stated, but this is not evidence about production tails. Use enough samples, state sample counts, and prefer SLO attainment/goodput over single extreme values.
- **Goodput denominator choice.** Goodput uses the observation window defined above. Different windows (for example scheduled arrival window only, or a fixed measurement period with unfinished requests) change the number; state the window whenever you compare to another report.
- **Single worker means closed-loop emergent rate is capped by capacity.** Once users keep the single worker busy, adding users raises queueing, not completed requests/s; the toy cannot show batching throughput gains. That is intentional for studying the generator, not a claim about real engines.
- **Toy constants are not calibrated.** The prefill/tpot/overhead/tail values and the fixture's token mix are teaching inputs. `TPOT` is constant per request; a request with one output token has `TPOT = null` because no gap exists.
- **Not a benchmark or capacity plan.** Synthetic output must not be quoted as measured performance, a provider comparison, or a capacity guarantee. All numbers here are illustrative; replace toy parameters with measured engine behavior and real traffic before making operational decisions.
