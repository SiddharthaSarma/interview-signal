# Real-World Design: URL Shortener (TinyURL / Bitly)

A URL shortener turns a long destination URL such as `https://example.com/products/electronics/item-982134?ref=marketing` into a short link such as `https://short.ly/7aK9wQ3`. The product is read-dominated: clicks are served from cache and regional replicas, while link creation, ownership, auditing, expiry, and click analytics form the write and control paths. This note fixes one assumption set across the capacity, API, data, failure, and cost sections.

## 1. Problem Statement, Actors & Scope

Consumers and businesses use short links for sharing, printing, QR codes, and campaign measurement. A trustworthy shortener must redirect fast, resolve the correct destination, block malicious destinations, and let owners manage, expire, revoke, inspect, and delete links. The hard parts are not storing a string: they are issuing unique codes at write scale, serving $240{,}000$ redirects per second, keeping revocation and expiry dependable without destroying analytics, and keeping operations affordable across regions.

### Actors and stakeholders

- **Link owners, business users, and tenant administrators:** create links, set aliases or expiry, inspect near-real-time statistics, revoke/delete links, request bulk creation, and manage API keys, roles, quotas, and deletion requests.
- **Link visitors:** click a short link, expect a correct, fast redirect or a clear blocked/expired page; they may be redirected to a warning page for malicious targets.
- **Platform operators and trust-and-safety/security/compliance teams:** run the redirect fleet, storage, caches, event pipeline, moderation workers, and regional failover; own SLOs, incident response, malware/phishing policy, abuse appeals, audit access, retention, and erasure obligations.
- **Third parties:** safe-browsing and reputation feeds, email/QR publishers, browser and mobile clients, and downstream analytics consumers.

### Core use cases

1. **Create a link:** an authenticated caller submits a destination URL, optionally a custom alias and expiry, and receives a short URL.
2. **Redirect a click:** a visitor resolves a code or alias; the service validates status and expiry and returns the destination or a refusal page.
3. **Administer a link:** the owner updates an expiry, revokes a link, or requests deletion after erasure obligations complete.
4. **Measure clicks:** the owner reads near-real-time aggregate clicks by day and dimensions; analytics is deduplicated and bot-filtered.
5. **Block abuse:** a submitted destination is checked against blocklists, and suspicious links are quarantined.

### In scope

- Authenticated link creation, custom aliases in a reserved namespace, bulk creation with per-item results, idempotent retries, ownership/tenant authorization, rate limits, and audit logging.
- Public redirects by generated code and by custom alias, with expiry, revocation, quarantine, and deletion semantics.
- Near-real-time aggregate click analytics, deduplication, bot filtering, privacy-safe pseudonymous event handling, and retention.
- Abuse detection, quarantine, safe-browsing checks, and a warning/interstitial path.
- Multi-region active-active redirects, regional failover, disaster recovery, cost controls, and observability.

### Out of scope

- A public, unauthenticated link-creation API or anonymous ownership without an account/API key.
- Running a general-purpose web proxy, rewriting destination page content, or hosting destination content.
- Payment, billing, negotiated enterprise contracts, and real-time per-click raw event streaming; analytics is aggregate and near-real-time.
- Deep custom domains with customer-managed DNS in the first version; generated and custom paths use the service domain.

### Assumptions and constraints

- **Assumption:** $100\text{M}$ new links per day at baseline, with a $100{:}1$ read-to-write ratio and a $2\times$ peak factor.
- **Assumption:** a cloud-hosted, multi-tenant HTTPS service; codes are 7-character Base62 strings drawn randomly from a pre-generated pool whose baseline allocator is a Key Generation Service (KGS), with alternatives compared in section 8.
- **Constraint:** generated links use `/{code}`; custom aliases use a reserved `/a/{alias}` namespace. A link always has an internal generated code as its primary key; an alias is an additional public identifier in a separate unique registry, so the generated code space and alias namespace cannot collide on the redirect route.
- **Assumption:** expiry is optional; when `expires_at` is omitted, the default is five years, while permanent immutable links may opt out under section 8. Raw pseudonymous click events are retained 30 days; aggregate rollups are retained five years.
- **Assumption:** redirects are public and active-active across at least two regions; link writes are homed per tenant/key partition to locally replicated data. Disaster recovery targets RTO 15 minutes and RPO 5 minutes, with redirect continuity across region loss as the stronger goal.
- **Assumption:** the organization is subject to GDPR/CCPA-style deletion and access requests for enterprise tenants; no specific certification is claimed unless separately reviewed. Only `http`/`https` targets up to 2,048 characters are accepted, and redirect latency SLO excludes client transit.
- **Assumption:** default API limits are 600 creations/min/key, 10 bulk requests/min/key, and 5,000 redirects/min per client IP (tunable defaults, not protocol constants).

## 2. Functional Requirements

Requirements are prioritized and expressed as user-visible outcomes with acceptance conditions. Implementation mechanisms are chosen in later sections.

- **FR1 (P0) Authenticated creation.** An authorized caller can create a short link for a valid `http`/`https` destination and receives a stable short URL. Acceptance: a successful response returns the short URL and code; retrying a create with the same idempotency key and identical body does not create a second link.
- **FR2 (P0) Reliable redirect.** A visitor resolving an active code or alias is redirected with a temporary HTTP redirect to the exact destination. Acceptance: the response contains the correct `Location` for the stored destination; unknown codes return not found.
- **FR3 (P0) Custom aliases.** A caller can request a custom alias in the reserved `/a/` namespace. Acceptance: an unused alias becomes the public identifier; a duplicate or reserved alias is rejected with a conflict result and no link is created.
- **FR4 (P0) Lifecycle control.** An owner can set or change expiry, revoke a link, and request deletion; expired, revoked, and quarantined links stop redirecting within the stated propagation bound. Acceptance: after the request, redirects deny the link within 60 seconds; deletion removes owner-visible data within the erasure window.
- **FR5 (P1) Near-real-time analytics.** An owner can view aggregate clicks for their links, including bot-filtered and deduplicated counts, within five minutes of click occurrence. Acceptance: a known test event appears in the aggregate within five minutes, and a duplicate delivery does not double-count it.
- **FR6 (P1) Inspectable link history.** An owner can list links and analytics buckets with cursor pagination and stable ordering. Acceptance: iterating with returned cursors sees each owned item at most once and never sees another tenant's item.
- **FR7 (P1) Abuse protection.** A destination identified as malware or phishing is blocked or quarantined before or shortly after publication, and visitors receive a warning/interstitial instead of the destination. Acceptance: a known-safe-browsing hit is quarantined within five minutes and stops redirecting within the propagation bound; an appeal is recorded.
- **FR8 (P2) Bulk and immutable modes.** A caller can create multiple links in one authenticated request and can opt a specific immutable link into a permanent-redirect mode that accepts approximate analytics. Acceptance: bulk responses identify per-item success/conflict; permanent mode is refused for expiring links and clearly exposes the reduced guarantees.

## 3. Non-Functional Requirements

Targets are measurable and solution-neutral; the design must state how each is approximated or guaranteed. All targets are service SLOs or design targets, not claims of literal impossibility.

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability — redirects | Monthly success ratio of valid non-expired redirect requests across regions | 99.99% ($\approx 4.3$ minutes/month unavailability) | Redirects are the product's revenue and trust path; one region plus an AZ loss must not exhaust the budget. |
| Availability — management API | Monthly success ratio of authenticated create/manage requests | 99.9% | Writes are retryable and less frequent; a paused write tier is preferable to corrupting links. |
| Latency — redirect | Server-side p50/p95/p99, measured at the regional gateway excluding client transit | p50 $\le 15$ ms, p95 $\le 50$ ms, p99 $\le 100$ ms | Fast redirects reduce abandonment; cache-first reads and local expiry checks make this achievable. |
| Latency — creation | Server-side p99 for authenticated create | $\le 300$ ms | Creation includes validation, code allocation, durability, and an idempotency record; analytics is asynchronous. |
| Throughput | Sustained peak redirects and creates | 240,000 redirects/s and 2,400 creates/s at design peak | Derived in section 4; capacity must be provisioned for the peaks, not the averages. |
| Scalability | Headroom to grow reads/writes without redesign, and code-space runway | 10x reads/writes with linear cache/read shard growth; 5-year code occupancy below 50% at 10x plans | Prevents a hot partition or 7-character code exhaustion from becoming an outage. |
| Durability | Committed link and ownership records lost | No acknowledged link lost after a single-node or AZ failure; cross-region metadata RPO $\le 5$ minutes | Link metadata is the source of truth; analytics may be repaired from the event stream, but links must survive. |
| Consistency | Redirect visibility of revocation/expiry/quarantine; analytics freshness | Status changes effective within 60 s globally; analytics visible within 5 minutes; expired links never redirected after their expiry instant | Bounds user-visible staleness without pretending an AP redirect tier is linearizable. |
| Security & privacy | Unauthorized cross-tenant access; raw IP retention; known-malicious destinations | Zero unauthorized cross-tenant reads in authorization tests; no raw IP retained beyond session processing; 99% of known malicious targets blocked within 5 minutes | Ownership, privacy, and safety are product requirements; bounded detection replaces "never" claims. |
| Disaster recovery | Region-loss RTO for redirects and writes; RPO for metadata | Redirects keep serving from surviving regions; write failover RTO $\le 15$ minutes and RPO $\le 5$ minutes, verified quarterly | A regional outage must not take down links and must not duplicate or lose committed writes. |
| Observability | Detection and diagnosis | 99% of redirect requests emit metrics; SLO alerts fire within 5 minutes; sampled traces retain a correlation ID across redirect and event paths | Operators cannot defend the SLOs or debug cross-region failures without bounded telemetry. |
| Cost efficiency | Blended infrastructure cost per million redirects and creates | $\le$ USD 0.20 per 1M redirects and $\le$ USD 0.50 per 1M creates at the baseline mix, tracked monthly | Unit costs must be visible to make cache, retention, and permanent-link trade-offs explicit. |
| Moderation quality | Time to quarantine and false-positive handling | 99% of known-malicious URLs quarantined within 5 minutes; appeals acknowledged within 24 hours | Safety controls need measured latency and a review path, not a one-way blocklist. |

## 4. Capacity Estimation

Every input is labeled **Assumption**, **Target**, or **Derived**. Derivation uses the baseline assumption set.

| Quantity | Formula | Label | Value |
|---|---|---|---|
| Average new links | $100{,}000{,}000 / 86{,}400$ | Derived | $\approx 1{,}157$ writes/s (round to 1,200) |
| Peak writes | $1{,}157 \times 2$ (peak factor $2\times$ assumed) | Derived | $\approx 2{,}315$ writes/s (provision 2,400) |
| Read:write ratio | Product assumption | Assumption | $100{:}1$ |
| Average redirects | $1{,}157 \times 100$ | Derived | $\approx 115{,}700$ reads/s (round to 120,000) |
| Peak redirects | $115{,}700 \times 2$ | Derived | $\approx 231{,}500$ reads/s (provision 240,000) |
| Redirects per day | $100\text{M} \times 100$ | Derived | $10\text{B}$ redirects/day |
| Redirect response size | Headers plus tiny body | Assumption | 500 bytes average |
| Peak redirect egress | $240{,}000 \times 500\text{ B}$ | Derived | $\approx 120$ MB/s $\approx 1.0$ Gbps |
| Code space | $62^7$ | Assumption/derived | $\approx 3.52 \times 10^{12}$ codes |
| 1-year links | $100\text{M} \times 365$ | Derived | $36.5\text{B}$ codes = 1.04% occupancy |
| 5-year links | $100\text{M} \times 365 \times 5$ | Derived | $182.5\text{B}$ codes = 5.2% occupancy |
| Logical link storage | $100\text{M}/\text{day} \times 1\text{KB} \times 365 \times 5$ | Derived | $182.5\text{TB}$ over 5 years ($100$ GB/day; 1 year $36.5$ TB) |
| Physical replicated link storage | $182.5\text{TB} \times 3$ | Derived, replication assumption | $\approx 547.5$ TB at 3 copies |
| Raw click events | $10\text{B}/\text{day} \times 100\text{ B}$ | Derived, payload assumption | $\approx 1$ TB/day; 30-day retention $\approx 30$ TB raw; $\approx 90$ TB at 3 copies before compression |
| Aggregate rollups | $20\text{M}$ distinct clicked links/day $\times 128\text{ B} \times 365 \times 5$ | Assumption/derived | $\approx 36.5\text{B}$ rows $\approx 4.7$ TB logical; $\approx 14$ TB replicated |
| Cache working set and provisioned RAM | $20\%$ of $100\text{M}$ recently created links $\times 0.7\text{KB}$ | Derived/target | $\approx 14$ GB payload per active region; provision 64 GB per region with headroom and replicas |
| KGS reserve | $100\text{M}/\text{day} \times 30\text{ days} \times 8\text{ B}$ | Derived, reserve assumption | $\approx 3\text{B}$ keys $\approx 24$ GB; generator throughput must exceed peak demand |

**Growth table.** Code-space occupancy is computed against $62^7 \approx 3.52\text{T}$.

| Horizon | Avg writes/s | Peak writes/s | Avg redirects/s | Peak redirects/s | 5-year links | 7-char occupancy |
|---|---|---|---|---|---|---|
| Baseline | 1,157 | 2,315 | 115,700 | 231,500 | 182.5B | 5.2% |
| 10x | 11,570 | 23,150 | 1,157,000 | 2,315,000 | 1.825T | 51.8% |
| 100x | 115,700 | 231,500 | 11,570,000 | 23,150,000 | 18.25T | 518% (exceeds 7-char space) |

Architectural implications:

- A single database primary should not absorb $2{,}400$ write/s plus $240{,}000$ read/s; link data is sharded by code and redirect reads are served from regional caches/replicas. The $14$ GB hot working set fits in RAM, but 5-year storage of $182.5$ TB logical is a sharding and lifecycle problem, not a single-node problem.
- Seven characters leave ample runway at baseline ($5.2\%$ occupied at five years); at 10x, occupancy reaches $51.8\%$ and the service must begin issuing 8-character codes; at 100x, 7-character space is exhausted within the horizon, so 8-character codes are mandatory ($62^8 \approx 2.18 \times 10^{14}$, about $8.4\%$ occupied at 100x/5-year volume).
- Raw analytics at $1$ TB/day argues for stream aggregation, 30-day raw retention, and five-year rollups; the KGS must lease at least 1,200 keys/s average and 2,400/s peak with headroom, and a 30-day reserve avoids coupling generation to writes.

## 5. API Design

All management endpoints require a bearer token or API key with scoped permissions. Redirect endpoints are public. Errors use a consistent JSON envelope with a traceable `request_id`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/v1/links` | Bearer, `links:write` | Create one link; requires `Idempotency-Key`; supports custom alias, expiry, and redirect mode. |
| `POST` | `/api/v1/links/bulk` | Bearer, `links:write` | P2 bulk creation (up to 1,000 items/request); returns per-item outcomes and a job cursor for large batches. |
| `GET` | `/{code}` | Public | Resolve a generated 7-character code and redirect. |
| `GET` | `/a/{alias}` | Public | Resolve a custom alias from the reserved namespace and redirect. |
| `GET` | `/api/v1/links` | Bearer, `links:read` | Cursor-paginated list of the caller's/tenant's links. |
| `PATCH` | `/api/v1/links/{code}` | Bearer, `links:write` / owner | Change target, expiry, or redirect mode using `If-Match` version concurrency control. |
| `POST` | `/api/v1/links/{code}/revoke` | Bearer, `links:write` / owner | Revoke immediately; returns 204. |
| `DELETE` | `/api/v1/links/{code}` | Bearer, `links:write` / owner | Request erasure; revokes first, then hard-deletes metadata and analytics within the erasure window. |
| `GET` | `/api/v1/links/{code}/analytics` | Bearer, `links:read` / owner | Aggregate click buckets with `from`, `to`, `granularity`, and cursor pagination. |

**Create example** (idempotency prevents duplicates on retry):

```http
POST /api/v1/links
Authorization: Bearer <token>
Idempotency-Key: 4f7c2e1a-9d8b-4e1f-a0b2-1c3d4e5f6a7b
Content-Type: application/json

{"target_url":"https://example.com/products/electronics/item-982134","custom_alias":"summer-sale","expires_at":"2031-01-01T00:00:00Z","redirect_mode":"temporary"}
```

```http
201 Created
Content-Type: application/json

{"code":"7aK9wQ3","short_url":"https://short.ly/a/summer-sale","target_url":"https://example.com/products/electronics/item-982134","custom_alias":"summer-sale","expires_at":"2031-01-01T00:00:00Z","redirect_mode":"temporary","status":"active","version":1}
```

**Redirect examples.** Default mode is temporary with no shared caching; unknown codes return 404, expired/revoked links 410, and quarantined links a 451 warning page. A permanent-mode immutable link returns 301 with public cache headers and an approximate-analytics contract; 307 is optional when preserving a non-GET method matters.

```http
GET /7aK9wQ3 HTTP/2
302 Found
Location: https://example.com/products/electronics/item-982134
Cache-Control: private, no-store
```

Errors use the consistent JSON envelope described above (for example `alias_taken` with a `request_id`).

- `400` invalid target URL or alias grammar; `401` missing/invalid credentials; `403` caller lacks owner/tenant permission; `404` unknown redirect code; `409` alias conflict or `If-Match` version conflict; `410` expired/revoked redirect; `422` idempotency key reused with a different request body; `429` rate limit (with `Retry-After`); `451` quarantined destination.
- `Idempotency-Key` is stored for 24 hours with a request hash. A retry returns the original status/body; a mismatch returns 422.
- Listing uses opaque cursor pagination over `(created_at, code)` for links and `(bucket_start, dimension_key, code)` for analytics. Cursors are tenant-scoped and expire after 24 hours.
- Creation, bulk, and management calls are rate-limited per key and per tenant. Redirects have abuse-oriented fair-use limits; clients receive 429 rather than being sent through a degraded redirect path.
- The API is versioned in the path (`/api/v1`). New fields are additive; clients must tolerate unknown fields. Redirects are unversioned at the public path.

## 6. Data Model

The durable source of truth is a sharded key-value/document store optimized for primary-key lookups by code, with a separate strongly consistent alias registry. The conceptual schema is shown in SQL form; partitioning and replication notes are authoritative.

```sql
-- Sharded by hash(code); each code is globally unique.
CREATE TABLE short_links (
  code          CHAR(7) PRIMARY KEY,
  owner_id      UUID NOT NULL,
  tenant_id     UUID NOT NULL,
  target_url    TEXT NOT NULL,
  kind          VARCHAR(16) NOT NULL,        -- generated | alias
  status        VARCHAR(16) NOT NULL,        -- active | revoked | expired | quarantined
  redirect_mode VARCHAR(16) NOT NULL,        -- temporary | permanent
  expires_at TIMESTAMPTZ NULL, created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL, version BIGINT NOT NULL,
  delete_state VARCHAR(16) NOT NULL DEFAULT 'live' -- live | erase_pending | erased
);

-- Reserved custom-alias namespace; uniqueness is enforced here, independently of codes.
CREATE TABLE custom_aliases (
  alias VARCHAR(32) PRIMARY KEY, code CHAR(7) NOT NULL REFERENCES short_links(code),
  tenant_id UUID NOT NULL, created_at TIMESTAMPTZ NOT NULL
);

```

**Analytics entities are separate from link state:**

```sql
-- Raw pseudonymous events, event bus -> columnar store, 30-day TTL.
CREATE TABLE click_events (
  event_id UUID, code CHAR(7), clicked_at TIMESTAMPTZ, session_hash BYTES,
  referrer_host VARCHAR(255), country VARCHAR(2), device_class VARCHAR(32),
  is_bot BOOLEAN, source VARCHAR(16) -- origin | permanent_edge_miss
) PARTITION BY (code, day(clicked_at));

-- Deduplicated aggregates, five-year TTL, partitioned by code and day.
CREATE TABLE click_rollups_daily (
  code CHAR(7), day DATE, dimensions TEXT, verified_clicks BIGINT,
  raw_clicks BIGINT, bot_clicks BIGINT, PRIMARY KEY ((code, day), dimensions)
);
```

**Keys, partitioning, sharding, and replication:**

- `short_links` partition key is `code` (hash-distributed across shards). The redirect path needs only a point lookup, which is why a key-value/document store or a relational store used with a simple primary-key table can both work; the design favors the key-value path for operational linearity. Owner listing uses a secondary index over `(tenant_id, owner_id, created_at, code)`.
- `custom_aliases` is partitioned by `alias` and routed to the alias home shard for uniqueness checks. Alias creation is strongly consistent; a duplicate insert returns 409 and no link is committed. The `/a/` route means an alias string that happens to equal a generated code is still unambiguous.
- Redirect reads are served from regional replicated read replicas and caches. Writes are homed per tenant/key-pool region to avoid multi-region write conflicts; replication is asynchronous with an RPO target of 5 minutes. A single row's ownership and status update is linearizable on its home shard.
- Analytics is partitioned by `(code, time bucket)` in the stream and by day in storage, avoiding a permanent hot partition for one viral code while preserving aggregate order by code. Consumer deduplication keys on `event_id`.

**Lifecycle and consistency:**

- Expiry is evaluated at redirect-read time from the stored `expires_at`; it is not dependent on a cleanup job. A batch sweeper marks expired rows and reaps them later. This avoids a mass `DELETE` that would lock huge ranges.
- Revocation and quarantine update `status` and `version` on the home shard, then publish an invalidation event. Read replicas and caches converge within the 60-second bound; expiry itself is locally checkable even if a cache is slightly stale.
- Deletion is two-phase: logical revoke, then hard delete of link metadata and alias mapping within the erasure window (target 30 days, expedited where required). Analytics rows are keyed by code and are removed by a deletion workflow; aggregate buckets that include the deleted link must be dropped or recomputed so the owner can no longer query them.
- `redirect_mode = permanent` requires no expiry and an immutable target; it is rejected for expiring or already revocable links. Changing mode or target bumps `version`.
- Schema evolution is additive: add nullable fields with defaults, deploy read/write code that tolerates both shapes, backfill asynchronously, then tighten constraints. For a breaking analytics schema, dual-write to a new event version and replay from the retained stream. No destructive migration runs online.

**Data lifecycle summary:**

| Data | Location | Retention / deletion |
|---|---|---|
| Link metadata | Sharded durable store, 3-way replicated | Life of link; default 5-year expiry; erasure within the stated window |
| Raw click events | Durable event stream, then columnar store | 30 days (privacy); no raw IP, only rotating session hash/coarse dimensions |
| Aggregate rollups | Columnar store | 5 years, or sooner on erasure |
| Audit/security logs | Append-only security log | Organization policy, assumed 12 months, access-restricted |

## 7. High-Level Architecture

```mermaid
flowchart TD
  Client["Client browser or mobile app"] --> Edge["Global edge and geo-routing"]
  Edge -->|"default 302/307: cache bypass"| GW["Regional gateways A and B"]
  Edge -. "opt-in 301 cache hit" .-> Client
  GW --> RD["Redirect fleets A and B"]
  GW --> MGT["Link management fleets A and B"]
  RD --> CA[("Regional caches A and B")]
  RD --> DBS[("Link stores: A write home, B replica")]
  MGT -->|"fenced home forwarding"| DBS
  DBS -. "asynchronous global replication" .-> DBSB[("Region B link store replica")]
  MGT --> ALIAS[("Alias registry, home-sharded")]
  MGT --> KGS["KGS allocation over durable pre-generated pool"]
  RD -. "best-effort click events" .-> BUS["Durable event bus"]
  DBS -. "outbox and status events" .-> BUS
  MGT -. "invalidation events" .-> BUS
  BUS -. "at-least-once" .-> MOD["Moderation workers"]
  BUS -. "at-least-once" .-> ANA["Analytics workers"]
  ANA --> OLAP[("Columnar analytics store, raw 30d and rollups 5y")]
  MGT -. "purge permanent-edge entries" .-> Edge
```

Solid arrows are synchronous request hops; dashed arrows are asynchronous event or control hops. Redirects never wait for analytics or moderation completion.

### Component responsibilities

- **Global edge and regional gateway:** terminates TLS, routes to the nearest healthy region, authenticates management APIs, applies tenant-aware rate limits, and caches only opt-in permanent 301 responses. It bypasses cache for temporary redirects so click and revocation semantics remain dependable.
- **Redirect fleet:** stateless cache-first lookup, status/expiry enforcement, response headers, and best-effort event emission with bounded local buffers.
- **Link management fleet:** validation, idempotency, KGS allocation, durable link/alias writes, lifecycle APIs, deletion workflows, and invalidation publication.
- **Key allocation service (KGS):** pre-generates unique 7-character Base62 keys and leases disjoint ranges to workers; details are in sections 8 and 9.
- **Link stores and alias registry:** durable source of truth for state, ownership, status, and uniqueness, with cross-region asynchronous replication and explicit failover.
- **Regional caches and local caches:** absorb $>95\%$ of redirect reads; cache entries include status and expiry so stale values still enforce expiry.
- **Durable event bus:** carries click events, outbox change events, invalidation messages, and moderation signals with at-least-once delivery.
- **Moderation workers:** safe-browsing checks, reputation updates, quarantine, appeals, and propagation of status changes.
- **Analytics workers and columnar store:** deduplicate, filter bots, aggregate, and retain near-real-time rollups; raw retention is short and privacy-bounded.

### Request and event flows

**Default redirect (synchronous until response, asynchronous analytics):**

1. The client resolves the host; the edge sees no cache entry because default responses are `no-store`, routes to the nearest healthy region, and the gateway applies abuse controls (synchronous).
2. The redirect fleet checks its local hot cache, then the regional cache, coalescing concurrent misses; a miss queries a read replica by `code` (synchronous).
3. It evaluates `status` and `expires_at` against authoritative time. Active links return 302/307 with `private, no-store` and the exact `Location`; expired/revoked, quarantined, and unknown links return 410, 451, and 404 (synchronous response).
4. Before replying, the fleet enqueues a minimal click event into a bounded local buffer; a background producer batches events to the durable bus (asynchronous).
5. Analytics workers deduplicate by `event_id`, flag bots, and roll up counts within five minutes; moderation may later quarantine a target and publish an invalidation (asynchronous).

**Creation (synchronous commit, asynchronous follow-up):**

1. The caller authenticates at the regional gateway; management service checks quota, validates URL/alias syntax, checks the idempotency record, and performs a fast cached blocklist precheck (synchronous).
2. The management service obtains a 7-character code from its leased KGS pool, rejects custom-alias conflicts, commits the link/alias row and outbox on the home shard, and returns 201 (synchronous commit). Cache warm-up, full safe-browsing scan, analytics metadata, and key-pool replenishment run asynchronously; an abuse hit flips status to quarantined and invalidates cached entries.

**Permanent opt-in redirect (edge-cached):** a link explicitly created with `redirect_mode = permanent` and no expiry may be cached as a 301 at the edge and in browsers. Only origin misses generate click events, so counts are approximate and labeled with the source; revocation is best-effort purge and cannot retract copies already cached by third-party browsers/intermediaries. Permanent mode is refused for links requiring dependable revocation or expiry.

### Storage and caching choices

| Component | Choice | Justification |
|---|---|---|
| Link metadata | Sharded key-value/document store with point lookup by code | Only primary-key lookups are needed; linear horizontal scale and multi-region replication fit $182.5$ TB and $240$k reads/s. |
| Ownership/listing | Tenant/owner-partitioned index | Cursor pagination by creation time avoids unbounded scans; ownership is checked on every management call. |
| Cache | Redis-style cache-aside with local hot cache and versioned entries | Most read traffic is repeats; a short TTL plus invalidation bounds staleness while keeping the DB out of the hot path. |
| Event pipeline | Partitioned durable log plus idempotent consumers | Decouples redirect latency from analytics and moderation; supports replay and reconciliation. |
| Analytics store | Columnar store with TTL and pre-aggregation | Raw events are high-volume but short-lived; aggregates are small enough to retain for five years. |
| Permanent-link edge cache | Opt-in edge/browser 301 cache | The only safe place to trade analytics/revocation guarantees for offload; default tracking traffic must not use it. |

Related fundamentals: [Caching](hld-caching.md), [CAP & Consistency](hld-cap-consistency.md), [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md), [CDN & Media](hld-cdn-media.md), [Distributed Systems](hld-distributed-systems.md), and [Rate Limiter](hld-design-rate-limiter.md).

## 8. Component Deep Dives

### 8.1 Short-Code Generation: KGS Primary, Alternatives Compared

Seven Base62 characters provide $62^7 \approx 3.52\text{T}$ codes, which is $5.2\%$ occupied by five years of $100\text{M}/\text{day}$ links. Six characters would offer only $56.8\text{B}$ codes and would exhaust at this rate, so seven is the minimum baseline length. The generation mechanism is the first decision an interviewer will probe.

```mermaid
flowchart TD
  Need["Need unique 7-character Base62 code per link"]
  Need --> Hash["Option A: hash target URL and truncate"]
  Need --> Id["Option B: database auto-increment or Snowflake ID, then Base62"]
  Need --> Kgs["Option C: pre-generated random pool leased by a KGS"]
  Hash --> HashCost["Collision checks and retries; birthday collisions expected at scale"]
  Id --> IdCost["Deterministic without collisions; sequential codes leak volume and can be enumerated"]
  Kgs --> KgsCost["Chosen: random, non-sequential, no runtime collision retries; needs durable leasing"]
```

- **Hash and truncate:** at $182.5\text{B}$ links in $3.52\text{T}$ slots, the birthday approximation gives about $N^2/(2M) \approx 4.7 \times 10^9$ collisions over five years, and even $36.5\text{B}$ links in one year yields about $1.9 \times 10^8$ expected collisions. Every collision requires a database check and salt retry, adding write latency and unbounded retry behavior. Hash truncation is not acceptable at this scale.
- **Database auto-increment or Snowflake IDs:** deterministic, collision-free, and simple. Sequential IDs reveal business volume and make enumeration trivial, so they require an offset/permutation or encrypted mapping. A 64-bit Snowflake ID in Base62 needs about 11 characters, not 7, and introduces a global clock/sequence dependency across regions. It is a reasonable fallback if codes need not be opaque.
- **KGS (chosen):** a generator pre-computes random 7-character Base62 codes and stores them in a durable pool with a unique constraint. Workers lease disjoint ranges and consume codes in $O(1)$ with no collision round-trip. Codes are opaque and non-enumerable, and code length can grow to eight characters later without breaking existing links. A small single-region service would prefer simpler auto-increment; deterministic-ID use cases would prefer Snowflake-style IDs.
- **Allocation and namespace safety:** keys are never reused; a lease is fenced, and an expired lease is reconciled against committed links before any key returns to the pool, so a crash may waste keys but must not duplicate them. The pool only issues generated `/{code}` identifiers, while custom aliases live in `/a/{alias}` under the alias registry, so the namespaces cannot route ambiguously even if a string appears in both.

### 8.2 Redirect Strategy, Caching, and Analytics Consistency

**Chosen default: 302 Found (or 307 when method preservation matters) with no shared caching.** The proof is direct: if a shared cache or browser serves a redirect without contacting the origin, the origin receives no request and therefore cannot emit a click event for that request. Any shared cache for the default path reduces analytics completeness, and it also gives an out-of-date destination after revocation. To claim dependable click capture and fast revocation, the default response must be `Cache-Control: private, no-store` and must bypass shared caches, while the analytics pipeline independently bounds loss from overload.

- Default temporary mode: no shared cache; origin receives the click, emits a best-effort event, and answers 302/307. The SLO says status changes propagate within 60 seconds and aggregates appear within five minutes; it never claims that every event is captured during an outage.
- Revocation/expiry: `expires_at` is checked on every read against authoritative time, so an expired link cannot redirect even if a cached record still exists. Revocation/quarantine flips `status`, bumps `version`, writes an outbox invalidation, and invalidates caches; TTL is the fallback bound. Without a cache hit the service reads a replica that may lag, so the 60-second convergence bound is explicit.
- Permanent opt-in mode: `301` with a long public cache TTL and a browser-visible analytics/revocation trade-off. Only links explicitly immutable and non-expiring may use it. Origin misses (and edge logs where available) are approximate; counts must be labeled `source=permanent_edge_miss` and never presented as complete. Purges are best-effort because intermediary/browser caches cannot be guaranteed to honor them. Permanent mode is rejected if expiry or dependable revocation is required.
- Cache invalidation contract: cache entries include `status`, `expires_at`, and `version`; status-dependent decisions are re-evaluated locally, so a stale active target still checks expiry. Changes publish invalidation keyed by code; consumers delete entries and decrement version; regular TTL caps worst-case staleness. Edge purge is an explicit API operation and a best-effort operation for permanent links only.

### 8.3 Caching, Hot Keys, and Cache-Miss Behavior

- **Read path:** local LRU hot cache (top 1,000 codes per node) → regional cache cluster → read replica → error. Cache values are small records containing target, status, and expiry rather than just the URL; this prevents a stale active entry from serving a revoked or expired link.
- **Cache-aside and TTL:** populate on miss with a few minutes TTL plus jitter; invalidate on status/target/alias changes via the event bus. Write-through is avoided because redirects are read-dominated and the home shard remains the source of truth; read-through/write-through alternatives reduce application logic but complicate invalidation.
- **Stampede:** a hot code expiring can trigger many simultaneous misses. Each node coalesces misses per code (single-flight), uses short per-key locks or request coalescing, and randomizes TTLs. The primary database has request deadlines and concurrency limits; if it cannot answer, the redirect fleet serves an error rather than amplifying a retry storm.
- **Hot keys:** a viral link can concentrate $50{,}000$ requests/s on one code. Local caches and query coalescing absorb repeats without shared-cache analytics loss; regional hot keys are replicated/cached across nodes. Partitioning analytics by time bucket prevents one code from pinning a single stream partition. A hot code should not be allowed to exhaust a database shard's connection pool; per-key concurrency limits isolate it.
- **Negative caching:** unknown codes get a very short negative-cache entry to blunt enumeration while keeping newly created links visible quickly. Ownership reads always go to the primary/home shard, not a stale replica, for read-after-write behavior.
- **Cache availability:** if the cache cluster fails, redirect requests fall back to read replicas under strict concurrency limits; latency degrades but correctness (expiry/revocation) does not. If the cache returns corrupt data, schema/version validation rejects the entry and forces a reload.

### 8.4 Click Analytics Pipeline, Deduplication, and Privacy

- **Event capture:** the redirect fleet emits minimal events (event ID, code, timestamp, hashed session, referrer host, coarse country, device class, bot flag, source) from a bounded in-memory buffer. Emission is off the redirect critical path; when the buffer is full it drops or samples events rather than blocking, increments a drop metric, and alerts the analytics SLO.
- **Delivery and deduplication:** producers are idempotent, events are partitioned by `(code, time bucket)`, and consumers commit offsets only after durable write. At-least-once duplicates are absorbed by `event_id` deduplication and idempotent merge; two retries of one request do not double-count because the ID is generated once at the origin response and reused, while a browser retry is a legitimate new click. Repeated clicks from one session in a short window remain raw clicks and are filtered separately; verified counts use event ID and bot/session rules.
- **Bot filtering:** user-agent heuristics, known crawler lists, referrer patterns, missing/implausible geography, and high-frequency automated patterns flag events. Counts are shown as verified clicks, raw requests, and filtered bot clicks. Filtering is heuristic, so its limitations and measured error rates are exposed rather than hidden behind a single "accurate" number.
- **Privacy:** no raw IP is stored. A rotating, per-day salted hash supports abuse/session de-duplication without a stable identifier; coarse country and device class are recorded. Raw events expire after 30 days; aggregate buckets live five years. Link deletion and right-to-be-forgotten requests remove raw events and owner-visible rollups for affected codes through an erasure job with an audit record. IP and target URLs are minimized in logs.
- **Freshness and consistency:** stream workers aggregate into one-minute buckets, then roll up to daily; the owner sees aggregates within five minutes. Event ordering is not required for counts. If moderation or deletion occurs, previously counted events remain part of historical totals unless the link is erased; users see status-aware notes where needed.
- **Alternative:** synchronous analytics writes in the redirect path would add database load and latency and make a broker outage a redirect outage. Batch-only hourly analytics would be cheaper but violate the near-real-time requirement; the chosen stream-plus-rollup path balances both.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Code generation | Pre-generated 7-character Base62 pool leased by KGS | DB auto-increment, Snowflake ID, truncated hash | Random and non-enumerable with no collision round-trip; accepts pool operations and some key wastage. Hash has birthday collisions; sequential IDs leak volume and Snowflake needs about 11 chars. |
| Custom aliases | Separated `/a/` namespace with unique alias registry | Share the generated code namespace with a unique index | Prevents route ambiguity and lets alias uniqueness be strong without stalling random key generation; adds a second lookup path. |
| Redirect status | 302/307 with `private, no-store` | Always 301 | Preserves origin click visibility and revocation; costs origin load and egress. 301 is available only as an explicit immutable opt-in. |
| Permanent links | Opt-in edge-cached 301 with approximate analytics and no reliable revocation guarantee | Cache default redirects at the edge | Offloads genuine traffic but cannot satisfy analytics or revocation; keeping it opt-in makes the contract honest. |
| Link storage | Sharded key-value/document store with a home-shard write region | Single relational primary | Fits point lookups, horizontal storage, and $100{:}1$ read-heavy traffic; sacrifices SQL flexibility and cross-entity transactional features. |
| Cache strategy | Cache-aside with local hot cache, versioned entries, and invalidation | Read-through cache or write-through | Predictable invalidation and stampede control; adds explicit application logic. |
| Analytics processing | Asynchronous partitioned stream with at-least-once delivery and ID dedup | Synchronous analytics write or hourly batch | Keeps redirect latency independent of analytics; accepts approximate/degraded capture under backpressure rather than claiming lossless tracking. |
| Abuse handling | Fast cached precheck plus asynchronous full scan and quarantine | Synchronous full scan at creation | Synchronous scanning adds unbounded third-party latency; asynchronous scanning may publish briefly before quarantine, bounded by the five-minute target. |

## 9. Distributed Systems Considerations

- **Consistency and CAP/PACELC posture:** redirects are an AP read path with bounded staleness (60 seconds for status, immediate local enforcement of expiry). Link ownership, alias uniqueness, and status transitions are CP on the home shard. Analytics is eventually consistent and idempotently repairable. The service does not claim linearizable redirects across regions; it bounds the visible staleness.
- **KGS allocation without duplicates:** the durable pool is the source of truth. A region allocator atomically claims a disjoint lease with a conditional write, recording owner, lease ID, and expiry. Workers include the fencing token when committing a link, so a paused or partitioned worker whose lease was reassigned cannot commit under the old lease. Leases are large enough to amortize allocation but small enough to limit loss. Redis `SPOP` is useful only as a fast front over a durable source where popped keys are never reinserted; using it alone risks lost keys or, worse, reissues after a failover. If a worker crashes, its leased keys are reconciled against committed codes before any return to the pool; ambiguous keys are retired. Keys are never reused, so a duplicate can only arise from a lost lease, which fencing and reconciliation prevent. Expiry and lease decisions use NTP-synchronized authoritative time with a safety margin; a lease is not reassigned until expiry plus margin, and time-bucketed analytics accepts late events with replay correction.
- **Multi-region identifiers and writes:** generated codes are globally unique by construction from the shared durable pool, so no region-local sequence is needed. Internal row IDs use UUIDv7/ULID generated region-locally; no global sequence or clock-ordered code is required for correctness. Tenant writes are homed to a region; cross-region write forwarding uses the same idempotency key and fencing, so a retry cannot create a second link. Alias creation hashes to its home shard, avoiding a split-brain "both aliases win" outcome.
- **Cache consistency and invalidation:** each update writes the durable row first, then emits an invalidation through the outbox. Consumers delete cache entries; cache values carry status, expiry, and version, and expiry is checked at read time. A missed invalidation is bounded by TTL. A deletion tombstone is written before cache purge so a late backfill cannot resurrect a deleted link. This prevents a stale hit after revocation and prevents split-brain writes between caches.
- **Hot keys and partition skew:** one viral code can create a hot cache key, hot stream partition, and hot database shard. Local hot caches and miss coalescing absorb read concentration; analytics uses time-bucketed keys to spread stream load. Per-key concurrency limits protect the home shard. The system accepts that a single hot link may be served from local RAM across many nodes rather than trying to shard one row.
- **Idempotent analytics and writes:** create is idempotent via the key+body hash; analytics is idempotent via `event_id` and replace-by-key merges. Outbox rows are retried until acknowledged, consumers tolerate duplicates, and dead-lettered events are replayed after fixing the handler. Reconciliation jobs compare link state to index/cache state and replay event streams to correct rollups. This makes at-least-once delivery safe rather than merely tolerated.
- **Backpressure, timeouts, retries, and circuit breakers:** every dependency call has a deadline and a retry budget; retries use exponential backoff with jitter and only for idempotent operations. Redirect latency is isolated from analytics by bounded buffers: when the buffer is full, events are dropped/sampled and counted. Circuit breakers open on consecutive failures to the database, alias registry, or moderation provider; redirects then use local stale-with-expiry-aware data if possible, or return a bounded error rather than piling on. Bulk creation is asynchronous above a batch limit to prevent synchronized bursts.

## 10. Failure Scenarios & Recovery

The durable link store and alias registry are the sources of truth for redirect semantics; the durable event bus is the replay source for analytics within its retention. Repair is idempotent: consumers are keyed, writers are idempotent, and reconciliations compare source to derived state.

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / repair | Consistency caveat |
|---|---|---|---|---|---|
| App fleet / bad deploy | Error-rate and latency alerts, canary health checks, synthetic redirect probes | Requests hitting bad nodes fail or return wrong headers | Load balancer drains failing nodes; previous version keeps serving; feature flag disables new code paths | Roll back canary, replay failed creates from idempotency keys, re-run cache warm-up | Analytics may miss events from failed nodes; status updates from committed requests remain in the store |
| Database primary / home shard failure | Write errors, replication lag, leader election events | Creates and management calls fail in the affected home; redirects may continue on caches/replicas | Writes fail closed with retryable 503; redirect reads use replicas unless expiry/revocation authorization cannot be met | Promote a replica or fail over the home shard within RTO; replay outbox; reconcile allocation leases | Committed cross-region writes within RPO are preserved; an in-flight create may succeed after retry via idempotency |
| Read replica lag or failure | Replication lag metric, read error rate, probe checks | Freshly created or revoked links may redirect stale in one region | Redirects serve from local caches and healthy replicas; writes remain at home | Remove lagging replica from rotation, catch up, rebuild caches; bounded by 60 s status propagation | Redirect staleness is explicit, never silently linearizable |
| Cache cluster failure | Miss/error spike, cache health, latency increase | Redirect latency rises; database load spikes | Local hot cache and read replicas take traffic under concurrency limits; requests may queue or 503 at the limit | Add/replace cache nodes, warm from hot-key set, restore TTL policy | Slower but expiry check remains correct; analytics is emitted on origin path |
| Event bus / broker failure | Producer errors, consumer lag, buffer-full alerts | Analytics freshness slips; moderation signal delayed; redirects unaffected | Bounded local buffers fill, then sample/drop events with metrics; redirects continue; temporary loss may be unavoidable beyond buffer | Reconnect and replay from durable retained offsets/backup; reconcile rollups; alert SLO breach | Events dropped after buffer exhaustion are lost; counts are marked degraded, not recreated as exact |
| Network partition between regions | Inter-region probe failures, replication delay, cross-region write errors | Cross-region status visibility and writes degrade; local redirects can continue | Keep each region serving local cached reads; write forwarding stops with retries bounded; failover planning | Heal partition, replay replicated events, compare link/alias versions and resolve by home-shard authority | Split-brain redirects across regions can disagree for longer than 60 s; home shard remains authoritative |
| Availability-zone failure | AZ health checks, node loss, load balancer errors | Capacity drops; brief errors during failover | Surviving AZs carry traffic with reduced headroom; writes continue if quorum remains | Rebuild nodes, rebalance, restore caches, verify lease fencing | No link loss if write quorum survives; analytics may be delayed |
| Regional outage | Region probes, traffic shift, missing regional telemetry | Users routed to another region; latency increases; writes for that region's home have nowhere to go | Active-active redirects serve from surviving regions; writes are refused or queued until failover; caches evicted as needed | Promote failover home, redirect DNS/geo-routing, reconcile RPO window and lease ranges | Writes not globally replicated before failure may be lost up to the 5-minute RPO; redirects converge from the other region |
| Data corruption or bad migration | Checksum/consistency jobs, canary writes, anomaly detection, integrity alerts | Wrong destinations, duplicate aliases, or missing links for affected range | Quarantine affected shard/code range; versioned read path or rollback binary; block writes to corrupted range | Restore from backup to a new shard, replay the outbox, reconcile aliases, re-run moderation, validate with spot checks | Recovery is point-in-time; recent updates after backup may be reconstructed only from the event stream and replay |
| KGS pool exhaustion / allocator failure | Pool level, lease error rate, create latency, generation lag | Creation fails; redirects continue | Creation fails closed (no duplicate codes) and returns retryable errors; reads unaffected; emergency generation re-enabled | Restore allocator, expand generation, reconcile leases, retire ambiguous keys, backfill pool | No duplicate codes; at worst keys are wasted, and creation is paused rather than unsafe |
| Alias-registry shard failure | Alias write/read errors, conflict anomalies, shard health | Custom alias creation fails; generated-link redirects continue | Generated links still work; alias creation disabled until registry healthy; alias redirects read replica if available | Promote/warm registry shard, recheck uniqueness with conditional writes, reconcile home ownership | Alias uniqueness is not relaxed; a stale replica must not accept a duplicate |

Recovery semantics in one line: links and aliases recover from durable replicas/backups plus the outbox; analytics and caches are derived and repaired idempotently; KGS keys are retired, not reused; the home shard adjudicates conflicts.

## 11. Security & Compliance

- **Authentication and authorization:** management APIs require a validated bearer token or scoped API key. Tokens bind to an owner and tenant; every management read/write checks `tenant_id` and `owner_id` against the resource. Admin actions require a separate role and are audited. Redirects are public by design; there is no authorization on a click.
- **Tenant isolation:** row ownership is enforced in the data path, not only in the API layer. Storage access is scoped per tenant; alias lookup and listing indexes include tenant filters. Bulk jobs carry the tenant context and cannot resolve codes from another tenant.
- **Encryption and secrets:** TLS 1.2+ in transit, encryption at rest for link storage, analytics, backups, and message logs. Keys are managed by a KMS/secret manager with rotation; API keys are stored hashed, never in logs. Databases use least-privilege identities and separate read/write credentials.
- **Abuse and moderation:** destination URLs are validated to `http`/`https` only, checked for private/loopback/metadata targets to prevent server-side request abuse where scanning, and screened against blocklists and safe-browsing feeds. A fast cached precheck reduces latency; a full asynchronous scan can quarantine within the target window. Quarantined links return a warning page, not the destination. Appeals are logged and reviewed. Domain reputation, new-account throttle, alias reserved-word checks, and per-tenant quotas limit bulk abuse. Scans themselves must not follow arbitrary redirects or expose internal networks.
- **Rate limits and bulk controls:** per-key and per-tenant creation limits prevent runaway scripts; bulk requests are capped and may be queued. Redirect abuse limits target abusive automated traffic without blocking normal clients; 429 responses include retry guidance. Custom aliases cannot impersonate reserved infrastructure paths or brand/security-sensitive names.
- **Privacy and data minimization:** accounts/owners are PII, links can be sensitive, and click data is personal-adjacent. Store no raw IP; retain only rotating salted session hashes, referrer host, coarse country, and device class. URLs, tokens, and request bodies are redacted from routine logs; debug sampling requires explicit access. Analytics access is scoped to owners.
- **Deletion and right to be forgotten:** a verified deletion request revokes the link first, removes alias mappings, deletes link metadata, and drops owner-visible analytics for the code; raw events are tombstoned and expire within 30 days, or sooner by the erasure workflow. Backups follow an expiring lifecycle with a documented restoration exclusion. Audit records containing legal basis are retained only as required by organizational policy. GDPR/CCPA-style handling is an assumed requirement, not a claimed certification; data residency would route tenant data to approved regions subject to those legal constraints.
- **Audit logging:** append-only audit records capture API key creation/rotation, link create/update/revoke/delete, alias changes, bulk jobs, moderation decisions, administrative access, and data exports, with actor, tenant, request ID, time, and outcome. Audit logs are access-restricted and monitored for tampering.

## 12. Observability & Operations

**SLIs, SLOs, and error-budget management:**

| SLI | SLO / target | Alert example |
|---|---|---|
| Redirect success ratio | 99.99% monthly | Page if 5-minute error ratio exceeds 5%; ticket at 1% burn |
| Redirect p99 latency | $\le 100$ ms monthly | Page if p99 > 250 ms for 10 minutes in two regions |
| Creation success ratio and p99 | 99.9%, $\le 300$ ms | Page on 5-minute error ratio > 2% or p99 > 1 s |
| Analytics freshness | P95 ≤ 5 minutes | Ticket if consumer lag > 5 minutes; page if > 30 minutes |
| Revocation/expiry propagation | ≤ 60 seconds globally | Page if sampled revocation probes exceed 60 s |
| Cache hit ratio and origin load | ≥ 95% target | Ticket if hit ratio < 90% or replica QPS > 120% of plan |
| Abuse quarantine latency | 99% known hits ≤ 5 minutes | Page if moderation backlog > 5 minutes or quarantine pipeline halted |

A 99.99% monthly availability target leaves an error budget of $0.01\% \times 30 \times 24 \times 60 \approx 4.3$ minutes per month. Burn-rate alerts should page before the budget is exhausted, not only after the monthly report. Change freezes and rollback gates apply when a region has consumed most of its budget.

**Metrics and logs:** track redirect rate by status, latency histograms, cache hit/miss, local-cache hit, single-flight coalescing, read replica lag, write latency, idempotency replays/conflicts, KGS lease age and pool depth, event buffer depth/drops/consumer lag, moderation queue age, alias conflicts, and per-tenant error budgets. Do not use raw `short_code` or target URLs as high-cardinality metric labels; aggregate or sample. Logs include `request_id`, region, code hash (not target URL by default), status, and latency; tokens, raw IPs, and full query strings are redacted. Metrics are retained longer than sampled traces.

**Tracing and correlation:** propagate a request/correlation ID from the edge through the redirect and into emitted event metadata; use head/tail sampling with a bounded budget. A click trace can connect the redirect response to its analytics event without exposing private targets. Prefix/tenant dimensions are included only when approved for privacy.

**Dashboards, runbooks, and change management:**

- Dashboards: regional redirect health and latency, redirect error budget burn, cache hit and origin amplification, DB write/read and replication lag, KGS pool/lease depth, broker lag and event drops, moderation queue, cost per 1M redirects.
- Runbooks: cache stampede and origin saturation; database failover and home-shard promotion; alias conflict investigation; KGS exhaustion/lease reconciliation; event-bus replay and analytics reconciliation; abuse false-positive appeal; region failover and DNS/geo shift; privacy deletion verification.
- Deployments: canary one region, synthetic redirect and create probes, compare error/latency/cache metrics, then expand region by region. Roll back on SLO burn or error increase. Feature flags gate permanent-mode caching, moderation prechecks, bulk limits, and code-length changes. Capacity checks use peak projected load plus headroom; quarterly load tests and fault-injection drills validate failover, cache loss, broker outage, and lease reconciliation.

## 13. Cost Optimization

Cash amounts are stated in USD; all unit costs are illustrative assumptions for comparison, not current vendor quotes.

**Major cost drivers:**

- **Egress:** at $10\text{B}$ redirects/day and an assumed 500-byte average response, traffic is about $5$ TB/day ($\approx 150$ TB/month). At an illustrative USD 0.05 per GB blended egress, that is roughly USD 7,500 per month, before cache/replica and analytics egress. This is the largest variable cost for a shortener, which is why permanent-mode edge offload is tempting and why it must be opt-in.
- **Durable link storage:** $182.5$ TB logical in five years, about $547.5$ TB at three copies. At an illustrative USD 0.05 per GB-month blended storage cost at year five, replicas alone are roughly USD 27,000 per month; early years are lower. Storage growth is steady, not spiky, so lifecycle and tiering matter more than burst capacity.
- **Cache and request operations:** hot working set is about $14$ GB per active region; provisioned RAM plus replicas is a material fixed cost. A 95% cache hit ratio avoids roughly 95% of backend read operations; origin requests after caching are still governed by cache and replica cost.
- **Analytics, moderation, and logging:** $1$ TB/day raw at 30-day retention is about $90$ TB at three copies before compression; columnar compression and rollups reduce this materially. Ingest/compute and the stream dominate analytics cost, while external safe-browsing calls, duplicate scans, and verbose logs/cardinality can become a long-tail cost; cache reputation by domain hash, sample logs, and avoid per-code metric labels.

**Optimization levers and trade-offs:**

- **Cache hit ratio engineering:** local hot cache, coalescing, cache-aside TTL jitter, and pre-warming after writes reduce backend and analytics CPU. Push hit ratio too high with very long TTLs and revocation converges more slowly; the 60-second SLO is the guardrail.
- **Retention, aggregation, and tiering:** raw events 30 days, rollups five years, link metadata in low-cost durable key-value storage rather than an expensive relational cluster, audit logs archived per policy. Aggregate in stream so dashboards do not replay raw events and five-year queries use compact rollups; avoid a general-purpose OLAP warehouse. Shorter raw retention reduces privacy risk and cost, while longer retention must be justified by a query or compliance need.
- **Edge offload for immutable links:** an opt-in permanent 301 can avoid origin redirect work for the subset of truly immutable links. The savings are real, but they are paid for in approximate analytics and best-effort revocation. Do not apply edge caching to tracked/revocable 302s to chase cost.
- **Moderation and compute efficiency:** domain/reputation caching and async rescan reduce expensive moderation lookups, while aggressive prechecks add creation latency and may false-positive. Use stateless small-footprint services, HTTP/2/3 connection reuse, batched event producing, reserved capacity/savings plans for steady load, and autoscaling on request rate rather than CPU alone.
- **Cost target and unit economics:** at the baseline mix, egress + backend operations + analytics should support a target of at most USD 0.20 per 1M redirects and USD 0.50 per 1M creates, with cost per redirect falling as hit ratio and permanent-link share rise. A monthly dashboard breaks cost into egress, storage-replica, cache, analytics ingest, moderation, and logging per million requests, and flags when a hit-ratio drop is causing a cost spike.

## 14. Scalability & Evolution

**1-year and 5-year growth.** One year adds $36.5\text{B}$ links ($1.04\%$ of the 7-character space, about $36.5$ TB logical); five years add $182.5\text{B}$ links ($5.2\%$, about $182.5$ TB logical) with roughly $30$ TB/day of raw click traffic expected to compress before long-term storage.

**At 10x traffic:** averages move to $11{,}570$ writes/s, $1{,}157{,}000$ redirects/s, and peaks to $23{,}150$ writes/s and $2{,}315{,}000$ redirects/s. Five-year links reach $1.825\text{T}$, or $51.8\%$ of 7-character space, so the service must start issuing 8-character codes before that horizon. The design scales out by adding cache/read nodes and read replicas linearly, adding write shards for the home-shard fleet, and expanding event-bus partitions. Re-sharding uses hash slots with a consistent-hash ring: dual-read old/new placement, backfill, then cut over one slot range at a time.

**What breaks first (ordered):**

1. **Home-shard write capacity and alias conflict checks:** creation grows with writes and bulk jobs; a tenant hotspot can saturate one shard. Mitigate with tenant-aware shard routing, bulk queueing, and monitored per-tenant write quotas.
2. **Analytics stream volume and partitions:** at 10x, click ingestion grows with reads ($1.16\text{M}$/s average at 10x; $11.6\text{M}$/s at 100x), while current partitions cannot absorb unbounded events. Use time-bucketed keys, streaming aggregation, backpressure, and sampled overflow, and accept a lower analytics fidelity under extreme load.
3. **Cache working-set and cross-region bandwidth:** more distinct hot codes and higher read rates require larger caches and more inter-region replication; local hot caches absorb the skewed head. Connection density at load balancers and gateways becomes a scaling limit; use connection pooling and more ingress capacity.
4. **KGS generation/lease throughput and code space:** at 100x, writes average $115{,}700$/s and 7-character space is exhausted at $18.25\text{T}$ links over five years. Move to 8-character codes ($62^8 \approx 2.18 \times 10^{14}$), with new pools and a versioned KGS allocation path; old 7-character links remain resolvable forever.
5. **Storage and backup windows:** at 100x, five-year link storage is $18.25$ PB logical ($54.75$ PB at three copies) and raw events would be $100$ TB/day. Shard, compress, tier, and keep raw retention short; otherwise backup/restore time dominates the RTO.

**Evolution path:** add regions with local redirect/cache fleets and tenant-home routing; add cells for tenant isolation; make alias-registry sharding explicit with deterministic assignment and online migration; version event schemas additively and dual-write during the transition; add new public identifier types (for example, QR payload metadata) as additive fields without changing the redirect route. At 100x, every component is horizontally replicated and the code-length transition, not the redirect lookup, is the main migration risk; test the old/new code paths and pool reconciliation before switching new allocations.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 authenticated idempotent creation | Gateway, management fleet, KGS, link store | Bearer scope + `Idempotency-Key` body hash + atomic lease/code commit + outbox | Database primary/home-shard failure | Concurrent retry test; fault-injected primary failover; idempotency replay metric |
| FR2 reliable 302/307 redirect | Edge bypass, redirect fleet, regional cache, replicas | Cache-aside lookup, status/expiry check, `private, no-store` response | Cache cluster failure; read replica lag | Synthetic redirect probes; 240k rps load test; cache-loss drill |
| FR3 custom alias uniqueness | Alias registry, management fleet | Reserved `/a/` route; home-sharded unique alias insert; 409 conflict path | Alias-registry shard failure | Concurrent duplicate-alias test; registry failover test |
| FR4 expiry, revocation, deletion | Management fleet, link store, event bus, caches, deletion workflow | Status/version update + invalidation event + local expiry check + TTL bound + two-phase deletion | Cache cluster failure; network partition | Revocation propagation probe; expiry boundary test; deletion audit verification |
| FR5 analytics freshness and dedup | Event bus, analytics workers, columnar store | Bounded best-effort buffers, idempotent producers, `event_id` dedup, minute-to-daily rollups | Event-bus/broker failure | Replay test with duplicate events; freshness dashboard; bot-filter sample review |
| FR7 abuse quarantine | Moderation workers, safe-browsing feed, gateway precheck | Cached sync precheck, async full scan, quarantine status, warning page, appeal log | Event-bus/broker failure; app fleet / bad deploy | Known-malicious URL injection test; quarantine latency SLO alert |
| NFR availability 99.99% | Multi-region edge/geo-routing, redirect fleets, replicas | Two active redirect regions, health-based routing, home-shard failover runbook | AZ failure; regional outage | Quarterly region-kill chaos drill; monthly SLO error-budget review |
| NFR durability and DR | Global link store, outbox, backups, alias registry | Quorum/home-shard durability + async replication + restore drills with RPO/RTO gates | Data corruption; regional failover | Point-in-time restore drill; RPO/RTO measurement; outbox replay reconciliation |
| NFR security and privacy | Gateway, KMS, hashed identifiers, moderation, erasure workflow, audit log | Least-privilege auth, TLS/at-rest encryption, rotating salted session hash, no raw IP, audit events | Bad deploy causing privacy regression; data corruption | Privacy deletion drill; access-control test suite; audit review gate |
| NFR cost efficiency | Cache, lifecycle jobs, stream aggregation, edge opt-in | 95% hit target, 30-day raw TTL, compressed rollups, tiering, log sampling, immutable edge offload | Cache failure driving read cost up | Monthly unit-cost dashboard and review gate; cost-per-million alert |

## 16. Interview Follow-Up Questions

**1. Why not cache the default 302 at the edge to absorb 240,000 QPS?** This is the central trade-off. If an edge cache answers a redirect, the origin gets no request, so it cannot log that click; revocation also becomes stale until cache expiry. The only consistent contract is default 302/307 with no shared cache and dependable origin analytics, plus an explicitly opt-in permanent 301 mode for immutable, non-expiring links where the product accepts approximate analytics and best-effort revocation. Edge offload is then a product choice with a visible guarantee change.

**2. Why choose a KGS over a database auto-increment or Snowflake ID at 100x?** At 100x, five-year volume is $18.25\text{T}$ links, far beyond $62^7 \approx 3.52\text{T}$; 8-character codes are required anyway. Snowflake/auto-increment is deterministic and works, but sequential IDs expose volume and enumeration, and Snowflake needs about 11 Base62 characters plus a global sequence/clock dependency. Truncated hashes produce billions of expected collisions at this scale. KGS gives random, opaque 7-character codes with no runtime collision round-trip, at the cost of durable pool generation, leasing, and key Reconciliation. A smaller or deterministic-ID-focused system might reasonably choose auto-increment or Snowflake instead.

**3. A whole region goes dark during a viral campaign. Walk through redirects and creation.** Redirects continue in the surviving active region: geo-routing shifts traffic, local caches and replicas serve codes, and expiry is checked locally. A hot link's requests concentrate on surviving nodes and should be absorbed by local caches and coalescing; the analytics stream accepts degraded capture and may sample. Creation for tenants homed in the failed region cannot commit until promotion: the home shard is promoted within the 15-minute RTO, committed links are restored from replication with up to 5 minutes RPO loss, and writers retry with the same idempotency key. The KGS reconcile job retires or recovers leases from the failed region so no codes are reused or duplicated. The incident review must quantify the analytics gap caused by buffer exhaustion rather than claiming complete capture.

**4. The event bus is down for 45 minutes. What happens to redirects and analytics?** Redirects stay healthy because event emission is off the critical path with bounded buffers. As buffers fill, the fleet records drops and samples, and consumers lag; the analytics freshness SLO will breach. Moderation full scans also lag, so synchronous precheck and cached blocklists remain important. After recovery, workers replay retained offsets, deduplicate by event ID, and reconcile rollups; events dropped after buffer exhaustion are irrecoverable and must be reported as degraded. The production lesson is to alert on consumer lag and drop rate before the analytics SLO is breached.

**5. How do you satisfy a right-to-be-forgotten request for a link and its historical analytics?** Verify the requester, revoke the link first, delete alias mappings and link metadata, and drop owner-visible analytics for that code. Raw events are tombstoned and removed within 30 days or by the expedited erasure job; aggregate rows containing the code are deleted or recomputed so the owner cannot query them. Caches are purged using the deletion tombstone so a late cache fill cannot resurrect the link. Audit logs keep only the legal/process basis required. If exact historical re-computation is needed, the event stream and backups may retain pseudonymous events within their retention window, so the privacy review must state which backups are restored and how erasure is propagated to them.

**6. What changes if the product demands exact, deduplicated click counts and edge caching?** It cannot have both an origin-bypassing cache and exact origin click counts. The choices are: (a) drop edge caching for tracked links and rely on origin events with idempotent, at-least-once delivery and dedup; (b) move counting to signed edge logs, accepting approximate counts and delayed ingestion; (c) use client-side identifiers/beacons, which raises privacy and ad-blocking problems and still loses events. Exact counts also require a strict lossless pipeline with no best-effort dropping, which conflicts with keeping analytics off the redirect critical path. The practical contract is bounded loss, dedup, bot filtering, and clearly labeled approximate permanent-mode counts.

**7. How do you cut redirect infrastructure cost by 40% without misleading analytics users?** First measure unit cost: egress, cache, replica reads, analytics ingest, and logs. Then raise cache hit ratio and local-cache absorption, compress and shorten raw retention, reduce log cardinality, and apply steady-state reserved capacity. For the portion of traffic that is genuinely immutable and non-revocable, migrate those links to an explicitly labeled permanent 301 mode with edge caching and approximate analytics, and exclude it from the dependable-analytics SLO. Split the dashboard into tracked vs permanent traffic so a cost reduction produced by moving tracked traffic into edge caching cannot be reported as a full-service cost cut with unchanged guarantees.
