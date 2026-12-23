# HLD Real-World Interview Questions — Implementation Report

## Summary

The **HLD → Real-World Interview Questions** collection was reviewed and implemented end to end against the gap analysis in [hld-content-review.md](hld-content-review.md).

- The **10 existing design notes** were rewritten/standardized around the 16-section contract: problem/actors/scope, prioritized solution-neutral FRs, measurable NFRs, labeled capacity estimation, APIs, data models, architecture, deep dives and trade-off matrix, distributed systems, failures/recovery, security/compliance, observability, cost, 10×/100× evolution, requirement traceability and interviewer follow-ups.
- The **interview framework** was expanded with the full clarification checklist (business goals, scale, latency/availability, consistency, security/compliance, cost, DR, retention, abuse/fraud, observability, existing constraints, out-of-scope, conflict prioritization), plus guidance on driving the round, trade-offs, interruptions, technology justification, bottlenecks, incidents, weak answers and red flags.
- **17 new dedicated design notes** were added: all 8 P0 prompts and all 9 P1 prompts, including the reusable multi-region/DR exercise.
- The overview was rebuilt as a 27-question study map with a requirement-contract checklist, cross-cutting design conventions, common follow-ups, quick reference and study paths. The catalog, validator pins, README and content-model documentation were synchronized.
- A new **`npm run validate:hld`** validator now checks the editorial contract and link/anchor integrity across the HLD notes and framework.

The archive now has **108 catalog topics** (20 studio-backed, 88 archive-only), with **105 `content/*.md` notes** + one graph note + two AI bank sources = **108 notes**. HLD has **42 topics**: 13 fundamentals and 29 real-world entries (27 design notes + framework + overview).

## Existing notes modified

All ten existing design notes were standardized and substantially revised; useful original diagrams, calculations, schemas and deep dives were retained:

- [URL Shortener](../content/hld-design-url-shortener.md)
- [News Feed](../content/hld-design-news-feed.md)
- [Instagram Photo Feed](../content/hld-design-instagram.md)
- [Chat App](../content/hld-design-chat-system.md)
- [Video Streaming](../content/hld-design-video-streaming.md)
- [Ride Sharing](../content/hld-design-ride-sharing.md)
- [Rate Limiter](../content/hld-design-rate-limiter.md)
- [Search Autocomplete](../content/hld-design-autocomplete.md)
- [E-commerce Flash Sale](../content/hld-design-ecommerce.md)
- [Web Crawler](../content/hld-design-web-crawler.md)

Also modified:

- [Master Interview Approach](../content/hld-interview-framework.md)
- [Real-World Design Overview](../content/hld-design-problems.md)
- [API Gateway & Proxies](../content/hld-api-gateway.md) — fixed the two dead TOC anchors (`7`–`8` now point at existing sections and are renumbered).

## New notes created

**P0 (8):**

1. [Notification System](../content/hld-design-notification.md) — push/email/SMS, preferences, outbox/fan-out, dedupe, provider failover, cost/compliance.
2. [Payment & Ledger](../content/hld-design-payment-ledger.md) — payment state machine, double-entry ledger, idempotency, PSP ambiguity, refunds, reconciliation, payouts, PCI.
3. [Search Engine](../content/hld-design-search-engine.md) — indexing pipeline, document-partitioned inverted segments, fresh overlay, ranking fallback, takedowns/safety, query fan-out.
4. [Cloud Storage & Sync](../content/hld-design-cloud-storage.md) — chunking/dedup, resumable upload, metadata/sync cursor consistency, conflict siblings, sharing/ACLs, lifecycle.
5. [Job Scheduler & Workflows](../content/hld-design-job-scheduler.md) — durable timers and leases/fencing, at-least-once execution + idempotent effects, workflows/sagas, fairness, DST.
6. [Observability Platform](../content/hld-design-observability.md) — metrics/logs/traces, cardinality quotas, TSDB blocks/compaction, log search/sampling, alert evaluation.
7. [Distributed Cache](../content/hld-design-distributed-cache.md) — slots/partitioning, async failover loss window, eviction/TTL, hot-key strategies, cache-aside stampedes, hybrid quota caveats.
8. [Ad Click Aggregation](../content/hld-design-ad-click-aggregation.md) — event-time windows/watermarks, idempotent dedupe, hot-campaign skew, real-time vs billing reconciliation.

**P1 (9):**

1. [Ticket Booking](../content/hld-design-ticket-booking.md)
2. [Proximity Search](../content/hld-design-proximity-search.md)
3. [Key-Value Store](../content/hld-design-kv-store.md)
4. [Leaderboard Backend](../content/hld-design-leaderboard.md)
5. [Live Streaming & Live Chat](../content/hld-design-live-streaming.md)
6. [Collaborative Editing](../content/hld-design-collaborative-editing.md)
7. [Recommendation System](../content/hld-design-recommendation.md)
8. [Identity & SSO](../content/hld-design-identity-auth.md)
9. [Multi-Region & Disaster Recovery](../content/hld-design-multi-region-dr.md)

## Technical inconsistencies fixed

- **Rate limiter:** replaced the fixed-window `INCR`/`EXPIRE` example with an atomic two-window sliding-window-counter script; defined central hard / lease hard / local soft enforcement, the local-batch over-grant bound `N × (B − 1)` + timing term, per-route fail-open/closed policy, multi-region quota semantics and rule control plane.
- **URL shortener:** standardized on 100M new URLs/day, 100:1 reads, a pre-generated 7-character key service, a 5-year default expiry, and separate custom-alias namespace. Tracked/revocable links default to 302/307 without shared caching; opt-in 301/edge caching is explicitly labeled approximate analytics with bounded revocation.
- **News feed:** removed implementation choices from FRs; added ranked/personalized feed requirements with chronological fallback; separated author/follower/follow/delete freshness bounds; added ranking architecture and feature-lag bounds; included retained raw media in storage totals (~103 PB/year, ~515 PB over 5 years) and resized timeline cache with replication/headroom.
- **Instagram:** added the previously missing likes/comments aggregation, search/Explore indexing, private-media authorization and deletion/moderation designs; made counter/search bounds explicit; fixed 10× traffic QPS and egress figures.
- **Chat:** persist durably before Sent ACK; defined 2–500, 501–10,000 and >10,000 group tiers so the 500-member requirement is covered; added media messages, multi-device sync, reconnect cursors and E2EE trade-offs; replaced unreliable keyspace-expiry presence with heartbeat/stream flows.
- **Video streaming:** scoped VOD explicitly; designed search indexing, view/like/comment aggregation and moderation/rights flows; corrected average vs peak egress, comment QPS and storage arithmetic; retained raw originals in durability/storage totals.
- **E-commerce:** replaced per-user reservation key with per-SKU/token + idempotent reservation/order keys; made Postgres the durable authority with outbox/state machine; added expiry reconcilers, fail-closed Redis recovery, sharded stock/token admission and a designed catalog read path; clarified seat booking as a separate variant.
- **Autocomplete:** added a streaming trending overlay against the daily base snapshot, separate anonymous vs personalized cache routes, opt-in personalization/privacy controls, moderation-time blocking and poisoning defenses; fixed HOT-prefix and CDN leak issues.
- **Web crawler:** renamed “Consistency” to crawl-once duplicate suppression; added host-partitioned frontier with leases/fencing, URL-hash dedupe partitions, recrawl/freshness policies, distributed seen-set correctness, SSRF/parser isolation and spider-trap defenses.
- **Ride sharing:** removed the impossible city-wide cellular-outage guarantee and stated offline client behavior; made Postgres TripDB/active-assignment authoritative with Redis locks as advisory leases/fencing, conditional transitions and idempotent dispatch keys.
- **Multi-math corrections found by audit:** fixed recurring-schedule rate and peak-factor consistency plus 10×/100× schedule counts and cost-per-execution units in Job Scheduler; fixed 10× login/schedule/serves growth arithmetic; corrected payment growth, Instagram 10× QPS, live-streaming 10×/100× egress, recommendation event storage, cloud-storage sync peak, collaborative log compression, ad-click growth compounding, leaderboard Redis-shard wording, video average/peak egress and comment QPS, notification 5-year average, observability ingestion-bandwidth totals, multi-region egress, ticket storage totals and e-commerce media storage. See the math audit section below.

## Missing requirements addressed

Every design note now covers the requirement lenses that were missing or implicit in the baseline: security/privacy/compliance, cost/unit economics, observability/operations, DR/backup/RTO/RPO, data lifecycle/retention/deletion, abuse/fraud/moderation, ranking/freshness/evaluation, operator/admin surfaces, idempotency and reconciliation. Each note has:

- 5–8 prioritized, solution-neutral FRs;
- an NFR table with metric, target and rationale for availability, latency, throughput, scalability, durability, consistency/freshness, security/privacy, DR, observability and cost;
- labeled capacity assumptions and derived 1/5-year growth;
- API/data-model/architecture/deep-dive/distributed-systems/failure/security/observability/cost/scalability sections;
- a traceability table (`Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation`) and 5–8 detailed interviewer follow-ups.

The framework now requires the full requirement contract (business goals, functional flow priority, scale/growth, latency/availability, consistency/correctness, security/compliance, cost, DR, retention, abuse/fraud, observability, existing constraints, out-of-scope and conflict prioritization) and includes the requested interview guidance. The overview's requirement checklist and cross-cutting conventions keep assumptions consistent across prompts.

## Repository metadata updated

- [src/data/topics.ts](../src/data/topics.ts): added 17 new topics; synchronized catalog ordering, titles, sections and badges. HLD now has 42 topics (13 fundamentals + 29 real-world).
- [scripts/validate-content.mjs](../scripts/validate-content.mjs): updated pins to 108 reference topics, 88 archive-backed topics and 105 content notes; comments synchronized.
- [scripts/validate-hld-notes.mjs](../scripts/validate-hld-notes.mjs): new editorial/link validator; added `validate:hld` to [package.json](../package.json).
- [content/hld-design-problems.md](../content/hld-design-problems.md): overview replaced with the complete 27-question index, requirement checklist, cross-cutting conventions, follow-ups and quick reference; all dedicated designs are linked and none are listed as complete without a note.
- [README.md](../README.md): counts, build stats, script table, HLD expansion note, validation evidence, limitations and historical-QA caveats synchronized.
- [docs/content-model.md](content-model.md): counts, archive inventory, HLD section totals, catalog/validator docs, build stats, HLD expansion record and link-validation notes synchronized.
- [graphs/graph-notes.md](../graphs/graph-notes.md): fixed the pre-existing dead `#union-find` anchor to `#union-find-disjoint-set`.
- [content/hld-content-review.md](hld-content-review.md): baseline marked as pre-remediation with implementation status and current-state pointers.
- [docs/hld-design-note-standard.md](hld-design-note-standard.md): new editorial standard for HLD design notes.
- `docs/hld-implementation-report.md`: this report.

Related pre-existing LLD/reader/docs QA working-tree edits were left untouched.

## Validation commands executed and results

Run from `/root/projects/dsa` after the final edits:

| Command | Result |
|---|---|
| `npm run validate:content` | **PASS** — 5 tracks, 19/19 lessons, 38 authored questions, 111 cards, 73 extracted questions; archive 108 notes (105 content + 1 graph + 2 bank); reference topics 108 (20 studio-backed: 18 lesson-backed + 2 bank-backed; 88 archive-backed); “Content is valid.” |
| `npm run validate:hld` | **PASS** — 27 design notes + framework + overview; 29 catalog topics in the section; all 16 required H2 sections, NFR/traceability tables, balanced fences, follow-up sections, and all archive internal `.md` links and same-file `#` anchors resolve. |
| `npm run validate:lld` | **PASS** — 5 LLD notes checked (structure, anchors, links, code tabs, KaTeX risk, wrapping, appendix round-trip). |
| `npm run lint` (`tsc --noEmit`) | **PASS**. |
| `npm run build` | **PASS** — 190 assets (129 JS), 108 markdown chunks; entry JS `index-DExZL5oG.js` 1,260.84 kB (378.80 kB gzip), entry CSS `index-q8m7_bZK.css` 406.78 kB (70.49 kB gzip). |
| `git diff --check` | **PASS** (no whitespace errors). |
| Internal link/anchor check | Covered inside `validate:hld` for every catalog archive note (108); no unresolved `.md` targets or same-file anchors. Pre-existing `hld-api-gateway` TOC anchors and `graph-notes` anchor were fixed. |
| Capacity math audit | Independent read-only audit over all 27 design notes found 16 high-confidence arithmetic/unit inconsistencies (plus 3 lower-confidence items inspected and corrected). All identified items were fixed and re-checked. |

**Mermaid/diagram check:** all fenced blocks balance; 45 Mermaid diagrams across the design notes/framework use valid diagram types (`flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `gantt`) and quoted node conventions. A headless-browser render check was not available in this environment, so Mermaid rendering is structurally/editorially validated rather than pixel-rendered (see remaining gaps).

## Remaining gaps or incomplete tasks

- **Browser/visual QA for the new notes** was not run in this environment because no headless browser/Chromium/Playwright is installed. The build succeeds and Markdown/fences/links are validated, but a real browser pass over the 27 `/notes/<id>` pages (Mermaid render, TOC/scroll-spy, responsive layout, KaTeX) is still recommended.
- Mermaid diagrams were checked for syntax conventions and balanced fences, not parsed/rendered by a browser engine; run a browser pass before publishing as frozen visual QA.
- Historical Round-1/Round-2 QA reports and [reference-library audit docs](reference-library-hybrid-content-audit.md) were intentionally left as historical records of the pre-expansion 91-topic state (README now states this); they were not rewritten to the 108-topic archive.
- Capacity numbers remain scenario assumptions/targets; the audit resolved identified arithmetic/unit inconsistencies but assumptions such as provider quotas, model scoring cost, human/ops response cost and traffic growth should be calibrated against real measurements.
- Validator gap (pre-existing, documented): per-category/subgroup counts are still verified by QA/content-audit rather than asserted in `validate-content.mjs` (current facts: 3/10/7/10/42/35/1; HLD 13/29; AI 2/4/6/4/15/4). Adding count pins is a useful next enhancement.

## Recommended next steps

1. Run a browser-based visual/UX QA pass over all 27 design-note routes (Mermaid rendering, sticky TOC, mobile layout, KaTeX, links) and capture refreshed screenshots if the Library/docs copy will claim current visual QA.
2. Add `EXPECTED_CATEGORY_COUNTS` / `EXPECTED_SECTION_COUNTS` assertions to `validate-content.mjs` so catalog growth cannot silently move topics between sections.
3. Periodically re-run the capacity math review when real traffic/vendor costs replace assumptions; keep assumption labels and update the dedicated note + overview quick reference together.
4. Treat the 27-note set as the baseline for future structured lessons/question banks; if the Real-World section becomes studio-backed, add lesson/bank records and update the pinned studio ID set rather than editing only the catalog.
