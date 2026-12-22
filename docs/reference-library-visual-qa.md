# Reference library & reference reader — visual / accessibility QA

> **Round 1 — superseded by hybrid restore (all 91 notes restored; see Round-2 hybrid reports).** This report covers the structured-only intermediate state (20 topics, no dark reading slab); it is historical. Round 2 is complete: [functional QA](reference-library-hybrid-qa.md) (PASS, no P0/P1; P2×2 both resolved on the final rebuild — Post-QA fix addendum), [visual/a11y QA](reference-library-hybrid-visual-qa.md) (PASS after fixes — see Addendum A) and [content-fidelity audit](reference-library-hybrid-content-audit.md) (PASS, no P0/P1).

**Date:** 2026-12-21 (UTC)
**Task:** `task-8` — independent visual/a11y QA + refreshed docs screenshots for the reference-library migration
**Reviewer:** `qa-visual` (independent; did **not** edit product source or config)
**Target:** frozen production build of `/root/projects/dsa`, served by the lead's preview at `http://127.0.0.1:4174` (also `4173`; both `HTTP 200`; `dist/` untouched, no rebuild or preview restart by QA)
**Verdict (post-fix, 2026-12-21 20:24 UTC):** **PASS — no open P0/P1.** The first-pass audit (retained below intact for the audit trail) found **1 P1** (WCAG AA contrast on tone-coloured accents inside the dark ModelAnswer panel, day **and** night) and several P2 items; the rebuilt preview was independently re-verified in the **Addendum** at the end of this report: **P1-1 RESOLVED** (worst inline code 4.94:1, eyebrow ≥7.10:1, subhead ≥9.19:1, day & night), **P2-1 / P2-2 / P2-3 / P2-4 / P2-7 RESOLVED**, with only the pre-existing shared-shell observations remaining (out of migration scope). Layout, overflow, TOC, sticky behaviour, theme persistence, keyboard operation, stats/copy, console/network and refreshed screenshots remain clean.

---

## 1. Environment & method

- **Browser:** headless Chromium prepared via `@sparticuz/chromium` + `playwright-core` from `.qa-tools/` (the Playwright-downloaded Chromium does not start in this sandbox; see `.qa-tools/QA-SETUP.md`). `LD_LIBRARY_PATH=.qa-tools/libs/usr/lib/x86_64-linux-gnu`. Chromium runs headless, `deviceScaleFactor: 1`, GPU graphics mode off.
- **Viewports:** `1440×1000`, `1024×900`, `390×844`, `360×780` (desktop / laptop / mobile / small mobile).
- **Routes:** `#/library`, `#/reference/arrays`, `#/reference/hld-caching`, `#/reference/ai-rag`, `#/reference/autocomplete`, `#/reference/ai-interview-questions`, `#/reference/ai-production-questions`, `#/reference/does-not-exist` (not-found); plus all 20 reference topics at 1440 and 360, and Learn/Track routes (`#/learn`, `#/learn/dsa`).
- **Themes:** day (default fresh state) and night. Night was applied by presetting `localStorage['signal:theme']='night'` before load (matching the persisted toggle path) and verified separately by clicking the real theme control; the app's pre-paint script sets `html[data-mode]` before first paint.
- **Matrix:** 8 routes × 4 viewports × 2 themes = **64 full page loads** (`matrix`), plus all 20 topics at 1440/360 (`final-checks`), plus interaction, keyboard, theme, reduced-motion, contrast and screenshot passes.
- **Contrast method:** pixel-sampled from the rendered page. Glyphs are made transparent (`color: transparent !important`) while backgrounds, borders, gradients, glows and decorative pseudo-elements remain; the viewport is screenshotted; 15 points per element (5×3 grid across its box) are read back through a canvas; the text colour (with alpha composited over each sampled background) is compared to each sampled background using WCAG 2.1 relative luminance; the **worst** sample is reported together with the sample range. Large-text rule: ≥24px, or ≥18.66px at weight ≥700 → 3.0:1; everything else → 4.5:1. This captures the real pine gradients/radial glow, which a CSS-only gradient worst-case model over-penalised (e.g. it predicted 3.59 for `lens-foot-note`; rendered value is 4.73–4.90). Targeted dense re-checks were run on the P1/borderline elements and are quoted below.
- **Accessibility scope:** computed contrast, landmarks/ARIA, accessible names, heading order, duplicate IDs, focus-visible rings and keyboard traversal (real `Tab` / `Enter` / `Space` key presses), skip link, reduced-motion emulation. **No screen reader and no axe-core run** — see limitations.
- **Scripts/artifacts:** all QA scripts and raw JSON lived under `.qa-tools/qa-visual/` (scratch, not committed) and were removed before hand-off. `.qa-tools/` shared tooling was left in place. `docs/` and `docs/screenshots/` are the only workspace changes made by QA.

---

## 2. Pass/fail matrix

| Area | Checks performed | Result | Evidence |
|---|---|---|---|
| Visual consistency day/night | Library + 6 reference routes + not-found at 4 viewports × 2 themes; read back all 13 docs captures + 9 scratch views (check/correct answer, ModelAnswer day/night, 411-char Q1 prompt + 7-para answer, mobile TOC open, not-found, skip-link focus, TOC focus ring, plus exploratory Library/arrays day) | **PASS** | Same studio tokens in both themes; header, tone strips, editorial lesson headings, mental-model card, callouts, visual blocks, lens card, pine ModelAnswer, TOC and footer all coherent. No legacy dark content slab in day mode (see §7). Night is a full token swap (paper `rgb(16,24,20)`, surface `rgb(23,34,29)`). Library/Reference read as polished Signal studio surfaces, not the old reader. |
| Overflow | `documentElement.scrollWidth == innerWidth`; element scan (`body *` outside fixed/rail/skip exceptions) for right/left spill, internal scrollers, and child rects inside cards; 8 routes × 4 viewports × 2 themes + all 20 topics at 1440 and 360 | **PASS** | **0** page-level overflows in 64 matrix loads, 40 all-topic loads, Learn/Track loads. **0** unclipped overflowing elements. ModelAnswer `scrollWidth > clientWidth` is only the clipped decorative `::after` ring (`right:-96px`, 320px, `overflow:hidden`): content is **35px inside** the panel on every side (max content right 1099 vs panel right 1134; min left 341 vs 306). |
| Long content / wrap | `#/reference/ai-production-questions` Q1 = **411-char prompt + 7-paragraph answer**; `ai-interview-questions` 48 questions / 14 sections / 74,521px tall @1440; `ai-interview` 112,286px tall @360; long code tokens (`min(call_cap, remaining_time - downstream_reserve)`), code visual blocks, tables; footer; recall cards | **PASS** | Q1 prompt width 635 @1440 / 362 @390 / 332 @360; `scrollWidth == clientWidth`; 7 paragraphs present; no long unbroken token spill; answer code chips wrap inside panel. `ai-interview` TOC/anchors intact at 74k px. No page overflow on any of the 20 topics at 360. |
| Heading order | Single `h1`, `h2`/`h3` hierarchy, no skipped levels, 64 loads + all topics | **PASS** | Exactly **1 `h1`** on every route/viewport. Library: `h1 → h2` (5 categories) `→ h3` (20 items). Lesson references: `h1 → h2` (Guided lessons, lesson titles) `→ h3` (sections, lens, checks, recall, questions, ModelAnswer) `→ h2` (footer blocks). Bank references: `h1 → h2` (Question bank) `→ h3` (bank sections + ModelAnswer) `→ h2` (footer). `0` skipped-level issues. Not-found: single `h1`, no `h2/h3`. (ModelAnswer `h3` sits inside a block whose heading is also `h3` — valid same-level nesting; noted in §8.) |
| TOC content / targets | 20 topics: TOC entry count == anchor element count; labels match desktop/mobile; all anchors exist | **PASS** | arrays 20 entries; hld-caching 11; ai-rag 11; autocomplete 11; ai-interview 16; ai-production 7. Every TOC label resolves to a real heading/header anchor on all 20 topics; no duplicate IDs anywhere in the matrix. Desktop labels via `aria-label="Jump to …"` (20/20 + mobile 20/20); desktop and mobile lists identical. |
| TOC sticky behaviour | Aside `position/top/max-height/overflow-y`; sticky tracking mid-page; arrays' 20-entry TOC fit; 1440×700 stress for internal scroll; last entry click | **PASS** | Sticky at 1440: `position: sticky`, `top: 96px` (= topbar 74 + 22), `max-height: calc(100vh - topbar - 44px)` → 882px @1000 / 582px @700, `overflow-y: auto`. Mid-page (y=2400): aside top 96, gap 22 below topbar, inside viewport, TOC not clipped horizontally. At 1440×1000 the 20-entry TOC is 705px → fits; last entry visible and clickable. At 1440×700 the TOC scrolls internally (`scrollHeight 705 > clientHeight 582`), `scrollTop 123` reveals the last entry fully, and clicking it lands at top 104 (after ~1.5s smooth scroll). 1024×900 uses the collapsed `<details>` TOC by design (see §8). |
| TOC jumps | Click every entry on arrays (1440 & 390), sampled entries at 1024/360, and sampled entries on hld-caching, ai-interview-questions, ai-production-questions; landing position vs fixed topbar, target focus, hash stability, mobile details close | **PASS** | **arrays:** 20/20 @1440 (target top 96–128, topbar 74), 7/7 @1024 (96–104), 20/20 @390 (96–116, topbar 64), 7/7 @360 (96–104). **hld-caching:** 6/6 @1440 & 390 (96–104). **ai-interview:** 4/4 @1440 & 390 (96–104; last entry on the 74k page takes ~2.3s of smooth scroll — re-verified with a 9s wait, lands top 104). **ai-production:** 4/4 @1440 & 390 (96–104). Every jump: target is focused (`activeElement` = heading/header id), `location.hash` stays `#/reference/<topic>`, target sits **22–62px below the fixed topbar**, and mobile `<details>` is **closed before** the target is measured. Overview lands at 96 (22px clearance); section/lens/block anchors at 104–128. Target heading receives `:focus-visible` ring. |
| Tap targets | Mobile 390 & 360: TOC rows, summary, buttons/links, footer links, shell controls; spacing for sub-24 targets | **PASS** (one note) | TOC rows **34px** min height × 310–340px wide (all 20 @390/360; long bank labels wrap to 49.5px @360, still ≥34); summary 41px high. Guided links 50.9–67.1; lesson-open 32.9; Rehearse-aloud 38.3; answer links 32.9; footer track links 53.8; Library study/open buttons and filter chips all ≥24×24 (0 sub-24 targets on Library @390/360); topbar controls 44×44; bottom-nav 57.2×50. Footer topic links are 18.7px tall and footer text links 23px tall, but nearest-neighbour centre distances are **28px** and **33.3px** → they meet the WCAG 2.5.8 **spacing exception** (≥24px circles); not a failure. |
| Focus-visible | Real Tab walk over reference (76 stops) and Library (82 stops); TOC, back link, guided/study/answer buttons, footer links, filters, topbar, rail; `:focus-visible` + outline width/colour; TOC focus screenshot | **PASS** (rail note §8) | `:where(a,button,…):focus-visible` gives a **2px solid `rgb(31,95,184)`** ring (offset 3px) on every focused control: TOC 20/20, footer 20 topics + 5 tracks + 2 links, back link, guided links, study/open buttons, answer links, filters, search trigger, streak. Focus ring contrast vs paper/surface: ~5.2–6.0:1 day, ~8–9.5:1 night (well above 3:1). Visual check: `toc-focus-ring` (blue pill around OVERVIEW) and `skip-link-focus`. **Exception:** Library search input has no own outline; focus is shown by `.library-search:focus-within` → border `rgb(199,84,44)` + 3.66px `--signal-soft` ring on the wrapper (confirmed computed + screenshot) — accepted as a visible focus indicator. Rail links: ring present, but day-mode blue-on-dark-rail contrast is low (pre-existing shell, §8). |
| Keyboard operation | Tab order, skip link (Enter, no hash change), TOC activation with **Enter** and **Space**, focus trap check, Tab exits document | **PASS** | **Reference:** Tab 1 = skip link; then rail (13), rail theme toggle, search trigger, streak pill, back link, 2 guided links, 20 TOC buttons, lesson/answer buttons, 20 footer topic links, 5 track links, 2 footer text links; **Tab leaves the document** after the last control → no trap. **Library:** 82 stops, same order pattern → leaves document. **Skip link:** becomes visible after its 0.15s slide (x12,y12, 121×39, over the rail), 2px blue outline; Enter → hash **unchanged**, focus on `main#main-content`, scrollY 74; same on Library. **TOC Enter & Space:** both activate; target `#reference-top` focused, top 96 > topbar 74, hash unchanged (20 Tabs to reach the first TOC button from page load). |
| Accessible names / ARIA | Accessible names of every visible interactive element; landmarks; nav/aside labels; `aria-current` / `aria-pressed` / `aria-expanded`; TOC labelling; correct-answer semantics | **PASS with 2 P2 gaps** | 64 loads: **0** interactive elements with an empty accessible name; 0 duplicate IDs. Landing structure: `main#main-content` (`tabindex=-1`), rail `<aside aria-label="Signal navigation">`, navs labelled `Studio`, `Learning tracks`, `Quick navigation` (mobile), TOC nav labelled via `#reference-toc-title` ("On this page") and TOC aside `aria-label="On this page"`, `article.reference-article aria-label="<title> reference"`, footer `aria-label="Reference library and guided tracks"`, callouts `role="note"`, current footer topic `aria-current="page"`, Library filters `aria-pressed`, menu `aria-expanded`, theme toggle label flips ("Switch to night mode"/"Switch to day mode"), search trigger/input labels, icon-only buttons all labelled. Gaps: `.rail-library` active state lacks `aria-current="page"` (P2-2); Library's `.library-foot` is an unlabelled `<aside>` landmark (P2-3). |
| Correct-answer marking not colour-only | 38 checks across the 20 topics: one marked option per check, text/icon marker, list label, explanation, option style differences | **PASS** | All 20 topics: **every** `.reference-check` has exactly **one** `.reference-check-option.is-correct`, and it contains the `CORRECT ANSWER` pill with a check SVG (`✓` icon + uppercase text, not colour only) plus `ANSWER MARKED` in the check header; wrong options have no mark and no text marker. Options list `aria-label="Answer options; the correct option is marked"`; correct option also differs by background (`rgb(228,241,232)` vs `rgb(247,243,234)`), border and text colour. Every check has a "Why this is right" explanation; e.g. arrays 4/4, hld-caching 2/2, ai-rag 2/2, autocomplete 2/2. |
| Contrast | 1,274 rendered-pixel probes (day + night; 1440 all 8 routes, 390 library/arrays/ai-interview/not-found) + targeted dense re-checks | **FAIL — see P1** | All key pairs pass except the ModelAnswer tone accents (P1-1) and borderline dot-texture/micro-label cases (P2-1/P2-4). Full values in §3. |
| Theme & persistence | Real toggle click (desktop rail + mobile topbar), `signal:theme`, `html[data-mode]`, reload at DOMContentLoaded, reference after navigation, toggle back; no flash; no stale dark slab | **PASS** | Desktop: rail `.theme-toggle` (229×39) toggles day→night; `localStorage['signal:theme']='night'`; `html[data-mode]=night`; html bg `rgb(16,24,20)`; toggle label → "Switch to day mode". Reload read at **DOMContentLoaded**: already `night`, bg `rgb(16,24,20)` (inline head script prevents flash). Reference page retains night. Toggle back → `day`, bg `rgb(241,237,226)`; persists. Mobile: rail toggle is off-canvas (x=-298), `.topbar-theme` 44×44 is the visible control; click → night + persisted; reference stays night. Theme toggle `aria-label` updates in both. |
| Reduced motion | `prefers-reduced-motion: reduce` emulation on reference + Library: scroll behaviour, animations, transitions, jump immediacy | **PASS** | `matchMedia(...).matches=true`; `html { scroll-behavior: auto }`; `.page-enter` `animation-name: none`; TOC/guided/footer/chevron transitions `0s`; Library item/btn/filter/page-enter animations none/transitions 0s; TOC jump completes immediately (target top 104 measured at +190ms), hash unchanged. |
| Console / network | `console.error/warn`, `pageerror`, `requestfailed`, HTTP ≥400, suspect requests (`/content/*.md`, katex, highlight, mermaid, CDN), resource list, fonts | **PASS** | 64 matrix loads: **0** console warnings/errors, **0** page errors, **0** failed requests, **0** bad responses, **0** suspect requests; 40 all-topic loads + Learn/Track day/night loads also clean. No `/content/*.md`, no KaTeX, no highlight.js, no Mermaid, no external CDN beyond Google Fonts. 10–11 resources per page (JS/CSS/fonts only). Fonts: 5–6 Google Fonts requests all **200**; `document.fonts.status="loaded"`; Instrument Serif + Plus Jakarta Sans loaded; JetBrains Mono used weights (400/500/600) loaded. (`document.fonts.check('16px "JetBrains Mono"')` returns false on Library/not-found only because weight 400 is not requested there; rendered mono text uses loaded 500/600 — not a failure.) |
| Copy / stats consistency | Library hero/copy; stale wording sweep over all 20 topics + Library; item counts/badges; reference pills; totals | **PASS** | Library totals: **20 reference topics / 19 guided lessons / 73 bank questions / 5 disciplines**; filter counts 20 / 3 / 3 / 4 / 7 / 3 = 20 items; **HLD flat** (4 items, no subgroup headings); **AI grouped** into 4 subsections (2/1/2/2 = 7 items); arrays badge "2 studio lessons"; bank badges "48 bank questions" / "25 bank questions". Reference pills: arrays 2 guided lessons / 8 sections / 4 retrieval checks / 12 recall cards / 4 authored questions; hld-caching 1/4/2/6/2; ai-rag 1/4/2/6/2; autocomplete 1/4/2/5/2; ai-interview "48 bank questions" (14 sections, 48 ModelAnswers); ai-production "25 bank questions" (5 sections, 25 ModelAnswers). Footer: 20 topics + 5 tracks on every reference, current topic `aria-current="page"`. **All-20 sums: 19 lessons, 111 recall cards, 73 bank questions**, 38 checks, 38 authored questions, 77 sections, 111 ModelAnswers, 77 visual blocks, 74 callouts — exact match. No stale "79/91 notes", "full notes", "Read notes", "code samples and tables", "The long shelf", "Reference notes", "Open studio lesson" (now "Open guided lesson"), no markdown leaks; see §8 for legit "0.91"/"Deep Dive" matches. |
| Learn / Track refreshed copy (lead add-on) | `#/learn` and `#/learn/dsa` at 1440/390 day+night: hero, callout, track note, overflow, console/network, screenshots | **PASS** | Learn hero: "Five tracks turn the studio's lessons into a sequence you can actually finish." (old "turn the reference notes…" gone); callout: "WANT THE REFERENCE VIEW? The reference shelf is built from the same material. Every one of the 20 reference topics is rendered from these lessons and the AI question banks…" (old "complete reference library / dozens more" gone). Track note: "Every lesson opens its reference entry." (old "Every lesson links to its full deep dive." gone). No overflow, no console/network issues; 5 screenshots refreshed (below). |

---

## 3. Contrast results (rendered pixels, WCAG 2.1 AA)

Thresholds: 4.5:1 normal text, 3.0:1 large text (≥24px, or ≥18.66px bold). Ranges are min–max across tested routes/viewports; "day" and "night" are shown separately where they differ. Values come from rendered backgrounds (gradients/glows included) and the computed text colour; inline-code/P1 values were independently re-sampled with dense points.

### Key pairs (requested)

| Key pair | Day | Night | Result |
|---|---|---|---|
| Page ink on paper (`h1`, section titles) | 13.72:1 on `241,237,226` | 15.19:1 on `16,24,20` | **PASS** |
| Page copy / lede (ink-soft on paper) | 6.96:1 | 10.06–11.07:1 | **PASS** |
| Muted text on paper (lesson eyebrow, section kicker, lesson meta, block sub, back link, results line) | 5.16:1 flat paper; **4.48–4.61:1** where a 1px paper-dot pixel crosses (see P2-1) | 5.79–6.36:1 | **PASS** (borderline on dots) |
| Muted text on surface (TOC group labels, TOC title, count chip, recall num, library item sub, tag, mobile summary) | 5.45–5.94:1 | 5.77–6.08:1 | **PASS** |
| Card text (recall front 15.79 / back 8.01; check prompt 15.79; wrong option 7.36; library item title 15.79) | 7.36–15.79:1 | 10.03–13.77:1 | **PASS** |
| Callout text (`signal` 6.77, `trap` 7.07, `tip` 6.74; titles 13.28–13.93) | 6.74–13.93:1 | 7.78–11.12:1 | **PASS** |
| Lens cream on pine (`lens-prompt` 7.34–8.34; `lens-why` 7.24–7.44; `lens-label` 6.18–6.72; `lens-listen` 5.53–7.70; `lens-skeleton` 7.95–8.55; `lens-trap-text` 6.27–8.50; `lens-foot-note` 4.73–4.90; `lens-eyebrow` 5.06–5.86) | 5.53–8.43:1 (day/night lens card uses identical pine/cream) | same | **PASS** (foot-note margin is narrow: 4.73–4.90) |
| Lens metadata pills on arrays (`CORE` / `8 MIN`, `.reference-lens .lens-top-meta span`) | interior **4.75–4.94:1** at 390 (targeted dense); 5.2–5.5:1 at 1440; pill border/corner pixels sample 4.42 / 3.29–3.79 (not under glyphs) | same | **PASS (marginal)** — see P2-4 |
| Model-answer text on dark pine (`model-answer-text` 5.61–6.85; title 6.46–9.23; list items 6.36–8.22; follow-ups 8.12–9.08; red-flag items 7.71–9.04; red-flag subhead 6.08–7.33) | 5.61–9.23:1 | same (panel pine tokens identical in day/night) | **PASS** |
| Model-answer accents: **inline code** (`.rich-blocks code`), **eyebrow** "MODEL ANSWER", **subheads** "GO DEEPER…/IF THEY PUSH FURTHER" | **inline code 2.21–4.20:1; eyebrow 3.41–4.43:1; subhead 4.36–4.46:1** (details P1-1) | same (identical panel tokens) | **FAIL — P1-1** |
| Signal button (`.btn-signal`, study buttons, strip action, filter count) | 4.67:1 on `rgb(196,71,29)` | 7.38:1 on `rgb(255,125,82)` | **PASS** (day margin 0.17) |
| Tone pills: studio (`8.00–8.07`), bank tinted (`8.19–9.34`), COMPLETE badge on library (`4.88` @390, `5.28` @1440), reference COMPLETE badge (`5.28` / `6.36`), head pills (`8.01` / `10.03`) | 4.88–9.34:1 | 6.36–10.03:1 | **PASS** |
| Check correct / explanation: correct option `13.79` / `10.61`; `CORRECT ANSWER` pill `15.79` / `13.77`; why label `5.28` / `6.36`; why text `6.47–6.77` / `8.07` | 5.28–15.79:1 | 6.36–13.77:1 | **PASS** |
| Not-found: title `13.72` / `15.19`; lede `6.96` / `11.07`; back link `4.61–5.16` / `5.80–6.36`; ink button `13.72` / `15.19`; outline button `12.27–13.72` / `15.19` | 4.61–13.72:1 | 5.80–15.19:1 | **PASS** |
| Library item sub/tag/blurb/results/foot (`5.16–7.48`), library study/open buttons (`4.67` / `15.79`; `15.79`), filters (`4.77` active count / `6.67–7.90` inactive) | 4.48–15.79:1 | 6.42–15.19:1 | **PASS** (results line 4.48 on dot pixel — P2-1) |
| Mobile TOC summary/rows (`8.01` / `10.03`), bottom-nav active (`5.28` / `6.41`), inactive (`7.95` / `10.10`) | 5.28–8.01:1 | 6.41–10.10:1 | **PASS** |
| Shell rail (supplementary, pre-existing): rail links `6.09` / `8.44`; track title `6.30` / `8.42`; library link `6.60` / `9.33`; **labels/note/counts/mock tag `3.13–3.60` / `3.76–4.73`** | links pass, muted fail | muted fail | pre-existing shell, §8 |

> Note on paper texture: the day paper carries a 1px dot grid (`rgba(23,36,31,0.06)`), so a sampled pixel can be `(228,225,214)` instead of the flat paper `(241,237,226)`. Flat-paper values pass; the dot-pixel values drive P2-1. This is reported separately rather than being folded into the base surfaces.

---

## 4. Defects

### P1-1 — ModelAnswer tone accents fail WCAG AA on the dark pine panel (day **and** night)

- **Routes / viewports tested:** `#/reference/arrays` (1440×1000, 390×844), `#/reference/ai-interview-questions` (1440, 390), `#/reference/ai-production-questions` (1440), `#/reference/autocomplete` (1440); same values in day and night (panel uses `--pine*`/`--cream` which are identical in both themes).
- **Selectors:**
  - `.reference-page .model-answer .rich-blocks code` (inline code chips, 11.2–12.5px)
  - `.reference-page .model-answer .eyebrow` ("MODEL ANSWER", 9px)
  - `.reference-page .model-answer .model-subhead` ("GO DEEPER — EARN THE FOLLOW-UP" / "IF THEY PUSH FURTHER", 8.5px)
- **Evidence (rendered-pixel contrast):**
  - Inline code: arrays 390 = **2.66–2.77:1** (`nums`, orange `rgb(255,138,91)` on code-chip + glow background ≈ `93,100,80`; 15/15 dense points), bulk sampling min **2.21**; auto-complete 1440 = **4.20**; ai-interview 1440 = 3.70, 390 = 2.82–3.10; ai-production 1440 = **2.24–4.56** across the long chip `min(call_cap, remaining_time - downstream_reserve)` (right-hand part under the orange radial glow 2.24–2.4; left part 4.3–4.6).
  - Eyebrow: arrays 1440 = **4.31–4.37:1**, 390 = **3.41**; ai-production 1440 = **4.43**; ai-interview 390 = **3.49**; passes on hld-caching 4.75, ai-rag 4.56, autocomplete 5.03.
  - Subhead: ai-interview 390 = **4.36–4.42**, 1440 = 4.46; others pass (arrays 4.70–4.76, hld-caching 5.18, ai-rag 4.97, autocomplete 5.49, ai-production 5.27). "WHAT LOSES THE ROOM" passes (6.08–7.33).
- **Root cause:** the reference wrapper applies tone classes to `.reference-lesson.tone-*` / `.reference-bank.tone-*`, which define `--tone-dot` (e.g. orange `#ff8a5b`, violet `#b8a1ff`, rose `#ff9baf`). `recall-answer.css` (the shared dark ModelAnswer panel, §8) uses `color: var(--tone-dot, #ffe0cf)` for the eyebrow, subhead and inline code — so on reference pages the **bright accent** is used instead of the intended cream fallback (`#ffe0cf` / `#ffc2a3`), and against the pine gradient + orange radial glow + translucent cream chip it lands below 4.5:1 (worst 2.2:1 in the glow region). The main answer body, title, list items, follow-ups and red-flag block all pass (5.0–9.2:1), so this is an accent-token problem, not a panel problem.
- **Suggested fix (do not ship code from QA):** keep ModelAnswer's dark-surface accent palette inside the reference context — e.g. in `reference.css`:
  ` .reference-page .model-answer { --tone-dot: #ffe0cf; } ` (or `.reference-page .model-answer .eyebrow, .reference-page .model-answer .model-subhead, .reference-page .model-answer .rich-blocks code { color: #fffaf0; }`). For inline code under the glow + `rgba(250,244,229,.09)` chip, use a near-cream such as `#fffaf0`/`var(--cream)` rather than `#ffe0cf`: `#ffe0cf` on the brightest sampled chip (`~106,112,93`) is only ~3.6:1; `#fffaf0` is ~5.4:1 there, and ~11:1 on pine. This would lift inline code to ≥4.5 everywhere while preserving tone identity elsewhere (prompt/quote, dots, buttons).
- **Severity rationale:** not a blocker to the migration, but it is a real AA failure on core reference content (answers + their inline code/tone labels) in both themes and on 4 of the 6 reference topics sampled; reported as P1 and messaged to the lead before report completion.

### P2-1 — Day-mode micro-labels fall below 4.5:1 on paper-dot pixels

- **Routes/viewports:** `#/reference/arrays` @1440×1000 (`.reference-question-num` "QUESTION 01": **4.30:1** on dot pixel `229,225,215`; 4.80:1 on flat paper); `#/library` @390×844 (`.library-results-head p`: **4.48:1** on dot pixel `225,222,211`; 4.53 @1440 and 5.16:1 on flat paper); muted/tone labels more generally 4.61–4.65 on dot pixels (`hld-caching` question tag 4.65, library group blurb 4.61).
- **Evidence:** day paper has a 1px `rgba(23,36,31,0.06)` dot grid. Flat paper values pass (muted `#58665e` → 5.16:1; tone-orange `#b5411b` → 4.80:1); the dot pixels drop tone-orange 8.5px labels to 4.30 and muted text to 4.48–4.61. Night passes comfortably (5.1–6.4:1).
- **Suggested fix:** nudge `--muted` day token from `#58665e` toward `#4e5c55` and/or reduce day `--paper-dots` alpha from `0.06` to `~0.035`; alternatively bump the 8.5px tone/muted labels to 9–10px. Low risk, only affects day micro-labels.
- **Severity rationale:** P2 — fails only at 1px dot intersections of 8.5–12px secondary text; flat-paper contrast passes; a small token/polish change resolves it.

### P2-2 — Top-rail "Reference library" active state is not exposed via `aria-current`

- **Routes/viewports:** all Library and Reference routes, desktop (`1440×1000`, `1024×900`; rail shown on desktop, hidden off-canvas on mobile).
- **Selector:** `.rail-library` (`a.rail-link.rail-library.is-active`); `ariaCurrent === null` on both `#/library` and `#/reference/arrays`.
- **Evidence:** the primary rail links (`Today`, `Learn`, `Practice`, …) set `aria-current="page"` when active; the mobile bottom nav also sets `aria-current="page"` on `Library`. The desktop rail's Library link only gets `.is-active` (visual highlight). Screen-reader users on desktop get the visual-only state.
- **Suggested fix:** in `Shell.tsx`, set `aria-current={route.page === 'library' || route.page === 'reference' ? 'page' : undefined}` on the `rail-library` anchor (same pattern as other rail links).
- **Severity:** P2 (non-blocking a11y state exposure; mobile path is already correct).

### P2-3 — Library page has an unlabelled complementary landmark (`.library-foot`)

- **Route/viewports:** `#/library` all viewports (aside is `display` visible in all tested viewports; at 390/360 it renders as a card at the bottom).
- **Selector:** `aside.library-foot.card` — no `aria-label`, no `role="note"`; it is a tip callout ("Looking for the guided version? …"), not a complementary region.
- **Evidence:** accessible landmark tree has two `aside` landmarks on Library — the rail (`aria-label="Signal navigation"`) and this unnamed one. Reference's callouts correctly use `role="note"`, and the Reference TOC aside is labelled "On this page".
- **Suggested fix:** add `aria-label` (e.g. "Reference shelf tip") or use `role="note"` / a `<div>` for the tip block.
- **Severity:** P2 (unnamed complementary landmark; no content loss).

### P2-4 — Watch item: arrays lens metadata pills are borderline on the orange glow

- **Route/viewport:** `#/reference/arrays`, `.reference-lens .lens-top-meta span` ("CORE", "8 MIN", "SECTIONS", "CHECKS") at 390×844 and 1440×1000; day and night identical (lens pine tokens are shared).
- **Evidence:** dense interior sampling at 390: 29/30 points **4.70–4.94:1**, one edge point 4.42:1 (`bg 82,91,72`); at 1440 interior 5.2–5.5:1. A coarse 15-point grid that included pill border/rounded-corner pixels read 3.29–3.79:1; those pixels are the 1px `rgba(250,244,229,0.2)` border + glow, not the background under the glyphs. Glyphs sit over the pill interior, so this **passes**, but with little headroom on the orange glow.
- **Suggested fix (optional polish):** raise the pill text alpha from `--cream-soft` (0.74) to 0.86+ or use `--cream` for `.lens-top-meta span`; that moves the interior to ~5.8–6.2:1 and removes the border/corner ambiguity.
- **Severity:** P2 (borderline pass, watch item; not a confirmed AA fail for the glyph background).

---

## 5. Pre-existing shared-shell observations (not caused by this migration)

These are on every studio page (including Library and Reference) and were **not** introduced by the reference/library rebuild. Reported for completeness; they should not block the hand-off or be mixed into the migration diff unless the lead wants a shell contrast pass.

1. **Rail muted text is below 4.5:1:** `.rail-label` ("YOUR STUDIO"), `.rail-note` ("Learn it. Say it. Own it."), `.rail-track-count` ("0/4"), `.rail-soft-tag` ("MOCK") are `rgba(247,241,227,0.42–0.55)` on the dark rail: measured **3.13–3.60:1 day**, **3.76–4.73:1 night** (samples on the rail's radial overlay: `48,68,52`, `20,58,46`, `33,71,58`, `49,81,69`). Rail links (`6.09/8.44`), track titles (`6.30/8.42`) and the active Library link (`6.60/9.33`) pass.
2. **Day-mode focus ring on the dark rail:** the generic `--focus` is `#1f5fb8` (tuned for paper). On the rail (`#143a2e` + radial overlay ≈ `45,68,52`) the blue 2px ring is approximately **1.7–2.0:1** in day mode (night `#8fb8ff` ≈ 9.3:1). Rail links do get the ring and TOC/page controls are unaffected (5.2–6.0:1 day); it is only visible on the rail links and on the skip link, which sits at x12,y12 over the rail. The skip pill (`--ink` on rail) also blends into the rail in day mode, though its cream label + blue ring remain readable. Suggested (if touched): define a rail-specific focus colour (e.g. cream/`--rail-ink`) for `.rail :focus-visible` and for `.skip-link:focus-visible`.
3. `topbar-context` carries `aria-label="Current location"` on a generic `<div>`; `aria-label` on a role-less generic element is ignored by some AT. Minor; could be `role="group"`/`aria-label` or a `<nav>`/landmark.

---

## 6. Judged intentional / not defects

- **Dark ModelAnswer panel in day mode:** **deliberate shared component, not a defect.** It is the same `.model-answer` design defined in `recall-answer.css` §8 ("Model answer — deep pine editorial panel (shared with the mock room)") and rendered by `ModelAnswer.tsx` in the Answer lab (`AnswerPage.tsx`), the mock room (`MockSession.tsx`) and now `ReferencePage`. Visually it reads as an editorial "reveal" card (distinct pine surface + "A strong answer sounds like this." serif title) and matches the lens card and dark code visual blocks on the same page; the body/title/lists/red-flag contrast is strong (5.6–9.2:1). The only problem is the tone accent colours (P1-1) — fix tokens, don't remove the panel.
- **1024×900 uses the collapsed `<details>` TOC, not the sticky aside.** `reference.css` hides `.reference-aside` and shows `.reference-toc-mobile` at `max-width: 1240px`. This matches the stated design ("sticky TOC on desktop / collapsed `<details>` on ≤1240"). If the intent was sticky TOC at 1024, that would be a spec/implementation mismatch — flagged here for confirmation; behaviour at 1024 was verified as the collapsed control (jumps land 96–104 below the 74px topbar, details closes before landing).
- **Smooth-scroll duration on the 74k-tall bank page:** jumping to the last TOC entry of `#/reference/ai-interview-questions` takes ~2.3s (samples 32.5k → 61k → 67.5k → 68.45k). An early 2.6s stability heuristic caught it mid-flight (top 2515); re-verified with a 9s wait: target `reference-bank-section-behavioral-and-project-deep-dives` focused, top **104** (30px below topbar 74), hash unchanged. Not a defect. Same for the 1440×700 last-entry stress (top 104 after ~1.5s).
- **Footer topic links are 18.7px tall / footer text links 23px tall:** they meet the WCAG 2.5.8 spacing exception (nearest centre distance 28px and 33.3px ≥ 24px); no overlapping or ambiguous targets. Not a failure.
- **ModelAnswer `scrollWidth > clientWidth`:** only the decorative `::after` ring (`position:absolute; right:-96px; width:320px; top:-138px`) clipped by `overflow:hidden`; all content is 35px inside the panel. No content clipping and no page overflow.
- **Copy false positives (legit):** "0.91" in ai-rag prose (`Recall@5 of 0.91`), numeric `79`/`91` fragments inside content answers (e.g. kv-cache math), "Deep Dive" in the topic title **"RAG Deep Dive"**, content headings "Deep dive"/"Deep Dives" (bank section "Behavioral and Project Deep Dives"), and prose "pick one for the deep dive". None are the old "79/91 deep-dive notes" shelf copy. No "full notes", "Read notes", "code samples and tables", "The long shelf", "Reference notes", "Open studio lesson" (now "Open guided lesson") anywhere.
- **JetBrains Mono `document.fonts.check('16px …')` false on Library/not-found:** weight 400 is not requested there; 500/600 are loaded and render; all font requests return 200. Not a loading failure.
- **ModelAnswer heading nesting:** `h3 "A strong answer sounds like this."` sits inside `h3 "Interview questions"` / `h3 "<bank section>"`; same-level nesting is valid and the h2→h3 outline has no skipped levels.

---

## 7. Screenshots

All captures are **viewport** screenshots (`fullPage: false`), `1440×1000` desktop / `390×844` mobile, fresh default state (no seeded progress; topbar shows "Start streak", rail/pills show 0 progress). Old captures in `docs/screenshots/` were inspected first for framing: desktop = top of page with rail + topbar + hero/header; reference = `#/reference/arrays` top (header + guided strip + first lesson + TOC); mobile = top of page. New captures match that framing. Every file below was read back with the image reader and checked for correct state, day/night tokens, no blank/loading/error frames, and no stale wording.

**Replaced (same filenames):**

| File | Route | State / notes |
|---|---|---|
| `docs/screenshots/desktop-day-library.png` | `#/library` | day, 1440×1000. New hero "The reference shelf. Built from the studio.", totals 20/19/73/5, filters, HLD… etc. |
| `docs/screenshots/desktop-night-library.png` | `#/library` | night, 1440×1000. Full token swap; no legacy dark slab; study buttons signal-orange. |
| `docs/screenshots/mobile-day-library.png` | `#/library` | day, 390×844. Single column, 2×2 stat grid, filter wrap, bottom nav active Library. |
| `docs/screenshots/desktop-day-reference.png` | `#/reference/arrays` | day, 1440×1000. Header + pills + guided strip + first lesson + mental model + sticky "On this page" TOC. Matches old arrays framing. |
| `docs/screenshots/desktop-night-reference.png` | `#/reference/arrays` | night, 1440×1000. Same layout on night tokens; TOC card, strip, mental-model card all night. |
| `docs/screenshots/mobile-day-reference.png` | `#/reference/arrays` | day, 390×844. Header + guided strip + guided lesson links; collapsed TOC starts below the fold; no dark slab. |

**Added (new, extras for bank-only reference):**

| File | Route | Notes |
|---|---|---|
| `docs/screenshots/desktop-day-reference-bank.png` | `#/reference/ai-interview-questions` | day, 1440×1000. Bank strip ("48 interview questions…"), 16-entry TOC, first bank section (ML Fundamentals) + first question + dark ModelAnswer opening. |
| `docs/screenshots/desktop-night-reference-bank.png` | `#/reference/ai-interview-questions` | night, 1440×1000. Same; violet AI tone strip on night tokens. |

**Added per lead add-on — Learn/Track stale-copy refresh:**

| File | Route | Notes |
|---|---|---|
| `docs/screenshots/desktop-day-learn.png` | `#/learn` | day, 1440×1000. Hero "Five tracks turn the studio's lessons…"; fresh state shows "Not started" 0 rings / 0 done (old shot had seeded progress: 38/20 rings and 2/4, 1/3, 3/5, 3/5). |
| `docs/screenshots/desktop-night-learn.png` | `#/learn` | night, 1440×1000. Same copy; night tokens. |
| `docs/screenshots/mobile-day-learn.png` | `#/learn` | day, 390×844. Same hero copy wraps; bottom nav active Learn. |
| `docs/screenshots/desktop-day-track.png` | `#/learn/dsa` | day, 1440×1000. DSA Patterns hero; route note now **"Every lesson opens its reference entry."**; fresh state "Not started", "Start track", module lessons "Start". |
| `docs/screenshots/desktop-night-track.png` | `#/learn/dsa` | night, 1440×1000. Same note; night tokens (rust hero, dark cards). |

`docs/screenshots/mobile-day-track.png` was left untouched as instructed (the changed line is not visible at mobile). Existing untouched shots are unchanged.

**Scratch evidence (under `.qa-tools/qa-visual/shots/`, not shipped; removed at cleanup):** `check-answer-day.png` (correct option, `CORRECT ANSWER` pill, why panel), `lens-day.png`, `model-answer-day.png`, `model-answer-night.png` (P1 context), `recall-day.png`, `mobile-toc-open-day.png` (20 rows, 34px), `mobile-footer-day.png`, `bank-first-question-day.png`, `aiprod-q1-prompt-day.png`, `aiprod-q1-answer-day.png` (411-char prompt + 7-paragraph answer), `foot-day.png`, `hld-caching-day.png`, `notfound-day.png`, `notfound-night.png`, `notfound-mobile-day.png`, `skip-link-focus.png`, `toc-focus-ring.png`, `library-search-focus.png`.

---

## 8. Cleanup & files touched

- **QA wrote only:** `docs/reference-library-visual-qa.md` (new); the 13 PNGs listed in §7 under `docs/screenshots/`; and scratch under `.qa-tools/qa-visual/`.
- **Scratch cleaned:** `.qa-tools/qa-visual/` (scripts, raw JSON outputs, scratch screenshots) removed before hand-off. Shared `.qa-tools/` tooling/docs left intact. No browser/cache directories were added to the workspace by QA.
- **Not touched:** product source/config (`src/`, `package.json`, `vite.config.ts`, etc.), `dist/`, the lead's preview servers (`4173`/`4174`), and the repository's `.qa-tools` shared scripts.
- **Task write scope:** `task-8` write scopes updated to also record the 5 lead-add-on Learn/Track screenshots; `mobile-day-track.png` deliberately not modified.
- **QA server:** none started; none stopped. No `npm run build` run by QA.

## 9. Limitations

- **Headless Chromium only** (`@sparticuz/chromium`, single engine/version); no Safari/Firefox, no real mobile touch devices. Touch-target sizes were measured from layout rects, not pressed.
- **No assistive-technology run** (VoiceOver/NVDA) and **no axe-core/WAVE automated audit**; accessibility was verified via DOM/ARIA inspection, real keyboard events, computed focus styles and rendered-pixel contrast. Accessible-name checks use `aria-label` → `title` → text/value heuristics for visible controls.
- **Contrast sampling:** 15 points per element (dense 30-point re-checks on the P1/borderline items); gradients/glows are measured at sampled positions, not every glyph pixel. Tiny pills can include their 1px border in coarse sampling (handled for lens pills via dense interior sampling; reported both). Text antialiasing is excluded (glyphs hidden before sampling).
- **Viewport/theme coverage:** full 8-route × 4-viewport × 2-theme matrix; all-20 topics at 1440 and 360 (not 1024/390); pixel contrast at 1440 for 8 routes and 390 for 4 routes (library, arrays, ai-interview, not-found); ai-production 390 contrast was not pixel-sampled (same components/scaling as 1440 + arrays mobile). TOC jumps on arrays at all four viewports; other routes at 1440 + 390.
- **Fresh state only:** no seeded completed lessons/streak; old captures' seeded progress (3-day streak, progress rings) is intentionally not reproduced. Theme persistence was tested with a real click + reload in the same browser context; cross-tab storage events were not tested.
- **Network:** Google Fonts were fetched at QA time (all 200); offline fallback rendering was not evaluated. No `/content/*.md`, KaTeX, highlight.js or Mermaid assets were requested on any tested route.
- **Reduced-motion** was verified by emulation (`reducedMotion: 'reduce'`), not by OS-level setting.

---

## Addendum — post-QA fix re-verification (2026-12-21, 20:04–20:28 UTC)

**Trigger:** the lead's post-QA fix round rebuilt and froze the app. Preview `127.0.0.1:4174` (and `4173`) now serves the rebuilt `dist` — `assets/index-CwlDgcwa.js` + `assets/index-wgpIu4qg.css`, `HTTP 200` (verified by curl and `dist/assets` listing before testing; CSS bundle contains `.reference-page .model-answer{--tone-dot:#fffaf0}`). QA did not rebuild, restart or edit anything. All first-pass findings above are retained verbatim as the pre-fix audit trail; this addendum records independent re-measurement on the rebuilt build with the same headless Chromium harness, 1440×1000 / 390×844, day + night, rendered-pixel contrast (glyphs hidden; 15-point grid per element; dense 5×3 inset grid for pills; worst sample reported), and the same console/network/overflow capture. Scratch `.qa-tools/qa-visual/` was removed again afterwards.

**Fixes under test:** (1) P1-1 `.reference-page .model-answer { --tone-dot: #fffaf0; }`; (2) P2-1 day `--muted` `#58665e → #4c5952` + `.reference-question-num` `--tone-strong → --tone-ink`; (3) P2-4 `.lens-top-meta span` text alpha `0.74 → 0.86`; (4) P2-2 `.rail-library` `aria-current="page"`; (5) P2-3 `.library-foot` `aria-label="About the reference shelf"`; (6) P2-7 duplicate title/prompt on Q45–48; plus a regression sweep on touched routes.

### A. P1-1 — ✅ RESOLVED (day + night; 1440 + 390)

Text colour is now `rgb(255,250,240)` (`#fffaf0`); day and night values are identical because the panel pine tokens are shared. 76 reference contrast probes + 8 Library probes across 5 reference routes × 2 viewports × 2 themes: **0 fails**.

| Element | Routes | 1440×1000 worst–best | 390×844 worst–best |
|---|---|---|---|
| `.model-answer .eyebrow` ("MODEL ANSWER") | arrays, autocomplete, ai-rag, ai-interview, ai-production | **9.41–9.62 : 1** | **7.10–7.89 : 1** |
| `.model-answer .model-subhead` ("GO DEEPER…") | same 5 | **9.40–11.08 : 1** | **9.19–11.86 : 1** |
| `.model-answer .rich-blocks code` / `.rich code` (inline code) | arrays, autocomplete, ai-interview, ai-production | **6.00–8.03 : 1** | **4.94–6.48 : 1** |

- **Overall worst = 4.94:1** — arrays 390 `nums`, the single brightest glow+chip sample (`bg 106,112,93`; that chip ranges 4.94–6.13; 1440 `nums` 7.74–8.11). Previously 2.21–4.20. **Passes AA (≥4.5) with 0.44 headroom on the worst point.** Note vs the fix note's "≥5.15:1": the difference is that one brightest glow+chip sample; typical inline-code range is 5.9–7.8:1 (and 7.7–8.0 @1440), all sampled points ≥4.94. The lead's caveat that `#ffe0cf` would only be 4.29 on that glow+chip agrees with our pre-fix estimate; `#fffaf0` is the right token.
- Per-route inline code (worst @1440 / @390): arrays 7.74 / **4.94**; autocomplete 8.03 / 6.48; ai-interview 7.79 / 5.92; ai-production long chip `min(call_cap, remaining_time - downstream_reserve)` **6.00** / 5.86 (previously 2.24–4.56 in the glow).
- Per-route eyebrow (worst @1440 / @390): arrays 9.62 / 7.73; autocomplete 9.62 / 7.61; ai-rag 9.62 / 7.89; ai-interview 9.62 / 7.25; ai-production 9.41 / 7.10 (previously 3.41–4.43 on arrays/ai-interview/ai-production). Subhead: ai-interview 9.40 / 9.19 (previously 4.46 / 4.36); all others 10.3–11.9 / 10.6–12.0.
- **ai-rag:** no inline-code elements are rendered in its ModelAnswer content (selector absent), so only eyebrow + subhead were measurable; both pass (9.62/7.89 and 10.47/10.77).
- Main answer text, title, lists, follow-ups, red-flag block were not touched by the fix and remain passing (5.0–9.2:1; not re-sampled). Visual read-back: `model-answer-fixed-day.png`, `aiprod-model-answer-fixed-day.png` — eyebrow now cream, inline-code chips now cream on subtle chip, clearly legible, including the 411-char answer.

### B. P2-1 — ✅ RESOLVED (day paper-dot pixels + `Question NN`)

| Probe | Pre-fix worst | Post-fix worst (day) | Post-fix night |
|---|---|---|---|
| `.library-results-head p` @390 day (dot pixel) | 4.48 | **5.45** (bg `225,222,211`; best 6.17) | 6.42 |
| `.library-results-head p` @1440 day (dot pixel) | 4.53 | **5.51** (bg `226,223,212`; best 6.11) | 5.87 |
| `.library-item-sub` | 5.94/5.77 | **7.23** | 5.77 |
| `.reference-question-num` arrays @1440 day | 4.30 (dot pixel) | **8.12** flat paper (`tone-ink #7a2d12`; on a dot pixel ≈7.4 by token calc) | 10.76 |
| `.reference-question-num` violet topic ai-interview Q01 & Q45 (@1440 & @390) | 4.65–5.45 was tone-strong | **9.65** both questions, both viewports | 11.15 both |
| `.reference-question-num` ai-production @390 day | — | **8.63** on a dot pixel (`228,225,215`; 9.65 flat) | 10.16–11.15 |
| `.reference-bank-section-kicker` ai-interview (unchanged `tone-strong`) | 6.94–7.77 | **7.77** | 8.24 |

All ≥4.5 with comfortable margin; the day muted/tone micro-label dot-pixel issue is gone. The only other `tone-strong` micro-label re-checked (bank-section kicker) was already passing and still passes.

### C. P2-4 — ✅ RESOLVED (lens metadata pills)

`.reference-lens .lens-top-meta span` "CORE" (arrays; alpha 0.86), dense interior sampling (5×3, inset 4px): **6.29–6.52:1 @1440** and **5.77–6.02:1 @390**, day and night — previously 4.70–4.94 @390 / 5.2–5.5 @1440, with border/corner samples 3.29–4.42. The border/glow ambiguity no longer touches the measurable margin.

### D. P2-2 / P2-3 — ✅ RESOLVED

- `.rail-library`: `aria-current="page"` now present on both `#/library` and `#/reference/arrays`, at 1440 and 390, day and night (active class retained).
- `.library-foot`: `aria-label="About the reference shelf"` present on `#/library` at 1440 + 390, day/night; Library's `aside` landmark set is now `Signal navigation` + `About the reference shelf`. (On reference routes the `(unlabelled)` asides in raw enumeration are the callout `role="note"` elements, not complementary landmarks.)

### E. P2-7 — ✅ RESOLVED (Q45–48 duplicate prompt/serif title)

`#/reference/ai-interview-questions` @1440 day: 48 bank questions; **44** have `.reference-question-title`, **4** do not — exactly Q45–48 (`reference-bank-question-ai-bank-q42` … `-q45`; rendered "QUESTION 45"–"QUESTION 48"); all 48 have `.reference-question-prompt`; every prompt occurs **exactly once** in its question head (`promptOccurrences = 1..1`); all 44 titled questions keep their title; no titled question repeats its prompt (`dupTitles = 0`). Read-back of Q45 (`q45-ai-interview-day.png`): "Tell me about an AI system you shipped." appears once, as the body prompt, with tags + ModelAnswer. `#/reference/ai-production-questions`: 25/25 bank questions keep title + prompt (0 authored); no overflow on either page at 1440/390.

### F. Regression sweep

24 loads (library, arrays, autocomplete, ai-rag, ai-interview-questions, ai-production-questions × 1440/390 × day/night): **0** console warnings/errors, **0** page errors, **0** failed requests, **0** HTTP ≥400, **0** suspect requests (`/content/*.md`, katex/highlight/mermaid/CDN), **0** page overflow (`scrollWidth == innerWidth`, body too), **1** `h1` per page. The first-pass clean state is unchanged; no new console/overflow/regression on touched routes.

### G. Screenshots after the rebuild

**Recaptured on the rebuilt preview and read back (9):** `desktop-day-reference-bank.png` + `desktop-night-reference-bank.png` — model-answer eyebrow is now cream (`#fffaf0`) instead of orange/violet, "QUESTION 01" now tone-ink (visible change, replaced); `desktop-day-library.png`, `mobile-day-library.png`, `desktop-day-reference.png`, `mobile-day-reference.png`, `desktop-day-learn.png`, `mobile-day-learn.png`, `desktop-day-track.png` — same framing/content, recaptured for accuracy because day `--muted` changed subtly in their framing (slightly deeper secondary labels).
**Unchanged (not recaptured, 5):** `desktop-night-library.png`, `desktop-night-reference.png`, `desktop-night-learn.png`, `desktop-night-track.png` — night tokens did not change and these framings show neither ModelAnswer nor tone-ink; `mobile-day-track.png` left untouched per lead instruction (changed line not visible). Sizes/framing unchanged (1440×1000 / 390×844, viewport-only).

### H. Updated status & final verdict

| Item | Status after rebuild |
|---|---|
| P1-1 ModelAnswer tone-accent contrast | **RESOLVED** — worst inline code 4.94:1; eyebrow ≥7.10:1; subhead ≥9.19:1; day+night, 1440+390; 0/84 contrast probes fail |
| P2-1 day muted on dot pixels + `Question NN` | **RESOLVED** — muted 5.45–5.51 worst on dots (was 4.48–4.53); question-num 8.12–9.65 day / 10.16–11.15 night (was 4.30 dot) |
| P2-2 rail Library `aria-current` | **RESOLVED** |
| P2-3 `.library-foot` landmark label | **RESOLVED** |
| P2-4 lens metadata pills | **RESOLVED** — 5.77–6.52:1 interior |
| P2-7 Q45–48 duplicate title/prompt | **RESOLVED** — 44/48 titles, 4 prompt-only, prompt once, 25/25 production titles |
| Pre-existing shared-shell (rail muted 3.13–3.60 day / 3.76–4.73 night; day rail focus ring ≈1.7–2.0:1; `topbar-context` aria) | **Open, unchanged, out of migration scope** — not part of the fix round; not a blocker |

**Final verdict (post-fix):** **PASS — no open P0/P1, no open migration P2s.** The rebuilt Library + Reference reader is visually coherent day/night, accessible, overflow-free and console/network-clean; the P1 ModelAnswer contrast issue and all migration P2 items from the first pass are fixed and independently re-verified. Remaining notes are only the pre-existing shared-shell observations in §5, for a future shell pass.

### I. Cleanup (round 2)

`.qa-tools/qa-visual/` (re-verification scripts, raw JSON, recapture scratch shots) removed again after this addendum. Shared `.qa-tools/` unchanged; no product/config/`dist` edits; lead's preview untouched. Task-8 reopened → claimed → completed for this audit trail.
