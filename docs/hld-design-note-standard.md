# HLD Real-World Design Note — Standard Structure

This document is the editorial contract for every note in **HLD → Real-World Interview Questions** (the `content/hld-design-*.md` notes). Existing and new design notes must follow it so readers get the same interview-ready coverage for every prompt.

Related docs: [the gap analysis and improvement plan](hld-content-review.md), [the content model](content-model.md), and the main [README](../README.md).

## Required sections

Use these exact level-2 headings, in this order. Keep the numbers in the headings; the reader and any in-page anchor use them.

1. `## 1. Problem Statement, Actors & Scope`
2. `## 2. Functional Requirements`
3. `## 3. Non-Functional Requirements`
4. `## 4. Capacity Estimation`
5. `## 5. API Design`
6. `## 6. Data Model`
7. `## 7. High-Level Architecture`
8. `## 8. Component Deep Dives`
9. `## 9. Distributed Systems Considerations`
10. `## 10. Failure Scenarios & Recovery`
11. `## 11. Security & Compliance`
12. `## 12. Observability & Operations`
13. `## 13. Cost Optimization`
14. `## 14. Scalability & Evolution`
15. `## 15. Requirement Traceability`
16. `## 16. Interview Follow-Up Questions`

Do not add a separate "Interview Summary & Trade-Off Matrix" top-level section. Put the decision/trade-off matrix at the end of section 8 as `### Decision and Trade-Off Matrix`. The automatic table of contents already covers navigation; remove hand-maintained TOCs when rewriting.

## Section requirements

### 1. Problem Statement, Actors & Scope

- Real-world product example(s) and the problem in one or two short paragraphs.
- `### Actors and stakeholders`: users, operators/admins, third parties, platform.
- `### Core use cases`: the read and write paths the interview will dive into.
- `### In scope` and `### Out of scope` as explicit lists.
- `### Assumptions and constraints`: scale numbers, deployment model, budget/compliance constraints. Label them as assumptions, not facts. Keep numbers consistent with section 4 and the overview.
- Avoid solution nouns in this section (no "Kafka", "Redis", "S3" unless it is a fixed constraint given by the interviewer).

### 2. Functional Requirements

- 5–8 prioritized requirements (`FR1`…`FR8`), ordered as P0/P1/P2 or `Must/Should/Could`.
- Each requirement is a user-visible outcome with a testable acceptance condition. Do not embed mechanisms ("use pre-signed URLs", "use a Redis sorted set"). If a mechanism is mandated by the prompt, put it under assumptions/constraints instead.
- Cover the primary read path, write path, ownership/auth behavior, and any cross-cutting user-visible behavior (notifications, history, deletion, moderation) that the design will actually address.

### 3. Non-Functional Requirements

- Give every requirement a metric, a target and a short rationale. Use a table with columns: `NFR | Metric | Target | Rationale`.
- Cover, at minimum: availability, per-path latency (p50/p95/p99 where relevant), throughput, scalability, durability, consistency/freshness, security & privacy, disaster recovery (RTO/RPO), observability, and cost efficiency.
- Use realistic, measurable SLOs. Do not write "never fails", "zero loss" or "100% accurate". Define the failure mode and the bound instead.
- If a target is an assumption, mark it as one; if it is a guarantee, state the mechanism that guarantees it.

### 4. Capacity Estimation

- Label every input as `Assumption`, `Target`, or `Derived`.
- Show DAU/MAU, actions/user/day, average QPS, peak factor and peak QPS, read:write ratio, payload sizes, daily/total storage, bandwidth, retention, and 1-year/5-year growth.
- Show the equations, round sensibly, and end with the architectural implication of each number ("this means one primary cannot absorb writes").
- Reconcile storage with retention: if raw media is retained, include it; if it is deleted after transcoding, state that lifecycle and its cost/durability trade-off.
- Keep one assumption set across the dedicated note, the overview and the quick-reference card.

### 5. API Design

- Main endpoints with HTTP method, path, auth requirement and purpose.
- Request/response examples for the core read and write flows (HTTP blocks or concise JSON).
- Cover authN/authZ, cursor/keyset pagination, idempotency keys where writes are retryable, rate limiting, versioning, and error handling.
- Use status codes and error codes that map to failure modes described later.

### 6. Data Model

- Entities and relationships, with a concise SQL/Cassandra-style schema or entity table.
- Primary key, secondary indexes, partition key, sharding strategy, replication strategy.
- Data lifecycle: TTL/retention, archival, deletion, hard vs soft delete.
- Schema evolution: additive fields, backfill, dual-write/read, index rebuild.
- State the consistency model required by each main entity.

### 7. High-Level Architecture

- A Mermaid `flowchart` diagram using the repository's quoted-node style.
- Component responsibilities.
- Request and event flows as numbered steps (happy path and the important slow/failure path).
- Mark synchronous vs asynchronous hops.
- Storage and caching choices with one-line justification each.
- Cross-link concepts to fundamentals notes (for example `[Caching](hld-caching.md)`, `[CAP & Consistency](hld-cap-consistency.md)`, `[Messaging & Async](hld-messaging.md)`, `[Databases & Storage](hld-databases.md)`, `[CDN & Media](hld-cdn-media.md)`, `[Distributed Systems](hld-distributed-systems.md)`) instead of re-explaining them.

### 8. Component Deep Dives

- The 2–4 decisions an interviewer would probe hardest, with alternatives, mechanics, failure behavior and a defended recommendation.
- Explain why a component/technology is selected; name when the alternative is better.
- End with `### Decision and Trade-Off Matrix` with columns `Decision | Chosen | Alternative | Why / trade-off`.

### 9. Distributed Systems Considerations

- Only the concepts that apply: consistency model, CAP/PACELC trade-off, replication, partitioning, leader election, distributed locks, idempotency, message delivery semantics, eventual consistency, backpressure, retry/timeout/circuit breaker, clock skew.
- State the concrete mechanism and the failure it prevents; do not write a textbook glossary.

### 10. Failure Scenarios & Recovery

- A table with at least: component failure (app/gateway), database failure or failover, cache failure, broker/queue failure, network partition, availability-zone failure, regional outage, data corruption or bad deploy, and recovery/reconciliation.
- For each: detection, user-visible impact, degraded behavior, recovery/backfill, and consistency caveat.
- Define recovery semantics with the durable source of truth and idempotent repair.

### 11. Security & Compliance

- AuthN/authZ, tenant isolation where relevant, encryption in transit/at rest, secrets/key management.
- Abuse/fraud/moderation controls relevant to the product.
- Audit logging, PII minimization, retention/deletion and applicable compliance regimes. Do not invent a compliance claim without labeling it as an assumption or organizational requirement.

### 12. Observability & Operations

- Per-requirement SLIs and SLOs, error budget and alert examples.
- Metrics, logs and distributed tracing (what correlation IDs and key dimensions you keep; cardinality/privacy concerns).
- Dashboards, runbooks, deployment/rollback, feature flags, canary and capacity/headroom checks.

### 13. Cost Optimization

- The major cost drivers (egress, storage, compute/GPU, request/operation, logging cardinality).
- Tiering/lifecycle, caching/CDN, batching/compression, reserved capacity, and architectural trade-offs that accept more computation/latency to cut cost.
- Include cost per unit where it helps, using `USD`/`GB` wording, not a `$` sign (the inline-math tokenizer treats pairs of `$` as math).

### 14. Scalability & Evolution

- How the design changes at 10× and 100× traffic.
- What breaks first and the next bottleneck (partition count, hot keys, fan-out, broker partitions, metadata, connection density).
- Growth/evolution path: new regions, new entity types, multi-tenancy, re-sharding, migration/backfill.

### 15. Requirement Traceability

- Include a table with exactly these columns:

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|

- Map every critical FR/NFR (at least 8 rows; coverage of P0 requirements is expected). Architecture component must match a component in the design. Implementation mechanism must be concrete. Failure scenario must match section 10. Validation must name a test, drill, metric or review gate.

### 16. Interview Follow-Up Questions

- 5–8 interviewer follow-ups, each with a short but substantive answer/discussion.
- Include at least two difficult trade-off questions and at least two production failure scenarios.
- Prefer "what changes if…" prompts (10× growth, regional outage, privacy deletion, exact consistency, cost cut) that test requirement reasoning.

## Style and repository constraints

- Preserve all useful existing diagrams, tables, calculations and deep dives when restructuring an existing note. Do not remove a requirement to hide a contradiction; resolve the design or state the trade-off and bounded guarantee.
- Markdown links to other notes use the plain `[label](note-basename.md)` form. Do not use `.md#fragment`; the reader does not intercept that form. External URLs are fine.
- Mermaid diagrams use `mermaid` code fences and quoted node labels, e.g. `Client["Client"] -->|"HTTPS"| LB["Load balancer"]`. Avoid raw HTML in Mermaid labels.
- Balance every code fence; prefer plain `http`, `json`, `sql`, `lua`, `bash`, `text` blocks.
- Inline math uses `$…$`; do not use `$` for currency. Existing `$` math is fine and renders through KaTeX.
- No HTML or MDX components. Use tables, lists, diagrams and fenced blocks only.
- Write for a Senior/Staff/Principal interview: lead with decisions, have numbers, name the failure mode, state the trade-off. No generic textbook filler and no unsupported marketing absolutes.
- New notes are archive-only: add the markdown file under `content/`, add an entry to `src/data/topics.ts` in the **HLD → Real-World Interview Questions** section, and update the overview. Then bump validator pins and docs counts (see `docs/content-model.md`).
