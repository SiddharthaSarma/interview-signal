# HLD Real-World Interview Questions — Review and Requirements Gap Analysis

> **Implementation status:** this document is the pre-remediation review baseline. The findings below were implemented in the HLD real-world design pass: the 10 existing design notes were standardized and corrected, 17 new dedicated design notes were added (8 P0 + 9 P1), the interview framework and overview were rewritten, and the catalog, validator pins, README and content-model docs were synchronized. Counts and "current" statements in this baseline describe the pre-pass 91-topic archive. See [the design-note standard](hld-design-note-standard.md), [the content model](content-model.md) and the README's HLD expansion note for the implemented state.

## Scope

Reviewed all 12 entries in the **HLD → Real-World Interview Questions** section:

- the master approach note,
- the 10 dedicated design notes, and
- the "All Case Studies Overview" note.

The review checks the requirement sections, deep dives, trade-off matrices, the case-study overview and the interview framework against the requirement categories a real senior/staff system-design interview exercises.

## Verdict

The collection is strong on the canonical prompt set and on the shape of a good answer: clarify → estimate → design → deep dive, with diagrams, API sketches, data models and trade-off tables. The main weakness is **requirements completeness and consistency**, not the absence of architecture content:

- Most design notes carry only 3–5 functional and 3–4 non-functional requirements, and those requirements are mostly the happy path.
- Security/privacy/compliance, cost, observability/operability, disaster recovery/multi-region, data lifecycle, ranking/ML and abuse/fraud are almost never stated as requirements — even when the deep dive briefly touches them.
- Several high-frequency real-world prompts have no dedicated note. Two of them (Notification System, Distributed Cache) already appear in the overview, which makes the gap easy to miss.
- A few notes mix solution choices into functional requirements, and several numeric assumptions and selected strategies contradict the overview or the note's own deep dive.

The sections below treat "identify all the requirements" in two senses: (1) the requirements a complete answer to each question should cover, and (2) the requirements for improving this content collection itself.

---

## 1. What a complete requirement set should contain

Every design note should make the following lenses explicit. The first four are present today; the rest are mostly implicit or absent.

| Lens | Questions the requirements should answer |
|---|---|
| Scope, actors, assumptions | Who are the actors? Which 3–5 flows are in scope? What is explicitly out of scope? What scale assumptions are we using, and are they targets or estimates? |
| Functional | Create/read/update/delete, ownership and authorization, notifications, search/discovery, admin/moderation, analytics, integrations, edge cases. Requirements should be user-visible outcomes, not chosen mechanisms. |
| Scale and growth | DAU/MAU, actions per user, average QPS, peak factor, read:write ratio, payload size, retention period, 1-year and 5-year growth. |
| Performance | p50/p95/p99 latency **per path**, throughput, startup/first-byte time, freshness/recency bound, service-level objectives and error budget. |
| Availability, durability, DR | Uptime target, fault domains (AZ/region), degraded-mode behaviour, RTO/RPO, backup/restore, durability target. |
| Consistency and correctness | Consistency model **per entity** (not one global choice), ordering guarantees, delivery semantics, idempotency, duplicate suppression, reconciliation, exactly-once *effects*. |
| Security, privacy, compliance | AuthN/AuthZ, tenant isolation, abuse/fraud/moderation, encryption in transit/at rest, secrets, PII minimization, retention/deletion, residency, audit logs, applicable rules (GDPR, PCI-DSS, copyright, etc.). |
| Observability and operability | Metrics/logs/traces, per-requirement SLIs, alerting, audit trail, deploy/rollback, config/feature flags, capacity headroom, on-call runbooks. |
| Cost and efficiency | Cost budget or unit economics, egress/storage/compute cost drivers, tiering, cache/CDN hit-ratio targets, cost of the chosen consistency/durability level. |
| Data lifecycle | TTL, archival, deletion/right-to-be-forgotten, schema evolution, backfills, reindexing, versioning, cold storage. |
| Client, localization, accessibility | Offline behaviour, i18n/multi-language, time zones/currency, accessibility, mobile/network constraints. |
| Evolution and multi-region | 10× growth, new regions, multi-tenancy, active-active/active-passive, data residency, migration strategy. |

**Requirement quality bar:** each NFR should have a metric, a target and a reason. "Never fail", "zero loss" or "100% accurate" are not measurable requirements; replace them with a bounded SLO and an explicitly accepted failure mode (for example "99.99% redirect availability; if the cache is down, fall back to the primary store and serve at p99 < 200 ms").

**Traceability:** each requirement should map to the component/mechanism that satisfies it, and each major component should point back to a requirement. This is the best defence against boxes that exist only because they are fashionable.

---

## 2. Requirements coverage by existing question

| Question | Already specified | Missing or weak requirements |
|---|---|---|
| [URL Shortener](../content/hld-design-url-shortener.md) | Create/redirect, custom alias, expiry, click analytics, read-heavy, latency, availability, collision-free code. | Abuse/phishing/malware blocklisting and safe-browsing redirects; auth/tenant ownership and reserved words; per-user rate limits/bulk limits; click analytics dedup, bot filtering, IP/PII handling and retention; deletion/revocation; cache invalidation and expiry semantics; multi-region active-active; DR/RTO/RPO; cost. Requirements use "never fail" and "collision-proof" without measurable limits. |
| [News Feed](../content/hld-design-news-feed.md) | Post text+image, feed hydration, follow/unfollow, cursor pagination, p95, 11-nines media durability, eventual freshness, fault tolerance, read-heavy. | Ranking/personalization (the prompt mentions "ranked" but the requirements and design do not specify it); edit/delete/visibility; block/mute; private accounts; moderation/abuse; notifications; media ownership/EXIF; retention/deletion; global active-active; observability; cost. The FR list embeds solution choices (pre-signed URLs, BlurHash, zero CLS) instead of outcomes. "Follow immediately influences feed" conflicts with the 2–5 s consistency target. The NFR mentions "recommendation queues" although recommendations are out of scope. |
| [Instagram / Photo Feed](../content/hld-design-instagram.md) | Photo upload, feed, likes/comments, profile, search/discovery; feed latency, availability, durability, mobile ingestion. | Likes/comments and search/discovery appear as FRs but have no architecture, consistency model or SLO. Missing: private accounts/blocking/reporting; NSFW/copyright moderation as a requirement; deletion/versioning; EXIF/location privacy; notifications; ranking/Explore design; per-entity consistency; multi-region; observability; cost. Mobile uploads claim reliability but no resumable-upload requirement/design. The note overlaps heavily with News Feed and needs a clearly stated differentiator. |
| [Chat](../content/hld-design-chat-system.md) | 1:1 and 500-member groups, receipts, presence, offline push, latency, strict in-chat ordering, zero loss, TLS + optional E2EE. | Media messages (mentioned in the problem statement but not in the FRs or design); multi-device sync; offline queue retention/TTL; edit/delete/unsend; presence privacy/last-seen visibility; spam/abuse/blocking; moderation/reporting; E2EE compatibility with receipts, search and push previews; compliance/backup/eDiscovery; auth and rate limits; DR; cost. The group design only defines `<100` and `>10,000` member strategies, leaving the stated 500-member requirement undefined. |
| [Video Streaming](../content/hld-design-video-streaming.md) | Upload (4K/10 GB), smooth streaming/startup, ABR, search/metadata; availability, CDN throughput, resumable upload. | VOD vs live; DRM/licensing/geoblocking; content moderation/copyright; ads; recommendations; likes/comments/view-count design (declared in FRs but not designed); upload authorization/abuse; transcoding failure/DLQ; subtitle/thumbnail pipeline; search/ranking design beyond one ES row; QoE SLOs (rebuffer ratio, bitrate distribution); multi-CDN failover; storage lifecycle/deletion; cost for the ~6.24 Tbps egress; observability. View-count consistency is unspecified. |
| [Ride Sharing](../content/hld-design-ride-sharing.md) | Driver GPS every 4 s, nearby discovery, matching, trip state machine, ETA/surge; dispatch latency, GPS write throughput, availability, strong dispatch consistency. | Payment/fare ledger, payouts, refunds; cancellation/no-show; driver onboarding/vehicle compliance; safety/emergency; ratings; location-history privacy and retention; GPS spoofing/fraud; push notifications; city/region partitioning and multi-region; regulatory/geofencing; degraded-mode behaviour; matching fairness; dispatch idempotency. "Operational during city-wide cellular outages" is not achievable for client connectivity — restate as datacenter/AZ/region fault tolerance plus an offline client policy. |
| [Rate Limiter](../content/hld-design-rate-limiter.md) | Quota enforcement, key granularity, client headers, <1 ms overhead, distributed consistency, fail-open/closed. | Rule/control plane and propagation; identity source (X-Forwarded-For spoofing, API-key handling); tenant-admin and audit requirements; observability/cost; hot-key/hot-tenant handling; exactness semantics under local token batching (it is approximate, yet requirements claim no race-condition inaccuracy); global vs per-region quotas; clock skew; retry/`429` client UX; SLO for quota accuracy. Fail-open vs fail-closed should be a per-route requirement, not one global default. |
| [Autocomplete](../content/hld-design-autocomplete.md) | Prefix top-K, ranking by frequency/recency/personalization, filtering, <30 ms, availability, throughput. | Query-log privacy/consent/retention; poisoning/spam trending manipulation; XSS/injection/homograph safety; multilingual/Unicode normalization; freshness bound for "trending"; ranking evaluation/A-B testing; moderation escalation; per-user vs anonymous cache separation; hot-prefix handling; deletion; cost. "Trending recency" is a requirement, but the design only rebuilds offline daily/weekly and personalization is client-local — the requirement and architecture do not meet. |
| [E-commerce / Ticket Booking](../content/hld-design-ecommerce.md) | Browse (not designed), reserve with 10-min TTL, checkout/payment, confirm/release; zero overselling, 100k QPS, idempotent payments, ACID ledger/inventory. | Catalog/read path; authoritative inventory and Redis reconciliation/recovery; idempotency key storage/lifecycle; order state machine; payment webhooks, 3-D Secure/SCA, refunds, chargebacks; PCI compliance; fraud; multi-item/cart and multi-unit atomicity; shipping/tax; notifications; returns; audit/observability; multi-region; data retention; stock warm-up. "ACID inventory" conflicts with the in-memory Redis reservation path. Flash-sale SKU inventory and seat/ticket booking have different requirements (seat maps, multi-seat holds, resale) and should be separated. |
| [Web Crawler](../content/hld-design-web-crawler.md) | Seed/URL crawl, robots.txt/politeness, URL and content dedup, extensibility; 1B pages/month, fault tolerance, no infinite loops. | Freshness/recrawl cadence and priorities; coverage/quality; distributed frontier coordination and partitioned seen-set; robots caching/crawl-delay; legal/copyright/PII; SSRF/DNS-rebinding/malicious-content isolation; data retention; downstream index handoff; observability; crawl budget/cost; retry/backoff; JS-rendered pages and sitemaps. "Consistency" is the wrong label — the requirement is crawl-once/idempotent dedup. The stated 1B pages/month is ~385 pages/s average, so "massive scale" needs a peak and per-host ceiling rather than a slogan. |

**Master framework and overview gaps**

- [hld-interview-framework.md](../content/hld-interview-framework.md) tells candidates to clarify availability vs consistency, latency and scale. It should also require them to clarify security/privacy/compliance, cost/budget, DR/multi-region, data retention, abuse/fraud, operability/observability, existing constraints and out-of-scope items, and it should say which requirements are *priorities* when targets conflict.
- [hld-design-problems.md](../content/hld-design-problems.md) is out of sync with the dedicated notes: it includes Distributed Cache and Notification System without dedicated notes, while Instagram and Web Crawler are missing from its case-study list. Its quick-reference card says URL shortener uses base62(DB id) and 301, whereas the dedicated note chooses a key-generation service and 302.

---

## 3. Missing question coverage

### P0 — high-frequency prompts with no dedicated note (or only an overview sketch)

| Proposed question | Why it is missing / what it must cover |
|---|---|
| **Design a Notification System** (push, email, SMS) | Already listed in the overview, which suggests it is covered when it is not. Must cover: event sources; channel adapters (APNs/FCM, email, SMS); user preferences, quiet hours and opt-out; templates/versioning; fan-out, batching, rate limits; dedup/idempotency; retries/backoff/DLQ; provider failover; delivery tracking; priority; observability; PII retention; cost. |
| **Design a Payment / Wallet / Ledger System** | E-commerce touches sagas and idempotency but not the full prompt. Must cover: idempotency keys and state machine; double-entry ledger; exactly-once *effects*; retries/unknown outcomes; provider webhooks and reconciliation; 3-D Secure/SCA; refunds/chargebacks; currencies and rounding; PCI; fraud; audit; partition/scale; DR. |
| **Design a Search Engine** (indexing + query) | Crawler covers acquisition and Autocomplete covers prefix ranking, but the indexing/retrieval/ranking pipeline has no dedicated note. Must cover: crawl-to-index pipeline; inverted index/tokenization; sharding/replication; incremental updates/tombstones; freshness; query parsing; ranking signals; typo/synonym handling; evaluation; latency. |
| **Design Cloud Storage / File Sync** (Dropbox/Drive/S3-like) | No dedicated note. Must cover: blob vs metadata stores; chunking/dedup/compression; versioning; sharing/ACL; sync protocol and conflict resolution; offline support; resumable uploads; key management; legal hold/retention; CDN/egress cost. |
| **Design a Distributed Job Scheduler / Workflow Engine** | No dedicated note. Must cover: cron/one-off jobs at scale; lease-based ownership; at-least-once execution + idempotency; retries/backoff/timeouts; DAG/worker failures; priority/fairness; backlog/backpressure; visibility; audit/observability. |
| **Design an Observability / Metrics & Logging Platform** | No dedicated note (microservices fundamentals mention observability as a practice, not a system design). Must cover: ingestion; cardinality/tenant isolation; time-series storage/downsampling; retention; query; tracing; alerting; cost; availability. |
| **Design a Distributed Cache** (Redis-like) | Already listed in the overview without a dedicated note. Must cover: consistent hashing/vnodes; replication/failover; eviction/TTL; invalidation; stampede; hot keys; client caching; consistency; sizing; multi-region; observability. |
| **Design an Analytics / Ad Click Aggregation System** | No dedicated note. Must cover: high-volume event ingestion; stream windows; exactly-once/dedup; late/out-of-order events; real-time + batch views; query API; bot filtering; privacy; cost. |

### P1 — valuable additions / variations

| Proposed question | Why / what it must cover |
|---|---|
| **Ticket Booking / Seat Reservation** (split from flash sale) | Seat maps, atomic multi-seat holds, waiting-room fairness, payment, transfer/resale, dynamic pricing, event discovery, notifications. |
| **Proximity / Local Search** (Yelp/Maps-like) | Geo indexing beyond ride dispatch, business ranking, reviews/moderation, location privacy, freshness, multi-region. |
| **Distributed Key-Value Store** (DynamoDB-like) | Consistent hashing, quorum, conflict resolution, repair, compaction, TTL, transactions, partition/rebalancing. |
| **Leaderboard / Gaming Backend** | Global top-K, sharded sorted sets, real-time updates, anti-cheat/idempotency, tie rules, cost. |
| **Live Streaming + Live Chat** | Ingest protocols, low-latency delivery, ABR, fan-out, chat ordering/moderation/rate limits, presence, recording, CDN failover. |
| **Collaborative Editing (HLD)** | OT/CRDT, permissions, presence, version history, offline sync; cross-link to the existing frontend Google Docs note. |
| **Ranking / Recommendation System** | Candidate generation, features, online/offline serving, cold start, diversity, feedback loops, freshness, A/B evaluation. This closes the gap left by feed/discovery requirements. |
| **Identity / Auth / SSO** | Sessions vs JWT, OAuth/OIDC, MFA, revocation, tenant isolation, audit, rate limits; security fundamentals exist but there is no design drill. |

Also add a recurring **multi-region / active-active / DR** drill (or a primer section linked from every design note). Today only the rate limiter discusses multi-region, and no note states RTO/RPO or backup/restore requirements.

---

## 4. Specific inconsistencies and technical corrections

1. **Rate limiter algorithm vs implementation.** The trade-off matrix selects the sliding-window counter ([hld-design-rate-limiter.md](../content/hld-design-rate-limiter.md), line 154), but the Lua script is a fixed-window `INCR`/`EXPIRE` counter (lines 119–132). Either implement the two-window weighted counter atomically or change the selected algorithm. Also state that hybrid local token allocation is approximate and needs an error bound.
2. **URL shortener contradictions.** The overview uses a 10:1 read:write ratio, never-expiring links, DB auto-increment ID + base62 and 301 redirects; the dedicated note uses 100:1, a 5-year default expiry, a key-generation service and 302 redirects. The dedicated note also says 302 to capture all analytics but then proposes caching 302s at the edge for 60 s — caching and 100% click capture cannot both be true.
3. **News feed requirement/architecture mismatch.** Requirements mix implementation choices into FRs; "follow/unfollow immediately influences feed" contradicts the 2–5 s eventual-consistency target; the problem statement says "reverse-chronological or ranked" but no ranking requirement/design exists; the NFR names recommendation queues that are out of scope. The "combined annual storage" of 15.5 PB omits the 87.6 PB/year of raw images unless raw storage is explicitly deleted after transcoding — state that retention rule.
4. **Chat zero-loss claim.** The gateway ACKs the client before the message is durably persisted to Kafka/Cassandra; a crash in between loses an acknowledged message. Either persist before ACK or redefine the guarantee. Also fix the 500-member group design gap and the missing media-sharing requirement.
5. **E-commerce correctness path.** The Redis reservation key is per user (`reservation:<user_id>`), not per item/order, so it can overwrite an earlier reservation; expiry relies on Redis keyspace notifications/polling; and stock decrement, order creation and ledger write are not one atomic unit. Add a durable reservation/order record, reconciliation, Redis failover/loss handling, idempotency key lifecycle, and explicit failure semantics behind the "zero overselling" and "ACID" claims. The single hot SKU counter still lands on one Redis key/shard — 100k QPS needs token partitioning or a different hot-key plan.
6. **Autocomplete freshness/personalization.** "Trending recency" and personalization are requirements, but the trie is rebuilt daily/weekly, personalization only merges client-local history, and edge/CDN caching of prefix results conflicts with personalized or rapidly changing suggestions. Define freshness bounds, separate anonymous and personalized caches, and add a real-time trending path (or relax the requirement).
7. **Crawler labels and scale.** The NFR called "Consistency" is really duplicate prevention/crawl-once. Add freshness/re-crawl and politeness SLOs, distributed frontier ownership, and explicit legal/privacy/security requirements.
8. **Ride-sharing availability wording.** Client cellular outage cannot be solved by backend redundancy; restate as AZ/region failure tolerance and client offline behaviour. Also specify the authoritative trip store behind the Redis dispatch lock (fencing, idempotency, lock-expiry races).
9. **Overview/notes coverage drift.** Notification and Distributed Cache have overview sketches only; Instagram and Web Crawler are absent from the overview's case-study list. Treat the overview as the index and quick-reference source of truth; either add the missing dedicated notes or remove/mark the sketches.
10. **Framework's requirement lens.** Add security/privacy/compliance, cost, DR/multi-region, data retention, operability/observability and out-of-scope to the clarify checklist; add a "which requirement wins when targets conflict?" prompt. Current Step 1 only covers availability vs consistency, latency and scale.

---

## 5. Follow-up questions to add to existing notes

These are useful both as self-test prompts and as interviewer follow-ups.

- **URL shortener:** How do you revoke a link already cached as a 301? How do you stop phishing/malware links? Design exact, deduplicated click analytics. What changes if URLs are deleted under a privacy request?
- **News feed:** How would ranked/personalized feed change the design? How do deletes and private accounts propagate? Design celebrity fan-out and media-failure degradation. How do you keep feed quality measurable?
- **Instagram:** Design likes/comment counts and Explore search (currently unspecified). How do you moderate NSFW/copyright content? How do resumable mobile uploads work? What are the retention and deletion rules?
- **Chat:** Design 500-member groups specifically. How do E2EE and push previews/receipts coexist? How does multi-device sync work? What is the offline retention window? How do you stop spam?
- **Video:** Add live streaming. Design search/recommendation, DRM/licensing and ads. How do you handle transcoding failures/DLQ? How do you cut or budget the 6.24 Tbps egress? Design view-count consistency.
- **Ride sharing:** Design payments/payouts and cancellations. What changes for an AZ/region outage? How do you prevent GPS spoofing? What are the location retention/privacy rules?
- **Rate limiter:** Implement the sliding-window counter atomically across two windows. What if quotas must be globally exact? How do you protect a hot tenant? Design the rule-management/config API and its propagation. What happens during a 60 s Redis outage on each route?
- **Autocomplete:** Serve trending suggestions within minutes without a full rebuild. Personalize without breaking CDN caching. Prevent query-log poisoning. What changes for 50 languages? How do you evaluate ranking quality?
- **E-commerce:** Protect a single hot SKU at 100k QPS. What if Redis loses state mid-sale? How do you reconcile inventory and ledger? How does seat booking differ from a SKU flash sale? Handle refunds/chargebacks and PCI.
- **Crawler:** Define recrawl freshness and coverage targets. Coordinate a distributed frontier/seen set. Protect the crawler from SSRF/malicious pages. What are the robots/legal/privacy constraints? Handle JS-heavy sites and sitemaps.

---

## 6. Improvement plan for the collection

1. **Add a standard requirement block to every design note:** Problem/scope, actors, FRs (prioritized), NFRs (metric + target + rationale), scale assumptions, out-of-scope, constraints (budget/compliance), open questions to the interviewer. This also standardizes requirement quality across notes.
2. **Keep requirements solution-neutral.** Move pre-signed URLs, BlurHash, CLS, Redis Lua, KGS and similar choices into the design/trade-off sections. If the interviewer mandates one (e.g. direct-to-object-storage uploads), label it as a constraint.
3. **Add a requirement traceability table:** requirement → component/mechanism → failure mode/mitigation → how it is validated. Use it in the trade-off matrix or a separate section.
4. **Add "requirement stress tests" to each note:** how the design changes at 10× scale, global active-active, strict consistency for one entity, a regional outage, a privacy deletion request, a cost cut, or a new ranking requirement. This teaches requirement adaptation, which is what real interviews test.
5. **Add a short question bank per design note:** clarify questions, estimation prompts, 2–3 deep-dive choices, 3–5 follow-ups, and "red-flag answer" warnings. The fundamentals notes have this; the design notes currently only have a summary matrix.
6. **Recalculate and label all assumptions.** Pick one scenario per question and keep the overview, quick reference and dedicated note consistent, or explicitly present alternative assumption sets. Fix the arithmetic/retention gaps called out in section 4.
7. **Add the P0 notes**, starting with Notification, Payment/Ledger, Search Engine, Cloud Storage, Job Scheduler, Observability, and Distributed Cache. Then add P1 prompts and the multi-region/DR drill.
8. **Update the collection surface:** catalog entries under the HLD → Real-World Interview Questions section in [src/data/topics.ts](../src/data/topics.ts), [hld-design-problems.md](../content/hld-design-problems.md) case-study list and quick-reference card, and cross-links from the framework and relevant fundamentals notes.
9. **Repository bookkeeping when adding notes:** the content validator pins counts in [scripts/validate-content.mjs](../scripts/validate-content.mjs) (currently 91 reference topics, 71 archive-backed, 88 archive content notes, with HLD at 13 fundamentals + 12 real-world items), and [README.md](../README.md) / [docs/content-model.md](content-model.md) document those counts. New archive-only design notes require catalog entries, content files, updated count pins and docs; no lesson/bank backing is needed unless the topic becomes studio-backed.

### Definition of done for a revised real-world question

- [ ] Scope/actors/assumptions/out-of-scope stated, with numbers labeled as assumptions.
- [ ] 5–8 prioritized FRs, expressed as outcomes; each maps to a component.
- [ ] NFRs cover scale, latency (per path), availability, durability/DR, consistency per entity, security/privacy/compliance, observability, cost, retention and growth.
- [ ] Degraded modes and failure tests are described.
- [ ] A traceability table and a 5–8 question follow-up bank are present.
- [ ] Estimates, storage/retention arithmetic and the selected strategy match the overview and the trade-off matrix.

---

## 7. Recommended sequencing

1. **First, low-risk consistency fixes:** rate-limiter algorithm/Lua mismatch, URL shortener overview numbers/301/KGS, chat ACK/loss claim and group sizes, news-feed requirement/consistency wording, overview index alignment, framework requirement lens.
2. **Then, retrofit the requirement template and traceability into existing notes** and add the per-question follow-up banks.
3. **Then, add the P0 notes** (Notification, Payment/Ledger, Search Engine, Cloud Storage, Job Scheduler, Observability, Distributed Cache, Analytics), updating the catalog, overview and validator pins.
4. **Finally, add P1 prompts and the cross-cutting multi-region/DR and ranking drills**, and validate content with `npm run validate:content` plus the recurring content audit.
