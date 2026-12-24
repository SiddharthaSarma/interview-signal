# Real-World Design: E-Commerce Flash-Sale Inventory (Amazon / Shopee / Ticketmaster)

This note designs the SKU flash-sale inventory path for one hot SKU with 1,000 units at a 100k QPS arrival burst: edge shaping, a durable reservation/order state machine, idempotent payments and reconciliation. Seat-map ticket booking is a separate variant and is out of scope — see [Ticket Booking & Seat Reservations](hld-design-ticket-booking.md). Related notes: [Payment Ledger Design](hld-design-payment-ledger.md), [Caching](hld-caching.md), [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md), [CAP & Consistency](hld-cap-consistency.md), [Distributed Systems](hld-distributed-systems.md), [Security](hld-security.md).

## 1. Problem Statement, Actors & Scope

A limited SKU — 1,000 discounted phones or a fixed general-admission inventory — goes on sale at a known second. About a million interested buyers arrive in a burst; most lose, but retries, timeouts, crashes and infrastructure failures must not create a second sale of the last unit. Amazon Prime Day, Shopee 11.11 and Ticketmaster general-admission drops are the product examples; this note models SKU-level inventory only.

### Actors and stakeholders
- **Buyers**: browse, reserve, pay, cancel, track order status and receive notifications.
- **Operators/admins**: create sales, set and adjust stock, pause/resume, investigate reconciliation drift and issue refunds.
- **Payment provider and banks**: tokenize cards, perform 3-D Secure/SCA, capture, refund, handle disputes and provide settlement files.
- **Platform on-call and security**: protect the edge, maintain SLOs, investigate fraud and incidents, manage data lifecycle.
- **Finance and auditors**: rely on immutable order, inventory and ledger records for reconciliation and compliance.

### Core use cases
- **Read path**: browse product metadata and stock display; display may lag, while reserve is authoritative.
- **Write path**: reserve for 10 minutes, pay idempotently, confirm, cancel, expire, refund.
- **Operator path**: schedule stock, pause a sale, adjust inventory with version checks and audit, reconcile.

### In scope
- SKU-level inventory, holds, order state, payment/refund lifecycle, financial ledger and notifications.
- Catalog metadata read path with eventual stock display; the reservation result is authoritative.
- Fair queueing/traffic shaping, bot and fraud controls, admin inventory controls, audit and observability.

### Out of scope
- Seat-map ticket booking: specific seats, best-available selection, adjacent-seat holds, resale and transfer are a separate design variant; this note does not claim them.
- Physical fulfillment/shipping, tax calculation, search ranking, recommendation and media transcoding.
- FX, tax remittance and chargeback adjudication beyond provider integration.

### Assumptions and constraints
- Assumption: the hot SKU has 1,000 units; about 1,000,000 users arrive within minutes; the edge receives a 100k QPS burst.
- Assumption: admission is shaped to 5,000 attempts/s at the backend; at most 1,000 reservations can succeed for the sale.
- Assumption: one primary region with multi-AZ deployment plus a warm DR region; RPO/RTO targets are in section 3.
- Assumption: payments use a third-party provider with tokenization, webhooks and idempotency; card data never enters platform storage.
- Assumption: 7-year retention for financial records is an organizational/legal requirement to confirm per market.
- Constraint: demand is 100x stock, so almost all requests must be rejected without durable writes.

## 2. Functional Requirements

| ID | Priority | Requirement and acceptance condition |
|---|---|---|
| FR1 | Must | **Browse catalog and availability.** Users can browse product metadata and see an availability display with an `observed_at` timestamp; it may lag by ≤5 s, while reserve is authoritative. Catalog reads continue when the write path is paused; users can distinguish available, limited and sold out. |
| FR2 | Must | **Reserve a hold.** An authenticated user can reserve up to the per-sale limit for 10 minutes when stock is genuinely available. Success is returned only after a durable order/reservation exists; retrying with the same idempotency key returns the same reservation without a second hold; sold-out requests fail fast. |
| FR3 | Must | **Pay and confirm idempotently.** A user can pay for a held order. Double submits, client retries, worker retries and provider redeliveries produce at most one captured payment and one confirmed order per reservation; repeated requests with the same key return the same outcome. |
| FR4 | Must | **Cancel, expire and release.** A user can cancel before confirmation; unpaid holds expire after 10 minutes and the unit becomes available. Expiry happens even if the user never returns; a late payment races with expiry through a defined state outcome and never leaves a confirmed order without its unit. |
| FR5 | Must | **Status, history and notifications.** Users can query their own order state and cursor-paginated order history. Confirmed, expired and failed outcomes produce notifications; redelivery is deduplicated; ownership is enforced on every read. |
| FR6 | Should | **Refunds and chargebacks.** After confirmation, a customer refund or provider-initiated chargeback updates order and ledger and restores stock only under the sale's return policy. Each refund/dispute has one financial effect and one stock effect. |
| FR7 | Should | **Admin inventory control and reconciliation.** Operators can define a sale's stock, pause/resume it, make version-checked adjustments and view discrepancy reports. No adjustment can violate `reserved + confirmed <= total`; every change is audited; pause blocks new reservations within one second. |
| FR8 | Could | **Fair access and abuse limits.** Verified buyers get fair admission through the queue; suspicious clients are challenged or rate-limited. Queue/admission tokens are signed, short-lived and bound to the user and sale; per-identity and per-payment-method limits are enforced. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability — browse and reserve | monthly success rate / error budget | 99.95% for browse and shaped reserve; 99.9% for payment submission; pause/queue is allowed instead of an incorrect write | Sale traffic is spiky; fail-closed queueing protects correctness, silent oversell is worse. |
| Latency — browse | p50/p95/p99 | p50 ≤60 ms, p95 ≤150 ms, p99 ≤300 ms from edge cache; origin miss p95 ≤400 ms | Edge caching keeps pages usable during the burst. |
| Latency — reserve | p50/p95/p99 | p50 ≤50 ms, p95 ≤150 ms, p99 ≤300 ms for shaped attempts; sold-out reject p95 ≤50 ms | Admitted buyers need immediate feedback; rejects must be cheap. |
| Latency — pay and status | p95/p99 | pay acceptance p95 ≤500 ms (202), p99 ≤1 s; status p95 ≤200 ms | Provider capture can be asynchronous; users must not block on the provider. |
| Throughput | sustained/peak | 100k QPS edge arrival; 5k/s shaped reserve; 200 payment attempts/s; at most 1,000 durable reservations per 1,000-unit sale | Edge and admission absorb excess; Postgres sees only winners. |
| Scalability | growth headroom | 10x traffic (1M QPS edge) via token sharding and `sale_id` partitions; 100x path documented | No dependence on one hot key or one primary forever. |
| Durability | committed-data loss bound | Intra-region RPO = 0 for acknowledged order/ledger commits with synchronous replica; cross-region RPO ≤5 min | Financial records must survive AZ loss; DR may lose bounded recent writes and must reconcile. |
| Consistency / ACID | invariant violations and display staleness | no committed oversell under retries, crashes, failover, expiry and reconciliation; ambiguous or unhealthy state fails closed to queue/503; stock display staleness ≤5 s | Correctness is the product guarantee; availability is sacrificed when truth is unknown. |
| Security and privacy | control coverage / audit gaps | cardholder data confined to the payment provider; admin inventory actions have immutable audit records (gap check daily); OIDC/RBAC on user/admin routes; PCI DSS and GDPR/CCPA obligations confirmed per market | Payments and scarce stock are high-impact abuse targets; minimize cardholder and PII exposure. |
| Disaster recovery | RTO / RPO | RTO ≤30 min for regional failover; RPO ≤5 min; sale stays paused until inventory and ledger pass verification | A fast but wrong resume risks overselling; verification precedes traffic. |
| Observability | detection time | SLO-burn alert within 5 min; invariant/reconciliation drift detected within 1 min; duplicate-capture detection within 5 min | Detection must precede customer harm at sale speed. |
| Cost efficiency | unit cost | track USD per 1,000 orders and per 1M edge requests monthly; scheduled peak capacity; catalog origin traffic ≤2% of edge reads | Edge absorption and lifecycle tiering keep cost sub-linear with demand. |

## 4. Capacity Estimation

All inputs are labeled. One assumption set is used across sections 3, 4 and 14.

| Quantity | Label | Formula / basis | Result and architectural implication |
|---|---|---|---|
| DAU / MAU | Assumption | 5M DAU, 50M MAU | 20 catalog views, 0.2 reserve attempts and 0.2 payment attempts per DAU/day. |
| Catalog reads | Derived | $5\text{M} \times 20 = 100\text{M/day}$; average $100\text{M}/86{,}400 \approx 1{,}157$ QPS; peak factor 10 | Baseline peak ≈11.6k QPS; flash-sale edge target 100k QPS (Target) served from CDN/cache. Read path dominates; keep inventory reads off the primary. |
| Orders | Derived | $5\text{M} \times 0.2 = 1\text{M/day}$; average ≈11.6/s; peak ×10 ≈116/s | Baseline DB writes are modest; the flash-sale burst contains at most 1,000 reservations. |
| Reserve attempts | Derived + Target | 1M/day baseline; sale edge Target 100k QPS, shaped Target 5k/s; retry factor 1.2; at most 1,000 successes | ~99% of sale attempts are sold-out rejects; only winners touch Postgres. |
| Payment attempts | Derived + Target | 1M/day, average ≈11.6/s, peak ×10 ≈116/s; sale burst Target 200/s | Payment work is smaller than reserve; use async provider calls and idempotency. |
| Read:write ratio | Derived | baseline 100M catalog reads : 1M orders = 100:1; sale 100k catalog QPS : 5k shaped reserve attempts = 20:1 | Cache the read path; the database is a write path. |
| Payload sizes | Assumption | catalog 2 KB; reserve request 1 KB / response 0.5 KB; payment 2 KB; webhook 2 KB; order row 2 KB; ledger entry 0.5 KB; event 1 KB | Used for throughput and storage estimates below. |
| Bandwidth | Derived | catalog edge $100\text{k} \times 2\text{ KB} = 200\text{ MB/s}$, origin at 5% of edge $5\text{k} \times 2\text{ KB} = 10\text{ MB/s}$; reserve edge $100\text{k} \times 1\text{ KB} = 100\text{ MB/s}$, shaped $5\text{k} \times 1.5\text{ KB} = 7.5\text{ MB/s}$; payment $200 \times 2\text{ KB} = 0.4\text{ MB/s}$ | Edge egress is the main cost; origin traffic is small. |
| Media | Assumption + Derived | 1M users × 5 images × 80 KB = 400 GB/day (average ≈4.6 MB/s, peak ≈23 MB/s); stored 100k product images × 80 KB ≈8 GB | CDN egress is a separate cost line; use lifecycle and image sizes caps. |
| Durable DB volume | Derived | orders 1M × 2 KB = 2 GB/day; ledger 4 × 1M × 0.5 KB = 2 GB/day; 5-year raw = 7.3 TB; ×3 for indexes/replicas/backups ≈22 TB; plus reservations, idempotency, audit archive and catalog ≈28 TB at 5 years | At 7-year retention the steady state is ≈37 TB; plan tiering and archival. |
| Ephemeral data | Derived | reservations 1M × 0.5 KB = 0.5 GB/day (30-day hot = 15 GB, 1-year archive = 183 GB); idempotency 2M × 0.5 KB = 1 GB/day (7-day hot = 7 GB, 90-day archive = 90 GB); outbox 10M × 1 KB = 10 GB/day (7-day × 3 = 210 GB) | Bounded retention and purge jobs; tokens hold only small counters. |
| Audit and logs | Assumption + Derived | 5 GB/day; 90-day hot = 450 GB; 1-year archive = 1.8 TB | Sampling and retention caps observability cost. |
| Retention | Assumption | orders/ledger 7 years; reservations/idempotency 30–90 days; outbox/Kafka 7 days; audit 90 days hot and 1 year archive; backups 35 days | Aligns storage formulas with legal retention and deletion. |
| Growth | Assumption + Derived | year 1 1.5x; year 5 5x (5M orders/day, 500k QPS edge); 10x: 10M orders/day, 1M QPS edge, 10k/s shaped; 100x: 100M orders/day, 10M QPS edge, 100k/s shaped | Section 14 covers bottlenecks and re-sharding. |

- At 100k QPS, only up to 1,000 sale commits reach Postgres; almost all sale traffic is rejected at the edge or admission tier. The waiting room, CDN cache and token shards are capacity components, not extras.
- One Redis key or one Postgres primary is still a hard bottleneck at 10x: pre-split tokens distribute admission, and transaction rows are co-located by `sale_id` so the design can shard without changing the correctness model.

## 5. API Design

### Endpoints
| Method and path | Auth | Idempotency | Purpose |
|---|---|---|---|
| `GET /v1/products?cursor=&limit=` | Public; optional session | none | Cursor list of product metadata with `stock_display` and `observed_at`; display is eventual. |
| `GET /v1/products/{product_id}` | Public | none | Product/SKU detail with availability display. |
| `POST /v1/sales/{sale_id}/reservations` | User OIDC bearer/session + signed admission token | `Idempotency-Key` required | Reserve units; 201 RESERVED, 409 SOLD_OUT, 429 RATE_LIMITED/QUEUED, 503 ADMISSION_UNAVAILABLE. |
| `GET /v1/orders/{order_id}` | User; owner only | none | Order state, expiry and payment status. |
| `GET /v1/orders?cursor=&limit=` | User | none | Own order history, keyset pagination. |
| `POST /v1/orders/{order_id}/payments` | User; owner only | `Idempotency-Key` required | Submit tokenized payment; 202 PAYMENT_PENDING (or 200 CONFIRMED if immediate); 409 INVALID_STATE/EXPIRED. |
| `POST /v1/orders/{order_id}/cancel` | User; owner only | `Idempotency-Key` required | Cancel before confirmation; 200 with EXPIRED/user_cancelled; 409 if payment pending or confirmed. |
| `POST /v1/webhooks/payments/{provider}` | Provider signature; mTLS where available | Provider event ID unique | Capture/refund/dispute callbacks; return 2xx quickly and process asynchronously. |
| `POST /v1/admin/sales` | Admin OIDC + RBAC + MFA | `Idempotency-Key` required | Create a scheduled sale and stock allocation. |
| `PUT /v1/admin/sales/{sale_id}/inventory` | Admin RBAC + `If-Match` version | `Idempotency-Key` required | Adjust stock within invariants; audited. |
| `POST /v1/admin/sales/{sale_id}/pause` | Admin RBAC | `Idempotency-Key` required | Pause or resume sale; admission fails closed. |
| `GET /v1/admin/sales/{sale_id}/reconciliation` | Admin RBAC | none | Invariant, lease and ledger drift report; paginated. |

Auth uses OIDC/OAuth2 bearer tokens or a browser session with CSRF protection; every user request checks `user_id` ownership and admin routes require RBAC (`sales:admin`, `refunds:admin`), MFA and short sessions. Admission tokens are signed, short-lived, sale/user-bound and rate-limited. Webhook endpoints verify signatures and timestamps and reject replays.

Writes require `Idempotency-Key`, retained durably in `idempotency_keys` with a unique constraint and stored response reference. Replays return the original status and body with `Idempotency-Replayed: true`; reusing a key with a different request body returns 409 `IDEMPOTENCY_KEY_REUSE`. Reservation keys live 7 days after terminal state, payment keys 30 days, archived for 90 days. The reservation key is scoped to user and sale; the payment key to user and order; provider retries use a deterministic provider idempotency key derived from `payment_id`.

Lists use cursor pagination (`limit` 1–100, opaque cursor over `(created_at, order_id)`, descending) with no offsets; an invalid cursor returns 400. Per-user, per-IP and per-device rate limits return 429 with `Retry-After`; a paused sale, full admission queue or unavailable admission tier returns 503 `ADMISSION_UNAVAILABLE` (fail closed). URLs are versioned `/v1`; fields are additive, unknown response fields are ignored by clients, and breaking changes require a new major version.

Error envelope:
```json
{"error":{"code":"SOLD_OUT","message":"The SKU is sold out","request_id":"req_123","retryable":false}}
```
Codes map to failure modes: 400 malformed, 401/403 auth or ownership, 404 not found (also used to hide others' orders), 409 `SOLD_OUT`/`RESERVATION_EXPIRED`/`INVALID_STATE`/`IDEMPOTENCY_KEY_REUSE`, 429 rate limited, 503 fail closed/paused/unavailable, 500/504 retryable server errors. Never return provider internals or PII.

Reserve request and response:
```http
POST /v1/sales/sale_42/reservations
Authorization: Bearer <token>
Idempotency-Key: 6f1e7c1a-...
X-Admission-Token: <signed queue token>
Content-Type: application/json

{"sku_id":"sku_42","quantity":1}
```
```json
{"reservation_id":"res_01J...","order_id":"ord_01J...","state":"RESERVED","expires_at":"2026-12-23T02:43:30Z","total":{"amount_cents":49900,"currency":"USD"}}
```
Payment request (`POST /v1/orders/ord_01J.../payments` with `Idempotency-Key` and body `{"payment_method_token":"pm_123","currency":"USD"}`) returns `202` with `{"order_id":"ord_01J...","payment_id":"pay_01J...","state":"PAYMENT_PENDING"}`; `GET /v1/orders/ord_01J...` returns the current state and `expires_at`, and catalog responses include an item with `stock_display` and `observed_at`.

## 6. Data Model

Postgres (or equivalent RDBMS) is authoritative for orders, reservations, inventory counts, stock tokens/leases, payments, ledger, idempotency and outbox; Redis holds only hot counters and caches. Transaction rows for a sale are co-located by `sale_id`: initially one multi-AZ primary, then hash partitions by `sale_id`.

| Entity | Keys and indexes | Lifecycle and consistency |
|---|---|---|
| `products`, `skus` | `products(product_id PK)`, `skus(sku_id PK, product_id)`; index `(product_id)`, `(status, updated_at)` | Catalog metadata: soft delete because orders reference SKUs; cached/replica reads; strong by ID at source, bounded-stale cached. |
| `sales` | `sale_id PK`, `sku_id`, `total_units`, `max_per_user`, `starts_at`, `ends_at`, `state`, `version` | Strong; admin updates use version/`If-Match`; pause enforced at gateway. |
| `inventory_balances` | PK `(sale_id, sku_id)`; `total_units`, `reserved_units`, `confirmed_units`, `version`; CHECK non-negative and reserved+confirmed ≤ total | Authoritative counts; strong ACID with reservation commit. |
| `inventory_ledger` | `entry_id PK`; unique `(reservation_id, action)`; `sale_id`, `sku_id`, `order_id`, action (reserve/confirm/release/refund), `units`, `idempotency_key` | Append-only; makes each stock effect exactly once; strong; 7-year retention. |
| `stock_tokens` | `token_id PK`; unique `(sale_id, partition_no)`; `capacity_units`, `reserved_units`, `confirmed_units`, `state`, `lease_expires_at`, `version` | Pre-split tokens sum to total; durable source for rebuilding Redis; strong. |
| `stock_token_leases` | `lease_id PK`; index `(token_id, state, expires_at)`; owner, units, epoch, `expires_at` | Bounded worker leases; reclaimed only from durable state and fenced by epoch. |
| `reservations` | `reservation_id PK`; unique `order_id`, unique `(user_id, idempotency_key)`; `token_id`, `state`, `expires_at`, `lease_expires_at`; index `(state, expires_at)` | Hold record; strong; hot 30 days then archive. |
| `orders` | `order_id PK`; unique `reservation_id`, unique `(user_id, idempotency_key)`; `sale_id`, `sku_id`, `quantity`, `amount_cents`, `currency`, `state` enum (CREATED/RESERVED/PAYMENT_PENDING/CONFIRMED/FAILED/EXPIRED/REFUNDED), `expires_at`, `payment_deadline`, `version`; indexes `(user_id, created_at DESC, order_id DESC)`, `(state, expires_at)` | State machine authority; strong; 7-year retention assumption. |
| `idempotency_keys` | PK `(scope, user_id, key)`; `request_hash`, `status`, `response_ref`, `expires_at` | Strong unique; replay after retries; purge after retention. |
| `payments` | `payment_id PK`; unique `(order_id, idempotency_key)`; index `provider_payment_id`; provider, amount, currency, state, `attempt_no` | Strong; provider idempotency key derived from `payment_id`; archive with orders. |
| `payment_webhook_events` | PK `(provider, provider_event_id)`; `payment_id`, `payload_hash`, `processed_at` | Dedupe provider redelivery; 90-day hot retention. |
| `ledger_entries` | `entry_id PK`; unique `(txn_id, account, direction)`; `order_id`, `payment_id`, `sale_id`, account, direction, `amount_cents`, currency | Append-only double-entry; strong in the same shard transaction; corrections are reversals; 7-year retention. |
| `outbox` | `outbox_id PK`; index `(published_at, outbox_id)`; aggregate type/id, event type/version, payload, attempts | Written in the same transaction; 7 days after publish; strong. |
| `notifications` | `notification_id PK`; unique `(order_id, template, channel)`; state, `provider_message_id` | At-least-once delivery, deduplicated effect; 90 days; eventual. |
| `audit_log` | `audit_id PK`; indexes `(resource, created_at)`, `(actor_id, created_at)`; actor, action, before/after, `request_id` | Append-only; 90 days hot, 1 year archive; eventual ingestion, immutable. |

```sql
-- Invariants enforced in the same transaction as reservation/confirm/release
ALTER TABLE inventory_balances ADD CONSTRAINT inventory_never_negative
  CHECK (reserved_units >= 0 AND confirmed_units >= 0
         AND reserved_units + confirmed_units <= total_units);
CREATE UNIQUE INDEX ledger_effect_once ON inventory_ledger (reservation_id, action);
CREATE UNIQUE INDEX order_idem_once ON orders (user_id, idempotency_key);
```

Partitioning, replication and lifecycle: hash partition transaction tables by `sale_id` to keep a reservation's order, inventory, ledger and outbox transaction on one shard; `order_id` carries a shard locator prefix so status/payment routes directly. A user's cross-sale history is an eventually consistent `order_history_by_user` projection built from the outbox, keyed by `user_id` with index `(created_at DESC, order_id DESC)`. Use a synchronous standby in a second AZ for RPO 0 of committed writes within the region, asynchronous read replicas for catalog/history, PITR backups, Kafka with 3 replicas/ISR 2, and Redis replicas treated as cache only. Lifecycle: reservations 30 days hot, orders/payments/inventory ledger 7 years, idempotency 7–30 days then archive, outbox 7 days, tokens until sale end plus 30 days, audit/log 90 days hot and 1 year archive, backups 35 days. Soft-delete products/SKUs (order history references them); hard-delete account PII on verified request except records under legal/financial retention, keeping pseudonymous IDs and ledger integrity.

Schema evolution uses additive expand-contract migrations (nullable field, dual-write, key-range backfill with checkpoints, switch reads, drop old field), versioned event envelopes, concurrent index builds, consumers deployed before new enum values, and never updates posted ledger entries (correct with compensating entries). Re-sharding by `sale_id` uses logical replication/dual-write with fencing, invariant verification and a sale-pause cutover. Consistency contract: inventory balances, tokens/leases, reservations, orders, payments, ledger, idempotency and outbox are linearizable per sale/shard through Postgres ACID; catalog metadata is cached with bounded staleness; stock display is eventual (≤5 s) and never used to accept a reservation; notifications and audit are at-least-once and deduplicated.

## 7. High-Level Architecture

```mermaid
flowchart LR
    User["User (web/mobile)"] -->|"HTTPS sync"| Edge["CDN + WAF + bot checks"]
    Edge -->|"cache hit / static queue sync"| User
    Edge -->|"signed ticket, sync"| WR["Virtual waiting room"]
    WR -->|"shaped sync"| GW["API gateway + authN + rate limits"]
    GW -->|"sync read"| Catalog["Catalog read service"]
    Catalog -->|"sync"| CatCache[("Catalog cache")]
    Catalog -->|"sync replica read"| Repl[("Postgres read replicas")]
    GW -->|"sync reserve/cancel"| Order["Order / reservation service"]
    Order -->|"sync atomic token Lua"| Redis[("Redis Cluster: stock tokens + idempotency cache")]
    Order -->|"sync ACID tx"| PG[("Postgres primary: inventory, orders, reservations, ledger, idempotency, outbox")]
    PG -->|"async CDC/outbox publisher"| Kafka["Kafka event bus"]
    Kafka -->|"async at-least-once"| Pay["Payment / saga orchestrator"]
    Pay -->|"sync retryable API"| PSP["Payment provider (tokenized, 3-DS/SCA)"]
    Pay -->|"sync tx"| PG
    PSP -->|"async signed webhook"| GW
    Kafka -->|"async"| Recon["Expiry + reconciliation workers"]
    Recon -->|"sync CAS tx"| PG
    Recon -->|"rebuild / lease change sync"| Redis
    Kafka -->|"async"| Notify["Notification worker"]
    Notify -->|"async"| Msg["Email / SMS / push provider"]
    PG -->|"replication sync/async"| Repl
```

Components: the edge/CDN/WAF serves cached catalog and queue/sold-out pages, blocks abuse and issues admission tokens; the waiting room shapes arrivals; the API gateway authenticates, checks ownership and pause flags and forwards idempotency keys; the catalog read service serves metadata and an eventual stock display; the order/reservation service performs atomic token admission and the authoritative Postgres transaction; Redis holds hot tokens/idempotency cache only; Kafka carries outbox events; the payment/saga orchestrator owns provider idempotency, state transitions and compensations; expiry/reconciliation workers enforce durable expiry, idempotent release and invariant repair; notification workers deliver at-least-once messages.

Flows (sync/async):
1. **Browse (sync):** user → edge cache; on a miss, catalog service → cache/read replica. The response carries `stock_display` with `observed_at`; it never checks or reserves inventory, and browse remains available while the write path is paused.
2. **Reserve (sync commit):** the waiting room issues a signed ticket; `POST /reservations` with `Idempotency-Key` runs the token Lua; sold-out returns 409 without a durable write; success or duplicate commits one Postgres transaction (order RESERVED, reservation, inventory balance/ledger, idempotency, outbox), then returns 201. If the durable commit fails, the provisional token is reclaimed by lease expiry/reconciler and the API returns a retryable error.
3. **Pay (sync acceptance, async confirmation):** `POST /payments` commits a durable PAYMENT_PENDING payment and outbox, returns 202; the worker calls the provider with a deterministic idempotency key; a signed webhook or active provider query confirms capture, transitions via CAS to CONFIRMED, posts ledger entries and confirms inventory, then emits notification events. Declines return to RESERVED while the hold has time, otherwise FAILED releases stock; confirmed orders can later move to REFUNDED.
4. **Expiry/cancel and admin (async/durable):** a delayed message and a periodic reconciler read durable `expires_at`, CAS RESERVED → EXPIRED, and write one unique release effect plus outbox; admin inventory writes use `If-Match`, a Postgres transaction, audit and outbox, and a pause flag closes admission. Redis counters change only from durable state (rebuild/drain/release), never from keyspace-expiry events.

Storage and caching choices: Postgres for ACID source-of-truth rows and transactional outbox ([Databases & Storage](hld-databases.md), [Payment Ledger Design](hld-design-payment-ledger.md)); Redis for hot admission counters and idempotency cache ([Caching](hld-caching.md)); Kafka for asynchronous integration with at-least-once delivery ([Messaging & Async](hld-messaging.md)); CDN for catalog, queue and static content ([CDN & Media](hld-cdn-media.md)); read replicas/object storage for read scale and archives. Consistency and trade-off details are in [CAP & Consistency](hld-cap-consistency.md) and [Distributed Systems](hld-distributed-systems.md).

## 8. Component Deep Dives

### 8.1 Inventory admission: why not one row or one hot key
```mermaid
flowchart TD
    P["Pessimistic: SELECT ... FOR UPDATE on the SKU row"] --> PC["Correct but serializes one row; locks, connection pools and DB CPU fail under 100k QPS"]
    O["Optimistic: UPDATE ... WHERE version = ?"] --> OC["Losers retry and amplify writes on the same row; not enough for a burst"]
    R["Chosen admission: Redis token Lua + waiting room"] --> RC["Atomic per token and spread over token shards; Postgres commits only the 1,000 winners"]
```
Pessimistic locking gives a simple conditional SQL update, but all requests queue on one row; optimistic locking avoids locks, but at 100k QPS against 1,000 units almost every attempt fails and retries, thrashing the database. Neither can absorb the burst, and neither does the admission tier by itself: one Redis key is a single-shard bottleneck and cannot solve a 100k QPS hot SKU. The capacity plan therefore combines three layers.

At 100k QPS on a 1,000-unit SKU, after at most 1,000 successes the remaining ~99k QPS are sold-out rejects. CDN/WAF and the waiting room absorb and shape the burst (target 5k/s to the backend); pre-split Redis tokens reject most of the remainder at high rate; an edge cache with a short TTL serves repeated "sold out" responses; Postgres sees only winners. Stock is pre-split into tokens (for example, 40 tokens × 25 units = 1,000) sized so each token stays within its safe ops/s. Fixed tokens can strand units in an unlucky token, so the trade-off is bounded false sold-out while a durable lease drain/rebalance moves unused capacity; a single global counter avoids that but reintroduces the hot key. Bounded token leases are the alternative: an admission worker leases a block of units for an epoch, and unspent units return on lease expiry through Postgres state, never by a blind Redis `INCR`.

Redis atomic admission is per token and uses one hash tag so stock, reservation and idempotency keys share a slot: `stock:{sale:sku:token}`, `idem:{sale:sku:token}:u:<user>:k:<client-key>`, `res:{sale:sku:token}:<reservation-id>`. The script returns the same reservation for a duplicate key and decrements once:
```lua
-- KEYS[1] stock token; KEYS[2] idempotency key; KEYS[3] reservation key (same slot)
-- ARGV[1] reservation_id; ARGV[2] quantity; ARGV[3] request_hash; ARGV[4] ttl_seconds
local existing = redis.call('GET', KEYS[2])
if existing then
  local rec = cjson.decode(existing)
  if rec.request_hash ~= ARGV[3] then return {'CONFLICT', rec.reservation_id} end
  return {'DUPLICATE', rec.reservation_id}
end
local available = tonumber(redis.call('GET', KEYS[1]) or '0')
local qty = tonumber(ARGV[2])
if available < qty then return {'SOLD_OUT', ''} end
redis.call('DECRBY', KEYS[1], qty)
local rec = cjson.encode({reservation_id=ARGV[1], request_hash=ARGV[3]})
redis.call('SET', KEYS[2], rec, 'EX', tonumber(ARGV[4]))
redis.call('SET', KEYS[3], rec, 'EX', tonumber(ARGV[4]))
return {'RESERVED', ARGV[1]}
```
This is a provisional hold, not the sale. Redis scripts are atomic for that token, but Redis is not ACID and is never the source of truth. The order service must commit the reservation in Postgres before returning success. The Redis TTL is a safety hint (slightly longer than the 10-minute hold), so keyspace expiry is not the expiry mechanism. If Redis loses state before that Postgres commit, a retry may decrement another token; the durable unique `(user_id, idempotency_key)` admits only one order, and the duplicate token is released idempotently. That can create a transient extra hold or false sold-out, never a second committed sale.

### 8.2 Durable reservation state machine, expiry and reconciliation
Postgres is authoritative for orders, inventory balances, reservations, stock tokens/leases, payments, ledger, idempotency and outbox. One ACID transaction on one shard writes the order/reservation state, inventory balance and ledger effect, idempotency key and outbox row; constraints reject any commit that would exceed stock. ACID applies to these relational records, not to Redis. Redis keyspace expiry notifications can be lost or duplicated, so treat them as an optional wake-up hint only.

```mermaid
sequenceDiagram
    autonumber
    actor Buyer
    participant O as "Order service"
    participant R as "Redis token shard"
    participant P as "Postgres (authority)"
    participant W as "Payment worker"
    participant PSP as "Payment provider"
    Buyer->>O: POST reservation (Idempotency-Key)
    O->>R: Lua stock + idempotency + reservation (one token slot)
    alt sold out
        R-->>O: SOLD_OUT
        O-->>Buyer: 409 SOLD_OUT (no durable write)
    else held or duplicate idempotency key
        R-->>O: RESERVED or DUPLICATE reservation_id
        O->>P: ACID tx: RESERVED + reservation + inventory ledger/balance + outbox, unique key
        P-->>O: commit or return existing order
        O-->>Buyer: 201 RESERVED with expires_at
        Buyer->>O: POST payment (Idempotency-Key)
        O->>P: tx PAYMENT_PENDING + payment + outbox
        O-->>Buyer: 202 PAYMENT_PENDING
        P-->>W: outbox event (async)
        W->>PSP: authorize/capture (provider idem key, retryable)
        PSP-->>W: result or signed webhook (async)
        W->>P: CAS CONFIRMED + capture ledger + inventory confirm
        P-->>Buyer: notification (async)
    end
    Note over P,O: Expiry uses durable expires_at; Redis TTL and keyspace events are only hints
```
Order state machine: `CREATED → RESERVED` on a durable admission commit; `RESERVED → PAYMENT_PENDING` when the payment intent is persisted; `PAYMENT_PENDING → CONFIRMED` after capture (ledger posted, inventory confirmed); `PAYMENT_PENDING → RESERVED` on a definitive decline with time remaining, otherwise `→ FAILED` with stock released; `RESERVED → EXPIRED` on the 10-minute timeout or user cancel; `CREATED → FAILED` on admission/commit failure with compensation; `CONFIRMED → REFUNDED` for refunds/chargebacks (reversing ledger, restocking only per policy). Every transition uses a compare-and-set (`state = expected AND version = v`) and writes its ledger, inventory and outbox effects in the same transaction; handlers also check reservation/order IDs and provider event IDs before applying.

Expiry/release is durable and idempotent: the outbox schedules a delayed message at `expires_at`, and a periodic reconciler scans the partial index `(state, expires_at)` for due or stuck rows. A worker attempts `RESERVED → EXPIRED` CAS, writes the unique release effect `(reservation_id, 'release')`, inventory balance update and outbox, all in one transaction; a duplicate message or worker retry finds the state already terminal and does nothing. If the order is `PAYMENT_PENDING`, the worker defers to `payment_deadline`, queries the provider before releasing, and if a late capture arrives after release it automatically triggers a refund. Redis token counters are adjusted from the durable release/rebuild path, never by a raw keyspace event or blind `INCR`. The reconciler compares token capacity/reserved/confirmed sums with `inventory_balances`, confirmed orders with ledger entries, due reservations with terminal states, and outbox/event lag; it repairs with CAS/lease state, pauses the sale on an invariant breach, and records an incident.

Correctness under failures: retries return the same reservation through idempotency; a crash after Redis success before Postgres commit leaves an uncommitted provisional hold that lease expiry/reconciliation reclaims, with at most one durable order; failover loses no committed transaction within the replicated bound; expiry/reconciliation releases once; Postgres constraints reject would-be oversells. Redis failure makes new requests fail closed (503/queue) and rebuilds token counters from durable token/lease/balance rows; if truth is ambiguous (primary unavailable, split brain, corrupt ledger), the sale remains paused. The bounded trade-off is availability — false sold-out or a paused sale — never selling stock twice. Catalog display and order-history projections are eventually consistent surfaces and are not used to decide stock.

### 8.3 Payments, idempotency, refunds and the saga
A provider timeout means the charge may have succeeded, so payment submission first commits a durable `PAYMENT_PENDING` intent with a unique `(order_id, idempotency_key)` payment row and outbox. The worker calls the provider with a deterministic provider idempotency key derived from `payment_id`; retries reuse the same key, duplicate client requests replay the stored outcome, and active queries/settlement files resolve unknown states. Webhooks are signature-verified, deduped by `(provider, provider_event_id)` and applied with state/version CAS. Duplicate capture is prevented by provider idempotency plus unique payment and ledger constraints, not by trusting webhook order. Card tokens and 3-DS/SCA challenges stay with the provider; the platform stores only tokens and references.

```mermaid
flowchart LR
    Saga["Order saga orchestrator"] --> S1["Reserve stock (Inventory)"]
    S1 --> S2["Capture payment (Payment)"]
    S2 --> S3["Confirm order / create shipment (Fulfillment)"]
    S2 -. "decline or unknown" .-> C1["Compensate: release reservation (idempotent by reservation_id)"]
    S3 -. "refund or chargeback" .-> C2["Compensate: reverse ledger, provider refund, cancel shipment / restock per policy"]
```
An orchestrated saga is chosen over 2PC because 2PC holds locks across services and reduces availability during the spike; each saga step is a local ACID transaction plus an idempotent outbox event. Sagas do not provide isolation: intermediate states are visible (held, pending payment) and compensations replace rollback. Every compensation is keyed by reservation/order/payment ID, so retries are harmless: release stock, refund and cancel shipment each have a unique durable effect. A decline with time left returns the order to RESERVED for retry; otherwise FAILED releases stock. Capture after an EXPIRED hold is refunded; a chargeback or refund moves CONFIRMED → REFUNDED, reverses the ledger with compensating entries and restocks only under the sale policy. The ledger/refund design is covered further in [Payment Ledger Design](hld-design-payment-ledger.md).

### 8.4 Virtual waiting room and bot mitigation
At 00:00:00, a million users arriving at the origin would saturate gateways and backends. Place a virtual waiting room at the CDN/WAF edge (managed waiting room or edge compute): users receive a signed, short-lived admission ticket with an estimated wait; the edge releases traffic at a controlled default of 5,000 users/s (adjustable per sale) and serves cached queue/sold-out pages. Admission tickets prove queue admission only, are bound to sale/user, and are rate-limited; they never grant stock. Arrival bursts queue at the edge while backend capacity protects the database. Enforce per-user, per-IP and per-device rate limits at edge and API, returning 429/503 with `Retry-After`; make admission rate a feature flag and monitor queue wait. The trade-off is added wait and potential unfairness versus origin survival; priority lanes only for verified or accessibility cases with an explicit policy.

Bots and scalpers: apply CAPTCHA/Turnstile or risk-based challenges before enabling reserve; add device fingerprints, verified account/phone/email, per-identity, per-card and per-address purchase limits, velocity and behavior rules, account-takeover detection, signed tokens with replay protection and post-sale resale anomaly detection. Challenge only when risk is elevated to limit false positives, but enforce limits server-side at the reservation transaction rather than trusting clients. Queue position is fairness, not a stock guarantee; measure challenge completion, abandonment and false-positive rates. See [Rate Limiter Design](hld-design-rate-limiter.md) and [Security](hld-security.md).

### Decision and Trade-Off Matrix
| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Inventory admission | Sharded Redis token counters behind a waiting room | Pessimistic/optimistic DB update; one global Redis key | Scales admission and keeps DB free of rejects; single key still bottlenecks. Cost: false sold-out from token skew and Redis operational complexity. |
| Source of truth | Postgres ACID for orders, inventory, ledger, idempotency and outbox | Redis as authority; distributed 2PC | Durable correctness under crash/failover; Redis is rebuilt. Cost: dual-write compensation and Postgres is the write ceiling. |
| Hold expiry | Durable state + delayed queue + reconciler CAS and idempotent release | Redis TTL/keyspace expiry only | Survives Redis loss/restart and duplicate notifications; no double release. Cost: more workers and reconciliation logic. |
| Cross-service transaction | Orchestrated saga with idempotent compensations | Two-phase commit | Availability during the spike and no long cross-service locks. Cost: no isolation; intermediate states and compensations must be designed. |
| Payments | Provider tokenization, persistent idempotency keys, webhooks + reconciliation | Store cards and capture synchronously | Reduces PCI scope and handles unknown outcomes/retries. Cost: eventual confirmation and provider webhook dependency. |
| Traffic shaping | Edge virtual waiting room + bot controls | Direct load balancing | Protects origin/PG at 100k QPS; most traffic never reaches the transaction path. Cost: wait, fairness and false-positive tuning. |
| Catalog read path | CDN/cache with eventual `stock_display`; reserve authoritative | Strong stock display from inventory | Keeps browse fast/available; display may lag ≤5 s. Cost: users may see stale sold-out/available; reserve settles truth. |
| Hot-SKU tokens | Pre-split tokens with bounded lease drain/rebalance | Single counter or serialized queue | Distributes load over shards and accepts bounded false sold-out. Cost: stranded capacity until drained; token count tuning. |

## 9. Distributed Systems Considerations

- **Consistency and CAP/PACELC:** inventory, orders and ledger choose strong consistency with partition tolerance for transactions; during a partition they fail closed (queue/503) rather than risk two writers. Catalog and stock display choose availability with bounded staleness. Synchronous intra-region replication trades latency for durability.
- **Replication and failover:** Postgres primary with a synchronous standby in another AZ; consensus/leader election and fencing tokens prevent an old primary from committing after losing the lease. Read replicas are asynchronous; Redis failover may lose recent writes because it is admission/cache state and is rebuilt; Kafka uses ISR 2 of 3.
- **Partitioning and co-location:** hash `sale_id` for transaction tables so order, reservation, inventory, ledger and outbox commit in one shard; token partitions spread admission; `order_id` locator prefixes route status/payment. User history is a CQRS projection; no cross-shard transaction is required.
- **Leases and fencing:** token/sale lease ownership uses durable epochs; an expired worker's write is rejected by its epoch. A Redis lock is not the authority for stock or order transitions.
- **Idempotency and delivery semantics:** unique request keys in Postgres plus Redis cache; provider idempotency keys; webhook event deduplication; outbox committed atomically and Kafka delivered at-least-once; consumers apply unique ledger/event effects idempotently. Exactly-once is an effect property, not a delivery promise. Partition Kafka by `order_id`/`reservation_id` for per-order ordering; expiry uses a durable delayed queue.
- **Unknown outcomes, retries and circuit breakers:** timeouts and circuit breakers isolate the provider; query the provider before declaring failure; bounded retries with jitter/backoff and dead-letter queues; duplicate webhook/worker deliveries are no-ops via state/version CAS.
- **Backpressure and hot keys:** the waiting room, per-token counters, bounded queues and load shedding; a full queue returns 429/503 and never accepts then drops a durable winner. A single SKU counter is one partition; pre-split tokens/bounded leases distribute load and accept bounded false sold-out; sold-out responses are cached at edge.
- **Clock skew:** expiry, leases, idempotency retention and provider deadlines use database/server time and monotonic epochs; client clocks are not trusted; NTP with safety margins prevents early or late expiry.
- **Eventual consistency surfaces:** stock display (≤5 s stale), user-history projection, notification delivery and payment confirmation after webhook/query. None is authoritative for stock.
- **Multi-region:** one home region owns inventory writes for a sale; other regions serve catalog and read-only order status; DR failover fences the old primary and resumes only after inventory/ledger verification. Active-active inventory writes for one SKU need consensus and are not worth the latency/correctness risk here.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User impact | Degraded behavior | Recovery / reconciliation | Consistency caveat |
|---|---|---|---|---|---|
| App/gateway instance failure | health checks, 5xx slope | brief retries or errors | load balancer reroutes; queue holds traffic; idempotency makes retries safe | restart/replace; uncommitted provisional holds expire or are reclaimed | A retried request replays the stored outcome; no duplicate effect. |
| Postgres primary failover | heartbeat, replication lag, connection errors | reservations/payments pause; 503/queue | fail closed; no new commits; admission stops | consensus promotes sync standby and fences old primary; reconciler rebuilds Redis tokens and checks invariants | Committed intra-region transactions survive; DR async standby can lose up to RPO-bound recent writes. |
| Read replica lag or outage | replication lag metric, replica errors | stale catalog/history | serve cache; owner status reads primary; catalog remains read-only | catch up or reroute reads; repair history projection | Display staleness bounded; reservation correctness unaffected. |
| Redis token shard loss/failover | timeouts, Redis health, token drift metric | reserve 409/503/queued; possible false sold-out | pause new admissions or lower rate; serve cached sold-out/queue | rebuild counters from durable stock tokens/leases/balances; drain/refill leases; verify invariant | Provisional holds lost or expired; no oversell because Postgres commit is authority. |
| Kafka/outbox broker failure | producer/consumer errors, lag/ISR | notifications and payment worker delayed | order remains durable; outbox retains events; expiry reconciler scans Postgres | replay outbox/events idempotently; catch up consumers; dead-letter repair | Latency, not correctness; handlers must tolerate redelivery and stale events. |
| Network partition | timeout/error spikes, retry storms | 503/queue, payment pending | circuit breakers, fail closed across the partition, no cross-region writes | heal; retry with idempotency; provider query; reconcile outbox | Single-writer/fencing prevents split brain; users may need to retry later. |
| AZ failure | health checks, capacity and error metrics | brief errors and latency; throttled admission | multi-AZ gateways/services, DB, Redis and Kafka continue; reduce admission rate | failover and capacity restore; rebuild admission; check inventory/ledger | Synchronous standby preserves committed orders; throughput is reduced. |
| Region outage | region health, DNS health checks | sale unavailable; in-flight users lose queues or pending payments | DR failover, cached/queue pages, fail closed until verification; customer status page | promote DR, fence old primary, reconcile provider settlement, resume only after invariant checks | RTO ≤30 min, RPO ≤5 min; recent reservations may be lost/replayed through idempotency. |
| Data corruption / bad deploy | invariant jobs, canary, audit, checksums | wrong stock/state or broken checkout | pause sale, disable writes, roll back or canary stop, freeze releases | restore PITR to a new instance, compare ledger/audit, replay outbox idempotently, refund or compensate affected orders | Constraints block negative stock but not bad admin input; manual review may be required. |
| Payment provider outage/unknown outcome | provider errors/latency, webhook lag | user sees PAYMENT_PENDING | retry same idempotency key, circuit breaker, active query; hold deadline and late-capture auto-refund | reconcile settlement files/disputes with idempotent refunds | Platform and provider converge eventually; never retry capture with a new key. |
| Expiry vs payment race | CAS conflicts, aging holds | order may show pending then terminal or refund | both workers use CAS; exactly one transition wins; loser re-reads state | late capture after EXPIRED triggers refund; release once | Defined outcome; no double release or duplicate capture. |
| Sold-out/bot flood/hot shard saturation | queue/rate metrics, Redis latency, token stranded ratio | long waits, 429/503, false sold-out | lower admission rate, cached sold-out, drain/rebalance tokens, block abusive clients | adjust bot rules and token count; capacity review | False positives and false sold-out are bounded; no oversell. |
| Reconciliation drift | scheduled invariant report, continuous checks | may be invisible until checkout fails | pause affected sale until resolved | idempotent repair of releases/confirms/leases; rebuild Redis; postmortem and audit | Repair is idempotent and audited; order/ledger authority remains. |

Recovery semantics: Postgres order/reservation/inventory/ledger/idempotency rows are the durable source of truth; Redis and Kafka are recoverable. Every repair is an idempotent CAS or unique-keyed ledger/outbox operation. A sale is paused (`sale.state` plus gateway flag) whenever inventory, ledger or replication truth is ambiguous; operators resume only after invariants pass. Replays are safe because effects are keyed by reservation/order/payment/provider-event IDs, and reconciliation can always rebuild Redis tokens from durable balances and leases.

## 11. Security & Compliance

- **AuthN/authZ:** OIDC/OAuth2 bearer tokens or a secure browser session with CSRF protection; every order/reservation read and write checks `user_id` ownership; admin routes require RBAC (`sales:admin`, `refunds:admin`), MFA and short sessions; service-to-service mTLS; webhook endpoints verify signatures/timestamps and reject replays. Admission tokens are signed, short-lived and sale/user-bound.
- **Encryption and secrets:** TLS 1.2+ in transit, mTLS internally, encryption at rest for Postgres, backups, Kafka, Redis snapshots and object storage; keys in KMS/secrets manager with rotation and least privilege; no secrets or provider tokens in logs.
- **PCI DSS and payments:** Assumption/requirement: the organization must comply with PCI DSS where cardholder data is stored, processed or transmitted; this design keeps PAN and CVV out of platform systems using provider-hosted fields/tokenization and 3-DS/SCA where required. The platform stores only provider tokens and payment references; scope is documented and reviewed. A SAQ/assessment is an organizational deliverable, not a claim made by this note.
- **Fraud, bots and abuse:** waiting room plus CAPTCHA/Turnstile/risk-based challenge before reserve; device fingerprints, verified account/phone/email, per-identity/per-card/per-address purchase caps, velocity limits, account-takeover detection and scalper/resale anomaly review. Risk rules run server-side at reservation; false positives are tracked and risk data is minimized and retained only as needed (assumption).
- **Audit:** immutable append-only audit records for admin inventory/sale changes, pauses, refunds, chargebacks, access-control changes and payment state transitions, with actor/service, request ID and before/after. Store in a restricted tamper-evident sink and export to SIEM; check for gaps daily. Financial-record retention assumption: 7 years.
- **Privacy and retention:** collect minimum PII; use opaque IDs in URLs, events and logs; redact tokens, email/phone and payment data from logs; honor access/deletion requests except where financial-record retention applies, then pseudonymize non-required fields. Regional data residency and GDPR/CCPA obligations are assumptions to validate per market.
- **Compliance regimes (assumptions to confirm):** PCI DSS, GDPR/CCPA, local tax/financial-record retention and 3-DS/SCA rules; no certification is asserted here. Audit retention and deletion jobs are organizational requirements.

## 12. Observability & Operations

- **SLIs/SLOs and error budgets:** reserve availability/latency (99.95%, p95 150 ms), browse availability/latency, payment submission, committed-order truth (no detected oversell), payment duplicate capture, expiry/reconciler lag and notification delivery. Monthly error budget is 0.05%; burn-rate alerts fire at 2x and 10x consumption, and risky changes freeze when the budget is exhausted.
- **Metrics:** `reserve_attempts_total` by result (`reserved`, `duplicate`, `sold_out`, `rate_limited`, `admission_unavailable`), latency histograms per path, Redis token availability/lease age, Postgres replication lag and lock waits, outbox/Kafka lag, payment state counts and provider latency, reconciler drift/backlog, queue depth/wait, idempotency conflicts, cache hit ratio and cost per unit. Keep labels bounded: `sale_id` only for live sales; never `user_id`, `order_id` or idempotency keys as metric labels — use traces/exemplars.
- **Logs and tracing:** structured JSON logs with `request_id`, `trace_id`, `sale_id`, `sku_id`, `reservation_id`, `order_id` and outcome; no PAN, tokens, raw email/phone or full idempotency keys. OpenTelemetry traces run from edge through gateway, order, Postgres, outbox, payment and provider with W3C context propagation; tail sampling captures all payment/state-transition spans while high-volume catalog/reserve paths are sampled. Cardinality and privacy budgets are enforced in the telemetry pipeline.
- **Dashboards and alerts:** a sale war room shows edge QPS, queue wait, admission rate, token stock, reserve outcomes, DB/Redis latency, pending payments, expiry backlog and invariant drift. Page on correctness/invariant or payment risk; ticket degradations. Alert on Redis failover/rebuild, replication lag, webhook lag, provider unknown rate, 5xx spikes, queue wait and cost anomalies.
- **Runbooks and change control:** pre-sale load test and capacity headroom check; feature flags for admission rate, sale pause/resume and payment submissions; canary/shadow traffic, blue/green app rollout and backward-compatible migrations; no risky deploy during peak or an active sale. Runbooks cover Redis rebuild, Postgres failover/restore, provider outage, pause and reconcile, refund storm and bot attack; every incident ends with an invariant audit and postmortem.

## 13. Cost Optimization

- **Major cost drivers:** CDN media/API egress (400 GB/day baseline), Redis HA shards for short bursts, Postgres IOPS/storage/replicas and backups, Kafka retention, observability volume/cardinality, waiting-room/bot services, payment provider fees and multi-region DR capacity.
- **Lifecycle and tiering:** hot Postgres for recent orders (for example 90 days), archive older orders/ledger to object storage while keeping immutable retention metadata; short TTLs for reservations/idempotency; outbox/Kafka 7 days; audit 90 days hot and 1 year archive; backups 35 days; image/CDN lifecycle policies. Archiving does not weaken the ledger or reconciliation.
- **Caching and edge absorption:** catalog and static sold-out/queue pages at the CDN; target origin catalog traffic ≤2% of edge reads; short-TTL availability display cache (never used to accept a reservation). The waiting room is a cost control: it keeps origin/DB/Redis near steady state instead of provisioning for the 100k QPS peak.
- **Compression, batching, sampling:** compress Kafka payloads and internal RPCs, batch outbox publishing and non-critical notifications without batching the ACID commit, sample high-volume traces/debug logs, drop high-cardinality labels and compress/rotate logs. Do not retain raw provider payloads after hashing/processing unless needed for disputes.
- **Capacity strategy:** reserved/committed baseline for steady state, scheduled scale-up for known sale windows, read replicas only where reads need them, warm DR standby (not active-active) and edge/serverless capacity for burst absorption. Right-size Redis token shards and token count; Redis memory is tiny, so cost is HA provisioned capacity rather than bytes.
- **Unit economics:** track USD per 1,000 orders, USD per 1M edge requests and egress GB/month. Illustrative assumptions (verify current provider rates): CDN egress at USD 0.05/GB makes 400 GB/day ≈ USD 600/month, and 5x growth ≈ USD 3,000/month; mixed DB storage at USD 0.10/GB-month for about 28 TB is roughly USD 2,800/month, with archive cheaper. Observability volume and Redis HA often dominate before raw order bytes do. Cost actions must not weaken invariant enforcement or payment reconciliation.

## 14. Scalability & Evolution

- **1-year/5-year:** traffic and orders grow roughly 1.5x by year 1 and 5x by year 5 (5M orders/day, about 500k QPS edge). Token counts, catalog replicas and archive tiers scale linearly; the hot-SKU design still works because stock remains small and rejects stay at the edge.
- **10x (10M orders/day, 1M QPS edge, 10k/s shaped):** what breaks first is the single Postgres primary's write/IOPS and connection count, a Redis slot's ops/s, Kafka partition count, observability cardinality, provider rate limits and waiting-room fairness. Changes: hash-partition transaction tables by `sale_id` across Postgres shards; partition Kafka by `order_id`; increase token count and Redis slots; split notification and expiry consumers; add provider capacity; keep sold-out rejects at edge.
- **100x (100M orders/day, 10M QPS edge, 100k/s shaped):** use dedicated sale cells by region/product, a global edge queue with per-sale admission, a pinned home region per sale, partitioned append-only ledger/reporting stores, CQRS/search-backed catalog, multiple payment providers with per-provider idempotency, and separate observability tiers. Most traffic still never reaches the transactional path.
- **Multi-region:** serve catalog and existing-order reads globally via replicas/CDN; keep a sale's inventory writes in one home region; DR is active-passive with fencing, RPO ≤5 min, RTO ≤30 min, and verification before resume. Active-active inventory writes for one SKU need consensus and are not recommended. New regions require data-residency, provider and tax review (assumptions).
- **Schema and entity evolution:** additive migrations, versioned events and dual-write/replay; re-shard by `sale_id` using logical replication/dual-write with a freeze or fencing at cutover; new catalog types get separate read models. Event-sourced ledger is possible later but not required at baseline.
- **Product variants:** seat-map booking is a separate model (seat-level rows, multi-seat atomic holds, adjacency/best-available, resale) and should not be forced into SKU counters. Returns/restock policies and marketplace multi-tenancy are extensions; tenant isolation and quotas must be added before sharing a sale cell. Capacity and cost models are reviewed annually.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 browse catalog | Catalog read service, CDN edge, read replicas | cached metadata plus `stock_display`/`observed_at`; reserve remains authoritative; browse independent of write path | Read replica lag or outage | 100k QPS catalog load test; cache-hit and ≤5 s staleness assertion; regression that reserve never reads display |
| FR2 reserve hold | Order/reservation service, Redis stock tokens, Postgres primary | per-token idempotent Lua, unique `(user_id, idempotency_key)`, ACID order/reservation/inventory/outbox tx | Redis token shard loss/failover | 100k QPS reserve/fault test; oversell invariant SQL count; duplicate-key returns same reservation without second decrement |
| FR3 idempotent payment | Payment/saga orchestrator, Postgres primary | durable PAYMENT_PENDING, unique payment idempotency, provider idempotency key, webhook dedupe, state CAS | Payment provider outage/unknown outcome | sandbox duplicate request/webhook/timeout injection; zero duplicate ledger effects; provider settlement reconciliation |
| FR4 expiry and release | Expiry/reconciliation workers, durable delayed queue, Postgres | durable `expires_at` scan/queue, CAS state transition, unique `inventory_ledger` release, outbox; Redis rebuild only | Expiry vs payment race | expiry race/clock-skew test; Redis keyspace expiry disabled test; reconciler drill and release-once assertion |
| FR5 status, history, notifications | Order service, order-history projection, notification worker | owner auth, keyset cursor index, outbox at-least-once with unique notification key | Kafka/outbox broker failure | authz/IDOR tests; cursor contract test; notification redelivery dedupe test |
| FR6 refunds and chargebacks | Payment/saga orchestrator, ledger, order state machine | CONFIRMED → REFUNDED with compensating ledger entries, provider refund idempotency, policy-based restock | Payment provider outage/unknown outcome | chargeback/refund sandbox drill; double-refund and double-restock tests; finance ledger reconciliation |
| FR7 admin inventory and reconciliation | Admin API, Postgres primary, reconciler | version/If-Match stock adjustments, DB CHECK, audit/outbox, pause flag checked at gateway | Data corruption / bad deploy | admin access/audit review; version-conflict and invariant tests; pause enforcement test |
| FR8 fair access and abuse limits | Edge WAF, virtual waiting room, API gateway | signed admission tickets, CAPTCHA/risk challenges, per-identity rate/purchase limits, token replay prevention | Sold-out/bot flood/hot shard saturation | bot red-team and rate-limit test; false-positive/queue-fairness metrics; admission-token replay test |
| NFR availability and latency | Waiting room, edge cache, multi-AZ services | timed admission shaping, retries/circuit breakers, health checks, canary | AZ failure | AZ failover game day; 100k QPS load test; SLO/error-budget review |
| NFR durability and ACID | Postgres primary, sync standby, backups, outbox | synchronous replication, constraints, WAL/PITR, idempotent replay | Postgres primary failover; Region outage | failover/restore drill; invariant SQL and ledger-balance test; PITR restore verification |
| NFR security and privacy | AuthN/RBAC, WAF, tokenized provider payments, audit log | TLS/mTLS, KMS, tokenization/3-DS, redacted logs, retention/delete jobs, SIEM export | Data corruption / bad deploy | penetration test; access review; PCI scope and retention review; deletion audit |
| NFR observability and cost | OTel metrics/traces, dashboards, cost monitors | SLO/invariant alerts, bounded-cardinality labels, sampling, egress/storage lifecycle monitors | Reconciliation drift | alert-route test; monthly SLO and unit-cost review; chaos/reconciliation drill |

## 16. Interview Follow-Up Questions

**How do you protect one hot SKU at 100k QPS?** A single counter is a single partition and serializes; the waiting room shapes arrivals to 5k/s, edge caching serves sold-out and static pages, pre-split Redis tokens distribute atomic decrements across shards, and Postgres commits only 1,000 winners. Most 100k QPS is rejected before the database. The difficult trade-off is token skew causing false sold-out; bounded lease drain and rebalancing reclaim stranded units at the cost of more operational machinery.

**What happens if Redis loses state mid-sale?** Fail closed for new admissions: queue/503 or cached sold-out, then rebuild token counters from Postgres durable stock tokens, leases and balances. Provisional holds not yet committed to Postgres are not sales; they expire/reclaim. Never blindly `INCR` on a release, because a lost decrement followed by an increment would invent stock; use durable release records and absolute rebuild. The worst outcome is lost availability (false sold-out or a pause), not overselling.

**How do you reconcile inventory and the ledger, and prove no oversell?** The authoritative window is a Postgres transaction that updates the balance, writes the unique inventory ledger effect, order/reservation state, idempotency key and outbox. Jobs compare token capacity/reserved/confirmed sums with balances, confirmed orders with ledger entries, and provider captures/refunds with settlement files; drift pauses the sale and triggers idempotent repair. Fault tests (retry, crash, failover, expiry race, Redis loss) plus the CHECK constraints and unique indexes provide evidence; every ledger correction is a compensating entry.

**Why is seat-map ticket booking different from a SKU flash sale?** Seat identity makes the unit location-specific: holds may cover multiple adjacent seats atomically, best-available selection, release, transfer and resale all operate on seat rows, not one scalar counter. That requires a separate inventory model with seat-level constraints, different queries and conflict semantics; forcing it into SKU tokens would silently break the design. This note claims SKU-level flash-sale inventory only.

**Walk through refunds, chargebacks and 3-DS/SCA.** 3-DS/SCA is a provider-hosted challenge while the order stays PAYMENT_PENDING within a bounded deadline. Refunds and chargebacks move CONFIRMED → REFUNDED, post compensating ledger entries and call the provider with a refund idempotency key; restock happens only if the return policy allows it and only once. Chargebacks arrive as deduplicated webhook events and can be reconciled against settlement files; a late capture after EXPIRED is refunded automatically.

**How large is the PCI and fraud scope?** If the organization accepts card payments, PCI DSS applies; tokenization/hosted fields keep PAN and CVV out of platform stores, so the platform holds provider tokens and references and the scope is documented and assessed by the organization. Fraud controls combine edge bot mitigation, identity/verification, per-card/per-address limits, velocity and anomaly review; audit records make admin and refund actions traceable. No certification is asserted unless the organization has completed its own assessment.

**What changes at 10x/100x and across regions?** At 10x, partition by `sale_id`, shard tokens, expand Kafka partitions, add payment-provider capacity and control observability cardinality; at 100x, use sale cells, pinned home regions, CQRS/search-backed catalog and partitioned ledger/reporting stores. Multi-region keeps one writer home per sale plus an active-passive DR with fencing and verification; active-active inventory writes would require consensus and are not worth the latency. 100k+ QPS still mostly rejects at the edge.

**A payment times out and the user retries. What is the exact flow?** The first payment committed PAYMENT_PENDING with a unique idempotency key and a deterministic provider idempotency key before the call. The retry reuses the same payment and provider key; it does not create a second capture. The provider result arrives by webhook or active query, is deduped by provider event ID, and transitions the order with CAS exactly once; unknown outcomes are reconciled with the provider/settlement files. Idempotency guarantees an effect-once outcome, not exactly-once delivery.
