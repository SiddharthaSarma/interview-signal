# Real-World Design: Payment Gateway, Wallet & Ledger

## 1. Problem Statement, Actors & Scope

Design a payment platform that lets users pay merchants, hold and spend wallet balances, receive refunds and payouts, and gives finance an auditable record of every movement of money. A payment API is not just a charge call: it has to survive ambiguous timeouts with an external processor, duplicate webhooks, retries, partial refunds, reconciliation breaks and a region failure without double-charging or losing money.

The system separates three concerns that are often confused:

- **Payment orchestration:** the state machine that decides what to charge, when to authorize/capture, and how to recover from an unknown provider outcome.
- **Wallet and double-entry ledger:** the internal accounting source of truth for balances and money movement. Every transaction balances to zero across accounts.
- **Settlement, payout and reconciliation:** proving that our ledger agrees with the processor and bank, then moving funds out to merchants and users.

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| Payer / wallet user | Pays, tops up, withdraws, transfers, requests/gets refunds, views receipts |
| Merchant | Accepts payments, configures payout account, sees settlement reports and disputes |
| Payment platform | Orchestrates PSP calls, tokenization, risk, ledger posting, refunds and payouts |
| External PSP / card network / bank | Authorizes and settles charges, handles 3-D Secure/SCA, sends webhooks and statements |
| Finance / risk / compliance | Reconciliation, adjustments, fraud, AML/KYC, PCI, audit and regulator queries |
| Support / SRE / on-call | Investigates stuck payments, PSP incidents, webhook lag, ledger invariants and outages |

### Core use cases

1. A payer pays a merchant with a card, wallet balance or supported alternative payment method; authorization, capture/settlement and receipt are traceable.
2. A user tops up a wallet, withdraws to a bank, or transfers to another user; available balance never goes negative without an explicit credit product.
3. A merchant or payer requests a full or partial refund, including asynchronous PSP outcomes and chargeback/dispute events.
4. Finance runs settlement statements from PSPs/banks against the ledger, investigates breaks and posts audited adjustments.
5. On-call queries why a specific payment is stuck and safely retries, cancels or compensates it.

### In scope

- Payment intent/API, risk hook, PSP adapter routing and 3-D Secure handoff; wallet accounts, holds, double-entry ledger and immutable journal.
- Idempotency/state machine, webhook ingestion, refunds, payouts/settlement batches, reconciliation and maker-checker adjustments.
- Strong consistency per account/transaction, audit, PCI-scoped security, disaster recovery and operational recovery.

### Out of scope

- Building the card network, issuer bank, acquiring bank or KYC/AML decision engine; the platform integrates with vendors and risk services.
- Credit underwriting, lending/interest, tax calculation, invoicing/ERP and complex FX arbitrage (multi-currency conversion is an explicit extension; conversion policy must be owned by finance).
- The full fraud ML platform; the design defines hooks and decisions, not model training.
- Cryptocurrency settlement and payment-network protocol changes.

### Assumptions and constraints

- **Assumption:** 50M active payers, 10M payments/day, 30% YoY growth; peak factor 10 (holiday/campaign), target **1,000 TPS sustained, 3,000 TPS short bursts**.
- **Assumption:** average payment is USD 25; wallet/P2P transfers and refunds add ~20% volume; ledger postings average ~4 entries per payment.
- **Assumption:** multiple PSPs and payment methods, multiple currencies, 7-year financial-record retention (organization/regulator assumption), PCI DSS scope applies to card data.
- **Constraint:** card PAN/CVV never enters our application databases; use PSP-hosted fields/tokenization or a token vault in a narrowly scoped PCI environment. Never log card or full bank details.
- **Constraint:** a payment is not declared successful to the user or merchant until the corresponding durable state is committed. External provider calls cannot participate in a local database transaction.
- **Target:** multi-AZ active processing with synchronous durable replication within a region; cross-region warm standby with stated RTO/RPO and PSP-evidence reconciliation. Exact RTO/RPO is an organizational decision, benchmarked below.

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Create and authorize a payment for a payer/merchant/amount/currency idempotently. | Retrying the same payer request/idempotency key returns the same payment id/status; no second charge intent or ledger posting is created. |
| FR2 | P0 | Capture/confirm an authorized payment and handle PSP results, including 3-D Secure/SCA, asynchronously where required. | Every payment reaches a terminal or explicitly pending-recoverable state; a user can see a safe status and receipt. |
| FR3 | P0 | Support wallet balances with holds, top-ups, withdrawals and P2P transfers such that debits never exceed available balance. | Under concurrent debits, total balance plus holds equals the ledger-derived value; no negative available balance without an explicit credit product. |
| FR4 | P0 | Record every money movement as an immutable double-entry ledger transaction. | For every committed transaction, debits equal credits per currency; entries are append-only; balances and statements are derived. |
| FR5 | P0 | Issue full/partial refunds and process chargeback/reversal events idempotently. | Refund total never exceeds captured amount; duplicate refund requests return the same refund; ledger reversal is balanced. |
| FR6 | P0 | Reconcile internal payments/ledger against PSP/bank statements and surface unmatched items with an audited adjustment workflow. | Daily settlement control totals match or every break is assigned/investigated with an audit trail; no silent edits. |
| FR7 | P1 | Pay out merchant/user balances on a schedule with idempotent batches and bank-confirmed status. | A payout is never paid twice; batch totals reconcile to bank acknowledgements and ledger. |
| FR8 | P1 | Provide auditable access for support/finance: payment lookup, event history, ledger entries, disputes and maker-checker adjustments. | Every operator action is authenticated, authorized, logged and reversible only by a compensating entry. |

These requirements are outcomes; PSP adapters, consensus/relational ledger, outbox and specific providers are design choices in later sections.

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Payment API availability | 99.99% monthly; inability to reach a PSP degrades that route, not the whole API | Checkout is revenue-critical; we can fail over PSPs and queue recoverable work. |
| Availability | Wallet/ledger write availability | 99.99% within the active region, with deliberate write pause during unsafe failover | Never trade a ledger invariant for uptime. |
| Latency | Card payment authorize response (excluding 3DS) | p95 < 700 ms, p99 < 1.5 s | Includes PSP round trip; users abandon slow checkout. |
| Latency | Wallet transfer/ledger post | p95 < 100 ms, p99 < 250 ms in-region | Internal strong consistency must still feel instant. |
| Latency | Payment status read | p95 < 100 ms (cached billing-safe projection) | Support/merchant systems poll status heavily. |
| Throughput | Payment/ledger writes | 1,000 TPS sustained, 3,000 TPS bursts; horizontally scalable to 10× | Black Friday, payroll and merchant batches arrive in spikes. |
| Scalability | Partitioning | Ledger/account partitions scale to 10× without changing API or idempotency semantics | Business growth cannot require a ledger rewrite. |
| Durability | Committed ledger/payment writes | No loss after acknowledged commit; synchronous multi-AZ replication; daily backups + WORM archive | Money must be recoverable, not reconstructed from memory. |
| Consistency | Money invariants | Strong/linearizable per account and per ledger transaction; double-entry sum zero; serializable or equivalent conflict control for transfers | Lost updates or overspending are unacceptable; cross-account transfers need atomic reservations/consensus. |
| Consistency | External state | PSP authorization/capture and webhooks are eventually consistent; status is monotonic and reconciled; external outcome may be unknown/pending | Networks time out; never mark a payment failed until the PSP state is known or compensated. |
| Security & privacy | Card data exposure | No PAN/CVV stored or logged in core; tokenized/PSP-hosted fields; encryption in transit/at rest; least privilege | PCI scope and breach impact; payment credentials are high-value. |
| Compliance | Audit and retention | 7-year financial records (assumption), immutable audit, maker-checker, access reviews; PCI DSS and applicable AML/KYC/SCA/privacy rules | Regulators, card networks and finance require evidence and traceability. |
| DR | Regional failure | RTO 30 min, RPO ≤5 min for regional loss, with PSP statements/webhooks used to repair the gap; no lost customer money | Cross-region synchronous replication is costly; accepted writes in the primary region are multi-AZ durable, and a small failover window is reconciled with external evidence. |
| Observability | Invariant and money-risk detection | 100% ledger transaction invariant checks; reconciliation break age/value dashboards; alert on any invariant violation | A silent imbalance is worse than a visible outage. |
| Cost | Unit economics | Processing fees/payout costs tracked per transaction/merchant; no duplicate provider calls; storage tiered | PSP interchange/processing fees and duplicate retries can dominate margin. |

## 4. Capacity Estimation

All figures are **Assumptions** unless marked **Derived** or **Target**.

### Traffic

- **Assumption:** 10M payments/day average; 50M active payers.
- **Derived:** average payment rate $= 10\text{M} / 86{,}400 \approx 116$ TPS.
- **Target:** peak factor 10 for checkout campaigns/holidays $\approx 1{,}157$ TPS; provision for 1,000 TPS sustained and 3,000 TPS bursts.
- **Assumption:** 20% extra wallet/P2P/refund transactions $\approx 2\text{M/day}$; average ledger postings 4 per payment and 2 per wallet transfer.
- **Derived:** average ledger entries $\approx (10\text{M} \times 4 + 2\text{M} \times 2) / 86{,}400 \approx 509$ entries/s; peak $\approx 5{,}090$ entries/s (with headroom, target 6,000/s).
- **Assumption:** status/read traffic ~10× payments $\approx 1{,}160$ reads/s average, 11,600/s peak; mostly served from read replicas/projection with serializable writes untouched.
- **Growth (Assumption):** 30% YoY DAU/payment growth. At 1 year $\approx 13M$ payments/day, peak ~1,500 TPS; at 5 years ~37M payments/day, peak ~4,300 TPS (without pricing/campaign changes). Capacity plan must support 10× current volume (10,000 TPS target).

### Storage

- **Assumption:** payment record 2 KB, ledger entry 300 B (IDs, account, direction, amount minor, currency, txn id, timestamps), outbox/event average 1 KB, PSP webhook stored 2 KB; 10M payments + 40M entries + ~10M events per day.
- **Derived:** payment data $20\text{GB/day}$; ledger $12\text{GB/day}$; events/webhooks $~20\text{GB/day}$; total $\approx 52\text{GB/day}$, before indexes/replication/backups.
- **Derived:** 5 years at current volume $\approx 52\text{GB} \times 1{,}825 \approx 95\text{TB}$ logical; with 3× replication + backups + read indexes + archive copies plan **300–500 TB**; growth to 5-year target multiplies stored data roughly 3.7× on average, so capacity planning should be above ~1 PB. This is why ledger entries are narrow, append-only and archived to object storage; the hot window is ~13 months.
- **Derived bandwidth:** 1,000 TPS × 2 KB request/response payload each way $\approx 2$ MB/s = 16 Mbps at peak, with 3,000 burst ≈ 48 Mbps (excluding TLS/retries). PSP call volume 1,000/s—the PSP's API quota, not our bandwidth, is the likely bottleneck.
- **Derived archive:** WORM/cold copies for financial retention; index queries limited to hot partition + archived query path for support.

### Settlement and capacity drivers

- PSP authorization/capture calls: ~1k/s peak; webhooks may arrive delayed/duplicated at 2–3× event volume. Webhook consumers must be elastic and idempotent.
- Reconciliation: 10M payments/day across PSPs; statement ingestion in batches, e.g., 100k–1M rows per file. Partition matching by PSP + settlement date + currency; schedule so daily close completes within a defined window (target: 95% of breaks identified by T+1 12:00 UTC, assumption).
- Payouts: if merchants choose weekly payouts, batch volume could be ~2M payouts/day; batching and partner limits dominate, not average QPS.
- Wallet hot accounts: a very active merchant or treasury account can receive thousands of entries/s; subaccounts/partitioning and read projections are necessary (section 14).

## 5. API Design

### Payment APIs

```http
POST /v1/payments
Authorization: Bearer <payer-token or merchant-key>
Idempotency-Key: 5b5f0c2a-7c4e-4f3f-a2a1-9c2d6ef4d700
Content-Type: application/json

{
  "payer_id": "u_123",
  "merchant_id": "m_42",
  "amount_minor": 2500,
  "currency": "USD",
  "payment_method_token": "pm_abc",
  "capture": "automatic",
  "metadata": { "order_id": "ord_98124" }
}
```

```http
201 Created
{
  "payment_id": "pay_83910",
  "status": "requires_action",
  "next_action": { "type": "3ds_redirect", "url": "https://..." },
  "amount_minor": 2500,
  "currency": "USD"
}
```

`POST /v1/payments/{payment_id}/capture` (idempotent capture for `manual` capture; body can include a final amount if partial capture is allowed), `POST /v1/payments/{payment_id}/cancel`, and `GET /v1/payments/{payment_id}` return current authoritative status. `GET /v1/payments?merchant_id=...&status=...&created_after=...&cursor=...&limit=50` uses keyset/cursor pagination and requires merchant or support authorization. Never use unbounded OFFSET or return raw card details.

### Refunds, wallet and payout APIs

```http
POST /v1/payments/{payment_id}/refunds
Authorization: Bearer <merchant-or-support-token>
Idempotency-Key: refund-intent-98124-1
{ "amount_minor": 500, "reason": "customer_request" }

201 Created
{ "refund_id": "ref_1001", "payment_id": "pay_83910", "amount_minor": 500, "currency": "USD", "status": "pending" }
```

Partial refunds are allowed up to the captured amount minus previous refunds; the DB enforces the sum with a transaction/constraint. Refunds may be asynchronous; webhooks settle them.

```http
GET /v1/wallets/{user_id}/balance?currency=USD
Authorization: Bearer <user-token>

200 OK
{ "currency": "USD", "available_minor": 15000, "held_minor": 0, "version": 42 }

POST /v1/wallets/{user_id}/transfers
Idempotency-Key: transfer-991
{ "to_user_id": "u_999", "amount_minor": 1200, "currency": "USD" }
-> 201 Created { "transfer_id": "tr_55", "status": "completed" }
```

Top-up `POST /v1/wallets/{user_id}/topups` and withdrawal `POST /v1/wallets/{user_id}/withdrawals` are idempotent and expose status. `GET /v1/wallets/{user_id}/ledger?cursor=...&limit=100` returns cursor-paginated journal entries with running balance handled by a projection. Do not expose mutable balance updates.

### Webhooks, admin and errors

- `POST /v1/psp/webhooks/{provider}`: verify signature and timestamp, persist raw event with unique provider event id before returning `200`. Unknown/duplicate events are idempotent; malformed or unsigned events get `400/401`, never update state.
- `GET /v1/admin/payments/{id}/events?cursor=...` returns the append-only state/receipt trail for support; admin adjustments use `POST /v1/admin/ledger/adjustments` with a reason, idempotency key and maker-checker approval before commit. `GET /v1/admin/reconciliation?date=...&status=...&cursor=...` exposes breaks.
- Errors: `400` validation/invalid amount; `401/403` auth; `404` unknown resource; `409` idempotency-key reuse with different request body or state conflict; `422` unsupported currency/amount/PSP route; `429` rate limit with `Retry-After`; `503` if the durable ledger cannot commit (never acknowledge a payment as successful). A PSP decline is a **business result** (e.g., `status: declined` with a normalized decline code and safe `200/201` response, or `402` with a stable error body), not an internal 5xx.
- Authorization: user tokens can act only on their own wallets/payments; merchant API keys/mTLS are scoped to merchant and allowed operations; support/finance roles use RBAC and step-up authentication; webhooks use provider signatures and replay-window checks. Idempotency keys are durable for at least the maximum retry/retention window (e.g., 7 days) and tied to the authenticated principal.

## 6. Data Model

### Core entities

| Entity | Key fields | Keys / indexes |
|---|---|---|
| `payment_intent` | `payment_id`, `idempotency_key`, `payer_id`, `merchant_id`, `amount_minor`, `currency`, `capture_mode`, `status`, `psp`, `psp_payment_ref`, `risk_decision`, `created_at`, `updated_at` | PK `payment_id`; unique `(payer_id, idempotency_key)`; index `(merchant_id, created_at)`; index `(psp, psp_payment_ref)` |
| `payment_event` | `event_id`, `payment_id`, `type` (created/authorized/captured/refunded/disputed...), `source`, `provider_event_id`, `payload_hash`, `created_at` | Append-only; unique `(source, provider_event_id)`; index `(payment_id, created_at)` |
| `refund` | `refund_id`, `payment_id`, `idempotency_key`, `amount_minor`, `status`, `psp_refund_ref`, `created_at` | PK `refund_id`; unique `(payment_id, idempotency_key)`; index `(payment_id, status)` |
| `wallet_account` | `account_id`, `owner_type` (user/merchant/clearing/fee), `owner_id`, `currency`, `available_minor`, `held_minor`, `version`, `status` | PK `(owner_type, owner_id, currency)`; optimistic version; hot-account subaccounts allowed |
| `ledger_account` | `ledger_account_id`, `account_type`, `owner_id`, `currency`, `normal_balance`, `active` | PK `ledger_account_id`; indexed by owner; chart of accounts is controlled config |
| `ledger_transaction` | `txn_id`, `idempotency_key`, `type`, `currency`, `reference_type`, `reference_id`, `posted_at`, `status` | PK `txn_id`; unique `(idempotency_key)`; partition by account-group/currency-dependent shard |
| `ledger_entry` | `entry_id`, `txn_id`, `account_id`, `direction` (debit/credit), `amount_minor`, `currency`, `created_at` | Append-only immutable; PK `entry_id`; index `(account_id, created_at)`; enforced sum debits = credits per txn at commit |
| `psp_webhook` | `provider`, `provider_event_id`, `event_type`, `payload`, `received_at`, `processed_at`, `status` | Unique `(provider, provider_event_id)`; outbox/processing index |
| `reconciliation_item` | `recon_id`, `provider`, `settlement_date`, `payment_id`, `provider_ref`, `expected_minor`, `actual_minor`, `status` (matched/break), `reason` | Unique `(provider, provider_ref, settlement_date)`; indexes by status/date/value |
| `payout` | `payout_id`, `merchant_id`, `amount_minor`, `currency`, `bank_account_ref`, `idempotency_key`, `status`, `provider_ref` | PK `payout_id`; unique idempotency; index merchant/status |

`wallet_account` is a materialized projection of `ledger_entry`; it is updated in the same transaction/serializable boundary as the entries. Rebuildable from the ledger plus a checkpoint, but a rebuild is an investigation operation, never a routine balance calculation under hot load.

### Partitioning, sharding and relationships

- A payment references a payer, merchant and provider; ledger postings reference accounts. Keep the transaction and all its entries atomic. Use a serializable/consensus-backed relational store (or carefully sharded relational partitions with a two-phase reservation protocol) for ledger writes; do not split a transaction's postings across eventually consistent stores.
- Partition large tables by time (payment/event/ledger entry monthly) and by account-group/merchant hash for hot write paths. A single merchant's clearing/payable account can be a hot partition; support subaccounts/partitioning and read projections, never duplicate-balance writes.
- Replicas serve reporting/read projections only; a balance used to authorize a debit is read from the authoritative ledger path with a version/lock/consensus guard, not a lagging replica. Cross-account transfers acquire/debit available funds atomically (reservation/ledger transaction); on cross-shard designs, use durable reservations with idempotent completion and compensating release.
- Money is stored as integer minor units plus currency code. Never use floats. Each currency has an exponent; rounding for fees/FX is a finance-owned policy recorded with the transaction.

### Lifecycle and schema evolution

- Ledger and payment records are retained 7 years (assumption) with hot data ~13 months; older entries are archived to WORM/object storage and accessible through an audited support query path. Webhooks/raw provider payloads may have shorter legal retention after extraction, subject to dispute/hold requirements.
- Append-only events support audit and repair. Do not hard-delete a financial record to satisfy a privacy request without legal review; apply PII minimization/tokenization and retain the financial fact under the organization's legal basis.
- Schema changes are expand/contract: add nullable fields, deploy writers, backfill in idempotent batches, retain old readers during rollout, then remove after verification. Ledger data migrations never rewrite posted amounts silently; corrections are compensating entries.

## 7. High-Level Architecture

```mermaid
flowchart TD
    Client["Payer / merchant client"] --> Edge["API Gateway (TLS, auth, rate limit)"]
    Edge --> PayAPI["Payment API / Orchestrator"]
    Edge --> WalletAPI["Wallet & Ledger API"]
    PayAPI --> Risk["Risk / fraud decision"]
    PayAPI --> PaymentDB[("Payment DB (strong writes)")]
    PayAPI --> Outbox["Transactional outbox"]
    Outbox --> Bus["Kafka / durable event bus"]
    PayAPI --> Router["PSP router & adapters"]
    Router --> PSP["External PSP / card network / bank"]
    Router --> Vault["Token vault / PSP-hosted fields"]
    PSP -->|"webhooks"| Webhooks["Webhook ingress (signature verify, dedupe)"]
    Webhooks --> PaymentDB
    Webhooks --> Outbox
    WalletAPI --> Ledger["Ledger service"]
    Ledger --> LedgerDB[("Serializable ledger DB (journal, accounts)")]
    Ledger --> Outbox
    Bus --> Recon["Reconciliation / statement matching"]
    Bus --> Notify["Receipts & notification service"]
    Bus --> Analytics["Analytics / reporting (read replicas)"]
    Recon --> ReconDB[("Reconciliation & adjustments store")]
    Recon --> Ledger
    Finance["Finance / support (maker-checker)"] --> Admin["Admin API / audit"]
    Admin --> Ledger
    Admin --> ReconDB
    PayoutSvc["Payout service"] --> Bus
    PayoutSvc --> Ledger
    PayoutSvc --> Bank["Bank / payout provider"]
```

Consistency/fencing fundamentals are in [CAP & Consistency](hld-cap-consistency.md) and [Distributed Systems](hld-distributed-systems.md); outbox/saga mechanics are in [Messaging & Async](hld-messaging.md), and storage indexes are in [Databases & Storage](hld-databases.md).

### Component responsibilities

- **API gateway/auth:** authenticates payer/merchant/support principals, applies per-principal/per-route rate limits, rejects oversized/invalid payloads and forwards only authenticated context. Card data is handled in the PSP/token-vault boundary, not by core services.
- **Payment API / orchestrator:** owns the payment state machine, risk hook, idempotency records and PSP adapter calls. It commits payment intent/state and outbox events in the same local transaction when possible. It returns only committed states to the caller.
- **Risk/fraud service:** returns an allow/review/decline decision and reason code in the authorization path or as an async re-score. Integrates with velocity checks and merchant/customer risk; a timeout follows the policy for that risk level (fail-closed for high-risk routes, queue for review when policy allows).
- **PSP router/adapters:** selects a provider by method, currency, country, cost, health and merchant preference; calls with a provider idempotency key; normalizes error/decline/3DS responses; captures receipts. One adapter bug must not break all payment methods (bulkheads/timeouts/circuit breakers).
- **Webhook ingress:** verifies signature/replay window, persists the raw event uniquely, immediately ACKs and processes via idempotent consumer. It maps provider state to an allowed internal transition and re-queries PSP for ambiguous events instead of trusting an out-of-order webhook blindly.
- **Wallet/ledger service:** creates accounts, holds, and double-entry transactions; exposes authoritative balance and history. Ledger postings are immutable; balances are derived projections updated transactionally. It enforces currency/rounding, balances and posting rules.
- **Outbox/event bus:** reliably carries committed domain events (payment authorized/captured, refund, ledger posted, reconciliation break) to notifications, analytics, fraud features and payouts. Consumer handlers are idempotent on event id.
- **Reconciliation service:** ingests PSP/bank statement files and settlement reports, matches by provider references, amount, currency and date, computes control totals and produces break work items. Adjustments are proposed and approved via maker-checker, then posted as balanced ledger transactions.
- **Payout service:** batches eligible merchant/wallet balances, reserves funds in the ledger before calling the bank/payout provider, records bank accept/reject/reversal, and reconciles. Never pays twice on retry; reversal creates compensating ledger entries.
- **Observability/admin:** business dashboards (auth/capture success, PSP availability, settlement timeliness), invariant monitors, audit query, runbooks.

### Request and event flows

**Card payment (automatic capture):**

1. Client calls `POST /v1/payments` with idempotency key and tokenized method. Payment API validates/auths, checks risks, creates `payment_intent` + idempotency record + outbox event in a transaction, and returns authorization progress.
2. Router calls the selected PSP with a provider idempotency key derived from `payment_id`/attempt. A 3DS `requires_action` response is returned to the client; the browser/app completes the PSP-hosted challenge.
3. PSP sends an authorization webhook (or the client polls). Webhook ingress stores the signed event uniquely; a consumer transitions the payment to `authorized`/`requires_capture` if the transition is legal.
4. For automatic capture, the orchestrator calls capture (idempotently) and/or handles the PSP capture webhook. On a successful capture, ledger service posts a balanced transaction: debit the PSP clearing/receivable account for the gross amount, credit merchant payable for the net amount, credit fee-revenue account for the processing fee. The ledger transaction id references the payment/capture event.
5. Payment state becomes `captured`, outbox emits receipt/analytics/settlement events. Merchant settlement/payout later debits merchant payable and credits the payout clearing/bank account.

**Wallet transfer (synchronous strong path):**

1. Wallet API validates user from token, amount/currency, idempotency key and recipient.
2. Ledger service starts a serializable transaction: check/reserve payer available balance, post balanced entries (debit payer wallet available, credit recipient wallet available, with any fee entries), update both projections, commit. The idempotency key makes retries safe.
3. Only after commit does the API return `201 completed`; an outbox event drives notification/receipt. If the transaction times out/rolls back, return an unknown/retryable error and let the idempotent request resolve the state.

**Refund/payout (async):** a refund creates an idempotent refund record and, where applicable, a provider refund call; the merchant/payer balances move only on confirmed provider result or a recorded debit hold/clearing entry. Payout reserves the merchant balance first, then calls the bank asynchronously; confirmation marks the payout paid, failure/reversal releases or compensates.

**Sync vs async:** wallet debits/captures and ledger invariant writes are synchronous and strongly consistent; PSP calls are synchronous on checkout but outcomes may require async webhook resolution; notifications, receipts, analytics, reconciliation and settlements are asynchronous. A `202`/pending status is only used where the user can safely retry/poll and no unrecorded money movement is implied.

## 8. Component Deep Dives

### 8.1 Double-entry ledger, serializability and partitioning

The ledger is the financial system of record. Each transaction is an atomic set of entries whose signed amounts sum to zero per currency. Balances are projections of entries; no code updates a balance without a corresponding journal transaction. The chosen design is a relational/consensus-backed ledger with serializable transactions per account-group and time-based partitioning; this gives linearizable account debits and an audit trail.

Cross-shard/cross-account transfers are the hard case: two wallets may live in different shards. Options:

1. **Single serializable ledger cluster / distributed SQL** (chosen for core balances): broader transaction scope, simpler invariants, higher coordination cost.
2. **Two-phase reservation protocol across shards:** debit/reserve on payer shard, credit on payee shard with prepared state, idempotent commit/abort and reconciliation; needed at extreme scale, but more failure states.
3. **Eventual dual-entry across shards** is rejected for customer balances because a partial posting is visible money loss/creation. It may be acceptable for analytics/read models, never the ledger.

Hot merchant/clearing accounts are handled with subaccounts and aggregated reporting, not by dropping constraints. Never cache an authoritative balance for a debit decision without a version/fencing or Reservation; read replicas can serve display and support queries only. Fee/rounding rules are part of the posting plan and versioned.

### 8.2 Idempotency and the payment state machine

Payment states are explicit (e.g., `created → authorizing → requires_action → authorized → capture_pending → captured`, plus `declined`, `canceled`, `refund_pending/refunded`, `disputed`). Only whitelisted transitions are allowed, and the current state plus version is checked in the same transaction as the update.

Idempotency is enforced at three layers:

- **Client/producer retry:** unique idempotency key per principal/endpoint stored with the request hash and response reference. Same key + same body returns the stored result/current status; same key + different body returns `409`.
- **Internal event consumers:** unique provider event id and domain event id; applying an event twice is a no-op. Outbox events carry stable ids; DLQ replay is safe.
- **PSP calls:** provider idempotency keys and stable references. A timeout is an **unknown outcome**, not a decline; the orchestrator queries the PSP or waits for the webhook before deciding. Retrying a provider call without a key risks a double charge.

Webhooks can be duplicated, delayed and out-of-order. Store each raw event uniquely, deduplicate, and apply only monotonic/legal transitions (or reconcile by querying PSP state). A late authorization webhook after a capture must not move state backwards. Unknown PSP outcomes have a dedicated reconciler and office-hours runbook.

### 8.3 PSP routing, webhooks and 3-D Secure

Adapters hide provider-specific auth/capture/refund/decline codes, currencies, limits and SCA flows behind a normalized contract. Routing considers method/currency/country, PSP health and quota, cost, merchant configuration and risk; a circuit breaker isolates a failing provider. Do not fail over a card authorization after an ambiguous timeout to another PSP without checking the first outcome, or a customer may be charged twice. Route *before* the first call; for retries use the same PSP/attempt and its idempotency key or query status.

3-D Secure/SCA is a redirect/step-up flow at the provider. Keep the payment intent `requires_action` with an integrity-protected return URL and nonce; verify the provider result server-side, never trust the browser's success page. Webhooks are signed and timestamp-checked; reject stale/replayed events. The webhook handler returns quickly after durable storage; processing is async so provider retries do not cause duplicate internal actions.

### 8.4 Reconciliation, payouts and data repair

Control totals are computed per PSP, settlement date and currency: sum of payments/captures/refunds per our ledger vs PSP statement totals and bank settlement. Matching keys are provider references plus amount/currency; unmatched items become explicit breaks grouped by cause (late timing, fee mismatch, missing webhook, duplicate, refund timing, chargeback). Automatic adjustments are limited to deterministic low-risk cases and still require an audit/idempotent posting.

The reconciliation pipeline is idempotent by statement file/row key. A missing webhook can be repaired by querying PSP APIs and applying the event; a duplicate charge requires a refund/compensating entry approved by finance, never editing the original ledger entry. Payouts are two-phase: reserve the merchant payable balance with a ledger hold, submit a batch to the bank/provider with a stable batch/item idempotency key, then settle against bank acknowledgement/rejection/reversal. Bank files are matched like PSP statements; a failed payout releases the hold; a reversal posts a compensating debit/credit. Keep a maker-checker workflow for manual corrections and an immutable audit trail (who, why, source evidence, before/after references).

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Ledger store | Serializable/consensus-backed relational ledger, partitioned, append-only journal | Eventually consistent NoSQL balance store | Correctness/money invariants outweigh write throughput; partition and scale reads separately. |
| Cross-shard transfers | Serializable transaction where feasible; reservation/two-phase for scale-out | Eventual double-entry | Eventual postings can create/lose money temporarily; reservation protocol needs recovery/reconciliation. |
| PSP integration | Multiple adapters with pre-call routing, idempotency and circuit breakers | Single PSP or naive retry on another provider | Availability/cost/routing vs complexity; cross-provider retry after ambiguity risks double charge. |
| Unknown provider outcomes | Pending/unknown state + reconciliation/webhook/query | Mark failed immediately | A false failure leads to a second charge or angry/fraud cases; reconciliation delays final status but is safe. |
| Reconciliation adjustments | Maker-checker compensating ledger entries | Direct UPDATE of balances | Audit and regulatory traceability; more operational steps for rare breaks. |
| Card data handling | Tokenization/PSP-hosted fields, no PAN/CVV in core | Storing/masking PAN internally | Minimizes PCI scope and breach impact; less control over some token flows. |

## 9. Distributed Systems Considerations

- **Consistency model:** linearizable/serializable for wallet and ledger writes, payment state transitions and idempotency uniqueness; read-your-writes for user payment history; eventual for PSP webhooks, notifications, analytics and settlement statements. External calls are not part of the internal transaction.
- **CAP/PACELC in practice:** during a partition, prioritize correctness and availability of reads where safe, but pause/deny balance-moving writes that cannot prove consistency. The ledger must favor CP over AP for writes; reporting/analytics can be AP.
- **Replication and failover:** synchronous multi-AZ replication for committed payment/ledger writes; read replicas for reporting; cross-region warm standby with async replication and RPO target. Failover tests must include verifying in-flight PSP calls and webhooks, replaying outbox, and preventing split-brain wallet writes (single-writer/leader lease with fencing).
- **Distributed transactions/sagas:** the core ledger uses a local serializable transaction. External PSP operations cannot join 2PC; use the payment orchestration state machine with idempotent commands, outbox, and compensating refunds for a capture that should not have happened. Do not call a bank inside a DB transaction.
- **Locks/leader election:** ledger shard ownership uses leases with fencing tokens; a lost lease must prevent stale writers from committing. Never rely on a Redis lock alone for balance authorization. Distributed locks may coordinate payout batches or reconciliation shards, with idempotency and DB constraints as backstops.
- **Ordering and delivery:** payment events are ordered per payment by state-machine version, not by relying on wall-clock timestamps; webhooks are at-least-once and can reorder; ledger postings for a payment are serialized through the state machine. Outbox consumers are idempotent; retries use backoff/circuit breakers.
- **Backpressure:** webhook and commit throughput spikes are absorbed by bounded queues; if the queue/DB is saturated, return 503 to merchants/PSPs (they retry) rather than dropping events or acknowledging unsafe writes. Separate critical capture/refund lanes from reporting/reconciliation.
- **Time/idempotency:** provider webhook timestamps are not trusted for ordering; use monotonic internal sequence/version and receipt times for audit. Idempotency key uniqueness is scoped to principal+operation and has a retention period at least as long as retries/disputes.
- **Partition skew:** hot merchants/accounts create hot partitions; use subaccounts, per-currency partitions, batching and read projections. Rebalancing must preserve account-to-shard ownership with fencing; redesign keys only through a planned migration.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation |
|---|---|---|---|---|
| Payment API instance failure | Health checks, 5xx, latency, LB ejection | Brief request failures | Other instances serve; clients retry with same idempotency key | State/response replay is idempotent; no duplicate charges |
| Payment DB primary failover | Replication/HA monitoring, write errors | Brief write unavailability; reads may continue from replicas | Return 503 for uncommitted writes; do not ACK; pause PSP captures if they depend on uncommitted state | Promote synchronous replica, verify fencing and transaction log; retry pending requests; query PSP for in-flight calls |
| Ledger DB failure | Consensus/HA alarms, commit failures | Wallet writes/captures unavailable; payment authorization may still be pending but no balance moves | Fail closed for balance-moving operations; queue recoverable events; reads use last safe projection with warning | Promote/restore from synchronous replica/backup; replay outbox; invariant audit and reconciliation before reopening writes |
| Cache failure | Cache errors, latency | Slower reads; no authoritative balance impact | Read-through from DB; expensive queries rate-limited | Rebuild cache; no ledger repair needed if cache is non-authoritative |
| Broker/outbox failure | Publish failures, consumer lag, outbox age | Delayed notifications/analytics/settlement, not lost payments | API/ledger continue committing + outbox; pause payouts if settlement events are stale | Outbox publisher retries; replay idempotently; alert on age/SLO |
| PSP timeout/outage | PSP error/latency dashboards, circuit breakers | Some methods unavailable or pending; checkout friction | Route new payments to healthy PSPs where safe; keep ambiguous attempts pending; use alternate method; don't cross-provider retry without status check | Query PSP state, process delayed webhooks, reconcile; customer support tooling for pending payments |
| Duplicate/missing/out-of-order webhook | Webhook anomaly monitors, provider reconciliation | Wrong or stuck payment status if mishandled | Durable event store, idempotent transitions, pending state; requery provider | Replay from provider API/statement; apply legal transitions; audit |
| Network partition between services/regions | Health probes, cross-region lag, split-brain alerts | Region-local failures or reconciliation gaps | Fail closed for ledger writes if quorum/consistency cannot be proven; serve reads with staleness; queue cross-region events | Fence stale leader; replay after heal; conflict resolution by transaction/version/idempotency; reconcile with PSP/bank |
| AZ failure | Zone health, capacity alarms | Brief latency/errors; HA failover | Multi-AZ replicas/consensus elect; stateless services scale in surviving AZs | Rebalancing, outbox replay, verify no split-brain writes; drill regularly |
| Regional outage | Region health, DNS, database failover status | Primary region payments/wallet unavailable | Route intake to DR region if safe; close new balance-moving writes until consistency confirmed; PSP webhooks queue/retry | RTO 30 min/RPO ≤5 min; restore latest backup/replica, replay PSP statements/webhooks, reconcile gaps with PSP evidence; no double payout |
| Data corruption/bad deploy/adjustment error | Invariant monitor, reconciliation breaks, canary, audit review | Wrong balances or misclassified payments | Stop writes/feature flag, pause affected processors/payouts, preserve forensic logs | Restore from backup/point-in-time, replay immutable journal, identify affected txns, post audited compensating entries; never silently edit |
| Reconciliation/settlement service failure | File lag, break age, control totals missing | Delayed settlement visibility; merchant payout maybe delayed | Delay payouts if reconciliation is not fresh; continue capturing payments with clear pending status | Backfill files idempotently, re-run matching, escalate breaks; SLA on close |
| Payment/ledger corruption/partial apply | Invariant violation, 2PC prepared records | Possibly inconsistent state/money | Fail closed, open incident bridge, block affected accounts only with legal/ops approval | Use journal/outbox/provider evidence to identify committed vs not; compensating entries/refunds; postmortem |

**Source of truth and repair:** internal ledger journal is the internal source of truth; PSP/bank statements are external evidence. Never rewrite history: append compensating transactions. All repairs require audit, idempotency keys and maker-checker above defined thresholds.

## 11. Security & Compliance

- **Authentication/authorization:** user OAuth/OIDC tokens with short lifetimes and scoped scopes; merchant API keys (or mTLS) with scoped permissions and rotation; webhooks authenticated via provider signatures/timestamps; admin RBAC with least privilege, approval workflows and step-up/MFA. Never authorize a payment based solely on a mutable request body or client-supplied amount without revalidating against the stored intent/mandate.
- **Card data / PCI:** keep PAN/CVV out of core services, logs, traces and support screens; use tokenization or hosted payment fields. A separate token vault/PSP boundary is in PCI scope, with HSM/KMS-backed keys, no raw card data in Kafka, and annual ASV scans/pen-tests (organizational). Tokenization does not remove the need to protect tokens and authentication.
- **Encryption and secrets:** TLS 1.2+ between all hops; encryption at rest for DB/backups/object archives; envelope encryption/KMS with rotation; secrets in a vault, not config/repo. Field-level encryption for bank account numbers and sensitive PII; masking in logs/operator views.
- **Tenant/merchant isolation:** merchant id in every record/cache key/query; authorization tests that one merchant cannot read another's payments/statements. Wallet users can only access their own balances/ledger; support access requires ticket + audited role.
- **Fraud and abuse:** velocity/amount rules, device/risk signals, 3DS/SCA, merchant risk scoring, chargeback monitoring, PSP-provided fraud tools. Risk decisions are auditable and have safe default for uncertain high-risk transactions. Rate-limit payment/refund APIs per principal/IP/merchant and block card testing patterns; refund/chargeback abuse controls must be in place.
- **Audit and compliance:** immutable audit log for state changes, operator actions, adjustments, template/route config, key changes and data access. Maker-checker and segregation of duties for manual ledger adjustments and payouts. Label organizational requirements: PCI DSS for card data, PSD2/SCA in applicable regions, AML/KYC/sanctions screening for regulated money movement, GDPR/privacy for user data, tax/reporting and SOX-like controls if public-company finance applies. Data residency for regional deployments is a configurable constraint.
- **Privacy:** minimize PII, tokenize account identifiers, set retention based on financial/legal obligation vs user deletion rights, and support legal holds. Do not log full request payloads; store only hashes/redacted fields where possible. Never expose PSP secret keys to clients or frontend code.

## 12. Observability & Operations

### SLIs, SLOs and alerts

- **Payment success:** successful authorization/capture rate by route/currency/merchant; PSP error rate; checkout p95/p99. SLO: 99.95% eligible payment attempts reach a deterministic terminal state; alert on decline-rate anomalies and PSP latency/error burn.
- **Ledger correctness:** every committed transaction balanced; no negative available without authorized credit; projection lag; transaction commit p95; failed/retried commits. SLO: zero invariant violations; page immediately on any unbalanced transaction or negative-balance invariant breach.
- **Idempotency:** duplicate-effect detections (same idempotency key different body, duplicate charge suspects), idempotency store lookup errors; SLO zero duplicate charge from our retries (measure suspects, manual review).
- **Webhooks/outbox:** webhook processing lag/signature failures/DLQ depth; outbox age; consumer lag. SLO: 99% of webhooks processed within 60 s, alert on age > SLO.
- **Reconciliation:** statement ingestion freshness, matched %, unresolved break count and value, age of oldest break; daily close SLO. Alert on missing files/control total mismatch or breaks above threshold.
- **Payouts/refunds:** pending age, bank rejection/reversal rate, batch SLO; alerts on failed batches and unappeased reversal.
- **Security/compliance:** failed auth spikes, access anomalies, WAF/fraud alerts, key rotation expiry, audit-log write failures.

### Instrumentation and operations

- Use payment id/txn id as correlation keys in traces (no card data, no raw PII); metrics use low-cardinality labels (provider, method, currency, status, route) and avoid merchant/user IDs as labels (exemplars/logs for drilldown). Record state transition counters and PSP latency histograms per provider.
- Structured audit events: who/what/when/reason/old-state/new-state/reference-id; separate append-only audit storage with retention independent of product logs. Log levels and sampling must keep all error/decline/reconciliation events while sampling high-volume debug.
- Runbooks: PSP outage/failover, pending-unknown payment resolution, duplicate webhook replay, webhook signature failure, reconciliation break, payout failure, ledger invariant breach, regional failover, key rotation. A designated incident commander and finance/compliance liaison for money-impacting events.
- Deployment: expand/contract migrations, canary by provider/merchant cohort, feature flags for routing/reconciliation rules, rollback without rewriting ledger. DB migrations are backwards compatible; schema changes tested on production-like data. No direct database edits outside audited break-glass.
- Capacity/headroom dashboards: ledger commit pool, DB connections, consensus latency, broker partitions, PSP quotas, webhook backlog, reconciliation throughput. Load-shed noncritical report queries first; fail closed for balance writes.

## 13. Cost Optimization

- **Major cost drivers:** PSP acquiring/interchange/processing fees and per-transaction fixed fees (dominant for low-ticket payments), cross-border/currency fees, payouts/bank transfer fees, cloud DB/consensus writes and synchronous replication, backups/WORM storage, observability volume, fraud/risk vendor calls, chargebacks and customer support.
- **Levers:** route to least-cost eligible PSP per method/merchant/country while preserving success and risk constraints; batch captures/payouts where the product permits; retry only idempotently and cap retries (duplicate calls cost money and may incur fees); avoid unnecessary micro-payments or set minimum ticket/fee policy; store narrow ledger entries and archive old records off hot storage; separate read replicas/reporting to keep high-availability core lean; sample tracing and reduce high-cardinality logs; cache static token/route config; verify provider statements to recover fee overcharges.
- **Do not over-optimize:** cutting reconciliation/synchronous replication/audit to save cloud cost creates financial loss and compliance exposure far bigger than the savings. The architecture explicitly accepts higher ledger cost for correctness.
- **Unit economics:** track cost per successful payment, per merchant, per PSP route, per payout and per dispute; compare processing fees vs retry rate/success rate; budget caps/tenant pricing. Price FX/rounding policy separately. Use illustrative vendor fees only with the label "illustrative/contract-specific"; do not assert universal rates.

## 14. Scalability & Evolution

### At 10×

- 10,000 TPS peak payments and ~60k ledger entries/s: partition payment/ledger tables by time and merchant/account group; scale PSP adapters per provider quota; use a consensus-backed or distributed SQL ledger with sufficient partitions; shard reconciliation by provider/date and batch statements.
- Hot merchants and clearing accounts become the first bottleneck. Introduce subaccounts/aggregated reporting, batch settlement entries and per-merchant rate limits without weakening invariants. Move read projections (status/search) to a dedicated read store fed by outbox, never let the read store authorize debits.
- Idempotency keys and webhook dedupe tables become large; partition by principal/time and keep sufficient retention for dispute/retry windows. PSP rate limits and webhook storms dominate before compute.

### At 100×

- A single global ledger write cluster is no longer enough. Split into regional ledgers by currency/regulatory boundary with an explicit cross-region settlement/clearing protocol; keep per-account linearizability and avoid cross-region synchronous calls on every payment. Multi-region active-active requires conflict-free ownership of account ranges plus consensus/replication, not last-write-wins balances.
- Use two-phase reservation/escrow for cross-shard transfers at scale and an idempotent settlement engine; ledger journal can be event-sourced with periodic snapshots, but authoritative balances still require a consistent materialization. Payout and reconciliation become separate sharded pipelines with per-provider/bank rate coordination.
- New payment methods/currencies/regions become adapter/routing/regulatory profiles. Introduce multi-tenant isolation and data-residency partitions; add ledger archival/query service for 7-year records; delegate cost/fraud orchestration to specialized systems while retaining audit and invariant checks.
- Eventually separate authorization risk/issuing from capture/settlement; the payment state machine and ledger entry contract remain stable so downstream reporting, payouts, disputes and refunds evolve without redefining money movement.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1: idempotent create/authorize | Payment API + payment DB | Unique `(principal, idempotency_key)`, state machine, PSP idempotency key | API retry storm, DB failover | 100× duplicate-request test; same key different body 409; failover during call |
| FR2: capture and PSP result/3DS handling | Orchestrator + PSP adapters + webhook ingress | Durable intent state, signed webhook ingest, provider query for unknown outcomes | PSP timeout/outage, duplicate/out-of-order webhook | Provider sandbox fault injection; webhook replay/out-of-order tests |
| FR3: wallet balances and safety | Wallet/Ledger service | Serializable debit/hold/transfer with balance projection and version/fencing | Concurrent debit spike, cross-shard transfer | Concurrency race test; invariant "available + held = journal projection"; partition test |
| FR4: immutable double-entry ledger | Ledger DB + posting engine | Balanced atomic transactions, append-only journal, derived balances | Ledger DB failover, partial write, bad adjustment | Invariant checker; random kill during commit; replay/restore and sum zero test |
| FR5: refunds/reversals | Refund API + orchestrator + ledger | Per-payment refund sum constraint, idempotent provider refund, balanced reversal | Duplicate refund, partial refund race, PSP refund failure | Concurrency/duplicate refund test; provider fail/reconcile tests |
| FR6: reconciliation | Reconciliation service + statements | Control totals, matching keys, break workflow, audited maker-checker | Missing file, late webhook, duplicate charge | Synthetic statement/break fixtures; daily close drill; control total mismatch alert test |
| FR7: payout | Payout service + ledger holds | Reserve balance, idempotent provider batch, bank acknowledgment/reversal matching | Bank timeout/reversal, duplicate payout | Failover/retry idempotency test; bank simulator duplicate/reversal |
| FR8: auditable admin/support | Admin API + audit log + DB constraints | RBAC/MFA, maker-checker, compensating entries, immutable audit | Bad operator adjustment, unauthorized access | Permission matrix test, audit review, dual-control test |
| NFR availability/latency | Multi-AZ API/PSP/DB, queues | Synchronous critical path kept minimal; failover/retry; health checks | AZ outage, PSP slowdown | Load/shape test at 1k/3k TPS; SLO dashboards; AZ failover game day |
| NFR durability/DR | Synchronous multi-AZ DB + cross-region standby/outbox | WAL/replication, backups, webhook replay, PSP evidence reconciliation | Region loss, split brain | Restore/failover drill measuring RTO/RPO; ledger reconciliation after restore |
| NFR security/PCI/privacy | Token vault/PSP boundary, auth, KMS, audit | Tokenization, scoped tokens/MFA, TLS/at-rest encryption, masking, access reviews | Credential leak, card-data exposure | Pen-test, scope/data-flow review, secret/scan checks, authorization tests |
| NFR observability/invariants | Ledger invariant monitor + dashboards + traces | Balanced-txn check, reconciliation break metrics, per-provider latency/error, SLO alerts | Silent imbalance, webhook lag | Inject imbalance/duplicates in test env; alert route test; chaos drills |
| NFR cost efficiency | PSP routing, retry/idempotency, storage tiering | Cost-aware eligible routing, retry caps, archive, sampling, fee reconciliation | Route cost drift, retry storm | Unit-cost dashboard; routing/cost A/B analysis; reconciliation fee audit |

## 16. Interview Follow-Up Questions

1. **The PSP timed out on a capture call. Did the customer pay? What do you return and what do you do next?**
   *Discussion:* timeout is an unknown outcome, not a failure. Persist `capture_pending/unknown` with the PSP idempotency key; query PSP status and/or await webhook. Do not mark failed or retry on another PSP. Only after authoritative PSP status/webhook/reconciliation is the state terminal. Explain user-visible pending status, support tooling, and avoiding a duplicate charge/refund.

2. **A merchant with 60% of volume is a hot account. How do you scale the ledger without creating an inconsistent balance?**
   *Discussion:* partition by account/merchant; hot account subaccounts/aggregated reporting; serializable/consensus ledger; maybe two-phase reservations if cross-shard. Reject eventual double-entry across customer balances. Cache is for reads only; authoritative debit path isn't computed from replicas. Explain read projections and how shard rebalancing uses fencing/migration.

3. **PSP webhooks are delivered twice and out of order. Walk through the state machine and data constraints.**
   *Discussion:* unique provider event id insert; only legal monotonic state transitions; version compare-and-set; late auth after capture ignored/reconciled; query provider if ambiguous; outbox consumer idempotence. Webhooks ACK after durable raw storage, async processing with retries/DLQ. Explain refund/chargeback event ordering.

4. **Design partial refunds exactly. How do you prevent a merchant from refunding more than captured when requests race?**
   *Discussion:* refund table unique idempotency; transaction-level lock/serializable check of captured minus prior/refund-pending; provider refund idempotency; state transitions; async provider result; ledger reversal balanced; handling declined/failed refund and reconciliation. Refund limits and why "refund sum constraint" is not a simple read check.

5. **The primary region is lost. What is your RTO/RPO, and how do you ensure no customer is charged twice or a payout is duplicated?**
   *Discussion:* synchronous multi-AZ commit; async cross-region replication gives RPO gap; pause writes/verify consistency during promotion; recover from backup + PSP/bank statements; replay outbox/webhooks idempotently; payout resubmission with stable ids and bank reconciliation; cluster fencing prevents stale writers. RTO/RPO are targets with drills, not slogans. Ask whether the business prefers synchronous cross-region (higher latency/cost, RPO 0) if required.

6. **How would you detect and repair a corrupted ledger balance or a bad manual adjustment?**
   *Discussion:* invariant checks (sum zero, projection vs journal), reconciliation with PSP/bank, immutable journal and backfills, stop affected writes, forensic logs, compensating entries with maker-checker, customer/bank remediation. Never edit balances directly. Need backups/PITR and audit; postmortem; threshold for regulator/customer notification if applicable.

7. **Why not just use a distributed NoSQL store or a message queue to update balances asynchronously?**
   *Discussion:* money invariants and serializable per-account state; async dual-entry can create/lose funds transiently; NoSQL constraints/idempotency/transactions vary. Use NoSQL for idempotency/webhook dedupe or projections if suitable, but not as the authority for balance without a consensus protocol. State what throughput requirements would force the reservation/two-phase evolution.

8. **If a card network requires 3-D Secure for a transaction and the user abandons the challenge, what is the state and what happens to the reservation?**
   *Discussion:* `requires_action` with timeout/expiry, no ledger debit until authorization, idempotent callback/return validation, provider query; abandon → expire/cancel, release any hold, no phantom capture. Explain notification/support and audit. Consider wallet hold vs card auth differences.
