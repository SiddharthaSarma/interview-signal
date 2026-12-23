# Real-World Design: Search Autocomplete / Typeahead (Google / Amazon)

## 1. Problem Statement, Actors & Scope

Design real-time search autocomplete (typeahead) for a product like **Google Search** or **Amazon**. As a user types, the system returns the top 5–10 complete queries matching the typed prefix, ranked by historical popularity and current trending activity, with personalization when a signed-in user has opted in. The product is a high-fanout, read-dominant edge service: every keystroke can trigger a request, and the suggestions must feel instantaneous while still being safe and current.

The hard requirements are not "store strings and match a prefix": they are serving fresh, safe, ranked suggestions at hundreds of thousands of requests per second, keeping a large immutable index hot in memory, and reconciling a daily base ranking with minute-level trending without letting abuse, personal data, or cache sharing leak into results.

### Actors and stakeholders

- **End users** (anonymous and signed-in): type prefixes, receive suggestions, submit completed searches, optionally opt in to personalization.
- **Search and ranking analysts**: own ranking quality, experiments, and offline/online metrics.
- **Moderators / trust and safety**: review quarantined terms, maintain blocklists and allowlists, respond to abuse.
- **Platform and on-call engineers**: operate edge, index, streaming ingestion, storage, and failover.
- **Third-party clients**: embed the suggestion API on web or mobile and must handle degradation, rate limits, and locale.

### Core use cases

1. **Anonymous prefix read (highest volume)**: user types, the client debounces, and the system returns ranked completions for the prefix and locale.
2. **Personalized prefix read (opt-in)**: a signed-in opted-in user receives minutes-fresh suggestions influenced by their own recent searches, without leaking that history into shared caches.
3. **Completed-search ingestion (write path)**: a full search submission (not a partial keystroke) becomes a ranking signal for trending and the next base index build.
4. **Moderation and safety (operator write path)**: block, quarantine, or allowlist terms, with an audit trail and a bounded time-to-removal.
5. **Ranking evaluation (analytics)**: suggestions, selections, and completions are measured so ranking changes can be tested safely.

### In scope

- Prefix matching, ranking by popularity and trending recency, locale-aware normalization, top-K responses.
- Opt-in personalization, consent, opt-out, retention, and deletion of personal search history.
- Real-time trending and periodic base-index rebuilds with atomic hot swap.
- Serving-time safety filtering, abuse detection, poisoning prevention, and moderation.
- Anonymous and personalized cache separation, graceful degradation, multi-region serving, observability, cost controls.

### Out of scope

- Full search-result ranking, spell correction, query rewriting, and the search engine itself.
- Browser UI, accessibility, voice input, and ad auctioning.
- General fraud and account-security systems beyond signal integrity for autocomplete.
- Product/organization-specific compliance determinations (assessed with legal; see assumptions).

### Assumptions and constraints

All numbers are **assumptions** unless marked as a **target**. Section 4 reconciles them.

- **Scale**: 200M DAU, 10 searches per user per day, 6 autocomplete requests per search after client debounce, peak factor 2.5, 100M indexed terms, 50 locales.
- **Performance targets**: anonymous p95 <= 30 ms and p99 <= 100 ms at the edge; personalized p95 <= 60 ms and p99 <= 150 ms at the origin. Availability 99.99% for the API (returning a valid, possibly empty, response), with a separate non-empty-suggestion target.
- **Freshness targets**: base ranking <= 24 h stale; a sustained trending spike is served within 15 min (p95); unsafe-term removal within 5 min (p99) of a moderation action.
- **Deployment**: multi-AZ, with read serving in at least two regions and cross-region snapshot replication; active-active reads, single-writer snapshot builds.
- **Privacy**: autocomplete query logs may contain personal data; GDPR/CCPA-style obligations are assumed to apply. Data residency is an organizational requirement to confirm, not a default we invent.
- **Growth**: DAU and indexed terms grow 20% per year, giving about 240M DAU / 120M terms at 1 year and 500M DAU / 250M terms at 5 years.
- **Cost**: no hard budget; the target is a blended cost per request with CDN egress as the dominant driver. All costs in this note are illustrative order-of-magnitude examples, not vendor quotes.

## 2. Functional Requirements

**FR1 (P0) Prefix completion.** Given a valid prefix and locale, return up to the requested K complete search terms (default 5, max 10) that start with the normalized prefix. Acceptance: for a 1M-prefix sample per locale, every returned term starts with the normalized prefix (or the list is empty), the list size is <= K, and no complete term is truncated.

**FR2 (P0) Ranked popularity and trending.** Order suggestions by historical popularity and current trending activity; a sustained spike in completed searches must appear within the freshness target, and a previously popular term must retain a sensible base rank. Acceptance: a controlled spike in completed searches surfaces the term within 15 min (p95), and long-standing high-popularity terms stay in their expected rank band across rebuilds.

**FR3 (P0) Safe suggestions.** Never serve blocklisted, illegal, hateful, sexually explicit, or unsafe terms, including common spelling, Unicode, and homoglyph variants. Acceptance: a red-team corpus produces zero served blocked terms in automated and manual audits; a term blocked by a moderator stops being served within the moderation SLA even if it was previously served and cached.

**FR4 (P0) Locale and Unicode correctness.** Suggestions match the requested locale and script, normalize equivalent Unicode forms consistently, and reject invalid or control-character input. Acceptance: locale-specific corpora pass; canonically equivalent inputs hit the same cache entry; no cross-locale term leakage.

**FR5 (P0) Graceful degradation.** If the suggestion service or any of its dependencies is unavailable or slow, the search box remains usable and receives a valid, possibly empty, suggestion list; no unsafe term is served during degradation. Acceptance: fault injection for each dependency yields a 200 with `degraded: true` (or an empty list) within the client budget and no user-visible error.

**FR6 (P1) Personalization with consent and opt-out.** Signed-in users who have opted in receive suggestions influenced by their own recent searches across devices; anonymous and opted-out users receive only global suggestions. Acceptance: a controlled experiment shows a measurable relevance lift for opted-in users; opt-out stops new history collection immediately, suppresses personalization within 1 min, and deletes stored history per the retention policy.

**FR7 (P1) Moderation operations.** Moderators can quarantine, block, or allowlist terms, review a queue, and see an audit trail; changes propagate to serving within the moderation SLA. Acceptance: queue age stays under its SLO, propagation is measured end-to-end, and unauthorized roles receive 403.

**FR8 (P2) Feedback and ranking evaluation.** Suggestion impressions, selections, and completed searches are recorded once and are usable to measure suggestion quality and evaluate ranking changes without affecting the read path's latency or privacy commitments. Acceptance: duplicate events are suppressed by idempotency, ranking-change attribution is correct, and guardrail dashboards exist.

## 3. Non-Functional Requirements

Targets below are **Target** unless marked **Assumption**; mechanisms in later sections defend them.

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Fraction of read requests returning a valid suggestion response (possibly empty), per region | 99.99% monthly (Target); non-empty suggestions >= 99.9% | 99.99% allows about 52 min/year per region; an empty dropdown is an acceptable bounded degradation, but the search box must not break. |
| Latency, anonymous | Edge-to-response p50 / p95 / p99, cache misses included | p50 <= 10 ms, p95 <= 30 ms, p99 <= 100 ms (Target) | Keystroke responsiveness; edge and prefix caches keep the trie path off the critical path for most requests. |
| Latency, personalized | Origin response p50 / p95 / p99, excluding client debounce | p50 <= 25 ms, p95 <= 60 ms, p99 <= 150 ms (Target) | Per-user state and merging add a bounded origin hop; no CDN can hide this path. |
| Throughput | Peak read QPS sustained | 350k QPS, 2x headroom on the trie fleet (Target) | Derived in section 4; headroom absorbs a region loss and cache-cold events. |
| Scalability | Growth without architecture change | 10x traffic by horizontal replication; 100x requires shard/region redesign (Target) | Defines when the single full-copy model stops working; see section 14. |
| Freshness, base | Age of base snapshot serving traffic | <= 24 h stale (Target), p99 | Daily rebuild plus streaming overlay covers recency; rebuilding more often has diminishing returns and cost. |
| Freshness, trending | Time from sustained spike to serving, p95 | <= 15 min (Target) | Sliding windows of 5 min with 1 min slides plus cache TTL fit comfortably. |
| Freshness, safety | Time from moderation action to term not served, p99 | <= 5 min (Target); blocklist propagation <= 30 s | Serving-time filter, versioned blocklist, and CDN purge; never rely on the next index rebuild. |
| Consistency | Cross-user isolation; opt-out; index version read | Zero cross-user leaks; opt-out effective <= 1 min; reads consistent within a snapshot version (Target) | Shared caches must never mix users; each request must see a coherent index version, not a torn swap. |
| Durability | Trie snapshots, moderation records, query events | Snapshots: 99.999999999% object durability and 3 versions retained; moderation: synchronous quorum; events: Kafka RF=3, min ISR=2 | The durable sources are snapshots, moderation DB, and the event log; caches and trending overlays are reproducible. |
| DR | Regional failover RTO / RPO | RTO <= 30 min; RPO: moderation ~0, base <= 24 h, events <= 5 min, personal history <= 1 h (Target) | Reads can fail over to another region; rebuildable derived data has a bounded loss window. |
| Security and privacy | Consent enforcement, raw log retention, deletion | No personalization without opt-in; raw query events <= 7 days; deletion requests <= 24 h from serving stores and <= 30 days from backups (Target) | Query text can be sensitive; minimize collection, restrict access, and make deletion testable. |
| Observability | Coverage of requests by trace ID; alert latency | 100% sampled traces carry request ID; paging alert within 5 min (Target) | A read path at 350k QPS fails loudly only if the right counters and probes exist. |
| Cost efficiency | Blended cost per million suggestions | <= USD 0.20 per million anonymous requests (Target, illustrative) | CDN egress dominates; cache hit ratio and compact responses are the main levers. |

## 4. Capacity Estimation

### Inputs

| Input | Value | Label |
|---|---|---|
| Daily active users | 200M | Assumption |
| Completed searches per user per day | 10 | Assumption |
| Autocomplete requests per search after debouncing | 6 | Assumption |
| Peak factor over daily average | 2.5x | Assumption |
| Indexed terms (global, all locales) | 100M | Assumption |
| Average normalized term length | 20 bytes | Assumption |
| Locales | 50 | Assumption |
| Edge CDN hit ratio, anonymous | 95% | Target |
| Anonymous share of requests | 85% | Assumption |
| Average response size | 1.5 KB | Assumption |
| Per-trie-node CPU capacity | 20k QPS at p99 <= 15 ms | Assumption |
| Node RAM for index serving | 96 GB | Assumption |

### Traffic and bandwidth

`B` in rate expressions means billion; byte units are written KB, GB, and TB.

- Completed searches: $200\text{M} \times 10 = 2\text{B/day}$ = 23.1k/s average, 58k/s peak. Autocomplete reads are $12\text{B/day} = 2\text{B} \times 6$; read-to-write ratio is $6:1$ at the API layer.
- Average read QPS: $12\text{B} / 86{,}400 = 138.9\text{k/s}$; peak: $138.9\text{k} \times 2.5 = 347\text{k/s}$ (**Derived**, rounded to 350k).
- Egress: $12\text{B} \times 1.5\text{KB} = 18\text{TB/day} = 208\text{MB/s} \approx 1.7\text{Gbps}$ average, $\approx 4.2\text{Gbps}$ peak (**Derived**).
- Origin work: anonymous origin requests after 95% edge caching are $10.2\text{B} \times 5\% = 0.51\text{B/day}$; personalized traffic, about $12\text{B} \times 15\% = 1.8\text{B/day}$, always goes to origin because it cannot use a shared cache. Total origin is about $2.31\text{B/day} = 27\text{k/s}$ average, 67k/s peak.
- Ingestion bandwidth: $2\text{B events} \times 300\text{B} = 600\text{GB/day} \approx 6.9\text{MB/s}$ average (**Derived**). This is small compared with egress but determines Kafka and Flink sizing.

### Trie memory sizing

Let N = 100M terms. A compressed radix trie has at most $2N$ nodes (one leaf per term and at most $N-1$ branching nodes), so **200M nodes** (**Derived**). Per-node assumptions: 24 B header/child/edge metadata, a top-5 array of $5 \times 8\text{B} = 40\text{B}$, plus alignment and flags, budgeted at 112 B.

- Nodes: $200\text{M} \times 112\text{B} \approx 22.4\text{GB}$.
- Edge labels: $2\text{B} \times 1\text{B} \approx 2\text{GB}$; term dictionary: $100\text{M} \times 24\text{B} \approx 2.4\text{GB}$; offsets and alignment: ~1.2 GB.
- **Total snapshot: ~28 GB, budgeted as 30 GB** (**Derived**). This is the working set of **one full copy**, not the fleet total.
- A zero-downtime swap needs the current and staging copies alive together (~60 GB worst case) plus runtime and page cache. Provision **96 GB per node**; at ~20k QPS per node, 350k peak needs 18 nodes plus N+1, so **20 nodes x 96 GB = 1.92 TB RAM provisioned** (**Derived**, illustrative). Requests that hit edge, local, and Redis caches never reach the trie, so this is headroom, not a steady-state utilization figure.
- The old "30 GB fits on one server" statement is directionally right for one copy but incomplete: it is per replica, double buffering doubles the peak, and HA requires multiple replicas across failure domains.

### Cache, streaming, and retention sizing

- **Prefix cache (Assumption -> Derived)**: hottest 5M prefixes, each holding top-10 with metadata at ~1 KB -> ~5 GB logical, ~10 GB with overhead, replicated. TTL uses 5-minute buckets.
- **Trending overlay (Assumption -> Derived)**: 5M active prefixes per 5-minute window, top-20 per zset, ~32 B per entry -> ~3.2 GB plus keys/overhead, budget ~6 GB with a replica.
- **Per-user personalization cache (Assumption -> Derived)**: 10M opted-in active users in a 5-minute window x ~1 KB -> ~10 GB, short TTL, never shared.
- **Query event storage (Derived)**: 600 GB/day raw; 7-day Kafka retention with RF=3 -> ~12.6 TB of broker disk. A de-identified 1% sample retained 90 days in compressed object storage is ~54 GB. Daily aggregates: ~100M term-rows x 64 B = 6.4 GB/day, retained 13 months -> ~2.5 TB.
- **Moderation (Assumption -> Derived)**: a few million terms at ~200 B -> under 2 GB in the DB; a versioned blocklist projection is a few hundred MB per serving node.
- **Snapshots (Derived)**: ~30 GB each, 3 versions retained -> ~90 GB in object storage, small compared with egress but important for rollback.

### Growth

- **1 year (Derived; 20% DAU/term growth)**: 240M DAU, 14.4B requests/day, average 167k QPS, peak 416k QPS, 120M terms -> ~36 GB snapshot. Still fits a full-copy node with double buffering.
- **5 years (Derived)**: ~500M DAU, ~30B requests/day, average 347k QPS, peak 868k QPS, 250M terms -> ~75 GB snapshot; current + staging no longer fits a 96 GB node, so **prefix-range sharding becomes necessary** (section 8.1).

**Architectural implications**: 30 GB per full copy with 2x swap headroom drives the 96 GB node class and ~20-node fleet; 15% personalized traffic always hits origin, so personalization must be fast and independently scalable; Kafka, Flink, and Redis are sized for trending rather than for read bandwidth; the 5-year term count breaks the full-copy assumption and forces a shard map.

## 5. API Design

| Method | Path | Auth | Purpose | Cache semantics |
|---|---|---|---|---|
| GET | `/v1/suggestions` | None (anonymous); cookies ignored | Global prefix suggestions | Shared cache; key = normalized prefix + locale + limit + ranking epoch; `public` |
| GET | `/v1/suggestions/personalized` | Bearer JWT or session (signed-in, opted-in) | Per-user prefix suggestions | Never shared; `private, no-store`; optional per-user origin cache |
| POST | `/v1/search/submissions` | Session/device token; rate-limited | Record a completed search for trending/ranking | Not cached; idempotency key required |
| POST | `/v1/autocomplete/feedback` | Session token optional; rate-limited | Record impression/selection for evaluation | Not cached; idempotency key required |
| GET | `/v1/admin/moderation/queue` | Admin SSO + role; cursor pagination | Review quarantine/pending terms | Not cached |
| PUT | `/v1/admin/moderation/terms/{term_id}` | Admin SSO + role; `If-Match` | Block, allowlist, or release a term | Not cached; optimistic concurrency |
| GET | `/v1/admin/analytics/suggestions` | Admin/analyst SSO; cursor pagination | Ranking and safety analytics | Not cached |

**Parameters**: `prefix` (required, 1–64 UTF-8 bytes after validation), `locale` (BCP 47, default from `Accept-Language`, allowlisted), `limit` (1–10, default 5). `personalized` is expressed by the separate authenticated path, not by a cache-key variation on the shared endpoint. The anonymous route deliberately accepts no credentials so `Vary: Cookie`/`Vary: Authorization` never appears; the edge does not forward cookies to it. Suggestions are a top-K response, so **no cursor is needed** for the read path. Admin moderation and analytics use opaque keyset cursors; offset pagination is not offered.

### Anonymous request/response

```http
GET /v1/suggestions?prefix=sys&locale=en-US&limit=5 HTTP/1.1
Host: suggest.example.com
Accept-Encoding: br, gzip

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=30, s-maxage=45, stale-while-revalidate=60, stale-if-error=300
Vary: Accept-Encoding
X-Ranking-Version: ac-2026-12-23.3
X-Index-Version: 2026-12-23
X-Degraded: false

{
  "prefix": "sys",
  "locale": "en-US",
  "suggestions": [
    {"text": "system design", "source": "base"},
    {"text": "system of a down", "source": "base"},
    {"text": "system requirements", "source": "base"},
    {"text": "system status", "source": "trending"},
    {"text": "systemd journal", "source": "base"}
  ]
}
```

The CDN logical key is the canonical prefix (NFC-normalized, case-folded), locale, limit, and ranking epoch. The time bucket is enforced by TTLs (45 s at the edge, 5-minute buckets in the Redis prefix cache) rather than by a client-visible parameter. `stale-if-error` lets the edge serve a bounded-stale list while the origin recovers; that is safe because the origin's blocklist projection is versioned and CDN cache tags are purged on moderation changes.

### Personalized request/response

```http
GET /v1/suggestions/personalized?prefix=py&locale=en-US&limit=5 HTTP/1.1
Host: api.example.com
Authorization: Bearer <token>

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: private, no-store, max-age=0
Vary: Accept-Encoding
X-Personalization: on
X-Index-Version: 2026-12-23

{
  "prefix": "py",
  "locale": "en-US",
  "suggestions": [
    {"text": "pytest fixtures", "source": "personal"},
    {"text": "python asyncio", "source": "personal"},
    {"text": "python snake care", "source": "base"},
    {"text": "python tutorial", "source": "base"}
  ],
  "personalization": "on"
}
```

If the user has opted out, the personalized endpoint returns global suggestions with `personalization: "off"` and records nothing. If the profile store is unavailable, it returns global results with `personalization: "fallback"`; the client may locally merge its own history only in that case, using its local copy and the anonymous endpoint.

### Search submission and feedback

```http
POST /v1/search/submissions HTTP/1.1
Authorization: Bearer <token>
Idempotency-Key: 4f8c2e1a-9d3b-4f44-a1c7-2b1e5a0d7e11
Content-Type: application/json

{
  "query": "system design interview",
  "locale": "en-US",
  "client_event_id": "evt_01J9Z3...",
  "submitted_at": "2026-12-23T02:10:00Z",
  "completed": true
}

HTTP/1.1 202 Accepted
{
  "event_id": "evt_01J9Z3...",
  "status": "accepted"
}
```

`POST /v1/autocomplete/feedback` takes `{prefix, shown: [...], selected, position, query, client_event_id}` and returns **204 No Content**. Both write endpoints require an `Idempotency-Key`; duplicates within 24 h return the original result. The streaming pipeline also deduplicates by `client_event_id`, so retries cannot inflate counts. Admin writes use `If-Match: <version>` and return the new version, with 409 on conflict.

### AuthN/authZ, errors, and rate limits

- Anonymous reads need no credential. Personalized reads require a valid session and an opted-in profile; a signed-in but opted-out user is served global results. Admin endpoints require SSO with `autocomplete:moderate` or `autocomplete:analytics`; ingestion requires a session or signed device token. Service-to-service calls use mTLS.
- Rate limits (assumed): anonymous reads per IP/session token bucket burst 60/10 s; personalized per user burst 60/10 s; submissions max 20/min per user and one completed search per idempotency window; admin writes max 10/s. Exceeding returns 429 with `Retry-After` and a stable error code.
- Errors: `400 INVALID_ARGUMENT` (malformed prefix, unsupported locale, bad limit), `401 AUTH_REQUIRED`, `403 PERMISSION_DENIED`, `409 VERSION_CONFLICT`, `413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMITED`, `503 UPSTREAM_UNAVAILABLE` only if a JSON response cannot be produced at all. A dependency outage normally returns **200 with `degraded: true` and an empty or global list**, because an empty dropdown is preferable to breaking the search box.
- Versioning: `/v1` plus additive fields; clients ignore unknown fields. `X-Ranking-Version` and `X-Index-Version` let clients and operators attribute behavior. Deprecations have a sunset header and a migration window.

## 6. Data Model

| Entity | Key / partition | Store and replication | Consistency | Lifecycle |
|---|---|---|---|---|
| `trie_snapshot` manifest | `snapshot_id`; one per locale/shard | Object storage + replicated manifest; immutable versioned files | Immutable; serving nodes pin one version, atomic swap | Keep current + previous two versions, pruned after 30 days; rollback by pointer |
| `trie_node` (index data) | `(snapshot_id, locale, prefix_range)` | Binary shard files in object storage, loaded into 96 GB nodes via mmap | Read-only per snapshot; no cross-version mixing | Replaced on build; old snapshot unmapped after in-flight readers finish |
| `trending_overlay` | Redis key `tr:{locale}:{prefix_hash}` | Redis Cluster, shard primary + replica; rebuildable | Eventual, ~1 min window granularity; TTL | Expires in 15 min; recomputable from Kafka |
| `query_event` | Kafka partition by `hash(session_id)`; Parquet partition by `dt`, `locale`, `shard` | Kafka RF=3, min ISR=2; object-store Parquet | At-least-once; dedupe by `client_event_id` | Raw 7 days; 1% de-identified sample 90 days |
| `term_window_stat` | `(locale, hash(term_id), window_start)` | Columnar/KV aggregate store with replicas | Eventual; checkpointed stream-derived | Hourly/minute buckets short-lived; daily rollups 13 months |
| `moderation_term` | PK `(locale, query_norm)`; index `(action, severity, created_at)` | Strongly replicated relational DB + versioned serving projection | Strong for admin writes; serving converges <= 30 s | Audit 2 years; blocked terms retained while needed; allowlists reviewed |
| `user_profile` | `hash(user_id)`; consent and recent terms | KV/document store, replicated; per-user cache | Read-your-writes for consent edits; opt-out invalidation <= 1 min | Recent history 30 days; deletion <= 24 h from serving, <= 30 days from backups |
| `ranking_config` / experiment | `(config_version, experiment_id)` | Versioned config store + audit | Strong publish; serving reads version pointer | Keep N versions for rollback; experiment results retained |
| `audit_log` | Time-partitioned append-only log | WORM/object or log store | Append-only, strongly durable | 2 years |

**Query event schema** (conceptual; schema registry with backward-compatible evolution):

```text
event_id | received_at | query_norm | query_raw (short-lived) | locale | user_hash |
session_hash | device_hash | auth_state | event_type (submitted|impression|selection) |
client_version | region | bot_score | experiment_bucket | schema_version
```

`query_raw` is restricted to the short-lived topic and is not copied into the serving/analytics tables; the aggregate pipeline works with `query_norm` and pseudonymous identifiers. Device/IP identifiers are keyed hashes, not raw values.

**Moderation schema** (SQL-style):

```sql
CREATE TABLE moderation_term (
  locale        TEXT NOT NULL,
  query_norm    TEXT NOT NULL,      -- normalized + confusable skeleton
  action        TEXT NOT NULL,      -- block | allow | quarantine | pending
  severity      SMALLINT NOT NULL,
  reason_code   TEXT NOT NULL,
  source        TEXT NOT NULL,      -- auto | moderator | report
  version       BIGINT NOT NULL,
  effective_at  TIMESTAMPTZ NOT NULL,
  expires_at    TIMESTAMPTZ,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (locale, query_norm)
);
CREATE INDEX moderation_queue_idx
  ON moderation_term (action, severity, created_at);
```

**Redis key patterns**:

```text
tr:{locale}:{prefix_hash}                 ZSET term_id -> decayed trend score, TTL 15m
px:{locale}:{bucket}:{prefix_hash}        STRING cached top-K payload, TTL 5m
pers:{user_hash}:{prefix_hash}:{bucket}   STRING per-user payload, TTL 5m
bl:{locale}:{version}                     blocklist projection, node-local, versioned
```

**Partitioning and replication.** Index data is partitioned by locale, then by prefix range once the catalog outgrows one node; each serving node holds either a full-copy or a shard plus replicas. Event ingestion uses Kafka partitions keyed by session for per-session ordering and dedupe; aggregated windows re-key by `(locale, term)` and trending candidates by `(locale, prefix_hash)`. Moderation is the durable safety source of truth and uses synchronous replication with a serving projection pushed to nodes. The profile store is keyed by user hash and replicated per region. Caches and trending overlays are derived data with explicit rebuild paths.

**Consistency model per entity.** Snapshots are immutable and read at one pinned version. Trending is eventually consistent within the 15-minute target and may be absent. Moderation is strongly consistent for writes and eventually consistent (<= 30 s) at serving, with a fail-closed rule if a node cannot verify the blocklist version. Personalization is read-your-writes for consent and opt-out and otherwise eventual per user. Query events are at-least-once with idempotent dedupe; aggregated counts are derived and replayable.

**Lifecycle and schema evolution.** Raw events expire at 7 days; personal history at 30 days; snapshots keep the current and previous two versions, pruned after 30 days; audit logs 2 years. Snapshot files carry a magic header, format version, locale, shard, checksum, and build ID; readers support the current and previous format during a rolling deploy. Event schemas evolve additively through a schema registry with a dual-read window. New ranking features are versioned config, not index format changes. Rebuilds are shadow-built, validated, then swapped; blocklists are versioned and effective-dated, never edited in place.

## 7. High-Level Architecture

```mermaid
flowchart LR
    Client["Search client"] -->|"GET /v1/suggestions (sync)"| Edge["Edge CDN (anonymous route only)"]
    Edge -->|"cache hit (sync)"| Client
    Edge -->|"cache miss (sync)"| GW["API gateway and load balancer"]
    Client -->|"GET /v1/suggestions/personalized (sync, auth)"| GW
    GW -->|"sync"| API["Suggestion API"]
    API -->|"sync"| Local["In-process prefix LRU"]
    Local -->|"sync miss"| PrefixRedis[("Redis prefix cache")]
    PrefixRedis -->|"sync miss"| Trie["Trie serving cluster"]
    API -->|"sync"| TrendRedis[("Redis trending overlays")]
    API -->|"sync"| Profile[("Profile and consent store")]
    API -->|"sync"| Blocklist[("Blocklist projection")]
    API -->|"sync response"| GW
    API -.->|"async telemetry"| Kafka["Kafka event bus"]
    Client -->|"completed search (sync)"| Ingest["Submission API"]
    Ingest -->|"202 ACK, async enqueue"| Kafka
    Kafka -->|"async"| Flink["Stream processor"]
    Flink -->|"async upsert"| TrendRedis
    Flink -->|"async upsert"| Counts[("Aggregate counts")]
    Flink -->|"async quarantine"| Mod["Moderation service and queue"]
    Counts -->|"batch"| Builder["Snapshot builder"]
    Builder -->|"publish files and manifest"| Obj[("Object storage snapshots")]
    Obj -->|"pull new snapshot (async)"| Trie
    Mod -->|"versioned writes and audit"| ModDB[("Moderation DB")]
    Mod -->|"versioned projection"| Blocklist
    Counts -->|"batch"| Analytics[("Evaluation store")]
```

**Component responsibilities.**

- **Edge CDN**: serves only the anonymous path; canonicalizes cache keys, applies TTL/SWR, purges by cache tag, and bypasses all authenticated, admin, and ingestion traffic. It never sets or forwards cookies on the anonymous route.
- **Gateway/LB**: TLS termination, rate limiting, auth for personalized/admin/ingestion, routing, request IDs, and cross-region failover.
- **Suggestion API**: orchestrates base trie read, trending merge, personalization overlay, safety filter, output validation, timeouts/fallbacks, and in-process caching. It is stateless apart from caches.
- **Trie serving cluster**: immutable radix-trie snapshots, precomputed top-K per node, versioned hot swap, local blocklist projection. At 100M terms, full-copy replicas; at larger catalogs, prefix-range shards.
- **Redis prefix cache**: top hot prefixes for all users; 5-minute buckets; protected by request coalescing and local caches.
- **Trending store**: short-lived Redis sorted sets per prefix; fallback is base-only.
- **Profile/consent store**: opt-in state, recent personal history, locale; per-user cache only.
- **Moderation service**: writes the durable table, computes versioned blocklist projections, quarantines suspicious terms, manages the queue, and audits every action.
- **Kafka and Flink**: durable completed-search events, dedupe/anti-abuse, sliding windows with decay, candidate selection, trending emission, quarantine candidates.
- **Snapshot builder and object storage**: builds sharded immutable snapshots from aggregate counts, validates, publishes manifest, retains versions for rollback.

**Flows (sync vs async).**

1. **Anonymous read (sync).** Debounced client `GET /v1/suggestions` -> edge cache hit or miss -> gateway -> API. The API checks in-process cache, then Redis prefix cache, then the trie. It merges the base top-K with a trending overlay, applies the current blocklist, fills the response to K, and returns. The edge caches for 45 s and can serve stale while revalidating.
2. **Personalized read (sync, auth).** Edge bypasses. Gateway authenticates and routes to the API. The API reads consent/profile (short TTL), then uses the global base (possibly from the shared prefix cache), adds the user-specific overlay, filters, and caches the result in a per-user Redis key for at most 5 min. It returns `private, no-store`.
3. **Completed search (sync ACK, async processing).** Submission API validates, authenticates/rate-limits, dedupes by idempotency key, and enqueues to Kafka, returning 202. The client is never asked to wait for aggregation.
4. **Trending update (async).** Flink consumes Kafka, dedupes, filters bot/abuse signals, counts distinct users per query in 5-minute windows sliding every minute, detects spikes against baseline, selects a bounded candidate set, and writes per-prefix zsets. It quarantines suspicious new terms for moderation rather than serving them automatically.
5. **Snapshot rebuild and hot swap (async).** The builder reads durable aggregates, builds locale/shard snapshots plus manifests, validates counts/checksums/blocklist filters, publishes to object storage, and nodes pull, verify, mmap, warm, and atomically swap. Readers never see a half-built index.
6. **Moderation (sync write, async fan-out).** A moderator action increments the term's version, writes an audit record, updates the effective-dated blocklist, and invalidates affected serving projections, Redis prefix buckets, and CDN cache tags. Nodes pull the new projection within 30 s; cached responses are purged or expire within the 5-minute safety SLA.

**Storage and caching rationale.** The compact trie gives low-latency prefix lookup with a bounded memory footprint; Redis absorbs hot prefixes and trending overlays without hitting the index; the CDN is the only shared response cache and only for anonymous data; Kafka/Flink provide a replayable path from completed searches to fresh signals; object storage provides immutable, versioned snapshots for rollback and distribution. See [Caching](hld-caching.md), [CDN & Media](hld-cdn-media.md), [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md), [Distributed Systems](hld-distributed-systems.md), [CAP & Consistency](hld-cap-consistency.md), and [Security](hld-security.md).

## 8. Component Deep Dives

### 8.1 Compact trie, precomputed top-K, and sharding

A SQL query such as `SELECT query FROM searches WHERE query LIKE 'sys%' ORDER BY frequency DESC LIMIT 5` over 100M rows is a poor fit for 350k peak QPS. Some databases can use a prefix index for `LIKE 'sys%'`, but they still read and rank many matching rows per request; the tail latency and per-request work do not fit the SLO. Dedicated completion suggesters (for example Elasticsearch/Solr suggesters) are a reasonable operations-heavy alternative, but they add a network hop, a separate cluster, and their own freshness semantics.

A **compact radix (Patricia) trie** stores shared prefixes once. The standard prefix tree:

```mermaid
flowchart TD
    Root["(Root)"] --> S["'s'"]
    S --> Y["'sy'"]
    Y --> S2["'sys' (Top 5: system, system design, systemd)"]
    S2 --> T["'syst'"]
    T --> E["'syste'"]
    E --> M["'system' (freq: 10M)"]
    M --> D["'system design' (freq: 4M)"]
```

**Precomputed top-K per node.** Naively, after walking to `"sys"`, you traverse its entire subtree and heap-select the top K: $O(p + S \log K)$ where p is prefix length and S is subtree size, which is too slow on deep or popular subtrees. Instead, every node stores the top K terms in its subtree. Because at most K terms from any one child can appear in the global top K (K other terms in that child outrank the rest), merging child top-K lists plus the node's own terminal term is **exact**, not approximate. Lookup becomes $O(p)$ node traversal plus $O(K)$ for the precomputed list. In practice each child lookup is O(1) expected with a small hash or sorted array; this is not a constant-time index.

The honest trade-offs:

- Precomputing costs memory: K entries per node, which is why the per-node budget is ~112 B. It also increases build work, roughly linear in nodes times K.
- Precomputed top-K is tied to the snapshot. Frequency changes or new terms require a rebuild or the serving-time trending overlay. Mutating a shared trie in place would create locking and inconsistent reads, so the design keeps snapshots immutable.
- The 30 GB is one full copy. High availability needs replicas, and a zero-downtime swap needs a staging copy. Size nodes for both.

**Sharding and hot prefixes.** At 100M terms, full-copy replicas are the simplest correct design: every serving node can answer any prefix, so load balancing, not prefix routing, handles load. A popular letter `"s"` already hits every replica through the load balancer and is additionally cached at the edge and Redis. This is why "hash the prefix to a shard" is not a complete answer: `hash("s")` still sends every `"s"` query to one shard, and `hash("sys")` and `hash("syst")` send a single request's path across different shards.

When the catalog exceeds one node (for example the 5-year 250M-term / 75 GB case), use **prefix-range sharding** on the first L normalized characters (L=2 or 3): every term belongs to one shard, and a request for a longer prefix routes directly to that shard and traverses locally. Prefixes shorter than L are served from a tiny replicated "short-prefix" top-K table (at L=3 that is at most 17,576 entries per locale) rather than fanning out to all shards. Assign physical nodes to shards with consistent hashing so membership changes do not move most shards, but understand that consistent hashing only balances *shard assignment*; it does not split traffic for the same hot prefix. Hot shards therefore need:

- multiple read replicas behind the gateway,
- edge and Redis caching for hot prefixes,
- an optional adaptive split of the hottest prefix range, with dual-read during the split and an atomic routing-map switch.

Splitting a shard is a snapshot operation: build the child shards, serve dual-read and compare, then switch the routing map. Rollback is the previous map and shards.

### 8.2 Base rebuild, hot swap, and the real-time trending overlay

**Base index.** Rebuild the base trie on a schedule (daily full build; optional hourly incremental for the highest-traffic locales/prefixes) from durable aggregate counts. Keep reads and writes fully decoupled:

```mermaid
flowchart TD
    UserSearch["User submits full search query"] --> Ingest["Submission API"]
    Ingest -->|"202 ACK"| Kafka["Kafka search-events"]
    Kafka -->|"event time"| Flink["Stream processor (dedupe, windows, decay)"]
    Flink --> Trend["Trending candidates"]
    Trend -->|"upsert zset"| TrendRedis[("Redis trending overlays")]
    Flink --> Counts[("Aggregate counts store")]
    subgraph OfflineRebuild["Hourly / daily offline rebuild"]
        Counts --> Builder["Offline trie builder"]
        Builder --> Snapshot[("Trie snapshot files and manifest")]
    end
    Snapshot -->|"pull, verify, mmap"| N1["Trie node 1 (double buffer)"]
    Snapshot -->|"pull, verify, mmap"| N2["Trie node 2 (double buffer)"]
```

**Hot swap mechanics.** The builder writes an immutable file with format version, build ID, locale/shard, checksum, and node counts, plus a manifest. A node downloads the staging file, verifies the checksum and structural invariants, memory-maps it, warms the pages, and then atomically swaps a pointer/version. In-flight requests keep a reference to the old snapshot; the old mapping is released only after the last reader drains. Failure cases: a corrupt or schema-incompatible file fails validation and is not swapped; a bad ranking can be rolled back by swapping the previous version in seconds. The builder takes a lease with a fencing token so two builders cannot publish conflicting manifests, and manifest publication is a compare-and-swap on version.

**Why not mutate the trie in real time?** Live mutation would mix index versions within a request, require locking or copy-on-write over shared nodes, and risk torn reads at 350k QPS. Immutable snapshots make reads cheap and rollback trivial, at the cost of the 24-hour base freshness and double memory during swaps.

**Trending overlay.** "Trending recency" cannot be met by a daily rebuild alone, so the design keeps it as a requirement and serves it from a separate path:

1. Only **completed search submissions** (and not partial keystrokes) are counted. Keystroke telemetry may be logged for UX metrics but never feeds ranking.
2. Kafka partitions events by session for dedupe and per-session order; Flink re-keys by normalized query for counting. Events are deduplicated by `client_event_id` and bounded per user/session/device.
3. Flink computes 5-minute sliding windows (1-minute slides) with exponential decay (for example a 10-minute half-life), counts distinct users, compares against a time-of-day-aware EWMA baseline, and applies minimum-count and entropy/ratio checks. The output is a bounded candidate set (for example top 50k rising terms per locale), not every prefix of every query.
4. For each candidate, Flink emits its prefixes into `tr:{locale}:{prefix_hash}` zsets with the decayed score, TTL 15 min. This avoids doing tens of billions of per-prefix increments per day.
5. New or rare terms that pass count checks but have no safety decision go to quarantine instead of serving. Automatic serving requires an allowed term, sufficient distinct users, and a spike that is not dominated by one identity or subnet.
6. At query time the Suggestion API reads the base top-K and the prefix's trending zset (top ~20), deduplicates by normalized term, applies a weighted merge (base and trend weights are versioned ranking config), reranks, and filters with the current blocklist. If the overlay is missing or Redis is slow, it serves base only.

**Cold-start and new terms.** A term with no history has no baseline to compare against, so relative spike detection cannot admit it. It must pass absolute count and distinct-user thresholds in the stream, receive a safety decision (automatic classifier or moderator), and survive a short hold before entering the overlay. A safe term that misses the overlay can still be admitted by the next base rebuild; a term that fails safety or shows coordinated/bot patterns never enters serving. This delay for genuinely new terms is the accepted cost of poisoning resistance.

**Freshness targets and consistency.** Base head freshness is <= 24 h (target); an overlay miss does not delay a term beyond that bound. A sustained above-threshold spike is served within 15 min p95 (5-minute window plus slide/latency plus 30–60 s cache TTL). Moderator removal is <= 5 min p99. Because trending is derived and best-effort, it can be temporarily stale or empty; the correctness guarantee is that no unsafe term is served, not that every trending term is present.

### 8.3 Personalization without breaking shared caches

The old design merged the user's local browser history into global results. That works as a fallback but does not meet personalization "across devices", is hard to evaluate, and can leave history on shared devices. A better split:

- **Global suggestions** stay anonymous and cacheable.
- **Personalization** runs at the origin for signed-in users who explicitly opted in. The profile store keeps consent version, locale, and a bounded ring of recent searches (for example 50, 30-day retention). The server computes a personal overlay (recent terms matching the prefix, with recency weighting) and merges it with base and trending scores. No personal data is needed in the CDN cache key.
- **Per-user cache**: `pers:{user_hash}:{prefix_hash}:{bucket}` in Redis, TTL <= 5 min; invalidated on opt-out, history deletion, or consent-version change. The response is `private, no-store`; the edge is bypassed by route. If the endpoint or profile store is unavailable, the API returns global results (`personalization: "fallback"`) and the client may merge local-only history as a degraded fallback, without sending it to the shared endpoint.
- **Privacy and retention**: history is collected only after opt-in with a recorded consent version; anonymous identifiers are keyed hashes; raw query events are retained 7 days and personal history 30 days; opt-out stops collection immediately, suppresses personalization within 1 min, and deletes stored history. Deletion requests remove serving-store data within 24 h and backup copies within 30 days. Personal history is never placed in a URL, query parameter, or shared cache key.

**Why route split instead of `Vary: Cookie` or `Vary: Authorization`?** Both headers dramatically increase cache-key cardinality and are a classic leak vector: any CDN or proxy misconfiguration that ignores or strips the variant can serve one user's results to another. A separate authenticated path with edge bypass makes the decision explicit, testable, and fail-safe. The anonymous route ignores cookies entirely, so the shared cache cannot diverge by identity.

**Cache separation and headers**:

| Path | Cache location | Key | TTL/invalidation |
|---|---|---|---|
| Anonymous global | Edge CDN, Redis, in-process | Normalized prefix + locale + limit + ranking epoch | Edge 45 s, SWR 60 s, SWE 300 s; Redis 5-min bucket; purge by cache tag on moderation/ranking change |
| Personalized | Per-user Redis only; origin | User hash + prefix + bucket, never shared | TTL 5 min; invalidation on opt-out/deletion; `private, no-store` at edge |
| Admin / analytics / feedback | None | — | Not cacheable; idempotency (writes) and keyset cursors (reads) |

Moderation changes are the exception that must not wait for TTLs: increment a blocklist version, purge affected CDN tags, and delete affected prefix-cache keys. `stale-if-error` is used only for the anonymous route and is bounded by the 5-minute safety SLA.

### 8.4 Poisoning prevention, safety filtering, and moderation

**Threat model.** An attacker or spam service wants a term to appear in suggestions, maybe on a rare prefix where thresholds are lower, or wants to hide a legitimate term. Techniques include automated full-search spam, botnets and click farms, slow accumulation, Unicode tricks, and injection into text rendered by the client. The design treats ranking signals as adversarial input.

**Ingestion requirements** (enforced before a term can influence trending):

- **Completed searches only**: full search submission, not partial keystrokes. Anonymous signals are allowed but weighted lower and rate-limited; signed-in signals carry stronger trust metrics. Bot/rate filters run at the submission API and again in Flink; suspicious sources may get a CAPTCHA/step-up or be dropped.
- **Per-identity dedupe and caps**: at least one of user, session, or device must be present; each contributes at most a bounded amount per term per window. `client_event_id` dedupe makes retries idempotent, and a per-ASN/subnet cap prevents one network from dominating.
- **Minimum evidence**: a term needs a minimum absolute count and minimum distinct users in the window before it can be a trending candidate; thresholds are per locale and prefix rarity. Example assumptions: at least 50 distinct users and 200 events in a 5-minute window for a broad locale, plus a spike ratio above baseline. A single session cannot create a "trend".
- **Entropy/anomaly checks**: events per distinct user, spike z-score against the same time-of-day baseline, burstiness across terms, account age/trust, and coordinated subnets. Suspicious candidates are held in **quarantine** and sent to the moderation queue; they are not served while pending. A legitimate news spike can be allowlisted by a moderator with an audit record.
- **Moderation and blocklists**: the durable moderation table holds block/allow/quarantine decisions, version, effective time, and reason. High-severity safety blocklists can use exact-term and substring rules; an allowlist is time-bounded and reviewed. The offline builder filters blocked terms, but **the serving path always re-applies the current blocklist projection** before returning, because blocklists change faster than rebuilds and trending can introduce new terms. Precompute more than K (for example top 20) per node or scan extra overlay candidates so filtered results can be refilled to K.
- **Fail-closed safety**: if a node cannot obtain a valid blocklist version, it serves no candidate that requires verification (typically returning base-only allowlisted entries or an empty list). This may temporarily hurt availability but meets FR3.

**Unicode normalization and injection.** Normalize for matching with NFC/NFKC plus case folding, strip zero-width and bidirectional control characters, reject invalid UTF-8 and control bytes, and bound the prefix to 64 bytes. For blocklist matching, compare on a confusable skeleton (for example Cyrillic `а` vs Latin `a`, full-width forms) so homoglyphs cannot bypass filtering. Suggestions are data, never HTML: JSON-encode, escape at the client, set a strict content-security policy, and keep the rendered suggestion as text. Query terms also feed logs, so encode before logging to prevent log injection. Locale-specific rules apply: Turkish case folding, German `ß`, Arabic combining marks, and CJK width normalization all need test vectors.

**Abuse/fraud operations.** The moderation queue is prioritized by prefix reach and severity, with SLOs for queue age. Suspicious ingestion patterns feed trust scores and rate limits; repeat offenders are blocked at the identity level. Audit logs capture who changed what and why. A suspicious-term spike is treated as an incident with a kill switch: fall back to base-only or globally disable trending for a locale while keeping the search box working.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Index structure | Compact radix trie with exact precomputed top-K per node | Relational `LIKE 'prefix%'` scan or a dedicated search-suggester cluster | O(p) + O(K) lookup in memory at 350k peak; the DB scan misses latency and the external suggester adds a network hop and a second freshness system. Cost: 30 GB snapshot, rebuild work, and memory. |
| Base update | Immutable snapshot + mmap hot swap | In-place mutation or frequent full rebuilds | No reader locking or torn reads; instant rollback. Cost: 2x memory during swap and up to 24 h base staleness. |
| Trending | Kafka -> Flink sliding windows with decay -> Redis zsets, merged at serve time | Wait for the next rebuild, or mutate the trie online | Meets the 15-min freshness target with eventual, rebuildable overlays; offline-only would not meet the requirement. |
| Catalog sharding | Full-copy replicas at 100M; prefix-range shards at 5y scale | Alphabetical first-letter shards or hash of the whole term | Full copies avoid routing for the common case; prefix ranges preserve local subtree traversal. Hash-of-prefix is not enough because all `"s"` traffic still maps to one shard; hot shards need replicas and caching. |
| Shared caching | Edge + Redis + in-process for anonymous only | Origin-only, or caching everything including personalized responses | Removes most read traffic while keeping the trie hot path cheap. Personalized data must not enter a shared cache. |
| Personalization | Opt-in, server-side per-user short cache | Client-local-only merge, or personalized results in the CDN | Works across devices and is measurable; avoids shared-cache leakage and URL-borne history. Costs a profile store and origin QPS. |
| Cache separation | Separate authenticated path plus `private, no-store`; anonymous route ignores cookies | `Vary: Cookie` / `Vary: Authorization` on one endpoint | Explicit, fail-safe, and low-cardinality. `Vary` on identity blurs security boundaries and can explode cache size. |
| Signal integrity | Completed searches only, distinct-user thresholds, bot filters, quarantine | Count all keystrokes and raw search events | Prevents one session or botnet from manufacturing trends; accepts longer detection latency and moderation workload. |
| Safety filtering | Current blocklist applied at serving time plus offline filtering | Offline filtering only | Blocklists and trends change faster than snapshots; serving-time filtering is the only way to guarantee time-to-removal. Costs extra candidates and a versioned projection. |
| Snapshot distribution | Immutable files in object storage, nodes pull and verify | Push large snapshots from the builder or share one mutable store | Pull is resilient to node restarts and regional bandwidth; validation and rollback are per node. Cost: fleet storage and pull bandwidth during rollouts. |

## 9. Distributed Systems Considerations

- **Atomic snapshot swap and memory visibility.** Serving threads see either the old or new snapshot via an atomic version pointer; in-flight readers hold a reference count. This prevents torn reads and request-level mixed versions during a deploy or rollback. On memory pressure, mmap lets processes share page cache; still budget the staging copy.
- **Partitioning and hot shards.** At 100M terms the prefix space is replicated rather than partitioned. At larger catalogs, prefix-range shards are assigned with consistent hashing; the same hot prefix still maps to one shard, so replication, request coalescing, and caching—not the hash function—fix hot-prefix load. A shard split uses dual-read, shadow comparison, and an atomic routing-map switch.
- **Replication and failover.** Snapshots are replicated in object storage and each serving node keeps a local mapping; nodes in different AZs/regions are interchangeable. Kafka uses RF=3/min ISR=2; moderation uses synchronous quorum replication; Redis primary/replica is sufficient for caches because a lost shard is rebuilt, but trending loss is bounded-stale and not a correctness failure.
- **Freshness consistency.** Base, trending, and moderation have different models: base is immutable and <= 24 h fresh; trending is eventual within 15 min and may be absent; moderation is strongly written and converges at serving within 30 s. A read may see a term absent from base but present in trending, so dedupe and ranking must be version-aware; no request may combine a personal overlay with another user's data.
- **Backpressure and load shedding.** The gateway enforces concurrency and timeout budgets (for example 25 ms for the full origin path). If Redis or the trie is slow, the API falls back to the next-best source and ultimately to an empty 200; Kafka lag throttles trending emission rather than blocking reads. The edge uses request collapsing so a thundering herd on `"s"` becomes one origin call. Shedding is explicit and reported as `degraded`, never as a crash.
- **Timeouts, retries, and circuit breakers.** GET requests are idempotent and can be retried at the edge with hedged/parallel fallbacks; ingestion retries rely on idempotency keys. Short timeouts and per-dependency circuit breakers prevent a slow profile or trending store from consuming the entire API thread pool. Admin writes are not blindly retried; they use `If-Match` and version conflict detection.
- **Idempotency and delivery semantics.** Kafka is at-least-once; Flink checkpoints operator state and upserts idempotent window outputs keyed by `(term, window)`. The submission/feedback APIs dedupe on `Idempotency-Key` for 24 h and `client_event_id` in the stream, so retries do not inflate counts. Redis zset writes are idempotent by score bucket.
- **Clock skew and late events.** Flink assigns event time from `submitted_at` but clamps to receipt time and allows bounded lateness (for example 2 min); watermarks/checkpoints absorb skew. Window buckets are based on processing time only for cache TTLs, where clock skew can only shift staleness by a bounded amount. Do not use client clocks for moderation expiry; use server time.
- **Builder coordination.** A lease with a fencing token ensures one active builder per locale/shard; publication is a compare-and-swap on the manifest version. Without fencing, two builders could publish conflicting snapshots and nodes could converge to different versions.
- **Cross-region behavior.** Reads are active-active with replicated snapshots; the builder pipeline can be single-writer with cross-region snapshot replication. During a partition, each region serves its last verified snapshot and blocklist and tags responses with its version; moderation writes are routed to the primary and safety-sensitive changes fail closed if a region cannot verify them. Do not apply different ranking versions silently inside one user's session; ranking config is pinned by version.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| Suggestion API/gateway instance crash or bad deploy | Health checks, 5xx rate, latency alert | Brief errors for in-flight requests | LB retries to healthy instances; edge serves bounded stale | Rolling restart/rollback; no data repair | Request retries may duplicate telemetry only; dedupe handles it |
| Moderation/profile DB primary failover | DB health, write errors, replication lag | Moderation writes briefly fail; reads may use replica | Personalized reads fall back to global; moderation writes return 503 and retry later | Promote replica; replay pending writes from outbox | Moderation is strongly consistent; pending action may be delayed, not lost; serving uses last verified version |
| Prefix cache (Redis) outage | Cache miss rate, Redis latency, connection errors | Higher origin latency | Skip Redis, use in-process or trie; coalesce misses; serve base | Restart/replace shard; caches repopulate from origin | Cache is derived; no data loss, just cold-start load |
| Trending store outage | Zset read errors, overlay miss rate | Trending terms disappear; base remains | Serve base only with `degraded` metadata | Rebuild from Kafka/checkpoints; replay windows | Trending may be incomplete for up to the rebuild window; base correctness unaffected |
| Kafka broker/partition outage or backlog | Producer errors, consumer lag, ISR alerts | Ingestion may return 503/429; trending delayed | Buffer within limits, apply backpressure, drop non-critical telemetry first | Replay offsets; restore RF/ISR; rebuild candidate windows | Replay may duplicate events, so aggregates must be idempotent by event/window |
| Flink job failure / long backlog | Checkpoint failures, job restarts, lag | Trending freshness misses target | Base serves; overlay ages out; quarantine not updated | Restore from checkpoint/savepoint; replay Kafka; alert on age | Window recomputation can temporarily change ranks; no unsafe terms because serving filter still applies |
| Object storage/snapshot store unavailable | Download errors, checksum failures, build failures | No new base build; current nodes keep serving | Continue on last verified snapshot; delay rollout | Restore access; republish manifest; validate shards | Fleet may run mixed index versions if some nodes have a newer snapshot; version is exposed and routing pins a version |
| Corrupt or bad trie snapshot / ranking regression | Structural/checksum validation, canary diff, error spike | Potentially wrong results or elevated errors | Canary nodes refuse the snapshot; API can fall back to previous version | Roll back pointer to previous snapshot; fix builder; rebuild from counts | In-flight requests finish on their pinned version; no torn mix |
| Query poisoning / bot burst | Spike anomaly, distinct-user ratio, moderation queue growth | Spam terms may appear if thresholds are unsafe | Quarantine suspicious terms; kill trending for locale; base-only | Block identities, remove terms, tune counters, replay counts excluding bad events | Counts are eventually reconciled; already served terms remain until purge/TTL |
| Network partition between regions | Synthetic probes, cross-region replication lag | Region may serve stale snapshot/blocklist | Serve locally with degraded freshness; blocklist fail-closed; writes route to primary | Heal and resync; replay moderation and event replication | A partitioned region can be stale but bounded by version; no cross-user leakage |
| AZ outage | LB health, per-AZ error budget | Some requests retry elsewhere | Surviving AZs take traffic; cache loses locality | Restore AZ; re-warm nodes/caches | Snapshot versions converge via pulls; trending cache cold-start |
| Regional outage | Regional health, DNS/anycast shift | Region unavailable; global capacity reduced | Traffic shifts to other regions; rate limits protect the remaining fleet | Restore region, resync snapshots and profiles | Failover may lose in-flight events (bounded RPO); moderation state replicated |
| Data corruption in aggregates from a bad event or bug | Build invariant checks, count diff, canary rank diff | Wrong base ranking after a deploy | Refuse to publish; serve previous snapshot | Rebuild from raw events or corrected aggregates; backfill | Rebuild can differ from prior counts; validate and keep previous version for rollback |

**Recovery semantics.** The durable sources of truth are immutable snapshots in object storage, the moderation DB, the Kafka event log, and the profile store. Caches, trending overlays, and counts are derived and replayable. Repairs are idempotent: replaying a Kafka range or rebuilding a snapshot is keyed by window/shard and safe to repeat; moderation changes are versioned rather than overwritten; and every serving node reports the snapshot and blocklist versions it used.

## 11. Security & Compliance

- **AuthN/authZ.** Anonymous reads require no credentials and must not receive credentials. Personalized reads require a valid session/JWT and opted-in consent; opt-in/out is enforced at the origin, not trusted from the client. Ingestion requires a session or signed device token. Admin APIs require SSO + RBAC (`autocomplete:moderate`, `autocomplete:analytics`), least privilege, and per-action audit. Service calls use mTLS.
- **Tenant/user isolation.** The route split and cache separation are security controls: shared caches only hold anonymous global data; per-user keys include a user hash and are never readable through the CDN. Responses are labelled with index/ranking versions, and a cache test suite checks that a personalized response can never be served from a shared key.
- **Encryption and keys.** TLS 1.3 externally (1.2+ minimum), mTLS internally; encryption at rest for Kafka, object storage, relational stores, and persistent Redis using KMS-managed keys. Snapshot files are checksummed and signed; blocklist projections are authenticated. Secrets are rotated and scoped; no secrets in client code or image layers.
- **Abuse, fraud, and moderation.** Rate limits, bot/behavioral scoring, device attestation where available, minimum distinct-user thresholds, per-identity contribution caps, quarantine, allowlist review, and incident kill switches. High-severity blocklists receive legal/trust-and-safety oversight; CSAM-like lists are handled through specialized controlled channels, not copied into this general index. Fraud signals integrate with the account-trust system and are retained per policy.
- **Injection and content safety.** Treat all query text as untrusted. Validate UTF-8 and length, reject control characters, normalize Unicode, and compare blocklists on a confusable skeleton. Encode output in JSON and at the client; never render suggestions as HTML; add CSP and safe URL handling for any linked suggestion. Prevent log injection by encoding query text before logging it.
- **Privacy and PII minimization.** Query logs can contain health, financial, location, or other sensitive text. Collect only what is needed: pseudonymous hashes for user/device/IP, raw query text only for a short-lived event topic with restricted access, and aggregates/derived samples for analytics. Do not use autocomplete logs to build advertising profiles. Personal history exists only after opt-in and is deleted on request. Raw logs are retained 7 days; de-identified samples 90 days; aggregates 13 months; personal history 30 days. Deletion removes serving stores within 24 h and backups within 30 days.
- **Consent, audit, and compliance.** Record consent version and timestamp; honor regional opt-out and deletion requests; run periodic access reviews. Audit logs cover moderation actions, blocklist changes, config/ranking changes, and privileged reads of raw data, retained 2 years. Treat GDPR/CCPA-style deletion, access, and data-residency requirements as assumptions to confirm with legal; do not claim PCI/HIPAA applicability without an explicit organizational decision.

## 12. Observability & Operations

- **SLIs/SLOs by path.** Anonymous availability and p50/p95/p99 latency; personalized availability and latency; non-empty suggestion rate; edge/Redis/in-process hit ratios; trending freshness and overlay presence; base snapshot age; moderation propagation lag and blocked-term audit rate; ingestion acceptance and dedupe rate; consent enforcement and cross-user isolation checks.
- **Metrics.** Per-path request rate, errors, latency histograms, `degraded` responses, status/error codes; cache hits and evictions; Redis hot-key latency; trie per-shard QPS, mmap page faults, RSS, GC pauses, snapshot/index versions; Kafka producer errors and consumer lag; Flink checkpoint duration, backpressure, window lateness, candidate and quarantine counts; moderation queue age, blocklist propagation lag, purge latency; CDN hit ratio and cache tag purge time. Avoid raw prefix terms as high-cardinality labels; use prefix length/hash buckets.
- **Logs and traces.** Structured logs with request ID, route, locale, cache outcome, index/ranking version, and prefix hash (not raw text) for debugging; raw query text is sampled/restricted and kept out of general logs. Trace spans for gateway, API, cache lookups, trie, trending, profile, filter, and response, with a tail-sampled trace for errors. Correlation IDs let a moderation action be traced from DB write to CDN purge to node version.
- **Dashboards and runbooks.** Dashboards for read SLOs, trie fleet health, cache hit ratio, trending pipeline, moderation queue/propagation, ingestion integrity, and cost. Runbooks: stale base snapshot, corrupt snapshot/rollback, trie node OOM, hot-prefix/cache stampede, Redis shard loss, Kafka/Flink backlog, moderation purge failure, poisoning incident, regional failover.
- **Deploy, rollback, and flags.** API rolling deploys with backward-compatible snapshot formats; snapshot canary (1% of a region for a fixed window) with rank diff and error comparison before fleet rollout; instant pointer rollback; ranking config and experiments behind versioned feature flags; kill switches for trending and personalization that fall back to base. Canary on streaming jobs with checkpointed savepoints.
- **Capacity and on-call.** Headroom checks for trie RAM (current + staging), node CPU at 2x peak, Kafka partition count, Redis memory, Flink state, and CDN purge capacity. Synthetic probes per region and locale exercise real prefixes and assert non-empty, safe results. Game days kill a trie node, a cache shard, a Kafka broker, and the blocklist store. Error budget policy pauses ranking/snapshot changes when burn rate exceeds threshold.

## 13. Cost Optimization

- **Cost drivers.** CDN egress (18 TB/day at current assumptions) is the largest; then trie fleet RAM (96 GB x ~20 nodes, roughly 1.9 TB), origin API compute for the always-origin personalized 15% and anonymous cache misses, Kafka/Flink streaming, query-event storage, machine moderation, and observability cardinality. A receive-only traffic spike also increases edge egress even if origin QPS is flat.
- **Unit economics.** At an illustrative USD 0.05/GB CDN egress, 18 TB/day is ~USD 900/day (~USD 328k/year), excluding discounts; origin egress after caching adds a smaller amount. Trie RAM at an illustrative USD 0.007/GB-hour is ~USD 9.8k/month (~USD 118k/year) for 1.9 TB. These are examples, not quotes; reserved capacity and committed-use discounts materially change them.
- **Caching and compression.** Push edge cache hit ratio above 95% with canonical keys, correct `s-maxage`/SWR, request collapsing, and locale-aware normalization that avoids duplicate entries for equivalent Unicode. Use Brotli/gzip JSON and keep the response small (top-K only, no internal scores). An in-process LRU absorbs the hottest prefixes before Redis, reducing Redis fleet size and tail latency.
- **Streaming and storage.** Emit only the bounded rising candidate set, not every prefix per query; checkpoint and aggregate in Flink before writing. Keep raw query events 7 days, then de-identified samples (for example 1%) and aggregates; use Parquet with partition pruning and object-storage lifecycle tiering. Snapshot retention is 3 versions; older build artifacts are deleted. Avoid storing duplicate top-K in both trie nodes and a separate queryable store unless the serving latency benefit pays for it.
- **Architectural trade-offs that trade freshness for cost.** Daily base rebuild instead of continuous rebuilding; minute-level trending rather than per-request real-time; fail to empty suggestions instead of over-provisioning every dependency; base-only degradation rather than keeping every cache tier fully redundant. Do not trade away serving-time safety filtering or cache isolation to save money.
- **Cardinality control.** Do not log raw query prefixes or high-cardinality experiment buckets at full fidelity; use hashed labels and sampling. Trace and log retention should follow the same privacy and cost rules as query events.
- **Procurement.** Reserved capacity for trie nodes and committed CDN pricing are the highest-leverage negotiations; evaluate a smaller node class if mmap page cache sharing across processes lowers the per-node RAM need, while preserving 2x headroom for swap and failover.

## 14. Scalability & Evolution

- **10x traffic** (120B requests/day, ~1.39M QPS average, ~3.47M peak): the edge and CDN scale horizontally. The first bottlenecks are origin QPS for personalized traffic (15% of 120B/day = 18B/day, ~208k average and ~520k peak), trie serving nodes (~174 at 20k each plus N+1), snapshot pull bandwidth during deployments, Kafka partitions (size the partition count for 10x at the start to avoid a costly re-key), and Redis hot shards. The next bottlenecks after that are the single-writer snapshot build's wall-clock time and metadata/manifest fan-out.
- **100x traffic** (1.2T requests/day, ~13.9M QPS average, ~34.7M peak): a global full-copy model is no longer reasonable. Shift to regional serving with per-region/local caches, prefix-range shards sized per region, precomputed/edge-filtered top-K for the hottest short prefixes, and a much larger but bounded streaming candidate pipeline. Origin personalized QPS must be handled by partitioning the profile store and per-user caches; cost per request becomes dominated by egress and edge capacity.
- **What breaks first.** At 10x: cache/Redis hot prefixes, trie node count and snapshot rollout bandwidth, Kafka/Flink state and lag, moderation queue throughput. At 100x: the global build pipeline, single-region snapshot distribution, and the assumption that every node can hold the catalog.
- **Re-sharding and migration.** Keep a versioned routing map (prefix range -> shard set). Add shards by building new shards from aggregates, dual-reading both maps, comparing top-K, then atomically switching the map; roll back by switching the previous map. Lists of locale/catalog shards are part of the manifest so a node can refuse mismatched maps. A hot prefix can be split into child ranges with the same procedure.
- **New catalogs and entity types.** Product titles, video titles, or map places are separate catalogs/locales with their own snapshots and ranking configs; they share the serving, trending, and caching machinery but not necessarily the same node fleet. Cross-catalog merged suggestions, if required, are an explicit fan-out at the API with synchronized versions and a bounded top-K merge.
- **Regions and residency.** Add a region by replicating object-storage snapshots, profile/moderation stores, and Kafka topics with the approved latency/replication mode, then warming trie nodes and enabling traffic. Locale routing can pin a request to a residency region while still serving anonymous global suggestions. Cross-region failover must respect which stores are allowed to replicate.
- **Index and ranking evolution.** Ranking weight changes are serving-config changes (no rebuild) pinned by version; new features that require extra signals are computed in the stream and exposed as overlays or versioned config; a new index format is built to a new snapshot version and dual-read before rollout. Keep the previous snapshot for rollback throughout the migration.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 prefix completion | Trie serving cluster | Compact radix trie with exact precomputed top-K per node; prefix normalized and routed to a full copy or shard | Corrupt or bad trie snapshot / ranking regression | Prefix corpus accuracy test; p95 latency load test; canary snapshot diff |
| FR2 base ranking | Trie snapshot builder + ranking config | Weighted base rank frozen in immutable snapshot; versioned ranking config at serving | Corrupt or bad trie snapshot / ranking regression | Offline rank-drift test across rebuilds; A/B experiment with guardrails |
| FR2 trending freshness | Kafka + Flink + trending overlay + Suggestion API | Completed-search events, dedupe, 5-min sliding windows with decay, bounded candidates, Redis zsets, serve-time merge | Query poisoning / bot burst | Spike-injection test measures time-to-surface and quarantine; freshness dashboard |
| FR3 safety | Moderation service + serving-time filter + CDN purge | Versioned blocklist projection checked before every response; confusable-skeleton normalization; quarantine; fail-closed | Moderation/profile DB primary failover; Query poisoning / bot burst | Red-team corpus + audit sample; time-to-removal drill; propagation-lag alert |
| FR4 locale/Unicode | Denormalization/routing layer + locale-scoped snapshots | BCP 47 allowlist, NFC/NFKC + case-folding, control-character rejection, per-locale cache keys | Corrupt or bad trie snapshot / ranking regression; Network partition between regions | Locale corpus tests per script; Unicode-equivalence cache test; invalid-input fuzzing |
| FR5 graceful degradation | Edge CDN + Suggestion API fallbacks | Hit/miss/fallback chain (edge -> local -> Redis -> trie; personalized -> global), 200 with `degraded`, circuit breakers, timeouts | Prefix cache (Redis) outage; Trending store outage | Fault-injection suite kills each dependency and asserts bounded valid responses |
| FR6 personalization/consent | Profile store + personalized endpoint + per-user cache | Opt-in consent version, recent-history ring, origin merge, `private, no-store`, per-user Redis TTL, invalidation | Moderation/profile DB primary failover; Regional outage | Cross-user cache isolation test; opt-out latency test; consent-enforcement audit |
| FR7 moderation operations | Moderation service, admin API, audit log | RBAC, keyset-paginated queue, optimistic concurrency, effective-dated versions, audit | Moderation/profile DB primary failover | RBAC tests; queue-age SLO review; audit completeness check |
| NFR latency/throughput | Edge, in-process LRU, Redis, trie replicas, Flink | Cache hierarchy, request coalescing, full-copy replicas at 100M, 2x trie headroom | Suggestion API/gateway instance crash or bad deploy; AZ outage | 2x-peak load test; latency histograms; failover-with-load test |
| NFR freshness/DR | Snapshot builder, mmap hot swap, multi-region replication, Kafka RF | Atomic pointer swap, versioned manifests, cross-region snapshot copies, replayable event log | Corrupt or bad trie snapshot / ranking regression; Regional outage | Snapshot rollback drill; regional failover drill; RPO/RTO measured |
| NFR privacy | Ingestion pipeline, profile store, retention jobs | Completed-search-only collection, keyed hashes, short raw retention, consent/opt-out, deletion jobs | Query poisoning / bot burst | DSAR dry run; deletion audit; raw-retention scan; privacy review |

## 16. Interview Follow-Up Questions

**1. How do you serve trending suggestions within minutes without rebuilding the trie?** Keep the immutable trie for the base and add a separate streaming path: completed-search events -> Kafka -> Flink sliding windows with decay -> Redis sorted sets per prefix -> serve-time merge with a weighted rerank. The base rebuild stays periodic (daily/hourly) because it is expensive and the overlay covers recency. The trade-off is two ranking sources and a best-effort overlay; the base cannot go stale beyond 24 h, and the overlay can be absent without breaking the read path.

**2. How do you personalize without breaking CDN caching, leaking one user's data, or colliding cache keys?** Split the routes: anonymous global suggestions are the only CDN-cacheable path and never receive credentials; personalization is an authenticated origin path with a per-user Redis cache and `private, no-store`. Do not use `Vary: Cookie` or `Vary: Authorization` on a shared cache; route separation makes the boundary explicit and testable. The anonymous cache key must include the canonical normalized prefix, locale, limit, and ranking epoch; two distinct locales, limits, or experiment variants must never share an entry, and a collision test should assert that. The trade-off is that personalized traffic always pays origin cost and cannot benefit from edge caching.

**3. How do you prevent query-log poisoning and bot-driven trends?** Count only completed searches, not keystrokes; require a session/device/user and rate-limit; dedupe per identity and per event; cap contribution per identity/subnet; require minimum counts and distinct-user diversity; detect spikes against a time-of-day baseline and quarantine suspicious terms for moderation. Keep the serving filter authoritative. The trade-off is that a real, fast news spike may wait for moderation or a short hold; that is preferable to serving manipulated or unsafe suggestions.

**4. What changes for 50 language markets and strict Unicode?** Every indexing and cache layer becomes locale-scoped, with locale-specific normalization, confusable mapping, tokenization for suggestion matching, and test corpora; short-prefix top-K tables multiply by locale. Locale routing can pin residency, and trie nodes may shard per locale. The trade-off is more nodes and caches, plus locale-specific moderation; a single global normalization rule would either miss matches or create false blocks.

**5. How do you evaluate ranking changes safely?** Use user-bucketed A/B tests at the origin for personalized paths; for anonymous cached paths, include the experiment as a versioned routing/cache-key component or run a canary at the serving tier, never by randomly mutating shared cached responses. Track acceptance/selection, follow-on completion rate, abandonment, p95 latency, safety incidents, and rank stability; use offline replay/NDCG-style checks before launch. The trade-off is that guarded online experiments take longer and cost cache variants, but they prevent a ranking regression from being masked by shared caches.

**6. A region loses access to the snapshot store at peak. What happens?** Nodes already serving keep their current mmap snapshot; new builds cannot be pulled, and the region reports a stale index version rather than failing. Users see slightly stale base suggestions plus live trending, not an error. If the region also loses profile or blocklist access, personalization falls back to global and safety-required candidates fail closed. Recovery is to restore object-storage access, validate checksums, warm the staging snapshot, and switch pointers; rollback is the previous verified version.

**7. What if the trending store is unavailable during a launch spike?** The Suggestion API serves base only and marks the response degraded; the edge may serve bounded stale where allowed. Flink keeps consuming and, once Redis recovers, the overlay repopulates from current windows (or from checkpoint/savepoint replay). The trade-off is accepting stale ranking during the outage to keep the search box fast and safe; the overlay is not a correctness dependency.

**8. What changes at 100x traffic or under strict residency?** At 100x, the single full-copy catalog model breaks: shard by prefix range, scale per-region cache tiers, and partition the profile store; the build pipeline and snapshot distribution become major bottlenecks. Under residency, pin locale/user traffic to approved regions, replicate only allowed data, and accept that a regional failover may be constrained. The trade-off is higher cost and operational complexity in exchange for latency, isolation, and compliance.
