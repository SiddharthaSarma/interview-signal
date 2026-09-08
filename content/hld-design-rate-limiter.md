# Real-World Design: Distributed Rate Limiter (Cloudflare / Stripe)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: Deep Dive into 5 Rate Limiting Algorithms](#step-2-deep-dive-into-5-rate-limiting-algorithms)
4. [Step 3: Centralized vs Distributed Architecture](#step-3-centralized-vs-distributed-architecture)
5. [Step 4: End-to-End System Architecture](#step-4-end-to-end-system-architecture)
6. [Step 5: Redis Implementation via Atomic Lua Scripting](#step-5-redis-implementation-via-atomic-lua-scripting)
7. [Step 6: High Availability, Failures & Edge Cases](#step-6-high-availability-failures--edge-cases)
8. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a distributed rate-limiting tier capable of protecting services from volumetric DDoS attacks, brute-force login attempts, scraping bots, and abusive clients across a fleet of thousands of edge servers. The system must enforce quotas based on IP addresses, authenticated User IDs, or API keys with sub-millisecond overhead.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **Accurate Quota Enforcement**: Block requests that exceed defined limits (e.g., 100 requests per minute per user).
2. **Flexible Granularity**: Rate limit by IP address, authenticated User ID, API Key, or specific HTTP path (`/checkout`).
3. **Informative Client Headers**: Provide standard RFC rate-limiting headers:
   - `X-RateLimit-Limit`: Maximum requests allowed in the window.
   - `X-RateLimit-Remaining`: Remaining allowance.
   - `X-RateLimit-Reset`: Unix timestamp when the window resets.
   - `HTTP 429 Too Many Requests` + `Retry-After: 30` when blocked.

### Non-Functional Requirements
1. **Ultra-Low Latency**: The rate check sits on the critical path of 100% of requests; latency overhead must be $< 1\text{ms}$.
2. **Distributed & Scalable**: Must operate reliably across multi-node API gateways without race condition inaccuracies.
3. **Fault Tolerance**: If the rate-limiting infrastructure experiences degraded performance, decide between **Fail-Open** vs **Fail-Closed**.

---

## Step 2: Deep Dive into 5 Rate Limiting Algorithms

Interviewers expect candidates to compare these five core algorithms:

```mermaid
flowchart LR
    A1["1. Token Bucket"] --- A2["2. Leaky Bucket"]
    A2 --- A3["3. Fixed Window Counter"]
    A3 --- A4["4. Sliding Window Log"]
    A4 --- A5["5. Sliding Window Counter"]
```

| Algorithm | How it Works | Pros | Cons | Best For |
|---|---|---|---|---|
| **1. Token Bucket** | Tokens added to bucket at constant rate $R$ up to capacity $C$. Request consumes 1 token. | Allows bursts of traffic up to capacity $C$; memory efficient ($O(1)$). | Hard to tune refill rate and capacity parameters. | General API rate limiting (Amazon, Stripe). |
| **2. Leaky Bucket** | Requests enter FIFO queue; processed at a smooth constant rate. Excess drops. | Smooths out traffic bursts; predictable downstream load. | Bursts of legitimate requests can be dropped if queue fills. | E-commerce checkout, payment processing. |
| **3. Fixed Window Counter** | Divides timeline into fixed 1-minute blocks. Increments counter. | Extremely low memory (1 counter per key). | **Boundary Burst Problem**: $2\times$ quota can pass at the window boundary (e.g., 100 at 00:59 and 100 at 01:01). | Low-criticality APIs. |
| **4. Sliding Window Log** | Keeps timestamps of all requests in a sorted set (Redis ZSET). Deletes entries older than `now - window`. | Mathematically 100% accurate; no boundary burst anomalies. | High memory consumption ($O(N)$ entries per user). Expensive cleanup. | High-security endpoints (Login, password reset). |
| **5. Sliding Window Counter (Industry Favorite)** | Weighted sum of previous window and current window count: $\text{Count} = \text{Current} + \text{Previous} \times (1 - \text{elapsed percentage})$. | Memory efficient ($O(1)$ memory); smooths boundary spikes with $< 0.1\%$ error. | Assumes uniform request distribution in the previous window. | **Standard Cloudflare / Kong production choice**. |

---

## Step 3: Centralized vs Distributed Architecture

```mermaid
flowchart TD
    subgraph Centralized["Option A: Centralized Redis Cluster"]
        GW1["Gateway 1"] --> RedisCluster[("Central Redis Cluster")]
        GW2["Gateway 2"] --> RedisCluster
        GW3["Gateway 3"] --> RedisCluster
    end

    subgraph Hybrid["Option B: Hybrid In-Memory + Redis (High Scale)"]
        GWA["Gateway A (Local Token Cache)"] <--> RedisGlobal[("Global Redis Master")]
        GWB["Gateway B (Local Token Cache)"] <--> RedisGlobal
    end
```

### 1. Pure Centralized Redis
- Every gateway node queries a shared Redis Cluster using an atomic Lua script.
- **Pros**: Perfectly synchronized counters across all gateways.
- **Cons**: Adds a network round-trip (~0.5ms) on every incoming request.

### 2. Hybrid In-Memory Token Allocation (High-Performance)
- Gateways pre-allocate a batch of tokens from Redis (e.g., Gateway 1 grabs 20 tokens for `user_42`).
- The gateway satisfies the next 20 requests entirely in local RAM ($0.01\text{ms}$).
- Once depleted, it requests another batch from Redis.
- **Pros**: Dramatically slashes network calls to Redis by 95%.

---

## Step 4: End-to-End System Architecture

```mermaid
flowchart TD
    Client["Client Request"] --> LB["Global Edge Load Balancer"]
    LB --> GW["API Gateway / Envoy Fleet"]

    subgraph RateLimitingTier["Rate Limiting Subsystem"]
        GW --> RL_Filter["Rate Limiter Middleware"]
        RL_Filter <--> RedisCluster[("Redis Cluster (Primary + Replicas)")]
        RL_Filter <--> RuleConfig["Rules Engine (S3 / DynamoDB)"]
    end

    RL_Filter -->|"Quota Exceeded"| Resp429["429 Too Many Requests (Retry-After)"]
    RL_Filter -->|"Allowed"| Backend["Downstream Microservices"]
```

---

## Step 5: Redis Implementation via Atomic Lua Scripting

If multiple requests arrive concurrently, a naive `GET counter` followed by `INCR counter` causes **race conditions** (two requests both read `99` and both think they are under the `100` limit).

Using an **atomic Redis Lua script** guarantees that the check-and-increment executes in a single isolated operation:

```lua
-- KEYS[1]: Rate limit key (e.g., "ratelimit:user_42:1m")
-- ARGV[1]: Limit (e.g., 100)
-- ARGV[2]: Window size in seconds (e.g., 60)

local current = redis.call('INCR', KEYS[1])

if current == 1 then
    -- First request in window: set TTL
    redis.call('EXPIRE', KEYS[1], ARGV[2])
end

if current > tonumber(ARGV[1]) then
    -- Over limit: return 0 (rejected)
    return {0, current}
else
    -- Allowed: return 1 (success)
    return {1, current}
end
```

---

## Step 6: High Availability, Failures & Edge Cases

### 1. What happens if the Redis Rate-Limiter dies?
- **Fail-Open (Recommended for general traffic)**: If Redis fails or times out ($> 5\text{ms}$), log an emergency warning and **allow the request through**. It is far better to risk a brief server spike than to accidentally block 100% of paying customers.
- **Fail-Closed (For high-risk endpoints)**: On payment routes (`/api/v1/charge`) or authentication routes (`/login`), strictly reject requests if rate-limiting state cannot be verified.

### 2. Multi-Region Replication & Synchronization
If an enterprise customer has operations in both US-East and EU-West:
- Transmitting rate-limit counters across the Atlantic Ocean takes 80ms!
- **Solution**: Enforce **per-region quotas** (e.g., 50 req/min in US, 50 req/min in EU) or sync counters asynchronously in the background via Kafka/CRDTs, accepting mild temporary over-quota allowances.

---

## Interview Summary & Trade-Off Matrix

| Design Choice | Selection | Alternative | Why We Picked It |
|---|---|---|---|
| **Algorithm** | Sliding Window Counter | Fixed Window / Leaky Bucket | Fixes boundary burst anomalies while maintaining $O(1)$ memory consumption |
| **State Storage** | Redis Cluster | Local Memory / Relational DB | Sub-millisecond performance, built-in key TTLs, atomic Lua operations |
| **Concurrency Control** | Redis Lua Scripts | Distributed Lock | Completely eliminates race conditions without the locking overhead |
| **Degradation Mode** | Fail-Open with Local Fallback | Fail-Closed | Protects user experience and revenue during transient caching hiccups |
