# System Design Interview Framework — The Complete Approach

A system design interview is not a test of memorized architectures. It is a simulation of an **architectural engineering meeting** where you drive the technical discussion, validate ambiguous requirements, make calculated trade-offs, and show how the system behaves when parts of it fail.

The interviewer is grading **how you think and communicate**, not whether your boxes match a reference diagram. Requirements are the contract you will be held to at every later decision. If you skip clarification, every later choice becomes an unstated assumption.

---

## The 45-Minute Interview Timeline

```mermaid
gantt
    title 45-Minute System Design Interview Breakdown
    dateFormat X
    axisFormat %s min
    section Phases
    Clarify goals and requirements :active, 0, 7
    Capacity and scale estimation : 7, 12
    API, data model and high-level architecture : 12, 27
    Data modeling and storage decisions : 27, 32
    Deep dives, failures and trade-offs : 32, 42
    Wrap-up, risks and questions : 42, 45
```

| Phase | Budget | Outcome you must reach |
|---|---|---|
| Clarify | 5–7 min | A prioritized requirement contract: 3–4 core flows, scale, SLOs, consistency, constraints and out-of-scope items |
| Estimate | 5 min | QPS, storage, bandwidth and working-set numbers that justify (or rule out) architecture choices |
| Design | 15–20 min | APIs, data model and one end-to-end request/event flow with every box tied to a requirement |
| Deep dive | 8–10 min | The 2–3 highest-risk decisions, alternatives, failure behavior and a defended decision |
| Wrap-up | 2–3 min | Restate the contract, state known risks, describe what you would validate next |

The exact split shifts with the prompt. A short 30-minute round spends less time on estimation and goes straight to the core flows and one deep dive. Say your plan out loud so the interviewer can steer the depth.

---

## Step 1: Clarify Scope, Goals & Requirements (5–7 min)

> **Golden rule:** never start drawing architecture immediately. Turn an ambiguous prompt into a prioritized, testable requirement contract first.

### Business goals and success criteria

Ask why the business is building this and which outcome matters most. A notification system optimizing for delivery volume is a different design from one optimizing for quiet hours and opt-out compliance. Feed growth, payment conversion, streaming rebuffering and support cost are different objectives; state the primary success metric and the guardrail metric (for example "raise feed engagement without increasing p95 or moderation incidents").

### Functional requirements (what the system does)

Aim for **3 to 4 core user flows** and confirm priority. Say: *"To ensure we dive deep into the most critical architecture, let's agree on the primary user actions and their priority. Is the read path or write path more important? Which of these should be out of scope for this round?"*

- Feature A: does the user create or upload content?
- Feature B: how does the user consume it (read path)?
- Feature C: what search, ranking, real-time update, notification or admin behavior matters?
- Explicitly name **out-of-scope** items (billing, admin tools, fraud review, migration) and offer to pick them up if time permits.

### Requirement clarification checklist

Use this checklist every time. Aim for 4–6 high-value questions now and return for any missing lens as the design opens up.

| Lens | Questions to ask | What it changes in the design |
|---|---|---|
| Business goals and success metric | "What outcome matters most? What is the primary metric and the guardrail?" | Prioritization, SLOs, ranking/recommendation choices, cost tolerance |
| Functional scope | "Which 3–4 user flows matter? Which are P0/P1/P2? What is explicitly out of scope?" | The deep-dive topics, data model and API surface |
| Scale and growth | "DAU/MAU, actions per user per day, peak factor, read:write ratio, growth rate?" | Sharding, queues, cache/CDN, capacity headroom |
| Latency and availability | "Target p50/p95/p99 per read and write path? Availability target? Which failures may degrade?" | Synchronous vs async, replication, caching, fallback behavior |
| Consistency and correctness | "Which entities need read-your-writes, strong consistency, ordering, or exactly-once effects? What staleness is acceptable?" | CAP/PACELC trade-off, quorum, idempotency, dedupe, reconciliation |
| Security and compliance | "Who can do what? Multi-tenant? PII? Encryption? PCI/HIPAA/GDPR or data-residency constraints? Audit requirements?" | AuthN/AuthZ, tenant isolation, key management, retention, audit storage |
| Cost constraints | "Is there a cost ceiling, unit-economics target, or charge-back model? Egress/storage budget?" | Tiering, cache/CDN strategy, consistency and durability choices, reserved capacity |
| Disaster recovery | "RTO/RPO for each tier? Single-AZ, multi-AZ or multi-region? Backup and restore requirements?" | Replication topology, backup/restore, active-passive vs active-active, runbooks |
| Data retention and lifecycle | "How long is each record kept? What must be deletable or archived? What is the legal hold/expiry policy?" | TTL, cold storage, deletion pipeline, index cleanup, capacity |
| Abuse and fraud | "Spam, bots, scraping, fake accounts, payment fraud, account takeover, content moderation?" | Rate limits, risk scoring, WAF, identity signals, review queues |
| Observability and operations | "What SLIs/alerts are required? Existing tracing/metrics platforms? Who operates it? Rollback expectations?" | Instrumentation, cardinality budget, deploy strategy, error budgets |
| Existing infrastructure constraints | "Existing databases, cloud/on-prem, identity provider, message bus, team skills, deadline, migration path?" | Build vs buy, reuse, phased migration, operable complexity |
| Explicit out-of-scope items | "Which adjacent features should I name but not design?" | Keeps the round focused and prevents hidden scope creep |
| Requirement prioritization | "If latency and consistency conflict, which wins? If cost and freshness conflict, which wins?" | The defended trade-offs and degradation policy |

### Making the contract explicit

After clarifying, restate the contract in one breath and label assumptions as assumptions, not guarantees. For example:

> "So: 50M DAU, roughly 20 writes and 200 reads per user per day, p95 feed read under 200 ms, 99.99% availability, eventual consistency up to 5 seconds for feeds, but payment ledger writes must be strongly consistent and idempotent. Global users, US and EU data residency; budget matters, so multi-region active-active is a P2. For this round I will design publish, feed read and ranked hydration, and treat ads and analytics as out of scope. Correct me if I have the priorities wrong."

That summary proves you listened, makes assumptions open to correction, and becomes the contract you point to when defending later decisions.

### Non-functional requirement calibration

Non-functional requirements are where most senior/staff interviews are won or lost. For each one, state a **metric**, a **target**, and the **architectural implication**:

- **Availability vs consistency:** social feeds and YouTube views usually favor availability with bounded staleness; payments, inventory reservations and seat assignments require strong consistency and idempotent recovery. Ask per entity, not once for the whole system.
- **Latency SLAs:** define p50/p95/p99 per path. A 100 ms read target that excludes ranking compute is not the same as a 100 ms target for the entire response. Name the tail-latency source (fan-out, cross-region call, model inference, lock contention).
- **Scale:** global or single-region, read:write ratio, daily volume, peak multiplier, and growth. Say whether numbers are assumptions, targets or derived estimates.
- **Durability and retention:** "11 nines" is a storage-provider durability property; your system still needs a retention, replication and restore policy. State what data may be lost and how it is reconstructed.
- **Degradation:** what must keep working when a dependency is unavailable? "Serve stale feed for 60 seconds" and "reject checkout writes when the ledger cannot be reached" are both valid, but they must be stated deliberately.

### Prioritizing when objectives conflict

Real requirements conflict. Do not paper over the conflict by claiming every property is "high". Make the priority visible:

1. Restate the conflict: *"Strong consistency per reservation raises write latency and may reduce availability; serving a stale reservation risks overselling. Which is the hard constraint?"*
2. Offer a tiered design: strong consistency for the invariant-bearing write, eventual consistency and caching on read surfaces.
3. State what you will sacrifice and what would make you revisit the choice.
4. Park lower-priority asks explicitly: *"I'll note global active-active as a P2; the first design is multi-AZ with an async DR region."*

---

## Step 2: Back-of-the-Envelope Capacity Estimation (5 min)

The purpose of estimation is to **justify architectural decisions**, not to show off arithmetic. Work QPS → storage → bandwidth → instances/RAM/cache, round hard, and end each calculation with a decision implication.

```mermaid
flowchart LR
    DAU["Active Users (DAU)"] --> QPS["Traffic (QPS / RPS)"]
    QPS --> Storage["Storage per Day/Year"]
    QPS --> BW["Network Bandwidth (Gbps)"]
    Storage --> Mem["Working Set / Cache RAM"]
    QPS -.-> Arch1["Sharding / Clustering"]
    BW -.-> Arch2["CDN / Origin Shield"]
    Mem -.-> Arch3["Redis Cluster Sizing"]
```

### Essential conversions

- 1 day = $86{,}400$ seconds $\approx 10^5$ seconds.
- 1 million requests/day $\approx 1{,}000{,}000 / 86{,}400 \approx 11.6$ QPS average; the quick interview approximation is about 10 QPS.
- 100 million requests/day is about 1,160 QPS average; at a 2–3× peak factor that is roughly 2,300–3,500 QPS.
- Storage per year = daily writes × bytes per record × 365. Add indexes, replication factor, snapshots and retention separately; do not hide them in "one record".
- Bandwidth (Gbps) = requests/sec × payload bytes × 8 / $10^9$.
- Working set for caching = unique hot items × item size. The 80/20 rule is a starting assumption for skew, not a proof that 20% of daily content is always the cache size. State the hot fraction, replication, overhead and headroom.

### Notes, measurements and decisions

- Show a formula line, a rounded result, and an implication: *"At 18k writes/s at peak, one primary is not enough; that is the moment to justify partitioning, a queue, or a write-behind path."*
- Include daily retention and 1-year/5-year growth: *"100M × 1 KB = 100 GB/day, about 36.5 TB/year; with 3× replication and 5 years that is roughly 550 TB before dedupe and compression."*
- Call out what would change the decision: *"If peak is 10× average instead of 3×, the buffer and shard count change."*
- For global media, estimate egress and cache hit ratio before choosing CDN topology; egress can dominate compute cost.
- Round to one stack digit. Precision is not the point; a defensible order of magnitude and its consequence are.

---

## Step 3: API Design & High-Level Architecture (15–20 min)

### API design checklist

Define 3–5 core endpoints before or while drawing components. An API is the contract between clients and services and often reveals the data model.

```http
POST /api/v1/posts
Authorization: Bearer <token>
Idempotency-Key: 8f3c1a52-...
Content-Type: application/json
{
  "content": "Hello world",
  "media_ids": ["img_9281"]
}
-> 201 Created { "post_id": "p_83910", "created_at": 1714589200 }
```

- **Authentication and authorization:** who is the caller, what ownership/tenant checks apply, where tokens are validated, and what happens on revocation.
- **Pagination:** cursor/keyset pagination for large collections, never unbounded offset scans. Return `next_cursor` and define stable ordering.
- **Idempotency:** writes that can be retried carry a client idempotency key; the service stores key → result/state and replays the same response. Exactly-once *effects* come from idempotent handlers, not from retrying forever.
- **Error handling:** consistent status/error codes for validation, not-found, conflict, rate limit, dependency timeout and partial failure. Say what is retried by the client vs by the server.
- **Versioning and evolution:** additive JSON fields, versioned APIs where needed, and a compatibility rule for old clients.
- **Rate limits and quotas:** per-user/tenant/path limits at the edge or gateway, with a defined fail-open/fail-closed policy.
- **Sync vs async contract:** a 202/queued response must expose a status endpoint or completion event; don't make a long operation look like a synchronous 200.

### Draw the end-to-end skeleton

Start with the skeleton every interviewer recognizes: client → load balancer/gateway → stateless app/service → cache → primary/replica data store → async queue/worker → object storage. Then add only what the requirements demand, and narrate one request as you draw.

```mermaid
flowchart TD
    Client["Client Devices (Mobile / Web)"] --> CDN["CDN (Static & Edge Cache)"]
    Client --> DNS["Anycast DNS"]
    DNS --> ALB["Load Balancer"]
    ALB --> GW["API Gateway (AuthN, Rate Limit, TLS)"]
    GW --> SvcWrite["Write Service"]
    GW --> SvcRead["Read / Query Service"]
    SvcWrite --> PrimaryDB[("Primary DB (Writes)")]
    PrimaryDB -. "replication" .-> ReplicaDB[("Read Replicas")]
    SvcRead <--> Cache["Redis / CDN Cache"]
    SvcRead <--> ReplicaDB
    SvcWrite --> Queue["Message Broker (Kafka / SQS)"]
    Queue --> Workers["Async Worker Fleet"]
    Workers --> Blob["Object Storage"]
```

For every box, finish the sentence: *"I am adding this because requirement ___ needs ___; the cost is ___."* If you cannot finish it, leave the box out. Say what is synchronous (on the user's critical path) versus asynchronous (eventually processed), and where a retry or duplicate can occur.

### Stop at the right depth

Spend the diagram on the **primary read path and write path**. Note secondary flows (notifications, analytics, admin, deletion) in one sentence and revisit them if time allows. A narrated end-to-end flow that finishes on time beats a perfect first half that never reaches storage.

---

## Step 4: Data Modeling & Storage Strategy (5 min)

State what database engine you choose and **why**. A database name is not a data model.

| Requirement | Preferred DB | Justification |
|---|---|---|
| ACID transactions, balances, relational foreign keys | **Relational SQL** (PostgreSQL, MySQL) | Strong consistency, constraints, transactions, familiar operational tooling |
| High-throughput key lookups by ID | **Key-value / wide-column NoSQL** (DynamoDB, Cassandra) | Predictable access by partition key, horizontal partition scaling; limited joins/query flexibility |
| Append-heavy logs, chat, time-series events | **Wide-column / time-series** (Cassandra/ScyllaDB, ClickHouse) | Sequential writes, TTL and time-window queries; model the partition key carefully |
| Full-text, fuzzy and log search | **Search engine** (Elasticsearch/OpenSearch) | Inverted indexes, analyzers, BM25; near-real-time index lag and cluster operations are costs |
| Large files/media/backups | **Object storage** (S3/GCS) | Durable cheap blobs, lifecycle tiering, presigned access; not a low-latency metadata DB |

- **Define entities and access patterns:** primary key, secondary indexes, partition/shard key, hot-key mitigation, and the queries each index serves. Avoid unbounded scans.
- **State the consistency model per entity:** strong/linearizable for the ledger or inventory reservation; read-your-writes for user edits; bounded eventual for feeds and counters.
- **Data lifecycle:** TTL, archive, deletion (hard vs soft), retention, backups and restore. "We'll delete it later" is not a lifecycle.
- **Schema evolution:** additive columns, versioned schemas, dual write/read, online backfill, index rebuild and rollback. State the compatibility policy.
- **Normalization vs denormalization:** choose denormalization for read latency and say what must repair the copies.

---

## Step 5: Deep Dive, Bottlenecks & Trade-Offs (10–12 min)

The senior/staff differentiator is demonstrating how the system handles real-world failures and trade-offs. Pick the 2–3 highest-risk components and go deep. Do not deep dive a component the requirements do not stress.

```mermaid
flowchart TD
    P1["1. Single Point of Failure"] --- S1["Multi-AZ + tested failover"]
    P2["2. Database Write Bottleneck"] --- S2["Index/partition, queue, shard, batch; beware hot keys"]
    P3["3. Thundering Herd / Cache Stampede"] --- S3["Request coalescing, jitter, leases, stale-while-revalidate"]
    P4["4. Cascading Failure"] --- S4["Timeouts, retries with budget, circuit breakers, bulkheads, load shedding"]
    P5["5. Hot Partition / Celebrity"] --- S5["Key salting, separate read path, aggregation, pre-split counters"]
```

A complete deep-dive decision has five parts:

1. **Requirement** that forces the choice.
2. **Mechanism** (how it works, including failure handling).
3. **Alternative** and when the alternative wins.
4. **Cost** (latency, consistency, operational complexity, money).
5. **Validation** (the test, drill, metric or review that proves it).

Include at least one deep dive on **consistency/idempotency/failure recovery** and one on **scaling the hot path**. If the system stores money, inventory or unique assignments, explain how duplicate effects are prevented at the durable state, not just at the gateway. If it serves media or feeds, explain cache behavior under stampede and origin failure.

---

## Driving the Interview & Managing the Clock

You own the round. The interviewer may have a rubric with required topics, but you should still make the path obvious:

- **Start with a plan:** *"I'll clarify for five minutes, estimate, sketch the API and architecture, then spend the last ten minutes on reservation correctness and failure recovery."*
- **Signpost transitions:** *"I have enough requirements; I'm moving to estimates."* Announce when you are parking a topic: *"I'll note multi-region as a deep-dive item and continue the write path."*
- **Checkpoint with the interviewer:** after clarification, after the first architecture sketch and before the deep dive. Ask if they want you to go in a different direction.
- **Keep the clock visible:** if you are at minute 25 with no data model, say so and choose what to simplify. A finished story with known risks scores better than a partial perfect subsystem.
- **Narrate intent:** the interviewer cannot grade a silent diagram. Explain why a queue is introduced, why a cache is safe, and why a database choice follows from access patterns.
- **Close the loop:** at wrap-up, map requirements to components, name the top risks and the next validation step. If something was out of scope, say where you parked it.

---

## Communicating Trade-Offs

A weak answer lists technologies. A strong answer exposes the decision and its cost:

- Use the pattern: *"For requirement R, I choose A over B because of C; I accept D; if E changes, I would revisit."*
- Quantify when you can: *"Read-through caching cuts p95 from 40 ms to 8 ms at a 90% hit ratio, but invalidation lags by up to 2 s."*
- Name the failure mode of your chosen option: *"If the Redis cluster loses state, reservations fall back to a durable DB check and the waiting room absorbs the load."*
- Distinguish **assumptions** from **guarantees**. If a number is a business estimate, say so.
- Commit to a recommendation. "It depends" without a decision is a red flag. Say what it depends on and which branch you are taking.
- Separate **reversible** (cache TTL, feature flag) from **one-way-door** decisions (partition key, ledger model, E2EE semantics) and spend more time on the one-way doors.

---

## Handling Interruptions & Scope Changes

Interviewers interrupt to test control and to steer toward rubric areas. Handle it explicitly:

1. **Acknowledge and decide:** *"Good question — strong consistency for the ledger. Let me park the notification detail and answer that now."*
2. **If it is a new non-functional requirement**, add it to the contract and assess impact: which component, which failure mode, which SLO changes?
3. **If it is a scope change**, confirm whether it replaces or extends current scope. Restate the revised contract in one sentence and say what you will simplify to stay on time.
4. **If you do not know the answer**, say what you know, what you would check and the decision you would make under the stated assumption. Do not invent a product limit.
5. **Park and return:** keep a visible list of parked items and explicitly come back if time allows. Never let an interruption erase an already promised requirement.
6. **When the interviewer pushes back on a choice,** defend with requirement and mechanism, not authority: *"The requirement is idempotent payment effects; a distributed lock alone breaks on expiry, so I persist the idempotency key with a unique constraint."*

---

## Justifying Technology Selection

For every major technology, answer four questions: **requirement**, **capability**, **alternative**, **cost**. "It scales" is not a justification.

- Start from the access pattern: point lookup, range scan, full-text, fan-out, append log, large blob, joins, time-window aggregation.
- Explain why a simpler option fails the requirement (single Postgres is not wrong until the write rate, contention or retention makes it fail — say where the line is).
- State the operational tax: managed vs self-hosted, failover, backup, replication lag, schema/query constraints, on-call knowledge, cost.
- Prefer a boring managed service unless the requirement demands otherwise. Custom infrastructure needs a stronger reason than résumé appeal.
- Name when the alternative becomes better: *"At a 10× write rate or a 5:1 write-heavy workload, move reservations from Postgres row locks to sharded counters with a durable reconciliation path."*
- Avoid unproven claims: Redis Cluster does not magically shard a single hot key; Kafka does not provide exactly-once application effects without idempotent consumers; a CDN does not fix a personalized uncacheable endpoint.

---

## Identifying Bottlenecks

Ask "what resource is scarce, shared or coordinated here?" then use the numbers to rank candidates. Typical bottlenecks:

- **Write path:** single-writer primary, row/record contention on one hot key, transaction duration, lock fan-out, index write amplification.
- **Read path:** expensive joins/aggregations, payload size, cache misses or stampede, cross-region round trips, serial fan-out, N+1 service calls.
- **Coordination:** leader election, distributed locks, per-conversation ordering, unique constraints, global counters.
- **Flows and fan-out:** celebrity ingest to millions of inboxes, notification provider limits, media transcoding queue, webhook retries.
- **Storage:** hot partitions, metadata scans, small-file inode pressure, index rebuild, retention growth.
- **Operations:** deploy/rollback time, monitoring cardinality, queue backlog, connection limits, DNS/TLS handshakes.

Then choose the cheapest fix in order: remove work, cache/aggregate, batch, add an index, replicate reads, partition writes, queue/reshape traffic. Say how you validated it: queue depth, p99 by partition, lock wait, cache hit ratio, CPU/network saturation. Don't optimize a secondary component while the primary path is unmeasured.

---

## Discussing Production Incidents

Senior/staff interviews often ask for a real failure or a hypothetical "what if this breaks in production?" Answer with an incident arc, not only a fix:

1. **Context and guardrail:** what user journey and SLO were affected, what the blast radius was, who was impacted.
2. **Detection:** which SLI/alert caught it (error rate, p99, lag, saturation) and how long detection took.
3. **Containment:** stop the bleeding first — roll back the deploy, shed load, fail over, disable a feature flag, drain the queue, route to fallback.
4. **Mitigation:** correct the fault (restore cache, rebuild index, release the reservation, replay the DLQ, reconcile duplicates).
5. **Recovery and repair:** how data is reconciled idempotently, how backlogs are drained without a second outage, how client retries are handled.
6. **Prevention:** the specific timeout/retry budget, backpressure, load-shedding, capacity headroom, canary, test or runbook change; name one metric that would be different next time.
7. **Trade-off:** what you deliberately accepted to restore service (stale reads, delayed notifications, dropped low-priority jobs) and how that was communicated.

Useful incident categories: cache cluster failure during a flash sale, runaway retries during a regional dependency outage, hot partition from a viral post, event/consumer lag causing stale feeds, a bad schema migration, a payment webhook storm, a lock-expiry double dispatch, and a data-corruption repair from backups/change log. Always separate **recover the service** from **repair the data**.

---

## The Capacity Estimation Math Sheet

### Powers of 2 and 10

- $2^{10} = 1{,}024 \approx 1$ thousand (kilo)
- $2^{20} = 1{,}048{,}576 \approx 1$ million (mega)
- $2^{30} = 1{,}073{,}741{,}824 \approx 1$ billion (giga)
- $2^{40} \approx 1$ trillion (tera)
- $2^{50} \approx 1$ quadrillion (peta)

### Latency numbers every systems engineer should know

| Operation | Latency | Real-world scale metaphor |
|---|---|---|
| L1 CPU cache reference | 0.5 ns | 1 heartbeat (0.5 s) |
| L2 CPU cache reference | 7 ns | 14 heartbeats (7 s) |
| Main memory (RAM) reference | 100 ns | 1.5 minutes |
| Read 1 MB sequentially from RAM | 250,000 ns (0.25 ms) | 2 days |
| NVMe SSD random read | 10,000–50,000 ns (10–50 µs) | Several hours |
| Read 1 MB sequentially from SSD | 1,000,000 ns (1 ms) | 1 week |
| Datacenter round trip (same region) | 500,000 ns (0.5 ms) | 4 days |
| California to Netherlands packet | 150,000,000 ns (150 ms) | 3 years |

### Core formulas

- QPS = users × actions per user per day / 86,400; peak ≈ average × peak factor.
- Daily storage = daily writes × bytes per record. Annual = daily × 365.
- Bandwidth = QPS × payload bytes; convert bytes/s to Gbps by multiplying by 8 and dividing by $10^9$.
- Cache/RAM = hot working-set items × bytes per item × (1 + overhead) × replication/headroom factor.
- Fan-out egress = requests/s × average response bytes × CDN miss fraction for origin capacity.
- Growth: new yearly storage = daily new data × 365; 5-year total = annual × 5 only if retention is lifetime and growth is flat; otherwise sum each year's growth.

### Common estimation traps

- Mixing daily unique items with daily requests when sizing a cache.
- Omitting replication, indexes, backups, snapshots and retention from storage.
- Using average QPS to size a failover worst case; use a justified peak and include headroom.
- Forgetting protocol/TLS overhead and serialization in bandwidth, or assuming 100% CDN hit ratio.
- Treating cache hit ratio as a fixed law rather than an assumption to measure and validate.
- Reporting a huge number without saying which architecture decision it forces.

---

## Standard Component Palette

Keep this checklist handy for every interview. Start simple; add a component only when a requirement or estimate justifies it.

1. **Edge:** DNS (Route 53/Anycast), CDN (Cloudflare/CloudFront/Fastly), API Gateway (Envoy/Kong), WAF.
2. **Compute:** stateless service containers (Kubernetes/ECS), autoscaling groups, serverless functions for spiky glue work.
3. **In-memory:** Redis (cache, sessions, rate-limit counters, locks with fencing caveats), Memcached (pure cache).
4. **Relational storage:** PostgreSQL/Aurora (primary-replica, connection pooling via PgBouncer), MySQL; strong constraints and transactions.
5. **NoSQL storage:** DynamoDB, Cassandra, ScyllaDB, MongoDB; model from access patterns and partition keys.
6. **Asynchronous messaging:** Kafka (partitioned durable log, ordered per partition), RabbitMQ/SQS (task queues), transactional outbox for DB+event consistency.
7. **Search and analytics:** Elasticsearch/OpenSearch, ClickHouse, Spark/Flink.
8. **Blob storage:** S3/GCS with presigned URLs, lifecycle tiering and multipart uploads.
9. **Identity:** OIDC/OAuth 2.0 provider, MFA, token introspection/refresh rotation; don't build auth from scratch unless that is the prompt.
10. **Observability:** metrics, structured logs, distributed traces, SLO alerting; tie every major component to an SLI.

---

## Weak Answers, Red Flags & Pitfalls

| Pattern | Why it hurts | What a strong answer does instead |
|---|---|---|
| Jumping straight to architecture | Shows you don't listen or validate requirements | Spends 5 minutes clarifying goals, scale, SLOs and priorities, then restates the contract |
| Reciting a memorized reference architecture | Fails the moment scale/requirements differ | Derives components from requirements and estimates; names what changed from the baseline |
| Silent drawing | Interviewer cannot follow reasoning | Narrates the request flow and justifies each box before adding it |
| Buzzword-driven choices ("I'll use NoSQL/Kafka") | No link from requirement to capability | States access pattern, consistency, operational cost and the alternative |
| Over-engineering early | Adds Kafka, Redis and multi-region for 100 users | Starts simple, shows the first bottleneck and a migration path |
| Claiming "exactly-once" without idempotency | Duplicates occur on retry/failover | Distinguishes delivery semantics from exactly-once **effects**; shows idempotency key/unique constraint and reconciliation |
| Calling Redis locks authoritative | Lock expiry or partition can double-assign | Keeps the durable store authoritative; uses leases with fencing/idempotent transitions |
| Ignoring failures | Production systems always fail | Proactively asks "What if Redis/DB/region/queue fails?" and gives degraded behavior |
| No numbers or hand-wavy scale | Estimates cannot justify or falsify a design | Shows formulas, marked assumptions, peak factor, retention and architectural implication |
| Ignoring security/privacy | Misses auth, tenant isolation, PII, abuse and compliance | Covers AuthN/AuthZ, encryption, retention/deletion, abuse controls and audit |
| Treating caching as free correctness | Invalidation and stampede can cause stale or overloaded origin | Lists cache policy, TTL/invalidation, miss handling, stampede protection and coherence |
| Forgetting operability/cost | Designs that cannot be deployed, observed or paid for | Names SLIs, dashboards, rollback, runbooks, cost drivers and headroom |
| Not handling interruptions | Loses the thread or abandons requirements | Parks, restates, prioritizes and returns to the plan |
| Avoiding commitment ("it depends") | Interviewer cannot see a decision | Says what it depends on and makes a defended choice with a revisit condition |
| Ignoring data lifecycle | Capacity and compliance surprises | Defines TTL, archival, deletion, backup and schema evolution |
| Scope creep / running out of time | No deep dive, no wrap-up | Timeboxes phases and states what is parked |
| Defending a mistake | Shows brittle reasoning | Corrects course with new information and explains the revised decision |

---

## Final Checklist Before You Start

- [ ] Business goal, primary user flows, priorities and out-of-scope items agreed.
- [ ] Scale, growth, read:write ratio, peak factor and data-retention assumptions stated.
- [ ] Per-path latency, availability, durability, consistency and freshness targets chosen.
- [ ] Security/privacy/compliance, abuse/fraud, cost, DR, observability and existing constraints considered.
- [ ] Requirements restated as a contract; conflicts and priorities made explicit.
- [ ] Estimates include formulas, labels and architectural implications.
- [ ] APIs, data model, partitions, lifecycle and schema evolution sketched.
- [ ] One end-to-end flow narrated; sync vs async and failure path named.
- [ ] Two to three deep dives tied to the highest-risk requirements.
- [ ] At least one failure scenario, one consistency/idempotency decision and one cost/scale limit discussed.
- [ ] Known risks, parked items and next validation steps summarized at wrap-up.
