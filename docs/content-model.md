# Signal content model

Signal's content has **two layers**: structured studio content in JSON, and the **full-notes archive** in Markdown. The 21 studio-backed reference pages are a view over the structured records; the other 104 topics are their original or expanded deep-dive notes, browsable in the archive reader. Neither layer is generated from the other, and `scripts/validate-content.mjs` gates both.

| Layer | File(s) | What it is for |
| --- | --- | --- |
| Tracks + lessons | `src/content/tracks/*.json` | The guided **Learn** experience: a short, authored lesson with a mental model, visual explainers, interview lens, checks, and flashcards. Every lesson names its structured reference topic via `topicId`. |
| Question bank | `src/content/questions.generated.json` | The **Practice** and **Interview** experience: scoped interview prompts with model answers, follow-ups, and red flags. Every extracted question names its reference topic via a required `sourceTopicId`. |
| Reference catalog | `src/data/topics.ts` | The **Reference shelf**: all **125** topics across seven disciplines (Basics, DSA, LLD, Frontend, HLD, AI, Career). The catalog holds meta (`id`, `title`, `category`, optional `section`, `badge`) and the `path` of the topic's archive markdown note. **21** topics are studio-backed (19 lesson-backed + 2 bank-backed); **104** are archive-only. It also holds `CATEGORY_ORDER`, `CATEGORY_SECTION_ORDER` and the lazy markdown loader `fetchTopicContent`. |
| Structured reference reader | `src/studio/reference.ts`, `src/studio/ReferencePage.tsx`, `src/studio/reference.css` | The structured study reference for the **21 studio-backed topics**, assembled from the lessons and bank questions that name the topic (guided strip, mental model, sections, visual blocks, lens, checks, cards, authored questions, bank questions by section, TOC). |
| Full-notes archive | `content/*.md` (122) + `graphs/graph-notes.md` (1) + `scripts/sources/ai-*.md` (2) = **125 notes**; plus `graphs/graph_implementations.{cpp,py,ts}` and 32 runnable files under `backtracking/`, `binary-search/`, `dp/`, `heaps/`, `linked-lists/`, `lld/`, `stacks-queues/`, `trees/`, `trie/` = **35 runnable code files** | The independent deep-dive corpus; the original notes are preserved, the HLD real-world design notes were expanded and standardized in the HLD pass, and the AI reference expansion added 17 archive-only AI notes. Rendered by `src/studio/ArchivePage.tsx` and `src/components/MarkdownViewer.tsx` in the restored dark reading slab (`#/notes/:id`; also `#/reference/:id` for archive-only topics and unknown ids). |

Structured records and the archive have different jobs. A lesson is *not* a markdown document: its copy and interactive material ship together as one typed record, so the UI can pair a concept with a recall check and an interview prompt, and the structured reference can render that same record. The archive is the long-form prose the studio's lessons only sample: most notes are preserved as-is rather than rewritten to match the JSON, while the LLD and HLD design notes have received documented editorial passes, and the 21 studio-backed topics bridge the two layers in both directions.

## Track file shape

Each file in `src/content/tracks/` is `{ "lessons": [Lesson, ...] }`. Track metadata and module ordering live in `src/content/tracks.json`; lesson ids are referenced from modules there.

```jsonc
{
  "id": "two-pointers",                 // globally unique, kebab-case
  "topicId": "arrays",                  // must match a topic id in src/data/topics.ts
  "title": "Two pointers, without the guessing",
  "kicker": "Pattern 01",               // optional, short editorial label
  "promise": "By the end, you can …",    // one sentence, measurable outcome
  "minutes": 8,                         // realistic read + checks time, 6–12
  "level": "Core",                      // "Core" | "Senior" | "Staff"
  "mentalModel": "One memorable sentence the learner can carry into the room.",
  "sections": [Section, ...],           // 3–5 sections
  "lens": Lens,
  "check": [Check, Check],              // exactly 2 multiple-choice checks
  "cards": [Card, ...],                 // 3–6 recall cards (current lessons: 5–6)
  "questions": [Question, Question]     // exactly 2 interview questions; lens.questionId = questions[0].id
}
```

### Section

```jsonc
{
  "kicker": "The idea",                 // optional
  "title": "Stop restarting the loop",
  "body": ["Paragraph one.", "Paragraph two."],   // 2–3 short paragraphs; inline **bold**, *italic*, `code` only
  "bullets": ["Optional", "supporting points"],    // optional
  "callout": {                           // optional; every lesson needs at least one
    "kind": "signal",                    // "signal" | "trap" | "tip"
    "title": "Interview signal",
    "text": "One or two sentences."
  },
  "visual": Visual                       // optional; every lesson needs at least one visual
}
```

### Visual (discriminated by `kind`)

- `{"kind":"chain","title":"…","steps":["short","steps"],"caption":"optional"}` — 3–5 short beats in a horizontal flow.
- `{"kind":"steps","title":"…","items":[{"label":"…","text":"…"}]}` — 3–4 vertical numbered steps.
- `{"kind":"compare","title":"…","left":{"label":"…","items":["…"]},"right":{"label":"…","items":["…"]}}` — two-column comparison.
- `{"kind":"formula","title":"…","expression":"…","caption":"…","legend":[{"symbol":"…","meaning":"…"}]}` — `legend` optional.
- `{"kind":"code","title":"…","language":"python","code":"…","caption":"optional"}` — short, correct, runnable-looking snippet (≤ 14 lines).

The structured reference reader renders every visual kind through the shared `VisualBlock` component, so a lesson's visual explainer looks the same in Learn and in Reference.

### Lens

```jsonc
{
  "questionId": "dsa-two-pointers-1",    // equals questions[0].id
  "why": "Why an interviewer asks this — the signal behind the prompt.",
  "listenFor": ["What a strong answer mentions", "2–4 items"],
  "skeleton": ["1. First move", "2. Next move", "3. Close"],   // 3–5 ordered beats of a spoken answer
  "trap": "The common answer that loses the room."
}
```

### Check

```jsonc
{
  "prompt": "A single clear question stem.",
  "options": ["Option A", "Option B", "Option C", "Option D"],
  "answer": 1,                           // zero-based index into options
  "explanation": "Why the answer is right and the tempting option is not."
}
```

In the lesson the checks are interactive. In the structured reference entry they appear as static retrieval checks: prompt, options with the correct one marked, and the explanation.

### Card

```jsonc
{ "front": "Question or cue", "back": "Recall-sized answer, 1–2 sentences." }
```

### Question

```jsonc
{
  "id": "dsa-two-pointers-1",            // globally unique
  "prompt": "What an interviewer would actually say.",
  "tags": ["DSA", "Two pointers"],      // 1–3 tags
  "difficulty": "Core",                  // "Core" | "Senior" | "Staff"
  "minutes": 5,                          // suggested spoken-answer time
  // Optional RP-02 taxonomy/family metadata (bank questions always carry
  // domain/format/level/roles; authored questions may omit all of these):
  "domain": "ml-data-stats",             // one of the 10 shared domains
  "format": "explain",                   // explain | derive | code | trace-debug | incident | design | hands-on-lab | project-deep-dive | behavioral
  "level": "L1",                         // shared L1–L4 rubric, derived from difficultyLabel/difficulty + format
  "roles": ["ml-engineer", "applied-scientist"], // primary role tracks
  "familyId": "refund-idempotency",      // optional scenario family
  "variantOf": "ai-bank-q22",            // optional: canonical question in the same family
  "hints": ["A nudge before the full answer is revealed"],   // optional, 1–3
  "answer": "A spoken model answer, 60–120 seconds when read aloud. Inline **bold**, *italic*, `code` only.",
  "deeper": ["Optional depth bullets that earn follow-up credit."],
  "followUps": ["Optional twist an interviewer may ask next."],
  "redFlags": ["Optional answers or habits that lose the room."],
  "source": "curated"
}
```

## Extracted question bank shape

`src/content/questions.generated.json` contains `{ "questions": [Question, ...] }` in the same shape. It is extracted from the raw AI bank markdown under `scripts/sources/`; `source` holds the source title, and every question names the reference topic it belongs to via a required `sourceTopicId`. Extractor questions do not need `hints`; they must preserve the source's model answer, depth notes, follow-up twists, and red flags. Source-fidelity extras may also be present: `title` (original heading), `difficultyLabel` (e.g. `Senior/Staff`), `minutesLabel` (e.g. `5–7 min`) and `relatedReading` (markdown link strings kept for provenance). The first three are allowed on authored questions too; `relatedReading` is bank-only. Long production-bank answers use blank lines between paragraphs and are rendered through `RichBlocks` so the paragraph rhythm survives. Fenced code blocks in a `Model answer` (the coding question `ai-bank-q49`) keep their raw line breaks and indentation: the extractor's `fieldText` treats a fence as one verbatim block while prose lines still become paragraphs, and a small `pre` rule in `recall-answer.css` keeps the block scrollable on mobile.

**RP-02 metadata.** Every extracted bank question also carries the shared taxonomy: `domain` (10 ids), `format` (9 ids), `level` (`L1`–`L4`, derived deterministically from the Tags level label and format — see below) and `roles` (one or more role ids). Optional `familyId` groups progressive variants of one scenario family, and `variantOf` points at that family's canonical question. The raw-bank source-of-truth convention is optional explicit fields between `**Tags:**` and the first content field: `**Domain:**`, `**Format:**`, `**Roles:**`, `**Family:**`, `**Variant of:**`; absent fields are derived from the section/track (domain), the question kind/section (format), the Tags label + format (level), and the domain (roles). Existing questions keep their IDs and prose; only metadata lines were added. The full field legend, rubric, mapping table, family table and mock-selection rule live in [ai-question-taxonomy.md](ai-question-taxonomy.md) (the reader treats `.md` links in this `docs/` page as ordinary documentation links, not archive topic links).

The two raw sources under `scripts/sources/` are **both the extractor input and the full notes** for the two bank topics (`ai-interview-questions`, `ai-production-questions`). They were lightly cleaned during the first migration — a dead `.md` link was removed from `ai-bank-q10.deeper[2]` so the extracted bank stayed byte-identical — and that cleaned line is preserved; the rest of the two notes keep their original `.md` cross-links, which the archive reader resolves inside `/notes/<target>`. The structured reference renders the prompt, the source title when it differs from the prompt, tags, the difficulty/minutes pills plus the RP-02 `level` and `format` pills, model answer, deeper notes, follow-up twists and red flags (where present). `relatedReading` stays in the JSON as unrendered provenance (274 markdown-link entries pointing at 28 note files that all exist in the archive and are catalogued, including the 11 targets added by the AI reference expansion). The full precedence and omission rules are under Reference library → [Reading precedence and fallbacks](#reading-precedence-and-fallbacks).

### Question taxonomy, rubric, and families (RP-02)

The four axes are **domain × format × level × role**, with optional family metadata. The canonical ids, labels, worked examples, raw-bank conventions and migration map are in [ai-question-taxonomy.md](ai-question-taxonomy.md); the essentials:

| Axis | Field | Values | Source |
| --- | --- | --- | --- |
| Domain | `domain` | `ml-data-stats`, `dl-llm-foundations`, `prompting-tools`, `retrieval-rag`, `agents-harness`, `evaluation-experiments`, `production-security-cost`, `ml-ai-system-design`, `inference`, `behavioral-leadership` | explicit `**Domain:**` or section/track default |
| Format | `format` | `explain`, `derive`, `code`, `trace-debug`, `incident`, `design`, `hands-on-lab`, `project-deep-dive`, `behavioral` | explicit `**Format:**` or kind/section default (`design` for design prompts, `behavioral` for the behavioral section) |
| Level | `level` | `L1` Explain · `L2` Implement/Diagnose · `L3` Independently Own · `L4` Lead Across Teams | derived from the Tags label + format (rules below) |
| Role | `roles` | `ml-engineer`, `ai-engineer`, `applied-scientist`, `fullstack-ai`, `inference-platform`, `leadership`, `research` | explicit `**Roles:**` or domain default |
| Family | `familyId`, `variantOf` | kebab-case family id; `variantOf` names that family's canonical question id | explicit `**Family:**` / `**Variant of:**` |

**Shared L1–L4 rubric and level mapping.** The rubric is shared by both banks and is never redefined per bank: **Core** always maps to **L1** (solid fundamentals/guided diagnosis), even in the production bank. The deterministic mapping from the existing `Tags` label (`difficultyLabel`, whose highest named level is also `difficulty`) and the mapped `format` is:

| Tags label | `difficulty` | Formats mapping to L2 | Formats mapping to L3 | Formats mapping to L4 |
| --- | --- | --- | --- | --- |
| `Core` | Core | — | — | — (always L1) |
| `Core/Senior` | Senior | all (bridge) | — | — |
| `Senior` | Senior | explain, derive, code, trace-debug | design, incident, project-deep-dive, hands-on-lab, behavioral | — |
| `Senior/Staff` | Staff | — | explain, derive, code, trace-debug, incident | design, behavioral, project-deep-dive, hands-on-lab |
| `Staff` | Staff | — | — | all (always L4) |

The mapping is implemented once in `scripts/extract-questions.mjs` (`deriveLevel`), enforced again in `scripts/validate-content.mjs` (`deriveRubricLevel` — a bank question whose `level` disagrees with its label+format fails), and mirrored in `src/studio/content.ts` (`questionRubricLevel`) for authored questions that omit `level`. To change a question's rubric level, change its Tags label and/or format (or use the label/format bridge); do not hand-edit `level` in the generated JSON.

**Families and mock selection.** A family has exactly one canonical question (no `variantOf`) and zero or more variants whose `variantOf` names that canonical question and whose `familyId` matches. The extractor and validator both enforce one canonical per family and same-family references. `pickMockQuestions` in `src/studio/mock.ts` draws from short-form prompts only (excluding prompts with `minutes >= 20` and `hands-on-lab` labs; long design/staff prompts stay in the Answer lab and reference), keeps the existing roughly-60% lesson/40% bank mix, and takes at most one question per family per round — a family collision skips the candidate and backfills from other families. Family-less questions are independent. The current families are `refund-idempotency`, `cross-tenant-leakage`, `llm-judge-calibration`, `fallback-degradation`, `rollback-bundles`, `kv-capacity-math`, and `structured-output-streaming`; the full member/progression table is in [ai-question-taxonomy.md](ai-question-taxonomy.md).

**Reference/display fallbacks (backward-compatible).** Authored questions without taxonomy fields remain valid: `questionRubricLevel` derives an L1–L4 level from `difficulty` (Core → L1, Senior → L2 for the default explain format, Staff → L4); `format`, `domain`, and `roles` display only when present, so the structured reference shows level pills for every question and format pills when present. All bank questions carry `domain`/`format`/`level`/`roles`; the original lessons omit them, while the RP-04 data-centric template opts in on both prompts (`q-data-centric-ai-1` is `explain`; `q-data-centric-ai-2` is `trace-debug` and shows a Trace & debug format badge). Answer lab / mock session badges show a format badge when a question's format is present and not `explain`. Long-form prompts are still fully rehearsable in the Answer lab (open a bank question directly or from the reference) and retain their `minutes` timer.

## Ground rules for authors

1. **Grounded in the studio.** Use the linked topic's existing lessons and structured reference entry as the primary source and stay consistent with them. If you add a widely accepted example not in the studio content, keep it accurate and uncontroversial.
2. **Short and teachable.** A lesson should read in 8–12 minutes (the schema accepts 6–12). Prefer concrete contrasts and small worked examples over long taxonomies.
3. **Interview-first.** Every concept ends in the room: say what signal an answer sends, what a strong spoken answer sounds like, and what a weak one sounds like.
4. **One idea per section.** Write for teaching: hook → mechanism → example → interview use. The structured reference reuses the lesson as-is, so there is no second structured copy to keep in sync; the original full notes remain the independent archive.
5. **Machine-valid shape.** Output valid JSON. No comments, no trailing commas, no markdown headings inside strings, and no `.md` links in rendered structured prose (lesson/question copy that ReferencePage renders directly — such a link would be dead there). The full-notes archive is Markdown and may link `.md` notes; the reader resolves relative `.md` links to `/notes/<target>`. Only inline `**bold**`, `*italic*`, `code` in structured prose.
6. **Questions must be answerable aloud.** Model answers should be first-person, concrete, and 90–170 words for authored questions (richer for extracted bank answers).
7. **Checks must test reasoning.** Wrong options should be plausible confusions, not obvious throwaways. Vary the position of the correct answer.
8. **Accessibility.** Do not rely on color or "above/below" to make a point. Write descriptive titles and alt-free explanatory captions.
9. **Stable ids.** Lesson ids come from `src/content/tracks.json`. Authored question ids use the lesson id, e.g. `q-<lessonId>-1` / `q-<lessonId>-2`. Validation rejects duplicates, unknown topic/track references, missing or unknown bank `sourceTopicId`s, studio-backed topics with no backing content, catalog topics whose archive note is missing, orphan notes, and invalid or contradictory RP-02 taxonomy/family metadata.

## Reference library — the hybrid shelf

`src/data/topics.ts` catalogs all 125 topics with their archive note `path`; `src/studio/content.ts` classifies each topic as studio-backed or archive-only; `src/studio/reference.ts` resolves each studio-backed topic against lessons and bank questions; `src/studio/ReferencePage.tsx` renders the structured reading view; `src/studio/ArchivePage.tsx` renders the full notes for any topic from its markdown source.

### Two layers: studio-backed vs archive-only

| | Studio-backed (21) | Archive-only (104) |
| --- | --- | --- |
| Composition | 19 lesson-backed topics (covering all 20 lessons; `arrays` carries two, `ai-data-centric` carries the new data-centric lesson) + 2 AI bank-backed topics (`ai-interview-questions` 62 qs, `ai-production-questions` 28 qs) | Every catalog topic that is not one of the 21 pinned studio ids — Basics (3), Career (1), and the archive-only topics in DSA (7), LLD (4), Frontend (7), HLD (38) and AI (44) |
| `isStudioTopic(id)` | `true` (has lessons or bank questions) | `false` (no lessons, no bank questions) |
| `#/reference/:id` | Structured reference (`ReferencePage`) | Full-notes archive (`ArchivePage`) |
| `#/notes/:id` | Full-notes archive (`ArchivePage`) — the original note | Full-notes archive (`ArchivePage`) |
| Library actions | Lesson-backed: **Study lesson** + **Reference** + **Full notes**; bank-backed: **Reference** + **Full notes** | **Read full notes** |
| Library badge | `N studio lessons` (or `N bank questions`) + `Full notes` | `Original notes` |

`STUDIO_TOPIC_IDS` (21) and `ARCHIVE_TOPIC_IDS` (104) are exported from `src/studio/content.ts`; the validator pins the exact 21 studio ids so the split cannot drift.

### Topic resolution

- **Structured reference — lesson-backed (19).** A lesson names its topic with `topicId`; the structured entry renders every lesson that points at it, in catalog order. `arrays` renders both `two-pointers` and `sliding-window`; every other lesson-backed topic renders one lesson.
- **Structured reference — bank-backed (2).** Every bank question names its topic with a required `sourceTopicId`; the structured entry groups those questions by `section`, in source order. `ai-interview-questions` renders all 62 questions and `ai-production-questions` renders all 28. Both are AI topics in the `Interview Practice` section.
- **Mixing is supported by the model** (bank-linked topics must be AI), but the validator requires every catalog topic to be exactly one of lesson-backed, bank-backed or archive-only. In the current catalog the sets are disjoint: the 19 lesson topics have no bank questions, the 2 bank topics have no lessons, and no archive-only topic has either.
- **Full notes — every topic (125).** Every catalog topic has a `path` to its markdown note: `content/*.md` (122), `graphs/graph-notes.md` (1), or `scripts/sources/ai-*.md` (2). `fetchTopicContent(topic)` lazy-loads the markdown as a raw string through `import.meta.glob` over those three roots (`assetsInclude: ['**/*.md']` in `vite.config.ts`) and falls back to `fetch(topic.path)` if a note is not in the bundle. `docs/` markdown is outside the glob and is never bundled. `ArchivePage` renders the note with `MarkdownViewer`.
- **`.md` cross-links inside full notes.** Relative `.md` links (e.g. `[RAG](ai-rag.md)`, `[guide](ai-staff-llm-inference.md)`) are intercepted by `MarkdownViewer` (it matches links whose href ends in `.md` and is not an absolute URL) and resolved by `findTopicByMarkdownPath(path)` — basename lookup against each catalog topic's `path`, stripping `#`/`?` — then routed to `paths.notes(id)`, so an internal link stays in the full-notes layer even when the target is studio-backed. External URLs (including GitHub `.md` URLs) are left to the browser. In-page `#` anchors scroll within the note. There are **no `.md#fragment` links** among the archive notes; because the interceptor requires the href to end in `.md`, keep to the plain `[label](note.md)` form (or extend the interceptor) if you ever need a fragment. The validator's `.md`-link rejection applies only to structured prose rendered by ReferencePage, never to archive markdown. Across the archive, `npm run validate:hld` checks every catalog note's internal `.md` link targets and same-file `#` anchors against the catalog (basename resolution); a note link to an unmapped basename would simply be left to the browser. The one intentional cleanup in `scripts/sources/ai-interview-questions.md` removed a single internal link (`ai-staff-llm-inference.md`).
- **Archive-only topics are full-notes only.** They have no lessons or bank questions, so they are not resolved by `reference.ts`; the archive page states that honestly and points to the structured shelf and guided tracks. Unknown ids are not resolved by either reader's data lookup.

### Routing and page selection

`src/studio/router.ts` parses the hash; `StudioApp.tsx` picks the page.

| Hash | Route | Renders |
| --- | --- | --- |
| `#/library` | `library` | Library: 125 topics across 7 disciplines, search + filters |
| `#/reference/:id` | `reference` | `isStudioTopic(id) ? <ReferencePage/> : <ArchivePage/>` — structured reference for the 21 studio-backed topics; full notes for the 104 archive-only topics; unknown id → `ArchivePage` not-found |
| `#/notes/:id` | `notes` | `<ArchivePage/>` — full notes for any of the 125 topics (including studio-backed); unknown id → `ArchivePage` not-found |
| `#/notes` or `#/notes/` | `library` | Bare path falls back to the Library |
| `#/reference` or `#/reference/` | `library` | Bare path falls back to the Library |
| `#:id` (legacy raw hash) | `reference` | Any of the 125 catalog ids → the canonical reference behaviour (`studio-backed` → structured, `archive-only` → full notes). Unknown raw hash → `today`, hash left in place |
| `#/interview/session` with no in-memory round | — | Falls back to the mock setup |

`paths.reference(topicId)`, `paths.notes(topicId)` and the rest of `paths` live in `router.ts`. `StudioApp` sets the document title (`Reference` / `Full notes`), and `Shell` marks **Library** active for `library`, `reference` and `notes` (the mobile bottom nav includes a Library tab) with the route context titled to the topic.

### What the readers render

**Structured ReferencePage (21 studio-backed topics).** The page opens with the topic header (eyebrow `Reference · {category}[ · {section}]`, topic title, honest counts built from N lessons and/or N bank questions, badge), a **"Read the original full notes"** button (`#/notes/:id`) in the header and a matching link in the footer, and a guided-lesson strip and/or question-bank strip (with Answer-lab and Practice links). For each lesson: the mental model, every section (body, bullets, callout, visual block), the interview lens, retrieval checks (correct option marked with text and styling, plus the explanation), recall cards and authored interview questions with model answers. Linked bank questions render grouped by section with the prompt, the source title when it differs from the prompt, tags, difficulty/minutes pills plus the RP-02 rubric-level and format pills (level for every question; format when present — all bank questions, plus authored questions that opt in, e.g. `q-data-centric-ai-2`), model answer, deeper notes, follow-up twists and red flags (where present). The Answer lab and mock room add a format badge for non-`explain` prompts with a format. Entries link back to the guided lesson, the answer lab or practice; the footer lists every reference topic and guided track plus the full-notes link. An "On this page" TOC is generated from the resolved entries, sits in a sticky aside above 1240px, and collapses into an expandable control at 1240px and below; in-page jumps scroll to the anchor (`scrollIntoView`) instead of changing the hash route.

**ArchivePage / full-notes reader (all 125 at `/notes/:id`; 104 archive-only at `/reference/:id`).**

- A light day/night studio shell: back link to the Library; eyebrow `Full notes · {category}[ · {section}]`; the topic `h1` and a descriptive sub line; badge when present.
- A **studio strip**: lesson-backed topics show "Prefer the guided version?" with links to each guided lesson and to the structured reference; bank-backed topics show the question count with **Open structured reference**, **Rehearse in the Answer lab** and **Open Practice**; archive-only topics show the honest "No structured studio reference for this topic yet — the original full notes are below" note with links to the structured shelf and guided tracks.
- The restored **dark reading slab** `.reader-archive[data-theme="midnight"]`: toolbar (pill "Full notes", topic title, "Long read · original notes", and a **Structured reference** link when studio-backed); loading, error (with a **Try again** retry) and empty states; then `MarkdownViewer`, which renders the full markdown with Markdown/Mermaid/KaTeX/highlight.js. The slab stays dark in both modes: the `midnight` token block in `src/index.css` mirrors the studio night tokens, while `html[data-mode='day'] .reader-archive` in `archive-reader.css` maps it to the studio's pine/cream dark-panel palette (lightened orange `#ff9b75` for AA on pine). Mermaid nodes/labels across flowchart, state, sequence, class, gantt and xy-chart diagrams, hljs base ink, checkboxes and the feed/copy accents consume those tokens, and the day/night Mermaid config re-renders on a theme toggle:
  - **Mermaid** diagrams (`pre code.language-mermaid`) become `.mermaid-wrapper` figures with an inline toolbar (zoom in/out, reset, expand) and an enhanced `DiagramLightbox` viewer (zoom, fit, actual size);
  - **KaTeX** renders real `$…$` inline and `$$…$$` display math on notes that use it (the HLD design notes, HLD fundamentals and `frontend-newsfeed`). The legacy inline tokenizer could previously misread **currency pairs** as math; `MarkdownViewer` now requires the closing `$` not to be followed directly by a word character (`(?!\w)`), which rejects those currency pairs while keeping real math intact. The HLD design notes use USD rather than `$` for currency; the LLD notes additionally avoid paired `$` in prose and tables entirely, and `npm run validate:lld` guards that;
  - **highlight.js** highlights all other code blocks, with a local GitHub-dark theme and **copy** buttons; consecutive language-labelled code blocks (`**Python**`, `**C++**`, `**TypeScript**`, …) are grouped into **code tabs**;
  - GFM **task-list checkboxes** are interactive and persisted per topic under `topic-checklist:<topicId>`;
  - Markdown tables render inside the slab; `.md` cross-links navigate via `findTopicByMarkdownPath`; in-page `#` anchors scroll within the note;
  - `NewsFeedInteractive` replaces the article for the three feed topics (`newsfeed`, `hld-design-news-feed`, `hld-design-instagram`) when the **Interactive Feed & Image Uploader** view is active (the default); the **System Design Notes & Calculations** toggle shows the markdown article. Other topics have no toggle.
- An "On this page" TOC built from the headings `MarkdownViewer` extracts (`h2` entries, falling back to `h3`; the markdown "Table of contents" heading is excluded) with an active scroll-spy state. It is sticky beside the slab on desktop and hidden below 1200px (legacy responsive behaviour). `TableOfContents.tsx` is restored alongside the legacy components; the archive page builds this sticky TOC from the extracted headings.
- Footer links back to all reference topics, the structured reference (when studio-backed), and guided tracks. Changing topic scrolls to the top.

### Library, search and shell

- **Library display.** The Library groups all 125 topics by the seven categories in `CATEGORY_ORDER` — Basics (3), DSA (10), LLD (7), Frontend (10), HLD (42), AI (52), Career (1) — with search and discipline filters (counts on each filter). HLD's two sections render as subsection headings (`Fundamentals & Building Blocks` 13, `Real-World Interview Questions` 29); AI's eight sections render as subsection headings (`Start Here` 2, `Foundations: Math, Data & Classical ML` 4, `Model Foundations` 4, `LLM Apps & Agents` 6, `Quality & Production` 5, `Learning: AI Inference Infra` 15, `Interview Practice` 4, `Specialist Tracks` 12); a single-section category flattens its lone heading, and a category without section order renders flat. Search matches title, category, section, id, associated lesson titles and bank label. Result rows show the category blurb, section and a source label (`Also in <track>`, `<category> question bank`, `Original deep-dive note`), the topic badge plus a `N studio lessons` / `N bank questions` / `Original notes` badge (and a `Full notes` badge for studio-backed rows), and the actions listed above. Studio-backed titles go to `#/reference/:id`; archive-only titles go to `#/notes/:id`.
- **SearchPalette.** Quick actions (Today, Recall, Mock room, Reference library — "All 125 topics — structured references + original full notes") plus grouped results: Lessons, Tracks, **Reference** (studio-backed topics, `#/reference/:id`, subtitle `… · structured reference`), **Full notes** (archive-only topics, `#/notes/:id`, subtitle `… · original deep dive`) and Interview questions. The palette caps each group for display; every topic remains searchable by title, category, section, id, lesson titles and bank label.
- **Shell.** Rail/topbar context for `reference` and `notes` shows section `Library` and the topic title (falling back to `Reference` / `Full notes`); Library is active on `library`, `reference` and `notes`; page titles are set in `StudioApp` (`library: 'Reference library'`, `reference: 'Reference'`, `notes: 'Full notes'`).

### Build, assets and screenshots

- **Markdown bundling:** `vite.config.ts` sets `assetsInclude: ['**/*.md']` and separates `vendor-mermaid`, `vendor-highlight`, `vendor-react` and `vendor-lucide` chunks; `fetchTopicContent`'s glob over `content/**`, `graphs/**` and `scripts/sources/*.md` makes each of the 125 notes a lazy raw chunk. The current build has **207 assets** (146 JS): 125 markdown chunks, 4 vendor chunks, `index` JS/CSS, 16 Mermaid dynamic/runtime chunks, KaTeX fonts and the local highlight CSS; entry JS `index-CSny8YbO.js` is **1,487.26 kB (443.02 kB gzip)**, entry CSS `index-GdJoSpFn.css` is **415.08 kB (71.69 kB gzip)**, and `vendor-lucide` is 25.00 kB (9.13 kB gzip). A clean build regenerates the 207-asset set and the current entry JS/CSS/`dist/index.html`. `dist/index.html` carries the updated meta descriptions; the highlight.js theme is local (no highlight CDN). (The Round-2 QA builds used `index-DtIMqnnY.js` / `index-BSGvsIP_.css` before the palette pass; the pre-LLD-refinement entry JS was `index-CSz30CDl.js`; the pre-AI-expansion entry assets were `index-DExZL5oG.js` / `index-q8m7_bZK.css`; the pre-RP-04 entry JS was `index-lvBqOP3V.js` / `index-GdJoSpFn.css`, the earlier RP-04 entry JS was `index-B7tPEzoO.js`, the RP-04 snapshot was `index-pHeNiK-s.js`, an intermediate build was `index-_QAKFxxe.js`, and the previous snapshot was `index-3-LFHe53.js` / `index-GdJoSpFn.css` (after the role/level/prerequisites headers in `content/ai-data-centric.md` and `content/ai-responsible-ai.md`), and the previous entry assets were `index-JYjpO1oB.js` / `index-GdJoSpFn.css` (build re-run after the final consistency edits to `content/ai-inference-optimization.md`, `content/ai-inference-distributed.md` and `content/ai-inference-kv-cache.md`, on 24 December 2026).)
- **CSS determinism:** `src/index.css` is the full legacy reader sheet restored from HEAD (markdown typography, Mermaid, KaTeX) with the `midnight` token block re-pointed to the studio night palette and the global scrollbar/task-checkbox details mapped back to studio tokens **plus** a Tailwind source-scope at the top — `@import "tailwindcss" source(none); @source "./"; @source "../index.html";` — and `.qa-tools/` is in `.gitignore` and removed before hand-off. Tailwind therefore scans only app sources and `index.html`; docs/QA/report prose can never inject utilities, and the CSS no longer depends on what scratch or report files are in the worktree. (The earlier QA build's 404.1 kB CSS included 20 dead docs-derived utilities; the final clean build drops the dead utility selectors — 0 app selectors missing — and served CSS/JS match an independent build byte-for-byte. Note: the content-audit parity table predates this post-QA source-scope edit, the later midnight-palette pass and the LLD content refinement; the original notes were preserved while the HLD real-world design notes were expanded and the HLD pass added 17 new design notes; all 35 runnable code files remain byte-identical to HEAD. The LLD notes were editorially rebuilt (see the LLD section below). Among the five legacy reader components `MarkdownViewer.tsx` (day/night Mermaid mode, extended diagram variables, and the currency guard on inline math), `NewsFeedInteractive.tsx` (tokenized accent classes) and `themes.ts` (day/night Mermaid entries, extended diagram palettes and `midnight` metadata) changed for the palette pass, while `TableOfContents.tsx` and `DiagramLightbox.tsx` remain unchanged.)
- **Screenshots:** `docs/screenshots/` has **38 PNGs** — 16 refreshed/added in Round 2 (13 refreshed for the hybrid copy + 3 new full-notes captures: `desktop-day-full-notes.png`, `desktop-night-full-notes.png`, `mobile-day-full-notes.png`), plus 22 unchanged studio captures. The three full-notes captures were refreshed again after the midnight-palette pass to show the studio-matched slab. Reports: [reference-library-hybrid-qa.md](reference-library-hybrid-qa.md), [reference-library-hybrid-visual-qa.md](reference-library-hybrid-visual-qa.md), [reference-library-hybrid-content-audit.md](reference-library-hybrid-content-audit.md).

### Reading precedence and fallbacks

The structured reader is a deterministic view of the JSON, not a second copy of it. A few fields resolve through documented fallbacks:

- **Difficulty pill:** `difficultyLabel` → `difficulty` → `Core`. 24 bank questions carry a label (e.g. `Core/Senior`, `Senior/Staff`); the base `difficulty` enum is the fallback and the value filters and mock selection use. The RP-02 **rubric-level pill** uses `level` (bank or authored when provided) or the derived `questionRubricLevel` (authored); the **format pill** shows the mapped `format` label when present (all bank questions; authored questions that opt in, e.g. `q-data-centric-ai-2`); both are derived/emitted, not hand-authored.
- **Minutes pill:** `minutesLabel` → `"<minutes> min"` (or `"<minutes> min answer"` on the interview lens) → hidden / `"Timed answer"`. All 90 bank questions carry a label (e.g. `5–7 min`, `35–40 min`); authored questions use numeric `minutes`.
- **Bank group heading:** `section` → `source` → `collection` → `"Interview bank"`. `collection` is runtime-derived by `src/studio/content.ts` (`section || source || 'Interview bank'`), not a raw JSON field. Every bank question currently has a `section`, so `source`/`collection` never display; `source` is still `.md`-guarded because it can become a heading.
- **Bank question title:** shown only when it differs from the prompt. Nine bank entries reuse the prompt as their heading (the behavioral prompts Q42–Q45 and Q51–Q55), so the title is skipped there rather than printing the same sentence twice.
- **Omitted in Reference, shown elsewhere:** bank `relatedReading` (274 markdown-link entries pointing at 28 archive files — all present and catalogued, including the 11 targets added by the AI reference expansion) is never rendered; `source` is provenance plus a heading fallback (currently never displayed, since every bank question has a `section`); authored `hints` are the "Need a nudge?" reveal in the Answer lab and mock room only; authored `source: "curated"` is provenance. `followUps` and `redFlags` render where present — the seven design prompts (Prompt 1–Prompt 7) have neither; the production Track 6 staff scenarios have both. `sourceTopicId` is resolution metadata, not display.

### What the validator enforces

`scripts/validate-content.mjs` gates both the content layers and the hybrid reference shelf. Alongside the track, lesson, card, question, visual and check checks, it enforces:

- **Catalog shape:** 125 topics parsed from a flat `TOPIC_META` array of `{ id, title, category, section?, path, badge? }` object literals (no nested braces; comments/string contents masked for static guards, so a title containing text like `path:` or `TOPIC_META.push` is harmless); the allow-list also accepts an optional `description` (`Topic.description` in `src/types.ts` and the local `TopicMeta` interface both declare it; currently unused in the catalog); duplicate ids rejected; every category is one of `Basics`, `DSA`, `LLD`, `Frontend`, `HLD`, `AI`, `Career`; `CATEGORY_ORDER` is exactly that seven-category order; `CATEGORY_SECTION_ORDER` configures exactly HLD (`Fundamentals & Building Blocks`, `Real-World Interview Questions`) and AI (the eight sections above), with the section order pinned and the per-section membership totals pinned by the curriculum gate;
- **Section rules:** every `HLD` and `AI` topic carries a `section` listed in `CATEGORY_SECTION_ORDER`; a stray `section` on any other category is rejected;
- **Archive note path:** every topic's `path` is a non-empty markdown path under `content/`, `graphs/` or `scripts/sources/` (no `..`) and the file must exist on disk; the two bank topics must point at `scripts/sources/ai-interview-questions.md` and `scripts/sources/ai-production-interview-questions.md`; graph notes must be `graphs/graph-notes.md`; `scripts/sources/` may hold only the two bank notes;
- **Archive inventory and orphan checks:** 125 distinct catalog note paths = 122 under `content/` + 1 graph note + 2 bank sources; the markdown discovered under those roots is exactly 125 notes (122 content + 1 graph + 2 bank sources), and every discovered note must be mapped by a catalog topic (orphans rejected);
- **Studio/archive split:** every catalog topic is **exactly one** of lesson-backed (>0 lessons), bank-backed (>0 bank questions) or archive-only (neither); bank-backed topics must be `AI` and must not also have lessons; the exact 21 studio ids are pinned (`EXPECTED_STUDIO_TOPIC_IDS`) and the split is checked in both directions — a pinned studio id losing its backing, or a topic gaining backing without being in the pinned set, fails as split drift; lesson-backed topic categories match their track's `shortTitle` (`DSA`, `LLD`, `HLD`, `AI`, `Frontend`);
- **Backing:** every lesson's `topicId` exists in the catalog; every bank question's required `sourceTopicId` exists in the catalog; every catalog topic is readable from its archive note and classified; never both lesson- and bank-backed;
- **Counts pinned:** 125 reference topics, 21 studio-backed (19 lesson-backed + 2 bank-backed), 104 archive-backed; 122 content notes, 1 graph note, 2 bank notes; 62 questions on `ai-interview-questions` (55 Q&A + 7 design prompts) and 28 on `ai-production-questions` (25 constrained scenarios + 3 Track 6 staff scenarios); 20 lessons (in track files and mapped in `tracks.json`), 40 authored questions, 90 bank questions, 117 recall cards and 130 unique question ids across authored + extracted content;
- **RP-02 taxonomy and families:** bank questions must carry `domain` (10-id allow-list), `format` (9-id allow-list), `level` (`L1`–`L4`), and non-empty unique `roles` (7-id allow-list); a present `level` must match the shared rubric derivation from the source label + format (Core = L1, Core/Senior = L2, Senior = L2/L3, Senior/Staff = L3/L4, Staff = L4). Authored questions may add the same optional fields, keeping existing tracks valid when absent. `familyId` is kebab-case; `variantOf` requires `familyId`, must name an existing question, must point at that family's canonical question (no chains), and every family has exactly one canonical. Both fields are allow-listed for authored and bank questions, and the extractor + validator enforce the same invariants.
- **Counts pinned and remaining gaps (F-7, largely closed):** `scripts/validate-curriculum.mjs` pins the per-category counts (3/10/7/10/42/52/1) and the HLD/AI section counts (HLD 13/29; AI 2/4/4/6/5/15/4/12) that `validate:content` leaves to QA, and `npm run validate:hld` checks archive `.md` link targets and same-file `#` anchors across all 125 catalog notes (the five refined LLD notes additionally carry `npm run validate:lld`'s contracts). Still not statically enforced by any gate: note-basename uniqueness (0 collisions today, but `findTopicByMarkdownPath` resolves by basename), the `fetchTopicContent` glob roots (`content/**`, `graphs/**`, `scripts/sources/*.md`) and `assetsInclude` (currently correct), and `relatedReading` provenance targets (274/274 map to 28 existing note files);
- **Catalog export parity:** `TOPICS` is the validated `TOPIC_META` array verbatim via exactly one `export const TOPICS: Topic[] = TOPIC_META;`; trimming, filtering, slicing or re-deriving fails, and a static write guard rejects array mutators, assignments (including `TOPIC_META.length = 0`), `Object.assign` / `defineProperty`, `Reflect` writes, `delete` and `++`/`--` on `TOPIC_META` / `TOPICS`;
- **Keys allow-listed:** topics, lessons, sections, visuals (and their sub-objects), callouts, lenses, checks, cards, authored questions and bank questions each accept only their documented keys — a typo like `promse` or `relatdReading` fails instead of silently dropping content. The topic allow-list includes `path` (and the optional `description` on `Topic`); authored and bank questions allow the optional RP-02 `domain`, `format`, `level`, `roles`, `familyId` and `variantOf`; bank questions additionally allow `sourceTopicId`, `section` and `relatedReading`; runtime-only fields (`origin`, `collection`, `trackId`, `lessonId`, …) are not allowed in JSON;
- **Bank render-field shapes:** `title`, `section`, `source`, `minutesLabel` and `difficultyLabel` must be non-empty strings when present; `minutes` a finite number; `difficulty` one of `Core` / `Senior` / `Staff`; `relatedReading` an array of strings;
- **`.md` links rejected only in structured prose:** lesson copy (title, kicker, promise, mental model, sections, callouts, lens, checks, cards), authored question fields, visual prose, bank `prompt` / `title` / `answer` / `deeper` / `followUps` / `redFlags`, and the bank `section` / `source` strings that become headings. `relatedReading` is metadata and exempt (it is still type-checked and not rendered). The archive markdown is exempt as a whole — it is markdown and its `.md` links are handled by `MarkdownViewer` + `findTopicByMarkdownPath`;
- **Existing invariants:** one shared id space for the authored + extracted questions (no duplicates across the two), valid track/module/lesson references, exactly 3–5 sections, 2 checks, 2 authored questions and 3–6 cards per lesson, valid visual/lens/check/card shapes, and the taxonomy/family invariants above.

**Validator coupling.** The validator parses `src/data/topics.ts` statically, so a few spellings are part of the contract: keep `TOPIC_META` a flat `[...]` array of flat object literals (no nested braces, and no `}` inside topic strings), keep `CATEGORY_ORDER` exactly `['Basics', 'DSA', 'LLD', 'Frontend', 'HLD', 'AI', 'Career']`, keep the HLD/AI section names in `CATEGORY_SECTION_ORDER`, keep the export spelled `export const TOPICS: Topic[] = TOPIC_META;` exactly once with no later writes, and keep `CATEGORY_ORDER` / `CATEGORY_SECTION_ORDER` exported. Content counts are pinned by the `EXPECTED_*` constants at the top of the script; intentional growth means bumping the relevant pins — see [Adding content later](#adding-content-later).

The summary lines report the archive and reference counts alongside the other counts:

```
Full-notes archive: 125 notes (122 content + 1 graph + 2 bank sources)
Reference topics: 125 (21 studio-backed: 19 lesson-backed + 2 bank-backed; 104 archive-backed)
```

### LLD machine-coding notes

The five LLD notes — `lld-problems`, `lld-parking-lot`, `lld-rate-limiter`, `lld-splitwise` and `lld-elevator-system` — were rebuilt in a readability pass. The five LLD notes were the only archive notes changed during that earlier restore, and they retain their own editorial validator. The HLD real-world design notes were subsequently standardized and expanded in a separate pass (see below).

- **Article shape (four worked problems):** eleven `##` sections in order — Clarifying Questions → Final Requirements → Core Entities and Relationships → Class Design → Implementation → Walkthrough → Correctness and Concurrency → Extensibility → What's Expected at Each Level → Follow-up Questions and Pushback → Appendix: Full Runnable Source. Implementation shows focused Python/C++ excerpt pairs (Python first, one pair per mechanism); the complete `lld/*.py` and `lld/*.cpp` files are reproduced exactly in the appendix. `## Class Design` carries one Mermaid `classDiagram`.
- **Hub:** `content/lld-problems.md` carries the round script and habits, a Worked Problems index, four uniform rapid-fire sketches, the eight interview questions, a Markdown cheat sheet (tables/lists, no wide ASCII block), and a closing "Where to Go Next"; every `##` is listed in its manual TOC.
- **Reader contracts:** `**Python**` / `**C++**` labels must be standalone paragraphs immediately before their `python` / `cpp` fences; consecutive label+block pairs become code tabs, so different pairs are separated by prose or a heading. There are no paired `$` signs in prose or tables, no emoji, no raw HTML, no hard-wrapped paragraphs (the reader turns single newlines into `<br>`), no external links, and no relative `lld/*` source links — the files are named as inline code and reproduced in the appendix. `.md` links resolve to catalog notes; in-page `#` anchors resolve to generated heading ids.
- **Validation:** `npm run validate:lld` (`scripts/validate-lld-notes.mjs`) enforces the h2 order, hub TOC coverage, anchors and catalog links, standalone labels and Python→C++ pairing, no full self-test/main listing or >60-line code block before the appendix, exactly one Mermaid `classDiagram` per worked problem, no paired `$` / emoji / raw HTML / hard-wrapped paragraphs, and exact appendix round-trip to the runnable files. Run it alongside `npm run validate:content` after editing an LLD note.
- **Editorial standard and record:** [lld-content-brief.md](lld-content-brief.md) sets the rules; [lld-content-refinement.md](lld-content-refinement.md) records the scope, before/after evidence and checks. The runnable files in `lld/` are unchanged.

### HLD real-world design expansion

The **HLD → Real-World Interview Questions** section was expanded in a documented content pass:

- the master interview approach and the case-study overview were rewritten;
- the 10 existing design notes were standardized around the 16-section structure in [hld-design-note-standard.md](hld-design-note-standard.md): problem/scope, requirements, capacity, API, data model, architecture, deep dives, distributed systems, failures, security, observability, cost, scalability, traceability and interview follow-ups; and
- **17 new archive-only design notes** were added: the eight P0 notes (Notification, Payment & Ledger, Search Engine, Cloud Storage, Job Scheduler, Observability, Distributed Cache, Ad Click Aggregation) and nine P1 notes (Ticket Booking, Proximity Search, Key-Value Store, Leaderboard, Live Streaming, Collaborative Editing, Recommendation, Identity & SSO, Multi-Region & DR), all on the same template.

After the HLD pass, the catalog held **108 topics**: HLD has **42** (13 Fundamentals & Building Blocks + 29 Real-World Interview Questions, where 29 = 27 design notes + the framework + this overview). The current **122 `content/*.md` notes** are the 88 restored content notes plus the 17 HLD design notes from that pass and the 17 AI notes from the reference expansion below. `npm run validate:hld` (`scripts/validate-hld-notes.mjs`) enforces the editorial contract across the 27 design notes, framework and overview (section order, required tables, balanced fences, traceability/follow-up sections and resolved internal links). The review and requirements gap analysis that drove the pass are in [hld-content-review.md](hld-content-review.md); the design-note editorial contract is [hld-design-note-standard.md](hld-design-note-standard.md).

### AI reference expansion

The AI reference library was expanded and restructured in a documented pass ([review](ai-reference-content-review.md), [working plan](ai-reference-implementation-plan.md)):

- **17 new archive-only AI notes** were added (one, `ai-data-centric`, was later re-backed to studio by RP-04; see below): four foundations notes (`ai-math-foundations`, `ai-experimentation-causal-inference`, `ai-data-centric`, `ai-ml-system-design`), one quality/governance note (`ai-responsible-ai`), and twelve specialist notes (`ai-ranking-recommenders`, `ai-multimodal-document-voice`, `ai-reasoning-post-training`, `ai-pretraining-distributed-training`, `ai-product-human-oversight`, `ai-ssm-hybrid-architectures`, `ai-multimodal-realtime-serving`, `ai-constrained-structured-decoding`, `ai-multi-lora-serving`, `ai-sla-error-budgets`, `ai-unknown-output-scheduling`, `ai-quality-cascades`). The shelf has two new AI sections, **Foundations: Math, Data & Classical ML** and **Specialist Tracks**.
- **Catalog and archive counts:** 125 topics in total — AI has **52** across eight sections (`Start Here` 2, `Foundations: Math, Data & Classical ML` 4, `Model Foundations` 4, `LLM Apps & Agents` 6, `Quality & Production` 5, `Learning: AI Inference Infra` 15, `Interview Practice` 4, `Specialist Tracks` 12). Studio backing is now **21** (19 lesson-backed + 2 bank-backed); **104** topics are archive-only. The archive is **122 `content/*.md` notes** + 1 graph note + 2 bank sources = **125 notes**.
- **Curriculum and roadmap:** the map now has **125 entries / 29 stages**; the AI track has nine stages (`ai-start`, `ai-math-data`, `ai-foundations`, `ai-eval-primer`, `ai-apps`, `ai-quality`, `ai-inference`, `ai-interview`, `ai-specialists`). The evaluation and safety primer (`ai-eval-primer`: `ai-evaluation`, `ai-safety`) sits before prompting/RAG/agent autonomy, while responsible AI, MLOps and staff inference remain in `ai-quality` after the application stage. [AI Interview Preparation](../content/ai-interview-prep.md) carries the role diagnostic, the core sequence, recurring evaluation/safety/coding threads by project stage, and role routes for AI/LLM Engineer, ML Engineer, Applied Scientist, Full-stack + AI, and Inference/Platform; MCP, LangChain/LangGraph and inference are role-specific detours rather than universal prerequisites. `prereqs`/`related` connect the new foundations and specialists to the existing ML, evaluation, MLOps, system-design and inference notes.
- **Question bank (RP-02):** the two banks now hold **62 + 28 = 90** questions; with the **40** lesson-authored questions there are **130** unique question ids across authored + extracted content; each extracted question carries the shared domain × format × level × roles metadata plus optional family/variant fields documented in [ai-question-taxonomy.md](ai-question-taxonomy.md). The question counts, taxonomy and extraction contracts are owned by that task; the catalog/curriculum pins preserve them.
- **Guided lesson, study plan and labs (RP-04):** the new foundation lesson `data-centric-ai` (*Data before models: labels, feedback, and leakage*, topic `ai-data-centric`, module `ai-data-foundations`) is the first AI track module; it ships 2 checks, 6 recall cards and 2 authored prompts (`q-data-centric-ai-1`, `q-data-centric-ai-2`, with taxonomy metadata), and its topic moved from archive to studio (`backed: "studio"`, `practice: {target: "lesson", priority: "done", source: "studio"}`). The archive note [ai-data-centric.md](../content/ai-data-centric.md) remains the deep dive (RP-04 did not rewrite it; a role/level/prerequisites header was added in the final docs/status pass). [Study Plan & Projects](../content/ai-study-plan.md) adds a role diagnostic and substitutions, per-week question/lab mappings, a classical ML project option, behavioral evidence from week 1, and coding/debugging plus optional inference scorecard rows; [labs/README.md](../labs/README.md) indexes the 15 deterministic labs under `labs/ai/` with exact commands and expected results. Pins after RP-04: 125 topics / 21 studio (19 lesson + 2 bank) / 104 archive; 20 lessons, 40 authored questions, 117 recall cards, 130 unique question ids; bank counts unchanged at 62 + 28 = 90; AI section counts unchanged at 2/4/4/6/5/15/4/12.

## Fixed lesson map (source of truth: `src/content/tracks.json`)

| Track | Lesson id | Reference topic id |
| --- | --- | --- |
| DSA | `two-pointers` | `arrays` |
| DSA | `sliding-window` | `arrays` |
| DSA | `binary-search-boundaries` | `binary-search` |
| DSA | `dp-recipes` | `dynamic-programming` |
| LLD | `solid-in-interviews` | `solid-principles` |
| LLD | `patterns-that-earn-their-place` | `oop` |
| LLD | `rate-limiter` | `lld-rate-limiter` |
| HLD | `system-design-script` | `hld-process` |
| HLD | `caching` | `hld-caching` |
| HLD | `consistency-cap` | `hld-cap` |
| HLD | `messaging-async` | `hld-messaging` |
| AI | `data-centric-ai` | `ai-data-centric` |
| AI | `rag-in-production` | `ai-rag` |
| AI | `eval-loop` | `ai-evaluation` |
| AI | `agents-vs-workflows` | `ai-agents-workflows` |
| AI | `life-of-an-llm-call` | `ai-inference-life-of-a-call` |
| AI | `kv-cache` | `ai-inference-kv-cache` |
| Frontend | `autocomplete` | `autocomplete` |
| Frontend | `newsfeed` | `newsfeed` |
| Frontend | `collaborative-editing` | `google-docs` |

`arrays` is the one lesson-backed topic with two lessons (`two-pointers`, `sliding-window`); every other lesson-backed topic has one. The 19 distinct topic ids in the right-hand column are exactly the lesson-backed catalog topics.

Bank-backed reference topics (no lessons):

| Reference topic id | Category | Section | Backing | Full-notes path |
| --- | --- | --- | --- | --- |
| `ai-interview-questions` | AI | Interview Practice | 62 extracted bank questions (55 Q&A + 7 design prompts; includes 5 behavioral-leadership prompts Q51–Q55) | `scripts/sources/ai-interview-questions.md` |
| `ai-production-questions` | AI | Interview Practice | 28 extracted production-scenario questions (25 Track 1–5 + 3 Track 6 staff scenarios) | `scripts/sources/ai-production-interview-questions.md` |

Reference topics by discipline (studio-backed vs archive-only):

| Discipline | Topics | Lesson-backed | Bank-backed | Archive-only |
| --- | --- | --- | --- | --- |
| Basics | 3 | — | — | `python`, `cpp`, `uml` |
| DSA | 10 | `arrays`, `binary-search`, `dynamic-programming` | — | `graphs`, `linkedlists`, `stacks-queues`, `heaps`, `backtracking`, `trees`, `tries` |
| LLD | 7 | `solid-principles`, `oop`, `lld-rate-limiter` | — | `lld-problems`, `lld-parking-lot`, `lld-splitwise`, `lld-elevator-system` |
| Frontend | 10 | `autocomplete`, `newsfeed`, `google-docs` | — | `design-system`, `solid-vue3`, `pinterest`, `rich-text-editor`, `design-tool`, `video-streaming`, `radio-framework` |
| HLD | 42 | `hld-process`, `hld-caching`, `hld-cap`, `hld-messaging` | — | the other 38 (9 Fundamentals + 29 Real-World; the full section totals are 13 Fundamentals + 29 Real-World) |
| AI | 52 | `ai-data-centric`, `ai-rag`, `ai-evaluation`, `ai-agents-workflows`, `ai-inference-life-of-a-call`, `ai-inference-kv-cache` | `ai-interview-questions`, `ai-production-questions` | the other 44 |
| Career | 1 | — | — | `principal-fullstack` |
| **Total** | **125** | **19** | **2** | **104** |

Track files: `src/content/tracks/dsa.json`, `lld.json`, `hld.json`, `ai.json`, `frontend.json`. Each contains only that track's lessons.

Archive note roots: `content/*.md` (122), `graphs/graph-notes.md` (1), `scripts/sources/ai-interview-questions.md` and `scripts/sources/ai-production-interview-questions.md` (2). Runnable code: `graphs/` has 3 implementations; the nine sample folders (`backtracking/`, `binary-search/`, `dp/`, `heaps/`, `linked-lists/`, `lld/`, `stacks-queues/`, `trees/`, `trie/`) hold 32 files (35 total).

## Curriculum map — learning paths and practice plan

`src/data/curriculum.json` is a planning layer over the catalog (it does not change Learn, the Library or the structured-reference split). `src/data/curriculum.ts` is its typed read API: `STAGES`, `CURRICULUM`, `STAGE_BY_ID`, `CURRICULUM_BY_TOPIC`, `getStageSequence`, `getDisciplineSequence`, `getTrackSequence`, `getPracticeBacklog`, `getPrerequisiteTopicIds`, `getRelatedTopicIds`, `PRACTICE_TARGET_LABELS`.

**Shape.** `stages` is a 29-stage registry (`id`, `discipline`, `track`, `order`, `title`, `summary`); `entries` has exactly one entry per catalog topic, stored in shelf order then stage order then entry order.

| Axis | Fields | Rules |
| --- | --- | --- |
| Where | `discipline`, `track`, `stage`, `order` | `track` is `dsa`/`lld`/`hld`/`ai`/`frontend`, or `null` for Basics/Career. Stage ids are unique and ordered 1..n within a discipline; entry `order` is contiguous 1..n within a stage. |
| What | `prereqs`, `related` | `prereqs` are directional read-first edges: they must resolve, form a DAG, and never point at a topic later than the dependent within the same track (cross-track prereqs are allowed, e.g. `solid-principles → solid-vue3`). `related` is a symmetric "see also" edge (both sides must list each other), disjoint from `prereqs`, used for frontend ↔ HLD twins, the basics links and the AI roadmap/hub links. |
| What next | `practice` | `target` ∈ `reference` (keep as a reference/hub/path) · `cards` (recall deck) · `drill` (cards + 2–3 model-answer prompts, reusing the note's follow-ups/Q&A) · `lesson` (full guided lesson) · `bank` (already backed by an extracted AI bank). `priority` ∈ `done` (studio-backed and in the loop) · `now` · `next` · `later` — `now` is the recommended practice-conversion queue. `source` records where the raw material already lives: `studio`, `followups`, `qa`, `code`, `prose`, `none`. |
| Backing | `backed` | Must match the real studio: `studio` (21 topics = 19 lesson-backed + 2 bank-backed) or `archive` (104). A studio topic must use `target` `lesson`/`bank`, `priority` `done`, `source` `studio`; an archive topic may use `reference`/`cards`/`drill`/`lesson`, `now`/`next`/`later`, and any non-studio source. |

**Order sources.** The map lifts order that already exists in the prose: the HLD overview's [`Design Question Index`](../content/hld-design-problems.md) and study-path buckets (core 10 → P0 infrastructure/money 8 → P1 breadth 9 → multi-region/DR capstone); the AI inference overview's book table (overview + 14 chapters); the AI roadmap's core sequence and role routes ([AI Interview Preparation](../content/ai-interview-prep.md)) together with the eight AI shelf sections; the LLD hub's [`Worked Problems`](../content/lld-problems.md) order (parking lot → rate limiter → splitwise → elevator); and the existing studio track/module order. The AI stage order is the RP-01 sequence: start here → math/data and classical ML → model foundations → evaluation/safety primer → LLM apps and agents → quality and production → inference textbook → interview practice → specialist tracks. DSA, Frontend, Basics and Career were authored from the stage plan — DSA in particular has no hub and its 10 notes currently carry no cross-links of their own.

**Gates.** `scripts/validate-curriculum.mjs` (`npm run validate:curriculum`) checks the shape above: 125 entries / 29 stages, category counts 3/10/7/10/42/52/1, HLD section counts 13/29 and AI section counts 2/4/4/6/5/15/4/12, the pinned stage entry counts (`hld-designs-core` 10, `hld-designs-infra` 8, `hld-designs-breadth` 9, `ai-math-data` 4, `ai-eval-primer` 2, `ai-inference` 15, `ai-specialists` 12, `lld-worked` 4), stage/entry order, backing parity, prereq order/acyclicity, `related` symmetry, and hub-order agreement (HLD index set = 27 designs; AI book table = overview + 14 chapters in order; LLD hub = 4 problems in order). `scripts/derive-curriculum.mjs` (`npm run derive:curriculum`) is read-only evidence: it prints hub orders against the map, markdown link-graph coverage (how many map edges are actual note links, mutual-link `related` candidates, note-link orphans), raw-material source checks (does a `followups`/`qa`/`code` note really contain that material?) and the current `now` backlog. `npm run validate` runs all four gates.

**Rendering.** `#/map` (`src/studio/MapPage.tsx`) renders the map from `curriculum.json` + `topics.ts`: all 125 topics grouped by discipline and stage, with backing badges, practice-plan pills, one-line plans (what raw material exists or still needs authoring) and filters for backing/practice state (`All topics` · `Studio-backed` · `Full notes only` · `Practice now`) and discipline; `#/map?discipline=HLD` opens a single discipline. `src/studio/TopicPathStrip.tsx` renders **"Where this sits"** on every full-notes (`ArchivePage`) and structured-reference (`ReferencePage`) page: stage, previous/next in the discipline sequence, read-first `prereqs`, `related` chips and the practice plan — including for the 104 archive-only notes, so the archive is visibly part of the path. Both reuse the Library shelf styles plus `src/studio/map-path.css`; `src/studio/curriculum-ui.ts` holds the shared pill/link adapters and `src/studio/category-meta.tsx` shares discipline icons, tones and blurbs between Library and Map.

**What it does not do.** Rendering a plan does not create the practice content: archive topics are not added to `tracks.json` modules, and a pill like *Drill pack · now* is a target, not a feature. When a topic does become studio-backed, add its lesson to the track module, flip its entry to `backed: "studio"` with the matching `target` (`lesson`/`bank`), `priority: "done"` and `source: "studio"`, and bump the relevant `EXPECTED_*` pins (including `EXPECTED_STAGE_ENTRY_COUNTS` where the stage is pinned). The stage/priority choices are editorial; only the invariants are enforced.

## Adding content later

- **Every catalog change touches the curriculum map.** Every topic in `TOPIC_META` needs exactly one entry in `src/data/curriculum.json`; adding, removing or re-backing one means editing the map, bumping `EXPECTED_ENTRIES` and the category/HLD/AI section counts (plus the stage registry/entry counts for a new stage), and running `npm run validate` (all four gates) rather than a single gate. Archive topics stay `backed: "archive"` with a `reference`/`cards`/`drill`/`lesson` target; only real lesson or bank backing flips them to `studio`. The HLD, AI and LLD hub notes are cross-checked, so moving a design between study-path buckets or adding a chapter must update the hub note and the map together.
- **Editing an LLD note:** follow [lld-content-brief.md](lld-content-brief.md) and run both `npm run validate:content` and `npm run validate:lld`; the latter pins the 11-section order, link/anchor/KaTeX/code-tab contracts, and the exact appendix round-trip to `lld/*.py` / `lld/*.cpp`.
- **Expected counts are pinned.** `scripts/validate-content.mjs` asserts the current content shape: `EXPECTED_REFERENCE_TOPICS` (125), `EXPECTED_STUDIO_TOPICS` (21), `EXPECTED_LESSON_BACKED_TOPICS` (19), `EXPECTED_BANK_BACKED_TOPICS` (2), `EXPECTED_ARCHIVE_BACKED_TOPICS` (104), `EXPECTED_ARCHIVE_CONTENT_NOTES` (122), `EXPECTED_ARCHIVE_GRAPH_NOTES` (1), `EXPECTED_ARCHIVE_BANK_NOTES` (2), the exact `EXPECTED_STUDIO_TOPIC_IDS` list (21 ids), `EXPECTED_BANK_QUESTION_COUNTS` (`ai-interview-questions`: 62, `ai-production-questions`: 28), `EXPECTED_LESSONS` (20), `EXPECTED_AUTHORED_QUESTIONS` (40), `EXPECTED_BANK_QUESTIONS` (90), `EXPECTED_CARDS` (117) and `EXPECTED_UNIQUE_QUESTION_IDS` (130). Intentional growth means bumping every relevant constant — including 125/21/19/2/104 and, for a new studio topic, the `EXPECTED_STUDIO_TOPIC_IDS` set — alongside the content; otherwise validation fails loudly rather than letting the shelf drift. The question-count pins are owned by the bank/taxonomy task; catalog/curriculum owners preserve them, and extractor `SOURCES[*].expectedQuestions` (62 + 28 = 90) must agree with `EXPECTED_BANK_QUESTION_COUNTS`.
- **New lesson:** add it to the track JSON, add its id to a module in `tracks.json`, and point its `topicId` at a catalog topic (add the topic meta to `src/data/topics.ts` if it's a new topic, with its archive note `path`; bump the relevant `EXPECTED_*` pins — including studio/archive counts and the studio ID set if it becomes studio-backed). Run `npm run validate:content`. No UI code changes are required: checks, cards and questions become available to Learn, Practice, Interview, Progress, Search and the structured reference entry automatically, and the topic's original full note is served at `/notes/:id`.
- **New studio-backed reference topic:** it must be backed by content first — a lesson with that `topicId`, or bank questions with a required `sourceTopicId` (bank-backed topics must be AI) — plus its topic meta with a full-note `path` and the note file. Studio-backed topics with no backing are rejected, and the topic must be added to `EXPECTED_STUDIO_TOPIC_IDS` for the split to hold.
- **New archive-only topic:** add its entry to `TOPIC_META` with `id`, `title`, `category`, optional `section` (HLD/AI only), `path` and optional `badge`; add the markdown note under `content/` (or extend `graphs/` / the bank sources), then bump `EXPECTED_REFERENCE_TOPICS` and `EXPECTED_ARCHIVE_BACKED_TOPICS` (and the content/graph/bank note pin for the root you used). No lesson or bank backing is needed; the Library will list it with **Read full notes**, and `/reference/:id` / `/notes/:id` will render the archive page. Archive notes may use `.md` cross-links; all targets must resolve by basename to a catalog note.
- **New bank topic / refresh the AI bank:** add or edit the raw markdown under `scripts/sources/`; update `SOURCES` in `scripts/extract-questions.mjs` with the matching `sourceTopicId` and `expectedQuestions`; run `npm run extract:questions`; add the topic meta to `TOPIC_META` with `path: 'scripts/sources/<file>.md'`; bump `EXPECTED_BANK_QUESTION_COUNTS`, `EXPECTED_BANK_QUESTIONS`, `EXPECTED_UNIQUE_QUESTION_IDS` (and the studio ID/archive pins as appropriate; `EXPECTED_ARCHIVE_BANK_NOTES` if a third source is added); run the validator. Every extracted question must carry a `sourceTopicId` that resolves to a catalog topic, plus domain/format/level/roles (explicit `**Domain:**` / `**Format:**` / `**Roles:**` / `**Family:**` / `**Variant of:**` fields where the section defaults do not apply). The source file is the bank topic's full note; follow [ai-question-taxonomy.md](ai-question-taxonomy.md) and never hand-edit `questions.generated.json`.
- **New track:** add metadata in `tracks.json`, a matching `tracks/<id>.json` and a tone (the `.tone-*` token sets in `src/studio/studio.css`). A new discipline also needs its category in `src/types.ts`, `src/data/topics.ts` (`CATEGORY_ORDER` / `CATEGORY_SECTION_ORDER`) and `EXPECTED_CATEGORIES` / `EXPECTED_SECTION_ORDER` in the validator; the validator pins `CATEGORY_ORDER` to exactly seven categories today, so adding a discipline means updating both together.
- **Removing or retiring a note:** remove its catalog topic (or re-point it) and bump the pins; a missing `path` or an unmapped markdown file fails validation. Studio-backed topic ids must keep a readable full-note path; if you remove a studio topic, update `EXPECTED_STUDIO_TOPIC_IDS`, the backing lesson/bank content and the pins together. The archive is restored by design, so there is no separate "retired notes" state — every note in the three archive roots is expected to be catalogued.
