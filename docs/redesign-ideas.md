# Signal — redesign ideas & product direction

> **The shift in one line:** the old site was a very good library of interview notes. Signal turns those notes into a studio that moves you through **learn → recall → rehearse → prove**, so the knowledge is still there when you're sitting in the room.

The reference notes are the asset. The redesign changes what a learner *does* with them.

## 1. What was limiting the old site

| Old behaviour | Why it underserves learning & interviews |
| --- | --- |
| A markdown file is the whole product: 79 topics in one long sidebar | Finding a page is easy; knowing what to study next, in what order, is hard. |
| Reading is the only verb | Reading builds recognition, not recall. Interviews test retrieval and explanation under time pressure. |
| Interview Q&A is buried at the bottom of long notes | The highest-value material looks like an appendix, not the point. |
| Progress = scroll percentage | Scroll depth says nothing about whether you can explain the idea or defend a trade-off. |
| 79 navigation peers compete for attention | No sense of a path, a goal, or a next best action. |
| Markdown constrains interaction | Questions, checks, flashcards and scoring can't be first-class if the page is just rendered prose. |

## 2. Product thesis: a rehearsal studio with a library attached

Signal is built around one repeatable loop, used in every track:

1. **Learn** — one short authored lesson: a mental model, three to five tight ideas, a visual explainer, and a callout where an interviewer would lean in.
2. **Recall** — pull the idea from memory before peeking. A compact four-button scheduler (`Again / Hard / Good / Easy`) sets the next review date.
3. **Rehearse** — say an answer out loud against a real prompt, compare with a model answer, then score your own delivery. Follow-up probes and red flags show what earns or loses seniority.
4. **Prove** — string prompts together under a timer in the mock room. Finish with a self-assessed score, a line-by-line review, and the next weak spot to rehearse.

Evidence from all three pillars — lessons completed, cards mastered, answers rehearsed — feeds a per-track **readiness** signal. The reference library remains underneath for depth, not as the main event.

## 3. The ideas, and what shipped

### A. Two verbs, one place: Learn and Interview

- **Guided tracks** — five ordered routes: DSA Patterns, Low-Level Design, System Design, AI Engineering, Frontend Systems. Each opens with a promise ("what you'll be able to do"), a readiness ring, and modules that say why the order matters.
- **Lessons are not pages** — each lesson is a typed record containing teaching sections, visual explainers, a mental model, an interview lens, two retrieval checks, recall cards and two authored interview questions. The UI knows the relationship between them.
- **Interview lens inside every lesson** — before the checks, the lesson turns the idea into the room: the exact prompt, why the interviewer asks it, what a strong answer signals, a spoken skeleton, and the trap. A button opens the Answer lab on that prompt.
- **Question bank as first-class practice** — the existing AI bank (48 questions) and production scenario bank (25 questions) were extracted into structured records with model answers, deeper notes, follow-up twists and red flags. Bank prompts appear in search and the mock room alongside authored prompts.

### B. Active recall instead of re-reading

- **Recall cards** ship with every lesson (111 across 19 lessons) and are scheduled with a compact SM-2-style algorithm. Ratings show their consequence immediately: `Again · 10 min`, `Hard · 12 hr`, `Good · 1 day`, `Easy · 4 days` for a new card.
- **Sessions are capped at 8 cards** so a 111-card deck never becomes a marathon. Remaining due cards wait in the next session; "Review anyway" serves a free-review deck when nothing is due.
- **Scope is controllable** — review all tracks or a single track.

### C. Answer lab: turn reading into saying

- **Choose a track, get a short set** — three prompts, unattempted first. Search results and "Rehearse this aloud" buttons open a single prompt directly.
- **A rehearsal surface** — count-up timer, private scratchpad, optional nudge (hints, not the answer), then reveal.
- **Model answers with depth** — a spoken answer, "go deeper" notes to earn follow-ups, likely follow-up twists, and "what loses the room."
- **Honest self-scoring** — `Needs work / Almost there / Nailed it` with hints that describe behaviour, not a vague grade. Scores feed readiness and the progress view.

### D. Mock room: rehearse the whole loop

- **Pick a track and a round length** — Warm-up (3 questions · 12 min), Standard (5 · 30 min), Deep dive (6 · 45 min). AI rounds mix lesson prompts with the extracted bank.
- **A pace clock per question** — a ring shows time remaining; at zero the state is explicit ("Time's up — wrap up and reveal"), so going over is noticed rather than failed.
- **An answer arc, not a script** — while the clock runs, the aside gives a five-beat scaffold tailored to the discipline (DSA, LLD, HLD, AI, Frontend).
- **Close the loop** — reveal and compare, score each answer, get a weighted summary, a line-by-line review with per-question "Rehearse" links, and a saved history. Leaving mid-round saves nothing by design; only completed mocks count.

### E. Progress as evidence, not vibes

- **Readiness blends three pillars**: 35% lessons completed, 25% cards mastered, 40% interview answers rehearsed. The interview pillar is normalised to the core authored question set, so extra bank drilling can only help.
- **Overall readiness averages only the tracks you've put work into.** Someone preparing for one loop isn't diluted by four disciplines they never intend to interview in.
- **Three next-best moves** — the next lesson for your focus track, the due recall queue, and an answer that felt shaky (or your next prompt).
- **Seven-day rhythm, confidence breakdown, mock history**, daily plan, streak, and a self-only reset.

### F. A browsable library with depth intact

- **All 79 deep dives remain available** — searchable, filterable by discipline, grouped by AI subsection, and linked back to their studio lessons.
- **Markdown is demoted from "the product" to "the reference layer."** Reference notes open in a dark, distraction-free reading slab with a sticky table of contents, original Mermaid diagrams, code tabs and copy buttons fully intact.
- **Every lesson links to its source note; every studio-backed note links back to its lessons.** Legacy `#arrays`-style links keep working and open the reference.

### G. Visual identity & voice

- **Signal**, not another docs theme: warm parchment paper, a deep pine rail, signal-orange actions, and jewel-tone covers per track (orange, ochre, cobalt, violet, rose).
- **Editorial type** — Instrument Serif for big, human headlines; Plus Jakarta Sans for clear interface copy; JetBrains Mono for labels, clocks and numbers; an italic emphasis habit in the display face.
- **Day / night mode** designed as one token system, with the reference slab intentionally staying dark in both.
- **Copy with a point of view** — "Make it stick.", "Stop re-reading. Start retrieving.", "Say it out loud. Then compare.", "The room is quiet. Your turn." The interface speaks like a good coach: direct about the work, never punitive.
- **Command palette** (⌘K / Ctrl K) searches lessons, tracks, interview questions and reference notes from anywhere.

## 4. Content model — why move off markdown (but not throw it away)

The new primary content model lives in `src/content/tracks/*.json`; schema and authoring rules are in [content-model.md](content-model.md).

| Layer | Format | Job |
| --- | --- | --- |
| Tracks, modules, lesson order | `src/content/tracks.json` | The guided path and how readiness is scoped. |
| Lessons, checks, cards, interview lenses & authored questions | `src/content/tracks/<track>.json` | Structured learning + retrieval + rehearsal. Ships with typed shape validated by `scripts/validate-content.mjs`. |
| Question bank | `src/content/questions.generated.json` | Re-runnable extraction from the AI question banks via `scripts/extract-questions.mjs`. |
| Reference notes | `content/*.md` | Deep-dive archive: original code, tables, diagrams and Q&A. |

This hybrid is deliberate:

- **Structured native content** is what makes interview prep possible: a check knows its answer, a card knows its lesson, a question knows its track, a lens knows which prompt it explains. None of that is reliable if the page is just a markdown blob.
- **Keeping markdown as reference** preserves 45k+ lines of accumulated depth and the diagrams/code that are still valuable, instead of blocking the redesign on a risky all-at-once rewrite.
- **The migration is incremental.** Adding a studio lesson is now content work only: add it to a track JSON and a module list; it automatically appears in Learn, Recall, Answer, Mock, Progress, Library badges and search. Remaining reference-only topics can be migrated at whatever pace makes sense, or retired if they stop earning their place.

## 5. Ideas not built yet (the next horizon)

Ordered by leverage for "learning + interview" outcomes:

1. **Voice rehearsal with transcription** — let learners speak into the mic, keep the time, and show a transcript beside the model answer. Teaches pace, filler words and answer length; still no need for an AI judge.
2. **Answer diary / attempt history per question** — keep previous scratchpads and self-ratings so a learner sees how their answer evolved across attempts. Pairs naturally with the existing `questionAttempts` shape.
3. **Adaptive daily plan** — a true scheduler that budgets 15/30/60-minute sessions, weighs overdue cards and weak answer ratings, and remembers preferred tracks. Today already exposes the raw signals needed.
4. **Company/role tracks** — compose a path from existing lessons and banks for "staff AI inference", "senior backend", "frontend platforms", etc. Mostly configuration over the existing track model.
5. **Whiteboard / diagram canvas for system design** — rough boxes and arrows alongside the scratchpad, inside a mock. Even a lightweight labeled-box canvas would exercise the actual interview artifact.
6. **Spaced concept map** — a visual graph of lesson dependencies across tracks, where mastered nodes light up from evidence. Helps learners see transfer (e.g. caching → CDN → KV cache → prefix caching).
7. **Calibration dashboard** — correlate self-ratings with answer length, time on clock, and later re-attempts; nudge overconfident or underconfident learners.
8. **Shareable readiness summary** — export a private, self-assessed snapshot (lessons, mastered cards, recent mocks) for a mentor or accountability partner. Needs care to stay honest, not a vanity score.
9. **AI-assisted feedback only where it earns trust** — e.g. a rubric-guided critique of a spoken answer with citations to the lesson's "listen for" list, always shown beside the human-authored model answer and never treated as ground truth.
10. **Career-stage playlists** — the existing Principal Engineer material suggests a "staff-level scope" lane combining HLD, LLD, AI system design and behavioural stories.

## 6. Product principles & guardrails

- **Retrieval first, not content volume.** Every new lesson must include checks, cards and at least one interview prompt; a lesson without a rehearsal surface is unfinished.
- **No fake precision.** Scores are explicitly *self-assessed*. The product never implies an AI interviewer graded you. "Needs work" is framed as a prompt for another pass, not a verdict.
- **Evidence over streak vanity.** The streak is a nudge; readiness is the headline. A learner who reads all day but recalls nothing gets no recall credit.
- **Self-paced, local-first, no account.** Progress lives in `localStorage` under `signal:progress:v1`; clearing it is explicit and explained. Export/sync would be the next step if Signal moves beyond a personal tool.
- **Accessible by construction.** Semantic buttons/links, keyboard-operable checks and ratings, visible focus rings, `aria-live` feedback, reduced-motion support, contrast-checked text tokens, 44px+ primary targets on mobile, no colour-only states.
- **Calm over crowded.** The home screen answers three questions: where do I pick up, what are today's three reps, and where am I headed? Everything else waits.

## 7. How to measure whether it works

- **Recall health:** percentage of due cards answered `Good`/`Easy` on first try; share of cards eventually reaching `Easy`.
- **Answer confidence:** distribution of self-ratings over time, and re-rating improvement on the same prompt after 48–72 hours.
- **Mock completion:** share of started mocks completed (the current exit-mid-round drops are a useful signal).
- **Balance:** lessons completed vs cards mastered vs answers rehearsed. A healthy learner has all three moving; a heavy reader with an empty recall/answer column is the key anti-pattern Signal exists to expose.
- **Next-session return:** whether the "One answer stronger" and plan CTA bring people back the following day.

## 8. Notes for whoever continues

- Implementation lives under `src/studio/`; content under `src/content/`; validators and extraction under `scripts/`.
- The legacy reader is intentionally reused (`src/components/MarkdownViewer.tsx`) and scoped inside `.reader-archive`; its dark tokens and Mermaid/Highlight/code-tab post-processing stay intact.
- `scripts/validate-content.mjs` is the gate for every content change. Run it before building.
- The extracted bank is reproducible: `npm run extract:questions` rewrites `src/content/questions.generated.json`.
- Screenshots used during the build are in `docs/screenshots/` (desktop day/night, mobile, recall/answer/mock states).
