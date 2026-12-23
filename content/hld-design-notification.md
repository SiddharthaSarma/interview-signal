# Real-World Design: Notification System (Push, Email, SMS)

## 1. Problem Statement, Actors & Scope

Every large consumer product and SaaS platform needs a notification platform: a payment fails, a driver is nearby, a document is shared, a security alert fires, or a lawful product announcement needs to reach users. The hard part is not sending one message. It is delivering the **right message on the right channel** with bounded latency, while respecting user preferences, provider rate limits, opt-outs, deduplication, and a budget that SMS in particular can blow through quickly.

A production notification system is a fan-out system with three separate planes:

- a **control plane** for templates, categories, routing rules and preferences;
- a **delivery plane** that accepts events, chooses channels and calls providers; and
- a **state/receipt plane** that records attempts, provider callbacks, suppression and delivery analytics.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| End user | Receives notifications, controls preferences, quiet hours, unsubscribe, reads in-app messages |
| Product engineering teams | Emit domain events and own categories, priority and templates |
| Marketing / growth | Schedules campaigns, segments users, needs frequency caps and ROI measurement |
| Notification platform team | Owns routing, delivery workers, provider integrations, reliability and cost |
| Security / trust & safety | Blocks phishing, account-takeover and abusive message content |
| External providers | APNs/FCM (mobile push), email provider (SES/SendGrid-like), SMS aggregator; enforce quotas and return receipts |

### Core use cases

1. A domain service publishes a **transactional event** ("payment_failed", "ride_driver_arriving", "one_time_code") and the platform sends it with low latency.
2. A user changes channel/category preferences, turns on quiet hours, or opts out; subsequent sends respect the change.
3. A campaign is scheduled or sent to a large audience without overwhelming providers or users.
4. A user opens the in-app notification inbox and the system records read state.
5. An operator pauses a channel/campaign, replays a DLQ, or investigates why a specific notification was or was not delivered.

### In scope

- Event/notification API and internal producer SDK contract.
- Template rendering and localization hooks.
- Preference and consent enforcement, quiet hours and channel selection.
- Push, email, SMS and in-app delivery adapters (email/SMS provider is abstracted).
- Deduplication, rate/frequency caps, priority, retries, backoff, DLQ and delivery receipts.
- Scheduling, digests and operational controls (pause/kill switch, replay).

### Out of scope

- The full marketing automation/segmentation product and recommendation of the next best message.
- Billing/chargeback to internal teams and provider contract negotiation.
- Building a custom mobile push transport or an email MTA; the design uses vendors with failover.
- Complex A/B experimentation platform (hooks for experiment IDs are enough).
- Notification content piracy/fraud investigations beyond standard abuse controls.

### Assumptions and constraints

- **Assumption:** 100M DAU, 5 notifications per user per day on average, with 4× peak-to-average traffic and bursty campaigns.
- **Assumption:** channel mix is roughly 80% push, 15% email, 5% SMS by volume; transactional/security messages may have a much higher priority and stricter latency.
- **Assumption:** mobile push providers limit payload size (APNs/FCM ~4 KB) and impose per-app rate quotas; SMS has per-number throughput limits and a real per-message cost. Exact contractual limits are provider-specific and must be confirmed.
- **Constraint:** opt-out/consent and quiet-hours rules are legal/product constraints, not best-effort hints. Violations are incidents.
- **Constraint:** push tokens are owned by the app installation and rotate; email addresses and phone numbers are PII.
- **Target:** multi-AZ active service with a cross-region DR path; RTO/RPO are stated in section 3.

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Accept a notification request for a user or event idempotently. | Retrying the same producer request/idempotency key returns the same notification id and does not create a second logical notification. |
| FR2 | P0 | Route each notification to eligible channels according to category, user preference, quiet hours, consent and priority. | For every accepted request, the chosen channel set is explainable from the stored policy version and user preference snapshot. |
| FR3 | P0 | Let users view and change channel/category preferences, quiet hours and opt-out settings. | A preference change is reflected on subsequent sends within 5 seconds (target) unless a legal hold requires immediate suppression. |
| FR4 | P0 | Deduplicate and frequency-cap notifications per user, category and time window. | Duplicate producer events and retry storms produce at most one user-visible send per notification key, channel and window. |
| FR5 | P0 | Deliver push, email, SMS and in-app messages through provider adapters with bounded retries and receipt tracking. | Each attempt has a terminal state; retries respect backoff and provider idempotency; delivery status is queryable. |
| FR6 | P1 | Schedule notifications for a future time and support quiet-hours deferral/digests. | A scheduled item is not delivered before its effective local time; stale/cancelled items are suppressed. |
| FR7 | P1 | Provide template versioning, localization, preview and an operational kill switch in an admin surface. | Changing a template creates an immutable version; a rollback and channel/category pause take effect without a deploy. |
| FR8 | P1 | Maintain an in-app inbox with read/unread state and cursor pagination. | A user can fetch newest-first notifications and mark them read; deletion obeys retention. |

Functional requirements describe user-visible outcomes. Specific implementation choices (Kafka, Redis, APNs payloads, signed unsubscribe tokens) belong in sections 5–8.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Notification API availability | 99.99% monthly | Product events and security alerts must not be lost because the API is down; degraded queues are preferable to rejection unless overloaded. |
| Availability | Delivery pipeline availability | 99.95% monthly per channel | Channel workers can lag during provider incidents; backlog must recover without loss. |
| Latency | Transactional event → provider handoff | p95 < 1 s, p99 < 3 s | OTP, security and ride alerts lose value quickly. |
| Latency | Provider handoff → receipt recorded | p95 < 5 s for push, p95 < 60 s for email/SMS | Operators need a durable record of delivery, not just handoff. |
| Throughput | Accepted events | 20k events/s sustained, 100k/s for 5-minute bursts | Supports 500M sends/day at average and absorbs campaign/incident spikes via the queue. |
| Scalability | Add capacity without changing API semantics | Linear partition/worker scale-out to 10× volume | Providers and users grow without changing producer contracts. |
| Durability | Accepted notification events | No loss after 202/200 ACK; replicated broker + durable outbox, RPO 0 for accepted events within region | The 202 response is a promise the user expects the system to keep. |
| Consistency | Deduplication and preference enforcement | Strong uniqueness for idempotency/dedupe keys; preferences read-your-writes via user-scoped partition and cache invalidation; ≤5 s global propagation | Duplicate charges or duplicate OTPs are unacceptable; a briefly stale preference is tolerable except for legal opt-out. |
| Consistency | Delivery semantics | At-least-once attempts, idempotent effects per dedupe key and provider message key; duplicate provider calls may happen only as bounded retries | Provider APIs and networks fail; exactly-once delivery is not achievable end-to-end. |
| Security & privacy | PII exposure and unauthorized sends | Encrypt in transit/at rest; least-privilege producer/admin tokens; no secrets or full PII in logs | Notification content often contains sensitive account or security information. |
| Compliance | Opt-out/preference propagation | Suppression effective ≤5 s; provider-level suppression reconciled within 60 s | Legal and product obligations (for example GDPR, CAN-SPAM, TCPA/CASL where applicable) must be auditable. |
| DR | Region loss | RTO 30 min, RPO 5 min for notification state; cross-region async replication/warm standby | A regional outage should not lose accepted events or permanently stop sends. |
| Observability | Coverage of end-to-end SLIs | 100% of accepted events carry a traceable notification id; SLIs and alerts per channel/provider | You cannot operate what you cannot observe. |
| Cost | Billable send efficiency | Deduplicate before provider calls; SMS only for opted-in/critical categories by default; cost per 1k delivered messages tracked per category/tenant | SMS and email reputation damage scale with volume; cost is a product constraint. |

## 4. Capacity Estimation

All numbers below are **Assumptions** unless labeled **Derived** or **Target**.

### Users, traffic and channel mix

- **Assumption:** 100M DAU; each receives 5 notifications/user/day on average.
- **Derived:** daily notifications $= 100\text{M} \times 5 = 500\text{M/day}$.
- **Derived:** average event rate $= 500\text{M} / 86{,}400 \approx 5{,}787$ events/s.
- **Assumption:** peak-to-average factor 4 (peak $ \approx 23{,}150$ events/s); campaign bursts up to 100k events/s for a few minutes are queued and backpressured.
- **Assumption:** read:write ratio is roughly 2:1 on the API (preference/status/inbox reads vs new events); preference writes are ~100M users × 0.1/day ≈ 116 writes/s average.

Channel fan-out (**Derived** from the channel mix):

| Channel | Share | Average/day | Average/s | Peak/s (4×) |
|---|---:|---:|---:|---:|
| Push | 80% | 400M | 4,630 | 18,520 |
| Email | 15% | 75M | 868 | 3,472 |
| SMS | 5% | 25M | 289 | 1,157 |
| In-app inbox write | 80% (shown in-app) | 400M | 4,630 | 18,520 |

### Storage and bandwidth

- **Assumption:** 1 KB average notification request (id, user, template id, scalar payload, metadata); 500 B average attempt/receipt record.
- **Derived:** notification state writes $500\text{M} \times 0.5\text{KB} = 250\text{GB/day}$; events retained for replay/DLQ add ~500GB/day at 1KB each if stored in the log for 7 days.
- **Assumption:** hot retention 30 days for notification/delivery state (Tz = 30 days); click/delivery analytics may be archived for 13 months in object storage.
- **Derived:** 30-day logical event + attempt storage at 1KB + 0.5KB per notification $= 500\text{M} \times 1.5\text{KB} \times 30 \approx 22.5\text{TB}$; with 3× replication and indexes, plan roughly 70–90 TB.
- **Derived bandwidth (ingress):** 23.2k events/s × 1KB ≈ 23 MB/s ≈ 186 Mbps at peak. Provider egress is small per push payload but SMS/email provider APIs add TLS/HTTP overhead; estimate provider calls separately, not by multiplying payload only.
- **Derived working set:** active device tokens ~150M installations × 256 B ≈ 38 GB; preference hot set for active users ~100M × 300 B ≈ 30 GB, replicated across at least two nodes per region. Use partition-local caches, not one global cache.

### Provider quotas and 1/5-year growth

- **Assumption:** mobile push is effectively free per message but provider throughput quotas are shared per app/SDK certificate; email/SMS provider quotas and reputation limits are contractual. A single SMS provider may cap a sender at a few hundred messages/s. Queue and provider-failover are therefore mandatory.
- **Target/Assumption:** traffic grows 25% per year organically; 5-year product target is 10× current DAU (1B DAU). At 5 years, 10× volume means 58k events/s average and 231k events/s peak; channel workers, Kafka partitions, preference reads and provider quotas must scale independently.
- **Implication:** the expensive channel is not storage; it is SMS/email and human/ops responses to bad templates. Dedupe, frequency caps, digesting and preference enforcement are architectural, not optional marketing features.

### Growth table

| Horizon | Assumption | Notifications/day | Average/s | Peak/s (4×) |
|---|---|---:|---:|---:|
| Today | 100M DAU, 5/user/day | 500M | 5,787 | 23,148 |
| 1 year | 125M DAU (25% growth) | 625M | 7,234 | 28,935 |
| 5 years | 1B DAU (product target) | 5B | 57,870 | 231,481 |

## 5. API Design

### Producer API (internal, service-to-service)

```http
POST /v1/notifications
Authorization: Bearer <service-scoped-token>
Idempotency-Key: 8f3c1a52-9df4-4a0d-9e2f-5f1f3f7a2b10
Content-Type: application/json

{
  "user_id": "u_123",
  "event_type": "payment_failed",
  "category": "transactional",
  "priority": "critical",
  "template_id": "payment_failed",
  "template_version": 3,
  "variables": { "last4": "4242", "amount_minor": 1299, "currency": "USD" },
  "dedupe_key": "order_98124:payment_failed",
  "scheduled_at": null,
  "metadata": { "tenant_id": "t_7", "trace_id": "tr_99" }
}
```

```http
202 Accepted
{ "notification_id": "n_83910", "status": "accepted", "dedupe_key": "order_98124:payment_failed" }
```

A duplicate `Idempotency-Key` or `dedupe_key` returns the existing notification id with `200 OK` (or `202` with `deduplicated: true`) instead of creating a second logical send.

### Preference, status and inbox APIs (user-facing or service-mediated)

```http
GET /v1/users/{user_id}/preferences
Authorization: Bearer <user-token>

200 OK
{
  "version": 12,
  "channels": { "push": true, "email": true, "sms": false },
  "categories": { "transactional": { "push": true, "email": true, "sms": true }, "marketing": { "push": false, "email": true } },
  "quiet_hours": { "start": "22:00", "end": "07:00", "timezone": "America/New_York" }
}
```

```http
PUT /v1/users/{user_id}/preferences
If-Match: "12"
Content-Type: application/json
{ ...full preference document... }

200 OK { "version": 13, "effective_at": "2026-12-23T09:00:00Z" }
```

`If-Match` prevents lost updates; a conflict returns `409` with the current version. A `PATCH` is acceptable if the operation is defined as a JSON merge patch with the same version check.

```http
GET /v1/notifications/{notification_id}
Authorization: Bearer <user-token or service-token>

200 OK
{
  "notification_id": "n_83910",
  "status": "completed",
  "attempts": [
    { "channel": "push", "status": "delivered", "provider": "fcm", "attempt": 1, "at": "2026-12-23T09:00:01Z" },
    { "channel": "email", "status": "sent", "provider": "email-vendor", "attempt": 1, "at": "2026-12-23T09:00:02Z" }
  ],
  "next_cursor": null
}
```

For large attempt lists, support cursor pagination (`?cursor=...&limit=20`, default 20, max 100). The cursor is opaque and stable under concurrent appends.

### Inbox, unsubscribe and admin endpoints

- `GET /v1/users/{user_id}/notifications?cursor=...&limit=20` — newest-first in-app inbox; requires the user's token (or a trusted service token for support tools).
- `POST /v1/users/{user_id}/notifications/{notification_id}/read` — idempotent read receipt; returns `204` if already read.
- `POST /v1/unsubscribe` — one-click, signed/expiring token in the link (no user session required). The token is scoped to user/category/channel and is rate-limited; replaying a valid token is idempotent. It returns a minimal confirmation page; critical transactional/security categories may be legally required and are handled by policy, not silent blocking.
- `POST /v1/admin/templates` and `POST /v1/admin/templates/{id}/versions` — create a new immutable version; `Idempotency-Key` supported; RBAC-protected.
- `POST /v1/admin/campaigns/{id}/pause` and `/resume` — operational kill switch; audited and idempotent.
- `GET /v1/admin/dlq?channel=...&cursor=...` and `POST /v1/admin/dlq/{id}/replay` — operator-only, paginated, audited.

### Errors, auth and idempotency

- `400` malformed JSON/unknown template variable when strict rendering is enforced; `401/403` authn/authz failure; `404` unknown user/template in an internal call; `409` optimistic-concurrency conflict; `422` unsupported channel/category combination; `429` rate limit with `Retry-After`; `503` when the durable intake is unavailable (do not ack).
- Service tokens are scoped by tenant, event category and channel; admin tokens require RBAC and step-up auth for template changes. User tokens can only address their own preferences/status/inbox.
- Producer writes require an idempotency key; dedupe is keyed on `(tenant, user_id, event_type, dedupe_key)` plus channel. Preference updates use version/ETag. Read receipts and unsubscribe are idempotent.
- Do not expose provider tokens or raw PII in API responses or logs; mask email/phone in operator views.

## 6. Data Model

The source of truth is a durable relational/metadata database plus an append-only event log. Provider calls and analytics are separate stores.

### Core entities

| Entity | Key fields | Primary/partition key | Notes |
|---|---|---|---|
| `notification` | `notification_id`, `tenant_id`, `user_id`, `event_type`, `category`, `priority`, `template_id`, `template_version`, `variables_hash`, `dedupe_key`, `scheduled_at`, `status`, `created_at`, `expires_at` | `notification_id`; unique `(tenant_id, user_id, event_type, dedupe_key)` where dedupe enabled | Strong uniqueness enforces idempotent logical sends. Partition by `tenant_id`/hash of `notification_id` for scale; query by user with secondary index. |
| `notification_channel` | `notification_id`, `channel`, `state`, `effective_at`, `attempt_count`, `provider`, `last_error` | `(notification_id, channel)` | One row per selected channel; supports partial channel success. |
| `delivery_attempt` | `attempt_id`, `notification_id`, `channel`, `attempt_no`, `provider`, `provider_message_id`, `status`, `error_code`, `sent_at`, `receipt_at`, `cost_micros` | `attempt_id`, index `(notification_id, attempt_no)` | Append-only; used for audit, cost and provider receipt reconciliation. |
| `user_preference` | `user_id`, `channels`, `categories`, `quiet_hours`, `timezone`, `version`, `updated_at`, `consent_flags` | `user_id` (hash partition) | Versioned for optimistic concurrency; cache with invalidation by user partition. |
| `device_token` | `device_id`, `user_id`, `platform`, `token_hash`, `app_version`, `last_seen_at`, `invalidated_at` | `(user_id, device_id)` | Tokens are PII-adjacent and rotate; invalid tokens are retried only a bounded number of times. |
| `template_version` | `template_id`, `version`, `channel`, `locale`, `subject/body`, `status`, `created_by`, `created_at` | `(template_id, version)` | Immutable versions; only active versions are sent; rollback is a new active pointer, not an edit. |
| `inbox_item` | `user_id`, `notification_id`, `category`, `created_at`, `read_at`, `deleted_at` | `(user_id, created_at, notification_id)` | Wide-column/time-series; read state is idempotent. |
| `suppression` | `tenant_id`, `user_id`, `channel`, `reason`, `source`, `effective_at`, `expires_at` | `(tenant_id, user_id, channel)` | Opt-out, legal suppression, hard bounce and abuse decisions; checked at routing and provider adapter. |

### Indexes, partitioning and replication

- Hot write/read paths use `notification_id` and `user_id` hash partitions. Do not use a single auto-increment sequence as a global hot key.
- Unique constraints on idempotency/dedupe are enforced in the durable database; the cache is an optimization. The event log is partitioned by `user_id` so one user's sends are ordered within a partition.
- Preferences are replicated synchronously or via a versioned outbox to each region; a per-region cache accepts reads with invalidation. For legal opt-out, fail-safe behavior is to skip sends if the authoritative preference cannot be confirmed within the SLO (depending on message class).
- Delivery attempts are replicated for 30–90 days; metrics are aggregated and archived to object storage. Notification payloads should store hashes/minimized variables for audit and avoid retaining secrets or full PII.

### Lifecycle and schema evolution

- Notification and attempt state: 30 days hot, 13 months archived for billing/delivery disputes (assumption). Inbox items: 30 days or user deletion, whichever is applicable. Templates remain versioned for audit; inactive versions eventually archived.
- User deletion/opt-out is a workflow: suppress future sends, remove/cancel queued notifications, invalidate device tokens, tombstone cached preferences, and reconcile provider-side suppression.
- Schema evolution: additive fields only in the first release; event schema has an explicit version and producers can dual-publish during rollout. Template variables are validated against a versioned schema. Backfills are idempotent jobs keyed by notification id and produce audit counts.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Producer["Product services / producers"] -->|"1. POST notification (mTLS/JWT)"| API["Notification API"]
    API -->|"2. validate, dedupe, persist + outbox"| DB[("Durable DB (notification, preferences)")]
    API -->|"2b. outbox publisher"| Broker["Kafka event bus (partitioned by user_id)"]
    Broker --> Router["Routing & preference worker"]
    Router <--> PrefCache["Preference cache (user-scoped)"]
    Router --> Dedupe["Dedupe / frequency-cap service"]
    Router -->|"3. channel tasks"| ChannelQ["Per-channel priority queues"]
    ChannelQ --> PushWorker["Push workers"]
    ChannelQ --> EmailWorker["Email workers"]
    ChannelQ --> SMSWorker["SMS workers"]
    PushWorker --> APNs["APNs / FCM"]
    EmailWorker --> EmailVendor["Email vendor"]
    SMSWorker --> SMSVendor["SMS aggregator(s)"]
    APNs --> Receipt["Receipt ingest (webhooks / events)"]
    EmailVendor --> Receipt
    SMSVendor --> Receipt
    Receipt --> AttemptDB[("attempts / status store")]
    Receipt --> Metrics["Metrics & analytics"]
    API --> Inbox[("In-app inbox store")]
    Admin["Admin / ops console"] --> API
    Scheduler["Scheduler / delayed queue"] --> Router
    DLQ["DLQ + replay worker"] --> ChannelQ
```

The bus/outbox, durable store and cache patterns are treated as building blocks in [Messaging & Async](hld-messaging.md), [Databases & Storage](hld-databases.md) and [Caching](hld-caching.md).

### Component responsibilities

- **Notification API:** validates producer identity and schemas, enforces idempotency at the durable database, writes the notification + transactional outbox in one DB transaction, returns `202`. It does not call providers synchronously.
- **Event bus / outbox publisher:** durable decoupling between intake and delivery. The outbox pattern prevents the classic dual-write bug (DB commit succeeds, event publish fails, or vice versa). Partitioning by user id gives per-user ordering; multiple topics can separate critical transactional traffic from marketing traffic so a campaign cannot starve OTPs.
- **Routing/preference worker:** evaluates stored preferences, quiet hours, consent, category/channel eligibility, priority and frequency caps at send time. It produces per-channel tasks; it is idempotent on notification id + channel.
- **Dedupe/frequency-cap service:** checks a durable unique key plus a short-lived counter/cache; the durable key is the backstop. Rate-limit dimensions include user/category/channel/window and tenant.
- **Channel workers:** render the immutable template, enforce channel/tenant quotas, call the provider with a retry budget, classify errors (transient/permanent/rate-limit), and hand off to DLQ on permanent or exhausted failures. Workers are stateless and horizontally scalable; provider-specific call durable records.
- **Receipt ingest:** provider events are at-least-once and may arrive out of order or duplicate. Deduplicate by provider event id/message id, update attempt state monotonically, and reconcile provider status vs internal state. Push delivery receipts are limited; email/SMS bounce/complaint events are critical for suppression.
- **Scheduler / delayed queue:** stores due time in UTC plus the user's timezone policy; recomputes effective time if DST/preferences change. A due item is revalidated at execution, because the user may have opted out or the underlying event may have gone stale.
- **In-app inbox store:** append a notification id per user; read state in a separate idempotent update. In-app feed can be read-your-writes within the user's partition.
- **Admin/ops console:** templates, versioned rollout, pause/resume by channel/category/tenant, DLQ inspection/replay, audit log. Every mutation is authorized and auditable.

### Request and event flow

**Happy path (transactional push/email):**

1. Product service calls the API with auth, schema, idempotency/dedupe keys and a template reference.
2. API validates, checks/records dedupe uniqueness, writes notification state + outbox event transactionally, and returns `202` with a notification id.
3. Outbox publisher emits to the `notifications.critical` topic partitioned by `user_id`.
4. Router reads preference snapshot, evaluates quiet hours/caps/consent and creates push/email/SMS channel tasks. Each task carries the notification id, channel, template version and attempt policy.
5. A channel worker renders the localized template, checks suppression again immediately before the provider call, calls the provider with a bounded timeout, records the attempt and schedules retries if transient.
6. Provider callbacks ingest receipts; a monotonic state machine moves channel status `queued → sending → sent → delivered | failed`. The producer/user status endpoint reads the state store.
7. In parallel, an inbox row is appended; the user's unread count is served from the inbox index/cache.

**Slow/failure path:** if the DB is unavailable, the API returns `503` without acknowledging; if the broker is unavailable, the outbox keeps events durable and publishing retries with lag alerts; if a provider rate-limits or fails, only that channel task backs off/requeues (or fails over to an approved alternate provider); if preference is stale and the message is a legal opt-out class, the router suppresses and emits an audit event instead of risking a compliance violation.

**Synchronous vs asynchronous:** API intake and user preference reads are synchronous; delivery, rendering, retries, receipts and inbox fan-out are asynchronous. Nothing on the critical product transaction waits for a provider.

## 8. Component Deep Dives

### 8.1 Durable fan-out: outbox + partitioned handoff vs synchronous provider calls

Calling APNs/email/SMS from the producing transaction makes a flash-sale or payment request wait on a third party, and the dual-write problem can lose events or send duplicates. The chosen path writes notification state + outbox in one local transaction, then publishes to a partitioned bus. This adds queue latency (typically tens to low hundreds of milliseconds) but gives replay and isolation. Marketing topics are separate from transactional topics so a campaign backlog does not delay OTPs. If the product needs p99 < 100 ms for an OTP, the API can write the high-priority topic directly; the outbox remains the fallback for loss protection.

### 8.2 Exactly-once *effects*: dedupe keys, retries and provider idempotency

The system cannot promise exactly-once network delivery. It can promise at-most-once **logical effect per notification key/channel**:

- A unique durable key `(tenant, user, event_type, dedupe_key, channel)` is inserted in the same transaction as the notification; duplicate producer retries return the existing id.
- Each channel attempt carries an `attempt_id` and a deterministic idempotency/message key passed to the provider where supported. Transient failures retry with exponential backoff + jitter and a max attempt count; permanent errors (invalid token, hard bounce) stop immediately and mark suppression.
- A provider duplicate callback/receipt is idempotent on provider event id; a late receipt cannot move status backwards. If the provider accepted a message but the response was lost, a retry may produce a duplicate provider call; the user-visible side effect is bounded to that channel, and bounce/complaint reconciliation suppresses future sends.
- Retry budgets are per notification/channel, not infinite. DLQ replay is explicit, audited and idempotent by notification id/attempt key.

### 8.3 Channel adapters, quotas and provider failover

Each channel has different failure and cost characteristics:

- **Push:** token lifecycle is the main issue. Invalid/unregistered tokens are removed; provider quotas and payload limits are enforced; collapse keys/dedupe reduce duplicate banners. Provider SDK errors distinguish retryable vs permanently invalid.
- **Email:** reputation (bounces, complaints, spam traps) is a shared resource. Use a vendor and sender domain with SPF/DKIM/DMARC; suppress hard bounces and complaints immediately; throttle per domain/tenant. A second vendor can be configured for failover but reputation and warm-up are not instant.
- **SMS:** highest cost and tightest consent/regulatory constraints. Use short codes/long codes with provider throughput limits; per-country routing and failover aggregators; per-tenant monthly budget caps; never send marketing SMS without explicit opt-in. Price and delivery reports are reconciled per attempt.
- **Failover policy:** fail over only within the same channel and only when the user's preference and category policy allow it. Do not silently switch a push to SMS because SMS costs more and consent differs. A provider circuit breaker trips after error-rate/latency thresholds; a fraction of traffic is probed before full failover. Idempotency keys avoid double sends when switching after an ambiguous timeout.

### 8.4 Scheduling, quiet hours and localization

Store due time in UTC plus the user's IANA timezone and policy. Quiet-hours evaluation happens at routing and again at send time because the user may move timezone, change preferences, or the notification may be stale. DST transitions are handled by recomputing local time from the timezone database, not by adding a fixed offset. Critical security/transactional categories can be exempt from quiet hours only if the product/legal policy explicitly allows it. Digesting/batching is a policy decision that trades immediacy for reduced volume; it must preserve per-event ordering or state.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Intake coupling | Durable DB + transactional outbox + async bus | Synchronous provider call in the producer request | Protects product latency and avoids dual-write loss; accepts queue lag and operational complexity. |
| Duplicate prevention | Durable unique key + idempotent handlers/provider keys | Best-effort cache-only dedupe | Cache loss causes duplicate sends; durable keys are the source of truth, with cache as a fast path. |
| Provider topology | Primary + approved failover per channel, circuit breakers | Single vendor | Cost/complexity versus resilience to quota and provider incidents; do not fail over across channels without consent. |
| Marketing vs transactional | Separate topics/quotas and priority lanes | Single queue for all sends | Prevents campaign saturation from delaying OTP/security messages; costs extra topics and capacity. |
| Quiet-hours handling | Defer at routing with revalidation at send | Drop or send immediately | Respects user expectations; deferral adds state and requires expiry/cancel semantics. |

## 9. Distributed Systems Considerations

- **Delivery semantics:** at-least-once event processing and provider calls; idempotent effects via durable keys and provider message ids. Exactly-once is not a property of an external provider API.
- **Ordering:** per-user ordering is preserved by partitioning on `user_id`; cross-user ordering is not needed. Channel attempts for one notification are ordered by attempt number, while receipts can arrive out of order and must be applied with a monotonic state transition.
- **Outbox pattern:** notification row and outbox event commit atomically; a publisher retries until acknowledged. Consumers are idempotent because the bus can redeliver.
- **Backpressure:** separate priority topics, queue-depth and age alerts, per-tenant/channel rate limits, and load shedding of low-priority marketing tasks while preserving transactional sends. Provider 429s propagate to worker-level token buckets rather than retry storms.
- **Retries/circuit breakers:** exponential backoff with jitter, capped attempts, jittered schedules, provider circuit breakers and bounded concurrency per provider/tenant. Retry-After headers are respected. Timeouts are shorter than the upstream caller's deadline.
- **Consistency:** preferences use versioned writes and user-partitioned read-your-writes; dedupe uniqueness is linearizable at the durable store; delivery state is eventually consistent but monotonic per channel; in-app inbox is eventually consistent with sends (usually read-your-writes for the acting user).
- **Time and clocks:** schedule/quiet hours are computed in user timezone; use a reliable time source and store UTC plus timezone. Do not rely on producer clock for ordering; use durable sequence/created_at only as tie-breakers.
- **Partitioning and rebalancing:** Kafka partitions and worker groups must rebalance without losing in-flight sends; a send is safe to retry because of idempotency. Skewed hot users/tenants use separate partitions or tenant quotas; a very large campaign is sharded by user-id hash and paced by a scheduler.
- **Distributed locks/leader election:** not central to this design. Use leases for scheduler shard ownership and provider quota coordinators; lock expiry must never permit duplicate sends beyond the idempotency window.
- **Data repair:** provider receipts may be missing, duplicated or delayed; a periodic reconciliation job queries provider status by message id for stuck attempts and applies idempotent transitions.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation |
|---|---|---|---|---|
| API instance/component failure | Health checks, 5xx rate, LB ejection | Brief intake errors for some callers | Remaining instances serve; producers retry with idempotency key | IDs are idempotent; no duplicate logical sends |
| Primary DB failure | HA failover, write errors, replication lag | New accepts may fail briefly | API returns 503 (does not ack); outbox publishers pause; reads from replica if safe | Failover to standby; verify outbox publication; replay unacknowledged requests |
| Cache failure | Cache error rate, miss surge | Higher preference/dedupe latency | Durable DB path remains authoritative; skip non-critical optimization; legal suppression still enforced | Warm cache from DB with user-partitioned keys; no data loss on cache |
| Broker/queue failure or lag | Consumer lag, publish errors, DLQ depth | Delayed delivery, not lost accepted events | Outbox retries; critical topic prioritized; marketing paused if lag exceeds budget | Replay from durable outbox/topic; idempotent consumers; monitor recovery to SLO |
| Provider outage / quota / rate limit | Provider error rate, 429s, latency | Push/email/SMS delayed or failed on one channel | Backoff, circuit breaker, alternate approved provider, drop/queue low-priority categories; do not switch channels without consent | Reconcile by provider message id; retry transient; suppress permanently invalid tokens/addresses |
| Network partition | Multi-region probes, cross-region replication lag | Preferences/receipts may be stale in one region | Serve local durable state; critical sends can be suppressed if opt-out cannot be confirmed; queue until healed | Replay events idempotently; conflict resolution by version/precedence; audit discrepancies |
| AZ failure | Node/zone health, capacity alarms | Transient errors/latency during reassignment | Surviving AZs absorb traffic; stateless workers scale; broker replicas elect leaders | Rebalance partitions, drain DLQ, verify no duplicate sends via dedupe keys |
| Regional outage | Region health, DNS/global LB | Sends from affected region pause; users elsewhere mostly unaffected | Route new intake to DR region (warm standby); pause campaign traffic; fail queues to standby | RTO/RPO targets; replay outbox/event log from last checkpoint; reconcile provider receipts |
| Bad template / bad deploy / data corruption | Canary delivery metrics, complaint spike, audit diff, poison-message DLQ | Wrong or embarrassing content, or poisoned state | Kill switch per template/channel/tenant; pause campaigns; route transactional to last-known-good version | Roll back version pointer, identify affected notification ids, correct/suppress, replay DLQ selectively, for deletion/legal review |
| Provider duplicate/out-of-order receipt | Receipt ids, state machine anomalies, reconciliation reports | Incorrect status/analytics, not necessarily duplicate user send | Monotonic state transitions; ignore regressions; dedupe on provider event id | Periodic reconciliation with provider APIs; adjust status store and cost records |

**Source of truth and repair:** notification rows + outbox are authoritative for accepted work; attempts and provider message ids are authoritative for external calls; provider receipts are evidence for delivery status. Never "repair" by deleting rows; append compensating events and reconcile idempotently.

## 11. Security & Compliance

- **Authentication/authorization:** service-to-service mTLS and scoped service tokens; admin RBAC with step-up authentication for template and campaign changes; users can access only their own preferences, inbox and notifications; support tools use masked views and audited break-glass access.
- **Tenant isolation:** tenant id is carried in every record and cache key; per-tenant quotas/cost caps and rate limits; noisy-neighbor isolation at worker/provider quotas. Cross-tenant reads are a security incident.
- **Encryption and secrets:** TLS everywhere; encryption at rest for notification metadata, preferences and attempt logs. Provider credentials/APNs keys live in a secrets manager with rotation and no repo/plaintext logs. Tokenize or mask email/phone in logs; use keyed hashes for lookup where full values are not needed.
- **Content safety:** escape/encode every variable when rendering email/push; validate template variable types and URLs; block open-redirect and header injection in subjects; sanitize SMS content; signed expiring links for sensitive actions; phishing detection and link domain reputation for marketing templates; rate-limit OTP/security messages and suppress enumeration.
- **Abuse and fraud:** per-tenant/producer rate limits, duplicate/speed checks for account-takeover scenarios, blocklists for banned users/campaigns, complaint/bounce suppression, spam traps; operator review queue for flagged content. Never let an unauthenticated endpoint trigger email/SMS.
- **Compliance:** opt-out/unsubscribe and consent records must be durable and auditable, with time-stamped policy versions; enforce legal sender identity and DKIM/SPF/DMARC for email. Assume applicable regimes such as GDPR/ePrivacy (EU), CAN-SPAM (US email), TCPA/CASL (SMS/consent) as organizational requirements; data residency and retention must be configurable per tenant/region. These are assumptions to confirm with legal, not universal claims.
- **Audit logging:** record who changed templates, routing rules, preferences/consent, suppression, campaigns, DLQ replay and access to PII. Audit logs are append-only and retained independently of notification TTL.

## 12. Observability & Operations

### SLIs, SLOs and error budget

- **Intake:** success rate of authenticated accepted requests; p99 API latency; 5xx rate. SLO 99.99% availability at a monthly window; error budget burn alerts at 2× and 10× burn rates.
- **Pipeline:** event age p95/p99 (intake → provider handoff), outbox publish lag, consumer lag per topic/partition, DLQ depth, retry rate, provider 429/5xx rate, provider success and receipt latency per channel.
- **User outcome:** push token invalid rate, email bounce/complaint rate, SMS delivery/failure by country/provider, opt-out/unsubscribe latency, duplicate-send rate (audited by notification/dedupe key).
- **State correctness:** notification stuck-in-`sending` count, receipts applied out of order, reconciliation mismatches, scheduled item lateness, preference propagation lag.

Use an error budget to gate marketing campaign volume and risky deploys. Page on SLO burn and provider quota exhaustion; ticket on single-partition lag or occasional DLQ entries.

### Instrumentation

- Every notification has `notification_id`, `tenant_id`, `event_type`, `trace_id` and sanitized channel/attempt ids in logs and traces; do not log phone/email or full payload.
- Distributed tracing spans API → DB/outbox → broker → router → channel worker → provider request; provider callbacks carry correlation metadata where supported. Avoid high-cardinality user id as a metric label; aggregate by tenant/category/channel and use exemplars/logs for investigations.
- Dashboards: per-channel delivery funnel, lag/backlog, provider quotas, complaint/bounce trends, campaign pacing, cost per delivered message, kill-switch state.
- Runbooks: provider outage, DLQ replay, template rollback, campaign pause, preference corruption, inbox replay, region failover.
- Deployment/rollback: stateless workers with canary by tenant/channel, feature flags for new policy versions, backward-compatible event schemas, drain before shutdown; rollback template via active-version pointer, not editing history.
- Capacity: headroom for peak 2×, provider-quota headroom, consumer lag alarms before SLO violation, load-shed marketing first.

## 13. Cost Optimization

- **Major drivers:** SMS per-message and per-country fees; email provider volume/reputation; push provider/analytics volume (usually small per message); Kafka retention and cross-AZ replication; notification/attempt storage; logging/tracing volume; worker compute; customer support for delivery complaints.
- **Architectural cost levers:** dedupe and frequency caps before billable provider calls; push/in-app over SMS where the category permits; SMS only with explicit consent/critical category; email batching/digesting for marketing; no duplicate provider calls after ambiguous timeouts; cap retries; keep hot state 30 days and archive cold; avoid storing full PII in logs; sample traces while preserving all error traces; tier Kafka retention (short for raw events, archive for audit).
- **Tenant/product budgets:** per-tenant channel budgets, campaign pacing, daily caps, cost anomaly alerts, unit economics per delivered message. An SMS failover must not silently multiply per-message cost; approved failover tiers are explicit.
- **Trade-off:** aggressive batching/digesting lowers email/SMS volume and cost but increases latency and requires correct deferral/expiry semantics; premium provider failover improves delivery but raises cost. Pick per category/SLO rather than globally.

## 14. Scalability & Evolution

### At 10×

- 1B DAU / ~58k events/s average, ~230k/s peak: scale Kafka partitions and workers by user-id hash, shard preference/state stores, raise provider quotas and add provider routes. The event bus and provider quotas become the first bottlenecks, not the API.
- Keep transactional and marketing topics/worker pools separate; shard scheduler ownership by tenant/time bucket; pre-render templates per locale and cache immutable template versions.
- Preferences and inbox become large multi-region reads/writes; partition by user id, replicate per region, and use per-region caches with version-based invalidation. DR needs active/warm standby and rehearsed regional failover.

### At 100×

- Provider rate limits and SMS cost make a single global pipeline uneconomic. Route by region/tenant, digest/batch more aggressively where SLO allows, prioritize security/transactional classes, and enforce per-tenant budgets. In-app/push become the default; SMS is tightly scoped.
- A single Kafka cluster may be replaced with regional clusters + a cross-region spine for global campaigns; event sourcing/outbox remains local. Partition hot tenants separately; a global campaign becomes a paced scheduler job over user-id ranges, not a single hot producer.
- Admission control, load shedding and a dedicated "critical OTP/security" lane become hard requirements. Evolve templates/routing to per-region policy while preserving audit and consent semantics.
- New channels (e.g. WhatsApp/RCS) are added as adapter workers with their own quotas and compliance profiles; the core routing/idempotency contract does not change.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1: idempotent notification accept | Notification API + durable DB | Request `Idempotency-Key`; unique notification/dedupe key in a single transaction; return existing id | API retry storm, DB failover | Replay identical requests 100×; assert one notification; chaos failover during intake |
| FR2: preference/category/channel routing | Routing worker + Preference service/cache | Versioned preference snapshot evaluated at send; recheck at channel adapter | Stale cache, regional partition, opt-out race | Preference change → send race test; verify suppression and audit |
| FR3: user preference/opt-out | Preference API + suppression store | `If-Match` versioned writes; partition by user; provider suppression sync | Cache/DB outage, provider suppression lag | Contract test for opt-out latency; legal suppression drill |
| FR4: dedupe/frequency caps | Dedupe service + durable unique key + cache counters | Unique dedupe key in DB; Redis/counter fast path with fallback; per user/category/window | Cache stampede/flush, duplicate producer event | Load test duplicate events; crash between cache check and DB insert; verify no duplicate effect |
| FR5: channel delivery with receipts | Channel workers + provider adapters + receipt ingest | Idempotent channel task; retries/backoff; provider message key; monotonic receipts | Provider 5xx/429/duplicate callback | Fault-injection tests for each provider class; reconcile with provider sandbox |
| FR6: scheduled/quiet hours/digest | Scheduler + delayed queue + routing revalidation | UTC due time + IANA timezone; recheck at send; cancellation/stale check | DST transition, late schedule, stale event | Time-travel tests across DST/timezones; verify no early send and cancellation |
| FR7: template versioning/kill switch | Admin API + control store + worker config | Immutable template versions; active pointer; audited pause/resume; feature flags | Bad template, bad deploy | Canary template rollout + rollback; kill-switch drill |
| FR8: in-app inbox and read state | Inbox store + API/index/cache | Append by `(user_id, created_at)`; idempotent read marker; cursor pagination | Inbox store lag, duplicate event | Sync/load tests; verify no duplicate rows and stable cursors |
| NFR availability/latency | API, outbox, priority bus, multi-AZ workers | Multi-AZ active, queue decoupling, circuit breakers, fast critical lane | AZ failure, provider outage | Monthly SLO report; game-day regional/AZ failover |
| NFR durability/DR | Durable DB/outbox + cross-region replication | Transactional outbox, replicated broker, warm standby, replay checkpoints | Region loss, broker loss | Restore drill with RPO/RTO measurement |
| NFR security/privacy | Auth, tenant isolation, encryption, audit, token vault | Scoped tokens/mTLS, RBAC, field encryption/masking, signed links, immutable audit | Credential leak, tenant mix-up | Penetration test, authorization matrix test, tenant isolation test |
| NFR cost efficiency | Dedupe, channel routing, provider quotas/budgets, tiering | Suppression before provider call; sampling; budgets/caps; archive storage | Campaign surge, SMS cost spike | Cost anomaly dashboard, monthly unit-cost review/per-tenant budget drill |

## 16. Interview Follow-Up Questions

1. **How would you guarantee a user does not receive duplicate payment-failed notifications when both the producer and notification API retry?**
   *Discussion:* separate idempotency keys for the producer request and user-visible dedupe; unique durable key, transaction with notification/outbox, idempotent router/provider message key. Explain what happens if the DB commit succeeds but the response is lost (retry returns existing id). Discuss the residual duplicate risk from ambiguous provider timeouts and how attempts/receipts bound it.

2. **APNs/FCM is down or heavily rate-limiting during a security incident. What do you do?**
   *Discussion:* priority lane, provider circuit breaker, queue and backoff; don't silently move push to SMS without consent/category policy; use email/in-app fallback only if allowed; alert ops; possibly suppress low-priority marketing. State which SLO is sacrificed and how messages are replayed without duplicates.

3. **A marketing team wants to send 100M SMS messages tonight. What do you ask, and what changes in the architecture?**
   *Discussion:* consent, country/quiet hours, budget, provider throughput, segmentation/pacing, unsubscribe, content review, campaign id for dedupe, per-tenant budget cap. Offer digest/email/push alternatives; if approved, shard campaign over time/user ranges and use separate low-priority lanes so OTP is unaffected. Calculate rough cost and provider limits.

4. **A bad template renders a wrong link/price in 50,000 notifications. Walk me through detection, containment and repair.**
   *Discussion:* canary metrics/complaints, kill switch, pause channel/campaign, roll back active version pointer; identify affected notification ids via version field/time window; suppression/correction message policy; provider deletion/recall if supported; audit + postmortem; do not silently delete rows; check legal/security implications.

5. **How do quiet hours and time zones work across DST and a user who changes regions mid-campaign?**
   *Discussion:* store UTC plus IANA timezone; evaluate policy at scheduled send and again at actual send; recompute local time; cancel stale marketing items; critical categories exemption requires explicit policy; testing across DST boundaries.

6. **Design exact opt-out propagation, including provider-side bounces and deletion requests.**
   *Discussion:* durable suppression table, versioned preference write, cache invalidation, provider suppression/bounce handling, invalid tokens, audit trail, 5s target vs 60s provider reconciliation; legal vs marketing categories; hard delete vs tombstones; what happens if preference service is down (fail-safe skip).

7. **What is the difference between exactly-once delivery and exactly-once effects here? Can you give an example where the provider sends twice?**
   *Discussion:* network/provider ambiguity, retries, provider webhook duplicates; exactly-once effects require idempotency at durable state/provider message key; example: timeout after provider accepted, retry produces duplicate SMS/email unless provider supports idempotency; user-visible dedupe cannot revoke an already delivered message, so dedupe window and provider semantics matter.

8. **How does this design survive a regional outage? What are the RTO/RPO and the consistency caveats?**
   *Discussion:* multi-AZ per region, async cross-region replication/warm standby, outbox checkpoints, provider routes by region, failover of intake/DNS; preference/opt-out suppression must fail safe; accepted events must replay without duplicate sends; RTO 30 min / RPO 5 min is a target requiring restore drills and reconciliation.
