# Reference library hybrid restore — Round 2 functional QA

> **Post-audit note — LLD content refinement.** After this audit, the five LLD machine-coding notes (`content/lld-problems.md` and the four worked problems) were editorially rebuilt for readability, the inline-math tokenizer gained a currency guard that removes the four F-1 false positives, and the 8 relative `lld/*` code links were removed (the complete runnable files now live in each page's appendix). The 35 runnable code files remain byte-identical to HEAD. Wherever this report records note byte-parity, LLD code-link dead ends, or the currency false positives, it describes the pre-refinement state; see [lld-content-refinement.md](lld-content-refinement.md).

**Date:** 2026-12-22 (UTC), 02:23–02:53 UTC · **Repo:** `/root/projects/dsa` · **Build under test:** frozen production build served at `http://127.0.0.1:4173` (and `:4174`), `assets/index-COHZB6fM.js`, `assets/index-VCBrpSIB.css`, 173 assets · **QA role:** `qa-hybrid-functional` (independent functional QA, shared task `task-16`).

**Verdict: P0 none · P1 none · P2 ×2 — both P2-1 and P2-2 are RESOLVED on the final frozen rebuild** (see "Post-QA fix addendum" at the end; the original Round-2 findings below are kept intact as the record of the first frozen build). One docs hand-off item was observed mid-flight. On the final rebuild (`index-DtIMqnnY.js` / `index-BSGvsIP_.css`): all 91 topic-title palette queries Enter to the correct route (91/91, was 88/91), and the served CSS matches an independent build byte-for-byte with no report-derived utilities.

The hybrid surface is functionally sound: all 91 full notes, all 91 reference routes and all 91 legacy raw hashes resolve to the right layer with expected titles/breadcrumbs and zero console/page/request/404/overflow errors; Library actions/filters/search and all 91 palette topic queries behave as specified. The only product defect found in the first build was SearchPalette Enter behaviour for three archive-only topic titles (`P2-1`, fixed and re-verified). A build-reproducibility quirk in the served CSS was recorded as `P2-2` (fixed and re-verified; no runtime impact).

> **Palette-pass note (post-QA).** After this audit the full-notes archive slab's `data-theme="midnight"` tokens were re-pointed to the Signal studio palette (studio night tokens in `src/index.css`; a pine/cream/signal-orange slab remap in `src/studio/archive-reader.css` for day mode), and Mermaid/NewsFeed accents were tokenized. The addendum's `.reader-archive` background evidence (`rgb(10, 14, 23)`) and the "legacy reader components byte-identical" notes describe the pre-pass build; the archive routes still render identically, but the slab now resolves `rgb(14, 42, 33)` in day mode and `rgb(23, 34, 29)` at night. All functional results above remain valid.

No product source/config/test files were edited. Scratch lived under `.qa-tools/qa-hybrid-functional/` and was removed at the end; the lead removes `.qa-tools/` before hand-off.

---

## 1. Environment and method

- **Frozen build:** `curl` → `4173: 200`, `4174: 200`. All browser evidence is against `127.0.0.1:4173` (authoritative served build). No `npm run build` was run; previews were not started/stopped. Independent build used `npx vite build --outDir .qa-tools/dist-check`.
- **Browser:** `@sparticuz/chromium` + `playwright-core` from `.qa-tools/`, `LD_LIBRARY_PATH=/root/projects/dsa/.qa-tools/libs/usr/lib/x86_64-linux-gnu`, headless Chromium, viewport 1440×1000. Console errors, page errors, request failures and HTTP ≥400 responses were captured per scenario; `document.documentElement.scrollWidth - innerWidth` measured for overflow.
- **Ground truth:** parsed `src/data/topics.ts` (91 topics), all five `src/content/tracks/*.json` (19 lessons), `src/content/questions.generated.json` (73 bank questions), raw markdown from disk (`content/`, `graphs/`, `scripts/sources/`), and HEAD blobs via `git show HEAD:<path>` / `git hash-object` (never `git diff HEAD -- content`, because restored files are untracked in the worktree while the index still carries the staged Round-1 deletions).
- **Scripts (scratch, removed):**
  - `routes.mjs` + `routes-result.json` — 273-route SPA sweep (91 `/notes/<id>`, 91 `/reference/<id>`, 91 legacy `#<id>`) + not-found + removed hashes; collects DOM link inventory.
  - `search.mjs` + `search-result.json` — Library and SearchPalette interaction suite (91-item action matrix, filters, search, combos, clear, clicks, palette open/close/keys/no-match, 91 topic-title presence, 91 Enter route checks).
  - `invariants.mjs` + `invariants.out`, `raw.mjs` — content/catalog invariants and raw markdown feature counts.
  - `probe.mjs`/`probe2.mjs`/`probe3.mjs` — targeted probes (`/notes/arrays` rendering; `/notes/ai-inference-engine-surgery` load; `/notes/ai-production-questions` → bank-note cross-link).
  - `build.log`, `tsc.log`, `validate.log`, `dist-before/after.list`, `questions-before/after.sha`.

---

## 2. Pass/fail summary

| # | Area | Result | Key evidence |
| --- | --- | --- | --- |
| 1 | Typecheck, content validator, extractor determinism | **PASS** | `tsc --noEmit` exit 0; validator exit 0 with full-notes/archive counts; extractor hash unchanged `3a3f4b12d699…` |
| 2 | Independent build + frozen `dist/` integrity | **PASS (with P2-2 note)** | 4074 modules, 173 assets, 91 md chunks, `vendor-mermaid` 3,358.95 kB, `vendor-highlight` 946.11 kB, `index` JS 1,246.38 kB / 375.59 kB gzip, `index` CSS 402.17 kB / 69.78 kB gzip; `dist/` file list/sizes/mtimes + `index.html` sha256 unchanged. Served CSS differs (see P2-2) |
| 3 | Notes/code parity with HEAD; bank move | **PASS** | 88/88 `content/*.md` byte-identical; graph note + 3 graph impls identical; 2 bank sources moved, production copy identical, interview copy = q10 1-line link cleanup; 35 code files byte-identical; no `content/ai-*.md` copies |
| 4 | Content invariants (notes, code, lesson/bank mappings) | **PASS** | 91 md on disk = 91 mapped, 0 orphans, 0 missing; 35 code files = 32 root + 3 graph; 91 topics = 20 studio (18+2) + 71 archive; 19 lessons, 38 authored, 111 cards, 73 bank (48+25); all topicIds/sourceTopicIds valid |
| 5 | 91 `/notes/<id>` routes | **PASS** | 91/91: `.archive-page` + `.reader-archive` ×1, page h1 = topic title, markdown body loaded (min 11,189 / max 189,469 chars for the 88 non-interactive notes), 0 errors/0 failed/0 4xx/0 overflow; archive-only marker ×71, studio strip ×20; feed tabs only on the 3 news-feed notes |
| 6 | 91 `/reference/<id>` routes | **PASS** | 20 structured (h1, `.reference-article` 16,381–173,614 chars, no `.reader-archive`), 71 archive (`.reader-archive` + markdown + `.archive-only-note`); all 91 h1/title-tag `Reference · Signal`/breadcrumb contain topic title; 0 errors/0 failed/0 4xx/0 overflow |
| 7 | 91 legacy raw hashes `#<id>` | **PASS** | 20 → structured, 71 → archive; all h1/title/breadcrumb correct; 0 errors/0 failed |
| 8 | Unknown routes + removed hashes | **PASS** | `#/reference/does-not-exist-hybrid`, `#/notes/does-not-exist-hybrid` → `.not-found-page`, h1 "That note isn't on the shelf.", back links `#/library` + `#/learn`, "Browse the library" → `#/library` with 91 items; `#/reference` and `#/notes` (no id) → library (per router); `#hld-databases` → `#/notes`-layer archive "Databases & Storage", 50,128 chars, `Reference · Signal`, breadcrumb `Library Databases & Storage` |
| 9 | Full-notes DOM link inventory | **PASS (inventory), click-through GAP** | 800 `.md` anchors = 797 internal (all resolve by basename; 0 unresolved; 0 basename collisions) + 3 external (2 distinct GitHub README URLs); 8 relative non-`.md` code links to `lld/*`; 37 internal links target the two bank notes; feed notes counted after toggling to notes mode |
| 10 | Rendering depth vs raw markdown | **PARTIAL (no failures observed)** | `/notes/arrays` probe: 13 `.mermaid-wrapper` nodes for 13 raw `mermaid` fences, 18 TOC links for 19 h2 (minus `Table of contents`), rendered content, 0 console errors; 88/88 markdown notes loaded with non-trivial text and no errors/4xx. Full raw-vs-DOM matrix (Mermaid SVGs, KaTeX, hljs, copy buttons, tabs, tables, tasks, lightbox, TOC click) did not complete — see §9 |
| 11 | NewsFeedInteractive default + notes toggle | **PASS (default + notes); back-toggle GAP** | `newsfeed`, `hld-design-news-feed`, `hld-design-instagram`: `/notes/<id>`, archive `/reference/<id>`, legacy raw all default to interactive (`.reader-feed-tab` ×2, `#interactive-newsfeed-simulator` present, markdown absent); other 88 notes have 0 feed tabs; scripted toggle to notes loaded full markdown and exposed note links on all 3; `/reference/newsfeed` is structured (no feed toggle) |
| 12 | Cross-link click behaviour | **GAP (not completed)** | A click-through script was written but did not finish inside the time-box. DOM href inventory is verified (§above; probes confirmed `ai-production-questions` → `ai-interview-questions` works in isolation). See §9 |
| 13 | Structured reference regression + 2 CTAs + 91-topic footer | **PARTIAL** | All 20 structured routes reloaded with correct h1/title/breadcrumb, non-trivial article, 0 errors/4xx/overflow. Source inspection: header `.reference-fullnotes-link` + footer `.reference-foot-fullnotes` both `#/notes/<id>`; footer lists all 91 topics across 7 categories with studio→`/reference`, archive→`/notes`. Browser count/click of the 2 CTAs and all 91 footer links is a gap (§9) |
| 14 | Library (91 items, groups, metadata, actions, filters, search) | **PASS** | 91 items; groups Basics 3, DSA 10, LLD 7, Frontend 10, HLD 25, AI 35, Career 1; HLD subgroups 13+12; AI 6 subgroups 2/4/6/4/15/4; stats 91/20/71/19; 91/91 action/badge/title-href matrix; filters 91/3/10/7/10/25/35/1; searches caching→1, bank→2, Vue→1, hld-databases→1, graph→2, AI→35, kv cache→1, no-match→empty; combos graph+DSA→1, caching+HLD→1, AI+AI→35, caching+AI→empty; Show-all/Clear reset to 91; all 9 click flows + 2 title-link flows landed on expected route/title; stale copy regex = 0 matches; 0 errors |
| 15 | SearchPalette | **FAIL (P2-1), otherwise PASS** | Groups/order and items correct for Vue, graph, bank, caching, arrays, ai-rag, question bank, kv cache; 91/91 topics present with correct group/subtitle; Enter on 6 representative queries correct; keyboard nav/Esc/Ctrl+K/no-match correct; **88/91** topic-title Enter checks pass, 3 fail (`cpp`, `design-system`, `hld-fundamentals` → `#/reference/hld-process`) |
| 16 | Learn/Track/Lesson/Practice/Shell + skip link | **GAP (not completed independently)** | Shell title-tag/breadcrumb verified across all 91 `/reference` and `/notes` routes; `/library` title/breadcrumb verified in probe. Learn callout, Track source links, Lesson go-deeper, Practice, bottom-nav/rail active states and skip-link were source-inspected only in the final run (see §9) |
| 17 | Docs state | **OBSERVED (mid-flight, not a product defect)** | README.md:9,150–153,237–238,250,253 and docs/redesign-ideas.md:150 still say Round-2 QA pending / `TODO(lead)`; docs tree lists hybrid reports as pending; `docs/qa-report.md`, `reference-library-*-audit/qa` carry Round-1 historical banners. Lead/docs-owner final pass expected |

A **FAIL** in row 15 is the only product-behaviour failure; rows marked GAP/PARTIAL are limits of this run's coverage, not observed failures.

---

## 3. Build / static evidence

### 3.1 Typecheck, validator, extractor

```
$ npx tsc --noEmit          → exit 0 (no output)
$ npm run validate:content  → exit 0
  Track validation: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards
  Extracted bank: 73 questions
  Full-notes archive: 91 notes (88 content + 1 graph + 2 bank sources)
  Reference topics: 91 (20 studio-backed: 18 lesson-backed + 2 bank-backed; 71 archive-backed)
  Content is valid.
$ sha256sum src/content/questions.generated.json  (before and after `npm run extract:questions`)
  3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30  — identical before/after
```

### 3.2 Independent build (`npx vite build --outDir .qa-tools/dist-check`)

- Exit 0, 4074 modules, 2.43 s. **173 assets**; asset-name set identical to `dist/assets` for 171 of 173 files; all 91 markdown raw chunks are present (`arrays-DlyX4KcL.js`, `graph-notes-CN7lxPAv.js`, `ai-interview-questions-PkCtsKv0.js`, `ai-production-interview-questions-CO6m686L.js`, `hld-databases-DdJp1ApD.js`, `trees-uPxmztG0.js`, …).
- Chunks: `vendor-mermaid` **3,358.95 kB** (gzip 912.09), `vendor-highlight` **946.11 kB** (gzip 316.34), `vendor-react` 210.02 kB, `vendor-lucide` 23.87 kB, `index` JS **1,246.38 kB / 375.59 kB gzip**, `index` CSS **402.17 kB / 69.78 kB gzip**, KaTeX woff/ttf assets present. No build errors/warnings of note.
- **Frozen `dist/` untouched:** `dist/index.html` sha256 unchanged; 175-file listing (names, sizes, mtimes) byte-identical before/after the independent build. Served index references `index-COHZB6fM.js`, `index-VCBrpSIB.css`, `vendor-mermaid-BOnT2wYH.js`, `vendor-highlight-C78s9BN3.js`, `vendor-react-DKOfNFzg.js`, `vendor-lucide-B52-lxCq.js`.
- **Entry JS:** served `index-COHZB6fM.js` and independent `index-DxD1ZYkc.js` are **byte-identical** (1,246,384 B; sha256 `a4ef5f0969146a9f08261c6a04fcdfdae2a82ae89964a5b8115c7be007170446`), despite different hash filenames.
- **Entry CSS differs** — see P2-2 below: served `index-VCBrpSIB.css` = 404,080 B / 4,279 rules; independent `index-BC_Lqoe4.css` = 402,175 B / 4,261 rules. The extra rules are unused Tailwind utilities only; no app rule is missing from the served CSS.

### 3.3 Notes/code parity vs HEAD (worktree hashes vs `git show HEAD:<path>`)

| Item | Result |
| --- | --- |
| `content/*.md` | **88/88 byte-identical** to HEAD (0 diffs) |
| `graphs/graph-notes.md` | identical (`4b6a147a…`) |
| `graphs/graph_implementations.{cpp,py,ts}` | identical (`7415cdb3…`, `32cae4fb…`, `03ec8e07…`) |
| `scripts/sources/ai-production-interview-questions.md` vs `HEAD:content/ai-production-interview-questions.md` | 0 diff lines (moved verbatim) |
| `scripts/sources/ai-interview-questions.md` vs `HEAD:content/ai-interview-questions.md` | 2 diff lines = **one line** (line 348): the q10 sentence drops the `[Staff LLM Inference & Architecture](ai-staff-llm-inference.md)` link, matching the intentional 1-line cleanup; 91 notes therefore have 800 `.md` links (HEAD: 801; −1 internal) |
| `content/ai-interview-questions.md`, `content/ai-production-interview-questions.md` | absent (no duplicate bank-note copies under `content/`) |
| Code files | **35/35 byte-identical to HEAD** = 32 root-dir files (backtracking 3, binary-search 3, dp 3, heaps 3, linked-lists 3, lld 8, stacks-queues 3, trees 3, trie 3) + 3 `graphs/graph_implementations.*` |

`git status` still shows the Round-1 staged deletions + untracked restored files; this is a staging-state caveat, not a content mismatch. `git status` is to be resolved by the lead before hand-off.

### 3.4 Independent content invariants (`invariants.mjs`)

- Topics 91: Basics 3, DSA 10, LLD 7, Frontend 10, HLD 25, AI 35, Career 1. HLD sections 13+12; AI sections 2/4/6/4/15/4.
- Studio-backed 20 = 18 lesson-backed (arrays×2, binary-search, dynamic-programming, solid-principles, oop, lld-rate-limiter, hld-process, hld-caching, hld-cap, hld-messaging, ai-rag, ai-evaluation, ai-agents-workflows, ai-inference-life-of-a-call, ai-inference-kv-cache, autocomplete, newsfeed, google-docs) + 2 bank-backed (ai-interview-questions 48, ai-production-questions 25); archive-only 71.
- Lessons 19 total / 19 unique, all with a valid topicId (19/19 `hasTopic: true`); authored questions 38; cards 111; bank 73; no duplicate ids across topics/lessons/questions/bank; no invalid `sourceTopicId`.
- Notes: 91 `.md` on disk (88 content + graph note + 2 sources) = 91 mapped; 0 orphans, 0 missing, 0 basename collisions. Code: 35 = 32 root + 3 graph.
- Old Round-1 context: arrays Mermaid fix is at HEAD/source (raw `/notes/arrays`: 13 mermaid fences, 13 wrappers rendered); dark slab is intentional for the archive layer; P2-4 table-scroll accepted as old behaviour.

---

## 4. Route sweep (273 routes + not-found)

`routes.mjs` navigated every topic in all three routing forms (91 `/notes/<id>`, 91 `/reference/<id>`, 91 `#<id>`), waiting for the expected route type, page h1 = topic title and loaded markdown/reference content. Result: **0 check problems; 0 console errors; 0 page errors; 0 failed requests; 0 HTTP ≥400 responses; 0 page overflow at 1440 across all routes.**

| Observed | Counts |
| --- | --- |
| `/notes/<id>` resolved to archive reader | 91/91 (`.archive-title`, `.reader-archive` ×1, markdown loaded; 71 archive-only note, 20 studio strip) |
| `/reference/<id>` structured | 20/20 (article 16,381–173,614 chars, no `.reader-archive`) |
| `/reference/<id>` archive | 71/71 (archive reader + `.archive-only-note`, no `.reference-page`) |
| Legacy `#<id>` structured / archive | 20 / 71 |
| Title tag | all 91 `/reference/*` & all legacy = `Reference · Signal`; all 91 `/notes/*` = `Full notes · Signal`; 0 mismatches |
| Breadcrumb | all 91 `/reference/*`: `.topbar-section` "Library" + topic title (e.g. `LibraryArrays`, `LibraryDatabases & Storage`); samples for notes: `LibraryTrees`; `#hld-databases`: `LibraryDatabases & Storage` |
| Page h1 | page-level h1 = topic title on all 273 routes (archive notes also contain the original markdown h1 as a second DOM h1, hidden inside the slab — legacy behaviour) |
| Markdown body length (88 non-interactive notes) | min 11,189; max 189,469 chars |
| Feed-tab presence | 2 tabs on exactly `newsfeed`, `hld-design-news-feed`, `hld-design-instagram` notes (default interactive, markdown length 0); 0 tabs on the other 88 notes |
| Feed routes | `/reference/newsfeed` structured (0 tabs); `/reference/hld-design-news-feed` & `/reference/hld-design-instagram` archive interactive (2 tabs, 0 markdown); legacy `#hld-design-news-feed` / `#hld-design-instagram` archive interactive, `#newsfeed` structured |
| Broken images | 0 `<img>` with `complete && naturalWidth === 0` on any route (the only raw image syntax in the notes, `content/ai-safety.md:126`, is inline code, not a rendered image) |

Not-found / removed hashes:

- `#/reference/does-not-exist-hybrid` and `#/notes/does-not-exist-hybrid` → `.not-found-page`, h1 `That note isn't on the shelf.`, back link `#/library`, actions `Browse the library` (`#/library`) and `Open learning tracks` (`#/learn`); clicking "Browse the library" → `#/library` with 91 items.
- `#/reference` and `#/notes` (no id) fall back to the Library (91 items) — consistent with `parseHash` (`second ? … : library`) and not treated as an error.
- `#hld-databases` (old removed hash) → full-notes archive: h1 "Databases & Storage", `.archive-page`, 50,128 chars markdown, title `Reference · Signal`, breadcrumb `Library Databases & Storage`.
- Note: because `/reference/<archive-only>` renders `ArchivePage`, its not-found state is the archive not-found copy ("That note isn't on the shelf."); ReferencePage's own not-found copy is unreachable for unknown ids since `isStudioTopic` is false for any unknown id. Not a defect (unknown ids still get a clear 404 page with back links); noted for accuracy.

---

## 5. Library verification (independent)

Loaded `#/library` at 1440:

- **91 `.library-item`s**; group order `Basics, DSA, LLD, Frontend, HLD, AI, Career`; per-group items `3, 10, 7, 10, 25, 35, 1`.
- **HLD** subheads: `Fundamentals & Building Blocks 13`, `Real-World Interview Questions 12`; **AI** subheads: `Start Here 2`, `Model Foundations 4`, `LLM Apps & Agents 6`, `Quality & Production 4`, `Learning: AI Inference Infra 15`, `Interview Practice 4`.
- Stats: `91 reference topics`, `20 studio-backed`, `71 original notes`, `19 guided lessons`.
- **Action/badge matrix for all 91 items** (DOM, not source): 18 lesson-backed = `Study lesson` → `#/lesson/<first lesson>` + `Reference` → `#/reference/<id>` + `Full notes` → `#/notes/<id>`, title → `#/reference/<id>`, badge `N studio lesson(s)` + `Full notes`; 2 bank-backed (ai-interview-questions 48, ai-production-questions 25) = `Reference` + `Full notes`, title → `#/reference/<id>`, badge `N bank question(s)` + `Full notes`; 71 archive-only = single `Read full notes` → `#/notes/<id>`, title → `#/notes/<id>`, badge `Original notes`. 0 mismatches.
- **Filters** (click each): All 91, Basics 3, DSA 10, LLD 7, Frontend 10, HLD 25, AI 35, Career 1; exactly one `aria-pressed="true"` filter at a time.
- **Search** (typed; DOM titles compared with a haystack replica): `caching`→1 (Caching); `bank`→2 (Interview Question Bank, Production AI Interview Questions); `Vue`→1 (SOLID in Vue 3); `hld-databases`→1 (Databases & Storage); `graph`→2 (Graphs, LangChain & LangGraph); `arrays`→1; `AI`→35; `question bank`→2; `kv cache`→1 (KV Cache Management); `zzzzqqqq`→0 + `.library-empty` "Nothing on the shelf matches that."; empty query→91.
- **Search + category:** `graph`+DSA→[Graphs]; `caching`+HLD→[Caching]; `AI`+AI→35; `caching`+AI→0 + empty state (`.library-empty`); `Show all topics` and `Clear filters` both reset to 91 items, empty query, `All topics` pressed.
- **Clicks:** Arrays `Study lesson` → `#/lesson/two-pointers` (Lesson · Signal); Arrays `Reference` → `#/reference/arrays` (Reference · Signal); Arrays `Full notes` → `#/notes/arrays` (Full notes · Signal); Python Fundamentals `Read full notes` → `#/notes/python`; Interview Question Bank `Reference` → `#/reference/ai-interview-questions`; Interview Question Bank `Full notes` → `#/notes/ai-interview-questions`; Production AI Interview Questions `Reference` → `#/reference/ai-production-questions`; title links Graphs → `#/notes/graphs`, Caching → `#/reference/hld-caching`. All expected route + title tag.
- **Stale copy:** regex `/20 reference topics|79 notes|no markdown archive|no full notes|All 20 topics|20 structured references|only 20 /gi` → **0 matches** on the Library page. The only "20" is the correct `20 studio-backed` stat; "71 original notes" is correct.
- 0 console/page errors across all Library interactions.

---

## 6. SearchPalette verification

- **Open/close:** `.search-trigger` click and `Ctrl+K` both open the dialog (`.palette[role=dialog]`, aria-label "Search Signal", input auto-focused, body overflow hidden); `Escape` closes and restores body overflow; `Ctrl+K` toggles. 0 errors.
- **Empty query:** single group `Jump to`, 4 actions: Today, Start a recall session, Enter the mock room, Reference library (`sub`: "All 91 topics — structured references + original full notes"). Note: library-action check string in the harness looked for `id==='action-library'`; the real id is `palette-action-library`, so the copy check was a harness miss, actual copy verified.
- **Result groups:** design order is Reference → Full notes → Lessons → Tracks → Interview questions, each group capped at 6/6/5/4/5 for display (documented in `docs/content-model.md:194`). Actual observed groups:
  - `Vue` → `Full notes`: SOLID in Vue 3 (solid-vue3 is archive-only); Enter → `#/notes/solid-vue3` (correct; the earlier expectation of `/reference/solid-vue3` in my script was wrong — "SOLID in Vue 3" has no studio lesson/bank).
  - `graph` → `Full notes`: Graphs, LangChain & LangGraph; then `Interview questions` (3) — Enter → `#/notes/graphs`.
  - `bank` → `Reference`: Interview Question Bank, Production AI Interview Questions — Enter → `#/reference/ai-interview-questions`.
  - `caching` → `Reference`: Caching; `Lessons`: "Caching: make the cache earn its risk", "The KV cache is your real concurrency limit"; `Interview questions` — Enter → `#/reference/hld-caching`.
  - `arrays` → `Reference`: Arrays; `Interview questions` (4 authored arrays questions; no Lessons match "arrays") — item inventory matches the palette's source model (all 111 authored+bank questions, not bank-only).
  - `ai-rag` → `Reference`: RAG Deep Dive; 2 Lessons; 5 Interview questions.
  - `kv cache` → `Reference`: KV Cache Management; 2 Lessons; 5 questions.
  - `question bank` → `Reference`: both bank topics.
  - Group items match the app's search/score model (my first expected model omitted authored questions and the category/section fields; the observed results are the correct ones, and the only real deviations are the 3 Enter cases below).
- **Enter on representative queries:** 6/6 correct — `Vue`→`#/notes/solid-vue3`, `graph`→`#/notes/graphs`, `bank`→`#/reference/ai-interview-questions`, `Caching`→`#/reference/hld-caching`, `Graphs`→`#/notes/graphs`, `hld-databases`→`#/notes/hld-databases`; palette closes; title tags update.
- **Keyboard:** on `solid`, initial active = `SOLID Principles` (Reference, index 0); ArrowDown → index 1 `SOLID in Vue 3`; ArrowUp → index 0; ArrowDown → index 1; Enter → `#/notes/solid-vue3` and palette closed. Wrap and selection `aria-selected` behave.
- **No match:** `zzzzqqqq` → `.palette-empty` "No matches for “zzzzqqqq”." + suggestions; Enter does not navigate (hash unchanged).
- **All 91 topics searchable:** typed each topic's exact title; **91/91** target buttons appear — `#palette-topic-<id>` in group `Reference` with subtitle `… · structured reference` for the 20 studio topics; `#palette-note-<id>` in group `Full notes` with subtitle `… · original deep dive` for the 71 archive-only topics. No wrong group; no missing target.
- **Enter for all 91 topic titles:** **88/91** open the expected `#/reference/<id>` or `#/notes/<id>` with the expected title tag and close the palette; **3/91 fail (P2-1)**.

---

## 7. Defects

### P2-1 — SearchPalette Enter on three archive-only topic titles opens an unrelated Reference topic instead of the topic

- **Severity:** P2 (keyboard/Enter ergonomics; no dead end, no data loss; mouse click and ArrowDown reach the target).
- **Routes / repro:**
  1. Open any page (e.g. `#/library`), press `Ctrl+K` (or click Search).
  2. Type the title of an archive-only topic: **`C++ Fundamentals`**, **`Design System`**, or **`HLD Fundamentals`**.
  3. Press **Enter** (default first result).
- **Expected (task spec):** "Enter on topic queries should open reference/notes front-most" — i.e. `#/notes/cpp`, `#/notes/design-system`, `#/notes/hld-fundamentals`.
- **Actual:** all three land on **`#/reference/hld-process`** ("System Design Process", Reference group) with title `Reference · Signal`; palette closes. Root cause: the final result list always emits Reference-group hits before Full-notes hits, and the matcher is token-substring based. For these titles the Reference group has incidental matches (e.g. `c`+`fundamentals` matches every HLD "Fundamentals & Building Blocks" topic; `design`+`system` matches "System Design Process"; `hld`+`fundamentals` matches "System Design Process"), and `hld-process` is first in topic order / scores 6, so it is the first result. The actual target is present and correctly grouped: `#palette-note-cpp`, `#palette-note-design-system`, `#palette-note-hld-fundamentals` in `Full notes` (e.g. for `C++ Fundamentals`: Reference `System Design Process` is result #0; Full notes `C++ Fundamentals` is later).
- **Evidence (DOM, 1440):**
  - Query `C++ Fundamentals`: `#palette-topic-hld-process` is the first `.palette-item` (`aria-selected="true"`); `#palette-note-cpp` present later in `Full notes`. Enter → `location.hash === '#/reference/hld-process'`, `document.title === 'Reference · Signal'`.
  - Query `Design System`: same first item `#palette-topic-hld-process`; `#palette-note-design-system` present; Enter → `#/reference/hld-process`.
  - Query `HLD Fundamentals`: same; Enter → `#/reference/hld-process`.
  - 88 other topic-title queries Enter to the right route; 91/91 targets are searchable in the correct group.
- **Suggested fix (not applied):** make the active/first result for a title-style query the topic itself. E.g. in `SearchPalette.tsx`, sort combined `[...referenceTopics, ...fullNotes]` by score and emit topic hits before the group split (or emit an exact/prefix-title match as the first result regardless of group); alternatively de-prioritise Reference-group matches when a Full-notes item's title equals/prefixes the query (boost exact-title score above the group barrier). Re-test: the three titles → `#/notes/<id>`, and `bank`/`Caching`/`Vue`/`graph` keep current first results.

### P2-2 — Served CSS is not reproducible from the current worktree (extra unused Tailwind utilities from `.qa-tools/` scan)

- **Severity:** P2 (build/reproducibility hygiene; **no runtime/visual regression observed** — served CSS is an effective superset of the fresh build).
- **Evidence:**
  - Frozen served `dist/assets/index-VCBrpSIB.css`: 404,080 B, 4,279 `}`-delimited rules, sha256 `80d60f61…`.
  - Independent `npx vite build --outDir .qa-tools/dist-check`: `index-BC_Lqoe4.css` 402,175 B, 4,261 rules, sha256 `5126c179…` (build log 402.17 kB / 69.78 kB gzip).
  - Rule diff: 20 dist-only rules + 2 merge/formatting variants; **0 app rules present only in the fresh build**. Dist-only utilities are unused extras: `.inline-block`, `.table-cell`, `.size-1`, `.h-40`, `.h-84`, `.h-120`, `.transform!`, `.text-wrap`, `.italic!`, `.overline`, `.underline`, `.blur!`, `.drop-shadow`, `.invert`, `.filter!`, `.ease-in`, `.ease-out`, `.\@container`, etc. Those strings exist in built JS (e.g. the app/mermaid/vendor chunks) and get picked up as Tailwind candidates when the scanner sees a previous build's JS.
  - Entry JS is byte-identical between served and fresh builds (sha256 `a4ef5f09…`); all 171 other asset names are identical. So only the CSS entry differs.
  - Cause: `.gitignore` ignores `dist/`/`node_modules/` but **not `.qa-tools/`**; Tailwind v4 automatic source detection scans `.qa-tools/` (which at frozen-build time contained a previous build/verification output whose JS strings included those utility tokens). The independent build's `outDir` was emptied before scanning, so it did not self-scan.
- **Impact:** none on the shipped UI behaviour found by QA (missing classes would matter; extras are dead CSS). It does mean the frozen preview's CSS hash cannot be reproduced by a plain build in this dirty worktree, and `.qa-tools` is accidentally part of the build input.
- **Suggested fix (not applied):** add `.qa-tools/` to `.gitignore` (and/or `@source not` for `.qa-tools` in the Tailwind entry) and rebuild from a clean checkout; then verify served CSS == fresh CSS. Re-verify all QA screenshots/routes afterwards. If the served CSS is kept as-is, record the 1.9 kB dead-CSS delta in the hand-off.

### Docs hand-off item — Round-2 pending markers (observed mid-flight; not counted as a product defect)

README.md:9, 150–153, 237–238, 250, 253 still state Round-2 hybrid QA reports are pending / `TODO(lead)`; `docs/redesign-ideas.md:150` says the same; docs tree lists `reference-library-hybrid-qa.md`, `reference-library-hybrid-visual-qa.md`, `reference-library-hybrid-content-audit.md` as pending. Round-1 reports carry correct "historical/superseded" banners and `docs/qa-report.md` has the hybrid context note. This is the expected mid-flight docs state; lead/docs owner to finalize links/results/screenshot list (this file is the functional report).

### Known pre-existing limitations (not new defects)

- **8 relative code links** in 4 LLD notes (`lld/{parking_lot,rate_limiter,splitwise,elevator_system}.{py,cpp}`, counted as 8 DOM anchors across `lld-parking-lot`, `lld-rate-limiter`, `lld-splitwise`, `lld-elevator-system`): targets exist in the repo tree, but the MarkdownViewer only intercepts relative `*.md` links, so clicking these hits `/lld/...` (preview 404). Pre-existing legacy limitation; documented per audit, not a hybrid regression. (Not exercised as clicks in the final run — DOM hrefs only; see gaps.)
- **External `.md` links:** 3 occurrences / 2 URLs — `https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md` ×2 in `ai-inference-engine-surgery`, `https://github.com/sgl-project/sglang/blob/main/sgl-router/README.md` ×1 in `ai-inference-scheduling-concurrency`; left as absolute browser links (not intercepted by the `.md` handler, which explicitly excludes scheme/`//` URLs). Click-through not exercised in the final run; DOM hrefs verified.
- **Dark slab** is intentional for the archive layer (`data-theme="midnight"`); **P2-4 table scroll** accepted as old behaviour per Round-1 audit; **arrays Mermaid** fixed at source (13/13 raw fences rendered in probe).
- `/reference/<unknown>` renders the archive not-found copy because unknown ids are not studio topics (see §4 note); both not-found routes still offer `#/library` + `#/learn`.

---

## 8. Notes on harness anomalies (not app failures)

- `render.mjs` (deep raw-vs-DOM rendering matrix + toggle-back + CTA/footer/Learn/Track/Lesson/skip flows) did not complete within the time-box. First attempt failed on a concurrent Chromium launch (`ETXTBSY` extracting `/tmp/chromium` while another browser launched); later attempts hit script wait timeouts while navigating away from the 187 KB `ai-interview-questions` note / under 2–3 concurrent headless browsers. Targeted probes of the same routes (`/notes/ai-inference-engine-surgery`: h1, offsetParent, 35,885-char markdown, 0 errors; `/notes/ai-production-questions` → `ai-interview-questions` cross-link: lands `#/notes/ai-interview-questions`, 187,269-char markdown, 0 errors) succeeded in isolation. No product console/page/request error was observed in any run; the route sweep recorded 0 across 273 routes.
- `search.mjs` first-run "FAIL"s for filters/combos/question groups were harness/model bugs (raw `topics` used `cat` instead of `category`; question pool omitted authored questions; `action-library` id prefix; truncation/excerpt differences), not app defects. The corrected reading is in §5–§6, verified against the recorded DOM outputs in `search-result.json`.

## 9. Gaps / not independently verified in the final run

The following were planned in task-16 and remain **gaps** (source/DOM inspected or covered only partially; none showed a failure):

1. **Raw-vs-DOM render matrix** for all sampled rich notes: Mermaid SVG/wrapper counts on `trees`, `hld-databases`, `ai-rag`, `ai-inference-*`, `graphs`, `ai-inference-napkin-math`, `uml`; KaTeX `.katex`/`.katex-display` on the 11 HLD math notes (`hld-design-url-shortener`: 6 display, `hld-design-news-feed`: 8 display + 41 inline, `hld-design-instagram`: 4 display, `hld-interview-framework`: 11 inline per raw counts); highlight.js `code.hljs`/copy-button counts; code-tab switch; table counts; task-list persistence. Evidence obtained: `/notes/arrays` probe (13 wrappers for 13 raw fences, 18 TOC links, 19 h2, 0 errors); all 88 non-interactive notes loaded markdown with 0 errors/0 4xx and no overflow. Raw counts were computed for the sample set (`raw.mjs`), but the full DOM comparison did not run.
2. **Mermaid zoom/lightbox** (`zoom-in` → 125%, enhanced viewer, Escape, wrappers preserved) — not exercised in the final run.
3. **In-page `#` anchor scrolling** inside notes (source has 1,133 `#` links; e.g. `graphs/graph-notes.md` TOC links) — not exercised.
4. **Internal `.md` click-through** to targets including bank notes and studio-backed targets from archive notes (`ai-study-plan` → `./ai-staff-llm-inference.md`; `ai-interview-prep` → `ai-interview-questions.md`; `ai-inference-practice-interviews` → `ai-rag.md`; etc.) — only one isolated probe (`ai-production-questions` → `ai-interview-questions`) passed; the DOM inventory (797 internal, 0 unresolved, 37 bank targets) is verified.
5. **External README `.md` click not intercepted** — DOM hrefs verified; browser click/request capture not completed.
6. **Structured reference 2 Full-notes CTAs + 91-topic footer** — all 20 structured routes and all 91 target routes verified; source shows header `.reference-fullnotes-link` + footer `.reference-foot-fullnotes` (both `#/notes/<id>`) and the 7-category/91-link footer (studio→`/reference`, archive→`/notes`); browser counts/clicks of these controls were not completed. Footer current-page `aria-current` not measured.
7. **NewsFeedInteractive toggle back** (notes → interactive) and interactive component content beyond presence of `#interactive-newsfeed-simulator`; default-interactive and interactive→notes were verified for all three feed notes.
8. **Learn → library callout, Track source links → structured reference, Lesson go-deeper → structured reference, Practice, Shell active nav (rail/bottom-nav) on library/reference/notes, skip-link hash/focus** — source-inspected only in the final run (links are `#/library`, `#/reference/<topicId>`, `#/notes/<id>`; `skipToMainContent` prevents hash writes); not browser-clicked except title/breadcrumb verification via the route sweep and one `/library` probe.
9. **Mobile 390** layout/interactions and day/night theme — out of scope for this functional run (visual QA owns; desktop 1440 only here).
10. **Palette display cap** is 6 Reference + 6 Full notes per query (design, `docs/content-model.md:194`); "20/71 group membership" was verified topic-by-topic, not as a single 20/71 list. No query can display all 20/71 at once; every topic is one search away.

**Suggested follow-up:** run the deep render/CTA/Learn-flow suite in a single-browser run outside CPU contention (the scripts are reproducible; scratch was removed). None of the gaps above showed a failure in the evidence collected.

---

# Post-QA fix addendum (re-verify on final frozen rebuild)

**Date:** 2026-12-22 (UTC), 03:04–03:14 UTC · **Build under test:** final frozen rebuild on `127.0.0.1:4173` / `:4174` (`curl` 200/200); served assets **`index-DtIMqnnY.js`** (1,246,479 B, sha256 `479593db…`) and **`index-BSGvsIP_.css`** (401,366 B, sha256 `120af23e…`); `dist/index.html` references exactly those two entry hashes. The task brief wrote the CSS filename as `index-BSgvsIP_.css`; the actual served/`dist` filename is `index-BSGvsIP_.css` (capital `G`), verified from `curl`, `dist/index.html` and `dist/assets` listing. Original findings above are kept intact as the record of the first frozen build (`index-COHZB6fM.js` / `index-VCBrpSIB.css`).

**Addendum verdict: P0 none · P1 none · P2 none open.** P2-1 **RESOLVED**; P2-2 **RESOLVED**. No regression found in palette, NewsFeed interactive feed, Library, archive rendering, structured reference or CSS class coverage. Docs hand-off item (README "Round-2 pending"/`TODO(lead)`) remains docs-owner work, not a product defect.

## A1. P2-1 (SearchPalette Enter) — fixed & re-verified

**Fix under test:** topic groups are now ordered by top match score, so the `Full notes` group comes first when its top hit outranks the top `Reference` hit; ties / Reference-only queries keep `Reference` first. No source/harness edit beyond the lead's product change.

**The 3 previously failing titles — all now pass (DOM evidence at 1440):**

| Query | Before (first frozen build) | Now: first result / group order | Enter lands | Palette closed / title |
| --- | --- | --- | --- | --- |
| `C++ Fundamentals` | `#/reference/hld-process` | **Full notes** first (`#palette-note-cpp`: "C++ Fundamentals"); groups `Full notes, Reference` | **`#/notes/cpp`** | closed / `Full notes · Signal` |
| `Design System` | `#/reference/hld-process` | **Full notes** first (`#palette-note-design-system`); groups `Full notes, Reference, Lessons, Tracks, Interview questions` | **`#/notes/design-system`** | closed / `Full notes · Signal` |
| `HLD Fundamentals` | `#/reference/hld-process` | **Full notes** first (`#palette-note-hld-fundamentals`); groups `Full notes, Reference` | **`#/notes/hld-fundamentals`** | closed / `Full notes · Signal` |

**Representative / ordering regression checks — 9/9 pass:**

| Query | First result (group) | Groups observed | Enter → |
| --- | --- | --- | --- |
| `Vue` | SOLID in Vue 3 (Full notes) | Full notes | `#/notes/solid-vue3` |
| `bank` | Interview Question Bank (Reference) | Reference | `#/reference/ai-interview-questions` |
| `arrays` | Arrays (Reference) | Reference, Interview questions | `#/reference/arrays` |
| `caching` | Caching (Reference) | Reference, Lessons, Interview questions | `#/reference/hld-caching` |
| `graph` | Graphs (Full notes) | Full notes, Interview questions | `#/notes/graphs` |
| `hld-databases` | Databases & Storage (Full notes) | Full notes | `#/notes/hld-databases` |

So ordering behaves as intended: `Full notes` leads when its top hit wins (`C++ Fundamentals`, `Design System`, `HLD Fundamentals`, `Vue`, `graph`), while `Reference`-only/tie queries keep `Reference` first (`bank`, `arrays`, `caching`). No previously passing route changed.

**Full 91-topic-title Enter sweep — 91/91 pass (was 88/91):** for every topic, opened the palette with `Ctrl+K`, typed the exact title, waited for `#palette-topic-<id>` (studio) / `#palette-note-<id>` (archive-only), read the first item, pressed Enter, then asserted `location.hash === '#/reference/<id>' | '#/notes/<id>'`, `document.title` = `Reference · Signal` / `Full notes · Signal`, and palette closed. Result: **91 pass, 0 fail** (`addendum-result.json` → `all91`). Every topic's first palette item is the topic itself.

**Palette nav / Esc / no-match — no regression:**
- `Ctrl+K` opens `.palette[role=dialog]` with input auto-focused and body overflow `hidden`; `Escape` closes and restores overflow.
- On `solid`: initial `aria-selected` = `SOLID Principles` (Reference, index 0); ArrowDown → index 1 `SOLID in Vue 3`; ArrowUp → index 0 (wrap/selection intact).
- `zzzzqqqq`: `.palette-empty` "No matches for “zzzzqqqq”."; Enter does not change the hash and leaves the palette open.
- Palette scenarios recorded **0 console errors, 0 page errors, 0 failed requests, 0 HTTP ≥400**.

## A2. P2-2 (CSS reproducibility) — root cause corrected, fixed & re-verified

**Correction to my original P2-2 root cause:** my hypothesis that Tailwind scanned `.qa-tools/` build output was **wrong** (superseded). Lead verified the actual cause: Tailwind v4 auto-source detection was scanning **docs/QA report text** and emitting dead utilities from class names mentioned in prose; moving `.qa-tools` out of the repo did not change the CSS. Consistent with that, the 20 dist-only utilities named in P2-2 are docs-only now: `h-120`, `table-cell`, `size-1`, `blur!`, `transform!`, `h-84`, `h-40`, `italic!`, `drop-shadow`, `invert`, `overline`, `@container` occur **0× in `src/` + `index.html`** and **1× in `docs/reference-library-hybrid-qa.md`** (this report's P2-2 prose). (`text-wrap`, `underline`, `inline-block`, `ease-in`, `ease-out` also occur in `src` as CSS values/legit classes and remain available where actually used.)

**Fix in `src/index.css`** (lead-owned; not edited by QA):

```css
@import "tailwindcss" source(none);
/* Scan only app sources ... */
@source "./";
@source "../index.html";
```

`git diff --stat HEAD -- src/index.css`: **1 file changed, 6 insertions(+), 1 deletion(-)** — only the `@import` scope change + 3-line comment + 2 `@source` lines; nothing else changed. (The Round-2 content audit's parity table listed `index.css == HEAD` before this post-QA fix; the lead will note the +comment/source-scope lines — flagged here for that table's update.)

**Served CSS (final frozen rebuild):** `index-BSGvsIP_.css` — 401,366 B on disk (401.36 kB build-log / 401,363 chars; gzip 69,371 B via `gzip -c`; Vite log 401.36 kB / 69.65 kB gzip), **4,115** `}`-delimited rules, 1,418 class tokens, sha256 `120af23e…`.

- **Removed utilities absent:** `.h-120`, `.h-84`, `.h-40`, `.table-cell`, `.size-1`, `.blur\!`, `.transform\!`, `.filter\!`, `.text-wrap`, `.italic\!`, `.drop-shadow`, `.invert`, `.ease-in`, `.ease-out`, `.overline`, `.underline`, `.inline-block`, `.\@container` → **0 selector matches each** in served CSS and in the independent build CSS.
- **Real app classes intact:** `hover:underline`, `ease-in-out`, `top-14`, `.mermaid-wrapper`, `.reader-archive`, `.library-item`, `.reference-page`, `.reference-foot` all present.

**Independent build (`npx vite build --outDir .qa-tools/dist-check2`):** exit 0, 4074 modules, 2.65 s, **173 assets**, asset-name set identical to `dist/assets`; `vendor-mermaid` 3,358.95 kB, `vendor-highlight` 946.11 kB, `vendor-react` 210.02 kB, `vendor-lucide` 23.87 kB unchanged.

| Entry asset | Served `dist/` | Independent `.qa-tools/dist-check2/` | Match |
| --- | --- | --- | --- |
| `index-DtIMqnnY.js` | 1,246,479 B; sha256 `479593db…` | 1,246,479 B; sha256 `479593db…` | **byte-identical** |
| `index-BSGvsIP_.css` | 401,366 B; sha256 `120af23e…` | 401,366 B; sha256 `120af23e…` | **byte-identical** |

CSS rule set and class-token set: served vs independent → **0 rules served-only, 0 rules fresh-only, 0 class tokens served-only, 0 fresh-only** (both 4,115 rules / 1,418 class tokens). JS also byte-identical. Since this report (which contains the 20 removed utility tokens) is present in the worktree during the independent build and contributes nothing to the CSS, **CSS no longer depends on docs/report text**. `dist/` itself was not touched by this re-verify; `curl` `4173/4174` → 200; served CSS sha == `dist` file sha.

## A3. Regression checks after the fixes

- **NewsFeedInteractive (three feed notes) — renders clean on new CSS/JS:**
  - `#/notes/newsfeed`: default interactive — `#interactive-newsfeed-simulator` present, 2 tabs (Interactive pressed true / Notes pressed false), markdown absent; **24 buttons inside the simulator**, **31 page-level `<button>`s** (24 simulator + 5 topbar/rail + 2 other; reconciles the lead's "31 buttons"; my harness's "≥25 inside simulator" was a wrong threshold, not a defect), 3 `<article>` posts, 6 images, 3 inputs; `overflow=0`.
  - Toggle to notes: markdown 25,609 chars, simulator gone, 2 tabs (notes pressed true), TOC present; toggle back: simulator re-renders with 24 buttons, markdown absent.
  - `#/notes/hld-design-news-feed` and `#/notes/hld-design-instagram`: simulator present, 24 buttons, 2 tabs, markdown absent; 0 errors.
  - Scenario: **0 console/page errors, 0 failed requests, 0 HTTP ≥400**.
- **CSS/app sanity on new CSS:** `#/library` = 91 `.library-item` (computed `display:flex`), 125 badges, 0 overflow; `#/notes/arrays` = 13 `.mermaid-wrapper` nodes (rendered SVG content; `.mermaid-wrapper svg` count 65 due to nested Mermaid SVG nodes), `.reader-toc` visible (`display:block`), `.reader-archive` background `rgb(10, 14, 23)` (dark slab intact), 80 `code.hljs` + 80 copy buttons, 10 tables, 24 `.code-tabs-container`, 0 overflow; `#/reference/arrays` = structured page, 2 lessons, **2 Full-notes CTAs** (`.reference-fullnotes-link` ×1 + `.reference-foot-fullnotes` ×1) and **91 footer links**, 0 overflow. Scenario: 0 errors/failed/4xx. (This closes the arrays-render + structured-CTA/footer counts that were listed as gaps in §9 item 1/6; the remaining §9 gaps — full raw-vs-DOM matrix, cross-link clicks, TOC click, lightbox, Learn/Track/Lesson flows — were not re-run in this short addendum and remain as recorded.)
- **Not re-run in addendum (unchanged expectations):** the 273-route sweep, Library search/filter clicks, content invariants and parity checks from the first build. The post-QA source delta that could affect them is `SearchPalette.tsx` (re-verified above via 91-title sweep + representative queries + palette keys/no-match) and the Tailwind `@source` scope in `src/index.css` (re-verified via CSS equality + app sanity renders above); content notes, catalog, routes and `ReferencePage`/`LibraryPage`/`ArchivePage` were not changed. The original §9 gaps remain open as coverage notes, not failures.

**Addendum evidence artifacts (scratch, removed after this report):** `addendum-result.json`, `addendum.out`, `btnprobe.mjs` output, `build2.log`, `served.css`/`served.js`, CSS rule/class diff script. Scratch `.qa-tools/qa-hybrid-functional/` removed; `.qa-tools/dist-check2/` removed after verification (lead may remove `.qa-tools/` before hand-off).

**Final dispositions:** P2-1 → **resolved** (verified on final rebuild); P2-2 → **resolved** (verified on final rebuild; cause corrected to docs text scan, not `.qa-tools`); P0/P1 → none; docs hand-off item → lead/docs owner (README pending markers/links/screenshots + content-audit `index.css` parity note). No product source/config/test was edited by QA.
