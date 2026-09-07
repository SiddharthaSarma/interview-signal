# Caching — Interview Guide

## Table of Contents
1. [What is Caching?](#what-is-caching)
2. [Why Cache? (Latency Numbers)](#why-cache-latency-numbers)
3. [Cache Levels](#cache-levels)
4. [Cache Types](#cache-types)
5. [Caching Strategies](#caching-strategies)
6. [Cache Eviction Policies](#cache-eviction-policies)
7. [Cache Consistency](#cache-consistency)
8. [Cache Stampede (Thundering Herd)](#cache-stampede-thundering-herd)
9. [Distributed Caching](#distributed-caching)
10. [Hot Keys & Sharding](#hot-keys--sharding)
11. [Redis vs Memcached](#redis-vs-memcached)
12. [What to Cache](#what-to-cache)
13. [Interview Questions](#interview-questions)
14. [Quick Reference Card](#quick-reference-card)

---

## What is Caching?

A **cache** stores copies of frequently-accessed data in a faster storage tier so repeated requests never hit the slow source (database, disk, remote API). Caching exploits **locality**: a small fraction of data gets most of the reads (Pareto principle — often ~20% of keys serve ~80% of traffic).

```
            Fast tier                 Slow tier
Client ──▶  Cache (Redis)  ──miss──▶  Database (Postgres)
              │ hit (1–5 ms)          (10–50 ms + disk)
              ▼
          instant response
```

## Why Cache? (Latency Numbers)

| Operation | Latency |
|-----------|---------|
| In-memory cache (Redis) | 0.1–1 ms |
| SSD random read | ~150 µs |
| Network RTT same DC | ~0.5 ms |
| Postgres/MySQL simple query | 1–10 ms |
| Postgres/MySQL complex join | 10–100 ms |
| Remote API / cross-DC | 50–500 ms |

**A cache hit is 10–100× faster than a database query**, and it offloads the database: 1,000 QPS of reads becomes ~50 QPS of DB queries at a 95% hit rate.

---

## Cache Levels

| Level | Where | Example | Cache hit speed |
|-------|-------|---------|-----------------|
| **CPU cache** (L1/L2/L3) | Hardware | — | ~1 ns |
| **Browser cache** | Client device | HTTP cache, localStorage | 0 ms (no request) |
| **CDN** | Edge locations | Cloudflare, CloudFront | ~10–50 ms |
| **Reverse proxy / app cache** | In front of app | Nginx microcache, Varnish | ~1 ms |
| **In-memory cache** | App process or Redis | Redis, Memcached | ~0.1–1 ms |
| **Database cache** | Inside the DB | InnoDB buffer pool, query cache | ~1 ms |

**Interview pattern:** name 2–3 levels and pick one for the deep dive. "We cache at the CDN for static assets, Redis for API responses, and the DB's buffer pool does the rest."

---

## Cache Types

### 1. In-Memory Cache (local)
- Lives in the app process (e.g., a `Map`/`dict`, Caffeine, Guava)
- ✅ Fastest (no network), zero infra
- ❌ Per-instance — each server has its own copy; cache stampedes across fleet; lost on restart

### 2. Distributed Cache (remote)
- Separate service: Redis, Memcached
- ✅ Shared across all instances — one copy of hot data; survives app restarts
- ❌ Network hop per access; a cache service that must itself be HA

### 3. Embedded Cache (sidecar/off-heap)
- Runs in the same machine but outside the app heap (e.g., Hazelcast, EHCache)
- ✅ Faster than remote, still clusterable
- ❌ Complexity; consistency across nodes

### 4. HTTP / CDN Cache
- Caches full HTTP responses at the edge or in the browser
- ✅ Cheapest possible: zero origin traffic on hit
- ❌ Only works for cacheable content (GET, explicit headers)

| Type | Shared? | Latency | Complexity |
|------|---------|---------|------------|
| Local in-memory | No | Lowest | Lowest |
| Distributed (Redis) | Yes | Low | Medium |
| Embedded cluster | Yes | Low | Medium |
| CDN/browser | Yes (global) | Low–med | Medium (headers, invalidation) |

---

## Caching Strategies

### 1. Cache-Aside (Lazy Loading)
Application checks cache; on miss, reads DB and populates the cache.

```mermaid
flowchart TD
    R["Read"] --> C{"Cache HIT?"}
    C -- "yes → return" --> Done["Return"]
    C -- "miss" --> DB["Read DB"]
    DB --> W["Write result to cache with TTL"]
    W --> Done
```
- ✅ App controls what's cached; simple; resilient (cache loss just means more DB reads)
- ❌ First read is slow (miss); stale data until TTL expires

### 2. Write-Through
Write to cache **and** DB synchronously.

```mermaid
flowchart LR
    W["Write"] --> C["Cache (sync)"] --> D["DB (sync)"] --> A["ack"]
```
- ✅ Cache always fresh; no miss penalty on read
- ❌ Every write pays cache + DB latency; writes are slower; cache holds data that may never be read

### 3. Write-Behind (Write-Back)
Write to cache, then asynchronously flush to DB (batched).

```mermaid
flowchart LR
    W["Write"] --> C["Cache (fast ack)"] --> B["async batch"] --> D["DB"]
```
- ✅ Fastest writes; batches DB load; good for write-heavy counters
- ❌ **Data-loss window** if the cache dies before flushing; complexity (ordering, retries)

### 4. Read-Through
The cache itself loads from the DB on miss (the cache is the source the app talks to).

```mermaid
flowchart LR
    R["read"] --> C["cache"] -->|"miss: cache fetches from DB"| D["DB"]
    D --> S["stores + returns"]
```
- ✅ App logic is simpler; cache manages its own population
- ❌ Cache library must be implemented (or use Redis module / a caching gateway)

### Comparison
| Strategy | Read path | Write path | Staleness | Data-loss risk |
|----------|-----------|-----------|-----------|----------------|
| Cache-aside | Miss → app loads | App invalidates cache | TTL-bound | None (DB is source) |
| Read-through | Cache self-loads | Cache invalidated | TTL-bound | None |
| Write-through | Always fresh | Sync cache+DB | None | None |
| Write-behind | Fresh until flush | Async to DB | None* | **Yes — cache crash** |

**Interview answer:** "For most read-heavy systems I start with **cache-aside**: the app is in control, the DB remains the source of truth, and a cache failure degrades to 'just DB reads.' I add write-behind only where write latency matters more than a small data-loss window."

---

## Cache Eviction Policies

When the cache is full, something must leave:

| Policy | Rule | Use case |
|--------|------|----------|
| **LRU** (Least Recently Used) | Evict the least recently accessed | General-purpose default (Redis `allkeys-lru`) |
| **LFU** (Least Frequently Used) | Evict the least frequently accessed | Hot-key workloads (viral content) |
| **FIFO** | Evict the oldest inserted | Streaming/queue-like data |
| **TTL-based** | Evict after a fixed age | Time-sensitive data (sessions, OTPs) |
| **Random** | Evict at random | Cheap, rarely the right answer |
| **Size-based** | Evict largest items | Memory-constrained caching of large blobs |

**Reality:** production caches combine policies — e.g., Redis with `maxmemory-policy volatile-lru` (LRU among keys that have a TTL). Interviewers like to hear: *"LRU for hot data, TTL for freshness, and LFU if we know a small set of keys dominates traffic."*

### Code Implementations

The four policies worth knowing how to implement — **LRU** (the classic), **LFU** (the harder variant), **TTL** (lazy expiration), and **FIFO** (simplest).

### 1. LRU Cache — O(1) get/put

**Mechanism:** hash map for O(1) lookup + ordered structure (doubly linked list / ordered map) where the **least recently used** key sits at the eviction end.

**Python**
```python
from collections import OrderedDict

class LRUCache:
    """O(1) get/put — evicts the least recently used key."""
    def __init__(self, capacity):
        self.capacity = capacity
        self.cache = OrderedDict()

    def get(self, key):
        if key not in self.cache:
            return -1
        self.cache.move_to_end(key)   # mark as most recently used
        return self.cache[key]

    def put(self, key, value):
        if key in self.cache:
            self.cache.move_to_end(key)
        self.cache[key] = value
        if len(self.cache) > self.capacity:
            self.cache.popitem(last=False)   # evict the LRU key
```

**C++**
```cpp
#include <list>
#include <unordered_map>

class LRUCache {
public:
    LRUCache(int capacity) : capacity(capacity) {}

    int get(int key) {
        auto it = cache.find(key);
        if (it == cache.end()) return -1;
        order.splice(order.begin(), order, it->second);  // move to front (MRU)
        return it->second->second;
    }

    void put(int key, int value) {
        auto it = cache.find(key);
        if (it != cache.end()) {
            it->second->second = value;
            order.splice(order.begin(), order, it->second);
            return;
        }
        if (cache.size() == capacity) {
            cache.erase(order.back().first);  // evict LRU (back)
            order.pop_back();
        }
        order.emplace_front(key, value);
        cache[key] = order.begin();
    }

private:
    int capacity;
    list<pair<int, int>> order;  // front = MRU, back = LRU
    unordered_map<int, list<pair<int, int>>::iterator> cache;
};
```

**TypeScript**
```typescript
class LRUCache {
    private capacity: number;
    private map = new Map<number, number>();  // insertion order = recency

    constructor(capacity: number) {
        this.capacity = capacity;
    }

    get(key: number): number {
        if (!this.map.has(key)) return -1;
        const value = this.map.get(key)!;
        this.map.delete(key);
        this.map.set(key, value);  // re-insert = mark most recently used
        return value;
    }

    put(key: number, value: number): void {
        if (this.map.has(key)) this.map.delete(key);
        this.map.set(key, value);
        if (this.map.size > this.capacity) {
            const lru = this.map.keys().next().value!;  // first inserted = LRU
            this.map.delete(lru);
        }
    }
}
```

### 2. LFU Cache — O(1) get/put

**Mechanism:** hash map key → (value, frequency) + frequency buckets. Evict the **least frequently used** key; ties broken by LRU within that frequency.

**Python**
```python
from collections import defaultdict, OrderedDict

class LFUCache:
    """O(1) get/put — evicts least frequently used; ties → LRU."""
    def __init__(self, capacity):
        self.capacity = capacity
        self.key_to_node = {}                            # key -> (value, freq)
        self.freq_to_keys = defaultdict(OrderedDict)     # freq -> ordered keys
        self.min_freq = 0

    def _touch(self, key):
        value, freq = self.key_to_node[key]
        del self.freq_to_keys[freq][key]
        if not self.freq_to_keys[freq]:
            del self.freq_to_keys[freq]
            if self.min_freq == freq:
                self.min_freq += 1
        freq += 1
        self.key_to_node[key] = (value, freq)
        self.freq_to_keys[freq][key] = None

    def get(self, key):
        if key not in self.key_to_node:
            return -1
        self._touch(key)
        return self.key_to_node[key][0]

    def put(self, key, value):
        if self.capacity == 0:
            return
        if key in self.key_to_node:
            self.key_to_node[key] = (value, self.key_to_node[key][1])
            self._touch(key)
            return
        if len(self.key_to_node) >= self.capacity:
            victim, _ = self.freq_to_keys[self.min_freq].popitem(last=False)
            del self.key_to_node[victim]
        self.key_to_node[key] = (value, 1)
        self.freq_to_keys[1][key] = None
        self.min_freq = 1
```

**C++**
```cpp
#include <list>
#include <unordered_map>

class LFUCache {
public:
    LFUCache(int capacity) : capacity(capacity) {}

    int get(int key) {
        if (!keyToNode.count(key)) return -1;
        touch(key);
        return keyToNode[key].first;
    }

    void put(int key, int value) {
        if (capacity == 0) return;
        if (keyToNode.count(key)) {
            keyToNode[key].first = value;
            touch(key);
            return;
        }
        if (keyToNode.size() == capacity) {
            int victim = freqToList[minFreq].back();  // LRU of min-freq bucket
            eraseKey(victim);
        }
        keyToNode[key] = {value, 1};
        freqToList[1].push_front(key);
        keyToIter[key] = freqToList[1].begin();
        minFreq = 1;
    }

private:
    int capacity;
    int minFreq = 0;
    unordered_map<int, pair<int, int>> keyToNode;   // key -> (value, freq)
    unordered_map<int, list<int>> freqToList;       // freq -> keys
    unordered_map<int, list<int>::iterator> keyToIter;

    void touch(int key) {
        int freq = keyToNode[key].second;
        freqToList[freq].erase(keyToIter[key]);
        if (freqToList[freq].empty()) {
            freqToList.erase(freq);
            if (minFreq == freq) minFreq++;
        }
        keyToNode[key].second = ++freq;
        freqToList[freq].push_front(key);
        keyToIter[key] = freqToList[freq].begin();
    }

    void eraseKey(int key) {
        int freq = keyToNode[key].second;
        freqToList[freq].erase(keyToIter[key]);
        if (freqToList[freq].empty()) {
            freqToList.erase(freq);
            if (minFreq == freq) minFreq++;
        }
        keyToNode.erase(key);
        keyToIter.erase(key);
    }
};
```

**TypeScript**
```typescript
class LFUCache {
    private capacity: number;
    private minFreq = 0;
    private keyToNode = new Map<number, [number, number]>();  // key -> [value, freq]
    private freqToKeys = new Map<number, Set<number>>();      // freq -> keys

    constructor(capacity: number) {
        this.capacity = capacity;
    }

    private touch(key: number): void {
        const [value, freq] = this.keyToNode.get(key)!;
        this.freqToKeys.get(freq)!.delete(key);
        if (this.freqToKeys.get(freq)!.size === 0) {
            this.freqToKeys.delete(freq);
            if (this.minFreq === freq) this.minFreq++;
        }
        const newFreq = freq + 1;
        this.keyToNode.set(key, [value, newFreq]);
        if (!this.freqToKeys.has(newFreq)) this.freqToKeys.set(newFreq, new Set());
        this.freqToKeys.get(newFreq)!.add(key);
    }

    get(key: number): number {
        if (!this.keyToNode.has(key)) return -1;
        this.touch(key);
        return this.keyToNode.get(key)![0];
    }

    put(key: number, value: number): void {
        if (this.capacity === 0) return;
        if (this.keyToNode.has(key)) {
            const [, freq] = this.keyToNode.get(key)!;
            this.keyToNode.set(key, [value, freq]);
            this.touch(key);
            return;
        }
        if (this.keyToNode.size >= this.capacity) {
            const victim = this.freqToKeys.get(this.minFreq)!.values().next().value!;
            this.freqToKeys.get(this.minFreq)!.delete(victim);
            if (this.freqToKeys.get(this.minFreq)!.size === 0) {
                this.freqToKeys.delete(this.minFreq);
            }
            this.keyToNode.delete(victim);
        }
        this.keyToNode.set(key, [value, 1]);
        if (!this.freqToKeys.has(1)) this.freqToKeys.set(1, new Set());
        this.freqToKeys.get(1)!.add(key);
        this.minFreq = 1;
    }
}
```

### 3. TTL Cache — lazy expiration

**Mechanism:** each entry stores an expiry timestamp. `get` checks expiry (lazy eviction); `cleanup` sweeps expired entries periodically.

**Python**
```python
import time

class TTLCache:
    """Lazy-expiring cache — entries expire after ttl seconds."""
    def __init__(self, ttl_seconds):
        self.ttl = ttl_seconds
        self.cache = {}  # key -> (value, expires_at)

    def get(self, key):
        entry = self.cache.get(key)
        if entry is None:
            return None
        value, expires_at = entry
        if time.time() > expires_at:
            del self.cache[key]
            return None
        return value

    def put(self, key, value):
        self.cache[key] = (value, time.time() + self.ttl)

    def cleanup(self):
        now = time.time()
        for key in [k for k, (_, exp) in self.cache.items() if now > exp]:
            del self.cache[key]
```

**C++**
```cpp
#include <unordered_map>
#include <chrono>

class TTLCache {
public:
    TTLCache(int ttlSeconds) : ttl(ttlSeconds) {}

    int get(int key) {
        auto it = cache.find(key);
        if (it == cache.end()) return -1;
        if (chrono::steady_clock::now() > it->second.second) {
            cache.erase(it);
            return -1;
        }
        return it->second.first;
    }

    void put(int key, int value) {
        auto expires = chrono::steady_clock::now() + chrono::seconds(ttl);
        cache[key] = {value, expires};
    }

private:
    int ttl;
    unordered_map<int, pair<int, chrono::steady_clock::time_point>> cache;
};
```

**TypeScript**
```typescript
class TTLCache {
    private ttl: number;
    private cache = new Map<number, [number, number]>();  // key -> [value, expiresAt]

    constructor(ttlSeconds: number) {
        this.ttl = ttlSeconds;
    }

    get(key: number): number {
        const entry = this.cache.get(key);
        if (!entry) return -1;
        const [value, expiresAt] = entry;
        if (Date.now() > expiresAt) {
            this.cache.delete(key);
            return -1;
        }
        return value;
    }

    put(key: number, value: number): void {
        this.cache.set(key, [value, Date.now() + this.ttl * 1000]);
    }
}
```

### 4. FIFO Cache — O(1) get/put

**Mechanism:** a queue of keys + hash map. Evicts the **oldest inserted** key regardless of access (unlike LRU, a `get` doesn't refresh anything).

**Python**
```python
from collections import deque

class FIFOCache:
    """Evicts the oldest inserted key (insertion order, not access order)."""
    def __init__(self, capacity):
        self.capacity = capacity
        self.cache = {}
        self.order = deque()

    def get(self, key):
        return self.cache.get(key, -1)   # get does NOT refresh order

    def put(self, key, value):
        if key not in self.cache:
            if len(self.cache) >= self.capacity:
                oldest = self.order.popleft()
                del self.cache[oldest]
            self.order.append(key)
        self.cache[key] = value
```

**C++**
```cpp
#include <queue>
#include <unordered_map>

class FIFOCache {
public:
    FIFOCache(int capacity) : capacity(capacity) {}

    int get(int key) {
        auto it = cache.find(key);
        return it == cache.end() ? -1 : it->second;
    }

    void put(int key, int value) {
        if (!cache.count(key)) {
            if (cache.size() >= capacity) {
                int oldest = order.front();
                order.pop();
                cache.erase(oldest);
            }
            order.push(key);
        }
        cache[key] = value;
    }

private:
    int capacity;
    queue<int> order;
    unordered_map<int, int> cache;
};
```

**TypeScript**
```typescript
class FIFOCache {
    private capacity: number;
    private cache = new Map<number, number>();  // insertion order preserved

    constructor(capacity: number) {
        this.capacity = capacity;
    }

    get(key: number): number {
        return this.cache.get(key) ?? -1;  // get does NOT refresh order
    }

    put(key: number, value: number): void {
        if (!this.cache.has(key) && this.cache.size >= this.capacity) {
            const oldest = this.cache.keys().next().value!;
            this.cache.delete(oldest);
        }
        this.cache.set(key, value);
    }
}
```

### Eviction policy comparison

| Policy | Eviction trigger | get() refreshes? | Complexity | Best for |
|--------|------------------|------------------|------------|----------|
| **LRU** | Least recently used | ✅ (moves to MRU) | O(1) | General default |
| **LFU** | Least frequently used (ties → LRU) | ✅ (increments freq) | O(1) | Hot-key / skewed workloads |
| **TTL** | Fixed age | ❌ | O(1) | Sessions, OTPs, time-sensitive |
| **FIFO** | Oldest inserted | ❌ | O(1) | Streaming, queue-like data |

---

## Cache Consistency

Keeping cache and DB in sync is the classic hard problem.

### Invalidation Approaches

| Approach | How | Staleness window |
|----------|-----|------------------|
| **TTL** | Every key expires after N seconds | Up to N seconds |
| **Delete on write** | Write to DB, then delete the cache key | Sub-millisecond to seconds (race) |
| **Version/versioned keys** | `user:123:v42` — reads pin the version they got | Until clients re-fetch |
| **Change Data Capture (CDC)** | DB binlog → stream → cache update | Seconds (async) |
| **Message queue invalidation** | Write → queue → consumers invalidate cache | Seconds (async) |

### The Read-Miss Race (classic bug)
```mermaid
sequenceDiagram
    participant A as Thread A (reader)
    participant Cache as Cache
    participant DB as DB
    participant B as Thread B (writer)
    A->>Cache: cache MISS
    A->>DB: read DB (old value)
    B->>DB: write new value
    B->>Cache: delete cache
    A->>Cache: write OLD value ← cache now stale forever!
```
**Fix:** set a short TTL on every write-through (bounds the damage), use versioned keys, or serialize per-key operations (single-writer, double-checked locking with a lock per key).

### The Write Order Question
*"Should I update the cache or delete it after a DB write?"*
**Delete is safer than update.** Updating requires computing the new cached value (which may involve joins/derivation) and races with concurrent readers. Deleting lets the next read lazily rebuild — at the cost of one extra DB hit. Most teams default to **delete on write + TTL** as a safety net.

---

## Cache Stampede (Thundering Herd)

**Problem:** a hot key expires; thousands of concurrent requests all see a miss and all hammer the DB at once.

```mermaid
flowchart LR
    R1["request 1"] --> DB["DB (expensive)"]
    R2["request 2"] --> DB
    RN["request N"] --> DB
    subgraph Miss["cache miss on key K"]
        R1
        R2
        RN
    end
    DB -. "N× the DB load" .-> X["😱"]
```

**Fixes:**
1. **Locking / single-flight** — only one request rebuilds the key; others wait for it
2. **Early expiration + background refresh** — refresh when TTL is 10% from expiry, not after
3. **Randomized TTL** — `TTL = base + rand(0..30s)` so keys don't expire in unison
4. **Write-through warmup** — precompute hot keys (leaderboards, trending) on a schedule
5. **Circuit breaker** — if DB is struggling, serve stale cache while refreshing

```mermaid
sequenceDiagram
    participant R1 as request 1
    participant R2N as requests 2..N
    participant Lock as lock
    participant Cache as cache
    participant DB as DB
    R1->>Lock: acquires lock
    R1->>DB: rebuilds K
    R1->>Cache: fills cache
    R1->>Lock: releases
    R2N->>Lock: "K is being rebuilt" → wait
    R2N->>Cache: served from cache
```

---

## Distributed Caching

When the cache data set doesn't fit one node:

### Sharding / Partitioning
Split keys across cache nodes:

```
key_hash → ring/shard → node
```

### Replication
Each key lives on 2+ nodes (primary + replica) for HA.

| Aspect | Sharded only | Sharded + replicated |
|--------|--------------|----------------------|
| Capacity | Scales with nodes | Scales with nodes |
| Node loss | Lose 1/N of cache (cold misses) | Replica serves; no cold misses |
| Consistency | — | Replica lag; failover race |
| Complexity | Low | Medium |

### Cache-as-a-Service (CaaS)
Redis Cluster / AWS ElastiCache / GCP Memorystore:
- Managed failover, patching, monitoring
- You define the eviction policy and key design

**Interview note:** a sharded cache with **consistent hashing** is the standard answer — adding nodes remaps only a small fraction of keys (see [Load Balancing → Consistent Hashing](hld-load-balancing.md)).

---

## Hot Keys & Sharding

**Hot key problem:** one key (a celebrity's profile, a viral video) receives 100× the traffic of other keys — the node holding it becomes a hotspot while others idle.

```mermaid
flowchart TD
    subgraph Without["Without fix"]
        K1["K1 (HOT!)"] 
        I1["idle"] 
        I2["idle"]
    end
    subgraph With["With hot-key replication"]
        K1A["K1a"] 
        K1B["K1b"] 
        K1C["K1c"]
        K1A --- K1B --- K1C
        Reads["reads spread across K1a/b/c"]
    end
    Without --> With
```

**Mitigations:**
1. **Replicate hot keys** — keep N copies (`user:123:1..3`), read one at random
2. **Local caches** — hot keys also cached in each app instance (LRU), so most reads never reach Redis
3. **Spill to CDN/edge** — for viral static content
4. **Adaptive sharding** — detect hot keys and split their shard

---

## Redis vs Memcached

| Feature | Redis | Memcached |
|---------|-------|-----------|
| Data structures | Strings, hashes, lists, sets, sorted sets, streams, geospatial | Strings only |
| Persistence | RDB snapshots + AOF | None (pure cache) |
| Replication | Built-in (replicas, sentinel, cluster) | Client-side (twemproxy/ElastiCache) |
| Eviction | 8+ policies | LRU only |
| Atomic ops | INCR, LPUSH, transactions, Lua | Basic CAS |
| Pub/Sub & streams | Yes | No |
| Use case | Cache + queues + rate limiting + leaderboards | Simple high-throughput cache |
| Memory efficiency | Slightly higher overhead | Very efficient for plain values |

**Decision rule:** "Use **Redis** when you need data structures, atomicity, or durability (rate limiting, leaderboards, pub/sub, queues). Use **Memcached** when you need the simplest possible high-throughput KV cache with no persistence."

---

## What to Cache

### Good cache candidates
- **Read-heavy, write-light data** (product catalogs, user profiles, config)
- **Expensive computations** (complex joins, aggregations, ML scores)
- **Hot objects** (celebrity profiles, viral posts, trending items)
- **Session data** (JWT-adjacent server-side sessions)
- **Static/derived assets** (thumbnails, rendered templates)
- **Rate-limit counters** (Redis INCR)

### Bad cache candidates
- Frequently mutated data (live inventory counts — better: optimistic locking in DB)
- Highly user-specific one-off reads (rarely hit twice)
- Large blobs that explode memory (tier to object storage + CDN instead)
- Data where freshness is legally/contractually required (pricing, balances)

### Golden cache question
> *"What's the read-to-write ratio, and how stale can reads be?"*
> Read-heavy + tolerant of staleness → aggressive caching. Write-heavy or strict-freshness → minimal caching.

---

## Interview Questions

### Q1. Walk me through the cache-aside pattern.
On a read: check the cache; on a hit return it; on a miss read the database, write the value into the cache with a TTL, and return it. On a write: update the database and delete (or update) the cache key. The database remains the source of truth; the app controls what gets cached.

### Q2. What are the trade-offs of each caching strategy?
Cache-aside is simple and resilient but has miss latency and staleness. Read-through moves population logic into the cache layer. Write-through keeps the cache always fresh but slows writes. Write-behind gives fast, batched writes but risks losing unflushed data if the cache crashes. In practice I choose cache-aside for reads and selectively add write-behind only where write latency dominates.

### Q3. How do you keep the cache consistent with the database?
Delete-on-write invalidation plus a TTL safety net. For stronger guarantees, versioned keys or CDC from the DB log. The hard case is the read-miss race — mitigate with per-key locking, short TTLs on rebuild, or single-flight. For systems tolerant of staleness, TTL alone is often enough.

### Q4. What is a cache stampede and how do you prevent it?
When a hot key expires and every concurrent request misses and hits the DB. Prevention: single-flight/locking so one request rebuilds, early-expiration background refresh, randomized TTLs, pre-warming hot keys, or serving stale-while-revalidate.

### Q5. How would you design a cache for 100 TB of data on nodes with 64 GB each?
Shard across ~2,000+ nodes (100 TB / 64 GB, with headroom), using consistent hashing so node churn only remaps a small arc. Add replication per shard for HA. If reads are skewed, handle hot keys via local instance caches and hot-key replication. Tier the data: hot data in Redis, warm in SSDs (e.g., a cache like Couchbase or a disk-backed cache), cold in object storage.

### Q6. What happens if the cache goes down?
With cache-aside, the app falls back to the database — availability is preserved, but DB load spikes to full traffic, so you need DB capacity headroom or a degraded-mode response. A stampede can follow when the cache returns. Mitigations: DB read replicas, circuit breakers, graceful degradation to stale cached HTML, and pre-warming the cache on recovery.

### Q7. When would you NOT use a cache?
When data is written far more than read (cache churn), when reads must always be perfectly fresh (transactional balances), when memory cost outweighs DB-read cost, or when adding a cache introduces consistency bugs worse than the latency you save. Also avoid caching where legal/financial correctness requires the source of truth on every read.

### Q8. How do you decide TTL values?
Start from the staleness requirement: if users accept 60-second-old data, TTL ≤ 60s. Then consider the miss cost — expensive rebuilds get longer TTLs, cheap rebuilds get shorter ones. Add randomized jitter (±10–30%) to avoid synchronized expiration, and monitor the hit rate: if it drops, your TTLs are too short or your keys are poorly chosen.

---

## Quick Reference Card

```
CACHING CHEAT SHEET
────────────────────────────────────────────────────────────
WHERE:       browser → CDN → reverse proxy → app → Redis → DB
PATTERNS:    cache-aside (default) · read-through · write-through
             write-behind (fast writes, data-loss risk)
EVICTION:    LRU default · LFU for hot keys · TTL for freshness
CONSISTENCY: delete-on-write + TTL · versioned keys · CDC
DANGERS:     stampede (lock/single-flight, jittered TTL)
             hot keys (replicate, local cache) · race (delete not update)
CHOICE:      Redis (structures, atomic ops) vs Memcached (simple KV)
ALWAYS ASK:  read:write ratio? how stale can reads be?
────────────────────────────────────────────────────────────
```
