# Real-World Design: Distributed Key-Value Store (DynamoDB/Cassandra-like)

This design is a durable, partitioned, replicated key-value database that acts as the system of record for high-volume services: DynamoDB-style managed tables and Cassandra-style leaderless rings are the reference products. It provides low-latency put/get/delete, conditional writes, TTL, range queries over partition and sort keys, quorum-tunable consistency, and optional multi-region replication. It is not a cache: memory-resident, eviction-first caching is covered separately in [Design a Distributed Cache](hld-design-distributed-cache.md), and the two systems differ in durability guarantees, read paths, and failure semantics.

## 1. Problem Statement, Actors & Scope

Hundreds of teams need a shared durable store with predictable single-digit-millisecond reads, horizontal scaling without a DBA, flexible per-item attributes, and an explicit consistency choice per operation. A single relational primary cannot absorb the write rate or tolerate cross-AZ failure; sharding it by hand multiplies operational risk. The design therefore separates a leaderless, token-partitioned data plane from a smaller strongly consistent control plane.

### Actors and stakeholders
- **Application and service teams**: the primary clients; they own access patterns, item schemas, and retry behavior.
- **Tenants and data owners**: applications or business units whose data shares a cluster; they own retention, access policy, and recovery expectations.
- **Platform SRE**: operates nodes, rings, compaction, capacity, and incident response.
- **Security and compliance**: approves identity, encryption, audit, and data-residency controls.
- **Network and infrastructure teams**: manage AZs, links, and hardware life cycle.
- **Incident responders / on-call**: depend on telemetry, runbooks, and safe drain procedures.

### Core use cases
- CRUD of an item keyed by a partition key plus an optional sort key.
- Conditional writes and optimistic concurrency (compare-and-set) on one item.
- Batch reads and writes with partial failure reporting.
- TTL-based automatic expiry of short-lived items.
- Range queries within one partition, with server-side filtering and cursor pagination.
- Tunable consistency per read and per write (eventual versus quorum-strong).
- Optional global tables with asynchronous multi-region replication, and backup/restore.
- Administrative placement, membership change, and table lifecycle.

### In scope
- A durable, partitioned, replicated key-value data plane with quorum reads and writes.
- Single-item conditional writes and an optional bounded multi-item transaction primitive.
- Query over partition and sort key with opaque cursor pagination; index projections.
- TTL expiry, compaction, repair, hinted handoff, snapshots, point-in-time restore.
- Multi-tenant identity, quota, audit, and observability hooks.
- Metadata/control plane: membership, token ring, placement, schema and table config.

### Out of scope
- Full SQL joins, server-side analytics, and aggregation warehouses.
- Cache eviction and cache-aside semantics; see [Design a Distributed Cache](hld-design-distributed-cache.md).
- A full search engine with relevance ranking and free-text indexing.
- Unbounded full-table scans as a normal client operation.
- Arbitrary distributed transactions across shards, and transaction scripting beyond a single-partition atomic operation plus the optional bounded multi-item transaction defined in FR7.
- Exactly-once delivery or processing guarantees; at-least-once with idempotent effects is the contract.

### Assumptions and constraints
- **Assumption**: baseline is one region with three AZs, replication factor 3, and one 1KiB average item (p99 10KiB, maximum 400KiB).
- **Assumption**: about 10B items, 10k tenants, and hundreds of service teams; peak 500k reads/s and 100k writes/s with a 5:1 read:write ratio.
- **Target**: p99 under 10ms for strong reads and under 20ms for quorum writes inside a region; 99.99% monthly availability, 99.995% with active-active multi-region serving.
- **Assumption**: growth of 10x within a year and 100x within five years; capacity must scale by adding nodes, not by redesigning the key model.
- **Assumption**: multi-region is optional and asynchronous, with a configured conflict policy; no regional transaction spans.
- **Constraint**: trade-offs follow [CAP & Consistency](hld-cap-consistency.md), PACELC, and quorum arithmetic; partitions are expected, not exceptional.
- **Constraint**: membership churn, compaction I/O, and repair bandwidth are first-class capacity costs.
- **Constraint**: no free global transactions; clients must handle brief inconsistency, conflicts, and throttling.
- **Constraint**: clients own retry budgets and idempotency tokens; the store does not promise exactly-once writes.

## 2. Functional Requirements

- **FR1 (P0) Durable CRUD by key**: clients put, get, and delete an item by partition key plus optional sort key; a successful write is acknowledged only after W replicas persist it to durable storage. Acceptance: a strong read immediately after a successful put returns that version, and an acknowledged write survives loss of one replica.
- **FR2 (P0) Conditional writes / CAS**: clients supply a condition expression, expected version, or idempotency token; the store evaluates it atomically against the current committed item and returns 409 on failure. Acceptance: with N concurrent compare-and-set attempts on one version, at most one succeeds.
- **FR3 (P0) Tunable consistency**: each request selects eventual or quorum-strong reads; write quorum is configurable per table and overridable within policy. Acceptance: with $R + W > N$ a strong read never returns older than the acknowledged write; eventual reads converge within the stated bound.
- **FR4 (P1) Query and cursor pagination**: queries require a partition key or an index and may constrain the sort key; filtering is server-side; a mandatory limit bounds every page. Acceptance: a page never exceeds the limit, returns an opaque cursor that resumes after the last evaluated key, and rejects unbounded scans.
- **FR5 (P1) TTL expiry**: a per-item expiry time hides expired items from reads after that time and reclaims space asynchronously. Acceptance: gets treat an item past its TTL as absent; physical deletion is eventual and observable as a metric, not a promise at the exact second.
- **FR6 (P1) Batch operations**: batch get and batch write cover many items in one call, reporting per-item success and failure. Acceptance: a partial batch returns both successful results and retryable failures; retrying only failed items is safe with client tokens.
- **FR7 (P2) Multi-region and bounded transactions**: configured global tables replicate asynchronously to other regions with a declared conflict policy; an optional transaction spans up to 100 items in up to 4 partitions within one region and returns all-or-nothing. Acceptance: a committed transaction is visible to every strong read; cross-region replication lag and conflicts are reported.
- **FR8 (P0) Tenant isolation, admin, backup and restore**: every request is authenticated and authorized per tenant and table; admins can inspect placement and snapshot/restore a table to a prior time. Acceptance: a cross-tenant read or write is denied, and a restore recreates the table at the chosen point within the recovery target.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | monthly success rate | 99.99% single-region; 99.995% with multi-region serving | Three AZs and quorum tolerate one AZ; higher target requires the second region. |
| Read latency | p50 / p95 / p99, strong read, same region | 1ms / 3ms / 10ms | Interactive services budget a few milliseconds and cannot tolerate tail amplification. |
| Write latency | p50 / p95 / p99, W=2 local quorum | 2ms / 8ms / 20ms | Group commit plus two network round trips dominate; conditional writes add a round. |
| Throughput | peak sustained per region | 500k reads/s and 100k writes/s, 2x headroom | Matches the stated scale and absorbs bursts without reprovisioning. |
| Scalability | capacity added per node | near-linear to 10x in one year; 100x in five years unchanged key model | Growth is handled by adding nodes, tokens, and cells rather than resharding clients. |
| Durability | acknowledged-write loss | none after W quorum ack; 99.999999% per item-year | Replication plus backups bound loss; the guarantee is conditional on quorum. |
| Consistency | read-your-writes and replica staleness | strong per item when $R + W > N$; eventual stale p99 ≤ 1s inside region | Servers need an explicit, testable consistency choice. |
| Security and privacy | enforcement coverage | 100% TLS 1.2+, mutual auth, AES-256 at rest, tenant isolation tests | Data crosses shared infrastructure and tenants; controls must be policy-enforced. |
| DR | RTO / RPO | RTO 15min AZ, 1h region; RPO 0 within AZ, ≤5min cross-region async | Asynchronous global replication cannot promise zero regional RPO. |
| Observability | SLI coverage and resolution | 100% of critical operations, 1-minute metrics, 1% trace sampling | SLOs and failure detection require per-op, per-quorum visibility. |
| Cost efficiency | cost per replicated GB-month and per million operations | tracked per tenant; storage efficiency within 10% of plan | Replication and compaction dominate spend; per-tenant attribution drives optimization. |
| Operability | safe online change | rebalance and compaction throttled and resumable; no client-visible outage | Membership and placement change must not become the outage. |

## 4. Capacity Estimation

All inputs are labeled: **Assumption** is given, **Target** is a design goal, and **Derived** follows from the two.

- **Assumption**: 10B items, average 1KiB, p99 item 10KiB, maximum 400KiB, across 10k tenants and hundreds of services.
- **Assumption**: key and metadata average 100 bytes per item; 256 virtual nodes (vnodes) per node.
- **Derived**: logical data is 10B × 1KiB = 10TiB; keys, bloom filters (10 bits per key), and indexes add roughly 1–1.2TiB.
- **Derived**: at RF=3, raw replicated data is 10TiB × 3 = 30TiB; at 1.3x compaction/SSTable overhead that is about 39TiB; adding WAL, indexes, and 20% operational headroom gives about 50–60TiB provisioned at under 70% disk use.
- **Assumption**: peak 500k reads/s, 100k writes/s, average traffic at one-fifth of peak (peak factor 5), 5:1 read:write.
- **Derived**: peak read egress 500k × 1KiB = 500MiB/s before replication; strong reads at R=2 imply about 1GiB/s of replica reads, or 8Gbit/s of network. Peak writes 100k × 1KiB × N=3 = 300MiB/s (2.4Gbit/s) plus WAL and background compaction I/O of roughly 2–3x.
- **Derived**: asynchronous cross-region replication is 100k writes/s × 1KiB = 100MiB/s (0.8Gbit/s) before 2–3x batching and compression benefit.
- **Assumption**: each node provides 2TiB of usable SSD; **Derived**: 30TiB / 2TiB = 15 nodes minimum; **Target**: 50% average disk utilization, so 30 nodes baseline, 300 nodes at 10x.
- **Derived**: 30 nodes × 256 vnodes = 7,680 tokens; 10x grows this to 76,800 tokens, while the ring metadata stays small. **Target**: split a partition before it exceeds 100MiB, which implies roughly 100k–200k active partitions at 10TiB; hot partitions are isolated or split.
- **Derived**: block cache and in-memory indexes are budgeted at 5–10% of working set; a 256MiB bloom/index footprint per node at 10B keys is acceptable, but per-node memory must be sized for the largest table's indexes.
- **Derived**: a daily snapshot manifest of 10TiB at 20MiB SSTables lists about 500k objects, roughly a 50MB metadata document; incremental manifests and a backup catalog ship alongside.
- **Target**: latency budget for a strong read is 1–2ms network, 1ms storage, 3–5ms quorum tail, and 1ms coordinator overhead, totaling under 10ms p99.
- **Assumption**: 0.1% of keys can generate 50% of traffic, and one customer can outgrow one node's write capacity.
- **Target**: 1-year growth of 10x means 100B items, 100TiB logical, ~500TiB provisioned, 5M reads/s and 1M writes/s; 100x in 5 years means 1T items, 1PiB logical, ~5PiB provisioned, 50M reads/s and 10M writes/s.
- **Architectural implication**: a single primary cannot absorb 100k writes/s or 30TiB; the key space must be partitioned, and replication, compaction, and rebalancing bandwidth must be budgeted as first-class resources.
- **Architectural implication**: at 100x, 3,000 nodes and 50M reads/s force multi-cell topology, sharded metadata, and aggressive tiering; the token ring design itself remains, but the control plane must stop being global.

## 5. API Design

Data-plane calls use the service's mTLS identity plus a tenant-scoped signed token; authorization is evaluated per table and key prefix. Paths are versioned under `/v1`; new fields are additive. Every request carries `x-request-id` and, for writes, an optional `Idempotency-Key`.

| Method and path | Auth | Purpose |
|---|---|---|
| `GET /v1/tables/{table}/items/{partitionKey}?sortKey=` | service + tenant | Read one item; `consistentRead=true` selects a quorum read. |
| `PUT /v1/tables/{table}/items` | service + tenant | Create or replace an item, optionally with condition and TTL. |
| `DELETE /v1/tables/{table}/items/{partitionKey}?sortKey=` | service + tenant | Delete an item, optionally with condition and version. |
| `POST /v1/tables/{table}/query` | service + tenant | Range query within a partition or index with limit and cursor. |
| `POST /v1/tables/{table}/batch-get` | service + tenant | Fetch up to 100 items with per-item results. |
| `POST /v1/tables/{table}/batch-write` | service + tenant | Put/delete up to 100 items with per-item results. |
| `POST /v1/tables/{table}/transact` | service + tenant | Optional bounded multi-item transaction (FR7). |
| `POST /v1/tables/{table}/snapshots` | admin | Create a snapshot or point-in-time restore job. |
| `GET /v1/admin/ring` | platform SRE | Inspect tokens, ownership, and rebalance status. |

Conditional requests use either a `conditionExpression` in the body or an `If-Match` header carrying the expected version; a mismatch returns 409. Writes carrying an `Idempotency-Key` retain a bounded record of the committed outcome, so a retried write returns the original version rather than applying twice. TTL is an absolute epoch supplied on the write and is not refreshed implicitly by reads.

```http
PUT /v1/tables/orders/items
Authorization: Bearer <tenant-scoped-token>
Idempotency-Key: 7f3c1e9a-...
Content-Type: application/json

{
  "partitionKey": "tenant-42#customer-991",
  "sortKey": "order#2026-12-23#0001",
  "item": {"status": "OPEN", "totalUsd": 129.50, "ttlEpoch": 1798761600},
  "conditionExpression": "attribute_not_exists(partitionKey) OR version = :v",
  "expressionValues": {":v": 7},
  "writeConsistency": "quorum"
}
```

```json
HTTP/1.1 201 Created
{"version": 8, "requestId": "req-9c1e", "idempotencyToken": "7f3c1e9a-..."}
```

```http
GET /v1/tables/orders/items/tenant-42%23customer-991?sortKey=order%232026-12-23%230001&consistentRead=true
```

```json
HTTP/1.1 200 OK
{"item": {"status": "OPEN", "totalUsd": 129.50}, "version": 8, "consistency": "strong", "readRepair": "none"}
```

```http
POST /v1/tables/orders/query
{
  "partitionKey": "tenant-42#customer-991",
  "keyCondition": "sortKey BETWEEN :a AND :b",
  "filterExpression": "status = :s",
  "expressionValues": {":a": "order#2026-12-01", ":b": "order#2026-12-31", ":s": "OPEN"},
  "limit": 100,
  "exclusiveStartKey": null
}
```

The response returns `items` and an opaque `nextCursor`; the cursor encodes the last evaluated key, partition token, and index identity, is validated server-side, and cannot be used across tables. `limit` is mandatory and capped; a missing partition key or index is rejected, preventing unbounded scans. Filtering happens after reading the key range up to the limit, so filters that match few items require more pages — this is documented so clients choose selective keys.

Errors map to failure modes later in this note: 400 `ValidationException`; 403 `AccessDenied`; 404 `ItemNotFound`; 409 `ConditionalCheckFailed` or `TransactionConflict` (retryable with fresh read); 429 `ThrottlingException` (per-tenant or per-partition rate limit, with `Retry-After`); 503 `QuorumNotMet` or `ServiceUnavailable`; 504 `RequestTimeout`. Clients retry only idempotent or token-tagged writes with exponential backoff and jitter, and never retry a conditional write blindly: a timeout may have committed, so the token lookup or a fresh conditional read disambiguates. Events and mutations are at-least-once; the API never claims exactly-once.

## 6. Data Model

An item is a map of attributes identified by a partition key and an optional sort key. The partition key determines placement; the sort key gives ordering inside a partition for range queries. The logical table view is engine-independent:

```text
table: orders
  partition key : "tenant#customer"  (text; hash to placement token)
  sort key      : "order#date#id"    (text; byte order defines range)
  attributes    : schemaless map; avg 1KiB, max 400KiB
  version       : hybrid logical clock (physical ms, logical counter, writer id)
  ttlEpoch      : nullable bigint
  checksum      : crc32c over canonical item bytes
  clientToken   : optional idempotency key, retained for the idempotency window
  index         : global index on status (eventual); local index on orderDate
  replication   : RF=3, one replica per AZ; strong reads R=2, writes W=2
```

- **Primary key and partitioning**: a hash of the partition key maps to a token on the ring; all items with one partition key share a partition and its sort-key ordering. Hash placement spreads writes; sort-key ordering enables scans within the partition.
- **Ownership metadata**: tokens and vnodes map each range to a node and replica set; the placement epoch stored in the metadata log decides which coordinator may commit for a range, and rebalancing changes ownership only at a new epoch.
- **Replication**: RF=3 with one replica in each AZ; quorum settings are table policy. Placement metadata records token ownership, replica set, rack/AZ constraints, and membership epoch.
- **Durability**: WAL/commit-log segments with group commit, a sorted memtable, then immutable SSTables; a replicas ack after WAL durability, before memtable visibility. Snapshots and incremental manifests to object storage supply point-in-time restore.
- **LSM structures**: SSTables carry a sparse block index, per-block checksums, bloom filters, a partition index, and per-token-range Merkle trees. A block cache and bloom filter hold the hot working set; the memtable absorbs recent writes. Compaction merges SSTables and drops overwritten and tombstoned data.
- **Tombstones and TTL**: deletes write a tombstone whose grace period must exceed the maximum partition outage, otherwise a repaired stale replica can resurrect data. TTL is an expiry attribute; reads hide it, compaction reclaims it, and the reclamation time is monitored but not promised to the second.
- **Secondary indexes**: local indexes share the partition key and avoid a distributed hop; global indexes use a different partition key and are asynchronously maintained with projection lists. Both amplify writes and make backfill necessary; index reads are eventual and report staleness.
- **Data lifecycle**: hot item data lives in SSTables; compaction drops expiry, tombstones, and old versions; cold tables may be tiered to object storage; backups expire per policy; a tenant deletion issues range tombstones and schedules compaction, with residual copies in backups removed by backup expiry.
- **Schema evolution**: attributes are additive; typed access layers validate and version client schemas; incompatible type changes require a new attribute or table with dual-read/dual-write and a backfill; adding an index builds it in the background and serves it only after catch-up.
- **Consistency per entity**: the item itself uses strong quorum or eventual mode; conditional writes use a quorum consensus round; index entries and multi-region replicas are eventual; membership, placement, and table config are strongly consistent through the replicated metadata log.
- **Conflict metadata**: the version is an HLC timestamp with writer-id tie-break; optional vector clocks are available per table for concurrent-update detection. The default last-writer-wins policy is lossy for concurrent updates, which is why conditional writes exist.

## 7. High-Level Architecture

```mermaid
flowchart LR
    App["Application"] --> SDK["Client SDK"]
    SDK -->|"mTLS, signed request, idempotency token"| Edge["Edge auth and rate limit"]
    Edge -->|"authenticated request"| Router["Request router / coordinator (token-aware)"]
    Router -->|"ring lookup (cached)"| Ring["Placement service / token ring"]
    Router -->|"quorum RPC, synchronous"| RepA["Replica A"]
    Router -->|"quorum RPC, synchronous"| RepB["Replica B"]
    Router -->|"quorum RPC, synchronous"| RepC["Replica C"]
    RepA -->|"group commit"| WAL["WAL / commit log"]
    WAL --> Mem["Memtable"]
    Mem -->|"flush"| SST["Immutable SSTables + block index + bloom + Merkle"]
    SST --> Comp["Compactor"]
    Comp -->|"replace compacted files"| SST
    RepA -.->|"hinted handoff"| Hint["Hinted handoff store"]
    Hint -.->|"replay when replica returns"| RepB
    RepA -.->|"anti-entropy repair, async"| Repair["Anti-entropy repair"]
    Repair -.-> RepC
    RepA -.->|"async global replication"| Remote["Remote region replicas"]
    SST -->|"snapshot + incremental manifest"| Backup["Backup service + object store"]
    Admin["Platform SRE"] --> CP["Control plane API"]
    CP --> Membership["Membership / gossip / heartbeat"]
    Membership --> Ring
    CP --> MetaLog["Replicated metadata log"]
    MetaLog --> Ring
    Router --> Obs["Observability: metrics, logs, traces"]
    CP --> Obs
    Backup --> Obs
```

- **Client SDK** resolves the token ring locally, routes directly to the owning coordinator, retries idempotently, and exposes consistency and cursor APIs.
- **Edge auth** terminates mTLS, authorizes the tenant and table, enforces quotas, and attaches request and trace IDs before any storage work.
- **Request router / coordinator** is token-aware: it computes the token, refreshes membership on a miss, fans out quorum RPCs, performs read repair or LWT coordination, and enforces timeouts and backpressure.
- **Replica** owns a token range, appends to the WAL, serves reads from the memtable and SSTable indexes, and streams hints and repairs to lagging replicas.
- **Compactor and repair** run as background workers with throttling budgets; hints and Merkle-tree repair close the gap after failures.
- **Control plane** runs membership, gossip and heartbeats, placement, schema/table registry, and the replicated metadata log; it is smaller than the data plane but must be highly available.
- **Backup service** lists SSTables in manifests, uploads immutable files and metadata to object storage, and executes restore jobs.
- **Global replicator** ships committed writes asynchronously to remote regions under the configured conflict policy.
- **Observability** collects per-op, per-quorum latency, errors, lag, compaction and rebalance metrics, plus sampled traces.

**Request flows (sync marked; async otherwise).**
1. Write (strong): client → edge auth and quota → coordinator resolves token and owners → parallel sync WAL append to replicas → W=2 acks → coordinator returns 201. WAL group commit is synchronous; compaction and index updates are async.
2. Write with a down replica: the coordinator accepts writes on available replicas (sloppy quorum for availability when policy allows) and async stores hints; strong guarantee holds only if the configured quorum is met, otherwise 503.
3. Read (strong): coordinator fans out R=2 replicas sync, compares versions, repairs divergent replicas asynchronously, and returns the newest committed item. Read (eventual): one local replica; async repair continues.
4. Conditional write / CAS: the coordinator runs a quorum consensus round (prepare/accept/commit) for the item's version, sync; a lost reply may leave an unknown outcome, resolved by idempotency token or a fresh read.
5. Query: coordinator picks a replica of the partition, merges memtable and SSTable ranges by sort key, applies server-side filter, returns up to limit plus cursor.
6. Failure/repair short path: topology change or missed write → hinted handoff replay; divergent replicas → Merkle-tree anti-entropy → async repair.
7. Admin: SRE changes placement or snapshots through the control plane, which writes to the metadata log; nodes stream new token ranges under rate limits.
8. Global: after local commit, the replicator ships the mutation async to remote regions; conflicts are resolved by policy and logged.

**Storage and caching choices.** LSM SSTables plus a WAL are chosen for write-heavy traffic with sequential I/O and cheap TTL compaction; quorum reads avoid a single primary; block and bloom filters cut disk reads; object storage holds immutable backups; there is no separate cache tier, because correctness and durability cannot depend on eviction. Cross-links: [Databases & Storage](hld-databases.md), [Distributed Systems](hld-distributed-systems.md), [CAP & Consistency](hld-cap-consistency.md), [Messaging & Async](hld-messaging.md), [Caching](hld-caching.md), [Security](hld-security.md).

## 8. Component Deep Dives

### 8.1 Hash partitioning, virtual nodes, placement and rebalancing
Hash the partition key to a 64- or 128-bit token and map tokens around a ring; each node owns many vnodes (256 in this design) to smooth distribution and let one vnode move without moving all of a node's data. Replicas are the first RF distinct-rack owners after the token. Alternatives: fixed hash buckets with directory placement (easier ops control, extra lookup), range sharding (natural for ordered scans but hotspot-prone), or per-partition leaders selected by consensus (consistent but leader election cost). The chosen leaderless ring keeps coordinators stateless and lets any replica answer reads. Rebalance is throttled vnode streaming: copy new ranges, replay hints and incremental mutations, then flip ownership at a metadata epoch; clients refresh the ring, and a stale ring is safe because coordinators verify ownership at the RPC. Hidden failure: a large vnode on one node creates a hot partition; operators split hot token ranges and cap partition size. Placement respects AZ/rack constraints and is stored in the metadata log, never inferred only from gossip.

- **Token math**: vnode count trades metadata and handoff granularity against ring balance; a low vnode count leaves hot ranges, while a very high count inflates token announcements and repair bookkeeping.
- **Replica placement**: walk clockwise from the token and take the first RF nodes with distinct racks and AZs; a zone constraint can reduce placement freedom, so capacity must be checked against it.
- **Coordinator routing**: the SDK caches the ring and sends directly to an owner; the coordinator verifies the owner at RPC time and refuses a commit if its epoch is older than the partition's metadata, which prevents stale routing from violating ownership.
- **Rebalance protocol**: new owner streams SSTables for incoming ranges, replays concurrent writes from a bounded log, then flips ownership at a new epoch; the old owner drains and deletes after confirmation, so a failed move can roll back without losing data.
- **Hot-partition handling**: split by adding a hash-prefix or sub-key dimension to the partition key, or isolate the tenant to a dedicated partition; splitting changes key distribution, so it requires a backfill and dual-read window.

### 8.2 Replication, quorum consistency, conflict resolution and multi-region
Replication runs N=3 with per-request W and R. Strong reads use $R + W > N$ and compare versions; quorum alone is not linearizable under sloppy quorums, clock skew, or concurrent failures, so conditional writes and transactions use a per-item quorum consensus protocol (Paxos-style prepare/accept/commit) that is acknowledged only on a majority. LWW with an HLC version is the fast default for last-writer-wins semantics, but concurrent writers lose one update and clock skew can reorder them; vector clocks detect concurrency at higher metadata cost. The design defaults to HLC + writer-id and offers optional vector-clock detection on tables that need it. A read sees the latest committed version and read repair writes it back; anti-entropy then reconciles silently diverged replicas. Multi-region global tables replicate asynchronously from the local commit, with region-specific serving and a configured conflict policy: LWW for simple state, version checks or CRDT-style merges where the domain supports them. Remote writes are not linearizable across regions; the RPO is nonzero by construction. A synchronous global quorum would multiply latency across oceans and fail on WAN partitions, so it is not the default. When a table needs global strong ordering, a single-leader-per-partition design is the alternative to weigh against its failover and WAN cost.

- **Write path**: the coordinator writes to W owners in parallel, waits for WAL durability, returns after W acks, and leaves any non-owner fallback in a hinted-handoff store; a remaining owner is repaired asynchronously.
- **Strong-read path**: the coordinator reads R replicas, selects the highest HLC version that passes quorum, repairs laggards without blocking the response, and fails with 503 if fewer than R valid responses arrive.
- **LWT protocol**: prepare promises are recorded on a majority, the condition is checked against the highest prepared version, acceptance is only valid if the promise still holds, and a failed round leaves no committed value; a lost commit reply is an unknown outcome.
- **Read repair versus anti-entropy**: read repair fixes what traffic touches, while Merkle-tree repair sweeps what traffic does not; both are idempotent and bounded by version order, but they differ in latency budget and coverage.
- **Global mechanics**: on conflict, the policy either drops the older HLC write, records the conflicting versions for vector detection, or merges a domain-specific structure; conflict counters must be visible to teams because silent loss is the main failure of LWW.

### 8.3 Membership, failure detection, gossip and slashing
Nodes exchange heartbeats and membership state with a gossip protocol (SWIM-style) and a phi-accrual failure detector; adjacent nodes and seeds are used for bootstrap. Membership changes carry an incarnation number and epoch; the control plane records placement decisions in the metadata log. False positives trigger extra hints and repairs; false negatives cause client timeouts and are bounded by request deadlines. During a network partition the leaderless data plane has no single writer to fence: the majority side can satisfy strong quorums, while the minority side cannot serve strong reads or writes and returns 503; if sloppy quorum is enabled, the minority accepts writes into hinted handoff for availability, accepting temporary inconsistency and later conflict resolution. Partition-key ownership epochs prevent a node that was drained from streaming stale data; metadata writes require a majority, so a partitioned control plane stops rebalancing rather than splitting the ring. Operators avoid manual "kill node" blacklisting except for hardware incidents; an explicit down state requires an epoch bump so returning nodes rejoin with the newest membership.

- **Failure-detector tuning**: a short timeout yields false positives and wasted repairs; a long one extends user-visible timeouts. Phi thresholds are tuned per cluster size and validated during game days.
- **Join and bootstrap**: a new node obtains the ring, streams its assigned ranges from previous owners, and accepts writes only after catch-up reaches a safe lag and ownership is confirmed for the new epoch.
- **Slashing**: the data plane has no lock owner to fence, so slashing is replaced by epoch-based ownership and by rejecting streaming from an old epoch; incorrect fencing would let a drained node duplicate writes.
- **Metadata quorum**: gossip spreads liveness but authoritative placement and membership changes require a metadata-log majority; losing that quorum stops rebalancing and new joins without stopping the data plane's existing routes.

### 8.4 LSM storage engine, compaction, read path, tombstones and TTL
Writes append to the WAL with group commit, then a sorted memtable; flushes produce immutable SSTables. Each SSTable has a sparse block index, bloom filter, checksums, and a token-range Merkle tree. Reads check memtable, then bloom filters and indexes, merge overlapping SSTables, and account for tombstones. Compaction strategies trade space and write amplification: size-tiered compaction favors write-heavy workloads, level/tiered hybrid bounds read amplification, and time-window compaction suits TTL-heavy tables. The design selects a hybrid per-table policy: tiered for write-heavy and time-windowed tables, level compactions for read-heavy tables; compaction runs on throttled background I/O with a backlog metric. Failure behavior: a compaction backlog or disk-full event raises read amplification and can reject writes; admission control reserves IOPS for compaction and alerts before capacity is exhausted. Tombstone validity must outlive the longest outage; otherwise repair can resurrect data. TTL is checked logically on read and physically dropped during compaction, so reclaim latency is a monitored SLO, not a synchronous delete. A read-repair write also compacts future versions; frequent repair of hot keys wastes I/O, so repairs are batched and deduplicated by version.

- **Read path**: the memtable is searched first; for each SSTable the bloom filter can skip the file, the block index locates the key range, and blocks are merged by version; the newest non-expired, non-tombstoned value wins and is cached by block.
- **Write amplification**: memtable flush adds a write, compaction rewrites the same bytes several times, and repair/streaming adds more; the capacity plan must count I/O amplification, not just logical ingest.
- **Compaction policy selection**: use tiered or time-windowed policies for high write rates and TTL tables, leveling when read amplification dominates; switch policies only with a plan for temporary space spikes.
- **Tombstone lifecycle**: a tombstone suppresses older versions until its grace period passes; partition downtime beyond that period can resurrect an older value, so repair and tombstone grace must be set together.
- **TTL reclamation**: reads treat expired items as absent immediately; compaction reclaims space later, so storage cost and privacy expectations must account for the lag between logical and physical deletion.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Partitioning | Consistent hashing with vnodes | Fixed buckets with directory lookup | Smooth incremental rebalancing; directory offers simpler operations and explicit placement at the cost of a lookup. |
| Data-plane replication | Leaderless quorum, RF=3 | Single leader per partition with consensus | Any replica serves reads and no leader election for ordinary writes; quorums need conflict handling and LWT rounds. |
| Conditional write / CAS | Per-item quorum consensus round | Local lock then replicate | Safe through coordinator failure and partitions; two extra round trips and unknown-outcome retry handling. |
| Conflict resolution | HLC LWW default, optional vector clocks | Vector clocks everywhere | Low metadata and merge cost; concurrency detection is opt-in for domains that need it. |
| Membership | Gossip + phi-accrual + replicated metadata log | Static config or central coordinator | Scales to thousands of nodes with no single control point; convergence delay requires epochs. |
| Storage engine | WAL + memtable + immutable SSTables | B-tree with in-place updates | High write throughput and efficient compaction/TTL; read amplification and compaction backlog must be managed. |
| Compaction | Hybrid tiered/time-windowed + level for read-heavy | Pure leveling or pure tiering | Balances write amplification against read amplification per table; tuning and background I/O are operational cost. |
| Multi-region | Asynchronous replication with policy | Synchronous cross-region quorum | Preserves local latency and survives WAN partitions; regional RPO is nonzero and conflicts can occur. |
| Isolation | Tenant-scoped auth, quotas, namespace | Per-tenant cluster | Shared cluster is economically efficient; noisy neighbors require quotas and per-tenant placement options. |

## 9. Distributed Systems Considerations

- **CAP and PACELC**: during a partition the store chooses availability with sloppy quorums or consistency with quorum failure; during normal operation, lower latency wins by reading fewer replicas and replicating asynchronously. These are per-request and per-table choices, not global promises.
- **Quorum**: $W + R > N$ guarantees that a strong read intersects the last acknowledged write; RF=3 with W=2 and R=2 tolerates one node loss. LWT/quorum consensus needs a majority and therefore sacrifices availability on the minority side.
- **Linearizability versus eventual consistency**: strong item operations target linearizable reads and writes within a region; indexes, TTL reclamation, backups, and cross-region replicas are eventual. Sloppy quorum writes put hints on non-owners and are not strongly consistent until replayed.
- **Sloppy quorum and hinted handoff**: keep availability when an owner is down; hints are durable, rate-limited, and expire via a policy. Distinct versions are reconciled during repair, not blindly overwritten.
- **Clock skew and versions**: HLC advances with physical time and logical counters; writer IDs break ties. NTP bounds are monitored, and conditional writes use consensus, not timestamp ordering, to decide correctness.
- **Leaderless or leader**: the data plane is leaderless; LWT uses a per-item consensus round rather than a long-lived leader. Leader-per-partition avoids repeated LWT rounds but adds election, lease, and fencing complexity.
- **Anti-entropy and Merkle trees**: per-token-range Merkle trees compare replicas efficiently; repairs are idempotent by version and token range and run only when hashes diverge.
- **Idempotency and retries**: client tokens make duplicate writes no-ops for a bounded window; retries use exponential backoff with jitter and only retry safe operations. Unknown outcomes are resolved by token lookup or fresh read.
- **Backpressure**: coordinators reject work with 429 before queues saturate; compaction, repair, and rebalancing consume a capped I/O budget so foreground latency is not starved.
- **Network partitions**: the majority side serves strong operations; the minority rejects strong reads/writes unless sloppy quorum is enabled, in which case accepted writes are temporary and must reconcile.
- **Topology change**: membership changes bump epochs, clients refresh rings lazily, and draining nodes hand off tokens after streaming plus hint replay. No stale coordinator may commit as an owner after losing ownership.
- **No exactly-once claims**: replication, repair, and global shipping are at-least-once; exactly-once effects come from idempotent client logic (FR6/FR7), not the transport.
- **Transaction scope**: the optional transaction is bounded to one region, up to 4 partitions and 100 items, with a coordinator-mediated prepare/commit; it is all-or-nothing for strong reads but does not compose into global transactions.
- **Unknown outcomes**: a timed-out LWT or transaction may have committed; tokens and a fresh read reconcile the outcome, and the API reports ambiguity rather than guessing. Losing that reply must never turn an accepted commit into a false failure.
- **Repair amplification**: when a minority side rejoins, hint replay plus Merkle repair can exceed normal write volume; capped repair bandwidth keeps healing traffic from causing a second outage.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User impact | Degraded behavior | Recovery | Consistency caveat |
|---|---|---|---|---|---|
| Node crash | Missed heartbeat, phi threshold, RPC errors | Requests to that replica time out; quorum may still succeed | Coordinator routes to remaining replicas; W met means writes succeed | Restarted node replays WAL; hints replayed; Merkle repair completes | With W met, acknowledged writes are preserved; stale node catches up |
| Disk failure / disk full | Smart errors, write failures, capacity alerts | Replica unavailable; writes may hit 503 if capacity lost | Read from other replicas; coordinator sheds noncritical load | Replace disk, bootstrap from snapshots and repair | No data loss if quorum remains; lost replica's hints replayed |
| Coordinator crash | Client timeout, retry sees other router | In-flight requests may fail or have unknown outcome | Client retries idempotently on another coordinator | Stateless coordinator restarts; no local state to recover | A timed-out conditional write may have committed; resolve by token or fresh read |
| Edge / gateway failure | Health probes fail, 5xx at the ingress | Requests fail before reaching a coordinator | Existing connections may continue; rate limiting may be bypassed | Fail over to healthy ingress instances; restore config | No write was accepted, so no consistency impact; clients should retry with backoff |
| Block-cache / index memory loss | Memory metrics, cold-read spike | Higher read latency; no data loss or correctness change | Reads fall back to SSTables and rebuild bloom/index state | Restart or warm the node; page in required blocks | Cache is not a correctness path, so stale-read behavior is unchanged |
| Network partition | Gossip delays, RPC timeouts, disconnected nodes | Minority side rejects strong reads/writes; likely 503 | Majority serves quorums; sloppy quorum may accept hinted writes | Heal partition; hint replay/repair; conflict policy applies | Majority is strongly consistent; sloppy writes are temporarily inconsistent |
| AZ failure | All hosts in one AZ unreachable, capacity alerts | One replica per key unavailable; quorum still possible with RF=3 across 3 AZs | Traffic shifts to remaining AZs; latency rises due to reduced headroom | Replace hardware, restore from snapshots, repair diverged replicas | Availability preserved when 2 of 3 AZs hold quorum; no data loss for acknowledged writes |
| Region outage | Cross-region health checks and replication lag | Writes in that region fail; remote regions may be stale | Local serving in remaining regions; async replication pauses | Restore region from snapshots; catch up from global replication and repair | Regional RPO up to 5min; conflicts resolved per policy, strong global consistency not guaranteed |
| Data corruption / bit rot | SSTable checksums, Merkle mismatches, repair validation | Reads that touch corrupt blocks return errors; repair may detect | Other replicas serve valid data; repair excludes corrupt blocks | Rebuild from healthy replicas or backups; quarantine bad SSTables | A corrupt replica may have served stale values; validate with quorum before repair |
| Clock skew | NTP drift alarms, HLC/version anomalies | Possible misordered LWW versions; TTL timing drift | Reads use version compare and repair; writes still accepted | Resync clocks; reconcile via repair and conflict policy | LWW can lose concurrent updates; skew makes TTL expiry approximate |
| Metadata loss | Metadata-log health, missing ring/placement state, control plane alarms | Membership and placement operations unavailable; data reads can continue from cached rings | Client coordinators use last-known ring; data plane keeps serving | Restore metadata from replicated log and backups, rebuild placement | Cached rings can be stale; no rebalancing until metadata quorum recovers |
| Coordinator misconfiguration / bad deploy | Canary failures, authorization denials, error-rate spike | Wrong tenant requests denied or latency regressions; partial unavailability | Roll back routing policy or table config; drain canary nodes | Revert config, validate with canary, rebalance placement | In-flight writes may fail; repeats must be idempotent |
| Compaction backlog / I/O saturation | Compaction lag and pending-bytes metrics, p99 latency | Read amplification and slower writes; throttling may reject traffic | Background work throttled; foreground priority; drop cold tiering traffic | Add compaction workers, reduce ingest, split hot partitions | Backlog does not lose committed data; tombstone cleanup delay can extend stale visibility |

## 11. Security & Compliance

- **Authentication and transport**: services authenticate with mTLS certificates issued by the platform; all internal and client traffic uses TLS 1.2+; tokens are short-lived and audience/tenant scoped. Authorization is checked at the edge and again at the coordinator against a policy on table and key-prefix.
- **Tenant isolation**: every key includes a tenant namespace in its partition or authorization prefix; IAM policies forbid cross-tenant access, quotas prevent noisy neighbors, and large tenants can request dedicated placement. Isolation tests are part of every release gate.
- **Encryption at rest and key management**: SSTables, WAL, hints, and backups use AES-256-GCM with envelope encryption; data keys come from a KMS and are rotated, with per-tenant context where required. Encryption must be checked at read and compaction paths, not only at disk.
- **Secrets and access**: node credentials and data keys are short-lived and rotated; operator access to hosts is audited and uses just-in-time elevation rather than standing admin access.
- **Audit and monitoring**: control-plane changes, auth denials, permission edits, snapshot exports, and data restores write immutable audit events to an append-only sink; audit logs exclude item values and carry tenant, actor, request ID, and outcome.
- **PII, retention, and deletion**: TTL and tenant-configured lifecycles expire PII; deletion is logical via tombstones and physically reclaimed by compaction, so replicas and backups retain copies until their retention windows pass. For strong privacy obligations, crypto-shredding per tenant and short backup retention are the mechanisms; the exact regime (for example GDPR-style erasure, SOC 2, or a sector-specific rule) is an organizational assumption to confirm, not a claim made here.
- **Abuse and moderation**: per-tenant rate limits, item-size caps, query-limit enforcement, and scan rejection prevent resource abuse; anomalous access patterns and auth failures feed alerting.
- **Compliance scoping**: data residency, cross-region replication, and region pinning are configurable per table and must be reviewed before enabling global tables for regulated tenants.

## 12. Observability & Operations

- **SLIs and SLOs**: per operation and quorum mode, measure request success, p50/p95/p99 latency, errors by status, throttles, and timeouts. SLOs match section 3; monthly error budgets trigger release freezes when exhausted.
- **Alerts**: availability burn-rate alerts, p99 latency above 10ms/20ms, 503 or 429 spikes, replica lag above one minute, repair backlog, compaction lag, hint backlog, disk >80%, gossip instability, and ring-change rate spikes. Every alert names the runbook and rollback.
- **Metrics**: latency histograms by table, operation, quorum, and replica; node CPU/IO/memory; WAL fsync latency; memtable flush time; compaction queue and bytes; bloom false-positive rate; read-repair volume; replication and repair lag; token move rate; hot-partition top-k. Cardinality is bounded by operation/table aggregates, never by raw key, except capped per-tenant top-k.
- **Logs and traces**: structured logs carry request ID, tenant, table, operation, quorum, retry attempt, and node — never item values or tokens. Distributed traces sample at 1%, elevate tail sampling for errors and slow requests, and include coordinator, replica, and storage spans.
- **Dashboards and runbooks**: per-service latency/error SLO dashboards, cluster capacity and compaction dashboards, and named runbooks for node drain, ring rebalance, hot-key investigation, partition recovery, backup restore, and traffic shedding.
- **Change management**: deploy coordinators and control plane with canaries and feature flags; table config changes are versioned, reviewed, and rolled back through the metadata log. Removal of nodes is two-phase drain, not an abrupt kill.
- **Capacity and headroom**: track disk, CPU, memory, network, token count, partition size, and per-tenant growth; rebalance and compaction capacity are included in forecasting, and 2x headroom is maintained for peak bursts.

## 13. Cost Optimization

- **Dominant drivers**: replicated storage (RF=3 multiplies every byte), compaction read/write amplification, cross-AZ network for quorums, cross-region replication, and over-provisioned nodes. Logging cardinality and per-request control-plane calls are secondary but easy to let grow.
- **Storage**: budget 30TiB raw at USD 0.12 per GB-month is about USD 3,700/month before overhead (illustrative, not a quote); adding 1.3x compaction and indexes brings it near USD 4,800. Compress SSTables (Zstd or LZ4) at 2–3x to cut disk and cross-AZ bytes; drop the compaction backlog so obsolete versions do not consume space.
- **Network**: avoid synchronous cross-region quorums, batch global replication, compress before shipping, and keep strong reads local. Cross-AZ replication is inherent to durability; consider rack-aware placement to reduce cross-AZ hops for replication where the fault domain allows.
- **Computing and compaction**: run compaction and repair on a throttled background pool sized to a budget; tier cold tables to lower-cost object storage with slower restore; reduce per-node overprovisioning by measuring actual CPU and IO rather than reserving for worst case.
- **Operations and requests**: batch reads/writes (fewer round trips and coordinator work), use keyset cursors rather than repeated scans, cache metadata at clients, and avoid tiny items with large per-item overhead. Standing reserved capacity can discount predictable baseline load; spot-style capacity is unsuitable for SLO-bound nodes.
- **Trade-offs that cost latency to save money**: asynchronous cross-region replication, background compaction at low priority, cold-tier restore delays of minutes, and eventual index reads. Each is explicit so product teams can accept the bound.
- **Per-tenant attribution**: track storage and operation counts per tenant so quotas and pricing reflect cost and noisy neighbors can be charged or throttled.

## 14. Scalability & Evolution

- **At 10x (100B items, 5M reads/s, 1M writes/s)**: grow from ~30 to ~300 nodes and 7,680 to 76,800 vnodes; the first bottlenecks are compaction CPU/IO, WAL fsync throughput, coordinator CPU, and ring metadata refresh. Split hot partitions, add compaction workers, shard the metadata service if update rate grows, and move to local per-cell routing so coordinators do not fan out globally. The key model and API stay unchanged.
- **At 100x (1T items, 50M reads/s, 10M writes/s)**: a single ring and control plane stop being workable. Partition the fleet into cells with independent rings and metadata, route tenants to cells, and give large tenants dedicated cells; shard gossip and placement by cell. Tier most cold data to object storage, move long-range scans to offline jobs, and use read replicas for heavy query tenants.
- **What breaks first**: coordinator connection density and regional metadata traffic; hot partition keys; compaction and disk headroom; cross-region replication bandwidth; repair amplification after large topology changes. Each bottleneck gets an explicit mitigation rather than hoping load stays flat.
- **Evolution path**: add a region by attaching async replicas, validating RPO, then moving serving traffic with a table-level switch; add table types through the same registry; rebuild indexes online with dual-read and backfill; migrate tenants by copying snapshots and replaying mutations at a cutover epoch; split partitions automatically on size or hotness.
- **Operational evolution**: transitions are resumable, rate-limited, and observable (token move rate, backlog, read repair volume). Backward-compatible API and config versions let clients roll forward independently of the cluster.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 durable CRUD | Coordinator + replicated storage | WAL group commit on W replicas before ack | Node crash / disk failure | Chaos kill-node drill proves acknowledged write survives and reads back strong |
| FR2 conditional writes / CAS | Coordinator + per-item consensus | Quorum prepare/accept/commit checks the condition against committed version | Network partition | Concurrent CAS fault-injection test; minority side rejects with 503 |
| FR3 tunable consistency | Coordinator / replica quorum | $R + W > N$, version compare, read repair; eventual reads at R=1 | AZ failure | Linearizability and stale-read consistency test under injected faults |
| FR4 query and cursor pagination | Coordinator + SSTable range index | Key condition, mandatory limit, opaque last-evaluated-key cursor | Compaction backlog | Pagination tests under concurrent inserts; cursor resume and limit checks |
| FR5 TTL expiry | Storage engine + compactor | Expiry attribute hidden on read; tombstone and compaction reclamation with metrics | Clock skew | TTL boundary tests, expiry read test, reclaim-lag metric review |
| FR6 batch operations | Coordinator | Per-item results, client tokens, retry only failed items | Coordinator crash | Partial-batch retry test with duplicate and lost responses |
| FR7 global tables and bounded transactions | Regional replicator + transaction coordinator | Async shipping, conflict policy, optional 4-partition transaction | Region outage | Region failover drill, replication-lag review, transaction atomicity test |
| FR8 tenant isolation and restore | Edge auth + backup service | mTLS, policy per table/key prefix, snapshot manifest restore | Bad deploy / metadata loss | Cross-tenant denial suite, restore drill against RTO/RPO |
| Availability SLO | Multi-AZ replicas + edge | RF=3 across AZs, quorum routing, health-based load shedding | AZ failure | Monthly SLO review, AZ failure game day |
| Latency SLO | Coordinator + storage engine | Local quorum, bloom/index reads, optional slow-read tracing | Compaction backlog | p99 dashboards, canary latency gate, load test |
| Observability | Metrics/logging/tracing pipeline | Request IDs, per-op/quorum histograms, sampled traces | Any failure | Alert drill and SLO review; verify metrics during game day |
| DR | Backup service + metadata log | Snapshot manifests to object storage, replicated metadata, PITR | Region outage / metadata loss | Quarterly restore drill measuring RTO and RPO |

## 16. Interview Follow-Up Questions

- **Trade-off: would you serve strong reads across regions with a synchronous quorum?** No by default: a cross-ocean quorum adds tens to hundreds of milliseconds and makes WAN partitions stop writes. Serve locally with a local quorum and replicate asynchronously with a conflict policy; a table needing global ordering must accept worst-case WAN latency or a single-leader-per-partition design with its failover cost.
- **Trade-off: leaderless quorum versus a Raft leader per partition?** Raft gives simpler linearizability and consistent reads from the leader, but the partition owner becomes a availability bottleneck and every failover needs election and fencing. Leaderless scales reads and tolerates failures without an owner, at the price of conflict handling and multi-round conditional writes.
- **Production failure: a network partition leaves a minority island taking accepted writes through sloppy quorum. What happens when it heals?** The minority writes sit in hints; replay and read repair merge versions, while concurrent writes conflict. LWW loses one side; vector clocks or application-visible version checks expose the conflict. Clients should have received a strong-mode 503 or a success flagged with reduced consistency, and operators must monitor hint backlog and conflict counts.
- **Production failure: compaction falls behind until disks fill and writes return 503. Diagnose and prevent.** Split hot partitions, throttle ingestion, add compaction workers, and reserve disk headroom; ensure compaction has IOPS budget and drop expired/tombstoned data. Prevent by alerting on compaction lag and pending bytes, keeping 70% disk target, and load-testing repair plus compaction during rebalance.
- **What changes if traffic grows 10x?** Add nodes and vnodes, move to cell-based routing for coordinators, split hot partitions, and scale compaction and metadata services. The API, key model, and quorum semantics stay; the first metric to break is usually compaction or coordinator connection/CPU saturation.
- **A conditional write times out; did it commit?** Unknown. The quorum consensus may have committed without the reply reaching the client. The idempotency token makes a retry safe and returns the prior outcome; otherwise the client reads the current version and retries its condition. The store must never silently report failure after an accepted commit.
- **How do you guarantee privacy deletion when data sits in replicas, backups, and compaction?** Expire items by TTL and tombstones, run compaction within a bound, shorten backup retention, and use per-tenant crypto-shredding for strict erasure; acknowledge that replicas and backups retain bounded copies. Report the reclamation window and test deletion under clock skew and repair.
- **Cut 30% of cost without breaking the p99 SLO — what do you do?** Tier cold tables, compress SSTables, batch operations, trim overprovisioned headroom, and throttle background work—accepting slower restore and cold reads. Do not cut replication below RF=3 or make cross-region replication synchronous to save network.
