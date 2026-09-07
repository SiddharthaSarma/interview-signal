# Distributed Systems — Interview Guide

## Table of Contents
1. [What is a Distributed System?](#what-is-a-distributed-system)
2. [Why Distribute?](#why-distribute)
3. [The Fallacies of Distributed Computing](#the-fallacies-of-distributed-computing)
4. [Distributed System Challenges](#distributed-system-challenges)
5. [Distributed IDs](#distributed-ids)
6. [Distributed Locks](#distributed-locks)
7. [Leader Election](#leader-election)
8. [Distributed Rate Limiting](#distributed-rate-limiting)
9. [Distributed Counters](#distributed-counters)
10. [Gossip & Membership](#gossip--membership)
11. [CRDTs](#crdts)
12. [Clock Synchronization](#clock-synchronization)
13. [Exactly-Once Semantics](#exactly-once-semantics)
14. [Designing a Distributed ID Generator](#designing-a-distributed-id-generator-worked-example)
15. [Designing a Distributed Cache](#designing-a-distributed-cache-worked-example)
16. [Designing a Distributed Queue](#designing-a-distributed-queue-worked-example)
17. [Interview Questions](#interview-questions)
18. [Quick Reference Card](#quick-reference-card)

---

## What is a Distributed System?

A **distributed system** is a collection of independent computers that appears to its users as a single coherent system. The nodes run concurrently, communicate over a network, and can fail independently.

```mermaid
flowchart LR
    N1["node 1"] --> N2["node 2"] --> N3["node 3"]
    N1 -. "independent failures" .- N3
    N2 -. "independent failures" .- N1
    subgraph System["all nodes cooperate → 'one system' to the user"]
        N1
        N2
        N3
    end
```

**Famous quote (Leslie Lamport):** *"A distributed system is one in which the failure of a computer you didn't even know existed can render your own computer unusable."*

## Why Distribute?

| Driver | What it buys |
|--------|--------------|
| **Scalability** | More machines = more capacity than any single box |
| **Availability** | Replicas keep serving when nodes fail |
| **Geo-distribution** | Data and compute near users worldwide |
| **Cost** | Commodity hardware beats one giant machine |
| **Isolation** | Failure of one node doesn't kill the system |

---

## The Fallacies of Distributed Computing

The classic list — every assumption that's false in practice:

| # | Fallacy | Reality |
|---|---------|---------|
| 1 | The network is reliable | Packets drop, timeout, reorder |
| 2 | Latency is zero | Every hop costs milliseconds |
| 3 | Bandwidth is infinite | Throttling, limits, costs |
| 4 | The network is secure | Eavesdropping, MITM — use TLS/mTLS |
| 5 | Topology doesn't change | Nodes join/leave constantly |
| 6 | There is one administrator | Multiple teams, providers, regions |
| 7 | Transport cost is zero | Serialization, framing, retransmission |
| 8 | The network is homogeneous | Mixed protocols, versions, hardware |

**Interview use:** when designing any distributed feature, check your assumptions against the list — "I assumed the network is reliable" is the root of most distributed bugs.

---

## Distributed System Challenges

| Challenge | The core difficulty |
|-----------|---------------------|
| **Partial failure** | Some nodes succeed, some fail — the caller can't tell "slow" from "down" |
| **Ordering** | No global clock — which event happened first? |
| **Consistency** | Replicas diverge; converging costs coordination (CAP) |
| **Coordination** | Choosing leaders, locks, membership without a central brain |
| **Exactly-once** | At-least-once + retries → duplicates (idempotency) |
| **Time** | Clock skew breaks "latest write" reasoning |
| **Observation** | You can only observe your own state — the rest is guesses |
| **Testing** | Failures are hard to reproduce deterministically |

### The fundamental truth
> You cannot distinguish a slow node from a dead node, and you cannot rely on wall-clock ordering. Design for *uncertainty*, not *certainty*.

---

## Distributed IDs

### Why auto-increment fails
- Single sequence = single point of contention/bottleneck
- Multiple DBs (shards, multi-region) can't share one counter
- Sequential IDs leak information (order, volume) and enable enumeration

### Requirements for a good distributed ID
1. **Unique** across all nodes
2. **Scalable** — no central coordinator for every ID
3. **Sortable-ish** (timestamp-ordered) for time-based indexing (optional)
4. **64-bit** to fit in signed bigint

### Approaches
| Approach | How | Pros / cons |
|----------|-----|-------------|
| **UUID v4 (random)** | 122 random bits | ✅ free, no coordination · ❌ random — terrible for DB index locality |
| **UUID v7 (time-ordered)** | timestamp + random | ✅ sortable + unique — modern default |
| **Snowflake ID** | 41-bit ms timestamp + 10-bit machine ID + 12-bit sequence | ✅ sortable, 64-bit, ~4M IDs/s/node |
| **DB sequence / ticket server** | Central allocator hands out ranges | ✅ simple · ❌ central point + coordination |
| **Redis INCR** | Atomic counter | ✅ fast · ❌ single node (or cluster coordination) |
| **ULID / KSUID** | Time-ordered, base32/hex | ✅ sortable, compact, no coordination |

### Snowflake layout (Twitter)
```
 63     22         12           0
├──┤ ├───────────┤ ├───────────┤
  0 | 41-bit ms  | | 10-bit mid | | 12-bit seq |
     timestamp     |  machine id  |  per-ms counter
                   └─────────────┘
```
- **41 bits** of ms timestamp → ~69 years
- **10 bits** machine ID (5 datacenter + 5 worker)
- **12 bits** sequence per machine per ms → 4096 IDs/ms = ~4M/s

**Interview answer:** *"For a high-scale service I'd use Snowflake or UUIDv7: unique without coordination, 64-bit, and time-sortable. Random UUIDs are fine for client-generated IDs but they fragment B-tree indexes, so I prefer time-ordered IDs for hot tables."*

---

## Distributed Locks

### Why locks are hard in distributed systems
A local lock assumes the holder stays alive; a distributed lock must handle the holder **crashing mid-hold** (lock is never released) and **clock issues** (a paused holder's lease expires but it doesn't know).

### The basics — Redis lock with TTL
```
SET lock:order:123 token_abc NX PX 30000
  → acquired (only if not exists), auto-expires in 30s
release: compare token then DEL (only the owner releases)
```

### The problems
| Problem | Scenario |
|---------|----------|
| **Crash without release** | Solved by TTL (lease) |
| **Slow holder** | Work exceeds TTL → lock expires → second worker enters → both run (mutual exclusion broken) |
| **GC pause** | Holder pauses 40s (GC), lock expires, another worker acquires — original resumes, thinks it holds the lock |
| **Clock skew** | TTL measured by wall clock on different nodes |
| **Split brain** | Network partition → two leaders believe they own the lock |

### Redlock (Redis distributed lock) — the controversy
Multiple Redis nodes; acquire requires majority; release everywhere.
**Martin Kleppmann's critique:** Redlock isn't safe against GC pauses and clock jumps — it's a lease with a broken model. If correctness is critical, use **a consensus-based lock (etcd/ZooKeeper with fencing tokens)** instead.

### Fencing tokens (the correct pattern)
```mermaid
sequenceDiagram
    participant W1 as Worker 1
    participant W2 as Worker 2
    participant L as Lock (etcd/ZooKeeper)
    participant R as Resource API
    W1->>L: acquire lock
    L-->>W1: fencing token = 1
    W1->>R: call with token 1
    W2->>L: acquire lock (lease expired)
    L-->>W2: fencing token = 2
    W2->>R: call with token 2
    Note over W1,R: resource rejects token 1 (stale, < last used 2)
```
Even if two workers both "hold" the lock due to a lease expiry, the **resource** enforces the real mutual exclusion via token ordering.

| Lock store | Strength | Use |
|-----------|----------|-----|
| Redis SET NX | Fast, weak under partition/clock | Fine for best-effort (cache rebuild, job dedup) |
| etcd/ZooKeeper lease + fencing token | Strong | Critical sections (leader election, migrations) |
| PostgreSQL advisory locks | Strong (single source of truth) | Already have PG — simple correctness |

**Interview line:** *"For critical mutual exclusion I use a consensus-based lock with a fencing token — the resource rejects stale tokens even if leases expired. For best-effort dedup (cache stampede protection), a Redis lock with TTL is fine."*

---

## Leader Election

One node must act as the coordinator (scheduler, partition leader, cache rebalancer) — and it must be exactly one, even through failures.

### Approaches
| Approach | How | Notes |
|----------|-----|-------|
| **Consensus (Raft/etcd)** | Candidates request votes; majority wins; leases heartbeat | The standard for correctness |
| **ZooKeeper ephemeral node** | Create `/leader` ephemeral; owner holds it; on session loss it disappears and another takes over | Classic, strong |
| **DB row + heartbeat** | `UPDATE leader SET heartbeat=now()` with lease expiry | Simple, works for low-churn |
| **Redis SET NX + TTL + renewal** | Fast but weak (see locks) | Best-effort |

### Election requirements
- **Safety:** at most one leader at any time
- **Liveness:** eventually a leader is elected when the cluster is healthy
- **Lease:** leader must renew; if it stops, others may take over after the lease expires

### Raft at a glance
```mermaid
flowchart LR
    T["Terms"] --> E["election"] --> H["leader heartbeats"] --> R["followers reset timers"]
    F["Leader failure"] --> N["new term"] --> E2["election"] --> L["new leader (majority needed)"]
```

---

## Distributed Rate Limiting

Rate limiting that works across a fleet of servers (not just per instance).

### The algorithms
| Algorithm | How | Pros / cons |
|-----------|-----|-------------|
| **Token bucket** | Tokens refill at rate r, capacity b; request spends a token | ✅ smooth bursts allowed up to capacity · memory O(1) |
| **Leaky bucket** | Requests enter a fixed-rate queue; overflow drops | ✅ fixed output rate · ❌ no bursts |
| **Fixed window** | Count per window (e.g., 60s); reset at boundary | ✅ simple · ❌ 2× burst at window edges |
| **Sliding window log** | Store all request timestamps | ✅ precise · ❌ memory heavy |
| **Sliding window counter** | Weighted previous + current window | ✅ precise-ish, cheap — practical default |

### Distributed implementation
```
1. Redis counters with atomic INCR + EXPIRE
2. Per-request: INCR key:user:123 → if count > limit → 429
3. To scale Redis: shard by key; or use local buckets + sync counters periodically
4. Coordinate "am I over limit?" via Lua script (atomic check+increment)
```

**The per-instance shortcut:** local token buckets per instance (each with limit/N) need no coordination and are correct on average — good enough for most APIs; exact global limits need Redis.

---

## Distributed Counters

### The naive approach breaks
```mermaid
sequenceDiagram
    participant W1 as Worker 1
    participant W2 as Worker 2
    participant R as Redis
    W1->>R: GET counter → 5
    W2->>R: GET counter → 5
    W1->>R: SET counter = 6
    W2->>R: SET counter = 6
    Note over R: final = 6 — lost increment!
```

Two workers read 5, both write 6 → final 6, lost increment.

### Correct approaches
| Approach | How |
|----------|-----|
| **Atomic INCR** | `INCR key` in Redis — single atomic op, no read-modify-write |
| **CRDT counter** | Each node keeps its own delta; merge = sum of all deltas — no lost updates, no coordinator |
| **Event-sourced count** | Count derived by consuming increment events (Kafka) |
| **Partitioned counter** | Shard the counter across N keys; total = sum of shards (relieves hot-key contention) |

### Hot-key counter problem
A viral video's view counter is a single hot key → one Redis node melts.
**Fix:** partition the counter into N shard keys (`views:v:123:0..N`), increment a random shard, sum shards on read (async aggregation for dashboards).

---

## Gossip & Membership

How nodes learn who's in the cluster **without a central registry**.

```
Gossip protocol:
1. Each node keeps a membership list (node, heartbeat counter, state)
2. Periodically PICK A FEW random peers and EXCHANGE lists
3. Converge: within O(log N) rounds, every node knows everyone

Node 1 ──▶ Node 3 ──▶ Node 2     (each exchange spreads state)
```

| Property | Value |
|----------|-------|
| Convergence | O(log N) rounds — fast at scale |
| Failure detection | Heartbeat counters; suspect → confirm → remove |
| Decentralized | No single point of failure |
| Used by | Cassandra (gossip), Consul, DynamoDB, Kubernetes (cluster membership) |

**Interview line:** *"Gossip gives decentralized failure detection and membership — each node knows the cluster within O(log N) rounds without a registry. That's how Cassandra detects dead nodes."*

---

## CRDTs

**Conflict-free Replicated Data Types** — data structures where concurrent updates **always merge to the same result**, with no coordinator and no lost updates.

| CRDT | What it merges | Example |
|------|----------------|---------|
| **G-Counter** | Sum of per-node deltas | View counts |
| **PN-Counter** | Sum of increments + decrements | Likes/dislikes |
| **G-Set / OR-Set** | Union of adds; OR-set handles removes | Shopping cart items |
| **LWW-Register** | Highest timestamp wins per field | Profile edits |
| **RGA / Yjs (text)** | Concurrent text edits merge | Google-Docs-style editing |

### Why CRDTs matter in interviews
- They're *the* answer to "how do you sync data offline or across regions without conflicts?"
- Used in: Figma, Google Docs, Redis (CRDTs in Redis Enterprise), Riak, collaborative editors
- Trade-off: payload growth (metadata per operation), limited expressiveness — not every structure has a CRDT

---

## Clock Synchronization

### The problem
Node clocks drift (NTP correction, VM pause, manual changes). "Latest write wins" via timestamps is unreliable across nodes.

### Time models
| Model | Meaning |
|-------|---------|
| **Lamport clocks** | Logical counter; captures causality order, not wall time |
| **Vector clocks / version vectors** | Per-node counters; detects concurrent updates |
| **HLC (Hybrid Logical Clocks)** | Physical + logical component; causal without sync |
| **TrueTime (Spanner)** | Clock interval [earliest, latest]; commit waits for uncertainty → external consistency |

### The interview essentials
- **Never trust wall-clock timestamps for ordering across machines**
- Lamport/vector clocks give *happened-before* ordering without synced clocks
- Spanner solves global ordering with TrueTime + commit-wait — that's why it's special

---

## Exactly-Once Semantics

### The layers
| Layer | Mechanism |
|-------|-----------|
| Exactly-once **within one engine** | Kafka idempotent producer + transactions; Flink checkpointing |
| Effectively-once **end-to-end** | At-least-once delivery + idempotent consumers (dedup) |
| True cross-system exactly-once | **Impossible in general** — distributed commit, partial failures, retries |

### The recipe for "exactly-once enough"
```mermaid
flowchart LR
    P["Producer: idempotent<br/>(same key+sequence deduped by broker)"] --> D["Delivery: at-least-once<br/>(acks=all, retries)"]
    D --> C["Consumer: dedup table keyed<br/>by message ID (unique constraint)"]
    C --> S["Side effects keyed by the same ID<br/>(idempotent writes, state machine)"]
```
Result: the system behaves exactly-once from the caller's perspective.

---

## Designing a Distributed ID Generator (worked example)

**Requirements:** unique, 64-bit, sortable, 4M IDs/sec, no SPOF.

```
1. CLARIFY: scale (~4M/s), sortability (time-ordered for DB indexes),
            no central coordinator, 64-bit int.

2. DESIGN — Snowflake:
   ┌──────────┬──────────────┬────────────┬──────────────┐
   │ sign (1) │ timestamp ms │ worker id  │ sequence     │
   │    0     │     41 bits  │  10 bits   │   12 bits    │
   └──────────┴──────────────┴────────────┴──────────────┘
   - Worker ID from a registry (ZooKeeper/etcd) or config
   - Sequence resets per ms; spin if 4096 IDs used in 1 ms

3. TRADE-OFFS:
   - Needs NTP-synced clocks (drift → duplicate timestamps; mitigated by worker ID)
   - Alternative: UUIDv7 (no worker registry needed, slightly larger)
   - Backfill/migration of old DBs — must keep existing ID space intact

4. DEEP DIVE:
   - Clock goes backward? → hold until caught up, or embed logical guard
   - Worker ID exhaustion? → register via etcd with TTL
   - High-volume spikes? → increase sequence bits or batch allocation
```

---

## Designing a Distributed Cache (worked example)

**Requirements:** 10 TB cache, 100k+ ops/s, node failures must not lose everything, add nodes without mass eviction.

```
1. CLARIFY: data set size, ops/s, staleness tolerance, HA needs.

2. DESIGN:
   - Consistent hashing ring: keys → nodes; adding/removing remaps 1/N
   - Virtual nodes (×100–200) for even distribution
   - Each node = primary for its arc + replicas of another node's arc (HA)
   - Data set 10 TB / (node capacity × replication) → node count

3. STRATEGY: cache-aside with TTLs; LRU/LFU eviction; read replicas
   for hot keys; local instance caches for the hottest keys.

4. DEEP DIVE:
   - Hot key → replicate the key across nodes, read randomly
   - Node loss → replica serves, ring repairs via consistent hashing
   - Rebalance → only 1/N of keys move, no stampede (slow drain + fill)
```

---

## Designing a Distributed Queue (worked example)

**Requirements:** high-throughput event stream, per-key ordering, replay, 99.99% availability.

```
1. CLARIFY: msg/s, ordering need, replay need, delivery guarantees.

2. DESIGN — Kafka-style:
   - Topics split into partitions (parallelism)
   - Per-partition order (route by key)
   - Partition replication: leader + ISR followers; acks=all for no loss
   - Consumer groups: one consumer per partition; offsets stored per group
   - Retention (7d) enables replay; DLQ for poison messages

3. TRADE-OFFS:
   - Global ordering? Only with 1 partition → no parallelism (don't)
   - Exactly-once? Effectively-once via idempotent consumers
   - Partition count fixed at creation → plan headroom or use keyed routing
   - Rebalancing on consumer join/leave → brief pause + rebalance storm control

4. DEEP DIVE:
   - Consumer lags → auto-scale group members (partition-bound)
   - Leader failure → Raft-based re-election (KRaft); ISR ensures no data loss
   - Hot partition → skew from one hot key → split keys / secondary partition
```

---

## Interview Questions

### Q1. What makes distributed systems hard?
Partial failure (you can't tell slow from dead), no global ordering or clock, consistency vs availability trade-offs (CAP), coordination without a central brain, and exactly-once semantics under retries. The unifying theme: you must design for uncertainty — timeouts, retries, idempotency, and quorums replace the guarantees a single machine gives you.

### Q2. How do you generate unique IDs at scale?
Snowflake-style (timestamp + worker ID + sequence) or UUIDv7 — both are unique without a coordinator and time-sortable. Snowflake is 64-bit and fast; it needs worker-ID allocation and clock discipline. UUIDv7 is simpler (no registry) but 128 bits. Avoid sequential DB IDs (bottleneck, leaks data) and random UUIDs on hot tables (index fragmentation).

### Q3. Are Redis distributed locks safe?
Only for best-effort scenarios. The failure modes: lease expiry while the holder is still working (GC pause), and clock skew. Two workers can both believe they hold the lock. For correctness-critical mutual exclusion, use a consensus-based lock (etcd/ZooKeeper) plus fencing tokens so the resource rejects stale holders.

### Q4. Explain leader election.
A cluster picks exactly one node to coordinate (scheduler, partition leader). Raft: nodes vote per term; a candidate with a majority becomes leader; leaders heartbeat to renew their lease; a failed leader triggers a new election. Safety = at most one leader; liveness = healthy cluster eventually elects. Practically: etcd/ZooKeeper give this out of the box.

### Q5. How do you rate-limit across many servers?
Use Redis with atomic INCR/EXPIRE for exact global limits, or per-instance token buckets sized as limit/N for a cheaper approximate approach. Sliding-window counter in Redis is the practical default; fixed windows allow 2× bursts at edges. Shard the Redis counter keys if a single key becomes hot.

### Q6. What are CRDTs and when would you use them?
Conflict-free replicated data types merge concurrent updates to the same value with no coordinator and no lost updates — counters, sets, registers, text. Use for offline-first apps, multi-region writes, collaborative editing. Trade-offs: metadata growth and limited structure support; sometimes last-write-wins is good enough and simpler.

### Q7. Why can't you just use timestamps for ordering?
Node clocks drift and can jump (NTP, VM pause, manual change) — wall-clock timestamps don't establish *happened-before* across machines. Logical clocks (Lamport/vector) capture causality without synced time; Spanner's TrueTime bounds uncertainty with commit-wait. Rule: never rely on client or server wall-clock timestamps for cross-node ordering.

### Q8. What's the difference between a distributed system and a parallel system?
Distributed: independent computers over a network, communicating by message passing, failing independently — the focus is coordination under uncertainty. Parallel: one computer with many cores/GPUs sharing memory — the focus is computation throughput. Distributed is about *coordination*, parallel is about *computation*.

---

## Quick Reference Card

```
DISTRIBUTED SYSTEMS CHEAT SHEET
────────────────────────────────────────────────────────────
HARD PARTS: partial failure · no global clock · CAP
            · coordination · exactly-once · observation
IDS:        Snowflake (64-bit, sortable) or UUIDv7
            — never random UUIDs on hot tables
LOCKS:      Redis for best-effort · etcd+fencing token for critical
ELECTION:   Raft — majority votes, heartbeats, leases
RATE LIMIT: Redis sliding-window counter · local buckets for approx
COUNTERS:   atomic INCR · CRDT · shard hot counters
MEMBERSHIP: gossip — O(log N) convergence, no registry
CLOCKS:     Lamport/vector for causality · never wall-clock
EXACTLY-ONCE: effectively-once = at-least-once + idempotent consumers
BUILD:      ID gen (Snowflake) · cache (consistent hashing)
            · queue (partitioned log + consumer groups)
────────────────────────────────────────────────────────────
```
