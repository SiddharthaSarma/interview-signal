# Signal — Interview Studio

**Learn it. Say it. Own it.**

Signal is an interview studio built for engineers preparing across DSA, low-level design, system design, AI engineering and frontend systems. It turns a large library of notes into a guided loop: **learn one idea → recall it from memory → say an answer out loud → prove it under a clock**.

> **Redesigning from the old notes site?** Read [docs/redesign-ideas.md](docs/redesign-ideas.md) for the product thesis, every idea shipped, the content-model rationale, and what's next. The archived v1 README is in [docs/legacy-readme.md](docs/legacy-readme.md).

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
| `npm run validate:content` | Validates all structured lessons, checks, cards, questions and bank links. |
| `npm run extract:questions` | Re-extracts the AI question banks into `src/content/questions.generated.json`. |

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
- a **go deeper** link to the original reference note and recall/practice shortcuts.

### Practice — the retrieval gym

- **Recall** — spaced-repetition cards drawn from the lessons (111 cards). A session serves up to **8 due cards**; rate each `Again / Hard / Good / Easy` and see the next interval on the button. Free review is available when caught up. Scope by track or all tracks.
- **Answer lab** — start a three-question set for a track, or open any specific question from search/link. Count-up timer, private scratchpad, optional nudge, reveal, then model answer + deeper notes + likely follow-ups + red flags + honest self-scoring.
- **By-track table** showing recall coverage, answer coverage and readiness; links into each workout.

### Interview — the mock room

- Choose a track and a round: **Warm-up** (3 Qs · 12 min), **Standard** (5 Qs · 30 min) or **Deep dive** (6 Qs · 45 min).
- AI rounds draw a mix of lesson-linked prompts and extracted bank prompts.
- Each question has a **pace clock ring**, scratchpad, optional nudge and a discipline-specific **answer arc** in the aside. At zero the UI says time's up — wrap up and reveal.
- Score each answer `Needs work / Almost there / Nailed it`; finish to a self-assessed score, a per-question review with "Rehearse" links, and saved history. Completed mocks update answer confidence and readiness. Leaving mid-round saves nothing.

### Progress — evidence over vibes

- Readiness blends **lessons completed (35%)**, **cards mastered (25%)** and **answers rehearsed (40%)**, with interview credit capped against the core authored question set (extra bank practice can only help).
- Overall readiness averages only the tracks you've actually put work into.
- Three **next best moves**, a seven-day rhythm chart, answer-confidence breakdown, mock history, and an explicit local-progress reset.

### Library & Reference — the long shelf

- All **79 reference notes** across Basics, DSA, LLD, Frontend, HLD, AI and Career. Search, discipline filters, and AI subsection grouping.
- Studio-backed topics show both **"Study lesson"** and **"Read notes"** actions; the reference page links back to every guided lesson for that topic.
- Reference notes live inside a dark, focused reading slab that preserves the original Markdown rendering: syntax-highlighted code, multi-language tabs, copy buttons, Mermaid diagrams with zoom/lightbox, interactive checklists, and a sticky "On this page" table of contents.
- Old-style hash links (`#arrays`, `#ai-rag`) still open the right reference note.

### Command palette

Press **⌘K / Ctrl K** (or use the search pill) to search lessons, tracks, interview questions and reference notes. Arrow keys move, Enter opens, Escape closes and returns focus.

## Architecture

```
src/
├── App.tsx                    # Renders the new Signal studio
├── main.tsx                   # Entry; imports legacy base CSS + studio stylesheets
├── data/topics.ts             # Reference-note catalog + lazy markdown loading
├── components/                # Legacy reference reader (MarkdownViewer, DiagramLightbox…)
└── studio/
    ├── StudioApp.tsx          # Routes, mock state, search shortcut, page titles
    ├── router.ts              # Hash routes; legacy topic hashes; deep links
    ├── progress.tsx           # Progress store, SRS scheduling, readiness selectors
    ├── content.ts             # Enriches raw JSON content; joins the question bank
    ├── mock.ts                # Mock question selection, scoring, answer arcs
    ├── ui.tsx                 # Inline & block markdown renderers, ProgressRing
    ├── Shell.tsx              # Pine rail, topbar, bottom nav, theme toggle
    ├── SearchPalette.tsx      # Global search
    ├── TodayPage.tsx / LearnPage.tsx / TrackPage.tsx / LessonPage.tsx
    ├── PracticePage.tsx / RecallPage.tsx / AnswerPage.tsx
    ├── InterviewPage.tsx / MockSession.tsx
    ├── ProgressPage.tsx / LibraryPage.tsx / ReferencePage.tsx
    ├── ModelAnswer.tsx / VisualBlock.tsx / icons.ts
    ├── types.ts               # Content + progress types
    ├── studio.css             # Design tokens, base design system, core page styles
    ├── recall-answer.css      # Recall + Answer lab styling (override layer)
    ├── mock-progress.css      # Mock room + Progress styling
    ├── library-reader.css     # Library + Reference reader slab
    └── responsive-core.css    # Responsive rules for shell and core pages
src/content/
├── tracks.json                # Track metadata, modules, lesson order
├── tracks/{dsa,lld,hld,ai,frontend}.json  # Lessons, checks, cards, lenses, questions
└── questions.generated.json   # Extracted AI question banks (73 questions)
scripts/
├── validate-content.mjs       # Schema, references, duplicates, counts
└── extract-questions.mjs      # Deterministic bank extraction script
content/                       # Reference deep-dive markdown (79 notes) + original assets
docs/
├── redesign-ideas.md          # Product ideas, rationale, roadmap
├── content-model.md           # Authoring schema + lesson map
├── screenshots/               # Curated desktop day/night + mobile captures
├── qa-report.md               # Independent QA findings + resolution addendum
└── legacy-readme.md           # Archived v1 README
```

### Content at a glance

- **5 tracks · 19 authored lessons · 111 recall cards · 38 lesson-linked interview questions · 73 extracted bank questions · 79 reference notes.**
- Authored question count includes 38 questions tied to lessons; the AI bank adds 48 core-bank and 25 production-scenario questions with model answers, deeper notes, follow-up twists and red flags.
- The generated bank is reproducible byte-for-byte from the source notes; the validator checks all 111 unique question IDs across authored + extracted content.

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
| `#/library` · `#/reference/:topicId` | Reference library · deep-dive reader |
| `#:topicId` (legacy, e.g. `#arrays`) | Opens that reference note |

Unknown lesson/reference/track/question URLs render a designed not-found state with working back links. A refreshed `/interview/session` URL with no in-memory round falls back to the mock setup.

## Content workflow

The primary learning content is **structured JSON**, not Markdown. Full schema and fixed lesson mapping are in [docs/content-model.md](docs/content-model.md).

- **Add or edit a lesson:** edit its file under `src/content/tracks/`, run `npm run validate:content`. Checks, cards, interview questions, mock pools, progress and search update automatically.
- **Reorder or rename tracks/modules:** edit `src/content/tracks.json` and keep the mapped lesson ids intact.
- **Refresh the AI question bank:** `npm run extract:questions` → `src/content/questions.generated.json`.
- **Reference notes:** still plain Markdown under `content/` (plus `graphs/graph-notes.md`). Legacy rendering pulls diagrams, code highlighting and tabs from existing dependencies.

Why the hybrid? A typed content record lets the UI pair a concept with a recall cue, an answer rubric and a question without brittle parsing. Markdown remains as the deep archive because 45k lines of code, tables and Mermaid diagrams are worth preserving while the studio layer grows. See the ideas doc for the planned migration path.

## Design system

- **Palette:** warm parchment `#f1ede2`, ink `#17241f`, signal orange `#c4471d`, deep pine `#173f33`, with per-track jewel tones (orange, gold, blue, violet, rose) and a full night-mode token set under `html[data-mode="night"]`.
- **Type:** Instrument Serif for display, Plus Jakarta Sans for interface copy, JetBrains Mono for labels, timers and numerics. Fonts load from Google Fonts with system serif/sans fallbacks.
- **Voice:** direct, warm, concrete, never punitive. Actions say what they do ("Start a recall session", "Say it out loud", "Reveal model answer"); empty and error states explain the next move.
- **Motion:** restrained entrance fade/rise, ring and bar transitions, hover lifts — all disabled under `prefers-reduced-motion: reduce`.
- **Accessibility:** semantic links/buttons, visible `:focus-visible` outlines, ARIA for progress rings/timers/dialogs, `aria-live` feedback in checks and reveal flows, labelled inputs, skip link, contrast-checked tokens, no colour-only status, responsive layouts from 360px upward with a fixed bottom tab bar on phones. Verification included computed-contrast checks on key pages in day/night, overflow checks at 1440/1280/1024/390/360, and keyboard/escape/focus handling for search and the mobile drawer.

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
- Reset lives at the bottom of Progress behind an explicit two-step confirm.
- No analytics, accounts, or backend. Clearing site data resets everything.

## Verification notes

- `npm run lint` (`tsc --noEmit`) passes.
- `npm run validate:content`: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards, 73 bank questions; 0 errors / 0 warnings; duplicate IDs rejected across all sources.
- `npm run build`: production build completes (Mermaid/highlight chunks split via Vite manualChunks; the reference reader is lazy-loaded per topic).
- Browser-tested with headless Chromium (Playwright): Today → track → lesson solve both checks with wrong-answer retry → complete → next; recall cap at 8, all four rating intervals, summaries, caught-up free review, track scoping; answer sets/single/skip/hints/timers/bank paragraph rendering/summaries; mock setup, countdown, reveal, scoring, summary, mid-round exit not saving, refresh redirection; seeded Progress across views; Library search/filter and Reference rendering/TOC; command palette keyboard; legacy hash; day/night persistence; mobile topbar, drawer, bottom nav and no root horizontal overflow at 360/390/1024/1280/1440.
- Curated screenshots are in [docs/screenshots/](docs/screenshots/) (desktop day/night + mobile day).
- An independent QA pass is recorded in [docs/qa-report.md](docs/qa-report.md), with a resolution addendum for every finding fixed after the report.

## Known limitations / good next steps

- Progress is browser-local only; cross-device sync and export are not built.
- Mock scores and answer ratings are self-assessed — no speech/transcription or AI grading.
- Deep dives still live only in Markdown; the library links them as reference, and studio lessons cover the 19 highest-leverage topics rather than all 79 notes.
- Reference notes were originally written and maintained independently; content accuracy and freshness remain the author's responsibility. `npm run validate:content` enforces shape, not factual truth.
- The AI bank's 48 core + 25 production prompts are extracted with their source caveats (mixed question lengths, occasional label ranges like "5–7 min" preserved as `minutesLabel` alongside numeric pace values). See the extractor's final report in git/PR discussion for details.
