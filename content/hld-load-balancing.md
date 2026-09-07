# Load Balancing — Interview Guide

## Table of Contents
1. [What is Load Balancing?](#what-is-load-balancing)
2. [Why Load Balancing Matters](#why-load-balancing-matters)
3. [Where Load Balancers Sit](#where-load-balancers-sit)
4. [Load Balancer Layers](#load-balancer-layers)
5. [Load Balancing Algorithms](#load-balancing-algorithms)
6. [Health Checks](#health-checks)
7. [Session Persistence (Sticky Sessions)](#session-persistence-sticky-sessions)
8. [Global vs Local Balancing](#global-vs-local-balancing)
9. [High Availability of the Load Balancer Itself](#high-availability-of-the-load-balancer-itself)
10. [Consistent Hashing](#consistent-hashing)
11. [Real-World Examples](#real-world-examples)
12. [Interview Questions](#interview-questions)
13. [Quick Reference Card](#quick-reference-card)

---

## What is Load Balancing?

A **load balancer (LB)** distributes incoming traffic across a group of backend servers so no single server is overwhelmed. It sits between clients and servers and hides the server fleet behind a single entry point.

```mermaid
flowchart TD
    C1["Client 1"] --> LB
    C2["Client 2"] --> LB
    C3["Client 3"] --> LB
    C4["Client 4"] --> LB
    LB["Load Balancer"] --> S1["Server 1"]
    LB --> S2["Server 2"]
    LB --> S3["Server 3"]
    LB --> SN["Server N"]
```

## Why Load Balancing Matters

| Benefit | Explanation |
|---------|-------------|
| **Scalability** | Add servers horizontally — the LB routes to all of them |
| **Availability** | If a server dies, the LB stops sending it traffic |
| **Performance** | Spreads load so no single server becomes the bottleneck |
| **Maintenance** | Take a server out of rotation (drain mode) without downtime |
| **Predictability** | Central place for retries, timeouts, rate limiting |

Without an LB: clients must know server IPs, failures break every client, and adding capacity means changing client config. The LB is the **single point of entry** that makes horizontal scaling possible.

---

## Where Load Balancers Sit

A large system has LBs at **multiple tiers**:

```mermaid
flowchart TD
    G["Global LB (DNS/GSLB)<br/>route53, Cloudflare, Anycast"]
    G --> R["Regional LB (L4/L7)<br/>ALB, NLB"]
    R --> App["App Servers"]
    App --> DBLB["DB-side LB / proxy (L4)<br/>pgpool, ProxySQL"]
    DBLB --> DB["Database nodes"]
```

| Tier | What it balances | Example tech |
|------|-----------------|--------------|
| **Global (GSLB / DNS)** | Traffic across regions/data centers | AWS Route 53, Cloudflare, Anycast |
| **Edge / reverse proxy** | Traffic across app servers | Nginx, HAProxy, AWS ALB |
| **Service mesh / in-app** | Internal service-to-service calls | Envoy, Linkerd, gRPC load balancing |
| **Database proxy** | SQL queries across DB replicas | ProxySQL, pgpool-II |

---

## Load Balancer Layers

### L4 (Transport Layer)
- Works on **IP + TCP/UDP port**
- Doesn't look inside the request
- Very fast, low overhead
- Good for: raw TCP, WebSockets, high-throughput routing
- Examples: AWS NLB, HAProxy (TCP mode)

### L7 (Application Layer)
- Understands **HTTP/HTTPS**, headers, paths, cookies
- Can route by URL (`/api/*` → API servers, `/static/*` → CDN)
- Can terminate TLS, do path/host-based routing, modify headers
- Slower (must parse the request), but far more flexible
- Examples: AWS ALB, Nginx, HAProxy (HTTP mode), Envoy

| Feature | L4 | L7 |
|---------|----|----|
| Granularity | IP:port | URL, headers, cookies, body |
| Speed | Faster | Slower (parsing) |
| TLS termination | ❌ (pass-through) | ✅ |
| Content routing | ❌ | ✅ (`/images` vs `/api`) |
| Session stickiness by cookie | Hard | Easy |
| Use case | TCP, WebSockets, DB | HTTP APIs, microservices |

---

## Load Balancing Algorithms

### 1. Round Robin
Requests are distributed one by one in order.
```
req1 → S1, req2 → S2, req3 → S3, req4 → S1, ...
```
- ✅ Simple, no state
- ❌ Ignores server load or capacity differences

### 2. Weighted Round Robin
Servers with more capacity get proportionally more requests.
```
weights: S1=3, S2=1   →  S1,S1,S1,S2,S1,S1,S1,S2,...
```
- ✅ Good for heterogeneous hardware

### 3. Least Connections
Route to the server with the fewest active connections.
- ✅ Best when requests have very different durations (long polls, uploads)
- ❌ Needs connection tracking state

### 4. Least Response Time
Route to the server with the lowest current response time (possibly weighted).
- ✅ Adapts to slow or overloaded servers
- ❌ More complex; response time can fluctuate

### 5. IP Hash
Hash the client IP to pick a server.
```
server = hash(client_ip) % N
```
- ✅ Same client → same server (session affinity without cookies)
- ❌ Uneven if IP distribution is skewed (NAT gateways)

### 6. Consistent Hashing
Hash both servers and requests onto a ring; each request goes to the nearest server clockwise.
- ✅ Adding/removing a server only remaps a small fraction of keys
- ❌ More complex; hot spots possible
- Used heavily for **caches** (memcached/Redis) so a node change doesn't empty the cache

| Algorithm | State? | Use when |
|-----------|--------|----------|
| Round robin | None | Homogeneous fleet, cheap requests |
| Weighted RR | None | Mixed hardware capacity |
| Least connections | Active conns | Long-lived/uneven requests |
| Least response time | Response metrics | Uneven server performance |
| IP hash | None | Session affinity, no cookies |
| Consistent hashing | Ring | Cache nodes, sharded state |

---

## Health Checks

The LB only routes to servers that pass its health check.

| Check type | How it works | Pros / cons |
|------------|--------------|-------------|
| **TCP check** | Open a TCP connection to the port | Fast; only proves the process is listening |
| **HTTP check** | GET `/health` and expect 200 | Proves the app is responsive |
| **Deep check** | Also verify DB connection, cache, disk | Catches "zombie" servers serving errors |

**Important subtlety:** use a dedicated `/health` endpoint that checks *critical dependencies* (DB, cache) but with a timeout, so a slow dependency doesn't take the server out of rotation unnecessarily.

```mermaid
flowchart LR
    H["Healthy"] -->|"check fails N times"| U["Unhealthy<br/>(drained, no new traffic)"]
    U -->|"check succeeds M times"| H
```

- **Marking unhealthy**: after consecutive failures, stop routing new requests
- **Draining**: let in-flight requests finish before removing the server
- **Graceful shutdown**: the server tells the LB "stop sending", finishes current work, exits

---

## Session Persistence (Sticky Sessions)

Some apps keep state per user (cart, auth token, upload progress). Options:

### 1. Sticky sessions (LB-level)
The LB remembers which server a client used and routes them back (via cookie or IP hash).
- ✅ Simple for legacy apps
- ❌ Breaks when that server dies; causes hot spots; hampers auto-scaling

### 2. Shared session store (stateless servers)
Session data lives in Redis/memcached; any server can serve any request.
- ✅ No stickiness needed; servers are truly interchangeable; failure of one server doesn't lose sessions
- ❌ Extra hop per request; cache must be replicated/HA

### 3. Token-based (JWT) with client-side state
All session data is in a signed token the client holds.
- ✅ Zero server state; perfect horizontal scaling
- ❌ Can't revoke instantly (short TTL needed); token size grows

**Interview answer pattern:** "For modern systems, prefer **stateless servers + shared session store (or client tokens)**. Sticky sessions are a legacy crutch that hurts the very horizontal scaling the LB is supposed to provide."

---

## Global vs Local Balancing

```mermaid
flowchart TD
    DNS["DNS / Anycast routes user to nearest region"]
    DNS --> RA["Region A<br/>← US users"]
    DNS --> RB["Region B<br/>← EU users"]
    DNS --> RC["Region C<br/>← Asia users"]
```
- **GSLB** (Global Server Load Balancing): chooses the *region/data center* — by latency, load, or failover policy. Implemented via DNS (Route 53) or Anycast (Cloudflare).
- **Local LB**: distributes within a region across instances.

**Why GSLB matters:** p50 latency across regions differs by 50–150ms. Serving users from their nearest region is the single biggest latency win available.

---

## High Availability of the Load Balancer Itself

The LB is a single point of entry — if it dies, the whole system dies. So it must be redundant:

```mermaid
flowchart TD
    Client["Client"] --> LB1["LB 1 (active)"]
    Client --> LB2["LB 2 (standby)<br/>shared VIP / floating IP"]
    LB1 -- "heartbeat / failover" --> LB2
    LB1 --> S["Servers"]
    LB2 --> S
```

| Pattern | How it works |
|---------|--------------|
| **Active/passive + VIP** | Both LBs share a virtual IP (VIP); standby takes over on failure |
| **Active/active with DNS** | Multiple LBs advertised; DNS load-balances between them |
| **Anycast** | Same IP announced from multiple locations; routers send to nearest |

**Always design the LB itself as HA** — this is a favorite interview follow-up: *"What if the load balancer goes down?"*

---

## Consistent Hashing

The core problem: with `server = hash(key) % N`, adding/removing a server remaps **most** keys (cache → mass invalidation; sharded DB → massive data movement).

Consistent hashing places servers **and** keys on a circular hash ring:

```mermaid
flowchart LR
    Ring["Hash ring: S1 → S2 → S3 → S4 (clockwise)"]
    Ring --> K["key K1 lands between S3 and S4"]
    K --> A["assigned to the first server clockwise → S4"]
```

- Each key is assigned to the **first server clockwise** from its position
- **Adding/removing a server** only remaps keys in that server's arc → ~1/N of keys move instead of all of them

| Without consistent hashing | With consistent hashing |
|---------------------------|------------------------|
| 100 keys, remove 1 of 10 servers | 100 keys, remove 1 of 10 servers |
| ~90 keys remapped (90%) | ~10 keys remapped (10%) |

**Improvement — virtual nodes:** each physical server gets many virtual points on the ring, which makes the distribution more even and reduces the impact of a node leaving.

**Where it's used:** distributed caches (Memcached, Redis Cluster), load balancers (hash-based routing), distributed storage (Cassandra, DynamoDB partition layout).

---

## Real-World Examples

| Company/System | LB approach |
|----------------|-------------|
| **Google** | Global Anycast + GFE (Google Front End) L7 LBs at every edge POP |
| **Netflix** | AWS ALB/NLB per region + Zuul gateway in front of microservices |
| **Twitter** | Nginx L7 at the edge; internal RPC uses consistent-hash sharded LBs |
| **Cloudflare/Cloudfront** | Anycast edge networks → L7 routing → origin |
| **Kubernetes** | kube-proxy + Service (L4 VIP) and Ingress controller (L7) |
| **Database fleets** | ProxySQL/pgpool between apps and MySQL/Postgres replicas |

---

## Interview Questions

### Q1. How does a load balancer work and why do you need one?
A load balancer sits in front of a group of servers and distributes incoming requests among them using a policy (round robin, least connections, hashing). It provides horizontal scalability (add servers behind it), availability (health-checked removal of dead servers), and a stable entry point. Without it, clients would need to know individual server IPs and would break when any server failed.

### Q2. What's the difference between L4 and L7 load balancing?
L4 works at the transport layer on IP:port, is fast, and knows nothing about the request content — good for TCP/WebSockets and raw throughput. L7 parses HTTP(S) and can route by path, host, headers, and cookies, plus terminate TLS — good for API routing and microservices, at the cost of more CPU per request.

### Q3. Which algorithm would you pick for a fleet of identical servers serving short requests?
Round robin — it's stateless, cheap, and spreads evenly when servers are homogeneous and requests are similar. If the fleet is heterogeneous or requests vary a lot in duration, I'd switch to weighted round robin or least connections.

### Q4. What happens when a backend server goes down?
The LB's health checks detect consecutive failures, mark the server unhealthy, and stop routing new traffic to it. In-flight requests finish (drain), or get retried on another server if the LB supports retries and the request is idempotent. The autoscaler provisions a replacement, which the LB starts routing to after it passes health checks.

### Q5. How do you handle sticky sessions?
Prefer stateless design: keep session data in a shared store (Redis) or in a signed client token, so any server can handle any request. If a legacy app truly needs stickiness, use cookie-based affinity — but accept that it creates hot spots, complicates draining, and loses sessions when the pinned server dies.

### Q6. What is consistent hashing and why is it used?
It's a hashing scheme where servers and keys map onto a ring and each key is owned by the first server clockwise from it. Adding or removing a server only remaps keys in that server's arc (~1/N of keys) instead of nearly all keys like `mod N` hashing. It's critical for caches and sharded storage so node churn doesn't cause mass eviction or data migration.

### Q7. How do you make the load balancer itself highly available?
Run at least two LBs in active/passive (or active/active) with a shared virtual IP that fails over, or advertise the same IP via Anycast from multiple locations. DNS-based GSLB adds another layer: if an entire LB or region fails, DNS routes clients elsewhere.

### Q8. How would you distribute traffic across regions?
GSLB via DNS or Anycast: resolve clients to the nearest/healthiest region based on latency and load, then each region's local LB distributes within the fleet. Failover policy: if a region goes down, route its traffic to the next best region. Cross-region state (DB replication, cache) must be planned so region failover doesn't serve stale data.

---

## Quick Reference Card

```
LOAD BALANCING CHEAT SHEET
────────────────────────────────────────────────────────────
LAYERS:      L4 = IP:port, fast, opaque · L7 = HTTP, smart routing
ALGORITHMS:  RR (homogeneous) · WRR (mixed capacity)
             Least-conns (long requests) · IP-hash (stickiness)
             Consistent hashing (caches/sharding)
HEALTH:      TCP → HTTP /health → deep (DB, cache) checks
STICKINESS:  prefer stateless + Redis/JWT over sticky sessions
LB ITSELF:   always HA — VIP failover or Anycast
THROUGHPUT:  Nginx ~100k req/s · HAProxy ~1M+ · ALB ~100k
────────────────────────────────────────────────────────────
```
