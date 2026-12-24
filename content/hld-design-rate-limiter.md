# Real-World Design: Distributed Rate Limiter (Cloudflare / Stripe)

## 1. Problem Statement, Actors & Scope

Cloudflare and Stripe-class platforms expose APIs on behalf of many tenants, and every request crosses a fleet of gateways. A single client, IP, API key, or tenant can exhaust shared capacity, brute-force credentials, scrape data, or cause a retry storm. The limiter must enforce per-tenant quotas across all gateways with low overhead, while still keeping login, payment, and security endpoints protected when the quota state cannot be verified.

The hard part is not the counter math; it is the agreement between thousands of independent gateways, an ephemeral shared state store, conflicting latency and accuracy expectations, and a rule control plane that administrators can change safely. For single-process class design and runnable implementations of the underlying algorithms, see [LLD: Rate Limiter](lld-rate-limiter.md).

### Actors and stakeholders

- **End users and clients**: web, mobile, and partner integrations that consume quota and react to 429 responses.
- **Tenant administrators, support, and auditors**: configure quotas for their own users, API keys, routes, and regions; support is read-only; compliance needs an immutable change trail.
- **Platform SRE / on-call**: operate the gateway fleet, the quota state, and fail-open/fail-closed decisions.
- **Security and trust-and-safety teams**: set login, payment, and abuse limits, and investigate attacks.
- **Downstream service owners**: rely on the limiter for isolation and predictable load.

### Core use cases

- An anonymous request to a public read endpoint is limited by trusted client IP.
- An authenticated or partner request is limited by user, tenant, API key, route, and cost.
- A tenant administrator creates, changes, disables, or rolls back a rule without a deploy.
- A central quota dependency fails; each route class follows its declared degraded behavior.
- An attacker rotates identities; the response, headers, and audit trail remain correct and useful.

### In scope

- Quota policy for tenant, user, API key, trusted IP, route/method, and cost units.
- Fleet-wide enforcement, locally cached budgets, bounded approximations, quota state lifecycle, TTL, sharding, failover, and per-route degradation policy.
- Rule administration, validation, versioning, propagation, rollback, tenant isolation, and audit.
- Client semantics (429, retry, headers), multi-region allocation, observability, cost, and 10×/100× evolution.

### Out of scope

- Volumetric DDoS scrubbing, WAF rules, CAPTCHA, and bot scoring; these are adjacent controls.
- Issuing or proving user identity, and endpoint-level authorization decisions.
- Billing and metering (quota counters are not a billing system of record).
- Client SDK retry behavior and non-HTTP protocols; we define the HTTP contract and can extend it later.

### Assumptions and constraints

- **Assumption:** 50,000 tenants, 2,000 gateway instances in 6 regions, 100 M DAU / 400 M MAU, 300 k average and 1 M peak requests/s, 100% of inbound requests checked, 5 M active identities, about 2 quota evaluations per request, 200 k rules, and a default 60 s window.
- **Assumption:** gateway clocks are within 50 ms of a shared time reference; one-way time to the shared quota state is typically under 1 ms but is not guaranteed.
- **Assumption:** an existing authentication service provides verified tenant and user identity; API keys are already issued and revocable.
- **Constraint:** the check sits on the critical path. The target is sub-millisecond overhead in the common case, with explicit tail-latency budgets.
- **Constraint:** the shared quota state can be unreachable, fail over, or lose recent updates; that is a normal failure mode. Counter state is ephemeral, not a billing source of truth, and contractual accuracy comes from the enforcement mode and route policy.
- **Assumption:** multi-region data residency may limit cross-region quota-state replication; per-region caps are the default multi-region mechanism.

## 2. Functional Requirements

1. **P0 — Fleet-wide quota enforcement.** A request that would exceed any applicable hard quota is rejected before reaching the application, regardless of which gateway handles it. Acceptance: concurrent tests from all gateways show admitted usage stays within the rule's limit plus the accuracy bound declared for that rule's mode.
2. **P0 — Multi-dimensional and multi-window quotas.** A request can be subject to quotas by tenant, authenticated user, API key, trusted IP, route/method, and more than one window; an exhausted hard quota blocks it. Acceptance: a request matching user + route + tenant rules is blocked when any one hard rule is exhausted, and every applicable rule is evaluated.
3. **P0 — Tenant-scoped rule administration.** Tenant admins can create, edit, disable, and roll back quota rules without a deploy; changes are versioned and reach all gateways within the published SLO. Acceptance: the rule lifecycle and rollback tests pass, and every change produces an audit record.
4. **P0 — Route-specific degraded mode.** Each route class declares what happens when quota state cannot be verified: availability-sensitive public routes may continue under a disclosed bounded allowance, while login, payment, and security routes reject or enforce a tightly bounded allowance. Acceptance: a dependency-failure drill produces the configured response for each route.
5. **P1 — Client-facing quota semantics.** Responses expose remaining quota, reset time, the limiting policy, and `Retry-After`; a 429 is distinguishable from a failure to verify quota. Acceptance: header and status conformance tests pass for both the `RateLimit-*` and `X-RateLimit-*` families.
6. **P1 — Trusted identity attribution.** Quotas attribute usage to the gateway-verified user, tenant, or API key first; anonymous traffic uses the canonical client IP derived through trusted proxies. Untrusted client headers cannot select another identity or slice of quota. Acceptance: forged `X-Forwarded-For`, `X-User-Id`, and API-key tests fail safely.
7. **P2 — Regional quota control.** Tenants can split a global quota across regions with disclosed bounds on temporary regional overage, or choose a single-region authoritative quota for low-volume hard limits. Acceptance: split and regional-failover tests show the declared bound.
8. **P2 — Usage, denial, and audit visibility.** Tenant admins and platform SREs can query usage/denials and an immutable rule-change audit trail; support staff have read-only, tenant-scoped access. Acceptance: every admin action is queryable with actor, time, and diff; sampled logs retain no personal data.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Share of requests that receive a quota decision or a policy-defined degraded response | 99.99% per 30-day month, about 4.3 minutes of error budget | Sits on 100% of requests; the route failure policy defines the degraded outcome rather than promising the backend |
| Latency overhead | Added latency per check, p50 / p95 / p99 | Central same-region: 0.3 / 0.8 / 1.5 ms; local lease or fallback: p99 ≤ 0.2 ms | Preserves the sub-millisecond goal in the common case and names the tail cost of a network hop |
| Throughput | Sustained peak checks and rule evaluations | 1 M checks/s and 2 M rule evaluations/s for 15 minutes | Matches section 4 peak assumptions |
| Scalability | Capacity growth and rule propagation | 10× checks by adding shards with linear capacity; rule propagation to 20 k gateways with p99 ≤ 5 s | Supports the 1-year and 5-year growth assumptions without a data-path redesign |
| Consistency / accuracy — enforced centrally | Decision deviation from a rolling-window-log reference; cross-gateway over-grant | Uniform traffic: ≤ 1% of limit; hard bound ≤ previous-window count (≤ limit); no extra over-grant from multiple gateways during normal operation | Sliding-window counter is an approximation; a central atomic check removes the distribution race |
| Consistency / accuracy — locally batched | Maximum over-grant without central confirmation | ≤ `N_serving × (B − 1)` cost units per policy window, plus clock/lease timing effects; the bound is disclosed per rule and soft mode is disallowed on hard routes | Local batches save central operations but are deliberately approximate |
| Security & privacy | Admin authentication/authorization/audit; PII in counters; transport | 100% of admin writes authenticated, authorized, and audited; no raw IP or request payload in counters; TLS 1.2+ externally, mTLS internally; pseudonymous identity keys | Prevents quota theft, insider misuse, and unnecessary PII storage |
| DR & durability | RTO / RPO | Rule store AZ failover RTO ≤ 60 s, RPO 0; region loss RTO ≤ 30 min, RPO ≤ 5 min for rules; counter failover loses ≤ 1 s of updates and hard routes follow fail-closed policy | Rules are durable policy; counters are ephemeral and must not become a hidden source of truth |
| Observability | Audit coverage, propagation lag, decision tracing | 100% of rule changes audited; rule-version lag p99 ≤ 5 s; 0.1% of decisions traced with no PII | Detects silent misconfiguration, stale rules, and hot shards |
| Cost | Infrastructure cost per million checks | ≤ USD 0.05 central, ≤ USD 0.02 for soft locally batched traffic | Central operations and cross-AZ network dominate; batching is the main cost lever |
| Retention | State and log lifetimes | Counters TTL = 2 windows + 5 s; sampled decisions 7 days; rule versions and audit 1 year | Bounds privacy exposure and storage cost while preserving policy history |

## 4. Capacity Estimation

| Input | Value | Label |
|---|---|---|
| Tenants / gateway instances / regions | 50,000 / 2,000 / 6 | Assumption |
| DAU / MAU | 100 M / 400 M | Assumption |
| Requests per DAU per day | 259 | Derived: 300 k × 86,400 ÷ 100 M |
| Average requests/s | 300,000 | Assumption |
| Peak requests/s | 1,000,000 | Assumption |
| Peak factor | 3.3 | Derived: peak ÷ average |
| Read:write ratio | 20:1 | Assumption |
| Requests checked | 100%; 2 rule evaluations per request | Assumption |
| Active identities at peak | 5 M | Assumption |
| Counter keys per identity | 3 (user, route, tenant; averages) | Derived |
| Counter key footprint | 250 bytes including hash and key overhead | Assumption |
| Per-check bytes on the wire | ~500 B | Assumption |
| Rules | 200 k × 2 KB JSON | Assumption |
| Compiled rule footprint | 250 bytes per rule | Assumption |
| Default window | 60 s | Assumption |
| Decision-log sampling | 0.1% | Assumption |
| Growth | 1 year 3×; 5 years 10× | Assumption |

Calculations:

- Daily requests: `300,000 × 86,400 ≈ 25.9 billion/day`, or `259` requests per DAU; monthly (30 days) `≈ 778 billion`.
- Evaluations: peak `1 M × 2 = 2 M/s`; average `600 k/s`.
- Counter state: `5 M × 3 = 15 M` active keys; `15 M × 250 B = 3.75 GB`. With 2 replicas, 2× headroom, and 1.3 overhead: `3.75 × 2 × 2 × 1.3 ≈ 19.5 GB → 20 GB`.
- Central shards: `2 M evaluations/s ÷ 40 k evaluations/s per shard = 50`; with 2× headroom, **100 primaries + 100 replicas**.
- Check network: `2 M × ~500 B ≈ 1 GB/s ≈ 8 Gbps` at peak before replication; cross-region traffic is avoided.
- Rule store: `200 k × 2 KB = 400 MB`; 10 retained revisions ≈ 4 GB; provision 10 GB. Compiled per-gateway index: `200 k × 250 B ≈ 50 MB`, or 100 GB across 2,000 gateways if every gateway holds the full set.
- Sampled decisions: `25.9 B × 0.001 × 300 B ≈ 7.8 GB/day`; 7 days ≈ 55 GB before compression.
- Growth: 1 year `~3 M` peak requests/s and `~45 M` active keys; 5 years `~10 M` peak requests/s and `~150 M` active keys.

Architectural implications:

- A single primary cannot serve 2 M writes/s; counters must be sharded. Memory is not the primary limit at 20 GB—Redis CPU, per-key hot spots, and the 8 Gbps network path are; local batches/leases are the main lever for soft traffic.
- Raw 400 MB rule JSON per gateway is unacceptable. The control plane must compile a route-indexed, compact index (target ~50 MB) and lazily load long-tail tenant rules.
- Decision logging must be sampled and aggregated; retaining all 25.9 B decisions/day is operationally and financially unreasonable.

## 5. API Design

### Endpoints

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /internal/v1/quota/check` | mTLS + short-lived caller token | Authoritative check-and-consume used by gateways and services outside the gateway; returns allow/deny and quota headers |
| `GET /admin/v1/tenants/{tenant_id}/rules[/{rule_id}]` | Admin OIDC + RBAC | List rules (cursor pagination, filters) or read one with `ETag` |
| `POST /admin/v1/tenants/{tenant_id}/rules` | Tenant admin or platform admin | Create a rule; `Idempotency-Key` required; returns `201`, `Location`, `ETag` |
| `PATCH /admin/v1/tenants/{tenant_id}/rules/{rule_id}` | Tenant admin or platform admin | Update a rule; requires `If-Match`; creates a new version |
| `DELETE /admin/v1/tenants/{tenant_id}/rules/{rule_id}` | Tenant admin or platform admin | Soft-disable a rule; requires `If-Match`; history retained |
| `POST /admin/v1/tenants/{tenant_id}/rules/{rule_id}/rollback` | Tenant admin or platform admin | Activate an earlier version as a new version; audited |
| `GET /admin/v1/tenants/{tenant_id}/usage`, `/audit-logs` | Admin read role or support read-only | Aggregate usage/denials, and cursor-paginated change history with actor, time, and diff |

### Check contract

```http
POST /internal/v1/quota/check HTTP/1.1
Authorization: Bearer <short-lived-caller-token>
Content-Type: application/json

{"request_id":"req_01J8Z6","tenant_id":"t_9f3","route":"GET /v1/orders",
 "identity":{"type":"user","id":"u_42"},"client_ip":"203.0.113.7","cost":1}

HTTP/1.1 200 OK
RateLimit-Limit: 200
RateLimit-Remaining: 198
RateLimit-Reset: 42
{"decision":"allow","rule_id":"r_1001","limit":200,"remaining":198,
 "reset_seconds":42,"rules_revision":4821}

HTTP/1.1 429 Too Many Requests
Retry-After: 7
RateLimit-Limit: 200
RateLimit-Remaining: 0
RateLimit-Reset: 19
{"error":{"code":"quota_exceeded","message":"quota exceeded for GET /v1/orders",
          "rule_id":"r_1001","retry_after_seconds":7,"request_id":"req_01J8Z6"}}
```

A denied request is rejected before forwarding; `429` means quota, while `503` from `quota_decision_unavailable` means fail-closed verification failure.

### Quota semantics and headers

- `429` is defined in RFC 6585; `Retry-After` semantics come from RFC 9110. `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset` come from the IETF HTTPAPI rate-limit-header draft, which may still evolve; `X-RateLimit-*` is the widely deployed de facto family. We emit both during migration, do not overclaim RFC standardization, and treat values from locally enforced/approximate modes as advisory.
- `RateLimit-Reset` is the number of seconds to the current window boundary. `Retry-After` is computed from the algorithm and rounded up to at least 1 second. `RateLimit-Remaining` is floored. A 429 only means the request was rejected before forwarding, so an idempotent retry after the hint is safe.
- If several quotas apply, headers describe the most restrictive hard policy that produced the response; `rule_id` and traces identify the limiting rule. A single header set cannot represent every concurrent dimension.

### Rule write, versioning, and idempotency

```http
PATCH /admin/v1/tenants/t_9f3/rules/r_1001 HTTP/1.1
Authorization: Bearer <admin-oidc-token>
If-Match: "7"
Idempotency-Key: 5b2e9c1a-4f21-4a0b-b0d1-7b0c3c0a1e2f
Content-Type: application/json

{"limit":200,"window_sec":60,"enforcement_mode":"central_hard","failure_policy":"fail_closed"}

HTTP/1.1 200 OK
ETag: "8"
{"rule_id":"r_1001","version":8,"config_revision":4821,"status":"active"}
```

- **Admin auth:** OIDC with MFA, RBAC, and server-side tenant-scope checks; support accounts are read-only. Platform-wide changes and rollback use a separate break-glass role with two-person approval and full audit. Admin endpoints are rate-limited per tenant, for example 10 writes/minute.
- **Pagination:** rule list, usage, and audit endpoints use opaque cursors (`limit` default 50, maximum 200) over a stable `(sort_key, id)` ordering; invalid cursors return 400.
- **Versioning:** paths are `/v1`. A rule carries a monotonically increasing `version` and an `ETag`; every mutation requires `If-Match`. Rollback does not decrement a version; it creates a new version with the old content, so config revisions keep increasing.
- **Idempotency:** `Idempotency-Key` is stored for 24 hours with the request fingerprint and response. Replays return the original response; a same-key/different-body request returns `409 idempotency_conflict`. Rule checks are deliberately not idempotent because they consume quota; callers must not automatically retry a timed-out check, and a retry may consume another cost unit.
- **Errors:** `400 invalid_rule`, `401/403`, `404`, `409` (duplicate name or idempotency conflict), `412 stale_version`, `429 quota_exceeded`, `503 quota_decision_unavailable`. Error bodies use the envelope above with `request_id`.

## 6. Data Model

### Rule store

```sql
CREATE TABLE rate_limit_rules (
  tenant_id text, rule_id uuid, name text, version bigint, status text,
  config jsonb, updated_by text, updated_at timestamptz,
  PRIMARY KEY (tenant_id, rule_id), UNIQUE (tenant_id, name)
);

CREATE TABLE rate_limit_rule_versions (
  tenant_id text, rule_id uuid, version bigint, config jsonb,
  change_reason text, created_by text, created_at timestamptz,
  PRIMARY KEY (tenant_id, rule_id, version)
);

CREATE TABLE rate_limit_config_revisions (
  revision bigint PRIMARY KEY, snapshot_uri text, snapshot_hash text,
  created_at timestamptz
);

CREATE TABLE rate_limit_audit (
  audit_id uuid PRIMARY KEY, tenant_id text, actor_id text, action text,
  rule_id uuid, from_version bigint, to_version bigint, reason text,
  trace_id text, created_at timestamptz
);
```

`config` carries the route/method match, identity dimensions, window sizes, limits, cost units, priority, `enforcement_mode` (`central_hard`, `lease_hard`, `local_soft`), `failure_policy` (`fail_open`, `fail_open_local`, `fail_closed`, `static_budget`), and optional effective/expiry times. Indexes: `(tenant_id, status)` for list queries and `(tenant_id, created_at)` for audit. At very large rule counts, partition by hash of tenant; at 200 k rules a single primary with synchronous standby is sufficient.

### Counter state layout

```text
# One hash holds both buckets for one (tenant, dimension, identity, route, window).
# Hash-tag the identity part so all route/window variants for it share a shard.
rl:{t_9f3:user:hmac_u42}:GET:/v1/orders:60s
  HASH fields: cur=<int>  prev=<int>  start=<window_start_ms>
  TTL: 2 * window + 5 seconds; refreshed when a request is admitted

# Tenant-wide aggregate (the known hot key) is explicitly sharded.
rl:{t_9f3:tenant:shard_07}:global:60s
```

- The key class is ephemeral. `start` is the current window start in milliseconds; `cur` and `prev` are cost-unit counts. The TTL outlives the longest period in which either bucket can affect a decision.
- Hash tags keep one identity's counters on one shard. Different identities spread across the cluster; tenant-wide keys are split into K shards with per-shard shares, as described in section 8.
- Gateway-local state is disposable: a compiled rule snapshot keyed by config revision, bounded local lease/batch maps keyed by `(rule_id, identity_hash, window_start)`, and static fallback buckets. All local state carries an expiry and an LRU cap.

### Consistency, failover, and lifecycle

- **Rules and audit:** writes are strongly consistent on the regional primary (transaction with the audit row and change-feed outbox); the rule store has a synchronous standby for AZ failover. Reads for admin writes go to the primary (read-your-writes); gateways receive eventual snapshots.
- **Counter state:** per-key linearizable on the Redis primary while the script runs; replication to the standby is asynchronous. A failover may lose up to the replication-lag window (target ≤ 1 s) of updates, and cross-key checks are not atomic. Counters are not recoverable from a durable log, so the route failure policy, not a backfill, defines correctness after a reset.
- **Leases and local batches:** central reservations are authoritative; local consumption is eventually reconciled. A lost gateway strands at most `B − 1` units until lease expiry.
- **Lifecycle:** counters expire by TTL and are never archived. Rules are soft-disabled, retained with their versions and audit for 1 year, then purged under retention policy; hard deletion is a separate data-governance operation. Malformed or obsolete config fields are rejected by versioned validators.
- **Schema evolution:** add JSON config fields with documented defaults, compile with dual validators, and roll out a new compiler behind a revision first. Identity-key migrations use dual-read/dual-write for two windows: check both old and new pseudonymous keys, then cut over once old keys expire.
- **Sharding and replication:** counter shards use hash tags; rule snapshots are immutable, signed objects distributed through the config service; the rule store's primary/standby pair is per region and replicated asynchronously across regions for DR.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Client["Client"] -->|"HTTPS"| LB["Edge load balancer"]
    LB --> GW["Gateway instance"]
    subgraph GWPath["Gateway: synchronous request path"]
        GW --> Auth["Auth and trusted identity extraction"]
        Auth --> Rules["Compiled rule snapshot"]
        Rules --> MW["Rate-limit middleware"]
        MW <--> Local["Local lease and fallback state"]
        MW -->|"hard rule: atomic check"| Redis["Redis counter shards"]
        MW -->|"soft rule: lease on batch miss"| Redis
    end
    MW -->|"allowed: forward"| Backend["Downstream service"]
    MW -->|"denied: 429 or 503"| Client
    Admin["Tenant admin or SRE"] -->|"sync admin write"| AdminAPI["Admin API"]
    AdminAPI -->|"transaction: version, audit, outbox"| RuleStore[("Versioned rule store")]
    RuleStore -.->|"outbox drain, async"| Publisher["Config publisher"]
    Publisher -.->|"signed snapshot, async"| Distribution["Config distribution"]
    Distribution -.->|"watch or poll"| Rules
    Redis -.->|"async replication"| Replica["Replica shards"]
    MW -.->|"metrics and sampled traces, async"| Obs["Observability pipeline"]
    RuleStore -.->|"outbox drain, async"| Audit["Audit log"]
```

### Component responsibilities

- **Gateway auth/identity:** validates credentials, extracts tenant/user/API key, strips client-supplied identity headers, and resolves trusted client IP. See [API Gateway & Reverse Proxies](hld-api-gateway.md).
- **Rate-limit middleware and local state:** evaluates the matching rule snapshot in priority order, performs local lease/batch/fallback checks or the central atomic Lua check, and emits headers and the decision before forwarding.
- **Rule store and admin API:** validates and versions rules, enforces optimistic concurrency/idempotency, writes audit and outbox rows, and produces compiled snapshots. This is the durable source of truth for policy.
- **Redis counter shards:** hold per-key two-window state with TTLs and run the atomic check-and-consume script. See [Caching](hld-caching.md) and [CAP & Consistency](hld-cap-consistency.md) for cache placement and consistency trade-offs.
- **Observability and audit:** receives asynchronous metrics, sampled decisions, and traces; the audit pipeline drains the transactional outbox. See [Messaging & Async](hld-messaging.md).

### Request and control flows

1. **Synchronous:** the client reaches a gateway through the load balancer; the gateway authenticates and resolves the trusted identity.
2. **Synchronous/local:** the middleware selects rules from the compiled snapshot for the tenant, method, and route. It evaluates the cheapest local checks first; a hard/lease miss performs one central script call per key, while a soft lease hit stays in local memory.
3. **Synchronous:** the atomic Lua script rolls the window if needed, computes `cur + prev × (1 − p)`, and admits only if the weighted estimate plus cost fits. If any hard rule denies, the request is not forwarded.
4. **Synchronous decision, asynchronous telemetry:** an allow forwards the request with sanitized identity headers and a request ID; a deny returns 429, or 503/static-budget behavior. Metrics, traces, and sampled decisions are emitted after the decision and never block the request path.
5. **Admin/control (mixed):** an authenticated admin write is synchronous through validation, version increment, audit/outbox commit, and revision creation. Snapshot compilation, distribution, and gateway application are asynchronous; a gateway applies snapshots atomically by revision and keeps the last-known-good set.

A slow/failure path is explicit: if the central call exceeds its timeout, the gateway opens a per-shard circuit breaker. The route's failure policy then chooses local fallback, static budget, or fail-closed; this is detailed in section 8.4. Redis failover preserves the last-known-good rules but may lose recent counter state, so hard routes must be able to fail closed while soft routes remain available.

### Storage and caching choices

| Store | Role | Why |
|---|---|---|
| Rule store + immutable snapshots | Authoritative policy and gateway distribution | Small, transactional, optimistic concurrency; signed revisions let gateways verify and keep last-known-good |
| Redis counter shards | Per-key counters and TTLs | Sub-millisecond atomic scripts, native expiry, hash-tag sharding |
| Gateway RAM | Compiled rules, leases, local fallback | Removes the network from the common path; disposable and bounded |
| Sampled decision/audit stores | Observability and compliance | Decoupled from enforcement; no blocking writes on the request path |

## 8. Component Deep Dives

### 8.1 Algorithm selection and atomic implementation

```mermaid
flowchart LR
    A1["1. Token Bucket"] --- A2["2. Leaky Bucket"] --- A3["3. Fixed Window Counter"] --- A4["4. Sliding Window Log"] --- A5["5. Sliding Window Counter"]
```

| Algorithm | How it works | Pros | Cons | Best for |
|---|---|---|---|---|
| **Token bucket** | Tokens refill at rate `R` up to capacity `C`; a request spends a token. | Allows controlled bursts; O(1) memory. | Choosing `R` and `C` is a product decision; a burst of `C` is allowed by design. | General APIs with explicit burst budgets. |
| **Leaky bucket** | Requests enter a FIFO queue and drain at a constant rate. | Smooth downstream load. | Adds queueing latency; drops legitimate bursts when full. | Job admission and protection of a fixed-capacity sink. |
| **Fixed window counter** | One count per fixed window; reset at the boundary. | Cheapest and simplest. | Boundary burst: 100 requests at 00:59:59 and 100 at 01:00:00 can pass in about a second. | Low-criticality quotas where a 2× boundary overshoot is acceptable. |
| **Sliding window log** | Stores request timestamps and removes entries older than `now − window`. | Exact relative to one time source; no boundary anomaly. | O(limit) memory per key and expensive cleanup; poor for millions of keys. | Low-volume hard contracts (login, password reset) where exact rolling counts matter. |
| **Sliding window counter** | Weighted sum of current and previous window counts. | O(1) memory; smooths typical boundary traffic. | Assumes uniform previous-window traffic; bounded but nonzero error. | High-volume API quotas; our default. |

**Boundary bursts and the honest approximation.** A fixed window of 100/minute permits up to 200 requests in a few seconds across the boundary because both windows are legal. A sliding window counter stores `P` (previous window) and `C` (current window). At elapsed fraction `p` of the current window, it estimates `C + P(1 − p)`. With uniform previous traffic this is close to a rolling count: at `p = 0.25`, only 75 of 100 previous requests are counted, so 25 new ones fit. Under adversarial distribution the previous requests can all sit in the suffix still inside the rolling window (`U = P`) while the estimate uses only `P(1 − p)`, or all sit in the part that has fallen out (`U = 0`) while the estimate still counts `P(1 − p)`. The error is `P(1 − p) − U`; its magnitude is at most the previous-window count `P`, which is at most the limit. Undercounting can therefore allow a burst approaching 2× the quota across a rolling window; overcounting blocks earlier. This is why the algorithm is an approximation of the sliding window log under a uniform-distribution assumption, not an exact contract. For strict rolling-window semantics, select a sliding window log or a token bucket with an explicitly agreed burst capacity. We choose the sliding window counter for high-volume quotas and use the log for low-volume strict rules.

**Selected implementation.** Both buckets live in one Redis hash so the whole check is one key and one cluster slot. The script runs atomically on the Redis primary, uses the server's `TIME` as the authoritative clock, and never trusts a gateway timestamp for central window boundaries.

```lua
-- KEYS[1] = rl:{<tenant>:<dimension>:<identity>}:<route>:<window>s
-- ARGV[1] = limit (cost units), ARGV[2] = window_ms, ARGV[3] = cost
local limit = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local t = redis.call('TIME')
local now_ms = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local bucket_start = now_ms - (now_ms % window_ms)
local state = redis.call('HMGET', KEYS[1], 'cur', 'prev', 'start')
local cur = tonumber(state[1]) or 0
local prev = tonumber(state[2]) or 0
local start = tonumber(state[3]) or bucket_start
-- Roll at most one bucket into prev; gaps of two or more windows clear prev.
if bucket_start > start then
  local rolled = math.floor((bucket_start - start) / window_ms)
  prev = (rolled == 1) and cur or 0
  cur = 0
  start = bucket_start
end
-- A backwards clock step is treated as the start of the window; TTL still expires state.
local elapsed = now_ms - start
if elapsed < 0 then elapsed = 0 end
if elapsed > window_ms then elapsed = window_ms end
local weight = (window_ms - elapsed) / window_ms
local estimate = cur + prev * weight
local allowed, remaining, retry_ms = 0, 0, 0
if estimate + cost <= limit then
  allowed = 1
  cur = cur + cost
  estimate = estimate + cost
  redis.call('HSET', KEYS[1], 'cur', cur, 'prev', prev, 'start', start)
  redis.call('PEXPIRE', KEYS[1], 2 * window_ms + 5000)
  remaining = limit - math.floor(estimate)
  if remaining < 0 then remaining = 0 end
else
  -- Smallest wait (assuming no other traffic) until a request of this cost fits.
  local need = limit - cost
  if cur <= need and prev > 0 then
    retry_ms = window_ms * (1 - elapsed / window_ms)
               - window_ms * (need - cur) / prev
  elseif cur > need then
    local to_boundary = window_ms - elapsed
    local decay = window_ms * (1 - need / cur)
    retry_ms = to_boundary + decay
  end
  if retry_ms < 1 then retry_ms = 1 end
end
local reset_ms = window_ms - elapsed
if reset_ms < 0 then reset_ms = 0 end
return {allowed, remaining, math.ceil(retry_ms), math.ceil(reset_ms), math.floor(estimate)}
```

- **Atomicity:** a single Lua script replaces a separate read/increment sequence. Two gateways cannot both observe "99 left", and no distributed lock is needed. The script increments only on allow, so a rejected attempt does not extend the client's debt.
- **Clock assumptions:** central window boundaries come from Redis `TIME`; gateway clock skew cannot shift them. Redis 7+ replicates script effects, so `TIME` is safe here; on an older version, pass a server-synchronized timestamp and cap the allowed skew at 50 ms. Local leases/fallback use the gateway's monotonic clock with a validity margin. If Redis time steps backwards, `elapsed` clamps to zero, which is conservative and expires by TTL.
- **Rounding and units:** windows are in milliseconds; `remaining` is floored, `Retry-After` and reset are rounded up and at least 1 second. Costs are integer units; validation enforces `cost ≤ limit` and bounds `limit` to fit 64-bit counters.

### 8.2 Distributed enforcement modes and accuracy bounds

```mermaid
flowchart TD
    subgraph Central["Central hard mode"]
        G1["Gateway 1"] -->|"atomic Lua per key"| RC[("Counter cluster shards")]
        G2["Gateway 2"] -->|"atomic Lua per key"| RC
    end
    subgraph Hybrid["Local batch / lease mode"]
        GA["Gateway A"] -->|"local check"| LA["Local lease cache"]
        LA -->|"lease/replenish, sync on miss"| RC2[("Counter cluster shards")]
    end
```

There are three enforcement modes. They differ in where the decision is authoritative, and that difference must appear in the product requirement, not only in the implementation.

1. **Central hard (`central_hard`).** Every applicable check goes through the atomic script. A single primary serializes each key, so the fleet has one authoritative count per key; multiple gateways cannot both spend the same last unit. A hot shard adds latency, and a shard failover can lose up to the replication-lag window, which the route policy covers. Cross-key checks are sequential: if rule 1 passes and rule 2 denies, the rule 1 units remain consumed. That is conservative—it can cause an early rejection, never an over-grant—and is documented in the rule's behavior.
2. **Lease hard (`lease_hard`).** The gateway obtains a window-scoped, expiring lease of `B` units from the central allocator; the trigger request consumes one and the remaining `B − 1` may be spent locally until the lease expires. Central never issues more than the window's remaining budget and holds the issued amounts against the quota. The gateway refuses leases past their server-issued expiry using a monotonic local clock with a skew margin; unused units expire and are reclaimed. Total admitted in a window stays at or below the issued budget if expiry and central accounting hold, at the cost of stranded units and extra coordination. This is the only local mode suitable for hard limits, and even it inherits Redis failover, expiry, and clock-skew caveats: it is a bounded hard mode, not exact global per-request accounting under every failure state.
3. **Local soft (`local_soft`).** Gateways hold non-expiring or loosely refreshed batches for availability-sensitive, non-contractual quotas. It is the cheapest path and the one with an explicit over-grant bound.

**Over-grant bound for soft batches.** Let `N` be the number of gateway instances serving a given key and `B` the batch size. Because the request that triggers a batch consumes one unit immediately, at most `B − 1` units can be carried into the next window per gateway. Therefore:

`stranded units ≤ N × (B − 1)`, and `possible over-grant ≤ N × (B − 1) + ε_timing`

where `ε_timing` covers the local clock/lease window overlap (bounded by request rate × allowed skew). With `N = 2,000` and `B = 10`, up to 18,000 units can be stranded or cross a boundary for one key; for a 100 k/minute quota that is up to about 18%, while for a 100/minute quota it makes soft mode meaningless. Soft mode is for abuse damping, not for contractual or hard quotas. Use `B = 1` for low limits (no savings), central mode for hard quotas, and expiring leases plus reconciliation for the middle ground. Local batching never provides exact global accuracy.

**Hot tenant and hot key.** Per-identity hash tags spread normal keys, but a tenant-wide aggregate is one hot key. Options: split the tenant quota into `K` sharded counters with `Q/K` each (total admitted stays ≤ `Q`, but request skew can strand up to `(K − 1)/K` of the budget); a central lease allocator for the hot key (operations scale with leases, not requests); or a dedicated shard/cell for the tenant. A single hot user is different: that client's own limit caps its rate, and soft local batches can let it overspend by its per-node share. Monitor per-shard CPU, top-key operation counts, and latency; move an offending tenant to a dedicated shard or require central hard mode.

### 8.3 Rule control plane, versioning, and propagation

- **Authoring:** a rule is a versioned object with match (route/method/pattern), dimensions, windows, limits, cost, priority, enforcement mode, failure policy, and effective/expiry times. Validation rejects contradictory or unbounded configurations and enforces platform policy, for example: hard routes cannot be set to `local_soft`, and login/payment cannot use unconditional `fail_open`.
- **Write path:** the admin API checks OIDC token, MFA, RBAC, and tenant scope; validates the payload; checks `If-Match`; and commits the rule version, audit row, and outbox event in one transaction. `Idempotency-Key` makes retries safe. A stale `version` returns `412` and never overwrites another admin's change.
- **Distribution:** the publisher compiles immutable snapshots per cell, signs/hashes them, and stores them by monotonic config revision. Gateways receive revisions through a watch/push channel with polling as fallback. They verify signature/hash, reject a lower revision than the one currently loaded, atomically swap the compiled index, and retain the last-known-good snapshot. A rollback creates a new revision containing the prior rule content; it never lowers the revision number. See [Messaging & Async](hld-messaging.md) for outbox/delivery mechanics.
- **Propagation SLO and failure:** p99 ≤ 5 s in steady state; alert on version lag > 30 s. If the rule store or publisher is unavailable, gateways continue enforcing last-known-good policy; admin writes fail closed with 503. Rule changes must not silently revert to an older snapshot. Emergency changes use the same revisioned path plus a per-rule kill switch; policy changes are not pushed over an unauthenticated side channel.
- **Validation and rollout:** schema validation, unit/property tests, a shadow mode that evaluates without enforcing, and canary by gateway cohort or tenant. Tenant admins can edit only their own rules; platform admins handle global allow/deny and break-glass, with two-person approval and audit. New rule revisions are tested against synthetic traffic before broad rollout.

### 8.4 Degradation policy and multi-region quotas

**Fail-open versus fail-closed is a per-route requirement, not one global default.**

| Route class | Example | When central quota state is unavailable | Trade-off |
|---|---|---|---|
| Public availability-sensitive read | `GET /search`, `GET /feed` | `fail_open_local`: per-node static fallback budget; only if local state is also unusable, allow with an alarm | Protects availability; local budget is an approximation and its fleet-wide over-grant is documented |
| Authenticated low-risk read/write | profile, comments, idempotent joins | `fail_open_local` with a tighter budget or explicit `fail_open` by product decision | Stops a false outage; abuse risk is accepted and monitored |
| Login, OTP, password reset | `POST /login`, `POST /reset` | `fail_closed` by default; a static local budget only with security sign-off | Credential stuffing is the primary threat; a local per-node budget is weak against identities spread across nodes |
| Payment, refund, PII export | `/payments`, `/export` | `fail_closed` | Fraud/contractual exposure outweighs a temporary false denial |
| Contractual hard quota | enterprise or partner tier | `fail_closed` or a pre-agreed static regional budget | Contract term determines whether a temporary overage is acceptable |
| Rule administration | `/admin/...` | `fail_closed` (503) | Enforcement keeps serving last-known-good; unsafe to accept unverifiable policy writes |

Local fallback budgets are configured per node and per route, for example a conservative fraction of the region's policy budget divided by gateway count, with a small burst. They are not the contractual quota: `N` nodes can each admit their budget, so the fleet-wide worst case is roughly `N × per-node budget`. Exhausting the local budget returns 429. If local state itself is lost, `fail_open_local` only then degrades to unconditional allow and raises an alarm. The platform owns security-route policy; tenant admins may choose only from modes allowed for their route class, and every change is audited. 429 means quota; 503 means the decision path was unavailable under a fail-closed policy.

**Multi-region quotas.** A global exact quota across regions would require every request to reach one authoritative region. Across a global fleet, that adds a cross-region round trip (often 80–150 ms) and couples availability, which is incompatible with the p99 target. The practical options are:

- **Per-region split with local hard enforcement.** Give each region a cap whose sum is the global quota, for example 6 k/minute in `us-east` and 4 k/minute in `eu-west`. Latency stays local and the sum of caps never exceeds the global quota, but capacity is stranded when traffic shifts. Rebalance by issuing a new split at a slower control-plane cadence; transferring budget safely means revoking from the donor before issuing to the receiver, so there is a brief under- or over-provisioned window.
- **Per-region split with bounded temporary overage.** Allow a region to borrow a small declared overdraft to avoid false denials during traffic shifts; the global quota can then be exceeded by at most the sum of outstanding overdrafts until reconciliation. This is useful for soft quotas; for hard quotas the overdraft must be explicitly accepted or disabled.
- **Asynchronous aggregation.** Regions sync counters through CRDTs or a Kafka stream. This gives fast local decisions and eventual global visibility for dashboards, but it cannot enforce a global hard cap: a region can admit against a stale aggregate while updates are in flight. The overage bound is the spend during the propagation window, which is usually seconds. Use it for soft quotas and reporting, not for login/payment contracts.

For a genuinely exact global quota on a low-volume route, use a single home region for that tenant/key or a central quorum coordinator, and accept the latency; for high-volume routes, prefer a disclosed regional split. This is the core trade-off: **exactness costs latency and availability; per-region caps cost stranded capacity and temporary overage.**

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Algorithm | Sliding window counter for high-volume quotas | Fixed window; sliding window log; token bucket | O(1) memory and smoother typical boundary traffic. It is approximate under clustered traffic; use the log for exact low-volume rules. |
| State storage | Redis Cluster shards with hash-tag keys, TTLs | Local-only counters; relational database | Per-key atomic Lua and native TTL at sub-ms latency. Adds network RTT and hot-shard dependency; not a billing source of truth. |
| Concurrency | Atomic Lua per key | Distributed lock; read-modify-write | No lock overhead and no lost increments for one key. Cross-key checks remain sequential and conservatively consume earlier keys. |
| Soft-quota optimization | Expiring leases or local batches for non-contractual routes | Central every request; non-expiring batches only | Saves up to ~90% of central calls. Local batches over-grant by up to `N × (B − 1)`; central/log mode is required for hard guarantees. |
| Hard-route enforcement | Central hard (or window-scoped leases with fail-closed) | Soft local batches | Login/payment/security cannot accept fleet-wide batching error; central latency and Redis dependency are the price. |
| Degradation | Per-route `fail_open_local` / `fail_closed` / static budget | One global fail-open | Availability routes keep serving; security routes reject when state is unverifiable. Configuration and audit complexity increase. |
| Multi-region | Per-region caps, with bounded overage for soft quotas | Frozen 4:1 split only; cross-region CRDT enforcement | Local latency and bounded error. Exact global caps cost 80–150 ms or fail-closed availability; async sync cannot hard-cap. |
| Control plane | Versioned store, ETag/If-Match, signed snapshots, watch | Admin API writes directly to gateway config | No database on the request path; clear rollback and tenant isolation. Propagation is delayed and requires lag monitoring. |
| Response headers | `RateLimit-*` (IETF draft) plus `X-RateLimit-*` compatibility | Legacy `X-*` only; claiming RFC status | Supports evolving clients while not overclaiming standardization; values are advisory in approximate modes. |
| Identity | Verified user/API key first; trusted-proxy IP fallback | IP-only quota | Prevents spoofing and shared-NAT unfairness. Requires auth availability and has higher identity lifecycle cost. |

## 9. Distributed Systems Considerations

- **Consistency per key, not per fleet:** the Lua script is linearizable on one primary, but replication is asynchronous and cross-key checks are not transactional. Under a partition we choose availability and bounded approximations for soft routes, and consistency/fail-closed behavior for hard routes. This is the PACELC trade-off described in [CAP & Consistency](hld-cap-consistency.md).
- **Partitioning:** hash-tag identity keys spread normal traffic; tenant-level keys are split or moved to dedicated shards. Counter TTL makes re-sharding cheap because keys are short-lived; rule snapshots are distributed by revision rather than by database shard.
- **Leader/failover:** Redis primary/standby or managed cluster election handles shard failover; we do not add a distributed lock around checks. Redis locks are not used for quota correctness. See [Distributed Systems](hld-distributed-systems.md).
- **Clock skew:** central decisions use Redis server time, so gateway skew affects only local leases/fallback. Lease validity uses a server-issued expiry and a monotonic local timer; clocks are assumed within 50 ms, and the margin is subtracted from validity. Window boundaries are epoch-aligned and shared across keys.
- **Retries and idempotency:** checks are not idempotent. A gateway timeout is ambiguous: the script may have consumed quota before the response was lost. Retrying blindly can double-consume, so the default is no retry; the route policy decides allow (fail-open) or deny (fail-closed). Admin writes are idempotent via keys and version checks.
- **Message delivery:** rule updates travel through an outbox/change feed at-least-once; gateways apply by monotonic revision and ignore duplicates, so delivery reordering cannot roll policy backward. Audit delivery deduplicates by `audit_id`.
- **Backpressure:** per-shard circuit breakers, short timeouts, and bounded local queues prevent a slow quota store from exhausting gateway threads. The admin API is rate-limited so a tenant cannot DoS the control plane. Leases reduce central volume for soft traffic.

## 10. Failure Scenarios & Recovery

| Scenario | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation | Consistency caveat |
|---|---|---|---|---|---|
| **Gateway instance crash** | Health checks and load-balancer ejection | In-flight requests may fail; new requests go to surviving gateways | Normal enforcement continues on other gateways | Load balancer drains; lost local leases are reclaimed after expiry | Lost lease may strand up to `B − 1` units; counters remain central |
| **Redis shard primary failover** | Sentinel/Cluster events, script errors, p99/timeout alerts | Brief latency or errors for keys on that shard | Soft routes use local fallback; hard routes fail closed or static budget | Promote replica, re-establish replication, verify shard; alert on residual errors | Up to replication lag of updates (target ≤ 1 s) may be lost; counters can reset, not reconstruct |
| **Redis outage or network partition** | Circuit-breaker open, connection/error rate, fail-open metrics | Decisions for affected keys time out or follow the route policy | Public GET can use local fallback; login/payment return 503 or static budget; alarms fire | Restore connectivity or shard; drain circuit breaker; compare policy behavior | Partition may leave an old primary serving stale state; hard routes fail closed rather than trust it |
| **Rule-store failover** | Admin 503/error rate, DB health, failover event | Admin writes fail; admin reads may be briefly stale | Gateways continue with last-known-good rules; enforcement unaffected | Promote synchronous standby; retry writes with idempotency keys; verify outbox drain | Committed rules RPO 0 within region; changes pause while the primary is unavailable |
| **Config propagation failure** | Rule-version lag > 30 s, watch errors, snapshot hash mismatch | No immediate outage; policy stays old | Last-known-good snapshot stays active; emergency changes wait | Force refresh/poll, re-publish revision, roll back bad revision, verify signature | Some gateways may run mixed versions briefly; version lag is visible |
| **Audit pipeline outage** | Outbox backlog, queue lag, dropped-buffer counters | None on enforcement; audit visibility is delayed | Decision path continues; local log buffers are bounded | Drain outbox and retry; reconcile audit completeness by ID | Audit/decision-log delivery is delayed but durable in the outbox; sampled logs may be dropped by design |
| **AZ failure** | AZ health, LB shifts, shard failover, capacity alerts | Brief spike in errors or latency | Surviving AZs carry traffic; failover policy applies per route | Promote in-AZ standby, rebalance gateways, restore capacity headroom | Redis state may lose the lag window; standing capacity must cover one-AZ loss |
| **Regional outage** | Regional health, DNS/LB, control-plane alerts | Region's traffic is shifted; survivor region sees a surge | Per-region caps can reject above local share or allow declared overage; hard routes fail closed while state rebuilds | Restore control plane from cross-region replica (RTO ≤ 30 min, RPO ≤ 5 min); rebuild counters; verify per-region budgets | Concentrating traffic changes quota split; counters are ephemeral and may reset |
| **Bad rule deploy** | Canary/shadow diff, 429 spike, validation alerts | Wrong requests blocked or allowed | Roll back revision, disable rule, or use kill switch; last-known-good applies | Revert to prior revision (new revision number), revalidate, audited postmortem | Propagation delay means some gateways briefly enforce the bad version |
| **Counter corruption / limiter code regression** | Synthetic checks, canary decisions, reference comparison, error spikes | Wrong allow/deny decisions for affected keys | Hard routes fail closed; disable affected feature; roll back deployed script/version | Redeploy known-good code; let corrupted keys expire or target-flush by hash tag; rebuild from TTL | Corrupted counts are not recoverable; hard guarantees rely on fail-closed policy until keys expire |
| **Traffic surge / hot-shard overload** | Shard CPU and p99, hot-key metrics, lease failure rate | Latency and timeouts for hot keys; possible 429/503 | Fail-open local fallback for soft routes; central hard routes may shed; alert | Add shards, split tenant keys, issue leases, move tenant to dedicated cell; rebalance | Temporary over-grant or under-grant; cost spikes and capacity headroom are the first levers |

## 11. Security & Compliance

- **Admin plane:** OIDC with MFA, RBAC, tenant-scoped tokens, short-lived sessions, and server-side checks that the path tenant matches the token. Support is read-only. Break-glass access is separate, two-person approved, and fully audited. The admin API is not exposed on the public data plane.
- **Identity extraction:** user identity comes only from a gateway-validated credential; API keys are looked up by prefix/hash and never logged. Client-supplied `X-User-Id`, `X-Tenant-Id`, and `X-Forwarded-For` are discarded unless they arrive through a configured trusted proxy chain. The gateway resolves the canonical client IP by walking the trusted-hop list; an unknown hop count means reject or mark anonymous. Quota keys use pseudonymous hashes.
- **Tenant isolation:** every rule, counter key, usage query, and audit query is namespaced by tenant. Cross-tenant rule patterns are rejected. Dedicated shards/cells are available for tenants that need isolation; sharing a physical shard does not allow one tenant to read another's counters.
- **Encryption and secrets:** TLS 1.2+ for client traffic, mTLS for gateway-to-counter and service-to-service calls; encryption at rest for rule and audit stores. Redis credentials, HMAC salts, and signing keys live in a secrets manager with rotation. Scripts and snapshots are signed; gateways verify them before applying.
- **Abuse controls:** integrate with WAF/CAPTCHA/bot scoring at the edge (out of scope but a prerequisite for volumetric attacks). Limit login by account and trusted IP, and avoid responses that reveal whether an account exists. Shared NAT and IPv6 rotation mean IP alone is a weak identity for authenticated traffic, so prefer user or API-key dimensions when available. Add deny-list/emergency rules through the audited control plane.
- **Audit and compliance:** every rule change records actor, timestamp, before/after, and reason in an append-only audit store (write-once storage for regulated use). Assumed organizational requirements: GDPR/CCPA access and deletion workflows and SOC 2-style change logging; PCI DSS remains with the payment services, and the limiter stores no card data. These are assumptions, not automatic certifications.
- **PII minimization and retention:** counters hold hashed identities and no payload or raw IP; TTL ≤ 2 windows. Security logs that legitimately need IP may retain it for 7 days under a separate access policy. Decision logs are sampled and pseudonymous. A data-subject deletion request can be satisfied because the raw identifier is absent; hashed keys expire quickly, and audit entries contain employee actors, not customer content.

## 12. Observability & Operations

| SLI | SLO | Alert example |
|---|---|---|
| Decision availability (allow, 429, or policy-defined degraded outcome) | 99.99% per 30 days | Burn rate > 50% of monthly error budget in 1 h |
| Added decision latency | p95 ≤ 0.8 ms and p99 ≤ 1.5 ms central; p99 ≤ 0.2 ms local | p99 > 2 ms for 5 min, or fail-open rate above the route threshold |
| Rule propagation | p99 version lag ≤ 5 s | Version lag > 30 s or invalid snapshot |
| Accuracy | Central decisions within declared bound; soft over-grant within bound | Reference-comparison or lease audit drift |
| Admin compliance | 100% of changes audited | Any admin write without an audit row, or audit backlog |

- **Metrics:** checks by decision, route, rule, mode, and region; p50/p95/p99 latency; Redis errors/timeouts; circuit-breaker state; distributed/local mode mix; fail-open and fail-closed counts; lease grants, consumption, stranded units, and expiry; rule revision lag; hot-shard top-K; 429 rate by route. Do not label metrics with raw user IDs, IPs, or unbounded tenant IDs; use hashed/time-bucketed aggregates and a capped per-tenant view.
- **Logs:** all admin actions and policy changes; sampled decisions (0.1%) with rule ID, mode, outcome, and `request_id`, never request bodies or API keys. Rate-limit events are aggregated for dashboards; sampled logs are retained 7 days.
- **Traces:** propagate W3C `traceparent`; add a `ratelimit.check` span with rule ID, mode, outcome, and Redis time, excluding secrets/PII. Backend errors and 429 decisions share the same correlation ID.
- **Dashboards/runbooks:** global quota decisions, Redis shard health, config-revision lag, top blocked routes/tenants, fail-open/closed events, and accuracy audits. Runbooks cover Redis shard failover, circuit-breaker drain, force rollback of a rule revision, route policy switch, hot-key isolation, and static-budget reset.
- **Change management:** canary the gateway and limiter script; enable new rules in shadow mode first; synthetic traffic before broad rollout; automated rollback on 429/5xx or accuracy drift. Feature flags include per-rule enable, shadow/enforce, kill switch, and route failure policy. Capacity checks target < 70% shard CPU, < 60% memory, and 2× regional failover headroom; game days kill a Redis primary, partition a shard, and deploy a deliberately bad rule.

## 13. Cost Optimization

- **Dominant drivers:** Redis CPU/operations, cross-AZ network for central checks, gateway CPU, and observability cardinality/retention. At 778 B checks/month, a worst-case all-central deployment at about USD 40 k/month is roughly **USD 0.05 per million checks**; shard compute and network dominate, not the 20 GB of counter memory.
- **Request-path levers:** use `local_soft` batches or `lease_hard` for appropriate routes to cut central calls by up to ~90% (target ≤ USD 0.02 per million checks for soft traffic); keep central hard only for login, payment, security, and contractual rules; compress/route-index rule snapshots; keep checks region-local to avoid cross-region egress. Rule JSON and config snapshots are cheap; per-request logging is not.
- **Observability levers:** sample decisions, aggregate 429s, avoid raw-identity labels, retain 7 days, compress, and put audit longer-term storage on a tiered lifecycle. Sampling and aggregation are required at 25.9 B requests/day, not an optimization.
- **Topology levers:** right-size shards and use reserved capacity rather than overprovisioning for worst-case central load; use regional cells and dedicated tenant cells only where isolation economics justify them; replicate rules across regions, not every counter.
- **Correctness-cost trade-off:** exact global quotas and always-fail-closed routes require more cross-region coordination, standby capacity, and on-call effort. Paying for local leases and fail-open fallback is cheaper for availability-sensitive traffic, but the over-grant bound must be explicit. Hard quotas are a product/contract decision with a real infrastructure price.
- **Unit economics:** report cost per million checks by mode and region monthly; charge back to large tenants where appropriate. If the cost per check rises by more than 20% without traffic growth, review shard count, logging volume, and hot-key skew before adding capacity.

## 14. Scalability & Evolution

- **10× (about 10 M checks/s, 20 M evaluations/s, ~150 M active keys):** Redis shard count grows from 100 to roughly 1,000 primaries with headroom, fewer with local batching; the first bottlenecks are hot-shard CPU and the 8 Gbps-class network path, not memory. Mitigations: more cells/shards, local batches/leases to reduce central calls, per-tenant dedicated shards, and sampled observability. Rule snapshots grow with tenant/rule count; compile, route-index, compress, and lazily load long-tail tenant rules rather than holding 400 MB JSON per gateway.
- **100× (about 100 M checks/s):** per-request central enforcement at the p99 target is not viable across regions. Enforcement must move to hierarchical local budgets with expiring leases and central reconciliation, soft quotas for most routes, and central exact checks only for low-volume hard routes and dedicated cells. Hot tenants need explicit sharding/dedicated cells; shared gateway memory budgets and lease sizes become capacity-planning inputs. Cost per check must fall, so local decisioning and reduced logging are mandatory.
- **What breaks first:** the hot tenant key/shard and Redis CPU; then the per-gateway rule snapshot and config fan-out; then cross-region consistency if anyone tries to make quotas globally exact. Counter storage itself is small and ephemeral, so re-sharding is cheap.
- **Evolution path:** add regions as cells with local counters and per-region budget splits; shard the rule store if rule count or admin write volume demands it; use dual-read/dual-write for identity-hash migrations; add new dimensions (org, ASN, device, endpoint, token cost) as compiled fields and rules; and keep every new mode behind versioned config with shadow validation. Global exact quota for selected tenants becomes a dedicated regional/central service, not a change to the high-volume path.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 fleet-wide quota | Gateway middleware + Redis counter shards | Atomic two-window Lua check per key; central enforcement for hard rules | Redis shard primary failover | 15-minute peak load test plus rolling-window-log differential |
| FR2 multi-dimension/window | Rule compiler + middleware + counter shards | Priority-ordered per-key checks; all hard rules must allow; conservative consumption | Bad rule deploy | Property tests for overlapping dimensions and windows |
| FR3 rule administration | Admin API, rule store, config distribution | ETag/If-Match, idempotency keys, revisioned signed snapshots, rollback as new revision | Config propagation failure | Contract tests, p99 propagation probe, rollback drill |
| FR4 degraded mode by route | Route policy + local fallback + circuit breaker | Per-route fail-open/fail-closed/static-budget behavior; 429 versus 503 | Redis outage or network partition | Chaos drill killing Redis; per-route response audit |
| FR5 client semantics | Gateway middleware | 429/Retry-After; `RateLimit-*` plus `X-RateLimit-*`; reset/remaining rounding | Bad rule deploy | Header conformance and boundary tests; no RFC overclaim |
| FR6 trusted identity | Auth/identity extraction + middleware | Verified user/API key; trusted-proxy IP chain; strip spoofed headers | Bad rule deploy | Forged XFF/identity tests; NAT and IPv6 fairness review |
| FR7 regional quota control | Regional allocator + lease manager | Per-region caps or leases; async sync only for soft visibility | Regional outage | Multi-region failover drill plus over-grant bound audit |
| FR8 usage and audit | Audit store + usage API + outbox | Append-only audit, outbox drain, cursor-paginated queries | Audit pipeline outage | Audit completeness test, retention review, access review |
| NFR availability/latency | Gateway + counter shards + circuit breaker | Region-local shards, hash-tag keys, timeouts, local fallback | Redis shard primary failover | SLO dashboard, error-budget review, 2× peak load test |
| NFR accuracy | SWC counters + lease/central modes | Weighted counter, disclosed soft bound, central/lease for hard routes | Counter corruption / limiter code regression | Differential test, adversarial boundary test, lease audit |
| NFR security/privacy | Identity, retention, encryption | mTLS/TLS, HMAC pseudonymous keys, TTL, RBAC, audit | Bad rule deploy | Pen test, access review, PII log scan, deletion drill |
| NFR DR | Rule-store replicas + config snapshots + runbook | Synchronous standby; cross-region replica; ephemeral counters with hard route fail-closed | Regional outage | Annual region-fail drill measuring RTO/RPO |
| NFR observability | Metrics/logs/traces + audit + dashboards | Sampled decisions, version-lag and fail-open alerts, trace spans | Config propagation failure | Alert-fire drill and dashboard review |
| NFR cost | Local batches/leases + sampling + TTL | Cut central calls for soft traffic; sampled logs; compaction/tiering | Traffic surge / hot-shard overload | Monthly unit-cost review and 2× load test |

## 16. Interview Follow-Up Questions

### Q1. How do you implement the two-window counter atomically, and where is it approximate?

One Redis hash per key holds `cur`, `prev`, and the window start. A single Lua script reads Redis `TIME`, rolls the bucket if the epoch-aligned window changed, computes `cur + prev × (1 − p)`, and increments only if the estimate plus the request cost fits. TTL is `2W + 5 s`, and the script never writes on rejection. The approximation is the uniform-distribution assumption: previous-window requests could cluster in the suffix still inside the rolling window or in the part that has fallen out, so the error is bounded by the previous-window count and can approach a 2× rolling-window burst for adversarial traffic. For exact rolling counts, switch that rule to a sliding-window log or an explicitly sized token bucket; do not describe the weighted counter as exact.

### Q2. What if the policy requires a globally exact quota? (trade-off)

Exact global enforcement means one authority per key across regions. A synchronous cross-region check adds roughly 80–150 ms and makes availability depend on another region, which violates the critical-path budget for high-volume traffic. The practical answer is to scope exactness: use a single home region or a quorum-backed coordinator for low-volume, contractually hard routes (login, payment, enterprise hard quotas), and use per-region caps for high-volume routes. Per-region caps prevent a global overage only if their sum is the quota, which strands capacity when traffic shifts. Async CRDT/Kafka aggregation gives global visibility but cannot hard-cap because regions act on stale totals; the overage is bounded only by spend during the propagation window. State the trade-off explicitly rather than claiming both exactness and 1 ms latency.

### Q3. Why is local token batching approximate? Derive the bound. (trade-off)

The central allocator grants a batch only after reserving those units, but the gateway decides locally which requests spend them. The request that triggers a batch consumes one unit immediately, so a gateway can carry at most `B − 1` units into the next window. With `N` gateways serving a key, up to `N × (B − 1)` units can be stranded or over-admitted across a boundary, plus timing effects from clock skew and lease overlap. For 2,000 gateways and batches of 10 that is 18,000 units per window for one key—material for a 100 k/minute quota, absurd for a 100/minute quota. Soft batches are for abuse damping and availability-sensitive, non-contractual traffic. For hard routes use central checks, or leases that are window-scoped and expiring with central accounting, expiry validation, and reconciliation; even leases need fail-closed behavior when the central state is unavailable.

### Q4. The Redis primary for a login shard fails during a credential-stuffing attack. What happens? (failure)

The script calls time out and the gateway's circuit breaker opens. Because login is configured fail-closed, requests return 503 with `quota_decision_unavailable` rather than bypassing the security quota; the fail-closed rate and shard health page the on-call. A replica is promoted, but asynchronous replication may have lost up to the lag window of counter updates, so the new primary may have an optimistic view and must not be treated as a guaranteed hard counter until verified; login stays fail-closed until the route policy says otherwise. Local static budgets are an option only if security signed off, and even then the fleet-wide overage is the sum of node budgets. After recovery, the incident review reconciles counts and checks whether it was an attack, a deploy, or a failover. That is the CAP/PACELC choice in a security context.

### Q5. A bad rule sets the limit to 1 for every search request. What stops it? (failure)

Validation, optimistic concurrency, and staged rollout: rule writes require authenticated reviewed actors, `If-Match`, and audit; per-route policy forbids invalid mode combinations; a canary or shadow revision evaluates without enforcing first. A limit of 1 on a public route that normally has a much higher floor fails the policy/validation guard and needs platform approval. If it nevertheless reaches production, 429 rates spike; the kill switch disables the rule, rollback activates the prior content as a new revision, and gateways converge to the prior behavior within the propagation SLO. The audit trail identifies the actor and diff. During propagation, some gateways may briefly enforce the bad version; that is the cost of keeping the rule store off the request path.

### Q6. How do you protect a hot tenant or hot key? (trade-off)

Normal keys use per-identity hash tags so requests spread across shards. A tenant aggregate is one key, so split it into `K` shards with per-shard limits summing to the tenant quota. That guarantees no over-grant, but a skewed request distribution can strand most of the quota; random assignment improves average utilization without a strict per-client guarantee. The alternative is an expiring lease allocator on that logical key: central operations scale with lease renewals rather than every request, and the hot key can be moved to a dedicated shard or cell. A single hot user is bounded by that user's own quota; the risk is local batch over-grant on that user, not a fleet-wide hot key. Monitor top keys and per-shard CPU, and treat dedicated cells as a cost decision.

### Q7. X-Forwarded-For is spoofable and shared NAT is common. How do you identify clients?

Never trust the leftmost X-Forwarded-For value. The ingress strips client-supplied chain headers, records the verified hop chain, and the gateway resolves the client IP using a configured trusted-proxy count; a request with an unexpected chain is handled as anonymous or rejected. Authenticated requests are keyed by user, tenant, or API key, not by IP, so a NAT cannot make unrelated users share one quota and a rotating IPv6 address cannot bypass an account limit. Anonymous endpoints use IP plus, where available, other gateway-verified signals for abuse damping; the IP is pseudonymized for storage. Every bypass of the trusted proxy configuration is tested with forged headers, and short counter TTLs limit PII exposure.

### Q8. What changes at 10× and 100× traffic, and what breaks first?

At 10×, shard count and network capacity scale; the first failures are Redis hot-shard CPU and the latency of central calls, then per-gateway rule-index memory and config fan-out. Local leases/batches, per-tenant shards, compiled indexes, and sampling absorb most of it; rule propagation to more gateways becomes a control-plane concern. At 100×, central per-request checks cannot meet the p99 target: most routes need hierarchical local budgets with expiring leases, central hard checks only for low-volume security/contractual routes, and dedicated cells for hot tenants. The design does not "scale" by adding one bigger Redis; it scales by moving the decision outward, bounding what the local approximation can spend, and keeping the central authority for the cases that genuinely require it.
