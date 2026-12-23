# Real-World Design: Cloud Storage & File Synchronization (Dropbox / Google Drive)

## 1. Problem Statement, Actors & Scope

Design a personal and team cloud storage product like **Dropbox** or **Google Drive**: users keep files on laptops, phones, and shared team spaces, and the service stores content durably, synchronizes changes across every device, and serves downloads, sharing links, permissions, version history, and restore. The interesting problem is not "store a file": it is making a large, multi-device, eventually connected namespace converge without losing user data, while deduplicating bytes at petabyte scale and keeping access control and compliance decisions correct.

Two properties shape every design choice. First, the durable source of truth is split across a strongly consistent metadata namespace and a very large, immutable blob store, so every upload, delete, and restore must order those two systems safely. Second, clients are offline-capable and concurrent, so the sync protocol must deliver every change at least once, in per-namespace order, and resolve true content conflicts without silently overwriting a user's work.

### Actors and stakeholders

- **End users**: create, edit, upload, download, move, delete, and restore their own files across devices.
- **Teams and admins**: manage shared folders, members, roles, retention policies, and audit logs.
- **Clients and devices**: desktop sync daemons, mobile apps, web clients, and API integrations; each holds a local cache, a change cursor, and an upload queue.
- **Content owners and sharers**: invite collaborators, publish links, set expiry and download limits, revoke access.
- **Storage operators**: manage blob placement, tiering, repair, garbage collection, capacity, and regional failover.
- **Legal and compliance**: process holds, deletion requests, data residency, audit, and abuse takedowns.

### Core use cases

1. **Upload a new or modified file**: the client chunks content, uploads only missing pieces, commits a new version, and fans out a change to other devices.
2. **Download or stream a file**: authorize a device or share link, then fetch the exact version, with range reads for large files.
3. **Sync changes to a device**: reconnect from a cursor, receive an ordered change stream, apply locally, and acknowledge durable receipt.
4. **Offline conflict**: two devices edit from the same base version; the service preserves both outcomes and converges the namespace.
5. **Share and revoke**: grant a role to a user or group, create an expiring link, and make revocation effective promptly.
6. **Restore, trash, and retention**: recover a deleted file or old version, honor legal holds, and purge content only when policy allows.

### In scope

- Resumable upload, chunking, deduplication, compression, metadata, versions, and the device sync protocol.
- Sharing permissions, ACL inheritance, public links with expiry and revocation, and permission checks.
- Content folding: offline devices, conflicts, trash, version history, restore, and retention/legal hold.
- Server-side encryption, lifecycle and tiering, region residency, malware scanning hooks, preview generation hooks.
- Capacity, cost, failure recovery, observability, and APIs for the above.

### Out of scope

- Real-time collaborative document editing. That is a different consistency problem; see [Google Docs Design](frontend-google-docs.md) for the collaborative editor path.
- A full office suite, native file editors, or endpoint backup agents.
- CDN vendor internals, DNS, and general network engineering beyond delivery requirements.
- Fraud and account-security systems beyond what protects file sharing and storage abuse.

### Assumptions and constraints

All scale figures are **assumptions** unless marked **target**; Section 4 derives from them.

- **Users**: 100M registered, 20M DAU, 5M paying accounts.
- **Sync activity**: 20 sync events per DAU per day; peak factor 5. A sync event is one durable metadata/change-feed record consumed by a device.
- **File writes**: 50M new/modified file versions per day, average 2 MB raw. Assume 30% reduction from deduplication plus compression for new unique bytes.
- **Storage**: three copies kept for durability by default; cold data moves to lower-cost tiers. Growth is 20% per year for users and content.
- **Latency and availability targets**: metadata and sync paths 99.99% available; device-change propagation p95 under 30 s; upload/download service paths p95 under 300 ms plus transfer time.
- **Deployment**: multi-AZ in a primary region, namespaces homed to one region for write consistency, asynchronous cross-region replication for disaster recovery, CDN for downloads and shared links.
- **Compliance assumptions**: GDPR/CCPA-style deletion and access requests apply; data residency may be an organizational requirement (to confirm with legal); SOC 2 / ISO 27001-style controls are expected for paying teams.
- **Costs**: all USD figures are illustrative order-of-magnitude examples, not vendor quotes.

## 2. Functional Requirements

- **FR1 (P0) Durable, resumable upload and exact download.** A client uploads a file of up to 100 GB in chunks; an interrupted upload resumes without re-sending completed chunks; a committed version downloads byte-for-byte equal to what was uploaded. Acceptance: forced network drops at 30%, 60%, and 99% resume successfully; download hash matches upload hash for 10k randomized files.
- **FR2 (P0) Cross-device synchronization.** Every committed change appears on every online device in namespace order within the freshness target, and a device that was offline catches up from its cursor. Acceptance: a change acknowledged by the service is delivered to each device within 30 s p95 when online; a 7-day-offline device converges without manual resync.
- **FR3 (P0) Namespace operations.** Users can create, rename, move, and delete files/folders, and moves preserve versions, sharing, and history. Acceptance: concurrent rename/move programs preserve all accepted updates and never orphan a node; deleting a folder hides its subtree within one sync interval.
- **FR4 (P0) Sharing and permissions.** Owners grant user, group, or link roles (viewer, commenter, editor, owner); revocation stops new access. Acceptance: an unauthorized principal gets no content or existence signal; a revoked grant cannot authorize a request after the revocation SLA; expiry is enforced for links.
- **FR5 (P1) Conflict safety and offline editing.** When two clients commit from the same base, no accepted content is silently lost. Acceptance: concurrent edit tests always produce two resolvable versions (or a deterministic merge for metadata-only changes), with a user-visible conflict copy.
- **FR6 (P1) Version history, trash, and restore.** Users can list versions of a file, restore an old version, and recover deleted content during the retention window; admins set retention. Acceptance: restoring version N creates a new head equal to N without re-uploading blobs; a trashed file is recoverable until its retention deadline.
- **FR7 (P1) Secure, deduplicated storage.** Content is encrypted in transit and at rest, logically isolated per namespace, and duplicate chunks within the allowed scope are stored once. Acceptance: storage audit shows no cross-namespace readable data without a grant; dedup ratio and encryption coverage are reported; key rotation completes without user-visible downtime.
- **FR8 (P2) Preview and discovery hooks.** The platform exposes hooks to generate previews and index approved content for search, respecting permissions and malware verdicts. Acceptance: previews are produced asynchronously and never expose a quarantined object; search results never include content the requester cannot read.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Control-plane request success (excluding client errors) | 99.99% monthly; sync delivery 99.95% | Losing sync availability strands devices; metadata and change feed are the critical path. |
| Latency: metadata/sync | p50 / p95 / p99 for list, change fetch, commit | 20 / 150 / 400 ms | Interactive folder browsing and sync loops feel broken above a few hundred ms. |
| Latency: data plane | First-byte time for download after auth | p95 under 300 ms, excluding client transfer | Signed URL issuance and permission check must not dominate; bytes are delivered by CDN/object store. |
| Throughput | Ingest and download capacity at peak | 4.1 GB/s unique ingest, 2.1 GB/s origin egress, 23k sync events/s | Derived in Section 4; capacity must absorb 5x daily average. |
| Scalability | Users, files, chunks, concurrent connections | 100M users, 80B files, 100B chunks, 12M concurrent sync sessions | Designed by namespace sharding and an immutable blob tier, not one database. |
| Durability | Annual object durability / detected loss | 11 nines design intent, no silent loss; restore within 24 h for detected corruption | Storage is the product; checksums, replication, and scrub must catch bit rot. |
| Consistency | Namespace ordering and read-your-writes | Linearizable per namespace; global eventual; device cursor durable | File names and permissions need strong ordering; cross-user notifications may lag. |
| Security & privacy | Unauthorized access, encryption coverage, revoke time | 0 cross-tenant leaks; 100% encrypted at rest and in transit; revoke p99 <= 60 s | Sharing is the main exfiltration risk; keys and ACLs are core product controls. |
| Disaster recovery | RTO / RPO | RTO 4 h for metadata in primary failure; RPO 15 min cross-region; RPO 0 within AZ | Cross-region replication balances cost against the rare loss window. |
| Observability | SLI coverage of critical paths | All P0 paths have SLIs, alerts, and runbooks; trace sampling 1%, error sampling 100% | Synchronization failures are often client-specific and need trace correlation. |
| Cost efficiency | Blended storage and egress unit cost | Year-1 gross margin target set per GB-month; egress 70% offloaded to CDN | Storage and egress dominate; dedup, compression, tiering, and CDN must be designed in. |

## 4. Capacity Estimation

Every line is labeled **Assumption**, **Target**, or **Derived**.

- **Assumption** 20M DAU x 20 sync events/day = 400M events/day. **Derived** $400\text{M}/86{,}400 \approx 4.6\text{k/s}$ average; peak factor 5 gives **~23k sync events/s**.
- **Assumption** 50M new/modified versions/day x 2 MB average = 100 TB/day raw. **Assumption** 30% dedup + compression reduction. **Derived** 70 TB/day unique new bytes = 810 MB/s average; **4.1 GB/s at 5x peak**. With three copies, physical growth is **210 TB/day**.
- **Derived** metadata writes: 50M version rows + 70M chunk-reference rows + 42M dedup-index rows per day = ~162M writes/day = **1.9k/s average, 9.4k/s peak**. Metadata reads: assume 50 reads per DAU per day = 1B/day = **11.6k/s average, 58k/s peak**.
- **Derived** chunking: average 1.5 MB chunk, 1.4 chunks per file gives 70M chunk records/day and ~42M unique chunk objects/day. A manifest for a 1 GB file is ~700 chunk IDs, so manifests are small relative to content.
- **Derived** 1-year and 5-year storage at 20% annual growth: annual unique year 1 = 70 TB x 365 = **25.6 PB**; physical 3x = **76.7 PB**. Five-year cumulative unique = $25.6 \times (1 + 1.2 + 1.44 + 1.728 + 2.0736) \approx$ **190 PB**; physical 3x = **570 PB**; year-5 daily unique = **145 TB/day**.
- **Derived** metadata at year 5: assume 60% of versions are new files, 30M new files/day x 365 x 7.44 growth factor = **81.5B files**; at ~2 KB metadata each, **~163 TB**. Dedup/chunk index at ~64 B per chunk is **~7 TB**. Metadata is small enough for sharded relational storage; blobs are not.
- **Assumption** each DAU downloads 4 files/day at 1.5 MB average. **Derived** 120 TB/day total egress = 1.4 GB/s average; with 70% CDN offload, origin egress is **36 TB/day (417 MB/s average, 2.1 GB/s peak)**.
- **Derived** connections: 20M DAU x 1.5 active devices x 40% online = **12M concurrent sync connections**; at 50k connections per notification node, **~240 nodes** plus headroom.
- **Derived** change feed retention: 400M events/day x 30 days = 12B records; at ~500 B each, **~6 TB**. A 30-day cursor window lets offline devices catch up without full resync.
- **Implication**: one primary metadata database cannot absorb 9.4k peak writes or 163 TB of metadata alone; shard by namespace. Blob writes and read bandwidth must not pass through application servers at 4.1 GB/s; clients upload/download directly via short-lived signed URLs. Sync fan-out requires a push-hint plus pull model, not event payload delivery over one broker topic.

## 5. API Design

AuthN uses OAuth 2.0 / OIDC access tokens or device-bound refresh tokens; every request is authorized against the namespace and object ACL. All writes accept `Idempotency-Key`; chunk uploads are additionally content-addressed and therefore naturally idempotent.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/v1/upload-sessions` | User/device token | Create or resume an upload session for a target parent and name. |
| PUT | `/v1/upload-sessions/{sid}/chunks/{chunk_hash}` | Session token or presigned URL | Upload one immutable chunk; returns 200 on duplicate. |
| POST | `/v1/upload-sessions/{sid}/complete` | User/device token | Commit a manifest as a new file version; conditional on base version. |
| GET | `/v1/files/{file_id}/download-url` | User/device token | Issue a short-lived URL for the head or a specified version. |
| GET | `/v1/namespaces/{ns}/children?cursor=&limit=` | User token | List folder contents with keyset pagination. |
| GET | `/v1/sync/changes?cursor=&limit=` | Device token | Pull ordered changes after a namespace cursor. |
| POST | `/v1/files` | User token | Create a file or folder node under a parent. |
| PATCH | `/v1/files/{file_id}` | User token | Rename or reparent a node; conditional on its current version. |
| GET | `/v1/files/{file_id}/versions?cursor=` | User token | List version history with keyset pagination. |
| POST | `/v1/files/{file_id}/versions` | User token | Restore a prior version (creates a new head). |
| DELETE | `/v1/files/{file_id}` | User token | Move to trash; `?permanent=true` only when retention allows. |
| POST | `/v1/shares` | Owner/editor token | Grant a role to a user or group. |
| POST | `/v1/share-links` | Owner/editor token | Create an expiring, optionally password-protected link. |

Upload session request and chunk-complete response:

```http
POST /v1/upload-sessions HTTP/1.1
Authorization: Bearer <token>
Idempotency-Key: 2f1c-upload-0001
Content-Type: application/json

{"namespace":"ns_842","parent_id":"n_993","name":"report.pdf","size":2264924,"content_hash":"sha256:9a2f...","base_version":"v_17","mtime":1790000000}
```

```json
{"session_id":"up_7f3a","chunk_size_min":524288,"chunk_size_avg":1572864,"chunk_size_max":8388608,"put_ttl_s":900,"expires_at":"2026-12-24T02:00:00Z","missing_chunks":["sha256:11aa..."]}
```

```http
POST /v1/upload-sessions/up_7f3a/complete HTTP/1.1
Authorization: Bearer <token>
Idempotency-Key: 2f1c-upload-0001
Content-Type: application/json

{"manifest":[{"offsets":[0,1572864],"chunks":["sha256:11aa...","sha256:22bb..."]}],"size":2264924,"base_version":"v_17"}
```

```json
{"file_id":"f_55","version_id":"v_18","status":"committed","conflict":null}
```

A stale `base_version` fails with `412 precondition_failed` and returns the conflicting head version; the client may retry as a new version, which the service resolves into a conflict copy. Download URLs are single-object, short-lived (15 minutes), and support HTTP Range; a share link redirects to a URL tied to the link's epoch so revocation and expiry are checked at issuance.

```http
GET /v1/sync/changes?cursor=ns_842:8891023&limit=500 HTTP/1.1
Authorization: Bearer <device-token>

HTTP/1.1 200 OK
{"changes":[{"seq":8891024,"type":"version.created","file_id":"f_55","version_id":"v_18","changes_sha256":"9a2f..."}],"next_cursor":"ns_842:8891100","has_more":true}
```

Errors use a machine code and a client action: `400 invalid_chunk` (retry with correct hash), `401 token_expired` (refresh), `403 acl_denied` (no retry), `404 not_found_or_hidden` (do not reveal existence), `409 upload_state_conflict` (recreate session), `410 upload_session_expired` (resume via new session), `412 precondition_failed` (fetch head, resolve), `429 rate_limited` (respect `Retry-After`), `503 unavailable` (exponential backoff with jitter). List endpoints use opaque keyset cursors, default 100 and max 1000 items; change-feed cursors are per-namespace sequence numbers, not timestamps.

## 6. Data Model

Core entities are namespaces (personal or team), namespace nodes (files and folders), immutable versions, chunks, manifests, upload sessions, ACL grants, links, devices, and an ordered change log.

| Entity | Primary key / partition | Notes |
|---|---|---|
| `node` | `(namespace_id, node_id)`; partition by hash(`namespace_id`) | Current name, parent, type, head version, `deleted_at`, `seq`. Unique `(namespace_id, parent_id, name)` among live nodes. |
| `file_version` | `(namespace_id, node_id, version_id)` | Immutable manifest reference, size, content hash, author, `base_version_id`, retention class. |
| `chunk` | `content_hash` | Immutable object key, size, codec, encryption metadata, `state` (`pending`/`committed`/`deleting`), refcount, `updated_at`. |
| `chunk_ref` | `(namespace_id, content_hash, version_id)` | Dedup reference; partition so deletion is local to a namespace. |
| `upload_session` | `session_id` | Owner, target, expiry, declared manifest state, per-chunk state; short TTL. |
| `change_log` | `(namespace_id, seq)` | Ordered outbox/change feed record; retention 30 days; used by devices and async consumers. |
| `share` | `(resource_id, grantee_id)` | Role, expiry, created_by; inherited through the node tree. |
| `share_link` | `link_id` | Token hash, node, role, expiry, password hash, download limit, `epoch`. |
| `device` | `(user_id, device_id)` | Sync cursors `delivered_seq` and `acked_seq`, last seen, client version. |
| `audit_event` | `(namespace_id, time_bucket)` | Actor, action, resource, region; append-only, legal hold aware. |

```sql
CREATE TABLE node (
  namespace_id uuid, node_id uuid, parent_id uuid, name text,
  kind text, head_version_id uuid, seq bigint, deleted_at timestamptz,
  PRIMARY KEY (namespace_id, node_id)
);
CREATE UNIQUE INDEX live_name ON node(namespace_id, parent_id, name)
  WHERE deleted_at IS NULL;
CREATE TABLE change_log (
  namespace_id uuid, seq bigint, event_type text, file_id uuid,
  version_id uuid, payload jsonb, created_at timestamptz,
  PRIMARY KEY (namespace_id, seq)
);
```

Namespaces are sharded by `hash(namespace_id)`; a namespace is homed to one region and has one logical writer per node tree. Shards replicate synchronously within a region via a consensus log, and asynchronously to a disaster-recovery region. The chunk table is globally keyed by content hash to dedup within tenant scope but is routed by a hash prefix so the index can scale independently; chunk bytes live in object storage with 3x replication and lifecycle tiering. `change_log` is partitioned by namespace and time so a hot team does not block other tenants. Devices store only cursor metadata; client caches are not a source of truth.

Consistency requirements: node and version metadata are strongly consistent per namespace (linearizable writes, read-your-writes on the home region); ACL reads for permission checks are strongly consistent for writes and bounded-staleness for reads (revocation invalidates via feed plus a short cache TTL); chunk bytes are immutable and become visible only after commit; change feed is ordered per namespace and delivered at least once; audit, search, previews, and capacity counters are eventually consistent. Schema evolution is additive: new manifest fields default at read, dual-write for a format change, and backfill in namespace-sized batches while old readers remain compatible. Index builds are online and removable. Each schema version carries a read compatibility window.

Lifecycle: upload sessions expire after 24 hours and incomplete chunks are reclaimed. Trash retains nodes for 30 days by default, version history for 30/180/365 days by plan, legal hold overrides both. Cold objects tier after 90 days without access; hard deletion removes content only after retention, hold, and reference checks. Share links expire by policy. Deleted rows are tombstones until the change-feed retention window ends, then purged.

## 7. High-Level Architecture

```mermaid
flowchart LR
    Clients["Clients: desktop, mobile, web"]
    Edge["API edge and auth gateway"]
    Auth["Identity and OAuth"]
    Meta["Metadata and namespace service"]
    MDB[("Sharded metadata DB")]
    Feed["Change feed and outbox"]
    Sync["Sync service"]
    Notify["Notification gateway: WebSocket and long poll"]
    Upload["Upload service"]
    Chunk["Chunk and dedup service"]
    Blob["Object storage: replicated and tiered"]
    CDN["CDN: downloads and shared links"]
    Share["Sharing and ACL service"]
    Policy["Authorization policy cache"]
    Jobs["Async workers: preview, scan, GC, search"]
    Audit["Audit and analytics pipeline"]
    Clients -->|"HTTPS sync"| Edge
    Edge -->|"authn"| Auth
    Edge -->|"metadata APIs"| Meta
    Edge -->|"upload APIs"| Upload
    Edge -->|"share APIs"| Share
    Meta -->|"read and write"| MDB
    Meta -->|"transactional outbox"| Feed
    Feed -->|"ordered events"| Sync
    Sync -->|"push hint"| Notify
    Upload -->|"check chunks"| Chunk
    Chunk -->|"dedup index"| MDB
    Clients -->|"direct presigned PUT"| Blob
    Clients -->|"direct download"| Blob
    Clients -->|"shared download"| CDN
    CDN -->|"origin pull"| Blob
    Share -->|"ACL reads"| Meta
    Share -->|"cached decisions"| Policy
    Upload -->|"async jobs"| Jobs
    Jobs -->|"write state"| Meta
    Meta -->|"commit events"| Audit
    Notify -->|"change hint"| Clients
```

Component responsibilities and storage choices:

- **Metadata service + sharded relational DB**: owns nodes, versions, ACLs, and the per-namespace sequence. Relational transactions keep a move/rename/version pointer change and its change-log row atomic, which is harder with a pure key-value store. See [Databases & Storage](hld-databases.md).
- **Chunk service**: content-defined chunking parameters, hash validation, dedup index, and chunk reference counting. Chunk bytes are immutable object-store objects because they are large, write-once, and cheap to replicate; metadata must remain queryable and transactional.
- **Upload/download path**: APIs issue short-lived signed URLs so content does not traverse application servers. This removes the 4.1 GB/s ingest and 2.1 GB/s egress bottleneck from the service tier.
- **Change feed + sync service + notification gateway**: the database outbox is the durable ordered log; the sync service turns it into per-device change pages; the notification layer only sends "you have changes" hints. A missed hint never loses a change. See [Messaging & Async](hld-messaging.md).
- **Sharing/ACL service**: evaluates inherited roles and link capabilities; caches decisions with invalidation from the change feed. It is separate because authorization logic changes faster than storage operations.
- **CDN**: serves previews, public shared links, and repeat downloads because egress from object storage is the dominant variable cost. Private downloads bypass shared caches. See [CDN & Media](hld-cdn-media.md).
- **Async workers**: generate previews, scan for malware, maintain search indexes, and run conservative garbage collection. They must never be on the synchronous commit path.

Numbered flows (S = synchronous, A = asynchronous):

1. **Upload**: client asks for a session (S); server authorizes and allocates it. Client chunks locally and uploads only chunks reported missing directly to object storage (S). Chunk service verifies hashes and marks chunks pending (S). Client calls complete; metadata service validates the manifest, compares `base_version`, and atomically writes version + head + outbox row (S). Feed relay publishes the change (A); notification hints reach other devices (A). Preview and malware scan run after commit (A) and may quarantine sharing.
2. **Download**: client resolves file/version and asks for a URL (S); ACL check runs; URL is issued for 15 minutes. Client fetches bytes directly from object storage or CDN (S bytes). Large files use Range requests; shared links use the link epoch and can be cached at the edge.
3. **Sync**: device reconnects with cursor and opens a WebSocket or long poll (S). Sync service reads committed changes after the cursor, returns them in seq order with `next_cursor`. The device applies them in a local transaction and then acknowledges; only then does the server advance `acked_seq` (S). Missed acknowledgements, a dropped connection, or a server crash cause at-least-once redelivery, and the client dedupes by `seq`.
4. **Conflict slow path**: a stale `base_version` returns `412`; the client uploads its version as a new node under the conflicted name, and the service emits a normal version event. Both manifests and blobs exist; no accepted content is discarded.

## 8. Component Deep Dives

### 8.1 Sync protocol, cursors, and conflict resolution

The sync unit is a **per-namespace ordered change log**, not file content and not a global counter. Each metadata transaction allocates `seq` from a namespace sequence (single logical writer per namespace or a transactional sequence row) and writes the corresponding `change_log` row in the same transaction. A commit without its event, or an event without its commit, is impossible; a relay may publish an event twice, but devices apply by `seq` idempotently. This is the concrete answer to "how do you not lose a notification": notifications are hints; only the durable cursor and pull path matter. See [Distributed Systems](hld-distributed-systems.md).

The device lifecycle is: (1) pull changes after `acked_seq`, limited to 500 per page; (2) apply locally in order, including tombstones and conflict-copy creation; (3) durably store the local change and cursor in one local transaction; (4) acknowledge `acked_seq` asynchronously. The server keeps both `delivered_seq` and `acked_seq`; it advances `acked_seq` only on acknowledgement, so a crash between apply and ack redelivers. A device whose cursor is older than the 30-day change window falls back to a snapshot listing plus link/version enumeration, then resumes from the current cursor. Backoff is exponential with jitter so 12M reconnect attempts do not synchronize into a thundering herd.

Delta detection on the client uses a filesystem watcher plus a durable local journal. For modified files, the client computes a content-defined chunk manifest and uploads only chunks the server reports as absent; a rename-only change sends metadata, not bytes. Contents that differ only in the middle of a file re-upload only the chunks around the changed region because chunk boundaries are content-defined. The server never trusts the client's "this is a move" claim without IDs: a path that exists on one device but not another is treated as create + tombstone unless the client proves a file ID.

Conflict resolution is optimistic, not last-write-wins. Every complete/replace carries `base_version`. If it matches, commit as the next version. If not, the service **keeps both**: the device's content becomes a sibling node named as a conflicted copy (device name plus timestamp, with a deterministic collision suffix), while the original head remains. For concurrent renames the last accepted rename wins for the node name but the losing rename is recorded as an alternate path in history; for concurrent moves of a folder, the move that cannot preserve a cycle is rejected with `409` and the subtree stays at its previous parent. Wall-clock mtime is not an ordering authority because device clocks skew; sequence order is authoritative and mtime is retained only as file metadata. This trades user-visible clutter for zero silent content loss, which is the right default for personal storage. CRDTs are attractive for editable documents, but file blobs are not mergeable at the byte level; metadata could be a CRDT, yet a sibling copy remains the honest outcome for divergent bytes. Real-time collaborative editing therefore lives in a separate product path, [Google Docs Design](frontend-google-docs.md).

Alternative considered: last-write-wins with server timestamps. It is cheaper to implement and avoids conflict clutter, but silently discards one user's accepted write and is unacceptable for primary file storage. Another alternative: server-side three-way merge for text files. It requires content-aware parsing, produces worse outcomes for binary files, and introduces surprising automatic edits; it can be a later opt-in feature for specific file types.

### 8.2 Upload path, content-defined chunking, deduplication, and encryption

Chunking uses a rolling hash (Rabin fingerprint or GEAR) with minimum 512 KiB, average 1.5 MiB, and maximum 8 MiB boundaries, recorded in the manifest. Fixed-size chunking would create a shard boundary shift after every insertion, forcing every subsequent chunk to be re-uploaded; content-defined boundaries stay aligned when bytes are inserted, so edits upload a bounded neighborhood. Small files become one chunk, and very large files use multipart upload per chunk. Manifests are themselves content-addressed objects and are committed atomically with the version.

Upload is a transaction in three phases. First, the client declares target, size, hash, and base version; the service creates an idempotent session and returns missing chunk hashes. Second, the client PUTs chunks directly to object storage using signed URLs keyed by content hash and scoped to one object; a retry writes the same bytes to the same key, so duplicates are harmless. The service verifies size and hash and records chunks as `pending` until a version references them. Third, complete validates the manifest, checks the hash, performs the conditional metadata commit, and marks referenced chunks committed. The order is always **bytes durable first, metadata reference second**; a crash leaves an orphan blob, pointer-reachable, not a dangling reference.

Deduplication scope is a privacy decision before it is a cost decision. Global deduplication typically uses convergent encryption: derive an encryption key and IV deterministically from the plaintext chunk hash so identical plaintext encrypts to one ciphertext. It saves the most bytes but leaks file equality and supports confirmation attacks, especially for low-entropy content; a malicious uploader can test whether a known file exists across tenants. The default here is **namespace-scoped dedup** with per-namespace keys: identical chunks dedup within a user or team, while different tenants never share a ciphertext-readable object or dedup oracle. Enterprise plans can opt into global dedup with convergent encryption under explicit policy; the 30% reduction assumption includes within-namespace dedup plus compression, not cross-tenant savings. Alternatives: random per-chunk keys with no cross-file dedup (strongest privacy, higher storage), or file-level dedup with per-file keys (cheaper keys, coarser dedup).

Compression runs before encryption (zstd or similar) so compressible text benefits; encrypted data does not compress. Encryption uses envelope encryption with a per-namespace key-encryption key (KEK) held in a managed key service and per-object data keys; the chunk table records key version and codec. Per-tenant keys are an enterprise option; the default is per-tenant keys with rotation that rewraps data keys instead of re-encrypting multi-petabyte content immediately, and an optional lazy re-encrypt for older chunks. Encryption at rest does not hide content from the service's scanning or preview workers, which is deliberate: malware scanning and previews require plaintext access. End-to-end encrypted vaults would trade those features for zero server visibility and are out of scope here.

Reference counting is racing with garbage collection, so it is never done by a bare count decrement. Chunk references are rows with a namespace and version; GC runs a mark-and-lease pass: mark chunks unreferenced for a grace period, take a fenced lease with an epoch, recheck references, then delete. A new upload that references a chunk under lease either waits, resurrects by writing a new object if deleted, or finds the object intact; the commit path verifies object existence before committing. This avoids the classic race where GC deletes a chunk a concurrent upload just "deduped" against.

### 8.3 Metadata consistency versus object-store eventual consistency

The durable source of truth for the namespace is the metadata database; the source of truth for bytes is the object store. No cross-system transaction exists, so the design guarantees **no dangling metadata references** and tolerates **orphan blobs**. A version manifest is readable only after commit; readers follow committed manifests and never a pending upload. A chunk existence check used for dedup only considers committed-or-safely-staged chunks in the caller's scope; a cross-tenant existence oracle is avoided by namespace scoping. If a client aborts after uploading but before complete, the session expires and its chunks are reclaimed after a grace period.

Object-store read-after-write semantics are now strong for same-key operations, but the design does not rely on that across regions, across multipart completion, or across deletion/re-creation races. It uses explicit states and retries, and treats object HEAD + size/hash verification as the final check. This is the practical stance from [Databases & Storage](hld-databases.md): use the object store as an immutable log of bytes, and put all ordering decisions and visibility in transactional metadata.

Concurrency control is optimistic. Node updates carry a version or entity tag; a move/rename compares the observed parent and node version inside a transaction, and a stale update gets `412` with the new head. A single node has one metadata writer at a time through row-level conditional updates, not a distributed lock. Changes that touch multiple nodes (folder move plus descendants' path derivation, bulk delete) are expressed as one transaction over a bounded subtree partition or as a saga with an intent row; the visible state is gated on a namespace sequence, and readers ignore uncommitted intents. Derived indexes (search, previews) are rebuilt from committed events and are never authoritative.

The outbox pattern bridges metadata and the rest of the system: the event row is written in the same database transaction as the node/version change, then an asynchronous relay publishes it. Relay retries produce at-least-once delivery; consumers dedupe by `(namespace_id, seq)`. This avoids the dual-write failure where a commit succeeds but an event is lost, which would leave a device permanently behind with no hint.

Deletes and restores follow the same rule. A delete writes a tombstone + event and does not touch blobs. Version restore creates a new version row pointing at an old manifest; no bytes are copied. Blob deletion is deferred, fenced, and reference-checked; if metadata commit and blob deletion race, the repair job can reconstruct a missing object from another replica or flag the version for restore from backup. The metadata DB is the ordering authority, and blobs are treated as repeatable immutable data.

### 8.4 Sharing, ACLs, and link capabilities

Permissions are evaluated on the **node hierarchy**, not stored as a single file flag. A grant attaches a role (`viewer`, `commenter`, `editor`, `owner`) to a user or group at a node; effective permission is the strongest role reachable through live ancestors, and a move recomputes membership lazily by path ancestry. Teams are principals; membership changes propagate through the same ACL invalidation feed. Every request to list, download, rename, share, or restore is checked against the effective role. This mirrors how large multi-tenant systems separate policy from storage; see [Security & Permissions](hld-security.md).

Share links are capabilities. The service stores only a hash of the token, plus node, role, expiry, optional password, download limit, and an `epoch`. Issuing a link returns the raw token once. Download through a link checks the token, expiry, password, and epoch, then issues a short-lived object URL or a CDN URL whose cache key includes the share epoch. Because a raw signed object URL cannot be revoked once issued, its TTL is capped at 15 minutes and it is single-object; a link viewer who loads a folder goes back through the share service for each object. Revocation bumps the epoch and invalidates authorization caches; the target poor-case revocation time is 60 s p99, bounded by cache TTL and invalidation fan-out. Public links can be cached at the CDN only under an epoch-scoped cache key, and purge-on-revoke is best effort with TTL as the hard bound.

Authorization caching is fail-closed for mutations and share-link issuance; for reads, an expired cache entry triggers a policy lookup before returning content. The cache holds decisions keyed by principal, node, and role version, with short TTL and event-driven invalidation, so a revoked team member does not retain access by replaying an old page. Responses that would disclose whether a file exists are uniform `404` for unauthorized principals. Private downloads bypass shared caches; only explicitly public link content and non-sensitive previews use shared CDN caching. This distinction is the main privacy control against cross-user cache leakage.

Alternative considered: embedding ACLs in the object-store key path and relying on bucket policies. It is simple for direct serving but slow to revoke at scale, hard to express inheritance, and tends to leak metadata through signed-URL scoping. Central policy + short-lived capabilities is easier to reason about and audit.

### 8.5 Version history, trash, retention, and restore

Versions are immutable metadata pointers to manifests. Restore of version N does not copy bytes; it inserts a new version N+1 whose manifest points at the same chunks and records the actor and reason. That keeps restore near-instant and storage-neutral, but means retention must count **all** live versions and manifests. A version's chunks stay referenced until no version or conflict copy points to them.

Deleting a file writes a tombstone and removes it from live listings; the subtree is hidden atomically per namespace. Trash keeps the node and history until the retention deadline. Restoring from trash conflicts with changes made at the original path: the service restores to the original name if free, otherwise to a conflicted sibling and reports the alternate path. A restored parent must exist; if an ancestor is gone, restore recreates the minimal ancestor chain as trash-restored nodes rather than silently placing the file at the root. Retention policy is per plan and per team; legal hold attaches to nodes and chunks and blocks hard deletion even for owners, with access to the hold itself audited. Deletion is not the same as legal erasure: holding entities must preserve until the matter closes, then run an ordinary purge.

Purge is a two-phase operation: mark the node/chunks logically deleted, wait past the retention and backup window, run reference checks and a fenced lease, then delete blobs and metadata. A restore that arrives in the grace window cancels the purge by bumping the state version; this is safe because purge checks the state under the lease. Client-facing "deleted forever" is therefore a claim about the retention source of truth, not an immediate physical wipe across every replica and backup. Backups themselves expire on a documented schedule, so the compliance answer states the maximum residual window rather than "zero copies".

### 8.6 Preview, search, and malware hooks

After a version commits, an asynchronous job may generate previews, extract text for search, and scan for malware. These jobs read a committed manifest, write derived artifacts under a separate derived-data namespace, and emit their own state transitions; they cannot mutate the original file version. Sharing and public-link activation consult the scan verdict and can mark a file quarantined until a verdict arrives (for risky types and public links). Search and preview queries are authorized with the same ACL service, so an index can never widen access. Preview and scan outages delay those features, not upload or sync. Derived artifacts are deletable and rebuildable, unlike primary bytes.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Chunking | Content-defined (Rabin/GEAR) | Fixed-size chunks | Survives insertions with bounded re-upload; fixed chunks are simpler but re-upload everything after an edit. |
| Dedup scope | Namespace-scoped by default; optional convergent global for enterprises | Global convergent dedup for everyone | Avoids equality/confirmation leaks across tenants; accepts lower dedup ratio and higher storage cost. |
| Sync transport | WebSocket push hint + cursor pull | Push full payloads or pure polling | Durable cursor makes correctness independent of notification delivery; pure polling at 12M devices wastes connections. |
| Conflict policy | Keep both as sibling versions | Last-write-wins or automatic merge | No silent data loss; clutter is recoverable. LWW is cheaper but unacceptable for primary data. |
| Metadata store | Sharded relational with per-namespace sequence | Global NoSQL/KV store | Supports transactions for node+version+ACL+outbox; NoSQL needs application-level transactions and ordering. |
| Blob ordering | Bytes first, metadata commit second; orphan GC | Metadata first, blob second | Prevents dangling references; accepts reclaimable orphans. Reverse needs readable "pending" states and retries. |
| Write concurrency | Conditional writes on entity version | Distributed lock or last-writer-wins | No lock service on the hot path; lock-based moves are fragile under partition. |
| Share authorization | Central ACL + short-lived capabilities | ACL baked into signed object URLs | Enables inheritance and revocation; signed URLs bound each download to a 15-minute window. |
| Link caching | Epoch-scoped CDN cache, private bypass | Cache all downloads in one shared cache | Prevents cross-user leaks; small hit-rate loss for private traffic. |
| Version restore | New pointer to old manifest | Copy bytes into a new object | Fast and storage-neutral; retention and chunk refcounting must include history. |
| GC | Refcount rows + fenced leases + grace | Immediate decrement/delete | Tolerates cross-store races and concurrent uploads; costs a delay and a repair job. |

## 9. Distributed Systems Considerations

- **Per-namespace ordering and cursors**: each committed mutation gets a monotonic `seq` in the same transaction as its change-log row. Devices consume in order and keep `acked_seq`; a gap triggers a re-fetch, and a cursor older than retention triggers a snapshot resync. Global ordering is deliberately not provided; it would create a central bottleneck with no user value.
- **Sharding and hot namespaces**: route by `hash(namespace_id)`; a team that grows into millions of files is split by node-tree partitions with a stable namespace sequence service. Hot keys are handled by splitting a namespace's subtree, not by global cache locks. Chunk indexes shard by hash prefix; change-feed partitions follow namespaces and time.
- **Optimistic concurrency, not distributed locks**: node mutations use conditional updates on an entity version; a stale write returns the new head. If a multi-node operation needs mutual exclusion, use a lease with a fencing token and validate the token on every write, so a paused worker that resumes cannot commit after losing its lease. This applies to GC and upload-session cleanup.
- **Idempotency**: chunk uploads are idempotent by content hash; metadata writes are idempotent by client `Idempotency-Key` stored with the result; change-log consumers dedupe by `seq`. Retries resend the same key and get the original outcome instead of a duplicate version or share.
- **Event delivery semantics**: the outbox relay is at-least-once; ordering is guaranteed per namespace by the log, not globally by the broker. Consumers must be idempotent; there is no exactly-once illusion across databases, object storage, and brokers. See [Messaging & Async](hld-messaging.md).
- **Strong versus eventual visibility**: namespaces are strongly consistent at their home region; another region serves reads from replicas and may lag, but its writes route to the home region or fail over only with an explicit epoch. Permission revocation is strongly ordered in the control plane and bounded by cache TTL in the data plane; search, previews, audit exports, and capacity counters are eventual.
- **Backpressure and retry**: upload and sync services shed load with `429`/`503` and `Retry-After`; clients use bounded queues, exponential backoff with jitter, and circuit breakers so a metadata outage does not turn into a reconnect storm. Large downloads use range requests tied to object storage bandwidth rather than API threads.
- **Clocks**: ordering uses sequence numbers, not wall-clock timestamps. Device mtimes are untrusted metadata; lease expiry uses a monotonic clock with a safety margin so clock skew cannot let two workers both hold a lease.
- **Failure-domain discipline**: every acknowledgement means "durable on the node that owns the cursor", not "probably in memory"; notifications are hints and may be dropped. Any projection built from the change feed (search, previews, hash indexes) must be rebuildable from the log and the metadata source of truth.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| API app or edge node failure | Health probes, 5xx rate, client retries | Some requests fail; in-flight chunk PUTs may abort | Other nodes serve; clients retry with jitter; sync falls back to long poll | Replace nodes; operations are idempotent | No commit lost; duplicate requests return original result. |
| Metadata DB primary failover | Consensus leader loss, latency/error SLOs | Brief write errors and stale reads in the shift | Reads from healthy replicas where allowed; writes fail until election | Automatic leader election; clients retry from cursor | A write that returned success is committed; ambiguous timeouts are retried with the same idempotency key. |
| Metadata DB region-wide outage | Region health and replication lag | Primary-region namespace writes unavailable | Read-only for already-replicated data; upload can still stage chunks | Promote DR replica with an epoch; clients route to new home | Potential RPO window of up to 15 min; fencing epoch prevents split-brain writes. |
| Object-store outage or slow path | Error/latency and availability probes | Upload complete blocked; downloads fail or are slow | Existing reads may serve from CDN; clients pause upload queue with backoff | Retry; if data is durable, commit later; rebuild from replicas | Must not mark chunks committed on failed writes; orphan cleanup after recovery. |
| Cache failure | Hit-rate drop, error rate | Higher latency, more DB/ACL load | Services fail closed for authorization and serve no cached data | Warm from source; protect DB with concurrency limits | Stale authorization decisions are not served once cache is bypassed. |
| Notification gateway or broker failure | Connection drops, publish lag | Devices do not get push hints | Clients still poll with cursor; previews/scans lag | Redeliver feed from durable log; backfill consumers | At-least-once delivery; a missed hint cannot lose a committed change. |
| Network partition: client offline | Heartbeats, cursor age | Device cannot sync or download | Local editing queues; UI shows offline state | Catch up from cursor or snapshot; conflicts kept both | Partitioned clients may fork content; convergence rule preserves both sides. |
| Availability-zone failure | AZ health, replication lag | Some nodes/leaders unavailable | Surviving AZs serve; capacity reduced | Quorum election, replace capacity, reshard if needed | Synchronous intra-region replication protects acknowledged writes. |
| Regional outage | Cross-region replication health | Home-region namespaces unavailable | Non-home namespaces continue; read-only where allowed | DR promotion, DNS/route switch, epoch bump, rebuild indexes | RPO <= 15 min; lagging namespaces are flagged rather than silently accepting loss. |
| Data corruption / bad deploy | Checksum scrub, canary errors, invariant checks | A version may read incorrectly or fail | Serve from another replica; quarantine bad object; roll back code | Repair from replicas/backups; replay change log; rebuild derived indexes | Metadata invariants and blob hashes decide truth; never auto-repair by overwriting user data. |
| Incomplete upload / session crash | Session state, stale-chunk age | Resume must re-send a few chunks | Existing chunks reused; client asks for missing list | Session expiry reclaim; GC orphan chunks after grace | No version is visible until complete commits; staging is idempotent. |
| Key-management outage or rotation bug | KMS errors, decrypt failure rate | Downloads and scans may fail for affected keys | Serve already-authorized hot data if cached plaintext is not stored; pause writes needing new keys | Retry; roll back rotation; rewrap with prior key version if safe | Key version in metadata must match; never delete old key material until rewrap completes. |

Recovery semantics: metadata is the durable order and visibility authority; blobs are immutable content recoverable from replicas, with checksums for verification. Every repair (index rebuild, preview regeneration, GC, deletion) is idempotent and driven from committed metadata plus the change log, not from a mutable "current state" cache. Ambiguous requests are safe because writes carry idempotency keys and chunks are content-addressed.

## 11. Security & Compliance

- **Identity and authorization**: OIDC/OAuth with MFA for admins; tokens scoped to account, device, and capability. Effective ACL checked on every control-plane read and before signing any URL; public-link scopes carry only the granted node subtree and role. Admin actions are separately authorized and audited. See [Security & Permissions](hld-security.md).
- **Tenant isolation**: namespace partitioning in metadata, per-namespace keys in the default mode, and namespace-scoped dedup prevent a hash index from becoming a cross-tenant oracle. Object keys are opaque and never user-guessable paths. Metrics and logs use hashed tenant identifiers; support tooling accesses are time-boxed, approved, and audited.
- **Encryption**: TLS 1.2+ in transit between client, edge, services, and object store; envelope encryption at rest with per-object data keys wrapped by namespace keys. Chunk objects are immutable ciphertext; manifests include codec and key version. Key rotation rewraps data keys and supports lazy re-encryption; KMS access is logged and separated by environment.
- **Signed URLs and links**: single-object, short-lived (15 minutes), scoped method, and never listing-capable. Share-link tokens are stored hashed, support expiry, passwords, and download limits, and revocation bumps an epoch. Private content never enters a shared CDN cache.
- **Abuse and malware**: upload rate limits per account and per IP; asynchronous malware scanning with quarantine before public sharing for risky types; content-type and size validation; detection of public-link enumeration and bulk exfiltration patterns. Legal takedown and copyright workflows remove or block objects while preserving an audited copy for the process. Sharing-spam controls can restrict link creation for new or flagged accounts.
- **Audit and privacy**: append-only audit events for login, ACL grants, link creation/access, downloads by privileged actors, deletes, restores, legal holds, and admin policy changes; retention aligned with contractual and legal needs. Logs redact file names where possible and never include content. PII minimization: store only account identifiers and necessary device metadata.
- **Deletion, legal hold, residency**: deletion requests remove live and historical content subject to retention, backups, and legal holds; the response states the maximum residual window. Legal holds block purge for both nodes and chunks until released by an authorized reviewer. Namespace home region is recorded; metadata and blobs for a residency-bound namespace are not replicated to a non-permitted region except under an approved DR exception. Compliance regimes (GDPR/CCPA-style, SOC 2 / ISO 27001-style) are **assumptions** to confirm with legal, not invented certifications.

## 12. Observability & Operations

- **SLIs/SLOs**: upload completion success and p95 API latency; download URL issuance latency; chunk upload failure rate; sync delivery lag (event commit to device ack, p95) and cursor age; change-feed publish lag; conflict-copy rate; trash/version restore success; ACL decision latency and cache invalidation lag; metadata DB p99 write latency; object-store 5xx and checksum mismatch rate; replication lag; GC backlog; malware scan latency. SLOs follow Section 3, with error budgets budgeted per path so a metadata incident does not silently consume the upload budget.
- **Alerting**: page on burn-rate spikes, replication lag beyond RPO, sustained change-feed lag, object-store checksum mismatch, metadata failover, ACL invalidation lag, GC work exceeding its window, and rising sync error rates by client version. Ticket on cost anomalies and storage tiering drift.
- **Metrics and logs**: structured logs with request ID, trace ID, operation, status, latency, and hashed namespace ID; never content or raw file names unless needed for an authorized audit. High-cardinality dimensions (file ID, chunk hash, device ID) go into traces or sampled event logs, not metric labels. On-call dashboards split read/write paths and regions.
- **Tracing**: propagate trace and idempotency IDs from client through gateway, metadata, upload, and async workers; link the upload session to the committed version. For sync, trace commit-to-notify-to-ack with queue lag and device-side correlation where a client reporting SDK permits it.
- **Deploy, rollback, and flags**: metadata schema changes are additive and dual-written/dual-read before removing old fields; features such as aggressive chunking, shared-link CDN caching, or global dedup are behind flags and canaries. Roll forward on additive schema, roll back code only while old and new formats are compatible. Canary uploads and sync on internal namespaces before global rollout; validate checksum invariants and restore drills.
- **Capacity and headroom**: track ingest and egress against provisioned object-store throughput, metadata shard write rate, broker partition count, connection density, and 30-day storage growth. Run quarterly restore, failover, and deletion drills. Maintain region headroom for N+1 failure and a documented shard split threshold.

## 13. Cost Optimization

- **Storage is dominant**: at year 5, ~570 PB of physical content (190 PB unique x 3 copies) is on the order of 570M GB. At an illustrative 0.02 USD/GB-month that is about 11.4M USD/month; moving 60% to an infrequent/cold tier at 0.004 USD/GB-month lowers the illustrative bill to roughly 5.9M USD/month. Tiering is driven by access age, excluding active shared links and legal holds.
- **Dedup and compression** directly buy back bytes. The 30% reduction assumption means ~25 PB/year of unique content and ~76 PB/year with replicas are avoided at year 1; the savings grow with the cumulative base. Cross-tenant convergent dedup would save more but is an explicit enterprise privacy trade-off, not a default cost lever.
- **Egress**: 120 TB/day total download egress is ~3.6 PB/month. Origin egress at 0.08 USD/GB would be about 288k USD/month; offloading 70% to a CDN at 0.02 USD/GB reduces the illustrative total to about 137k USD/month. Private content must not be edge-cached for privacy, so CDN value comes from public links and repeat/preview traffic.
- **Operations and compute**: request charges for chunk PUT/GET, metadata transactions, cross-region replication transfer, preview generation, and scanning. Batch previews and scans, compress manifests and change payloads, coalesce change-feed pages, and avoid per-chunk database round trips by batching index writes. Log cardinality and audit export volume are second-order but can grow unboundedly.
- **Architectural trade-offs that save money**: keep bytes out of application servers via signed URLs; keep metadata small via immutable pointers to manifests; restore by pointer rather than copying; reclaim incomplete chunks after a grace period; avoid always-hot replicas for cold data; and charge/attribute storage to the owning namespace so dedup, tiering, and egress costs are visible per paying unit. Unit economics should be reviewed per paying user and per GB-month, not just as a total bill.

## 14. Scalability & Evolution

- **10x (200M DAU, ~4B sync events/day, ~231k/s peak)**: metadata shards grow by count and split by namespace; change feed needs more partitions but ordering stays per namespace. Concurrent connections reach 120M, so notification gateways become a cell-based fleet and the hint service gets its own scaling unit. Chunk index writes need prefix splitting and batching; the object-store throughput plan is the main cost. The per-namespace sequence service is the first write bottleneck; split very hot teams by subtree while keeping a stable namespace cursor.
- **100x (1B DAU, ~40B events/day)**: a single primary-region metadata database, a single broker cluster, and one global dedup index no longer fit. Move to cells with namespace homing, independent metadata clusters per cell, regional change feeds, and a global control plane that only routes namespaces and manages region placement. Hot namespaces split again; cross-cell sharing needs a federation directory or explicit cross-cell capability tokens. Snapshot and cursor retention must be rebuilt from object storage so devices can resync even in a new cell.
- **What breaks first**: per-namespace sequence throughput, connection density, change-feed retention versus offline devices, chunk-dedup index hot keys, GC lag, and cross-region replication bandwidth. Each has a clear next step: subtree split, connection gateway sharding, longer snapshot path, index prefix sharding, GC parallelization, and selective replication for hot/cold classes.
- **Evolution path**: add new entity types as additive metadata with dual-write; support new manifest/chunking formats per namespace version; add regions by taking a namespace snapshot and replaying changes with an epoch; migrate shards online by copying a namespace's metadata and cold blobs, then switching the home pointer. New media previews and search are consumers of the change log, not changes to the core commit path.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 resumable durable upload/download | Upload service, chunk service, object storage | Content-addressed chunks, signed URL PUTs, idempotent session complete, commit after bytes | Incomplete upload / session crash; object-store outage | Fault-injected resume tests at 30/60/99%; hash equality on 10k files |
| FR2 cross-device sync | Metadata outbox, change feed, sync service, notification gateway | Per-namespace sequence, durable device cursor, at-least-once delivery, push hint plus pull | Notification broker failure; network partition / offline device | Delivery-lag SLO; offline 7-day catch-up drill; duplicate-seq idempotency test |
| FR3 namespace operations | Metadata service, sharded metadata DB | Conditional writes on node version, transactional node+outbox, subtree moves with intent state | Metadata DB primary failover | Concurrent rename/move fuzz tests; orphan-node invariant checks |
| FR4 sharing and permissions | Sharing and ACL service, policy cache, CDN | Inherited ACL roles, hashed link tokens with expiry/epoch, short-lived signed URLs | Cache failure; revoked grant during cache lifetime | Red-team cross-tenant tests; revocation latency measurement; link expiry tests |
| FR5 conflict safety | Sync service, metadata service | Base-version precondition, keep-both sibling versions, deterministic naming | Network partition between devices | Concurrent edit matrix; verify no accepted content is missing |
| FR6 version history and restore | Metadata service, version/trash state, GC workers | Immutable version pointers, trash tombstones, restore-as-new-version, retention classes | Data corruption / bad deploy; deletion during legal hold | Restore drill; pointer-equality check; legal-hold blocking test |
| FR7 secure deduplicated storage | Chunk service, object storage, KMS | Namespace-scoped dedup, compression before encryption, envelope encryption, key versions | Key-management outage or rotation bug | Encryption coverage audit; dedup-ratio report; rotation test with old-key reads |
| FR8 previews and discovery hooks | Async workers, search index, sharing ACL | Post-commit jobs write rebuildable derived artifacts; scan verdict gates share; authz on query | Broker failure delaying scan/preview | Rebuild-from-log test; denied-content search tests; quarantine tests |
| NFR availability | Edge, metadata, sync, notification fleet | Multi-AZ replicas, stateless gateways, retries, regional failover | Availability-zone failure; regional outage | Chaos drills and monthly SLO review |
| NFR latency | Metadata service, CDN, signed URLs | Local per-namespace reads, connection pooling, direct edge delivery | Object-store slow path; cache failure | p50/p95/p99 histograms by path and region |
| NFR durability | Object storage, checksums, scrubber, replicas | 3x replication, checksum on write/read, periodic scrub, cross-region copy | Object corruption / bit rot | Quarterly scrub report; restore from replica exercise |
| NFR consistency | Metadata DB, change feed, sync service | Transactional namespace sequence, committed-only reads, cursor ordering | Metadata failover; replica lag | Linearizability checks per namespace; sync gap and ordering tests |
| NFR security and privacy | ACL service, KMS, signed URLs, CDN policy | Default-deny authorization, per-tenant keys, private-bypass CDN, token hashing | Unauthorized access attempt; cache failure | Penetration tests; cross-tenant isolation review; URL TTL audits |
| NFR cost efficiency | Object storage tiering, CDN, chunk service | Dedup, compression, age-based tiering, 70% CDN offload | Cost anomaly from hot data or mis-tiering | Monthly unit-cost review; tiering dashboards |

## 16. Interview Follow-Up Questions

**1. What changes when one team grows from a thousand files to ten million files?** Split the namespace's node tree into subtree partitions while keeping a stable namespace-level sequence allocator, then move the hot subtree to its own shard. Listing becomes path-scoped with keyset pagination; change feed partitions by namespace and time; GC and ACL inheritance must become subtree-aware so a move does not scan the whole tree. The interview point is to name the write serialization bottleneck, not just add database replicas.

**2. Why not use last-write-wins and avoid conflict copies?** Because it silently discards accepted user content, which is the one outcome a storage product cannot tolerate. The cost is user-facing clutter and extra version/refcount complexity; the benefit is deterministic safety under partitions and clock skew. For editable text, a CRDT or operational document model is better, but that is the separate [Google Docs](frontend-google-docs.md) product path.

**3. Explain the trade-off between global deduplication and privacy.** Global dedup with convergent encryption saves the most storage but turns content hashes into equality oracles across tenants and exposes low-entropy files to confirmation attacks. Namespace-scoped dedup with per-namespace keys gives up cross-tenant savings for a clean isolation boundary. The right answer states the threat model and the explicit enterprise opt-in, rather than claiming dedup is free.

**4. A device reports that it missed a file, but its cursor is far behind and the change log retention window has passed. What do you do?** Acknowledge that cursor-only replay cannot recover; fall back to a transactional snapshot enumeration with a snapshot cursor, then resume the change feed from that point. The snapshot must be consistent with the sequence (take it at a known seq), and the client must reconcile locally by file ID and hash. Metrics should alert on cursor age before this happens.

**5. The metadata database fails over mid-upload. What happens to the client's upload and version?** Chunks are staged and idempotent; the metadata commit either committed or did not, and the client retries with the same idempotency key. If the first attempt committed and the response was lost, the retry returns the same version; if it did not commit, it commits once. A stale `base_version` on retry produces a conflict copy instead of overwriting. This is why "bytes durable first, metadata second" and idempotent writes matter.

**6. A bad deploy starts returning empty file listings, and some clients begin deleting local files. How do you recover?** Disable the listing path via flag, roll back, and stop clients from treating deletions as authoritative until the service can prove the metadata state. Clients should require tombstones/change events, not infer deletion from a missing listing; local deletion of synced files with unsynced content must be explicit. Recovery replays committed changes and repairs indexes; objects untouched by torn metadata remain in object storage, so data loss is bounded to client-side actions and must be prevented by protocol design.

**7. Legal wants a user's files deleted, but a legal hold applies to some of them. Conflict?** Hold wins for the held nodes; the rest are purged. The response must articulate the distinction between "deleted from the product" and "physically erased from all backups," and state the maximum residual window. The hold itself is audited and released through an authorized workflow.

**8. How would you cut storage cost 30% without losing functionality?** Tier cold data after an access-age policy, improve chunking parameters and compression profiles, increase namespace-scoped dedup coverage, and audit long-tail versions and incomplete chunks. Cross-tenant dedup is the tempting option but raises the privacy trade-off; it should be a policy decision, not a silent optimization. Keep restores pointer-based so cost reduction does not break version history.
