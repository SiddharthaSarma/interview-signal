# Real-World Design: Distributed Job Scheduler & Workflow Engine

## 1. Problem Statement, Actors & Scope

A distributed job scheduler and workflow engine is the control plane that turns "run this later" into durable, observable execution. Products expose it as cron-like recurring schedules, one-off and delayed jobs, and multi-step DAG workflows (for example nightly settlement batches, order-fulfillment pipelines, and invoice reminders). The core promise is that a submitted trigger is never silently lost and that retries do not corrupt the business outcome, even while workers crash, clocks skew, and tenants compete for capacity.

This note designs a multi-tenant platform serving 50M executions/day across 1M recurring schedules and a 100k-worker fleet. The hard parts are durable timers at scale, worker liveness and fencing, and at-least-once delivery paired with idempotent effects. It cross-links [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md), [Distributed Systems](hld-distributed-systems.md), [CAP & Consistency](hld-cap-consistency.md), and [Security & Compliance](hld-security.md).

### Actors and stakeholders

- **Developers / tenant teams**: register schedules, submit one-off and delayed jobs, define workflow DAGs, and inspect run history.
- **Workflow owners**: own a DAG, its versions, SLAs, retries, and compensation behavior.
- **Platform scheduler / SRE**: operate shards, rebalance capacity, page on lag and DLQ growth, and manage incidents.
- **Workers**: pull leased executions, run business logic, heartbeat, and report outcomes. Workers are untrusted relative to tenant isolation.
- **Operations / admin**: pause or drain tenants, replay DLQ entries, force-cancel, and change quotas.
- **Downstream systems**: the business endpoints and event bus that executed work calls or publishes to.

### Core use cases

- CRUD a cron schedule; pause, resume, edit, delete; describe next fire times per timezone.
- Submit a one-off job now or with a delay; cancel it before it starts.
- Trigger a DAG workflow with dependencies; retry a failed task; compensate a partially completed workflow.
- Inspect status and history per job, schedule, workflow, and task; list runs with filters.
- Admin: inspect DLQ, replay a message, drain a tenant, raise quotas.

### In scope

- Schedule and job control plane, durable timer storage, and due-time materialization.
- Trigger delivery to workers with leases, heartbeats, retry/backoff, timeout, and DLQ.
- DAG orchestration: dependency resolution, fan-out, retries, saga compensation hooks.
- Multi-tenant quotas, fairness, auth, audit, observability, and cost controls.

### Out of scope

- Business logic inside jobs and tasks (workers own it; only the contract is defined).
- Full BPMN or low-code visual workflow UI.
- A distributed transaction coordinator; workflows use idempotent steps and sagas, cross-linked to [Messaging & Async](hld-messaging.md).
- General-purpose stream processing (windowed aggregations, stateful streaming).

### Assumptions and constraints

- **Assumption**: 50M executions/day, 1M active recurring schedules, 100k worker processes at peak fleet, peak 10k starts/s, payload up to 10KB, metadata ~1KB.
- **Assumption**: multi-tenant SaaS with per-tenant quotas; tenants are mutually untrusted.
- **Assumption**: deployment is active-active in two regions with one primary write region per shard.
- **Constraint**: cron must honor IANA timezones and DST; a wall-clock time may be skipped or repeated.
- **Constraint**: exactly-once delivery is impossible without idempotent effects, so the product guarantees at-least-once trigger delivery plus deduplicated effects where workers opt in.
- **Assumption**: 30-day hot retention for run history, 400-day audit retention, configurable per tenant.
- **Target**: scheduler lag p99 at most 2s, schedule-to-start p99 at most 5s under peak.

## 2. Functional Requirements

| ID | Priority | Requirement | Testable acceptance condition |
|---|---|---|---|
| FR1 | P0 | Tenants can create, update, pause, resume, and delete cron schedules in a named timezone; next fire times are computed correctly across DST. | Creating `0 2 * * *` in America/New_York yields the expected UTC instants for the next year, including skipped and repeated local times; pause suppresses fires within one scheduler tick. |
| FR2 | P0 | Tenants can submit one-off and delayed jobs with an optional execution deadline and priority; they can cancel before start. | A job submitted with `runAt = now + 60s` starts within target schedule-to-start p99; cancel before lease prevents any worker execution. |
| FR3 | P0 | Tenants can define, version, and trigger a DAG workflow; tasks run once their dependencies succeed; owners can cancel or retry. | A 100-task DAG with fan-out runs every task once per successful attempt; a declared dependency failure stops downstream tasks; cancellation stops new task starts within one tick. |
| FR4 | P0 | Failed executions retry under tenant-defined retry policy with backoff, timeout, and a DLQ after exhaustion. | Injected worker crash and transient downstream 503 both retry with no lost trigger; a poisoned payload reaches DLQ after max attempts with full attempt history. |
| FR5 | P0 | Job state and history (queued, leased, running, succeeded, failed, retrying, dead-lettered, canceled) are queryable with cursor pagination. | A run transitions through the allowed state machine; history returns at least the last 30 days within API latency target; page cursors are stable under concurrent inserts. |
| FR6 | P1 | Delivery is at-least-once and effects are deduplicated through caller-supplied idempotency keys with bounded dedup retention. | Two deliveries of the same run with the same effect key produce one business effect; dedup record expires per policy, documented as a bounded window. |
| FR7 | P1 | Lifecycle: deleting a schedule stops future fires; deleting a tenant hard-deletes or tombstones data per retention policy and stops all outstanding work. | Delete prevents any fire after a bounded one-tick window; tenant deletion revokes in-flight leases and purges data after TTL. |
| FR8 | P2 | Admin can inspect DLQ and replay selected entries; tenants can update a workflow definition without mutating running instances. | Replaying a DLQ entry creates a new attempt linked to the original run; running workflows pin the version they started with. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Control-plane API availability | 99.95% monthly | Tenants must manage schedules even during partial worker outages; read paths must survive regional degradation. |
| Availability | Trigger path availability | 99.9% of triggers materialized within SLO | At-least-once semantics rely on durable timer ownership; a missed materialization is a lost execution. |
| Trigger latency | Schedule-to-start p95 / p99 | 1s / 5s (peak) | Operators reason in seconds; a 10s p99 would stall minute-granularity schedules. |
| Throughput | Sustained starts / peak starts | 600/s sustained; ~5.8k/s ordinary peak; 10k/s burst target | Derived from 50M/day, a 10x ordinary peak factor, and explicit minute-boundary burst headroom. |
| Scalability | Scheduler shards and workers | Scale linearly by shard; support 100k workers | Must absorb 10x without re-architecture; sharding is the unit of horizontal scale. |
| Durability | Committed triggers lost | 0 (assumption: durable quorum storage) | A committed schedule or job must survive any single-node, AZ, and regional failover within RPO. |
| Consistency | Schedule to materialization | Eventual within SLO; duplicates allowed, losses not | At-least-once is the honest contract; exactly-once effects depend on idempotency. |
| Consistency | DAG dependency ordering | No task starts before all parents succeed | Correctness of workflows depends on causal ordering per run. |
| Security & privacy | Tenant cross-access | 0 unauthorized access in review and pen test | Multi-tenant isolation is a hard requirement; payloads may carry tenant secrets. |
| DR | RPO / RTO | RPO at most 60s; RTO at most 30 min for a regional loss | Replicate metadata and timers; region failover preserves committed work with bounded replay. |
| Observability | SLI coverage of critical paths | 100% of FRs have a metric, alert, or trace | Lag, retries, and DLQ growth must be detectable before tenants report them. |
| Cost | Cost per 1M executions | USD 1.50–3.00 platform cost excluding business compute | Managed scheduler cost must not dwarf worker compute; idle timers should be nearly free. |

## 4. Capacity Estimation

**Assumption — workload inputs**

- 50M executions/day across 1M active recurring schedules and one-off/delayed/workflow jobs: about 24M recurring fires at an average 1-hour interval, ~12M schedule-attached one-off runs, and the rest delayed, retry, and workflow-step executions.
- Ordinary peak planning factor 10x (~5.8k/s); schedule bursts (many schedules due in the same minute) raise the target ceiling to 10k starts/s.
- Average worker occupancy: 4 concurrent jobs, average execution 30s; 100k worker processes.
- Payload 10KB average; run metadata and task history ~1KB per execution after compression.
- 30-day hot history retention, 400-day audit retention; 12 one-off runs per active schedule per day on average.

**Derived — rates and sizes**

- Average execution rate: $50{,}000{,}000 / 86{,}400 \approx 580$ starts/s.
- Peak execution rate: ordinary 10x peak is ~5.8k starts/s; the explicit minute-boundary burst target is 10k/s ($\approx 17\times$ the daily average). Provision scheduler capacity for 15k starts/s headroom.
- Recurring baseline at 1-hour intervals: $1{,}000{,}000 / 3{,}600 \approx 278$ starts/s average; 12M one-offs/day add ~139/s. At the top of an hour, many schedules due together can create a burst, and the sharded scheduler must absorb a target burst of 10k/s (~17× the 580/s daily average). Therefore peak burst, not the daily average, sizes shards.
- Worker capacity: $100{,}000 \times 4 / 30 \approx 13{,}333$ starts/s sustained, which just covers peak 10k/s; headroom is thin, so autoscaling must add workers when lease wait exceeds SLO.
- Pending timers: over a 10-minute lookahead, recurring schedules contribute $1\text{M}/6 \approx 167$k occurrences and one-offs/delayed tasks contribute roughly another 150–200k; plan for ~350k pending timer rows in hot state. Sharded timer storage must serve sub-millisecond range scans.
- Metadata writes: 50M run rows/day plus state transitions (queued, leased, succeeded: ~4 transitions) $\approx 200$M writes/day, about 2,300 writes/s average, 20k+ writes/s peak. Partition run tables by tenant and time bucket.
- Payload storage: $50$M $\times 10$KB $\approx 500$GB/day; with 30-day hot retention, 15TB, and 400-day audit, 200TB. Payloads go to object storage; the queue stores a pointer, keeping broker volumes near 1KB messages.
- Heartbeats: 100k workers at one heartbeat per 15s $\approx 6{,}700$ writes/s; aggregate heartbeats per worker-group lease rather than per worker task to keep this bounded.
- One minute of scheduler outage at 10k/s backlog = 600k pending starts, ~6GB of queue messages; recovery must drain faster than arrival or backpressure kicks in.

**Derived — growth**

- 1-year (2x): 100M executions/day, 2M schedules, 20k/s peak; shard count roughly doubles.
- 5-year (5x): 250M executions/day, 5M schedules, 50k/s peak; per-tenant history storage and query load dominate, not trigger volume.
- Continuing yearly growth of 40–60% in executions is the planning assumption.

**Architectural implications**

- Peak burst 10k/s with sub-second timer precision requires sharded timer ownership, not one database cron table.
- 200M state writes/day makes run-history writes the dominant database load; write-amplify them in batches and move reads to replicas or a search store.
- Storing 500GB/day of payloads in the queue is infeasible; payloads belong in a blob store and timers hold references.
- 100k-worker heartbeat traffic must be aggregated and leased, or the lease table becomes a write hot spot.
- Thin worker headroom at peak means queueing/backpressure policy and fair scheduling are correctness features, not optimizations.

## 5. API Design

All endpoints require OAuth2/JWT bearer auth with a tenant claim and scoped roles (`job:read`, `job:write`, `workflow:admin`, `admin:replay`). Writes accept `Idempotency-Key`; lists use cursor pagination (`pageSize`, `pageToken`). API version is in the path; breaking changes ship under `/v2`.

| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/v1/schedules` | Create cron schedule | `job:write` |
| GET | `/v1/schedules/{id}` | Read definition and next fire times | `job:read` |
| PATCH | `/v1/schedules/{id}` | Update cron, timezone, retry policy | `job:write` |
| DELETE | `/v1/schedules/{id}` | Delete and stop future fires | `job:write` |
| POST | `/v1/schedules/{id}/pause` | Pause firing | `job:write` |
| POST | `/v1/schedules/{id}/resume` | Resume firing | `job:write` |
| POST | `/v1/jobs` | Run one-off or delayed job | `job:write` |
| GET | `/v1/jobs/{id}` | Status and summary | `job:read` |
| POST | `/v1/jobs/{id}/cancel` | Cancel before lease | `job:write` |
| GET | `/v1/runs` | List executions with filters | `job:read` |
| POST | `/v1/workflows` | Create workflow definition (new version) | `workflow:admin` |
| POST | `/v1/workflows/{id}/runs` | Trigger a DAG run | `job:write` |
| GET | `/v1/workflow-runs/{id}` | DAG run status and task graph | `job:read` |
| POST | `/v1/workflow-runs/{id}/cancel` | Cancel DAG run | `job:write` |
| POST | `/v1/dlq/{id}/replay` | Replay dead-lettered run | `admin:replay` |
| GET | `/v1/dlq` | List dead-letter entries | `job:read` |

Create schedule request:

```http
POST /v1/schedules
Authorization: Bearer <token>
Idempotency-Key: sched-7f3a-001
Content-Type: application/json

{
  "name": "nightly-settlement",
  "cron": "0 2 * * *",
  "timezone": "America/New_York",
  "payloadRef": "blob://tenant-123/settlement-payload-v4",
  "retry": { "maxAttempts": 5, "backoff": { "baseSeconds": 30, "maxSeconds": 1800 } },
  "timeoutSeconds": 600
}
```

Response `201 Created` returns the schedule id plus the next three fire times in UTC. Submitting a run:

```json
{
  "scheduleId": "sch_01J...",
  "runAt": "2026-06-01T19:02:00Z",
  "priority": 7,
  "payloadRef": "blob://...",
  "idempotencyKey": "invoice-991",
  "correlationId": "req_abc123"
}
```

List runs:

```http
GET /v1/runs?status=dead_letter&from=2026-05-01T00:00:00Z&pageSize=100&pageToken=eyJ0...
Authorization: Bearer <token>
```

```json
{
  "items": [
    { "runId": "run_01J...", "scheduleId": "sch_01J...", "state": "dead_letter",
      "attempts": 5, "lastError": "DOWNSTREAM_TIMEOUT", "startedAt": "2026-06-01T19:02:03Z" }
  ],
  "nextPageToken": "eyJ0..."
}
```

Error contract (problem `code` plus `requestId`): `400 VALIDATION_ERROR` (bad cron or timezone), `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND` (use tenant-scoped lookup so cross-tenant ids do not leak), `409 IDEMPOTENCY_REPLAY` (returns the original result), `422 UNPROCESSABLE_SCHEDULE` (cron outside allowed frequency), `429 RATE_LIMITED` with `Retry-After` for tenant quota exhaustion, `503 OVERLOADED` for platform backpressure. Idempotency keys are retained 24h per tenant endpoint tuple; duplicate writes return the original response instead of creating another schedule.

## 6. Data Model

The metadata store is a sharded, replicated relational database (Postgres or equivalent), chosen for transactional schedule/run/outbox updates. Timers are stored in a separately sharded time-indexed table, then queued as durable messages. Payloads live in object storage, referenced by immutable URI.

```sql
CREATE TABLE schedules (
  schedule_id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  name TEXT NOT NULL,
  cron TEXT NOT NULL,
  timezone TEXT NOT NULL,
  state TEXT NOT NULL,          -- active | paused | deleted
  retry JSONB NOT NULL,
  payload_ref TEXT NOT NULL,
  version BIGINT NOT NULL,
  next_fire_at TIMESTAMPTZ,      -- advisory only; timer table is authoritative
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX ON schedules (tenant_id, state, updated_at DESC);

CREATE TABLE timers (
  shard_id SMALLINT NOT NULL,
  due_epoch_ms BIGINT NOT NULL,
  timer_id UUID NOT NULL,
  tenant_id UUID NOT NULL,
  kind TEXT NOT NULL,            -- schedule_fire | run_at | workflow_timer
  target_id UUID NOT NULL,
  state TEXT NOT NULL,           -- pending | leased | fired | canceled
  leased_by TEXT,
  lease_expires_at TIMESTAMPTZ,
  PRIMARY KEY (shard_id, due_epoch_ms, timer_id)
);

CREATE TABLE run_executions (
  tenant_id UUID NOT NULL,
  run_id UUID NOT NULL,
  kind TEXT NOT NULL,            -- job | task
  workflow_run_id UUID,
  state TEXT NOT NULL,           -- queued | leased | running | retrying | succeeded | failed | dead_letter | canceled
  attempt INT NOT NULL DEFAULT 0,
  scheduled_for TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  lease_owner TEXT,
  fencing_token BIGINT,
  idempotency_key TEXT,
  payload_ref TEXT,
  last_error JSONB,
  PRIMARY KEY ((tenant_id, run_id), scheduled_for)
);
CREATE INDEX ON run_executions (tenant_id, state, scheduled_for DESC);

CREATE TABLE workflow_definitions (
  workflow_id UUID NOT NULL,
  tenant_id UUID NOT NULL,
  version INT NOT NULL,
  dag JSONB NOT NULL,            -- nodes, edges, retry/timeout/compensation per node
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (workflow_id, version)
);

CREATE TABLE workflow_runs (
  tenant_id UUID NOT NULL,
  workflow_run_id UUID NOT NULL,
  workflow_id UUID NOT NULL,
  version INT NOT NULL,
  state TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY ((tenant_id, workflow_run_id))
);

CREATE TABLE worker_leases (
  lease_id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  worker_id TEXT NOT NULL,
  run_id UUID NOT NULL,
  fencing_token BIGINT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  heartbeat_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX ON worker_leases (expires_at);
-- Partitioned by lease_epoch bucket; expired leases scanned from in-memory wheel.

CREATE TABLE dedup_effects (
  tenant_id UUID NOT NULL,
  effect_key TEXT NOT NULL,
  run_id UUID NOT NULL,
  result JSONB,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, effect_key)
);

CREATE TABLE outbox (
  tenant_id UUID NOT NULL,
  outbox_id UUID NOT NULL,
  aggregate_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  published_at TIMESTAMPTZ,
  PRIMARY KEY ((tenant_id, outbox_id))
);

CREATE TABLE dlq (
  tenant_id UUID NOT NULL,
  dlq_id UUID NOT NULL,
  run_id UUID NOT NULL,
  attempts INT NOT NULL,
  reason TEXT NOT NULL,
  payload_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  state TEXT NOT NULL            -- open | replayed | dropped
);
```

**Sharding and replication.** Schedules, run executions, workflow definitions, outbox, and DLQ are sharded by hash of `tenant_id` (co-locating tenant metadata); run tables use composite partition key `(tenant_id, run_id)` with time-bucket clustering for scans. Timers are sharded by hash of `(schedule_id)` or run id modulo 256, so all future occurrences of a schedule land on the same timer shard and a shard is owned by one scheduler leader at a time. Each shard is replicated synchronously within its write region (quorum commit) and asynchronously cross-region for DR. Workers' leases are ephemeral and need only local-region linearizability; they are rebuilt from timers and run state after failover.

**Lifecycle.** Run history moves to cold object storage after 30 days and is deleted after tenant retention (400 days default). Outbox rows are archived after 7 days once published. Timers are deleted or compacted after firing. DLQ entries are retained 30 days or until resolved. Tenant deletion is a soft delete for 72h followed by hard-delete of rows and payload blobs; in-flight leases are revoked.

**Schema evolution.** All JSONB fields carry a `schemaVersion`; changes are additive with defaults. A dual-write/dual-read window covers renames; the DAG JSONB gets a versioned parser accepting old shapes. Index builds are online and backfilled per shard. Immutable payload references mean re-processing old runs does not need schema migration of payload content.

**Consistency.** Schedule CRUD is strongly consistent in its tenant's shard (read-your-writes via the primary). Timer membership and run state transitions are strongly consistent per run through compare-and-set on `(run_id, state, version)`. Cross-shard workflow task fan-out is eventually consistent via the outbox/event bus, with per-run ordering guaranteed by a run-scoped sequence number. History reads are served from replicas and may lag by seconds; API responses mark `observedAt` so clients can tell. This follows the [CAP & Consistency](hld-cap-consistency.md) trade-off: availability and partition tolerance on the trigger path, with bounded staleness on read-only history.

## 7. High-Level Architecture

```mermaid
flowchart TB
    Tenant["Tenant API clients"] -->|"HTTPS sync"| GW["API gateway / auth"]
    GW -->|"sync"| CP["Schedule & workflow control plane"]
    CP -->|"sync quorum write"| Meta["Metadata DB sharded replicas"]
    CP -->|"sync write"| Timer["Durable timer store sharded"]
    CP -->|"async outbox"| Outbox["Outbox relay"]
    Outbox -->|"async"| Bus["Event bus / job queue"]
    Timer -->|"due range poll"| Sched["Scheduler shards / leaders"]
    Sched -->|"lease due timers"| Timer
    Sched -->|"async enqueue"| Queue["Job queue with priority lanes"]
    Queue -->|"pull lease"| Workers["Worker pool 100k"]
    Workers -->|"heartbeat sync"| Lease["Lease & heartbeat service"]
    Lease -->|"fencing tokens"| Meta
    Workers -->|"results async"| Meta
    Workers -->|"effect dedup"| Dedup["Idempotency / effect store"]
    Workers -->|"payload get"| Blob["Object storage payloads"]
    Sched -->|"trigger DAG steps"| WF["Workflow orchestrator"]
    WF -->|"task scheduling"| Queue
    WF -->|"state sync"| Meta
    CP -->|"async events"| Bus
    Bus -->|"async"| Obs["Observability pipeline"]
    Bus -->|"async"| DLQ["DLQ + replay"]
    Admin["Admin / SRE console"] -->|"sync"| CP
    Sched -->|"async metrics"| Obs
    Workers -->|"async metrics"| Obs
```

| Component | Responsibility |
|---|---|
| API gateway / auth | Terminate TLS, verify JWT and scopes, enforce rate limits, route to control plane. |
| Control plane | CRUD schedules, workflow definitions, validates cron/timezone, writes schedules and initial timers, reads history. |
| Metadata DB | Durable system of record for schedules, run states, workflow definitions, outbox, DLQ, dedup. |
| Durable timer store | Time-indexed sharded store of pending timers; range scans by due time; lease metadata. |
| Scheduler shards / leaders | Per-timer-shard leaders that lease due timers and enqueue runs; partition ownership via leader election. |
| Job queue | Durable, partitioned queue with priority lanes, tenant fair scheduling, retention and replay. |
| Worker pool | Stateless executors pulling leases, running jobs, heartbeating, reporting outcomes. |
| Lease & heartbeat service | Grants worker leases, monitors heartbeats, increments fencing tokens, expels expired owners. |
| Workflow orchestrator | DAG state machine: resolves dependencies, schedules ready tasks, handles retries and saga compensation. |
| Outbox / event bus | Publishes state change events reliably; fans out to observability, notifications, and DLQ. |
| Object storage | Immutable 10KB payloads and large run logs; referenced by handles. |
| DLQ + admin | Stores exhausted runs, supports inspection and replay. |
| Observability | Metrics, logs, traces, lag dashboards, alerting. |

**Read/write flows (happy path, numbered).**

1. A tenant calls `POST /v1/jobs` with a `runAt`; gateway authenticates and forwards synchronously.
2. Control plane validates, writes the run row and a timer within one tenant-shard transaction, commits to a quorum, and returns `202` with `runId`. This is synchronous.
3. The timer store is polled by its scheduler shard leader over the due-time range. The leader leases the timer with a fencing token (asynchronous internally).
4. The scheduler enqueues a queue message carrying `runId`, payload reference, priority, and fencing token. This hop is asynchronous.
5. A worker pulls the message, calls the lease service, receives a lease and token, fetches the payload, and executes. Heartbeats are synchronous; business execution may be synchronous internally.
6. The worker commits the outcome with the fencing token to the metadata DB and dedup store. If the token is stale, the commit is rejected and the worker aborts.
7. The outbox relay publishes `run.completed` to the event bus, which feeds observability and tenant notifications asynchronously.

**Slow/failure path.** If the worker crashes mid-execution, no heartbeat arrives; after lease expiry the lease service increments the fencing token and requeues the message. The new worker can safely commit because the old token is stale. If attempts exhaust, the run moves to DLQ and the outbox emits `run.dead_lettered`, which pages SRE above threshold.

**Workflow flow.** A workflow run writes its first ready tasks as run rows and timers; on task completion the orchestrator advances the DAG and schedules dependents. Task transition events travel through the event bus for decoupling; the orchestrator's state write is transactional with an outbox row so no DAG transition is lost.

Storage choices: metadata DB for strong per-run consistency; timer store for cheap ordered due scans; message queue for elastic worker consumption and replay; object storage for payload size and cheap retention. These map to the [Databases & Storage](hld-databases.md) and [Messaging & Async](hld-messaging.md) fundamentals.

## 8. Component Deep Dives

### 8.1 Scheduling at Scale: Sharded Durable Timers with Leased Ownership

A single timer table scanned globally cannot serve 1M schedules and 10k/s bursts. The timer store is split into 256 shards by hash of `schedule_id` (stable per schedule so its occurrences are ordered on one shard) or by run id for one-offs. Each shard is owned by exactly one scheduler leader, elected through the metadata store's lease/compare-and-set, with a lease TTL of 10s and heartbeats every 3s. The leader maintains an in-memory hierarchical timing wheel (seconds/minutes/hours buckets) rebuilt from the durable shard on startup; it scans the durable table only for the due horizon (for example next 10 minutes) and keeps near-term entries in memory.

- **Mechanics**: each tick (1s), the leader pops due entries from the wheel, increments each timer's leased epoch, and writes them to the queue in batches; tombstones mark fired timers so duplicate polls are harmless. It materializes the next occurrence of a recurring schedule by writing the next timer before acknowledging the current one, so a crash only repeats work, never drops it.
- **Partition ownership**: if a shard has no leader (lease expired), standby schedulers compete to acquire it; the new leader resumes from durable timers. A stale leader still enqueuing is stopped by fencing tokens validated at the run-state commit and by a monotonically increasing owner epoch on timers.
- **Rebalance**: adding shards moves schedules only at their next materialization (new timer rows land on the new shard); no history migration is needed. This is the key choice that makes scale-out cheap.
- **Alternatives**: a cron table scanned by a single process (simplicity, but blows past 1M rows and peak bursts); a single global timing wheel (low latency, but it does not survive a node loss or scale horizontally). The sharded durable timer with per-shard wheels wins at this scale.

### 8.2 At-Least-Once Execution: Leases, Retries, Timeouts, and DLQ

Exactly-once execution does not exist across a network; the platform promises at-least-once trigger delivery and offers idempotent effects.

- **Lease lifecycle**: a message becomes visible, a worker acquires a lease (for example 60s) with a fencing token. The lease is renewed while execution runs; a missing renewal means revocation. Expired leases are scanned from an in-memory lease wheel rather than a full table scan.
- **Retry policy**: per-run `maxAttempts`, exponential backoff with jitter (`base * 2^attempt`, capped), per-attempt timeout enforced by the lease service and worker abort. The retry timer is durable in the timer store so a retry is not lost if the scheduler restarts; requeue uses the same run id and increments attempts.
- **Idempotency**: workers pass `idempotencyKey` to their effect store; the dedup table is keyed `(tenant_id, effect_key)` with a conditional insert and stores the result. Duplicate attempts return the stored result without re-executing. This is a bounded guarantee: dedup entries expire (for example 7 days), and tenants whose effects must be deduplicated longer must make downstream writes idempotent via natural keys. Alternative: a full transactional inbox per tenant is stronger but adds cost and coupling; it is the right choice where effects are monetary.
- **DLQ**: when attempts exhaust, the run transitions to `dead_letter` atomically with a DLQ insert. Replay creates a new attempt chain linked to the original, never resets fencing tokens in place. A poison message that crashes workers is detected by the same crash count and quarantined after one diagnostic attempt so it does not starve a lane.
- **Timeout**: end-to-end workflow timeout (for example 24h) and per-task timeout are separate; exceeding the workflow timeout cancels the run and marks unfinished tasks `canceled`, not `failed`, to keep the state machine truthful.

### 8.3 Workflow DAGs: Orchestration, Versioning, and Saga Compensation

Orchestration (a central coordinator advances the DAG) is chosen over choreography (services react to each other's events) because tenants need a single observable run status, dependency gating, and cross-service cancellation. Choreography is better for loosely coupled event-driven integrations with no central owner and is still used inside steps to notify external systems.

- **DAG state machine**: every task has states queued/leased/running/retrying/succeeded/failed/canceled. Readiness is computed from parents; fan-out writes child task rows and timers in one transaction per parent completion batch. A run pins the workflow definition version at trigger time so a mid-flight edit affects only new runs.
- **Ordering**: per-run sequence numbers and transactionally written outbox rows ensure each parent-success event is processed once for readiness derivation; idempotent transition guards make duplicate events harmless.
- **Failure**: a failed task with retries exhausted fails the run unless the owner declared a partial-failure or continue-on-error policy. Cancel takes effect for new task starts; in-flight tasks are signaled via lease revocation, and their workers' commits are fenced.
- **Sagas**: for multi-step workflows with cross-service side effects, each task declares a compensation task. When a later step fails terminally, the orchestrator invokes compensations in reverse completion order; both forward and compensation steps must be idempotent. This cannot give atomicity across services; it gives eventual consistency with a durable compensation record and is cross-linked to the payment-ledger discussion in [Design a Payment Ledger](hld-design-payment-ledger.md). A distributed transaction coordinator is out of scope; 2PC across tenant services is rejected for availability and coupling reasons.
- **Alternatives**: sidecar/worker-driven state machines (less central logic but hard to inspect end-to-end); choreography with an event bus (decoupled, but no single status and cancellation becomes best-effort). Orchestration wins for tenant-visible DAG semantics.

### 8.4 Multi-Tenant Fairness, Priority, Backpressure, and Time

Fairness and time correctness are where a scheduler fails tenants rather than systems.

- **Quotas and fairness**: each tenant gets a token-bucket rate for submissions and concurrent executions, plus priority classes. Lanes are ordered by priority and weighted round-robin within a class across tenants, so a tenant at 100% of its quota cannot consume more than its fair share of shared workers. Enforcement happens both at the scheduler enqueue step (rate acceptance) and at the queue consumer (lease filtering by tenant concurrency). **Under overload** the scheduler sheds low-priority lanes and applies backpressure to submissions with `429`; it never drops accepted timers.
- **Priority inversion**: strict priority can starve low priority under constant load; the design reserves a minimum share per priority class and ages low-priority messages after a wait threshold. Workers serve higher priority first but preemption is not attempted; instead, tenant concurrency caps bound the blast radius.
- **Cron and timezones**: cron expressions are evaluated in the schedule's IANA timezone by a DST-aware library. For a skipped local time (spring forward), the policy is configurable per schedule: skip, or run at the first valid minute after. For a repeated local time (fall back), the policy is configurable: run once or twice. The next fire time is computed as an instant and then converted back to local time, so 02:00 on a DST transition day is never ambiguous in storage. UTC storage plus the tenant's timezone display is mandatory; mobile or client timezone is never used. Timezone database updates (for example political rule changes) are detected by comparing tzdata versions; affected schedules are recomputed and the API surfaces `nextFireTimes` for review. Clock skew between hosts is bounded by NTP; due-time comparison uses the timer store's lease owner clock plus a skew guard (fire no earlier than due minus max skew, and never later than due plus SLO by using a monotonic elapsed clock for ticks).
- **Backpressure**: queue lag is the primary signal. The scheduler throttles trigger materialization by per-shard token budgets when the queue's consumer lag crosses a high watermark; since timers are durable, delay is recoverable. Worker-side poll intervals back off under queue emptiness to save capacity; on overload, the API rejects new submissions rather than accepting work it cannot start within SLA.
- **Alternatives**: global FIFO achieves no starvation at the cost of head-of-line blocking across tenants; strict per-tenant queues isolate but fragment worker utilization. Weighted fair queuing with per-class reserved capacity balances both.

### 8.5 Worker Failure Detection, Fencing, and Poison Messages

Liveness must distinguish a dead worker from a slow one without killing useful work.

- **Heartbeats**: workers heartbeat at a fixed cadence for their lease set, not one write per execution; the lease service batches and tracks lease validity in memory. The lease TTL is at least three heartbeat intervals. Expiry is detected by a lease wheel scan, then verified against the worker's last heartbeat timestamp in storage.
- **Fencing**: every lease carries a monotonic token. State writes compare `fencing_token` using conditional updates; a worker whose lease was reclaimed cannot commit. This prevents the split-brain case where a slow-but-alive worker and its replacement both finish and both write.
- **Graceful drain**: on deploy or autoscale-down, workers stop pulling, finish in-flight tasks within a grace period, flush results, and release leases. Forced termination relies on expiry and replay.
- **Slow vs dead**: per-attempt timeout is enforced independently of heartbeats; a worker that heartbeats but never finishes is timed out by the scheduler. Heartbeat-only failure triggers graceful revocation, not immediate kill.
- **Poison detection**: repeated crash-on-start loops are counted separately from business failures; after a small crash threshold the message goes to DLQ with a quarantine label.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Durable timer storage | Sharded timer store with per-shard durable timing wheel | Single scanned cron table or in-memory wheel | Handles 1M schedules and 10k/s bursts, resumes after crash; costs more operational complexity than one table. |
| Delivery guarantee | At-least-once triggers + idempotent effect dedup | Exactly-once execution via transactions | No network-wide exactly-once possible; idempotent effects bound duplication at the cost of worker participation. |
| Workflow coordination | Central orchestration with versioned DAGs and sagas | Choreography via events | Single status/cancellation and dependency gating; choreography scales better for cross-org integrations without an owner. |
| Worker liveness | Heartbeats + leases + fencing tokens | Distributed lock per job | Fencing prevents stale commits; locks alone can fail under partitions and add latency. |
| Fairness | Weighted fair queuing with per-class reserved shares and tenant concurrency caps | Global FIFO or strict per-tenant queues | Bounds noisy-neighbor impact while preserving utilization; FIFO head-of-line blocks, per-tenant queues fragment capacity. |
| Cron time semantics | IANA timezone with explicit DST skip/duplicate policy | Fixed UTC offsets or server local time | Correct across political and DST changes; requires tzdata update handling and per-schedule policy. |
| Payload handling | Immutable blob references in queue messages | Inline payloads in queue | Keeps queue volume ~1KB/message; adds one object fetch per run and lifecycle to manage. |

## 9. Distributed Systems Considerations

- **Leader election and leases**: each timer shard and workflow partition is owned by one elected scheduler through time-bounded leases in the metadata store (compare-and-set with term). The concrete failure prevented is two schedulers firing the same schedule concurrently (double materialization). Leases are re-acquired after failover; safety does not rely on clocks, only on fencing tokens at commit time.
- **Fencing tokens**: monotonic per-shard and per-lease tokens are checked on every timer claim and run-state write. This prevents the stale-leader or stale-worker split brain during network partitions. Tokens are persisted, not derived from local time.
- **Message delivery and ordering**: the queue is at-least-once with duplicate delivery; per-run ordering is enforced by run state guards and sequence numbers, not by broker ordering. Ordering matters for DAG readiness and compensation; a duplicate parent-success event must be a no-op. Queue consumers are idempotent.
- **Idempotency**: two layers — control-plane request idempotency keys (prevents duplicate schedule creation) and effect idempotency at workers (prevents duplicate business effects). Dedup windows are explicit and bounded. This is the only way to approximate exactly-once effects, consistent with [Messaging & Async](hld-messaging.md).
- **Backpressure and retry storms**: exponential backoff with jitter, per-tenant retry budgets, and a circuit breaker on downstream systems when error rates spike. Retries are scheduled as durable timers, not tight loops; retry storms are capped by budget exhaustion and by the priority lane. The scheduler also rate-limits own trigger writes during recovery.
- **Clock skew**: all persistent time is UTC; due-time comparison tolerates bounded skew; recurring schedules use instant arithmetic over the tzdata database; timer wheel ticks use monotonic clocks. Timezone rule changes are handled as data updates rather than code deploys.
- **Partition rebalancing**: shard ownership moves via lease expiry; a rebalancing scheduler only claims a shard after commit of the previous owner is fenced. Schedules are not moved mid-flight; new timers land according to current shard mapping so rebalancing is gradual.
- **CAP/PACELC**: the trigger path favors availability and partition tolerance over strong cross-shard consistency (duplicates possible, losses not). A single run's state machine and its outbox row are transactionally consistent (strong per-entity). History reads are eventually consistent within seconds. This is a deliberate bounded consistency contract, discussed in [CAP & Consistency](hld-cap-consistency.md).
- **Exactly-once effects**: never claimed globally. Guaranteed: no lost committed triggers, at-least-once attempts, fencing prevents stale writes, and dedup provides at-most-once effect execution within the dedup window. Outside the window, downstream idempotency must carry the guarantee.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| Scheduler node crash | Lease heartbeat miss; shard unowned alert | Fires on that shard delayed | Standby leader takes shard after 10s; other shards unaffected | New leader rebuilds wheel from durable timers and scans due window | At-least-once: a fired-but-unacknowledged timer may enqueue twice; run state dedup absorbs it. |
| Metadata DB primary failure | Write errors, failover health checks, replication lag | Control-plane writes briefly fail; reads continue | Writes rejected with `503`, reads from replica; scheduler buffers timer claims | Automatic failover in region; queued timers replayed from durable store | Text: some writes acknowledged before failure may require idempotent client retry; read replicas may lag. |
| Timer store node/partition loss | Server errors, quorum loss, shard unavailable | Due timers for affected shards delayed | Shards unavailable until quorum restored; no silent fire | Recover from replicas; leader election per shard; scan due timers | Duplicate materialization possible; fencing token makes state transition idempotent. |
| Cache failure (tenant quota, scheduling metadata) | Cache miss/error rate, latency spike | Higher API latency, possibly stale quota display | Fail open for reads, fail closed for quota-dependent acceptance by falling back to DB | Warm from DB; rate limiter degrades to DB-backed token buckets | Temporary over-acceptance possible if cache-based limits fail open; DB path is authoritative. |
| Queue outage or partition | Producer/consumer errors, lag metrics | Runs queued but not started | Scheduler holds leases and retries enqueue with backoff; timers remain durable | Replay from queue persistence or re-materialize from timers | At-least-once; ordering across runs not guaranteed during replay. |
| Worker crash or hang | Missed heartbeat, lease expiry, timeout | Individual run delayed then retried | Lease reclaimed and requeued after TTL; slow worker allowed until timeout | Retry from last checkpoint if task is checkpointed, else from start; idempotency protects effects | Duplicate execution attempts may occur; stale commits fenced. |
| Network partition between workers and control plane | Heartbeat failures, commit errors, lease expiry | Workers lose leases while still running | Workers stop committing and abort; scheduling continues for reachable workers | Leases expire and jobs reassigned; partitioned worker rejoins and must not commit | Old worker's results may be discarded; business effects need idempotency. |
| Availability-zone failure | Node/zone health, quorum loss alerts | Latency and some shards degrade | Multi-AZ quorum keeps writes available if majority survives; single-AZ shards stop | Replica promotion; rebalance scheduler leaders to surviving zones | In-flight executions on lost workers retried; possible duplicate effects within dedup window. |
| Regional outage | Region health, cross-region lag | Affected region's tenants delayed; other region unaffected | Traffic fails over to secondary for reads/control; triggers resume from replicated timers | Promote secondary with RPO at most 60s; replay outbox; reconcile timers against runs | Bounded data loss of up to 60s for latest writes; duplicate triggers after promotion are deduped. |
| Data corruption or bad deploy | Checksum alerts, inconsistent state reports, canary errors | Wrong DAG advancement or missing runs | Roll back deploy; pause affected scheduler shards; run reconcile job | Reconcile from immutable timers, outbox, and run logs; replay from DLQ; restore backups for state | Reconciliation restores convergence, not necessarily original attempt count; duplicate external calls possible. |
| Clock skew / timezone rule change | NTP drift monitors, tzdata version diff, schedule fire-time drift | Fires early/late or at wrong local time | Skew guard widens due window; affected schedules flagged for recompute | Recompute next fire times for affected schedules; notify owners; reissue missed fires under policy | Local-time semantics during DST gaps are tenant-policy dependent; document skip/duplicate behavior. |

## 11. Security & Compliance

- **AuthN/authZ**: OAuth2/JWT with short-lived access tokens, tenant claim, and scopes per endpoint. Every query is filtered by tenant; object ids are tenant-scoped to prevent enumeration. Admin/ops roles require strong auth (SSO + MFA) and break-glass is audited. Worker authentication uses mutually authenticated service identities scoped to a single tenant and lease, with no long-lived shared secrets.
- **Tenant isolation**: separate namespace per tenant in queue topics or message attributes plus consumer-side filtering; quota enforcement prevents cross-tenant resource starvation. Worker sandboxing (containers with resource limits, no host mounts, read-only filesystem, constrained network egress) limits the impact of malicious job code. Dynamic code submission by tenants is treated as untrusted and only runs in isolated workers, never in the control plane.
- **Secrets and payloads**: secrets are stored in a KMS-backed secret manager and injected as references resolved short-lived at execution time, not embedded in schedule rows or logs. Payloads are encrypted at rest (SSE-KMS per tenant) and in transit (TLS). Payload access is signed, time-limited, and scoped to the lease; workers get read access to their run's payload only.
- **Audit**: append-only audit log of schedule CRUD, pause/resume, delete, quota changes, DLQ replay, and admin impersonation, retained 400 days by default. Audit entries include actor, tenant, resource, and request id, and are immutable and exported to a separate sink.
- **PII and retention**: payloads and logs can contain PII; retention is per-tenant configurable, with field-level redaction in run summaries and no payload bodies in logs by default. Deletion requests remove payload blobs and mark audit records with a reference-only tombstone under the tenant's legal basis. Compliance regimes (SOC 2, GDPR, HIPAA) are organizational requirements to be determined, not asserted by this design; the controls above support them.
- **Abuse controls**: per-tenant submission rate limits, cron frequency limits, payload size caps, and detection of schedule floods or high-frequency retry patterns. Anomalous tenants can be throttled or suspended without affecting others.

## 12. Observability & Operations

- **SLIs/SLOs**: scheduler lag (due timer to enqueue) p99 at most 2s; schedule-to-start p95 at most 1s, p99 at most 5s; execution success ratio at least 99.9% excluding tenant failures; lease expiry rate below 0.5% of runs; retry rate and DLQ growth as health signals; queue age p99. Error budget is 0.1% monthly for the trigger SLO; burn-rate alerts fire at 14.4x for 1h and 6x for 6h.
- **Metrics**: per-shard counters for timers due, fired, leased, duplicated, and failed; per-tenant rate-limited counts; worker lease counts; queue depth by lane and tenant; retry and DLQ counts by reason; DAG task transition counts; scheduler leader changes. High-cardinality dimensions (run id, request id) are confined to logs and traces, never metric labels; tenant labels are aggregated to top-K to bound cardinality.
- **Logs and traces**: structured logs with `requestId`, `tenantId`, `runId`, `attempt`, `shardId`, `fencingToken`, and `correlationId`; payloads and secret values are never logged. OpenTelemetry traces span API → timer → queue → worker → downstream, with run id as span attribute. Sampling: 100% of failures and 1–5% of successes, tail-based.
- **Dashboards and alerts**: shard lag heatmap, due-versus-fired rate, worker fleet utilization and lease expiry, queue age percentiles, DLQ trend, retry storm indicator, cron DST transition calendar. Alerts: scheduler lag p99 above 10s for 5m, any shard unowned above 30s, DLQ growth above threshold per 15m, lease expiry above 1%, queue age above SLO, regional replication lag above RPO.
- **Runbooks**: failover a shard, pause a tenant, replay DLQ, reconcile timers versus runs, rollback a scheduler deploy, reset tzdata and recompute schedules. Deploys are canary per shard with automatic rollback on lag/error deltas; feature flags gate new retry and fairness behavior per tenant. Capacity headroom checks daily (shards at >70% due capacity, worker utilization >80% under peak) and a quarterly game day for region failover.

## 13. Cost Optimization

- **Cost drivers**: worker compute is typically 80–90% of total spend at 100k fleet scale; scheduler infrastructure and metadata storage are smaller but fixed; queue traffic and payload storage grow with executions; logging cardinality can silently rival compute if run ids or payloads are indexed.
- **Worker compute**: autoscale on queue age and lease waits, scale to zero for idle tenants, use spot/preemptible instances for retryable work with checkpointing and lease handoff, and prefer bin-packing long-running jobs onto fewer workers. Reserved capacity covers the irreducible base of recurring critical schedules; spot covers elastic peak. Estimated worker compute at peak: if the 100k fleet averages 0.5 vCPU each at USD 0.03/vCPU-hour, that is about USD 36k/day at full blend — the dominant line item, which is why the scheduler must not add idle workers.
- **Queue and timer infra**: buffer and batch due-timer writes and enqueues (for example 1,000 per commit) to amortize per-request costs; keep payloads in object storage and message bodies near 1KB. Tire run history: 30 days hot in the metadata store, then cold object storage with compression; delete payloads aggressively under tenant policy (500GB/day today, 200TB at 400 days is a real recurring cost — most teams can use 90-day payload retention because metadata suffices for audit).
- **Storage**: use tenant-partitioned tables with compression and TTL to avoid over-provisioning; deduplicate definitions and payloads by content hash where safe. History query load is offloaded from the primary to replicas and a columnar/search index only for tenants that pay for long-range search.
- **Trade-offs accepted**: slightly higher trigger latency (a 1s wheel tick) saves per-entry timer operations; delayed retries are cheap and avoid compute spinning; batching enqueues lowers API costs at the risk of larger replay windows during failure.
- **Cost per unit**: target platform overhead under USD 2.00 per 1M executions (USD 0.000002 per execution; metadata + timer + queue + storage); at 50M/day that is about USD 100/day excluding worker compute. Monitor cost attribution per tenant and per tenant tier so unprofitable tenants are visible.

## 14. Scalability & Evolution

**10x (500M executions/day, 10M schedules, 100k/s peak).** The sharded timer model scales horizontally: grow shards from 256 to 2,048 and scheduler leaders from a few dozen to a few hundred; each schedule's occurrences stay on one shard. Queue partitions scale with consumer count. The first bottleneck is the metadata DB write rate for run transitions (about 2B/day); mitigate by batching state transitions, keeping run summaries in a write-optimized store, and moving history reads to search replicas. Worker fleet grows to roughly 1M and heartbeat aggregation must be per worker-group lease rather than per worker; otherwise the lease table becomes hot. Control-plane API can shard by tenant.

**100x (5B executions/day, 100M schedules, 1M/s peak).** Single-region metadata no longer suffices for global latency; go multi-region active-active with tenant-affinity placement and per-region timer shards, with a global directory for tenant placement. Timer shards approach 10k+ and per-shard in-memory wheels need tiered shard groups. Workflow orchestrator state becomes the dominant store; partition orchestrators by workflow run and use event-sourced task states for replay. Queue throughput needs hierarchical partitioning and possibly separate queues per priority class and region. The next bottlenecks: cross-region replication for DR of run state, cost of retaining per-task history for billions of runs (requires tiering to object storage as the default), and tenant fair-scheduling compute at million-tenant scale (move to approximate weighted fair queuing with token buckets per tenant tier).

**What breaks first**: the heartbeat/lease write path and the run-history write path, both earlier than timer throughput. Mitigations are designed in: lease aggregation, batching, and a write-optimized history store.

**Evolution path**: add regions with per-region scheduler shards and a tenant placement directory; support new job kinds (batch, streaming-step) behind the same run contract; integrate external triggers (HTTP, object events) through the same timer/enqueue path; support tenant-defined approval gates as long-running timers; implement progressive migration by dual-writing timer rows during a shard split and reconciling at completion. Most scale changes are additive (shards, partitions, regions) rather than rewrites, which was the point of keeping schedules shard-local and state guarded.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 Cron schedule CRUD with DST-correct fire times | Control plane + timer store | IANA tz evaluation, next fire instants, pause/delete state with tombstone in timer | Clock skew / timezone rule change | Golden-file tests across 10 timezones for 12 months including DST transitions; canary on tzdata updates |
| FR2 One-off/delayed jobs with cancel | Control plane + scheduler + job queue | Durable timer for runAt; cancel flips run state before lease; lease checks state | Scheduler node crash | Integration test: cancel racing lease; chaos test of scheduler crash with due backlog |
| FR3 DAG workflows with version pinning | Workflow orchestrator + metadata DB | Task readiness from parents, version pinned at trigger, outbox for transitions | Data corruption or bad deploy | DAG simulation tests incl. fan-out, version change mid-run; orchestrator rollback drill |
| FR4 Retry, timeout, and DLQ | Scheduler + lease service + queue + DLQ | Durable retry timers, exponential backoff with jitter, attempt timeout, DLQ transaction | Worker crash or hang; queue outage | Fault-injection tests for kernel kill, hung process, 503 storm; DLQ replay test |
| FR5 Status/history query with cursor pagination | Control plane + metadata replicas | Tenant-sharded run table, indexed visibility with keyset cursor, consistent pagination token | Metadata DB primary failure | Load test with concurrent inserts; replica-lag read tests; pagination stability test |
| FR6 At-least-once with idempotent effects | Worker pool + effect dedup store | Idempotency-key conditional insert, result reuse, bounded 7-day retention | Worker crash; network partition | Duplicate-delivery tests asserting one effect; dedup expiry documented test |
| FR7 Tenant deletion stops work | Control plane + scheduler + blob store | Tenant tombstone, lease revocation, scheduled hard delete after 72h | Availability-zone failure / regional outage | Deletion end-to-end test; audit of lease revocation within one tick |
| FR8 Admin DLQ replay and safe workflow update | DLQ + control plane + orchestrator | New attempt linked to original, immutable definition versions | Data corruption or bad deploy | Replay drill; version-immutability test for running instances |
| NFR Trigger latency SLO | Scheduler shards + timer store + queue | 1s wheel tick, batch enqueue, lag-aware throttling | Scheduler node crash; queue outage | Load test at 10k/s peak, p99 schedule-to-start under 5s |
| NFR Tenant isolation and auth | API gateway + queue namespace + workers | JWT tenant filter, scoped worker identity, sandboxed workers | Regional outage / cross-tenant abuse | Pen test, authz matrix test, cross-tenant probe tests |
| NFR DR RPO at most 60s / RTO 30 min | Metadata DB + cross-region replication + queue | Sync quorum in region, async cross-region, outbox replay after promotion | Regional outage | Quarterly region-failover game day with data reconciliation |

## 16. Interview Follow-Up Questions

**1. Why not guarantee exactly-once execution?** Because a worker can complete a side effect and crash before acknowledging it, and the network cannot tell you which side of that boundary you are on. The design guarantees durable triggers and at-least-once attempts, prevents stale writes with fencing tokens, and reduces effect duplication with an idempotency-key store. Real exactly-once effects require either downstream idempotency in the business system or a transaction with the effect's datastore (for example a same-store inbox), which is why payment flows use a ledger-style idempotent write instead of the generic dedup window.

**2. Trade-off: central orchestration versus choreography for workflows.** Orchestration gives a single run status, deterministic dependency gating, cancellation, and version pinning, which tenants need. It concentrates state and becomes a scaling and deployment bottleneck, and it couples the scheduler to every workflow. Choreography scales across independently owned services but status and cancellation become best-effort and cross-service compensation becomes harder to reason about. A hybrid is common: one orchestrator per workflow, with steps emitting events for external integrations.

**3. Trade-off: fairness versus throughput.** Strict per-tenant queues isolate noisy neighbors but fragment worker utilization and can leave workers idle while queued work exists under another tenant's cap. Global FIFO maximizes utilization but lets one tenant head-of-line-block or monopolize workers. Weighted fair queuing with per-class reserved shares and tenant concurrency caps sits in between: it costs scheduling metadata and consumer filtering but bounds the blast radius. Under overload, fairness-based shedding of low-priority work is the right policy because delaying is recoverable.

**4. Production failure: a scheduler leader is network-partitioned while still firing.** It keeps firing because its local lease view is stale, and the new leader also fires the shard. Duplicate timers reach the queue. Fencing tokens on timer claims and run transitions protect correctness only if the old leader's writes are rejected; if materialization itself is duplicated, the queue sees duplicate messages. The consumers' idempotent run-state transitions absorb that into a single execution attempt where possible, and the effect dedup window absorbs the rest. Detection is duplicate-fire metrics and lease-epoch mismatch alerts.

**5. Production failure: a poison message repeatedly crashes workers.** If crash detection only counts business failures, the message is retried forever and can take out a worker lane. The design counts crash-on-start separately and quarantines after a small threshold, with one diagnostic attempt and DLQ insert. A companion concern is a retry storm against an unhealthy downstream: jittered exponential backoff, per-tenant retry budgets, and a circuit breaker reduce the storm; if not, the queue's backpressure and shed policy bound the damage.

**6. What changes if traffic grows 10x?** Add timer shards and scheduler leaders, batch state writes, move run history to a write-optimized store, and aggregate worker heartbeats. At 100x, tenant placement becomes regional and orchestrator state becomes event-sourced. The things that break first are the heartbeat path and the metadata write path, not the timer scan.

**7. How do you handle DST and timezone changes correctly?** Store UTC instants, compute from IANA rules, and make the skip/duplicate policy per schedule explicit. Timezone rule changes are data, so watch tzdata versions and recompute affected schedules rather than redeploying. Never infer timezone from the server or client. The subtle case is 02:30 on the spring-forward day, which does not exist — the policy decides skip or run at the next valid time, and the API exposes next fire times so the tenant can verify.

**8. How is the design safe when a tenant deletes data under privacy rules?** Deletion is a tenant-level operation that tombstones the tenant, revokes in-flight leases, stops future timers, and schedules hard deletion of metadata and payload blobs. Audit records remain as reference-only tombstones to satisfy audit needs without retaining PII. In-flight workers cannot commit after revocation because fencing invalidates their tokens, but they may still hold already-fetched payloads in memory for the duration of a task; retention therefore also requires worker-level TTL enforcement and a documented in-memory bound.
