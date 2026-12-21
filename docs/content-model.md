# Signal content model

Signal replaces the "markdown file = page" model with three linked, structured content types:

| Layer | File(s) | What it is for |
| --- | --- | --- |
| Tracks + lessons | `src/content/tracks/*.json` | The guided **Learn** experience: a short, authored lesson with a mental model, visual explainers, interview lens, checks, and flashcards. |
| Question bank | `src/content/questions.generated.json` | The **Practice** and **Interview** experience: scoped interview prompts with model answers, follow-ups, and red flags. |
| Reference notes | `content/*.md` | The original deep-dive library, kept as a read-only **Reference** for depth. Every lesson links to its source topic. |

A lesson is *not* a markdown document. Its copy and interactive material ship together as one typed record, so the UI can always pair a concept with a recall check and an interview prompt.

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
  "cards": [Card, ...],                 // 3–5 recall cards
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
  "hints": ["A nudge before the full answer is revealed"],   // optional, 1–3
  "answer": "A spoken model answer, 60–120 seconds when read aloud. Inline **bold**, *italic*, `code` only.",
  "deeper": ["Optional depth bullets that earn follow-up credit."],
  "followUps": ["Optional twist an interviewer may ask next."],
  "redFlags": ["Optional answers or habits that lose the room."],
  "source": "curated"
}
```

## Extracted question bank shape

`src/content/questions.generated.json` contains `{ "questions": [Question, ...] }` in the same shape, with `source` set to the source note title and optional `sourceTopicId`. Extractor questions do not need `hints`; they must preserve the source's model answer, depth notes, follow-up twists, and red flags. Source-fidelity extras may also be present: `title` (original heading), `difficultyLabel` (e.g. `Senior/Staff`), `minutesLabel` (e.g. `5–7 min`) and `relatedReading` (markdown link strings). Long production-bank answers use blank lines between paragraphs and are rendered through `RichBlocks` so the paragraph rhythm survives.

## Ground rules for authors

1. **Grounded in the repo.** Use the linked topic's reference notes as the primary source and stay consistent with them. If you add a widely accepted example not in the notes, keep it accurate and uncontroversial.
2. **Short and teachable.** A lesson should read in 5–8 minutes. Prefer concrete contrasts and small worked examples over long taxonomies.
3. **Interview-first.** Every concept ends in the room: say what signal an answer sends, what a strong spoken answer sounds like, and what a weak one sounds like.
4. **One idea per section.** Do not copy whole markdown sections. Rewrite for teaching: hook → mechanism → example → interview use.
5. **Machine-valid shape.** Output valid JSON. No comments, no trailing commas, no markdown headings inside strings. Only inline `**bold**`, `*italic*`, `code` in prose.
6. **Questions must be answerable aloud.** Model answers should be first-person, concrete, and 90–170 words for authored questions (richer for extracted bank answers).
7. **Checks must test reasoning.** Wrong options should be plausible confusions, not obvious throwaways. Vary the position of the correct answer.
8. **Accessibility.** Do not rely on color or "above/below" to make a point. Write descriptive titles and alt-free explanatory captions.
9. **Stable ids.** Lesson ids come from `src/content/tracks.json`. Authored question ids use the lesson id, e.g. `q-<lessonId>-1` / `q-<lessonId>-2`. Validation rejects duplicates and unknown topic/track references.

## Fixed lesson map (source of truth: `src/content/tracks.json`)

| Track | Lesson id | Topic id (deep dive) |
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
| AI | `rag-in-production` | `ai-rag` |
| AI | `eval-loop` | `ai-evaluation` |
| AI | `agents-vs-workflows` | `ai-agents-workflows` |
| AI | `life-of-an-llm-call` | `ai-inference-life-of-a-call` |
| AI | `kv-cache` | `ai-inference-kv-cache` |
| Frontend | `autocomplete` | `autocomplete` |
| Frontend | `newsfeed` | `newsfeed` |
| Frontend | `collaborative-editing` | `google-docs` |

Track files: `src/content/tracks/dsa.json`, `lld.json`, `hld.json`, `ai.json`, `frontend.json`. Each contains only that track's lessons.

## Adding content later

- New lesson: add it to the track JSON, add its id to a module in `tracks.json`, then run `node scripts/validate-content.mjs`. No UI code changes are required: checks, cards, and questions become available to Learn, Practice, Interview, and Progress automatically.
- New track: add metadata in `tracks.json`, a matching `tracks/<id>.json`, and a tone in `src/index.css`.
- Existing markdown remains the reference layer. To retire it for a topic, author a lesson and set `topicId`; the Library will link it as a studio lesson.
