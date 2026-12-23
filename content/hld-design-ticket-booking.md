# Real-World Design: Ticket Booking & Seat Reservations

This note designs a Ticketmaster-style ticketing platform for high-demand on-sales: browse events, inspect a venue seat map, atomically hold specific seats across a fan's session, pay, and receive a confirmed ticket, all while 100k+ fans compete for a few thousand seats within seconds. It is deliberately distinct from [SKU flash sales](hld-design-ecommerce.md): inventory is seat-level, contiguous-seat selection spans many rows, holds must expire, seat maps are visual read models, and a waiting room gates access before inventory is even touched.

## 1. Problem Statement, Actors & Scope

A headliner announces a stadium tour; 500k fans enter the waiting room at the same second for 40k seats. The product must show each fan an accurate seat map, let them pick up to 8 seats atomically, hold those seats for 5-10 minutes, and complete payment without ever selling the same seat twice. A wrong seat map is a support disaster, an oversell is a legal liability, and a slow on-sale collapse loses the entire event's revenue.

### Actors and stakeholders

| Actor | Responsibility / stake |
|---|---|
| Fan / buyer | Browse events, select seats, hold, pay, receive ticket; expects fair access and clear availability. |
| Organizer / venue | Owns event, pricing tiers, seat blocks, on-sale schedule; needs real-time inventory visibility and sales reports. |
| Platform operations | Runs on-sales, controls admission rate, freezes inventory, handles incidents. |
| Customer support | Investigates failed holds, expired holds, pending payments, duplicate charges. |
| Payment service / PSP | Authorizes and captures funds; owned by the payment domain, integrated via `hld-design-payment-ledger.md`. |
| Fraud & security | Detects bots, scalpers, seat-map scraping, credential abuse, bulk purchases. |
| Platform engineering / SRE | Owns SLOs, capacity, DR, audit, and schema evolution. |

### Core use cases

- Read: search/browse events, fetch a venue seat map with live availability, poll or subscribe to availability updates.
- Write: atomically hold multiple seats, release a hold, start a checkout with a hold, receive a payment result, confirm the order, cancel/refund before the hold expires.
- Fair access: join a waiting room for a hot on-sale, receive an admission token, present it when entering the inventory service.
- Trust & safety: block automated bulk buying, enforce per-fan caps, audit every inventory change.
- Operations: adjust inventory blocks, release stuck holds, reconcile orders, replay failed payment events.

### In scope

- Event discovery, venue and seat modeling, seat-map snapshots and availability read projections.
- Authoritative seat ownership, multi-seat holds, expiry, leases, release, and confirmation.
- Waiting room and admission tokens for spike management.
- Checkout orchestration to the payment service boundary, idempotency, order state machine, compensation.
- Anti-bot controls at edge and admission layers, admin inventory controls, audit trail.
- Notifications of hold/order outcomes.

### Out of scope

- PSP contracts, card storage, chargeback handling, and ledger internals (delegated to [Payment Ledger](hld-design-payment-ledger.md)).
- Ticket scanning, entry gates, and physical event operations.
- Secondary resale market and dynamic pricing algorithms.
- Long-term CRM, marketing, and recommendation systems (may read event data asynchronously).

### Assumptions and constraints

- **A1 (Assumption):** A hot on-sale sees **100k+ concurrent fans** in the waiting room; edge bursts reach **100k QPS** for short windows.
- **A2 (Assumption):** A venue has **5k-80k seats**; a fan may hold **up to 8 seats** per event in **5-10 minute holds** (default 7 min).
- **A3 (Assumption):** Payment is delegated to the payment service/PSP via an async, idempotent API; PCI scope stays outside this system.
- **A4 (Assumption):** Events are partitioned by `event_id`; one region is the writer for an event's seat inventory, other regions serve reads.
- **A5 (Assumption):** Organizers expect sales reports within seconds and an auditable history of every seat-ownership change for 7 years.
- **A6 (Assumption):** Data-subject deletion applies to PII, not to the immutable financial/audit record; identifiers are tokenized.

## 2. Functional Requirements

| ID | Priority | Requirement | Testable acceptance condition |
|---|---|---|---|
| FR1 | Must | Fans can search and browse events by date, venue, artist, and location. | A search returns matching events with cursor pagination; p95 < 200 ms for a cached catalog. |
| FR2 | Must | Fans see a venue seat map showing per-seat availability, price tier, and block structure. | Snapshot response carries an `eventVersion`; no seat shown as available can later be sold at that version without a version or conflict signal. |
| FR3 | Must | A fan can atomically hold 1-8 specific seats for a bounded time. | Either all requested seats become HELD for the same fan and hold, or none do; hold expires at `expiresAt` and seats become available again. |
| FR4 | Must | A successful hold can be taken to checkout, with payment handoff performed exactly once. | Retrying checkout with the same idempotency key returns the same order and never creates a second payment attempt. |
| FR5 | Must | Fan can release a hold or cancel; payment success confirms seats; hold expiry releases them. | Release is idempotent; confirmation transitions hold -> sold; expired holds cannot be confirmed. |
| FR6 | Should | Hot events route fans through a waiting room that admits at a controlled rate. | With 100k fans, admission rate is bounded; admitted-but-idle fans can be re-queued with a fair, explainable ordering. |
| FR7 | Should | The platform detects and throttles bots/scalpers and enforces purchase caps. | Repeat automated patterns are challenged or blocked; a fan cannot exceed the per-event seat cap across sessions. |
| FR8 | Should | Organizers/admins can inspect and adjust inventory, hold pools, and reconcile stuck orders. | Admin changes are authorized, audited, idempotent, and visible in the audit log within seconds. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | On-sale edge-to-purchase availability | 99.95% monthly (on-sale window 99.9%) | Revenue is concentrated in minutes; a failed on-sale is unrecoverable. |
| Latency - browse | Search p50 / p95 / p99 | 80 / 200 / 500 ms | Fans abandon slow discovery; cache-friendly. |
| Latency - seat map | Snapshot p50 / p95 / p99 | 50 / 150 / 400 ms | Visual read model must feel live at 100k concurrent viewers. |
| Latency - hold | Hold p50 / p95 / p99 | 40 / 150 / 400 ms | Contended write; DB round trips dominate. |
| Latency - checkout | Checkout accept p50 / p95 / p99 | 100 / 300 / 800 ms excluding PSP | Handoff must be fast; PSP latency is bounded by its own SLO. |
| Throughput | Sustained/peak admitted requests | 2k holds/s per event; 100k QPS at edge | Edge absorbs burst; inventory service works at admitted rate. |
| Scalability | Events and concurrent on-sales | 10k events/year, 5 concurrent hot events, 10x traffic headroom | Partitioning by event must scale horizontally. |
| Durability | Committed seat/order state | 11 nines when DB guarantees it; RPO 0 within region via synchronous replica | Sold seats and paid orders are financial records. |
| Consistency | Seat ownership | **Zero double-sell**; linearizable per seat; DB authoritative | Oversell is the defining correctness invariant. |
| Consistency - reads | Seat map, search | Eventual, bounded by cache TTL + version invalidation; stale cache must never authorize a sale | Availability reads may lag; writes never trust the cache. |
| Security & privacy | Authz, abuse, PII | 100% writes authenticated; PII minimized and tokenized; PCI out of scope | Ticketing is a fraud target and holds personal data. |
| DR | RTO / RPO | RTO 15 min, RPO 5 min cross-region (metadata); RPO 0 in-region | Regional loss should pause, not corrupt, an on-sale. |
| Observability | Metric/trace coverage | 100% of hold/checkout requests traced; double-sell alarm at any occurrence | Must prove the invariant and localize failures. |
| Cost | Cost per sold ticket | Target < 2% of ticket face value in platform infra (assumption) | Margin is thin relative to high absolute volume. |

## 4. Capacity Estimation

All figures below are **Assumption**, **Target**, or **Derived** and are consistent with section 1.

| Input | Label | Value |
|---|---|---|
| Monthly active fans / DAU | Assumption | 50M MAU / 5M DAU |
| Concurrent fans on a hot on-sale | Assumption | 100k+ (design target 200k) |
| Edge burst | Target | 100k QPS |
| Seats per event | Assumption | 5k typical, 80k max |
| Seats per hold / hold duration | Assumption | up to 8 / 7 min default (5-10 range) |
| Sold events per year | Assumption | 10k events, average 60% sell-through |
| Reads per viewer during on-sale | Assumption | 1 seat-map fetch / 5 s |
| Average order payload | Derived | ~2 KB (3 tickets, buyer metadata tokenized) |
| Seat row size | Derived | ~200 B (state, hold_id, version, block, price tier) |

**Derived QPS.**
- Seat-map reads: $200{,}000 \text{ viewers} \div 5\text{ s} = 40{,}000$ QPS. Raw snapshot ~600 KB; gzip ~80 KB, so edge egress is $40{,}000 \times 80\text{ KB} = 3.2\text{ GB/s}$; with 99% CDN hit rate origin sees ~32 MB/s.
- Hold attempts: 200k fans, 10% try at once at open = 20k requests in the first second (Target), admitted by the waiting room at **2k/s**; DB hold transactions sustain 2k/s with 8-seat worst case.
- Checkout: 5k seats per hot event / 10 min = ~8 orders/s average; a 3-second green-wave burst of 500 orders/s is the target. Payment calls are async, so this is an orchestration rate.
- Event catalog/search: 5M DAU x 20 searches = 100M/day = ~1.2k QPS average, peak factor 8 => ~10k QPS, served from cache/CDN.

**Storage.**
- Seat ownership: 10k events x 5k seats = 50M rows/yr x 200 B = 10 GB/yr; 5 years = 50 GB (after event archival, cold).
- Orders/tickets: 10k events x 5k x 60% = 30M tickets/yr = 10M orders/yr x 2 KB = 20 GB/yr; 5 years = 100 GB.
- Holds: 1M holds/day x 0.5 KB = 500 MB/day; TTL 24 h after expiry => ~1 GB hot.
- Queue tokens: 1M tokens x 300 B = 300 MB per hot on-sale; 5 concurrent hot events => 1.5 GB, TTL 2 h; rebuildable.
- Outbox/audit: 100M rows/yr x 1 KB = 100 GB/yr; 7-year retention => ~700 GB in cheap archival storage.
- **1-year and 5-year totals:** the listed durable items sum to ~130 GB/yr (10 GB seat state + 20 GB orders/tickets + 100 GB outbox/audit). Over five years that is ~0.65 TB of new state, plus ~0.7 TB at the 7-year audit retention and small hot holds/queue state. At **10x** ~1.3 TB/yr and ~6.5 TB accumulated over 5 years; at **100x** ~13 TB/yr and ~65 TB over 5 years (plus audit retention), with audit dominating.

**Bandwidth.** Seat-map snapshots dominate egress: 3.2 GB/s at peak is CDN-only; origin ~32 MB/s. Search is ~30 MB/s at 10k QPS x 3 KB. Orders are negligible.

**Architectural implications.** The authoritative store is a small, write-heavy (2k/s) sharded database, so one primary per event shard suffices; 100k QPS must never reach it — the waiting room is the throttle. Seat maps are read-dominated and cacheable, so CDN + a versioned projection is mandatory. Queue tokens and holds are small and TTL-bound, fitting in a cache tier that is rebuildable from the database.

## 5. API Design

All fan endpoints are HTTPS + `Authorization: Bearer <JWT>`; anonymous browsing is allowed for FR1. Writes require an `Idempotency-Key` header. Admin endpoints require a scoped service token and mTLS. Responses use an error envelope `{"error":{"code","message","retryable","requestId"}}`. Pagination is keyset-based: `?cursor=<opaque>&limit<=100`. APIs are versioned in the path (`/v1`).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/v1/events?q=&date=&venue=&cursor=` | Public | Search/browse events (FR1) |
| GET | `/v1/events/{eventId}` | Public | Event detail, on-sale schedule, state |
| GET | `/v1/events/{eventId}/seatmap?section=&version=` | Public | Seat-map snapshot with availability and version (FR2) |
| POST | `/v1/events/{eventId}/holds` | Fan | Atomically hold 1-8 seats (FR3) |
| GET | `/v1/holds/{holdId}` | Owner | Hold state and expiry |
| DELETE | `/v1/holds/{holdId}` | Owner | Release hold (FR5) |
| POST | `/v1/holds/{holdId}/checkout` | Owner | Create order and hand off to payment (FR4) |
| GET | `/v1/orders/{orderId}` | Owner | Order and payment state |
| GET | `/v1/orders/{orderId}/payment-status` | Owner | Poll PSP result after unknown outcome |
| POST | `/v1/waiting-room/{eventId}/tokens` | Public/device-attested | Join queue, obtain admission token (FR6) |
| GET | `/v1/waiting-room/{eventId}/tokens/{token}` | Token holder | Queue position/admission state |
| POST | `/v1/admin/events/{eventId}/inventory` | Admin | Block, release, or move seats (FR8) |
| GET | `/v1/admin/events/{eventId}/holds` | Admin | Inspect active/stuck holds |
| POST | `/v1/admin/events/{eventId}/reconcile` | Admin | Reconcile orders/payments (FR8) |

**Seat-map snapshot.** Cacheable: `ETag: "event-123-v42"`, `Cache-Control: public, max-age=2, stale-if-error=10`. `eventVersion` increments on every ownership change; clients that submit a hold with an older version may receive `409 SEAT_MAP_STALE`, but the server always re-validates against the DB.

```json
{"eventId": "evt_123", "eventVersion": 42, "currency": "USD",
 "blocks": [{"blockId": "A", "section": "Floor", "rows": [
   {"row": "A1", "seats": [
     {"seatId": "A1-01", "status": "available", "tier": "P1", "priceCents": 18900},
     {"seatId": "A1-02", "status": "held", "tier": "P1", "priceCents": 18900}]}]}]}
```

**Atomic multi-seat hold request/response.**

```http
POST /v1/events/evt_123/holds
Authorization: Bearer <fan-jwt>
Idempotency-Key: 4f1c2a2e-8d3b-4a9e-9d0f-3a1b2c3d4e5f
Admission-Token: q_7f0c...
Content-Type: application/json

{"seats":["A1-01","A1-02","A1-03"],"expectedVersion":42}
```

```json
{"holdId": "hold_9981", "eventId": "evt_123", "seats": ["A1-01","A1-02","A1-03"],
 "state": "HELD", "expiresAt": "2026-09-01T19:07:00Z", "totalCents": 56700, "currency": "USD"}
```

**Hold conflicts and stale reads.**

```json
{"error":{"code":"SEAT_UNAVAILABLE","message":"Some seats are no longer available","retryable":false,"requestId":"req_abc","conflicts":["A1-02"]}}
```

Checkout is idempotent and returns an order id plus a payment handoff URL; unknown PSP outcomes are resolved asynchronously:

```http
POST /v1/holds/hold_9981/checkout
Idempotency-Key: 0c8a...
{"paymentMethodToken":"pm_tok_...","contactEmail":"fan@example.com"}
```

```json
{"orderId":"ord_5512","state":"PAYMENT_PENDING","paymentUrl":"https://pay.example/redirect/...","amountCents":56700}
```

**Waiting room.** `POST /v1/waiting-room/evt_123/tokens` returns a `token`, a coarse `positionBucket` (not an exact rank, to limit inference and scraping), and `admitted` state. The client polls every 2-5 s with backoff or uses SSE; the token is presented as `Admission-Token` on hold writes. Tokens carry a TTL and HMAC signature; admission is enforced server-side.

**Error semantics.** `400` malformed, `401` unauthenticated, `403` forbidden/scalper-blocked, `404` unknown, `409` conflict/stale/queue not admitted, `410` hold expired, `422` business rule (seat cap), `429` rate-limited with `Retry-After`, `402`/`503` payment dependency unavailable, `5xx` internal. Every write error is safe to retry only with the same idempotency key. Rate limits: per JWT/device/IP at edge (e.g., 30 hold attempts/min, 10 queue polls/min), plus global per-event admission control.

## 6. Data Model

Seat ownership is modeled in a relational, strongly consistent store with per-event horizontal partitioning. A venue's static seat map is metadata; event seat state is mutable.

```sql
CREATE TABLE event (
  event_id        UUID PRIMARY KEY,
  tenant_id       UUID NOT NULL,
  venue_id        UUID NOT NULL,
  starts_at       TIMESTAMPTZ NOT NULL,
  sale_starts_at  TIMESTAMPTZ NOT NULL,
  state           TEXT NOT NULL,            -- SCHEDULED|ON_SALE|PAUSED|ENDED
  seat_map_version BIGINT NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL
);
CREATE TABLE venue_seat (
  venue_id   UUID NOT NULL,
  seat_id    TEXT NOT NULL,                 -- e.g. A1-01 (stable across events)
  row_label  TEXT NOT NULL,
  section    TEXT NOT NULL,
  block_id   TEXT NOT NULL,
  x, y       NUMERIC,                       -- map coordinates
  tier_id    TEXT NOT NULL,
  PRIMARY KEY (venue_id, seat_id)
);
CREATE TABLE seat_inventory (
  event_id   UUID NOT NULL,
  seat_id    TEXT NOT NULL,
  block_id   TEXT NOT NULL,                -- local partition key suffix
  state      TEXT NOT NULL,                -- AVAILABLE|HELD|SOLD|BLOCKED
  hold_id    UUID,
  owner_id   UUID,                         -- buyer after SOLD
  version    BIGINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (event_id, seat_id)
) PARTITION BY HASH (event_id);
CREATE TABLE hold (
  hold_id    UUID PRIMARY KEY,
  event_id   UUID NOT NULL,
  fan_id     UUID NOT NULL,
  seat_ids   TEXT[] NOT NULL,
  state      TEXT NOT NULL,                -- HELD|RELEASED|EXPIRED|CONFIRMED
  expires_at TIMESTAMPTZ NOT NULL,
  version    BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX hold_active_seat_uq ON hold_seat (event_id, seat_id)
  WHERE state = 'HELD';
CREATE TABLE hold_seat (
  event_id UUID NOT NULL, seat_id TEXT NOT NULL, hold_id UUID NOT NULL, state TEXT NOT NULL,
  PRIMARY KEY (event_id, seat_id)
);
CREATE TABLE orders (
  order_id          UUID PRIMARY KEY,
  hold_id           UUID NOT NULL,
  fan_id            UUID NOT NULL,
  event_id          UUID NOT NULL,
  amount_cents      BIGINT NOT NULL,
  currency          TEXT NOT NULL,
  state             TEXT NOT NULL,         -- CREATED|PAYMENT_PENDING|PAID|CONFIRMED|FAILED|REFUNDED
  payment_intent_id TEXT,
  idempotency_key   TEXT NOT NULL,
  expires_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL
);
CREATE TABLE idempotency (
  scope        TEXT NOT NULL,              -- endpoint/tenant
  idempotency_key TEXT NOT NULL,
  request_hash BYTEA NOT NULL,
  response     JSONB,
  state        TEXT NOT NULL,              -- IN_PROGRESS|COMPLETE
  expires_at   TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (scope, idempotency_key)
);
CREATE TABLE outbox (
  outbox_id  BIGSERIAL PRIMARY KEY,
  aggregate  TEXT NOT NULL, aggregate_id UUID NOT NULL,
  event_type TEXT NOT NULL, payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL, published_at TIMESTAMPTZ
);
```

**Keys, indexes, and partitioning.** `seat_inventory` is partitioned by hash of `event_id` so one event's hot seats live on one shard and multi-row holds are a single-shard transaction; within a shard, `block_id` aids locality for seat-map projection rebuilds. `seat_inventory` PK gives a per-seat conditional lock. The partial unique index on `hold_seat` is a second line of defense against double ownership. `hold` has a secondary index on `(event_id, expires_at)` for the expiry sweeper and `(fan_id)` for user history. `orders` indexes `(fan_id, created_at DESC)` and `(state, expires_at)` for reconciliation. `event` has an index on `(state, sale_starts_at)` for on-sale scheduling and a tenant index for isolation.

**Replication.** Synchronous replication across three AZs within the writer region (RPO 0 for committed holds/orders). Cross-region async read replicas for seat maps, event metadata, and reporting; seat ownership is **not** active-active across regions to avoid conflicting writers. A region failover promotes the replica and fences the old writer via an epoch stored in the database (see section 9).

**Data lifecycle.** Holds are physical, short-lived rows; after `EXPIRED`/`RELEASED` they are retained 24 h for support replay, then purged. Seat inventory rows are archived 90 days after the event, then deleted unless a dispute hold is open. Orders and tickets are kept 7 years as financial records (assumption). Audit/outbox events are append-only, retained 7 years, and moved to object storage with write-once protection.

**Schema evolution.** Expand/contract migrations only: add nullable columns, backfill in event-sized batches, switch reads, then drop the old column in a later release. `seat_map_version` and the projection envelope are versioned so clients and cache can tolerate mixed payload versions. Index rebuilds happen on replicas first and are swapped in; the partial unique index is created concurrently.

**Consistency per entity.** `seat_inventory` and `hold`/`hold_seat` are linearizable through single-shard transactions on the event's primary. Orders are strongly consistent with the hold transition they were created from. The seat-map projection and search index are eventually consistent, versioned, and never trusted for writes. Queue tokens are eventually consistent and rebuildable; losing a blast of tokens only reduces fairness, not correctness. Audit/outbox delivery is asynchronous and at-least-once.

**Projection, token, and audit entities.** `seatmap_projection(event_id PK, version, payload, rebuilt_at)` is stored in the cache/CDN with a 2-5 s TTL and is fully rebuildable, so no lock is needed; `queue_token(token_hash PK, event_id, fan_id, issued_at, bucket, state, expires_at)` lives in a TTL token store (2 h expiry, best-effort consistency, fail-closed re-queue on loss); `audit_log(audit_id PK, tenant_id, actor, action, resource_hash, before_hash, after_hash, occurred_at)` is append-only, partitioned monthly by time, and immutable for 7 years.

## 7. High-Level Architecture

```mermaid
flowchart TD
  Fan["Fan browser / app"] -->|"HTTPS"| Edge["Edge: CDN + WAF + DDoS"]
  Edge -->|"static + cached seat maps"| CacheCDN["CDN / edge cache"]
  Edge -->|"dynamic API"| Gateway["API gateway"]
  Gateway -->|"on-sale traffic"| Waiting["Waiting room & token admission"]
  Waiting -->|"admission token"| Gateway
  Gateway -->|"search, read events"| Search["Event search & catalog read model"]
  Gateway -->|"seat map snapshot"| MapSvc["Seat-map projection service"]
  MapSvc -->|"versioned snapshot"| MapCache["Seat-map cache / read model"]
  Gateway -->|"holds, release, checkout"| Inventory["Seat inventory service"]
  Inventory -->|"conditional seat writes"| DB[("Authoritative seat & order DB (per-event shards)")]
  Inventory -->|"publish availability delta"| Outbox["Outbox / event stream"]
  Outbox --> MapSvc
  MapCache --> MapSvc
  Reconciler["Hold & expiry reconciler"] -->|"expire / release"| Inventory
  Reconciler --> DB
  Inventory -->|"create order"| Orchestrator["Order & payment orchestrator"]
  Orchestrator -->|"authorize/capture (idempotent)"| Payment["Payment service & PSP"]
  Payment -->|"webhooks / status"| Orchestrator
  Orchestrator -->|"confirm / fail seat state"| Inventory
  Payment -->|"async result"| Outbox
  Outbox --> Notify["Notification service"]
  Notify --> Fan
  Admin["Admin & control plane"] -->|"inventory controls, reconcile"| Inventory
  Admin -->|"admission rates, pauses"| Waiting
  Admin -->|"audit"| DB
  Obs["Observability & SRE"] -.->|"metrics, traces, alerts"| Inventory
  Obs -.-> Orchestrator
  Obs -.-> Waiting
```

**Component responsibilities.**
- **Edge/WAF/CDN** enforces TLS, DDoS protection, bot signatures, per-IP limits, and serves static seat-map assets and cached snapshots; it is the first line of spike absorption.
- **Waiting room / token admission** holds excess fans until an event's admission rate is safe, issues signed short-lived tokens, and smooths 100k QPS down to the inventory target.
- **Event search & catalog** is a read-only, eventually consistent index for FR1; it never reports real-time seat state.
- **Seat inventory service** owns holds, releases, expiry transitions, and the authoritative seat ownership write path. It is the only writer of `seat_inventory`.
- **Authoritative DB** provides single-shard ACID transactions and the linearizable seat ownership record.
- **Seat-map projection + cache** builds a per-event versioned snapshot from the DB and availability deltas; it serves FR2 at high read QPS and can lag.
- **Hold & expiry reconciler** scans `(expires_at)` and releases expired holds exactly once, and repairs stuck in-progress states.
- **Order & payment orchestrator** drives the checkout saga: order creation, PSP call with idempotency, confirmation or compensation, and PSP-unknown reconciliation.
- **Payment service/PSP** is the external boundary; this design calls it but does not own cards or the ledger.
- **Outbox / event stream** is the transactional bridge to async consumers (projection, notifications, analytics) without dual-write.
- **Notification service** sends hold expiry reminders, order confirmations, and tickets via [Notifications](hld-design-notification.md).
- **Admin/control plane** adjusts admission rates, blocks inventory, pauses sales, and triggers reconciliation with full audit.

### Request and event flows

**Happy path: hold (synchronous).** (1) Fan requests a seat-map snapshot; cache serves version `v42`. (2) Fan posts a hold with the admission token and `Idempotency-Key`. (3) Gateway checks rate limit and token validity. (4) Inventory service begins a single-shard transaction: insert (or reuse) the idempotency record, then `UPDATE seat_inventory SET state='HELD', hold_id=?, version=version+1 WHERE event_id=? AND seat_id IN (...) AND state='AVAILABLE'` and verifies the row count equals the requested count. (5) On success it creates the hold, commits, and writes an availability delta to the outbox in the same transaction. (6) It returns the hold with `expiresAt`. (7) Asynchronously, the outbox event updates the seat-map projection.

**Slow path: seat conflict.** The conditional update matches fewer rows than requested; the transaction rolls back so no partial hold remains, and the user gets `409 SEAT_UNAVAILABLE` with the conflicting seats. The client refreshes the seat map. No compensation is needed because nothing committed.

**Checkout saga.** (1) Fan posts checkout with the hold id and idempotency key. (2) Inventory service locks the hold row, verifies `HELD` and `expires_at > now`, and moves the hold to `PENDING_PAYMENT` while extending the seats' effective lease to a bounded checkout deadline (never beyond the hold's own expiry plus a small grace). (3) Orchestrator creates an order in `PAYMENT_PENDING` and calls the payment service once with a deterministic payment idempotency key derived from `orderId`. (4) PSP webhook or status poll returns `AUTHORIZED`/`CAPTURED` or failure. (5) Orchestrator calls inventory confirm (seats -> SOLD) or fail (seats -> AVAILABLE); both are idempotent on order id. (6) Confirmation and ticket delivery are published to the outbox and notification service asynchronously. If the outcome is unknown, the hold remains fenced until a reconciler resolves it or the checkout deadline passes.

**Release/expiry path.** A fan releases a hold synchronously through the inventory service; expiry is driven by a reconciler reading `(event_id, expires_at)` or by a per-hold lease timeout. Both paths execute the same idempotent state transition (`HELD|PENDING_PAYMENT -> RELEASED|EXPIRED`) that frees seats and emits a delta only if the transition was the one that actually changed state.

**Storage/caching choices.** Relational sharded DB for seat ownership because multi-seat holds need ACID and a unique constraint. Versioned cache + CDN for seat maps because 40k QPS of 80 KB reads cannot hit the DB. A durable event stream/outbox instead of dual writes because cache/projection/notification updates must not be lost if a consumer fails. See [Databases & Storage](hld-databases.md), [Caching](hld-caching.md), and [Messaging & Async](hld-messaging.md).

## 8. Component Deep Dives

### 8.1 Atomic multi-seat ownership and concurrency

The invariant is: **at most one active owner per seat, and a multi-seat hold is all-or-nothing.** The authoritative mechanism is a single-shard ACID transaction in the primary DB. All requested seats for an event hash to the same shard, so the hold is one transaction: a conditional update guarded by `state='AVAILABLE'` plus a row-count check, with a partial unique index on active `hold_seat` rows as a backstop. No distributed lock is needed because the event's partition has one write leader, and the DB transaction itself is the compare-and-swap (CAS). Seat `version` increments on every ownership change so optimistic clients can detect staleness.

**Alternatives considered.** Cache/Redis as authority — very fast, but failover, eviction, and split-brain can create two owners; usable only as an admission filter or availability projection, with every grant confirmed by the DB. Optimistic per-seat writes without a transaction — fails all-or-nothing, a crash after 2 of 8 seats leaves a partial hold. Two-phase commit across shards — avoidable by event partitioning; adds latency and failure modes for no benefit.

**Expiry idempotency.** The reconciler and the payment service can race to change the same hold. Every transition is a conditional update from a specific prior state (`WHERE hold_id=? AND state='HELD' AND expires_at<=now`). Exactly one wins; the loser observes zero rows and emits no event. Seat release is the same conditional transition on seat rows with `hold_id=?`. The hold's checkout deadline is fenced by an epoch/lease, so a delayed payment success cannot confirm seats that were already resold: confirmation requires `state='PENDING_PAYMENT'` and a valid lease, else the system refunds the captured payment rather than reactivating the seats.

**Stale cache cannot oversell.** The seat map is a projection; a client may see a seat as available that is already held. That only produces a failed hold with a conflict, never a double sale. Seat-map deltas carry `seq`, and the projection discards deltas below its last applied sequence; on a gap it rebuilds from the DB. The DB is the only authority, so cache TTLs can be tuned for latency without risking correctness.

**Trade-off.** Strong consistency per event costs cross-AZ synchronous commit latency (tens of ms) and caps write throughput by shard. That is acceptable because admission control already limits admitted write rates to what the shard can sustain. The alternative — eventually consistent inventory with compensation — is unacceptable for a legal sale.

### 8.2 Waiting room fairness, admission rate, and bot defense

The edge absorbs the 100k QPS burst. Fans receive a queue token whose issuance is cheap and whose validation is stateless (HMAC-signed payload with event, issued-at, nonce, and bucket). Admission is a global token bucket per event derived from the measured capacity of the event's inventory shard, e.g., 2k admitted requests/s (with a safety margin). The waiting room exposes coarse position buckets and a retry-after hint rather than exact ranks, reducing scraping and implying no guarantee of exact FIFO under retries.

**Fairness.** Token issuance order is preserved approximately in FIFO bucket windows; re-entry after an abandoned tab goes to the back, and multi-tab sessions are deduplicated by account/device binding. Bots are resisted at three levels: edge WAF and behavioral challenges before token issuance, device/account attestation and velocity features, and per-event purchase caps enforced in the inventory service and checked across accounts via risk signals. Admission tokens are short-lived, single-event, and bound to a session so they cannot be resold in bulk.

**Defense against queue manipulation.** Probabilistic admission with a small jitter prevents clients from gaming fixed release times, while a leaky bucket smooths bursts. The admission target is a configuration knob set by the control plane per event and can be lowered instantly during an incident. If the token store is lost, tokens fail closed to re-queue rather than fail open to admitted traffic; a journaled durable counter or a short token TTL plus rejoin keeps fairness bounded.

**Alternative.** Static rate limiting per IP without a waiting room cannot protect the inventory shard and creates an unfair "fastest script wins" dynamic. A priority queue by fan tier can be added (e.g., verified fan presales) as a product policy, but it must be explicit and audited rather than an accidental consequence of timing.

### 8.3 Payment saga with expiry, unknown PSP outcomes, and reconciliation

Checkout is a saga, not a transaction, because the PSP is an external system that cannot join the DB transaction. The order state machine is explicit: `CREATED -> PAYMENT_PENDING -> (PAID -> CONFIRMED) | FAILED`, with `PENDING_PAYMENT` holds that are fenced by a deadline. Payment requests use an idempotency key deterministically derived from the order ID, so retries to the PSP after a timeout cannot double-charge. The hold remains in a reserved state during payment, preventing the seats from being sold while funds are in flight, but bounded so a stuck payment cannot hold inventory indefinitely.

**Unknown outcome.** A timeout or connection reset after the PSP received the request is the hard case: the system must neither release and resell the seats nor assume payment failed. The order stays `PAYMENT_PENDING`, the seats stay reserved, and a reconciliation job queries the PSP by idempotency key or payment intent. If the PSP eventually reports success before the deadline, the seats confirm; if it reports failure or no record exists, the hold is released. If the payment arrives successfully after the deadline and seats were released/resold, the platform captures compensation as a refund/credit — it never reallocates someone else's seat. This is the key reason the order state machine, not the hold, carries the authoritative payment outcome.

**Expiry boundary.** A checkout started seconds before expiry must not lose to the sweeper ambiguously. The checkout endpoint atomically extends the lease in the same transaction that creates the order, and the reconciler skips holds in `PENDING_PAYMENT` with a valid lease. If the extension fails because the hold already expired, checkout returns `410 HOLD_EXPIRED` and the payment must not be attempted. A grace period of a few seconds past `expires_at` is explicitly bounded and logged.

**Reconciliation.** A periodic job scans `PAYMENT_PENDING` orders older than the PSP timeout, plus PSP webhooks that arrived for unknown orders. It is idempotent and drives the same confirm/fail transitions. Durable outbox events guarantee that a lost webhook or crashed orchestrator is repaired; metrics count unresolved orders and age. PCI, ledger entries, chargebacks, and refunds belong to [Payment Ledger](hld-design-payment-ledger.md); this design consumes its status API and never stores card data.

### 8.4 Hot-event read model, caching, and seat-map consistency

At 200k viewers polling every 5 s, the seat map is a read model at ~40k QPS. Serving it from the authoritative DB would be impossible. The design uses a per-event projection built from the DB and updated by seat-availability deltas from the outbox. Snapshots are compressed (~80 KB for 5k seats), stored in the cache/CDN with an event version and a short TTL (2-5 s), and rebuilt from the DB if a delta sequence gap occurs. The CDN serves 99% of reads; the origin only handles cache misses and rebuilds.

**Consistency model.** The projection is eventually consistent with a target lag of < 5 s. Every snapshot is labeled `eventVersion`; a snapshot from before a sale may show a seat as available, which is safe because the write path re-validates in the DB. The cache never decides ownership and is never consulted to authorize a payment or a hold. During a burst of updates, the projection can lag deliberately while writes stay correct; the UI communicates this with clear conflict handling rather than pretending the cache is live.

**Invalidation.** The owner writes `seatMapVersion` and outbox deltas in the same DB transaction; the projection applies deltas idempotently by sequence and exposes a versioned ETag. Caches store short TTLs and honor `stale-if-error` so a projection outage still serves a conservative/last-known snapshot but marks it stale. The client can request `If-None-Match` to avoid re-downloading unchanged maps.

**Alternatives.** Pushing every seat state into the page via WebSocket at 200k connections is expensive and still not authoritative; a delta stream may be a later optimization for large events. A separate OLAP store for analytics is fine but must not serve the transactional seat map; latency and consistency differ. See [Caching](hld-caching.md), [Distributed Cache](hld-design-distributed-cache.md), and [Rate Limiter](hld-design-rate-limiter.md).

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Seat ownership authority | DB transactions per event shard with conditional CAS | Redis/cache as authority | Zero double-sell; higher write latency and per-event shard ceiling accepted because admission already throttles writes. |
| Seat-map serving | Versioned projection + CDN, short TTL, deltas | DB reads or WebSocket push for every viewer | Scales to 40k QPS and 100k viewers; accepts bounded staleness and occasional hold conflicts. |
| Event partitioning | Hash by `event_id`, single writer region | Global shared inventory or cross-region active-active | Simplifies ACID and fencing; limits one event's write throughput and requires regional writer failover. |
| Admission control | Waiting room token bucket with signed tokens | Plain edge per-IP rate limits | Protects the shard and gives fair, controllable admission; adds a queue UX and token-state complexity. |
| Multi-seat hold | Single-shard multi-row transaction + partial unique index | Per-seat optimistic writes or distributed lock | All-or-nothing correctness; DB commit is the bottleneck, hence event sharding and caps. |
| Expiry vs payment race | Conditional transitions + lease fencing + order state | Trust timers or allow confirmation after expiry | Prevents late payment from reviving resold seats; requires compensation/refund path. |
| PSP failure handling | Async saga + idempotent reconciliation | Synchronous hold-open until PSP reply | Survives unknown outcomes without oversell; reserves seats longer and needs a reconciliation job. |
## 9. Distributed Systems Considerations

- **Consistency model.** Linearizable per-seat ownership and per-event hold transactions; read-your-writes for a fan's own hold/order via primary reads or session stickiness; eventual consistency for seat maps, search, and analytics.
- **No cache as authority.** Seat-map caches and availability counters are projections with version/sequence and TTL bounds. A cache can be stale, evicted, or lost; every sell/hold is decided by the DB. This is a CAP trade-off chosen per data type, not globally.
- **Idempotency and outbox.** Every retryable write carries an idempotency key persisted in the same transaction as the state change, with a request hash to reject key reuse with a different payload. The transactional outbox removes dual-write inconsistency between DB commits and event publication; consumers must be idempotent because delivery is at-least-once.
- **Leases and fencing.** Holds and checkout reservations are time-bounded leases; a lease epoch (monotonic holder id/version) fences stale actors. A process that loses its lease cannot commit a transition, even if its clock is behind. Expiry time is taken from the DB clock, not application clocks, to avoid skew across hosts. Admission tokens, holds, and leases use server-side time and explicit TTL margins; clients are never trusted for `expiresAt`.
- **Partitioning and sharding.** Events partition by `event_id`; per-event hot seats do not spread across shards, so a single hot event needs vertical headroom plus admission throttling. Hot-event rebalancing moves whole events, never individual seats mid-transaction. Cross-shard queries (a fan's order history) use a secondary index or scatter-gather with caching.
- **Backpressure.** The waiting room throttles admission; inventory service applies per-event concurrency limits and rejects rather than queueing unboundedly. DB pools and connection counts are capped per service, with load shedding at the edge before saturation. Checkout defers PSP calls to bounded worker pools.
- **Retries, timeouts, circuit breakers.** PSP calls have strict timeouts and idempotent retries with exponential backoff; a circuit breaker opens on error rate and sends orders to async reconciliation. Never retry a hold write without the idempotency key. Timeout budgets must sum to less than the caller's deadline.
- **Replication and failover.** Synchronous multi-AZ replication for RPO 0; async cross-region metadata replicas. On region failover, a new writer epoch fences the old primary; in-flight holds either commit in the new epoch or fail, and reconcilers rebuild projections. Seat ownership is never split-brain active-active.
- **Message semantics.** Outbox events are at-least-once. Seat deltas must be idempotent and sequence-guarded; notification consumers deduplicate by event id. A lost broker does not lose committed sales because the outbox persists them until published. Short leases are extended explicitly, not assumed forgiving.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| API/gateway instance failure | Health checks, 5xx rate, LB ejection | Brief request failures | Other instances absorb traffic; retries with idempotency keys | LB removes instance; redeploy; replay idempotent requests | In-flight holds unknown to client are safe to retry with same key. |
| Database primary failure | Replication lag/health, connection errors, election | Holds/checkout fail during failover | Reads may continue from replicas; new writes rejected with 503 | Automatic failover to synchronous replica, new epoch fences old writer; client retries | Committed data survives via synchronous replica; last uncommitted transaction lost. |
| Database shard/region loss | Shard health, replica promotion needed | Events on that shard unavailable | Pause sales for affected events; other events continue | Promote replica, restore from backups for catastrophic loss, reconcile hold/seat states | RPO target 4 min (5 min) across region; RPO 0 in-AZ. |
| Cache/projection loss (Redis loss) | Command errors, hit-rate cliff, cache health | Seat maps stale or slower; some 5xx on map fetch | Serve last CDN snapshot with stale marker or rebuild from DB; holds still work | Rebuild projection from DB by event; warm hot events first; tokens re-issued | Cache loss never changes ownership; users may see unavailable seats and get conflicts. |
| Broker/outbox consumer failure | Consumer lag, outbox backlog, DLQ growth | Notifications/projection delayed | Holds/checkout continue; seat map may lag | Replay outbox from last committed offset; idempotent consumers; DLQ drain | At-least-once duplicates possible; consumers dedupe. |
| Network partition | RPC errors/timeouts, cross-AZ latency, health flaps | Calls fail or hang until timeout | Fail closed on admission/auth; retry only idempotent ops | Reconnect, retry with backoff, circuit breaker; fencing prevents stale writers | Avoid split-brain by rejecting minority-side writes. |
| Availability-zone failure | AZ health, replica loss | Elevated errors for one-third of capacity | Remaining AZs serve; capacity reduced and admission lowered | Traffic rebalance, rebuild AZ capacity, verify replication | Synchronous replicas keep committed state; brief latency spikes. |
| Regional outage | Region health, control-plane alarms | Events written in that region paused | Global reads from other region; on-sales paused; admin switch | Failover orchestration, epoch bump, rebuild projections in new region | Writer uniqueness prevents divergence; RPO target 5 min. |
| Data corruption / bad deploy | Integrity checks, anomaly alerts (double-sold seats), canary failures | Potentially wrong ownership | Freeze writes for affected events; rollback deploy | Restore from PITR, replay audit/outbox, reconcile holds; invariant query over sold seats | Last-good backup and audit log are source of truth; bounded data loss to RPO. |
| Redis/token store loss | Queue API errors, token validation failures | Fans must rejoin queue | Fail closed to re-queue, not open admission | Re-issue tokens, rebuild counters, persistent token journal if required | Fairness degrades; seat correctness unaffected. |
| PSP unknown outcome / payment timeout | Unresolved orders metric, PSP error rate, webhook lag | Fan sees "payment pending" | Hold remains fenced; checkout unavailable | Reconciliation by idempotency key; confirm if paid, release if not; refund on late success | Seats never resold while payment is unresolved; bounded by checkout deadline. |
| Notification/email provider failure | Delivery errors, queue depth | Tickets/confirmations delayed | Orders still confirmed; retry delivery | Retry with backoff, DLQ, surface ticket in account | Delivery is at-least-once; finality is the order record. |
| Bad deploy / poison message | Canary, error rate, DLQ | Partial event failures | Feature flag disables new on-sales; roll back | Rollback, replay messages, fix code; audit review | Avoid reprocessing non-idempotent paths; all consumers must be idempotent. |

## 11. Security & Compliance

- **AuthN/AuthZ.** Fans authenticate via OAuth/OIDC JWT; holds/orders are scoped to the owning fan. Admin actions use short-lived scoped tokens plus mTLS; every admin route checks tenant (`organizer`) and event authorization. Seat-owner checks are enforced server-side, never by client-supplied `fan_id`.
- **Anti-bot and scalping.** Edge WAF/bot scoring, device/account attestation, velocity limits, purchase caps per account and across correlated accounts, queues bound to sessions, and risk-based challenges at hold zones. Suspicious purchases can be reviewed or canceled through the admin plane with audit. Controls are layered, not a single check; false positives are measured and appealable.
- **Seat-map scraping.** Snapshots are public to legitimate buyers but must resist bulk scraping: require authenticated sessions for full-resolution maps, rate-limit per session/CDN edge, watermark or vary response metadata, and use risk signals on automated patterns. Public snapshot data is not secret, but scraping for resale tools is a terms-of-service and abuse concern.
- **Payment, encryption, and keys.** Card data never enters this system; checkout hands off to the payment service/PSP (see [Payment Ledger](hld-design-payment-ledger.md)). Tokenized payment method references only; PCI DSS scope is an assumption delegated to that domain. TLS 1.2+ in transit externally and service-to-service (mTLS optional); encryption at rest for DB, audit archives, and backups. Keys managed by a KMS with rotation; no secrets in config. Admission tokens are HMAC-signed with rotating keys and short TTLs.
- **Audit, privacy, and retention.** Append-only audit rows cover every inventory mutation, admin action, hold/order state transition, refund, and reconciliation, with actor, tenant, resource, reason, and before/after hashes, retained 7 years in write-once storage (assumption). Minimize PII: buyer name/email tokenized or stored only where needed for delivery; support and analytics see pseudonymous ids. Data-subject deletion removes PII while retaining legally required financial/audit records. Retention: holds 24 h, seat state 90 days post-event, orders 7 years, logs 30-90 days (derived from assumption A5/A6). Regional privacy rules (GDPR/CCPA-like) are an organizational requirement, not claimed certification.
- **Organizer/tenant isolation.** Tenant id on event, seat, order, and audit; row-level enforcement in services and indexes; no cross-tenant caching keys. Organizers see only their events and aggregated buyer data; no raw PII export without explicit permission. See [Security](hld-security.md).

## 12. Observability & Operations

- **SLIs/SLOs.** Hold success rate (excluding conflicts) >= 99.9%; hold p99 < 400 ms; seat-map p99 < 400 ms at cache hit rate >= 90%; checkout accept p99 < 800 ms; queue admission target within +/- 10% of configured rate; payment reconciliation backlog < 1 min; availability 99.95%. **Invariant SLI: double-sold seat count must be 0** — any occurrence is a page, not an SLO burn.
- **Metrics.** Hold attempts/success/conflict/expired, per event; DB transaction latency, deadlocks, replica lag; seat-map cache hit ratio, version lag, rebuild time; queue size, admission rate, token validation failures, per-IP/ASN block rate; PSP latency/error rate, unresolved orders, refunds; outbox lag and DLQ depth; connection pools; per-tenant on-sale health.
- **Logs and traces.** Structured logs with `requestId`, `eventId`, `holdId`, `orderId`, `fanIdHash`; never log tokens, full PII, or card data. Distributed traces span gateway -> admission -> inventory -> DB -> outbox -> orchestrator -> PSP, with sampling boosted for checkout and all failures. High-cardinality dimensions (fan id, seat id) stay in logs/traces, not metric labels; tenant/event labels are bounded.
- **Dashboards, runbooks, and rollout.** On-sale dashboard (queue depth, admission rate, hold outcomes, seat sales vs. inventory, PSP health), DB/shard dashboard, invariant dashboard (sold-seat duplicate query), queue fairness dashboard. Runbooks: stuck on-sale, failover, cache rebuild, PSP outage, mass hold release, bad pricing/inventory change, refund handling. Canary by event/tenant, feature flags for new admission algorithms and hold rules, dry-run admin mutations, and instant kill switch to pause sale states. Inventory-affecting migrations run with dual-read/dual-write checks and a verification query for zero duplicates. Load drills at 10x expected on-sale concurrency and chaos drills for shard failover, cache flush, and PSP timeouts. Capacity headroom: keep <= 60% shard write utilization, >= 30% admission margin for retries, and CDN capacity tests for 100k QPS.

## 13. Cost Optimization

- **Major drivers.** CDN/edge egress for seat maps at tens of GB/s peak (the largest on-sale cost), authoritative DB write capacity and cross-AZ replication, queue/token infrastructure, PSP per-transaction fees, and log/metric volume during spikes. Idle capacity for rare on-sales is expensive if provisioned statically.
- **Waiting room, CDN, and duplicate capacity.** Serve cached seat maps from edge; compress snapshots; use short TTLs plus `stale-if-error` so origin is not hammered. The queue absorbs burst so inventory shards can run at modest sustained capacity, which is far cheaper than oversizing the DB for 100k QPS. Hot events and idle regions are the other trade-off: a warm standby and multi-region replicas cost money but bound RTO/RPO; use elastic warm pools for read/queue tiers and pre-scale only for publicized on-sales.
- **Database.** Shard by event but let events share capacity; scale down/archive after events; use read replicas for reporting rather than the primary; keep hot set small with TTL-backed hold rows; batch projection rebuilds. Accept per-event single-writer vertical scaling up to a ceiling before adding shards.
- **Payment fees.** Dominated by PSP rates (often a percentage of ticket value); not reducible by architecture, so the target is avoiding duplicate charges/refunds via idempotency and reconciliation — each erroneous charge is both a fee and a support cost.
- **Observability/logging.** Sample traces, aggregate per-event metrics to limit cardinality, and drop verbose logs for successful holds. Log volume during a 100k QPS burst can exceed the compute cost; tier logs to cheap storage with short hot retention (assumption: 7 days hot, 30-90 days cold).
- **Unit economics.** Target < 2% of ticket face value (assumption) in platform cost; largest controllable lever is CDN egress, followed by unnecessary cross-region writes. Reserve capacity for predictable seasonal on-sales; spot capacity for rebuilds/batch work.

## 14. Scalability & Evolution

- **10x traffic (1M concurrent fans, 1M QPS edge).** The waiting room and CDN scale horizontally; inventory shards stay the bottleneck, so increase events per shard and admission rate only up to DB headroom. Queue tokens need a distributed, partitioned token store with stateless validation; edge limits and WAF become primary. Seat maps move to delta/push at the edge for very large events.
- **100x traffic (10M concurrent).** Per-event single-writer DB becomes the first hard limit: split very large venues into independent seat-block/zone shards with a block-level transaction, but then multi-seat holds spanning shards need coordination (reserve-then-confirm with timeouts, or a per-event coordinator). Cross-region active-active would require partitioning events by home region and abandoning global linearizability for cross-region holds; multi-event scheduling and queue fairness need a global control plane. Audit/outbox volume becomes a data-lake problem.
- **What breaks first and growth path.** (1) Hot-event DB shard write throughput; (2) CDN egress and seat-map payload size for 80k-seat venues; (3) queue token store write/read amplification; (4) PSP throughput and webhook storms; (5) observability cardinality. Address in that order with block sharding, delta seat maps, token partitioning, payment batching, and pre-aggregated metrics. Add regions with event home-region assignment; move from monolith shards to service-per-domain while keeping the DB ownership model; add presale tiers and verified-fan fairness as policy layers atop the admission framework.
- **Multi-tenancy and evolution.** Tenant/organizer isolation is already a key dimension, enabling a shared platform with per-tenant quotas and priority admission. New entity types (standing-room GA, dynamic bundles) extend the seat model with quantity-inventory rows while reusing the hold/order machinery. Schema changes stay expand/contract; re-sharding is per-event migration with double-write, shadow reads, and a cutover epoch, not a global stop-the-world.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR2 seat-map accuracy | Seat-map projection + CDN + cache | Versioned snapshots from DB, sequence-guarded outbox deltas, TTL and ETag | Cache/projection loss, DB failover | Load test at 40k QPS; snapshot version conformance test; cache-flush drill. |
| FR3 atomic multi-seat hold | Inventory service + authoritative DB | Single-shard transaction with conditional UPDATE, row-count check, partial unique index | DB primary failure, conflict rollback | Concurrency test with N fans for same seats; invariant query for duplicate ownership. |
| FR3 hold expiry | Hold & expiry reconciler | Index scan on `(event_id, expires_at)`; conditional state transitions | Reconciler crash, broker failure | Clock/skew tests, kill-reconciler drill, verify seats freed within bound. |
| FR4 idempotent checkout/payment | Order & payment orchestrator + inventory service | Idempotency table in same transaction, deterministic PSP idempotency key | PSP unknown/timeout, retry storm | Retry tests with duplicate keys; fault-injected PSP timeouts; reconciliation replay. |
| FR5 confirm/release correctness | Inventory service + orchestrator | Conditional HELD/PENDING_PAYMENT transitions, lease epoch fencing | Late payment after expiry | Race test between sweeper and payment webhook; refund-on-late-success test. |
| FR6 waiting-room fairness | Waiting room & token admission | Signed short-lived tokens, per-event token bucket admission, coarse buckets | Token store loss, traffic spike | Fairness simulation; admission-rate dashboard; token-store flush drill. |
| FR7 anti-bot/scalper | Edge WAF + admission + risk engine | Bot scoring, attestation, per-account caps across sessions, velocity signals | Scraping/bot wave | Red-team bot simulation; cap enforcement tests; false-positive review metric. |
| FR8 admin inventory | Admin/control plane + audit | Authz, idempotent inventory mutations, audit rows, reconcile trigger | Bad admin change, stuck holds | Dry-run tests, permission matrix tests, audit completeness check. |
| NFR zero double-sell | DB constraints + inventory service | Transactional conditional writes + active-seat unique index | Shard failover, bad deploy | Continuous invariant query against sold seats; alert on any duplicate. |
| NFR latency (hold) | Inventory service, DB shard | Single-shard transaction, connection pooling, admission throttle | DB saturation, cross-AZ latency | p99 SLO dashboards; load test at 2k holds/s. |
| NFR availability/DR | Multi-AZ DB, cross-region replicas, failover epoch | Synchronous AZ replication, async region replica, fenced promotion | Region outage, AZ failure | Quarterly failover and regional outage game days; RTO/RPO measured. |
| NFR seat-map scale | CDN + projection | Compressed versioned snapshots, short TTL, delta updates | CDN/cache outage | 100k QPS edge load test; origin-offload measurement. |
| NFR cost | Waiting room, CDN, shared shards | Admission throttle, caching, tiered archival, right-sized replicas | Traffic spike cost blowout | Monthly cost-per-ticket review; egress and DB utilization dashboards. |

## 16. Interview Follow-Up Questions

**Q1. Trade-off: why not use Redis to hold seat reservations for speed?**
Redis would handle more writes per second, but it cannot guarantee ownership under failover/eviction and would introduce a window for double-sell or lost reservations. A cache can serve availability and even act as an early reject filter, but authoritative grants must commit in the DB. The accepted cost is lower per-event write throughput and admission throttling, which the waiting room already provides.

**Q2. Trade-off: should checkout keep seats held until the PSP responds, or release on timeout?**
Holding until the PSP responds risks stranded inventory; releasing early risks a paid customer losing a seat. The bounded-lease saga reserves seats during a short payment window, fences the hold, reconciles unknown outcomes, and refunds if payment lands after a seat was released/resold. That favors correctness with bounded inventory loss over either extreme.

**Q3. Production failure: a PSP webhook never arrives after payment capture. What do you do?**
The order stays `PAYMENT_PENDING`; the reconciler queries the PSP by deterministic payment idempotency key and confirms if captured, otherwise fails/releases. Seats stay fenced until the checkout deadline, so no oversell. Metrics on unresolved-order age alert before the deadline; the customer sees "payment pending" rather than a false failure.

**Q4. Production failure: the seat-map cache serves a stale map during a hot on-sale; users see seats as available but holds fail. How do you contain it?**
This is expected behavior, not an oversell, but it hurts conversion. Projection lag alerts and version lag dashboards trigger a rebuild, short TTLs and `stale-if-error` bound staleness, and the client on `409 SEAT_UNAVAILABLE` refreshes the snapshot immediately. If the projection is broken, the UI can mark maps stale while holds remain correct.

**Q5. What changes at 10x traffic, and what breaks first?**
CDN and queue tiers scale horizontally. The event shard's write throughput breaks first, so lower admission per event, shard large venues by seat block, and move to delta seat-map updates. At 100x, multi-seat holds spanning block shards need a reservation coordinator, and audit/outbox moves to a partitioned data lake.

**Q6. How do you make the waiting room fair without an exact global rank?**
Admission varies by small jitter around FIFO bucket windows, token issuance is ordered and re-entry goes to the back, multi-tab sessions are deduplicated, and caps are enforced. Strict global FIFO is impractical at 100k fans and easy to game with retries; coarse, auditable fairness plus bot controls is a better product outcome.

**Q7. A region outage occurs mid on-sale with thousands of active holds. What is the user-visible recovery?**
The event's writer is paused; cross-region replicas hold the committed state up to RPO. Failover promotes a replica with a new epoch, fencing the old writer. In-flight uncommitted holds fail and clients retry idempotently; seat maps rebuild from the promoted DB and outbox replay catches notifications. The trade-off is a short on-sale pause and re-queue rather than a seamless continuation.
