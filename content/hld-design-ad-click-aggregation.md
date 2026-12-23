# Real-World Design: Ad Click & Event Aggregation System

## 1. Problem Statement, Actors & Scope

Design the analytics and billing backend for a large ad platform. It ingests impression, click and conversion events from ad-serving fleets at hundreds of thousands of events per second, removes retry duplicates, aggregates counts and spend per campaign, ad and time window, serves real-time dashboards and 13-month historical queries, filters invalid traffic, and produces billing-grade totals that finance can reconcile against the retained raw events. Ad serving itself — bidding, ranking and budget pacing at request time — is a separate system; this note starts after an ad has been served, clicked or converted.

The central tension is **speed versus trust**. Real-time dashboards want counts within a minute, while retries and late events are still arriving. Billing wants reproducible numbers: each accepted event counted once, every late correction visible, every change auditable, and totals that tie out to archived events. The design therefore labels real-time numbers provisional and defines an exactness contract for billing windows, enforced by watermarks, dedupe keys, versioned aggregates, an adjustment ledger and independent reconciliation.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| Advertisers and agencies | Read dashboards, export reports, dispute invoices; expect spend and counts that match their own logs |
| Ad-serving and event producers | Emit impression/click/conversion events, retry on failure, expect a durable and idempotent ingest contract |
| Analytics and product teams | Ask ad-hoc historical questions, configure dashboards, trust freshness labels and correction behavior |
| Billing and finance | Close daily billing, reconcile invoices, require immutable ledgers and reproducible exports |
| Fraud and trust (IVT) | Score and classify invalid traffic, measure bot rates, retroactively invalidate clicks and audit appeals |
| Platform SRE | Own ingest and query SLOs, stream jobs, capacity, failover, replay operations and cost |
| Privacy and compliance | Enforce consent, data minimization, deletion and retention; answer regulatory and audit requests |

### Core use cases

1. Producers batch impression, click and conversion events and receive a durable acknowledgement per event ID.
2. The system suppresses retry duplicates and counts each unique event once.
3. Analysts view real-time counts and spend per campaign/ad, and slice by time window, placement and fraud status.
4. Finance receives a reconciled, immutable daily billing export with control totals and adjustment references.
5. Admins replay a time range after a bug or fraud-rule change, and privacy teams delete or suppress a subject's data.

### In scope

- Event gateway, durable raw event log, schema validation, enrichment and fraud scoring.
- Deduplication across retries, replays and late arrivals; windowed event-time aggregation.
- Multi-granularity aggregate stores, OLAP queries, real-time dashboards, historical queries.
- Billing-grade close, adjustment ledger, export validation, reconciliation and batch replay.
- Fraud/bot filtering, consent/retention enforcement, tenant isolation, observability and cost controls.

### Out of scope

- Ad auction, bidding, ranking, budget pacing and creative serving/selection.
- Creative review, editorial policy and advertiser onboarding.
- Full attribution modeling and ML model training; the design exposes clean inputs and labels for those systems.
- User invoicing, payments, tax computation and collections.
- Real-time bidding endpoints or SDK rendering.

### Assumptions and constraints

- **Assumption:** 10B impressions/day, 300M clicks/day, 20M conversions/day; about 10.3B events/day, average 500 B serialized, 5x diurnal peak.
- **Assumption:** 10M campaigns and 50M ads exist; about 1M campaigns and 5M ads are active on a given day; one hot campaign can approach 1% of peak traffic.
- **Assumption:** 3-10% of delivered events are transport duplicates, 1-2% arrive more than one hour late, and out-of-order skew reaches 24 hours; bot/IVT rates vary by placement.
- **Constraint:** delivery is at-least-once. Duplicate event IDs and mobile retries are expected, so counting must be idempotent rather than transport-exactly-once.
- **Constraint:** raw events are retained 30-90 days; aggregates are hot for 13 months; finance requires a 7-year ledger (organizational policy assumption).
- **Constraint:** privacy requires consent flags, hashed identifiers and bounded deletion; applicable privacy regimes are organizational requirements, not legal conclusions drawn here.
- **Constraint (exactness):** a billing window is **closed** after a 24-hour late-event allowance. For a closed window, every unique event in the raw archive with event time inside the window is counted once, every post-close change is a ledgered adjustment, and raw-archive recomputation equals aggregate totals plus ledger; spend matches the applicable rate card to currency precision. This is an auditable contract, not a claim of zero data errors.
- **Target:** real-time aggregate freshness p95 at most 60 seconds; billing for UTC day D finalizes by 12:00 UTC on D+1; query, availability and cost targets are in section 3.

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Ingest impression, click and conversion events idempotently at high volume. | A valid batch receives 202 only after every accepted event is durably queued; per-event results include accepted, duplicate or rejected plus a stable event ID. |
| FR2 | P0 | Deduplicate repeated event IDs, click retries and conversion retries within defined windows. | Replaying a batch or event with the same canonical key never increases billable counts; distinct events from the same user still count separately. |
| FR3 | P0 | Aggregate counts and spend by campaign, ad and time window at minute, hour and day granularity. | For a closed window, aggregate query totals equal the deduplicated count computed from the raw archive; open windows expose a freshness and status label. |
| FR4 | P0 | Produce daily billing-grade totals, immutable exports and an adjustment ledger for finance. | A closed day's export carries counts, spend in USD, control totals and checksums; a rerun with the same run key is idempotent and totals tie to the ledger. |
| FR5 | P0 | Correct late and out-of-order events without silently rewriting closed results. | Events arriving within the 24-hour allowance update the window; later arrivals create visible adjustments that reconcile in the next export while prior exports remain reproducible. |
| FR6 | P0 | Classify and filter bot and click-fraud traffic, with reversible reclassification. | Raw, invalid and billable counts are separately queryable; each fraud decision cites a rule version; reapplied classifications generate ledger adjustments rather than deleting evidence. |
| FR7 | P1 | Support 13-month historical queries and admin reprocessing/backfill. | Queries over 13 months page through results with a cursor; an admin replay over a time range runs in dry-run and apply modes and reports a diff before changing a version. |
| FR8 | P1 | Enforce tenant access, producer quotas, consent and privacy deletion with audit. | A producer, advertiser or agency can read only its own data; a subject deletion or consent withdrawal is honored within the stated SLA, leaves billing aggregates intact, and is recorded with actor and reason. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Ingest API success (non-5xx) | 99.95% monthly | Producers buffer briefly, but prolonged ingest loss risks missing ad spend and late billing. |
| Availability | Query API success | 99.9% monthly; dashboards may show stale data with a banner | Query is an analytics convenience; ingest and billing correctness take priority. |
| Ingest latency | Acknowledged durable enqueue | p95 < 300 ms, p99 < 1 s at gateway after validation | Producers retry on timeout; slow acks multiply duplicates and buffer pressure. |
| Freshness | Watermark lag and dashboard freshness | Watermark lag p95 < 5 min; aggregate freshness p95 <= 60 s | Real-time dashboards need bounded staleness during normal conditions. |
| Query latency | Dashboard aggregates vs historical scans | p95 < 1.5 s (p99 < 3 s) for 1-day/hot windows; p95 < 5 s for 13-month hourly/day rollups | Interactive use tolerates seconds, not minutes; expensive scans must be guarded. |
| Throughput | Peak event ingestion; peak query serving | 600k events/s peak, provisioned 1M/s; 20k query QPS peak, provisioned 30k | 1B events/day averages about 11.6k/s; the 5x peak and headroom guide capacity. |
| Scalability | Growth headroom | 10x headroom without redesign; defined path to 100x via partitioning and tiering | Ad volume can grow well beyond current planning scale. |
| Durability | Acknowledged events; raw archive | No acknowledged event lost on one broker/AZ failure (replication); raw archive RPO <= 15 min | Kafka replication plus periodic object-store copy; raw is the replay source of truth. |
| Consistency and exactness | Closed billing window | Zero unexplained variance between raw recomputation, aggregates and ledger; open windows eventual within watermark allowance | Finance needs a defined closed-window contract with auditable adjustments, not premature precision. |
| Security and privacy | Encryption, tenant isolation, consent, hashing | TLS everywhere; KMS encryption at rest; all reads tenant-scoped; raw IP never stored plaintext; deletion within 30 days | Events carry device/session identifiers and drive money; leakage or tampering is high impact. |
| Disaster recovery | Region failure | Ingestion RTO 60 min, query RTO 4 h, archive RPO <= 15 min (assumption); acknowledged events replayed via second region if Kafka survives | Warm standby region and cross-region archive copy protect continuity; a 60-minute ingest outage is a declared risk. |
| Observability | Detection and traceability | Alerts within 5 min for lag, watermark stall, reconciliation break or DLQ spike; event/batch tracing to processing status | Silent undercounting is worse than a visible delay. |
| Cost efficiency | Blended cost per accepted event | Target < USD 1.00 per million accepted events at baseline volume | Unit cost must stay bounded as volume grows; raw storage and streaming compute dominate. |

## 4. Capacity Estimation

### Traffic and storage

| Item | Label | Calculation | Result |
|---|---|---|---|
| Events per day | Assumption | 10B impressions + 300M clicks + 20M conversions | 10.3B events/day |
| Average ingest rate | Derived | $10.3 \times 10^9 / 86{,}400$ | ~119k events/s |
| Peak ingest rate | Derived | 5x diurnal factor; provision 1M/s with 8x burst headroom | 600k events/s peak |
| Average ingest bandwidth | Derived | $119{,}000 \times 500$ B | ~60 MB/s (~0.5 Gbps) |
| Peak ingest bandwidth | Derived | $600{,}000 \times 500$ B | ~300 MB/s (~2.4 Gbps) |
| Internal fan-out bandwidth | Derived | 3x broker replication plus ~3x consumers, peak | ~14-20 Gbps across brokers |
| Raw event volume | Derived | 10.3B x 500 B | ~5.2 TB/day uncompressed |
| Kafka storage (7-day retention) | Derived | 5.2 TB x 7 days x 3 replicas, 2x broker compression, 30% headroom | ~70 TB physical |
| Raw archive (90 days) | Derived | 5.2 TB/day x 90 days, 4x Parquet/zstd compression | ~117 TB physical |
| Dedupe keys | Derived | 10.3B/day x 7 days x 40 B + clicks 300M x 14 days + conversions 20M x 30 days | ~3.1 TB |
| Hourly aggregates | Derived | (1M campaigns + 5M ads) x 24 rows/day x 200 B, 10x compression | ~3 GB/day; ~1.1 TB for 13 months |
| Minute aggregates | Derived | 1M campaigns x 1,440 minutes x 200 B for 48 h, 5x compression | ~115 GB hot |
| Dashboard query rate | Assumption | 20k dashboards x 10 tiles / 30 s refresh, 3-5x day peak | ~6.7k QPS average; provision 30k |
| Billing-close scan | Derived | ~1.3 TB compressed archive scan at 200 MB/s-1 GB/s | 1-2 h scan inside an 8 h job window |

### Retention and growth

| Data | Label | Retention | Rationale |
|---|---|---|---|
| Kafka raw and retry topics | Assumption | 7 days | Replay window for stream incidents and long operational backlogs |
| Dedupe keys | Assumption | 7 days events, 14 days clicks, 30 days conversions | Mobile retry behavior and delayed conversion callbacks |
| Raw archive | Assumption | 90 days | Billing disputes, audit and full recomputation |
| Minute/hour aggregates | Target | 48 h at minute detail, 13 months hourly/day | Real-time UX plus one-year trend queries |
| Billing ledger and exports | Assumption | 7 years | Finance and audit retention; aggregated data only |
| Fraud decisions | Assumption | 13 months | Invalid-traffic appeals and rule audits |

- **Assumption:** growth is 1.5x in one year and 1.5^5 ≈ 7.6x in five years (about 78B events/day); capacity is planned for 10x and the architecture has a described path to 100x.
- **Derived implication:** at 10x, average load is ~1.2M events/s and peak ~6M/s; Kafka partitions, Flink parallelism and OLAP shards scale out, while dedupe state (~31 TB) and 90-day raw archive (~1.2 PB compressed) become cost bottlenecks.
- **Derived implication:** at 60 MB/s average and 5.2 TB/day, neither the gateway nor a single Kafka cluster tier is the first limit; partition count, stream state and OLAP merge/query cost dominate the design.
- **Target:** retention is tiered rather than uniform — the 90-day archive exists for billing evidence, while minute detail expires after 48 hours.

## 5. API Design

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /v1/events:batch` | Producer API key plus HMAC signature; TLS | Upload up to 500 events or 1 MB per request; returns 202 after durable enqueue |
| `GET /v1/aggregates` | OIDC user token or service token, tenant-scoped role | Query counts and spend by campaign/ad/time range with filters and cursor pagination |
| `POST /v1/exports` | Billing role | Request a billing export for one UTC day; returns an export job |
| `GET /v1/exports/{export_id}` | Billing or finance role for the tenant | Poll status and obtain manifest or time-limited download links |
| `GET /v1/events/{event_id}` | Producer or admin, tenant-scoped | Inspect processing status: queued, deduped, invalidated, quarantined |
| `POST /v1/admin/reprocess` | Platform admin with approval reference | Request dry-run or applied replay for an event-time range and optional campaign filter |

### Ingest request and response

```http
POST /v1/events:batch
Authorization: Bearer pk_live_8f...
X-Timestamp: 1766386503
X-Signature: sha256=5d2c...
Idempotency-Key: batch-20261222-000341
Content-Type: application/json

{"batch_id":"b-7f3a","events":[{"event_id":"evt_01J...","event_type":"click","click_id":"clk_01H...","impression_id":"imp_01G...","campaign_id":"cmp_42","ad_id":"ad_9","occurred_at":"2026-12-22T10:15:03.120Z","session_id":"sess_7","device_token":"sha256:...","ip_hash":"hmac:...","consent":{"analytics":true},"properties":{"placement":"feed","rate_card_id":"rc_12","unit_price_usd":"0.0040"},"schema_version":3}]}
```

```json
HTTP/1.1 202 Accepted
{"batch_id":"b-7f3a","request_id":"8f2c...","results":[
  {"event_id":"evt_01J...","status":"queued"},
  {"event_id":"evt_01K...","status":"duplicate"},
  {"event_id":"evt_01M...","status":"rejected","code":"UNKNOWN_CAMPAIGN","retryable":false}]}
```

The signature covers method, path, timestamp and body, and timestamps older than five minutes are rejected. `Idempotency-Key` is required per batch; a retry with the same key and body returns the original 202 result, while reuse with a different body returns 409. Individual bad events are reported inside the accepted batch so one malformed row does not force a full retry; only batch-level structural failures return 4xx.

### Aggregate query and billing export

```http
GET /v1/aggregates?campaign_id=cmp_42&ad_id=ad_9&from=2026-12-22T00:00:00Z&to=2026-12-23T00:00:00Z&granularity=hour&metrics=impressions,clicks,conversions,spend_usd,invalid_clicks&group_by=ad_id&limit=1000&cursor=eyJ0Ijoi...
```

```json
{
  "granularity": "hour",
  "state": "provisional",
  "watermark": "2026-12-22T23:41:00Z",
  "freshness_seconds": 42,
  "rows": [
    {"event_hour": "2026-12-22T10:00:00Z", "ad_id": "ad_9", "impressions": 120034, "clicks": 4121, "conversions": 88, "invalid_clicks": 126, "spend_usd": "2060.550000"}
  ],
  "next_cursor": null
}
```

`state` is `provisional` until the window's watermark passes its close condition, then `final`; query responses always report the watermark used. Billing export requests name a UTC date and granularity, and exports include counts, spend in USD, adjustment references, row count and a SHA-256 manifest. Repeated requests for the same run key are idempotent; a re-opened window produces a new export version rather than overwriting the previous one.

### Errors, pagination and versioning

| Status | Code | Client action |
|---|---|---|
| 400 | `INVALID_JSON`, `QUERY_RANGE_TOO_WIDE` | Fix request or use coarser granularity or an async export |
| 401 / 403 | `UNAUTHENTICATED`, `BAD_SIGNATURE`, `TENANT_FORBIDDEN` | Fix credentials or scope; do not retry unchanged |
| 409 | `IDEMPOTENCY_KEY_REUSED`, `WINDOW_NOT_CLOSED`, `EXPORT_NOT_READY` | Wait, inspect current state, or use a new key for genuinely new work |
| 413 / 422 | `BATCH_TOO_LARGE`, `EVENT_SCHEMA_INVALID`, `CONSENT_REQUIRED` | Split the batch or correct events; per-event rejects do not require batch resend |
| 429 | `RATE_LIMITED` with `Retry-After` | Retry the whole batch with the same idempotency key and jitter |
| 503 | `UPSTREAM_UNAVAILABLE` | No 202 was returned; retry the same batch safely |

Cursors are opaque keyset tokens over `(time_bucket, group_key)` with a maximum page of 1,000 rows, so deep pagination does not scan from the beginning. Query ranges are capped by a scan guard and errors suggest a coarser granularity. APIs are versioned under `/v1`; fields evolve additively, event schemas are negotiated through `schema_version`, and deprecations get at least one quarter of dual-read support.

## 6. Data Model

### Event and identity

```json
{
  "event_id": "evt_01J...",
  "event_type": "click",
  "click_id": "clk_01H...",
  "impression_id": "imp_01G...",
  "conversion_id": null,
  "session_id": "sess_7",
  "campaign_id": "cmp_42",
  "ad_id": "ad_9",
  "advertiser_id": "adv_3",
  "occurred_at": "2026-12-22T10:15:03.120Z",
  "received_at": "2026-12-22T10:15:04.010Z",
  "device_token": "sha256:...",
  "ip_hash": "hmac-sha256:...",
  "consent": {"analytics": true},
  "properties": {"placement": "feed", "rate_card_id": "rc_12", "unit_price_usd": "0.0040"},
  "fraud": {"rule_version": "ivt-2026-12-01", "score": 0.91, "invalid": false},
  "schema_version": 3
}
```

`tenant_id` is derived server-side from the authenticated producer and is never trusted from the body. `event_id` is producer-assigned and immutable; `click_id` is the canonical click identity and is preserved across retries; `impression_id` links a click to the impression that produced it; `conversion_id` gives conversion idempotency. An impression may have many distinct clicks, and a click may have several distinct conversion events, each with its own conversion ID.

### Entities, stores and consistency

| Entity | Identity / key | Store and partitioning | Consistency requirement | Lifecycle |
|---|---|---|---|---|
| Raw events | `event_id`; stored by date, hour and campaign bucket | Kafka then immutable Parquet in object storage; archive partitioned by `dt/hour/bucket(campaign_id)` | At-least-once delivery; archive immutable | 90 days, then delete (subject to privacy deletion) |
| Dedupe keys | `(scope, key_hash)`: event, click or conversion | Durable KV/OLAP table keyed by hash; stream also keeps short-lived keyed state | Strong per key within a stream partition; TTL enforced | 7 / 14 / 30 days by scope |
| Minute/hour/day aggregates | `(tenant, campaign, ad, window, shard)` | ClickHouse-style columnar tables, monthly partitions, campaign-hash shards; 2 replicas | Idempotent upsert by window version; open windows eventual | Minute 48 h; hour/day 13 months |
| Billing ledger and runs | `ledger_id`; unique `(run_id, campaign, ad, window_start, metric, reason)` | Transactional database, partitioned by billing date | Linearizable per campaign window; append-only, compensating entries only | 7 years |
| Window closure state | `(billing_date, window_start, window_end)` | Transactional metadata table plus Flink checkpoints | Closed state monotonic; close recorded with watermark and run ID | 13 months |
| Consent and deletion state | Subject token hash | Control-plane database plus tombstone table | Read-your-writes for deletion jobs | Per policy; tombstones kept for audit window |
| Campaign/ad metadata | Campaign IDs from ad-serving | Cached reference table in control plane | Eventual; unknown campaigns go to validation quarantine | Follows source system |

The primary aggregate table records partial rows from salted hot-campaign shards; read paths sum shards for a window, and the billing close materializes a consolidated row. Example DDL:

```sql
CREATE TABLE agg_ad_hour (
  event_date Date,
  event_hour DateTime('UTC'),
  tenant_id String,
  campaign_id String,
  ad_id String,
  impressions UInt64,
  clicks UInt64,
  conversions UInt64,
  invalid_clicks UInt64,
  spend_usd Decimal(18, 6),
  shard UInt16,
  window_version UInt32,
  updated_at DateTime64(3)
)
ENGINE = ReplacingMergeTree(window_version)
PARTITION BY toYYYYMM(event_date)
ORDER BY (tenant_id, campaign_id, ad_id, event_hour, shard)
TTL event_date + INTERVAL 13 MONTH;
```

Duplicate delivery is resolved by the higher `window_version`; queries use `FINAL` semantics or `argMax` by version. The billing ledger is append-only:

```sql
CREATE TABLE billing_ledger (
  ledger_id BIGSERIAL PRIMARY KEY,
  run_id TEXT NOT NULL,
  billing_date DATE NOT NULL,
  tenant_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  ad_id TEXT NOT NULL DEFAULT '',
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  metric TEXT NOT NULL,
  delta NUMERIC(20, 6) NOT NULL,
  reason_code TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (run_id, campaign_id, ad_id, window_start, metric, reason_code)
);
```

A billing run records control totals (raw scanned, unique events, duplicates, invalid, adjustments) so exports can be checked against row sums and the source archive. `reason_code` distinguishes stream corrections, late events, fraud reclassification, reprocessing and independent reconciliation.

**Lifecycle and evolution.** Raw archive lifecycle is date-partitioned deletion; aggregates expire by TTL; the ledger is never deleted. Consent state and deletion tombstones override retention for subject-linked raw records, while aggregated financial totals without identifiers remain. Schema evolution is additive via a schema registry: producers dual-write during rollout, consumers tolerate unknown fields, and new required fields arrive with defaults before being required. Aggregate semantics (for example a new spend definition) are versioned into new columns/tables with dual-read and a backfill from the archive; raw events are not mutated. Consistency is eventual for dashboards and dedupe-assisted real-time counts, but monotonic per window via version numbers, while closed billing windows use ledger transactions and unique constraints.

## 7. High-Level Architecture

```mermaid
flowchart LR
    Producers["Ad-serving fleets and SDKs"] -->|"HTTPS signed batches"| Gateway["Event gateway"]
    Gateway -->|"acks=all append, 202 after durable write"| Raw["Kafka raw-events (campaign-bucketed)"]
    Raw -->|"stream consume"| Prep["Validation, enrichment and fraud scoring"]
    Prep -->|"scored events"| Dedupe["Dedupe filter (event, click and conversion keys)"]
    Prep -->|"rejected or unknown campaign"| DLQ["DLQ and quarantine"]
    Dedupe -->|"unique events"| Agg["Stream aggregator (event-time windows, watermarks)"]
    Dedupe -->|"invalid-traffic flags"| Agg
    Agg -->|"idempotent upsert"| OLAP["OLAP aggregate tables (minute, hour, day)"]
    Agg -->|"closed-window entries"| Ledger["Billing ledger and window state (Postgres)"]
    Agg -->|"post-close late side output"| Corrections["Correction stream"]
    Corrections --> Ledger
    Raw -->|"hourly sink"| Archive["Object-store raw archive (Parquet, 90 days)"]
    Archive -->|"batch read"| Recon["Replay and reconciliation jobs"]
    Recon -->|"versioned recompute"| OLAP
    Recon -->|"adjustments and control totals"| Ledger
    Ledger --> Export["Billing export and manifests"]
    OLAP --> Query["Query API and dashboards"]
    CP["Control plane: tenants, quotas, replay approvals"] -.-> Gateway
    CP -.-> Query
    CP -.-> Recon
    Monitor["Alerting and reconciliation monitors"] -.-> Agg
    Monitor -.-> Recon
```

### Component responsibilities

| Component | Responsibility |
|---|---|
| Event gateway | Auth, signature check, schema pre-check, batch idempotency, tenant quotas, append to Kafka with acks=all and return 202 only when replication succeeds |
| Raw event topic | Durable at-least-once buffer partitioned for parallel consumption; survives stream restarts and supports replay |
| Validation, enrichment and fraud scorer | Reject malformed/unknown-campaign events to DLQ, attach tenant, normalize time and currency, enrich metadata, apply versioned fraud rules |
| Dedupe filter | Keyed operator enforcing canonical event/click/conversion uniqueness; separates duplicates from invalid traffic; routes late events |
| Stream aggregator | Event-time windowing with watermarks, allowed lateness, partial sharded aggregates and post-close corrections |
| OLAP aggregate store | Stores minute/hour/day rollups, answers ad-hoc and historical queries, supports versioned upserts and TTL |
| Raw archive | Immutable Parquet copy of every accepted event for replay, audit and reconciliation |
| Billing ledger and window state | Records close state, adjustments, control totals and references; provides idempotent run keys |
| Query API and dashboards | Tenant-scoped aggregate reads, freshness/state labels, cursor pagination and query scan guards |
| Replay and reconciliation jobs | Independently recompute windows, compare with aggregates/ledger, produce diffs and adjustments, run admin backfills |
| Control plane | Tenancy, producer keys, quotas, campaign reference data, schema registry, replay approvals and feature flags |
| Alerting and monitors | Detect lag, watermark stalls, DLQ growth, reconciliation breaks, query and job SLO failures |

### Flows

1. **Ingest (sync request, async processing):** a producer sends a signed batch; the gateway validates identity and batch idempotency, appends to Kafka, and returns 202. The producer may retry safely with the same batch key and event IDs.
2. **Stream processing (async):** consumers validate and enrich, score fraud, dedupe by canonical key, then aggregate by event time. Operators checkpoint offsets and state together; side outputs capture late data and quarantine.
3. **Archive (async):** a Kafka sink writes Parquet partitions hourly to object storage and records manifests for lineage and reconciliation.
4. **Query (sync):** a dashboard or analyst calls the aggregate API; the API authorizes the tenant, chooses rollup tables, sums hot-campaign shards, attaches state and watermark, and pages with a cursor.
5. **Billing (async batch plus ledger):** after the 24-hour allowance, windows close; reconciliation reads the archive, recomputes deduped counts and spend under the recorded policy version, compares with OLAP and ledger, writes adjustments, and publishes a validated export.
6. **Replay (async admin):** an approved job reads archived ranges, runs the current or previous code version into a new aggregate version or ledger run, reports a diff, and only promotes after review.
7. **Slow path:** an event beyond the allowance produces a correction; poison events retry then quarantine; a fraud rule change reclassifies affected windows via a ledger adjustment. Dedupe or fraud flags never delete raw evidence.

Storage choices: Kafka for the durable replayable event log (see [Messaging & Async](hld-messaging.md)); object storage for cheap immutable archive; a columnar OLAP store (ClickHouse-style, with Druid as an alternative for fixed dashboards) for pre-aggregated high-cardinality reads; a transactional database for the billing ledger and control metadata; Flink-style RocksDB keyed state with incremental checkpoints for dedupe and windows; a small cache only for campaign metadata and repeated dashboard results (see [Databases & Storage](hld-databases.md), [CAP & Consistency](hld-cap-consistency.md)). Stream state and checkpoints are part of the durability story, not a cache of truth.

## 8. Component Deep Dives

### 8.1 Exactly-once counts, dedupe retention and fraud filtering

**Decision:** at-least-once transport with idempotent counting. Producers assign `event_id`; the canonical dedupe key is `event_id` for impressions, `click_id` for clicks with fallback to `event_id`, and `conversion_id` for conversions. The dedupe operator keys state by that key, so a retry landing on any partition converges to the same key group. Flink checkpoints align Kafka offsets with window and dedupe state; sinks are idempotent upserts keyed by window version and ledger entries use unique run constraints. On restore, offsets replay from the checkpoint and state suppresses already-counted keys, so replay cannot double-count.

**Dedupe retention:** in-stream state covers transport duplicates and the allowed-lateness window. Durable dedupe keys live beyond that so late and manual retries are caught: 7 days for impression event IDs, 14 days for clicks and 30 days for conversions, about 3.1 TB. Beyond those windows, duplicates are not silently deduped; reconciliation against the archive detects anomalies and uses canonical keys during recomputation. A Bloom filter or probabilistic distinct count is rejected for billing because false positives undercount money; it is acceptable only for real-time unique-reach approximations.

**Fraud and invalid traffic:** fraud scoring runs before aggregation, with versioned rules using app integrity/attestation, device-token velocity, click-to-impression timing anomalies, IP/ASN reputation, placement anomalies and consent state. Identifiers are hashed; raw IP is absent. The event carries score, rule version and invalid flag; aggregates split raw, invalid and billable counts. Fast in-stream rules catch obvious bots within seconds, while slower batch models may reclassify historical clicks. Reclassification emits a ledger adjustment for the affected windows and never removes raw evidence, so advertiser disputes remain auditable. The billing guarantee is "billable under the effective rule version," not "fraud is perfectly detected."

**Failure behavior:** dedupe-store unavailability degrades to in-stream duplicate suppression and marks affected windows for reconciliation; checkpoint restore replays without changing final counts; an erroneous rule or key change is rolled back by version, followed by a bounded reprocess and compensating ledger entries.

### 8.2 Event-time windows, watermarks, late events and backfill

**Decision:** aggregate by event time (`occurred_at`), not processing time, with a watermark derived per source partition from the minimum event time minus allowed out-of-orderness. Window boundaries are UTC minute, hour and day. The real-time path uses a 5-minute allowance; billing windows use 24 hours. Windows emit at watermark and may be updated within the allowance via higher window versions. After close, an arriving event goes to a late side output and creates a correction entry rather than mutating a final snapshot.

Idle or stalled partitions can hold a watermark hostage, so watermarks are advanced with bounded idleness handling and periodic heartbeats, and alerting reports per-partition watermark lag. Clock-skewed producers with timestamps far in the future are quarantined and flagged, while `received_at` remains available for operational analysis. A late-event storm after a network partition is expected behavior, not a correctness failure.

**Backfill:** replay reads archived Parquet for a window, applies the same deterministic key normalization, policy version and window logic, writes a new version, and compares old versus new totals before promotion. Dry-run reporting is required for admin jobs. Backfill jobs have their own quotas so they do not starve live ingestion or queries. The trade-off is more state and a 24-hour delay before billing finality in exchange for reproducible windows; pure processing-time windows are cheaper but would split events at arbitrary wall-clock boundaries.

### 8.3 Hot campaign skew and partitioning

**Decision:** counts are additive, so hot campaigns are split rather than treated as one key. Raw Kafka messages use a composite producer key of campaign ID plus a deterministic salt over ad/placement, spreading a hot campaign across partitions. The aggregator keys windows by `(campaign_id, ad_id, shard)` and emits partial rows; the query layer sums shards, and the close job consolidates. A single campaign approaching 1% of 600k events/s peak still lands as small per-shard traffic, while top campaigns cannot monopolize one consumer.

Partition skew is detected from per-partition lag and per-campaign rates; operators can widen the salt without changing event data. Salting works because no per-campaign transactional invariant is required until the close, which is a deliberate batch reconciliation point. The alternative — a dedicated hot-campaign pipeline with fan-out — reduces partial-row overhead but adds routing complexity and special cases; pure campaign-keyed partitioning fails at scale. Rebalances move partition ownership, but keyed state and offsets are checkpointed, and additive partials make reprocessing safe. At larger scale the same mechanism moves top tenants to dedicated clusters.

### 8.4 Real-time versus billing-grade counts, and Lambda versus Kappa

**Decision:** one streaming pipeline (Kappa-style) produces provisional real-time aggregates and closed-window data; an independent batch reconciliation over the raw archive is the billing check of record. The close job recomputes the day from archived events, applies the same dedupe canonicalization and recorded fraud policy version, compares to OLAP and ledger, and records any difference. Finance exports only closed, reconciled windows.

A Lambda architecture with a separate streaming and batch implementation gives two independent implementations but also two schemas, two dedupe semantics and permanent drift; a batch-only approach is precise but cannot serve live dashboards. The chosen split keeps one live semantics model while the batch recomputation acts as an independent oracle. The billing contract is: within a closed window, archive recomputation, aggregate totals and ledger entries agree; a discrepancy above zero for counts, or above currency rounding for spend, blocks export and pages the on-call owner. Late arrivals after close are not failures; they create ledgered adjustments in the next cycle. A rule or schema change is applied by version, and the old version's totals stay reproducible.

**Failure behavior:** a stream bug that undercounts is caught by reconciliation before export; tooling can replay the affected range into a corrected version with compensating ledger entries. A batch reconciliation bug is caught by the ledger control totals and a second dry-run implementation/sample; exports are versioned and never overwritten.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Counting semantics | At-least-once delivery plus idempotent dedupe and versioned upserts | Broker transactions end-to-end | Kafka transactions do not cover the OLAP sink or replays; dedupe keys make replay and late arrivals safe at acceptable state cost. |
| Deduplication | Canonical keys in stream and durable store with explicit TTLs | Bloom filters or approximate unique counts | Approximate distinct counts can undercount billable events; they are limited to non-billable reach metrics. |
| Windowing | Event-time windows with 24 h billing lateness and 5 min real-time lateness | Processing-time windows | Event time makes corrections reproducible; the cost is state and delayed finality. |
| Billing pipeline | Kappa stream plus independent batch reconciliation and ledger | Lambda with independently written batch and stream pipelines | Reuses one semantic definition and adds a batch oracle instead of maintaining two implementations. |
| Billing source | Closed ledger plus versioned exports | Bill directly from real-time tables | Real-time data is provisional and mutable; finance needs reproducible snapshots and adjustments. |
| Hot-campaign handling | Composite salted keys with additive partial aggregates | Campaign-only sharding or a dedicated hot pipeline | Additive counts tolerate splitting; dedicated routing is deferred until tenant size justifies it. |
| Fraud filtering | Versioned deterministic rules with reversible flags and ledger adjustments | Irreversible deletion of invalid events | Evidence and policy versions must survive appeals and billing restatements. |
| Raw retention | 90-day archive with replay | 30-day archive or no archive | Dispute and replay coverage justify storage; cost is controlled with compressed Parquet and lifecycle tiering. |

## 9. Distributed Systems Considerations

- **At-least-once and idempotency:** Kafka producers use acks=all with retries; consumers are idempotent by canonical key and versioned sink upserts. A duplicate on retry or replay changes no billable total.
- **Ordering:** ordering is guaranteed only per key within a partition. Duplicates of one event share the same key and converge; unrelated events may arrive out of order, so aggregation is by event time, not arrival order.
- **Watermarks and late data:** per-partition watermarks advance windows; allowed lateness determines what is an in-window update versus a post-close correction. Bounded idleness prevents a stalled partition from freezing every dashboard.
- **Checkpointing:** Flink-style checkpoints bind source offsets to dedupe/window state; savepoints support code upgrades and rollback. A checkpoint failure stops progress rather than risking silent double counting.
- **Partitioning and rebalance:** salted campaign keys spread hot keys; rebalances preserve correctness because state is checkpointed and partial aggregates are additive. Duplicate replay after rebalance is handled by dedupe.
- **Consistency model:** dashboards are eventually consistent and report freshness; per-window state is monotonic through versions; closed billing windows and ledger updates use transactional constraints. CAP trade-off is made explicit: ingest favors availability and partitions, billing favors consistency at close.
- **Backpressure:** Kafka lag absorbs bursts; consumers throttle or spill to a larger parallel job rather than dropping events. Gateway returns 503 when ISR replication cannot be met instead of acknowledging lost durability.
- **Retry, timeout and DLQ:** clients retry with idempotency keys and jitter; poison messages are quarantined after bounded retries with reason codes. DLQ growth is an alert, not a silent sink.
- **Replay:** raw archive plus Kafka retention are the replay sources; replay runs as a separately metered job with versioned output so live queries and billing are unaffected until promotion.
- **Clock skew:** timestamps come from producers but are bounded; future-skew events are quarantined, severe clock drift is a producer health signal, and close decisions use server watermarks plus received timestamps.
- **Schema evolution:** schema registry compatibility checks, additive fields, dual-write windows and versioned aggregate semantics prevent old/new producers and jobs from corrupting counts. This follows [Distributed Systems](hld-distributed-systems.md) and [CAP & Consistency](hld-cap-consistency.md) practices.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| Event gateway instance or AZ loss | 5xx and latency alerts, LB health checks | Producers retry; brief ingest errors | Healthy AZs absorb traffic; 503 when no durable path | Replace instances; retries with same keys | Duplicates possible; dedupe absorbs them, no acknowledged loss |
| Kafka broker/AZ failure | Under-replicated partitions, produce latency, ISR alerts | Brief 202 failures | Writes require remaining ISR; consumers keep running on surviving replicas | Leader election, replace broker; offsets continue | Acked events survive if min.insync.replicas was met; retries may duplicate |
| Kafka controller/metadata issue | Topic and partition availability alerts | Produce failures or lag | Data path may continue on existing partitions; control operations pause | Controller failover; operator intervention | No data loss; stale leadership can delay writes |
| Stream job crash or bad deploy | Checkpoint failures, watermark lag, error logs | Dashboards stale; billing delayed | Auto-restart; no downstream writes until checkpoint restored | Restore latest good checkpoint/savepoint; reprocess | At-least-once replay; idempotent sinks prevent double counts |
| Stream state corruption or wrong rule | Reconciliation break, diff between versions, shadow metric mismatch | Wrong counts would be visible or exported incorrectly | Freeze affected billing windows; keep queries labeled provisional | Roll back code/rule, replay range into new version, ledger adjustments | Closed totals may change only through ledgered adjustment |
| Dedupe store unavailable or corrupt | Lookup errors, duplicate ratio spike, dedupe SLO alert | Real-time duplicate counts may rise | In-stream state still suppresses short-term retries; affected windows flagged | Rebuild keys from stream/archive; reconcile and adjust | Temporary overcount in provisional views; closed totals repaired after verification |
| OLAP shard failure | Query errors, replica lag, merge errors | Dashboards partial or slow | Serve from replica or last known rollup with freshness warning; exports pause | Rebuild shard from archive replay; restore replicas | Aggregate store is derived and rebuildable; ledger remains authoritative for closed money |
| Cache failure | Miss rate and latency alert | Slower dashboards | Bypass cache to OLAP with lower rate limits | Restart or re-warm | No data loss; cache never source of truth |
| Query API outage | 5xx, timeout SLO burn | Dashboards unavailable | Static exports remain available; read replicas scale up | Roll back deploy, restart, fail over | No write-path impact; freshness may lag during recovery |
| Object storage unavailable or corrupt | Manifest/checksum failures, archive age alerts | Historical queries and replay impaired | Queries still served from OLAP; replay waits; billing close may hold | Restore from cross-region copy; re-sink Kafka; verify manifests | Raw archive has RPO <= 15 min; billing export waits rather than guesses |
| Network partition between zones/regions | Inter-zone latency/error alerts, watermark stalls | Ingest lag, query timeouts | Local processing continues where possible; producers retry | Heal network, drain lag, replay late events | Partitioned data may be late; dedupe and event-time correction apply |
| Control-plane failure | Auth/quota/config errors | New tenants/config changes blocked | Existing producer keys and cached config continue for a bounded grace period | Restore metadata DB failover; replay config | Replay approvals and deletion jobs pause; no billing corruption |
| Region outage | Regional health checks, cross-region replication lag | Ingest and query for that region unavailable | Fail over to warm standby; producers repoint; queries served from secondary region | Activate standby, restore from replicated Kafka/archive, replay gap | RPO <= 15 min for archive; acknowledged events still in regional Kafka if it survives; duplicates deduped |
| Billing export job failure | Job timeout, checksum/control-total mismatch | Finance report late | No partial export published; retry idempotently | Rerun same run key; investigate discrepancy; republish new version | Ledger uniqueness prevents duplicate entries; previous exports unchanged |

The durable source of truth is the replicated raw event log and its archive; aggregates are derived, and the ledger is the authoritative record of closed-window money. All repair paths are idempotent and reference run IDs.

## 11. Security & Compliance

- **Producer authentication:** TLS with mTLS or API keys; payload HMAC-SHA256 over timestamp, method, path and body; five-minute replay window and nonces. Gateway derives tenant identity from credentials, never from event JSON. See [Security](hld-security.md).
- **User authentication and authorization:** OIDC SSO for dashboards, RBAC for advertiser/agency/analyst/billing/admin roles, and tenant-scoped server-side filters on every aggregate and export query. Cross-tenant joins and admin replay require explicit elevated roles.
- **Tenant isolation:** tenant ID is part of aggregate keys and row-level guards; object-store prefixes and KMS key scopes separate tenants; replay and export jobs run with one tenant's scope. A missing tenant filter is a release-blocking test.
- **Encryption and keys:** TLS in transit, KMS encryption at rest for Kafka, object storage, OLAP and database; envelope encryption; per-region keys with rotation; secrets in a managed vault. Keys are not embedded in producers or dashboards.
- **PII minimization:** raw IP addresses never persist; store rotating-salt HMACs; hash device tokens; avoid name/email/username fields in events. Logs and traces carry batch/event identifiers, not raw identifiers. Consent flags are checked at ingestion and enforced in analytics use; billing aggregates retain no subject identifiers.
- **Deletion and retention:** subject deletion or consent withdrawal creates a tombstone and triggers bounded erasure/compaction in raw archive plus suppression of subject-level derived fields; aggregated billing totals without identifiers remain for financial records. The 30-day deletion SLA is a target and is audited. Retention jobs enforce 90-day raw and 13-month aggregate TTLs.
- **Fraud controls:** per-producer rate limits and quotas, signature failures, duplicate floods, future-dated events and abnormal bot rates are monitored; fraud rules are versioned and changes audited. Classification evidence uses hashed identifiers and restricted access. API access is logged with actor, tenant, query scope and export identifiers.
- **Audit and compliance posture:** append-only audit records for admin replays, exports, deletions, fraud-rule changes and key rotation. GDPR/CCPA-style obligations, data residency and contractual retention are treated as organizational requirements/assumptions to confirm with counsel, not assertions of legal compliance. Exports include manifests and checksums for financial audit.

## 12. Observability & Operations

| SLI | SLO / alert condition | What it catches |
|---|---|---|
| Ingest success and ack latency | 99.95% success; p95 ack < 300 ms; burn alerts over 5 and 60 min | Gateway, Kafka ISR and auth failures that cause producer retries |
| Kafka consumer lag and watermark lag | Lag < 5 min at p95; watermark lag < 5 min; page if > 15 min | Partition stalls, hot keys, idle-source watermark freezes and under-provisioned consumers |
| Aggregate freshness | p95 <= 60 s for minute/hour dashboards; labeled freshness in API | Pipeline delay visible to users before they complain |
| Dedupe and rejected-event rates | Duplicate ratio within 2x baseline; rejected spikes alert; per-code dashboards | Producer retry storms, schema regressions, bad campaigns, dedupe-store failures |
| Query latency and scan cost | p95 < 1.5 s hot, < 5 s historical; scan guard trips alert | Missing rollup, bad query patterns, shard imbalance and OLAP merge backlog |
| Billing close and recon breaks | Day closed by 12:00 UTC D+1; any nonzero count variance or rounding-exceeding spend variance pages | Stream bugs, late-event mishandling, fraud reclassification gaps, export errors |
| Job health | Checkpoint duration/failure, backfill and reconciliation job success | Savepoint restores, state growth and replay starvation |
| DLQ and quarantine | DLQ rate and oldest age alert within 5 min | Poison events, unknown campaigns, bad schema versions |

Structured logs carry `batch_id`, `event_id`, `run_id`, job ID and trace ID with reason codes, avoiding raw PII and campaign IDs as metric labels (campaign ID belongs in logs/traces because of cardinality). Metrics use bounded label sets: status, reason, partition, tenant tier. Distributed traces cover gateway-to-Kafka append, stream stages and query fan-out, sampled with head sampling and full trace retention for errors. Dashboards show ingest volume, lag by partition, watermark, dedupe ratio, fraud rate, aggregate freshness, query latency, OLAP scans, reconciliation variance and cost per million events. Runbooks cover lag drain, watermark stall, savepoint restore, dedupe-store outage, reconciliation break, DLQ replay, export rollback and privacy deletion. Deployments use canaries with shadow comparison of new aggregation code against current windows, feature flags for fraud rules/schema versions, and no-downtime savepoint upgrades; rollbacks restore both code and rule versions. Capacity checks use quarterly load tests at 2x current peak and partition/state headroom reports.

## 13. Cost Optimization

Cost drivers are raw archive storage and its replication, Kafka retention and cross-AZ replication traffic, stream CPU and checkpoint state I/O, OLAP storage/merge and query scans, dedupe state, and logging/trace volume. Illustrative unit costs are assumptions, not vendor quotes.

| Driver | Optimization | Trade-off |
|---|---|---|
| Raw archive | Parquet + zstd (4x), lifecycle tiering, 30-day impressions vs 90-day clicks/conversions option | Shorter impression retention reduces replay coverage and dispute evidence |
| Kafka | 7-day retention instead of indefinite, compression, tiered storage for old segments, right-sized partitions | Very old Kafka segments cost more than object storage; restore latency for deep replay |
| Stream compute | Keyed state with TTL, incremental checkpoints, batch batch-size tuning, reserved baseline capacity | Too-small checkpoints increase I/O; too-large batches raise latency and duplicate exposure |
| OLAP | Pre-aggregated rollups instead of raw-event scans, monthly TTL, compression, merge scheduling off-peak | Ad-hoc raw-exploration queries need a separate warehouse or sampling |
| Dedupe storage | Retention matched to retry windows; compact hashes; tier old keys to cold store | Longer retry horizons need archive-based reconciliation instead of instant dedupe |
| Query scans | Granularity/range guards, result cache, precomputed campaign rollups, read replicas | Caching can serve stale data unless freshness is labeled |
| Logs and traces | Structured fields, sampling, no raw identifiers, short debug retention | Reduced forensic depth; preserve full traces for errors |
| Batch compute | Spot/preemptible capacity for reconciliation and backfill outside the close window; reserved capacity for close jobs | Cost-saving preemption can delay non-urgent backfills |

At baseline, a 90-day compressed archive near 117 TB at an assumed USD 0.023 per GB-month is roughly 117,000 GB x USD 0.023, about USD 2,700 per month before replication; tightening impression retention to 30 days cuts the archive roughly in half because impressions dominate volume. Better use is to keep counts/spend aggregates and recompute from shorter raw retention when the dispute window allows. Avoid scanning raw events for dashboards: the OLAP rollups (about 1.1 TB for 13 months) serve trends, while raw scans are reserved for close and replay. The blended unit target is under USD 1.00 per million accepted events; any sampling is allowed only for non-billing exploratory metrics, never for billing counts.

## 14. Scalability & Evolution

At **10x** (~1.2M events/s average, ~6M/s peak), the first limits are Kafka partition count and broker storage, Flink checkpoint duration/state size, OLAP partition/merge pressure, dedupe-store capacity (~31 TB) and query fan-out. Scale by multiplying partitions and consumer groups, increasing salted shards for top campaigns, sharding OLAP by tenant/campaign hash, and moving from 7-day Kafka retention with tiered storage. The 90-day raw archive at 10x is about 1.2 PB compressed, so retention policy becomes the main cost decision. A dedicated regional cell per major tenant group keeps blast radius and metadata bounded.

At **100x** (~12M events/s average, ~60M/s peak), uniform raw retention becomes untenable (about 520 TB/day before compression), so the design needs edge pre-aggregation or verified partial counts for non-billable real-time metrics, tiered retention and sampling for dashboards, while billing retains sufficient raw evidence per policy. The architecture evolves into regional cells with local aggregation, a global rollup layer, dedicated clusters for the largest advertisers and a separate billing/close cluster so reconciliation does not compete with live queries. Top campaigns move from salted partitions to dedicated pipelines. Metadata (100M+ campaigns) requires sharded control-plane reads.

The next bottlenecks in order are: Kafka partition/consumer management and cross-AZ bandwidth, stream state and checkpoint time, OLAP merge/query cost at high cardinality, dedupe storage, and query fan-out. Growth path: adopt new regions via regional cells; add event types (viewability, video quartiles) as versioned schemas with additive aggregates; isolate tenants by tier; re-shard with versioned aggregate tables and dual-read; migrate/reprocess by archive backfill with dry-run diffs. Reliability budgets and cost per million events are reviewed quarterly against these steps.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 idempotent ingest | Event gateway, raw Kafka topic | Signed batches, `Idempotency-Key`, per-event IDs, acks=all, 202 after durable append | Event gateway or Kafka AZ loss | Load test at 1M events/s; chaos kill of gateway and broker; duplicate-rate metric |
| FR2 deduplication | Dedupe filter, durable dedupe store | Canonical event/click/conversion keys, keyed state, TTL keys, versioned upserts | Dedupe-store outage or corruption | Replay test with duplicated batches; dedupe ratio and count parity checks |
| FR3 windowed aggregates | Stream aggregator, OLAP aggregate tables | Event-time windows, watermarks, allowed lateness, sharded partial rollups | Stream job crash or state corruption | Window recomputation test; query-versus-archive parity job |
| FR4 billing-grade export | Window state, billing ledger, export service | 24 h close allowance, append-only ledger, unique run keys, checksums and control totals | Billing export job failure or stream bug | Reconciliation test with injected late events; closes by 12:00 UTC D+1 SLO; checksum audit |
| FR5 late and out-of-order correction | Stream aggregator, correction stream, ledger | Late side output, higher window versions, post-close adjustments, no silent overwrite | Watermark stall or late-event storm | Late-event injection of 24 h and 48 h; verify adjustment entries and reproducible exports |
| FR6 fraud filtering | Validation/enrichment/fraud scorer, dedupe, aggregates | Versioned rules, invalid flags, reversible reclassification, separate billable counts | Wrong fraud rule or job state corruption | Rule-version canary with shadow counts; reclassification replay and ledger check |
| FR7 history and replay | Raw archive, replay/reconciliation jobs, query API | Parquet archive, versioned recompute, dry-run diffs, cursor pagination and scan guards | Object storage outage or control-plane failure | 13-month query test; restore drill; dry-run/apply replay diff review gate |
| FR8 access, quota and deletion | Control plane, query API, gateway, deletion workflow | Producer auth, RBAC tenant filters, per-tenant quotas, consent gates, tombstones and audit | Control-plane failure or privacy deletion issue | Cross-tenant access tests; deletion SLA drill and audit-log review |
| NFR availability and latency | Gateway, Kafka, query API, OLAP | Multi-AZ replication, retries with idempotency, load shedding and SLO alerts | Gateway/AZ loss, query API outage | Monthly SLO report; chaos drills at peak; p95/p99 latency dashboards |
| NFR freshness and consistency | Stream aggregator, watermark monitors, ledger | 5 min real-time and 24 h billing watermarks, freshness labels, versioned corrections | Kafka partition lag, dedupe lag, watermark stall | Freshness SLO dashboard; recon-break alert; canary comparison against archive |
| NFR durability and DR | Kafka replication, object archive, regional standby, ledger backups | acks=all/min ISR, cross-region archive copy, savepoints, transactional ledger | Region outage, archive corruption | Regional failover drill (65 min RTO target); manifest checksum and restore tests |
| NFR security and privacy | Gateway auth, IAM, KMS, privacy deletion jobs, audit log | TLS/HMAC, least-privilege RBAC, hashed identifiers, consent flags, encryption scopes | Credential leak, tenant isolation bug, deletion failure | Security review gate; tenant isolation and deletion tests; key-rotation drill |
| NFR observability and cost | Monitors, dashboards, job metrics, cost reports | Per-partition lag/watermark/dedupe/recon metrics; sampling and lifecycle policies | Silent lag, DLQ growth, cost regression | Alert drills; monthly cost per million events review; capacity headroom check |

## 16. Interview Follow-Up Questions

1. **Trade-off: why not publish billing straight from the real-time stream?** Real-time counts are provisional: retries, late events and fraud reclassifications are still arriving, and sink idempotency does not make a mutable snapshot billable. The design waits for a 24-hour event-time allowance, closes windows, reconciles against the archive and records adjustments. If finance demanded earlier finality, the allowance would shrink, more events would become ledger adjustments, and the error budget for restatements would grow.

2. **Trade-off: 24-hour billing lateness versus sub-minute dashboards — could one window setting do both?** No; they serve different contracts. Dashboards accept eventual, provisional numbers and need a small watermark, while billing needs late data inside the window and a stable snapshot. Splitting the path lets real-time windows use a 5-minute allowance and billing windows use 24 hours; the cost is storing window state and a correction path.

3. **Production failure: a six-hour network partition isolates a region's stream job from Kafka and OLAP.** Producers elsewhere continue; the isolated job stalls, watermark lag rises and dashboards become stale but labeled. After healing, consumers resume from checkpoints, replay the backlog, late events enter the allowance or correction path, and a reconciliation pass checks closed windows. No manual merges are needed; the risk is missed checkpoints and a burst that temporarily overwhelms OLAP merges.

4. **Production failure: a bad deploy makes the dedupe operator hash keys with a new secret, so retries start double-counting.** Which alarms fire and how is it repaired? The duplicate ratio and per-window count parity jump; reconciliation against the archive and the shadow aggregate comparison flag a break. Billing close freezes, the old version is restored, the affected range is replay-produced into a corrected version, and compensating ledger entries replace the overcount. Any 202-acknowledged events remain in Kafka/archive, so no data is lost.

5. **What changes at 10x and 100x?** At 10x the main work is partition counts, salted hot-campaign shards, Flink parallelism/state and OLAP sharding; retention cost starts to bite. At 100x, uniform raw retention and one global cluster are no longer viable: regional cells, dedicated top-tenant clusters, edge/verified partial aggregation for non-billing freshness, separate close compute, and shorter/tiered raw retention with policy-based billing evidence.

6. **A privacy request deletes a user's events, but those events already contributed to 13-month aggregates and a billed invoice. How do you satisfy both?** Raw subject-linked records are tombstoned/erased through a bounded workflow, and any subject-level derived fields are suppressed; financial aggregates and ledger entries contain no subject identifiers, so billing totals stay intact. Aggregate re-computation uses policy-version snapshots; the deletion is audited. If a legal requirement demanded recomputation without the record, the policy version and adjustment ledger make the money impact explicit rather than silently changing invoices.

7. **How do you define "exact" billing when late events can arrive after the 24-hour window?** Exact means reproducible under a recorded policy: for each closed window, total billable events equal the deduplicated archive count per the effective rule version, no acknowledged event within the window is missing, and any later change appears as a ledger adjustment. It does not mean no event ever arrives late; it means the discrepancy is visible, bounded and auditable.

8. **A 30% cost cut is mandated. What do you cut first and what SLAs change?** Tier raw retention (impressions 30 days, clicks/conversions 90 days), enable object-lifecycle cold tiers, compress more aggressively, right-size Kafka retention with tiered storage, use spot capacity for non-urgent backfills and reserve only close/stream baselines, and cap exploratory query scans. These shorten deep-replay coverage and may delay non-urgent backfills, while ingest and billing SLOs stay fixed; sampling is strictly excluded from billable counts.
