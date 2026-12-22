# Reference library content-fidelity audit

> **Round 1 — superseded by hybrid restore (all 91 notes restored; see Round-2 hybrid reports).** This report audits the structured-only intermediate state (20 topics, no full-notes archive); it is historical. Round 2 is complete: [functional QA](reference-library-hybrid-qa.md) (PASS, no P0/P1; P2×2 both resolved on the final rebuild — Post-QA fix addendum), [visual/a11y QA](reference-library-hybrid-visual-qa.md) (PASS after fixes — see Addendum A) and [content-fidelity audit](reference-library-hybrid-content-audit.md) (PASS, no P0/P1).

**Auditor:** `qa-content` (independent; read-only on product code, content, config and tests)
**Date:** 2026-12-21
**Repo:** `/root/projects/dsa` (working tree after migration; lessons unchanged from `HEAD` `6d92f67`)
**Deliverable:** this file only. Scratch scripts lived under `.qa-tools/qa-content/` and were removed before hand-off.

---

## 1. Verdict

**No P0 or P1 defects found.** The reference library is a faithful, complete view over the structured studio content:

- All **20 catalog topics** are backed; all **19 lessons** and all **73 bank questions** map to **exactly one** reference topic in source order — **0 orphans, 0 empty topics, 0 duplicate ids**.
- A runtime field-by-field comparison of **all 20 reference pages** against the current JSON found **0 missing rendered fields, 0 leaked omitted fields, 0 count/order/label mismatches, 0 correctness-class mismatches, 0 `.md` links/mentions, 0 console/page/request errors** (1,000+ field assertions; exact counts in §2 and §4).
- Every field drop is **intentional and documented** (`relatedReading`, authored/self notes `hints`, `source`/`collection` fallbacks, `difficulty`/`minutes` when labels exist, `source: "curated"`), and the code paths that drop them are explicit (§5). **No accidental omission was found.**
- Rendered prose carries **0 `.md` links**; `relatedReading` contains **205 retired-target markdown links across 17 unique `.md` files** — all in `git HEAD content/` (retired) — and is **never rendered** (no anchor, no href, no filename anywhere in the DOM). Validator + runtime both confirm this.
- **No contradiction** with the retired notes was introduced by reference rendering. Lesson JSON is byte-identical to `HEAD`; the only content diff in the bank vs `HEAD` is one rendered-prose `.md` link that was deliberately cleaned (`ai-bank-q10.deeper[2]`). Seven retained lessons sampled against the retired notes agree on every key fact checked (§7).
- `npm run validate:content` passes: `5 tracks, 19/19 lessons, 38 authored questions, 111 cards`, `73 bank questions`, `20 (18 lesson-backed, 2 bank-backed)`, **0 errors / 0 warnings**. `npm run extract:questions` reproduces the bank **byte-for-byte** (`SHA-256 3a3f4b12…`) from `scripts/sources/`.
- All 20 kept legacy hashes (`#arrays`, `#ai-rag`, …) open the matching reference entry; retired raw hashes fall back to Today; `#/reference/<retired|unknown>` shows the reference not-found state; all 732 rendered links are valid internal routes.

**P2 items (content/docs/validator hardening, no present content loss):**
1. Docs mismatch: `docs/content-model.md:30` says cards are "3–5"; **16 of 19 lessons have 6 cards** (111 total), and the validator allows 3–6. Docs should say 3–6.
2. Docs internal mismatch: `docs/content-model.md:120` says a lesson "should read in 5–8 minutes"; schema line 24 says 6–12; actual lessons are **8–12 min**.
3. Count pinning gap / overclaim: README:141 and `docs/content-model.md:157` imply the validator pins 19 lessons / 38 authored / 111 cards / 111 unique ids. It pins only the **catalog shape** (20/18/2/48/25) and enforces **uniqueness**; 111 is printed, not asserted. Either pin `EXPECTED_LESSONS`/`EXPECTED_CARDS`/`EXPECTED_AUTHORED`/`EXPECTED_UNIQUE_QUESTIONS`, or soften the docs.
4. Validator `TOPIC_META` parser false-positive: a legitimate topic title containing `"path:"` (e.g. `'Caching: the path: a field guide'`) is rejected as a legacy `path` field because `"path"` is tested against the raw entry body, not parsed keys (probe §9).
5. Validator mutation gap: `TOPIC_META.length = 0` (and `.fill`, `Object.assign`, `delete`) passes the `TOPIC_META/TOPICS must not be mutated` guard while exported `TOPICS` is the same mutable array.
6. Unknown/typo fields are silently ignored (`promse`, `relatdReading` pass validation) and would drop content from the reference without an error. An allow-list key check is the highest-value remaining assertion.
7. Renderer duplication: 4 bank questions have `title === prompt` (`ai-bank-q42`…`q45`, i.e. **Question 45–48**); the page renders the same sentence twice (display title then prompt). Source headings are the quoted prompt, so both fields are source-faithful; the fix is a renderer dedupe (`title !== prompt`) or a distinct extracted title.
8. Docs don't state the precedence rules the reader implements: `difficultyLabel` over `difficulty` (14 bank questions), `minutesLabel` over `minutes` (all 73). Also `source`/`collection` are **heading fallbacks**, not unconditionally unrendered (`reference.ts:146–154`); they are invisible today only because all 73 questions have `section`. README:221/content-model:113,115 should make both precise.

**P3 items** are listed in §12 (doc precision, hardcoded "five tracks" copy, `badge`/`answer`/numbering documentation, one pre-existing check-wording edge case, stale `metadata.json` capability).

---

## 2. Scope, method and evidence

### 2.1 What was inspected

**Code (read in full or relevant ranges):** `src/studio/reference.ts`, `src/studio/ReferencePage.tsx`, `src/studio/content.ts`, `src/studio/ModelAnswer.tsx`, `src/studio/VisualBlock.tsx`, `src/studio/ui.tsx`, `src/studio/router.ts`, `src/studio/LibraryPage.tsx`, `src/studio/Shell.tsx`, `src/studio/PracticePage.tsx`, `src/studio/LearnPage.tsx`, `src/studio/AnswerPage.tsx` (hints/model-answer usage), `src/studio/MockSession.tsx` (hints/model-answer usage), `src/data/topics.ts`, `src/types.ts`, `src/studio/types.ts`, `src/content/tracks.json`, `src/content/tracks/{dsa,lld,hld,ai,frontend}.json`, `src/content/questions.generated.json`, `scripts/validate-content.mjs`, `scripts/extract-questions.mjs`, `scripts/sources/*`, `README.md`, `docs/content-model.md`, `docs/redesign-ideas.md`, `docs/qa-report.md` (counts only), `index.html`, `metadata.json`, `package.json`.

**Runtime (frozen build served at `http://127.0.0.1:4173`, not rebuilt/restarted):** headless Chromium via the documented `@sparticuz/chromium` + `playwright-core` setup, desktop 1440×1000.

- Crawled **all 20 reference pages**, the **Library**, **20 legacy kept hashes**, **9 retired raw hashes**, and **6 not-found/fallback routes**.
- Runtime content audit method: for every page, derived the expected visible text of every rendered field from the **current source JSON** (using the same `marked@18` renderer for inline/block fields), then compared it against the live DOM (per-element `textContent`/`innerText`, plus whole-page normalised text). It also asserted exact counts, ordering, labels, pill values, correct-answer classes, link hrefs, TOC entries and the absence of omitted fields.
- **Result:** `errors: []`; **20/20 pages with 0 problems**; 1,000+ field checks. No console errors, page errors, or non-font failed requests.
- Build freshness: `dist/assets/index-D3O7NDTA.js` was built at 19:16:38, after the last edits to `reference.ts` (19:02:22) and `ReferencePage.tsx` (19:11:42); `tracks/*.json` are unchanged from `HEAD`; `questions.generated.json` was last rewritten at 19:18:50 by an extraction run with the **same SHA-256** (`3a3f4b12…`) as before and after this audit. The served pages matched the current source JSON exactly, so the frozen build reflects the audited content.

### 2.2 Extractor reproducibility (read-only check)

To avoid touching the product file or colliding with `qa-functional`, `scripts/extract-questions.mjs` + `scripts/sources/` were copied to a temp tree and run there.

- Output: `Wrote 73 extracted questions`; 48 (14 sections) + 25 (5 sections); levels `Core 10, Core/Senior 10, Senior 24, Senior/Staff 4` + `Senior 20, Core 1, Staff 4`.
- Temp output SHA-256 `3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30` == current `src/content/questions.generated.json` — **byte-identical**.
- Current file vs `HEAD` (`1ce07386…`): exactly **one line changed** — `ai-bank-q10.deeper[2]` no longer carries `[Staff LLM Inference & Architecture](ai-staff-llm-inference.md)`; it now reads `… in the Staff LLM Inference & Architecture guide.` No product files were written by this audit.

### 2.3 Explicitly NOT verified by this audit

- Full route/a11y/keyboard/mobile/TOC-jump/visual audit (owned by `qa-functional`; `smoke2.mjs` already covers routes/overflow/TOC click/skip link). Runtime here is desktop content fidelity only.
- `npm run lint` / `npm run build` (README's verification TODO is still pending; see §10.2 D7). No rebuild was run.
- Factual truth of authored lesson content beyond the sampled retired-note comparison (§7); the validator enforces shape, not truth.
- Pre-migration screenshots and `docs/legacy-readme.md` (archived, not retained product docs).

### 2.4 What is runtime-verified vs code-inspected

| Area | Runtime-verified | Code-inspected only |
| --- | --- | --- |
| Every lesson, section, visual (all 5 kinds), callout, lens, check, card, authored question, bank question on **all 20 pages** | ✅ text/count/order/labels/correctness/link hrefs | — |
| Intentional omissions (`relatedReading`, `hints`, `source`, `collection`) | ✅ absence of text/URLs/anchors/HTML on all 20 pages; phrase-coincidence checked | ✅ only `ModelAnswer`/`ReferencePage`/`reference.ts` paths exist; no other render site |
| TOC entries (labels, kind, level, order, desktop+mobile counts) | ✅ all 20 pages | ✅ construction logic |
| Library stats, filters, groups, badges, actions, AI subgroups, HLD flattening | ✅ | ✅ |
| Header / strips / footer counts and links | ✅ all 20 pages | ✅ |
| Kept/retired hashes and not-found/fallback routes | ✅ 20 + 9 + 6 routes | ✅ `router.ts:25–58` |
| Escaping/rendering (`RichText`, `RichBlocks`, visual code/formula) | ✅ prose scan for `**`, backticks, `](`, HTML tags, entities; emphasis ↔ source audit | ✅ `ui.tsx` uses `marked.parseInline`/`marked.parse` (`dangerouslySetInnerHTML`) |
| `hints` rendering in Answer lab / Mock room | — (out of scope) | ✅ `AnswerPage.tsx:470–480`, `MockSession.tsx:380–390` use `RichText`; hence the `.md` hint guard is justified |
| Validator enforcements | ✅ `npm run validate:content`; 43 mutation probes in a temp copy | ✅ full source review |
| Content vs retired notes | — | ✅ sampled side-by-side; lessons unchanged vs `HEAD` |

---

## 3. Inventory

### 3.1 Catalog → backing content → reference page

`R` below = the reference page content verified at runtime. Every row was checked; counts are lessons/sections/retrieval checks/recall cards/authored questions/bank questions/TOC entries.

| # | Topic id | Title | Category · section | Badge | Backing lessons (track: id) / bank | R counts |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `arrays` | Arrays | DSA | `complete` | DSA: `two-pointers`, `sliding-window` | 2 / 8 / 4 / 12 / 4 / 0 / 20 |
| 2 | `binary-search` | Binary Search | DSA | — | DSA: `binary-search-boundaries` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 3 | `dynamic-programming` | Dynamic Programming | DSA | — | DSA: `dp-recipes` | 1 / 5 / 2 / 6 / 2 / 0 / 12 |
| 4 | `solid-principles` | SOLID Principles | LLD | — | LLD: `solid-in-interviews` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 5 | `oop` | OOP & Design Patterns | LLD | — | LLD: `patterns-that-earn-their-place` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 6 | `lld-rate-limiter` | LLD: Rate Limiter | LLD | — | LLD: `rate-limiter` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 7 | `hld-process` | System Design Process | HLD · Fundamentals & Building Blocks | — | HLD: `system-design-script` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 8 | `hld-caching` | Caching | HLD · Fundamentals & Building Blocks | — | HLD: `caching` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 9 | `hld-cap` | CAP & Consistency | HLD · Fundamentals & Building Blocks | — | HLD: `consistency-cap` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 10 | `hld-messaging` | Messaging & Async | HLD · Fundamentals & Building Blocks | — | HLD: `messaging-async` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 11 | `ai-rag` | RAG Deep Dive | AI · LLM Apps & Agents | — | AI: `rag-in-production` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 12 | `ai-evaluation` | Evaluation & Metrics | AI · Quality & Production | — | AI: `eval-loop` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 13 | `ai-agents-workflows` | Agents & Workflows | AI · LLM Apps & Agents | — | AI: `agents-vs-workflows` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 14 | `ai-inference-life-of-a-call` | Life of an LLM Call | AI · Learning: AI Inference Infra | — | AI: `life-of-an-llm-call` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 15 | `ai-inference-kv-cache` | KV Cache Management | AI · Learning: AI Inference Infra | — | AI: `kv-cache` | 1 / 4 / 2 / 6 / 2 / 0 / 11 |
| 16 | `ai-interview-questions` | Interview Question Bank | AI · Interview Practice | — | bank: 48 (`ai-bank-q1`…`q45`, `prompt-1`…`prompt-3`) | 0 / 0 / 0 / 0 / 0 / 48 / 16 |
| 17 | `ai-production-questions` | Production AI Interview Questions | AI · Interview Practice | — | bank: 25 (`ai-production-q1`…`q25`) | 0 / 0 / 0 / 0 / 0 / 25 / 7 |
| 18 | `autocomplete` | Autocomplete | Frontend | — | Frontend: `autocomplete` | 1 / 4 / 2 / 5 / 2 / 0 / 11 |
| 19 | `newsfeed` | News Feed | Frontend | — | Frontend: `newsfeed` | 1 / 4 / 2 / 5 / 2 / 0 / 11 |
| 20 | `google-docs` | Google Docs (Collab) | Frontend | — | Frontend: `collaborative-editing` | 1 / 4 / 2 / 5 / 2 / 0 / 11 |

Discipline split: DSA 3, LLD 3, HLD 4, AI 7 (5 lesson + 2 bank), Frontend 3. Only `arrays` carries a badge (`complete`) and two lessons.

### 3.2 Lesson map (19 lessons, 18 lesson-backed topics)

| Lesson id | Track · module | Topic id | Title | Sections | Checks | Cards | Authored | Min | Level |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `two-pointers` | DSA · Patterns that move (M01) | `arrays` | Two pointers, without the guessing | 4 | 2 | 6 | 2 | 8 | Core |
| `sliding-window` | DSA · Patterns that move (M01) | `arrays` | Sliding window: a range that never looks back | 4 | 2 | 6 | 2 | 8 | Core |
| `binary-search-boundaries` | DSA · Patterns that move (M01) | `binary-search` | Binary search: find the boundary, not the target | 4 | 2 | 6 | 2 | 9 | Senior |
| `dp-recipes` | DSA · Recursion to dynamic programming (M02) | `dynamic-programming` | DP recipes: from brute force to a table you trust | 5 | 2 | 6 | 2 | 10 | Senior |
| `solid-in-interviews` | LLD · Design judgment (M01) | `solid-principles` | SOLID is a lens, not a checklist | 4 | 2 | 6 | 2 | 9 | Core |
| `patterns-that-earn-their-place` | LLD · Design judgment (M01) | `oop` | Patterns that earn their place | 4 | 2 | 6 | 2 | 9 | Senior |
| `rate-limiter` | LLD · Machine coding (M02) | `lld-rate-limiter` | Rate limiter: pin the promise, then pick the algorithm | 4 | 2 | 6 | 2 | 12 | Senior |
| `system-design-script` | HLD · Run the round (M01) | `hld-process` | Run the 45 minutes like a senior | 4 | 2 | 6 | 2 | 9 | Core |
| `caching` | HLD · Building blocks… (M02) | `hld-caching` | Caching: make the cache earn its risk | 4 | 2 | 6 | 2 | 9 | Core |
| `consistency-cap` | HLD · Building blocks… (M02) | `hld-cap` | CAP without the slogan: choose per data type | 4 | 2 | 6 | 2 | 10 | Senior |
| `messaging-async` | HLD · Building blocks… (M02) | `hld-messaging` | Async without hand-waving: queues, guarantees, and backpressure | 4 | 2 | 6 | 2 | 10 | Senior |
| `rag-in-production` | AI · LLM applications that hold up (M01) | `ai-rag` | RAG that survives production | 4 | 2 | 6 | 2 | 10 | Senior |
| `eval-loop` | AI · LLM applications that hold up (M01) | `ai-evaluation` | Build the eval before the clever prompt | 4 | 2 | 6 | 2 | 10 | Senior |
| `agents-vs-workflows` | AI · LLM applications that hold up (M01) | `ai-agents-workflows` | Earn the agent, don't default to it | 4 | 2 | 6 | 2 | 9 | Staff |
| `life-of-an-llm-call` | AI · Inference under the hood (M02) | `ai-inference-life-of-a-call` | Life of an LLM call, end to end | 4 | 2 | 6 | 2 | 9 | Core |
| `kv-cache` | AI · Inference under the hood (M02) | `ai-inference-kv-cache` | The KV cache is your real concurrency limit | 4 | 2 | 6 | 2 | 10 | Staff |
| `autocomplete` | Frontend · Product surfaces (M01) | `autocomplete` | Autocomplete: the popup is the easy part | 4 | 2 | 5 | 2 | 10 | Senior |
| `newsfeed` | Frontend · Product surfaces (M01) | `newsfeed` | News feed: render a window over a moving stream | 4 | 2 | 5 | 2 | 11 | Senior |
| `collaborative-editing` | Frontend · Realtime & collaboration (M02) | `google-docs` | Collaborative editing: two cursors, one document, zero lost text | 4 | 2 | 5 | 2 | 11 | Staff |

(All 19 titles and every other field were runtime-verified exact; §4.1 records the per-field evidence.)

Totals: **19 lessons, 77 sections (18×4 + 1×5), 74 callouts (3 sections have none: `rag-in-production#3`, `life-of-an-llm-call#4`, `kv-cache#3`; every lesson still has ≥1), 17 sections with bullets, 77 visuals (1 per section: chain 14, steps 16, compare 18, formula 14, code 15), 38 checks (exactly 2/lesson, 4 options each), 111 cards (16 lessons ×6 + 3 lessons ×5), 38 authored questions (exactly 2/lesson, 3 tags each, 120–166 words), 183 lesson minutes, levels Core 6 / Senior 10 / Staff 3.**

### 3.3 Bank sections and `Question NN` numbering

Bank questions are rendered in file order and grouped by the first-seen `section` title (`reference.ts:157–182`); `Question NN` is **global across the topic** (`reference.ts:67–68`, `162–163`; `ReferencePage.tsx:642`). Authored questions restart per lesson at `Question 01/02`; checks restart per lesson at `Check 01/02`; cards at `Card 01…06`; sections at `01…04/05`; bank sections at `Bank section 01…14`.

**Interview Question Bank (48 = 45 Q&A + 3 design prompts; 14 sections):**

| Global `Question` | Source order | Section |
| --- | --- | --- |
| 01–04 | `ai-bank-q1…q4` | ML Fundamentals |
| 05–08 | `ai-bank-q5…q8` | Deep Learning |
| 09–12 | `ai-bank-q9…q12` | LLM Fundamentals |
| 13–15 | `ai-bank-q13…q15` | Prompting and Tool Use |
| 16–19 | `ai-bank-q16…q19` | RAG |
| 20–22 | `ai-bank-q20…q22` | Agents and Workflows |
| 23–25 | `ai-bank-q23…q25` | Agent Harness |
| 26–28 | `ai-bank-q26…q28` | LangChain and LangGraph |
| 29–31 | `ai-bank-q29…q31` | Fine-Tuning |
| 32–35 | `ai-bank-q32…q35` | Evaluation |
| 36–38 | `ai-bank-prompt-1…3` | AI System Design |
| 39–41 | `ai-bank-q36…q38` | MLOps and Production |
| 42–44 | `ai-bank-q39…q41` | Safety, Privacy, and Reliability |
| 45–48 | `ai-bank-q42…q45` | Behavioral and Project Deep Dives |

**Production AI Interview Questions (25; 5 sections):** Track 1 01–05 (`ai-production-q1…q5`), Track 2 06–10 (`q6…q10`), Track 3 11–15 (`q11…q15`), Track 4 16–20 (`q16…q20`), Track 5 21–25 (`q21…q25`).

Runtime verified these exact numbers/order, the section headings/count chips (`4 questions`, `3 questions`, …), and that the 3 design prompts render **no** follow-ups/red-flags blocks (their source blocks under `scripts/sources/ai-interview-questions.md:1057–1169` have no `Follow-up twists` / `Red flags` fields; extractor emits `[]`; `ModelAnswer.tsx:54–84` hides empty blocks; docs say "where they exist" / optional).

### 3.4 Orphan / backing checks

| Check | Result |
| --- | --- |
| Catalog topics | 20 (18 lesson-backed, 2 bank-backed), unique ids |
| Lessons mapped to exactly one topic | 19/19; `LESSONS_BY_TOPIC` groups by `topicId`; `arrays` = 2, all others 1 |
| Bank questions mapped to exactly one topic | 73/73 via `sourceTopicId`; 48/25; only AI; no bank question on a lesson topic |
| Lesson `topicId` not in catalog | 0 |
| Bank `sourceTopicId` missing/unknown | 0 |
| Topic with no backing | 0 |
| Duplicate lesson / authored-question / bank-question ids | 0; 111 unique question ids (38 + 73) |
| Lesson category vs track `shortTitle` | 19/19 match |
| Bank section blocks contiguous in source order | 14/14 and 5/5 contiguous; no section title reappears after another (runtime and data check) |
| `relatedReading` / `README`/docs/UI orphan references to retired topics | none in rendered prose; see §8 |

---

## 4. Field-by-field fidelity matrix

Legend: **R** rendered; **I** intentionally omitted (with evidence); **M** metadata/routing only (never displayed); **D** derived from raw fields. Source line numbers are current working-tree lines.

### 4.1 Lesson fields

| Source field | Status | Where rendered / evidence | Notes & runtime check |
| --- | --- | --- | --- |
| `id` | **M** | Anchor `reference-lesson-<id>` (`reference.ts:251`), section/lens/checks/cards/questions anchors (`253–257`), guided-strip href `#/lesson/<id>` (`ReferencePage.tsx:237`), TOC (`reference.ts:199`) | Runtime: 19 Open-lesson links + 19 strip links all resolve (`ok-lesson: 38`); anchors unique |
| `topicId` | **M** | `getLessonsForTopic` (`content.ts:183`, `reference.ts:242`) | 19/19 resolve; no orphan |
| `title` | **R** | `<h2 class="reference-lesson-title">` (`ReferencePage.tsx:359–361`), strip link (`241`), TOC (`reference.ts:199`), footer? no | Exact match; on `arrays`: "Lesson 1 of 2"/"Lesson 2 of 2" in eyebrow; single-lesson pages omit that segment (`349–356`) |
| `kicker` | **R** | `.reference-lesson-kicker` eyebrow (`358`) | All 19 present; styled uppercase via CSS, `textContent` exact ("Pattern 01", "LLM applications 01", …) |
| `promise` | **R** | `.reference-lesson-promise` (`362`) | Exact match |
| `minutes` | **R** | Lesson meta "8 min" (`363–366`), guided strip ("8 min · Core · 2 checks", `242–244`), footer track sums (`content.ts:107`, `ReferencePage.tsx:716`), lens answer time ("5 min answer", `reference.ts:137–143`, `ReferencePage.tsx:448`) | Exact; footer sums: DSA 35, LLD 30, HLD 38, AI 48, Frontend 32 (total 183); 8–12 min |
| `level` | **R** | Lesson meta (`370`), guided strip (`243`) | Exact; 6/10/3 |
| `mentalModel` | **R** | `.mental-text` blockquote in "The one thing to keep" (`396–401`) | Exact |
| `sections` | **R** | `ReferencePage.tsx:403–438`; count in meta (`375`) + header pill; each section numbered `01…` (`406–408`) | 77/77 rendered; order preserved |
| `section.kicker` | **R** | `.reference-section-kicker` (`410`); all 77 present | Exact |
| `section.title` | **R** | `<h3>` with anchor + TOC (`411–413`, `reference.ts:200–208`) | Exact; TOC labels/order verified |
| `section.body[]` | **R** | One `<p><RichText/></p>` per paragraph (`416–422`) | All 77 body arrays exact; 2–3 paragraphs; no paragraph merged/dropped |
| `section.bullets[]` | **R** | `<ul class="reference-bullets">` (`423–434`) | 17/17 sections with bullets; exact order/text; sections without bullets render nothing |
| `section.callout` | **R** | `SectionCallout` (`69–81`, `436`): kind class `callout--signal|trap|tip`, icon, title, text (`RichText`) | 74/74 present; kinds match; 3 sections have none |
| `section.visual` | **R** | `VisualBlock` (`435`; `VisualBlock.tsx:23–118`) | 77/77; all 5 kinds; details in §4.2 |
| `lens.questionId` | **M/selection** | Selects lens prompt (`reference.ts:247`), validated = `questions[0].id` (`validate-content.mjs:561–562`) | All 19 equal `questions[0].id`; `?? questions[0]` fallback never needed |
| `lens.why` | **R** | `.lens-why` under "Why they ask it" (`459–462`) | Exact |
| `lens.listenFor[]` | **R** | `.lens-listen` bullets under "What a strong answer signals" (`463–473`) | 4–5 items each; exact |
| `lens.skeleton[]` | **R** | Ordered list `.lens-skeleton` (`476–488`), number = `stepIndex+1`, text = `step.replace(/^\d+\.\s*/, '')` (`484`) | **Verified:** 8 lessons have `"1. "…"N. "` prefixes (all sequential), 11 are plain sentences; both render as `1..N` with no duplicate/missing numbers. Runtime compared stripped text + number spans 1..N. Leading `“` in lens prompt is a decorative span (`452–454`), prompt text exact |
| `lens.trap` | **R** | `.lens-trap-text` (`489–497`) | Exact |
| `check[]` | **R** | Static `StaticCheck` (`291–334`, `509–532`) | 38/38; "Check 01/02" per lesson; `aria-label="Retrieval check N"` |
| `check.prompt` | **R** | `.reference-check-prompt` (`RichText`, `301–303`) | Exact |
| `check.options[]` | **R** | `<li>` per option with letter `A…` (`304–323`) | 4 options each; letters A–D; exact text; `RichText` |
| `check.answer` | **R (as marker)** | Zero-based index → `answerIndex` (`292`); marks matching option `is-correct`, appends "Correct answer" text (`306–318`) | **All 38 checked manually** against prompt/options/explanation; runtime asserted `is-correct` ⟺ `oi === check.answer` and the "Correct answer" text appears only on the correct option. Answer distribution 0×10, 1×9, 2×11, 3×8; no duplicate options |
| `check.explanation` | **R** | `.reference-check-why-text` under "Why this is right" (`324–331`) | Exact; explanations match the marked option (manual review of all 38; no mismatch found) |
| `cards[]` | **R** | `.reference-recall-grid` (`534–570`), "Card 01…" per lesson (`553`) | 111/111; 16×6 + 3×5; `id` is derived (`content.ts:62–68`) and used only as React key (`ReferencePage.tsx:552`); not displayed |
| `card.front` / `card.back` | **R** | `.reference-recall-front` / back `.reference-recall-text` (`554–565`), `RichText` | Exact; card count in meta + chip; runtime verified |
| `questions[]` | **R** | `Interview questions` block (`572–611`) | 38/38; 2/lesson; `Question 01/02` **local to each lesson**; anchor `reference-question-<qid>` (`593`) |
| `question.id` | **M** | Anchor (`593`), answer-lab link `#/practice/answer/<id>` (`113–117`, `604`), ModelAnswer id (`606`) | Runtime: 38 authored + 19 lens + 73 bank answer links = 130 `ok-answer`; all resolve |
| `question.prompt` | **R** | `.reference-question-lead` (`598–601`) for authored; `.reference-question-prompt` (`648–650`) for bank; lens prompt (`451–456`) | Exact for every question; on authored q1 the prompt appears twice (lens + authored block) by design |
| `question.tags[]` | **R** | `QuestionTags` `<li class="reference-tag">` (`83–94`, `602`, `651`) | Plain text (no markdown rendering); exact order for all 38 + 73; positions 2–5 for bank (2×1, 3×47, 4×23, 5×2), 3 each authored |
| `question.difficulty` | **R via fallback** | `questionDifficultyLabel` (`reference.ts:121–125`): `difficultyLabel` else `difficulty` else `'Core'`; meta pill (`ReferencePage.tsx:96–103`) + lens meta (`446–449`) | Authored have `difficulty` only → Core/Senior/Staff shown; bank: 14 show `difficultyLabel` instead (see §4.4). Fallback `'Core'` is currently unreachable; no bank q lacks both (gap §9) |
| `question.minutes` | **R via fallback** | `questionMinutesLabel` (`128–134`): `minutesLabel` else `"N min"` else hidden pill; lens uses `questionAnswerTimeLabel` (`137–143`): `minutesLabel` else `"N min answer"` else `"Timed answer"` | Authored: 4–8 min → "4 min" pill and "4 min answer" in lens; bank: all use `minutesLabel` (e.g. "5–7 min"); fallbacks unreachable today |
| `question.hints[]` | **I** | Not referenced in `ReferencePage.tsx`, `ModelAnswer.tsx` or `reference.ts`; `ModelAnswer` renders only answer/deeper/followUps/redFlags (`ModelAnswer.tsx:36–84`). Hints *are* shown in the Answer lab / Mock room nudge panels (`AnswerPage.tsx:470–480`, `MockSession.tsx:380–390`, `RichText`) and covered by the `.md` guard (`validate-content.mjs:381`) | Runtime: 0 hint containers/text on all 20 pages. **False-positive noted:** `agents-vs-workflows` q1 `hints[0]` ("Start with the least autonomy that solves the task.") also appears in that lesson's card 4 back and skeleton step 1; it is not a hint leak (verified both sources) |
| `question.answer` | **R** | `ModelAnswer`: `RichBlocks` (`ModelAnswer.tsx:36`) | All 38 exact, paragraphs + inline formatting preserved; 120–166 words; 25 bank answers multi-paragraph (see §6) |
| `question.deeper[]` | **R** | `.model-block` "Go deeper — earn the follow-up", `<ul>` (`ModelAnswer.tsx:38–52`) | 38/38; exact order/text |
| `question.followUps[]` | **R** | "If they push further" ordered list with 1-based visible number (`ModelAnswer.tsx:54–68`) | 38/38; exact text (number span checked separately) |
| `question.redFlags[]` | **R** | "What loses the room", warn block (`ModelAnswer.tsx:70–84`) | 38/38; exact |
| `question.source` | **I** | Authored `"curated"`; not referenced by any reference renderer; not displayed in reference | No occurrence on pages (implicitly absent; not part of rendered field list) |

### 4.2 Visuals (all 5 kinds; 77/77 runtime-verified)

| Field | Status | Where / evidence |
| --- | --- | --- |
| `visual.kind` | **R (selector)** | `VisualBlock.tsx:27–105`; figure class `visual-block--<kind>`; runtime checked kind class for all 77 |
| `visual.title` | **R** | `figcaption.visual-title` (`VisualBlock.tsx:108–112`); exact for all 77 |
| `chain.steps[]` | **R** | `.chain-list`; 01-padded number + text (`27–38`); 14/14 exact |
| `chain.caption` | **R** | `.visual-caption` (`114–116`); 14/14 exact |
| `steps.items[].label/.text` | **R** | `.steps-list` numbered 1..N (`39–52`); 16/16 exact; no caption exists in data/type |
| `compare.left/right.label/.items[]` | **R** | `.compare-grid` with A/B marks (`53–73`); 18/18 exact |
| `compare.caption` | **R** | `.visual-caption`; 5 compare visuals carry a caption; all exact |
| `formula.expression` | **R** | `.formula-expression` plain text (`74–90`) — **not** passed through `RichText`; literal `*`, `≥`, `Δ*`, subscripts preserved (`rate-limiter`, `eval-loop`, `newsfeed`, `collaborative-editing`, `binary-search-boundaries`, `consistency-cap`, `dp-recipes`) |
| `formula.caption` | **R** | `.formula-caption` (`78`); rendered **once** (not duplicated at the shared caption slot; `114`); runtime asserted exactly 1 caption for all 14 |
| `formula.legend[].symbol/.meaning` | **R** | `<dl class="formula-legend">` (`79–88`); 14/14; exact |
| `code.code` | **R** | `<pre tabIndex=0 aria-label="…"><code>{visual.code}</code></pre>` (`91–105`); literal, whitespace/newlines preserved; runtime compared `textContent` to source exactly for all 15 |
| `code.language` | **R (mapped)** | `LANGUAGE_LABEL` map (`5–20`) → `.code-visual-lang`; e.g. `python`→"Python"; runtime expected label matched |
| `code.caption` | **R** | `.visual-caption` inside `.code-visual` (`102`); 15/15 exact |
| `visual` prose `.md` guard | **R (checked)** | `checkVisualMarkdown` (`validate-content.mjs:450–478`) checks title, caption, chain steps, steps labels/text, compare labels/items, formula expression/legend; **code is literal and intentionally unchecked** (probe §9: `.md` inside code passes; `.md` in visual title/expression fails) |

### 4.3 Bank question fields (`questions.generated.json`; 73 questions)

| Source field | Status | Where rendered / evidence | Notes & runtime check |
| --- | --- | --- | --- |
| `id` | **M** | Anchor `reference-bank-question-<id>` (`ReferencePage.tsx:637`), answer-lab link (`653`), ModelAnswer id (`655`) | 73/73 answer links resolve |
| `sourceTopicId` | **M** | `getBankQuestionsForTopic` (`content.ts:186–195`, `reference.ts:243`); required by validator (`validate-content.mjs:630–634`) | 48/25; no orphans |
| `title` | **R** | `.reference-question-title` (`ReferencePage.tsx:643–647`) via `RichText` | All 73 have non-empty titles (24–82 chars), all rendered and exact. **4 have `title === prompt`** (`ai-bank-q42…q45` = Question 45–48): same sentence renders as display title and prompt (source headings are the quoted prompt; renderer duplication, P2) |
| `prompt` | **R** | `.reference-question-prompt` (`648–650`) via `RichText` | Exact for all 73 (117–411 chars); no wrapping quotes/heading/label residue (extractor guards) |
| `tags[]` | **R** | `QuestionTags` (`651`) plain `<li>` | Exact for all 73; 2–5 tags |
| `difficulty` | **R via fallback** | `questionDifficultyLabel` (`reference.ts:121–125`) | Present on all 73: base `Core 11 / Senior 54 / Staff 8`; displayed when no `difficultyLabel` (distribution of displayed labels: `Core 11, Core/Senior 10, Senior 44, Senior/Staff 4, Staff 4`) |
| `difficultyLabel` | **R (preferred)** | `questionDifficultyLabel` returns it first (`121–123`) | 14 questions: 10 × `Core/Senior` (base `difficulty: Senior`) + 4 × `Senior/Staff` (base `Staff`). All 14 include their base level; all consistent. Pill text = label; base `difficulty` is not shown (so no conflicting pills) |
| `minutes` | **R via fallback** | `questionMinutesLabel` (`128–134`) | Present on all 73 (5–35); only shown if `minutesLabel` absent (never today) |
| `minutesLabel` | **R (preferred)** | `questionMinutesLabel` returns it first; meta pill (`ReferencePage.tsx:104–108`) | All 73 have a label; every one is a numeric range `N–M min`; **all 73 numeric `minutes` fall inside their label range** (checked; no mismatch). e.g. `5–7 min`, `35–40 min` |
| `section` | **R (heading)** | `bankSectionTitle` (`reference.ts:146–154`) → group `<h3>` (`ReferencePage.tsx:627–629`), "Bank section NN" (`626`); count chip (`631`) | All 73 have non-empty sections; 14 + 5 groups in first-seen order; no interleaving; exact headings/chips |
| `source` | **I (fallback only)** | Not rendered while `section` exists; used as second fallback in `bankSectionTitle` (`149–150`); `.md` guarded (`validate-content.mjs:411`) | All 73 have `source` ("AI Interview Question Bank" / "Production AI Interview Questions — Scenario Bank"); runtime confirmed neither string appears in any page text/anchor. **All 73 have `section`, so `source` is currently never displayed** |
| `collection` | **I (fallback only; runtime-derived)** | Not a raw JSON field (0/73); `content.ts:142` sets `collection = question.section \|\| question.source \|\| 'Interview bank'`; `bankSectionTitle` fallback #3 (`151–152`) | Never displayed; the raw-bank `collection` branch is effectively dead today (unknown raw field would be overwritten). Docs precision item |
| `answer` | **R** | `ModelAnswer` → `RichBlocks` (`ModelAnswer.tsx:36`) | 73/73 exact; 84–494 words; 25 contain blank-line paragraphs (all preserved as separate `<p>`; runtime compared full normalised text); inline `**bold**`/`code` preserved; no headings/lists/tables/links/fences in any bank answer |
| `deeper[]` | **R** | "Go deeper" list (`ModelAnswer.tsx:38–52`) | 73/73 non-empty (1–14 items; 14/11/11 for prompts 1–3); exact |
| `followUps[]` | **R (conditional)** | "If they push further" list (`ModelAnswer.tsx:54–68`); hidden when empty (`54`) | 70/73 have 3 items; **3 design prompts have 0** → block omitted, source has no such field; exact |
| `redFlags[]` | **R (conditional)** | "What loses the room" (`ModelAnswer.tsx:70–84`); hidden when empty (`70`) | 70/73 have 4–8 items; **3 design prompts have 0** → block omitted, source has no such field; exact |
| `hints` | **I / absent** | 0 bank questions carry `hints`; not rendered | Validator permits but does not require; no field in data |
| `relatedReading[]` | **I** | Never referenced by `ReferencePage`, `ModelAnswer`, `reference.ts`; excluded from `.md` guard on purpose (`validate-content.mjs:347–349`, `409`, and not in the guard loops) | 73/73 have entries; **205 entries / 17 unique targets**; every target is a retired `.md` (all 17 existed in `git HEAD content/`; `ai-production-interview-questions.md` now under `scripts/sources/`). Runtime: 0 `.md` anchors, 0 `.md` mentions, 0 `](` in prose, no target URL in DOM; no other rendered field contains `.md` (0 outside `relatedReading` in content JSON) |

### 4.4 Catalog / topic fields and surrounding chrome

| Field / surface | Status | Evidence |
| --- | --- | --- |
| `topic.id` | **M** | Routes `#/reference/<id>`, legacy `#<id>` (`router.ts:25–28`, `54–56`), anchors, search; runtime: all 20 kept hashes resolve |
| `topic.title` | **R** | `<h1 class="reference-title">` (`ReferencePage.tsx:164`), `<title>`/doc title (`StudioApp`/`Shell`), Library item title, TOC? footer, bank strip ("from {topicTitle}") | Exact on all 20 |
| `topic.category` | **R** | Header eyebrow "Reference · {category}" (`159–163`), Library group, footer group | Exact; 5 categories in `CATEGORY_ORDER` |
| `topic.section` | **R** | Header eyebrow `· {section}` for all HLD/AI topics (7+? all 4 HLD + 7 AI = 11 topics); Library item sub; Library AI subgroup headings (4); **HLD flattened** (no HLD subhead; lone section group not rendered as heading; `LibraryPage.tsx:137–143`) | Runtime: all 11 show section in header and item sub; AI has 4 subgroup headings with counts 2/1/2/2 in `CATEGORY_SECTION_ORDER` order; HLD has 0 subgroup headings |
| `topic.badge` | **R** | Reference header `.reference-badge` (`201`), Library `.library-badge` (`64`); only `arrays: complete`; CSS uppercase ("COMPLETE") | Runtime verified; not documented in `content-model` (P3) |
| `CATEGORY_ORDER` | **R** | Library groups, footer groups, category filters, reference footer; runtime: DSA, LLD, HLD, AI, Frontend | Exact expected order |
| `CATEGORY_SECTION_ORDER` | **R** | Library grouping and Reference eyebrow section membership | Exact expected order |
| Header | **R** | `ReferenceHeader` (`144–204`): eyebrow, h1, "Built from the studio content — N guided lesson(s) [and N bank question(s)]", guidance sentence, pills (lessons, bank, sections, checks, cards, authored), badge | Runtime exact: arrays "2 guided lessons / 8 sections / 4 retrieval checks / 12 recall cards / 4 authored questions"; single-lesson "1 guided lesson / 4 sections / 2 retrieval checks / 6 (or 5) recall cards / 2 authored questions"; bank "48 bank questions" / "25 bank questions"; "Built from…" singular/plural exact; guidance strings match lesson vs bank topic versions; every page exactly one `h1` |
| Guided strip | **R** | `GuidedStrip` (`206–253`): "Guided lessons", "This entry is built from N guided studio lesson(s) in {track}", links (title, minutes, level, checks, href) | arrays: 2 links in lesson order (`two-pointers`, `sliding-window`), track "DSA Patterns"; single: 1 link; exact text verified; links `ok-lesson`; no strip on bank topics |
| Bank strip | **R** | `BankStrip` (`255–285`): "Question bank", "N interview questions from {topic}, grouped by section in source order…", "Rehearse in the Answer lab" `#/practice/answer`, "Open Practice" `#/practice` | 48/25 exact; bank strip absent on lesson topics; the 2 `#/practice/answer` + 2 `#/practice` links are valid routes |
| TOC | **R** | `buildReferenceToc` (`reference.ts:190–231`), `TocList` (`ReferencePage.tsx:119–138`), aside + mobile `<details>` (`805–825`) | Exact labels, kinds (`overview`, `guided`, `lesson`, `section`, `lens`, `checks`, `cards`, `questions`, `bank`, `bank-section`), levels, order on all 20 pages; desktop count = mobile count; arrays 20, single-lesson 11 (dp 12), core bank 16, production bank 7; anchor ids exist (verified TOC jump in `smoke2.mjs`; not re-run here) |
| Footer | **R** | `ReferenceFooter` (`668–735`): "All reference topics" + "across the {TOPIC_GROUPS.length} disciplines" (dynamic = 5), 5 groups × topics in catalog order (20 links, current page `aria-current="page"`), "Guided tracks" 5 links with `N lesson(s) · M min` (DSA 4/35, LLD 3/30, HLD 4/38, AI 5/48, Frontend 3/32) | Runtime exact on all 20 pages; `ok-ref: 400`, `ok-track: 100`, `ok-static` 62; all 20 topic links/current flags verified |
| Not-found | **R** | `ReferenceNotFound` (`737–762`): back link, h1 "That reference entry isn't on the shelf.", topicId interpolated ("There is no studio lesson or question-bank section behind “{topicId}”."), actions `#/library`, `#/learn` | Tested `#/reference/hld-databases`, `/ai-ml-fundamentals`, `/trees`, `/nonexistent` → not-found; `#/reference/arrays/` → Arrays; `#/reference/` → Library |
| Library page | **R** | `LibraryPage.tsx`: stats, filters, groups, items | Runtime: stats **20 reference topics / 19 guided lessons / 73 bank questions / 5 disciplines**; filters All 20, DSA 3, LLD 3, HLD 4, AI 7, Frontend 3; 20 items; 18 "Study lesson" + 20 "Open reference"; badges: 18 × "N studio lesson(s)" (arrays 2, others 1) + 2 × "48 bank questions"/"25 bank questions"; HLD flat; AI 4 subgroups; search/filter AI verified (7 items, order RAG, Agents, Evaluation, Life, KV, Interview bank, Production); footer copy "five learning tracks" (hardcoded word; §11) |
| Footer "five disciplines" / track metadata | **R** | `TOPIC_GROUPS.length` dynamic; track `lessons.length` and `minutes` computed in `content.ts` | Dynamic, exact; hardcoded "five tracks"/"Five tracks" elsewhere (§11) |

---

## 5. Omissions and precedence rules

### 5.1 Intentional omissions (confirmed in code + runtime)

| Field | Where it lives / is used | Why omitted from reference | Evidence it is not rendered |
| --- | --- | --- | --- |
| Bank `relatedReading` (73/73; 205 entries, 17 unique retired `.md` targets) | Provenance metadata in `questions.generated.json`; extractor requires markdown links (`extract-questions.mjs:602–612`) | The markdown archive is retired; rendering would create dead links. Docs: `content-model.md:113,115`; `README.md:221`; `redesign-ideas.md:138,141` | `ReferencePage`/`ModelAnswer`/`reference.ts` do not reference it. Runtime: `mdAnchors: 0`, `mdMentions: 0` (raw DOM text), `](` absent, 0 `.md` in any page anchor; all 17 target URLs absent from DOM. Validator exempts it from the `.md` guard (`validate-content.mjs:347–349,409`) while type-checking it (`403–408`) |
| Authored `hints` (38/38; 2–3 each; 0 bank) | Practice scaffolding; shown as a "Need a nudge?" reveal in Answer lab (`AnswerPage.tsx:470–493`) and Mock room (`MockSession.tsx:380–402`), both through `RichText` | Reference is a static reading view; revealing hints there would leak scaffolding / not match the Answer-lab interaction. `ModelAnswer` omits hints; docs: `content-model.md:115`; `redesign-ideas.md:50` | 0 hint elements and 0 hint text on all 20 pages (the one apparent phrase match is explained in §4.1). Validator still guards hints for `.md` because they are rendered in Answer/Mock (probe: fails) |
| Bank `source` (73/73) | Provenance title; second fallback for the group heading (`reference.ts:149–150`); `.md` guarded as it can become a heading (`validate-content.mjs:411`) | Not displayed when `section` exists; `section` is present and rendered for all 73 | No occurrence of either source string in any page text. **Docs wording to tighten:** `content-model.md:115` says `source` "is not rendered"; precisely, it is a fallback and is never needed today. `README.md:221` doesn't claim otherwise |
| `collection` (runtime-derived; 0 raw) | `content.ts:142` sets `collection = section \|\| source \|\| 'Interview bank'`; third fallback (`reference.ts:151–152`) | Never displayed while `section` exists; raw bank has no field | No "Interview bank" text; runtime-derived only. The raw-JSON branch is effectively dead; docs don't claim it renders |
| `difficulty` when `difficultyLabel` exists (14/73) | `questionDifficultyLabel` (`reference.ts:121–125`) prefers the label | Source-fidelity: the label preserves the range (e.g. `Core/Senior`); the base enum is the single-level fallback used by filters elsewhere | Runtime: pill text is the label (e.g. "Core/Senior", "Senior/Staff"), never the bare base level; all 14 labels include the base level; no conflicting metadata shown |
| `minutes` when `minutesLabel` exists (73/73) | `questionMinutesLabel`/`questionAnswerTimeLabel` (`reference.ts:128–143`) prefer the label | Source-fidelity: label preserves source range (e.g. `5–7 min`, `35–40 min`); numeric `minutes` is the single-value fallback | Runtime: all 73 pills show the label; lens uses label form; all numeric minutes lie within their label range |
| Authored `source: "curated"` | Provenance | Not displayed anywhere in the reference; not needed for the reader | Not rendered |
| `lesson.sourceTopic`, `trackShortTitle`, `order`, `orderInModule`, derived `card.id`, runtime `trackId`/`lessonId`/`origin` | Runtime enrichment (`content.ts:52–117`) | Derived/ownership metadata; only `moduleOrder`/`moduleTitle`/`track.title`/`tone` surface in the reference chrome | Not displayed as raw values; derived labels verified (`Module 01 · …`, track title, "Lesson 1 of 2") |
| Track `tagline`, `description`, `outcome`, `icon`, `shortTitle` | Used by Today/Learn/Track/Practice etc. | Not part of the reference reader's scope (it renders track title, tone, lesson count, minutes) | Code inspection; not a content-loss defect |
| Empty optional bank blocks: `followUps`/`redFlags` on the 3 design prompts | Source blocks have no such fields (`scripts/sources/ai-interview-questions.md:1057–1169`); extractor emits `[]` | `ModelAnswer` hides empty blocks; `BankStrip` says "where they exist"; `content-model.md:113` says "may be present" | Runtime verified no follow-up / red-flag sections for those 3 questions; all other 70 Q&A have both |

### 5.2 Accidental omissions

**None found.** Every field in the source JSON that the reference reader is meant to show is present in the DOM with exact text/order/count; every absent field is one of the intentional omissions above.

### 5.3 Precedence / fallback rules (verified, currently all safe)

| Rule | Code | Current data | Residual risk |
| --- | --- | --- | --- |
| Difficulty: `difficultyLabel` → `difficulty` → `'Core'` | `reference.ts:121–125` | 14 labels (all consistent with base), 73 base values; fallback never used | A bank q with neither passes validator and shows "Core" (gap §9) |
| Minutes: `minutesLabel` → `"N min"` (or `"N min answer"` in lens) → hidden / `"Timed answer"` | `reference.ts:128–143` | all 73 bank have label; all 38 authored have numeric minutes; fallbacks never used for pills | A bank q with neither passes validator and loses its minutes pill (gap §9) |
| Section heading: `section` → `source` → `collection` → `'Interview bank'` | `reference.ts:146–154` | all 73 have `section` | If `section` ever removed, `source` (source title, not a section name) becomes the heading; guard checks `.md` on it; docs should mention this fallback |
| Lens question: `questions.find(id === lens.questionId)` → `questions[0]`; validator pins `lens.questionId === questions[0].id` | `reference.ts:247`; `validate-content.mjs:561–562` | all 19 match | Fallback dead under validation |
| Bank grouping: first-seen section order; numbering global in source order | `reference.ts:157–182` | contiguous 14/5; global 01–48 / 01–25 | Validator does not enforce contiguity (gap §9) |

---

## 6. Rendering / escaping correctness

**Markup pipeline.** `RichText` = `marked.parseInline` (`ui.tsx:5–14`); `RichBlocks` = `marked.parse` (`20–29`); both inject `dangerouslySetInnerHTML` from trusted authored/extracted content. `VisualBlock` formula/expression/legend and tags/section/difficulty/minutes/number labels are plain React text (never markdown-parsed); code visuals are literal `<code>{visual.code}</code>`. They are trusted-content renderers, not sanitised: no HTML-like tags exist outside code spans today (audited 0), and no untrusted text reaches `marked`.

**Results (source-level + runtime, all 20 pages):**

| Check | Result |
| --- | --- |
| Raw `**` / `*italic*` markers visible in prose | **0**; every rendered `<strong>`/`<em>` maps to an intentional `**…**` / `*…*` pair outside code spans (source↔render emphasis audit; two apparent mismatches were a `**…` with nested code and a `'` entity in strong, both correct). No unintended emphasis from `_` inside identifiers (CommonMark intraword rule) or paired literal `*` |
| Literal `*` in prose | Only intentional arithmetic/notation: formula expressions (`rate-limiter` `tokens = … * refill_rate`; `eval-loop` `Δ*`) rendered as **plain text** in `VisualBlock`, and `rate-limiter` card2 back where the expression is a code span. Paired literal `*` would italicise under `RichText`; none exists — authoring rule says inline `**bold**`, `*italic*`, `code` only; keep literal `*` in code spans/formulas (P3 note) |
| Backticks visible | **0**; all inline code becomes `<code>` |
| Raw markdown links / `.md` in prose | **0** `](` in prose/DOM; **0** `.md` mentions; **0** `.md` anchors. Only markdown link syntax in content JSON is `relatedReading` (unrendered). Validator rejects `.md` in every rendered field (probes §9) |
| Raw HTML tags / script / entity leakage | **0** HTML-like tags outside code; **0** raw entities in rendered text (`&amp;`, `&#39;`, `&lt;`, …); `marked` escapes `'` in strong HTML but DOM text shows `'`. 60 `<`/`>`/`[` source hits are all inside code spans or plain formula text and render literally as intended (e.g. `left < right`, `[left, right]`, `R + W > N`, `Δ*`) |
| Markdown structure in inline fields | 0 newlines in `RichText` fields; no headings/tables/lists in inline prose; code visual containing `#` comments and `ROUTES[route]()` was literal, not parsed (only `RichBlocks`/`RichText` parse) |
| `RichBlocks` bank answers | 73/73 exact; 25 multi-paragraph answers preserve paragraph breaks (e.g. production scenarios; 84–494 words; no headings/lists/tables/links/fences present). Authored answers 38/38 exact (single paragraph; inline bold/code) |
| Formula caption duplication | None: formula caption appears once inside `.formula-panel`; shared caption slot suppressed for `formula`/`code` (`VisualBlock.tsx:114`). Runtime asserted exactly 1 caption for all 14 formula visuals; chain/compare/code captions once; steps none in data |
| Code visual text fidelity | All 15 `code` visuals match source byte-for-byte in `pre code` (`textContent`); language label mapped (e.g. "Python"/"JavaScript") |
| Check answer indices | All 38 answers are in range (validator) and marked correctly at runtime (`is-correct` only on `options[answer]`, "Correct answer" text only there). Manual review of all 38 prompts/options/explanations: correct option is marked as answer, and explanation agrees; no off-by-one or wrong-index bug found. Distribution 0×10, 1×9, 2×11, 3×8 |
| `skeleton` numbering | 8 lessons carry `"1. "…"N. "` source prefixes (solid-in-interviews 1–4, patterns 1–4, rate-limiter 1–5, rag 1–4, eval 1–4, agents 1–4, life 1–4, kv-cache 1–4); 11 are plain sentences. `replace(/^\d+\.\s*/, '')` strips exactly the prefix; renderer always numbers `1..N`; runtime verified stripped text + number spans for all 19; no `"1 1."` duplication, no unnumbered/blank moves. `"in N moves"` = `skeleton.length` (4 or 5) verified. Validator does not enforce either convention (P3) |
| Lens prompt quote | Decorative opening `“` is an `aria-hidden` span (`ReferencePage.tsx:452–454`); prompt itself exact; no closing quote added (stylistic only) |
| `hints` | Not rendered in reference; structurally absent (no hint container, no `hints` reference in components); phrase coincidence in `agents-vs-workflows` explained (§4.1). Hints remain available in Answer lab / Mock room |
| `relatedReading` | Not rendered; no `.md` href/text/URL; all 205 entries remain in JSON for provenance |
| `tags` | Rendered as plain text (not `RichText`): no markdown interpretation; exact tokens; no `.md` values today. Validator does not `.md`-guard tags (they cannot become links); a literal `.md` would display as text (P3) |
| Authored question title field | Authored questions define no `title`; renderer reads `question.title` only in `BankBlock` (`643`); `QuestionMeta`/lead/prompt otherwise. So no accidental `undefined` title rendering on authored items |

No P0/P1 escaping bug was found. The only rendering-visible issue is the duplicate title/prompt sentence for Question 45–48 (P2), which is duplicate content, not corruption.

---

## 7. Content correctness vs the retired markdown notes

Lessons are **unchanged from `HEAD`** (`git status` shows no modifications under `src/content/tracks/`; only `src/content/questions.generated.json`, `src/data/topics.ts`, README/docs changed, plus deleted `content/`, `graphs/`, `src/components/` and added `reference.ts`/`reference.css`/`docs/`). Therefore the reference reader cannot introduce new lesson claims — it only renders the same records. Sampled comparison (retired notes from `git show HEAD:content/...` vs current lesson text):

| Lesson(s) | Retired note | Key facts checked | Result |
| --- | --- | --- | --- |
| `two-pointers` | `content/arrays.md:408–582` (Two Pointers) | Converging pointers on sorted input; two-sum sorted returns `[left+1, right+1]`; move rule too-small→left / too-big→right; unsorted → sort O(n log n) or hash map; slow/fast in-place filtering; remove duplicates; move zeroes; `nums.remove(x)` in forward loop is O(n²) trap | Consistent on all points; no contradiction |
| `sliding-window` | `content/arrays.md:583–775` (Sliding Window + prefix sums) | Fixed-window update `window += nums[i] - nums[i - k]`; longest unique substring `last_seen[ch] + 1`; positives-only monotonicity; negatives break shrinking → prefix sums | Consistent. Current adds the correct O(n) tool for "shortest subarray with sum ≥ target": prefix sums + **monotonic deque**; old note only said "prefix sums + hash map" (which solves exact-sum, not ≥-target). This is a refinement/clarification, not a contradiction |
| `caching` | `content/hld-caching.md:1–170+` | Locality ~20% keys → ~80% traffic; 95% hit rate turns 1,000 read QPS into ~50 DB reads/s; cache-aside default; write-through/write-behind/read-through trade-offs; delete-on-write + TTL read-miss race; stampede (single-flight, early refresh, TTL jitter, stale-while-revalidate); hot-key skew; cache-down fallback; Redis vs Memcached | Consistent; current latency wording ("around a millisecond or less", "tens to hundreds of milliseconds") matches old table ranges |
| `rag-in-production` | `content/ai-rag.md:1–220+` | Open-book exam model; offline ingestion vs online serving; structure-aware chunking/overlap; BM25 vs dense vs hybrid + RRF; cross-encoder rerank; groundedness/correctness/relevance distinction; citations/refusal contract; ACL/tenant server-side in every branch; Recall@K/nDCG/MRR; retrieval vs generation evaluation | Consistent. Old note is far longer (index types, HyDE, MMR, worked example, etc.) — condensed in the lesson, not contradicted |
| `kv-cache` | `content/ai-inference-kv-cache.md:1–140+` | Formula `2 × L × H_kv × d_head × b`; 8B GQA: 131,072 B = 128 KiB/token, 1,850 tokens ≈ 231 MiB; 70B: 320 KiB/token, 8K ≈ 2.68 GB; PagedAttention 20.4–38.2%; 16-token blocks 500→512 (2.4%), 1000→1008 (0.8%); not compression; prefix cache improves TTFT/prefill/capacity not TPOT; 48×10K preamble = 157 GB vs 120 GB pool; swap 112/224 ms at 24 GB/s; recompute 1.15 PFLOP → 0.64 s @45%, 0.29 s peak; MHA 64 KV heads fits 5 × 8K sequences; MQA ~357 | Consistent; arithmetic independently re-checked (231 MiB, 2.68 GB, 157 GB ≈ 11 GB suffixes, 5.59→5 full 8K, 44.7→44, 357.6→357) |
| `newsfeed` | `content/frontend-newsfeed.md:166–252` | Offset duplicate trace after insert at top (offset 20 repeats post 20); opaque cursor/keyset; realtime count pill + refetch/dedupe/prepend/scroll anchor; normalized entities; optimistic like code + rollback + pending/idempotency; 16 ms/16.7 ms frame; docs settle 60fps→16.7ms formula; 1920×1080×4 ≈ 8.3 MB decoded, 50 photos > 400 MB; virtualization + variable-height anchoring; DOM order = reading order; 70% sentinel; partial pages poison | Consistent on every checked fact; old "16ms" vs current "about 16ms"/"16.7ms" is the same rounded budget (16.7 ms is exact) |
| `collaborative-editing` | `content/frontend-google-docs.md:119–232` | `hello world`, A ` X` @5, B ` Y` @5; OT server orders A first → B transformed to @7 → `hello X Y world`; CRDT per-element orderable IDs, Yjs; local-first/outbox/IndexedDB durability before ack; state vector `{A:90,B:131}`, 40 offline ops vs server 128→131, O(missing); batching ~50–100 ms; binary `Uint8Array`; snapshot watermark, ~1M ops/year; read-only viewers snapshots+deltas; fuzz convergence | Consistent on every checked fact (trace, numbers, ordering) |

**Pre-existing content observation (not introduced by the reference rendering; not severe):** `sliding-window` check 2 asks about `for i in range(k, len(nums))` and `nums[?]` without restricting `k`. For `k = 1`, the correct leaving index `i - k` equals `i - 1`, so option C ("`nums[i - 1]`: each slide swaps out the previous element for the new one") is also arguably correct, and the explanation's claim that `nums[i - 1]` "is still the new window's second-to-last element" assumes `k ≥ 2`. For `k ≥ 2` (the normal reading) the marked answer B is correct and the explanation is right. Suggested content-owner fix: state `k ≥ 2` or strengthen option C's wording. No answer-index error.

**Bank vs source / old notes:** The bank was already structured at `HEAD`; its text comes from `scripts/sources/ai-interview-questions.md` and `scripts/sources/ai-production-interview-questions.md`, which are the lightly cleaned retired notes. The only rendered-prose change is removing one `.md` link from `ai-bank-q10.deeper[2]`; extractor output is byte-identical to the current JSON and re-runs from `scripts/sources/` (so the cleaned source, not just the JSON, is the reproducible input). No factual change was introduced by rendering.

---

## 8. Dead links, legacy hashes and retired-topic references

### 8.1 Rendered links (runtime)

- All anchors on all 20 reference pages: **732 total** — 62 static (`#/library` back link, footer `#/library`/`#/learn`, `#/practice`), 38 lesson (`#/lesson/<id>`: 19 strip + 19 "Open guided lesson"), 130 answer-lab (`#/practice/answer/<id>`: 19 lens "Rehearse this aloud" + 38 authored + 73 bank), 400 reference (`#/reference/<topic>`: 20 footer links × 20 pages), 100 track (`#/learn/<track>`: 5 × 20), 2 `#/practice/answer` (bank strip "Rehearse in the Answer lab" — the valid lobby route; my classifier initially flagged it, manually confirmed). **0 `.md`; 0 external; 0 unknown/dangling.**
- No `relatedReading` target URL appears in any DOM anchor, text or raw HTML; no `.md` filename anywhere in rendered raw DOM text (all 20 pages).
- Validator + runtime confirm rendered prose `.md` links = **0**.

### 8.2 Legacy hashes (tested)

| Input | Result |
| --- | --- |
| `#arrays`, `#binary-search`, … all 20 kept topic ids | **20/20** open the matching reference entry (`h1` = topic title; not the not-found page). Arrays = 2 lessons. |
| Retired raw note hashes: `#ai-ml-fundamentals`, `#ai-inference-overview`, `#hld-databases`, `#frontend-design-system`, `#trees`, `#heaps`, `#backtracking`, `#ai-interview-prep`, `#hld-design-news-feed` | **All fall back to the Today desk** ("Make it stick."), `refNotFound: false`. `router.ts:25–28` returns `{page:'today'}`; the URL hash is **not rewritten** (it stays e.g. `#trees` while Today renders). README:81/155 says "fall back to the Today desk"/"no longer resolve"; `content-model.md:140` says "retired topic ids and notes no longer resolve" — precise enough if read as "do not open a reference entry"; worth one clarifying clause that the hash stays and Today renders (P3 doc precision). |
| `#/reference/hld-databases`, `#/reference/ai-ml-fundamentals`, `#/reference/trees`, `#/reference/nonexistent` | **Reference not-found** (`ReferenceNotFound`, topicId interpolated). |
| `#/reference/arrays/` (trailing slash) | Arrays (segments filter empty); `#/reference/` → Library. |

### 8.3 Retired references in retained product/docs

- **Lessons/questions:** no markdown links at all in rendered prose (only `relatedReading` metadata contains `.md`); no retired topic hashes/names referenced; no `.md` outside `relatedReading` in any content JSON (0); `tracks/` has no `.md` anywhere.
- **UI:** no retired reader/Mermaid/KaTeX/highlight components or imports; `LibraryPage.tsx:168` mentions "no separate markdown archive" as product copy (intentional); `README.md:81,134,178,205,221`, `docs/content-model.md:9,115`, `docs/redesign-ideas.md:5,19,72,80,86,99,137,140` mention the retirement intentionally.
- **Retained docs links:** README → `docs/redesign-ideas.md`, `docs/legacy-readme.md`, `docs/content-model.md`, `docs/qa-report.md`, `docs/screenshots/` all exist; `docs/redesign-ideas.md` → `content-model.md`, `qa-report.md` exist. No broken local doc links.
- **Historical docs:** `docs/qa-report.md` is pre-migration; its old reference-reader findings (dark slab, Mermaid, table scroll) are explicitly marked superseded by README:205 and `redesign-ideas.md:140`; its counts (`38 lesson-linked prompts`, `73 bank questions`) match actuals. `docs/legacy-readme.md` is an archived v1 README, excluded from current claims.
- **Stale metadata (non-content, P3):** `metadata.json` still carries `"majorCapabilities": ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]`, unrelated to this app; `index.html`/`package.json` descriptions are current and make no reference-only claims.

---

## 9. Validator review

`node scripts/validate-content.mjs` output (exit 0):

```
Track validation: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards
Extracted bank: 73 questions
Reference topics: 20 (18 lesson-backed, 2 bank-backed)

Content is valid.
```

### 9.1 Enforcements verified present (code + 43 mutation probes in a temp copy)

Probes copied `validate-content.mjs` + `src/data/topics.ts` + `src/content/` into `.qa-tools/qa-content/validator-probe/`, mutated one thing per run, and ran the validator. Summary:

| Claimed enforcement | Code | Probe → result |
| --- | --- | --- |
| Category list + `CATEGORY_ORDER` exact | `validate-content.mjs:31,221–228` | `CATEGORY_ORDER` changed → **caught** |
| Unique topic ids, title/category required | `198–280` | duplicate id → **caught**; unknown category → **caught** |
| Legacy `path` forbidden | `262–267` | `path: 'arrays.md'` → **caught**; **false positive:** title `'Caching: the path: a field guide'` → **caught as legacy path** (bug, §9.2) |
| `TOPIC_META` flat-object parsing | `198–217` | title `'Caching {v2}'` → topic dropped → cascading errors (**parser coupling**, §9.2) |
| No `import.meta.glob`/`fetchTopicContent` | `285–287` | not probed separately (code read; would fail) |
| `TOPICS` exactly `export const TOPICS: Topic[] = TOPIC_META;` | `291–296` | `TOPIC_META.slice(0,19)` → **caught**; exact type annotation/spacing required (coupling) |
| No catalog mutation | `298–305` | `TOPIC_META.sort(...)` → **caught**; `TOPICS[0] = …` → **caught**; **`TOPIC_META.length = 0` → GAP** |
| HLD/AI section membership; stray section rejected | `270–283`, `239–254` | stray section on DSA → **caught**; HLD `"Misc"` → **caught** |
| Every topic backed (no reference-only) | `645–665` | add ghost topic (21) → **caught** (unbacked + count); remove a topic → **caught** |
| Catalog shape pinned 20/18/2/48/25 | `34–40`, `670–684` | 19 topics, 21 topics, 47 core, 26 production → **caught** |
| Lesson `topicId` resolves; category = track shortTitle | `480–507` | unknown `topicId` → **caught**; topic category ≠ track → **caught** |
| Bank `sourceTopicId` required/exists; bank-backed must be AI | `617–642`, `645–656` | missing → **caught**; unknown → **caught**; q on `arrays` → **caught** (non-AI bank + count 47) |
| Lesson/authoring shapes: 3–5 sections, 3–6 cards, 2 authored, 2 checks, answer range, lens equality, visual/callout minimums, etc. | `480–590` | check `answer: 9` → **caught**; `lens.questionId` ≠ q1 → **caught**; lesson id collision → **caught**; missing mapped lesson → **caught**; extra unmapped lesson → **caught**; duplicate question id → **caught** |
| Bank field shapes (`title/section/source/minutesLabel/difficultyLabel` non-empty string; `minutes` finite; `difficulty` enum; `relatedReading` array) | `391–411` | empty `section` → **caught** |
| `.md` rejected in rendered prose | `350–360`, `503–584`, `382`, `410–411`, `450–478`, `362–388` | body → **caught**; authored hints → **caught**; bank title/section/source → **caught**; visual title → **caught**; formula expression → **caught**; code visual `.md` → **passes** (literal code, intended); `relatedReading` `.md` → **passes** (exempt, intended); bank tags `.md` → **passes** (plain text, §9.2) |
| Unique shared id space | `590–601`, `615–637` | duplicate authored/bank id → **caught** |
| Caveat: id uniqueness/count vs actual 111 | `604–610`, `632–637` | counts 19/38/111 **not pinned**; only printed (`708`) — see §9.2 |

### 9.2 Gaps and suggested assertions (concrete, proportionate)

| # | Gap / probe result | Suggested assertion | Rationale |
| --- | --- | --- | --- |
| G1 | **Unknown/typo fields silently ignored**: lesson `promse: 'typo'` → **PASS**; bank `relatdReading` → **PASS**. A typo in an optional rendered field (e.g. `bullet` vs `bullets`, `deeper` misspelled) would silently drop content from the reference. | Add explicit key allow-lists and fail on unknown keys: lesson `{id,topicId,title,kicker,promise,minutes,level,mentalModel,sections,lens,check,cards,questions}`; section `{kicker,title,body,bullets,callout,visual}`; callout `{kind,title,text}`; visual keys per kind; lens `{questionId,why,listenFor,skeleton,trap}`; check `{prompt,options,answer,explanation}`; card `{front,back}`; authored q `{id,title?,prompt,tags,difficulty,difficultyLabel?,minutes,minutesLabel?,hints?,answer,deeper?,followUps?,redFlags?,source}` (or just the used subset); bank q `{id,title,prompt,tags,difficulty,difficultyLabel?,minutes,minutesLabel?,hints?,answer,deeper,followUps,redFlags,source,sourceTopicId,section,relatedReading,collection?}`; topic `{id,title,category,section?,badge?}`. | Highest-value remaining guard: catches silent content loss and typos; cheap (one helper `assertKeys(obj, allowed, where)`). |
| G2 | **`TOPIC_META.length = 0` (and `.fill`, `Object.assign`, `delete`) passes** the mutation guard; exported `TOPICS` is the same array, so the app could render an empty catalog after validation. | Extend `catalogMutationPattern` to include `\.length\s*=`, `\.fill\s*\(`, `Object\.assign\s*\(\s*(?:TOPIC_META|TOPICS)`, `delete\s+(?:TOPIC_META|TOPICS)`, or `Object.freeze(TOPIC_META)`/`Object.freeze(TOPICS)` at the source level (and reject mutations). | Cheap; closes the one mutation hole left. |
| G3 | **`path:` false positive**: a legal title containing `"path:"` fails as a legacy `path` field. | Replace `'path' in fields \|\| /\bpath\s*:/.test(body)` with `'path' in fields` (the parser already captures top-level `path` keys; also ignore `path` inside string values/comments). | Removes a validator bug that could block legitimate title edits; matches "TOPIC_META holds meta only" intent. |
| G4 | **`}` in a topic string breaks parsing** (`'Caching {v2}'` drops the topic with confusing cascades). | Either reuse a balanced-brace object scanner for `TOPIC_META` entries (the script already has `readConstLiteral`), or fail with a clear message; document the flat-object/no-braces coupling in `content-model.md`/validator comments. | The parser is regex-based (`\{([^{}]*)\}`); coupling should be documented at minimum. |
| G5 | **Bank section interleaving not caught**: swapping `ai-bank-q1` and `ai-bank-q17` passes; renderer pulls the later ML Fundamentals questions up under the first heading and global numbers become non-monotonic across sections. | Assert per topic: once a section title stops appearing it must not reappear (contiguous blocks); optionally assert known order for production Track 1→5. | Protects "grouped by section in source order" (the Bank strip's stated contract). |
| G6 | **Label/base consistency not asserted**: `difficultyLabel: 'Core/Senior'` with `difficulty: 'Staff'` passes; `minutes: 99` with `minutesLabel: '5–7 min'` passes. Reference shows the label while Practice/Answer/Mock use base values. | If `difficultyLabel` present: `difficultyLabel.split('/').includes(difficulty)`; if `minutesLabel` matches `^(\d+)[–-](\d+) min$`: `min ≤ minutes ≤ max`. Current data satisfies both (14/14, 73/73). | Prevents visible meta drift between reference and practice surfaces. |
| G7 | **Missing difficulty/minutes fallbacks**: bank q with neither `difficulty`/`difficultyLabel` or neither `minutes`/`minutesLabel` passes; reference silently shows "Core" / drops the minutes pill (fallback paths in `reference.ts:121–143`). | Assert each bank q has `difficulty` or `difficultyLabel`, and `minutes` or `minutesLabel` (or document the fallbacks as intended). | Keeps every bank question's meta pill populated; fallbacks currently unexercised. |
| G8 | **Unpinned derived counts**: 19 lessons / 38 authored / 111 cards / 111 unique question ids are printed, not asserted. README:141 and `docs/content-model.md:157` imply the 111 are checked. | Add `EXPECTED_LESSONS=19`, `EXPECTED_AUTHORED_QUESTIONS=38`, `EXPECTED_CARDS=111`, `EXPECTED_UNIQUE_QUESTION_IDS=111` checks next to the catalog constants (or reword docs to "checks uniqueness of the authored + extracted ids"). | Aligns docs with enforcement and catches partial-content loss (a dropped card today would pass). |
| G9 | **`.md` in plain-text rendered fields** (`tags`, `difficultyLabel`, `minutesLabel`, `language`) is not checked. They are not marked-rendered, so no clickable dead link, but a literal `.md` would show. | Optional: add `checkMarkdownLinks` for `tags` / labels too, or explicitly document that plain-text fields are exempt. Low priority. | Completeness of the dead-link story; no current data issue. |
| G10 | **`relatedReading` shape**: validator checks only `array of strings` (extractor enforces markdown links). If someone hand-edits JSON, malformed entries could slip in — currently unrendered, so no user-visible effect. | Optional: assert each entry matches `/^\[[^\]]+\]\([^)]+\)$/` and targets a retired `.md` filename (provenance contract); keeps them distinguishable from future live links. | Cheap if the provenance contract matters; unrendered today. |
| G11 | **`answer`/`tags` count rules not enforced**: docs say authored tags 1–3 (all 38 have 3; bank tags 2–5 aren't documented); hint count 1–3 not enforced (all have 2–3); check answer rotation not enforced (currently well spread); explanation correctness can't be automated. | Document bank tags allowance (2–5) and authored hints 2–3; optionally assert `1 ≤ tags.length ≤ 5` and `hints.length ≤ 3`; do **not** try to auto-verify explanation correctness. | Keeps docs accurate; level of enforcement proportionate. |
| G12 | **`badge` unvalidated/undocumented** (`arrays: complete`); arbitrary string passes. | Optional: document `badge?: string` in `content-model`/`Topic` table; optionally restrict to known values if more badges are added. | Minor doc/schema completeness. |
| G13 | **Intentional coupling not documented in one place**: `TOPIC_META` must be a flat top-level `{…}` literal array; `export const TOPICS: Topic[] = TOPIC_META;` must match exactly (type annotation + spacing); `CATEGORY_ORDER`/`CATEGORY_SECTION_ORDER` names and literal shape are parsed from source text; `EXPECTED_*` constants must be updated with content; `readConstLiteral`/`parseObjectFields` are regex/brace parsers. | Add a short "Validator coupling" note to `docs/content-model.md` §What the validator enforces / Adding content later (or validator header comment) listing these identifiers and the flat-object/no-braces requirement; note `TOPIC_META` must stay a flat literal array and `TOPICS` must keep the exact export spelling. | Team asked explicitly to document intentional coupling; low cost, prevents surprise failures. |
| G14 | **Catalog growth + docs**: docs state AI's four sections; `CATEGORY_SECTION_ORDER` isn't pinned to exactly those four names (membership-only). Adding a 5th AI section is possible by editing both; docs say "its four sections". | Optional: pin `CATEGORY_SECTION_ORDER` expected values (or leave membership and document that adding a section is intentional growth). | Not needed for current scope; mention only. |

### 9.3 Extractor (`scripts/extract-questions.mjs`)

- Source paths, expected counts (48 = 45 Q + 3 prompts; 25) and `sourceTopicId`s are hardcoded (`extract-questions.mjs:26–45`); `expectedQuestions` asserted per source (`539–542`); block parse requires Q headings and H2 sections; field labels normalized; `relatedReading` required non-empty + markdown links (`602–612`); `deeper` non-empty; duplicate id check; output `JSON.stringify(doc, null, 2) + "\n"`. Deterministic — confirmed byte-identical in a temp copy (§2.2). `sourceTopicId` is emitted from `SOURCES` (`356`), so every extracted question carries it; validator re-checks it resolves. No extractor gap found for current data; if the source markdown adds a new section, nothing pins the section list (only the question count), which is fine — sections are data-driven.

---

## 10. Counts & claims cross-check

### 10.1 Source of truth vs actuals

| Quantity | Actual | Validator output | README | `content-model.md` | `redesign-ideas.md` | Library/Reference UI |
| --- | --- | --- | --- | --- | --- | --- |
| Tracks | 5 | 5 | 5 | 5 | 5 | Library "5 disciplines"; footer tracks 5; **"five tracks" copy hardcoded** in 3 places (§11) |
| Lessons | 19 | 19/19 | 19 (several) | 19 (map has 19 rows) | 19 | Library stat 19; footer sums 4/3/4/5/3 |
| Reference topics | 20 | 20 | 20 | 20 | 20 | Library stat 20; filters 20; footer 20 links |
| Lesson-backed topics | 18 | 18 | 18 | 18 | 18 | — (derivable: 18 items with lesson badges) |
| Bank-backed topics | 2 | 2 | 2 | 2 | 2 | 2 bank badges (48/25) |
| Bank questions | 73 (48 + 25) | 73; 48/25 pinned | 73; 48/25; 45+3? README says "48 core-bank + 25 production-scenario" | 73; 48/25; 45 Q&A + 3 prompts | 73; 48/25 | Library stat 73; badges 48/25; strips 48/25 |
| Bank sections | 14 + 5 | not asserted (data) | not stated (correctly data-driven) | not stated | not stated | runtime 14/5 TOC + section headings |
| Recall cards | 111 (16×6 + 3×5) | printed 111, not pinned | 111 | says 3–5/lesson (**discrepancy**) | 111 | cards rendered 12 on arrays (2×6), 6 or 5 per single lesson; header pill/check chips |
| Authored questions | 38 (2×19) | printed 38, not pinned | 38 | 2/lesson | 38 (via "two authored")? README/qa-report | reference authored count 2/lesson, 4 arrays; lens 19 |
| Retrieval checks | 38 (2×19) | per-lesson exactly 2 enforced | "two retrieval checks" (per lesson) | exactly 2 | two retrieval checks | 2 per lesson; arrays 4 |
| Sections | 77 (18×4 + 1×5) | per-lesson 3–5 enforced | "4–5" | says 3–5 (allowed) | "three to five" (allowed) | per-lesson 4 or 5; arrays 8 |
| Visuals | 77 (one per section) | ≥1 per lesson (warning <2) | "a reusable visual" / "4–5 concise sections with a visual" | "every lesson needs at least one" | — | all 77 rendered |
| Disciplines | 5 (DSA 3, LLD 3, HLD 4, AI 7, Frontend 3) | categories pinned | 5; 3/3/4/7/3 | 5; table 3/3/4/7/3 | 5 routes | runtime 3/3/4/7/3; AI subgroups 2/1/2/2; HLD flat |
| Unique question ids | 111 | uniqueness enforced; count printed | "111 unique question IDs" (overclaim nuance) | "(111 unique ids)" | — | — |
| Validator errors/warnings | 0/0 | 0/0 | 0/0 | — | — | — |
| Tracks order | DSA, LLD, HLD, AI, Frontend | pinned | five tracks listed in order | listed | listed | runtime filters/footer order match |

All numeric UI strings (Library stats, filter counts, group counts, AI subheads, header pills, strip counts, TOC counts, footer counts, track lesson/minute sums) are **computed from content**, and all matched actuals at runtime on all 20 pages. The only numeric text risks are the hardcoded word "five" in prose copy (§11).

### 10.2 Discrepancies found (none require product-content changes)

| # | Where | Claim | Reality | Suggested fix / owner |
| --- | --- | --- | --- | --- |
| D1 | `docs/content-model.md:30` | `cards` "3–5 recall cards" | 16/19 lessons have **6**; validator permits `3–6` (`validate-content.mjs:578–580`); total 111 = 16×6 + 3×5 | Change docs to **3–6** (or 5–6 for current content); keep validator at 3–6. Owner: docs. |
| D2 | `docs/content-model.md:120` vs `:24` | Ground rule "read in 5–8 minutes"; schema "6–12" | Actual 8–12; README says reading time without range; `content-model:24` 6–12 matches actual envelope | Align the two lines (e.g. "should read in 8–12 minutes" or "aim for 8–10; 6–12 allowed"). Owner: docs/content. |
| D3 | `README.md:141`; `docs/content-model.md:157` | "validator checks all 111 unique question IDs" / "one shared id space (111 unique ids)" | Validator enforces uniqueness and per-lesson 2 questions; it does **not** pin 19/38/111 (prints only) | Either add expected-count assertions (G8) or reword to "enforces a single unique id space for authored + extracted questions (111 today)". Owner: qa/validator or docs. |
| D4 | `docs/content-model.md:115` | "`source` … not rendered in the reader" | `source` is a **fallback** group heading (`reference.ts:149–150`); invisible only because all 73 have `section`. `collection` likewise fallback #3 (runtime-derived, raw absent) | Say "`source` is kept for provenance and used only as a fallback heading when `section` is absent; currently never displayed". Owner: docs. |
| D5 | `docs/content-model.md:113,115`; `README.md:221` | Mention `difficultyLabel`/`minutesLabel` as extras; don't state precedence | Reader prefers `difficultyLabel` over `difficulty` (14 qs) and `minutesLabel` over `minutes` (73 qs); base values are the fallbacks used elsewhere | Document precedence explicitly (one sentence in `content-model:115` + README:221). Owner: docs. |
| D6 | `docs/content-model.md:139–140`; `README.md:81,155` | "Retired topic ids and notes no longer resolve" / "fall back to Today" | They render Today while the hash stays in the URL (`router.ts:25–28` returns Today; nothing rewrites the hash); `/reference/<retired>` renders not-found | Add "the hash is left in place and Today renders" to README/content-model. Owner: docs. |
| D7 | `README.md:208–213`; `docs/redesign-ideas.md:140` | README verification bullets + report links + docs-tree entry | TODO comment still present; reports not linked; `docs/reference-library-content-audit.md` not in the README docs tree yet | Lead/docs: after QA reports land, add verification bullets, link `docs/reference-library-qa.md`, `docs/reference-library-visual-qa.md`, this audit; drop TODO; add audit to docs tree. Owner: lead/docs. |
| D8 | `docs/content-model.md:141` | "Search, discipline filters and per-category counts sit on top" | Verified (AI filter check; counts) | No change. |
| D9 | `content-model.md:138` / README:79 | Bank renders "prompt/title, tags, difficulty, minutes, model answer, deeper notes, follow-up twists and red flags" | True conditionally: 3 design prompts have no follow-ups/red flags; reference shows "where they exist" (BankStrip copy says so) | Optional one-word "where present"; current wording in BankStrip is accurate. Owner: docs (P3). |

### 10.3 Other README claims spot-checked

- `README:58` "111 cards", "up to 8 due cards" → 111 cards actual; `RECALL_SESSION_LIMIT = 8` (`RecallPage.tsx:58`) ✓.
- `README:64` / `redesign:56` mock rounds `3 Qs · 12 min`, `5 · 30`, `6 · 45` → `MOCK_MODES` `progress.tsx:526–529`: 3/12, 5/30, 6/45 ✓.
- `README:80` / `content-model:139` TOC sticky above 1240px, collapses below → `reference.css:430,1430` `@media (max-width: 1240px)`; `874?` layout; smoke2 verified at 1440/390. (At exactly 1240px it collapses; "below 1240" is a one-pixel wording nit, not a defect.)
- `README:48` "4–5 concise sections" → actual 4–5 ✓; `README:51` "two retrieval checks" → 38 = 2×19 ✓.
- `README:77–79` reference description → all verified runtime (headers/strips/TOC/checks/cards/authored/bank/links).
- `README:138–141` content-at-a-glance → all numbers match; only the 111-uniqueness nuance above.
- `README:204` validation summary → exact match to validator output.
- `docs/redesign-ideas.md:43–44` "111 across 19 lessons", "capped at 8" ✓; `:70,98` 20/18/2/48/25/19 ✓; `:138,141` validator/relatedReading ✓; `:25` "three to five tight ideas" — sections are 4–5; "three to five" is an allowed range but could be tightened to 4–5 (P3).
- `docs/content-model.md:191` "48 extracted bank questions (45 Q&A + 3 design prompts)" → 45 Q + 3 prompts = 48 ✓ (ids `q1…q45`, `prompt-1…3`).
- `docs/content-model.md:9,135–141,161–203` → all verified: 20 topics, 18/2, arrays 2 lessons, fixed lesson map matches 19/19, per-discipline table matches, AI 4 sections, HLD flat, mixing supported, bank-backed AI only.
- `docs/qa-report.md:24` "38 lesson-linked prompts, 73 bank questions" → matches actuals; historical document otherwise.

---

## 11. Hardcoded / drift-prone copy

| Location | Copy | Current actual | Risk / recommendation |
| --- | --- | --- | --- |
| `PracticePage.tsx:154` | "`{authoredCount}` lesson-linked prompts across all **five** tracks" | 5 tracks; 38 prompts | `authoredCount` is computed; "five" is hardcoded. If a 6th track is added, copy drifts. Use `{TRACKS.length}` (import) or "across all tracks". P3 |
| `LearnPage.tsx:27` | "**Five** tracks turn the studio's lessons into a sequence…" | 5 tracks | Same; derive or keep if tracks stay pinned (add a tracks-count pin to validator if copy must stay literal). P3 |
| `LibraryPage.tsx:295` | "Browse the **five** learning tracks" | 5 tracks | Same. P3 |
| `ReferencePage.tsx:676` | "across the {TOPIC_GROUPS.length} disciplines" | 5 | Dynamic ✓ |
| `LibraryPage.tsx:173–187` | stats | 20/19/73/5 | Dynamic ✓ |
| `LibraryPage.tsx:105–109` filters, group counts, badges | all counts | dynamic | Dynamic ✓ |
| `ReferencePage.tsx:147–149, 171–197, 229, 270, 631` | header/strip/TOC/bank counts | dynamic from resolved data | Dynamic ✓ |
| `ReferencePage.tsx:716` footer track lessons/minutes | dynamic (`track.minutes` = sum lesson minutes, `content.ts:107`) | dynamic | Dynamic ✓ |
| `README`/`docs` "five disciplines", "five tracks", "20 topics", "48/25" | prose | 5/20/48/25 | Docs; expected to be updated with content growth (documented in content-model "Adding content later"); must update pinned validator constants too. Not UI drift. |
| `reference.ts:102–108` `CATEGORY_TONE` map | duplicate of track tones (`content.ts` uses track tone first, category tone fallback) | Track tones match category mapping for all 5 categories | Hardcoded fallback only; no current drift. If a track's tone changes, bank-only topics (no lesson tone) still use category tone (`CATEGORY_TONE`); currently `AI` = `violet`, matches `ai` track tone; verify if track tones ever change. P3 note |
| `reference.ts:124,133,142` fallback literals `'Core'`, `''`, `'Timed answer'` | fallback copy | unreachable today | Fine; see G7 |
| `reference.ts:153` `'Interview bank'` | fallback | unreachable today | Fine; see G5/D4 |
| `ReferencePage.tsx:43` `pad2` | `01…` for ≤99 | max 48 | Fine; if >99, `pad2` yields 3 digits without breaking |
| `ReferencePage.tsx:310` `String.fromCharCode(65 + optionIndex)` | A–E | 4 options (validator 3–5) | Fine |
| `VisualBlock.tsx:5–20` `LANGUAGE_LABEL` | language display names | python/js only today | Unknown language displays raw token (fallback); fine |
| `ReferencePage.tsx:50–63` `TOPIC_GROUPS` | groups by category in `TOPIC_META` order | all 5 categories have topics | If a category has 0 topics it disappears from footer; `TOPIC_GROUPS.length` would be <5 while Library footer says "five learning tracks" (hardcoded). Tied to tracks count. P3 |
| `metadata.json` | `majorCapabilities: ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]` | not used by the app | Stale scaffold metadata; P3 cleanup. |
| `ReferencePage.tsx` structural labels ("The interview lens", "Retrieval checks", "Recall cards", "Interview questions", "Guided lessons", "Question bank", "Bank section", "Check", "Card", "Question") | share same wording as TOC (`reference.ts:191–227`) and docs | consistent | Duplicated literals across page and TOC; could drift if renamed. Low risk; P3 (consider a shared label constant if renaming). |

---

## 12. Prioritized fixes & owner suggestions

### P0 — none
No content loss, corruption, or dead rendered link.

### P1 — none
No fidelity/contradiction defect requiring pre-hand-off content change. `relatedReading` retired targets are **unrendered by design**; `.md` rendered links = 0; all content mapped exactly once.

### P2 (should fix before hand-off if time; non-blocking for content correctness)

| # | Item | Suggested owner |
| --- | --- | --- |
| P2-1 | Docs card range: `content-model.md:30` "3–5" → **3–6** (16 lessons have 6; validator allows 3–6) | docs |
| P2-2 | Docs reading time: `content-model.md:120` "5–8 minutes" vs schema 6–12 / actual 8–12 — align | docs |
| P2-3 | Count pinning vs docs: add `EXPECTED_LESSONS=19`, `EXPECTED_AUTHORED_QUESTIONS=38`, `EXPECTED_CARDS=111`, `EXPECTED_UNIQUE_QUESTION_IDS=111` (or reword README:141/content-model:157) | validator/qa or docs |
| P2-4 | Validator `path:` false positive on titles containing `"path:"` (use parsed keys only) | validator |
| P2-5 | Validator mutation gap: `TOPIC_META.length = 0` / `.fill` / `Object.assign` (extend regex or freeze) | validator |
| P2-6 | Validator allow-list keys (typos silently drop content: `promse`, `relatdReading` probes) | validator |
| P2-7 | Duplicate title+prompt rendering for Question 45–48 (`title === prompt` on `ai-bank-q42…q45`): skip the display title when identical to prompt in `BankBlock` (`ReferencePage.tsx:643–647`), or give extractor/title a distinct heading. Source headings are quoted prompts, so optionally accept as source-faithful; at minimum record decision. | frontend (renderer) or content/extractor |
| P2-8 | Document precedence + fallbacks: `difficultyLabel` > `difficulty`, `minutesLabel` > `minutes`; `source`/`collection` are heading fallbacks; `relatedReading` unrendered; `hints` unrendered in reference but rendered in Answer/Mock | docs |
| P2-9 | README hand-off placeholder: TODO(lead) comment, report links, docs tree entry for this audit; `redesign-ideas.md:140` "being finalized" | lead/docs |

### P3 (polish / hardening; can be follow-ups)

| # | Item | Owner |
| --- | --- | --- |
| P3-1 | Add validator assertions for bank section contiguity/order (G5), label/base consistency (G6), difficulty/minutes presence (G7) | validator |
| P3-2 | Document validator coupling (`TOPIC_META` flat literal/no braces; exact `export const TOPICS: Topic[] = TOPIC_META;`; `CATEGORY_ORDER`/`CATEGORY_SECTION_ORDER`; `EXPECTED_*`; regex/brace parsers) in `content-model.md` and/or validator header | docs/validator |
| P3-3 | `sliding-window` check2: clarify `k ≥ 2` (or option C/explanation wording); option C is also correct for `k = 1`. Pre-existing lesson wording; answer index is right for the normal case | content author |
| P3-4 | Hardcoded "five tracks" in `PracticePage.tsx:154`, `LearnPage.tsx:27`, `LibraryPage.tsx:295`: derive from `TRACKS.length` or add a tracks-count pin | frontend |
| P3-5 | Document `badge` (only `arrays: complete`), `skeleton` numbered-vs-plain tolerance, authored `Question 01/02` per-lesson vs bank global `Question 01–48` / bank section `01–14`, and bank `tags` 2–5 (authored 3) | docs |
| P3-6 | Clarify retired raw hash behaviour: hash stays, Today renders; only `#/reference/<retired>` shows not-found | docs |
| P3-7 | Optional: `.md` guard on plain-text tags/labels (G9); `relatedReading` markdown-link shape assertion (G10); `CATEGORY_SECTION_ORDER` exact AI names (G14) | validator |
| P3-8 | `metadata.json` stale `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` capability; remove if unused | lead |
| P3-9 | Literal `*` in prose: currently safe (formula plain text / code spans); authoring note to prefer `×` or code spans for multiplication so paired `*` never italicises under `RichText` | docs/content |
| P3-10 | TOC/label literals duplicated between `reference.ts` and `ReferencePage.tsx`; low-risk shared constants if labels are ever renamed | frontend |

---

## 13. Limitations & hand-off notes

- Runtime fidelity was verified on the frozen served build at desktop 1440×1000. Mobile layout/overflow/a11y/keyboard/TOC-jump/mock/answer flows are `qa-functional`'s scope; the only duplicate checks I ran were one `h1` per page, content text, counts, anchors and `.md` absence.
- My content audit expected-text derivation mirrors `reference.ts`'s label rules (difficulty/minutes/section precedence) and `marked@18` rendering; it is independent of the React code but uses the same markdown library version. Manual source↔render checks (emphasis, all 38 check answers, formula/code literals) cover the semantic cases a text comparator cannot.
- The one content-vs-notes judgement call is `sliding-window`'s monotonic-deque addition for negatives (accurate refinement over the old note); no other divergence found in the 7 sampled lessons. The retired archive is not the product source of truth; lessons are.
- Temp artifacts used: `.qa-tools/qa-content/` (`analyze`, `fields`, `scan`/`scan2`, `emphasis`, `bank-format`, `dump-lesson`, `checks`, `runtime-audit`, `runtime-links`, `probe*`, `validator-mutations`, `repro`, `validator-probe` outputs) — **removed** after writing this report. `docs/screenshots/`, `dist/`, `scripts/`, `src/` and `.qa-tools/` outside `qa-content` were not modified by this audit.
- Evidence hashes: current bank JSON `sha256 3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30`; `HEAD` bank `1ce07386375456b5ee7574da6cf51fe6f2ee66635d12c4e94fe7370c80b3aa25` (diff = 1 cleaned prose link); `reference.ts` `5c157117…`; `ReferencePage.tsx` `eea72784…`; temp extractor output == current bank hash; runtime audit `0 errors`, `20/20 pages × 0 problems`; validator `0 errors / 0 warnings`.

---

## Appendix A — Runtime verification summary (all 20 pages)

| Page | Lessons | Sections | Checks | Cards | Authored | Bank | Bank sections | TOC | Field checks | Problems |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `arrays` | 2 | 8 | 4 | 12 | 4 | 0 | 0 | 20 | all | 0 |
| `binary-search` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `dynamic-programming` | 1 | 5 | 2 | 6 | 2 | 0 | 0 | 12 | all | 0 |
| `solid-principles` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `oop` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `lld-rate-limiter` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `hld-process` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `hld-caching` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `hld-cap` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `hld-messaging` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `ai-rag` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `ai-evaluation` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `ai-agents-workflows` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `ai-inference-life-of-a-call` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `ai-inference-kv-cache` | 1 | 4 | 2 | 6 | 2 | 0 | 0 | 11 | all | 0 |
| `ai-interview-questions` | 0 | 0 | 0 | 0 | 0 | 48 | 14 | 16 | all | 0 |
| `ai-production-questions` | 0 | 0 | 0 | 0 | 0 | 25 | 5 | 7 | all | 0 |
| `autocomplete` | 1 | 4 | 2 | 5 | 2 | 0 | 0 | 11 | all | 0 |
| `newsfeed` | 1 | 4 | 2 | 5 | 2 | 0 | 0 | 11 | all | 0 |
| `google-docs` | 1 | 4 | 2 | 5 | 2 | 0 | 0 | 11 | all | 0 |
| **Total** | **19** | **77** | **38** | **111** | **38** | **73** | **19** | — | — | **0** |

Runtime facts: exactly one `h1` per page (20); `mdAnchors: 0`, `mdMentions: 0`, `proseLeaks: []` (only literal `*` in two plain-text formula expressions, expected); console errors 0, page errors 0, non-font failed requests 0; TOC desktop/mobile counts equal and labels/kinds/levels exact; header/strips/footer/pills exact; anchors all valid (732); library stats 20/19/73/5, filters 20/3/3/4/7/3, 20 items, 18 study + 20 reference, 2 bank badges (48/25), AI 4 subgroups 2/1/2/2, HLD flat; 20/20 kept legacy hashes; 9/9 retired hashes → Today (hash unchanged); 4/4 `#/reference/<retired|unknown>` → not-found; `#/reference/arrays/` → Arrays; `#/reference/` → Library.

---

## Resolution addendum (post-QA)

**Re-audit time:** 2026-12-21 ≈20:08 UTC (≈20:05–20:11). **Scope:** verify the post-QA fix round on the rebuilt, frozen preview at `http://127.0.0.1:4173` (served assets `assets/index-CwlDgcwa.js` + `assets/index-wgpIu4qg.css`; `dist/index.html` built 20:03:00) and re-run the validator/probe expectations. **No rebuild/restart, no product/docs-other edits; only this report changed.** Temp artifacts used for this round (`post-qa-runtime`, `post-qa-probes`, `extra-probes`, `g5`, `validator-probe`) were under `.qa-tools/qa-content/` and removed again.

**Post-QA edit timeline observed by mtime:** `ReferencePage.tsx` 19:52:51 (P2-7 title dedupe), `scripts/validate-content.mjs` 19:57:57 (P2-3/4/5/6), `Shell.tsx` / `LibraryPage.tsx` / `studio.css` 20:00:32 (other post-QA round edits), `reference.css` 20:02:46 (visual QA contrast), `dist/` 20:03:00. `reference.ts`, `topics.ts`, `tracks/*.json`, `questions.generated.json` unchanged; extractor not re-run this round (bank still byte-identical to the recorded SHA-256 — see §2.2).

### Status of the P2 items from §12

| Item | Status | Evidence |
| --- | --- | --- |
| P2-1 cards range (docs "3–5" vs 6) | **Docs owner; fix observed mid-pass (20:09:27); see final docs** | Docs were pre-pass at 20:07:50; by 20:09:27 `docs/content-model.md:30` read "3–6 recall cards (current lessons: 5–6)" and the invariants list 3–6 cards (`:169`). Verified in the current text, but the docs pass was still in progress — not verified in final files. |
| P2-2 reading-time range (docs 5–8 vs 8–12) | **Docs owner; fix observed mid-pass (20:09:27); see final docs** | `docs/content-model.md:120` now reads "should read in 8–12 minutes (the schema accepts 6–12)". Verified in the current text; docs pass still in progress. |
| P2-3 pin 19/38/111/111 unique | **FIXED (validator)** | New constants `EXPECTED_LESSONS=19`, `EXPECTED_AUTHORED_QUESTIONS=38`, `EXPECTED_BANK_QUESTIONS=73`, `EXPECTED_CARDS=111`, `EXPECTED_UNIQUE_QUESTION_IDS=111` (`validate-content.mjs:41–45`); assertions at `:897–916`. Probes: drop one card → `expected 111 recall cards, found 110`; duplicate question id → `expected 111 unique question ids …, found 110` (+ duplicate id); add 1 production question → `73→74`, `111→112`, `25→26`. `npm run validate:content` still prints the unchanged summary, exit 0. README:141/content-model:157 claims now hold; docs wording is now accurate (no overclaim). |
| P2-4 `path:`-in-title false positive | **FIXED (validator)** | `hasPath` now derived from parsed keys only (`Object.prototype.hasOwnProperty.call(fields,'path')`, `validate-content.mjs:325–327`; code-only static guard comment `:143–151`). Probe: topic title `'Caching: the path: a field guide'` → **passes** (previously failed). Legacy `path: 'arrays.md'` still **caught** with its own message. |
| P2-5 `TOPIC_META` mutation guard | **FIXED (validator)** | Pattern list `validate-content.mjs:423–465`: mutating methods (incl. `.fill`, `.copyWithin`), `.length =`/element/property assignments incl. compound ops, increments, `Object.assign`/`defineProperty`, `Reflect.set/deleteProperty/defineProperty`, `delete`. Probes 6/6 caught: `TOPIC_META.length = 0`, `.fill(...)`, `.push(...)`, `Object.assign(TOPIC_META[0], …)`, `delete TOPIC_META[0]`, `Reflect.set(TOPIC_META, 0, …)` — each with its labeled message. Best-effort static guard (validator comment `:423–426`); exact-export check still pins `TOPICS`. |
| P2-6 unknown/typo keys silently ignored | **FIXED (validator)** | Exact key allow-lists (`validate-content.mjs:49–94`): `TOPIC_KEYS`, `LESSON_KEYS`, `SECTION_KEYS`, per-kind `VISUAL_KEYS`, `STEP_ITEM_KEYS`, `COMPARE_SIDE_KEYS`, `FORMULA_LEGEND_KEYS`, `CALLOUT_KEYS`, `LENS_KEYS`, `CHECK_KEYS`, `CARD_KEYS`, `AUTHORED_QUESTION_KEYS`, `BANK_QUESTION_KEYS` (authored shared keys + `sourceTopicId`/`section`/`relatedReading`; runtime-only fields such as `origin`/`collection`/`trackId` must not appear in JSON). Baseline passes (all current keys allowed). Probes caught 8/8: lesson `promse`, bank `relatdReading`, topic `foo`, section `bullet`, authored `promp`, lens `questionID`, chain visual `step`, bank `sourceTopicID` — each with `unexpected key … (allowed: …)`. |
| P2-7 duplicate `title===prompt` on Question 45–48 | **FIXED (ReferencePage)** | Runtime-verified on rebuilt preview — see below. |
| P2-8 document precedence (`difficultyLabel`/`minutesLabel`) + `source`/`collection` fallback | **Docs owner; fix observed mid-pass (20:09:27); see final docs** | `docs/content-model.md` now has a **Reading precedence and fallbacks** section (`:143–151`) covering difficulty `difficultyLabel → difficulty → Core`, minutes `minutesLabel → N min / N min answer → hidden / Timed answer`, group heading `section → source → collection → "Interview bank"` (with `collection` runtime-only), and title-shown-when-different; `:115` and `:149` describe `relatedReading`/`source`/`hints` correctly. README:221 not re-checked for the same nuance. `collection` is now also excluded from `BANK_QUESTION_KEYS` (raw JSON cannot carry it), so the runtime-set `collection` branch is definitively a runtime-only fallback. Docs pass still in progress. |
| P2-9 README TODO / report links / docs-tree entry | **Docs owner / lead; partially landed (20:10:04); see final docs** | README docs tree now lists `reference-library-qa.md`, `reference-library-visual-qa.md`, `reference-library-content-audit.md` (`README.md:130–132`); the `TODO(lead)` placeholder was still present at 20:10:14 and `docs/redesign-ideas.md` was unchanged (19:16:38) — docs pass still in progress; not verified in final files. |

**Docs pass observed mid-flight (20:08–20:10 UTC).** While this addendum was being written, the docs agent was actively updating `docs/qa-report.md` (20:08:02, historical banner added), `docs/content-model.md` (20:09:27: cards 3–6, reading time 8–12, precedence/fallbacks section, validator coupling, allow-lists, pinned counts, title-dedupe wording) and `README.md` (20:10:04: docs tree lists the three QA reports; verification TODO still present at 20:10:14); `docs/redesign-ideas.md` was still at 19:16:38. I verified the text above in the live files at those times, but **the docs pass is owned by docs/lead and should be checked in its final form** — items P2-1/2/3/8/9 are therefore marked as observed-in-progress rather than final-verified.

### P2-7 runtime verification on the rebuilt preview

Code: `ReferencePage.tsx:635–641` computes `const showTitle = title.length > 0 && title !== prompt` (trimmed); `.reference-question-title` is rendered only when `showTitle` (`:650–654`); `.reference-question-prompt` always renders the prompt (`:655–657`). `BankBlock` only.

Runtime (desktop 1440×1000, rebuilt build; all 20 reference pages + Library + not-found + mobile 390×844 for `ai-interview-questions`, `ai-production-questions`, `arrays`):

| Check | Result |
| --- | --- |
| `#/reference/ai-interview-questions` `.reference-question--bank` / `.reference-question` | **48** |
| `.reference-question-title` | **44** — exactly the 44 core-bank questions whose `title.trim() !== prompt.trim()`; every one equals its source title and renders before the prompt |
| `.reference-question-prompt` | **48** — every one equals its source prompt (normalised) |
| `ai-bank-q42…q45` (Question **45–48**) | **No title element**; prompt equals source prompt; the title text (identical to prompt) is preserved as the prompt; article text contains that sentence **exactly once** (pre-fix it printed twice: display title + prompt) |
| `Question NN` numbering | `Question 01…48` unchanged (global, source order); sections/count chips/TOC 16 unchanged |
| `#/reference/ai-production-questions` | **25** questions, **25** titles, **25** prompts — all 25 titles kept (none are equal to prompts); numbering 01–25 unchanged; TOC 7 unchanged |
| Other 18 reference pages | title/prompt counts 0/0 (no bank block); lesson counts, section counts, checks, cards, authored, bank, bank sections, TOC all match the pre-fix recorded matrix (20/20 pages), exactly one `h1` per page, `.md` anchors/text 0 |
| Console/page/request errors | **0** across all 20 reference pages + Library + not-found + mobile |
| Overflow | `scrollWidth == innerWidth` at 1440 on all 20 pages + Library; mobile 390: `ai-interview-questions` 390/390, `ai-production-questions` 390/390, `arrays` 390/390; no overflow |
| Library / not-found | Library 20 items, stats `20 / 19 / 73 / 5`, no overflow/errors; `#/reference/nonexistent` still renders ReferenceNotFound h1 `That reference entry isn't on the shelf.` |
| De-dupe scope | Only `ai-bank-q42…q45` lost a title element; no other title, prompt, lesson, section, check, card, authored or bank content field changed. **This is the only reference-rendering delta vs the §4 matrix.** |

**Re-audit scope note:** the full ~1,000-assertion field-text matrix in §4 was executed on the pre-fix build. On the rebuilt build I re-ran the structural/count/TOC/title/prompt/h1/console/overflow checks above across all 20 pages (plus Library, not-found and mobile 390 for three pages) and inspected the `BankBlock` change; I did not re-execute the entire text-matrix, so the claim that the title dedupe is the sole content-rendering delta rests on (a) the `ReferencePage` change being confined to `showTitle`, (b) unchanged `reference.ts`/content JSON, and (c) the rebuilt runtime matching every pre-fix count/TOC/structure check. No page/console/overflow regressions were observed.

### Validator re-run (P2-3/4/5/6)

`npm run validate:content` (exit 0) — summary unchanged:

```
Track validation: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards
Extracted bank: 73 questions
Reference topics: 20 (18 lesson-backed, 2 bank-backed)

Content is valid.
```

Baseline current content **passes** with all new allow-lists/counts/mutation checks in place; new probe copy re-run (23 cases in temp; no product edits):

| Probe | Expected | Result |
| --- | --- | --- |
| Baseline content | pass | **pass** |
| Topic title `'Caching: the path: a field guide'` (P2-4) | pass | **pass** |
| Legacy `path: 'arrays.md'` on a topic | fail | **caught** (own legacy-path message) |
| `TOPIC_META.length = 0`; `.fill(...)`; `.push(...)`; `Object.assign(TOPIC_META[0], …)`; `delete TOPIC_META[0]`; `Reflect.set(TOPIC_META, 0, …)` (P2-5) | fail | **6/6 caught**, labeled messages |
| Unknown keys: topic `foo`, lesson `promse`, section `bullet`, authored `promp`, lens `questionID`, chain visual `step`, bank `relatdReading`, bank `sourceTopicID` (P2-6) | fail | **8/8 caught** (`unexpected key …`) |
| Drop one card: 111 → 110 (P2-3) | fail | **caught** `expected 111 recall cards, found 110` |
| Duplicate question id: unique 111 → 110 (P2-3) | fail | **caught** duplicate id + `expected 111 unique question ids …, found 110` |
| Add 1 production question: 73 → 74, 111 → 112 (P2-3) | fail | **caught** (73→74, 111→112, pinned 25→26) |

### Residual gaps after the fix round (unchanged from §9.2 unless noted; none are P0/P1/P2 content defects)

| Gap | Status on hardened validator |
| --- | --- |
| **G4** `}` inside a `TOPIC_META` string still breaks the flat `{([^{}]*)}` entry scan | **Still open** (probe: title `'Caching {v2}'` → `TOPIC_META entry 8: missing id` → cascading `unknown topicId`/count errors). Caught (fails closed) but confusing; document the no-braces coupling or replace the entry scanner (P3). |
| **G5** interleaved bank sections | **Still open** — corrected probe (swap `ai-bank-q1` ↔ `ai-bank-q17`, unique ids intact) **passes** validation (`exit 0`). Renderer still pulls later same-titled sections under the first-seen heading; suggested contiguity assertion remains a P3 follow-up. |
| **G6** `difficultyLabel` inconsistent with `difficulty` | **Still open** (probe: `difficultyLabel: 'Core/Senior'` + `difficulty: 'Staff'` → passes); current 14/14 data still consistent. |
| **G7** bank q missing both `difficulty`/`difficultyLabel`, or both `minutes`/`minutesLabel` | **Still open** (both probes pass; reference silently shows `Core` / drops the minutes pill); current 73/73 data has both. |
| **G9/G10/G12/G14** plain-text `.md` fields, `relatedReading` markdown-shape, `badge` values, exact AI section list | Not part of this fix round; no new checks observed. Remain P3 suggestions. |
| **G11** tag/hint count ranges, check answer variation | Unchanged (P3 docs/optional). |

### Visual QA P1 contrast fix and other post-QA edits (noticed, not audited visually)

- `reference.css:1064` now sets `--tone-dot: #fffaf0` (comment `:1057` explains tone accents read `var(--tone-dot, …)`); source + served CSS (`index-wgpIu4qg.css`) both contain `#fffaf0`. This is the visual-QA contrast fix; **visual contrast itself is `qa-visual`'s verification** — I only confirmed the token is present in source and the served CSS, and that reference pages have no new overflow/errors.
- Other post-QA edits observed: `Shell.tsx`, `LibraryPage.tsx`, `studio.css` (20:00:32). On the rebuilt build, Library (20 items, stats 20/19/73/5, no errors/overflow), the not-found route and all 20 reference pages' content counts/TOC/title-prompt structure behaved as before; I did not perform a visual/functional diff of Shell/Library styling or interactions (out of this addendum's content-fidelity scope; covered by `qa-functional`/`qa-visual`).

### Addendum verdict

- **P0: none. P1: none.** Content remains complete/faithful; P2-7 is **resolved and runtime-verified**; P2-3/4/5/6 are **resolved in the validator and probe-verified**; P2-1/2/8/9 are **docs-owner; see final docs** — the docs pass was observed mid-flight (content-model/README/qa-report fixes landed 20:08–20:10; README `TODO(lead)` still present and `redesign-ideas.md` unchanged at 20:10:14), so they are not final-verified here.
- Residual items are the already-recorded P3 hardening/doc suggestions (G4/G5/G6/G7/G9/G10/G11/G12/G14), the docs pass, and the hardcoded "five tracks" copy; no content-fidelity blocker.
- Evidence hashes unchanged: bank JSON `3a3f4b12…`; `reference.ts` `5c157117…`; `ReferencePage.tsx` edited (19:52:51); validator `scripts/validate-content.mjs` (19:57:57); served assets `index-CwlDgcwa.js` / `index-wgpIu4qg.css`.
