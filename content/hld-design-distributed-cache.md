# Real-World Design: Distributed Cache (Redis-like)

## 1. Problem Statement, Actors & Scope

Design a managed, distributed in-memory cache used by hundreds of services as a low-latency shared store for hot objects, counters, rate-limit state, session data, sorted sets and short-lived coordination primitives. It looks like "put Redis in front of the database"; the interview evaluates whether you understand partitioning, asynchronous replication, eviction, hot keys, failover consistency, tenant isolation and the fact that a cache is **not a source of truth unless you choose to pay for durable replication and quorum semantics**.

The useful distinction is between a **cache** (rebuildable, loss-tolerant, hit-ratio/latency optimized) and a **data store** (needs durability, replication and recovery). The default design optimizes the former; callers that need stronger semantics must opt into those trade-offs or use a database/coordination service instead.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| Application/service teams | Read/write keys, set TTLs, choose eviction/consistency expectations |
| Cache platform / SRE | Cluster topology, resharding, failover, capacity, upgrades, incident response |
| Tenant/service owner | Quota, isolation, key namespace, latency SLO, cost allocation |
| Platform security | AuthN/Z, network isolation, encryption, access audit, abuse controls |
| Backing data-store owners | Cache misses/stampedes, invalidation correctness, write-through behavior |
| Network/platform ops | Rack/AZ topology, kernel/network health, TLS/proxy fleet |

### Core use cases

1. Get/set/delete string, hash and sorted-set values with millisecond latency under very high read/write QPS.
2. TTL expiry, eviction under memory pressure, and cache-aside behavior with a backing database.
3. Atomic single-key operations (increment, compare-and-set, Lua snippets) for counters, token buckets and small state machines.
4. Add/remove nodes and rebalance slots without stopping clients; failover from a primary to a replica in the same/another AZ.
5. Operational control: tenant quotas, slow-query/command telemetry, snapshots/restore (optional), hot-key isolation.

### In scope

- Redis-style multi-type in-memory node, client protocol and cluster mode: hash-slot partitioning, replication, primary/replica failover, eviction/TTL, atomic commands/Lua, optional snapshots/AOF.
- Smart client/proxy topology, slot map discovery/redirection, tenant quotas, observability, security and multi-AZ deployment.
- Capacity, hot-key mitigation, cache-aside integration and explicit consistency/durability semantics.

### Out of scope

- A durable relational/transactional database or primary ledger; the cache may support read-through/write-behind but is not the source of truth by default.
- Full Redis command-surface parity, modules, vector search, geospatial engine internals and pub/sub as a reliable event bus.
- Cross-shard multi-key ACID transactions (Redis Cluster does not provide them) and distributed consensus for application locks beyond stated caveats.
- Building racks, kernels or the physical network.

### Assumptions and constraints

- **Assumption:** shared internal cache serving ~10k service instances; 2M ops/s average, 6M ops/s peak (3×); average value 1 KB, average key+metadata overhead 300 B.
- **Assumption:** 20 TB logical active dataset today; hit ratio target ≥95% for cache-aside workloads; peak client connections ~200k (with connection pooling).
- **Assumption:** nodes have 128 GB RAM, 25 Gbps networking, local NVMe for snapshots/AOF; 3 AZs; multi-tenant key namespaces.
- **Constraint:** cache nodes are single-threaded for command execution (Redis-style) — one hot key/command can saturate a node regardless of cluster size. Large values and blocking commands amplify this.
- **Constraint:** replication is asynchronous by default. Failover can lose recent writes; cache consumers must tolerate miss/rebuild and not treat cached locks/counters as authoritative unless they opt into quorum/durable modes.
- **Target:** 99.99% cache availability (cache outage degrades to backing store, not user failure if DB is sized for a fraction); p99 in-AZ < 3 ms; p99 cross-AZ < 10 ms; RPO/RTO for optional persistence stated in section 3.

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Provide get/set/delete and TTL operations for string, hash, list and sorted-set data types. | Basic command contract works through cluster routing; TTL expiry is observable and accurate to the configured policy. |
| FR2 | P0 | Support atomic single-key conditional/read-modify-write operations (INCR, SET NX/XX, compare-and-set, Lua/atomic command units). | Concurrent clients observe a serializable single-key result; multi-key scripts work only when keys hash to the same slot or are rejected. |
| FR3 | P0 | Evict or reject data according to configured max-memory/eviction policy and expire TTLs automatically. | Under memory pressure the node neither OOM-kills nor silently drops random unrelated data; eviction metrics and TTL expiry are observable. |
| FR4 | P0 | Partition keys across nodes with client-side routing and online rebalancing. | Adding/removing a shard redistributes slots without downtime; clients follow redirects and no key is served by two primaries for the same slot epoch. |
| FR5 | P0 | Replicate each shard and perform automated primary failover across AZs. | A primary failure promotes a replica within the target, clients re-resolve topology, and acknowledged writes that were not replicated are explicitly accounted for. |
| FR6 | P1 | Enforce per-tenant namespace, memory/ops quotas and command permissions. | A noisy tenant cannot exhaust another tenant's memory/CPU/connections; authorization tests reject cross-tenant key access. |
| FR7 | P1 | Expose control-plane/admin APIs for topology, scale, quota, snapshot/restore and failover. | Scale/failover operations are audited, idempotent/retry-safe, and show progress; stale control-plane epochs cannot cause split-brain writes. |
| FR8 | P2 | Support optional snapshot/AOF persistence and cross-region asynchronous replication for selected namespaces. | Restore produces a documented consistent point-in-time view; data not selected for persistence is explicitly lost on total loss. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Read/write availability | 99.99% monthly per cluster; failover completes in ≤5 s p99, ≤30 s worst case; cache outage degrades callers to DB | Cache is a latency/throughput layer; callers must survive its loss, but SLO requires fast failover. |
| Latency | Command latency | p50 < 0.5 ms, p99 < 3 ms in-AZ; p99 < 10 ms cross-AZ replica reads | In-memory cache only earns its place if faster than DB; tail includes network/queueing. |
| Throughput | Aggregate ops | 6M ops/s peak at ≤30k ops/s safe per primary node; linear scale-out | Hot-key/headroom and CPU limits determine cluster count. |
| Scalability | Dataset and QPS growth | Scale to 10× 20 TB and 60M ops/s without changing client protocol; resharding online | Business growth must be absorbed by shards/replicas, not a redesign. |
| Durability | Default cache semantics | Loss of recent writes allowed on failure; no data-loss promise; optional snapshots/AOF with documented RPO (e.g., ≤60 s for 1-min snapshots or AOF fsync policy) | Making the cache durable changes cost and latency; do not claim durability implicitly. |
| Consistency | Single-key operations | Linearizable per key at the primary; replica reads are eventually consistent (milliseconds lag) unless a primary/quorum mode is used; no cross-slot transactions | Cache semantics must be explicit so callers don't build incorrect invariants. |
| Security & privacy | Access/isolation | TLS in transit, optional at-rest encryption/volume encryption, ACL per tenant/service (keys/commands), no cross-tenant keys; PII minimization | Multi-tenant caches are a high-value data store; network access alone is insufficient authorization. |
| DR | Regional loss | Cache is rebuildable from backing stores; for persistent namespaces RTO ≤30 min/RPO ≤5 min with snapshots/replay; no cross-region automatic failover by default | A cache is not the primary copy; DR is primarily DB/rebuild rather than replicating every byte. |
| Observability | Coverage | 100% node/cluster metrics, slow commands, hot keys, eviction/memory, replication and failover traces | Distributed cache failures show up as tail latency before availability loss. |
| Cost | Memory efficiency | Track cost per GB-hour and per 1M ops; target ≥70% memory utilization on primary nodes without evictions of hot data | RAM/SSD is the dominant cost; replicas/overprovisioning are easy to waste. |

## 4. Capacity Estimation

All figures are **Assumptions** unless marked **Derived** or **Target**.

### Traffic

- **Assumption:** 2M ops/s average, 6M ops/s peak (3×); average request+response ~1 KB (key+value+protocol); 200k concurrent connections across clients.
- **Derived bandwidth:** $6\text{M ops/s} \times 1\text{KB} \approx 6\text{GB/s}$ full-duplex-equivalent. Request and response payload shares depend on the key/value mix (roughly 15–35 Gbps per direction before protocol overhead); plan ~60–80 Gbps aggregate across the fleet, with per-node and rack networking as the bottlenecks.
- **Derived per-node load:** choose a safe single-thread command budget of 30k ops/s per primary including TLS/network; $6\text{M} / 30\text{k} = 200$ primaries minimum at peak. Use **300 primaries** for 33% headroom and easier slot distribution (6.5M/300 = 20k ops/s peak per primary); replicas double node count for HA.
- **Derived recommended topology:** 300 shards × (1 primary + 1 replica) = 600 data nodes at 128 GB RAM; $20\text{TB} / 300 \approx 68\text{GB}$ of value data per primary (~30TB fleet-wide after the 40–50% per-item/allocator overhead). The 38.4TB raw primary RAM leaves roughly 8TB (~22%) for fragmentation, hot shards and growth. (If multi-AZ replica reads serve read traffic, account for their bandwidth separately.)

### Memory/storage and growth

- **Assumption:** 20 TB logical cached values; key + hash-table/allocator/TTL metadata overhead ~40–50%; plan ~30 TB primary memory required before eviction cache.
- **Derived:** 300 × 128 GB = 38.4 TB raw primary RAM; ~30 TB dataset/overhead leaves ~8 TB for fragmentation, hot-key replicas and headroom; replicas add 38.4 TB for HA capacity. This is deliberately overprovisioned versus 20 TB to avoid OOM/eviction storms.
- **Derived snapshots:** 20 TB snapshot compressed/streamed to object storage; retain 2–3 versions (e.g., daily + weekly) = 40–60 TB object storage per cluster before growth; snapshotting throttled and off-peak to protect p99.
- **Growth:** **Assumption** dataset grows 25%/year, QPS grows 30%/year. 1-year: ~25 TB, ~7.8M ops/s peak → ~400 shards; 5-year: ~61 TB, ~22.3M ops/s peak (with current caching efficiency) → ~750+ primaries and 1,500 nodes, requiring a multi-cluster/sharded-cell architecture and stronger hot-key/tenant isolation. Growth alone may not be linear if hit ratio improves or DB sharding shrinks working set; re-estimate.

### Hot-key and cache-miss amplification

- A single hot key can receive up to the node's total safe command budget (~30k/s) or more, regardless of 300 shards. For an object read at 100k/s, Redis Cluster cannot spread the key across slots; use client/L1 local cache, read replicas, request coalescing, key splitting for counters (e.g., sharded sum) or a CDN for public data. This drives architecture beyond adding nodes.
- If hit ratio drops from 95% to 80% at 2M QPS, backing DB sees 200k extra QPS—often enough to fail. Cache-stampede protection and DB load-shedding are part of the requirement, not an afterthought.
- **1/5-year planning:** use per-node memory and ops measurements, not only item count; fallback DB capacity must be sized for at least the agreed degraded peak (e.g., 25% of cache traffic plus normal traffic), or callers must load-shed.

## 5. API Design

### Data-plane protocol (Redis-compatible, RESP over TLS)

Core commands (examples):

```http
SET tenant:app:user:123:profile <value> EX 300 NX
GET tenant:app:user:123:profile
HSET tenant:app:user:123:flags "beta" "1"
ZADD tenant:app:leaderboard:day 1200 "user:123"
ZREVRANGE tenant:app:leaderboard:day 0 9 WITHSCORES
DEL tenant:app:user:123:profile
EVAL "if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end" 1 lock:dr:42 token-123
```

The platform exposes a standard RESP endpoint per cluster/tenant; clients use a smart library that hashes keys to the 16,384 cluster slots, maintains topology, handles `MOVED`/`ASK` redirects and retries only safe/idempotent operations. Multi-key scripts require a hash tag in the key (`{user:123}:profile`) so keys share a slot; the client validates this before sending.

### Admin/control APIs (internal, authenticated)

```http
POST /v1/clusters/{cluster_id}/namespaces
Authorization: Bearer <platform-admin-token>
Idempotency-Key: ns-tenant-7-v1
{ "tenant_id": "tenant_7", "max_memory_bytes": 4294967296, "max_ops_per_sec": 5000, "eviction_policy": "allkeys-lfu", "allowed_commands": ["GET","SET","DEL","HSET","HGET","EXPIRE","EVAL"], "acl_user": "tenant_7" }
-> 201 Created { "namespace_id": "ns_7", "status": "provisioning" }

GET /v1/clusters/{cluster_id}/nodes?cursor=...&limit=100
GET /v1/clusters/{cluster_id}/slots?cursor=...&limit=1000
POST /v1/clusters/{cluster_id}/resize { "add_shards": 50, "zone_balanced": true }
POST /v1/clusters/{cluster_id}/failover { "shard_id": "...", "target_node": "..." , "reason": "maintenance" }
POST /v1/clusters/{cluster_id}/snapshots { "ttl_hours": 24 }
```

- Admin APIs require strong auth (mTLS/OIDC + RBAC), support idempotency for resize/snapshot/failover operations, and return operation IDs for progress (`GET /v1/operations/{id}`). List endpoints use opaque cursors. Failover is audited; destructive operations need reason/change ticket.
- Error contract: data plane returns RESP errors (`MOVED`, `ASK`, `CLUSTERDOWN`, `READONLY`, `OOM`, `WRONGTYPE`, `NOSCRIPT`, timeout); admin returns `400/401/403/404/409/429/503` with retry guidance. Clients should refresh slot maps on `MOVED`, retry idempotent reads on network errors with a jittered budget, not retry blindly on `OOM`/`READONLY`, and never treat `ASK` as a permanent topology change.
- **Idempotency/atomicity:** `SET NX`, compare-and-set (`WATCH/MULTI/EXEC` or Lua) and single command atomicity are the contract. `INCR` retried after a timeout can double-increment; callers must use a token/idempotency key or Lua check. For counters requiring loss-proof behavior, use a durable store or design reconciliation.
- **Auth:** per-tenant ACL users scoped by key prefix and command allowlist; no default admin access from application networks; rotate credentials via secret manager; admin APIs separate network/identity. TLS-only, with optional client certs for high-trust services.
- **Pagination:** only admin/list/snapshot metadata endpoints; data-plane scan commands are slow and cursor-based/keyspace-limited, disallowed or rate-limited for tenants.

## 6. Data Model

### Logical data model

Redis-style data types:

| Structure | Typical use | Internal representation / helpers |
|---|---|---|
| String | cache object, lock token, counter | SDS bytes; TTL in expires dict |
| Hash | object fields, session attributes | listpack/small hash or hash table for large fields; field-level operations |
| List / Set | queues, membership | quicklist/listpack/hash table |
| Sorted set | leaderboard, rate/time-window state | skiplist + hash table; score/rank ranges |
| Stream (optional) | event buffer | radix tree; not a durable broker |
| Key metadata | type, TTL, LRU/LFU stamp, encoding, tenant namespace implicit prefix | dict entry / LRU clock; estimate with `MEMORY USAGE` |

Keys are partitioned into **16,384 hash slots** by CRC16 of the key (hash tags override); each slot belongs to exactly one primary shard and its replicas. Values are opaque bytes; there are no secondary indexes. Expiration is lazy on access plus periodic active sampling; many simultaneous expirations cause CPU spikes, so clients should add TTL jitter and avoid mass expiry at the same second. Eviction policies (`noeviction`, `allkeys-lru`, `allkeys-lfu`, `volatile-*`) are chosen per namespace; `noeviction` protects important tenants but surfaces `OOM` errors.

### Control-plane and metadata model

| Entity | Fields | Store/consistency |
|---|---|---|
| `cluster` | cluster_id, region/azs, protocol version, config epoch, state | Strong/consensus control DB |
| `node` | node_id, host, AZ, capacity, role, state, last_heartbeat, version | Control DB + heartbeats; placement constraints |
| `shard` | shard_id, primary_node, replica_nodes, slot_range, assignment_epoch, replication_offset | Control DB; epoch fencing |
| `slot_map` | shard owning each slot (16,384 mapped ranges), epoch, checksum | Versioned config distributed to clients/control; optimistic refresh |
| `namespace` | tenant/app prefix, memory quota, ops quota, eviction policy, ACL user, persistence flag | Control DB; enforced at nodes/proxy and metrics |
| `snapshot` | snapshot_id, cluster_id, created_at, object URI, checksum, retention | Object store manifest + control DB; immutable |
| `operation` | op_id, type, request body, idempotency key, state, progress, actor, audit | Control DB, idempotent state machine |
| `audit_event` | actor, action, target, reason, before/after, timestamp | Append-only audit storage |

### Sharding, replication, lifecycle and schema evolution

- **Sharding:** slot ranges assigned to shards; a shard's primary serves writes; replicas replicate asynchronously via an offset/backlog and can serve reads. Rebalancing moves slots with `MIGRATING`/`IMPORTING` handshakes; clients receive `ASK` during the move. A slot always has one primary per epoch; control-plane failure must stop promotion rather than allow two primaries (split-brain).
- **Replication:** primary→replica streaming with replication offset; failover promotes the most up-to-date replica; asynchronous replication means a window of acknowledged writes can be lost. `WAIT`/quorum can reduce that window but adds latency and still lacks the full durability of a consensus database unless AOF fsync/replication semantics are carefully configured. Callers requiring no-loss values must use a durable system. Replicas are placed across AZs and racks.
- **Lifecycle:** TTL is explicit per key (sessions, rate windows, profiles); tenant quotas enforce memory; snapshots are optional and point-in-time; AOF/snapshot retention is bounded. Config/policy changes are versioned; keys can be flushed only via audited admin op scoped by tenant/prefix.
- **Schema evolution:** values are opaque to the cache; client payloads carry versioned schemas. Key prefixes include a version when value format changes (`tenant:app:v2:user:{id}`), with dual-read/write migration and TTL overlap; old keys expire. Namespace rename requires a controlled dual-key migration, not a mass `KEYS` scan.
- **Consistency per entity:** per-key operations at primary are linearizable (single-thread execution); replica reads are eventually consistent (lag usually ms, but can grow under network pressure); no cross-slot atomic transaction. TTL/eviction are eventually applied on replicas; failover can resurrect expired? A replica may promote with an old TTL view; clients must revalidate/expire. Cache entries must be treated as advisory and reproducible.

## 7. High-Level Architecture

```mermaid
flowchart TD
    App1["Service instance A (smart client)"] -->|"TLS RESP, slot routing"| P1["Shard 1 primary"]
    App1 -->|"read (optional)"| R1["Shard 1 replica"]
    App2["Service instance B (proxy/sidecar)"] -->|"TLS RESP"| P2["Shard 2 primary"]
    P2 --> R2["Shard 2 replica"]
    Control["Control plane (slot map, leases, quotas, ops)"] -->|"heartbeats/config"| P1
    Control --> P2
    Control --> R1
    Control --> R2
    P1 -->|"async replication"| R1
    P2 -->|"async replication"| R2
    P1 --> Obs["Metrics / logs / traces"]
    P2 --> Obs
    R1 --> Obs
    R2 --> Obs
    Backup["Snapshot / AOF backup worker"] --> P1
    Backup --> Object[("Object storage (snapshots, optional)")]
    Backing[("Backing DB for cache-aside")] --> App1
    App1 --> Backing
    App1 -->|"miss / read-through"| DBRelay["App-side cache-aside / request coalescing"]
    Admin["Platform admin / SRE"] -->|"mTLS + RBAC"| Control
    Control --> Audit[("Audit log / operations")]
```

Cache-aside, invalidation, eviction and stampede patterns are covered in [Caching](hld-caching.md); replication/failover and partitioning in [CAP & Consistency](hld-cap-consistency.md) and [Distributed Systems](hld-distributed-systems.md); traffic routing in [Load Balancing](hld-load-balancing.md) and [API Gateway & Proxies](hld-api-gateway.md).

### Component responsibilities

- **Data nodes:** execute Redis-style commands single-threaded, persist/serve keys in RAM, manage TTL/eviction, replicate, failover via cluster protocol. They enforce ACL/tenant quotas (as configured) and expose node metrics; no cross-shard query planning.
- **Primary shard:** authoritative owner for its slot range's writes and linearizable single-key operations. It must reject writes if it has lost ownership (epoch/fencing/READONLY) — stale primaries after a partition otherwise corrupt or diverge data.
- **Replica shard:** asynchronous copy for HA and optional read scale. It serves reads only under explicit lag/consistency policy and never promotes itself without control-plane consensus/lease; a split-brain network partition must keep a quorum/side with valid leases.
- **Smart client / proxy:** maintains slot map and node health, computes CRC16 slot, routes reads/writes, handles MOVED/ASK, pipeline/pooling, timeouts/retries/circuit breaker. A sidecar/proxy can centralize protocol/multi-language support but adds a network hop and must scale; direct smart clients are preferred on the hot path.
- **Control plane:** manages cluster membership, slot assignment, placement/quotas, failover coordination and operations, exposed via admin API. Uses a strongly consistent metadata store/consensus for assignments/epochs; operators cannot directly edit node state. Config epochs are propagated to nodes/clients; stale config is rejected or refreshed.
- **Client-side cache-aside integration:** application reads cache, on miss reads backing DB and populates with TTL/jitter, using per-key single-flight/mutex or probabilistic early expiry to prevent stampede; negative caching for not-found (with short TTL) to prevent cache penetration; explicit invalidation after DB write (write-through/outbox or key versioning). The cache itself cannot make DB+Redis writes atomic; use transaction/outbox/invalidation events with retry and version checks.
- **Observability/backup/admin:** node/exporter -> metrics pipeline; slowlog/client traces; snapshot worker reads consistent point-in-time (RDB) from replicas/primaries with fork/COW considerations; backup uploads to object storage with checksum/retention; restore path validated.
- **Backing store:** remains the source of truth for cache-aside data and DB load protection; cache miss storms must not cascade. DB-side admission/load shedding and multi-key coalescing are part of the end-to-end design.

### Request and event flows

**Read (cache-aside):**

1. App computes slot/key and asks local L1 cache (optional, very short TTL) then smart client sends GET to primary or a healthy replica (reads from replica only if bounded staleness is acceptable).
2. On hit, return value; hot keys may be coalesced in the app/proxy, so 100k caller requests become fewer node reads.
3. On miss, app uses single-flight per key to load from the backing DB; without single-flight, 1000 concurrent misses become a stampede. Populate cache with TTL + jitter and return.
4. On `MOVED`, refresh slot map; on `ASK`, follow one-shot redirect during resharding; on timeout, retry within budget only if idempotent; fall back to DB and protect it with load shedding.

**Write (cache-aside/write-through):**

1. App updates DB (source of truth), then invalidates/deletes or updates cache; an outbox/event ensures invalidation is retried if cache is unavailable. Versioned keys/TTL prevent an older cache fill from racing a newer DB write.
2. Primary shard executes atomic command; replication is asynchronous. If the write must be safe from a failover race (e.g., a lease token), use a durable coordination system/quorum semantics, not vanilla async replication.
3. On failover, clients refresh topology from control plane; writes may lose a short tail—cache-aside code refills from DB. Persistent namespaces use snapshots/AOF with documented loss window.

**Resharding:**

1. Control plane selects source/destination for a slot range, sets migration state (epoch++), replicates existing keys, and switches ownership after catch-up.
2. Clients receive `MOVED` for completed slots and `ASK` during migration; both old/new state are explicitly staged so no write is accepted by the wrong primary. If ownership epoch is uncertain, serve a controlled error rather than both accepting writes.
3. After cutover, old replica is retired; hot slots may be split further; operation progress/audit recorded.

**Synchronous vs asynchronous:** data-plane commands are synchronous to the serving node; replication, snapshot, metrics, failover detection and slot rebalancing are asynchronous. Control-plane metadata updates and ownership changes require consensus/linearizable coordination—they cannot be eventually consistent during split-brain.

## 8. Component Deep Dives

### 8.1 Partitioning, consistent hashing and online resharding

The cache uses Redis Cluster's fixed 16,384 hash slots rather than a pure ring ring with virtual nodes: slots make ownership explicit and migration protocol simple; consistent hashing concepts still explain minimal key movement when nodes are added. A shard owns a contiguous/assigned set of slots; each key maps deterministically via CRC16 (or hash tag) to one slot. On scale-out, slot ranges move, so only keys in moved ranges relocate; hash tags allow co-locating related keys for multi-key scripts but can create hot slots if overused.

Resharding must not lose or duplicate writes for a slot. A source sets `MIGRATING` and serves existing keys, returning `ASK` for missing keys to the destination; destination sets `IMPORTING` and accepts `ASKING` requests; control plane sequences slot ownership with an epoch, updates the slot map, then clients refresh. Hot slots can be rebalanced, but a single hot key cannot be split across slots—use replicas, request coalescing, L1 caches, sharded counters, or a purpose-built counter service. A proxy cannot solve a single-key serialization bottleneck.

### 8.2 Replication, failover and cache durability semantics

Primary→replica replication is asynchronous for latency and throughput. On primary failure, the cluster promotes a replica with the highest replication offset; the gap between last ack and promoted offset is lost. This is usually acceptable for a cache because DB can rebuild entries, but dangerous if callers store ownership tokens, rate-limit budgets, or "exactly once" markers there. `WAIT`/quorum adds latency and can still lose on full failure; AOF fsync + durable disk shifts cost toward database territory.

Design rules:

- Primary is authoritative for single-key operations at its epoch; a promoted replica must invalidate stale connections and clients must route to the new owner. Old primary must reject writes (fencing/epoch/READONLY) after losing ownership.
- Network partition must be handled by quorum/lease-based failover (not "each side elects itself"); otherwise split-brain accepts divergent writes. Redis Cluster uses a majority of primaries for failover decisions; managed orchestration may replace this, but never with a single unquorumed controller.
- Replica reads may be stale by replication lag; use them for tolerant read-heavy data, never for a read-modify-write where correctness matters. Do not advertise "strongly consistent cache" without specifying primary/quorum mode and its cost.
- Optional snapshots/AOF are for recovery, not a substitute for DB transactions; restore validation, RPO/RTO documented per namespace. Cross-region replication is async and laggy; it is not active-active consensus.

### 8.3 Eviction, TTL, big keys and memory efficiency

Redis-style memory is not just dataset bytes: hash-table overhead, allocator fragmentation, key/metadata overhead, replication buffers, client output buffers and fork copy-on-write during snapshots all consume RAM. Size with 30–50% headroom and alert on fragmentation ratio, eviction rate and memory pressure. `noeviction` returns OOM rather than dropping data; `allkeys-lru/lfu` keeps cache availability but may evict hot entries unpredictably under attacker-driven cardinality. Pick policy per tenant/namespace; never let one tenant's fill rate evict a critical tenant's data—hard quotas and separate clusters are the reliable isolation.

Expiry has lazy + active sampling: a burst of same-second expirations burns CPU; add TTL jitter. Big keys (huge strings/lists) block the single thread, blow network buffers and replication; enforce value/collection size limits, chunk/avoid them, and monitor `MEMORY USAGE`/slowlog. Avoid `KEYS`, unbounded `SCAN`, expensive Lua loops, and long pipelines; rate-limit them. Cache-aside should use negative caching with short TTLs, single-flight loaders, request coalescing and TTL jitter/early recompute (XFetch-like) to handle stampedes and cache penetration. A single miss burst can take down the DB even if Redis stays healthy.

### 8.4 Hot keys, noisy tenants and resilience patterns

When one key exceeds a node's command capacity, scaling the cluster does not help: the key belongs to one slot/primary. Mitigations:

1. **Client-side/proxy L1 cache** with short TTL/stale-while-revalidate for read-heavy values (most effective for public/config data).
2. **Read replicas** for reads (bounded lag) and request coalescing in the proxy to collapse duplicate reads.
3. **Counter sharding:** split a hot counter into N keys chosen by hash/random and sum on read; accept approximate/in-flight reads and reconcile periodically. For exact budgets and locks, use durable counters/consensus.
4. **Key redesign:** avoid coarse keys (e.g., one giant leaderboard or global config); partition by time/user/bucket.
5. **Cluster/cell isolation:** separate admission quotas, connection limits, per-tenant worker pools and clusters for critical workloads; rate-limit abusive tenant commands.

Tenant isolation requires both soft quotas and physical separation for the largest/critical tenants. Redis ACLs scoping keys/commands prevent accidental cross-tenant access but not resource starvation; quotas, scheduling, deployment isolation and observability are needed. A single tenant's TTL storm or hot key must be visible and actionable (noisy-neighbor alerts).

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Partition scheme | 16,384 hash slots with explicit ownership | Pure consistent-hash ring | Simpler migration/protocol; hash tags/local mapping; fixed slot count is manageable at cluster scale. |
| Data placement | Hash-partitioned by key, replicas across AZs | Replicate all data to every node | Full replication too costly for 20+ TB; explicit HA replicas cover AZ failure. |
| Replication | Async primary→replica; optional WAIT/durability | Synchronous consensus per write | Async gives sub-ms latency/high ops; accepts tail loss on failover. Critical state uses DB/consensus. |
| Eviction | Per-tenant configured LRU/LFU/TTL with quotas | Single global LRU or no eviction | Isolation and predictability vs some idle memory; noeviction turns pressure into errors. |
| Client path | Smart client with optional proxy | Mandatory central proxy | Direct path lower latency; proxy eases multi-language/protocol but adds latency and scaling risk. |
| Persistence | Optional snapshots/AOF, default ephemeral | Always AOF fsync or durable DB | Durability costs RAM/disk/latency and misleads callers; cache-aside rebuilds from DB. |
| Hot-key relief | L1 cache, coalescing, replicas, key split | Add more shards | Sharding cannot split one key; these directly address per-key/request concentration. |

## 9. Distributed Systems Considerations

- **Consistency model:** single-key ops are linearizable at the primary within one epoch; multi-key ops only atomic when hash-tagged to one slot/script; replica reads are eventually consistent; TTL/eviction are eventual on replicas. Expose `read-your-writes` only by reading from primary after a write; do not build cross-key invariants in the cache.
- **CAP/PACELC:** during partition, failover requires a majority of the control/quorum side; the minority side stops accepting writes. Availability concerns are less strict for a rebuildable cache, so prefer consistency of ownership (CP) over serving split-brain writes (AP for reads on replicas may be allowed).
- **Replication:** async streaming by offset; failover promotes the replica with highest applied offset; monitor lag. Replica reads need lag bounds; register client interest in `READONLY`/topology changes. Snapshot/AOF are separate recovery mechanisms with their own RPO.
- **Partitioning/rebalancing:** hash slots/epochs; source/destination migration states; clients handle MOVED/ASK; slot ownership is fenced to prevent two primaries. Rebalance during low traffic or throttle to protect latency; placement respects AZ anti-affinity.
- **Leader election/fencing:** control plane uses consensus/leases (e.g., Raft/etcd) for membership/epochs; nodes reject stale-epoch operations. A cache-based distributed lock (single key SET NX with TTL) is unsafe under failover/clock skew without fencing tokens and authoritative checks; use a consensus lock service or make the downstream resource idempotently guard the operation.
- **Idempotency/retry:** reads retry with jittered budget and topology refresh; writes retry only when commands are idempotent (`SET`, `DEL` mostly; `INCR`/Lua need request IDs/checks). Never auto-retry `MOVED` loops indefinitely; circuit break after repeated topology mismatch and fall back to DB/alert.
- **Backpressure:** memory quotas/OOM, client output buffer limits, connection limits, command/pipeline rate limits, slow command timeouts; shed/reject rather than queue indefinitely. Backing DB has bulkhead/load shedding for miss storms; cache clients use timeouts/fallback rather than blocking request threads.
- **Clock/timing:** TTL uses node clock; small clock skew across nodes is acceptable but expiry near boundaries isn't a correctness primitive. Idempotency/TTL windows need margin; don't use cache TTL as a cross-service transaction deadline. Rate limiter clocks should be centralized/authoritative.
- **Failure domains:** isolated cells/clusters per region; avoid one giant cluster whose control plane or hot tenant causes global failure. Cross-region async replication is optional per namespace and cannot be active-active for writes without conflict handling.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation |
|---|---|---|---|---|
| Client/app instance failure | Health checks, error/timeout rate | Local caller fails/restarts | Other clients continue; connection pools close; no cache-wide impact | Reconnect/refresh topology; in-flight requests fail with idempotent retry; no data repair |
| Primary shard node failure | Node heartbeat, cluster health, client timeouts | Writes/reads for slot range fail briefly | Replica promoted; clients refresh `MOVED`/topology; other shards unaffected | Promote highest-offset replica; accept bounded tail loss; verify split-brain fencing; rebuild evicted data from DB |
| Replica failure | Replica heartbeat, replication lag | No availability loss if primary healthy; reduced read capacity | Shard continues on primary; replace replica in background | Rebuild replica from primary/snapshot; catch up; verify full sync/offset |
| Network partition / split brain | Cluster/quorum health, cross-AZ probes | One side may lose writes; risk of divergent primaries | Quorum side continues after failover; minority rejects writes/read-only; clients switch to healthy owner | Heal partition, fence stale primary by epoch, resync/replace divergent replica; callers rebuild cache from DB; no blind merge of cache state |
| Control-plane/consensus failure | Control health, stale slot maps, operation stalls | Topology changes/failover/scale pause; data plane may continue briefly | No slot rebalancing; existing primaries keep serving with last known map; stale control ops rejected | Restore consensus quorum/leader from replicas/snapshot; replay audited ops idempotently; refresh clients |
| Data-node OOM / memory pressure | Memory alerts, eviction spike, OOM errors | Increased misses/latency; some writes rejected if noeviction | Eviction for cacheable namespaces, load shedding, failover/shift load; fallback to DB | Add capacity/rebalance or reduce dataset/TTL; fix hot keys/big keys/quota; restart node and warm cache |
| Backing DB down/slow + cache miss storm | DB latency/errors, cache hit drop, app latency | Origin overload, user-facing latency/errors | Single-flight/coalescing, negative cache, serve stale if allowed, load-shed low priority; protect DB with bulkheads | Recover DB, warm cache gradually with rate-limited backfill; verify TTL/versions; postmortem |
| Snapshot/AOF corruption or failed restore | Checksum/restore validation failure | Lost cached data for persistent namespace; recovery delayed | Treat as cache miss/rebuild from DB or previous snapshot; don't overwrite healthy primary blindly | Validate snapshot, restore to staging, checksum/count verify, then promote/swap; documented RPO |
| AZ failure | AZ health, node losses, capacity alarms | Node failures across one AZ; transient errors/latency | Replicas in other AZs promote; traffic shifts; reshard capacity may need surge | Replace nodes in surviving AZs, rebalance slots respecting anti-affinity, verify no dual-primary, monitor SLO |
| Regional outage | Region health, DNS/global routing | Regional cache unavailable; local apps fail over/route to DR region | Cache is rebuildable; apps degrade to DB or route reads to DR cache if replicated; writes pause for persistent namespaces until consistent | Rebuild/warm cache from DB, restore snapshots with RPO, validate; no automatic cross-region dual-writes without conflict protocol |
| Bad config / resharding bug / operator error | SLO deviation, topology errors, audit/approval | Wrong eviction, hot slot/host, or unavailable cluster | Throttle/abort operation, freeze control changes, route around affected shard; roll back config epoch | Restore last known good topology from consensus snapshot, reconcile slot ownership epochs, client refresh; postmortem |
| Runaway command/Lua/large key | Slowlog, CPU spike, timeout | Local shard tail latency/failure | Rate-limit/kill slow scripts per policy, reject big writes, circuit breaker, shift traffic | Identify key/tenant/script, fix client, flush namespace with audit, rebalance if hot |

**Source of truth:** backing databases are authoritative for cache-aside data; cache nodes hold rebuildable copies. Control-plane consensus snapshot is authoritative for slot/lease epochs. On restore/recovery, validate ownership epoch first, then refill cache from DB; deploy cache version/namespace changes only via audited control paths.

## 11. Security & Compliance

- **AuthN/AuthZ:** TLS/mTLS on all node/client/control connections; per-tenant ACL users restricted to key prefixes and allowed commands; no `FLUSHALL`, `CONFIG`, `DEBUG`, `KEYS` or admin commands for app roles. Admin APIs require OIDC/mTLS + RBAC + MFA/step-up, separate management network, and four-eyes approval for destructive operations. Client topology info does not grant data access.
- **Tenant isolation:** logical namespace prefixes/ACL plus per-tenant quotas; physical clusters/cells for the largest or regulated tenants. Avoid prefix collisions (hash tag namespace); validate ACLs with automated cross-tenant tests. Prevent one tenant's keyspace scans/slow scripts from consuming shared CPU via quotas/timeouts.
- **Encryption and secrets:** TLS in transit; volume/at-rest encryption for host disks/snapshots; secrets/ACL credentials in a vault and rotated. Redis commands/payloads can contain PII/tokens: minimize sensitive data, avoid logging values or key names with PII, mask admin/slowlog output, and set key-name conventions that do not embed secrets. Sessions/tokens should be short-lived/hashed where feasible.
- **Abuse and application safety:** arbitrary Lua scripts are powerful; restrict `EVAL` to trusted roles or validate scripts, set timeouts/memory limits and avoid executing untrusted input. Prevent cache poisoning (tenant key namespace, authenticated writers), cache penetration (negative cache/rate limits) and SSRF via URLs stored/cached. Enforce key/value size limits and TTL maxima; an attacker shouldn't be able to fill a tenant to evict critical values.
- **Audit and compliance:** audit admin/config/failover/namespace/ACL/FLUSH/restore actions with actor/reason/ticket and immutable retention; monitor rejected ACL/auth attempts. Cache is ephemeral but may hold PII: document that data is non-authoritative, support invalidation on deletion/consent withdrawal, and ensure backups/snapshots obey retention/deletion policies. Data residency constrains regional/cluster placement; compliance claims (GDPR/SOC2/PCI) depend on org controls beyond cache design.
- **Network:** no public internet exposure; service network segmentation and security groups; control plane isolated. Avoid cross-region unencrypted replication or shared admin credentials across clusters; region-specific key/namespace controls.

## 12. Observability & Operations

### SLIs, SLOs and alerts

- **Latency/availability:** command latency p50/p95/p99 by command class and node; timeout/error rate; cluster availability; failover duration. SLO p99 < 3 ms in-AZ, 99.99%; page on p99 burn, node loss without failover, quorum loss.
- **Efficiency:** cache hit ratio by tenant/key-prefix and miss latency; evictions/s, keyspace hits/misses; CPU/memory/fragmentation; network bandwidth; ops/s per node/slot. Alert on hit-ratio drop, eviction spike, memory utilization >80%, fragmentation >1.5, hot-key suspicion.
- **Correctness/safety:** replication lag, split-brain/dual-primary indicators, failed/pending resharding, slot ownership errors, OOM/READONLY rates, slowlog count/CPU, big-key scan findings, cluster config epoch mismatches. SLO: zero split-brain accepted writes; alert on stale ownership.
- **Recovery:** snapshot duration/success/checksum, restore time, AOF errors, cross-region replication lag for persistent namespaces, backup retention.

### Instrumentation and operations

- Export per-node metrics (ops by command, latency histograms, CPU, used/evicted memory, connections, replication offset/lag, slowlog, client buffers); aggregate by cluster/shard/AZ/tenant. Use command-level metrics only for expected bounded command sets to control cardinality; sample slowlog/logs with redaction; trace cache spans with key prefix/command (not full key/PII) and correlate request trace to DB spans.
- Dashboards: heatmaps of node CPU/slot load, memory growth vs quota, hit ratio by tenant, eviction/TTL expiry waves, replication lag, resharding progress, failover timeline, hot keys/top consumers. Alert runbooks: primary failure/split-brain, quorum loss, resharding stalled, OOM, hot key, backup failure, client topology storm.
- Operations: rolling upgrades without mixing incompatible cluster protocols; drain/replica-first; control-plane leader election tested; resharding/scale operations throttled and staged with idempotent operation IDs; canary config changes. Maintain a kill switch/per-tenant throttles and tested capacity headroom for AZ loss.
- Game days: primary kill in an AZ, network partition, slow consumer/client retry storm, miss storm + DB failover, resharding under peak, snapshot restore and hot-key saturation. Confirm no dual primaries, measure failover and client recovery, and verify fallback SLOs.

## 13. Cost Optimization

- **Major drivers:** RAM for primary+replica nodes (dominant), CPU/network capacity, snapshot/AOF disk + object storage, cross-AZ/cross-region replication traffic, observability log/metric volume, overprovisioning for peak and failover. Premium cloud instance pricing for memory-optimized nodes can dwarf DB storage cost if cache efficiency is poor.
- **Levers:** keep only hot working set (eviction/TTL policy, compress/serialize compactly); use LFU/TTL instead of replicating cold data; right-size replicas and read scaling; avoid unnecessary cross-AZ replicas for rebuildable noncritical namespaces but keep HA for critical; pool connections and pipeline where safe; cap/compact logs and traces; throttle high-cardinality metrics; tier snapshot retention/object storage; use reserved/sustained-use discounts; deduplicate/cache at L1 to reduce ops.
- **Trade-offs:** adding replicas/L1 caches or read replicas reduces latency/DB load but costs RAM/ops; AOF/durability increases cost and latency; more headroom lowers eviction risk but lowers utilization. Target 70%+ primary memory utilization with monitored eviction-free hot set rather than 95% to avoid OOM instability. A precise 95% hit ratio may cost more RAM than the DB it saves; measure GB saved per unit cost.
- **Cost guardrails:** per-tenant quotas/cost allocation, budget alerts, forecast at 25% growth, review cluster count/replica policy and snapshot retention quarterly. Do not cut failover/quorum/fencing or tenant isolation to save cost; those prevent incidents far costlier than nodes. Cache penetration/stampede prevention protects the DB, which is often the bigger hidden cost.

## 14. Scalability & Evolution

### At 10×

- 200 TB / 60M ops/s: 10× shards (3,000 primaries + replicas) requires multiple clusters/cells because one control plane and slot map/client topology at this size becomes operationally risky. Partition tenants/workloads across clusters; use global proxy/registry for routing by cluster-id.
- Hot keys/noisy tenants become the first failure mode; L1 caches, read replicas, request coalescing, key splitting and physical isolation are mandatory. Resharding 3k nodes needs automation, canary, rate limits and verification of slot ownership/epochs. Capacity headroom for rolling failure/AZ loss must be explicit; cross-AZ network cost grows with replication.
- Move cold/unneeded data out (DB/CDN), retain only hot working set per cluster; split control plane per region with global metadata registry. Observability/metrics cardinality grows; sample/aggregate before it becomes a second system.

### At 100×

- ~2PB/600M ops/s is no longer a single cache product instance. Build a multi-region, multi-cell cache platform with per-tenant placement/residency, hierarchical L1/L2 caches, and workload-specific clusters (sessions, hot counters, hot objects, rate limiting). Cross-region replication for persistent namespaces uses explicit conflict/ownership policies, not one global cache.
- Protocol compatibility and client fleet management become major; sidecar/proxy layers may centralize routing/migration for non-smart clients. Consider purpose-built systems for extreme hot counters/leaderboards (sharded counters, in-memory computing grids, durable KV) rather than one Redis key; tiered memory (DRAM/SSD/NVMe) for larger datasets; kernel/network optimizations and dedicated hardware.
- Cost optimization via compression, tiering, cache hierarchy and workload isolation; capacity forecasts per cell; automated placement/evacuation for hardware failures. Control plane evolves to per-cell consensus + global routing, with audits/fencing across cells. Keep the same semantics (single-key atomicity, explicit durability/consistency) so applications can reason about degraded modes.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1: data types/TTL | Data node + client protocol | Redis-style commands, active/lazy expiry, TTL jitter guidance | TTL wave/CPU spike, node failure | Command conformance tests; expiry timing tests; load with mixed TTLs |
| FR2: atomic single-key ops | Primary shard | Single-thread command execution, Lua/hash-tag slot guard, CAS | Retry after timeout, cross-slot script | Concurrent increment/CAS race tests; retry-idempotency verify; cross-slot rejection test |
| FR3: eviction/memory control | Node memory manager + quotas | maxmemory policy, LFU/LRU, hard tenant quotas, big-key limits | OOM, eviction storm, noisy tenant | Memory-pressure/eviction tests; noeviction error behavior; quota isolation test |
| FR4: partition/resize | Control plane + slot map + clients | 16,384 slots, MOVED/ASK migration, epoch fencing, online rebalancing | Reshard stall, stale client map, split ownership | Reshard during load; ownership-epoch conflict test; client topology refresh test |
| FR5: replication/failover | Primary/replica + cluster consensus | Async replication, promote highest-offset replica, topology refresh | Primary loss, network partition/split brain | AZ/primary kill tests, measure failover/loss window; partition test verifies minority rejects writes |
| FR6: tenant isolation | Namespace/quotas + ACL | Key-prefix ACL, command allowlist, memory/ops quotas, cell isolation | Noisy tenant saturation, cross-tenant access | Authz matrix/negative tests; noisy-tenant load test; quota enforcement audit |
| FR7: admin control plane | Admin API + operations state machine | OIDC/mTLS+RBAC, idempotent ops IDs, audit, cursor lists | Control-plane failure, bad operator config | Authz/audit tests; idempotent op retry; control-plane failover drill; rollback test |
| FR8: optional persistence/DR | Snapshot/AOF + object store + cross-region async | Point-in-time snapshot, checksum, documented RPO, restore staging | Snapshot corruption, region loss | Restore/checksum drill measuring RPO/RTO; backup retention audit |
| NFR latency/availability | Multi-AZ shards/replicas + smart client | Replicas, connection pooling, timeouts/circuit breakers, fallback to DB | AZ failure, hot shard, timeout storm | Peak load p99 per-command; AZ failover game day; fallback load test |
| NFR durability/consistency | Consensus metadata + primary/replica configuration | Explicit async loss window, optional WAIT/AOF, single-key semantics docs | Split brain, lost tail writes, stale replica read | Failover write-loss measurement; consistency contract review; stale-read test |
| NFR security | TLS/ACL/KMS/network isolation | Encrypted transport/at rest, tenant ACL, redacted logs, audit, size limits | Credential leak, cache poisoning, PII exposure | Pen-test, ACL/negative tests, log redaction review, poison/penetration tests |
| NFR observability/cost | Metrics pipeline + capacity/cost model | Per-node/tenant SLI dashboards, slowlog/hot-key alerts, cost per GB/ops | Silent tail latency, budget overrun | Alert drills, slow-command injection, monthly cost/capacity review |

## 16. Interview Follow-Up Questions

1. **A hot key receives 1M reads/s. You have 1,000 shards. How do you serve it without melting the node?**
   *Discussion:* cannot shard one key; L1/client cache with stale-while-revalidate, request coalescing/proxy, read replicas, split counters if applicable, CDN for public values; identify hot key via sampling/metrics, avoid thundering herd refill, protect DB on miss. Distinguish read hot key vs write hot key (writes require sharded counter/purpose-built store).

2. **The primary fails; the replica is promoted. Which writes are lost and how do you design callers around it?**
   *Discussion:* async replication window; `WAIT`/AOF trade-offs vs latency; cache-aside rebuild from DB; locks/rate-limit tokens need durable/consensus state or fencing; client refresh topology, avoid stale primary split-brain. Explain not to use cache as source of truth and how to measure loss window.

3. **Redis lock with SET NX and TTL is used to prevent double payment. What can go wrong?**
   *Discussion:* lock expiry while holder still working, GC pause, clock skew, async failover losing lock, network partition, split-brain; no mutual exclusion guarantee without fencing token and resource-side validation. Prefer durable DB unique constraint/idempotency or consensus lock with fencing; TTL alone is not safety.

4. **How do you reshard a cluster during peak traffic without dropping or duplicating keys?**
   *Discussion:* slot migration protocol, MIGRATING/IMPORTING/ASK/MOVED, epoch fencing, throttle and batch small slots, client refresh, safety checks; writes for a migrating slot handled by old/new owners deterministically; verify counts/checksums and rollback plan; multi-key hash tags constrain movement.

5. **Cache hit ratio drops and the backing DB is about to be overwhelmed. What do you do now, and what would you have built beforehand?**
   *Discussion:* immediate: single-flight coalescing, negative cache, stale-while-revalidate, load-shed low-priority traffic, DB admission/bulkheads, add capacity/warm cache; prevention: TTL jitter, probabilistic early refresh, request dedupe, cache warming, bulkhead per dependency, monitor miss surge; distinguish cache penetration vs stampede.

6. **What consistency guarantee do you give a caller that writes a key then reads it from a replica? How do you implement read-your-writes?**
   *Discussion:* async replication → replica may lag; route that read to primary or pin to offset; per-key atomic semantics vs cross-key; TTL/eviction on replica; publish lag metrics; avoid read-modify-write on replicas. Discuss if needing stronger guarantees means durable/consensus store.

7. **How do you prevent one tenant from evicting another tenant's data or exhausting CPU?**
   *Discussion:* ACL/key namespace is not resource isolation; memory quotas, noeviction vs policy per namespace, per-tenant connection/ops limits, rate limiting, big-key/scan bans, dedicated cluster/cell for large critical tenants, noisy-neighbor detection and billing. Explain cost/complexity trade-off and capacity reservation.

8. **What changes at 100× scale, and would you still use a single Redis cluster?**
   *Discussion:* cell-based architecture, per-region/tenant clusters, control plane scale, L1/L2 caching, hot-key/counter specialization, tiering, client protocol/proxy, durability boundaries, cost. Maybe term/keyspace migration; why one giant cluster's control plane/slot map/hot tenant is a single failure domain; what semantics stay stable.
