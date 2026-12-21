# AI Interview Study Plan — 4-Week Intensive and 8-Week Standard

An execution plan for turning AI/ML knowledge into **interview-ready explanations, working artifacts, and measured evidence**. It complements the concept guide and question bank; it does not replace hands-on practice.

> **Preparation principle:** Do not count hours or finished tutorials as readiness. For each topic, produce four kinds of proof: a closed-book explanation, a working artifact, an evaluation result, and a tradeoff you can defend.

---

## Table of Contents

1. [How to use the AI guide](#how-to-use-the-ai-guide)
2. [Choose a schedule](#choose-a-schedule)
3. [4-week intensive plan](#4-week-intensive-plan)
4. [8-week standard plan](#8-week-standard-plan)
5. [Role-specific tracks](#role-specific-tracks)
6. [Hands-on projects](#hands-on-projects)
7. [Project write-up template](#project-write-up-template)
8. [Mock interview rubric](#mock-interview-rubric)
9. [Spaced revision checklist](#spaced-revision-checklist)
10. [How to discuss tradeoffs and metrics](#how-to-discuss-tradeoffs-and-metrics)
11. [Final readiness scorecard](#final-readiness-scorecard)
12. [Final checklist](#final-checklist)

---

## How to use the AI guide

Use the four resources for different jobs:

| Resource | Use it for | Do not use it for |
|---|---|---|
| [AI Interview Preparation](./ai-interview-prep.md) | Learning concepts, architectures, and production vocabulary | Passively rereading until everything feels familiar |
| [AI Interview Questions](./ai-interview-questions.md) | Scenario-first spoken answers, mechanism and tradeoff depth, follow-up twists, and behavioral blueprints | Memorizing scripts without personal evidence |
| [Staff LLM Inference & Architecture](./ai-staff-llm-inference.md) | Inference math, modern architecture levers, serving systems, staff scenarios, and rapid-fire drills | Reciting benchmark numbers without assumptions or measurements |
| [Production AI Interview Questions](./ai-production-interview-questions.md) | Senior scenario practice, staff-level design rounds, and production tradeoffs | Replacing hands-on incident or systems experience |
| This study plan | Scheduling, building proof, reviewing weaknesses, and assessing readiness | Treating completion as a substitute for measured skill |

### The learning loop

1. **Learn and recall:** Read one bounded topic, write a five-line explanation from memory, then answer questions without notes.
2. **Build and measure:** Create the smallest artifact that exposes real failure modes; compare it with a baseline on fixed data using quality and operational metrics.
3. **Explain and revisit:** Give a two-minute answer covering choice, alternative, tradeoff, evidence, and risk; schedule weak points for review.

Keep a log with: `date | topic/question | gap | artifact/experiment | result | next review | story supported`.

A topic is interview-ready only when you can:

- Define it, give an example, explain when it fails, and name a simpler alternative.
- Show an implementation, trace, evaluation table, or design diagram.
- Connect it to your decision, including what the evidence did **not** prove.

---

## Choose a schedule

Choose based on time until interviews and hours available each week, not an ideal pace you cannot sustain. Both schedules use the same project-based approach: the intensive plan compresses the feedback loops, while the standard plan leaves more time for fundamentals and repetition.

| Constraint | 4-week intensive | 8-week standard |
|---|---|---|
| Assumed availability | 25–30 focused hours/week | 10–12 focused hours/week |
| Best for | Interview loop is near; fundamentals already exist | Learning while working or filling larger gaps |
| Weekly rhythm | Five build/study days, one mock/review day, one rest/catch-up day | Three study sessions, one build block, one review/mock block |
| Scope control | Reuse one corpus and one agent domain; the main risk is breadth without retention | Same scope, with more time for fundamentals; avoid passive tutorial consumption |

Starting allocation for either plan: **30% concepts, 45% building/evaluation, 15% spoken answers, 10% spaced review**. Shift time toward measured weaknesses after week one.

Rules for both schedules:

- Keep one repository using public, synthetic, or licensed data. Every week must produce a demo, eval report, design document, or recorded mock—not just notes.
- Establish a simple baseline before trying a larger model, reranker, agent, or fine-tune. Reserve the final 20% of each week for review.
- If behind, cut stretch features before cutting evaluation, safety checks, or sleep.

---

## 4-week intensive plan

This plan assumes basic programming/ML familiarity and roughly 25–30 focused hours per week. Each week produces an artifact and measurable proof of skill, not just reading notes.

| Week | Goals and topics | Build artifact | Proof of skill |
|---|---|---|---|
| **1 — Foundations** | ML metrics, leakage, bias/variance, regularization; backpropagation and optimization; tokens, embeddings, attention, decoding, context limits | A small metrics/splitting notebook; one architecture explainer; a 20-question closed-book error log | Implement precision/recall/F1 correctly; diagnose three train/validation scenarios; explain attention and hallucination without notes |
| **2 — LLM applications and RAG** | Prompt contracts, structured output, tool schemas; ingestion, chunking, dense/BM25 retrieval, reranking, citations, abstention; retrieval and generation evals | **Project 1:** cited RAG service with a fixed corpus, baseline retriever, versioned eval set, and failure report | Show retrieval and generation metrics separately; demonstrate one unanswerable query and one permission or citation test; explain a failed configuration |
| **3 — Agents, harness, and adaptation** | Workflow versus agent, state and stopping, tool safety, runtime/eval harnesses, LangGraph concepts; prompting versus RAG versus LoRA/QLoRA | **Project 2:** support agent with simulated tools, traces, budgets, approvals, idempotency, and regression scenarios; **Project 3:** experiment plan | Replay a failed trajectory; prove an injected instruction cannot trigger an unauthorized write; compare fine-tuning against a frozen baseline on paper before training |
| **4 — Design and interview conversion** | AI system design, MLOps, drift, privacy, incident response, latency/cost; behavioral stories and project deep dives | Three timed design outlines; two polished project write-ups; two mock interviews; one-page tradeoff/metric sheet | Complete a 35–45 minute design with evals and rollback; answer project probes with personal decisions and measured outcomes; resit weak questions after 48 hours |

### Intensive-week daily pattern

- **Daytime:** 60–90 minutes of concepts and recall, a main build/evaluation block, then failure inspection and experiment updates.
- **End of day:** Record a two-minute explanation and schedule the weakest answer for review.
- **Mock day:** Use unfamiliar prompts under time pressure; do not pause to repair notes mid-answer.

---

## 8-week standard plan

This spreads the same outcomes over eight weeks at roughly 10–12 hours per week. The extra time goes into fundamentals, repeated evaluation, and revisiting weak areas rather than adding more tutorials.

| Week | Goals and topics | Build artifact | Proof of skill |
|---|---|---|---|
| **1 — ML reasoning** | Supervised learning, loss functions, bias/variance, regularization, class imbalance, leakage, train/validation/test discipline | Reproducible baseline on a small tabular or text dataset; metric and error-analysis notebook | Beat or honestly fail to beat a trivial baseline; justify the metric and split; identify three error slices |
| **2 — Deep learning and Transformers** | Computation graphs, backpropagation, initialization, normalization, optimizers, embeddings, attention, Transformer blocks, decoding | A tiny neural-network training exercise and an illustrated attention/context explainer | Debug a shape or gradient issue; explain pretraining versus post-training; calculate why context length affects cost |
| **3 — Prompting, tools, and RAG basics** | Task contracts, structured outputs, retries, tool schemas; parsing, chunking, indexing, retrieval, grounded prompts | First end-to-end RAG vertical slice over a small fixed corpus, including citations and "insufficient evidence" behavior | Demonstrate exact-term and semantic queries; trace an answer to source chunks; show at least three distinct failure categories |
| **4 — RAG evaluation and hardening** | Golden sets, Recall@k/MRR, groundedness, citation support, abstention, freshness, access control, latency and cost | **Project 1 complete:** baseline-versus-improved eval report, architecture diagram, and regression suite | Defend each design change with same-set evidence; test unanswerable and unauthorized cases; report quality with p95 latency and cost |
| **5 — Agents and harness engineering** | Deterministic workflows, bounded loops, state/checkpoints, tool permissions, idempotency, human approval, observability | **Project 2:** tool-using support agent with a runtime harness and repeatable evaluation harness | Run repeated trials, not one demo; inject tool failures and malicious content; show stop reasons, safe recovery, and cost per success |
| **6 — Fine-tuning and experiment design** | LoRA/QLoRA concepts, dataset governance, leakage-resistant splits, baselines, ablations, serving implications | **Project 3:** prompt-only versus adapter comparison with a frozen test set and model/experiment card | Reproduce the reported table; explain wins and regressions by slice; state whether the added operational complexity is justified |
| **7 — System design and production** | Requirements, capacity and constraints, model routing, caching, queues, monitoring, drift, rollback, incident response, threat modeling | Three designs: document Q&A, transactional support agent, and one role-specific system; one game-day failure exercise | Draw clear trust boundaries; specify release gates and rollback; connect offline metrics to online guardrails without claiming automatic causality |
| **8 — Mocks and consolidation** | Mixed theory, project deep dives, behavioral ownership, disagreement, failure, and "do not use AI" judgment | Four mocks across formats; two STAR-L stories; final readiness scorecard and targeted revision deck | Answer follow-ups without changing the story; quantify personal contribution; close the loop on every critical rubric gap |

### Weekly review questions

- What can I now do without notes, and which failure did I observe directly rather than read about?
- Which metric changed on which dataset, what remains unmeasured, and what did I build that the role does not need?
- Which two questions should move to the front of next week's review queue?

---

## Role-specific tracks

The core skills overlap, but the emphasis changes with the role. Use the target job description to choose a track; do not prepare for research-level modeling if the loop is mostly product integration, or vice versa.

| Track | Emphasize | De-emphasize | Signature proof | Interview adjustment |
|---|---|---|---|---|
| **ML Engineer** | Data quality, splitting, feature/model baselines, optimization, metrics, error analysis, training/serving skew, deployment and drift | Complex agent personas or framework-specific trivia | Reproducible training pipeline plus model comparison, slice analysis, monitoring plan, and rollback | Expect more coding, ML fundamentals, and ML system design; still know LLM/RAG patterns if the team uses them |
| **AI/LLM Engineer** | LLM behavior, RAG, tool contracts, evals, agent harnesses, LangGraph-style state, latency/cost, safety | Training a foundation model from scratch unless the role explicitly requires it | Projects 1 and 2 with fixed eval sets, traces, security cases, and release gates | Lead with system behavior and evidence; be ready to implement a small retrieval or tool-use component live |
| **Full-stack + AI** | Product requirements, API design, streaming UX, auth, tenancy, background jobs, human fallback, testing, observability, cost controls | Novel model training and research derivations beyond role requirements | A usable vertical slice with server-side permissions, citations, loading/error/abstention states, feedback, and tests | Show that AI is one component of a reliable product; discuss accessibility, failure UX, and end-to-end ownership |
| **Applied Scientist** | Mathematical foundations, objectives, generalization, experiment design, ablations, uncertainty, literature comprehension, error analysis | Treating framework orchestration as the main scientific contribution | Project 3 plus a careful replication or ablation with strong baselines and limitations | Derive or reason from first principles when asked; distinguish empirical observations from explanations and speculation |

### Track-specific additions

- **ML Engineer:** Add batch-versus-online inference and training/serving consistency. **AI/LLM Engineer:** Add a model/provider swap; document behavioral differences rather than assuming portability.
- **Full-stack + AI:** Test streaming cancellation, retries, stale responses, tenant isolation, and fallback. **Applied Scientist:** Reproduce a small paper or derive an objective, stating setup differences.

---

## Hands-on projects

Build narrow, inspectable systems. A small project with a frozen test set and honest failure analysis is stronger evidence than a broad demo with no evaluation.

### Project 1 — RAG with citations and evals

**Goal:** Answer questions over a corpus you understand, cite supporting evidence, and abstain when evidence is insufficient.

**Suggested scope:** 30–100 public or synthetic documents and 40–60 evaluation queries. Include exact identifiers, paraphrases, multi-section evidence, unanswerable questions, and stale or conflicting sources.

1. **Preserve source structure:** Store source URI/ID, heading path, content version, and permissions metadata even if the first version is single-user.
2. **Build a baseline:** Start with BM25 or another simple retriever. Add dense, hybrid, or reranking stages only when the eval shows a reason.
3. **Ground generation:** Require claim-linked citations and an explicit insufficient-evidence path. Validate that cited IDs exist and that citation text supports the claim.
4. **Evaluate layers and operations:** Measure evidence Recall@k/MRR where labels permit; score correctness, groundedness, completeness, citation support, and abstention. Record indexing time, p95 latency, token use, and estimated cost per query.
5. **Run error analysis:** Label failures as parsing, chunking, retrieval, reranking, context assembly, generation, citation, or evaluation-label problems.

**Required artifacts:** architecture diagram, reproducible index build, frozen eval set, baseline/candidate table, five annotated traces, and a short limitations section.

**Proof of skill:** You can explain one change that improved a metric, one that did not, and why the final design is worth its latency and complexity.

**Stretch:** Add tenant-aware retrieval tests, incremental deletion/update, and index rollback. Never rely on a prompt to enforce authorization.

### Project 2 — Tool-using support agent with a harness

**Goal:** Resolve simulated support cases using policy retrieval and tools while keeping side effects bounded and auditable.

**Tools:** `get_order`, `search_policy`, and a simulated `issue_refund`. Keep identity, refund limits, and authorization in deterministic server-side code.

1. **Prefer a workflow:** Use explicit states for authentication, diagnosis, policy check, approval, action, and confirmation. Add model choice only where inputs genuinely vary.
2. **Build the runtime harness:** Add typed tool schemas, timeouts, maximum steps/tool calls, token or cost budgets, structured traces, checkpoints, and safe stop reasons.
3. **Control writes:** Require approval above a stated threshold, use idempotency keys, reject replayed operations, and distinguish retryable reads from non-retryable writes.
4. **Treat content as hostile:** Place prompt-injection text in an order note or policy document. Retrieved text must never expand tool permissions.
5. **Build and score the evaluation harness:** Use fixtures for happy paths, missing orders, ambiguity, timeouts, duplicate submissions, unauthorized refunds, and injections. Verify final tool/database state, not wording; run multiple trials where variability matters.

**Required artifacts:** state diagram, tool contracts, permission matrix, trace examples, adversarial test results, and a cost/latency summary.

**Proof of skill:** Given a failing trace, you can identify the first causal failure, add it as a regression case, and show that a prompt/model/graph change does not bypass the harness.

**Metrics:** verified resolution rate, incorrect or duplicate side effects, escalation behavior, invalid tool calls, steps per case, p95 latency, and cost per successful resolution.

### Project 3 — Fine-tuning comparison experiment

**Goal:** Test whether parameter-efficient fine-tuning improves a fixed task enough to justify its data and operational costs.

**Task choice:** Use strict ticket classification/prioritization or structured extraction with clear labels. Do not use frequently changing company facts as the target behavior.

1. **Define hypotheses:** Example: an adapter will improve schema validity or macro-F1 on a defined slice at acceptable serving cost. State what result would reject the hypothesis.
2. **Govern the data:** Use licensed or synthetic examples, remove secrets, deduplicate, and split by time or entity when random splitting would leak near-duplicates.
3. **Freeze and record the protocol:** Keep test data, parsing, instructions, and evaluation code fixed. Compare a trivial baseline, prompt-only model, and LoRA/QLoRA candidate. Record base revision, adapter targets/rank, quantization, sequence length, epochs, learning rate, hardware, and supported seeds.
4. **Evaluate broadly:** Report exact match/F1 or field-level metrics, schema validity, slice results, uncertainty estimates when practical, latency, memory, and training/serving cost.
5. **Make a decision:** Recommend prompting, the adapter, a smaller discriminative model, or more data. Include negative results and do not silently drop unfavorable slices.

**Required artifacts:** dataset card, experiment table, reproducible configuration, error analysis, adapter/model card, and a deployment/rollback recommendation.

**Proof of skill:** You can explain why the test set is trustworthy, whether the observed delta is meaningful, and what the adapter did not improve.

---

## Project write-up template

Copy this structure into each project README or interview-prep document. Replace every prompt with evidence; delete sections that are genuinely irrelevant.

```text
# Project name
## 1. Problem and user
- User/job, non-goals, and why a model is useful:
- Simplest non-LLM baseline:
## 2. Constraints
- Quality, latency, cost, privacy, freshness, and safety requirements:
- Assumptions I could not validate:
## 3. Data and permissions
- Sources, license/consent, snapshot, and preprocessing:
- Split strategy, leakage controls, retention, and deletion:
## 4. System design
- Architecture, trust boundaries, and deterministic business logic:
- Model, retrieval, tools, and state:
- Alternatives considered and why they were rejected:
## 5. Evaluation protocol
- Frozen dataset, slices, rubric, and release gate:
- Baseline/candidate configurations and deterministic checks:
- Human review and judge calibration:
## 6. Results
| Metric | Baseline | Candidate | Absolute delta | Slice/population | Caveat |
|---|---:|---:|---:|---|---|
| Quality |  |  |  |  |  |
| p95 latency |  |  |  |  |  |
| Cost per success |  |  |  |  |  |
## 7. Failure analysis and operations
- Three representative failures and their first causal layer:
- Safety/adversarial cases and what the evaluation does not establish:
- Versions, traces, monitoring, rollback, fallback, and scaling bottleneck:
## 8. Personal contribution and interview summary
- Decisions I made, a mistake/disagreement, and what I would do next:
- 30-second problem/result:
- Two-minute architecture/tradeoff and five-minute eval/failure deep dive:
```

---

## Mock interview rubric

Score each dimension from **1–4**: 1 = missing or incorrect, 2 = vocabulary without control, 3 = sound and structured, 4 = sound plus specific evidence and tradeoffs.

| Dimension | A strong performance | Common failure |
|---|---|---|
| **Problem framing** | Clarifies users, task, risks, scale, constraints, and non-goals before selecting technology | Starts drawing a vector database or agent immediately |
| **Fundamentals** | Gives precise definitions and diagnoses causes without overclaiming | Uses "learns patterns" or "attention understands" as a complete explanation |
| **Design judgment** | Starts simple, places deterministic logic correctly, and defends alternatives | Adds autonomy, fine-tuning, or microservices without a measured need |
| **Evaluation** | Defines data, baselines, slices, metrics, release gates, and uncertainty before declaring success | Reports one average, one demo, or an uncalibrated LLM-judge score |
| **Production and safety** | Covers trust boundaries, permissions, failure recovery, observability, versions, and rollback | Treats prompts, retries, or a framework as sufficient controls |
| **Communication and ownership** | States assumptions, responds to probes, separates personal work from team results, and admits limits | Hides behind "we," changes the story, or claims a failure mode is solved |

### Mock formats to rotate

- **Rapid fire + design:** Six fundamentals questions with an example and caveat each; then a 45-minute design covering requirements, architecture, evals/operations, and tradeoffs.
- **Project + debugging:** Drill one result into data, baseline, decisions, failures, and reproducibility; then give a broken trace or notebook and require hypotheses/tests before fixes.

After each mock, write the exact question that exposed a gap, the missing evidence, and one corrective action. Re-answer the same prompt after 48–72 hours and again with a changed constraint. A polished delivery does not cancel a critical authorization or evaluation error.

---

## Spaced revision checklist

| Review point | Closed-book task | Artifact task |
|---|---|---|
| **Day 1** | Explain the concept in five lines; answer one basic and one failure-mode question | Reproduce the key result or diagram without copying |
| **Day 3** | Answer a variant with a new constraint such as lower latency or stricter privacy | Inspect one trace/error and update the failure taxonomy |
| **Day 7** | Give a two-minute explanation and compare two alternatives | Rerun a small eval or rebuild the critical component from a clean state |
| **Day 14** | Complete a mixed mock without notes | Defend the project write-up against baseline, leakage, and safety probes |
| **Day 30** | Teach the topic, then answer an unfamiliar system-design follow-up | Refresh stale results and record what remains uncertain |

Move a card forward only after successful recall on separate days. A missed answer returns to Day 1. Prioritize weak, role-relevant topics rather than repeatedly reviewing favorites.

### Topic checklist

- [ ] **ML and deep learning:** I can choose metrics from error costs, explain leakage/validation, trace backpropagation, and discuss instability remedies.
- [ ] **LLM fundamentals:** I can explain tokens, attention, KV caching, decoding, context limits, and why fluency is not factuality.
- [ ] **Prompting/tools/agents:** I can specify schemas, authorization, and idempotent writes; bound a loop, verify completion, inspect traces, and evaluate repeated trials.
- [ ] **LangChain/LangGraph:** I can explain the abstraction used, its failure modes, and when direct code would be simpler.
- [ ] **Fine-tuning:** I can defend data, baseline, split, adapter configuration, evaluation, and serving tradeoffs.
- [ ] **System design/MLOps:** I can cover versions, scaling, p95 latency, cost, monitoring, drift, rollback, and incident response.
- [ ] **Behavioral:** I can tell failure, disagreement, tradeoff, and "no AI" stories with accurate personal attribution.

---

## How to discuss tradeoffs and metrics

### A six-step answer framework

1. **Objective and baseline:** Name the user outcome, quality metric, and simplest current alternative—including rules or doing nothing.
2. **Constraints and options:** Identify latency, cost, privacy, risk, expertise, and time limits; compare two or three credible designs without strawmen.
3. **Evidence:** Pair quality with operational and safety metrics on the same population and configuration.
4. **Decision and residual risk:** Choose, state what would change your mind, and define the rollout/rollback test.

Useful phrasing:

> "Under **[constraint]**, I would choose **[A]** over **[B]** because **[metric and slice evidence]**. The cost is **[tradeoff]**. I would validate it with **[experiment]**, keep **[guardrail]**, and roll back if **[predefined condition]**."

### Tradeoffs interviewers expect

| Decision | Choose the simpler option when | Pay for the more complex option when | Evidence to cite |
|---|---|---|---|
| **Prompting vs RAG vs fine-tuning** | Prompting meets behavior and knowledge needs | Retrieval supplies changing/private evidence; adapters improve measured behavior | Same-task quality, freshness, citation support, training and serving cost |
| **Small vs large model** | The small model passes the quality and risk bar | Hard slices improve enough to justify routing or escalation | Slice quality, p95 latency, cost per successful outcome, fallback rate |
| **Dense vs hybrid/reranked retrieval** | Dense retrieval already finds the labeled evidence | Exact terms or ranking errors remain material | Recall before reranking, ranking at serving cutoff, added latency |
| **Long context vs selective retrieval** | The relevant corpus is small and stable | Context cost/noise or permissions favor selection | Correctness by evidence position, tokens, latency, leakage tests |
| **Workflow vs agent** | Steps and compliance requirements are known | Observations genuinely change the path and evals show a benefit | Success over repeated trials, unsafe actions, steps, recovery, cost |
| **Build vs managed service** | Differentiation or control justifies ownership | Speed and existing capability matter more than customization | Total operating effort, portability, privacy, reliability, unit cost |

### Metrics: always specify the denominator and context

| Layer | Useful measures | Interview caveat |
|---|---|---|
| **Prediction/ML** | Precision, recall, F1, PR-AUC, calibration, MAE/RMSE as appropriate | Name the positive class, threshold, prevalence, and cost of each error |
| **Retrieval/ranking** | Recall@k, Precision@k, MRR, nDCG | Use labels aligned to the task and evaluate the actual serving cutoff |
| **Generation/RAG** | Correctness, groundedness, completeness, citation support, abstention | Define rubrics and review judges; fluent or cited output can still be wrong |
| **Agent** | Verified task success, unsafe/duplicate actions, escalation, steps, recovery | Inspect final environment state and repeated trials, not one transcript |
| **Operations** | Error rate, p50/p95/p99 latency, saturation, token use, cost per success | Streaming changes perceived latency; averages can hide tail failures |
| **Online/product** | Resolution, acceptance, escalation, retention or other predeclared outcomes | Use suitable experiment/rollout design and guardrails before claiming impact |

Strong metric statements include:

- **Change and population:** "From 0.72 to 0.79" is clearer than a relative change alone. Name the test set or production cohort, timeframe, and slices.
- **Paired constraints and uncertainty:** Report quality with p95 latency, cost, and safety; use repeated runs, confidence intervals, or qualitative limits when samples are small.
- **Attribution discipline:** Do not turn an offline metric gain into a claimed revenue or user-outcome gain without online evidence.

---

## Final readiness scorecard

Score each row **0–2**: 0 = cannot yet do it, 1 = can do it with notes or prompting, 2 = can do it unaided with a concrete example. This is a self-diagnostic, not a hiring prediction.

| Capability | Score (0–2) | Evidence to attach |
|---|---:|---|
| Explain ML fundamentals and diagnose evaluation flaws |  | Closed-book recording or metric notebook |
| Explain deep learning and Transformer mechanics at role-appropriate depth |  | Diagram plus debugging exercise |
| Choose and defend prompting, RAG, fine-tuning, or a combination |  | Decision memo with baseline |
| Build and evaluate a cited RAG system |  | Frozen eval table and failure traces |
| Build a bounded tool-using agent and inspect its harness |  | State/permission diagram and adversarial tests |
| Design a credible adaptation/fine-tuning experiment |  | Reproducible comparison and limitations |
| Run a structured AI system-design interview |  | Timed design with evals and rollback |
| Reason about production, privacy, security, latency, and cost |  | Threat model and operational metrics |
| Defend personal project decisions and failures |  | Two write-ups and mock feedback |
| Communicate assumptions, uncertainty, and tradeoffs concisely |  | Two-minute and ten-minute recordings |

**Total: ____ / 20**

- **0–9:** Rebuild foundations and complete one narrow vertical slice. **10–14:** Target low role-relevant rows and add measured failure analysis.
- **15–17:** Use mocks to remove hesitation and strengthen evidence. **18–20:** Maintain with mixed mocks and verify against external feedback.

Regardless of total, treat these as blockers: you cannot explain your own project, you have no fixed evaluation set, you use prompts as authorization, or you cannot state a baseline for your headline result.

---

## Final checklist

- [ ] I selected the track that matches the actual role and verified it against the job description.
- [ ] I completed the weekly artifacts rather than only reading or watching solutions.
- [ ] Every major project has a baseline, fixed evaluation data, slices, and failure analysis.
- [ ] RAG claims distinguish retrieval, generation, citation support, and access control; agent claims include verified state, repeated trials, bounded authority, and recovery.
- [ ] Fine-tuning claims include data governance, leakage controls, full configuration, and operational costs.
- [ ] I can discuss quality, safety, p95 latency, and cost per successful outcome together.
- [ ] I have at least two project stories and one failure story with accurate personal attribution.
- [ ] I have practiced "when would you not use AI?" and "why not a simpler baseline?"
- [ ] My review queue reflects current weaknesses, follows the schedule, and incorporates external mock feedback.
- [ ] I can state what my evidence does not prove and what I would test next.
