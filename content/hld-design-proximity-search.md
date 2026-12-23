# Real-World Design: Proximity & Local Search

Yelp, Google Maps place discovery, and DoorDash merchant discovery answer the same product question: given a location and an intent, return nearby businesses or places that are relevant, reputable, and open. This note designs that system as a distinct local-search product, not a ride-sharing dispatcher and not a general web search engine.

## 1. Problem Statement, Actors & Scope

The query is anchored to geography: "coffee open now within 1 km", "dentists in this map viewport", or "ramen near downtown sorted by rating". Results must blend distance, keyword relevance, category, rating, hours, and availability while returning map and list views from one cursor. The catalog is two-sided: searchers read it, while owners update hours, closures, attributes, and promotions, and trust teams moderate reviews and fraudulent listings.

The hard parts are not the lookup. They are geo sharding and hot city cells, consistent ranking across sparse and dense areas, fresh hours and closures, review and rating correctness under abuse, and privacy because precise location is sensitive.

### Actors and stakeholders

- **Searcher:** uses an app or web client; supplies a query and optionally a precise or coarse location; reads results, details, and reviews.
- **Business owner/operator:** claims a listing, updates hours and attributes, manages closures, responds to reviews, and reports incorrect data.
- **Review moderator/trust team:** handles flagged content, fake-review waves, fake businesses, and appeals.
- **Maps/geo data team:** owns geocoding, administrative boundaries, category taxonomy, deduplication, and map data quality.
- **Platform SRE:** owns availability, capacity, geo shard health, and incident response.
- **Compliance/privacy:** owns consent, location retention, data-subject requests, and regional residency.
- **Third-party map/geocoding provider (optional):** supplies basemap tiles, addresses, or fallback geocoding under contract.

### Core use cases

- Nearby or bbox search by keyword, category, radius, and filters such as open now, price, minimum rating, and attributes.
- Map and list results for the same query, with cursor pagination and viewport bounds.
- Business detail: profile, hours, categories, attributes, photos, rating summary, and reviews.
- Review submission and review browsing sorted by recency or helpfulness.
- Owner updates to hours, closure, attributes, and listing details, including new/changed/closed listing visibility.
- Abuse defense against fake reviews, review bombs, fake or duplicate businesses, and scraping.
- Place suggestions and geocoding for the search box as a supporting flow.

### In scope

- Geo indexing and geo-sharded query execution, business/catalog search, and local ranking.
- Reviews, star-rating aggregates, hours, categories, and local attributes.
- Geo query API, ingestion and update pipeline, owner verification, moderation, caching, and location privacy.

### Out of scope

- Turn-by-turn routing/navigation; ride dispatch and driver matching (see [Ride-Sharing Design](hld-design-ride-sharing.md)).
- Ad auction, delivery logistics, full map tile rendering, and user-to-user chat.
- General web search and web-page crawling (see [Search Engine Design](hld-design-search-engine.md)); autocomplete internals live in [Autocomplete Design](hld-design-autocomplete.md) and are only cross-linked here.

### Assumptions and constraints

- **Scale assumption:** 50M MAU, 20M DAU, 100M searches/day, 200M places, and 1B existing reviews at launch. Five-year growth is assumed 5×; 10× and 100× are stress cases, not launch requirements.
- **Deployment assumption:** multi-region (US, EU, APAC) with active-active reads and a regional write home; data residency is assumed for EU location and review data.
- **Privacy constraint:** precise location is sensitive. Query-time coordinates are quantized at the edge to a coarse cell before persistence; exact coordinates are used transiently for distance and are not retained in logs. Consent, opt-out, and deletion are mandatory.
- **Hotspot constraint:** cities and individual cells can be orders of magnitude hotter than average; the design must isolate hot city cells (downtown, stadium events) without degrading other regions.
- **Freshness constraint:** owner updates and closures must be visible quickly; unverified data may be stale and must be labeled rather than presented as fact.
- **Trust constraint:** reviews are adversarial user-generated content; a fake-review wave must not block legitimate reviews from being written or read.
- **Compliance assumption:** GDPR/CCPA-style access, deletion, and retention obligations apply. No specific legal regime is claimed as a guarantee; compliance owns final validation.

## 2. Functional Requirements

Priorities are P0 (must), P1 (should), P2 (could); each FR states a user-visible outcome and a testable acceptance condition.

- **FR1 (P0) Nearby and bbox search.** A searcher supplies a query, category or filter set, and either a point plus radius or a map viewport. The system returns a paginated, deterministically ordered set of in-scope places inside the geographic bound, ranked by distance, textual relevance, rating, open-now, and quality. *Acceptance:* no result lies outside the requested bound; a cursor returns stable pages with duplicates suppressed until the result window is exhausted or the index changes.
- **FR2 (P0) Business detail and reviews view.** A searcher opens a result and sees its profile, categories, attributes, hours, current open state, rating summary, and reviews. *Acceptance:* the detail page shows the freshest visible fields and explicitly labels fields known to be stale or unverified.
- **FR3 (P0) Reviews and ratings.** A searcher creates, edits, or removes one active review per business and browses published reviews; the displayed star average and count reflect published reviews. *Acceptance:* pending, quarantined, and removed reviews are excluded; a published change is reflected within the stated freshness SLO; duplicate submissions are rejected.
- **FR4 (P0) Owner listing management.** A verified owner or operator updates hours, attributes, closure status, and listing details; changes are audited and visible within the freshness SLO. *Acceptance:* an unauthorized user cannot mutate the listing; closure/suspension is enforced within 5 minutes; unverified or high-risk edits are held for moderation.
- **FR5 (P0) Location privacy controls.** A searcher can choose coarse or precise location, search without persistent location, and delete search history and location data. *Acceptance:* coarse mode never persists raw coordinates; deletion removes records from history and analytics within 30 days; an API client cannot force precise retention.
- **FR6 (P1) Trust and moderation.** Searchers and moderators can report reviews and businesses; high-risk reviews are held for review; quarantine and removal decisions propagate to the product. *Acceptance:* a moderator sees a reason and audit trail; a quarantined review stops contributing to ratings within 5 minutes; fraudulent accounts are rate-limited.
- **FR7 (P1) Changed and closed listings.** New, changed, and closed listing events propagate to search and detail. *Acceptance:* owner-verified hours changes are visible within 2 minutes p95 and closures within 5 minutes p95; permanently closed places are excluded from nearby results by default and labeled if reached directly.
- **FR8 (P2) Place suggestions and geocoding.** The search box offers prefix suggestions for places, categories, and areas; geocoding resolves an address or coordinate to a place or cell. *Acceptance:* suggestions respond within 150 ms p95; geocoding falls back to a local cache or index when the vendor is unavailable.

## 3. Non-Functional Requirements

Targets are for a home-region request under normal load. Targets marked as targets are SLOs; assumptions are called out in the rationale.

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Search and detail read availability | 99.95% monthly (≤ 22 minutes) | Primary discovery path; requires multi-AZ and regional failover; error budget funds experiments. |
| Search latency | p50, p95, p99 for a 20-result page | 100 ms, 300 ms, 600 ms | Hot path must feel instant; p99 bounds cell fan-out and ranking work. |
| Detail latency | p50, p95, p99 | 80 ms, 250 ms, 600 ms | Detail merges profile, rating, and recent reviews; cacheable with versioned fields. |
| Review latency | List p50/p95/p99; create p50/p95/p99 | 100/250/600 ms; 150/400/1,000 ms | Review browse must be fast; writes legitimately take longer for idempotency and risk checks. |
| Throughput | Peak search QPS; write capability | 6,000 search QPS (12,000 burst); 1,000 catalog write ops/s | Peak is 5× average; writes include bulk imports and holiday owner edits; observed peak is far lower. |
| Scalability | 5× places and 10× searches without redesign | Horizontal split by geo cell and virtual shards; 100× stress supported by federation | Geography is the natural partition axis; a single global index cannot meet cost or latency at 100×. |
| Durability | Committed business, owner, and review data loss | RPO ≤ 5 minutes; replicated durable storage; indexes rebuildable | The business DB and review store are sources of truth; search index and aggregates are derived and rebuildable. |
| Freshness | Rating aggregate lag; hours visibility; index visibility | ≤ 60 s p95; ≤ 2 min p95; ≤ 5 min p95 | Stale ratings and hours mislead users and owners; closure must be fast for safety and trust. |
| Consistency | Owner read-your-write; moderation effect | Detail reads reflect the owner's committed version; quarantine reflected within 5 minutes | Owners need immediate confirmation; abuse response must not wait for an index rebuild. |
| Security and privacy | Raw coordinate retention; unauthorized access; deletion | Zero raw query coordinates in logs; 100% audited privileged access; deletion within 30 days | Location is sensitive personal data; geolocation inference is a safety risk, not just a privacy preference. |
| Disaster recovery | Regional failure RTO and RPO | RTO ≤ 30 minutes; RPO ≤ 5 minutes | Warm standby, replicated logs, and replayable events; residency may force a regional-pair strategy. |
| Observability | SLI coverage and traceability | 100% of SLOs alerted; sampled traces carry request and query IDs | Cell-level skew and fan-out failures are invisible in aggregate latency alone. |
| Cost | Marginal search cost; storage unit cost | ≤ USD 0.08 per 1,000 searches; unit cost flat over 5× growth | Retention, egress, and vendor geocoding are the largest controllable cost drivers. |

## 4. Capacity Estimation

Every input is labeled Assumption, Target, or Derived; equations are rounded, and the last column states the architectural implication.

| Quantity | Value | Label | Derivation and architectural implication |
|---|---|---|---|
| Users | 50M MAU / 20M DAU | Assumption | 40% DAU/MAU ratio for a consumer local-search product. |
| Searches/day | 100M | Assumption | 5 searches per DAU, counting map pans and refinements as new searches. |
| Average search QPS | 1,157 | Derived | 100M / 86,400; sustained load is small relative to peak. |
| Peak search QPS | 6,000 (12,000 burst target) | Derived | 5× diurnal/holiday peak (≈ 5,800) rounded up; 2× target headroom absorbs events and lost shards. |
| 10× / 100× stress | 1B / 10B searches per day; ≈ 58k / 580k peak QPS | Derived | The serving tier must scale through geo shards and edge caching; 100× needs regional federation, not a larger single index. |
| Places | 200M (140M searchable) | Assumption | 70% active listings; about 5,000 categories and 3 categories per place. |
| Places at 5 years | 1B total | Derived | 5× growth assumption; re-sharding and category expansion are planned. |
| Existing reviews | 1B | Assumption | About 5 reviews per place with a heavy tail: a few places hold millions. |
| Review write rate | 23 avg QPS, 70 peak QPS | Derived | 2M reviews/day assumption divided by 86,400; 3× peak. |
| Detail and review reads | 30M detail views/day; 2,000 peak review-list QPS | Derived | Assumed 0.3 detail views per search and a 5× peak factor; review pages are mostly cacheable. |
| Owner updates | 200k/day, 25 peak QPS | Derived | 2.3 avg QPS; 10× peak for holiday-hours changes. |
| Geo/search index | 140M × 2 KB = 280 GB raw; 2× inverted-index overhead = 560 GB; 3 replicas ≈ 1.7 TB | Derived | Memory-heavy serving cluster; a sharded cluster, not one node, with per-cell replicas. |
| Business DB | 200M × 10 KB = 2 TB; 3 replicas ≈ 6 TB | Derived | Transactional truth plus revisions, outbox, and audit; photos excluded. |
| Reviews storage | 1B × 1.5 KB = 1.5 TB; 3 replicas ≈ 4.5 TB; new writes ≈ 1.1 TB/year | Derived | Partitioned by business; tiering is needed beyond five years. |
| Geo features and rating aggregates | 200M × 4 KB = 800 GB; 2 replicas ≈ 1.6 TB; aggregates ≈ 40 GB | Derived | Feature store for ranking and precomputed counters; small compared with reviews and photos. |
| Photo media | 5 photos × 200 KB × 200M = 200 TB | Derived | Object storage plus CDN; largest storage line and outside the core DB. |
| Bandwidth | 20 results × 1.5 KB = 30 KB; avg ≈ 35 MB/s, peak ≈ 180 MB/s (≈ 1.5 Gbps) | Derived | Search egress alone; details and reviews add ≈ 50 MB/s at peak; CDN and compression are required. |
| Retention | Exact query coordinates 0; coarse query logs 90 days; reviews active + 2 years post-closure; audit 7 years | Target | Retention drives deletion jobs, archival, and legal-hold exceptions. |

**Implication:** 6,000 QPS is easy for stateless APIs, but 180 MB/s of search egress and cell-hot fan-out are not; the design must cache at the edge and cell level, bound fan-out, and isolate hot city cells. The 1B-review store and 200 TB media are storage-cost problems, while the 70 QPS review peak makes aggregate consistency and moderation, not raw write capacity, the primary review challenge.

## 5. API Design

Public reads use HTTPS with OAuth2 bearer tokens or partner API keys. Service-to-service writes and internal moderation calls use mTLS with short-lived service identity. All writes require an `Idempotency-Key`.

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /v1/search` | User OAuth2 or partner API key; public read | Nearby or bbox search with `q`, `category`, filters, `near` + `radius_m` (≤ 50,000) or `bbox` (bounded), `limit` (≤ 50), `cursor`, `ranking`, and `location_precision`. `near` and `bbox` are mutually exclusive. |
| `GET /v1/suggest` | User or partner key | Prefix suggestions for place, category, and area; maximum 10 results. |
| `GET /v1/businesses/{business_id}` | Public or user token | Business detail, current open state, hours, attributes, and rating summary. |
| `GET /v1/businesses/{business_id}/reviews` | Public or user token | Cursor list sorted by `recent` or `helpful`, maximum 20 per page. |
| `POST /v1/businesses/{business_id}/reviews` | User OAuth2 plus `Idempotency-Key` | Create or edit the caller's review; one active review per user and business. |
| `PATCH /v1/owner/businesses/{business_id}` | Verified owner role plus `Idempotency-Key` | Update hours, attributes, or closure/status; audited; may return 202 when moderation is required. |
| `POST /v1/owner/businesses/{business_id}/claim` | User OAuth2 | Submit ownership verification evidence for asynchronous review. |
| `POST /v1/admin/moderation/{target_type}/{target_id}` | Moderator RBAC; internal mTLS | Quarantine, restore, remove, or dismiss with a reason and audit record. |
| `GET /v1/geo/geocode` | Partner key or internal mTLS | Forward or reverse geocode an address or coordinate to a place or cell; cached. |

A nearby search request and response, with a map client replacing `near`/`radius_m` with `bbox`:

```http
GET /v1/search?q=coffee&category=food_coffee&open_now=true&near=37.7749,-122.4194&radius_m=1500&limit=20&ranking=default&location_precision=coarse HTTP/1.1
Authorization: Bearer <token>
```

```json
{
  "results": [
    {
      "business_id": "b_9f2a",
      "name": "Cafe Example",
      "categories": ["coffee", "breakfast"],
      "distance_m": 240,
      "rating": 4.6,
      "review_count": 1824,
      "open_now": true,
      "hours_today": "07:00-19:00",
      "flags": ["verified_owner"]
    }
  ],
  "page": {"limit": 20, "next_cursor": "eyJ...", "has_more": true},
  "degraded": false,
  "as_of": "2026-12-23T18:00:00Z"
}
```

Review creation and owner update, both idempotent writes:

```http
POST /v1/businesses/b_9f2a/reviews HTTP/1.1
Authorization: Bearer <token>
Idempotency-Key: 4e2c-...
Content-Type: application/json

{"rating": 5, "body": "Great pour-over, quiet before 9am.", "visited_on": "2026-12-20"}
```

```json
{"review_id": "r_71c0", "status": "pending"}
```

```http
PATCH /v1/owner/businesses/b_9f2a HTTP/1.1
Authorization: Bearer <owner-token>
Idempotency-Key: 9ab1-...
Content-Type: application/json

{"hours_override": {"2026-12-25": "closed"}, "status": "open"}
```

```json
{"business_id": "b_9f2a", "revision": 42, "status": "accepted", "visible_by": "2026-12-23T18:05:00Z"}
```

### Auth, pagination, bounds, and errors

- **Cursor pagination.** The cursor is opaque and signed, encoding the last `(score, business_id)`, query fingerprint, and cursor version. Changing filters invalidates it with 400 INVALID_ARGUMENT. Ties break by `business_id` ascending. Offset paging is not supported; the page limit is 50 and the total result window is capped at 500, after which clients narrow the viewport.
- **Geographic bounds.** `bbox` spans at most 0.25° latitude and 0.25° longitude (or equivalent area); radius is at most 50 km. Oversized requests return 422 GEO_BOUNDS_EXCEEDED instead of triggering unbounded fan-out.
- **AuthN and AuthZ.** Users use OIDC; partners use scoped API keys; owners carry a business-scoped role and the server verifies `owner_id` on every write; moderators require a separate role, reason, and audit; internal calls use mTLS with workload identity.
- **Idempotency.** Same key and body within 24 hours returns the original result; a different body under the same key returns 409 IDEMPOTENCY_CONFLICT. Review uniqueness and owner revision checks are enforced in storage, not only in the API.
- **Rate limits.** Search 60/min per user and 300/min per partner key; suggestions 120/min; review creation 10/hour with one active review per business. Limits return 429 RATE_LIMITED with `Retry-After`.
- **Errors and degraded mode.** Errors are JSON `{"code": "...", "message": "...", "request_id": "..."}`. Common codes: 400, 401, 403, 404 BUSINESS_NOT_FOUND, 409, 422, 429, and 503 SEARCH_DEGRADED. A shard timeout returns partial results with `"degraded": true`; silent omission is forbidden.
- **Versioning.** Path major version `/v1`; additive response fields; cursors carry version and are rejected across incompatible versions. Breaking changes ship as a new major version.
- **Location precision.** `coarse` quantizes at the edge to an S2 level-13 cell (about 1 km) or similar; `precise` requires explicit consent and is used transiently for distance, never written to logs. The default is coarse.

## 6. Data Model

The business DB and review store are sources of truth; search docs, geo cell membership, rating aggregates, and caches are derived state.

| Entity | Key, partition, and shard | Fields, consistency, and lifecycle |
|---|---|---|
| `business/place` | PK `business_id`; routing `(s2_cell_route, business_id)`; home region | Name, status (`active/closed/suspended`), categories, attributes, hours version, owner, `s2_cell` (L13), `geohash5`, revision, `last_verified_at`; strong per shard, 3-AZ quorum; owner read-your-write. |
| `geo_point` | PK `business_id`; co-located; restricted access | Exact `lat_e7`, `lng_e7` (encrypted), `s2_cell`, `geohash`; used for distance and verification; not public; consistent with business. |
| `category` | PK `category_id`; small replicated dimension | Name, parent, aliases, allowed attributes; read-mostly; versioned and cached. |
| `hours` | PK `(business_id, revision)` | IANA timezone, weekly periods, holiday overrides, `valid_from`; immutable versions referenced by the business row; strong on update. |
| `attributes` | PK `(business_id, attribute_key)` | Value, source, `verified_at`; owner or data-team writes; strong. |
| `review` | PK `review_id`; partition `(business_id, bucket = hash(review_id) % 16)`; author index | Author, rating 1–5, body, media, status (`pending/published/quarantined/removed`), helpful count, risk score, version; replicated 3×; edit is versioned; retained active + 2 years after closure, soft delete for 30 days. |
| `rating_aggregate` | PK `business_id`; sharded delta counters | Average, count, sum, histogram, version, `updated_at`; derived; eventual ≤ 60 s; rebuilt from reviews. |
| `search_doc` / inverted index | Doc ID `business_id`; cell-sharded replicas | Tokens, categories, attributes, cells, static rank features; rebuilt from source; visible within 5 minutes p95; not a source of truth. |
| `geo_cell_index` | PK `(s2_cell, business_id)`; partitioned by cell shard | Membership and base score only; candidate retrieval; rebuildable; split when hot. |
| `owner` | PK `owner_id`; index on `user_id` | Business IDs, verification status, roles, contact; strong; unique active claim; ownership changes audited. |
| `moderation_flag` | PK `flag_id`; queue partitioned by `state` and target | Target, reporter, reason, risk features, assignee, resolution; strong; transitions audited; TTL 2 years after resolution. |
| `audit_log` | Append-only, partitioned by date | Actor, action, target, before/after diff, request ID, source; immutable; retained 7 years. |
| `outbox` | PK `event_id`; partition by aggregate | Aggregate type/ID, event type, payload, publish status and attempts; written in the same transaction as the source write; retained 7 days after publish. |

**Partitioning and replication.** Geo membership and search-index shards partition by `(s2_cell, business_id)`; within a large cell, sub-shards hash the business ID suffix. Business and review records partition by `business_id` inside the home region. Hot cells split at a finer S2 level or by hash, and popular businesses split review buckets. Business, owner, and review data use three replicas across availability zones with quorum writes in the home region and asynchronous read replicas in other regions; EU data remains in the EU.

**Lifecycle.** Exact query coordinates are never persisted; coarse query logs expire after 90 days. Deleted reviews enter a 30-day soft-delete grace period, then are hard-deleted or anonymized. Listings closed permanently are delisted within 5 minutes, retained for 90 days for owner correction, then archived. Audit records and legal holds follow their own retention rules. Photos follow the object-storage lifecycle and CDN retention policy.

**Consistency and evolution.** Business and owner writes are strongly consistent within the home region, with read-your-write on detail; search, ratings, and caches are eventually consistent within the SLOs above. Schema changes are additive, with dual-write/read and backfills by geo cell; new indexes are built under a blue/green alias, and cursors embed a schema version. Caches use versioned keys so invalidation needs no full flush.

## 7. High-Level Architecture

The request path is synchronous; every catalog change is asynchronous after a durable outbox commit.

```mermaid
flowchart LR
  Client["Searcher / owner client"] -->|"HTTPS"| Edge["Edge cache and API gateway"]
  Edge -->|"auth, rate limit, cell quantization"| SearchAPI["Search API / query parser"]
  Edge --> OwnerAPI["Owner and ingestion API"]
  SearchAPI --> GeoRouter["Geo router / cell planner"]
  GeoRouter -->|"cells and shard lookup"| CellMap["Cell and shard directory"]
  GeoRouter -->|"parallel fan-out"| LocalIndex["Geo-sharded local search index"]
  LocalIndex -->|"top candidates"| Ranker["Local ranking"]
  Ranker -->|"hours, rating, attributes"| BizCache["Business cache"]
  BizCache -->|"miss / version"| BizDB["Business DB (system of record)"]
  SearchAPI --> ReviewSvc["Review and rating service"]
  ReviewSvc --> ReviewStore["Reviews and rating aggregates"]
  OwnerAPI --> Validation["Validation and ownership checks"]
  Validation --> Moderation["Trust and moderation service"]
  Validation --> BizDB
  Validation --> Outbox["Transactional outbox"]
  ReviewSvc --> Outbox
  Moderator["Moderator console"] --> Moderation
  Outbox -->|"publish"| Bus["Event bus (Kafka)"]
  Bus --> Indexer["Index builder and updater"]
  Indexer --> LocalIndex
  Bus --> Risk["Fraud and risk scoring"]
  Risk --> Moderation
  Bus --> Analytics["Analytics and logs"]
  SearchAPI --> GeoData["Geo data and geocoding"]
  Edge -. "map tiles (out of scope)" .-> MapCDN["Map tile CDN"]
```

### Component responsibilities

- **Edge and API gateway:** TLS termination, authentication, rate limiting, request validation, location quantization before logging, and caching of anonymous responses; it never holds write semantics.
- **Search API and query parser:** parses text, category, and filters; enforces geographic bounds; selects a ranking profile; orchestrates fan-out with deadlines and circuit breakers; encodes cursors.
- **Geo router and cell directory:** covers a radius or bbox with S2 cells, resolves cells to shards, handles overfetch and boundary cells, and detects hot cells.
- **Geo-sharded local search index:** intersects keyword/category/attribute postings with cell membership and returns top candidates per shard.
- **Local ranking:** merges and deduplicates candidates, blends distance, relevance, rating, open-now, and quality, and resolves dynamic facts through the cache.
- **Business DB and cache:** business DB is the source of truth for profile, hours, and attributes with revisions; the cache serves hot detail and ranking features.
- **Review and rating service:** review CRUD, moderation state, helpful votes, and aggregate deltas; emits idempotent events.
- **Owner/ingestion API, validation, and trust:** ownership verification, schema/timezone validation, moderation gating, audit, and outbox writes.
- **Event bus, risk scoring, and index updater:** durable fan-out with per-business ordering, retry, index patches, alias rebuilds, and analytics.

### Request and event flows

1. **Search (synchronous):** edge auth and limits → quantize location → parse query → router covers cells → bounded parallel index fan-out → merge/dedupe → rank with dynamic hours/rating → cursor response. On deadline, return bounded partial results flagged `degraded`.
2. **Detail (synchronous):** version-checked cache → on miss, merge business DB, rating aggregate, and recent reviews; evaluate open-now from the hours version and IANA timezone.
3. **Review write (synchronous ack, asynchronous publication):** idempotency check → write review as pending or published plus outbox in one transaction → risk scoring and moderation → aggregate delta → ranking update. A user's own pending review is visible to that user.
4. **Owner update (synchronous ack, asynchronous propagation):** role and revision checks → validation → business revision, audit, and outbox commit → detail cache invalidation → index patch within the freshness SLO. Closure is a high-priority event and also suppresses results read-side.
5. **Slow path:** shard timeout returns partial results; bus lag leaves search stale while detail stays fresh; moderation backlog lengthens review publication but does not block unrelated reads.

### Storage and caching choices

- An inverted search index with cell membership is required for candidate retrieval; the business DB stays relational for transactional truth and revisions; reviews partition by business for write-heavy input.
- A versioned cache ([Caching](hld-caching.md)) serves detail and hot-cell results; [Databases & Storage](hld-databases.md) covers sharding and storage tiers.
- A transactional outbox plus a durable log ([Messaging & Async](hld-messaging.md)) decouples writes from index and aggregate updates; consumers are at-least-once and idempotent.
- Search availability favors stale-but-labeled reads; writes are strong in the home region ([CAP & Consistency](hld-cap-consistency.md)). Fan-out, retries, and deadlines follow [Distributed Systems](hld-distributed-systems.md).
- Photos and map tiles live in object storage behind a CDN; tiles are out of scope for this design, and photos are served with cache headers separate from business JSON.

## 8. Component Deep Dives

Four decisions dominate: geo indexing and sharding, local ranking, review/rating correctness under abuse, and keeping updates fresh while preserving location privacy.

### 8.1 Geo indexing, cell sharding, and hot cells

- **Alternatives.** Geohash prefixes are simple and cheap but have uneven prefix density and boundary edge cases near the equator and date line. A quadtree adapts to population density but needs global tree maintenance and rebalancing. S2 (and H3) cells are hierarchical, have bounded cover sizes, and support radius/bbox covering with neighbor relationships; S2's spherical geometry and rectangular cell covering fit both point-radius and viewport queries. H3's hexagonal rings are attractive for k-ring traversal; S2 is chosen here for coverer-based bbox support.
- **Chosen mechanics.** Index at S2 level 13 (roughly 1 km cells) with a geohash-5 token for city-level cache keys, and keep a finer frontier when a cell is dense. A cell-to-shard directory maps cells and virtual shard ranges to physical index shards; query covers are built with the S2 region coverer, then expanded to neighbors with an overfetch factor of 2–4×.
- **Query execution.** Candidate retrieval intersects the cell membership list with keyword, category, and attribute postings, applies hard filters, and uses exact Haversine distance for final ranking. Fan-out is bounded by a maximum cell count and per-request deadline; a large radius is rejected or coarsened rather than unbounded.
- **Hot cells.** Per-cell QPS, p99, and fan-out are tracked. A downtown cell or stadium event is split by a finer S2 prefix or hash sub-shard, served by dedicated replicas, and cached for short windows. City-level aggregation is a routing/metrics abstraction, never a single primary shard.
- **Boundaries and pagination.** Cross-cell queries deduplicate by `business_id` during top-k merge; the signed cursor uses `(score, business_id)` tie-breaking. Index updates between pages can cause rare insertions or omissions because there is no global snapshot; the result window is capped, and duplicate-free pages within a request are guaranteed. Consistency churn is bounded by index freshness, not hidden.

### 8.2 Local ranking

- **Two-stage retrieval.** Geo cells plus inverted-index postings produce up to a few hundred candidates per shard, filtered by hard constraints. Ranking then re-scores the merged set and serves the top 20; no global score is precomputed for every possible query.
- **Scoring.** The default blend is $score = w_r r + w_d p + w_s s + w_o o + w_q q$, where $r$ is text/category relevance, $p = e^{-d/\lambda}$ is distance decay, $s = (S + C\bar{r}) / (n + C)$ is a Bayesian-smoothed rating, $o$ is open-now/availability, and $q$ is quality/completeness. Weights and the distance decay scale adapt to city density and query intent: dense downtown searches favor relevance and rating, while sparse areas favor proximity.
- **Open-now and hours.** Open state is evaluated at request time from the cached hours version, timezone, and holiday overrides; it is never a static boolean. Hours updates invalidate the cache by version.
- **Personalization.** Optional signals are limited to explicit preferences, recent saves, and coarse area history with user opt-out. Sensitive visit categories are excluded from profiles, and personalization remains a small weight so a new user sees a reasonable list.
- **Quality and failure behavior.** Offline judgments and online interleaving guard against feedback loops and position bias. If ranking is slow or unavailable, fall back to a precomputed static score plus exact distance; if no results remain, expand within the allowed bound and tell the user, never silently relax filters.
- **Trade-off.** Precomputed top lists are fast but stale and query-blind; fully dynamic scoring is fresher but costs fan-out and ranking latency. Two-stage retrieval bets that candidate generation is cheap enough at 6k QPS and ranking touches only hundreds of rows.

### 8.3 Reviews, rating consistency, and fake-review defense

- **Review lifecycle.** One active review per user and business; edits create versions; helpful votes are idempotent; statuses are pending, published, quarantined, and removed. Pending reviews are excluded from public aggregates. A trusted reviewer publishes immediately; new or risky accounts wait for moderation.
- **Aggregate mechanics.** The aggregate is derived from published reviews. Publishing, editing, deleting, or quarantining a review emits an idempotent delta keyed by review ID and version; sharded counters absorb hot-business contention, and a periodic compaction recomputes the aggregate from the review store. This yields bounded lag (≤ 60 s p95) and a repair path when a delta is lost.
- **Failure behavior.** If the aggregate pipeline stalls, the API serves the last good aggregate and `updated_at`; reconciliation detects drift. A synchronous single-row update was rejected because a popular place can absorb bursts that would serialize on one row and couple review availability to catalog availability.
- **Fake-review defenses.** Risk scoring combines account age and history, device/network reputation, write velocity, text similarity, burst patterns, reviewer–business graphs, and owner/competitor relations. High-risk content is held, not silently published; review bombs rate-limit accounts and trigger queue prioritization. Moderators receive evidence, reason codes, and an appeal path.
- **Legitimate reviews during a wave.** High-trust contributors and established review histories keep an express lane; holds only lengthen the queue for suspicious accounts. Quarantine and removal recompute aggregates and feed ranking quality so abused places cannot retain an inflated score.
- **Privacy and abuse handling.** Review text is scrubbed for PII, doxxing, and threats; reporters and moderators are rate-limited; moderation evidence is restricted and audited. Fraud rules are not exposed in API error messages or client code.

### 8.4 Freshness, owner verification, and location privacy

- **Owner updates.** The business DB commits a new revision, audit record, and outbox event in one transaction; validation checks schema, IANA timezone, category, and hours semantics. Claims require verified domain, phone, or registry evidence; status/name/closure changes may require moderation. The outbox relay publishes ordered per-business events, and the index updater patches the affected documents.
- **Freshness behavior.** Detail uses the committed revision with cache invalidation for read-your-write; search is eventual but closure is also checked read-side so a dead listing disappears before the index catches up. Owner-verified hours posts within 2 minutes p95, and closures within 5 minutes p95; search documents refresh within 5 minutes p95. Stale/unverified listings carry `last_verified_at` and freshness labels.
- **Verification cadence.** Unclaimed listings can be updated by the data team or crowd reports with moderation; claimed listings are re-verified periodically. A high-risk edit does not become visible as fact until approved, and moderation has a reason and audit trail.
- **Location privacy mechanics.** The edge computes a coarse cell immediately and never forwards the raw coordinate into logs. Distance uses the transient coordinate only when the user chose precise mode; the stored query representation is cell-level. Business exact coordinates are encrypted and service-role-only, since in-home businesses can be sensitive too.
- **Distance, deletion, and trade-off.** Displayed distance is rounded, and coarse-origin distances are approximate, reducing trilateration of a user's home. Raw query coordinates have zero retention; coarse logs retain 90 days; deletion requests remove history and trigger review anonymization within 30 days, with audit metadata kept under policy. Coarse cells reduce recall at boundaries, so query expansion plus transient exact distance preserves result quality without persistent precision.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Geo index and shard key | S2 level-13 cells, virtual cell shards, hot-cell splitting by finer cells/hash | Global geohash index or one shard per city | Bounded covers and even fan-out; city shards are too skewed for events and uneven population. Finer cells add directory complexity and overfetch at boundaries. |
| Ranking | Two-stage: geo/text retrieval, then query-time distance/rating/hours blend | Precomputed global top lists | Fresh and query-aware, with ranking limited to hundreds of candidates. Costs more per-query compute and cache pressure than static lists. |
| Rating consistency | Idempotent aggregate deltas, sharded counters, periodic rebuild, ≤ 60 s lag | Synchronous single-row counter update | Keeps review writes and popular listings available; accepts visible lag and requires repair logic. Exact consistency would serialize on hot business rows. |
| Update propagation | Transactional outbox plus async index/cache updates; closure suppression read-side | Synchronous dual-write to DB and search index | Survives broker outages and avoids distributed transactions; detail is read-your-write while search is eventual. A dual-write would lose events on partial failure. |
| Location precision | Edge quantization, coarse default, transient exact only with consent; no raw-coordinate logs | Persist exact coordinates for analytics/personalization | Protects against location inference and breach impact; costs some boundary recall and limits personalization. |

## 9. Distributed Systems Considerations

- **Consistency model.** Business, owner, and review writes are strongly consistent inside their home-region shard; search, caches, and rating aggregates are eventually consistent with explicit SLOs. Closure is a special case: a read-side status check suppresses listings even when the index is behind.
- **CAP/PACELC trade-off.** Search prefers availability and bounded staleness over linearizable reads; writes remain strong per business and are region-bound. During a partition, the system returns labeled stale data rather than unbounded errors, and reconciles via outbox replay.
- **Partitioning and hot cells.** `(s2_cell, business_id)` and virtual shards let hot cells split without moving unrelated data. Popular businesses split review buckets. Cell routing metadata is cached; a stale directory entry is safer than a global lock.
- **Replication and regional home.** Three-AZ quorum replication protects committed writes; cross-region replicas serve reads asynchronously. Business revisions and owner authority make conflicts deterministic; EU residency keeps writes and replicas in-region.
- **Idempotency and delivery.** Idempotency keys guard API writes, while event IDs and review versions guard consumers. At-least-once delivery with per-business ordering, a dead-letter queue, and replayable outbox records covers duplicate and lost-message cases.
- **Backpressure, retries, and circuit breakers.** Search fan-out has per-shard deadlines, retry budgets, and load shedding; retries only occur while the request deadline allows. Each shard/city dependency has a circuit breaker so a slow cell does not exhaust the serving tier.
- **Cache coherence.** Versioned cache keys plus short TTLs handle owner updates and outbox-driven invalidations; negative caching is brief. Servers never depend on a global cache purge, which is itself an outage amplifier.
- **Clocks and ordering.** Open-now uses authoritative server time plus the listing's IANA timezone; review timestamps come from the server. Ordering uses business revision and event sequence, not wall-clock comparisons, so skew does not cause stale data to win.
- **Multi-region and fraud.** Each region reads locally and writes to its home region; failover promotes a warm standby with fencing. Trust and risk scoring run on aggregated, privacy-reduced signals across regions so a fake-review campaign cannot hide behind regional boundaries.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery and consistency caveat |
|---|---|---|---|---|
| App/search service failure | 5xx rate, latency, readiness probes | Some requests fail or race | Load balancer shifts traffic to other AZs/instances; retries with backoff and idempotency | Restart/scale out; no data loss; retried writes deduplicated by idempotency key. |
| Business DB primary failover | Replication lag, health checks, write errors | Brief owner write errors; read freshness may pause | Detail reads from cache; writes queued or retried by clients | Promote a replica; RPO ≤ 5 min; revisions resolve conflicts; read-your-write is best effort during failover. |
| Geo/search index shard failure or corruption | Shard errors, fan-out timeouts, recall alarms | Missing or delayed results in one area | Partial results flagged `degraded`; coarser cover or cached top lists; per-shard circuit breaker | Rebuild the shard from the business DB and replay outbox; other replicas serve reads. Rebuilt data may lag until replay completes. |
| Search-index lag or update backlog | Consumer lag, document freshness, owner-update age | Stale names, attributes, or hours | Detail stays fresh from DB/cache; search serves older docs; closure read-side suppression still applies | Drain with priority for closure events; replay from outbox. Index recovers before cache repair is necessary. |
| Cache failure | Hit ratio collapse, cache error rate | Detail and hot-cell latency rise | Fall back to DB with concurrency limits and circuit breakers; serve fewer rich fields | Warm in order of traffic; no truth is lost, but DB capacity must be sized for a cache-miss storm. |
| Broker or outbox-relay outage | Publish failures, outbox backlog, consumer lag | Search updates and aggregate changes lag | Writes commit locally and stay in the outbox; review publication waits; reads keep the old projection | Replay in order when the broker returns; idempotent consumers prevent double effects. Outbox retention must cover the outage. |
| Network partition | Cross-AZ/region errors, split health checks | Site-local reads may be stale; writes fail if home is unreachable | Serve local replicas with freshness markers; reject writes needing unreachable home region; queue | Heal or fail over with fencing; deduplicate on replay. Do not invent local owner writes or they may conflict. |
| Availability-zone failure | AZ health and error spikes | Capacity drops; latency rises | Traffic drains to surviving AZs; quorum writes continue if 2 of 3 remain | Restore capacity; rebalance replicas; data committed before failure is preserved by quorum. |
| Regional outage | Global health, DNS/traffic steering | Searchers see errors or old data; owners cannot write | Drain traffic to healthy regions; dependency caches serve static data | Promote warm standby; RTO ≤ 30 min, RPO ≤ 5 min; replay outbox and reconcile revisions. Residency may prevent serving EU data elsewhere. |
| Data corruption or bad deploy | Canary error/no-result spikes, checksum mismatch, ranking regression | Wrong results or empty results for a city | Feature-flag rollback or alias swap to prior index; static distance fallback | Blue/green index and DB backups; rebuild from truth. During rebuild, stale results are labeled and cannot be treated as complete. |
| Fake-review wave or moderation flood | Risk-score surge, report rate, queue age | Some legitimate reviews delayed; ratings may shift after cleanup | Hold high-risk reviews, rate-limit suspicious accounts, expose trusted reviews; aggregate excludes held content | Scale moderators, run graph and burst detection, restore wrongly held content, appeal and audit. Deleting without appeal risks mass false positives. |

**Recovery semantics.** The business DB, owner verification records, and published review store are the durable sources of truth. Search indexes, geo membership, caches, and rating aggregates are derived; recovery always replays safe, idempotent events or rebuilds from truth. The explicit consistency caveat is that a rebuild or failover shows bounded stale data until its projection catches up.

## 11. Security & Compliance

- **Authentication and authorization.** OIDC for users, scoped partner API keys, business-scoped owner roles, separate moderator roles, and mTLS/workload identity for internal services. Every owner write verifies resource ownership, preventing cross-owner IDOR; tenant/partner isolation is enforced by scope and routing.
- **Encryption and key management.** TLS in transit, mTLS internally, encryption at rest for DB, object storage, and backups with managed KMS keys; exact business coordinates and location-derived fields sit in restricted tables, with access logged. Secrets rotate and break-glass access is time-bound and audited.
- **Location privacy.** Coarse cells are the default; precise location requires consent; raw query coordinates are not logged. Search history and location deletion are self-service, analytics uses aggregated, thresholded data, and IP addresses are truncated or ephemeral.
- **Review and UGC abuse.** PII scrubbing, report/block flows, rate limits, spam and doxxing detection, escalation for threats to safety, moderator access controls, and appeal records. Moderation evidence is separated from public review content.
- **Fake businesses and ownership.** Ownership claims require evidence; duplicate and identity checks run before approval; high-risk edits are reviewed; re-verification and suspension exist. Photo authenticity and metadata can be additional signals.
- **Scraping and API abuse.** Per-user, per-key, and per-IP quotas, anomaly and bot detection, capped result windows, no bulk-radius export endpoint, signed cursors, partner monitoring, and key rotation. Abuse protections never expose internal fraud rules in errors.
- **Audit and compliance.** Immutable audit records for moderation, ownership, privileged access, and data changes; 7-year retention subject to policy. Retention and deletion follow 30-day grace periods and legal-hold exceptions.
- **Compliance assumption.** GDPR/CCPA-style access, deletion, portability, and EU residency are assumed requirements; specific regulator or sector obligations require legal confirmation. No compliance guarantee is claimed by the design alone.

## 12. Observability & Operations

| SLI | Target | Alert |
|---|---|---|
| Search availability and 5xx rate | ≥ 99.95% availability; 5xx < 0.1% | Fast and slow burn-rate alerts; region failover runbook. |
| Search latency | p95 ≤ 300 ms, p99 ≤ 600 ms | Latency burn-rate; per-cell p99 outlier. |
| No-result rate | ≤ 5% for valid queries within the default radius | 2× the 7-day baseline for a cell/query class; ranking or freshness regression. |
| Geo shard latency and fan-out | Shard p99 ≤ 250 ms; timeouts < 0.5% | Per-cell timeout spike and fan-out amplification alarm. |
| Index freshness | Owner updates ≤ 5 min p95; rating lag ≤ 60 s p95 | Outbox/consumer lag; per-city freshness page. |
| Moderation queue age | High-risk ≤ 15 min; standard ≤ 24 h | Queue-age and risk-backlog alerts; fake-review-wave detection. |
| Ranking quality | CTR/detail conversion no worse than control by > 1% at 95% confidence; offline NDCG guardrail | Experiment guardrail and quality-regression alert. |

Metrics cover RED/USE, per-cell QPS and candidate counts, cache hit ratio, shard timeouts, outbox lag, aggregate reconciliation drift, and fraud signals. Traces carry `request_id`, `query_id`, ranking version, and coarse cell, never raw coordinates or review text. Logs sample query terms and exclude PII; high-cardinality business IDs stay in traces, not metric labels.

Dashboards show global, regional, city, and cell heatmaps, ranking experiments, and moderation health. Runbooks cover hot-cell splits, index rebuilds, regional failover, cache-miss storms, outbox recovery, and moderation floods. Deployments use canaries by region/cell, feature flags for ranking weights and moderation gates, blue/green index aliases, and automated rollback. Capacity checks use load tests at 6k and 12k QPS, game days for AZ/region failure, and restore drills.

## 13. Cost Optimization

- **Search compute and index memory.** Serving 100M searches/day and a 1.7 TB replicated index dominates compute. A target of USD 0.08 per 1,000 searches (about USD 240k/month at 100M searches/day) is protected by edge and cell caching, query-result reuse for cold anonymous queries, and reserved capacity.
- **Storage and retention.** Business DB (≈ 6 TB replicated), reviews (≈ 4.5 TB growing ≈ 1.1 TB/year), and 200 TB of photos. Store older reviews in a cheaper tier after the active window, compress text and media, and archive rather than delete audit data. Map tiles remain outside this design and are CDN-cached.
- **Egress.** Peak search egress is about 180 MB/s before details; CDN offload for photos, compression of JSON, and smaller map payloads reduce the most expensive byte. Anonymous responses can be cached briefly at the edge.
- **Vendor geocoding.** If 10% of searches require a vendor geocode at USD 5 per 1,000 calls, cost is roughly USD 1.5M/month at 100M searches/day. Cache geocodes aggressively, prefer stored place IDs and local suggestions, batch owner/import lookups, and negotiate fallback providers.
- **Operational levers.** Log sampling, cardinality caps, tiered storage, static top-list caches, batching of index updates, and autoscaling to diurnal demand reduce unit cost while accepting more staleness or latency where the product permits it.
- **Unit-cost guardrail.** Track cost per 1,000 searches and per 1,000 review reads by region and city, with budget alerts; cost per unit must stay flat as places and reviews grow 5×.

## 14. Scalability & Evolution

- **10× searches (1B/day, ≈ 58k peak QPS).** Add geo shards and virtual shard ranges, split hot cells, add index replicas, and move to larger cell caches. Precompute top lists for popular category/city combinations and cache anonymous result pages. This stresses cell routing, fan-out cost, and egress before raw CPU.
- **100× searches (10B/day, ≈ 580k peak QPS).** Regional federated search tiers, hierarchy by city/region, local edge execution for map-viewport queries, and approximate/precomputed ranking for common intents. Shard count and connection density become first-order limits; one logical index per continent is not viable.
- **What breaks first.** Hot-cell shards, the cell directory, cache capacity, and egress during city events; next, review aggregate hot businesses, outbox throughput, vendor geocoding quotas, and metadata cardinality. Plan splits and header/edge cache changes before these limits.
- **Evolution path.** New regions and data residency require new home regions and replica pairing; new entity types (hotels, services, delivery merchants) add categories and attributes with additive schema and per-vertical ranking profiles; multi-tenancy adds tenant-scoped indexes and quotas. Re-sharding uses virtual shards, dual reads, backfills by cell, and cursor/index versioning for zero-downtime migrations.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 nearby/bbox search | Search API, geo router, local search index, local ranking | S2 cell cover, keyword/category posting intersection, bounded fan-out, merge/dedupe, two-stage ranking | Geo shard failure; hot cell overload | Load test at 6k/12k QPS, recall/precision eval, shard-kill chaos test |
| FR1 cursor pagination | Search API, local search index | Signed keyset cursor `(score, business_id)`, tie-break, seen-set dedupe, capped result window | Index churn during paging | Pagination test with concurrent owner updates; duplicate-free assertion |
| FR2 detail and open-now | Business cache, business DB, local ranking | Versioned cache-aside, revision fetch, timezone-aware hours evaluation | Cache failure; stale hours | Detail latency SLO test; DST/holiday fixtures; freshness monitor |
| FR3 review writes | Review and rating service, review store | One-active-review constraint, idempotent POST, moderation state machine | Fake-review wave | Fraud simulation, integration tests for duplicate/retry, audit sampling |
| FR3 rating consistency | Review and rating service, rating aggregates | Idempotent deltas, sharded counters, periodic recompute from reviews | Aggregate pipeline lag or corruption | Rating-lag alert; reconcile diff = 0 test; replay drill |
| FR4 owner updates | Owner API, validation/moderation, outbox, business DB | Verified-role check, revision compare, audit + outbox in one transaction | DB failover; broker outage | Authorization tests; freshness SLO; outbox replay test |
| FR5 privacy controls | Edge, search API, audit, deletion pipeline | Edge quantization, no raw-coordinate logging, consent flag, 30-day deletion job | Privacy leak; retention drift | Privacy review, DLP/log scan, deletion audit |
| FR6 moderation | Trust and moderation service, moderation queue, review service | Risk scoring, staged publication, appeals, immutable audit trail | Moderation flood | Queue-age alert; red-team campaign; audit review |
| FR7 changed/closed listings | Outbox, index updater, business DB, search API | Priority closure events, index patch, read-side status suppression | Index update lag | Freshness monitor; closed-listing audit sample |
| FR8 suggestions and geocoding | Geo data/geocoding, search/suggest API | Local prefix index, cached vendor fallback, strict suggestion latency budget | Geocoding vendor outage | Local-fallback failover; suggestion latency/recall benchmark |
| NFR availability and DR | Multi-region serving, warm standby, replication | Active-active reads, home-region writes, backups, event replay | AZ or regional outage | Game day, restore drill, documented failover |
| NFR cost | Edge cache/CDN, storage tiers, event batching | Caching, compression, reserved capacity, sampling, vendor cache | Cost overrun | Unit-cost dashboard and budget forecast |

## 16. Interview Follow-Up Questions

- **Why not shard solely by city or do one shard per city?** City populations and event spikes are wildly uneven, and city boundaries do not align with radii. Uniform S2 cells with virtual shards and hot-cell splitting give bounded fan-out and can absorb a stadium event; cities remain a directory and cache/monitoring tier, not a primary shard key. The cost is directory complexity and boundary overfetch.
- **Why accept up to 60 seconds of rating lag instead of synchronous aggregate updates?** A popular listing can absorb bursts that would serialize on a single aggregate row and couple review availability to catalog availability. The derived aggregate, idempotent deltas, and reconciliation keep availability and provide repair; users see the last good rating with an update timestamp. If the product demands exact counts, serialize per business and accept higher write latency and contention.
- **At 10× searches, what breaks first and how do you respond?** Hot-cell fan-out, cell-directory lookups, cache capacity, and egress fail before raw QPS on the API tier. Respond with finer cell splits, additional replicas, short-lived caching of popular map/category views, precomputed top lists, bounded cell counts, and city-level load shedding. Review aggregate hotspots, outbox throughput, and vendor quotas are the next tier.
- **A fake-review wave hits a popular chain during a holiday; what happens end to end?** Risk scoring sees velocity, graph, and text-similarity signals; suspicious reviews go pending and are excluded from aggregates, while trusted reviewers retain the express lane. The moderation queue prioritizes the wave, accounts are rate-limited, and quarantine/removal emits aggregate corrections after review. Legitimate users may see delayed publication but should not lose access; appeals restore wrongly held content. Production failure: queue overload without prioritized lanes, causing trust collapse and incorrect delistings.
- **A bad ranking or index deploy makes a whole city return no results; what do you do?** Canary detection sees a no-result spike by cell before global rollout. The system rolls back the ranking flag or index alias and serves the previous index or cached top lists; if corruption is confirmed, rebuild from the business DB. Results are labeled degraded while rebuilding. Production failure: a global alias swap without cell-level canaries and rollback.
- **A region fails and data residency forbids serving EU data from the US; what changes?** EU reads must stay in an EU regional pair; only health-driven traffic steering within the allowed geography is possible. Promote the warm EU standby with fencing, replay the outbox, and accept the RTO/RPO. Owner writes may queue; idempotency and revision checks prevent duplicate or out-of-order updates after recovery.
- **How do you delete a user's location and reviews while keeping audits and aggregate counts consistent?** A deletion workflow removes history and raw review content or anonymizes the author within 30 days, emits compensating aggregate deltas, and reindexes affected businesses. Audit records retain privileged-action metadata under legal hold, not deleted user content; logs hold only coarse cells. The trade-off is that historical personalization and some analytics become unavailable.
- **How would you rank a dense city differently from a sparse suburb without special cases?** Learn or tune query/city density profiles from cell density and query intent, adjusting distance decay and relevance/rating weights. Use the same scoring service with configured profiles, validate offline and by city experiments, and keep a distance-based fallback when dense features are missing.
