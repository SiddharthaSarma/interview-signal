# System Design Interview Framework — The Complete Approach

## Table of Contents
1. [The 45-Minute Interview Timeline](#the-45-minute-interview-timeline)
2. [Step 1: Clarify Scope & Requirements (5–7 mins)](#step-1-clarify-scope--requirements-57-mins)
3. [Step 2: Back-of-the-Envelope Capacity Estimation (5 mins)](#step-2-back-of-the-envelope-capacity-estimation-5-mins)
4. [Step 3: API Design & High-Level Architecture (15 mins)](#step-3-api-design--high-level-architecture-15-mins)
5. [Step 4: Data Modeling & Storage Strategy (5 mins)](#step-4-data-modeling--storage-strategy-5-mins)
6. [Step 5: Deep Dive, Bottlenecks & Trade-Offs (10–12 mins)](#step-5-deep-dive-bottlenecks--trade-offs-1012-mins)
7. [The Capacity Estimation Math Sheet](#the-capacity-estimation-math-sheet)
8. [Standard Component Palette](#standard-component-palette)
9. [Interview Pitfalls & How to Avoid Them](#interview-pitfalls--how-to-avoid-them)

---

## The 45-Minute Interview Timeline

A system design interview is not a test of memorized architectures. It is a simulation of an **architectural engineering meeting** where you drive the technical discussion, make calculated trade-offs, and navigate ambiguity.

```mermaid
gantt
    title 45-Minute System Design Interview Breakdown
    dateFormat X
    axisFormat %s min
    section Phases
    Clarify Requirements (Functional & Non-Functional) :active, 0, 7
    Capacity & Scale Estimation : 7, 12
    High-Level Architecture & Core APIs : 12, 27
    Data Modeling & Schema : 27, 32
    Deep Dive, Bottlenecks & Edge Cases : 32, 42
    Wrap-up, Questions & Future Extensions : 42, 45
```

---

## Step 1: Clarify Scope & Requirements (5–7 mins)

> **Golden Rule**: Never start drawing architecture diagrams immediately. Always clarify assumptions and constrain the problem space.

### 1. Functional Requirements (What the system does)
Aim for **3 to 4 core user flows**. Say: *"To ensure we dive deep into the most critical architecture, let's agree on the primary user actions. Should we focus on:*
- Feature A: User creates / uploads content?
- Feature B: User views / consumes content (read path)?
- Feature C: User searches or receives real-time updates?
- Explicitly state out-of-scope items (e.g., payment billing, user password reset, admin panels).

### 2. Non-Functional Requirements (System attributes)
- **High Availability vs Strong Consistency** (CAP Theorem trade-off):
  - Social feeds, YouTube views, Twitter: High availability, eventual consistency is acceptable.
  - Payment, financial ledgers, inventory reservation: Strong consistency (ACID, linearizability).
- **Latency SLAs**:
  - Read path: p99 < 100ms or < 200ms.
  - Write path: p99 < 500ms or async processing.
- **Scale**:
  - Global distribution vs single region.
  - Read-to-write ratio (e.g., 100:1 read-heavy for Twitter vs 1:1 for WhatsApp).

---

## Step 2: Back-of-the-Envelope Capacity Estimation (5 mins)

The purpose of estimation is to **justify architectural decisions** (e.g., "Do we need database sharding?", "Can the index fit in RAM?", "Is a CDN mandatory?").

```mermaid
flowchart LR
    DAU["Active Users (DAU)"] --> QPS["Traffic (QPS / RPS)"]
    QPS --> Storage["Storage per Day/Year"]
    QPS --> BW["Network Bandwidth (Gbps)"]
    Storage --> Mem["RAM Cache (80/20 Rule)"]
    
    QPS -.-> Arch1["Sharding / Clustering"]
    BW -.-> Arch2["CDN / Origin Shield"]
    Mem -.-> Arch3["Redis Memory Sizing"]
```

### Essential Conversions
- 1 Day = $86,400$ seconds $\approx 10^5$ seconds.
- $1 \text{ Million requests/day} \approx \frac{1,000,000}{100,000} = 10 \text{ requests/sec (QPS)}$.
- $100 \text{ Million requests/day} \approx 1,000 \text{ QPS}$ average $\rightarrow$ Peak QPS is typically $2\times \text{ to } 3\times$ average ($2,000 \text{ to } 3,000 \text{ QPS}$).

### The 80/20 Caching Rule (Pareto Principle)
- 20% of content generates 80% of read traffic.
- **Cache Sizing**: Size your Redis/Memcached cluster to store **20% of daily read volume** in RAM.

---

## Step 3: API Design & High-Level Architecture (15 mins)

### 1. Define Clear REST / RPC Endpoints
Always define concise API contracts before drawing boxes:

```http
POST /api/v1/posts
Authorization: Bearer <JWT>
Content-Type: application/json
{
  "content": "Hello world",
  "media_ids": ["img_9281"]
}
-> 201 Created { "post_id": "p_83910", "created_at": 1714589200 }

GET /api/v1/feed?cursor=p_83910&limit=20
-> 200 OK { "posts": [...], "next_cursor": "p_83890" }
```

### 2. Draw the End-to-End System Skeleton
Start with the universal microservices skeleton:

```mermaid
flowchart TD
    Client["Client Devices (Mobile / Web)"] --> CDN["Cloud CDN (Static & Edge Caching)"]
    Client --> DNS["Anycast DNS / Route 53"]
    DNS --> ALB["Application Load Balancer"]
    ALB --> GW["API Gateway (AuthN, Rate Limit, TLS)"]
    
    subgraph Services["Stateless App Cluster"]
        GW --> SvcWrite["Write Service"]
        GW --> SvcRead["Read / Query Service"]
    end

    subgraph DataTier["Data & Cache Layer"]
        SvcRead <--> Cache["Redis Cluster (LRU)"]
        SvcWrite --> PrimaryDB[("Primary DB (Writes)")]
        PrimaryDB -. replication .-> ReplicaDB[("Read Replicas (Reads)")]
        SvcRead <--> ReplicaDB
    end

    subgraph AsyncTier["Asynchronous Processing"]
        SvcWrite --> Queue["Message Broker (Kafka / SQS)"]
        Queue --> Workers["Async Worker Fleet"]
        Workers --> Blob["Object Storage (S3 / GCS)"]
    end
```

---

## Step 4: Data Modeling & Storage Strategy (5 mins)

State what database engine you choose and explain **why**:

| Requirement | Preferred DB | Justification |
|---|---|---|
| ACID transactions, financial balances, relational foreign keys | **Relational SQL** (PostgreSQL, MySQL) | Strong consistency, row-level locking, complex JOINs |
| Key-value lookups by unique ID (URLs, session tokens, user preferences) | **Key-Value NoSQL** (DynamoDB, Redis) | Sub-millisecond $O(1)$ single-key lookups, infinite horizontal scaling |
| High write throughput, time-series, append-only sensor/chat logs | **Wide-Column NoSQL** (Cassandra, ScyllaDB) | LSM-tree storage engine, masterless writes, tunable consistency |
| Full-text search, fuzzy search, log analytics | **Search Engine** (Elasticsearch / OpenSearch) | Inverted indexes, BM25 scoring |
| Large files (videos, images, audio, database backups) | **Object Storage** (AWS S3, Google Cloud Storage) | Virtually unlimited durability (99.999999999%), cheap per GB |

---

## Step 5: Deep Dive, Bottlenecks & Trade-Offs (10–12 mins)

The senior/staff differentiator is demonstrating how systems handle real-world failures:

```mermaid
flowchart TD
    subgraph Resiliency["Resilience Patterns"]
        P1["1. Single Point of Failure (SPOF)"] --- S1["Deploy Multi-AZ + Active-Active Replicas"]
        P2["2. Database Write Bottlenecks"] --- S2["Database Sharding + Write Queuing (Kafka)"]
        P3["3. Thundering Herd / Cache Stampede"] --- S3["Mutex Locking + Probabilistic Early Expiration"]
        P4["4. Cascading Microservice Failure"] --- S4["Circuit Breaker + Fallback Degradation"]
        P5["5. Hot Partition / Celebrity Issue"] --- S5["Salt Keys + Separate Pull Feed for Celebrities"]
    end
```

---

## The Capacity Estimation Math Sheet

### Powers of 2 & 10 Cheat Sheet
- $2^{10} = 1,024 \approx 1 \text{ Thousand (Kilo)}$
- $2^{20} = 1,048,576 \approx 1 \text{ Million (Mega)}$
- $2^{30} = 1,073,741,824 \approx 1 \text{ Billion (Giga)}$
- $2^{40} \approx 1 \text{ Trillion (Tera)}$
- $2^{50} \approx 1 \text{ Quadrillion (Peta)}$

### Latency Numbers Every Systems Engineer Must Know
| Operation | Latency | Real-World Scale Metaphor |
|---|---|---|
| L1 CPU cache reference | 0.5 ns | 1 heart beat (0.5 sec) |
| L2 CPU cache reference | 7 ns | 14 heart beats (7 sec) |
| Main Memory (RAM) reference | 100 ns | 1.5 minutes |
| Read 1 MB sequentially from RAM | 250,000 ns (0.25 ms) | 2 days |
| NVMe SSD random read | 10,000–50,000 ns (10–50 µs) | Several hours |
| Read 1 MB sequentially from SSD | 1,000,000 ns (1 ms) | 1 week |
| Datacenter roundtrip (same region) | 500,000 ns (0.5 ms) | 4 days |
| Send packet California to Netherlands | 150,000,000 ns (150 ms) | **3 years** |

---

## Standard Component Palette

Keep this checklist handy for every interview:
1. **Edge**: DNS (Route 53), CDN (Cloudflare/CloudFront), API Gateway (Envoy/Kong).
2. **Compute**: Stateless microservice containers (Kubernetes, ECS), Auto-scaling groups.
3. **In-Memory**: Redis (caching, distributed locks, sliding window rate limits), Memcached.
4. **Relational Storage**: PostgreSQL / Aurora (with Primary-Replica replication, connection pooling via PgBouncer).
5. **NoSQL Storage**: DynamoDB, Cassandra, MongoDB (sharded on partition keys).
6. **Asynchronous Messaging**: Kafka (partitioned log, ordered streaming), RabbitMQ/SQS (task queues).
7. **Search & Analytics**: Elasticsearch, ClickHouse, Apache Spark / Flink.
8. **Blob Storage**: S3, Cloud Storage with presigned URLs.

---

## Interview Pitfalls & How to Avoid Them

| Mistake | Why It Hurts | How to Fix It |
|---|---|---|
| **Jumping straight to architecture** | Shows you don't listen or validate requirements | Spend 5 minutes asking clarifying questions on scale, latency, and core flows. |
| **Silent drawing** | Interviewer cannot follow your thought process | Talk constantly. Explain *why* you are placing each box before drawing it. |
| **Over-engineering early** | Adding Kafka, Redis, and multi-region sharding for 100 users | Start simple with a single modular monolithic service and DB, then scale up systematically. |
| **Saying "I will use NoSQL" without reason** | Demonstrates buzzword-driven architecture | Justify DB choice based on read/write patterns, access paths, and consistency needs. |
| **Ignoring failures** | Systems always fail in production | Proactively ask: *"What happens if Redis dies?", "What if this network partition occurs?"* |
