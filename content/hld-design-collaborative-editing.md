# Real-World Design: Collaborative Document Editing Backend

Google Docs, Notion, and Coda let many people edit the same document at once while a shared view, comments, permissions, and history stay consistent. The backend problem is harder than a text editor: every committed operation must appear in one order for every editor, acknowledged edits must survive failures, and access may be revoked while an editor is still connected. This note designs that service. Frontend editing, rendering, and UX are covered in [Collaborative Editor (Google Docs) Frontend](frontend-google-docs.md); this is the backend counterpart.

## 1. Problem Statement, Actors & Scope

The service must accept concurrent inserts, deletes, formatting, and structural operations from editors worldwide and converge every client to the same committed document. It must also support presence, comments, sharing, history, offline reconnect, exports, search, and a compliance audit trail without turning the hot document into a single bottleneck.

### Actors and stakeholders

- **Editor / commenter / viewer:** writes document content, comments, or only reads; expects low-latency acknowledgments and no lost edits.
- **Document owner:** grants and transfers permissions; can restore versions and delete the document.
- **Workspace / tenant admin:** manages workspace members, groups, retention, and tenant-wide policy.
- **Compliance / legal:** preserves evidence under legal hold, runs e-discovery exports, and verifies audit access.
- **Platform SRE:** operates gateways, document ownership, log stores, snapshot pipelines, and regional failover.
- **Guest via share link:** an external principal with a scoped, often expiring grant.

### Core use cases

- Create or import a document, then open it in an editor session.
- Multiple users edit the same paragraph concurrently and converge.
- Cursor and presence updates are visible to other editors.
- Comments with mentions, replies, and resolution are attached to content ranges.
- Share, grant roles, change roles, revoke access, and manage share links.
- Browse version history and restore a previous version.
- Reconnect after a network partition or offline edit session and merge buffered edits.
- Export to PDF, DOCX, HTML, or Markdown; search across authorized documents.
- Audit access, permission changes, restores, exports, and administrative actions.

### In scope

- Real-time operation transport, session management, and reconnect handling.
- The operation merge and ordering model (the OT versus CRDT decision), server sequencing, and per-document ordering.
- Durable per-document operation log, snapshots, compaction, and version history.
- Document metadata, tenant model, ACLs, share links, comments, presence, exports, and audit.
- Multi-region placement, hot-document handling, failure recovery, security, and compliance.
- Sync catch-up from snapshots and operation deltas.

### Out of scope

- Rich-text editor rendering, selection behavior, and UI state; see [frontend-google-docs](frontend-google-docs.md).
- Spreadsheet formula evaluation and recalculation services.
- The file storage and transcoding service used for attachments and imports; see [hld-design-cloud-storage](hld-design-cloud-storage.md).
- Search ranking and indexing internals; see [hld-design-search-engine](hld-design-search-engine.md).
- Real-time voice, video, and screen sharing.

### Assumptions and constraints

- **Assumption:** 50M MAU, 10M DAU, 5M peak concurrent editors, 100M documents, and 1M concurrently open documents at peak.
- **Assumption:** 500 operations per DAU per day, 200 B average operation, 100 KB average document, and 5 editors per open document.
- **Assumption:** three availability zones per region, multiple regions, tenant data home region, and regional cells for isolation.
- **Assumption:** default fine-grained history is online for 30–90 days with snapshots for 1 year; enterprise legal hold may retain specific documents for 7 years. Compliance regimes such as SOC 2 or GDPR are organizational assumptions, not claimed certifications.
- **Constraint:** no acknowledged edit may be lost; per-document commit order is strong; all clients must converge.
- **Constraint:** offline edits have a stated conflict policy and cannot be silently discarded.
- **Constraint:** sharing changes are strongly enforced at join; live-session revocation is bounded (target ≤5 s). Presence is eventually consistent and never part of the write durability path.
- **Constraint:** high fan-out on a hot document must not require every reader to receive every write directly through the sequencer.

## 2. Functional Requirements

- **FR1 (P0) Document lifecycle:** an authorized user can create, import (DOCX, Markdown, HTML), list, and open documents. Duplicate creates with the same idempotency key return the original document. Acceptance: create p99 ≤300 ms; imported content is preserved with conversion errors reported; same-key retry returns the same `doc_id`.
- **FR2 (P0) Concurrent editing:** multiple editors can edit the same paragraph; every client receives a total order of committed operations and converges to the same content. Acceptance: 50 concurrent clients editing one paragraph converge; no acknowledged operation is missing; per-document sequence is gap-free.
- **FR3 (P0) Sharing and ACLs:** owner/admin can grant roles (owner, editor, commenter, viewer) to users, groups, workspace members, or share links, and revoke them. Acceptance: a revoked editor cannot commit an operation after revocation; new joins authorize with the latest ACL; a live session loses write access within the 5 s target.
- **FR4 (P1) Presence and cursors:** editors see active collaborators' cursors/selections and presence, and stale presence disappears. Acceptance: cursor update p95 ≤150 ms; a disconnected client disappears within 30 s.
- **FR5 (P1) Comments and mentions:** commenters can create anchored threads, reply, resolve/reopen, and mention principals. Acceptance: anchors survive concurrent text shifts; duplicate submissions are idempotent; mentions notify only principals allowed to view the document; comment deletion can redact content.
- **FR6 (P1) Version history and restore:** authorized users can list retained versions and restore any one. Acceptance: restore within target latency creates a new version and never rewrites history; restore requires restore permission and emits audit evidence.
- **FR7 (P0) Reconnect and offline edits:** a client disconnected for up to 8 hours can reconnect and catch up with a snapshot plus missing operations; buffered local edits merge deterministically or are rejected with a reason. Acceptance: no silent loss; acknowledged operations are never reordered; clients behind the retained operation window fetch a snapshot and rebase pending operations.
- **FR8 (P2) Export, search, and audit:** authorized users can request asynchronous exports with signed downloads and search authorized documents; compliance can query audit and block deletion under legal hold. Acceptance: export job completes p95 ≤5 min for a 100 KB document and only the requester's signed link works; audit queries return every privileged action tested; ACL-filtered search never returns unauthorized snippets.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Edit-session API success rate | 99.95% monthly (target); read-only fallback during write-quorum loss | Budget is ~22 min/month; read-only mode preserves access during storage failures. |
| Edit latency | Server ack latency p50 / p95 / p99 | ≤20 / 80 / 200 ms same region; ≤350 ms p99 cross-region (target) | Typing must feel local; ack includes quorum commit, not a fire-and-forget write. |
| Presence latency | Cursor/presence propagation p95 | ≤150 ms; stale eviction ≤30 s (target) | Presence is optimistic UI backed by eventually consistent fan-out. |
| Throughput | Committed operations per second at peak | 1M ops/s peak design point (target) | Absorbs the ~580k ops/s modeled peak with headroom and bursts. |
| Scalability | Load growth headroom | 10x within 12 months without redesign; 100x by re-partitioning (target) | Design point avoids global locks and single metadata primaries. |
| Durability | Acknowledged-operation loss | Zero acknowledged operations lost (guarantee: quorum-durable commit before ack) | Users treat a visible ack as saved; local buffering must not be the only copy. |
| Convergence | Divergence rate and client resync | Zero divergence in the reference/fuzz suite; <1 per 1M sessions in canary; resync ≤60 s (target) | Merge bugs are correctness bugs; clients recover by deterministic resync. |
| Ordering | Per-document commit order | One total order, gap-free sequence, single active writer view (guarantee) | Permissions and merge require a canonical order. |
| Consistency | ACL enforcement and comments freshness | Strong at join and per-operation epoch for writes; revocation ≤5 s for live sessions; comments visible ≤2 s (target) | Security needs strong revocation; content comments are not part of text deltas. |
| Security & privacy | Authorization and tenant isolation | Every request authenticated and authorized; zero cross-tenant data in tests (guarantee); least privilege | Collaboration data is sensitive; sharing is a common exfiltration path. |
| Disaster recovery | RTO / RPO | RTO 60 min, RPO 5 min for standard docs; tier-1 docs RPO 0 via multi-region quorum (target) | A regional outage must not become permanent data loss. |
| Observability | Detection and trace coverage | Alert within 2 min of SLO burn; 1% normal trace sample plus full error sampling; 100% privileged-action audit | Fast detection limits blast radius; privacy limits metric cardinality. |
| Cost | Blended unit cost | ≤USD 0.10 per 1M committed operations; ≥40% op-log storage reduction versus raw retention (target) | Log replication and fan-out dominate cost; compaction must pay for itself. |

## 4. Capacity Estimation

- **Assumption:** 50M MAU, 10M DAU, and 5M peak concurrent editors. **Derived:** 5M WebSocket connections at peak; at 100k connections per gateway, this is ~50 gateway nodes plus headroom.
- **Assumption:** 500 operations per DAU per day. **Derived:** 10M × 500 = 5B ops/day; 5B / 86,400 ≈ 58k ops/s average; 10x peak factor ≈ 580k ops/s; **Target** 1M ops/s peak with headroom.
- **Assumption:** 100M documents; 1M concurrently open documents; 5 editors per open document. **Derived:** 5M editors × 1 heartbeat / 10 s = 500k presence heartbeats/s; with 80 B payload this is 40 MB/s ingress.
- **Assumption:** operation payload 200 B average, 1 KB p95; document size 100 KB average, 1 MB p95, 20 MB maximum. **Derived:** 5B × 200 B = 1 TB/day raw operation payload.
- **Assumption:** operation fan-out to 4 other editors per open document. **Derived at peak:** 1M ops/s × 200 B × 4 = 800 MB/s, ≈6.4 Gbps of op fan-out, plus presence ≈160 MB/s egress (≈1.3 Gbps). **Target:** 12 Gbps regional egress with burst headroom. Average fan-out ≈46 MB/s, ≈120 TB/month.
- **Assumption:** per-document log replicated three times for quorum durability; cold data compresses ~3x with zstd. **Derived:** 3 TB/day replicated raw log; at 3× zstd compression the replicated cold log is ~1 TB/day (0.35 TB/day is the single unreplicated copy).
- **Assumption:** snapshot every 500 operations or 5 minutes of active editing, whichever first. **Derived:** 5B / 500 = 10M snapshots/day; at 100 KB raw this is 1 TB/day raw; content-addressed chunk dedupe and compression reduce it to ~0.2 TB/day. Retain 30 days hot (~6 TB) and 1 year warm (~73 TB).
- **Assumption:** operation log hot retention 90 days, version history snapshots 1 year, legal-hold documents up to 7 years, audit events 7 years. **Derived:** 90 days × 3 TB/day = 270 TB replicated hot log; beyond 90 days, compaction replaces fine-grained operations with snapshots for most documents and keeps compressed cold log segments only where required. Raw one-year operation retention would be 365 TB before replication.
- **Assumption:** metadata 4 KB per document, ACLs ~10 grants per document at 200 B, comments ~5 per document at 1 KB, searchable text 20 KB per document. **Derived:** 0.4 TB metadata + 0.2 TB ACL + 0.5 TB comments (<2 TB with indexes); ~2 TB search corpus.
- **Assumption:** 100M audit events/day at 300 B (audited user actions, not every keystroke). **Derived:** 30 GB/day raw; 7 years ≈77 TB raw, ≈26 TB compressed.
- **Assumption:** exports 100k/day, average 5 MB output, retained 7 days. **Derived:** 0.5 TB/day scratch egress; ephemeral object storage ≈3.5 TB.
- **Assumption:** 1.5x annual growth. **Derived:** 5-year load ≈7.6x; **Target** 10x/100x plans in section 14.
- **Architectural implication:** a single database or sequencer cannot absorb 5B writes/day; documents must be partitioned by `doc_id` with independent ordering. The 6.4 Gbps fan-out requires regional gateways and pub/sub fan-out, not direct sequencer-to-client broadcast. Snapshot compaction is mandatory to keep 1 TB/day operation storage affordable.

## 5. API Design

All HTTP endpoints use `Authorization: Bearer <token>` (short-lived access token, tenant claim, user id). REST collections use opaque cursor pagination, never offsets. Retryable creates accept `Idempotency-Key`; operation submissions use a client-generated operation id and sequence.

| Method & path | Auth / purpose |
|---|---|
| `POST /v1/documents` | Create metadata; returns `doc_id`; requires `Idempotency-Key`; 201. |
| `POST /v1/documents/import` | Import DOCX/MD/HTML via job; returns 202 and `job_id`; Idempotency-Key required. |
| `GET /v1/documents?limit=50&cursor=` | List documents visible to caller; cursor on `(updated_at, doc_id)`. |
| `GET /v1/documents/{docId}` | Fetch metadata, head version, and caller role; 403 if not permitted. |
| `GET /v1/documents/{docId}/permissions` | List principals and roles; owner/admin only. |
| `PUT /v1/documents/{docId}/permissions/{principal}` | Grant or change role; body includes role; Idempotency-Key; ACL epoch increments. |
| `DELETE /v1/documents/{docId}/permissions/{principal}` | Revoke; increments ACL epoch. |
| `POST /v1/documents/{docId}/share-links` | Create scoped share token; returns token once; expiry and role set. |
| `GET /v1/documents/{docId}/comments?limit=50&cursor=` | List threads/comments with cursor. |
| `POST /v1/documents/{docId}/comments` | Create thread/comment with anchor and mentions; Idempotency-Key. |
| `GET /v1/documents/{docId}/versions?limit=50&cursor=` | List retained versions. |
| `POST /v1/documents/{docId}/versions/{versionId}/restore` | Restore as a new committed version; requires owner or restore permission. |
| `POST /v1/documents/{docId}/exports` | Start async export (pdf, docx, html, md); returns 202 `job_id`. |
| `GET /v1/exports/{jobId}` | Poll state and obtain a short-lived signed download URL. |
| `DELETE /v1/documents/{docId}` | Soft delete; blocked by legal hold; owner/admin only. |
| `GET /v1/documents/{docId}/audit?cursor=` | Compliance audit query; requires compliance scope. |

Create example:

```http
POST /v1/documents
Authorization: Bearer <token>
Idempotency-Key: 7b1d3c9a-create-001
Content-Type: application/json

{"title": "Q3 launch plan", "template": "blank"}
```

```json
{"doc_id":"doc_9f2c","head_seq":0,"version":"v_1","role":"owner","created_at":"2026-12-23T02:58:26Z"}
```

Share example:

```http
PUT /v1/documents/doc_9f2c/permissions/user_42
Authorization: Bearer <token>
Idempotency-Key: share-001

{"role":"editor","expected_acl_epoch":7}
```

```json
{"doc_id":"doc_9f2c","principal":"user_42","role":"editor","acl_epoch":8}
```

Real-time session uses a WebSocket upgrade: `GET /v1/documents/{docId}/realtime?client_id=<stable-id>&last_seq=<n>` with a bearer token or signed session ticket. The gateway authorizes the token, checks the ACL at join, routes to the current home-region room leader, and requires an explicit `join` message before any operation.

| Direction | Message | Payload and semantics |
|---|---|---|
| Client → server | `join` | `client_id`, `doc_id`, `last_seq`, `known_session_epoch`, `op_schema_version`, `token`; server returns `joined` with `head_seq`, `session_epoch`, `leader_fence`, and either an operation delta or snapshot reference. |
| Client → server | `submit_op` | `client_op_id` (unique per client session), `client_seq`, `base_version`, `op` (insert/delete/format/move), `op_schema_version`. Retries reuse `client_op_id`. |
| Server → client | `ack` | `client_op_id`, committed `seq`, `version`, `server_time`; emitted only after quorum commit. |
| Server → client | `reject` | `client_op_id`, `code` (`VERSION_CONFLICT`, `FORBIDDEN`, `INVALID_OP`, `RATE_LIMITED`, `STALE_EPOCH`), `retry_after_ms` or `resync_to_seq`. |
| Server → client | `presence` | `client_id`, `user_id`, `display_name`, cursor/selection; ephemeral, coalesced, never persisted. |
| Server → client | `snapshot` / `delta` | `snapshot_id` plus signed fetch URL, or a contiguous operation range from `from_seq` to `to_seq`; snapshot always carries the matching `seq`. |
| Both | `ping` / `pong` | Heartbeat; server closes idle connections after 90 s without pong. |

Concurrency example for one paragraph: client A sends insert at `base_version=41` and client B sends delete at `base_version=41`. The server commits one order, say A then B; B's operation is transformed against A before applying. Both receive `ack` with the shared `seq`; clients rebase pending local operations against the committed deltas. A client that cannot transform within its local window receives `STALE_EPOCH` and performs `resync` to the server state.

Error contract: 400 `INVALID_OP` for malformed operations, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`/`ROLE_INSUFFICIENT`, 404 `NOT_FOUND`, 409 `VERSION_CONFLICT` with a `resync_to_seq`, 410 `DOCUMENT_DELETED` or `LEGAL_HOLD`, 422 `UNSUPPORTED_OP_SCHEMA`, 429 `RATE_LIMITED` with `Retry-After`, 503 `WRITE_UNAVAILABLE` (room offers read-only snapshot mode). WebSocket close codes: 4401 token invalid, 4403 forbidden, 4413 superseded session, 4409 stale epoch/resync required, 4290 throttled. Rate limits: 50 ops/s per client (burst 100), 50 share changes/min per user, 30 comments/min, 10 exports/hour, presence updates coalesced to ≤5/s. API paths are versioned (`/v1`); operation schemas are versioned separately and negotiated at join.

## 6. Data Model

All document-scoped data is partitioned by `doc_id`; tenant isolation is enforced by `tenant_id` claims and keys. Metadata and ACL rows are authoritative relational state; operations are an ordered append-only log; snapshots and exports are immutable objects with small metadata pointers.

```sql
documents(
  doc_id PK, tenant_id, owner_id, title, head_seq, status,
  acl_epoch, region, size_bytes, created_at, updated_at
) -- partition by doc_id; secondary index (tenant_id, updated_at, doc_id)

op_log(
  doc_id, seq, op_id, client_id, client_seq, base_seq, op_type,
  payload, actor_id, server_ts, op_schema_version,
  PRIMARY KEY (doc_id, seq)
) -- append-only, per-doc sequence, replicated 3x, hash-partitioned by doc_id

snapshots(
  doc_id, seq, snapshot_id, object_key, checksum, schema_version,
  client_vector, created_at, PRIMARY KEY (doc_id, seq)
)

versions(
  doc_id, version_id, label, seq, snapshot_id, created_by,
  created_at, retention_until, PRIMARY KEY (doc_id, version_id)
)

comments(
  comment_id PK, doc_id, thread_id, anchor, author_id, body_enc,
  mentions, status, created_at, updated_at,
  PRIMARY KEY (doc_id, comment_id)
)

acl(
  doc_id, principal_type, principal_id, role, granted_by,
  granted_at, acl_epoch, PRIMARY KEY (doc_id, principal_type, principal_id)
)

share_links(
  token_hash PK, doc_id, role, created_by, expires_at, revoked_at
)

export_jobs(
  job_id PK, doc_id, format, state, object_key, requested_by,
  created_at, completed_at, expires_at
)

audit_events(
  event_id PK, tenant_id, doc_id, actor_id, action, target,
  ip_hash, request_id, ts
) -- WORM store, 7-year retention
```

Presence is ephemeral: `(doc_id, client_id) → {user_id, display_name, cursor, last_seen}` in memory with a 30 s TTL, replicated only through pub/sub, never persisted. The per-document client vector (highest acknowledged `client_seq` per `client_id`) is carried in snapshots and used for duplicate suppression after compaction.

- **Ownership, replication, and consensus:** each document's operations are appended through one active sequencer with a fenced lease; the replicated log commits to a quorum (at least two of three replicas across AZs) before `ack`. The snapshot object is written to an immutable, replicated object store. The metadata DB is strongly consistent for `head_seq` and ACL changes; listings may be stale by ≤1 s.
- **Consistency per entity:** `op_log` is linearizable per document and gap-free; `snapshots` are immutable and checksum-verified; `versions` pointers are strongly consistent; comments are read-your-writes for the author and visible to others within 2 s; ACL reads are strong at join and epoch-checked per operation; presence is eventually consistent with TTL; export jobs are eventually consistent.
- **Lifecycle and compaction:** operation log hot for 90 days, snapshots 30 days hot and 1 year warm; compaction runs after a durable snapshot at watermark `S` and truncates operations below `S` only when no retained version or legal hold requires them. Soft-deleted documents remain recoverable 30 days, then are hard-deleted except for legal holds. Audit is retained 7 years; exported objects expire after 7 days. Deletion requests propagate to snapshots, search indexes, and caches; purge completion is audited.
- **Schema evolution:** new operation types are additive and dual-handled by schema-versioned validators; snapshots carry `schema_version` and readable old versions; backfills replay the log into new indexes with checkpointing. Old clients are supported for a stated window and rejected with `UNSUPPORTED_OP_SCHEMA` after that; per-document algorithm version can be pinned to avoid mixing merge models during migration.

## 7. High-Level Architecture

```mermaid
flowchart LR
  C["Client editors, commenters, viewers"] -->|"HTTPS REST"| EDGE["API gateway and auth edge"]
  C -->|"WSS ops, presence, sync"| WS["Realtime gateway fleet"]
  EDGE -->|"authorize, rate limit"| DOC["Document service"]
  WS -->|"session auth, route"| ROOM["Document session / room service"]
  DOC --> META[("Document metadata and ACL DB")]
  ROOM -->|"route lookup"| DIR["Document directory and placement control plane"]
  DIR --> META
  ROOM -->|"check ACL epoch"| AZ["Authz and ACL service"]
  AZ --> META
  ROOM -->|"sequence and transform"| SEQ["Operation sequencer and merge"]
  SEQ -->|"quorum append"| LOG[("Durable per-doc operation log")]
  LOG -->|"committed operations"| PUB["Regional pub/sub fan-out"]
  ROOM -->|"presence updates"| PRES["Presence service"]
  PRES <--> PUB
  PUB -->|"fan-out to subscribers"| WS
  LOG -->|"snapshot and compaction"| SNAP[("Snapshot and version store")]
  LOG -->|"change feed"| IDX["Search indexer"]
  LOG -->|"change feed"| WRK["Comment, export, notification workers"]
  LOG -->|"audit stream"| AUD[("WORM audit store")]
  SNAP --> EXP[("Object storage for snapshots, exports, imports")]
  WRK --> EXP
  EDGE --> DOC
  DOC -->|"history and restore"| SNAP
  IDX -->|"ACL-aware search"| SRCH["Search service"]
  WRK -->|"mentions"| NOTIF["Notification service"]
```

**Component responsibilities:** the API gateway terminates HTTPS, authenticates, rate-limits, and serves REST; the realtime gateway manages WebSocket connections, session heartbeats, frame queues, and routing. The document service owns metadata, listing, import, versions, and export orchestration. The room service binds a document to a home-region sequencer, loads state, enforces membership and epoch, and manages session membership. The sequencer validates and orders operations, performs OT transforms, writes the replicated log, and emits committed records. The directory/placement control plane assigns documents to region/partition and manages fenced leadership. The presence service coalesces ephemeral updates. Pub/sub carries low-latency fan-out but never replaces the log. Workers consume the log change feed for comments, exports, mentions, and search. The audit pipeline is append-only and independent of request execution paths. Snapshot storage and object storage hold immutable state; metadata/ACL storage holds authoritative small state.

**Sync versus async hops:** WebSocket send, room validation, transform, quorum append, ack, and committed fan-out are on the latency path, with fan-out after commit. Search indexing, mention notification, export generation, audit buffering, and snapshot compaction are asynchronous and never block `ack`.

**Happy path, open and edit:**

1. Client opens a WebSocket to the nearest gateway, sends `join` with token, `client_id`, and `last_seq`; gateway validates token and asks the directory for the document's home region and current leader fence.
2. Room service checks ACL at join, loads the latest snapshot if state is not resident, and returns a snapshot reference or delta plus the current `head_seq` and `session_epoch`. Presence is registered.
3. Client optimistically applies a local edit and sends `submit_op` with `client_op_id`, `client_seq`, and `base_version`.
4. Room checks rate limits and the ACL epoch, then passes the operation to the sequencer. The sequencer rejects duplicates using the client vector, transforms against intervening committed operations, assigns the next `seq`, and appends to the replicated log.
5. After quorum commit, the sequencer returns `ack` through the room; the committed record is published for fan-out. Each subscriber applies operations in `seq` order and deduplicates repeats.
6. Presence and cursor messages are coalesced and broadcast outside the operation log; snapshot/compaction and async consumers proceed after commit.

**Reconnect path:** the client sends `last_seq` and its pending client sequence numbers. If the gap fits the retained log, the room streams the delta; otherwise it returns a signed snapshot reference and the delta after the snapshot seq. The client rebases pending operations, resends them idempotently, and suppresses duplicates already present in the snapshot's client vector.

**Failure path:** if the leader lease is lost or the quorum is unavailable, no `ack` is returned. The room marks writes unavailable and may serve committed snapshot reads in read-only mode. A new leader is elected with a higher fence, rejects stale writers, loads snapshot plus tail, and clients reconnect with idempotent resends. Duplicate operation ids from an old session are rejected or deduplicated rather than reinserted.

**Storage and caching choices:** the sharded replicated operation log provides per-document ordering and replay; immutable snapshot/version objects provide cheap history and fast session load; a sharded relational metadata/ACL store provides transactional sharing and idempotent create; pub/sub provides low-latency fan-out while the log provides catch-up; a short-TTL ACL cache is invalidated by ACL epoch, never the sole authorization source; WORM object storage provides tamper-evident audit; export jobs write to object storage with signed URLs. See [Databases & Storage](hld-databases.md), [Messaging & Async](hld-messaging.md), [Caching](hld-caching.md), [CAP & Consistency](hld-cap-consistency.md), [Distributed Systems](hld-distributed-systems.md), [Security](hld-security.md), [Cloud Storage](hld-design-cloud-storage.md), [Search Engine](hld-design-search-engine.md), and [Notification](hld-design-notification.md).

## 8. Component Deep Dives

### 8.1 Operation merge: OT vs CRDT and client/server convergence

The core choice is server-authoritative Operational Transformation (OT) versus a CRDT text model.

- **Option A — server-authoritative OT:** clients send operations with a base version; the sequencer assigns one order, transforms each stale operation against concurrent committed operations, and broadcasts the transformed result. History is compact, the server owns authorization, and every client sees the same canonical order. Deep rich-text transforms (format ranges, list structure, move/delete spans) are complex and require differential fuzzing and a reference implementation. Offline edits are supported by local pending operations that are rebased on reconnect.
- **Option B — CRDT:** insertions carry stable identifiers and concurrent merges are commutative; clients can merge offline or peer-to-peer. The cost is metadata growth, tombstones, garbage collection, and a less compact history. The server still must provide persistence, authorization, snapshots, and validation; convergence now depends on correct CRDT semantics and version-vector synchronization.
- **Recommendation:** use server-authoritative OT for text and formatting operations because the product has an authoritative server, needs a per-document total order for ACL and audit, and benefits from compact operation history. Use CRDT-style relative positions only for comment anchors and non-text annotations where range tracking under merges is useful. A full CRDT text engine is better when offline-first or peer-to-peer collaboration dominates; do not mix both text models in the same document. Pin the merge model per document via `schema_version` and make server/client transforms deterministic with tie-breaking by operation id.

**Server and client merge mechanics:** each operation includes `client_id`, `client_seq`, `client_op_id`, `base_version`, and a schema version. The server rejects duplicate `(client_id, client_seq)` already covered by the document client vector, transforms the operation against every committed operation after `base_version`, and appends the result. Clients apply their own operation optimistically, then rebase outstanding operations against incoming committed operations. New clients always bootstrap from a snapshot plus deltas; a client that cannot rebase safely resyncs. **Failure behavior:** a transform bug can cause silent divergence, so every release runs a deterministic reference model in shadow, a differential fuzz suite, and canary document classes. On divergence alarm, the room stops accepting operations for that document class, preserves evidence, rolls back the offending deploy, and resyncs affected clients from the last verified snapshot and log. Content is never repaired by guessing a merge.

### 8.2 Per-document ownership, sequencing, failover, and reconnect

A document must have one active writer view, but a dedicated consensus group for each of 100M documents would be wasteful. The design uses a **sharded sequencer**: hash-partition documents across sequence groups, run a replicated log/consensus group per shard, and grant each document a fenced lease to the active leader in that shard. A partition leader can sequence many unrelated documents, while ordering guarantees remain per document. Hot documents get a dedicated shard or room to avoid sharing their latency budget with cold neighbors. The leader is the only writer allowed to assign `seq` for a document; a fencing epoch on every append lets the log store reject writes from an old leader after failover. A quorum commit must be durable before the `ack` is sent.

**Failover:** heartbeats detect a dead leader within a few seconds; the shard elects a new leader with a higher epoch. The new leader loads the latest snapshot plus log tail past its watermark, drains the old session, and accepts client reconnects. Old leaders see stale-epoch rejections and cannot append. Target failover is ≤5 s p95 for hot documents, during which the document is read-only or temporarily unavailable rather than accepting uncommitted writes. Clients resend unacknowledged operations with the same `client_op_id` and `client_seq`; the new leader deduplicates against the last snapshot's client vector and the retained log, so reconnect cannot duplicate edits.

**Cold documents:** most documents are not open. Their state exists only as snapshot plus retained log; opening a document acquires a lease, loads the snapshot, checks ownership epoch, and caches resident state only while active. Eviction writes a final snapshot and releases the lease. This keeps 1M open documents affordable and makes the 100M-document catalog mostly metadata.

**Reconnect and resync:** the client sends `last_seq`, its session epoch, and pending operations. If the delta is available, the room sends ordered operations; if the client is behind the retained window or the snapshot's watermark, the room sends a signed snapshot reference that includes the client vector, followed by deltas after the snapshot seq. The client discards its local state, applies the snapshot, rebases pending operations, and resends them; server dedupe prevents duplicates. Backpressure is explicit: each connection has a bounded queue, operation sends are rate-limited, and a slow consumer is disconnected with a resync target rather than blocking the room.

### 8.3 Offline edits, conflict policy, snapshots, compaction, and history

Offline edits are optimistic local operations, not acknowledged operations. The conflict policy is part of the product contract:

- Inserts are preserved. If an insert's anchor context was deleted concurrently, it is relocated to the nearest surviving boundary and flagged as a resolved conflict rather than dropped.
- Deletes apply to ranges after transformation; overlapping deletes are idempotent. A deletion that would remove a concurrent insertion's anchor is transformed deterministically and, when policy requires notification, the user is told which edit won.
- Formatting and metadata changes resolve last-writer-wins by committed sequence; structural moves resolve by committed sequence with a visible conflict notice.
- A client that cannot transform its pending operations, or whose buffered edit exceeds the supported bound (assume 10,000 operations or 8 hours), must upload the content as a new version/suggestion instead of silently merging. Rejected operations return a reason and never disappear without a message.

**Snapshot and compaction mechanics:** the leader writes an immutable snapshot at the committed head when 500 operations or 5 minutes of active editing pass, whichever comes first; snapshots include the operation head, schema version, checksum, and client high-water vector. The snapshot store is content-addressed and deduplicated. Compaction advances a watermark only after the snapshot is durable and verified; the next session can load from snapshot plus tail. **Version history** is preserved as named and periodic immutable versions pointing at snapshots; restore resolves a snapshot/seq, replays to the target seq if needed, then commits a new "restore" operation that creates a new version and leaves the previous head intact. Restore requires explicit permission and audit.

**Failure behavior:** snapshot loss or corruption is detected by checksum and periodic restore verification; recovery replays from the previous verified snapshot and retained log. If operations were already compacted, history only reaches retained snapshots, and a legal hold pins operations/snapshots before compaction. Snapshot lag is alerted before the operation log retention window is at risk. Compaction is the cost/latency trade-off: keeping every op for seven years is simple but expensive; snapshots plus tiering reduce cost but require disciplined retention and restore drills.

### 8.4 ACLs, sharing, comments, and presence privacy

**ACLs and sharing:** roles are owner, editor, commenter, viewer; explicit user/group grants override workspace defaults, and share links are pseudo-principals with an expiry. Every REST and WebSocket request authorizes against the document ACL; the room also checks the ACL epoch on each operation so a user whose role was revoked mid-session cannot keep writing. ACL and share changes bump the epoch and are broadcast to sessions; new joins always read the authoritative ACL. The target is log-out of unauthorized writers within 5 s; operations already fenced by the old epoch are rejected rather than accepted and later hidden. Tenant isolation is enforced by token claims, row keys, separate tenant encryption keys, and tenant-scoped pub/sub/cache namespaces. Share links are stored as hashes of high-entropy capability tokens, bound to doc id and role, expiring, and revocable; they never expose raw tokens in logs. Export and restore require separate permissions and produce signed, short-lived downloads; restoration is itself an audited new version.

**Comments and mentions:** comments attach to text ranges using relative positions that transform with edits, so anchors survive concurrent typing. Threads are stored per document, idempotent on create, and read-your-writes for the author; other users see updates within 2 s. Mentions resolve principal ids from the workspace directory, and notification fan-out re-checks the recipient's permission at send time; a comment body is never included in metrics or external notification payloads beyond the minimum. Deleting or redacting a comment removes its content from user-visible stores while retaining an audit hash; legal hold blocks purge only where policy requires.

**Presence privacy:** presence is minimal—user id, display name/avatar reference, cursor or selection—not email or full profile. It is tenant-scoped, ephemeral, and expires within 30 s; it is never written to the durable log. Presence fan-out is coalesced (≤5/s per editor) and sent only to principals who can read the document. Large docs with many watchers use aggregated "N users viewing" presence and rate-limited cursor sampling rather than full presence broadcast. Comments, anchors, and presence are outside the operation merge path, so their eventual consistency cannot corrupt document content.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Text merge model | Server-authoritative OT with CRDT-style anchors for comments | Full CRDT text or last-writer-wins | Compact history and a canonical order serve audit and ACL; CRDT is better offline-first/P2P but has metadata and GC cost. |
| Sequencing | Sharded per-doc sequencer with fenced leases and replicated log | Per-doc Raft group for every doc | One active writer per document preserves order while sharing hardware; per-doc groups add cost for 100M cold docs. |
| Acknowledgment | Commit to quorum, then ack | Ack immediately, replicate asynchronously | Prevents loss of acknowledged edits; adds tens of milliseconds to p99 but keeps the durability contract. |
| Offline merges | Deterministic transform; preserve inserts; notify conflicts | Reject all offline edits or LWW | Protects user work and prevents silent divergence; requires complex client transforms and fuzz testing. |
| History retention | Snapshots plus 90-day hot op log; legal-hold pins | Retain all ops for 7 years | Cuts storage cost dramatically; restore has to replay and some history requires retained snapshots. |
| ACL enforcement | Epoch-checked per operation plus strong join check | Authorize only at session join | Bounds revocation to seconds; adds a fast check on every operation. |
| Presence/fan-out | Ephemeral coalesced pub/sub fan-out with log catch-up | Direct broadcast through sequencer or durable presence | Avoids O(N²) and protects the write path; presence can be stale and requires resync after broker loss. |

## 9. Distributed Systems Considerations

- **Consistency and linearizability:** a document's committed operation order is linearizable per document; there is no global order across documents. `seq` comes from the active sequencer and is the only authority for text order. Metadata `head_seq` and ACL changes are strongly consistent; listings, search, presence, and notifications are eventually consistent within stated bounds.
- **Consensus and leader fencing:** the shard log has a majority quorum across AZs. Leaders carry a monotonically increasing epoch; the log store rejects any append with an older epoch. This prevents split-brain leaders from both assigning the same `seq`.
- **Client identity and idempotency:** `client_id` is stable per installation/session, `client_op_id` is unique per operation, and `client_seq` orders a client's operations. The document client vector is stored with snapshots, so duplicate suppression survives compaction. REST creates use an idempotency key with a durable request record.
- **At-least-once delivery and resends:** operation submission is at-least-once from client and gateway; dedupe makes it effectively once from the document's perspective. Client receive paths may see duplicate fan-out messages and must deduplicate by `seq`. Pub/sub is at-least-once for committed events with log catch-up; no consumer assumes exactly-once.
- **Reconnect catch-up:** a client presents `last_seq`; the server chooses delta or snapshot-plus-delta based on retention and compaction. A stale epoch forces a leader redirect and resync. Client pending buffers are bounded and never acknowledged until the server's committed `ack`.
- **Presence and ACL semantics:** presence is eventually consistent and lossy (TTL eviction); ACL authority is strongly checked at join and bounded to the live-session revocation target through epochs. Never derive authorization only from cached presence or cached ACL.
- **Partitioning and hot documents:** the document id is the ordering and affinity unit; hot documents get dedicated rooms/shards and fan-out through regional pub/sub. Readers never become writers through fan-out, and a viewer-heavy document does not slow the sequencer's commit path.
- **Backpressure:** per-connection bounded queues, per-user rate limits, operation coalescing, cursor coalescing, and adaptive admission control. If the log quorum is slow, the room stops accepting new operations rather than growing memory, returns `WRITE_UNAVAILABLE`, and lets clients buffer locally. A slow consumer is disconnected with a resync target; the server never silently drops committed operations from the log.
- **Availability versus correctness:** operations never receive an `ack` without quorum durability. During quorum loss, editing fails closed for writes while committed snapshots remain readable; external features (search, exports, notifications) may lag. A degraded mode that accepted uncommitted edits would violate the no-lost-acknowledged-edit contract.
- **Multi-region:** each document has a home region and a leader there; clients route cross-region only to reach that leader. Standard-durability docs replicate asynchronously to a standby region (RPO ≤5 min target); tier-1 docs may require a multi-region quorum, accepting higher ack latency. Failover promotes a standby with a new epoch and replays logs; active-active writes for the same document are not allowed.
- **Clocks and versions:** server-assigned `seq` orders operations; client timestamps are display-only. Server times use a monotonic/UTC clock for audit and presence TTL. Hybrid logical clocks may label cross-service events but never decide text order.
- **CRDT caveat if selected for offline-first documents:** version vectors detect missing operations, tombstones must be garbage-collected only after all active replicas acknowledge, and last-writer-wins is restricted to metadata/format conflicts, never silently applied to text content.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| Gateway / room pod crash | Health checks, connection resets, 5xx and WS close alerts | Brief disconnect; in-flight unacked operation lost locally | Clients reconnect to another gateway | Rejoin with `last_seq` and idempotent resends | Acked ops survive in the log; unacked ops are retried. |
| Document leader / owner failure | Missing heartbeat, lease expiry, election counters | 2–6 s write pause for that document | Read-only committed snapshot; no new acks | Elect new leader with higher epoch, load snapshot plus tail, clients redirect | No duplicate `seq` because old leader is fenced. |
| Metadata DB primary failure | DB health, replication lag, failed writes | Create/list/share/ACL writes fail or time out | Reads may use bounded-staleness replicas; room operations continue for already-authorized sessions | Promote replica, retry idempotent requests, reconcile ACL epoch | Authoritative ACL write may be temporarily unavailable; fail closed for new joins if consistency is uncertain. |
| Operation log quorum loss | Append timeouts, quorum health, log lag | Edit submission not acknowledged | Room enters read-only mode; clients buffer pending operations | Restore quorum or fail over shard; replay committed tail | No acknowledged operation is lost; unacked local edits are at risk until reconnect. |
| Snapshot store / object store outage | Checksum or write failures, snapshot lag, object-store errors | Snapshot fetch, restore, export, import delayed | Editing continues from resident state and log; history/export deferred | Repair/restore object store, rebuild snapshots from log, retry jobs | Restore cannot target versions without verified snapshots; operation log remains source of truth for reachable history. |
| Pub/sub broker failure | Publish errors, subscriber gaps, fan-out latency alarm | Other users' edits/presence may be delayed | Clients detect sequence gap and pull from log; presence degrades | Broker failover in another AZ; subscribers reconnect and catch up from log | Pub/sub is not the source of truth; duplicates are filtered by `seq`. |
| Cache / ACL cache failure | Cache timeouts, authz error rate | Higher authorization latency; possible login/join failures | Bypass cache to authoritative metadata; deny new sessions if ACL cannot be verified | Warm cache from metadata; invalidate by epoch | Never fail open on ACL uncertainty for writes. |
| Network partition (client↔gateway) | Missed heartbeats, send queue growth | Client stops seeing others and cannot ack | Local buffering, presence stale, reconnect/handshake | Reconnect, delta or snapshot resync, idempotent resend | Client edits are unacknowledged and may be transformed; no silent loss. |
| AZ failure | Multi-AZ health, quorum loss of one AZ | Short write pause if quorum remains in two AZs | Majority quorum continues; leadership may move | Replace capacity in surviving AZs; re-replicate; failover leaders in failed AZ | Quorum commit preserves acked data; post-recovery reconciliation rebuilds replicas. |
| Regional outage | Regional health, global directory, route failures | Documents homed there unavailable or read-only; other regions continue | Cross-region reads from standby if configured; read-only mode | Promote standby, update placement, replay logs, redirect clients | Standard docs may lose up to the async replication RPO; tier-1 quorum avoids acked loss at latency cost. |
| Bad deploy, transform bug, or data corruption | Shadow divergence, checksum mismatches, canary SLOs, integrity scans | Wrong merges, failed snapshots, or wrong content for affected docs | Stop admission for affected algorithm version; pin known-good version | Roll back deploy, isolate evidence, resync affected clients from verified snapshot plus log, replay repair | Divergent reads cannot be trusted until resync; audit and legal hold data must remain intact. |
| Control plane / placement failure | Directory errors, stale leader routes, lease conflicts | New sessions cannot locate a leader; existing rooms continue | Use cached route with epoch and redirect on stale-epoch errors | Recover directory, rebuild placement from metadata and leases | Routes are advisory; fencing prevents split-brain writes. |

Recovery semantics use the durable per-document log and verified snapshots as the source of truth, with idempotent replay and epoch fencing. Backfill and repair jobs re-read operation ranges, rebuild search/snapshot derivatives, and compare checksums; they never fabricate operations.

## 11. Security & Compliance

- **Authentication and authorization:** short-lived bearer tokens plus optional dpop/session binding; every REST and WebSocket join authenticates. Authorization is per document and per operation using ACL epoch; admin endpoints require workspace roles. Service-to-service calls use mutual TLS and short-lived workload identity. Logging tokens is prohibited.
- **Tenant isolation:** every row, cache key, pub/sub channel, object key, and search document includes or derives from `tenant_id`; per-tenant encryption keys where required. Cross-tenant access tests are a release gate. No shared cache can serve a document across tenants.
- **Encryption and key management:** TLS in transit, encryption at rest for metadata, log segments, snapshots, exports, and audit; keys in a managed KMS with rotation and separated tenant keys where the plan requires. Signed export/snapshot URLs are short-lived and single-purpose.
- **Share links and guest access:** high-entropy capability tokens stored only as hashes, bound to document, role, and expiry; revocation checked against ACL epoch. Rate-limit link creation and viewer joins, detect enumeration, and require stronger identity for commenter/editor links where policy demands it.
- **Audit and compliance:** immutable WORM audit records for access, share/revoke, role change, restore, export, deletion, legal hold, and admin actions. Support e-discovery export of metadata and content under legal hold; hold blocks purge and hard delete. Retention is configured per tenant (assumption: 7 years for audit, default 1 year for versions). Audit query access itself is audited and requires compliance scope.
- **PII and comment data:** comment bodies may contain personal data; encrypt at rest, redact on policy request, keep content out of metrics/logs, and minimize mention notification payloads. User directory data is referenced, not duplicated into the operation log. Presence retains only minimal display info and has a TTL.
- **Abuse and moderation:** rate limits on operations, comments, share changes, and joins; duplicate/rapid-fire operation detection; spam and mention-abuse controls; tenant-level blocking; abuse signals feed a moderation queue. Public-document viewers are capped to prevent unauthorized scraping. Export limits and signed-link audit reduce bulk exfiltration.
- **Compliance assumptions:** GDPR-style deletion/access requests, SOC 2-style controls, and legal hold workflows are organizational requirements assumed for enterprise tenants; the design provides hooks, not a certification claim.

## 12. Observability & Operations

- **SLIs and SLOs:** operation ack p99 (server parts before/after quorum), operation acceptance rate, client resync rate per 1,000 sessions, convergence close time, active documents/editors, presence propagation p95, snapshot lag (minutes behind head), quorum availability, ACL revocation age, and audit ingestion lag. Error budget is tracked against 99.95% edit-session availability and the latency SLOs in section 3.
- **Alerts and error budgets:** page on p99 ack >250 ms for 5 minutes, write-unavailable >30 s for a shard, quorum availability <99.99%, snapshot lag >15 minutes, resync rate >2x baseline, divergence alarm from the shadow model, ACL revocation age >5 s, audit stream lag >5 minutes, and leader-election storms. Warn on capacity headroom below 30%, gateway connection density, and log retention approaching the compaction watermark.
- **Metrics and logs:** operation latency histograms separated by phase (gateway, room, transform, append, quorum), per-document active editors, operation bytes, dedupe/conflict rates, backpressure disconnects, snapshot success/failure, export queue age. Structured logs carry `request_id`, `doc_id_hash`, `client_id_hash`, `session_epoch`, `seq`, and error codes. Never log document content, comment bodies, tokens, or raw user ids in shared logs.
- **Tracing:** distributed traces for join, submit, ack, resync, restore, export, and ACL changes; normal traffic sampled at 1%, all errors and slow operations tail-sampled, with hashed identifiers to control cardinality and protect privacy.
- **Dashboards and runbooks:** per-document SLO dashboard, per-region and per-shard capacity, quorum/latency heatmap, snapshot/compaction pipeline, export/search queues, and authz failure view. Runbooks cover leader failover, AZ drain, read-only quorum loss, stuck compaction, bad operation schema quarantine, snapshot rebuild, share-link incident, and audit gap reconciliation.
- **Deploy and rollback:** deploy gateways and rooms by AZ with connection draining; transfer document leases before terminating a room; canary by tenant and document class; pin operation schema versions independently. Roll out merge changes behind flags with shadow differential tests; rollback must be possible without rewriting committed operations, and affected documents are resynced from verified snapshots rather than patched.

## 13. Cost Optimization

- **Storage of operation logs and snapshots is the largest durable cost.** Five billion ops/day at 200 B is ~1 TB/day raw; naive one-year retention is ~365 TB per copy before replication. Tiering (90 days hot, compressed cold), compaction to snapshots after the hot window, and content-addressed delta/chunk snapshots reduce the stored footprint by roughly 40–80% depending on document shape. Legal hold pins only the required document ranges. Export objects expire after 7 days; import intermediates are deleted immediately.
- **Fan-out bandwidth is the largest variable network cost.** Average op egress is ~46 MB/s and presence adds ~160 MB/s at peak; at USD 0.05/GB, every 100 TB/month of egress is thousands of USD. Use regional gateways and regional pub/sub, batch small frames, compress frames with shared dictionaries, coalesce cursor updates, and avoid sending documents to clients that already have the current snapshot.
- **Pub/sub, presence, and compute:** presence heartbeats and cursor events are second only to operation fan-out; coalesce to the UX-required rate, keep TTLs short, and use topic-per-document only for active docs. OT transform and sequencing are CPU-cheap per operation but sensitive to shard hot spots and to log fsync/replication cost; batching multiple small ops per frame amortizes header and syscall cost without changing ordering. Reserve capacity for predictable baseline, use autoscaling for bursts, and avoid over-replicating to every region.
- **Search and export:** index only committed content and update incrementally from the log; do not rebuild the corpus. Run exports asynchronously with bounded concurrency and deduplicate identical requests within a short window. Search query serving is on the search engine's budget, not the editing path.
- **Control cost with unit economics:** track cost per 1M committed operations and per active-editor-hour, not just total spend. Target ≤USD 0.10 per 1M ops and ≥40% log-storage reduction versus raw retention; if merge CPU or fsync latency makes the target miss, prefer tiering, batching, and regionalization over dropping durability.

## 14. Scalability & Evolution

- **At 10x:** ~100M DAU, ~50M concurrent editors, ~10M concurrently open documents, and ~10M ops/s peak at the same operation size. The first bottlenecks are metadata shard hot spots, per-shard leader CPU and quorum RTT, WebSocket connection density, snapshot/compaction throughput, and pub/sub fan-out. Changes: split metadata by tenant plus document hash, multiply sequencer shards, dedicate shards to hot docs, scale gateways horizontally, batch operations, and parallelize snapshot writes. The design already avoids global locks, but the directory must scale with shard count.
- **At 100x:** billions of documents and editors, hundreds of millions of concurrent connections, and fan-out measured in tens of Gbps. Move to a cell-based architecture: tenant/document placement into independent cells with their own metadata, log shards, and gateways; cross-cell only for sharing/export/search indexes. Use hierarchical fan-out (gateway -> regional relay -> connection shards) rather than a flat subscriber list. Keep cross-region consensus only for tier-1 documents; tiered durability tiers make the cost explicit. The next bottleneck after cells is usually the metadata catalog and global identity/ACL directory, not the document log itself.
- **Evolution path:** add new operation types behind schema versions and dual handlers; roll out new merge algorithms only for new documents or after offline validation of existing documents; re-shard by splitting logs at snapshot watermarks and replaying tails; add regions by moving cold or new documents first; migrate indexes via log replay with checkpoints. Support richer collaboration (suggestions, branching) as additive structures, not by mutating the operation stream. Reserve capacity and rehearse 10x/100x at cell level rather than growing one global cluster.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 Document lifecycle | Gateway, document service, metadata DB, import worker | Idempotent create keyed by request id; transactional metadata write; async import job | Metadata DB primary failure | Contract tests, idempotency replay test, create p99 metric |
| FR2 Concurrent editing | Realtime gateway, room service, sequencer, durable op log, pub/sub | Server-ordered OT, base-version transform, gap-free `seq`, dedupe by client vector | Document leader failure | 50-client convergence soak, reference-model differential test |
| FR2 No lost acknowledged edits | Op log, snapshot store | Quorum fsync commit before ack; retry with `client_op_id`; dedupe after snapshot | Operation log quorum loss | Chaos kill after ack, verified restore from log |
| FR3 Sharing and ACLs | Authz/ACL service, metadata DB, room service | Role grants, ACL epoch at join and per operation, share-token hashes | Cache / ACL cache failure | Revocation within 5 s test, cross-tenant isolation suite |
| FR4 Presence and cursors | Presence service, pub/sub, realtime gateway | Ephemeral TTL presence, coalesced heartbeats and cursor broadcasts | Pub/sub broker failure | Presence p95 dashboard, disconnect eviction test |
| FR5 Comments and mentions | Comments service, notification worker, search/export workers | Transformed relative anchors, idempotent writes, permission re-check before mention | Network partition | Anchor fuzz test, duplicate create test, mention leakage test |
| FR6 Version history and restore | Snapshot/version store, sequencer | Immutable versions, restore as a new commit, permission and audit check | Snapshot store outage | Monthly restore drill, restore authorization test |
| FR7 Reconnect and offline edits | Realtime gateway, room sync, op log, snapshot store | `last_seq` delta or snapshot-plus-delta catch-up, pending rebase, idempotent resend | Network partition (client↔gateway) | 8-hour offline soak, duplicate injection test, bounded-buffer test |
| FR8 Export, search, audit | Export worker, search indexer, audit store | Signed asynchronous exports, ACL-filtered index, WORM audit stream | AZ failure | Export failure/retry test, ACL search evaluation, audit completeness reconciliation |
| NFR edit latency | Gateway, room, sequencer, op log | Region-local gateways, quorum commit, frame batching | AZ failure | Load test p99 ≤200 ms; SLO dashboard |
| NFR convergence | Sequencer and reference model | Deterministic transforms, shadow comparison, fuzz suite, schema pinning | Bad deploy / transform bug / data corruption | Differential fuzz in CI, canary divergence guard, replay tests |
| NFR security and DR | Auth edge, KMS, audit, multi-region replication, control plane | Least privilege, epoch checks, tenant keys, WORM audit; standby replication and fenced promotion | Regional outage | Pen test, auth regression, regional failover game day with RTO/RPO report |

## 16. Interview Follow-Up Questions

1. **Trade-off: why OT rather than a CRDT for text?** OT preserves compact history, gives the sequencer a canonical order for ACL and audit, and fits an authoritative server. A CRDT is better when offline-first or peer-to-peer collaboration is the primary mode, but it adds tombstones, metadata growth, and garbage collection. A defensible answer says the decision depends on offline-first requirements and that mixing both models per document is a migration hazard.
2. **Trade-off: can you ack sooner by replicating asynchronously?** Yes, at the cost of losing acknowledged edits during a failover. The requirement says no lost acknowledged edits, so ack follows quorum durability. Cross-region quorum adds latency, so only tier-1 documents pay it; standard documents acknowledge within their home region and accept an async-replication RPO for full regional loss.
3. **Production failure: a transform deploy causes divergence in 2% of documents.** Shadow comparison, differential canaries, and client resync-rate alarms detect it before wide rollout. Stop admission for the affected algorithm version, preserve evidence, roll back, and resync affected clients from the last verified snapshot plus log. Do not patch content by guessing; audit evidence and legal holds must remain untouched.
4. **Production failure: a document leader dies during an edit storm.** Wait for lease expiry, elect a leader with a higher fence, load snapshot plus log tail, and reject the old leader's appends. Clients reconnect, resend unacked operations with the same ids, and dedupe against the client vector. The document is briefly read-only; acknowledged operations are safe, and only local unacked buffers are at risk.
5. **What changes at 10x and 100x?** At 10x, split metadata shards, multiply sequencer shards, dedicate hot-doc shards, and scale gateways and snapshot workers. At 100x, move to cells with tenant placement, hierarchical fan-out, regional metadata catalogs, and tiered durability. The first thing to break is usually the metadata/placement layer, not the per-document log.
6. **How do you revoke a share link while an offline client keeps editing?** Revocation increments the ACL epoch and is recorded durably. The next operation from a live session is rejected at the sequencer; an offline client must reconnect, read the latest ACL, and is refused. Bounded live-session revocation is 5 s; clients that already received the content before revocation cannot be un-shown data, so exports and downloads are signed and audited.
7. **What happens to 8 hours of offline edits?** The client sends its pending operations with `base_version` and client ids after reconnecting. The server transforms them against committed history if the base is within the transform window; otherwise it returns a snapshot and the client rebases or offers the content as a new version. If the buffer exceeds bounds or the operation cannot be preserved, it is rejected with a reason, never silently dropped.
8. **How would you cut cost by 40% without weakening correctness?** Compact operation logs into snapshots sooner, tier cold data, deduplicate snapshot chunks, coalesce presence and cursor fan-out, batch frames, and expire exports aggressively. Do not weaken quorum ack, candidate transform verification, or audit retention; if CPU or latency budgets tighten, reduce cross-region replication for non-tier-1 documents and accept a documented RPO instead of lowering durability for acknowledged edits.
