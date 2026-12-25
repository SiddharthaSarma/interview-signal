# AI Interview Study Plan — 4-Week Intensive and 8-Week Standard

An execution plan for turning AI/ML knowledge into **interview-ready explanations, working artifacts, and measured evidence**. It complements the concept guide, the guided lessons, the question banks, and the executable lab kit; it does not replace hands-on practice.

> **Preparation principle:** Do not count hours or finished tutorials as readiness. For each topic, produce four kinds of proof: a closed-book explanation, a working artifact, an evaluation result, and a tradeoff you can defend.
>
> **Revision note (24 December 2026):** this plan now opens with a role diagnostic, maps question IDs and lab deliverables into every week, treats the one-week ML/DL/LLM block as review rather than from-zero mastery, adds a classical ML project option, and adds coding/debugging and optional inference rows to readiness. The new guided lesson *Data before models: labels, feedback, and leakage* is the data-centric template (topic [Data-Centric AI](ai-data-centric.md)); the labs live under `labs/ai/` with an index and exact commands in `labs/README.md`.

---

## Table of Contents

1. [How to use this guide](#how-to-use-this-guide)
2. [Start here: role diagnostic](#start-here-role-diagnostic)
3. [Choose a schedule](#choose-a-schedule)
4. [Executable lab kit](#executable-lab-kit)
5. [4-week intensive plan](#4-week-intensive-plan)
6. [8-week standard plan](#8-week-standard-plan)
7. [Role-specific tracks and substitutions](#role-specific-tracks-and-substitutions)
8. [Hands-on projects](#hands-on-projects)
9. [Project write-up template](#project-write-up-template)
10. [Mock interview rubric](#mock-interview-rubric)
11. [Spaced revision checklist](#spaced-revision-checklist)
12. [How to discuss tradeoffs and metrics](#how-to-discuss-tradeoffs-and-metrics)
13. [Final readiness scorecard](#final-readiness-scorecard)
14. [Final checklist](#final-checklist)

---

## How to use this guide

Use the resources for different jobs:

| Resource | Use it for | Do not use it for |
|---|---|---|
| [AI Interview Preparation](ai-interview-prep.md) | The roadmap, core learning order, and the five role routes (AI/LLM Engineer, ML Engineer, Applied Scientist, Full-stack + AI, Inference/Platform) | Passively rereading until everything feels familiar |
| [AI Interview Questions](ai-interview-questions.md) | Scenario-first spoken answers, mechanism and tradeoff depth, follow-up twists, and behavioral blueprints | Memorizing scripts without personal evidence |
| [Production AI Interview Questions](ai-production-interview-questions.md) | Constrained senior scenarios, staff scenarios, and timed design rounds | Replacing hands-on incident or systems experience |
| [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) | Inference math, modern architecture levers, serving systems, staff scenarios, and rapid-fire drills | Reciting benchmark numbers without assumptions or measurements |
| `labs/ai/` and `labs/README.md` | Deterministic, runnable labs: exact commands, expected outputs/test counts, what each lab proves and does not prove | Treating simulated or synthetic outputs as production benchmarks |
| This study plan | Scheduling, building proof, reviewing weaknesses, and assessing readiness | Treating completion as a substitute for measured skill |

The guided studio now includes **Data before models: labels, feedback, and leakage** (reference topic [Data-Centric AI](ai-data-centric.md)) as the foundation-lesson template: two checks, six recall cards, and two authored prompts (`q-data-centric-ai-1`, `q-data-centric-ai-2`). Its full notes remain in the archive, so the lesson and the deep dive stay connected.

### The learning loop

1. **Learn and recall:** Read one bounded topic, write a five-line explanation from memory, then answer questions without notes. Use the guided lesson pills (`Learn → Recall → Say it out loud`) where a lesson exists.
2. **Build and measure:** Create the smallest artifact that exposes real failure modes; compare it with a baseline on fixed data using quality and operational metrics.
3. **Run and defend a lab:** Run the lab's documented commands, reproduce the expected result, inspect one broken artifact, and state what the lab is simulated or adapted and what it does **not** prove.
4. **Explain and revisit:** Give a two-minute answer covering choice, alternative, tradeoff, evidence, and risk; schedule weak points for review; add the evidence to your log.

Keep two logs from day one:

```text
date | topic/question | gap | artifact/experiment | result | next review | story supported
date | story (situation/action/result) | evidence | question IDs | what I would change
```

A topic is interview-ready only when you can:

- Define it, give an example, explain when it fails, and name a simpler alternative.
- Show an implementation, trace, evaluation table, or design diagram — and point to a lab run or artifact that backs it.
- Connect it to your decision, including what the evidence did **not** prove and which parts are synthetic or simulated.

---

## Start here: role diagnostic

Do this **before** choosing a schedule or opening a framework tutorial. It takes 15–20 minutes. Read the target job description and loop format first; then score each area from **0 to 2** in your log, and re-score every two weeks.

| Area | 0 — not yet | 1 — with notes or prompting | 2 — unaided, with an example | Start here if 0–1 |
|---|---|---|---|---|
| **Programming and debugging** | Cannot write basic metrics, splits, or retrieval code from scratch | Writes with references; weak on edge cases, traces, and regression tests | Writes clean code from scratch, reads stack traces/traces, adds a regression test for each bug | [Coding & Practical Rounds](ai-coding-interviews.md); `labs/ai/coding-fragments/`; LP-01 |
| **Math and statistics** | Avoids probability/linear-algebra notation; cannot read a confidence interval | Follows derivations and metrics but cannot derive or explain uncertainty | Derives gradients/estimators, interprets uncertainty and calibration, catches statistical traps | [Mathematics, Probability & Statistics for ML](ai-math-foundations.md); [Experimentation & Causal Inference](ai-experimentation-causal-inference.md); LP-03 |
| **Classical ML and data** | Never built a baseline, split, or error analysis | Trained models, but has not audited labels, leakage, thresholds, or calibration | Defends metric, threshold, slices, lineage, and drift from evidence | [ML Fundamentals](ai-ml-fundamentals.md); [Data-Centric AI](ai-data-centric.md) (guided lesson); LP-01 |
| **Deep learning and LLM mechanics** | Cannot explain backpropagation or attention | Recites definitions; no shape, gradient, or memory arithmetic | Hand-checks gradients, attention/KV, decoding, and memory arithmetic | [Deep Learning](ai-deep-learning.md); [LLM Fundamentals](ai-llm-fundamentals.md); LP-02 |
| **Evaluation and safety** | No eval set; uses prompts as authorization; no threat model | Can list metrics and risks, but cannot design gates, slices, or trust boundaries | Designs a frozen eval, calibrates judges, reports uncertainty, separates trust boundaries | [Evaluation & Metrics](ai-evaluation.md); [Safety, Privacy & Reliability](ai-safety.md); LP-03, LP-05, LP-08 |
| **Production, MLOps, and system design** | No production ownership story; design stops at a diagram | Can name components, but not rollback, incidents, capacity, or cost | Has shipped/owned a system; can design with SLOs, rollback, and incident response | [MLOps & Production](ai-mlops.md); [AI System Design](ai-system-design.md); production bank |
| **Inference and serving** (optional; platform candidates) | No serving mental model | Knows TTFT/TPOT but not capacity math or scheduling | Does napkin math, reasons about KV/scheduling, and critiques a load test | [Staff LLM Inference & Architecture](ai-staff-llm-inference.md); [AI Inference Infra — Overview](ai-inference-overview.md); LP-06, CP-39 |

### Map the diagnostic to a route

The five routes below match the role paths in [AI Interview Preparation](ai-interview-prep.md). Scores choose **depth and substitutions**, not permission to skip the core: data/ML foundations, evaluation and safety, and coding are common to every route.

| Your pattern | Primary route | Likely starting schedule | First two artifacts |
|---|---|---|---|
| Strong programming + classical ML/data; light LLM/app work | **ML Engineer** | 4-week if ML/data scores are 2; 8-week if any are 0–1 | LP-01 baseline + error-slice memo; classical ML project option |
| Strong LLM/product/production; light math/classical ML | **AI/LLM Engineer** or **Full-stack + AI** | 4-week if you have shipped software; 8-week if evaluation or coding is 0–1 | Guided data-centric lesson + LP-03; RAG project |
| Strong math/stats + DL/LLM; drawn to research, post-training, or ablations | **Applied Scientist** | 8-week if research/causal inference is new; 4-week only with strong DL/LLM | LP-01 + LP-02; ablation or replication project |
| Strong systems/inference and LLM mechanics; targeting serving or platform teams | **Inference/Platform** | 8-week unless you already carry production serving on-call | LP-02 + LP-06 + CP-39; capacity/design round |
| Many 0–1 scores, or the loop is close and foundations are thin | **8-week standard** (or the intensive plus one prep week) | 8-week | Guided data-centric lesson + LP-01; one narrow vertical slice |

### The one-week ML/DL/LLM block is review, not from-zero mastery

The 4-week plan's week 1 and the 8-week plan's weeks 1–2 are a **review and integration** block, not a first course. They assume you have seen supervised learning, backpropagation, and attention at least once. If your diagnostic shows **0** in math/data/ML or DL/LLM:

- Take the 8-week plan, or add one prep week before the intensive: read [Mathematics, Probability & Statistics for ML](ai-math-foundations.md), [ML Fundamentals](ai-ml-fundamentals.md), [Deep Learning](ai-deep-learning.md), and [LLM Fundamentals](ai-llm-fundamentals.md), and complete LP-01 and LP-02 before week 1.
- Do **not** skip the baseline artifact to catch up. The point of week 1 is a measured artifact plus an honest error log, not coverage.
- If your math is strong and only the LLM vocabulary is new, review the notes and continue; you will fill terminology through weekly questions.

### Behavioral evidence starts in week 1

Open `stories.md` on day 1. Every week log at least one story with situation, action, result, and evidence (a metric, trace, review, or artifact); do not wait for week 8. Week 1 starts from `ai-bank-q42` ("Tell me about an AI system you shipped") and `ai-bank-q45` ("When did you decide not to use an LLM or agent?"), adapted honestly to a project, internship, or classroom artifact if you have not shipped AI in production. Weeks 2–4 add a decision/tradeoff story (`ai-bank-q44`), a failure story (`ai-bank-q43`), and a disagreement/influence story (`ai-bank-q51`, `ai-bank-q52`). The full behavioral set (`ai-bank-q51`–`ai-bank-q55`) is rehearsed in week 4 (or weeks 7–8 of the standard plan).

**Write your diagnostic output down:** target role, start schedule, the two lowest-scoring areas, the first artifact, and the first story you will collect.

---

## Choose a schedule

Choose based on time until interviews and hours available each week, not an ideal pace you cannot sustain. Both schedules use the same project-based approach: the intensive plan compresses the feedback loops, while the standard plan leaves more time for fundamentals and repetition.

| Constraint | 4-week intensive | 8-week standard |
|---|---|---|
| Assumed availability | 25–30 focused hours/week | 10–12 focused hours/week |
| Best for | Interview loop is near; foundations already exist | Learning while working, or filling larger gaps |
| Diagnostic fit | Math/data/ML and DL/LLM scores mostly 1–2; week 1 is review | Any 0–1 in math/data/ML or DL/LLM; weeks 1–2 build/review the foundations |
| Weekly rhythm | Five build/study days, one mock/review day, one rest/catch-up day | Three study sessions, one build block, one review/mock block |
| Scope control | Reuse one corpus and one agent domain; the main risk is breadth without retention | Same scope, with more time for fundamentals; avoid passive tutorial consumption |
| Behavioral evidence | 1 story/evidence entry each week, starting week 1 | 1 story/evidence entry each week, starting week 1 |

Starting allocation for either plan: **30% concepts, 45% building/evaluation, 15% spoken answers, 10% spaced review**. Shift time toward measured weaknesses after week one.

Rules for both schedules:

- Keep one repository using public, synthetic, or licensed data. Every week must produce a demo, eval report, design document, or recorded mock — not just notes.
- Run at least one lab each week and keep its output as evidence. A green test suite is not the deliverable; attach the trace, table, memo, or residual-limitations note the lab asks for.
- Establish a simple baseline before trying a larger model, reranker, agent, or fine-tune. Reserve the final 20% of each week for review.
- Keep evaluation, safety, coding, and review continuous: each project stage has its own eval, safety, and coding threads (see the table in [AI Interview Preparation](ai-interview-prep.md)).
- If behind, cut stretch features before cutting evaluation, safety checks, or sleep.

---

## Executable lab kit

Fifteen deterministic labs live under `labs/ai/`; every one runs on Node built-ins with CPU-only, synthetic or simulated fixtures (no GPU, network, hosted model, or installs). They are **evidence exercises**, not benchmarks: each README states what is real, adapted, or simulated and what the lab does not prove. Exact commands, expected outputs, test counts, prerequisites, time budgets, and rubrics live in each lab README and are indexed in `labs/README.md`; run commands from the repository root with Node v22.22.1.

| Lab | Path | What you produce | 4-week | 8-week | Strongest fit |
|---|---|---|---|---|---|
| **LP-01** | `labs/ai/classical-ml-baseline/` | Synthetic dirty-dataset baseline, leaky diagnostics, confusion matrix/calibration at an operating point, error-slice memo, ship/no-ship memo | W1 | W1 | ML Engineer, Applied Scientist, all |
| **LP-02** | `labs/ai/dl-llm-mechanics/` | Gradient-check and optimizer known answers, causal attention/KV reuse, memory arithmetic, tokenizer/decoding fixtures, broken-implementation diagnosis | W1 | W2 | All; deepest for Applied Scientist, Inference/Platform |
| **LP-03** | `labs/ai/eval-statistics/` | Paired vs clustered intervals, slice regression, contamination flip, judge calibration, release decision and wrong-method comparison | W2 | W4 | AI/LLM Engineer, ML Engineer, Applied Scientist |
| **LP-04** | `labs/ai/rag-debugging/` | Broken-trace diagnosis, retrieval/generation/citation metrics separated, ACL canary and stale/conflicting document tests, before/after table | W2 | W3–W4 | AI/LLM Engineer, Full-stack + AI |
| **LP-05** | `labs/ai/agent-fault-injection/` | 14 fault scenarios and 146 checks: write-ahead intent, approvals, idempotency, duplicates, lease/fencing, crash/reconcile traces | W3 | W5 | AI/LLM Engineer, Full-stack + AI |
| **LP-06** | `labs/ai/inference-simulator/` | Simulated scheduling runs (S1–S4): reservation policies, fan-out, deadlines/fairness, TTFT/ITL/goodput, KV high-water, seed/rollback comparisons | W4 | W7–W8 | Inference/Platform; also AP-25/AP-26 readers |
| **LP-07** | `labs/ai/mcp-identity-streaming/` | Protocol/identity demo: discovery, scoped authorization, step-up, token passthrough refusal, revocation, streaming replay, subject+actor audit | W3 | W5 | AI/LLM Engineer, Full-stack + AI (when the role uses MCP) |
| **LP-08** | `labs/ai/sandbox-drills/` | Containment report and residual-risk record: path/symlink escape, egress/DNS/metadata, secrets, artifact export, process/memory limits, cleanup | W3 | W5 | AI/LLM Engineer, Full-stack + AI, platform |
| **CP-10** | `labs/ai/coding-fragments/` | From-scratch metrics/split/retrieval/batching/softmax/attention/retry contracts and a broken-artifact diagnosis; use suites as coding drills across weeks | W1 + weekly | W1–W8 | All; core coding evidence |
| **CP-39** | `labs/ai/inference-load-test/` | Open-loop vs closed-loop comparison, offered vs achieved rate, timeout-inclusive goodput, TTFT/TPOT arithmetic, load-test critique | W4 | W7 | Inference/Platform; AI/LLM Engineer for API/SLO decisions |
| **AP-15** | `labs/ai/durable-streaming/` | Event-log reconnect/replay, fragmented tool arguments, unknown outcomes, commit-before-checkpoint recovery, broken client diagnosis | W3 | W5 | AI/LLM Engineer, Full-stack + AI |
| **AP-16** | `labs/ai/context-memory/` | Long-horizon memory comparison: quality/tokens/cost/latency, supersession, TTL/deletion, tenant-cache isolation, negative results | W3 | W5 | AI/LLM Engineer, Full-stack + AI |
| **AP-17** | `labs/ai/mcp-identity-streaming/` | Same lab as LP-07; use the AP-17 identity/streaming scenarios and evidence list | W3 | W5 | AI/LLM Engineer, Full-stack + AI |
| **AP-18** | `labs/ai/sandbox-drills/` | Same lab as LP-08; use the AP-18 assurance record and residual-risk analysis | W3 | W5 | AI/LLM Engineer, Full-stack + AI, platform |
| **AP-19** | `labs/ai/multi-agent-coordination/` | Simulated single-agent vs coordinated experiment (20 tasks, fixed seed), budget/fencing/join drills, coordination-cost accounting | W3 | W5 | AI/LLM Engineer; reading for staff candidates |
| **AP-20** | `labs/ai/langgraph-production/` | Pinned LangGraph-style graph demo: state reducers, typed tools, model-independent authorization, interrupt/resume, crash matrix, provider diffs | W3 | W5 | AI/LLM Engineer (when the role uses LangGraph) |
| **AP-22** | `labs/ai/structured-output/` | Schema→mask compiler, prefix-closed token masks, streaming partial objects, compile cache, bounded repair/fallback, simulated load outcomes | W2 | W3 | AI/LLM Engineer, Full-stack + AI, Inference/Platform |

**Substitutions by route (use with the lab table):**

- **All routes:** run LP-01, LP-02, LP-03, CP-10, and at least LP-05 or LP-08. Run CP-39 if you will discuss API latency/SLOs or production tradeoffs.
- **AI/LLM Engineer:** add LP-04, LP-07 (or the AP-17 evidence), LP-08, AP-15, AP-16, AP-20, AP-22. AP-19 is optional unless the role builds multi-agent systems. LP-06 is optional unless the role owns serving.
- **ML Engineer:** LP-01 and LP-03 are required; LP-02 supports the "deep learning" probes; CP-10 is the coding drill. Replace the LangGraph/MCP/multi-agent labs with the classical ML project (Project 0) and `ai-ranking-recommenders.md` / `ai-ml-system-design.md` reading; run LP-06 only if serving is in scope.
- **Applied Scientist:** LP-02 (gradient checks, attention/KV, memory arithmetic), LP-03 (uncertainty and judge calibration), LP-01 (decision policy), and `ai-bank-q46`/`ai-bank-q50` derivations carry the most weight. Replace some application labs with the fine-tuning/ablation project and the specialist research notes.
- **Full-stack + AI:** LP-04, LP-05, LP-07, LP-08, AP-15, AP-16, AP-20, AP-22, plus CP-39 for SLOs; LP-02 to conversational depth; LP-06 only if you own serving.
- **Inference/Platform:** LP-06 and CP-39 are required, with LP-02, LP-03, LP-08, and AP-22; add LP-05/AP-15 if the platform runs agents. Schedule the staff inference scenarios (`ai-production-q26`, `q27`, `q28`), capacity scenarios (`ai-production-q6`–`q10`), and Design Round 1 (Enterprise LLM Gateway) from the [Production bank](ai-production-interview-questions.md) alongside LP-06 and CP-39.

Every lab README labels synthetic, simulated, and adapted parts; carry those labels into your answers and project write-ups. Do not quote simulated counts, latencies, costs, or test totals as production measurements.

---

## 4-week intensive plan

This plan assumes basic programming/ML familiarity and roughly 25–30 focused hours per week. **Week 1 is a review/integration block**, not a from-zero course: use the diagnostic above to add a prep week or choose the 8-week plan if the foundations are new. Each week produces an artifact, a lab run, one behavioral evidence entry, and measurable proof of skill — not just reading notes.

| Week | Goals and topics | Build artifact | Proof of skill |
|---|---|---|---|
| **1 — Foundations (review + baseline)** | Data contract: labels, agreement, lineage, leakage, feedback bias; ML metrics, bias/variance, regularization, calibration; backpropagation/optimizers; tokens, embeddings, attention/KV, decoding | LP-01 baseline report on the synthetic refund dataset + error-slice/ship memo; LP-02 known-answer report + one broken-implementation diagnosis; 20-question closed-book error log; start `stories.md` | Implement precision/recall/F1 from scratch; diagnose three train/validation scenarios and one leaky variant; explain attention and hallucination without notes; state what is synthetic in LP-01/LP-02 |
| **2 — Evaluation/safety primer, LLM apps, and RAG** | Eval sets, slices, judge calibration, uncertainty, contamination; safety primer (trust boundaries, authorization, injection); prompt/tool contracts and structured output; ingestion, chunking, hybrid retrieval, reranking, citations, abstention; retrieval and generation evals | **Project 1:** cited RAG service with fixed corpus, baseline retriever, versioned eval set, ACL/refusal tests, and failure report; LP-03 release decision; LP-04 broken-trace diagnosis | Separate retrieval and generation metrics; demonstrate one unanswerable query and one permission or citation test; explain a failed configuration; defend a keep/do-not-ship call with paired uncertainty |
| **3 — Agents, harness, adaptation, and durable mechanics** | Workflow vs agent, state/stopping, tool safety, runtime/eval harnesses, memory/context, durable streaming, LangGraph concepts; prompting vs RAG vs LoRA/QLoRA; multi-agent tradeoffs | **Project 2:** support agent with simulated tools, traces, budgets, approvals, idempotency, and regression scenarios; **Project 3:** experiment plan (or Project 0 option); LP-05 fault traces; LP-07 or LP-08 evidence; one companion lab | Replay a failed trajectory and add a regression case; prove an injected instruction cannot trigger an unauthorized write; show one effect per completed intent; compare fine-tuning against a frozen baseline before training |
| **4 — Design, production, and interview conversion** | AI system design, MLOps, drift, privacy, incident response, latency/cost; staff inference scenarios and design round (platform); behavioral stories and project deep dives | Three timed design outlines; two polished project write-ups; two mock interviews; one-page tradeoff/metric sheet; final readiness scorecard; LP-06 + CP-39 for platform candidates | Complete a 35–45 minute design with evals and rollback; answer project probes with personal decisions and measured outcomes; resit weak questions after 48 hours; complete a staff inference scenario and Design Round 1 if targeting platform |

### 4-week question and lab assignments

Use the question IDs as the week's rehearsal queue. "Authored" prompts are lesson-linked; `ai-bank-*` and `ai-production-*` are the extracted banks. Add follow-ups from each question's deeper/follow-up notes rather than memorizing answers.

| Week | Question IDs to rehearse | Lab deliverables and required evidence | Behavioral evidence (start week 1) |
|---|---|---|---|
| **1** | `q-data-centric-ai-1`, `q-data-centric-ai-2`; `ai-bank-q1`, `ai-bank-q2`, `ai-bank-q3`, `ai-bank-q4`; `ai-bank-q5`, `ai-bank-q6`, `ai-bank-q7`, `ai-bank-q8`, `ai-bank-q46`; `ai-bank-q9`, `ai-bank-q10`, `ai-bank-q11` | **LP-01** (92 tests; `run-baseline.mjs`, `run-leaky.mjs`, ship/no-ship + error-slice memo); **LP-02** (71 tests; `src/report.mjs`, gradient/attention/memory hand-checks, broken diagnosis); **CP-10** (`split`, `metrics` suites; run `node --test` on the lab) | Start `stories.md`; draft one story for `ai-bank-q42` (system/project you shipped or built) and one for `ai-bank-q45` (when not to use an LLM/agent); record diagnostic scores |
| **2** | `q-eval-loop-1`, `q-eval-loop-2`; `ai-bank-q32`, `ai-bank-q33`, `ai-bank-q34`, `ai-bank-q50`; `ai-bank-q13`, `ai-bank-q14`, `ai-bank-q15`, `ai-bank-q47`; `ai-bank-q16`, `ai-bank-q17`, `ai-bank-q18`, `ai-bank-q19` | **LP-03** (33 tests; `run.mjs`, `wrong-methods.mjs`, release memo; paired vs cluster intervals + contamination flip); **LP-04** (RAG debugging: broken trace, before/after table, ACL canary and abstention tests); **AP-22** (43 tests; `demo.mjs` simulated load, mask/repair inspection); **CP-10** `retrieval` suite | Record one Project 1 decision and one correction for `ai-bank-q44` (quality–latency–cost tradeoff); note what the evidence did not prove |
| **3** | `q-agents-vs-workflows-1`, `q-agents-vs-workflows-2`; `ai-bank-q20`, `ai-bank-q21`, `ai-bank-q22`, `ai-bank-q23`, `ai-bank-q24`, `ai-bank-q25`, `ai-bank-q49`, `ai-bank-q35`; `ai-bank-q29`, `ai-bank-q30`, `ai-bank-q31`; `ai-bank-q26`, `ai-bank-q27`, `ai-bank-q28` (if the role uses LangChain/LangGraph) | **LP-05** (14 tests; 14 scenarios/146 checks; `run.mjs` + golden diff; replay a failure trace); **LP-07** (61 tests; `run.mjs`; no token passthrough, revocation, reconnect/replay) or **LP-08** (31 tests; `drill-report.mjs`; containment + residual risk); **AP-15** (49 tests; `demo.mjs` reconnect and commit-before-checkpoint); **AP-16** (44 tests; `simulate.mjs`); **AP-19** (41 tests; `src/run-experiment.mjs`; optional/reading for ML/Applied routes); **AP-20** (34 tests; `demo.mjs`; if the role uses LangGraph); `CP-10` `retry` suite | Draft the failure story for `ai-bank-q43` from Project 2 or a lab fault trace; collect a disagreement/approval example for `ai-bank-q51`; record one budget/idempotency decision for `ai-bank-q52` |
| **4** | `ai-bank-prompt-1`, `ai-bank-prompt-2`, `ai-bank-prompt-3` (AI/LLM, Full-stack; choose by route); `ai-bank-prompt-4`, `ai-bank-prompt-5`, `ai-bank-prompt-6` (ML, Applied Scientist; Project 0 evidence); `ai-bank-q36`, `ai-bank-q37`, `ai-bank-q38`, `ai-bank-q39`, `ai-bank-q40`, `ai-bank-q41`; `ai-bank-q42`, `ai-bank-q43`, `ai-bank-q44`, `ai-bank-q45`; `ai-bank-q51`–`ai-bank-q55`; production `ai-production-q1`–`q5`, `q11`–`q14`, `q16`–`q25` (role-relevant picks); **platform:** `ai-production-q6`, `q7`, `q8`, `q9`, `q10`, `q26`, `q27`, `q28` + Design Round 1 (Enterprise LLM Gateway) | **CP-39** (12 tests; open vs closed load, offered vs achieved, goodput); **LP-06** + CP-39 for platform candidates (27 tests; S1–S4 tables, seed/rollback comparison, one 45-min profiling/incident scenario); re-run one LP-03/LP-04 check with a changed constraint; verify CP-10 test suite still passes | Finalize 2–3 stories (`ai-bank-q42`–`q45`, `q51`–`q55`); log mock feedback and one correction; record evidence for `ai-bank-q53`/`q54` if you have mentoring/prioritization examples |

### Intensive-week daily pattern

- **Daytime:** 60–90 minutes of concepts and recall, a main build/evaluation block, then failure inspection and experiment updates. Include a 10–20 minute lab or coding-drill slot on at least three days.
- **End of day:** Record a two-minute explanation, update the artifact log, and schedule the weakest answer for review.
- **Mock day:** Use unfamiliar prompts under time pressure; do not pause to repair notes mid-answer. For platform candidates, include one staff scenario and one design round.

---

## 8-week standard plan

This spreads the same outcomes over eight weeks at roughly 10–12 hours per week. The extra time goes into fundamentals, repeated evaluation, and revisiting weak areas rather than adding more tutorials. **Weeks 1–2 are the ML/DL/LLM review-and-build block**; if the diagnostic shows 0 in math/data/ML, add an intro week on [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) and [ML Fundamentals](ai-ml-fundamentals.md) before week 1, then treat week 1 as review.

| Week | Goals and topics | Build artifact | Proof of skill |
|---|---|---|---|
| **1 — ML reasoning and data** | Supervised learning, loss functions, bias/variance, regularization, class imbalance, leakage, train/validation/test discipline; data contract: labels, agreement, lineage, feedback bias | Reproducible baseline on the synthetic tabular dataset (LP-01); metric and error-analysis notebook; data audit note | Beat or honestly fail to beat a trivial baseline; justify the metric and split; identify three error slices; compute a chance-corrected agreement and reconcile lineage |
| **2 — Deep learning and Transformers** | Computation graphs, backpropagation, initialization, normalization, optimizers, embeddings, attention/KV, Transformer blocks, decoding, memory arithmetic | LP-02 known-answer report; a tiny neural-network training exercise and an illustrated attention/context explainer; broken implementation diagnosis | Debug a shape or gradient issue; explain pretraining versus post-training; calculate why context length affects cost |
| **3 — Prompting, tools, and RAG basics** | Task contracts, structured outputs, retries, tool schemas; parsing, chunking, indexing, retrieval, grounded prompts | First end-to-end RAG vertical slice over a small fixed corpus, including citations and "insufficient evidence" behavior; structured-output lab | Demonstrate exact-term and semantic queries; trace an answer to source chunks; show at least three distinct failure categories |
| **4 — RAG evaluation and hardening** | Golden sets, Recall@k/MRR, groundedness, citation support, abstention, freshness, access control, latency and cost; judge calibration and statistical comparison | **Project 1 complete:** baseline-versus-improved eval report, architecture diagram, and regression suite; LP-03 release decision; LP-04 broken-trace analysis | Defend each design change with same-set evidence; test unanswerable and unauthorized cases; report quality with p95 latency and cost; distinguish paired from clustered uncertainty |
| **5 — Agents and harness engineering** | Deterministic workflows, bounded loops, state/checkpoints, tool permissions, idempotency, human approval, memory/context, durable streaming, observability; optional MCP/LangGraph when the role uses them | **Project 2:** tool-using support agent with a runtime harness and repeatable evaluation harness; LP-05 fault traces; one or more of LP-07, LP-08, AP-15, AP-16, AP-19, AP-20 | Run repeated trials, not one demo; inject tool failures and malicious content; show stop reasons, safe recovery, and cost per success |
| **6 — Fine-tuning and experiment design** | LoRA/QLoRA concepts, dataset governance, leakage-resistant splits, baselines, ablations, serving implications, evaluation under uncertainty | **Project 3:** prompt-only versus adapter comparison with a frozen test set and model/experiment card (or **Project 0** classical ML project for ML/Applied routes) | Reproduce the reported table; explain wins and regressions by slice; state whether the added operational complexity is justified |
| **7 — System design and production** | Requirements, capacity and constraints, model routing, caching, queues, monitoring, drift, rollback, incident response, threat modeling; staff inference scenarios and design round for platform | Three designs: document Q&A, transactional support agent, and one role-specific system (classical ML for ML/Applied; gateway/serving for platform); one game-day failure exercise; CP-39 + LP-06 for platform | Draw clear trust boundaries; specify release gates and rollback; connect offline metrics to online guardrails without claiming automatic causality; defend capacity math and goodput |
| **8 — Mocks and consolidation** | Mixed theory, project deep dives, behavioral ownership, disagreement, failure, and "do not use AI" judgment; staff scenarios/design round for platform; final scorecard | Four mocks across formats; final behavioral stories; readiness scorecard and targeted revision deck; platform: staff scenarios `q26`–`q28` + Design Round 1 and one LP-06 rerun | Answer follow-ups without changing the story; quantify personal contribution; close the loop on every critical rubric gap |

### 8-week question and lab assignments

| Week | Question IDs to rehearse | Lab deliverables and required evidence | Behavioral evidence (start week 1) |
|---|---|---|---|
| **1** | `q-data-centric-ai-1`, `q-data-centric-ai-2`; `ai-bank-q1`, `ai-bank-q2`, `ai-bank-q3`, `ai-bank-q4` | **LP-01** (tests + baseline + leaky diagnostics + ship/no-ship and error-slice memos); **CP-10** `split`, `metrics` suites | Start `stories.md`; draft `ai-bank-q42` (project/system) and `ai-bank-q45` (when not to use AI); record diagnostic and re-score plan |
| **2** | `ai-bank-q5`, `ai-bank-q6`, `ai-bank-q7`, `ai-bank-q8`, `ai-bank-q46`, `ai-bank-q9`, `ai-bank-q10`, `ai-bank-q11` | **LP-02** (71 tests; report + known-answer hand-checks + broken diagnosis); **CP-10** `softmax`, `attention`/batching suites | Log a debugging failure and fix from LP-02; seed the `ai-bank-q43` failure story |
| **3** | `ai-bank-q13`, `ai-bank-q14`, `ai-bank-q15`, `ai-bank-q47`; `ai-bank-q16`, `ai-bank-q17`, `ai-bank-q18` | **AP-22** (43 tests; mask table + simulated load + repair/fallback limits); **CP-10** `retrieval` suite; begin **LP-04** trace work | Record one prompt/tool-contract decision and one thing you rejected; evidence for `ai-bank-q44` |
| **4** | `q-eval-loop-1`, `q-eval-loop-2`; `ai-bank-q19`, `ai-bank-q32`, `ai-bank-q33`, `ai-bank-q34`, `ai-bank-q50` | **LP-03** (33 tests; release decision + wrong methods); **LP-04** (complete: broken trace, before/after table, ACL/abstention checks) | Re-run `q-data-centric-ai-2` with the LP-03 numbers; log an evaluation gate you would hold |
| **5** | `q-agents-vs-workflows-1`, `q-agents-vs-workflows-2`; `ai-bank-q20`, `ai-bank-q21`, `ai-bank-q22`, `ai-bank-q23`, `ai-bank-q24`, `ai-bank-q25`, `ai-bank-q49`, `ai-bank-q35`; `ai-bank-q26`, `ai-bank-q27`, `ai-bank-q28` (if relevant) | **LP-05** (14 tests; 146 checks; replay a failed trace + add a regression); **LP-07** or **LP-08**; **AP-15**, **AP-16**, **AP-19**, **AP-20** (role-relevant; AP-19 optional for ML/Applied) | Draft `ai-bank-q43` failure story and `ai-bank-q51` disagreement story from real project/lab evidence |
| **6** | `ai-bank-q29`, `ai-bank-q30`, `ai-bank-q31`; re-run `ai-bank-q50`; `ai-bank-q32`/`q33` for the experiment eval protocol | **AP-22** if not done; `CP-10` `retry` suite; optional data-centric audit on your project dataset (`q-data-centric-ai-1`/`q2`) | Record quality/latency/cost evidence for `ai-bank-q44`; if you influenced a standard, evidence for `ai-bank-q52` |
| **7** | `ai-bank-prompt-1`–`prompt-3` (AI/Full-stack) or `ai-bank-prompt-4`–`prompt-6` (ML/Applied); `ai-bank-q36`–`q41`; production `ai-production-q1`–`q5`, `q11`–`q14`, `q16`–`q25` (role picks); **platform:** `ai-production-q6`–`q10`, `q26`–`q28` + Design Round 1 (Enterprise LLM Gateway) | **CP-39** (12 tests; open vs closed, offered vs achieved, goodput); **LP-06** (27 tests; S1–S4, seed/rollback) for platform; re-run one LP-03/LP-04 scenario with a changed constraint | Collect evidence for `ai-bank-q42`–`q45`; one incident/rollback story from Project 2 or the production bank |
| **8** | `ai-bank-q42`, `ai-bank-q43`, `ai-bank-q44`, `ai-bank-q45`; `ai-bank-q51`–`ai-bank-q55`; **platform:** `ai-production-q26`, `q27`, `q28` + Design Round 1 and a second LP-06 seed | Final verification pass: CP-10 suites, one lab rerun, scorecard and revision deck; platform: second LP-06/CP-39 seed comparison | Finalize 2–3 stories with metrics, failures, and personal attribution; log mock feedback and one change |

### Weekly review questions

- What can I now do without notes, and which failure did I observe directly rather than read about — in a project, a trace, or a lab?
- Which metric changed on which dataset, what remains unmeasured, and what did I build that the role does not need?
- Which lab output can I defend, including what is simulated or synthetic and what it does **not** prove?
- Which two questions should move to the front of next week's review queue, and which behavioral story still lacks evidence?

---

## Role-specific tracks and substitutions

The core skills overlap, but the emphasis changes with the role. Use the diagnostic and the target job description to choose a track; do not prepare for research-level modeling if the loop is mostly product integration, or vice versa. The detailed role routes live in [AI Interview Preparation](ai-interview-prep.md); this table is the **substitution guide for this plan**.

| Track | Emphasize | De-emphasize | Signature proof | Substitutions in this plan |
|---|---|---|---|---|
| **ML Engineer** | Math/stats, data quality, splits, feature/model baselines, optimization, metrics, error analysis, training/serving skew, deployment and drift, classical ML system design | Complex agent personas or framework-specific trivia | Reproducible training pipeline plus model comparison, slice analysis, monitoring plan, and rollback | Make **Project 0** (classical ML baseline/decision artifact) one of your three projects; substitute ranking/forecasting/fraud reading (`ai-ranking-recommenders.md`, `ai-ml-system-design.md`) for some agent/framework work; LP-01/LP-03 required, LP-07/AP-20 only if the team uses them |
| **AI/LLM Engineer** | LLM behavior, RAG, tool contracts, structured output, evals, agent harnesses, durable execution, latency/cost, safety | Training a foundation model from scratch unless the role requires it | Projects 1 and 2 with fixed eval sets, traces, security cases, and release gates | Keep LP-04/LP-05/LP-08, AP-15/AP-16/AP-20/AP-22; LP-07 only if MCP is used; LP-06 only for API/cost/SLO decisions; use CP-39 to ground latency claims |
| **Applied Scientist** | Mathematical foundations, objectives, generalization, experiment design, ablations, uncertainty, literature comprehension, error analysis | Treating framework orchestration as the main scientific contribution | Fine-tuning/ablation project (Project 3) or Project 0 plus a careful replication with strong baselines and limitations | Weight LP-02, LP-03, LP-01 and `ai-bank-q46`/`ai-bank-q50`; replace most agent/framework labs with `ai-reasoning-post-training.md`, `ai-pretraining-distributed-training.md`, `ai-experimentation-causal-inference.md`, and `ai-quality-cascades.md`; keep Project 0 or Project 3 |
| **Full-stack + AI** | Product requirements, API design, streaming UX, auth/tenancy, background jobs, human fallback, testing, observability, cost controls | Novel model training and research derivations beyond role requirements | A usable vertical slice with server-side permissions, citations, loading/error/abstention states, feedback, and tests | Keep LP-04, LP-05, LP-07, LP-08, AP-15, AP-16, AP-20, AP-22 and CP-39 for SLOs; LP-02 to conversational depth; skip LP-06 and LP-01's modeling depth unless the role owns them; use Project 1 + Project 2 + Project 0 or 3 |
| **Inference/Platform** | LLM mechanics, evaluation/quality gates, napkin math, gateway/engine/scheduling, observability, distributed/fleet, production design, incident practice | Product UI depth and research modeling beyond serving tradeoffs | Capacity/SLO model, load-test critique, simulator analysis, and a timed gateway/incident design | Weight LP-02, LP-03, **LP-06 + CP-39**, AP-22, LP-08; add `ai-inference-overview.md` and the 15-part textbook; add `ai-constrained-structured-decoding.md`, `ai-multi-lora-serving.md`, `ai-sla-error-budgets.md`, `ai-unknown-output-scheduling.md`, `ai-quality-cascades.md`; schedule staff scenarios `q26`–`q28` and Design Round 1 in week 4 (or weeks 7–8) |

### Track-specific additions

- **ML Engineer:** Add batch-versus-online inference and training/serving consistency. **AI/LLM Engineer:** Add a model/provider swap; document behavioral differences rather than assuming portability, and rehearse `ai-bank-q47` (streamed structured output) and `ai-bank-q49` (durable intent).
- **Full-stack + AI:** Test streaming cancellation, retries, stale responses, tenant isolation, and fallback; rehearse `ai-bank-q39`/`q40` and production `q21`/`q23`/`q24`. **Applied Scientist:** Reproduce a small paper or derive an objective, stating setup differences; rehearse `ai-bank-q46` and `ai-bank-q50`.
- **Inference/Platform (staff inference scenarios, design round, and profiling/simulator lab):** In week 4 (intensive) or weeks 7–8 (standard), run **LP-06** (inference simulator: reservation, fan-out, deadlines/fairness, KV high-water, goodput) and **CP-39** (open vs closed load test), rehearse `ai-production-q6`–`q10` and the staff scenarios `ai-production-q26`, `q27`, `q28`, and complete **Design Round 1: Enterprise LLM Gateway** from [Production AI Interview Questions](ai-production-interview-questions.md). Pair these with [AI Inference System Design](ai-inference-system-design.md), [Observability & Profiling](ai-inference-observability-profiling.md), [Scheduling, Batching & Concurrency](ai-inference-scheduling-concurrency.md), and [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md). Optional: Design Round 2 (Durable Agent Execution Platform) if the role builds agent platforms.

---

## Hands-on projects

Build narrow, inspectable systems. A small project with a frozen test set and honest failure analysis is stronger evidence than a broad demo with no evaluation.

### Evaluation, safety, coding, and review are continuous by project stage

Do not save evaluation, safety, or coding for a final chapter. Every project stage has its own thread, evidence, and review checkpoint; the roadmap's project-stage table in [AI Interview Preparation](ai-interview-prep.md) is the canonical version, and this table adds the labs and questions that exercise each thread.

| Project stage | Evaluation and review thread | Safety and trust thread | Coding and labs thread |
|---|---|---|---|
| **Frame and baseline** | Define the decision, metric, slices, baseline, and frozen eval protocol before choosing a model; start `stories.md` and schedule the first review | Classify data sensitivity, access boundaries, abuse cases, and human-review needs; audit label rights and lineage | Implement metric/split/preprocessing from scratch (CP-10 `split`, `metrics`); run LP-01 baseline and leaky diagnostics; `ai-bank-q1`–`q4`, `q-data-centric-ai-1`/`q2` |
| **Retrieval/RAG** | Evaluate retrieval separately from answer quality; check contamination, freshness, groundedness, and paired/cluster uncertainty; review at Day 3/7 | Enforce ACL/tenant filtering, injection defenses, poisoning checks, and safe citations | Chunking/indexing/retrieval debugging (CP-10 `retrieval`), LP-04 broken trace and ACL canary, LP-03 release decision; `ai-bank-q16`–`q19`, `q33` |
| **Agents and tools** | Task success over repeated trials, trace-based evals, regression tasks, cost per resolution, escalation rate; review failure taxonomy | Tool permissions, approval and editable arguments, idempotency, sandbox/egress limits, audit logs | Tool-schema validation, timeout/retry/idempotency tests (CP-10 `retry`, LP-05, AP-15), sandbox drills (LP-08), MCP identity/streaming (LP-07) if used; `ai-bank-q20`–`q25`, `q49` |
| **Production and rollback** | Online metrics, guardrails, drift and incident review, benchmark uncertainty, tail latency and goodput; rehearse rollback and postmortem | Red teaming, fallbacks, privacy controls, audit evidence, incident response | Load-test critique (CP-39), simulator/seed comparison (LP-06 for platform), observability traces; `ai-bank-q36`–`q41`, production `ai-production-q1`–`q5`, `q11`–`q25` |
| **Specialist extension** | Slice-aware quality, cascade/benchmark uncertainty, route- and class-specific metrics; one negative result | Domain-specific privacy, fairness, and human-oversight requirements; residual-risk statement | Capacity/profile/simulation or constrained-output tests (AP-22, LP-06, CP-39); staff scenarios `ai-production-q26`–`q28` + Design Round 1 for platform; `ai-bank-q46`, `q50` |

**Choose three portfolio projects, not three GenAI demos.** The default set is Project 1 (RAG), Project 2 (agent), and Project 3 (fine-tuning) — that set is GenAI-only. For ML Engineer and Applied Scientist loops, substitute **Project 0 — Classical ML baseline and decision artifact** for at least one GenAI project; for Inference/Platform, substitute **Project 4 — Serving and capacity analysis**. A strong portfolio spans data/classical ML, an LLM application, and a production, serving, or adaptation artifact.

### Project 0 — Classical ML baseline and decision artifact (classical option)

**Goal:** Build a credible baseline and decision policy on dirty tabular/time/group data, then make a ship/no-ship call from measured evidence.

**Suggested scope:** Use the synthetic LP-01 dataset or a licensed/public tabular decision with delayed labels (fraud, churn, triage, forecasting). Do not start with a deep model or an LLM.

1. **Audit the data first:** reconcile lineage, define the label and its decision, check duplicates and group membership, and record the split rule (time and account/entity boundaries; no account crosses train/test).
2. **Build baselines:** trivial constant/random and one simple model (logistic regression or gradient-boosted trees) with leakage-safe preprocessing fit on train only.
3. **Choose the operating point from cost and capacity:** compare a validation-selected threshold with a reviewer-capacity or expected-cost policy; report precision/recall/F1, PR-AUC, calibration, and the confusion matrix at the operating point.
4. **Slice and stress:** error slices by segment, rare-intent/class recall, drift or stale-text checks, and one negative result or unhelpful feature.
5. **Write the decision:** ship/pilot/do-not-ship with the threshold, guards, rollback, monitoring plan, and what the evidence does not establish.

**Required artifacts:** LP-01 run output or reproducible baseline report, frozen eval protocol, calibration/confusion matrix, error-slice memo, ship/no-ship memo, and monitoring plan. Deep dives: [Data-Centric AI](ai-data-centric.md), [Mathematics, Probability & Statistics for ML](ai-math-foundations.md), [Experimentation & Causal Inference](ai-experimentation-causal-inference.md), [Applied ML System Design](ai-ml-system-design.md), [ML Fundamentals](ai-ml-fundamentals.md). Rehearse with `q-data-centric-ai-1`, `q-data-centric-ai-2`, `ai-bank-q1`–`q4`, and `ai-bank-prompt-4`–`prompt-6`.

**Proof of skill:** You can defend the split, metric, threshold, slices, and decision policy — and state why a more complex model or an LLM is not yet justified.

### Project 1 — RAG with citations and evals

**Goal:** Answer questions over a corpus you understand, cite supporting evidence, and abstain when evidence is insufficient.

**Suggested scope:** 30–100 public or synthetic documents and 40–60 evaluation queries. Include exact identifiers, paraphrases, multi-section evidence, unanswerable questions, and stale or conflicting sources. Use the same corpus for the fix loop and keep a frozen eval set.

1. **Preserve source structure:** Store source URI/ID, heading path, content version, and permissions metadata even if the first version is single-user.
2. **Build a baseline:** Start with BM25 or another simple retriever. Add dense, hybrid, or reranking stages only when the eval shows a reason.
3. **Ground generation:** Require claim-linked citations and an explicit insufficient-evidence path. Validate that cited IDs exist and that citation text supports the claim.
4. **Evaluate layers and operations:** Measure evidence Recall@k/MRR where labels permit; score correctness, groundedness, completeness, citation support, and abstention. Record indexing time, p95 latency, token use, and estimated cost per query. Use paired resampling or cluster intervals for deltas and keep judge calibration honest (LP-03).
5. **Run error analysis:** Label failures as parsing, chunking, retrieval, reranking, context assembly, generation, citation, or evaluation-label problems. Diagnose one broken trace with LP-04.

**Required artifacts:** architecture diagram, reproducible index build, frozen eval set, baseline/candidate table, five annotated traces, LP-04 broken-trace comparison if used, and a short limitations section.

**Proof of skill:** You can explain one change that improved a metric, one that did not, and why the final design is worth its latency and complexity.

**Stretch:** Add tenant-aware retrieval tests, incremental deletion/update, and index rollback. Never rely on a prompt to enforce authorization.

### Project 2 — Tool-using support agent with a harness

**Goal:** Resolve simulated support cases using policy retrieval and tools while keeping side effects bounded and auditable.

**Tools:** `get_order`, `search_policy`, and a simulated `issue_refund`. Keep identity, refund limits, and authorization in deterministic server-side code.

1. **Prefer a workflow:** Use explicit states for authentication, diagnosis, policy check, approval, action, and confirmation. Add model choice only where inputs genuinely vary.
2. **Build the runtime harness:** Add typed tool schemas, timeouts, maximum steps/tool calls, token or cost budgets, structured traces, checkpoints, and safe stop reasons.
3. **Control writes:** Require approval above a stated threshold, use idempotency keys, reject replayed operations, and distinguish retryable reads from non-retryable writes. Persist the business intent before dispatch and reconcile unknown outcomes by key (LP-05, AP-15).
4. **Treat content as hostile:** Place prompt-injection text in an order note or policy document. Retrieved text must never expand tool permissions. Test sandbox/egress limits with LP-08.
5. **Build and score the evaluation harness:** Use fixtures for happy paths, missing orders, ambiguity, timeouts, duplicate submissions, unauthorized refunds, and injections. Verify final tool/database state, not wording; run multiple trials where variability matters.

**Required artifacts:** state diagram, tool contracts, permission matrix, trace examples, adversarial test results, durable run/stream resume evidence if used, and a cost/latency summary.

**Proof of skill:** Given a failing trace, you can identify the first causal failure, add it as a regression case, and show that a prompt/model/graph change does not bypass the harness.

**Metrics:** verified resolution rate, incorrect or duplicate side effects, escalation behavior, invalid tool calls, steps per case, p95 latency, and cost per successful resolution.

### Project 3 — Fine-tuning comparison experiment

**Goal:** Test whether parameter-efficient fine-tuning improves a fixed task enough to justify its data and operational costs.

**Task choice:** Use strict ticket classification/prioritization or structured extraction with clear labels. Do not use frequently changing company facts as the target behavior.

1. **Define hypotheses:** Example: an adapter will improve schema validity or macro-F1 on a defined slice at acceptable serving cost. State what result would reject the hypothesis.
2. **Govern the data:** Use licensed or synthetic examples, remove secrets, deduplicate, and split by time or entity when random splitting would leak near-duplicates. Apply the data contract: taxonomy version, label agreement, lineage, and decontamination.
3. **Freeze and record the protocol:** Keep test data, parsing, instructions, and evaluation code fixed. Compare a trivial baseline, prompt-only model, and LoRA/QLoRA candidate. Record base revision, adapter targets/rank, quantization, sequence length, epochs, learning rate, hardware, and supported seeds.
4. **Evaluate broadly:** Report exact match/F1 or field-level metrics, schema validity, slice results, uncertainty estimates when practical, latency, memory, and training/serving cost.
5. **Make a decision:** Recommend prompting, the adapter, a smaller discriminative model, or more data. Include negative results and do not silently drop unfavorable slices.

**Required artifacts:** dataset card, experiment table, reproducible configuration, error analysis, adapter/model card, and a deployment/rollback recommendation. Deep dives: [Fine-Tuning & Model Adaptation](ai-fine-tuning.md), [Evaluation & Metrics](ai-evaluation.md), [MLOps & Production](ai-mlops.md), [Responsible AI](ai-responsible-ai.md).

**Proof of skill:** You can explain why the test set is trustworthy, whether the observed delta is meaningful, and what the adapter did not improve.

### Project 4 — Serving, capacity, and load-test analysis (Inference/Platform option)

**Goal:** Produce a defensible capacity/SLO argument for a serving design using simulated traces and a load-test critique, then state what a real benchmark would need.

1. **Pick a workload and assumptions:** Use the LP-06 Case-1-style workload or your own trace family; state prompt/output distributions, arrival process, SLOs (TTFT/TPOT), and hardware assumptions.
2. **Model capacity:** Compute weight/KV memory and throughput under one or two parallelism/quantization choices; show the arithmetic and units.
3. **Simulate scheduling/policy choices:** Run LP-06 scenarios and compare reservation, fan-out, and deadline/fairness policies; report TTFT/ITL percentiles, goodput, KV high-water, and one negative result.
4. **Critique a load test:** Use CP-39 to compare open-loop vs closed-loop, offered vs achieved rate, and timeout-inclusive goodput; explain coordinated omission and what the toy model does not prove.
5. **Make an operational decision:** Recommend admission/SLO/rollback policy, monitoring signals, and what you would measure on real hardware; rehearse one staff scenario (`ai-production-q26`–`q28`) and Design Round 1.

**Required artifacts:** capacity model, LP-06 and CP-39 outputs (labeled simulated), policy comparison table, load-test critique, and residual-limitations note. Deep dives: [Staff LLM Inference & Architecture](ai-staff-llm-inference.md), [AI Inference Infra — Overview](ai-inference-overview.md), [SLA, Error Budgets & Overload Economics](ai-sla-error-budgets.md), [Quality-Aware Cascades & Benchmark Uncertainty](ai-quality-cascades.md), [Unknown-Output & Fan-Out Scheduling](ai-unknown-output-scheduling.md).

**Proof of skill:** You can separate measured from simulated evidence, defend the capacity and SLO choices, and name the next measurement that would change your decision.

---

## Project write-up template

Copy this structure into each project README or interview-prep document. Replace every prompt with evidence; delete sections that are genuinely irrelevant.

```text
# Project name
## 1. Problem and user
- User/job, non-goals, and why a model is useful:
- Simplest non-LLM baseline (rules, constant, classical model, or manual process):
## 2. Constraints
- Quality, latency, cost, privacy, freshness, and safety requirements:
- Assumptions I could not validate:
## 3. Data and permissions
- Sources, license/consent, snapshot, and preprocessing:
- Split strategy, leakage controls, retention, and deletion:
- Label definition/taxonomy version, agreement, lineage reconciliation, and feedback bias (if labels or feedback are used):
## 4. System design
- Architecture, trust boundaries, and deterministic business logic:
- Model, retrieval, tools, and state:
- Alternatives considered and why they were rejected:
## 5. Evaluation protocol
- Frozen dataset, slices, rubric, and release gate:
- Baseline/candidate configurations and deterministic checks:
- Human review, judge calibration, and uncertainty (paired/cluster intervals):
- Synthetic vs measured: what is simulated or synthetic, and what is not:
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
## 9. Verification and behavioral evidence
- Commands or labs that reproduce the evidence (lab ID/path + observed result):
- Behavioral story link (question IDs, e.g. ai-bank-q42/q43/q44):
```

---

## Mock interview rubric

Score each dimension from **1–4**: 1 = missing or incorrect, 2 = vocabulary without control, 3 = sound and structured, 4 = sound plus specific evidence and tradeoffs.

| Dimension | A strong performance | Common failure |
|---|---|---|
| **Problem framing** | Clarifies users, task, risks, scale, constraints, and non-goals before selecting technology | Starts drawing a vector database or agent immediately |
| **Fundamentals** | Gives precise definitions and diagnoses causes without overclaiming | Uses "learns patterns" or "attention understands" as a complete explanation |
| **Data and labels** | Traces a label to its definition and source, checks agreement/lineage/leakage, and knows who is missing from the sample | Quotes accuracy before auditing labels; treats feedback as ground truth |
| **Design judgment** | Starts simple, places deterministic logic correctly, and defends alternatives | Adds autonomy, fine-tuning, or microservices without a measured need |
| **Evaluation** | Defines data, baselines, slices, metrics, release gates, and uncertainty before declaring success | Reports one average, one demo, or an uncalibrated LLM-judge score |
| **Production and safety** | Covers trust boundaries, permissions, failure recovery, observability, versions, and rollback | Treats prompts, retries, or a framework as sufficient controls |
| **Coding and debugging** | Writes the metric/split/retrieval/retry contract correctly, tests edge cases, and debugs from a trace or failing test | Hand-waves code; patches symptoms without a regression case |
| **Inference and serving** (optional; platform and serving-heavy roles) | Does capacity/KV arithmetic with units, distinguishes open vs closed loop, reads TTFT/ITL/goodput, and states what is simulated | Recites benchmark numbers; treats concurrency as offered rate; quotes simulated output as measured |
| **Communication and ownership** | States assumptions, responds to probes, separates personal work from team results, and admits limits | Hides behind "we," changes the story, or claims a failure mode is solved |

### Mock formats to rotate

- **Rapid fire + design:** Six fundamentals questions with an example and caveat each; then a 45-minute design covering requirements, architecture, evals/operations, and tradeoffs. Pick design prompts by route (`ai-bank-prompt-1`–`prompt-3` for AI/Full-stack; `prompt-4`–`prompt-6` for ML/Applied; quote `ai-bank-q3`/`q1` style data probes throughout).
- **Project + debugging:** Drill one result into data, baseline, decisions, failures, and reproducibility; then give a broken trace or notebook and require hypotheses/tests before fixes. Use `ai-bank-q47`/`q49`, LP-04's broken trace, or a CP-10 `broken` suite as the artifact.
- **Data audit + decision:** Present a dataset manifest and label/agreement facts (`q-data-centric-ai-1`/`q2`, `ai-bank-q3`); ask for lineage reconciliation, split/leakage checks, and a go/no-go call.
- **Staff inference scenario + design round (Inference/Platform):** One staff scenario from `ai-production-q26`, `q27`, `q28` under time, a 45-minute **Design Round 1: Enterprise LLM Gateway** from [Production AI Interview Questions](ai-production-interview-questions.md), and a load-test critique using CP-39 or LP-06 outputs (including one simulated-vs-measured limitation).
- **Behavioral + project deep dive:** Rehearse `ai-bank-q42`–`q45` and `ai-bank-q51`–`q55` with evidence from your log; one story must be a failure or disagreement, not only a success.

After each mock, write the exact question that exposed a gap, the missing evidence, and one corrective action. Re-answer the same prompt after 48–72 hours and again with a changed constraint. A polished delivery does not cancel a critical authorization or evaluation error.

---

## Spaced revision checklist

| Review point | Closed-book task | Artifact task |
|---|---|---|
| **Day 1** | Explain the concept in five lines; answer one basic and one failure-mode question | Reproduce the key result or diagram without copying; record the artifact in your log |
| **Day 3** | Answer a variant with a new constraint such as lower latency or stricter privacy | Inspect one trace/error and update the failure taxonomy; rerun the relevant lab case or CP-10 suite |
| **Day 7** | Give a two-minute explanation and compare two alternatives | Rerun a small eval or rebuild the critical component from a clean state; refresh a lab output if the fixture or config changed |
| **Day 14** | Complete a mixed mock without notes | Defend the project write-up against baseline, leakage, and safety probes; check your scorecard rows |
| **Day 30** | Teach the topic, then answer an unfamiliar system-design follow-up | Refresh stale results, rerun one lab or load test, and record what remains uncertain |

Move a card forward only after successful recall on separate days. A missed answer returns to Day 1. Prioritize weak, role-relevant topics rather than repeatedly reviewing favorites. Include one lab rerun and one behavioral story refresh per review cycle.

### Topic checklist

- [ ] **Data-centric AI:** I can design a label taxonomy, compute chance-corrected agreement, reconcile lineage, audit splits and leakage, and explain feedback-selection and synthetic-data bias (`q-data-centric-ai-1`, `q-data-centric-ai-2`; LP-01).
- [ ] **ML and deep learning:** I can choose metrics from error costs, explain leakage/validation, trace backpropagation, hand-check attention/KV and memory arithmetic, and diagnose instability remedies (LP-02).
- [ ] **LLM fundamentals:** I can explain tokens, attention, KV caching, decoding, context limits, and why fluency is not factuality.
- [ ] **Evaluation and safety:** I can build a frozen eval with slices and uncertainty, calibrate judges, separate paired from cluster intervals, and explain trust boundaries and authorization (LP-03, LP-05, LP-08).
- [ ] **Prompting/tools/agents:** I can specify schemas, authorization, and idempotent writes; bound a loop, verify completion, inspect traces, and evaluate repeated trials (LP-05, AP-15, AP-16, AP-22).
- [ ] **LangChain/LangGraph and MCP (role-specific):** I can explain the abstraction used, its failure modes, and when direct code would be simpler (AP-20, LP-07/AP-17).
- [ ] **Fine-tuning:** I can defend data, baseline, split, adapter configuration, evaluation, and serving tradeoffs.
- [ ] **System design/MLOps:** I can cover versions, scaling, p95 latency, cost, monitoring, drift, rollback, and incident response.
- [ ] **Coding and debugging:** I can implement split/metrics/retrieval/retry contracts from scratch and turn a failing trace into a regression test (CP-10; `ai-bank-q49`).
- [ ] **Inference and serving (optional; platform):** I can do capacity/KV arithmetic, read scheduling/load-test results, and state what is simulated (LP-06, CP-39; `ai-production-q6`–`q10`, `q26`–`q28`).
- [ ] **Behavioral:** I have 2–3 stories with evidence (failure, disagreement, tradeoff, "no AI") and accurate personal attribution; I started collecting them in week 1 (`ai-bank-q42`–`q45`, `q51`–`q55`).

---

## How to discuss tradeoffs and metrics

### A six-step answer framework

1. **Objective and baseline:** Name the user outcome, quality metric, and simplest current alternative — including rules, a classical baseline, or doing nothing.
2. **Constraints and options:** Identify latency, cost, privacy, risk, expertise, and time limits; compare two or three credible designs without strawmen.
3. **Data and measurement:** State the sampling frame, label definition, split, slices, and uncertainty behind the numbers; separate synthetic/simulated evidence from measured production evidence.
4. **Evidence:** Pair quality with operational and safety metrics on the same population and configuration.
5. **Decision and residual risk:** Choose, state what would change your mind, and define the rollout/rollback test.
6. **What the evidence does not prove:** Name the missing slice, unmeasured tail, or unvalidated assumption and the next experiment.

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
| **Synthetic augmentation vs real data** | Real labels are representative and affordable | A validated rare-slice/coverage gap justifies synthetic rows | Real per-slice holdout, synthetic share, privacy/rights, recursive-training risk |
| **Feedback-only eval vs random audit** | Never rely on feedback alone for population claims | A random silent-user audit plus weighted feedback gives an unbiased estimate | Response rate, denominators, adjudication, confidence intervals |

### Metrics: always specify the denominator and context

| Layer | Useful measures | Interview caveat |
|---|---|---|
| **Data and labels** | Chance-corrected agreement, gold-item error, lineage reconciliation, slice coverage, response rate | Raw agreement is inflated by class prevalence; feedback has a sampling frame and a response rate |
| **Prediction/ML** | Precision, recall, F1, PR-AUC, calibration, MAE/RMSE as appropriate | Name the positive class, threshold, prevalence, and cost of each error |
| **Retrieval/ranking** | Recall@k, Precision@k, MRR, nDCG | Use labels aligned to the task and evaluate the actual serving cutoff |
| **Generation/RAG** | Correctness, groundedness, completeness, citation support, abstention | Define rubrics and review judges; fluent or cited output can still be wrong |
| **Agent** | Verified task success, unsafe/duplicate actions, escalation, steps, recovery | Inspect final environment state and repeated trials, not one transcript |
| **Inference/serving** | TTFT, TPOT/ITL, end-to-end latency, timeout-inclusive goodput, KV high-water, p50/p95/p99 | State the arrival process; offered rate is not concurrency; simulated output is not a benchmark |
| **Operations** | Error rate, p50/p95/p99 latency, saturation, token use, cost per success | Streaming changes perceived latency; averages can hide tail failures |
| **Online/product** | Resolution, acceptance, escalation, retention or other predeclared outcomes | Use suitable experiment/rollout design and guardrails before claiming impact |

Strong metric statements include:

- **Change and population:** "From 0.72 to 0.79" is clearer than a relative change alone. Name the test set or production cohort, timeframe, and slices.
- **Paired constraints and uncertainty:** Report quality with p95 latency, cost, and safety; use repeated runs, paired resampling, cluster intervals, or qualitative limits when samples are small.
- **Data provenance:** State the taxonomy version, split rule, sampling frame, and whether evidence is measured, synthetic, or simulated.
- **Attribution discipline:** Do not turn an offline metric gain into a claimed revenue or user-outcome gain without online evidence.

---

## Final readiness scorecard

Score each row **0–2**: 0 = cannot yet do it, 1 = can do it with notes or prompting, 2 = can do it unaided with a concrete example. This is a self-diagnostic, not a hiring prediction. Add the optional inference row only if your role is Inference/Platform or serving-heavy; compute your score as a **percentage of points attempted** (13 rows = 26 points if the optional row is scored; 12 rows = 24 points if it is N/A).

| Capability | Score (0–2) | Evidence to attach |
|---|---:|---|
| Audit data and labels before modeling (contract, agreement, lineage, splits, leakage, feedback bias) |  | Data audit note or LP-01 report; `q-data-centric-ai-1`, `q-data-centric-ai-2`; one classification error-slice memo |
| Explain ML fundamentals and diagnose evaluation flaws |  | Closed-book recording or metric notebook; `ai-bank-q1`–`q4` |
| Explain deep learning and Transformer mechanics at role-appropriate depth |  | Diagram plus LP-02 known-answer report and debugging exercise; `ai-bank-q5`–`q8`, `q46` |
| Choose and defend prompting, RAG, fine-tuning, or a combination |  | Decision memo with baseline; `ai-bank-q29`–`q31` |
| Build and evaluate a cited RAG system |  | Frozen eval table, failure traces, and LP-04 diagnosis; `ai-bank-q16`–`q19` |
| Build a bounded tool-using agent and inspect its harness |  | State/permission diagram, adversarial tests, and LP-05/AP-15 traces; `ai-bank-q20`–`q25`, `q49` |
| Design a credible adaptation/fine-tuning experiment |  | Reproducible comparison and limitations; Project 3 or Project 0 |
| Run a structured AI system-design interview |  | Timed design with evals and rollback; `ai-bank-prompt-1`–`prompt-6`, production `q1`–`q5`, `q11`–`q25` |
| Reason about production, privacy, security, latency, and cost |  | Threat model and operational metrics; LP-08/AP-18, CP-39, `ai-bank-q36`–`q41` |
| Write and debug code under interview conditions (metrics, splits, retrieval, retry, durable intent) |  | Timed CP-10 drill, one broken-artifact fix, and `ai-bank-q49`; cite the CP-10 suite you ran |
| Defend personal project decisions and failures |  | Two write-ups, `stories.md`, and mock feedback; `ai-bank-q42`–`q45` |
| Communicate assumptions, uncertainty, and tradeoffs concisely |  | Two-minute and ten-minute recordings; `ai-bank-q51`–`q55` |
| **Optional — Inference/Platform and serving-heavy roles:** reason about capacity, scheduling, tail latency, and goodput |  | LP-02/LP-06/CP-39 outputs, capacity arithmetic, staff scenario `ai-production-q26`–`q28`, and Design Round 1; label simulated vs measured |

**Total: ____ / 26** (or **____ / 24** if the optional inference row is N/A). **Percentage: ____ %** (points ÷ points attempted).

- **Below 50%:** Rebuild foundations and complete one narrow vertical slice; run LP-01/LP-02 and start the behavioral log before more mocks.
- **50–69%:** Target the lowest role-relevant rows and add measured failure analysis; rerun one lab and close the evidence gap.
- **70–84%:** Use mocks to remove hesitation and strengthen evidence; rehearse the staff/design formats for your route.
- **85–100%:** Maintain with mixed mocks, a fresh lab run, and external feedback; verify your stories still hold under changed constraints.

Regardless of total, treat these as blockers: you cannot explain your own project, you have no fixed evaluation set, you use prompts as authorization, you cannot state a baseline for your headline result, or you quote simulated/synthetic output as measured production evidence.

---

## Final checklist

- [ ] I completed the role diagnostic, recorded my starting scores, chose a route and schedule that match the target loop, and re-scored after two weeks.
- [ ] I selected the track that matches the actual role and verified it against the job description.
- [ ] I completed the weekly artifacts and lab deliverables rather than only reading or watching solutions; I can state what each lab is simulated, adapted, or synthetic.
- [ ] Every major project has a baseline, fixed evaluation data, slices, and failure analysis.
- [ ] I audited data before modeling: label taxonomy/version, chance-corrected agreement, adjudication, lineage reconciliation, split integrity, leakage, and feedback bias where applicable.
- [ ] RAG claims distinguish retrieval, generation, citation support, and access control; agent claims include verified state, repeated trials, bounded authority, and recovery.
- [ ] Fine-tuning claims include data governance, leakage controls, full configuration, and operational costs.
- [ ] I can discuss quality, safety, p95 latency, and cost per successful outcome together, with denominators and uncertainty.
- [ ] I can write and debug the relevant code under time pressure (metrics/splits/retrieval/retry/durable intent) and turn a failure into a regression test.
- [ ] **Inference/Platform candidates:** I ran LP-06 and CP-39, rehearsed `ai-production-q6`–`q10` and the staff scenarios `q26`–`q28`, completed Design Round 1 (Enterprise LLM Gateway), and can separate simulated from measured evidence.
- [ ] I have at least two project stories and one failure or disagreement story with accurate personal attribution; I started collecting evidence in week 1.
- [ ] I have practiced "when would you not use AI?" and "why not a simpler baseline?" across projects and behavioral stories.
- [ ] My review queue reflects current weaknesses, follows the schedule, and incorporates external mock feedback.
- [ ] I can state what my evidence does not prove and what I would test next.
