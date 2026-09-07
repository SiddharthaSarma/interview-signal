# CAP Theorem & Consistency — Interview Guide

## Table of Contents
1. [What is the CAP Theorem?](#what-is-the-cap-theorem)
2. [The CAP Triangle](#the-cap-triangle)
3. [The "Pick 2" Fallacy](#the-pick-2-fallacy)
4. [PACELC](#pacelc)
5. [Consistency Models](#consistency-models)
6. [Strong Consistency](#strong-consistency)
7. [Eventual Consistency](#eventual-consistency)
8. [Causal Consistency](#causal-consistency)
9. [Read-Your-Writes](#read-your-writes)
10. [Quorum & Replication](#quorum--replication)
11. [Consensus Algorithms (Raft, Paxos)](#consensus-algorithms-raft-paxos)
12. [Conflict Resolution](#conflict-resolution)
13. [Choosing a Consistency Model](#choosing-a-consistency-model)
14. [Interview Questions](#interview-questions)
15. [Quick Reference Card](#quick-reference-card)

---

## What is the CAP Theorem?

**CAP theorem** (Eric Brewer, 2000) states that in a distributed data store, during a **network partition**, you can guarantee only **two of three**:

| Property | Meaning |
|----------|---------|
| **C — Consistency** | Every read returns the *latest* write (linearizability) |
| **A — Availability** | Every request gets a non-error response (even if stale) |
| **P — Partition tolerance** | The system keeps operating even if nodes lose contact with each other |

### The key insight
Partitions (node or network failures) **will happen** — you cannot design them away in a distributed system. So P is not optional; the real choice is **C vs A during a partition**:

```
Network split between Node 1 and Node 2:

CP choice:  "I can't be sure Node 2 has the latest write,
            so I return an error until the partition heals."
            → consistency preserved, availability lost

AP choice:  "I'll answer with what I have (possibly stale),
            and reconcile later."
            → availability preserved, consistency weakened
```

---

## The CAP Triangle

```mermaid
flowchart TD
    C["CONSISTENCY"]
    A["AVAILABILITY"]
    P["PARTITION TOLERANCE<br/>(P is required in distributed systems)"]
    CP["CP"]
    AP["AP"]
    C --- A
    A --- P
    P --- C
    CP --- C
    AP --- A
```

**How to read it:** in practice every distributed system is either **CP** or **AP** when a partition occurs. In a *single* node (no partition possible) you can have CA — but that's just "one machine," not a distributed system.

| System | Category | What it sacrifices |
|--------|----------|--------------------|
| **ZooKeeper / etcd** | CP | Rejects writes if quorum is lost (no availability) |
| **HBase** | CP | Unreachable regions return errors |
| **MongoDB** (default) | CP | Primary-only writes; failover can reject writes |
| **Cassandra** | AP (tunable) | May serve stale data; resolves conflicts (LWW) |
| **DynamoDB** | AP (default, tunable) | Strong reads available but at higher cost |
| **CouchDB / Riak** | AP | Always serves; last-write-wins |
| **Redis (cluster)** | CP-ish for writes | Failover can lose un-replicated writes (async) |

---

## The "Pick 2" Fallacy

**The common mistake:** *"CAP says pick any two, so I'll pick consistency and availability and skip partition tolerance."*

**Why it's wrong:**
1. Partitions are **not optional** — networks fail, nodes crash, GC pauses, misconfigurations happen. You cannot opt out of P.
2. CAP only governs **during a partition**. When the network is healthy, a good system provides **both** C and A.
3. The choice is really: **what happens when the partition happens?** Do you refuse requests (CP) or serve possibly-stale data (AP)?

**Interview answer:** *"CAP doesn't let you pick two of three freely — partitions are inevitable, so you pick how the system behaves when one occurs: CP (reject to stay correct) or AP (serve stale, reconcile later). When the network is healthy, you get both anyway."*

---

## PACELC

**PACELC** extends CAP: **if** Partition, choose **A** or **C**; **Else** (when the network is healthy), choose **L**atency or **C**onsistency.

```
PACELC = if (P) → (A vs C)
         else  → (L vs C)
```

| System | During partition | In normal operation |
|--------|------------------|---------------------|
| DynamoDB (default) | A | L (eventual consistency = low latency) |
| DynamoDB (strong reads) | A | C (strong reads cost latency) |
| Cassandra (quorum) | C | C (quorum reads/writes) |
| Cassandra (ONE) | A | L |
| PostgreSQL with sync replica | C | C (sync replication adds write latency) |
| MongoDB | C | C (primary + majority write concern) |

**Why PACELC matters:** most of the time the network is healthy — so the *else* branch describes the system's everyday behavior, which is what users actually experience. CAP describes only the disaster mode.

---

## Consistency Models

Ordered from strongest to weakest:

| Model | Guarantee | Example |
|-------|-----------|---------|
| **Strong / Linearizable** | Read returns the most recent committed write — instant, global order | ZooKeeper, etcd, Spanner, single-node SQL |
| **Sequential** | Operations happen in some consistent order across all nodes (order agreed, but not necessarily wall-clock) | Some replicated stores |
| **Causal** | Causally-related operations seen in order by everyone | Cassandra (causal), COPS, chat apps |
| **Read-your-writes** | A client sees its own writes | Session stores, "my profile" reads |
| **Monotonic reads** | Once you see a value, you never see an older one | Feed caches |
| **Eventual** | If writes stop, replicas converge; reads may be stale meanwhile | DNS, DynamoDB default, social feeds |

**Interview framing:** *"I start from the weakest model the requirements allow and go stronger only where needed — because stronger = more coordination = more latency and less availability."*

---

## Strong Consistency

### What it gives you
- Linearizable reads: a read returns the result of the **latest completed write**
- No surprises: once a write is acked, every subsequent read (from anywhere) sees it

### How it's achieved
1. **Single leader** — all reads/writes to one primary (Postgres, MySQL, Redis primary)
2. **Quorum reads/writes** — R + W > N (see below)
3. **Consensus (Raft/Paxos)** — ZooKeeper, etcd, Spanner, CockroachDB
4. **Spanner-style TrueTime** — external consistency with synchronized clocks

### Costs
- **Write latency**: must coordinate/synchronize before acking
- **Availability under partition**: CP systems reject requests rather than risk serving stale data
- **Single-leader bottleneck**: all writes serialize through one node

### When you need it
Money movement, inventory, seat booking, auth/password changes, unique constraints (usernames), state machines (order status).

---

## Eventual Consistency

### What it gives you
- Reads may return **stale** values for a while
- If writes stop, all replicas **eventually converge** to the same value
- Typically converges in milliseconds to seconds (DNS: minutes)

### Why it's attractive
- **Availability** — any replica can serve reads
- **Low latency** — no coordination on reads/writes
- **Write throughput** — no quorum/consensus bottleneck

### The price
| Problem | Example |
|---------|---------|
| Stale reads | Feed shows an old like count |
| Lost updates | Two clients edit the same doc; one write overwrites the other |
| Anomalous order | A comment appears before the post it replies to |
| Read-your-writes violation | User updates profile, refresh shows old photo |

### When it's fine
Likes/views counts, news feeds, search indexes, DNS, analytics, notifications, recommendation scores — anywhere small staleness is invisible.

---

## Causal Consistency

Middle ground that matches how humans think:

> If operation **A happens-before** operation **B**, every node observes A before B.

```
User posts → then comments (cause → effect)
All replicas see the post BEFORE the comment.
Unrelated operations (two different users) may be seen in any order.
```

**Use cases:** chat messages (reply after parent), comments threads, social feeds, collaborative editing (CRDTs).

**Implementation:** track dependencies (version vectors, happened-before clocks) and refuse/order deliveries that would violate causality.

---

## Read-Your-Writes

Weak but extremely practical guarantee:

> A client that performed a write must see that write on subsequent reads.

**The classic failure:** user updates their profile → request routed to a lagging replica → old profile displayed.

**Fixes:**
1. **Session stickiness to primary** — route "my own data" reads to the primary
2. **Read-your-writes cookie** — client stores a timestamp/version; replicas that are behind get skipped
3. **Primary-first read with fallback** — try primary; on failure read replica
4. **Versioned responses** — client passes last-seen version; server serves only if replica ≥ that version

---

## Quorum & Replication

### The quorum math
With **N** replicas, write to **W** and read from **R**:

| Condition | Guarantee |
|-----------|-----------|
| R + W > N | Overlapping sets → reads see the latest write (strong-ish) |
| W > N/2 | Writes can't conflict (a majority owns the latest) |
| R = 1, W = N | Strong reads, slow writes (write-all) |
| R = N, W = 1 | Durable writes, fast writes, stale reads possible |

```
N=3, W=2, R=2:
Write hits replicas A,B (ack) — C may lag.
Read contacts B,C — B has the write → fresh.   (R+W=4 > N=3 ✅)
Read contacts A,C — C stale, A has write → fresh via A. ✅
```

### Replication modes
| Mode | Read staleness | Write latency | Data loss risk |
|------|----------------|---------------|----------------|
| Async (single leader) | Yes | Low | Yes (leader crash before replication) |
| Sync (single leader) | No (reads from leader) | High | No |
| Quorum (R+W>N) | Tunable | Medium | No (if W majority durable) |

### Hinted handoff & repair (Dynamo-style)
When a node is down, another node temporarily holds its writes ("hints"); on recovery, hints are replayed, and read-repair fixes stale replicas lazily. This is how AP systems converge without blocking.

---

## Consensus Algorithms (Raft, Paxos)

### The problem
Multiple nodes must agree on a **single, totally ordered** value (who's the leader, what's the commit) even when some nodes fail or are slow.

### Raft (the approachable one)
- **Leader election** — one leader per term; candidates ask for votes
- **Log replication** — leader appends to its log, followers ack, commit when a majority has it
- **Safety** — at most one leader per term; a committed entry is never lost

```mermaid
sequenceDiagram
    participant L as Leader
    participant F1 as Follower 1
    participant F2 as Follower 2
    participant F3 as Follower 3
    participant F4 as Follower 4
    L->>F1: append entry
    L->>F2: append entry
    L->>F3: append entry
    F1-->>L: ack
    F2-->>L: ack
    F3-->>L: ack
    Note over L: 3 acks (majority) → commit → apply to state machine
    Note over L,F4: 2 nodes can fail and the cluster still works
```

### Where consensus is used
- **ZooKeeper / etcd** — coordination (leader election, locks, config)
- **Kubernetes** — etcd backs all cluster state
- **Kafka** — partition leader election via KRaft (Raft-based)
- **Spanner / CockroachDB / TiDB** — SQL at scale (Paxos / Raft per shard)
- **Distributed locks** — Redlock, leader election in job schedulers

### Why not use consensus for everything
Every operation needs a **majority round trip** → latency. That's why most systems use single-leader replication (fast, one round trip) and reserve consensus for *control plane* decisions (leader election, membership) rather than *every data write*.

---

## Conflict Resolution

When multiple nodes accept writes concurrently (AP systems), conflicts must be resolved:

| Strategy | How | Example |
|----------|-----|---------|
| **Last-Write-Wins (LWW)** | Highest timestamp wins | DynamoDB, Cassandra defaults |
| **CRDTs** | Commutative data structures — merging always converges | Counters, sets, text editing (Automerge, Yjs) |
| **Merge/merge-on-read** | Store both versions, present both, resolve on read | CouchDB revisions |
| **App-level resolution** | Detect conflict → surface to user ("two versions") | Google Docs, git |
| **Single-writer per key** | Partition key → one node owns writes → no conflicts | Kafka keyed partitions, sharded SQL |

**The LWW trap:** two clients increment a counter concurrently → LWW loses one increment. Use **CRDT counters** (increment both, sum on merge) or **single-writer per key** instead.

---

## Choosing a Consistency Model

### Decision guide
| Requirement | Model | Typical store |
|-------------|-------|---------------|
| Money, inventory, booking | Strong (linearizable) | SQL primary, quorum NoSQL |
| Unique usernames/emails | Strong | SQL unique index |
| Chat ordering, comments | Causal | Causal stores, keyed Kafka |
| Profile edits | Read-your-writes | Session-pinned reads |
| Likes, views, feeds | Eventual | DynamoDB, Redis, Cassandra |
| Search index | Eventual (refresh ~1s) | Elasticsearch |
| Cross-DC data | Region-local strong + async replication | Spanner or region-primary |

### Interview pattern for every design
1. State the requirement's consistency need per data type
2. Pick the weakest sufficient model
3. Name the store that provides it
4. Say what you gave up (latency/availability) and why it's acceptable

---

## Interview Questions

### Q1. Explain the CAP theorem with an example.
In a distributed system, if the network partitions, you choose between consistency (every read is the latest write) and availability (every request is answered). Partition tolerance is mandatory — partitions happen. Example: if DB nodes A and B lose contact, a CP system (e.g., ZooKeeper) rejects writes it can't confirm with a quorum; an AP system (e.g., Cassandra) answers from the node it can reach, possibly stale, and reconciles later. When the network is healthy, you get both C and A.

### Q2. Is "pick any two" accurate? 
No. You can't drop partition tolerance — network failures are a fact of distributed systems. The real question is behavior *during* a partition: refuse requests to stay correct (CP) or serve possibly-stale data (AP). Outside partitions, both C and A are achievable.

### Q3. What is PACELC?
It extends CAP with the normal case: if a partition occurs → choose Availability or Consistency; else (healthy network) → choose Latency or Consistency. Most systems live in the "else" branch: e.g., DynamoDB defaults to eventual consistency for low latency, while a Postgres primary with synchronous replicas favors consistency over write latency.

### Q4. When is eventual consistency acceptable?
When the cost of stale data is low and the cost of coordination is high: likes, views, feeds, search indexes, recommendations, DNS. Always verify the specific failure: "user liked a post, count updates within seconds" is fine; "user transferred money, balance reads wrong" is not.

### Q5. How do you get strong consistency in a distributed store?
Single-leader (all reads/writes to the primary), quorum reads/writes (R+W > N), or consensus (Raft/Paxos) for the most demanding cases (ZooKeeper, Spanner, CockroachDB). Each costs write latency or availability under partition.

### Q6. What's the difference between Raft and Paxos?
Both solve consensus: agreeing on one value despite failures. Paxos is the original, mathematically elegant but notoriously hard to implement correctly. Raft is a design for teachability and implementation safety — leader election, log replication, and safety broken into understandable pieces. Practically: modern systems (etcd, CockroachDB, Kafka KRaft) choose Raft.

### Q7. How do you resolve conflicts in an AP system?
Choose a strategy by data semantics: last-write-wins is simple but loses increments (use CRDT counters instead); CRDTs converge mathematically for counters/sets/text; merge-on-read works for documents; or avoid conflicts entirely with single-writer-per-key partitioning. For user-edited documents, surface the conflict (like git/Google Docs).

### Q8. Your system needs strong consistency but also low write latency. What do you do?
Separate the data by need: the hot critical path (orders, balances) gets a single-leader/quorum store with strong semantics; everything latency-sensitive and staleness-tolerant (views, profiles of others) goes to an eventually consistent cache. Also consider region-local strong consistency with async cross-region replication, or a system like Spanner if you need both globally.

---

## Quick Reference Card

```
CAP & CONSISTENCY CHEAT SHEET
────────────────────────────────────────────────────────────
CAP:      partitions inevitable → choose CP (reject) or AP (stale)
PACELC:   else-branch decides daily behavior: L vs C
MODELS:   strong/linearizable ≥ sequential ≥ causal ≥
          read-your-writes ≥ monotonic ≥ eventual
STRONG:   single leader · quorum R+W>N · Raft/Paxos
EVENTUAL: any replica serves · converges later · LWW/CRDTs
QUORUM:   N replicas, W writes, R reads → R+W>N = fresh reads
CONSENSUS: Raft (etcd, ZooKeeper, Kafka) — control plane, not every write
RULES:    weakest sufficient model · money = strong, likes = eventual
────────────────────────────────────────────────────────────
```
