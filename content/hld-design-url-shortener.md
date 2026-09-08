# Real-World Design: URL Shortener (TinyURL / Bitly)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: Core API Endpoints](#step-3-core-api-endpoints)
5. [Step 4: Short Code Generation Strategies](#step-4-short-code-generation-strategies)
6. [Step 5: High-Level Architecture](#step-5-high-level-architecture)
7. [Step 6: Data Modeling & Storage Choice](#step-6-data-modeling--storage-choice)
8. [Step 7: Deep Dive & Bottlenecks](#step-7-deep-dive--bottlenecks)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a distributed URL shortening service like **TinyURL** or **Bitly**. Given a long URL (e.g., `https://example.com/products/electronics/item-982134?ref=marketing&campaign=summer`), the service generates a concise alias (e.g., `https://tiny.url/7aK9wQ3`). When a user visits the alias, the service redirects them to the original destination with minimal latency.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **URL Shortening**: Given a long URL, return a unique 7-character short URL.
2. **Redirection**: Given a short alias, redirect the client to the original long URL with $p99 < 50\text{ms}$.
3. **Custom Aliases (Optional)**: Users can optionally provide their own custom short code (e.g., `tiny.url/my-custom-link`).
4. **Link Expiration**: URLs can optionally specify an expiration timestamp (defaulting to 5 years).
5. **Basic Analytics**: Count total clicks per short URL asynchronously.

### Non-Functional Requirements
1. **Ultra-Low Latency**: Redirects must execute in $< 50\text{ms}$.
2. **High Availability**: 99.99% uptime. Redirects must never fail.
3. **Read-Heavy System**: Reading (redirection) occurs far more frequently than creating URLs ($100:1$ read-to-write ratio).
4. **Collision-Proof**: Two different long URLs must never generate the same short alias.

---

## Step 2: Capacity Estimation & Scale

### Traffic Estimation
- **Writes (New URLs created)**: 100 Million new URLs per day.
  $$\text{Write QPS} = \frac{100,000,000}{86,400 \text{ sec}} \approx 1,200 \text{ writes/sec}$$
  $$\text{Peak Write QPS} = 1,200 \times 2 \approx 2,400 \text{ writes/sec}$$
- **Reads (Redirections)**: $100:1$ ratio.
  $$\text{Read QPS} = 1,200 \times 100 = 120,000 \text{ reads/sec}$$
  $$\text{Peak Read QPS} = 120,000 \times 2 = 240,000 \text{ reads/sec}$$

### Storage Estimation (5 Years Retention)
- Total URLs in 5 years: $100\text{M/day} \times 365 \times 5 \approx 182.5 \text{ Billion records}$.
- Size per record:
  - `short_code`: 7 bytes (VARCHAR)
  - `long_url`: 500 bytes (VARCHAR)
  - `user_id`: 8 bytes (BIGINT)
  - `created_at`: 8 bytes (TIMESTAMP)
  - `expires_at`: 8 bytes (TIMESTAMP)
  - Overhead & indexes: ~500 bytes $\rightarrow$ **~1 KB per record**.
- Total 5-year storage:
  $$182.5 \text{ Billion} \times 1\text{ KB} \approx 182.5 \text{ TB}$$

### Memory Caching Estimation (RAM)
Apply the **80/20 Pareto rule**: 20% of the URLs generate 80% of the traffic.
- Daily read requests: $120,000 \times 86,400 \approx 10.3 \text{ Billion reads/day}$.
- Total daily URLs accessed: ~100M unique URLs.
- RAM required to cache 20% of daily URLs:
  $$20\% \times 100\text{M} \times 1\text{ KB} = 20\text{M} \times 1\text{ KB} \approx 20\text{ GB of RAM}$$
  *A single Redis instance or a small 2-node cluster easily holds 20 GB in memory!*

---

## Step 3: Core API Endpoints

### 1. Create Short URL
```http
POST /api/v1/urls
Authorization: Bearer <token>
Content-Type: application/json

{
  "long_url": "https://example.com/very/long/path",
  "custom_alias": "summer-sale",   // optional
  "expire_at": "2029-01-01T00:00:00Z" // optional
}

Response: 201 Created
{
  "short_url": "https://tiny.url/7aK9wQ3",
  "short_code": "7aK9wQ3",
  "long_url": "https://example.com/very/long/path",
  "expire_at": "2029-01-01T00:00:00Z"
}
```

### 2. Redirect to Original URL
```http
GET /{short_code}

Response: 302 Found (or 301 Moved Permanently)
Location: https://example.com/very/long/path
```

> **Interview Pro-Tip: 301 vs 302 Redirect**:
> - **301 Moved Permanently**: Browsers cache the redirect locally. Subsequent clicks bypass your server entirely.
>   - *Advantage*: Zero server load.
>   - *Disadvantage*: You cannot track click analytics or revoke URLs immediately!
> - **302 Found (Temporary Redirect)**: Browser always contacts your server first before redirecting.
>   - *Advantage*: You capture 100% of click analytics and can revoke expired links.
>   - *Verdict*: Choose **302 Found** (or `307 Temporary Redirect`) if click tracking is a requirement.

---

## Step 4: Short Code Generation Strategies

To represent 180+ Billion records, how many characters do we need?
Using **Base62** encoding (`[0-9, a-z, A-Z]` = $10 + 26 + 26 = 62$ characters):
- 6 characters: $62^6 \approx 56.8 \text{ Billion}$ (too small for 5-year target).
- 7 characters: $62^7 \approx 3.52 \text{ Trillion combinations}$ (more than enough!).

### Strategy Comparison

```mermaid
flowchart TD
    Approach["How to Generate 7-char Base62 Code?"]
    Approach --> A1["Option 1: Hash & Truncate<br/>MD5/SHA256 of URL"]
    Approach --> A2["Option 2: Distributed Counter<br/>Twitter Snowflake / DB Auto-Increment"]
    Approach --> A3["Option 3: Key Generation Service (KGS)<br/>Offline pre-generated keys"]

    A1 --> C1["Collisions happen!<br/>Must query DB and append salt.<br/>High write latency."]
    A2 --> C2["Clean & deterministic.<br/>Convert 64-bit Int to Base62.<br/>Zero collisions!"]
    A3 --> C3["Blazing fast.<br/>Takes pre-computed keys from memory pool.<br/>No runtime calculation."]
```

### Preferred Strategy: Key Generation Service (KGS)
1. An offline background service generates unique random 7-character Base62 strings in advance and stores them in a `keys` table (`status: available | used`).
2. The KGS service loads batches of 10,000 keys into local server memory.
3. When a user requests a short URL, the service instantly assigns a pre-generated key from memory without hashing or collision checking.
4. **Concurrency Safety**: Use Redis `SPOP` or distributed locks to guarantee that multiple web servers never grab the same key.

---

## Step 5: High-Level Architecture

```mermaid
flowchart TD
    User["Client Browser / Mobile"] --> CDN["Cloudflare / Fastly CDN (Edge 302 Caching)"]
    CDN --> LB["Load Balancer"]
    LB --> GW["API Gateway (Rate Limiter & Auth)"]

    subgraph AppFleet["Web Application Fleet"]
        GW --> Svc1["URL Service Node 1"]
        GW --> Svc2["URL Service Node 2"]
    end

    subgraph StorageLayer["Data & Caching Tier"]
        Svc1 & Svc2 <--> Cache["Redis Cluster (LRU Cache: short_code -> long_url)"]
        Svc1 & Svc2 --> PrimaryDB[("Primary DB (PostgreSQL / DynamoDB)")]
        PrimaryDB -. async replication .-> ReplicaDB[("Read Replicas")]
        Svc1 & Svc2 <--> ReplicaDB
    end

    subgraph AsyncTier["Async Analytics & KGS"]
        Svc1 & Svc2 --> Kafka["Kafka (Click Event Stream)"]
        Kafka --> ClickWorker["Analytics Workers"]
        ClickWorker --> ClickHouse[("ClickHouse / OLAP DB")]
        KGS["Key Generation Service (KGS)"] --> Svc1 & Svc2
    end
```

---

## Step 6: Data Modeling & Storage Choice

### Relational (PostgreSQL) vs NoSQL (DynamoDB / Cassandra)
- Since we have $180\text{B}$ records and each query is a simple primary key lookup (`WHERE short_code = ?`), we do **not** need complex SQL JOINs.
- **Winner: NoSQL Key-Value Store (DynamoDB or MongoDB / Cassandra)**:
  - Partition key: `short_code` (hash partitioned across nodes).
  - Excellent horizontal scaling without complex database sharding logic.

### Database Schema
```json
// Table: urls
{
  "short_code": "7aK9wQ3",        // Partition Key (Primary Key)
  "long_url": "https://example.com/...",
  "user_id": "usr_99182",
  "created_at": 1714589200,
  "expires_at": 1872432000,
  "is_custom": false
}

// Table: url_analytics (Timeseries / ClickHouse)
{
  "short_code": "7aK9wQ3",
  "clicked_at": 1714590112,
  "referrer": "https://twitter.com",
  "user_agent": "Mozilla/5.0 ...",
  "ip_country": "US"
}
```

---

## Step 7: Deep Dive & Bottlenecks

### 1. Handling Viral Links (The Hot Key Problem)
If a celebrity tweets a short URL, that single `short_code` may receive 50,000 requests per second, overwhelming a single Redis shard.
- **Mitigation 1: Edge CDN Caching**: Cache the `302/301` redirect at Cloudflare/CloudFront edge nodes with a small TTL (e.g., 60 seconds). 99.9% of traffic never reaches the datacenter.
- **Mitigation 2: Local In-Memory Cache**: Cache the top 1,000 hottest keys inside each application server's local RAM (Guava / LRU cache).

### 2. Malicious URLs & Phishing Protection
Shortened links are frequently used for phishing scams.
- Integrate Google Safe Browsing API or an async worker checking URLs against real-time blacklists.
- If flagged as malicious, immediately flip an `is_blocked: true` flag in Redis and display a warning landing page.

### 3. Cleaning Expired Links
- Running a heavy `DELETE FROM urls WHERE expires_at < NOW()` on 180 Billion rows locks the database and degrades performance.
- **Mitigation**:
  1. Lazy deletion: When a user accesses an expired link, verify `expires_at < NOW()`, return `404 Not Found`, and delete the record lazily.
  2. Scheduled off-peak batch job: Run a background batch cleaner during low-traffic hours scanning a dedicated range.

---

## Interview Summary & Trade-Off Matrix

| Design Decision | Chosen Approach | Alternative | Why We Chose It |
|---|---|---|---|
| **Short Code Generation** | Pre-generated Key Service (KGS) | MD5 / SHA256 Hashing | Zero collision retries, predictable $O(1)$ write latency |
| **Redirect Status Code** | HTTP 302 Found | HTTP 301 Moved Permanently | Enables accurate analytics tracking and real-time link revocation |
| **Primary Storage** | NoSQL Key-Value (DynamoDB) | Relational SQL (Postgres) | Simple primary key lookup, effortless linear horizontal partitioning |
| **Cache Strategy** | Redis Cache-Aside (LRU) | Read-through cache | Easily absorbs 120k QPS reads with sub-millisecond latency |
| **Analytics Processing** | Asynchronous Kafka Stream | Synchronous DB writes | Keeps the critical redirection path blazing fast ($< 20\text{ms}$) |
