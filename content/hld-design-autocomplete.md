# Real-World Design: Search Autocomplete / Typeahead (Google / Amazon)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: Data Structure Choice: The In-Memory Trie](#step-3-data-structure-choice-the-in-memory-trie)
5. [Step 4: Real-Time Query Architecture (Read Path)](#step-4-real-time-query-architecture-read-path)
6. [Step 5: Data Collection & Offline Trie Rebuilding (Write Path)](#step-5-data-collection--offline-trie-rebuilding-write-path)
7. [Step 6: Trie Partitioning & Sharding at Scale](#step-6-trie-partitioning--sharding-at-scale)
8. [Step 7: Deep Dive: Personalization & Offensive Term Filtering](#step-7-deep-dive-personalization--offensive-term-filtering)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a real-time search autocomplete (typeahead suggestion) system like **Google Search** or **Amazon**. As a user types characters into the search bar, the system returns the top 5 to 10 most relevant, high-frequency query suggestions matching the typed prefix in $< 30\text{ms}$.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **Prefix Matching**: Given a query prefix (e.g., `"sys"`), return the top 5 most frequent search terms (e.g., `"system design"`, `"system of a down"`, `"system requirements"`).
2. **Dynamic Ranking**: Suggestions must be ranked by historical search frequency, trending recency, and user personalization.
3. **Filtering**: Automatically suppress profanity, hate speech, and sensitive terms.

### Non-Functional Requirements
1. **Ultra-Low Latency**: Latency must be $< 30\text{ms}$ (perceived as instantaneous between human keystrokes).
2. **High Availability**: 99.99% availability; autocomplete failure must gracefully degrade to empty suggestions without breaking the search box.
3. **Massive Throughput**: Every single keystroke sends an HTTP query (e.g., typing `"laptop"` triggers 6 distinct queries: `"l"`, `"la"`, `"lap"`, `"lapt"`, `"lapto"`, `"laptop"`).

---

## Step 2: Capacity Estimation & Scale

### Traffic Math
- **Active Users**: 200 Million Daily Active Users (DAU).
- **Searches per User**: 10 searches per day $\rightarrow 2 \text{ Billion searches/day}$.
- **Keystrokes per Search**: Average search query is 20 characters $\rightarrow 6$ autocomplete API calls per search (accounting for client debouncing).
  $$\text{Total Daily Autocomplete Requests} = 2 \text{ Billion} \times 6 = 12 \text{ Billion requests/day}$$
  $$\text{Autocomplete QPS} = \frac{12,000,000,000}{86,400} \approx 140,000 \text{ requests/sec (Peak: } 300,000/\text{s)}$$

### Storage & RAM Math (Trie Sizing)
- Filter down to the top **100 Million unique frequent search queries**.
- Average query length: 20 characters (English ASCII = 20 Bytes).
- A basic Trie node has 26 pointers (1 pointer = 8 Bytes) $\rightarrow$ highly bloated if implemented naively.
- Using a **compact Radix Tree (Patricia Trie)** or storing pre-aggregated Top-K suggestions per node:
  $$100 \text{ Million queries} \times 300 \text{ Bytes per indexed node} \approx 30 \text{ GB of RAM!}$$
  *30 GB fits completely into the RAM of a single high-memory server! For high availability and load distribution, we can replicate this 30 GB Trie across 10–20 read-replica nodes.*

---

## Step 3: Data Structure Choice: The In-Memory Trie

A standard relational database query like `SELECT query FROM searches WHERE query LIKE 'sys%' ORDER BY frequency DESC LIMIT 5` on 100 Million rows takes hundreds of milliseconds and completely chokes at 140,000 QPS.

The standard computer science data structure for prefix matching is the **Trie (Prefix Tree)**:

```mermaid
flowchart TD
    Root["(Root)"] --> S["'s'"]
    S --> Y["'sy'"]
    Y --> S2["'sys' (Top 5: system, system design, systemd)"]
    S2 --> T["'syst'"]
    T --> E["'syste'"]
    E --> M["'system' (freq: 10M)"]
    M --> D["'system design' (freq: 4M)"]
```

### Critical Optimization: Precompute Top-K Suggestions at Every Node
- **Naive Trie**: Traverse to the prefix node (e.g., `"sys"`), then traverse all child subtrees to find the top 5 highest frequency words.
  - *Time Complexity*: $O(p + N)$ where $p$ is prefix length and $N$ is total child nodes. Far too slow for deep subtrees!
- **Optimized Trie (Precomputed Top-K)**:
  - Each node stores an array of its **Top 5 most frequent search queries and their scores directly inside the node**.
  - *Time Complexity*: $O(p)$! Once you reach the node for `"sys"`, the top 5 results are immediately available in $O(1)$ time!

---

## Step 4: Real-Time Query Architecture (Read Path)

```mermaid
flowchart LR
    Client["User Keystroke ('sys')"] --> Debounce["Client Debounce (150ms)"]
    Debounce --> CDN["Cloud CDN (Edge Cache)"]
    CDN --> LB["Load Balancer"]
    LB --> GW["API Gateway"]
    GW --> RedisCache["Redis Prefix Cache (Top 20% prefixes)"]
    RedisCache -->|"Cache Miss"| TrieCluster["In-Memory Trie Service Cluster"]
```

### Multi-Level Caching Strategy
1. **Client-Side Debouncing**: The browser waits 150ms after a keystroke before firing an HTTP request. If the user types quickly, intermediate queries are canceled.
2. **Browser Local Cache**: Cache suggestions in the browser's `localStorage` or memory cache with a 1-hour TTL.
3. **Edge CDN Caching**: Common prefixes like `"a"`, `"am"`, `"ama"` are cached at edge Cloudflare/CloudFront PoPs.
4. **Redis Cache**: Popular prefixes are cached in Redis. 90% of prefix traffic never touches the Trie cluster.

---

## Step 5: Data Collection & Offline Trie Rebuilding (Write Path)

Search suggestions should update based on trending news and seasonal queries, but the Trie must **never be mutated directly during live user read queries** (which causes locking and race conditions).

Instead, decouple query serving from Trie building:

```mermaid
flowchart TD
    UserSearch["User submits full search query"] --> LogService["Search Log Service"]
    LogService --> Kafka["Kafka (search-log-stream)"]
    Kafka --> StreamAggregator["Flink / Spark Streaming Worker"]
    StreamAggregator --> AggregateDB[("Aggregated Query Counts DB")]
    
    subgraph OfflineRebuild["Weekly / Daily Offline Rebuild"]
        AggregateDB --> TrieBuilder["Offline Trie Builder Worker"]
        TrieBuilder --> SnapshotFile[("Trie Binary Snapshot (S3)")]
    end

    SnapshotFile -->|"Hot Swap via Memory Mapped File (mmap)"| TrieServer1["Trie Server Node 1"]
    SnapshotFile -->|"Hot Swap"| TrieServer2["Trie Server Node 2"]
```

### Hot Swapping the Trie Without Downtime
1. The **Offline Trie Builder** generates a brand-new serialized Trie snapshot file and uploads it to S3.
2. Each live **Trie Server Node** downloads the snapshot into a secondary memory buffer.
3. The server switches an atomic pointer from the old Trie to the new Trie in $0\text{ms}$.
4. The old Trie is garbage-collected. Zero downtime, zero read locking!

---

## Step 6: Trie Partitioning & Sharding at Scale

If the catalog spans 50 languages or billions of e-commerce SKU titles, the Trie cannot fit onto a single machine.

```mermaid
flowchart TD
    subgraph ShardingStrategies["Trie Sharding Approaches"]
        S1["Option 1: Alphabetical Prefix Sharding<br/>Server 1: 'a' - 'm'<br/>Server 2: 'n' - 'z'"]
        S2["Option 2: Consistent Hash of Prefix (Preferred)<br/>Hash(prefix) % Number of Shards"]
    end
```

- **Alphabetical Sharding Problem**: Severe data imbalance (letters like `'s'`, `'c'`, and `'t'` receive 50x more queries than `'x'`, `'q'`, and `'z'`).
- **Hash-Based Prefix Sharding**: Compute `hash(prefix) % N` to evenly distribute traffic across a fleet of sharded Trie servers.

---

## Step 7: Deep Dive: Personalization & Offensive Term Filtering

### 1. Offensive Term Filtering
- Maintain a **Tricolor Bloom Filter** or exact phrase blacklist of prohibited terms (violence, hate speech, adult content).
- Filter candidate terms during the offline aggregation stage before they ever enter the Trie builder.

### 2. Personalization
- A user searching for `"py"` who is a software engineer expects `"python programming"`, while a snake enthusiast expects `"python snake"`.
- The client app queries the user's recent local search history first, merges local suggestions with the global Trie results, and re-ranks the final list.

---

## Interview Summary & Trade-Off Matrix

| Design Aspect | Selection | Alternative | Why We Picked It |
|---|---|---|---|
| **Data Structure** | Trie with Precomputed Top-K per node | Relational DB `LIKE 'sys%'` | Delivers deterministic $O(p)$ prefix lookups in $< 5\text{ms}$ |
| **Update Pipeline** | Offline batch rebuild with hot-swap | Real-time live Trie mutation | Eliminates thread locking and race conditions on high-throughput read nodes |
| **Edge Optimization** | Client debouncing (150ms) + CDN caching | Firing requests on every keystroke | Reduces server query load by $> 75\%$ |
| **Sharding** | Consistent hashing of prefixes | Alphabetical partitioning | Prevents hot partition hotspots caused by uneven English letter distributions |
