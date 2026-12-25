# AI Interview Preparation — Roadmap & Topic Index

A structured preparation path for **AI/ML/LLM engineering interviews**. Start here for the roadmap, then use the linked deep-dive pages for concepts, tradeoffs, system design, and practice.

> **Full forms:** For a consolidated reference of inference and architecture acronyms—including **TTFT = Time To First Token**, **TPOT = Time Per Output Token**, **KV = Key–Value**, **GQA = Grouped-Query Attention**, **MQA = Multi-Query Attention**, **MLA = Multi-head Latent Attention**, and **MoE = Mixture-of-Experts**—see the abbreviations table in [Staff LLM Inference & Architecture](ai-staff-llm-inference.md).

> **How to use this guide:** Don't memorize definitions in isolation. For every topic, be able to explain *what it is, why it matters, how it works, what can go wrong, and how you would measure success*. Treat the sequence below as a default core path, not a prerequisite list for every role: the [role routes](#role-based-study-paths) swap in specialist depth and mark framework, protocol and inference work as role-specific detours.

---

## Table of Contents
1. [What AI interviews test](#what-ai-interviews-test)
2. [Topic map](#topic-map)
3. [Suggested learning order](#suggested-learning-order)
4. [Role-based study paths](#role-based-study-paths)
5. [Projects that prove your skills](#projects-that-prove-your-skills)
6. [How to answer AI interview questions](#how-to-answer-ai-interview-questions)
7. [Study plan at a glance](#study-plan-at-a-glance)
8. [Final readiness checklist](#final-readiness-checklist)

---

## What AI interviews test

The exact mix depends on the role. Clarify the role before preparing, but build a strong base across all four signals below.

| Signal | What strong candidates demonstrate |
|---|---|
| **Fundamentals** | Clear understanding of math/data, ML/DL/LLM concepts, and evaluation, not just framework names |
| **Engineering judgment** | Good choices under latency, cost, privacy, quality, and reliability constraints |
| **Evaluation mindset** | A concrete way to measure quality, compare baselines, and detect regressions before launch |
| **Production ownership** | Monitoring, safety, fallback behavior, debugging, and incident readiness |

| Role | Usually emphasizes | Best starting path |
|---|---|---|
| **ML Engineer** | Math/stats, data, classical ML, deep learning, evaluation, training/serving pipelines, MLOps, classical ML system design | Math/data → ML → DL → Evaluation → MLOps |
| **AI/LLM Engineer** | LLM fundamentals, eval/safety primer, prompting/tools, RAG, bounded agents, production, coding/debugging | ML → DL → LLM → Evaluation/Safety primer → Prompting → RAG → Agents |
| **Applied Scientist** | Math/modeling depth, experimentation and causal inference, research reasoning, post-training and ablations | Math/data → ML → DL → LLM → Fine-Tuning |
| **Full-stack + AI** | End-to-end product delivery: prompt contracts, RAG, auth/tenancy, product evaluation, streaming/degraded UX, human handoff | Foundations → Evaluation/Safety primer → Prompting → RAG → System Design |
| **Inference/Platform** | LLM mechanics, evaluation/quality gates, napkin math, gateway/engine/scheduling, observability, distributed/fleet, production design | LLM → Evaluation → Napkin Math → AI Inference Infra |

---

## Topic map

### 1. Math, data, and classical ML foundations

| Topic | What the deep dive covers |
|---|---|
| [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) | Linear algebra, gradients, probability, distributions, MLE/MAP, entropy/KL, numerical intuition, units, and failure analysis |
| [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) | Estimands, sampling, power and MDE, paired/clustered designs, guardrails, multiple comparisons, peeking, novelty, and quasi-experiments |
| [Data-Centric AI: Labels, Feedback & Synthetic Data](ai-data-centric.md) | Annotation taxonomies, agreement and adjudication, lineage, active learning, weak supervision, hard negatives, provenance, feedback loops, synthetic data, and decontamination |
| [Applied ML System Design](ai-ml-system-design.md) | Decision-loop framing, repeatable design framework, fraud/risk, anomaly detection, forecasting with delayed labels, and trade-offs |

### 2. Model foundations

| Topic | What the deep dive covers |
|---|---|
| [ML Fundamentals](ai-ml-fundamentals.md) | Learning paradigms, core algorithms, validation, leakage, feature engineering, imbalance, metrics, calibration, tuning, and error analysis |
| [Deep Learning](ai-deep-learning.md) | Backpropagation, optimizers, activations, regularization, CNNs, RNNs, embeddings, attention, Transformers, transfer learning, and debugging training |
| [LLM Fundamentals](ai-llm-fundamentals.md) | Tokenization, Transformer internals, pretraining, instruction tuning, alignment, decoding, KV cache, context limits, hallucinations, and model selection |
| [Fine-Tuning & Model Adaptation](ai-fine-tuning.md) | Prompting vs RAG vs fine-tuning, SFT, preference optimization, LoRA/QLoRA, dataset design, evaluation, deployment, and when not to fine-tune |

### 3. Evaluation, safety, and responsible AI

Read this primer **before** prompting, RAG, or tool autonomy, so every build has a baseline, a metric, a failure taxonomy, and a trust boundary from the start.

| Topic | What the deep dive covers |
|---|---|
| [Evaluation & Metrics](ai-evaluation.md) | Offline/online evals, golden sets, classic ML metrics, retrieval metrics, groundedness, LLM-as-judge, human review, agent evals, regression gates, and A/B testing |
| [Safety, Privacy & Reliability](ai-safety.md) | Prompt injection, data exfiltration, RAG poisoning, tool abuse, tenant isolation, PII, output validation, red teaming, and defense in depth |
| [Responsible AI: Fairness, Human Factors & Governance](ai-responsible-ai.md) | Measurement and subgroup bias, incompatible fairness criteria, automation bias, accessible review, appeals and redress, audit evidence, and dated governance snapshots |

### 4. LLM application engineering

MCP and LangChain/LangGraph are optional application branches here, not universal prerequisites: use them when the role or project actually uses them.

| Topic | What the deep dive covers |
|---|---|
| [Prompting & Tool Use](ai-prompting-tools.md) | Prompt structure, few-shot examples, structured outputs, tool/function calling, validation, retries, idempotency, human approval, and prompt debugging |
| [RAG Deep Dive](ai-rag.md) | Ingestion, chunking, embeddings, vector/keyword/hybrid retrieval, reranking, context construction, citations, retrieval evaluation, freshness, and security |
| [Agents & Workflows](ai-agents-workflows.md) | Deterministic workflows vs agents, orchestration patterns, planning, memory, tool use, multi-agent tradeoffs, stopping conditions, and recovery |
| [Agent Harness](ai-agent-harness.md) | The runtime and evaluation scaffolding around agents: context, tools, sandboxes, state, checkpoints, guardrails, traces, budgets, and success criteria |
| [Model Context Protocol (MCP)](ai-mcp.md) | Host/client/server architecture, tools/resources/prompts, discovery, transports, MCP vs function calling, harness integration, security, and reliability |
| [LangChain & LangGraph](ai-langchain.md) | LangChain building blocks, LCEL/Runnables, RAG implementation, tool calling, LangGraph state/workflows, LangSmith observability, testing, and production patterns |

### 5. Quality, production, and design

| Topic | What the deep dive covers |
|---|---|
| [MLOps & Production](ai-mlops.md) | Versioning, experiment tracking, CI/CD, deployment patterns, monitoring, drift, incident response, capacity, cost, and rollback |
| [AI System Design](ai-system-design.md) | A repeatable design framework plus case studies for document Q&A, support copilots, semantic search, moderation, summarization, and coding assistants |
| [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) | Advanced model architecture and serving physics: roofline math, GQA/MQA/MLA, MoE, quantization, speculative decoding, parallel placement, continuous batching, prefill/decode disaggregation, capacity, and 14 staff scenarios |

For a shorter, interview-focused serving guide, read [Staff LLM Inference & Architecture](ai-staff-llm-inference.md). Specialists should then use the full [Learning: AI Inference Infra](#7-learning-ai-inference-infra-deep-dive-textbook) textbook below.

### 6. Interview execution

| Topic | What the deep dive covers |
|---|---|
| [Coding & Practical Rounds](ai-coding-interviews.md) | Python/data exercises, metrics from scratch, retrieval code, API integration, debugging, testing non-deterministic systems, and take-home guidance |
| [Interview Question Bank](ai-interview-questions.md) | Scenario-first spoken model answers, mechanism and tradeoff depth, follow-up twists, system-design walkthroughs, behavioral blueprints, red flags, and interviewer questions |
| [Production AI Interview Questions](ai-production-interview-questions.md) | 25 constrained senior scenarios across reliability, cost, deployment, observability, and security, plus 3 Track 6 staff scenarios (timed design/incident prompts) and a scoring rubric |
| [Study Plan & Projects](ai-study-plan.md) | 4-week and 8-week plans, role-specific tracks, portfolio projects, mock-interview rubrics, and a readiness scorecard |

### 7. Learning: AI Inference Infra (deep-dive textbook)

For the full 15-part engineering textbook from a single request through multi-node fleets, start with [AI Inference Infra — Overview](ai-inference-overview.md). It is a role-specialized track for inference/platform work, not a universal prerequisite for application roles.

| Chapter | Topic |
|---|---|
| **Overview** | [AI Inference Infra — Overview](ai-inference-overview.md) — reading map, conventions, and capstone project |
| **Ch. 1** | [Life of an LLM Call](ai-inference-life-of-a-call.md) — prompt to streamed tokens, prefill vs decode, TTFT/TPOT |
| **Ch. 2** | [Napkin Math: Tokens, VRAM & Cost](ai-inference-napkin-math.md) — weight memory, KV cache, FLOPs, bandwidth, cost |
| **Ch. 3** | [Inference Gateways & Streaming](ai-inference-gateway-serving.md) — control plane, data plane, SSE, backpressure |
| **Ch. 4** | [Inference Engine Surgery](ai-inference-engine-surgery.md) — scheduler loops, paged KV allocation, prefix cache, vLLM/SGLang |
| **Ch. 5** | [Observability & Profiling](ai-inference-observability-profiling.md) — SLOs, traces, profiler timelines, tail-safe load tests |
| **Ch. 6** | [Kernel Engineering & Quantization](ai-inference-kernels-quantization.md) — FlashAttention, numeric formats, FP8/INT8/INT4 |
| **Ch. 7** | [KV Cache Management](ai-inference-kv-cache.md) — allocation, sharing, eviction, offloading |
| **Ch. 8** | [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md) — continuous batching, chunked prefill, latency vs throughput |
| **Ch. 9** | [Dense, Sparse & MoE Serving](ai-inference-dense-sparse-moe.md) — architecture economics, expert routing, memory bandwidth |
| **Ch. 10** | [Cluster & Fleet Engineering](ai-inference-cluster-fleet.md) — hardware selection, headroom, routing, autoscaling |
| **Ch. 11** | [Distributed Inference & Parallelism](ai-inference-distributed.md) — DP, TP, PP, EP, CP, collectives |
| **Ch. 12** | [Optimization Playbook](ai-inference-optimization.md) — bottleneck-driven tuning order and rollback |
| **Ch. 13** | [Production System Design & Incidents](ai-inference-system-design.md) — reference architectures, overload, postmortems |
| **Ch. 14** | [Practice & Interview Readiness](ai-inference-practice-interviews.md) — applied labs, scenarios, capstone rubric |

### 8. Specialist tracks

Pick these after the core path, according to the role's loop and the projects you can defend.

| Topic | What the deep dive covers |
|---|---|
| [Ranking & Recommender Systems](ai-ranking-recommenders.md) | Candidate generation, negative sampling, ranker features and bias, calibration, diversity, cold start, exploration, offline/counterfactual metrics, and online experiments |
| [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md) | Document capture/OCR/layout, vision-language retrieval, ASR/diarization/TTS, cross-modal grounding, modality datasets and metrics, and streaming budgets |
| [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md) | SFT, preference optimization, verifier-driven RL, outcome/process rewards, best-of-N, test-time compute, distillation, and reward hacking |
| [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md) | Data mixtures, scaling laws, DDP/FSDP/ZeRO/TP/PP, mixed precision, optimizer memory, checkpointing, MFU, and measured throughput |
| [AI Product & Human Oversight Design](ai-product-human-oversight.md) | Decision support vs autonomy, evidence presentation, abstention and clarification, meaningful approval, reviewer ergonomics, partial failure and redress, adoption and product outcome metrics |
| [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md) | Per-token memory vs fixed state, attention and recurrence mechanics, hybrid designs, serving state, retrieval/copying, kernels, and training implications |
| [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md) | Multi-stage pipelines, image resolution budgets, multimodal prefix identity, heterogeneous batching, audio codec/token economics, barge-in, jitter, and realtime SLOs |
| [Constrained & Structured Decoding](ai-constrained-structured-decoding.md) | Two enforcement layers, schema-to-mask compilation, token masks/tries/FSM, compilation caching, speculation and chunked scheduling, streaming partial objects, and bounded repair |
| [Multi-LoRA & Adaptive Model Serving](ai-multi-lora-serving.md) | Base-plus-adapter residency ledger, warm/cold adapter loading, adapter-aware routing/batching/kernels, quotas, cache isolation, deletion, and failure modes |
| [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md) | Error-budget denominators, multi-window burn rates, tenant tiers, overload economics, goodput vs contractual measurement, N+1 availability, and cost of nines |
| [Unknown-Output & Fan-Out Scheduling](ai-unknown-output-scheduling.md) | Output-length estimation and adaptive reservation, deadline-aware admission, KV sharing/copy-on-write, branch dedupe, fan-out patterns, and fairness/cost tradeoffs |
| [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md) | Cascade arithmetic by route and slice, quality/cost/latency/capacity tradeoffs, threshold uncertainty, fallback capacity, and benchmark comparison without overclaiming |

---

## Suggested learning order

The core sequence below builds judgment before implementation: role diagnostic → math/data/classical ML → DL/LLM fundamentals → evaluation and safety primer → prompting and structured tools → RAG with evaluation embedded → bounded agents and durable harness → deep evaluation/MLOps/system design → coding and mocks → specialist tracks. Read it top to bottom for the default path. **Solid arrows are the core sequence; dotted arrows are optional, role-specific detours.** You can skip ahead for a role-specific need, but use the linked pages to fill gaps.

1. **Role diagnostic and prerequisites.** Identify the target loop and assess programming, math, classical ML, and production experience. Use the role routes below to pick the depth before you start.
2. **Math, data, and classical ML foundations.** [Math, Probability & Statistics](ai-math-foundations.md) → [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) → [Data-Centric AI](ai-data-centric.md) → [Applied ML System Design](ai-ml-system-design.md). Include one classical baseline/evaluation artifact early.
3. **Deep-learning and LLM fundamentals.** [ML Fundamentals](ai-ml-fundamentals.md) → [Deep Learning](ai-deep-learning.md) → [LLM Fundamentals](ai-llm-fundamentals.md). Add derivations and small shape/gradient/decoding exercises.
4. **Evaluation and safety primer.** [Evaluation & Metrics](ai-evaluation.md) → [Safety, Privacy & Reliability](ai-safety.md). Learn baselines, datasets, slices, trust boundaries, authorization, and uncertainty before building tool-using systems.
5. **Prompting, structured output, and tool contracts.** [Prompting & Tool Use](ai-prompting-tools.md). Add actual schema, partial-stream, timeout, and validation exercises.
6. **Retrieval/RAG with evaluation embedded.** [RAG Deep Dive](ai-rag.md). Begin with simple search and a retrieval baseline; add complexity only for measured failures.
7. **Agents and durable harness mechanics.** [Agents & Workflows](ai-agents-workflows.md) → [Agent Harness](ai-agent-harness.md). Prefer a bounded workflow first; then add controlled autonomy and fault injection. Add [MCP](ai-mcp.md) or [LangChain & LangGraph](ai-langchain.md) only when the role or project uses them.
8. **Deep evaluation, MLOps, and system design.** [AI System Design](ai-system-design.md) → [MLOps & Production](ai-mlops.md) → [Responsible AI](ai-responsible-ai.md). Integrate operations, rollback, product outcomes, and incident response.
9. **Coding, project defense, and mock interviews.** [Coding & Practical Rounds](ai-coding-interviews.md) → [Interview Question Bank](ai-interview-questions.md) → [Production AI Interview Questions](ai-production-interview-questions.md), using [Study Plan & Projects](ai-study-plan.md) for role-specific mixes and artifacts rather than only spoken questions.
10. **Specialist tracks.** Add inference, multimodal, ranking/recommenders, post-training/training infrastructure, product/human-oversight, or serving-specialist depth from the [specialist topic map](#8-specialist-tracks) once the core path is solid.

```mermaid
flowchart TD
    PREP["Role diagnostic & prerequisites"] -->|"then"| MATH["Math, Probability & Statistics"]
    MATH -->|"then"| EXP["Experimentation & Causal Inference"]
    EXP -->|"then"| DATA["Data-Centric AI"]
    DATA -->|"then"| MLSD["Applied ML System Design"]
    MLSD -->|"then"| ML["ML Fundamentals"]
    ML -->|"then"| DL["Deep Learning"]
    DL -->|"then"| LLM["LLM Fundamentals"]
    LLM -->|"then"| EVAL["Evaluation & Metrics"]
    EVAL -->|"then"| SAFE["Safety, Privacy & Reliability"]
    SAFE -->|"then"| PT["Prompting & Tool Use"]
    PT -->|"then"| RAG["RAG Deep Dive"]
    RAG -->|"then"| AG["Agents & Workflows"]
    AG -->|"then"| AH["Agent Harness"]
    AH -->|"then"| SD["AI System Design"]
    SD -->|"then"| OPS["MLOps & Production"]
    OPS -->|"then"| RAI["Responsible AI"]
    RAI -->|"then"| CODE["Coding & Practical Rounds"]
    CODE -->|"then"| Q["Question Banks + Study Plan"]

    LLM -.->|"optional: model adaptation"| FT["Fine-Tuning & Adaptation"]
    RAG -.->|"role-specific: framework"| LC["LangChain & LangGraph"]
    AG -.->|"role-specific: framework"| LC
    AH -.->|"role-specific: protocol"| MCP["Model Context Protocol (MCP)"]
    LLM -.->|"role-specific: serving specialization"| INF["Staff LLM Inference & Architecture"]
    INF -.->|"full textbook (15 parts)"| INFB["AI Inference Infra — Overview"]
    OPS -.->|"role-specific: specialist depth"| SPEC["Specialist Tracks: ranking, multimodal, post-training, pretraining, product, SSM, serving"]
```

**If time is short:** Prioritize **Math/Data → ML → Deep Learning → LLM Fundamentals → Evaluation + Safety → Prompting/Tools → RAG → Agents → AI System Design**. Add MCP, LangChain/LangGraph, or inference chapters only if the target role uses them.

### Evaluation, safety, and coding recur by project stage

Evaluation, safety, and coding are not one-time stops on the roadmap. Revisit them at every project stage:

| Project stage | Evaluation thread | Safety thread | Coding and debugging thread |
|---|---|---|---|
| **Frame and baseline** | Define the success metric, slices, baseline, and offline eval design before choosing a model | Classify data sensitivity, access boundaries, abuse cases, and human-review requirements | Implement the baseline and metric from scratch; make the evaluation reproducible |
| **Retrieval/RAG** | Evaluate retrieval separately from answer quality; check contamination, freshness, and groundedness | Enforce ACL/tenant filtering, injection defenses, poisoning checks, and safe citations | Chunking/indexing scripts, retrieval debugging, citation validation, failure-case tests |
| **Agents and tools** | Task success, trace-based evals, regression tasks, cost per resolution, escalation rate | Tool permissions, approval and editable arguments, idempotency, sandboxing, audit logs | Tool schema validation, timeout/retry logic, idempotency tests, fault injection |
| **Production and rollback** | Online metrics, A/B and guardrails, drift and incident review, benchmark uncertainty | Red teaming, fallbacks, privacy controls, audit evidence, incident response | Load tests, telemetry and trace analysis, incident/debug drills, rollback verification |
| **Specialist extension** | Slice-aware quality, cascade/benchmark uncertainty, route-specific metrics | Domain-specific privacy, fairness, and human-oversight requirements | Capacity models, profiling/simulation, constrained-output or scheduler tests |

---

## Role-based study paths

These routes share the same core and swap in specialist depth. The core emphasis column is what the loop will probe; the specialist swaps column marks detours that are role-specific rather than universal prerequisites.

| Role | Core emphasis | Role-specific detours and specialist swaps |
|---|---|---|
| **AI/LLM Engineer** | LLM fundamentals, eval/safety primer, prompting/tools, RAG, bounded agents, production, coding/debugging | Optional MCP/LangChain; multimodal, product/oversight, and reasoning concepts; only the inference chapters needed for API/cost/SLO decisions |
| **ML Engineer** | Math/stats, data, classical ML, deep learning, evaluation, training/serving pipelines, MLOps, classical ML system design | Replace some framework/agent work with ranking, forecasting/fraud, and distributed-training material only if required |
| **Applied Scientist** | Math/probability/statistics, experimentation and causal inference, DL/LLM mechanisms, post-training/adaptation, ablations, uncertainty, research/code exercises | Reasoning/verifiers, pretraining/scaling, SSM/hybrid architectures, paper replication, and derivation-heavy mocks |
| **Full-stack + AI** | Prompt contracts, RAG, auth/tenancy, product evaluation, streaming/cancel/reconnect UI, degraded/failure UX, human handoff, cost and testing | Multimodal/realtime product engineering and a small agent project; de-emphasize low-level kernels |
| **Inference/Platform** | LLM mechanics, evaluation/quality gates, napkin math, gateway/engine/scheduling, observability, distributed/fleet, production design, incident practice | The full inference book, staff scenarios/design, profiling/simulator lab, constrained decoding, multi-LoRA, SLA economics, unknown-output scheduling, and quality cascades |

### AI/LLM Engineer

Core emphasis: LLM fundamentals, evaluation and safety, prompting/tools, RAG, bounded agents, production, and coding/debugging.

1. Role diagnostic: build [Study Plan & Projects](ai-study-plan.md) and use [Math, Probability & Statistics](ai-math-foundations.md) → [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) → [Data-Centric AI](ai-data-centric.md) to the depth your target loop probes.
2. [ML Fundamentals](ai-ml-fundamentals.md) → [Deep Learning](ai-deep-learning.md) → [LLM Fundamentals](ai-llm-fundamentals.md).
3. [Evaluation & Metrics](ai-evaluation.md) + [Safety, Privacy & Reliability](ai-safety.md) as the primer — baselines, datasets, slices, trust boundaries, authorization, and uncertainty before tool-using systems.
4. [Prompting & Tool Use](ai-prompting-tools.md) → [RAG Deep Dive](ai-rag.md) with evaluation embedded → [Agents & Workflows](ai-agents-workflows.md) + [Agent Harness](ai-agent-harness.md).
5. [AI System Design](ai-system-design.md), [MLOps & Production](ai-mlops.md), and [Responsible AI](ai-responsible-ai.md); revisit evaluation, safety, and coding at each project stage using the table above.
6. [Coding & Practical Rounds](ai-coding-interviews.md), [Interview Question Bank](ai-interview-questions.md), and [Production AI Interview Questions](ai-production-interview-questions.md) for constrained senior scenarios and staff-level design rounds.

Role-specific detours: [MCP](ai-mcp.md) only if the role uses tool servers or protocol integration; [LangChain & LangGraph](ai-langchain.md) only if the role uses the framework; [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md), [AI Product & Human Oversight Design](ai-product-human-oversight.md), and [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md) when the product surface calls for them; add [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) only for API/cost/SLO decisions.

### ML Engineer

Core emphasis: math/stats, data, classical ML, deep learning, evaluation, training/serving pipelines, MLOps, and classical ML system design.

1. [Math, Probability & Statistics](ai-math-foundations.md) → [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) → [Data-Centric AI](ai-data-centric.md) → [Applied ML System Design](ai-ml-system-design.md).
2. [ML Fundamentals](ai-ml-fundamentals.md) → [Deep Learning](ai-deep-learning.md), then [Evaluation & Metrics](ai-evaluation.md) → [MLOps & Production](ai-mlops.md).
3. [AI System Design](ai-system-design.md) for classical ML design prompts; add [Safety, Privacy & Reliability](ai-safety.md) and [Responsible AI](ai-responsible-ai.md) for production risk and governance.
4. Add [LLM Fundamentals](ai-llm-fundamentals.md), [Prompting & Tool Use](ai-prompting-tools.md), and [Fine-Tuning & Model Adaptation](ai-fine-tuning.md) for GenAI roles; read [RAG Deep Dive](ai-rag.md) and [Agents & Workflows](ai-agents-workflows.md) when the team ships LLM features.
5. Practice with [Coding & Practical Rounds](ai-coding-interviews.md), the [Interview Question Bank](ai-interview-questions.md), and the [Production AI Interview Questions](ai-production-interview-questions.md).

Role-specific swaps: replace some framework/agent work with [Ranking & Recommender Systems](ai-ranking-recommenders.md), [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md), or [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md) only if the role requires them; add [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) for serving-heavy roles. MCP and LangChain are optional unless the team uses them.

### Applied Scientist

Core emphasis: math/probability/statistics, experimentation and causal inference, DL/LLM mechanisms, post-training/adaptation, ablations, uncertainty, and research/code exercises.

1. [Math, Probability & Statistics](ai-math-foundations.md) → [Experimentation & Causal Inference](ai-experimentation-causal-inference.md) → [Data-Centric AI](ai-data-centric.md) → [Applied ML System Design](ai-ml-system-design.md).
2. [ML Fundamentals](ai-ml-fundamentals.md) → [Deep Learning](ai-deep-learning.md) → [LLM Fundamentals](ai-llm-fundamentals.md) → [Fine-Tuning & Model Adaptation](ai-fine-tuning.md).
3. [Evaluation & Metrics](ai-evaluation.md) and [Safety, Privacy & Reliability](ai-safety.md) for measurement validity, abstention, uncertainty, and risk framing.
4. [Reasoning, Verifiers & Modern Post-Training](ai-reasoning-post-training.md), [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md), and [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md) as specialist depth; pair with [Ranking & Recommender Systems](ai-ranking-recommenders.md) or [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md) for applied research loops.
5. Research/code exercises and derivation-heavy mocks: use [Coding & Practical Rounds](ai-coding-interviews.md), [AI System Design](ai-system-design.md), and the [Interview Question Bank](ai-interview-questions.md); [AI Product & Human Oversight Design](ai-product-human-oversight.md) helps translate findings into product claims.

Role-specific detours: MCP and LangChain are optional unless the research stack uses them; inference chapters are optional unless you work on serving or efficiency. A paper-replication or ablation project plus a written uncertainty analysis is often stronger than breadth.

### Full-stack + AI

Core emphasis: prompt contracts, RAG, auth/tenancy, product evaluation, streaming/cancel/reconnect UI, degraded/failure UX, human handoff, and cost/testing.

1. [Math, Probability & Statistics](ai-math-foundations.md) → [Data-Centric AI](ai-data-centric.md) and [Applied ML System Design](ai-ml-system-design.md) for the data and decision-loop basics.
2. [LLM Fundamentals](ai-llm-fundamentals.md) → [Evaluation & Metrics](ai-evaluation.md) + [Safety, Privacy & Reliability](ai-safety.md) primer — include authorization, tenant isolation, and injection defenses before shipping a tool-using surface.
3. [Prompting & Tool Use](ai-prompting-tools.md) → [RAG Deep Dive](ai-rag.md) with retrieval and answer evaluation embedded → [Agents & Workflows](ai-agents-workflows.md) and [Agent Harness](ai-agent-harness.md) for bounded autonomy.
4. [AI System Design](ai-system-design.md), [MLOps & Production](ai-mlops.md), and [Responsible AI](ai-responsible-ai.md); add [AI Product & Human Oversight Design](ai-product-human-oversight.md) for approval flows, abstention, partial failure, and redress.
5. Build one end-to-end project with UI, API, auth, observability, and cost controls; revisit evaluation, safety, and coding at each stage with [Coding & Practical Rounds](ai-coding-interviews.md) and [Study Plan & Projects](ai-study-plan.md).

Role-specific swaps: add [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md) or [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md) for rich product surfaces and a small agent project; de-emphasize low-level kernels, and treat MCP/LangChain as optional framework detours.

### Inference/Platform

Core emphasis: LLM mechanics, evaluation/quality gates, napkin math, gateway/engine/scheduling, observability, distributed/fleet, production design, and incident practice.

1. [Math, Probability & Statistics](ai-math-foundations.md) and [Evaluation & Metrics](ai-evaluation.md) → [Safety, Privacy & Reliability](ai-safety.md) as quality/trust gates for serving decisions.
2. [LLM Fundamentals](ai-llm-fundamentals.md) is the required ML backbone; [Deep Learning](ai-deep-learning.md) and [Fine-Tuning & Model Adaptation](ai-fine-tuning.md) support adaptation and serving tradeoffs.
3. [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) → [AI Inference Infra — Overview](ai-inference-overview.md) and the 15-part inference textbook; pair napkin math and observability with [MLOps & Production](ai-mlops.md) and [AI System Design](ai-system-design.md).
4. Specialist swaps: [Constrained & Structured Decoding](ai-constrained-structured-decoding.md), [Multi-LoRA & Adaptive Model Serving](ai-multi-lora-serving.md), [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md), [Unknown-Output & Fan-Out Scheduling](ai-unknown-output-scheduling.md), [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md), [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md), and [SSM & Hybrid Model Architectures](ai-ssm-hybrid-architectures.md).
5. Practice with [Production AI Interview Questions](ai-production-interview-questions.md) staff scenarios/design rounds, [AI System Design](ai-system-design.md), and [Coding & Practical Rounds](ai-coding-interviews.md) for debugging and capacity work.

Role-specific detours: MCP and LangChain only when the platform connects agent/tool ecosystems; [AI Product & Human Oversight Design](ai-product-human-oversight.md) when serving SLOs meet human-review workflows.

---

## Projects that prove your skills

Build fewer projects, but make them measurable and explainable.

### Project 0: Classical baseline and decision artifact
- Pick a tabular or ranking/forecasting decision with delayed labels and a clear metric.
- Build a simple baseline, a validation plan with slices, and a short error analysis; show one negative result or unhelpful feature.
- State the data lineage, label quality, and monitoring plan before adding model complexity.

**Deep dives:** [Math, Probability & Statistics](ai-math-foundations.md), [Experimentation & Causal Inference](ai-experimentation-causal-inference.md), [Data-Centric AI](ai-data-centric.md), [Applied ML System Design](ai-ml-system-design.md)

### Project 1: Grounded document Q&A
- Ingest documents with structure-aware chunking and metadata.
- Use hybrid retrieval, reranking, citations, and an "insufficient context" path.
- Evaluate retrieval separately from answer quality, and build the evaluation set before tuning.
- Track latency, token cost, and failure categories; add prompt-injection and ACL checks before exposing it.

**Deep dives:** [RAG](ai-rag.md), [Evaluation](ai-evaluation.md), [Safety](ai-safety.md), [System Design](ai-system-design.md), [Multimodal, Document & Voice AI](ai-multimodal-document-voice.md)

### Project 2: Tool-using support agent
- Start with an explicit workflow; add agentic steps only where needed.
- Add tool schemas, permissions, idempotency, human approval, and audit logs.
- Build a harness with max steps, timeouts, tracing, and regression tasks.
- Measure task success, tool errors, cost per resolution, and escalation rate; red-team the tool boundary and approval path.

**Deep dives:** [Agents](ai-agents-workflows.md), [Agent Harness](ai-agent-harness.md), [MCP](ai-mcp.md), [LangChain & LangGraph](ai-langchain.md), [Safety](ai-safety.md), [AI Product & Human Oversight Design](ai-product-human-oversight.md)

### Project 3: Prompting vs RAG vs fine-tuning comparison
- Pick a narrow task with a clear metric.
- Compare a strong prompt baseline, a RAG variant, and (if justified) a small fine-tune.
- Report quality, latency, cost, maintenance burden, and failure modes; include an evaluation artifact and a safety review.

**Deep dives:** [Fine-Tuning](ai-fine-tuning.md), [Evaluation](ai-evaluation.md), [MLOps](ai-mlops.md), [Responsible AI](ai-responsible-ai.md)

### Project 4 (specialist option): Serving or specialist extension
- Take one specialist track — for example [Ranking & Recommender Systems](ai-ranking-recommenders.md), [Multimodal & Realtime Serving](ai-multimodal-realtime-serving.md), [Constrained & Structured Decoding](ai-constrained-structured-decoding.md), or [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md).
- Add a worked capacity or quality model, a bounded experiment, and a clear failure analysis.
- Show which evaluation, safety, and coding checks recur in that specialist setting.

**Deep dives:** [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), [AI Inference Infra — Overview](ai-inference-overview.md), [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md)

---

## How to answer AI interview questions

### For concept questions

Use this sequence:

1. **Define it** in one or two sentences.
2. **Explain why it exists** and what problem it solves.
3. **Describe how it works** at the right level of detail.
4. **State tradeoffs** (quality, latency, cost, complexity, privacy).
5. **Name failure modes** and how you would detect them.
6. **Give a concrete example** from a project or realistic scenario.

### For system-design questions

1. Clarify users, use case, success metric, and risk level.
2. Establish a simple baseline before proposing complex architecture.
3. Define data flow and the model/approach choice.
4. Design evaluation before claiming the system works.
5. Add safety, fallback, observability, and cost controls.
6. Discuss what you would improve with more scale or stricter requirements.

**Avoid:** listing tools without reasoning, claiming a technique "solves hallucinations," or skipping evaluation.

---

## Study plan at a glance

This is a default sequence, not a rigid calendar. Adjust it to your timeline, but keep the pattern of learning, building, measuring, and explaining.

| Phase | Focus | Output |
|---|---|---|
| **Week 1** | Math/data/classical ML + DL/LLM fundamentals | Classical baseline/evaluation artifact; explain core derivations and concepts without notes |
| **Week 2** | Evaluation/safety primer, prompting, RAG | Eval suite + grounded Q&A with citations and a safety review |
| **Week 3** | Agents, harness, and role-specific MCP/LangChain | Tool-using workflow with traces, limits, and approval |
| **Week 4** | Deep evaluation, MLOps, system design, responsible AI | Full system-design answer + incident/rollback and production checklist |
| **Weeks 5-6** | Coding, project defense, fine-tuning tradeoffs, specialist swaps | Coding drills + one specialist extension |
| **Weeks 7-8** | Mocks and project stories | 2-3 polished project narratives with metrics, failures, and tradeoffs |

See the full [Study Plan & Projects](ai-study-plan.md) for 4-week/8-week schedules and role-specific tracks.

---

## Final readiness checklist

- [ ] I can explain the math/statistics and data choices behind a model, metric, or evaluation decision.
- [ ] I can explain ML, deep learning, and LLM fundamentals clearly.
- [ ] I can choose between prompting, RAG, and fine-tuning with explicit reasoning.
- [ ] I can design an evaluation and safety primer before building RAG or tool-using systems: baselines, datasets, slices, trust boundaries, authorization, and uncertainty.
- [ ] I can design and debug a RAG system, separating retrieval from generation failures.
- [ ] I can explain when an agent is justified and how a harness makes it reliable.
- [ ] I can describe MCP's host/client/server model, capabilities, and security boundaries when the role uses it.
- [ ] I can discuss LangChain/LangGraph without treating them as magic when the role uses them.
- [ ] For staff inference roles, I can reason quantitatively about prefill/decode, KV memory, architecture tradeoffs, scheduling, parallelism, quantization, and SLO-driven capacity.
- [ ] I can define offline and online evaluation before building, and revisit evaluation, safety, and coding at each project stage.
- [ ] I can cover latency, cost, safety, privacy, monitoring, rollback, and responsible-AI governance in system design.
- [ ] I can solve practical coding exercises and debug from logs/traces.
- [ ] I can speak to one or two specialist tracks relevant to my target role and explain when those detours are needed.
- [ ] I have 2-3 project stories with metrics, tradeoffs, failures, and lessons.
- [ ] I have practiced concise answers using the [Interview Question Bank](ai-interview-questions.md).
- [ ] For senior or platform roles, I can defend the constrained scenarios and design rounds in [Production AI Interview Questions](ai-production-interview-questions.md).
