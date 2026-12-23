# Real-World Design: Live Streaming & Live Chat

Twitch, YouTube Live, and TikTok Live combine a latency-critical media plane with a high-fan-out, stateful social plane. A creator presses Go Live, viewers expect video within seconds and chat within hundreds of milliseconds, and a single mega-event can put millions of viewers and a million messages per second on one channel. The hard parts are not the average case but the coupling of low-latency video, GPU transcoding cost, CDN egress, hot-channel chat ordering, moderation, and graceful degradation.

This note designs the live path only. VOD catalog, search, recommendation, payments, ads, and the creator dashboard are separate systems; see [video streaming](hld-design-video-streaming.md) for VOD and [CDN & Media](hld-cdn-media.md) for the delivery fundamentals.

## 1. Problem Statement, Actors & Scope

A live platform must accept a creator's video within seconds, transcode it into an adaptive-bitrate ladder, deliver it to viewers at low glass-to-glass latency across heterogeneous networks, and run chat and presence over the same channels. Viewer counts and presence are approximate; chat ordering and moderation actions must be prompt and auditable. The platform must also survive encoder drops, transcoder hotspots, CDN failures, regional outages, and moderation emergencies (spam, hate raids, bots).

### Actors and stakeholders

- **Creator / broadcaster**: starts and stops streams, manages stream settings, may enable recordings.
- **Viewer**: watches with ABR, sends and reads chat, sees viewer counts and stream state.
- **Chat moderator**: deletes messages, times out or bans users, enables slow mode and other channel rules.
- **Trust & safety**: investigates abuse, handles escalations, enforces platform-level bans and legal reporting.
- **Platform SRE**: owns SLOs, capacity, incident response, failover, and rollout safety.
- **CDN / transcode partners**: external capacity for delivery and GPU transcoding; contracted and quota-bound.
- **Event / game producers**: pre-schedule high-concurrency events and reserve capacity.

### Core use cases

- Creator starts a stream; platform authenticates the creator and accepts the ingest connection.
- Ingest handshake, redundancy, and health monitoring; failover to a backup ingest path.
- Transcoding into an ABR ladder and packaging into low-latency manifests.
- Viewer fetches playback metadata and watches via CDN or an interactive relay with ABR.
- Viewer connects to chat, sends a message, and receives messages in per-channel order.
- Presence and approximate viewer counts update for viewers and moderators.
- Moderation actions (delete, timeout, ban, slow mode) take effect quickly and are audited.
- Stream lifecycle: go live, degraded mode, end of stream, optional recording and replay.
- Failure and recovery: ingest loss, transcoder loss, CDN/origin issue, regional outage.

### In scope

- Live ingest (RTMP/SRT/WebRTC), transcoding and ABR packaging, low-latency delivery.
- Live chat send/receive, per-channel ordering, history, and presence.
- Viewer counts, moderation and abuse tooling, stream lifecycle, optional recording.
- Control plane, orchestration, observability, security, and multi-CDN/multi-region operations.

### Out of scope

- VOD catalog, playback search, recommendation training.
- Payments, gifts, subscriptions, ad serving.
- Full CDN build or ownership.
- Recording rights and DRM internals; only hook points are designed.
- Creator dashboard UI.

### Assumptions and constraints

- **Assumption**: 50M MAU, 25M DAU, 100k concurrent streamers, 1M concurrent viewers at normal peak, 10M viewers during a mega-event.
- **Assumption**: 1080p average ingest is 5 Mbps; delivered average egress is 4 Mbps because viewers downshift across the ladder, with up to 5 Mbps per 1080p viewer.
- **Assumption**: chat peaks at 100k messages/s normally and 1M messages/s at mega-events, with 1M concurrent chat connections normally and 10M at a mega-event.
- **Assumption**: growth is 2x in year 1 and 10x in year 5; a 100x stress scenario is used for design stress, not a budget forecast.
- **Target**: glass-to-glass latency is 2–5s for LL-HLS/DASH by default and sub-second for WebRTC interactive rooms.
- **Constraint**: cloud multi-region deployment with contracted multi-CDN and GPU transcoding; the platform does not build its own CDN.
- **Constraint**: GPU transcoding capacity and quotas are limited and expensive; CDN egress dominates unit cost.
- **Assumption**: CSAM, terrorism, abuse, and copyright reporting obligations are organizational/legal requirements; retention periods below are design assumptions pending legal review.
- **Assumption**: mod actions and safety cases must be auditable for one year.

## 2. Functional Requirements

- **FR1 (P0, creator go live)**: an authenticated creator can create and start a stream and receive short-lived ingest credentials. Acceptance: start accepted within 2s, ingest health visible within 5s, a rotated credential keeps the same stream alive, and an invalid/expired credential is rejected.
- **FR2 (P0, viewer playback)**: a viewer can open a live channel and get a playable ABR manifest within the startup SLO, with glass-to-glass latency and rebuffer targets met. Acceptance: manifest fetch succeeds, playback starts, ABR switches under constrained bandwidth without stalling, and a second CDN base URL is available.
- **FR3 (P0, real-time chat)**: a viewer can join, send, and receive messages in a channel with server-assigned per-channel order and duplicate suppression. Acceptance: accepted message is delivered once per connection, ordered by sequence, same-region p95 latency meets SLO, and a reconnect repairs missing messages from history.
- **FR4 (P0, moderation)**: moderators and trust & safety can delete, timeout, ban, and change channel rules; bans and deletions affect chat within 1s. Acceptance: banned user cannot send, deleted message is tombstoned in live fan-out and history, and every action produces an audit record.
- **FR5 (P1, presence and viewer counts)**: viewers see an approximate live viewer count and chat presence, refreshed within 30s. Acceptance: count is available for live streams, is labeled approximate, and does not require per-viewer exactness.
- **FR6 (P1, stream lifecycle and recording)**: the creator can end a stream; viewers observe ended state; if recording is enabled, a replay becomes available after finalization. Acceptance: end propagation, recording finalize/failure states, and deletion/takedown are observable.
- **FR7 (P1, degraded operation)**: if ingest, a transcoder, an origin, or a CDN edge fails, playback continues or recovers via an alternate path; if chat is unavailable, video continues and the client shows a reconnect state. Acceptance: bypass and reconnect behavior verified by drills, with bounded recovery time.
- **FR8 (P2, events and audit)**: event producers can pre-register expected concurrency to reserve capacity, and SRE can inspect quality and moderation audit trails. Acceptance: capacity reservation is recorded, and audit queries return actions by actor, target, and time.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Monthly playback availability; chat availability; control plane | 99.95%; 99.9%; 99.95% (SLO) | Live events are appointment viewing; brief control-plane outages can still leave media serving |
| Video startup | Time from playback request to first frame | p95 ≤ 2s, p99 ≤ 4s | Viewer abandonment rises quickly with startup delay |
| Glass-to-glass latency | Encoder capture to viewer display | LL-HLS p95 ≤ 5s, p99 ≤ 8s; WebRTC p95 ≤ 1s | Interaction and live-event feel depend on end-to-end delay, not just server latency |
| Rebuffer and startup failure | Stall time / watch time; failed starts | < 1% (< 2% mega-event); < 0.5% | Smoothness matters more than peak bitrate |
| Chat delivery latency | Send accepted to viewer display | p50 ≤ 200ms, p95 ≤ 500ms, p99 ≤ 1s same region | Chat is conversational and suffers visibly when stale |
| Chat ordering and dedupe | Per-channel total order; duplicate effect | Zero reorder for committed messages; dedupe by client_msg_id | A single global order would create a hot-key bottleneck; per-channel order is enough |
| Throughput | Peak accepted messages and fan-out deliveries | 1M msgs/s accepted; 50M deliveries/s at mega-event | Hot channels and event spikes are the capacity risk |
| Scalability | Capacity at 10x traffic; redesign at 100x | 10x via regional/cell scaling; 100x via dedicated event cells and edge/P2P tiers | Growth must not require a new architecture for every doubling |
| Durability | Committed chat and audit; recordings | Chat/audit RPO ≤ 1 min cross-region (replicated commit); recording RPO ≤ 1 min | Chat and moderation evidence must survive node and region loss |
| Consistency and freshness | Stream state; viewer count; moderation effect | Stream state strongly consistent; counts eventual ≤ 30s; bans/deletes ≤ 1s | Exact viewer counts are not worth the coordination cost; safety cannot wait |
| Security and privacy | Credential lifetime; encryption; PII handling | Stream/ingest tokens ≤ 15 min; TLS 1.2+; no PII in high-cardinality logs | Leaked stream keys and unmoderated abuse are high-impact |
| Disaster recovery | RTO; RPO | Control plane RTO ≤ 30 min, RPO ≤ 5 min; chat RTO ≤ 15 min, RPO ≤ 1 min | Operational recovery and no silent chat loss |
| Observability | Streams with quality telemetry; alert latency | ≥ 95% of live streams emit latency/rebuffer SLIs; page ≤ 2 min after SLO burn | You cannot operate glass-to-glass quality without end-to-end measurements |
| Cost efficiency | Blended CDN egress and recording share | Egress ≤ USD 0.005/GB blended; recordings ≤ 20% of egress spend | Egress dominates; uncapped recording and logging can silently erode margin |

## 4. Capacity Estimation

- **Assumption**: 50M MAU, 25M DAU, and 1M average concurrent viewers. 1M concurrent viewers over 24h = 24M viewer-hours/day.
- **Assumption**: 100k concurrent streamers at peak; 500k stream sessions/day averaging 2h = 1M stream-hours/day, implying an average of about 41.7k concurrent steamers and a peak factor of about 2.4.
- **Derived**: video ingest peak = 100k × 5 Mbps = 500 Gbps = 62.5 GB/s; average ingest = 41.7k × 5 Mbps = 208 Gbps; daily ingest = 1M stream-hours × 5 Mbps × 3600s = 2.25 PB/day. **Implication**: ingest needs redundant paths (primary plus backup) and at least 1 Tbps of provisioned ingress headroom; raw non-recorded media is discarded after packaging.
- **Derived**: egress at normal peak = 1M × 4 Mbps = 4 Tbps = 500 GB/s; daily egress = 4 Tbps × 86,400s = 43.2 PB/day. At 10x this is 40 Tbps and 432 PB/day; the CDN contract is the binding constraint, not the origin.
- **Derived**: a 10M-viewer mega-event = 40 Tbps and about 18 PB in one hour. **Implication**: pre-event capacity reservation, multi-CDN steering, and edge-cached manifests are mandatory; a single CDN without headroom cannot absorb the event.
- **Assumption**: recordings are enabled for 10% of stream-hours. Transcoding ladder output and packaging add roughly 2x raw size. **Derived**: recorded raw = 225 TB/day; retained = 450 TB/day; 30-day retention = 13.5 PB. **Implication**: object storage lifecycle and per-creator retention are required; recordings are the main storage cost after egress.
- **Assumption**: a modern GPU sustains 16 concurrent 5-rendition live ladders with hardware encode. **Derived**: peak GPU need = 100k / 16 = 6,250 GPUs; with 30% headroom about 8,125 GPUs. Average ≈ 2,600 GPUs and ≈ 62,500 GPU-hours/day. **Implication**: GPU quota is a launch blocker; default streams stay at 5 renditions and GPU capacity is pooled per region.
- **Derived**: chat average 50k msgs/s, normal peak 100k, mega-event 1M; average message 250B. Peak normal = 1M concurrent chat connections × 10% sending × 1 msg/s = 100k msgs/s; mega = 10M × 10% × 1 msg/s = 1M msgs/s. **Implication**: per-channel rate limits and slow mode must bound fan-out before it becomes delivery work.
- **Derived**: chat fan-out ceiling = normal 1M connections × 10 msgs/s = 10M deliveries/s; mega-event 10M connections × 5 msgs/s (slow-mode bounded) = 50M deliveries/s. This is a **target cap**, not a promise to deliver every accepted message to every viewer at unlimited rates.
- **Derived**: chat log = 50k msgs/s × 250B = 12.5 MB/s = 1.08 TB/day logical; 3x replication plus indexes ≈ 3.5 TB/day; 30-day retention ≈ 120 TB. **Implication**: chat partitions must be sharded by channel; storage is small relative to video, but delivery compute is not.
- **Derived**: presence heartbeats at 1M/20s = 50k/s normal and 10M/20s = 500k/s mega; aggregating at gateways reduces persistence to snapshot rows. Viewer analytics at 2 samples/min for 10M viewers = 333k events/s at mega, compacted to roughly 20 TB for 30 days. **Implication**: presence and analytics need sampling and rollup, not per-event strong consistency.
- **Assumption**: growth is 2x in year 1 and 10x in year 5. **Derived**: year 1 ≈ 2M concurrent viewers, 8 Tbps egress, 86.4 PB/day; year 5 ≈ 10M concurrent viewers, 40 Tbps, 432 PB/day, 1M concurrent streamers, and 1M msgs/s chat. **Implication**: plan a second media region and a second CDN well before year 3.
- **Target**: 100x stress (100M concurrent viewers, 400 Tbps) is not provisioned as a standing capacity; it is handled with dedicated event cells, edge/P2P offload, and degraded bitrates.

## 5. API Design

All APIs are versioned under `/v1`; breaking changes require a new major version. Creator APIs require OAuth 2.0/OIDC bearer tokens with scoped claims; chat and playback use viewer session tokens where required. Ingest credentials are short-lived service tokens, and internal services authenticate with mTLS.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/v1/streams` | Creator (`stream:write`) | Create stream/channel metadata; requires `Idempotency-Key` |
| POST | `/v1/streams/{stream_id}/start` | Creator | Move to `live_pending`; open ingest window |
| POST | `/v1/streams/{stream_id}/ingest-token` | Creator | Mint short-lived token plus primary/backup ingest URLs |
| POST | `/v1/streams/{stream_id}/stop` | Creator | End stream; trigger recording finalization |
| GET | `/v1/streams/{stream_id}` | Viewer/public | Current state, viewer count, playback availability |
| GET | `/v1/streams/{stream_id}/playback` | Viewer or public | Manifest URLs, CDN base URLs, ABR variants, latency mode |
| POST | `/v1/chat/ws-ticket` | Viewer session | Single-use ticket for the chat WebSocket |
| WSS | `/v1/chat/ws?ticket=...` | Ticket | Subscribe to channels and receive ordered messages |
| GET | `/v1/channels/{channel_id}/chat/messages` | Viewer | History from `after_seq` with cursor pagination |
| POST | `/v1/channels/{channel_id}/chat/messages` | Viewer | Send a message with `client_msg_id`; returns assigned `seq` |
| GET | `/v1/streams/{stream_id}/viewers` | Viewer | Approximate count plus freshness timestamp |
| POST | `/v1/channels/{channel_id}/moderation/actions` | Moderator/Trust & safety | Delete, timeout, ban, slow mode; audited |
| PUT | `/v1/channels/{channel_id}/chat/settings` | Moderator | Slow mode, followers-only, emote-only |
| DELETE | `/v1/channels/{channel_id}/chat/messages/{seq}` | Moderator/Trust & safety | Redact message and propagate tombstone |
| POST | `/v1/events` | Event producer | Pre-register event concurrency and reserve capacity |

**Ingest token**

```http
POST /v1/streams/st_8f2/ingest-token HTTP/1.1
Authorization: Bearer <creator_jwt>
Idempotency-Key: 9c1d-...

HTTP/1.1 201 Created
{
  "token": "ing_short_lived_...",
  "expires_at": "2026-01-01T00:15:00Z",
  "primary": "srt://us-west-1.ingest.example:9000?streamid=st_8f2",
  "backup": "rtmps://us-west-2.ingest.example/live/st_8f2",
  "max_video_bitrate_kbps": 6000
}
```

**Playback metadata**

```json
{
  "stream_id": "st_8f2",
  "state": "live",
  "latency_mode": "ll-hls",
  "manifests": [
    {"protocol": "ll-hls", "url": "https://cdn-a.example/live/st_8f2/master.m3u8", "target_latency_s": 3},
    {"protocol": "hls", "url": "https://cdn-a.example/live/st_8f2/legacy.m3u8"}
  ],
  "fallback_edges": ["https://cdn-b.example/live/st_8f2/master.m3u8"],
  "variants": [{"id": "1080p", "bitrate_kbps": 5000}, {"id": "720p", "bitrate_kbps": 2500}, {"id": "480p", "bitrate_kbps": 1200}, {"id": "360p", "bitrate_kbps": 600}],
  "viewer_count": 182345,
  "viewer_count_updated_at": "2026-01-01T00:00:28Z"
}
```

**Send and read chat**

```http
POST /v1/channels/ch_123/chat/messages HTTP/1.1
Authorization: Bearer <viewer_jwt>
Content-Type: application/json

{"client_msg_id": "c-7e2a", "text": "GG", "reply_to_seq": null}

HTTP/1.1 201 Created
{"channel_id": "ch_123", "seq": 9845123, "status": "accepted", "accepted_at": "2026-01-01T00:00:29Z"}
```

```http
GET /v1/channels/ch_123/chat/messages?after_seq=9845000&limit=100
Authorization: Bearer <viewer_jwt>

HTTP/1.1 200 OK
{"messages": [{"seq": 9845001, "text": "...", "user_id": "u_...", "sent_at": "2026-01-01T00:00:20Z"}],
 "next_cursor": {"bucket": "2026-01-01", "after_seq": 9845123}, "has_more": true}
```

**Moderation**

```http
POST /v1/channels/ch_123/moderation/actions
Authorization: Bearer <moderator_jwt>
Idempotency-Key: 4b2e-...

{"action": "ban", "target_user_id": "u_999", "reason": "hate-speech", "duration_s": null}
```

- **AuthN/authZ**: creators authenticate with OAuth 2.0; streams are owned by the creator/channel. Moderators hold scoped grants; trust & safety uses a separate service identity. Public playback may be anonymous, but access-restricted streams require a signed playback token. Ingest tokens are bound to `stream_id` and expire in ≤ 15 min; old and new tokens overlap for 60s during rotation.
- **Idempotency**: `Idempotency-Key` is stored for 24h for create/start/stop/moderation; chat uses unique `client_msg_id` per sender per channel for 5 min. The server assigns `seq` only at commit; retries return the original assignment.
- **Pagination**: history is keyset-paginated by `(day_bucket, seq)` with `limit` ≤ 200; stream lists use `(created_at, stream_id)` cursors. No offset pagination on hot channels.
- **Rate limits**: chat defaults to 1 msg/s with burst 5 per viewer, with slower limits in slow mode; joins are limited per IP/session; ingest-token minting is limited per stream. Limits return `429` with `Retry-After` and a machine-readable `retry_after_ms`.
- **Versioning and errors**: additive JSON fields are backward compatible; clients tolerate unknown fields. Errors use a stable `code` plus `request_id`.

| Code | HTTP | Meaning and client action |
|---|---|---|
| `AUTH_TOKEN_EXPIRED` | 401 | Refresh creator token; do not retry ingest with the same credential |
| `FORBIDDEN` | 403 | Missing scope or role; do not retry |
| `INGEST_TOKEN_EXPIRED` | 401 | Request a new token; encoder may keep the backup path |
| `STREAM_NOT_LIVE` | 409 | Start playback polling or show ended state |
| `CHAT_BANNED` | 403 | Stop sending; show restriction reason if permitted |
| `CHAT_SLOW_MODE` | 429 | Queue locally until `retry_after_ms`; do not spin |
| `INVALID_MESSAGE` | 400 | Message rejected (size, encoding, empty); do not retry |
| `HISTORY_EXPIRED` | 410 | History aged out; fall back to joining live fan-out |
| `RATE_LIMITED` | 429 | Exponential backoff with jitter |

## 6. Data Model

| Entity | Primary key / partition | Replication | Lifecycle | Consistency |
|---|---|---|---|---|
| Stream | `stream_id`; index `(channel_id, started_at)` | Multi-region metadata store, 3 replicas | Metadata 1 year; live state overwritten | Strong for state transitions via a single owner |
| Ingest session | `(stream_id, attempt_id)` | Regional, 2 replicas | TTL 24h | Owner-fenced; stale attempts rejected |
| Rendition / manifest | `(stream_id, manifest_version, rendition_id)` | Object storage + metadata index | 1 year after stream end; segments 1–7 days | Manifest version immutable; metadata eventual |
| Chat channel sequence | `channel_id` sharded sequencer | Strongly consistent store, 3 replicas | Live; snapshot retention 7 days | Linearizable per channel; leased owner |
| Chat message | `((channel_id, day_bucket), seq)` | Log replicated 3x; regional copies | 30 days hot, archive 1 year for mod audit | Per-channel total order; durable append before ack |
| Moderation action | `((channel_id, day_bucket), action_id)`; index by target user | 3 replicas; audit immutable store | 1 year (legal hold may extend) | Read-your-writes for moderators; propagation eventual ≤ 1s |
| Presence / viewer snapshot | `(stream_id, time_bucket, region)` | Regional cache; analytics store | Raw snapshots 7 days, aggregates 1 year | Eventual; approximate |
| Viewer count | `(stream_id, bucket)` | Cache + shared counter store | Live; daily aggregates 1 year | Eventual ≤ 30s |
| Recording | `(stream_id, rendition_id, segment_range)`; object prefix `rec/{stream_id}/` | Object storage multi-AZ, cross-region copy optional | 30 days default or creator setting; takedown ≤ 24h | Finalized is immutable; segments durable before manifest publish |

Chat messages are appended by a per-channel sequencer owned by a single lease holder. The message key includes a day bucket so a hot channel's history can split into bounded partitions while preserving `(bucket, seq)` order. The sequencer never relies on wall clocks for ordering: `seq` is assigned server-side, and `client_msg_id` provides dedupe. Streams and channels use a strongly consistent metadata store because start/stop and ownership races are cheap to serialize per stream; viewer counts use eventual aggregates because exact counts are not required and would be a global coordination bottleneck.

Lifecycle and deletion: non-recorded raw ingest is discarded after packaging (hours), while recorded segments follow the retention above. Creator deletion and takedowns tombstone metadata immediately, remove recording objects within 24h, and redact chat history subject to safety/legal holds. Deleted chat messages leave a tombstones entry so fan-out and history cannot resurrect them. Schema evolution is additive: new variants and fields are dual-written during migration, chat sequence ownership is migrated with a fencing token, and history indexes are rebuilt from the durable log. Old clients ignore unknown fields.

## 7. High-Level Architecture

```mermaid
flowchart LR
  Creator["Creator / encoder"] -->|"RTMP / SRT / WebRTC"| Ingest["Ingest edge + auth"]
  Ingest -->|"primary + backup"| Gateway["Ingest gateway"]
  Gateway -->|"frames / chunks"| Transcode["Transcoder + ABR packager"]
  Transcode -->|"LL-HLS / DASH segments"| Origin["Origin + origin shield"]
  Origin -->|"HTTPS"| CDN["Multi-CDN edge"]
  CDN -->|"ABR segments"| Viewer["Viewer client"]
  Transcode -->|"WebRTC tracks"| SFU["SFU / relay pool"]
  SFU -->|"UDP"| Viewer
  Viewer -->|"WebSocket chat"| ChatGW["Chat WebSocket gateway"]
  ChatGW -->|"append with per-channel seq"| ChatLog["Durable chat log"]
  ChatLog -->|"read per-channel partition"| Fanout["Fan-out workers"]
  Fanout -->|"ordered push"| ChatGW
  ChatGW -->|"mod events"| ModConsole["Moderator console"]
  Creator -->|"control APIs"| Control["Control plane"]
  Viewer -->|"control APIs"| Control
  ModConsole -->|"control APIs"| Control
  Control -->|"auth / config / lifecycle"| Ingest
  Control --> Transcode
  Control --> ChatGW
  Control --> Origin
  Moderation["Moderation pipeline"] -->|"delete / ban"| ChatLog
  Moderation -->|"enforcement"| ChatGW
  Moderation --> Control
  Presence["Presence + viewer counts"] --> ChatGW
  Viewer -->|"heartbeat"| Presence
  Trust["Trust & safety"] --> Moderation
  Transcode -->|"segment capture"| Recorder["Recording pipeline"]
  Recorder -->|"put objects"| ObjectStore["Object storage"]
  ObjectStore -->|"replay origin"| Origin
  SRE["SRE / orchestration"] -->|"capacity / rollout"| Control
```

Component responsibilities:

- **Ingest edge and gateway**: terminate RTMP/SRT/WebRTC, authenticate stream tokens, accept primary/backup paths, detect stalls, and forward media with stream/session IDs.
- **Transcoder and packager**: GPU transcoding into a fixed ABR ladder, keyframe-aligned GOPs, LL-HLS/DASH segment and manifest generation, and optional WebRTC track forwarding.
- **Origin and multi-CDN**: origin shield for manifest and segment requests, CDN steering, cache keys per stream/rendition/segment, and signed URL validation at the edge.
- **SFU / relay pool**: selective forwarding of WebRTC tracks for sub-second interactive rooms, with a separate cost and capacity model.
- **Chat gateway, log, and fan-out**: WebSocket termination, auth/rate limits, per-channel ordered append, fan-out with per-viewer backpressure, and history read paths.
- **Control plane**: stream lifecycle state machine, ownership, config/settings, token minting, capacity reservations, and policy distribution.
- **Moderation pipeline**: automated classifiers, rule enforcement, human review, trust & safety escalation, and audit.
- **Presence / counts and recording**: approximate occupancy and viewer counts; segment capture and replay publication.
- **Orchestration**: regional capacity, GPU pools, autoscaling, canaries, and failover coordination.

**Happy path, video (synchronous control, asynchronous media)**:

1. Creator calls the control plane to create/start a stream; the state machine commits `live_pending` and ownership (sync).
2. Creator requests an ingest token; the control plane mints a scoped short-lived token with primary and backup URLs (sync).
3. The encoder connects over SRT/RTMP or WebRTC; the ingest gateway validates the token, admits the session, and starts health/metrics reporting (sync handshake, asynchronous media).
4. The gateway forwards media to a transcoder pool; the packager writes versions/segments to origin and publishes a manifest (asynchronous pipeline).
5. Viewers fetch playback metadata and the master manifest; CDN edges serve segments with ABR, using LL-HLS partial segments or a WebRTC SFU path where requested (HTTP/UDP data plane).
6. Telemetry closes the loop: ingest health, quality, rebuffer, and edge errors flow to observability. Recording capture runs in parallel and is asynchronous.

**Chat flow (synchronous ack, asynchronous fan-out)**:

1. Viewer obtains a single-use WebSocket ticket, connects to the nearest chat gateway, and subscribes to authorized channels.
2. On send, the gateway authenticates, checks bans/slow mode/rate limits, validates size, and appends to the channel log; the sequencer assigns `seq` and the sender receives an ack only after durable commit.
3. Fan-out workers read the channel's ordered partition and push to gateways subscribed to that channel. Each gateway enforces per-connection ordering and bounded send queues.
4. Moderators receive the same stream plus moderation events; deletes publish tombstones and history reads honor them.
5. Presence/count updates are coalesced and pushed at a low rate, separate from message traffic.

**Slow/failure path**: if a transcoder worker is lost, the gateway re-routes chunks or the stream falls back to a reduced ladder; players hold the last segments and retry. If a chat gateway is lost, clients reconnect with a new ticket, detect sequence gaps, and fetch history from the last committed `seq`. If a CDN edge fails, clients use a fallback base URL and DNS steering moves traffic to another provider.

**Storage and caching**:

- Object storage holds immutable media segments and recordings: cheap, replicated, and lifecycle-managed.
- The metadata store holds streams, channels, and ingest ownership because races must be serialized.
- The durable chat log is the source of truth for messages; Redis-class caches hold ephemeral rate-limit counters, presence, and viewer counts, not chat history.
- CDN edges cache segments aggressively by content-addressed key; manifests use tiny TTLs or no-cache. An origin shield reduces thundering herd. See [caching](hld-caching.md), [messaging & async](hld-messaging.md), and [distributed systems](hld-distributed-systems.md).

## 8. Component Deep Dives

### 8.1 Ingest, transcoding, and low-latency packaging

Ingest uses SRT as the preferred public-internet protocol for lossy creator networks, RTMP as the broad-compatibility fallback, and WebRTC when the creator needs interactive latency. The encoder is given a primary and a backup ingest URL bound to the same stream; the gateway treats them as redundant attempts, admits one active session, and fails over when the active path stalls beyond a health timeout. A session ID and fencing token prevent a stale session from overwriting live state. Token rotation overlaps 60s so a reconnect does not fail during key rotation.

The transcoder builds a fixed ladder (1080p/720p/480p/360p plus audio) on GPU hardware encoders. GOP length is a direct tension: a 2s GOP aligns with 2s LL-HLS segments and ABR switching, while shorter parts (200–400ms) reduce latency at the cost of more requests and encode overhead. LL-HLS uses partial segments, blocking playlist reload, and HTTP/2 or HTTP/3 push/preload behavior; DASH has an equivalent low-latency mode. WebRTC uses an SFU and is reserved for sub-second rooms because it avoids HTTP caching and requires per-viewer relay capacity. HLS/DASH on CDN is dramatically cheaper to scale and is the default.

CDN caching is keyed by `(stream_id, rendition, sequence)`; segments are immutable once published. Manifests are versioned and short-lived. The origin shield centralizes miss traffic, and multi-CDN steering handles provider incidents. A player that loses low-latency mode degrades to standard HLS automatically. The defended choice is **LL-HLS/DASH as the default, SRT ingest primary with RTMP backup, WebRTC only for explicitly interactive products**. The trade-off is 2–5s latency for near-universal caching and lower cost; WebRTC buys 1s latency at higher relay cost and lower cache efficiency.

### 8.2 Live chat fan-out, ordering, and hot channels

Chat ordering is per channel, not global. One logical sequencer per channel assigns `seq` at commit, and the durable append is the source of truth. Clients render only by `seq`; if a gap appears after reconnect, they fetch history and dedupe by `seq`. `client_msg_id` makes retried sends idempotent. Channel ownership is leased to a sequencer instance with fencing so a network partition cannot produce two writers. A single sequencer per channel is cheap at normal fan-out; for extreme hot channels the sequencer batches sequence ranges to shards while keeping a linear commit point.

Fan-out scales by consuming the channel partition in parallel gateway shards and routing to connections via a broadcast tree, rather than having each gateway relay to every viewer. Gateways maintain bounded per-connection queues and a token bucket; slow consumers are disconnected or resubscribed rather than allowed to grow memory. Delivery is at-least-once with client-side dedupe; the visible effect is once. Messages are accepted only within channel rate budgets; slow mode, followers-only, and emote-only modes reduce accepted work before it reaches the log, which is better than dropping after acknowledgment. If fan-out lag grows, the system sheds non-critical traffic (reactions, presence ticks) first, then delays delivery and lets clients repair from history; it degrades latency, not ordering.

Malformed and abusive input is rejected at the edge: size and encoding limits, per-user/channel token buckets, bot/raid signals, and content classifiers before commit where policy allows. Backpressure is end-to-end: admit → commit → fan-out → each connection. Queue saturation at any hop turns into a bounded retry or a rejection of new sends, never unbounded memory. The alternative is a pure pub/sub broadcast with no durable log, which is simpler but cannot repair gaps or support moderation history; the chosen design pays for a durable ordered log.

### 8.3 Moderation and abuse

Moderation combines automated signals, channel moderators, and trust & safety. Automated checks run on ingest metadata, chat text, account age, join velocity, and known-bad patterns; channel moderators can delete, timeout, ban, and set slow/followers/emote-only modes. Trust & safety can issue platform-wide actions on accounts and channels. Every action records actor, target, reason code, evidence reference, scope, and timestamp in an immutable audit store; a reason is mandatory for user-initiated bans.

Raids and bots are detected by spikes in joins from correlated accounts, repeated low-entropy messages, and message-rate anomalies. The response is layered: per-IP/session join limits, temporary chat restrictions for new accounts, rate-limit challenges, auto-slow mode, and escalation to human review. False positives are handled by appeal and restore, and low-confidence classifier hits go to a review queue rather than automatic permanent bans. High-severity categories (CSAM, credible threats, terrorism) follow legal escalation procedures, with restricted access and evidence preservation; those obligations are assumptions pending legal sign-off. Deletion and bans propagate from the control plane to gateways within 1s; history redaction is eventual but tombstones make it monotonic. Channel-level abuse controls are separate from global account enforcement so a false raid signal does not ban an entire community.

The trade-off is latency versus precision: inline classifiers that block at send time add chat latency, while asynchronous classifiers can miss a window of abuse. The design blocks only high-confidence cheap checks inline and routes the rest to asynchronous review and rapid takedown, with an emergency kill switch for a channel.

### 8.4 Viewer counts, presence, and recordings

Viewer counts are intentionally approximate. Each viewer session heartbeats every 10–30s with a session ID; gateways aggregate active sessions and publish a count snapshot per stream. Counts are surfaced with an "updated at" timestamp and are expected to be eventually consistent within 30s. Exact unique counts would require a globally consistent set or frequent dedupe across gateways and regions, which is not worth the cost for presence. Chat presence uses the same session source, coalesced so presence updates do not create the same fan-out storm as messages. Counts tolerate brief overshoot during reconnects and are corrected by the next window.

Records capture segments from the ingest/packager pipeline into object storage, then finalize a replay manifest after stop. The recording pipeline is asynchronous: it must not block live delivery; if capture lags, the live stream continues and the replay is finalized later or marked partial. Retention is per-creator and capped by platform policy; takedowns remove the replay and metadata within 24h. Wiring to DRM/licensing systems is a hook around playback, not something this design implements. Duplicate or corrupt segments are reconciled from the durable segment index rather than by re-reading live memory.

The trade-off is cost and rights complexity versus replay value; recordings are opt-in and limited to a 30-day default. The counts trade-off is freshness and approximate accuracy versus coordination cost; a 30s window is sufficient for UI and capacity hints.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Primary delivery | LL-HLS/DASH over multi-CDN | WebRTC everywhere | HTTP caching scales cheaply; WebRTC is reserved for sub-second rooms despite higher relay cost |
| Ingest | SRT primary, RTMP backup, WebRTC for interactive | RTMP only | SRT handles lossy creator networks; RTMP remains the compatibility fallback |
| Transcoding | Fixed 5-rendition ladder on pooled GPUs | Per-title metaopt or CPU transcode | Fixed ladder is predictable and cheap; per-title optimization is too slow/costly for live |
| Chat source of truth | Durable per-channel ordered log | Ephemeral pub/sub only | Enables replay, gap repair, history, and moderation evidence at the cost of fan-out complexity |
| Hot-channel scaling | Leased sequencer + sharded/broadcast fan-out + rate budgets | Single gateway broadcasts to all | Single gateway fans out to millions and becomes a bottleneck; sharding adds ownership complexity |
| Moderation | Inline cheap checks plus async classifiers and human escalation | All moderation synchronous at send | Synchronous all checks add chat latency; async leaves a bounded window for review |
| Viewer counts | Heartbeat aggregation, eventual ≤ 30s | Exact unique counts | Exact counts require global coordination; approximate counts are sufficient for UI |
| Recording | Asynchronous capture, opt-in, 30-day default | Record all streams synchronously | Recording all streams multiplies storage and rights exposure; async capture protects live latency |
| Failure mode | Multi-CDN + origin shield + redundant ingest | Single provider | Avoids single points of failure and absorbs mega-event peaks at the cost of contract complexity |

## 9. Distributed Systems Considerations

- **Low-latency delivery trade-off**: WebRTC uses UDP, retransmission, and per-receiver congestion control to achieve sub-second latency but requires SFUs and per-viewer state; HTTP CDN delivery is cacheable, stateless, and cheap but adds 2–5s. The design splits the tier rather than forcing one protocol.
- **Ordering and consistency**: chat guarantees per-channel total order via a server-assigned `seq` and a single logical owner with fencing. Cross-channel ordering is undefined. A network partition fails over ownership only after the lease expires, preventing two sequencers from committing.
- **Partitioning**: media segments are partitioned by stream and rendition; chat is partitioned by channel and time bucket; hot channels get dedicated shards. A hot-key does not stall unrelated channels.
- **Backpressure**: bounded queues and token buckets exist at ingest, chat send, fan-out, and per-connection send. When a hop saturates, retries/rejections are bounded and non-critical traffic is shed first; unbounded buffering is forbidden.
- **Retries, timeouts, circuit breakers**: manifests and metadata use short timeouts with jittered retries; segment fetches retry at the client; internal RPCs use circuit breakers. Retries are idempotent via keys, not blind. A non-idempotent retry of chat send is deduped by `client_msg_id`.
- **Clock skew and sequence**: latency measurement uses monotonic clocks and signed timestamps from encoder to player; chat order uses sequencer counters, not wall time. Counts and presence use event time windows and tolerate skew.
- **Redundant ingest and failover**: primary and backup URLs share one stream binding; active-session fencing prevents split-brain publishing. Failover is health-driven and does not require a new stream ID.
- **Thundering herd**: manifest and segment misses after a reboot or cache purge can crush origin; origin shields, request coalescing, early prefetch, and multi-CDN steering absorb it. A cold mega-event is warmed before doors open.
- **Cross-region replication**: stream metadata and chat logs replicate asynchronously across regions; media may be delivered from regional origins with segment replication. Global sequences are not required across regions; channel ownership stays in one region until failover.
- **Moderation consistency**: bans and deletions are fast at the enforcement gateway and eventually reflected in history/indexes; tombstones make the result monotonic. High-severity actions may be applied fail-closed at the edge until confirmed.
- **Delivery semantics**: chat is at-least-once delivery with dedupe and gap repair; media is immutable segments with idempotent publish. Committed chat requires durable replication before ack, bounding loss on failover.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / backfill | Consistency caveat |
|---|---|---|---|---|---|
| Creator encoder or ingest path fails | Ingest health timeout, bitrate drop, heartbeat loss | Stream may stall or go offline | Encoder switches to backup ingest URL; player holds last segments | Reconnect session with fencing; reconnect backfill from packager | Last few seconds of media may be lost; chat continues during video recovery |
| Ingest gateway failure | Health checks, connection resets, session errors | Disconnected creators/viewers | Encoders reconnect to another edge; backup path takes over | Re-mint token if expired; session state rebuilds | New session may duplicate a few segments; packager dedupes by sequence |
| Transcoder or packager failure | GPU/pod health, encode error rate, missing manifests | Stalls, quality drop, manifest 404 | Re-route chunks to another worker; fall back to a reduced ladder | Replay chunks from ingest buffer; republish manifest version | Viewer may see a brief gap or ladder switch; no reordering |
| Origin storage/service failure | Origin 5xx, miss latency, shield health | New segments unavailable; startup fails | Shield/cache serves existing segments; clients use fallback origin/CDN | Fail over origin region; re-replicate segments from object storage | Manifest may lag; segment immutability prevents corruption |
| CDN edge or provider failure | Edge error rate, synthetic probes, client retry metrics | Buffering or playback failure in affected region | Multi-CDN steering and fallback base URLs; lower bitrate | DNS/traffic steering to healthy CDN; cache warm key segments | Segments may be unavailable briefly; playback can resume at a different edge |
| Chat WebSocket gateway failure | Connection errors, gateway health, latency spikes | Chat reconnects or temporarily unavailable; video continues | Clients reconnect to another gateway; queue bounded locally | Reconnect with ticket; fetch history after last `seq`; replay fan-out | Duplicates suppressed; messages not yet visible are repaired from log |
| Chat log or broker partition failure | Broker/leader health, replication lag, append latency | Message acks slow or fail; some channels delayed | Fail over partition leadership; throttle accepts; video unaffected | Replay from durable log; retry idempotent sends | Failover can delay order assignment; no two-owner commit due to fencing |
| Chat log storage/database failure | Replication/health alarms, IO errors | Chat degraded; history reads fail | Read-only history from replicas/cache; writes rejected with retry | Restore from replicas/backups; re-elect leaders | RPO bounded by replication; acked messages are not silently lost |
| Cache (presence/rate limit) failure | Cache health, error rate, latency | Rate limits/counts temporarily degraded | Fail open for reads with conservative local limits; counts stale | Warm cache from source; counts recompute from heartbeats | Counts eventually converge; no chat history loss |
| Network partition | Link loss, timeout spikes, failed health checks | Some regions lose chat or origin access | Local gateways isolate channels; stale counts; video from regional cache | Lease-based failover; reconcile with durable logs; traffic steering | Temporary split in visibility; sequencing fenced to avoid split-brain |
| Availability-zone failure | AZ health, pod/node loss | Partial capacity loss, elevated latency | Multi-AZ replicas and regional capacity absorb traffic | Replace capacity; rebalance replicas and GPU pools | Brief ack delays; no committed-message loss with synchronous replication |
| Regional outage | Region health, control-plane and CDN probes | One region's creators/viewers severely impacted | Serve media from remote CDN/origin; chat reads from replicated log | Fail over control plane and channel ownership; re-drive ingest; DNS steer strategy | Control-plane RTO; some stream state may be reconciled from active sessions |
| Data corruption or bad deploy | Checksums, manifest validation, canary metrics, error budgets | Broken playback or bad enforcement | Roll back deploy; serve last known-good manifest and policy version | Rebuild indexes from durable log; re-publish segments; restore from versioned objects | Re-validation before serving; bad policy may have taken effect briefly |
| DDoS / chat raid | Join-rate and message-rate anomalies, WAF signals | Chat flooding, elevated load, joins throttled | Edge challenges, rate limits, auto-slow, selectively drop joins | Scale gateways; ban bot accounts; review trust signals | Legitimate users may face temporary friction; mitigations are reversible |

Recovery semantics: the durable sources of truth are the media segment index/object store for recordings, the chat ordered log for messages, and the metadata store for stream ownership. Repairs are idempotent and replay-driven; clients repair chat gaps from history and players repair media from manifests. Consistency caveats are bounded by the stated windows, not hidden behind "eventually consistent".

## 11. Security & Compliance

- **Creator authentication and keys**: OAuth 2.0/OIDC with short-lived JWTs; stream ingest tokens are scoped to one stream, expire in ≤ 15 min, and are rotatable. Stream keys are never shown in logs; leaked credentials can be revoked without changing channel identity. Backup ingest uses the same scoped token so failover does not require a long-lived key.
- **Viewer access**: public streams may be anonymous, but restricted streams require signed playback tokens validated at CDN edges. Geo/age restrictions are enforced at playback-token issuance and confirmed at token validation; the design assumes legal requirements for age gating where applicable. Signed URLs use short expiry and key rotation; manifests can reference multiple CDN hostnames without exposing private origins.
- **Chat and PII**: chat requires session auth; PII is minimized in storage and logs. Rate-limit and abuse signals may use hashed identifiers; high-cardinality logs omit raw message text where not required. Moderation evidence is access-controlled and retained per policy.
- **Encryption and secrets**: TLS 1.2+ in transit, encryption at rest for storage, KMS-managed keys with regular rotation, mTLS for internal service calls. GPU pools and ingest nodes run hardened images with least-privilege network access. See [security](hld-security.md).
- **Abuse and fraud**: bot/raid detection, spam and hate classifiers, per-IP and per-session limits, CAPTCHA/challenge for suspicious joins, moderator tools, and trust & safety escalation. High-severity reports follow legally required escalation, including CSAM and terrorism reporting; retention and reporting procedures require legal review.
- **Copyright and takedowns**: DMCA/notice workflows are hooks into the control plane and playback authorization. A takedown blocks live playback, ends recording publication, and tombstones content; DRM and rights enforcement are plug-in hooks, not implemented internals. Repeat-infringer handling is an organizational policy integration.
- **Privacy and audit**: viewer presences are approximate and ephemeral; analytics store aggregates where feasible. All moderation and admin actions are audited with actor, target, reason, and time. Data deletion follows policy with safety/legal holds; logs and traces retain correlation IDs, not raw PII. Compliance regimes (for example GDPR/COPPA/DMCA) are organizational requirements assumed to apply, not asserted certifications.
- **Embedding**: embeds receive only scoped playback tokens and must not expose creator credentials or unrestricted chat tokens; referrer and origin allowlists are validated at token issuance.

## 12. Observability & Operations

SLIs follow the viewer and creator paths: playback availability and startup success, glass-to-glass latency (encoder capture timestamp to player render), rebuffer ratio, ABR switch behavior, ingest health and bitrate, transcode error rate and GPU queue depth, CDN hit ratio and origin egress, CDN edge error rate, chat p50/p95/p99 latency, chat fan-out lag, dropped delivery, moderation queue age, and viewer-count freshness. SLOs mirror section 3; error budgets gate deploys during live events.

- **Metrics**: per-stream, per-region, per-CDN, and per-queue SLIs. Dimensions include stream ID hashed for cardinality, region, protocol, rendition, and gateway shard; avoid raw user IDs and unbounded stream IDs in global labels.
- **Logs and traces**: correlate by `stream_id`, `session_id`, `channel_id`, `request_id`, and `seq`; trace ingest-to-playback and chat send-to-delivery. Keep message bodies out of traces; redact tokens and IPs where policy requires.
- **Alerts**: page on SLO burn for playback/chat, ingest loss for a top stream, origin egress spikes, transcode queue saturation, fan-out lag above budget, and moderation queue age. Use multi-signal alerts and route event-specific alerts to the event channel.
- **Dashboards and runbooks**: live-event view (viewers, bitrate, CDN health, chat rate, mod queue), per-region capacity, and incident runbooks for encoder failover, CDN steering, chat partition failover, and recording backfill. Glass-to-glass measurement is sampled from clients and label-validated against synthetic streams.
- **Deployment and rollback**: canary by stream percentage and region, feature flags for LL-HLS/ABR ladders and chat policy, and automatic rollback on SLO burn. Pre-event capacity and headroom checks are mandatory; chaos drills cover encoder failover, CDN failover, and chat gateway loss. See [observability](hld-design-observability.md).

## 13. Cost Optimization

- **CDN egress dominates**: at 4 Tbps peak and 43.2 PB/day, blended CDN cost drives the business case. Targets are USD 0.005/GB or lower with committed volume, multi-CDN competition, and per-bitrate negotiation. Egress grows 10x with viewers, while origin and metadata grow much slower; that asymmetry is why delivery optimization matters more than database tuning.
- **Transcoding GPU**: peak 6,250 GPUs at 100k streams. Levers are a cheaper ladder for long-tail creators, hardware encoders, per-region pooling, spot/reserved GPU capacity, and 30% headroom rather than 2x. Per-title metaoptimization and CPU transcoding are costlier/unfit at live scale; a 4-rendition ladder for small streams trades quality for GPU cost.
- **Latency vs cost**: LL-HLS partial segments increase request volume and CDN cost versus standard HLS; WebRTC SFU adds per-viewer CPU and ingress. Use WebRTC only for interactive products and allow a higher-latency HLS fallback. Lower default bitrate ceilings and smarter ABR save more egress than most infrastructure changes.
- **Chat cost**: chat delivery is request/connection-heavy rather than storage-heavy. Slow mode, per-viewer delivery caps, presence coalescing, and fan-out tree efficiency reduce gateway count. Logging full message bodies to analytics is a hidden cost; store aggregates and sample.
- **Storage and recordings**: 13.5 PB for 30-day recordings at 10% opt-in. Lifecycle tiers (hot 7 days, cold after), per-creator caps, and 30-day deletion bound this. Duplicate CDN segment storage and over-replicated analytics are common waste.
- **AI/SAFETY AND OBSERVABILITY**: classifier inference and high-cardinality logs can grow faster than traffic; batch low-confidence checks, sample traces, and retain metrics at reduced resolution. Cost per 1,000 viewer-hours and GPU-hour are reported alongside the egress unit cost so trade-offs stay visible.

## 14. Scalability & Evolution

At **10x** (10M concurrent viewers, 1M concurrent streamers, 40 Tbps normal egress, 1M chat msgs/s), the first breakpoints are the CDN contract, GPU quota, per-channel sequencer and fan-out, and single-region metadata. The design adds a second media region, more CDN providers, regional GPU pools, sharded sequencers with batched ranges, and cell-based chat gateways. Metadata is partitioned by channel/region. No architectural rewrite is required, but capacity reservations and multi-CDN contracts must be in place before the event.

At **100x** (100M concurrent viewers, 400 Tbps where normal routing is insufficient), standing capacity is not the answer. Use dedicated mega-event cells with pre-warmed origins, hierarchical edge distribution, optional P2P/edge-assisted delivery, and exclusive event CDN commitments. The hot-channel path must use broadcast trees and sampled/coalesced presence. Control-plane and chat partitions move to cell ownership; cross-cell coordination is avoided. At this scale, glass-to-glass latency is managed as tiers per product, not one global SLO.

Growth path: new regions join through a region manifest and data residency policy; new entity types (clips, co-streams, interactive rooms) add metadata and playback variants; multi-tenancy uses channel/tenant isolation in keys and quotas; re-sharding chat and streams uses dual-write, shadow reads, and backfill from the durable log; event reservations become capacity planning input. The next bottleneck after fan-out is likely moderation inference and CDN request rate for LL-HLS partial segments, not chat storage.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1 creator start and ingest auth | Control plane, ingest gateway | OAuth token, scoped short-lived ingest token, primary/backup URLs, session fencing | Encoder/ingest failure | Integration test of create→token→connect and token rotation; expired-token drill |
| FR2 low-latency ABR playback | Transcoder/packager, origin, multi-CDN | 5-rendition ladder, LL-HLS partial segments, CDN cache keys, fallback edges | Transcoder/packager failure | Playback SLO test across network profiles; glass-to-glass synthetic probe |
| FR3 ordered chat and gap repair | Chat gateway, durable log, fan-out | Per-channel seq, client_msg_id dedupe, history replay after reconnect | Chat gateway failure | Reconnect/gap test, ordering property test, p95/p99 latency dashboards |
| FR4 moderation and audit | Moderation pipeline, control plane, chat log | Delete/ban/slow-mode APIs, tombstones, enforcement push, immutable audit | Chat gateway or log failure | Ban propagation test ≤1s; audit completeness review; abuse drill |
| FR5 viewer counts and presence | Presence service, gateway | Session heartbeats, gateway aggregation, snapshots with freshness timestamp | Cache/network partition | Count freshness metric; compare sampled sessions to snapshots |
| FR6 lifecycle and recordings | Control plane, recording pipeline, object storage | State machine, asynchronous segment capture, post-stop manifest finalize, TTL | Origin/recording pipeline failure | End-to-end record/finalize/takedown test; orphan sweep |
| FR7 degraded operation | Multi-CDN, backup ingest, SFU/relay, chat reconnect | Health-based failover, fallback CDN URLs, bounded session admission | Regional outage or AZ failure | Game-day drills for CDN and region failover; chaos tests |
| FR8 events and audit queries | Control plane, audit store, orchestration | Capacity reservations, audit indexes, SRE runbooks | Data corruption/bad deploy | Pre-event capacity check; audit query review; rollback drill |
| NFR latency and rebuffer | Packager, CDN, player telemetry | Target latency, ABR ladder, partial segments, client sampling | CDN edge failure | SLO dashboards and synthetic streams from multiple regions |
| NFR chat throughput and ordering | Chat gateway, sequencer, fan-out tree | Rate budgets, slow mode, sharded fan-out, leased sequencer, backpressure | Broker/partition failure | Load test at 1M msgs/s; hot-channel stress with 10M connections |
| NFR security and privacy | Auth services, token issuance, edge, secrets management | Short-lived tokens, signed playback, TLS, KMS, redacted logs | DDoS/raid | Token-expiry and replay tests; security review; penetration test |
| NFR durability and DR | Durable log, replicated metadata, object storage | Synchronous chat replication, cross-region metadata copies, backups | Regional outage or data corruption | Failover drill with RTO/RPO measurement; restore test |
| NFR cost efficiency | CDN steering, GPU pools, lifecycle policies | Egress contracts, ladder policy, recording retention, sampling | Cost regression or capacity event | Monthly unit-cost review; egress per 1,000 viewer-hours alert |

## 16. Interview Follow-Up Questions

**Q1 (trade-off): Why not WebRTC for every live stream if it gives sub-second latency?** WebRTC pushes per-viewer relay state, uses UDP with retransmissions, and cannot be served from a standard HTTP CDN cache, so 1M viewers would need a large SFU fleet plus ingress and egress at the relay. LL-HLS gives 2–5s latency with cacheable segments and scales through CDN. Use WebRTC only where interaction (co-hosting, auctions, play-along) justifies the cost, with an HLS fallback tier.

**Q2 (production failure): A top creator's encoder disconnects during a finals broadcast. Walk through detection and recovery.** The ingest gateway raises a heartbeat/bitrate alert and the control plane marks the stream degraded. The encoder reconnects to the backup URL or another edge; the session is admitted only when it presents the current scoped token, and fencing rejects the stale session. The packager resumes from the next segment; clients hold the last segments and retry. If the creator does not return within 30s, viewers see an ended/retry state while chat remains available. Post-incident, we inspect encoder telemetry, edge logs, and failover timing to confirm the path used.

**Q3: How do you preserve per-channel ordering when a hot channel is split across gateways?** Sequence assignment happens at one logical channel owner; fan-out shards only transport already-ordered messages. Each connection buffers by `seq`; gaps trigger history fetch from the durable log. Failover requires lease expiry plus a fencing token so two sequencers can never commit. Cross-gateway delivery is at-least-once with dedupe, not a second ordering source.

**Q4 (production failure): CDN edge errors spike during a 10M-viewer event. What do you do in the first 15 minutes?** Check CDN provider health, error rate by edge/region, and origin egress. Switch traffic-steering weights to the backup CDN and update playback fallback URLs; pre-warmed segments at the origin shield reduce misses. If LL-HLS request volume is the limit, temporarily raise the target segment duration / lower the ladder for the long tail. Chat is unaffected except for viewer reconnects. Afterward, review the headroom/capacity reservation and provider contract triggers.

**Q5: A 10M-viewer single channel sends 1M chat messages/s. Is that fan-out feasible?** No: delivering every message to every viewer would be hundreds of millions of deliveries/s. The design bounds accepted messages with slow mode and channel budgets, caps per-viewer delivery, and uses broadcast-tree fan-out. Accepted messages are acknowledged only within that budget; the UI shows the cap. If the product insists on free-for-all chat, the honest answer is a product-level rate restriction, not a larger cluster.

**Q6: How do you handle a GDPR deletion request for a viewer's chat history while preserving moderation evidence?** Identify records by pseudonymous user ID, redact PII and user-visible text from hot and archive stores, and retain a minimal safety/legal-hold record where required with restricted access. Use tombstones so fan-out does not resurrect the message. Deletion runs asynchronously with an audit record; recording data is handled under the same policy. The legal-hold exception must be confirmed with counsel, and the audit proves the deletion path.

**Q7: Cut CDN spend by 30% without breaking the latency SLO. What changes?** Start with egress tiers: cap long-tail streams to a 4-rendition ladder and lower the top bitrate ceiling, increase CDN cache TTLs for immutable segments, and negotiate multi-CDN/committed pricing. Move marginal interactive rooms to a cheaper high-latency mode unless the product requires <1s. Reduce LL-HLS partial-segment exposure for events that do not need 3s, and shift recording to colder tiers. Re-check rebuffer and startup after each change; savings that push viewers down the ladder too aggressively can increase rebuffer and total requests.

**Q8: What breaks first at 10x, and what would you change before then?** The CDN contract and GPU quota break before the application does. Per-channel sequencers and fan-out become hot at mega-event scale, and a single region cannot absorb 40 Tbps at 10x. Pre-build a second media region, multi-CDN steering, regional GPU pools, sharded sequencers, and event cells. Chat storage is not the bottleneck; delivery compute and cost are. At 100x, dedicated event cells and edge/P2P tiers replace generic capacity planning.
