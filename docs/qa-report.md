# Signal redesign — independent QA report

**Date/time:** 21 Dec 2026, ≈20:05–20:36 IST
**Target:** http://localhost:3000 (live Vite dev server, hash routes)
**Tester:** `qa-studio` (independent QA)
**Deliverable:** this report only. No source or CSS was edited.

## Environment and method

- macOS host, Node v26.13.1, Chromium via Playwright from `/Users/sidsiri/.npm/_npx/705bc6b22212b352/node_modules/playwright/index.mjs` (headless).
- Viewports: **1440×1000, 1024×900, 390×844, 360×780** (device scale factor 1).
- Route sweeps used a fresh browser context per viewport; functional flows used fresh contexts / fresh `localStorage`; Progress and caught-up Recall used explicit `signal:progress:v1` seeds.
- Evidence is DOM / computed-style / bounding-rect / `scrollWidth` / `scrollHeight` / computed-colour contrast plus localStorage assertions. Screenshots were captured for the record at `/tmp/qa-signal/shots/` (not visual claims — no claim below relies on looking at an image).
- Console capture included `console.error`, `console.warn`, and `pageerror` on every route.
- **Live-file notice:** `src/studio/recall-answer.css` appeared at **20:04** and `src/main.tsx` was edited to import it at **20:05**, while this QA was already running. All measurements below are from **after** the import, i.e. with the dedicated Recall/Answer CSS loaded and computed styles confirming it (e.g. `.recall-card` background `rgb(255,253,248)`, padding `32px 38px 36px`; `.answer-card` padding `30px 36px 34px`). The pre-delivery fallback-only state was not snapshotted, so this report does **not** make claims about fallback-only styling.
- Time-up in the mock room was reached with a test-only accelerated `setInterval`; all other timing was real.

## Flow summary

| # | Flow | Result | Evidence / notes |
|---|---|---|---|
| 1 | Today → resume lesson → wrong answers → retry → mark complete → next CTA → progress numbers | **Partial (1 logic bug)** | Two-pointer checks behave correctly: wrong option gives `.feedback.is-wrong` + “Not quite — try again.”, check tally stays `0/2`, `.finish-actions button.btn-ink` remains disabled; retry marks `.is-correct`, tally `2/2`, button enabled. Complete writes `completedLessons['two-pointers']`, `activity[today].lessons = 1`, `lastLessonId='two-pointers'`; finish card CTA is `Next: Sliding window: a range that never looks back` → `#/lesson/sliding-window`. Today shows 1/3 plan done, Learn shows DSA `1/4`, Progress shows 9%, lessons `1/19`. **Bug:** Today then marks the *next, unread* lesson as DONE (see P1-1). |
| 2 | Recall: session cap, reveal, Again/Hard/Good/Easy intervals & schedule, summary, caught-up, Review anyway, scope pills | **Pass (with non-blocking observations)** | Fresh `/practice/recall`: `CARD 1 OF 8`; reveal shows Again `10 MIN`, Hard `12 HR`, Good `1 DAY`, Easy `4 DAYS` (accessible names e.g. `Again: I couldn’t recall it. Next review in 10 min`). Rating 8 cards with `[again, hard, good, easy, good, hard, easy, good]` produced summary stats `8 cards reviewed / 5 solid recalls / 3 coming back soon / 2 instant`, 8 summary rows with `next in 10 min`, `next in 12 hr`, `next in 24 hr`, `next on Fri, Dec 25`, etc. Stored deltas match `10 min`, `12 hr`, `1 day`, `4 days` exactly (0 mismatches); `activity.cards=8`; no console issues. Subsequent sessions continued to serve 8 cards (observed sessions 1–5 each rated 8). Seeded all **111** cards future-due → `/practice/recall` shows “You’re caught up.”, “The next cards return on Fri, Dec 25.”, actions `Review anyway`, `Back to practice`, `Try a mock instead`. `Review anyway` → `CARD 1 OF 8`; skipping all 8 → “You skipped through — no harm done.” with zeros and no dead-end actions. Six scope pills measured: `All tracks` active on `/practice/recall`; AI pill measured live only via href; see Gap note. |
| 3 | Answer lab: lobby, 3-question set, single question, hints, skip, scratchpad, timer, reveal, score, summary, attempts, long production bank Q, `/practice/answer?track=ai` | **Pass (1 copy bug)** | Lobby: 5 track cards, `38 lesson-linked prompts`, `73 bank questions`, `0 rehearsed`. AI card `#/practice/answer?track=ai` opens 3-question set (`QUESTION 1 OF 3`). Scratchpad accepts/retains text within attempt then clears on advance; hint button `aria-expanded` false→true→hidden and `.answer-hints` count 0→1→0; timer `00:01`→`00:02` after 1.35 s, freezes `00:02`→`00:02` after reveal; model answer, 3 score buttons visible; after score Q1→Q2 with timer reset `00:00`. Scored Q1 `nailed`, Q2 `almost`, skipped Q3 before scoring: summary `2 answers rehearsed / 1 nailed / 1 almost / 0 needs work / 00:03`, `1 question skipped and left unattempted`, 2 rows; storage has exactly `q-rag-in-production-1` and `q-rag-in-production-2`, each `attempts:1`, and `activity.questions=2`. No timer increments after reveal. Single `/practice/answer/ai-production-q1`: full 411-char prompt rendered (no clipping; e.g. prompt height 306 px at 1440, 330 px at 360, `scrollWidth == clientWidth`); after reveal `.model-answer-text .rich-blocks p` = **7 paragraphs**, `display:block`, 7 `<strong>` runs, text box height 762 px at 1440 and 1281 px at 390 with `scrollHeight == clientHeight`; no descendant clipped by `.model-answer` at 1440/1024/390/360; doc scroll width equals viewport. Scoring `again` wrote attempt `{attempts:1,lastRating:'again',bestRating:'again'}`. **Copy bug:** single-question summary CTA says `Try a AI set of three` (P2-2). |
| 4 | Mock room: AI warm-up (3 Qs), DSA standard, countdown, time-up, finish/score, summary, recording, recent mocks, leave mid-round, direct/refresh `/interview/session` | **Pass (1 copy bug)** | AI Warm-up started `QUESTION 1 OF 3`, timer `04:00`→`03:58` over 1.4 s; timer pauses after reveal; 3 reveals/scorings produce summary score `83 / 100`, stats `2 nailed / 1 almost / 0 needs work / 3 answers delivered / 00:05 time`, 3 `.mock-review-row`s, actions `Back to the mock room`, `Rehearse the weak spot`, `See your readiness`. Storage gained one mock (`trackId:'ai', mode:'quick', items:3, score:83`), `activity.mocks=1`, 3 question attempts updated; Progress shows `3 rehearsed`, `MOCKS 1 done`, history `AI Engineering · Warm-up · 3 answers · 83 /100`; Mock room shows `1 MOCKS REHEARSED`, `83 AVG SELF-SCORE`, one recent row. DSA Standard started `QUESTION 1 OF 5`, `ROUND CLOCK 00:00 / 30:00`, pace timer `06:00`. `Leave mock` mid-round returns to `#/interview`; mocks count stays 1 and activity stays `mocks:1` (not saved). Direct navigation and fresh-page load of `/#/interview/session` both redirect to `#/interview` (“The room is quiet. Your turn.”). Accelerated clock reached time-up: `.mock-timeup` status “Time’s up for this prompt — finish your sentence, then stop the clock and reveal the model answer…”, reveal button text `Finish & reveal model answer`. No console errors. **Copy bug:** `1 answers` in Progress history / recent mocks (P2-3). |
| 5 | Progress with seeded data: overflows, next moves, week bars, recent mocks, reset cancel/confirm | **Pass (1 copy bug)** | Seed: 7 active days, 2 completed lessons, 8 answer attempts, 2 mocks, active AI. Week chart aria `Tue 9, Wed 11, Thu 8, Fri 7, Sat 7, Sun 6, Mon 4` (52 reps); all 7 `.week-bar`s non-zero measured heights **101, 123, 90, 79, 79, 68, 44 px** (style heights 82%,100%,73%,64%,64%,55%,36%); segments include lesson/answer/recall/mock. Next moves rendered 3 cards with live links. Recent mocks showed AI Standard `70 /100` and DSA Warm-up `30 /100`; hero stats correct. No horizontal page overflow at 1440 (`scrollWidth 1440`). Reset: first click arms `.reset-confirm` text `Clear all lessons, card ratings, answers and mocks? Yes, reset Cancel`; **Cancel** removes confirm and preserves 2 completed lessons + 2 mocks; re-arm then **Yes, reset** writes empty state (`completedLessons:{}`, `mockSessions:[]`, `activity:{}`) and UI drops to `0 %`, `Not started`, “You haven’t taken a mock yet.” **Copy bug:** `1 answers` for the DSA Warm-up row (P2-3). |
| 6 | Library search/filter/actions; Reference Markdown/Mermaid/code/tables/TOC/links/hash redirects | **Partial (1 content bug; see gaps)** | Library: 79 notes; search `caching` → 1 `Caching`; search + `AI` → 0 with empty state; `Clear filters` restores 79 and empties input; `DSA` filter → 10 items; no-match query → `.library-empty` “Nothing on the shelf matches that…” with Show all notes. Topics with both actions exist in DOM (Arrays, Binary Search, Dynamic Programming, OOP, SAP, Rate Limiter, News Feed, Autocomplete). Reference `arrays`: 10 tables; overflowing mobile tables are scroll containers (`display:block; overflow-x:auto`) and programmatic `scrollLeft` moved them (390: 0→66 px; 360: 0→96 px; ai-ml 390: 0→156 px; ai-rag 360: 0→102 px) while the **page itself does not scroll horizontally**; right edge stays inside viewport (`table` rect right 359 at 390, 329 at 360). Desktop TOC sticky at `top:94px`, 18 links; clicking `Memory Layout & Indexing` scrolled to `scrollY 2359`. **Bug:** one Mermaid block on Arrays fails (P2-1). |
| 7 | Cmd/Ctrl+K palette: open, search, arrows, Enter, Escape, focus return, mobile icon | **Pass** | At 390: tapping `.search-trigger` opens `.palette` (374×327), input focused (`Search lessons, questions, and reference notes`); typing `RAG` → 10 results; `ArrowDown` moved active from `RAG that survives production` to `Rate limiter: pin the promise, then pick the algorithm`; `Enter` closed palette and routed `#/today`→`#/lesson/rate-limiter` (h1 correct), focus on `.search-trigger`; `Meta+K` reopens with input focused; no-match shows “No matches for ‘zzzznoresult’…”; `Escape` closes and focus returns to `.search-trigger` (verified `document.activeElement === .search-trigger`). |
| 8 | Mobile rail drawer, bottom nav active, horizontal scroll, tapping sizes, topbar fit | **Pass on drawer/active/overflow; P2 target sizes** | At 390: `.topbar` 390×64; `.topbar-context` display:none; menu 34×34 at x10, actions group x264–376, no overlap with menu/left. Drawer opens `.rail.is-open` 300×844 at x0 with `.rail-backdrop`, `body.style.overflow='hidden'`, menu `aria-expanded=true`; Escape closes, removes backdrop, restores body overflow, `aria-expanded=false`; clicking Practice link routed `#/practice` and closed; backdrop click closes. Bottom nav active: Today→Today, Learn/lesson→Learn, Practice/recall/answer→Practice, Interview→Interview, Progress→Progress; Library/Reference→**none active**. No route at 1440/1024/390/360 had `documentElement.scrollWidth > innerWidth` (all 16 swept routes at each viewport; only sub-elements intentionally scroll inside clipped containers). Topbar overlap check found 0 overlaps at all four viewports. Tap sizes: topbar controls at 390 are 34×34 (`.topbar-menu`, `.streak-pill`, `.topbar-theme`) and 36×36 (`.search-trigger`), rail primary rows 43 px high; WCAG 2.5.8 AA 24×24 is met, Apple 44×44 is not (P2-5). |
| 9 | Console errors / React key warnings / broken links / dark mode persistence / reader slab | **See gaps + P2-1** | All 16 routes × 4 viewports: **no `console.error`, no `pageerror`, no React key warning**. Only warning: Mermaid parse error on `/reference/arrays` at all viewports (P2-1). Dark mode, raw `#arrays`, `#nonsense`, `.md` cross-links and back link are covered in the addendum below. |

## Prioritized issues

### P0
None found in the exercised flows.

### P1

#### P1-1 — Today’s “Today’s rehearsal” checklist marks the next, unread lesson as DONE

- **Route / viewport:** `/today` (`#/today`), reproduced at 1440×1000; layout/logic is viewport-independent (same DOM at 390/360).
- **Precondition:** fresh progress; complete only `two-pointers` from Today → lesson (storage: `completedLessons={two-pointers}`, `lastLessonId='two-pointers'`, `activity[today].lessons=1`), then return to Today.
- **Observed:** Today’s resume card correctly advances to `Sliding window: a range that never looks back` (`#/lesson/sliding-window`, “Start lesson”), and plan count shows **`1 of 3 reps done today`**. But the first checklist row reads, in full:
  `Learn one idea` / `Sliding window: a range that never looks back · 8 min` / **`DONE`**
  — rendered with `.plan-item.is-done` and `.plan-item-state` = `Done`. The only completed lesson is `two-pointers`; `sliding-window` is not in `completedLessons`, and its lesson page still requires both checks before “Mark lesson complete”.
- **Why it matters:** The checklist is the daily source of truth and explicitly says the *next* lesson is done while it is still unread. It also means a user who completes `two-pointers` and then sees the resume card for `sliding-window` is told contradictory progress (“1 of 3” and this row Done). This was confirmed directly from storage and UI text.
- **Root cause (code-level hint):** `src/studio/TodayPage.tsx` computes `const learnedDone = today.lessons > 0` and applies it to the row rendered for `resumeLesson` (`className={... learnedDone ? ' is-done' : ''}`, `{learnedDone ? 'Done' : ...}`), rather than keying that row to `state.completedLessons[resumeLesson.id]` (or showing the lesson actually completed).
- **Suggested fix:** Derive the row’s done state from the lesson it names, e.g. `const learnedDone = Boolean(state.completedLessons[resumeLesson.id])`, or render the completed lesson title when the goal is “one lesson done today”. Keep `planDone` based on today’s activity if desired, but don’t label an incomplete lesson Done. Add a regression check: after completing one lesson, Today’s “Learn one idea” row must not show the next lesson as Done.

### P2

#### P2-1 — `/reference/arrays`: one Mermaid diagram fails to render and leaves raw diagram source visible

- **Route / viewport:** `/#/reference/arrays`, at **1440×1000, 1024×900, 390×844, 360×780** (all four).
- **Selector / evidence:**
  - Console at every viewport: `[warning] Mermaid render error for diagram: Error: Parse error on line 7: ... subgraph Bounds[""] direction ... Expecting 'TAGEND', 'STR', 'MD_STR', 'UNICODE_TEXT', 'TEXT', 'TAGSTART', got 'SQE'`.
  - DOM: **13 Mermaid source blocks** total = **12 rendered** `.mermaid-wrapper` / `.mermaid-canvas` / `svg` plus **1 still-unwrapped visible `pre > code.language-mermaid`**; measured `rect 672×212`, visible (`offsetWidth` non-zero), text begins `flowchart TD subgraph Arr["nums = [1, 3, 3, 3, 5, 7] target = 3"] direction LR A1["1"] --- A2["3"] ...` and contains `subgraph Bounds[""]`.
  - No `.mermaid-error` message is surfaced in the page; the user just sees a raw code block among rendered diagrams.
  - Other reference routes tested (`/reference/ai-rag`, `/reference/ai-ml-fundamentals`) logged no Mermaid warning.
- **Suggested fix:** Find the failing diagram in the Arrays Markdown source (the `subgraph Bounds[""]` block) and correct its Mermaid syntax / quote handling so it parses as the other 12 do; then either render it or, if a diagram fails, show a designed error/fallback rather than raw Mermaid and surface the error to the content validator. Add `/reference/arrays` to a Mermaid parse smoke test.

#### P2-2 — Answer lab single-question summary CTA has an article/grammar error: “Try a AI set of three”

- **Route / viewport:** `/#/practice/answer/ai-production-q1`, after revealing and scoring the single question (summary state); observed at 1440×1000; it is a literal template string, viewport-independent.
- **Selector / text:** `.summary-actions a.btn-ink` in the `mode === 'single'` branch: `Try a AI set of three` (from `Try a {track?.shortTitle ?? ''} set of three` where `shortTitle` is `AI`). In the set summary the same action is `Choose another set`.
- **Suggested fix:** Use an article-aware label, e.g. `Try an AI set of three` (or “Start a 3-question AI set”), via a simple vowel-sound helper or explicit copy per track. Add a copy assertion for the AI single summary.

#### P2-3 — Unnatural pluralisation “1 answers” in mock history

- **Route / viewport:** `/#/progress` with seeded data (1440×1000) and `/#/interview` after a completed mock; same string generated in both. Example observed row: `DSA Patterns · Warm-up` / `Sat, Dec 19 · 1 answers · 1 min` / `30 /100`. Mock room recent row renders `... · 1 answers · 1 min on the clock`.
- **Selectors:** `.progress-mock-meta` in `ProgressPage.tsx`; `.mock-recent-meta` in `InterviewPage.tsx`. Both interpolate `{session.items.length} answers` unconditionally.
- **Suggested fix:** Use `1 answer` when `items.length === 1` (or a shared pluralise helper) in both locations.

#### P2-4 — Footer/sticky reader archive is clipped horizontally (`overflow-x: clip`), hiding scroll-chrome outside the table box; table content remains reachable

- **Routes / viewports:** `/reference/arrays`, `/reference/ai-rag`, `/reference/ai-ml-fundamentals` at 390×844 and 360×780.
- **Measured:** Tables are `display:block; overflow-x:auto` with widths fitting the reader (`328` at 390, `298` at 360) and `scrollWidth` larger than `clientWidth` (Arrays 392 vs 326; ai-ml 482 vs 326; ai-rag 398 vs 296). Programmatic / wheel scrolling inside the table works (`scrollLeft` 0→66, 0→96, 0→156, 0→102) and no table extends past `.reader-archive`'s right edge (`r.right 359` vs archive 376 at 390; 329 vs 346 at 360). However `.reader-archive` has `overflow-x: clip; overflow-y: clip`, as do its ancestors, so any scrollbar/affordance beyond the table box is clipped; the table is the scroll container itself rather than a wrapper. **Do not treat this as page overflow:** `documentElement.scrollWidth == innerWidth` on all these routes. It is a subtle mobile discoverability/affordance issue, not missing content.
- **Suggested fix (optional polish):** Wrap Markdown tables in a dedicated `.table-scroll` wrapper (`max-width:100%; overflow-x:auto; -webkit-overflow-scrolling:touch`) so the scrollbar sits inside the reader and the table box itself never exceeds its container; keep a hint/fade on horizontally scrollable tables.

#### P2-5 — Mobile primary controls are below the 44×44 recommended touch target size

- **Route / viewport:** global shell at 390×844 and 360×780 (measured at 390 on `/today`).
- **Measured:** `.topbar-menu` 34×34, `.streak-pill` 34×34, `.topbar-theme` 34×34, `.search-trigger` 36×36; open rail primary links `.rail-link` height 43 px. WCAG 2.5.8 AA minimum (24×24) is met, so this is not a WCAG failure; it is below Apple HIG / common mobile 44 px guidance and these are the main navigation actions.
- **Suggested fix:** Increase topbar hit areas to at least 44×44 (visual glyph can stay 18–20 px via padding/pseudo-element), and give rail links min-height 44–48 px. Verify at 360 that the three actions still fit beside the menu (current actions span x264–376 at 390; at 360 they have less slack — test after enlarging).

#### P2-6 — Mobile bottom navigation has no active item on Library / Reference

- **Route / viewport:** `/library` and `/reference/arrays` at 390×844 (same mapping at 360×780).
- **Observed:** `.bottom-nav-link.is-active` count = 0 and no `aria-current="page"`; all five primary routes map correctly (Today, Learn, Practice, Interview, Progress). Library is only reachable from the rail drawer, so on mobile a user on a reference note sees five tabs with none highlighted.
- **Suggested fix:** Either add Library as a bottom-nav destination (or a “More” state), or mark the nearest parent (e.g. Practice/Today) / dim Library access consistently. If intentionally excluded, document it; this is a low-severity wayfinding issue, partly subjective.

## Non-issues checked and ruled out (to prevent false alarms)

These looked like clipping in raw `scrollWidth`/`scrollHeight` sweeps but were verified as decorative overflow only, with **all interactive/text children inside** the visible card and `documentElement.scrollWidth == viewport`:

- `/today` `.resume-card` `scrollWidth 801 vs 689`, `scrollHeight 572 vs 414` → only `.resume-orbit` (decorative, absolute) exceeds the card; no text/CTA child outside.
- `/today` `.track-card` `scrollWidth 427 vs 353`, `scrollHeight 336 vs 228` → `offscreen:[]`; pseudo-element decoration only.
- `/lesson/rag-in-production` `.mental-model` `scrollHeight 223 vs 153` → no child outside; decorative pseudo only.
- `/practice/recall` `.recall-card` `scrollWidth 1068 vs 958` at 1440 / `470 vs 360` at 390 → no child outside; pseudo-element decoration only.
- `/learn` `.learn-track-cover`, `/learn/ai` `.track-hero-orbit`, `/practice` `.mode-answer-orbit`, `/progress` `.progress-hero-orbit` → decorative only.
- `/interview` `.mock-start-bar` raw `scrollHeight 246 vs 126` at 1440; `460 vs 340` at 390/360 → all children (summary, eyebrow, title, meta, `.mock-start-btn`) lie inside the bar; the extra extent is decorative pseudo/orbit, **not** a clipped CTA. At 390 the 284×44 button is fully inside the bar (bar top 1390→1730; button 1666→1710).
- Answer reveal `.model-answer`: earlier mid-animation-looking width anomaly was gone at settle; settled 1440 measurement is x409 width 886 (left 409, right 1295), text 740 px wide, no clipped children, doc scroll width 1440. At 390 model is x30 w330 and text 298 px wide; at 360 x30 w300 / text 268 px; all 7 paragraphs present, no clipping.
- `/practice/answer/ai-production-q1` and reference code blocks: horizontal scrolling is intentional (`overflow:auto`, code scrolls inside `pre`), and does not make the page scroll horizontally.

## Subjective / product observations (not defects unless product decides otherwise)

- The Today checklist conflates “one lesson done today” (a daily goal) with “this lesson is complete”; besides the concrete P1-1 label bug, consider showing the lesson actually completed or a generic “Lesson done today” with a check, rather than checking the next lesson’s title.
- Skipping in Recall leaves every skipped card due, which is clearly disclosed (“No penalty for skipping — it stays due.”); the free-review skip-all summary has 0 rows and only links back to Practice/Progress/mock. No dead end; copy is clear.
- In Recall, rating buttons show interval in compact uppercase (`10 MIN`, `12 HR`, `1 DAY`, `4 DAYS`) while summary rows show `next in 10 min`, `next in 24 hr`, `next on Fri, Dec 25`; formats differ but both are unambiguous. No issue.
- Answer lab Q2/Q3 timer starts at 00:00 on each question; the single-question summary “Try a AI set…” issue is copy only. The `.answer-card` little “You spoke for 00:02” comes from timer seconds at reveal, correctly paused.
- Bottom-nav missing Library highlight (P2-6) and 34–36 px topbar targets (P2-5) are partly design judgment; WCAG AA target size is met and no page overflow/overlap was detected.
- On mobile the reference TOC is hidden (not clickable at 390/360); desktop sticky TOC works at 1440. If mobile readers are expected to have in-page TOC, that is a follow-up, but hiding it is a plausible responsive choice.

## Gaps / not fully exercised before this report was written

The lead requested the report on disk immediately; the following are explicitly **not** claimed as passed until the addendum below is filled:

- Raw legacy hash redirects `#arrays` and `#nonsense`; `.md` cross-link click-through; Back-to-library link click; library `Study lesson` / `Read notes` button click-through; desktop `Ctrl+K`/`Meta+K` open (same palette code was exercised on mobile at 390); AI scope pill click and review-anyway in the AI scope; Recall queue cardinality after ≥6 sessions (code slices to 8, sessions 1–5 observed 8, but a scripted loop with a 10-iteration cap was not a clean app measurement); dark-mode toggle/persistence and reader slab in night mode; computed contrast ratios for colored covers, tone-soft cards, dark lens, reader archive and recall/answer surfaces; React key warnings in flows beyond the swept initial routes.


---

## Resolution addendum — post-QA fixes (same day, later pass)

Findings above were re-checked against the final code. Fixes applied and verified with headless Chromium:

| Finding | Status | Fix / verification |
| --- | --- | --- |
| P1-1 Today plan labels the next unread lesson Done | **Fixed** | `TodayPage` now derives the first rep from lessons actually completed today. Re-test after completing only `two-pointers`: plan row reads `Two pointers, without the guessing · completed today` / `DONE` and links to that lesson; Continue card correctly advances to `Sliding window…` with `1/3` done. |
| P2-1 Arrays Mermaid `subgraph Bounds[""]` parse failure | **Fixed at source** | `content/arrays.md`: empty subgraph label replaced with `subgraph Bounds["Search bounds"]`. `/reference/arrays` now yields **13** `.mermaid-wrapper` diagrams, **0** raw `language-mermaid` blocks and no console warning/error. Only malformed diagram across all 71 Mermaid-bearing notes was this one. |
| P2-2 “Try a AI set of three” | **Fixed** | Article-aware copy: AI single-question summary now reads `Try an AI set of three`; DSA still reads `Try a DSA set of three`. |
| P2-3 “1 answers” | **Fixed** | Both `.progress-mock-meta` and `.mock-recent-meta` pluralise: verified `1 answer · 2 min` for a single-item mock; 3-item rows still say `3 answers`. |
| P2-5 Mobile topbar targets below 44×44 | **Fixed** | At ≤767px `.topbar-menu`, `.search-trigger`, `.streak-pill`, `.topbar-theme` are 44×44; at ≤380px they remain 44×44. Verified at 390, 360 and 320px: all 44×44, zero overlaps, no root overflow. Bottom-nav links are 50px high; six items fit at 320px (51px wide each). Tablet ≥768 keeps 44px menu/theme buttons and a visible breadcrumb without overlap. |
| No active bottom nav on Library/Reference | **Fixed** | Added a sixth mobile tab, `Library`, with active state on `#/library` and `#/reference/*`; five primary tabs remain unchanged on desktop rail. Verified at 390px on both routes (`Library` active; visible H1 count 1). |
| P2-4 Mobile table scroll affordance | **Accepted as-is** | Tables remain native `overflow-x:auto` scroll containers within the reader slab; content is reachable, page never overflows, and no fix was required for correctness. A dedicated wrapper/fade affordance remains a possible polish item. |
| QA-final: uncalled `paths.answer` in Answer 404/summary links | **Fixed** | Five sites now call `paths.answer()`. Missing-question 404 back link and CTA point to `#/practice/answer` and route to the lobby; multi-question summary “Choose another set” works. |
| QA-final: external `.md` links swallowed in reference reader | **Fixed** | `MarkdownViewer` now intercepts only relative/internal `.md` links. Clicking the GitHub `README.md` link on `/reference/ai-inference-engine-surgery` now leaves for `https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md`; internal `.md` links still navigate between reference notes. |
| QA-final: hints `aria-controls` pointed at absent ID; scratchpad label | **Fixed / not reproducible** | Hints panel stays in the DOM (hidden when collapsed) so `aria-controls` always resolves in both Answer lab and Mock room; verified `controlsExists=true, hidden=true` while collapsed and visible on toggle. The scratchpad's `<label for="scratchpad-…">` was present and resolves to the textarea (`ta.labels[0] = "YOUR SCRATCHPAD"`); no change needed beyond confirming. |
| QA-final: two visible H1s on reference pages | **Fixed** | The duplicate Markdown H1 inside the dark slab is hidden; light reference header is the single visible H1 (`h1:visible` count 1 on arrays/KV cache/Life of an LLM Call). Markdown's `Table of Contents` remains for in-page access. |
| Reference unknown topic shows Library, not 404 | **Accepted as-is** | `/reference/<unknown>` intentionally falls back to the library (user-friendly landing with search/filters); dedicated 404s remain for lesson, track and answer-lab routes. |
| Dark mode, legacy hashes, `.md` cross-links, contrast | **Re-verified in final pass** | Night mode persisted across reload; reader slab remains dark while shell switches to night; `#arrays` opens the Arrays reference; internal `.md` links click through; seeded day/night contrast checks on 10 core page states reported no remaining text below 4.5:1 (small) / 3:1 (large); recall/answer/mock summary states also clean. |
