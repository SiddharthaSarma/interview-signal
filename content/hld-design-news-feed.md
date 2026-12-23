# Real-World Design: News Feed / Social Timeline (Twitter / Instagram)

## 1. Problem Statement, Actors & Scope

Design a large-scale home feed service such as X/Twitter, Instagram, or Facebook Feed. Users publish text and image posts, follow accounts, and open a continuously updated, personalized ranked timeline drawn from the accounts they follow. The read path is heavily read-oriented (3B feed opens/day), while the write path combines 600M posts/day with 120M image uploads/day. This note focuses on the ranked home feed; the broader photo-sharing and Explore variant is covered separately in [Instagram / Photo Feed](hld-design-instagram.md).

### Actors and stakeholders

| Actor | Goal / responsibility |
|---|---|
| End users | Publish posts, follow accounts, read and paginate the home feed, manage privacy, report abuse. |
| Authors | Own post content, edit/delete it, and control audience (public, followers-only, private account). |
| Moderation and trust operators | Review reports, enforce takedown/copyright policies, run appeals, audit actions. |
| Platform and ranking teams | Feature/model lifecycle, experiments, capacity, SLOs, on-call, disaster recovery. |
| Third parties | Object storage and CDN providers, moderation/classifier vendors, legal and privacy authorities, data processors. |

### Core use cases

1. Publish a text + image post and see it appear in the author's own feed.
2. Open a ranked home feed, scroll with cursor pagination, and hydrate images.
3. Follow/unfollow/block accounts and change private-account visibility.
4. Edit, delete, or change a post's visibility and have it disappear from other feeds.
5. Report a post or account; moderation quarantines or removes content.
6. Regenerate feed candidates after a cache loss, follower change, or regional failover.

### In scope

- The ranked home feed from followed accounts, containing text and up to four images.
- Follow graph, private accounts, blocking, and audience checks at read time.
- Image upload, asynchronous transcoding/moderation, placeholder rendering, and media delivery.
- Post edit/delete/visibility propagation, reporting, and moderation takedown.
- Freshness, caching, failure handling, multi-region DR, observability, and cost.

### Out of scope

- Likes/comments UI and write paths; engagement counts are assumed to arrive from existing product pipelines as ranking features.
- Discovery/Explore, search outside the follow graph, ads, direct messages, push notifications/inbox, non-image media/video, and offline sync.
- A full ML training/evaluation platform; only the online ranking service, model registry, and feature pipeline needed by the feed are in scope.
- Multi-region active-active writes and globally ordered feeds; this design uses one write home region, read replicas, and controlled failover.
- Product recommendation feeds outside the following graph. **In scope ranking queues are only candidate retrieval and feature-update queues for home-feed ranking.**

### Assumptions and constraints

- **Scale (Assumption):** 300M DAU, 600M MAU, 2 posts/user/day, 20% of posts with images, 3B feed opens/day, average 200 follows, peak factor 2×. Derived numbers are formula-based in section 4.
- **Freshness targets (Target):** author sees own post within 1s; followers see it within 2–10s (fan-out p95 ≤5s plus ≤5s page-1 cache age); follow/unfollow/block and approval effects within 5s; delete/visibility effects within 30s. Ranking-feature edits may lag up to 1h.
- **Media limits (Constraint):** text up to 500 characters; up to four images per post; JPEG/PNG/WebP up to 5MB each; original retained for the post's lifetime for 11-nines durability and reprocessing.
- **Scale constraint:** image binaries must not traverse the stateless API tier; media bytes go directly to object storage, which is the system of record. Feed reads must not block on media processing or ranking.
- **Deployment (Assumption):** one write home region across three AZs, async read/DR replicas in other regions, author read-your-writes in the home region.
- **Compliance (Assumption):** GDPR/CCPA-style access and erasure, copyright takedown, and audit obligations; retention/deletion policies are stated in sections 6 and 11.

## 2. Functional Requirements

1. **FR1 (P0) Publish a post with text and images.** An authenticated user can create a post with up to 500 characters and up to four validated images. **Acceptance:** a successful create returns a post ID; the author sees the post in their own feed within 1s; the post is readable even while its images are still being processed, with stable image geometry and a placeholder.
2. **FR2 (P0) Read a ranked, personalized home feed.** The home feed contains posts from followed accounts, ordered by a personalized ranking that combines freshness, predicted relevance/affinity, engagement signals, diversity (no single author/topic dominating the top of feed), and spam/quality risk. Reverse-chronological order is always available as a fallback. **Acceptance:** two users with the same follow set can receive different orderings; new posts appear for followers within 2–10s; ranking-feature refreshes may lag up to 1h without delaying post visibility; if ranking is unavailable or exceeds its budget, the API still returns 200 with chronological order and an explicit fallback indicator.
3. **FR3 (P0) Follow/unfollow/block and private-account visibility.** Users can follow, unfollow, block, and set an account private; owners approve followers where the product requires it. **Acceptance:** follow, approval, unfollow, and block effects are visible in the feed within 5s; blocking hides content in both directions; a private account's posts are not returned to a non-approved viewer; cached pages cannot bypass these checks.
4. **FR4 (P0) Media hydration without layout instability.** Image posts render with reserved aspect-correct geometry, a visible low-quality placeholder before the full image, and responsive variants that complete loading. **Acceptance:** feed JSON reserves the image box; the placeholder is visible before the full asset; full image readiness is p95 ≤ 30s for a 5MB image; followers see text + placeholder while processing, not a broken page.
5. **FR5 (P0) Edit, delete, and change visibility.** Authors can edit text, delete a post, and change its audience. **Acceptance:** deletion or visibility change removes the post from follower feeds within 30s; the author's own feed reflects deletion within 1s; deleted media is no longer served to users after 30s; moderation takedown has the same user-visible effect.
6. **FR6 (P1) Cursor pagination.** Infinite scroll uses an opaque next-page token and must not duplicate or skip posts within a 15-minute pagination snapshot; end-of-feed and newly inserted posts are handled explicitly. **Acceptance:** repeated page fetches with the returned token cover each post at most once; concurrent new posts do not reshuffle pages already delivered.
7. **FR7 (P1) Report and moderation actions.** Users can report a post or account and see reported content removed from their own feed within 5s; after moderation takedown it is removed from all feeds within 30s. **Acceptance:** reporter hide latency measured end-to-end; takedown propagates through caches, ranked snapshots, and media URLs within the 30s bound.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Feed read API | 99.99% monthly (≈4.3 min downtime); authenticated 200 with a documented fallback counts as available | Ranked feed is the core product; serving stale chronological content is better than erroring under partial failure. |
| Availability | Post/graph write API | 99.9% monthly | User-visible writes still need strong durability; brief failover is acceptable. |
| Latency | Feed read p50/p95/p99 | ≤80 / ≤200 / ≤400 ms at the API boundary | Read path must feel instantaneous globally; ranking must fit inside a sub-200ms budget. |
| Latency | Media first byte | p95 ≤150 ms from the nearest edge | Images dominate perceived feed smoothness. |
| Latency | Image processing ready | p95 ≤30 s for images ≤5MB | Supports placeholder UX and allows moderation before public hydration. |
| Latency | Write p95 | Post publish ≤300 ms; follow/block/delete ≤200 ms | Image upload/transcode is asynchronous, so the write API stays small. |
| Throughput | Peak sustained load | 70k feed reads/s; 14k post writes/s; 2.8k uploads/s; ≈34.7M candidate scores/s at peak (17.4M average) | Capacity must absorb the 2× diurnal peak without violating latency SLOs. |
| Scalability | Growth headroom | 10× traffic with horizontal expansion and ≥30% headroom; no single shard as bottleneck | Enables planned growth and region expansion without redesign. |
| Durability | Media | 11 nines (99.999999999%) for originals and derived variants; required cross-region DR copy gives RPO ≤15 min | Photos are irreplaceable user content; originals are retained for durability and reprocessing. |
| Durability | Metadata | Acknowledged post/graph writes survive an AZ loss; cross-region RPO ≤5 min; PITR 35 days | Feed content and social graph must survive failures without manual reconstruction. |
| Consistency / freshness | User-visible bounds | Own post ≤1 s; follower 2–10 s (fan-out p95 ≤5 s + page-1 cache age ≤5 s); follow/unfollow/approval/block ≤5 s; delete/visibility ≤30 s; ranking features may lag ≤1 h | Separate membership freshness from feature freshness so ranking can be stale without hiding new posts. |
| Ranking degradation | Ranking timeout and fallback | 50 ms ranking budget; chronological fallback within the feed latency SLO; ranking feature/retrieval queue lag does not block feed reads | Ranking is an optimization, not a dependency of reading the feed. |
| Security / privacy | Authorization and encryption | Every post/media read is checked against current visibility/block state; unauthorized-exposure findings target 0 per audit; authz p95 ≤10 ms; TLS and KMS at rest | Prevents IDOR, private-account leaks, and unauthorized media access. |
| DR | RTO/RPO | Feed reads RTO ≤30 min; write failover RTO ≤60 min; metadata RPO ≤5 min; media cross-region RPO ≤15 min | Bounds user impact of a regional outage and sets the failover cost. |
| Observability | Tracing and alerting | Every feed/write request carries a trace ID; SLO-burn alerts within 5 min; freshness and fallback metrics per region | You cannot operate freshness/ranking without measuring them. |
| Cost | Unit economics | CDN hit ratio ≥97%; raw media tiered after 60 days; ranking compute ≤10% of feed-serving compute cost | Media storage and egress dominate spend; ranking must not become an uncontrolled cost center. |

## 4. Capacity Estimation

### 4.1 Assumption set

| Input | Value | Label |
|---|---|---|
| Daily / monthly active users | 300M DAU / 600M MAU (50% DAU/MAU) | Assumption |
| Feed opens per user per day | 10 feed opens; 20 posts per response → **3B opens/day and 60B impressions/day** | Assumption → Derived |
| Posts per user per day | 2 → **600M posts/day** | Assumption → Derived |
| Image attachment rate | 20% of posts → **120M images/day** | Assumption → Derived |
| Average follow count | 200 per user | Assumption |
| Media sizes | raw average 2MB; variants 25KB + 125KB + 200KB = 350KB; post metadata record ≈500B | Assumption |
| Feed image payload | 20% of feed opens cause one image fetch; average delivered image 150KB | Assumption |
| Peak factor | 2× average | Assumption |
| Retention | originals retained for post lifetime; derived variants retained while post is live; text/metadata until delete + 30-day tombstone | Target |
| Delivery | CDN cache hit ratio 98%; image processing ready p95 ≤30 s | Target |
| Timeline cache | 800 candidate IDs/user; 16B payload/entry; 2× Redis overhead; replication factor 2; 60% target utilization; 256GB nodes | Assumption / Target |
| Ranking | 500 candidates per feed open; 50µs CPU per candidate score; 2KB feature vector/user | Assumption |
| Media durability | 11 nines; required cross-region media copy for DR | Target |

### 4.2 Traffic, bandwidth, and growth

| Path | Formula | Average | Peak (2×) | Architectural implication |
|---|---|---|---|---|
| Feed opens | $300\text{M} \times 10 / 86{,}400$ | 34.7k reads/s | 69.4k reads/s | Read-heavy path; cache candidates and completion paths. |
| Post creates | $600\text{M} / 86{,}400$ | 6.94k writes/s | 13.9k writes/s | Small synchronous write API; fan-out is async. |
| Image uploads | $120\text{M} / 86{,}400$ | 1.39k/s | 2.78k/s | Binary path bypasses the API tier. |
| Fan-out timeline writes | $600\text{M} \times 200 / 86{,}400$ | 1.39M writes/s | 2.78M writes/s | Heaviest write load; must batch, skip inactive followers, and shard workers. |
| Feed impressions | $3\text{B} \times 20$ | 60B/day (694k/s) | 1.39M/s | Hydration/cache must avoid 20 DB reads per returned post. |
| Candidate scoring | $34.7\text{k} \times 500$ | 17.4M scores/s | 34.7M scores/s | Ranking must be bounded, cached, and able to fall back. |
| Media egress | $3\text{B} \times 0.20 \times 150\text{KB}$ | 90TB/day; 8.3Gbps | 16.7Gbps | CDN-first; at 98% hit, origin sees ≈0.17Gbps average. |
| Image ingress | $120\text{M} \times 2\text{MB}$ | 240TB/day; 22.2Gbps | 44.4Gbps | Decoupling from API tier is mandatory. |

**Read:write ratio:** feed opens to posts are **5:1**; post impressions to posts are **100:1**. Both are useful: the user-facing write rate is modest, while the fan-out write rate is larger than the feed-read rate.

**1-year and 5-year growth.** At constant usage, one year is 1.10T feed opens, 219B posts, and 43.8B images; five years is 5.48T opens, 1.10T posts, and 219B images, with 103PB/year and 515PB cumulative storage before multipliers. Traffic stress tests at 10×/100× are in section 14.

### 4.3 Storage and retention

- Text metadata: $600\text{M} \times 500\text{B} = 300\text{GB/day} \rightarrow 0.11\text{PB/year}$.
- Raw originals: $120\text{M} \times 2\text{MB} = 240\text{TB/day} \rightarrow 87.6\text{PB/year}$.
- Transcoded variants: $120\text{M} \times 350\text{KB} = 42\text{TB/day} \rightarrow 15.3\text{PB/year}$.
- **Combined (raw + derived + text): $103.0\text{PB/year}$; five-year cumulative $515\text{PB}$ before dedupe, compression, or region replication.**

The raw original is retained; omitting it (as a derived-only 15.5PB/year subtotal would) understates storage by about 85%. The original is the durability and reprocessing source of truth: derived variants can be regenerated, an original cannot be recreated after loss, and 11-nines media durability is defined for the media system of record.

| Dataset | 1-year logical bytes | 5-year logical bytes | Retention policy |
|---|---|---|---|
| Raw images | 87.6 PB | 438 PB | For the life of the post; tier to cold storage after 60 days is allowed, deletion requires explicit post/user deletion. |
| Derived images | 15.3 PB | 76.7 PB | For the life of the post; delete with the post/media tombstone. |
| Text + metadata | 0.11 PB | 0.55 PB | Until delete + 30-day tombstone; backups age out at 35 days. |
| **Total** | **103 PB** | **515 PB** | Logical bytes, before replication multipliers. |

**Multipliers, be explicit:** object-storage 11-nines durability is an internal provider property and is billed per logical byte; it is not an extra 3× user-visible copy. The DR target requires a cross-region media copy, which doubles media bytes: five-year storage becomes ≈1.03EB (two media copies plus text). Versioning/noncurrent-version retention, if enabled, adds another copy; backups/PITR add negligible metadata bytes (<1% of total). Dedupe/compression beyond the 350KB transcoded estimate is not assumed.

### 4.4 Timeline cache and ranking capacity

- Timeline payload: $300\text{M} \times 800 \times 16\text{B} = 3.84\text{TB}$.
- With 2× Redis object/index overhead: 7.7TB per copy; replication factor 2 → 15.4TB; at 60% target utilization → **25.6TB physical RAM**.
- At 256GB/node: **100 nodes**; deploy 108 (36 per AZ) for headroom and maintenance. The original 16 × 256GB cluster has 4.1TB total, only ≈16% of the required physical RAM once 2× overhead, 2 replicas, and 60% utilization are included. If measured per-entry overhead is 4× instead of 2×, the requirement doubles to ≈200 nodes; benchmark `MEMORY USAGE` before committing.
- Online feature store: $300\text{M} \times 2\text{KB} = 600\text{GB}$ per copy; 2 replicas → 1.2TB; at 60% → 2.0TB → ≈8 nodes of 256GB each. The ranked feed cache is a smaller ID/snapshot hot set sized from observed page depth in the same headroom model. TTLs: page-1 order 5s, snapshot 15min; ranking features: engagement 5–30s, affinity hourly, embeddings daily.
- Ranking compute: 17.4M candidate scores/s average (34.7M peak). At 50µs CPU per score, that is ≈870 cores average and ≈1,740 at peak; batch feature reads, cap candidates, and cache page-1 results. This is why ranking cannot be uncapped on every scroll.

## 5. API Design

### 5.1 Endpoints

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /api/v1/media/upload-url` | Bearer JWT + write scope, rate-limited | Reserve a `media_id` and return a short-lived scoped upload capability. |
| `PUT {upload_url}` | Signed capability (media ID, size, type, 5-min expiry) | Direct binary upload to object storage; not routed through the API tier. |
| `GET /api/v1/media/{media_id}` | Bearer | Read processing/moderation state: `PROCESSING`, `READY`, `FAILED`, `QUARANTINED`. |
| `POST /api/v1/posts` | Bearer + `Idempotency-Key` | Publish text + media IDs. |
| `PATCH /api/v1/posts/{post_id}` | Bearer owner | Edit text or change audience visibility. |
| `DELETE /api/v1/posts/{post_id}` | Bearer owner | Delete (tombstone) a post. |
| `GET /api/v1/feed?cursor=&limit=` | Bearer | Ranked home feed; opaque cursor pagination; chronological fallback on degraded ranking. |
| `POST /api/v1/users/{user_id}/follow` | Bearer | Follow; creates PENDING for a private account; idempotent. |
| `POST /api/v1/follow-requests/{requester_id}/approve` | Bearer + account owner | Approve a private-account follow request and backfill recent posts. |
| `DELETE /api/v1/users/{user_id}/follow` | Bearer | Unfollow; idempotent. |
| `POST /api/v1/users/{user_id}/block` | Bearer | Block; idempotent; hides both directions. |
| `PATCH /api/v1/me/privacy` | Bearer + account owner | Set private/public and follower-approval mode. |
| `POST /api/v1/posts/{post_id}/report` | Bearer, rate-limited | Report a post for moderation. |

### 5.2 Preserved examples

```http
POST /api/v1/media/upload-url
Authorization: Bearer <JWT>
Content-Type: application/json

{
  "content_type": "image/jpeg",
  "file_size": 3420100,
  "checksum_sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
}

-> 200 OK
{
  "media_id": "m_981240",
  "upload_url": "https://s3.amazonaws.com/newsfeed-raw-uploads/users/u_42/m_981240.jpg?AWSAccessKeyId=AKIAIOSFODNN7EXAMPLE&Signature=vjbyPxybdZaNmGa%2ByT272YEAiv4%3D&Expires=1714590000",
  "expires_in_seconds": 300
}
```

```http
PUT https://s3.amazonaws.com/newsfeed-raw-uploads/users/u_42/m_981240.jpg?...
Content-Type: image/jpeg
Content-Length: 3420100

<binary byte stream>

-> 200 OK (ETag: "6805f2bbfc5244e45e7a7238c9c067e3")
```

```http
POST /api/v1/posts
Authorization: Bearer <JWT>
Idempotency-Key: 9b2f4f6e-7a8a-4c72-9c1d-2b7b2f9b1e10
Content-Type: application/json

{
  "content": "Excited to launch our distributed cache pipeline! Check out the topology diagram below #systems #scale",
  "media_ids": ["m_981240"]
}

-> 201 Created
{
  "post_id": "p_772109",
  "author_id": "u_42",
  "content": "Excited to launch our distributed cache pipeline! Check out the topology diagram below #systems #scale",
  "media": [
    {
      "media_id": "m_981240",
      "status": "PROCESSING",
      "preview_url": "https://cdn.example.com/media/u_42/m_981240_feed.webp",
      "aspect_ratio": 1.5,
      "blurhash": "L6PZfSi_.AyE_3t7t7R**0o#DgR4"
    }
  ],
  "created_at": 1714589200
}
```

```http
GET /api/v1/feed?cursor=c_eyJ2IjoxLCJzbmFwIjoi...&limit=20
Authorization: Bearer <JWT>

-> 200 OK
{
  "ranking_mode": "ranked",
  "fallback_reason": null,
  "posts": [
    {
      "post_id": "p_772109",
      "author": {"user_id": "u_42", "name": "Alex Rivera", "handle": "alex_architect", "avatar_url": "https://cdn.example.com/avatars/u_42.webp"},
      "content": "Excited to launch our distributed cache pipeline!...",
      "media": [
        {
          "media_id": "m_981240",
          "urls": {
            "thumbnail": "https://cdn.example.com/media/m_981240_thumb.webp",
            "feed": "https://cdn.example.com/media/m_981240_feed.webp",
            "full": "https://cdn.example.com/media/m_981240_full.webp"
          },
          "width": 1200, "height": 800, "blurhash": "L6PZfSi_.AyE_3t7t7R**0o#DgR4"
        }
      ],
      "likes_count": 142,
      "created_at": 1714589200
    }
  ],
  "next_cursor": "c_eyJ2IjoxLCJzbmFwIjoi...",
  "has_more": true
}
```

### 5.3 Auth, authorization, pagination, idempotency, and errors

- **Auth and authz:** bearer JWTs from OIDC, short-lived access tokens with refresh rotation; internal calls use mTLS. Size/type/scope are validated when issuing the upload capability. Every feed/media read is re-authorized at hydration against current visibility, block, and moderation state; invisible content returns 404 rather than leaking existence. Private media is served through short-lived signed URLs, not public immutable URLs.
- **Pagination:** the cursor is opaque base64url `{version, mode, snapshot_id, position, model_version}`. Page 1 is ranked live from a fresh candidate snapshot (or a ≤5s cached order) so new posts meet the 2–10s freshness bound. The snapshot supports later pages for 15 minutes; if it expires, the server returns a fresh snapshot marker and the client dedupes post IDs within its session. Chronological fallback uses a `(created_at, post_id)` keyset cursor.
- **Idempotency and retries:** `Idempotency-Key` on `POST /posts` is stored per user for 24h; replay with the same body returns the original 201/payload, a different body returns 409. Follow/unfollow/block/delete are naturally idempotent by key; delete returns 204 when already deleted by the owner. Upload URL issuance is retry-safe (new scoped capability for the same reservation) and uploads are finalized once.
- **Rate limiting and quotas:** token buckets at the gateway per user/device/IP for post creation, upload URL, follows, blocks, and reports; daily media quotas; `429` with `Retry-After`. Feed reads get a separate, higher bucket. Upload and report endpoints are the primary abuse surface.
- **Errors and versioning:** `400` invalid input, `401` missing/expired token, `403` unauthorized operation, `404` not visible/missing, `409` idempotency conflict, `413` payload too large, `415` unsupported media, `429` rate limit, `503` dependency unavailable (`DEPENDENCY_UNAVAILABLE`), and `200` degraded feed with `fallback_reason` (ranking timeout, feature store unavailable, model unavailable). `/api/v1` is additive-only; deprecations get a 6-month window and event schemas use a registry with a compatibility check.

## 6. Data Model

### 6.1 Core schema

```sql
-- Post metadata is authoritative; shard by hash(post_id) for point hydration.
CREATE TABLE posts (
  post_id BIGINT PRIMARY KEY,
  author_id BIGINT NOT NULL,
  content VARCHAR(500),
  visibility VARCHAR(16) NOT NULL DEFAULT 'PUBLIC', -- PUBLIC | FOLLOWERS | PRIVATE
  state VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',      -- ACTIVE | DELETED | UNDER_REVIEW
  version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  deleted_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX idx_posts_author_created ON posts(author_id, created_at DESC, post_id DESC);

CREATE TABLE media_attachments (
  media_id VARCHAR(64) PRIMARY KEY,
  post_id BIGINT REFERENCES posts(post_id),
  author_id BIGINT NOT NULL,
  url_thumbnail VARCHAR(512), url_feed VARCHAR(512), url_full VARCHAR(512),
  width INT NOT NULL, height INT NOT NULL, aspect_ratio NUMERIC(4, 2),
  placeholder VARCHAR(64),
  state VARCHAR(20) DEFAULT 'PROCESSING',           -- UPLOADING | PROCESSING | READY | FAILED | QUARANTINED
  moderation_state VARCHAR(20) DEFAULT 'PENDING',   -- PENDING | APPROVED | BLOCKED
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX idx_media_post ON media_attachments(post_id);

CREATE TABLE follows (
  follower_id BIGINT NOT NULL,
  followee_id BIGINT NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'APPROVED', -- APPROVED | PENDING
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (follower_id, followee_id)
);
```

| Entity / table | Primary key or partition | Role |
|---|---|---|
| `posts` | `post_id`; hydration point lookups | Authoritative post state, visibility, tombstones. |
| `author_posts` | `(author_id, created_at DESC, post_id)` | Materialized author timeline for rebuilds, celebrity pulls, and own-post prefill; async projection from the event log. |
| `follows` / `followers` | `(follower_id, followee_id)` / reverse `(followee_id, follower_id)`, `state` PENDING/APPROVED | Forward graph for "who I follow"; reverse graph for fan-out; only APPROVED edges are read/fanned out. |
| `users` (logical) | `user_id` | `is_private`, `status`, `last_active_at`; drives active-follower filtering and privacy. |
| `blocks` | `(blocker_id, blocked_id)`; secondary index on `blocked_id` | Both-direction hide checks; read at hydration and feed candidate filtering. |
| `reports` | `report_id`, index `(post_id, state)` | Moderation queue and audit trail. |
| `idempotency_keys` | `(user_id, idem_key)`, TTL 24h | Retry deduplication for post creation. |
| `processed_events` | `event_id` + handler | Consumer deduplication for at-least-once event delivery. |
| Redis `timeline:{user_id}` | Member `post_id`, score timestamp | Candidate IDs from fan-out, trimmed to the newest 800. |
| Redis `ranked:{user_id}` | Short-TTL list + snapshot | Page-1 ranked order (5s), deeper-page snapshot (15min). |

```bash
# Timeline candidate cache (page-1/fallback order; ranking happens in the feed path).
ZADD timeline:user_102 1714589200000 "p_772109"
ZREMRANGEBYRANK timeline:user_102 0 -801          # keep newest 800
ZREVRANGEBYSCORE timeline:user_102 1714589200000 -inf WITHSCORES LIMIT 0 20
```

### 6.2 Sharding, replication, lifecycle, and evolution

- **Partitioning:** post metadata by `hash(post_id)` for hydration; `author_posts` by `hash(author_id)`; follows by `follower_id` with a reverse projection (PENDING edges are neither read nor fanned out until approved); timeline and ranked caches by `hash(user_id)`; event log partitions by `post_id` for post lifecycle ordering and by `follower_id` for graph events. `post_id` is time-ordered (Snowflake-style) for cursor locality and index-friendly hydration.
- **Replication:** post/follow metadata uses synchronous in-region replication across three AZs and asynchronous cross-region replication (RPO ≤5 min). Media uses multi-AZ object storage with 11-nines durability and the required cross-region DR copy (RPO ≤15 min). Caches are replica-backed but rebuildable; they are never the source of truth.
- **Consistency by entity:** post and graph writes are read-your-writes in the home region; cross-region readers are eventually consistent. Author index, timeline candidates, ranked feed cache, and feature store are eventually consistent and evidence freshness through bounds in section 3. Media state transitions (`PROCESSING` → `READY`/`QUARANTINED`) are eventual. Visibility, blocks, and moderation takedown are enforced at read time from the authoritative state, so cache staleness cannot grant access.
- **Lifecycle:** timeline trims to 800 entries/user; ranked cache page 1 TTL 5s and snapshot TTL 15min; ranking features refresh at engagement 5–30s, affinity hourly, embeddings daily; idempotency keys 24h; tombstones 30 days; event log 7 days; media deleted/purged within 30 days of post/user deletion (tombstone blocks serving within 30s); backups age out at 35 days.
- **Schema evolution:** additive columns and event fields only; consumers tolerate unknown fields. New indexes are built as shadow tables, backfilled at a controlled rate, verified by sampling, then cut over. Index/feature rebuilds replay the event log or scan `author_posts`; version fields support dual-read comparison and rollback.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Client["Client app (mobile / web)"]
    LB["Load balancer / API gateway"]
    CDN["Global CDN"]

    subgraph Media["Media upload and processing (mostly async)"]
        MediaSvc["Media service"]
        RawObj[("Raw object store")]
        MQ["Transcode and moderation queue"]
        Workers["Transcoder and moderation workers"]
        DerivedObj[("Derived object store")]
        DLQ["Transcode DLQ"]
    end

    subgraph Core["Post and graph writes"]
        PostSvc["Post service"]
        PostDB[("Post metadata store")]
        OwnRecent[("Author recent-post cache")]
        AuthorIdx[("Author index")]
        Events["Post and graph event log"]
        FollowSvc["Follow and block service"]
        Graph[("Follow and block store")]
    end

    subgraph Pipelines["Async candidate and feature pipelines"]
        Fanout["Fan-out workers"]
        Timeline[("Timeline candidate cache")]
        Celeb[("High-follower post cache")]
        FeatureJobs["Ranking feature and retrieval jobs"]
        FeatureStore[("Online feature store")]
    end

    subgraph Read["Feed read path"]
        FeedSvc["Feed service"]
        RankedCache[("Ranked feed cache")]
        RankSvc["Ranking service"]
        ModelReg["Model registry"]
        Hydrator["Hydration and visibility filter"]
        PostCache[("Post and media cache")]
        Fallback["Chronological fallback"]
    end

    Client -->|"sync: API requests"| LB
    Client -->|"sync: media PUT via short-lived signed URL"| RawObj
    Client -->|"sync: image GET"| CDN
    CDN -->|"sync: origin fetch on cache miss"| DerivedObj
    RawObj -->|"async: object-created event"| MQ
    MQ -->|"async: deliver job"| Workers
    Workers -->|"async: write derived variants"| DerivedObj
    Workers -->|"async: moderation state"| PostDB
    Workers -->|"permanent failure"| DLQ

    LB -->|"sync"| MediaSvc
    LB -->|"sync"| PostSvc
    LB -->|"sync"| FollowSvc
    LB -->|"sync"| FeedSvc

    MediaSvc -->|"sync: media reservation"| PostDB
    MediaSvc -->|"sync: signed upload capability"| Client
    PostSvc -->|"sync: commit post"| PostDB
    PostSvc -->|"sync: own recent post"| OwnRecent
    PostSvc -->|"async: outbox event"| Events
    FollowSvc -->|"sync: update graph and blocks"| Graph
    FollowSvc -->|"async: graph event"| Events
    FollowSvc -->|"sync: follow-time backfill"| Timeline
    FollowSvc -->|"sync: invalidate ranked snapshot"| RankedCache

    Events -->|"async: consume"| Fanout
    Events -->|"async: consume"| FeatureJobs
    Events -->|"async: materialize"| AuthorIdx
    Fanout -->|"sync: read follower lists"| Graph
    Fanout -->|"async: ZADD candidate IDs"| Timeline
    Fanout -->|"async: append high-follower posts"| Celeb
    FeatureJobs -->|"async: write features"| FeatureStore

    FeedSvc -->|"sync: own recent posts"| OwnRecent
    FeedSvc -->|"sync: read candidate IDs"| Timeline
    FeedSvc -->|"sync: read high-follower posts"| Celeb
    FeedSvc -->|"sync: ranked order lookup"| RankedCache
    FeedSvc -->|"sync: score candidates, 50ms budget"| RankSvc
    RankSvc -->|"sync: feature lookups"| FeatureStore
    ModelReg -->|"sync: model artifact"| RankSvc
    FeedSvc -->|"timeout or error"| Fallback
    FeedSvc -->|"sync: hydrate IDs"| Hydrator
    Hydrator -->|"sync: point reads"| PostDB
    Hydrator -->|"sync: read-through"| PostCache
    Hydrator -->|"sync: live visibility/block checks"| Graph
    RankSvc -->|"sync: write ranked snapshot"| RankedCache
    RankSvc -->|"sync: ranked IDs"| FeedSvc
```

**Component responsibilities.** The media service validates the upload reservation and issues a scoped upload capability; workers transcode, strip metadata, moderate, and write variants plus state. The post service commits the authoritative post and author's recent-post prefill, records reports/suppressions, and publishes an outbox event. The follow service owns the forward/reverse graph and block state; graph events invalidate cached feed views. Fan-out workers materialize candidate IDs; feature jobs materialize ranking features and the author index. The feed service reads candidates, obtains a ranked order, falls back to chronology, and hydrates via live visibility checks. The ranking service loads a model version and scores candidates from the feature store. Object stores and caches carry derived data; the event log is the replay source for all projections.

**Flows (sync vs async).**

1. **Publish with image (sync ack + async media/fan-out).** Client obtains a scoped upload URL (sync), PUTs bytes directly to raw object storage, and calls `POST /posts` (sync). Post service commits the post, updates the author's own recent-post cache, and returns 201. Object-created and post events are consumed asynchronously: workers write variants/state and moderation; fan-out adds candidate IDs to followers' timelines within p95 ≤5s, and with the ≤5s page-1 cache followers see the post within 10s. Text is readable before media is ready.
2. **Read feed (sync read, sync ranking, cache-first media).** Gateway authenticates and rate-limits; the feed service reads the ≤5s page-1 ranked cache or builds candidates from timeline + high-follower pull + own recent posts, calls ranking with a 50ms budget, then hydrates posts/media with live visibility/block/moderation checks. Images are fetched from CDN. On ranking timeout/error, the feed service returns chronological order and sets `fallback_reason`.
3. **Follow/unfollow/block/privacy and approvals (sync source, async projection).** The follow service updates graph/block/approval state synchronously, performs a bounded recent-post backfill for a newly approved follow (latest 20 `author_posts`), invalidates ranked snapshots, and emits an event. Unfollow/block visibility is enforced by the live graph/auth check at hydration; fan-out projects membership asynchronously. The user-visible effect stays within 5s.
4. **Delete/visibility (sync tombstone, async cache purge).** Post service writes the tombstone/version synchronously and emits an event; consumers invalidate ranked snapshots and media-serving state. Hydration drops tombstoned/now-invisible IDs even if a cache still lists them, giving the 30s bound.
5. **Media failure (async degradation).** Transcode/moderation retries move poison jobs to the DLQ; the post remains readable with a placeholder, and moderate/take-down actions invalidate feeds and serving URLs.

**Storage and caching decisions.** Post/graph metadata uses a sharded durable store because the full fan-out/read load needs horizontal write scaling; caches cover the hot read amplification. Timeline candidates use a per-user sorted set for O(log N) range reads and rebuildable state; ranked snapshots reduce repeated scoring while a 5s page-1 TTL preserves freshness. Ranking features use an online KV feature store backed by async feature jobs, decoupling feature freshness (≤1h) from post freshness. Object storage holds the largest bytes (85% originals) for 11-nines durability, with derived variants served through an immutable CDN path. See [Caching](hld-caching.md), [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md), [CDN & Media](hld-cdn-media.md), [Distributed Systems](hld-distributed-systems.md), and [CAP & Consistency](hld-cap-consistency.md).

## 8. Component Deep Dives

### 8.1 Fan-out: push, pull, and the hybrid candidate set

```mermaid
flowchart TD
    subgraph PullModel["1. Pull Model (Fan-out on Read)"]
        ClientR["User loads feed"] --> SvcR["Feed Service"]
        SvcR --> Follows["Fetch who user follows (200 IDs)"]
        Follows --> PostDB["Query Post DB for top posts of 200 users"]
        PostDB --> Merge["Merge, sort & return top 20"]
    end

    subgraph PushModel["2. Push Model (Fan-out on Write)"]
        Author["User posts (Text + Image)"] --> PostSvc["Post Service"]
        PostSvc --> FanoutSvc["Fan-out Service"]
        FanoutSvc --> FollowerList["Fetch all 200 followers"]
        FollowerList --> TimelineCache["Write Post ID into 200 follower Redis caches"]
    end
```

| Dimension | Pull Model (fan-out on read) | Push Model (fan-out on write) |
|---|---|---|
| Write cost | O(1): post metadata saved once. | O(N): N follower cache writes per post. |
| Read cost | O(K log K): fetch 200 users' posts and merge; >500ms without caches. | O(1): read pre-computed timeline; <10ms. |
| Celebrity problem | No issue: one DB write per post. | 50M followers → 50M writes; queue/worker stampede. |
| Inactive users | No waste: computed when active. | Wasted writes for dormant accounts. |

**Choice: hybrid push/pull, with chronological candidate IDs and online ranking.** Normal authors (<10k followers) fan out to active followers; high-follower authors are pulled from a per-author recent-post cache. At read time, feed service merges the user's cached candidate IDs, recent posts from followed high-follower accounts, and the author's own recent posts. This is why the design handles 1.39M timeline writes/s without ranking each follower on write: fan-out produces candidate IDs, and ranking runs on read (section 8.2).

Mechanics and failure handling: fan-out is at-least-once from the event log, keyed by `post_id`; `ZADD` by `post_id` makes duplicates harmless. Workers read follower lists from the reverse graph, batch writes, skip accounts inactive >14 days (`last_active_at`), and lazily rebuild a returning user's timeline from `author_posts`. A follow or approval synchronously backfills the newest 20 `author_posts` IDs into the follower's candidate cache, so following an account takes effect within 5s; unfollow/block are enforced by the live hydration check. The threshold is tuned from write amplification vs pull latency; a celebrity cache absorbs hot-author reads. If the fan-out queue lags, the feed path can fall back to pulling `author_posts` for candidate generation, and the author still sees their own post from the synchronous recent-post cache within 1s. Cross-event races (follow vs post) can affect candidate presence, not authorization, because hydration re-checks visibility; older follow events are repaired by replay.

### 8.2 Ranking: online rerank, feature freshness, feed cache, fallback

```mermaid
flowchart LR
    A["Candidate IDs: timeline + high-follower pull + own recent"] --> B["Merge, dedupe, visibility prefilter, cap 500"]
    B --> C["Feature lookup: user, author, post features"]
    C --> D["Ranking model: freshness + affinity + engagement + quality"]
    D --> E["Diversity caps: per author/topic"]
    E --> F[("Ranked feed cache: page 1 TTL 5s, snapshot 15min")]
    F --> G["Hydration + live visibility/block checks"]
    G --> H["Feed response"]
    D -.->|"timeout / model unavailable"| I["Chronological fallback"]
    I --> G
```

**Chosen pipeline.** Fan-out and pulls produce candidate IDs; the feed service performs online rerank on the top 500 candidates and hydrates the top 20. Score signals are recency, viewer→author affinity, near-real-time engagement counters from existing product pipelines, quality/spam risk, and a diversity pass that caps repeated authors/topics. The page-1 ranked order is cached for 5s; with candidate fan-out p95 ≤5s, the ≤5s cache age keeps follower visibility within 10s. Deeper pages use a 15-minute snapshot for stable pagination. The snapshot stores ordered IDs plus model version, not hydrated post bodies, so edits/deletes are still filtered at hydration.

**Precomputed vs online ranking.**

| Aspect | Precompute ranking on write | Online rerank on read |
|---|---|---|
| Write cost | Fan-out workers score for every follower; 200× the post write rate, worse for celebrities. | Scoring scales with feed reads; ~17.4M candidate scores/s average. |
| Freshness | New posts can be ranked immediately, but scores go stale; inactive timelines waste work. | Features/context are fresher at read time; membership comes from the p95 ≤5s candidate fan-out. |
| Feature freshness | Limited by fan-out queue; hard to update after engagement changes. | Feature store lookup is current within the feature refresh bounds (recency live; engagement 5–30s; affinity hourly; embeddings daily). |
| Failure mode | A bad model bakes stale order into millions of caches. | Feed path falls back to chronology on ranking timeout; model rollback is a flag change. |

**Choice: hybrid.** Precompute candidate membership (fan-out), rerank online at read; cache only short-TTL order/snapshots. Precomputing per-follower ranks would multiply an already 1.39M/s write load and make model rollback expensive. The trade-off is ranking compute and a feature-store dependency; the 50ms budget, bounded candidate count, batching, and chronological fallback make that acceptable. If cost dominates, precompute for a subset of high-repeat users while preserving the same fallback and TTL invariants.

**Feature and consistency bounds.** Candidate membership is bounded by candidate fan-out p95 ≤5s (follow/unfollow/block ≤5s); with the ≤5s page-1 cache, followers see new posts within 10s. Recency is computed from the post timestamp at request time. Engagement and affinity features may lag up to 1h; that does not delay post visibility. If a user feature is missing, the model uses a deterministic lightweight score (recency/affinity defaults) rather than failing. Ranking feature/retrieval queues are the only ranking queues in scope; they may lag without blocking feed reads.

**Read budget and fast paths.** First-page latency budget: gateway/auth ~10ms, candidate reads ~10ms, feature lookups ~20ms, model ~15–30ms, hydration ~20ms, and serialization ~10ms, keeping p95 ≤200ms and p99 ≤400ms. Hydration calls run in parallel per page; the author's own recent-post cache is merged synchronously so the 1s own-post bound does not depend on fan-out or ranking.

### 8.3 Media ingestion, progressive rendering, and edge delivery

**Direct-to-object-storage.** Streaming multi-megabyte images through API nodes would hold request threads for seconds (2–6s over cellular), starve connection pools, and trigger GC pressure. Instead, the client requests a scoped upload capability, streams bytes directly to object storage, and the object-created event drives the queue. The media service records a reservation; an unfinalized reservation is purged after 24h, which removes orphan/ghost images.

**Pipeline.** Workers validate MIME/magic bytes and limits, reject decompression bombs, scan malware, strip EXIF/location metadata, generate three variants (150px/25KB, 640px/125KB, 1200px/200KB) in WebP/AVIF, extract `width`/`height`/aspect ratio, compute a compact placeholder (BlurHash), and run NSFW/copyright classifiers. `READY` + `APPROVED` is required before serving to others; the author can see their own post while moderation is pending. Failed jobs retry with backoff and land in a DLQ; text and placeholder still serve.

**Progressive rendering and no layout shift.** During upload, dimensions are stored and returned with the post. The client reserves a CSS aspect-ratio box before the image arrives and renders the 30-character placeholder on a canvas in <1ms, then fades in the full variant. This removes the visible layout shift rather than claiming zero shift for arbitrary client bugs. Responsive `srcset`/DPR variants avoid shipping 1200px images to small screens.

**Edge caching and privacy.** Public derived assets use immutable content-addressed keys with `Cache-Control: public, max-age=31536000, immutable`; a 98% edge hit ratio reduces origin S3 egress for 90TB/day to about 1.8TB/day. Followers-only/private media uses short-lived signed CDN URLs and origin authorization checks; public-media cache keys are not shared for private content. Originals are retained for reprocessing/durability; derived variants are lifecycle-managed with the post. Media deletion first flips serving state (tombstone/quarantine), then purges objects and edge caches asynchronously.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Image upload | Direct to object storage via short-lived scoped capability | Stream through API gateway | Avoids 22Gbps-class ingress through app threads; trade-off is signed-URL lifecycle and orphan cleanup. |
| Media processing | Async queue + retry/DLQ; text serves while pending | Synchronous transcode in publish request | Publish p95 stays ≤300ms; users see a placeholder. Trade-off: moderation/processing delay, eventual variants. |
| Fan-out | Hybrid push for normal accounts, pull for high-follower accounts | Pure push or pure pull | Bounds celebrity write stampede and inactive-user waste; trade-off: read-time merge complexity and a tunable threshold. |
| Candidate generation vs ranking | Fan-out chronological IDs, rerank online on read | Precompute ranked feed on write | 1.39M writes/s makes per-follower ranking too expensive; online fits freshness. Trade-off: 17.4M scores/s compute and feature dependency. |
| Ranking fallback | Chronological candidate order when ranking fails | Fail the feed request | Availability beats perfect ranking; response flags degradation. Risk: quality drops; monitor fallback rate. |
| Feed cache | 5s page-1 order + 15min pagination snapshot | Long-lived precomputed ranked feed | New posts keep the 2–10s follower bound while pagination stays stable; extra ranking work. |
| Timeline cache | Sharded Redis with compact encoding, 2 replicas, 60% utilization | 16-node 256GB cluster / SQL joins | 3.84TB payload becomes 25.6TB physical RAM; 100–108 nodes, not 16. Trade-off: memory cost and per-entry encoding discipline. |
| Raw media retention | Retain original for post lifetime; tier cold after 60 days | Delete raw after transcoding | Required for 11-nines durability and reprocessing; raw is ~85% of annual bytes, so this is the dominant cost. If deletion is chosen, the durability/reprocessing claim must be reduced. |
| Visibility/block enforcement | Live read-time authorization at hydration | Cache-only visibility state | Prevents stale caches/IDOR from exposing private content; trade-off: a graph lookup per post (cached) and p95 ≤10ms budget. |
| Event delivery | At-least-once + idempotent consumers / replayable log | Exactly-once broker semantics | Practical and replayable; duplicates are absorbed by ZADD/upsert. Trade-off: dedup table and reconciliation. |

## 9. Distributed Systems Considerations

- **Consistency per entity and mechanism:** post/follow source writes are linearizable in the home region (sync replica), giving read-your-writes for the author; cross-region metadata is async. Feed candidates, ranked snaps, features, and author index are AP projections. Private/block/moderation state is enforced by a synchronous read-time check, so an AP feed cache cannot violate authorization. Deletes write a versioned tombstone synchronously and are also checked at hydration.
- **CAP/PACELC:** metadata writes favor consistency with a single home-region primary; feed reads favor availability/latency and serve chronological or stale candidates during partitions. Under partition, the feed remains available but may be stale; a write may fail over with bounded RPO rather than blocking every read.
- **Replication and RPO:** metadata/AZ failure uses synchronous in-region replicas; cross-region async has RPO ≤5min. Media's 11-nines durability comes from the object service; the cross-region media DR copy has RPO ≤15min. Cache replicas are for availability only; loss triggers rebuild, and source data is unaffected.
- **Partitioning and ordering:** timeline/ranked/cache shards by `user_id`; event partitions by `post_id` for post/delete lifecycle ordering and by `follower_id` for graph changes. Consumers independently re-check current graph at movement time and hydration, so an out-of-order graph event cannot make a private post visible. Per-key ordering plus idempotency is sufficient; no global order is required.
- **Idempotency and delivery:** the post service uses an outbox so a committed post is never published only in memory. Consumers dedupe on `event_id`/handler, use natural upserts (`ZADD`, table keys), and retry with jitter. Delete is a versioned state transition, not a blind event. DLQ replay is idempotent.
- **Retries, timeouts, circuit breakers:** ranking has a 50ms timeout and circuit breaker; feature lookups and hydration calls have tighter per-call deadlines; feed falls back rather than cascading. Gateway retries only safe GETs and idempotent writes; `Retry-After` handles overload.
- **Backpressure:** bounded queues, consumer-lag metrics, worker autoscaling, and explicit load shedding: ranking sheds to chronological, media queues absorb transcode work, report/moderation queues buffer; user writes are never dropped silently after a successful ack. Hot keys (viral post hydration, celebrity pulls) are coalesced/replicated; fan-out is per-target-user sharded.
- **Clock skew:** server-assigned timestamps and time-ordered IDs drive feed ordering; no client wall-clock is trusted. Cursor/snapshot positions are server-issued. A node with bad time is removed from ID generation and ranking snapshot creation.
- **No correctness locks on the hot path:** cache rebuild single-flight is a best-effort lease, not a correctness guarantee; post/delete/follow ordering relies on versions and read-time checks. Leader election is limited to infrastructure (event-partition and cache-cluster coordination), not per-feed decisions.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User impact | Degraded behavior | Recovery/backfill | Consistency caveat |
|---|---|---|---|---|---|
| **Gateway/app failure** | Health checks, 5xx rate, latency SLO burn | Requests to failed instance fail or slow | LB removes instance; multi-AZ replicas serve; reads still use caches/fallback | Restart/roll out new instances; replay safe retries | Acknowledged writes are durable once committed; ambiguous pre-ack failures are resolved by idempotent retry. |
| **Metadata DB failover** | Raft/replica lag, connection errors, write timeouts | Brief write/read errors; feed hydration may slow | Serve cached feeds; writes fail over after primary election; fallback chronological | Promote sync/async replica; PITR restore on corruption; reconcile idempotency keys | Async cross-region promotion may lose up to 5 min of writes (RPO ≤5 min); home-region writes ack only after commit. |
| **Cache loss** (timeline, ranked, feature, post cache) | Cache miss spikes, latency/DB load, node health | Feed p95/p99 rises; ranking quality drops | Pull candidates from `author_posts` and current graph; ranking falls back to chronology; feature defaults | Rebuild per-user timelines; single-flight to avoid stampede; warm hot keys | Caches are derived; source data is unaffected; rebuild is eventually complete. |
| **Event log / broker backlog** | Consumer lag, DLQ depth, partition health | Followers see new posts later; followers ranking membership delayed | Feed can pull `author_posts`; author still sees own post; ranking fallback; don't block writes | Scale consumers, replay offsets, replay DLQ, reconcile timeline against author index | Delivery is at-least-once; duplicate candidate IDs are deduped; ordering per key preserved. |
| **Network partition** | AZ/region connectivity probes, replication lag | Cross-region reads stale; writes may fail if primary isolated | Serve local read replicas with stale content; pause/queue writes; stay up | Heal network; replay events; reconcile metadata/schema revisions | A partition can violate cross-region freshness; home-region commit semantics remain. |
| **AZ failure** | Infrastructure health, quorum loss for one AZ | Minimal if replicas spread across AZs; transient latency | Multi-AZ replicas take over; LB/route shifts; caches rebuild | Automatic failover; rebalance shards; capacity verify | Synchronous metadata replication gives RPO ≤1s within the region; cache state is rebuilt. |
| **Regional outage** | Regional health, DNS/route telemetry, SLO alert | Home-region feed/write unavailable until failover | Route reads to DR region using async replicas; writes may be paused or failed over | Promote DR region; restore metadata from backups/PITR; enable cross-region media serving | Feed reads RTO ≤30min; writes RTO ≤60min; metadata RPO ≤5min; media RPO ≤15min. |
| **Data corruption / bad deploy** | Schema/version mismatch, checksum failures, quality/canary metrics | Wrong content, broken ordering, or failed writes | Feature flag disables bad model/ranking or fan-out; fallback chronological; stop rollout | PITR for metadata, object-store version/checksum restore, rebuild derived indexes/caches, re-run moderation | Source of truth is post/graph store + originals; derived state is rebuildable; RPO bounded by backup policy. |
| **Media pipeline failure / poison upload** | Queue retry counts, DLQ, validation errors, moderation alerts | Image missing or placeholder persists; post text still visible | Retry with backoff; quarantine suspicious files; author sees own pending state; others see placeholder | DLQ inspect/fix/replay; reprocess from retained original; purge orphan uploads after 24h | Media state is eventually consistent; derived regeneration from the original is idempotent. |

**Durable source of truth and repair.** Post state, follow/block state, and originals are authoritative. Timeline candidates, ranked snapshots, author index, feed caches, and feature vectors are rebuildable. Repair is idempotent: replay the event log or scan `author_posts`, upsert derived rows, and compare a sampled timeline against the source watermark. Acknowledged posts are durable before fan-out; deletion is enforced by tombstones at hydration even if an old cache still contains the ID.

## 11. Security & Compliance

- **Identity and authorization:** OIDC/JWT with short-lived access tokens, refresh rotation, MFA for privileged operators; internal service-to-service mTLS. Scoped upload capabilities are bound to media ID, content type, size, and 5-minute expiry. Every post/media read checks current privacy, follower approval, block, moderation, and owner state; unauthorized access returns 404. Account isolation follows ownership and access-controlled object keys, with no cross-account data path. Admin/moderation roles use least privilege with separate audit.
- **Media safety:** validate MIME/magic bytes and size; reject SVG and decompression bombs; malware scan; strip EXIF/GPS and re-encode to kill embedded payloads; moderator/classifier review before public serving; quarantine state blocks CDN exposure. Private media uses signed, expiring URLs rather than public object paths.
- **Abuse and fraud:** per-user/device/IP rate limits and daily quotas for uploads, posts, follows, blocks, and reports; duplicate/spam content detection; report rate limiting so reporting cannot be weaponized; a report creates a viewer-scoped suppression that hydration honors within 5s; engagement-farms/bot signals as ranking quality features; blocklists and rapid takedown path. Ranking treats reports and moderation state as quality/spam risk inputs.
- **Audit and monitoring:** WORM/append-only audit logs for privacy changes, deletes, moderation actions, admin reads of private media, and policy overrides; access review and anomaly alarms. Keep audit metadata separate from feed logs. Assumption: 1-year audit retention unless legal hold extends it.
- **Encryption and keys:** TLS 1.2+/1.3 in transit and mTLS internally; KMS envelope encryption at rest for post/graph metadata, originals, derived media, and feature stores; rotate keys and service credentials; separate buckets/keys for raw vs derived media. Secrets are never placed in clients or signed URLs beyond short-lived credentials.
- **PII, retention, and deletion:** minimize PII (strip EXIF, truncate/avoid IP logs, hash user IDs in metrics); regional residency is an assumption to confirm per launch region. User/post erasure removes the post from feeds within 30s, purges metadata/media within 30 days, ages backups out at 35 days, and removes/rebuilds ranking features. Legal-hold and moderation-evidence exceptions are explicit and audited; the 11-nines durability promise does not imply eternal retention. Compliance baseline assumed: GDPR/CCPA-style access/erasure/portability, copyright/DMCA-style notice-and-takedown, and no payment-card data in scope.

## 12. Observability & Operations

| SLI | SLO / alert | Detection |
|---|---|---|
| Feed availability | 99.99%; alert on 5xx and on error-budget burn over 1h/6h | Gateway + feed service metrics |
| Feed latency | p95 ≤200ms, p99 ≤400ms; page at 10% budget burn | Histograms by region, ranking mode, cache hit/miss |
| Follower freshness | post commit → follower visible p95 ≤10s (candidate fan-out p95 ≤5s, page-1 cache age ≤5s) | Synthetic publish/read probe plus event-timestamp lag |
| Own-post / delete / follow freshness | own ≤1s; follow/block ≤5s; delete/visibility ≤30s | End-to-end probes per region |
| Media readiness | p95 ≤30s; DLQ depth; moderation queue age | Worker/queue metrics, image state transitions |
| Ranking degradation | fallback rate; timeout rate; feature-store latency; queue lag | Rank service and feed response `fallback_reason` |
| CDN and origin | hit ratio ≥97%; origin egress; 4xx/5xx | Edge and object-storage metrics |
| Authorization | private-content exposure findings 0 per audit; authz p95 ≤10ms | Audit findings, denial rates, trace checks |
| Cache health | hit ratio, eviction, hot-key skew, rebuild rate | Redis/cluster metrics by shard |
| DR | replication lag ≤RPO; quarterly restore/region drill result | Replication and backup telemetry |

- **Traces, logs, and cardinality:** propagate a request ID from gateway through feed, ranking, hydration, and cache calls; log `(request_id, region, ranking_mode, model_version, shard, status, latency)` and use hashed/coarse user dimensions, not raw user IDs, as metric labels. Sample high-volume logs and keep privacy-safe audit logs separate. Never log private media URLs or full post text.
- **Dashboards and runbooks:** per-region SLO, freshness, ranking fallback, CDN hit ratio, queue/DLQ, DB replication lag, cache skew, and media pipeline health. Runbooks exist for ranking fallback/rollback, cache rebuild, hot-key/shard relief, broker lag/DLQ, media backlog, deletion-request remediation, and region failover.
- **Deploy and capacity:** canary 1% → 10% → 50% → 100% with automatic rollback on SLO/quality metrics; feature flags for ranking model, fan-out threshold, and fallback; additive schema rollout before code. Error budget for 99.99% is ≈4.3 min/month; burn-rate alerts fire before exhaustion. Maintain ≥30% headroom on feed, fan-out, ranking, and cache shards; capacity review is a release gate for model/fan-out changes.

## 13. Cost Optimization

Costs are illustrative at list rates (Assumption; confirm contract rates). The 11-nines media tier and required cross-region DR copy are cost multipliers; the DR copy doubles media storage and cost.

| Driver | Calculation / target | Budget implication |
|---|---|---|
| Raw media storage (biggest) | 87.6PB/year ×2 DR copies; USD 0.0125/GB-month after 60d tiering ≈ USD 26.2M/year (single copy ≈ USD 13.1M) | All-Standard would be ~USD 48M/year for two copies; cold tiering after 60d is the main lever. |
| Derived media | 15.3PB/year ×2 DR copies at USD 0.023/GB-month ≈ USD 8.4M/year | Serve via CDN; consider IA for cold variants. |
| Text metadata | 0.11PB/year ≈ USD 0.03M/year | Negligible vs media. |
| **5-year run-rate** | Base 515PB; with the DR copy ≈1.03EB; ≈5× year-1 tiered mix ≈ **USD 174M/year** by year 5 (single copy ≈USD 87M) | Cross-region copy doubles media cost and is part of the DR target; budget it explicitly. |
| CDN egress | 32.85PB/year (90TB/day); USD 0.04–0.09/GB blended ≈ USD 1.3–3.0M/year | 98% hit ratio; origin shield; immutable long TTL; AVIF/WebP shrink bytes. |
| API egress | 30TB/day uncompressed; compress JSON ~3× | User-specific responses cannot be CDN-cached; field pruning matters. |
| Ranking compute | 17.4M scores/s avg; 50µs/score ≈ 870 cores; ≈USD 0.2–0.5M/year on-demand | Short page-1 cache (≤5s) is a freshness/cost trade; batching features and capping candidates reduce cores; reserved capacity cuts 30–50%. |

- **Tiering and lifecycle:** original bytes move to cold/archive storage after 60 days; feed serving never reads originals. Derived variants move to infrequent access when posts age but remain retrievable for feed/reprocessing. Cross-region copies are lifecycle-managed with the source.
- **Edge and encoding:** cache immutable derived assets at 98%+ hit ratio, use origin shield to avoid cold-miss stampedes, and keep the 350KB three-variant envelope. Avoid putting private/user-specific responses on shared CDN caches.
- **Compute and batching:** async transcode workers are queue-driven and scale with backlog (can use spot/GPU for older reprocessing); event/fan-out writes are batched; ranking feature reads are batched and cached. Accepting a few seconds of transcode/backlog latency buys much lower compute cost than synchronous processing.
- **Reserved capacity and architecture trade-offs:** reserve baseline compute/storage; trade longer ranking feature freshness (≤1h) against cost, but do not trade away the 2–10s post-membership freshness or read-time authorization. Log cardinality/sampling and retention are reviewed quarterly; cost per 1,000 feed opens is tracked with CDN hit ratio and fallback rate.

## 14. Scalability & Evolution

- **10× traffic (≈30B feed opens/day, 6B posts/day, 1.2B images/day):** timeline candidate RAM grows to ≈256TB physical and fan-out averages ≈13.9M candidate writes/s; media storage grows to ≈1.03EB/year (≈5.15EB over 5 years before the required DR copy, which doubles this to ≈2.06EB/year and ≈10.3EB over 5 years); CDN egress ≈328.5PB/year; candidate scoring ≈174M/s. The first bottlenecks are timeline cache memory, fan-out worker/queue throughput, and ranking CPU—not object storage, which scales horizontally. Mitigations: shard timeline by `user_id` with consistent hashing, batch/partition fan-out, skip inactive accounts, increase candidate cache compression, rank only top-N candidates, and add regional read shards. Ranked snapshots and feature stores shard by user.
- **100× traffic:** treat this as an architectural limit/stress test rather than plausible organic user growth: ≈2.56PB timeline RAM, ≈10.3EB/year media before DR (≈20.6EB/year with the required copy), ≈1.74B scores/s. Single-region write primaries, global event ordering, and cross-region replication bandwidth become structural bottlenecks. Evolve to user home-region shards (each user's feed/source belongs to a region), region-local ranking/feature stores, async global post replication, and possibly a regional read-only mode during cuts; ranking CPU/cost requires precompute for hot user segments while retaining online fallback. CDN/PoP delivery remains the right global layer.
- **Hot spots and partitions:** celebrity posts are not pushed to millions of timelines; viral post hydration is coalesced at cache/CDN; fan-out partitions by target user; event partitions by post ID; hot counters for engagement features use partitioned/summed counters. Connection density and partition count are reviewed before adding shards.
- **Evolution path:** new media types (video/reels) get new transcoders, variant schemas, moderation policies, and cache keys without changing the post interface. New regions add read replicas and residency-aware routing; re-sharding uses consistent hashing, double-write/shadow read, controlled backfill, and drain. Ranking changes use versioned model snapshots, shadow scoring, canary A/B, and a flag rollback; retention/cost changes are applied as lifecycle rules, not code redeploys.
- **Migration/backfill:** event replay rebuilds timeline/ranked/feature projections; `author_posts` backfill scans posts in author order; new shard maps use versioned routing. Rollback is a routing/model flag change, with old projections kept until the new path is verified.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 / FR2 own post ≤1s | Post service + author recent cache + feed service | Synchronous post commit and own-recent merge; fan-out not on the critical path | Gateway/app failure; metadata DB failover | Publish-to-own-feed p95 probe; canary test |
| FR2 follower post visibility ≤10s (fan-out p95 ≤5s + cache ≤5s) | Fan-out workers + timeline candidate cache + event log | At-least-once post events keyed by post ID; idempotent `ZADD`; inactive filtering | Event log / broker backlog | End-to-end freshness histogram; synthetic post probe |
| FR2 ranked feed, diversity, fallback | Feed service + ranking service + feature store + ranked cache | Online rerank of ≤500 candidates, diversity caps, 5s page-1 cache, 50ms timeout/chronological fallback | Cache loss; ranking/model or feature store unavailable | Chaos test with ranking down; offline/online ranking QA |
| FR3 follow/unfollow/block/private ≤5s | Follow service + graph store + hydration filter | Sync graph/block/approval write; follow-time recent-post backfill; event invalidation; read-time authorization at hydration | Network partition; cache loss | Mutation-to-feed integration test; privacy audit |
| FR4 media hydration and processing | Media service + transcode queue + workers + object storage + CDN | Scoped direct upload; async variants; aspect ratio + placeholder; moderation state | Media pipeline failure / poison upload | Image readiness p95; layout-shift test; DLQ replay drill |
| FR5 delete/visibility ≤30s | Post service + hydration + event consumers | Sync versioned tombstone; cache invalidation; hydration re-check; signed media URL revocation | Data corruption / bad deploy | Delete/visibility propagation test; media serving check |
| FR6 cursor pagination | Feed service + ranked snapshot cache | Opaque cursor with snapshot ID/position; 15min snapshot; dedupe semantics | Cache loss | Automated pagination replay test |
| FR7 report/moderation | Moderation workers + reports store + post state | Viewer-scoped report suppression; classifier/human queue; takedown event; quarantine | Media pipeline failure | Report-to-hide latency test; red-team/moderation audit |
| Availability 99.99% | Gateway + multi-AZ feed/cache + fallback | Multi-AZ replicas; degraded 200 with chronological fallback | AZ failure; regional outage | AZ and region failover drills; SLO dashboard |
| Latency p95/p99 | Feed service + ranked/post caches + ranking | Parallel hydration; cache hit path; bounded candidate scoring; fallback deadline | Cache loss; ranking slowdown | Peak load test at 70k feed reads/s |
| Durability 11 nines | Object storage + lifecycle + cross-region copy | Multi-AZ provider durability, checksums, versioning; originals retained | Data corruption; AZ failure | Provider durability report; restore/reprocess drill |
| Metadata durability / RPO | Metadata store + cross-region replicas + backups | Sync in-region quorum; async cross-region; PITR 35 days | Metadata DB failover; regional outage | Restoration drill; replication-lag dashboard |
| Security/privacy | Gateway + read-time authorization + KMS + moderation | OIDC/JWT, scoped uploads, live authz, encryption, EXIF stripping, signed private URLs | Network partition; authz dependency failure | Pen test; access audit; privacy review gate |
| DR RTO/RPO | Cross-region replication + media DR copy + DNS failover | Async metadata replicas; required media DR copy; runbook failover | Regional outage | Annual failover drill with measured RTO/RPO |
| Scalability / cost | Sharded caches + consistent hashing + CDN/lifecycle + ranking cache | User-ID partitioning, batching, footprint node sizing, 98% CDN hits, 60d tiering | Cache loss; hot key | 10× load test; quarterly cost/headroom review |

## 16. Interview Follow-Up Questions

### Q1. Would you precompute the ranked feed on write, or rank online on read?
Precompute suffers 200× write amplification on top of an already 1.39M/s fan-out and bakes a model version into millions of caches; it also wastes work on inactive users and cannot react quickly to feature updates. Online rerank of ≤500 candidates keeps candidate membership fresh from fan-out and lets a model rollback be a flag change. I would precompute only candidate IDs and pagination snapshots, with a 5s page-1 ranked cache, and keep chronological fallback.
### Q2. Can you delete raw originals after transcoding to cut the 87.6PB/year?
Not while claiming 11-nines media durability and reprocessing. Derived variants are lossy and cannot recreate the original; deleting raw after transcoding reduces cost but changes the durability story and removes the ability to regenerate variants. The defensible alternative is retaining the original and tiering it cold after 60 days; if privacy/regulation requires deletion, delete the post's originals under the explicit erasure lifecycle and accept that the retention guarantee ends.
### Q3. The ranking service or feature store is down at peak—what do users see?
Users still get a 200 feed: candidate IDs from timeline/fan-out are returned in chronological order with `fallback_reason`, and hydration still enforces visibility. The circuit breaker opens at 50ms; feature lookups time out; ranking queues may lag but feed reads do not wait on them. Operators watch fallback rate, p95 latency, and model/feature errors, then roll back the model or restore the feature store; ranking quality degrades before availability does.
### Q4. A celebrity or a regional event causes a fan-out backlog. What happens?
High-follower accounts are pulled from their per-author recent cache, so they do not amplify writes. Normal accounts may show new posts later; the feed path can pull `author_posts` while the queue drains, and the author still sees their own post in order. Scale consumers, replay the event log/DLQ, and reconcile sample timelines; accepted posts remain durable in the post store.
### Q5. The timeline cache cluster loses all shards. How do you avoid a database stampede?
Serve degraded feed reads from `author_posts` in chronological order, limit rebuild concurrency per user/shard (single-flight leases), and prioritize active users. Caches are derived, so source data is unaffected; p99 latency rises and ranking may fall back. Pre-warm the hottest timelines, add DB read replicas/headroom, and confirm cache rebuild progress before restoring normal ranking.
### Q6. A user requests erasure or deletes a post. Trace the deletion through the system.
The post service writes a versioned tombstone synchronously and emits an event. Feeds remove it at hydration (≤30s); ranked snapshots and timeline entries are invalidated or filtered; object storage serving state flips and CDN caches/URLs are revoked; author index, feature store, and ranking inputs are queued for deletion/rebuild; metadata/media purge completes within 30 days and backups age out in 35 days. Legal holds are the only exception and are audited.
### Q7. Product now demands that block/private changes take effect immediately, not within 5s. What changes?
The authorization check is already read-time authoritative; the 5s bound comes from invalidation propagation and cached decisions. For instant effect I would stop caching visibility decisions, validate latest graph/block state on every hydration, and version invalidations; that adds a p95 graph lookup per post and reduces the benefit of cached candidate pages. The feed can still be eventually consistent for what is shown as long as authorization is checked live; I would state this as a latency/correctness trade-off.
### Q8. What breaks first at 10×, and what changes at 100×?
At 10×, timeline cache memory (~256TB physical), fan-out writes (~13.9M/s), and ranking CPU (~174M scores/s) break before object storage; sharding, batching, candidate capping, and regional read shards address those. At 100×, single-home-region write coordination, inter-region replication bandwidth, and global ordering become structural; the design must move to per-user home regions, region-local ranking/features, async global replication, precomputation for hot segments, and a read-only degraded mode during regional cuts. CDN edge delivery scales independently.
