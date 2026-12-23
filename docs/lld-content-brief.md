# LLD Machine Coding — Editorial Brief

This brief is the shared standard for the LLD machine-coding content refinement. It applies to the hub (`content/lld-problems.md`) and the four worked problems (`content/lld-parking-lot.md`, `content/lld-rate-limiter.md`, `content/lld-splitwise.md`, `content/lld-elevator-system.md`).

## Why this pass exists

The five LLD notes are accurate and deep, but they read like source dumps rather than an interview field guide:

- The four problem pages put two complete source files (often 500–650 lines) in the middle of the article, before the walkthrough, concurrency notes, or follow-ups. Splitwise is 83% code and has no clarifying-dialogue, entities, extensibility, or level-expectations sections.
- The "Implementation" prose is buried under those listings, and the "Runnable files" links are dead ends in the app (the reader only intercepts relative `.md` links and `#` anchors; a relative `lld/*.py` link leaves the SPA).
- Some interview asides drift into first-person diary narration ("I'd model…", "I'll clamp it…") while the rest of the guide is second-person coaching.
- The hub has a typo ("a lot lock"), duplicates its 45-minute script in a wide ASCII cheat sheet that is awkward on mobile, and mixes first-person phrasing with reference material.
- Parking Lot has a currency pair that the inline KaTeX tokenizer can misread as math (`2h × $5 = **$10**`).
- The problem pages are ordered C++ first, Python second, even though the prose is Python-first.

The fix is editorial, not a rewrite of the engineering: keep the accurate technical content, restructure the reading order, make code excerpts intentional, move the complete runnable files to a clearly-labelled appendix, and tighten the voice.

## Non-negotiables

- **Do not edit** `lld/*.py`, `lld/*.cpp`, topic ids, routes, components, CSS, or any content file other than the one assigned to you.
- **Do not invent code behaviour.** Every method name, signature, return value, error, and edge case must match the runnable files. Read the assigned Python and C++ files before writing. When prose and code disagree, the code is authoritative — fix the prose, not the code.
- **Preserve the complete runnable source** in an appendix at the end of each problem page (see template). The appendix is the only place the full files belong.
- **Python first, C++ second** for all paired snippets and the appendix.
- **No emoji** in the refined notes. Plain `**Prerequisites.**` / `**Note.**` callouts are fine.
- **No first-person diary narration** in commentary. Use second-person ("you") or neutral guidance ("The takeaway is…", "Name this out loud"). Keep first-person only inside quoted interviewer speech when it sounds natural.
- **No paired `$` signs in prose or tables.** Do not put two `$` symbols in one paragraph or table cell; the reader's inline KaTeX tokenizer can treat `$…$` as math. There is no LaTeX in these notes. Use `5 USD` / `10 USD` or avoid the symbol. Code fences are fine.
- **No hard-wrapped paragraphs.** The reader sets `breaks: true`; a newline inside a paragraph becomes a `<br>`. Each paragraph, list item, and table row is one line. The same applies to blockquote lines: keep each dialogue turn on one line and use `>` blank lines between turns.
- **Links:** only relative `.md` links to catalog notes and in-page `#anchors`. Do not link to `lld/*.py` / `lld/*.cpp`; refer to them as inline code (`lld/parking_lot.py`). Do not add external links. Any in-page anchor must be the exact generated slug for an existing heading.
- **Code labels:** for tabbed snippets and the appendix, the label paragraph must be exactly `**Python**` or `**C++**` on its own line (no trailing words), immediately followed by a fenced block tagged `python` or `cpp`. Only back-to-back label+block pairs become tabs; separate different pairs with prose or a heading, never with another pair directly after (that would make four tabs). Do not use `**Python implementation**` or `**C++ solution**`.
- **Mermaid:** keep the existing `classDiagram` block (or an equivalent valid diagram) in `## Class Design`. Do not add other diagrams. Do not use `$` or HTML in labels.
- **Markdown:** keep tables pipe-aligned enough to read; no raw HTML, no `<details>`, no task lists.

## Required structure for a worked problem

Use these exact `##` headings in this order. Optional `###` subsections go inside them. The TOC in the reader is built from `##` headings, so keep the major sections at h2 and the detail at h3.

1. `# LLD Problem: <Name>`
2. A blockquote link back to the hub:
   `> **Part of [LLD Machine Coding Problems](lld-problems.md)** — ...`
3. `**Prompt**: *"…"*` — keep the existing prompt or tighten it.
4. `## Clarifying Questions` — a short setup paragraph, then 5–7 `You` / `Interviewer` exchanges in blockquotes, each followed by a one-line `> *Takeaway: …*` (or `> *Why it matters: …*`). In the prose, explain what each answer pins down; no diary voice.
5. `## Final Requirements` — in-scope / out-of-scope table, then an "Edge cases to name up front" paragraph or bullet list.
6. `## Core Entities and Relationships` — noun scan bullets (promote a noun only when it owns state) and an Entity / Responsibility table.
7. `## Class Design` — the 3 load-bearing decisions as a numbered list, the bad → great comparisons (`### Bad Solution: …` / `### Great Solution: …`), and the Mermaid class diagram. Keep the diagrams close to the existing ones.
8. `## Implementation` — **the article's code section**:
   - A short opening paragraph saying what the reader will see and that the complete files are in the appendix (link: `[Appendix: Full Runnable Source](#appendix-full-runnable-source)`), and that the runnable files live at `lld/<name>.py` and `lld/<name>.cpp`.
   - For each load-bearing mechanism (2–4 of them), an `###` heading, 1–2 short explanatory paragraphs, and **one Python/C++ tab pair** of focused excerpts (roughly 10–35 lines per language, not full files). Use the actual method names and logic from the source; trim comments aggressively and keep only comments that teach.
   - The `###` headings can be mechanism names (for example, "Allocation in O(1)", "Fees behind a Strategy", "Atomic check-and-consume") — no "Bad/Great" here; that belongs in Class Design.
   - Do **not** put the self-test listings or full files here. The verification tables below carry the narrative proof.
9. `## Walkthrough` (or `## Verification`) — one `##` section covering the concrete scenario table(s), plus the "what this trace makes visible" properties. Keep the existing tables and prose; polish them. For example: `## Walkthrough: A Full Park/Unpark Cycle`.
10. `## Correctness and Concurrency` — h3 subsections for:
    - `### Edge-case checklist` (the numbered checklist, actionable, starting with the code's real checks);
    - `### Concurrency` (what the lock protects / why this granularity, linked to the actual implementation).
    Use the existing material, rewritten so it reads as guidance rather than a code listing. Mention what the self-test proves, but do not re-embed the test.
11. `## Extensibility` — numbered follow-ups, each with the design change and trade-off. Keep 5–7 strong ones. No code listings unless a 1–3 line inline snippet genuinely helps.
12. `## What's Expected at Each Level` — junior / mid / senior bullets. This is a key interview-prep asset; preserve the bar-raising distinctions.
13. `## Follow-up Questions and Pushback` — the push-back / answer table. This was previously a stray `###` under "What's Expected"; promote it to its own h2. Keep the strong, concrete entries; trim duplicates that are now covered elsewhere if the table gets bloated.
14. `## Appendix: Full Runnable Source` — a short paragraph naming the two files and how to run them, then:
    - `**Python**` + `python` fence containing the exact `lld/<name>.py` bytes;
    - `**C++**` + `cpp` fence containing the exact `lld/<name>.cpp` bytes.
    Preserve the files exactly (including their header comments and self-tests). A script that reads the files is the safest way to build this section. Confirm the fenced code round-trips to the source.

Splitwise currently lacks steps 4, 6, 9, 10, 11, 12, and parts of 7/8. Add them from the code and the other pages' pattern; keep Splitwise proportionate (it is a shorter problem) but structurally complete.

## Required structure for the hub (`content/lld-problems.md`)

Retitle the page if it helps, but keep the topic id and all inbound links stable. Keep `# LLD Machine Coding Problems` (the catalog title is "LLD Machine Coding"). Suggested structure:

1. `# LLD Machine Coding Problems`
2. `## Table of Contents` with working `#anchors` for the `##` sections below (remove `## Table of Contents` from the list of items; the app filters the heading itself).
3. A short intro paragraph that says what the guide is and how to use it. Replace the emoji callouts with plain `**Prerequisites.**` / `**Already covered elsewhere.**` callouts (blockquotes or short paragraphs).
4. `## How the LLD Round Works` — what the round is and what interviewers score (signals table). Keep the original `## The LLD Answer Skeleton` as its own h2 with the 45-minute rhythm table and the non-negotiable habits list (the final hub does this; the two sections are in the TOC). Fix "a lot lock" to a correct phrase (for example "the lot-level lock") and make the habits point at the concrete examples in the worked problems.
5. `## Worked Problems` — the index table. Add a "why read it" or "what it teaches" column (or a short paragraph) so the four links are not just a list: Parking Lot (entity promotion, O(1) allocation, Strategy, coarse lock), Rate Limiter (two algorithms behind one interface, bounded memory, distributed swap), Splitwise (split validation, netting, rounding correctness), Elevator System (simulation, direction-aware requests, SCAN, tiered dispatch). Keep the "one hard part" column.
6. `## Rapid-Fire Sketches` — Vending Machine, BookMyShow, Tic-Tac-Toe, Snake & Ladder. Make each sketch uniform: Entities; Hard part; Patterns; Edge cases (5 minutes out loud). Keep the existing insights and fix any imprecision (for example, ensure the Tic-Tac-Toe O(1) counter claim and the Snake & Ladder overshoot rule are stated accurately). Do not add code.
7. `## Interview Questions` — keep the 8 Q&A, tighten wording, make sure each points to a worked example where useful. No diary voice.
8. `## Cheat Sheet` — replace the wide monospace ASCII block with readable Markdown: a 45-minute script table, a non-negotiable habits list, a follow-up vocabulary table, and a compact "what separates junior / mid / senior" table or list. It must be readable on mobile, so no wide code block.
9. If useful, a final short `## Where to Go Next` section (or paragraph) linking to OOP, SOLID, UML, the four problems and HLD Fundamentals; include it in the TOC if it is an h2.

Keep the TOC anchors exact: the generated slug is lowercase, `&` becomes `--`, punctuation is dropped, and spaces become `-`. Check by eye against the headings and run `npm run validate:lld` (the final hub has 8 h2s including the TOC: How the LLD Round Works, The LLD Answer Skeleton, Worked Problems, Rapid-Fire Sketches, Interview Questions, Cheat Sheet, Where to Go Next).

## Writing quality bar

- Lead with the interview move, then the mechanism, then the trade-off. A reader should be able to stop at the end of `## Extensibility` and walk into the round; the appendix is for afterwards.
- Prefer concrete nouns and active voice. "The lot lock serializes the check-and-pop" beats "it's the thing that makes it safe."
- Do not delete technical substance to make it short. Move full code, do not remove the ideas, edge cases, follow-ups, or level expectations.
- Keep the voice consistent: second-person coaching, no emoji, no first-person asides, no "we".
- Tables should stay narrow enough to scan. Split wide tables if needed.
- At the end of the article (before the appendix), a reader should know: the requirements, the entities, the seam, the hard part, how it behaves at boundaries, how it stays correct under concurrency, how it absorbs the next requirement, and what a junior/mid/senior answer sounds like.

## Self-check before completing

- [ ] Assigned file is the only content file edited.
- [ ] All required h2 sections are present in the required order; no stray h3 hierarchy under the wrong h2. (The hub keeps `Table of Contents` + 7 content h2s; each worked problem has the 11 h2s in the order above.)
- [ ] Implementation contains only focused excerpts (no full-file dump); appendix contains both full files exactly.
- [ ] Code labels are standalone `**Python**` / `**C++**` paragraphs followed by `python` / `cpp` fences; Python comes first.
- [ ] No `$` pairs in prose/tables; no emoji; no first-person diary asides; no hard-wrapped paragraphs.
- [ ] No relative `lld/*.py` / `lld/*.cpp` links; only `.md` links and `#` anchors that resolve.
- [ ] All method names and claims match the runnable source.
- [ ] Previous technical content is preserved unless it was wrong or redundant.
