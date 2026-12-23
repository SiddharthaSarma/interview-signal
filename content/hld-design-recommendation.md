# Real-World Design: Recommendation & Ranking System (Feed / Video / Product Personalization)

## 1. Problem Statement, Actors & Scope

Design the online recommendation and ranking path behind a personalized home feed, short-video feed, or product listing page, at the scale of TikTok, YouTube, Instagram Explore, or Amazon. A request for a user and a surface returns a ranked page of items tailored to the user's history, current context, and catalog signals. The system must merge several candidate sources into a ranked, filtered, diverse page inside a strict latency budget, while providing an experiment platform and a feedback loop that improves models without unsafe, stale, or previously seen content reaching users.

This note is the recommendation serving and learning pipeline, not social-feed storage or follower fan-out (see [News Feed](hld-design-news-feed.md)) and not query-driven relevance or typeahead ([Search Engine](hld-design-search-engine.md), [Autocomplete](hld-design-autocomplete.md)). Recommendations are proactively selected from the catalog for a surface, and the learning loop consumes impressions and interactions as first-class data.

### Actors and stakeholders

| Actor | Goal / responsibility |
|---|---|
| End users | Receive relevant, fresh, non-repetitive recommendations on each surface; control personalization consent and dismiss items. |
| Item creators / merchants | Publish items and metadata; expect new or cold items to become eligible within a defined freshness window. |
| Ranking and ML teams | Own feature definitions, model quality, experiments, retraining, model registry, and offline evaluation. |
| Trust and safety operators | Own blocklists, safety classifiers, policy enforcement, appeal/report handling, and unsafe-content incidents. |
| Platform engineering | Own serving SLOs, capacity, events/feature pipelines, multi-region DR, on-call, and cost. |
| Third parties | Cloud providers, moderation/classifier vendors, identity provider, and privacy regulators (data processors, audit authorities). |

### Core use cases

1. A user opens a feed or product page and receives a personalized ranked page with cursor pagination.
2. A new user (no history) or a new item (no interactions) receives a relevant, non-empty result through cold-start paths.
3. The client reports batched impressions and interactions; retries never double-count engagement.
4. A user hides/blocks a creator or item; the next page excludes it within the freshness target.
5. A product/ranking team launches an A/B test or canary model, watches guardrails, and rolls back.
6. An operator inserts or updates an item and expects embedding/index refresh and candidate eligibility.
7. Serving degrades to popularity, chronological, or a previous model when a dependency fails.

### In scope

- The synchronous recommendation read path: context, candidate retrieval, feature assembly, ranking, re-rank/filter, response.
- Online feature store and event ingestion for impressions, clicks, hides, skips, reports, and completions.
- Candidate sources (popularity, co-visitation, embedding ANN, fresh/exploration) and index building.
- Model registry, experiment/cohort configuration, canary rollout, and fallback policy.
- Safety filters, blocklists, seen-item suppression, diversity rules, and feedback/logging durability.
- Observability, capacity, cost, privacy/consent enforcement, and multi-region DR for the serving path.

### Out of scope

- Follow graph, post storage, media upload/transcoding, and social feed fan-out (covered in [News Feed](hld-design-news-feed.md)).
- Query understanding, inverted-index relevance, and typeahead suggestions.
- Ad auctions, billing/ranking of sponsored inventory, and marketplace transactions.
- Full feature-authoring UI, labeling tooling, and offline experimentation notebooks beyond the pipeline needed to train and publish models.
- Real-time model training from a single user event; retraining remains scheduled/batch with bounded freshness.
- Global active-active writes for the event/feature home region; serving may be active-active read across regions.

### Assumptions and constraints

- **Scale (Assumption):** 100M DAU, 1B recommendation requests/day, about 10 requests per user-day, 1M active items, 4 candidate sources; 800 candidates retrieved and 300 scored per request; 20 items per page and about 30 exposures per request across a session; peak factor 3×.
- **Latency targets (Target):** API p50/p95/p99 ≤ 50/150/300 ms; ranker stage p95 ≤ 40 ms; internal deadline 140 ms before fallback.
- **Feedback targets (Target):** user behavioral features visible to serving p95 ≤ 5 s; item aggregate stats p95 ≤ 5 min; new-item embeddings p95 ≤ 1 h; embeddings refresh p95 ≤ 24 h; seen/block suppression effective ≤ 60 s.
- **Event volume (Assumption):** detailed impression events sampled 1:10, all clicks retained; effective durable log ≈ 3.6B events/day.
- **Deployment (Assumption):** read serving in at least two regions, 3 AZs each; one write-home region for event/feature state with cross-region replication, asynchronous read replicas for serving.
- **Consent (Constraint):** personalization consent and opt-out are checked on every request; a declined or withdrawn user gets non-personalized fallback, not an error.
- **Compliance (Assumption):** GDPR/CCPA-style access, erasure, and opt-out obligations plus internal audit and model-change review; exact regimes are confirmed per market before launch.
- **Catalog constraint (Assumption):** item metadata, embeddings, and features arrive asynchronously from a catalog pipeline; the recommender does not block on catalog write completion.

## 2. Functional Requirements

1. **FR1 (P0) Personalized ranked recommendations.** An authenticated user or anonymous session with a surface and context receives a ranked page of eligible items. **Acceptance:** different users/contexts can produce different orderings; the response meets the latency target and includes `model_version`, experiment assignments, and an opaque cursor; pagination within a 15-minute session snapshot does not repeat items already served.
2. **FR2 (P0) Candidate coverage including cold start.** Results draw from multiple sources (popularity, co-visitation, embedding ANN, fresh) and never depend on one source. **Acceptance:** a new user with no history gets a non-empty page with deterministic popularity/context candidates within 1 s; a published item with zero interactions is eligible for exploration/embedding retrieval within 1 h.
3. **FR3 (P0) Real-time context and feedback influence.** Session/locale/device context affects the current response, and recent user actions (click, hide, skip, report, like) affect subsequent requests. **Acceptance:** a hide or block removes the item/creator from the next page within 60 s; behavioral features reflect an accepted event at p95 ≤ 5 s; context changes are reflected on the next request without requiring a page reload.
4. **FR4 (P0) Safety, seen-item, and diversity filters.** No blocked, unsafe, ineligible, or already-seen item is returned; results satisfy diversity constraints. **Acceptance:** blocked/unsafe items are filtered at and after ranking with zero policy-violating delivery in regression tests; an item seen in the last 7 days is suppressed unless a surface explicitly allows repeats; top-20 pages cap a single creator/category (for example ≤ 2 items) where inventory allows.
5. **FR5 (P0) Fallback with an explicit indicator.** When retrieval, features, or ranking miss deadlines or are unavailable, the API still returns HTTP 200 with valid inventory and `fallback=true`. **Acceptance:** serving returns popularity, chronological, or previous-model results inside the same latency budget; the fallback ratio is measurable; an empty page is returned only when no eligible inventory exists.
6. **FR6 (P0) Idempotent feedback and impression logging.** Clients submit batched impression/click/action events with retries. **Acceptance:** retries with the same `event_id` are de-duplicated for at least a 24 h window and never change engagement counts twice; a valid batch is durably accepted with p95 ≤ 5 s and at-least-once delivery is guaranteed; batch limits (≤ 1,000 events, ≤ 1 MB) are enforced.
7. **FR7 (P1) A/B experiments and cohort targeting.** Operators can define experiments, variants, traffic splits, and targeting layers. **Acceptance:** assignment is deterministic for a user and experiment and sticky across sessions; results are attributable per variant via logs; guardrail breaches trigger automatic pause within 5 min.
8. **FR8 (P1) Recommendation admin: item upsert, model and config control.** Authorized admins can upsert items, publish model versions, and promote/rollback serving config. **Acceptance:** an item upsert returns a job ID and becomes retrievable after index refresh within the stated freshness window; model promotion moves through shadow/canary; rollback to the previous pinned model/config completes within 5 min and emits an audit record.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Recommendation read API | 99.99% monthly (≈4.3 min) with documented fallback responses counting as available | Personalization is the product surface; degraded-but-useful beats an error page. |
| Availability | Admin/experiment/model control API | 99.9% monthly | Control plane changes are infrequent; stronger guarantees cost more than value. |
| Latency | Recommendation API p50/p95/p99 | ≤ 50 / ≤ 150 / ≤ 300 ms at edge | Page rendering must feel immediate; ranking gets a bounded slice of the budget. |
| Latency | Ranker and retrieval stage | Ranker p95 ≤ 40 ms; retrieval p95 ≤ 40 ms; request deadline 140 ms | Stage budgets prevent one slow dependency from consuming the whole request. |
| Throughput | Recommendation QPS | 35k QPS peak, 30% headroom, horizontal scale-out | Must absorb peak without queueing collapse. |
| Throughput | Event ingest | 125k events/s peak, 2.5k batches/s, burst 2× absorbed by buffering | Feedback is a firehose from every client; losses skew training. |
| Scalability | Capacity headroom | 10× traffic without re-architecture; 100× via hierarchical retrieval and regional cells | Avoid a redesign at the next growth step. |
| Durability | Feedback events | At-least-once, 11-nines storage durability after ack, RPO ≤ 5 s in-region | Engagement labels are the training source of truth and must survive broker/sink failure. |
| Durability | Model and config registry | Versioned immutable artifacts; promoted config RPO 0; rollback ≤ 5 min | Bad or lost model configs directly damage users and revenue. |
| Consistency / freshness | Features and feedback | User features p95 ≤ 5 s; item stats ≤ 5 min; embeddings ≤ 24 h (new item ≤ 1 h); hide/block/seen ≤ 60 s; opt-out ≤ 1 s | Freshness drives relevance; safety/consent effects must be effectively immediate. |
| Consistency | Model/config activation | Requests pin one atomic model+feature-signature+config version; cross-pod skew bounded by rollout window | Mixed model versions make quality attribution and fallback ambiguous. |
| Security & privacy | Consent and PII | Consent enforced on 100% of requests; no PII in feature keys, logs, or event payloads; encryption in transit and at rest | Personalization data is sensitive and regulation-bound. |
| Disaster recovery | Regional failover | RTO ≤ 30 min serving, RPO ≤ 5 min events/features; fallback available immediately | Regional outages must degrade gracefully rather than fail globally. |
| Observability | Coverage | 100% requests have stage metrics and correlation IDs; sampled traces, 100% error/slow traces; feature-freshness and skew monitors | Detection of ranking regressions and pipeline lag must be minutes, not days. |
| Cost efficiency | Unit cost | ≤ USD 7 per 1M recommendation requests; serving within approved monthly budget | Ranking compute is the dominant variable cost. |

## 4. Capacity Estimation

### Load and throughput

- **Assumption:** 100M DAU, 1B recommendation requests/day, 20 items/page, ≈30 exposures/request.
- **Derived:** average QPS = 1B / 86,400 ≈ 11,574; **Target** peak factor 3× gives ≈ 34,700 QPS. A 2B-request day doubles this to ≈ 69,400 QPS peak.
- **Derived:** read:write ratio for the product API is 1 recommendation request to 3.6 feedback events, and read:write for the item catalog is very read-heavy; the feedback log is the write-dominant path.
- **Implication:** the API tier is stateless and edge-cached per user for ≤ 30 s; ranking and feature serving, not the API, determine fleet size.

### Candidate and scoring compute

- **Assumption:** 4 candidate sources; 1,000 candidates requested and 800 merged; top 300 scored by the ranker; 20 returned per page.
- **Derived:** ≈ 3.5M item scores/s average; ≈ 10.4M/s peak. Scoring all 1M items would need ≈ 11.6B scores/s average (≈ 34.7B/s peak), over 3,000× more compute.
- **Derived:** 4 × 11.6k ≈ 46k candidate-source queries/s average, ≈ 139k/s peak; the ANN source returns top-200 per request from 1M vectors.
- **Derived:** candidate feature reads ≈ 300 items × 1 KB = 300 KB/request, giving ≈ 3.5 GB/s average and ≈ 10.4 GB/s peak before local-cache reduction (assume 70% served by L1/L2, 30% from origin).
- **Implication:** retrieval must be approximate and quota-balanced; ranking must be a bounded ML workload with its own autoscaling and a claim of 60% target utilization.

### Feedback event volume

- **Derived:** 1B requests × 30 exposures = 30B exposures/day; detailed impressions sampled 1:10 → 3B/day; clicks at 2% of exposures → 0.6B/day; total ≈ 3.6B durable events/day.
- **Derived:** average 41.7k events/s; peak 125k events/s; at 50 events per batch, ≈ 2.5k batches/s peak.
- **Assumption:** average event ≈ 300 B uncompressed, ≈ 120 B compressed; stored and keyed by user for ordering.
- **Implication:** the ingestion tier batches client writes and buffers on the durable stream; a per-request fan-out of individual broker messages would multiply RPC cost by 50×.

### Storage, memory, and bandwidth

| Dataset | Sizing (label) | Per-day / total (derived) |
|---|---|---|
| Feedback events | 3.6B events/day × 300 B raw / 120 B compressed | ≈ 1.08 TB/day raw, ≈ 432 GB/day compressed; 30 days hot ≈ 13 TB; 1 year ≈ 158 TB; archive beyond 1 year |
| User online features | 100M users × 4 KB, 3 replicas | ≈ 400 GB logical, ≈ 1.2 TB replicated in memory |
| User embeddings | 100M × 128 dims × 2 B fp16, 3 replicas | ≈ 25.6 GB logical, ≈ 77 GB replicated |
| Item features and embeddings | 1M × 2 KB features; 1M × 256 dims × 2 B embeddings | ≈ 2 GB features; ≈ 0.5 GB vectors; HNSW × 3 overhead ≈ 1.5 GB per index generation; 3 replicas ≈ 5 GB |
| Item metadata / model registry | 1M rows; tens of models of 100 MB–2 GB | ≈ 2 GB metadata; < 50 GB artifacts |
| Offline feature history | 100M users × 1 KB/day × 365 days | ≈ 36.5 TB/year in the feature lake |
| Recommendation response | 30 items × 350 B + headers | ≈ 12 KB/request → ≈ 12 TB/day egress; ≈ 139 MB/s avg, ≈ 417 MB/s peak |
| Event ingest bandwidth | 1.08 TB/day | ≈ 12.5 MB/s avg, ≈ 37.5 MB/s peak |

### Cost and growth

- **Derived (assumption on unit pricing):** at 0.15 ms CPU per item score, 3.5M scores/s needs ≈ 525 cores at 100%, ≈ 875 cores at 60% target, ≈ 2,625 cores at peak. At USD 0.03 per core-hour this is ≈ USD 19k/month average and ≈ USD 58k/month for committed peak capacity.
- **Derived:** ≈ 10 feature-store nodes at 256 GB each-call-valid memory for 1.2 TB replicated ≈ USD 15k/month; event streaming/storage ≈ USD 5k–8k/month; training/retraining (batch, single-digit models/week) ≈ USD 20k–40k/month. Total serving order of magnitude: USD 120k–200k/month, or ≈ USD 4–7 per 1M requests.
- **Target growth:** 1 year ≈ 1.5× requests; 5 years ≈ 4× requests and ≈ 3× catalog; 10× = 10B requests/day (≈ 347k QPS peak, ≈ 35M scores/s, 10M items, 36B events/day); 100× = 100B requests/day (≈ 3.5M QPS peak, ≈ 350M scores/s, 100M items).
- **Implication:** at 10×, feature-store memory, ranker compute, and event partition count are the first saturating resources; at 100×, single-stage ANN over the whole catalog and cross-region synchronous fan-out are infeasible without hierarchical retrieval and regional cells.

## 5. API Design

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/v1/recommendations` | User session JWT or anonymous session token | Personalized ranked page for a surface and context (implicit user identity). |
| POST | `/v1/events/batch` | User session JWT / device token | Idempotent batched impressions, clicks, hides, skips, reports, completions. |
| POST | `/v1/admin/items:upsert` | Service/admin OAuth with `catalog:write` | Upsert item metadata and trigger embedding/index refresh (async job). |
| POST | `/v1/admin/features:events` | Service mTLS + signed token with `feature:write` | Upsert item/context feature changes from catalog or inventory systems. |
| GET / PUT | `/v1/admin/experiments/{id}` | Admin RBAC (`experiment:admin`) | Create, target, start, pause, or inspect an experiment and cohorts. |
| POST | `/v1/admin/models/{id}:promote` | Admin RBAC with four-eyes approval | Promote a registered model version through shadow/canary/prod or roll back. |
| GET | `/v1/admin/configs/active` | Service/admin token | Read the pinned serving config, model, and feature signature for verification. |

### Core read request and response

```http
GET /v1/recommendations?surface=home_feed&session_id=s-91c2&locale=en-US&cursor=eyJzbjoxfQ&limit=20 HTTP/1.1
Host: rec.example.com
Authorization: Bearer <user or anonymous session JWT>
X-Request-Id: 4b1d2c9e-6f3a-4c1f-9a0e-2d3f4b5a6c7d
```

```json
{
  "items": [
    {"item_id": "it_10231", "rank": 1, "score": 0.91, "reason": "similar_creators", "tracking_token": "tt_ab12"},
    {"item_id": "it_88911", "rank": 2, "score": 0.87, "reason": "popular_region", "tracking_token": "tt_ab13"}
  ],
  "next_cursor": "eyJzbjoyfQ", "fallback": false, "model_version": "ranker-2026-12-01.3",
  "experiments": ["exp_42:v1", "exp_77:control"], "expires_at": "2026-12-23T03:14:00Z"
}
```

### Feedback batch and admin examples

```http
POST /v1/events/batch HTTP/1.1
Authorization: Bearer <token>
Content-Type: application/json

{
  "surface": "home_feed", "session_id": "s-91c2", "request_id": "4b1d2c9e-6f3a-4c1f-9a0e-2d3f4b5a6c7d",
  "events": [
    {"event_id": "ev_01HW1", "type": "impression", "item_id": "it_10231", "position": 1, "client_ts": "2026-12-23T03:12:01Z"},
    {"event_id": "ev_01HW2", "type": "click", "item_id": "it_10231", "position": 1, "client_ts": "2026-12-23T03:12:03Z"}
  ]
}
```

- **Idempotency:** `event_id` is a client-generated UUID; the ingestion tier de-duplicates in a 24 h window and the sink watermark removes replays. Admin item upserts accept `Idempotency-Key`; repeated keys return the original job.
- **Pagination:** opaque cursor encodes snapshot time, surface, and last position; the server never trusts a client-provided offset, and cursor expiry is 15 min. `limit` is capped at 50.
- **Errors and rate limits:** `400 INVALID_ARGUMENT`, `401 UNAUTHENTICATED`, `403 CONSENT_OR_POLICY_DENIED`, `404 ITEM_NOT_FOUND`, `409 VERSION_CONFLICT`, `429 RATE_LIMITED` with `Retry-After`, `500 INTERNAL`, `503 DEPENDENCY_UNAVAILABLE` (only when fallback inventory is also unavailable). Errors are JSON with `code`, `message`, `request_id`, and `retryable`. Recommendation reads allow 20 req/s per user with burst 40; event batches 50 batches/min and 1,000 events/request; admin endpoints 10 req/min; per-tenant quotas apply to catalog/feature services.
- **Caching headers and versioning:** personalized responses use `Cache-Control: private, max-age=0, no-store` at the edge and may be served from an internal per-user cache keyed by `(user, surface, context_hash, model_version, config_version)` for ≤ 30 s; responses include `Vary: Authorization, X-Device-Id` when anonymous. Event batches are never cached. `/v1` is stable and additive; model, experiment, and feature-signature versions are exposed in payloads and recorded in logs rather than in the URL.

## 6. Data Model

| Entity | Key / partition | Replication | Consistency | Lifecycle |
|---|---|---|---|---|
| User features | `user_id`; partition `hash(user) % 64` | 3 AZ + DR | Eventual, last-writer-wins by source event time | Rolling TTL per feature group (1 h–90 d); consent withdraw clears personalized groups |
| Item features | `item_id`; partition `hash(item) % 16` | 3 AZ + DR | Eventual, bounded by 5 min ingest | Refreshed continuously; deleted with item |
| User embeddings | `user_id`; partition `hash(user) % 64` | 3 AZ + DR | Eventual; used as-of request | 90-day TTL after inactivity, recomputed daily |
| Item embeddings + ANN index | `item_id` inside immutable index generation | 3 replicas per shard | Eventually consistent generation swap | Retain current + previous generation for rollback |
| Item metadata | `item_id`; partition `hash(item) % 16` | 3 AZ + DR | Strong read-after-write on primary catalog, async to serving | Soft delete with tombstone; 30-day purge |
| Model registry | `model_id/version`; versioned immutable object | Multi-AZ object store + registry DB | Strong for metadata CAS; artifacts immutable | All versions retained; serving pins active/canary; archived |
| Experiment config | `experiment_id/version`; global config partition | 3 AZ + DR | Strong write with CAS; serving reads pushed version | Ended experiments retained for audit |
| Feedback events | `(event_date, user_bucket)`; ordered by user | Stream 3 AZ; sink 3 AZ | At-least-once; effective dedupe by `event_id` | Hot 30 d, warm to 1 y, archive beyond; user deletion via tombstones |
| Seen-item set | `user_id` + item set | 3 AZ | Eventual, monotonic writes | 7-day TTL |
| User/item blocklists | `user_id` / `item_id` or creator ID | 3 AZ + DR | Read-your-writes per user | Until removed; safety blocklist indefinite under policy |

```sql
CREATE TABLE feedback_events (
  event_date DATE, user_bucket INT, event_id UUID, user_id_hash BIGINT, request_id UUID, item_id BIGINT,
  surface TEXT, event_type TEXT, position INT, model_version TEXT, experiment_id TEXT,
  client_ts TIMESTAMP, ingest_ts TIMESTAMP, properties MAP<TEXT, TEXT>,
  PRIMARY KEY ((event_date, user_bucket), event_id, client_ts)
) WITH CLUSTERING ORDER BY (event_id ASC, client_ts DESC);
```

```text
online_feature_row
  key          entity_id
  feature_group, feature_version, values (compressed map), event_time, expires_at
  write path   event pipeline -> feature store, versioned by feature definition hash
  read path    batch MGET for all request candidates; monotonic merge by event_time
```

- **Sharding:** entity features by consistent hash with independent shard counts for users (64) and items (16); ANN by item shard (for example 8–16 shards per index generation) with scatter-gather reads. Feedback events are partitioned by `(date, user_bucket)` so one user's impressions and clicks land in the same partition and order is preserved.
- **Replication:** synchronous in-region 3-AZ for feature and event durability, asynchronous cross-region for analytics/DR. ANN index generations are replicated per shard; retrieval reads one healthy replica per shard.
- **Consistency model:** features and feedback are eventually consistent with bounded staleness; seen/block/consent effects are made effectively immediate by an invalidation event plus response-time filter; model/config activation is strongly ordered through CAS and version pinning.
- **Schema evolution:** features are additive with versioned definitions and default values; new feature groups dual-write and dark-read, then backfill and cut over. Event schemas are additive with a schema registry; old events remain readable. ANN index rebuilds write a new generation and swap atomically; rollback pins the previous generation.
- **Lifecycle and deletion:** soft-delete item metadata, tombstone it in serving filters immediately, and purge raw events and feature rows per retention policy. Personal data deletion removes/hashes user keys, seen sets, personalized features, and training samples via a deletion manifest; model artifacts are retrained or filtered so deleted users are not memorized.
- **Derived training sets:** offline feature snapshots are point-in-time correct; engagement labels join events on `(request_id, item_id, position)` and use event time, not ingest time.

## 7. High-Level Architecture

```mermaid
flowchart TB
  C["Client (feed, video, product UI)"] -->|"HTTPS recommendation request"| EDGE["Edge / API gateway"]
  EDGE -->|"per-user cache lookup"| PCACHE["Per-user recommendation cache (30s TTL)"]
  PCACHE -->|"cache hit"| EDGE
  EDGE -->|"JWT auth, consent, rate limit"| CTX["Context service"]
  CTX -->|"session, locale, device, user features"| FS["Feature store (online, sharded)"]
  EDGE --> RET["Candidate retrieval service"]
  FS -->|"user embedding and preferences"| RET
  RET -->|"popularity by region/time"| POP["Popularity index"]
  RET -->|"co-visitation candidates"| COV["Co-visitation store"]
  RET -->|"vector ANN top-k"| ANN["ANN embedding index"]
  RET -->|"fresh and cold-start items"| FRESH["Fresh item index"]
  RET --> FEAT["Candidate feature assembly"]
  FEAT --> FS
  FEAT --> RANK["Ranker / model server"]
  RANK -->|"scores and model version"| RR["Re-rank: safety, seen, block, diversity"]
  RR --> EXP["Experiment and policy layer"]
  EXP -->|"200 with fallback flag"| EDGE
  C -.->|"async batched events (impression/click)"| ING["Event ingestion (idempotent)"]
  ING --> BUS["Durable event stream"]
  BUS --> OFP["Online feature pipeline"]
  OFP --> FS
  BUS --> LAKE["Offline feature lake"]
  LAKE --> TRAIN["Training and evaluation pipeline"]
  TRAIN --> REG["Model registry"]
  REG --> CANARY["Canary and A/B controller"]
  CANARY --> RANK
  ADM["Admin control plane"] --> REG
  ADM --> EXP
  ADM --> IDX["Item metadata and index builder"]
  IDX --> ANN
  IDX --> FRESH
  SAFE["Safety and fallback service"] --> RR
  SAFE --> EXP
```

- **Gateway/API and context:** edge terminates TLS, authenticates, enforces consent/rate limits, attaches `request_id`, checks the per-user cache, and orchestrates synchronous stages within 140 ms; the context service derives session, locale, device, surface, and experiment eligibility from online user features.
- **Candidate retrieval and feature assembly:** four sources with independent quotas/timeouts merge into 800 candidates; batch-fetches item/context features for retrieval and stage-2 candidates with request-scoped caches.
- **Ranker, re-rank/filter, and experiment/policy:** the model server scores 300 candidates under a pinned version and feature signature; filters enforce safety, blocklists, seen suppression, eligibility, per-creator/category caps, and diversity; the policy layer assigns variants and checks guardrails.
- **Event ingestion and online feature pipeline:** validates/batches client events, dedupes by `event_id`, and writes user-keyed events to the durable stream as the learning source of truth; windowed aggregation updates online features with bounded freshness (5 s user, 5 min item).
- **Offline lake, training, registry, and canary:** point-in-time snapshots and labels feed scheduled training/evaluation; immutable artifacts, feature signatures, metrics, and approval state live in the registry, and the canary/A-B controller splits traffic with auto-rollback.
- **Admin control plane and index builder:** item upsert, feature events, experiment config, model promotion, config read, and audit; the only writer to registry, index generations (also feeds popularity, co-visitation, and fresh indexes), and experiment configs.
- **Safety/fallback service and per-user cache:** centralized safety decisions and the fallback ladder (popularity, chronological, previous pinned model, cached page); a private 30 s cache keyed by user/surface/context/model/config version, invalidated on safety, consent, and hide events.

### Request flow (synchronous)

1. Client sends `GET /v1/recommendations`; gateway authenticates, checks consent/rate limit, and sets `request_id`.
2. Gateway checks the per-user cache; a valid hit (same model/config/context) returns without downstream calls.
3. Context service loads session/locale/device and user features from the online feature store (p95 target 20 ms).
4. Retrieval fans out to popularity, co-visitation, ANN, and fresh sources under per-source timeouts; merge cap 800.
5. Feature assembly batch-reads candidate features; missing features fall back to defaults and are flagged.
6. Ranker scores the 300 best candidates with the pinned model; if it misses its timeout, the request degrades to the previous model or retrieval order.
7. Re-rank applies safety, blocklist, seen, diversity, and eligibility filters; policy layer applies experiment-specific configuration.
8. Response returns items, cursor, model/config/provenance, experiment assignment, and fallback indicator; cache the filtered response with the same key.

### Event flow (asynchronous)

1. Client batches impressions/clicks and posts to `/v1/events/batch`; failure is retried with the same `event_id`s.
2. Ingestion validates schema and limits, rejects malformed events individually, and deduplicates within 24 h.
3. Events are published keyed by user to the durable stream; an ack means durably buffered, not yet reflected in features.
4. Online feature pipeline processes in event-time windows and writes features to the online store; offline lake consumes the same stream for training/replay.
5. Training pipeline snapshots point-in-time features, trains, evaluates offline, and publishes a candidate model; the canary controller advances traffic after guardrails pass.

### Storage and caching choices

- **Online features and ANN:** sharded in-memory key-value and per-generation vector indexes with TTL and replicas, giving sub-10 ms batch reads and rebuild/swap without in-place mutation; see [databases](hld-databases.md).
- **Durable events and history:** user-keyed partitioned log gives replay and at-least-once delivery ([messaging](hld-messaging.md)), feeding an object-store columnar lake for cheap retention and point-in-time training.
- **Cache, metadata, registry:** a 30 s per-user cache co-located with serving cuts repeat requests with strict invalidation ([caching](hld-caching.md)); a strong-CAS database plus immutable objects holds registry/config audit, with async cross-region replication ([distributed systems](hld-distributed-systems.md)).

## 8. Component Deep Dives

### 8.1 Two-stage retrieval and ranking

Scoring the full 1M-item catalog per request is impossible at the target latency and cost: it requires ≈ 11.6B item scores/s on average versus ≈ 3.5M/s for two-stage scoring, a >3,000× difference. The design therefore separates a cheap high-recall retrieval stage (≈ 800 candidates, milliseconds per source) from an expensive high-precision ranker (300 candidates, a handful of milliseconds per score). The ranker can use rich cross-features only on this shortlist. Retrieval recall is a first-class SLO: if the relevant item is not in the candidate set, no ranking model can recover it. Track recall@800 on labeled request sets from a random sample of production impressions/clicks, not just aggregate CTR.

| Source | Strength | Weakness / failure | Quota and guardrail |
|---|---|---|---|
| Popularity | Cheap, always available, strong cold-start baseline | No personalization, popularity bias, stale/regional mismatch | 200; always-on fallback substrate; refreshed ≤ 5 min, per-region/locale |
| Co-visitation | Captures behavioral affinity, high precision | Needs interaction history; cold items absent; precompute cost | 250; 1–7 day windows; exclude low-support pairs |
| Embedding ANN | Semantic relevance, handles long-tail and cold items with content embeddings | Depends on embedding freshness/quality; recall loss; memory cost | 350; recall@200 ≥ 95% offline; HNSW candidate with IVF-PQ fallback if memory-constrained |
| Fresh/exploration | New items become visible; reduces feedback loop | Low initial CTR; needs exposure budget and safety filters | 200; age-bounded; epsilon exploration and per-item exposure caps |

A source that misses its per-source timeout contributes zero candidates while the rest proceed; merge uses weighted rank and source diversity so one source cannot dominate. Exact nearest-neighbor over 1M vectors is the wrong trade-off at this scale; approximate indexes (HNSW for latency/memory, IVF-PQ when memory is tighter) trade a bounded recall loss for predictable p95. The [search engine](hld-design-search-engine.md) note covers ANN basics; the recommender adds per-source quotas, freshness, and offline recall monitoring.

### 8.2 Feature freshness and online/offline skew

Online features determine today's ranking; offline features build tomorrow's model. If the two compilers or aggregation windows differ, the model trains on distributions it will never see online (training-serving skew). Use one feature-definition registry: a feature has a name, version, owner, entity, computation window, freshness bound, and a single transformation library compiled both to the streaming job and the batch job. Include the feature-definition hash in the model's required feature signature; at activation, the ranker rejects a model whose signature is unavailable rather than silently scoring with defaults.

| Feature class | Freshness target | Source | Skew control |
|---|---|---|---|
| Recent user actions (clicks, hides, skips, dwell) | p95 ≤ 5 s | Online event pipeline | Same windowed aggregation code as batch; parity test on replayed 24 h stream |
| Session context (surface, locale, time bucket) | Request-time | Context service | Deterministic derivation shared by training logs and serving |
| Item aggregate stats (CTR, completion, report rate) | p95 ≤ 5 min | Stream aggregation with late-event handling | Point-in-time snapshots; exclude delayed-label leakage |
| User preferences and embeddings | Daily/hourly refresh | Batch training, online user embedding lookup | Versioned embeddings; ID alignment check |
| New-item content features/embedding | p95 ≤ 1 h | Catalog pipeline | Default vector until ready; no ranking on stale metadata |

Mitigations for skew: log the exact feature values used at serving with the request (sampled) and compare distributions against the training snapshot; maintain an online shadow scorer against a batch snapshot; reject models with mismatched signatures; and run a daily backfill that recomputes features from the durable event log. For very fresh events, prefer approximate counters with bounded error and state the freshness bound; freshness is a target with monitoring, not a guarantee of instantaneous consistency.

### 8.3 Feedback loops, cold start, diversity, and guardrails

Impressions are selected by the current ranker, so logged engagement is not an unbiased sample. A model trained naively on its own top-ranked items compounds popularity bias and filter bubbles. Mitigations: position-bias correction or inverse propensity weighting using exploration logs; reserving a small exploration quota (for example 1–5%) with randomized insertion; maintaining a content-feature embedding path so new items are retrievable without interactions; and evaluating off-policy/offline metrics before promotion. Cold-start users get a context-based page (locale, surface, onboarding) plus popularity and exploration; after the first interactions, behavioral features progressively take over at the 5 s target.

Diversity and safety sit around the ranker rather than inside its score alone: pre-filters remove blocked/ineligible/unsafe items before scoring (cheaper, fewer policy violations), and post-filters enforce seen suppression, per-creator/category caps, and freshness before response; safety policy can also force-remove an item from an already-built page. Add a user-visible feedback affordance ("hide", "not interested", "report") that enters the same event pipeline and invalidates seen/block state within 60 s. Guardrail metrics — report rate, hide rate, unsafe-content rate, instant-skip rate, completion, and satisfaction surveys where available — run per experiment and per surface; breach thresholds pause the variant automatically and can trigger a model rollback. Long-term metrics (retention, session success) lag by days; use short-horizon proxies with explicit uncertainty and avoid declaring a win on a one-day CTR lift.

### 8.4 A/B, model rollout, fallback, and latency/cost

Experiments use layered deterministic assignment: `bucket = hash(salt, experiment_id, user_id) % 1000`, sticky for the experiment duration, with mutually exclusive layers to prevent conflicting configs. Exposure and outcomes are stored with `request_id`, `model_version`, and `experiment_id` so analysis can join impressions and clicks without heuristics. Multi-armed bandits are acceptable only for low-risk surfaces with guardrails; a standard A/B test with sequential monitoring is the default for ranking-model changes.

Model rollout is a separate pipeline from feature/experiment rollout: register immutable artifact + feature signature + evaluation report → shadow traffic → canary 1% → 10% → 50% → 100%, with auto-rollback when guardrails (error rate, p99, hide/report rate, safety rate) breach. Serving pins a whole config bundle (model, feature signature, policy flags, fallback model) by version; each request records the version it used, so mixed pods are visible but harmless. The fallback ladder is evaluated in order: previous pinned model with current safety filters → popularity/chronological with filters → last valid per-user cached page (only if within freshness and consent). The response always reports which rung was used.

| Stage (synchronous) | p50 budget | p95 budget | Timeout / fallback |
|---|---|---|---|
| Edge auth, consent, rate limit | 3 ms | 8 ms | Fail closed for auth; fallback for consent denial |
| Per-user cache lookup | 2 ms | 5 ms | Miss path continues |
| Context + user feature read | 8 ms | 20 ms | Defaults + popularity |
| Candidate retrieval (4 sources) | 15 ms | 40 ms | Drop slow source; continue with others |
| Candidate feature assembly | 8 ms | 20 ms | Feature defaults with flag |
| Ranker | 15 ms | 40 ms | Previous model → retrieval order |
| Re-rank, safety, diversity, experiment | 4 ms | 10 ms | Safety filter must run; skip non-critical polish |
| Serialize + edge overhead | 3 ms | 7 ms | — |
| **Total** | **≈ 50 ms** | **≈ 140–150 ms** | Request deadline 140 ms; p99 ≤ 300 ms via edge retry/shed |

Cost follows the same budgets: retrieval is cheap CPU and memory, the ranker is the dominant variable cost, and feature reads scale with candidates scored. The defended trade-off is to shrink the ranker shortlist at peak (for example 300 → 200) and widen retrieval quotas only if recall monitoring supports it, rather than failing requests. GPU inference helps when the model is large enough to beat its batching latency floor; a CPU ranker with small trees/embeddings remains simpler and cheaper for the median request.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Catalog scoring strategy | Two-stage retrieve-then-rank (800 → 300) | Score all 1M items per request | >3,000× compute savings; needs recall@800 monitoring and candidate-source quality. Full scoring is viable only for tiny catalogs or offline batch. |
| Candidate retrieval | Four sources with quotas and per-source timeouts | Single ANN source | Covers cold start, behavioral affinity, and freshness; more operational complexity and duplicate merging. Single ANN is simpler but brittle when embeddings or history are missing. |
| Vector index | HNSW in memory per shard/generation, IVF-PQ as memory fallback | Exact nearest neighbor | Predictable p95 at 1M+ items; bounded recall loss. Exact search grows linearly and blows the latency budget; IVF-PQ halves memory but needs tuning every rebuild. |
| Feature architecture | Shared online/batch feature definitions with versioned signatures and streaming freshness | Separate ad-hoc online and offline code | Prevents training-serving skew and silent defaulting; upfront platform investment. Separate code is faster to ship but drifts and causes quality regressions. |
| Event delivery | At-least-once log keyed by user with idempotent dedupe | Exactly-once delivery claim | Exactly-once end-to-end across client, broker, and sinks is not achievable without transactional side effects on every hop; at-least-once plus event IDs and bounded dedupe windows is honest and testable. |
| Model rollout | Shadow → canary → progressive traffic with auto-rollback and pinned previous version | Global cutover or blue-green only | Limits blast radius and gives quality evidence; slower promotion. Global cutover is faster but a bad model reaches all users at once. |
| Cache policy | 30 s per-user cache, invalidated by safety/consent/hide, not shared across users | No cache or shared CDN cache | Cuts repeat-request load; slight staleness bounded by 30 s. Shared caching risks cross-user leakage and violates privacy. |
| Fallback ordering | Previous model → popularity/chronological → last valid cached page | Fail with 503 | Preserves the product surface; fallback quality is lower and quality metrics must be segmented. Errors are simpler but unacceptable for the main feed. |

## 9. Distributed Systems Considerations

- **Eventual feature and feedback consistency:** features lag events by seconds to minutes. Serving must not assume read-your-writes on engagement; only consent, hide, block, and seen suppression are forced to effective immediacy via invalidation and response-time filtering. State the freshness SLO and alert when the pipeline watermark falls behind.
- **Idempotent event logging:** `event_id` dedupe (24 h at ingest, longer at the sink) plus deterministic aggregation keys; no exactly-once claim. A crash after ack but before feature update causes replay, which dedupe absorbs; a crash before ack causes the client to retry the same IDs.
- **Ordering and partitioning by user:** key events by user (or user hash + day) so a user's impressions and clicks share a partition and attribution order; avoid keying by item, which creates hot partitions for popular items and breaks per-user windows. Event-time windows with watermarks handle late events up to 72 h (archive/backfill path for older events).
- **Sharded candidate/feature index:** consistent hashing spreads 1,000-item reads and 100M user keys across shards; shard count drives fan-out, memory, and rebalance cost. Read from one healthy replica per shard, hedge only idempotent retrieval calls, and return partial candidates only when coverage stays above a minimum; a single slow shard must not set the request p99.
- **Fan-out latency:** retrieval fan-out to 8–16 shards plus four sources amplifies tail latency. Per-call deadlines, bounded retries (one hedged attempt), and cacheable hot sources (popularity, fresh) cap worst-case latency; the merge stage ignores a late shard rather than waiting.
- **Backpressure:** admission control at the gateway, priority classes (user-facing reads > feedback ingest > exploration/analytics), bounded queues, and shedding exploration first. Event batches are buffered on the client and on the broker; when lag exceeds thresholds, serving stops waiting for fresh features and relies on bounded-staleness values with a guard.
- **Retries and circuit breakers:** each dependency has a timeout, a circuit breaker, and jittered exponential backoff with cap; retries carry idempotency keys for reads/writes where applicable. Breaker-open transitions route to fallback and are alerted on; retry storms from clients are prevented by server-side rate limiting and `Retry-After`.
- **Model/feature rollout consistency:** activation is CAS-ordered in the registry; serving pulls/pushes versioned bundles and pins one per request. Dual-read/dark-launch lets the new model run beside the old before its features are required; old feature versions are retained through the rollout window. Feature-schema changes and model changes must be staged so no active model reads a removed feature group.
- **Cache invalidation:** per-user cache keys include model/config/context version and a safety epoch; hide/block/opt-out events bump the affected user's epoch or delete the entry. Cached pages are re-filtered against the current safety blocklist before return, since safety propagation cannot rely on cache expiry.
- **Privacy and consent:** serving reads consent state on every path, including cache hits; opt-out versions the cache key and disables personalized sources. Deletion tombstones propagate to feature keys, seen sets, and training manifests; deletion through the event log is acknowledged as asynchronous within the stated target.
- **No exactly-once:** event loss (at-least-once), duplicate aggregation (bounded by dedupe), and stale features (bounded by freshness target) are the failure modes; each has a metric, an alert, and a replay/backfill mechanism. Consistency claims are bounded, not absolute.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / consistency caveat |
|---|---|---|---|---|
| API/gateway instance failure | Health checks, 5xx rate, load-balancer ejection | Brief failed requests on that instance | Other instances absorb traffic; gateway retries only idempotent GETs | Autoscaling replaces the instance; in-flight requests fail and client retries with same request ID |
| Per-user cache failure | Cache miss ratio jump, error rate, latency rise | Slower responses, more origin load | Bypass cache and serve from feature store/ranker; no correctness loss | Cache warms from origin; personalize at cost, watch ranker capacity |
| Feature store shard down | Per-shard read errors, timeout, lag | Some candidates lose features | Use versioned defaults, reduce shortlist, or use popularity fallback for affected users | Fail over replica; backfill from event log; defaults must not silently become training features |
| Candidate/ANN index unavailable or corrupt | Recall monitoring, index health, retrieval timeout | Missing long-tail/co-visit candidates | Drop source; use popularity/fresh only, flag degraded retrieval; cache previous candidates briefly | Rebuild/swap to previous index generation; replay index build from item metadata/embeddings; recall gap measured |
| Ranker/model server failure | Stage error/latency SLO, model load errors | Lower-precision page | Previous pinned model or retrieval order with safety filters; `fallback=true` | Restart/replace pods; auto-rollback if new model caused it; quality segmented by fallback flag |
| Model registry/unavailable control plane | Config fetch failure, stale version, promote errors | No new rollout; serving unaffected if pinned config cached | Serving keeps last-known-good pinned bundle; admin writes fail | Restore registry from replicated metadata; artifacts are immutable for replay; no silent drift |
| Event broker failure | Broker errors, producer retry/lag, consumer lag | Feedback freshness lags; logged events delayed | Buffer at ingestion/disk with bounded queue; other serving continues from stale features; shed sampling | Replay from spool once healthy; dedupe absorbs duplicates; watermark alert tells when features are stale |
| Event log/DB failover | Replica lag, write failures, leader changes | No event writes briefly; feature/offline lag | Producers retry; API still serves; client retries batches with same IDs | Promote replica in 3-AZ; reconcile sink counts against stream offsets; at-least-once may duplicate, dedupe handles |
| Network partition | Inter-AZ/region health, retry/breaker spikes | Latency spikes, partial feature/candidate fan-out | Serve with local/regional state; drop unreachable sources; fallback when coverage too low | Retries heal; reconcile features/events after partition; check for divergent config versions before resuming |
| AZ failure | Multi-AZ health, capacity loss, error spikes | Brief errors during failover | Surviving AZs serve with reduced headroom; autoscale; fallback thresholds stay same | Rebuild/replicate in the lost AZ; verify replica consistency and index generations; capacity game-day before relying |
| Region outage | Regional probes, DNS/traffic steering, error rate | Users in region must fail over | Steering to healthy region with regional models/features; non-personalized fallback if model/features absent | RTO ≤ 30 min, RPO ≤ 5 min events/features; replay from replicated log; regional model quality may differ until retrained |
| Data corruption | Checksums, schema/quality monitors, sudden metric/alert changes | Wrong items, wrong features, or broken training labels | Quarantine affected partition/generation, serve from previous generation, restrict admin; block bad events | Restore from snapshots/log replay; identify source (client, pipeline, catalog); rebuild embeddings/features; add validation at write and read |
| Bad model or config deploy | Canary guardrail alerts, error/latency/safety/CTR deltas | Unsafe or poor recommendations for affected traffic | Auto-rollback to previous pinned bundle within 5 min; hold traffic; safety post-filter remains active | Rollback is fast because artifacts/features are retained; post-mortem with evaluation report and training-set review; record canary decision in audit |
| Feature pipeline lag | Watermark lag, freshness dashboards, accuracy drift | Stale personalization, weaker session relevance | Bounded staleness; guard degrades features older than threshold; still serve | Catch-up/backfill from durable stream; replay limited per partition; target assumes late events up to 72 h |

Recovery semantics: the feedback stream is the durable source of truth for learning data; the feature store is a derived, rebuildable cache of state; the model/config registry plus item metadata/catalog are the durable control-plane sources. Repairs are idempotent (replay with event IDs, rebuild-and-swap index generations, retrain/reset a feature group), and every degraded path reports `fallback=true` or a quality degradation label so offline analysis does not treat degraded exposure as normal training data.

## 11. Security & Compliance

- **AuthN/AuthZ:** end users authenticate with an OIDC/OAuth2 session JWT; anonymous sessions use short-lived signed tokens scoped to a device/session. Admin/catalog/feature APIs require service identity (mTLS plus short-lived signed tokens) and RBAC (`recommendations:read`, `events:write`, `catalog:write`, `experiment:admin`, `model:promote`), enforced at the gateway and service boundary. Model promotion and policy/blocklist changes require four-eyes approval and are recorded in the audit log.
- **Consent and personalization opt-out:** consent state (personalization allowed/denied, analytics allowed, per-jurisdiction flags) is read on every request, including cache hits. Denied or withdrawn users receive a non-personalized surface using popularity/chronological inventory with no user-profile feature reads; the cache key includes consent epoch. Opt-out effects target ≤ 1 s at serving and are visible in the response mode.
- **PII and feature access:** features use internal, non-PII identifiers; raw email/phone/name/device identifiers stay in the identity system and are never copied into feature keys, event payloads, or logs. Sensitive attributes are prohibited as features unless a documented legal review permits them, and are least-privilege gated. Event payloads carry item IDs, positions, timestamps, and model/experiment IDs only.
- **Product/tenant isolation:** each product surface or tenant gets namespaced catalogs, model versions, feature groups, and experiment layers; cross-tenant feature reads and candidate pools are denied by scoping keys and access policy. Internal feature/event APIs are reachable only inside the service mesh with mTLS, not from the public edge.
- **Encryption and secrets:** TLS 1.2+ in transit, mTLS for service-to-service, AES-256 at rest for feature stores, event lake, and model artifacts; keys in a managed KMS with rotation and per-environment separation. Model artifact download is signed and verified by digest; registry writes require signing/approval.
- **Abuse, bots, and fake feedback:** per-user/device rate limits, device attestation for high-value actions, anomaly detection on engagement spikes, and duplicate `event_id` rejection. Bot/farmed signals are filtered or down-weighted before training and are excluded from experiment metrics; safety/trust operators can quarantine accounts or item IDs and blocklist creators.
- **Content safety and moderation:** safety classifiers, blocklists, and policy versions gate candidates pre- and post-ranking; unsafe items are excluded even if a model scores them highly. Trust operators can force-remove items/users and bump the safety epoch; delivery of removed content targets ≤ 60 s through caches, candidates, and response filters. Report/appeal flow is out of scope for ML but its outcomes feed blocklists and training labels.
- **Retention, deletion, and audit:** raw detailed events retained 30 days hot, up to 1 year warm/archive (assumption), and deletion requests propagate tombstones to features, seen sets, event samples, and training manifests within 30 days; hashed keys are not treated as anonymized when re-identification is possible. Admin actions, model promotions, experiment changes, and guardrail auto-pauses are immutable-audited (1–7 years per policy assumption). Compliance regimes (GDPR/CCPA-style erasure/access, regional consent, audit) are organizational assumptions to confirm per launch market; see [security fundamentals](hld-security.md).

## 12. Observability & Operations

- **SLIs/SLOs:** availability (non-5xx with valid body, fallback counted as available), per-stage p50/p95/p99 latency, error rate, fallback rate, event acceptance latency and error ratio, feature freshness watermark lag (user/item), seen/block/consent effect latency, experiment guardrail metrics. Example alerts: recommendation error-budget burn (2% of monthly budget in 1 h), ranker p95 > 60 ms for 5 min, fallback rate > 2% for 5 min, feature pipeline lag > 30 s, ANN recall monitor drop, guardrail breach or auto-pause.
- **Metrics:** stage histograms labeled by surface, region, model version, experiment ID, and fallback rung (bounded cardinality, no user IDs); QPS and queue depth; source timeout rates; memory/CPU of feature and ranker fleets; event dedupe ratio, consumer lag, watermark lag; training/eval metrics and data-quality checks. Quality metrics (CTR, completion, hide/report rate, safety rate, satisfaction) are per model/experiment and segmented by fallback.
- **Logs and traces:** structured logs with `request_id`, `model_version`, `config_version`, experiment IDs, fallback rung, and error code; no user PII. W3C trace context propagated edge → context → retrieval → features → ranker → response, with spans per stage and per source. Sampling: 0.1–1% of successful requests plus 100% of errors and slow traces; tail-sampling keeps the long tail without storing every request.
- **Dashboards:** serving golden signals, latency budget/waterfall per stage, retrieval source health and recall, ranker capacity and model versions, feature freshness/skew, event pipeline lag, experiment/guardrail scorecards, cost per 1M requests. Dashboards link to runbooks.
- **Runbooks and drills:** ranker down/rollback, fallback ladder validation, index rebuild/swap, event replay/backfill, feature pipeline catch-up, consent leak response, regional failover, capacity game day. Rollback and fallback paths require quarterly drills and a validation test that deliberately fails each stage.
- **Suite of validation:** unit tests for filters and invariants (no seen/blocked/unsafe items), contract tests for feature signatures, golden-request replay tests for model versions, load tests at 1.2× peak, chaos drills for timeout/partition, privacy tests for opt-out, and an evaluation gate on every model promotion (offline metric + guardrail plan + rollback target). See [observability notes](hld-design-observability.md).
- **Operations practice:** canary with auto-rollback, feature flags for retrieval/source and experiment toggles, 30% peak headroom, capacity checks before catalog growth or model size changes, and incident review that separates serving defects from pipeline/data defects. On-call owns the serving SLO; a data-quality owner is paged for pipeline/feature issues.

## 13. Cost Optimization

- **Major cost drivers:** ranker CPU/GPU (≈ USD 19k–58k/month in the capacity model), feature-store memory and read fan-out (≈ USD 15k/month), event streaming/storage and offline feature lake, ANN index memory and rebuild compute, model training, egress/API traffic, and logging cardinality. Training and evaluation can exceed serving cost when models are frequent; budget it per retrain cadence.
- **Compute levers:** two-stage retrieval limits ranker scoring to the top 300 of 800; per-source quotas and early termination reduce retrieval queries; small tree/embedding models on CPU beat GPU when GPU batching latency underutilizes at peak; quantize embeddings (fp16/int8), distil heavy rankers, and batch/coalesce requests where the latency budget allows. Scale the shortlist down during peak before failing requests.
- **Feature and index levers:** serve hot feature groups from local L1/L2 caches; avoid fetching item features for candidates that will be filtered (pre-filter safety/blocklist first); co-locate store and ranker; use compressed feature blocks and memory-efficient vector indexes (IVF-PQ) when memory, not recall, is the constraint; rebuild ANN incrementally or on a schedule instead of per update.
- **Event and storage levers:** sample detailed impressions 1:10, batch client events, compress (≈ 60% reduction versus raw estimate), tier hot 30-day storage → warm/archive object storage, drop redundant properties, and avoid storing individual raw impressions longer than the model/eval window requires. Aggregate counters for long-horizon analytics.
- **Caching and capacity levers:** the 30 s per-user cache reduces repeat origin loads; cache popular/fresh candidate lists and item features; reserved/savings capacity for steady ranker and feature nodes, spot capacity for retraining and index rebuild; use the 30% headroom target rather than peak-sized fleets. Egress is reduced by returning minimal metadata and fetching item cards separately where the client supports it.
- **Accepted trade-offs:** tolerate 5 min item-feature staleness to avoid per-event item updates; sample impressions to cut storage/ingest while retaining unbiased click attribution; accept a bounded recall loss with approximate ANN; pay for a previous model/index generation during rollout in exchange for ≤ 5 min rollback. Re-evaluate unit cost (target ≤ USD 7 per 1M requests) monthly and tie quality regressions to fallback/experiment telemetry so savings do not silently degrade the product.

## 14. Scalability & Evolution

- **At 10× (10B requests/day, ≈ 347k QPS peak, ≈ 35M scores/s, 10M items, 36B events/day):** the ranker fleet, feature-store memory (≈ 12 TB replicated), and event partition count saturate first. Mitigate with finer feature shards and read replicas, regional cells with independent rankers/event streams, more candidate-source shards, a smaller default shortlist with a quality-tiered path, and GPU or batching for the ranker. ANN recall at 10M items may need two-level retrieval (coarse clusters then per-cluster indexes) and scheduled rebuilds; event storage grows to ≈ 1.3 TB/day compressed with tiering mandatory.
- **At 100× (100B requests/day, ≈ 3.5M QPS peak, ≈ 350M scores/s, 100M items):** single-stage ANN across the catalog and cross-region synchronous feature reads are infeasible. Use a hierarchical retriever (high-level embedding clusters → candidate shards), aggressive distillation/quantization, per-region feature stores with regional models, and a cell-based architecture where each cell owns a slice of users and can fail independently. Feedback ingestion needs regional streams and a sampled/aggregated representation for most analytics; training uses stratified samples rather than the full event firehose. Model rollout becomes fleet-wide orchestration with staged regional waves.
- **What breaks first, in order:** (1) feature-store memory and read fan-out; (2) ranker compute and the latency budget at peak; (3) event hot partitions and pipeline lag; (4) ANN rebuild time growing with catalog size; (5) control-plane config propagation and experiment assignment at millions of QPS (use consistent hashing and cached assignment tables); (6) cross-region replication of feature state.
- **Growth/evolution path:** add surfaces/tenants with namespaced configs and models, not a shared global model; move to incremental index updates plus periodic rebuilds; expand regions with read-only serving replicas first, then active-active cells; re-shard features/indexes by adding shard counts in a new generation and swapping; migrate models via registry versions with attributed rollouts; backfill new features from the durable event log before requiring them in a model. Keep archive/export contracts for the event lake so training can be reproduced after sharding changes.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 Personalized ranked page | Retrieval → feature assembly → ranker → re-rank / API gateway | Two-stage 800→300 scoring with pinned model/feature signature; cursor snapshot for pagination | Ranker or index unavailable; bad model deploy | Load test at 1.2× peak for p95; A/B quality review; pagination-snapshot test |
| FR2 Candidate coverage and cold start | Fresh index, ANN, retrieval merge, exploration policy | Four source quotas; content embeddings for new items; new-user popularity/context defaults; exploration exposure | Empty candidates for new users/items | New-user/new-item cohort dashboards; candidate-source coverage test; recall@800 monitor |
| FR3 Real-time context and feedback | Event ingestion, event stream, online feature pipeline, context service | User-keyed events, 5 s windowed features, invalidation for hide/block, request-time context | Feature pipeline lag | Freshness watermark alert; replay parity test; end-to-end hide-to-next-page test |
| FR4 Safety, seen, and diversity filters | Safety service, re-rank/filter, seen set, blocklists, response filter | Pre- and post-rank policy filters; 7-day seen TTL; per-creator/category caps; safety epoch and cache invalidation | Safety propagation delay; cache serving removed items | Policy regression suite; red-team/adversarial test; delivery audit against blocklist |
| FR5 Fallback with indicator | Fallback service, previous model, popularity/chronological sources, per-user cache | Ordered ladder; deadline propagation; `fallback=true`; quality segmentation by rung | Dependency timeout or outage | Chaos drill failing each stage; fallback-ratio dashboard; synthetic outage test |
| FR6 Idempotent feedback logging | Event ingestion, durable stream, sink | Client event IDs, 24 h dedupe, batching, at-least-once ack, replay | Broker/database failover causing replays | Duplicate-delivery test; broker failover drill; event-count reconciliation against partitions |
| FR7 A/B experiments and cohorts | Experiment/policy layer, assignment controller, event logs | Deterministic hash assignment, sticky cohorts, layered experiments, guardrail auto-pause | Guardrail breach or bad experiment config | Assignment-determinism test; auto-pause drill; exposure/variant attribution validation |
| FR8 Item, model, and config admin | Admin control plane, registry, index builder, canary controller | Idempotent item upsert jobs; immutable model versions; four-eyes promotion; pinned config bundles | Bad deploy or version skew | Canary/rollback drill; audit-log review; index-generation swap test |
| NFR availability 99.99% | Gateway, multi-AZ serving, fallback ladder | Multi-AZ replicas, health checks, load shedding, fallback counted as available | AZ or region outage | AZ failure game day; monthly error-budget review |
| NFR latency p95/p99 | Per-stage deadlines, retrieval cache, stage budgets | Per-dependency timeouts, partial candidate tolerance, ranker shortlist cap, edge caching | Slow shard or ranker | Latency waterfall dashboard; tail-latency load test; production trace sample review |
| NFR feature freshness and skew | Online feature pipeline, feature registry, batch training pipeline | Shared feature definitions with version hashes, parity tests, point-in-time snapshots, replay backfill | Online/offline skew or pipeline lag | Daily parity test; sampled serving-vs-training distribution check; model signature gate |
| NFR privacy, consent, and deletion | Consent-aware gateway, opt-out-mode serving, deletion/tombstone pipeline, audit log | Consent on every request including cache hits; non-personalized fallback; tombstones to features/events/manifests | Wrongful personalization or failed deletion | Privacy test suite for opt-out and deletion; cache-hit consent test; audit sampling |
| NFR DR (RTO/RPO) | Regional read replicas, replicated event log/feature store, registry backups | Async cross-region replication; failover steering; replay/backfill; pinned previous model | Region outage or corrupted state | Regional failover drill with measurement; backup restore test; RPO/RTO review |
| NFR cost efficiency | Ranker/feature scaling, cache, sampling, tiering | Two-stage scoring, per-user cache, 1:10 impression sampling, compressed/tiered events, reserved capacity | Cost overrun at growth or model change | Monthly unit-cost dashboard; cost-per-1M-requests alert; capacity/cost review before model promotion |

## 16. Interview Follow-Up Questions

1. **Trade-off: should you rank 300 candidates or 1,000 for better quality?** Ranking 1,000 raises score compute ~3.3× and feature reads proportionally, likely breaking the p95 budget unless the model is distilled or run on stronger hardware. The right reasoning is to measure recall@800 and marginal quality (offline NDCG, online guardrailed A/B) versus the cost of the extra shortlist; most systems win more from better retrieval recall and feature freshness than from rescoring deep into a weak candidate tail. Offer a peak-time adaptive shortlist with explicit quality monitoring rather than a fixed, unbounded ranker.

2. **Trade-off: real-time behavioral features versus batch features?** Real-time features capture session intent and hide/skip reactions within seconds and are essential for feed surfaces, but they push toward streaming aggregation, dedupe windows, late-event handling, and feature-store read load. Batch features are cheaper and more stable but lag by hours and can flatten in-session relevance. Use a tiered design: a small set of tightly bounded, high-value real-time features (last actions, session counters) and batch for long-horizon preferences and embeddings; enforce shared definitions and parity tests so the split does not reintroduce skew.

3. **Production failure: the event pipeline is 30 minutes behind and CTR drops.** The watermark-lag alert fires; serving is still available but features are stale. Immediately check whether the lag is broker, consumer, or sink, keep serving with bounded-staleness guards, and degrade personalization flags if stale features exceed their per-feature thresholds. After the pipeline recovers, replay from the durable stream with event IDs and dedupe, verify feature counts against event counts, and segment the incident window out of training labels. The design prevents a total outage, but it does not prevent a measurable quality drop; post-incident, add backpressure isolation between real-time and analytics consumers.

4. **Production failure: a new model is deployed and unsafe or low-quality items reach users.** The canary guardrail should catch error/latency/safety/hide-rate breaches and auto-rollback within 5 minutes; safety post-filters and the response-time safety epoch remain active even during the bad model's traffic. If the breach was a safety-policy regression rather than model quality, bump the safety epoch and invalidate per-user caches immediately. Root cause the training data or feature-signature mismatch, exclude the canary window from training, and require a replay/evaluation gate before re-promotion.

5. **What changes at 10× and 100× growth?** At 10× the first limits are feature-store memory, ranker compute, and event partition count; expect regional cells, a smaller default shortlist, and cheaper retrieval/index options. At 100×, hierarchical retrieval over 100M items, heavy distillation/quantization, regional models, sampled analytics, and stage-wise rollout orchestration are required. The architecture should make shard counts, model versions, and cell boundaries configuration, not code, so growth is a migration with generation swaps and backfills rather than a rewrite.

6. **How do you handle privacy deletion or opt-out when events and features are spread across stores?** Opt-out is a serving-time policy implemented first: read consent on every request and cache-hit, switch to non-personalized fallback, and version/invalidate cache entries. Deletion is asynchronous: a deletion job writes tombstones to feature keys, seen sets, event partitions, and training manifests; downstream training excludes tombstoned users or retrains without them. Verify with an access/deletion test, monitor tombstones to zero, and state the bounded completion target (for example 30 days) rather than claiming instant deletion from every derived artifact.

7. **What if a +2% CTR experiment reduces long-term satisfaction or increases reports?** Treat CTR as a proxy, not the objective. Require guardrail metrics (hide/report rate, unsafe rate, instant skips, completion, satisfaction surveys) and long-horizon holdouts; a variant that wins on CTR but fails a guardrail does not ship. Use longer-running holdout cohorts to estimate retention effects, correct for position bias and novelty effects, and prefer a smaller short-term lift with stable safety and satisfaction over an unguarded click gain. If the trade-off is genuine and business-approved, document it with monitoring and a reversible rollout.
