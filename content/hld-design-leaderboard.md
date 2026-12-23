# Real-World Design: Leaderboard & Gaming Backend

## 1. Problem Statement, Actors & Scope

Design the leaderboard and score service behind a large multiplayer/mobile game. Millions of players submit scores continuously; the game shows global, regional, friends-only and seasonal leaderboards, tells each player their exact rank and percentile, and awards prizes at season end. The problem is **high-volume ranking under contention and cheating**, not just storing a number and sorting.

The core challenge is a split between:

- a **write path** that validates, deduplicates and order-preserves score events, then updates durable score state and derived ranking indexes;
- a **read path** that answers top-K, "my rank", friend rankings and paginated rank windows at low latency for huge boards; and
- a **season/anti-cheat control path** that can snapshot awards, void cheated scores and rebuild derived boards without corrupting player history.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| Player | Submits scores through the game, views global/regional/friend standings and rank |
| Game server / SDK | Authenticates score submissions, batches/retries events, consumes leaderboard reads |
| Game designers / live-ops | Define board rules, season resets, rewards and visibility |
| Anti-cheat / trust & safety | Validate scores, investigate outliers, void/quarantine players, preserve evidence |
| Platform SRE | Ingest/query SLOs, hot boards, failover, replay, capacity |
| Support / compliance | Dispute resolution, privacy/deletion, audit and administrative corrections |

### Core use cases

1. A player completes a run; the game submits a score (idempotently) for the daily/global/friends board. The player sees updated rank/percentile.
2. A player or game server reads the top-N global/regional leaderboard and paginates a rank window around their position.
3. A player views friend rankings and their own rank among friends.
4. A season ends at a boundary; final standings are snapshotted for rewards while a new season starts.
5. Anti-cheat quarantines/voids a suspicious score or player; leaderboards/ranks/awards reflect the correction safely.
6. Live ops/admin recomputes a board after a rule/config fix and audits the result.

### In scope

- Score submission/validation, idempotency, ordering, best-score aggregation, anti-cheat hooks and void/reversal propagation.
- Leaderboard boards (global/regional/friends/season), top-K and rank/percentile queries, pagination, caching and hot-board scaling.
- Durable score history, derived sorted-set indexes, season snapshots/awards, replay/reconciliation, admin audit and observability.

### Out of scope

- Game simulation/client mechanics, matchmaking, chat/social graph implementation (friend IDs come from the social service), anti-cheat model training, payments/prizes payout, full real-money tournaments.
- A general-purpose analytics warehouse (event archive/BI is an export consumer).
- Mobile push/email product; notifications are delegated to the notification service (`hld-design-notification.md`).

### Assumptions and constraints

- **Assumption:** 100M MAU, 10M DAU, 1M concurrent players peak; 200M score submissions/day (~2.3k/s average) and **peak 100k score writes/s** during event starts; 1B leaderboard reads/day (~11.6k/s average) with **peak 150k reads/s** across all board types.
- **Assumption:** 50k active boards (global, per-region, per-mode, seasonal, per-guild/friend cohorts); a mega global board may contain 10M+ active players per season; friend lists average 100–500 players; top page size default 50, max 100; rank window max 100.
- **Assumption:** scores fit in 64-bit integer (or normalized fixed-point) with a deterministic tie-breaker (e.g., earliest submission/player id); season durations typically 1 day–3 months.
- **Constraint:** a player's score event is at-least-once from clients/game servers. Exactly-once **effects** require unique event ids plus idempotent score application; duplicate submissions must not raise a score or double-award prizes.
- **Constraint:** ranked sets are derived from durable score/event state and must be rebuildable; season snapshots/audit are authoritative for awards. Anti-cheat voiding must be able to correct standings, not just hide a display.
- **Target:** 99.99% leaderboard read availability, p95 top-N < 50 ms and p95 rank < 100 ms in-region, p99 < 250 ms; score-to-visible-update p95 ≤ 2 s; season final snapshot correctness must be exact at boundary (with a documented in-flight late-event window).

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Accept a player/game-server score submission idempotently with validation. | Retrying the same event/idempotency key does not apply twice; invalid/out-of-window/unauthorized score is rejected with a mapped error; accepted event is durable before acknowledgement. |
| FR2 | P0 | Aggregate scores per board/season/player according to the board's rule (best score, sum, latest, etc.). | A lower score does not overwrite a higher best score; late/out-of-order events follow the stated rule with deterministic tie-breaking; player score version is monotonic. |
| FR3 | P0 | Serve global/regional top-N leaderboards with stable pagination. | Top-N ordering matches score then tie-break; cursor pages are stable within a defined snapshot/rank window; response includes snapshot/freshness metadata. |
| FR4 | P0 | Return a player's rank/percentile and a rank window around their position. | For an active player, rank equals count of players with a better (score, tie-break) tuple + 1 in the authoritative snapshot; ties are resolved consistently; unknown/new players are handled without error. |
| FR5 | P0 | Support friends-only leaderboards and regional/tenant-scoped boards with visibility rules. | Only authorized friends/region/tenant appear; friend list injected from social service; privacy/consent rules enforced; friend board read scales with friend count, not global board size. |
| FR6 | P0 | Close a season and snapshot final standings/awards, then start a fresh board. | Final snapshot is immutable and exactly matches the durable applied-score state at the cutoff (plus documented late-event policy); reset does not block reads or lose awards; season id/boundary is visible to clients. |
| FR7 | P1 | Quarantine/void/reinstate scores and players with audit and correction propagation. | A voided score is removed from rankings and awards within target; admin action/reason is immutable in audit; corrections can be replayed deterministically/rebuilt from the event log. |
| FR8 | P1 | Provide an admin/live-ops API for board rules, snapshots, recompute and incident controls. | Operations are idempotent/audited, rate-limited and role-gated; replay/rebuild jobs expose progress and validation; no direct manual edits to sorted-set data without an audited mechanism. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Board read availability | 99.99% monthly per region; degraded region can serve a recent snapshot with freshness flag | Players see standings after nearly every match; a global board outage is visible product damage. |
| Availability | Score ingestion | 99.95% monthly for accepted valid events; queue absorbs bursts and retries | Ingestion is on the gameplay completion path but can be async relative to the next match. |
| Latency | Top-N/rank/friend read | p50 < 20 ms, p95 < 50 ms top-N; p95 < 100 ms rank; p99 < 250 ms in-region | Game UI calls leaderboards between matches and in menus; tail matters under event spikes. |
| Latency | Score ingestion acknowledgement; score→visible update | p95 < 100 ms ack (durable); p95 ≤ 2 s board visibility; p99 ≤ 5 s | Players expect near-real-time standings without blocking the gameplay result. |
| Throughput | Score writes / board reads | 100k score writes/s peak, 150k reads/s peak across all boards; 10× scale-out capacity | Live events and large regional cohorts concentrate traffic. |
| Scalability | Players/boards/seasons | Scale a mega board to 100M+ entries and 10× current traffic by sharding/aggregation, without changing API or rank semantics | Global boards cannot fit on one hot Redis key; growth is continuous. |
| Durability | Accepted score events/awards | No loss after ack; durable replicated event log/score store; season snapshots immutable with backups; RPO 0 for ack'd scores in-region | Lost scores destroy trust and prizes; snapshot/award is financial/player-value relevant. |
| Consistency | Per-player score / leaderboard reads | Per-player score updates monotonic and linearizable in home region; leaderboard/top-N/rank reads reflect a declared bounded staleness (≤2 s typical, ≤5 s p99) or explicit snapshot; friend/region visibility enforcement consistent | Exact instantaneous global consistency is unnecessary for live play but duplicates/undoing a best score or stale cheats are unacceptable. |
| Consistency | Season boundary | Cutoff snapshot includes exactly the durable applied events before the boundary and excludes later events per policy; no double award | Rewards are final; an ambiguous boundary creates disputes. |
| Security & privacy | Score integrity, access, data visibility | AuthN/authZ, anti-cheat validation/rate limits, visibility controls, encrypted data, PII minimization, audit | Scores drive rewards; cheaters and scrapers can manipulate economic outcomes. |
| DR | Regional failure / rebuild | Read RTO ≤ 15 min, RPO ≤ 1 min for applied scores; snapshots/awards recovered without double grant; boards rebuildable from score log/store | A region loss should not permanently break global standings or duplicate prizes. |
| Observability | Ingest/read/update correctness | 100% events carry board/player/event IDs; SLIs for apply lag, duplicate/void counts, snapshot correctness; alerts within 5 min | Hot boards and stale derived indexes are hard to detect from averages. |
| Cost | Memory/QPS/storage per active player | Board serving ≤ USD 0.05 per 1k reads (illustrative target); score retention tiered and bounded; Redis memory headroom budgeted | Redis/hot board replicas and event retention dominate; top-K caching and compaction matter. |

## 4. Capacity Estimation

All numbers are **Assumption** unless marked **Target** or **Derived**.

### Traffic

- **Assumption:** 100M MAU, 10M DAU, 1M peak concurrent players; 200M score submissions/day.
- **Derived average ingestion:** $200\text{M} / 86{,}400 \approx 2{,}315$ writes/s; **Target peak** 100k writes/s (event start/retries; provision 3× average board-write capacity for hot shards).
- **Derived score→visible updates:** an event is typically a durable stream event plus a derived sorted-set update. At roughly 100k simple ops/s per shard, 100k writes/s equals the full budget of one shard, and a single hot key still serializes; sharding/coalescing is required. Score reads (top-N/rank/friend): 1B/day $= 11{,}574$ reads/s average, **Target peak** 150k read/s.
- **Assumption:** read mix: 60% top-N / rank around me, 25% friends, 15% regional/season/misc. Friend lists average 300, max 1,000; rank-window reads return ≤100 entries.
- **Assumption:** 50k boards, but power-law: ~100 mega boards account for ~80% of traffic; one mega board can have 10M+ active players.

### Storage and memory

- **Assumption:** score event record ~200 B (event_id, player, board/season, score, tie-break, server ts, source, status), applied score row ~150 B, metadata/feature ~100 B; 200M events/day.
- **Derived event/score storage:** 200M × 350 B ≈ 70GB/day logical raw; with indexes/replication (~3×) and 30-day hot analytics retention ≈ **6.3 TB** hot; long-term aggregate/season audit 1–5 years is smaller after compaction/archival (event log retained 7–30 days for replay, with archived seasonal summaries). Raw score ingestion throughput and replay retention determine cost, not average query.
- **Derived score streaming bandwidth:** 100k writes/s × 300 B ≈ 30MB/s ≈ 240 Mbps peak; reads mostly small responses (top-N ~1–5KB), 150k × 2KB ≈ 300MB/s = 2.4Gbps peak before cache/compression—cache and compact rank payloads matter.
- **Derived Redis sorted-set memory:** for a 10M-player mega board, ~100–150 B/member including score/key/hash overhead ≈ 1–1.5 GB per *full* sorted set; 100 mega boards at similar scale would be 100–150GB logical, with replicas/headroom and fragmented key overhead plan 300–500GB across the serving cluster. **But** a single ZSET key cannot absorb 100k writes/s or serve 150k rank reads/s alone; sharding/multi-level indexes are required (section 8).
- **Derived seasonal history:** 4 seasons/year × 10M players × ~200B applied summary ≈ 8GB/year per mega board; with many boards plan tens of TB logical before archival; keep final snapshots/awards durable.
- **Growth (Assumption):** MAU/players +25%/year, score/read traffic +30%/year. At 1 year: ~125M MAU, ~260M writes/day (~3k/s avg), ~1.3B reads/day, target peaks ~130k writes/s and ~195k reads/s. At 5 years: ~305M MAU, ~740M writes/day (~8.6k/s avg), ~3.7B reads/day, target peaks ~370k writes/s and ~550k reads/s; boards/players must move to cell/region sharding, and mega-board ranking becomes a separate top-K/rank service.

### Hot-board implications

- A single 10M-entry sorted set may fit in RAM, but command/CPU/network serialization and rank computation over all shards dominate. Player-hash shards with local top-K + rank-window APIs scale writes, but **exact global rank** requires cross-shard counting/merge; precomputed periodic rank snapshots and query-time top-K merge are trade-offs. Bucket-by-score-range indexes can answer rank/range without scanning all players but require score-domain assumptions and rebalancing.
- Peak 100k writes/s is concentrated in a few boards; hot-shard mitigation (shard by player, split boards by region/mode, local buffers/aggregation) is a first-class requirement. Top-N caching should not hide season/void updates longer than the freshness bound.

## 5. API Design

### Score submission

```http
POST /v1/leaderboards/{board_id}/scores
Authorization: Bearer <game-server-token>
Idempotency-Key: evt_9f3c2a52
Content-Type: application/json

{
  "player_id": "p_123",
  "season_id": "2026-q4",
  "score": 18450,
  "tie_break": { "submitted_at": "2026-12-23T09:00:00Z" },
  "client_event_id": "client-77-a3",
  "mode": "ranked",
  "metadata": { "region": "us-east", "match_id": "m_991" }
}

202 Accepted
{ "event_id": "s_7f3c", "applied": true, "player_best": 18450, "board_visibility_eta_ms": 800 }
```

The server assigns `event_id` and validates player/game session, score bounds, rate limiting, schedule/season open/closed state, and anti-cheat policy. `Idempotency-Key` (and `client_event_id`/`(board, player, match_id)` as appropriate) deduplicates retries; duplicate events return the existing result with `200/202` and do not apply twice. An explicitly quarantined submission may return `202` with `status: pending_review` rather than a definitive applied rank.

### Result display and reads

```http
GET /v1/leaderboards/{board_id}/top?limit=50&cursor=...
Authorization: Bearer <player-token>

200 OK
{
  "board_id": "...",
  "season_id": "2026-q4",
  "snapshot_id": "snap_551",
  "as_of": "2026-12-23T09:00:01Z",
  "entries": [
    { "rank": 1, "player_id": "p_9", "display_name": "Ace", "score": 25000 },
    { "rank": 2, "player_id": "p_17", "display_name": "Nova", "score": 24980 }
  ],
  "next_cursor": "eyJ..."
}
```

- `GET /v1/leaderboards/{board_id}/me?season_id=...` returns `{ rank, percentile, score, snapshot_id, as_of }`; for a player not yet on the board, `rank: null` with `unranked: true`.
- `GET /v1/leaderboards/{board_id}/window?around=me&limit=...` returns a rank window/cursor; cursor is opaque and bound to board/season/snapshot. Top-N page size default 50, max 100; deeper pages capped or served as snapshots to avoid unbounded offsets/scans.
- `GET /v1/leaderboards/{board_id}/friends?limit=...&cursor=...` requires player auth; server fetches the caller's friend IDs (from the social graph) and intersects with board scores; only visible/friends-allowed players are returned. `GET /v1/leaderboards/{board_id}/regions/{region}/top` enforces region membership/visibility as configured; friends' privacy choices are honored.
- `GET /v1/leaderboards/{board_id}/seasons` lists seasons; `GET .../seasons/{season}/snapshot` returns the finalized immutable ranking (with pagination). `GET /v1/players/{player}/scores?cursor=...` returns player's score history for support (auth/masked).

### Admin, season control and errors

- `POST /v1/admin/leaderboards` / `PATCH /v1/admin/leaderboards/{id}` create/update rule (aggregation, max score, tie-break, reset timezone, visibility, region/tenant); versioned and audited. `POST /v1/admin/leaderboards/{id}/close-season` initiates snapshot+cutoff; returns a job id. `POST /v1/admin/scores/{event_id}/void` / `/reinstate` (with reason/ticket) and `POST /v1/admin/leaderboards/{id}/rebuild` (from durable store/checkpoint) require RBAC + MFA and are idempotent/audited.
- Error semantics: `400` malformed/invalid score bounds; `401/403` auth/visibility; `404` unknown board/season; `409` season closed or idempotency conflict (same key different payload); `422` score rule violation/anti-cheat reject; `429` rate-limit with `Retry-After`; `503` if durable ingest unavailable (do not ack as applied). Reads return `snapshot_id/as_of`; stale degraded results include `stale: true` or fail if policy forbids.
- Authentication: player tokens for reads and player-submitted scores; game-server service tokens/mTLS with per-game/per-board scopes for high-volume writes; admin RBAC/MFA; friend/social graph service-to-service auth. Rate limits per player/device/game server; batch submissions (`POST /v1/leaderboards/{board_id}/scores:batch`) are bounded and idempotent per event id.
- Pagination is cursor-based and snapshot-aware; exact rank queries return a declared snapshot. Score/event writes are idempotent with durable keys; admin writes use idempotency/If-Match; season close is idempotent by season id.

## 6. Data Model

### Entities

| Entity | Key fields | Keys/indexes/partitioning |
|---|---|---|
| `board` | `board_id`, `tenant_id/game_id`, `season_id`, `rule` (best/last/sum), `tie_break`, `visibility`, `region`, `reset_timezone`, `status`, `version` | PK `board_id`; config versioned; partition by tenant/game; seat of truth for eligibility |
| `season` | `season_id`, `board_id`, `starts_at`, `ends_at`, `snapshot_id`, `award_status`, `status` | Unique `(board_id, season_id)`; calendar/timezone-aware boundaries; immutable after close |
| `score_event` | `event_id`, `client_event_id`, `board_id`, `season_id`, `player_id`, `score`, `tie_break`, `received_at`, `source`, `status` (applied/quarantined/void/rejected), `anti_cheat_ref` | Unique `event_id`; unique idempotency key scoped to game/player/event; partition by `(board_id, hash(player_id))` + time; durable log/DB; replay source |
| `player_score` | `board_id`, `season_id`, `player_id`, `best_score`, `best_tie_break`, `version`, `applied_event_id`, `status`, `updated_at` | PK `(board_id, season_id, player_id)`/hash partition; version monotonic CAS; duplicate-safe aggregation; tombstone/void state |
| `leaderboard_entry`/`rank_index` | `board_id`, `season_id`, `shard_id`, `player_id`, `score`, `tie_break`, `rank_hint` | Redis ZSET/derived index per shard; partition by player hash or score bucket; rebuildable from `player_score`; TTL/migration |
| `board_top_snapshot` | `snapshot_id`, `board_id`, `season_id`, `as_of`, `top_entries`, `shard_watermarks` | Cached top-K/rank snapshot; immutable per snapshot id; used for reads/pagination and season awards |
| `season_final_snapshot` | `snapshot_id`, `board_id`, `season_id`, `cutoff_at`, `applied_event_watermark`, `entries`/object ref, `checksum`, `created_by`, `created_at` | Immutable durable object + DB manifest; authoritative for prizes; retained/audited beyond active board |
| `award` | `award_id`, `season_id`, `player_id`, `place`, `prize_code`, `status`, `granted_at`, `ledger_ref` | Unique `(season_id, player_id, place)` to prevent double grants; audit/reconciliation with prize/payment service |
| `anti_cheat_case` | `case_id`, `player_id`, `event_ids`, `reason`, `status`, `action` (quarantine/void/reinstate), `reviewer`, `evidence_ref` | Partition by player/time; append-only decisions; UI/admin references |
| `friend_visibility` | `player_id`, `visibility`, `blocked` | Read via social service; not stored/duplicated in board ZSET; ACL enforced at query/hydration |
| `admin_audit` | `audit_id`, `actor`, `action`, `board/season/player/event`, `reason`, `ticket`, `before/after`, `ts` | Append-only immutable; index actor/board/time; retained per policy |

### Relationships, partitioning and consistency

- Board has many seasons; season has many player scores/events; player has at most one applied score row per board/season (for best/aggregate rules) plus score events for audit. Friend boards are computed by intersecting a queried friend set with current scores—not materialized per friendship by default.
- Score ingestion writes `score_event` and applies the board-rule update to `player_score` in a transaction (or a durable partitioned stream with idempotent application/checkpoint). Derived Redis ZSET shards/rank indexes update asynchronously from the applied log; every derived entry carries `event_id/version` and boards can be rebuilt from `player_score`/event log.
- Shard boards by `board_id` and players by hash/score bucket inside mega boards; never one unshardable hot key for all writes. `player_score` is authoritative for the player's current best/aggregate; `season_final_snapshot` is authoritative for awards. Board config/season status changes are strongly consistent; leaderboard reads are eventual/bounded staleness. Void/admin actions append corrections and propagate to both durable state and derived indexes.
- Tie-break: deterministic server-side order (e.g., earliest score receipt then lower player_id cryptographically hashed or stable numeric id) defined by board rule; store tie-break with score so derived ZSET and durable ranking agree. Never use client clock for ranking order.
- Lifecycle: event log 7–30 days hot for replay, archives for disputes; active score rows until season close then archive/summarize; season final snapshots and awards 7 years if required (assumption); admin audit per policy; Redis keys are derived and expire/rebuilt. Schema evolution is versioned board rules; score schema additive, event IDs immutable; rebuilding new index formats is alias/versioned and canary-tested before serving.
- Consistency per entity: `player_score` update is idempotent/monotonic with CAS/version; score event uniqueness strong; board top/rank queries bounded stale or explicit snapshot; friend visibility checked at read; season close uses a durable cutoff watermark/leader lock to freeze an exact snapshot.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Client["Game client / SDK"] --> Edge["Edge / API gateway (auth, rate limit)"]
    GameServer["Game server (trusted service)"] --> Edge
    Edge --> Ingest["Score ingest / idempotency service"]
    Ingest --> ScoreDB[("Durable score events + player_score (authoritative)")]
    Ingest --> Outbox["Transactional outbox / event log"]
    Outbox --> Bus["Kafka / durable stream (partitioned by board + player)"]
    Bus --> Apply["Score apply / anti-cheat validation"]
    Apply --> ScoreDB
    Apply --> BoardUpdater["Leaderboard index updater"]
    BoardUpdater --> Shards["Sharded Redis ZSETs / rank index shards"]
    ReadAPI["Leaderboard read service (top-N/rank/friends)"] --> Shards
    ReadAPI --> TopCache["Top-K / rank snapshot cache"]
    ReadAPI --> ScoreDB
    ReadAPI --> FriendSvc["Social graph / friend service"]
    ReadAPI --> SeasonDB[("Season snapshots / awards")]
    SeasonScheduler["Season scheduler / snapshot job"] --> ScoreDB
    SeasonScheduler --> SeasonDB
    SeasonScheduler --> Shards
    Admin["Live-ops / anti-cheat admin (MFA, RBAC)"] --> Ingest
    Admin --> SeasonScheduler
    Admin --> Audit[("Immutable audit")]
    AntiCheat["Anti-cheat / risk service"] --> Apply
    AntiCheat --> Admin
    Apply --> Audit
    Shards --> Ops["Metrics / alerts / traces"]
    ReadAPI --> Ops
    SeasonDB --> Ops
```

The sorted-set projection and durable score data follow [Caching](hld-caching.md) and [Databases & Storage](hld-databases.md); ownership/fencing and ordering build on [CAP & Consistency](hld-cap-consistency.md) and [Distributed Systems](hld-distributed-systems.md).

### Component responsibilities

- **Edge/gateway:** TLS, player/game-server auth, per-player/game rate limits, request size/schema limits. Game servers authenticate trusted bulk submissions, but signatures/provider identity are verified; player clients cannot spoof arbitrary players.
- **Score ingest/idempotency service:** validates board/season open state, score bounds, auth and idempotency; writes durable event + outbox/stream; returns accepted/pending; does not synchronously update every leaderboard cache (keeps ack latency low). Rate-limits spam and rejects closed-season writes.
- **Durable score store + event log:** authoritative score events and applied `player_score` rows; partitioned by board/player, replicated across AZs; supports replay/audit and season snapshots. Score events carry server-received timestamps and validation status; the event stream is partitioned by board/player so per-player updates are ordered.
- **Apply/anti-cheat worker:** validates implausible scores/rates (using anti-cheat signals), applies board rule (best/sum/latest) idempotently with version CAS, emits applied/void corrections. Quarantine cases can hold an entry out of rankings until resolution; changes are durable and replayable, not just a UI hide.
- **Leaderboard index updater:** consumes applied events, updates sharded Redis sorted sets/rank indexes with `player_id`/`score`/`tie_break`/version; detect and ignore stale versions; emits shard watermarks. Sharding is per board and player/score bucket; a single Redis key is never the global board for mega boards.
- **Read service:** serves top-N/rank/window/friends. For small/normal boards, reads a ZSET + cache; for mega boards, fans out to board shards to merge local top-K and rank counts (or queries precomputed score-bucket indexes/rank snapshots). Fetches player display metadata from a profile cache/service, applies friend/region/privacy filters and paginates via snapshot-bound cursors. Does not scan the full player population per request.
- **Top-K/rank snapshot cache:** stores short-lived top-N pages and optional rank snapshots (keyed board/season/snapshot) to absorb event-surge reads; invalidated/replaced on applied or void updates within freshness bound. Rank queries for mega boards can use periodic shard-watermark snapshots with an explicit `as_of`.
- **Season scheduler/snapshot job:** at boundary obtains a leader lock/fencing token, stops accepting new season submissions (writes go to next season or rejected per rule), waits for in-flight applied events up to a stated watermark, writes an immutable final snapshot with checksum, evaluates awards, and opens the new season. Idempotent by season id; late-event policy is explicit (accepted before cutoff watermark, excluded after).
- **Friend/social service:** provides authenticated friend IDs and visibility/block state; read service intersects friend set with score index; friend list is not copied into every board. Privacy settings/block relationships override ranking visibility.
- **Admin/anti-cheat:** investigate cases, quarantine/void/reinstate, rebuild boards/snapshots, update rules; all actions versioned, RBAC/MFA, rate-limited, audited. An incident kill switch can freeze a board/ingest or serve snapshot-only reads.
- **Observability:** metrics/traces for ingest apply lag, board freshness, shard lag, rank query fan-out, duplicate/void rates, snapshot/award correctness; alerts and runbooks.

### Request and event flows

**Score submission (happy path):**

1. Game server/player SDK calls `POST /scores` with service/player auth, event/idempotency key, board/season, score, tie-break and match reference. Edge checks auth/rate/size; ingest checks board/season status and idempotency.
2. Ingest durably writes `score_event` (unique event/idempotency key) + outbox event in a transaction/partitioned log, returns `202` (accepted/applied may not yet be reflected in leaderboard).
3. Stream/applier validates anti-cheat and applies the board rule to `player_score` with conditional version update; emits an applied event/ack (or quarantine/void decision) to the leaderboard updater.
4. Updater updates the appropriate board shard(s) and watermarks/caches; p95 score→visible ≤2s. Duplicate delivery is no-op via event/version; lower score cannot overwrite best.

**Read (top-N/rank):**

1. Player calls top/N or `/me` with auth. Read service checks visibility/board/season and looks up a recent top-K/rank snapshot or shard/ZSETs.
2. For small/normal boards, fetch ZREVRANGE/top K and hydrate names from profile cache. For mega boards, query each board shard for local top-K (or score-bucket cover), merge by `(score, tie_break)`, and optionally use shard watermarks for a consistent snapshot; record `as_of/snapshot_id`.
3. Rank query computes #players better than the player's score/tie-break across shards/buckets (or uses precomputed rank snapshot), adds 1; percentile derived from total active players. Return window around player; cursor binds to snapshot/watermarks.
4. On a shard timeout, degrade to a recent top-K snapshot with `stale:true` within SLO; rank without shard coverage must be marked approximate/unavailable rather than falsely exact.

**Season close:**

1. Scheduler acquires a fencing/leader lease for the board/season, sets season state to closing (rejects writes/bound late events per policy), waits until applied watermarks cover events accepted before cutoff (or records the exact watermark), then freezes snapshot entries/awards.
2. Snapshot writes immutable final entries/checksum to durable object/DB; awards are granted idempotently with unique `(season, player, place)` keys; new season board/sorted-set starts with a fresh key/namespace.
3. Read clients see final snapshot for old season and live data for new season; admin/ops can audit counts/checksum and replay if a bug is found. Old Redis key can expire later; no blocking DEL of huge key.

**Synchronous vs asynchronous:** score durability/ack and admin writes are synchronous; leaderboard projection, top-K update, notifications and analytics are asynchronous; season snapshot is a controlled asynchronous job with a strong cutoff/watermark. Leaderboard reads are cache/index reads with bounded staleness; friends/ACL checks are synchronous.

## 8. Component Deep Dives

### 8.1 Sharding sorted sets: top-K, exact rank and hot boards

For ordinary boards, one Redis ZSET per board/season stores `member=player_id`, `score=score`, with score encoded/tie-break handled separately (e.g., composite numeric score or deterministic tie-break payload). ZADD is O(log N), ZREVRANGE top-K is O(K+log N), and ZRANK gives a local rank. A 10M-member board fits in memory (~GB) but **does not scale to 100k updates/s + 150k rank reads/s on one key/shard**; single-threaded command execution plus network/serialization become the bottleneck.

For mega boards:

- **Player-hash shards** (e.g., 256 shards): each shard owns a ZSET of its players; writes spread. Top-K query fetches local top-K from all shards and merges (O(shards × K log K)); manageable for 256 shards, cached. Writes/reads spread across shards, and a board can be elastic by adding shards.
- **Rank queries:** count of globally better players $= \sum_{\text{shards}} \text{count}(score > s \text{ or tie} )$. Redis ZCOUNT/ZLEX per shard is O(log N), so fan-out 256 is not free for 150k QPS; cache per-player rank for a short TTL/snapshot, batch/aggregate, or use **score-bucket indexes**: assign players to descending score-range buckets with per-bucket counts, compute rank from cumulative bucket counts plus local within-bucket rank; rebalancing hot score buckets. Ties must use deterministic tie-break consistently across shards. Exact rank vs approximate snapshot is an explicit product requirement; for a global live board, a `<2-5s` snapshot may be acceptable; use snapshot watermarks rather than claim real-time exact rank.
- **Top-K snapshot service:** periodically (or on applied updates within a short delay) compute top-K from shards and store it as a hot cache; top-N reads serve snapshots; invalidate/refresh on voids/season close. This trades freshness (Snap shots/watermarks) for fan-out avoidance.
- **Score-bucket sharding vs player-hash sharding:** player-hash gives balanced write shards and simple update; rank requires distribution math. Score-bucket gives direct top-K/rank ranges but hot buckets (everyone near the same score in a popular game) and rebalancing; perhaps a two-level index: temporal/regional buckets plus player hashing.
- **Hot board isolation:** dedicated Redis cluster/cell for mega boards; reject/shape bots; local aggregation at game servers (e.g., submit best per player per minute/period) to reduce write QPS while preserving rule; never use one global ZSET shared by 100M players without sharding. Cache responses with short TTL and invalidation; avoid `ZRANGE` over full board or `ZCOUNT` fan-out on every read.

### 8.2 Idempotency, aggregation and anti-cheat corrections

Score submissions are at-least-once; a player may retry or submit duplicate match events. `event_id` (assigned server-side) and an idempotency/client-event key enforce one logical submission. Applying a score uses the board rule: for "best", update only if new score is higher (or equal with a better tie-break), with a version/CAS in durable state; for "sum", apply each event exactly once and track processed event IDs/sequence; for "latest", use an ordering/version. If two events arrive out of order, durable `player_score` aggregates deterministically; derived ZSET uses the applied version so stale replay cannot revert a high score.

Anti-cheat is asynchronous or synchronous for obvious impossible values. A suspicious event can be accepted as `quarantined` (not visible/ranked) or later voided. Void/reinstate must:

1. Append a durable correction event/case with reason/ticket/audit.
2. Re-evaluate player's score from valid events (e.g., find next best) and update/remove the ZSET entry/index with a new version.
3. Invalidate/refresh top-K/rank snapshots and handle season awards if already issued (audited reversal/correction workflow; no silent grant).
4. Rebuild/replay deterministically if a bug or large cheat wave is found; use the event log/store as source of truth.

Idempotency keys retained long enough for retries/duplicate windows and tied to board/season/player; rejecting a previously closed-season event must not mutate old board. A duplicate with the same key but different payload returns `409`.

### 8.3 Season boundaries, timezones and exact final snapshots

Seasons introduce a temporal state machine: `upcoming → active → closing → closed`. At close, a scheduler holds a leader/fencing lease per board, blocks/flags new writes to the closing season (or routes events with server receipt time before cutoff), waits for the stream/applied watermark to cover accepted events, then snapshots final rankings and awards. Events that arrive after cutoff are rejected for the old season even if their client timestamp is before it (server receipt time and board state govern); a documented grace window can be used for game-server clock/latency, but it must be specified and audited. Rewards are derived from the immutable snapshot with unique constraints; correcting awards after issue requires an explicit reversal workflow.

Cron/timezone reset rules store IANA timezone and season definitions in UTC; DST/offset changes are handled by recomputing boundaries from the timezone database, not fixed offsets. At a boundary, new-season keys use a new `season_id`; never bulk-delete a large ZSET synchronously (blocking); expire/archive old keys asynchronously after the final snapshot is durable. A single global close can be a thundering herd; stagger by region/board and pre-announce in-game. Board rules/aggregation versions cannot change mid-season without a migration/versioned board; config changes are audited.

### 8.4 Friends/region visibility, caching and moderation

Friend leaderboard reads must not materialize a ZSET per friend pair at 100M players. The read service obtains the caller's friend set from the social graph (normalized/blocked filtered), batches score lookups (ZSCORE/mget or a query by player IDs/board shard), sorts by score/tie-break, and paginates. Friend sets up to 1,000 bound work; for larger groups/guilds, use a group leaderboard service with its own sharded index and membership snapshot. Privacy visibility (who can see my profile/score, block lists) is enforced before returning; friend calls are authenticated, and caching must not leak private friend lists.

Regional boards are separate partition keys/board configs scoped by region/tenant with ACLs; never derive region from an unverified client parameter. Public top-N boards are cacheable but need snapshot versioning/invalidation for voids/deletes; personalized friend/me views are not shared. Moderation can hide inappropriate display names/profile content without removing legitimate score data; profile cache hydration respects blocks/takedown, and audit logs support disputes.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Board storage | Durable score store/event log + derived sharded Redis ZSET/index | Single Redis ZSET as source of truth | Durable source/replay/voids vs memory cost; derived index can rebuild and expire. |
| Mega-board partitioning | Player-hash shards + top-K merge/snapshots/rank queries across shards; score bucket where needed | One global sorted set or term/seat sharding | Scales writes/reads without hot key; exact rank costs fan-out/aggregation, so snapshots/bucketing and explicit freshness are required. |
| Score delivery | At-least-once events + durable idempotency/CAS, async board update | Synchronous direct ZADD in request | Durable/retryable ingestion and low ack latency; p95 visibility ≤2s vs instant; duplicate/void handled in durable store. |
| Season close | Fenced closing state + watermark snapshot + fresh season key | Background DELETE old ZSET/realtime rollover | Exact cutoff/awards and no blocking delete; control-plane complexity and early write rejection at boundary. |
| Ranking exactness | Bounded-staleness snapshots/rank for mega boards; exact within snapshot | Exact live rank on every request | Fan-out cost vs user expectation; publish freshness and snapshot metadata; exact final snapshots for awards. |
| Anti-cheat corrections | Append correction events + rebuild/update derived index + audited award reversal | Delete rows/edit ZSET manually | Auditability and replay; correction workflows for prizes may be operationally heavy. |
| Friends | Query-time intersection with friend IDs; group boards for large guilds | Materialize per-friend sorted sets | Avoids O(players×friends) storage; costs batched lookup per read, bounded by friend/group size. |

## 9. Distributed Systems Considerations

- **Consistency model:** per-player score updates are linearizable/CAS at the home shard and monotonic; score event uniqueness/idempotency is strong; board reads are eventual with explicit snapshot/freshness bound; season final snapshot is an exact cutoff state from applied events. Friend visibility/ACL checks are synchronous and authoritative.
- **CAP/PACELC:** score acceptance favors durability/correctness and can temporarily queue/ack with bounded visibility lag; board reads favor availability with stale snapshots flagged (never serve a stale voided cheat as authoritative without correction). Season close/leader lock requires consensus/quorum/fencing to prevent double snapshots/awards; fail closed if ownership is uncertain.
- **Replication/partitioning:** score events partitioned by board+player and replicated with acknowledgment policy; applied score store/changelog replicated across AZs; derived Redis shards replicated for read scale/HA. Cross-region boards may aggregate regional top-K/rank in a global coordinator; exact global rank uses regional snapshots/exchange, not synchronous multi-region updates on every score.
- **Leader election/fencing:** season scheduler and board rebuild jobs acquire leases with fencing tokens per board/season; a stale scheduler cannot finalize twice. Redis cluster shard leadership/failover is handled by the store; the service relies on durable event/version reconciliation after failover, not assuming no lost writes.
- **Ordering/delivery:** per-player stream partition gives ordering of applied events; out-of-order retries are resolved by version/event IDs and board rule. Exactly-once effects come from durable idempotency + conditional aggregation (best rule), not from the message broker. Void/reinstate events are ordered by case/version and idempotent.
- **Idempotency/retry:** client/game retries reuse event/idempotency ids; ingest returns existing result if duplicate. Admin season close/rebuild is idempotent by board+season+job id. Top-K cache warming/rebuild safe under concurrent updates via snapshot/version; never double-apply an award (`(season, player, place)` unique + ledger ref).
- **Backpressure:** burst score writes (event starts, cheat spam) are absorbed by durable queues/partitions and rate limits; if queues/DB saturated, return 503/429 and let game SDK retry; never drop accepted scores. Leaderboard reads shed to cached snapshots/partial top-N under load; friend/rank queries have bounded budgets.
- **Clock/time:** server receive timestamp + season state define eligibility; client timestamps are untrusted. Cron/timezone season boundaries use IANA tz; snapshot lease/watermark is monotonic. Clock skew across app nodes is handled by server-side IDs/watermarks; don't rely on local timestamps for ordering.
- **Hot-key and topology:** board/player shard counts grow; rebalancing shards must preserve ownership/epochs and replay applied state; a hot score bucket might split. Derived index rebuild after mapping/schema change runs shadow index then alias switch. Cross-region global board merges regional snapshots periodically; each region serves local/regional boards directly.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation |
|---|---|---|---|---|
| Score ingest/API instance failure | Health/5xx/latency | Brief submission failures | Remaining instances serve; game SDK retries with same event/idempotency key | Idempotent replay; no duplicate application; check audit/outbox |
| Score DB/event log primary failure | DB alarms, write errors, replication lag | Ingestion paused/slow; board freshness lags | Failover to standby; ingest may return 503 if cannot persist; existing boards read from derived indexes/snapshot | Promote, fence old leader, replay unacknowledged client events idempotently; verify player_score/event invariants and board rebuild from changelog |
| Redis/sorted-set shard failure | Shard/key error, latency, connection loss | Top-N/rank for affected board/shards fails or stale | Route to replica/other shards; serve cached top-K snapshot with stale marker; rank marked approximate/unavailable; do not block ingest | Promote replica/rebuild shard from durable applied-score events/changelog; compare watermarks/checksums; re-serve |
| Leaderboard updater lag / consumer failure | Consumer lag, apply watermark, freshness SLI | Scores accepted but not visible within 2s | Backpressure/scale consumers; reads serve older snapshot with `as_of`; keep durable events | Replay from checkpoint idempotently by event id/version; catch up, verify board vs durable store; alert on convergence |
| Kafka/stream broker failure or backlog | Broker health/lag/DLQ | Delayed board visibility; not lost accepted scores | Durable outbox/retry; reads from cached snapshots; prioritize season-close/void events | Replay partitions/DLQ idempotently; verify ordering/version; monitor catch-up |
| Network partition | Probes, cross-region lag, quorum loss | Takes longer or stale regional boards; cross-region global board stale | Local region boards continue; global board/snapshot job pauses if quorum/ownership uncertain; reads mark stale | Heal, fence stale scheduler, reconcile regional scores/snapshots; replay corrections; verify no duplicate awards |
| AZ failure | Zone health/capacity | Transient errors/latency for shards/ingest | Surviving AZ replicas take over; stateless services scale; season jobs pause/retry | Restore/rebalance shards, replay derived updates from checkpoint, verify snapshots/watermarks |
| Regional outage | Region health, DNS, replication lag | Regional board/reads unavailable; global aggregation incomplete | Route reads/writes to DR region if warm standby; serve stale global snapshots with warning; pause season close across affected board | RTO ≤15 min/RPO ≤1 min for applied scores; restore/reconcile from durable event archive, replay, validate courses; no double awards |
| Data corruption/bad rule/season reset bug | Checksums, score/rank invariants, user reports, job validation | Wrong rankings/awards | Freeze affected boards/ingest, serve previous snapshot, roll back rule/version; audits | Rebuild from durable score/event log with shadow index, verify counts/checksums/top-K, switch alias; correct awards via audited reversal if already issued |
| Anti-cheat false positive/void wave | Surge in quarantines/void decisions, support reports | Players temporarily unranked or rank drops | Pause automatic voiding/rollback policy; quarantine still visible to ops, restore via reinstate events; notify support | Recompute affected player scores/boards from valid events; audit/correct awards, tune detector; explicit correction events |
| Hot board/thundering herd (season start/end, viral game) | Query latency/CPU, QPS spikes, shard saturation | Top-N/rank slow/timeouts | Cache top-N snapshots, rate-limit/anomaly load shedding, spread season boundary, shard board, queue ingestion | Scale shards/replicas, warm caches, pause noncritical reads, rebalance; capacity plan 2× peak |

**Source of truth and repair:** score events + applied `player_score` + immutable season final snapshots/awards are authoritative. Redis sorted sets, top-K/rank caches, friend views and leaderboard projections are derived/rebuildable. All repair is via replay from durable IDs/versions with checksums and audited corrections; never hand-edit a sorted set or award without an audit record.

## 11. Security & Compliance

- **Auth and tenant/game isolation:** game-server submissions use scoped mTLS/service tokens and player-read APIs use user tokens; player cannot submit for another player without server attestation; per-game/tenant board visibility checked on every request. Admin/live-ops require RBAC/MFA/four-eyes and audited change tickets. Friend and regional boards enforce social/visibility/consent; never expose region/private group via guessable IDs.
- **Anti-cheat and abuse:** server-side receipt timestamps, score bounds/rate-of-change/statistical anomaly checks, device/account signals, replay detection and game-specific validation; rate limits per player/device/game server; bot/score-farm detection; quarantine/void workflow with evidence and appeal. An attacker can attempt to flood score writes, scrape leaderboards or inject false events; protect edge/quota and sign trusted submissions.
- **Client/score integrity:** don't trust client-reported score/time; validate with game server/session attestation, match result, replay logs or server-side simulation; use TLS/mutual auth. Anti-cheat decisions are auditable; avoid publishing banned-account lists or sensitive device identifiers unnecessarily.
- **Data protection:** encrypt in transit/at rest; PII minimization (player IDs, display names, region; avoid IP/device data in leaderboard data); retention per season/legal policy; DSAR deletion summarizes/removes profile/score history where permitted, preserves legally required award/audit records with documented legal basis. Access to raw score history/anti-cheat evidence restricted and audited; secrets in vault.
- **Integrity/audit:** immutable admin/audit logs for rule changes, voids/reinstatements, season snapshots/awards and rebuilds; snapshot checksums and award unique constraints. Protect against insider manipulation and disputed outcomes with evidence; periodic reconciliation of awards vs snapshot.
- **Compliance:** assume applicable privacy, consumer protection, accessibility and game/prize regulations; real-money prize/tournament rules may require legal/jurisdiction controls—label as org assumptions. Minors/age/regional policies and sanctioned regions may restrict boards/features; data residency may require regional boards/storage. Avoid implementing gambling/real-money features unless explicitly in scope.
- **Abuse and availability:** DDoS/bot protection at edge; rate-limit score/read APIs and friend lookups; avoid unbounded rank queries/scans; game-server credential rotation and revocation; monitor for scraping and cheating waves.

## 12. Observability & Operations

### SLIs, SLOs and alerts

- **Ingest:** accepted vs rejected/duplicate/quarantined rate; ack p95/p99; durable write latency/error; per-board write QPS; season-open/closed rejection counts. SLO 99.95% accepted valid events; alert on ingestion error budget, queue lag, duplicate spikes.
- **Board freshness:** apply/visibility lag p95/p99 (event→top-K visible), shard watermark/version skew, updater consumer lag, board rebuild progress. SLO p95 ≤2s; page on lag >5s for high-traffic boards.
- **Read:** top-N/rank/friend availability and p50/p95/p99; timeout/partial/approximate responses; shard fan-out count/tail latency; cache hit/snapshot age; friend lookup latency. SLO 99.99%; alert on p99 burn, hot shard, approximate-rate spike.
- **Correctness:** duplicate application rate, out-of-order/stale version rejections, rank/top-K invariant checks, snapshot cutoff/watermark validation, awards double-grant attempts, void propagation lag, board vs durable reconciliation mismatches. Page immediately on duplicate award/top-K inconsistency/board rebuild errors.
- **Anti-cheat/moderation:** quarantine volume, review queue age, false-positive support contacts, void/reinstate rate, score distribution anomalies; alert on abnormal cheat wave or mass void.

### Instrumentation and operations

- Trace ingestion `(event_id, board_id, player_id, match_id)` through edge/ingest/stream/apply/updater and reads `(top-N/rank/friend, snapshot_id, snapshot age, shards)`; never log raw auth tokens or unnecessary PII. Metrics labels bounded (board class, region, shard, endpoint, status, stale flag); per-board top-K for hottest boards separately, not unbounded labels.
- Dashboards: leaderboard freshness by board, shard load/hot keys, read latency/availability, snapshot aging, season countdown/locks, ingest duplicate/void rates, friend/group query latency, queue/consumer lag, award reconciliation. Runbooks cover hot board, failover, season-close failure/rollback, corrupt snapshot, cheat wave, cache stampede, regional aggregation.
- Deploy/rollout: schema and board-rule versions are additive/versioned; use shadow index/board for rule or rank-index changes, validate top-N/rank against sample, canary reads, then alias switch. Season close/rebuild jobs are idempotent with dry-run/checkpoints; never deploy schema/rule changes during a season unless explicitly safe.
- Capacity/game days: load test 2× peak for top-N/rank and season boundary; kill Redis shard, score DB primary, broker, region; verify no duplicate awards, correct stale indicators, rebuild convergence. Monitor Redis memory/fragmentation, DB replication lag, consumer lag, Kafka retention and snapshot storage.

## 13. Cost Optimization

- **Major drivers:** Redis/RAM for derived sorted-set shards and replicas (hot boards + headroom), score DB/event log storage and IO, Kafka/stream retention and replication, read-service CPU/fan-out, snapshot/object storage, cross-region replication/aggregation, observability logs/traces, anti-cheat compute.
- **Levers:** store durable scores compactly (integer minor units, protocol-efficient), tier event logs (7–30 days hot, archive 1–5 years with compression for disputes), keep top-K/position snapshots instead of full board copies, expire/archive old seasonal ZSETs after snapshot, shard/replicate only hot boards, use regional boards and event-driven caches; aggregate score submissions at game servers where rules allow (best-per-window) to cut write QPS; sample logs/traces while preserving audit/errors; batch friend/rank reads with bounded fan-out; compress/snapshot offline.
- **Trade-offs:** exact live rank over 100M players requires expensive fan-out/coordination; bounded-staleness snapshots and score-bucket indexes reduce cost at the price of freshness/complexity. Fewer replicas/snapshots save RAM but risk read SLO/hot-board overloading. Retaining long score/event history helps anti-cheat/disputes but costs; choose retention aligned with game/regulatory needs. A global board across regions increases replication/aggregation cost; regional boards are cheaper and often sufficient.
- **Cost guardrails:** per-board hotness/quota budgeting, cache hit/fan-out metrics, seasonal cleanup automation, retention review, headroom targets (~30% on hot shards), alerts on Redis memory growth/stranded keys. Don't cut durability, snapshots, audit or anti-cheat controls to save cost: wrong awards/cheating damage the game's economy and trust.

## 14. Scalability & Evolution

### At 10×

- 1B+ MAU / 10M concurrent and ~1M score writes/s peaks: boards are partitioned into cells/regions with many player-hash shards; top-N reads merge regional/shard top-K via hierarchical caches; rank queries use snapshot/score-bucket indexes instead of querying every shard. Score events are partitioned by board+player and the apply pipeline scales with Kafka partitions/durable store shards; season close is a distributed sharded snapshot with a global cutoff/watermark.
- Separate ingest, ranking, season-control and snapshot/replay services; give mega games/tenants dedicated clusters/cells; game-server-side pre-aggregation and rate shaping; friend/group boards get a dedicated group leaderboard service. Event log/analytics moves to a warehouse; live serving stores only current-season/hot boards.
- Anti-cheat/void waves become large-scale recompute jobs using shadow boards and parallel shard rebuilds. Cost/operability (hot boards, season boundaries, shard rebalancing) dominates; client/API contracts and rank/freshness semantics stay the same.

### At 100×

- Global games with hundreds-of-millions concurrent players: regional autonomous cells with local boards and a global ranking fabric that periodically merges top-K/aggregates rather than synchronously updating every score across regions. Exact global rank for every player becomes impractical in real time; the product must choose benefit tiers (cached rank, regional rank, periodic global snapshot) with explicit freshness. Final season snapshots are computed via deterministic global watermark/coordination or regional contributions, audited.
- Ranking indexes evolve to custom in-memory sorted structures/hardware or distributed order-statistics stores; ultra-hot score ranges use per-bucket sub-shards; top-K streams are precomputed and cached at edge. Writes are aggregated/pre-validated at game servers; ingests use durable event streaming plus incremental/snapshot materialization. Season controls become a multi-region workflow with locks/fencing and dispute/replay tooling.
- Cost optimization via tiering, retention, sampling, dedicated cells and data locality; multi-game/tenant isolation and privacy/residency rules. New modes (tournaments, real-money prizes, team/guild) add stateless/scoped board definitions and audit/award reversals without changing the core score/idempotency/rank contracts; anti-cheat and fraud become dedicated risk platforms with human appeal workflows.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 idempotent score ingest | Ingest API + durable score store/event log | Auth/validation, unique event + idempotency key, transactional outbox/stream | Duplicate/retry storms, DB failover | 100× duplicate submissions, two-shard replay; failover during ingest; no double apply |
| FR2 best/sum/latest aggregation | Durable player_score + apply worker | Conditional version/CAS update, deterministic board rule, ordering by server id/timestamp | Out-of-order/late/duplicate events, void | Property-based aggregation tests; replayed/out-of-order event corpus; compare derived vs source |
| FR3 top-N with pagination | Read service + sharded sorted sets + top cache | ZSET/rank index, shard top-K merge, snapshot-bound cursor, short-TTL cache | Hot board, shard timeout, cache stale | Top-N exactness vs reference in tests; pagination stability; shard fault injection |
| FR4 exact rank/percentile | Read service + rank index/score buckets/snapshot | Cross-shard count/merge or bucket cumulative counts; deterministic tie-break; snapshot/version | Fan-out timeout, rank approximation leak | Reference rank comparison on sample; tie-break tests; stale/partial indicator tests |
| FR5 friends/regional visibility | Read service + social/visibility service | Friend set injection, batched score lookup, ACL/block/region filters, group boards | Social service outage, privacy leak | Friend/private visibility matrix tests; cross-tenant/region tests; scale with max friend count |
| FR6 season close/awards | Season scheduler + durable score store/snapshot/award | Leader lease/fencing, cutoff watermark, immutable snapshot/checksum, unique award keys, new season key | Boundary late events, scheduler failover, duplicate award | Season boundary simulation/DST timezone tests; kill scheduler during close; award uniqueness/reconcile |
| FR7 anti-cheat corrections | Apply/admin + anti-cheat | Durable quarantine/void/reinstate events, recompute player score, derived index update/rebuild, award reversal | Cheat wave, false positive, stale snapshot | Inject cheating/all-void events; rebuild determinism; support/audit verification |
| FR8 admin/live-ops | Admin API + audit/control plane | RBAC/MFA/four-eyes, idempotent jobs, versioned board rules, dry-run/shadow rebuild | Operator error/bad rule deploy | Authz/audit tests, dry-run diff, rollback drill |
| NFR ingest/read availability+latency | Edge/gateway, stateless services, index replicas/snapshots | Rate limits, multi-AZ, timeouts, cache snapshot fallback, bounded fan-out | AZ failure, hot shard, season surge | Peak load at 150k reads/100k writes/s; p99 SLO dashboard; AZ failover game day |
| NFR consistency/freshness | Durable score store + apply/stream + snapshot watermarks | Idempotent/CAS updates, version/watermark, snapshot metadata, explicit stale indicator | Partition/updater lag, race at close | Freshness lag injection; top-K/rank vs reference; season cutoff watermark audit |
| NFR durability/DR | Replicated event/score DB, snapshots, backups, cross-region | Synchronous multi-AZ, event retention, cross-region standby/replay, unique award keys | Region loss, data corruption | Restore/rebuild RTO/RPO drill; checksum validation; award non-duplication test |
| NFR security/privacy | Auth/anti-cheat/visibility/audit/encryption | mTLS/scoped tokens/RBAC, score validation, PII minimization, retention/deletion, audit | Cheating, scraping, breach, insider edit | Pen-test, anti-cheat attack corpus, privacy/ACL test, audit/retention review |
| NFR observability/cost | Metrics/traces + snapshots/tiering | Per-board freshness/shard/cache SLO dashboards, idempotency/void alerts, cost/latency guardrails | Silent stale board, cost explosion | Chaos/freshness alerts, load/cost review, seasonal cleanup test |

## 16. Interview Follow-Up Questions

1. **How do you compute exact rank on a 100M-player board without querying every shard per request?**
   *Discussion:* player-hash shards require count-better across shards; score-bucket/order-statistics or top-K snapshots reduce fan-out, at cost of freshness/complexity. Rank is exact within a snapshot/version; periodic snapshots with watermarks, cache per-player rank if brief staleness acceptable. Explain tie-breaks and how voided scores remove from counts; distinguish product requirement for exact final season rank vs live approximate.

2. **A seasonal event starts at 00:00 and score traffic jumps to 100k/s on one global board. What breaks first?**
   *Discussion:* single ZSET key/node CPU+network, DB/outbox partitions, top-K/rank read fan-out, cache stampede, game SDK retries. Mitigate board pre-creation/warm caches, rate shaping/game-server aggregation, player-hash shards, read snapshots/caches, prioritized season-close/void track, dedicated cells; capacity/test for boundary. Avoid double counting via idempotency.

3. **A player retries a score, the stream redelivers, and an anti-cheat void arrives later. Explain the exact score transitions.**
   *Discussion:* event/idempotency uniqueness, monotonic player_score version/CAS, board rule best/sum, derived ZSET version guards, void correction selects next best/recompute, snapshot/invalidation, audit/awards. Show what happens if void is out of order or arrives after season close; event log replay.

4. **How do you guarantee a final season snapshot is exact when events are still flowing at the boundary?**
   *Discussion:* explicit season state machine/fencing lease, reject/route late writes after cutoff, checkpoint/watermark of accepted events, ensure apply pipeline catches up, snapshot from authoritative applied state; grace window policy for game server latency, idempotent snapshot/awards, post-close corrections/audit. Discuss clock/tz/DST and multiple regions.

5. **Why not just use one Redis sorted set per board? Where does it fail?**
   *Discussion:* memory is okay for some boards, but one key is one shard/single thread; mega updates/reads and fan-out dominate; top-K/rank queries can be expensive at 10M+ and 100k/s; sharding adds rank merge/bucket complexity. Explain migration path, read caching, and why durable source/rebuild matters on Redis failure.

6. **How do you design friend leaderboards for 100M players with average 500 friends?**
   *Discussion:* don't materialize per-friend sets; fetch friend IDs from social service (with visibility/block filtering), batch score lookups or intersect with board shards, sort/paginate bounded friend set; large guilds need group boards. Cache carefully per user/visibility; friend list privacy and friend-service outage/failover. Cost vs materialization.

7. **A cheat detector has a false positive and voids 50,000 players before a tournament ends. How do you recover?**
   *Discussion:* freeze automation/rollback policy, append reinstate corrections, recompute best scores/derived boards from durable events via shadow index, invalidate snapshots, hold/reverse awards via audited workflow, communicate/support, postmortem/thresholds. Need correction events/replay and exact audit/history; avoid manual ZADD/zset edits.

8. **How would the design change at 100×, and what product dispatchers would you add?**
   *Discussion:* regional/cell boards + global snapshot aggregation, exact global live rank becomes impractical; top-K streams/caches, score-bucket/order-statistics, dedicated mega-board services, event partition/sharding, season close distributed workflow, game-server aggregation, cost/retention; product states freshness tiers explicitly. Discuss awarding/dispute audit at global scale.
