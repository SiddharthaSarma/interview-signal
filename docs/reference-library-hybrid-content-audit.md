# Reference library hybrid restore — content-fidelity audit (Round 2)

> **Post-audit note — LLD content refinement.** After this audit, the five LLD machine-coding notes (`content/lld-problems.md` and the four worked problems) were editorially rebuilt for readability, the inline-math tokenizer gained a currency guard that removes the four F-1 false positives, and the 8 relative `lld/*` code links were removed (the complete runnable files now live in each page's appendix). The 35 runnable code files remain byte-identical to HEAD. Wherever this report records note byte-parity, LLD code-link dead ends, or the currency false positives, it describes the pre-refinement state; see [lld-content-refinement.md](lld-content-refinement.md).

> **Verdict: PASS — the hybrid restore preserves all existing content, and structured content is intact.** No P0 or P1 defect was found. 91/91 original notes, all 35 runnable code files, the 5 restored legacy reader files and both structured reference layers are content-faithful. Remaining items are P2/P3: a pre-existing inline-math tokenizer bug that turns four currency spans in three restored notes into KaTeX, three pre-existing dead in-page anchors, one inaccurate README line about code-link behaviour, and docs/final-pass items observed mid-flight.

> **Palette-pass note (post-QA).** After this audit, `MarkdownViewer.tsx` gained a day/night Mermaid theme prop, `NewsFeedInteractive.tsx` tokenized its like/comment accent classes, and `src/index.css` / `src/studio/archive-reader.css` re-pointed the archive slab to the studio palette; `themes.ts` gained the day/night Mermaid entries and the updated `midnight` metadata. The notes and runnable code files remain byte-identical to HEAD; among the five restored legacy files, `TableOfContents.tsx` and `DiagramLightbox.tsx` are unchanged while `MarkdownViewer.tsx`, `NewsFeedInteractive.tsx` and `themes.ts` changed for the palette pass. The content-fidelity results above remain valid.

- **Auditor:** `qa-hybrid-content` (independent; read-only on product source/config/other docs)
- **Date / time:** 2026-12-22 02:23–02:58 UTC (session window)
- **Repo:** `/root/projects/dsa`; working tree at `HEAD` `6d92f67` + hybrid restore (worktree changes; index still has staged Round-1 deletions — parity compared worktree vs `git show HEAD:<file>` sha256, never `git diff HEAD`).
- **Target:** frozen production preview at `http://127.0.0.1:4173` (also `4174`, both HTTP 200), assets `assets/index-COHZB6fM.js` / `assets/index-VCBrpSIB.css` (verified in `dist/assets` and served HTML). `dist/` was not rebuilt or restarted; runtime tests ran against this frozen build. `dist/` mtime 02:22; see §9 for post-freeze source edits.
- **Deliverable:** this report only. Scratch scripts lived under `.qa-tools/qa-hybrid-content/` and were removed before hand-off.

## 1. Top findings and disposition

| ID | Finding | Evidence | Priority / owner |
|---|---|---|---|
| F-1 | **False-positive KaTeX on currency spans in 3 restored notes (4 spans).** `MarkdownViewer`'s inline `$…$` math tokenizer treats currency pairs that end on non-space markdown characters as math. Observed: `ai-inference-napkin-math` ×2 (`$12/hour is **$8,760…` → KaTeX `12/hour is **`, bold breaks; `` `$240/day; `$240 / … `` → KaTeX `240/day; ``), `lld-parking-lot` ×1 (table row `2h × $5 = **$10**` → KaTeX `5 = **`), `ai-inference-system-design` ×1 (`$12/hour: ≈$0.84` → KaTeX `12/hour: ≈`). **Pre-existing, not a hybrid regression:** the notes, `MarkdownViewer.tsx`, `themes.ts` and the legacy reader stack are byte-identical to `HEAD`. | Runtime: §6.2; source lines `ai-inference-napkin-math.md:168,254`, `lld-parking-lot.md:789`, `ai-inference-system-design.md:60` | **P2** — product/reader (`MarkdownViewer.tsx` inline-math guard; tightening the tokenizer is preferred over editing byte-parity notes). Confirm disposition with content owner. |
| F-2 | **Brief correction — `ai-inference-napkin-math` contains no LaTeX.** Its only `$` are currency; the 2 `.katex` found there are F-1's false positives. Real KaTeX renders on 11 HLD notes + `frontend-newsfeed` (12 notes, 199 real `.katex`, e.g. `hld-design-news-feed` 59 = 8 display + 51 inline; `hld-interview-framework` 13 inline; `frontend-newsfeed` 5 inline). | Runtime scan of all 25 dollar-bearing notes: §6.2 | Informational (no action) |
| F-3 | **Code-file links are dead ends in-app, and README's "404 on the preview" is inaccurate.** 8 file links across 4 LLD notes (`lld/{elevator_system,parking_lot,rate_limiter,splitwise}.{py,cpp}`, 2 per note) all point at existing files. Clicking leaves the hash router for `/lld/<file>`; the frozen preview answers **HTTP 200 `text/html`** (SPA fallback `index.html`), and the app boots the **Today** desk ("Make it stick.", empty hash) — not a 404. On a host without SPA fallback it would 404. Shell route only intercepts relative `.md` and `#`; pre-existing limitation (reader + notes byte-identical to HEAD). | `curl` + runtime click/response capture: §5.3, §6.4; README.md:261 | **P2 docs** (README wording; owner docs/lead); limitation pre-existing (optional future in-app code viewer, out of scope) |
| F-4 | **3 pre-existing dead in-page anchors** (of 1,133 `#` links): `hld-api-gateway` TOC items 7–8 (`#architectural-topologies-centralized-vs-bff-vs-service-mesh`, `#popular-gateways-comparison-kong-envoy-nginx-aws-api-gateway`; no such headings exist — actual heading is `## Popular Gateways Comparison`) and `graph-notes` `#union-find` (actual heading id `union-find-disjoint-set`). Clicks are prevented and silently no-op (`scrollY` unchanged). Notes byte-identical to HEAD. | Static slug emulation + runtime: §5.2, §6.4 | **P3** — content/audit (leave as original; note as known limitation, or fix in a future source pass) |
| F-5 | **Docs/final-pass state observed mid-flight.** README (mtime 02:24) still carries the `TODO(lead)` block, "Round-2 hybrid QA — pending", pending report links and "Screenshots — Round-2 pending"; screenshots refreshed at 02:36 (now 38 total: 13 refreshed captures + 3 new full-notes captures). Hybrid reports: `reference-library-hybrid-content-audit.md` is this file; the functional report `reference-library-hybrid-qa.md` landed at 02:51 while this audit was finishing; the visual report `reference-library-hybrid-visual-qa.md` was not yet on disk at write time (visual QA was writing screenshots at 02:36). `index.html` source was updated at 02:43:55 (meta descriptions now mention structured references + full-notes archive) **after** the 02:22 frozen `dist/`, so `dist/index.html` and the preview still serve the old meta descriptions — a rebuild/re-verify is needed for the new meta to ship. Lead-reported post-QA edits to `ArchivePage` (`.archive-only-note` span wrap) and `LibraryPage`/CSS (active filter count background) likewise post-date the frozen `dist/`; they were not in the preview audited here. | §8, §9 (mtimes + `dist` vs preview meta) | **P2** — docs/lead (final pass once functional/visual reports land; rebuild + verify meta); expected mid-flight |
| F-6 | **Two docs inaccuracies in `content-model.md`.** (a) `:154` gives `[guide](ai-staff-llm-inference.md#section)` as an example of an intercepted `.md` link, but there are **0** `.md#fragment` links among the 91 notes, and `MarkdownViewer` only intercepts `href.endsWith('.md')` — a fragment form would **not** be intercepted (it would be left to the browser, i.e. dead). `findTopicByMarkdownPath` does strip `#`/`?`, so the intent is there, but the interceptor condition doesn't match it. No current user impact; use the existing form `[guide](ai-staff-llm-inference.md)` in docs or extend the interceptor. (b) `:280` HLD archive-only cell "the other 21 (13 Fundamentals + 12 Real-World)" is arithmetically misleading: the 21 archive-only HLD topics are **9 Fundamentals + 12 Real-World** (13/12 are the full section totals; 4 Fundamentals topics are studio-backed). | §5.1, §8 | **P2 docs** — docs/lead (a: docs wording or optional reader follow-up; b: one-cell wording fix) |
| F-7 | **Validator non-material gaps** (all invariants hold today; see §7.2): category counts and HLD/AI subgroup counts are not pinned (only section names/order + total 91); duplicate note basenames are not asserted for `findTopicByMarkdownPath` (0 collisions today); archive `.md` targets are not statically validated (797/797 resolve today); `fetchTopicContent`'s `import.meta.glob` roots are unguarded (currently exactly `content/**`, `graphs/**`, `scripts/sources/*.md`); `relatedReading` target existence unchecked (205/205 targets exist; unrendered). | §7.2 | **P3** — validator/lead (proportionate additions; none blocks hand-off) |

**No P0/P1:** no content loss, no structured-content drop or mutation, no broken internal note link, no broken canonical/Full-notes routes, no missing note path, no orphan or duplicate note, no duplicate bank copies, no Mermaid fallback or console error on any tested page (0 console warnings/errors/pageerrors across all runtime probes).

## 2. Method

1. **Static** (Node scripts): git-blob SHA-256 parity vs `git show HEAD:<file>`; catalog/reference/lesson/bank mapping; link/anchor/image inventory; `relatedReading` inventory; docs link/claim sweep; validator reading.
2. **Runtime** (headless Chromium per `.qa-tools/QA-SETUP.md`: `@sparticuz/chromium` + `playwright-core` at 1440×1000, `LD_LIBRARY_PATH`; frozen preview `4173`): all 20 structured pages field-by-field against content JSON; Full-notes CTA click-through for all 20; 10 representative full notes (including both bank notes and the graph note) with rendered-vs-source counts; all 25 dollar-bearing notes KaTeX scan; cross-link navigation, in-page anchor scroll, external README handling, code-link click, newsfeed toggle, legacy hashes, archive-only canonical route.
3. **Commands:** `npm run validate:content`, `npm run extract:questions`, `npx tsc --noEmit`.

## 3. Restoration parity vs `HEAD` (`6d92f67`)

Worktree files compared to `git show HEAD:<path>` by SHA-256. Caveat: restored archive files are untracked in the worktree while the index carries staged Round-1 deletions (`git status` shows `D` in the index and `??` in the worktree), so `git diff HEAD -- content` would be misleading; `git show HEAD:<file>` is the reference. `HEAD` has 90 `content/*.md` (the 88 notes + the 2 bank notes at their old `content/` paths); the hybrid restore moved the 2 bank notes to `scripts/sources/`, leaving 88 in `content/`.

| Group | Count | Result |
|---|---|---|
| `content/*.md` (all 88 worktree notes vs `HEAD:content/<f>`) | 88 | **88/88 byte-identical**, 0 mismatches, 0 missing in HEAD |
| Graph files: `graphs/graph-notes.md` + `graph_implementations.{cpp,py,ts}` | 4 | **4/4 byte-identical** |
| Root runnable code files: 9 folders (`backtracking`, `binary-search`, `dp`, `heaps`, `linked-lists`, `lld`, `stacks-queues`, `trees`, `trie`) | 32 | **32/32 byte-identical** (8×3 + 8 `lld`) |
| `scripts/sources/ai-production-interview-questions.md` vs `HEAD:content/ai-production-interview-questions.md` | 1 | **Byte-identical** (1,037 lines) |
| `scripts/sources/ai-interview-questions.md` vs `HEAD:content/ai-interview-questions.md` | 1 | **Exactly 1 changed line** (line 348; see below); 1,508 lines both |
| Restored legacy files: `MarkdownViewer.tsx`, `TableOfContents.tsx`, `NewsFeedInteractive.tsx`, `DiagramLightbox.tsx`, `themes.ts` | 5 | **5/5 byte-identical** |
| Duplicate bank copies in `content/` | 0 | `content/ai-interview-questions.md` and `content/ai-production-interview-questions.md` are absent; no duplicate note hashes among all 91 notes (91 unique SHA-256) |

**Intentional q10 cleanup (exactly one internal `.md` link removed):** `scripts/sources/ai-interview-questions.md:348` (the `ai-bank-q10` deeper note) differs from `HEAD:content/ai-interview-questions.md` on one line only: the sentence ends "…is in the [Staff LLM Inference & Architecture](ai-staff-llm-inference.md) guide." in HEAD vs "…is in the Staff LLM Inference & Architecture guide." now. This is the only diff. That is why HEAD's `.md` link count was **801** and the restored archive has **800** (see §5.1). `ai-production` has no such cleanup.

## 4. Inventory and mapping

Actuals from `src/data/topics.ts` (`TOPIC_META`), `src/content/tracks.json` + `src/content/tracks/*.json`, `src/content/questions.generated.json` and the filesystem:

| Invariant | Actual | Verdict |
|---|---|---|
| Catalog topics | **91** | ✅ |
| Category counts (Basics / DSA / LLD / Frontend / HLD / AI / Career) | **3 / 10 / 7 / 10 / 25 / 35 / 1** | ✅ |
| HLD sections | Fundamentals & Building Blocks **13**, Real-World Interview Questions **12** (sum 25; archive-only = 9 + 12 = 21) | ✅ |
| AI sections | Start Here **2**, Model Foundations **4**, LLM Apps & Agents **6**, Quality & Production **4**, Learning: AI Inference Infra **15**, Interview Practice **4** (sum 35; archive-only = 2/4/4/3/13/2 = 28) | ✅ |
| Studio-backed topics (lesson-backed ∪ bank-backed) | **20** — exact set matches validator `EXPECTED_STUDIO_TOPIC_IDS` (verified set equality; 18 + 2 below) | ✅ |
| Lesson-backed topics / lessons | **18 topics**, **19 lessons**; every lesson maps to exactly one existing topic; only `arrays` has 2 (`two-pointers`, `sliding-window`); every lesson's topic category matches its track's `shortTitle` (0 mismatches); unknown `topicId` = 0 | ✅ |
| Bank-backed topics / questions | **2 topics**, **73 questions**: `ai-interview-questions` **48** (45 Q + 3 prompts), `ai-production-questions` **25**; unknown `sourceTopicId` = 0; bank topics are AI-only; no topic is both lesson- and bank-backed | ✅ |
| Archive-only topics | **71** (no lessons, no bank questions) | ✅ |
| Notes: catalog `path`s | **91/91 resolve**; 91 distinct paths = 88 `content/` + 1 `graphs/` + 2 `scripts/sources/`; note inventory = **91** (88 + 1 + 2); **0 orphan notes**; every note mapped by exactly one topic | ✅ |
| Duplicate note basenames (for `findTopicByMarkdownPath`) | **0** (61 distinct internal `.md` target topics; all 797 links resolve) | ✅ (unasserted in validator — §7.2) |
| Duplicate topics/titles/ids | 0 duplicate ids, 0 duplicate titles, 0 unknown lesson/bank refs | ✅ |
| Track file ↔ `tracks.json` | 5 tracks (`dsa`, `lld`, `hld`, `ai`, `frontend`); 19/19 lesson ids mapped | ✅ |

Backing semantics: 18 lesson-backed + 2 bank-backed + 71 archive-only = 91; no topic is in two classes. `arrays` is the only multi-lesson topic.

### 4.1 Full 91-topic inventory (catalog order)

| # | id | Category / section | Note path | Studio backing |
|---|---|---|---|---|
| 1 | `python` | Basics | `content/python-fundamentals.md` | — (archive-only) |
| 2 | `cpp` | Basics | `content/cpp-fundamentals.md` | — (archive-only) |
| 3 | `uml` | Basics | `content/uml-diagrams.md` | — (archive-only) |
| 4 | `graphs` | DSA | `graphs/graph-notes.md` | — (archive-only) |
| 5 | `arrays` | DSA | `content/arrays.md` | lesson: `two-pointers`, `sliding-window` |
| 6 | `linkedlists` | DSA | `content/linked-lists.md` | — (archive-only) |
| 7 | `stacks-queues` | DSA | `content/stacks-queues.md` | — (archive-only) |
| 8 | `heaps` | DSA | `content/heaps.md` | — (archive-only) |
| 9 | `binary-search` | DSA | `content/binary-search.md` | lesson: `binary-search-boundaries` |
| 10 | `backtracking` | DSA | `content/backtracking.md` | — (archive-only) |
| 11 | `trees` | DSA | `content/trees.md` | — (archive-only) |
| 12 | `tries` | DSA | `content/tries.md` | — (archive-only) |
| 13 | `dynamic-programming` | DSA | `content/dynamic-programming.md` | lesson: `dp-recipes` |
| 14 | `oop` | LLD | `content/oop-design-patterns.md` | lesson: `patterns-that-earn-their-place` |
| 15 | `solid-principles` | LLD | `content/solid-principles.md` | lesson: `solid-in-interviews` |
| 16 | `lld-problems` | LLD | `content/lld-problems.md` | — (archive-only) |
| 17 | `lld-parking-lot` | LLD | `content/lld-parking-lot.md` | — (archive-only) |
| 18 | `lld-rate-limiter` | LLD | `content/lld-rate-limiter.md` | lesson: `rate-limiter` |
| 19 | `lld-splitwise` | LLD | `content/lld-splitwise.md` | — (archive-only) |
| 20 | `lld-elevator-system` | LLD | `content/lld-elevator-system.md` | — (archive-only) |
| 21 | `design-system` | Frontend | `content/frontend-design-system.md` | — (archive-only) |
| 22 | `solid-vue3` | Frontend | `content/solid-vue3.md` | — (archive-only) |
| 23 | `newsfeed` | Frontend | `content/frontend-newsfeed.md` | lesson: `newsfeed` |
| 24 | `autocomplete` | Frontend | `content/frontend-autocomplete.md` | lesson: `autocomplete` |
| 25 | `pinterest` | Frontend | `content/frontend-pinterest.md` | — (archive-only) |
| 26 | `rich-text-editor` | Frontend | `content/frontend-rich-text-editor.md` | — (archive-only) |
| 27 | `google-docs` | Frontend | `content/frontend-google-docs.md` | lesson: `collaborative-editing` |
| 28 | `design-tool` | Frontend | `content/frontend-design-tool.md` | — (archive-only) |
| 29 | `video-streaming` | Frontend | `content/frontend-video-streaming.md` | — (archive-only) |
| 30 | `radio-framework` | Frontend | `content/frontend-radio-framework.md` | — (archive-only) |
| 31 | `hld-fundamentals` | HLD / Fundamentals & Building Blocks | `content/hld-fundamentals.md` | — (archive-only) |
| 32 | `hld-process` | HLD / Fundamentals & Building Blocks | `content/hld-system-design-process.md` | lesson: `system-design-script` |
| 33 | `hld-radio` | HLD / Fundamentals & Building Blocks | `content/hld-radio-framework.md` | — (archive-only) |
| 34 | `hld-load-balancing` | HLD / Fundamentals & Building Blocks | `content/hld-load-balancing.md` | — (archive-only) |
| 35 | `hld-api-gateway` | HLD / Fundamentals & Building Blocks | `content/hld-api-gateway.md` | — (archive-only) |
| 36 | `hld-caching` | HLD / Fundamentals & Building Blocks | `content/hld-caching.md` | lesson: `caching` |
| 37 | `hld-databases` | HLD / Fundamentals & Building Blocks | `content/hld-databases.md` | — (archive-only) |
| 38 | `hld-messaging` | HLD / Fundamentals & Building Blocks | `content/hld-messaging.md` | lesson: `messaging-async` |
| 39 | `hld-cap` | HLD / Fundamentals & Building Blocks | `content/hld-cap-consistency.md` | lesson: `consistency-cap` |
| 40 | `hld-cdn` | HLD / Fundamentals & Building Blocks | `content/hld-cdn-media.md` | — (archive-only) |
| 41 | `hld-microservices` | HLD / Fundamentals & Building Blocks | `content/hld-microservices.md` | — (archive-only) |
| 42 | `hld-distributed` | HLD / Fundamentals & Building Blocks | `content/hld-distributed-systems.md` | — (archive-only) |
| 43 | `hld-security` | HLD / Fundamentals & Building Blocks | `content/hld-security.md` | — (archive-only) |
| 44 | `hld-interview-framework` | HLD / Real-World Interview Questions | `content/hld-interview-framework.md` | — (archive-only) |
| 45 | `hld-design-url-shortener` | HLD / Real-World Interview Questions | `content/hld-design-url-shortener.md` | — (archive-only) |
| 46 | `hld-design-news-feed` | HLD / Real-World Interview Questions | `content/hld-design-news-feed.md` | — (archive-only) |
| 47 | `hld-design-instagram` | HLD / Real-World Interview Questions | `content/hld-design-instagram.md` | — (archive-only) |
| 48 | `hld-design-chat-system` | HLD / Real-World Interview Questions | `content/hld-design-chat-system.md` | — (archive-only) |
| 49 | `hld-design-video-streaming` | HLD / Real-World Interview Questions | `content/hld-design-video-streaming.md` | — (archive-only) |
| 50 | `hld-design-ride-sharing` | HLD / Real-World Interview Questions | `content/hld-design-ride-sharing.md` | — (archive-only) |
| 51 | `hld-design-rate-limiter` | HLD / Real-World Interview Questions | `content/hld-design-rate-limiter.md` | — (archive-only) |
| 52 | `hld-design-autocomplete` | HLD / Real-World Interview Questions | `content/hld-design-autocomplete.md` | — (archive-only) |
| 53 | `hld-design-ecommerce` | HLD / Real-World Interview Questions | `content/hld-design-ecommerce.md` | — (archive-only) |
| 54 | `hld-design-web-crawler` | HLD / Real-World Interview Questions | `content/hld-design-web-crawler.md` | — (archive-only) |
| 55 | `hld-design-problems` | HLD / Real-World Interview Questions | `content/hld-design-problems.md` | — (archive-only) |
| 56 | `ai-interview-prep` | AI / Start Here | `content/ai-interview-prep.md` | — (archive-only) |
| 57 | `ai-study-plan` | AI / Start Here | `content/ai-study-plan.md` | — (archive-only) |
| 58 | `ai-ml-fundamentals` | AI / Model Foundations | `content/ai-ml-fundamentals.md` | — (archive-only) |
| 59 | `ai-deep-learning` | AI / Model Foundations | `content/ai-deep-learning.md` | — (archive-only) |
| 60 | `ai-llm-fundamentals` | AI / Model Foundations | `content/ai-llm-fundamentals.md` | — (archive-only) |
| 61 | `ai-fine-tuning` | AI / Model Foundations | `content/ai-fine-tuning.md` | — (archive-only) |
| 62 | `ai-prompting-tools` | AI / LLM Apps & Agents | `content/ai-prompting-tools.md` | — (archive-only) |
| 63 | `ai-rag` | AI / LLM Apps & Agents | `content/ai-rag.md` | lesson: `rag-in-production` |
| 64 | `ai-agents-workflows` | AI / LLM Apps & Agents | `content/ai-agents-workflows.md` | lesson: `agents-vs-workflows` |
| 65 | `ai-agent-harness` | AI / LLM Apps & Agents | `content/ai-agent-harness.md` | — (archive-only) |
| 66 | `ai-mcp` | AI / LLM Apps & Agents | `content/ai-mcp.md` | — (archive-only) |
| 67 | `ai-langchain` | AI / LLM Apps & Agents | `content/ai-langchain.md` | — (archive-only) |
| 68 | `ai-evaluation` | AI / Quality & Production | `content/ai-evaluation.md` | lesson: `eval-loop` |
| 69 | `ai-safety` | AI / Quality & Production | `content/ai-safety.md` | — (archive-only) |
| 70 | `ai-mlops` | AI / Quality & Production | `content/ai-mlops.md` | — (archive-only) |
| 71 | `ai-staff-llm-inference` | AI / Quality & Production | `content/ai-staff-llm-inference.md` | — (archive-only) |
| 72 | `ai-inference-overview` | AI / Learning: AI Inference Infra | `content/ai-inference-overview.md` | — (archive-only) |
| 73 | `ai-inference-life-of-a-call` | AI / Learning: AI Inference Infra | `content/ai-inference-life-of-a-call.md` | lesson: `life-of-an-llm-call` |
| 74 | `ai-inference-napkin-math` | AI / Learning: AI Inference Infra | `content/ai-inference-napkin-math.md` | — (archive-only) |
| 75 | `ai-inference-gateway-serving` | AI / Learning: AI Inference Infra | `content/ai-inference-gateway-serving.md` | — (archive-only) |
| 76 | `ai-inference-engine-surgery` | AI / Learning: AI Inference Infra | `content/ai-inference-engine-surgery.md` | — (archive-only) |
| 77 | `ai-inference-observability-profiling` | AI / Learning: AI Inference Infra | `content/ai-inference-observability-profiling.md` | — (archive-only) |
| 78 | `ai-inference-kernels-quantization` | AI / Learning: AI Inference Infra | `content/ai-inference-kernels-quantization.md` | — (archive-only) |
| 79 | `ai-inference-kv-cache` | AI / Learning: AI Inference Infra | `content/ai-inference-kv-cache.md` | lesson: `kv-cache` |
| 80 | `ai-inference-scheduling-concurrency` | AI / Learning: AI Inference Infra | `content/ai-inference-scheduling-concurrency.md` | — (archive-only) |
| 81 | `ai-inference-dense-sparse-moe` | AI / Learning: AI Inference Infra | `content/ai-inference-dense-sparse-moe.md` | — (archive-only) |
| 82 | `ai-inference-cluster-fleet` | AI / Learning: AI Inference Infra | `content/ai-inference-cluster-fleet.md` | — (archive-only) |
| 83 | `ai-inference-distributed` | AI / Learning: AI Inference Infra | `content/ai-inference-distributed.md` | — (archive-only) |
| 84 | `ai-inference-optimization` | AI / Learning: AI Inference Infra | `content/ai-inference-optimization.md` | — (archive-only) |
| 85 | `ai-inference-system-design` | AI / Learning: AI Inference Infra | `content/ai-inference-system-design.md` | — (archive-only) |
| 86 | `ai-inference-practice-interviews` | AI / Learning: AI Inference Infra | `content/ai-inference-practice-interviews.md` | — (archive-only) |
| 87 | `ai-system-design` | AI / Interview Practice | `content/ai-system-design.md` | — (archive-only) |
| 88 | `ai-coding-interviews` | AI / Interview Practice | `content/ai-coding-interviews.md` | — (archive-only) |
| 89 | `ai-interview-questions` | AI / Interview Practice | `scripts/sources/ai-interview-questions.md` | bank: 48 qs |
| 90 | `ai-production-questions` | AI / Interview Practice | `scripts/sources/ai-production-interview-questions.md` | bank: 25 qs |
| 91 | `principal-fullstack` | Career | `content/principal-fullstack.md` | — (archive-only) |

## 5. Links, anchors, assets

### 5.1 `.md` links in the 91 restored notes

| Metric | Observed | Notes |
|---|---|---|
| `.md` links total | **800** occurrences | = 797 internal + 3 external |
| Internal `.md` links | **797** occurrences → **61 distinct catalog topics**; **797/797 resolve** by basename to a catalog note | e.g. `ai-mlops` 44, `ai-inference-napkin-math` 42, `ai-inference-kv-cache` 38, `ai-staff-llm-inference` 37, `ai-evaluation` 37, `ai-inference-scheduling-concurrency` 33, `ai-system-design` 32, `ai-production-questions` 31, `ai-interview-questions` 6; smallest counts 1 (`python`, `linkedlists`, `hld-load-balancing`, …) |
| Links targeting the 2 bank notes | `ai-interview-questions` **6**, `ai-production-questions` **31** | all resolve to `scripts/sources/ai-*.md` and route to `/notes/<id>` |
| Internal `.md` links with `#fragment` | **0** | so the `href.endsWith('.md')` interceptor covers all current internal links; docs example issue in F-6 |
| External `.md` links | **3 occurrences, 2 distinct URLs** — GitHub READMEs, left to the browser: `https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md` ×2 (in `ai-inference-engine-surgery`) and `https://github.com/sgl-project/sglang/blob/main/sgl-router/README.md` ×1 (in `ai-inference-scheduling-concurrency`) | not intercepted: `defaultPrevented=false`, browser request issued (§6.4) |
| HEAD comparison | HEAD: 801 `.md` links (798 internal + 3 external); q10 cleanup removed exactly 1 internal link (`ai-staff-llm-inference.md`) → 797 internal / 800 total | matches README:260, content-model:154 |
| Unresolved / broken | **0** | static basename resolution; also clicked samples for studio and bank targets (§6.4) |

### 5.2 In-page `#` anchors

- **1,133** occurrences, **860 distinct** targets. Static resolution against heading ids generated by the same slugifier (`slugify` in `MarkdownViewer`, incl. collapsed-slug alias spans): **1,130/1,133 resolve**, **3 dead** (F-4): `hld-api-gateway` ×2 (targets have no matching heading; actual heading `## Popular Gateways Comparison` slugs to `popular-gateways-comparison`) and `graph-notes` `#union-find` (actual id `union-find-disjoint-set`). Both notes are byte-identical to HEAD.
- Runtime click samples (smooth scroll, hash unchanged, target scrolled to top of viewport): `arrays` `#what-is-an-array` (19/19 anchors resolvable; scrollY 0→1327, target top 85), `hld-databases` `#relational-vs-non-relational` (15/15; scrollY 0→1071, top 85), `graphs` `#fundamentals` (11/12; scrollY 0→975, top 85). Dead-anchor click in `hld-api-gateway` is prevented and leaves `hash` and `scrollY` unchanged; target element absent.

### 5.3 Relative code-file links, images, `relatedReading`

- **Code-file links = 8 occurrences / 8 distinct targets**, 4 LLD notes × 2: `content/lld-elevator-system.md` → `lld/elevator_system.py` + `lld/elevator_system.cpp`; `lld-parking-lot.md` → `lld/parking_lot.{py,cpp}`; `lld-rate-limiter.md` → `lld/rate_limiter.{py,cpp}`; `lld-splitwise.md` → `lld/splitwise.{py,cpp}`. **All 8 files exist** and are byte-identical to HEAD. Also 2 literal `](params)` occurrences inside C++ code blocks in `cpp-fundamentals.md` (not links; regex false positives). Runtime click behaviour: F-3 / §6.4.
- **Images/assets:** only **1** image reference across the 91 notes — an external teaching example `https://attacker.example/log?data=...` in `ai-safety.md`; **no local images/assets**, no missing local assets. (Other links are external `https://…` prose links; not assets.)
- **`relatedReading` (unrendered provenance):** **205 entries across the 73 bank questions, 17 distinct `.md` targets**; all 17 target files exist as notes. No target filename/URL appears in rendered DOM text or hrefs on any structured page (0 absent-phrase hits across 20 pages). Exempt from the `.md` prose guard by design; `.md` prose guard covers rendered fields only.

## 6. Structured reference fidelity (20 studio-backed pages) — unchanged and intact

### 6.1 Field-by-field runtime comparison (20/20)

For each of the 20 `/reference/<id>` pages, the harness independently derived expected rendered text from the source JSON (`tracks/*.json`, `questions.generated.json`) using the same `marked` inline/block pipeline as `RichText`/`RichBlocks`, then verified every rendered field is present in the page text, and verified per-question/per-check structure in the DOM.

| Check | Coverage | Result |
|---|---|---|
| Pages rendered with correct `h1` | 20/20 | ✅ |
| Rendered lesson/block fields on page | 19 lessons; 77 sections, 77 visuals, 74 callouts, 229 body paragraphs, 46 bullets, 77 listen-for signals; lesson title/kicker/promise/mental model/lens/skeleton/trap; 38 checks (prompt, options, explanation); 111 cards (front/back); 38 authored questions (prompt, answer, deeper 131, follow-ups 96, red flags 120, tags 113); all visual kinds (`chain`, `steps`, `compare`, `formula`, `code`) | **0 missing fields**; all 20 pages pass (19/19 lessons rendered, etc.) |
| Code visual payloads | every `.code-visual pre` compared to source `visual.code` | 0 missing |
| Authored + bank question counts | authored `.reference-question--authored` = 38; bank `.reference-question--bank` = 73; bank sections = 19 (14 AI interview sections + 5 production tracks); rendered bank titles = **69** (73 − 4 deduped) | 20/20 pages match expected counts |
| Q45–48 dedupe retained | `ai-bank-q42…q45` = Questions 45–48, `title === prompt`: each has **0** `.reference-question-title`, exactly **1** `.reference-question-prompt`, prompt text matches; the other 69 bank questions render their title | ✅ (`ai-interview-questions`) |
| Retrieval-check correctness | every `.reference-check` has exactly one `.is-correct` option, matching JSON `answer` index, with the text "Correct answer" (not colour-only); 38/38 checks | ✅ |
| `relatedReading` unrendered | 17 target `.md` names + URLs absent from DOM text/hrefs on all 20 pages; `](` in body text 0 (one literal `](` in `oop` is inside a code snippet, not a markdown link; `.md` anchors/mentions 0) | ✅ |
| `hints` unrendered | all authored hints absent from the 20 pages except the known Round-1 false positive (a hint phrase that also appears in a card/skeleton); hint-only phrases checked: 0 leaked. Bank questions carry no hints. `.md`-in-hints guard remains for Answer/Mock. | ✅ |
| `.md` in rendered structured prose | `a[href$=".md"]` = 0, any `a[href*=".md"]` = 0, raw text `.md` mentions = 0, `](` = 0 on all 20 pages | ✅ (validator rejects `.md` in rendered fields; `relatedReading` exempt) |
| Checks/cards/etc. counts | lessons 19, checks 38, cards 111, authored 38, bank 73, titles 69, bank sections 19, code visuals all match source across 20 pages | ✅ |
| Footer + Full-notes CTAs | every page: footer **91** links = **20** `#/reference/:id` + **71** `#/notes/:id`, **7** groups, exactly **1** `aria-current="page"` pointing at the current `#/reference/<id>`, copy contains "20 studio-backed" and "71 open"; header `.reference-fullnotes-link` and footer `.reference-foot-fullnotes` both `#/notes/<id>` | ✅ 20/20 |
| CTA click-through | header CTA clicked on all 20 → `#/notes/<id>`, archive `h1` = topic title, `.reader-content article` (or newsfeed for `newsfeed`) rendered; archive page has ≥2 links back to `#/reference/<id>` (toolbar + strip/footer; lesson-backed and bank-backed alike) | ✅ 20/20 (`cta.ok`) |
| Archive → structured back-links | `newsfeed`/lesson-backed: guided strip links (lessons + Structured reference), toolbar "Structured reference", footer link; bank-backed: strip "Open structured reference" + Answer lab + Practice, toolbar, footer; archive-only: honest `.archive-only-note` and 0 `/reference/` links | ✅ (samples + all-20 CTA checks) |

### 6.2 KaTeX — actual versus expected notes (brief correction, F-1/F-2)

Scan of all 25 notes containing ≥2 `$` (all remaining 66 notes have no `$`, so no math path):

- **Real KaTeX renders (12 notes, 199 `.katex`; display counts match source `$$` blocks):** `hld-design-news-feed` 59 (8 display + 51 inline; 0 raw `$$`, 0 `\text{` residue), `hld-design-instagram` 27 (4), `hld-design-url-shortener` 19 (6), `hld-design-ride-sharing` 19 (4), `hld-design-autocomplete` 17 (3), `hld-design-rate-limiter` 13 (0 display, 13 inline), `hld-interview-framework` 13 (0; real unit math), `hld-design-chat-system` 11 (3), `hld-design-web-crawler` 6 (2), `hld-design-video-streaming` 5 (4), `hld-design-ecommerce` 5 (0), `frontend-newsfeed` 5 (0; e.g. `$12\text{MP}$`, `$1600\text{px}$`). KaTeX samples check out (`\frac`, `\text`, `\rightarrow`, `\checkmark`, etc.).
- **False-positive KaTeX (3 notes, 4 spans):** `ai-inference-napkin-math` 2, `lld-parking-lot` 1, `ai-inference-system-design` 1 — detail in F-1. `ai-inference-napkin-math` otherwise renders currency `$` correctly (29 `$` remain in text); its 10 tables, 1 code block and 1 Mermaid diagram render.
- Display-math parity on real notes: news-feed 8/8, instagram 4/4, url-shortener 6/6, ride-sharing 4/4, autocomplete 3/3, chat-system 3/3, web-crawler 2/2, video-streaming 4/4; no raw `$$` or `\text{` residue observed there.

### 6.3 Full-notes rendering spot checks (10 notes; rendered vs source)

Source counts from the same `marked` parse used by the reader (GFM tables, fenced code, headings); rendered counts from the DOM in the frozen preview. `pre`/`code.hljs` expectations exclude Mermaid fences (replaced by `.mermaid-wrapper`). "Tail" is DOM article text including the final rendered content (all notes rendered to their last source section; heading-text checks are covered by the heading parity in the static check and DOM heading counts below).

| Note | Lines | Headings h1/h2/h3 source = DOM | Tables | Code blocks (`pre` = `code.hljs`) | Mermaid wrappers (canvas svg) | KaTeX (display) | TOC entries source = DOM | Result |
|---|---|---|---|---|---|---|---|---|
| `arrays` (`#/notes/arrays`) | 1,860 | 1/19/39 = 1/19/39 | 10 = 10 | 80 = 80/80 | 13 (13) + 52 toolbar buttons; 0 raw fallback; 0 failed | 0 (0) | 18 = 18 | ✅ |
| `hld-databases` | 417 | 1/16/40 = 1/16/40 | 13 = 13 | 4 = 4/4 | 5 (5) | 0 (0) | 15 = 15 | ✅ |
| `ai-inference-napkin-math` | 280 | 1/16/0 = 1/16/0 | 10 = 10 | 1 = 1/1 | 1 (1) | **2 false positives** (0 display) | 15 = 15 | ⚠ F-1 only |
| `ai-inference-kv-cache` | 236 | 1/15/0 = 1/15/0 | 5 = 5 | 1 = 1/1 | 2 (2) | 0 (0) | 14 = 14 | ✅ |
| `trees` | 1,687 | 1/13/33 = 1/13/33 | 11 = 11 | 59 = 59/59 | 10 (10) | 0 (0) | 12 = 12 | ✅ |
| `lld-elevator-system` | 786 | 1/6/8 = 1/6/8 | 5 = 5 | 2 = 2/2 | 1 (1) | 0 (0) | 6 = 6 | ✅ (2 code links → §6.4) |
| `ai-interview-questions` (bank) | 1,509 split (`wc -l` 1,508) | 1/19/49 = 1/19/49 | 2 = 2 | 0 = 0/0 | 0 (0) | 0 (0) | 18 = 18 | ✅ 48 Qs (45 Q + 3 prompts) rendered; no raw markdown |
| `ai-production-questions` (bank) | 1,038 split | 1/13/47 = 1/13/47 | 1 = 1 | 0 = 0/0 | 2 (2) | 0 (0) | 12 = 12 | ✅ 25 Qs rendered |
| `graphs` (graph note) | 1,858 | 1/13/38 = 1/13/38 | 8 = 8 | 51 = 51/51 | 16 (16) | 0 (0) | 12 = 12 | ✅ |
| `hld-design-news-feed` (feed note; switched to Notes tab) | 407 | 1/11/18 = 1/11/18 | 2 = 2 | 6 = 6/6 | 2 (2) | 59 (8) | 10 = 10 | ✅ |
| `frontend-newsfeed` (feed note; Notes tab) | 392 | — | 9 = 9 | 5 = 5 | 1 (1) | 5 (0) | 10 | ✅ toggle both ways, §6.4 |

- No truncation observed: every rendered heading count matches source; tables/pre/hljs/Mermaid/KaTeX counts match source; heading text parity holds (the only "missing heading text" in the first pass was an artifact of the audit's whitespace handling around inline `<code>`/`<strong>` in headings, corrected — 0 real mismatches); rendered article text lengths track source (e.g. `ai-interview-questions` full note; `graphs` full 1,858-line note).
- **Mermaid:** `arrays` 13 wrappers = 13 `.mermaid-canvas svg` + 52 toolbar buttons = 65 total svg; 0 raw `pre code.language-mermaid`, 0 wrappers without a canvas svg; each other Mermaid-bearing rep: wrappers = canvas svg = source count (5, 1, 2, 10, 1, 2, 16, 2). No `language-mermaid` fallback and **0 console warnings/errors/pageerrors** across all runtime probes.
- **`ai-interview-questions` full-note fidelity:** 1,509 lines; 48 questions (Q1–Q45 + 3 design prompts) render; 2 tables; headings 1/19/49 match source; 18 TOC entries (h2s excluding "Table of Contents"); full 1509-line note present (tail content rendered). `ai-production-questions`: 25 questions; 2 Mermaid (track overview diagrams), 1 table; headings 1/13/47; 12 TOC entries. Both bank notes are the **raw `scripts/sources` markdown** (same files the extractor reads), not old `content/` copies: `ai-interview-questions` includes the q10 line cleanup (no dead `ai-staff-llm-inference.md` link); `ai-production` is byte-identical to its old content copy. q10's link removal is the only content difference; both notes keep their other `.md` links (6 and 31 internal targets).
- **Newsfeed interactive:** `frontend-newsfeed` opens on the **Interactive Feed & Image Uploader** (2 toggle tabs, `aria-pressed` `true/false`, `.reader-newsfeed` rendered, no article/TOC); switching to **System Design Notes & Calculations** renders the article (33 h1–h3, 9 tables, 5 `pre`, 1 Mermaid, 10 TOC entries, hash unchanged `#/notes/newsfeed`); switching back restores the interactive feed. `hld-design-news-feed` (and the other feed topic) expose the same toggle and render the article on Notes. Hash route unchanged throughout.
- **LLD code links in `lld-elevator-system`:** 2 anchors `href="lld/elevator_system.py"` and `lld/elevator_system.cpp` (no `target`); §6.4.

### 6.4 Navigation and link behaviour (runtime)

- **Internal `.md` cross-link → `/notes/<target>`:** in `ai-inference-cluster-fleet`, clicking "KV Cache Management" (`ai-inference-kv-cache.md`, a studio-backed target) → `#/notes/ai-inference-kv-cache`, archive `h1` "KV Cache Management", article rendered, 3 links back to `#/reference/ai-inference-kv-cache` — stays in the full-notes layer, as designed. In `ai-inference-practice-interviews`, clicking the "Production AI Interview Questions" link (`ai-production-interview-questions.md`) → `#/notes/ai-production-questions`, `h1` "Production AI Interview Questions", 3 structured back-links. **797/797 internal targets resolve statically.**
- **External `.md` (GitHub README) left to the browser:** `defaultPrevented=false`; clicking issued a browser request to `https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md` (intercepted/aborted by the audit to avoid leaving the app; page URL moved to the navigation target/error). 2 such anchors in `ai-inference-engine-surgery`, 1 in `ai-inference-scheduling-concurrency`. Not SPA-intercepted.
- **Code link click:** clicking `lld/elevator_system.py` caused a document navigation to `http://127.0.0.1:4173/lld/elevator_system.py`; response **HTTP 200 `text/html`**, app boots Today (`h1` "Make it stick.", `today` true, `archive` false, hash empty) — leaves the reader; not a 404 on this preview. See F-3.
- **Legacy raw hashes:** `#arrays` → structured Arrays reference (`h1` "Arrays", `.reference-head` true); `#hld-databases` → full notes (`h1` "Databases & Storage", archive true, `.archive-only-note` shown, TOC 15 entries). Router's `topicIds` = all 91; canonical mapping verified in code + these samples.
- **Archive-only canonical route:** `#/reference/hld-databases` renders the archive page with the honest "No structured studio reference for this topic yet — the original full notes are below…" note and 0 `/reference/` links; same content at `#/notes/hld-databases`.

## 7. Validator and extractor review

### 7.1 Run output

`npm run validate:content` (exit 0):

```
Track validation: 5 tracks, 19/19 lessons, 38 authored questions, 111 cards
Extracted bank: 73 questions
Full-notes archive: 91 notes (88 content + 1 graph + 2 bank sources)
Reference topics: 91 (20 studio-backed: 18 lesson-backed + 2 bank-backed; 71 archive-backed)

Content is valid.
```

0 warnings, 0 errors. `npx tsc --noEmit` (exit 0) also passed after the lead's post-QA source edits.

**Extractor:** `npm run extract:questions` re-run; `src/content/questions.generated.json` SHA-256 before and after = `3a3f4b12d69920ca07ef2a440700a1ec64e5dc354bee9c321f5b7c23f5d30e30` (unchanged; README's `3a3f4b12…`). `SOURCES` in `scripts/extract-questions.mjs` = `scripts/sources/ai-interview-questions.md` (`sourceTopicId: ai-interview-questions`, 48 expected) and `scripts/sources/ai-production-interview-questions.md` (`sourceTopicId: ai-production-questions`, 25 expected). Extracted bank: 48 (45 Q + 3 design prompts) + 25 = 73; generated JSON unchanged (deterministic). Source headings: 45 `### Q` + 3 `### Prompt` in the primary note; 25 `### Q` in the production note.

### 7.2 Validator review (post-change)

**Verified enforced** (read `scripts/validate-content.mjs` and mapped to checks):

- Pins: `EXPECTED_REFERENCE_TOPICS 91`, `EXPECTED_STUDIO_TOPICS 20`, `EXPECTED_LESSON_BACKED_TOPICS 18`, `EXPECTED_BANK_BACKED_TOPICS 2`, `EXPECTED_ARCHIVE_BACKED_TOPICS 71`; archive inventory `88/1/2`; `EXPECTED_BANK_TOPIC_PATHS` (2 bank topics must map to `scripts/sources/ai-*.md`; graph topic to `graphs/graph-notes.md`; `scripts/sources` limited to the two bank notes); `EXPECTED_LESSONS 19`, `EXPECTED_AUTHORED_QUESTIONS 38`, `EXPECTED_BANK_QUESTIONS 73`, `EXPECTED_CARDS 111`, `EXPECTED_UNIQUE_QUESTION_IDS 111`; bank counts 48/25; `EXPECTED_STUDIO_TOPIC_IDS` exact 20-id set; exact 7 categories and HLD/AI section names/order in `CATEGORY_ORDER`/`CATEGORY_SECTION_ORDER`; exact key allow-lists (`TOPIC_KEYS` includes `path`/`badge`, lesson/section/visual/callout/lens/check/card/question/track keys; typo/unknown keys rejected).
- Catalog: `TOPIC_META` parsed; duplicate topic ids rejected; titles required; category valid; HLD/AI topics require a configured `section` and non-HLD/AI topics must not have one; topic `path` required, `.md`, under `content/`, `graphs/` or `scripts/sources/`, no `..`, and must exist on disk; bank/graph path constraints; distinct note paths = 91; orphan note check (every discovered markdown note under the three roots must be mapped); `TOPICS` must be exactly `export const TOPICS: Topic[] = TOPIC_META;` once with no trim/filter/slice, and static catalog-write/mutation patterns rejected (array mutators, assignments, increments, Reflect/Object writes, `delete`).
- Studio backing: every lesson `topicId` must resolve; lesson category must match track `shortTitle`; every bank question `sourceTopicId` required and must resolve; bank-backed topics must be AI; a topic cannot be both lesson- and bank-backed; every topic is exactly one of lesson-backed / bank-backed / archive-only and the union is the pinned 20-id studio set in both directions (no split drift); bank-backed topics are exactly the two expected ids; 18 + 2 + 71 = 91.
- `.md` prose guard: `checkMarkdownLinks` is invoked on lesson fields (title/kicker/promise/mentalModel, sections, visual prose, callout, lens, checks, cards), authored question fields (`title/prompt/answer/deeper/followUps/redFlags/hints`), bank fields (`title/prompt/answer/deeper/followUps/redFlags/hints` and `section`/`source`), and visual prose. `relatedReading` is not in the guard loops (unrendered provenance; still type-checked); **archive markdown is never scanned** and its `.md` links are handled by `MarkdownViewer` + `findTopicByMarkdownPath`. This matches the hybrid exemption (old structured-only "path forbidden"/"markdown loader rejected" rules are gone; the catalog now requires archive paths and `fetchTopicContent` exists in `topics.ts` with `import.meta.glob(['../../content/**/*.md','../../graphs/**/*.md','../../scripts/sources/*.md'])`; `vite.config.ts` has `assetsInclude: ['**/*.md']`).
- Other: lesson/track/module/card/check/questions counts and shapes (3–5 sections, 2 checks, 2 authored questions, 3–6 cards, 111 unique question ids across authored + bank), duplicate question/track/lesson ids, visual/lens/check/card shapes, bank render-field shapes.

**Gaps (none fails today; proportionate additions recommended — F-7):**

1. **Category counts and HLD/AI subgroup counts are not pinned.** `EXPECTED_CATEGORIES` and section names/order are pinned, and total = 91, 20 studio, 71 archive, but a topic could move from HLD to AI (if given a valid AI section) or between HLD sections/AI sections without breaking the validator or failing docs' 3/10/7/10/25/35/1 and 13+12 / 2/4/6/4/15/4 claims. Actuals verified by this audit: 3/10/7/10/25/35/1; HLD 13/12; AI 2/4/6/4/15/4. Recommend adding `EXPECTED_CATEGORY_COUNTS` and `EXPECTED_SECTION_COUNTS` assertions (cheap; makes README/content-model counts validator-enforced).
2. **Duplicate note basenames are not asserted** even though `findTopicByMarkdownPath` resolves by basename and the 797 internal links rely on it. 0 collisions today (61 target topics); add an assertion that all 91 note basenames are unique.
3. **Archive internal `.md` targets are not statically validated** by the validator (documented in content-model:154). 797/797 resolve today by basename; this audit's static check covers it. Optional lightweight validator check: every relative `.md` link target in the 91 notes maps to a catalog basename (skip scheme URLs and `#` fragments); it would preserve the archive exemption while catching future dead links.
4. **`fetchTopicContent` glob scope is unguarded:** the old structured-only "path forbidden/markdown loader" rejection was removed, and the restored loader's glob roots (`content/**`, `graphs/**`, `scripts/sources/*.md`) are currently correct, but nothing statically pins them; a future edit could bundle `docs/` or other markdown. Add a static source check that the `import.meta.glob` roots are exactly those three and that `assetsInclude` remains `['**/*.md']`.
5. **`relatedReading` shape/targets unchecked** beyond type (array of strings). 205/205 entries map to 17 existing note files and it is unrendered; optional provenance assertion (each entry is a markdown link to an existing note basename), low priority.
6. **`TOPIC_META` is parsed statically, not imported at runtime.** Exact-export + mutation guards make `TOPICS === TOPIC_META` safe; low risk. Note the static parser's flat-object constraint is documented in content-model ("no nested braces / no `}` in strings").
7. **Minor docs/validator mismatch:** `TOPIC_KEYS` allows `description`, and both `TopicMeta`/`Topic` declare it optional, but no topic uses it and content-model's catalog shape omits it; harmless today.

Non-gaps verified: old "path forbidden"/"markdown loader rejected" rules removed; 91/20/18/2/71 pins; 19/38/73/111/111; exact studio ID set; note existence + inventory + orphan; allow-lists include `path`/`badge`; TOPICS parity/mutation; structured-only `.md` guard with archive + relatedReading exemptions.

## 8. Counts and docs cross-check

### 8.1 Claims vs actuals

| Claim (README / content-model / redesign) | Actual (verified) | Status |
|---|---|---|
| 91 topics; 20 studio-backed; 18 lesson-backed; 2 bank-backed; 71 archive-only | 91 / 20 / 18 / 2 / 71 | ✅ |
| 91 notes = 88 `content/*.md` + 1 graph note + 2 bank sources | 88 + 1 + 2 = 91 (91 unique hashes) | ✅ |
| 35 runnable code files = 32 root (9 folders) + 3 graph implementations | 32 + 3 = 35; 32 root = 8×3 + 8 LLD; graphs 3 | ✅ |
| 5 tracks · 19 lessons · 111 cards · 38 authored · 73 bank · 111 unique | 5 / 19 / 111 / 38 / 73 / 111 (validator + independent counts) | ✅ |
| Categories 3/10/7/10/25/35/1 | 3/10/7/10/25/35/1 | ✅ |
| HLD 13 Fundamentals + 12 Real-World; AI 2/4/6/4/15/4 | 13 + 12 = 25; 2/4/6/4/15/4 = 35 | ✅ (HLD archive-only cell wording — F-6b) |
| 48 + 25 bank questions | 48 (45 Q + 3 prompts) + 25 | ✅ |
| 800 `.md` links = 797 internal + 3 external (2 distinct URLs); HEAD 801; 797 resolve | 800 / 797 / 3 / 2; HEAD 801; 797 resolve; bank targets 6 + 31 | ✅ |
| 17 notes / 205 `relatedReading` entries | 205 entries, 17 distinct target notes, all exist, unrendered | ✅ |
| 8 code links across 4 LLD notes | 8 occurrences / 8 distinct files across 4 notes; all exist | ✅ (but README "404 on preview" ✗ — F-3) |
| 5 restored legacy files; legacy reader restored; dark slab intentional; 13 refreshed captures + 3 new full-notes captures | 5/5 byte-identical; dark slab present (`.reader-archive[data-theme="midnight"]`); screenshots now 38 total at 02:36: 13 desktop-day + 13 desktop-night + 12 mobile-day + 0 mobile-night, including 3 full-notes (`desktop-day-full-notes.png`, `desktop-night-full-notes.png`, `mobile-day-full-notes.png`); 13 refreshed + 3 new = 16 files touched at 02:36 | see §8.2 |

### 8.2 Screenshots, docs links, stale claims, banners, mid-flight state (observed 02:20–02:58 UTC)

- **Screenshots:** 38 PNGs in `docs/screenshots/` at write time: originally 35; **16 files touched at 02:36** = 13 refreshed captures (`desktop-day-{learn,library,reference,reference-bank,track}`, `desktop-night-{learn,library,reference,reference-bank,track}`, `mobile-day-{learn,library,reference}`) + 3 new `*-full-notes.png`. This matches the README TODO plan ("13 refreshed Round-1 captures + 3 new full-notes captures"). Counts: desktop-day 13, desktop-night 13, mobile-day 12, mobile-night 0, full-notes 3. README:253 (mtime 02:24) still says "Screenshots — Round-2 pending… Final list/counts are pending" — **stale as of 02:36**; expected mid-flight docs final pass (F-5). No screenshot is referenced as a missing file in docs; docs link to the `docs/screenshots/` directory, not individual files.
- **Local doc links:** 21 relative links across the 7 docs; all exist. 5 flagged by a naive regex are inline-code examples, not links (`[RAG](ai-rag.md)` and `[guide](ai-staff-llm-inference.md#section)` in `content-model.md:154`; `..md`, `\d+`, `ai-staff-llm-inference.md` in QA report code/backticks). 0 broken links; 0 image links.
- **Stale Round-1 claims:** no current-state occurrences of "20 reference topics", "no markdown archive"/"markdown removed", or "no dark slab" in README/content-model/redesign-ideas. The only matches are clearly historical/superseded: README:9 (hybrid restore note: Round 1 "retired the archive"), README:251 (Round-1 reports historical), redesign-ideas:30/76/89/104 (Round-1 history/why hybrid), and the Round-1 reports themselves. README:5's "20 topics the studio teaches or asks" is the current studio-backed count, not a stale claim.
- **Round-1 report banners:** all four carry explicit banners at the top — `reference-library-qa.md`, `reference-library-visual-qa.md`, `reference-library-content-audit.md`: "Round 1 — superseded by hybrid restore (all 91 notes restored; see Round-2 hybrid reports)… historical… Round-2 hybrid QA reports are pending."; `qa-report.md`: "Historical — pre-migration (Round 1)… hybrid restore…". ✅
- **Hybrid reports / README pending (observed 02:52):** `docs/reference-library-hybrid-qa.md` landed at 02:51; this content audit is the second hybrid report; `docs/reference-library-hybrid-visual-qa.md` was not yet on disk at write time (visual QA was writing screenshots at 02:36). README carries the `TODO(lead)` HTML comment (README:237–243), "Round-2 hybrid QA — pending" (README:9, 250) and pending report links (README:150–152); content-model and redesign-ideas say hybrid QA is pending. These are **expected mid-flight**; final docs pass should update once functional/visual reports land. The README TODO expects this file at `docs/reference-library-hybrid-content-audit.md` — it exists now.
- **Post-freeze source edits vs frozen `dist/`:** `dist/` mtime **02:22** (frozen preview; assets `index-COHZB6fM.js`, `index-VCBrpSIB.css`); `index.html` source mtime **02:43:55** — its meta descriptions now include "structured studio references … and the full original deep-dive notes archive" (name + og), while `dist/index.html` and the preview still serve the old descriptions ("…for DSA, low-level design, system design, AI engineering and frontend systems." / "…an answer lab and a timed mock room."). Lead also reports post-QA edits to `ArchivePage` (`.archive-only-note` span wrap) and library active-filter count background; these post-date `dist/`. **Runtime here audited the frozen 02:22 build**; the new meta/layout edits need a rebuild + preview verification before hand-off. (F-5)
- **Other docs wording findings:** F-6a (`content-model.md:154` `.md#fragment` example; 0 such links; interceptor only `href.endsWith('.md')`); F-6b (HLD archive-only "the other 21 (13 Fundamentals + 12 Real-World)" → should be 9 + 12 archive-only, 13/12 are section totals; AI "the other 28" is correct: 2/4/4/3/13/2); README:261 "(a 404 on the preview)" vs observed 200 fallback + Today; redesign-ideas:76 "removed 70+ original deep-dive notes" is loose historical phrasing (the removed archive was 91 notes: 88 content + graph note + 2 bank; 90 content notes in HEAD); content-model catalog shape omits allowed-but-unused `description`; `.archive-strip--guided`/`--bank` are unstyled dead modifier classes in `ArchivePage.tsx` (no CSS references; cosmetic only); `docs/content-model.md` lesson map (19 rows) matches actual 19/19; discipline table matches actual for Basics/DSA/LLD/Frontend/Career and totals for HLD/AI; README/content-model claims for 91/20/18/2/71, 91 notes, 35 code, 5/19/111/38/73/111, categories, HLD/AI subgroups all present and correct.

## 9. Limitations / unverified

- **Frozen build only.** All runtime evidence is from the 02:22 `dist/` on 4173. Lead's post-QA edits (`ArchivePage` `.archive-only-note` span wrap, library filter count background, `index.html` meta at 02:43:55) are not in that build; they were not runtime-verified here. `npx tsc --noEmit` passed after those edits (02:54).
- **Browser coverage:** all 20 structured pages were runtime-verified field-by-field. Full-note browser checks covered 10 representative notes + the 3 feed topics' toggle + 25-note KaTeX scan + targeted navigation; the other ~81 notes were verified by byte-parity + static heading/link/anchor checks, not each individually rendered in a browser. Heading/SHA parity and link inventory cover all 91 statically.
- **Not in content scope / not re-tested here:** Library/Search palette runtime, all 91 route sweep, visual/a11y/contrast, auth/theme layouts — covered by functional/visual QA. Router mapping for all 91 ids (`topicIds` set; `/reference` vs `/notes` split; legacy raw hashes; archive-only canonical route) verified in source + samples.
- **Runtime "tail" heuristic:** not used as a pass/fail criterion for completeness; heading counts/text parity + tables/code/Mermaid/KaTeX/TOC counts + byte parity are the completeness evidence. Some source tails are code blocks/tables whose DOM text whitespace differs, so a raw last-140-char check was noisy; it was discarded in favor of the count/heading checks.
- **Docs and screenshots were changing during the audit** (screenshots at 02:36; `index.html` at 02:43:55; lead post-QA edits). Statements about docs/screenshot state are timestamped observations, not predictions.
- **No P0/P1 to escalate immediately.** P2 items are F-1 (pre-existing KaTeX/currency), F-3/F-5/F-6 (docs/meta) and are reported to the lead.

## 10. Prioritized fixes and owners

| Priority | Item | Owner | Recommendation |
|---|---|---|---|
| P0 | — | — | None |
| P1 | — | — | None |
| P2 | F-1 false-positive KaTeX on currency (4 spans, 3 notes) | product/reader (+ content owner disposition) | Tighten the inline-math tokenizer in `MarkdownViewer.tsx` so currency pairs (`$12/hour … $8,760`, `$5 = **$10`, `$12/hour: ≈$0.84`) are not treated as math (e.g. don't treat a closing `$` followed by a digit / markdown delimiter as a math close, or require math content not to end a word right before a `$` followed by currency digits). Keep notes byte-identical to HEAD; document as a known pre-existing reader limitation until fixed. |
| P2 | F-3 README:261 "404 on the preview" | docs/lead | Reword to observed behaviour: relative code links leave the SPA; the frozen preview serves the SPA fallback (HTTP 200 `index.html`) and boots the Today desk with an empty hash (a dead end); on a non-fallback static host it would 404. Keep the "run locally" guidance. |
| P2 | F-5 docs final pass + rebuild | docs/lead | After functional/visual reports and final screenshots land: update README TODO/pending bullets (hybrid reports, screenshot list/counts 38 = 13 refreshed + 3 full-notes), remove TODO; rebuild `dist/` so the updated `index.html` meta (02:43:55) and post-QA Archive/Library edits ship; re-verify preview meta. |
| P2 | F-6 docs wording (`content-model.md`) | docs/lead | (a) Replace `[guide](ai-staff-llm-inference.md#section)` with an existing link form (or note that fragments are not intercepted; 0 exist today). (b) Fix HLD archive-only wording: "the other 21 (9 Fundamentals + 12 Real-World; section totals 13/12)". |
| P3 | F-4 3 dead in-page anchors | content/audit | Leave original notes byte-identical; note as known limitation. If a future content pass is allowed, fix TOC targets in `hld-api-gateway` (items 7–8) and `graph-notes` (`#union-find` → `#union-find-disjoint-set`), or add alias anchors. |
| P3 | F-7 validator assertions | validator/lead | Add: `EXPECTED_CATEGORY_COUNTS` (3/10/7/10/25/35/1) and `EXPECTED_SECTION_COUNTS` (HLD 13/12; AI 2/4/6/4/15/4); unique note-basename assertion; optional archive `.md` target check; static guard on `fetchTopicContent` glob roots + `assetsInclude`; optional `relatedReading` provenance check. |
| P3 | Minor docs/cleanup | docs/product | Document or drop allowed-but-unused topic `description`; remove/rename dead `.archive-strip--guided/--bank` modifiers; tighten redesign-ideas:76 "70+" historical phrasing to 91 notes if editing. |
| Info | F-2 brief correction | — | KaTeX is on 11 HLD notes + `frontend-newsfeed`; `ai-inference-napkin-math` has no LaTeX (its 2 `.katex` are F-1). |

## 11. Evidence index (scripts removed with scratch)

- Static results: parity manifest (88 content / 4 graph / 32 root code / 5 legacy / bank diff), catalog & mapping, link/anchor/image inventory, `relatedReading`, docs link/claim sweep.
- Runtime results: 20 structured page snapshots + CTA click-throughs; 10 full-note snapshots + source counts; 25-note KaTeX scan; 7-note sample contexts; cross-link/anchor/external/code-link/newsfeed/legacy-hash probes; console log (0 warning/error/pageerror).
- Commands: `npm run validate:content` (pass), `npm run extract:questions` (hash unchanged), `npx tsc --noEmit` (pass).
- Scratch directory `.qa-tools/qa-hybrid-content/` was removed after this report was written; no product source, config or other docs were edited by this audit (`docs/reference-library-hybrid-content-audit.md` only).
