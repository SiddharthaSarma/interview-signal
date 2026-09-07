# High-Level Design (HLD) — Complete Interview Guide

## Table of Contents
1. [What is HLD?](#what-is-hld)
2. [HLD vs LLD](#hld-vs-lld)
3. [System Design Interview Process](#system-design-interview-process)
4. [Core Building Blocks](#core-building-blocks)
5. [Design Goals & Non-Functional Requirements](#design-goals--non-functional-requirements)
6. [Scalability](#scalability)
7. [Availability](#availability)
8. [Reliability vs Fault Tolerance](#reliability-vs-fault-tolerance)
9. [Consistency](#consistency)
10. [Performance & Latency](#performance--latency)
11. [Estimating Capacity](#estimating-capacity)
12. [Key Terms Cheat Sheet](#key-terms-cheat-sheet)
13. [Common Interview Questions](#common-interview-questions)

---

## What is HLD?

**High-Level Design (HLD)** is the architecture-level blueprint of a system. It answers **WHAT** and **WHERE**:

- **WHAT** components exist (servers, databases, caches, queues, CDNs)
- **WHERE** they sit and how they connect (client → LB → app servers → DB)
- **HOW** data flows through the system
- **Non-functional** concerns: scale, latency, availability, cost

It deliberately does **not** specify class names, function signatures, or database schemas — that is **LLD**.

```mermaid
flowchart TD
    Client["Client"] --> LB["Load Balancer"]
    LB --> App["App Servers"]
    App --> Cache["Cache"]
    App --> DB["Database"]
    DB --> MQ["Message Queue"]
    MQ --> Workers["Workers"]
    DB --> OSS["Object Storage / CDN"]
```

### What an HLD Answer Must Include
| Component | Why it matters | Example decision |
|-----------|---------------|------------------|
| Requirements clarification | Frame the problem before solving | "Is this read-heavy or write-heavy?" |
| Capacity estimation | Know the scale you're designing for | "2M DAU, 1:10 write:read ratio" |
| High-level diagram | Show the shape of the system | Client → LB → services → DB |
| Data model | What's stored and where | SQL vs NoSQL per entity |
| Scaling strategy | How it grows | Horizontal scaling, sharding, caching |
| Trade-offs | Show judgment, not just answers | "Cache for reads, queue for writes" |

---

## HLD vs LLD

| Aspect | HLD (High-Level Design) | LLD (Low-Level Design) |
|--------|------------------------|------------------------|
| **Scope** | Whole system / architecture | Individual modules / components |
| **Question answered** | "What components and how do they connect?" | "How is each component implemented?" |
| **Audience** | Architects, engineering managers | Developers implementing the code |
| **Deliverables** | Architecture diagrams, data flow, tech choices | Class diagrams, method signatures, schemas |
| **Example decisions** | "Use Kafka for async processing" | "Define the `OrderService` interface" |
| **Interview type** | System Design round | LLD / OOP Design round |
| **Time horizon** | Years — the system's skeleton | Weeks — the sprint's implementation |

**Key insight:** In interviews, HLD comes first. You cannot design the `UserRepository` class before deciding whether the data lives in PostgreSQL, DynamoDB, or both.

---

## System Design Interview Process

A repeatable 4-step framework:

```mermaid
flowchart LR
    A["1. CLARIFY<br/>requirements"] --> B["2. ESTIMATE<br/>capacity"]
    B --> C["3. DESIGN<br/>components"]
    C --> D["4. DEEP DIVE<br/>trade-offs"]
```

### Step 1 — Clarify Requirements (~5 min)
Ask questions to scope the problem. Never jump to architecture.

| Question | Why it matters |
|----------|---------------|
| "How many users? DAU/MAU?" | Determines scale of everything downstream |
| "Read-heavy or write-heavy?" | Dictates caching, queues, DB choice |
| "Global or single region?" | Forces CDN, multi-region replication decisions |
| "What are the latency targets?" | e.g., "Feed must load in < 200ms" |
| "What are the consistency needs?" | Financial data ≠ social feed |
| "Must it be real-time or near-real-time?" | Streaming vs batch vs request/response |

### Step 2 — Estimate Capacity (~5 min)
- Back-of-envelope math (see [Estimating Capacity](#estimating-capacity))
- Never skip: interviewers test whether you design for the right scale

### Step 3 — Design the High-Level Architecture (~25 min)
1. Draw the skeleton: **Client → Load Balancer → App Servers → Database**
2. Add **caching** where reads dominate
3. Add **message queues** where writes are heavy or work is async
4. Add **CDN** for static content
5. Annotate each component with *why* it exists

### Step 4 — Deep Dive & Trade-offs (~10 min)
The interviewer picks one area to stress:
- "What happens when the DB goes down?" → failover, replicas
- "How do you keep the cache consistent?" → cache-aside, TTL, invalidation
- "How do you shard user data?" → hash-based sharding, consistent hashing

**Golden rule:** State your trade-off explicitly. *"I'll use a cache here — it adds staleness risk, but the read-to-write ratio is 20:1, so the throughput win outweighs it."*

---

## Core Building Blocks

Every HLD is assembled from a small set of reusable components:

| Building Block | Solves | Example |
|---------------|--------|---------|
| **Load Balancer** | Distributes traffic across servers | Nginx, AWS ALB |
| **Web/App Server** | Runs business logic | Node.js, Spring Boot |
| **Database** | Persistent storage | PostgreSQL, MySQL, DynamoDB |
| **Cache** | Fast reads, reduced DB load | Redis, Memcached |
| **Message Queue** | Async decoupling, buffering | Kafka, RabbitMQ, SQS |
| **CDN** | Serve static content from edge | CloudFront, Cloudflare |
| **Object Storage** | Blobs, images, videos | S3, GCS |
| **Search Engine** | Full-text search | Elasticsearch |
| **Stream Processing** | Real-time analytics | Flink, Spark Streaming |
| **Service Registry** | Service discovery | Consul, Eureka |
| **API Gateway** | Entry point, auth, rate limiting | Kong, AWS API Gateway |

```mermaid
flowchart TD
    GW["API Gateway<br/>auth · rate-limit · routing · logging"]
    GW --> SA["Service A<br/>(users)"]
    GW --> SB["Service B<br/>(orders)"]
    GW --> SC["Service C<br/>(search)"]
    SA --> Redis["Redis"]
    SB --> PG["Postgres"]
    SC --> ES["Elasticsearch"]
```

---

## Design Goals & Non-Functional Requirements

A good design optimizes for a few explicit goals. The four classic pillars:

### 1. Scalability — handle more load
### 2. Availability — stay up despite failures
### 3. Reliability — keep working correctly
### 4. Performance — respond quickly

Common constraints you must reconcile (there is always a trade-off):

| Goal | Typical metric | Common trade-off |
|------|---------------|------------------|
| Availability | 99.9% uptime (8.76 hrs/year downtime) | Cost of redundant infrastructure |
| Consistency | Strong vs eventual | Availability & latency (CAP) |
| Latency | p95 < 200ms | Caching (staleness), more hardware |
| Throughput | QPS / RPS | Parallelism, partitioning |
| Durability | Zero data loss | Replication cost, write latency |
| Cost | $/request | Everything above |

**Interview pattern:** When asked "what are the requirements?", classify them:

```
Functional requirements     → WHAT the system does (features)
Non-functional requirements → HOW well (latency, availability, security, cost)
```

---

## Scalability

### Vertical Scaling (Scale Up)
- Add more CPU/RAM to one machine
- ✅ Simple, no code changes
- ❌ Hard upper limit, single point of failure, expensive

### Horizontal Scaling (Scale Out)
- Add more machines behind a load balancer
- ✅ No practical limit, fault tolerant
- ❌ Requires stateless services or shared state (DB/session store)

```mermaid
flowchart LR
    subgraph Vertical["Vertical: Scale Up"]
        BIG["BIG server<br/>(more CPU/RAM)"]
    end
    subgraph Horizontal["Horizontal: Scale Out"]
        LB["Load Balancer"]
        S1["server1"] --> LB
        S2["server2"] --> LB
        SN["serverN"] --> LB
    end
```

### The Three Classic Bottlenecks
| Bottleneck | Symptoms | Fix |
|-----------|----------|-----|
| **CPU-bound** | High CPU, slow requests | More cores, optimize code, async I/O |
| **Memory-bound** | OOM, swapping | Increase RAM, cache eviction, shard data |
| **I/O-bound** | DB connections maxed, disk waits | Caching, connection pooling, read replicas |

### Sharding (Horizontal Partitioning)
Split data across databases by key:

```mermaid
flowchart LR
    U["Users table<br/>sharded by user_id % 4"]
    U --> S0["Shard 0<br/>ids %4==0<br/>user 0,4,8…"]
    U --> S1["Shard 1<br/>ids %4==1<br/>user 1,5,9…"]
    U --> S2["Shard 2<br/>ids %4==2<br/>user 2,6…"]
    U --> S3["Shard 3<br/>ids %4==3<br/>user 3,7…"]
```

**Problems sharding introduces:** joins across shards, global unique IDs, hot shards, rebalancing when adding shards (→ consistent hashing).

---

## Availability

### What It Means
The percentage of time a system is operational and serving requests.

| Uptime % | Downtime / year | Example |
|----------|----------------|---------|
| 99% | 3.65 days | Dev environments |
| 99.9% | 8.76 hours | Startups, most SaaS |
| 99.99% | 52.6 minutes | Enterprise SaaS |
| 99.999% | 5.26 minutes | Banking, telecom |

### Achieving Availability
1. **Redundancy** — no single point of failure (SPOF): multiple servers, multiple AZs
2. **Failover** — active/passive or active/active
3. **Health checks** — LB stops routing to dead instances
4. **Graceful degradation** — serve cached/stale data when a dependency is down

```mermaid
flowchart TD
    P["Primary"] -- "sync (heartbeat)" --> S["Standby"]
    Traffic["Traffic"] --> P
    P -- "failure" --> X["Primary down"]
    S -- "promoted" --> S2["Standby serving now"]
    Traffic -. "traffic diverted" .-> S2
```

### SPOF Checklist
- [ ] Single web server? → Add LB + fleet
- [ ] Single database? → Primary + replica(s)
- [ ] Single region? → Multi-AZ, consider multi-region
- [ ] Single cache node? → Redis cluster / replica
- [ ] Single queue? → Replicated log (Kafka)

---

## Reliability vs Fault Tolerance

| Term | Definition | Example |
|------|-----------|---------|
| **Reliability** | The probability the system works *correctly* for a period of time | 99.9% of orders are processed correctly |
| **Fault tolerance** | The ability to *keep working* when components fail | One DB replica dies → traffic reroutes to the other |
| **Resilience** | The ability to *recover* from failures quickly | Auto-scaling group replaces the dead instance |

**Mental model:**
- Reliability = *correctness over time*
- Fault tolerance = *survive component failures*
- Redundancy = *how you buy fault tolerance* (duplicate every critical component)

---

## Consistency

### Consistency Models
| Model | Meaning | Used for |
|-------|---------|----------|
| **Strong** | Every read returns the latest write | Banking, inventory, auth |
| **Eventual** | Reads may be stale, but converge over time | Social feeds, likes, views |
| **Causal** | Causally-related events seen in order | Chat messages, comments |

### When Each Fits
```
Strong consistency:            Eventual consistency:
- Money transfers              - Post likes / view counts
- Inventory deduction          - News feed ordering
- Password changes             - Search index updates
```

**Key point:** If a single database with replicas, reads from the **primary** give strong consistency; reads from **replicas** are eventually consistent.

---

## Performance & Latency

### Latency Numbers Every Engineer Should Know
| Operation | Approx time |
|-----------|------------|
| L1 cache reference | 0.5 ns |
| Main memory reference | 100 ns |
| SSD random read | 150 µs |
| Network round trip (same DC) | 0.5 ms |
| Network round trip (cross-DC) | 50–100 ms |
| Disk seek | 10 ms |
| Send 1 KB over network | 1 µs (same DC) / 0.1 ms (cross-DC) |

### Percentiles Matter
- **p50 (median)** — typical experience
- **p95** — slow but tolerable
- **p99** — the worst customers suffer here
- **p99.9** — the "long tail"; often caused by GC pauses, cold caches, noisy neighbors

```mermaid
xychart-beta
    title "Latency distribution (requests get rarer as latency grows)"
    x-axis ["p50", "p95", "p99", "p99.9"]
    y-axis "Relative frequency" 0 --> 100
    bar [90, 45, 12, 3]
```

### How to Reduce Latency
1. Cache hot data (in-memory)
2. CDN for static/geo-static content
3. Keep services in the same region as users
4. Async everything that doesn't need to block the response
5. Precompute (batch jobs, materialized views)

---

## Estimating Capacity

The interviewer wants to see **order-of-magnitude math**, not precision. Use powers of 10.

### Useful Numbers
| Item | Value |
|------|-------|
| Day | 86,400 seconds (~100k) |
| Month | 2.5M seconds |
| Year | ~31.5M seconds (~30M) |
| 1 million | 10^6 |
| 1 billion | 10^9 |

### Worked Example — Twitter-like Feed
**Given:** 100M DAU, each user reads feed 5×/day, tweets 2×/day. Tweet ~280 bytes, feed item ~1 KB.

```
Requests per day:
  reads  = 100M users × 5 reads/day   = 500M reads/day
  writes = 100M users × 2 writes/day  = 200M writes/day

Per second (QPS):
  read QPS  = 500M / 86,400s ≈ 5,800  → say ~6k QPS
  write QPS = 200M / 86,400s ≈ 2,300  → say ~2.5k QPS

Peak = 2–3× average → ~18k read QPS at peak

Storage:
  tweets/day = 200M × 280 B ≈ 56 GB/day
  tweets/year ≈ 20 TB/year
  (if we keep media in object storage, this is just the text)
```

### Bandwidth
```
Write bandwidth = 200M tweets × 280 B / 86,400s ≈ 650 KB/s  (text only)
Read bandwidth  = 500M reads × 1 KB / 86,400s ≈ 5.8 MB/s
With media (1 MB avg per tweet): multiply by ~1000×
```

### Storage Growth
```
Daily:    200M × 280 B = 56 GB
Monthly:  ~1.7 TB
Yearly:   ~20 TB
5 years:  ~100 TB  → fits in a handful of sharded Postgres/MySQL nodes,
                     or S3-style object storage for media
```

### Tips
- Round aggressively: 86,400 → 100k, 31.5M → 30M
- Show units clearly; interviewers care about the *reasoning*
- Compute QPS first, then storage, then bandwidth
- Sanity-check: a single well-tuned Postgres handles ~5k–10k QPS; if you exceed it, you need replicas or sharding

---

## Key Terms Cheat Sheet

| Term | One-liner |
|------|-----------|
| **DAU / MAU** | Daily / monthly active users |
| **QPS / RPS** | Queries / requests per second |
| **p95 / p99** | Latency percentiles |
| **SPOF** | Single point of failure |
| **SLA / SLO** | Service Level Agreement / Objective (uptime promise vs target) |
| **Scaling up** | Add resources to one machine |
| **Scaling out** | Add more machines |
| **Sharding** | Splitting data across DBs by key |
| **Partitioning** | Dividing data (by range, hash, or list) |
| **Replication** | Copying data to multiple nodes |
| **Consistent hashing** | Hashing that minimizes remapping when nodes change |
| **Idempotency** | Repeating an operation gives the same result (safe retries) |
| **Backpressure** | Slowing producers when consumers can't keep up |
| **Graceful degradation** | Serving reduced functionality instead of failing |
| **Hotspot** | One node taking disproportionate load |
| **Thundering herd** | Many clients hitting a cold cache simultaneously |
| **Fan-out** | One write propagated to many downstream consumers |

---

## Common Interview Questions

### Q1. What is the difference between HLD and LLD?
**HLD** is the system-level architecture: components, their connections, data flow, and tech choices (LB, cache, queues, DB selection). It's drawn as block diagrams. **LLD** is component-level: class design, interfaces, method signatures, and schemas (UML class diagrams, ER diagrams). HLD answers *what and where*, LLD answers *how exactly*.

### Q2. How do you decide between SQL and NoSQL?
Start with the data shape and access pattern: highly relational, transaction-heavy data (orders, accounts) → **SQL**. Flexible schema, massive write scale, simple key access → **NoSQL**. Also consider: consistency needs (SQL is easier for strong), scale (NoSQL shards more naturally), and team familiarity. Many real systems use both (SQL for transactions + document store for flexible profiles).

### Q3. What are the most common reasons a system fails?
1. **Single points of failure** — one DB, one server
2. **No graceful degradation** — one dependency down takes the whole site down
3. **Capacity surprises** — no load testing, no auto-scaling
4. **Data loss** — no backups, no replication, non-durable queues
5. **Hotspots** — uneven sharding or cache keys
6. **Dependency storms** — every request fanning out to 50 internal calls

### Q4. How would you estimate the QPS for a design?
```
QPS = (users × actions_per_day) / seconds_per_day
Peak QPS ≈ 2–3 × average QPS
```
Example: 10M DAU, each does 10 actions/day → 100M actions / 86,400s ≈ 1.2k QPS average, ~3k QPS peak.

### Q5. What is the difference between availability and reliability?
**Availability** is *uptime* — the system is reachable and serving (99.9% of the time). **Reliability** is *correctness* — the system does the right thing under load and failures. A system can be 99.99% available yet unreliable if it silently corrupts data; it can be reliable yet unavailable during a maintenance window.

### Q6. When would you choose eventual consistency over strong consistency?
When read performance and availability matter more than reading the absolute latest value — e.g., a social feed, view counts, or a search index. Strong consistency adds coordination (quorum reads/writes, distributed transactions) that costs latency and availability under partitions. The trade-off is governed by CAP.

### Q7. What does "scaling out" require from your application code?
Services must be **stateless** (session state moved to Redis/shared storage) so any instance can serve any request; the database must be able to accept connections from many instances (connection pooling); and background jobs must be idempotent so two workers never double-process. If any component keeps state locally, adding instances breaks correctness.

### Q8. How do you choose a load-balancing strategy?
Round-robin when instances are homogeneous and requests are cheap; least-connections when request cost varies (long-polling, streaming); IP-hash when you need session affinity (sticky sessions); consistent hashing for cache nodes so adding/removing nodes doesn't blow up the cache. Behind that, health checks decide which instances are eligible.

---

## Quick Reference Card

```
HLD in one minute:
─────────────────────────────────────────────────────────────
1. Clarify     → users, read/write ratio, latency, consistency
2. Estimate    → QPS, storage, bandwidth (round to 10^x)
3. Skeleton    → Client → LB → App servers → DB
4. Add         → cache (reads) · queue (writes/async) · CDN (static)
5. Deep dive   → scaling, sharding, failure modes, trade-offs
─────────────────────────────────────────────────────────────
```

**Always remember:** the interviewer wants to see *structured thinking and trade-off awareness*, not a perfect architecture. A clear skeleton with justified decisions beats a clever design you can't explain.
