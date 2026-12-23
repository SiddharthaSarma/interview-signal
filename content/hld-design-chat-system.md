# Real-World Design: Chat & Messaging System (WhatsApp / Slack)

Chat is the canonical real-time system: users expect a message to appear immediately in the right order, survive a lost phone or a datacenter fault, stay readable on every device, and carry photos and documents without blocking the conversation. WhatsApp, Telegram, Slack, and WeChat all answer the same core question — **what exactly does the server promise when it acknowledges a write?** — with different trade-offs for privacy and moderation.

This note designs a global messaging service at 500M DAU, 50M concurrent connections, and 20B messages/day. It defines the durable write contract, group fan-out tiers, multi-device synchronization, presence, media, and optional end-to-end encryption (E2EE) — and states where each guarantee ends.

## 1. Problem Statement, Actors & Scope

Design real-time 1:1 and group messaging with durable delivery, strict per-conversation ordering, delivery/read receipts, presence, and media sharing across mobile, web, and desktop clients. Messages must remain recoverable after client disconnects or datacenter failures, and acknowledged messages must not be lost under the stated failure model.

### Actors and stakeholders

- **End users:** send and receive on multiple devices; manage privacy, receipts, blocking, and media.
- **Group admins and members:** manage membership, permissions, and group size tiers.
- **Platform/SRE:** operate gateways, storage, fan-out, failover, and capacity.
- **Trust & Safety and compliance:** abuse handling, legal hold, deletion and eDiscovery requests (subject to E2EE limits).
- **Third parties:** APNs/FCM for push, object storage/CDN for media, KMS/HSM for keys, malware and abuse scanners.

### Core use cases

- Send a 1:1 or group message and receive a durable **Sent** acknowledgement.
- Sync missed messages on reconnect and across all devices of one user.
- Deliver/read receipts and unread counts for conversations.
- Show presence and last-seen with user-controlled visibility.
- Send and view media with asynchronous processing and scanning.
- Edit, delete, report, block, and optionally enable E2EE.

### In scope

Real-time text messaging over persistent connections; 1:1 and groups up to 500 members; large broadcast channels; per-conversation ordering; durable storage and offline delivery; multi-device sync; receipts, presence, media; optional per-conversation E2EE; rate limits, abuse controls, and operational visibility. The system is deployed as a multi-AZ, multi-region cell-based service with one home region per conversation for ordering.

### Out of scope

Voice/video calls, payments, stories/status, ranking or semantic search, on-device contact discovery, general-purpose BI, and a full eDiscovery platform. Voice/video and live streaming would be separate media-plane designs.

### Assumptions and constraints

All numeric inputs below are **assumptions** unless marked otherwise; targets and derived values are labelled in section 4.

- 500M DAU, 50M concurrent connections at peak, 40 messages/user/day = 20B messages/day.
- Text payload average 200B including metadata; 5% of messages carry media averaging 100KB; average of 8 destination devices/recipients per message for async fan-out.
- Peak-to-average message ratio 2.2x; 1.4x annual traffic growth (about 5.4x after five years, rounded to 5x).
- Server message history default 1 year; idempotency window 7 days; media per-attachment limit 100MB (images 16MB, video 64MB); deletion completes within 30 days unless legal hold applies.
- Multi-region deployment with conversations pinned to a home region; cross-region replication is asynchronous. Availability SLO is an engineering target, not a contractual promise.
- Regulatory assumptions: GDPR-like deletion/access rights, data-residency requirements for some regions, and legal-hold obligations. These must be confirmed by counsel; E2EE limits content compliance.

## 2. Functional Requirements

FR1–FR4 are P0; FR5–FR8 are P1.

- **FR1 (P0) — Durable, ordered send:** An authenticated member can send text to a 1:1 or group conversation. A **Sent** acknowledgement is returned only after the message is durably committed. Acceptance: a Sent message is retrievable by the sender or any member from any device after reconnect; a retry with the same client message ID does not create a duplicate; messages in a conversation appear in server-assigned sequence order.
- **FR2 (P0) — Conversations and groups:** Users can create 1:1 conversations and groups of 2–500 members, with membership-based authorization. Large broadcast channels (over 10,000 subscribers) are supported for read/fan-out-on-read delivery. Acceptance: a 500-member group message becomes visible to all members with per-member unread tracking; membership removal stops new access.
- **FR3 (P0) — Multi-device sync and mutation propagation:** A user can be signed in on multiple devices and reconnect after going offline. Clients catch up by per-conversation sequence cursor; edits, deletes/unsend, and membership changes propagate to every device. Acceptance: reconnect from a cursor returns all missed events in order, duplicate events are harmless, and stale cursors receive a resync directive. Server history is available for the documented retention window.
- **FR4 (P0) — Receipts and unread counts:** The sender sees Delivered and Read states for messages (subject to privacy settings), and members see unread counts. Acceptance: receipt updates are monotonic and idempotent; a group shows an aggregate count rather than one event per member; disabled receipts do not reveal read state.
- **FR5 (P1) — Media messages:** A member can attach allowed media within size limits, send it as a message without blocking the conversation, and see processing/scan status. Acceptance: upload URLs expire; unscanned or infected media is not viewable; the message and media survive reconnects; recipients play/download via CDN.
- **FR6 (P1) — Optional E2EE:** A conversation can be created or enabled in E2EE mode, where only member devices can decrypt message content and media. Acceptance: the server stores and serves ciphertext only; new devices require key exchange/verification; encryption state is visible to members.
- **FR7 (P1) — Presence and last-seen:** Users can see whether a contact is online and their last-seen time when privacy settings allow it. Acceptance: truly offline clients turn offline within a bounded TTL; last-seen never regresses; visibility can be disabled per user.
- **FR8 (P1) — Abuse and moderation controls:** Users can block/report a user or message; senders are rate-limited; groups admins can remove members; the platform can action spam and malware. Acceptance: blocking prevents new 1:1 messages; reports enter a review queue with evidence; rate-limit responses are retryable. In E2EE conversations moderation evidence is reporter-supplied.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Send and sync API success rate | 99.99% monthly (target); 99.9% for presence/push (target) | 99.99% leaves about 4.4 minutes/month; presence is allowed a looser bound. |
| Latency — send ACK | p50 / p95 / p99, same region | 120 ms / 300 ms / 800 ms (target) | ACK waits for a durable quorum commit; cross-region devices use a relayed path. |
| Latency — online delivery | p95 / p99 after ACK | 500 ms / 2 s (target) | Online recipients should see the message near-real-time. |
| Latency — sync/history | p95 for a 100-message page | 200 ms (target) | Sequence-ordered storage should make catch-up cheap. |
| Throughput | Accepted message writes at peak | 500k messages/s sustained (derived from section 4) | Must absorb 2.2x the 20B/day average. |
| Scalability | Headroom and growth | 2x headroom at 70% utilization; 10x through conversation partitioning (target) | Avoid a redesign for one year of growth. |
| Durability | Loss of acknowledged messages | RPO 0 for Sent messages within the home region across one AZ/node failure (target); cross-region RPO at most 5 minutes (assumption) | Quorum persistence defines the Covered failure model; region loss is a separate bound. |
| Consistency and ordering | Per-conversation order; receipts/presence freshness | Strict monotonic sequence per conversation (guarantee from the sequencer); receipts p95 within 2s, presence p95 within 5s (target) | Ordering is the product-visible correctness property; other states are eventually consistent. |
| Security and privacy | Transport, storage, E2EE, authorization | 100% TLS; AES-256 at rest; E2EE content never plaintext on server (target) | Chat content and social graph are sensitive. |
| Disaster recovery | RTO / RPO for home-region loss | RTO 30 minutes / RPO 5 minutes (target/assumption) | Home-region failover needs a metadata handoff and async replica catch-up. |
| Observability | Coverage and alerting | 100% of failed requests traced; SLO burn alerts on every golden signal (target) | Debugging a distributed send path without correlation is impractical. |
| Cost efficiency | Unit economics | Text <= USD 1.00 per 1M messages; media delivery <= USD 0.03/GB at the CDN (target) | Media egress and replicated storage dominate spend. |
| Retention | History and deletion | 1-year default history; deletion request effective within 30 days, backups within 35 days (target/assumption) | Balances recall with privacy and storage cost. |

## 4. Capacity Estimation

**Inputs (assumptions):**

- 500M DAU, 40 messages/user/day → $20\text{B messages/day}$.
- Peak factor 2.2x; payload 200B; 5% media at 100KB average; average 8 destination sessions per message; 50M concurrent WebSocket connections.
- Assumed 3x replication for the message log plus ~1.3x compaction overhead; object storage ~1.5x erasure/encoding overhead and ~1.3x transcoding variants.

**Derived throughput and bandwidth:**

- Average: $20\text{B}/86{,}400 \approx 231\text{k msg/s}$; peak $231\text{k} \times 2.2 \approx 509\text{k msg/s}$.
- Text write volume: $20\text{B} \times 200\text{ B} = 4\text{ TB/day}$ logical; $\approx 1.46\text{ PB/year}$. With replication and compaction: $4 \times 3 \times 1.3 \approx 15.6\text{ TB/day} \approx 5.7\text{ PB/year}$.
- Text bandwidth: $4\text{ TB/day} \approx 370\text{ Mbps}$ average, about $\approx 815\text{ Mbps}$ at peak.
- Media: $5\% \times 20\text{B} = 1\text{B media/day}$; $1\text{B} \times 100\text{ KB} = 100\text{ TB/day}$. With variants and erasure coding, about $195\text{ TB/day}$, or $\approx 71\text{ PB/year}$. Assuming recipients download about 2x the upload bytes, CDN egress is about $200\text{ TB/day}$ ($\approx 18.5\text{ Gbps}$ average, roughly 40 Gbps peak).
- Async fan-out: $20\text{B} \times 8 = 160\text{B delivery/inbox hints/day}$. At ~50B per hint this is ~8TB/day, an ephemeral delivery layer with TTL (not the durable source of truth).
- Connections: $50\text{M} \times 20\text{ KB}$ (kernel socket plus TLS/app buffers) $\approx 1\text{ TB}$. A 32GB gateway pod with 16GB budgeted for connections holds about 800k connections; 63 pods minimum, deployed as 128 for 2x headroom and AZ spread.
- Presence: $50\text{M}/15\text{ s} \approx 3.3\text{M heartbeats/s}$; gateways batch these before updating presence state.
- Read:write: assume ~3:1 sync/read requests to sends; fan-out adds ~8 asynchronous delivery copies per message, so the system is write-heavy even though the user experience is read-heavy.

**Growth and retention:**

- 1 year at 1.4x: ~28B messages/day, ~324k/s average, ~713k/s peak.
- 5 years at $1.4^5 \approx 5.4$ (round to 5x): ~100B messages/day, ~1.16M/s average, ~2.5M/s peak, ~250M concurrent connections; physical text storage about $5.7 \times 5.4 \approx 31\text{ PB/year}$ and media on the order of $71 \times 5.4 \approx 380\text{ PB/year}$.
- Retention reconciliation: text and media metadata retain 1 year by default; media originals are hot for 30 days and then archived to cold storage for the retention period, with thumbnails/variants served from CDN. Legal hold may extend retention and must be accounted for separately. Media accounts for more storage and egress than text by more than an order of magnitude.

**Architectural implications:** one primary database cannot absorb writes; conversations must be partitioned with a per-conversation writer, media must bypass application servers through object storage/CDN, gateways need connection density planning, and presence must be coalesced and durable last-seen must be written separately.

## 5. API Design

All REST endpoints require `Authorization: Bearer <access-token>` bound to a device session; internal calls use mTLS. The WebSocket handshake authenticates with the same token. Conversation membership and E2EE capability are checked on every request.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/v1/conversations/{conversation_id}/messages` | Member + device session | Send a text/media message; idempotent on `client_message_id`. |
| `GET` | `/v1/conversations/{conversation_id}/messages` | Member | Cursor/sequence pagination of history and mutations. |
| `GET` | `/v1/sync` | Authenticated devices | Batch conversation-list and per-conversation cursors for reconnect. |
| `POST` | `/v1/conversations/{conversation_id}/receipts` | Member | Idempotent delivered/read watermark updates. |
| `PATCH` / `DELETE` | `/v1/conversations/{conversation_id}/messages/{message_id}` | Sender within policy window | Edit or delete-for-everyone; appends a mutation record. |
| `POST` | `/v1/media/uploads` | Member | Create an upload intent and receive a pre-signed upload URL. |
| `POST` | `/v1/media/uploads/{upload_id}/complete` | Member | Finalize upload; verify checksum/size and enqueue scan/transcode. |
| `POST` | `/v1/presence/heartbeat` | Device session | Lightweight presence refresh (WebSocket ping also refreshes). |
| `GET` | `/v1/presence?user_ids=...` | Authenticated | Query allowed presence/last-seen. |
| `GET` | `/v1/stream` (WebSocket upgrade) | Device session | Real-time send, delivery, receipt, presence, and mutation events. |

**Send and sync examples:**

```http
POST /v1/conversations/8d4f.../messages
Authorization: Bearer <token>
Idempotency-Key: 6b1d3c0e-...
Content-Type: application/json

{"client_message_id":"6b1d3c0e-...","type":"text","content":"on my way","client_ts":"2026-01-01T10:00:00Z"}
```

```json
{"message_id":"c92e...","sequence_id":1712345678901234567,"state":"SENT","media_status":null}
```

Reads use `GET /v1/conversations/{id}/messages?after_seq=...&limit=100`; the response is:

```json
{"messages":[{"sequence_id":1712345678901234567,"message_id":"c92e...","sender_id":"a1...","type":"text","content":"on my way","state":"ACTIVE"}],"next_cursor":{"after_seq":1712345678901234567},"has_more":false}
```

A retry with the same `client_message_id` returns the original `message_id` and `sequence_id` with `200 OK`; a new write returns `201 Created`. Sequence IDs are monotonic per conversation and may have gaps after failures; clients must not assume they are contiguous.

**Media flow:** `POST /v1/media/uploads` returns `{upload_id, upload_url, method, expires_at, required_headers}`. The client uploads directly to object storage, then calls `/complete`; the message send references `media_id`. Signed URLs expire in 15 minutes and are single-purpose.

**Errors, idempotency, pagination, limits, and versions:**

- Cursor pagination uses `after_seq`/`before_seq` with a maximum page of 200; no offsets. A cursor older than the retention boundary returns `410 RESYNC_REQUIRED` with a safe snapshot marker.
- Error codes map to recovery: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 NOT_A_MEMBER_FORBIDDEN`, `404 NOT_FOUND`, `409 EDIT_WINDOW_EXPIRED`, `413 MEDIA_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`, `429 RATE_LIMITED` (with `Retry-After`), `503 TEMPORARILY_UNAVAILABLE` (retry with same key), `504 COMMIT_TIMEOUT` (outcome unknown; retry same key).
- Rate limits: 10 messages/s sustained and 50 burst per device, plus per-user group/media limits; presence updates are coalesced. HTTP `429` and WebSocket error frames carry retry hints.
- Versioning: `/v1` path prefix; WebSocket capability negotiation via a `features` list; JSON fields are additive. E2EE clients advertise support and key versions; an unsupported client is denied an E2EE conversation rather than silently downgrading.

## 6. Data Model

**Entities and ownership:** conversations (membership, type, tier, E2EE mode, home region), messages (immutable send events plus append-only mutation records), message-idempotency mappings, memberships and per-user conversation index, per-device sync/receipt cursors, presence/last-seen, and media metadata. The message log is the durable source of truth; inbox hints are rebuildable delivery caches.

```sql
CREATE TABLE messages_by_conversation (
    conversation_id uuid,
    sequence_id bigint,
    message_id uuid,
    sender_id uuid,
    sender_device_id uuid,
    client_message_id uuid,
    type text,                 -- TEXT, IMAGE, VIDEO, DOCUMENT, MUTATION
    content text,
    media_id uuid,
    reply_to_sequence bigint,
    target_message_id uuid,    -- for edit/delete mutations
    mutation_type text,
    state text,                -- ACTIVE, EDITED, DELETED
    created_at timestamp,
    edited_at timestamp,
    PRIMARY KEY ((conversation_id), sequence_id)
) WITH CLUSTERING ORDER BY (sequence_id DESC);

CREATE TABLE message_idempotency (
    conversation_id uuid,
    sender_id uuid,
    client_message_id uuid,
    message_id uuid,
    sequence_id bigint,
    created_at timestamp,
    PRIMARY KEY ((conversation_id, sender_id), client_message_id)
) WITH default_time_to_live = 604800;

CREATE TABLE receipt_watermarks (
    conversation_id uuid,
    user_id uuid,
    device_id uuid,
    delivered_seq bigint,
    read_seq bigint,
    updated_at timestamp,
    PRIMARY KEY ((conversation_id, user_id), device_id)
);

```

```sql
CREATE TABLE media_metadata (
    media_id uuid PRIMARY KEY,
    conversation_id uuid,
    sender_id uuid,
    object_key text,
    mime text,
    size_bytes bigint,
    sha256 text,
    encryption_mode text,
    scan_status text,          -- PENDING, CLEAN, BLOCKED
    processing_status text,    -- PENDING, READY, FAILED
    variants map<text, text>,  -- thumbnail, transcode, encrypted blob keys
    retention_until timestamp
);

```

- **Partitioning and replication:** `conversation_id` is the partition key and home-region shard key; messages replicate synchronously across three AZs at `LOCAL_QUORUM` in the home region, with async cross-region replication. `message_idempotency` is partitioned by `(conversation_id, sender_id)` so retries from the same sender are local and cheap. Conversation metadata is a row keyed by `conversation_id` (type, tier, member count, E2EE mode, home region, owner epoch, last sequence); membership rows are partitioned by conversation, and the per-user conversation index is partitioned by `user_id` for a single-partition conversation list. Receipts are partitioned per `(conversation_id, user_id)` to avoid one hot partition for a 500-member group.
- **Indexes:** no secondary index on the hot message table; access is always by conversation and sequence. The per-user conversation index and device cursor table are explicit read models. Media lookup is by `media_id`; object storage keys include conversation and date for lifecycle management.
- **Presence:** `presence` lives in Redis with a TTL; durable `user_last_seen(user_id, last_seen)` is updated monotonically (server timestamp, `max` semantics) and is not in the message log.
- **Lifecycle:** messages and media metadata default to a 1-year retention job; edits/delete produce tombstones and are purged after the deletion window; idempotency rows expire after 7 days; inbox hints expire after 7 days; media staging objects expire after 24 hours; deleted media is eligible for purge after the conversation retention policy. Legal hold copies are isolated and access-audited. Backups expire within 35 days unless held.
- **Schema evolution:** additive columns first; new access patterns get new tables rather than new indexes on `messages`. Partition keys never change in place. Migrations use dual-write to a v2 table, backfill by sequence range/time bucket, shadow reads, then cutover; mutation/retention jobs are idempotent. E2EE fields are nullable/additive so clients can roll forward.
- **Consistency per entity:** message log — strong per-conversation ordering and read-your-writes at quorum; idempotency — strong, single key; membership — read-your-writes with async cross-region convergence; receipts/presence — monotonic eventual; media status — eventual until scan/transcode completes; conversation summary — eventually reconciled from the log.

## 7. High-Level Architecture

```mermaid
flowchart TD
    U1["Sender device"]
    U2["Online recipient device"]
    U3["Offline recipient device"]
    U4["User's other devices"]
    LB["TLS load balancer / WAF"]
    API["REST API gateway"]
    GW["Realtime gateway fleet"]
    MSG["Message service (per-conversation sequencer)"]
    FAN["Fan-out workers"]
    SYNC["Sync / history service"]
    MEDIA["Media service"]
    PRES["Presence service"]
    REC["Receipt aggregator"]
    PUSH["Push service"]
    REDIS[("Redis session registry and presence")]
    DB[("Cassandra / ScyllaDB")]
    KAFKA["Kafka fan-out log"]
    OBJ[("Object storage")]
    CDN["CDN"]
    PROVIDER["APNs / FCM"]

    U1 -->|"WSS with auth token"| LB
    U4 -->|"WSS / HTTPS sync"| LB
    LB -->|"sync request"| GW
    LB -->|"sync REST"| API
    GW -->|"sync send"| MSG
    MSG -->|"sync quorum commit"| DB
    MSG -.->|"async fan-out, acks=all"| KAFKA
    KAFKA -.->|"async"| FAN
    FAN -.->|"async inbox hints"| REDIS
    FAN -.->|"async push hint"| PUSH
    MSG -->|"sync lookup"| REDIS
    MSG -->|"sync delivery"| GW
    GW -->|"WSS delivery"| U2
    PUSH -->|"best-effort push"| PROVIDER
    PROVIDER -.->|"push"| U3
    GW -.->|"heartbeat"| PRES
    PRES -->|"TTL presence state"| REDIS
    PRES -.->|"monotonic last-seen"| DB
    U1 -->|"sync read/sync"| SYNC
    SYNC -->|"sync read"| DB
    GW -->|"sync receipts"| REC
    REC -->|"sync upsert"| DB
    API -->|"sync upload intent"| MEDIA
    U1 -.->|"direct upload"| OBJ
    MEDIA -.->|"async scan/transcode"| OBJ
    OBJ -->|"signed URLs"| CDN
    CDN -->|"media delivery"| U2
```

**Component responsibilities:**

- **Edge/API/gateway:** TLS, WAF, token validation, per-device rate limiting, WebSocket lifecycle, connection-to-user session map, sync request routing, and backpressure. Gateways are disposable; clients reconnect to any gateway.
- **Message service:** owns the single-writer sequencer per conversation and idempotency enforcement; gateways obtain the next sequence at ingress but never mint IDs locally; the service commits to Cassandra/ScyllaDB at quorum, returns the Sent ACK, and publishes asynchronously for fan-out.
- **Sync/history service:** cursor-based history and reconnect catch-up, mutation replay, resync directives, and conversation summaries.
- **Fan-out workers:** tier-aware delivery — inbox hints for small groups, per-group stream cursors for hybrid groups, and read-time broadcast for large channels. Hints are best-effort and rebuildable.
- **Presence service:** consumes heartbeat/TTL state, emits transitions, writes monotonic last-seen, and enforces visibility.
- **Receipt aggregator:** idempotently folds device watermarks into per-user aggregates and actionable notifications without exposing per-member activity in large groups.
- **Media service and object storage/CDN:** pre-signed ingestion, malware/abuse scanning, asynchronous transcoding/thumbnails, signed CDN delivery, and lifecycle enforcement.
- **Push service:** chooses devices with no active session, applies provider-specific payloads, retries, and de-duplicates provider callbacks. Push is never authoritative.

**Request and event flows:**

1. **Sync send (happy path):** client opens WSS, gateway authenticates and assigns the next per-conversation sequence ID from the conversation's sequencer, then routes the send to the message service. The service checks `(conversation_id, sender_id, client_message_id)`, commits message and idempotency mapping at quorum, and only then writes the Sent ACK to the socket; a duplicate returns the original result.
2. **Sync mutations/reads:** edit/delete and history/sync requests follow the same auth and quorum rules; receipt writes are monotonic upserts. Reads from a replicated store use local quorum in the home region.
3. **Async fan-out:** after commit, the service publishes to a conversation-keyed Kafka topic with an idempotent producer and `acks=all`; workers create tier-appropriate hints/cursors and wake gateways. A Kafka outage delays delivery hints; clients still catch up from the message log.
4. **Async delivery/push:** online devices receive the event over their gateway; offline devices with no active session receive a best-effort push. Delivery/read ACKs are aggregated; duplicate provider callbacks are idempotent.
5. **Slow/failure path:** if quorum or the sequencer lease is unavailable, the send returns `503`/`504` and is not ACKed as Sent; the client retries the same `client_message_id`. Fan-out lag or Redis loss affects latency, not the durable log.

**Storage and caching choices:** Redis holds session routing and presence TTL because both are sub-millisecond, ephemeral lookups; Cassandra/ScyllaDB holds the message log because it scales writes linearly and reads sequentially by conversation; Kafka decouples durable fan-out from the send path; object storage plus CDN isolates large media bytes from application traffic. See [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md), [Caching](hld-caching.md), [CAP & Consistency](hld-cap-consistency.md), [CDN & Media](hld-cdn-media.md), and [Distributed Systems](hld-distributed-systems.md).

## 8. Component Deep Dives

### 8.1 Durable Sent ACK, ordering, and exactly-once effects

The Sent contract is: **gateway ingress assigns the per-conversation sequence ID via the conversation's single sequencer → Message Service persists the message with its idempotency key at quorum (or in an `acks=all` replicated per-conversation log) → ACK the client → asynchronously fan out and push.** Sequence assignment happens before persistence, but the ACK is deliberately after it.

- **Ordering:** clients never use device timestamps for chat order. The conversation's single sequencer assigns a monotonic 64-bit `sequence_id`; a fencing epoch on the conversation prevents a paused old leader from committing after a new leader takes over. Sequence gaps are allowed; clients sort by sequence and ignore gaps.
- **Idempotency:** the dedupe key is exactly `(conversation_id, sender_id, client_message_id)`. A retry observes the stored mapping and returns the original `message_id`/`sequence_id`; a new attempt cannot insert a second message. If an attempt crashed before the ACK, the client retries after timeout — no Sent state was observed. The 7-day mapping window matches the retry horizon; beyond it, a client reusing an old ID could duplicate, so clients keep a local sent log and never reuse a key.
- **What “no message loss” means:** under the stated failure model (one AZ or one storage replica unavailable, and the client retrying until it receives an ACK), a message with a **Sent** ACK is durable at quorum and survives failover. It is not a guarantee against correlated loss of all copies, a malicious client that never retries, or loss of an unacknowledged attempt. The precise statement is RPO 0 for Sent messages within the home region; cross-region RPO is bounded by async replication.
- **Alternatives:** a replicated log per conversation (Kafka/Pulsar `acks=all`) is a valid source of truth with lower tail latency if the consumer can ACK after commit; it needs materialization for history/retention and careful compaction. Cassandra is chosen here for the primary data store because the query shape is a single-partition, sequence-ordered read and the write pattern is append-heavy. It cannot provide cheap cross-partition transactions, so no design may span two conversations atomically.

### 8.2 Connection protocol, session routing, and backpressure

WebSockets are the primary transport: one authenticated upgrade, full-duplex frames, and a 2-byte frame header compared with repeated HTTP headers for long polling. Long polling remains a fallback for restrictive networks; it loses push immediacy, so it must share the same sequence/cursor semantics.

- **Session routing:** Redis maps `(user_id, device_id)` to gateway connections with TTL; heartbeats refresh both socket liveness and the mapping. Redis is a routing cache, not the source of truth: on a cache miss, messages wait in the durable log and clients reconnect and sync. Redis Cluster with per-AZ replicas and bounded failover is enough; stale entries cause a failed route, not data loss.
- **Backpressure:** each socket has a bounded outbound queue. If a client stops reading, the gateway drops non-critical presence updates first, then disconnects with a retryable reason; it never blocks the send path for other clients. Kafka and worker queues have bounded lag with shedding/priority, and send APIs return `429`. Mobile devices are expected to reconnect; desktop and web tolerate longer queues.

### 8.3 Group fan-out tiers (the 500-member contract)

| Tier | Membership | Write path | Read/unread path | Trade-off |
|---|---|---|---|---|
| Small/medium | 2–500 | Fan-out on write: one durable message plus member inbox hints. | Each member reads inbox hints; message log remains authority. | Up to 500x write amplification, but simple online delivery and predictable reads. |
| Hybrid | 501–10,000 | Write once to a per-group stream/log and publish online hints. | Per-user cursor advances over the group stream; recipients pull missing ranges. | Avoids thousands of copies; delivery and unread tracking depend on cursors and stream fan-out. |
| Broadcast | over 10,000 | Fan-out on read: message stored once; online notification carries only a pointer. | Subscribers pull the timeline by cursor; no per-member copies. | Cheapest writes, heavier read path and weaker per-member delivery guarantees. |

For the 500-member requirement, every member gets an inbox hint and a cursor; a fan-out failure is repaired by replaying the message log from each member's cursor, so hints are at-least-once. Group membership changes and removals update authorizations immediately at the message API even if historical fan-out cleanup is asynchronous. A very hot broadcast channel is a single logical partition; its read path is replicated and cached, and its write path does not produce per-subscriber work. Thresholds are configuration, not schema, so they can be tuned with observed write amplification.

### 8.4 Media pipeline

1. **Intent:** authenticated member requests an upload with MIME type, size, SHA-256, and conversation. The media service checks limits and membership, then returns a short-lived pre-signed URL scoped to a staging object key.
2. **Upload:** the client uploads directly to object storage (resumable multipart for large files). Application servers never proxy the bytes, which keeps egress and memory off the chat path.
3. **Finalize and validate:** the client calls `/complete`; the service verifies size, checksum, and content type against the intent. Mismatches are rejected and the staging object is deleted.
4. **Scan and process:** a sandboxed asynchronous worker performs malware/abuse scanning and, for non-E2EE media, transcodes and generates thumbnails. A message with `media_status=PENDING` can be sent and acknowledged durably, but recipients do not see viewable media until it is `READY` and `CLEAN`. A `BLOCKED` verdict replaces the attachment with a failure notice and removes the object.
5. **Delivery:** scanned variants are served through signed CDN URLs with short TTLs; download authorization is rechecked at issue time, not by exposing object keys. Limits: images 16MB, video 64MB, documents 100MB, allowlisted MIME types, 10 attachments per message, per-user upload rate limits.
6. **Retention:** staging objects expire in 24 hours; originals are hot for 30 days then archived for the retention period; thumbnails/variants are CDN-cached. Deletion requests remove metadata and enqueue object purge; backups age out. Legal hold extends retention.
7. **E2EE implication:** when content is end-to-end encrypted, the server receives an opaque encrypted blob and cannot transcode, extract metadata, or malware-scan plaintext. The client must compress, generate its own thumbnails, and perform client-side checks; the server can still limit size/rate and scan metadata anomalies. A malware verdict on ciphertext is impossible, so the product must state this limitation and use report/block controls. E2EE keys are delivered through the conversation, not stored in media metadata.

### 8.5 Presence, heartbeat TTL, and offline push

Redis key-expiration notifications are **not** reliable: they are fire-and-forget, can be missed on failover, and should never be the source of an offline transition. The design uses a heartbeat stream consumer plus an idempotent TTL sweeper and monitor; both write last-seen with monotonic semantics.

```mermaid
sequenceDiagram
    autonumber
    actor Device as Client device
    participant GW as Gateway
    participant PS as Presence service
    participant R as Presence Redis (TTL state)
    participant DB as Last-seen store
    participant W as Subscribed watchers

    Device->>GW: "heartbeat every 15 seconds"
    GW->>R: "SET presence:user state, TTL 30 seconds"
    GW->>PS: "batched heartbeat event"
    PS->>R: "read TTL state for due users"
    PS->>DB: "UPSERT last_seen = max(now)"
    alt "TTL elapsed or explicit disconnect"
        PS->>R: "compare-and-set state to OFFLINE"
        PS->>DB: "monotonic last_seen update"
        PS->>W: "presence transition event (idempotent)"
    end
```

- **Mechanism:** gateways refresh a TTL key every 15 seconds; presence service sweeps an expiration index (not keyspace notifications) and transitions state only with a compare-and-set. An explicit disconnect updates state best-effort, but TTL is the fallback. Last-seen writes are monotonic `max(server_time)`, so reordered or retried updates cannot move it backward.
- **Watchers:** subscriptions are bounded per user and fences; heartbeat refreshes do not fan out. Only transitions are published. Presence is eventually consistent and can be stale by the TTL plus sweep interval.
- **Offline push:** push is sent only when the user has **no** active authenticated device/session with a recent heartbeat. If any device is active, others sync silently instead; this prevents phone notifications while the user is typing on desktop. If no device is active, the push service sends a best-effort wake hint, respecting quiet hours and privacy settings.
- **Push semantics:** APNs and FCM are at-least-once and can duplicate, delay, or drop. A push carries a `message_id` or generic hint; the client dedupes and refreshes from the log. Duplicate provider callbacks are ignored by monotonic receipt updates keyed by provider message ID plus message ID. Push is a latency optimization, not a delivery guarantee.
- **E2EE:** default push content is generic (sender name/type at most); no plaintext message bodies are sent to the push provider. A device may decrypt and render a local notification extension, but that is device-local and opt-in; the server cannot show decrypted previews.
- **Failure behavior:** Redis loss makes some users appear offline and may cause spurious pushes; clients still sync. Durable last-seen is unaffected. Reconnect maps are rebuilt from gateways.

### 8.6 Multi-device sync, receipts, edits, and unsend

- **Devices:** every installation has a `device_id` and an authenticated session; one user can have many. A message accepted from any device is fanned out to the user's other active devices and to recipients. Sending devices get an ACK only after quorum; other devices may receive it later.
- **Cursors:** clients track `(conversation_id -> last_sequence)`. The server's authoritative log permits `GET messages?after_seq=` catch-up; clients dedupe by `message_id` and apply events in sequence order. A cursor inside the retention window is served incrementally; a cursor older than the window, or a membership change that invalidates history access, returns `RESYNC_REQUIRED` with a safe snapshot of the latest window. Reconnect is idempotent because replay is harmless and writes use per-device message keys.
- **History limits:** server history is 1 year by default; local device history may be longer. E2EE history is not recoverable from the server without an encrypted backup or re-sharing; a new device must be verified and receive keys for future messages.
- **Receipts:** delivery/read ACKs are monotonic per device and folded into per-user watermarks (`max` for read, `max` for any-device delivery). For small groups the sender gets an aggregate count; for very large channels receipts are optional/approximate to avoid O(members) writes per read and per-message amplification. If receipts are disabled by a user, other members cannot infer read state; privacy policy is checked before emitting receipts.
- **Edit/delete/unsend:** mutations are append-only records at a new conversation sequence referencing the target message. Clients catch up with the same cursor and apply them; history reads return the current projected state and include mutations after the cursor. Edits are limited to a policy window (for example 15 minutes); delete-for-everyone is limited (for example 24 hours) and creates a tombstone; delete-for-me is local. Server-side deletion removes content and media references, but a bounded guarantee: copies already downloaded by recipients cannot be erased, and E2EE peer deletion depends on clients honoring the request.

### 8.7 Optional end-to-end encryption

E2EE is a per-conversation mode, not the only mode. TLS in transit and AES-256 at rest are always on; E2EE additionally makes content opaque to the server.

- **Keys and devices:** each device generates identity and session keys; the server provides a signed public-key directory but never holds private keys. Pairwise sessions use ratchet-style forward secrecy; groups use sender keys or a group-key distribution scheme rotated on membership change. New devices perform key exchange and a safety-number/QR verification; an unverified device is visibly marked. Account recovery does not recover message history unless the user has an encrypted backup or another verified device.
- **Feature trade-offs:** server-side search and indexing are impossible (search is on-device); automated moderation and malware scanning cannot inspect content (rely on metadata signals, reports with user-supplied evidence, and client-side reporting); delivery/read receipts must be sent as encrypted control messages or accepted as metadata leakage; and push previews are generic. Media transcoding, thumbnails, and server-side compression are unavailable; clients do the work. Transparent backups require an encrypted backup design.
- **Metadata leakage:** the server still sees conversation membership, message timestamps, sizes, frequency, IP addresses, device types, and presence. This is often enough for social-graph analysis. Minimize retention of IP/device metadata and document the threat model; E2EE is not anonymity.
- **Operational limits:** malicious or lost devices cannot be remotely decrypted; block/revoke removes a device from future key distribution but cannot erase keys. Compliance requests can return ciphertext and metadata, not plaintext. If a product requires server-side moderation for certain groups (for example enterprise channels), those conversations can be forced to the server-readable mode with explicit user notice.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Sent ACK | Commit message + idempotency mapping at quorum, then ACK | ACK before an async log write | Provides RPO 0 for Sent messages under the stated failure model at the cost of a durable commit on the critical path. |
| Ordering | Per-conversation sequencer with fenced single writer | Client timestamps or a global sequence service | Strict per-conversation order and simple clients; hot conversations and lease failover are the costs. |
| Message store | Cassandra / ScyllaDB | Relational SQL; a replicated log as source of truth | Linear append writes and one-partition sequential reads; no cheap cross-conversation transactions. A log source is viable with materialization for history. |
| Group fan-out | Tiered: fan-out on write up to 500, hybrid 501–10,000, fan-out on read above 10,000 | Copy every message to every member, or always read-time fan-out | Bounds write amplification while keeping small groups fast; large groups have more complex cursors and unread tracking. |
| Presence | Heartbeat TTL with idempotent sweeper and monotonic last-seen | Redis keyspace notifications | Expiry events are unreliable and lossy; polling/sweeping plus CAS makes transitions recoverable, with bounded staleness. |
| Client connection | WebSockets | Long polling, MQTT | Full-duplex, low frame overhead, good battery behavior while active; long polling is a fallback for hostile networks. |
| Media | Direct pre-signed upload to object storage, async scan/process, CDN delivery | Proxy all media through the chat service | Offloads egress and memory; scanning latency delays viewability, and E2EE blocks server-side processing. |
| Multi-device sync | Per-conversation sequence cursors and idempotent replay | Per-device per-message queues | One authoritative order and simple catch-up; fan-out and push suppression need device accounting. |
| E2EE | Optional per conversation | Always on, or always off | Privacy-wins mode for sensitive chats; server features degrade. Server-readable mode preserves search/moderation for enterprise/legal needs. |
| Session registry | Redis Cluster routing cache | ZooKeeper/etcd central directory | Fast lookups at 50M sessions; Redis is a cache, so loss causes stale routes, not message loss. |

## 9. Distributed Systems Considerations

- **Consistency model:** per-conversation strong ordering, per-key strong idempotency, and monotonic receipts/presence. There is no global order across conversations; clients must never compare sequences across conversations. Membership and conversation lists converge asynchronously across devices.
- **CAP/PACELC:** for a send, the design favors correctness over availability within the conversation: if the home region cannot reach quorum, it refuses the ACK rather than accept something that is not durable. Presence and push favor availability and accept staleness. During a partition, reads may serve the latest quorum-confirmed sequence and clients see `RESYNC_REQUIRED` when their cursor is unusable.
- **Replication and partitioning:** conversation ID hashes to a home region and shard; three-AZ in-region quorum; async cross-region replication. Idempotency keys are colocated with the sender in the conversation partition. A conversation is never split across independent writers; large channels split only the read path and stream partitions, preserving one logical sequence.
- **Leader election and fencing:** each conversation shard has a lease owner. Leases have epochs; old owners are fenced by conditional writes, so a delayed write from a deposed leader cannot commit ahead of the new sequence. A failed leader causes a short send error, not silent reordering.
- **Idempotency and unknown outcomes:** every retryable write carries `client_message_id`; a timeout means "outcome unknown", so clients retry the same key until they get the original result. HTTP idempotency keys cover media completion and receipt writes. Mutations reference message IDs and are idempotent.
- **Delivery semantics:** Sent is at-most-once from the client's perspective and at-least-once in server-side delivery; exactly-once effects come from dedupe plus monotonic state, not from an exactly-once transport claim. Fan-out hints and push can duplicate or disappear; the log and cursors repair them.
- **Presence:** heartbeat TTL, a compare-and-set sweeper, and monotonic last-seen. Redis loss is a visibility and spurious-push problem, not a consistency failure of message content. Presence is intentionally not linearizable.
- **Backpressure:** bounded per-connection send buffers, per-conversation queue caps, Kafka lag monitoring, per-device rate limits, and load shedding of presence updates before message writes. Slow consumers are disconnected with a retryable code; retry storms are damped with exponential backoff and jitter.
- **Retries, timeouts, and circuit breakers:** the send path has tight RPC deadlines and retries only idempotent operations; the media and push paths retry with exponential backoff into DLQs. Circuit breakers isolate a failing shard, Cassandra node, or provider; failures are surfaced as `503`/`429` rather than queued without bound. Deadlines are set for quorum commits and fan-out, not for user-visible sessions.
- **Clock skew:** logical order uses server-assigned per-conversation sequences; client timestamps are display hints only. Last-seen uses server time with max semantics; sequence leases use monotonic epochs rather than wall-clock comparisons.
- **Hot keys:** celebrity groups and broadcast channels concentrate reads/writes. Read fan-out, replicas, stream partition shards, and handoff to the hybrid tier prevent one key from saturating a node. The sequencer's single-writer property is deliberately restrictive for correctness and must be capacity-planned; partitions can move, but a conversation cannot be split mid-stream.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery and consistency caveat |
|---|---|---|---|---|
| Gateway pod crash | Health checks, socket drops, connection count drop | Clients briefly disconnect/reconnect | Resumes from cursors; unacked sends retried | Durable log unaffected; a sent ACK already delivered remains valid. |
| Message Service or sequencer leader failure | RPC timeouts, lease loss, error rate | Sends fail temporarily (`503`/`504`) | New leader takes the shard lease; clients retry same key | Fencing prevents stale writes; sequence gaps are normal. |
| Cassandra/Scylla node or quorum loss | Write/read timeouts, replica health | Sends rejected or delayed; reads may fail | Serve from available replicas; load-shed non-critical reads | No ACK without quorum; after repair, quorum reads converge. Acknowledged messages remain durable if the stated quorum survives. |
| Redis session/presence loss | Connection miss rate, presence event gaps, Redis health | Some users look offline; possible duplicate push | Route misses fall back to log and reconnect; presence rebuilt | No message loss; last-seen monotonic from durable store. Presence may be stale until rebuilt. |
| Kafka broker/partition failure | Producer errors, consumer lag, under-replicated partitions | Online delivery hints lag; push delayed | Send path still ACKs from Cassandra; fan-out retries; clients sync | Replay from the message log by cursor repairs hints; delivery is not lost from the log. |
| Network partition gateway ↔ datacenter | Timeouts, bidirectional connectivity probes | Region/partition subset cannot send or sync | No quorum → no ACK; existing sockets may be dropped | Partitioned clients retry with same keys; when healed, idempotency prevents duplicates. |
| Availability-zone failure | AZ health, quorum alert, node loss | Capacity reduction; brief tail-latency increase | Traffic rerouted to surviving AZs; writes may slow if quorum requires two AZs | A single AZ failure preserves Sent durability under the stated failure model; capacity is recalculated per AZ loss. |
| Regional outage | Region health, cross-region replication lag | Home-region conversations unavailable | Failover to a secondary region with async replica; read-only or queued sends until promoted | RTO 30 min / RPO 5 min target; messages not ACKed in the lost region retry after failover; some acked data within the RPO window may require reconciliation. |
| Data corruption or bad deploy | Checksums, schema/validation errors, canary errors, audit anomalies | Missing/corrupt messages or wrong behavior | Roll back deploy; rebuild derived views from the log; repair replicas | Keep immutable send log and backups; idempotent repair jobs; retries must not resurrect tombstones. |
| Push provider outage or duplicate callbacks | Provider error rate, duplicate metrics, push lag | Notifications delayed or duplicated; app content still syncs | Best-effort retries, provider fallback where available, local sync | No message loss; duplicate callbacks are idempotent and cannot regress receipts. Push remains non-authoritative. |
| Media scan/transcode backlog | Queue depth, processing latency, scan failures | New media stays unviewable or marked failed | Chat text continues; media remains `PENDING`; retry/DLQ | Unlimited? No: bounded queue with alert; messages are durable, attachments can fail and be re-uploaded. |
| Bad edit/delete rule or unsupported client | Client capability/version mismatch, spike in 409/403 | Old clients miss mutations or apply them incorrectly | Feature flag disables rollout; clients resync and refetch | Log stores mutations; server projection remains authoritative; unsupported E2EE clients denied safely. |

## 11. Security & Compliance

- **Authentication and authorization:** short-lived access tokens bound to a device/session, refresh rotation, revocation on logout/reset, and membership checks on every read/write. WebSocket upgrades authenticate; a token cannot read a conversation after removal. Admin and support actions use separate scoped credentials with audit.
- **Transport and storage encryption:** TLS 1.2+ (prefer 1.3) externally; mTLS between services; AES-256 at rest for message, receipt, and media stores; envelope encryption with KMS/HSM and regular key rotation. E2EE content is encrypted before it reaches the server; the key directory is signed but private keys never leave devices.
- **Media security:** pre-signed URL scoping prevents arbitrary bucket access; MIME allowlists, size caps, checksum verification, malware scanning, and fail-closed blocking prevent unsafe attachments; CDN tokens are short-lived and authorization is rechecked. Object buckets are private and lifecycle-managed.
- **Abuse and fraud:** per-device/user/rate limits, sender reputation, new-account throttles, block/report flows, report evidence, admin moderation, spam classifiers on server-readable conversations, and media hash matching for known abuse. E2EE reduces server visibility; the explicit policy is metadata signals plus reports, and legal requirements that conflict with E2EE must be resolved as product/legal decisions rather than silently assumed.
- **PII and retention:** store only necessary identifiers, push tokens, and metadata; retain IP/device security metadata for a short bounded window (assumption: 30 days) and message content per the 1-year policy. PII fields are not used as metric labels. Legal hold isolates copies with access controls and audit logs.
- **Compliance assumptions:** GDPR/CCPA-style access, correction, deletion, and portability; data residency where required; lawful-request handling. Deletion propagates to primary stores, media objects, and caches, and backups age out within 35 days; E2EE providers can return ciphertext/metadata but not plaintext. Compliance regimes must be confirmed per launch region.
- **Audit logging:** log admin actions, membership changes, key/device changes, exports, retention holds, media scan verdicts, and moderation decisions. Audit logs are tamper-evident, time-synchronized, access-controlled, and retained for the policy period.
- **Tenant isolation:** consumer chat has user-level isolation; enterprise/workspace deployments add tenant-scoped identifiers, keys, quotas, and deletion policies. Cross-tenant reads are denied by authorization checks, not only by UI.
- **Known residual risks:** metadata analysis, lost/compromised devices, unverifiable E2EE device identity without user verification, copied media outside the service, and insider access to server-readable conversations. Each has a documented control and accepted residual risk.

## 12. Observability & Operations

**SLIs and SLOs:** send success ratio and p95/p99 ACK latency per region; quorum commit error rate and latency; online delivery latency; sync latency and `RESYNC_REQUIRED` rate; fan-out lag; receipt freshness; presence staleness and heartbeat success; media scan/transcode completion; push provider success; gateway connection count and drop rate; storage repair/compaction health. Error budgets are derived from the NFR targets (for example, 0.01% monthly send failure). Alerts cover error-budget burn, sustained ACK p99 regression, quorum timeouts, Kafka consumer lag, Redis failover, gateway fleet saturation, and media backlog.

- **Metrics:** latency histograms and error counters by path, region, and conversation tier; dedupe hit rate to validate retry behavior; fan-out lag and DLQ depth; sequence allocation conflicts; presence transition rate; queue depths. Avoid user ID or free-form conversation ID labels at high cardinality; pre-aggregate an internal branch. Contact content is never a metric/log field.
- **Logs and traces:** structured logs with `request_id`, `message_id`, hashed conversation identifier, `device_id`, region, and shard; propagation of trace context over WebSocket and Kafka headers. Sample normal-path traces (for example 1–10%) and capture all errors; retain traces for a short window. Content is end-to-end encrypted or redacted in logs.
- **Dashboards and runbooks:** per-region/per-tier golden signals, connection capacity, Redis hit rate, Cassandra repair and compaction, Kafka lag, media pipeline, push provider dashboards, cost and egress. Runbooks cover sequencer lease failover, Redis rebuild, Cassandra node loss and repair, Kafka consumer restart, media scan outage, push outage, and regional promotion.
- **Change management:** canary releases by region and conversation shard; feature flags for E2EE, group tiers, media fail-closed scanning, and receipt privacy; automatic rollback on SLO burn. Deployments are backward-compatible for old clients and old message schemas. Capacity gates require 2x forecast headroom at 70% utilization before each launch.
- **Data reconciliation:** periodic checks compare message counts/sequences, inbox hint counts, receipt watermarks, media metadata/object existence, and TTL/deletion jobs. Reconciliation is idempotent and repairs derived views from the immutable log; discrepancies are reported, not hidden by deleting data.

## 13. Cost Optimization

**Drivers, in order of magnitude:** media storage and CDN egress dominate; then replicated text storage and compaction; gateway fleet memory/bandwidth and cross-AZ traffic; Kafka fan-out; push provider calls; observability/logging cardinality. At 500M DAU, even small unit costs multiply into millions of USD per month, so unit economics are a first-class design constraint.

- **Media:** aggressive client compression before upload (for non-E2EE, server-side resize as well), thumbnail-only preloading, CDN caching with high hit ratio, signed URLs and immutable objects, archive originals after 30 days, deduplicate identical blobs by content hash where privacy allows, and avoid application-proxied media egress. E2EE shifts compression cost to clients but prevents server transcoding optimization.
- **Message storage:** store text and small metadata in Cassandra with efficient compaction; retain only the policy window; compress cold data; do not keep per-message delivery copies after the inbox TTL; use read-time fan-out for large broadcasts to avoid 10,000x write replication.
- **Gateways and fan-out:** pack connections densely per pod, batch presence and metrics, coalesce presence transitions, sample traces, and use batching/compression on Kafka records. Long polling increases header and reconnect cost, so reserve it for fallback traffic.
- **Compute and reserved capacity:** reserved instances/savings plans for steady-state storage/compute, autoscaling for daily peaks, earlier capacity for predictable events, and separate queues for media processing so bursts do not scale the chat path.
- **Architectural trade-offs that save cost:** default shorter history for non-enterprise users, cheaper cold storage with longer restore time, optional media expiry, read-time fan-out for large channels, and deferred/coalesced receipts. Each accepts higher retrieval latency, weaker per-member guarantees, or less server-side intelligence; none may weaken the Sent durability contract. Unit targets (USD per 1M text messages, USD per GB media delivered) are tracked per region and per tenant; a cost regression that would require dropping replicas or scan safeguards is rejected.

## 14. Scalability & Evolution

- **10x (5B DAU, 200B messages/day, ~2.3M/s average, ~5M/s peak, ~500M concurrent):** the first bottlenecks are per-conversation sequencers for hot groups, gateway connection density/memory (about 10TB of connection state), presence heartbeat load (~33M/s), Kafka partition count and fan-out workers, and media egress. Fixes: shard conversation ownership by range with cell routing, scale gateways and Redis shards, batch/coalesce presence more aggressively, add Kafka partitions per conversation tier, move large channels to read-time fan-out, and add media processing cells. Cassandra/ScyllaDB scales by adding nodes and splitting hot partitions; text compaction and cross-region replication lag become capacity concerns.
- **100x:** a single global home-region mapping and one gateway fleet are insufficient. Move to cells: users/devices attach to the nearest cell, each conversation homes to a cell/region, cells exchange messages through an async inter-cell relay, and read replicas serve history. Broadcast channels get a dedicated replicated read service; hybrid groups use sharded stream partitions with per-user cursors. Sequencing remains single-writer per conversation, so ownership/failover latency must be planned; multi-region active-active is per conversation via leader transfer, not multi-writer. Media uses multi-CDN and region-tiered object storage.
- **What breaks first at each scale:** hot-group fan-out, connection memory, presence churn, and cross-region replication lag at 10x; at 100x, conversation-ownership coordination, global discovery/presence, and storage compaction/re-replication become the limiting costs. The design should keep thresholds and shard counts configurable rather than hard-coded.
- **Evolution path:** add message types (reactions, polls, threads) as new additive event types with the same sequence/cursor contract; add search as an on-device or explicit server-readable feature rather than assuming all chats can be indexed; support enterprise tenants with workspace-scoped storage, policies, and keys; enable E2EE per conversation without a schema break. Regional expansion uses new cells, backfill/dual-write of conversation home mapping, and staged failover. Re-sharding uses lease handoff, idempotent replay, and cursor-compatible sequence ranges; migration/backfill jobs must preserve tombstones and idempotency boundaries.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 durable Sent | Gateway + Message Service/sequencer + Cassandra | Assign per-conversation sequence, write message and idempotency mapping at quorum, ACK after commit; retries return original result | Sequencer or quorum failure; client retry | Chaos test kills leader before/after commit; verify no lost Sent and no duplicate for the same key. |
| FR1 ordering | Per-conversation sequencer with fenced lease | Single writer, monotonic 64-bit sequence, epoch-fenced conditional writes | Leader failover / split-brain attempt | Concurrent-writer property test; replay under lease changes. |
| FR2 groups | Fan-out tier service, group stream, broadcast read path | 2–500 inbox hints; 501–10,000 per-group stream with cursors; over 10,000 fan-out on read | Fan-out lag, 500-member load, hot broadcast | Load test 500-member and 10k-member groups; verify per-member unread and membership revocation. |
| FR3 sync/mutations | Sync/history service and device cursor model | Sequence cursor catch-up, mutation replay, idempotent reconnect, resync directive, 1-year retention | Network partition, stale cursor, old client | Reconnect fuzz test with duplicate/lost events; retention boundary test. |
| FR4 receipts | Receipt aggregator and per-device watermarks | Monotonic delivered/read upserts, per-user max, aggregate group counts, privacy check | Duplicate delivery ACKs, push callback duplicates, large-group receipt storm | Idempotency/property tests; disable receipts and verify no leakage; load test group reads. |
| FR5 media | Media service, object storage, scanner/transcoder, CDN | Pre-signed upload, checksum/MIME checks, async scan/transcode, signed CDN URLs, lifecycle | Media store outage, scan backlog, blocked file | Fault injection on scanner/object store; verify PENDING/BLOCKED behavior and deletion. |
| FR6 E2EE | Client crypto + signed key directory; server ciphertext path | Per-device keys, ratchet/sender keys, verification, membership key rotation, server stores ciphertext | Lost device, new device, key mismatch | Crypto review; verify server cannot decrypt stored/test content; device enrollment test. |
| FR7 presence | Gateway heartbeat, presence service, Redis TTL, last-seen store | TTL + expiration-index sweeper + CAS transitions + monotonic last-seen; push only with no active device | Redis loss, stale session, abrupt client death | Presence staleness test after failover; offline detection and duplicate-push test. |
| FR8 abuse | Trust & Safety controls, rate limiter, block/report | Per-device/user limits, blocklist checks at send, report evidence, moderation queue, E2EE metadata-only signals | Spam wave, report evidence unavailable for E2EE | Abuse simulation and rate-limit tests; moderation review gate for E2EE policy. |
| NFR availability | Multi-AZ gateways, quorum store, home-region failover | Survive one AZ; reject without quorum; regional promotion with bounded RTO/RPO | AZ failure, regional outage | Game-day AZ kill; region failover drill with RTO/RPO measurement. |
| NFR security/privacy | Auth service, TLS/mTLS, KMS, media security, audit | Token binding, membership checks, encryption, signed URLs, malware scan, PII minimization, deletion jobs | Stolen token, unauthorized media access, deletion request | Penetration test, authorization matrix review, privacy deletion drill. |
| NFR observability | Metrics/traces/logs and SLO alerting | Correlation IDs across socket/Kafka, per-path SLIs, error-budget alerts, sampled trace policy | Silent retry storm or fan-out lag | Trace completeness check; alert fires in failure injection. |
| NFR cost | Media lifecycle/CDN, storage retention, fan-out tiers | CDN + archive tiering, read-time large-group fan-out, retention enforcement, capacity planning | Egress surge, storage growth | Monthly cost review and unit-cost dashboard; load test egress per GB. |
| NFR DR | Cross-region async replication and promotion tooling | Replica lag tracking, promotion runbook, idempotent retry after failover | Region loss with partial async data | DR drill measures RTO/RPO and verifies no duplicate ACKed writes beyond bound. |

## 16. Interview Follow-Up Questions

1. **What changes for a 500-member group, and why not fan out on write to every member?** Fan-out on write up to 500 balances simplicity and write amplification; a 500-member message produces up to 500 inbox hints, so the threshold is a cost decision. Above 500, a per-group stream with per-user cursors avoids thousands of copies, but delivery and unread tracking become cursor-based. Above 10,000, broadcast read fan-out is mandatory. The critical invariant is unchanged: one durable message log remains authoritative and hints are rebuildable.
2. **E2EE makes push previews, receipts, search, and moderation harder. Which do you keep, and what is the trade-off?** In E2EE mode, keep only metadata and encrypted control messages; search is on-device, moderation relies on reports/metadata, receipts may be accepted as timing metadata or sent as encrypted controls, and push previews are generic. The server-readable mode exists for features that require inspection. The trade-off is explicit: privacy and metadata leakage reduction versus operational visibility and moderation capability.
3. **A sequencer leader fails after assigning a sequence but before the client gets an ACK. What happens?** The message may or may not be committed. If it was committed, the client's retry with the same `client_message_id` finds the mapping and returns the original sequence. If it was not, the retry gets a new sequence (a gap) and is committed once. If the client observed Sent, it was committed at quorum; the new leader recovers from storage. Fencing prevents a stale leader from committing out of order.
4. **The home region is lost. What is the user-visible behavior and what can you lose?** Conversations home to that region become unavailable until promotion. Reads may come from the async replica with a bounded lag; writes are refused or queued, not ACKed, during the outage. The RTO/RPO targets are 30 minutes and 5 minutes: messages ACKed within the last replication window may need reconciliation, and clients may retry them with idempotency keys. Cross-region active-active per conversation would require leader transfer and is more expensive than active-passive.
5. **A user has five devices and is offline for a month. How does sync work and when do you force a reset?** The client presents the per-conversation cursors from its longest-synced device. The server replays sequences and mutation records from those cursors, and the client dedupes by message ID. If a cursor predates the 1-year retention boundary or membership changed, the server returns `RESYNC_REQUIRED` with a safe recent snapshot. E2EE devices also need key availability; a new device without history keys cannot decrypt older messages unless the user has an encrypted backup.
6. **What breaks first at 10x traffic, and how would you redesign for it?** Hot groups' write fan-out, connection memory, presence heartbeat rate, Kafka partition/fan-out capacity, and media egress break first. I would add cell-based conversation homes, larger gateway/Redis fleets with coalesced presence, per-tier Kafka partitions, read-time broadcast fan-out, and media processing cells. At 100x, conversation ownership/failover and cross-cell relay coordination become the dominant architectural concerns; the sequencer remains single-writer per conversation.
7. **How do you stop spam and abuse when conversations may be E2EE?** Combine rate limits, sender reputation from metadata, blocks/reports, client-side reporting, media metadata checks, and account/device controls; do not claim content classification for E2EE chats. For server-readable conversations, add classifiers and hash-matching. Any legal requirement to inspect E2EE content is a product/legal policy decision that must be disclosed, not an implementation detail.
