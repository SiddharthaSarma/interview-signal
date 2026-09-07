# Messaging & Async Processing — Interview Guide

## Table of Contents
1. [Why Async?](#why-async)
2. [Synchronous vs Asynchronous](#synchronous-vs-asynchronous)
3. [Message Queues](#message-queues)
4. [Pub/Sub Systems](#pubsub-systems)
5. [Kafka Deep Dive](#kafka-deep-dive)
6. [Delivery Guarantees](#delivery-guarantees)
7. [Ordering Guarantees](#ordering-guarantees)
8. [Idempotency](#idempotency)
9. [Dead Letter Queues](#dead-letter-queues)
10. [Backpressure & Flow Control](#backpressure--flow-control)
11. [Event-Driven vs Request-Driven](#event-driven-vs-request-driven)
12. [Sagas](#sagas)
13. [Choosing a Queue](#choosing-a-queue)
14. [Interview Questions](#interview-questions)
15. [Quick Reference Card](#quick-reference-card)

---

## Why Async?

Synchronous request/response forces the user to wait for *everything*. Async lets you:

1. **Respond fast** — ack immediately, do the work later
2. **Decouple** — producers don't know or care about consumers
3. **Buffer spikes** — queue absorbs traffic bursts instead of the DB
4. **Parallelize** — fan-out work to many workers
5. **Retry safely** — failed work is retried without blocking the user

```mermaid
flowchart TD
    subgraph Sync["Synchronous (user waits for everything)"]
        C["Client"] --> OA["Order API"] --> DB1["DB"] --> E["Email"] --> S["SMS"] --> N["Notification (2s total)"]
    end
    subgraph Async["Async (user waits only for the ack)"]
        C2["Client"] --> OA2["Order API"] --> DB2["DB"] --> Ack["ack! (50ms)"]
        OA2 --> Q["Queue"]
        Q --> EW["Email worker"]
        Q --> SW["SMS worker"]
        Q --> NW["Notification worker"]
    end
```

---

## Synchronous vs Asynchronous

| Aspect | Synchronous | Asynchronous |
|--------|-------------|--------------|
| **User experience** | Waits for full result | Gets ack, result later |
| **Coupling** | Tight (caller knows callee) | Loose (producer/consumer) |
| **Failure handling** | Inline retry/timeout | Queue-based retry, DLQ |
| **Latency** | Sum of all dependencies | Fast ack + eventual work |
| **Consistency** | Natural (inline) | Eventual, needs idempotency |
| **When to use** | Must know the result now (auth, payment confirm) | Email, notifications, media processing, feed fan-out, analytics |

**Interview framing:** *"I keep the critical path synchronous and push everything else onto a queue. The rule: if the user doesn't need the result in the response, it doesn't belong in the request path."*

---

## Message Queues

### The Core Abstraction
```mermaid
flowchart LR
    P["Producer"] --> Q["Queue<br/>(FIFO-ish buffer)"] --> C["Consumer(s)"]
```

- Messages are dequeued when consumed (removed or acknowledged)
- Each message goes to ONE consumer (work queue)

### Key Properties
| Property | Meaning |
|----------|---------|
| **Work queue** | Point-to-point: each message processed by exactly one consumer |
| **Pub/Sub** | Fan-out: each message delivered to all subscribers |
| **Persistence** | Messages survive broker restart (disk-backed) |
| **Ordering** | Per-partition/per-key ordering (Kafka) or FIFO (SQS FIFO) |
| **At-least-once** | Message may be delivered more than once → idempotent consumers |
| **Ack** | Consumer tells broker "I finished this" → broker deletes it |

### Queue vs Pub/Sub
| | Queue | Pub/Sub |
|--|-------|---------|
| Delivery | One consumer | All subscribers |
| Use | Jobs, tasks, work distribution | Events, fan-out, streaming |
| Examples | RabbitMQ, SQS, Celery | Kafka, SNS, Pub/Sub, Redis Pub/Sub |
| Backlog | Single consumer group drains it | Each subscriber has own offset |

---

## Pub/Sub Systems

Event **broadcasting**: producers publish events; any number of independent subscribers react.

```mermaid
flowchart LR
    Pub["Publish 'order.placed'"] --> Topic["Topic"]
    Topic --> SI["Search indexer"]
    Topic --> AP["Analytics pipeline"]
    Topic --> NS["Notification service"]
    Topic --> FD["Fraud detection"]
```

**Advantages**
- New consumers join without touching producers (Open/Closed principle)
- Teams own their subscriptions — no central orchestration
- Enables event sourcing, CQRS, and stream processing

**Disadvantages**
- No immediate response channel — eventual by nature
- Debugging flows across systems is harder (correlation IDs, tracing)
- Delivery/ordering guarantees need design (offsets, partitions, DLQs)

---

## Kafka Deep Dive

Kafka is a **distributed, partitioned, replicated commit log** — messages are appended to logs, consumers track their own position (offset).

### Core Concepts
| Concept | Description |
|---------|-------------|
| **Topic** | A named stream of records (e.g., `order.events`) |
| **Partition** | An ordered, append-only log; parallelism unit |
| **Offset** | Consumer's position within a partition |
| **Broker** | A Kafka server; a cluster has many brokers |
| **Replication** | Each partition has N replicas across brokers (leader + followers) |
| **Consumer group** | Group of consumers; each partition is consumed by one member |
| **Retention** | Logs are kept for a time/size (default 7 days) — replayable |

```mermaid
flowchart LR
    subgraph Topic["Topic 'orders' (3 partitions)"]
        P0["part 0<br/>[o1][o4][o7]"]
        P1["part 1<br/>[o2][o5][o8]"]
        P2["part 2<br/>[o3][o6][o9]"]
    end
    P0 --> C1["c1"]
    P1 --> C2["c2"]
    P2 --> C2
    subgraph GA["Consumer group A"]
        C1
        C2
    end
    P0 -. "own offsets" .-> GB["Consumer group B<br/>(sees everything)"]
    P1 -. "own offsets" .-> GB
    P2 -. "own offsets" .-> GB
```

### Ordering in Kafka
- **Order guaranteed only within a partition** (not across a topic)
- Route related messages to the same partition via a **key**: `key = user_id` → all of a user's events in order

### Key semantics
```
Producer:  acks=0 (fire and forget) | acks=1 (leader acked)
           | acks=all (leader + ISR acked → no loss)
Consumer:  auto-commit offsets | manual commit after processing
           at-least-once (default, re-process on crash)
           at-most-once (commit before processing, may skip)
           exactly-once (transactions/IDEMPOTENT producer — rare cost)
```

### Kafka vs RabbitMQ
| | Kafka | RabbitMQ |
|--|-------|----------|
| Model | Distributed commit log | Broker + queues |
| Throughput | Very high (100k+ msg/s per broker) | Lower (tens of thousands) |
| Ordering | Per-partition | Per-queue (with caveats) |
| Replay | Yes (retention + offsets) | No (messages consumed) |
| Routing | Topics, no complex routing | Exchanges with binding keys |
| Best for | Event streaming, replay, analytics, CDC | Work queues, RPC-style tasks, per-message routing |

---

## Delivery Guarantees

The three levels — a core interview topic:

| Guarantee | Meaning | How |
|-----------|---------|-----|
| **At-most-once** | Message delivered 0 or 1 times — possible loss | Ack/commit before processing |
| **At-least-once** | Delivered 1+ times — possible duplicates | Process then ack; retries on failure |
| **Exactly-once** | Delivered exactly once — no loss, no duplicates | Idempotent consumers + dedup (or transactional brokers) |

### The reality
**Exactly-once across a real distributed system is effectively impossible** in general. What systems actually do:
- *Exactly-once processing* on one engine (Kafka with idempotent producer + transactional consumers)
- *Effectively-once* end-to-end = **at-least-once delivery + idempotent consumers** (the pragmatic standard)

```
Practical recipe:
1. Broker gives at-least-once (acks=all, retries)
2. Consumer processes idempotently (dedup by message ID in DB)
3. Result: no duplicates visible to the system, no data loss
```

---

## Ordering Guarantees

| Need | Solution |
|------|----------|
| Order per entity (per user, per order) | Partition by entity key (Kafka) / FIFO queue per entity (SQS FIFO) |
| Strict global order | Rarely needed; only one partition/consumer (kills parallelism) |
| Eventual order (log/timeline) | Accept per-partition order + timestamps |
| Cross-system causal order | Not in a queue — use versioning/state machine in the store |

**Key tension:** global ordering ⟷ parallelism. You get one or the other. Say that explicitly in interviews.

---

## Idempotency

**Idempotent operation:** repeating it produces the same result as doing it once. The *safety net* for at-least-once delivery.

### Examples
```
❌ Non-idempotent:  charge $10 to card (twice → $20!)
✅ Idempotent:      charge order#123 (second time → "already charged")
❌ Non-idempotent:  increment counter (twice → +2)
✅ Idempotent:      set counter to value from event (same value twice)
```

### How to make consumers idempotent
1. **Idempotency key:** client/broker includes a unique ID; consumer checks a dedup table (unique index) before processing
2. **Version/state guard:** process event only if it's the next expected state (state machine)
3. **Natural idempotency:** `INSERT ... ON CONFLICT DO NOTHING`, `UPDATE ... WHERE status = 'pending'`

```mermaid
flowchart TD
    E["Worker receives event E(id=abc)"] --> Chk{"exists(processed_events, abc)?"}
    Chk -- "yes → skip (already done)" --> Done["Done"]
    Chk -- "no" --> Proc["Process"] --> Ins["INSERT processed_events(abc)<br/>(atomic with work via same txn)"]
    Ins --> Done
```

**Interview answer:** *"We accept at-least-once from the broker and make every consumer idempotent — a dedup table keyed by message ID, or a state-machine guard. That gives us 'effectively once' without the cost of distributed transactions."*

---

## Dead Letter Queues

**Dead Letter Queue (DLQ):** where messages that failed permanently go for inspection.

```mermaid
flowchart LR
    MQ["Main queue"] --> C["consumer"]
    C -- "success" --> Ack["ack"]
    C -- "retry N times, still failing" --> DLQ["DLQ"]
    DLQ --> Inspect["human/alerts inspect,<br/>replay or drop"]
```

### Design decisions
| Question | Default answer |
|----------|----------------|
| How many retries? | 3–5 with exponential backoff (+ jitter) |
| When does it go to DLQ? | Retry budget exhausted, or poison message (unparseable) |
| What happens to DLQ messages? | Alert → inspect → fix payload → replay → or archive |
| What causes poison messages? | Schema change, bad payload, permanent validation failure |

**Why it matters in interviews:** shows you handle *failure*, not just happy path. *"A poison message shouldn't block the queue — after N retries it moves to a DLQ so the queue keeps flowing and an alert tells us to look at it."*

---

## Backpressure & Flow Control

When producers outpace consumers:

### Strategies
| Strategy | How | When |
|----------|-----|------|
| **Buffer (queue)** | Unbounded queue absorbs bursts | Spikes are short; queue can drain later |
| **Bounded queue + reject** | Queue at capacity → reject new work (429/503) | Producers can retry later |
| **Rate limiting** | Limit producer ingress | Fixed upstream capacity |
| **Backpressure signal** | Consumer reports lag → producers slow down | Kafka consumer lag monitoring |
| **Drop oldest / sample** | Shed load deliberately | Metrics/telemetry where loss is OK |
| **Scale consumers** | Add workers when lag grows | Horizontal autoscaling (KEDA) |

### The queue-full scenario
```mermaid
flowchart LR
    P["Producer rate 10k/s"] --> Q["Queue (capacity 100k)"]
    Q --> C["Consumer rate 2k/s"]
    Q --> X["queue fills in ~12s"]
    X --> O["options: scale consumers,<br/>reject new work, or accept<br/>the workload can't be served"]
```

**Interview favorite:** *"What happens if the queue grows unboundedly?"* → Monitor lag, set alert thresholds, auto-scale consumers, and design producers to handle rejection gracefully.

---

## Event-Driven vs Request-Driven

| | Request-driven (REST) | Event-driven (async) |
|--|------------------------|----------------------|
| Interaction | Ask → get answer | Emit → someone reacts |
| Coupling | Tight (knows endpoints) | Loose (knows event schema) |
| Latency | Synchronous | Eventually consistent |
| Traceability | Request ID | Correlation ID + event log |
| Failure | Caller retries | Queue retries + DLQ |
| When | CRUD, admin, queries | Cross-service side effects, streams, analytics |

**Both coexist:** REST for commands/queries (the user-facing path), events for everything that happens *because* of them (notifications, indexing, analytics, fan-out).

---

## Sagas

A **saga** is the pattern for long-running business transactions across services — a sequence of local transactions with **compensating actions** on failure.

```mermaid
sequenceDiagram
    participant O as Order service
    participant P as Payment service
    participant I as Inventory service
    participant S as Shipping service
    O->>O: create order (pending)
    O->>P: charge card
    P-->>O: fails!
    O->>I: reserve stock
    I-->>I: compensate: release stock
    O->>S: create shipment
    S-->>S: compensate: cancel shipment
```

| Orchestration | Choreography |
|---------------|--------------|
| One coordinator tells each service what to do | Each service emits events, others react |
| Central logic, easier to trace | Decentralized, no single point of failure |
| Coordinator is a SPOF + coupling | Harder to see the full flow |

**Interview line:** *"Distributed transactions via 2PC are too slow and block on failures. For a multi-service order flow I use a saga: local transactions per service, and if one fails, compensating transactions undo the previous steps. I'd orchestrate it centrally for visibility, or choreograph it with events if the flow is simple."*

---

## Choosing a Queue

| Need | Pick |
|------|------|
| Simple job queue, low ops | **SQS / RabbitMQ** |
| Strict FIFO per key | **SQS FIFO / RabbitMQ** |
| High-throughput event streaming, replay, analytics | **Kafka** |
| Fan-out notifications | **SNS / Kafka (consumer groups)** |
| Redis already in stack, small-scale pub/sub | **Redis Pub/Sub** (no persistence!) |
| Exactly-once-ish semantics | **Kafka + idempotent consumers** |

---

## Interview Questions

### Q1. Why use a message queue at all?
To decouple producers from consumers, buffer traffic spikes, and remove slow work from the user request path. A queue turns a fragile synchronous chain (order → email → SMS → push, all inline) into fast ack + reliable background processing, with retries and DLQs for failure handling.

### Q2. What's the difference between a queue and pub/sub?
A queue delivers each message to exactly one consumer (work distribution). Pub/sub broadcasts each message to every subscriber (event fan-out). SQS is a queue; Kafka topics with multiple consumer groups behave like pub/sub while preserving per-partition order.

### Q3. How does Kafka guarantee ordering?
Order is guaranteed **per partition**, not per topic. Producers route related records to the same partition by key (e.g., `user_id`), so all of a user's events land in one partition and are consumed in order. Global ordering would require a single partition — killing parallelism — so per-partition order is the standard trade-off.

### Q4. At-least-once vs exactly-once — what do you actually deploy?
At-least-once delivery from the broker, then **idempotent consumers** (dedup by message ID or state-machine guard) → effectively-once end to end. True exactly-once across a whole distributed system is impractical; transactional Kafka helps within a single stream but is expensive and not a general solution.

### Q5. What is a DLQ and why do you need one?
A dead-letter queue holds messages that exhausted retries. Without it, one poison message blocks the queue forever and hides the failure. With it, the main queue keeps flowing, an alert fires, and an operator inspects/replays/fixes the bad messages.

### Q6. Your consumer is slow and the queue is backing up. What do you do?
First, measure consumer lag (offsets vs latest). Options: scale consumers (more partitions/workers — but per-partition order limits parallelism), optimize the consumer work (batching, parallelism within partition), check for a hot key/partition skewing load, and apply backpressure/rate limiting if producers can't be slowed. Add lag alerts so it never becomes a surprise.

### Q7. How do you ensure a message is processed exactly once in a payment system?
Design for at-least-once + idempotency: the payment request carries an idempotency key (order ID). The payment service has a unique constraint on it — a duplicate event finds the existing record and returns the same result instead of charging again. Combine with a state machine (pending → succeeded) so retries can't re-apply side effects.

### Q8. Kafka vs RabbitMQ — when do you pick each?
Kafka for event streaming: high throughput, replayable logs, per-partition ordering, analytics/CDC. RabbitMQ for classic work queues and routing: lower throughput but rich exchange routing, immediate queue semantics. If I need to replay history or feed multiple independent systems, Kafka; if I have discrete jobs with routing needs, RabbitMQ.

---

## Quick Reference Card

```
MESSAGING CHEAT SHEET
────────────────────────────────────────────────────────────
WHY:       fast ack · decouple · buffer spikes · retry safely
QUEUE:     1 message → 1 consumer (jobs)    PUB/SUB: 1 → all (events)
KAFKA:     partitioned commit log · order per partition
           · replay via offsets · consumer groups
GUARANTEES: at-most-once (loss) · at-least-once (dup, standard)
           · effectively-once = at-least-once + idempotent consumer
ORDERING:  per-key partition routing; global order = no parallelism
IDEMPOTENCY: dedup table · state-machine guard · ON CONFLICT DO NOTHING
FAILURE:   retry w/ backoff → DLQ → alert → replay
BACKPRESSURE: bounded queues · rate limit · scale consumers · shed load
SAGA:      local txns + compensating actions (no 2PC)
────────────────────────────────────────────────────────────
```
