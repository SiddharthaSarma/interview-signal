# Databases & Storage — Interview Guide

## Table of Contents
1. [Relational vs Non-Relational](#relational-vs-non-relational)
2. [SQL Databases](#sql-databases)
3. [NoSQL Databases](#nosql-databases)
4. [Choosing the Right Database](#choosing-the-right-database)
5. [Database Indexing](#database-indexing)
6. [Database Scaling](#database-scaling)
7. [Replication](#replication)
8. [Sharding](#sharding)
9. [ACID & Transactions](#acid--transactions)
10. [Object Storage](#object-storage)
11. [Data Warehousing](#data-warehousing)
12. [Time-Series Databases](#time-series-databases)
13. [Search Engines](#search-engines)
14. [Interview Questions](#interview-questions)
15. [Quick Reference Card](#quick-reference-card)

---

## Relational vs Non-Relational

| Dimension | Relational (SQL) | Non-Relational (NoSQL) |
|-----------|------------------|------------------------|
| **Model** | Tables, rows, columns, relations | Documents, key-values, graphs, columns |
| **Schema** | Fixed, enforced | Flexible / schema-less |
| **Transactions** | ACID, multi-row | Often limited to single document/key |
| **Scaling** | Vertical first; horizontal = harder | Horizontal-first (sharding native) |
| **Consistency** | Strong by default | Tunable (eventual common) |
| **Best for** | Business data, joins, integrity | Scale, flexible shape, high write volume |
| **Examples** | PostgreSQL, MySQL, Oracle | MongoDB, DynamoDB, Cassandra, Redis |
| **Query language** | SQL (declarative, joins) | API/DSL per product (no universal join) |

**The interview framing:** *"SQL and NoSQL are not rivals — they're tools. I choose based on data shape, access patterns, consistency needs, and scale."*

---

## SQL Databases

### Strengths
- **ACID transactions** — money, inventory, bookings
- **Joins & relations** — normalized data models
- **Rich querying** — aggregations, ad-hoc analysis
- **Mature ecosystem** — tooling, ORMs, replication, monitoring

### Weaknesses
- Vertical scaling ceiling (a single node tops out ~5k–10k QPS on simple queries)
- Sharding is painful (joins across shards, distributed transactions)
- Schema migrations on huge tables are slow (though PG has made progress)

### PostgreSQL vs MySQL (common interview question)
| Aspect | PostgreSQL | MySQL |
|--------|-----------|-------|
| Advanced types | JSONB, arrays, hstore, geometric | JSON, limited |
| Full-text search | Built-in (tsvector) | Built-in (FULLTEXT) |
| Indexes | B-tree, GIN, GiST, BRIN, partial | B-tree, FULLTEXT, hash |
| Concurrency | MVCC (very mature) | MVCC (InnoDB) |
| Extensions | Rich (PostGIS, TimescaleDB) | Fewer |
| Use when | Complex queries, JSON, geo, correctness | Simple OLTP, huge MySQL experience base, managed offerings |

---

## NoSQL Databases

### Key-Value Stores (Redis, DynamoDB, Memcached)
- Access by exact key only; O(1)
- Use: sessions, caches, counters, feature flags, shopping carts

### Document Stores (MongoDB, Couchbase, DynamoDB)
- JSON-like documents with flexible schema
- Use: user profiles, catalogs, content, anything with varying shape
- Secondary indexes exist, but joins are your job (denormalize or query twice)

### Wide-Column Stores (Cassandra, ScyllaDB, HBase)
- Rows keyed by partition key; column families; sorted within partition
- Use: time-series, IoT, events, high write throughput with no single point of failure
- **Cassandra model:** "partition key → clustering columns → data". Queries are designed *from* the data model, not the other way.

### Graph Databases (Neo4j, Amazon Neptune)
- Nodes + edges as first-class citizens
- Use: social graphs, fraud rings, recommendation paths, dependency graphs
- Deep traversals that would need recursive SQL joins become natural queries

### Which NoSQL when?
| Workload | Store |
|----------|-------|
| Cache / counters / sessions | Key-value (Redis) |
| Flexible documents, product catalogs | Document (MongoDB) |
| Massive write scale, time-series | Wide-column (Cassandra) |
| Relationship traversal | Graph (Neo4j) |
| Full-text search | Search engine (Elasticsearch) |

---

## Choosing the Right Database

### Decision checklist
1. **Data shape** — relational → SQL; nested/varying → document; keyed blobs → KV
2. **Access pattern** — exact-key lookups → KV; range scans → SQL/Cassandra; joins → SQL; text search → Elasticsearch
3. **Consistency** — strong/ACID → SQL; eventual OK → NoSQL
4. **Scale** — <10k QPS reads → SQL + replicas; 100k+ writes → Cassandra/Kafka+store
5. **Team** — what do they know and operate well?

### The honest answer interviewers want
> *"I default to PostgreSQL for anything transactional or relational. I reach for a document store when schemas are genuinely polymorphic, Cassandra when write throughput dominates, Redis as a cache/queue, and Elasticsearch only when I need text search. Most systems are polyglot: Postgres for orders, Redis for sessions, S3 for media, ES for search."*

---

## Database Indexing

### Why indexes
An index turns a full-table scan (O(N)) into a tree lookup (O(log N)) or hash lookup (O(1)).

```
Without index:                      With B-tree index on user_id:
SELECT * FROM orders               ┌─────────────┐
WHERE user_id = 5;                 │ B-tree on   │
  → scans 10M rows                 │  user_id    │
                                   └──────┬──────┘
                                         │ 3 levels deep
                                         ▼
                                   ┌─────────────┐
                                   │  → row ptr  │
                                   └─────────────┘
```

### Index types
| Index | Structure | Use |
|-------|-----------|-----|
| B-tree (default) | Balanced tree | Equality + range, most queries |
| Hash | Hash table | Exact equality only |
| Composite | B-tree on multiple columns | Queries filtering by (a, b) — column order matters |
| Partial | B-tree on subset of rows (WHERE clause) | Save space, speed up hot subset |
| Covering | Includes the columns you SELECT | Avoid reading the table entirely |
| GIN/GiST (PG) | Inverted / generalized | JSON, arrays, full-text, geo |
| Full-text (FTS) | Inverted index of tokens | Text search |

### Index gotchas (interview gold)
- **Write cost:** every index must be updated on INSERT/UPDATE → too many indexes slow writes
- **Cardinality:** an index on a low-cardinality column (e.g., `status` with 3 values) rarely helps
- **Leftmost prefix:** composite index (a,b,c) can serve queries on (a), (a,b), (a,b,c) — but not (b) or (b,c)
- **Leading wildcard:** `LIKE '%foo%'` can't use a B-tree index (use trigram/FTS)
- **EXPLAIN** — always verify the plan rather than guessing

---

## Database Scaling

Scaling path in order (the "ladder"):

```mermaid
flowchart TD
    S1["1. Optimize (queries, indexes, connection pooling)"] --> S2["2. Add cache (Redis) for reads"]
    S2 --> S3["3. Add read replicas"]
    S3 --> S4["4. Move heavy work off the primary"]
    S4 --> S5["5. Partition tables"]
    S5 --> S6["6. Shard (horizontal split)"]
    S6 --> S7["7. Distributed DB / NewSQL (if truly needed)"]
```

| Step | What it handles | Cost/complexity |
|------|----------------|-----------------|
| Indexes + query tuning | Slow queries | Low |
| Cache | Read amplification | Low–med |
| Read replicas | Read scale | Med (lag) |
| Vertical scale | Overall headroom | Simple, capped |
| Partitioning | Manageable table sizes | Med |
| Sharding | Write + data volume | High (joins, IDs, rebalance) |
| NewSQL (CockroachDB, TiDB, Spanner) | SQL + horizontal scale | High (complexity, cost) |

---

## Replication

Copy data to multiple nodes for **availability** and **read scale**.

### Primary-Replica (Master-Slave)
```mermaid
flowchart LR
    W["writes"] --> P["Primary"]
    P -- "sync/async" --> R1["Replica 1"]
    P -- "sync/async" --> R2["Replica 2"]
    Reads["reads"] --> P
    Reads --> R1
    Reads --> R2
```
- All writes go to the primary; replicas serve reads
- **Synchronous replication:** commit waits for replica ack → zero data loss, higher write latency
- **Asynchronous replication:** faster writes, but replicas may lag → reads can be stale; primary crash can lose the latest writes

### Multi-Primary (Active-Active)
- Any node accepts writes; conflict resolution needed (last-write-wins, CRDTs)
- Used for geo-distribution; complex

### Replica lag & staleness
```
Read-after-write: user updates profile, refreshes page, replica still lagging → sees OLD profile
Fix: route "my own data" reads to primary, or read-your-writes cookies
```

### Failover
| Type | Downtime on primary failure | Data loss |
|------|------------------------------|-----------|
| Manual | Minutes–hours | Depends |
| Automatic (async replica) | Seconds–minutes | Up to lag window |
| Automatic (sync replica) | Seconds | Near zero |

**Interview line:** *"I use a sync replica for the commit path of critical data (so failover loses nothing) and async replicas for read scaling. The trade-off is write latency — which is exactly why we cache reads."*

---

## Sharding

Split one logical dataset across many physical databases.

```mermaid
flowchart LR
    U["users table<br/>shard key = user_id (hash)"]
    U --> S0["Shard 0<br/>users 0–3M"]
    U --> S1["Shard 1<br/>users 3M–6M"]
    U --> S2["Shard 2<br/>users 6M–9M"]
```

### Sharding strategies
| Strategy | Rule | Pros / cons |
|----------|------|-------------|
| **Range-based** | `user_id 0–1M → shard 0` | ✅ simple, range queries work · ❌ hot shard for active ranges (newest users) |
| **Hash-based** | `shard = hash(user_id) % N` | ✅ even distribution · ❌ range queries broken; adding shards remaps everything |
| **Directory-based** | lookup table maps key → shard | ✅ flexible, migrations · ❌ lookup is another system + latency |

### The cost of sharding (always mention)
1. **Joins across shards** — must query each shard and merge (or denormalize)
2. **Global uniqueness** — auto-increment breaks → snowflake/ULID/shard+sequence
3. **Transactions across shards** — 2PC or saga (complex)
4. **Rebalancing** — adding a node with hash sharding moves most data → consistent hashing
5. **Hot shards** — a popular tenant/user overwhelms one node → finer granularity or tenant-aware placement

### Shard key selection rules
- High **cardinality** (many distinct values)
- Even **distribution** (no obvious hotspot)
- Matches your **hot query** (the common lookup goes to ONE shard)

---

## ACID & Transactions

| Letter | Property | Meaning | Failure example |
|--------|----------|---------|-----------------|
| **A** | Atomicity | All-or-nothing | Transfer debits but credit fails → rollback both |
| **C** | Consistency | Valid state in → valid state out | Constraints/triggers never leave half-data |
| **I** | Isolation | Concurrent transactions don't interfere | Two users buying the last item — one wins |
| **D** | Durability | Committed data survives crashes | Power loss → committed row still there (WAL) |

### Isolation levels (SQL standard)
| Level | Anomalies prevented | Read behavior |
|-------|--------------------|---------------|
| Read Uncommitted | — (dirty reads possible) | Sees uncommitted data |
| Read Committed | Dirty reads | Sees only committed data |
| Repeatable Read | + non-repeatable reads | Same row stable within txn |
| Serializable | + phantom reads | Fully serialized |

**Postgres default:** Read Committed. **MySQL InnoDB default:** Repeatable Read.

### Distributed transactions
- **2PC (Two-Phase Commit):** prepare → commit across nodes; blocking on coordinator failure
- **Saga pattern:** sequence of local transactions with compensating rollbacks (preferred in microservices)

---

## Object Storage

**Object storage (S3, GCS, Azure Blob)** stores blobs (images, videos, files) as objects with metadata, addressed by URL-like keys, with 99.999999999% (11 nines) durability.

### Key properties
| Property | Detail |
|----------|--------|
| **Durability** | 11 nines — designed for hardware loss |
| **Availability** | 99.99% (S3 Standard) |
| **Consistency** | Strong (read-after-write for new objects since 2020) |
| **Access** | HTTP API / SDK, not a filesystem mount |
| **Cost** | Very cheap per GB; pay for storage + requests |
| **Tiers** | Standard → Infrequent Access → Glacier (cold archive) |

### Object storage vs block vs file storage
| Storage type | Granularity | Use |
|--------------|-------------|-----|
| **Block** (EBS) | Fixed-size blocks, low latency | DB volumes, VMs |
| **File** (EFS, NFS) | Files + hierarchy, shared mount | Shared app data, home dirs |
| **Object** (S3) | Blobs, HTTP, infinite scale | Media, backups, logs, static assets |

### Common interview pattern
*"Images/videos go to S3. The database stores the metadata and the S3 key. The CDN caches the S3 objects at the edge. Uploads go through a presigned URL so the server never handles the bytes."*

---

## Data Warehousing

### OLTP vs OLAP
| | OLTP (operational) | OLAP (analytics) |
|--|--------------------|------------------|
| Workload | Lots of small transactions | Few huge scans/aggregations |
| Users | Apps (end users) | Analysts, BI |
| Query shape | Point reads/updates | GROUP BY over millions of rows |
| Store | PostgreSQL, MySQL | Redshift, BigQuery, Snowflake, ClickHouse |
| Data shape | Normalized | Star schema (facts + dimensions), columnar |

### Columnar vs row storage
Row storage (OLTP): all columns of a row together → fast row fetch.
Columnar (OLAP): all values of a column together → compressible, fast aggregation, read only needed columns.

### The ETL pipeline
```mermaid
flowchart LR
    O["Operational DBs<br/>(Postgres)"] -- "extract" --> St["Staging<br/>(S3/raw)"]
    St -- "transform" --> Wh["Warehouse<br/>(Redshift/BQ)<br/>Spark/dbt"]
    Wh -- "serve" --> BI["BI dashboards<br/>(Metabase, Looker)"]
```

---

## Time-Series Databases

### Why dedicated TSDBs?
- Append-heavy, time-ordered writes at massive scale
- Downsampling/rollups, retention policies, continuous aggregations

| Store | Traits |
|-------|--------|
| **InfluxDB** | Popular TSDB, flux/InfluxQL, downsampling built in |
| **TimescaleDB** | Postgres extension — SQL + hypertables |
| **Prometheus** | Metrics + alerting; scrape model; best for monitoring |
| **ClickHouse** | Ultra-fast columnar analytics, huge ingest, SQL |
| **Cassandra** | Partition by time bucket; very high write throughput |

**Interview note:** for "design a metrics system" — ingest via a queue, store in a TSDB partitioned by time, downsample old data, and serve dashboards from pre-aggregated rollups.

---

## Search Engines

### Why a dedicated search engine?
SQL `LIKE '%term%'` can't rank, can't do typo tolerance, and scans everything. Search engines build **inverted indexes**:

```
Token → list of documents
"caching" → doc1, doc3, doc7
"cache"   → doc1, doc5   (stemming)
"cach"    → doc1, doc3   (fuzzy / n-gram)
```

### Elasticsearch essentials (interview level)
- **Index** = collection of documents (≈ table); **shards** = horizontal splits; **replicas** = copies
- **Analyzer** pipeline: tokenize → lowercase → stem → stopwords
- **Relevance:** TF-IDF / BM25 scoring; `match`, `term`, `bool` queries
- **Near-real-time:** documents visible ~1s after indexing (refresh interval)
- **Scaling:** index per tenant/date, hot-warm architecture, routing by shard key

### Common design pattern
```mermaid
flowchart LR
    App["App writes"] --> DB["DB (source of truth)"]
    DB --> CDC["CDC/queue"] --> Idx["Indexer"] --> ES["Elasticsearch"]
    Search["Search reads"] --> ES
    DB -. "recovery path (rebuild index)" .-> ES
```

---

## Interview Questions

### Q1. SQL or NoSQL — how do you decide?
By data shape, access patterns, consistency, and scale. Relational, join-heavy, ACID-critical data → SQL. Flexible schema or extreme write scale → NoSQL. Most real systems are polyglot. I also mention the operational cost of running many different databases.

### Q2. How do you scale a database?
The ladder: tune queries/indexes → cache → read replicas → partition → shard. I always state that the first step is making sure the queries are good — throwing hardware at a missing index is waste. Then each step's trade-off (replica lag, shard join pain, rebalancing).

### Q3. What is replication lag and why does it matter?
Async replicas apply the primary's log with delay; reads routed to a lagging replica see stale data. It breaks read-after-write consistency (user edits profile, refresh shows old). Mitigations: read-your-writes routing, sync commit for critical data, monitoring lag and routing around high-lag replicas.

### Q4. How do you pick a shard key?
High cardinality, even distribution, and matching the dominant query so it hits a single shard. I'd warn against keys with a hotspot (e.g., sharding by creation time makes the newest shard hot) and mention rebalancing and global ID generation (snowflake) as the two big costs of sharding.

### Q5. What is ACID and when do you actually need it?
Atomicity, consistency, isolation, durability. You need it when a partial operation is unacceptable — money movement, booking, inventory. If your data is append-only logs or user-generated content where a lost write is tolerable, relaxed guarantees (eventual consistency, single-document atomicity) are fine and faster.

### Q6. Explain the difference between OLTP and OLAP.
OLTP is the transactional store behind the app — many small reads/writes, row-oriented. OLAP is the analytics warehouse — huge scans and aggregations over history, column-oriented. You feed OLAP from OLTP via ETL. Never run analytics queries against the production OLTP DB — that's what replicas and warehouses are for.

### Q7. Why is object storage so durable?
S3-style storage replicates each object across multiple availability zones (and computes checksums on every read). Its 11-nines durability is designed into the system (erasure coding or replication), so losing one or more disks doesn't lose data. It's the standard home for media, backups, and logs.

### Q8. When would you use Elasticsearch instead of the main database?
When users need fast full-text search with ranking, typo tolerance, faceting, and filtering — capabilities the relational DB can't do efficiently. The pattern is: primary DB stays the source of truth; ES is fed by CDC/queue; searches hit ES. If simple `LIKE` or FTS suffices, don't add the operational weight.

---

## Quick Reference Card

```
DATABASES CHEAT SHEET
────────────────────────────────────────────────────────────
SQL:        Postgres/MySQL — ACID, joins, relational → default
NoSQL:      Redis (KV) · MongoDB (docs) · Cassandra (wide)
            Neo4j (graph) · ES (search) · InfluxDB (TSDB)
CHOOSE BY:  shape · access · consistency · scale · team
INDEXING:   B-tree default · composite order matters
            avoid low-cardinality + leading-wildcard
SCALING:    tune → cache → replicas → partition → shard
REPLICATION: async (lag, fast) vs sync (fresh, slower)
SHARDING:   hash (even) vs range (hotspot) — costs: joins, IDs, rebalance
ACID:       needed for money · Postgres Read Committed · MySQL RR
STORAGE:    block (DB) · file (shared) · object (S3 — 11 nines)
OLTP→OLAP:  ETL into columnar warehouse for analytics
────────────────────────────────────────────────────────────
```
