# LLD machine-coding content refinement

**Date:** 2026-12-22 (UTC) · **Scope:** the five LLD machine-coding archive notes · **Runnable files:** unchanged · **Status:** content pass complete; typecheck, content validator, LLD validator, Python self-tests and a deterministic production build pass.

**One-line summary.** The five LLD notes read like source dumps: complete Python/C++ files sat in the middle of the article, the prose was hidden behind them, Splitwise was 83% code and missing sections, relative `lld/*` links dead-ended outside the app, and a currency row could be misread as KaTeX. The notes are now narrative-first field guides with focused code excerpts, a walkthrough, concurrency/correctness guidance, extensibility, level expectations and follow-up pushback; the complete runnable files live in a labelled appendix. The inline-math tokenizer also gained a currency guard, so the same class of rendering bug is fixed beyond the LLD pages the user flagged.

## What was wrong

- **Code before explanation.** In Parking Lot, Rate Limiter and Elevator System, two complete source files (often 500–650 lines) appeared immediately after Class Design, before the verification trace, edge-case checklist, concurrency notes or follow-ups. A reader hit a wall of source code before learning how to talk about the design.
- **Splitwise was an outlier.** 20,059 characters, 83% of them code; 3,455 characters of prose. It had no clarifying dialogue, requirements table, entity analysis, walkthrough, concurrency section, extensibility, level expectations or structured pushback.
- **Source links were dead ends in-app.** Eight relative links to `lld/*.py` / `lld/*.cpp` left the hash router and landed on the Today desk (or 404 on a static host) because the reader only intercepts relative `.md` links and `#` anchors.
- **Rendering and voice friction.** The hub had a typo ("a lot lock"), emoji callouts and a wide ASCII cheat sheet that required horizontal scrolling; several asides were first-person diary narration ("I'd model…", "I'll clamp it…"); Parking Lot's `2h × $5 = **$10**` row could be tokenized as inline math because the closing `$` preceded a digit.
- **C++ was the default tab and came first**, even though the prose is Python-first.

## Scope and non-goals

**In scope**

- `content/lld-problems.md` (hub) and the four worked problems: `content/lld-parking-lot.md`, `content/lld-rate-limiter.md`, `content/lld-splitwise.md`, `content/lld-elevator-system.md`.
- The inline-math currency guard in `src/components/MarkdownViewer.tsx`.
- `docs/lld-content-brief.md` (editorial standard), `scripts/validate-lld-notes.mjs` + `npm run validate:lld` (regression guard), living docs (`README.md`, `docs/content-model.md`), post-audit notes on the three Round-2 reports, and `dist/` rebuild.

**Not changed**

- `lld/*.py` and `lld/*.cpp` (0 bytes changed; appendix round-trip proves it).
- Topic ids, titles, routes, library counts (91 topics / 20 studio-backed / 71 archive-only), track data or lesson content.
- The other 86 archive notes.
- No in-app source viewer was added; the appendix and the repo files are the source access, and the dead relative source links were removed instead.

## Before / after

Code share is measured inside the article before the appendix; "before" is the whole page because there was no appendix. Article line counts are the lines before `## Appendix: Full Runnable Source`.

| Note | Lines | Characters | Article lines | Code share (article) | H2 sections | Structure |
| --- | --- | --- | --- | --- | --- | --- |
| `lld-problems` (hub) | 160 → 160 | 13,183 → 21,143 | all | 15% (1 ASCII block) → 0% | 7 → 8 (incl. TOC) | Round script, answer skeleton, worked index, sketches, Q&A, Markdown cheat sheet, where next |
| `lld-parking-lot` | 849 → 1,059 | 43,525 → 55,797 | 483 | 56% → 25% | 6 → 11 | + requirements/entities h2, walkthrough, correctness+concurrency, follow-ups, appendix |
| `lld-rate-limiter` | 858 → 1,063 | 44,906 → 58,412 | 472 | 56% → 18% | 6 → 11 | same template |
| `lld-splitwise` | 468 → 881 | 20,059 → 62,661 | 486 | 83% → 16% | 0 → 11 | rebuilt from the runnable code; 3,455 → 38,843 prose chars |
| `lld-elevator-system` | 785 → 1,074 | 40,131 → 67,257 | 524 | 59% → 19% | 6 → 11 | same template |

The full pages are longer than before because the appendix preserves both complete source files. The readable article before the appendix is now 483–524 lines and 16–25% code instead of 56–83% code.

### The shared template (four worked problems)

`Clarifying Questions` → `Final Requirements` → `Core Entities and Relationships` → `Class Design` → `Implementation` → `Walkthrough` → `Correctness and Concurrency` → `Extensibility` → `What's Expected at Each Level` → `Follow-up Questions and Pushback` → `Appendix: Full Runnable Source`.

- **Clarifying Questions:** 7 `You` / `Interviewer` exchanges, each with a one-line takeaway. First-person diary asides are gone; first-person remains only inside quoted interviewer speech and the prompt.
- **Requirements and entities:** in/out-of-scope table plus edge cases; noun scan and entity/responsibility table, with the "promote a noun only when it owns state" reasoning preserved.
- **Class Design:** bad → great comparisons and one Mermaid `classDiagram` per problem.
- **Implementation:** 3–4 focused Python/C++ excerpt pairs per problem, Python first, each roughly 8–34 lines. No full files, no `int main`, no `if __name__ == "__main__"` self-test listing.
- **Walkthrough:** concrete trace tables (park/unpark, token bucket + sliding window, Splitwise ledger + 10/3 rounding, elevator ticks) with "what this trace makes visible" points.
- **Correctness and Concurrency:** actionable edge-case checklist and a lock/concurrency argument grounded in the actual code.
- **Extensibility / levels / pushback:** 6–7 follow-ups with trade-offs; junior/mid/senior bars; 8–12 pushback answers.
- **Appendix:** run/compile commands, exact Python file, exact C++ file. Both files are embedded by script and verified byte-for-byte, so the article never drifts from the runnable code.

### Per-note highlights and technical corrections

- **Hub (`lld-problems.md`).** Fixed "a lot lock" → "the lot-level lock". Replaced the emoji prerequisites with plain `**Prerequisites.**` / `**Already covered elsewhere.**` callouts. The Worked Problems index now explains what each problem teaches (four-column table reduced to three columns plus a readable paragraph). Rapid-Fire Sketches are uniform: Entities / Hard part / Patterns / Edge cases. The wide ASCII cheat sheet was replaced with four Markdown blocks: 45-minute script table, non-negotiable habits, follow-up vocabulary table, and a junior/mid/senior bar table. Added a short two-pass reading-order intro and a "Where to Go Next" close. Softened/corrected claims (e.g. rate limiter denies rather than raises on a full window; Elevator is the deliberate `return false` exception; Strategy appears in all four problems; `ElevatorChooser` is the seam).
- **Parking Lot.** Split the article into four mechanisms (fit mapping, O(1) allocation, fee Strategy, locked release/billing). The walkthrough now says 3 empty spots after the truck parks (not 4) and names 1-M1 as the empty motorcycle spot. Removed the claim that `unpark` still answers "when did KA-01 enter?" after exit — it pops the open ticket, and a closed-ticket audit log is an extension now. The EV follow-up builds queues from each spot's `spot_type`, not by iterating candidate types. The crash discussion covers both `unpark` windows as capacity loss. Currency row uses `2h × 5 USD = **10 USD**`; no `$` outside code fences.
- **Rate Limiter.** Kept the three mechanisms (atomic refill/spend, exact window boundary + `Retry-After`, LRU facade). Fixed the refill-cap example to match the self-test's drained cap-2 bucket / 10 tokens-per-sec / 100 seconds → 1,000-token case, scoped "clock read once" to `TokenBucket` (Python's sliding window reads it twice under the lock; C++ captures once), and clarified the C++ three-structure eviction bug (owning map, recency list, index) versus Python's fused `OrderedDict` and the different `size()` evidence.
- **Splitwise.** Rebuilt from the runnable code: clarifying dialogue, requirements, entity analysis, two bad→great pairs (mode ladder → strategies; independent rounding → residual-to-first + guard), focused split/netting/settlement excerpts, the Alice/Bob/Carol ledger trace, the 10/3 trace, the 10-item checklist, the Python-lock/C++-no-lock concurrency truth, seven follow-ups, level bars and ten pushback answers. Removed the incorrect "reduces to minimum edge cover" claim: minimum-transfer settlement is NP-hard (contains partition/subset-sum), greedy is ≤ n−1 and not guaranteed optimal; added a verified 5-user vector where greedy takes 4 transfers and the optimum is 3. Called out the Python module docstring's "minimum number of transfers" as an overstatement, without editing the source. Documented twin differences: Python keys `User` by identity vs C++ name, `EqualSplit` empty-input behaviour, Python dict insertion order vs C++ name-sorted map, Python half-to-even vs C++ half-away rounding, and sub-cent inputs.
- **Elevator System.** Corrected the dispatch progression: in this implementation, a direction-aware assignment does not "run out of stops and reverse" when a new same-direction call arrives (`has_requests_ahead` counts it); the commitment check's real benefit is demoting non-committed same-direction cars behind idle cars. The self-test's tier-1 setup has the committed car nearest, so the page now says it proves tier precedence, not a farther-committed win. Documented a real boundary found by probing the source: `add_request` treats the current floor as a no-op even for an opposite-direction call, so a lone car at 6 heading UP accepts a `PICKUP_DOWN` at 6 and drops it while an idle alternative wins. Corrected the `set.iterator().next()` rationale (C++ `std::set` is ordered, so `begin()` is lowest floor, not nearest) and the `choose` cost to O(cars + candidates × r).

### Reader fix: currency guard

`MarkdownViewer`'s inline tokenizer used `^\$([^\$\s\n](?:[^\$\n]*?[^\$\s\n])?)\$`. A currency pair like `$12/hour is **$8,760` matched from the first `$` to the closing `$` before the digits. The tokenizer now requires the closing `$` not to be followed directly by a word character:

```ts
/^\$([^\$\s\n](?:[^\$\n]*?[^\$\s\n])?)\$(?![A-Za-z0-9_])/
```

Measured across all 91 notes before/after:

| | Before | After |
| --- | --- | --- |
| Notes with any math/currency match | 15 | 12 |
| Inline + display matches | 169 + 34 = 203 | 165 + 34 = 199 |
| False-positive currency spans | 4, across `ai-inference-napkin-math` ×2, `ai-inference-system-design` ×1, `lld-parking-lot` ×1 | 0 |

The 4 removed matches were exactly the documented currency false positives; the remaining 199 are real KaTeX (12 notes: 11 HLD notes + `frontend-newsfeed`). Real math forms such as `$O(1)$`, `$n$` and `$> 500\text{ms}$` still match. The tightened tokenizer is covered by the LLD validator's no-paired-`$` rule and by the page-level currency examples in the notes.

### Links and anchors

| Inventory | Before | After |
| --- | --- | --- |
| LLD internal `.md` links | 16 | 63 (+47) |
| LLD in-page `#` anchors | 6 | 18 (+12) |
| LLD relative `lld/*` links | 8 | 0 |
| Archive internal `.md` links resolving | 797 / 797 | 844 / 844 |
| Archive `.md` links total (incl. 3 external) | 800 | 847 |
| Archive in-page anchors resolving | 1,130 / 1,133 | 1,142 / 1,145 |

The 3 dead anchors are unchanged and outside the LLD notes (`hld-api-gateway` TOC items 7–8 and `graph-notes` `#union-find`). All 18 LLD anchors and all 47 added `.md` links resolve to catalog notes.

## Validation

All commands run from `/root/projects/dsa` in this environment (Node 22.22.1, Python 3.14.4, no C/C++ compiler, no browser/Playwright).

| Check | Result |
| --- | --- |
| `npm run lint` (`tsc --noEmit`) | PASS |
| `npm run validate:content` | PASS — 5 tracks, 19/19 lessons, 38 authored questions, 111 cards, 73 bank questions, 91 notes, 91 topics (20 studio / 71 archive) |
| `npm run validate:lld` | PASS — 5 notes; structure, anchors, links, code tabs, no paired `$`, no emoji/raw HTML/hard wrapping, no full-source dumps, appendix round-trip |
| `python3 lld/{parking_lot,rate_limiter,splitwise,elevator_system}.py` | PASS — all four print their self-test success lines |
| `git diff -- lld/` | Empty — the 8 runnable files are byte-identical to HEAD |
| Appendix round-trip | Exact byte match: 257/306 (Parking), 253/325 (Rate Limiter), 168/214 (Splitwise), 258/281 (Elevator) lines |
| `npm run build` | PASS — 173 assets, 112 JS, 91 markdown chunks, 16 Mermaid dynamic/runtime chunks |
| Clean-build determinism | Two builds identical (`index-x4_jW_Is.js`, `index-q8m7_bZK.css`, `dist/index.html` SHA-256 stable) |
| Currency math scan | 4 false positives removed; 199 real spans on 12 notes (165 inline + 34 display) |
| Archive links | 844/844 internal `.md` occurrences resolve; 3 external `.md` links; 0 relative non-`.md` links; 0 `.md#fragment` links |
| LLD Mermaid | Exactly one `classDiagram` per problem; Parking/Rate/Elevator diagrams reused, Splitwise diagram extended; no Mermaid fallback syntax introduced (not browser-rendered here) |
| Python self-tests re-run after content work | PASS (content edits do not touch `lld/`; sources unchanged) |
| C++ self-tests | **Not run** — no `g++`, `clang++` or `c++` in this environment; the files are unchanged and the appendix bytes match them. The run commands in each appendix are the standard `g++ -std=c++17` commands (Parking/Rate include `-pthread`). |
| Browser/visual QA | **Not run** — no browser or Playwright core in this environment. Rendering was verified at the Markdown/HTML contract level and by production build; the Round-2 visual report remains the browser-audit record for the UI shell. |

**Build evidence.** `dist/` now serves `assets/index-x4_jW_Is.js` (1,255.55 kB, 378.17 kB gzip; SHA-256 `fb3de4da8381…`) and `assets/index-q8m7_bZK.css` (406.78 kB, 70.49 kB gzip; SHA-256 `dcd967cef146…`), with `dist/index.html` SHA-256 `84e063cfdd39…`. The entry JS changed from `index-CSz30CDl.js` because the refined markdown chunks and the tokenizer guard changed the bundle; the entry CSS hash is unchanged. The pre-refinement entry assets were `index-CSz30CDl.js` / `index-q8m7_bZK.css`.

**Runnable-file hashes (unchanged).** `d41e24bf…` parking_lot.py, `14348d6d…` parking_lot.cpp, `089abab5…` rate_limiter.py, `9ea53203…` rate_limiter.cpp, `81f5c16b…` splitwise.py, `00008e0d…` splitwise.cpp, `e953f539…` elevator_system.py, `94341a41…` elevator_system.cpp.

## Files touched

- Content: `content/lld-problems.md`, `content/lld-parking-lot.md`, `content/lld-rate-limiter.md`, `content/lld-splitwise.md`, `content/lld-elevator-system.md`.
- Reader: `src/components/MarkdownViewer.tsx` (inline-math currency guard only).
- Tooling: `scripts/validate-lld-notes.mjs`, `package.json` (`validate:lld`).
- Docs: `docs/lld-content-brief.md` (editorial standard), `docs/lld-content-refinement.md` (this report), `docs/content-model.md` (LLD note contracts, math guard, build/parity/link updates), `README.md` (refinement note, scripts table, architecture, build/verification/known-limitations updates), and post-audit notes at the top of the three Round-2 reports.
- Build output: `dist/` (ignored by git).

## Known limits and good next steps

- **No C++ execution.** The environment has no compiler; the C++ files are unchanged and byte-round-tripped, but the run commands have not been executed here. Run them once in a compiler-equipped environment as a cheap confirmation.
- **No browser/visual QA for the refined pages.** The LLD pages rely on the existing reader (tabs, tables, Mermaid, anchors); the Round-2 visual QA covered the shared shell and one LLD note. A quick 1440/390 day/night pass of `/notes/lld-problems`, `/notes/lld-parking-lot`, `/notes/lld-splitwise`, `/notes/lld-elevator-system` — especially the long appendix disclosures/tables — is the right follow-up if visual polish matters. The wide appendix tables and code tabs are the same components as before, and the hub is Markdown-only (no wide code block).
- **The appendix is open by default.** This keeps the "full notes" self-contained and avoids relying on raw HTML `<details>` styling; the article before it is the readable part. If product wants a collapsed disclosure, add a styled `details` treatment to the reader in a separate pass (and loosen the `validate:lld` no-HTML rule deliberately).
- **The full source still makes each page long.** The readable article is 483–524 lines; the appendix adds 395–591 lines (Parking 576, Rate Limiter 591, Splitwise 395, Elevator 550). TOC entries include the appendix, so a reader can see where the article ends.
- **Three pre-existing dead anchors outside LLD remain** (`hld-api-gateway` TOC items 7–8, `graph-notes` `#union-find`); they were out of scope and are unchanged.
- **Splitwise's Python docstring still calls greedy settlement "minimum".** The page now explicitly corrects that to ≤ n−1 and NP-hard optimum; editing the runnable file would require a separate source change and hash/round-trip update.
- **The reader still has no in-app source-file route.** LLD pages no longer link to dead relative files; the appendix is the in-app source access and the repo files are the runnable copies. A generic code viewer for `lld/` would be a product feature, not part of this content pass.
- **The validator is LLD-specific by design.** It guards the five edited notes; it does not add structural checks for the other 86 archive notes. `npm run validate:content` keeps its existing archive inventory checks.
