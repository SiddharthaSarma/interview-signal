# Real-World Design: E-Commerce Flash Sale / Ticket Booking (Amazon / Ticketmaster)

## Table of Contents
1. [Problem Statement & Scope](#problem-statement--scope)
2. [Step 1: Requirements & Constraints](#step-1-requirements--constraints)
3. [Step 2: The Core Engineering Challenge: Zero Overselling at 100k QPS](#step-2-the-core-engineering-challenge-zero-overselling-at-100k-qps)
4. [Step 3: Concurrency Control Strategies: Pessimistic vs Optimistic vs In-Memory](#step-3-concurrency-control-strategies-pessimistic-vs-optimistic-vs-in-memory)
5. [Step 4: End-to-End Flash Sale Architecture](#step-4-end-to-end-flash-sale-architecture)
6. [Step 5: The Two-Phase Reservation Pattern with TTL](#step-5-the-two-phase-reservation-pattern-with-ttl)
7. [Step 6: Distributed Transactions: The Saga Pattern with Compensations](#step-6-distributed-transactions-the-saga-pattern-with-compensations)
8. [Step 7: Deep Dive: Virtual Waiting Room & Bot Mitigation](#step-7-deep-dive-virtual-waiting-room--bot-mitigation)
9. [Interview Summary & Trade-Off Matrix](#interview-summary--trade-off-matrix)

---

## Problem Statement & Scope
Design a high-concurrency e-commerce flash sale or concert ticket booking platform like **Amazon Prime Day**, **Ticketmaster**, or **Shopee 11.11**. The system must handle millions of frantic users attempting to purchase a strictly limited inventory (e.g., 1,000 Taylor Swift tickets or 500 discounted iPhones) at the exact same second ($00:00:00$), with **strictly zero overselling**, high availability, and financial ledger integrity.

---

## Step 1: Requirements & Constraints

### Functional Requirements
1. **Browse Catalog**: Users can view items and available stock counts.
2. **Reserve Inventory**: When a user clicks *"Book Now"*, temporarily reserve the item for 10 minutes while they enter payment details.
3. **Checkout & Payment**: Execute payment via credit card or digital wallet.
4. **Order Confirmation / Release**: If payment succeeds, convert reservation to a confirmed order. If payment fails or times out after 10 minutes, release stock back to the pool.

### Non-Functional Requirements
1. **Strictly Zero Overselling**: You can never sell 1,001 items if stock is 1,000.
2. **Extreme Concurrency**: Handle $100,000\text{ requests/sec}$ traffic spikes at the start of the sale.
3. **Idempotent Payments**: Double-clicking "Pay" must never result in duplicate credit card charges.
4. **Data Integrity**: Financial ledger records and inventory updates must adhere to ACID guarantees.

---

## Step 2: The Core Engineering Challenge: Zero Overselling at 100k QPS

In standard e-commerce, updating database inventory uses:
```sql
UPDATE inventory SET stock = stock - 1 WHERE item_id = 42;
```
If 100,000 concurrent requests execute this statement simultaneously against a traditional relational database (MySQL / PostgreSQL):
1. **Row-Level Lock Contention**: All 100,000 transactions queue up waiting for the exclusive write lock on that single database row (`item_id = 42`).
2. **Database Crash**: Database connection pools exhaust immediately, CPU spikes to 100%, and the database crashes, taking down the entire website!

---

## Step 3: Concurrency Control Strategies: Pessimistic vs Optimistic vs In-Memory

```mermaid
flowchart TD
    subgraph Strat["Concurrency Locking Strategies"]
        S1["Option 1: Pessimistic Locking<br/>SELECT ... FOR UPDATE"]
        S2["Option 2: Optimistic Locking<br/>UPDATE ... WHERE version = ?"]
        S3["Option 3: In-Memory Redis Lua (Winner)<br/>Atomic DECR + Local Token Pool"]
    end

    S1 --> C1["Severe bottleneck.<br/>Blocks all other threads.<br/>Cannot exceed 500 QPS on a single row."]
    S2 --> C2["Zero blocking, but 99% of transactions fail and retry,<br/>thrashing the DB CPU."]
    S3 --> C3["Executes in single-threaded RAM.<br/>Over 100,000 QPS throughput per Redis shard.<br/>Zero database lock contention."]
```

### The Atomic In-Memory Decrement (Redis Lua)
Pre-load the inventory into a **Redis Cluster** before the sale begins:
```lua
-- Redis Lua Script for Atomic Stock Reservation
local stock_key = KEYS[1]
local user_id = ARGV[1]
local current_stock = tonumber(redis.call('GET', stock_key) or "0")

if current_stock <= 0 then
    return -1 -- Out of stock (instant reject)
end

-- Decrement stock and record temporary reservation
redis.call('DECR', stock_key)
redis.call('SET', 'reservation:' .. user_id, 'RESERVED', 'EX', 600) -- 10-minute TTL

return 1 -- Success (reserved)
```
- Because Redis executes Lua scripts **atomically in a single thread**, race conditions are physically impossible.
- Requests after the 1,000th decrement immediately receive `-1` and fail fast in $< 1\text{ms}$ without ever touching the primary database!

---

## Step 4: End-to-End Flash Sale Architecture

```mermaid
flowchart TD
    Users["100,000 Concurrent Buyers"] --> WAF["Cloud WAF / Bot Mitigation (Cloudflare)"]
    WAF --> QueueWaitingRoom["Virtual Waiting Room (Traffic Smoother)"]
    QueueWaitingRoom --> GW["API Gateway"]

    subgraph FastPath["In-Memory Reservation Tier"]
        GW --> OrderSvc["Order Service"]
        OrderSvc <--> RedisCluster[("Redis Cluster (Pre-loaded Stock + Token Pool)")]
    end

    subgraph AsyncTier["Async Checkout & Payment Pipeline"]
        OrderSvc --> Kafka["Kafka (Order Reservation Events)"]
        Kafka --> PaymentWorker["Payment & Saga Orchestrator"]
        PaymentWorker <--> PaymentGateway["Stripe / Bank Gateway"]
        PaymentWorker --> DB[("Primary Database (Postgres ACID Ledger)")]
    end
```

---

## Step 5: The Two-Phase Reservation Pattern with TTL

```mermaid
sequenceDiagram
    autonumber
    actor Buyer
    participant Order as Order Service
    participant Redis as Redis Inventory
    participant Kafka as Kafka Queue
    participant DB as Postgres Ledger

    Buyer->>Order: Click "Reserve Item"
    Order->>Redis: Atomic DECR stock via Lua
    alt Stock <= 0
        Redis-->>Order: Out of Stock
        Order-->>Buyer: 409 Sold Out
    else Stock Decremented Successfully
        Redis-->>Order: Success (Reservation Token with 10m TTL)
        Order-->>Buyer: 200 OK (Reserved! You have 10:00 to pay)
        Buyer->>Order: Submit Payment (with Idempotency Key)
        Order->>Kafka: Publish PaymentRequest
        Kafka->>DB: Write Order & Update Ledger (ACID)
        Order-->>Buyer: 200 Order Confirmed!
    end
```

### What if the user never pays? (Handling Abandoned Carts)
- The reservation key in Redis has a **10-minute TTL** (`EX 600`).
- A background worker listens for Redis key expiration events (`__keyevent@0__:expired`) or polls an order state table:
  - If 10 minutes pass without payment confirmation, the system marks the reservation as expired and increments the Redis stock (`INCR stock_key`), making the item available for another buyer.

---

## Step 6: Distributed Transactions: The Saga Pattern with Compensations

When checkout spans multiple distinct microservices (Order, Inventory, Payment, Shipping), traditional distributed two-phase commit (2PC) locks database resources and fails at high scale.

Instead, implement an **Orchestrated Saga Pattern**:

```mermaid
flowchart LR
    Saga["Saga Orchestrator"] --> S1["1. Reserve Stock (Inventory Svc)"]
    S1 --> S2["2. Charge Card (Payment Svc)"]
    S2 --> S3["3. Create Shipment (Fulfillment Svc)"]
    
    S2 -. "Payment Declined!" .-> Compensate["Compensating Transaction:
    Release Stock in Inventory Svc"]
```

- Each step has a corresponding **Compensating Action**:
  - `Reserve Stock` $\longleftrightarrow$ `Release Stock`
  - `Charge Card` $\longleftrightarrow$ `Issue Refund`
- If payment fails at Step 2, the orchestrator triggers the compensating transaction, immediately restocking the inventory without manual human intervention.

---

## Step 7: Deep Dive: Virtual Waiting Room & Bot Mitigation

### 1. Virtual Waiting Room (Traffic Throttling)
When 1,000,000 users visit the page at 00:00:00, allowing all 1M users to hit the application servers causes network interface saturation.
- Implement a **Virtual Waiting Room** (e.g., Cloudflare Waiting Room or AWS Lambda@Edge):
  - Users are queued at the CDN edge.
  - The edge issues a cryptographically signed ticket with an estimated wait time.
  - The edge releases traffic into the backend at a controlled, steady pace (e.g., 5,000 users per second).

### 2. Preventing Automated Scalper Bots
- Require **reCAPTCHA Enterprise / Cloudflare Turnstile** before enabling the "Reserve" button.
- Enforce strict per-user and per-payment card limits (maximum 1 item per verified national ID/phone number).

---

## Interview Summary & Trade-Off Matrix

| Component | Selected Strategy | Alternative | Justification |
|---|---|---|---|
| **Inventory Decrement** | In-Memory Redis Cluster via Lua Script | Database `UPDATE ... WHERE stock > 0` | Achieves 100k+ QPS without database row locking; eliminates overselling |
| **Reservation Flow** | 2-Phase Reservation with 10-min TTL | Immediate full payment checkout | Gives human users time to enter credit card info without race conditions |
| **Cross-Service Transactions** | Orchestrated Saga with Compensations | Two-Phase Commit (2PC) | Prevents distributed locks from stalling services during high-traffic checkout spikes |
| **Traffic Shaping** | Edge Virtual Waiting Room | Direct server load balancing | Protects edge gateways from being overwhelmed by catastrophic burst volume |
