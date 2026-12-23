# Real-World Design: Search Engine (Indexing, Retrieval & Ranking)

## 1. Problem Statement, Actors & Scope

Design a general web search engine (Google/Bing-style, or the retrieval core behind a large content/product search) that indexes billions of documents and answers keyword queries in a few hundred milliseconds with relevant, fresh and safely filtered results. This note covers the **indexing and query-serving system**; crawling is covered by [the crawler design](hld-design-web-crawler.md) and prefix suggestions by [the autocomplete design](hld-design-autocomplete.md).

The core split is between a **write-heavy, asynchronous indexing pipeline** and a **latency-sensitive, read-heavy query pipeline**. Search is not a database query: it is candidate retrieval over an inverted index, scoring/ranking, filtering, snippet hydration, and a serving architecture built around immutable segments, sharded fan-out and replicas.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| Searcher | Types a query, gets ranked results, snippets, filters, pagination and safe search |
| Content owner / publisher | Provides pages/feeds, expects freshness and takedown/removal |
| Crawler / ingestion producers | Deliver discovered/changed/deleted documents with source metadata |
| Search relevance / ranking team | Defines relevance metrics, ranking signals and evaluation |
| Trust & safety / legal | Blocklists, copyright/privacy removals, spam and policy filters |
| Search platform / SRE | Index builds, serving SLOs, capacity, failover, rollbacks, cost |
| Tenant/product teams (for product search) | Catalog feeds, filters, tenant isolation, ranking boosts |

### Core use cases

1. A user submits a query; the system returns the top results with title/snippet and supports next-page retrieval.
2. New or changed pages become searchable within a freshness bound; deleted/blocked pages disappear within a takedown bound.
3. Publishers/tenants bulk-index or delete documents idempotently.
4. The ranking team evaluates a new relevance model and rolls it out/rolls it back safely.
5. Ops diagnoses a slow query, a corrupted/index-build bug, or a freshness lag without breaking serving.

### In scope

- Document ingestion/validation, canonicalization/dedup, text analysis (tokenization, language/locale, stemming, synonyms/ngrams), dedup and spam/takedown signals.
- Inverted index construction, immutable segments, freshness layer, sharding, replication, compaction and index versioning/aliases.
- Query parsing/rewriting, retrieval, BM25/feature-based ranking, result merge, doc hydration/snippets, query caching, pagination and filters.
- Freshness/deletion propagation, evaluation hooks, observability, cost and multi-region/DR behavior.

### Out of scope

- Web crawling/fetching, robots enforcement and link discovery ([crawler note](hld-design-web-crawler.md)).
- Autocomplete/typeahead serving ([autocomplete note](hld-design-autocomplete.md)).
- Ad auction/serving, shopping transactions, knowledge-graph question answering and rich result rendering.
- Training a large language model or generative answer engine; retrieval hooks are included but model training is a separate ML platform.
- Browser UI and SEO product features beyond result/snippet contracts.

### Assumptions and constraints

- **Assumption:** 10B indexed documents, average 50 KB extracted text/HTML (before compression); 1B queries/day, 5× peak factor, provision for 100k QPS peak.
- **Assumption:** 60% of queries are head/near-head cacheable in aggregate, 40% are long-tail/diverse; result pages average 10 results, ~5 KB serialized excluding images.
- **Assumption:** indexing updates are dominated by 1B crawled/re-crawled pages/month plus product/catalog feeds; high-value news/updates need a separate fresh-index path.
- **Assumption:** 25% annual index growth; query volume grows 30% per year for planning.
- **Constraint:** index data is **derived** from source documents; correctness ultimately depends on the document store/source and on replaying indexing events. Index loss is recoverable by rebuild, but availability during rebuild matters.
- **Constraint:** returned results must be safe: no active malware/phishing links, no removed/blocked content, escaped snippets. Query logs and personalization are privacy-sensitive.
- **Target:** query availability 99.99%; p95 < 200 ms first page, p99 < 500 ms; index freshness for high-priority docs in minutes, batch-normal pages in hours-day; deletion visibility within minutes (details in section 3).

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Answer keyword, phrase and Boolean queries with paginated results and optional filters. | Given a query and locale/filter parameters, returns top results with title, URL, snippet and an opaque continuation token; basic query syntax is documented. |
| FR2 | P0 | Rank results by relevance, authority/quality, freshness, locale and spam/safety signals. | Evaluation sets show ranking quality above the agreed baseline; fallback ranking works when the model/feature service is unavailable. |
| FR3 | P0 | Index new/updated documents asynchronously and make high-priority changes discoverable within a freshness SLO. | A committed update event is reflected in query results within the target for its class; document version/idempotency prevents stale overwrite. |
| FR4 | P0 | Delete/blocklist documents and honor takedowns within a bounded time. | A delete/takedown hides the doc from results and snippets within 2 minutes (target; legal urgent ≤5 minutes) across replicas/regions; reappearance is prevented by tombstone/blocklist. |
| FR5 | P0 | Prevent duplicate/mirror and spam pages from dominating results. | Canonical/dedup/quality pipeline marks or suppresses duplicates; duplicate result rate stays below the evaluation threshold. |
| FR6 | P1 | Support locale/language-aware results and query rewriting (spelling, synonyms, stemming) with explanations/telemetry. | Same query in en-US vs en-IN/fr shows locale-appropriate results; spelling correction keeps original intent. |
| FR7 | P1 | Provide safe search and policy filtering (adult/violence/malware/phishing) for result and snippets. | Policy filters are applied at serving time, logged/audited, and takedowns can be applied via the admin path. |
| FR8 | P1 | Expose idempotent document upsert/delete and bulk-feed APIs for publishers/tenants. | Retrying the same doc id/version/content hash is idempotent; bulk operations report per-item status and cursorable errors. |
| FR9 | P2 | Allow ranking experiments and offline evaluation with safe rollout/rollback. | A ranking model version can be canaried by query cohort and rolled back without reindexing. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Search query API availability | 99.99% monthly; partial results allowed only when explicitly acknowledged | Search is a primary navigation surface; hard failures lose sessions/revenue. |
| Latency | First-page query latency | p95 < 200 ms, p99 < 500 ms end-to-end at serving edge | User flow expects near-instant results; tail matters because coordinators fan out to many shards. |
| Latency | Document upsert API | p95 < 300 ms commit to durable queue; freshness is measured separately | Async indexing decouples ingest from query; ingestion should still be responsive. |
| Throughput | Query serving | 60k QPS typical peak, provisioned 100k QPS | 1B/day average is ~11.6k QPS; peak and bursts need headroom/cache. |
| Scalability | Index and QPS growth | Scale to 10× docs/QPS through shards/replicas/cache, with linear ops cost under control | 5-year planning target is ~30B docs and multi-billion queries/day. |
| Durability | Source documents/index metadata | Source doc store/object backup durable; index rebuildable; no acknowledged ingest event lost (replicated queue/checkpoint) | Index loss is recoverable, but source/deletion tombstones must not be lost. |
| Consistency | Document visibility | Per-doc monotonic version; tunable eventual freshness (high-priority minutes, normal ≤4 h, long-tail ≤24 h); takedown ≤2 min; query sees a consistent snapshot per page request | Search cannot be a globally linearizable replica of the web; staleness must be explicit and monotonic to prevent deleted/old content reappearing. |
| Security & privacy | Query/doc access | Tenant/private-doc filters enforced at index/query; snippets escaped; query logs privacy-controlled | Search results can leak private content or inject script into a result page. |
| DR | Region failure / index corruption | Query RTO 30 min, index refresh RPO ≤15 min for changes; rebuild from source; snapshots for recovery | Search index is large but derived; availability is restored by replicas/other region and rebuilding from durable sources. |
| Observability | Freshness and latency SLIs | 100% of query/ingest paths carry query/doc ids; p95/p99 per shard, freshness and takedown lag tracked | Tail fan-out issues and stale deletions are hard to detect from averages alone. |
| Cost | Cost per 1k queries and per indexed TB | Sustained reduction without exceeding latency/quality; cache hit ratio and replica count reviewed monthly | Index RAM/SSD, replicas and fan-out CPU dominate cost; logging/tracing can surprise. |

## 4. Capacity Estimation

All numbers are **Assumptions** unless marked **Derived** or **Target**.

### Query path

- **Assumption:** 1B queries/day, 5× peak factor.
- **Derived:** average $= 1{,}000{,}000{,}000 / 86{,}400 \approx 11{,}574$ QPS; peak $\approx 57{,}870$ QPS. **Target:** provision 100k QPS (burst/headroom).
- **Assumption:** top-10 response averages 5 KB serialized (text/snippets/links; excludes images); 60% of queries can hit a safe shared query/snippet cache.
- **Derived:** query ingress $\approx 100\text{k} \times 500\text{B} = 50\text{MB/s}$ at provisioned peak; egress without cache $100\text{k} \times 5\text{KB}=500\text{MB/s} \approx 4\text{Gbps}$. With 40% origin fraction, origin egress $\approx 1.6\text{Gbps}$ plus cache fill; budget for 10 Gbps edge egress/headroom. Personalized results must not use shared caches.
- **Derived:** query log/analytics at 1B/day: 1 KB/query means 1 TB/day raw; sample/anonymize/aggregate, e.g., 10% full logs + aggregated counters, and retain ≤30 days for raw query logs depending on privacy policy.

### Index and document storage

- **Assumption:** 10B docs, average extracted text 50 KB; compressed inverted postings with positions/frequency average 4 KB/doc; doc metadata + crawl/rank fields 1 KB/doc; doc store/for snippets/raw text 2 KB/doc (compressed, or reference to source object store).
- **Derived logical index:** postings $10\text{B} \times 4\text{KB} = 40\text{TB}$; metadata $10\text{B} \times 1\text{KB} = 10\text{TB}$; snippet/doc store $10\text{B} \times 2\text{KB} = 20\text{TB}$; total $\approx 70\text{TB}$ logical before segment overhead/compression variability. With **3 replicas** and merge/headroom (2× temporary segments at peak) plan $\approx 70 \times 3 \times 1.3 \approx 273\text{TB}$ hot serving storage; SSD/RAM index caches sized separately.
- **Derived ingest:** 1B changed docs/month $= 1\text{B} / (30 \times 86{,}400) \approx 386$ docs/s average; peak 2–4× $\approx 800$–1,500 docs/s. Each doc 50 KB text $\Rightarrow 19\text{MB/s}$ average, ~80 MB/s peak raw text; tokenization/indexing CPU dominates network. Real-time high-priority stream is a smaller subset (e.g., 1–5M docs/day, 5k–50k events/s for updates if feeds are frequent; size separately and cap per-tenant).

### Freshness tier and growth

- **Assumption:** hot-fresh tier holds 100M recently changed/high-priority docs in memory/SSD for minutes-hours visibility; derived postings+metadata ~100M × 5KB = 500GB logical, replicated 2–3× ~1.5TB; much smaller than main index. High-priority update events go through a streaming indexer with dedicated capacity.
- **Assumption:** growth 25% docs/year and 30% queries/year. After 1 year: ~12.5B docs, ~1.3B queries/day; after 5 years: ~30.5B docs, ~3.7B queries/day. At 5 years provision ~10× current capacity (~3–4TB up to ~2–3PB hot serving storage depending on retention/compression) and plan to tier older/cold shards.

### Architectural implications

- Fan-out amplification matters: 100k QPS hitting 100 shards means 10M shard requests/s if no caching/early termination; replicas and query caching are core, not an afterthought.
- Query-serving storage is memory/SSD-heavy; use compressed postings, block skipping and tiered indexes, and budget index replicas per shard based on QPS × fan-out.
- Index builds and merges need CPU and temporary disk larger than steady state; schedule merges to protect query latency. Quest for "one giant index" is rejected: document-partitioned shards with replicas are needed for availability and scale.

## 5. API Design

### Query API

```http
GET /v1/search?q=distributed%20systems%20interview&locale=en-US&page_size=10&safe_search=strict&cursor=eyJ...
Authorization: Bearer <optional-user-token or service-key>
```

```http
200 OK
{
  "query_id": "q_7f3c...",
  "results": [
    { "doc_id": "d_1", "url": "https://...", "title": "Distributed Systems ...", "snippet": "..." },
    { "doc_id": "d_2", "url": "https://...", "title": "System Design ...", "snippet": "..." }
  ],
  "next_cursor": "eyJ...",
  "partial": false,
  "took_ms": 87
}
```

- Query parameters: `q` (bounded length, e.g., ≤512 chars), `locale`, `page_size` (default 10, max 50), `cursor` (opaque, snapshot-bound), optional `safe_search`, tenant/product filters. Expose advanced syntax (quotes, `site:`, Boolean) only with clear validation; do not allow unbounded query complexity/expansion.
- **Cursor pagination:** for first pages, cursor encodes ranking snapshot/offset and expires (e.g., 15–60 min) because results shift as the index updates. Deep result sets (thousands) are capped or require an asynchronous export/search-scroll endpoint; unbounded page numbers create unstable and expensive queries.
- **Caching headers:** popular anonymous queries may return `Cache-Control: public, max-age=30, stale-while-revalidate=30` with normalized query/locale variation and purge/blocklist invalidation. Personalized/private queries use `private, no-store` and never shared CDN caching.

### Ingest and admin APIs (internal / publisher)

```http
PUT /v1/documents/{doc_id}
Authorization: Bearer <publisher-service-token>
Idempotency-Key: doc_99128-v7
Content-Type: application/json

{
  "url": "https://publisher.example/article/1",
  "title": "Article title",
  "body": "Extracted text ...",
  "locale": "en-US",
  "source": "publisher-feed",
  "content_hash": "sha256:...",
  "version": 7,
  "published_at": "2026-12-23T07:00:00Z"
}

202 Accepted
{ "doc_id": "doc_99128", "version": 7, "status": "queued" }
```

- Retrying same `doc_id`/idempotency key returns the same accepted result; a newer `version` supersedes older ones; stale versions must not resurrect. `DELETE /v1/documents/{doc_id}` writes a durable tombstone (with version and reason); bulk endpoints use a job id + cursorable per-item errors, and are rate-limited.
- Ingestion is async: `202` means durably enqueued, not yet searchable; expose `GET /v1/documents/{doc_id}/status` for ingestion/indexing state and `GET /v1/documents/{doc_id}/events?cursor=...` for audit.
- Admin takedown: `POST /v1/admin/blocklist` (pattern/URL/doc id with reason/legal ticket; RBAC + audit) and `POST /v1/admin/reindex` (bounded, approved) return job ids. Admin query endpoints are paginated and audited.

### Auth, idempotency and errors

- Public search can be anonymous with IP/API rate limits; authenticated users may receive personalization; private/tenant docs require doc-level ACL filters propagated to shard queries. Index/publisher APIs use mTLS or scoped tokens and tenant isolation; admin uses RBAC + MFA/step-up.
- Idempotency on upsert/delete is `(doc_id, version/idempotency_key)`; index jobs are idempotent by source checkpoint. Query GET is naturally safe/retryable; the cursor token is opaque and expires.
- Errors: `400` invalid syntax/bounds; `401/403` auth; `404` on admin doc status; `409` version conflict or stale upsert when strict version check requested; `429` rate-limited with `Retry-After`; `503` if no healthy index shards (degraded mode may return partial with explicit flag where policy permits); query timeout returns a bounded partial/empty result according to product policy and logs the timeout—never silently claim completeness.

## 6. Data Model

### Entities

| Entity | Key fields | Storage / indexes |
|---|---|---|
| `document` | `doc_id`, `canonical_url`, `tenant_id`, `title`, `body_hash`/source ref, `language`, `published_at`, `crawled_at`, `content_hash`, `version`, `status` (`active/tombstone/blocked`), `quality_score` | Authoritative doc metadata/source store (relational or object + KV index) keyed by `doc_id`; unique canonical URL per tenant; index `(tenant_id, doc_id)` for hydration |
| `doc_version` | `doc_id`, `version`, `content_hash`, `received_at`, `source`, `deleted_at` | Append/history (retention limited) for audit/idempotency; partition by doc_id/time |
| `index_segment` | `segment_id`, `index_alias`, `shard_id`, `doc_id_range/hash`, `term_dictionary_ref`, `postings_ref`, `doc_meta_ref`, `min_version`, `max_version`, `state` (building/ready/obsolete) | Immutable object storage + local SSD/RAM serving copies; segment manifest in control DB |
| `posting` (logical) | `term`, `doc_id`, `field`, `position_list`, `tf`, `doc_len` | Inside immutable segment files; not a row store. Sorted by term then doc_id; compressed delta encoding |
| `index_shard` | `shard_id`, `replica_id`, `host`, `state`, `assignment_epoch`, `doc_count`, `size_bytes` | Control metadata; leader/lease assignment and replicas |
| `blocklist/takedown` | `rule_id`, `pattern`/`doc_id`/`url_hash`, `reason`, `scope` (global/tenant), `effective_at`, `expires_at`, `requested_by`, `ticket_id` | Durable control DB + served to query coordinators/shards; strong freshness requirement; audit |
| `ranking_model` | `model_id`, `version`, `feature_schema`, `artifact_ref`, `cohort`, `status`, `metrics` | Model registry; serving reads active pointers; rollback is pointer swap |
| `query_log` | `query_id`, `normalized_query`, `locale`, `result_ids` (sampled/anonymized), `latency_ms`, `experiment_cohort`, `timestamp` | Privacy-controlled analytics store, partitioned by time; retention ≤30 days raw (assumption) |
| `sync_checkpoint` | `source`, `partition`, `offset`, `updated_at` | Durable queue/indexer offsets for exactly-once rebuild/recovery |

### Index model, partitioning and replication

- **Inverted index segment:** term dictionary → postings list (doc ids, term frequency, positions/field, doc length) plus stored doc metadata. Segments are immutable; updates/deletes create a new segment document version or tombstone (delete bitmap), and merges compact old segments. This LSM-like design makes ingest/commit cheap and queryable snapshots atomic per segment set.
- **Document-partitioned shards** (chosen): each shard indexes a hash/range of `doc_id` and builds its own local inverted index. A query coordinates to all shards (or a subset for filters), retrieves local top-K, and merges. This avoids massive term-dictionary replication and is easy to scale by adding shards; the cost is fan-out (N shard requests per query) and tail latency. **Term-partitioned shards** send a query only to shards owning query terms but make hot terms/hot shards and dictionary capacity painful; use it only for very selective, huge dictionary workloads. Hybrid/tiered approaches can be added later.
- Each shard has multiple **replicas** (leader + followers or independent read replicas loaded from the same immutable segment) in different AZs; one replica serves writes/merges while any replica can serve reads. Query coordinator retries/hedges to a healthy replica for tail latency; a shard outage degrades coverage for its doc range unless a replica is healthy.
- **Doc metadata store** maps doc id → URL/title/snippet source and version. Queries fetch snippets/hydration only for the top merged results, not for every hit; use a read-optimized cache/CDN for popular docs and keep source text compressed/off hot index nodes.
- **Freshness layer:** separate streaming index/segments for recent high-priority updates, merged into the main index periodically. The serving coordinator queries both fresh and main shards and deduplicates by doc_version, preferring the newer version; deletes are tombstones in both. High-priority delete/blocklist state is pushed to coordinators/replicas and rechecked at hydration.

### Lifecycle, schema evolution and consistency

- Documents/source content retention: doc body per product/legal policy; tombstones and blocklists retained as long as needed to prevent resurrection. Index segments rebuildable from source doc store + checkpoint; old index versions deleted after alias cutover/retention.
- Query logs are sampled/anonymized by default; PII-like queries require privacy controls, deletion and retention (e.g., raw logs 30 days, aggregates longer). Indexed personal/private data requires ACL metadata and respecting source deletion; never expose an unauthorized doc via a shared cache.
- Index schema/model changes use **aliases**: build new index version/schema in the background, validate on a canary, atomically switch read alias, retain old version for rollback. Queries read an immutable alias/snapshot set. Doc updates are idempotent with `doc_version`; tombstones win over older active versions (monotonic).
- Consistency: each doc has linear-ish last-writer version at ingestion; index visibility is eventual by class. Query pagination snapshot consistency is per query/cursor via segment alias, not globally across time. Ranking feature values may be slightly stale; fallback to static BM25 when model/features degrade.
- Cross-shard query results are not a global transaction: partial replica failures can omit a shard’s docs. The response must mark partial results (or fail) according to product policy; never merge stale deleted docs because tombstones are applied before returning/hydration.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Sources["Crawler / publisher feeds / tenants"] --> Ingest["Ingest API + durable queue"]
    Ingest --> Norm["Normalizer / language / dedup / spam signals"]
    Norm --> Builder["Index builders (batch segments)"]
    Builder --> SegStore[("Segment object store (immutable)")]
    Norm --> StreamIdx["Fresh indexer (high-priority stream)"]
    StreamIdx --> FreshNodes["Fresh index shards (memory/SSD)"]
    SegStore --> MainNodes["Main index shards + replicas (memory/SSD)"]
    DocStore[("Document metadata & snippet store")] --> Hydr["Hydration / snippet service"]
    Ingest --> DocStore
    Browser["Searcher"] --> Edge["Edge / API gateway + rate limit"]
    Edge --> Cache["Query cache (anonymous head queries)"]
    Cache -->|"miss"| QFront["Query parser / rewriter / coordinator"]
    QFront --> MainNodes
    QFront --> FreshNodes
    QFront --> Hydr
    QFront --> Ranker["Ranker / features + model registry"]
    Hydr --> Edge
    Edge --> Browser
    QFront --> Logs["Query analytics / eval (sampled)"]
    Admin["Trust & safety / admin"] --> Blocklist[("Blocklist & takedown store")]
    Blocklist --> Edge
    Blocklist --> MainNodes
    Control["Index control plane (aliases, shards, leases)"] --> Builder
    Control --> MainNodes
    Control --> FreshNodes
    Cache --> Edge
    Logs --> Eval["Offline eval / ranking experiments"]
    Eval --> Ranker
```

Query fan-out, caching and storage primitives build on [Caching](hld-caching.md), [Databases & Storage](hld-databases.md), [CAP & Consistency](hld-cap-consistency.md) and [Distributed Systems](hld-distributed-systems.md).

### Component responsibilities

- **Ingest API + durable queue:** accepts idempotent document upserts/deletes, validates schema/limits, enqueues durable events (partitioned by doc id), returns `202`. Separate critical freshness/delete lanes from bulk reindex/catalog feeds; backpressure and quotas per publisher/tenant.
- **Normalizer/analysis:** canonical URL/duplicate detection (content hash/SimHash), language detection, HTML text extraction if not already extracted, tokenization, stemming/stopwords, synonyms, ngrams, quality/spam signals, ACL metadata. Invalid/misleading docs are quarantined, not silently dropped; pipeline emits lineage/status.
- **Index builder:** consumes batches/fresh events, builds immutable segments with per-doc version/tombstone, pushes segments to object storage and loads them on shard replicas. Uses checkpointed exactly-once style idempotent builds (segment id/version) and periodic merges; segment build is CPU/IO-heavy and isolated from query nodes.
- **Fresh indexer:** streaming path for high-priority content, updates a small set of in-memory/SSD segments with short merge windows; ensures visibility within minute-level freshness; tombstones/blocklists apply immediately. Bulk batch index is authoritative for long-tail docs.
- **Index serving nodes:** hold shard replicas, execute local term/Boolean/filter queries, return top-K with scores and doc version; report shard health and latency. They are stateless-ish (data loaded from segments) and can be replaced/restarted without losing data.
- **Query frontend/coordinator:** normalizes/validates/rewrites query; checks safe anonymous cache; selects index aliases/fresh/main; fans out to all shard replicas with hedged/parallel execution and a deadline; applies ACL/blocklist/spam filters; merges/reranks top-K; fetches snippets only for final top-N; builds pagination cursor; returns partial flag on degradation. Caps query length/term count/expansion blowup.
- **Ranker/features:** combines BM25/static features, authority/quality/freshness/locale, click-based/ML signals; supports model version/cohort rollout and fallback to BM25/static score. It must not block the critical path unboundedly: bounded latency budget, cached features, optional rerank for top-K only. Evaluation/offline metrics gate rollouts.
- **Hydration/snippet:** retrieves title/snippet/doc metadata for top results from doc store/cache, escapes HTML, applies removed-doc checks again; does not expose full private body and uses a bounded response size.
- **Blocklist/takedown control:** low-latency shared configuration plus query-time and index-time enforcement; legal takedowns must apply across aliases/regions, with audit. Query results caches must be invalidated or keyed with blocklist version.
- **Query cache:** caches normalized anonymous query results (with safe-search/locale variation) for a short TTL; never caches personalized/private results across users; purge or version on high-risk takedowns; stale-while-revalidate with bounded staleness.
- **Doc store:** source of truth for title/snippet/body metadata and delete/version state; indexing pipeline checkpoints ensure reindex/replay. It may reference compressed objects for body/snippets instead of storing everything in hot DB.
- **Control plane:** aliases/index version pointers, shard assignments, leases/fencing, replica placement, merge scheduling, model registry. Operators can pause merges, roll back aliases and freeze problematic tenants.

### Request and event flows

**Query:**

1. Client sends query to edge/gateway; auth/rate limit, query validation and safe-search/locale normalization occur.
2. Anonymous head query may hit shared query cache; on hit, response returns (freshness bounded by TTL and blocklist version). Personalized/private queries bypass the shared cache.
3. Coordinator parses/rewrites query, determines relevant aliases (fresh + main) and filters, and fans out local retrieval requests to one healthy replica per shard with a deadline.
4. Each shard scans its local term lists/intersections, applies filters/ACL/blocklist, and returns top-K local doc ids/scores/versions.
5. Coordinator merges and deduplicates (tombstones/newer version wins), applies global ranking/rerank model with bounded feature fetch, selects top page_size; on shard timeout, either marks `partial: true` with available shards or fails according to policy.
6. Hydration fetches title/snippet for selected docs, checks takedown/version again, escapes output; returns results + opaque next cursor (snapshot/offset/expiry) + timing.
7. Sample query id, result ids, latency, errors and ranking cohort into privacy-controlled logs; update aggregate metrics.

**Indexing:**

1. Publisher/crawler calls upsert/delete with idempotency key + version; ingest writes durable event and metadata/doc store changes transactionally where possible (outbox), returns `202`.
2. Normalizer consumes event, deduplicates/derives analysis, writes normalized doc + status/checkpoints. High-priority selector routes to fresh stream; bulk docs go to batch segments.
3. Builder produces immutable segments and updates segment manifest/alias with version checks; replicas load segments and switch alias atomically. Deletes produce tombstones and blocklist propagation.
4. Query coordinators discover new segments/aliases via control watch; old segments are retained for rollback and garbage-collected after a grace period. A periodic merge compacts segments without changing observable doc versions.
5. If a build/segment is corrupt, serving continues on the previous alias; failed build is quarantined and rebuilt from doc store/checkpoint; every deletion/takedown is durable and replayed.

**Synchronous vs asynchronous:** query path is synchronous with bounded fan-out; indexing/merge/ranking feature updates/takedown replication are asynchronous. Query cache is an optimization and must never override blocklist/takedown authority.

## 8. Component Deep Dives

### 8.1 Inverted-index segments, sharding and fan-out tail latency

The index stores term → postings (doc ids, tf, positions/fields) plus doc length. Postings are sorted by doc id and delta-encoded with block-level skip lists so Boolean AND/OR and phrase queries can advance without scanning every posting. Immutable segments make updates LSM-like and queries atomic over a segment alias; background merges reclaim tombstones/duplicates.

Document-partitioned shards are chosen because the query workload fans out naturally and doc additions are simple. A query must hit all shards (or a deterministic filter subset) and merge local top-K. With 100 shards and 100k QPS, raw fan-out would be 10M shard QPS; replicas plus shared caches and early termination are mandatory. Tail latency comes from slow shards (GC, disk, hot term, reducer). Mitigations: replicate shards across AZs, hedge requests to backup replicas after a threshold, deadline/cancellation propagated to shards, top-K heap per shard, skip/block-max pruning, and separate cache for head queries. Term-partitioning is considered only if query-term skew makes document fan-out unaffordable; it introduces hot-term shards and dictionary movement costs, so it is not the default.

### 8.2 Freshness layer: streaming index + batch index

Users expect new high-value content quickly, but rebuilding a petabyte-scale index per update is impossible. The design separates:

- **Batch index:** periodic builds from normalized docs for broad coverage; efficient, compact, but hours/days stale.
- **Fresh/streaming index:** small, rapidly updated segments for high-priority docs and deletes; orders of magnitude smaller and can be served alongside batch results.

The coordinator queries both, deduplicates by doc version, and prefers the newest visible version; tombstones in either tier suppress the doc. Fresh segments merge into the batch index asynchronously; merge lag does not violate visibility as long as the fresh layer retains recent docs. Delete/takedown is a separate high-priority control path and must override caches. Trade-off: more complex serving/merge and duplicated doc storage versus freshness. Freshness must be defined per class and validated with change-injection tests (publish doc, measure search visibility). Deletes are monotonic; a stale shard must check tombstone state before returning/hydrating a doc.

### 8.3 Ranking, relevance and evaluation

Ranking has three layers:

1. **Retrieval/recall:** BM25/lexical scoring plus query rewriting (stemming, synonyms, spelling) retrieves candidates. Keep a deterministic lexical fallback so search works when ML services fail.
2. **Signal scoring:** authority/PageRank-like links, freshness, locale, content quality, click/engagement feedback, spam/safety exclusions. Signals must be versioned and reproducible for debugging; feature staleness is bounded.
3. **Learning-to-rank/rerank:** optional model scores top-K candidates using query/doc/user/locale features, with a latency budget and fallback if timeout. Personalization depends on opt-in/auth and is never applied to shared cache results.

Evaluate offline with labeled relevance judgments (nDCG/MRR), online via A/B and guardrail metrics (latency, zero-result, click, complaints). Ranking model changes are independent of index schema and canaried by cohort; a bad model rolls back via pointer. Don't let a ranking experiment leak private/tenant docs or override safety filters.

### 8.4 Query processing, caching and safety

Query parsing validates syntax/length and caps term expansion (synonyms, stemming, wildcard) to prevent CPU blowup. The coordinator caches only anonymous normalized query+locale+safe-search responses for a short TTL, with stale-while-revalidate and invalidation/versioning on takedown/high-risk content. Personalized queries require user auth, bypass shared cache, and limit stored user features. Snippets are escaped after hydration; URLs are checked against malware/phishing/blocklist at serving time, not just indexing time. Query logs are sampled, pseudonymized and retained per privacy policy; internal admin search sees only authorized/masked data. A malicious query should not be able to force unbounded shard work: enforce CPU/memory/time budgets per request and rate limits per IP/user/tenant.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Index sharding | Document-partitioned shards with replicas | Term-partitioned shards | Avoids global term dictionary and scales doc adds; pays fan-out and tail latency, mitigated by replicas/caching. |
| Update model | Immutable segments + background merge + fresh tier | Mutable index rows / reindex every update | Fast atomic swaps and crash-safe rebuilds; merging/freshness complexity. |
| Ranking | Lexical retrieval + feature/model rerank with fallback | Single static BM25 or pure ML | Quality vs explainability/latency; fallback keeps availability when ML fails. |
| Freshness | Streaming fresh index merged into batch | Only nightly rebuild | Minute-level freshness for high-value docs vs duplicate storage/serving complexity. |
| Cache | Anonymous head-query cache with takedown versioning | No cache or shared cache for all queries | QPS/cost savings vs staleness/privacy risk; personalized/private traffic bypasses. |
| Deletes | Durable tombstones + blocklist served at query/hydration | Best-effort deletion from index only | Prevents stale resurrection across replicas/caches; needs extra checks/storage. |
| Shard topology | Replicated document shards, hedged reads | Single hot index / term sharding | Availability/tail latency vs resource cost; term sharding deferred until skew justifies it. |

## 9. Distributed Systems Considerations

- **Consistency:** document version is monotonic at ingestion and index visibility is eventual; tombstones are monotonic and override active docs. A query sees a consistent segment alias snapshot per request/page, but results can shift across cursor pages as aliases/new docs roll in. No global linearizable view of the web is claimed.
- **CAP/PACELC:** query serving favors availability with bounded staleness and replica failover; deletes/private-doc ACL violations are treated as correctness violations, so tombstones/safety checks fail closed where feasible. Index control writes (alias swap, shard assignment) require a leader/consensus to avoid split-brain double-active shards.
- **Partitioning and shard ownership:** hash/range partition by `doc_id`; control plane assigns shard replicas with leases/epochs; stale indexer/replica cannot publish a newer alias without current epoch. Rebalancing copies immutable segments and warms replicas before traffic shift.
- **Fan-out and partial failure:** a query is a scatter-gather with per-shard deadlines; one slow shard can dominate p99. Use replicas, hedged requests (cost trade-off), cancellation and early termination; if quorum of shards answers, mark partial rather than blocking. Partial results must be logged for SLOs.
- **Indexing delivery:** at-least-once queue with idempotent builder keyed by doc version/segment id; checkpoints and replay ensure no acknowledged update is silently lost. Exactly-once materialization is an effect of idempotency + monotonic version checks, not a broker promise.
- **Leader election/fencing:** control plane/segment manifest updates use consensus or a lease with fencing token; index builders and shard replicas reject stale epochs. Query coordinators only route to replicas whose heartbeat/epoch is current.
- **Backpressure:** ingestion queues apply per-publisher backpressure and priority lanes; query path uses rate limits and load shedding (cached/partial) rather than unbounded queueing. Merges and reindex jobs are throttled to protect p99 query latency.
- **Clocks:** `published_at`/crawl timestamps are source metadata; internal event ordering uses sequence/version and queue offsets, not wall clocks. Freshness SLIs use ingestion/receive timestamps plus trust source timestamps. Distributed cursors expire based on a safe TTL.
- **Data repair:** source doc store + index checkpoint are the recovery basis; corrupted segment rebuilds produce a new alias and are validated (doc count/hash/freshness) before cutover. Blocklist/takedown state is replicated to every region and must not be reconstructed from a stale index alone.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation |
|---|---|---|---|---|
| Query API/coordinator instance failure | Health checks, 5xx, LB ejection | Brief query failures | Remaining coordinators serve; client retries safe GET | Stateless restart; query ids/logs available; no data repair |
| Index shard/node failure | Heartbeats, shard error/latency, missed shards | A doc range may be missing or slow | Route to healthy replica; hedge; if no replica, return partial marked or fail per policy | Promote/restart replica from immutable segment; control plane rebalances; verify doc counts/hash |
| Index segment corruption or bad build | Checksum mismatch, query errors, build validation, canary recall drop | Wrong/missing results for affected segment | Keep previous alias serving; quarantine new segment; alert relevance/ops | Rebuild segment from doc store/checkpoint; validate, switch alias with rollback copy |
| Doc metadata/hydration store failure | DB errors/latency, miss rate | Results missing snippets/hydration | Return cached snippets where allowed; show titles from index metadata; do not expose stale removed docs | Failover read replica/restore; rebuild doc store/caches from source; audit tombstone state |
| Ingest queue/broker failure or backlog | Producer errors, consumer lag, checkpoint age | Delayed indexing/freshness, not lost accepted events | Durable ingest falls back/returns 503 if cannot persist; pause bulk feeds; protect freshness lane | Replay from durable queue/source/checkpoint; idempotent builders; monitor freshness recovery |
| Query cache outage/poisoning | Cache errors, wrong-result/cross-user reports | Higher origin QPS/latency or privacy leakage if misconfigured | Bypass cache to origin; enforce auth/personalization checks; clear affected keys | Warm from origin; audit cache key/variant logic; invalidate by blocklist version |
| Network partition | Cross-region/AZ health, replication lag | Some indices/features stale or unavailable | Serve local replicas; fail closed for private/takedown checks if uncertain; queue cross-region updates | Heal and replay queues; verify monotonic doc versions/tombstones; alias reconciliation |
| AZ failure | Zone health, capacity | Short errors/tail latency | Surviving AZ replicas absorb reads; builders/merges pause or shift; autoscale | Reassign shard replicas, warm from segments; verify no stale epoch writes |
| Regional outage | Region health, DNS/global load balancing | Search unavailable in region or degraded to other region | Route traffic to DR region if index copy/credentials available; or serve partial/stale reads with warning; block admin/index writes until consistent | RTO 30 min/RPO ≤15 min for changes; replay source/queues, rebuild/refresh index, reconcile tombstones/blocklists, validate relevance/latency |
| Data/delete corruption or stale resurrection | Freshness/delete monitors, user/takedown reports, audit queries | Blocked/deleted doc appears or fresh doc missing | Apply blocklist/tombstone at query/hydration, disable caches for affected queries; incident kill switch | Replay durable tombstones/version events across all shards/regions/caches; rebuild affected aliases from doc store; manual takedown verification |
| Bad ranking model/feature deploy | Canary nDCG/CTR/latency, complaint spike | Worse relevance or latency | Automated rollback/pointer to previous model; fallback BM25; disable personalization | Evaluate logs, retrain/fix features, re-canary; no index rebuild required |
| Hot query/term or shard overload | Per-shard CPU/latency, query QPS by term, saturation | p99 spikes/timeouts | Reject/cap expensive queries, rate limit abusive clients, serve cache/stale, shed low-priority rank features | Add replicas/cache partitions, rebalance hot shards (or term-shard hot terms), optimize prune/early termination |

**Repair authority:** source doc store + durable ingest events/tombstones are the source of truth; index segments and caches are derived. Restore from alias snapshots/checkpoints, rebuild, validate, then cut over. Deletions/ACL/takedown may be more important than completeness: fail closed or block affected docs while re-verifying.

## 11. Security & Compliance

- **AuthN/AuthZ and tenant isolation:** public query may be anonymous; authenticated personalization requires user auth; publisher/index APIs use scoped service tokens/mTLS; admin/takedown uses RBAC/MFA and audit. Tenant/private-doc ACL metadata must be applied at shard retrieval and rechecked at hydration; cache keys include tenant/visibility and never mix private docs. Query/ACL filter bypass is a critical incident.
- **Content and output safety:** HTML-escape titles/snippets, validate/sanitize URLs, block `javascript:`/data URLs, apply malware/phishing/adult/violence blocklists at index and serving time. Query parser limits syntax/term expansion to prevent injection/DoS. Avoid reflecting raw query HTML in error pages; set CSP/headers at the portal.
- **Index poisoning/spam:** adversarial publishers can inject repeated keywords/links. Use canonicalization, near-duplicate detection, quality/link-spam signals, per-publisher quotas/anomaly checks and moderation; do not let cheap content dominate by simple frequency. Takedown/appeals and audit trails are required.
- **Privacy:** query text and click data may contain PII; sample/anonymize logs, set short raw retention, obey deletion/DSAR workflows, disclose personalization and allow opt-out. Private/tenant documents must honor ACLs and source deletion. Indexed snippets should respect robots/legal and not leak paywalled/private content beyond policy.
- **Compliance assumptions:** copyright/DMCA-style takedown, data-residency/localization, privacy laws (GDPR-like), accessibility/product policy. These are legal/organization requirements to confirm; the system must provide versioned policies, audit and per-region controls rather than hardcode one jurisdiction.
- **Encryption/secrets:** TLS in transit; encryption at rest for source docs, index/object segments, query logs and blocklists; key rotation via KMS; secrets for model/feature services in a vault; no plaintext PII in debug logs. Admin indices/query tools should be isolated from public traffic.
- **Audit:** record publish/delete/takedown/blocklist changes, index alias/model rollouts, admin queries and data access with actor/reason/ticket; retention aligned with legal. Immutable audit storage prevents covering tracks.

## 12. Observability & Operations

### SLIs, SLOs and alerts

- **Query:** availability, p50/p95/p99 latency end-to-end and per shard, error/timeout/partial-result rate, zero-result rate, shard fan-out fan-in, cache hit/stale ratio, QPS by query class, ranking A/B guardrails. SLO 99.99% and p95 < 200 ms; error-budget burn alerts.
- **Freshness/deletes:** visibility lag per doc class (p95/p99), takedown/blocklist propagation lag, tombstone replay lag, freshness layer segment age, stale deleted-doc count (must be zero by validation). Alert on delete visibility SLO breach and freshness backlog.
- **Indexing:** ingest accepted/rejected/backlog, queue lag/checkpoint age, index build success/duration, segment count/size/merge schedule, doc count/checksum mismatch, quarantine/DLQ. Page on build failure/bad segment; ticket on merge pressure.
- **Ranking/quality:** offline nDCG/MRR on regression sets, online click/engagement and complaint rates, model latency/error/fallback rate, feature staleness. Canary compares to control before full rollout.
- **Cost/capacity:** cost per query/index TB, QPS per shard, replica load, memory/SSD pressure, cache origin offload, index growth forecast. Headroom at peak for shards/coordinators.

### Operations

- Trace each query with query id across edge → coordinator → shards → hydration/ranker; attach shard ids, latency, result counts, partial flag, cache hit. Do not log raw private query text at info level; redact sensitive params. Use low-cardinality metric labels (locale class, shard, cache/fallback, error class) with logs/exemplars for investigation.
- Dashboards: per-shard latency/load/health, query funnel, freshness/takedown age, ingest pipeline, segment build/merge, ranking experiment health, cache hit/error. Alert on SLO burn, shard failure, takedown lag, component build corruption and freshness backlog.
- Runbooks: shard failover/replica restore, corrupt segment rebuild/alias rollback, index schema migration, bad ranking model rollback, freshness lane overload, takedown emergency, region failover, cache poisoning/clear, ingest queue backlog. Include validation checks (doc counts/hash, canary recall) before alias cutover.
- Deployment: build immutable index versions and cut aliases; run canaries on query cohort; no in-place segment mutation. Deploy query/ranker/parser with feature flags and dark launches; preserve old API fields, backward-compatible schemas. Avoid merging during peak; pause merges if p99 breaches budget.
- Capacity: test shard fan-out tail at peak, headroom for 2× cache miss, separate freshness lane capacity, and index rebuild time within RTO. Run regular game days for shard/AZ/region failure and takedown propagation.

## 13. Cost Optimization

- **Major drivers:** index serving RAM/SSD and replicas (dominant), query coordinator/shard CPU (fan-out × QPS), index build/merge CPU and temporary storage, doc store/object storage, CDN/query egress, observability logs/traces, ranking/feature compute. Each extra replica or hedge increases query capacity but multiplies infrastructure cost.
- **Levers:** postings compression/block skipping/early termination and top-K pruning reduce CPU/IO; shared anonymous head-query cache cuts fan-out; tiered index storage (hot recent/high-value shards on SSD, long-tail on cheaper/remote tiers with higher latency); right-size replicas per shard based on measured QPS/latency; cache hydration/snippets; merge during off-peak; retain query logs sampled/short; compress/archive source docs and old segments; conditional hedged requests only for p99 tail; avoid reindexing the whole corpus for every schema/model change (use aliases/dual-read).
- **Trade-offs:** more replicas and caching lower latency/higher cost; term-partition/hybrid could reduce fan-out CPU but adds hot-term operational risk; aggressive freshness streaming increases CPU/storage; keeping raw full-text/index in memory is fastest and most expensive. Size tiers/replicas against SLOs and measure cost per successful query and per indexed TB. Head-query cache must be invalidated/versioned or it creates stale/costly correctness incidents.
- **Cost guardrails:** per-tenant ingestion/query quotas and budgets; expensive query caps; log/trace sampling; alert on index growth and replica sprawl; periodic archive cleanup and model/feature cost review. Do not trade away tombstones, safety checks, replicas needed for availability, or encryption for cost.

## 14. Scalability & Evolution

### At 10×

- 100k–600k QPS peak and 100B+ docs: more doc-hash shards/replicas, more coordinators, shard compaction/parallel merges, cache partitions; fan-out tail becomes the main problem. Replicate hot query tiers and use hierarchical coordinators or shard groups; consider term-partitioning only for extremely hot terms after measuring skew.
- Split index into tiers (fresh, hot, warm, cold) with different hardware/replica counts; cross-shard filters/ACL checks get expensive, so push filters to shards and precompute tenant/collection shards. Query logs/analytics become big data systems; decouple from serving.
- Freshness stream capacity and merge throughput scale with updates; rare hot tenants/publishers get quotas and separate lanes. Schema/model rollouts become fleet-wide alias migrations requiring rollout automation and validation.

### At 100×

- Global multi-region serving with regional index copies/aliases and local replicas; cross-region query failover and data residency. A single global control plane may split into per-region control with a global metadata reconciliation path. Query serving may use hybrid retrieval (lexical + embedding/vector ANN) as an additional candidate source; keep lexical fallback and evaluate cost/recall.
- Ranker/feature platform becomes a separate low-latency service with cached features and model routing; serving must degrade to BM25/static if it fails. Index building becomes a continuous streaming/batch platform with incremental/merge policies, monotonic versions and automated repair. Costs demand tiering/cold index or on-demand rebuild for long-tail docs, while preserving takedown/deletion guarantees.
- Multi-tenant/product search evolves to separate collections/aliases with ACLs and per-tenant quotas; global web search gets its own tier. New modalities (images/video/structured product facets) add specialized indexes and coordinators while reusing the document/version/takedown contract.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1: query with pagination/filters | Query API + coordinator + index shards | Query parser, document-sharded inverted index, per-shard top-K, cursor token | Slow/failed shard, partial failure | Golden query tests; top-K correctness; cursor stability/TTL; fault-inject a shard |
| FR2: relevance/ranking | Ranker + feature/model registry | BM25/static signals + optional LTR rerank; model cohort pointers; lexical fallback | Model/feature outage, bad ranking rollout | Offline nDCG regression, online A/B, model rollback drill |
| FR3: fresh/updated indexing | Ingest queue + normalizer + fresh/batch builders | Idempotent doc version events, checkpointed segment builds, fresh tier overlay | Queue backlog, build failure, stale version | Ingest-to-search freshness tests by doc class; replay/duplicate events |
| FR4: deletes/takedowns | Blocklist control + tombstones + query/hydration checks | Durable tombstone/blocklist, priority propagation, cache invalidation/versioning | Stale replica/cache, resurrection after region recovery | Delete visibility timer tests across replicas/regions; takedown drill |
| FR5: dedup/spam control | Normalizer + spam/quality pipeline | Canonical URL/content hash/SimHash, quality signals, quarantine/blocklist | Poisoning attack, bad spam model | Duplicate/spam eval set; adversarial publish test; quarantine audit |
| FR6: locale/query rewriting | Analysis pipeline + query parser | Language detection, stemming/synonyms/ngrams, per-locale analyzers | Wrong language, over-expansion/DoS | Locale-specific relevance suite; query complexity/budget tests |
| FR7: safe/policy filters | Blocklist + serving filters + admin | Query-time/blocklist enforcement, escaped snippets, category filters | Policy bypass/cache leak | Policy matrix tests, XSS/URL tests, cross-cache privacy test |
| FR8: publisher ingest APIs | Ingest API + queue + doc store | Idempotency keys/versions, `202` durable accept, bulk job/cursor errors | Retry storms, duplicate versions | Duplicate/stale upsert tests; schema/rate-limit tests |
| FR9: ranking experiments | Model registry + canary/control | Versioned models, cohort routing, fallback pointers | Bad experiment affecting all users | Canary metric guardrails and rollback drill |
| NFR latency/availability | Multi-replica shards/coordinators/cache | Replicas in AZs, deadlines/hedging, cache head queries, circuit breakers | Shard/AZ/region failure, hot term | Peak load/shape test, p99 per-shard, AZ/failover game day |
| NFR durability/DR | Doc store + object segments + checkpoints | Replicated source/ingest log, immutable segments, snapshots, alias rollback | Region loss/segment corruption | Restore/rebuild drill against RTO/RPO; checksum/manifest validation |
| NFR security/privacy | Auth/ACL, blocklist, encryption, log controls | mTLS/scoped tokens/RBAC, tenant/private filters, TLS/at-rest, sampling/redaction | Cache/ACL leak, index poisoning | Access-control matrix/pen-test, privacy log audit, blocklist propagation test |
| NFR observability/cost | Control/query instrumentation + cache/tiering | Per-shard metrics/traces, freshness/delete SLIs, cache hit/cost dashboards | Silent tail latency, budget violation | Dashboard/alert drills; load/cost review; cache invalidation test |

## 16. Interview Follow-Up Questions

1. **How would you make deleted pages disappear within two minutes across sharded indexes and caches?**
   *Discussion:* durable tombstone/blocklist control path, push/priority event, query-time and hydration checks, cache version/invalidations, per-shard delete bitmaps, replica/region propagation, verification timer tests. Explain why waiting for a full reindex fails, and what happens if a shard is unreachable (fail-safe vs partial results).

2. **You have 100 document shards and a p99 latency problem. Is adding replicas the answer?**
   *Discussion:* measure per-shard and coordinator distribution; causes include hot term, long postings, GC/disk, slow shard, fan-out fan-in, snippets. Replicas+hedging help tail/reliability but add cost; caching head queries, block skipping/early termination, query term caps, tiering, load balancing, timeout/cancellation. Explain why hedging must be conditional and how to avoid retry storms.

3. **Design freshness for breaking news. Why not just rebuild the index every minute?**
   *Discussion:* dedicated fresh streaming index/segments over high-priority events, overlay on main index, version/dedup, tombstones, merge into batch, priority capacity isolated from bulk. Cost/visibility trade-off, freshness by class, verification via publish→search timer. Explain why a full rebuild doesn't meet latency/cost and why fresh results need dedup with batch.

4. **A ranking model deployment makes results worse and p99 slower. What happens automatically and what do you check?**
   *Discussion:* canary cohort with guardrail metrics, automatic rollback to prior model pointer, lexical fallback, bounded rerank budget, feature cache; logs/eval for cause; no reindex needed. Separate model quality from index freshness; check feature staleness/cross-shard timeouts.

5. **How do you prevent a malicious publisher from poisoning the index with spam or repeated keywords?**
   *Discussion:* canonicalization/near-duplicate detection, quality/link-spam signals, per-publisher quotas/anomaly detection, moderation/quarantine, blocklist, freshness priority restrictions, audit/appeals; serving-time dedup/labels. Ranking must not let keyword stuffing dominate; safety at query/hydration.

6. **Explain document-partitioned versus term-partitioned indexing. Which would you choose and why?**
   *Discussion:* doc-partition: each shard has full local lexicon, query fans out to all, top-K merge; easy scaling/doc adds but fan-out/tail cost. Term-partition: query only term-owning shards, hot terms/hot shard, dictionary replication/movement; hybrid may be needed at extreme skew. Choice depends on QPS, shard count, term skew, filter selectivity, cost.

7. **A region outage happens after an alias switch and some deletes were only applied in the primary. How do you recover without resurrecting content?**
   *Discussion:* delete/takedown state duplicated/versioned across regions independently of index; RPO target and replay from durable log; restore/rebuild aliases, compare doc versions/tombstones; block serving affected docs until verified; caches invalidated; RTO/RPO drill and audit. Distinguish derived index (rebuildable) from authoritative delete/ACL state (must be durable/replicated).

8. **What is the hardest thing to scale at 100× and how would the architecture change?**
   *Discussion:* fan-out QPS, tail latency, index build/merge CPU, storage cost, ranking/feature latency, freshness/delete propagation, logging cardinality. Evolution: tiered indexes, doc shards + replicas, head-query cache, fresh tier, hot-term hybrid/term partitions, regional serving, separate ranking service, streaming index platform, cold index on demand. Discuss cost/consistency trade-offs.
