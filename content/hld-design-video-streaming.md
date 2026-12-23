# Real-World Design: Video Streaming Platform (YouTube / Netflix)

Design a global video-on-demand (VOD) platform where creators upload large videos and viewers stream them on demand over adaptive HTTP streaming. The hard parts are not the CRUD catalog: they are multi-terabit global egress, a durable asynchronous transcoding pipeline, and keeping discovery, view counts, likes, and comments correct enough under extreme fan-out.

## 1. Problem Statement, Actors & Scope

YouTube-like user-generated VOD and Netflix-like catalog VOD share the same core: ingest large files once, process them into an ABR ladder, and deliver immutable segments from edge caches to millions of simultaneous viewers. This note scopes the system to VOD; live streaming, full DRM license internals, recommendation model training, and ad serving are hooks or excluded so the interview stays on upload, transcoding, delivery, and interaction correctness.

### Actors and stakeholders

- **Creators and uploaders**: individuals and studios uploading up to 4K / 10 GB files, managing metadata, visibility, and deletion.
- **Viewers**: anonymous and authenticated users on web, mobile, TV, searching, streaming, liking, and commenting.
- **Moderators and trust and safety**: review reports, enforce policy, remove CSAM/NSFW/abusive content.
- **Rights holders**: submit copyright claims and takedown notices; platform responds with removal and audit trail.
- **Platform operators**: SRE/on-call for availability and QoE, content operations, capacity planners.
- **Third parties**: multi-CDN vendors, codec/DRM license vendors, cloud object storage and key management providers.

### Core use cases

- Creator initializes upload, resumes after network loss, completes a 4K/10 GB file, and polls processing status.
- Viewer gets a signed manifest, starts playback quickly, and the player switches bitrates as bandwidth changes.
- Viewer searches by title, description, and tags, then opens a result.
- Viewer watches; a view is counted once per playback session; viewer likes/unlikes and posts paginated comments.
- Creator edits title/visibility or deletes a video; viewers immediately lose access.
- Moderator or rights holder triggers takedown; content and derivative segments stop serving.
- Admin applies geo-restriction and entitlement policy (DRM/offline download are P2 hooks).

### In scope

- VOD upload, resumable transfer, and processing into thumbnails, captions, and an HLS/DASH ABR ladder.
- Metadata, search, view-count, like, and comment flows, with consistency bounds.
- Global delivery through CDN with origin shielding, signed URLs, and entitlement checks.
- Creator lifecycle (edit, visibility, delete), moderation, copyright takedown, audit.
- Geo-restriction and DRM/offline entitlement flags as enforcement hooks, not full protocol design.
- Observability and cost controls for egress, storage, and transcode compute.

### Out of scope

- Live streaming, low-latency interactive streaming, and live-broadcast ingestion (hooks only).
- Full DRM license server, key exchange, and client security internals; only entitlement policy and key references.
- Full recommendation/ranking model training and personalized homepage feeds (hook: ranking service consumes index and events).
- Ad serving, auction, and ad measurement.
- Payments, subscriptions, and full licensing negotiation/royalty accounting.

### Assumptions and constraints

- **Assumption**: 100M DAU, 30 minutes/day average watch time, 3 Mbps average delivered bitrate, 1M new videos/day averaging 500 MB.
- **Assumption**: 3x peak factor over daily average for API and event traffic; 25-30% annual traffic growth.
- **Assumption**: raw originals are retained for re-transcoding and durability; transcoded renditions add roughly 1.5x raw bytes.
- **Assumption**: multi-region public-cloud deployment with at least 3 availability zones, object storage, and multi-CDN.
- **Assumption**: browse/search to a naive query is not sufficient; the platform product requires ranked, paginated search and near-real-time counts.
- **Assumption**: compliance targets are GDPR/CCPA-like privacy, DMCA-like notice-and-takedown, and CSAM reporting obligations; legal counsel owns the exact regimes.
- **Constraint**: public UGC must be streamable with minimal startup on unstable mobile networks; this implies ABR rather than single-file downloads.
- **Constraint**: raw ingestion is asynchronous because upload and transcode cannot hold an API request open.
- **Constraint**: stated costs use USD, not a currency symbol, for consistency with the note format.

## 2. Functional Requirements

- **FR1 (P0) Persistent upload**: a creator can upload a 4K video up to 10 GB; if the connection drops, the upload resumes from the last acknowledged part without retransmitting earlier parts. Acceptance: after an induced failure at 60% and reconnect, completed bytes advance from roughly 60% and the video reaches processing.
- **FR2 (P0) Smooth playback with ABR**: a viewer with entitlement can start playback with p95 startup under 2 seconds and the player can switch among delivered renditions as bandwidth changes. Acceptance: a throttled test client steps down and up a bitrate without a rebuffer pause beyond the QoE bound.
- **FR3 (P0) Creator management and ownership**: the owner can edit metadata, change visibility, and delete a video; only the owner (or authorized admin) may do so. Acceptance: non-owner edits are rejected, and after deletion or visibility change playback and metadata reads stop serving the video within the stated bound.
- **FR4 (P1) Search by title, description, and tags**: viewers can run cursor-paginated queries and see newly published or edited videos within the freshness bound. Acceptance: publish/edit/delete changes are searchable within 60 seconds (target), and a deleted video is never returned.
- **FR5 (P1) View counts**: views are counted with a defined eligibility rule (for example at least 30 seconds or 50% watched) at most once per playback session; totals are visible to viewers and creators. Acceptance: replaying the same session event batch does not increase the count, and counter lag is bounded.
- **FR6 (P1) Likes and comments**: an authenticated viewer can like/unlike idempotently and can post, list (cursor-paginated), and delete their own comments; moderation can hide comments. Acceptance: retrying a like or comment create does not duplicate it, and pages are stable under concurrent inserts.
- **FR7 (P1) Moderation and copyright takedown**: users can report content, rights holders can file claims, and moderators/admins can remove videos and derivative media. Acceptance: a takedown denies new playback tokens and purges or blocks segment delivery within the takedown SLO, with an audit record.
- **FR8 (P2) Geo-restriction and offline entitlement hooks**: platform policy can restrict playback to allowed regions and issue time-limited offline download entitlements. Acceptance: a request outside the allowlist receives 403 and no usable signed manifest token; this is a hook, not full DRM design.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability, playback (Target) | successful segment + manifest requests | 99.99% monthly | Streaming is the revenue and habit surface; CDN and multi-AZ make this achievable. |
| Availability, API/upload (Target) | 5xx-free request ratio | 99.95% monthly | Upload and metadata tolerate short retries; full 99.99% is not cost-effective. |
| Playback startup latency (Target) | time from manifest request to first rendered frame, p95 / p99 | under 2 s / under 4 s | Startup is the dominant QoE complaint; requires small segments and preload. |
| Rebuffer QoE (Target) | stalled watch time / total watch time | under 0.5%; bitrate downshift recovery within 2 segments | Rebuffering predicts abandonment more than average bitrate. |
| Upload and publish latency (Target) | resume-state response p95; publish-ready p95 for 30-minute source | under 1 s; under 60 minutes | Users accept long processing if progress is visible; 4K transcode is the long pole. |
| Throughput (Derived) | concurrent streams / peak egress | 2.08M / 6.24 Tbps | Drives CDN capacity, segment caching, and origin shielding. |
| Scalability (Target) | traffic increase without redesign | 10x within a year of capacity investment | Must scale horizontally across CDN, transcoders, and data partitions. |
| Durability (Target) | raw original and processed object durability | object-store 11-nines within region; cross-region copy for catalog | Originals are the re-transcode source of truth and must not be lost. |
| Consistency, view counts (Target) | count freshness at read; duplicate inflation | under 60 s; under 0.1% | Counters are social proof, not billing; bounded eventual accuracy is acceptable. |
| Consistency, search (Target) | publish/edit/delete visibility; query p95 | under 60 s; under 200 ms | Search must not show deleted content and must stay fast at 10x. |
| Consistency, likes/comments (Target) | read-your-writes per user; duplicate writes | immediate on primary key; zero duplicate per retry | Social actions are user-visible and retry-prone; idempotency and per-key linearizability suffice. |
| Security and privacy (Target) | signed URL lifetime; unauthorized playback | 5-15 minutes; zero entitlement bypass | Prevents hotlinking and presigned-URL abuse; short TTL limits leak damage. |
| Disaster recovery (Target) | RTO for playback / metadata; RPO for metadata | 1 hour / 15 minutes | Playback can survive on replicated CDN/object data; metadata needs frequent backups. |
| Observability (Target) | SLI coverage of P0/P1 paths; alert delivery | all P0 paths instrumented; paging alerts within 5 minutes | QoE and pipeline failures are invisible without end-to-end metrics. |
| Cost efficiency (Target) | CDN hit ratio; egress cost per stream-hour | hit ratio at least 95% (target 99%); cost tracked per unit | Egress dominates total cost; cache ratio and codec choice are the main levers. |

## 4. Capacity Estimation

| Input | Value | Label |
|---|---|---|
| Daily active viewers | 100M | Assumption |
| Average watch time per viewer | 30 min/day | Assumption |
| Average delivered bitrate | 3 Mbps | Assumption |
| Average concurrent streams | 100M x 30/1440 = 2.08M | Derived |
| Average egress | 2.08M x 3 Mbps = 6.24 Tbps | Derived |
| Peak egress (3x average) | 6.24 Tbps x 3 = 18.72 Tbps | Derived |
| New videos per day | 1M | Assumption |
| Average raw video size | 500 MB | Assumption |
| Raw ingest per day | 1M x 500 MB = 500 TB/day | Derived |
| Transcoded renditions | 1.5x raw = 750 TB/day | Derived |
| Total stored per day, raw retained | 500 TB + 750 TB = 1.25 PB/day | Derived |
| Annual stored, raw retained, no replicas | 1.25 PB x 365 = 456 PB/year | Derived |
| Annual growth | 25-30% | Assumption |
| Peak API/event multiplier | 3x daily average | Assumption |

Traffic math: 100M DAU each watching 30 minutes means 50M watch-hours/day, or 2.08M average concurrent streams; at 3 Mbps that is 6.24 Tbps average egress. With the stated 3x peak multiplier, peak egress is ~18.7 Tbps. This is the reason CDN and origin shielding are mandatory: origin servers and application nodes cannot originate this traffic at acceptable cost. Daily delivered bytes are roughly 6.24 Tbps x 86,400 s / 8 = about 67 PB/day.

Raw retention decision: originals are retained for re-transcoding (new codecs, new ladders, rights changes) and durability. Lifecycle tiers originals hot for roughly 30-90 days, then into cheaper cold/archive storage, with restore latency accepted for rare re-transcode. Raw bytes are included in the 456 PB/year total; replication and backup copies are separate and excluded from that headline number but sized in storage planning (for example 3x within-region plus a cross-region copy implies 1-2 PB/year of replica footprint beyond the logical total).

Request and compute estimates:

- Uploads: 1M/day = 11.6/s average, 35/s at 3x peak; metadata write QPS is small, but 500 TB/day of ingress is not.
- Resumable upload parts: 8-64 MB per part; a 10 GB file at 64 MB is about 160 parts, at the 5 MB minimum about 2000 parts, staying under the 10,000-part limit. Part size adapts upward for old clients and very large files.
- Search: assume 10 searches/viewer/day; 1B/day = 11.6k QPS average, about 35k QPS at peak; index must shard.
- Comments: assume 2% of viewers comment twice; 4M/day = 46 QPS average, about 139 QPS at 3x peak; per-video hot comments need caching of first page only.
- Likes: assume 5% of viewers interact; 5M/day = 58 QPS average, about 175 QPS peak.
- View events: 2.08M concurrent sessions emitting a batched event every 30 seconds is about 69k events/s average, up to 200k/s peak; this is why events are streamed and aggregated, never synchronously applied per view.
- View definition: at least 30 seconds watched or 50% of duration, whichever is shorter; one view per playback session, deduplicated.
- Transcode compute: 1M videos/day x 0.5 hour x 5 renditions x 2x realtime factor = 5M core-hours/day, about 208k cores continuously; 90% utilization pushes provisioning to roughly 230k cores, before spot/preemption savings. This is a separate major cost line from egress.

Derived implications: metadata APIs are modest in QPS but the catalog and search index are large; egress and storage dominate; transcoding needs massive elastic compute with per-chunk fault isolation. Search index freshness, view aggregation, and comment pagination are the data-plane correctness problems.

1-year and 5-year: at 30% annual growth, traffic is 1.3x after one year (about 8.1 Tbps egress, 1.6 PB/day ingest) and 1.3^5 = 3.71x after five years (about 23 Tbps, 4.6 PB/day, 1.7 EB/year stored). At 10x (10M uploads/day, 20.8M concurrent, 62.4 Tbps) and 100x (208M concurrent, 624 Tbps), CDN, transcode capacity, and data partitions all need deliberate scaling; the architecture in section 7 is designed to shard along those axes.

## 5. API Design

| Method and path | Auth | Purpose |
|---|---|---|
| POST /v1/uploads | creator OAuth scope | Initialize an upload session; returns upload_id, video_id, part size, expiry. |
| GET /v1/uploads/{uploadId} | owner | Return session state and acknowledged/missing part numbers for resume. |
| POST /v1/uploads/{uploadId}/parts/{partNumber} | owner | Mint a short-lived signed part URL; idempotent by part number. |
| POST /v1/uploads/{uploadId}/complete | owner | Finalize upload, verify part list, enqueue processing; idempotent. |
| GET /v1/videos/{videoId} | public or eligible | Metadata, status, visibility, counts (eventually consistent). |
| PATCH /v1/videos/{videoId} | owner | Edit title, description, tags, visibility. |
| DELETE /v1/videos/{videoId} | owner or admin | Soft delete, revoke playback, schedule purge. |
| GET /v1/videos/{videoId}/manifest | viewer with entitlement | Return signed manifest URL for HLS or DASH; refuses deleted/geo-blocked content. |
| GET /v1/search?q=&cursor=&limit= | public | Cursor-paginated search by title, description, tags. |
| GET /v1/videos/{videoId}/comments?cursor=&limit= | public | Keyset-paginated comments, newest first. |
| POST /v1/videos/{videoId}/comments | authenticated viewer | Create comment; Idempotency-Key supported. |
| PUT or DELETE /v1/videos/{videoId}/like | authenticated viewer | Like/unlike; idempotent per (video, user). |
| POST /v1/view-events | viewer/session token | Submit a batch of playback events; retry-safe by event_id. |
| POST /v1/reports and /v1/admin/videos/{videoId}/takedown | reporter / moderator or admin | File report; enforce takedown; audit. |

AuthN uses OAuth2/OIDC JWTs for users and creators; public reads still need abuse throttling and a session or device identity. AuthZ checks ownership for creator mutations, role scopes for moderators/admins, and entitlement for playback (subscription/age/geo/DRM policy). Upload sessions are owner-bound; part URLs are scoped to (upload_id, part_number) and expire quickly. All writes that can be retried accept `Idempotency-Key`; view events are idempotent per `event_id`. List APIs use opaque keyset cursors, not offsets, and return `next_cursor`; page size is capped. Rate limits apply per user, per IP, and per creator; upload bandwidth and concurrent sessions have quotas. The API is versioned in the path (`/v1`), and errors use stable codes with request IDs.

```http
POST /v1/uploads
Authorization: Bearer <creator-token>
Idempotency-Key: upload-init-7f3a
Content-Type: application/json

{"size_bytes":10737418240,"content_type":"video/mp4","title":"Summit 4K","visibility":"private"}
```
```json
{"upload_id":"up_9f2","video_id":"vid_123","part_size_bytes":67108864,"expires_at":"2026-12-24T00:00:00Z"}
```

```http
GET /v1/uploads/up_9f2
```
```json
{"state":"UPLOADING","received_parts":[1,2,3,4],"missing_parts":[5,6,7],"expires_at":"2026-12-24T00:00:00Z"}
```

```http
GET /v1/videos/vid_123/manifest?protocol=hls
Authorization: Bearer <viewer-token>
```
```json
{"video_id":"vid_123","manifest_url":"https://cdn.example/master.m3u8?token=...&expires=...","drm":"NONE","expires_at":"2026-12-23T03:00:00Z"}
```

```http
POST /v1/view-events
{"events":[{"event_id":"e1","video_id":"vid_123","session_id":"s9","watched_ms":30000,"event_time":"2026-12-23T02:45:00Z"}]}
```
```json
{"error":{"code":"UPLOAD_PART_MISMATCH","message":"part checksum mismatch","request_id":"req_7"}}
```

Status and error mapping: 400 malformed input; 401 missing/invalid token; 403 not owner, not entitled, or geo-blocked; 404 unknown video; 409 idempotency or upload-state conflict; 410 deleted content; 413 file too large; 416 part range mismatch; 422 unsupported codec/container (poison upload); 429 rate limit; 503 transient dependency failure with Retry-After.

## 6. Data Model

| Entity | Key and partition | Main fields | Consistency and retention |
|---|---|---|---|
| Video asset | video_id UUID, hash-sharded | creator_id, title, description, tags, visibility, duration_ms, status, deleted_at, drm_policy_id | Strong per-video writes; soft delete then hard purge via lifecycle schedule. |
| Upload session | upload_id, hash-sharded | video_id, creator_id, expected_size, part_size, checksum_algo, state, expires_at | Strong session state; expires after idle window; parts expire with session. |
| Upload part | (upload_id, part_number) | etag, size_bytes, checksum, received_at | Idempotent upsert per part; source for resume and completion check. |
| Rendition | (video_id, rendition_id) | codec, resolution, bitrate_kbps, status, output_prefix | Eventual via processing status; one row per rung. |
| Manifest and segment | object key, not relational | video_id, rendition_id, segment_seq, duration_ms, checksum, object_key | Immutable objects; long retention; manifest version referenced by playback. |
| Metadata/search document | doc_id = video_id | title, description, tags, visibility, moderation_state, index_version, indexed_at | Eventually consistent with metadata DB; rebuilt from outbox replay. |
| View event | partition key video_id | event_id, session_id, user_id or anon, watched_ms, event_time, bucket | At-least-once delivery; dedup by event_id and session/bucket; short retention. |
| View counter | (video_id, time_window) plus rollup | delta, total, updated_at | Eventual, bounded freshness; idempotent rollup; never row-update per view. |
| Like | (video_id, user_id) unique | created_at | Strong per pair; idempotent create/delete; no row-update per view. |
| Comment | (video_id, created_at, comment_id) | author_id, body, state, parent_comment_id | Strong per partition; keyset pagination avoids offset drift. |
| Moderation case and report | case_id; index by (video_id, state) | reporter_id, reason, state, reviewer_id, decision_at | Strong audit writes; append-only events; retention per policy. |
| Rights claim and DRM/geo policy | claim_id; policy_id | claimant, asset_match, policy, geo_allow/deny, key_id, offline_allowed | Strong for enforcement reads; audit; legal hold blocks purge. |

Sharding and replication: catalog and social tables shard by video_id so a viral video's likes, comments, and view rollups colocate in one logical partition group; write-heavy counters are further sharded by time bucket to avoid a single hot partition. Use quorum replication for metadata and likes/comments, with a primary-region writer and cross-region read replicas; accept bounded replica staleness on public reads. Object stores hold raw and processed media under separate prefixes with versioning and lifecycle policy; manifests and segments are immutable. Search lives in a dedicated index, not in the relational database. Counter cache is disposable and rebuildable from view events.

Consistency model: video ownership, visibility, upload state, and likes/comments are read-your-writes or strongly consistent on their primary keys. View counts are eventually consistent with a target freshness of 60 seconds and bounded duplicate inflation. Search is eventually consistent within 60 seconds and must exclude deleted/unpublished documents. Takedown is enforced synchronously at the entitlement/manifest layer, while cache purge and index removal are asynchronous.

Schema evolution: additive nullable columns, backfill jobs with dual-read, and versioned search documents (`index_version`); metadata changes emit outbox events so the indexer can rebuild or reindex without touching the write path. Upload session format changes are versioned per session; old clients keep the old behavior until expiry. Deletion is soft delete first, then a purge pipeline removes raw objects, processed segments, thumbnails/captions, search docs, comments, and counters; backups expire on their own retention schedule and are excluded from live reads.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Creator["Creator client"] -->|"HTTPS JSON, sync"| UploadAPI["Upload API"]
    UploadAPI -->|"session state, sync"| MetaDB[("Metadata DB")]
    UploadAPI -->|"presigned part URLs"| RawStore[("Raw object store")]
    Creator -->|"multipart PUT, sync"| RawStore
    RawStore -->|"ObjectCreated event, async"| EventQ["Upload event queue"]
    EventQ --> Orches["Transcode DAG orchestrator"]
    Orches --> Workers["Chunk transcode workers"]
    Workers --> Packager["HLS and DASH packager"]
    Packager --> Processed[("Processed store and manifests")]
    Packager -->|"processing status, async"| MetaDB
    MetaDB -->|"outbox CDC, async"| Indexer["Search indexer"]
    Indexer --> SearchIdx[("Search index")]
    Processed --> OriginShield["CDN origin shield"]
    OriginShield --> CDN["CDN edge PoPs"]
    Viewer["Viewer client"] -->|"manifest and segments, sync"| CDN
    Viewer -->|"search and metadata, sync"| ReadAPI["Read API gateway"]
    Viewer -->|"view events batch, async"| ViewTracker["View tracker"]
    Viewer -->|"likes and comments, sync"| SocialAPI["Likes and comments service"]
    ReadAPI --> MetaDB
    ReadAPI --> SearchIdx
    Auth["Auth and entitlement"] --> ReadAPI
    Auth --> UploadAPI
    SocialAPI --> MetaDB
    ViewTracker --> Kafka["Kafka view events"]
    Kafka --> Agg["Flink aggregation"]
    Agg --> CounterStore[("Counter cache and aggregates")]
    Agg -->|"batch rollup, async"| MetaDB
    Creator -->|"edits and reports, sync"| Admin["Admin and moderation console"]
    Viewer -->|"reports, sync"| Admin
    Admin --> Moderation["Moderation and rights service"]
    Moderation --> MetaDB
    Moderation -->|"takedown, async"| CDN
    Moderation -->|"takedown, async"| Processed
    UploadAPI --> Moderation
```

Component responsibilities: the upload API owns sessions, authorization, and presigning; the raw object store is the durable source of truth for uploads; the event queue and orchestrator turn completion into an idempotent DAG; chunk workers and the packager produce renditions, manifests, thumbnails, and captions; the metadata DB owns catalog, social, and lifecycle state; the search indexer keeps a queryable copy; the read API and entitlement service gate discovery and playback; CDN and origin shield deliver segments; view tracker, Kafka, Flink, and counter store aggregate views; the social service owns likes and comments; the moderation service owns reports, policy enforcement, rights, DRM/geo policy, and audit.

Happy paths, with synchronous versus asynchronous hops marked:

1. **Upload (mixed)**: creator calls upload API synchronously to create a session; parts go directly to object storage via signed URLs; object-created event is asynchronous; completion is synchronous at the API but processing is asynchronous.
2. **Processing (async)**: queue event starts an idempotent DAG keyed by (video_id, pipeline_version); chunks transcode in parallel; packager writes manifests and segments; status updates flow back asynchronously.
3. **Discovery (sync)**: viewer calls read API gateway; metadata reads hit the DB or cache; search reads hit the dedicated index; entitlement gating is synchronous.
4. **Playback (sync at edge, async for counts)**: viewer fetches a signed manifest, then segments from CDN; a cache miss goes to origin shield then processed storage; playback emits batched view events asynchronously.
5. **Social (sync write)**: likes/comments write to the primary key with idempotency; like counts and view counts flow through asynchronous aggregation.
6. **Takedown (mixed)**: moderator action writes synchronously with audit; token issuance blocks immediately; CDN purge and object/index deletion run asynchronously.

Storage and caching choices: object storage for raw and processed media because segments are immutable and durability is high; relational metadata DB because ownership, visibility, and social pairs need transactions; a dedicated search index because full-text relevance and typo tolerance are not relational strengths (see [Search Engine Design](hld-design-search-engine.md)); a cache for hot counters and first comment pages (see [Caching](hld-caching.md)); CDN plus origin shield for immutable segment fan-out (see [CDN & Media](hld-cdn-media.md) and [Databases & Storage](hld-databases.md)); queue/stream processing for ingestion and view events (see [Messaging & Async](hld-messaging.md)).

## 8. Component Deep Dives

### 8.1 Ingestion, resumable upload, and the transcode DAG

The creator never streams a 10 GB body through the API fleet. The upload API creates a session and returns presigned, owner-bound part URLs; the client uploads 8-64 MB parts with per-part checksums, retries independently, and asks the session for acknowledged parts after failure. Part size adapts to file size to stay under the object store's 10,000-part limit. Completion is idempotent and verifies the part list and checksums before enqueuing work; a duplicate complete returns the same video state.

Processing is a DAG, not one job: probe/demux, split into GOP-aligned 4-6 second chunks, fan out per rendition (360p through 4K; H.264 for compatibility, VP9/AV1 where device support justifies encode cost), then package HLS/DASH manifests, generate thumbnails and caption sidecars. Each chunk is a retryable task keyed by source content hash and pipeline version, so a worker crash or duplicate queue delivery reprocesses the same chunk without producing duplicate segments. Per-chunk isolation means a missing 4K mesh does not block 720p publication; the orchestrator marks each rendition independently.

Failure behavior: transient errors retry with exponential backoff and jitter; permanent errors (unsupported codec/container, invalid media, virus scan hit) quarantine the video, emit a clear creator error, and move the message to a dead-letter path for inspection. The orchestrator has a per-job deadline and a max-retry budget; a poison upload cannot block the shared queue forever. Workers checkpoint completed chunk outputs and can be preempted without losing finished work.

Alternatives: synchronous monolithic encoding (simple, fails retries and ties an API request to hours of CPU) and a single whole-file job per rendition (simpler scheduling, poor fault isolation and slower publish). The chunk DAG wins for parallel throughput, retry granularity, and codec migration; its cost is orchestration complexity and many small object writes. The full scheduler and worker mechanics reuse [Messaging & Async](hld-messaging.md) patterns.

### 8.2 ABR delivery, CDN, origin shield, and viral hot objects

Each video is a master manifest plus per-rendition sub-manifests and 4-6 second media segments. The player measures throughput and buffer level and requests the next segment at the highest sustainable rung; short segments reduce startup and switch lag, at the cost of more requests and slightly worse compression. The initial segment and manifest are preloaded to hit the p95 startup target, and the ladder includes a low-bitrate rung for unreliable mobile links.

Segments are immutable, so they carry long `Cache-Control: public, max-age=31536000, immutable`; manifests are short-lived because tokens and rendition sets change. The viewer receives a signed manifest URL from the entitlement service; CDN token validation and geo checks happen at the edge, while segment requests carry short-lived tokens so hotlinking is limited. The manifest must be served fresh enough to reflect takedowns and entitlement changes.

Origin shield sits between edge PoPs and processed object storage. For a viral video, thousands of edges miss simultaneously on the first segments; the shield collapses those misses to one origin request per key and coalesces in-flight requests, preventing a cache stampede. This is the mechanism that makes the 6.24 Tbps egress affordable: edges serve the overwhelming majority of bytes and the origin sees only misses. A target hit ratio of 95-99% implies origin egress of roughly 1-5% of total, still 0.67-3.4 PB/day at 6.24 Tbps, which is why shield placement and request coalescing matter beyond generic caching. Multi-CDN failover routes around a degraded PoP or vendor; health checks and DNS/steering move traffic, with signed token formats shared across vendors.

Alternatives: progressive MP4 downloads (simpler client, no bitrate adaptation, poor cache granularity, high startup) and serving from application servers (infeasible at this egress and cost). The trade-off in segment duration is startup and switch responsiveness versus cache efficiency and encode/request overhead; the choice is 4-6 seconds with adaptive ladder tuning, revisited with QoE data.

### 8.3 View counts, likes/comments, and search consistency

A view is a playback session meeting the eligibility rule, not an HTTP request. Clients batch playback events containing event_id, session_id, video_id, watched_ms, and event_time. The view tracker publishes to Kafka partitioned by video_id; Flink deduplicates by event_id and by (session_id, time bucket), evaluates eligibility over a sliding window, and increments sharded window deltas. Deltas flush to a counter cache for read fan-out and roll up in batches to the metadata DB. The metadata row is never updated once per view: on a viral video with tens of thousands of views per second that would serialize the hot row. Readers see counts within the 60-second bound; reconciliation replays raw events for a time range to repair a dropped batch. Anti-fraud can reject or downweight events (for example, known bot fingerprints) without making counters strongly consistent.

Likes use a unique (video_id, user_id) row so a retried PUT creates one like; unlike is an idempotent delete and a duplicate event does not decrement below zero. Counts are derived asynchronously and are bounded eventually consistent. Comments are stored in a per-video partition ordered by (created_at, comment_id); listing uses a keyset cursor, so concurrent inserts never duplicate or skip a page, unlike `OFFSET` pagination. Comment state (`VISIBLE`, `HIDDEN`, `DELETED`) is enforced at read time. A hot video's first comment page and its like count can be cached, but comment writes go to the primary key.

Search indexing is driven by an outbox/CDC stream from the metadata DB, not by writing to two systems in one transaction. The indexer consumes versioned metadata events, writes documents keyed by video_id with `index_version` and `indexed_at`, and removes documents on delete or unlist. Search queries use the dedicated service for BM25 relevance, typo tolerance, and filters (visibility, moderation state, geo); a missing or stale index must never leak deleted content because the read path rechecks visibility and the indexer deletes on the event stream. Freshness target is 60 seconds; an index rebuild and alias swap is the repair path. This is the same trade-off discussed in [Search Engine Design](hld-design-search-engine.md), now with an explicit freshness bound and delete propagation rather than a single "use Elasticsearch" row.

Alternatives: synchronous count updates and full-text search in the relational database. Both are simpler, but the count path collapses under viral fan-out and relational `LIKE` queries lose relevance, typo tolerance, and index scaling. The chosen path accepts eventual counts and search for availability and cost, with explicit freshness SLOs and reconciliation.

### 8.4 Moderation, copyright, DRM, and geo policy

UGC requires controls before and after publication. At minimum, uploads pass automated checks (malware, known CSAM hash matching via an approved service, NSFW/abuse classifiers as appropriate) and can be published only after clean results; a quarantine state allows creator-visible pending status while checks run. Reports from viewers and claim notices from rights holders become moderation cases with an audit trail; takedown is a synchronous policy change at the entitlement/manifest layer (new tokens are refused immediately) and an asynchronous purge of processed objects, CDN caches, search documents, and thumbnails. Repeat-infringer policy and counter-notice workflows are product/legal choices, not storage design.

DRM in this note is a requirement and enforcement hook, not a license-server design: entitlement service attaches a policy (allowed, protected, region list, offline allowed) and a key reference; playback tokens are time-limited and bound to the video and viewer session. Geo-blocking uses IP/device signals at token issuance and CDN edge validation; offline downloads, if enabled (P2), require a separate time-limited license, encrypted local storage, and revocation on subscription/takedown changes. The note deliberately stops before Widevine/PlayReady/FairPlay license exchange, key rotation, and secure playback path internals.

Alternatives: no moderation or a purely manual queue (cheaper, unacceptable legal and brand risk for public UGC); full DRM for all content (costly for free UGC, unnecessary for public videos). A risk-tiered approach — automated scan for all, DRM/geo policy where licensing demands it — is the recommendation. Compliance obligations are assumptions to confirm with legal, not claims in this design.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Upload path | Direct presigned multipart with resumable session | Proxy through API servers | Offloads 500 TB/day from app tier and survives flaky clients; costs session state and signed-URL abuse controls. |
| Processing model | Async chunk DAG, per-rendition isolation | Synchronous whole-file transcode | Parallel, retryable, fault-isolated; more orchestration and small-object overhead. |
| Delivery | HLS/DASH ABR over multi-CDN with origin shield | Progressive MP4 from origin | Adaptive quality, short startup, cacheable segments; complex packaging, token, and CDN failover. |
| Count correctness | Streamed aggregation with bounded eventual counts | Synchronous DB increment per view | Survives viral fan-out; readers tolerate up to 60 s lag and rare corrections. |
| Discovery | Dedicated search index fed by outbox | SQL full-text search | Better relevance and scale; eventual index and delete propagation need reconciliation. |
| Moderation and rights | Pre-publish scans plus post-publish reports and takedown | Manual review only | Bounds legal exposure; adds scan latency, false positives, and review capacity cost. |
| DRM/geo | Policy flags and signed entitlement tokens with hooks | Full DRM license server for all content | Matches VOD scope and cost; protected/offline content later needs the full design. |

## 9. Distributed Systems Considerations

- **Idempotency everywhere retryable**: upload init/part/complete, like/unlike, comment create, and view-event ingestion all carry idempotency or natural keys; retries after client timeouts must not duplicate objects or counts.
- **At-least-once messaging with dedup**: object-store events and queue deliveries can repeat; the DAG is keyed by (video_id, pipeline_version) and chunk outputs by content hash, and view ingestion deduplicates event_ids in Flink. This prevents duplicate segments and inflated counts.
- **Transactional outbox for cross-system consistency**: metadata writes and outbox rows commit together; the indexer and counters consume the stream. This avoids dual-write divergence between the DB and search, at the cost of a small publish lag.
- **Eventual consistency with stated bounds**: view counts and search are eventual (60 seconds), likes/comments/video state are per-key strong. Product behavior and tests must use these bounds, not assume global linearizability.
- **Partitioning and hot keys**: all media-related entities shard by video_id, but a viral video's view and like writes would still hit one partition set; windowed counter shards and per-video aggregation spread load. Comments can be read from cache for the first page, while writes stay partitioned.
- **Replication and failover**: metadata uses synchronous quorum within region and async cross-region replication; the primary-region writer fails over with fencing. Public reads may serve bounded-stale replicas. Object storage uses versioning and cross-region replication for disaster recovery.
- **Backpressure**: transcode queues use bounded work queues and per-creator concurrency limits; upload completion returns 202 even when queues are deep, but admission control and queue-age SLOs prevent unbounded latency. View ingestion can sample/drop low-value telemetry before it degrades playback.
- **Retries, timeouts, and circuit breakers**: bounded retries with jitter for idempotent operations; no blind retries on non-idempotent writes; circuit breakers around DB, search, and moderation dependencies so a slow dependency degrades discovery, not playback.
- **Lease-based ownership**: the DAG orchestrator uses leases so a crashed scheduler's jobs are reassigned; segment writes are content-addressed, making duplicate workers harmless.
- **Clock skew**: view-window eligibility and freshness windows use event time plus bounded clock skew allowance; bucket keys derive from server-ingested event time, not client-local time alone.
- **Reconciliation**: replayable event logs and object-store listings repair counters, search docs, and orphaned uploads; periodic jobs compare DB state to storage and index state.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User impact | Degraded behavior | Recovery and consistency caveat |
|---|---|---|---|---|
| App/gateway instance loss | health checks, 5xx rate, LB target failures | brief failed API calls in one zone | Retries route to healthy instances; CDN playback unaffected | Rolling replacement; session state is externalized, so no local state is lost. |
| Metadata DB primary failover | replication lag, write errors, DB health alarm | metadata edits and new likes/comments pause briefly | Reads from replicas; playback manifest already issued continues | Promote replica with fencing; retry queued writes; a small window of replicated writes may need replay. |
| Object store outage or throttling | upload error rate, storage 5xx, slow part PUTs | uploads stall; existing cached playback continues | Resume sessions keep acknowledged parts; CDN serves cached segments | Retry with backoff and alternate presign path; never delete session state; part-level idempotency prevents corruption. |
| Queue/broker backlog or failure | consumer lag, queue age, broker health | new uploads wait in processing; no playback impact | Backpressure and admission control; deduplicate retried publishes | Resume consumers; poison messages to DLQ; replay events by key; processing can be retried idempotently. |
| Transcoder worker failure | job timeout, worker heartbeat, retry metrics | specific renditions delayed | Chunk retries on another worker; other renditions may publish first | Preemptible workers lose only in-flight chunks; checkpoints and content-hash outputs avoid duplicate work. |
| CDN edge/PoP degradation | edge error rate, synthetic probes, QoE drop | some viewers see slower startup or rebuffering | Multi-CDN steering and origin shield fallback; lower bitrate rung | Drain bad PoP, fail over DNS/steering, purge or re-warm caches; origin egress may spike temporarily. |
| Network partition or offline client | client retries, disconnected sessions, event gaps | upload/playback pauses for the affected client | Resume from acknowledged part; viewer retries manifest; client-side buffer | Server reconciles with session state; duplicate view events dedup; no server-side data loss. |
| Availability-zone failure | zone health alarms, cross-zone error spikes | capacity loss; in-flight jobs and requests fail | Traffic shifts to surviving zones; replicas serve metadata; CDN unaffected | Rebalance workers and primaries; retry idempotent requests; confirm replication caught up before failback. |
| Regional outage | regional health, DNS/steering, cross-region replication lag | that region's users lose fresh metadata; playback may fall back to other regions | Route to healthy region; stale read replicas serve catalog; CDN serves cached/remote content | Failover with RPO target 15 minutes for metadata; objects come from replicated stores; reconcile post-failback. |
| Bad deploy or data corruption | canary error rate, schema checks, integrity jobs, differential counts | wrong counts, broken indexing, or unreadable assets | Feature flags pause new pipeline versions; read path rejects bad documents | Roll back deploy, restore from versioned objects/backups, rebuild index and counters from source events; soft-deleted evidence retained for audit. |
| Poison upload or codec failure | probe failure, scanner hit, repeated identical worker errors | one video fails and creator gets an error | Quarantine video, classify permanent error, notify creator | DLQ with bounded retry budget so shared workers are not blocked; creator resubmits corrected file. |
| Takedown propagation failure | token issue vs purge status mismatch, audit lag | removed content may still be reachable from warm caches | Entitlement layer blocks new tokens immediately; edge may serve already-cached segments until purge | Re-run purge, invalidate manifests, verify segment/token denial; audit record proves enforcement intent. |

## 11. Security & Compliance

- **AuthN and authZ**: OAuth2/OIDC for users/creators, short-lived JWTs, role scopes for moderators/admins, ownership checks on every creator mutation, and entitlement checks on every manifest issuance. Admin APIs are separate, audited, and MFA-protected.
- **Presigned upload abuse**: bind part URLs to upload_id and part number, short expiry, enforce declared size/content type, verify checksums, cap concurrent sessions and bandwidth per creator, and scan before publish. A leaked URL should allow at most one part within its lifetime.
- **Signed CDN URLs and hotlinking**: short-lived tokens bound to video, session, region, and policy; token validation at edge; deny deleted/taken-down assets at token issuance even if a cached segment exists.
- **DRM and geo**: DRM policy and key references are stored, not invented; geo allow/deny is evaluated from trusted IP geography plus account policy. Offline entitlements are time-limited and revocable. These are requirements and hooks; the note does not claim a complete DRM implementation.
- **Encryption and keys**: TLS in transit, server-side encryption at rest per bucket and database, KMS-managed keys with rotation and least-privilege access; secrets never in client config or logs.
- **Moderation and child safety**: automated scanning (malware, NSFW/abuse classifiers), hash-matching for known CSAM through an approved provider, user reports, reviewer workflow, and audit. **Assumption**: CSAM detection and reporting obligations apply and require a documented escalation path with legal/child-safety specialists; exact reporting timelines depend on jurisdiction.
- **Copyright**: notice-and-takedown and counter-notice workflow with a rights-claim store, review queue, and repeat-infringer policy. **Assumption**: DMCA-like obligations apply; this is not legal advice.
- **Privacy and deletion**: minimize PII (prefer anonymized session IDs for view analytics), support user deletion requests across metadata, social data, and analytics within a stated window (for example 24-96 hours), and document that backups expire on their own schedule. Retention applies to view events and audit logs with legal-hold exceptions.
- **Audit**: append-only records for moderation decisions, takedowns, rights claims, admin access, and entitlement changes; reviewed and retained per policy.
- **Compliance regimes**: **Assumption** labels cover GDPR/CCPA-like privacy, copyright, and child-safety duties; the organization must confirm the actual regimes, data residency, and retention before launch.

## 12. Observability & Operations

- **QoE SLIs**: playback startup p95/p99, rebuffer ratio, session abandonment, bitrate distribution, and segment error rate, segmented by region, ISP, device, and CDN.
- **Pipeline SLIs**: upload success rate, resume success, part error rate, publish latency, transcode queue age, worker failure rate, retry/DLQ counts, and per-rendition completion rate.
- **Service and data SLIs**: API 5xx and p95 latency, search freshness and query latency, view counter lag, like/comment latency, takedown enforcement time, and CDN hit ratio/origin egress.
- **Alerting**: burn-rate alerts on availability and startup SLOs; queue age and backlog size; search freshness breach; counter lag; CDN hit ratio drop; purge failures. Alerts link to runbooks with owner and rollback steps.
- **Metrics and logs**: structured logs with request_id, video_id (hashed or sampled for high-cardinality care), session_id, region, and outcome; do not log full titles, comment bodies, or email addresses. Avoid unbounded label cardinality from user_id or raw video_id.
- **Distributed tracing**: trace upload init, complete, DAG orchestration, packaging, manifest issuance, and playback token flows; sample view-event ingestion and search indexing, propagate a correlation ID across async hops with trace context in queue messages.
- **Dashboards**: an end-to-end QoE dashboard, ingestion/transcode dashboard, data freshness dashboard (search, counts, index), and cost dashboard (egress by CDN, origin share, storage tier, transcode hours).
- **Deploy and rollback**: canary by region and by a small video cohort; feature-flag pipeline versions and new codec ladders; keep the previous manifest/rendition set for rollback. CDN config and token-signing changes roll out through staged domains with synthetic playback probes.
- **Capacity and headroom**: load tests for manifest bursts, per-region egress headroom, transcode queue depth under peak uploads, and test resumes under packet loss; periodic restore and replay drills.

## 13. Cost Optimization

Egress is the dominant cost. At 3 Mbps, one stream-hour is about 1.35 GB delivered; 67 PB/day of egress at wholesale CDN rates of roughly USD 0.005-0.02/GB is a six-to-seven-figure daily bill before storage and compute. Origin egress is only the miss fraction, so cache hit ratio (95-99%) and origin shielding directly control cost; a hit-ratio regression is a cost incident, not just a performance issue.

- **CDN and origin shield**: negotiate multi-CDN, keep segments immutable and cacheable, coalesce misses at the shield, and avoid per-viewer query strings that fragment cache keys. Use signed tokens that preserve cache identity across viewers.
- **Storage lifecycle**: raw originals tier from hot to cold after 30-90 days (retained for re-transcode/durability), and processed low-view renditions can be moved to cheaper tiers or evicted and regenerated if the raw source is retained. Versioning and replicas are budgeted separately; apply lifecycle to noncurrent versions.
- **Transcode compute**: 5M core-hours/day is a major line; use spot/preemptible workers with chunk checkpointing, batch scheduling for non-urgent uploads, and codec/source-aware ladder selection (do not encode 4K for a 480p source). AV1 can cut egress at higher encode cost; enable it selectively where device support and volume justify the trade.
- **Avoid per-view database work**: streamed aggregation and batch rollups are both cheaper and more scalable than row updates; sampling non-essential telemetry lowers Kafka and Flink cost while preserving counters.
- **Logging and tracing**: sample high-volume logs/traces, set retention tiers, and avoid indexing unbounded IDs. Log volume is a small line item until debug logging is enabled at 6 Tbps scale.
- **Unit economics**: track cost per 1,000 stream-hours, per uploaded TB, and per transcode hour; compare new codec ladders and CDN contracts against QoE and savings. Accept modest increases in encode time and origin complexity when they cut delivered bytes.

## 14. Scalability & Evolution

At **10x** (20.8M concurrent, 62.4 Tbps, 10M uploads/day, 12.5 PB/day), the first bottlenecks are CDN contracts and origin egress capacity, then transcode worker supply, metadata/search partition count, and Kafka/Flink throughput for view events. Mitigations: add CDN vendors and regions, shard metadata and search further by video_id range, scale Kafka partitions and Flink parallelism, batch/level view events, and reserve or spot-schedule transcode capacity. Raw and processed storage grows to roughly 4.6 PB/day and requires lifecycle automation and cross-region replication planning.

At **100x** (208M concurrent, 624 Tbps, 100M uploads/day), single-region primaries and one global index are untenable. The design becomes active-active read across regions with regional metadata shards and regional search clusters, event streams partitioned by region and video_id, per-region transcode capacity with intelligent job placement near the raw store, and hierarchical aggregation (local window -> regional -> global) so counters do not cross regions synchronously. Egress requires many CDN contracts and localized peering; caching policy and codec choice (AV1/low-bitrate ladders) become capacity strategy, not optimization.

What breaks first: hot video partitions (solved by windowed counter shards and cache-fronted comments), search shard imbalance for viral titles, Kafka partition skew for large-creator upload bursts, and connection density at the API gateway. Next bottlenecks are index rebuild time, cross-region replication lag, and object-store request rates at very small segment sizes.

Evolution path: multi-CDN failover and new codec ladders behind pipeline versions; regional object stores with replication; live streaming as an optional low-latency delivery path reusing the manifest/packager and CDN; DRM license integration for protected catalog; offline downloads; recommendation and feed services consuming the search index, view events, and metadata outbox without changing ingestion. Re-sharding and index rebuild use dual-write/backfill and alias swap, with a rollback point and replayable outbox; capacity and headroom reviews precede each 2x step.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 resumable 4K/10 GB upload | Upload API, raw object store | Presigned parts with checksums and session resume state | Poison upload, network partition | Kill client at 60%, reconnect, verify only missing parts upload; resume drill. |
| FR2 startup and ABR playback | Packager, CDN, origin shield | HLS/DASH 4-6 s segments, signed manifest, preload, origin shield | CDN edge/PoP failure, regional outage | Synthetic player QoE test: startup p95, throttle up/down, multi-CDN failover game day. |
| FR3 ownership, visibility, delete | Read API, metadata DB, moderation | Owner-authored mutations, soft delete, token denial | Bad deploy, metadata DB failover | Non-owner 403 test; delete then playback 410/403 within 60 s; failover drill. |
| FR4 search by title/description/tags | Search indexer, search index, read API | Outbox CDC, versioned documents, delete propagation | Metadata DB failover, queue backlog | Publish/edit/delete freshness test within 60 s; index rebuild and alias-swap drill. |
| FR5 deduplicated view counts | View tracker, Kafka, Flink, counter store | Batched event_id events, session/bucket dedup, window deltas, batch rollup | Queue backlog, counter lag | Replay same batch and verify no inflation; lag dashboard under load test. |
| FR6 idempotent likes and paginated comments | Social API, metadata DB | Unique (video, user) like key; keyset comment cursor; retry idempotency | Metadata DB primary failover | Duplicate retry test; pagination under concurrent inserts; failover test. |
| FR7 moderation and copyright takedown | Moderation and rights service, admin console | Scan, report queue, rights claims, token denial plus purge | Takedown propagation failure, poison upload | Takedown timing drill; audit review; verify cache purge and token refusal. |
| FR8 geo and offline entitlement hooks | Auth and entitlement, CDN tokens | Policy flags, geo allow/deny, short-lived tokens, P2 offline license | Regional outage, token abuse | Out-of-region 403 test; token expiry and offline revocation test. |
| NFR availability and QoE | Multi-CDN, multi-AZ deployment, read API | Health checks, steering, canary, autoscaling | AZ failure, app instance loss | Chaos game day; error-budget review; canary rollback. |
| NFR durability and DR | Object stores, cross-region replication, backups | Versioning, cross-region copies, restore runbooks | Regional outage, data corruption | Restore drill validating RTO 1 h and RPO 15 min; object integrity audit. |
| NFR egress cost | CDN, origin shield, lifecycle policy | Immutable caching, cache-key stability, shield coalescing, tiering | CDN hit ratio drop, hot object | Cost dashboard; hit-ratio and origin-egress regression alerts. |
| NFR security and privacy | Auth, entitlement, scan, audit | Signed URLs, KMS encryption, PII minimization, deletion pipeline | Presigned URL abuse, takedown propagation failure | Pen test, URL expiry test, deletion-request audit, CSAM reporting drill with legal. |

## 16. Interview Follow-Up Questions

1. **Why not serve a single MP4 instead of building HLS/DASH?** A single file cannot adapt to changing bandwidth, has poor startup on high-bitrate sources, and makes edge caching coarse. ABR adds packaging, manifest, and player complexity, but gives startup, failover, and cache granularity at 6.24 Tbps; the 4-6 second segment choice is the main tunable trade-off.
2. **Trade-off: could view counts be exact?** You can make them exact for one video by serializing its events, but that recreates the hot-row failure and raises cost. The design instead defines one view per eligible session, deduplicates in the stream, bounds freshness to 60 seconds, and reconciles from raw events. If a product needs billing-grade counts, that is a separate ledgers-with-idempotency design, not the public counter.
3. **Trade-off: why not require full DRM for all UGC?** Public free videos rarely justify per-play license exchange and secure-path costs; a risk-tiered policy with signed tokens, geo checks, and DRM hooks for protected or offline content covers most licensing needs. Full DRM becomes a dedicated sub-design when catalog rights demand it.
4. **Production failure: a codec bug repeats failures for one upload and the queue backs up. What happens?** Probe/scanner and permanent-error classification quarantine the job, bounded retries stop after a budget, the message goes to DLQ, and the creator gets an actionable error. Other videos keep processing because chunks are isolated, and the pipeline version can be rolled back if the bug is systemic.
5. **Production failure: a new viral video causes an origin stampede and counter hotspot. Walk through recovery.** Origin shield coalesces misses and limits origin requests; CDN auto-scales edges; view events are batch-aggregated in Flink with windowed sharded counters. If the shield or Flink degrades, backpressure, sampling, and replay restore counts; cache hit ratio and queue-age alerts detect the event early.
6. **What changes at 10x traffic?** CDN capacity, transcode cores, Kafka/Flink partitions, metadata/search shards, and view-event volume all scale; partition hot keys and cross-region replication become the next limits. At 100x, regional active-active reads, hierarchical counter aggregation, and many CDN regions are required.
7. **What happens during a regional outage?** Token issuance and metadata fail over to a healthy region within the RTO, playback falls back to CDN caches and replicated object stores elsewhere, and newly uploaded media in the failed region stalls until failback. Accept stale reads and reconcile counters/search afterward; RPO is bounded by replication, not assumed zero.
8. **How do you honor a privacy deletion request across all stores?** Soft-delete immediately, deny tokens, then purge raw/processed objects, CDN caches, search documents, comments, counters, and anonymized-event mappings within the stated window; backups expire on their retention schedule and are never used for live reads. Audit the deletion and handle legal holds explicitly.
