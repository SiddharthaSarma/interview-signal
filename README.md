# Signal — Interview Studio

**Learn it. Say it. Own it.**

Signal is an interview studio built for engineers preparing across DSA, low-level design, system design, AI engineering and frontend systems. It pairs a guided loop — **learn one idea → recall it from memory → say an answer out loud → prove it under a clock** — with a hybrid reference shelf: the **full-notes archive** (108 notes — the 91 restored originals plus 17 new HLD real-world design notes — with Mermaid diagrams, KaTeX math, highlighted code, code tabs and tables) and a **structured studio reference** for the 20 topics the studio teaches or asks. The 20 studio-backed topics link out to their original full notes, and the full notes link back to the studio, so what you study and what you look up stay connected.

> **Redesigning from the old notes site?** Read [docs/redesign-ideas.md](docs/redesign-ideas.md) for the product thesis, every idea shipped, the hybrid content-model rationale, and what's next. The archived v1 README is in [docs/legacy-readme.md](docs/legacy-readme.md).
>
> **Hybrid restore note:** the first migration (Round 1) rebuilt the reference shelf from structured studio content only and retired the archive. After feedback that a lot of material had been missed, the user chose a **hybrid restore** — all 91 original notes and 35 runnable code files are back as a browsable full-notes archive, while the 20 studio-backed topics keep the structured reference reader. The archive now holds 108 notes after the HLD real-world design expansion (see below); the 91 restored originals and all 35 runnable code files remain. Round-1 QA reports are retained as history; Round-2 hybrid QA is complete: [functional](docs/reference-library-hybrid-qa.md) (PASS, no P0/P1; both P2s fixed and re-verified on the final rebuild), [visual/a11y](docs/reference-library-hybrid-visual-qa.md) (PASS after fixes — see Addendum A) and [content-fidelity](docs/reference-library-hybrid-content-audit.md) (PASS, no P0/P1). The Round-2 QA reports describe the pre-expansion 91-topic state.
>
> **LLD content refinement note:** the five LLD machine-coding notes (`content/lld-problems.md` and the four worked problems — Parking Lot, Rate Limiter, Splitwise, Elevator System) were rebuilt in a readability pass. The interview narrative and focused Python/C++ excerpts now carry each article, the complete runnable files moved from the middle of the page to a labelled appendix, the dead relative `lld/*` links are gone, and the inline-math tokenizer no longer misreads currency pairs as KaTeX. The 35 runnable code files are unchanged. See [docs/lld-content-refinement.md](docs/lld-content-refinement.md) for scope, before/after evidence and validation; the Round-2 QA/audit reports describe the pre-refinement state where they record note byte-parity or LLD code-link findings.
>
> **HLD real-world design expansion:** the **HLD → Real-World Interview Questions** collection was reviewed end to end. The 10 existing design notes and the interview framework were standardized/expanded, and 17 new dedicated design notes were added (8 P0: Notification, Payment & Ledger, Search Engine, Cloud Storage, Job Scheduler, Observability, Distributed Cache, Ad Click Aggregation; 9 P1: Ticket Booking, Proximity Search, Key-Value Store, Leaderboard, Live Streaming, Collaborative Editing, Recommendation, Identity & SSO, Multi-Region & DR). Every design note now follows the 16-section contract in [docs/hld-design-note-standard.md](docs/hld-design-note-standard.md) — requirements, capacity, APIs, data models, architecture, deep dives, distributed systems, failures, security, observability, cost, scalability, requirement traceability and interviewer follow-ups. The catalog, validator pins and overview were synchronized. See [docs/hld-content-review.md](docs/hld-content-review.md) for the gap analysis, [docs/content-model.md](docs/content-model.md) for the content-model record, and [docs/hld-implementation-report.md](docs/hld-implementation-report.md) for the implementation and validation record.

## Quick start

```bash
npm install
npm run dev            # http://localhost:3000
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on port 3000. |
| `npm run build` | Production build into `dist/`. |
| `npm run lint` | TypeScript check (`tsc --noEmit`). |
| `npm run validate:content` | Validates tracks, lessons, checks, cards, questions, the extracted bank, and the hybrid reference shelf — 108 catalog topics, 20 studio-backed, 88 archive-backed, every note path present, pinned counts — and rejects unknown keys. |
| `npm run validate:lld` | Guards the five refined LLD machine-coding notes: section order, resolved `.md`/`#` links, no dead relative source links, code-tab pairing, KaTeX/currency safety, no hard-wrapped paragraphs or full-source dumps in the article, and exact appendix round-trip to `lld/*.py` / `lld/*.cpp`. |
| `npm run validate:hld` | Guards the HLD real-world design notes: the 16-section template order, solution/requirements tables, traceability and follow-up sections, balanced fences and resolved internal links from the 27 design notes, framework and overview. |
| `npm run validate:curriculum` | Validates the curriculum map (`src/data/curriculum.json`): 108 entries across 26 stages, category + HLD/AI section counts, studio/archive backing parity, stage/entry order, acyclic prerequisites, symmetric `related`, and hub-order agreement with the HLD overview, AI inference book table and LLD worked-problems hub. |
| `npm run validate` | Runs all four content gates — `validate:content`, `validate:lld`, `validate:hld` and `validate:curriculum`. |
| `npm run derive:curriculum` | Prints the read-only evidence behind the curriculum map: hub orders, markdown link graph, candidate `related` edges, note-link orphans, raw-practice source checks and the current `now` practice backlog. |
| `npm run extract:questions` | Re-extracts the AI question banks from the raw markdown in `scripts/sources/` into `src/content/questions.generated.json`. Those two source files are also the full notes for the two bank topics. |

First time here? Start at **Today** (`/#/today`), then open **Learn**. Progress is stored only in this browser under `signal:progress:v1`; no account or upload is required.

## What's inside

### Today — your studio desk

- A **Continue** card with the next lesson for your active track and a readiness ring.
- **Today's rehearsal**: three small reps — learn one idea, recall three cards, say one answer out loud — with live completion state.
- Five jewel-toned **track cards** with per-track readiness.
- A daily **interview question** with a revealable model answer, plus a reminder of the Signal loop.

### Learn — guided tracks

| Track | Lessons | Focus |
| --- | --- | --- |
| **DSA Patterns** | 4 | Two pointers, sliding window, binary-search boundaries, a DP recipe. |
| **Low-Level Design** | 3 | SOLID in practice, design patterns that earn their place, a rate limiter from requirements to concurrency. |
| **System Design** | 4 | A 45-minute interview script, caching, consistency/CAP in practice, queues and idempotency. |
| **AI Engineering** | 5 | Production RAG, evaluation loops, agents vs workflows, life of an LLM call, KV cache management. |
| **Frontend Systems** | 3 | Autocomplete (debounce, races, caching), news feed fan-out, collaborative editing (OT vs CRDT). |

Each track has modules, a colour-coded route, a readiness ring and a clear "in the room" outcome. Each **lesson** has:

- a punchy **promise**, reading time and a memorable **mental model**;
- 4–5 concise sections with a reusable visual explainer — chain, steps, comparison, formula or code;
- callouts framed as *interview signal*, *trap* or *tip*;
- an **interview lens**: the real prompt, why an interviewer asks it, what a strong answer signals, a spoken skeleton, and the trap;
- **two retrieval checks** with plausible distractors and explanatory feedback (solve both to mark the lesson complete);
- a **go deeper** link to the lesson's structured reference entry, with the original full note one click away, plus recall and practice shortcuts.

Every lesson is also the source of its structured reference entry: the 20 studio-backed reference topics are rendered from the same lesson records and AI bank questions, not from a second copy of the notes. Each studio-backed topic also keeps its original deep-dive note in the full-notes archive.

### Map — every topic in order

- `#/map` renders the **curriculum map**: all **108 topics** in their learning sequence — 7 disciplines, 26 stages — with the 20 studio-backed topics and the 88 original full notes in one view.
- Each row carries its **place in the stage**, a backing badge (*Studio-backed* or *Full notes*), a **practice-plan pill** (*In the loop*, or a planned *Recall cards* / *Drill pack* / *Guided lesson* plus its priority) and a one-line plan saying what raw material already exists (follow-ups, Q&A, runnable code) or still needs authoring.
- Filter by **All topics / Studio-backed / Full notes only / Practice now** and by discipline; `#/map?discipline=HLD` opens a single-discipline view. Rows carry the shelf actions that apply — *Study lesson*, *Reference*, *Full notes*.
- **Where this sits path strip** — every full-notes and structured-reference page now opens with its stage, **previous/next** in the discipline path, **read-first** prerequisites, **see-also** links and the practice plan, so the 88 archive-only notes are visibly part of the path too.
- Reached from the Learn callout, the Library's **Learning map** action, each track's end links, the path strip itself and the command palette.

### Practice — the retrieval gym

- **Recall** — spaced-repetition cards drawn from the lessons (111 cards). A session serves up to **8 due cards**; rate each `Again / Hard / Good / Easy` and see the next interval on the button. Free review is available when caught up. Scope by track or all tracks.
- **Answer lab** — start a three-question set for a track, or open any specific question from search/link. Count-up timer, private scratchpad with optional **Dictate** mic input (browser speech recognition, appended to the scratchpad and never saved), optional nudge, reveal, then model answer + deeper notes + likely follow-ups + red flags + honest self-scoring.
- **By-track table** showing recall coverage, answer coverage and readiness; links into each workout.

### Interview — the mock room

- Choose a track and a round: **Warm-up** (3 Qs · 12 min), **Standard** (5 Qs · 30 min) or **Deep dive** (6 Qs · 45 min).
- AI rounds draw a mix of lesson-linked prompts and extracted bank prompts.
- Each question has a **pace clock ring**, scratchpad (type or **Dictate** with the mic), optional nudge and a discipline-specific **answer arc** in the aside. At zero the UI says time's up — wrap up and reveal.
- Score each answer `Needs work / Almost there / Nailed it`; finish to a self-assessed score, a per-question review with "Rehearse" links, and saved history. Completed mocks update answer confidence and readiness. Leaving mid-round saves nothing.

### Progress — evidence over vibes

- Readiness blends **lessons completed (35%)**, **cards mastered (25%)** and **answers rehearsed (40%)**, with interview credit capped against the core authored question set (extra bank practice can only help).
- Overall readiness averages only the tracks you've actually put work into.
- Three **next best moves**, a seven-day rhythm chart, answer-confidence breakdown, mock history, and an explicit local-progress reset.

### Library & Reference — the hybrid shelf

The Library lists all **108 topics** across **seven disciplines** — Basics (3), DSA (10), LLD (7), Frontend (10), HLD (42: 13 fundamentals + 29 real-world interview questions), AI (35 across six sections: 2/4/6/4/15/4), Career (1) — with search and discipline filters. Every topic is either **studio-backed** (20) or **archive-only** (88), and the shelf has two layers:

- **Full-notes archive — all 108 notes.** 105 notes under `content/`, the graph notes (`graphs/graph-notes.md`), and the two AI bank source notes under `scripts/sources/` (108 in total), plus **35 runnable code files** — 32 across nine sample folders (`backtracking/`, `binary-search/`, `dp/`, `heaps/`, `linked-lists/`, `lld/`, `stacks-queues/`, `trees/`, `trie/`) and 3 graph implementations. Archive-only topics open straight into these notes; the 20 studio-backed topics also keep their original note. The five LLD machine-coding notes were later refined for readability, and the HLD real-world design notes were standardized/expanded with 17 new notes (see the expansion note above); the other restored notes and all 35 runnable files remain as restored.
- **Full notes render in the restored dark reading slab** (the legacy reader, back for this layer), skinned in the studio palette — pine, cream and a lightened signal orange in day mode, the studio night tokens after dark — so it sits comfortably beside the rest of the UI: syntax-highlighted code (`highlight.js`, bundled locally — no highlight CDN), multi-language code tabs, copy buttons, interactive checklists, **Mermaid** diagrams with inline zoom controls and an enhanced lightbox viewer, **KaTeX** math, tables, and a sticky "On this page" table of contents. `.md` cross-links between notes navigate inside the app (`#/notes/<target>`); external GitHub links are left to the browser. The three feed topics (`newsfeed`, `hld-design-news-feed`, `hld-design-instagram`) offer an **Interactive Feed & Image Uploader** toggle beside the notes.
- **Structured studio reference — 20 studio-backed topics.** 18 are lesson-backed and cover all 19 guided lessons (arrays carries two: two pointers and sliding window); 2 are AI question-bank topics — *Interview Question Bank* (48 questions) and *Production AI Interview Questions* (25 questions). The structured page is a reading view built from the studio's own records: a guided-lesson strip, the mental model, sections with visual blocks and callouts, the interview lens, static retrieval checks (correct answer marked, with explanation), recall cards, authored interview prompts with model answers, and linked bank questions grouped by section. It keeps the day/night studio design and an "On this page" TOC that is sticky above 1240px and collapses into an expandable control below.
- **The layers link both ways.** Every studio-backed reference page carries **"Read the original full notes"** in its header and footer (`#/notes/:id`). The full-notes page for a studio-backed topic links back to the structured reference, the guided lesson(s) or the AI question bank (and Answer lab / Practice for bank topics). Archive-only notes carry an honest note that the topic has no structured studio reference yet and point to the structured shelf and guided tracks.
- **Actions per topic in the Library.** Lesson-backed topics: **Study lesson** (first lesson) + **Reference** (`#/reference/:id`) + **Full notes** (`#/notes/:id`). Bank-backed topics: **Reference** + **Full notes**. Archive-only topics: **Read full notes** (`#/notes/:id`). Badges read *N studio lesson(s)*, *N bank questions* or *Original notes*; studio-backed rows also carry a *Full notes* badge.
- **Routes and canonical behaviour.** `#/reference/:topicId` is the canonical entry: it renders the structured reference for the 20 studio-backed topics and the full-notes archive for the 88 archive-only topics. `#/notes/:topicId` renders the full notes for any topic — including studio-backed ones. Legacy raw hashes work for all 108 ids (`#arrays` opens the structured arrays reference; `#hld-databases` opens its full notes). Unknown `/reference/<id>` or `/notes/<id>` renders a designed not-found state with working back links.
- **Search palette.** ⌘K / Ctrl K splits shelf results into **Reference** (the 20 studio-backed topics) and **Full notes** (the 88 archive-only topics), alongside lessons, tracks and interview questions.

### Command palette

Press **⌘K / Ctrl K** (or use the search pill) to search lessons, tracks, interview questions and all 108 reference topics — structured references and full notes (stage titles are searchable too). The **Jump to** group also opens the learning map, reference library and practice. Arrow keys move, Enter opens, Escape closes and returns focus.

## Architecture

```
src/
├── App.tsx                    # Renders the Signal studio
├── main.tsx                   # Entry; imports KaTeX + local highlight.js CSS, full index.css and studio stylesheets
├── data/
│   ├── topics.ts              # 108-topic reference catalog, category/section maps + lazy full-notes markdown loading
│   ├── curriculum.json        # 108-entry curriculum map: 26 stages, order, prereqs/related, practice targets/priorities
│   ├── curriculum.ts          # Typed curriculum API + sequence/backlog helpers
│   └── themes.ts              # Legacy reader Mermaid theme config (restored with the reader)
├── components/                # Restored legacy full-notes reader stack
│   ├── MarkdownViewer.tsx     # Marked + KaTeX + highlight.js + Mermaid + code tabs/copy/checklists + `.md` link interception
│   ├── DiagramLightbox.tsx    # Enhanced Mermaid viewer (zoom / fit / actual size)
│   ├── TableOfContents.tsx    # Legacy TOC component (the archive page builds its sticky TOC from extracted headings)
│   └── NewsFeedInteractive.tsx# Interactive feed + direct-to-S3 upload simulator for the 3 feed notes
└── studio/
    ├── StudioApp.tsx          # Routes, mock state, search shortcut, page titles; structured-reference / full-notes split
    ├── router.ts              # Hash routes: `/map`, `/reference/:id`, `/notes/:id`; legacy topic hashes; deep links
    ├── progress.tsx           # Progress store, SRS scheduling, readiness selectors
    ├── content.ts             # Enriches raw JSON content; joins the bank; studio/archive split; `.md` path resolver
    ├── reference.ts           # Structured reference adapter: resolves a topic to lessons + bank questions; builds the TOC
    ├── mock.ts                # Mock question selection, scoring, answer arcs
    ├── ui.tsx                 # Inline & block markdown renderers, ProgressRing
    ├── voice-input.tsx        # Web Speech API dictation hook + scratchpad mic controls
    ├── Shell.tsx              # Pine rail, topbar, bottom nav, theme toggle; Library active on reference/notes, Learn on map
    ├── SearchPalette.tsx      # Global search: Reference (20) + Full notes (88) groups
    ├── TodayPage.tsx / LearnPage.tsx / TrackPage.tsx / LessonPage.tsx
    ├── PracticePage.tsx / RecallPage.tsx / AnswerPage.tsx
    ├── InterviewPage.tsx / MockSession.tsx
    ├── ProgressPage.tsx / LibraryPage.tsx / MapPage.tsx / ReferencePage.tsx / ArchivePage.tsx
    ├── TopicPathStrip.tsx     # "Where this sits" strip on full-notes + reference pages (stage, prev/next, prereqs, plan)
    ├── ModelAnswer.tsx / VisualBlock.tsx / icons.ts
    ├── category-meta.tsx      # Shared discipline icons, tones and blurbs (Library + Map)
    ├── curriculum-ui.ts       # UI adapters over the map: tones, topic links, practice-plan pills/details
    ├── types.ts               # Content + progress types
    ├── studio.css             # Design tokens, base design system, core page styles
    ├── recall-answer.css      # Recall + Answer lab styling (override layer)
    ├── mock-progress.css      # Mock room + Progress styling
    ├── library-reader.css     # Library shelf (108 topics / 7 disciplines) styling
    ├── reference.css          # Structured reference reader + sticky TOC styling
    ├── archive-reader.css     # Full-notes page shell + restored dark reading slab styling
    ├── map-path.css           # Learning map + "where this sits" path strip styling
    └── responsive-core.css    # Responsive rules for shell and core pages
src/content/
├── tracks.json                # Track metadata, modules, lesson order
├── tracks/{dsa,lld,hld,ai,frontend}.json  # Lessons, checks, cards, lenses, questions
└── questions.generated.json   # Extracted AI question banks (73 questions)
scripts/
├── validate-content.mjs       # Schema, references, duplicates, pinned counts, key allow-lists, hybrid shelf invariants
├── validate-lld-notes.mjs     # Editorial checks for the five refined LLD notes (sections, links, code tabs, appendix round-trip)
├── validate-hld-notes.mjs     # HLD design-note contract + all-catalog archive link/anchor checks
├── validate-curriculum.mjs    # Curriculum map gate: 108 entries, 26 stages, prereqs, backing parity, hub-order agreement
├── derive-curriculum.mjs      # Read-only evidence report: hub orders, link graph, candidate edges, source checks
├── extract-questions.mjs      # Deterministic bank extraction script (reads scripts/sources/)
└── sources/                   # Raw AI bank markdown: extractor input AND full notes for the 2 bank topics
    ├── ai-interview-questions.md
    └── ai-production-interview-questions.md
content/                       # 105 deep-dive notes (88 restored content notes + 17 new HLD notes)
graphs/                        # Graph notes + 3 runnable implementations (cpp/py/ts)
backtracking/ binary-search/ dp/ heaps/ linked-lists/ lld/ stacks-queues/ trees/ trie/   # 32 runnable code files
docs/
├── redesign-ideas.md                   # Product ideas, hybrid rationale, roadmap
├── content-model.md                    # Authoring schema, two-layer content model, lesson map, validator rules
├── hld-design-note-standard.md         # HLD design-note editorial contract (16 sections)
├── hld-content-review.md               # HLD gap analysis (pre-expansion record; implementation in the report below)
├── hld-implementation-report.md        # HLD expansion implementation + validation record
├── qa-report.md                        # Pre-migration studio QA; historical
├── reference-library-qa.md             # Round 1 functional QA (structured-only) — historical / superseded
├── reference-library-visual-qa.md      # Round 1 visual/a11y QA — historical / superseded
├── reference-library-content-audit.md  # Round 1 content audit — historical / superseded
├── reference-library-hybrid-qa.md      # Round 2 functional QA (hybrid) — PASS, no P0/P1; P2s fixed/re-verified
├── reference-library-hybrid-visual-qa.md      # Round 2 visual/a11y QA + screenshots — PASS after fixes
├── reference-library-hybrid-content-audit.md  # Round 2 content-fidelity audit — PASS, no P0/P1
├── lld-content-brief.md                # Editorial standard for the LLD machine-coding notes
├── lld-content-refinement.md           # LLD readability pass: scope, before/after evidence, validation
├── screenshots/                        # 38 PNGs: 16 refreshed/added in Round 2 (13 refreshed + 3 new full-notes), 22 unchanged
└── legacy-readme.md                    # Archived v1 README
```

The archive is back. The full-notes layer is the deep-dive corpus — `content/` (105 notes), `graphs/` (graph notes + 3 implementations), nine runnable code sample folders (32 files), and the two AI bank sources under `scripts/sources/` (108 notes in all, 35 runnable code files; the original 91 restored notes plus 17 new HLD design notes). The legacy reader stack is restored for it: `MarkdownViewer`, `DiagramLightbox`, `NewsFeedInteractive`, `themes.ts`, the full legacy `src/index.css` (markdown, Mermaid and KaTeX styling from HEAD, with the `midnight` token block re-pointed to the studio night palette and a two-line Tailwind source-scope — `@import "tailwindcss" source(none); @source "./"; @source "../index.html";` — so only app sources and `index.html` feed utilities and docs/QA prose can never inject CSS), `src/studio/archive-reader.css` (which also remaps the slab to the studio's pine/cream dark-panel palette in day mode), and the `katex`, `highlight.js` and `mermaid` dependencies. The highlight.js theme is a local import (`highlight.js/styles/github-dark.min.css`) rather than a CDN stylesheet; `vite.config.ts` again includes `assetsInclude: ['**/*.md']` and separate `vendor-mermaid` / `vendor-highlight` chunks. The structured reader and the full-notes reader are separate components (`ReferencePage` vs `ArchivePage`) with separate stylesheets (`reference.css` vs `archive-reader.css`), so the two layers cannot break each other's layout.

### Content at a glance

- **5 tracks · 19 authored lessons · 111 recall cards · 38 lesson-linked interview questions · 73 extracted bank questions · 108 reference topics (20 studio-backed: 18 lesson-backed + 2 bank-backed; 88 archive-backed) · 35 runnable code files · 108 archive notes (91 restored originals + 17 new HLD design notes).**
- **Two content layers.** The structured studio content in `src/content/` is the source of truth for Learn, Practice, Interview and the **20 structured reference pages**: the 18 lesson-backed topics map to the 19 guided lessons (arrays carries two), and the 2 AI bank-backed topics are the reference homes of the extracted banks (48 core-bank + 25 production-scenario questions). The **108 archive notes** are the deep-dive archive — 105 `content/*.md` + `graphs/graph-notes.md` + 2 `scripts/sources/ai-*.md`; 91 originals were restored and 17 HLD design notes were added — and are not generated from the JSON.
- **LLD machine-coding field guide.** The five LLD notes (`lld-problems` + the four worked problems) are the one archive cluster edited after restore: narrative-first articles with focused Python/C++ excerpts, a walkthrough, a correctness/concurrency checklist, extensibility follow-ups, junior/mid/senior expectations, follow-up pushback, and the complete runnable files in an appendix. `npm run validate:lld` guards that structure and the appendix round-trip; the runnable files in `lld/` are unchanged.
- Authored questions belong to lessons; the AI bank adds 48 core-bank and 25 production-scenario questions with model answers, deeper notes, and (where the source has them) follow-up twists and red flags.
- The generated bank is reproducible byte-for-byte from the raw sources in `scripts/sources/`; the validator pins all 111 unique question IDs across authored + extracted content, the exact 20-topic studio ID set and the 88 archive-backed topics, every catalog note path, and the hybrid shelf counts (108/20/18/2/88).
- **Curriculum map (`src/data/curriculum.json`).** One entry for every one of the 108 topics records where it sits in a learning sequence (discipline, stage, order), what to read first (`prereqs`) and next to it (`related`), and what it needs to enter the practice loop (`practice.target`: reference/cards/drill/lesson/bank; `practice.priority`: now/next/later). It is rendered at `#/map` and in the path strip on every full-notes/reference page; it adds planning metadata only — the guided tracks and the structured-reference split are unchanged — and `npm run validate:curriculum` keeps it in step with the catalog, studio backing and the HLD/AI/LLD hub notes. `npm run derive:curriculum` prints the current backlog and the link-graph evidence behind it.

### Routes

| Route | Screen |
| --- | --- |
| `#/today` | Studio desk |
| `#/learn` · `#/learn/:trackId` | Track overview · track route |
| `#/lesson/:lessonId` | Guided lesson |
| `#/practice` | Retrieval gym hub |
| `#/practice/recall/:trackId?` | Recall session |
| `#/practice/answer` · `#/practice/answer/:questionId` · `#/practice/answer?track=:trackId` | Answer-lab lobby · single prompt · short set |
| `#/interview` · `#/interview/session` | Mock room setup · live round/summary |
| `#/progress` | Readiness & history |
| `#/library` | Reference library — 108 topics across 7 disciplines |
| `#/map` · `#/map?discipline=HLD` | Learning map — all 108 topics in 7 disciplines / 26 stages (studio-backed + full notes), filterable by backing, practice state and discipline |
| `#/reference/:topicId` | Canonical reference: structured studio reference for the 20 studio-backed topics; full-notes archive for the 88 archive-only topics |
| `#/notes/:topicId` | Full notes — the deep-dive archive — for any of the 108 topics, including studio-backed ones |
| `#:topicId` (legacy, e.g. `#arrays`, `#hld-databases`) | Opens the canonical reference route for any of the 108 topics |

Unknown lesson, track, question, reference and full-notes URLs render a designed not-found state with working back links (unknown `/reference/<id>` and `/notes/<id>` both show the full-notes not-found state). Unknown legacy raw hashes are left in place and the Today desk renders. A refreshed `#/interview/session` URL with no in-memory round falls back to the mock setup.

## Content workflow

The content model has **two layers**: structured studio content, and the original full-notes archive. Full schema, resolution rules and validator invariants are in [docs/content-model.md](docs/content-model.md).

1. **Structured studio content** (`src/content/`) is the source of truth for the 19 lessons, 111 cards, 38 authored questions, 73 extracted bank questions and the **20 structured reference pages**.
2. **Full-notes archive** (`content/*.md`, `graphs/graph-notes.md`, and the two `scripts/sources/ai-*.md` bank notes) is the deep-dive prose — the full-notes layer for all 108 topics. The restored originals are preserved, not generated; the 17 new HLD design notes were authored in the HLD expansion pass. The two bank source notes are both extractor input and the full notes for `ai-interview-questions` / `ai-production-questions`.

- **Add or edit a lesson:** edit its file under `src/content/tracks/`, keep its `topicId` pointed at a catalog topic in `src/data/topics.ts`, then run `npm run validate:content`. Checks, cards, interview questions, mock pools, progress, search and the structured reference library update automatically.
- **Add or edit a full note:** each catalog topic has a `path` to its markdown note. Editing the note changes `/notes/:id` (and `/reference/:id` for archive-only topics). Notes must live under `content/`, `graphs/` or `scripts/sources/` (only the two bank sources); the validator rejects missing paths and orphan notes.
- **Add a studio-backed reference topic:** it needs backing content first — a lesson with that `topicId`, or bank questions whose required `sourceTopicId` matches it (bank-backed topics must be AI) — plus a catalog meta entry with a full-note `path`, and the note file. Studio-backed topics with no backing are rejected.
- **Add an archive-only topic:** add its entry to `TOPIC_META` with a `path` and the markdown note under `content/` (or extend `graphs/` / the bank sources), then bump the relevant pins (108 topics, 88 archive-backed, and the content/graph/bank note pin for the root you used) and run the validator.
- **Refresh the AI question bank:** edit the raw markdown in `scripts/sources/`, then run `npm run extract:questions` to rewrite `src/content/questions.generated.json`. Those same two files are the full notes for the bank topics.
- **Maintain the curriculum map:** every catalog topic has exactly one entry in `src/data/curriculum.json`, with a stage from the 26-stage registry. `backed` must match the real lesson/bank backing; `target`/`priority` are the practice backlog; `prereqs` must resolve, stay acyclic and never come later than the dependent in the same track; `related` is symmetric and disjoint from `prereqs`. Adding, removing or re-backing a topic, or moving a design between the HLD study-path buckets, means editing the map and bumping the pinned counts in `scripts/validate-curriculum.mjs` (108 entries, 26 stages, category counts 3/10/7/10/42/35/1, HLD sections 13/29, AI sections 2/4/6/4/15/4). The validator also re-checks that the HLD overview index (27 designs), the AI inference book table (14 chapters + overview, in order) and the LLD worked-problems hub (4, in order) still agree with the map. The map is additive: archive topics stay out of `tracks.json` modules until they gain a lesson or bank backing, and `npm run validate` runs it with the other gates.
- **Validator gates both layers:** the 108-topic catalog (7 categories and the full HLD/AI section maps); 108 distinct note paths that exist on disk (105 content + 1 graph + 2 bank sources) with no orphan notes; the exact 20 studio-backed ID set (18 lesson-backed + 2 bank-backed) and 88 archive-backed topics; every lesson `topicId` and bank `sourceTopicId` resolves; every catalog topic is exactly one of lesson-backed, bank-backed or archive-only; HLD/AI section membership; 19/38/73/111/111 and 48/25 counts; exact key allow-lists; no `.md` links in rendered structured prose (archive markdown may link `.md` — the reader resolves those links — and `relatedReading` is unrendered provenance and exempt); `TOPICS === TOPIC_META` parity with no mutation. Intentional growth means bumping the `EXPECTED_*` pins including 108/20/18/2/88.

One raw source line was lightly cleaned during the first migration — a dead `.md` link was removed from `ai-bank-q10.deeper[2]` in `scripts/sources/ai-interview-questions.md` — and that cleanup is preserved, so the extracted bank stays byte-identical (`SHA-256 3a3f4b12…`) even though the archive is back. The rest of the two bank notes keep their original `.md` cross-links (now resolved inside the archive), and `relatedReading` stays in the JSON as unrendered provenance.

Why two layers? Structured records let the UI pair a concept with a recall cue, an answer rubric and a question without brittle parsing — and let the structured reference render that same record for depth. The full-notes archive preserves the long-form prose, diagrams and code that the studio's 19 lessons only sample. Keeping both means the studio-native loop stays typed and connected, while the full shelf of 108 topics stays browsable; the 20 studio-backed topics bridge the two layers in both directions.

## Design system

- **Palette:** warm parchment `#f1ede2`, ink `#17241f`, signal orange `#c4471d`, deep pine `#173f33`, with per-track jewel tones (orange, gold, blue, violet, rose) and a full night-mode token set under `html[data-mode="night"]`.
- **Type:** Instrument Serif for display, Plus Jakarta Sans for interface copy, JetBrains Mono for labels, timers and numerics. Fonts load from Google Fonts with system serif/sans fallbacks (the highlight.js theme, KaTeX CSS and Mermaid are bundled locally).
- **Voice:** direct, warm, concrete, never punitive. Actions say what they do ("Start a recall session", "Say it out loud", "Reveal model answer", "Read the original full notes"); empty and error states explain the next move.
- **Motion:** restrained entrance fade/rise, ring and bar transitions, hover lifts — all disabled under `prefers-reduced-motion: reduce`.
- **Reference reading — two readers, one shelf.** The structured reference pages use the same day/night token system as the rest of the studio: a calm reading column, the shared `VisualBlock` explainers (chain, steps, compare, formula, code), `ModelAnswer` for model answers, and an "On this page" TOC that is sticky above 1240px and collapses into an expandable control at 1240px and below. The **full-notes archive intentionally keeps the restored dark focused reading slab** (`.reader-archive[data-theme="midnight"]`) inside a day/night studio header and footer: Mermaid diagrams with zoom and an enhanced viewer, KaTeX math, highlight.js code with a local GitHub-dark theme, multi-language code tabs and copy buttons, interactive checklists, tables, and a sticky "On this page" TOC with scroll-spy (hidden below 1200px, as in the legacy reader). The slab stays a dark reader in both day and night modes: `data-theme="midnight"` carries the studio night tokens in `index.css`, while `archive-reader.css` remaps the slab to the studio's pine/cream dark-panel palette in day mode (using `#ff9b75`, a lightened signal orange, for AA on pine), so the archive harmonises with the UI instead of the legacy blue/cyan theme. Mermaid nodes/labels across the flowchart, state, sequence, class, gantt and xy-chart families, syntax ink, checkboxes, the interactive feed's accent states and copy/feed chrome consume those tokens, and toggling day/night re-renders Mermaid with the matching palette. Inline/rich Markdown inside structured lesson and question copy (`**bold**`, `*italic*`, `` `code` ``, links, paragraph breaks) is still rendered with `marked`; the full notes run full Markdown through `MarkdownViewer`.
- **Accessibility:** semantic links/buttons, visible `:focus-visible` outlines, ARIA for progress rings/timers/dialogs, `aria-live` feedback in checks and reveal flows, labelled inputs, skip link, contrast-checked tokens, no colour-only status, responsive layouts from 360px upward with a fixed bottom tab bar on phones. Structured reference entries use one `h1` with logical section headings, button-based TOC jumps, and mark the correct retrieval option with the text "Correct answer" as well as styling. Full-notes pages keep a single visible `h1` in the light header (the duplicated Markdown title inside the slab is hidden), button-based TOC jumps with an active scroll-spy state, and a labelled dark slab.

## Progress & privacy

Everything learner-specific is local to the browser:

```js
// localStorage["signal:progress:v1"] — shape (abridged)
{
  version: 1,
  activeTrackId, lastLessonId,
  startedLessons, completedLessons,       // timestamps
  cardStates: { [cardId]: { ease, intervalDays, dueAt, reps, lapses, lastRating, lastReviewedAt } },
  questionAttempts: { [questionId]: { attempts, lastRating, bestRating, lastAt } },
  mockSessions: [{ id, trackId, mode, startedAt, completedAt, items, score }],
  activity: { "YYYY-MM-DD": { lessons, cards, questions, mocks } }
}
```

- Recall uses a compact SM-2 variant: `Again` → 10 min & ease −0.2; `Hard` → 12 hr for first success then a slower multiplier; `Good` → 1 day, then `interval × ease`; `Easy` → 4 days with a larger multiplier. Cards count as mastered when their latest rating is `Good` or `Easy`.
- Full-notes checklists are saved separately per topic under `topic-checklist:<topicId>` (legacy reader behaviour).
- Reset lives at the bottom of Progress behind an explicit two-step confirm.
- No analytics, accounts, or backend. Clearing site data resets everything.

## Verification notes

- **Type check:** `npx tsc --noEmit` (`npm run lint`) passes.
- **Content validation:** `npm run validate:content` passes — 5 tracks, 19/19 lessons, 38 authored questions, 111 cards; 73 bank questions; full-notes archive 108 notes (105 content + 1 graph + 2 bank sources); reference topics 108 (20 studio-backed: 18 lesson-backed + 2 bank-backed; 88 archive-backed); 0 errors / 0 warnings. Duplicate topic, track, lesson and question IDs, unknown content keys, missing note paths, orphan notes and studio/archive split drift are rejected.
- **Curriculum map validation:** `npm run validate:curriculum` passes — 108 entries across 7 disciplines / 26 stages; 20 studio (18 lesson + 2 bank) + 88 archive; pinned category counts 3/10/7/10/42/35/1, HLD section counts 13/29 and AI section counts 2/4/6/4/15/4; stage/entry order, prerequisite ordering and acyclicity, related symmetry and hub-order agreement (HLD 27 designs, AI 14 chapters + overview, LLD 4 problems); 0 errors / 0 warnings. `npm run derive:curriculum` prints the evidence and current `now`/`next`/`later` backlog; `npm run validate` runs all four gates.
- **Learning map and path strip:** `npm run lint` and `npm run build` pass. An SSR smoke render checked `#/map` for all 108 rows (20 studio-backed + 88 full notes across 26 stages), the discipline filter (`HLD` → 42 rows), the router's `#/map` and `#/map?discipline=HLD` parsing, and `TopicPathStrip` on archive-only, studio-backed and reference pages (e.g. `trees` → next *Heaps*, read-first *Linked Lists / Stacks & Queues / Recursion & Backtracking*, plan *Guided lesson · now*); the command palette includes the map action. No browser screenshot capture was run here.
- **LLD notes validation:** `npm run validate:lld` passes — five notes; 11 required h2 sections in order on each worked problem; every `.md` link and `#` anchor resolves; no dead relative `lld/*` links; Python-first code-tab pairs; no paired `$` currency/KaTeX spans, emoji, raw HTML, or hard-wrapped paragraphs in the article body; no full-source listing before the appendix; and the appendix Python/C++ blocks round-trip exactly to `lld/*.py` / `lld/*.cpp` (257/306, 253/325, 168/214, 258/281 lines).
- **HLD design-note validation:** `npm run validate:hld` passes — 27 design notes + the master framework + the overview; exactly the 16 required H2 sections per design note, NFR and traceability table headers, follow-ups, balanced code fences, and all archive internal `.md` links and same-file `#` anchors resolve; 0 errors / 0 warnings. The 27 design notes are the 10 original designs plus 17 new P0/P1 designs.
- **Bank extraction:** `npm run extract:questions` reproduces `src/content/questions.generated.json` byte-for-byte (`SHA-256 3a3f4b12…`); Round-2 functional QA re-ran it and confirmed the same hash, and `scripts/sources/` remains the extractor input and the full notes for the two bank topics. `src/content/questions.generated.json` is unchanged.
- **Build:** the current rebuild of `dist/` (190 assets, 129 JS) ships the archive: 108 raw markdown chunks, `vendor-mermaid` 3,358.95 kB (912.09 kB gzip), `vendor-highlight` 946.11 kB (316.34 kB gzip) + its 1.06 kB local GitHub-dark CSS, `vendor-react` 210.02 kB (65.45 kB gzip), `vendor-lucide` 24.37 kB (8.95 kB gzip), 16 Mermaid dynamic/runtime chunks and KaTeX fonts; entry JS `index-DExZL5oG.js` 1,260.84 kB (378.80 kB gzip), entry CSS `index-q8m7_bZK.css` 406.78 kB (70.49 kB gzip); `dist/index.html` carries the updated meta descriptions (structured studio references + full-notes archive). `assetsInclude: ['**/*.md']` bundles the 108 full-notes sources lazily; the highlight theme is local (no highlight CDN). CSS is deterministic: `src/index.css` (restored from HEAD plus a two-line Tailwind source-scope: `source(none)` + `@source "./"` + `@source "../index.html"`) feeds Tailwind only from app sources and `index.html`, so docs/QA report prose can never inject utilities (`.qa-tools/` is also gitignored and removed before hand-off). A clean build regenerates the 190-asset set and the current entry JS/CSS/`index.html`. The Round-2 QA-tested frozen builds were `index-COHZB6fM.js` / `index-VCBrpSIB.css` (first pass), the intermediate `index-DBoVRzHY.js` / `index-CjnpK6mT.css` (Addendum A) and `index-DtIMqnnY.js` / `index-BSGvsIP_.css` (post-QA addendum), all before the palette pass; the pre-LLD-refinement entry assets were `index-CSz30CDl.js` / `index-q8m7_bZK.css`, and the current entry assets are `index-DExZL5oG.js` / `index-q8m7_bZK.css`. **Parity note:** the content-audit parity table predates the post-QA Tailwind source-scope edit, the midnight-palette pass and the LLD content refinement — `src/index.css` (night tokens + studio scrollbar/checkbox details), `src/studio/archive-reader.css` (archive theme remap + diagram chrome), `src/studio/studio.css` (button/link resets moved into `@layer base` so utility text colours on feed/diagram controls win), `src/data/themes.ts` (day/night + extended Mermaid palettes), `src/components/MarkdownViewer.tsx` (Mermaid mode + diagram variables + the currency guard on inline math), `src/components/NewsFeedInteractive.tsx` (tokenized accent classes) and `src/studio/ArchivePage.tsx` (passes mode to Mermaid) are post-audit edits; the five LLD machine-coding notes and the HLD real-world design notes are the archive clusters changed after restore, and all runnable code files remain byte-identical to HEAD. `TableOfContents.tsx`, `DiagramLightbox.tsx` and the other studio pages remain unchanged outside the mic-dictation pass (`voice-input.tsx`, `AnswerPage.tsx`, `MockSession.tsx`, `recall-answer.css`).
- **Functional QA (Round 2) — PASS, no P0/P1; P2×2 both RESOLVED on the final frozen rebuild (report's Post-QA fix addendum).** [docs/reference-library-hybrid-qa.md](docs/reference-library-hybrid-qa.md) (first frozen build `index-COHZB6fM.js` / `index-VCBrpSIB.css`; post-QA addendum on `index-DtIMqnnY.js` / `index-BSGvsIP_.css`): 91/91 `/notes/<id>` routes, 91/91 `/reference/<id>` (20 structured + 71 archive), 91/91 legacy raw hashes and unknown-route not-found all resolve to the right layer/title/breadcrumb; 0 console/page/request/404/overflow errors; Library 91 items in 7 groups, 3/2/1-action matrix, filters/search/clear; 800 `.md` anchors = 797 internal (all resolve by basename) + 3 external (2 URLs); 88/91 palette topic-title Enter checks passed on the first build. **P2-1 (RESOLVED):** Enter on `C++ Fundamentals`, `Design System` and `HLD Fundamentals` landed on `#/reference/hld-process` because Reference-group hits always preceded Full-notes hits; the lead fixed `SearchPalette` to emit the group whose top match wins (Full notes first when a full-notes title outranks every Reference hit). The addendum's full 91-topic-title Enter sweep now passes **91/91** (was 88/91), and a browser re-check on the final clean build confirmed Enter opens `#/notes/cpp`, `#/notes/design-system` and `#/notes/hld-fundamentals` while `Caching`→`#/reference/hld-caching`, `Vue`→`#/notes/solid-vue3`, `bank`→`#/reference/ai-interview-questions`, `graph`→`#/notes/graphs` and `RAG`→`#/reference/ai-rag` still land correctly (0 console/page errors). **P2-2 (RESOLVED):** the first-build CSS carried 20 dead Tailwind utilities generated from class names mentioned in docs/QA report prose (404.1 kB vs clean 401.36 kB; 0 app rules missing). The root cause was Tailwind's auto-source detection scanning docs/report text — not the `.qa-tools/` build output as first hypothesized; the lead fixed it by scoping Tailwind's sources in `src/index.css` (`.qa-tools/` is also gitignored). The final clean rebuild drops the dead utility selectors with 0 app selectors missing; the addendum confirms served == independent build (same SHA-256; 4,115 rules / 1,418 class tokens, 0 served-only or fresh-only) and clean renders on Library, `/notes/arrays`, `/reference/arrays` and the three NewsFeedInteractive notes. Neither P2 affected content or routes.
- **Visual/accessibility QA (Round 2) — PASS after fixes, no open P0/P1.** [docs/reference-library-hybrid-visual-qa.md](docs/reference-library-hybrid-visual-qa.md): 76 route×viewport×theme loads, 0 console/page/request errors and 0 page overflow; 96 rendered-pixel contrast samples (2 failures + 2 selector misses in the first pass); TOC sticky/jump/scroll-spy, keyboard, skip link, theme persistence, reduced motion, Mermaid zoom/lightbox, KaTeX, code copy, task-list persistence and feed toggles verified; 0 unnamed controls at 1440 (legacy NewsFeedInteractive icon-only Share buttons at <640 remain). First pass found **P1-1** (`.archive-only-note` collapsed into 3 columns on all 71 archive-only notes at 390/360) and **P2-1** (Library active-filter chip 4.21:1 in day mode). Both were fixed by the lead and **Addendum A re-verified them on the rebuilt preview**: the note is now one copy span (390: 81.9px, 360: 100.5px, no columns/overflow, `mobile-day-full-notes.png` recaptured), and the active chip measures 5.43:1 worst-chip day / 8.73:1 night; P2-8 meta description fixed in source. Residual open P2s are legacy/non-blocking — TOC keyboard-late and hidden <1200px, 3 unnamed Share buttons <640, LLD code links (resolved by the later LLD content pass), copy-failure handling, alias document title — documented under Known limitations. The Round-2 `NewsFeedInteractive` muted-caption 3.73:1 finding was resolved by the studio-matched slab tokens (≥5.06:1 day / ≥5.26:1 night); the report's palette measurements predate the midnight-palette pass (see its palette-pass note).
- **Content-fidelity audit (Round 2) — PASS, no P0/P1 (pre-LLD-refinement record).** [docs/reference-library-hybrid-content-audit.md](docs/reference-library-hybrid-content-audit.md): this audit predates the LLD content pass and the inline-math currency guard, so its note byte-parity and 4-currency-span findings describe the pre-refinement state; the five LLD notes were later refined and the tokenizer was tightened (see notes above). At audit time: 91/91 original notes restored (88 `content/*.md` byte-identical to HEAD, graph note byte-identical, 2 bank sources moved — the only diff is the intentional q10 one-line link clean-up), 35/35 runnable code files byte-identical, 5/5 restored legacy reader files byte-identical at audit time (the later palette pass updated `MarkdownViewer.tsx`, `NewsFeedInteractive.tsx` and `themes.ts`; see the Build parity note); 19 lessons, 111 cards, 38 authored questions and 73 bank questions mapped to exactly one of the 20 studio topics; 0 orphan notes, 0 missing note paths, 0 basename collisions, 797/797 internal `.md` targets resolve (37 into the two bank notes), no missing local images/assets; 20/20 structured pages field-exact against the JSON with both Full-notes CTAs (`#/notes/<id>`) and the 91-link, 7-category footer; 0 Mermaid fallbacks/console errors on tested pages. Real KaTeX renders on 12 notes (11 HLD notes + `frontend-newsfeed`; 199 `.katex`); `ai-inference-napkin-math` contains no LaTeX (its 2 `.katex` are the F-1 false positives). P2 dispositions: **F-3** README code-link wording corrected in this pass; **F-6** content-model `.md#fragment` example and HLD archive-only counts corrected in this pass; **F-1** (currency false-positive KaTeX, 4 spans / 3 notes), **F-4** (3 pre-existing dead in-page anchors of 1,133) and the legacy reader observations are pre-existing and documented under Known limitations; **F-5** docs final pass is this pass; **F-7** validator gaps (per-category/subgroup counts, note-basename uniqueness, archive link targets, glob roots, `relatedReading` targets not statically pinned) are documented in `content-model.md` as recommended follow-ups — none fails today.
- **Round-1 QA reports — historical / superseded.** [docs/reference-library-qa.md](docs/reference-library-qa.md) (functional), [docs/reference-library-visual-qa.md](docs/reference-library-visual-qa.md) (visual/a11y + screenshots) and [docs/reference-library-content-audit.md](docs/reference-library-content-audit.md) (content fidelity + validator review) audited the structured-only intermediate state (20 topics, archive/reader removed). They carry a Round-1 superseded banner linking the Round-2 reports; their findings describe that intermediate state, not the hybrid shelf.
- **Pre-migration studio QA — historical.** [docs/qa-report.md](docs/qa-report.md) carries a pre-migration historical banner; its original studio-page findings and resolution addendum remain the record for the studio pages, while its reference-slab findings are historical context (the reader is back only for the full-notes archive, and the old Arrays Mermaid parse failure is fixed at source in `content/arrays.md`).
- **Screenshots:** [docs/screenshots/](docs/screenshots/) holds **38 PNGs total**: 16 captures were refreshed or added this round — 13 refreshed for the hybrid copy (3 Library, 3 Reference, 2 bank-reference, 5 Learn/Track) + 3 new full-notes captures (`desktop-day-full-notes.png`, `desktop-night-full-notes.png`, `mobile-day-full-notes.png`, recaptured after the P1 fix) — plus 22 unchanged studio captures. Visual QA read back all 16 refreshed/added images; 4 of them were recaptured after the fixes. The three full-notes captures were refreshed again after the midnight-palette pass, so they show the slab in the studio-matched day/night palette.

## Known limitations / good next steps

- Progress is browser-local only; cross-device sync and export are not built.
- Mock scores and answer ratings are self-assessed — no AI grading or server-side recording by Signal. The scratchpad **Dictate** mic uses the browser's Web Speech API only when tapped; recognised phrases are appended to the local scratchpad and never saved by Signal. Depending on the browser, recognition may use the vendor's remote speech service (Chrome/Edge can require a network connection and send audio to that service), so microphone permission and connectivity may be needed; Firefox has no Web Speech implementation and shows the mic disabled with a short note, while Safari uses its prefixed/limited implementation.
- **Two layers, two levels of completeness.** The 20 studio-backed topics have both a structured reference and their original full notes. The other **88 archive-only topics have no structured lessons or reference pages yet** — they are the deep-dive notes (independent legacy reading plus the 17 new HLD designs), preserved/expanded, linked from the shelf and placed in the learning map with a practice target. A target is not a taught lesson: turning an archive-only topic into a studio topic still means adding a lesson/bank backing and pinning it in the validator; until then, the shelf says so honestly on the full-notes page.
- **Practice-plan pills are targets, not features yet.** The map and path strip render every archive topic's planned target and priority (e.g. *Drill pack · now*), but that pack or lesson still has to be authored; archive topics stay out of `tracks.json` modules until they gain real lesson/bank backing, at which point their map entry flips to `studio` with a `lesson`/`bank` target and `done` priority. The map's `now` list is the recommended practice-conversion queue.
- **The full notes are the independent corpus, with editorial exceptions.** They were written and maintained alongside the studio lessons and can phrase things differently or go deeper than the structured pages; most notes are preserved as-is rather than rewritten to match. The exceptions are the five LLD machine-coding notes, rebuilt in the readability pass, and the HLD real-world design notes, which were standardized/expanded and supplemented with 17 new design notes in the HLD pass. The two bank notes keep their original cross-links. `npm run validate:hld` checks every catalog archive note's internal `.md` links and same-file `#` anchors, and `npm run validate:lld` adds the five refined LLD notes' link, anchor, code-tab and appendix contracts; factual accuracy remains the author's responsibility.
- **LLD code links are no longer dead ends.** The earlier pass linked `lld/*.py` / `lld/*.cpp` via relative paths (8 links across 4 notes), which left the hash router for `/lld/<file>` because the reader only intercepts relative `.md` and in-page `#` links. The refined LLD notes name the files as inline code, keep the complete runnable listings in the appendix, and add no relative source links; the 8 dead links are gone. The runnable files remain in the repo for local execution (35 in total: 32 root + 3 graph implementations, byte-identical to the pre-hybrid archive). There is still no in-app source-file route — run the files locally or read the appendix.
- **The bank sources are dual-purpose.** `scripts/sources/ai-interview-questions.md` and `ai-production-interview-questions.md` are extractor input and the full notes for the two bank topics; editing them changes both the extracted bank and `/notes/ai-interview-questions` / `/notes/ai-production-questions`. `relatedReading` stays in the extracted JSON as unrendered provenance, and authored `hints` are still shown only in the Answer lab / mock room nudge.
- **Validator gates shape and coverage, not truth.** `npm run validate:content` enforces the 108-topic catalog, note existence, backing, counts, allow-lists and `.md` prose rules; `npm run validate:curriculum` pins the per-category counts (3/10/7/10/42/35/1), the HLD/AI section counts (13/29; 2/4/6/4/15/4), stage and entry order, prerequisite acyclicity/ordering, related symmetry and hub-order agreement. Neither gate judges factual accuracy — that remains the author's responsibility.
- **The dark slab is intentional.** Structured pages follow day/night; full notes keep a dark focused reading slab in both themes. `data-theme="midnight"` carries the studio night tokens, and day mode remaps the slab to the studio's pine/cream/signal dark-panel palette (see Design system). The full-notes TOC is hidden below 1200px (legacy responsive behaviour); on mobile the long notes are read without an in-page TOC.
- **Legacy-reader notes (the five refined LLD notes and the HLD real-world design notes are the archive clusters changed; the other restored notes are byte-identical to the pre-migration archive, and the legacy reader is preserved apart from the palette-pass token/Mermaid changes and the inline-math guard noted above).**
  - **Currency misread as math (F-1) — resolved.** The inline math tokenizer required only a `$…$` pair, so it could read currency spans as KaTeX on `ai-inference-napkin-math` (×2), `ai-inference-system-design` (×1) and `lld-parking-lot` (×1) — e.g. `$12/hour … $8,760` or `2h × $5 = $10`. `MarkdownViewer` now requires the closing `$` not to be followed directly by a word character, which rejects those currency pairs while leaving real math like `$O(1)$`, `$n$` and `$> 500\text{ms}$` intact. Real KaTeX renders across the HLD design/fundamentals notes and `frontend-newsfeed` (the number of math spans grows as content uses it), and the LLD page no longer uses paired `$` in prose or tables at all. The guard is covered by a staff-level note in the README and by `npm run validate:lld` for the LLD notes.
  - **Dead in-page anchors (F-4) — resolved.** The pre-existing dead anchors in `hld-api-gateway`'s TOC and `graph-notes` (`#union-find`, corrected to `#union-find-disjoint-set`) were fixed; `npm run validate:hld` now checks all catalog archive notes for `.md` link targets and same-file `#` anchors, and all resolve. The original Round-2 finding is retained in the QA report as history.
  - **Legacy reader accessibility observations:** the TOC is hidden below 1200px with no mobile alternative and is late in keyboard order (after copy/Mermaid buttons); its three icon-only Share buttons at <640px have no accessible name, and the comment textarea is placeholder-only; archive alias pages (`/reference/<archive-id>`) use the document title "Reference · Signal" while `/notes/<id>` uses "Full notes · Signal"; a failed clipboard copy has no error fallback. These are P2 legacy observations reported in Round 2, not blocking the hybrid library. (The Round-2 `NewsFeedInteractive` muted-caption 3.73:1 finding is resolved by the studio-matched slab tokens: ≥5.06:1 day / ≥5.26:1 night; the legacy feed's hardcoded accent classes for like/comment were also tokenized in the palette pass.)
- **External fonts remain.** Google Fonts is still loaded from the network for the studio type; the highlight.js theme, KaTeX styles and Mermaid are bundled locally (no highlight CDN).
