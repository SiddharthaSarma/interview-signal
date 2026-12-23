# Reference library hybrid restore — visual & accessibility QA (Round 2)

> **Post-audit note — LLD content refinement.** After this audit, the five LLD machine-coding notes (`content/lld-problems.md` and the four worked problems) were editorially rebuilt for readability, the inline-math tokenizer gained a currency guard that removes the four F-1 false positives, and the 8 relative `lld/*` code links were removed (the complete runnable files now live in each page's appendix). The 35 runnable code files remain byte-identical to HEAD. Wherever this report records note byte-parity, LLD code-link dead ends, or the currency false positives, it describes the pre-refinement state; see [lld-content-refinement.md](lld-content-refinement.md).

**Task:** `task-17` — independent visual/a11y QA + refreshed docs screenshots for the hybrid reference library.
**QA:** `qa-hybrid-visual` (independent of the implementation agents; no product source/config edited).
**Audit window:** 2026-12-22 02:23–02:56 UTC (first pass on the frozen build; post-fix re-verification in Addendum A).
**Build audited:** frozen `dist/` served by the lead at `http://127.0.0.1:4174` (and `4173`): `assets/index-COHZB6fM.js`, `assets/index-VCBrpSIB.css`, 173 assets. QA did **not** rebuild or restart the previews.
**Scope:** Library (91 topics / 7 categories), full-notes archive layer (`/notes/:id` + `/reference/:id` archive alias), `NewsFeedInteractive` embed (interactive + notes modes), structured reference pages with the new "Read the original full notes" CTA(s) and 91-topic footer, Learn/Track copy, theme, keyboard, contrast, tap targets, reduced motion, links, and docs screenshots.
**Verdict at first pass:** **P0: none. P1: 1** (mobile `.archive-only-note` flex-columns layout on all 71 archive-only notes) and **P2: 7** listed below. The P1 and one P2 (Library active-filter chip contrast) were fixed in source by the lead after this audit; re-verification is recorded in **Addendum A**. Everything else in the matrix is **PASS**.
**Post-fix verdict (Addendum A, rebuilt `index-DBoVRzHY.js` / `index-CjnpK6mT.css`, 02:59 UTC):** **PASS — no open P0/P1.** P1-1, P2-1 and P2-8 are **resolved and re-verified**; the remaining P2s (P2-2, P2-3, P2-4, P2-5, P2-6, P2-7) are legacy/low-severity follow-ups and do not block this round.

> **Fix status note.** This report is the audit trail of the build frozen at `index-COHZB6fM.js`. Section 4 records the defects as found; the lead then applied fixes for **P1-1** (wrap `.archive-only-note` copy in a `<span>`) and **P2-1** (Library active-filter count background `--signal` → `--signal-deep`) and updated `index.html` meta copy. Addendum A records the post-rebuild re-verification and the recaptured screenshots. Do not treat the "Open" labels in §4 as current until Addendum A is read.

> **Palette-pass note (post-QA).** After this audit the full-notes archive slab's `data-theme="midnight"` tokens were re-pointed from the legacy blue/cyan palette to the Signal studio palette: the `midnight` block in `src/index.css` now carries the studio night tokens and `src/studio/archive-reader.css` remaps the slab to the studio's pine/cream/signal dark-panel palette in day mode. Rows below naming the slab background `rgb(10, 14, 23)`, sky-blue accents/focus `rgb(125, 211, 252)`, "identical in day & night", or the old Mermaid/NewsFeed colours describe the **pre-pass** build; the current slab resolves `rgb(14, 42, 33)` in day mode and `rgb(23, 34, 29)` at night, with `#8fb8ff` focus and studio orange accents. The `NewsFeedInteractive` muted-caption P2 (3.73:1) is resolved by the new tokens (≥5.06:1 day / ≥5.26:1 night). The three full-notes captures in `docs/screenshots/` were refreshed to the studio-matched slab; all other findings and captures remain the Round-2 record.

---

## 1. Method & environment

### Browser / harness

- Headless Chromium via `@sparticuz/chromium` + `playwright-core` from `/root/projects/dsa/.qa-tools/node_modules`, launched from `/root/projects/dsa/.qa-tools` with `LD_LIBRARY_PATH=/root/projects/dsa/.qa-tools/libs/usr/lib/x86_64-linux-gnu` (per `.qa-tools/QA-SETUP.md`). Playwright's own Chromium was not used.
- Fresh browser context per load: default state (no seeded progress), `deviceScaleFactor: 1`, `reducedMotion: 'no-preference'` unless noted. Theme seeded via `localStorage['signal:theme']` or the UI toggle. For theme-persistence checks the context was created **without** the preseed init script so a reload could not be overwritten by QA's own seed (the first theme run was discarded for that reason; results below are from the clean run).
- Viewports: **1440×1000**, **1024×900**, **390×844**, **360×780**. Themes: **day** and **night** (localStorage `signal:theme`; applied as `html[data-mode]`).
- Captured on every load: `console` errors, `pageerror`, `requestfailed`; `document/body.scrollWidth` vs `innerWidth`; visible viewport-overflow offenders outside scroll containers; visible `h1..h6` order; interactive elements with empty accessible name; landmarks/labels; archive/slab/CTA/footer component facts; table/pre internal-scroll facts. Warning-only Mermaid messages were not treated as errors (none appeared to be errors; `mermaid` wrapped SVGs all rendered).

### Coverage

- **Matrix:** 11 routes × viewports × themes = **76 full page loads**:
  - `/library` — 1440, 1024, 390, 360 × day/night (8)
  - `/notes/hld-databases` (archive-only HLD) — 4 viewports × day/night (8)
  - `/notes/arrays` (studio-topic full notes with strip + structured link) — 4 × 2 (8)
  - `/notes/ai-interview-questions` (bank full notes) — 4 × 2 (8)
  - `/notes/ai-inference-napkin-math` (KaTeX + tables + task list) — 1440/390 × 2 (4)
  - `/notes/newsfeed` and `/notes/hld-design-news-feed` — 4 × 2 and 1440/390 × 2 (12)
  - `/reference/hld-databases` (archive via canonical alias) — 4 × 2 (8)
  - `/notes/lld-elevator-system` (LLD note with relative code links) — 1440/390 × 2 (4)
  - `/reference/arrays` and `/reference/ai-interview-questions` (structured layer) — 4 × 2 each (16)
- **Interaction passes:** Library filter/search/empty/clear + keyboard Tab/Enter/Space; archive skip-link, sticky TOC, scroll-spy, TOC click/keyboard jumps, TOC last-entry jump, real Tab-walk to the TOC; mobile/1024 TOC behaviour; theme toggle + persistence on Library/archive desktop and mobile; `NewsFeedInteractive` interactive↔notes toggles on both feed ids at 1440/390; internal `.md`, in-page `#`, external GitHub `.md` and LLD relative link clicks; header/footer CTA and footer topic-link clicks + keyboard/hover/focus; archive alias header/title comparison; reduced motion; Mermaid zoom + enhanced viewer; KaTeX; task-list toggle persistence; table internal scroll at 390/360; code copy with clipboard permission.
- **Contrast:** rendered-pixel sampling, not CSS-only. For each element: scroll it into view, read its computed text colour/size/weight, hide all glyphs with `*{color:transparent!important; -webkit-text-fill-color:transparent!important; text-shadow:none!important}`, screenshot the viewport, decode through canvas, sample a 5×3 grid (15 points) inside the element's box, alpha-composite the text colour over each sampled background, compute WCAG 2.1 contrast, report the **worst** sample (plus range). Large text = ≥24px, or ≥18.66px at weight ≥700 → 3.0:1; everything else → 4.5:1. **96 samples**: archive `hld-databases` day/night @1440 + archive `arrays` day @390; Library day/night @1440; structured `arrays` day/night @1440; `NewsFeedInteractive` day/night @1440. **93/96 pass**, 2 contrast fails (P2-1, P2-2) and 2 selector misses (in-body markdown link sample; see §7).
- **Tap targets:** measured at 390/360 for Library actions/filters/title links/search; archive back link, strip links, copy buttons, Mermaid tool buttons, feed tabs, task-list checkboxes; structured header/footer CTA, footer topic links, track cards, text links; TOC at 1440. WCAG 2.2 2.5.8 (24×24, or 24px-spacing exception) used, as in Round 1.
- **Screenshots:** 13 existing captures refreshed + 3 new full-notes captures (16 total), read back with the image reader (see §6).

### Scripts / artifacts

All QA scripts, raw JSON and scratch shots lived under `.qa-tools/qa-hybrid-visual/` and were removed before hand-off. `docs/reference-library-hybrid-visual-qa.md` and `docs/screenshots/**` are the only workspace files QA changed.

---

## 2. Pass/fail matrix

| Area | Checks | Result |
|---|---|---|
| Library content / copy | 91 `.library-item`; 7 groups (Basics 3, DSA 10, LLD 7, Frontend 10, HLD 25, AI 35, Career 1); HLD 2 subgroups (13+12); AI 6 subgroups (2/4/6/4/15/4); rows 18×3-action + 2×2-action + 71×1-action = 129 actions; badges 71 `--archive`, 20 `--notes`, 18 `--studio`, 2 `--bank`; stats **91/20/71/19**; lede/foot copy matches (20 studio-backed = 18 lesson-backed + 2 bank-only; 71 archive-only open original notes; 19 guided lessons) | **PASS** |
| Library layout / overflow | 4 viewports × 2 themes: page overflow 0, viewport overflow 0, no overlap, action buttons fit/wrap (390/360), filter chips wrap, bottom-nav active Library | **PASS** |
| Library interactions | Filter AI → 35 items / 1 group / 6 subgroups, heading "35 topics in AI · ML, LLM apps, agents and inference"; search "caching" → 1 (Caching), clear button shown; "zzzzzz" → empty state "Nothing on the shelf matches that."; clear → 91 & All topics; DSA filter via keyboard **Space** → 10 items; keyboard **Enter** on an action → `#/notes/python` | **PASS** |
| Library keyboard / focus | Real Tab walk to first action button (25th stop from rail start): `:focus-visible`, ring `solid 2px rgb(31,95,184)`, Enter follows `href`; filters are buttons; title links ≥26px high | **PASS** |
| Library contrast | Archive badge 4.64 day / 7.23 night; studio 8.00 / 8.07; notes 7.36 / 10.58; bank 9.34 / 8.19; topic badge 4.64 / 7.23; Study lesson 4.67 / 7.38; outline action 15.79 / 13.77; item sub 7.23 / 5.77; lede 6.96 / 11.07; inactive filter 6.56 / 9.14; **active filter chip 4.21 day (FAIL, P2-1), 7.14 night**; title/stat values large-text pass | **FAIL (P2-1)** |
| Archive routes — structure | 11 routes incl. alias, bank, napkin, newsfeed, LLD: 0 page overflow at all 4 viewports × 2 themes; single **visible** `h1`; markdown duplicate h1 is `display:none` (not in a11y tree); heading order has no level jumps; landmarks: `main#main-content`, `aside[aria-label="Signal navigation"]`, `aside[aria-label="On this page"]`, navs `Studio`, `Learning tracks`, `Full notes sections`, `Quick navigation`; archive slab is `<section class="reader-archive" data-theme="midnight" aria-label="Full notes for …">` | **PASS** |
| Archive slab theme | Slab `data-theme="midnight"`, bg `rgb(10, 14, 23)` in **both** day and night; shell/page stays day (`body rgb(241,237,226)`) or night (`body rgb(16,24,20)`); header is transparent over the page and its text/borders swap with the shell; no clash observed; `html[data-mode]` set in the inline `index.html` head script before paint | **PASS** |
| Archive-only note | `.archive-only-note` on 71 archive-only topics: desktop/1024 one line (47px); **390 → 119px, 360 → 156px, text split into 3 columns** | **FAIL (P1-1)** |
| Archive header / context | Light header: back link `#/library`; eyebrow "Full notes · <category>[ · section]"; h1 topic title; sub explains studio-backed vs archive-only; `.archive-badge` when topic has one (e.g. bank "feed"); strip for studio-backed (guided lessons + "Structured reference" link; bank strip for bank-backed) or archive-only note; toolbar pill "Full notes", title, meta "Long read · original notes", optional "Structured reference" link | **PASS** |
| Mermaid | `hld-databases` 5 wrappers → 5 canvas SVGs; `arrays` 13 → 13; `napkin-math` 1 → 1; `lld` 1 → 1; `newsfeed` notes 1; 0 unrendered `pre code.language-mermaid`; toolbars 4 buttons each (28×28, labelled Zoom out/Zoom in/Reset zoom/Open enhanced viewer + role=toolbar); zoom-in → 125%, SVG width 276→345 and `is-zoomed`; reset → 100%; hover toolbar opacity 1; enhanced viewer: `role=dialog aria-modal=true aria-label="Enhanced diagram viewer"`, 5 buttons 32×32 (Zoom out/in, Fit, Actual size, Close), SVG rendered, body scroll locked, page overflow 0, **Escape closes**, hash unchanged; canvas `overflow-x:auto` | **PASS** |
| KaTeX | `ai-inference-napkin-math`: 2 `.katex`, 0 `.katex-error`, 0 leftover `$$`, rendered `.katex` width 92×18, font `KaTeX_Main, math, "Times New Roman", serif`, no horizontal overflow at 1440/390 | **PASS** |
| Code / copy / tables / task lists | `arrays`: 80 `code.hljs` + 80 copy buttons; copy button writes code to clipboard, label "Copy" → "Copied" → "Copy" (~2s); tables: 13 on `hld-databases` / 10 `arrays` / 2 bank / 10 napkin / 5 lld; at 390/360 scrolling tables are 7/13, 4/10, 1/2, 9/10, 2/5 respectively and **all** use `overflow-x:auto` on the table itself; setting `scrollLeft=80` works with page scrollX 0 and page overflow 0; `pre` all `overflow-x:auto` (80/80 on arrays; 0 needed to scroll at 360; longest block fits/wraps); task list: 10 checkboxes on `ai-inference-napkin-math`, 12 on bank notes; each has a meaningful `aria-label` (its checklist text); toggling persists to `topic-checklist:<id>` and survives reload | **PASS** |
| TOC — sticky / jump / spy | 1440: `.reader-toc` `position: sticky`, computed top 94px, rect top **94** mid-page (topbar bottom 74), TOC bottom 733 within 1000px viewport; scroll-spy marks `.is-active` + `aria-current="location"`; click entry 6 of 18 → hash unchanged `#/notes/arrays`, target heading top **85** (11px clear of the 74px topbar), active = "In-Place Techniques"; last entry → "Implementations" top 85 (scrollY 28519); keyboard **Enter** on first TOC link → "What is an Array?" top 85, hash unchanged; **Space** on second → "Memory Layout & Indexing" top 85, hash unchanged; focus ring on dark slab `solid 2px rgb(125,211,252)`; `aria-label="Jump to …"` on every button | **PASS** |
| TOC — keyboard reachability | Real Tab walk from page load: first TOC button is stop **197** on `arrays` (196 earlier stops: 32 copy buttons, 52 Mermaid tool buttons, 12 rail, 26 links, 74 other), stop **60** on `hld-databases` (59 earlier: 4 copy, 20 Mermaid, 12 rail, 20 links, 3 other); TOC `<aside>` follows `.reader-content` in DOM | **FAIL usability (P2-3)** |
| TOC at ≤1199 (1024, 390, 360) | `.reader-toc` computed `display:none`; 18 TOC buttons remain in DOM but hidden; **no alternative** mobile TOC (`details`/summary or other) exists; legacy behaviour (old CSS hides TOC <1200) — accepted, flagged as usability (P2-3) | **PASS (legacy) / note** |
| NewsFeedInteractive | Both `#/notes/newsfeed` and `#/notes/hld-design-news-feed`, 1440/390 (+1024/360 in matrix): interactive mode is default (`#interactive-newsfeed-simulator`, 896px wide @1440 / 328 @390, 2162px tall; CSS vars + Tailwind computed: panel `border-radius:16px`, bg `rgb(17,24,39)`, 60 flex utilities, 19 rounded utilities, flex layout works with the dark slab); toggle "System Design Notes & Calculations" → simulator removed, one `.markdown-body` (newsfeed: 5 `hljs`, 1 Mermaid; hld-design-news-feed: 6 `hljs`, 2 Mermaid), single visible h1, 10-entry TOC visible @1440/hidden @390, overflow 0; toggle back → simulator returns; `aria-pressed` flips; 0 console/network errors | **PASS** |
| NewsFeedInteractive a11y | 1440: 0 unnamed controls; **390/360: 3 unnamed icon-only buttons** (post "Share" buttons: `<span class="hidden sm:inline">Share</span>` is display:none at <640, button has no `aria-label`/`title`, hit 16×16); textarea has placeholder but no `<label>`/`aria-label`; auto-compress checkbox is named by its wrapping label (QA's simple scan false-positive); hidden file input not focusable; muted text contrast 3.73:1; accent 8.28; secondary 5.71; title 16.96 | **FAIL (P2-2, P2-4)** |
| Structured reference | `#/reference/arrays`, `#/reference/ai-interview-questions` at 4 viewports × 2 themes: layout/TOC/strip/ModelAnswer unchanged; 2 "Read the original full notes" CTAs (header `.reference-fullnotes-link` + footer `.reference-foot-fullnotes`), both visible and point to `#/notes/<id>`; CTA row + caption fits at 390/360; no overflow; structures/headings unchanged; no console errors | **PASS** |
| Structured footer | `.reference-foot`: 99 links = 91 `.reference-foot-list` topic links + 5 track cards + 3 text links; 7 discipline labels (`Basics, DSA, LLD, Frontend, HLD, AI, Career`) + 2 headings ("All reference topics", "Guided tracks"); 20 topic links → `/reference/<id>`, 71 → `/notes/<id>`; current topic has `aria-current="page"` + underline; heights **1548px @1440 / 1975 @1024 / 3446 @390 & 360**; page overflow 0 at all; focus rings on header CTA, footer CTA, footer topic link, track card all `solid 2px rgb(31,95,184)` offset 3; hover changes colour on header CTA (`rgb(23,36,31)`→`rgb(169,58,22)`), topic link (`rgb(67,83,75)`→`rgb(169,58,22)`), track card; footer CTA keeps signal-deep text but its arrow changes muted→signal-deep + translates 1px,-1px and its underline border changes; keyboard **Enter** on header CTA → `#/notes/arrays`; footer CTA → `#/notes/arrays`; footer topic "Caching" → `#/reference/hld-caching` (structured, no slab); "Python Fundamentals" → `#/notes/python` (slab + only-note) | **PASS** |
| Archive alias `/reference/<archive-id>` | `#/reference/hld-databases` and `#/reference/python` render the archive page identically to `/notes/<id>` (same eyebrow/title/sub/badge/only-note/slab/TOC/rail active) and stay in the Library context (topbar section "Library", breadcrumb topic title); document title differs: **"Reference · Signal"** on `/reference/*` vs **"Full notes · Signal"** on `/notes/*` | **PASS with note (P2-7)** |
| Links | Internal `.md`: "AI Inference Infrastructure overview" on `napkin-math` → `#/notes/ai-inference-overview`, slab, h1 "AI Inference Infra — Overview", single markdown body; in-page `#`: 15 anchors in `hld-databases`, `#sql-databases` → target top 85, hash unchanged, TOC active "SQL Databases"; external GitHub `.md` (`engine-surgery` → `…/blob/master/tools/server/README.md`, stub network): not intercepted, leaves app in the **same tab** to the GitHub URL (`target`/`rel` absent); LLD relative code links: see P2-5 | **PASS (external/LLD notes)** |
| Theme | Library: day→night via visible control (`.theme-toggle` rail @1440 / `.topbar-theme` @390, 44×44), `html[data-mode]` day→night, body `rgb(241,237,226)`→`rgb(16,24,20)`, stored `night`, label flips, reload persists; mobile toggle + reload persists (`night`); archive: day→night, body/header text swap, slab stays `data-theme=midnight` + `rgb(10,14,23)`, stored night, reload persists; no flash by construction (inline head script reads `localStorage['signal:theme']` and sets `data-mode` before the app boots) | **PASS** |
| Skip link | `a.skip-link` "Skip to content" `href="#main-content"`; first Tab on fresh archive & Library; hidden until focused (slides in; measured `y=12` after ~300ms); Enter → **hash unchanged** (`#/notes/arrays` / `#/library`), focus moves to `main#main-content`, `scrollY=74`, main top 0 | **PASS** |
| Reduced motion | `prefers-reduced-motion: reduce` emulated on archive and Library: `matchMedia` true; `html { scroll-behavior: auto }`; `.page-enter` `animation-name:none`; TOC/link/toolbar transitions `1e-05s` (0.01ms, effectively none; CSS uses ~0 for reduced motion), library item animation none, button transition `0s`; TOC jump to "In-Place Techniques" lands target top 85 within 200ms with hash unchanged | **PASS** |
| Console / network | 76 matrix loads + all interaction loads: **0** console errors, **0** pageerrors, **0** request failures. (One `pageerror` in an early test run was QA accidentally activating a copy button in a headless context without clipboard permission — see P2-6; not reproducible in normal use.) | **PASS (see P2-6)** |
| Docs screenshots | 13 refreshed + 3 added, all 16 read back; viewport-only 1440×1000 / 390×844; fresh default state; no loading/error/blank frames | **PASS (recaptures in Addendum A)** |

---

## 3. What changed vs Round 1 (what the screenshots show)

- **Library:** Round 1 "The reference shelf. Built from the studio." (20/19/73/5) → **"The long shelf. Go deeper."** with 91 topics, 7 categories, stats **91 reference topics / 20 studio-backed / 71 original notes / 19 guided lessons**; archive-only rows carry "Original notes" + "Read full notes"; studio rows carry "N studio lessons" + "Full notes" + Study lesson/Reference/Full notes; bank-only rows carry "N bank questions" + "Full notes" + Reference/Full notes. HLD and AI show their subgroup headings.
- **Structured reference:** unchanged studio layout; a new header row **"Read the original full notes ↗"** with the caption "Diagrams, code, tables and Q&A — the complete original deep dive." appears below the stat pills (arrays/bank screenshots), and the footer now carries the 91-topic index + the full-notes CTA.
- **Learn:** copy/layout unchanged from Round 1 ("Five tracks turn the studio's lessons into a sequence you can actually finish."; 5/19/111/111); fresh state ("Not started", 0 rings).
- **Track:** route note changed to **"Every lesson opens its structured reference entry — and the original full note is one click away."** (Round 1: "Every lesson opens its reference entry."). Fresh state "Not started", "Start track".
- **Full notes (new):** light studio header + optional strip/archive-only note + dark `.reader-archive[data-theme=midnight]` slab with custom "Full notes" toolbar pill, "Long read · original notes", sticky TOC, legacy MarkdownViewer (Mermaid, KaTeX, hljs, tables, task lists, copy buttons, code tabs) and same-tab legacy links.

---

## 4. Defects & findings

### P1-1 — Archive-only note collapses into 3 columns on mobile (all 71 archive-only topics)

- **Routes:** every archive-only topic at **390×844 and 360×780** (day and night), e.g. `#/notes/hld-databases`, `#/reference/hld-databases`, `#/notes/python`, `#/notes/lld-elevator-system`, `#/notes/ai-inference-napkin-math`, `#/reference/python`; also the alias routes.
- **Selector:** `.archive-page .archive-only-note` (the "No structured studio reference for this topic yet — the original full notes are below. The **structured shelf** and **guided tracks** cover the studio-backed topics." callout).
- **Evidence (pre-fix, `index-COHZB6fM.js`):** `Q1 mobile-day-full-notes.png` shows the callout as three side-by-side text columns with large gaps; measured at 390: note height **119px**, flex children: icon 14px, text run at x=52 width **75px** (5 lines), "structured shelf" 59px, "and" 21px, "guided tracks" 40px, tail "cover the studio-backed topics." 31px wide at x=319 (5 lines); at 360: note height **156px**, 7 lines in the 75px column; at 1440/1024: 47px, one line. Cause: `.archive-only-note` is `display:flex; flex-wrap:nowrap` on a `<p>` whose children are bare text nodes plus inline `<a>`/`<strong>`; each text run and inline element becomes an anonymous flex item and shrinks independently on narrow widths. Desktop fits only because the sum of items fits one line.
- **Impact:** new component visually broken on every archive-only full-notes page at mobile (38–43% of the page's first viewport on `hld-databases` mobile); content is still present and the links are operable, so not P0. Flagged as P1 visual; lead may downgrade to P2 if acceptable for ship.
- **Suggested fix:** wrap the callout copy in a single `<span>` (icon stays a flex item), or make the callout block layout with the icon floated/absolutely positioned. (Lead applied the `<span>` wrap in source after this audit; re-verified in Addendum A.)

### P2-1 — Library active filter chip: 4.21:1 in day mode

- **Route/viewport:** `#/library` @1440 day (same CSS at all widths); `.library-filter.is-active` ("All topics 91" chip).
- **Evidence (rendered-pixel):** foreground `rgb(241,237,226)` cream on active chip background `rgb(196,71,29)` signal = **4.21:1** (required 4.5:1; 12px/600, not large text). Night: 7.14:1 (active chip is cream/white bg in night tokens) — passes. Inactive chip day 6.56:1, night 9.14:1. The 15-sample range was 4.21–13.72 because the grid's corner points fall outside the rounded pill onto paper; the worst inside-chip sample is the 4.21 value.
- **Impact:** one AA shortfall on the Library's primary filter state; legible but below AA. (All new badges/buttons pass; see contrast table.)
- **Suggested fix:** darken the day active chip background (e.g. `--signal-deep` or `--ink` with paper text) or use ink text on the current signal bg. (Lead changed the count-chip background to `--signal-deep`; re-verified in Addendum A.)

### P2-2 — `NewsFeedInteractive` muted captions: 3.73:1 in both themes

- **Routes:** `#/notes/newsfeed` and `#/notes/hld-design-news-feed`, interactive mode, 1440 (same inside the midnight slab day and night).
- **Selector:** elements using `text-[var(--text-muted)]` inside `#interactive-newsfeed-simulator` (e.g. composer subtitle / timestamps/captions).
- **Evidence (rendered-pixel):** fg `rgb(100,116,139)` on bg `rgb(17,24,39)` = **3.73:1** (12px/400, required 4.5). Secondary text 5.71:1, accent 8.28:1, panel title 16.96:1 all pass.
- **Impact:** low-contrast secondary copy inside the restored legacy embed only; no failure in the Markdown notes' prose.
- **Suggested fix:** use `--text-secondary` (5.71:1) or a lighter muted token inside the midnight slab for these captions.

### P2-3 — Archive TOC is keyboard-late; no mobile/1024 TOC alternative

- **Routes:** all full-notes pages; measured `#/notes/arrays` and `#/notes/hld-databases` @1440.
- **Evidence:** the TOC `<aside>` is rendered **after** `.reader-content` in `.reader-grid` (CSS grid places it in the right column, DOM/tab order puts it last). Real Tab walk from page load reaches the first TOC button at **stop 197** on `arrays` (196 earlier stops: 32 copy buttons, 52 Mermaid toolbar buttons, 12 rail links, 26 links, 74 other), and at **stop 60** on `hld-databases` (59 earlier: 4 copy, 20 Mermaid, 12 rail, 20 links, 3 other). Once focused, keyboard operation is correct: Enter/Space jump to the heading (top 85, hash unchanged, `aria-current="location"`), focus ring `solid 2px rgb(125,211,252)` on the dark slab.
- **Also:** at 1024 and below, `.reader-toc` is `display:none` (legacy CSS `<1200`) and there is **no** collapsed `<details>` TOC or other alternative (unlike the structured ReferencePage, which has a collapsed TOC at ≤1240). `#/notes/*` on 1024/390/360 therefore has no in-page navigation at all; only browser scroll/back. Legacy behaviour, accepted for parity, but a real usability cost on 30k–150k-px notes.
- **Suggested fix (non-blocking):** move the TOC aside before `.reader-content` in DOM (or add a "Jump to contents" link), and consider reusing the structured page's collapsible TOC at ≤1199.

### P2-4 — `NewsFeedInteractive` post "Share" buttons are icon-only, unnamed, 16×16 at <640px

- **Routes/viewports:** `#/notes/newsfeed`, `#/notes/hld-design-news-feed` at 390/360 (both themes). At 1440/1024 there are 0 unnamed controls.
- **Evidence:** at 390/360 the accessible-name scan finds **3 unnamed `button.flex.items-center.gap-1.5`** per feed (one per seeded post), each **16×16**; the only label text is `<span class="hidden sm:inline">Share</span>` (display:none below 640) and the button has no `aria-label`/`title`. The engagement bar uses `justify-between`, so horizontal spacing likely saves the 24px-spacing exception, but the accessible name is empty. (Like/comment/repost buttons expose only their numeric count as the name, e.g. "4" — not descriptive, also worth labelling.)
- **Lower-severity notes on the same embed:** the post textarea relies on `placeholder` only (no `<label>`/`aria-label`); the hidden file input is not focusable; the auto-compress checkbox is named via its wrapping `<label>Auto-compress (WebP)</label>` (QA scan false-positive, not a defect). No `aria-pressed` on like/filter toggles.
- **Suggested fix:** `aria-label="Share post"` (and e.g. `aria-label="Like post"`/`"Comment"`/`"Repost"`) on the engagement buttons; label the textarea.

### P2-5 — LLD relative code links leave the app and land on Today (preview) / 404 (static host) — known pre-existing limitation

- **Route:** `#/notes/lld-elevator-system`, block "Runnable files: `lld/elevator_system.py` · `lld/elevator_system.cpp`" (the only note with `lld/...` links; 2 links, `target`/`rel` absent; non-`.md` relative links are not intercepted by MarkdownViewer).
- **Observed click (stub network not needed; preview):** navigating to `http://127.0.0.1:4174/lld/elevator_system.py` returns **HTTP 200 `text/html`** (preview SPA fallback) and renders the **Today** page (`document.title "Today · Signal"`, h1 "Make it stick.", empty hash) at the `/lld/…py` URL. On a static host without SPA fallback this would be a 404. Either way the user loses the note and gets no explanation. (A screenshot `lld-link-target.png` was captured during QA; scratch removed.)
- **Assessment:** pre-existing legacy content/navigation behaviour, not introduced by the hybrid restore; it does read badly in full-notes UX because the link promises runnable files and dumps the reader out of the note. **Not a blocker** — call it a known limitation / **P2 follow-up**; recommend rendering these as plain code text, or intercepting relative `lld/*` links with an inline "source files aren't bundled in this build" notice, or pointing at the repo.

### P2-6 — Copy button has no failure feedback when clipboard permission is denied

- **Routes:** any full-notes page with code, e.g. `#/notes/arrays` (80 buttons), `#/notes/hld-databases` (4).
- **Evidence:** with clipboard permission granted, click → button becomes "✓ Copied" (`text-[var(--accent)]`), clipboard contains the exact code block (`address(arr[i]) = base_address + i × element_size\n`), resets to "Copy" after ~2s — **PASS**. In headless/denied-clipboard conditions, `navigator.clipboard.writeText()` rejects; the handler (`MarkdownViewer.tsx` copy handler) has no `try/catch`, so it surfaces as an unhandled `NotAllowedError: Failed to execute 'writeText' on 'Clipboard': Write permission denied.` pageerror and the button stays "Copy" with no explanation.
- **Impact:** low; normal browsers on localhost/HTTPS grant write on a user gesture. Robustness/legacy note — add `.catch()` + "Copy failed" state if touched.

### P2-7 — Archive alias `/reference/<archive-id>` uses the wrong document title

- **Routes:** `#/reference/hld-databases` vs `#/notes/hld-databases`; `#/reference/python` vs `#/notes/python`.
- **Evidence:** visible content and header are identical between aliases (eyebrow "Full notes · HLD · Fundamentals & Building Blocks", h1, sub, archive-only note, slab `data-theme=midnight`, TOC 15, rail active "Reference library", topbar section "Library", breadcrumb topic title). Only `document.title` differs: `Reference · Signal` on `/reference/<archive-id>` vs `Full notes · Signal` on `/notes/<id>`. Browser tab/history therefore says "Reference" for a full-notes render. The alias itself works (0 overflow, same content).
- **Assessment:** minor context inconsistency; acceptable as an alias if documented. Suggested: when `/reference/:id` resolves to an archive-only topic, use the "Full notes · Signal" title (or a shared "Full notes · Signal" title for both).

### P2-8 — `index.html` meta description / og:description still omit the reference library & full notes (non-visual)

- **Evidence (source):** `<meta name="description">` = "Signal is an interview studio: guided lessons, spaced recall, answer labs and timed mock interviews for DSA, low-level design, system design, AI engineering and frontend systems."; `og:description` = "Turn study into interview signal: guided lessons, recall cards, an answer lab and a timed mock room." Neither mentions the 91-topic reference library / original full notes. Reported by lead; confirmed in `index.html`. Non-visual P2 (shares/SEO), updated in source by lead post-audit.

### Observations (not defects)

- **91-topic footer at mobile is very tall** — 1548px @1440, 1975 @1024, 3446px @390 & 360 (≈4.1 mobile viewports). It is an honest complete sitemap with 7 discipline groups, 2 headings, 91 links + 5 track cards + 3 text links; group labels are `<p class="reference-foot-cat">` inside `h2`-labelled sections (landmark/heading order fine). Judgment: **acceptable**, but if a refinement pass is desired, 2 columns at ≤560 (the links are 25px wide min) or collapsing the topic index behind a `<details>` would cut ~1,500px. Not a blocker.
- **Footer link target size / typography:** topic links are 25×18.7px min; measured min centre pitch **28px** → WCAG 2.5.8 spacing exception passes. Font is 11.5px; readable at 390 in the capture, but small. Footer CTA text link is 199.8×23px, spaced 9px in the column (pitch 32px) / row gap 22px on desktop → spacing exception passes. Header CTA at 360 wraps to 228×54.5 → fine.
- **Read time:** full-notes toolbar shows the qualitative "Long read · original notes" and no numeric read-time; there is no read time in the light header either. Back link is present in the header (`← Reference library`) and the slab toolbar has "Structured reference" only for studio-backed topics. Not a defect; note for completeness.
- **Hidden duplicate h1:** the legacy markdown ships its own h1; `.reader-archive .markdown-body > h1:first-of-type { display:none }` removes it from layout and the accessibility tree (0 rects). Every page has exactly one **visible** h1. If the CSS is ever changed, this would become a double-h1.
- **Skip link focus visibility:** immediately after Tab the skip link rect is `y=-51` (mid slide-in); at +300ms it is at `(12,12,121×39)` with the 2px blue outline. Old QA observed the same 0.15s slide; accepted.
- **Off-canvas rail at mobile:** at 390 the `.theme-toggle` inside the closed rail still has a layout rect at x=-298; the topbar `.topbar-theme` (44×44) is the visible toggle and works. Pre-existing shell behaviour (old QA rail note), out of scope; QA's mobile theme test clicks `.topbar-theme` in the persisted run.
- **External links open in the same tab:** legacy MarkdownViewer leaves external URLs (including GitHub README `.md`) to the browser; they are not intercepted and have no `target="_blank"`/`rel`; clicking "server docs" on `engine-surgery` navigated the same tab to the stub GitHub README. Pre-existing legacy reader behaviour, verified as requested.
- **Archive selection `/reference/hld-databases`:** the router maps archive-only ids on `/reference/:id` to the same ArchivePage; the library row links archive-only topics to `/notes/<id>` while studio-backed rows link to `/reference/<id>` (title link = structured, "Full notes" action = `/notes/<id>`). Footer mirrors this (20 `/reference`, 71 `/notes`). Consistent with the spec.

---

## 5. Contrast evidence (rendered pixels)

Worst of 15 samples per element; required ratio in parentheses. All rows pass unless marked FAIL.

### Archive slab (`.reader-archive[data-theme=midnight]`) — identical in day & night

| Element | 1440 day | 1440 night | 390 day |
|---|---|---|---|
| markdown prose `p` (15px/400) | 18.23 | 18.23 | 18.45 |
| inline `code` (12.8px/500) | 7.41 | 7.41 | — |
| code block `pre code` (13.5px/400) | 12.77 | 12.77 | 9.88 |
| table `th` (13px/600) / `td` (13.5px/400) | 16.96 / 18.45 | 16.96 / 18.45 | 18.45 (`td`) |
| list item `li` (15px/400) | 17.68 | 17.68 | — |
| TOC label (8px/500) | 6.90 | 6.90 | — |
| TOC link inactive (11px/500) | 6.91 | 6.91 | — |
| TOC link active (11px/500, sky) | 8.62 | 8.62 | — |
| toolbar title (18px/400) | 14.82 | 14.82 | 15.34 |
| toolbar pill (8px/500) | 7.21 | 7.21 | — |
| toolbar meta (8.5px/500) | 6.70 | 6.70 | 6.35 |

TOC links / toolbar / prose / code / tables all pass in the slab. In-body markdown anchor links were not pixel-sampled (selector index miss; 15 anchor candidates, index 23 not present); they render in the same legacy link token as the TOC links (6.91–8.62:1) and had no contrast warning in the visual read-back.

### Light archive header (page shell)

| Element | 1440 day | 1440 night | 390 day |
|---|---|---|---|
| back link (12px/700) | 6.28 | 6.36 | — |
| eyebrow (10.5px/500; 9px @390) | 6.28 | 6.36 | 6.28 |
| title (64.8px; 37.6px @390, large) | 13.72 | 15.19 | 13.72 |
| subtitle (15.5px/400; 14.5 @390) | 6.96 | 11.07 | 6.96 |
| archive-only note (12px/400; 11.5 @390) | 8.01 | 10.03 | — |
| strip text (12px/400) / strip link title (12px/700) | — | — | 6.08 / 15.79 |

### Library (`#/library` @1440)

| Element | Day | Night |
|---|---|---|
| eyebrow / title / lede | 6.28 / 13.72 (large) / 6.96 | 6.36 / 15.19 (large) / 11.07 |
| `.library-badge--archive` (8px/500) | **4.64** | 7.23 |
| `.library-badge--studio` | 8.00 | 8.07 |
| `.library-badge--notes` | 7.36 | 10.58 |
| `.library-badge--bank` | 9.34 | 8.19 |
| topic badge (`complete`/`new`) | 4.64 | 7.23 |
| item title link (24px large) / item sub (11.5px) | 15.79 / 7.23 | 13.77 / 5.77 |
| Study lesson button (cream on signal, 11px/700) | 4.67 | 7.38 |
| Reference/Full notes outline button (11px/700) | 15.79 | 13.77 |
| active filter chip (12px/600) | **4.21 FAIL** | 7.14 |
| inactive filter chip (12px/600) | 6.56 | 9.14 |
| stat value (37px large) / stat label (8.5px) | 13.72 / 6.28 | 15.19 / 6.36 |

New badges and action buttons pass in both themes; archive badge is the tightest at 4.64:1 in day (0.14 margin). The only day failure is the existing active-filter chip (P2-1).

### Structured sample (`#/reference/arrays` @1440)

| Element | Day | Night |
|---|---|---|
| back link | 6.44 | 6.42 |
| header Full-notes CTA (12.5px/700) | 15.79 | 13.77 |
| footer Full-notes CTA (12.5px/700) | 5.43 | 8.73 |
| footer discipline label (8.5px/600) | 6.28 | 6.36 |
| footer topic link (11.5px/500) | 6.96 | 11.07 |
| footer text (12.5px/400) | 6.28 | 6.36 |

### `NewsFeedInteractive` (dark legacy embed, `#/notes/newsfeed`)

| Element | Day | Night |
|---|---|---|
| panel title (20px/700, large) | 16.96 | 16.96 |
| secondary text (12px/400) | 5.71 | 5.71 |
| accent text (11px/500) | 8.28 | 8.28 |
| muted text (12px/400) | **3.73 FAIL** | **3.73 FAIL** |

---

## 6. Screenshots

All captures are **viewport-only** (`fullPage: false`), fresh default state, 1440×1000 desktop / 390×844 mobile, top of page, after fonts/images/animation settle (full-notes captures also wait for all Mermaid SVGs). Every file was read back with the image reader. New files are marked **NEW**; the rest are refreshed in place on `index-COHZB6fM.js`.

| File | Route | State / what it shows |
|---|---|---|
| `desktop-day-library.png` | `#/library` | day 1440×1000. New hero "The long shelf. Go deeper.", 91/20/71/19 stats, 7 filter chips, Basics rows with "Original notes" badges + "Read full notes", DSA header below. |
| `desktop-night-library.png` | `#/library` | night 1440×1000. Full night token swap; badges/buttons recoloured; no dark slab on Library. |
| `mobile-day-library.png` | `#/library` | day 390×844. Single column hero, 2×2 stats, wrapped filter chips, Basics rows, bottom nav active Library. |
| `desktop-day-reference.png` | `#/reference/arrays` | day 1440×1000. Unchanged structured layout; new "Read the original full notes ↗" row + caption above the guided strip; sticky TOC. |
| `desktop-night-reference.png` | `#/reference/arrays` | night 1440×1000. Same on night tokens. |
| `mobile-day-reference.png` | `#/reference/arrays` | day 390×844. Header + pills + full-width "Read the original full notes" CTA + caption; guided strip; collapsed TOC starts below fold. |
| `desktop-day-reference-bank.png` | `#/reference/ai-interview-questions` | day 1440×1000. Bank strip, new header CTA row, 16-entry TOC, ML Fundamentals + first question + ModelAnswer opening. |
| `desktop-night-reference-bank.png` | `#/reference/ai-interview-questions` | night 1440×1000. Same; violet AI tone on night. |
| `desktop-day-learn.png` | `#/learn` | day 1440×1000. Unchanged copy "Five tracks turn the studio's lessons into a sequence you can actually finish."; fresh state 0/Not started; 5/19/111/111. |
| `desktop-night-learn.png` | `#/learn` | night 1440×1000. Same on night tokens. |
| `mobile-day-learn.png` | `#/learn` | day 390×844. Hero wraps, 2×2 stats, first track card, bottom nav active Learn. |
| `desktop-day-track.png` | `#/learn/dsa` | day 1440×1000. DSA Patterns; route note now "Every lesson opens its structured reference entry — and the original full note is one click away."; fresh state. |
| `desktop-night-track.png` | `#/learn/dsa` | night 1440×1000. Same note; night tokens. |
| **NEW** `desktop-day-full-notes.png` | `#/notes/hld-databases` | day 1440×1000. Light studio header ("Full notes · HLD · Fundamentals & Building Blocks", "Databases & Storage", archive-only note) + dark midnight slab: "FULL NOTES" toolbar pill, title, "LONG READ · ORIGINAL NOTES", "Table of Contents", rounded dark links, sticky "On this page" TOC with first entry active. 5 Mermaid wrappers / 4 code blocks / 13 tables rendered further down. |
| **NEW** `desktop-night-full-notes.png` | `#/notes/hld-databases` | night 1440×1000. Night shell + midnight slab (slab tokens unchanged); header text swaps; TOC active sky. |
| **NEW** `mobile-day-full-notes.png` | `#/notes/hld-databases` | day 390×844. Light header + archive-only note + slab toolbar/Table of Contents. **Pre-fix capture: shows P1-1 (3-column archive-only note); recaptured in Addendum A.** |

**Not touched:** `mobile-day-track.png` (not in the Round-2 13-file list; same reason as Round 1 — the changed route note is below the fold on mobile). Other existing captures outside the 13 list (today, lesson, practice, interview, progress, recall, answer-revealed) were left untouched.

Scratch evidence captured during QA (not deliverables, removed with scratch): Mermaid diagram + lightbox @1440, KaTeX @1440, table scroll @390/360, newsfeed interactive + notes @1440/390, structured footer @390, LLD link target, archive-only-note probe measurements.

---

## 7. Limitations & things not covered

- **One build only:** first-pass results are for frozen `dist` `index-COHZB6fM.js`; post-fix behaviour is only what Addendum A records.
- **Route sweep:** QA covered the listed 11 route types (archive-only HLD, studio full notes, bank full notes, KaTeX note, two newsfeed notes, alias, LLD note, two structured pages, Library, Learn, Track) across viewports; the other 80+ notes were not individually opened in the browser (the functional QA task covers the 91-route sweep). Shared components/legacy CSS make layout results representative, but any note-specific Markdown edge case (e.g. very wide tables on another note) was not enumerated.
- **Contrast sample gaps:** in-body markdown anchor links were not pixel-sampled (selector index miss); `NewsFeedInteractive` was sampled at 1440 only (not 390) for contrast; hover/focus colour states and the lightbox were verified by computed styles/CSS, not pixel-sampled.
- **Theme:** night mode on archive/structure was verified via seeded localStorage + reload; no visual flash test was performed beyond confirming the inline head script applies `data-mode` from localStorage before the app boots. Theme persistence was verified on Library (desktop + mobile) and archive; not re-run separately on structured pages (same shell/toggle component).
- **Fonts:** Google Fonts network is available; headless may render slightly different fallbacks if a font request is slow, but screenshots were taken after `document.fonts.ready` and read back with the intended editorial type.
- **LLD link target:** observed as the preview's SPA fallback rendering Today at `/lld/elevator_system.py` (HTTP 200 `text/html`); a static host may return 404 instead. Treat as "leaves the app, target is not a real page" either way.
- **Auto-compress checkbox / textarea names in NewsFeed:** QA's first DOM scan counted the auto-compress checkbox as unnamed because it did not resolve the wrapping `<label>`; the refined scan resolves labels and the placeholder, leaving only the 3 icon-only Share buttons as truly unnamed at <640. The textarea remains placeholder-only (no programmatic label).
- **Off-canvas rail at mobile** (`theme-toggle` at x=-298) and the pre-existing shell/rail observations from Round 1 are out of this task's scope.

---

## 8. Sign-off (first pass)

- **P0:** none.
- **P1:** P1-1 (mobile archive-only note columns) — fixed in source by lead after audit; **Addendum A** re-verifies.
- **P2:** P2-1 (Library active filter day contrast) — fixed in source by lead after audit; **Addendum A** re-verifies. P2-2 (newsfeed muted), P2-3 (TOC keyboard-late / no mobile TOC), P2-4 (Share icon-only unnamed), P2-5 (LLD code links, known pre-existing limitation), P2-6 (copy failure handling), P2-7 (alias doc title), P2-8 (meta description). None blocks the hybrid library; P2-2/P2-4/P2-3 are the ones I would schedule next (all cheap), P2-5 is a content/legacy follow-up.
- **Everything else in the matrix:** PASS. Screenshots: 13 refreshed + 3 added, all read back.
- **QA wrote only:** `docs/reference-library-hybrid-visual-qa.md`; `docs/screenshots/**` (13 refreshed, 3 added, 4 recaptured in Addendum A); scratch under `.qa-tools/qa-hybrid-visual/` (removed).

---

## Addendum A — post-QA fix re-verification

**Re-verified build:** lead's rebuilt frozen `dist/` on 4173/4174 — `assets/index-DBoVRzHY.js`, `assets/index-CjnpK6mT.css`, 173 assets; `curl` 4174 = **200**, 4173 = **200**, index HTML references the new hashes. QA did not rebuild or restart anything; only the two QA fixes were re-checked, not the whole matrix again. **Original findings in §4 are retained unchanged** as the audit trail; this addendum records the post-fix state.

### A.1 P1-1 — `.archive-only-note` mobile columns → **RESOLVED**

Re-checked `#/notes/hld-databases`, `#/notes/python`, `#/notes/trees` (all archive-only) at **390×844 and 360×780, day and night** (12 loads; 0 console/page/request errors). The callout now has **2 flex children** (icon `svg` 14×14 + one copy `<span>`), not 5–7 anonymous items:

| Route / viewport | Note height | Note width | Children | Copy span | `scrollWidth / clientWidth` | Page overflow |
|---|---|---|---|---|---|---|
| `hld-databases` @390 day & night | **81.9px** (was 119) | 362 | 2: svg 14×14, `SPAN` 309×56 | 309px wide, one paragraph | 360 / 360 | 0 |
| `hld-databases` @360 day & night | **100.5px** (was 156) | 332 | 2: svg 14×14, `SPAN` 279×75 | 279px wide, one paragraph | 330 / 330 | 0 |
| `python` @390 / @360 (day & night) | 81.9 / 100.5 | 362 / 332 | identical 2-child structure | 309×56 / 279×75 | 360/360, 330/330 | 0 |
| `trees` @390 / @360 (day & night) | 81.9 / 100.5 | 362 / 332 | identical 2-child structure | 309×56 / 279×75 | 360/360, 330/330 | 0 |

Links are now inline in the single copy flow (390: "structured shelf" 89×15, "guided tracks" 77×15; 360: "structured shelf" 265×34 wrapping inline, "guided tracks" 77×15) — no columns, no clipped text, no horizontal overflow. `mobile-day-full-notes.png` recaptured on the rebuilt preview and read back: the callout is one full-width 3-line paragraph above the dark slab ("No structured studio reference for this topic yet — the original full notes are below. The structured shelf and guided tracks cover the studio-backed topics."); slab top 399, 5/5 Mermaid canvas SVGs, 0 errors. **P1-1 closed.**

### A.2 P2-1 — Library active filter chip contrast → **RESOLVED**

Re-measured `#/library` @1440 on the rebuilt preview (same rendered-pixel method as §5: glyphs hidden, 5×3 samples on the text region and on the count pill, worst reported):

| Theme | Button bg / text (computed) | Button text (pixels) | Count bg / text (computed) | Count text (pixels) | Full-chip worst |
|---|---|---|---|---|---|
| **day** | bg `rgb(23,36,31)` ink / text `rgb(241,237,226)` paper | **13.72:1** | bg `rgb(169,58,22)` signal-deep / text `rgb(255,248,240)` | **6.03:1** | **5.43:1** (was 4.21) |
| **night** | bg `rgb(241,235,221)` paper / text `rgb(16,24,20)` ink | **15.19:1** | bg `rgb(255,154,120)` / text `rgb(27,16,11)` | **9.01:1** | **8.73:1** |

All ≥ 4.5:1; 12px/600, not large text. The active chip is now an ink pill in day (cream text + signal-deep count pill) and a paper pill in night (ink text + salmon count pill). **P2-1 closed.**

### A.3 P2-8 — meta description → **RESOLVED in source**

`index.html` now reads: description "…structured studio references for DSA, low-level design, system design, AI engineering and frontend systems, and the full original deep-dive notes archive."; `og:description` "…structured reference pages and the full original deep-dive notes." Non-visual; confirmed in source; no screenshot impact.

### A.4 Residual P2s — left as legacy / known (open, non-blocking)

- **P2-2 NewsFeedInteractive muted captions 3.73:1** — unchanged legacy embed (`--text-muted` on midnight); not touched in this fix pass. Low severity, confined to the interactive feed's muted captions.
- **P2-3 Archive TOC keyboard-late / no TOC alternative <1200** — unchanged legacy `.reader-grid` DOM order (TOC after article; 197th Tab stop on `arrays`, 60th on `hld-databases` at 1440) and legacy `display:none` <1200. Keyboard Enter/Space/click jumps still pass; desktop-only TOC accepted as legacy, usability flagged.
- **P2-4 NewsFeedInteractive Share buttons unnamed + 16×16 at <640** — unchanged legacy embed (3 unnamed icon-only buttons at 390/360; 0 at 1440/1024); like/comment/repost still expose counts as names only; textarea placeholder-only.
- **P2-5 LLD relative code links** (`#/notes/lld-elevator-system`) — unchanged pre-existing content/legacy behaviour: click leaves the app to `/lld/elevator_system.py` (preview SPA-fallback renders Today at that URL; static host would 404). Documented known limitation; recommend plain text or an intercept notice in a future content pass.
- **P2-6 Copy button failure state** — unchanged legacy MarkdownViewer handler; success path verified (Copied → clipboard → reset), denied-clipboard path still logs an unhandled `NotAllowedError`. Low-severity robustness note.
- **P2-7 Archive alias document title** (`Reference · Signal` on `/reference/<archive-id>` vs `Full notes · Signal` on `/notes/<id>`) — unchanged; visible header/context identical; minor alias-consistency note.

### A.5 Screenshots after the rebuild

Recaptured on `index-DBoVRzHY.js` / `index-CjnpK6mT.css`, read back, viewport-only, fresh default state, top of page:

- `docs/screenshots/mobile-day-full-notes.png` — **recaptured**: archive-only note now one clean 3-line paragraph; slab/toolbar/TOC unchanged (slab top 399, 5/5 Mermaid SVGs, overflow 0).
- `docs/screenshots/desktop-day-library.png` — **recaptured**: active "All topics 91" chip now ink bg + cream text + signal-deep count pill; rest identical.
- `docs/screenshots/desktop-night-library.png` — **recaptured**: night active chip paper bg + ink text + salmon count pill; rest identical.
- `docs/screenshots/mobile-day-library.png` — **recaptured**: mobile active chip ink + signal-deep count; rest identical.

The other 12 captures (desktop-day/night full-notes, structured reference day/night/mobile, bank day/night, learn day/night/mobile, track day/night) were taken on the first frozen build (`index-COHZB6fM.js`) and are visually unaffected by these two fixes: the archive-only note was already a single 47px line at 1440/1024, and the only other change is the Library active-chip colours / meta description. Final screenshot set = **13 refreshed + 3 added = 16 PNGs**, all read back.

### A.6 Final sign-off

- **P0:** none. **P1:** none open — P1-1 verified resolved on the rebuilt preview. **P2:** P2-1 and P2-8 resolved/verified; P2-2, P2-3, P2-4, P2-5, P2-6, P2-7 remain as low-severity legacy/known follow-ups and are not blockers.
- **Verdict:** **PASS — no open P0/P1** on `index-DBoVRzHY.js` / `index-CjnpK6mT.css`.
- **QA only changed:** `docs/reference-library-hybrid-visual-qa.md`; `docs/screenshots/` (13 refreshed, 3 added; 4 recaptured post-fix); scratch `.qa-tools/qa-hybrid-visual/` removed. No product source/config touched. No rebuild/restart by QA.
