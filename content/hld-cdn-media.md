# CDN & Media Handling — Interview Guide

## Table of Contents
1. [What is a CDN?](#what-is-a-cdn)
2. [Why Use a CDN](#why-use-a-cdn)
3. [How a CDN Works](#how-a-cdn-works)
4. [Caching Headers & TTL](#caching-headers--ttl)
5. [Cache Invalidation](#cache-invalidation)
6. [CDN Architectures](#cdn-architectures)
7. [Push vs Pull CDN](#push-vs-pull-cdn)
8. [Dynamic Content on CDNs](#dynamic-content-on-cdns)
9. [Video Streaming](#video-streaming)
10. [Image & Media Processing Pipeline](#image--media-processing-pipeline)
11. [Uploading Media Safely](#uploading-media-safely)
12. [Designing a Video Platform](#designing-a-video-platform-worked-example)
13. [Interview Questions](#interview-questions)
14. [Quick Reference Card](#quick-reference-card)

---

## What is a CDN?

A **Content Delivery Network (CDN)** is a globally distributed network of **edge servers** that cache and serve content from locations close to the user. Instead of every user hitting your origin server in one region, they hit the nearest edge PoP (Point of Presence).

```mermaid
flowchart LR
    UL["User in London"] --> EL["Edge PoP (London)"]
    UT["User in Tokyo"] --> ET["Edge PoP (Tokyo)"]
    UN["User in NYC"] --> EN["Edge PoP (NYC)"]
    EL -. "only on cache miss" .-> O["Origin (us-east-1)"]
    ET -. "only on cache miss" .-> O
    EN -. "only on cache miss" .-> O
```

**Examples:** Cloudflare, Akamai, Fastly, AWS CloudFront, Google Cloud CDN.

## Why Use a CDN

| Benefit | Explanation |
|---------|-------------|
| **Lower latency** | Content travels a short distance — a London user gets served from London, not Virginia (50ms+ saved) |
| **Offload origin** | The origin only sees cache misses; CDN absorbs the bulk of traffic |
| **DDoS resilience** | CDNs absorb and filter huge attack volumes before they reach origin |
| **Cost** | Bandwidth at the edge is often cheaper than origin egress |
| **Availability** | Even if origin is down, cached content still serves |

### The numbers
```
Without CDN (user in Tokyo, origin in Virginia):
  RTT ≈ 150–200ms per request  · origin handles ALL traffic

With CDN:
  RTT ≈ 10–30ms per request    · origin handles only misses (~5–10% of traffic)
```

---

## How a CDN Works

### The request flow
```mermaid
flowchart TD
    U["User requests https://cdn.example.com/img/logo.png"] --> DNS["DNS (Anycast / geo-DNS)<br/>→ nearest edge PoP"]
    DNS --> E["Edge checks its cache"]
    E -->|"HIT → serve immediately (200, from cache)"| Done["Serve"]
    E -->|"MISS → fetch from origin (pull), store, serve"| O["Origin receives only misses"]
    O --> Done
```

### Key components
| Component | Role |
|-----------|------|
| **PoP (Point of Presence)** | Regional datacenter with caching servers |
| **Edge node** | Caches content; usually an L7 reverse proxy (Nginx/Varnish-like) |
| **Origin** | Your server or object storage (S3) holding the canonical content |
| **Anycast / DNS routing** | Directs users to the nearest/healthiest PoP |
| **Control plane** | Purge/invalidation API, logs, config pushed to edges |

### Hit ratio
```
Cache hit ratio = hits / (hits + misses)
Static assets: 90–99% typical
Personalized pages: much lower (see dynamic content below)
```

---

## Caching Headers & TTL

The origin controls caching via HTTP headers:

| Header | Meaning |
|--------|---------|
| **Cache-Control: max-age=3600** | Cacheable for 1 hour |
| **Cache-Control: no-cache** | Must revalidate before reuse (still caches the metadata) |
| **Cache-Control: no-store** | Never cache (auth pages, private data) |
| **Cache-Control: private** | Cache in browser only, not shared CDN |
| **Cache-Control: s-maxage=3600** | CDN caches 1h, browser uses max-age |
| **ETag** | Validator — revalidate cheaply: "is my copy current?" |
| **Last-Modified** | Time-based validator for conditional requests |
| **Expires** | Legacy absolute expiry date |
| **Vary: Accept-Encoding** | Cache separate copies per content encoding |

### Setting TTLs by content type
| Content | Typical TTL | Notes |
|---------|-------------|-------|
| Fingerprinted JS/CSS (`app.a1b2c3.js`) | 1 year | Immutable — new deploy = new URL |
| Images/thumbnails | 30–365 days | Rarely change |
| HTML pages | 0–60s | Revalidate often |
| API responses | 0–60s or none | If cacheable, short TTL + ETag |
| User-specific data | **never** | Private, not CDN-cacheable |

**The golden rule:** *"Cache everything that's safe to cache for as long as it's safe, and use fingerprinted URLs so a new version is a new URL — then long TTLs never serve stale code."*

---

## Cache Invalidation

The hard problem: how do you remove stale content from thousands of edge nodes?

| Method | How | Speed | Notes |
|--------|-----|-------|-------|
| **URL versioning** | New deploy → new filename (`app.v2.js`) | Instant | The standard — no purge needed |
| **Purge by URL/pattern** | API call: delete `/img/*` | Seconds–minutes | CloudFront: ~seconds; some CDNs minutes |
| **Invalidation tags** | Tag objects (`version=42`), invalidate by tag | Fast | CloudFront cache tags, Fastly surrogate keys |
| **TTL expiry** | Wait it out | Slow (TTL duration) | Fine for "eventually fresh" content |
| **Serve-stale** | Serve old while fetching new (stale-while-revalidate) | Instant for users | Great for pages that are slow to rebuild |

**The invalidation conversation with interviewers:**
> *"I prefer **never invalidating** — fingerprinted URLs make every deploy a brand-new set of assets, so old ones expire naturally. Where invalidation is unavoidable (bug fixes in existing images, updated HTML), I use tag-based purge and accept a seconds-to-minutes propagation window."*

---

## CDN Architectures

### Single origin, global CDN (typical)
```
Origin (S3 + app) ←── CDN (global edges) ←── users worldwide
```
- Simple; origin in one region
- Origin still far from some edges — but only misses pay the distance

### Multi-region origin (advanced)
```mermaid
flowchart LR
    CDA["CDN (Americas)"] --> O1["us-east-1 origin"]
    CDE["CDN (Europe)"] --> O2["eu-west-1 origin"]
    CDA2["CDN (Asia)"] --> O3["ap-south-1 origin"]
```
- Misses are served locally — cold-start latency is low everywhere
- Requires cross-region data replication (DB, storage)

### Origin shield (cost optimization)
```mermaid
flowchart LR
    U["User"] --> E["edge"] --> S["ORIGIN SHIELD<br/>(a single cache in the origin region)"] --> O["origin"]
```
- Edges don't all hit the origin on a cold start; they share one shield cache
- Dramatically reduces origin load on stampedes

---

## Push vs Pull CDN

| | Pull (lazy) | Push (preload) |
|--|-------------|----------------|
| **Flow** | Edge fetches from origin on first request | Origin uploads content to edges proactively |
| **Setup** | Point CDN at origin — done | Build a distribution/upload pipeline |
| **First request** | Slow (cold miss) | Fast (already there) |
| **Storage** | Only what users request | Everything you push |
| **Cost** | Less storage, transfer on demand | Storage on every edge |
| **Use** | Most web content | Predictable large assets, video, software downloads |

**Interview line:** *"I default to pull-through — simple, pays for what's used. I use push for known-large, known-hot files (big videos, installers) where a cold miss at the edge would be brutal."*

---

## Dynamic Content on CDNs

CDNs aren't just for static files — modern edge networks handle dynamic work:

| Technique | What it does |
|-----------|--------------|
| **Edge caching of API responses** | Cacheable GET endpoints cached at the edge (short TTL + ETag) |
| **Edge computing (workers)** | Run logic at the edge: A/B tests, geolocation headers, token checks (Cloudflare Workers, Lambda@Edge) |
| **Personalization at the edge** | HTML shell cached; personalized fragments streamed in |
| **Partial caching / ESI** | Cache static fragments of a page, assemble dynamically |
| **Origin shield + stale-while-revalidate** | Keep dynamic pages fast even during origin rebuild |

**Key concept — cacheable vs private:**
```
GET /api/products        → CDN-cacheable (public, 60s TTL)
GET /api/my-cart         → private (user-specific, no-cache)
GET /checkout            → private (security: never edge-cache)
```

---

## Video Streaming

### Why streaming needs special handling
Video is huge (GBs), must start fast (first frame < 2–5s), and must adapt to network conditions. A 4K movie is ~5–10 GB; a 1-hour 1080p stream is ~3 GB. You cannot ship the whole file to a client.

### Adaptive Bitrate Streaming (ABR)
**HLS / DASH** split video into small segments (2–6s) at multiple bitrates/quality levels. The player picks the best quality for current bandwidth.

```mermaid
flowchart TD
    V["Video file"] --> T["transcode"]
    T --> P1080["1080p → segment-00001.ts, ...<br/>(6s each)"]
    T --> P720["720p → segment-00001.ts, ..."]
    T --> P480["480p → segment-00001.ts, ..."]
    P1080 --> PL["Playlist (.m3u8) lists all qualities"]
    P720 --> PL
    P480 --> PL
    PL --> ABR["player switches mid-stream<br/>480p ── network drop ──▶ 360p<br/>1080p ── fast network ──▶ 2160p"]
```

### The pipeline
```mermaid
flowchart LR
    U["Upload (raw)"] --> O1["Object storage (raw)"]
    O1 --> TQ["Transcode queue (workers, GPU)"]
    TQ --> O2["Object storage (segments at each quality)"]
    O2 --> CDN["CDN (segments + playlists)"]
    CDN --> P["Player (ABR)"]
```

### CDN specifics for video
- **Segments are immutable + fingerprinted** → CDN caches perfectly, no invalidation
- **Prefetch**: when a player fetches segment 5, CDN can prefetch 6–10
- **Byte-range requests**: seek support requires ranged GETs
- **Peak handling**: live events (World Cup) → prewarm edges with popular content (push)

---

## Image & Media Processing Pipeline

A standard interview pattern (thumbnails, profiles, social platforms):

```mermaid
flowchart LR
    U["Upload"] --> B1["S3 raw bucket"]
    B1 --> Q["Queue<br/>(event notification)"] --> W["Workers<br/>(resize, crop, watermark, compress)"]
    W --> B2["S3 processed bucket"] --> CDN["CDN"]
```

| Step | Details |
|------|---------|
| **Normalize** | Strip metadata (EXIF), re-encode, enforce max dimensions |
| **Variant generation** | thumb (100×100), small (320w), medium (640w), large (1280w), original |
| **Formats** | WebP/AVIF modern (smaller), JPEG fallback |
| **Quality** | Compress with perceptual quality target (e.g., 80/100) |
| **Naming** | `original/` + derived: `{key}/{width}w.webp` — derived = cached forever |
| **Storage** | Processed → S3 → CDN; raw kept for re-processing |

**Interview line:** *"I store the original forever, derive every variant through a queue of workers, and serve variants through the CDN with immutable URLs. Re-processing an original is trivial; losing the original is not."*

---

## Uploading Media Safely

### The presigned URL pattern
Server never handles the media bytes (saves bandwidth + avoids upload timeouts):

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant B as S3
    participant Q as Queue
    C->>S: POST /api/upload-request {filename, size, type}
    S->>S: validates (auth, size, type)
    S-->>C: returns presigned S3 PUT URL (expires in 5 min)
    C->>B: PUT file directly to S3 using presigned URL
    B-->>Q: S3 event → processing pipeline
    C->>S: polls GET /api/media/{id} until ready
```

### Upload safety checklist
| Concern | Fix |
|---------|-----|
| Auth | Presigned URLs are scoped + short-lived |
| Size limit | Reject over max at request time; enforce at S3 via POST policy |
| Type validation | Validate MIME; re-encode on processing (kills malware/hidden content) |
| Malware | Scan on processing (ClamAV) before serving |
| Abuse | Rate-limit upload endpoints; quota per user |
| Private media | Signed CDN URLs (CloudFront signed URLs) with expiry |

---

## Designing a Video Platform (worked example)

**Requirements:** users upload videos, others stream them, global audience.

```
1. CLARIFY: 10M DAU, avg 20 min watch/day, 1M uploads/day,
            target start < 3s, mobile + desktop.

2. ESTIMATE:
   Watch time  = 10M × 20 min = 200M min/day
   Avg bitrate ≈ 2 Mbps  →  ~3 GB/hour  →  ~10 PB/day served  (CDN territory!)
   Uploads     = 1M/day × 50 MB avg = 50 TB/day raw ingest

3. DESIGN:
   Upload:   presigned URL → S3 raw → SQS → transcode workers (GPU)
   Transcode: 360p→2160p, HLS segments → S3 processed → CDN
   Playback: CDN → HLS playlists → player (ABR)
   Metadata: Postgres (title, duration) + Elasticsearch (search)
   Analytics: events → Kafka → warehouse

4. DEEP DIVE:
   - Live events: prewarm CDN edges (push), origin shield
   - Popular video: replicate segments across edges, hot-key handling
   - Seek: byte-range requests on CDN
   - DRM/geo-restrictions: signed URLs, token checks at edge
   - Transcode failure: DLQ + retry, fallback to original H.264
```

---

## Interview Questions

### Q1. How does a CDN reduce latency?
By moving content closer to users. Anycast/DNS routes the user to the nearest edge PoP; the edge serves cached content (or fetches once from origin). A user in Tokyo served from Tokyo instead of Virginia saves 100–150ms of round trip — and for static assets that are 90%+ cache hits, the origin is barely involved.

### Q2. What content should be cached on a CDN and for how long?
Static, public, immutable content — fingerprinted JS/CSS (1 year), images (30d+), media segments (forever). HTML gets short TTLs or no-cache with revalidation. Private/user-specific data (carts, account pages, auth) is never CDN-cached. Rule: fingerprint what changes, cache what doesn't.

### Q3. How do you invalidate cached content?
Prefer URL versioning so invalidation isn't needed. When it is: purge by URL/tag (seconds to minutes propagation), or short TTL + ETag revalidation for HTML/APIs. Never rely on purge for correctness-critical content — design with fingerprinted URLs instead.

### Q4. What's the difference between push and pull CDNs?
Pull: edge fetches from origin on first request — simple, stores only what's used, first request is slow. Push: you proactively upload to edges — fast first requests, storage cost everywhere, needs a distribution pipeline. Pull for web content; push for huge predictable assets like video and installers.

### Q5. How does adaptive bitrate streaming work?
Video is transcoded into 6s segments at multiple bitrates (360p–2160p) with a playlist describing them (HLS .m3u8 / DASH .mpd). The player requests segments, measures throughput, and switches quality between segments — giving smooth playback on fluctuating networks. Segments are immutable → perfectly CDN-cacheable.

### Q6. Design the image processing pipeline for a social app.
Upload → validate → S3 raw → event → queue → workers (resize to thumb/small/med/large, strip EXIF, re-encode WebP/AVIF, watermark) → S3 processed → CDN with immutable variant URLs. Originals kept for re-processing. Private images use signed URLs.

### Q7. Why use presigned URLs for uploads?
The app server never touches media bytes: it authenticates the user, validates size/type, and returns a short-lived presigned S3 PUT URL. The client uploads directly to S3. This saves app bandwidth, avoids upload timeouts through the app tier, and keeps authz in one place.

### Q8. How do you handle a viral video that overloads a single edge?
The video's segments are cached at every edge PoP (they're the same immutable objects), so popularity is absorbed globally. If one PoP saturates, DNS/Anycast shifts users to neighboring PoPs. Origin sees near-zero traffic for it. For live events, push/prewarm the content to edges in advance.

---

## Quick Reference Card

```
CDN & MEDIA CHEAT SHEET
────────────────────────────────────────────────────────────
WHY:       latency (nearest edge) · offload origin · DDoS shield
HEADERS:   max-age (cache) · no-cache (revalidate) · no-store (never)
           ETag/Last-Modified validators · s-maxage for CDN
INVALIDATION: prefer fingerprint URLs → purge/tags when forced
PUSH/PULL: pull = lazy+cheap · push = preload for big predictable
VIDEO:     transcode to HLS segments (2–6s, multi-bitrate) → CDN → ABR
IMAGES:    original → queue → variants (WebP/AVIF) → CDN (immutable URLs)
UPLOADS:   presigned URL → direct to S3 → event → processing queue
PRIVATE:   signed CDN URLs · edge token checks · never cache user data
────────────────────────────────────────────────────────────
```
