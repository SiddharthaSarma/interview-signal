# Microservices Architecture — Interview Guide

## Table of Contents
1. [Monolith vs Microservices](#monolith-vs-microservices)
2. [What Defines a Microservice](#what-defines-a-microservice)
3. [When to Use Microservices](#when-to-use-microservices)
4. [Service Decomposition](#service-decomposition)
5. [Inter-Service Communication](#inter-service-communication)
6. [API Gateway](#api-gateway)
7. [Service Discovery](#service-discovery)
8. [Database per Service](#database-per-service)
9. [Data Consistency Across Services](#data-consistency-across-services)
10. [The Microservice Pain Points](#the-microservice-pain-points)
11. [Resilience Patterns](#resilience-patterns)
12. [Observability](#observability)
13. [Deployment & CI/CD](#deployment--cicd)
14. [Monolith-First Strategy](#monolith-first-strategy)
15. [Interview Questions](#interview-questions)
16. [Quick Reference Card](#quick-reference-card)

---

## Monolith vs Microservices

| Aspect | Monolith | Microservices |
|--------|----------|---------------|
| **Deployment** | One artifact, one deploy | Many services, independent deploys |
| **Scaling** | Scale the whole app | Scale only hot services |
| **Team autonomy** | Shared codebase, coordinated releases | Teams own services end-to-end |
| **Failure** | Any crash can take everything down | Blast radius limited to one service |
| **Complexity** | Low (one codebase, one DB) | High (network, distributed data, ops) |
| **Latency** | In-process calls | Network calls (0.5–5ms each) |
| **Dev velocity** | Slows as codebase grows | Fast per-team, hard across teams |

### The honest framing
Microservices are a **trade**, not a free win. You trade *simplicity* for *independent scaling and team autonomy* — and you pay with distributed systems complexity. Most teams should start as a monolith and split when a boundary proves painful (see [Monolith-First](#monolith-first-strategy)).

---

## What Defines a Microservice

A service should be:

| Principle | Meaning |
|-----------|---------|
| **Single responsibility** | One business capability (orders, payments, users) |
| **Own its data** | Its database is private — no shared tables |
| **Independently deployable** | Deployable without deploying other services |
| **Independently scalable** | Scale only this service's instances |
| **Autonomous** | Owns its own decisions (schema, tech stack where sensible) |
| **Fail-isolated** | Its failure shouldn't cascade |

```mermaid
flowchart TD
    GW["API Gateway"]
    GW --> US["Users svc"]
    GW --> OS["Orders svc"]
    GW --> SS["Search svc"]
    US --> UDB["users DB (own DB)"]
    OS --> ODB["orders DB (own DB)"]
    SS --> EIDX["es index (own DB)"]
```

---

## When to Use Microservices

### Signals that microservices make sense
- **Team size** — multiple teams shipping independently (2-pizza teams)
- **Different scaling profiles** — search scales differently than orders
- **Different release cadences** — some services change daily, others monthly
- **Different technology needs** — one service wants Go, another Python
- **Organizational boundaries** — teams own business domains (Conway's Law)

### Signals you should NOT
- Small team, small codebase, no scaling pain → monolith
- Your only problem is DB load → replicas/cache, not services
- No clear service boundaries → forcing them creates distributed mess

**Interview line:** *"I choose microservices when team autonomy and independent scaling are worth the distributed-systems tax. Otherwise a modular monolith gives 90% of the benefits with 20% of the pain."*

---

## Service Decomposition

### By business capability (recommended)
Align services with business domains (DDD):
```
Orders · Payments · Inventory · Users · Notifications · Search · Analytics
```

### By subdomain (DDD)
- **Core domain** — where the business differentiates (invest engineering)
- **Supporting** — important but not differentiating
- **Generic** — off-the-shelf solutions (auth, billing SaaS)

### Decomposition rules of thumb
| Rule | Why |
|------|-----|
| A service owns its data end-to-end | No shared tables → no hidden coupling |
| Communication should be event-shaped, not CRUD-shaped | Services expose what happened, not table rows |
| Split on change-rate boundaries | Things that change together stay together |
| One service per team (not per developer) | Avoids coordination overhead |
| Start coarse, split later | Over-splitting is the most common mistake |

### The red flags (over-decomposition)
- Services that only make one RPC to one other service (just a detour)
- Distributed transactions everywhere (sign you split the wrong boundary)
- "Shared library" packages changing across all services simultaneously

---

## Inter-Service Communication

### Synchronous (request/response)
| Protocol | Notes |
|----------|-------|
| **REST/HTTP** | Simple, universal; use for queries/commands |
| **gRPC** | Protobuf, HTTP/2, streaming, typed contracts; low latency; needs tooling |
| **GraphQL** | Aggregation at gateway, client-controlled shape; BFF pattern |

### Asynchronous (events)
| Mechanism | Notes |
|-----------|-------|
| **Kafka / event bus** | Decoupled, replayable; order per partition |
| **Queue (SQS/RabbitMQ)** | Work distribution, retries |

### Contract versioning
| Strategy | How |
|----------|-----|
| **Backward-compatible changes** | Add fields, never remove; consumers ignore unknown |
| **Versioned endpoints** | `/v1/orders`, `/v2/orders`; keep v1 until consumers migrate |
| **Schema registry** | Validate producer/consumer compatibility (Avro, Protobuf) |
| **Consumer-driven contracts** | Pact tests — producers run consumer expectations |

**Interview answer:** *"I use synchronous calls for the query path and events for anything that's a side effect of an action. I version contracts and treat unknown fields as ignorable so producers and consumers can evolve independently."*

---

## API Gateway

The single entry point in front of services:

```mermaid
flowchart TD
    Client["Client"] --> GW["API Gateway<br/>(auth · routing · rate-limit · aggregation)"]
    GW --> U["Users"]
    GW --> O["Orders"]
    GW --> S["Search"]
```

| Responsibility | Example |
|----------------|---------|
| **Routing** | `/api/orders/*` → order service |
| **AuthN/AuthZ** | Validate JWT, check scopes |
| **Rate limiting** | Per-user/IP token buckets |
| **Aggregation** | One client call → fan-out to services → merged response (BFF) |
| **Protocol translation** | REST → gRPC, HTTP → internal RPC |
| **TLS termination** | One place to manage certs |
| **Observability** | Request logging, tracing correlation IDs |

**Patterns:**
- **Backend-for-Frontend (BFF):** separate gateways per client (mobile, web) — tailored responses
- **Gateway-as-aggregator:** join responses for chatty UIs — but keep business logic OUT of the gateway (it becomes a god-service trap)

**Danger:** a gateway that grows business logic becomes a *distributed monolith's front door* — keep it thin.

---

## Service Discovery

Services move (scale up/down, new IPs). How does a caller find them?

```mermaid
flowchart TD
    C["Client / LB"] --> R["Service Registry<br/>(Consul, etcd, Eureka, K8s DNS)"]
    R -->|"register / deregister / health"| I["Service instances<br/>(ephemeral IPs)"]
```

| Pattern | How it works |
|---------|--------------|
| **Client-side discovery** | Client asks registry, picks an instance (load-balanced) |
| **Server-side discovery** | Client hits a known LB; LB asks the registry (K8s Service, AWS ALB) |
| **DNS-based** | Registry publishes A records per healthy instance (K8s headless) |
| **Service mesh** | Sidecar proxies do discovery + mTLS + retries (Envoy/Linkerd) |

**Interview line:** *"Service discovery is how 'where is the orders service?' gets answered at runtime. In Kubernetes this is mostly free — a Service resolves to healthy pods. In custom environments I use a registry with heartbeats and health checks."*

---

## Database per Service

### The rule
**Each service owns its database — no other service reads or writes it directly.**

```mermaid
flowchart LR
    A["Service A"] --> DA["DB A (private)"]
    B["Service B"] --> DB["DB B (private)"]
    C["Service C"] --> DC["DB C (private)"]
    B -. "B never touches DB A's tables" .-> DA
```

### Why
- **Decoupling** — schema changes are local decisions
- **Independent scaling** — each DB sized to its service
- **Failure isolation** — DB A's outage doesn't take down B
- **Tech freedom** — service can pick Postgres while another uses DynamoDB

### The cost
- **Joins across services are impossible** → queries become two calls or an event-fed denormalized copy
- **Distributed transactions needed** → sagas/events, not ACID
- **Data duplication** → denormalized read models maintained via events (CQRS-ish)

### Cross-service data patterns
| Need | Pattern |
|------|---------|
| Read data owned by another service | The owning service exposes a read API — don't read its DB |
| Query across services | Event-fed read model / search index built by consuming events |
| Transactional update across services | Saga (choreography or orchestration) |

---

## Data Consistency Across Services

With separate databases, ACID is gone — consistency becomes **eventual**, coordinated by events.

### The outbox pattern (reliable event publishing)
Problem: write to DB and publish an event — if the DB commits but the publish fails, other services never learn.

```mermaid
flowchart LR
    BT["Business transaction:<br/>INSERT order + INSERT outbox_event<br/>(SAME DB txn ✅)"] --> OR["Outbox relay<br/>(CDC or poller)"]
    OR --> K["Publishes to Kafka<br/>— exactly the committed events"]
    K --> Cons["Consumers update their<br/>own stores (idempotently)"]
```

This gives **at-least-once** event delivery with zero distributed transactions.

### Saga pattern
Long business flow = sequence of local transactions + compensating actions (see [Messaging → Sagas](hld-messaging.md)).

### Idempotency everywhere
Every event consumer dedups by event ID, because at-least-once means duplicates are normal.

---

## The Microservice Pain Points

Be ready to discuss these honestly:

| Pain | Why it hurts | Mitigation |
|------|--------------|------------|
| **Distributed tracing** | A request crosses 10 services; where's the latency? | Correlation IDs, OpenTelemetry, trace sampling |
| **Testing** | Integration tests need the whole fleet | Contract tests, testcontainers, staging envs |
| **Data consistency** | No cross-service ACID | Outbox + sagas + idempotency |
| **Latency** | Each hop costs 0.5–5ms | Aggregation at gateway, events, keep hot paths in-process |
| **Operational load** | 30 services × logging/deploy/monitoring | Platform: K8s, service mesh, standardized pipelines |
| **Versioning** | Contract drift breaks consumers | Schema registry, backward-compatible changes |
| **Config drift** | Every service has its own config | Central config store, GitOps |
| **Cold start / resource waste** | Many services, many replicas | Right-size, share platform, consider consolidation |

---

## Resilience Patterns

Microservices are only as strong as their failure handling:

| Pattern | What it does |
|---------|--------------|
| **Timeout** | Bound every call — fail fast, don't hang |
| **Retry with backoff + jitter** | Retry transient failures; jitter prevents thundering herds |
| **Circuit breaker** | After N failures, open the circuit → fail fast → half-open probe |
| **Bulkhead** | Isolate pools of connections per dependency — one slow dep can't starve others |
| **Fallback** | Serve cached/stale/default data when dependency is down |
| **Graceful degradation** | Reduce functionality (read-only mode, stale data) instead of 500s |
| **Rate limiting / load shedding** | Protect services from overload (429s) |
| **Health + readiness** | Kill/restart sick pods; don't route to not-ready services |

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: failures ≥ threshold
    Open --> HalfOpen: cooldown elapsed
    HalfOpen --> Closed: success (probe 1 request)
    HalfOpen --> Open: failure
```

**Interview answer:** *"Every external call gets a timeout and a circuit breaker. The circuit breaker prevents cascading failures — when payments is down, we fail fast and show 'payments unavailable' instead of queueing thousands of threads waiting on it."*

---

## Observability

Three pillars (the standard interview vocabulary):

| Pillar | What | Tools |
|--------|------|-------|
| **Logs** | Discrete events with context | ELK, Loki, CloudWatch |
| **Metrics** | Aggregated numbers over time | Prometheus + Grafana |
| **Traces** | One request across services | Jaeger, Zipkin, OpenTelemetry |

### Golden signals (Google SRE)
1. **Latency** — time to serve
2. **Traffic** — requests per second
3. **Errors** — rate of failing requests
4. **Saturation** — how "full" the service is (CPU, queue depth)

### Cross-service tracing
```mermaid
sequenceDiagram
    participant G as Gateway
    participant O as Orders
    participant P as Payments
    Note over G: Request id: 7f3a... (correlation ID) flows through every call
    G->>O: 7f3a (5ms)
    O->>P: 7f3a (3ms)
    P-->>O: 7f3a (120ms ← the slow one!)
```
Every log line carries the correlation ID; the trace UI reconstructs the span tree.

### Standard dashboards per service
- Request rate, latency percentiles (p50/p95/p99), error rate
- Saturation: CPU, memory, pool depth, queue lag
- Dependency health: each downstream call's latency/errors (SLOs per dependency)

---

## Deployment & CI/CD

### What microservices need to not collapse operationally
| Capability | Tooling |
|------------|---------|
| Containerized builds | Docker, buildpacks |
| Orchestration | Kubernetes, ECS, Nomad |
| CI per service | GitHub Actions, GitLab CI, Jenkins |
| CD (progressive delivery) | Argo Rollouts, Spinnaker, canary/blue-green |
| Secrets | Vault, K8s Secrets, cloud secret managers |
| Config | Central config + GitOps (ArgoCD, Flux) |
| IaC | Terraform, Pulumi |

### Deployment strategies
| Strategy | Downtime | Risk | Use when |
|----------|----------|------|----------|
| **Rolling** | None | Medium (old+new mix) | Default |
| **Blue-green** | None | Low (full switch) | Big changes |
| **Canary** | None | Low (small % first) | User-facing risk |
| **Feature flags** | None | Low | Decouple release from deploy |

---

## Monolith-First Strategy

The pragmatic recommendation for most teams:

```mermaid
flowchart TD
    M["1. Build a MODULAR MONOLITH<br/>clear module boundaries · one DB (schema-per-module)"]
    M --> Q{"2. Extract only when a boundary proves painful?"}
    Q -->|"no"| K["Keep monolith"]
    Q -->|"yes: scales differently /<br/>different cadence / team conflicts"| E["3. Extract one service at a time<br/>freeze tables → API/event boundary<br/>→ move data ownership (+ sync backfill)"]
```

**Why:** you keep the benefits of monolith simplicity until the moment decomposition pays for itself. Extract-on-pain avoids the "distributed monolith" — the worst of both worlds (network overhead, distributed transactions, no real team independence).

---

## Interview Questions

### Q1. Monolith or microservices — how do you decide?
Team size, scaling profile, and release cadence. Multiple teams shipping independently, with different scale/tech needs per domain → microservices. Small team, no boundary pain → modular monolith. I'd start monolith-first and extract services where the boundary proves itself (different scaling, different cadence, team ownership).

### Q2. How do you split a monolith into services?
By business capability or DDD subdomains — orders, payments, users, notifications. Each service owns its data. Look for change-rate boundaries and team ownership lines (Conway's Law). Extract one at a time: freeze tables, create an API/event boundary, migrate data with a sync backfill. Avoid splitting on technical layers (a "database service" or "HTTP service" is an anti-pattern).

### Q3. How do services communicate?
Synchronous (REST/gRPC) for queries and commands; async events (Kafka) for side effects and decoupling. Keep contracts backward-compatible, version endpoints, use a schema registry. The default rule: commands can be sync, but every side effect (notifications, indexing, analytics, fan-out) goes through an event.

### Q4. How do you handle transactions across services?
You don't get ACID across services — use a saga: local transactions per service plus compensating actions on failure (orchestrated centrally for visibility). To reliably publish events, use the outbox pattern: write the event in the same DB transaction as the business change, then a relay publishes it. Consumers are idempotent.

### Q5. What is the API gateway for?
Single entry point handling auth, rate limiting, routing, TLS, and response aggregation (BFF). It keeps clients from knowing service topology. Key warning: keep it thin — business logic in the gateway becomes a distributed monolith.

### Q6. What happens if one service is slow? How do you stop it cascading?
Timeouts + circuit breakers per dependency, bulkheads to isolate connection pools, and fallbacks (stale cache, default data). Monitor dependency latency/errors per SLO. Without these, one slow service exhausts thread pools downstream → cascading failure (the "it's always the database" outage).

### Q7. How do you test microservices?
Unit tests per service; contract tests (Pact) between services so producers satisfy consumer expectations without deploying the fleet; integration tests with testcontainers against real DBs; end-to-end smoke tests on a staging environment. The key: contract tests catch compatibility drift early — the #1 microservice bug source.

### Q8. How do you debug a slow request across 20 services?
Distributed tracing with correlation IDs: every service propagates the trace ID, emits spans with timing, and a trace backend (Jaeger/OTel) reconstructs the path and shows where time went. Combined with structured logs keyed by the same ID and per-dependency latency metrics, you find the slow hop instead of guessing.

---

## Quick Reference Card

```
MICROSERVICES CHEAT SHEET
────────────────────────────────────────────────────────────
DEFINES:  single capability · owns its data · independent
          deploy + scale · fail-isolated
WHEN:     team autonomy · different scale/cadence/tech
          → else modular monolith (extract on pain)
COMMS:    REST/gRPC for queries · events (Kafka) for side effects
GATEWAY:  auth · routing · rate-limit · BFF — keep it thin
DISCOVERY: registry + heartbeats · K8s Service · service mesh
DATA:     DB per service · no cross-service joins
          · outbox for reliable events · saga for multi-step
          · idempotent consumers
RESILIENCE: timeout · retry+jitter · circuit breaker · bulkhead
           · fallback · graceful degradation
OBSERVABILITY: logs + metrics + traces (correlation IDs)
DEPLOY:   containers · K8s · canary/blue-green · feature flags
────────────────────────────────────────────────────────────
```
