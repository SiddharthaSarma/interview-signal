# Real-World Design: Multi-Region Architecture & Disaster Recovery

## 1. Problem Statement, Actors & Scope

Design a multi-region architecture for a global consumer SaaS/app ("Nimbus") with three workloads that look similar from the outside but have different data laws: (a) user profile/session data that is PII, read-heavy, and must satisfy read-your-writes; (b) a social activity feed that is eventually consistent with high fan-out; and (c) payments and ledger money movement that must be strongly consistent and idempotent. Nimbus serves users from the US, EU and APAC, must keep EU PII in the EU, and must survive region loss, network partitions, corruption and bad deploys with bounded data loss.

The interview question is not "how do we go multi-region?" It is how to choose a different replication, consistency and disaster-recovery strategy per workload, then prove the choices with explicit targets, failover mechanics and restores. One global multi-region answer is wrong for at least two of the three workloads.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| End user | Reads/writes profile and sessions, posts/reads feed, pays; expects locality, read-your-writes and no double charges |
| Tenant / enterprise admin | Controls tenant data residency, members, retention/deletion requests and region placement |
| Platform SRE / incident command | Declares incidents, drains regions, executes failover/failback, runs game days and restores |
| Security / compliance / DPO | Residency attestation, audit, DSAR/deletion, key management, breach and regulator reporting |
| Finance / ledger owners | Ledger invariants, reconciliation with payment providers and banks, approval of adjustments |
| Regional network / cloud providers | DNS/Anycast reachability, fiber/RTT, region and AZ availability, physical failures |
| Payment service providers (PSPs) | Authorize/refund/settle externally; source of truth for ambiguous payment outcomes |

### Core use cases

1. A user in any region is served from the nearest healthy region; a region failure drains traffic to another region without loops or split-brain writes.
2. A user updates their profile or session in one region and immediately reads the update from any other region.
3. Users post and read activity across regions; feed reads/writes are active-active and tolerate cross-region lag; concurrent interactions merge predictably.
4. A user is charged for a subscription or purchase; retries, timeouts and failover never create a duplicate charge or lose a committed ledger movement.
5. Planned failover/failback and game days prove the runbooks, RTO/RPO measurements and cache warm-up.
6. An EU tenant's PII stays in the EU, and a deletion request removes or irreversibly anonymizes it across replicas, caches, derived views and backups under policy.
7. After corruption or a bad deploy, the platform restores from backups/PITR, reconciles money with PSP evidence and resumes traffic within target.

### In scope

- Per-workload replication, consistency, conflict and DR strategy; region/AZ topology; traffic steering; control plane and fencing.
- Read-your-writes for profile/session; active-active feed and merge policy; single-writer ledger and idempotent payment acceptance.
- Residency partitioning, deletion, backup/PITR, restore and corruption recovery; observability, SLOs, drills and cost.
- Everything needed to reason about RTO/RPO and prove them; not a build plan for one cloud vendor.

### Out of scope

- Full designs already covered by dedicated notes: [Payment Gateway, Wallet & Ledger](hld-design-payment-ledger.md), [News Feed](hld-design-news-feed.md), [Identity & Auth](hld-design-identity-auth.md), [Notification](hld-design-notification.md), [Observability](hld-design-observability.md), [Job Scheduler](hld-design-job-scheduler.md) and [Chat System](hld-design-chat-system.md).
- Cloud provider internals, contract/legal decisions, actual vendor selection and jurisdiction-specific legal advice beyond labelled assumptions.
- Fraud-model training, PSP acquiring internals, tax/FX accounting and media storage/CDN product design.

### Assumptions and constraints

- **Assumption:** 200M MAU, 20M DAU; 3 primary regions (US, EU, APAC) plus global edge. Traffic split roughly US 45%, EU 30%, APAC 25%; EU PII must remain in EU-region storage and processing (organization requirement).
- **Assumption:** global peak 50k read QPS, 5k write QPS, payments 1k TPS peak; cross-region RTT 80–200 ms; intra-region AZ RTT single-digit ms.
- **Assumption:** profile/session and feed are PII-adjacent; EU PII is classified Restricted and EU residency is enforced. Cost centre exists with budget pressure; active-active for every workload is not assumed affordable.
- **Assumption:** deployments are regional cells; one global control plane and an additional fourth-region DR site. Cloud primitives assumed available (global DNS/Anycast, regional load balancers, managed/self-hosted relational KV, object storage, KMS, message bus).
- **Target:** platform availability 99.99% monthly; profile/feed RTO 5–15 min and RPO 1–5 min; payments RPO 0 in-region and a stated cross-region policy with reconciliation; EU PII 100% resident; no duplicate posted charge per idempotency key.
- **Constraint:** no global synchronous commit for user-facing feed/profile writes across 80–200 ms RTT; every acknowledged write has a durable home region and an explicit ownership epoch. Regional failover must not produce two ledger writers.
- **Assumption (growth):** 1-year traffic 1.6×, 5-year 4×, planning for a 10× step and a 100× stress question.

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Users are served by the nearest healthy region and requests keep working during planned failover or region loss. | During a drill, ≥99.9% of requests in the incident window succeed or return a documented degraded response; no redirect loops; failover gate passes. |
| FR2 | P0 | A committed profile/session write is read-your-writes for that user in every healthy region. | Read after write from any region returns the committed version, or the read waits/forwards to the home and returns it within the latency bound. |
| FR3 | P0 | Feed reads and writes are active-active across regions; posts remain available and concurrent interactions merge without loss. | Accepted writes survive one region loss; merged results are deterministic; duplicate events are absorbed. |
| FR4 | P0 | Payment acceptance is idempotent and ledger money movement is committed exactly once per idempotency key, including retries and failover. | Retrying the same key returns the same payment; no second charge or ledger posting; ambiguous PSP outcomes are reconciled. |
| FR5 | P0 | EU tenant PII is stored/processed only in the EU region; residency is enforced at write and verified at read. | 100% of EU PII entities and derived copies in EU stores; masked/ID-only exports elsewhere; automated residency check passes. |
| FR6 | P0 | The platform recovers a lost region or corrupted data within the stated RTO/RPO with an auditable restore process. | Restore drill meets RTO/RPO; ledger reconciles against PSP evidence; data deleted after restore if it was within retention. |
| FR7 | P1 | Planned failover and failback are reversible, rehearsed operations that drain, fence and warm before cutting over. | Runbook executes successfully in game day; no split-brain writes; cache hit ratio and latency recovered before unfencing. |
| FR8 | P1 | Tenant admins and the DPO can delete a user's data across live replicas, caches and backups under policy with evidence. | Request completes within live SLA, backups age out within stated window, deletion/retention report is generated. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Global serving availability | 99.99% monthly; a single region loss is a capacity/latency incident, not an outage | Global consumer expectations and contractual SLOs. |
| Latency (profile) | Profile read p50/p95/p99, in-region | 20 ms / 60 ms / 150 ms | Dominates navigation and session refresh. |
| Latency (profile RYW) | Cross-region RYW read p99 | ≤400 ms when forwarding to home | Bound the read-your-writes cost at 80–200 ms RTT. |
| Latency (feed) | Feed read p99; post accept p99 | 200 ms; 300 ms accept, fan-out p99 ≤5 s | Feed reads must feel local; fan-out can be asynchronous. |
| Latency (payment) | Charge accept p99 excluding PSP; status read p99 | 300 ms; 100 ms | Payment UX is sensitive; PSP latency is external. |
| Throughput | Peak reads/writes/payment TPS | 50k QPS reads, 5k QPS writes, 1k TPS payments | Sizing from section 4; headroom to 2× before scale-out. |
| Scalability | Horizontal growth | 10× traffic via shard/region scale-out without API or invariant break | Business growth must not require a rewrite. |
| Durability | Acknowledged writes | All acknowledged profile/feed writes survive one region loss; ledger survives AZ loss with backups + archive | Durability is per-workload, not one global number. |
| Consistency (profile) | Read-your-writes | Strong per user; versioned writes, reject stale `If-Match` | Session/profile edits are user-visible and must not silently revert. |
| Consistency (feed) | Eventual merge | Federated eventual, causal where comments/replies need order; likes counted crisply | Availability and low latency beat global linearizability for social content. |
| Consistency (payments) | Ledger correctness | Linearizable per ledger shard/account; at-most-once charge per idempotency key | Money invariants cannot be repaired by user-visible merge. |
| Privacy & residency | EU PII location | 100% in EU region; zero Restricted PII on non-EU replication lanes; detected within 1 h of violation | Residency is a compliance obligation, not a preference. |
| Security | Control/data plane | mTLS, per-region keys/BYOK where contracted, tenant isolation, audited break-glass | A cross-region control plane expands the blast radius. |
| DR (profile) | RTO/RPO region loss | RTO ≤15 min, RPO ≤1 min | Async replication suffices; user can tolerate small stale window with explicit mismatch. |
| DR (feed) | RTO/RPO region loss | RTO ≤5 min, RPO ≤5 min | Active-active regions; loss is rare and content is reconstructible. |
| DR (payments) | RTO/RPO region loss | RPO 0 for acknowledged posts in-region; cross-region RPO ≤30 s + reconciliation gap; RTO ≤30 min | Cross-region sync commit would cost 80–200 ms; use journal shipping and PSP reconciliation. |
| Observability | Detectability | SLO breach alerts ≤5 min; per-region dashboards; RTO/RPO measured every drill | You cannot claim a guarantee you never measure. |
| Cost | Serving + DR unit economics | Serving cost ≤USD 20 per million requests (target); DR capacity ≤20% of production spend | Egress and duplicate warm capacity dominate multi-region bills. |

## 4. Capacity Estimation

Every input is **Assumption**, **Target**, or **Derived**.

### Users and traffic

- **Assumption:** 200M MAU, 20M DAU, 200M registered profiles; traffic split US 45%, EU 30%, APAC 25%.
- **Assumption:** avg reads 17k QPS (≈1.47B/day, ≈73/DAU), peak factor 3 → **Target** 50k read QPS; writes avg 1.7k QPS (≈147M/day, ≈7/DAU), peak factor 3 → **Target** 5k write QPS; read:write ≈10:1.
- **Derived:** profile/session writes are ~40% of writes ≈2k QPS peak; feed posts/interactions ~60% ≈3k QPS peak.
- **Assumption:** payments avg 200 TPS (≈17.3M/day), peak factor 5 → **Target** 1k payment TPS peak; 4 ledger postings/payment.

### Data and write volumes

- **Assumption:** profile row 4 KB, session 2 KB, feed event 1 KB, payment record 2 KB, ledger entry 500 B, outbox event 1 KB.
- **Derived:** profile raw = 200M × 4 KB ≈ 800 GB; with versions/3-AZ copies ≈2.4 TB; sessions hot ≈0.3 TB with TTL.
- **Derived:** feed events ≈88M/day × 1 KB ≈88 GB/day; 30-day hot ≈2.6 TB/region, ×3 active regions ≈8 TB; 1-year archive ≈32 TB logical.
- **Derived:** payments/ledger ≈17.3M × (2 KB + 4 × 0.5 KB) ≈69 GB/day; 7-year retention ≈176 TB logical, plus indexes/backups ≈400 TB; hot window 13 months.
- **Derived:** total hot working set ≈30–50 TB, cold/backup archive ≈300–600 TB at current scale. **Implication:** tier cold ledger/backups to object storage; keep only hot partitions/caches in region.

### Cross-region replication and bandwidth

- **Assumption:** cross-region RTT 80–200 ms, loss/lag bursts; intra-region AZ RTT ≤2 ms.
- **Derived:** profile CDC peak 2k/s × 4 KB ≈8 MB/s per origin (~64 Mbps); feed stream ≈88 GB/day ≈1 MB/s avg, 3× peak plus fan-out ≈30 MB/s; ledger journal 1k TPS × 4 × 500 B ≈2 MB/s. Aggregate ≈40–60 MB/s per critical region pair (~0.5 Gbps), plus backups/snapshots (off-peak).
- **Assumption:** monthly cross-region egress budget at average 20 MB/s ≈52 TB/month; at USD 0.02–0.08 per GB of egress this is ≈USD 1.0k–4.2k/month per pair before compute, hence **Target:** compress/batch CDC and replicate only needed entities/columns.
- **Derived latency implication:** sync cross-region quorum on profile/feed writes adds 80–200 ms and makes remote-region outage a write-availability problem; it is rejected except for a small control-plane/quorum set.

### Growth

- **Assumption:** 1-year traffic 1.6× (~80k reads QPS, ~8k writes QPS); 5-year 4× (~200k reads QPS, ~20k writes QPS, ~4k payment TPS).
- **Target/Planning:** 10× = 200M DAU, 500k reads QPS, 50k writes QPS, 10k payment TPS; 100× = 2B DAU, 5M reads QPS, 500k writes QPS, 100k payment TPS.
- **Implication:** 10× requires more shards and probably a fifth/sixth region, not bigger servers; 100× forces re-partitioning (e.g., sub-sharding profiles by tenant/home and hierarchical feed fan-out), edge caching and a multi-tenant control plane. Ledger throughput at 100× needs per-home-shard splitting and possibly a global quorum design only for cross-currency settlements.

## 5. API Design

Representative global endpoints. All require OIDC bearer auth (short-lived JWT) with tenant and home-region claims; service-to-service uses mTLS. Region selection is sticky per session except during drain/failover.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /v1/me/profile` | user/token | Read own profile; served locally if replica catches up, else forwarded to home |
| `PUT /v1/me/profile` | user/token + `If-Match` | Versioned profile update in home region; returns RYW version token |
| `POST /v1/sessions` | user/token | Create/refresh a session at the user's home region; returns expiry and RYW version |
| `GET /v1/feed` | user/token | Cursor-paginated feed timeline; region-local read model |
| `POST /v1/feed/posts` | user/token + `Idempotency-Key` | Active-active post creation and fan-out |
| `POST /v1/payments/charges` | user/token + `Idempotency-Key` | Idempotent charge/payment intent; home-shard ledger posting |
| `GET /v1/payments/charges/{id}` | user/token | Status/receipt read; monotonic states |
| `GET /v1/tenants/{tenant_id}/placement` | tenant admin | Read residency/home-region placement and allowed regions |
| `POST /v1/ops/regions/{region}/drain` | break-glass SRE | Planned drain/failover control-plane action, dual-approved |
| `GET /v1/ops/regions` | SRE | Health map, drain state, epochs, failover status for operators |

Routing and residency headers/claims: `X-Nimbus-Region: auto|us|eu|apac` is a hint only; the server routes by token claims (`home_region`, `tenant_residency`), never by client header alone. EU PII endpoints reject requests targeting non-EU serving for EU tenants with `403 RESIDENCY_BLOCKED`. Region health is exposed as `X-Nimbus-Served-By` and `X-Nimbus-Degraded: true` on degraded responses.

```http
PUT /v1/me/profile
Authorization: Bearer <jwt>
If-Match: "v42"
X-Nimbus-Region: auto

{"display_name":"Ada","locale":"en-GB","avatar_id":"a_9"}
```

```json
{
  "data": {"user_id":"u_123","display_name":"Ada","locale":"en-GB","version":43,
           "home_region":"eu","served_by":"eu"},
  "ryw_token": "v43@eu",
  "warnings": []
}
```

```http
POST /v1/payments/charges
Authorization: Bearer <jwt>
Idempotency-Key: 4f2a1c9e-9b7d-4bb0-8a08-2b9d3f6a1111
X-Nimbus-Region: auto

{"tenant_id":"t_7","amount_minor":2500,"currency":"USD","payee_id":"m_42",
 "client_request_id":"cart-889","method_token":"pm_abc"}
```

```json
{
  "payment_id": "pay_9f31",
  "state": "AUTHORIZED",
  "next": "poll_or_webhook",
  "ledger_tx": "tx_77ab",
  "region": "us",
  "reconciliation": {"psp":"psp_a","idempotency_key":"4f2a1c9e-9b7d-4bb0-8a08-2b9d3f6a1111"}
}
```

Deletion and deletion-status endpoints are modelled as tenant-scoped asynchronous jobs; a `DELETE /v1/users/{id}` returns `202` with job id, and `GET /v1/ops/deletion-jobs/{id}` reports per-store progress (live, replica, cache, backup expiry).

Pagination uses opaque keyset cursors (`next_cursor`, `limit` ≤100), never offsets across regions; a cursor encodes the snapshot region/epoch and merge high-water mark, so replay after failover is deterministic. Idempotency keys are scoped to `(tenant_id, authenticated_principal, key)` with retention 72 h for API replay and 7 years for financial records; the payment key is also forwarded to the PSP so provider-side dedupe closes the timeout ambiguity.

Rate limits are per principal/tenant/route and enforced at the edge with regional tokens; global quotas are aggregated asynchronously (approximate, prioritized by payment/revenue traffic). Versioning uses `/v1` plus additive fields and `Warnings`/feature flags; breaking changes get a new major path and a migration window.

Errors map to explicit failure semantics:

| Status | Code | Meaning / client action |
|---|---|---|
| 400 | `INVALID_CURSOR` | Cursor expired or from a drained region snapshot; restart listing |
| 403 | `RESIDENCY_BLOCKED` | Request would move EU PII outside EU; retry via EU endpoint |
| 409 | `VERSION_CONFLICT_INVALID_IDEMPOTENCY` | `If-Match` stale or same idempotency key with different payload; re-read/reconcile |
| 421 | `WRONG_REGION` | Region hint stale; follow `Location`/re-route token without dropping the request |
| 425 | `REPLAY_NOT_READY` | Failover in progress; retry after `Retry-After` with same idempotency key |
| 429 | `RATE_LIMITED` | Backpressure; honor `Retry-After`, exponential backoff with jitter |
| 503 | `REGION_DRAINING` / `REGION_UNAVAILABLE` | Target region draining/failed; route may retry another region with resume marker |
| 503 | `DEGRADED_READ_AS_OF` | Stale read offered with `as_of` version; client can accept or forward to home |

All writes accept replay after region failover only through the same idempotency key; unknown outcome states are surfaced as `PENDING_RECONCILIATION`, never as success or permanent failure. AuthZ enforces tenant isolation on every query and object key; operators use a separate audited control-plane role, and tenant admins cannot move a tenant across a residency boundary.

## 6. Data Model

Data is tagged by classification (Public, Internal, Confidential, Restricted-PII) and tier (hot, warm, archive). Ownership is per workload and home region; the control-plane mapping is authoritative. `tenant_id`/`user_id` is the routing and isolation key.

| Entity | Key / partition | Home & replication topology | Consistency model | Classification / lifecycle |
|---|---|---|---|---|
| `user_profile` | PK `user_id`; shard by `home_region` then hash | US/EU/APAC home; sync multi-AZ quorum; CDC to other regions for read replicas, filtered for EU PII | Linearizable at home; read-your-writes via version/forwarding | Restricted (name, email, locale); account life, soft delete then purge |
| `user_session` | PK `session_id`; partition by `(user_id, session_id)` | Home = user's home; sync multi-AZ; no cross-region session content for EU | Strong at home; revocation via epoch | Restricted; TTL ≤30 days, revoked sessions kept 90 days for audit |
| `activity_event` | PK `(actor_id, event_id)`; partition by `actor_id` + time | Active-active in all allowed regions; async cross-region bus, multi-writer | Eventual; causal metadata for replies; CRDT counters for likes | Confidential; hot 30d, archive 1y |
| `feed_timeline` | PK `(viewer_id, cursor)`, materialized per region | Derived per region from events; rebuilt asynchronously | Eventual read model; per-user merge | Confidential; TTL 30d, rebuildable |
| `payment_intent` | PK `payment_id`; partition by home shard + tenant | Single home region, consensus group, sync multi-AZ; journal async to DR | Strong/linearizable per shard; idempotent by key | Restricted (financial); 7 years |
| `ledger_account` | PK `(shard_id, account_id)`; shard by owner + currency | Single-writer home shard; consensus; immutable entries | Linearizable per account; double-entry sum zero | Restricted; account life, entries 7 years |
| `ledger_entry` | PK `(account_id, seq)` append-only | Same as ledger, quorum replicate, WORM archive | Strictly ordered per account | Restricted; 7 years, immutable |
| `outbox_event` | PK `(home_shard, seq)` | Written in same transaction as state change; relayed per shard | Exactly-once effects via consumer dedupe; at-least-once delivery | Internal; retention until checkpoint + 7d |
| `replication_checkpoint` | PK `(source_region, target_region, stream)` | Small global metadata store; sync replicated control plane | Durable, monotonic | Internal; long-lived |
| `conflict_metadata` | PK `(entity_id, version)` on events | Stored with feed events and tombstones | Hybrid logical clock + version vector | Internal; follows entity lifecycle |
| `residency_tag` | PK `(tenant_id, entity_scope)` | Authoritative in control-plane placement store, mirrored read-only to regions | Strong placement reads; write gate | Internal; audit retention |
| `tenant_placement` | PK `tenant_id` | Control-plane consensus group; policy version | Strong; changes require dual approval | Internal; audit forever |
| `cache_entry` | Key `(region, namespace, key)` | Regional cache only; PII caches encrypted and TTL-bounded; no EU PII in non-EU caches | Best-effort; versioned invalidation | Inherits entity class; TTL ≤1h, flush on drain |
| `backup_snapshot` | Key `(region, entity, snapshot_id)` | Region-local object storage; EU snapshots in EU; cross-region copy only for non-EU derived/feed | Immutable; PITR logs | Restricted/Confidential; retention per policy |

Partitioning/sharding: profiles and sessions shard by `user_id` hash inside a home region; ledgers shard by account/owner into single-writer Raft-style consensus groups with a deterministic hash so a failover target knows every shard; feeds shard by actor and fan out into per-viewer timelines. Replication topologies: synchronous quorum within region (AZ failure RPO 0 for acked writes), asynchronous CDC/event streams across regions for derived and eventual data, and asynchronous journal shipping for ledger DR. Cross-region streams never carry Restricted EU PII; a column-level policy/filter is enforced at the replication source and verified by canary.

Lifecycle: live stores hold hot data; profiles soft-delete then purge via job; feed events expire from hot timelines at 30 days and archive at 1 year; ledger entries and financial records keep 7 years (assumption) with WORM archive; backups expire per schedule. Deletion is a tombstone propagated across streams, followed by cache purge/deletion and backup expiry or crypto-shred receipt.

Schema evolution: additive nullable fields first, backfill asynchronously per shard, dual-read behind a flag, then dual-write and cutover; a schema version column travels with each event so consumers can skip/upgrade. Rebuildable views (timelines, projections) are dropped/rebuilt from the event log rather than migrated in place. Index changes are online builds with shadow reads.

Consistency per entity is explicit: strong at home for profile/session/ledger, eventual and causal for feed and timelines, durable-metadata monotonic for checkpoints. Conflict metadata (version vectors, HLC, region id, event id) recovers true ordering across regions; tie-breaks are deterministic and only applied to mergeable social fields. EU placement is enforced by a write gate that checks `residency_tag` before persistence, and by a separate-collection/region structure so a bug in application code cannot silently co-locate EU PII.

## 7. High-Level Architecture

```mermaid
flowchart TB
  USERS["End users & clients"] -->|"HTTPS"| EDGE["Global edge: Anycast, TLS, WAF, CDN, rate limit"]
  EDGE -->|"routing hint / token claims"| GTM["Global traffic steering: DNS/GSLB, health, latency, residency"]
  GTM -->|"US traffic"| US_LB
  GTM -->|"EU traffic"| EU_LB
  GTM -->|"APAC traffic"| AP_LB
  CP["Global control plane: health map, epochs, tenant placement, runbooks"] -->|"weights, drain, failover"| GTM
  CP -->|"fencing epochs & config"| US_LB
  CP -->|"fencing epochs & config"| EU_LB
  CP -->|"fencing epochs & config"| AP_LB
  subgraph USC["US regional cell"]
    US_LB["Regional LB + API/domain services"] --> US_PROFILE[("Profile store: US home shard, sync 3-AZ")]
    US_LB --> US_SESSION[("Session store: US home")]
    US_LB --> US_FEED[("Feed event store + regional timelines")]
    US_LB --> US_LEDGER[("Ledger shards: US home, consensus")]
    US_LB --> US_BUS["Regional event bus + outbox"]
    US_PROFILE --> US_PROFILE_R[("Intra-region replica")]
    US_LEDGER --> US_LEDGER_R[("Consensus followers, intra-region")]
  end
  subgraph EUC["EU regional cell + EU PII residency boundary"]
    EU_LB["Regional LB + API/domain services"] --> EU_PII[("EU profile/session: EU PII only")]
    EU_LB --> EU_FEED[("Feed event store + regional timelines")]
    EU_LB --> EU_LEDGER[("Ledger shards: EU home, consensus")]
    EU_LB --> EU_BUS["Regional event bus + outbox"]
    EU_PII --> EU_PII_R[("EU replica only, sync 3-AZ")]
    EU_LEDGER --> EU_LEDGER_R[("Consensus followers, EU")]
  end
  subgraph APC["APAC regional cell"]
    AP_LB["Regional LB + API/domain services"] --> AP_PROFILE[("Profile read replica + RYW forwarder")]
    AP_LB --> AP_FEED[("Feed event store + regional timelines")]
    AP_LB --> AP_LEDGER[("Ledger shards: APAC home, consensus")]
    AP_LB --> AP_BUS["Regional event bus + outbox"]
  end
  US_FEED -->|"async active-active fan-out"| EU_FEED
  EU_FEED -->|"async active-active fan-out"| US_FEED
  US_FEED -->|"async active-active fan-out"| AP_FEED
  AP_FEED -->|"async active-active fan-out"| US_FEED
  EU_FEED -->|"async active-active fan-out"| AP_FEED
  AP_FEED -->|"async active-active fan-out"| EU_FEED
  US_PROFILE -->|"async CDC, pseudonymized only"| AP_PROFILE
  EU_PII -->|"filtered CDC: IDs + counters, no PII"| US_PROFILE
  EU_PII -->|"filtered CDC: IDs + counters, no PII"| AP_PROFILE
  US_BUS -->|"global replication stream + dedupe"| GLOBAL_BUS["Global event replication"]
  EU_BUS -->|"global replication stream"| GLOBAL_BUS
  AP_BUS -->|"global replication stream"| GLOBAL_BUS
  GLOBAL_BUS -->|"derived events"| US_FEED
  GLOBAL_BUS -->|"derived events"| EU_FEED
  GLOBAL_BUS -->|"derived events"| AP_FEED
  US_LEDGER -->|"async journal ship"| DR_LEDGER[("DR ledger store: fourth region")]
  EU_LEDGER -->|"async journal ship (EU-contained)"| DR_EU[("EU DR store")]
  AP_LEDGER -->|"async journal ship"| DR_LEDGER
  US_PROFILE -->|"snapshots + PITR logs"| BACKUP[("Backups: region-local; EU backups in EU")]
  EU_PII -->|"snapshots + PITR logs"| BACKUP
  DR_LEDGER --> DR_SITE["DR site: pilot-light compute, restore & reconciliation"]
  BACKUP --> DR_SITE
  DR_SITE -->|"restore, verify, cut over"| CP
  US_LB --> OBS["Global observability: SLOs, replication lag, RPO/RTO, synthetic checks"]
  EU_LB --> OBS
  AP_LB --> OBS
  OBS -->|"alerts + drill results"| CP
```

Components: global edge (Anycast, TLS, WAF, CDN, rate limits); traffic steering (DNS/GSLB + health + residency-aware routing); regional cells (LB, stateless API/domain services, per-workload stores, event bus, outbox relay, caches); control plane (source of truth for tenant placement, epochs/fencing, drain state, health map, runbook automation and feature flags); global event replication with dedupe; region-local backups + PITR; DR site with pilot-light compute, restore and reconciliation; regional caches (profile/session cache, feed timeline cache); observability pipeline. Ledger data is never served active-active; each ledger is single-writer in a home region, with a consensus quorum inside it and async journal shipping to its DR store.

Request flow (happy path):

1. Client resolves the edge via Anycast/DNS; edge authenticates, rate limits and routes by token `home_region`/tenant residency + latency health. (S)
2. Profile write goes to the home region; the API takes a lease/fencing token, writes to the local consensus/replicated store and commits with `If-Match`. (S) A sync replica inside the region must acknowledge. (S)
3. The commit emits an outbox event in the same transaction; the relay publishes CDC to other regions asynchronously. (A)
4. A follow-up profile read in another region checks the RYW token/version; if the local replica is behind it forwards to home (or waits boundedly), returning the committed version. (S)
5. Feed post is accepted in the user's active region, written locally and published to the global event replication stream; facets/likes use CRDT operations; timelines materialize asynchronously. (S accept, A fan-out)
6. Payment API checks idempotency at the tenant's ledger home, forwards to the PSP with the same key, then commits the ledger posting in the home consensus group and emits a webhook/outbox event. (S)
7. Observability collects per-region latency/errors, replication lag and failover state; synthetic probes continuously verify residency and region health. (A)

Failure/drain flow: the control plane marks the region draining, stops new write leases, flushes outboxes, catches replicas up, raises an epoch, and only then shifts DNS/steering weight; in-flight idempotent retries resume in the new owner with the same keys. (S control actions, A replication).

Storage/caching choices: relational/consensus stores for profile/session/ledger because invariants and multi-row transactions dominate; event logs/append-only streams for feed and outbox for replay and fan-out; region-local cache for hot profile/feed reads to cut latency and database load; object storage for backups/archive to get cheap durability and lifecycle tiering. See [Databases & Storage](hld-databases.md), [Messaging & Async](hld-messaging.md), [Caching](hld-caching.md), [CAP & Consistency](hld-cap-consistency.md).

## 8. Component Deep Dives

### 1. Per-workload consistency and replication

**Profile/session — single-writer home plus read-your-writes.** Writes for a user always go to the home region and commit through a local consensus/replicated store with sync multi-AZ replicas (RPO 0 in-region). Cross-region replication is asynchronous CDC with 1–5 min lag target. RYW is enforced by version tokens: a committed write returns `version@home`; any read within that session or carrying that token must see `version` or newer. The reader either reads locally when the replica checkpoint is sufficient, or forwards the read to home (bound p99 400 ms across region RTT). This keeps ownership simple and consistent, avoiding multi-writer profile conflicts. Cost: a home-region loss temporarily blocks profile writes until fencing promotes a new home; reads degrade to stale with an explicit `as_of`, never silently. Alternative considered: a quorum spanning regions for RPO 0 everywhere. Rejected because 80–200 ms RTT raises p99 and a loss of any region would threaten write availability for all. Session stickiness is route affinity, not a data guarantee; we prefer the explicit version check.

**Feed — active-active, eventual, CRDT where merge matters.** Feed reads are served locally from per-region timelines. Posts are accepted in the serving region (or the user's feed home for the ordering strip) and propagated asynchronously via the global event stream; each post has a globally unique `event_id` and HLC timestamp. Likes are PN counters/OR-sets, replies reference parent events with causal metadata, deletes are tombstones with retention. Events carry a region id and are idempotently applied with a dedupe store. Regional fan-out is 3-way and bounded: popular actors materialize at read time (pull) while ordinary actors push to follower timelines. Lookups are normalized by `(event_id, region)` and conflicts are resolved deterministically. This gives PA/EL-style availability for social content and accepts replica lag; the user-visible contract is "your post appears locally immediately, elsewhere within seconds" and "like counts converge without double counting." Alternative considered: single-writer feed for stronger ordering. Rejected: it adds 80–200 ms to every post and makes a remote region failure block social writes, for content that is inherently mergeable.

**Payments/ledger — single-writer home shard on consensus, no multi-writer.** Each ledger shard has exactly one writer in its home region, selected through a Raft-style consensus quorum within the region (leaders are per shard, not global). Committed entries require a quorum; a second concurrent writer cannot exist because leases and epochs are stored in consensus and fenced at the storage layer. Idempotency keys are persisted by the writer before any PSP call, and the same key is sent to the PSP. External calls and ledger writes are coordinated by a state machine (pend → authorize → capture → post) and an outbox; there is no cross-region 2PC. Cross-region durability comes from asynchronous journal shipping; on region loss, the DR site and PSP statements determine which intents are safe to replay. Any location claiming an old epoch is rejected (`STALE_EPOCH`). Alternative considered: a globally replicated ledger (quorum spanning regions) or external strongly consistent database. It can yield cross-region RPO 0 but costs 80–200 ms per commit and couples write availability to multiple regions; acceptable for a small settlement ledger, not for 1k TPS user payments. See [Payment Gateway, Wallet & Ledger](hld-design-payment-ledger.md).

### 2. Global traffic steering, failover and failback

Steering is layered: Anycast edge absorbs attacks and terminates TLS; global DNS/GSLB health-based steering selects regions by latency and capacity; the API additionally validates the token's home/residency claim. Health checks are shallow for GTM (edge reachability, regional LB, auth dependency) and deeper inside the control plane (DB primary, ledger quorum); a deep probe that itself depends on the data plane must not be the only basis for steering or a regional DB incident becomes a global DNS outage. DNS TTLs are kept moderate (e.g., 30–60 s for failover records) with synchronized lowering before planned maintenance; sticky routing uses user tokens/pinning, not long-lived LB cookies, so a failover does not strand sessions.

Planned failover/failback is a drain, not a flip. 1) Control plane marks the region draining and announces via TTL/weight change; 2) new leases/epochs for moving shards are blocked and a target epoch is pre-incremented; 3) outboxes flush, replication checkpoints are verified, and target stores are caught up; 4) caches are warmed at target (profile/session, hot timelines), and synthetic checks pass; 5) callers fail over with the same idempotency keys; 6) once clean, the target is unfenced. Failback reverses the flow: drain source, move ownership with epoch CAS on `tenant_placement`, catch up, warm, verify, then restore weights. Ownership changes for non-resident data use epoch fencing; EU PII ownership can only move to another EU-region store or stay, never to US/APAC.

Unplanned region loss is detected by missing health, steering probes, replication lag and error-rate spikes; the incident commander can steer at the edge even if the control plane is degraded ("static stability": precomputed target weights and locally cached steering instructions). The design must prevent split-brain: no two writers for a ledger shard (consensus/epoch), no simultaneous profile homes (fencing token on promotion), and no feed problem (idempotent merge). A partitioned region is treated as failed for writes; when it returns, its stale writes/epochs are rejected and it resyncs from the new owner rather than rejoining as a writer. cache stampedes are avoided by request coalescing, probabilistic early expiry and pre-warming before traffic. Failover is complete only when the idempotency layer confirms no dangling payment intent; PSP reconciliation runs immediately after payment failover.

### 3. Conflict resolution, idempotency and user-visible merge policy

Profiles use optimistic concurrency, not last-writer-wins: each user/tenant is single-writer, writes require `If-Match`/version, and the API rejects stale clients with `409` plus the latest state. Independent fields have field-level ownership so a locale edit does not erase a display-name edit; the client may reapply. Security-relevant fields (email, MFA, recovery) are never auto-merged and require re-authentication. For feed, immutability and idempotency do the heavy lifting: posts are append-only with unique IDs; edits are versioned with HLC and LWW only within the same author-visible object; likes are CRDT counters with per-user dedupe sets; deletes are tombstones that win over late writes. Comments/replies use causal parent references; an out-of-order child waits/retries until the parent arrives. User-visible merge policy: "your posts appear now; follows/likes converge; a deleted post stays deleted; edits show the latest edit." Profile concurrent edits surface a conflict UI/retry rather than a surprising silent win.

Idempotency/outbox: every state-changing handler checks a durable idempotency record before doing work; keys are scoped by tenant+principal+operation and store the request hash so a mismatched retry returns `409`. State changes and outbox inserts share one local transaction; relays publish at least once; consumers apply at most once through dedupe tables keyed by event id, or store the effect idempotently. PSP calls are preceded by an intent write; if the response is lost, the same key is queried/retried and reconciled. Cross-region transactions are avoided: cross-workload flows (payment → ledger → notification → feed/activity) are consistent local transactions plus asynchronous, idempotent events with compensation, not distributed 2PC.

### 4. Backup/PITR, corruption recovery, residency and deletion

Backups are per region and encrypted with region-local keys: continuous PITR logs plus periodic snapshots. For profile/session, PITR gives RPO ≤1 min and supports point-in-time restore to a side instance; for feed, snapshots are sufficient (derived/reconstructible, RPO ≤5 min); for the ledger, journal + snapshots + PSP/bank evidence, and every restore is reconciled before any traffic. Restoring over a live writer is forbidden: restore to a new shard/instance with the same epoch-fencing rules, verify invariants (sum-zero, idempotency ledger, PSP statement match), then cut over and only then retire the old shard. Corruption detection runs continuously: checksums/page validation, invariant jobs, canary reads and reconciliation breaks; a bad deploy triggers rollback or an epoch bump with the last known-good schema/version. Because backups may contain data since legally deleted, deletion records/tombstones are applied to restored data before cutover; backups themselves expire per policy, and crypto-shredding keys can shorten effective retention. EU backups stay in EU; the EU DR store is EU-contained; no EU PII is copied to the US/APAC or global DR site.

Residency and deletion: `tenant_placement` is the authoritative mapping of tenant → allowed regions and home region; writes are gated by a residency tag check at the application and at the storage layer, and replication filters run at the source. DSAR/deletion fans out as an asynchronous, idempotent job: revoke/delete live profile/session, cascade to caches and timelines, tombstone feed events, expire backups by policy, and record per-store evidence. Because feeds are derived, rebuild jobs must respect tombstones; a rebuilt timeline must not resurrect deleted content. Residency violation is a P0 security incident: detect via synthetic residency probes and replication-lane assertions, quarantine the affected stream, preserve audit, and report per the compliance regime. Cost of active-active vs pilot-light/backup is treated as a first-class decision in the matrix below and section 13: active-active buys RTO minutes at the price of duplicate hot capacity and egress; pilot-light buys cost at RTO hours unless runbooks can restore/warm within the target.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Profile/session replication | Single-writer home + sync multi-AZ + async cross-region CDC; RYW via version/forwarding | Global quorum / multi-writer profiles | Avoid cross-region write latency and profile conflict merges; accepts RTO 15 min/RPO 1 min. |
| Feed replication | Active-active multi-region events with CRDT/dedupe; async fan-out | Single-writer global feed | Low latency and availability matter more than global ordering; content is mergeable and reconstructible. |
| Ledger replication | Per-shard single-writer consensus in home region; async journal to DR; PSP reconciliation | Global consensus ledger / active-active money | Linearizable money invariants and no double-post; cross-region RPO 0 is rejected at 80–200 ms RTT and 1k TPS. |
| Traffic steering | Edge Anycast + GSLB health steering + token residency; static-stability fallback | Single global load balancer / deep-only health checks | Local failover, no global DNS outage from a DB probe; requires TTL/drain discipline and cached steering. |
| Failover model | Planned drain+fence, unplanned owner promotion with epochs; fourth-region pilot-light DR | Active-active all workloads; hot-hot every region | Right cost for per-workload RTO; some workloads wait minutes/hours, but money is never at risk. |
| Conflict resolution | Optimistic version checks for profile; CRDT/causal+tombstone for feed; no merge for ledger | LWW everywhere | LWW loses user edits and breaks money; stronger merge costs only where the workload needs it. |
| Backup/DR | Region-local encrypted PITR + snapshots; restores to new instances; EU-contained DR | Cross-region hot standby for everything | Cost and residency; pilot-light DR meets targets with reconciliation and drill discipline. |
| Residency/deletion | Separate EU cells/stores + write gate + filtered CDC; async deletion with backup expiry | Single global store with logical filters | Compliance boundary must be physical/structural, not a query filter; deletion needs cross-store evidence. |
| Cost model | Tiered active-active for feed/edge, active-passive pilot-light for DR, hot-only regional data | Uniform active-active | Egress and duplicate warm capacity dominate; align spend with RTO/RPO per workload. |

## 9. Distributed Systems Considerations

- **CAP/PACELC:** the design picks different corners per workload config; feed is availability-biased (AP/EL during partitions), profile is consistency-biased at home (CP for writes), payments are strictly consistency-biased with a small availability gap during unsafe failover. Partition events are expected, not exceptional.
- **Consensus, leader home shard and fencing:** ledger shards use per-shard consensus with leader leases; ownership is guarded by epochs and storage-level fencing tokens so a paused/partitioned old leader cannot commit. Control-plane placement changes use CAS on a placement version and dual approval.
- **Multi-region writes and conflicts:** only the feed is multi-writer; it uses globally unique event ids, dedupe, HLCs and CRDTs. Profiles and ledger never fork. Deterministic tie-breakers are defined for mergeable fields only.
- **Replication lag:** explicit per-stream lag SLOs (profile/ledger ≤1 min p99; feed ≤5 s typical, ≤5 min p99). Lag is monitored, exposed in reads (`as_of`) and gates failover catch-up. A lagging region is removed from write/read rotation.
- **Clocks and versions:** hybrid logical clocks + per-entity version; never trust wall clocks for cross-region ordering. Clock skew assumptions are bounded by periodic time sync; conflicts are ordered by version, not by raw timestamps. Version tokens drive RYW.
- **Distributed transactions/sagas across regions:** avoided for user writes. Cross-workload flows use local transactions, outbox events, idempotent consumers and compensation; no 2PC spanning regions. Payment external calls are state-machine-driven with reconciliation.
- **Idempotency and outbox:** durable idempotency records before side effects; transactional outbox; at-least-once delivery with idempotent consumers; dedupe TTL at least as long as retry horizons. Payment keys propagate to the PSP.
- **Backpressure, retries and circuit breakers:** per-tenant/route rate limits at the edge, queue-depth and latency-based shedding, exponential backoff with jitter and retry budgets, circuit breakers around cross-region forwarding, caching and PSP calls; no retry storms into a failing region.
- **Routing and DNS storms:** moderate TTLs, precomputed failover weights, health-check suppression during mass failures, request coalescing and cache pre-warm; avoid tight retry loops that amplify a control-plane or DNS outage.
- **Static stability and graceful degradation:** each cell can serve from local caches/config if the control plane is down; profile reads can degrade to stale-with-as_of; feed stays available; payments pause rather than risk inconsistency. Kill switches and feature flags are replicated.
- **Failover runbooks and no split-brain:** drain → fence → catch up → warm → steer → unfence; promotion requires epoch CAS; old-owner writes fail closed. Runbooks are tested in game days with rollback steps. See [Distributed Systems](hld-distributed-systems.md) and [CAP & Consistency](hld-cap-consistency.md).

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| Regional outage (US/EU/APAC) | Health probes, error spikes, missing writes, synthetic failures | Latency increase; requests move to nearest healthy region | Feed/profile remain available via other regions; ledger shards with home in lost region pause writes for that region | Control plane raises epoch, steers traffic; profile read-only/stale; ledger failover with reconciliation; replay outboxes | Profile writes paused until new home; feed converges; payments may be `PENDING_RECONCILIATION` |
| API instance / gateway failure | LB health checks, 5xx rate, container restarts | Transient failed requests on one instance | LB retries/reroutes to healthy instances; clients retry idempotently | Replace instance, regional autoscaling, drain bad node | At-most-once effects preserved by idempotency keys; in-flight writes either committed at home or retried safely |
| Availability-zone failure | Rack/AZ metrics, replica failures, consensus loss | Brief errors for in-flight requests; possible retry | Sync quorum keeps reads/writes if 2 AZs remain; single-AZ services degrade | Replace capacity, rebalance, re-replicate to third AZ | Acked writes RPO 0 if quorum survives; otherwise write pause |
| Network partition between regions | Replication lag, stream gaps, probing path failures, split reachability | Cross-region latency/errors; feed fan-out lag | Each side serves local reads; feed merges later; no cross-region profile writes | Reconnect and replay event streams with dedupe; resync lagging replicas | Feed eventual merge; profile/ledger ownership stays fenced to one side |
| Control plane / DNS failure | Steering probe failures, API errors on ops routes, DNS resolver alarms | Failover/drain actions stall; routing may continue on cached config | Cells keep serving with last-known config; static stability; local runbooks | Restore control plane from backups/leader election; disable unsafe automation | Management actions pause; no data-plane inconsistency; avoid DNS thrash |
| DB shard primary loss | Consensus leader change, heartbeat loss, error rates | Short write errors/timeouts within shard | Client retries idempotently; reads continue from replicas if allowed | Consensus elects new leader within quorum; failed node rejoins and catches up | No double commit via fencing; RPO 0 for acked in-region writes |
| Replication lag / queue buildup | Per-stream lag SLOs, queue depth, checkpoint age | Stale cross-region reads, delayed feed/timeline updates | Read-your-writes forwards to home; feed falls back to pull/older timeline | Scale consumers, replay from checkpoint, shed non-critical streams, throttle ingest | Bounded lag exposed via `as_of`; deletion/order may be delayed; RPO temporarily worse |
| Cache failure / stampede | Cache error rate, DB QPS spikes, latency alerts | Read latency spikes, possible timeouts | Request coalescing, stale-if-error, local in-process cache, load shedding | Warm caches from DB, reduce TTL, pre-expiry jitter, scale cache | Reads may be stale/possibly missing; no correctness impact if DB is source of truth |
| Corruption / bad deploy | Invariant checks, canary errors, checksum failures, SLO alarms | Errors or wrong results in affected shard/route | Roll back deploy/canary, disable feature flag, isolate shard | Restore PITR to new instance, verify invariants, reconcile ledger with PSP, cut over with epoch; rebuild derived views | Restore point loses writes after backup; ledger must reconcile and dedupe, never blind restore over live |
| Payment PSP outage | PSP error/timeout rates, reconciliation breaks | Payment attempts fail or hang pending | Retry with backoff, alternate PSP route if configured, queue safe retries | Idempotent replay; webhook/statement reconciliation; eventual capture/refund; user status remains honest | Payment state eventually consistent with PSP; no duplicate charge because key is reused |
| Residency violation | Synthetic probes, replication-lane assertions, DPO audit query | Compliance exposure; possible legal/reporting impact | Quarantine affected stream/store; block reads/writes for EU PII there; keep audit | Delete/purge leaked copies with evidence, root-cause fix, resync from EU-approved snapshot, notify DPO | Data already read may be unrecoverable; report per regime; feeds rebuilt from tombstones |
| Credential/control-plane compromise | Audit anomalies, auth failures, fraud signals | Possible unauthorized access or drain | Break-glass lockout, rotate keys, revoke sessions, block suspicious admin actions | Forensics, restore from clean backup, forced re-auth, key rotation, tenant notification | Audit must survive; residency evidence recomputed |

## 11. Security & Compliance

- **Residency and data handling:** EU PII is stored and processed in EU cells; `tenant_placement` and `residency_tag` gate writes; CDC filters drop Restricted PII before any cross-region lane. Synthetic residency probes run continuously and alerts are P0. Non-EU tenants' Restricted data is likewise pinned to their home region; only pseudonymized IDs/counters cross regions for feeds.
- **Encryption and keys:** TLS 1.3 in transit with mTLS service-to-service; AES-256 at rest across stores, caches and backups. Region-local KMS keys; BYOK is an organizational/contractual assumption where customers require it. Cross-region streams are encrypted and only carry permitted entities; key rotation and crypto-shredding are part of deletion.
- **Tenant isolation:** tenant id is part of every key and authorisation check; row-level/collection separation plus signed tokens; operator access requires break-glass with dual approval, time-bound elevation, session recording and audit. Tenant admins can view placement and request deletion but cannot bypass residency.
- **Identity and authorisation:** OIDC/short-lived JWTs with audience, tenant, home/residency and role claims; mTLS for internal control plane; separate break-glass credentials held offline; least-privilege runbook automation with human approval for failover/ownership changes. See [Identity & Auth](hld-design-identity-auth.md) and [Security & Compliance](hld-security.md).
- **PII/DSAR deletion across replicas/backups:** deletion job coverage by store; caches get versioned purge; derived timelines respect tombstones; backups expire on policy or are crypto-shredded; evidence reports show live completion and backup expiry. Process per applicable regime (e.g., GDPR-like obligations assumed; do not assert certification without an audit).
- **Audit, access and regulatory reporting:** immutable audit trail for control-plane actions, placement changes, break-glass, ledger adjustments and deletion jobs; retention aligned to financial and privacy policies; regulator reporting and breach notification runbooks; finance/PSP reconciliation evidence retained 7 years.
- **Abuse/fraud and DDoS:** edge WAF/DDoS mitigation, per-tenant rate limits, bot detection on payments, velocity/fraud checks, ledger-transfer restrictions and anomaly alerts; alert on idempotency-key abuse and cross-tenant queries.

## 12. Observability & Operations

- **Global SLOs and per-region SLIs:** availability, p50/p95/p99 latency per route and region, error rate, saturation, per-tenant fairness; global SLO dashboards with per-region drill-down and error budget burn alerts. Alerts route to incident command with region and workload labels.
- **Replication and DR observability:** per-stream replication lag/checkpoints, CDC queue depth, consensus leader changes, epoch/fencing rejections, RTO/RPO clocks in every drill, backup freshness/PITR window, restore success and deletion coverage. Measure RTO/RPO, do not assume them.
- **Health and failover state:** region drain/fence state, traffic weights, health map, static-stability config age, cache hit ratio and warm status, synthetic checks per path and per residency (including an EU-PII-canary that must never appear outside EU).
- **Logs/traces/metrics:** correlation (`request_id`, `tenant_id`, `region`, `epoch`, `event_id`, `payment_id`, `idempotency_key_hash`) across edge → region → store; avoid logging PII or raw tokens; cardinality controls on tenant/user labels; privacy-safe sampling. See [Observability](hld-design-observability.md) for the fundamentals.
- **Operations:** runbooks for drain/failover/failback, ledger failover + PSP reconciliation, profile home promotion, feed lag recovery, restore and residency quarantine; game days at least quarterly (planned failover + backup restore); canary/blue-green regional deploys with automated SLO gates; feature flags for routing and degraded modes; on-call escalation to security/DPO for residency and to finance for reconciliation. Synthetic transactions run continuously from each region and pair.

## 13. Cost Optimization

- **Egress is the first bill:** cross-region CDC/feed streams, backups and read forwarding. Compress and batch streams, replicate only columns needed, keep backups region-local, and cap RYW forwarding via replica freshness. Target monthly egress reductions of 30–50% by tiering non-critical streams.
- **Active-active vs pilot-light:** feed/edge gets active-active for latency and RTO minutes; profile uses async CDC; DR uses pilot-light compute with restore automation. Duplicate warm capacity and replication cost are traded against RTO; do not pay for hot-hot ledger DR at 1k TPS unless regulation requires it. DR capacity ≤20% of production spend (Target).
- **Storage tiering/lifecycle:** feed hot 30 days then archive; ledger 13-month hot window then WORM/object archive; backups lifecycle rules; PITR retention bounded. Compression and narrow schemas reduce both storage and egress.
- **Compute and caching:** stateless APIs scale horizontally; cache hot profiles/timelines regionally to cut cross-region reads; request coalescing and stale-if-error reduce database and egress; reserved capacity for steady regional baseline, spot/elastic for bursts.
- **Consistency/compliance cost:** residency cells increase operational overhead (no shared global admin shortcuts), and per-region keys/audit add fixed cost; justify against legal exposure. Idempotency/reconciliation work prevents duplicate PSP fees and chargebacks, so it pays for itself.
- **Observability and logging cost:** cardinality control, aggregated metrics for tenant dimensions, sampling of verbose traces, and retention tiering; keep audit and ledger evidence on a longer, cheaper store.
- **Unit economics:** target ≤USD 20 per million requests served and per-region cost visibility by workload/tenant; review egress, storage and DR lines monthly.

## 14. Scalability & Evolution

- **10× (200M DAU, 500k read QPS, 50k write QPS, 10k payment TPS):** add regions/cells and shard counts; add read replicas and edge cache; feed fan-out becomes the bottleneck → go more pull-based for celebrities, partition timelines per viewer shard, decouple fan-out workers. Ledger per-shard consensus still scales by adding shards. Control plane needs sharded placement decisions and cached steering.
- **100× (2B DAU, 5M read QPS, 500k write QPS, 100k payment TPS):** regional cells split by tenant/entity partition (sub-regions/cells of cells); profiles re-shard by tenant home; feed uses hierarchical multi-level fan-out or read-time merge; payment sharding by clearing/currency domain with settlement-level quorums; control plane moves from one global quorum to sharded tenant placement with cached read paths. Cross-region streams must be partitioned with quotas; metadata cardinality and DNS/steering scale are the next failures.
- **What breaks first:** single home-region write throughput for hottest tenants, feed fan-out amplify, replication stream partitions/consumers, control-plane/placement metadata, cache-fill QPS after failover, and per-region egress. Plan per-shard hot-key splitting and backpressure.
- **Evolution:** adding a region requires capacity, residency map update, bootstrap snapshots + catch-up replication, shadow/synthetic validation, then gradual traffic weighting and game-day failover/failback; new entity types declare class, home, consistency and residency at schema review; re-sharding uses dual-write/shadow-read then cutover with epoch fencing. Data migration and residency moves require dual approval and deletion of old copies.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 nearest healthy region | Global traffic steering + regional cells | GSLB/Anycast health steering, drain weights, static-stability fallback, no deep-only probes | Regional outage / control-plane failure | Planned failover game day; ≥99.9% success gate |
| FR2 profile RYW | Profile home store + RYW forwarder + CDC | `If-Match` versions, sync multi-AZ quorum, version-token read check/forwarding | Replication lag between regions | RYW consistency test suite × regions; p99 latency metric |
| FR3 active-active feed | Feed stores + global event replication | Unique event ids, dedupe store, CRDT counters, HLC/causal metadata, tombstone deletes | Network partition between regions | Partition drill; deterministic merge plus double-like tests |
| FR4 idempotent payments | Payment API + ledger home shards + outbox | Durable idempotency key before PSP call, per-shard consensus, epoch fencing, PSP reconciliation | DB shard primary loss / PSP outage | Retry storm tests; reconciliation and invariant job; failover payment drill |
| FR5 EU PII residency | EU cell stores + control-plane placement + filtered CDC | Residency tags gate at write, source-side CDC filters, EU-contained backups/DR | Residency violation | Synthetic EU-PII canary continuously; DPO audit query review |
| FR6 recovery within RTO/RPO | Region-local backups/PITR + DR site | PITR snapshots, restore to new instance, invariant/PSP verification, epoch-fenced cutover | Corruption / bad deploy / region loss | Quarterly restore drill; measured RTO/RPO in observability |
| FR7 planned failover/failback | Control plane + steering + runbooks | Drain/fence/catch-up/warm/steer/unfence with dual approval and rollback | Regional outage / AZ failure | Game day with independent incident command; cache warm metrics |
| FR8 deletion with evidence | Deletion jobs + caches + backups + audit | Async idempotent fan-out, tombstones, cache purge, backup expiry/crypto-shred, per-store report | Residency violation / DSAR | Deletion audit sample; backup expiry report; restore test respects tombstones |
| NFR availability 99.99% | Multi-region cells + steering + DR | Capacity headroom, static stability, graceful degradation and pause-not-risk failover | Regional outage / control plane / DNS | SLO burn alerts; monthly availability report; failover drill |
| NFR latency targets | Regional serving + forwarding bounds + caches | Local reads, bounded RYW forwarding, cursor reads, async fan-out | Cache failure / replication lag | Per-route p99 dashboards; synthetic latency probes; load tests |
| NFR throughput 50k/5k/1k | Sharded stores + regional APIs | Shard by user/shard/hash; horizontal stateless scale; backpressure and rate limits | Queue backlog / hot shard | Load test at 2× peak; queue-depth SLO review |
| NFR durability & consistency | Per-workload stores + consensus + outbox | Sync quorum in region, async replication, per-shard ledger consensus, invariant jobs | DB shard loss / region partition | Chaos tests, invariant checks, ledger sum-zero audit |
| NFR security/privacy | Residency boundaries, KMS, IAM, audit | mTLS/OIDC, per-region keys, tenant isolation, break-glass, audit | Credential compromise / residency violation | Access review; key rotation and pen-test; audit sample |
| NFR cost efficiency | Tiered architecture + DR sizing | Active-active only where RTO demands; pilot-light DR; lifecycle/egress controls | Budget overrun | Monthly unit-cost review; egress/storage cost dashboards |
| NFR observability | OBS + control plane | SLOs, lag/health/epoch metrics, synthetic checks, drill measurement | Drift or unmeasured SLO | Alert test; drill report acceptance review |

## 16. Interview Follow-Up Questions

1. **What changes if the EU PII workload must be active-active across two EU regions?** You can keep residency while adding an EU-only second cell: use a home-region single-writer with a faster async CDC and RYW forwarding within EU, or a small EU-wide quorum only if writes are low-volume; do not ship PII to US/APAC. The trade-off is EU intra-region RTT and 2× EU capacity for a shorter profile RTO.
2. **Trade-off: why not put the ledger on a global strongly consistent database?** It can give cross-region RPO 0 and simpler ownership, but at 80–200 ms RTT it raises every commit p99, couples availability to multiple regions, and still needs residency partitioning. At 1k TPS the latency and blast-radius cost outweighs the RPO benefit; for a low-volume settlement ledger the opposite may be true.
3. **Trade-off: is active-active feed worth 3× the read/fan-out infrastructure versus a single-writer feed with regional read replicas?** Yes for user-facing feed latency/availability and because content is mergeable; but push-vs-pull and fan-out workers are the cost drivers. If the feed becomes read-mostly or celebrity-heavy, shifting to read-time merge can cut replica write cost despite more read compute.
4. **Game day: how do you prove failover does not duplicate charges?** Inject a region loss during in-flight payments; the old epoch is fenced, intents are replayed with the same idempotency key to the PSP, and reconciliation compares PSP statements with ledger postings. Success criteria: zero duplicate charges, zero lost acked ledgers, every ambiguous intent terminal within the reconciliation window, measured RTO/RPO recorded.
5. **Game day: what if the control plane is down and a region is failing at the same time?** Static stability: cells run from cached config, local steering instructions can fail traffic away at the edge, and local runbooks allow epoch promotion with break-glass dual approval. The thing you must rehearse is that data-plane health checks do not depend on the dead control plane.
6. **A user deletes their account; how do you promise deletion when replicas, caches, derived timelines and backups exist?** Tombstone + fan-out deletion job with per-store evidence (live, replicas, caches, timelines, backups expiry/crypto-shred); rebuilds must respect tombstones; EU deletion stays in EU. State the backup expiry SLA and that restore reapplies tombstones before cutover.
7. **What breaks at 100×, and what would you change first?** Feed fan-out and replication consumers, hottest profile/ledger shards, placement metadata and egress. Split hot keys, move to partition-level cell routing, shard the control plane's placement store, and add regions with staged bootstrap and traffic weighting.
8. **Cost cut 30%: which DR/latency trade-off do you take first?** Convert non-revenue regions/workloads to pilot-light/active-passive, increase async lag bounds for profile/feed, and tier archives before touching ledger durability or EU residency. Never cut the ledger's in-region quorum, PSP reconciliation or residency controls; those are risk, not efficiency.
