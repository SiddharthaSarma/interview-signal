# Real-World Design: Ride-Sharing Service (Uber / Lyft)

## 1. Problem Statement, Actors & Scope

Design a location-based, real-time ride-hailing system like **Uber** or **Lyft**. The platform coordinates a large fleet of moving drivers and riders, ingests continuous driver location, matches a rider to one nearby available driver, computes ETA and dynamic pricing, and tracks each trip through a payment authorization and receipt. The hard parts are not the ride-request QPS (modest) but the 2,500:1 asymmetry between telemetry and dispatch, correctness of driver assignment, and graceful behavior when phones lose connectivity.

This note owns the dispatch and location core. Payment settlement, payouts, and the ledger live in a separate payment service/bounded context; this design integrates with it through idempotent authorization and capture calls, not by reimplementing a ledger.

### Actors and stakeholders

- **Riders**: request, track, cancel, pay, view receipts and history; control location and account data.
- **Drivers**: go online/offline, stream location, receive/accept/decline offers, arrive, start/complete trips; see trip details and earnings references.
- **Platform operations/support**: monitor city supply/demand, investigate incidents and fraud, apply support cancellations/refunds with audit.
- **Payment provider (PSP) and payment service**: tokenize cards/wallets, authorize holds, capture, void/refund, and settle ledger/payouts.
- **Mapping/traffic provider**: road graph and traffic data used for ETA.
- **City/regulatory stakeholders**: data residency, retention, geofencing, and transport rules; compliance is an organizational requirement, not assumed universally.

### Core use cases

- A driver goes online and streams location every 4 seconds; a rider sees available cars and an ETA.
- A rider requests a fare estimate and then a ride; the system authorizes payment and dispatches exactly one eligible driver.
- Driver accepts/declines; both parties observe the trip lifecycle: Requested, Dispatched, Accepted, Arrived, InTransit, Completed, Cancelled.
- A rider or driver cancels; a fee may apply; payment hold/void/capture and receipt follow.
- Rider/driver views trip history and events; location history is retained, exposed, and deleted under policy.
- Support/fraud inspects a trip timeline, location evidence, and dispatch outcome; operators reconcile after a failure.

### In scope

- Driver location ingestion, current-position index, nearby driver discovery, matching, and authoritative trip state.
- Strong dispatch correctness, idempotent dispatch/accept, and trip lifecycle transitions.
- ETA, surge pricing, fare quotes, payment authorization/capture integration, receipts and notifications.
- Trip events/history, location history with retention/deletion, and fraud telemetry.
- Multi-AZ and single-region failover for dispatch; client offline queue and last-known state.

### Out of scope

- **Continuous matching during a city-wide cellular outage.** Backend redundancy cannot restore a client's cellular connectivity; clients degrade to offline mode and reconnect when connectivity returns.
- **Full payment ledger, settlement, payouts, tax, chargebacks, and PCI-DSS certification scope.** Delegated to the payment service/PSP; this design only owns authorization/capture workflow and payment references.
- Driver onboarding, background checks, vehicle inspections, insurance, and regulatory licensing (assumed verified before a driver is eligible).
- Ratings/reviews, emergency-call dispatch (911), in-app safety response operations, and lost-item disputes.
- Cross-region active-active dispatch writes; every metro has a home region and uses cross-region replication only for disaster recovery.
- Pooled/multi-stop matching and driver bidding/auctions.

### Assumptions and constraints

- **Assumption**: 10M rider daily active users (DAU), 30M monthly active users (MAU), 1M completed trips/day, and a peak of 1M concurrently online drivers; every online driver sends location every 4 seconds.
- **Assumption**: each metro/city is homed to one cloud region; regional failover is to a warm standby in another region; AZ and region RTO/RPO targets are in section 3.
- **Assumption**: mobile clients can persist a small last-known-state cache and an offline command queue, and can retry with exponential backoff. A city-wide connectivity loss is explicitly **out of scope** for continuous matching, not a backend availability target.
- **Assumption**: the PSP tokenizes card data, handles 3-D Secure/SCA where required, and owns storage of sensitive authentication data; card numbers never enter ride services.
- **Assumption**: the road graph/traffic feed is licensed and refreshes every 1-5 minutes; ETA is guidance, not a contractual promise.
- **Assumption**: retention is jurisdiction-dependent. This note assumes raw GPS history is retained 30 days by default, aggregated telemetry up to 13 months, and financial/trip records 7 years after archival; legal/regulatory teams may override per market.
- **Constraint**: dispatch correctness for a trip must survive AZ failure and a single-region failover; the design must not rely on an ephemeral lock for that guarantee.

## 2. Functional Requirements

- **P0 FR1 — Find and assign exactly one driver.** A rider requests a ride for a pickup/destination; the system offers it to eligible nearby drivers and confirms at most one driver for the trip and at most one active trip per driver. Acceptance: concurrent requests for the same driver produce exactly one Accepted trip; the rider sees driver identity, vehicle, and ETA.
- **P0 FR2 — Track the trip lifecycle.** Riders and drivers can perform allowed actions (accept/decline, arrive, start, complete, cancel); every accepted action is reflected to both parties and persisted. Illegal transitions are rejected with a mapped API error. Acceptance: a state machine test over all transitions shows no lost or duplicate terminal state.
- **P0 FR3 — Live location, nearby cars, and ETA.** Driver location updates are accepted at 4-second cadence (with retries/out-of-order handling); riders see nearby available cars and live trip progress within the freshness SLO. ETA uses road-network routing and current traffic, not straight-line distance.
- **P0 FR4 — Upfront fare, payment authorization, and receipt.** Before requesting, a rider sees an itemized estimate (base, distance/time, surge, currency) with a quote valid for 60 seconds. Before a driver is offered the ride, the payment method is authorized for the estimate; after completion the final amount is captured; cancellation fee/void follows policy; a receipt is viewable. Payment settlement/ledger is delegated to the payment service.
- **P0 FR5 — Cancellation and notifications.** A rider can cancel before pickup; a driver or support can cancel under policy; both parties receive timely notifications for dispatch, acceptance, arrival, completion, cancellation, and receipt readiness. Failed notification delivery is retried.
- **P1 FR6 — Driver availability and eligibility.** Drivers go online/offline; only eligible drivers with fresh location and an available vehicle are offered trips. Going offline stops new offers. A driver with stale location or a suspended account is never assigned.
- **P1 FR7 — Trip history, location privacy, and deletion.** Riders/drivers can view trip history, receipts, and their location history; location is used only for dispatch, safety, and fraud, subject to retention and access controls; account deletion removes or de-identifies data within policy. Access to precise history is audited.
- **P2 FR8 — Support and fraud operations.** Authorized support/fraud staff can view a trip event timeline and issue a support cancellation; fraud staff can flag/block a driver; all such actions are audited. Acceptance: break-glass access requires a reason and produces an immutable audit record.

## 3. Non-Functional Requirements

Targets below are service-level objectives measured at the API/event boundary. Inputs marked "assumption" are planning assumptions; "target" values are commitments with alerting and error budgets; guarantees name their mechanism.

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability — dispatch | Non-5xx rate for authenticated dispatch APIs and state transitions, per city-month | 99.99% target (~4.3 min/month), excluding client connectivity and PSP outages | A trip cannot be safely reassigned if dispatch is unreliable; availability is bounded so we can fail closed rather than double-book. |
| Availability — dependency degradation | Successful fare authorization + matched ride | 99.9% target; if PSP is down, no new paid dispatch in that market | Payment authorization is a hard prerequisite; failing open would create uncollectible trips. |
| Latency — fare estimate/quotes | Quote response p50 / p99 | p50 ≤ 150 ms; p99 ≤ 500 ms | Estimate must feel instant while still using routing and surge. |
| Latency — request to first driver offer | API acknowledgement / dispatch decision / first offer | ack p99 ≤ 300 ms; match+claim decision p99 ≤ 800 ms; request-to-offer p99 ≤ 2 s including PSP authorization | Matching is DB/Redis-bound; PSP authorization dominates the tail and is budgeted separately. |
| Latency — accept/decline/cancel/status | Write p99; status read p99 | Write p99 ≤ 500 ms; read p99 ≤ 300 ms | Couples the two parties' state quickly and keeps cancellations responsive. |
| Throughput | GPS events/in-second; ride requests/in-second | 250k/s sustained and 500k/s burst GPS; 100/s peak ride requests | Derived in section 4; the write asymmetry drives architecture. |
| Scalability | Headroom for growth | 10× via city/cell partitioning; 100× via regional/metro sharding without changing trip semantics | One metric-driven trip primary is small; geospatial and telemetry partitions are the scaling axis. |
| Durability | Committed trip/dispatch state | RPO 0 within region on AZ failure (synchronous standby); regional RPO ≤ 1 min target; GPS history is best-effort with ≤ 1 min replay window | Trip states and accepted assignments must not vanish; telemetry is replaceable by the next 4-second sample. |
| Consistency / freshness | Trip/driver claim; location/ETA/surge | Linearizable per trip and driver claim; location visible p99 ≤ 2 s; ETA p99 ≤ 2 s; surge snapshot ≤ 15 s stale; quote price pinned for 60 s | Dispatch is correctness-critical; location, ETA, and surge are read models that tolerate bounded staleness. |
| Disaster recovery | RTO / RPO for AZ and single-region failure | AZ: RTO ≤ 60 s, RPO 0. Region: RTO ≤ 15 min, RPO ≤ 1 min for committed trip state (target) | Metro isolation keeps blast radius local; failover pauses new dispatch to preserve correctness. |
| Security & privacy | Encryption, auth, fraud controls, retention | TLS 1.2+ in transit and mTLS internally; AES-256 at rest; no PAN in ride DB; raw GPS 30 days; deletion within 30 days unless legal hold | Location and payment data are sensitive; minimizing scope reduces breach impact and compliance cost. |
| Observability | Trace/SLI coverage, alert responsiveness | 100% of dispatch/trip writes have a correlation ID and trip ID; SLIs per city; page on 2% error-budget burn in 1 h | Fast detection of stale drivers, geo-index loss, or duplicate-assignment conditions. |
| Cost efficiency | Ride-platform infra per completed trip | Telemetry ingestion + history storage target ≤ USD 0.05/trip; total non-PSP ride infra ≤ USD 0.20/trip (assumption at current cloud rates) | Location stream and history dominate data cost; retention and aggregation are the main levers. |
| Offline client behavior | Last-known state, queued commands, reconnect resync | Client shows local last-known trip state immediately; queued idempotent commands expire after 60 s; reconnect backoff with jitter and status/events resync; no duplicate effects | Mobile connectivity drops are routine and cannot be solved by backend replicas; queued/expired commands must not invent state. |
| Backward compatibility | Client/event schema support | Additive API and event changes; at least 6 months deprecation; unknown enum values ignored safely | Mobile clients update slowly and events cross service boundaries. |

## 4. Capacity Estimation

### Assumptions

- **Assumption A1**: 10M rider DAU, 30M MAU, 1M completed trips/day (0.1 trip per DAU/day), and 1M ride requests/day (cancels/retries folded into request headroom).
- **Assumption A2**: 1M concurrently online drivers at peak; a 4-second update interval; peak bursts can double instantaneous rate. 250k/s is the peak-hour steady input, 500k/s is the burst ceiling.
- **Assumption A3**: GPS application payload is 36 B (`driver_id` 8 B + `latitude` 8 B + `longitude` 8 B + `status` 4 B + `timestamp` 8 B). TCP/TLS/framing adds overhead; capacity planning uses **64 B on the wire** for 250k/s. The 9 MB/s figure is application payload, not wire bytes.
- **Assumption A4**: 10 KB per completed trip including its event history; peak concurrent trips ~20k; clients refresh status every 5 s or receive push; read:write ratio quoted below.
- **Assumption A5**: history retention: 30 days raw GPS, aggregates up to 13 months, trip/receipt records 7 years after archive (organizational assumption).
- **Assumption A6 (growth)**: year 1 = 2× trips, 1.5× online drivers; year 5 = 10× trips, 4× online drivers.

### GPS ingestion (derived)

- **Derived** GPS rate: $\frac{1{,}000{,}000}{4} = 250{,}000$ events/s, with a 500,000/s burst.

- **Derived** wire ingress at 250k/s: $250{,}000 \times 64\text{ B} = 16\text{ MB/s} \approx 128\text{ Mbps}$. At 500k/s: ~32 MB/s (~256 Mbps). The 36 B calculation gives $9\text{ MB/s} \approx 72\text{ Mbps}$ ($36\text{B}$ only); planning with 36 B undercounts protocol and framing overhead.
- **Derived** daily events: $250{,}000 \times 86{,}400 = 21.6\text{ billion}$/day. Application payload: $21.6 \times 10^9 \times 36\text{ B} = 777.6\text{ GB/day} \approx 0.78\text{ TB/day}$.
- **Derived** history footprint: assume on-disk encoding, indexes, replication, and compression multiply application bytes by ~4×, so ~3.1 TB/day and ~93 TB for 30 days. At 1 year (1.5× drivers) ~140 TB/30 days; at 5 years (4× drivers) ~374 TB/30 days. Keeping a full year of 5-year-scale raw points would be ~4.5 PB before lifecycle tiering—hence the 30-day raw retention rule.
- **Derived** Kafka replay topic: at least 24 h retention, ~0.78 TB/day raw payload plus replication/compression overhead; this is a temporary buffer for rebuilds and backfill, not a history store.
- **Architectural implication**: a relational primary cannot take 250k–500k location writes/s with a 2D index. Telemetry must be decoupled from dispatch into a partitioned stream and an ephemeral index; durable history is a separate TTL-managed store.

### Ride dispatch and reads (derived)

- **Derived** average ride-request rate: $1{,}000{,}000 / 86{,}400 \approx 11.6\text{ requests/s}$; planning peak **100 requests/s** (an ~8.6× peak assumption, justified by commute peaks and bursts).
- **Derived** asymmetry: $250{,}000 / 100 = 2{,}500$ location events per peak dispatch write.
- **Assumption/derived** status reads: 20k concurrent trips × 2 clients × 1 read/5 s ≈ 8k reads/s at peak; ~80:1 reads per dispatch write. Push notifications reduce this; the read path is cache/replica-friendly but trip state must still be read from the authoritative path when a state transition is involved.
- **Derived** trip storage: $1{,}000{,}000 \times 10\text{ KB} = 10\text{ GB/day} \approx 3.65\text{ TB/year}$; at 7-year retention before archival, ~25 TB current-scale, ~255 TB at 5-year scale. Archive completed trips after 13 months to object storage; keep active/current-month partitions hot.
- **Derived** quote storage: ~1M quotes/day × ~1 KB × 30 days ≈ 30 GB; small relative to telemetry and trips, keep for dispute/audit.
- **Architectural implication**: dispatch compute is modest (100/s, a few ETA calls each); the expensive work is candidate lookup, route ETA, and telemetry ingestion. Strong consistency can be scoped per trip in a home region without bottlenecking global traffic.

### 1-year and 5-year growth

- **1 year**: 2M trips/day (average ~23/s, peak ~200/s); 375k GPS/s steady (750k/s burst); ~1.17 TB/day application payload; ~140 TB 30-day history disk. One region can still own a metro; Kafka partitions and Redis shards need pre-provisioning headroom.
- **5 years**: 10M trips/day (average ~116/s, peak ~1,000/s); 1M GPS/s steady and 2M/s burst; ~3.1 TB/day application payload (~5.5 TB/day on the wire); ~374 TB 30-day history disk. Dispatch still fits city-sharded relational primaries; history is the cost/privacy driver. Section 14 covers 10×/100× topology changes.

## 5. API Design

All public endpoints are `/v1`, JSON over TLS, with OIDC access tokens (short-lived JWT + rotating refresh token). Mobile clients call HTTPS; the primary location channel is an authenticated gRPC/WebSocket stream, with the REST endpoint below as a test/fallback path. Internal service calls use mTLS and workload identity. Authorization checks the actor against the trip (`rider_id` or assigned `driver_id`), not just token validity.

| Method & path | Auth | Purpose |
|---|---|---|
| `POST /v1/fare-estimates` | Rider | Price/ETA quote for pickup and destination; returns `quote_id` valid 60 s and pricing snapshot version. |
| `POST /v1/rides` | Rider | Request a ride with a quote and payment method token. Requires `Idempotency-Key`. Returns 202 with `ride_id` and Requested state. |
| `GET /v1/rides/{ride_id}` | Rider or assigned Driver | Current state, driver/vehicle/pickup ETA, payment status, allowed next actions. |
| `POST /v1/rides/{ride_id}/cancel` | Rider, assigned Driver, or Support | Cancel under policy; returns resulting state and fee/refund status. Requires `Idempotency-Key`. |
| `GET /v1/rides/{ride_id}/events?cursor=&limit=` | Trip participant | Cursor-paginated append-only trip event timeline. |
| `GET /v1/rides/{ride_id}/receipt` | Rider (driver sees earning reference) | Receipt/fare breakdown; 409/202 while capture is still pending. |
| `POST /v1/driver/offers/{offer_id}/accept` | Driver | Accept a live offer; requires `Idempotency-Key`. Returns 409 `OFFER_EXPIRED` if lease expired. |
| `POST /v1/driver/offers/{offer_id}/decline` | Driver | Decline an offer; idempotent, triggers requeue. |
| `POST /v1/drivers/{driver_id}/location` | Driver | Location batch (fallback to stream). Driver identity/device binding checked; sequence numbers required. |
| `PUT /v1/drivers/{driver_id}/availability` | Driver | Go online/offline; updates eligibility; no active trip is silently released. |

**Auth and authorization.** AuthN: OAuth 2.0/OIDC authorization code + PKCE for mobile; `Authorization: Bearer`; driver sessions bind to an attested device (Play Integrity/App Attest). AuthZ: token subject must be the rider, the assigned driver, or a scoped support role; offer endpoints require that the offer belongs to the authenticated driver; location writes require ownership of the driver ID and a current device assertion. Rate limits: per-token buckets at the gateway (for example 5 ride requests/min/rider, 60 location updates/min/driver, 10 status reads/s), WAF/edge abuse controls, and `429` with `Retry-After`.

**Request ride example.**

```http
POST /v1/rides HTTP/1.1
Authorization: Bearer <rider-access-token>
Idempotency-Key: 8f6a0f3c-2c91-4c1e-a1f0-9b6f2a3c7d11
Content-Type: application/json

{
  "quote_id": "q_01J8Z6Y4Q9",
  "pickup": {"lat": 40.7580, "lng": -73.9855},
  "destination": {"lat": 40.7484, "lng": -73.9857},
  "payment_method_id": "pm_psp_token_9f2"
}
```

```json
HTTP/1.1 202 Accepted
{
  "ride_id": "r_01J8Z6YBQ2",
  "state": "Requested",
  "quote_id": "q_01J8Z6Y4Q9",
  "fare_estimate": {"currency": "USD", "total_minor": 1850, "surge_multiplier": 1.2},
  "payment": {"authorization_state": "pending"},
  "events": "/v1/rides/r_01J8Z6YBQ2/events"
}
```

**Accept example.** A success returns `200 {"ride_id":"r_01J8Z6YBQ2","state":"Accepted"}`; an expired/requeued offer returns `409 {"error":{"code":"OFFER_EXPIRED","retryable":false}}`.

```http
POST /v1/driver/offers/of_01J8Z7C4M1/accept
Authorization: Bearer <driver-access-token>
Idempotency-Key: 4b7e1d5c-0b2f-4e9a-8e2a-7f1c9d3b5a11
```

**Trip events with cursor pagination.** Events are ordered by per-trip sequence `seq` ascending. The cursor is opaque: it encodes `(ride_id, last_seq)` and is validated against the authenticated trip. A page returns `events[]` and `next_cursor`, for example `{"events":[{"seq":7,"type":"Accepted","actor":"driver"}],"next_cursor":"eyJ..."}`; clients continue while `next_cursor` is present. No offsets, no page-number drift. `GET /v1/rides/{ride_id}/events` must read the authoritative timeline; replicas may be used only for non-critical display with a staleness banner. A cursor beyond the latest event returns an empty page until new events arrive.

**Idempotency.** Unsafe POSTs require `Idempotency-Key`. The trip store records `(principal_scope, endpoint, key)`, request hash, response code/body, and expiry (24 h). Same key + same payload replays the stored result; same key + different payload returns `409 IDEMPOTENCY_CONFLICT`. Internally, dispatch loops are idempotent on `ride_id`, each offer/attempt is idempotent on `offer_id`, and accept/decline are idempotent natural state-machine operations. Payment calls use a payment-service idempotency key derived from `ride_id` plus action (`authorize`, `capture`, `void`, `cancel-fee`), so retries cannot double-charge.

**Errors and mapping to failure modes.** All errors use the envelope `{"error":{"code","message","request_id","retryable","current_state"}}`; the table maps codes to client action.

| HTTP | Error code | Meaning | Client action |
|---|---|---|---|
| 400 | `INVALID_ARGUMENT` | Bad location/quote/state input | Fix request; do not retry unchanged. |
| 401 | `UNAUTHENTICATED` | Missing/expired token | Refresh token and retry. |
| 403 | `FORBIDDEN` | Not a trip participant or role lacks scope | Do not retry. |
| 404 | `NOT_FOUND` | Unknown ride/offer | Refresh state. |
| 409 | `TRIP_STATE_CONFLICT` / `OFFER_EXPIRED` / `DRIVER_ALREADY_ASSIGNED` / `IDEMPOTENCY_CONFLICT` | Lost a race or invalid transition | Fetch current state; retry only if the state allows. |
| 422 | `QUOTE_EXPIRED` | Fare quote older than 60 s | Request a new estimate. |
| 429 | `RATE_LIMITED` | Gateway/token bucket exceeded | Back off with jitter; `Retry-After`. |
| 503 | `DISPATCH_DEGRADED` / `DISPATCH_UNAVAILABLE` | Geo index/DB/PSP unavailable or match backlog shed | Keep Requested state, retry idempotently; show last-known state. |
| 504 | `UPSTREAM_TIMEOUT` | PSP/routing exceeded deadline | Query trip state before retrying; use an idempotency key. |

**Versioning.** Only additive fields/enum values within `/v1`; clients ignore unknown states and refresh. Breaking changes use `/v2` with at least 6 months overlap. Event payloads use a schema registry with backward-compatible evolution and a `schema_version`.

## 6. Data Model

PostgreSQL is authoritative for trip state, driver assignment, offers, eligibility, quotes, and idempotency; Redis is a rebuildable derived location index; Kafka is a temporary stream; Cassandra/ClickHouse/S3 hold telemetry history. Every entity's consistency model is explicit below.

| Entity | Store | Key / partition | Consistency | Retention / lifecycle |
|---|---|---|---|---|
| `trips` | PostgreSQL (home region) | PK `ride_id` UUIDv7; indexes `(city_id, state, created_at)`, `(rider_id, created_at)`, `(driver_id, created_at)`; completed rows archived monthly | Strong (linearizable via primary) | Hot 13 months, then archive to object storage; financial records 7 years. |
| `driver_active_assignments` | PostgreSQL, unpartitioned in the trip primary | PK `driver_id`, UNIQUE `ride_id`; row exists only while trip is Dispatched/Accepted/Arrived/InTransit | Strong (same transaction as `trips`) | Deleted on terminal state; no history (trip/events retain it). |
| `trip_offers` | PostgreSQL | PK `offer_id`; UNIQUE `(ride_id, lease_version)`; index `(expires_at)` for the reaper | Strong | 90 days for dispute/audit. |
| `trip_events` (also outbox) | PostgreSQL | Per-trip `seq`; index `(ride_id, seq)`; `published_at` marks outbox delivery; archived monthly | Strong with trip transition (same DB transaction); downstream delivery at-least-once | 13 months hot; archive; never contains raw GPS stream beyond trip summary. |
| `idempotency_keys` | PostgreSQL | PK `(principal_scope, endpoint, key)`; `request_hash`, `response_code`, `response_json`, `expires_at` | Strong | 24 h (accepted/action idempotency may use longer retention where required). |
| `pricing_quotes` | PostgreSQL (pricing store) | PK `quote_id`; indexes `(rider_id, created_at)`, `(expires_at)` | Strong for quote validity; inputs (surge snapshot) eventual | 30 days for audit/dispute. |
| `driver_status` | PostgreSQL | PK `driver_id`; index `(city_id, state)`; `state` in ONLINE/OFFLINE/ON_TRIP/SUSPENDED | Strong for eligibility; updated around trip transitions | Active + 1 year inactive history. |
| `driver_current` | Redis GEO + companion status hash/string | GEO key per `city_id` (or S2 cell for hot cities); per-driver `driver:status:{id}` EX 10, last-seen ZSET; member `driver_id` | Eventual (≤ 2 s p99), per-driver last-write-wins by sequence/time | Ephemeral; no history; rebuild from location stream. |
| `locations_history` | Cassandra/ClickHouse + S3 aggregates | Cassandra `PRIMARY KEY ((driver_id, day_bucket), recorded_at, seq)`; ClickHouse aggregate partitions by `(city_id, date)`; S3 Parquet daily aggregates | Eventual, at-least-once, idempotent upsert on `(driver_id, recorded_at, seq)` | Raw 30 days TTL; aggregates 13 months; no indefinite raw points. |
| `surge_snapshots` | ClickHouse/time-series + in-memory latest | Key `(cell_id, window_end)`; policy version | Eventual policy view; latest snapshot read by pricing | 90 days for audit. |

**Core trip/dispatch schema.**

```sql
-- Authoritative state. Completed rows are archived monthly; active uniqueness uses the small table below.
CREATE TABLE trips (
  ride_id          uuid PRIMARY KEY,
  rider_id         bigint NOT NULL,
  driver_id        bigint,
  city_id          text NOT NULL,
  state            text NOT NULL CHECK (state IN ('Requested','Dispatched','Accepted','Arrived','InTransit','Completed','Cancelled')),
  lease_version    bigint NOT NULL DEFAULT 0,
  current_offer_id uuid,
  quote_id         uuid NOT NULL,
  fare_total_minor bigint,
  currency         char(3),
  payment_ref      text,
  pickup_lat       double precision NOT NULL,
  pickup_lng       double precision NOT NULL,
  dest_lat         double precision NOT NULL,
  dest_lng         double precision NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  accepted_at      timestamptz,
  completed_at     timestamptz,
  cancelled_at     timestamptz
);
CREATE INDEX trips_city_state_idx ON trips (city_id, state, created_at);
CREATE INDEX trips_active_driver_idx ON trips (driver_id, created_at) WHERE driver_id IS NOT NULL;

-- Cross-partition uniqueness guard: at most one active trip per driver, in the same transaction as the trip update.
CREATE TABLE driver_active_assignments (
  driver_id        bigint PRIMARY KEY,
  ride_id          uuid NOT NULL UNIQUE,
  state            text NOT NULL,
  lease_version    bigint NOT NULL,
  offer_expires_at timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
-- Equivalent when trips is not partitioned:
-- CREATE UNIQUE INDEX one_active_trip_per_driver ON trips (driver_id)
--   WHERE state IN ('Dispatched','Accepted','Arrived','InTransit');

CREATE TABLE trip_offers (
  offer_id         uuid PRIMARY KEY,
  ride_id          uuid NOT NULL,
  driver_id        bigint NOT NULL,
  lease_version    bigint NOT NULL,
  expires_at       timestamptz NOT NULL,
  status           text NOT NULL,
  UNIQUE (ride_id, lease_version)
);
```

**Partitioning, replication, and consistency.**

- **Sharding**: PostgreSQL trip shards are per metro/region and can be split by `city_id`; hot metros can be sub-sharded into S2/geohash zones. The active assignment is always owned by the driver's home shard, keeping the uniqueness guard local. Redis GEO keys are per city/cell; Kafka location partitions are keyed by `city_id` (and a driver/cell hash for hot cities); Cassandra partitions by `(driver_id, day_bucket)`, not by city, so a single driver's history is bounded and cheap.
- **Replication**: PostgreSQL primary + synchronous standby in another AZ (RPO 0 within region), async cross-region replica for DR; Redis primary + replica per shard (ephemeral, failover can lose un-replicated positions, which TTL/stream handles); Kafka location topic RF 3 with `min.insync.replicas` 2 for trip events and `acks=1` acceptable for location samples (next sample in 4 s); Cassandra RF 3 with LOCAL_QUORUM for history writes.
- **Read/write routing**: all state-changing dispatch and trip reads go to the primary; read replicas serve non-critical status/history with a staleness indicator. Client polling during a trip is served from the primary or from a replica only when the client accepts bounded staleness; accept/cancel/completion always uses conditional primary writes.
- **Lifecycle**: raw GPS TTL 30 days in the history store; trip event rows archived to object storage after 13 months, with a 7-year financial record retained separately; offers/quote rows pruned on their retention; idempotency keys expire after 24 h; `driver_current` has no long-term data. Deletion for a driver is implemented by TTL plus per-driver encryption-key crypto-shredding so encrypted historical points become unreadable immediately; backups are subject to the backup retention policy (assumption: ≤ 30 days).
- **Schema evolution**: additive nullable columns; expand-migrate-contract; add enums in a compatible order and make clients tolerant of unknown states; build indexes `CONCURRENTLY`; backfill in throttled batches with a progress checkpoint; event schemas versioned in a registry; during a history-store migration, dual-write and shadow-read before cutover; city splits use dual-write + reconciliation and a frozen maintenance window for the active assignment.

## 7. High-Level Architecture

```mermaid
flowchart TD
    RiderApp["Rider App"] -->|"sync HTTPS"| Gateway["API Gateway (TLS, authN, rate limits, WAF)"]
    DriverApp["Driver App"] -->|"sync HTTPS: offers, accept, cancel, status"| Gateway
    DriverApp -->|"stream location every 4s (gRPC/WebSocket)"| LocationGateway["Location Ingestion Gateway"]
    Gateway -->|"sync: quote, request, state, cancel"| TripService["Trip & Dispatch Service"]
    Gateway -->|"sync: fare estimate"| Pricing["Pricing & Quote Service"]
    Gateway -->|"sync: auth result interface"| Payment["Payment Orchestration Service"]
    LocationGateway -->|"async publish (acks=1)"| LocationStream["Location Stream (Kafka, city/cell partitions)"]
    LocationStream -->|"async consume"| LocationWorkers["Location Worker Fleet"]
    LocationWorkers -->|"GEOADD + status TTL"| Geo[("Redis GEO (current driver positions)")]
    LocationWorkers -->|"batched append, idempotent"| History[("Location History (Cassandra/ClickHouse)")]
    LocationWorkers -->|"supply/demand windows"| Surge["Surge Engine (streaming windows)"]
    TripService -->|"sync candidate query"| Geo
    TripService <-->|"sync ACID: trips, claims, offers, events"| TripDB[("TripDB (PostgreSQL, authoritative)")]
    TripService -->|"sync ETA"| Routing["Routing & ETA Service (road graph)"]
    TripService -->|"sync quote + pricing version"| Pricing
    Pricing -->|"sync ETA"| Routing
    Pricing -->|"persist quote, read latest snapshot"| QuoteDB[("Pricing DB (quotes, surge snapshots)")]
    Pricing -->|"latest snapshot"| Surge
    TripService -->|"sync auth before offer"| Payment
    Payment -->|"idempotent HTTPS"| PSP["Payment Provider / PSP"]
    Payment -->|"own authorizations, capture, refunds"| PaymentDB[("Payment Service DB (no PAN)")]
    TripService -->|"transactional outbox"| EventBus["Trip Events Stream (Kafka)"]
    EventBus -->|"async at-least-once"| Notify["Notification Service"]
    EventBus -->|"async capture/receipt trigger"| Payment
    EventBus -->|"async analytics"| History
    EventBus -->|"async reconciliation"| Recon["Reconciliation Worker"]
    Notify -->|"async push"| RiderApp
    Notify -->|"async push"| DriverApp
```

**Component responsibilities.**

- **API Gateway**: terminates TLS, validates OIDC tokens, applies rate limits/WAF, assigns request/correlation IDs, routes to services. Stateless and horizontally scaled.
- **Location Ingestion Gateway**: holds persistent driver streams, authenticates device/token binding, assigns server receive timestamps, validates sequence/format, applies backpressure/coalescing, publishes to the location stream.
- **Location Worker Fleet**: consumes partitions, rejects stale/out-of-order samples, updates Redis GEO and the per-driver TTL state, writes history in batches, emits supply/demand window events for surge. Stateless consumers.
- **Redis GEO**: current-position read index for matching and driver display; derived, sharded by city/cell, rebuilt from the stream, never the source of truth for assignment.
- **Trip & Dispatch Service**: owns matching policy and the happy/failure dispatch loop, creates trips, claims drivers, appends state transitions/events in PostgreSQL, writes outbox events.
- **TripDB (PostgreSQL)**: authoritative trip/dispatch state, active-assignment uniqueness, offers, events/outbox, idempotency. A PWM/Patroni-style failover manager promotes a synchronous standby.
- **Routing & ETA Service**: in-memory road graph (intersections = nodes, segments = edges with live traffic weights); Contraction Hierarchies/A*; returns ETA/polyline; owns no trip state.
- **Pricing & Quote Service / Surge Engine**: tariff policy, versioned surge snapshots, fare quotes with 60-second validity; streaming windows compute demand/supply; eventual policy read model.
- **Payment Orchestration Service**: calls the PSP for authorization (synchronously before first offer), capture/void/refund (async via outbox), owns payment references, idempotency, and the payment ledger/settlement—out of scope here. Never stores PAN.
- **Trip Events Stream / Notification Service**: at-least-once fan-out of trip events to push/WebSocket subscribers, payment, analytics, and reconciliation; consumers deduplicate by event ID.
- **History store / Reconciliation**: append-only telemetry and trip evidence; periodic jobs compare checksums/invariants and repair idempotently.

**Synchronous vs asynchronous hops.**

- **Synchronous**: client quote/request/status/accept/cancel; gateway auth; TripDB reads/writes and conditional state transitions; Redis candidate queries; routing ETA; fare-estimate quote persistence; PSP authorization before the first driver offer; outbox row written in the same DB transaction as the trip transition.
- **Asynchronous**: location ingestion after the gateway acknowledges the stream, Redis GEO updates, history writes, surge window computation, notifications/push, receipt readiness, payment capture, analytics, and reconciliation.
- A client can receive an accepted `POST /v1/rides` before a driver is offered; the API returns Requested and the dispatch loop continues asynchronously. The driver offer is sent only after authorization succeeds (or after an internal wallet policy approves).

**Happy path (numbered).**

1. Rider requests `POST /v1/fare-estimates`; Pricing reads road ETA, tariff policy, and the latest surge snapshot; persists a quote (60 s validity) and returns price/ETA.
2. Rider calls `POST /v1/rides` with `quote_id` and idempotency key. TripService creates `trips` in Requested and triggers payment authorization with `ride_id` as the idempotency key.
3. Once payment is authorized, the dispatch loop queries Redis GEO over the pickup radius, filters by `driver_status` and fresh TTL, ranks candidates by road ETA, and chooses the top eligible driver.
4. TripService claims the driver in a TripDB transaction (`driver_active_assignments` + conditional Requested→Dispatched), increments `lease_version`, inserts `trip_offers`, appends `trip_events`, and writes the outbox row. It may write an advisory Redis lease token if desired.
5. Notification Service pushes the offer to the driver. The driver app calls accept; the accept handler transitions Dispatched→Accepted in the same transaction only if the offer is unexpired and the lease/driver matches. Rider gets push.
6. Driver location updates continue asynchronously; the rider sees live arrival ETA. Driver marks Arrived, then InTransit, then Completed; each transition is a guarded DB write plus event/outbox.
7. On Completed, the outbox triggers final fare calculation/capture in Payment; notification/receipt is sent; the active assignment is deleted; Redis location/TTL for the driver returns to AVAILABLE.
8. Trip history and events remain queryable by participants; location history is written asynchronously with TTL.

**Slow/failure path.** If the chosen driver declines or the offer timer expires, the reaper or decline handler atomically returns Dispatched→Requested, deletes the active assignment, requeues, and excludes that driver for this trip. If Redis GEO is unavailable, new matching pauses for the affected city while active trips continue; if payment auth times out, the trip remains Requested with payment pending and retries idempotently, then cancels per policy. None of these paths can produce two Accepted trips for one driver because the authoritative claim is in TripDB.

**Storage/caching choices.**

| Need | Choice | Why |
|---|---|---|
| Authoritative trip/dispatch state | PostgreSQL with synchronous cross-AZ standby | ACID transactions, row locks, unique constraints, and audit in one place; dispatch write QPS is small. |
| Current driver positions | Redis GEO + companion TTL keys | Sub-millisecond radius queries at 250k+ updates/s; derived and rebuildable. |
| Location stream buffer | Kafka, partitioned by city/cell | Absorbs bursts, decouples gateways from history/index, enables replay/rebuild. |
| GPS history | Cassandra/ClickHouse + S3 aggregates | Very high write volume, TTL per row/day, columnar analytics for aggregates. |
| Trip events/outbox | Same PostgreSQL transaction as state change | Avoids dual-write loss; events are delivered at-least-once by a polling/publishing worker. |
| Read-mostly pricing policy, road graph | In-process memory with versioned reload/cache-aside | Low latency for per-request ETA/quote; see [Caching](hld-caching.md). |
| No cache for active assignment | Always read/write authoritative primary | Stale assignment data would break correctness; bounded consistency is not acceptable here (see [CAP & Consistency](hld-cap-consistency.md)). |

Related fundamentals: [Messaging & Async](hld-messaging.md), [Distributed Systems](hld-distributed-systems.md), [Security & Compliance](hld-security.md), [Databases & Storage](hld-databases.md).

## 8. Component Deep Dives

### 8.1 Location ingestion, geospatial indexing, and driver discovery

Relational B-tree equality indexes cannot efficiently answer "drivers within 3-5 km" at 250k updates/s. We need a spatial index choice and an ingestion path that can discard/merge stale telemetry without touching the authoritative trip store.

```mermaid
flowchart TD
    subgraph GeoIndexingOptions["Geospatial Partitioning Strategies"]
        G1["Geohash"]
        G2["QuadTree"]
        G3["Google S2 Cells"]
    end
    G1 --> D1["Base32 prefix encodes a cell; longer prefix means smaller cell. Simple, but boundary edge anomalies."]
    G2 --> D2["Recursively divides space into four quadrants. Adapts to density, but dynamic in-memory rebalancing is hard."]
    G3 --> D3["Projects Earth onto a cube and divides into hierarchical Hilbert cells. Low distortion, fast bitwise math, arbitrary shape coverings."]
```

**Choice.** Use **Geohash/Redis GEO** for the live current-position index (Redis GEO internally stores 52-bit geohashes in sorted sets) and **S2/geohash cells** as the stable partition/cover key for city shards, Kafka keys, and surge cells. Geohash is simple and operationally familiar; S2 cells cover arbitrary query shapes with less boundary distortion. QuadTree is attractive for density-adaptive partitioning but its dynamic rebalancing in memory is an operational burden at this write rate.

Redis commands used by the ingestion and discovery paths:

```bash
# Ingestion (worker): put the driver's latest point, mark status, refresh liveness TTL.
GEOADD active_drivers:city:nyc -73.9855 40.7580 "driver_4012"
SET driver:status:4012 "AVAILABLE|trip:none|seq:8821" EX 10

# Discovery (dispatch): modern GEOSEARCH; legacy GEORADIUS was the original command.
# GEORADIUS active_drivers:city:nyc -73.9855 40.7580 5 km WITHDIST WITHCOORD COUNT 50
GEOSEARCH active_drivers:city:nyc FROMLONLAT -73.9855 40.7580 BYRADIUS 5 km ASC WITHDIST COUNT 50
```

**Ingestion pipeline (preserved from the original design, with correctness fixes).**

1. **Stateless ingestion gateways** accept long-lived gRPC/WebSocket connections from driver apps, authenticate the driver/device, add a server receive timestamp, and validate sequence/format. Each driver app keeps a monotonic `seq`; the gateway/worker drops samples older than the last accepted sequence or beyond a max age. Gateways never touch TripDB.
2. **Buffer via a partitioned stream** keyed by `city_id` (plus a cell/driver hash for dense cities). Kafka decouples the 250k/s write burst from Redis/history and allows replay after an index failure. Location records are coalescible: under consumer lag, the pipeline keeps only the latest sample per driver rather than an unbounded backlog.
3. **In-memory current state**: workers update `GEOADD` and `SET driver:status:* EX 10`. Because Redis GEO has no per-member TTL, a `driver_current` companion key (and a last-seen sorted set) plus a sweeper removes expired members; every read path also checks the TTL key and drops stale candidates. Batching/pipelining `GEOADD` + `SET` is allowed; stale writes must not overwrite a newer `seq`.
4. **Heartbeat/availability lease**: each driver has a 10-second TTL (about 2.5 missed 4-second updates). If the app crashes or enters a tunnel, the TTL expires and the driver is dropped from the dispatch pool; a janitor prevents ghost GEO members. If the phone is merely on a bad network for 10 seconds, it is transiently unavailable, which is deliberately safer than dispatching to a disconnected driver. Tune the TTL per market based on measured network quality.
5. **Historical ingestion**: workers batch accepted points to Cassandra/ClickHouse with an idempotent key `(driver_id, day_bucket, recorded_at, seq)`. S3 holds daily aggregates/Parquet for analytics; raw points expire at 30 days. History is not used for live dispatch.
6. **Backpressure**: when the location stream lags, gateways coalesce/rate-limit client updates; dispatch observes a stale-driver ratio and pauses new matching for a city if the available-driver index is not trustworthy. Push back to clients (`429`/stream flow control) rather than accumulating unbounded memory.

**Driver discovery and matching.**

- Query a radius (3-5 km, variable for density) with `GEOSEARCH`, overfetching cells across geohash boundaries; filter by `driver_status`, vehicle class, TTL/freshness, and active-assignment exclusion; rank the top 5 candidates by road ETA (pickup time), not straight-line distance.
- Candidate order is a policy input; the trip state machine makes only one assignment. A sequential offer to the top candidate, a 15-second ring timer, and deterministic requeue on decline/expiry are the default. Candidate selection/ranking is stateless, so dispatch workers can autoscale.
- **Why not PostGIS/PostgreSQL directly** for the hot index? PostGIS gives exact geography and transactional consistency, but 250k updates/s plus 2D index maintenance is too expensive; it is better for durable geospatial reference/analytics, not the current-position hot path.
- **Honest trade-offs**: geohash cells have boundary anomalies, so overfetch and filter; Redis GEO is an approximate/simple radius index and not exact road distance; S2 covering is more precise at the cost of a library/heavier cell math. Redis memory per driver is small but dense cities create hot shards; split hot cities by cell/zone. If Redis GEO fails, there is no durable last-known hot copy at 250k/s—pause new matching and rebuild from the stream rather than falling back to a cold database scan.

### 8.2 Dispatch correctness, fencing, and the trip state machine

The original design used a Redis lock as the correctness mechanism:

```text
Rider A and Rider B both query candidate driver 4012.
A: SET lock:driver:4012 "trip_A" NX EX 15  -> acquired
B: SET lock:driver:4012 "trip_B" NX EX 15  -> null (moves on)
15 s later, driver is still ringing (or the lock owner paused/GC-stalled, or Redis failed
over and lost the key). Another dispatcher can acquire the key and offer the same driver:
two trips can both believe driver 4012 is Dispatched. A lock release without a token check
can also delete a newer owner's lease. Redis is not a transaction with the trip row.
```

**Fix: PostgreSQL is authoritative; Redis is an advisory lease/hint only.**

1. **Authoritative claim** in one TripDB transaction: insert `driver_active_assignments(driver_id PK, ride_id UNIQUE, lease_version, offer_expires_at)` and conditionally update the trip from Requested to Dispatched. The PK/unique constraint permits exactly one active trip per driver; the trip state guard permits only one Dispatched transition. If either affects zero rows, roll back and try the next candidate. The equivalent non-partitioned schema uses a partial unique index on `trips(driver_id)` where state is active.
2. **Idempotent dispatch**: dispatch requests are keyed by `ride_id`; a retried worker sees the existing state/offer and returns it rather than creating a second offer. Every attempt gets a new `offer_id` and monotonically increasing `lease_version`; `trip_offers` is unique on `(ride_id, lease_version)`. Answering a duplicate dispatch with the current trip state is safe.
3. **Fencing token / lease version**: every state transition, accept/decline, reaper action, and driver notification includes the offer/lease identity. The DB update is conditional on state, driver, offer, and unexpired lease, so a stale worker cannot mutate a newer attempt. The Redis lock, if retained to reduce duplicate work, stores `ride_id:lease_version`; release is compare-and-delete only if the token matches (Lua below). Lock TTL is not allowed to be the correctness boundary.
4. **Accept after lease timeout** is resolved deterministically. The accept handler locks/updates the trip row: if state is Dispatched, the driver matches, and `offer_expires_at > now()`, it becomes Accepted and updates the active assignment. If the offer is expired, the same handler (or the reaper; both use the same guard) atomically transitions Dispatched→Requested, deletes the active assignment, and returns `409 OFFER_EXPIRED`; the trip is requeued. Because both paths are conditional writes to the same row, exactly one wins. A delayed accept after another driver has already been assigned sees `Accepted`/`TRIP_STATE_CONFLICT` and cannot steal the trip.
5. **Post-acceptance authority**: once Accepted is committed, the trip row and active assignment are authoritative. Redis lock expiry, Redis failover, or a TTL expiry on a driver's location/status key cannot release an accepted trip. Only an explicit cancellation/support policy or completion releases it.
6. **Advisory lock release (optional, never correctness):**

```lua
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
```

```sql
-- Dispatch claim (one transaction; if either statement affects 0 rows, ROLLBACK and try another driver).
INSERT INTO driver_active_assignments (driver_id, ride_id, state, lease_version, offer_expires_at)
VALUES (:driver_id, :ride_id, 'Dispatched', :lease, now() + interval '15 seconds')
ON CONFLICT (driver_id) DO NOTHING;

UPDATE trips
   SET state = 'Dispatched', driver_id = :driver_id, lease_version = :lease,
       current_offer_id = :offer_id, updated_at = now()
 WHERE ride_id = :ride_id AND state = 'Requested';

-- Accept: one conditional transition under the trip row lock.
UPDATE trips
   SET state = 'Accepted', accepted_at = now(), updated_at = now()
 WHERE ride_id = :ride_id AND state = 'Dispatched' AND driver_id = :driver_id
   AND current_offer_id = :offer_id AND offer_expires_at > now()
 RETURNING *;
```

```mermaid
stateDiagram-v2
    [*] --> Requested: rider request persisted; payment authorizing
    Requested --> Cancelled: payment declined or rider cancels
    Requested --> Dispatched: dispatch claims driver in TripDB
    Dispatched --> Accepted: driver accepts before offer expiry
    Dispatched --> Requested: driver declines or offer expires; claim released and requeued
    Dispatched --> Cancelled: rider cancels
    Accepted --> Arrived: driver reaches pickup
    Accepted --> Cancelled: rider/driver/support cancels per policy
    Arrived --> InTransit: driver starts the trip
    Arrived --> Cancelled: cancellation per policy
    InTransit --> Completed: destination reached
    InTransit --> Cancelled: safety/support exceptional cancellation
    Completed --> [*]
    Cancelled --> [*]
```

**Allowed states and transition ownership.**

| State | Who enters/owns it | Guard and side effects |
|---|---|---|
| Requested | Trip API on authenticated rider request | Quote valid, payment authorization initiated; no driver assigned; idempotency key retained. |
| Dispatched | Dispatch worker (system) | Payment authorized, driver claim inserted, new lease/offer, offer expires in 15 s; driver notified. |
| Accepted | Driver via offer accept API | Offer unexpired and matches lease/driver; claim state updated; rider notified; this row is post-acceptance authority. |
| Arrived | Driver app | Pickup proximity/geofence validation; server timestamp; no reassignment. |
| InTransit | Driver app | Start timestamp and pickup/destination snapshot recorded; location/ETA updates. |
| Completed | Driver app / server validation | Destination proximity validation; terminal; final-fare/capture event; active claim released; receipt async. |
| Cancelled | Rider/driver/support per policy | Allowed from Requested, Dispatched, Accepted, Arrived, and exceptionally InTransit; terminal; payment void/fee; active claim released. Completed cannot transition to Cancelled (support handles refunds/disputes separately). |

**Driver status, location TTL, and online/offline.** `driver_status` is the durable eligibility/availability record (ONLINE/OFFLINE/ON_TRIP/SUSPENDED). Redis `driver:status:{id}` with a 10-second TTL is the liveness hint used by candidate filtering; absence means "not dispatchable now". Losing the Redis key removes a driver from new offers but never releases an Accepted trip. A driver going offline while Dispatched causes the offer to expire and requeue; going offline while Accepted is a no-show/support flow, not an automatic reassignment. Dispatch filters on TTL and eligibility, then lets the DB claim decide; a stale `driver_status` can therefore never create a duplicate assignment.

**Matching policy and requeue.** The candidate list is ranked by ETA/fairness; offers are sequential with a 15-second ring timer. Requeue excludes the just-declined driver and attempts the next candidate. The reaper scans expired offers (indexed by `expires_at`) and performs the same conditional Dispatched→Requested transition as an expired accept, so a crash between offer and timeout is self-healing. A rider cancellation racing with an offer expiry is resolved by the same row lock; terminal Cancelled wins and the requeue update is a no-op.

### 8.3 Surge pricing, ETA, and the payment boundary

**Surge is a policy read model, not a transaction.** When demand spikes (rain in Manhattan, events), the city map is partitioned into S2 cells (Resolution 8 ≈ 1 km²). Background workers compute, per cell and 15-second window, the ratio of open ride requests (demand) to available fresh drivers (supply): $\text{surge} = f\left(\frac{\text{open requests in cell}}{\text{available fresh drivers in cell}}\right)$. The Surge Engine consumes ride-request events and location/availability windows, applies hysteresis, caps, and a `policy_version`, and publishes an immutable snapshot `(cell_id, window_end, multiplier, policy_version)` every ~15 seconds. Pricing reads the latest snapshot; a quote records the snapshot version and multiplier so the price is frozen for the 60-second quote validity. Late/stale/duplicate window events are deduplicated by event ID; a restart recomputes from the stream. Consistency is **eventual ≤ 15 seconds**, deliberately different from dispatch. If the stream lags, serve the last snapshot up to 5 minutes (a policy assumption); beyond that, fall back to the base tariff or fail the quote closed rather than guess—business/regulatory policy chooses which. Do not run a per-request global auction: it would add coordination latency and make prices unpredictable.

**ETA and routing assumptions.** The Routing Service maintains an in-memory road graph (nodes = intersections, edges = road segments with live traffic weights); Contraction Hierarchies or A* compute realistic street routings. The graph query target is p99 < 5 ms in memory and ≤ 200 ms at the service boundary including network; the graph/traffic feed is refreshed every 1-5 minutes (assumption) and versioned so a deploy can switch graphs atomically. Straight-line distance is only a fallback/degradation approximation and is explicitly labeled. ETA is a bounded-staleness estimate, not a guarantee; if routing is down, serve the last precomputed cell matrix or a penalized straight-line ETA with a stale indicator, never block a trip state transition. ETA never changes trip ownership.

**Fare quote and payment boundary (brief architecture; no full ledger).**

- A quote is `base + distance/time + surge × policy`, in minor currency units with an explicit currency; it is valid for 60 seconds and persisted. Final fare uses actual metered distance/time from trip events plus the pinned surge/policy, then sends a capture request.
- Payment authorization is a synchronous PSP call (with a bounded deadline) keyed by `ride_id + "authorize"` before the first driver offer. The Payment Service stores the authorization reference; the trip row stores only `payment_ref`/status. If authorization is declined, the trip goes Cancelled and no driver is offered. If the PSP times out, the trip stays Requested while Payment retries idempotently for a bounded window; it is then cancelled if still unapproved. This is a fail-closed choice: dispatch availability is intentionally gated by payment availability.
- On Completed, the outbox emits `capture.requested`; Payment captures/voids differences and handles retries, refunds, cancellation fee policy, and settlement/ledger. The ride service never writes ledger entries or card data. Receipt readiness follows capture success; the trip remains Completed and receipt shows pending if capture is delayed. All payment actions are idempotent by `ride_id` plus action, so at-least-once outbox delivery cannot double-charge.
- Cancellation is a trip transition plus a Payment action: void the hold before capture, or capture the per-policy fee after driver acceptance. Support-issued refunds are Payment APIs, audited separately. Payment-service outage: no new paid rides in affected markets; existing trips continue and capture retries later.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Geospatial indexing | Redis GEO (geohash sorted sets) + S2/geohash cell keys for partitioning | PostGIS/relational 2D index | Sub-millisecond radius queries at 250k writes/s; ephemeral and rebuildable. Loses exact transactional geography; acceptable because current position is a derived index. |
| Location ingestion | Partitioned stream buffer + worker fleet | Direct DB/Redis write from gateways | Absorbs bursts, decouples live location from persistence, enables replay/rebuild. Adds ~1-2 s lag and at-least-once handling. |
| Driver liveness | Redis TTL 10 s + companion sweeper | Durable last-seen in the trip DB | Cheap expiry of disconnected drivers; 10 s TTL causes brief false offline on poor networks. Not an authority for accepted trips. |
| Dispatch correctness | PostgreSQL conditional transition + active-assignment unique constraint + lease version | Redis SET NX lock as source of truth | No duplicate assignment; ACID with the trip row. Costs a DB round trip and fails closed when the primary is unavailable. |
| Advisory dispatch lock | Best-effort Redis lease with compare-and-delete, optional | etcd/ZooKeeper consensus lease with fencing; or no lock | Reduces redundant dispatch work; correctness never depends on it, so Redis loss is harmless. Consensus is overkill at ~100 dispatch writes/s. |
| Trip state store | PostgreSQL primary with synchronous cross-AZ standby | Eventually consistent NoSQL/in-memory | Strong per-trip state, constraints, transactions, audit; low write volume. Region failover must be designed separately. |
| Matching policy | Sequential offers to top ETA candidate, 15 s ring, deterministic requeue | Parallel offers or driver auction | Simpler state machine and less driver spam; declined offers add rider wait. Parallel offers would need a pre-accept state and extra locking. |
| Driver ranking | Road ETA first, with fairness/vehicle constraints | Nearest by straight-line distance | Better pickup time/customer ETA; needs live traffic and can trade a little utilization for fairness. |
| Surge pricing | Streaming 15 s window snapshots + quote pinning | Per-request real-time auction | Scalable, explainable, no global coordination; prices can be ≤15 s stale. Quote pinning avoids mid-request price changes. |
| Payment boundary | PSP authorization before offer; async capture via Payment Service | Synchronous charge in ride DB or own ledger | Reduces PCI scope and coupling; PSP outage fails new paid dispatch closed. Capture/receipt are eventually consistent. |
| Location history | 30-day raw TTL in Cassandra/ClickHouse + aggregates in S3; crypto-shred | Retain raw GPS forever in one store | Privacy minimization and cost control; loses raw evidence after 30 days unless legal hold. Aggregates preserve analytics. |
| Multi-region writes | Metro home region + async DR; fail closed during region failover | Global active-active dispatch | Keeps linearizable assignment local and simple; RTO/RPO bounds and dispatch pause during failover. Cross-region coordination is not worth it for city-scoped trips. |
| Client offline behavior | Durable local queue + last-known state + backoff; city-wide outage out of scope | Assume backend redundancy covers all outages | Matches real cellular behavior; retries are idempotent and re-synchronize via status/events. Backend cannot fix a client with no signal. |
| ETA/routing | In-memory road graph (CH/A*) with periodic traffic refresh | External map API per candidate/request | Low latency and controllable cost; graph freshness is bounded by traffic refresh. External API is a fallback, not the hot path. |

## 9. Distributed Systems Considerations

- **Consistency model per domain, not one global choice.** Trip state, offers, active assignments, idempotency, and payment authorization references are **strong/linearizable** on the home-region PostgreSQL primary. Driver current location, ETA, surge, notifications, and history are **eventually consistent** with explicit freshness bounds. This is a deliberate CAP/PACELC split: during a partition the dispatch path prefers **C over A** (fail closed, no double assignment), while location/pricing prefers **A over C** within the bounded stale window; normal operation favors low latency for read models and correctness for assignments. See [CAP & Consistency](hld-cap-consistency.md).
- **Replication.** Synchronous PostgreSQL standby in a second AZ gives RPO 0 within a region; asynchronous cross-region replication gives the stated DR RPO. Kafka trip-event topics use RF 3, `acks=all`, `min.insync.replicas=2`; location topics tolerate leader-only acks because the next sample in 4 s repairs the state. Cassandra uses RF 3/LOCAL_QUORUM for history, with idempotent upserts because the stream is at-least-once.
- **Partitioning and hot shards.** City is the isolation unit for dispatch; dense cities split into S2/geohash zones for Redis, Kafka, and matching. Driver home-shard ownership keeps the active-assignment unique constraint local. History is partitioned by `(driver_id, day_bucket)` to bound partition size; analytics uses a separately partitioned aggregate table. Hot cities are the first scaling bottleneck: split the zone keys, add partitions (Kafka partitions cannot shrink—over-provision), and move the city's trip shard if needed.
- **Leader election and coordination.** PostgreSQL failover manager/Patroni and Kafka KRaft handle primary/partition leadership; dispatch workers are stateless and coordinate only through DB constraints—no application-level leader election. Reaper/publisher workers use leases with heartbeats, but correctness is enforced by conditional DB updates, so two publishers cannot corrupt state; duplicate outbox publishes are deduplicated by event ID.
- **Locks and fencing.** The only correctness lock is the PostgreSQL row/unique constraint. Redis leases are advisory and use a token-checked release; the lease version/offer identity is the fencing token carried by every state-change and notification. A paused worker holding an old lease cannot commit against a newer attempt. This is the pattern in [Distributed Systems](hld-distributed-systems.md).
- **Idempotency and delivery semantics.** Client writes use `Idempotency-Key`; internal dispatch keys by `ride_id`/`offer_id`; payment calls key by ride+action. Outbox/trip-event delivery is at-least-once with idempotent consumers (unique event ID or state guard); "effectively once" is achieved through DB state transitions, not distributed transactions. Location update delivery is at-least-once with `(driver_id, seq/time)` latest-wins; duplicate/old samples are discarded, and consumers derive the latest state deterministically.
- **Backpressure, timeouts, and retries.** Location gateways coalesce when the stream lags; matching pauses when the stale-driver ratio exceeds threshold rather than serving bad supply. Every synchronous call has a deadline, jittered retry only when idempotent, and a circuit breaker for PSP/routing/Redis; trip state never depends on a retry succeeding within the same request. Dispatch queues are bounded; backlog sheds with 503/degraded state instead of unbounded memory.
- **Clock skew and ordering.** Server receive timestamps and monotonically increasing per-driver sequence numbers determine location freshness; client wall-clock timestamps are not trusted for ordering or billing. Lease expiry and accept guards use server time. Trip state ordering comes from PostgreSQL row transactions and per-trip sequence allocation under the trip row lock; physical clocks are for presentation/audit. Payment capture uses server-recorded trip events, not driver-reported durations alone.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact / degraded behavior | Recovery / reconciliation | Consistency caveat |
|---|---|---|---|---|
| API/gateway/app instance failure | LB health checks, 5xx rate, trace gaps | A portion of requests fail; healthy replicas serve others; clients retry with idempotency keys | Stateless autoscaling/restart; idempotent retries; no state loss | In-flight requests may be retried; same key prevents duplicate write effects. |
| PostgreSQL primary failover (AZ) | Patroni/heartbeat, write timeouts, replica lag | Dispatch writes/Rider offer transitions pause for the failover window; read-only status may be stale; clients see Requested/last-known | Promote synchronous standby (RTO ≤ 60 s, RPO 0); pending offers expire and requeue; retry idempotent writes; reconcile offers/assignments | No committed trip state lost; in-flight requests may need client retry; no duplicate accept because old primary is fenced. |
| PostgreSQL single-region failure | Region health/DNS, primary unreachable, replication alert | New dispatch in home-region metros is unavailable; active trips show last-known and pause; notifications/capture may lag | Promote DR replica in standby region (RTO ≤ 15 min, RPO ≤ 1 min); traffic steering; replay outbox/events; support reconciles up to 1 min of lost transitions; receipt/capture idempotent | RPO target allows up to 1 min of committed trip events to be missing; do not auto-reassign; support/payment records reconcile. |
| Redis GEO shard/cluster failure | Redis health, GEO query errors, stale-driver ratio, dispatch p99 | Nearby discovery/matching fails or returns stale candidates; new matching pauses for affected city while Accepted trips continue | Failover to replica; if index lost, rebuild from recent location stream and live 4 s updates; resume when stale ratio < threshold; clients retain Requested and retry idempotently | Location view is stale during outage; trip state/assignments in PostgreSQL remain authoritative and unaffected. |
| Redis lock failure | Lock call errors/timeouts; dispatch duplicate-work metrics | Optional lock unavailable; dispatch may do redundant candidate work; correctness unaffected | Bypass/disable lock; DB claim prevents duplicate assignment; clean up when Redis returns | No trip consistency impact; only extra work. |
| Kafka broker/partition failure | ISR/leader alerts, producer/consumer lag, broker health | Location updates lag; Redis drivers age out so dispatch supply drops/pauses; surge snapshots stale; outbox notifications/capture delayed | ISR leader election; producers retry; gateways coalesce/backpressure; when lag drains, replay/backfill succeeded until offsets; outbox publisher retries after broker recovery | Location loss bounded to a few samples or the lag window; trip transitions remain durable in PostgreSQL; capture may be delayed but not double-charged. |
| Network partition (gateway↔TripDB, or mobile↔gateway) | Cross-zone RTT/errors, client reconnect rate, quorum/lock diagnostics | Dispatch cannot commit new assignments → fail closed; existing trips may be unreachable to clients; driver commands queue on-device | Keep a single fenced DB primary; don't split-brain; clients backoff and resync status/events; accepted trips preserved; regional routing only if partition is permanent | No new assignment without DB commit; a client may hold last-known state that is older than server; resync resolves it. |
| AZ failure | Multi-AZ health checks, cross-AZ latency, node loss | Brief failover of DB/Redis/Kafka leadership; gateways rebalance connections; dispatch may pause; some location samples lost | Synchronous DB standby outside AZ; Kafka rack awareness/ISR; Redis replica promotion; clients reconnect with jitter; reaper requeues expired offers | RTO ≤ 60 s, RPO 0 for committed trip state; in-flight offer may expire/requeue; location samples may be lost (next 4 s sample repairs). |
| Region failure | Regional health/DNS, DB region alert, traffic steering | Dispatch paused in affected metros; active trips last-known; clients see offline/pending; notifications/capture delayed | DR region promotion with RTO/RPO targets; replay/restore outbox; reconciliation; re-route clients when healthy; support handling | Up to RPO of trip state may be missing; never auto-release an accepted trip during the outage; duplicate dispatch prevented by authoritative claim after failover. |
| City-wide cellular outage | Carrier/connection metrics; client reconnects; GPS traffic collapse; stale-driver ratio rises | No client can send location/commands. Backend is healthy but has no live supply/demand; new dispatch cannot occur continuously; riders/drivers see last-known/offline | Out of scope for continuous matching; client app queues idempotent actions with expiry/TTL, last-known state, exponential backoff; driver apps re-auth/reconnect with jitter; Redis TTL removes stale drivers; when connectivity returns, clients resync via status/events; dispatch ramps with backpressure | No backend fix for client connectivity; queued actions may expire and be rejected; on reconnect, idempotency and authoritative DB state determine the outcome. |
| Stale GPS / GPS spoofing | Sample age >11 s, sequence gaps, impossible speed/jumps, device-attestation failure, route/geofence inconsistency | Driver is marked stale/untrusted and not offered new trips; fraud flag may freeze payout review; a spoofed trip may be disputed | Cross-check telemetry (road speed, acceleration, route plausibility, cell/Wi-Fi/IMU attestation); require fresh verified sample to resume; fraud investigation uses retained history (within 30 days) | Dispatch avoids the untrusted candidate; a determined spoofer may still affect fraud detection, not trip ownership uniqueness; blocked/flagged status is authoritative. |
| Duplicate dispatch / duplicate accept / retry storm | DB unique violations, offer expiry counters, error-rate and 409 spikes, idempotency conflict rate | One winner; losers get 409/OFFER_EXPIRED or replay same response; no second accepted trip; retries may increase load | Conditional DB claim/transition; offer/state guard; idempotency key replay; rate-limit retry storms; reaper cleans expired offers; audit compares active assignments with trips | Exactly one assignment per driver/trip; clients may need to refresh state after a 409; stale notifications ignored by lease check. |
| State corruption / bad deploy | Invariant jobs (terminal states without claims, active claims without offers), canary errors, mismatch metrics | Wrong state/ETA shown to some users; illegal transitions rejected; dispatch may fail closed for affected cities; notifications inconsistent | Stop rollout/rollback; restore from PITR if data corrupt; replay outbox; idempotent reconciliation; shadow/canary and feature flags | Restore has an RPO; replay may duplicate downstream effects unless consumers are idempotent; manual support for impacted trips. |
| Recovery/reconciliation (continuous) | Periodic checks: unpublished outbox, expired offers > grace, assignment/trip mismatch, history TTL audit, PSP capture vs trip Completed | Usually invisible; prevents stuck Requested/Dispatched and late captures | Idempotent jobs compare authoritative `trips`/`driver_active_assignments`/`trip_offers`, requeue expired attempts, publish missing while suppressing duplicates via event IDs, notify support; never release accepted trips automatically | Durable source is PostgreSQL; repairs are state-machine-guarded; eventual consistency across services converges. |

## 11. Security & Compliance

- **Authentication.** Riders and drivers authenticate through OIDC (authorization code + PKCE); short-lived access JWT (15 min) + rotating refresh token; MFA for sensitive account changes; device attestation (Play Integrity/App Attest) binds driver sessions to a device. Internal service calls use mTLS/workload identity. Secrets live in Vault/KMS and are injected at runtime, rotated, and least-privileged.
- **Authorization and isolation.** Every trip, offer, event, and receipt access checks the token subject against the trip/offer ownership; support roles use scoped, audited break-glass. No client-supplied identity is trusted. The gateway does authN/rate limits/WAF; services do object-level authZ. This prevents IDOR-style access to another rider's trip or a driver's location.
- **Driver identity and fraud.** Only verified/eligible drivers appear in `driver_status`. GPS spoofing controls: OS mock-location detection and device attestation; cross-check speed/acceleration against the road graph, route and pickup/drop-off geofence plausibility, sequence/time monotonicity, jumps, cell/Wi-Fi corroboration, and IMU/sensor consistency where available; detect overlapping impossible trajectories and collusion patterns. Untrusted drivers are dropped from matching and flagged for fraud review; tri-mismatch can block completion/payout review. The trip state machine never accepts a driver's client-reported timestamps as authoritative.
- **Location privacy and retention.** Collect precise location only while the driver is online/eligible or on an active trip; riders' pickup/destination are used for dispatch/pricing, not advertising. History access requires a service/support role and is audited; support views are masked/least-privilege. Raw points expire at 30 days (default; per-jurisdiction override), aggregates at 13 months, financial records at 7 years after archival. Users can view/delete history; per-driver envelope keys allow crypto-shredding so deleted history is unreadable immediately even before physical backup expiry. No raw GPS/route is written to application logs; location shown to the other party is limited to what the trip requires.
- **Encryption.** TLS 1.2+ (prefer TLS 1.3) for client traffic, mTLS internally; AES-256 at rest with KMS envelope encryption for PostgreSQL/history/object storage; field-level encryption for precise location and contact data where required; backups encrypted with separate keys and tested restores.
- **Payment security.** The PSP tokenizes cards and handles PCI-sensitive authentication data; ride services store only a payment-method token/reference, authorization status, and amount. Payment-service calls are idempotent and signed/authenticated; PSP webhooks are signature-verified. PCI-DSS scope is delegated to the PSP/payment service (organizational requirement).
- **Compliance assumptions.** GDPR/CCPA-style access/deletion, data-residency, transport regulations, and PCI obligations are assumed organizational requirements and evaluated per market. This note does not claim universal compliance; it provides the controls needed to meet those obligations. Audit logs are immutable/append-only with restricted access; admin actions (support cancellations, fraud blocks, refunds) record actor, reason, and trip ID. Rate limiting/WAF and device quotas limit scraping, credential stuffing, and location enumeration. See [Security](hld-security.md).

## 12. Observability & Operations

**SLIs/SLOs.** Measure per city and per trip path; avoid high-cardinality per-driver metric labels.

| SLI | Measurement | SLO / alert |
|---|---|---|
| Dispatch API availability | Non-5xx / authenticated dispatch requests | 99.99% monthly; page on 2% error-budget burn in 1 h |
| Dispatch decision/offer latency | Request→match+claim p50/p95/p99 | Match+claim p99 ≤ 800 ms; page if p99 > 1.2 s for 5 min |
| Request→first offer | Includes PSP authorization | p99 ≤ 2 s; alert on p99 > 3 s and on auth failure rate |
| Matching success | Valid Requested trips reaching Dispatched/Accepted within 30 s | ≥ 95% in well-supplied cities; alert < 90% for 5 min |
| GPS ingestion lag | Event server-receive to Redis update/p99; stream consumer lag | p99 ≤ 2 s; alert lag > 5 s for 2 min or consumer lag > 30 s |
| Stale driver ratio | AVAILABLE drivers with last_seen > 15 s / AVAILABLE | < 1% normal; alert > 5% (pause matching threshold) |
| TripDB health | Write p99, replication lag, failover state | Write p99 ≤ 50 ms; replica lag < 2 s; page on failover |
| Outbox and notification lag | Unpublished events, push time-to-deliver | p99 outbox < 5 s; alert > 60 s; delivery success ≥ 99% (provider-dependent) |
| Payment authorization/capture | PSP error rate, auth p99, capture backlog | Auth p99 ≤ 1.5 s; page on PSP errors > 2% for 5 min; capture backlog alert |
| Cost efficiency | Telemetry/storage cost per completed trip, retention audit | Within target; alert on unexpected storage growth or retention breach |

**Metrics, logs, traces.** Emit counters (dispatch attempts/outcomes by reason, offers/accepts/declines/expiry, duplicate conflicts, stale samples, Redis/DB errors), histograms (latency per hop/city/state), and gauges (queue/consumer lag, stale ratio, active trips, drivers available). Logs are structured and redacted (`request_id`, `ride_id`, `offer_id`, hashed driver/rider ID, `city_id`, state, reason); never log raw coordinates, addresses, or payment tokens. Distributed traces follow gateway→TripDB→Redis→routing→PSP with async links via trip/event IDs; sample normal traffic, keep 100% of errors. Audit events (state changes, support/fraud actions, location-history reads) go to an immutable store with stricter retention.

**Dashboards and runbooks.** Dashboards: per-city dispatch funnel (requests→offers→accepts→arrivals→completions), supply/demand and surge, stale-driver ratio, GPS pipeline lag, Redis/DB failover, PSP health, outbox lag, reconciliation mismatch. Runbooks: Redis GEO shard loss/rebuild, PostgreSQL failover/DR promotion, Kafka partition leader/consumer lag, PSP outage, region failover, duplicate-assignment investigation with `trip_events`, location-deletion verification, and pausing/resuming matching for a city. Alerts page for error-budget burn, staleness/supply collapse, failover, and payment failure; the rest ticket.

**Deploy and operations.** Deploy per city/region with canary and automatic rollback on SLO burn; match/pricing policy changes behind feature flags and shadow evaluation; schema changes expand-contract; capacity check before launches (≥30% headroom at peak, 2× load test); game days kill Redis shards, fail the DB primary, partition Kafka, and inject GPS spoof floods; load tests reproduce 250k/500k GPS and 100 dispatch/s per region. Keep offline client behavior in runbooks and release tests (kill network on a test device, queue commands, reconnect).

## 13. Cost Optimization

- **Dominant cost is telemetry, not trip state.** At 250k events/s × 21.6B events/day, raw application payload is ~0.78 TB/day; after key/encoding/compression and RF 3, plan ~3.1 TB/day on disk. Thirty-day retention is ~93 TB (illustrative: at USD 0.10/GB-month, ~USD 9,500/month, assumption to validate against the cloud bill). At 5-year scale (~374 TB), retention-tiering is mandatory. At USD 0.10/GB-month, a full year of raw history at 5-year scale would be ~4.5 PB and unacceptable in both cost and privacy.
- **Levers:** use compact binary location encoding, batch/compress history writes, keep Kafka retention short (6-24 h; use replay only when needed), and never mirror raw points into logs/metrics. Tier history: hot 7-30 days in Cassandra/ClickHouse, aggregates/downsampled Parquet in object storage (roughly USD 0.02-0.03/GB-month, much cheaper), and delete raw points at the privacy cutoff. Prefer aggregate tables for analytics/surge backtests rather than scanning raw GPS.
- **Do less work per location event.** `GEOADD`/TTL updates are cheap but must be pipelined; avoid per-sample HTTP/REST round trips by using persistent streams; coalesce samples when consumers lag. Adaptive idle-driver sampling (e.g., slower than 4 s when offline/not near pickup) is a valid product trade-off only if dispatch freshness requirements are relaxed—mark it as a policy change, not a silent optimization.
- **ETA/maps/compute.** Using an in-memory road graph and precomputed cell-to-cell ETA matrices avoids an external map API call per candidate/request (a large per-request and egress cost); refresh traffic in batches and cache common routes. Compute more locally (precompute/route cache) to reduce network/API spend; accept slightly staler traffic ETAs within the stated bound.
- **Redis and Kafka sizing.** Redis holds only current positions and short TTL state (no history), sharded by city/cell; use memory-efficient encodings and right-size replicas. Kafka is a temporary buffer with RF 3; location topics can use lower retention/compression and leader-ack semantics, while trip-event topics keep stronger durability. Avoid cross-region replication of raw location streams; replicate only trip/dispatch data needed for DR.
- **Observability and payments.** High-cardinality per-driver metrics/logs can cost more than the telemetry itself; aggregate by city/cell and sample logs. Payment/PSP fees and map licensing are large business costs outside this design; route to lower-cost payment methods where policy allows. Cost target: telemetry ingestion + history ≤ USD 0.05/trip (assumption); review monthly unit cost (monthly infra / completed trips) alongside retention audits.

## 14. Scalability & Evolution

- **10× (≈ 2.5M GPS/s sustained, 5M/s burst; ~10M trips/day, ~1,000 req/s peak):** location ingestion and Redis stay sharded by city/cell with over-provisioned Kafka partitions; gateways scale by persistent connections and CPU. A single trip relational primary per region still handles ~1,000 dispatch writes/s, but dense metros need city sub-sharding and hot-cell split (S2/geohash zones) to avoid one Kafka partition/Redis shard/ETA cell dominating. History at ~31 TB/day (30-day window ~0.93 PB disk at 4× encoding) forces 30-day TTL plus aggressive aggregates; 10× query/status reads are served by push and read replicas/caches. The first bottlenecks are hot-city Redis/Kafka partitions, gateway connection density, and ETA/graph compute—not the dispatch DB.
- **100× (≈ 25M GPS/s, 100M trips/day, ~10k req/s peak):** this is necessarily multiple regions and metro cells, not one giant cluster. Shard by metro/region with independent location streams, Redis clusters, and trip primaries; a city directory maps each city to a home shard. Partition counts are planned for 2-3× headroom because Kafka partitions cannot shrink; reserve consistent cell/zone keys. Cross-region is DR (async), not active-active trip writes. Global reads (trip history, receipts, analytics) fan out/query a read-only CQRS/warehouse layer; user identity and auth stay global. At 100×, per-city launch kits and data-residency rules matter more than adding Redis nodes; matching/pricing remain per-city.
- **What breaks first and next bottlenecks:** (1) dense-city Redis/Kafka hot shards and geospatial candidate scans; (2) location gateway connection density/ingest bandwidth (~25M/s × 64 B at 100× = ~1.6 GB/s wire—must be spread across regions/streams); (3) history storage/cost and partition count; (4) DB primary shard capacity and failover time for a huge city; (5) map/traffic graph memory and update fan-out; (6) payment provider rate limits; (7) fairness/supply imbalance in surge cells. Mitigate by splitting cities into zones, pre-sharding Kafka, moving completed trip partitions to archive, introducing read replicas/CQRS, and treating payment/ETA as separately scaled services.
- **Sharding/re-sharding path:** city directory with `city_id → shard/region`; hot city split into zone partitions while keeping the driver's active-assignment uniqueness in one home shard; new shard via dual-write + backfill + verification + read switch. Kafka partitions are created with headroom; avoid changing partition count of a live keyed topic unless required. Move raw location history by driver/day to the new partition key via replay; aggregate tables are rebuilt offline.
- **Evolution:** new regions follow the same metro kit with local DB/Redis/Kafka, regional data residency, and a launch review. New entities (food delivery, pooled rides) need new state models—pooled rides break "one active trip per rider" and one-driver-per-trip assumptions, so model pool memberships/sub-trips instead of overloading `trips`. Pricing policy changes are versioned and canaried/shadowed; event schemas evolve additively; old clients ignore unknown states. Offline/edge and mobile behavior scales with client releases, not only server capacity.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 exactly one driver per ride and one active ride per driver | Trip & Dispatch Service + TripDB (`driver_active_assignments`) | DB transaction: insert unique driver claim + conditional Requested→Dispatched; lease/offer keyed idempotent dispatch | Duplicate dispatch / duplicate accept | Concurrency test with many requests for one driver; assert one Accepted; retry/duplicate-key test. |
| FR2 trip lifecycle and legal transitions | TripDB + Trip Events/outbox + APIs | Conditional `UPDATE ... WHERE state`, actor/offer guard, append event in same transaction | State corruption / bad deploy | Exhaustive transition tests; invariant job checks terminal states/claims; canary rollback drill. |
| FR3 live location, nearby cars, ETA | Location gateway/stream/workers + Redis GEO + Routing/ETA | Partitioned stream, seq/age validation, TTL, sweeper, road-graph ETA; bounded stale reads | Stale GPS; Redis GEO shard failure | 2× peak soak at 500k/s; stale-driver ratio SLI; kill Redis shard game day. |
| FR4 fare estimate, authorization, receipt | Pricing/Quote Service + Payment Orchestration + PSP | Quote valid 60 s and pin version; PSP idempotent authorize before offer; async capture via outbox | PSP outage; PostgreSQL region failover | PSP sandbox retry/duplicate test; capture/refund reconciliation test; DR drill. |
| FR5 cancellation and notifications | Trip APIs + trip_events outbox + Notification Service | Allowed state transitions; at-least-once events with event-ID dedup; push retries | Kafka broker/partition failure | DLQ/replay test; notification delivery SLI; duplicate-delivery test. |
| FR6 driver availability/eligibility | `driver_status` + Redis TTL + dispatch candidate filter | Durable eligibility; 10 s liveness TTL; active assignment is the final guard | Stale GPS / cell outage | Device-disconnect test; stale ratio alert; verify offline driver never assigned. |
| FR7 history, privacy, deletion | History store + privacy/KMS controls | 30-day TTL, aggregate-only archive, crypto-shred per driver, audited access | Region failure / bad deploy (reconciliation) | Deletion audit drill; access-log review; privacy review gate before launch. |
| FR8 support/fraud operations | Support/fraud service + audit log + trip_events | Scoped break-glass, reason capture, immutable audit; fraud flags feed dispatch eligibility | GPS spoofing / state corruption | Red-team exercise; audit-record review; fraud-injection test. |
| NFR strong dispatch consistency/durability | TripDB primary + sync AZ standby + active assignments | Linearizable conditional writes; RPO 0 within region; lease fencing rejects stale writers | PostgreSQL primary failover | Chaos failover test; verify no double assignment/no committed-state loss; linearizability test on accept/claim. |
| NFR availability/DR | Multi-AZ deployment + DR metadata/traffic steering + client offline queue | Sync cross-AZ, async cross-region; fail-closed dispatch during region failover; client backoff/resync | AZ failure; region failure; city-wide cellular outage | RTO/RPO game day; offline queue/reconnect test; measure failover times and duplicate conflicts. |
| NFR latency | Redis GEO + Routing/ETA + TripDB indexes | Preloaded road graph/ETA cache, spatial queries, key indexes, bounded fallbacks | Redis GEO failure | Load test at 2× peak; p99 dispatch/quote dashboards; latency alert burn-rate test. |
| NFR throughput | Location gateway + Kafka location stream | City/cell partitions, autoscaling, coalescing/backpressure; RF/retention tuned | Kafka broker/partition failure | Soak test at 250k/500k events/s; consumer-lag alert; replay/rebuild drill. |
| NFR security/privacy | Gateway auth, fraud/attestation, KMS, retention controls | OIDC/JWT, mTLS, device attestation, telemetry cross-check, E2E encryption, TTL/crypto-shred | GPS spoofing; network partition | Red-team/pentest, spoof-injection and deletion audits, authZ tests with two accounts. |
| NFR observability | Metrics/tracing/audit pipelines + runbooks | Correlation/trip IDs, per-city SLIs, burn-rate alerts, canary auto-rollback | State corruption / bad deploy | Alert-fire drills, trace-coverage audit, canary rollback exercise. |
| NFR cost efficiency | Retention/aggregation jobs, Kafka/compression, cache | TTL/tiering, batching, sampled logs, precomputed ETA; monthly unit-cost review | Kafka backlog / recovery | Monthly cost-per-trip review, retention audit, load test cost per 1M events. |
| NFR scalability | City/cell sharding and region/metro kit | Partition keys, city directory, hot-city split, dual-write re-shard plan | AZ/region failure; hot city | 10× load test and city-split migration rehearsal; partition headroom check. |

## 16. Interview Follow-Up Questions

**Q1. Would you remove the Redis lock or the PostgreSQL unique constraint? Why?**
Trade-off. Remove the Redis lock as a correctness mechanism; it can remain as an optional best-effort hint to reduce duplicate work. The PostgreSQL active-assignment constraint plus conditional state transition is the only thing that makes simultaneous dispatchers safe, including after lease expiry, Redis failover, or a worker pause. Removing the DB constraint would reintroduce double assignment; the right safety pattern is authoritative state + fencing/lease version + idempotent offer IDs. A consensus lock (etcd/ZooKeeper with fencing) would be needed for cross-region ownership, but at 100 dispatch/s that complexity is not justified.

**Q2. How would you make dispatch work across two active regions?**
Trade-off. I would not make trip assignment active-active. Each metro has a home region; riders and drivers in that metro use it, and the DB unique constraint stays local. Active-active would require a global linearizable claim per driver across regions (consensus/quorum or a single global shard), adding latency and partition complexity for little benefit, since trips are inherently city-scoped. For DR, async replication from the home region to a warm standby with a 15-minute RTO and ≤1-minute RPO target is sufficient; during failover we pause new dispatch, preserve accepted trips, and reconcile from event/outbox data. If a provider footprint requires region-local writes, use city-level shard ownership with explicit ownership transfer, not multi-writer conflicts.

**Q3. A major city loses cellular connectivity for 30 minutes during rush hour. What happens on the backend and in the clients?**
Production failure. The backend is healthy but receives no locations and cannot deliver offers or accept commands; new rides cannot be matched continuously, and drivers drop out of Redis when their 10-second TTLs expire. That is not solvable by backend redundancy—the connectivity outage is out of scope for continuous matching. Clients keep a durable last-known trip state and queue idempotent actions (request/cancel) with expiry and retry/backoff with jitter; the app shows offline/pending and does not invent a trip state. Existing accepted trips use their last-known state; support follows the no-show/safety runbook. On recovery, reconnects are jittered and rate-limited; clients resync via status + events cursor, Redis is repopulated within a 4-second update, surge windows recompute, and any queued actions are checked against authoritative DB state, so an expired accept is rejected/requeued rather than causing a duplicate trip.

**Q4. A Redis GEO shard for a hot city disappears and the Postgres primary fails over at the same time. Walk through impact and recovery.**
Production failure. PostgreSQL loss pauses all new dispatch writes and may briefly make accepted-trip transitions unavailable; failover to the synchronous standby should restore writes in ≤60 s with RPO 0, and reapers requeue any offers that expired in the gap. Redis loss removes the nearby-driver index; even after DB failover, we must not match from stale candidates, so the city's new matching stays paused. Active Accepted trips are unaffected because they live in TripDB; clients see last-known states. Recovery: failover DB first, verify lease/fencing rejects old workers, rebuild Redis by replaying the recent location stream plus live 4-second samples, wait until the stale-driver ratio is below the threshold, then resume matching. Billing/payment capture retries idempotently; no duplicate assignment because the active-assignment table survived (or is restored with the DB) and old offers are fenced.

**Q5. How do you design cancellation, no-show, fare disputes, and capture so retries cannot double-charge or double-refund?**
Production failure/payment. A quote is persisted and pinned; the trip records only a payment reference/status; the Payment Service owns authorizations, captures, refunds, and settlement. Every payment call uses a deterministic idempotency key (`ride_id:authorize`, `ride_id:capture`, `ride_id:cancel-fee`, `ride_id:refund:<sequence>`), and the PSP itself deduplicates that key. Capture is triggered by a transactional outbox event on Completed, so a crash/replay may deliver it twice but Payment returns the first result. Cancellation transitions the trip with a policy reason and releases the active assignment; Payment then voids the hold or captures the fee, again idempotently. No-show/support cancellations record an event + reason and use the same payment endpoint; disputes read `trip_events` and retained trip evidence. Reconciliation compares Completed trips with capture status and alerts on gaps; receipts show pending until capture is confirmed.

**Q6. How do you detect GPS spoofing while satisfying location privacy and deletion?**
Security/privacy. Trust signals come from device attestation and mock-location detection, then telemetry plausibility: speed/acceleration versus road-graph limits, route and pickup/drop-off geofence consistency, impossible jumps/overlapping trajectories, sequence/time checks, and cell/Wi-Fi/IMU corroboration where available. Suspicious drivers are marked untrusted and excluded from new matching; fraud flags can trigger payout review. Precise points are encrypted, access is least-privilege and audited, application logs never contain them, raw retention is 30 days, and history is only aggregated after that. For deletion, per-driver envelope keys are destroyed (crypto-shred) so any residual encrypted points are unreadable immediately; TTL and backup expiry enforce the rest, and deletion is validated by an audit job. The privacy model must not turn fraud detection into indefinite raw-location retention.

**Q7. How do you keep surge pricing consistent with quotes when traffic and supply are changing?**
Pricing consistency. Surge is a streaming policy read model: per-cell 15-second windows produce versioned snapshots, and the pricing service reads the latest snapshot with an explicit freshness bound. A fare quote persists the multiplier, policy version, and snapshot time and is valid for 60 seconds, so a rider's price does not change while the quote is live even if the surge engine publishes a new snapshot. After expiry the client must re-quote. If the stream lags, serve the last snapshot within the configured bound (up to 5 minutes) or fail closed to base tariff per business policy; never run a per-request global auction. This is eventual consistency where it is safe (display/quote generation), with the quote itself being a strong, immutable object for its validity window.

**Q8. What breaks at 10× and 100×, and what would you re-shard or delete?**
Scalability/ownership. At 10× the first breaks are hot-city Redis/Kafka partitions, location-gateway connection density, map/ETA compute, and 30-day history storage (~hundreds of TB); DB dispatch writes are still modest. I would split dense cities into S2/geohash zones, pre-provision Kafka partitions, autoscale workers/gateways, and keep 30-day raw retention only with aggressive aggregation. At 100× I would deploy a metro/region shard per market with local streams, Redis, and trip primaries plus async DR, and a read-only global CQRS layer for history/analytics; I would delete raw GPS after the privacy window and keep only aggregates, because 100× raw telemetry is cost- and privacy-prohibitive. Driver home-shard ownership and dual-write migration are the path for re-sharding; city launches become repeatable kits. I would not retrofit 100× by adding nodes to one cluster.
