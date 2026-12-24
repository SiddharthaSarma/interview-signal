# HLD Real-World Design Questions — Overview & Study Guide

This section is the working set for senior/staff/principal system-design interviews: **27 dedicated design notes** plus the [Master Interview Approach](hld-interview-framework.md). It covers canonical consumer systems, money and integrity systems, data/indexing platforms, infrastructure services and cross-cutting global/DR exercises.

Each dedicated note is the **source of truth** for its assumptions, numbers, requirements and trade-offs; this overview is the index and study map. Every note follows the same editorial contract — 16 sections — so you can compare designs or practice under time pressure without hunting for requirements, failure modes or cost:

1. Problem statement, actors and scope (in/out of scope, assumptions/constraints).
2. Functional requirements (prioritized, solution-neutral).
3. Non-functional requirements with metric, target and rationale.
4. Capacity estimation (labeled assumptions, formulas, retention, 1/5-year growth).
5. API design (auth, pagination, idempotency, errors).
6. Data model (keys, sharding, replication, lifecycle, schema evolution, consistency).
7. High-level architecture (components, request/event flows, sync vs async).
8. Component deep dives + decision/trade-off matrix.
9. Distributed systems considerations.
10. Failure scenarios and recovery.
11. Security and compliance.
12. Observability and operations.
13. Cost optimization.
14. Scalability and evolution (10×/100×).
15. Requirement traceability (requirement → component → mechanism → failure → validation).
16. Interview follow-up questions with discussion points.

---

## How to Use This Guide

### Run the 45-minute loop

```text
1. CLARIFY   business goal, users, core flows, scale/growth, latency/availability,
             consistency/correctness, security/compliance, cost, DR, retention,
             abuse/fraud, observability, existing constraints, out-of-scope, conflict priority
2. ESTIMATE  QPS (average/peak), storage, bandwidth, working set, retention, 1/5-year growth
3. DESIGN    API → data model → one end-to-end flow → sync/async boundaries
4. DEEP DIVE 2–3 highest-risk decisions; alternatives, mechanism, cost, failure, validation
5. WRAP UP   restate the requirement contract, known risks, degraded modes, next checks
```

The [Master Interview Approach](hld-interview-framework.md) expands each step, including trade-off language, interruptions, technology justification, bottleneck hunting and incident discussion.

### Requirement contract checklist

Do not start drawing until these lenses are either answered or explicitly deferred as assumptions:

| Lens | Ask |
|---|---|
| Business goal | What outcome matters most, and what guardrail metric prevents a win at the cost of reliability/safety? |
| Functional | Which 3–5 user flows are P0/P1/P2, and what is explicitly out of scope? |
| Scale and growth | DAU/MAU, actions/day, peak factor, read:write ratio, retention, 1/5-year growth? |
| Latency and availability | p50/p95/p99 per read/write path, availability target, acceptable degradation? |
| Consistency and correctness | Which entity needs strong consistency, read-your-writes, ordering, idempotency, exactly-once *effects* or bounded staleness? |
| Security and compliance | AuthN/AuthZ, tenant isolation, PII, encryption, residency, audit, applicable regimes? |
| Cost | Budget/unit economics, egress/storage/compute drivers, what can be traded for cost? |
| Disaster recovery | RTO/RPO, AZ/region failure, backup/restore, failover/failback ownership? |
| Data retention | TTL, archival, deletion/right-to-be-forgotten, legal hold, schema migration? |
| Abuse and fraud | Spam/bots, scraping, fake reviews, payment fraud, moderation, rate limits? |
| Observability | SLIs/SLOs, metrics/logs/traces, alerting, runbooks, rollback and error budget? |
| Existing constraints | Existing stores/IdP/bus/cloud, vendor limits, team skills, deadlines, migration path? |
| Prioritization | When latency and consistency conflict, or cost and freshness conflict, which wins? |

**Label assumptions.** "100M DAU", "p95 < 200 ms" and "3 replicas" are scenario assumptions unless a requirement explicitly makes them guarantees. State failure bounds instead of "never fails" or "100% accurate".

---

## Design Question Index

### Core consumer, content and commerce

| Question | What it tests / signature deep dives |
|---|---|
| [URL Shortener](hld-design-url-shortener.md) | Key generation, redirection semantics, analytics/caching trade-off, abuse/safe-browsing, multi-region redirects |
| [News Feed](hld-design-news-feed.md) | Hybrid fan-out on write/read, online ranking and fallback, freshness vs consistency, media pipeline, celebrity/hot keys |
| [Instagram Photo Feed](hld-design-instagram.md) | Direct upload/transcode, Haystack/object storage, feed timelines, likes/comments aggregation, private media and search/Explore |
| [Chat App](hld-design-chat-system.md) | WebSockets vs polling, durable ACK before fan-out, per-conversation ordering, group tiers, multi-device sync, presence, E2EE trade-offs |
| [Video Platform](hld-design-video-streaming.md) | Multipart upload, DAG transcoding, ABR/HLS/DASH, origin shield/CDN, view aggregation, search index, QoE and egress cost |
| [Live Streaming & Live Chat](hld-design-live-streaming.md) | Ingest (RTMP/SRT/WebRTC), low-latency packaging, hot chat fan-out/ordering, moderation, viewer counts, CDN vs real-time trade-offs |
| [Search Autocomplete](hld-design-autocomplete.md) | Trie/radix top-K, fresh/streaming trending overlay, Personalization vs shared cache, poisoning/moderation, hot prefixes |
| [Search Engine](hld-design-search-engine.md) | Document-partitioned inverted segments, fresh/overlay index, ranking fallback, tombstones/takedowns, query fan-out tail latency |
| [Web Crawler](hld-design-web-crawler.md) | Host-partitioned frontier with leases, politeness/recrawl, distributed seen-set and SimHash, SSRF/parser isolation, crawl budget |
| [Proximity Search](hld-design-proximity-search.md) | Geohash/S2/quadtree cells and hot-city shards, local ranking, review/rating consistency, fake-review moderation, location privacy |
| [Ride-Sharing (Uber / Lyft)](hld-design-ride-sharing.md) | High-rate driver telemetry vs dispatch asymmetry, S2/geohash matching, single-driver lease/assignment correctness, ETA/surge pricing, reconnects |
| [Recommendation System](hld-design-recommendation.md) | Multi-source candidate retrieval, feature freshness/online-offline skew, ranker serving, diversity/filters, feedback loops and A/B |
| [Collaborative Editing](hld-design-collaborative-editing.md) | OT vs CRDT, per-document ownership/fencing, op log/snapshots, reconnect/offline resync, ACL/presence privacy |

### Money, inventory and integrity

| Question | What it tests / signature deep dives |
|---|---|
| [Payment & Ledger](hld-design-payment-ledger.md) | Double-entry ledger, idempotency, PSP unknown-outcome handling, webhooks/refunds, reconciliation, HSM/PCI, regional DR |
| [E-commerce Flash Sale](hld-design-ecommerce.md) | Zero-oversell admission control, durable DB authority vs Redis, sharded stock/tokenization, waiting room, saga/expiry reconciliation, hot SKU |
| [Ticket Booking](hld-design-ticket-booking.md) | Seat-map inventory and atomic multi-seat holds, authoritative ownership, waiting-room fairness, payment saga with expiry, bot/scalper defense |
| [Rate Limiter](hld-design-rate-limiter.md) | Sliding-window counter (approximate) vs log, central vs local-batch quota enforcement and over-grant bound, per-route fail-open/closed, rule control plane |
| [Identity & SSO](hld-design-identity-auth.md) | Short-lived JWT + rotating opaque refresh, PKCE/MFA/passkeys, SAML/OIDC federation and tenant isolation, revocation/key rotation, recovery abuse |
| [Leaderboard Backend](hld-design-leaderboard.md) | Idempotent scores/CAS aggregation, sharded sorted sets and rank/percentile queries, season close fencing, void/reinstatement, friend boards |
| [Ad Click Aggregation](hld-design-ad-click-aggregation.md) | High-volume event ingest, event-time windows/watermarks, exactly-once counts via dedupe, hot-campaign skew, real-time vs billing reconciliation |

### Platform, infrastructure and cross-cutting

| Question | What it tests / signature deep dives |
|---|---|
| [Notification System](hld-design-notification.md) | Transactional fan-out, outbox to bus, preference/quiet-hours enforcement, dedupe/provider idempotency, channel failover, SMS cost/consent |
| [Cloud Storage & Sync](hld-design-cloud-storage.md) | Content-defined chunking/dedup, presigned/resumable upload, metadata consistency, per-device sync cursors, conflict siblings, sharing ACLs/key management |
| [Job Scheduler & Workflows](hld-design-job-scheduler.md) | Durable timers and sharded ownership, leases/fencing, at-least-once execution + idempotent effects, retries/DLQ, workflow DAG/saga, timezone/DST |
| [Observability Platform](hld-design-observability.md) | Ingest backpressure, high-cardinality series control and tenant quotas, TSDB blocks/compaction, log index/search sampling, alert evaluator correctness |
| [Distributed Cache](hld-design-distributed-cache.md) | Hash-slot partitioning, async replication/failover loss window, TTL/eviction, hot keys/L1/coalescing, cache-aside stampede, cache vs data-store semantics |
| [Distributed Key-Value Store](hld-design-kv-store.md) | Consistent hash/placement, quorum consistency, LWW/vector conflict resolution, hinted handoff/anti-entropy, LSM compaction/bloom filters, multi-region |
| [Multi-Region & Disaster Recovery](hld-design-multi-region-dr.md) | Per-workload replication/consistency choices, home-region strong writes vs active-active derived data, global traffic steering/failover/failback, residency, PITR/corruption recovery |

**Study path suggestions:** start with the core 10 (URL shortener → rate limiter → autocomplete → feed/Instagram → chat → video → ride sharing → e-commerce → crawler), then add the P0 infrastructure/money set (payments, notifications, search, cloud storage, scheduler, observability, cache, ad aggregation) and finish with the P1 breadth set and the multi-region/DR exercise. For staff/principal interviews, always bring at least one deep dive on failure recovery and one on cost/operability, even when the prompt is a consumer product.

---

## Cross-Cutting Design Conventions

These conventions resolve common contradictions across designs. If a dedicated note's requirement differs, that note's explicit assumption governs for that prompt.

| Topic | Convention |
|---|---|
| Consistency | Choose **per entity**, not per system. Money, ownership, seat assignment, idempotency keys and authoritative state are strong/linearizable; feeds, counts, search indexes, telemetry and analytics are eventual with an explicit freshness bound and snapshot/stale flag. |
| Delivery semantics | Do not claim end-to-end exactly-once. Events/providers are at-least-once; idempotent effects come from durable event/idempotency keys, unique constraints, version/CAS and reconciliation. |
| Cache/index truth | Caches, sorted-set leaderboards, search segments, trend overlays and materialized counts are derived and rebuildable from durable source/event logs. Money, ACLs, seat ownership and takedowns must be enforced by authoritative state/checks; a cache cannot grant access or oversell. |
| Redirects | Tracked/revocable short links use 302/307 without shared caching by default. Opt-in 301/immutable edge caching is allowed only when revocation/analytics exactness is explicitly relaxed. |
| Inventory/seats | Redis-style counters are admission control or pre-sale accelerators; Postgres/consensus-backed records are authoritative. Hot SKUs/seats use sharded tokens/seats plus waiting-room shaping; reservations have idempotent expiry/reconciliation, not only TTL events. |
| Feeds/ranking | Fan-out produces candidates; online ranking may personalize but must fall back to chronological/static order within the latency budget. Separate membership freshness from feature freshness. |
| Messaging | Persist durably before acknowledging a "Sent" receipt; fan-out/notifications are async. Use outbox or an equivalent atomic state+event commit. |
| Rate limits | Sliding-window counter is an approximation under uniform-traffic assumptions; strict quotas use a sliding log/token bucket or central enforcement. Local token batches have a documented over-grant bound and are not used for hard/security routes. |
| Security/privacy | Default to TLS, encryption at rest, least-privilege scoped service tokens/mTLS, tenant isolation, PII minimization, audit and deletion/retention. Compliance regimes are organizational assumptions to confirm, not universal claims. |
| Operations/cost | Every design names SLIs/alerts, a rollout/rollback path and the dominant cost driver (CDN egress, SMS, storage replicas, index clusters, transcode, cross-region writes). Multi-region defaults to per-workload choices with measured RTO/RPO and rehearsed failover. |

---

## Common Follow-Up Questions

> **Q1. Push or pull for a feed?**
> Push gives O(1) reads but celebrity posts explode write fan-out; pull is cheap on write and expensive on read for hot authors. The standard hybrid pushes normal authors into follower timelines and pulls high-follower authors at read time, then ranks candidates online with a chronological fallback. See [News Feed](hld-design-news-feed.md).

> **Q2. How do you get exactly-once in a payment or any retryable write?**
> You do not get exactly-once delivery. You get exactly-once *effects*: a durable idempotency key/unique constraint, an explicit state machine, provider idempotency where available, and reconciliation for unknown outcomes. A retried payment or score returns the stored result; a provider timeout is `unknown/pending`, not "failed". See [Payment & Ledger](hld-design-payment-ledger.md).

> **Q3. The database is the bottleneck. What is the ladder?**
> Measure the cause (contention/hot row vs scan vs payload vs connection limits), then: query/index fix → cache/read replica → batch/async aggregation → queue/rate-shape → partition/shard → alternative store for the access pattern. Each step adds consistency/ops cost; state what you accepted. A single hot key is not solved by "more shards" alone—use L1 caches/replicas/coalescing or a purpose-built counter/partitioned design.

> **Q4. How do you ensure high availability for the whole system?**
> Redundancy at every tier (multi-AZ, stateless services, HA data layer), bounded timeouts/retries/circuit breakers, backpressure/load shedding, graceful degradation with explicit data semantics, tested failover/failback and a DR region sized/equipped for its RTO/RPO. Proactively answer "what if cache/DB/broker/AZ/region fails?" and state what remains correct. See [Multi-Region & DR](hld-design-multi-region-dr.md).

> **Q5. How do you size the system before designing?**
> $QPS = \text{users} \times \text{actions/day} / 86{,}400$; peak is a justified multiplier (start with 2–3×, state the assumption). Storage = daily writes × bytes per record × retention, plus indexes/replication/backups. Bandwidth = QPS × payload. Derive cache/working-set and index RAM separately, include 1/5-year growth, and turn each number into an architectural implication.

> **Q6. How do you serve a hot key or hot tenant?**
> Identify read vs write skew. Reads: L1/short-TTL cache, request coalescing, read replicas, CDN for public data. Writes: partition/shard counters or seats carefully, pre-split inventory/tokens, queue/shape at the edge, or a dedicated cell. Never claim a single-key sorted set/counter/leaderboard scales to all traffic by adding nodes. Show the correctness trade-off (approximate rank, bounded over-grant, or pre-reserved batches).

> **Q7. How do you handle a regional outage without duplicate money movement or lost edits?**
> Tier the data: strong-writer home region/quorum + fenced failover for money/identity; async active-active replicated/CRDT-derived data for feeds/profile reads where bounded staleness is acceptable; immutable logs/outbox to replay; RTO/RPO targets measured by drills; external PSP/bank statements reconcile ambiguous money movements. Fail closed if ownership/consistency is uncertain, never split-brain writes. See [Multi-Region & DR](hld-design-multi-region-dr.md).

> **Q8. Why not "just" add Kafka/Redis/Elasticsearch/NoSQL/multi-region?**
> Every technology is an answer to a specific requirement: durable ordered events, low-latency shared state, full-text/ranking access, partitionable access patterns, or failure-domain isolation. Name the access pattern/consistency/latency it serves, the simpler alternative that fails, the operational tax and the failure mode. A queue or cache never replaces source-of-truth correctness; a search index is rebuildable; adding components increases blast radius until tested.

---

## Quick Reference Card

```text
CASE STUDY CHEAT SHEET — one line per design
URL SHORTENER      Pre-generated KGS codes · 302 tracked / opt-in 301+cache · safe-browsing blocklist
NEWS FEED          Hybrid push/pull candidates · online rank + chronological fallback · short page cache
INSTAGRAM          Direct upload+transcode · Haystack/object store · sharded counts · private signed media
CHAT               Durable persist before Sent ACK · per-conv sequence · group tiers · device cursors
VIDEO              Multipart/DAG transcode · HLS/DASH + origin shield · event view aggregation · CDN economics
LIVE STREAMING     RTMP/SRT/WebRTC ingest · low-latency ABR · per-channel chat fan-out · moderators
AUTOCOMPLETE       Radix trie top-K snapshot + streaming trending · anonymous vs personal caches
SEARCH ENGINE      Doc-partitioned inverted segments · fresh overlay · ranker fallback · tombstones
CRAWLER            Host-hash frontier + leases · dedup/SimHash · recrawl freshness · SSRF isolation
PROXIMITY          Geo cells/S2 + local index · distance/relevance/rating rank · review abuse · geo privacy
RIDE SHARING       4s driver telemetry vs dispatch · S2/geohash match · single-driver lease · ETA/surge
RECOMMENDATION     Multi-source candidates → features → ranker → re-rank/filter · A/B + fallback
COLLAB EDITING     Per-doc owner/fencing · OT or CRDT · op log+snapshots · reconnect resync · ACL
PAYMENTS           Double-entry serializable ledger · idempotency · PSP unknown→reconcile · no double payout
FLASH SALE         Redis admission + Postgres authority · sharded stock · waiting room · expiry reconciler
TICKET BOOKING     Authoritative DB seat ownership · atomic multi-seat holds · queue fairness · payment saga
RATE LIMITER       Sliding-window counter approx. · central hard vs bounded local batches · per-route fail mode
IDENTITY           Short JWT local validation + rotating opaque refresh · PKCE/MFA · SSO · revocation
LEADERBOARD        Durable score log · sharded ZSET/rank snapshots · season fencing · void/replay
AD CLICKS          Kafka→Flink event-time windows · idempotent dedupe · hot campaign shards · billing recon
NOTIFICATION       DB+outbox→bus→providers · preferences/dedupe · per-route fail · SMS cost/consent
CLOUD STORAGE      Chunk/dedup blobs + metadata · resumable upload · per-device cursors · conflict siblings
JOB SCHEDULER      Durable timers + leases/fencing · at-least-once + idempotent handlers · retries/DLQ
OBSERVABILITY      Agents→queue→TSDB/log/trace stores · cardinality quotas · compaction · alert evaluator
DIST. CACHE        Hash slots · async replication loss window · TTL/LRU/LFU · hot key/L1 · NOT source of truth
KV STORE           Ring/placement · quorum · LWW/vector clocks · repair/hinted handoff · LSM compaction
MULTI-REGION       Per-workload consistency/replication · home-region strong ledgers · DNS steering · DR drills
ALWAYS REMEMBER    requirements → estimate → design → deep dive; state trade-off, failure and validation
```

---

## What to Read Next

- For the round process, trade-off language and requirement checklist: [Master Interview Approach](hld-interview-framework.md).
- For reusable building blocks referenced by the designs: [Caching](hld-caching.md), [Databases & Storage](hld-databases.md), [Messaging & Async](hld-messaging.md), [CAP & Consistency](hld-cap-consistency.md), [Distributed Systems](hld-distributed-systems.md), [CDN & Media](hld-cdn-media.md), [Security](hld-security.md), [API Gateway & Reverse Proxies](hld-api-gateway.md), [Load Balancing](hld-load-balancing.md).
- If you are building or editing a design note: the review and editorial contract live in the content docs (`docs/hld-content-review.md`, `docs/hld-design-note-standard.md`); every note must retain the 16-section structure, a traceability table and interviewer follow-ups.
