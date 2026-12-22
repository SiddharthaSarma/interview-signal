# Reference library — functional QA report

> **Round 1 — superseded by hybrid restore (all 91 notes restored; see Round-2 hybrid reports).** This report covers the structured-only intermediate state (20 topics, markdown archive/reader removed); it is historical. Round 2 is complete: [functional QA](reference-library-hybrid-qa.md) (PASS, no P0/P1; P2×2 both resolved on the final rebuild — Post-QA fix addendum), [visual/a11y QA](reference-library-hybrid-visual-qa.md) (PASS after fixes — see Addendum A) and [content-fidelity audit](reference-library-hybrid-content-audit.md) (PASS, no P0/P1).

**Date / time:** 2026-12-21 19:18–19:48 UTC (2026-12-22 00:48–01:18 IST)
**Tester:** `qa-functional` (independent QA; no product source, config, tests or content edited)
**Target:** Signal interview studio at `/root/projects/dsa`, frozen production build served from `dist/` at <http://127.0.0.1:4173> (and `4174`)
**Scope:** reference library (`#/library`), all 20 reference routes (`#/reference/<id>`), legacy/raw hashes, not-found states, all routes/links that lead into or out of the reference reader, learning pages' load health, content invariants, extractor reproducibility, build/lint/validate, retired-reader artifacts. Not a visual/aesthetic review; not a re-test of recall/mock scoring flows.

---

## 1. Verdict

**PASS — no P0, P1 or P2 defects found in the verified scope.**

All planned verification passed with zero unexpected failures. Final automated runs (all against the frozen `dist/` build):

| Suite | Assertions / rows | Failures |
| --- | ---: | ---: |
| Content invariants (independent, raw files) | 38 | 0 |
| Reference routes: structure + source-fidelity vs `src/content/**` (20 routes @ 1440×1000) | 8,184 comparisons | 0 |
| Library behaviour (counts, filters, search, empty state, actions) | 141 | 0 |
| Routes / links / legacy hashes / not-found / palette / page loads | 240 | 0 |
| Behaviour (TOC jump + sticky, mobile `<details>` TOC, skip link, long answer, q10 fix, omitted fields, obsolete artifacts) | 60 | 0 |
| Viewport sweep 1440/1024/390/360 × (20 reference + library + 2 not-found) | 92 route-rows | 0 |
| Day/night toggle, persistence, night overflow (1440 & 390 × 3 pages) | 6 theme-rows | 0 |

**Defect list: none.** Non-blocking observations and coverage gaps are listed in §5 and §6. Old QA findings on the Markdown archive (Mermaid failure, reader slab, table-scroll affordance) are **obsolete** and are dispositioned in §7.

Deliverable: this report. Temporary harness scripts/artifacts were kept under `.qa-tools/qa-functional/` and removed after the run; the shared `.qa-tools/` tooling (browser setup, lead's smoke scripts) was left intact. `dist/` was never rebuilt or rewritten (asset mtimes unchanged at 19:16:38); the independent build went to a scratch directory (removed after inspection). No source, config, test or content file was modified; `src/content/questions.generated.json` ends byte-identical to its pre-QA state.

---

## 2. Environment and method

- **Host:** Linux sandbox, Node v22.22.1, npm; repo `/root/projects/dsa`.
- **Build served for QA:** frozen production `dist/` (Vite 8.4.5 output, 5 assets) on `http://127.0.0.1:4173`; `4174` also returned 200. Preview was not restarted or rebuilt.
- **Independent build:** `npx vite build --outDir .qa-tools/dist-functional-check` (leaves `dist/` untouched), then `diff -r dist .qa-tools/dist-functional-check` and per-asset SHA-256.
- **Browser:** headless Chromium 158.0.1 via `@sparticuz/chromium` + `playwright-core` 1.66.1 from `.qa-tools/` (per `.qa-tools/QA-SETUP.md`), with `LD_LIBRARY_PATH=/root/projects/dsa/.qa-tools/libs/usr/lib/x86_64-linux-gnu`.
- **Viewports:** 1440×1000, 1024×900, 390×844, 360×780 (device scale factor 1), fresh browser context per viewport.
- **Capture:** `console` error/warning, `pageerror`, `requestfailed`, and every HTTP response status; failed/bad/content requests were required to be empty on every route and flow.
- **Fidelity method:** for each of the 20 topics the harness independently parsed `src/data/topics.ts`, `src/content/tracks.json`, `src/content/tracks/*.json` and `src/content/questions.generated.json`, built the expected document (lesson order, sections, visual kinds/data, callouts, lens, checks + correct index, cards, authored questions, bank sections/order/question numbers) and compared it against DOM text extracted from the rendered page (normalised for inline markdown, whitespace, list markers, decorative quote glyphs). This is a full source→DOM comparison for every rendered field, not a spot-check.
- **Interactive flows:** Playwright click/keyboard events for TOC jumps, mobile TOC, skip link, library filters/search, palette typing/arrows/Enter/Escape, action links, and day/night toggles; assertions via DOM, computed style, bounding rects, `scrollWidth`, and `localStorage`.
- **Harness-only corrections:** during development, a handful of assertions were corrected because they encoded wrong test assumptions rather than app defects (e.g. "Overview" scrolls to the reference header with its 104 px `scroll-margin-top` rather than to `scrollY=0`; smooth-scroll on the 48-question page needs ~1.5 s to settle; follow-up numbers are separate spans; model-answer `scrollWidth` includes a clipped decorative `::after` ring). All final suites above were re-run clean after those corrections; none was a product change or workaround.

---

## 3. Pass/fail table (task-7 verification list)

| # | Area | Result | Evidence summary |
| --- | --- | --- | --- |
| 1 | Build / lint / validate / `dist` audit | **PASS** | `npm run lint` (`tsc --noEmit`) exit 0; `npm run validate:content` exit 0 → `5 tracks, 19/19 lessons, 38 authored questions, 111 cards`, `Extracted bank: 73 questions`, `Reference topics: 20 (18 lesson-backed, 2 bank-backed)`, `Content is valid.`; independent build exit 0, 2,268 modules, output **identical** to frozen `dist/` (§4.1). Only 5 assets (no markdown/Mermaid/highlight/katex chunks; no such dependency or string remains). |
| 2 | Reference catalog & source fidelity — all 20 topics | **PASS** | 8,184 comparisons, 0 failures. Every route: `h1` = topic title, single `h1`; header counts/pills/sub-copy; all 19 lessons' sections (77), visuals (77: chain 14, compare 18, code 15, steps 16, formula 14), callouts (74: signal 28, trap 30, tip 16), lens blocks (19), static checks (38, exactly one marked correct option with matching letter/index + "Correct answer" + explanation), recall cards (111, front/back), authored questions (38) with `ModelAnswer` (answer, deeper 96, follow-ups 96, red flags 120); `arrays` renders **2 lessons** (8 sections/8 visuals/8 callouts/4 checks/12 cards/4 authored); bank topics render **48** and **25** questions grouped by section in source order with `ModelAnswer`; footer 20 topic links + current marker, 5 tracks, back/links; TOC entries/levels/targets/ids; raw checks clean (§4.2). |
| 3 | Library | **PASS** | 141 checks. 20 items; filters DSA 3 / LLD 3 / HLD 4 / AI 7 / Frontend 3; search `caching`→1, `bank`→2, `KV`→1, `RAG`→1, `eval`→1, `agent`→2, `zzzz`→0; all counts/titles/heads matched an independent mirror of the search semantics; no-match empty state + "Show all topics"; clear-search `×`; combined search+filter + "Clear filters"; HLD flat (no subgroup) / AI grouped (4 subgroups 2/1/2/2); 18 "Study lesson" + 20 "Open reference" links, bank items have no Study button; click-throughs; no stale copy; no overflow (§4.3). |
| 4 | Navigation / routes / links / palette | **PASS** | 240 checks. All 20 legacy raw hashes (`#arrays` … `#google-docs`) open the reference with matching `h1`; `#/reference/nonexistent` and `#/reference/hld-databases` render the not-found state (and nothing else), name the missing id, link back to `#/library` and `#/learn`, all three destinations verified; retired `#hld-databases` → Today; Library 20 unique reference targets all load; Learn callout → library; 5 tracks' 18 source links all load; all 19 lessons' go-deeper cards link to their topic and load; palette finds all 20 topics by title, bank queries surface both bank topics, Enter on 3 selected topics routes correctly and closes the palette; Ctrl+K/Escape/no-match work; all learning pages load with no console/network errors (§4.4). |
| 5 | Extractor reproducibility | **PASS** | SHA-256 of `src/content/questions.generated.json` **before and after** `npm run extract:questions`: `3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30` both times (byte-identical); exit 0; reads `scripts/sources/ai-interview-questions.md` (48 Qs, 14 sections) + `scripts/sources/ai-production-interview-questions.md` (25 Qs, 5 sections). `git diff --stat -- src/content/questions.generated.json`: `2 +-` — 1 insertion/1 deletion, the intentional content fix in `ai-bank-q10.deeper[2]` (dead `.md` link removed → "…in the Staff LLM Inference & Architecture guide."); verified rendered on `#/reference/ai-interview-questions` with no old target/raw markdown (§4.5). |
| 6 | Content invariants (independent) | **PASS** | 38/38 checks: exactly 20 topics, category counts 3/3/4/7/3, unique ids, no `path` field, no markdown loader; 5 tracks / 19 lessons; only `arrays` multi-lesson (`two-pointers`, `sliding-window`); 18 lesson-backed / 2 bank-only; all 19 `lesson.topicId` ∈ catalog and category-aligned; 73 bank questions (48/25), all `sourceTopicId` ∈ catalog; every topic backed; `content/` and `graphs/` absent, no `content/*.md` (88 deleted), sources present under `scripts/sources/`; no deleted components/themes/Mermaid/highlight/katex imports or strings in `src`/`scripts`/`index.html`/`package.json`/`vite.config.ts`; 30 source files' relative imports all resolve (§4.6). |
| 7 | Old reference findings (Mermaid / reader slab) | **PASS — obsolete** | No Mermaid runtime, dependency, chunk, DOM node, raw `language-mermaid` block, `flowchart`/`subgraph` text, or console warning on any of the 20 routes; no `.reader-*` / `.markdown-*` / slab elements; no tables in the reference article; prose blocks render on light surfaces in day mode; single visible `h1`. Details and the one benign raw-note trace in §7. |
| 8 | Console / network / viewports / day-night / overflow | **PASS** | 92 route-rows: 0 console errors/warnings, 0 `pageerror`, 0 failed requests, 0 HTTP ≥400, 0 `/content/` or `.md` requests (`257` requests per viewport, assets + Google Fonts); 0 horizontal overflow (`scrollWidth == innerWidth`, max = viewport width) and 0 out-of-viewport elements at 1440/1024/390/360; TOC chrome switches correctly at the 1240 px breakpoint; day/night toggle, persistence across reload, and night overflow verified at 1440 & 390 (§4.7). |
| 9 | Bank long-answer + intentionally omitted fields | **PASS** | `ai-production-q1` renders 7 paragraphs / 7 `<strong>` runs / 3 model blocks (deeper 1, follow-ups 3, red flags 5), 762 px tall with `scrollHeight == clientHeight`, no text horizontal overflow, no content outside the answer card; all 7 paragraphs match source. `relatedReading` and `hints` are confirmed absent from reference pages (no heading, no `.md` anchors/words, no hint strings/controls), matching documented intent (§5). |

---

## 4. Detailed evidence

### 4.1 Build, lint, validate, bundle

- `npm run lint` → `tsc --noEmit`, exit 0, no diagnostics.
- `npm run validate:content` → exit 0:
  `Track validation: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards` · `Extracted bank: 73 questions` · `Reference topics: 20 (18 lesson-backed, 2 bank-backed)` · `Content is valid.`
- `npx vite build --outDir .qa-tools/dist-functional-check` → exit 0 in 5.64 s (2,268 modules transformed). Output assets:

| Asset | Bytes | gzip |
| --- | ---: | ---: |
| `index-CejWfncL.css` | 322,969 | 53.65 kB |
| `index-D3O7NDTA.js` | 907,678 | 279.02 kB |
| `rolldown-runtime-Dl_DZoUm.js` | 590 | 0.35 kB |
| `vendor-lucide-CzVre2yh.js` | 19,239 | 7.29 kB |
| `vendor-react-DlIalw32.js` | 210,024 | 65.45 kB |

- `diff -r dist .qa-tools/dist-functional-check` → identical; per-asset SHA-256 equal for all five files (e.g. `index-D3O7NDTA.js` = `9063becf…`). `dist/` asset mtimes remain 19:16:38 — the preview was not rewritten.
- No markdown/legacy chunks: asset filenames contain no `arrays-*`, `*.md`, Mermaid, highlight or katex chunk; `grep -l -i 'mermaid|katex|highlight\.js|hljs'` over `dist/assets/*` finds nothing. `git diff -- package.json` removes `mermaid`, `katex`, `@types/katex`, `highlight.js`; `marked` remains (inline markdown in `RichText`/`RichBlocks` is still used) alongside `lucide-react`, `react`, `react-dom`.
- Retired archive: 88 `content/*.md` files deleted; `content/` and `graphs/` directories absent; raw AI bank notes moved to `scripts/sources/` (`ai-interview-questions.md` 196,201 B; `ai-production-interview-questions.md` 155,760 B).

### 4.2 Reference routes — content fidelity (20 routes @ 1440×1000, 8,184 comparisons, 0 failures)

Per-route rendered counts (all matched source and header/TOC expectations):

| Route group | Lessons | Sections | Visuals | Callouts | Checks | Cards | Authored Qs | Bank Qs | TOC entries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `arrays` | **2** | 8 | 8 | 8 | 4 | 12 | 4 | 0 | 20 |
| 16 single-lesson topics (4-section) | 1 | 4 | 4 | 4 or 3 | 2 | 6 (5 frontend) | 2 | 0 | 11 |
| `dynamic-programming` | 1 | 5 | 5 | 5 | 2 | 6 | 2 | 0 | 12 |
| `ai-interview-questions` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **48** | 16 |
| `ai-production-questions` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | **25** | 7 |

- **Lessons:** order and content for all 19 lessons: title, track, module/kicker copy, promise, meta, "Open guided lesson" href, mental model, section titles/kickers/body paragraphs/bullets, visual kind + all visual data (chain steps/captions, steps labels/text, compare labels/items, formula expression/caption/legend, code + language label + caption), callout kind/title/text, interview lens (prompt, why, listen-for, skeleton, trap, answer link/`Rehearse this aloud`), checks (prompt, every option in order, letter, exactly one correct option at the source index, "Correct answer" mark, explanation, "Answer marked"), recall cards (`Card 01…`, Front/Back), authored questions (`Question 01/02`, difficulty/minutes pills, prompt, tags, "Open in Answer lab", ModelAnswer with deeper/follow-ups/red flags). All matched source text (normalised for markdown/whitespace).
- **Bank topics:** `ai-interview-questions` renders 48 questions in 14 sections with counts **4,4,4,3,4,3,3,3,3,4,3,3,3,4** in source order (`ML Fundamentals` → `Behavioral and Project Deep Dives`); `ai-production-questions` renders 25 questions in 5 sections × 5 (`Track 1: Reliability, Latency, and Scale` → `Track 5: Security, Privacy, and Governance`). DOM question order equals generated-JSON order; questions numbered `Question 01` … `Question 48` / `Question 25`; every title, prompt, tags, difficulty/minutes pill, answer href/label, `ModelAnswer` (paragraphs, deeper, follow-ups, red flags), and section anchor matched source. Bank-only routes have no guided strip, no lesson entries and no guided TOC entries; bank strip copy and actions (`#/practice/answer`, `#/practice`) matched.
- **TOC:** for every route the "On this page" list (aside + mobile copy) matches the expected labels, levels, kinds, `aria-label="Jump to …"` and target ids; every target id exists; every entry is a `<button>` (0 anchor/hash links in either TOC); 0 duplicate DOM ids.
- **Raw-markdown / retired-URL checks (all 20 routes, 0 hits):** literal `##`+ headings, `](…md)` link text, `*.md` tokens, `.md` hrefs, `/content/` or `graphs/` in text/hrefs, `hld-databases` in text/hrefs, literal `**`, literal backticks, "Related reading" heading, 0 `<table>` elements, old stale copy. No `/content/` / `.md` requests, no HTTP ≥400, no failed requests, no console errors/warnings or page errors.
- **Arrays specifics:** `h1` "Arrays", header pills `2 guided lessons / 8 sections / 4 retrieval checks / 12 recall cards / 4 authored questions`, badge `complete`, lesson eyebrows `DSA Patterns / Module 01 · Patterns that move / Lesson 1 of 2` and `Lesson 2 of 2`, guided strip lists both lessons in order; 8 callouts and 8 visuals; 4 static checks; 12 cards; 4 authored questions.
- **Header copy:** `Built from the studio content — N guided lesson(s)[ and M bank question(s)]. …` plus the guided or bank guidance sentence matched source-derived expectations on all 20 routes.

### 4.3 Library (`#/library`, 141 checks, 0 failures)

- **Structure:** `h1` "The reference shelf. Built from the studio."; 20 `.library-item`; header stats `20 reference topics / 19 guided lessons / 73 bank questions / 5 disciplines`; no horizontal overflow @1440.
- **Display order:** DSA (3), LLD (3), HLD (4, flat), AI (7, grouped into 4 subgroups: `LLM Apps & Agents 2`, `Quality & Production 1`, `Learning: AI Inference Infra 2`, `Interview Practice 2`), Frontend (3). HLD renders no `.library-subgroup`/`.library-subhead` (single-section category flattened); AI renders 4 subgroups and 4 subheads. Display order = category order with AI ordered by section order (`RAG Deep Dive`, `Agents & Workflows`, `Evaluation & Metrics`, `Life of an LLM Call`, `KV Cache Management`, `Interview Question Bank`, `Production AI Interview Questions`).
- **Actions:** 20 title links + 20 "Open reference" anchors → `#/reference/<id>` (40 anchors, 20 unique); 18 "Study lesson" anchors → first lesson of each topic (arrays → `#/lesson/two-pointers`); bank-only items have only "Open reference"; badges `complete` + `2 studio lessons` (arrays), 17 × `1 studio lesson`, `48 bank questions` / `25 bank questions`; sub-labels e.g. `… · Also in DSA Patterns`, `… · Interview Practice · Question bank · AI`.
- **Filters:** buttons and counts `All topics 20 / DSA 3 / LLD 3 / HLD 4 / AI 7 / Frontend 3`; clicking each filters to exactly those counts/titles with the right `aria-pressed` state, active button, result-head string and "Clear filters" visible; `Show all topics`/`Clear filters` restore 20 items, empty query, All active. HLD filtered stays flat; AI filtered stays grouped.
- **Search:** all compared against an independent reimplementation of the search haystack (title, category, section, id, lesson titles, track title, "question bank questions"):
  `caching` → 1 `Caching` · `bank` → 2 `Interview Question Bank`, `Production AI Interview Questions` · `KV` → 1 `KV Cache Management` · `RAG` → 1 `RAG Deep Dive` · `eval` → 1 `Evaluation & Metrics` · `agent` → 2 `RAG Deep Dive`, `Agents & Workflows` (section "LLM Apps & Agents") · `zzzz` → 0. Results render as a flat list with "Showing N topic(s) matching “…”"; clear-search `×` restores the full shelf.
- **No-match & combined states:** `zzzz` → `.library-empty` "Nothing on the shelf matches that." + helper copy + `Show all topics`; click → 20 items, empty input, All active, empty state gone. `caching` + AI → 0 with "Showing 0 topics matching “caching” in AI"; `bank` + LLD → 0 with "… in LLD"; both "Show all topics" and "Clear filters" reset search+filter together.
- **Click-through:** "Study lesson" on arrays → `#/lesson/two-pointers`, `h1` "Two pointers, without the guessing", `document.title` "Lesson · Signal"; "Open reference" on the bank item → `#/reference/ai-interview-questions`, `h1` "Interview Question Bank", title "Reference · Signal"; back-link from the reference returns to `#/library` with 20 items.
- **Stale copy:** no `79`, `91`, "deep dive notes", "Reference only", "Vue", or "Read notes" in the library page text (or any reference route).

### 4.4 Routes, links, legacy hashes, not-found, palette (240 checks, 0 failures)

- **Legacy raw hashes — 20/20:** `#arrays`, `#binary-search`, … `#ai-interview-questions`, `#ai-production-questions`, … `#google-docs` each open the reference page (`reference=true`, no not-found state, TOC present) with `h1` = catalog title; location hash stays the raw hash (e.g. `#arrays`); bank routes show 48 / 25 bank questions. Raw hashes for the bank topics work too (`#ai-interview-questions`, `#ai-production-questions`).
- **Not-found:** `#/reference/nonexistent` and `#/reference/hld-databases` → `h1` "That reference entry isn't on the shelf.", `.reference-not-found` + `.not-found-page`, no reference reader chrome/TOC, single `h1`; lede names the missing id (`…behind “nonexistent”` / `…behind “hld-databases”`); back link "Reference library" → `#/library`; actions "Browse the library" → `#/library` and "Open learning tracks" → `#/learn` (both clicked and verified, plus the back link).
- **Retired legacy note:** `#hld-databases` → Today (`h1` "Make it stick.", `.today-page`, `document.title` "Today · Signal", hash unchanged, no reference/not-found); unknown raw `#nonsense` behaves the same.
- **Library → reference:** 20 unique `#/reference/<id>` targets all navigated and loaded with the matching topic `h1`.
- **Learn:** `h1` "Go deep, in the right order."; 5 track links `#/learn/{dsa,lld,hld,ai,frontend}`; reference callout "The reference shelf is built from the same material." links to `#/library` (clicked → 20 items).
- **Tracks (5):** `h1` = track title, 2 modules, lesson rows = mapped lessons, and source links — DSA 3 (`arrays`, `binary-search`, `dynamic-programming`), LLD 3 (`solid-principles`, `oop`, `lld-rate-limiter`), HLD 4 (`hld-process`, `hld-caching`, `hld-cap`, `hld-messaging`), AI 5 (`ai-rag`, `ai-evaluation`, `ai-agents-workflows`, `ai-inference-life-of-a-call`, `ai-inference-kv-cache`), Frontend 3 (`autocomplete`, `newsfeed`, `google-docs`) = 18 unique reference links, each with topic title, and all 18 targets load with the topic `h1`; clicking an AI source link lands on `#/reference/ai-rag` (`h1` "RAG Deep Dive").
- **Lessons (19):** each lesson page loads with `h1` = lesson title, 2 checks, next-lesson pager, lens "Rehearse this aloud" link `#/practice/answer/<questions[0].id>` and exactly one go-deeper card "Open the reference entry" → `#/reference/<lesson.topicId>` mentioning the topic title; all 19 go-deeper targets load with the right `h1`; clicking two-pointers' card lands on `#/reference/arrays`.
- **Answer-lab links:** all 111 question ids referenced from reference pages (38 authored + 73 bank) exist in content; click-throughs: authored `Open in Answer lab` on arrays → `#/practice/answer/q-two-pointers-1` (`h1` "One answer, out loud.", prompt rendered); bank `Rehearse in Answer lab` on `ai-production-q1` → `#/practice/answer/ai-production-q1` (session loaded, prompt "An interactive support assistant has a p95 target of 4 seconds…" rendered).
- **Search palette:** opened by `.search-trigger` click (input focused, placeholder "Search lessons, questions, and reference topics…"), Ctrl+K opens/focuses, Escape closes and returns focus to the trigger. Every one of the 20 topic titles surfaces its `palette-topic-<id>` entry in the "Reference" group. Bank-specific queries: `bank` → 2 results, both bank topics (`palette-topic-ai-interview-questions`, `palette-topic-ai-production-questions`); `production` → topics include `ai-production-questions`; `KV cache` → includes `ai-inference-kv-cache`; `caching` → includes `hld-caching`. **Enter** with the topic selected: after keyboard ArrowDown selection, Enter on `ai-production-questions` (query `bank`), `ai-interview-questions` (query `interview question bank`), and `hld-caching` (query `caching`) → correct `#/reference/<id>`, correct `h1`, palette closed, `document.title` "Reference · Signal". No-match query → "No matches for “zzzznoresult”." + hint.
- **Other pages (all load, no runtime errors):** `#/today` ("Make it stick."), `#/learn`, `#/practice` ("Stop re-reading. Start retrieving."), `#/practice/recall` ("Pull it from memory."), `#/practice/recall/ai`, `#/practice/answer` ("The answer lab. Think out loud."), `#/practice/answer/q-two-pointers-1`, `#/practice/answer/ai-production-q1`, `#/interview` ("The room is quiet. Your turn."), `#/interview/session` (direct load safely redirects to `#/interview`), `#/progress` ("Proof you're getting better."), 5 tracks, 19 lessons. Unknown `/lesson/nope`, `/learn/nope`, `/practice/answer/nope` render their graceful not-found `h1`s instead of crashing. 0 console/page errors, 0 ≥400 responses, 0 content/`.md` requests across the whole sweep.

### 4.5 Extractor

- Command: `npm run extract:questions` → exit 0.
- `src/content/questions.generated.json` SHA-256:
  - before: `3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30`
  - after: `3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30` → **byte-identical**.
- Output: `Wrote 73 extracted questions`; primary bank: 48 questions / 14 sections (levels `Core 10, Core/Senior 10, Senior 24, Senior/Staff 4`); production bank: 25 questions / 5 sections (levels `Senior 20, Core 1, Staff 4`).
- Generated JSON: 73 questions under `questions`; `sourceTopicId` counts `ai-interview-questions: 48`, `ai-production-questions: 25`.
- `git diff --stat -- src/content/questions.generated.json` → `src/content/questions.generated.json | 2 +-` (1 insertion, 1 deletion) — the intentional `ai-bank-q10.deeper[2]` fix relative to HEAD (old `.md` link removed). Rendered evidence: `#reference-bank-question-ai-bank-q10` deeper item 3 reads "**Architecture levers:** … Detailed serving math is in the Staff LLM Inference & Architecture guide." (4 deeper items, no `ai-staff-llm-inference` target, no raw `[..](..md)` syntax, no `.md` anchors). The dead link is gone from the rendered page, not merely hidden.

### 4.6 Content invariants (38/38)

20 topics, 5 tracks, 19 lessons, 77 sections, 77 visuals, 74 callouts, 38 checks, 111 cards, 38 authored questions (96 follow-ups, 120 red flags, 131 deeper notes), 73 bank questions. `arrays` = `['two-pointers','sliding-window']`; only multi-lesson topic. Every `lesson.topicId` and bank `sourceTopicId` is in the catalog and topics are category-aligned with their track (`shortTitle`). Every topic has ≥1 lesson or bank question; 18 lesson-backed + 2 bank-only. `content/`/`graphs/` absent; sources under `scripts/sources/` present; no legacy `path:` in `TOPIC_META`, no `import.meta.glob`/`fetchTopicContent` in `topics.ts`. Deleted components/themes (`DiagramLightbox`, `Header`, `MarkdownViewer`, `NewsFeedInteractive`, `Sidebar`, `TableOfContents`, `ThemeSelector`, `data/themes.ts`) are absent and unreferenced; `src/components/` absent; no `mermaid|katex|hljs|prism|fetchTopicContent` references (the only `fetchTopicContent` occurrences are the validator's own guard/error strings in `scripts/validate-content.mjs`); all relative imports in 30 `src` files resolve.

### 4.7 Viewports, overflow, console/network, day/night

- 1440/1024/390/360 × 23 routes (20 reference + `#/library` + 2 not-found): **0 failures**.
  - Overflow: `documentElement.scrollWidth == body.scrollWidth == innerWidth` on every row (max observed = viewport width); 0 elements extending past the viewport (excluding intentionally scrollable TOC aside and code/visual internals; no offenders found at all).
  - Reference chrome: at 1440 → `.reference-aside` `display:block; position:sticky`, mobile `<details>` `display:none`; at 1024/390/360 → aside `display:none`, mobile details `display:block` with visible summary. Aside/mobile TOC counts equal on every route (20 for arrays; 16 for 48-question bank; 7 for 25-question bank; etc.).
  - Article box inside viewport; exactly 1 `h1`; library has 20 `.library-item` at each viewport; not-found actions/back links present at each viewport.
  - Network: 257 requests per viewport (same assets + external Google Fonts); 0 failed requests, 0 HTTP ≥400, 0 `/content/` or `.md` requests, 0 console errors/warnings, 0 `pageerror`.
- **Day/night** (1440 and 390; `arrays`, `ai-production-questions`, `library`): initial `data-mode=day`, `.app-shell.mode-day`, body bg `rgb(241, 237, 226)`; clicking the visible toggle (desktop rail `.theme-toggle`; mobile `.topbar-theme`) → `data-mode=night`, `mode-night`, body bg `rgb(16, 24, 20)`, `localStorage['signal:theme']='night'`, toggle label switches "Switch to night mode" → "Switch to day mode"; reload keeps night mode and dark bg; toggling back restores day and `signal:theme='day'`; night pages have no overflow; 0 console/network issues.

### 4.8 Interaction details (60 checks, 0 failures)

- **Desktop sticky TOC (`arrays`, 1440):** 20 TOC buttons in the aside + 20 in the hidden mobile `<details>`; aside sticky at `top: calc(topbar 74px + 22px)`; clicking "Sliding window: a range that never looks back" (index 11) scrolled `0 → 8461`, focused `h2#reference-lesson-sliding-window` (target top 160 px), aside pinned at top 96 px, hash unchanged `#/reference/arrays`. Clicking "Overview" returned to the reference header (scrollY 478, target focused, no hash change).
- **Mobile `<details>` TOC:** @390 `arrays` (index 11), @390 `ai-interview-questions` (index 6 → `RAG`), @360 `ai-production-questions` (index 4 → `Track 3: …`): closed initially; opening shows all TOC links; clicking an entry scrolls to the target (`scrollY` 12,262 / 30,253 / 27,322; target top 104 px, matching `scroll-margin-top`), automatically closes the `<details>`, focuses the target heading, and never changes the hash (`#/reference/arrays`, `#/reference/ai-interview-questions`, `#/reference/ai-production-questions`). (On the 48-question page smooth scroll takes ~1.5 s to settle; the 2.3 s wait captures the final position.)
- **Skip link (`arrays` @1440):** focus `a.skip-link` → Enter: `document.activeElement` = `#main-content`, hash remains `#/reference/arrays` (no `#main-content` written, page is not routed to Today), scrollY 74, `main` top 0.
- **Long bank answer (`ai-production-q1`, `#/reference/ai-production-questions`):** "Question 01" of "Track 1: Reliability, Latency, and Scale"; title "The four-second multi-step budget"; prompt 411 chars; `.model-answer-text` = 7 `<p>` / 7 `<strong>`, 762 px tall, `scrollHeight == clientHeight`, text `scrollWidth == clientWidth` (740), 0 descendants outside the card; subheads "Go deeper — earn the follow-up" / "If they push further" / "What loses the room" with 1 / 3 / 5 items; all text matches source.
- **Hints / relatedReading intentionally omitted:** on `ai-production-questions`, q1's three `relatedReading` targets (`ai-system-design.md`, `ai-mlops.md`, `ai-agent-harness.md`) are absent; page has no "Related reading", no `.md` anchors/words; on `arrays`, the two hints for `q-two-pointers-1` are absent, with no `[id^="hints-"]`/`.answer-hints` elements and no hint/nudge controls; the only `.model-block` subheads across `arrays` are the three expected ones. Documented intent: `docs/content-model.md:115` ("`relatedReading` and `source` … are not rendered in the reader"; "Authored `hints` are not shown in the reference either") and `scripts/validate-content.mjs:347,409`.
- **Old artifacts / slab:** on `arrays` and `ai-production-questions`, 0 elements matching `[class*="mermaid" i]`, `[class*="slab" i]`, `[class*="reader" i]`, `[class*="markdown" i]`, `.mermaid-wrapper`, `.mermaid-canvas`, `pre > code.language-mermaid`, `.markdown-viewer`, `.markdown-body`; 0 tables. Day-mode surfaces: prose/visual/check/recall/toc blocks `rgb(255, 253, 248)` (light); the only large dark blocks are the interview-lens and model-answer cards (`rgb(23, 63, 51)` pine with `rgb(250, 244, 229)` cream text), which are the studio's shared cards reused from the Answer lab — **not** the retired archive reader slab. One visible `h1` per reference page.

---

## 5. Defects and non-blocking observations

### Defects

- **P0:** none.
- **P1:** none.
- **P2:** none.

### Non-blocking observations (not counted as defects; no requirement violated)

1. **Generic `document.title` on reference routes:** every `#/reference/<id>` sets `document.title` to `Reference · Signal` (Library/Learn/Lesson use section names). The visible `h1` is the topic title, and no requirement covers `document.title`. Optional polish: `${topic.title} · Reference · Signal`.
2. **`relatedReading` / `hints` metadata is not rendered — intentional.** 205 `relatedReading` entries across the 73 bank questions (17 distinct `.md` targets) and 77 hint strings on 38 authored questions stay in content JSON; the reader omits them by design (`docs/content-model.md:115`, `scripts/validate-content.mjs:347,409`), and QA confirms none leaks into reference pages. Hints are rendered in the Answer lab/mock room only.
3. **Two ```mermaid fences remain in raw source notes:** `scripts/sources/ai-production-interview-questions.md` (~lines 829 and 914, design-round material). They are not extracted (non-question blocks are skipped), not present in `questions.generated.json`, and not rendered; no Mermaid runtime/dependency/DOM exists anywhere. Benign provenance-only trace.
4. **Model-answer `scrollWidth` vs `clientWidth` at 1440:** `.model-answer` reports 922 vs 826 px because of its decorative `::after` ring (`right: -96px; width: 320px`), clipped by `overflow: hidden`. All real content is inside the card (0 out-of-bounds descendants; `.model-answer-text` 740/740); not visual overflow.
5. **Long smooth scroll on the 48-question page:** TOC jumps across ~30k px settle in ~1.5 s (target at 104 px `scroll-margin-top`); this is browser smooth-scroll duration, and all jumps landed correctly. No broken anchor or hash change.
6. **Library search `agent` → 2:** `RAG Deep Dive` matches through its section "LLM Apps & Agents" (section is part of the search haystack) in addition to `Agents & Workflows`. Consistent with the implemented search fields; recorded so the count is not mistaken for a bug.

---

## 6. Gaps and limitations

- **Not a visual/aesthetic review.** Evidence is DOM text, computed style, bounding boxes, `scrollWidth`, and colours; no screenshots were captured/committed and no pixel-level layout or full WCAG contrast audit was performed. Day/night is verified by mode class, `data-mode`, body background change, persistence, and overflow, not by full visual inspection.
- **Day/night coverage:** toggle/persistence/night-overflow tested on 3 routes × 2 viewports (1440 & 390); the 20-route × 4-viewport sweep was in day mode. Full night sweep of all routes was not run.
- **1024 px:** TOC chrome switch (aside hidden, `<details>` visible) was verified on all 23 routes at 1024; actual TOC click-jump interactions were exercised at 1440 (desktop) and 390/360 (mobile), not at 1024.
- **Answer-lab link targets:** all 111 question ids referenced from reference pages were checked to exist in content and 19/19 lens links were checked; click-through route loads were exercised for two representative questions (`q-two-pointers-1` authored, `ai-production-q1` bank), not all 111 `#/practice/answer/<qid>` routes.
- **Retired legacy ids:** the full 88-file retired archive list was not enumerated as raw hashes; router semantics return Today for any non-catalog raw hash (verified with `#hld-databases` and `#nonsense`), and `/reference/<retired>` renders the not-found state (verified with `hld-databases` and `nonexistent`).
- **Browser coverage:** headless Chromium 158 only; Firefox/Safari not tested. Google Fonts is fetched from the external network (loaded with 0 failures here); offline/font-fallback rendering not tested.
- **Performance:** page load/DOM sizes (e.g. 48-question reference page ≈ 177k chars of rendered text, ~104k px tall at 360) were not benchmarked; only functional correctness, overflow and console/network cleanliness were checked.
- **Extractor:** reproducibility verified on the current sources (byte-identical output); behaviour under malformed/changed sources was not tested (it is guarded by expected-count and field-residue assertions in the script).
- **Other learning flows:** recall ratings, answer scoring, mock timing and progress persistence were not re-exercised beyond page-load health and the two answer-lab click-throughs; those belong to separate QA scopes.
- **Historical QA report:** `docs/qa-report.md` still documents the removed Markdown reader (Mermaid, reader slab, 79 notes). Its reference-section findings are historical; this report is the current disposition for the reference library.

---

## 7. Disposition of old reference-reader findings

| Old finding | Old status | Current status |
| --- | --- | --- |
| **P2-1** `/reference/arrays` Mermaid parse failure / raw `language-mermaid` block / console warning | Fixed at source (old QA) | **Obsolete.** Mermaid was removed with the Markdown archive: not in `package.json`, `dist` assets, `src`, or rendered DOM; 0 `.mermaid*`/`language-mermaid` elements, 0 console warnings, no `flowchart`/`subgraph` text on any of the 20 routes (incl. `arrays`). The new `arrays` reference renders structured lesson visuals (4 per lesson) with no code fences. Only benign trace: two ` ```mermaid ` fences in the raw production notes under `scripts/sources/` (design material, not extracted/rendered). |
| **P2-4** Reader archive / table scroll affordance (dark slab, clipped horizontal scroll chrome, scrolling tables) | Accepted as-is (old QA) | **Obsolete.** The Markdown archive, `.reader-archive`/slab container, `.markdown-*` and all tables are gone (0 tables on all 20 routes; no `.reader-*`/`.markdown-*` elements). Reference prose/visuals/checks/recall cards render on light surfaces; no page-level or element-level horizontal overflow at 360–1440. The dark blocks that remain are the intentional shared interview-lens / model-answer cards (pine/cream, reused from the Answer lab), not the retired archive slab. |
| Old "unknown reference topic shows Library, not 404" | Accepted as-is (old QA) | **Superseded by design.** `#/reference/<unknown>` now renders a dedicated not-found state with `#/library` / `#/learn` exits; `/reference/hld-databases` does too. |
| Old library "79 notes" / reference-only topics / `.md` archive | Old architecture | **Gone.** Library lists 20 content-backed topics (18 lesson-backed, 2 bank-backed) with 19 guided lessons / 73 bank questions; no "79"/"91"/"deep dive notes"/"Reference only"/"Vue"/"Read notes" in library or reference text; no `.md` cross-links, raw `##`, or `/content/`/`graphs/` requests. |
| Old "two visible H1s on reference pages" | Fixed (old QA) | **Re-verified:** exactly 1 visible `h1` (the topic title) on every reference route. |
| Old "`.md` cross-links click through" / raw `#arrays` redirects | Old reader behaviour | **Replaced:** no `.md` anchors exist on reference pages; legacy raw hashes for all 20 catalog ids open the reference (`#arrays` → Arrays, etc.); `#hld-databases` and other non-catalog raw hashes fall back to Today. |

---

## 8. Evidence index (scratch artifacts removed after QA)

All harness scripts and JSON/log outputs were kept under `.qa-tools/qa-functional/` during the run and deleted before hand-off; the shared `.qa-tools/` tooling was left intact and `.qa-tools/dist-functional-check` was removed after the `dist/` equality check. Key raw outputs quoted above came from:

- `refs.out.json` — 20 routes × 8,184 comparisons, `failures: []`; per-route counts / bank first-last numbers / q1 paragraph count.
- `library.out.json` — 141 checks, `failures: []`; search/filters matrix, click-through hrefs.
- `routes_links.out.json` — 240 checks, `failures: []`; legacy hashes, not-found, track/lesson targets, palette writes, page loads.
- `behavior.out.json` — 60 checks, `failures: []`; TOC/skip-link/long-answer/q10/surfaces evidence.
- `views.out.json` — 92 route-rows, 6 theme-rows, `failures: []`.
- `invariants.out.json` — 38 checks, 0 failures; totals and expected maps.
- Shell outputs: lint/validate/extract/build logs, `sha256sum`, `diff -r`, `git diff --stat`.

No product source, config, test, content or `dist/` file was changed by this QA. `src/content/questions.generated.json` SHA-256 after QA equals before (`3a3f4b12…`).

---

## 9. Post-QA rebuild addendum — final-state smoke on rebuilt frozen `dist/`

**Date / time:** 2026-12-21 20:05–20:12 UTC (2026-12-22 01:35–01:42 IST)
**Scope:** post-QA fix round. The team rebuilt `dist/` at **20:03:00 UTC** and froze it on `http://127.0.0.1:4173` / `4174`; QA did **not** rebuild or restart anything and edited only this report. Scratch under `.qa-tools/qa-functional/` was removed again; shared `.qa-tools/` tooling and `dist/` were left untouched. Sections 1–8 stand except that the build identity in §4.1 describes the earlier (19:16) build and is superseded for the final ship state by (a) below.

### (a) Final build identity — differs from the 19:16 build tested in §4.1

| Asset | 19:16 build (§4.1) | Final rebuilt `dist/` (20:03) |
| --- | --- | --- |
| app JS | `index-D3O7NDTA.js` — 907,678 B | **`index-CwlDgcwa.js` — 907,855 B** (gzip 276,492 B) — SHA-256 `93fb81df…7388a7` |
| app CSS | `index-CejWfncL.css` — 322,969 B | **`index-wgpIu4qg.css` — 323,007 B** (gzip 52,583 B) — SHA-256 `f068cdf0…40c414` |
| `rolldown-runtime-Dl_DZoUm.js` | 590 B | 590 B (same SHA-256 `7a1c0346…`) |
| `vendor-lucide-CzVre2yh.js` | 19,239 B | 19,239 B (same SHA-256 `4b6d0fae…`) |
| `vendor-react-DlIalw32.js` | 210,024 B | 210,024 B (same SHA-256 `0b24c993…`) |

- Note: gzip figures for the new app JS/CSS were measured locally with `gzip -9c` (the build's own reporter was not captured); raw byte sizes and SHA-256 are from `dist/assets/`.
- `dist/` mtimes are 20:03:00; `dist/index.html` (1,901 B) and the 4173/4174 responses both reference `/assets/index-CwlDgcwa.js` + `/assets/index-wgpIu4qg.css` (preview 4173/4174 → HTTP 200). Still only 5 assets: no `*.md`/`arrays-*`/Mermaid/highlight/katex chunks or strings in the new bundle (grep clean); the same three vendor assets are byte-identical to the 19:16 build. The new app JS carries the rebuilt `ReferencePage`/`Shell`/`LibraryPage` code; the new CSS carries `--tone-dot:#fffaf0`, `--muted:#4c5952` and the lens-meta alpha rule.
- Fix-round scope (per lead; verified in the final DOM/CSS): `src/studio/reference.css` (`.reference-page .model-answer { --tone-dot:#fffaf0; }`; `.reference-question-num` uses `--tone-ink`); `src/studio/ReferencePage.tsx` (`BankBlock` omits the display title when `title.trim() === prompt.trim()`); `src/studio/studio.css` (day `--muted:#4c5952`; lens meta alpha 0.86); `src/studio/Shell.tsx` (rail "Reference library" `aria-current="page"` on library/reference routes); `src/studio/LibraryPage.tsx` (`.library-foot` gets `aria-label="About the reference shelf"`); `scripts/validate-content.mjs` (hardened validator: pins 19/38/111/73/111, key allow-list, mutation guard, path-key fix — same pass output). No product source/config/test/content was edited by QA in this round either.

### (b) Re-verification — no functional behaviour regressions found

- `npm run lint` (`tsc --noEmit`) → exit 0, no diagnostics. `npm run validate:content` → exit 0, **same output**: `Track validation: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards` · `Extracted bank: 73 questions` · `Reference topics: 20 (18 lesson-backed, 2 bank-backed)` · `Content is valid.`
- Final-state smoke on rebuilt preview: **247 checks, 0 failures** (all 20 reference routes, library, not-found/legacy, CSS/a11y, dedupe, narrow viewports).
  - **All 20 reference routes @1440:** `h1` = catalog title, single `h1`; TOC count aside == mobile == source-derived expected (arrays 20; 16 four-section single-lesson topics 11; `dynamic-programming` 12; 48-question bank 16; 25-question bank 7); TOC buttons only (0 anchors); aside `block`+`sticky` at 1440; no overflow (`scrollWidth == innerWidth == 1440`); no raw heading, `.md` text/hrefs, `/content/`/`graphs/`, `hld-databases`, stale copy, Mermaid/slab/reader/markdown artifacts, tables, or literal `**`; 0 console errors/warnings, 0 `pageerror`, 0 failed requests, 0 HTTP ≥400, 0 `/content/`/`.md` requests.
  - **Library:** 20 items; `.library-foot` is `<aside aria-label="About the reference shelf">`; rail "Reference library" has `aria-current="page"` + `is-active` on `#/library` and `#/reference/arrays`, and no `aria-current` on `#/today` (Today active); 0 console/network issues.
  - **Not-found / legacy intact:** `/reference/nonexistent` and `/reference/hld-databases` → same not-found state, no reference chrome, back link `#/library`, actions `#/library` / `#/learn`; `#arrays` → Arrays reference, hash unchanged `#arrays`; `#hld-databases` → Today ("Make it stick."); no overflow on these routes.
  - **Narrow 390 / 360** (`arrays`, both bank topics, library): no overflow (`scrollWidth == body.scrollWidth == innerWidth`), aside hidden + mobile TOC block on reference routes, 0 console/pageerrors/≥400.
  - **Computed CSS / a11y evidence:** `.reference-page .model-answer` `--tone-dot` resolves to `#fffaf0`; `.model-answer .eyebrow` computed colour = `rgb(255, 250, 240)` (the fix makes the eyebrow cream on the pine card — previously the reference page had no `--tone-dot` override and fell back to `#ffb08f`); `.reference-question-num` computed colour = resolved `--tone-ink` (`#7a2d12` → `rgb(122, 45, 18)` on Arrays); day `--muted` = `#4c5952`; `.lens-top-meta span` = `rgba(250, 244, 229, 0.86)`; `.model-answer` background remains `rgb(23, 63, 51)` (intentional pine card).
  - **Dedupe (Question 45–48):** source `title.trim() === prompt.trim()` for exactly 4 bank questions — `ai-bank-q42`, `ai-bank-q43`, `ai-bank-q44`, `ai-bank-q45` — which are displayed as **Question 45, 46, 47, 48** in the last section "Behavioral and Project Deep Dives" (the three design prompts sit earlier at Question 36–38, so Q42–Q45 occupy positions 45–48). Rendered `.reference-question-title` count on `ai-interview-questions` = **44** (48 − 4); the 4 deduped articles have **no title element** and their prompt sentence appears **exactly once** in the article text (Question 45 "Tell me about an AI system you shipped."; 46 "Tell me about a time the model failed in production."; 47 "Tell me about a difficult quality-latency-cost tradeoff."; 48 "When did you decide not to use an LLM or agent?"). Order/ids, `Question 01`…`48` numbering and 14 section counts (last section = 4) are unchanged. The other **44** ai-interview titles + **25** production titles = **69** titles render unchanged and match source exactly; all **73** prompts match source exactly; production has 25/25 titles rendered and Question 01…25 in order.

### (c) Earlier assertions affected by the dedupe

- In §4.2 the fidelity sweep asserted, per bank question, that `.reference-question-title` text equals source `title` **and** `.reference-question-prompt` text equals source `prompt`. After this fix, the title assertion applies only to the **69** questions whose title differs from the prompt; for the 4 deduped questions (`ai-bank-q42`–`ai-bank-q45`, displayed **Question 45–48**) the title node is intentionally absent because the title equals the prompt and is rendered once as the prompt. The prompt assertion is unchanged and still matches source exactly for all 73.
- No other assertion in §4.2 or in any other suite (library, routes/links, behaviour, viewports/theme, invariants, extractor) is affected: ids/order/numbering/tags/meta pills/answer links/`ModelAnswer`/deeper/follow-ups/red flags/section membership and counts for those 4 questions are unchanged, and content/ship JSON is unchanged. Replaying the original fidelity script as-is would need its title expectation relaxed for those 4 questions only; the full 8,184-comparison sweep was not re-run in this time-boxed round — the 247-check smoke covers the changed surface plus route-level h1/TOC/raw/console/overflow on all 20 routes.

### (d) Residue

- Per the fix-round scope above, nothing else changed; the final-state smoke found no regressions outside those fixes (including dedupe's effect on the 4 bank questions, CSS/a11y changes, and all reference/library/legacy/not-found behaviour).
- **Ship hash unchanged:** `src/content/questions.generated.json` SHA-256 = `3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30` before and after this round (same value as §4.5), so extractor output / ship content is identical to the build tested in the main report. Extractor was not re-run in this round (no source/ship change).
- Main report verdict (**no P0/P1/P2 defects**), non-blocking observations (§5) and gaps (§6) still stand; only the build identity in §4.1 is superseded by (a). Addendum scratch (smoke script + 247-check output) was removed after the run.
