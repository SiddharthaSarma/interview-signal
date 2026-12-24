# AI Interview Preparation — Roadmap & Topic Index

A structured preparation path for **AI/ML/LLM engineering interviews**. Start here for the roadmap, then use the linked deep-dive pages for concepts, tradeoffs, system design, and practice.

> **Full forms:** For a consolidated reference of inference and architecture acronyms—including **TTFT = Time To First Token**, **TPOT = Time Per Output Token**, **KV = Key–Value**, **GQA = Grouped-Query Attention**, **MQA = Multi-Query Attention**, **MLA = Multi-head Latent Attention**, and **MoE = Mixture-of-Experts**—see the abbreviations table in [Staff LLM Inference & Architecture](ai-staff-llm-inference.md).

> **How to use this guide:** Don't memorize definitions in isolation. For every topic, be able to explain *what it is, why it matters, how it works, what can go wrong, and how you would measure success*.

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
| **Fundamentals** | Clear understanding of ML/DL/LLM concepts, not just framework names |
| **Engineering judgment** | Good choices under latency, cost, privacy, quality, and reliability constraints |
| **Evaluation mindset** | A concrete way to measure quality and detect regressions |
| **Production ownership** | Monitoring, safety, fallback behavior, debugging, and incident readiness |

| Role | Usually emphasizes | Best starting path |
|---|---|---|
| **ML Engineer** | Modeling, data, metrics, training, deployment | ML → Deep Learning → Evaluation → MLOps |
| **AI/LLM Engineer** | LLM apps, RAG, agents, evals, tool use, latency/cost | LLM → Prompting → RAG → Agents → Harness |
| **Applied Scientist** | Math/modeling depth, experimentation, research reasoning | ML → Deep Learning → LLM → Fine-tuning |
| **Full-stack + AI** | End-to-end product delivery and practical AI integration | Prompting → RAG → System Design → Safety |

---

## Topic map

### 1. Foundations

| Topic | What the deep dive covers |
|---|---|
| [ML Fundamentals](ai-ml-fundamentals.md) | Learning paradigms, core algorithms, validation, leakage, feature engineering, imbalance, metrics, calibration, tuning, and error analysis |
| [Deep Learning](ai-deep-learning.md) | Backpropagation, optimizers, activations, regularization, CNNs, RNNs, embeddings, attention, Transformers, transfer learning, and debugging training |
| [LLM Fundamentals](ai-llm-fundamentals.md) | Tokenization, Transformer internals, pretraining, instruction tuning, alignment, decoding, KV cache, context limits, hallucinations, and model selection |
| [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) | Advanced model architecture and serving physics: roofline math, GQA/MQA/MLA, MoE, quantization, speculative decoding, parallel placement, continuous batching, prefill/decode disaggregation, capacity, and 14 staff scenarios |

### 2. LLM application engineering

| Topic | What the deep dive covers |
|---|---|
| [Prompting & Tool Use](ai-prompting-tools.md) | Prompt structure, few-shot examples, structured outputs, tool/function calling, validation, retries, idempotency, human approval, and prompt debugging |
| [RAG Deep Dive](ai-rag.md) | Ingestion, chunking, embeddings, vector/keyword/hybrid retrieval, reranking, context construction, citations, retrieval evaluation, freshness, and security |
| [Agents & Workflows](ai-agents-workflows.md) | Deterministic workflows vs agents, orchestration patterns, planning, memory, tool use, multi-agent tradeoffs, stopping conditions, and recovery |
| [Agent Harness](ai-agent-harness.md) | The runtime and evaluation scaffolding around agents: context, tools, sandboxes, state, checkpoints, guardrails, traces, budgets, and success criteria |
| [Model Context Protocol (MCP)](ai-mcp.md) | Host/client/server architecture, tools/resources/prompts, discovery, transports, MCP vs function calling, harness integration, security, and reliability |
| [LangChain & LangGraph](ai-langchain.md) | LangChain building blocks, LCEL/Runnables, RAG implementation, tool calling, LangGraph state/workflows, LangSmith observability, testing, and production patterns |
| [Fine-Tuning & Model Adaptation](ai-fine-tuning.md) | Prompting vs RAG vs fine-tuning, SFT, preference optimization, LoRA/QLoRA, dataset design, evaluation, deployment, and when not to fine-tune |

### 3. Quality, design, and production

| Topic | What the deep dive covers |
|---|---|
| [Evaluation & Metrics](ai-evaluation.md) | Offline/online evals, golden sets, classic ML metrics, retrieval metrics, groundedness, LLM-as-judge, human review, agent evals, regression gates, and A/B testing |
| [AI System Design](ai-system-design.md) | A repeatable design framework plus case studies for document Q&A, support copilots, semantic search, moderation, summarization, and coding assistants |
| [MLOps & Production](ai-mlops.md) | Versioning, experiment tracking, CI/CD, deployment patterns, monitoring, drift, incident response, capacity, cost, and rollback |
| [Safety, Privacy & Reliability](ai-safety.md) | Prompt injection, data exfiltration, RAG poisoning, tool abuse, tenant isolation, PII, output validation, red teaming, and defense in depth |

### 4. Interview execution

| Topic | What the deep dive covers |
|---|---|
| [Coding & Practical Rounds](ai-coding-interviews.md) | Python/data exercises, metrics from scratch, retrieval code, API integration, debugging, testing non-deterministic systems, and take-home guidance |
| [Interview Question Bank](ai-interview-questions.md) | Scenario-first spoken model answers, mechanism and tradeoff depth, follow-up twists, system-design walkthroughs, behavioral blueprints, red flags, and interviewer questions |
| [Production AI Interview Questions](ai-production-interview-questions.md) | 25 constrained senior scenarios across reliability, cost, deployment, observability, and security, plus two staff-level design rounds and a scoring rubric |
| [Study Plan & Projects](ai-study-plan.md) | 4-week and 8-week plans, role-specific tracks, portfolio projects, mock-interview rubrics, and a readiness scorecard |

### 5. Learning: AI Inference Infra (deep-dive textbook)

For a shorter, interview-focused serving guide, read [Staff LLM Inference & Architecture](ai-staff-llm-inference.md). For the full 15-part engineering textbook from a single request through multi-node fleets, start with [AI Inference Infra — Overview](ai-inference-overview.md):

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

---

## Suggested learning order

The order below builds concepts before systems: fundamentals → application patterns → quality and operations → interview execution. Read it top to bottom. **Solid arrows are the core sequence; dotted arrows are optional, role-specific detours.** You can skip ahead for a role-specific need, but use the linked pages to fill gaps.

```mermaid
flowchart TD
    ML["ML Fundamentals"] -->|"then"| DL["Deep Learning"]
    DL -->|"then"| LLM["LLM Fundamentals"]
    LLM -->|"start applications"| PT["Prompting & Tool Use"]
    PT -->|"then"| RAG["RAG Deep Dive"]
    RAG -->|"then"| AG["Agents & Workflows"]
    AG -->|"then"| AH["Agent Harness"]
    AH -->|"then"| MCP["Model Context Protocol (MCP)"]

    LLM -.->|"optional: serving specialization"| INF["Staff LLM Inference & Architecture"]
    INF -.->|"full textbook (15 parts)"| INFB["AI Inference Infra — Overview"]
    LLM -.->|"optional: model adaptation"| FT["Fine-Tuning & Adaptation"]
    RAG -.->|"if using a framework"| LC["LangChain & LangGraph"]
    AG -.->|"if using a framework"| LC
    MCP -.->|"framework workflows"| LC

    RAG -->|"add evaluation"| EV["Evaluation & Metrics"]
    AG -->|"add evaluation"| EV
    EV -->|"then"| SD["AI System Design"]
    SD -->|"then"| OPS["MLOps & Production"]
    OPS -->|"then"| SAFE["Safety, Privacy & Reliability"]
    SAFE -->|"then"| CODE["Coding & Practical Rounds"]
    CODE -->|"then"| Q["Question Bank + Study Plan"]
```

**If time is short:** Prioritize **LLM Fundamentals → Prompting/Tools → RAG → Agents → Evaluation → AI System Design**. Add LangChain/LangGraph if the role uses them.

---

## Role-based study paths

### AI/LLM Engineer
1. [LLM Fundamentals](ai-llm-fundamentals.md)
2. [Prompting & Tool Use](ai-prompting-tools.md)
3. [RAG Deep Dive](ai-rag.md)
4. [Agents & Workflows](ai-agents-workflows.md) + [Agent Harness](ai-agent-harness.md)
5. [LangChain & LangGraph](ai-langchain.md) + [MCP](ai-mcp.md)
6. [Evaluation & Metrics](ai-evaluation.md) + [AI System Design](ai-system-design.md)
7. [Safety](ai-safety.md), [Coding](ai-coding-interviews.md), and the [Question Bank](ai-interview-questions.md)
8. [Production AI Interview Questions](ai-production-interview-questions.md) for constrained senior scenarios and the two staff-level design rounds
9. For inference-platform or infrastructure-heavy roles, add [Staff LLM Inference & Architecture](ai-staff-llm-inference.md)

### ML Engineer
1. [ML Fundamentals](ai-ml-fundamentals.md)
2. [Deep Learning](ai-deep-learning.md)
3. [Evaluation & Metrics](ai-evaluation.md)
4. [MLOps & Production](ai-mlops.md)
5. [AI System Design](ai-system-design.md)
6. Add [LLM Fundamentals](ai-llm-fundamentals.md) and [Fine-Tuning](ai-fine-tuning.md) for GenAI roles
7. For staff inference or serving roles, add [Staff LLM Inference & Architecture](ai-staff-llm-inference.md)

### Full-stack + AI
1. [Prompting & Tool Use](ai-prompting-tools.md)
2. [RAG Deep Dive](ai-rag.md)
3. [Agents & Workflows](ai-agents-workflows.md)
4. [AI System Design](ai-system-design.md)
5. [Safety](ai-safety.md) and [Evaluation](ai-evaluation.md)
6. Build one end-to-end project with UI, API, auth, observability, and cost controls

### Applied Scientist
1. [ML Fundamentals](ai-ml-fundamentals.md)
2. [Deep Learning](ai-deep-learning.md)
3. [LLM Fundamentals](ai-llm-fundamentals.md)
4. [Fine-Tuning & Model Adaptation](ai-fine-tuning.md)
5. [Evaluation & Metrics](ai-evaluation.md)

---

## Projects that prove your skills

Build fewer projects, but make them measurable and explainable.

### Project 1: Grounded document Q&A
- Ingest documents with structure-aware chunking and metadata.
- Use hybrid retrieval, reranking, citations, and an "insufficient context" path.
- Evaluate retrieval separately from answer quality.
- Track latency, token cost, and failure categories.

**Deep dives:** [RAG](ai-rag.md), [Evaluation](ai-evaluation.md), [System Design](ai-system-design.md)

### Project 2: Tool-using support agent
- Start with an explicit workflow; add agentic steps only where needed.
- Add tool schemas, permissions, idempotency, human approval, and audit logs.
- Build a harness with max steps, timeouts, tracing, and regression tasks.
- Measure task success, tool errors, cost per resolution, and escalation rate.

**Deep dives:** [Agents](ai-agents-workflows.md), [Agent Harness](ai-agent-harness.md), [MCP](ai-mcp.md), [LangChain & LangGraph](ai-langchain.md), [Safety](ai-safety.md)

### Project 3: Prompting vs RAG vs fine-tuning comparison
- Pick a narrow task with a clear metric.
- Compare a strong prompt baseline, a RAG variant, and (if justified) a small fine-tune.
- Report quality, latency, cost, maintenance burden, and failure modes.

**Deep dives:** [Fine-Tuning](ai-fine-tuning.md), [Evaluation](ai-evaluation.md), [MLOps](ai-mlops.md)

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
| **Week 1** | ML/DL/LLM fundamentals | Explain core concepts without notes |
| **Week 2** | Prompting, tools, RAG | Working grounded Q&A with citations |
| **Week 3** | Agents, harness, MCP, LangChain/LangGraph | Tool-using workflow with traces and limits |
| **Week 4** | Evaluation, safety, system design | Eval suite + one full system-design answer |
| **Weeks 5-6** | MLOps, fine-tuning tradeoffs, coding | Production checklist + coding practice |
| **Weeks 7-8** | Mocks and project stories | 2-3 polished project narratives |

See the full [Study Plan & Projects](ai-study-plan.md) for 4-week/8-week schedules and role-specific tracks.

---

## Final readiness checklist

- [ ] I can explain ML, deep learning, and LLM fundamentals clearly.
- [ ] I can choose between prompting, RAG, and fine-tuning with explicit reasoning.
- [ ] I can design and debug a RAG system, separating retrieval from generation failures.
- [ ] I can explain when an agent is justified and how a harness makes it reliable.
- [ ] I can explain MCP's host/client/server model, capabilities, and security boundaries.
- [ ] I can discuss LangChain/LangGraph without treating them as magic.
- [ ] For staff inference roles, I can reason quantitatively about prefill/decode, KV memory, architecture tradeoffs, scheduling, parallelism, quantization, and SLO-driven capacity.
- [ ] I can define offline and online evaluation before building.
- [ ] I can cover latency, cost, safety, privacy, monitoring, and rollback in system design.
- [ ] I can solve practical coding exercises and debug from logs/traces.
- [ ] I have 2-3 project stories with metrics, tradeoffs, failures, and lessons.
- [ ] I have practiced concise answers using the [Interview Question Bank](ai-interview-questions.md).
- [ ] For senior or platform roles, I can defend the constrained scenarios and design rounds in [Production AI Interview Questions](ai-production-interview-questions.md).
