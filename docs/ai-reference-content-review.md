# AI Reference Library — Content Review and Expansion Plan

> **Status:** initial content review, remediation prompt library, and implementation log — **implementation complete as of 24 December 2026**. All outstanding correction cases (**CP-01..CP-39**, including the five pre-completed CP-04, CP-11, CP-16, CP-18 and CP-24) and all additions (**AP-01..AP-26**), executable labs (**LP-01..LP-08** plus companion labs), and restructuring items (**RP-01..RP-04**) are implemented. Findings and recommendations in sections 1–11 are preserved as the review record; pre-edit line-number citations are baseline references and may no longer match the current notes. See the [implementation log](#implementation-log), [verification](#verification-actually-run-24-december-2026), and [known residual gaps and limitations](#known-residual-gaps-and-limitations).
>
> **Review date / final implementation date:** 24 December 2026
>
> **Baseline (pre-implementation):** the reference shelf held **108 topics**, of which **35 AI topics** across six sections: Start Here (2), Model Foundations (4), LLM Apps & Agents (6), Quality & Production (4), AI Inference Infra (15), and Interview Practice (4); the two AI interview-bank source documents are included in that 35-topic count.
>
> **Final state (measured from `npm run validate`, 24 December 2026):** **125 topics** — 21 studio-backed (19 lesson-backed covering 20 lessons + 2 bank-backed) and 104 archive-backed, backed by 125 archive notes (122 `content/*.md` + 1 graph note + 2 bank sources). AI is **52 topics across eight sections**: Start Here (2), Foundations: Math, Data & Classical ML (4), Model Foundations (4), LLM Apps & Agents (6), Quality & Production (5), Learning: AI Inference Infra (15), Interview Practice (4), and Specialist Tracks (12). The expansion added **17 new AI chapters** and **6 AI guided lessons are now studio-backed** (5 pre-existing + the new Data-Centric AI lesson); the curriculum has **29 stages** (AI: 9, including the new `ai-eval-primer`), with **20 lessons**, **40 authored questions**, **117 recall cards**, **90 bank questions** (62 primary + 28 production), **130 unique question IDs**, and **15 deterministic labs** under `labs/ai/`. Section 2 records the baseline-to-final content shape.

---

## Implementation log

### Focused correction pass — pre-completed (CP-04, CP-11, CP-16, CP-18, CP-24)

The following five cases were implemented in the AI reference notes in an initial focused pass before the multi-agent remediation. They are listed here as recorded at the time; the later waves preserved and cross-checked them (for example, CP-12..CP-14 keep CP-11's corrected arithmetic). The original findings remain later in this document for traceability, with their corresponding prompts marked **Completed**.

| Case | Implemented change |
| --- | --- |
| **CP-04 — Completed** | [LangChain, line 357](../content/ai-langchain.md) now explains that checkpointing restores state, while prevention of duplicate refunds additionally requires write-ahead intent, downstream idempotency/deduplication, and reconciliation of unknown outcomes. |
| **CP-11 — Completed** | [AI System Design, lines 118–142](../content/ai-system-design.md) now labels `QPS × latency` as concurrency rather than GPU capacity, explains how to derive GPU/replica capacity from measured goodput and headroom, corrects the worked latency to approximately 6 seconds, and makes the illustrative peak concurrency consistent at approximately 210 requests. |
| **CP-16 — Completed** | [Safety, line 162](../content/ai-safety.md) now applies minimum necessary resources, fields, and purpose to both reads and writes, with additional volume/rate and approval controls for consequential writes. |
| **CP-18 — Completed** | [ML Fundamentals, line 376](../content/ai-ml-fundamentals.md) now distinguishes precision/recall/F1 calculated from a confusion matrix from ROC/PR curves and AUC calculated using scores across thresholds. |
| **CP-24 — Completed** | [Kernels & Quantization, line 45](../content/ai-inference-kernels-quantization.md) now gives H100 compute figures in **TFLOPS**, with corresponding **PFLOPS equivalents**, rather than overstating them by 1000×. |

**Validation actually run after the focused pass:**

- `npm run validate` — **passed** all four gates: content, LLD notes, HLD notes, and curriculum map.
- `git diff --check` on the five edited reference notes — **passed**.

No application code, question banks, chapter inventory, or lab content was changed by that focused pass. The remaining correction, addition, lab, and restructuring cases were completed in the waves recorded below. (CP-04, CP-11, CP-16, CP-18, and CP-24 also appear in the CP wave table below for completeness.)

### Wave 1 — correction cases (CP-01..CP-39)

Every CP case is now addressed. CP-04, CP-11, CP-16, CP-18, and CP-24 were pre-completed (above); the other cases were implemented in wave 1. Finding text in section 4 is preserved as the pre-edit baseline; these are the files and changes actually made.

| Case | Target files | Implemented change |
| --- | --- | --- |
| **CP-04, CP-11, CP-16, CP-18, CP-24** | `content/ai-langchain.md`; `content/ai-system-design.md`; `content/ai-safety.md`; `content/ai-ml-fundamentals.md`; `content/ai-inference-kernels-quantization.md` | **Pre-completed** in the focused pass above; preserved and cross-checked by later waves. |
| **CP-01** | `content/ai-agent-harness.md` | Approval, rejection, edit, takeover, timeout, and revocation now branch on the persisted decision and revalidated intent; rejection never executes, edited arguments are re-authorized, and only the currently approved intent runs. |
| **CP-02** | `content/ai-agent-harness.md`, `content/ai-agents-workflows.md` | Both loops persist write-ahead intent before side effects (`PENDING → SENT → COMPLETED`/`UNKNOWN`), checkpoint each transition, dedupe at the executor, and reconcile unknown outcomes; unsafe execute-then-record paths are removed or explicitly labelled. |
| **CP-03** | `src/content/tracks/ai.json` | Guided agent loop, idempotency formula, visuals, checks, and answers now use one durable intent per authorized business action with a unique `intent_id`; retries reuse its idempotency key and downstream dedupe is atomic, so two separately authorized identical refunds stay distinct. |
| **CP-05** | `content/ai-langchain.md` | Self-reported numeric confidence is treated as uncalibrated evidence; escalation uses separate calibrated models plus deterministic schema/policy/citation checks, with an explicit misleading-high-confidence test case. |
| **CP-06** | `content/ai-mcp.md` | The walkthrough and diagrams now separate the local filesystem/Git adapter from remote GitHub, docs, and ticketing services, with explicit local/remote trust boundaries and credentials. |
| **CP-07** | `content/ai-coding-interviews.md` | The retry example implements an overall monotonic deadline, per-attempt timeout budgets, bounded attempts with capped backoff/jitter, safe `Retry-After` handling (HTTP-date and malformed values), `max_attempts` validation, and operation/idempotency semantics for POST retries. |
| **CP-08** | `content/ai-coding-interviews.md` | `confusion_matrix` validates equal `y_true`/`y_pred` lengths, class count and label range, preserves zero-denominator behaviour, and documents assertions for edge cases. |
| **CP-09** | `content/ai-coding-interviews.md` | Stable-softmax preconditions and edge cases are explicit (empty input, non-finite values, fully masked rows, dtype/axis checks); attention rejects fully masked/overflowed rows instead of emitting NaNs. |
| **CP-10** | `content/ai-coding-interviews.md`, `labs/ai/coding-fragments/` | Canonical executable fragments with a 70-test artifact, deterministic fixtures, a deliberately broken legacy implementation, and README/run commands; the chapter links the lab and marks teaching code as not production-ready. |
| **CP-12** | `content/ai-system-design.md` | Token-ratio claims are replaced by a priced breakdown of input, output, retrieval, tool, infrastructure, retry, and cache terms, with conditional levers and per-workload-slice measurement. |
| **CP-13** | `content/ai-system-design.md` | Exact/semantic cache reuse now requires an equivalent request under matching tenant, model/prompt, source/index/tool, policy, and freshness conditions; stale, unauthorized, and previously-wrong cached responses are covered. |
| **CP-14** | `content/ai-system-design.md` | Provider portability is framed as reduced migration work through an internal interface, plus per-provider adapters and a regression checklist — not a config-only swap. |
| **CP-15** | `content/ai-mlops.md` | Reviewer staffing now starts from `cases/day × review fraction × average handle hours`, then applies utilization, shrinkage, and peak coverage; a worked example separates reviewer-hours from headcount and covers review quality. |
| **CP-17** | `content/ai-evaluation.md` | Legitimate provenanced RAG fixture evidence is distinguished from leaked evaluation labels/answers; clean and leaked synthetic examples are included. |
| **CP-19** | `content/ai-fine-tuning.md` | Same-user rows are framed as a deployment-split mismatch (group leakage when the target population is unseen users/entities), and full fine-tuning is explicitly not a substitute for current-evidence retrieval, citations, or revocation. |
| **CP-20** | `content/ai-prompting-tools.md` | Quote-first ordering is an audit aid, not a grounding guarantee; source-ID existence and entailment checks are required, prompt hierarchy is behavioural design rather than authorization, and a fabricated-quote example is included. |
| **CP-21** | `content/ai-mlops.md` | Quantization is qualified: lower precision reduces storage/bandwidth, while latency/throughput gains depend on weight-only vs activation quantization, kernels, hardware, shapes, dequantization, and workload mix; quality and end-to-end measurement are required. |
| **CP-22** | `content/ai-mlops.md` | Shadow agents must use mocked/disabled writes or a separate non-production environment; duplicated tool calls, secrets/PII handling, and success evaluation without authoritative production writes are covered. |
| **CP-23** | `scripts/sources/ai-interview-questions.md`, regenerated `src/content/questions.generated.json` | The deep-learning answer and red flags remove/qualify SwiGLU as a targeted vanishing-gradient remedy and centre diagnosis, residuals, normalization, initialization, and gradient inspection. |
| **CP-25** | `content/ai-inference-distributed.md` (cross-checked in `content/ai-inference-kv-cache.md`) | Normal KV-head sharding reduces per-rank KV while aggregate KV is unchanged; replication and DP-attention are separate layouts, head divisibility is an engine/layout constraint, and a numeric memory check is included. |
| **CP-26** | `content/ai-inference-scheduling-concurrency.md` | The 4K roofline is recomputed: batch 97 at 4,000 tokens is about 51 FLOP/byte, not ~300, and the stated layout cannot reach the ridge at that context; the 1K arithmetic is retained. |
| **CP-27** | `content/ai-inference-napkin-math.md`, aligned with `content/ai-inference-life-of-a-call.md` | TTFT is defined as arrival-to-first-token and includes queueing; duplicate queue terms are removed from end-to-end and Little's Law formulas, and client-visible versus engine-stage boundaries are labelled. |
| **CP-28** | `content/ai-inference-system-design.md` | The 500-user case uses an explicit joint prompt/output distribution and means instead of p50-as-mean/p95-as-capacity; demand, concurrency, KV, ceiling, cost, and verdict are recomputed, with percentiles labelled as such. |
| **CP-29** | `content/ai-inference-system-design.md` | Residency uses total parameters while weight traffic follows the union of touched experts (below total at small batch), aligned with the dense/sparse/MoE chapter. |
| **CP-30** | `content/ai-inference-kv-cache.md` | Prefix caching is separated into direct effects (prefill compute, KV writes) and indirect, workload-dependent TPOT effects, with the measurements needed to attribute a change. |
| **CP-31** | `content/ai-inference-kernels-quantization.md` | Weight-only and W8A8 quantization are distinguished; TPOT/TTFT claims are tied to a benchmark or explicit bottleneck analysis rather than a universal rule. |
| **CP-32** | `content/ai-inference-cluster-fleet.md` | PCIe is described as a slower collective fallback, not an incapable transport; NVLink/RDMA guidance is preserved. |
| **CP-33** | `content/ai-inference-distributed.md` | The bubble formula is scoped as a GPipe-style training microbatch approximation, with assumptions and the autoregressive decode token path explained separately. |
| **CP-34** | `content/ai-inference-observability-profiling.md` | First-token logits come from prefill; post-prefill sampling, detokenization, buffering, and delivery are named, and "first decode" is removed as a stage label. |
| **CP-35** | `content/ai-inference-practice-interviews.md`, aligned with `content/ai-inference-scheduling-concurrency.md` | Chunked prefill is explained as protecting running streams' ITL while possibly lengthening the new prompt's TTFT, with the SLO tradeoff and measurement plan. |
| **CP-36** | `content/ai-inference-kv-cache.md` | Full `prompt + max_new_tokens` reservation is presented as one conservative policy and compared with incremental allocation, watermarks, admission estimates, and preemption, with a numeric decision example. |
| **CP-37** | `content/ai-staff-llm-inference.md`, `src/content/tracks/ai.json` | The prefill/decode shorthand is qualified everywhere it is summarized: sufficiently large prefill is typically compute-bound, small-batch decode is usually bandwidth-bound, and kernel/context/batch/communication/runtime can change the bottleneck. |
| **CP-38** | `src/content/tracks/ai.json` | The guided per-token KV claim now distinguishes quantization/eviction/paging from GQA/MQA/MLA and windowed/recurrent architectures and states which reduce intrinsic per-token state, consistent with the 70B GQA example. |
| **CP-39** | `content/ai-inference-practice-interviews.md`, `content/ai-inference-napkin-math.md`, `labs/ai/inference-load-test/` | The dangling load-test reference resolves to a deterministic open/closed-loop generator with mixed synthetic trace, offered vs achieved rate, timeout-inclusive goodput, versioned sample output, and assertions. |

### Wave 2 — additions and expansions (AP-01..AP-26)

Seventeen new archive-only AI chapters were authored (AP-01..AP-10, AP-13, AP-21..AP-26), and nine expansion cases (AP-11, AP-12, AP-14, AP-15..AP-20) added optional sections to existing notes, companion labs, or both. All are registered in the catalog and curriculum: 17 new topics, two new AI sections (Foundations: Math, Data & Classical ML; Specialist Tracks), and three new AI stages (`ai-math-data`, `ai-specialists`, and `ai-eval-primer`, the last added by RP-01).

| Case | Deliverable / targets | Implemented change |
| --- | --- | --- |
| **AP-01** | `content/ai-math-foundations.md` (new) | Role-aware math/stats foundations: vectors/matrices, SVD/eigen, gradients/Jacobians, Bayes, distributions, MLE/MAP, entropy/KL/cross-entropy, covariance/CUPED, numerical intuition; hand-checkable derivations and practice links. |
| **AP-02** | `content/ai-experimentation-causal-inference.md` (new) | Estimands, sampling/CIs, power/MDE, paired and clustered designs, non-inferiority, multiple comparisons, sequential tests, novelty/interference, selection bias and quasi-experiments, with a worked AI/LLM online decision and limitations. |
| **AP-03** | `content/ai-data-centric.md` (new) | Annotation taxonomies, agreement/adjudication, active learning, weak supervision, hard negatives, provenance/rights, feedback selection bias, synthetic data validation, decontamination, a documented-lineage dataset, and an audit checklist. |
| **AP-04** | `content/ai-responsible-ai.md` (new); link from `content/ai-safety.md` | Representation/measurement bias, subgroup and intersectional evaluation, incompatible fairness criteria, automation bias, meaningful review, accessibility, appeals/redress, documentation, audit ownership, risk-tiered governance, dated legal snapshots, and a worked review/redress scenario. |
| **AP-05** | `content/ai-ml-system-design.md` (new) | Repeatable decision-system framework plus fraud/risk, anomaly detection, and forecasting/delayed-label cases; splits, feature pipelines, backtesting, thresholds/reviewer capacity, drift, feedback loops, fallbacks, and retrospective holdouts. |
| **AP-06** | `content/ai-ranking-recommenders.md` (new) | Candidate generation, negative sampling, rankers/features, cold start, diversity, calibration, position/popularity bias, exploration, feedback loops, offline/online evaluation, and a worked two-stage design with delayed labels. |
| **AP-07** | `content/ai-multimodal-document-voice.md` (new) | OCR/layout, VLMs, image/video retrieval, ASR/diarization/TTS, cross-modal grounding, modality datasets/metrics, token and latency budgets, streaming audio, barge-in, jitter, and attributed document/voice traces. |
| **AP-08** | `content/ai-reasoning-post-training.md` (new); link from `content/ai-llm-fundamentals.md` | SFT/preference/verifier-RL distinctions, outcome/process rewards, RLVR concepts, best-of-N/verifier-guided selection, test-time compute, distillation, reward hacking, and quality-cost-latency evaluation with dated primary references. |
| **AP-09** | `content/ai-pretraining-distributed-training.md` (new) | Data mixtures/token budgets, scaling-law limits, DDP/FSDP/ZeRO/TP/PP, mixed precision and optimizer memory, a worked 7B/8-GPU placement example, checkpoint/recovery, MFU, and measured training throughput. |
| **AP-10** | `content/ai-product-human-oversight.md` (new); backlinks in `content/ai-system-design.md` | Decision support vs autonomy, evidence presentation, uncertainty/abstention UX, editable approval, reviewer ergonomics, partial/failure states, appeal/redress, adoption, product metrics, and a usability/oversight evaluation. |
| **AP-11** | `content/ai-rag.md` | Optional advanced section on late interaction (ColBERT-style MaxSim) and domain-adapted retrieval with hard negatives: quality/storage/latency/index-update comparison, illustrative arithmetic, experiment plan, and no universal-best claim. |
| **AP-12** | `content/ai-rag.md` | Optional advanced section on GraphRAG/knowledge-backed evidence chains: when entity/relation graphs and community summaries help, provenance/ACLs, construction/maintenance cost versus baselines, and stale/conflicting/deleted-node behaviour. |
| **AP-13** | `content/ai-ssm-hybrid-architectures.md` (new) | SSM/hybrid vs attention on state size, recurrence/prefill, retrieval/copying, kernels, memory, and task evaluation; worked serving-state example; no linear-cost or attention-replacement overclaim. |
| **AP-14** | `content/ai-fine-tuning.md` | Dated preference-optimization variant selection (DPO/IPO/KTO/ORPO/SimPO/CPO, with RLHF/PPO and verifier-based RL context), data-shape guidance, stability/eval difficulty, and a synthetic selection scenario. |
| **AP-15** | `content/ai-agent-harness.md`; `labs/ai/durable-streaming/` | Streaming and durable-execution guide: run/step/event IDs, cursors, heartbeats, cancellation races, fragmented tool arguments, replay/backfill, UI dedupe, and commit-before-checkpoint recovery; companion 49-test lab. |
| **AP-16** | `content/ai-agent-harness.md`; `labs/ai/context-memory/` | Context/memory engineering: per-slot token accounting, compaction with provenance, contradiction/supersession, TTL/deletion, tenant-scoped caches, stale/injected-memory evals, and long-horizon quality/cost/latency versus baseline; companion 44-test lab. |
| **AP-17** | `content/ai-mcp.md`; `labs/ai/mcp-identity-streaming/` | Remote MCP identity/lifecycle guide covering the current `2026-07-28` revision and the legacy `2025-06-18`/`2025-11-25` eras, plus the legacy-line lab (61 tests) with discovery/PKCE/resource checks, step-up consent, revocation, token-passthrough refusal, replay, subject+actor audit, and roots-not-a-boundary. |
| **AP-18** | `content/ai-agent-harness.md`; `labs/ai/sandbox-drills/` | Sandbox assurance attack cases (path/symlink escape, process/memory, egress/DNS/metadata, secret exfiltration, artifact export), cleanup/containment, container-vs-stronger-isolation tradeoffs, and residual-risk/host-control records; companion 31-test lab. |
| **AP-19** | `content/ai-agents-workflows.md`; `labs/ai/multi-agent-coordination/` | Multi-agent task/artifact contracts, orchestration vs handoffs, budget/permission propagation, cancellation trees, joins/timeouts, fencing/dedupe, correlated verifiers, a single-vs-multi experiment, and a version-aware MCP-vs-A2A comparison; companion 41-test lab. |
| **AP-20** | `content/ai-langchain.md`; `labs/ai/langgraph-production/` | Version-pinned December 2026 LangChain/LangGraph snapshot: typed tools, StateGraph reducers, checkpointer, interrupt/resume, model-independent write authorization, idempotent side effects, stream-vs-durable events, provider differences, and a 34-test lab. |
| **AP-21** | `content/ai-multimodal-realtime-serving.md` (new) | Multimodal/realtime serving: image preprocessing and visual-token budgets, encoders/caching, multimodal prefix identity, heterogeneous batching, audio codec/token economics, ASR/TTS boundaries, jitter/barge-in/cancel, realtime SLOs, and VLM/audio latency budgets. |
| **AP-22** | `content/ai-constrained-structured-decoding.md` (new); `labs/ai/structured-output/` | Schema/grammar compilation and caching, token masks/trie/FSM, heterogeneous schemas, speculation/chunked scheduling, validity-vs-latency/throughput, streaming partial objects, bounded repair/fallback, and a deterministic 43-test structured-output lab. |
| **AP-23** | `content/ai-multi-lora-serving.md` (new) | Base-plus-adapter memory ledger, GPU/CPU residency and hot-swap/cold-load, routing/batching/kernels, quotas, cache identity/isolation/deletion, warm/cold capacity arithmetic, and wrong-adapter/leaked-cache/cold-load failure cases. |
| **AP-24** | `content/ai-sla-error-budgets.md` (new) | SLI/SLO/SLA distinctions, timeout/rejection/error denominators, multi-window burn rates, tenant-tier degradation, goodput vs contractual measurement, N+1 availability cost, and worked month arithmetic. |
| **AP-25** | `content/ai-unknown-output-scheduling.md` (new); scenarios for `labs/ai/inference-simulator/` | Output-length estimation/adaptive reservation, deadline-aware admission, KV sharing/COW/dedupe, best-of-N/beam/tree fan-out, speculation interaction, fairness/cost, and S1–S4 simulator scenarios aligned with the LP-06 README's actual scenarios. |
| **AP-26** | `content/ai-quality-cascades.md` (new) | Worked quality-aware cascades linking system design, evaluation and inference optimization: escalation rate, quality by route/slice, TTFT/latency, fallback capacity, cost per successful outcome, threshold uncertainty, changed-traffic sensitivity, and benchmark-comparison statistics. |

Cross-links were added to existing notes for the new/changed chapters: ML Fundamentals, Deep Learning, Evaluation, and MLOps (AP-01/AP-02/AP-05/AP-06/AP-09/AP-14), Safety (AP-04), AI System Design (AP-05/AP-06/AP-10/AP-21/AP-26), LLM Fundamentals (AP-08), RAG (AP-11/AP-12), and Fine-Tuning (AP-14).

### Wave 3 — executable labs and question taxonomy (LP-01..LP-08 + companions; RP-02)

**Executable labs.** All eight recommended labs and all seven companion labs exist under `labs/ai/` — 15 lab directories in total, indexed in `labs/README.md` with commands and a 24 December 2026 verification snapshot. Every lab is CPU-only and deterministic (Node v22.22.1 built-ins, ESM `.mjs`, fixed seeds/simulated clocks), labels synthetic or simulated output, and has a README with purpose, target role/level, prerequisites, time budget, exact commands, expected results, rubric/required evidence, and residual limitations.

| Lab ID(s) | Path | Tests | Companion to / evidence focus |
| --- | --- | ---: | --- |
| **LP-01** | `labs/ai/classical-ml-baseline/` | 92 | Classical ML baseline, leakage-safe splits, calibration/threshold under capacity, drift/slices, ship/no-ship + error-slice memos, leaky negative variant. |
| **LP-02** | `labs/ai/dl-llm-mechanics/` | 71 | From-scratch gradient checks, optimizer/known answers, causal attention + KV reuse, memory arithmetic, tokenizer/decoding fixtures, broken implementations. |
| **LP-03** | `labs/ai/eval-statistics/` | 33 | Paired/independent/tenant-clustered intervals, slices, contamination flip, judge calibration/disagreement, release decision, wrong-method comparison. |
| **LP-04** | `labs/ai/rag-debugging/` | 16 | BM25/dense/hybrid harness, stale/deleted/conflicting/multi-hop/table/unauthorized traces, ACL canaries, abstention, citation checks, first-causal-layer report. |
| **LP-05** | `labs/ai/agent-fault-injection/` | 14 | Write-ahead intent/outbox, approvals/edit/scoped approve, timeout-after-commit, crashes before/after intent, duplicates, lease/fencing, injection, identical legitimate actions. |
| **LP-06** | `labs/ai/inference-simulator/` | 27 | Reservation, best-of-N fan-out, fairness/deadlines, steady-state scenarios (S1–S4), TTFT/ITL/goodput, KV high-water, seed/rollback comparisons; supports AP-25/AP-26. |
| **LP-07 + AP-17** | `labs/ai/mcp-identity-streaming/` | 61 | Legacy-line MCP lifecycle (`2025-06-18` with `2025-11-25` step-up), discovery/PKCE/resource checks, revocation, token-passthrough refusal, reconnect/replay, subject+actor audit. |
| **LP-08 + AP-18** | `labs/ai/sandbox-drills/` | 31 | Disposable mock sandbox path/symlink escape, egress/DNS/metadata, secrets, artifact export, process/memory limits, cleanup, residual-risk and host-control record. |
| **CP-10** | `labs/ai/coding-fragments/` | 70 | Split/metrics/retrieval/batching/softmax/attention/retry contracts, fixtures, known answers, broken legacy artifacts, directory/README linked from Coding Interviews. |
| **CP-39** | `labs/ai/inference-load-test/` | 12 | Open/closed-loop generator, offered vs achieved rate, timeout-inclusive goodput, TTFT/TPOT arithmetic, versioned synthetic sample output and assertions. |
| **AP-15** | `labs/ai/durable-streaming/` | 49 | Event-log reconnect/replay, fragmented tool arguments, unknown outcomes, commit-before-checkpoint recovery, broken client. |
| **AP-16** | `labs/ai/context-memory/` | 44 | Slot accounting, supersession, TTL/deletion, tenant cache isolation, stale/injected-memory evals, long-horizon quality/cost/latency vs no-memory baseline. |
| **AP-19** | `labs/ai/multi-agent-coordination/` | 41 | Single-agent vs coordinated experiment (fixed seed), budget attenuation, cancellation trees, join deadlines, fencing/dedupe, correlated-verifier failure. |
| **AP-20** | `labs/ai/langgraph-production/` | 34 | Pinned LangGraph-style graph, typed tools, model-independent authorization, checkpoint/interrupt/resume, crash matrix, provider differences. |
| **AP-22** | `labs/ai/structured-output/` | 43 | Schema→mask compiler, prefix-closed token masks, streaming partial objects, compile cache, bounded repair/fallback, simulated load outcomes, broken cases. |
| **Total** | **15 labs** | **638** | All 15 suites exit 0 with 0 failures; totals match the `labs/README.md` verification snapshot (24 December 2026). |

**RP-02 — question metadata, families, and coverage.** Implemented in `docs/ai-question-taxonomy.md`, the two raw banks under `scripts/sources/`, `scripts/extract-questions.mjs`, the regenerated `src/content/questions.generated.json`, `scripts/validate-content.mjs` question pins, `src/studio/types.ts`, `content.ts`, `mock.ts`, `reference.ts`, `AnswerPage.tsx`, `InterviewPage.tsx`, `MockSession.tsx`, and the question-model section of `docs/content-model.md`. Stable IDs and existing prose were preserved; optional metadata (`Domain`, `Format`, `Roles`, `Family`, `Variant of`) was added and the extractor/validator derive and re-check the shared L1–L4 rubric. Coverage added: **17 bank questions** — primary Q46–Q50, Prompt 4–Prompt 7, Q51–Q55 (14) and production Track 6 Q26–Q28 (3) — taking the bank to **62 primary + 28 production = 90**, with **130 unique IDs** (40 authored + 90 bank), **7 scenario families** (`refund-idempotency`, `cross-tenant-leakage`, `llm-judge-calibration`, `fallback-degradation`, `rollback-bundles`, `kv-capacity-math`, `structured-output-streaming`), one canonical per family, and family-aware mock selection (one member per family per round). The current bank distribution is 11 L1 / 37 L2 / 25 L3 / 17 L4; formats are explain 44, design 22, incident 7, behavioral 6, trace-debug 4, derive 3, project-deep-dive 3, code 1. `hands-on-lab` remains reserved and unused.

### Wave 4 — curriculum, ownership, and study plan (RP-01, RP-03, RP-04)

| Case | Target files | Implemented change |
| --- | --- | --- |
| **RP-01** | `content/ai-interview-prep.md`, `src/data/curriculum.json`, `src/data/curriculum.ts`, `src/data/topics.ts`, `scripts/validate-content.mjs`, `scripts/validate-curriculum.mjs`, `scripts/derive-curriculum.mjs`, `docs/content-model.md`, `README.md` | The core path now places an evaluation/safety primer before prompting/RAG/tool autonomy, makes evaluation/safety/coding recurring project-stage threads, and treats MCP/LangChain/inference as role-specific detours; five role routes (AI/LLM Engineer, ML Engineer, Applied Scientist, Full-stack + AI, Inference/Platform) were added. Curriculum: 125 entries / 29 stages across 7 disciplines; AI has 9 stages (`ai-start`, `ai-math-data`, `ai-foundations`, `ai-eval-primer`, `ai-apps`, `ai-quality`, `ai-inference`, `ai-interview`, `ai-specialists`), with prerequisites earlier in the track and acyclic; 21 studio-backed / 104 archive-backed; 46 related pairs; hub agreements preserved (HLD 27 designs, AI 14 inference chapters + overview, LLD 4 problems). |
| **RP-03** | `content/ai-*.md` (all AI notes except the roadmap/study-plan owners), with link fixes across notes | Applied the section 9.3 ownership map: Transformer mechanics canonical in Deep Learning, classical metrics in ML Fundamentals, RAG-eval definitions in Evaluation, injection/tool security in Safety, SFT/RLHF/DPO in Fine-Tuning, agent/workflow choice in Agents & Workflows, durable idempotency in Agent Harness, open-loop testing in Observability, and one versioned 70B/500-user **assumptions ledger L1** in Napkin Math (checked 24 December 2026) that later inference chapters reuse and explicitly deviate from. Rapidly changing engine, speculative-decoding, and serving-framework inventories moved into dated optional appendices (`ai-inference-engine-surgery.md`, `ai-inference-scheduling-concurrency.md`, `ai-inference-dense-sparse-moe.md`; snapshots checked 24 December 2026); duplicate explanations were shortened to recaps plus application examples, and internal links/anchors were fixed without deleting substantive coverage. |
| **RP-04** | `content/ai-study-plan.md`, `content/ai-interview-prep.md` (cross-link), `src/content/tracks/ai.json`, `src/data/curriculum.json` (`ai-data-centric` re-backed to studio), `scripts/validate-content.mjs`, `scripts/validate-curriculum.mjs`, `docs/content-model.md`, `README.md`, `labs/README.md` | Study plan now opens with a role diagnostic and route mapping, treats the one-week ML/DL/LLM block as review rather than from-zero mastery, maps question IDs and lab deliverables to each week, starts behavioral evidence in week 1, adds Project 0 (classical ML baseline/decision artifact) and Project 4 (serving/capacity), and adds coding/debugging + optional inference rows to the final readiness scorecard. Added one complete guided lesson, **Data before models: labels, feedback, and leakage** (topic `ai-data-centric`, 2 retrieval checks, 6 recall cards, 2 authored prompts `q-data-centric-ai-1`/`q-data-centric-ai-2`), and `labs/README.md` with lab index, commands, expected results, and the 24 December 2026 verification snapshot. Final pins: 20 lessons, 40 authored questions, 117 cards, 21 studio-backed (19 lesson-backed + 2 bank-backed), 104 archive-backed, 130 unique IDs. |

### Verification actually run (24 December 2026)

- `npm run validate` — **passed all four gates**. Content: `5 tracks, 20/20 lessons, 40 authored questions, 117 cards`; `Extracted bank: 90 questions`; `Full-notes archive: 125 notes (122 content + 1 graph + 2 bank sources)`; `Reference topics: 125 (21 studio-backed: 19 lesson-backed + 2 bank-backed; 104 archive-backed)`; "Content is valid." LLD: `LLD notes validation: PASS` (5 notes; Python/C++ appendices match sources). HLD: `HLD design-note validation passed: 27 design notes + framework + overview; 29 catalog topics in the Real-World Interview Questions section` (shape/links only; the validator does not judge factual accuracy or Mermaid rendering). Curriculum: `125 entries across 7 disciplines / 29 stages; 21 studio (19 lesson + 2 bank) + 104 archive; backlog now/next/later = 21/51/32; targets reference/cards/drill/lesson/bank = 8/25/63/27/2; 46 related pairs; hub agreements: HLD 27 designs, AI 14 chapters + overview, LLD 4 problems`.
- `npm run derive:curriculum` — ran cleanly; source evidence reported `35 followups: 35 claimed, 35 confirmed, 0 mismatched`; `qa: 52 claimed, 52 confirmed, 0 mismatched`; `code: 5 claimed, 5 confirmed, 0 mismatched`; `mismatches: none`.
- `npm run extract:questions` — run twice; `src/content/questions.generated.json` stayed byte-identical (SHA-256 `90bb3a73003ffda26e06b428a9e9d2c6ee2061cdca511e4e0ee2c8cfad942ef3`), extracting 90 questions with 7 families and the level/formats counts quoted above.
- `npm run lint` — `tsc --noEmit` passed. In the final docs/status pass the only TypeScript edits were the two comment-only count fixes in `src/studio/MapPage.tsx` and `src/studio/StudioApp.tsx`; all other TypeScript/TSX changes in the working tree are the earlier RP-01/RP-02/RP-04 and wave edits (`types.ts`, `content.ts`, `mock.ts`, `reference.ts`, `curriculum.ts`, `topics.ts`, the Answer/Mock/Reference pages, etc.) and were covered by the same lint run.
- `npm run build` — succeeded: **207 assets / 146 JS**; entry JS `index-JYjpO1oB.js` 1,487.28 kB (443.03 kB gzip), entry CSS `index-GdJoSpFn.css` 415.08 kB (71.69 kB gzip). The build was re-run after the final content edits (`content/ai-unknown-output-scheduling.md`, plus the role/level/prerequisites headers added to `content/ai-data-centric.md` and `content/ai-responsible-ai.md`, 24 December 2026); the README/content-model build lines were updated from the RP-04 snapshot `index-pHeNiK-s.js` to this hash (intermediate builds `index-_QAKFxxe.js`, then `index-3-LFHe53.js`; a final consistency pass over `content/ai-inference-optimization.md`, `content/ai-inference-distributed.md` and `content/ai-inference-kv-cache.md` produced the current `index-JYjpO1oB.js`).
- **Lab tests** — every documented lab test command was run from the repository root: **638/638 tests passed across 15 suites, 0 failures** (per-lab counts are in the table above and match `labs/README.md`). The deeper evidence/demo commands are documented per lab README and in the `labs/README.md` verification snapshot.
- `git diff --check` — clean (no whitespace errors).
- Counts in this document, `docs/ai-question-taxonomy.md`, `docs/ai-reference-implementation-plan.md`, `README.md`, and `docs/content-model.md` were checked against the validator/extractor output. No commits were made during the multi-agent implementation; the working tree was left for the lead's final review.
- **Final pre-commit review (25 December 2026):** the lead re-ran `npm run validate`, `npm run derive:curriculum`, `npm run lint`, `npm run build`, byte-identical question extraction, all 15 lab suites (**638/638 passed**), and `git diff --check`. Runtime integration review found one fallback defect: `mockEligiblePool` could reintroduce long timed prompts when a mixed track had fewer short prompts than the requested round. [Mock selection](../src/studio/mock.ts) now keeps any nonempty short-form pool and reduces the actual round length instead; only an all-long-form track uses the unfiltered fallback. A Vite-loaded regression check verified mixed short/long pools, all-long-form fallback, empty input, and 40 repeated mixed-track selections; `npm run lint` and `npm run build` were re-run successfully after the fix. Final entry JS: `index-CSny8YbO.js` (1,487.26 kB / 443.02 kB gzip); CSS remains `index-GdJoSpFn.css` (415.08 kB / 71.69 kB gzip).

### Known residual gaps and limitations

- **No real GPU, hosted-model, or production measurements.** All 15 labs use synthetic/simulated, CPU-only fixtures and deterministic fake models/tools; LP-01's tabular data, costs, review fractions, and metrics are synthetic; simulator/load-generator outputs are illustrative, not benchmarks. Worked numbers in the chapters are labelled illustrative arithmetic under stated assumptions. Nothing in the lab kit should be quoted as measured hardware, provider, or production evidence.
- **MCP revision scope.** AP-17's guide (`content/ai-mcp.md`) covers the current `2026-07-28` revision (checked 24 December 2026) alongside the legacy `2025-06-18`/`2025-11-25` eras. The LP-07/AP-17 lab (`labs/ai/mcp-identity-streaming/`) deliberately models the legacy `2025-06-18` handshake line with `2025-11-25` step-up consent and explicitly does **not** claim `2026-07-28` compliance; a `2026-07-28` lab branch remains a follow-up. Both guide and lab disclose this.
- **RP-02 coverage gap (two §8.4 suggested question types).** Two suggested types were **not** added as new bank question records: (1) diagnosing label disagreement and choosing an adjudication/versioning policy; (2) evaluating content moderation across false positives, over-refusal, language, and subgroup slices. Related coverage exists in Q33 (judge risks/bias), Q47 (trace/versioning context), AP-03 (annotation, adjudication, label versioning), AP-04 (moderation, over-refusal, subgroup/intersectional evaluation), AP-05 (reviewer capacity and decision policy), and LP-03 (judge calibration/disagreement), but adding standalone bank questions for those two types remains a recommendation. The other seven §8.4 types were added (Q46–Q50, Prompt 4–7, Q51–Q55, Q48).
- **Senior-weighted level balance.** Family progressions were consolidated and 17 questions added, but no new L1/Core questions were added: the 90-question bank is **11 L1 / 37 L2 / 25 L3 / 17 L4**. Balancing Core/L1 coverage remains a recommendation (the Phase 3 checklist item is left unchecked).
- **Guided lessons remain partial.** RP-04 added one new guided lesson (Data-Centric AI). Guided lessons for prompting/tool contracts, safety/threat modeling, and practical coding/debugging were not added; those chapters remain archive-only, and the Phase 2 item is left unchecked. AI now has 6 guided lessons / 6 lesson-backed topics, 2 question-bank-backed topics, and 44 archive-only topics.
- **Lab linking.** Lab→reference and lab→week mapping is in place (`labs/README.md`, lab READMEs, study plan), and the readiness scorecard names lab evidence. A per-lab link to specific lesson recall checks and a dedicated spoken project-defense prompt for every lab were not added; recall/card assignments stay at week level, and spoken defense is covered by the study plan's project "Proof of skill" statements and lab rubric questions. The Phase 2 linking item is left unchecked.
- **No consolidated answer-key appendix.** Worked calculations and common-wrong-answer guidance were added across the corrected inference/system-design sections, and LP-02 has `KNOWN_ANSWERS.md` with LP-03 `wrong-methods.mjs`; there is no single standalone answer-key appendix. The Phase 0 item is left unchecked.
- **Mermaid and visual verification.** New Mermaid diagrams render through the restored reader, but they were not machine-rendered/visually verified in this pass; the validation gates check links, anchors, and editorial shape, not diagram rendering or factual accuracy.
- **Version-sensitive claims.** Protocol, framework, provider, hardware, engine, and legal snapshots are dated/pinned (for example MCP checked 2026-12-24, engine appendix snapshot 24 December 2026, LangChain/LangGraph December 2026 snapshot, legal snapshots in AP-04) and cite primary references, but were not live-reverified against every upstream source in this pass; re-check before quoting. An independent factual audit of every benchmark/reference claim was not performed by the docs pass.
- **Historical line numbers.** Line-number citations in sections 3–4 and inside the section 12 prompts refer to the pre-edit baseline and may be stale; navigate by section heading/anchor or search rather than line number.
- **Long reference design rounds.** The production bank's two long design rounds (`Design Round 1: Enterprise LLM Gateway`, `Design Round 2: Durable Agent Execution Platform`) remain full prose walkthroughs and are intentionally not extracted as question records; Track 6 (Q26–Q28) and Prompt 4–7 represent timed staff/design formats (documented in `docs/ai-question-taxonomy.md`).
- **Lab design-rule exceptions.** Not every lab includes a deliberately broken code artifact: LP-06 and CP-39 are simulator/load-test critique labs, while most other labs include broken implementations, wrong-method comparisons, broken traces/configs, or injected faults; every lab records residual limitations and at least one negative result or explicit limitation.

---

## 1. Executive assessment

The AI collection is a strong **senior AI/LLM engineering and production-inference reference**, particularly for RAG, evaluation, safety, agents, reliability, and serving economics. Its best material teaches candidates to reason from constraints, establish baselines, inspect failures, and make tradeoffs rather than recite framework terminology.

It is **not yet a balanced end-to-end AI/ML interview curriculum**. The main opportunities are:

1. Correct a small but important set of unsafe instructional examples, overclaims, and quantitative errors.
2. Add dedicated coverage of statistics, experimentation, data-centric AI, responsible AI, and classical ML application/system-design families.
3. Convert strong written exercises into reproducible labs with fixtures, tests, expected outputs, and reference evidence.
4. Create clearer role-specific study paths and a shared difficulty taxonomy for questions and mocks.
5. Reduce duplication and make evaluation, safety, and coding continuous parts of the learning path.

**Status (24 December 2026):** all five opportunities have been acted on — CP-01..CP-39 corrected the unsafe examples, overclaims, and calculations; AP-01..AP-10, AP-13, and AP-21..AP-26 added the foundation and specialist chapters (with AP-11/AP-12/AP-14/AP-15..AP-20 as expansions and companion labs); LP-01..LP-08 plus companion labs turned the exercises into 15 tested labs; RP-01 and RP-02 added role paths, the shared rubric, metadata, questions, and families; and RP-03/RP-04 consolidated ownership and integrated the study plan. This assessment remains the baseline review record; see the [implementation log](#implementation-log) and [known residual gaps and limitations](#known-residual-gaps-and-limitations).

**Do not prioritize another general inference chapter.** Scheduling, continuous batching, speculative decoding, prefill/decode disaggregation, admission control, SLO/goodput, cost, and fault tolerance already have substantial coverage. New inference material should target the specific omissions identified in section 6.

> **Remediation prompts:** section 12 provides a task prompt for every correction case (**CP**), proposed content addition (**AP**), executable lab (**LP**), and restructuring item (**RP**). Use the shared prompt contract in section 12.1 with one case at a time.

### Recommended first five moves

| Order | Action | Intended result |
| --- | --- | --- |
| 1 | Fix the high-priority examples and calculations in section 4. | Learners no longer copy unsafe side-effect behavior or incorrect arithmetic. |
| 2 | Add Statistics & Experimentation, Data-Centric AI, and one classical ML system-design chapter. | The advertised ML Engineer and Applied Scientist paths become credible rather than primarily LLM-oriented. |
| 3 | Package the six core labs in section 7 with tests and reference outputs. | Practice measures implementation and diagnosis, not only polished verbal answers. |
| 4 | Reorder the roadmap, add role paths, and normalize question levels/families. | Learners receive appropriate breadth and progression for their target role. |
| 5 | Add multimodal and other role-specific expansions after the foundations and labs are sound. | Breadth grows without weakening the core curriculum. |

All five moves were carried out in the implementation pass; the table is kept as the original sequencing rationale.

---

## 2. Scope and current content shape

The review covered:

- All **33 AI Markdown notes under `content/`**, including the complete 15-part inference book and the staff inference guide.
- Both raw question-bank notes under `scripts/sources/`.
- The generated AI question bank and the guided AI lesson content.
- The AI roadmap, study plan, curriculum ordering, and the structured/archive content model.

### Baseline learning-surface observations (pre-implementation)

- The AI catalog has **35 topics**, of which **15 belong to the inference book**. The staff inference guide is additional inference-specialist material outside those 15.
- Only **five AI topics have guided lessons**: production RAG, evaluation loops, agents versus workflows, life of an LLM call, and KV cache.
- Two further AI topics are question-bank-backed; the remaining **28 AI topics are archive-only**.
- The five guided lessons provide **10 authored prompts, 10 retrieval MCQs, and 30 recall cards**.
- There are no guided lessons dedicated to ML fundamentals, deep-learning fundamentals, prompting/tools, fine-tuning, safety, or behavioral interviews.
- The generated bank has **73 questions = 48 general-bank items + 25 production scenarios**. The general bank's 48 items comprise 41 numbered questions, three system designs, and four behavioral blueprints.
- The generated question mix is **11 Core / 54 Senior / 8 Staff**.
- Written staff-inference scenarios and some substantial design rounds are not represented in the generated practice pool.

The central issue was therefore not simply article count. It was **coverage balance, guided accessibility, and the type of evidence learners are asked to produce**.

### Final state (24 December 2026)

- **Catalog.** **125 topics** across 7 disciplines: Basics (3), DSA (10), LLD (7), Frontend (10), HLD (42), AI (52) and Career (1). AI is **52 topics across eight sections** (Start Here 2, Foundations: Math, Data & Classical ML 4, Model Foundations 4, LLM Apps & Agents 6, Quality & Production 5, Learning: AI Inference Infra 15, Interview Practice 4, Specialist Tracks 12). The baseline 35 AI topics grew by **17 new chapters**: 4 in the new **Foundations: Math, Data & Classical ML** section (AP-01/AP-02/AP-03/AP-05), 1 in Quality & Production (AP-04 Responsible AI), and 12 in the new **Specialist Tracks** section (AP-06..AP-10, AP-13, AP-21..AP-26). Archive backing is 125 notes = 122 `content/*.md` + 1 graph note + 2 bank sources.
- **Guided studio.** **21 studio-backed topics** — 19 lesson-backed covering all **20 lessons** (including the new Data-Centric AI lesson) and 2 AI bank-backed — and **104 archive-only topics**. The **six AI guided lessons** (production RAG, evaluation loops, agents versus workflows, life of an LLM call, KV cache, and Data-Centric AI) carry **12 authored prompts, 12 retrieval MCQs, and 36 recall cards**; the guided studio overall has **20 lessons, 40 authored questions, and 117 recall cards**. The other **44 AI topics are archive-only** (16 of the 17 new chapters plus the pre-existing archive-only AI coverage).
- **Curriculum.** **125 entries across 29 stages** and 7 disciplines. AI has **9 stages**: `ai-start`, `ai-math-data`, `ai-foundations`, `ai-eval-primer`, `ai-apps`, `ai-quality`, `ai-inference`, `ai-interview`, `ai-specialists`; the evaluation/safety primer is a distinct stage before apps. Backlog now/next/later = 21/51/32; practice targets reference/cards/drill/lesson/bank = 8/25/63/27/2; 46 related pairs; hub agreements: HLD 27 designs, AI 14 inference chapters + overview, LLD 4 problems.
- **Question bank and taxonomy.** **90 bank questions = 62 primary + 28 production** (the general bank has 55 Q&A items, including 9 behavioral/project-deep-dive records, plus 7 design prompts; the production bank has 25 scenarios + 3 Track 6 timed staff records). **130 unique question IDs** across 40 authored + 90 bank. RP-02 metadata: 10 domains, 9 formats, one shared L1–L4 rubric, 7 families; distribution **11 L1 / 37 L2 / 25 L3 / 17 L4**; formats explain 44, design 22, incident 7, behavioral 6, trace-debug 4, derive 3, project-deep-dive 3, code 1; `hands-on-lab` remains reserved/unused. See [AI question taxonomy](ai-question-taxonomy.md).
- **Executable labs.** **15 deterministic CPU-only labs** under `labs/ai/`: LP-01..LP-08, CP-10, CP-39, and AP-15/AP-16/AP-17/AP-18/AP-19/AP-20/AP-22 companions. See [the lab kit index](../labs/README.md).
- **Remaining coverage shape.** The review's written staff-inference scenarios are represented as timed records (production Track 6 Q26–Q28) and Prompt 4–7; the two long reference design rounds remain prose walkthroughs by design. Two §8.4 question types were not added as bank records, guided lessons remain partial, and level coverage remains senior-weighted — see [known residual gaps and limitations](#known-residual-gaps-and-limitations).

---

## 3. Strengths to preserve

**Status (24 December 2026):** the strengths below were preserved through the corrections and expansions. The CP/RP-03 edits retain the same baseline-measure-failure-tradeoff discipline, the new chapters use it, and the 15 labs turn several of these practices into executable evidence. This section remains the review's "do not lose this" record; no preservation item below was dropped.

### 3.1 Evaluation as an engineering discipline

The evaluation and RAG material correctly separates indexing, retrieval, reranking, context assembly, generation, citation support, and product outcomes. It also treats LLM judges as measurement instruments that require calibration, not ground truth.

Particularly valuable content includes:

- Offline versus online evaluation and their distinct jobs: [Evaluation, lines 42–65](../content/ai-evaluation.md).
- Judge biases, human calibration, and pairwise/pointwise tradeoffs: [Evaluation, lines 164–198](../content/ai-evaluation.md).
- RAG evaluation decomposition: [Evaluation, lines 216–240](../content/ai-evaluation.md).
- Agent evaluation by final verified state rather than transcript quality.
- Statistical uncertainty and slicing: [Evaluation, lines 319–351](../content/ai-evaluation.md).

**Preserve:** baselines, held-out data, repeated trials, uncertainty, slice-level gates, failure taxonomies, and the explicit statement that offline gains do not automatically establish user impact.

### 3.2 Production RAG rather than vector-search trivia

The RAG chapter covers the operational system around embeddings:

- Source structure, provenance, chunk identity, parser versions, and permissions.
- Metadata and HNSW/IVF/PQ tradeoffs: [RAG, lines 111–138](../content/ai-rag.md).
- BM25, hybrid retrieval, RRF, and authorization on both branches: [RAG, lines 142–156](../content/ai-rag.md).
- Query rewriting, HyDE limitations, filters, and top-k controls.
- Reranking, context budgets, citation support, abstention, and conflicting evidence: [RAG, lines 187–224](../content/ai-rag.md).
- Freshness, incremental updates, deletion, cache correctness, and trace-based debugging.

**Preserve:** the distinction between recalled evidence, correct answers, supported claims, authorized evidence, and useful product outcomes.

### 3.3 Concrete security boundaries

The material generally treats model proposals and model output as untrusted. Strong examples include:

- Authenticated identity and per-resource authorization.
- Retrieval authorization before content enters model context.
- Tenant-scoped caches and memory.
- Narrow tool credentials and server-side secrets.
- Egress restrictions, output sanitization, sandboxing, and bounded execution.
- Human approval attached to a specific action and exact arguments.

See [Safety, lines 78–185](../content/ai-safety.md), [Safety, lines 205–233](../content/ai-safety.md), and the production threat-model scenarios in the question banks.

**Preserve:** deterministic authorization, least privilege, bounded blast radius, negative tests, auditability, and honest statements that prompt injection cannot be solved by a better system prompt alone.

### 3.4 Production ownership and reversible delivery

The MLOps and fine-tuning notes version the complete serving bundle: base model revision, tokenizer/template, prompts, retrieval configuration/index, tool schemas, and safety configuration. Rollback is treated as a rehearsed compatibility exercise rather than merely restoring an old application deployment.

See [MLOps, lines 151–175](../content/ai-mlops.md) and [Fine-Tuning, lines 286–311](../content/ai-fine-tuning.md).

**Preserve:** immutable artifacts, compatibility matrices, evaluated fallbacks, staged rollout, incident evidence, and explicit residual risk.

### 3.5 A coherent, resource-first inference textbook

The inference overview provides a genuine learning architecture: request path → arithmetic → gateway/engine → observability → kernels/memory/scheduling → fleets/parallelism → optimization/design/practice.

See [Inference Overview, lines 61–163](../content/ai-inference-overview.md).

The series repeatedly distinguishes illustrative lower bounds from measured behavior. Particularly useful material includes:

- Request-stage latency and resource explanations in [Life of a Call](../content/ai-inference-life-of-a-call.md).
- Weight, KV, bandwidth, concurrency, and cost calculations in [Napkin Math](../content/ai-inference-napkin-math.md).
- Open-loop testing and percentile methodology in [Observability](../content/ai-inference-observability-profiling.md).
- The toy engine and gateway/stub starting points.
- Rollout gates, admission control, cost attribution, and failure-domain analysis.

**Preserve:** explicit assumptions, units, sensitivity analysis, representative workloads, and the insistence that optimization follows profiling and evaluation.

### 3.6 Interview answers that emphasize judgment

The general and production banks consistently ask for an answer spine of outcome, mechanism, constraint, evidence, tradeoff, and residual risk. The behavioral material appropriately provides blueprints rather than invented personal accomplishments.

See [General Bank, lines 36–48](../scripts/sources/ai-interview-questions.md) and [Production Bank, lines 32–57](../scripts/sources/ai-production-interview-questions.md).

**Preserve:** scenario-first questions, follow-up twists, changed constraints, red flags, spoken structure, and honest personal attribution.

---

## 4. Correct the existing material before expanding it

These are **instructional correctness and safety issues**, not claims that this documentation repository itself executes agent side effects. They matter because candidates may copy the examples into design answers or implementations.

Each case below has a matching correction prompt in section 12.2–12.6.

Every case below is marked **Completed** and has been fixed and validated as recorded in the [implementation log](#implementation-log). Finding text and pre-edit line numbers preserve the original review baseline; line numbers may no longer match the current notes. The corresponding prompts remain in section 12 as the implementation record.

### 4.1 Agent execution, tool safety, and framework claims

| Location | Finding | Required correction |
| --- | --- | --- |
| **CP-01 — Completed.** [Agent Harness, lines 113–134](../content/ai-agent-harness.md), especially 125–130 | After `pause_for_approval`, the loop unconditionally executes the original `action`. This contradicts the reject/edit semantics at lines 357–360 and could execute a rejected or stale action. | Branch on a persisted decision. Reject must stop or transition without execution; edited arguments must be revalidated and re-authorized; execute only the exact approved intent. Re-check revocation/time limits on resume. |
| **CP-02 — Completed.** [Agents & Workflows, lines 97–105](../content/ai-agents-workflows.md) and [Agent Harness, lines 113–134](../content/ai-agent-harness.md) | Tool execution precedes state recording/checkpointing. A crash after external commit but before checkpoint can repeat the effect on resume. | Persist intent before execution; checkpoint each state transition; atomically deduplicate at the executor where possible; reconcile pending intent on recovery. The prose at Workflows 257–258 and Harness 390–393 already states the right contract. |
| **CP-03 — Completed.** Guided AI agent visuals and question material in [tracks/ai.json](../src/content/tracks/ai.json) | The same execute-before-record ordering appears in instructional content. “Task + tool + normalized arguments” can also collapse two legitimate, separately authorized business actions. | Use a persisted unique `intent_id` per authorized business action. Reuse its idempotency key only on retries of that same intent; require a new intent for a genuinely new action. |
| **CP-04 — Completed.** [LangChain, lines 348–359](../content/ai-langchain.md) | “Checkpointing lets a crashed run resume without double-refunding” overattributes safety to checkpointing. | Explain that checkpoint + write-ahead intent + downstream idempotency/dedupe + reconciliation jointly provide the guarantee. |
| **CP-05 — Completed.** [LangChain, lines 187–194](../content/ai-langchain.md), and its support example | Model-generated numeric `confidence` is used as an escalation signal in a way that can imply calibrated uncertainty. | Treat self-reported confidence as weak, uncalibrated evidence. Use citations, policy checks, validators, ambiguity, and calibrated models evaluated against labeled outcomes; never let high self-confidence bypass a gate. |
| **CP-06 — Completed.** [MCP, lines 310–332](../content/ai-mcp.md) | A diagram places filesystem/GitHub servers within the local trust boundary while the walkthrough uses a remote GitHub HTTP server. | Rename the local component to filesystem/Git, or split the local adapter and remote GitHub service and draw the network trust boundary explicitly. |

### 4.2 Coding examples and practical API behavior

| Location | Finding | Required correction |
| --- | --- | --- |
| **CP-07 — Completed.** [Coding Interviews, lines 223–265](../content/ai-coding-interviews.md) | The prose promises an overall deadline, but the retry wrapper has only per-call timeouts. `float(Retry-After)` does not support valid HTTP-date values, may throw on malformed values, and is not capped against a total deadline. | Add an end-to-end deadline; derive each attempt's timeout and delay from remaining time; handle valid or malformed headers safely; cap attempts and delay; validate `max_attempts > 0`; specify operation/idempotency semantics for POST retries. |
| **CP-08 — Completed.** [Coding Interviews, lines 101–120](../content/ai-coding-interviews.md) | `zip(y_true, y_pred)` silently ignores unmatched elements. | Validate equal lengths and a valid class count before building the matrix. Add tests for mismatched lengths, empty input, invalid labels, and zero denominators. |
| **CP-09 — Completed.** [Coding Interviews, lines 184–200](../content/ai-coding-interviews.md) | The stable-softmax snippet is a teaching fragment rather than a full edge-case implementation. | Label its preconditions or add empty/all-masked-row behavior, axis/dtype checks, and tests against a reference implementation. |
| **CP-10 — Completed.** Agent/coding material broadly | Strong snippets and practice specifications exist, but the listed tests and project artifacts are not supplied as an integrated test suite. | Package canonical sources with fixtures, assertions, reference outputs, and a clearly documented runtime/version. Keep conceptual pseudocode explicitly labeled as such. |

### 4.3 AI system design, ML, prompting, MLOps, and safety precision

| Location | Finding | Safer content |
| --- | --- | --- |
| **CP-11 — Completed.** [AI System Design, lines 118–142](../content/ai-system-design.md) | `QPS × latency` is labeled GPU capacity. The worked latency is `0.3 + 0.7 + 300/60 ≈ 6s`, not approximately 5s. Using ~3s for the subsequent concurrency figure is not reconciled. | Little's Law gives **in-flight concurrency**. Derive GPU count from measured goodput per GPU at the target SLO, batching policy, utilization, and failure headroom. Reconcile every worked value; using 6s at 35 QPS gives about 210 in flight. |
| **CP-12 — Completed.** [AI System Design, lines 138–142](../content/ai-system-design.md) | A 5:1 input/output token ratio is used to assert input cost dominance. | Compare priced input, output, retrieval, tool, and infrastructure costs explicitly. Token counts alone do not establish spend; prefix-cache savings depend on the provider/runtime. |
| **CP-13 — Completed.** [AI System Design, lines 174–183](../content/ai-system-design.md) | Exact-cache hit quality is described as “Always correct.” | Exact-key replay can still be stale, unauthorized, or originally wrong. Require a correct equivalent request under the appropriate data/index/tool/auth/policy versions and validity window. |
| **CP-14 — Completed.** [AI System Design, line 232](../content/ai-system-design.md) | A provider swap is presented as merely a configuration change behind an internal interface. | Say that the interface reduces migration work, while prompts, tool schemas, structured output, streaming semantics, quality, latency, cost, and safety still need adapters and regression evaluation. |
| **CP-15 — Completed.** [MLOps, line 224](../content/ai-mlops.md) | “Review rate × handle time = required hours” omits workload, productive utilization, peaks, and shrinkage. | Use `cases/day × review fraction × average handle hours`, then adjust for productive utilization, SLA/peak coverage, and staffing headroom. |
| **CP-16 — Completed.** [Safety, lines 153–165](../content/ai-safety.md) | “Read tools can be broad” conflicts with least privilege and exfiltration risk. | Scope both reads and writes to authenticated principal, resource, purpose, and minimum returned fields. Add stronger approval and safeguards for consequential writes. |
| **CP-17 — Completed.** [Evaluation, lines 80–91](../content/ai-evaluation.md) | A blanket contamination warning against test material in retrieval corpora is too broad. RAG evaluations need legitimate source evidence. | Keep evaluation Q/A labels and synthetic references out of prompts/training and non-fixture corpora; retain documented source passages that are legitimately needed to answer. |
| **CP-18 — Completed.** [ML Fundamentals, line 376](../content/ai-ml-fundamentals.md) | The checklist can imply ROC-AUC/PR-AUC is computed from one confusion matrix. | Compute P/R/F1 at a threshold from a confusion matrix; construct ROC/PR curves from scores across thresholds and define the PR-AUC calculation. |
| **CP-19 — Completed.** [Fine-Tuning, lines 162–187](../content/ai-fine-tuning.md) | Same-user rows are initially presented as inherently leakage; the later deployment-boundary caveat is more accurate. | Call this a deployment-split mismatch; it is group leakage when the target population is unseen users/entities. Also avoid implying that full fine-tuning removes fresh-evidence/provenance retrieval needs. |
| **CP-20 — Completed.** [Prompting & Tools, lines 113–119](../content/ai-prompting-tools.md), and its hierarchy framing | Quote-first is said to force evidence selection, and instruction precedence can sound like enforceable authorization. | Request inspectable quotes/IDs and then verify existence and entailment. Ordering text proves neither grounding nor reasoning. Model instruction precedence is a behavioral convention, not an authorization boundary. |
| **CP-21 — Completed.** [MLOps, lines 241–247](../content/ai-mlops.md) | Quantization is described as less memory plus higher throughput. | Lower precision reduces storage/bandwidth and can improve latency/throughput on compatible kernels/hardware; require quality and end-to-end performance measurements. |
| **CP-22 — Completed.** [MLOps, lines 140–149](../content/ai-mlops.md) | Shadow deployment needs an explicit side-effect rule when applied to agents. | Require mocked/disabled writes or a separate non-production environment for shadow agents; copied traffic must not create real refunds, emails, or other effects. |
| **CP-23 — Completed.** [General Bank, deep-learning answer around lines 227–239](../scripts/sources/ai-interview-questions.md) | SwiGLU is listed among standard targeted vanishing-gradient remedies. | Remove or qualify it. Emphasize residuals, normalization, initialization, gradient diagnostics/clipping, and recurrent gating where applicable. |

### 4.4 Inference calculations and boundary conditions

#### High-priority quantitative corrections

| Location | Finding | Required correction |
| --- | --- | --- |
| **CP-24 — Completed.** [Kernels & Quantization, line 45](../content/ai-inference-kernels-quantization.md) | H100 values are listed as approximately 990 dense BF16 and 1,979 dense FP8 **PFLOPS**. | These are **TFLOPS**, approximately 0.990 and 1.979 PFLOPS. The later four-H100 total is consistent with the corrected units. |
| **CP-25 — Completed.** [Distributed Inference, line 40](../content/ai-inference-distributed.md) | KV-head sharding is said to make aggregate KV grow with TP degree. | With normal KV-head sharding, per-rank KV falls and aggregate KV is unchanged. Replication/DP-attention layouts are separate cases. Head divisibility is an engine/layout restriction, not a mathematical universal. |
| **CP-26 — Completed.** [Scheduling, line 34](../content/ai-inference-scheduling-concurrency.md) | Batch ~97 at 4K context is claimed to reach ~300 FLOP/byte. The assumptions yield approximately 50–51 FLOP/byte instead because KV traffic dominates. | Recompute or replace the claim with the demonstrated conclusion that this model cannot reach the stated ridge under those assumptions. Retain the correct 1K example. |
| **CP-27 — Completed.** [Napkin Math, lines 91 and 105](../content/ai-inference-napkin-math.md) | TTFT includes queueing, then end-to-end and residence-time formulas add `queue + TTFT` again. | Use arrival-to-first-token TTFT plus remaining decode/tail, or explicitly redefine TTFT after queueing. Keep one measurement boundary consistent across chapters. |
| **CP-28 — Completed.** [Inference System Design, lines 54–60](../content/ai-inference-system-design.md) | Output p50=300 is multiplied by arrival rate and treated as a mean. A p95 prompt/context is also presented as if it alone sets pool capacity. | Supply explicit expected values or a distribution/sample and recompute. Size against joint arrival/length distributions and admission policy, not isolated percentiles. |
| **CP-29 — Completed.** [Inference System Design, line 96](../content/ai-inference-system-design.md) | “Memory and weight traffic use total parameters; only compute uses active” overgeneralizes MoE behavior. | Residency uses total parameters; traffic follows the union of touched experts and can be below total at small batch. Carry over the nuance already present in the dense/sparse/MoE chapter. |

#### Qualify the remaining absolutes

- **CP-30 — Completed.** **Prefix caching:** [KV Cache, line 81](../content/ai-inference-kv-cache.md) should distinguish no reduction in intrinsic decode KV reads from possible indirect TPOT gains through reduced prefill interference/pressure.
- **CP-31 — Completed.** **Quantization:** [Kernels, line 98](../content/ai-inference-kernels-quantization.md) should distinguish weight-only INT4 from W8A8, which can accelerate compute-bound prefill as well as decode.
- **CP-32 — Completed.** **PCIe:** [Fleet, line 56](../content/ai-inference-cluster-fleet.md) should say avoid PCIe for performance-critical collectives when faster fabric is available, not that collectives cannot use it.
- **CP-33 — Completed.** **Pipeline bubbles:** [Distributed, line 42](../content/ai-inference-distributed.md) should label the formula as a GPipe-style microbatch approximation, not a general autoregressive-decode formula.
- **CP-34 — Completed.** **First-token boundary:** [Observability, lines 29 and 144](../content/ai-inference-observability-profiling.md) should name the post-prefill residual stage sampling/detokenization/delivery unless another forward pass is genuinely intended.
- **CP-35 — Completed.** **Chunked prefill:** [Practice, line 233](../content/ai-inference-practice-interviews.md) should say it primarily protects running streams' ITL and can lengthen the new prompt's TTFT.
- **CP-36 — Completed.** **Admission:** [KV Cache, line 194](../content/ai-inference-kv-cache.md) should present full `prompt + max_new_tokens` reservation as one conservative policy, then compare incremental allocation, watermarks, and preemption.
- **CP-37 — Completed.** **Resource-bound shorthand:** prefill/decode claims in the staff and guided material should retain the fuller qualifiers: sufficiently large prefill is typically compute-bound; small-batch decode is usually bandwidth-bound; kernel, traffic, shape, and runtime can change the binding resource.
- **CP-38 — Completed.** **Guided KV statement:** scope “only quantization or lossy token eviction reduces per-token bytes” in [tracks/ai.json](../src/content/tracks/ai.json); GQA/MQA, MLA/low-rank representations, and windowed/recurrent architectures can also change per-token state under their respective designs.

### 4.5 Inference lab dependency to repair

**CP-39 — Completed.** [Practice, line 203](../content/ai-inference-practice-interviews.md) refers to a toy load test from the Napkin Math lab, but [Napkin Math, lines 218–241](../content/ai-inference-napkin-math.md) contains a cost calculator rather than an open/closed-loop load generator.

Add the referenced generator and use **offered arrival rate**, not “same nominal concurrency,” when explaining open-loop testing. Implemented as the deterministic open/closed-loop generator in `labs/ai/inference-load-test/`, linked from both notes; see the implementation log.

---

## 5. Missing topics, prioritized by role

These gaps should be addressed as cohesive chapters with worked exercises, not just glossary additions.

**Status (24 December 2026):** every P0 and P1 chapter below was implemented as a new archive note — P0 as AP-01..AP-05, P1 as AP-06..AP-10 (ranking, multimodal/document/voice, reasoning/post-training, pretraining/distributed training, product/oversight) — and the P2 additions were implemented as AP-13 (SSM/hybrid, new note) plus optional sections/notes for late-interaction and domain-adapted retrieval (AP-11), GraphRAG/knowledge-backed evidence chains (AP-12), preference-optimizer variants (AP-14), multi-agent orchestration/interoperability (AP-19), and framework APIs (AP-20). Section 5 remains the rationale and scope record; file targets are in the [implementation log](#implementation-log).

### 5.1 P0 — foundations and broadly useful additions

| Proposed chapter or major expansion | Scope | Why it is needed |
| --- | --- | --- |
| **Mathematics, Probability & Statistics for ML** | Vectors/matrices, SVD/eigen intuition, gradients/Jacobians, conditional probability, Bayes, expectation/variance, common distributions, MLE/MAP, cross-entropy, entropy/KL, covariance, and numerical intuition. | Current notes use these tools but do not provide a coherent foundation or derivation practice for MLE/Applied Scientist interviews. |
| **Experimentation & Causal Inference** | Sampling, confidence intervals, power/minimum detectable effect, paired/clustered designs, non-inferiority, multiple comparisons, sequential testing, novelty/interference, selection bias, observational vs randomized conclusions, and common quasi-experimental ideas. | The current bootstrap/A-B treatment is useful but too small for applied-science and rigorous online decision-making. |
| **Data-Centric AI: Labels, Feedback & Synthetic Data** | Annotation taxonomies, agreement/adjudication, active learning, weak supervision, hard-negative mining, selection bias, provenance/rights, feedback loops, synthetic data generation and validation, and train/eval decontamination. | Data work is currently scattered through other chapters rather than taught as the central engineering discipline it is. |
| **Responsible AI: Fairness, Human Factors & Governance** | Representation/measurement bias, subgroup/intersectional evaluation, incompatible fairness criteria, automation bias, meaningful review, appeals/redress, accessibility, model/data/system documentation, audits, and risk-tiered ownership. | Security is strong, but fairness, human oversight quality, and governance are much lighter. |
| **Applied ML System Design Beyond Chat** | Fraud/risk, anomaly detection, forecasting, delayed labels, batch/stream features, training-serving consistency, backtesting, drift, decision policies, and fallbacks. | Current system-design cases are overwhelmingly GenAI; a general MLE loop needs classical modeling and decision-system practice. |

### 5.2 P1 — valuable specialist tracks

| Proposed chapter or major expansion | Scope | Target role |
| --- | --- | --- |
| **Ranking & Recommender Systems** | Candidate generation, negative sampling, ranking, context/sequence features, diversity, calibration, position/popularity bias, exploration, cold start, feedback loops, and online/offline evaluation. | Search, recommendation, advertising, marketplace, and general MLE roles. |
| **Multimodal, Document & Voice AI Systems** | OCR/layout, image/video retrieval, VLMs, ASR/diarization/TTS, modality-specific evaluation, visual/audio token cost, streaming interruption, barge-in, and latency budgets. | Document AI, vision, speech, realtime assistant, and full-stack multimodal roles. |
| **Reasoning, Verifiers & Modern Post-Training** | Verifiers, outcome/process rewards, RLVR concepts, best-of-N/verifier-guided selection, test-time compute, reasoning distillation, reward hacking, and quality-cost-latency evaluation. | Applied Scientist, model/post-training, and reasoning-system roles; conceptual literacy only for most app engineers. |
| **Pretraining, Scaling & Distributed Training** | Data mixtures, scaling tradeoffs, DDP/FSDP/ZeRO/TP/PP, mixed precision, checkpoint/recovery, MFU, and measured training throughput. | Foundation-model, training-infrastructure, and research-engineering roles. |
| **AI Product & Human Oversight Design** | Decision support versus autonomy, evidence/citation presentation, uncertainty and abstention UX, editable approvals, reviewer ergonomics, failure/partial-result UX, redress, adoption, and product-level success metrics. | AI product engineers, full-stack+AI, design-minded seniors, and high-stakes applications. Expand existing human-review material rather than duplicating safety theory. |

### 5.3 P2 — optional advanced additions

Keep these measured and role-specific rather than promoting them above the fundamentals:

- Late-interaction retrievers and domain-specific embedding training/hard negatives.
- Multi-hop and agentic retrieval, GraphRAG, and knowledge-graph-backed evidence chains.
- SSM/hybrid model architectures.
- More multi-agent orchestration patterns.
- New preference-optimizer variants and a larger framework/model catalog.

These topics are useful when the job or project calls for them, but adding them first would increase terminology without correcting the curriculum's deeper gaps.

---

## 6. Agent, protocol, and inference gaps: expand selectively

**Status (24 December 2026):** every expansion below was implemented. In the agent/protocol area, AP-15 (durable streaming guide + lab), AP-16 (context/memory expansion + lab), AP-17 (remote MCP guide + legacy-line lab), AP-18 (sandbox assurance + lab), AP-19 (multi-agent coordination/interoperability + lab), and AP-20 (version-pinned LangChain/LangGraph guide + lab) are complete. In inference, AP-21..AP-26 are new specialist chapters (multimodal/realtime serving, constrained/structured decoding, multi-LoRA, SLA/error budgets, unknown-output/fan-out scheduling, quality cascades). The "do not add more generic prose" constraint was respected: no new generic scheduler/speculation/prefill-decode/admission/fault-tolerance chapter was added; the new inference material targets the six specific omissions in 6.2.

### 6.1 Agent and protocol material needs implementation mechanics, not more conceptual repetition

Memory, multi-agent design, sandboxes, evaluation, observability, MCP security, and framework tradeoffs are **already present**. The gap is executable detail and failure testing.

Recommended expansions:

| Area | Missing implementation depth |
| --- | --- |
| **Streaming + durable execution** | Run/step/event IDs, monotonic sequence/cursor, reconnect/replay/backfill, heartbeats, UI dedupe, fragmented tool arguments, cancellation races, and commit-versus-checkpoint recovery. Distinguish durable run resume from client stream resume. |
| **Context and memory engineering** | Per-slot token accounting, compaction with provenance, contradiction/supersession, TTL, deletion across checkpoints/backups, tenant-safe cache keys, stale/injected memory evals, and long-horizon quality-cost curves. |
| **Remote MCP identity and lifecycle** | Initialize/version negotiation, structured output, progress/cancel messages, Streamable HTTP/SSE reconnect, OAuth discovery/PKCE/audience/resource checks as appropriate, on-behalf-of delegation, subject+actor audit, revocation, step-up consent, and token-passthrough negative tests. Include sampling/elicitation/roots without treating roots alone as a security boundary. |
| **Sandbox assurance** | Path/symlink escape, process-group cleanup, PID/memory limits, network/DNS/egress bypass, metadata access, secret exfiltration, artifact export, and container versus stronger-isolation tradeoffs. |
| **Multi-agent coordination** | Task/artifact schemas, handoff lifecycle, per-subtask budgets/permissions, cancellation propagation, joins/timeouts, shared-state fencing/dedupe, and correlated-verifier tests. Add an A2A/interoperability comparison with MCP only where relevant. |
| **Framework-specific production examples** | A version-pinned LangGraph state/checkpointer/interrupt/stream example, plus provider differences in tool calling, structured output, and streaming semantics. Keep framework APIs optional and dated. |

### 6.2 Genuine inference expansion opportunities

| Proposed addition | Required content |
| --- | --- |
| **Multimodal & Realtime Serving** | Image preprocessing/dynamic resolution, visual-token budgets, encoder versus LLM stages, multimodal prefix identity, heterogeneous scheduling, audio codec/token costs, ASR/TTS/LLM stages, jitter, barge-in, cancellation, and realtime SLOs. Include VLM memory/TTFT and audio-latency worked examples. |
| **Constrained/Structured Decoding** | Grammar/JSON-schema compilation and caching, token masks/trie/FSM concepts, speculation interaction, heterogeneous per-request schemas, validity-versus-latency tradeoffs, and repair/fallback cost. |
| **Multi-LoRA & Adaptive Model Serving** | Base-plus-adapter memory ledger, GPU/CPU residency, hot-swap/cold-load behavior, adapter-aware routing/batching/kernels, quotas, cache identity/isolation, and warm/cold capacity planning. |
| **SLA, Error Budgets & Overload Economics** | SLI/SLO/SLA distinctions, timeout/rejection denominators, multi-window burn rates, tenant-tier degradation, and N+1 availability cost. Connect rather than duplicate the existing SLO/admission chapters. |
| **Unknown-Output & Fan-Out Scheduling** | Output-length estimation or adaptive reservation, deadline-aware admission, best-of-N/beam/tree KV sharing, and latency/cost implications. |
| **Quality-Aware Cascades & Benchmark Uncertainty** | Escalation-rate × quality × TTFT × cost worked examples and statistical comparison of performance changes. |

Do **not** add more generic prose on scheduler basics, speculative decoding, prefill/decode disaggregation, admission basics, or fault-tolerance basics before addressing the above gaps and the correctness fixes.

---

## 7. Recommended executable lab pack

There are useful inline code fragments and project outlines, including a toy inference engine and a gateway with stub backends. The next step is not necessarily more code text in Markdown. It is a **small, versioned, testable lab kit** with canonical sources, fixtures, assertions, expected results, and reference answers.

**Status (24 December 2026):** all eight recommended labs are implemented, together with seven companion labs — **15 labs in total** under `labs/ai/`, indexed in `labs/README.md` with a 24 December 2026 verification snapshot and mapped to study-plan weeks. The eight rows of the recommended lab pack below map to LP-01..LP-08; the companion set covers CP-10, CP-39, AP-15, AP-16, AP-17/LP-07, AP-18/LP-08, AP-19, AP-20 and AP-22. Every lab is deterministic, CPU-only, synthetic/simulated, and documented with time budget, target role/level, prerequisites, exact commands, expected results, rubric, required evidence, and residual limitations; 638/638 tests pass across 15 suites. No lab requires a GPU, network, hosted model, or install.

| Lab | Inputs and learner tasks | Required evidence |
| --- | --- | --- |
| **1. Classical ML baseline and decision policy** | Dirty tabular/time/group data; trivial baseline versus logistic regression/GBDT; leakage-safe preprocessing; P/R/F1/PR-AUC/calibration; threshold under reviewer capacity; slices and drift. | Reproducible run, held-out metrics with uncertainty, confusion matrix at operating point, error-slice memo, and a ship/do-not-ship recommendation. |
| **2. From-scratch DL/LLM mechanics** | Numerical gradient check, optimizer/update and memory calculations, causal attention + KV, tokenization/decoding cases, shape/dtype/mask edge tests. | Unit tests, small hand-checkable examples, memory arithmetic, and a buggy-implementation diagnosis. |
| **3. Evaluation statistics and judge calibration** | Noisy human labels, two judge versions, candidate generations, repeated stochastic trials, clustered users/tenants, contaminated dev/test examples. | Paired uncertainty analysis, calibration table, disagreement/error analysis, bias checks, and a written release decision. |
| **4. RAG baseline and broken-trace debugging** | Small corpus and eval set; BM25/dense/hybrid stub or implementation; stale/deleted/conflicting documents, multi-hop/table questions, ACL canaries, unsupported citations. | Retrieval/generation/citation metrics separated, before/after configuration table, failure taxonomy, and verified tenant-isolation/abstention tests. |
| **5. Agent fault injection and durable side effects** | Fake model and tools; timeout-after-commit; crash before/after intent; approval reject/edit; duplicate delivery; lease/fencing; injection; two legitimate identical actions. | Persisted intent/outbox tests, authoritative final state proof, one effect per intent, replay/reconciliation traces, and negative security tests. |
| **6. Inference measurement and scheduling simulator** | Real/anonymized or simulated traces; heavy-tailed lengths; bursts; unknown outputs; continuous/chunked scheduling; fair/deadline policies; reservation and preemption choices. | Reproducible TTFT/ITL distributions, timeout-inclusive goodput, KV high-water marks, starvation/fairness measurements, sensitivity analysis, and rollback decision. |
| **7. MCP identity and streaming resilience** | A small client/server; initialize/tools/call messages; scoped remote authorization; cancellation; fragmented outputs; reconnect and replay; model-independent policy checks. | Contract tests, no-token-passthrough case, reject/revocation behavior, subject+actor audit trail, and stream state assertions. |
| **8. Sandbox incident drills** | Untrusted generated commands/files with path escape, excessive processes/memory, network attempts, secret access, and artifact export. | Containment tests, full process cleanup, denied-egress proof, resource ceilings, and an explanation of residual sandbox risk. |

### Lab design rules

- Prefer a small CPU/mockable baseline; make GPU enhancements optional and reproduced against recorded traces when no GPU is available.
- Pin runtime and dependency versions and state which APIs are version-sensitive.
- Include at least one broken artifact, not only a happy-path implementation.
- Grade deterministic state and evidence first; use model judges only as auxiliary signals where necessary.
- Require a baseline/candidate comparison and one negative result or explicit residual limitation.
- Give each lab a time budget, prerequisites, target role/level, and a rubric.
- Add the lab IDs to the corresponding week's study plan and readiness scorecard.

**Application of the lab design rules:** the pack uses CPU/mockable deterministic baselines and pins Node v22.22.1 with version-sensitive APIs labelled; synthetic/simulated outputs and what each lab does not prove are stated in every README; most labs include broken, wrong-method, faulty, or negative artifacts (LP-06 and CP-39 are simulator/load-test critique labs — see residual gaps); each README includes a baseline/candidate comparison or explicit residual limitation; and lab IDs are mapped into the study plan and readiness scorecard (see [labs/README.md](../labs/README.md) and [Study Plan & Projects](../content/ai-study-plan.md)).

---

## 8. Improve the interview bank and mock progression

### 8.1 Baseline imbalance (pre-RP-02)

- General-bank fundamentals consist of **4 ML + 4 DL + 4 LLM questions**, while many more questions cover agents, RAG, evaluation, frameworks, and production scenarios.
- The generated corpus is strongly Senior-weighted: **11 Core / 54 Senior / 8 Staff**.
- “Core” means solid fundamentals in the general bank, but mid-level engineer with production exposure in the production bank. Mixed labels such as Core/Senior further blur progression.
- Questions mainly exercise **spoken explanations**, while implementation, calculations, raw-trace debugging, and executable assessment are underrepresented.
- System designs are largely LLM application/platform designs. Classical ML design, multimodal design, and training/serving-data pipeline designs need more coverage.
- Behavioral blueprints are useful but concentrated on technical project, failure, tradeoff, and “do not use AI” stories. They need disagreement, influence, mentoring, prioritization, and ethical-leadership variations.
- The study plan expects disagreement practice, but there is no corresponding substantial bank prompt.
- The written 14 staff-inference scenarios and the production/staff-inference design rounds need explicit formats in practice; they should not all become ordinary short spoken questions.

**RP-02 status (24 December 2026).** The bullets above are the baseline review record. RP-02 replaced the mixed Core/Senior/Staff definitions with one shared L1–L4 rubric (Core is L1 in both banks); added **17 bank questions** — primary Q46–Q50, Prompt 4–Prompt 7, Q51–Q55 (14) and production Track 6 Q26–Q28 (3) — taking the bank from 73 to **90**; introduced **7 scenario families**; and added derivation, coding, trace-debug, design/incident, and behavioral-leadership formats. Current bank level distribution is **11 L1 / 37 L2 / 25 L3 / 17 L4**; formats are explain 44, design 22, incident 7, behavioral 6, trace-debug 4, derive 3, project-deep-dive 3, code 1. The general bank now has **4 ML + 5 DL + 4 LLM fundamentals** questions, **7 design prompts** (Prompt 1–7), and **9 behavioral/project-deep-dive items** (Q42–Q45, Q51–Q55). Q51/Q52 and the study-plan week 1/week 4 assignments now supply the missing disagreement/influence practice. Remaining: L1/Core coverage is unchanged (no new L1 questions), two §8.4 question types were not added as bank records (see below), and the production bank's two long reference design rounds remain prose walkthroughs.

### 8.2 Use a four-axis taxonomy

Keep source provenance, but organize learning and practice by:

1. **Domain:** ML/data/statistics; DL/LLM foundations and adaptation; prompting/tools; retrieval/RAG; agents/harnesses/frameworks; evaluation/experiments; production/security/privacy/cost; ML/AI system design; inference; behavioral/leadership.
2. **Format:** explain, derive, code, trace-debug, incident, design, hands-on lab, project deep dive, behavioral.
3. **Level:** **L1 Explain → L2 Implement/Diagnose → L3 Independently Own → L4 Lead Across Teams**. Map the existing Core/Senior/Staff labels onto one shared rubric.
4. **Role:** ML Engineer, AI/LLM Engineer, Applied Scientist, Full-stack+AI, Inference/Platform, and optionally leadership/research tracks.

Useful metadata:

- `prerequisites`, `role`, `level`, `format`, `referenceTopicIds`, `labId`, `rubricId`, and estimated completion time.
- `familyId` and `variantOf` for related scenarios. Sample at most one variant per family in a mock.
- Version/date stamps for volatile protocol/framework/provider content.
- Separate short-answer, timed-design, and hands-on-lab delivery formats rather than forcing all prompts into one answer record.

**Status:** implemented in `docs/ai-question-taxonomy.md`, the raw-bank metadata, extractor, validator, and runtime (`src/studio/types.ts`, `content.ts`, `mock.ts`, `reference.ts`, answer/mock UI). The shipped model uses `domain`, `format`, `level`, `roles`, `familyId`/`variantOf` plus `minutes`/`minutesLabel`, `sourceTopicId` and `relatedReading`. A separate `prerequisites` list, `referenceTopicIds`, `labId`, and `rubricId` field were not added as separate schema fields: progression is expressed by family order/`variantOf`, the rubric is this shared document plus derived `level`, provenance stays in `sourceTopicId`/`relatedReading`, and `labId`/`hands-on-lab` are reserved for a future lab-backed question. Version/date stamping for volatile content is handled in the notes' dated references rather than as question metadata.

### 8.3 Consolidate repeated question families without losing progression

| Family | Recommended progression |
| --- | --- |
| Refund/idempotency | Concept: ambiguous outcomes → implementation: intent/outbox → incident: timeout-after-commit → staff: cross-team durable execution platform. Use email/tickets/deletion for additional variants. |
| Cross-tenant leakage | Canonical threat model → retrieval/cache revocation → incident red team → inference prefix-cache constraint. |
| LLM judge calibration | Basic judge risks → worked calibration set → judge-upgrade incident → statistical release gate. |
| Fallback/degradation | General risk-tiered decision framework → one constrained outage incident → evaluated multi-provider/capacity design. |
| Rollback bundles | Versioned-bundle concept → bad derived index/cache migration → in-flight long-running-agent upgrade. |
| KV/capacity math | Foundation calculation → changed constraint → real trace/simulator → multi-tenant capacity defense. |

Do not count repeated variants as independent topical coverage or let them dominate a randomly generated mock.

**Status:** RP-02 implemented **7 families** — the six progressions above plus `structured-output-streaming` (canonical Q13; variants production Q4 and Q47) — with `familyId`/`variantOf` validated by the extractor and content validator and one-per-family mock draw in `src/studio/mock.ts`. The table above remains the design rationale; the member-level mapping is in [AI question taxonomy](ai-question-taxonomy.md).

### 8.4 High-priority new question types

- Derive softmax-cross-entropy gradients and explain numerical-stability safeguards.
- Compare confidence intervals from independent, paired, and tenant-clustered evaluation samples.
- Diagnose label disagreement and choose an adjudication/versioning policy.
- Design fraud/ranking/recommendation and batch-versus-online ML systems with delayed feedback.
- Debug an interrupted structured-output stream and define client/server completion semantics.
- Implement intent persistence and recover correctly on both sides of a committed side effect.
- Evaluate content moderation across false positives, over-refusal, language, and subgroup slices.
- Inspect a multimodal/OCR trace and separate extraction, retrieval, generation, and rendering failures.
- Provide behavioral prompts for disagreement, influence without authority, mentoring, prioritization, and ethical escalation.

**Status (24 December 2026):** seven of the nine suggested types were added as question records — softmax-cross-entropy derivation (Q46), independent/paired/tenant-clustered evaluation intervals (Q50), fraud/ranking/forecasting and batch-vs-online ML designs with delayed feedback (Prompt 4–Prompt 6), interrupted structured-output stream debugging (Q47), durable intent/recovery on both sides of a committed effect (Q49), multimodal/OCR trace debugging (Q48), and the behavioral set (Q51–Q55). **Two suggested types were not added as standalone bank questions:** (1) diagnosing label disagreement and choosing an adjudication/versioning policy, and (2) evaluating content moderation across false positives, over-refusal, language, and subgroup slices. Related coverage exists in Q33 (judge risks/bias), Q47 (trace/versioning context), AP-03 (annotation, adjudication, and label versioning), AP-04 (content moderation, over-refusal, subgroup/intersectional evaluation), AP-05 (reviewer capacity and decision policy), and LP-03 (judge calibration/disagreement); adding standalone questions for those two types remains a recommendation. The other seven types are covered by Q46–Q50, Prompt 4–Prompt 7, and Q51–Q55. Of the 17 new bank questions, 14 are primary and 3 are production; the RP-04 guided lesson adds 2 authored prompts (`q-data-centric-ai-1`, `q-data-centric-ai-2`) that are not bank questions.

---

## 9. Restructure the learning path and article template

**Status (24 December 2026):** RP-01 implemented 9.1–9.2 in `content/ai-interview-prep.md` and the curriculum (core sequence with an evaluation/safety primer before prompting/RAG/tool autonomy, recurring coding/evaluation/safety threads by project stage, MCP/LangChain/inference as role-specific detours, and five role routes); RP-03 applied the 9.3 ownership map, consolidated the 70B/500-user assumptions into the Napkin Math ledger L1, moved volatile engine/speculation/serving-framework inventories into dated optional appendices, and fixed links; RP-04 implemented 9.5 in `content/ai-study-plan.md` (role diagnostic, weekly question/lab IDs, review-not-from-zero foundations block, Project 0 classical option, behavioral evidence from week 1, coding/debugging and optional inference readiness rows). The 9.4 article contract was applied to the 17 new chapters (role/level/prerequisites, learning contract, worked examples, failure/security/cost tradeoffs, changed-constraint exercises, spoken answer, dated references) but is not a validator-enforced template for every older note. The sections below remain the design rationale.

### 9.1 Reorder the core path

The current roadmap puts evaluation after RAG and agents, while its evaluation chapter advocates “evals first.” Safety also arrives after MLOps in the core path. See [AI Interview Preparation, lines 108–170](../content/ai-interview-prep.md).

Recommended core sequence:

1. **Role diagnostic and prerequisites.** Identify the target loop and assess programming, math, classical ML, and production experience.
2. **Math, data, and classical ML foundations.** Include one classical baseline/evaluation artifact early.
3. **Deep-learning and LLM fundamentals.** Add derivations and small shape/gradient/decoding exercises.
4. **Evaluation and safety primer.** Learn baselines, datasets, slices, trust boundaries, authorization, and uncertainty before building tool-using systems.
5. **Prompting, structured output, and tool contracts.** Add actual schema, partial-stream, timeout, and validation exercises.
6. **Retrieval/RAG with evaluation embedded.** Begin with simple search and a retrieval baseline; add complexity only for measured failures.
7. **Agents and durable harness mechanics.** Prefer a bounded workflow first; then add controlled autonomy and fault injection.
8. **Deep evaluation, MLOps, and system design.** Integrate operations, rollback, product outcomes, and incident response.
9. **Coding, project defense, and mock interviews.** Use role-specific mixes and artifacts rather than only spoken questions.
10. **Specialist tracks.** Inference, multimodal, recsys/ranking, post-training/training infrastructure, protocols/frameworks.

Make MCP and LangChain/LangGraph optional application branches rather than solid universal prerequisites. Keep the inference book explicitly role-specialized rather than allowing its size to define the default AI path.

### 9.2 Role-specific routes

| Role | Core emphasis | Specialist swap |
| --- | --- | --- |
| **AI/LLM Engineer** | LLM fundamentals, eval/safety primer, prompting/tools, RAG, bounded agents, production, coding/debugging. | Optional MCP/LangChain, multimodal, reasoning concepts, and only the inference chapters needed for API/cost/SLO decisions. |
| **ML Engineer** | Math/stats, data, classical ML, deep learning, evaluation, training/serving pipelines, MLOps, classical ML system design. | Replace some framework/agent work with ranking, forecasting/fraud, and distributed-training material only if required. |
| **Applied Scientist** | Math/probability/statistics, causal inference, DL/LLM mechanisms, post-training/adaptation, ablations, uncertainty, research/code exercises. | Reasoning/verifiers, pretraining/scaling, paper replication, and derivation-heavy mocks. |
| **Full-stack+AI** | Prompt contracts, RAG, auth/tenancy, product evaluation, streaming/cancel/reconnect UI, degraded/failure UX, human handoff, cost and testing. | Add multimodal/realtime product engineering and a small agent project; de-emphasize low-level kernels. |
| **Inference/Platform** | LLM mechanics, evaluation/quality gates, napkin math, gateway/engine/scheduling, observability, distributed/fleet, production design, incident practice. | Add the full inference book, staff scenarios/design, profiling/simulator lab, constrained decoding, multi-LoRA, and SLA economics. |

### 9.3 Assign one conceptual owner to duplicated material

| Topic | Canonical owner | What other chapters should retain |
| --- | --- | --- |
| Transformer mechanics | Deep Learning | LLM Fundamentals gets a short decoder-specific recap plus more tokenization, training, decoding, and evaluation. |
| Classical metrics | ML Fundamentals | Evaluation keeps definitions only where needed; focus on LLM judges, statistical comparisons, agents, safety, and online outcomes. |
| RAG metrics | Evaluation for definitions/statistics | RAG owns diagnostic workflows, complete-evidence checks, ACL cases, and source/index failures. |
| Prompt injection/tool security | Safety | Prompting keeps safe usage patterns; harness/MCP keep only runtime/protocol-specific controls. |
| SFT/RLHF/DPO | Fine-Tuning for implementation/evaluation | LLM Fundamentals keeps the lifecycle mental model and limitations. |
| Agent/workflow choice | Agents & Workflows | Harness owns durable execution; LangChain owns framework APIs; question families test application rather than restate theory. |
| Idempotency and durable side effects | Agent Harness | Workflows keeps the interview contrast; MCP keeps server boundary behavior; LangChain demonstrates graph placement. |
| Open-loop testing and percentile aggregation | Inference Observability | Scheduling/practice keep short application-specific reminders and use the shared dataset/method. |
| Repeated 70B/500-user inference scenarios | One versioned assumptions table in Napkin Math | Later chapters add one new dimension—cache, precision, failure, or cost—rather than restarting with inconsistent think times. |

Move rapidly changing engine/speculation inventories to optional, versioned appendices. Replace vague “at the time of writing” phrasing with an explicit revision date/version for volatile details, while keeping durable conceptual material free of artificial expiry claims.

### 9.4 A consistent article contract

Each substantial AI reference should include:

1. **Role, level, prerequisites, and reading time.**
2. **Measurable outcomes and non-goals.**
3. **Mental model and system/data/request flow.**
4. **Mechanism with a small hand-checkable worked example.**
5. **Runnable implementation or supplied trace/dataset where practical.**
6. **Baseline, metrics, uncertainty, and failure analysis.**
7. **Security, privacy, reliability, operational, and cost tradeoffs.**
8. **Changed-constraint exercises and one negative result.**
9. **A concise spoken answer, follow-ups, and red flags.**
10. **Primary references and revision dates for version-sensitive claims.**

The goal is not to make every note identical. Keep deep specialist material where it belongs, but make the learning contract and assessment expectations consistent.

### 9.5 Study-plan integration

The existing plan already promotes baseline → build → measure → explain. Improve it by:

- Adding an initial diagnostic and role-specific substitutions rather than assigning identical core material to every role.
- Mapping specific **question IDs and lab deliverables** to each week.
- Treating the one-week ML/DL/LLM block as review, not from-zero mastery.
- Starting behavioral evidence collection in week 1.
- Adding a classical ML project option rather than making all three portfolio projects GenAI-only.
- Adding explicit coding/debugging and optional inference skills to the final scorecard.
- Scheduling staff inference scenarios, the inference design round, and the profiling/simulator lab for platform candidates.
- Keeping evaluation, safety, coding, and review continuous through every project rather than single late chapters.

---

## 10. Phased implementation roadmap

### Phase 0 — Correctness and safety pass

- [x] Rewrite approval/reject/edit and write-ahead-intent examples consistently across archive and guided content. (CP-01, CP-02, CP-03)
- [x] Correct AI system-design arithmetic, capacity units, cache/provider claims, and human-review staffing math. (CP-11 pre-completed; CP-12..CP-15)
- [x] Correct H100 units, TP/KV semantics, roofline arithmetic, TTFT/queue boundaries, p50/mean misuse, and MoE traffic wording. (CP-24 pre-completed; CP-25..CP-29)
- [x] Tighten quantitative absolutes and unsafe read/cache/prompt guarantees. (CP-16 and CP-18 pre-completed; CP-05, CP-06, CP-17, CP-19..CP-22, CP-30..CP-38)
- [x] Repair coding-example edge cases and the dangling inference lab reference. (CP-07..CP-10, CP-39)
- [ ] Add worked answer keys for the revised calculations and common-wrong-answer explanations where useful. (Partially done: worked calculations and answer reasoning were added across the corrected sections; LP-02 has `KNOWN_ANSWERS.md` and LP-03 has `wrong-methods.mjs`; there is no consolidated standalone answer-key appendix.)

### Phase 1 — Foundation balance

- [x] Author Mathematics/Probability/Statistics and Experimentation/Causal Inference. (AP-01, AP-02)
- [x] Author Data-Centric AI and Responsible AI expansions. (AP-03, AP-04; both are new chapters, with `ai-data-centric` re-backed as a guided lesson in RP-04)
- [x] Add one complete classical ML system-design chapter and a matching hands-on project. (AP-05; LP-01 and the study plan's **Project 0 — Classical ML baseline and decision artifact**)
- [x] Add role/prerequisite signposts to the roadmap and differentiate review from new learning time. (RP-01 role routes/prerequisites; RP-04 role diagnostic and review-not-from-zero foundations block)

### Phase 2 — Guided learning and executable assessment

- [x] Implement labs 1–6 in section 7 with test fixtures, assertions, reference results, and rubrics. (LP-01..LP-06; LP-07/LP-08 and seven companion labs also exist — 15 labs, 638 tests)
- [ ] Add guided lessons where coverage is currently missing, beginning with ML/data foundations, prompting/tool contracts, safety/threat modeling, and practical coding/debugging. (Only the ML/data foundations lesson was added: **Data before models: labels, feedback, and leakage**, topic `ai-data-centric`, 2 checks, 6 cards, 2 authored prompts. Guided lessons for prompting/tool contracts, safety/threat modeling, and practical coding/debugging were not added.)
- [ ] Link each lab to its reference sections, study-plan week, recall checks, and spoken project-defense prompt. (Lab→reference, lab→week, and study-plan/scorecard mappings exist in `labs/README.md`, lab READMEs, and `content/ai-study-plan.md`; spoken defense is covered by project "Proof of skill" statements and lab rubric questions. A per-lab link to specific lesson recall checks was not added — recall/card assignments stay at week level.)
- [x] Provide recorded traces/simulators for hardware-dependent exercises. (LP-06 discrete-event inference simulator and CP-39 load generator with synthetic/golden traces and versioned sample outputs; all traces are simulated/synthetic — no real recorded GPU or hosted-model traces, see residual gaps)

### Phase 3 — Interview-bank redesign

- [x] Introduce domain × format × level × role metadata and one shared level rubric. (RP-02; see [AI question taxonomy](ai-question-taxonomy.md))
- [x] Add `familyId`/`variantOf` and family-aware mock selection. (RP-02; 7 families; one canonical per family; one family member per mock round)
- [x] Add derivation, coding, trace-debugging, classical ML design, multimodal, and behavioral-leadership questions. (Q46–Q50, Prompt 4–Prompt 7, Q51–Q55, production Q26–Q28; Q48 and Prompt 7 cover multimodal)
- [x] Bring omitted staff scenarios/designs into practice using appropriate timed formats rather than treating them all as short answers. (Production Track 6 Q26–Q28 and Prompt 4–Prompt 7 are timed/design records; the two long reference design rounds remain prose walkthroughs by design, documented in the taxonomy)
- [ ] Consolidate repeated scenarios into progressions and balance Core/intermediate coverage. (Progressions/families are consolidated: 6 legacy families + `structured-output-streaming`. Level balance remains senior-weighted: 11 L1 / 37 L2 / 25 L3 / 17 L4 over 90 bank questions, with no new L1 items.)

### Phase 4 — Specialist expansion

- [x] Add multimodal/document/voice AI and multimodal/realtime serving as separate application and infrastructure layers. (AP-07 application chapter; AP-21 inference-specialist chapter)
- [x] Add constrained decoding, multi-LoRA serving, SLA/error-budget economics, and unknown-output/fan-out scheduling for inference specialists. (AP-22, AP-23, AP-24, AP-25)
- [x] Add ranking/recommenders, modern post-training, and pretraining/distributed training as role-specific branches. (AP-06, AP-08, AP-09)
- [x] Add protocol/framework labs only where their target roles require them; keep conceptual core content framework-neutral. (AP-15..AP-20 companion labs; MCP/LangChain are optional role detours in RP-01; framework-specific APIs stay in the dated LangChain appendix and the lab)

### Definition of done for each new topic

- [x] Target role, level, and prerequisites are explicit. (Each of the 17 new notes now has an explicit role/level/prerequisites or "Who this is for" header with reading time; `content/ai-data-centric.md` and `content/ai-responsible-ai.md` received sibling-style role/level/prerequisites blocks in the final docs/status pass.)
- [x] Mechanism, worked example, baseline, and evaluation are correct and reproducible. (Hand-checkable worked examples, stated assumptions, baselines, metrics, and failure analysis are present in each new note; correctness was author-reviewed, not independently reproduced for every calculation — see residual caveat)
- [x] Security, failure behavior, cost, and operational tradeoffs are included at appropriate depth. (Dedicated security/privacy/reliability/cost sections and failure cases in the new notes)
- [x] Learners produce an artifact, numerical result, trace diagnosis, written decision, or spoken answer—not only a reading checkmark. (Changed-constraint exercises, spoken answer/follow-ups/red flags, and practice/lab links; 15 labs produce artifacts and evidence)
- [x] Questions test reasoning and changed constraints rather than terminology recall alone. (Q46–Q50, Prompt 4–Prompt 7, Q51–Q55, production Q26–Q28 plus the new chapter exercises)
- [x] Internal links, prerequisites, related topics, role paths, curriculum order, and relevant catalog/validator counts are updated when the topic is added to the application. (Catalog/curriculum/validator pins pass; `derive:curriculum` confirms links/prereqs; role routes updated in RP-01)
- [x] Volatile claims are dated/versioned, while durable concepts use primary references. (Dated snapshots/primary references in the new notes; not live-reverified in every case — see residual gaps)

**Unchecked items and residual gaps.** The four unchecked boxes above, together with the two §8.4 question types not added as bank records, are the remaining gaps: no consolidated answer-key appendix; guided lessons for prompting/tool contracts, safety/threat modeling, and practical coding/debugging were not added; per-lab recall-check links (and a dedicated per-lab spoken-defense prompt) were not added; and level balance remains senior-weighted with no new L1 questions. The [known residual gaps and limitations](#known-residual-gaps-and-limitations) section also records the absence of real GPU/hosted-model evidence, synthetic LP-01 costs, the legacy-revision MCP lab versus the current 2026-07-28 guide, non-machine-rendered Mermaid diagrams, dated-but-not-live-reverified volatile claims, and stale historical line-number citations.

---

## 11. Final recommendation

The collection's distinctive voice is worth preserving: **start simple, measure behavior, find the earliest causal failure, enforce authority outside the model, and explain the tradeoff honestly**.

The best expansion is therefore not a larger catalog of fashionable techniques. It is a curriculum that gives those same principles to **statistics, data, classical ML, responsible AI, multimodal systems, and hands-on implementation**, while turning the already strong production and inference prose into verifiable practice.

If work must be scoped tightly, complete **Phase 0, the two statistics/data foundation chapters, and the classical ML + agent + evaluation labs first**. Those changes would produce the largest improvement in correctness, curriculum balance, and interview usefulness with the least redundant reading.

**Status (24 December 2026):** the scoped first moves and the full prompt library have been implemented across this pass (see the [implementation log](#implementation-log)). This recommendation remains the editorial thesis for future maintenance; new work should start from the [known residual gaps and limitations](#known-residual-gaps-and-limitations) rather than re-running completed prompts.

---

## 12. Remediation prompt library

This section records the remediation prompts used to implement the review. **Every case is now complete** — all CP, AP, LP, and RP prompts were executed and validated as recorded in the [implementation log](#implementation-log); the prompts are kept verbatim as the implementation record, and each case heading is marked `· **Completed**`. Do not re-run a prompt expecting the original defect to remain; line numbers inside prompts are pre-edit baseline references.

**CP-04, CP-11, CP-16, CP-18, and CP-24 were pre-completed** in the initial focused pass; all other CP/AP/LP/RP cases were completed in the multi-agent remediation pass. The contract below is the shared prompt contract that governed that execution.

### 12.1 Shared prompt contract

The contract below was pasted into each implementation task with one case prompt substituted for `<PASTE ONE CASE PROMPT>`; it is retained as the historical execution contract. Paths inside case prompts are relative to the repository root.

```text
Work in /root/projects/interview-signal and complete only the case supplied below.

First read the full target file(s), the relevant case and expected outcome in docs/ai-reference-content-review.md, and directly linked material needed for consistent terminology. Inspect repository conventions before creating directories, content records, or code. Do not reformat unrelated material or accept the review's wording without checking the underlying arithmetic, logic, or cited mechanism.

Requirements:
- Make a focused, complete correction or addition; preserve accurate existing content and the document's production-aware tone.
- Use repo-root-relative paths when interpreting the case. Correct Markdown links relative to the file that contains them.
- Distinguish illustrative pseudocode from production-safe code. Show required authorization, write-ahead intent, approval, idempotency, recovery, and validation behavior wherever an example claims those properties.
- Show assumptions and units for calculations. Never invent benchmark measurements or provider capabilities. Label hypothetical data and date/version-check volatile APIs, framework behavior, and hardware claims using primary references.
- Keep durable concepts canonical and cross-link instead of duplicating full explanations.
- For new application topics, update the catalog, curriculum order/prerequisites, roadmap, required documentation, and count pins consistently. Do not create an unregistered content file while also incrementing catalog counts.
- For question-bank changes, preserve stable IDs and edit the raw sources, not questions.generated.json directly. Regenerate that file using npm run extract:questions and preserve deterministic output.
- Do not redesign unrelated UI or application behavior. If your case requires an application schema change, keep it backward-compatible unless the task explicitly calls for migration.

Case:
<PASTE ONE CASE PROMPT>

Before finishing:
1. Review the complete diff for correctness and unintended edits.
2. Run focused tests for executable artifacts. Run npm run extract:questions when raw bank content changes, npm run validate for affected content/catalog/curriculum changes, and npm run lint/build when TypeScript behavior changes. Do not claim a check passed without running it.
3. Report files changed, substantive corrections, validation actually run, and any remaining assumptions or unverified version-sensitive details.
```

For a read-only drafting task, replace “complete the case” with “draft the proposed change without modifying files.” That preserves the same technical checks while allowing review before implementation.

### 12.2 Agent, tool-safety, and framework corrections

#### CP-01 — Honor approval, rejection, and edited arguments · **Completed**

```text
Rewrite the execution example in content/ai-agent-harness.md around lines 113–134 so pause/resume cannot execute a rejected or stale action. Persist the policy decision and exact proposed normalized arguments; handle approve, scoped approve, edited arguments, rejection, takeover, timeout, and revocation. Revalidate edited/rehydrated intent on resume and execute only the currently authorized intent. Align the Mermaid state flow and the human-in-the-loop section, and include a short trace showing rejection and edit paths without tool execution.
```

#### CP-02 — Persist intent before side effects in both agent loops · **Completed**

```text
Correct content/ai-agents-workflows.md and content/ai-agent-harness.md so every illustrative execute→record/checkpoint path demonstrates durable write-ahead intent or is explicitly labeled unsafe/incomplete pseudocode. Add state for PENDING/SENT/UNKNOWN/COMPLETED as appropriate, downstream dedupe, crash reconciliation, and checkpoint transitions. Keep the explanation small but consistent with their existing idempotency and resumability sections and the production bank's one-intent-per-business-action protocol.
```

#### CP-03 — Correct guided agent intent and idempotency examples · **Completed**

```text
Review the agent loop, idempotency formula, visuals, checks, and answers in src/content/tracks/ai.json. Replace execute-before-record examples with durable intent-before-effect semantics. Explain why task+tool+argument hash must not collapse two separately authorized identical refunds: use a unique business intent ID, reuse its key only on retry, and dedupe atomically downstream. Keep junior-readable visuals while making the stronger staff answer precise, and align related archive links.
```

#### CP-04 — Qualify LangGraph checkpoint guarantees · **Completed**

```text
Correct the refund graph explanation in content/ai-langchain.md around lines 348–359. Explain that checkpointing alone does not prevent duplicate refunds: the graph must persist write-ahead intent, the executor must enforce request dedupe/idempotency, and resume must reconcile unknown external outcomes. Update the graph state's fields or accompanying pseudocode only enough to demonstrate this contract accurately.
```

#### CP-05 — Stop treating model confidence as calibrated evidence · **Completed**

```text
Inspect generated-confidence usage in content/ai-langchain.md, especially lines 187–194 and the support example. Distinguish uncalibrated verbal/numeric confidence from a separately calibrated probability model. Replace gating that trusts self-confidence with deterministic schema/policy/citation checks, evidence completeness, ambiguity, and validated escalation criteria; explicitly prevent high self-confidence from bypassing approval or safety gates. Add one misleading-high-confidence test case.
```

#### CP-06 — Correct the MCP local/remote trust-boundary example · **Completed**

```text
Resolve the trust-boundary inconsistency in content/ai-mcp.md around lines 310–332. Rename a local component to filesystem/Git or separate the local filesystem adapter from the remote GitHub service. Update the diagram and walkthrough so local process, host, remote server, downstream API, and credential boundaries agree, while preserving the existing tool-poisoning and least-privilege lessons.
```

### 12.3 Coding-example corrections

#### CP-07 — Implement deadline-aware, safe API retries · **Completed**

```text
Repair the HTTP example and accompanying guidance in content/ai-coding-interviews.md around lines 223–265. Implement an overall monotonic deadline, per-attempt timeout budgets, bounded attempts, capped exponential backoff+jitter, safe Retry-After handling including valid HTTP-date behavior or a documented conservative fallback, and cancellation/propagation appropriate to the example. Validate max_attempts. State and demonstrate when POST may be retried using an idempotency key/operation contract and when it must not be.
```

#### CP-08 — Validate confusion-matrix input lengths · **Completed**

```text
Fix confusion_matrix in content/ai-coding-interviews.md around lines 101–120 so unmatched y_true/y_pred cannot be silently ignored. Require equal lengths and a valid positive n_classes, retain zero-denominator behavior, and add executable assertions for mismatched lengths, invalid labels/classes, empty input, single-class input, and multiclass macro/micro semantics. Keep the teaching example readable.
```

#### CP-09 — Define softmax edge cases explicitly · **Completed**

```text
Harden the stable-softmax teaching example in content/ai-coding-interviews.md around lines 178–202 or clearly declare its preconditions. Address empty input and non-finite/fully masked rows deliberately, state dtype/axis expectations, and show tests against a small reference input. Extend the attention discussion so a fully masked row cannot silently produce NaNs presented as valid probabilities.
```

#### CP-10 — Supply canonical tests for the coding fragments · **Completed**

```text
Turn the most important executable fragments in content/ai-coding-interviews.md into a small, documented, dependency-light self-test artifact instead of adding more untested prose. Prioritize split behavior, metrics, cosine/top-k, token batching, softmax/attention, and retry semantics. Use deterministic fakes for network/model calls, preserve short focused snippets in the chapter, link the canonical lab/artifact, and document exact run commands and expected results. Do not claim conceptual pseudocode elsewhere is production-ready.
```

### 12.4 ML, design, prompting, MLOps, and safety corrections

#### CP-11 — Repair capacity units and latency arithmetic · **Completed**

```text
Rework content/ai-system-design.md around lines 118–142. Label QPS×latency as concurrency via Little's Law, derive replica/GPU capacity from measured goodput at the chosen SLO with utilization and failover headroom, and reconcile the worked values: 300ms+700ms+300/60s is about 6s, not 5s. Make the in-flight calculation use the same stated latency assumption. Add a compact worked capacity example rather than retaining formula/unit mismatches.
```

#### CP-12 — Replace token-ratio cost claims with priced analysis · **Completed**

```text
Correct content/ai-system-design.md around lines 138–152 so 5:1 input/output tokens does not imply input dominates cost. Calculate input, output, retrieval, tool, infrastructure, retry, and cache effects as separate terms with illustrative assumptions. Rank levers conditionally and require measurement by workload slice rather than claiming input-first optimization is always best.
```

#### CP-13 — Remove exact-cache correctness guarantees · **Completed**

```text
Revise the exact/semantic cache table in content/ai-system-design.md around lines 174–183. Replace “Always correct” with precise reuse conditions covering equivalent normalized request, tenant/principal, model/prompt, source/index/tool snapshots, authorization/policy scope, and freshness/invalidation. Include examples of stale and unauthorized exact-key hits and test cases for permission revocation and a previously wrong cached response.
```

#### CP-14 — Qualify provider portability · **Completed**

```text
Rewrite content/ai-system-design.md around lines 224–232 so an internal provider interface reduces migration effort but does not make swapping providers a simple config change. Require adapters and regression comparisons for prompts/templates, tools, structured output, streaming/cancel behavior, usage accounting/limits, safety, quality, latency, cost, privacy, and fallback capacity.
```

#### CP-15 — Correct reviewer staffing arithmetic · **Completed**

```text
Update the human-review staffing calculation in content/ai-mlops.md around lines 217–225. Use cases/day × review fraction × average handle hours, then account for productive utilization, SLA/peak coverage, concurrent queues, and shrinkage. Add one small worked example distinguishing reviewer-hours from headcount and describe how review quality is measured rather than simply reducing samples when model metrics improve.
```

#### CP-16 — Remove “read tools can be broad” · **Completed**

```text
Correct content/ai-safety.md around lines 153–165 to apply least privilege to reads as well as writes. Scope by authenticated principal, action, resource, purpose, field set, and time; address bulk-read exfiltration and sensitive tool-result minimization. Preserve stronger confirmation and idempotency requirements for consequential writes without suggesting those are the only data risks.
```

#### CP-17 — Clarify RAG-evaluation contamination · **Completed**

```text
Refine content/ai-evaluation.md around lines 80–91 so legitimate source passages needed for RAG evaluation are not mislabeled as forbidden corpus contamination. Distinguish leaked Q/A labels, expected answers, synthetic variants, few-shot examples, and fine-tuning contamination from properly provenanced fixture evidence. Include examples for a normal RAG test set and a leaked evaluation set.
```

#### CP-18 — Fix confusion-matrix/AUC wording · **Completed**

```text
Correct the checklist and any related prose in content/ai-ml-fundamentals.md so P/R/F1 at a threshold come from a confusion matrix but ROC/PR curves derive from scores across thresholds. Define the selected PR-AUC computation and baseline prevalence, and add a compact numeric example demonstrating why a single threshold does not determine AUC.
```

#### CP-19 — Make fine-tuning split and retrieval claims deployment-specific · **Completed**

```text
Edit content/ai-fine-tuning.md around lines 162–187 and the comparison around line 324. Do not call same-user rows inherently leakage: tie grouping to whether deployment targets unseen entities versus existing users over time. Preserve near-duplicate and target-leakage safeguards. State that full fine-tuning does not replace retrieval when current evidence, citations, revocation, or provenance is required.
```

#### CP-20 — Remove quote-first and prompt-hierarchy guarantees · **Completed**

```text
Revise content/ai-prompting-tools.md around lines 113–119 and its hierarchy/checklist language. Explain that quote-first ordering cannot force valid evidence selection and that fabricated or irrelevant quotes still require source-ID/existence and entailment checks. Present system/user/retrieved-content precedence as behavioral prompt design, never authorization. Add a small adversarial example with a fake supporting quote.
```

#### CP-21 — Qualify quantization performance gains · **Completed**

```text
Edit the model-optimization table in content/ai-mlops.md around lines 237–250. Distinguish storage/bandwidth reduction from actual latency/throughput gains, which depend on weight-only versus activation quantization, supported kernels, hardware, batch/context shape, dequantization, memory pressure, and workload mix. Require quality and end-to-end performance measurements before claiming a win.
```

#### CP-22 — Make shadow-agent deployment side-effect-free · **Completed**

```text
Extend content/ai-mlops.md deployment guidance around lines 140–149 to cover agents explicitly. Shadow agents must use mocked/disabled writes or a separate non-production environment; copied live traffic must not issue real refunds, emails, account changes, or other effects. Address duplicated tool calls, secrets/PII handling, and how task success is evaluated without authoritative production writes.
```

#### CP-23 — Correct the vanishing-gradient remedy list · **Completed**

```text
Review the deep-learning model answer in scripts/sources/ai-interview-questions.md around lines 227–239 and regenerate the bank afterward. Remove or qualify SwiGLU as a targeted vanishing-gradient remedy. Center residuals, normalization, initialization, recurrent gating where relevant, gradient inspection/clipping, learning-rate/numerical checks, and diagnosis before choosing a mechanism.
```

### 12.5 High-priority inference corrections

#### CP-24 — Correct H100 compute units · **Completed**

```text
Correct content/ai-inference-kernels-quantization.md around line 45 so the H100 values are approximately 990 dense BF16 and 1,979 dense FP8 TFLOPS (about 0.990/1.979 PFLOPS), subject to the cited SKU/specification convention. Check the sparse-versus-dense wording and recompute the ridge ratio. Ensure later four-GPU figures and downstream examples remain consistent without introducing different hardware assumptions silently.
```

#### CP-25 — Correct TP and aggregate KV semantics · **Completed**

```text
Rewrite content/ai-inference-distributed.md around line 40. With normal KV-head sharding, per-rank KV decreases while aggregate KV remains unchanged; replicated or data-parallel-attention layouts are separate cases. State head divisibility as an engine/layout constraint, not a mathematical universal. Cross-check the explanation against the TP=4 example in content/ai-inference-kv-cache.md and add a short numeric memory comparison.
```

#### CP-26 — Replace the unreachable 4K roofline calculation · **Completed**

```text
Recompute the roofline example in content/ai-inference-scheduling-concurrency.md around line 34 from its weight/KV assumptions. The current 4K batch-97 claim is roughly 50–51 FLOP/byte, not 300. Show the corrected byte/FLOP ledger and conclusion, retain valid 1K arithmetic, and state assumptions and units explicitly rather than substituting another unverified batch threshold.
```

#### CP-27 — Remove double-counted queue time · **Completed**

```text
Align TTFT and end-to-end formulas across content/ai-inference-napkin-math.md around lines 91 and 105 with content/ai-inference-life-of-a-call.md. Either define arrival-to-first-token TTFT inclusive of queueing or explicitly define post-queue TTFT, then remove duplicate queue terms from Little's Law and decode-tail formulas. Keep client-visible versus engine-stage measurement boundaries clear.
```

#### CP-28 — Do not use output p50 as an expectation · **Completed**

```text
Repair the 500-user case in content/ai-inference-system-design.md around lines 54–60. Supply explicit means or a joint arrival/prompt/output length distribution and recompute average token demand, concurrency, KV occupancy, ceiling, and cost. Explain why p50 output and p95 context cannot independently determine capacity and mark any remaining illustrative assumptions clearly.
```

#### CP-29 — Correct MoE weight-traffic wording · **Completed**

```text
Update content/ai-inference-system-design.md around line 96 so total parameters determine residency but weight traffic follows the union of touched experts and may be below total at small batch. Preserve routing, shared-expert, and capacity-factor assumptions, and align this short case with the fuller explanation in content/ai-inference-dense-sparse-moe.md around lines 131–155.
```

### 12.6 Inference qualifications and missing lab correction

#### CP-30 — Qualify prefix-cache TPOT effects · **Completed**

```text
Refine content/ai-inference-kv-cache.md around line 81: prefix caching does not reduce intrinsic decode KV reads, but can indirectly improve TPOT by reducing prefill interference and memory/scheduler pressure. Distinguish direct mechanisms from workload-dependent effects and identify measurements needed to attribute a TPOT improvement.
```

#### CP-31 — Distinguish weight-only and W8A8 quantization behavior · **Completed**

```text
Revise content/ai-inference-kernels-quantization.md around line 98 so “weight quantization moves TPOT more than TTFT” is not universal. Compare weight-only INT4 dequantization/bandwidth behavior with W8A8 on compute-bound prefill, conditioned on supported kernels/hardware/shapes. Keep TPOT/TTFT claims tied to a benchmark or explicit bottleneck analysis.
```

#### CP-32 — Correct the PCIe collective absolute · **Completed**

```text
Edit content/ai-inference-cluster-fleet.md around line 56 so PCIe is not described as incapable of collectives. Explain that runtimes can fall back to slower PCIe paths and that performance-critical TP collectives should normally use appropriately sized NVLink/RDMA fabrics. Preserve topology and validation guidance.
```

#### CP-33 — Scope the pipeline-bubble formula · **Completed**

```text
Label the bubble expression in content/ai-inference-distributed.md around line 42 as a GPipe-style fill/drain approximation for p stages and m microbatches, not a general autoregressive-decode formula. Explain the assumptions and distinguish training-style microbatch scheduling from token-at-a-time pipeline inference and its stage/handoff costs.
```

#### CP-34 — Align first-token stage definitions · **Completed**

```text
Correct content/ai-inference-observability-profiling.md around lines 29 and 144 and related timing prose. First-token logits come from prefill in the referenced Life of a Call model; name remaining work sampling, detokenization, buffering, and delivery unless another forward pass really occurs. Keep client TTFT and internal-stage telemetry definitions consistent.
```

#### CP-35 — Correct chunked-prefill interview outcomes · **Completed**

```text
Update content/ai-inference-practice-interviews.md around line 233 so chunked prefill primarily protects running decodes' ITL and may lengthen the new prompt's TTFT. Align the answer key and any latency table with content/ai-inference-scheduling-concurrency.md around lines 58–84, and name the SLO tradeoff and evidence to measure.
```

#### CP-36 — Present admission reservation as a policy choice · **Completed**

```text
Rework content/ai-inference-kv-cache.md around line 194 to contrast full prompt+max_new_tokens reservation with incremental allocation, watermarks, admission estimates, and preemption/recompute policies. Explain utilization versus tail-risk behavior for unknown outputs and give one numeric decision example without presenting one reservation algorithm as universal.
```

#### CP-37 — Qualify prefill/decode shorthand everywhere it is summarized · **Completed**

```text
Review content/ai-staff-llm-inference.md and src/content/tracks/ai.json for absolute “prefill is compute-bound/decode is bandwidth-bound” formulations. Preserve the useful short mental model but qualify it: sufficiently large prefill is typically compute-bound; small-batch decode is usually bandwidth-bound; kernel, context, batch, communication, and runtime can change the bottleneck. Link the fuller resource-bound explanation.
```

#### CP-38 — Fix the guided per-token KV claim · **Completed**

```text
Correct the relevant explanation/check in src/content/tracks/ai.json that says only quantization or lossy token eviction reduces per-token KV bytes. Distinguish paging/allocation efficiency, lower-precision KV serialization, GQA/MQA/head changes, MLA/low-rank representations, and windowed/recurrent architectures, stating which reduce intrinsic per-token state and under what architecture constraints. Keep the answer numerically consistent with the guided 70B GQA example.
```

#### CP-39 — Supply the referenced toy load test · **Completed**

```text
Resolve the dangling lab cross-reference between content/ai-inference-practice-interviews.md around line 203 and content/ai-inference-napkin-math.md. Add a small deterministic open/closed-loop load generator or point to the correct existing artifact. Define offered arrival rate versus concurrency, produce versioned sample output, do not call synthetic output a real benchmark, and add expected metric assertions.
```

### 12.7 Foundation and specialist content additions

For each new catalog topic, implement the content and its learning-practice integration coherently using the shared contract. When a cheaper “expand existing chapter” approach is specified, prefer it over creating overlapping notes.

#### AP-01 — Mathematics, probability, and statistics foundations · **Completed**

```text
Create a role-aware AI math/prerequisites chapter (suggested content/ai-math-foundations.md) covering vectors/matrices, SVD/eigen intuition, gradients/Jacobians, Bayes/conditionals, expectation/variance, distributions, MLE/MAP, entropy/KL/cross-entropy, covariance, and numerical intuition. Use hand-checkable derivations and small ML/attention/metric examples rather than an abstract formula dump. Add prerequisites and links from ML, DL, evaluation, and applied-scientist study paths.
```

#### AP-02 — Experimentation and causal inference · **Completed**

```text
Create content/ai-experimentation-causal-inference.md with sampling, estimands, confidence intervals, power/MDE, paired and clustered designs, non-inferiority, multiple comparisons, sequential tests, novelty/interference, selection bias, and randomized versus observational conclusions. Include a worked AI/LLM online decision with baseline/candidate data, uncertainty, guardrails, and a limitation section; link it from Evaluation, MLOps, and Applied Scientist routes without duplicating metric definitions.
```

#### AP-03 — Data-centric AI · **Completed**

```text
Create content/ai-data-centric.md covering annotation taxonomies, agreement/adjudication, active learning, weak supervision, hard-negative mining, provenance/rights, feedback-selection bias, synthetic-data generation/validation, and train/eval decontamination. Include one tabular or text dataset with documented lineage and one LLM eval/feedback example. Distinguish legitimate RAG evidence from leaked answers and provide an actionable data-quality audit checklist.
```

#### AP-04 — Responsible AI, fairness, human factors, and governance · **Completed**

```text
Add a cohesive responsible-AI chapter or a substantial, clearly linked expansion to content/ai-safety.md. Cover representation/measurement bias, subgroup/intersectional evaluation, incompatible fairness criteria, automation bias, meaningful human review, accessibility, appeals/redress, model/data/system documentation, audit ownership, and risk-tiered governance. Avoid jurisdiction-specific compliance guarantees; use dated primary sources for legal snapshots and include one worked review/redress scenario.
```

#### AP-05 — Applied ML system design beyond chat · **Completed**

```text
Create content/ai-ml-system-design.md with a repeatable design framework and complete cases for fraud/risk, anomaly detection, and forecasting/delayed labels. Include requirements, labels, leakage-safe splits, batch/stream feature pipelines, training/serving consistency, backtesting, thresholds/decision policy, reviewer capacity, evaluation, drift, feedback loops, degraded behavior, and retrospective holdouts. Connect to existing MLOps and metric material rather than repeating full definitions.
```

#### AP-06 — Ranking and recommender systems · **Completed**

```text
Create content/ai-ranking-recommenders.md covering candidate generation, negative sampling, rankers, context/sequence features, cold start, diversity, calibration, popularity/position bias, exploration, feedback loops, and offline/online evaluation. Add one worked two-stage recommendation design with feature freshness and delayed labels, plus a counterfactual/interleaving discussion that does not overclaim causal correction. Link relevant HLD recommendation architecture rather than duplicating it.
```

#### AP-07 — Multimodal, document, and voice applications · **Completed**

```text
Create content/ai-multimodal-document-voice.md covering OCR/layout, VLMs and image/video retrieval, ASR/diarization/TTS, cross-modal grounding, modality-specific datasets/metrics, visual/audio token cost, streaming audio protocols, barge-in/interruption, jitter, and end-to-end latency budgets. Include a document-QA and voice-assistant trace with failures attributed to the correct modality stage. Link multimodal infrastructure rather than mixing app design into inference chapters.
```

#### AP-08 — Reasoning, verifiers, and modern post-training · **Completed**

```text
Add a carefully scoped reasoning/post-training chapter or linked expansion to LLM Fundamentals and Fine-Tuning. Explain SFT/preference optimization distinctions, verifiers, outcome/process rewards, RLVR concepts, best-of-N/verifier-guided selection, test-time compute, distillation, reward hacking, and quality-cost-latency evaluation. Use primary references for dated methods; do not add an acronym catalog or imply private reasoning traces alone prove reliability.
```

#### AP-09 — Pretraining, scaling, and distributed training · **Completed**

```text
Create content/ai-pretraining-distributed-training.md for model/training-infrastructure roles. Cover data mixtures and quality, compute/token budgets, scaling-law limits, DDP/FSDP/ZeRO/TP/PP, mixed precision, activation/optimizer memory, checkpoint/recovery, MFU, and measured training throughput. Include a hand-worked memory/placement example and explicitly contrast these with inference parallelism so existing inference chapters are not duplicated.
```

#### AP-10 — AI product and human-oversight design · **Completed**

```text
Expand AI System Design/Full-stack+AI material or add content/ai-product-human-oversight.md without repeating security theory. Cover decision support versus autonomy, source/evidence presentation, uncertainty/abstention UX, editable approval, reviewer ergonomics, partial/failure states, appeal/redress, adoption, and product outcome metrics. Include a usability/oversight evaluation with reviewer time and automation-bias failure cases.
```

#### AP-11 — Late-interaction and domain-adapted retrieval · **Completed**

```text
Add an advanced, optional RAG section covering late interaction such as ColBERT-style token-level scoring and domain embedding adaptation with hard negatives. Compare dense single-vector, cross-encoder reranking, and late interaction on quality, storage, latency, index/update complexity, and hardware requirements. Include an experiment plan and avoid presenting one method as universally best.
```

#### AP-12 — GraphRAG and knowledge-backed evidence chains · **Completed**

```text
Add an optional advanced RAG section explaining where entity/relation graphs and community summaries can help multi-hop/global questions, how evidence retains provenance/ACLs, and why graph construction/maintenance cost must be measured against strong search and decomposition baselines. Include stale/conflicting/deleted-node behavior and avoid treating generated graph summaries as authoritative evidence.
```

#### AP-13 — SSM and hybrid model architectures · **Completed**

```text
Add an advanced architecture section comparing SSM/hybrid and attention-based models through state size, recurrence/prefill behavior, retrieval/copying tradeoffs, training/serving kernels, memory, and task evaluation. Keep it role-specific and sourced; do not claim universal linear-cost equivalence or replacement of attention. Link KV/inference chapters only where the serving state semantics are genuinely different.
```

#### AP-14 — Advanced preference optimization variants · **Completed**

```text
Expand the optional preference-optimization material in content/ai-fine-tuning.md with a small, dated method-selection section. Compare objectives, data requirements, stability, reference/reward-model dependence, eval difficulty, and operational complexity for selected established variants; explain relationships to SFT and verifiable rewards. Use primary sources and do not present a newest method as a default production requirement.
```

### 12.8 Agent, protocol, and framework implementation additions

#### AP-15 — Streaming and durable execution · **Completed**

```text
Add an event-sourced streaming/resume guide and lab around Agent Harness/LangGraph concepts. Specify run/step/event IDs, monotonic cursors, heartbeat, cancellation races, fragmented tool arguments, replay/backfill, UI dedupe, and reconnection after external commit but before checkpoint. Separate durable run recovery from client stream recovery and test duplicate delivery, late events, cancellation, and unknown tool outcomes with a fake executor.
```

#### AP-16 — Context and memory engineering lab · **Completed**

```text
Expand the existing agent context/state material with a small executable memory lab. Account for every prompt slot's tokens and overhead, implement compaction with provenance, memory contradiction/supersession, TTL/deletion across checkpoint artifacts, tenant-scoped caches, and stale/injected-memory evals. Compare long-horizon quality/cost/latency against a no-long-term-memory baseline; do not equate a summary with authoritative state.
```

#### AP-17 — Remote MCP identity and lifecycle · **Completed**

```text
Create a version-pinned remote MCP guide/lab with initialize and tools/call exchanges, structured outputs, progress/cancel messages, session/SSE reconnect semantics, and the optional primitives relevant to the exercise (sampling/elicitation/roots; roots alone are not a security boundary). Verify all protocol claims against a cited official spec revision. Add scoped remote authorization, audience/resource checks as applicable, revocation, step-up consent, subject+actor audit, and a negative token-passthrough test without inventing universal OAuth requirements.
```

#### AP-18 — Sandbox assurance and attack cases · **Completed**

```text
Turn Agent Harness sandbox guidance into a defensive isolation lab. Add path/symlink traversal, excess process/memory, process-group cleanup, egress/DNS rebinding, metadata access, secret exposure, and artifact-export cases. State resource limits and residual risks, compare ordinary containers with stronger isolation choices at a high level, and run all attacks only against disposable mock/local environments—not real internal services.
```

#### AP-19 — Multi-agent coordination and interoperability · **Completed**

```text
Extend content/ai-agents-workflows.md beyond persona patterns with task/artifact contracts, orchestrator versus handoffs, per-subtask budget/permission propagation, cancellation trees, joins/timeouts, shared-state fencing/dedupe, and tests for correlated verifiers. Include a small single-agent-versus-coordinated-agents experiment and a concise, version-aware MCP versus A2A/interoperability comparison rather than advertising multi-agent complexity as inherently beneficial.
```

#### AP-20 — Version-pinned LangChain/LangGraph implementation · **Completed**

```text
Add one complete version-pinned LangChain/LangGraph example outside the conceptual API prose: typed tools, StateGraph state/reducers, checkpointer, interrupt/resume, model-independent write authorization, idempotent side effects, and fine-grained stream versus durable-run events. Pin dependencies, provide fake-model unit/integration tests, and document provider differences for tools, structured output, streaming, and cancellation. Keep core chapters framework-neutral.
```

### 12.9 Inference-specialist additions

#### AP-21 — Multimodal and realtime serving · **Completed**

```text
Add a specialist inference chapter on multimodal/realtime serving. Cover image preprocessing/dynamic resolution and visual-token budgets, encoder versus LLM stages and caching, multimodal prefix identity, heterogeneous batching/placement, audio codec/token cost, ASR/TTS/LLM boundaries, jitter, barge-in, cancellation, and realtime SLOs. Include a hand-worked VLM memory/TTFT budget and audio latency budget with explicit assumptions.
```

#### AP-22 — Constrained and structured decoding · **Completed**

```text
Add a constrained-decoding systems chapter covering grammar/JSON-schema compilation and cache, token masks/trie/FSM mechanics, heterogeneous schemas, speculation/chunked scheduling interactions, validity versus latency/throughput tradeoffs, streaming partial objects, and bounded repair/fallback cost. Add a deterministic structured-output load test with correctness assertions and no fabricated throughput numbers.
```

#### AP-23 — Multi-LoRA and adaptive-model serving · **Completed**

```text
Add a specialist multi-LoRA serving chapter with a base-plus-adapter memory ledger, GPU/CPU residency, hot-swap/cold-load policies, adapter-aware routing and batching/kernels, fairness/quotas, cache identity/isolation, and deletion/versioning. Supply warm/cold adapter capacity arithmetic and failure cases for wrong-adapter routing, tenant cache leakage, and cold-load SLO violations.
```

#### AP-24 — SLA, error budgets, and overload economics · **Completed**

```text
Extend the inference SLO/production material with a worked SLI/SLO/SLA and error-budget chapter. Define timeout/rejection/error denominators, multi-window burn-rate arithmetic, tenant-tier degradation, goodput versus contractual measurement, and N+1 availability cost. Connect to existing admission and fault-tolerance sections rather than re-explaining SLOs.
```

#### AP-25 — Unknown-output and fan-out scheduling · **Completed**

```text
Expand scheduling/KV material for unknown output lengths and n/best-of-N/beam/tree fan-out. Explain output-length estimates or adaptive reservation, deadline-aware admission, KV sharing/copy-on-write, branch dedupe, speculation interaction, and fairness/cost tradeoffs. Add simulator scenarios comparing policies on TTFT/ITL/goodput/KV high-water marks under heavy-tailed arrivals.
```

#### AP-26 — Quality-aware cascades and benchmark uncertainty · **Completed**

```text
Add a worked quality-aware model-cascade section linking AI System Design, Evaluation, and Inference Optimization. Model escalation rate, quality by route/slice, TTFT/total latency, fallback capacity, and cost per successful outcome; include threshold uncertainty and a changed-traffic sensitivity case. Add statistical comparison guidance for performance benchmarks without treating noisy microbenchmark differences as established improvements.
```

### 12.10 Executable lab prompts

Each lab should live in a small, consistently named directory (suggested `labs/ai/<lab-slug>/`) with its own README, pinned setup, fixtures, expected outputs, and tests. Use the existing project style and lightweight justified dependencies; do not make a hosted model or GPU mandatory for the deterministic baseline.

#### LP-01 — Classical ML baseline and decision lab · **Completed**

```text
Build a reproducible classical-ML lab with a small licensed/synthetic dirty tabular dataset containing group/time dependencies, missing values, imbalance, and near-duplicates. Compare trivial and appropriate simple baselines (for example logistic regression/GBDT when available); prevent preprocessing leakage; compute confusion-matrix and PR/calibration metrics; select a threshold from review capacity/expected cost; and analyze drift and slices. Include tests, a frozen eval protocol, and a ship/no-ship memo.
```

#### LP-02 — From-scratch DL/LLM mechanics lab · **Completed**

```text
Build a dependency-light numerical lab implementing numerical gradient checks, one optimizer update, causal attention with KV reuse, stable softmax, and tokenizer/decoding edge fixtures. Add hand-worked memory/parameter/optimizer calculations and shape/dtype/mask assertions, plus a deliberately broken implementation to diagnose. Include a small known-answer reference so learners verify mechanisms rather than only read output prose.
```

#### LP-03 — Evaluation statistics and judge-calibration lab · **Completed**

```text
Build an eval-statistics fixture with deterministic model/judge/human-label results, tenant clusters, repeated stochastic samples, and a deliberately contaminated set. Implement or use well-documented paired/clustered uncertainty calculations and judge agreement/bias slices; ask learners to choose a release under quality, latency, and safety constraints. Supply expected outputs, wrong-method examples, and explain what the statistics cannot repair.
```

#### LP-04 — RAG debugging lab · **Completed**

```text
Build a small corpus and retrieval harness with simple lexical/dense/hybrid baselines or fakes, labeled evidence, and broken traces containing stale, deleted, conflicting, multi-hop/table, unauthorized, and unsupported-citation cases. Measure retrieval separately from answer/citation quality, compare one change on fixed eval data, verify ACL canaries and abstention, and write a first-causal-layer failure report. Preserve source provenance and permissions.
```

#### LP-05 — Agent fault-injection lab · **Completed**

```text
Build a fake-model/fake-tool agent harness with durable intent/outbox and a state ledger. Inject timeout-after-commit, crash before/after intent, approval reject/edit, duplicate queue delivery, lease expiry/fencing, prompt injection, and two legitimate identical actions. Assert exactly one effect per authorized business intent, deterministic rejection of unauthorized calls, correct reconciliation of unknown outcomes, and a readable trace of each failure.
```

#### LP-06 — Inference measurement and scheduling simulator · **Completed**

```text
Build a discrete-event inference simulator or trace analyzer supporting heavy-tailed prompt/output lengths, unknown outputs, bursts, cache locality, chunked/continuous scheduling, fairness/deadlines, reservation, and preemption. Produce distribution-aware TTFT/ITL, timeout-inclusive goodput, KV high-water marks, starvation/fairness, and cost outputs. Include golden traces and numeric assertions; label simulation assumptions distinctly from measured hardware evidence.
```

#### LP-07 — MCP identity and streaming-resilience lab · **Completed**

```text
Build a small version-pinned MCP client/server with initialize and tools/call messages, scoped authorization, cancellation, fragmented streaming, reconnect/replay, and model-independent policy checks. Add negative tests for invalid audience/scope as applicable, revocation, token passthrough protection, duplicate responses/events, and exact-argument approval; preserve subject+actor audit metadata. Cite the protocol revision used and avoid requiring real third-party credentials.
```

#### LP-08 — Defensive sandbox incident lab · **Completed**

```text
Build a disposable mock sandbox test harness for path/symlink escape, process/memory limits, group cleanup, denied egress/DNS tricks, metadata endpoints, secret paths, and artifact export. Assert deny behavior and cleanup rather than actually targeting real resources. Record residual risks and required host/runtime controls; keep commands safe and non-destructive and provide an unprivileged local test path.
```

### 12.11 Curriculum and question-bank restructuring prompts

#### RP-01 — Reorder the roadmap and add role-specific paths · **Completed**

```text
Update content/ai-interview-prep.md and src/data/curriculum.json so an evaluation/safety primer precedes RAG/tool autonomy, coding/evaluation/safety recur by project stage, and MCP/LangChain/inference are role-specific detours rather than universal core requirements. Add coherent MLE, AI/LLM, Applied Scientist, Full-stack+AI, and Inference/Platform routes and prerequisites for new foundation topics only when those topics actually exist. Keep links and count invariants consistent.
```

#### RP-02 — Redesign question metadata, families, and coverage · **Completed**

```text
Implement the domain×format×level×role taxonomy and shared L1–L4 rubric in the content model, schemas, raw bank conventions, extractor, and practice selection as appropriate. Add backward-compatible familyId/variantOf metadata, prevent repeated family variants in one mock, and map existing levels without redefining Core differently by bank. Preserve stable IDs and the two raw source-of-truth banks. Add a balanced first set of derivation/coding/trace-debug/classical-ML/multimodal/behavioral-leadership cases and represent staff scenarios/designs in suitable timed formats rather than short answers. Do not hand-edit the generated JSON.
```

#### RP-03 — Consolidate canonical ownership and version-sensitive appendices · **Completed**

```text
Apply the ownership map in section 9.3 with focused edits: shorten duplicated Transformer, metric, RAG-eval, injection, SFT/preference, agent, and load-test explanations while preserving short recaps and meaningful application examples. Keep one versioned assumptions ledger for repeated inference scenarios. Move volatile engine/speculation inventories into explicit optional appendices with actual version/revision dates, and fix all internal links after moving content. Do not delete substantive coverage merely to reduce length.
```

#### RP-04 — Integrate the study plan, labs, and guided learning · **Completed**

```text
Update content/ai-study-plan.md with an initial diagnostic, role-specific substitutions, question/lab IDs per week, a classical ML project option, behavioral evidence starting in week 1, and coding/debugging plus optional inference readiness rows. Treat the one-week foundations block as review rather than from-zero mastery. Add one complete guided ML/data lesson as the new template (including checks/cards/questions and its reference topic integration), link only to labs that exist, and update required track/catalog counts/docs and validators coherently.
```

---

## Reference entry points

- [AI roadmap](../content/ai-interview-prep.md)
- [AI study plan](../content/ai-study-plan.md)
- [Mathematics, Probability & Statistics for ML](../content/ai-math-foundations.md)
- [Experimentation & Causal Inference](../content/ai-experimentation-causal-inference.md)
- [Data-Centric AI](../content/ai-data-centric.md)
- [Applied ML System Design](../content/ai-ml-system-design.md)
- [Responsible AI](../content/ai-responsible-ai.md)
- [ML fundamentals](../content/ai-ml-fundamentals.md)
- [Deep learning](../content/ai-deep-learning.md)
- [LLM fundamentals](../content/ai-llm-fundamentals.md)
- [Prompting and tools](../content/ai-prompting-tools.md)
- [RAG](../content/ai-rag.md)
- [Evaluation](../content/ai-evaluation.md)
- [Agents and workflows](../content/ai-agents-workflows.md)
- [Agent harness](../content/ai-agent-harness.md)
- [MCP](../content/ai-mcp.md)
- [LangChain and LangGraph](../content/ai-langchain.md)
- [Fine-tuning](../content/ai-fine-tuning.md)
- [AI system design](../content/ai-system-design.md)
- [MLOps](../content/ai-mlops.md)
- [Safety, privacy, and reliability](../content/ai-safety.md)
- [Coding and practical interviews](../content/ai-coding-interviews.md)
- [Inference book overview](../content/ai-inference-overview.md)
- [Staff LLM inference](../content/ai-staff-llm-inference.md)
- [Ranking & Recommender Systems](../content/ai-ranking-recommenders.md)
- [Multimodal, Document & Voice AI](../content/ai-multimodal-document-voice.md)
- [Reasoning, Verifiers & Modern Post-Training](../content/ai-reasoning-post-training.md)
- [Pretraining, Scaling & Distributed Training](../content/ai-pretraining-distributed-training.md)
- [AI Product & Human Oversight Design](../content/ai-product-human-oversight.md)
- [SSM & Hybrid Model Architectures](../content/ai-ssm-hybrid-architectures.md)
- [Multimodal & Realtime Serving](../content/ai-multimodal-realtime-serving.md)
- [Constrained & Structured Decoding](../content/ai-constrained-structured-decoding.md)
- [Multi-LoRA & Adaptive Model Serving](../content/ai-multi-lora-serving.md)
- [SLA, Error Budgets & Overload Economics](../content/ai-sla-error-budgets.md)
- [Unknown-Output & Fan-Out Scheduling](../content/ai-unknown-output-scheduling.md)
- [Quality-Aware Cascades & Benchmark Uncertainty](../content/ai-quality-cascades.md)
- [General interview bank](../scripts/sources/ai-interview-questions.md)
- [Production interview bank](../scripts/sources/ai-production-interview-questions.md)
- [AI question taxonomy, shared L1–L4 rubric, and scenario families](ai-question-taxonomy.md)
- [AI lab kit index, commands, and expected results](../labs/README.md)
- [Curriculum map](../src/data/curriculum.json)
- [Reference content model](content-model.md)
- [Multi-agent implementation plan (working history)](ai-reference-implementation-plan.md)
