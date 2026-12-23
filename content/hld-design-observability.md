# Real-World Design: Observability Platform (Metrics, Logs, Traces & Alerting)

A multi-tenant observability platform modeled on Datadog, Prometheus, and Grafana: services emit metrics, logs, and traces; teams query them, render dashboards, define alerts, and investigate incidents. The platform is the system of record for operational telemetry, so ingestion correctness, query freshness, and tenant isolation matter more than feature breadth.

## 1. Problem Statement, Actors & Scope

100k+ service instances across ~2,000 services produce millions of metric samples per second, terabytes of logs per day, and millions of trace spans, each with different retention, privacy, and access needs. Teams need fast metric queries for dashboards and alerts, full-text log search during incidents, trace lookup with waterfalls, and reliable notifications. The platform must absorb bursts without stalling agents, answer queries quickly over recent and historical data, and keep noisy neighbors from exhausting shared resources.

### Actors and stakeholders

- **Service teams and on-call SREs:** configure dashboards, alerts, and log/trace queries for their services.
- **Platform team:** operates ingestion, storage, query, alerting, and capacity planning.
- **Incident responders:** search logs, correlate metrics and traces, and silence known-noisy alerts.
- **Security and compliance:** control tenant access, PII handling, audit, and deletion.
- **Billing and quota admins:** meter usage, enforce quotas, and reconcile billing.
- **Alert recipients:** on-call rotations and chat/pager channels that receive notifications.

### Core use cases

- Ingest metric samples, log events, and trace spans from agents, OTLP, and remote-write clients.
- Query metrics and render dashboards by label selector and time range.
- Search logs by stream labels, structured fields, and body text with pagination.
- Find a trace by ID and inspect its span waterfall and attributes.
- Create, version, evaluate, and silence alert rules; deliver deduplicated notifications.
- Configure retention tiers and export usage for billing.
- Administer tenants, RBAC, quotas, and audit records.

### In scope

- Multi-tenant ingestion, storage, query, alerting, notification, retention/tiering, quota administration, usage metering, and audit.

### Out of scope

- Instrumenting application code and SDKs.
- Full SIEM/security analytics; we expose an export path only.
- Incident-management UI and postmortems.
- On-call scheduling product.
- Legal-hold log archival; we integrate with an external archive and treat it as downstream.

### Assumptions and constraints

- (Assumption) 100k active service instances across ~2,000 services in ~500 tenants and 3 regions.
- (Assumption) 10M active metric series; average 2M samples/s, peak 5M samples/s.
- (Assumption) 3 TB/day raw logs average (peak 5 TB/day); 2M emitted spans/s with tail sampling retaining 40k spans/s.
- (Target) 15k query QPS average, 50k QPS peak; metrics visible within 15s, logs and traces within 60s.
- (Target) Retention: metrics hot 15d, logs/traces hot 7d; warm tier to 90d; metrics and logs cold to 13 months.
- (Assumption) Growth 2x in 1 year and 10x in 5 years; 100x is a design-stress scenario.
- (Constraint) Client delivery is at-least-once only; duplicates are tolerated if idempotently deduplicated. High-cardinality labels, PII in logs, retention cost, and agent backpressure are first-class constraints.

## 2. Functional Requirements

- **FR1 (P0) — Ingest telemetry:** A tenant can submit metrics, logs, and traces with its identity; after a 2xx, accepted data is queryable within freshness targets, and a retried delivery does not create duplicate visible events. Acceptance is tenant-scoped and answers 429/4xx when quotas or schema rules fail.
- **FR2 (P0) — Query metrics:** A user can select series by label selector and time range, choose a query expression and step, and receive a typed result with partial-failure warnings. Dashboards render within the query SLO.
- **FR3 (P0) — Search logs:** A user can filter by tenant, time range, stream labels, and body text, with a bounded limit and a cursor to the next page; results are ordered deterministically and never cross tenant boundaries.
- **FR4 (P0) — Trace lookup and waterfall:** A user can fetch a trace by ID and receive all available spans, parent links, status, and duration; incomplete traces are marked as partial. Users can also search traces by service, operation, status, and latency.
- **FR5 (P0) — Alerting and notification:** A user can create, update, and delete alert rules, define a pending/firing duration, and silence a rule or label set. The platform evaluates rules, transitions state, and delivers notifications at least once without duplicate notifications for the same state change.
- **FR6 (P1) — Retention and tiering:** A tenant admin can set retention per signal within plan limits and request early deletion; expired or deleted data is no longer queryable and is physically reclaimed within a bounded window.
- **FR7 (P1) — Tenant administration, RBAC, and audit:** An admin can manage tenants, users, roles, and quotas; every mutation and access-control decision is auditable; exceeding a quota yields a rate-limit or cardinality error and a metric.
- **FR8 (P2) — Usage and billing export:** A billing admin can export per-tenant ingest, storage, and query usage for a billing period, reconcilable to accepted ingest within 1%.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Successful-request rate per signal | Ingest 99.95%, query 99.9%, alert evaluation 99.95% monthly | Ingest and alerting are on-call dependencies; query outages degrade investigation, not production. Achieved with multi-AZ replicas and degraded/partial reads. |
| Query latency | p50 / p95 / p99 | Metrics p50 ≤ 300 ms, p95 ≤ 1.5 s, p99 ≤ 5 s; logs p95 ≤ 2 s; trace-by-ID p95 ≤ 1 s (24 h range) | Dashboards need sub-second p50; incident searches tolerate seconds but must bound tail latency with query limits. |
| Ingestion freshness | Event-to-queryable p95 | Metrics 15 s, logs 60 s, traces 60 s | On-call diagnosis and 15 s alert steps require bounded visibility delay, not real-time. |
| Alert timeliness | Evaluation lag and notify p95 | Evaluation every 15 s; notification p95 ≤ 2 min after threshold | Repeated paging delays erode trust; lag bounds must be measured at the evaluator. |
| Throughput | Sustained and peak | 5M samples/s, 3 TB/day logs, 40k stored spans/s, 50k query QPS peak | Sized by Section 4; target must be met without accepting data loss on 2xx. |
| Scalability | Capacity headroom | 10x series and QPS via horizontal shard addition; 100x without protocol or API redesign | Growth is assumed; sharding and tenant cells must absorb it. |
| Durability | Accepted-write loss | RPO 0 within a region after 2xx; cross-region RPO ≤ 5 min; object durability ≥ 11 nines | Acknowledged telemetry is evidence for incidents and compliance; transient queue replication guarantees regional durability, object erasure coding long-term durability. |
| Consistency | Staleness, duplicates, rule updates | Per-shard snapshot queries; at-least-once ingestion with dedupe; rule and quota changes linearizable via version | Telemetry is append-only and tolerant of small staleness; control-plane changes must not race. |
| Security and privacy | Isolation and protection | 100% of tested queries tenant-isolated; PII redaction before storage; encryption in transit and at rest; least-privilege RBAC | Telemetry crosses trust boundaries and often contains sensitive payloads. |
| Disaster recovery | RTO / RPO | Single-region loss: RTO ≤ 1 h, RPO ≤ 5 min for ingest; metadata RTO ≤ 15 min, RPO 0; short-term queries degrade to cross-region | Regional loss is rare but must be rehearsed; control-plane data is small enough for synchronous replication. |
| Observability of the platform | Meta-SLIs and detection | 100% of critical paths emit SLIs; self-incident detected within 5 min; separate dependency monitoring | An observability platform must not be blind to its own failure. |
| Cost efficiency | Unit cost | Blended retention cost ≤ USD 0.05 per GB-month; infra cost growth ≤ 1.2x data growth | Telemetry volume is the largest controllable cost; quotas, tiering, and compression are product features. |
| Query efficiency | Work per query | Per-query scan limit and tenant concurrent-query limit enforced; cached queries do not hit storage | Prevents a few wide queries from monopolizing shared capacity. |

## 4. Capacity Estimation

| Item | Label | Calculation or value | Architectural implication |
|---|---|---|---|
| Emitting instances and gateways | Assumption | 100k instances, ~1 batch/10 s each = 10k batches/s | Gateways need ~10k concurrent streams/connections and must batch writes to the queue. |
| Active metric series | Assumption | 10M active series across 500 tenants | Series index must shard by tenant; global in-memory series map will not fit one process. |
| Metric sample rate | Target | 2M samples/s average, 5M samples/s peak | Queue and processors are sized at peak; ingest is partition-parallel. |
| Raw samples/day | Derived | $2 \times 10^6 \times 86{,}400 \approx 1.73 \times 10^{11}$ samples/day; peak is $4.32 \times 10^{11}$ | Compaction must process hundreds of billions of samples per day. |
| Compressed metric storage | Derived | ~2 bytes/sample → ~346 GB/day; plus ~15% index ≈ 400 GB/day | Two bytes/sample makes retention affordable; index overhead must be budgeted. |
| Metric retention footprint | Derived | Hot 15d × 3 replicas ≈ 18 TB; warm 90d single copy ≈ 36 TB; 13-month cold ≈ 146 TB | Non-trivial storage per year: tiering and downsampling are mandatory. |
| Log ingest | Assumption | 3 TB/day raw, 5 TB/day peak, 5:1 compression → 600 GB/day | Log pipeline is bandwidth- and index-CPU-bound, not storage-bound. |
| Log retention footprint | Derived | With ~15% index ≈ 690 GB/day; hot 7d × 2 replicas ≈ 9.7 TB; 90d ≈ 62 TB; 1y ≈ 252 TB | Logs dominate retention cost; broader sampling and cold-object lifecycle need policy. |
| Trace stored volume | Derived | 40k spans/s × 1 KB × 86,400 ≈ 3.46 TB/day raw, 4:1 compressed ≈ 0.86 TB/day; 7d × 2 ≈ 12 TB | Tail sampling before ingest is the main lever; full-fidelity indexing is too expensive. |
| Cardinality and index memory | Derived | 10M series × ~4 KB metadata/index ≈ 40 GB, with posting/HLL overhead ~1.5x ≈ 60 GB cluster-wide | Per-shard head memory must be capped; a single tenant must not exceed its shard share. |
| Ingest bandwidth | Derived | Metrics peak 5M × ~2.5 B ≈ 12.5 MB/s; logs average ~35 MB/s (peak ~58 MB/s); traces ~40 MB/s. The stated components sum to ≈ 80 MB/s average and ≈ 110 MB/s at the stated peaks; provision ~2.5–3 Gbps (~300 MB/s) per region for bursts, replication and headroom | Agents must compress and batch; provision for at least 10 Gbps regional network capacity to avoid coupling with tenant traffic |
| Query load | Target | 50k QPS peak × ~8 shard fan-out = 400k shard queries/s; 60% cache hit → ~160k backend queries/s | Query frontend cache and query limits are required; raw storage cannot serve 400k/s. |
| Growth | Derived | 1y: 2x; 5y: 10x (100M series, 50M samples/s, 30 TB/day logs, 500k QPS); 100x stress: 1B series, 500M samples/s, 300 TB/day logs | At 5y, raw retention would reach ~5 PB; 5-minute downsampling and better chunk encoding must limit growth to ~4x footprint. |

The current full-retention footprint is roughly 550 TB; multi-region replication of hot tiers and metadata is additional. This means the platform must be sharded by tenant and time, use object storage for immutable history, and enforce per-tenant quotas before ingestion so a single noisy tenant cannot exhaust a shared shard.

## 5. API Design

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/v1/write` | mTLS service cert + tenant claim | Prometheus-compatible remote write (protobuf, snappy) for metrics. |
| POST | `/otlp/v1/logs` | mTLS service cert + tenant claim | OTLP log export (HTTP/JSON and gRPC) with optional batch dedupe IDs. |
| POST | `/otlp/v1/traces` | mTLS service cert + tenant claim | OTLP trace export; server-side tail sampling may drop spans. |
| GET | `/api/v1/query_range` | OIDC/WIF JWT with tenant scope | Metric query with selector, time range, step, and limits. |
| POST | `/api/v1/logs/query` | OIDC JWT with tenant scope | Log search with selector, text filter, time range, limit, and cursor. |
| POST | `/api/v1/traces/search` | OIDC JWT with tenant scope | Trace search by service, operation, status, duration, time range. |
| GET | `/api/v1/traces/{trace_id}` | OIDC JWT with tenant scope | Trace lookup and waterfall. |
| GET/POST | `/api/v1/rules` | OIDC JWT (rules write role) | List and create alert rules. |
| PUT/DELETE | `/api/v1/rules/{rule_id}` | OIDC JWT + `If-Match` version | Update or delete a rule with optimistic concurrency. |
| POST | `/api/v1/silences` | OIDC JWT (on-call role) | Silence matching alerts for a bounded window. |
| GET/PUT | `/api/v1/tenants/{tenant_id}/quotas` | OIDC JWT (tenant admin) | Read or update series, ingest, query, and retention quotas. |
| GET | `/api/v1/usage` | OIDC JWT (billing role) | Export metered usage for a billing period with keyset pagination. |

Ingest requests carry tenant identity only from the authenticated certificate or gateway-issued token, never from an untrusted body field. Query clients use an OIDC JWT whose tenant and role scopes are bound to the request.

```http
POST /v1/write HTTP/1.1
Host: ingest.observability.internal
Content-Encoding: snappy
x-tenant-scope: acme-prod
x-dedupe-batch-id: 7f3a-2026-12-23T02:40:00Z
Content-Type: application/x-protobuf
```

Metrics query and a partial-failure response:

```http
GET /api/v1/query_range?match={service="checkout",env="prod"}&start=2026-12-23T02:00:00Z&end=2026-12-23T02:30:00Z&step=15s&limit=500
```

```json
{
  "status": "partial",
  "steps": 120,
  "series": [{"labels": {"service": "checkout", "env": "prod"}, "values": [[1766455200, 12]]}],
  "next_cursor": null,
  "warnings": [{"code": "PARTIAL_SHARDS", "detail": "2 of 48 shards timed out"}]
}
```

Log search request and alert rule creation:

```json
{
  "tenant": "acme-prod",
  "selector": "{service=\"checkout\",env=\"prod\"} |= \"timeout\"",
  "start": "2026-12-23T02:00:00Z",
  "end": "2026-12-23T02:30:00Z",
  "limit": 200,
  "cursor": "eyJ0IjoiMjAyNi0xMi0yM1QwMjoyMTowMFoiLCJzIjoyLCJpIjoiYWJjIn0"
}
```

```http
POST /api/v1/rules HTTP/1.1
Idempotency-Key: checkout-latency-p99-v7
Content-Type: application/json

{"name": "checkout p99 latency", "expr": "p99(http_request_duration_seconds{service=\"checkout\"}) > 1.5", "for": "5m", "labels": {"severity": "page"}, "notify": ["pager-oncall"]}
```

Trace response includes completeness: `{"trace_id":"...","spans":[...],"missing_shards":0,"partial":false}`. The trace lookup endpoint is read-only and keyed by trace ID; a long trace crossing a day boundary may initially return partial results.

| Status | Code | When |
|---|---|---|
| 400 | `INVALID_SELECTOR` / `INVALID_TIME_RANGE` | Malformed label selector, unparsable expression, or range > tenant maximum. |
| 401/403 | `UNAUTHENTICATED` / `FORBIDDEN_TENANT` | Missing/bad certificate or JWT, or cross-tenant access attempt. |
| 409 | `RULE_VERSION_CONFLICT` | `If-Match` does not match the current rule version. |
| 422 | `CARDINALITY_LIMIT` / `LABEL_LIMIT` | New series would exceed the tenant series quota or a label is disallowed. |
| 429 | `RATE_LIMITED` / `QUERY_CONCURRENCY_LIMIT` | Quota or backpressure exceeded; `Retry-After` is set. |
| 503 | `INGEST_BACKPRESSURE` | Queue or processor cannot accept safely; agent retries with jitter. |
| 504 | `DEADLINE_EXCEEDED` | Query deadline hit; partial results may still be returned with `status: "partial"`. |

Pagination uses an opaque keyset cursor containing the last sort key `(timestamp, shard, event_id)` so pages remain stable while new data arrives. Rule writes are idempotent for 24 h on `Idempotency-Key` and use `If-Match` for updates; ingestion retries reuse batch/event IDs. All APIs are versioned under `/v1`; additive fields do not bump the version.

## 6. Data Model

| Entity | Key and partition | Replication | Consistency | Lifecycle |
|---|---|---|---|---|
| Metric series metadata | `(tenant, series_hash)`; shard = hash(tenant, metric) | 3x per time shard | Linearizable within shard; series creation deduped by hash | TTL after 7 days without samples; recorded in audit for quota |
| TSDB blocks and index | `(tenant, time_block, shard)`; blocks immutable, sorted by time | 3x hot; erasure-coded object | Immutable blocks, snapshot reads; duplicates resolved at compaction | Hot 15d, downsampled after 30d, retention by tenant |
| Log events and chunks | `(tenant, day, hash(stream_labels) % N, event_id)` | 3x ingest, 2x hot, erasure-coded object | At-least-once; idempotent dedupe on event ID | Hot 7d, warm 90d, cold per tenant; deletion via tombstones |
| Trace spans | `(tenant, hash(trace_id), day, span_id)`; immutable day partitions | 2x hot, erasure-coded object | At-least-once; dedupe on `(tenant, span_id)` | 7d hot, 30d warm, tail-sampled on ingest |
| Alert rules | `(tenant, rule_id)`; versioned rows | Control DB, synchronous multi-AZ | Linearizable via version and `If-Match` | Retained while active plus 90d history |
| Alert state and evaluations | `(rule_id, labelset_hash)`; owned shard = hash(rule_id) | State store, 3x | At-least-once evaluation with idempotent transitions | State only while active; eval history 30d |
| Silences and notifications | `(tenant, silence_id)` and `(tenant, dedupe_key)` | 3x | Durable delivery with retries; at-least-once | Silences expire; delivery log 30d |
| Tenants and quotas | `(tenant_id, version)` | Control DB, synchronous multi-AZ | Linearizable control-plane writes; read replicas cached | Permanent with audit history |
| Dashboards and audit | `(tenant, dashboard_id)`; audit append-only | 3x, point-in-time backups | Dashboards versioned; audit append-only | Audit retained 1y minimum (assumption) |

```text
metric_samples(series_hash, ts) -> value
series_meta(series_hash) -> tenant, metric, canonical_labels, created_at, last_seen
log_event(tenant, day, shard, event_id) -> ts, labels, body, fields
span(tenant, day, shard, span_id) -> trace_id, parent_id, service, operation, start, duration, status, attrs
alert_rule(tenant, rule_id, version) -> expr, for_duration, labels, annotations, notify, enabled
alert_state(rule_id, labelset_hash) -> state, since, last_eval_ts, version
notification(tenant, dedupe_key) -> rule_id, state, attempts, delivered_at
tenant(tenant_id) -> plan, limits, retention_policy
```

**Sharding and replication.** Metrics shard by time block and hash(tenant, metric); logs by tenant/day/stream shard; spans by tenant and hash(trace_id) so a trace's waterfall usually lands on one shard. Tenants get isolated key prefixes, quotas, and (in the large-tenant case) dedicated shards. Hot data uses 3-way replication; immutable blocks use object erasure coding. **Consistency:** ingestion, logs, and spans are at-least-once and eventually visible; control-plane rows are linearizable; queries read a stable snapshot per shard and merge. **Dedupe:** agent-assigned batch IDs and event IDs are kept in a short-lived dedupe cache and also rechecked at compaction; metric duplicate samples for the same `(series_hash, ts)` resolve to the last accepted sample inside a 1-hour acceptance window, and late samples are either merged or rejected with a late-write counter. **Retention/deletion:** compaction drops expired blocks and tenant-prefix tombstones; object lifecycle rules reclaim cold storage; backups expire on the same schedule. **Schema evolution:** label keys, span attributes, and rule fields are additive; index v2 is dual-written while readers use a compatibility view; new derived fields are backfilled from object storage into a shadow block set; destructive changes are one-way with an audited migration.

## 7. High-Level Architecture

```mermaid
flowchart TB
  subgraph Emit["Emit"]
    AG["Agents and OTLP SDKs in 100k+ service instances"]
  end
  subgraph Ingest["Ingest path"]
    GW["Ingest gateway, mTLS, auth, quota, admission"]
    Q["Durable ingest queue, replicated partitions"]
    MP["Metrics stream processor"]
    LP["Log stream processor"]
    TP["Trace stream processor"]
  end
  subgraph Store["Storage"]
    HOT["TSDB hot shards, head plus 2h blocks"]
    LIDX["Log inverted index and columnar chunks"]
    TIDX["Trace span store and search index"]
    OBJ["Object storage, immutable blocks, erasure-coded"]
    COMP["Compactor and tiering workers"]
  end
  subgraph Read["Query path"]
    QF["Query frontend, split, merge, limits"]
    QC["Query cache, tenant-partitioned"]
    QR["Queriers, metric, log, trace"]
    UI["Dashboards, CLI, and API clients"]
  end
  subgraph Alert["Alerting"]
    AE["Alert evaluator, leased rule shards"]
    SD["Alert state store"]
    NM["Notification manager, dedupe and routing"]
    CH["Email, chat, and pager channels"]
  end
  subgraph CP["Control plane"]
    CTL["Tenant, RBAC, quota, and rule control plane"]
    AUD["Audit log"]
  end
  AG -->|"OTLP, remote write, mTLS, retry"| GW
  GW -->|"quorum ack"| Q
  Q -->|"async consume"| MP
  Q -->|"async consume"| LP
  Q -->|"async consume"| TP
  MP -->|"flush 2h blocks"| HOT
  LP -->|"index plus chunks"| LIDX
  TP -->|"spans"| TIDX
  HOT -->|"seal and upload"| OBJ
  LIDX -->|"seal"| OBJ
  TIDX -->|"seal"| OBJ
  OBJ -->|"merge older blocks"| COMP
  COMP -->|"merged, downsampled, retention"| OBJ
  UI -->|"HTTPS"| QF
  QF -->|"cache get/set"| QC
  QF -->|"fan-out"| QR
  QR -->|"recent"| HOT
  QR -->|"old"| OBJ
  QR -->|"log scan"| LIDX
  QR -->|"trace lookup"| TIDX
  AE -->|"range queries"| QF
  AE -->|"pending, firing, resolved"| SD
  AE -->|"notify events"| NM
  NM -->|"provider APIs"| CH
  CTL -->|"quotas, admission"| GW
  CTL -->|"auth, limits"| QF
  CTL -->|"rule assignments"| AE
  CTL -->|"audit"| AUD
```

**Responsibilities.** Agents batch and retry; the gateway authenticates, enforces quotas, rejects bad schemas, and writes to the queue; processors normalize, dedupe, and route to hot storage; compactors seal blocks, merge them, downsample, and apply retention; the query frontend handles authz, cost estimation, splitting, caching, and merge; queriers read hot and cold tiers; the alert evaluator owns leased rule shards; the notification manager groups, dedupes, retries, and routes; the control plane owns tenants, RBAC, quotas, and rules.

**Write path (sync at the gateway, async after).** (1) An agent sends a batch over TLS with certificate identity and tenant scope; (2) the gateway synchronously validates auth, quota tokens, series cardinality, and schema, then returns 4xx/429 or forwards; (3) the gateway appends to a durable queue partition and returns 2xx only after quorum acknowledgment (sync relative to the client); (4) processors consume asynchronously, dedupe by batch/event ID, and write metric heads, log chunks, and trace spans; (5) every 2 h a shard seals a block and uploads it to object storage; (6) compactors asynchronously merge, downsample, and enforce retention. On backpressure, the gateway returns 429/503 with `Retry-After`; agents retain their own short buffer and retry with jitter.

**Query path (sync).** (1) A dashboard or API client calls the frontend; (2) the frontend authorizes the tenant scope, validates the selector, estimates scan cost, and applies concurrency limits; (3) it splits the time range by shard, serves immutable windows from cache where possible, and fans out to queriers with a deadline; (4) queriers read hot blocks, object blocks, log index/chunks, or trace stores and return partials on timeout; (5) the frontend merges, orders, and returns results plus warnings and a cursor.

**Alert path (evaluation sync, delivery async).** (1) The control plane leases rule shards to evaluators; (2) each evaluator reloads rules at their version and evaluates every 15 s via the query frontend; (3) it writes pending/firing/resolved transitions to the state store with rule-version and labelset keys; (4) notification events are consumed asynchronously and grouped/deduped by `dedupe_key`, then retried per channel; (5) a silence suppresses delivery while state transitions remain visible.

**Storage and caching choices.** The durable partitioned queue absorbs bursts and decouples ingest from storage. The time-sharded hot store serves recent high-resolution data with low latency. Object storage gives cheap immutable history and can be re-read for cold queries and compaction. A label/term inverted index accelerates log and trace filtering but is not the source of truth. The trace store keys on trace ID for waterfalls with a secondary search index for discovery. The query cache holds short-TTL, tenant-scoped results for repeated dashboards and alert rules; immutable time windows safely have long TTLs, while "now" windows are not cached past their freshness bound. Metadata uses a relational store for ACID control-plane operations. See [Databases & Storage](hld-databases.md), [Caching](hld-caching.md), and [Messaging & Async](hld-messaging.md).

## 8. Component Deep Dives

### 8.1 High-cardinality control and tenant quotas

Cardinality is the dominant failure mode: a label with unbounded values (user ID, request ID, pod UID) turns one metric into millions of series, expanding head memory, postings indexes, and query fan-out. **Mechanics:** series are metered at admission by `(tenant, metric)` using per-window HyperLogLog sketches plus exact counters for active series; a tenant has soft and hard limits (default 1M active series, up to 10M by plan). New series over the hard limit are rejected with `CARDINALITY_LIMIT` while existing series continue; label count and length are bounded; known high-cardinality label names are blocked or hashed into a fixed low-cardinality bucket at ingestion. Each tenant is pinned to a shard set with per-shard memory and CPU budgets; the gateway and processors enforce token buckets for series, samples/s, log bytes/s, concurrent queries, and retention. Quota versions are pushed from the control plane and cached with version checks, so a stale gateway cannot exceed by more than one token window. **Failure:** a misconfigured deployment creates a cardinality bomb; admission rejects new series and the tenant sees errors plus a visible quota metric, agents back off instead of retrying into a stampede, and the blast radius stays inside that tenant's shard. **Alternatives:** accept everything (noisy neighbor kills all tenants), or silently drop over quota (data loss hidden from users). Rejection with a clear, retryable error and an explicit "over quota" dashboard is preferable; silent dropping is reserved for a bounded "best-effort overflow" tier if a tenant opts in. Queries also carry a cost check and maximum series/samples scanned, preventing an over-broad selector from bypassing ingest quotas.

### 8.2 Ingestion, TSDB blocks, and compaction

**Mechanics:** each metric shard owns a time-ordered head block with an in-memory series map, append-only chunks, and a write-ahead log; samples are accepted only within an out-of-order window (default 1 h). Every 2 h the head is sealed into an immutable block with a label postings index (label/value → sorted series IDs) and min/max time indexes; blocks are uploaded to object storage. The compactor merges 2 h blocks into 24 h then 7 d blocks, adds 5-minute downsampled series for long-range queries, rechecks dedupe keys, drops tombstones, and deletes blocks past tenant retention. WAL replay rebuilds the head after a crash; flush and compaction are idempotent because output block IDs derive from input sets and manifests are swapped atomically. **Failure:** if compaction falls behind, hot blocks stay longer, query latency rises, and object lifecycle deletes nothing early; the compactor exposes a lag SLI and is backpressured before it can delete an input before its output is verified. A corrupt block is checksummed, quarantined, and rebuilt from its inputs or the queue; if inputs are gone, the block is marked unavailable and queries return partial results with a warning. **Alternatives:** one mutable OLAP table (cheap SQL, but high write amplification and expensive label indexing at this scale) or direct object writes without a head (no recent-data index or dedupe). The block-compaction TSDB is chosen for write efficiency, cheap immutable scans, and simple retention. Log and trace chunks reuse the same immutable block lifecycle with their own indexes and cardinality caps: log streams have only low-cardinality labels, and trace attributes are stored as columns rather than indexed terms unless explicitly enabled.

### 8.3 Query fan-out, caching, and log search sampling

The query frontend splits a range by time block and shard, fans out to queriers, and merges partials. It bounds every query by maximum series, maximum samples scanned, maximum bytes, query timeout, and per-tenant concurrent-query tokens; cost estimates run before dispatch and reject expensive queries with 422 unless the caller raises a quota. Cache keys include `(tenant, canonical selector/expression, time range, step, shard set, schema version)`; immutable windows can be cached until retention removes the block, while the open "now" window has TTL ≤ 15 s. A cache is always tenant-keyed and never shared across tenants, because result rows contain tenant labels and sensitive values. The frontend splits caches across replicas so one hot dashboard does not pin one cache. **Log search:** stream labels and opt-in structured fields are indexed; the body is scanned with columnar min/max, bloom filters, and token acceleration, with index build only for fields tenants declare. This avoids indexing every token, which would multiply index size and privacy exposure. Tail sampling keeps all errors, slow traces, and a small baseline of successes; the sampling decision is recorded on the trace so queries can explain why data is missing. Queries return a sampling warning. **Alternatives:** full SIEM-grade indexing at ingest (expensive, higher PII exposure, slow writes) versus pure scan (fast ingest, slow broad searches); indexed labels/fields plus selective acceleration and scan fallback is the balanced choice. Sampling is the intentional trade-off: lower storage cost and query scan volume at the price of not seeing every rare event; tenants with compliance needs can opt into full-fidelity streams with higher quotas and costs.

### 8.4 Alerting correctness, dedupe, and noisy-alert control

Alert rules are evaluated by stateless workers that acquire a lease for a hash range of rules; leases expire, so a failed evaluator's rules move to another after the lease timeout. Each evaluation intentionally re-reads the rule version and queries a small aligned window; rule updates bump version and reject stale-version state writes. The state machine is `inactive → pending → firing → resolved`, with resolvable firing alerts and `for_duration` enforced on the evaluation clock; evaluation is at-least-once, so duplicate evaluations must be idempotent by `(rule_id, labelset_hash, evaluation_step, rule_version)`. If an evaluator crashes, the next owner reconstructs state from the store and the query window; missed steps are not backfilled into notifications unless they cross a threshold, which is why the evaluation window overlaps the previous step. **Dedupe:** notifications use a `dedupe_key = hash(tenant, rule_id, group_labels, state, window_start)`; the notification manager records attempts, suppresses already-delivered keys, groups bursts, and respects inhibition rules (a high-severity alert suppresses lower-severity derivations). Silences suppress delivery for matching labels but do not stop evaluation or state visibility, so responders can still see that an alert is firing. **Noise controls:** group_by labels, flap detection (require stable `for_duration`), inhibition, silence expiry, and an alert-quality dashboard (unactioned rate, flapping rate, time-to-ack). **Alternatives:** evaluate rules on the tenant's edge (low latency, but no global dedupe or central quota control) versus central evaluation (globally deduplicated, but needs state replication and lease failover). Central evaluation is chosen because multi-tenant dedupe and silencing are product requirements. Alerts represent state, not an event stream; at-least-once evaluation plus idempotent state transitions yields no duplicate pages, at the cost of rare missed evaluations surfaced by the evaluation-lag SLI.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Economy of scale storage | Sharded TSDB blocks plus tenant-keyed object storage | Single shared global TSDB | Per-tenant shards and quotas contain noisy neighbors; loses some capacity pooling. |
| High-cardinality handling | Admission-time meter, reject new series over quota | Accept all, or silently drop | Explicit rejection is debuggable and fair; rejected series are unavailable until the tenant fixes labels. |
| Log indexing | Index stream labels and opted-in fields, scan body with acceleration | Index every token like a SIEM | Cheaper ingest and smaller PII footprint; broad free-text search over old data can be slower. |
| Trace fidelity | Tail sampling keeps errors/slow traces plus baseline | Store all spans | Bounds cost and query volume; non-sampled successful rare traces may be absent. |
| Alerting ownership | Central leased evaluators with dedupe and state store | Per-tenant/local evaluation | Global silencing/inhibition and no duplicate pages; central path needs lease failover and quota control. |
| Query caching | Tenant-partitioned replicated cache with short "now" TTL | Direct storage reads | Cuts fan-out on dashboards; risks stale dashboards if TTL exceeds the freshness promise. |
| Ingestion semantics | Durable queue plus at-least-once processing and dedupe | Exactly-once pipeline | Exactly-once across storage and agent retries is impractical; dedupe is cheaper and bounded. |

## 9. Distributed Systems Considerations

- **At-least-once ingestion and dedupe:** agents may retry after unknown outcomes; the gateway acknowledges only after queue quorum, and processors dedupe by batch/event ID and metric `(series, timestamp)` inside a bounded window. Dedupe state is short-lived; re-accepting very old duplicates is prevented by the late-write window.
- **Ordering:** there is no global order. Metrics are ordered per series and time within a shard; logs and spans by timestamp at query merge. Out-of-order samples up to 1 h are merged; older samples get a late-write counter and query warnings. Query results use a deterministic keyset order independent of arrival order.
- **Partitioning and sharding:** metrics by tenant+metric+time, logs by tenant+day+stream shard, traces by tenant+trace_id hash. Trace-by-ID can cross day shards for long traces, so the query fans out and reports partials. Time-based shards let retention delete whole blocks.
- **Replication:** queue partitions replicate 3x with quorum acknowledgment; hot blocks 3x; object storage erasure-coded. Control-plane rows use synchronous multi-AZ replicas with a primary for writes. Replicas may lag; identity and quota reads use leases and version fenced caches.
- **Backpressure and agent retry:** the gateway returns 429/503 with `Retry-After`; agents keep a bounded disk buffer, retry with exponential backoff and jitter, and drop oldest low-priority data if their buffer overflows. The platform never blocks an application's request thread; SDKs use async send and bounded queues. Admission control sheds low-priority telemetry (samples, debug logs) before errors (traces for failures, audit). Processors use consumer lag and queue-depth signals to throttle consumption rather than accumulate unbounded work.
- **Clock skew:** agents timestamp events; the gateway records receive time and rejects timestamps too far in the future (clamped with a metric) and too far in the past. Alert evaluation uses platform evaluation time for windows and `for_duration`, not the agent clock, so skewed hosts cannot cause false firing or flapping.
- **Multi-region query:** regional frontends query local hot tiers, and historical object metadata is replicated so any region can answer from cold storage. On a regional outage, another region serves cold queries but may have stale "now" data up to the replication RPO; results include a region/freshness warning. Cross-region fan-out is avoided on the normal path to keep p99 bounded.
- **Tenant isolation:** enforced at every boundary—authentication scopes, per-tenant queue partitions, object prefixes, dedicated encryption keys where contracted, query plans that bind tenant predicates, and cache keys. A missing tenant predicate is a release-blocker test, not just a code review item.
- **Alert at-least-once vs state:** evaluation retries and duplicate deliveries are made safe with versioned state writes, `dedupe_key` notification records, and a state machine; the cost is that a delayed notification can arrive after the condition cleared, so deliveries carry the evaluation timestamp and current state.
- **Compaction vs availability:** compaction is idempotent and manifest-swapped; it runs with per-tenant fairness and stops before deleting inputs. A compactor backlog degrades query latency and retention timeliness, not correctness, because hot blocks still serve reads and object blocks accumulate.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior and recovery | Consistency caveat |
|---|---|---|---|---|
| Ingest gateway failure/AZ loss | Health checks, 5xx rate, connection resets | Agents retry with backoff; ingest lag rises | Load balancer removes failed zone; agents fail over to another gateway; agents replay buffers after restart | Accepted data remains durable in queue; unaccepted batches may be delayed or dropped if agent buffers fill |
| Durable queue partition/broker failure | Under-replicated partitions, produce latency, consumer lag | Temporarily no new writes for affected partitions | Leader election and replication recover; agents retry; low-priority shedding kicks in. Recovery is automatic within minutes | In-flight batches not acknowledged are retried, producing duplicates that dedupe absorbs |
| TSDB shard/DB failover | Query errors, replication lag, leader election | Recent metric queries partial or delayed | Replica promoted; WAL replays head; queries fan out to remaining shards and return partials | Leader failover may lose a small tail of unreplicated head writes; bounded by quorum ack |
| Object store outage | Read/write errors, checksum failures | Old-data queries and compaction fail; ingestion continues into hot tier | Retain sealed blocks locally, back off uploads, retry compaction; queries fall back to hot only | Durability of unuploaded blocks depends on local replication until upload catches up |
| Query cache failure | Cache miss surge, timeout errors | Query latency rises; no data loss | Frontend bypasses cache and enforces lower query caps to protect storage | Stale cache entries are avoided by tenant keys; misses are always safe |
| Query frontend/querier failure | p99 latency, partial warnings, error rate | Some queries fail or return partial ranges | Retry other replica; reduce fan-out; alerts return "unknown" rather than false resolved | Partial results are marked; alert state retains last known state |
| Alert evaluator failure | Lease expiry, evaluation lag, stale state | Alerts fire late; silences still honored | Backup evaluator acquires lease and rebuilds state from store; no automatic catch-up notifications | At-least-once state transitions can duplicate an evaluation, but notification dedupe absorbs it |
| Notification provider failure | Delivery errors, retry queue depth | Pages/chat messages delayed or missing | Retry with backoff, fail over provider, surface an alert on its own delivery SLI; manual replay available | At-least-once delivery means an alert may page twice if the provider accepted but did not confirm |
| Network partition | Split-brain signals, cross-AZ timeouts | Regional ingestion/query degradation; notifications delayed | Quorum-based replication prevents split-brain writes; frontends serve local/partial data with warnings; retries reconnect | Minority partitions reject writes rather than diverge; some clients must buffer |
| AZ failure | Zone health and SLO burn | Brief ingest errors, query partials; no data loss under quorum | Multi-AZ replicas absorb traffic; shards rebalance; capacity headroom must cover surviving AZ | In-flight ack semantics depend on quorum placement; verify by drill |
| Regional outage | Global health, agents' regional failover | Region-local ingest unavailable; queries stale or served cross-region | Agents fail over to another region or buffer; cold queries served from replicated object metadata; data reconciles after recovery | Cross-region RPO ≤ 5 min; query freshness warnings; duplicate replay deduped |
| Data corruption or bad deploy | Checksum failures, query mismatches, canary regression | Wrong or missing results; alert misfires | Quarantine blocks, rebuild from replicas/input blocks, roll back via feature flag and deploy history; replay from queue; validate quarantine set | Repaired blocks replace atomically by manifest; inconsistent queries during repair are flagged partial |
| Reservation/reconciliation mismatch | Billing reconciliation diff | Incorrect usage or quota decisions | Recompute from ingest receipts and object manifests; issue credits; correct quota versions | Usage is eventually consistent; billing runs only after reconciliation |

Recovery always starts from the durable source of truth: the replicated queue for in-flight events, immutable object blocks for history, and the control-plane database with backups for metadata. Repairs are idempotent and versioned so a replay cannot double-count accepted events.

## 11. Security & Compliance

- **Authentication and authorization:** ingestion uses mutual TLS with per-service certificates bound to a tenant claim; UI/API uses OIDC/WIF JWTs with tenant and role scopes. RBAC grants viewer, editor, alert-admin, tenant-admin, billing, and security-auditor roles; query results and mutations are authorized in the gateway/frontend against the tenant and role, not just in the UI.
- **Tenant isolation:** queue partitions, storage prefixes, encryption keys, caches, quotas, and query plans are tenant-scoped. Cross-tenant query attempts return 403 and raise a security audit event. Large or regulated tenants can have dedicated shards/keys.
- **PII in logs:** agents and SDKs apply allowlist/denylist field policies and redact known secret/PII patterns before sending; the gateway applies a second redaction pass and rejects events over the tenant's field policy. Tenants can mark sensitive fields for column-level access control. Raw unredacted payloads are not indexed by default, and log access is audited. Platform logs themselves must not contain telemetry bodies.
- **Encryption and keys:** TLS 1.2+/1.3 in transit, mTLS between services, encryption at rest for queues, hot stores, and object storage; envelope encryption with KMS and optional per-tenant data keys. Key rotation is automated; key access is audited. Secrets for notification providers live in the identity/secrets service, not in rule definitions.
- **Audit and compliance:** all rule, silence, quota, RBAC, export, and deletion mutations append to an immutable audit log with actor, tenant, timestamp, and before/after hash. We assume organizational requirements of SOC 2 and GDPR-like deletion; those are assumptions until legal confirms, and we do not claim certification. Retention is configurable inside plan bounds; deletion requests create tombstones, skip future ingestion, and physically reclaim blocks/object keys within 24 h, with backup expiry on the same schedule.
- **Abuse controls:** per-tenant ingestion/series/query quotas, selector complexity and scan limits, prohibited-label admission, notification rate limiting, and per-IP/tenant login throttling protect capacity. Log payloads are never executed or interpreted; notification routing sanitizes provider formats to prevent injection. SIEM/security analytics is out of scope, but the audit stream and log export are available to the security team.

## 12. Observability & Operations

**SLIs and SLOs.** Platform self-monitoring covers ingest acceptance latency by signal, event-to-queryable freshness, gateway 5xx/429 rate, queue depth and consumer lag, query availability and p95/p99, query partial-result rate, compaction lag, alert evaluation lag, notification delivery latency/failure rate, and accepted-write loss (reconciliation between queue acknowledgments and stored object blocks). Error budgets trigger paging on burn rate; examples: ingest acceptance p95 > 5 s for 5 min, freshness p95 > 60 s (metrics) or 5 min (logs), query error budget 50% consumed in 1 h, eval lag > 60 s, notification failure > 1% for 10 min. A meta-monitoring deployment with independent storage and alerting runs in a separate failure domain so a platform incident cannot silence its own pages.

**Instrumentation.** Platform traces use request/job correlation IDs across gateway, processors, queriers, evaluators, and notifier; metric dimensions are bounded to service, signal, region, shard, tenant class (not tenant ID by default), status class, and stage. Tenant ID appears only in pre-aggregated per-tenant usage and admission metrics, not in high-cardinality request labels. Logs for the platform are structured, sampled, and stripped of telemetry bodies; pager-worthy events carry correlation IDs and runbook links. Audit and security events are separate from operational logs.

**Operations.** Dashboards show ingest lag, quota rejections, queue lag, compaction lag, hot/cold query share, cache hit ratio, alert eval lag, and top-N expensive queries (bounded labels). Runbooks cover queue backlog, shard hot spots, compaction stall, object-store errors, alert storms, and tenant isolation incidents. Deploy with canary shards/tenants, versioned rules, feature flags for sampling changes, and automatic rollback on SLO-burn regression. Capacity checks include queue headroom, shard memory vs series limit, object lifecycle catches, and regional failover drills; a monthly failure drill must include an AZ take-out and a notification provider outage. Routine tasks also include index rebuild verification, backup restore tests, and quota version audits.

## 13. Cost Optimization

**Drivers.** Log bytes and their index dominate retained storage; metric chunk count and cardinality dominate hot memory and compaction CPU; trace retention and full-span storage add cost; query fan-out and repeated dashboard refreshes consume compute; data transfer between regions and to notification providers is secondary. The cost model is monitored per tenant and per signal, and chargeback uses measured ingest/storage/query usage.

**Levers.** Tier hot to object storage on schedules (metrics 15 d, logs 7 d, traces 7 d), downsample metrics older than 30 d to 5-minute resolution, use stronger compression for cold chunks, sample traces and high-volume logs at ingest with error/slow-tail preservation, cap cardinality with quotas, and set object lifecycle to delete expired tombstones. The query frontend caches dashboard results and refuses unbounded scans, protecting compute. Compaction runs on spot/batch capacity with a bounded schedule so it uses idle time without raising query tails. Long-lived alerts are evaluated from cacheable short-range queries; dashboards use precomputed rollups where possible. Billing and quota dashboards expose per-tenant unit cost so tenants can see the price of a high-cardinality label or a 90-day debug log stream.

**Unit economics (illustrative, assumptions).** At ~550 TB retained, object storage at roughly USD 0.02 per GB-month is about USD 11k/month, while the hot 3x replica tiers are the larger SSD cost; index size and compaction CPU are budgeted at roughly 25–35% of total compute. Per accepted million metric samples, the target is ≤ USD 0.02 in storage plus processing, and the blended retention target is ≤ USD 0.05 per GB-month. Trade-offs are explicit: more sampling lowers cost but reduces rare-event visibility; cheaper cold storage raises query latency; stronger compression saves storage but costs CPU and can slow search. The default policy favors keeping all errors and a baseline sample of success while relaxing fidelity for bulk debug telemetry.

## 14. Scalability & Evolution

**At 10x** (100M active series, 50M samples/s, 30 TB/day logs, 500k query QPS): add shards and gateways horizontally; partition by more time buckets; divide the compactor into per-tenant-fair pools; run separate log clusters so scan-heavy search does not compete with metric ingestion; interleave tenants across shards to avoid hot partitions; increase query cache replication and lower default fan-out per query through block-level pre-aggregation. Metadata control plane moves from a single primary to tenant-partitioned databases before 10x; series index memory per shard must stay bounded by splitting hot shards earlier. The first bottleneck is likely metadata/series index and compactor lag, followed by query fan-out.

**At 100x** (1B series, 500M samples/s, 300 TB/day logs, 5M QPS): the single logical cluster no longer fits. Move to cells sized for a few large tenants or a tenant cohort, each with its own ingest, storage, query, and alerting paths, and a global routing/control plane that can query across cells only through asynchronous aggregation. Default trace/log sampling becomes more aggressive, long-range queries federate into precomputed rollups, and tenants get regional data residency cells. Cross-cell alert evaluation must avoid correlating across cells in real time. This trade-off accepts eventual/cross-cell query semantics and more operational units to keep failure domains and blast radii independent.

**Growth path.** Re-shard by adding time buckets and tenant cells without rewriting protocols; migrate series by dual-writing to new shard layouts and reading both during a bounded window; rebuild indexes offline from object storage and switch via manifest; add regions by replicating control metadata and object metadata, then enabling local hot ingest. Materialized rollups and tenant-specific retention are additive, versioned features. Migration/backfill jobs run with throttles and verified checksums; old blocks remain readable until the new index is proven.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 ingest metrics/logs/traces | Ingest gateway, durable queue, stream processors | mTLS tenant auth, token-bucket quotas, quorum queue ack, WAL replay, dedupe IDs | Gateway failure/AZ loss; queue failure; corruption | Load test at 5M samples/s; agent retry drill; dedupe injection test |
| FR2 metric query and dashboards | Query frontend, query cache, TSDB queriers | Selector + time-range split, fan-out with deadlines, cost limits, partial-result merge | Query frontend failure; TSDB failover; cache failure | Query benchmark at 50k QPS; partial-warning check under shard timeout |
| FR3 log search and pagination | Log stream processor, log index/chunks, queriers | Low-card stream-label index, field index, scan acceleration, keyset cursor | Object store outage; querier failure, corruption | Tenant-isolation query tests; cursor stability test; p95 benchmark |
| FR4 trace lookup and waterfall | Trace processor, trace store, queriers | Partition by trace_id hash, completeness tracking, search index | Regional/AZ outage; partial store corruption | Trace completeness test; 24 h trace lookup latency check |
| FR5 alert rules, silences, notifications | Alert evaluator, state store, notification manager | Leased rule shards, versioned state transitions, dedupe keys, grouping/inhibition | Evaluator failure; notification provider failure; alert storm | Rule-version conflict test; duplicate-pager drill; silence suppression test |
| FR6 retention and deletion | Compactor and tiering workers, object lifecycle | Retention policies, tombstones, downsample, manifest-swapped block deletion | Compactor backlog; object-store outage; corruption | Retention audit; deletion request drill; restore/expiry verification |
| FR7 quotas, RBAC, audit | Control plane, gateway/frontend admission | Versioned quotas, RBAC scopes, audit append, 429/422 behavior | Bad deploy; quota mismatch; partition | Adversarial cardinality test; RBAC matrix test; audit completeness review |
| NFR freshness and throughput | Queue, processors, hot stores | Peak-sized partitions, batching, backpressure, consumer-lag SLOs | Queue failure; processor lag | Burst test with peak traffic; freshness monitoring over 7 days |
| NFR query latency | Query frontend and cache | Pre-dispatch cost estimate, cache with TTL by window, bounded fan-out | Cache failure; hot shard | p50/p95/p99 SLO benchmark; cache-bypass failover test |
| NFR durability and DR | Replicated queue, object storage, control DB | Quorum acks, erasure-coded objects, metadata backups, cross-region RPO | Regional outage; corruption; object storage failure | Regional failover drill; accepted-write reconciliation; backup restore |
| NFR tenant isolation and privacy | Gateway, query frontend, storage prefixes, cache | Tenant-bound credentials, query tenant predicates, partition keys, cache keys, redaction | Cross-tenant query attempt; PII incident | Pen-test/release gate; cross-tenant negative tests; redaction sampling audit |
| NFR cost efficiency | Quotas, tiering, compaction, sampling, query cache | Per-tenant quotas, hot-to-cold lifecycle, 5-minute downsampling, tail sampling, cache | Compactor backlog; quota bypass; cost regression | Monthly unit-cost report; retention footprint review; sampling budget review |
| NFR self-observability | Meta-monitoring, SLI pipeline, audit | Separate failure domain, burn-rate alerts, queue/compaction/eval lag metrics | Platform outage masking itself; bad deploy | Independent meta-cluster test; alert storm drill; canary rollback test |

## 16. Interview Follow-Up Questions

**1. What breaks first at 10x, and what would you change?**
Series metadata and index memory per shard, then compactor lag, then query fan-out. Split shards earlier, move metadata to tenant-partitioned stores, separate log clusters, and lower default fan-out using block-level pre-aggregation. Push sampling and downsampling defaults up before adding capacity, because raw retention grows linearly while query value is often in rollups.

**2. How do you keep high-cardinality labels from taking down other tenants?**
Meter active series per tenant/metric at admission, charge series creation, reject new series over hard limits with a clear error, pin tenants to shard budgets, and block/hash known unbounded labels. A query cost limit stops over-broad reads. The trade-off is rejecting a metric that might be useful; the tenant fixes labels or buys a higher quota.

**3. Should alerting be per-tenant/local or centralized? What do you give up?**
Central leased evaluation gives global dedupe, inhibition, and a single silence/state view; it costs lease complexity and failover latency. Local evaluation lowers latency and failure coupling but makes multi-tenant dedupe and query quotas harder. I would keep evaluation central but make the notification path regional so a control-plane outage does not block pages.

**4. Why not index every log token like a SIEM?**
Full indexing multiplies storage and PII exposure and slows ingest. Indexing low-card labels and opted-in fields, with columnar scans and acceleration, covers incident searches; broad historical free-text search is slower. If a tenant needs SIEM semantics, it buys a dedicated full-index tier.

**5. A tenant's cardinality bomb starts retry-storming—what happens?**
Admission rejects new series with 429 and a quota metric; agents back off with jitter and a bounded buffer; the tenant's shard stays protected. Existing series keep working. If rejection is too aggressive, check that quota versions propagated; a stale gateway can over-admit for one token window. This is a production failure I have seen during bad label pushes.

**6. Compaction falls behind after a quarterly traffic spike—what are the symptoms and repair?**
Hot blocks accumulate, old data is served from hot tier, query latency and storage cost rise, and retention timeliness slips. Alerts on compaction lag fire. Repair: add compactor workers per tenant-fair pool, throttle ingest for the lowest-priority data, and never delete inputs before the output manifest is verified. If a shard is corrupted, quarantine and rebuild from replicas.

**7. A region fails during an incident—how do queries and paging behave?**
Ingest agents fail over or buffer, with up to the cross-region RPO of data at risk. Queries in another region can read replicated cold metadata; recent hot data may be stale or partial and results carry a warning. Alert evaluators in the surviving region acquire leases; notifications already queued retry. The failure mode I would rehearse is a split where some agents keep writing to the failed region and buffer longer than their disk allows.

**8. Cost must drop 40% without losing error visibility—what do you cut first?**
Cut bulk success logs and traces via tail sampling, shorten warm retention on debug streams, downsample metrics older than 30 days, and increase cold compression. Keep error/slow traces, alert-relevant metrics, and security audit logs at full fidelity. Increase query cache TTL only for immutable windows; never cache "now" past the freshness bound. This is the central trade-off: the cheapest bytes are the ones you never store, but the wrong sampling policy blinds the next incident.
