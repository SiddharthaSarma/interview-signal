# System Design Process — Interview Guide

## Table of Contents
1. [Why a Process Matters](#why-a-process-matters)
2. [The 4-Step Framework](#the-4-step-framework)
3. [Step 1: Requirements Clarification](#step-1-requirements-clarification)
4. [Step 2: Capacity Estimation](#step-2-capacity-estimation)
5. [Step 3: High-Level Architecture](#step-3-high-level-architecture)
6. [Step 4: Deep Dive](#step-4-deep-dive)
7. [Requirement Types](#requirement-types)
8. [Constraints & Trade-offs](#constraints--trade-offs)
9. [Common Mistakes](#common-mistakes)
10. [Practice Framework](#practice-framework)
11. [Interview Questions](#interview-questions)

---

> **📻 The RADIO Framework**: Prefer a 5-letter mnemonic? The [RADIO Framework](hld-radio-framework.md) structures the same interview flow as Requirements → Architecture → Data model → Interface → Optimizations.

## Why a Process Matters

Interviewers don't just evaluate the final diagram — they evaluate **how you got there**. A structured process shows:

- You **scope problems** before solving them (avoids building the wrong thing)
- You **justify decisions** with numbers and trade-offs (not vibes)
- You **manage time** (don't spend 30 minutes on caching when the DB design is the core)
- You **handle ambiguity** — the #1 skill system design interviews test

**Without a process:** you draw a generic 3-tier diagram, the interviewer asks "why?", and you have no answer.

```
Random design:                     Structured design:
──────────────────                ──────────────────────────────
"Let's use Kubernetes."           1. Clarify → 5 min
"Why?"                            2. Estimate → 5 min
"Because it's modern."            3. Design → 25 min
                                 4. Deep dive → 10 min
```

---

## The 4-Step Framework

```mermaid
flowchart LR
    A["1. CLARIFY<br/>requirements<br/>5 min"] --> B["2. ESTIMATE<br/>capacity<br/>5 min"]
    B --> C["3. DESIGN<br/>components<br/>25 min"]
    C --> D["4. DEEP DIVE<br/>trade-offs<br/>10 min"]
```

**Time budget for a 45-minute interview.** Adjust proportionally for shorter rounds.

| Step | Time | Deliverable |
|------|------|-------------|
| 1. Clarify | 5 min | Written list of functional + non-functional requirements |
| 2. Estimate | 5 min | QPS, storage, bandwidth, rough node count |
| 3. Design | 25 min | Architecture diagram + data model + API sketch |
| 4. Deep dive | 10 min | Answers to stress questions on the weakest part |

---

## Step 1: Requirements Clarification

### Functional Requirements (WHAT the system does)
Ask questions that pin down features:

| Question | Reveals |
|----------|---------|
| "What are the core user actions?" | Feature scope (post? like? follow? DM?) |
| "Who are the users?" | Consumer app, internal tool, B2B? |
| "Is this read-heavy or write-heavy?" | Cache vs queue emphasis |
| "Any offline/mobile constraints?" | Push, offline queues, API design |
| "Do we need real-time updates?" | WebSockets / SSE / polling |

### Non-Functional Requirements (HOW WELL)
Ask questions that pin down quality attributes:

| Question | Reveals |
|----------|---------|
| "How many DAU?" | Scale → architecture size |
| "Target latency?" | "Feed < 200ms" vs "report can take minutes" |
| "Availability SLA?" | 99.9% vs 99.99% changes redundancy |
| "Consistency needs?" | Financial vs social feed |
| "Multi-region?" | Replication, CDN, data residency |
| "Budget?" | "Keep infra cost under X" forces pragmatism |

### Anti-Patterns in Clarification
| ❌ Bad | ✅ Good |
|--------|--------|
| "I'll build a scalable Twitter." | "Let me confirm: 100M DAU, read-heavy, global?" |
| No questions at all, straight to diagram | 4–6 targeted questions, then summarize |
| Asking 20 questions (burning time) | Ask, **restate**, get a nod, move on |
| Accepting "make it fast" without a number | "Fast = p95 < 200ms?" |

**Golden move:** end clarification with a summary.
> *"So: 10M DAU, 90% reads, p95 under 200ms, eventual consistency OK for the feed but strong for payments. I'll design for that — correct me if I'm wrong."*

---

## Step 2: Capacity Estimation

Back-of-envelope math to ground the design. Order matters: **QPS → storage → bandwidth → instances**.

### QPS
```
Average QPS = (DAU × actions per user per day) / 86,400
Peak QPS    = 2–3 × average QPS
```

Example — a messaging app, 50M DAU, each user sends 10 messages/day:
```
Writes = 50M × 10 / 86,400 ≈ 5,800 msg/s  (say 6k/s)
Peak  = ~18k/s
```

### Storage
```
Daily growth = daily writes × avg record size
Yearly       = daily growth × 365
```

### Bandwidth
```
Write bandwidth = daily writes × avg size / 86,400
Read bandwidth  = daily reads × avg response size / 86,400
```

### How Many Instances?
| Component | Rough throughput |
|-----------|-----------------|
| Single app server | ~1k–10k req/s (depends on work) |
| Single Postgres/MySQL | ~5k–10k QPS (reads with cache: much higher) |
| Redis single node | ~100k+ ops/s |
| Kafka partition | ~1 MB/s in, scales linearly with partitions |

```
Rule of thumb: 10M DAU ≈ 10–20 app servers, 2–4 DB nodes,
2–4 cache nodes, 1–2 queue clusters. Adjust for read/write mix.
```

### Estimation Cheat Sheet
| You need | Formula |
|----------|---------|
| Seconds per day | 86,400 ≈ 10^5 |
| Requests per day | users × actions |
| QPS | req/day ÷ 86,400 |
| Storage/year | daily writes × size × 365 |
| Memory for cache | hot data = ~20% of total, key+value overhead |

---

## Step 3: High-Level Architecture

### Start with the Skeleton
```mermaid
flowchart LR
    Client["Client"] --> LB["Load Balancer"]
    LB --> App["App Servers"]
    App --> DB["Database"]
```

Then layer on, always explaining *why*:

| Add | When |
|-----|------|
| **CDN** | Static content, images, global users |
| **Cache** | Read-heavy, hot data, repeated queries |
| **Message queue** | Write-heavy, async work, decoupling |
| **Read replicas** | Reads >> writes, report queries |
| **Object storage** | Media, blobs, backups |
| **API gateway** | Auth, rate limiting, multi-service routing |

### Sketch the API
Keep it to 3–5 endpoints that prove the data flow:

```
POST   /api/v1/tweets            {text, media_ids[]}
GET    /api/v1/feed?cursor=...   → timeline items
POST   /api/v1/tweets/{id}/like
GET    /api/v1/users/{id}
```

### Sketch the Data Model
```
users      (id, name, email, created_at)
tweets     (id, author_id, text, media_ids, created_at)
follows    (follower_id, followee_id, created_at)
timeline   (user_id, tweet_id, author_id, posted_at)   ← materialized cache
```

**Why sketch this?** It exposes the hard parts early (e.g., *"the timeline needs a fan-out read or write"*) before you've drawn 12 boxes.

### The One-Pass Drawing Rule
Draw the diagram in one continuous flow and narrate as you go. Don't stop and say "hmm, what about..." — say "I'll note that as a deep-dive item" and keep moving.

---

## Step 4: Deep Dive

Interviewers probe the most interesting part of *your* design. Common dives:

| Area | Stress questions |
|------|-----------------|
| **Feed** | How is the timeline built? Push (write fan-out) vs pull (read fan-out)? What's the latency? |
| **Database** | What happens at 10× traffic? Shard key? Hot shards? Indexes? |
| **Cache** | Consistency? Eviction? Stampede on cold cache? |
| **Queue** | Ordering guarantees? Exactly-once vs at-least-once? Dead-letter queue? |
| **Search** | Indexing pipeline? Typo tolerance? Relevance ranking? |
| **Notifications** | Real-time vs batched? Push vs pull? Delivery receipts? |

### How to Answer Deep-Dive Questions
1. **Restate** the concern: *"The question is what happens if the cache is cold at peak — is that right?"*
2. **Analyze the failure** concretely: trace one request through the system
3. **Propose 2 options** with trade-offs (never just one)
4. **Pick one** and justify with a metric (latency, cost, complexity)
5. **Offer a fallback** (e.g., "and if this proves hot, we can add X")

```
Example exchange:
Interviewer: "What happens if the DB replica fails?"
You: "Replica failure doesn't lose writes — primary still serves them.
     Reads that targeted the replica will retry on the primary or a
     healthy replica. The LB/connection pool marks it unhealthy and
     auto-scaling replaces it from the AMI/snapshot. If we lose the
     PRIMARY, promote the replica — we chose synchronous replication
     so promotion loses no committed data. Recovery point objective
     here is zero; that's why we paid the write-latency cost."
```

---

## Requirement Types

| Type | Definition | Example |
|------|-----------|---------|
| **Functional** | What the system does | "Users can post 280-char tweets" |
| **Non-functional** | How well it does it | "Feed p95 < 200ms, 99.9% uptime" |
| **Explicit** | Stated in the prompt | "Design a URL shortener" |
| **Implicit** | Expected by the domain | Shortener → redirect must be fast, URLs never expire unless told |
| **Derived** | Fall out of other decisions | 99.9% uptime → need redundant LBs and DB failover |

---

## Constraints & Trade-offs

Every real system juggles competing constraints. Name the tension, then resolve it:

| Constraint A | Constraint B | Resolution pattern |
|--------------|--------------|-------------------|
| Consistency | Availability | CAP → choose per component (eventual for feeds, strong for money) |
| Latency | Cost | Cache hot data only; tier storage (S3 for cold) |
| Freshness | Performance | TTL-based staleness vs cache invalidation |
| Throughput | Ordering | Partitioned topics trade global order for parallelism |
| Simplicity | Scale | Start monolith; extract services when boundaries prove hot |

**The universal sentence every interviewer loves:**
> *"I'm choosing X because it optimizes for Y, and the cost is Z, which is acceptable because the requirement was A."*

---

## Common Mistakes

| ❌ Mistake | ✅ Fix |
|-----------|-------|
| Jumping to diagram immediately | Clarify first — always |
| Designing for 1 billion users with no math | Show the estimate that justifies it |
| Single database + single cache, no failure story | Add redundancy + failover narrative |
| Only drawing happy path | Walk through failures: DB down, cache cold, queue full |
| Introducing every technology you know | Use the minimum set; justify each box |
| No trade-off discussion | "I used X because Y; it costs Z" |
| Ignoring the interviewer's hints | They steer you toward the important part |
| Designing LLD in the HLD round | No class diagrams, no schemas in the HLD phase |
| Ending with "that's it" | Summarize: components, data flow, trade-offs, what we'd do next |

---

## Practice Framework

### The 20 Most Common Design Problems (ranked by frequency)
1. **URL shortener** — hashing, base62, redirects, analytics
2. **News feed** (Facebook/Twitter) — fan-out, caching, ranking
3. **Chat / messaging app** — WebSockets, ordering, presence, delivery
4. **Rate limiter** — token bucket, sliding window, distributed
5. **Search autocomplete / typeahead** — trie, top-K, caching
6. **Distributed cache** — consistent hashing, eviction, replication
7. **Distributed unique ID generator** — snowflake, UUID, sequence
8. **Notification system** — push/pull, batching, throttling
9. **Web crawler** — frontier, politeness, dedup, robots.txt
10. **Metrics monitoring & alerting** — time-series, aggregation
11. **API gateway** — routing, auth, rate limits, aggregation
12. **Object storage (like S3)** — metadata + blob stores
13. **Distributed queue** — ordering, exactly-once, DLQ
14. **CDN** — edge caching, invalidation, origin pull
15. **Payment system** — idempotency, ledgers, double-entry
16. **Ride-sharing / geo-spatial** — quad-tree, geohash, matching
17. **Video streaming platform** — VOD, adaptive bitrate, CDN
18. **E-commerce cart/checkout** — sessions, inventory, idempotency
19. **Design a game leaderboard** — sorted sets, sharding by score
20. **Design a distributed file system** — metadata + chunks, replication

### Practice Loop (45 min each, then review)
```
1. Clarify (5 min)          → write requirements
2. Estimate (5 min)         → write QPS/storage on paper
3. Design (25 min)          → draw and narrate out loud
4. Deep dive (10 min)       → interviewer-style stress questions
5. Review (10 min)          → what would you redo? new constraints?
```

### Self-Review Checklist After Each Practice
- [ ] Did I clarify before designing?
- [ ] Are all numbers (QPS/storage) shown and justified?
- [ ] Can I explain why each component exists?
- [ ] Did I discuss at least 2 trade-offs?
- [ ] Did I handle a failure scenario?
- [ ] Did I keep within 45 minutes?

---

## Interview Questions

### Q1. Walk me through your approach to an unfamiliar system design question.
1. **Clarify**: users, scale, read/write ratio, latency, consistency, features.
2. **Estimate**: QPS, storage, bandwidth to size the design.
3. **Design**: skeleton (client → LB → app → DB), then layer cache/queue/CDN with justification.
4. **Deep dive**: stress the weakest or most interesting component, discuss 2–3 options with trade-offs, pick one.
5. **Summarize**: the components, the data flow, and the top risks.

### Q2. What questions do you ask before designing any system?
Scale (DAU, QPS), read/write ratio, latency targets, availability SLA, consistency needs, global vs single region, budget, and the core feature set. Then I restate them to confirm before drawing.

### Q3. How do you decide what's in scope vs out of scope?
In-scope = the minimum features that satisfy the prompt and the stated requirements. Out-of-scope = nice-to-haves (analytics dashboards, admin tools, mobile push for a web-only product) — I name them explicitly and offer to include them if time allows. The interviewer almost always says "leave them out," which proves you can scope.

### Q4. What if the interviewer says "you only have 15 minutes"?
Skip deep clarification — confirm scale and read/write ratio in 2 questions. Skip detailed estimation; give order-of-magnitude numbers. Draw the skeleton immediately, then focus on ONE deep dive the interviewer picks. State your time plan out loud so they know you're managing it.

### Q5. How do you handle conflicting requirements (e.g., strong consistency + 99.99% availability + global)?
Explain the trade-off honestly: strong consistency across regions requires synchronous replication, which raises write latency and reduces availability under partition (CAP). I'd separate components: strongly consistent data stays in one region with sync replicas (failover), while globally-distributed, latency-tolerant data uses multi-region replication with conflict resolution or a single-writer-per-region model.

### Q6. What's your advice for practicing system design?
Practice with a timer, out loud, on the top 20 problems. After each session, grade yourself on the self-review checklist. Study real architectures (how Twitter, Instagram, Netflix, Uber describe their own systems) and steal their vocabulary. Then run the same problem under a changed constraint (10× users, new consistency requirement) — that's how you build flexible mental models instead of memorized diagrams.

---

## Quick Reference Card

```
SYSTEM DESIGN IN 45 MINUTES
──────────────────────────────────────────────────────────
0:00–0:05  Clarify    users · read/write · latency · consistency
0:05–0:10  Estimate   QPS = users×actions/86,400 · storage/yr
0:10–0:35  Design     skeleton → cache/queue/CDN → API → data model
0:35–0:45  Deep dive  failure modes · 2 options + trade-off · pick one
──────────────────────────────────────────────────────────
ALWAYS: narrate reasoning, justify each box, discuss a trade-off,
        and finish with a one-minute summary.
```
