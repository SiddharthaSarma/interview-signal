# AI Reference Review — Implementation Plan (multi-agent execution)

> **Status: complete (working history, not current truth).** This is the multi-agent
> execution plan used to complete the remediation prompt library in
> [ai-reference-content-review.md](ai-reference-content-review.md) section 12; it is kept
> as a working-history record, not a factual current-state reference. Final state verified
> **24 December 2026**: **125 topics** — AI **52 across 8 sections** (including
> `Foundations: Math, Data & Classical ML` and `Specialist Tracks`); **29 curriculum
> stages** (AI 9, including `ai-eval-primer`); **21 studio-backed / 104 archive-backed**;
> **20 lessons, 40 authored questions, 117 recall cards, 90 bank questions (62 primary +
> 28 production), 130 unique IDs**; **17 new AI chapters**; **15 labs** under `labs/ai/`
> (LP-01..LP-08 plus CP-10, CP-39, AP-15/16/17/18/19/20/22 companions; 638 tests) — all
> labs complete. The implementation log and known residual gaps section of
> [ai-reference-content-review.md](ai-reference-content-review.md) are the source of
> truth for what was done and what remains. Interim counts/targets
> below (for example "19 lessons, 38 authored, 111 cards, 111 unique IDs, 73 bank, 108
> catalog topics") and wave-4/5 estimates are historical planning assumptions, not final
> counts.

## Mission

Complete **everything** the prompt library specifies:

- All outstanding correction cases: **CP-01..CP-39 except the already-completed CP-04, CP-11, CP-16, CP-18, CP-24**.
- All additions: **AP-01..AP-26**.
- All executable labs: **LP-01..LP-08**, plus companion AP labs listed below.
- All restructuring: **RP-01..RP-04**.

Each case must be executed from its own prompt in section 12 (read the case prompt
and the finding it references before editing). The shared prompt contract in
section 12.1 applies to every task. Do not accept review wording without checking
the underlying math/mechanism.

## Ground rules for every agent

1. Work in `/root/projects/interview-signal`. Paths in case prompts and this file
   are repo-root-relative.
2. Read the target file(s) fully and the relevant review section before editing.
   Preserve accurate existing content and the production-aware tone; no unrelated
   reformatting.
3. Stay inside your assigned write scope. Never edit another agent's files,
   `src/data/topics.ts`, `src/data/curriculum.json`, `scripts/validate-*.mjs`,
   `package.json`, or `src/content/tracks/ai.json` unless your task explicitly
   owns them.
4. **New chapter notes are written in phase 2, but registered in the catalog only
   in phase 4.** So `npm run validate` will report orphan-note errors for new
   `content/*.md` files until phase 4. That is expected during phases 2–3; do not
   fix it by editing the catalog or validators.
5. Markdown links:
   - In archive notes (`content/*.md`) use relative `.md` links to catalog note
     basenames, e.g. `[RAG](ai-rag.md)`; never `foo.md#fragment`; every `.md`
     target must be an existing catalog note or one of the registered new notes
     in the table below. Labs are referenced as inline code paths (e.g.
     `` `labs/ai/rag-debugging/` ``), never as `.md` links.
   - No external links in content notes unless primary-source URLs are genuinely
     needed; volatile claims (APIs, frameworks, hardware, protocols, provider
     behavior, legal snapshots) must be dated/versioned and tied to primary
     references. Never invent benchmark numbers, provider capabilities, or
     measurements. Label synthetic/simulated/hypothetical data.
6. Calculations: show assumptions, units, and the worked arithmetic; keep values
   consistent across a chapter and with linked chapters.
7. Keep durable concepts canonical and cross-link rather than duplicating full
   explanations. Do not present illustrative pseudocode as production-safe code;
   show authorization, write-ahead intent, approval, idempotency, recovery, and
   validation where an example claims those properties.
8. Tests: run what you can for your own artifacts. For content-only CP edits, run
   `npm run validate` + `git diff --check` on your files and report results. Other
   agents edit other files concurrently; if a validation failure is outside your
   files, report it, do not edit it. Phase 4/5 agents run the full gates after all
   content is integrated.
9. Use the shared task board: read your task with `team_task_get`, claim it with
   `team_task_update` (action `claim`, current revision), do the work, then
   complete it (`action: complete`, current revision). Report back to the lead in
   your final message: files changed, substantive corrections/additions,
   validation actually run, any assumptions/unverified version-sensitive details,
   and follow-ups for integration.
10. Do not commit. Leave the working tree for the lead's final review.

## Registered NEW topics (phase 2 authors; phase 4 registers)

These 17 new archive notes are the only new catalog topics. Use exactly these
ids, titles, and paths. Each note is an archive-only AI topic (no lessons/bank
backing). New AI shelf sections: **Foundations: Math, Data & Classical ML** and
**Specialist Tracks**.

| # | Case | id | title | path | AI section | curriculum stage |
|---|---|---|---|---|---|---|
| 1 | AP-01 | `ai-math-foundations` | Mathematics, Probability & Statistics for ML | `content/ai-math-foundations.md` | Foundations: Math, Data & Classical ML | `ai-math-data` |
| 2 | AP-02 | `ai-experimentation-causal-inference` | Experimentation & Causal Inference | `content/ai-experimentation-causal-inference.md` | Foundations: Math, Data & Classical ML | `ai-math-data` |
| 3 | AP-03 | `ai-data-centric` | Data-Centric AI: Labels, Feedback & Synthetic Data | `content/ai-data-centric.md` | Foundations: Math, Data & Classical ML | `ai-math-data` |
| 4 | AP-05 | `ai-ml-system-design` | Applied ML System Design | `content/ai-ml-system-design.md` | Foundations: Math, Data & Classical ML | `ai-math-data` |
| 5 | AP-04 | `ai-responsible-ai` | Responsible AI: Fairness, Human Factors & Governance | `content/ai-responsible-ai.md` | Quality & Production | `ai-quality` |
| 6 | AP-06 | `ai-ranking-recommenders` | Ranking & Recommender Systems | `content/ai-ranking-recommenders.md` | Specialist Tracks | `ai-specialists` |
| 7 | AP-07 | `ai-multimodal-document-voice` | Multimodal, Document & Voice AI | `content/ai-multimodal-document-voice.md` | Specialist Tracks | `ai-specialists` |
| 8 | AP-08 | `ai-reasoning-post-training` | Reasoning, Verifiers & Modern Post-Training | `content/ai-reasoning-post-training.md` | Specialist Tracks | `ai-specialists` |
| 9 | AP-09 | `ai-pretraining-distributed-training` | Pretraining, Scaling & Distributed Training | `content/ai-pretraining-distributed-training.md` | Specialist Tracks | `ai-specialists` |
| 10 | AP-10 | `ai-product-human-oversight` | AI Product & Human Oversight Design | `content/ai-product-human-oversight.md` | Specialist Tracks | `ai-specialists` |
| 11 | AP-13 | `ai-ssm-hybrid-architectures` | SSM & Hybrid Model Architectures | `content/ai-ssm-hybrid-architectures.md` | Specialist Tracks | `ai-specialists` |
| 12 | AP-21 | `ai-multimodal-realtime-serving` | Multimodal & Realtime Serving | `content/ai-multimodal-realtime-serving.md` | Specialist Tracks | `ai-specialists` |
| 13 | AP-22 | `ai-constrained-structured-decoding` | Constrained & Structured Decoding | `content/ai-constrained-structured-decoding.md` | Specialist Tracks | `ai-specialists` |
| 14 | AP-23 | `ai-multi-lora-serving` | Multi-LoRA & Adaptive Model Serving | `content/ai-multi-lora-serving.md` | Specialist Tracks | `ai-specialists` |
| 15 | AP-24 | `ai-sla-error-budgets` | SLA, Error Budgets & Overload Economics | `content/ai-sla-error-budgets.md` | Specialist Tracks | `ai-specialists` |
| 16 | AP-25 | `ai-unknown-output-scheduling` | Unknown-Output & Fan-Out Scheduling | `content/ai-unknown-output-scheduling.md` | Specialist Tracks | `ai-specialists` |
| 17 | AP-26 | `ai-quality-cascades` | Quality-Aware Cascades & Benchmark Uncertainty | `content/ai-quality-cascades.md` | Specialist Tracks | `ai-specialists` |

New section order for AI (phase 4):
`Start Here`, `Foundations: Math, Data & Classical ML`, `Model Foundations`,
`LLM Apps & Agents`, `Quality & Production`, `Learning: AI Inference Infra`,
`Interview Practice`, `Specialist Tracks`.

New AI curriculum stages (phase 4): `ai-math-data` (order 2, after `ai-start`),
and `ai-specialists` (order 8, last); existing AI stages shift order to
`ai-start` 1, `ai-math-data` 2, `ai-foundations` 3, `ai-apps` 4, `ai-quality` 5,
`ai-inference` 6, `ai-interview` 7, `ai-specialists` 8. The 15-part inference
book stage (`ai-inference`, 15 entries) and overview hub agreement stay intact.

## Registered NEW labs (phase 2/3 authors; no catalog registration needed)

All labs live under `labs/ai/<slug>/` and are **not** scanned by `validate`.
Each lab must have: `README.md` (purpose, target role/level, prerequisites,
time budget, exact run commands, expected results, rubric, required evidence,
residual limitations, assumptions), deterministic fixtures, runnable sources,
and automated tests using only Node built-ins (`node:test`, `node:assert`) unless
a dependency is already present in the repo. Sources should be ESM `.mjs`
(Node v22.22.1) and/or Python 3.14 where the lab is explicitly Python-oriented;
no new npm/pip installs, no GPU/hosted-model requirement for the deterministic
baseline. Label simulated/synthetic outputs as such; keep tests deterministic
(fixed seeds / simulated clocks; no flaky real-time assertions).

| lab dir | Cases | Owner |
|---|---|---|
| `labs/ai/coding-fragments/` | CP-10 | A3 |
| `labs/ai/inference-load-test/` | CP-39 | A8 |
| `labs/ai/classical-ml-baseline/` | LP-01 | L1 |
| `labs/ai/dl-llm-mechanics/` | LP-02 | L1 |
| `labs/ai/eval-statistics/` | LP-03 | L2 |
| `labs/ai/rag-debugging/` | LP-04 | L2 |
| `labs/ai/agent-fault-injection/` | LP-05 | L3 |
| `labs/ai/inference-simulator/` | LP-06 (also supports AP-25) | L3 |
| `labs/ai/mcp-identity-streaming/` | LP-07 + AP-17 | X2 |
| `labs/ai/sandbox-drills/` | LP-08 + AP-18 | X1 |
| `labs/ai/durable-streaming/` | AP-15 | X1 |
| `labs/ai/context-memory/` | AP-16 | X1 |
| `labs/ai/multi-agent-coordination/` | AP-19 | X3 |
| `labs/ai/langgraph-production/` | AP-20 | X4 |
| `labs/ai/structured-output/` | AP-22 deterministic structured-output load test | X4 |

## Wave plan and write scopes

### Wave 1 — CP corrections (content-only; no new catalog topics)

| Agent | Cases | Exclusive write scope |
|---|---|---|
| A1 `cp-agent-loops` | CP-01, CP-02 | `content/ai-agent-harness.md`, `content/ai-agents-workflows.md` |
| A2 `cp-langchain-mcp` | CP-05, CP-06 | `content/ai-langchain.md`, `content/ai-mcp.md` |
| A3 `cp-coding` | CP-07, CP-08, CP-09, CP-10 | `content/ai-coding-interviews.md`, `labs/ai/coding-fragments/` |
| A4 `cp-system-design` | CP-12, CP-13, CP-14 | `content/ai-system-design.md` |
| A5 `cp-mlops` | CP-15, CP-21, CP-22 | `content/ai-mlops.md` |
| A6 `cp-ml-content` | CP-17, CP-19, CP-20 | `content/ai-evaluation.md`, `content/ai-fine-tuning.md`, `content/ai-prompting-tools.md` |
| A7 `cp-inference-core` | CP-25, CP-26, CP-30, CP-31, CP-32, CP-33, CP-36 | `content/ai-inference-distributed.md`, `content/ai-inference-kv-cache.md`, `content/ai-inference-kernels-quantization.md`, `content/ai-inference-scheduling-concurrency.md`, `content/ai-inference-cluster-fleet.md` |
| A8 `cp-inference-systems` | CP-27, CP-28, CP-29, CP-34, CP-35, CP-39 | `content/ai-inference-napkin-math.md`, `content/ai-inference-system-design.md`, `content/ai-inference-observability-profiling.md`, `content/ai-inference-practice-interviews.md`, `labs/ai/inference-load-test/` |
| G `cp-guided-bank` | CP-03, CP-23, CP-37, CP-38 | `src/content/tracks/ai.json`, `content/ai-staff-llm-inference.md`, `scripts/sources/ai-interview-questions.md`, regenerated `src/content/questions.generated.json` (via `npm run extract:questions`) |

Counts must not drift in wave 1: 19 lessons, 38 authored questions, 111 cards,
111 unique question ids, 73 bank questions (48 + 25), 108 catalog topics.

### Wave 2 — AP new chapters + expansions of existing notes

Only the assigned existing notes may be edited by each agent (for cross-links /
expansions). New notes use the registry above. Each new note: ~180–320 lines of
substantive interview-grade material (title, learning contract/outcomes and
non-goals, mental model/system flow, mechanism with a hand-checkable worked
example, baseline/metrics/uncertainty/failure analysis, security/privacy/
reliability/cost tradeoffs, changed-constraint exercises and one negative
result, concise spoken answer + follow-ups + red flags, primary references and
revision dates for volatile claims). Use the existing note voice; do not write a
glossary dump.

| Agent | Cases | Write scope |
|---|---|---|
| N1 `ap-math-experiments` | AP-01, AP-02 | `content/ai-math-foundations.md`*, `content/ai-experimentation-causal-inference.md`*, `content/ai-ml-fundamentals.md`, `content/ai-deep-learning.md`, `content/ai-evaluation.md`, `content/ai-mlops.md` (cross-links to AP-01/AP-02/AP-05/AP-06/AP-09) |
| N2 `ap-data-responsible` | AP-03, AP-04 | `content/ai-data-centric.md`*, `content/ai-responsible-ai.md`*, `content/ai-safety.md` (link to AP-04) |
| N3 `ap-ml-design-ranking` | AP-05, AP-06 | `content/ai-ml-system-design.md`*, `content/ai-ranking-recommenders.md`* |
| N4 `ap-multimodal-product` | AP-07, AP-10 | `content/ai-multimodal-document-voice.md`*, `content/ai-product-human-oversight.md`*, `content/ai-system-design.md` (links to AP-05/AP-06/AP-10/AP-21/AP-26) |
| N5 `ap-reasoning-pretraining-ssm` | AP-08, AP-09, AP-13 | `content/ai-reasoning-post-training.md`*, `content/ai-pretraining-distributed-training.md`*, `content/ai-ssm-hybrid-architectures.md`*, `content/ai-llm-fundamentals.md` (link to AP-08) |
| N6 `ap-serving-specialists-1` | AP-21, AP-22, AP-24 | `content/ai-multimodal-realtime-serving.md`*, `content/ai-constrained-structured-decoding.md`*, `content/ai-sla-error-budgets.md`* |
| N7 `ap-serving-specialists-2` | AP-23, AP-25, AP-26 | `content/ai-multi-lora-serving.md`*, `content/ai-unknown-output-scheduling.md`*, `content/ai-quality-cascades.md`* |
| N8 `ap-rag-finetuning` | AP-11, AP-12, AP-14 | `content/ai-rag.md`, `content/ai-fine-tuning.md` |

`*` = new file from the registry. N1's AP-01/AP-02 prompts ask for links from ML,
DL, Evaluation, MLOps and Applied Scientist paths; N1 owns those backlinks. N4
owns the AI System Design backlinks for product/oversight + links from new
topics. N5 owns the LLM Fundamentals backlink; N8 owns Fine-Tuning (AP-14 + link
to AP-08) and RAG. Study-plan/roadmap role paths are updated in wave 4/5.

### Wave 3 — Agent/protocol implementation + labs + RP-02

| Agent | Cases | Write scope |
|---|---|---|
| X1 `agent-harness-labs` | AP-15, AP-16, AP-18, LP-08 | `content/ai-agent-harness.md` (streaming/durable-execution guide, memory/context expansion, sandbox assurance), `labs/ai/durable-streaming/`, `labs/ai/context-memory/`, `labs/ai/sandbox-drills/` |
| X2 `mcp-remote-lab` | AP-17, LP-07 | `content/ai-mcp.md` (remote identity/lifecycle guide), `labs/ai/mcp-identity-streaming/` |
| X3 `multiagent-lab` | AP-19 | `content/ai-agents-workflows.md` (coordination/interoperability expansion), `labs/ai/multi-agent-coordination/` |
| X4 `langchain-structured-labs` | AP-20, AP-22 lab | `content/ai-langchain.md` (version-pinned example guide + framework notes), `labs/ai/langgraph-production/`, `labs/ai/structured-output/` |
| L1 `lab-ml-mechanics` | LP-01, LP-02 | `labs/ai/classical-ml-baseline/`, `labs/ai/dl-llm-mechanics/` |
| L2 `lab-eval-rag` | LP-03, LP-04 | `labs/ai/eval-statistics/`, `labs/ai/rag-debugging/` |
| L3 `lab-agent-inference` | LP-05, LP-06 | `labs/ai/agent-fault-injection/`, `labs/ai/inference-simulator/` |
| R2 `rp-question-taxonomy` | RP-02 | `scripts/sources/ai-interview-questions.md`, `scripts/sources/ai-production-interview-questions.md`, `scripts/extract-questions.mjs`, `src/content/questions.generated.json` (regenerated), `src/types.ts`, `src/studio/content.ts`, `src/studio/mock.ts`, `src/studio/reference.ts`/related practice-selection UI code as required, `scripts/validate-content.mjs` (question-count pins only), `docs/content-model.md` (question model section only), plus a small new question-metadata/rubric doc if useful. Do NOT edit `src/content/tracks/ai.json`; preserve stable IDs and existing counts unless adding new questions (then bump bank counts coherently). Coordinate count-pin changes: leave catalog/topic pins untouched; wave 4/5 owners preserve your question pins. |

Labs in wave 3 must be self-contained and runnable (`node --test` / documented
commands). Where a lab references an AP chapter, use the registry path.

### Wave 4 — Catalog/curriculum integration + RP-01, and RP-03

**D `catalog-curriculum`** (single owner for shared integration files): register
all 17 new topics and 2 new sections/stages in `src/data/topics.ts`,
`src/data/curriculum.json`, `scripts/validate-content.mjs`,
`scripts/validate-curriculum.mjs`, `scripts/derive-curriculum.mjs`, update
counts/comments in `docs/content-model.md`, `README.md`, `src/data/curriculum.ts`,
`src/studio/MapPage.tsx`, and implement **RP-01** in
`content/ai-interview-prep.md` + `src/data/curriculum.json` (core sequence with
evaluation/safety primer before RAG/autonomy; coding/evaluation/safety by project
stage; MCP/LangChain/inference as role-specific detours; role routes for AI/LLM
Engineer, ML Engineer, Applied Scientist, Full-stack+AI, Inference/Platform;
prerequisites for new foundation topics). Prereqs must be earlier in the AI track,
acyclic; `related` symmetric; hub agreements (HLD 27, AI inference 14 chapters +
overview, LLD 4) preserved. New section counts: Start Here 2, Foundations: Math,
Data & Classical ML 4, Model Foundations 4, LLM Apps & Agents 6, Quality &
Production 5, Learning: AI Inference Infra 15, Interview Practice 4, Specialist
Tracks 12; AI total 52; catalog 125; archive-backed 105; content notes 122; studio
20 (unless RP-04 changes it later — D must not assume; RP-04 owns later bump).
New stage counts: AI 8, total 28; new stages `ai-math-data` (4 entries) and
`ai-specialists` (12 entries). Run `npm run validate` and `derive:curriculum`.

**C `rp-consolidation`** (RP-03): ownership map in section 9.3 with focused edits
in the assigned content notes (Transformer mechanics → Deep Learning; classical
metrics → ML Fundamentals; RAG metrics → Evaluation; prompt injection/tool
security → Safety; SFT/RLHF/DPO → Fine-Tuning; agent/workflow choice → Agents &
Workflows; idempotency/durable side effects → Agent Harness; open-loop testing →
Inference Observability; one versioned 70B/500-user assumptions ledger in Napkin
Math; move rapidly changing engine/speculation inventories to optional, dated
appendices; fix links; do not delete substantive coverage). Owns all
`content/ai-*.md` files except `content/ai-interview-prep.md` (D). Do not edit
catalog/curriculum/validators/counts/tracks/labs.

### Wave 5 — RP-04 (`rp-study-plan-guided`)

Owns `content/ai-study-plan.md`, `content/ai-interview-prep.md` (only if a small
cross-link is needed; RP-01 already updated it), `src/content/tracks/ai.json`
(new complete guided ML/data lesson with checks/cards/questions; pick one of the
new foundation topics, e.g. `ai-math-foundations` or `ai-data-centric`),
`src/content/tracks.json` (only if a new module is needed; reuse existing modules
if possible), `src/content/questions.generated.json` if any raw-bank question is
added (avoid unless required), `src/data/curriculum.json` (re-back that topic to
studio: `backed: "studio"`, `practice: {target:"lesson", priority:"done",
source:"studio"}`), `scripts/validate-content.mjs` and
`scripts/validate-curriculum.mjs` (count pins: lessons, studio/archive, section
counts, authored questions, cards, unique ids, studio id set, stage/entry counts
as changed), `docs/content-model.md`, `README.md`, and `labs/README.md` (lab
index + commands). Integrate labs 1–8 and companion labs into weeks with
question/lab IDs, prerequisite review, behavioral evidence in week 1, classical
ML project option, coding/debugging + optional inference readiness rows, and
role-specific substitutions. Only link labs that exist (verify `labs/ai/*`
directories and READMEs). Count pins must end consistent with what actually
exists; re-run `npm run validate` (all four gates), `npm run extract:questions`,
`npm run lint`, `npm run build`.

### Wave 6 — docs/status update + final QA

- **Docs agent**: update `docs/ai-reference-content-review.md` status/implementation
  log/checkboxes/completed markers (all CP/AP/LP/RP items) and any count/baseline
  statements that changed; do not alter content files/code. Update
  `docs/content-model.md` only if wave 4/5 left it stale.
- **QA agent**: independently run `npm run validate`, `npm run derive:curriculum`,
  `npm run lint`, `npm run build`, `npm run extract:questions` idempotence, all
  lab test commands documented in `labs/README.md`, `git diff --check`, inspect
  the full diff for unintended edits/link integrity/count drift. Fix small
  integration defects in place (or report to lead for cross-scope fixes).
- **Lead**: final full validation, `git status`/diff review, summary.

## Count-pin map (for phase 4/5 integration)

- `scripts/validate-content.mjs`: `EXPECTED_REFERENCE_TOPICS`, `EXPECTED_STUDIO_TOPICS`,
  `EXPECTED_LESSON_BACKED_TOPICS`, `EXPECTED_BANK_BACKED_TOPICS`,
  `EXPECTED_ARCHIVE_BACKED_TOPICS`, `EXPECTED_ARCHIVE_CONTENT_NOTES`, studio id
  list, `EXPECTED_LESSONS`, `EXPECTED_AUTHORED_QUESTIONS`, `EXPECTED_BANK_QUESTIONS`,
  `EXPECTED_BANK_QUESTION_COUNTS`, `EXPECTED_CARDS`, `EXPECTED_UNIQUE_QUESTION_IDS`,
  `EXPECTED_SECTION_ORDER` (AI), and section member pins.
- `scripts/validate-curriculum.mjs`: `EXPECTED_ENTRIES`, `EXPECTED_STAGES`,
  `EXPECTED_STUDIO`, `EXPECTED_ARCHIVE`, `EXPECTED_CATEGORY_COUNTS`,
  `EXPECTED_TRACK_COUNTS`, `EXPECTED_STAGE_COUNTS`, `EXPECTED_SECTION_COUNTS`,
  `EXPECTED_STAGE_ENTRY_COUNTS`, `EXPECTED_HUB_COUNTS`.
- `scripts/derive-curriculum.mjs`: hard-coded 108.
- Docs/code comments with counts: `README.md`, `docs/content-model.md`,
  `src/data/curriculum.ts`, `src/studio/MapPage.tsx`, and any `docs/*` QA pages
  that state current counts (historical QA pages may stay historical; current
  model/README must be accurate).
