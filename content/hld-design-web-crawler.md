# Real-World Design: Distributed Web Crawler (Googlebot)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Capacity Estimation & Scale](#step-2-capacity-estimation--scale)
4. [Step 3: Core Architecture & The URL Frontier](#step-3-core-architecture--the-url-frontier)
5. [Step 4: Politeness & Priority Scheduling](#step-4-politeness--priority-scheduling)
6. [Step 5: Content Fetching, Deduplication & Storage](#step-5-content-fetching-deduplication--storage)
7. [Step 6: Avoiding Spider Traps & Fault Tolerance](#step-6-avoiding-spider-traps--fault-tolerance)
8. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a massively distributed, high-throughput web crawler like **Googlebot** or **Bing Crawler**. The crawler traverses the World Wide Web, discovers billions of web pages, extracts hyperlinks, indexes content, and stores raw HTML for downstream search engine ranking and AI model training, all while respecting website politeness policies and robots.txt.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **URL Crawling**: Starting from a list of seed URLs, download web pages and extract all outgoing links.
2. **Politeness**: Strictly respect `robots.txt` rules and never overload any single target web host with aggressive request frequency.
3. **Deduplication**: Detect and drop duplicate URLs and near-duplicate HTML content (mirrors, spam).
4. **Extensibility**: Support modular processors for extracting text, images, video tags, and metadata.

### Non-Functional Requirements
1. **Massive Scalability**: Crawl **1 Billion web pages per month**.
2. **Robustness & Fault Tolerance**: Safely handle bad HTML, infinite redirect loops, spider traps, and unresponsive web servers.
3. **Consistency**: Prevent infinite loops on previously visited URLs.

---

## Step 2: Capacity Estimation & Scale

### Scale Math
- **Target**: 1 Billion web pages crawled per month ($30 \text{ days}$).
  $$\text{Crawling Throughput} = \frac{1,000,000,000}{30 \times 86,400} \approx 385 \text{ pages/second (Peak: } 800/\text{s)}$$
- **Storage Math**:
  - Average web page size (HTML + metadata): 100 KB.
  $$\text{Monthly Storage} = 1\text{B pages} \times 100 \text{ KB} = 100 \text{ TB/month} \rightarrow 1.2 \text{ PB/year}$$
- **URL Frontier Memory Math**:
  - Suppose we maintain a backlog of 5 Billion discovered candidate URLs waiting to be crawled.
  - Average URL length: 100 bytes $\rightarrow 5\text{B} \times 100\text{B} = 500\text{ GB}$ of URL data.
  - To track visited URLs, a **Bloom Filter** with 5 Billion keys at 1% false positive rate requires only ~6 GB of RAM!

---

## Step 3: Core Architecture & The URL Frontier

```mermaid
flowchart TD
    Seeds["Seed URLs"] --> Frontier["URL Frontier (Prioritizer & Politeness Queues)"]
    Frontier --> DNS["DNS Resolver Cache"]
    DNS --> FetcherFleet["Distributed HTML Fetcher Fleet"]
    FetcherFleet --> Robots["Robots.txt Cache"]
    Robots --> Internet["Target Web Servers (Internet)"]

    Internet --> Parser["Content Parser & Extractor"]
    Parser --> DedupContent["Content Dedup Engine (SimHash)"]
    DedupContent --> DocStore[("Bigtable / S3 Document Store")]

    Parser --> LinkFilter["URL Extractor & Normalizer"]
    LinkFilter --> DedupURL["URL Seen Filter (Bloom Filter + DB)"]
    DedupURL --> Frontier
```

---

## Step 4: Politeness & Priority Scheduling

The heart of any production crawler is the **URL Frontier**. It must balance two competing goals:
1. **Priority**: High-value pages (e.g., `nytimes.com`, `wikipedia.org`) must be crawled more frequently than obscure spam blogs.
2. **Politeness**: You must never send 100 concurrent requests to a small website's server at once, which resembles a DDoS attack!

```mermaid
flowchart TD
    subgraph PriorityStage["1. Priority Routing"]
        InURL["Incoming URLs"] --> Prioritizer["Prioritizer (PageRank score)"]
        Prioritizer --> FQ1["Priority Queue 1 (Top Tier)"]
        Prioritizer --> FQ2["Priority Queue 2 (Mid Tier)"]
        Prioritizer --> FQ3["Priority Queue 3 (Low Tier)"]
        FQ1 & FQ2 & FQ3 --> QueueSelector["Queue Selector"]
    end

    subgraph PolitenessStage["2. Politeness Routing (Host-Based)"]
        QueueSelector --> HostRouter["Host Hash Router"]
        HostRouter --> HQ1["Host Queue: nytimes.com"]
        HostRouter --> HQ2["Host Queue: cnn.com"]
        HostRouter --> HQ3["Host Queue: wikipedia.org"]
        
        HQ1 & HQ2 & HQ3 --> DelayManager["Delay Manager (Enforces 1 req per 2s per host)"]
        DelayManager --> WorkerThread["Fetcher Worker"]
    end
```

### The Two-Tier Queue Architecture
1. **Front Queues (Priority)**: Classify URLs by PageRank, freshness, and update frequency.
2. **Back Queues (Politeness)**: Map all URLs belonging to the same domain (e.g., `example.com`) to the **exact same queue**. A delay manager ensures a pause of at least 1–2 seconds between consecutive requests to the same host.

---

## Step 5: Content Fetching, Deduplication & Storage

### 1. DNS Resolution Caching
Performing a DNS lookup on every URL is a huge performance bottleneck (DNS round trips take 20–100ms).
- Maintain an aggressive local **DNS Cache** (e.g., Unbound or local Redis DNS store) to reuse IP addresses across worker threads.

### 2. URL Normalization & Seen Filter
Before adding a URL to the frontier, normalize it:
- Convert to lowercase: `HTTP://Example.com/` $\rightarrow$ `http://example.com/`.
- Strip port 80/443, trailing slashes, and tracking query params (`?utm_source=...`).
- Check a **Bloom Filter** in memory. If the Bloom filter returns *false*, the URL is guaranteed to have never been seen. If *true*, perform a fallback query to a distributed Cassandra/HBase table.

### 3. Content Deduplication (SimHash)
Over 30% of web pages are duplicates or mirror copies. Hashing the raw HTML string (`MD5(html)`) fails because dynamic ads, timestamps, or comments change the hash.
- Use **SimHash** (Locality-Sensitive Hashing):
  - Tokenize the webpage text.
  - Generate a 64-bit fingerprint where similar documents produce hashes with small Hamming distance ($\le 3$ bit differences).

---

## Step 6: Avoiding Spider Traps & Fault Tolerance

### Spider Traps
A spider trap is a website designed to trap crawlers in an infinite loop of auto-generated URLs:
- Example: `example.com/calendar?year=2026&month=01&day=01` linking indefinitely forward.
- Example: Infinite directory nesting (`example.com/a/b/c/d/e/...`).

**Mitigations**:
1. **Max URL Depth**: Limit maximum directory depth (e.g., max 10 slashes).
2. **Max URL Length**: Drop any URL exceeding 256 characters.
3. **Per-Host Crawl Limits**: Cap the maximum number of pages crawled from any single domain per crawl run.

---

## Interview Summary & Trade-Off Matrix

| Component | Selected Strategy | Alternative | Justification |
|---|---|---|---|
| **URL Frontier** | Two-tier (Priority + Politeness) queues | Single FIFO Queue | Balances crawling important pages first while strictly preventing host server overloading |
| **URL Deduplication** | Bloom Filter + Distributed NoSQL | Relational SQL Unique Index | Sub-microsecond set membership checks for billions of candidate URLs |
| **Content Deduplication** | SimHash (Locality Sensitive Hashing) | Exact MD5 / SHA256 Hashing | Identifies near-duplicate pages and dynamic mirror sites |
| **Document Storage** | Distributed NoSQL (Google Bigtable / S3) | Traditional RDBMS | Linearly scales to multi-petabyte document collections with high write throughput |
