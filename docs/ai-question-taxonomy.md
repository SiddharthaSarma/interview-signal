# AI question taxonomy, shared L1–L4 rubric, and scenario families (RP-02)

> Shared reference for the AI interview question bank. The **two raw markdown banks**
> under `scripts/sources/` are the source of truth: `scripts/extract-questions.mjs`
> derives `src/content/questions.generated.json` deterministically, and
> `scripts/validate-content.mjs` enforces the invariants below. Never hand-edit the
> generated JSON.

## What changed and what stayed stable

- **Stable IDs and prose.** All 73 existing questions (45 primary Q&A + 3 primary design prompts, 25 production scenarios) keep their IDs (`ai-bank-q1`…`ai-bank-q45`, `ai-bank-prompt-1`…`3`, `ai-production-q1`…`q25`) and their prompts, answers, deeper notes, follow-ups, red flags and related reading. Only optional metadata lines were added to the raw bank: **28 `Format`**, **20 `Family`** and **13 `Variant of`** lines across existing questions. No existing answer content changed in this task.
- **New coverage.** 17 substantive **bank** questions were added: **14 to the primary bank** (Q46–Q55 and Prompt 4–Prompt 7) and **3 to the production bank** (Q26–Q28). Final bank counts: **62 primary + 28 production = 90 bank questions**. The guided studio also gained **2 authored questions** — `q-data-centric-ai-1` and `q-data-centric-ai-2` — in RP-04's Data-Centric AI lesson, so unique IDs across authored + bank = **130** (**40 authored + 90 bank**). Current `scripts/validate-content.mjs` pins: `EXPECTED_LESSONS` 20, `EXPECTED_AUTHORED_QUESTIONS` 40, `EXPECTED_CARDS` 117, `EXPECTED_BANK_QUESTIONS` 90, `EXPECTED_BANK_QUESTION_COUNTS` 62/28, `EXPECTED_UNIQUE_QUESTION_IDS` 130; catalog pins are 125 topics / 21 studio-backed (19 lesson-backed + 2 bank-backed) / 104 archive-backed. RP-02 itself did not change lessons, cards, catalog, or bank counts beyond the 17 bank questions.
- **Backward compatibility.** `domain`, `format`, `level`, `roles`, `familyId` and `variantOf` are optional in the shared `RawQuestion` type. Existing authored questions remain valid with none of them; the extractor always emits `domain`, `format`, `level` and `roles` for bank questions, and the runtime derives/falls back for display and mock selection.

**Scope limits / extension points.** The RP-02 prompt asked for the taxonomy, rubric, family metadata and coverage above; it did not require new schedule/lab metadata. Estimated completion time is already `minutes`/`minutesLabel`; the shared rubric is this document + the derived `level`; reading provenance stays in `sourceTopicId` + `relatedReading` (no separate `referenceTopicIds` field, so the 28 existing `.md` targets need no second list); progression is expressed by family order/`variantOf` rather than a separate `prerequisites` list; `labId` and `hands-on-lab` are reserved for a future lab-backed question (no current bank prompt claims a lab). If those are added later, extend the raw-bank fields, `AUTHORED_QUESTION_KEYS`/`BANK_QUESTION_KEYS`, the extractor and this document together.

## Four axes

| Axis | Field | Canonical ids | Labels |
| --- | --- | --- | --- |
| **Domain** | `domain` | `ml-data-stats`, `dl-llm-foundations`, `prompting-tools`, `retrieval-rag`, `agents-harness`, `evaluation-experiments`, `production-security-cost`, `ml-ai-system-design`, `inference`, `behavioral-leadership` | ML, data & statistics; DL & LLM foundations; Prompting & tools; Retrieval & RAG; Agents & harnesses; Evaluation & experiments; Production, security & cost; ML/AI system design; Inference; Behavioral & leadership |
| **Format** | `format` | `explain`, `derive`, `code`, `trace-debug`, `incident`, `design`, `hands-on-lab`, `project-deep-dive`, `behavioral` | Explain; Derivation; Coding; Trace & debug; Incident response; Design; Hands-on lab; Project deep dive; Behavioral |
| **Level** | `level` | `L1`, `L2`, `L3`, `L4` | L1 Explain; L2 Implement & diagnose; L3 Independently own; L4 Lead across teams |
| **Role** | `roles[]` | `ml-engineer`, `ai-engineer`, `applied-scientist`, `fullstack-ai`, `inference-platform`, `leadership`, `research` | ML Engineer; AI/LLM Engineer; Applied Scientist; Full-stack + AI; Inference/Platform; Leadership; Research |

The domain list follows review §8.2. **Multimodal** work is cross-cutting rather than
a separate domain: it is carried by tags/reference topics and lands in
`ml-ai-system-design` (Prompt 7, multimodal design) and `retrieval-rag` (Q48,
multimodal/OCR trace debugging). `research` is the optional research-track role.

### Formats in practice

- `explain` — spoken mechanism/tradeoff Q&A (the default for legacy Q&A).
- `derive` — work the math: Q46 softmax-cross-entropy gradient/stability, Q50
  independent/paired/tenant-clustered confidence intervals, production Q6 capacity math.
- `code` — implement or repair code: Q49 durable intent + recovery on both sides of a
  committed refund.
- `trace-debug` — diagnose a supplied trace: Q47 interrupted structured-output stream,
  Q48 multimodal/OCR invoice trace, production Q7 spend attribution, Q20 judge drift.
- `incident` — respond/contain/recover: production Q2, Q5, Q13, Q17, Q19, Q21, and staff
  scenario Q26.
- `design` — timed/whiteboard design. **Long** design prompts (30–45 min, low-end
  `minutes >= 20`) are written/whiteboard exercises: primary Prompt 1–7, production
  Q27–Q28. Short design **scenarios** (6–15 min, e.g. production Q1, Q3, Q8) stay
  eligible for spoken mocks and are labelled simply "Design" in the UI.
- `project-deep-dive` — truthful project/incident/tradeoff stories (Q42–Q44).
- `behavioral` — behavioral/leadership prompts (Q45, Q51–Q55).
- `hands-on-lab` — reserved for lab-tied prompts (e.g. a future question pointing at a
  `labs/ai/...` exercise). No current bank question uses it; a hands-on-lab prompt is
  always excluded from mock rounds and is not treated as a spoken answer.

## Shared L1–L4 rubric

| Level | What the candidate can do | Typical evidence and response shape |
| --- | --- | --- |
| **L1 — Explain** | Explain fundamentals, definitions, and standard failure modes with prompting; recognize the right concept. | A crisp conceptual answer, worked basic example, and a named tradeoff. `Core` in either bank. |
| **L2 — Implement / Diagnose** | Implement a bounded mechanism, derive the math, diagnose a trace or incident from evidence, and choose among known approaches. | Correct derivation/code or a trace-rooted diagnosis; validation and failure checks; knows what they would measure. `Core/Senior`; `Senior` explain/derive/code/trace-debug; `Senior/Staff` implementation bridge. |
| **L3 — Independently Own** | Own an ambiguous production scenario or design end-to-end: scope it, make tradeoffs, define controls and metrics, defend decisions, and recover. | Structured design/incident answer with assumptions, mechanisms, failure modes, rollout, and evidence; handles changed constraints. `Senior` design/incident/behavioral/project; `Senior/Staff` non-design implementation bridge. |
| **L4 — Lead Across Teams** | Set direction and standards across teams, navigate ambiguity and disagreement, influence without authority, mentor, prioritize a portfolio, and escalate ethical/risk issues. | Cross-team standard/design or staff-scope incident with ownership, migration/adoption, governance and risk tradeoffs; behavioral stories with concrete evidence and outcomes. `Staff`; `Senior/Staff` design/behavioral/project. |

The rubric is one shared ladder. In particular, **Core always means L1** — solid
fundamentals — in both banks; the production bank no longer defines Core as "mid-level
engineer with production exposure". The production bank's former labels map cleanly:
Core → L1; Senior → L2/L3 by format; Staff → L4. Mixed labels are bridges, not a
different rubric: `Core/Senior` → L2; `Senior/Staff` → L3 (implementation/diagnosis) or
L4 (design/behavioral/project).

### Deterministic mapping from existing labels

`difficultyLabel` is the raw Tags label (e.g. `Core/Senior`, `Senior/Staff`); `difficulty`
is the highest named level (`Core`, `Senior`, `Staff`) and is kept for backward
compatibility. The emitted `level` is a pure function of `(difficultyLabel, format)`:

| Tags label | `difficulty` | → L2 formats | → L3 formats | → L4 formats |
| --- | --- | --- | --- | --- |
| `Core` | Core | — | — | — (always **L1**) |
| `Core/Senior` | Senior | all (bridge) | — | — |
| `Senior` | Senior | explain, derive, code, trace-debug | design, incident, project-deep-dive, hands-on-lab, behavioral | — |
| `Senior/Staff` | Staff | — | explain, derive, code, trace-debug, incident | design, behavioral, project-deep-dive, hands-on-lab |
| `Staff` | Staff | — | — | all (always **L4**) |

Examples: primary Q46 (`Core/Senior`, derive) → L2; primary Q44 (`Senior/Staff`,
project-deep-dive) → L4; production Q6 (`Senior`, derive) → L2; production Q1
(`Senior`, design) → L3; production Q26 (`Staff`, incident) → L4; production Q7
(`Core`, trace-debug) → L1 in both banks' shared sense.

There is **no author-set `Level` field**: level is derived, not hand-edited. To place a
new question at a level, choose an appropriate Tags label and format. The extractor
validates `level === deriveLevel(difficultyLabel, format)` and the content validator
independently re-derives it; a mismatch fails validation.

The mapping produces this current distribution (90 bank questions):

| | L1 | L2 | L3 | L4 | Total |
| --- | --- | --- | --- | --- | --- |
| Primary (`ai-interview-questions`) | 10 | 33 | 9 | 10 | 62 |
| Production (`ai-production-questions`) | 1 | 4 | 16 | 7 | 28 |
| **Total** | **11** | **37** | **25** | **17** | **90** |

Before RP-02 the same mapping gives 11 / 35 / 19 / 8 over the 73 legacy questions; the
17 new bank questions add 2 L2, 6 L3 and 9 L4 (plus no additional L1). The new set is
deliberately weighted toward independent ownership and cross-team/staff work while
still adding bounded derivation, coding and trace-debug cases at L2/L3.

## Scenario families and `familyId`/`variantOf`

Rules:

1. `familyId` is a kebab-case family identifier; `variantOf` names a question ID.
2. Every family has **exactly one canonical question** (the member with `familyId` but
   no `variantOf`). It is the concept/foundation or first progression member.
3. Every variant has the same `familyId`, names that canonical question in `variantOf`,
   and `variantOf` must never point at another variant (no chains).
4. A question without `familyId` is independent and may not have `variantOf`.
5. Family membership is optional for existing questions; IDs and prose never change.
   A family with only its canonical question is legal (singleton) but should be
   intentional; the extractor prints a note for it.

Both the extractor and validator enforce these rules across authored + bank questions.
The runtime family key is `familyId ?? variantOf ?? id`, so a `variantOf`-only question
still groups with its canonical question, and family-less questions stay independent.

| Family | Canonical | Variants (progression) |
| --- | --- | --- |
| `refund-idempotency` | `ai-bank-q22` (safe/recoverable tool use; concept) | `ai-production-q5` (duplicate refund after timeout), `ai-production-q19` (02:00 duplicate-refund incident), `ai-bank-prompt-2` (support-agent design), **`ai-bank-q49`** (new: coding durable intent/recovery), **`ai-production-q27`** (new: cross-team durable-execution standard) |
| `cross-tenant-leakage` | `ai-bank-q40` (cross-tenant/sensitive-data leakage) | `ai-production-q21` (access revoked during active session), `ai-production-q23` (red-team multi-tenant RAG), **`ai-production-q26`** (new: staff prefix-cache revocation incident) |
| `llm-judge-calibration` | `ai-bank-q33` (judge risks/bias) | `ai-production-q20` (judge-upgrade quality jump), **`ai-bank-q50`** (new: independent/paired/tenant-clustered CIs, the statistical release gate) |
| `fallback-degradation` | `ai-bank-q41` (uncertainty/dependency failure) | `ai-production-q1` (four-second budget design), `ai-production-q2` (provider overload/retry storm), `ai-production-q3` (graceful degradation design) |
| `rollback-bundles` | `ai-production-q13` (rollback finished, bad answers persisted) | `ai-production-q11` (embedding/index migration), `ai-production-q14` (harness v2 with in-flight agents) |
| `kv-capacity-math` | `ai-production-q6` (self-hosted capacity math) | `ai-production-q8` (token-aware quotas), **`ai-production-q28`** (new: staff reasoning-model hidden-token capacity plan) |
| `structured-output-streaming` | `ai-bank-q13` (structured-output reliability) | `ai-production-q4` (validation after tokens streamed), **`ai-bank-q47`** (new: interrupted stream trace-debug) |

Each existing family member is mapped to the review §8.3 progression; the new members
fill the missing implementation, statistical, staff and incident steps. Other new
questions (Q46, Q48, Prompt 4–7, Q51–Q55) are not variants and carry no family.

## Raw-bank conventions

New questions place optional metadata fields immediately after `**Tags:**` and before
the first content field (`Scenario`, `Interviewer prompt`, etc.):

```markdown
### Q49. Implement durable intent so a crash cannot duplicate a refund

**Tags:** Senior/Staff · Idempotency, durable intent, crash recovery, distributed side effects · 20–25 min
**Domain:** agents-harness
**Format:** code
**Roles:** ai-engineer, ml-engineer, fullstack-ai
**Family:** refund-idempotency
**Variant of:** ai-bank-q22

**Scenario:** "…"
```

Field syntax and derivation:

- `**Domain:**` one domain id; optional for legacy sections (derived from the section/track
  table below); required for new sections/tracks such as production Track 6.
- `**Format:**` one format id; default: `design` for a primary design prompt
  (`Prompt N:` heading) or `AI System Design` section; `behavioral` for the primary
  `Behavioral and Project Deep Dives` section; `explain` otherwise. Legacy production
  Q1–Q25 declare `Format` explicitly.
- `**Roles:**` comma-separated role ids (no duplicates); default from domain:
  `ml-data-stats` → ml-engineer, applied-scientist; `dl-llm-foundations` → ml-engineer,
  ai-engineer, applied-scientist; `prompting-tools` → ai-engineer, fullstack-ai;
  `retrieval-rag` → ai-engineer, fullstack-ai, ml-engineer; `agents-harness` →
  ai-engineer, fullstack-ai; `evaluation-experiments` → applied-scientist, ml-engineer,
  ai-engineer; `production-security-cost` → ai-engineer, ml-engineer, fullstack-ai,
  inference-platform; `ml-ai-system-design` → ai-engineer, ml-engineer, fullstack-ai;
  `inference` → inference-platform, ml-engineer, ai-engineer; `behavioral-leadership`
  → leadership.
- `**Family:**` / `**Variant of:**` optional, but `Variant of` requires `Family` and must
  reference the family's canonical question. Cross-bank references are allowed (e.g.
  production Q26 → `ai-bank-q40`).
- `**Level:**` is not a raw field; `level` is always derived from Tags label + format.

Legacy section/track → domain defaults used when no `Domain` field is present:

| Raw section/track | Default domain |
| --- | --- |
| ML Fundamentals | `ml-data-stats` |
| Deep Learning; LLM Fundamentals; Fine-Tuning | `dl-llm-foundations` |
| Prompting and Tool Use | `prompting-tools` |
| RAG | `retrieval-rag` |
| Agents and Workflows; Agent Harness; LangChain and LangGraph | `agents-harness` |
| Evaluation | `evaluation-experiments` |
| AI System Design | `ml-ai-system-design` |
| MLOps and Production; Safety, Privacy, and Reliability | `production-security-cost` |
| Behavioral and Project Deep Dives | `behavioral-leadership` |
| Production Track 1, Track 3, Track 4, Track 5 | `production-security-cost` |
| Production Track 2 | `inference` |
| Production Track 6 (new) | no default — explicit `**Domain:**` required |

The extracted question key order is: `id`, `title`, `prompt`, `tags`, `difficulty`,
`difficultyLabel` (when it differs from `difficulty`), `minutes`, `minutesLabel`,
`domain`, `format`, `level`, `roles`, `familyId`/`variantOf` (when present), `source`,
`sourceTopicId`, `section`, `answer`, `deeper`, `followUps`, `redFlags`,
`relatedReading`. This fixed order plus sorted source order and no timestamps/randomness
makes `npm run extract:questions` byte-deterministic.

Coding-question `Model answer` fields may contain fenced code blocks (see `ai-bank-q49`).
The extractor preserves the code block's line breaks and indentation verbatim while
joining surrounding prose lines as paragraphs; `RichBlocks` renders the fence as a code
block, and `recall-answer.css` gives it a scrollable box. Keep code comments free of
leading `# ` lines, because the extractor's heading-residue check rejects heading-looking
lines in answers; prose outside the fence must still be a natural spoken/written answer.

## Mock selection and practice pools

`src/studio/mock.ts` implements:

1. **Short-form pool.** `mockEligiblePool` filters out long-form prompts:
   `minutes >= 20` (e.g. 35–40 min design prompts, 20–25 min coding/staff scenarios) and
   any `hands-on-lab` prompt. Short production design scenarios (6–15 min) remain
   eligible for spoken mocks. If a track has fewer eligible prompts than the requested
   round size, the pool falls back to all its questions so a design-only track can still
   run; the AI track has **91 eligible questions (12 authored + 79 bank)** — 11 bank
   questions are long-form (Prompt 1–7, `ai-bank-q49`, production Q26–Q28) — so this
   fallback is not used there.
2. **Family-aware draw.** `pickMockQuestions` shuffles authored and bank pools, keeps
   roughly the existing 60/40 authored/bank mix, and takes at most **one question per
   family per mock** (`questionFamilyKey` = `familyId ?? variantOf ?? id`). A family
   collision skips the candidate; the round is backfilled from both pools while the
   one-per-family rule still holds. Family-less questions are independent.
3. **Availability.** Long timed designs/staff scenarios stay fully available in the
   Answer lab (opened directly or from the reference's "Rehearse in Answer lab" link)
   and retain their `minutes` timer; they are simply not mixed into a 12–45 minute
   rapid mock. The Interview room fineprint says so.

RP-02 verified mock selection with 1,200 rounds (400 each of quick/standard/deep): zero
repeated families, zero long-form prompts in rounds, round sizes 3/5/6, and all 79
short-form bank questions reachable across repeated draws; the selection code is
unchanged. RP-04 later added 2 authored prompts, taking the eligible AI pool to 91
(12 authored + 79 bank). Family sizes count total members, while long-form members are
excluded from mock draws (for example refund-idempotency's Prompt 2, `ai-bank-q49`, and
`ai-production-q27`), so eligible per-family counts are 2–4 and the draw still takes at
most one question per family per round.

Practice pools: the Answer lab's default set is authored-lesson prompts (unchanged,
family-less); bank prompts remain openable individually from Reference/Practice.
No family-aware filter is applied to authored-only sets because they carry no family
metadata; `questionFamilyKey` remains safe if authored families are added later.

## New bank questions (17); RP-04 guided authored questions (2)

| ID | Bank/section | Domain | Format | Level | Roles | Family / purpose |
| --- | --- | --- | --- | --- | --- | --- |
| `ai-bank-q46` | Primary / Deep Learning | `dl-llm-foundations` | derive | L2 | ml-engineer, ai-engineer, applied-scientist, research | — · softmax-cross-entropy gradient + log-sum-exp/fused-CE stability |
| `ai-bank-q47` | Primary / Prompting and Tool Use | `prompting-tools` | trace-debug | L2 | ai-engineer, fullstack-ai | structured-output-streaming · interrupted stream, attempt mixing, `finish_reason: length`, completion semantics |
| `ai-bank-q48` | Primary / RAG | `retrieval-rag` | trace-debug | L3 | ai-engineer, ml-engineer, fullstack-ai | — · multimodal/OCR trace split into extraction vs indexing/retrieval vs generation vs rendering |
| `ai-bank-q49` | Primary / Agent Harness | `agents-harness` | code | L3 | ai-engineer, ml-engineer, fullstack-ai | refund-idempotency · durable intent schema + harness/service recovery code |
| `ai-bank-q50` | Primary / Evaluation | `evaluation-experiments` | derive | L3 | applied-scientist, ml-engineer, ai-engineer, research | llm-judge-calibration · independent vs paired vs tenant-clustered CIs and release gates |
| `ai-bank-prompt-4` | Primary / AI System Design | `ml-ai-system-design` | design (35–40 min) | L4 | ml-engineer, applied-scientist, ai-engineer | — · classical ML fraud scoring with delayed/biased labels; batch vs online |
| `ai-bank-prompt-5` | Primary / AI System Design | `ml-ai-system-design` | design (35–40 min) | L3 | ml-engineer, applied-scientist, ai-engineer | — · ranking/recommendation with position bias and delayed conversions |
| `ai-bank-prompt-6` | Primary / AI System Design | `ml-ai-system-design` | design (35–40 min) | L3 | ml-engineer, applied-scientist, ai-engineer | — · demand forecasting, censored demand, batch vs near-real-time, backtesting |
| `ai-bank-prompt-7` | Primary / AI System Design | `ml-ai-system-design` | design (35–40 min) | L3 | ai-engineer, ml-engineer, fullstack-ai | — · multimodal document + voice assistant, OCR/layout, voice, rendering, privacy |
| `ai-bank-q51` | Primary / Behavioral | `behavioral-leadership` | behavioral | L4 | leadership | disagreement with a senior/staff engineer |
| `ai-bank-q52` | Primary / Behavioral | `behavioral-leadership` | behavioral | L4 | leadership | influence without authority |
| `ai-bank-q53` | Primary / Behavioral | `behavioral-leadership` | behavioral | L4 | leadership | mentoring that changed a trajectory |
| `ai-bank-q54` | Primary / Behavioral | `behavioral-leadership` | behavioral | L4 | leadership | prioritization under scarce time |
| `ai-bank-q55` | Primary / Behavioral | `behavioral-leadership` | behavioral | L4 | leadership | ethical/safety/integrity escalation |
| `ai-production-q26` | Production / Track 6 | `production-security-cost` | incident (20–25 min) | L4 | inference-platform, ai-engineer, ml-engineer | cross-tenant-leakage · shared prefix cache survives tenant revocation |
| `ai-production-q27` | Production / Track 6 | `agents-harness` | design (25–30 min) | L4 | ai-engineer, ml-engineer, fullstack-ai | refund-idempotency · cross-team durable-execution standard after duplicate refunds |
| `ai-production-q28` | Production / Track 6 | `inference` | design (20–25 min) | L4 | inference-platform, ml-engineer, ai-engineer | kv-capacity-math · reasoning-model hidden tokens break capacity/SLO plan |

**RP-04 guided authored questions (not bank records).** The Data-Centric AI guided
lesson (`ai-data-centric`) added `q-data-centric-ai-1` and `q-data-centric-ai-2`
(2 authored questions, 6 recall cards, 2 retrieval checks) and re-backed the topic as
studio. They use the authored-question shape (no bank `Domain`/`Format`/`Level`/`Roles`
fields; format badges appear only where an authored question opts in, e.g.
`q-data-centric-ai-2`), and are not part of the 90-question bank, the family map, or the
bank level table above. They account for authored 38→40 and unique IDs 128→130.

The review's omitted **staff scenarios/design rounds** are represented as timed/design
records (production Track 6; Prompt 4–7) rather than short spoken questions. The
production bank's two long reference design rounds (`Design Round 1: Enterprise LLM
Gateway`, `Design Round 2: Durable Agent Execution Platform`) remain full prose
walkthroughs in the raw note and are intentionally not extracted; Track 6 states their
relationship explicitly. The 14 staff-inference scenarios in
`content/ai-staff-llm-inference.md` remain in that guide; Q28 adds a bank-level timed
scenario for the reasoning-model capacity case so the staff inference scenario class is
rehearsable under the same metadata and selection rules.

## Extractor, validator and runtime invariants

- `scripts/extract-questions.mjs`: source counts pinned (62 + 28); allow-lists for
  domain/format/roles; parses optional metadata fields; derives defaults; validates
  every field, the rubric mapping, and family canonicals/references; writes the JSON
  with fixed key order. Running `npm run extract:questions` twice produces a
  byte-identical `src/content/questions.generated.json` (same SHA-256).
- `scripts/validate-content.mjs`: pins `EXPECTED_BANK_QUESTION_COUNTS` (62, 28),
  `EXPECTED_BANK_QUESTIONS` (90), and `EXPECTED_UNIQUE_QUESTION_IDS` (**130**); allow-lists
  the new fields for authored and bank questions; requires domain/format/level/roles on
  bank questions; re-derives and checks `level`; validates roles, family shape, one
  canonical per family and same-family `variantOf`; checks that every bank
  `sourceTopicId` resolves. RP-02 left catalog/topic/studio/archive pins untouched; later
  waves updated them to the current 125 reference topics / 21 studio-backed (19
  lesson-backed + 2 bank-backed) / 104 archive-backed, 122 content notes, 20 lessons,
  40 authored questions, and 117 cards.
- `src/studio/types.ts` + `content.ts` + `mock.ts` + `reference.ts`: typed metadata and
  labels, rubric fallback for authored questions, family key, long-form predicate,
  family-aware mock draw, and minimal display (reference level/format pills; Answer
  lab/mock format badges for non-explain prompts; Interview room fineprint).

### Adding a question

1. Add the `### Q<N>.` (or `Prompt N:`) block to the right raw section, using the
   existing Tags/fields structure; place required `**Domain:**`, `**Format:**`,
   `**Roles:**` and optional `**Family:**`/`**Variant of:**` right after Tags.
2. Bump `SOURCES[*].expectedQuestions` in the extractor if the total changes.
3. Run `npm run extract:questions`; fix any extractor error (unknown metadata, level
   mismatch, duplicate ID, bad family reference).
4. Update the count pins in `scripts/validate-content.mjs` (`EXPECTED_BANK_QUESTION_COUNTS`,
   `EXPECTED_BANK_QUESTIONS`, `EXPECTED_UNIQUE_QUESTION_IDS`) and the bank/question
   counts in `docs/content-model.md` and this document; never touch
   catalog/topic/studio/archive pins unless you actually changed those.
5. Run `npm run validate` (all four gates), `npm run extract:questions`, and
   `git diff --check`; run `npm run lint`/`npm run build` when TypeScript or bundled
   content changes. All notes are now registered and validated — there is no remaining
   orphan-note/wave-2 exception.
