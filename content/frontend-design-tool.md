# Design/Drawing Tool (Figma-style) — Frontend System Design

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

Design a design/drawing tool — an infinite canvas where users create, transform, and collaborate on vector graphics.

Real-life examples:

- **Figma** — the canonical multiplayer, browser-based design tool.
- **Excalidraw / tldraw** — lightweight sketching canvases (same architecture, smaller scale).
- **Google Drawings / Canva** — constrained variants of the same problem.

**Given**: browser platform; WebGL/Canvas APIs available.

**Explicit requirements from the question**:

- Infinite canvas (pan/zoom) with shape creation and transforms.
- Real-time collaboration without conflicts.

---

## Requirements exploration

### How is the scene rendered — DOM, Canvas, or WebGL?

The defining question. 50k absolutely-positioned DOM nodes with shadows can't repaint at 60fps, and hit-testing via DOM traversal is O(n). Answer: a **retained-mode scene graph rendered to Canvas2D/WebGL** — the DOM hosts only UI chrome (panels, toolbars). Zoom-scale decides: Canvas2D is simpler and fine for thousands of nodes; WebGL batching for tens of thousands.

### What's "infinite canvas"?

A **viewport transform** (pan x/y + zoom) outside the document. Pan/zoom never mutate node data — they change the world→screen matrix used at render time.

### Which interactions are core?

Move, resize, rotate; multi-select (marquee); snapping/guides; z-order (layers); keyboard shortcuts; undo/redo at **command level** (a drag = one undo entry), not keystroke level.

### How realtime is collaboration?

Same bar as [Google Docs](frontend-google-docs.md) — peers see transforms live (~50–100ms), and concurrent edits must merge without conflicts. Figma's own write-ups are the reference point.

### Non-functional requirements to pin down

| Concern | Target |
|---------|--------|
| Interaction latency | pointer → pixels < 16ms (60fps) while dragging hundreds of objects |
| Scene size | 50k+ nodes pan/zoom smoothly → culling mandatory |
| Zoom range | 2%–6400% → zoom-dependent detail (LOD) |
| Collaboration | Conflict-free merge; optimistic local edits |
| Memory | Bounded GPU resources; dispose what's off-screen |

---

## Architecture

```mermaid
flowchart LR
    PE["Pointer/wheel events"] --> FSM["Input FSM<br/>idle, draw, drag, resize, marquee"]
    FSM --> Cmd["Commands<br/>(with inverses)"]
    Cmd --> SG["Scene graph<br/>(retained nodes)"]
    SG --> SI["Spatial index (quadtree)"]
    SG --> R["Renderer<br/>WebGL/Canvas + culling"]
    Cmd -.->|"ops"| Sync["Sync layer<br/>(CRDT ops + presence)"]
```

**Layers and responsibilities**:

- **Input layer (FSM)** — pointer/keyboard events drive an explicit state machine: `idle → pointerDown(tool) → dragging/resizing/drawing/marquee → pointerUp → commit`. Complex gestures become finite, testable states instead of nested if-chains.
- **Command layer** — user intent → commands that **carry inverses** (for undo) and **serialize to ops** (for sync). One intent, two projections — the key to undo + collaboration coexisting.
- **Scene graph** — retained-mode tree of nodes (frames/shapes/text) with transforms and styles. The single source of truth for rendering.
- **Spatial index (quadtree)** — answers the two hot queries — *what did I click?* (hit test) and *what's on screen?* (culling) — in O(log n) instead of scanning 50k nodes.
- **Renderer** — batched Canvas2D/WebGL draws of visible nodes only; the frame loop is rAF-aligned.
- **Sync layer** — op-based CRDT + throttled presence, per the [collaborative editor](frontend-google-docs.md) design.

---

## Data model

### Core state

```js
doc = {
  pages: [{ id: 'p1', name: 'Page 1' }],
  nodes: {
    n1: { id: 'n1', type: 'frame', x: 0, y: 0, w: 800, h: 600, children: ['n2'] },
    n2: { id: 'n2', type: 'rect',  x: 40, y: 40, w: 120, h: 80, rotation: 0, fill: '#4F46E5', parentId: 'n1' },
    n3: { id: 'n3', type: 'path',  points: [[0,0],[40,20],…], stroke: '#111' },
  },
}
// ops: create | updateProps | reorder — same spirit as collab docs, plus transforms
{ t: 'updateProps', id: 'n2', props: { x: 52, y: 61 } }
spatialIndex = Quadtree.from(nodes)   // incrementally maintained
```

### Rendering strategy: three candidates

**Option 1 — DOM per shape**

✅ CSS for free (shadows, filters), trivial event handling.
❌ 50k nodes can't repaint at 60fps; hit testing = O(n) DOM traversal; zooming re-lays-out everything.

**Option 2 — Canvas2D immediate redraw**

✅ Simple; fine to ~thousands of nodes.
❌ Immediate mode re-draws everything per frame unless you add your own dirty tracking; no GPU batching.

**Option 3 — Retained scene graph + WebGL batching** (recommended at scale)

✅ Batched GPU draws (instancing, texture atlases) → tens of thousands of nodes at 60fps; culling and LOD slot into the render pass.
❌ Most implementation effort; Canvas2D fallback doubles some paths.

### Which to use?

Decide by scene size: **Excalidraw-class** tools live happily on Canvas2D; **Figma-class** tools need WebGL. State the threshold ("roughly 10k+ visible primitives") rather than picking a religion.

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `doc` / `v-model:selection` / `v-model:viewport` | Controlled state: document, selected node ids, `{x, y, zoom}` — panels/minimaps become plain reactive consumers |
| `tools` | `activate('rect' \| 'select' \| 'pen')` — drives the input FSM |
| Events: `@change` (ops), `@select`, `@viewport` | Sync + analytics hooks |
| `#layersPanel` / inspector slots | UI chrome renders from the same doc state |

### Advanced API

| Option | Purpose |
|--------|---------|
| `cullPaddingPx` | Extra render distance beyond viewport |
| `lodThresholds` | Zoom levels where text/fills simplify |
| `workerGeometry` | Path flattening/export in a worker + OffscreenCanvas |
| `snapGuides` | Toggle/snapping configuration |
| `exportOptions` | PNG/SVG, scale (1x/2x), region |

### Server API (briefly)

```
WS  ops channel        — CRDT ops + presence (per the collab editor design)
GET  /files/:id        — document snapshot + op tail
POST /files/:id/export — async export jobs for large renders
```

---

## Optimizations and deep dive

### Rendering

#### The frame-budget walkthrough (say the numbers)

Dragging 500 rects on a 50k-node scene, 16.6ms budget:

| Stage | Time | What's happening |
|-------|------|------------------|
| Input handling | <1ms | Pointer event → FSM transition |
| FSM + command | <1ms | Compute new transform for selection |
| Scene diff | ~1ms | Update 500 node props in the graph |
| Culling (quadtree) | ~0.5ms | Viewport query → ~600 of 50k nodes |
| Render (WebGL, batched) | ~10ms | One instanced draw call for the visible set |
| **Total** | **~13ms** | Frame lands on time |

The comparison that justifies the architecture: the same drag with **DOM-per-shape** re-lays-out 50k nodes (~40ms+ → 24fps), and **Canvas2D immediate-mode** redraws everything each frame unless you rebuild the culling yourself. The scene graph + quadtree + WebGL batch isn't fashion — it's the only combination that fits the budget at this scale.

#### Culling trace: the quadtree earning its keep

Viewport query `nodesInRect(worldViewport)` on 50k nodes: the quadtree descends only into intersecting cells — ~600 candidates returned in O(log n)-ish time, versus O(50k) linear scanning *per frame*. The same index serves hit testing ("what's under the cursor?") — one structure, both hot queries. The cost side: the index updates incrementally on every op (a move re-inserts one node), never a full rebuild.

#### LOD — what zoom does to the render list

At 10% zoom, a text node renders at ~2px — invisible detail, full rasterization cost. Below a zoom threshold: skip text raster, simplify Bézier flattening, hide fills. Fidelity the user can't perceive, spent on frames they can. Zoom-dependent LOD is also why Figma-class tools feel "infinitely zoomable" while naive canvases turn to soup at 2%.

### Interaction

#### The drag lifecycle — trace it end to end

| t | Event | Local state | What peers see |
|---|-------|-------------|----------------|
| 0 | `pointerdown` on selection | FSM → `dragging`, capture offset | — |
| 1–n | `pointermove` | Transform-only ghost update (no doc mutation, no re-layout) | Throttled `updateProps` ops (~50ms) — smooth-ish motion |
| n+1 | `pointerup` | **One command commits**: final props + inverse stored | Final op; peers' scene converges |
| n+2 | Ctrl+Z available | Undo stack has exactly **one** entry for the whole drag | — |

Two design points hiding in the trace: the doc **never mutates mid-gesture** (transform-only), and the undo granularity is the *gesture*, not the pointer event — one drag = one undo entry = one command.

#### Hit testing rotated, nested shapes

Screen point → world point (inverse viewport matrix) → quadtree candidates → for each candidate, inverse-transform the point into the shape's **local space** → exact geometry test. The inverse-matrix step is what makes rotation correct, and walking parent transforms is what makes nesting correct — both fall out of the scene graph design.

### Collaboration

- The [collab editor](frontend-google-docs.md) merge machinery carries over verbatim — the domain is transforms instead of text, but ops are still (id, props) with unique IDs, so CRDT integration works unchanged.
- **The drag op stream** is the interesting delta: continuous state (motion) streams throttled and lossy; the committed command is the durable op. Peers render the stream for liveliness and the commit for truth.
- **Concurrent drags on the same node**: CRDT last-writer-wins per property — visually the later gesture wins; no corruption (worst case is benign, and worth stating).

### Performance

- **Workers + OffscreenCanvas** — export, path flattening (Bézier → line segments), and serialization off the main thread; interaction keeps its budget.
- **GPU memory discipline** — dispose textures/paths for deleted and culled-away nodes; texture atlases reused. The canvas equivalent of the feed's decoded-image math: GPU memory is finite and invisible until the context is lost.
- **Dirty regions** — small edits re-render only damaged rectangles; pan/zoom gets full-frame redraws (everything moved anyway). Choosing per-input-type is the senior detail.

### Accessibility

- Canvas content is invisible to the accessibility tree — provide a **parallel DOM layer**: a layer tree with roles/labels mirroring the scene (the approach Figma and Google Maps both converged on). Selection changes update this layer.
- Full keyboard interaction: tool switching, arrow-key nudge (1px, Shift for 10px), tab through the layers panel; document shortcuts with `aria-keyshortcuts`.
- Peer presence announced via rate-limited live regions ("Maria joined", "Maria selected 3 layers").

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–4 | Requirements | Scene scale? Zoom range? Collaboration? Export? |
| 4–10 | Architecture | Layers + **the DOM-vs-canvas decision up front** |
| 10–16 | Data model | Node tree; transforms as props; ops |
| 16–22 | Interface | Controlled viewport/selection; tools API |
| 22–32 | Deep dive #1: rendering | Frame-budget table → culling trace → LOD |
| 32–38 | Deep dive #2: interaction | Drag lifecycle trace → hit-test math → undo granularity |
| 38–42 | Flex | Collaboration stream vs commit, or workers |
| 42–45 | Wrap | Edge cases + summary |

### Follow-up chains

**Chain A — renderer choice**: "Why not DOM?" → the 40ms relayout number → "why not plain Canvas2D?" → immediate mode redraws everything → "so WebGL?" → batching/instancing → "what's the crossover?" → ~10k visible primitives; below it Canvas2D wins on simplicity (Figma vs Excalidraw in the comparison table).

**Chain B — interaction**: "How does a drag commit?" → the lifecycle trace → "what if the user presses Escape mid-drag?" → discard ghost, no command, no op → "undo?" → one entry with inverse → "two peers drag the same node?" → per-property LWW, benign → "pointercancel (browser steals the pointer)?" → same as Escape.

**Chain C — scale**: "50k nodes?" → culling + batching + LOD → "500k?" → worker-owned scene chunks, tile the render → "hit test in a 500k scene?" → quadtree still O(log n) → "doc load time?" → snapshot + op tail, progressive scene hydration.

### Edge-case inventory

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| Escape mid-drag | Ghost stuck / partial command | FSM unwind: no commit, no op |
| `pointercancel` (browser gesture steals pointer) | Lost pointerup → dragging forever | Treat as Escape; FSM handles it |
| Zoom to 2% (10k nodes visible) | Frame collapse | LOD + cap visible-node rendering, tile fallback |
| Paste 10k nodes | Main-thread freeze | Worker ingestion + batched scene insertion |
| Multi-select spans two parents | Broken z-order math | Per-parent transform composition; document the constraint |
| Undo during a peer's drag | Clobbers their ghost | Undo applies to committed ops only; streams are ephemeral |
| GPU context lost | Blank canvas | Re-create context, re-upload atlas, re-render from scene graph |
| Rotated shape hit test | Wrong selection | Inverse-transform to local space before geometry test |

---

## Summary

Three decisions, in order:

1. **Retained-mode scene graph + canvas/WebGL rendering, never DOM-per-shape.** The 60fps-at-50k-nodes requirement disqualifies the DOM; culling and batching hang off the scene graph naturally.
2. **A spatial index answers the two hot queries.** Hit testing and viewport culling are both "what's near this point/rect" problems — a quadtree makes them O(log n) and shared infrastructure.
3. **Commands for undo, ops for sync — one intent, two projections.** The gesture commits a command with an inverse; the sync layer receives the serialized op. Undo and collaboration never fight each other.

Infinite canvas is just a viewport matrix outside the document — pan/zoom are free and never mutate data.

---

## Real-world comparison

| | Figma | Excalidraw | tldraw |
|---|-------|------------|--------|
| Renderer | WebGL + WASM C++ engine, custom text layout | Canvas2D | Canvas2D |
| Sync | Custom CRDT-inspired multiparty sync | Last-write-wins rooms (simpler tool) | CRDT-based (Yjs-derived) |
| Scene model | Scene graph + instanced GPU draws | Simple scene array | Shape tree + indexes |
| Notable | Culling/LOD at huge file scale | Simplicity as a feature | snapped geometry, arrows |

The Figma-vs-Excalidraw row is the interview soundbite: **scale decides the renderer, not fashion**.

---

## References

**Case studies**

- [How Figma's multiplayer technology works](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/) — Figma engineering on their sync layer.
- [Building a professional design tool on the web](https://www.figma.com/blog/building-a-professional-design-tool-on-the-web/) — Figma on WebGL/WASM rendering decisions.
- Excalidraw's architecture docs — a deliberately simple Canvas2D counterpoint.

**Browser APIs**

- [OffscreenCanvas — MDN](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas) — rendering/geometry in workers.
- [Pointer Events — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events) — unified mouse/pen/touch input for the FSM.

**Related designs on this site**

- [Collaborative editor (Google Docs)](frontend-google-docs.md) — the sync/CRDT foundation reused here.
- [Rich text editor](frontend-rich-text-editor.md) — model-first architecture, same philosophy.
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
