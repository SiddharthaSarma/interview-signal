# News Feed — Frontend System Design (Facebook-style)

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

Design a social news feed page — an infinitely scrolling, personalized list of posts the user can interact with.

Real-life examples:

- **Facebook/LinkedIn home feed** — mixed post types (text, photos, videos, links), reactions, comments, infinite scroll.
- **X/Twitter timeline** — chronologically or algorithmically ranked posts, fast scroll, inline media.

**Given**: a feed API that returns ranked posts, and a write API for interactions.

**Explicit requirements from the question**:

- Support multiple post types rendered in one list.
- Infinite scroll through an effectively unbounded feed.

---

## Requirements exploration

### Where does ranking happen — client or server?

Server-side. The candidate pool is huge (ML-ranked), the client can't replicate it, and shipping the raw pool would be a massive payload. **The client renders the final order** and pages through it.

### What post types must be supported?

Text, single photo, photo album, video, link/share, poll… and new types will appear. So the feed list must treat posts as **discriminated data** (`{ type, ...payload }`) and dispatch rendering to per-type components — new types slot in without touching the list.

### How is "load more" triggered and paginated?

Infinite scroll via cursor-based pagination. Ask: is the feed **append-only while reading** (yes, typically) — because offset pagination breaks when ranking reorders or posts get inserted mid-session.

### Realtime expectations?

Ask whether new posts should **splice into the scroll position** (jarring, breaks reading position) or appear as a **"N new posts" pill** the user taps to merge. The pill is the standard answer.

### Interactions and their consistency?

Likes/comments should update **optimistically** (perceived latency 0). Ask about failure behavior: rollback + toast, and the API should be idempotent for retries.

### Non-functional requirements to pin down

| Concern | Target |
|---------|--------|
| Time-to-interactive | < 3s on mid-tier mobile; above-the-fold posts first (SSR) |
| Scroll smoothness | 60fps over hundreds of posts → virtualization is mandatory |
| Memory | Bounded — can't retain 10k posts' media nodes |
| Traffic shape | ~100:1 read-heavy → CDN/caching dominate |
| Consistency | Feed staleness acceptable; like counts eventually consistent |

---

## Architecture

```mermaid
flowchart LR
    U["Browser"] -->|"SSR first screen"| Edge["Edge/CDN"]
    U -->|"cursor fetches"| API["Feed API"]
    API --> Rank["Ranking service"]
    U -->|"like/comment"| W["Write API"]
    U <-.->|"new-posts signal"| WS["WebSocket gateway"]
    Media["Media CDN"] -.-> U
```

**Components and responsibilities** (one brain, like the [autocomplete controller](frontend-autocomplete.md)):

- **FeedList (controller)** — owns pagination state (`cursor`, `status`), decides when to fetch (scroll position), merges realtime signals, and exposes feed data to children. All data-flow decisions live here.
- **PostCard (results UI)** — presentational: props in (`post`), events out (`like`, `comment`). Dispatches to `TextBody`/`PhotoBody`/`VideoBody`/`LinkCard` by post type.
- **FeedSentinel** — IntersectionObserver that tells the controller "fetch next when I'm visible".
- **ImpressionTracker** — observes post visibility (50% + 1s) and batches analytics via `sendBeacon`.
- **Client store** — normalized entities + feed id lists (see [Data model](#data-model)).
- **Realtime gateway (server)** — pushes `{ count }` signals only, never post payloads.

**Data flow to narrate**: SSR renders the first page with embedded data → hydration attaches the store → sentinel triggers cursor fetches → user interactions write optimistically and reconcile → websocket signals accumulate a count until the user asks for fresh content.

---

## Data model

### Core state

```js
{
  entities: {
    posts: { p1: { id, type, authorId, text, mediaIds, likeCount, viewerLiked, createdAt } },
    users: { u1: { id, name, avatarUrl } },
  },
  feeds: {
    home: { ids: ['p1', 'p2', …], nextCursor: '…', status: 'idle|loading|error', done: false },
  },
  realtime: { newCount: 0 },
}
```

### Two candidate structures

**Option 1 — append-only array of full post objects**

```js
state = { posts: [{ id: 'p1', …full object… }, { id: 'p2', … }] }
```

✅ Simple; render is a straight `.map()`.
❌ The same post can arrive twice (feed + comments view) → duplicates; a like means finding the item in a 5k-item array and immutably splicing it; re-ranking = re-sorting full objects.

**Option 2 — normalized entities + id lists** (recommended)

✅ Dedupes shared posts; a like is one keyed write (`posts[p1].viewerLiked = true`); feed lists hold cheap references; matches how GraphQL/Relay-style servers ship data.
❌ Slight indirection at render (`ids.map(id => entities.posts[id])`).

### Which to use?

Same rule as autocomplete's cache: short-lived surfaces can tolerate the simple array; a long-lived SPA (a feed page is exactly that) should normalize. Media metadata (`width/height/duration`) travels with entities so layout reserves space before bytes arrive.

---

## Interface definition (API)

### Basic API

| Option | Purpose |
|--------|---------|
| `feedId` | Which feed to render (`home`, `profile/u123`) |
| `pageSize` | Posts per fetch (default ~10) |
| `renderPost` slot/callback | Custom post rendering — same customization spectrum as autocomplete (theming → classes → render slot) |
| Events: `postVisible`, `interact`, `loadMore`, `refresh` | Hooks for analytics and product hooks |

### Advanced API

| Option | Purpose |
|--------|---------|
| `prefetchThreshold` | Scroll fraction that triggers the next fetch (default 0.7) |
| `realtime` | `'off' \| 'badge' \| 'merge'` — badge is the default |
| `impressionSampling` | Track 100% or N% of impressions |
| `retryPolicy` | Exponential backoff config for cursor fetches |
| `cacheTTL` | How long an idle feed stays fresh before SWR revalidation |

### Server API

```
GET /v2/feed?cursor=…&limit=10 → { items: [Post], nextCursor }   // null cursor = end
POST /v1/posts                    // Idempotency-Key for upload retries
POST /v1/posts/:id/like           // { liked: bool }, idempotent
WS  feed.new_posts                // { count } — signal only
```

---

## Optimizations and deep dive

### Pagination and realtime

#### Why cursors: trace the offset bug, don't just assert it

Claim: "offsets break on mutating feeds". Here's the trace that proves it — user has scrolled two pages (offset 20), a new post is inserted at the top:

| t | Event | Offset model | Cursor model |
|---|-------|--------------|--------------|
| 0 | Page 1 fetched (posts 1–10) | offset 0 | cursor C0 |
| 1 | Page 2 fetched (posts 11–20) | offset 10 | cursor C10 |
| 2 | **New post N inserted at top** | — | — |
| 3 | Page 3 requested | offset 20 → returns posts 21–30, but everything shifted: **post 20 appears again** (already seen) | `cursor=C20` → next 10 after post 20, **exactly** |

Every insert shifts offset semantics; the cursor is a stable position marker in the ranked stream. Say the contract out loud: *"the cursor is opaque, the server owns ordering, and the client treats it as a black box token"* — typically `base64(rank + timestamp)` or a keyset condition (`WHERE rank < lastRank`).

#### Realtime: why a badge beats a splice — the merge trace

New posts arriving as payloads, spliced mid-scroll, move content under the user's finger. The intent-gated alternative:

| t | Event | UI action |
|---|-------|-----------|
| 0 | User reading post 45 | Badge shows "3 new posts" (WS signal, count only) |
| 1 | More arrive | Badge → 5 (counter increments, zero layout impact) |
| 2 | User taps badge | Refetch page 1 with fresh cursor |
| 3 | Merge | Dedupe by post id (normalized store), prepend the new ones |
| 4 | Anchor | `scrollTop += heightOf(newPosts)` — the user stays exactly on post 45 |

Real-world anchor: this is exactly X's "N new tweets" pill and Facebook's "New posts" bar — every major feed converged on signal-not-payload, and the trace above is why.

### Performance

#### The 16ms scroll budget — where jank comes from

A 60fps frame = 16ms: input handling (<1ms) → layout (**the killer**) → paint → composite. A feed that renders 5k post nodes pays layout/paint on every scroll tick. Virtualization caps the DOM at the visible window ± buffer, so the render cost becomes **constant regardless of feed length** — that's the whole pitch, and it's worth saying in one sentence.

#### Variable heights + scroll anchoring — the trace that catches everyone

Virtualizing variable-height posts has a bug waiting: an image above the viewport finishes loading with a different height than the placeholder.

| t | Event | Without anchoring | With anchoring |
|---|-------|-------------------|----------------|
| 0 | User at post 45; post 30 above is placeholder (h=200) | — | — |
| 1 | Post 30's image loads (h=340) | Layout shifts +140px → **user's finger jumps** to mid-post-44 | Detect height change above viewport |
| 2 | — | User loses their place | `scrollTop += 140` → pixel-identical view |

Rule: *height changes above the viewport are compensated; below the viewport they're free*. The layout keeps `offsets[]` from metadata (media dimensions ship in the payload), so the delta is arithmetic, not measurement.

#### Memory: the decoded-image math

This is the number that wins the memory discussion: a decoded 1080p bitmap is **1920 × 1080 × 4 bytes ≈ 8.3MB** — and decoded bitmaps are what kill tabs, not the compressed bytes (a 300KB JPEG decodes to 8MB). An hour of scrolling through 50 photos ≈ **400MB+** of decoded bitmaps unless you evict. Mitigations, in the order you'd say them:

1. Virtualization unmounts far-window posts (decoded bitmaps go with them).
2. Videos: `preload="none"` + poster (Chrome's autoplay policy requires muted anyway — cite it).
3. Entity cache is LRU by distance from viewport; cursors make back-scroll refetch correct.

#### First paint: SSR, streaming, and code splitting

Above-the-fold posts are server-rendered (the feed *is* the product — white flash is a bounce); hydrate with the embedded data, no refetch for what's already visible. The video player is a dynamic import that loads when the first video post scrolls near. Hydration gotcha to name: SSR-rendered timestamps ("2h ago") must not recompute during hydration.

### Network

- **Prefetch at ~70% scroll**: the next page should land before the sentinel is visible — a 300ms p95 fetch vs ~2s to scroll the remaining 30% is comfortable margin.
- **Partial pages are poison**: don't append a half-fetched page (a cursor page that errored mid-transfer); either complete it or discard and refetch — appending 6 of 10 posts silently corrupts the cursor chain.
- **SWR reconcile trace**: refocus → revalidate → the server re-ranked: reconcile **by post id** (the normalized store), keep the viewport anchored, and apply the new order to *subsequent* pages — mid-session reorder would visually teleport posts the user already has context for.

### Interactions

#### Optimistic like — in code (the 10 lines they'll ask for)

```js
function toggleLike(postId) {
  const post = entities.posts[postId];
  const next = !post.viewerLiked;
  patch(postId, { viewerLiked: next, likeCount: post.likeCount + (next ? 1 : -1), pending: true });
  api.like(postId, next).then(
    () => patch(postId, { pending: false }),                          // reconcile
    () => {                                                           // rollback + toast
      patch(postId, { viewerLiked: !next, likeCount: post.likeCount, pending: false });
      toast('Could not save. Try again.');
    }
  );
}
```

#### Deep Dive: Post Composer with Image Upload Pipeline

Publishing posts with images introduces severe frontend challenges: slow mobile network connections, browser memory crashes during canvas resizing, and jarring layout shifts.

##### 1. Client-Side Pre-Upload Image Compression
Modern phone cameras take $12\text{MP} - 48\text{MP}$ images resulting in $4\text{MB} - 15\text{MB}$ files. Uploading raw files over mobile 4G/LTE wastes battery and causes frequent timeouts.
- **Client Compression Strategy**: Before upload, pass the image file through `createImageBitmap()` or `OffscreenCanvas` in a Web Worker:
  - Downscale image maximum width/height to $1600\text{px}$.
  - Convert to `image/webp` at `quality: 0.82`.
  - Typical file reduction: $6.5\text{MB} \rightarrow 380\text{KB}$ (**$94\%$ bandwidth savings**).
- **Web Worker Offloading**: Image compression is CPU-intensive. Resizing on the main thread freezes scroll frames; always compress in a dedicated Web Worker.

##### 2. Direct-to-Storage Upload with Real Progress Tracking
Standard `fetch()` does not expose upload progress events. Use `XMLHttpRequest` or `fetch` with `ReadableStream` to power the progress bar:

```typescript
// 1. Request pre-signed URL
const { uploadUrl, mediaId } = await api.getPresignedUrl({
  mimeType: compressedBlob.type,
  size: compressedBlob.size,
});

// 2. Direct binary PUT to S3 / GCS
await new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  xhr.open('PUT', uploadUrl);
  xhr.setRequestHeader('Content-Type', compressedBlob.type);
  xhr.upload.onprogress = (e) => {
    if (e.lengthComputable) {
      const percent = Math.round((e.loaded / e.total) * 100);
      updateComposerProgress(percent);
    }
  };
  xhr.onload = () => (xhr.status === 200 ? resolve(xhr.response) : reject(xhr.statusText));
  xhr.onerror = reject;
  xhr.send(compressedBlob);
});
```

##### 3. Optimistic Feed Insertion & Blob URL Swap
- When the user taps **Publish**, immediately insert a draft post into the normalized store `entities.posts` with:
  - `status: 'uploading'`
  - `previewUrl: URL.createObjectURL(compressedBlob)` (instant local preview, zero latency!)
- The new post immediately mounts at the top of the feed with an inline progress ring.
- Once S3 confirms the upload and `POST /api/v1/posts` succeeds, swap `previewUrl` with the CDN URL and call `URL.revokeObjectURL()` to prevent browser memory leaks.

The details that matter: `pending` flag (block double-taps or queue them), idempotent API (retries are safe), and reconciliation **by entity id** — possible only because the store is normalized.

### User experience

- **Skeletons from metadata** — aspect-ratio-correct placeholder boxes (dimensions ship in the payload), not generic spinners: zero CLS plus perceived speed.
- **Pull-to-refresh** on mobile; the "N new posts" pill on desktop — same merge path (trace above).
- **Failure keeps the feed usable** — an error banner replaces the sentinel; rendered posts stay interactive.
- **Timestamps and counts** must not recompute per frame (`likeCount` reads from the store, formatted values memoized).

### Accessibility

- Landmarks: the feed is a `feed` landmark, each post an `article` with `aria-label` ("Post by Maria, 2 hours ago").
- The new-posts pill is a polite `aria-live` region; tapping it must **not** steal focus — the user's context survives the merge.
- Virtualization must preserve **logical DOM order** matching visual order, so keyboard/SR users traverse posts 1, 2, 3 — not window order.
- Load-more inserts content *after* the current reading position; nothing above the focus point changes (the anchoring rule doubles as an a11y rule).

---

## Driving the interview

### 45-minute plan

| Minutes | Stage | Goal |
|---------|-------|------|
| 0–4 | Requirements | Ranking server-side? Post types? Realtime badge vs splice? Pagination style? |
| 4–10 | Architecture | Component tree; narrate one scroll's worth of data flow |
| 10–16 | Data model | Normalized entities vs array — with the like-update consequence |
| 16–21 | Interface | Feed API cursor contract, component slots, WS signal |
| 21–31 | Deep dive #1: virtualization | 16ms budget → variable-height anchoring trace → decoded-image math |
| 31–38 | Deep dive #2: pagination + realtime | Offset-bug trace → cursor contract → merge trace |
| 38–42 | Flex | Optimistic like code, or a11y of infinite feeds |
| 42–45 | Wrap | Edge-case scan + 3-decision summary |

### Follow-up chains

**Chain A — virtualization**: "60fps over 10k posts?" → virtualize → "different heights?" → metadata + offset map → "image above loads taller?" → scroll anchoring → "anchor breaks with fast scroll?" → clamp corrections + fallback to nearest-stable post.

**Chain B — pagination correctness**: "offset vs cursor?" → trace the dup → "what if ranking changes mid-session?" → pages already delivered are frozen; new cursors see new ranking → "deep link to post 500?" → server resolves its cursor neighborhood, client renders window around it → "deleted post mid-scroll?" → tombstone or splice with anchor compensation.

**Chain C — realtime**: "full posts over WS?" → signal-not-payload → "badge taps while offline?" → queue the intent, merge on reconnect → "two devices, same account?" → last-write-wins per interaction; feed order re-syncs on refresh.

**Chain D — memory**: "hour-long session?" → LRU entities + DOM recycling → "how far back can the user scroll?" → cursors refetch; keep ~10 screens → "Videos?" → `preload=none`, detach on exit, capped concurrent decodes.

### Edge-case inventory

| Scenario | Naive behavior | Mitigation |
|----------|----------------|------------|
| Same post in two cursor pages (rank shifted) | Duplicate card | Dedupe by id on append (normalized store) |
| Deleted/blocked post mid-scroll | Dead card or crash | Tombstone ("post unavailable") or splice + anchor |
| Scroll-to-top after long session | Refetch everything | Keep ~10 screens cached; refetch page 1, reconcile by id |
| Deep link to post N | Can't reach it | Server resolves cursor neighborhood → render window around N |
| Video autoplay | Blocked by browser | `muted` + `playsinline`; play on intersection, pause off-screen |
| Orientation change | Relayout chaos | Recompute window; anchors restore reading position |
| Slow network | Blank sentinels | Placeholder boxes from metadata + prefetch; error banner on failure |
| Feed refetch returns reordered posts | Posts teleport | Freeze delivered pages; new order applies to fresh pages only |

---

## Summary

Three decisions to present, in order:

1. **The server ranks; the client pages with opaque cursors.** Ranking is backend ML; cursor pagination survives a mutating feed where offsets don't.
2. **Normalize the client store around post entities.** Dedupes shared posts, makes interactions O(1) writes, and mirrors how the server's API is shaped — the same call as autocomplete's normalized cache, at app scale.
3. **Virtualize rendering and bound memory.** Feed length is unbounded; windowed rendering + metadata-driven layout + LRU entity eviction keep 60fps and a flat memory profile for hour-long sessions.

Realtime is a badge, not a splice — user intent controls when the feed changes shape.

---

## Real-world comparison

| | Facebook | X (Twitter) | LinkedIn |
|---|----------|-------------|----------|
| Feed ranking | Server (ML), GraphQL cursor pages | Server, cursor pages | Server, cursor pages |
| Client store | Normalized (Relay-style) record store | Normalized (Redux/Flux-style) | Normalized store |
| New content | "New posts" pill / story rail | "N new posts" pill | New-post card |
| Rendering | Virtualized (React Native-inspired list work) | Virtualized timeline | Virtualized feed |

The pattern is remarkably consistent: server-ranked cursors + normalized store + virtualized list + intent-gated realtime. That consistency *is* the interview answer.

---

## References

**Case studies**

- [The Life of a Typeahead Query](https://engineering.fb.com/2010/05/17/web/the-life-of-a-typeahead-query/) — Facebook engineering (normalized store thinking at scale).

**Related designs on this site**

- [Autocomplete](frontend-autocomplete.md) — the controller + query-keyed cache pattern this page scales up.
- [Pinterest grid](frontend-pinterest.md) — virtualizing variable-height content (masonry variant).
- [RADIO framework](hld-radio-framework.md) — the structure this page follows.
