# Real-World Design: Photo Sharing & Feed Platform (Instagram)

Instagram is a photo-first social platform: users upload high-resolution images, follow accounts, scroll a photo feed, browse profile grids, discover through likes/comments and Explore, and manage private audiences. Unlike the text-first home feed in [News Feed](hld-design-news-feed.md), the differentiator here is the **photo lifecycle** — resumable mobile ingestion, moderation, derivative generation, profile ownership, engagement and discovery. The home-feed ranking mechanics are developed there; this note treats the photo as the primary asset and designs the services that create, authorize, serve and find it.

## 1. Problem Statement, Actors & Scope

The platform must ingest 100M photos/day from unreliable mobile networks, turn each into globally deliverable derivatives, and serve 10B photo views/day without exposing private, blocked or moderated media. Reads dominate writes by roughly 100:1, but fan-out, counters and moderation create substantial asynchronous write amplification.

### Actors and stakeholders

- **Users and authors:** upload, caption, set audience, like, comment, follow, block, report, delete.
- **Private accounts and their followers:** approval-gated access to posts, grids and media bytes.
- **Trust, safety and compliance operators:** review reports, enforce takedowns, handle copyright notices and data-subject requests.
- **Platform operations/SRE:** capacity, SLOs, incident response, regional failover.
- **Third parties:** copyright holders, abuse tiplines, CDN and cloud providers, push providers.

### Core use cases

- Upload and publish a photo from mobile or web, including resuming after a dropped connection.
- Read a cursor-paginated feed of followed authors, and a profile grid of a user's posts.
- Like/unlike, comment and reply; see counts and receive notifications for engagement.
- Search by username or hashtag, and browse Explore recommendations.
- Manage private accounts, follow requests, blocking, reports, deletion and account erasure.
- Moderators quarantine or remove NSFW, malware or copyright-infringing content.

### In scope

Resumable upload and publish, asynchronous processing and moderation, feed and profile grid, likes/comments with counters and notifications, username/hashtag search, Explore at a high level, private-account and blocking authorization, deletion/erasure, and media delivery via CDN.

### Out of scope

Stories and Reels/live video (including short-lived video posts), direct messaging, shopping/ads, long-form video transcoding, end-to-end encryption, and a fully real-time trending/search index. These would change the media pipeline and ephemeral-storage model and are separate designs.

### Assumptions and constraints

- **Assumption:** 500M DAU, 100M photos uploaded/day, 20 photo views/user/day, 4 feed opens/user/day, peak factor 2×, and 25–30% annual growth.
- **Assumption:** 5% of photo views become likes, 1% become comments, 10% of views open comments, each user performs one search/day and views two profile grids/day.
- **Assumption:** raw photo averages 2MB; three derivatives average 300KB total; average delivered image per view is 100KB; CDN edge hit ratio is 98% (Target).
- **Constraint:** media durability for the source of truth is 11 nines; raw originals are retained for the post lifetime so the platform can satisfy that claim and reprocess derivatives.
- **Constraint:** mobile-first experience; users may be on lossy 3G/4G. Privacy obligations are assumed to include GDPR/CCPA-like erasure/access and copyright notice-and-takedown regimes; this is an organizational requirement, not a legal claim.
- **Constraint:** writes are served from a home region per user; reads may be served from any region.

## 2. Functional Requirements

- **FR1 (P0) Photo upload and publish.** An authenticated user uploads a photo from mobile or web with caption, hashtags and audience. An interrupted upload resumes without re-sending acknowledged parts, and retried finalization/publish creates exactly one post. Acceptance: resume after a mid-chunk disconnect and duplicate retries both yield one post with the original photo.
- **FR2 (P0) Home feed.** A user scrolls a cursor-paginated feed of followed accounts plus their own posts, with no gaps or duplicates in a normal session. New posts and visibility changes appear within the bounds in section 3. Acceptance: paging a stable feed reproduces each post once; a blocked or deleted account disappears within the bound.
- **FR3 (P0) Profile grid and ownership.** Anyone permitted by privacy policy can view a user's chronological photo grid; the owner can page their own grid, edit captions and delete posts. Acceptance: private grids require an approved relationship; deleted posts vanish from the grid and direct lookup.
- **FR4 (P0) Likes, comments and counts.** A user can like/unlike and comment/reply. A like is stored once per (user, post) under retries; counts are eventually consistent; comments are paginated and can be deleted by their author. Acceptance: repeated like/unlike requests do not corrupt membership or double-count; counts converge to the source rows.
- **FR5 (P0) Privacy, follow approvals and blocking.** Private accounts require approval before a follow is effective. Blocking prevents following, viewing posts/media, commenting and notifications in both directions; unfollow and revocation take effect within the bound. Acceptance: an unapproved or blocked viewer cannot retrieve metadata or media bytes.
- **FR6 (P0) Moderation, reporting and takedown.** Users can report content; automated and operator review can quarantine or remove NSFW, abusive, malware or copyright-infringing media. Removed media stops being served and disappears from feed, grids and search within the bound. Acceptance: a takedown is enforced across all read paths and is auditable.
- **FR7 (P1) Search and discovery.** Users can search usernames and hashtags/captions and browse Explore recommendations. New public content becomes searchable within the index SLO; removed or blocked content is filtered. Acceptance: search results obey privacy and moderation state even while the index is catching up.
- **FR8 (P1) Engagement notifications.** Authors receive notifications for likes, comments and follow requests/approvals, deduplicated and aggregated for popular posts; blocked or muted actors generate none. Acceptance: one like produces at most one notification per recipient and blocked interactions produce none.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Feed/API and media read availability | 99.99% monthly | A social feed is a daily habit; media reads are CDN-served. |
| Feed latency | Server-side feed read | p95 ≤ 200 ms, p99 ≤ 400 ms | Mobile scroll needs fast first page; ranking/fallback must fit the budget. |
| Media delivery latency | First image byte at edge | p95 ≤ 100 ms | Progressive placeholder covers the rest; slow first byte destroys perceived speed. |
| Upload/publish latency | Init, resume, complete, publish API | p95 ≤ 300 ms | Binary transfer is off the API path; metadata must be fast. |
| Media processing | Derivative ready (before moderation verdict) | p95 ≤ 30 s | Users expect their post to render while moderation runs. |
| Engagement latency | Like/unlike and comment write | p95 ≤ 300 ms | Interaction should feel local; counts may converge later. |
| Search/profile latency | Search / profile grid | p95 ≤ 300 ms / p95 ≤ 200 ms | Discovery and profile reads are browse paths. |
| Throughput | Peak photo views, uploads, likes, comments, searches | 231k views/s, 2.5k uploads/s, 11.6k likes/s, 2.3k comments/s, 11.6k searches/s | Sized in section 4; read path must be cache/CDN-first. |
| Scalability | Tested headroom | 10× traffic without redesign | Avoid a rewrite before the next product cycle. |
| Durability | Media source of truth; metadata RPO | 11 nines; metadata RPO ≤ 5 min | Photos are user-generated memories; raw is the reprocessing source. |
| Post visibility/freshness | Own post; follower post; revoke/takedown | Own ≤ 2 s; follower ≤ 5 s p95; read-time authorization ≤ 5 s, object/CDN purge ≤ 60 s | Bounded eventual consistency is acceptable; unauthorized bytes are not. |
| Count/search freshness | Counters, index, Explore features | Counts p95 ≤ 5 s/p99 ≤ 60 s; index p95 ≤ 2 min/p99 ≤ 5 min; Explore features ≤ 1 h | Derived views may lag; source writes stay correct. |
| Security & privacy | Private bytes, EXIF, encryption | Private access only via viewer-scoped short-lived authorization; EXIF/GPS removed before public serving; TLS in transit and encryption at rest | Location and private media are high-risk assets. |
| Disaster recovery | RTO/RPO | RTO ≤ 60 min; RPO metadata ≤ 5 min, media DR copy ≤ 15 min | Regional loss must not lose photos or block reads indefinitely. |
| Observability | MTTD and coverage | ≤ 5 min; critical flows traced and SLO alerts | Fast detection before user-visible error budgets burn. |
| Cost efficiency | CDN hit ratio and unit cost | ≥ 98% CDN hit; raw cold-tiered after 60 days; USD per 1k views non-increasing per quarter | Egress and raw storage dominate the bill. |

## 4. Capacity Estimation

### 4.1 Assumption set

| Input | Value | Label |
|---|---|---|
| Daily active users | 500M DAU | Assumption |
| Photo uploads | 100M photos/day | Assumption |
| Photo views | 20 per user/day → 10B views/day | Assumption → Derived |
| Feed opens | 4 per user/day → 2B opens/day | Assumption → Derived |
| Engagement rates | 5% likes, 1% comments, 10% of views open comments | Assumption |
| Search and profile | 1 search/user/day, 2 profile-grid views/user/day | Assumption |
| Traffic shape | 2× average peak factor | Assumption |
| Media sizes | raw 2MB; 3 variants 300KB total; 100KB delivered per view | Assumption |
| Delivery | CDN hit ratio 98% | Target |
| Growth | 25–30% per year | Assumption |
| Retention | raw and derivatives for post lifetime; metadata until delete + 30-day tombstone | Target |

### 4.2 Traffic and growth

| Path | Formula | Average | Peak (2×) | Architectural implication |
|---|---|---|---|---|
| Photo uploads | $100\text{M} / 86{,}400$ | 1.16k/s | 2.32k/s | Binary path must bypass the API tier. |
| Photo views | $10\text{B} / 86{,}400$ | 115.7k/s | 231.5k/s | CDN-first; hydration must be cached/batched. |
| Feed opens | $2\text{B} / 86{,}400$ | 23.1k/s | 46.3k/s | Candidate merge and page cache are critical. |
| Likes | $500\text{M} / 86{,}400$ | 5.79k/s | 11.57k/s | Counter aggregation, not synchronized increments. |
| Comments | $100\text{M} / 86{,}400$ | 1.16k/s | 2.32k/s | Keyset comment reads and async counts. |
| Comment opens | $1\text{B} / 86{,}400$ | 11.57k/s | 23.1k/s | Cache first comment page; protect comment DB. |
| Profile grids | $1\text{B} / 86{,}400$ | 11.57k/s | 23.1k/s | Author-partitioned index and short cache. |
| Search | $500\text{M} / 86{,}400$ | 5.79k/s | 11.57k/s | Dedicated index service; no feed DB fan-out. |

**Read:write ratio:** photo views to uploads are 100:1. Search and profile reads are additional load but use separate partitions and caches.

### 4.3 Storage, bandwidth and cache

| Dataset | Daily | 1 year | Retention |
|---|---|---|---|
| Raw originals | $100\text{M} \times 2\text{MB} = 200\text{TB/day}$ | 73 PB | Post lifetime; EXIF-bearing copy scrubbed within 24 h; tier to cold after 60 days. |
| Transcoded derivatives | $100\text{M} \times 300\text{KB} = 30\text{TB/day}$ | 11 PB | Post lifetime; deleted with the post. |
| Post/media/graph/engagement metadata | ≈350 GB/day | ≈0.13 PB | Delete + 30-day tombstone; backups age out. |
| **Total** | **≈230 TB/day** | **≈84 PB/year** | Logical bytes, before cross-region replication. |

- **Raw is not omitted:** raw is 73 of 84 PB/year (≈87%); the 11-nines claim and reprocessing depend on it. A cross-region media DR copy roughly doubles media bytes; object-storage durability is a provider property billed per logical byte, not an extra user-visible copy.
- **5-year projection:** constant usage is 420 PB cumulative. At 25–30% annual growth, year-5 annual volume is ≈205–240 PB and five-year cumulative is ≈0.69–0.76 EB. This drives cold-tiering and regional capacity planning.
- **Ingress:** $200\text{TB/day}$ ≈ 18.5 Gbps average / 37 Gbps peak.
- **Egress:** $10\text{B} \times 100\text{KB} = 1\text{PB/day}$ (365 PB/year), ≈92.6 Gbps average / 185 Gbps peak. At 98% CDN hit, origin sees only ≈20 TB/day (≈1.85 Gbps average / 3.7 Gbps peak); CDN egress is the dominant network cost.
- **Timeline cache:** $500\text{M} \times 800 \times 16\text{B} = 6.4\text{TB}$ raw payload. With 2× object/index overhead = 12.8TB per copy; 2 replicas = 25.6TB; at 60% utilization = 42.7TB physical RAM; at 256GB per node that is 167 nodes — deploy 180 (60 per AZ) plus headroom. If measured overhead is 4×, double to ≈334 nodes; benchmark before committing.
- **Search index:** $100\text{M} \times 2\text{KB}$ indexed document/day = 200GB/day (≈73TB/year logical); with two replicas and segment overhead ≈0.25–0.3 PB at year 1, sharded independently of the metadata DB.
- **Implication:** one primary cannot absorb 200TB/day of media or 11.6k likes/s of counter writes; shard by measured keys, keep counters asynchronous, and make CDN the read path boundary.

## 5. API Design

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /v1/uploads` | User JWT | Reserve upload session; return chunk plan and scoped upload capabilities. |
| `PUT /v1/uploads/{id}/parts/{n}` | Scoped upload capability | Send one chunk directly to object storage; retry-safe. |
| `POST /v1/uploads/{id}/complete` | User JWT + idempotency key | Finalize upload and start processing; returns existing media on retry. |
| `POST /v1/posts` | User JWT + idempotency key | Publish post metadata referencing an upload. |
| `GET /v1/feed?cursor=&limit=` | User JWT | Cursor-paginated home feed. |
| `GET /v1/users/{username}/posts?cursor=` | User JWT or anonymous for public profiles | Cursor-paginated profile grid. |
| `POST /v1/posts/{id}/likes` / `DELETE` | User JWT | Idempotent like/unlike. |
| `GET /v1/posts/{id}/comments?cursor=` / `POST` | User JWT | Paginated comments and comment/reply creation. |
| `GET /v1/search?q=&type=user\|hashtag` | User JWT (anonymous allowed for public) | Username, hashtag and caption search. |
| `GET /v1/explore?cursor=` | User JWT | Candidate list from Explore. |
| `POST /v1/users/{username}/follow-requests`; `POST /v1/follow-requests/{id}/approve`; `DELETE /v1/users/{username}/followers/me`; `POST /v1/users/{username}/blocks` | User JWT | Follow/approval/unfollow/block transitions. |
| `DELETE /v1/posts/{id}` | Owner JWT | Tombstone post and schedule media deletion. |
| `GET /v1/media/{media_id}` | User JWT | Metadata plus short-lived signed variant URLs; never raw bytes. |
| `POST /v1/reports` | User JWT | Report post/comment/user to moderation. |
| `GET /v1/notifications?cursor=` | User JWT | Engagement notification inbox. |

```http
POST /v1/uploads
Authorization: Bearer <token>
Idempotency-Key: 9f3c...
Content-Type: application/json

{"content_type":"image/jpeg","size_bytes":3400120,"sha256":"ab12..."}

201 Created
{"upload_id":"u_123","part_size":8388608,"part_count":1,
 "expires_at":"2026-12-23T03:15:00Z","part_template":"/v1/uploads/u_123/parts/{part}"}
```

```http
POST /v1/uploads/u_123/complete
Authorization: Bearer <token>
Idempotency-Key: 7d21...

202 Accepted
{"media_id":"m_9","status":"PROCESSING"}

POST /v1/posts
Authorization: Bearer <token>
Idempotency-Key: 5e88...

{"upload_id":"u_123","caption":"...", "hashtags":["travel"],"visibility":"followers"}

202 Accepted
{"post_id":"p_100","media_status":"PROCESSING","visibility":"followers"}
```

```http
GET /v1/feed?limit=20&cursor=eyJ0cyI6...
Authorization: Bearer <token>

200 OK
{"items":[{"post_id":"p_100","author":{"id":"u_7","username":"..."},
  "caption":"...","width":1080,"height":1350,"placeholder_hash":"L8...",
  "media_url":"https://cdn.example/...","expires_at":"2026-12-23T03:05:00Z",
  "like_count":412,"liked_by_viewer":true,"comment_count":18}],
 "next_cursor":"eyJ0cyI6..."}
```

```http
POST /v1/posts/p_100/likes
Authorization: Bearer <token>

200 OK
{"post_id":"p_100","liked":true,"like_count":412,"counts_as_of":"2026-12-23T03:00:05Z"}

DELETE /v1/posts/p_100/likes
200 OK {"post_id":"p_100","liked":false}

POST /v1/posts/p_100/comments
Authorization: Bearer <token>
Idempotency-Key: c_77...

{"text":"great shot","parent_id":null}

201 Created
{"comment_id":"cm_5","status":"VISIBLE","created_at":"2026-12-23T03:00:01Z"}
```

- **AuthN/AuthZ:** OAuth2/OIDC bearer JWT with short expiry and scopes; every read authorizes viewer→post (private, blocked, deleted, moderation) at hydration, not only at candidate creation. Media URLs are short-lived and viewer/session-scoped for private content; public profile grids may be anonymously readable but rate-limited.
- **Idempotency:** `Idempotency-Key` on upload completion, post publish, comment creation and follow approval; like/unlike use the natural unique `(post_id, user_id)` key. Keys are retained at least 24 h and a key reuse with a different body returns `409`.
- **Pagination, limits and versioning:** opaque keyset cursors only (never deep offsets); per-user/IP/device rate limits (search, comments, follows, reports), upload bandwidth quotas, and `429` with `Retry-After`. Version in `/v1`; additive response fields are backward compatible. `503` and `429` are retryable with jitter; `4xx` are not blindly retried.
- **Errors:** `401 UNAUTHENTICATED`, `403 FORBIDDEN` (private/blocked/pending follow), `404 NOT_FOUND` (avoid existence leaks), `409 IDEMPOTENCY_CONFLICT`, `410 GONE` (deleted/taken down), `413 TOO_LARGE`, `422 VALIDATION_FAILED`, `429 RATE_LIMITED`, `503 UNAVAILABLE` with `Retry-After`. Error bodies carry a stable machine code and correlation ID.

## 6. Data Model

```sql
upload_sessions(upload_id PK, user_id, state, expected_parts, expires_at)
users(user_id PK, username UNIQUE, display_name, email, is_private, status, created_at, deleted_at)
follows(follower_id, followee_id, state, created_at, updated_at, PRIMARY KEY(follower_id, followee_id))
blocks(blocker_id, blocked_id, created_at, PRIMARY KEY(blocker_id, blocked_id))
posts(post_id PK, author_id, caption, visibility, status, media_id,
      created_at, updated_at, deleted_at, version)
author_posts(author_id, created_at, post_id, PRIMARY KEY(author_id, created_at, post_id))
media(media_id PK, owner_id, post_id, raw_key, variant_keys, width, height,
      placeholder_hash, status, moderation_state, created_at, deleted_at)
likes(post_id, user_id, created_at, PRIMARY KEY(post_id, user_id))
post_counters(post_id PK, like_count, comment_count, version, updated_at)
comments(comment_id PK, post_id, author_id, parent_id, text, status, created_at, deleted_at)
outbox(event_id PK, aggregate_id, event_type, payload, created_at, published_at)
-- search_docs (doc_id, doc_type, source_id, text, tags, updated_at) live in the search index only.
```

- **Keys, indexes and sharding:** users by `user_id` with a unique username index; follows/blocks by actor (`follower_id`/`blocker_id`) with a reverse index for follower lists; posts by `post_id`; `author_posts` by author for grids; likes and counters by `post_id` (hot posts further salted) with a viewer index for "liked by me"; comments by `post_id` sorted by `(created_at, comment_id)`. `outbox` is partitioned by `aggregate_id` and drained in order; upload sessions expire after 24 h.
- **Replication:** source metadata uses a home-region primary with synchronous in-region replica for read-your-writes and AZ failover; cross-region replication is asynchronous (RPO ≤5 min). Media uses object-storage durability plus an asynchronous cross-region DR copy (RPO ≤15 min). Search index and caches are rebuildable projections, not sources of truth.
- **Consistency per entity:** users/posts/follows/likes/comments/media-state rows are authoritative and linearizable within their key's home region; counters, timeline membership, notifications and search documents are eventual. Authorization and moderation state are re-checked synchronously at hydration/serving so an eventual projection cannot expose protected content.
- **Lifecycle:** upload sessions purged after 24 h if unfinalized. Raw and derivatives live for the post lifetime; deletion writes a versioned tombstone immediately, hides content, then purges objects and index documents asynchronously within the bounded windows. Backups age out at 35 days; audit/moderation records are retained for at least 1 year as an **Assumption**.
- **Search metadata:** indexed documents carry `source_id`, `doc_type`, `updated_at` and a version; deletes write tombstones. The indexer tracks an event watermark so it can resume after a crash without skipping updates.
- **Schema evolution:** additive columns only, nullable-on-write with backfill jobs; dual-write/dual-read during migrations; index rebuilds from a snapshot plus replay of the outbox; versioned post/media rows let mixed old/new readers coexist. Destructive changes require a new field and a two-phase migration.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Client["Mobile / web client"]
    API["API gateway + auth"]
    Upload["Upload service"]
    Post["Post service"]
    Feed["Feed service"]
    Engage["Engagement service"]
    Search["Search service"]
    Graph["Follow / privacy service"]
    Mod["Moderation service"]
    Raw[("Raw object storage")]
    Derived[("Derived object storage")]
    CDN["CDN edges"]
    Bus["Event bus"]
    Workers["Validation + transcode workers"]
    PostDB[("Post / media DB")]
    GraphDB[("Follow / block DB")]
    EngageDB[("Like / comment DB")]
    Timeline[("Timeline cache")]
    Counters[("Counters store")]
    SearchIdx[("Search index")]
    Audit[("Moderation state + audit")]
    Client -->|"HTTPS API"| API
    Client -->|"resumable direct PUT"| Raw
    Client -->|"images"| CDN
    API --> Upload
    API --> Post
    API --> Feed
    API --> Engage
    API --> Search
    API --> Graph
    API --> Mod
    Upload --> Raw
    Raw -->|"object events"| Bus
    Bus --> Workers
    Workers -->|"variants"| Derived
    Workers -->|"state"| PostDB
    Workers -->|"scan verdict"| Mod
    Mod --> Audit
    Derived --> CDN
    Post -->|"sync write + outbox"| PostDB
    Post -->|"events"| Bus
    Graph --> GraphDB
    Graph -->|"candidate backfill"| Timeline
    Bus --> Fanout["Fan-out workers"]
    Fanout --> Timeline
    Bus --> Indexer["Search indexer"]
    Indexer --> SearchIdx
    Bus --> Agg["Count aggregator"]
    Agg --> Counters
    Bus --> Notify["Notification workers"]
    Notify --> Push["Push / inbox"]
    Feed --> Timeline
    Feed --> PostDB
    Feed -->|"live authz"| GraphDB
    Feed --> Audit
    Feed --> Counters
    Feed --> CDN
    Search --> SearchIdx
    Search -->|"blocked filter"| GraphDB
    Engage -->|"sync write + outbox"| EngageDB
    Engage -->|"events"| Bus
    Engage --> Counters
```

**Component responsibilities.** Ingest/processing: upload sessions, validation, EXIF scrubbing, transcoding, malware/NSFW/copyright scans and media state; metadata: posts, author grids, follow/block state and moderation/audit; read: feed candidate merge, profile grid, search and Explore; engagement: likes/comments, counters and notifications.

**Request and event flows.**

1. **Upload (sync initiate, async processing):** client opens a session, streams resumable chunks directly to raw storage, completes idempotently; an object event starts validation/transcoding. The API tier never carries image bytes.
2. **Publish (sync metadata, async projections):** post service writes the post row and outbox event, then returns; fans out candidate IDs, indexes search docs and notifies followers asynchronously. The author reads their own post from the synchronous row/recent cache.
3. **Processing/moderation (async):** workers validate magic bytes, scan malware, strip EXIF/GPS, generate variants and placeholder, classify NSFW/copyright, and mark media `READY` / `APPROVED` or quarantine it. Moderation adds a gate before serving to others.
4. **Feed read (sync):** merge timeline candidates, pulled high-follower posts and own recent posts; cap candidates; hydrate post/media/counter state; re-check visibility/block/takedown; return signed or public CDN URLs.
5. **Engagement (sync source, async aggregation):** write the like/comment row with the outbox event; the aggregator updates counters, and notification workers deliver deduplicated events. Viewer like state comes from the source row.
6. **Search/Explore (sync query, async index):** search service queries the dedicated index; indexer consumes outbox events. Query results are additionally filtered by live privacy/moderation state; Explore ranking may use features up to 1 h old.
7. **Report/takedown/delete:** moderation or owner writes a versioned state/tombstone synchronously; read paths enforce it immediately; asynchronous jobs purge derived/raw objects, index documents, counters and edge caches.

**Storage and caching choices.**

| Store | Choice | Why |
|---|---|---|
| Raw media | Object storage, retained, cross-region copy | 11-nines durability and a reprocessing source; EXIF-bearing original replaced by a scrubbed raw copy. |
| Derived media | Object storage + CDN | Immutable, content-addressed variants; CDN absorbs 98% of egress. |
| Post/follow/engagement DB | Sharded transactional store with home-region replicas | Per-key correctness for ownership, likes, comments and social state. |
| Timeline cache | Sharded Redis sorted sets | O(1)-ish candidate reads; rebuildable from author-posts. |
| Counter store | Sharded in-memory counters with periodic reconciliation | Absorbs 5.8k likes/s and hot-post skew without row-level contention. |
| Search index | Dedicated inverted-index service | Full-text/hashtag queries and Explore candidates without scanning the post DB. |
| CDN | Multi-region edge cache | Latency and egress; public immutable assets and short-lived signed private URLs. |

See [Caching](hld-caching.md), [CDN & Media](hld-cdn-media.md), [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md) and [Distributed Systems](hld-distributed-systems.md) for the underlying patterns.

## 8. Component Deep Dives

### 8.1 Media ingestion, transcoding, moderation and Haystack storage

**Direct-to-object-storage upload.** Sending 2–6 seconds of 2MB image bytes through API nodes would hold sockets, exhaust connection pools and trigger GC pressure. The client first obtains a short-lived upload session with per-part capabilities, streams parts directly to raw storage, retries only failed parts, and completes with an idempotency key plus content hash. The upload service records the reservation; unfinalized sessions are purged after 24 h to remove orphans. Object-created events are the only trigger for processing.

**Validation, privacy and moderation.** Workers validate MIME/magic bytes, enforce a size limit, reject decompression bombs, scan for malware, and strip EXIF including GPS, camera and timestamps before any public serve. The EXIF-bearing completed original is replaced by a scrubbed raw copy within 24 h while retaining the raw pixels and durability guarantee; raw is not deleted. Workers generate 150px, 640px and 1080px WebP/AVIF variants (≈300KB total), width/height/aspect ratio and a compact placeholder hash. NSFW and copyright classifiers plus malware results decide `APPROVED`, `QUARANTINED` or `REJECTED`; only `READY + APPROVED` media is served to others. The author can see their own pending post with a placeholder, never a public URL. Jobs retry with backoff and jitter, are idempotent by `(media_id, variant)`, and land in a DLQ; ready-before-moderation p95 is ≤30s, with moderation able to hold indefinitely.

**Retention and Haystack/Needle.** The 11-nines claim applies to the retained media system of record: raw is ≈73PB/year, derivatives ≈11PB/year and metadata ≈0.13PB/year, ≈84PB/year total (section 4). Small photos stored as independent files on a POSIX filesystem force an inode read plus a data read — two seeks. Haystack packs many needles into large volume files and keeps an in-memory directory mapping `media_id` to `(volume_id, offset, length)`, so a read is one sequential seek. The cloud object store hides this packing internally; the design keeps the equivalent notion of immutable large blobs plus a compact directory index rather than per-image tiny-file chains. Derived variants can be regenerated from raw; losing raw after transcoding would break the source-of-truth durability claim and is not silently assumed.

### 8.2 Feed: hybrid fan-out, timeline cache and consistency bounds

```mermaid
flowchart LR
    A["New post (author_id, post_id)"] --> B{"Author followers > 25k?"}
    B -->|"No: push"| C["Fan-out workers: ZADD timeline:{follower_id}"]
    B -->|"Yes: pull"| D["Celebrity recent-post cache"]
    E["Feed request"] --> F["Read timeline + pulled celebrities + own recent"]
    D --> F
    C --> F
    F --> G["Merge/dedupe/cap candidates, page cache TTL 2s"]
    G --> H["Hydrate post/media/counters + live visibility authz"]
    H --> I["Response with CDN URLs"]
    H -.->|"cache/DB unavailable"| J["Pull author_posts fallback"]
```

Normal authors (<25k followers) fan out **candidate IDs** into followers' Redis sorted sets (`timeline:{user_id}`, score=epoch time, member=`post_id`). High-follower accounts are not fanned out; their recent posts are pulled from a per-author cache and merged at read time, bounding celebrity write amplification. Fan-out is at-least-once from the event bus; `ZADD` by `post_id` makes duplicates harmless. Workers skip users inactive >14 days and rebuild a returning user lazily from `author_posts`. A follow or approval synchronously backfills the newest posts into the follower's candidate timeline.

**Explicit freshness bounds and how they are achieved.** The author sees their own post within **2 s** because the post row and an author recent-post cache are written synchronously; fan-out is not on the publish path. Followers see it within **5 s p95**: fan-out p95 ≤3 s plus a page-1 candidate cache TTL ≤2 s; ranking/feature lag does not extend membership. Follow approval/unfollow/block/private/takedown take effect at the next read with a **≤5 s** authorization cache bound because hydration re-checks the live graph and moderation state; media object/CDN purge completes within **60 s**. These are bounded eventual-consistency statements, not real-time guarantees. If the timeline cache is lost, the feed falls back to pulling `author_posts` for the followed set (rate-limited and coalesced) and rebuilds active users first; the cache holds IDs, never post bodies or visibility decisions.

**Timeline sizing.** 6.4TB payload → 12.8TB with 2× per-entry overhead → 25.6TB with two replicas → 42.7TB at 60% utilization → **180 nodes** of 256GB (60 per AZ). The old 16-node cluster assumption held <3% of that physical requirement. The push/pull threshold is tuned from write amplification versus pull cost; a celebrity cache absorbs hot-author reads. Full ranked-feed mechanics (features, diversity, model rollback) are in [News Feed](hld-design-news-feed.md); this note's differentiator is photo ingestion, profile grids, private-media authorization and discovery.

### 8.3 Likes, comments, counters, notifications and moderation

**Unique likes and event aggregation.** `likes` has primary key `(post_id, user_id)`, so a duplicate like is a no-op; unlike deletes the row. The like service writes the row and a transactional outbox event in one local transaction, then returns. An aggregator consumes `like.created`/`like.deleted` events keyed by `post_id`, micro-batches 1–2 s windows, dedupes by `event_id`, and applies signed deltas to a sharded counter store. Popular posts use salted sub-counters that are summed on read, avoiding a single hot row. Counters are not the source of truth; a periodic reconciliation compares them with `COUNT` over a bounded slice of likes/comments and repairs drift. Counts are p95 ≤5 s and p99 ≤60 s. If aggregation is backlogged, the feed serves the last-known count plus a stale marker rather than blocking; viewer like membership is read from the source row and is correct immediately.

**Comments.** A comment insert is synchronous to the partitioned comments store and returns to its author; the first page is cacheable. Comments paginate by keyset `(created_at DESC, comment_id)` and avoid offsets so new comments do not shift pages. A text/spam classifier runs before broad visibility; NSFW image-bearing comments follow the media moderation path. Comment counts aggregate like like-counts. Deleted or moderated comments are tombstoned and filtered at read.

**Notifications and real-time delivery.** Engagement events go to notification workers, which dedupe by `(actor, post, event type, window)` and suppress blocked/muted actors. For a popular post, events are aggregated ("A and 40 others liked your post") instead of one push per like. The intended recipient sees a push/in-app notification p95 ≤10 s when online; offline recipients get an inbox entry. Notification workers are a bounded async consumer, so a push-provider outage delays notifications but never blocks likes/comments.

**Moderation path.** Reports, classifier verdicts and copyright notices update the post/media moderation state transactionally and write audit records. State changes are enforced at read-time and cause asynchronous removal from timelines, search index, counters and CDN caches. Appeals are operator workflow (assumption: staffed queue); quarantine keeps bytes inaccessible to the public while evidence for review is retained under restricted access.

### 8.4 Search and Explore

**Dedicated search index service.** Search is an Elasticsearch-like service, not a query against the post DB. The indexer consumes post/user outbox and CDC events and upserts documents for users (username/display name), posts (caption, hashtags, author, timestamp) and hashtag aggregates. Documents are versioned by source ID; deletes write tombstones; the indexer persists its event watermark so a crash resumes without skipping. Index lag SLO is **p95 ≤2 min, p99 ≤5 min** after a source commit — search is explicitly eventual. Username uniqueness is enforced in `users`, so exact profile lookup can be strong; search results may still refer to a renamed user within the index lag. Queries normalize Unicode, support username prefix/fuzzy and hashtag exact matching, and use `search_after` cursors with a maximum page cap. Results are hydrated with live privacy/moderation filtering so a stale index cannot expose a blocked or removed post. See [Search Engine](hld-design-search-engine.md) and [Databases & Storage](hld-databases.md) for index sharding, analyzers and relevance mechanics.

**Explore candidate pipeline (high level).** Explore is a discovery surface, not a guarantee of real-time trends. Batch jobs join engagement counters, recent posts, follow affinity and hashtag/topic embeddings to produce candidate sets; an online ranker applies freshness, engagement, diversity and safety signals. Features may lag **≤1 h**, counters may lag per their own bounds, and the model can fall back to popular recent content when the feature store or ranker times out. Eligible candidates obey the same visibility/block/moderation filters. A/B evaluation and safety review gate ranking changes; a bad model can be rolled back by flag without changing candidate membership. Dedicated index and compute isolate Explore/search load from feed and media serving.

### 8.5 Client-side progressive delivery

The server stores authoritative `width`/`height` and returns them with the post, so the client reserves the aspect-ratio box before bytes arrive; this eliminates layout shift when clients honor the contract (arbitrary client bugs are out of scope). A 30-character BlurHash placeholder paints on a local canvas in <1 ms while the full variant downloads; the component is progressive, not a claim of zero layout shift for every browser. `srcset`/DPR selection requests only the variant appropriate to the device; WebP/AVIF with JPEG fallback cuts bytes. Public assets use immutable, content-addressed CDN keys and can be cached forever; private assets use viewer-scoped signed URLs with ≤5 min TTL, no shared cache key, and origin re-authorization on refresh. Deletion/takedown must purge edge caches, and already-downloaded bytes on a user's device cannot be recalled. The upload UI retries parts with backoff and resumes from the last acknowledged byte; retries of finalization are idempotent.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Upload path | Resumable chunks direct to object storage with scoped capabilities | Stream bytes through API gateway | Avoids ingress socket/memory exhaustion and survives mobile disconnects; cost is upload-session lifecycle and orphan cleanup. |
| Media processing | Async validation/transcode/moderation queue with retry/DLQ | Synchronous transcode in publish | Publish p95 ≤300 ms and no API starvation; user sees a placeholder while moderation may delay public visibility. |
| Raw retention | Retain scrubbed raw for post lifetime; cross-region DR copy | Delete raw after transcode | Preserves 11-nines source-of-truth and reprocessing (~73 of 84 PB/year); the raw tier is the dominant storage cost. |
| Media shape | Haystack volumes + in-memory offset index (or object-store equivalent) | One file per photo on POSIX | One sequential seek instead of inode + data seeks; cloud abstraction hides packing but preserves immutable-blob-plus-directory model. |
| Feed fan-out | Hybrid push for normal accounts, pull for high-follower accounts | Pure push or pure pull | Bounds celebrity write amplification and inactive-user waste; read path must merge pulled posts. |
| Feed cache | Candidate IDs with 2 s page cache and short-lived snapshots | Long-lived precomputed ranked pages | Keeps follower freshness ≤5 s and deletion/authorization checks live; extra candidate work per read. |
| Like counts | Unique row + outbox events + sharded aggregation | Synchronous count increment on the post row | Removes hot-row contention at 11.6k likes/s; counts are eventual and require reconciliation. |
| Comment pagination | Keyset by `(created_at, comment_id)` | Offset pagination | Stable pages under inserts/deletes and better index locality; no random page jump. |
| Search | Dedicated eventual index fed by outbox/CDC | Query primary DB with LIKE | Sub-second multi-field discovery without overloading metadata; index lag and rebuild cost are the trade-off. |
| Private media | Viewer-scoped signed CDN URLs + origin checks | Public immutable URLs | Prevents guessable private media; lower cache-hit ratio and token/expiry complexity. |
| Visibility/moderation | Live read-time authorization at hydration | Cache visibility with the feed | Stale caches cannot leak private/blocked/removed media; requires fast graph/moderation lookups. |
| Client rendering | BlurHash + dimensions/aspect-ratio + responsive variants | Full image or blank box | Perceived speed and no layout shift when dimensions are known; still downloads a full variant. |
| Counters under failure | Last-known count with stale marker | Block read until exact count | Read availability beats exactness; count freshness is a bounded SLO, not a correctness gate. |

## 9. Distributed Systems Considerations

- **Consistency per entity:** posts, follows, likes, comments and media state are source-of-truth rows, linearizable within their home-region key; counters, timelines, notifications and search are AP projections. Authorization/moderation state is always checked synchronously at hydration, which is how an eventually consistent feed cannot expose protected bytes.
- **CAP/PACELC trade-off:** metadata writes prefer consistency in the home region; feed reads prefer availability and may serve stale candidates during a partition. Private-media authorization fails closed: if the graph/moderation authority is unavailable and freshness cannot be proven, private bytes return `503` rather than risk a leak; public CDN content can still be served.
- **Replication and RPO:** synchronous in-region replica for AZ failover and read-your-writes; asynchronous cross-region metadata replication (RPO ≤5 min) and cross-region media DR copy (RPO ≤15 min). Cache replicas are availability-only; losing them never loses source data.
- **Idempotency:** upload completion, post publish, comments and follow approvals use request idempotency keys; likes use the unique `(post_id, user_id)` key; consumers dedupe by `event_id`. This makes at-least-once delivery and client retries safe.
- **Outbox and event delivery:** the transactional outbox prevents "row written, event lost" and "event published, row rolled back" gaps. Delivery is at-least-once with per-aggregate ordering; replay from the outbox/event log repairs fan-out, index, counters and notifications after a consumer outage.
- **Partitioning, ordering and hot keys:** events partition by `post_id` for like/comment ordering and by follower/author ID for graph changes; per-key ordering plus idempotency is sufficient, so no global order is required. Celebrity posts, viral posts, trending hashtags and hot accounts are salted/sharded; the fan-out workers skip inactive followers and batch writes.
- **Backpressure and failure isolation:** bounded queues with lag alarms; admission control sheds Explore/search/ranking and notification work before feed, publish and upload; queues slow producers with `429`/`503` and `Retry-After`. Timeouts and circuit breakers isolate ranking, search and push providers; retries use exponential backoff with jitter and a deadline so retries cannot amplify an outage.
- **Cache stampede:** request coalescing/singleflight and short-lived rebuild locks per user/page key; stale-while-revalidate for enriched pages; timeline loss triggers rate-limited `author_posts` pulls and an active-user-first rebuild rather than a synchronized DB storm.
- **Clock skew:** server-assigned event time and monotonic/hybrid IDs determine ordering and cursor timestamps; client clocks never drive cache expiry or pagination. Cross-region lag is measured with replicated event time, not local wall clocks.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| App/gateway overload or bad deploy | Error-rate/latency SLO burn, canary diff | Feed/upload 5xx | Serve read-only feed from caches; shed Explore/search; roll back deploy; retry with backoff | Rollback + idempotent client retries; replay outbox | In-flight writes may be delayed, not duplicated. |
| Metadata DB primary/AZ failover | Replica lag, health checks, write errors | Brief write errors or stale reads | Promote synchronous in-region replica; read-only mode; queue retries | Failover to replica; reconcile writes from idempotency keys/outbox | In-region RPO ≈0; cross-region RPO ≤5 min. |
| Timeline/counter cache shard loss | Cache miss surge, node metrics | Slow feed, missing counters, stale counts | Pull `author_posts` with rate limits; serve last-known count; coalesce rebuild | Warm active users first; rebuild counters from source rows; verify convergence | Rebuilt timeline may omit a just-published post until fan-out replay. |
| Event bus/broker outage | Producer errors, consumer lag | Fan-out, search, notifications delayed | Publish path still writes post + outbox; feed pulls authors as fallback; serve stale search | Replay outbox with dedupe; scale consumers; repair lagging projections | Projections are eventual and can diverge until replay. |
| Network partition / cross-region link | Replication lag, RPC timeouts | Cross-region reads stale; failover unavailable | Home-region writes; serve reads from local replica; fail closed on private-auth uncertainty | Heal link and replay replication; region failover if partition is prolonged | Split-brain writes are prevented by a single home-region primary per user. |
| AZ failure | Node/AZ health, capacity alerts | Latency increase or capacity loss | Traffic shifts to surviving AZs; reduce non-critical ranking/search | Replace capacity; rebalance replicas; check quorum | Synchronous in-region replica bounds RPO; caches may be cold. |
| Regional outage | Region-wide SLO/health, synthetic probes | Region unavailable | Route to DR region; serve stale/read-only briefly; reissue signed URLs | Restore from cross-region metadata replica and media copy; resume in-flight uploads; RTO ≤60 min, RPO ≤5/15 min | Fan-out/index/counters may lag during rebuild; no duplicate likes due to unique keys. |
| Data corruption or bad media-processor deploy | Variant hash mismatch, moderation audit spikes, canary QA | Bad variants, wrong moderation decisions | Quarantine affected media, halt worker rollout; serve previous approved variant if valid | Reprocess from retained raw; blacklist bad content hash; rebuild index/counters; audit affected posts | Raw source lets restored variants be recreated; wrong takedowns can be reversed and audited. |
| Media object storage unavailable | PUT/GET errors, CDN origin errors | Uploads fail; some images fail to load | Retry uploads; serve cached variants from CDN; keep raw in quarantine buffer | Fail over to replica/DR copy; resume multipart uploads; expire orphan sessions | Durable source recovers; users may see placeholders until objects restore. |
| Search index corruption/lag | Index lag metric, relevance regression, shard errors | Search/Explore missing or stale | Fall back to profile lookup/recent hashtag cache; hide removed results via live filters | Rebuild index from outbox/snapshot with watermark; replay; verify lag SLO | Search is eventual; source rows remain correct. |
| Moderation worker outage | Queue lag, quarantine backlog | New photos stay `PROCESSING` or author-only | Public serving waits on verdict; existing approved content remains; scale workers | Replay moderation jobs; retry DLQ; operator backlog review | Authors may see pending posts longer; no unsafe auto-approval during outage. |

## 11. Security & Compliance

- **AuthN/AuthZ:** OAuth2/OIDC JWT with short expiry and scoped tokens; per-request authorization of viewer→post for private accounts, blocks and moderation; no client-supplied author/visibility claims. Private media uses viewer/session-scoped short-lived signed CDN URLs with origin checks on refresh; object keys are unguessable but not the authorization mechanism. Public URLs are never reused for private content.
- **Encryption and key management:** TLS in transit; encryption at rest for object storage and databases; KMS-managed keys with rotation and separate keys for raw media, derived media and audit data; least-privilege IAM for workers, CDN origins and operators; secrets never in client responses or logs.
- **EXIF/PII minimization:** GPS, device identifiers and timestamps are stripped before public serving; the EXIF-bearing raw copy is replaced by a scrubbed copy within 24 h. Location metadata is not exposed by default; if location features are ever added they require explicit consent and retention rules. Logs avoid raw media URLs with tokens and minimize email/phone/IP retention.
- **Abuse and fraud controls:** upload malware/type/size checks, decompression-bomb limits, per-user/device rate limits, spam/NSFW classifiers, known illegal-hash matching (assumption: provider/industry hash service), report queues and account-level throttles. Copyright handling uses notice-and-takedown plus hash/classifier signals, with a labeled organizational policy (e.g., DMCA-like) rather than an invented legal guarantee.
- **Takedown and audit:** moderation actions, admin media access, deletions and privacy-state changes write immutable audit records with actor, reason, timestamp and correlation ID; takedown is enforced on all read paths and asynchronous purge jobs. Appeals and reversals are auditable.
- **Deletion and data-subject rights:** post deletion tombstones immediately; account erasure removes profile/social rows and media; primary purges complete within the deletion window, search indexes within the index bound, and backups age out within 35 days (assumption). Legal holds and audit retention (≥1 year assumption) may extend only what law requires and are labeled.
- **Compliance posture:** GDPR/CCPA-like access/erasure and copyright regimes are assumptions from the organizational requirement, not verified claims here. Data-residency constraints would require regional media copies and routing.

## 12. Observability & Operations

| Flow | SLI | SLO | Example alert |
|---|---|---|---|
| Feed | availability, server p95 | 99.99%, ≤200 ms | 5xx burn >2% of budget in 1 h |
| Upload | completed AND resumed success rate, p95 completion | 99.9% success, ≤300 ms completion API | success <99% over 15 min |
| Processing | `READY` p95, queue lag | ≤30 s, lag <60 s | lag >120 s for 5 min |
| Counters | aggregation lag p95 | ≤5 s | lag >30 s for 5 min |
| Search | index lag p95, query p95 | ≤2 min, ≤300 ms | index lag >10 min or no indexing events |
| Media | CDN hit ratio, origin error rate | ≥98%, <0.1% | hit <95% for 10 min |
| Visibility | auth-check freshness, takedown purge time | ≤5 s, ≤60 s | purge >60 s or auth-cache miss spike |

- **Metrics:** golden-signal dashboards per service plus pipeline lag (upload sessions, transcode queue, moderation queue, outbox, fan-out, counter aggregation, search indexing), error budgets, cache hit ratios, media bytes, and per-region replication lag.
- **Logs and traces:** structured logs with `request_id`, `post_id`, `media_id`, `upload_id`, `event_id` and hashed user identifiers; no tokens, raw captions or EXIF in logs. Distributed tracing with tail-based sampling for slow/failed feed, upload and publish requests; high-cardinality user dimensions stay in metrics aggregates rather than labels.
- **Operations:** dashboards for traffic, queue depth, CDN/egress, storage growth and moderation backlog; runbooks for AZ/region failover, cache stampede, broker replay and index rebuild; canary deploys for media workers/ranking; feature flags for Explore ranking, moderation strictness and fan-out threshold; rollback and capacity-headroom checks per region (timeline RAM, search shards, queue partitions, DB connection density).
- **Privacy in telemetry:** annotation/export retention limits, sampled traces, access-controlled admin audit search, and no raw media content in observability stores.

## 13. Cost Optimization

- **Egress is the largest network cost:** 1PB/day, 365PB/year. Raise CDN hit toward 98%+, use multiple CDNs/regional edges, immutable content-addressed public keys, responsive variants, and prefer WebP/AVIF. Private signed URLs reduce cache reuse; keep tokens long enough for edge reuse but short enough for revocation (≤5 min), and purge on takedown.
- **Raw storage dominates the storage bill:** 73 of 84PB/year. Retain raw but tier it to cold storage after 60 days (or once the post is cold) with a retrieval SLA for reprocessing; lifecycle-delete content with posts. A cross-region media copy is required for DR and doubles media bytes — decide region-pair frequency by recovery objective, not by default everywhere.
- **Transcoding compute:** 100M photos/day. Batch images, use spot/preemptible workers for retryable jobs, generate only required variants, and avoid duplicate work with `(media_id, variant)` idempotency and content-hash dedupe. The 30s ready SLO is met with queues/autoscaling; overprovisioned always-on GPU/CPU is avoidable.
- **Counters and caches:** event aggregation removes a DB write per like/view and keeps hot posts from serializing; page-1 caches cut ranking/hydration work. Size caches from measured entry overhead (2× vs 4×) and retain 60% utilization headroom.
- **Search and logs:** index only searchable fields, retain index replicas only as needed for read load, and use lifecycle policies; sample high-volume logs/traces and cap metric cardinality. Do not store tokens or raw media in logs.
- **Unit economics:** track USD per 1,000 photo views, USD per PB-month and USD per processed upload; reserved capacity for baseline DB/CDN, spot for batch transcoding, and multi-CDN pricing. Optimization targets are set against those unit costs, not just total spend.
- **Trade-off to reject:** deleting raw after transcoding cuts storage by ≈87% but breaks the 11-nines source-of-truth claim and reprocessing; if the product chooses that, reduce the durability requirement explicitly rather than silently dropping the raw cost.

## 14. Scalability & Evolution

- **At 10× traffic:** 1B uploads/day; 1.157M photo views/s average (2.315M peak); 57.9k likes/s average (116k peak); 57.9k searches/s average (116k peak). Raw grows to ≈730PB/year. Timeline payload grows to 64TB → 1,800 nodes at 256GB after overhead/replication/headroom. The first bottlenecks are fan-out/timeline memory, counter/likes hot partitions and metadata DB write shards; search index/docs grow to ≈730TB/year logical and need more shards/replicas.
- **What breaks first:** (1) fan-out workers and timeline RAM for celebrity/active-follower fan-out; (2) hot-post like/comment counter shards; (3) metadata DB write partition and connection density; (4) search indexing throughput and segment merges; (5) CDN/origin egress and transcoding capacity. Mitigations are sharded counters, salted partitions, read replicas/regional cells, hierarchical/pull timelines, queue partitioning and index sharding.
- **At 100×:** one global cluster is not the answer. Shard into regional cells (home region for each user), keep media multi-region with local copies, route reads to the nearest cell, and federate search/Explore. Fan-out becomes per-cell and candidate membership can be precomputed for active users; cross-cell replication is asynchronous. Capacity, not algorithm, becomes the dominant design constraint.
- **Evolution path:** add regions without changing entity keys; migrate timelines in-place via dual-write/backfill and cutover flags; split DB shards by hash ranges with a routing table; add new media types/video by extending media variants and processing queues (new entity type, not a rewrite of raw storage); evolve ranking features and index mappings with replayable outbox rebuilds.
- **Re-sharding and backfill:** snapshot + outbox replay, idempotent destination writes, dual-read comparison, and a cutover flag; backfills run as throttled batch jobs with progress/rollback checkpoints. Private/authorization checks stay in the synchronous read path regardless of shard count.
- **Product evolution boundary:** Stories/Reels/live are out of scope; adding them would introduce ephemeral TTLs, video transcoding/streaming and different moderation, and should be a separate design that reuses this media/identity foundation.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 resumable upload | Upload service + raw object storage | Upload sessions, part capabilities, idempotent complete, 24 h orphan purge | App/gateway overload | Disconnect mid-part; resume; assert one post |
| FR2 home feed freshness | Feed service + timeline cache + fan-out workers | Hybrid fan-out, 2 s page cache, own-recent synchronous read | Timeline/counter cache shard loss | Flush a shard; measure p95 and rebuild correctness |
| FR3 profile grid | Post service + `author_posts` DB | Author-partitioned keyset grid with live visibility check | Metadata DB failover | Private-grid authorization test; failover drill |
| FR4 unique likes | Engagement service + `likes` DB | PK `(post_id, user_id)`, transactional outbox, retry-safe like/unlike | Metadata DB primary failure | Concurrent like/unlike property test; retry test |
| FR4 counts | Count aggregator + counter store | Event micro-batch, `event_id` dedupe, sharded counters, reconciliation | Broker bus outage | Inject consumer lag; compare counters with source rows |
| FR4 comments | Engagement service + comments DB | Keyset pagination, text moderation, comment-count aggregation | Moderation worker outage | Comment load test; moderation gate test |
| FR5 privacy/blocking | Graph service + CDN token authorization | Follow approvals, block checks, viewer-scoped signed URLs, live authz | Network partition / AZ failure | Block/revoke test; private URL access attempt |
| FR6 search/discovery | Search service + indexer + search index | Outbox-driven indexer, versioned docs, `search_after`, live filters | Search index corruption/lag | Delay indexer; verify filters and lag SLO |
| FR6 moderation/takedown | Moderation service + audit store | Classifier + report workflow, quarantine, cross-path takedown | Data corruption/bad deploy | Takedown drill across feed, grid, search, media |
| FR7 deletion/erasure | Post service + lifecycle purge jobs | Versioned tombstone, async object/index/cache purge, backup expiry | Regional outage | Erasure audit; backup expiry test |
| NFR 11-nines media | Raw/derived object storage + DR copy | Retained scrubbed raw, provider durability, cross-region copy | Media object storage unavailable | Restore one region from DR; durability review gate |
| NFR observability/cost | Telemetry + CDN + lifecycle tiering | SLO burn alerts, tracing, 98% CDN target, cold raw tier | Bad deploy | Monthly SLO review; cost-per-unit dashboard; canary |

## 16. Interview Follow-Up Questions

**Q1. Can you delete raw originals after transcoding to cut the 73PB/year?** That removes ≈87% of annual storage, but the raw original is the system of record for the 11-nines claim and reprocessing; derived variants alone cannot recreate a lost original. If the business accepts weaker durability and no reprocessing, delete raw explicitly and rewrite the NFR; otherwise cold-tier it after 60 days and keep the DR copy policy deliberate.

**Q2. Likes and counts must be exact at peak — what changes?** Exact per-view counts would force a serialized per-post update or a consensus/lease per hot post, reintroducing contention and reducing availability at 11.6k likes/s. The defensible design keeps the unique like row correct and makes counts eventual (p95 ≤5 s, p99 ≤60 s) with reconciliation; "exact" in the product should mean "converges to the source rows." If exact read-after-write counts were truly required, shard-and-sum with read quorum and accept higher latency/cost.

**Q3. The whole timeline cache cluster is lost at peak. What happens?** Reads fall back to pulling `author_posts` for the followed set, rate-limited with request coalescing so the metadata DB is not stampeded; p95 degrades, but feed availability remains. Rebuild active users first, then inactive users lazily; counters and search are unaffected. This is a production failure drill, not a data-loss event.

**Q4. A region serving private media loses its authorization dependency. Do you serve the image?** No. Private bytes fail closed with `503`; public CDN content can still serve from cache. Authorization/moderation freshness cannot be proven, and leaking private media is worse than a temporary 5xx. Failover to the home-region authority or a replicated auth cache with bounded staleness is the recovery path.

**Q5. A regional outage happens mid-upload. What is the user experience?** In-flight uploads resume from the last acknowledged part after routing to the DR/home region via the upload session (or restart if the session is unrecoverable); the post row is not created until completion. Metadata failover has RPO ≤5 min and media DR RPO ≤15 min; signed URLs may be reissued. No duplicate post should appear because publish is idempotency-keyed.

**Q6. The NSFW/copyright classifier is down. Do you auto-approve content?** No public auto-approval during the outage. Media remains `PROCESSING`/quarantined for others; the author can see their own pending post. Backlog jobs replay after recovery, with priority for high-reach accounts and reports. If the outage is prolonged, operators can use a slower manual queue; the trade-off is publish latency versus safety.

**Q7. Search does not show a just-published post. Is that a bug?** No — the index is eventual (p95 ≤2 min, p99 ≤5 min). The author sees the post immediately in feed/profile because those read the source row; other discovery paths catch up through the outbox. Deletes/takedowns are filtered at query/hydration time before the index catches up, so stale search cannot expose removed content.

**Q8. What changes if traffic grows 10× and private-account usage doubles?** Timeline RAM, fan-out amplification and metadata/concurrency shards break first; shard the timeline/DB, salt hot-post counters, enlarge search shards and move to regional cells. Higher private traffic lowers CDN cache reuse and increases authorization lookups, so add a replicated authorization cache with a bounded ≤5 s staleness and fail-closed behavior for private bytes. At 100×, federation and per-cell media copies are required; scripts that assume one global cluster or one search index no longer hold.
