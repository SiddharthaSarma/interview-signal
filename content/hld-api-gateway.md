# API Gateway & Reverse Proxies — High-Level Design Guide

## Table of Contents
1. [What is an API Gateway?](#what-is-an-api-gateway)
2. [API Gateway vs Reverse Proxy vs Load Balancer vs Service Mesh](#api-gateway-vs-reverse-proxy-vs-load-balancer-vs-service-mesh)
3. [Core Responsibilities & Capabilities](#core-responsibilities--capabilities)
4. [Authentication, Authorization & Security](#authentication-authorization--security)
5. [Rate Limiting & Traffic Shaping](#rate-limiting--traffic-shaping)
6. [Request Aggregation & Protocol Translation](#request-aggregation--protocol-translation)
7. [Architectural Topologies: Centralized vs BFF vs Service Mesh](#architectural-topologies-centralized-vs-bff-vs-service-mesh)
8. [Popular Gateways Comparison (Kong, Envoy, NGINX, AWS API Gateway)](#popular-gateways-comparison-kong-envoy-nginx-aws-api-gateway)
9. [Failure Modes & High Availability Architecture](#failure-modes--high-availability-architecture)
10. [Real-World System Design Interview Questions](#real-world-system-design-interview-questions)

---

## What is an API Gateway?

In a microservices architecture, a single client application (web, mobile iOS, Android, third-party partner) often needs data spanning multiple backend services (e.g., User Service, Product Catalog, Order Service, Recommendation Engine, Inventory).

Without an API Gateway, the client must directly call multiple microservices:
- **Coupling**: The client is tightly coupled to internal service topologies and endpoints.
- **High Latency**: Mobile devices incur high latency over cellular networks making 10–20 round-trip calls for a single screen.
- **Security Exposure**: All internal microservices must expose public IP addresses and manage their own SSL, authentication, and firewall rules.
- **Protocol Mismatch**: Internal microservices may use modern RPCs (gRPC, Thrift) which web browsers cannot easily invoke natively.

An **API Gateway** is a specialized reverse proxy that acts as the single entry point (front door) for all client requests entering a distributed system. It encapsulates internal architecture and provides cross-cutting concerns (routing, security, rate limiting, monitoring, protocol translation).

```mermaid
flowchart TD
    subgraph Clients["Clients"]
        Web["Web Application"]
        Mobile["Mobile App (iOS/Android)"]
        Partner["Partner / 3rd Party API"]
    end

    subgraph Edge["Edge Layer"]
        DNS["DNS / Cloud CDN"]
        LB["Layer 4 / 7 Load Balancer"]
        GW["API Gateway Fleet (Kong / Envoy)"]
    end

    subgraph InternalServices["Internal Microservices (Private VPC)"]
        Auth["Auth Service"]
        User["User Service"]
        Product["Product Service"]
        Order["Order Service"]
        Payment["Payment Service"]
    end

    subgraph SharedInfra["Shared Infrastructure"]
        Redis["Redis (Rate Limit & Token Cache)"]
        Otel["OpenTelemetry Collector"]
    end

    Web --> DNS --> LB --> GW
    Mobile --> DNS --> LB --> GW
    Partner --> DNS --> LB --> GW

    GW <--> Redis
    GW -. metrics/traces .-> Otel

    GW -->|"1. Validate Token"| Auth
    GW -->|"/users/*"| User
    GW -->|"/products/*"| Product
    GW -->|"/orders/*"| Order
    GW -->|"/payments/*"| Payment
```

---

## API Gateway vs Reverse Proxy vs Load Balancer vs Service Mesh

Interviewers frequently ask candidates to disambiguate these four infrastructure components:

| Component | Layer | Primary Purpose | Key Functions | Typical Tech |
|---|---|---|---|---|
| **Load Balancer (L4/L7)** | Transport (L4) / App (L7) | Distribute traffic evenly across identical server replicas | Health checking, TCP/UDP load balancing, round-robin, least connections | AWS ALB/NLB, F5, HAProxy |
| **Reverse Proxy** | App (L7) | Intercept requests and forward to a specific server pool | SSL termination, HTTP caching, simple URL rewrites, static asset serving | NGINX, HAProxy, Apache |
| **API Gateway** | App (L7) + Business Logic | Intelligent edge management tailored for APIs and microservices | AuthN/AuthZ, JWT validation, rate limiting, request aggregation, protocol translation (gRPC/REST), Canary routing | Kong, Envoy, Traefik, AWS API Gateway, Zuul |
| **Service Mesh** | App (L7) East-West | Manage service-to-service internal communication inside the cluster | Mutual TLS (mTLS), circuit breaking, internal service discovery, traffic splitting | Istio + Envoy sidecars, Linkerd, Consul |

### Key Distinction: North-South vs East-West Traffic
- **North-South Traffic**: Traffic entering from the external public internet to internal servers. Handled by the **API Gateway** and **Edge Load Balancers**.
- **East-West Traffic**: Internal communication between microservices (e.g., Order Service calling Inventory Service). Handled by **Service Mesh** or lightweight internal gRPC clients.

---

## Core Responsibilities & Capabilities

A production-grade API Gateway executes a pipeline of filters or plugins before forwarding a request to upstream microservices:

```mermaid
flowchart LR
    Req["Inbound Request"] --> TLS["1. TLS Termination & HTTP/2-3"]
    TLS --> RateLimit["2. Rate Limiting (Redis)"]
    RateLimit --> Auth["3. AuthN / JWT Validation"]
    Auth --> WAF["4. WAF / IP Blacklist & Sanitization"]
    WAF --> Routing["5. Dynamic Routing & Canary Split"]
    Routing --> Transform["6. Header Enrichment & Protocol Translation"]
    Transform --> Upstream["Upstream Service (Private VPC)"]
    Upstream --> Cache["7. Response Caching & Compression"]
    Cache --> Resp["Client Response"]
```

### 1. Dynamic Routing & Path Rewriting
- Maps external public URLs (e.g., `/api/v1/orders`) to internal endpoints (e.g., `order-service.internal.cluster.local:8080/v1/orders`).
- Supports path stripping, prefix matching, and query parameter rewrites.

### 2. Traffic Splitting & Canary Deployments
- Allows routing 95% of traffic to production `v1` and 5% to canary `v2` based on HTTP headers (e.g., `X-Beta-User: true`), cookies, or random weighted distributions.

### 3. Request Aggregation (API Composition)
- For a single dashboard page load, the gateway can fan out parallel asynchronous requests to User Service, Cart Service, and Notification Service, aggregate their JSON responses, and return a single unified response payload to mobile clients.

### 4. Protocol Translation
- **REST to gRPC**: External web clients speak JSON/HTTP, while internal microservices communicate via high-performance binary gRPC over HTTP/2. The gateway transcodes JSON payloads into Protocol Buffer messages.
- **WebSocket Gateway**: Terminates persistent WebSocket connections at the edge and converts them to internal HTTP/gRPC or pub/sub messages (e.g., Kafka).

---

## Authentication, Authorization & Security

One of the largest benefits of an API Gateway is offloading security validation from dozens of individual microservices.

```mermaid
sequenceDiagram
    autonumber
    actor Client
    participant GW as API Gateway
    participant Redis as Token / Revocation Cache
    participant Auth as Identity Provider / Auth Service
    participant Service as Order Microservice

    Client->>GW: POST /api/v1/orders (Bearer JWT)
    GW->>Redis: Check if token JTI is in blacklist (revoked)?
    alt Token is revoked
        Redis-->>GW: Token blacklisted
        GW-->>Client: 401 Unauthorized
    else Token valid in cache
        Redis-->>GW: OK
        Note over GW: Verify JWT signature using cached Public Key (JWKS)
        Note over GW: Extract claims (user_id=42, role=admin, org_id=9)
        GW->>Service: POST /orders with X-User-Id: 42, X-User-Role: admin
        Service-->>GW: 201 Created (Order data)
        GW-->>Client: 201 Created
    end
```

### Stateless vs Stateful Token Validation
1. **Stateless JWT Validation (Fastest)**:
   - Gateway periodically fetches and caches the Identity Provider's public key (via `/.well-known/jwks.json`).
   - For every request, the gateway verifies the cryptographic signature locally without making a network call to the Auth service.
   - Latency overhead: `< 0.2ms`.
2. **Handling Token Revocation**:
   - Because standard JWTs are stateless, instant revocation requires an edge revocation cache (Redis bloom filter or set of revoked `jti` IDs).
3. **Identity Propagation**:
   - Gateway sanitizes incoming headers (stripping any spoofed `X-User-*` headers sent by the client).
   - Gateway injects verified internal headers: `X-User-Id`, `X-User-Role`, `X-Tenant-Id` before forwarding downstream.
   - Downstream services trust these headers because they reside inside an isolated, private VPC reachable only via the gateway.

---

## Rate Limiting & Traffic Shaping

Rate limiting protects upstream services from cascading failures, DDoS attacks, abusive crawlers, and noisy neighbors.

### Rate Limiting Dimensions
- **Per-IP Rate Limit**: Defends against unauthenticated scrapers and volumetric DDoS (e.g., 50 requests/min per IP).
- **Per-User / Per-Account Limit**: Enforces subscription tier limits (e.g., Free Tier: 100 req/min, Enterprise: 10,000 req/min).
- **Per-Route Limit**: Restricts resource-heavy endpoints (e.g., `/checkout` or `/export-pdf` limited to 5 req/min).

### Distributed Rate Limiting Implementation
In a multi-node API Gateway fleet, rate limiting state cannot reside in local process memory, otherwise a client hitting 10 different gateway pods would get 10x their allowed quota.

The standard pattern uses a centralized **Redis Cluster** executing atomic Lua scripts:
```lua
-- Redis Sliding Window Counter or Token Bucket in Lua
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local current = tonumber(redis.call('get', key) or "0")

if current + 1 > limit then
    return 0 -- Rejected (HTTP 429)
else
    redis.call("INCRBY", key, 1)
    if current == 0 then
        redis.call("EXPIRE", key, ARGV[2]) -- Set window TTL
    end
    return 1 -- Allowed (HTTP 200)
end
```

### Edge Response Headers
When rate limiting is active, the gateway returns standard IETF RFC headers:
- `X-RateLimit-Limit: 1000`
- `X-RateLimit-Remaining: 42`
- `X-RateLimit-Reset: 1714589200`
- If exceeded: `HTTP 429 Too Many Requests` + `Retry-After: 30`

---

## Request Aggregation & Protocol Translation

### The Backends-for-Frontends (BFF) Pattern
A common problem in high-scale platforms is that Mobile devices need compact, battery-conscious payloads, while Desktop Web applications need rich, expansive data models.

Instead of one monolithic API Gateway trying to satisfy all clients, the **BFF (Backends For Frontends)** pattern deploys dedicated gateways per client type:

```mermaid
flowchart TD
    iOS["iOS App"] --> MobileGW["Mobile API Gateway (BFF)<br/>• Response compression<br/>• Aggregates 5 calls into 1<br/>• Strips unneeded fields"]
    Web["Desktop Web"] --> WebGW["Web API Gateway (BFF)<br/>• Rich full data payloads<br/>• Server-Side Rendering support"]
    ThirdParty["Partner APIs"] --> PublicGW["Public Developer Gateway<br/>• Strict API key metering<br/>• Public documentation sandbox"]

    MobileGW --> Microservices["Internal Microservices (Catalog, Cart, Orders, Reviews)"]
    WebGW --> Microservices
    PublicGW --> Microservices
```

---

## Popular Gateways Comparison

| Feature | Kong | Envoy Proxy | AWS API Gateway | NGINX / OpenResty |
|---|---|---|---|---|
| **Core Language** | Lua / C / OpenResty | C++ | Proprietary AWS Cloud | C |
| **Performance** | Very High | Ultra High (Low memory footprint) | Managed / Auto-scaled | Maximum Raw Throughput |
| **Extensibility** | Lua, Go, Python plugins | WebAssembly (Wasm), C++ filters | AWS Lambda Authorizers | C modules, Lua scripts |
| **Control Plane** | Kong Admin API / DecK (GitOps) | xDS dynamic configuration API | AWS Console / CloudFormation / CDK | Static conf files / Reloads |
| **Protocol Support** | HTTP/1.1, HTTP/2, gRPC, WebSockets | HTTP/1.1, HTTP/2, HTTP/3 (QUIC), gRPC | HTTP, REST, WebSocket | HTTP/1.1, HTTP/2, gRPC |
| **Service Mesh Role** | Kong Mesh (Kuma) | Standard data plane for Istio/Consul | Cloud Map / App Mesh | NGINX Service Mesh |
| **Best For** | Enterprise API Gateway with rich plugin ecosystem | Cloud-native Kubernetes ingress & high-performance service mesh | Serverless AWS architectures (Lambda + DynamoDB) | High-performance reverse proxy & static asset edge |

---

## Failure Modes & High Availability Architecture

Because the API Gateway sits on the critical path of 100% of user traffic, any failure in the gateway brings down the entire application.

```mermaid
flowchart TD
    subgraph MultiAZ["Multi-Availability Zone Resilient Deployment"]
        Route53["Anycast DNS / Route 53 (Health Checks)"]
        
        subgraph AZ1["Availability Zone 1"]
            NLB1["Network Load Balancer AZ 1"]
            GW1["Gateway Pod 1"]
            GW2["Gateway Pod 2"]
            Redis1["Redis Sentinel / Primary"]
        end

        subgraph AZ2["Availability Zone 2"]
            NLB2["Network Load Balancer AZ 2"]
            GW3["Gateway Pod 3"]
            GW4["Gateway Pod 4"]
            Redis2["Redis Replica"]
        end
    end

    Route53 --> NLB1 & NLB2
    NLB1 --> GW1 & GW2
    NLB2 --> GW3 & GW4
    GW1 <--> Redis1
    GW2 <--> Redis1
    GW3 <--> Redis2
    GW4 <--> Redis2
    Redis1 -. replication .-> Redis2
```

### Critical Resiliency Patterns
1. **Stateless Gateway Nodes**:
   - Gateway pods store zero session state locally.
   - Autoscaling groups scale horizontally on CPU/Network utilization.
2. **Circuit Breaking & Fallback Responses**:
   - If a downstream microservice (e.g., Recommendation Service) is timing out or returning 500s, the gateway trips a circuit breaker.
   - The gateway immediately returns a cached fallback response (e.g., generic top-10 products) instead of holding open connections and exhausting thread pools.
3. **Fail-Open vs Fail-Closed Rate Limiting**:
   - If the Redis cluster backing rate limiting goes down:
     - **Fail-Open**: Allow traffic through so paying users aren't locked out of the app. Log an alert for immediate engineering triage.
     - **Fail-Closed**: Strictly block traffic (only used for high-risk financial payment routes).
4. **Avoid Business Logic in the Gateway**:
   - **Anti-Pattern**: Writing complex domain business logic or database writes directly inside API gateway scripts.
   - **Rule**: Gateways handle **routing and cross-cutting infrastructure concerns only**. Business logic belongs in domain microservices.

---

## Real-World System Design Interview Questions

### Q1: How do you prevent the API Gateway itself from becoming a single point of failure (SPOF)?
**Answer**:
1. Deploy gateway instances in an autoscaling cluster distributed across multiple Availability Zones (AZs).
2. Place a managed Layer-4 Load Balancer (like AWS NLB or Google Cloud Network Load Balancing) in front of the gateway fleet with health check probes.
3. Use global Anycast DNS (Cloudflare or AWS Route 53) to fail over between entire regions if a catastrophic regional outage occurs.
4. Keep the gateway strictly stateless so any pod can handle any incoming request.

### Q2: What are the latency trade-offs of using an API Gateway?
**Answer**:
An API Gateway typically introduces **1ms to 5ms** of latency overhead due to TLS termination, header parsing, JWT cryptographic signature verification, and Redis rate limit lookups.
However, it often **decreases end-to-end user perceived latency** for mobile clients because:
- It aggregates multiple chatty internal requests into a single round trip over high-latency cellular networks.
- It terminates TLS closer to the user at edge PoPs.
- It compresses response payloads and provides edge caching.

### Q3: How do you handle distributed tracing across the Gateway and microservices?
**Answer**:
The API Gateway acts as the trace root:
1. If the client request does not have a trace header, the gateway generates a unique standard W3C Trace Context (`traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`) or `X-Correlation-ID`.
2. The gateway injects this header into every downstream call.
3. All internal microservices propagate this trace ID when logging and when invoking subsequent downstream RPCs or publishing Kafka messages.
4. Tracing collectors (OpenTelemetry, Jaeger, Datadog) correlate all logs and spans across the entire request lifecycle.
