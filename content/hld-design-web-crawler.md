# Real-World Design: Distributed Web Crawler (Googlebot)

## 1. Problem Statement, Actors & Scope

Googlebot, Bingbot, and Common Crawl continuously discover, fetch, parse, deduplicate, and archive public web pages so downstream search indexes, AI training pipelines, and research corpora can use fresh, canonical content. The hard parts are not raw download throughput: they are politeness under per-host limits, crawl-once duplicate suppression across billions of URLs, freshness under a finite crawl budget, and fetching untrusted content without letting an attacker pivot into the crawler's network.

In web-scale terms the baseline here is **1 billion pages/month** (about **385 pages/s average**, peak about **800 pages/s**). That is a modest baseline, not "massive" web scale; section 14 shows the 10x and 100x cases.

### Actors and stakeholders
- **Search/index and training consumers:** read immutable page versions and crawl metadata.
- **Webmasters and publishers:** publish robots.txt, sitemaps, and takedown/block requests.
- **Crawl operators:** submit seeds, manage host/URL policy, crawl budgets, and reports.
- **Legal and compliance:** own copyright, privacy, retention, residency, and takedown policy.
- **Security and abuse teams:** investigate SSRF, malware, crawl-spam, and abuse reports.
- **Platform and on-call:** operate capacity, leases, storage, and regional failover.

### Core use cases
1. Submit seeds/sitemaps and discover candidate URLs.
2. Schedule and recrawl pages by priority and freshness class.
3. Fetch politely, parse content and links, and detect changes.
4. Deduplicate URLs and near-duplicate content, then store versioned pages.
5. Pause, block, delist, and report; hand results to downstream consumers.

### In scope
Public HTTP/HTTPS crawling; robots.txt and Crawl-delay enforcement; sitemap ingestion; URL and content deduplication; versioned raw-page storage; internal crawl/admin API; priority recrawl and change detection; optional allowlisted JavaScript rendering; multi-region operation; audit, takedown, and block/delist workflows.

### Out of scope
Crawling authenticated, paywalled, private, or credential-protected content; bypassing DRM or access controls; full browser interaction; search ranking and query serving; AI training pipelines; an external webmaster portal beyond internal/admin APIs.

### Assumptions and constraints
- **Assumption (baseline):** 1 billion pages/month, 30-day month, 100 KB average page, peak factor 2.1, 5 billion queued candidate URLs, 20 outlinks/page, 100-byte average URL.
- **Assumption (retention):** raw page versions are retained 5 years for rebuild/training, subject to legal review; operational logs 90 days; audit subset 1 year. This drives 6 PB logical storage over 5 years before versions, replication, and retention policy.
- **Constraint:** only public HTTP/HTTPS; honor robots.txt and Crawl-delay; send no cookies or credentials; no paywall/DRM bypass; block private/internal targets; support legal takedown and block/delist.
- **Assumption (organizational):** copyright, data-protection, and residency obligations are legal requirements handled by policy and takedown workflows; robots.txt alone is not a compliance guarantee.
- **Target:** multi-region deployment; default host interval 2 s; crawl budget is the binding constraint on freshness.

## 2. Functional Requirements

- **FR1 (Must) — Accept seeds and sitemaps.** An authorized client can submit seeds, domains, or sitemap URLs and receives a job ID; accepted URLs become eligible within p95 1 hour (high-priority immediately), and retries with the same idempotency key do not create duplicate work.
- **FR2 (Must) — Crawl and discover politely.** For eligible URLs the crawler fetches public HTTP/HTTPS content, extracts links and sitemap entries, and makes no fetch decision that violates the host's robots rules or configured crawl delay; allowlisted JS-rendered pages yield extracted text and links.
- **FR3 (Must) — Crawl once per recrawl window.** A normalized canonical URL is fetched at most once inside its cadence window even when submitted by many referrers; at least 99% of first fetches are not repeated in that window, and near-duplicate content is identified and flagged.
- **FR4 (Must) — Keep prioritized pages fresh.** Admitted news/high-value pages are rechecked within hours (p95 1 hour), normal pages within days, and long-tail pages within 30 days; sitemap changes, HTTP validators, and content changes produce a new stored version and downstream event within the class SLO.
- **FR5 (Must) — Fail safely and bound traps.** Transient errors retry with bounded backoff; timeouts, redirect loops, oversized or malformed content, and spider traps terminate with a recorded terminal outcome and bounded CPU, memory, and network use.
- **FR6 (Must) — Let operators control targets.** Authorized operators can pause/resume and block/unblock hosts and delist URLs; changes take effect for new fetches within 5 minutes (target), are idempotent, and are audited. Global or broad blocks require a second approval.
- **FR7 (Must) — Publish versioned results.** Downstream consumers can read immutable page versions and metadata (URL, fetch time, status, content hash, parser version) and replay events; duplicate fetch attempts converge to one version per `(URL, content hash)`.
- **FR8 (Should) — Run within budget and report.** Crawl admission honors global/per-host budgets; operators can obtain coverage, freshness, robots-compliance, and cost reports by page class, host, and date, including pages skipped for budget.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Admin/control API; eligible fetch success | API 99.9% monthly; fetch success >=99.5% after bounded retries | Crawl is asynchronous and not user-facing; a small failed fraction is recorded and retried rather than blocking the fleet. |
| Latency and throughput | Crawl rate; API and fetch timing | 385/s average, 800/s peak; admin write p95 <=300 ms, report p95 <=2 s; fetch p95 <=3 s, p99 <=10 s, 30 s deadline | Peaks and long-tail hosts set concurrency; bounded deadlines prevent slow hosts from occupying workers. |
| Scalability | Throughput per added shard | Scale linearly to 10x baseline (3,858/s average, 8,000/s peak) with partitioned queues; 100x via cells | Avoid a single global queue or metadata hot key; every stateful hot path is partitioned by URL or host. |
| Freshness | Admitted-page coverage within cadence | High-value p95 <=1 h and >=95% within 1 h; normal >=90% within 7 days; long tail >=80% within 30 days | Freshness is the product value; measuring only admitted pages makes a finite budget explicit and auditable. |
| Duplicate suppression | First-fetch duplicate ratio; false-positive handling | <=2% duplicate first fetches per cadence window; every Bloom "maybe" is verified against the authoritative store, so 0 unseen URLs are skipped by a Bloom false positive | Crawl-once is idempotent duplicate suppression, not a consistency model; false positives must add work, never lose URLs. |
| Robots compliance | Audited violation rate; per-host pacing | 0 confirmed robots violations per million audited fetches; >=99.9% of requests inside the host rate limit | Politeness protects publishers and limits legal/DoS risk; robots decisions are logged for audit. |
| Security and privacy | SSRF, credential, TLS, deletion controls | 0 confirmed SSRF escapes; 100% of fetches via egress policy with post-DNS IP checks and redirect revalidation; no cookies/auth headers; TLS validation on every hop; takedown/deletion p95 <=24 h | Untrusted pages and URLs are the attack surface; deletion is a legal workflow, not just a cache purge. |
| Durability | Immutable page versions | 11 nines design target for page objects using replicated/erasure-coded storage; metadata RF3 with checksums; no acknowledged version lost in annual restore test | Pages are the rebuild source of truth; losing them forces expensive recrawls. |
| Disaster recovery | RTO and RPO across regions | Control/metadata RTO <=4 h, RPO <=15 min; raw-page RPO <=1 h; quarterly restore drill | Regional loss must not require recrawling the web; the frontier and seen set can be rebuilt from durable metadata. |
| Observability | Trace coverage and detection | 100% of fetch attempts carry a crawl ID and terminal outcome; 1-minute metrics; MTTD <=5 min; audit logs 1 year | Politeness, safety, and cost regressions must be visible before a crawler-wide incident. |
| Cost | Unit cost and storage growth | <= USD 25 per million pages for fetch/parse/egress, excluding archival storage; weekly cost and storage-growth review | Egress and compute grow linearly with pages; unbounded retention and JS rendering are the main variance. |
| Consistency/freshness trade-off | Reporting and dedupe freshness | Seen-set writes linearizable per URL key; reports eventual within 5 minutes; content/metadata hours-to-days by class | A split-brain seen set duplicates work; reports can lag without harming fetch correctness. |

## 4. Capacity Estimation

This is a machine workload, so DAU/MAU and actions/user do not apply; the comparable rate is pages fetched per month.

### Baseline arithmetic
- **Assumption:** 1 billion pages/month, 30 days, 100 KB average page.
- **Derived average rate:** $1{,}000{,}000{,}000 / (30 \times 86{,}400) \approx 385.8 \text{ pages/s}$.
- **Target peak:** peak factor 2.1 gives roughly $800 \text{ pages/s}$; this is the baseline to design for, not a "massive" web-scale claim.
- **Derived bandwidth:** $385.8 \times 100 \text{ KB} \approx 38.6 \text{ MB/s}$ average and $800 \times 100 \text{ KB} \approx 80 \text{ MB/s}$ at peak.
- **Derived storage:** $1\text{B} \times 100 \text{ KB} = 100 \text{ TB/month}$, about 3.3 TB/day; $1.2 \text{ PB/year}$; $6 \text{ PB}$ over 5 years before versions, replication, and retention policy.
- **Read:write:** assume 3 downstream reads per stored version (index build/rebuild); reads use replicas and object storage, not the crawler write path.
- **Derived discovery rate:** 20 outlinks/page gives $20\text{B}$ URLs/month before dedupe, or $20\text{e9}/(30 \times 86{,}400) \approx 7{,}716 \text{ URL checks/s}$ average and about 16,000/s peak. This is a partition-count and write-rate input for the dedupe and frontier tiers.

### URL frontier, seen set, and host pacing
- **Assumption/derived:** 5 billion queued URLs at 100 bytes is 500 GB of URL data; with queue metadata and indexes at about 1 KB per entry, the durable frontier is roughly 5 TB.
- **Derived seen filter:** 5 billion keys at 10 bits/key is $5\text{e9} \times 10 / 8 = 6.25 \text{ GB}$ of raw filter memory. This is a **single-node** estimate for one unpartitioned filter, not cluster memory; 3x replication plus 50% headroom is about 28 GB for 5 billion keys, and 60 billion URLs seen over 5 years need $75 \text{ GB}$ raw, about 340 GB with the same multiplier. Partition by URL hash so each shard is small.
- **Target host slots:** a 2 s minimum interval means 0.5 requests/s per host; sustaining 800/s at that cap needs at least 1,600 concurrently paced hosts, and more because most hosts run below cap.
- **Assumption/derived DNS:** at 95% cache hit, 800/s peak produces about 40 origin lookups/s; lookups cost 20-100 ms and a 1-million-entry cache at about 200 bytes is 200 MB.
- **Derived physical storage:** at 5 years, 1.5 average stored versions and RF3 gives $6 \text{ PB} \times 1.5 \times 3 = 27 \text{ PB}$ physical without erasure-coding savings; tiering and deduplicated content reduce cost but not logical correctness.

### Growth
| Scale | Average rate | Peak rate | Storage/month | 5-year logical storage | Host slots at 0.5/s |
|---|---|---|---|---|---|
| 1x (baseline) | 385/s | 800/s | 100 TB | 6 PB | 1,600 |
| 10x (derived) | 3,858/s | 8,000/s | 1 PB | 60 PB | 16,000 |
| 100x (derived) | 38,580/s | 80,000/s | 10 PB | 600 PB | 160,000 |

**Architectural implications:** 800/s is achievable with partitioned workers, but per-host pacing forces host ownership and global scheduling. The 16,000/s discovery checks at peak make URL dedupe a sharded write service, not a local set. 27 PB of 5-year physical storage makes lifecycle and content deduplication first-order design choices, and 10x/100x growth makes automatic shard/cell scaling and hot-domain isolation necessary.

## 5. API Design

Internal crawl/admin API under `/v1`. Services authenticate with mutual TLS plus short-lived OAuth2/OIDC tokens; operators use scoped bearer tokens (`crawl:write`, `crawl:admin`, `crawl:read`). Projects/tenants are isolated by token scope, and every admin action is audited.

| Method | Path | Auth scope | Purpose |
|---|---|---|---|
| POST | `/v1/seeds` | `crawl:write` | Submit seed URLs or sitemaps; asynchronous job. |
| GET | `/v1/seed-jobs/{job_id}` | `crawl:read` | Check acceptance, duplicate count, and progress. |
| POST | `/v1/hosts/{host}/pause` | `crawl:admin` | Pause scheduling for a host until a timestamp. |
| POST | `/v1/hosts/{host}/resume` | `crawl:admin` | Clear a pause. |
| POST | `/v1/hosts/{host}/block` | `crawl:admin` | Block a host and optionally revoke credentials/recrawl. |
| POST | `/v1/hosts/{host}/unblock` | `crawl:admin` | Remove a block; requires approval for global scope. |
| POST | `/v1/delist` | `crawl:admin` | Delist URLs/domains for legal or privacy reasons. |
| GET | `/v1/hosts/{host}/status` | `crawl:read` | Robots state, pause/block state, last fetch, and queue depth. |
| GET | `/v1/reports` | `crawl:read` | Cursor-paginated coverage, freshness, compliance, or cost report. |

Write endpoints are asynchronous and return `202 Accepted` except policy writes that must expose a policy version; all POSTs require `Idempotency-Key`. A repeated key with the same body returns the original result for 24 hours; the same key with a different body returns `409`. Reads use signed opaque cursors with `limit` 1-500 (default 100), stable time/id ordering, and `next_cursor: null` at the end; offsets are not supported.

```http
POST /v1/seeds HTTP/1.1
Authorization: Bearer <token>
Idempotency-Key: 8f2c-seed-001
Content-Type: application/json

{"urls":["https://example.com/"],"sitemaps":["https://example.com/sitemap.xml"],"priority":"high","max_depth":10}
```

```json
{"job_id":"seed_01J9Z4","state":"accepted","urls_accepted":1,"duplicates":0,"estimated_start":"2026-12-23T03:00:00Z"}
```

```http
POST /v1/hosts/news.example.com/pause
Idempotency-Key: pause-77
{"reason":"legal hold","until":"2027-01-01T00:00:00Z"}

HTTP/1.1 202 Accepted
{"policy_version":"pv_1042","effective_by":"2026-12-23T02:35:00Z"}
```

```json
{"error":{"code":"IDEMPOTENCY_CONFLICT","message":"key reused with a different payload","request_id":"req_9f3d","retryable":false}}
```

Status/error mapping: `400` malformed body, `401` missing/invalid identity, `403` scope or tenant violation, `404` unknown host/job, `409` idempotency conflict or conflicting policy, `422` invalid URL/scheme/userinfo/blocked target, `429` rate limit with `Retry-After`, `503` dependency unavailable with `retryable:true`. Seed submission rejects non-HTTP(S) and userinfo URLs, but IP/SSRF validation happens at resolution time. Limits default to 100 seed writes/s and 1,000 reads/s per caller. Versioning is path-based (`/v1`), responses add fields only, and deprecation uses `Sunset` headers with at least a 6-month notice.

## 6. Data Model

```text
seen_urls        PK (url_shard, url_hash)          -- authoritative crawl-once record
host_queue       PK (host_hash, priority, ready_at, url_hash)
host_state       PK (host_hash)                   -- robots, pacing, breaker, lease
content_fp       PK (content_id)                  -- exact hash + simhash bands
page_version     PK (url_hash, version)           -- immutable metadata + object URI
crawl_log        PK ((day, shard), url_hash, attempt_id)
```

| Entity | Partition key and indexes | Consistency | Retention and lifecycle |
|---|---|---|---|
| **Frontier entry** (`host_queue`) | Partition `(host_hash, priority_class, ready_at, url_hash)`; secondary by `url_hash` for lookup | At-least-once, idempotent enqueue keyed by `url_hash`; per-host ordering is enforced by the owning scheduler | Terminal entries expire after 30 days; queue depth and priority are durable |
| **Host state/lease** (`host_state`) | Partition `host_hash`; ownership map `shard -> scheduler`; index by `lease_epoch` | Linearizable lease via quorum coordination; fencing epoch on writes | State refreshed while active; host inactivity TTL 30 days |
| **Seen URL** (`seen_urls`) | Partition `url_hash`; Bloom filter per shard; fields include canonicalization version, first/last crawl, class, state | Linearizable per URL via compare-and-set; authoritative for enqueue decisions | 5 years (assumption) to suppress long-lived duplicates; legal tombstones override |
| **Content fingerprint** (`content_fp`) | PK `content_id`; indexes on exact hash and SimHash bands; links `canonical_url` and duplicate-of record | Eventual candidate lookup, exact verification before declaring duplicate | 5 years with page versions; near-duplicate links are recomputable |
| **Page metadata/store** (`page_version`) | Partition `url_hash`; index by `content_hash`, `canonical_url`; object URI content-addressed | Immutable version records; read-after-write for committed versions | Current plus retained changed versions for 5 years (assumption); cold-tier older versions |
| **Crawl log** (`crawl_log`) | Time/day partition and shard, clustered by fetch time; sampled indexes for host/status | Append-only and eventually consistent | 90 days operational, a sampled audit subset 1 year |
| **Policies and audit** (`host_policy`, `admin_audit`) | PK `host_hash` or `policy_version`; index by actor and time | Linearizable policy state; append-only audit | Active policy plus 1-year audit; block/delist tombstones retained for legal reference |

**Sharding and replication.** URL space uses fixed logical shards by URL hash, mapped to physical nodes; the authoritative seen set, Bloom accelerator, and page metadata for a URL share a shard. Scheduler ownership is separate: host hash maps a canonical host to a scheduler shard holding its per-host queues and pacing state. Replication is RF3 across availability zones with quorum writes for seen/lease state; page objects use replicated or erasure-coded storage; logs use RF3 with sampling. Use a fixed large logical shard space and move ownership through the scheduler map rather than rehashing in place.

**Retention and deletion.** Block/delist writes a tombstone in policy state and excludes future fetches, soft-deletes metadata, removes object versions through a lifecycle job, and propagates deletions to downstream consumers. Audit evidence may be retained under legal hold; hard-delete work is idempotent and retried until verified. Host queue and repeated request data expire on their TTLs rather than remaining forever.

**Schema evolution.** All fields are additive and versioned; parsers and URL normalizers carry versions, with page metadata recording both. New indexes (for example a new SimHash band layout) are built in shadow and switched with dual-reads. Re-keying on a canonicalization change uses dual-hash generation, backfills from raw pages, and retires the old key only after a replay check. Backfills are idempotent jobs keyed by `(url_hash, version)`.

## 7. High-Level Architecture

```mermaid
flowchart TB
    Op["Operator / internal client"] -->|"HTTPS (sync)"| API["Admin and crawl API"]
    API -->|"sync policy write"| Policy["Policy, approval, audit"]
    API -->|"async job"| Seeds["Seed and sitemap intake"]
    Policy -->|"async propagation"| Sched
    Seeds -->|"sync dedupe check"| Seen["Seen-URL shards (Bloom + KV)"]
    Seeds -->|"idempotent enqueue"| Sched["Host-shard scheduler (leases)"]
    Sched -->|"async task"| Bus["Durable task bus"]
    Bus -->|"pull (async)"| Fetch["Sandboxed fetch workers"]
    Fetch -->|"sync cache lookup"| DNS["DNS cache"]
    Fetch -->|"sync robots decision"| Robots["Robots policy cache"]
    Fetch -->|"through proxy"| Egress["Egress proxy (post-DNS IP policy)"]
    Egress -->|"HTTP/HTTPS"| Web["Public web hosts"]
    Fetch -->|"sync commit"| Store["Page store and version metadata"]
    Fetch -->|"async event"| ParseBus["Parse event bus"]
    ParseBus -->|"pull (async)"| Parse["Parser and render sandbox"]
    Parse -->|"sync near-dup check"| Cfp["Content dedupe (SimHash)"]
    Parse -->|"link extraction"| Seen
    Parse -->|"async event"| Downstream["Index and training consumers"]
    Store --> Downstream
    Sched --- Coord["Lease/coordination service"]
    Fetch -.->|"metrics, logs, traces"| Obs["Observability and audit"]
    Parse -.->|"metrics, logs, traces"| Obs
```

**Component responsibilities.** The admin API authenticates, validates, and versions policy; seed intake accepts work and deduplicates it; the scheduler owns host queues, pacing, leases, and priority admission; fetch workers perform bounded HTTP under an egress proxy; the robots service resolves policy and crawl-delay; the parser sandbox extracts links, metadata, and fingerprints; the page store holds immutable versions; the event bus decouples fetch, parse, and consumers; coordination provides leases and fencing; observability records decisions and cost.

**Happy path (sync vs async).** (1) An operator submits a seed over HTTPS (sync) and receives a job ID. (2) Seed intake asks the URL-hash seen shard for a dedupe decision (sync) and enqueues idempotently into the host-shard frontier (async durable write). (3) The owning scheduler selects an eligible URL by priority and pacing, then leases a fetch task (async). (4) A worker receives the task, resolves DNS through cache, checks robots, resolves and validates all IPs, and fetches via the egress proxy with limits. (5) The worker commits the raw page and metadata (sync durable commit) and publishes a parse event (async). (6) The parser sandbox extracts links, classifies change, runs exact and SimHash dedupe (sync), records a fingerprint, and publishes new URLs (async). (7) New URLs are normalized and enqueued; freshness state schedules the next check. (8) Consumers read versions from storage and events with cursor replay (async).

**Slow/failure path.** A host with repeated 5xx/timeouts trips a per-host circuit breaker and backs off while other hosts continue. A 304 from conditional GET updates freshness metadata without a new version. Redirects are followed only up to a limit and each hop is revalidated. Robots cache misses fetch robots before allowing the page; if robots is unavailable, the host is conservatively paused. A parser crash quarantines the page message and sends it to the dead-letter path after bounded retries; it never blocks other URLs.

**Storage and caching choices.** Immutable object storage holds page versions because 6 PB over 5 years needs lifecycle tiering and cheap reads. Partitioned key-value storage holds seen URLs, host state, and page metadata because dedupe needs low-latency compare-and-set at high write rates. The durable event/task bus provides at-least-once delivery, replay, and dead-letter handling; see [Messaging & Async](hld-messaging.md). DNS and robots caches cut lookup latency and repeat policy checks; Bloom filters accelerate membership tests; see [Caching](hld-caching.md). Leaders and leases follow [Distributed Systems](hld-distributed-systems.md), and quorum trade-offs follow [CAP & Consistency](hld-cap-consistency.md).

## 8. Component Deep Dives

### 8.1 Distributed frontier and host ownership
The frontier has two tiers: priority front queues route URLs by change frequency, PageRank/inlinks, sitemap signals, class, and operator priority; host back queues enforce politeness and preserve per-host ordering. A single global priority queue would give perfect ordering but cannot scale or enforce per-host pacing, and per-host actors for billions of hosts are infeasible. We use fixed logical scheduler shards: `scheduler_shard = hash(canonical_host) mod K`, with per-host queues keyed by `(host_hash, priority_class, ready_at, url_hash)`. Each shard has one active leader elected through a lease in the coordination service; the leader has an epoch and workers receive that epoch with every task. A standby takes over after lease expiry, and opposing writes with an old epoch are rejected (fencing), preventing two schedulers from pacing the same host at once.

Within a shard, weighted fair selection drains priority tiers, with aging to avoid starvation. A host queue owns a token bucket, `next_allowed_at`, maximum concurrency, and a circuit breaker. The host is the politeness unit (canonical scheme/host/port for robots; eTLD+1 where the site operator defines a shared policy). Workers do not own queues; they lease tasks from the scheduler. A scheduler can checkpoint queue position by storing durable entries and `next_allowed_at`; event consumers commit offsets only after durable commits, and the reconciliation job replays missing work from durable state.

Backpressure comes from bounded worker concurrency, per-host in-flight caps, queue-age thresholds, and admission control that pauses lower-priority classes before the fetch fleet or parse bus saturates. Hot domains are isolated by splitting a mega-host into path-prefix subqueues that share one rate budget, and by moving the host's scheduler shard to a dedicated node; a host can never exceed its own rate, but many hosts on one shard must not create a hot key. Rebalancing changes ownership only after draining in-flight leases, and old epochs remain invalid. Duplicate work is bounded by one active lease per `(url_hash, cadence window)`: redelivery after a crash is allowed (at-least-once), but page writes are idempotent and consumers dedupe by content hash.

### 8.2 URL and content deduplication
**Canonicalization.** Lowercase scheme/host, convert IDN to punycode, remove default ports and dot segments, normalize empty path to `/`, strip fragments, and remove known tracking parameters. Do not sort arbitrary query parameters, strip arbitrary paths, or iron out https/http differences: over-normalization conflates distinct pages and silently loses content. Keep the original URL alongside the canonical URL, and version the normalizer so changes trigger a dual-key backfill.

**Partitioned seen set.** The URL hash maps the canonical URL to one URL shard, so concurrent referrers cannot race across shards. Each shard has a Bloom filter plus the authoritative key-value seen record. A Bloom "no" is trusted only within the filter generation; a "maybe" is verified against the authoritative key before enqueue. A false positive therefore adds a lookup, not a skipped URL; a false negative is prevented by building filters from a complete snapshot plus deltas and using dual generations during rebuild. Fixing a false positive by trusting the Bloom alone would be cheaper but would drop unseen URLs, so the check is mandatory. A quorum failure on the seen write fails closed for new-URL enqueue and retries rather than risking a broad duplicate wave. The requirement is **crawl-once per cadence** — idempotent duplicate suppression — not a global consistency model. Exactly-once fetching is impossible across crashes; we provide at-least-once fetch with idempotent version writes, targeting a duplicate ratio of at most 2%.

**Near-duplicate content.** Exact SHA-256 catches byte-identical mirrors but misses dynamic ads, timestamps, and comments. SimHash tokenizes extracted text into a 64-bit fingerprint where similar pages differ by at most a few bits; candidate lookup uses a banded index and confirms Hamming distance `<= 3` before marking a duplicate. The false-positive cost is a wrongly suppressed page, so near-duplicate decisions also check URL value and can be overridden for high-value content. SimHash is approximate and loses some semantic-equivalent duplicates; it is chosen over expensive full-document comparison for scale.

### 8.3 Freshness, recrawl, and crawl budget
Recrawl cadence is set by page class, not by a single global interval:

| Class | Typical pages | Target cadence | Main signals |
|---|---|---|---|
| News/high-value (admitted) | News, homepages, high inlink pages | 15 min-1 h; p95 <=1 h | Sitemap `lastmod`, observed change rate, inlinks, operator priority |
| Normal | Active sites and product pages | 1-7 days | Last change, ETag/Last-Modified, sitemap, host health |
| Long tail | Low-value or rarely changing pages | 7-30 days | Link discovery, sampling, operator priority |

Freshness is measured over **admitted** pages because a fixed crawl budget cannot refresh unbounded pages at low latency. At 15-minute cadence, 100,000 high-value pages consume about $100{,}000 \times 96 \times 30 = 288\text{M}$ checks/month, nearly a third of the baseline budget before normal and long-tail work; at hourly cadence the same set consumes about 72M. The scheduler admits pages into a cadence only while class and host budgets allow, and reports budget skips so the trade-off is visible. Raising admission or shortening cadence directly consumes more of the same 385/s budget.

Change detection uses conditional GETs (`If-None-Match`, `If-Modified-Since`), sitemap `lastmod` as a discovery signal, and content hashing as the authoritative change test. A 304 updates freshness metadata without creating a version. ETag/Last-Modified are untrusted hints because sites omit or lie about them; if missing or rejected, the crawler fetches and compares hashes. Observed change frequency is an exponentially weighted signal that tightens or loosens intervals, with priority aging and a per-host cap so high-value domains cannot exhaust the fleet. Five-year retention and 304 handling both matter: storing only changed versions and avoiding re-downloading unchanged content reduce storage and egress; the trade-off is more requests when validators are unreliable.

### 8.4 Safe fetching, DNS, and spider traps
**DNS cache.** Resolution takes 20-100 ms, so workers use a bounded local caching resolver with TTL capped to a few minutes and a negative cache; at 800/s peak, a 95% hit ratio removes most lookups. The cache is a performance layer only: every fetch re-resolves and validates its IP set, so cached addresses cannot bypass SSRF checks.

**SSRF and malicious content.** Workers have no direct internet access; all requests go through an egress proxy that is the enforcement point. Resolve all A/AAAA records, then deny private, loopback, link-local (including cloud metadata addresses), CGNAT, multicast, unspecified, broadcast, unique-local, and IPv4-mapped IPv6 ranges. Pin the validated IP for the connection, send the original Host/SNI, and never re-resolve inside a connection. Re-resolve and revalidate on every redirect, allow at most 5 redirects, and reject non-HTTP(S) schemes, userinfo, and unexpected ports. Enforce response limits: content-type allowlist, 10 MB decoded maximum, bounded decompression ratio, 30 s total/5 s connect deadlines, and bounded headers. Validate TLS certificates and hostnames on every hop; no cookies, Authorization headers, client certificates, or proxy credentials are sent to target sites. Parsers run in isolated sandboxes with no network, memory/CPU/time limits, and no JavaScript execution; an opt-in render tier uses a separate sandboxed browser behind the same proxy, and untrusted content is scanned/quarantined before downstream use.

**Spider traps.** Limit URL depth (default 10), URL length (default 2,048 bytes), query-parameter cardinality, and per-host page budget; detect repeated path templates and calendar-style URL generation with a host anomaly signal. A trap trips a host circuit breaker: cool down, shrink budget, and quarantine until an operator or policy refresh clears it. A circuit breaker also opens for repeated 5xx/timeouts with a half-open probe, and 429/Retry-After responses pause the host. These limits deliberately drop some legitimate deep pages to guarantee bounded crawl behavior; operators can raise them per host.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Frontier coordination | Host-hash scheduler shards with leases and fencing; per-host queues | Single global priority queue | Global priority is simpler but one bottleneck cannot own per-host pacing or scale; leases cost coordination but prevent split-brain politeness. |
| URL dedupe | URL-hash shards; Bloom + authoritative KV; verify positives | Exact KV only; Bloom only | Exact KV gives correctness but more reads; Bloom-only risks dropping unseen URLs on false positives. The hybrid bounds cost and loss. |
| URL identity | Versioned canonicalization plus original URL | Raw-URL exact matching; aggressive normalization | Raw matching misses duplicates; aggressive stripping can merge distinct pages. Versioning costs rebuilds but preserves data. |
| Content dedupe | Exact hash plus banded SimHash, Hamming <=3 | Exact hash only; full-text comparison | SimHash catches near-duplicates at scale; it is approximate and occasionally suppresses a distinct page unless high-value overrides are retained. |
| Freshness strategy | Class-based cadence under explicit admission and host budget | Uniform polling of all known URLs | Uniform polling wastes budget on the long tail; tiering needs a scheduler that can report budget skips and defend its admission policy. |
| Fetch safety | Egress proxy + post-DNS IP checks + redirect revalidation + sandboxed parsers | In-process fetchers with a URL blocklist only | A blocklist is bypassed by DNS rebinding, redirects, and alternate encodings; the proxy adds latency and operational cost but contains untrusted content. |
| Page storage | Immutable page versions in object storage + sharded metadata | Relational database as the document store | Object storage scales to petabytes and supports lifecycle; metadata costs consistency and separate repair, which is acceptable for crawl-derived data. |

## 9. Distributed Systems Considerations

**At-least-once fetch and idempotent effects.** Fetch and parse tasks are retried after worker crashes or lease expiry. A task carries `url_hash`, `fetch_id`, and lease epoch; page versions are written under a deterministic key, and downstream consumers dedupe by content hash. The system therefore has at-least-once delivery and effectively-once visible versions, never exactly-once fetching. Durable source of truth for repair is the immutable page store plus version metadata, authoritative seen URLs, and durable frontier entries.

**Leases and fencing.** Scheduler host ownership uses a quorum lease plus fencing epochs; a stale leader's queue/pacing writes fail rather than run a second host scheduler. This prevents one host from receiving duplicate concurrent requests from two owners and avoids measuring politeness from two clocks. Consumers and workers renew before expiry; on lease loss they finish or abandon in-flight work and expect redelivery.

**Partitioning and CAP/PACELC.** The seen set and host leases are CP per key: on a partition, affected URL or host shards fail closed for new enqueues/ownership while other shards continue. Reports, freshness metadata, and search/parse events are AP/eventually consistent and may lag. Fetching overall continues across unrelated shards; pausing an affected host is preferable to duplicate requests or a split-brain crawl rate. This is a per-entity choice, not a global consistency model.

**Replication and checkpoints.** Page metadata and dedupe records use RF3 quorum replication across zones; queue events use at-least-once replicated logs. Queue and event consumers checkpoint offsets only after durable page commits, so replay after failover produces duplicate attempts but no lost committed versions. Reconciliation compares seen state, queue state, page versions, and upstream discovery and re-enqueues missing work idempotently.

**Backpressure, retries, and circuit breakers.** Admission limits queue depth and in-flight requests; when the parse bus or page store is saturated, the scheduler pauses lower-priority classes and the API returns `429`/`503` instead of growing unbounded memory. Fetch retries use bounded exponential backoff with jitter, respect `Retry-After`, and stop after a small attempt count. Per-host and per-shard circuit breakers prevent a bad host or noisy shard from consuming the fleet.

**Politeness timing and clock skew.** Each host's token bucket is owned by one scheduler shard and advanced with a monotonic clock; a wall-clock timestamp alone is unsafe across hosts. NTP bounds skew, but lease epochs and monotonic pacing are authoritative. A host is not queued until `next_allowed_at` and the in-flight cap allow it; crawl-delay is the maximum of robots policy, configured minimum interval, and observed 429 guidance.

**Idempotency and duplicate work.** Dedupe CAS ensures a URL is enqueued once per cadence window; queue consumers are idempotent. A crash after enqueue can redeliver a fetch, which is acceptable and measured. Admin writes use idempotency keys; deletion, blocking, and re-enable operations are idempotent state transitions.

## 10. Failure Scenarios & Recovery

Durable sources of truth are the immutable page store and version metadata, authoritative seen URLs, durable frontier entries, and policy/audit state. Recovery always compares these stores and re-enqueues only missing work; every repair is idempotent and safe to repeat.

| Scenario | Detection | User-visible impact | Degraded behavior | Recovery and reconciliation | Consistency caveat |
|---|---|---|---|---|---|
| API/gateway instance failure | Health checks, 5xx rate | Brief admin API errors | Load balancer retries other instances; reads may fail over | Resubmit idempotent writes; instances stateless | No data loss; a retried write returns the original result |
| Scheduler shard/leader failure | Lease expiry, missed heartbeats, queue age | Affected hosts crawl late | Standby acquires an epoch; lower-priority work pauses | Reconcile host queues; old epoch rejected | At-least-once; a redelivered URL may be refetched |
| Fetch or parse worker crash | Task lease timeout, DLQ depth | Small crawl delay for one URL | Task redelivered to another worker; poison messages quarantined | Retry with idempotent page write; alert on repeated poison URL | Duplicate attempt, one visible version |
| Seen/metadata store failover or quorum loss | Write errors, replication lag, probe failures | New URL discovery stalls; reports stale | Fail closed for enqueues on affected shards; in-flight work commits only after quorum | Promote replica, check checksums, replay from frontier/page stores | No split-brain enqueue; some URLs remain queued after recovery |
| Cache failure (DNS, robots, Bloom) | Cache miss/error metrics | Higher latency; host may pause | DNS falls back to validated live resolution; Bloom falls back to authoritative KV; robots miss blocks host until policy is fetched | Rebuild Bloom; refill robots; keep fail-closed robot default | No safety bypass; dedupe may slow but false positives still verified |
| Task bus/broker unavailable or partitioned | Publish failures, partition lag, consumer lag | Freshness and parsing delayed | Producers keep work in durable outbox/frontier; consumers pause | Drain from newest offsets, replay events, reconcile unparsed pages | At-least-once; duplicate deliveries expected |
| Network partition of scheduler to coordination | Lease renewal failures | Only affected host shards pause | No dual owner; other shards operate | Renew or transfer leases; drain before takeover | CP for pacing; no duplicate scheduler for the same host |
| Availability-zone failure | Zone health, replica quorum | Capacity reduced; brief retries | Quorum survives in remaining zones; workers in failed zone lost | Replace replicas and workers; retry leased tasks | In-flight attempts may duplicate; committed data survives |
| Regional outage | Region health, replication lag | One region's fetch/admin unavailable | Traffic served from surviving region; regional admin writes fail over | Promote replica, rehydrate frontier/workers, restore RPO/RTO; rebalance | RPO <=15 min for metadata; some recent metadata may replay |
| Data corruption or bad deploy | Checksum mismatch, error spikes, canary regression | Incorrect dedupe, parsing, or robots decisions | Roll back worker/parser version; quarantine affected shards; stop suspect class | Reprocess raw pages through a fixed parser; rebuild fingerprints/indexes; backfill | Versioned reprocessing can create duplicate events; consumers dedupe |

Spider traps are handled at the host layer (section 8.4): they trip circuit breakers rather than a global outage. Error budgets are explicit: a 0.5% fetch-failure budget is about 3.6 hours of eligible-fetch time per 30-day month, and actions consume or renegotiate it.

## 11. Security & Compliance

**Identity and access.** Internal services use mutual TLS and short-lived tokens; operators use OIDC/OAuth2 with scoped roles. Seed submission, host pause/block, delist, and unblock enforce project and role authorization; broad blockers require two-person approval and an audit reason. Secrets and signing keys live in a managed secret store with rotation and least privilege.

**Fetch isolation and data protection.** Every fetch passes the post-DNS SSRF controls in section 8.4; the egress proxy is a separate trust boundary, workers cannot reach private networks directly, redirects are revalidated, and parsers/renderers are sandboxed with no target credentials. TLS is validated end to end. Data is encrypted in transit and at rest, with separate keys for page objects, metadata, and audit. Raw URLs and HTML may contain personal data, so access is role-limited, logs mask or hash URLs, and metrics avoid URL/host labels.

**Abuse and moderation.** Honor robots.txt and Crawl-delay, identify the crawler with a clear User-Agent, expose a contact, and do not bypass authentication, paywalls, or DRM. Maintain spam/trap/malware blocklists, quarantine malicious or oversized payloads, and support publisher abuse reports and block/delist. Operators can stop an abusive or accidental crawl in minutes; per-host circuit breakers prevent a crawler bug from becoming a denial-of-service.

**Privacy and takedown.** Deletion requests and legal takedowns address the URL, content hash, and affected versions; a request removes raw objects, metadata, derived indexes, and downstream references, and records a tombstone that prevents re-crawl where required. The target is p95 <=24 h for active systems and <=7 days for downstream propagation; backups expire on their retention schedule, and legal holds can override deletion. Derived training datasets must carry the same provenance so deletions can propagate. These are **organizational and legal assumptions**, not claims that crawling itself satisfies copyright or privacy law.

**Compliance assumptions and audit.** Copyright, data-protection, data-residency, and training-use rules are owned by Legal/Compliance. The engineering system provides evidence: robots decisions, fetch/takedown logs, policy changes, access audit, and retention reports. Do not ingest credentials, private content, or authenticated pages without an explicit policy exception and legal review. Data residency may require region-local storage and processing; cross-region replication must respect those rules.

## 12. Observability & Operations

**SLIs and SLOs.** Track eligible fetch success (>=99.5% after retries), freshness coverage by class (section 3), audited robots violations (target 0 per million), duplicate first-fetch ratio (<=2%), queue age and admission skips, scheduler lease loss, API availability/latency, and cost per million pages. Alert on multi-window error-budget burn, not single blips.

**Metrics and cardinality.** Emit fetch attempts/success/status classes, latency histograms, bytes, per-host queue age, lease churn, robots cache hit ratio, Bloom false-positive and KV-fallback rates, SSRF blocks, parser timeouts/quarantine, DLQ depth, storage ingest, and cost by class/region. Never attach raw URL, query string, IP, or user data to metrics; aggregate by bounded dimensions and sample where host cardinality is high.

**Logs and traces.** Every fetch, parse, dedupe, and admin operation carries `crawl_id`, `request_id`, `url_hash` (not raw sensitive URL), `shard_id`, and `lease_epoch`; spans cover DNS, robots, egress, TLS, parse, and store commits. Keep fetch-decision logs for robots/SSRF evidence. Restrict retention and access; audit logs go to a separate append-only store with 1-year retention.

**Dashboards, alerts, and runbooks.** Dashboards cover coverage/freshness by class, per-host politeness and errors, safety blocks, pipeline/DLQ health, queue age, storage growth, and unit cost. Example alerts: high-priority queue age >1 h, fetch success <98% for 15 minutes, any confirmed robots violation, SSRF-block spike, DLQ depth rising, cost per million pages >USD 30 for 24 h, or scheduler lease churn above threshold. Runbooks cover host flooding, trap/circuit-breaker, robots failure, queue backlog, Bloom/dedupe rebuild, region failover, takedown, and bad parser deploy.

**Deploy and capacity.** Canary worker/parser versions by host or percentage; shadow-run a new parser and compare link/change detection before switching; use feature flags for priority weights, host caps, render admission, and retention. Drain leases before replacing scheduler nodes. Maintain 30-50% headroom and run load tests at 800/s peak and 10x synthetic rates; roll back by versioned image and queue replay.

## 13. Cost Optimization

**Cost model (assumptions).** Egress USD 0.05/GB, standard object storage USD 0.02/GB-month, cold archive USD 0.004/GB-month, compute USD 0.03/vCPU-hour, and 0.5 vCPU-hour per 1,000 pages. At 1 billion pages/month and 100 KB/page:

- Egress: $100 \text{ TB} = 102{,}400 \text{ GB}$; $102{,}400 \times 0.05 = \text{USD } 5{,}120/\text{month}$, or about USD 5.12 per million pages.
- Compute: $(1{,}000{,}000{,}000/1{,}000) \times 0.5 = 500{,}000$ vCPU-hours; $500{,}000 \times 0.03 = \text{USD } 15{,}000/\text{month}$, or about USD 15 per million pages.
- Storage: first-month logical ingest is $100{,}000 \times 0.02 = \text{USD } 2{,}000/\text{month}$; at steady-state 5 years, 6 PB logical is $\text{USD } 120{,}000/\text{month}$ for one copy, and about USD 540,000/month with 1.5 versions and RF3 at standard rates.
- Fetch, parse, and egress therefore run near USD 20 per million pages; the recurring storage line grows with retention and is the main long-term lever.

**Optimizations and trade-offs.** Content-addressed storage and compression remove mirrors and repeated bytes; current versions stay in standard storage for about 30 days, with older versions in cold/archive tiers. Conditional GETs, sitemap hints, and failed-fetch suppression avoid repeat egress; DNS, robots, and connection reuse cut duplicate work. JavaScript rendering is limited to allowlisted high-value pages because a browser costs orders of magnitude more CPU than HTML parsing. Logs are sampled and kept out of high-cardinality metrics. Reserved capacity covers baseline fetch compute; spot/batch capacity is acceptable for recrawls and rebuilds if deadlines are relaxed. Shorter retention and aggressive sampling cut cost but reduce rebuild/training value and audit capability; the decision is a legal/product budget choice recorded with the retention policy.

## 14. Scalability & Evolution

**10x (3,858/s average, 8,000/s peak, 1 PB/month).** The same architecture works by increasing logical shards, scheduler leaders, queue partitions, worker pools, seen/metadata partitions, and egress proxies; 5-year logical storage reaches 60 PB and host slots about 16,000. The first pressure points are scheduler lease and host-state write rate, front-queue hot domains, seen-set CAS throughput, SimHash candidate lookups, object-store metadata operations, and coordination-service load. Add shards rather than bigger nodes; region-local egress becomes necessary to control latency and transfer cost.

**100x (38,580/s average, 80,000/s peak, 10 PB/month).** A single global control plane and shared metadata cluster become untenable; move to cells. Each cell owns a disjoint set of URL/host shards behind a global routing map and has its own schedulers, fetch/proxy pools, frontier partitions, and local replicas. The seen set remains authoritative per URL-hash shard across the cell boundary, so cells cannot independently insert the same URL meaningfully, but the routing map and cross-cell reconciliation become the hard parts. Five-year logical storage is 600 PB and 160,000 host slots, making retention, regional residency, and storage tiering product decisions. Global reports move to an analytics warehouse rather than scanning operational shards.

**What breaks first and evolution path.** At 10x, per-host ownership and dedupe partitions break before raw fetch capacity; at 100x, the global policy/reporting plane, cross-region replication, and cost of 600 PB break first. The evolution path is fixed logical shards with a movable ownership map, dual-write/dual-read during rebalancing, cell-based expansion by region or domain, and versioned APIs/parsers so backfills can run from the raw page store. New protocols, sitemaps, rendered content, or new entity types (PDFs, images) attach as opt-in pipelines without changing URL identity or retention contracts.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 Seed/sitemap acceptance | Admin API and seed intake | Scoped auth, idempotency key, async job, dedupe check before enqueue | API instance failure | Contract tests, duplicate-key replay, acceptance latency report |
| FR2 Robots and politeness | Host-shard scheduler, robots cache, egress proxy | Host token bucket, crawl-delay, per-host concurrency, robots gate before dispatch | Cache failure; scheduler leader failure | Robots audit sample, per-host pacing test, fault injection |
| FR3 Crawl-once and content dedupe | Seen-URL shards, content dedupe, page store | URL-hash partition, Bloom+KV verify, CAS enqueue, versioned canonicalization, SimHash bands | Seen-store failover; cache failure | Duplicate-fetch ratio metric, Bloom false-positive test, chaos replay |
| FR4 Freshness/recrawl | Scheduler, change detector, sitemap intake | Class cadence, admission budget, conditional GET, ETag/Last-Modified/hash comparison, priority aging | Broker failure; regional outage | Freshness coverage report, 304/change replay test, backlog drill |
| FR5 Bounded resilience/traps | Fetch workers, parser sandbox, circuit breakers | Deadlines, redirect/size/decompression limits, backoff+jitter, trap caps, quarantine/DLQ | Poison page; data corruption/bad deploy | Spider-trap suite, redirect-loop test, parser fuzz and DLQ drill |
| FR6 Operator control | Admin API, policy and audit store | Authorization, two-person broad blocks, idempotent pause/block/delist, audit records | Gateway/database failover | Access-control tests, propagation-time drill, audit review |
| FR7 Versioned consumer results | Page store/version metadata, event bus | Immutable `(url_hash, version)`, content-addressed objects, offset checkpoints, consumer dedupe | Broker outage; worker crash | Consumer replay test, checksum verification, duplicate-delivery test |
| FR8 Budget and reports | Scheduler admission, reporting service | Class/host budgets, budget-skip counters, cursor-paginated aggregates from read replicas | Metadata failure; regional outage | Budget-skip report, report freshness test, cost reconciliation |
| NFR scalability/throughput | Partitioned frontier, URL shards, cell routing | Fixed shards, ownership map, autoscaling workers, backpressure | Hot domain; AZ/region failure | Peak and 10x load tests, rebalance and hot-host drills |
| NFR security/privacy | Egress proxy, sandboxed workers/parsers, policy store | Post-DNS IP deny, IP pin, redirect recheck, no cookies, TLS validation, deletion workflow | SSRF attempt; malicious content | Red-team SSRF suite, cert validation test, deletion propagation audit |
| NFR DR/durability | Replicated object store, metadata replicas, multi-region standby | RF3/quorum, cross-region backups, checksums, restore runbooks | Regional outage; corruption | Quarterly restore game day, failover drill, checksum scan |
| NFR cost | Lifecycle tiering, dedupe, conditional GET, render admission | Content-addressed compression, hot/cold tiers, sampling, reserved/spot split | Cost regression | Weekly unit-cost dashboard and budget alert review |

## 16. Interview Follow-Up Questions

1. **Trade-off — How do you split a finite crawl budget between freshness and coverage?** Make the freshness classes and admission policy explicit, report pages skipped because of budget, and pace by host. Shortening high-value cadence from 1 h to 15 min multiplies its request share roughly fourfold; that trade-off is a product/legal decision, not an infrastructure detail. A crawler that promises freshness for unbounded pages while honoring per-host pacing is lying.
2. **Trade-off — Is a Bloom filter safe as the URL dedupe truth?** No. Partition by URL hash so each URL has one shard, verify every Bloom positive against the authoritative key, dual-generate during rebuilds, and fail closed on quorum loss. Bloom-only would be cheaper and would silently drop unseen URLs on false positives; exact KV would be correct but read-heavy. The hybrid is deliberately approximate in memory and exact at the decision point.
3. **Production failure — The scheduler leader dies during a large crawl.** The lease expires, a standby acquires a new epoch, and tasks submitted by the old leader are rejected or expire. In-flight fetches may be repeated; page writes are idempotent and consumers dedupe by content hash. No second scheduler can pace the same host during the overlap, so the failure adds delay and bounded duplicate fetches rather than a politeness violation.
4. **Production failure — A region loses quorum on the seen/metadata store.** Discovery fail-closes for affected URL shards while unrelated shards and fetchers continue. Promote replicas, verify checksums, replay missing enqueues, and reconcile frontier entries. The user-visible impact is delayed discovery and stale reports, not lost committed page versions; the cost is a backlog after recovery.
5. **What changes if a host is suspected of DNS rebinding or returns a malicious redirect?** Every hop re-resolves, checks IP ranges, pins the validated address, and goes through the egress proxy; redirects are capped and parser execution is sandboxed. The host trips a breaker, payloads are quarantined, and the incident is logged with URL hash and IP class. An in-process blocklist alone would be bypassed.
6. **How do you serve JavaScript-heavy sites without blowing the cost budget?** Add an opt-in render tier behind the same proxy and sandbox, admit only allowlisted high-value classes, enforce CPU/time budgets, and compare render vs HTML results before expanding eligibility. Rendering is orders of magnitude more expensive, so freshness value must justify it.
7. **How would you handle sitemaps and conditional GETs at 100x?** Treat sitemaps as discovery hints, not truth; parse incrementally with `lastmod`, but confirm with fetch/hash. Conditional GETs cut egress and storage but still cost a request; unreliable ETags force full fetches. At 100x these signals must be processed in cells and aggregated asynchronously, not in a global scanner.
8. **Design a legal takedown or privacy deletion from crawl to downstream index.** Resolve the request to URLs, content hashes, and versions; write a tombstone that stops recrawl; delete active objects/metadata; emit deletion events to indexes and training pipelines; verify propagation and let backups expire on schedule. The engineering guarantee is an idempotent, audited workflow with a target deadline; the scope and retention rules are legal policy, and legal holds can override deletion.
