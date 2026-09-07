# The RADIO Framework — Interview Guide

## Table of Contents
1. [What is RADIO?](#what-is-radio)
2. [R — Requirements](#r--requirements)
3. [A — Architecture](#a--architecture)
4. [D — Data Model](#d--data-model)
5. [I — Interface (API)](#i--interface-api)
6. [O — Optimizations](#o--optimizations)
7. [RADIO vs the 4-Step Framework](#radio-vs-the-4-step-framework)
8. [Worked Example: URL Shortener](#worked-example-url-shortener)
9. [Common Mistakes](#common-mistakes)
10. [Interview Questions](#interview-questions)
11. [Cheat Sheet](#cheat-sheet)

---

## What is RADIO?

**RADIO** is a five-letter checklist for structuring any system design answer — popularized by interview guidance from Microsoft and used across the industry:

```
  R - Requirements     (functional + non-functional, with numbers)
  A - Architecture     (high-level components + data flow)
  D - Data Model       (entities, schema, storage choice)
  I - Interface        (API contracts between clients and services)
  O - Optimizations    (bottlenecks, scaling, trade-offs)
```

```mermaid
flowchart LR
    R["R<br/>Requirements"] --> A["A<br/>Architecture"]
    A --> D["D<br/>Data Model"]
    D --> I["I<br/>Interface"]
    I --> O["O<br/>Optimizations"]
    O -.->|"new info? revisit"| R
```

Why it works: candidates under pressure **forget things**. The two most-skipped artifacts in design interviews are the **data model** and the **API contract** — RADIO makes them first-class steps you can't skip. It also gives the interviewer a map of where you are, which reads as seniority.

> **Related**: This guide pairs with the [System Design Process](hld-system-design-process.md) guide — see [RADIO vs the 4-Step Framework](#radio-vs-the-4-step-framework) for how they map to each other.

---

## R - Requirements

**Spend the first minutes aligning on WHAT you're building before any boxes.**

### Functional requirements (what the system does)

- Ask "who are the users and what can they do?" — then **prioritize**: "If we only shipped one flow today, which one?"
- Write down 3–5 core use cases. Explicitly say what is **out of scope**.

```text
URL Shortener — functional:
  1. Given a long URL, return a unique short URL          (core)
  2. Given a short URL, redirect to the long URL          (core)
  3. Users can view click analytics for their links       (core)
  4. Custom aliases                                        (nice-to-have)
  5. Link expiration                                       (nice-to-have)
  Out of scope: user accounts/SSO, billing
```

### Non-functional requirements (how well it does it)

| Question | What it pins down |
|----------|-------------------|
| How many users / requests per second? | Scale → node counts, sharding |
| Read-heavy or write-heavy? | Caching + replication strategy |
| Latency budget? | Edge/CDN, async processing |
| Availability target? (99.9% vs 99.99%) | Redundancy, failover cost |
| Consistency vs availability when partitioned? | CAP position, DB choice |
| Data retention / durability? | Backups, archival tiering |

**Interview tips**:

- **Get numbers early** — "roughly how many users?" is a legit question, not cheating.
- Confirm each requirement out loud: "So reads outnumber writes ~100:1 — did I get that right?"
- If the interviewer says "you decide", decide, state the assumption, and move on.

---

## A - Architecture

**Draw the high-level system: components, responsibilities, and the data flow for the core use case.**

Start simple and justify every box:

```mermaid
flowchart LR
    C["Client"] --> LB["Load Balancer"]
    LB --> API["App Servers<br/>(stateless)"]
    API --> DB[(Primary DB)]
    API --> Cache[(Cache)]
    API --> Q["Message Queue"]
    Q --> W["Async Workers<br/>(analytics)"]
```

**How to narrate it**:

1. **One line per component** — what it owns: "App servers hold no state, so we can scale horizontally behind the LB."
2. **Walk the core flow end-to-end** — "A redirect hits the LB → app server checks cache → on miss, reads DB → returns 301." The walk exposes missing pieces (cache invalidation, auth) while they're cheap to add.
3. **Name the storage tier separately** — stateful vs stateless is where scaling questions come from.

**Interview tips**:

- Resist buzzword bingo — don't add Kubernetes, Kafka, and microservices before the flow needs them. Every component must pay rent.
- Stateless app tier first; split into services only when a use case has genuinely different scaling or deployment needs.
- It's fine to leave placeholder boxes ("search", "analytics") — just label them as deferred.

---

## D - Data Model

**Define entities, relationships, and the storage engine for each — driven by access patterns.**

The question that generates the schema: **"What queries will we run?"** Design from reads/writes backward.

```text
Entities (URL shortener):

  User      (id, email, created_at)
  URL       (id, short_code UNIQUE, long_url, user_id FK, created_at, expires_at)
  ClickEvent(id, url_id FK, ts, country, device)

Access patterns → storage choice:
  short_code → long_url         : read-mostly, key-based  → Redis cache + KV/SQL
  user's links, newest first    : relational query        → SQL (index on user_id, created_at)
  click analytics, time-windowed: write-heavy, append-only → queue → columnar store
```

```sql
CREATE TABLE urls (
  id          BIGINT PRIMARY KEY,
  short_code  CHAR(7) NOT NULL UNIQUE,   -- base62, indexed for the hot path
  long_url    TEXT NOT NULL,
  user_id     BIGINT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL,
  expires_at  TIMESTAMPTZ
);
```

**Interview tips**:

- State the **cardinalities** ("one user has many URLs") — it shows you think in relationships, not just tables.
- Justify the engine per entity: relational for transactional integrity, KV/wide-column for scale-out hot paths, warehouse for analytics. Polyglot persistence is a feature, not indecision.
- Mention **data volume** here: rows/sec × row size × retention → does one machine hold it? If not, which key shards it?

---

## I - Interface (API)

**Define the contract between clients and your system: endpoints, payloads, and errors.**

| Method | Path | Purpose | Success | Errors |
|--------|------|---------|---------|--------|
| POST | `/v1/urls` | Create short URL | `201` + `{ shortUrl, expiresAt }` | `400` invalid URL, `409` alias taken |
| GET | `/{code}` | Redirect | `301`/`302` to long URL | `404` unknown, `410` expired |
| GET | `/v1/urls/{code}/stats` | Click analytics | `200` + `{ clicks, byDay }` | `403` not owner, `404` |
| DELETE | `/v1/urls/{code}` | Delete link | `204` | `403`, `404` |

**Details that separate senior answers**:

- **Errors are part of the contract** — an endpoint spec without failure modes is half a spec.
- **Idempotency**: `POST` retried on timeout should not create two links — accept an `Idempotency-Key` header.
- **Pagination** on list endpoints (`cursor`-based), **versioning** (`/v1/`), and **authn/authz** (who may delete what).
- Status code choices carry semantics: `301` (browsers cache permanently — fastest, but you lose per-click analytics) vs `302` (cacheable-but-recheckable — analytics survive).

---

## O - Optimizations

**Use your numbers to find bottlenecks, apply one technique per bottleneck, and state the trade-off.**

The rhythm: **measure → bottleneck → technique → trade-off**.

| Bottleneck | Technique | Trade-off you must say out loud |
|------------|-----------|-------------------------------|
| Read QPS ≫ DB capacity | Redis cache, read replicas | Staleness (TTL vs invalidation), cost |
| Global latency | CDN / edge caching | Eventual consistency of edge state |
| Hot partitions | Consistent-hash sharding | Cross-shard queries get harder |
| Write amplification (analytics) | Async queue + workers | Processing lag, at-least-once delivery |
| Abuse (spam links) | Rate limiting, URL validation | False positives, added latency |
| Single region outage | Multi-region active-active | Conflict resolution, cost, complexity |

**Back-of-envelope example** (numbers first, then the fix):

```text
Given: 100M redirects/month ≈ 40 QPS avg, 4× peak ≈ 160 QPS — one app server is fine
Cache: top links dominate traffic → Redis with 90%+ hit rate shields the DB
Storage: 1M new URLs/month × 500 B ≈ 0.5 GB/mo — sharding is NOT day-one here
→ Optimization budget goes to the REDIRECT path (cache + edge), not the DB
```

That last conclusion is the interview-winning kind: *the numbers told you where not to optimize*.

---

## RADIO vs the 4-Step Framework

The [System Design Process](hld-system-design-process.md) guide uses a 4-step flow; RADIO is the same journey with finer-grained steps. Either is a fine skeleton — pick one per interview and **say it out loud** so the interviewer can follow.

| 4-Step Process | RADIO | Notes |
|----------------|-------|-------|
| 1. Clarify | **R** — Requirements | Same step |
| — | **A** — Architecture | 4-step folds this into "Design" |
| 2. Estimate | (feeds **A** and **O**) | Estimations power both sizing and optimizations |
| 3. Design | **D** + **I** | RADIO splits the design into data model and API contracts |
| 4. Deep dive | **O** — Optimizations | Same step, same rhythm |

**When RADIO shines**: you're mid-interview and feel lost — check the letters. Missing D or I is the most common gap, and it's exactly what interviewers probe next.

---

## Worked Example: URL Shortener

A full 45-minute answer compressed into five paragraphs — one per letter.

- **R** — Core: create short link, redirect, view analytics. Non-functional: ~40 QPS reads avg (160 peak), writes trivial (~0.4/s), latency < 100 ms for redirects, 99.9% availability, links kept 5 years. Redirects must feel instant → this is a **read-heavy, low-latency** problem.

- **A** — Client → LB → stateless app tier → Redis cache in front of a SQL primary; click events go to a queue consumed by analytics workers (keeps the redirect path fast and the write path scalable).

- **D** — `users` and `urls` tables as above; `short_code` unique-indexed; click events land in a columnar store (ClickHouse-style) partitioned by day. Volume (~30 GB over 5 years) means **no sharding** — one well-indexed DB plus replicas.

- **I** — `POST /v1/urls` (with `Idempotency-Key`), `GET /{code}` returning `302` (analytics survive; revisit if the interviewer wants browser-cached `301`s), owner-scoped `DELETE` and `GET .../stats` with cursor pagination.

- **O** — Cache hot codes in Redis (~90% hit rate given skew), serve the top tail from the edge/CDN, rate-limit creation per user, queue analytics off the hot path. If the interviewer pushes to billions of links: consistent-hash sharding on `short_code` with a token-bucket code allocator per shard.

---

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| Jumping to the diagram in the first 2 minutes | Earn the architecture — land R first |
| "I'll use Kafka because it's scalable" | Every component needs a *reason* tied to a requirement |
| Skipping the data model entirely | D is where storage and sharding questions come from |
| APIs listed without error cases | An interface with only the happy path is half-done |
| "Add caching" with no hit-rate or invalidation story | Say WHAT cache, WHERE, and the staleness trade-off |
| Optimizing without numbers | Estimate first — then optimize the actual bottleneck |
| Ignoring the interviewer's redirections | RADIO is a checklist, not a script — follow their energy |

---

## Interview Questions

1. **What does RADIO stand for and why this order?** Requirements → Architecture → Data model → Interface → Optimizations. Requirements anchor every later decision; data model and API are the most-skipped artifacts, so they get their own steps; optimizations come last because they need numbers to justify them.

2. **Where do capacity estimations fit in RADIO?** They're input to two letters: rough numbers in R (scale, read/write ratio) drive the A sizing, and the O step re-uses them to rank bottlenecks. Estimating is a thread through the interview, not a separate section.

3. **Why is the data model a dedicated step?** Because schema reveals access patterns and storage choices — and interviewers judge seniority by how data-driven the design is. Skipping D is the #1 reason designs stay hand-wavy.

4. **What belongs in the I step beyond endpoint paths?** Payload shapes, status codes *including errors*, idempotency, pagination, versioning, authz. Contracts, not just routes.

5. **The interviewer interrupts your D step to ask about caching — do you resist?** No. RADIO is a checklist, not a script. Park D explicitly ("I'll come back to the schema"), answer, and return. Following the interviewer's signal beats rigid step order.

6. **How does RADIO relate to LLD rounds?** LLD machine coding follows its own flow — **Requirements, Entities, Class design, Implementation, Extensibility** (see [LLD Machine Coding Problems](lld-problems.md)). The two overlap on *requirements first* and *designing the interface before coding*; RADIO itself stays at the system level. Don't force RADIO onto a class-design round.

7. **Which letter do candidates most often skip, and what does it cost?** I (interface) — they design internals but never define how clients talk to the system, which stalls the deep-dive and hides auth/consistency questions.

8. **How do you close an answer with RADIO?** Recap per letter in one sentence each: "Requirements pinned X, architecture is Y, data lives in Z, clients use these endpoints, and the two real bottlenecks are A and B with these fixes." A structured close reads as a structured mind.

---

## Cheat Sheet

### RADIO Mnemonic

```
  R - Requirements first — functional + non-functional, WITH numbers
  A - Architecture second — components + one end-to-end data flow
  D - Data model — entities, schema, storage engine per access pattern
  I - Interface — endpoints, payloads, errors, idempotency
  O - Optimizations last — bottleneck → technique → trade-off
```

### Quick Reference

```
  R questions   → users? actions? QPS? read/write ratio? latency? CAP position?
  A narration   → one line per component + walk the core flow end-to-end
  D driver      → "what queries will we run?" — schema follows access patterns
  I must-haves  → errors, idempotency, pagination, versioning
  O rhythm      → measure → bottleneck → technique → trade-off (say it out loud)
  301 vs 302    → permanent & browser-cached (no analytics) vs recheckable
  Polyglot      → SQL (transactions) + KV cache (hot path) + warehouse (analytics)
```
