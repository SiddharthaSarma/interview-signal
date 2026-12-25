# Constrained & Structured Decoding

Applications need typed data: a tool call, a JSON ticket, a form extraction, an enum, a SQL-ish plan. Prompting a model to "return JSON" mostly works until it does not, and "mostly" is not a contract. Constrained decoding enforces a grammar during sampling so that only tokens that keep the output syntactically valid can be chosen. That turns structured output from a prompt hope into a decoding-system property — with its own compiler, cache, per-request state, scheduling interactions, and failure modes.

This chapter is about the **systems layer** of structured output. It links [Structured Outputs and JSON Schema](ai-prompting-tools.md) for the application contract (validate outside the model, bound repairs, check semantics) and [Structured output in LangChain](ai-langchain.md) for framework-level parsing and retries; this chapter explains what the engine and compiler actually do, why heterogeneous schemas change capacity, how speculation and chunked scheduling interact with token masks, and what validity does and does not buy. It assumes [Life of an LLM Call](ai-inference-life-of-a-call.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), and [Inference Gateways & Streaming](ai-inference-gateway-serving.md). Numbers are **illustrative arithmetic under stated assumptions**, not benchmarks.

> **Role, level, and prerequisites.** Senior or staff inference/platform engineer, or an application engineer who owns reliability and cost of structured outputs. Read after [Life of an LLM Call](ai-inference-life-of-a-call.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), and [Structured Outputs and JSON Schema](ai-prompting-tools.md). Allow 45–60 minutes.

## Learning contract

| You should be able to | Evidence you can produce |
|---|---|
| Explain how a schema becomes an allowed-token decision each step | The pipeline from JSON Schema/grammar to automaton, tokenizer alignment, token mask, state advance, accepting-state EOS |
| Budget compilation and mask cost | Cache key, hit/miss arithmetic, single-flight and compile-queue bound, per-step mask and state cost, when heterogeneous schemas turn CPU into the bottleneck |
| Predict scheduling and speculation interactions | Why chunked prefill protects ITL but not truncation, why draft tokens need grammar-aware verification, where state checkpoints/rollback are required |
| Trade validity against latency, throughput, and quality | A comparison of constrained vs unconstrained+validation on validity, output length, TTFT, TPOT, cost, and semantic quality |
| Specify streaming and repair semantics | Provisional partial events, terminal status, validation-before-side-effect, bounded retry/fallback ladder, expected cost per valid object |
| Design a deterministic structured-output test | Schema/tokenizer fixtures, mask invariants, truncation and cache assertions, simulated load with no fabricated throughput claims |

**Non-goals:** JSON Schema feature tutorials or provider API matrices; prompt wording for schema adherence; re-teaching application validation or tool authorization (see [Structured Outputs and JSON Schema](ai-prompting-tools.md), [Tool Calling](ai-prompting-tools.md), [Safety, Privacy & Reliability](ai-safety.md)); a current engine-feature inventory (version-sensitive; linked and dated where mentioned); training-time or model-architecture changes.

## Table of Contents

1. [Two enforcement layers, one validity contract](#two-enforcement-layers-one-validity-contract)
2. [From schema to mask: the compilation pipeline](#from-schema-to-mask-the-compilation-pipeline)
3. [Token masks, tries, and FSM mechanics](#token-masks-tries-and-fsm-mechanics)
4. [Compilation caching and heterogeneous schemas](#compilation-caching-and-heterogeneous-schemas)
5. [Speculation and chunked scheduling interactions](#speculation-and-chunked-scheduling-interactions)
6. [Validity versus latency and throughput](#validity-versus-latency-and-throughput)
7. [Streaming partial objects](#streaming-partial-objects)
8. [Bounded repair and fallback cost](#bounded-repair-and-fallback-cost)
9. [Deterministic structured-output load test](#deterministic-structured-output-load-test)
10. [Baselines, metrics, and failure analysis](#baselines-metrics-and-failure-analysis)
11. [Security, privacy, reliability, and cost tradeoffs](#security-privacy-reliability-and-cost-tradeoffs)
12. [Changed-constraint exercises and one negative result](#changed-constraint-exercises-and-one-negative-result)
13. [Spoken answer, follow-ups, and red flags](#spoken-answer-follow-ups-and-red-flags)
14. [Primary references](#primary-references)

---

## Two enforcement layers, one validity contract

Constrained decoding is one layer of a two-layer contract, and confusing the layers produces both false confidence and bad capacity plans.

| Property | Constrained decoding (syntax) | Validation and policy (outside the model) |
|---|---|---|
| Well-formed JSON/grammar | Guaranteed **if** the decoder is correct and the sequence terminates in an accepting state | Re-check; never trust the engine alone |
| Required fields, types, enums, simple ranges | Enforced by the compiled grammar where supported | Check again, including keywords the compiler did not enforce |
| Semantic validity (IDs exist, cross-field consistency, dates in range, amounts allowed) | Not enforced | Application checks and policy gates |
| Authorization and side-effect safety | Not enforced; a syntactically valid `refund` is still just a proposed refund | Authorization, approval, idempotency before execution |
| Truncation (`max_tokens`, timeout, disconnect) | Not prevented; a prefix of a valid object is usually invalid | Detect `finish_reason`, discard or retry; never treat partial as complete |
| Task quality and reasoning | Not guaranteed; constraints can change outputs and even degrade some tasks | Evaluation on slices and task metrics |
| Streaming | A token prefix is not yet a valid object | Explicit provisional/final events; validate before use |

```mermaid
flowchart LR
    S["Schema or tool grammar"] --> C["Canonicalize + compile<br/>FSM/CFG"]
    C --> M["Vocabulary mask /<br/>token-trie precompute"]
    M --> D["Per-request decode<br/>mask logits → sample → advance state"]
    D --> O["Terminal object + status"]
    O --> V["Validate schema + semantics + policy"]
    V -->|valid| U["Use / execute with authorization"]
    V -->|invalid| R["Bounded repair or fallback"]
```

Two invariants anchor the rest of the chapter. **Prefix-closure:** every token the mask allows must keep the generated prefix a prefix of at least one string in the grammar's language. **Terminal validity:** the object is considered valid only when the grammar reaches an accepting state and the application's validator and policy checks pass. A constrained decoder that runs out of `max_tokens` mid-object has produced an invalid object even though every token was individually legal.

## From schema to mask: the compilation pipeline

The pipeline has a compile phase and a per-step phase:

1. **Normalize and validate the schema.** Canonicalize the request (property order, whitespace, `$ref` resolution), reject schemas beyond size/depth limits, and identify unsupported keywords or regex constructs. Never silently drop a constraint that the application expects; either enforce it, reject the request, or document that validation outside the model is responsible for it.
2. **Compile a grammar.** JSON Schema (or a documented subset) becomes a context-free grammar or a regular expression/FSM; if a feature requires unbounded nesting or backreferences, the compiler needs pushdown state or must reject it. Enums and booleans become finite alternatives; arrays become repetition; objects become key/value sequences. JSON Schema's `format` is an annotation by default in the specification, so "email"/"date" enforcement is a compiler/application choice, not something to assume.
3. **Align the grammar to the tokenizer.** The grammar speaks characters or bytes; the model emits subword token IDs. For each vocabulary token and each grammar state, decide whether that token's full byte string can be consumed while staying prefix-closed and whether the resulting state is valid. A token that starts with a legal character but continues into an illegal one must not be allowed just because its first byte fits.
4. **Build the mask/state machinery.** Naively checking every vocabulary token against every grammar state at every step is expensive; implementations precompute what they can (see below), keep a per-request grammar state, and produce an allowed-token mask for sampling.
5. **Advance and repeat.** After sampling token `t`, advance the state by `t`'s bytes; allow EOS only in an accepting state; stop on EOS, `max_tokens`, stop string, or cancellation. A stop string or `max_tokens` hit before acceptance is a truncation, not success.

**Compilation cost is real and p99-visible.** Grammar compilation can take milliseconds to seconds depending on schema size, nesting, vocabulary, and compiler; the XGrammar authors motivate their engine by the runtime cost of context-free grammar execution and report up to 100× faster grammar execution than prior solutions in their evaluation. Treat compilation as a cached preprocessing step with a latency budget, not a free function call. A cache miss on a complex schema can add more to a request's tail than the prefill it saves, and a compile storm can exhaust CPU on a shared gateway.

## Token masks, tries, and FSM mechanics

**Vocabulary trie.** Arrange the tokenizer's vocabulary as a trie over token bytes (or characters). For a given grammar state, walking the trie against the grammar's allowed next symbols finds which token IDs keep the prefix valid; the result is a mask: for each vocabulary entry `i`, `mask[i] = 1` if allowed, `0` otherwise. Sampling then sets disallowed logits to `-inf` (or applies an equivalent bounded-mask logit processor) and samples from the renormalized distribution. The trie makes prefix checks share work across tokens that share prefixes; a flat scan of the vocabulary is simpler but costs more per row per step.

**FSM for regular constraints.** Regexes, enums, and many flat JSON schemas compile to finite-state machines. The state is small and fast to advance; the mask is the set of tokens whose entire byte string drives the FSM to a non-dead state. Outlines formulates guided generation as FSM transitions over the vocabulary with an index, and reports little overhead in its evaluation (Willard and Louf, 2023).

**CFG/pushdown for nested constraints.** Nested objects/arrays and recursive schemas need a stack or parser state, not a fixed finite set of states. XGrammar's practical idea is to split the vocabulary into **context-independent tokens** whose validity can be prechecked and **context-dependent tokens** whose validity depends on parser state, plus a persistent stack and overlap of grammar work with GPU execution; the authors report near-zero end-to-end overhead in their serving evaluation. The engineering lesson is general: precompute the stable part, keep the dynamic part per request, and overlap it with the step so the mask is ready when logits are.

**Hand-checkable example.** Schema: `{"type":"object","properties":{"status":{"enum":["ok","retry"]}},"required":["status"],"additionalProperties":false}`. Assume compact JSON with no optional whitespace (a real grammar may allow whitespace, which changes the token sets; the point here is the state machine, not the exact tokenizer). Two full valid outputs exist: `{"status":"ok"}` and `{"status":"retry"}`.

| State | Prefix so far (illustrative) | Valid next symbols | Example allowed tokens | Must be disallowed |
|---|---|---|---|---|
| 0 | empty | `{` | `{`, `{"` (if a single vocabulary token covers both bytes) | `The`, `}` |
| 1 | `{` | `"` | `"`, `"status"` | `}`, `"attempt"` |
| 2 | `{"status"` | `:` | `:`, `":` | `,`, `}` |
| 3 | `{"status":` | `"` | `"`, `"ok` | `true`, `1` |
| 4 | `{"status":"` | `o` or `r` | `o`, `ok`, `r`, `retry` | `x`, `"bad"` |
| 5 | `{"status":"ok"` | `}` | `}`, `}` plus optional trailing tokens if the grammar allows whitespace | `,`, `"` |
| 6 | `{"status":"ok"}` | end of input | EOS | any non-whitespace token |

Why token alignment matters: a tokenizer might represent `{"status":` as several BPE pieces, while another vocabulary could have a token spanning `status":"o`. A compiler that reasons only over characters and then maps "the next character" to a token can allow a token containing extra characters, emit an invalid prefix, or reject legal continuations. `{"status":"ok"` is not yet a valid JSON object; EOS there must be blocked. The "EOS only in accepting state" rule and the max-token truncation rule are the two most common sources of "constrained decoding produced invalid JSON" incidents.

## Compilation caching and heterogeneous schemas

**Cache key.** Cache the compiled grammar/mask machinery under `(canonical schema, tokenizer/vocabulary hash or revision, compiler version/options, model-family adapter if masks are tokenizer-specific)`. Two models that share a tokenizer can share the compiled artifact; a tokenizer revision, compiler upgrade, or vocabulary change must invalidate it. Normalize schema serialization so key order and whitespace do not split the cache, but do not normalize away semantics (property order can affect the grammar's accepted order and token counts). Use a strong hash, bound entry size, and keep compile errors cached too so a bad schema does not burn CPU on every request.

**Precompile the known catalog, protect the unknown tail.** Tool schemas owned by the application can be compiled at deploy time into a warm cache; dynamic tenant- or user-defined schemas cannot. Bound schema bytes, depth, enum size, and nesting; compile with a CPU/memory budget and timeout; reject unsupported or oversized schemas at admission rather than discovering it in the decode loop. Use single-flight compilation per key so a burst of identical cache misses runs one compile, and size the compile worker pool from expected miss rate.

**Worked cache arithmetic (illustrative).** A gateway serves 500 requests/s over 200 catalog schemas. With 95% of traffic on 50 warm schemas and 5% on the long tail, a 2% overall miss rate means 10 compiles/s. At an assumed 20 ms of CPU per compile, that is `10 × 0.020 = 0.2` CPU-seconds/s — small. Push the miss rate to 30% (for example, tenant-defined schemas changing per request): `150 × 0.020 = 3.0` CPU-seconds/s, and a burst of 100 distinct misses in one second needs 2,000 ms of compile CPU; on a 4-core compile pool that is a 0.5 s queue before decode even starts. Add single-flight, precompile popular schemas, cap dynamic-schema traffic per tenant, and account compile CPU as capacity. Compilation cost is a function of schema complexity, vocabulary size, and compiler — measure it on your catalog, not the average of a toy schema.

**Heterogeneous per-request schemas.** In a batch, each row may have a different schema, tokenizer state, and mask. The scheduler cannot share one mask across rows; per-row mask construction and state advance are CPU work proportional to distinct schemas and rows, while logits masking touches the vocabulary per row. A 128k-token vocabulary at one bit per token is 16 kB per row per step; adjacent FP32 logits for that row are about 0.5 MB, so applying masks at large batch is a real memory-bandwidth and CPU task even when the GPU has spare compute. Measure mask-build time, CPU saturation, and how it scales with heterogeneous vs homogeneous schemas. Design options include schema-aware routing to replicas holding warm compiled caches (analogous to prefix-affinity routing in [KV Cache Management](ai-inference-kv-cache.md)), a separate CPU/compile tier, a per-tenant compile quota, or grouping requests by schema. None is free: routing by schema can create hotspots, and unbounded tenant-defined schemas are a denial-of-service surface.

## Speculation and chunked scheduling interactions

**Speculation needs grammar-aware draft and verify.** Speculative decoding proposes `γ` tokens and verifies them in one target pass ([Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md)). Under a grammar, several things change:

- **Draft tokens must be grammar-legal, or they cannot be accepted.** If the drafter is unconstrained, tokens that violate the grammar are simply rejected, lowering acceptance and wasting verify positions. Constraining the drafter (applying masks/state to draft sampling) raises acceptance but costs mask work on the draft path.
- **The target's verification must enforce the mask at each draft position.** A draft sequence can be valid up to position `k` and invalid at `k+1`; the verifier accepts only the grammar-valid prefix and must sample the correction under the mask for that state. Checking only the final token is wrong.
- **State rollback is required.** If you advance a draft FSM/parser state and the target rejects part of the draft, restore the state at the last accepted token before generating the correction. With tree speculation or multi-branch verification, maintain a grammar state per branch; the tree-attention mask handles attention, not grammar.
- **Acceptance may shift.** Constraints change the target distribution; a drafter trained or prompted without masks may agree less often. Some constrained-decoding designs integrate precomputation with speculation to recover the usual benefit — DOMINO's authors report near-zero overhead and, in some cases, speedups over unconstrained decoding in their setting — but acceptance and latency must be measured on the constrained workload.
- **EOS and stop tokens are grammar-dependent.** A draft that ends early or emits EOS where the accepting state has not been reached must be masked or corrected. An accepted EOS in a non-accepting state is a validity bug even if the target model liked the token.

**Chunked prefill and mixed schedules.** Chunked prefill protects running decodes from long prompt prefill; it does not change the grammar state, which starts at the first output token. Two interactions matter. First, mask/state preparation sits in the per-decode-step critical path: with a large heterogeneous batch, CPU mask construction that is not overlapped with the GPU step can inflate ITL and TPOT even when the GPU is fast; overlap step `N+1` mask work with step `N` compute and keep the dynamic state per row small. Second, constrained rows share the batch and KV pool with unconstrained rows; a stream of long prefills or a hot schema-cache miss on one row should not stall others. Stop conditions are per row: `max_tokens`, EOS-at-acceptance, tool-call boundaries, and timeouts; scheduler budgets are not schema-aware unless you make them so.

## Validity versus latency and throughput

Constrained decoding is not a free correctness upgrade. It changes what is sampled, how long generation runs, and what the application should measure.

| Lever | Likely effect on validity | TTFT | TPOT/ITL | Output tokens and cost | Risk |
|---|---|---|---|---|---|
| Grammar compilation | Required for constrained path | +compile time on cache miss; none on hit | — | CPU capacity | Compile storms; p99 spikes |
| Per-step masks/state | Prevents illegal tokens | Small if precomputed/overlapped; visible if serialized | CPU mask work can add ITL at large batch | — | Tokenizer alignment bugs |
| Format enforcement | Raises structural validity if it was the failure cause | — | — | JSON syntax, forced keys, enum spellings, whitespace can add tokens; decode time and cost rise | Over-constraining quality; truncation if `max_tokens` is not raised |
| Speculation with constraints | — | — | Can help on bandwidth-bound decode; acceptance may drop | Draft/verify overhead | Wrong state rollback; invalid accepted EOS |
| Repair/retry | Raises post-repair validity | Adds server time and queue pressure | — | Multiplies attempts; full re-prefill and regeneration | Tail latency, retry storms, double billing |
| Fallback model or unconstrained path | Depends on fallback support | Different | Different | Different | Contract gap if fallback cannot enforce the schema |

**Two quality caveats.** First, syntax validity is not task quality: if the model's semantic answer is wrong or a required ID does not exist, a perfect JSON object is still wrong; validation must check semantics and policy outside the model ([Structured Outputs and JSON Schema](ai-prompting-tools.md)). Second, constraints can distort the model's distribution. Grammar-Aligned Decoding (Park et al., 2024) shows that greedy grammar restriction can produce grammatical outputs whose likelihoods are not proportional to the model's distribution, and proposes aligning sampling with the grammar-conditional distribution. Tam et al. (2024) report significant reasoning declines when models are restricted to structured formats in their study. These are findings on evaluated models/tasks, not universal laws, but they are enough to reject "constrained decoding can only improve quality". Compare on task metrics, not only on JSON parse rate.

**A practical comparison plan.** Hold model, prompts, schema, `max_tokens`, and traffic mix fixed; run (a) unconstrained + strict validator, and (b) constrained decoding + the same validator. Report first-pass structural validity, semantic/task success, output tokens, TTFT p50/p95/p99 (including compile misses), TPOT, end-to-end latency, attempts and fallback rate, and cost per valid object. If the application's failures were already mostly semantic rather than syntactic, constrained decoding will move validity with little effect on task success while adding tokens and latency; that is a legitimate finding to report, not a failed experiment.

## Streaming partial objects

A stream of tokens is not a stream of valid objects. At any prefix, the bytes may be `{"status":"o` — a legal grammar prefix, not valid JSON. Define the stream contract explicitly:

| Event or state | Meaning | What consumers may do |
|---|---|---|
| Token/text delta | Provisional bytes appended to the accumulated output | Display progress if desired; never parse as a final value |
| Field-complete hint (optional) | A syntactic boundary was reached; a string or object is closed | May update UI optimistically; still not schema-validated |
| Terminal `completed` | EOS in an accepting state, **and** schema + semantic validation passed | Use the object; execute tool calls only after authorization and idempotency checks |
| Terminal `length`/truncated | `max_tokens` or stop condition before acceptance | Treat as invalid; retry within budget or fall back; never auto-close braces and accept |
| Terminal `error` or `cancelled` | Transport/constraint/engine failure or client cancel | Discard or mark incomplete; do not execute side effects; retry only if safe |

Subtle points that interviewers probe:

- **A streamed value is not final until its syntactic boundary.** A number streamed as `1` may become `12` or `1.5`; a string may gain characters or escapes. Field-complete events are only trustworthy at a delimiter/close boundary.
- **Unicode and escapes span token and transport chunks.** UTF-8 sequences, `\uXXXX` escapes, and split SSE events mean the incremental parser must buffer; do not let the client decode chunks independently.
- **Validation happens at the end, and side effects after validation.** A syntactically complete tool call is still a proposal; validate schema, semantic constraints, authorization, and approval before execution. If a side effect is retried, use an idempotency key; do not let a reconnecting client re-execute a tool call whose stream was lost after the action started.
- **Terminal status must be unambiguous.** A stream that ends without a terminal event is a failure of the stream, not an implicit success. Clients should treat "connection closed" as `error`/incomplete and dedupe by request ID.
- **Record streams are simpler than object streams.** For high-volume structured events, newline-delimited JSON (one complete object per line) validates per record and avoids partial-object ambiguity; a single large JSON object needs an incremental parser or provisional-plus-final events. Do not tell clients "JSON streaming" and leave completion semantics undefined.

The gateway commit-point rule from [Inference Gateways & Streaming](ai-inference-gateway-serving.md) applies: a retry is safe only before the first byte of side-effectful output. For structured streams, the analogous rule is that no downstream action may fire from a provisional event.

## Bounded repair and fallback cost

Repair is an application policy around the decoder; the failure classes should be separated because they need different fixes.

| Failure class | Example | Right response | Wrong response |
|---|---|---|---|
| Compile-time unsupported schema | Regex feature or schema keyword the compiler does not enforce | Reject at admission; use validation+repair path explicitly; fix schema | Silently compiling a weaker grammar |
| Truncation | `max_tokens` reached mid-object, client timeout, disconnect | Detect terminal status; retry with budget if headroom; fallback; never accept partial | "Repairing" missing fields by guessing |
| Constraint-engine failure | Mask empty at a reachable state, compiler/runtime error, bad tokenizer alignment | Fail closed; alert; fall back to validated unconstrained path; log integrity incident | Dropping constraints silently |
| Semantic validation failure | ID not found, date out of range, totals inconsistent, unauthorized action | Deterministic correction only where rules are exact; else bounded retry with error; then fallback/human | Treating valid JSON as valid semantics |
| Policy/safety stop | Content policy or approval gate blocks | Stop; route to review/refusal | Repairing around a policy stop |

**Repair and fallback ladder.** (1) Constrained attempt with enough `max_tokens` for the schema's overhead plus content; (2) at most one or two bounded repair attempts, feeding back the validator error (not hidden chain-of-thought) and, if needed, an alternate model or a simpler schema; (3) unconstrained generation + strict validator + bounded repair, only if the contract allows it; (4) deterministic extractor, smaller schema, or abstain/human queue. Every hop must be measured: constraints can fail on one model and be unsupported on another, so "fallback" may trade a validity guarantee for a hope unless the fallback path also validates and is evaluated.

**Cost arithmetic.** Let `q` be the first-pass constraint/validation failure rate, `s` the repair attempt's success rate given a failure, and `C` the cost of one full attempt (prefill + decode + any compile). With at most one repair, expected attempts are `1 + q`, success probability is `(1 − q) + q·s`, fallback rate is `q·(1 − s)`, and expected cost per valid object (ignoring fallback cost) is:

`C_per_valid = C × (1 + q) / ((1 − q) + q·s)`

| First-pass failure `q` | Repair success `s` | Expected attempts | Final success | Fallback rate | Cost per valid object |
|---:|---:|---:|---:|---:|---:|
| 2% | 90% | 1.02 | 99.8% | 0.2% | 1.02× |
| 10% | 70% | 1.10 | 97.0% | 3.0% | 1.13× |
| 25% | 50% | 1.25 | 87.5% | 12.5% | 1.43× |

*Reading:* at a 10% first-pass failure rate, a repair attempt raises final success to 97% at about 13% extra cost per valid object, and leaves a 3% fallback stream that needs its own capacity and UX. If one repair still leaves a problem, fix the schema, model, or tokenizer alignment before adding attempts. A second repair at the same `q = 10%` (with 50% success on the second try) lowers fallback from 3.0% to 1.5% and raises expected attempts to about 1.13, cost per valid to about 1.15×, but adds a second full generation to the tail and can double worst-case latency. **Validity bought with unbounded retries is a tail-latency and cost incident in waiting.** Budget the total deadline across attempts, cancel abandoned attempts, keep an idempotency key on the logical request, and never let a retry re-execute an already-committed side effect.

**What to record.** First-pass validity (before repair), final validity after repair, fallback rate, attempts per request, per-attempt and end-to-end latency, truncation rate, compile cache hits/misses, and the validator reason. Reporting only "99.9% valid after repair" hides whether the model, schema, or repair loop is doing the work — and can mask a schema the compiler never enforced.

## Deterministic structured-output load test

A structured-output test must prove **correctness and policy invariants deterministically**, not invent throughput numbers. The companion lab lives under `labs/ai/structured-output/`; its README pins the exact Node built-in (`node --test`) command. It needs no installs, network, GPU, or hosted model; it is a deterministic harness with a simulated clock, fixtures, and assertions, not a hardware benchmark — do not quote simulated counts or step times as throughput.

Design the lab like this (the companion lab implements this shape):

- **Schemas and vocabularies as fixtures.** Small enum object, nested object/array, numeric range, regex/format-like constraints, a large enum, an unsupported feature, an oversized/malformed schema, and a deliberately broken tokenizer/vocabulary alignment. A fixed toy vocabulary and deterministic tokenizer make masks hand-checkable and reproducible.
- **Compiler and mask invariants.** Compile to FSM/trie masks; assert the grammar is prefix-closed (no allowed token ever leaves the legal-prefix language), EOS is allowed only in an accepting state, a reachable state with a valid continuation never yields an empty mask, and malformed/unsupported schemas fail at compile time with explicit errors rather than degraded grammars.
- **Constrained decode toy.** A deterministic synthetic sampler ("policy") emits tokens under masks; heterogeneous requests carry different schemas and run in the same simulated batch. Assert every completed output validates against its schema, and a max-token/stop cut emits a terminal `length`/incomplete status rather than `completed`.
- **Caching and heterogeneity.** Count compilations and hits; assert repeated schemas compile once, cache invalidation on tokenizer/compiler-version change, bounded cache size, and that a burst of distinct schemas is queued/served within the configured compile budget or explicitly rejected.
- **Streaming and bounded repair.** Emit provisional deltas, optional field-complete events, and terminal status; assert no partial event is ever marked final, no side effect fires before validation, and repair/fallback is attempted at most `K` times with the recorded fallback rate matching the run counts.
- **Simulated load.** A fixed arrival trace (simulated seconds) with deterministic failures (compile miss, truncation, semantic rejection, transport drop) produces counts and simulated step/queue metrics; tests assert exact counts and policy outcomes, not wall-clock throughput. One broken fixture (for example, a mask that forgets token alignment or a repair loop that retries forever) must fail its negative tests.
- **What the lab does not prove.** It does not validate a real engine's grammar compiler, tokenizer alignment, kernel performance, or a provider's structured-output guarantee; it proves your decoder/policy invariants and gives you a repeatable fixture to compare designs and diagnose broken constraints. Verify the real path with engine-level tests and production validation counters.

The lab is an **interview-ready diagnostic**: if you can explain why a token mask is prefix-closed, why EOS-in-accepting-state matters, why truncation is invalid, and why retries need a budget, you can debug a real structured-output incident instead of blaming "the JSON parser".

## Baselines, metrics, and failure analysis

**Baselines.** Compare (1) unconstrained generation + strict validation + the same repair ladder, and (2) constrained decoding + validation. Hold schema, prompts, model, sampling settings, `max_tokens`, and traffic mix fixed. If possible, include a third arm: constrained decoding with a different model/tokenizer or compiler version, to expose version sensitivity.

| Metric | Why | Segment by |
|---|---|---|
| First-pass structural validity | Is the decoder enforcing the grammar? | Schema, model, output length, batch regime |
| Semantic / task success | Is the output actually usable? | Task slice, schema, tenant |
| Final success and fallback rate after repair | Does the ladder close the gap? | Schema, route |
| Output tokens and total tokens | Constraint overhead and cost | Schema shape, model |
| TTFT p50/p95/p99, compile cache hit/miss | Compile spikes hide in the tail | Schema catalog vs long tail |
| TPOT/ITL, mask-build time, CPU utilization | Per-row mask cost at batch | Batch size, schema heterogeneity |
| Speculation acceptance and EOS-at-acceptance | Constraint interaction with decode acceleration | Draft policy, batch |
| Truncation rate and `finish_reason` mix | Budget too small for schema | Schema, prompt length |
| Attempts per request and retry rate | Repair loop health | Schema, model |
| Cost per valid object and per successful task | The business metric | Route, schema |

**Uncertainty.** A validity rate measured on 200 examples with one failure is ~99.5% with wide uncertainty; a slice with 0 failures in 30 examples cannot support "100% valid". Use enough samples per schema and task slice, report intervals, and keep a held-out schema/task set so you are not fitting to the same examples you validated ([Evaluation](ai-evaluation.md)). Retry-inclusive success and first-pass validity are different metrics; report both. Rare schema-specific compiler bugs will not appear in an aggregate 99.9% number.

**Failure analysis table.**

| Symptom | Likely cause | Evidence |
|---|---|---|
| Invalid JSON despite constrained decoding | EOS accepted in non-accepting state, tokenizer alignment bug, compiler/runtime mismatch | Raw token IDs replayed through grammar; compiler version; tokenizer hash |
| Truncated object marked complete | `max_tokens`/timeout before acceptance; status handling bug | `finish_reason`, terminal events, accepted-state trace |
| Valid JSON but missing/extra fields | Schema feature unsupported or silently dropped; validator not run | Compile log and schema subset; validator reason |
| Valid JSON with wrong values | Semantics not checked; constrained decoding cannot fix it | Semantic validator, task eval, tool auth logs |
| TTFT spikes on first request after deploy | Cold grammar cache; compile queue saturation | Compile hit/miss, compile time, CPU pool |
| ITL spikes at high batch | Mask/state CPU work on critical path, batch-level CPU saturation | Mask-build time, CPU profile, schema heterogeneity |
| Saved schema change has no effect | Stale compiled cache; canonicalization/cache key bug | Cache key/version, hit rate across deploy |
| Speculation gives no gain or slows down | Draft invalid under grammar, state rollback, acceptance drop | Accepted tokens per round, grammar rejects, TPOT by batch |
| Repair loop raises cost or timeouts | Too many attempts, full re-prefill, no total deadline | Attempts distribution, retry rate, queue age, p99 |
| "99.9% valid" but complaints persist | Repair/fallback hidden; semantic failures excluded; different denominator | First-pass validity, semantic pass, per-schema slices |

## Security, privacy, reliability, and cost tradeoffs

| Dimension | Structured-output surface | Controls and tradeoffs |
|---|---|---|
| Untrusted schemas | Tenant- or user-defined schemas can cause expensive compilation, huge enums/nesting, pathological regex/grammar expansions, or cache thrash | Schema size/depth/enum limits; compile CPU/memory budget and timeout; per-tenant compile quota; reject unsupported schemas; precompile catalog; isolate compile pool |
| Constraint bypass | A compiler bug or silently dropped constraint yields valid-looking but non-conforming output; fallback to unconstrained may breach the contract | Always run the external validator; fail closed on compiler/engine failure; record the enforcement path (`constrained` vs `validated-repair`); don't let fallback hide a contract change |
| Authorization and side effects | Syntactically valid tool args are not authorized; constraints cannot encode "this user may not refund > $50" | Validate against policy and allowlists; require approval where needed; idempotency keys; execute only after final validation ([Tool Calling](ai-prompting-tools.md), [Safety, Privacy & Reliability](ai-safety.md)) |
| Data and logs | Schemas can reveal business logic; outputs and repair errors carry PII; caches and traces retain prompts/outputs | Tenant-scoped caches; don't log raw schema/output by default; redact; retention limits; access controls on traces and compile caches |
| Reliability | Compiler/engine upgrades, tokenizer changes, model fallback, max-token budgets, cancellation | Pin compiler, tokenizer, model bundle; invalidate caches on change; canary; test every catalog schema in CI; keep validation on; deadline across retries; idempotent logical requests |
| Cost | Compile CPU, mask CPU/GPU, extra output tokens, retries, fallback, cache memory | Budget compile as capacity; measure output-token overhead per schema; cap attempts; prefer fixing schema/model over extra retries; track cost per valid object and per successful task |

**Illustrative cost note.** Take an 8B model with 500 prompt tokens and an illustrative 20 ms average TPOT. A natural answer of 60 tokens takes about 1.2 s of decode; a schema-shaped answer of 90 tokens takes 1.8 s — +50% decode and +50% output tokens for the same information, while prefill is unchanged at roughly `2 × 8e9 × 500 / 400 TFLOP/s ≈ 20 ms` in the compute-bound idealization. If output-priced, the structured version costs 50% more on output; if GPU-time-priced, the extra 600 ms of decode per request shows up in cost per request and capacity. Ten percent first-pass failure with one repair adds another ~10% of requests. These are arithmetic assumptions, not measurements; the point is that **validity has a token-length and attempt-multiplier cost that must appear in the SLO and unit economics**.

## Changed-constraint exercises and one negative result

Answer each as a diff to your design, naming the first metric that moves:

1. **A schema grows 10× and has nested arrays and a 2,000-value enum.** Compile time, grammar state, and output tokens all rise; test compile p95 and memory, cap enum size or move the large value list to an ID + lookup, raise `max_tokens`, and consider a post-hoc validator + repair path if the grammar cost exceeds the benefit.
2. **A tenant makes every request use a distinct dynamic schema.** Cache hit rate collapses; compile CPU becomes the bottleneck and one tenant can starve others. Add per-tenant compile quotas, admission caps, precompile/single-flight, or require registered schemas; route warm schema cache to affinity replicas.
3. **`max_tokens` must be cut by 40% to meet a latency target.** Truncation rate rises and invalid objects appear; either fit the schema into the budget, tighten the schema (fewer optional fields), accept a repair/retry tail, or route that schema to a faster path; never accept truncated objects.
4. **The engine drops constrained decoding or a fallback model does not support it.** First-pass structural validity falls; the validated-repair path becomes the contract. Measure first-pass vs post-repair validity, raise fallback capacity, and communicate the weaker guarantee; alert on enforcement path.
5. **Temperature rises from 0 to 0.7.** Sampling under the mask explores different legal strings; output length and semantic variance rise; invalid-token bugs may surface only on rare paths; add diversity-slice tests and validate masks over sampled paths, not just greedy.
6. **A tool-call stream must trigger a side effect as soon as the call is complete.** Keep execution after terminal validation + authorization + idempotency; if the stream drops after execution, the retry must not re-execute; record the attempt and settle usage.
7. **A strict p99 latency SLO arrives.** Compile misses and repair retries are the first tail contributors; precompile/warm schemas, cap attempts in the tail path (or shed to an async queue), and consider fast-schema vs complex-schema routing rather than promising p99 for all schemas.

**Negative result (illustrative arithmetic, not a measured study).** A team enables constrained decoding for a support-ticket extractor. Structural validity rises from 94% to 99.9%, but semantic success (ticket routed to the right queue with a valid order ID) moves only from 90.2% to 90.4%, because the remaining failures were wrong/missing semantic values, not malformed JSON. Mean output length rises from 70 to 92 tokens (+31%), and p95 end-to-end latency rises from 1.8 s to 2.3 s; compile misses account for about 80 ms of the p95 increase. The negative result is not "constrained decoding is useless": it did what it promised, and it protects downstream parsers from malformed data. The lesson is that **syntax was not the binding failure**, so the team should keep constrained decoding as a robustness guard, fix semantic validation/retrieval for the real failure, and report both first-pass validity and semantic success rather than celebrating 99.9% JSON.

## Spoken answer, follow-ups, and red flags

**60–90 second spoken answer.** "I treat structured output as two layers: constrained decoding guarantees syntax, and validation plus policy outside the model guarantees semantics, authorization, and side-effect safety. In the decoder, the schema is compiled to a grammar or FSM, aligned to the tokenizer vocabulary, and at each step a trie/state check builds an allowed-token mask; EOS is allowed only in an accepting state, and `max_tokens` before acceptance is a truncation, not success. I cache compiled schemas by canonical schema, tokenizer, and compiler version, because compilation shows up in p99 TTFT and can saturate CPU when many heterogeneous schemas miss. I separate per-request state from per-schema compilation, and check mask overhead at batch. With speculation, draft tokens need grammar-aware verification and state rollback; with chunked prefill, masks are per-row work on the decode-step critical path. I compare constrained vs unconstrained-plus-repair on first-pass validity, semantic success, output tokens, latency, and cost, and I bound repair attempts because every retry multiplies cost and tail latency. Streaming events are provisional until a terminal validated event, and tool side effects wait for validation and authorization. Then I validate the whole design with deterministic fixtures and invariants before trusting real-engine behavior."

**Likely follow-ups.**

- *Why not just prompt for JSON and validate?* That is the right baseline; constrained decoding helps when malformed output is a real failure rate and you can afford the compile/mask work and extra tokens. It does not fix semantics or quality, and it can distort the model's distribution on some tasks.
- *Where does the grammar state live, and how does it interact with KV?* Grammar state is per request, starts at the first output token, and advances per sampled token; it is independent of prompt KV, so prompt prefix caching still works. It must be checkpointed/rolled back with speculative drafts.
- *Why can a token mask be tricky?* The grammar is over characters/bytes while the model emits subword tokens; a token is allowed only if all its bytes keep the prefix valid. Context-independent tokens can be precomputed; context-dependent ones need runtime parser state. Tokenizer/compiler version mismatches cause subtle invalid outputs.
- *How do you handle a schema the compiler does not support?* Reject at admission or explicitly route to validated-unconstrained + repair, with the weaker guarantee visible; never silently drop the constraint.
- *What is the cost of repair?* `C × (1+q) / ((1−q)+q·s)` for one repair; at 10% first-pass failure and 70% repair success, about 1.13× cost per valid object with 3% fallback, and worse tails. Bound attempts and deadlines; fix root causes first.
- *How do you stream a partial JSON object?* Treat deltas and field completions as provisional; validate only at acceptance; terminal status distinguishes `completed`, `length`, `error`, and `cancelled`; clients buffer UTF-8/escapes and never execute side effects from partials.
- *What breaks first at scale?* Compile-cache misses and mask CPU on heterogeneous schemas; then truncation and retry tails. Measure compile hit rate, mask-build time, truncation rate, and attempts per request alongside validity.
- *How do you test it?* Deterministic schema/tokenizer fixtures, prefix-closure and EOS invariants, truncation/cache/repair assertions, negative fixtures; then engine-level and production counters. Do not use simulated load-test counts as throughput evidence.

**Red flags:** Treating "JSON mode" as semantic validation; no external validator or policy check; accepting `finish_reason=length` objects or repairing missing fields by guessing; silently dropping unsupported schema constraints; one global grammar cache with no tokenizer/compiler version in the key; claiming "100% valid" from a small test set or post-repair count; ignoring output-token inflation and retry tails; speculative verification that advances grammar state without rollback; executing tool calls from provisional stream events; letting retries multiply on side-effectful calls.

## Primary references

Numeric examples are illustrative. References below are primary sources for the mechanisms; engine features, backends, and provider behavior change by version, so verify against the versions you deploy.

1. **JSON Schema specification** — validation and core specifications (draft 2020-12; `format` is annotation by default unless asserted). <https://json-schema.org/specification>
2. **Willard and Louf, "Efficient Guided Generation for Large Language Models" (Outlines), 2023** — guided generation as FSM transitions with an index over the vocabulary for regex and grammar constraints. <https://arxiv.org/abs/2307.09702>
3. **Beurer-Kellner, Fischer, and Vechev, "Guiding LLMs The Right Way: Fast, Non-Invasive Constrained Generation" (DOMINO), 2024** — subword-aligned constrained decoding, precomputation, and speculative decoding; authors report near-zero overhead and, in some cases, speedups over unconstrained decoding in their evaluation. <https://arxiv.org/abs/2403.06988>
4. **Dong et al., "XGrammar: Flexible and Efficient Structured Generation Engine for Large Language Models," MLSys 2025 (arXiv:2411.15100; v3 May 2025)** — context-independent vs context-dependent tokens, persistent stack, and engine co-design; authors report up to 100× faster grammar execution than prior solutions in their evaluation. <https://arxiv.org/abs/2411.15100>
5. **Park et al., "Grammar-Aligned Decoding," NeurIPS 2024 (arXiv:2405.21047; v4 September 2026)** — constrained decoding can distort the model's distribution; grammar-aligned sampling (ASAp) and why validity differs from quality. <https://arxiv.org/abs/2405.21047>
6. **Tam et al., "Let Me Speak Freely? A Study on the Impact of Format Restrictions on Performance of Large Language Models," 2024 (arXiv:2408.02442; v3 October 2024)** — observed reasoning degradation under format restrictions in their study; not a universal law. <https://arxiv.org/abs/2408.02442>
7. **vLLM documentation: Structured Outputs** (accessed December 2026; supported backends, options, and features change by release) — engine-side structured-output surface, grammar/mask backends, and parsing behavior. <https://docs.vllm.ai/en/stable/features/structured_outputs/>
8. **OpenAI, "Introducing Structured Outputs in the API," August 6, 2024** — provider example of schema-constrained output; model coverage and behavior have changed since; verify current documentation. <https://openai.com/index/introducing-structured-outputs-in-the-api/>
9. **Companion lab:** `labs/ai/structured-output/` — deterministic grammar/mask mechanics, constrained decode toy, heterogeneous schemas, streaming partial objects, bounded repair/fallback, and correctness assertions; see its README for the exact Node built-in test command.
