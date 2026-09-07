# System Design Case Studies — Complete Interview Guide

## Table of Contents
1. [How to Use This Guide](#how-to-use-this-guide)
2. [URL Shortener](#url-shortener)
3. [News Feed (Twitter/Instagram)](#news-feed-twitterinstagram)
4. [Chat / Messaging App](#chat--messaging-app)
5. [Rate Limiter](#rate-limiter)
6. [Distributed Cache](#distributed-cache)
7. [Notification System](#notification-system)
8. [Video Streaming Platform](#video-streaming-platform)
9. [E-Commerce / Order System](#e-commerce--order-system)
10. [Search Autocomplete](#search-autocomplete)
11. [Ride-Sharing / Geo-Spatial](#ride-sharing--geo-spatial)
12. [Common Follow-Up Questions](#common-follow-up-questions)
13. [Quick Reference Card](#quick-reference-card)

---

## How to Use This Guide

Every case study follows the same interview structure — **clarify → estimate → design → deep dive**. Each is presented as a complete walkthrough you can practice saying out loud. The requirements are *assumptions*; in a real interview you'd confirm them first.

**The universal template for every problem:**
```
1. CLARIFY   users, read/write ratio, latency, consistency, features
2. ESTIMATE  QPS, storage, bandwidth → sizes every decision
3. DESIGN    skeleton → cache/queue/CDN → API → data model
4. DEEP DIVE failure modes, hot spots, 2 options + trade-off
```

---

## URL Shortener

### 1. Clarify
- 100M new URLs/day, 10:1 read:write ratio
- Short URLs: 7 chars (base62 → 62⁷ ≈ 3.5 trillion combos)
- Redirects must be fast (<100ms), analytics optional, URLs never expire

### 2. Estimate
```
Writes:  100M/day ÷ 86,400 ≈ 1,200/s
Reads:   12,000/s (10× writes)
Storage: 100M × 500B = 50 GB/day → ~18 TB/year
```

### 3. Design
```mermaid
flowchart TD
    C["Client"] --> API["API (create/redirect)"]
    API --> Cache["Cache (Redis: short→long)"]
    API --> DB["Database (Postgres)"]
    Cache -. "miss → DB" .-> DB
    DB --> AQ["Analytics queue"] --> W["workers"]
```

**Components:**
- **Short code generation:** take the DB auto-increment ID → base62 encode. Unique, no collision checks, reversible.
- **Alternative:** hash the URL + collision retry (or bloom filter for pre-check)
- **Redirect:** `GET /{code}` → 301 (permanent, cached by browsers/CDN) → `Location: long URL`
- **Cache:** Redis cache-aside — 99% hit rate; redirects never touch the DB
- **Validation:** block malicious URLs, rate-limit creation

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Collision handling? | Base62 of incrementing ID = zero collisions. If hashing, append salt and retry |
| Expiry/custom codes? | Add `expires_at` + custom-code namespace (users pick readable words) |
| Analytics? | Every redirect → async event to Kafka → counter (partitioned per code) |
| Hot code going viral? | CDN-cacheable 301s, Redis replica per hot code |
| Multi-DC? | ID generator must be global — snowflake; DB replicated per region |

---

## News Feed (Twitter/Instagram)

### 1. Clarify
- 100M DAU, each user follows ~200 accounts
- Read-heavy: feed viewed 10×/day, posted 2×/day
- p95 latency < 200ms, eventual consistency OK, ranking by time (not ML)

### 2. Estimate
```
Reads:  100M × 10 / 86,400 ≈ 12k/s (peak ~36k/s)
Writes: 100M × 2 / 86,400 ≈ 2.4k/s
Feed cache: 100M users × 500 posts × 300B ≈ 15 TB (Redis cluster)
```

### 3. Design — two classic approaches

**Pull model (read fan-out):**
```
Timeline request → for each followed user → fetch their recent posts → merge+sort
```
- ✅ No write amplification, fresh always
- ❌ Slow: 200 users × fetch each request; hot celebrities read by everyone

**Push model (write fan-out / fanout-on-write):**
```
User posts → push post into all followers' timeline caches
```
- ✅ Read is O(1) — just read my cached timeline
- ❌ Write amplification: celebrity with 50M followers → 50M cache writes (thundering herd)

**The standard hybrid (what Twitter/Instagram actually do):**
- **Normal users → push** to followers' caches
- **Celebrities (>10k followers) → pull** — their posts are fetched at read time and merged
- Cache the celebrity's recent posts so reads stay fast

```mermaid
flowchart LR
    Post["Post"] --> PS["Post Svc"]
    PS --> FO["Fan-out"]
    FO -->|"normal users: write to follower timelines"| TC["Timeline Cache (Redis)"]
    PS --> API["Timeline API"]
    TC --> API
    API --> M["merge: cached timeline + celebrity posts"]
```

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Fan-out latency for celebrities? | Don't block the writer — enqueue fan-out, cache latest posts for read-time pull |
| Timeline cache eviction? | LRU + TTL; rebuild by scanning follows' recent posts on miss |
| Ranking beyond time? | Add score to cache entries; merge step re-ranks (LRU → score heap) |
| New user onboarding? | Precompute initial timeline in background (pull a batch of top posts) |
| Duplicates across push+pull? | Dedup by post ID in the merge step |

---

## Chat / Messaging App

### 1. Clarify
- 500M users, 100M concurrent, 40 msg/s average (~10k/s peak)
- 1:1 + group chat, presence, delivery/read receipts, media
- Ordering per conversation must be correct; messages must not be lost

### 2. Estimate
```
Messages:  500M users × 20 msgs/day ÷ 86,400 ≈ 116k/s (peak)
Storage:   116k/s × 200B ≈ 2 TB/day → ~730 TB/year
           (messages are append-only, hot only recent N days)
```

### 3. Design
```mermaid
flowchart TD
    Client["Client"] -- "WebSocket" --> GW["Chat Gateway<br/>(stateless, LB'd)"]
    GW --> MS["Message Svc"]
    GW --> PS["Presence"]
    GW --> Media["Media Svc (S3+CDN)"]
    MS --> K["Kafka<br/>(keyed by conv_id → ordered)"]
    PS --> R["Redis (presence)"]
    K --> Store["Store<br/>(Cassandra / sharded PG)"]
```

**Key decisions:**
- **Realtime:** WebSockets (persistent connection) or long-polling fallback
- **Ordering:** Kafka keyed by `conversation_id` → all messages in a chat hit one partition → ordered
- **Storage:** append-only, partition by conversation; hot recent + cold archive tier
- **Delivery:** at-least-once + idempotent store (dedup by message ID)
- **Presence:** Redis per-user TTL heartbeat (30s)
- **Read receipts:** async update events, not on the message path
- **Offline push:** device token → push service (APNs/FCM) when user is offline

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Exactly-once? | Effectively-once: dedup table keyed by (sender, client_msg_id) |
| Message ordering across devices? | Per-conversation sequence numbers from the store; clients sort by (seq, ts) |
| Group chat fan-out? | Copy-on-write per member (small groups) or membership-index read pattern (large) |
| Reconnecting client? | Resend from last acked offset (idempotent resend) |
| Presence scale? | Shard Redis by user; TTL heartbeats; "last seen" persisted |

---

## Rate Limiter

### 1. Clarify
- Limit per user/IP: e.g., 100 req/min, 10k/day
- Must add < 1ms overhead, must not fail open (drop over-limit)
- Distributed: works across a fleet of API servers

### 2. Design
```mermaid
flowchart LR
    Req["Request"] --> GW["API Gateway / middleware"]
    GW --> RC["Redis (counter)"]
    RC -->|"allowed"| BE["backend"]
    RC -->|"over limit"| R429["429 + Retry-After"]
```

**Algorithm choice — sliding window counter (practical default):**
```
current window count × (elapsed / window) + next window count → weighted total
```
- Memory: 2 keys per user per limit — cheap
- Redis Lua script: atomic check-and-increment

**Token bucket** (alternative): allows bursts of size `capacity`, refills at `rate` — great for API bursts.

### 3. Config & rules
```
rules: { user:  { "100/min", "10k/day" },
         ip:    { "1000/min" },
         api:   { "/upload": "10/min" } }
```
- Rule store: config service / DB with cache; evaluated in the gateway
- Response: `429 Too Many Requests` + `Retry-After` header
- Headers on success: `X-RateLimit-Limit/Remaining/Reset`

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Redis down? | Fail closed (protect backend) with local token buckets as backup, or fail open for non-critical APIs — pick per API |
| Hot user key? | Shard counters; user-level limits are usually fine since one user = one key |
| 2× burst at window edges? | Fixed window has this; sliding window/counter fixes it |
| Multi-region? | Per-region counters + central reconciliation, or accept regional limits |

---

## Distributed Cache

### 1. Clarify
- 10 TB working set, 500k ops/s, 95% hit rate target
- Node failures must not evict everything; adding nodes must not trigger a stampede
- Data: product catalog + session data (read-heavy, TTL-tolerant)

### 2. Design
```mermaid
flowchart LR
    App["App servers"] --> CC["Cache cluster<br/>(consistent-hash ring)"]
    CC --> N1["Node 1<br/>(primary arc A, replica B)"]
    CC --> N2["Node 2<br/>(primary arc B, replica C)"]
    CC --> NN["Node N<br/>(primary arc N, ...)"]
```

Redis per node: LRU + volatile-TTL eviction · cluster replication

**Key decisions:**
- **Consistent hashing** with 100–200 virtual nodes per server → even distribution, 1/N remap on change
- **Replication:** each key's primary node also stores a replica of the previous node's arc → node loss = replica serves
- **Cache-aside + TTL** (staleness bounded by TTL)
- **Hot-key handling:** local in-instance LRU cache for the top-100 hottest keys; replicate hot keys across nodes

### 3. Failure scenarios
| Scenario | Behavior |
|----------|----------|
| Node dies | Its replica node promotes; ring repairs; DB absorbs brief extra load |
| Add node | Only 1/N of keys move (no global invalidation) |
| Cache empty (cold start) | DB takes full load — mitigate: pre-warm hot keys, DB replicas, circuit breaker |
| Hot key | Replicated copies + local caches absorb reads |

---

## Notification System

### 1. Clarify
- 10M DAU; push (mobile), email, SMS, in-app
- 1B notifications/day; delivery within seconds for push, minutes for email
- Templates + preferences + quiet hours + retries

### 2. Estimate
```
1B/day ÷ 86,400 ≈ 12k notifications/s (peak 30k/s)
Email: 100M/day → 100MB+/day text, but attachments/HTML → GBs
Push: via APNs/FCM (their capacity — we just need fan-out)
```

### 3. Design
```mermaid
flowchart TD
    E["Event (post liked, follow)"] --> NS["Notification Svc<br/>(dedup, preference filter, template render, quiet hours)"]
    NS --> K["Kafka (per channel)"]
    K --> PW["Push workers"]
    K --> EW["Email workers"]
    K --> SW["SMS workers"]
    PW --> AP["APNs/FCM"]
    EW --> SES["SES/SendGrid"]
    SW --> TW["Twilio"]
    AP --> DS["Delivery status"]
    SES --> DS
    TW --> DS
    DS --> DLQ["DLQ + retry + status store"]
```

**Key decisions:**
- **Template rendering** — `Hello {{name}}` with per-channel variants
- **Preferences** — per-user channel opt-outs, quiet hours, frequency caps (checked before enqueue)
- **Dedup** — "someone liked your post" should aggregate: 50 likes → 1 notification
- **Retries** — exponential backoff per channel, max N, then DLQ
- **Status tracking** — `created → queued → sent → delivered/read` in the status store

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Batching? | Group per channel (email digests hourly; push immediate) |
| Mobile offline? | Store last-seen device; push when token active; in-app fallback |
| Rate limits from APNs/FCM? | Per-app throttling; queues with smooth-out workers |
| Read/open tracking? | Client events → analytics stream (not on the send path) |

---

## Video Streaming Platform

### 1. Clarify
- 10M DAU, 200M min/day watched, 1M uploads/day
- Start playback < 3s, 1080p max, global audience, mobile + desktop

### 2. Estimate
```
Watch:   200M min × 2 Mbps avg ≈ 3 GB/hr per stream
         → ~10 PB/day served from CDN (this is why CDN is non-negotiable)
Uploads: 1M/day × 50 MB avg = 50 TB/day raw ingest
```

### 3. Design
```mermaid
flowchart TD
    Up["Upload: presigned URL"] --> S3R["S3 raw"] --> SQS["SQS"] --> TC["transcode workers (GPU)"]
    TC --> TR["Transcode → 360p..2160p HLS segments"] --> S3P["S3 processed"] --> CDN["CDN"]
    Play["Playback: CDN → HLS playlist → player<br/>(ABR, byte-range seek)"]
    Meta["Metadata: Postgres (title/duration/status) + ES (search)"]
    Ana["Analytics: watch events → Kafka → warehouse"]
```

**Key decisions:**
- **ABR (HLS/DASH):** segments at multiple bitrates — adaptive to network
- **Immutable segments** = perfectly cacheable; fingerprint + long TTL
- **Live:** prewarm edges (push) + origin shield; low-latency variants (LL-HLS)
- **Transcode queue:** GPU workers, DLQ + retry, fallback to original H.264

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Video goes viral? | Segments cached at every edge — popularity absorbed globally |
| Seek latency? | Byte-range requests; prefetch segments around seek point |
| DRM/geo-restrictions? | Signed CDN URLs + edge token checks |
| Transcode failure? | DLQ + retry; serve original as fallback while re-processing |

---

## E-Commerce / Order System

### 1. Clarify
- 1M DAU, 100k orders/day peak (10k/s during sale events)
- Checkout: inventory reservation, payment, order state machine
- **Strong consistency** for inventory & payments; eventual for recommendations

### 2. Design
```mermaid
flowchart TD
    C["Client"] --> GW["API Gateway"] --> OS["Order Svc"] --> IS["Inventory Svc (Postgres, strong)"]
    OS --> OB["Outbox"] --> K["Kafka"] --> PS["Payment Svc (idempotent)"]
    PS --> LG["Ledger (append-only)"]
    OS -. "saga: compensate on failure" .-> IS
    OS -. "saga: compensate on failure" .-> PS
    GW --> N["Notification / email via events"]
```

**Key decisions:**
- **Inventory:** `UPDATE stock SET qty = qty - 1 WHERE id=? AND qty >= 1` — atomic decrement, no lost updates; optimistic concurrency
- **Idempotency:** order ID as idempotency key on payment — retries never double-charge
- **Saga** across order → inventory → payment → shipping with compensating actions
- **Outbox** for reliable order events (same DB txn writes event)
- **Cart:** Redis (fast, per-user) + periodic sync to DB

### 3. Failure handling
| Failure | Response |
|---------|----------|
| Out of stock | Atomic UPDATE returns 0 rows → reject order, no over-sell |
| Payment fails | Saga compensates: release inventory, cancel order |
| Payment retry | Same idempotency key → same result, no double charge |
| Checkout peak (flash sale) | Rate limit + queue; reserve inventory before payment |

---

## Search Autocomplete

### 1. Clarify
- 100M users; suggestions for top-10 queries per prefix
- p95 < 100ms, globally; data: search history + trending

### 2. Estimate
```
10B searches/day → 100M+ unique queries → top ~10M frequent
Suggestions served: ~1B/day → 12k/s reads (peak 30k/s)
Trie size: 10M queries × ~50 chars ≈ 500 MB–1 GB (fits in memory!)
```

### 3. Design
```mermaid
flowchart LR
    K["Search box keystroke"] --> SA["Suggest API"] --> CA["Cache (Redis)"] --> TS["Trie service<br/>(in-memory trie, replicated)"]
    SH["Search history"] --> KF["Kafka"] --> AG["Aggregator"] --> TB["Trie builder<br/>(rebuild periodically)"]
```

**Key decisions:**
- **Trie** with top-10 counts per node — O(prefix length) lookups; store in memory (fits)
- **Aggregation:** stream search events (Kafka), count queries in windows, produce top-K
- **Rebuild strategy:** rebuild the trie offline (MapReduce/Spark) every 15 min → hot swap; avoids live mutation races
- **Cache:** top prefixes in Redis (the tail of the distribution is long; cache the head)

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Ranking? | Frequency + recency + personalization (user history) |
| Prefix with no data? | Trie falls back to nearest prefix (suggest similar) |
| Personalization? | Second pass: user's own history merged with global |
| Misspellings? | Edit-distance within 2, n-gram index, or fuzzy match |
| Scale beyond one node? | Shard trie by first-2-chars prefix; query fan-out to 1–2 shards |

---

## Ride-Sharing / Geo-Spatial

### 1. Clarify
- 1M active riders/drivers; 10k rides/min peak
- Find nearby drivers (< 1km), match, ETA, realtime GPS updates
- Latency: driver discovery < 1s, location updates at 1–4 Hz

### 2. Estimate
```
GPS updates: 1M drivers × 1 update/4s = 250k writes/s (huge!)
Ride requests: 10k/min ≈ 170/s (peaks 5×)
Storage: 250k/s × 100B × 3600s ≈ 90 GB/hour raw GPS — downsample + TTL
```

### 3. Design — geo-indexing options
| Option | How | Use |
|--------|-----|-----|
| **Geohash** | Encode lat/lng → cell string (precision by length); index cell | Simple, range-queryable (Redis GEO / DB prefix scan) |
| **Quad-tree** | Recursive 4-way spatial partition; leaf = small cell | Dynamic density (adapts to city vs rural) |
| **Google S2 cells** | Hierarchical covering, better boundaries | What Uber uses |

```mermaid
flowchart LR
    GPS["Driver GPS"] --> GC["geohash cell"] --> RD["Redis (sorted set:<br/>cell → driver id + score = timestamp)"]
    RR["Ride request"] --> CC["compute covering cells (radius)"] --> QC["query cells"] --> D["drivers sorted by distance"]
```

**Key decisions:**
- **Matching:** drivers are a *supply* problem — the system must keep drivers available; match on proximity + status (accepting rides)
- **Real-time:** GPS ingest is a stream (Kafka) → geo-index updater
- **ETA:** distance × speed estimate from historical traffic + live
- **Geofencing:** fire zones/events; surge pricing via dynamic pricing engine

### 4. Deep dive
| Question | Answer |
|----------|--------|
| Driver heartbeat stops? | TTL in Redis → auto-remove from availability set (30s lease) |
| City-scale density? | Quad-tree/S2 adapts; cell size by density (downtown vs suburbs) |
| Matching fairness? | FIFO within zone + radius expansion (2km → 5km) |
| Cross-city drivers? | Driver not available for dispatch outside their active city cell set |

---

## Common Follow-Up Questions

### Q1. How do you choose between pushing and pulling for a feed?
Push gives O(1) reads and is the default; pull avoids the write amplification of celebrities with millions of followers. The hybrid — push for normal accounts, pull for high-follower accounts with cached post lists — is the standard industry answer.

### Q2. How do you handle exactly-once in a payment system?
Idempotency keys: every payment request carries an order ID; the payment service has a unique constraint and a state machine (pending → succeeded/failed). A retried request finds the existing record and returns the same result. Never at-most-once — that drops money; at-least-once + idempotency is the correct trade.

### Q3. What if the database is the bottleneck?
Ladder: query tuning/indexes → Redis cache → read replicas → partition → shard. In an interview always state the cheapest fix first and justify moving up the ladder — and mention that the cache/queue decisions earlier in the design exist precisely to protect the DB.

### Q4. How do you ensure high availability for the whole system?
Redundancy at every tier (LB pairs, stateless app fleet, DB replicas + failover), health checks and autoscaling, graceful degradation (serve stale cache when dependencies fail), and blast-radius control via service isolation and circuit breakers. Then verify with chaos testing.

### Q5. How do you size the system before designing?
QPS = users × actions ÷ 86,400 (peak × 2–3), storage = daily writes × record size × 365, bandwidth = data per request × QPS. These numbers decide everything: single DB vs shards, whether you need a queue, how big the Redis cluster must be.

---

## Quick Reference Card

```
CASE STUDY CHEAT SHEET
────────────────────────────────────────────────────────────
URL SHORTENER   base62(DB id) · cache redirects · 301
FEED            push for normal · pull for celebrities · merge
CHAT            WebSocket + Kafka per-conversation order
RATE LIMITER    Redis sliding-window · token bucket for bursts
DISTRIBUTED CACHE  consistent hashing + virtual nodes + replicas
NOTIFICATIONS   template + prefs + dedup + per-channel queues
VIDEO           ABR segments → CDN · transcode queue · presigned upload
ECOMMERCE       atomic stock · idempotent payment · saga · outbox
AUTOCOMPLETE    in-memory trie + top-K + offline rebuild
RIDE-SHARING    geohash/S2 + Redis sorted sets + TTL availability
ALWAYS REMEMBER  clarify → estimate → design → deep dive
                 (each case study = one reusable answer)
────────────────────────────────────────────────────────────
```
