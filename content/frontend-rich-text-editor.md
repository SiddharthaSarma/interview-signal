# Rich Text Editor — Frontend System Design

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive (see the [RADIO framework for Frontend](frontend-radio-framework.md)).

## Table of Contents
1. [Question](#question)
2. [Requirements exploration](#requirements-exploration)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Interface definition (API)](#interface-definition-api)
6. [Optimizations and deep dive](#optimizations-and-deep-dive)
7. [Summary](#summary)
8. [Real-world comparison](#real-world-comparison)
9. [References](#references)

---

## Question

Design a rich text editor component for composing formatted documents in the browser.

Real-life examples:

- **Google Docs / Notion** — full document editing with structure, media, and collaboration.
- **Slack / Gmail composers** — lighter editors: bold, lists, links, emoji, paste.

**Given**: browser platform — and its famously inconsistent `contenteditable` behavior.

**Explicit requirements from the question**:

- Formatting (bold/italic/lists/links), undo/redo, paste.
- The editor should be extensible (new node types/features without forking).

---

## Requirements exploration

### What's the source of truth — the DOM or a model?

The foundational question. Answer: **a separate document model**. `contenteditable`-as-source is inconsistent across browsers, untestable, and can't support reliable undo or collaboration. The DOM becomes a render target.

### What formatting must be supported?

Bold/italic/underline/strike, headings, lists, quotes, links, code, images. Ask about **nesting rules** (can a list contain headings?) — that's the schema.

### What's the storage format?

JSON document (lossless, schema-validatable, diffable) with HTML as a *render target* — not the storage format. Ask if server needs HTML for legacy consumers (then export on save).

### Is collaboration in scope?

Ask explicitly. Even if "not in v1", the architecture should be **collaboration-ready** — changes must be discrete, position-based transactions (see the [collaborative editor](frontend-google-docs.md)). This shapes the data model from day one.

### IME and i18n?

Non-negotiable: CJK input composition must never be broken by re-renders. RTL support in selection math.

### Non-functional requirements to pin down

| Concern | Target |
|---------|--------|
| Input latency | keystroke → model → DOM patch < 16ms |
| Correctness | Caret never jumps; identical behavior across browsers |
| Extensibility | New node types via schema/plugins, not editor forks |
| Security | Paste cannot inject arbitrary HTML (XSS) |

---

## Architecture

```mermaid
flowchart LR
    In["Input (DOM events, IME)"] --> T["Transaction layer<br/>(validated change)"]
    T --> M["Document model<br/>(immutable tree)"]
    M --> V["View renderer<br/>(diff model to DOM)"]
    M --> H["History (inverse txns)"]
    M --> S["Serializer (HTML/JSON)"]
```

**Layers and responsibilities**:

- **Schema** — defines legal node types, marks, and nesting. Every change (user input, paste, programmatic) is validated/coerced against it. Garbage cannot enter the document.
- **Document model** — the immutable tree: block nodes → inline nodes → text + marks. The single source of truth.
- **Transaction layer** — the *only* way to change the document: `(oldDoc) → transaction → newDoc`. Transactions are discrete, invertible, and position-based.
- **Commands** — named operations (`toggleBold()`, `insertLink()`) built on transactions; the toolbar calls commands, never DOM APIs.
- **Plugins** — history, markdown shortcuts, paste handling, keymaps — all expressed as transaction transformers.
- **View renderer** — syncs model → contenteditable DOM, diffing instead of re-rendering; owns selection mapping in both directions.

**Why model-first?** Every hard problem (undo, collaboration, testing, cross-browser consistency) becomes tractable because changes are **structured transactions against a validated tree** instead of arbitrary DOM mutations.

---

## Data model

### Core state

```js
doc = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Design' }] },
    { type: 'paragraph', content: [
        { type: 'text', text: 'Make it ' },
        { type: 'text', text: 'bold', marks: [{ type: 'strong' }] },
    ]},
  ],
}
selection = { anchor: 12, head: 16 }   // offsets over the flattened tree
history   = [{ steps, inverse, selectionBefore }, …]   // undo stack
```

### Three candidate document shapes

**Option 1 — HTML string as the document**

```js
state = { html: '<h2>Design</h2><p>Make it <strong>bold</strong></p>' }
```

✅ Trivial to display; matches legacy consumers.
❌ Not diffable, not schema-validatable, round-trips lose formatting, selection math requires DOM parsing — and it can't produce the discrete ops collaboration needs.

**Option 2 — immutable nested tree (ProseMirror-style)** (recommended for rich docs)

✅ Expresses arbitrary nesting (lists in quotes in cells); transactions + structural sharing give cheap undo; positions map cleanly to ops for collab.
❌ More implementation effort; position math over a tree is subtle.

**Option 3 — flat block array (Notion/Slate-style)**

```js
doc = [{ id: 'b1', type: 'heading', text: 'Design' }, { id: 'b2', type: 'paragraph', text: 'Make it **bold**' }]
```

✅ Simple mental model; blocks are identity-addressable (great for collaboration and block-level features like drag handles); flat positions are easy.
❌ Complex inline structure within blocks is limited; deep nesting (tables in lists in quotes) gets awkward.

### Which to use?

- **Document editors** (Docs-like): Option 2 — arbitrary structure wins.
- **Block-based note apps** (Notion-like): Option 3 — blocks are the product.
- Either way: **JSON model, DOM as render target** — never Option 1 as the source of truth.

**Marks as metadata** (bold is a mark *on* text, not a wrapper node) keeps nesting shallow and transforms simple — worth stating explicitly.

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `v-model` (doc) | Controlled document state |
| `schema` | Legal nodes/marks — the extensibility contract |
| `plugins` | Feature modules (history, paste, markdown shortcuts) |
| Commands: `toggleBold()`, `insertLink()`, `toggleHeading()` | Toolbar drives commands, never DOM |
| Events: `update:doc`, `selectionChange`, `focus`, `blur` | Autosave, toolbar state, analytics |

### Advanced API

| Option | Purpose |
|--------|---------|
| `pasteSanitizer` | Custom whitelist/transform for clipboard HTML |
| `autosave` | `{ debounceMs, storage: 'indexeddb' }` — local drafts |
| `placeholder` | Empty-doc hint text |
| `collabAdapter` | Hooks transactions into an OT/CRDT sync layer |
| `spellcheck`, `rtl`, `lang` | Platform/i18n attributes |
| `toHTML()` / `toJSON()` | Serialization for storage vs display |

**The API design point to narrate**: everything user-facing goes through **commands + schema** — that's what makes the editor testable headlessly (drive commands, assert on JSON) and what lets the same toolbar work on mobile, web, and voice input.

### Server API (briefly)

```
PUT  /docs/:id/content    { json }        // save (or op log for collab)
POST /docs/:id/upload     { image }       // media, returns URL to embed
```

---

## Optimizations and deep dive

### Input handling and IME

#### The IME trace — why naive editors break CJK input

A user typing "nihao" with a pinyin IME:

| t | Event | What the IME shows | What a naive editor does |
|---|-------|--------------------|--------------------------|
| 0 | `compositionstart` | Underlined "n" (composing) | — |
| 1–3 | `input` events (data: "ni", "nih", "niha"…) | Underlined text grows | **Re-render from model → DOM text node replaced → composition session destroyed**, garbage characters appear |
| 4 | User picks 你好 | Candidate window | — |
| 5 | `compositionend` (data: "你好") | Committed text | Only NOW is a transaction allowed to commit |

The rule that falls out of the trace: **during composition, the DOM owns the composing text — the model observes but never re-writes that region**. The view may not patch the composing text node, and an `innerHTML` reset anywhere near it is fatal. This is the single most-cited "why is building an editor hard" bug, and walking the trace proves you've been there.

#### Selection: the model is the source of truth

`selection = { anchor, head }` are **offsets over the flattened tree**, mirrored to the DOM after every patch. The restoration step (the code they'll ask for):

```js
function restoreSelection(sel) {
  const domAnchor = domPositionFor(doc, sel.anchor);   // model offset → text node + offset
  const domHead = domPositionFor(doc, sel.head);
  window.getSelection().setBaseAndExtent(domAnchor.node, domAnchor.offset,
                                         domHead.node, domHead.offset);
}
```

Every programmatic re-render ends with this — which is why a model-driven editor can re-render without the caret "jumping", and why positions must survive **structural edits** (insert a block above, and every offset below shifts — the model must remap, or store positions as (blockId, offset) pairs like the flat-block model does).

### Undo/redo

#### The inverse-transaction trace

| Step | User action | Transaction | Undo stack (inverses, top = newest) |
|------|-------------|-------------|--------------------------------------|
| 1 | Type "abc" | insert "abc" @0 | [delete "abc" @0] |
| 2 | Bold "bc" | addMark strong [1,3) | [removeMark strong [1,3), delete "abc" @0] |
| 3 | Delete "a" | delete @0 len 1 | [insert "a" @0, removeMark strong [0,2), delete "abc" @0] |
| 4 | **Undo** | apply insert "a" @0 | [removeMark strong [0,2), delete "abc" @0] |
| 5 | **Undo** | apply removeMark strong [0,2) | [delete "abc" @0] |

Undo restores **selection too** — each transaction stores `selectionBefore`, and redo applies the stored forward steps. Redo = apply the popped inverse's inverse. The subtle interview point: **grouping** — a burst of keystrokes collapses into one undo entry (by time window or by word boundary), or Ctrl+Z becomes useless.

#### Why structural sharing makes undo cheap

Immutable tree + sharing: version N and N+1 share every unchanged subtree *by reference*. Retaining 500 document versions of a 100-page doc costs O(total changes), not O(doc × versions) — undo of a one-character edit replays one inverse step regardless of document size. Numbers make it land: without sharing, 500 × 5MB snapshots = 2.5GB; with sharing, ~10MB of actual deltas.

### Paste (security + fidelity)

#### The Word-paste trace

Clipboard from Word arrives as HTML with massive cruft:

```html
<!-- what the clipboard actually contains -->
<p style="mso-margin-top-alt: 2.0pt; mso-list: l0 level1 lfo1" class="MsoNormal">
  <span style='font-family:"Calibri",sans-serif; mso-fareast-language: EN-US'>Item one</span>
</p>
```

The sanitizer pipeline: parse → **whitelist through the schema** (unknown tags/styles/attributes dropped; known ones coerced) → result is schema-legal → commit as a transaction:

```html
<!-- after schema coercion -->
<ul><li>Item one</li></ul>
```

Two things to state: **the schema is the sanitizer** (nothing unrepresentable can enter the model — the XSS payload simply has no node type to become), and **never** `innerHTML = clipboard.html` (that's the injection vector the whole design exists to avoid). Large pastes: sanitize in a worker, commit once ready — the UI stays responsive.

### Performance

- **Incremental view sync** — diff model vs DOM, patch changed nodes only. Full re-render on every keystroke is what kills editors; the diff makes keystroke→DOM ≈ O(edit size).
- **Transaction batching** — coalesce a keystroke burst into one model update per frame; IME excepted (composition regions are never touched).
- **Long documents** — virtualize blocks outside the viewport (the offset map enables exact position math, same machinery as the [news feed](frontend-newsfeed.md)); word-count/export/spellcheck run in workers.
- **Autosave** — debounced 2–5s + a crash-safe local draft in IndexedDB; on reload, offer draft recovery (with the caveat that the draft may be behind the server copy — surface both).

### Accessibility

- Toolbar: `role="toolbar"`, buttons with `aria-label` + `aria-pressed` for toggles (bold on/off is state, not action).
- Surface: `role="textbox"` + `aria-multiline`, `aria-label`; maintain real heading structure (`aria-level`) so SR users navigate by heading like any document.
- Announce state changes politely ("Bold on") — rate-limited; and ensure undo/redo are keyboard-reachable with standard bindings (Ctrl/Cmd+Z, Shift+Z).

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–4 | Requirements | Formats? Paste? Collaboration later? Storage format? IME/i18n? |
| 4–10 | Architecture | The layers; **lead with "DOM is a render target"** |
| 10–16 | Data model | Three shapes (HTML string vs tree vs blocks) + the marks insight |
| 16–22 | Interface | Commands + schema as the API; serialization |
| 22–32 | Deep dive #1: IME | The composition trace → the never-rewrite rule |
| 32–38 | Deep dive #2: undo | Inverse-transaction trace + structural sharing numbers |
| 38–42 | Flex | Paste sanitization walkthrough, or a11y |
| 42–45 | Wrap | Edge cases + summary |

### Follow-up chains

**Chain A — the architecture gauntlet**: "Why not just contenteditable?" → list the classic bugs (browser-inconsistent list handling, selection drift, execCommand deprecation) → model → "how does typing become a change?" → transactions validated by schema → "undo?" → inverse transactions + sharing → "collab later?" → transactions *are* ops (bridge to the [collaborative editor](frontend-google-docs.md)).

**Chain B — IME**: "What breaks with CJK input?" → the trace → "where exactly do you not write?" → composing region → "what about selection during composition?" → model observes; commit at `compositionend` → "Korean vs Chinese difference?" → Korean commits syllable-by-syllable — composition granularity varies; handle both.

**Chain C — extension**: "Add @mentions?" → schema node (inline, atomic) + node view (render the chip) + command (insertMention) + backspace rule → "validate?" → coerce/parse rules → "markdown shortcuts?" → input-rule transformers on transactions → "toolbar state?" → derive `isActive` from selection, memoized.

### Edge-case inventory

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| Backspace at block start | Deletes char from block above / nothing | Join-blocks transaction (with inverse) |
| Selection spans two blocks + bold | Only first block formatted | Multi-block mark transaction; selection preserved |
| Link inside bold, user unbolds | Mark ordering corrupted | Marks are a set per text node — recompute, don't unwrap DOM |
| Paste 1MB of HTML | Main thread freezes | Worker sanitization + commit once |
| Undo after collaborator edit | Time-travel clobbers peer | In collab mode, undo is *selective* (undo only your ops) — flag it |
| Composition + undo interplay | Corrupted text | Undo disabled mid-composition |
| Mobile keyboard covers caret | User types blind | Scroll-into-view via `visualViewport` |
| Read-only mode | Toolbar still mutates | Commands no-op + `aria-disabled`; selection visible |

---

## Summary

Three decisions, in order:

1. **The document model is the source of truth; the DOM is a render target.** This single choice is what makes cross-browser correctness, headless testing, and every feature below possible — and it's the first thing interviewers probe.
2. **All changes are schema-validated, invertible transactions.** Undo, paste safety, markdown shortcuts, and future collaboration are all just transaction policies — one mechanism, many features.
3. **Store JSON, render HTML.** JSON round-trips losslessly, validates against the schema, and diffs into ops; HTML is for display only.

Collaboration-readiness is free if the transaction layer is position-based — which is exactly the hook the [collaborative editor](frontend-google-docs.md) design builds on.

---

## Real-world comparison

| | Google Docs | Notion | ProseMirror | Slate / Lexical |
|---|-------------|--------|-------------|-----------------|
| Document shape | Custom tree + own layout engine | Flat block array | Immutable nested tree | Tree (Slate) / editor state (Lexical) |
| View | Fully custom (canvas-era Docs renders own text) | Custom block renderer | contenteditable + custom diffing | contenteditable + custom model |
| Collaboration | OT (legacy) → evolving | Block-level CRDT-ish merge | Op-based via adapters (Yjs) | Yjs/Realm adapters |
| Notable | Undo/history at OS scale | Block IDs as identity | Schema as first-class | Framework-flavored state |

The shared conviction across all of them: **never treat the DOM as the source of truth**.

---

## References

**Implementations (study their architecture docs)**

- [ProseMirror](https://prosemirror.net/docs/guide/) — the canonical write-up of the model/transaction/schema architecture.
- [Lexical](https://lexical.dev/) — Meta's editor; state-first design.
- [Yjs editor bindings](https://docs.yjs.dev/) — how transactions map to CRDT ops.

**Browser APIs**

- [beforeinput — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/beforeinput_event) — the input event model editors build on.
- [Input Events Level 2 spec](https://w3c.github.io/input-events/) — composition/editing intent semantics.

**Related designs on this site**

- [Collaborative editor (Google Docs)](frontend-google-docs.md) — the sync layer this architecture feeds.
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
