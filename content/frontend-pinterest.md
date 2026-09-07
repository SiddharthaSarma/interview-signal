# Pinterest-style Masonry Grid — Frontend System Design

Follows the RADIO flow — Requirements exploration → Architecture → Data model → Interface → Optimizations and deep dive (see the [RADIO framework for Frontend](frontend-radio-framework.md)).

## Table of Contents
1. [Question](#question)
2. [Requirements exploration](#requirements-exploration)
3. [Architecture](#architecture)
4. [Data model](#data-model)
5. [Interface definition (API)](#interface-definition-api)
6. [Optimizations and deep dive](#optimizations-and-deep-dive)
7. [Summary](#summary)
8. [References](#references)

---

## Question

Design a masonry image grid page — variable-height cards packed into responsive columns with infinite scrolling.

Real-life examples:

- **Pinterest boards and home grid** — the canonical masonry feed with save/hover actions.
- **Google Images / Unsplash** — image-dense grids where layout stability matters.

**Given**: an API that can return image metadata (including dimensions) and a CDN that can resize images on the fly.

**Explicit requirements from the question**:

- Variable-height cards, no row gaps (masonry).
- Infinite scroll over thousands of items.

---

## Requirements exploration

### How do we know each card's height before its image loads?

The defining question. If layout waits for images, every load reflows the page (layout shift, jank, scroll jumps). Answer: the API **ships intrinsic `width`/`height`** per pin; layout is computed from metadata, and images fill pre-sized boxes.

### How many columns and how do they respond to resize?

Column count = `floor(containerWidth / idealColumnWidth)` (Pinterest uses ~236px ideals). Resize recomputes and **re-layouts from metadata** — cheap, because no image decoding is involved.

### What interactions are required?

Save to board (with picker), like, share, hover overlay actions (desktop), long-press context (mobile). Hover-only affordances need touch equivalents.

### Infinite scroll or pagination?

Infinite scroll via cursor — same reasoning as the [news feed](frontend-newsfeed.md): content churns, offsets duplicate/skip.

### Non-functional requirements to pin down

| Concern | Target |
|---------|--------|
| Scroll | 60fps at 5,000+ cards → virtualization mandatory |
| Layout stability | **Zero CLS** — heights known before images load |
| Image delivery | Correct resolution per column width, progressive loading |
| Memory | Bounded DOM + bounded decoded-image cache |
| SSR | First viewport server-rendered |

---

## Architecture

```mermaid
flowchart LR
    API["Feed API<br/>pins + width/height"] --> G["Grid controller"]
    G --> L["Layout engine<br/>shortest-column placement"]
    L --> W["Windowed renderer<br/>absolute-positioned cards"]
    W --> S["Sentinel<br/>IntersectionObserver"]
    CDN["Image CDN<br/>resize to column width"] -.-> W
```

**Components and responsibilities**:

- **Grid controller** — measures container width, picks column count, invokes the layout engine, owns the render window. All layout decisions flow through it.
- **Layout engine** — a **pure function**: `(items with metadata, containerWidth) → positions {x, y, w, h} + totalHeight`. No side effects, trivially testable, re-runs on resize.
- **Windowed renderer** — renders only cards intersecting the viewport ± buffer, absolutely positioned in one scroll container.
- **Sentinel** — IntersectionObserver at the bottom tells the controller to fetch the next cursor page.
- **PinCard** — presentational: aspect-ratio box, LQIP placeholder, image, hover actions.

**Data flow to narrate**: fetch page → layout engine assigns each pin to the currently-shortest column and emits positions → window renderer mounts visible cards → images load into pre-sized boxes (no reflow) → sentinel prefetches the next page.

---

## Data model

### Core state (TypeScript & Object Structure)

```typescript
export interface Pin {
  id: string;
  imageUrl: string;
  width: number;
  height: number;
  title: string;
  saved: boolean;
}

export interface PinPosition {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MasonryGridState {
  entities: {
    pins: Record<string, Pin>;
  };
  grid: {
    ids: string[];
    nextCursor: string | null;
    columnCount: number;
    columnWidth: number;
    gutter: number;
    positions: Record<string, PinPosition>; // derived — recomputed on resize/new items only
    totalHeight: number;
  };
}
```

```javascript
// Example normalized runtime state
const state = {
  entities: {
    pins: {
      'pin_1': { id: 'pin_1', imageUrl: 'https://cdn.example.com/p1.jpg', width: 600, height: 800, title: 'Nordic Interior', saved: false },
      'pin_2': { id: 'pin_2', imageUrl: 'https://cdn.example.com/p2.jpg', width: 600, height: 400, title: 'Coffee Roast Guide', saved: true }
    }
  },
  grid: {
    ids: ['pin_1', 'pin_2'],
    nextCursor: 'cursor_page_2',
    columnCount: 4,
    columnWidth: 236,
    gutter: 16,
    positions: {
      'pin_1': { id: 'pin_1', x: 0, y: 0, width: 236, height: 315 },
      'pin_2': { id: 'pin_2', x: 252, y: 0, width: 236, height: 157 }
    },
    totalHeight: 12480,
  },
};
```

### Layout source: two candidates

**Option 1 — measure on image load** (CSS columns / `onload` measurement)

✅ Works when the API has no dimensions.
❌ Every image load reflows the grid → CLS, scroll jumps, relayout storms. CSS `columns` also breaks item order and makes virtualization impossible.

**Option 2 — metadata-driven layout** (recommended)

✅ Deterministic positions before any bytes arrive; zero CLS; layout is a pure cheap function; virtualization just filters positions by y-range.
❌ Requires the API contract to include dimensions (a one-time server change).

### Which to use?

Option 2 — and if dimensions are genuinely unavailable, render a **fixed aspect-ratio placeholder** (16:10 default) so layout stays stable, accepting occasional letterboxing. Never let image bytes drive layout.

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `items` | Pins (must include `width`/`height`) |
| `idealColumnWidth` | Column sizing target (~236px) |
| `#item` slot | Card rendering — full customization via scoped slot (same IoC spectrum as autocomplete) |
| `@load-more` | Fires when the sentinel approaches |

### Advanced API

| Option | Purpose |
|--------|---------|
| `bufferPx` | Extra render distance above/below viewport (default ~800px) |
| `resizeDebounceMs` | Relayout debounce on container resize |
| `scrollAnchor` | Restore strategy after relayout |
| `networkAware` | Adapt image quality/limits via `navigator.connection` |
| `placeholderRatio` | Fallback aspect ratio when dimensions are missing |

### Server API

```http
GET /v1/pins?cursor=cursor_page_1&limit=25 HTTP/1.1
Host: api.example.com
```

Response payload:
```json
{
  "items": [
    {
      "id": "pin_1",
      "title": "Minimalist Studio",
      "imageUrl": "https://cdn.example.com/pin_1.jpg",
      "width": 800,
      "height": 1200
    }
  ],
  "nextCursor": "cursor_page_2"
}
```

**Dimensions in the payload are the contract** — the single most important line in this design.

---

## Optimizations and deep dive

### Performance

#### The layout engine, step by step (the whiteboard moment)

Concrete numbers beat adjectives. Container width 984px, `idealColumnWidth` 236, gutter 16:

- `columnCount = floor(984 / 236) = 4`
- `columnWidth = (984 − 3×16) / 4 = 234`

Five pins arrive with metadata heights (at width 234): P1=200, P2=300, P3=150, P4=250, P5=220. Shortest-column placement, trace it:

| Pin | Column heights before | Goes to | Heights after |
|-----|----------------------|---------|---------------|
| P1 | [0, 0, 0, 0] | col 0 | [200, 0, 0, 0] |
| P2 | [200, 0, 0, 0] | col 1 | [200, 300, 0, 0] |
| P3 | [200, 300, 0, 0] | col 2 | [200, 300, 150, 0] |
| P4 | [200, 300, 150, 0] | col 3 | [200, 300, 150, 250] |
| P5 | [200, 300, 150, 250] | col 2 (150 is shortest) | [200, 300, 370, 250] |

`totalHeight = max(colHeights) = 370`, every position `{x, y}` is now known **before a single image byte arrives**. Deterministic, O(n), no measurement — that's the walkthrough the interviewer wants to see.

##### Layout engine implementation in TypeScript

```typescript
interface PinItem {
  id: string;
  width: number;
  height: number;
}

interface PinPosition {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MasonryLayoutResult {
  positions: Record<string, PinPosition>;
  columnHeights: number[];
  totalHeight: number;
}

/**
 * Pure layout function: maps items with metadata to absolute coordinates.
 * Time complexity: O(N * columnCount), memory: O(N).
 */
function computeMasonryLayout(
  items: PinItem[],
  containerWidth: number,
  idealColumnWidth = 236,
  gutter = 16
): MasonryLayoutResult {
  const columnCount = Math.max(1, Math.floor((containerWidth + gutter) / (idealColumnWidth + gutter)));
  const columnWidth = Math.floor((containerWidth - (columnCount - 1) * gutter) / columnCount);
  const columnHeights = new Array(columnCount).fill(0);
  const positions: Record<string, PinPosition> = {};

  for (const item of items) {
    // 1. Find the column with the minimum height
    let shortestCol = 0;
    for (let c = 1; c < columnCount; c++) {
      if (columnHeights[c] < columnHeights[shortestCol]) {
        shortestCol = c;
      }
    }

    // 2. Compute proportional card height based on intrinsic aspect ratio (zero CLS)
    const scaledHeight = Math.round((item.height / item.width) * columnWidth);
    const x = shortestCol * (columnWidth + gutter);
    const y = columnHeights[shortestCol];

    positions[item.id] = { id: item.id, x, y, width: columnWidth, height: scaledHeight };
    columnHeights[shortestCol] += scaledHeight + gutter;
  }

  const totalHeight = Math.max(0, ...columnHeights);
  return { positions, columnHeights, totalHeight };
}
```

#### Windowing: the y-range query

Masonry isn't a flat list — virtualization runs over the layout's **offset map**. Scroll to y=3000 with an 800px viewport and 800px buffer: binary-search the offsets for the range [2200, 4600], render only those pins, absolutely positioned in one scroll container. **Columns are a placement concept, not DOM structure** — the DOM is a flat, position-styled set of cards. Scroll never triggers layout; it only moves the window (binary search over sorted offsets = O(log n)).

```typescript
/**
 * Windowed slice: calculates visible pins within viewport bounds plus buffer.
 */
function getVisiblePins(
  positions: Record<string, PinPosition>,
  scrollTop: number,
  viewportHeight: number,
  bufferPx = 800
): PinPosition[] {
  const renderTop = Math.max(0, scrollTop - bufferPx);
  const renderBottom = scrollTop + viewportHeight + bufferPx;
  const visible: PinPosition[] = [];

  for (const id in positions) {
    const pos = positions[id];
    const cardBottom = pos.y + pos.height;
    // Intersects render window?
    if (cardBottom >= renderTop && pos.y <= renderBottom) {
      visible.push(pos);
    }
  }

  return visible;
}
```

#### Scroll anchoring on relayout — the resize trace

Resize 4 → 6 columns: every position changes, `totalHeight` shrinks:

| t | Event | Without anchor | With anchor |
|---|-------|----------------|-------------|
| 0 | User viewing P17 at viewport top | — | Remember anchor pin = P17, its offset within the viewport |
| 1 | Relayout (pure function, ms-fast — no image involvement) | Scroll position points at *different content* | `scrollTop = newPos(P17) − viewportOffset` |
| 2 | — | User is lost mid-grid | Pixel-stable view of P17 |

```typescript
/**
 * Re-anchors viewport scroll on resize so the user remains anchored to the same pin.
 */
function anchorScrollOnResize(
  prevPositions: Record<string, PinPosition>,
  nextPositions: Record<string, PinPosition>,
  currentScrollTop: number
): number {
  // 1. Identify pin nearest to the current top of viewport
  let anchorPinId: string | null = null;
  let minDistance = Infinity;

  for (const id in prevPositions) {
    const dist = Math.abs(prevPositions[id].y - currentScrollTop);
    if (dist < minDistance) {
      minDistance = dist;
      anchorPinId = id;
    }
  }

  if (!anchorPinId || !nextPositions[anchorPinId]) {
    return currentScrollTop;
  }

  // 2. Recompute scroll position relative to anchor pin's new Y position
  const viewportOffset = currentScrollTop - prevPositions[anchorPinId].y;
  return Math.max(0, nextPositions[anchorPinId].y + viewportOffset);
}
```

### Images

#### The pipeline: bytes → paint, stage by stage

1. **Metadata reserves the box** — `aspect-ratio: w/h` from the API payload; layout never waits.
2. **LQIP/blurhash placeholder** — a ~30-byte blur string decodes to an instant structure preview (real-world: Pinterest/Unsplash both ship these).
3. **CDN resize to column width** — request `w=236`, and `srcset` 236/472 for DPR 1/2. Never desktop bytes on a phone.
4. **`img.decode()` before swapping in** — decode off the paint path; swapping a not-yet-decoded image causes the exact jank you were avoiding:

```javascript
async function loadAndDecodeImage(src) {
  const img = new Image();
  img.src = src;
  // Decode off the main thread before inserting into the DOM
  if ('decode' in img) {
    await img.decode();
  }
  return img;
}
```

5. **Progressive JPEG/AVIF** — the image refines instead of popping.

**The decoded-size arithmetic** (same weapon as the feed's memory math): the *compressed* image is what the network sees, the *decoded bitmap* is what memory sees. A 236×300 card ≈ **283KB decoded**; a 1080-wide image crammed into that same 236px column ≈ **5.9MB decoded** — 20× the memory for identical on-screen pixels. This is why "resize at the CDN" is a memory optimization, not just a bandwidth one.

#### Lazy loading and decode discipline

Native `loading="lazy"` + IntersectionObserver for below-fold images (IO also drives prefetch of the *next cursor page* at ~60% scroll). Cap concurrent decodes on mobile — decode bursts are a main-thread hazard.

### User experience

- **Hover/touch parity** — desktop hover overlays (save, like) need touch equivalents (long-press menu or always-visible save button). "It works on hover" is the classic mobile-only-tested failure.
- **Skeletons mirror reality** — aspect-correct boxes from metadata, in masonry positions, not a generic spinner grid: the layout users see while loading *is* the layout they'll get.
- **Session continuity** — cursors + the entity store mean an hour-long scroll costs bounded memory (recycle far-window DOM, LRU entities by viewport distance) and back-scroll refetches transparently.

### Accessibility

- The grid is semantically a **list of articles** (`ul/li` or feed roles) — visual columns are presentation; DOM order is logical item order. Focus must follow item order (P1, P2, P3…), not visual column order.
- `alt` text on every pin (or `alt=""` when the title text is adjacent and sufficient).
- Hover-revealed actions must be **keyboard-reachable** (focus-within shows the overlay) with accessible names ("Save to board", not an icon alone).
- Announce page loads politely ("25 new pins") so SR users know infinite scroll did something.

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–4 | Requirements | Dimensions in payload? Columns? Hover/touch? Infinite scroll? |
| 4–10 | Architecture | Components + **the layout engine as a pure function** |
| 10–16 | Data model | Metadata-driven layout vs measure-on-load (the CLS argument) |
| 16–21 | Interface | Items + slot contract; `width/height` is *the* API requirement |
| 21–31 | Deep dive #1: layout + windowing | The placement trace + y-range query + resize anchor |
| 31–38 | Deep dive #2: images | Pipeline stages + decoded-size math |
| 38–42 | Flex | A11y of grids, or touch parity |
| 42–45 | Wrap | Edge cases + summary |

### Follow-up chains

**Chain A — layout**: "How are items placed?" → shortest column (show the trace) → "image loads taller than the metadata said?" → trust the contract; clamp pathological ratios + anchor → "container resizes?" → pure relayout, ms-cheap, anchor restore → "why not CSS columns?" → breaks item order + can't virtualize.

**Chain B — scale**: "100k pins in a session?" → windowing + DOM recycling → "memory over time?" → LRU entities by viewport distance → "fast scroll-up?" → cursors refetch transparently → "scrollbar accuracy?" → totalHeight is known exactly from the offset map — the scrollbar is honest, no fake heights.

**Chain C — images**: "zero CLS?" → metadata boxes → "slow connection?" → LQIP + progressive + prefetch → "retina screens?" → srcset 2x from CDN → "decode jank when images pop in?" → `img.decode()` before swap → "20 similar images decode at once?" → cap concurrency.

### Edge-case inventory

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| API missing width/height | CLS everywhere | Fallback placeholder ratio + letterbox |
| Panorama images (1:8 aspect) | Enormous cards dominate columns | Clamp aspect ratio (Pinterest clamps panoramas — real-world) |
| Duplicate pin across cursor pages | Repeated card | Dedupe by id on append |
| Broken image URL | Empty box | Error placeholder card with retry |
| Very tall viewport (TV/kiosk) | Window covers everything | Cap buffer; page the sentinel logic |
| Hover-only save on touch | Unusable on mobile | Long-press menu / always-visible save |
| Resize mid-scroll | Position lost | Anchor pin restore (trace above) |
| Keyboard user hits pin 900 | Tab through 900 stops | Roving focus within window + skip links; load-more on focus reaching sentinel |

---

## Summary

Three decisions, in order:

1. **Layout is a pure function of API-shipped metadata.** `width`/`height` in the payload is what makes zero-CLS masonry, instant resize, and testable layout possible — image bytes never drive layout.
2. **Virtualize by y-range over the layout's height map.** One absolutely-positioned scroll container; columns are placement, not DOM. This keeps 60fps and bounded memory at 5k+ items.
3. **Images are a CDN problem, not a layout problem.** Resize to column width, LQIP for perceived speed, lazy-decode before swap.

Everything else — save flows, hover/touch parity, a11y roles — composes on top of these three.

---

## References

**Case studies**

- Pinterest engineering has published extensively on virtualized masonry ("Supporting 60fps scrolling", grid virtualization) — the reference implementation of this design.

**Browser APIs**

- [Intersection Observer — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API) — sentinel + impression tracking.
- [content-visibility — MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/content-visibility) — render-skipping for near-window cards.

**Related designs on this site**

- [News feed](frontend-newsfeed.md) — cursor pagination + normalized entities, the non-masonry sibling.
- [Autocomplete](frontend-autocomplete.md) — the component API/customization spectrum reused here.
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
