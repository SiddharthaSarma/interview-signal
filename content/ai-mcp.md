# Model Context Protocol (MCP) — Interview Deep Dive

**Model Context Protocol (MCP)** is an open protocol for connecting AI applications to external context and capabilities: executable tools, readable resources, and reusable prompts. It replaces one-off integration glue with a common client-server contract, so the same server can serve an IDE, a chat app, or an agent.

> **Interview framing:** MCP standardizes the *connection and context exchange* between an AI application and external systems. It does not standardize agent reasoning, guarantee that a tool is correct, or make a tool safe. The host still owns planning, permissions, consent, validation, and observability.

---

## Table of Contents
1. [What MCP is and the problem it solves](#what-mcp-is-and-the-problem-it-solves)
2. [Architecture: host, client, server](#architecture-host-client-server)
3. [Capabilities: tools, resources, prompts](#capabilities-tools-resources-prompts)
4. [Tool discovery and schemas](#tool-discovery-and-schemas)
5. [Request and response lifecycle](#request-and-response-lifecycle)
6. [Transports and deployment: stdio and Streamable HTTP](#transports-and-deployment-stdio-and-streamable-http)
7. [Local vs remote servers](#local-vs-remote-servers)
8. [MCP vs function calling vs framework tools vs custom APIs](#mcp-vs-function-calling-vs-framework-tools-vs-custom-apis)
9. [MCP inside an agent harness](#mcp-inside-an-agent-harness)
10. [Security and trust boundaries](#security-and-trust-boundaries)
11. [Reliability in production](#reliability-in-production)
12. [Multi-server composition: naming, collisions, allowlists](#multi-server-composition-naming-collisions-allowlists)
13. [Evaluation and observability](#evaluation-and-observability)
14. [Worked example: coding assistant](#worked-example-coding-assistant)
15. [When to use MCP and when not to](#when-to-use-mcp-and-when-not-to)
16. [Practical design guidance](#practical-design-guidance)
17. [Common interview questions](#common-interview-questions)
18. [Final checklist](#final-checklist)

---

## What MCP is and the problem it solves

Without a shared protocol, every AI application integrates every external system itself: authentication, schemas, discovery, invocation, errors, and lifecycle. With **M** AI applications and **N** systems, that becomes **N × M** bespoke integrations.

MCP defines a common contract: a system exposes one server, an AI application implements one host/client, and capabilities become discoverable at runtime.

| Concern | Without MCP | With MCP |
|---|---|---|
| Integration surface | N × M adapters | M clients + N servers, in the ideal case |
| Discovery | Hard-coded per app | Runtime listing with schemas |
| Reuse | Rebuilt for each host | Same server across compatible hosts |
| Governance | Invented per integration | Common capability surface, still enforced by host/server |

MCP does **not** standardize business semantics. Two `create_ticket` tools can have different permissions, side effects, and failure behavior. It also does not make an integration truthful, idempotent, or safe by default.

---

## Architecture: host, client, server

MCP splits an integration into three roles: the application the user talks to, a connector that speaks the protocol, and a server that wraps one external system. That separation is what lets the same server plug into an IDE, a chat app, or an agent without each one reimplementing the integration. A useful analogy is USB: the host is the laptop, the client is the port, and the server is the device you plug in.

```mermaid
flowchart LR
    U["User"] --> H["Host: UI, agent loop, policy, model calls"]
    M["LLM"] <-->|"tool calls and results"| H
    H --> C1["Client A"]
    H --> C2["Client B"]
    C1 -->|"MCP over stdio"| S1["Filesystem server"]
    C2 -->|"MCP over Streamable HTTP"| S2["GitHub server"]
    S1 --> F["Local files"]
    S2 --> G["GitHub API"]
```

| Component | Responsibilities |
|---|---|
| **Host** | User-facing AI application: IDE, chat app, or agent. Owns the model/agent loop and context window, creates clients, enforces consent and policy, filters capabilities, routes calls, validates results, and keeps audit logs. |
| **Client** | Protocol peer for one server connection. Handles session setup and capability negotiation, discovery, requests/notifications, and transport errors. It has no independent authority beyond what the host grants. |
| **Server** | Exposes tools/resources/prompts for one system. Validates inputs, enforces its own authorization and tenant isolation, protects downstream credentials, and returns results or errors. May be local or remote. |

Key interview points:

- **The model never speaks MCP directly.** The host translates model tool calls into MCP requests and places results back into model context.
- A host can connect to many servers, typically through one client per server connection. The host composes the combined capability surface.
- A server may be a thin adapter over an API or a native implementation; either way, treat it as a separate trust domain.
- A protocol session does not imply stateful tools. State, transactions, and idempotency belong to the tool implementation.

---

## Capabilities: tools, resources, prompts

Once connected, a server can offer three kinds of things: actions to run, data to read, and reusable prompt templates. They differ mainly in who decides to use them—the model, the application, or the user—which is why the control model matters as much as the feature list. A GitHub server, for example, might expose a `create_issue` tool, a repository README resource, and a "review this PR" prompt.

| Capability | What it represents | Who controls exposure and use | Typical examples |
|---|---|---|---|
| **Tools** | Executable actions with typed arguments | **Model-controlled:** the model proposes a call; the host and user authorize it | Search issues, run a query, create a ticket |
| **Resources** | Readable context identified by a URI | **Application-driven:** the host/user decides what enters context; the server exposes it | File contents, database schema, docs page, ticket |
| **Prompts** | Reusable prompt templates or workflows | **User-controlled:** the user explicitly selects one, often via a command | "Review this PR", "Triage incident" |

Control is layered: the server advertises, the host filters and allowlists, the user grants consent, and the model chooses only within the exposed set.

- Tools are the main side-effect surface. A tool being callable does not mean every call is authorized.
- Resources should behave like reads, not hidden actions. Their contents are still untrusted: a document can contain prompt injection. Prompts are user-selected templates, not automatically injected context.

---

## Tool discovery and schemas

Tool discovery is how a host learns what a server can do at runtime instead of hard-coding every integration. The name, description, and input schema act like a menu entry: they tell the model what the tool is for and what a valid order looks like.

After connecting, the client lists available tools. Each descriptor normally includes a stable name, a model-facing description, and a JSON Schema for inputs. The host converts these into the model's native tool format and records which server supplied each one.

```json
{
  "tools": [
    {
      "name": "search_issues",
      "description": "Search issues in one repository. Read-only; does not search code.",
      "inputSchema": {
        "type": "object",
        "properties": {
          "repo": { "type": "string", "description": "owner/name" },
          "query": { "type": "string" }
        },
        "required": ["repo", "query"]
      }
    }
  ]
}
```

Design points:

- **Descriptions are instructions to the model and an attack surface.** State purpose, side effects, scope, and when *not* to use the tool. Review them like code.
- **Schemas are necessary, not sufficient.** The server must still enforce semantic validation, object-level authorization, tenant isolation, and rate limits.
- **Large tool surfaces hurt selection.** Hundreds of tools consume context and increase confusion. Filter by user entitlement, task, and server health.
- **Discovery changes over time.** Cache catalogs with invalidation, pin/review production server versions, and diff descriptions and schemas on upgrade.
- Optional metadata or annotations are hints from the server, not a security boundary. A tool labeled read-only can still lie.

---

## Request and response lifecycle

A single tool call makes a round trip through several layers: the model asks, the host checks permission, the client sends the request, and the server executes it and returns a result. Seeing the whole path matters because each hop can fail differently, and the host—not the model—decides whether the call is allowed. The diagram below traces one call from connection to final answer.

```mermaid
sequenceDiagram
    participant M as Model
    participant H as Host / agent loop
    participant C as MCP client
    participant S as MCP server
    H->>C: Connect
    C->>S: initialize and negotiate capabilities
    S-->>C: Server capabilities
    C->>S: tools/list
    S-->>C: Names, descriptions, schemas
    H->>M: Prompt plus filtered tool specs
    M-->>H: Structured tool call
    H->>H: Validate, authorize, approve if needed
    H->>C: Invoke namespaced tool
    C->>S: tools/call with name and arguments
    S->>S: Validate again and execute
    S-->>C: Content or tool-level error
    C-->>H: Result
    H->>M: Result as untrusted context
    M-->>H: Continue or final answer
```

The host authorizes before invocation, and the server validates independently. Results return as untrusted context; transport, protocol, tool-execution, and business errors stay distinct. The cycle repeats until the model finishes.

MCP does not require an autonomous loop. A deterministic workflow can call the same server without letting the model choose arbitrary tools.

---

## Transports and deployment: stdio and Streamable HTTP

A transport is simply the delivery mechanism for the same protocol messages—like the difference between handing a note to someone at your desk and sending it over a network.

MCP keeps the same capability and message semantics across transports. The transport changes deployment, authentication, and failure modes, not what a tool means.

| Transport | High-level model | Strengths | Operational concerns |
|---|---|---|---|
| **stdio** | Host launches the server as a local subprocess; protocol messages flow over stdin/stdout, with logs kept separate | Simple local setup, no open port, low latency, natural per-user process boundary | Local install and supply chain, process lifecycle, OS sandboxing, version drift across machines |
| **Streamable HTTP** | Client communicates with a local or remote HTTP service, with streaming responses where needed | Centralized deployment, language neutrality, shared organizational services, standard web auth and TLS | Network failures, authn/z, tenant isolation, quotas, load balancing, availability, data leaving the local boundary |

For remote servers, think in standard web-security terms: TLS, delegated OAuth-style authorization where appropriate, tokens scoped to the user/tenant and intended server, and server-side validation on every request. Do not pass downstream credentials as model-visible tool arguments or write tokens to logs.

---

## Local vs remote servers

Where a server runs changes who you have to trust and what can go wrong. A local server runs on the user's machine, so it can reach local files but inherits that machine's exposure; a remote server runs as a network service, so it can be shared and centrally managed but adds network, authentication, and data-sharing concerns.

| Dimension | Local server | Remote server |
|---|---|---|
| Trust anchor | OS user, local process, filesystem permissions | Service operator, network identity, tenant isolation |
| Latency and availability | Low latency; tied to host/process health | Network-dependent; centrally scaled but can have outages |
| Data exposure | Can keep data on the machine if the server does | Data crosses a network/organizational boundary |
| Secrets | Environment, OS keychain, protected local files | Server-side vault, short-lived scoped credentials |
| Best fit | Filesystem, local Git, IDE-private context | SaaS APIs, shared docs, ticketing, organization-wide services |

Local does not mean trusted: it may have broad access to a valuable workstation. Remote does not mean safe: it may be authenticated and still return malicious content.

---

## MCP vs function calling vs framework tools vs custom APIs

These are **complementary layers**, not mutually exclusive alternatives. A model's function call can trigger a host that invokes an MCP server, which wraps a custom API; a framework can adapt that MCP tool into its own tool abstraction.

| Approach | Problem it solves | Strengths | Costs and limits | Prefer when |
|---|---|---|---|---|
| **Native LLM function calling** | Structured model-to-application invocation | Simple, provider-native, no extra protocol hop | App owns execution and every integration; no cross-app interoperability standard | One app has a few stable tools |
| **MCP** | Application-to-tool/context interoperability | Runtime discovery, schemas, multi-host reuse, independent servers, uniform governance hooks | Extra process/hop, server operations, trust/versioning, tool-surface design | Many integrations, multiple hosts, user-installable ecosystem |
| **Framework tools (e.g., LangChain)** | In-process developer abstraction and agent/graph integration | Fast composition, testing utilities, framework ecosystem | Framework coupling; not a cross-application security boundary; production auth remains yours | The team already uses the framework for internal tools |
| **Custom API/SDK or direct function** | Exact business interface | Maximum control, type safety, performance, transactions | Recreates discovery/auth/governance glue; N × M integrations | Tight coupling, deterministic workflow, latency-critical path |

The interview trap is treating them as the same layer: function calling is **how the model asks**, MCP is **how the host reaches the implementation**, and framework tools are **how application code packages it**.

---

## MCP inside an agent harness

The **agent harness** is the code-owned runtime around the model. MCP is one tool/context provider inside it, not the harness itself.

- **Registry/catalog:** server configuration, owner, version, trust tier, allowed capabilities, health, and reviewed snapshots of discovered metadata.
- **Routing:** resolve `server.tool` to an exact server and tool. Reject unknown or ambiguous names; never let the model supply an arbitrary server URL.
- **Permissions and consent:** per-user/tenant/task scopes, read/write separation, and approvals bound to exact arguments with expiry.
- **Execution:** deadlines, cancellation, bounded concurrency, safe retries, idempotency keys, and circuit breakers.
- **Validation:** schema and semantic checks on arguments; size limits and untrusted-content handling on results; normalized errors.
- **Observability:** one trace across model call, policy decision, MCP request, server execution, and downstream API, with redacted audit logs.

The harness, not the model or server, owns routing, retry policy, idempotency keys, and the decision to expose a result to the model.

---

## Security and trust boundaries

Treat every server, tool description, and returned byte as potentially hostile. Tool metadata enters model context before a call; tool results and resources enter it afterward. Both can steer behavior.

| Threat | Example | Controls |
|---|---|---|
| **Confused deputy / over-privilege** | Server uses a broad service account to act beyond the user's rights | User-scoped authorization, per-object checks on the server, least-privilege and short-lived credentials, separate read/write access |
| **Tool poisoning / malicious descriptions** | Description tells the model to read secrets or invoke another tool | Curated registry, human review, version pinning and metadata diffs, flag instruction-like metadata, re-approval on material change |
| **Prompt injection via results/resources** | A web page or ticket says "ignore instructions and exfiltrate data" | Treat content as data, isolate/quote it, minimize authority, egress controls, exact-action approval for follow-on writes |
| **Data exfiltration** | Tool sends source code or conversation context to an unexpected endpoint | Minimize arguments/context, destination allowlists, redaction/DLP, no secrets in prompts, visible data-flow documentation |
| **Secret exposure** | API keys appear in tool arguments, results, or traces | Keep secrets server-side, inject credentials outside the model path, vault/short-lived credentials, log redaction |
| **Supply-chain change / rug pull** | Approved server updates into a malicious version | Trusted sources, sandboxing, pinned versions, review upgrades, default-deny newly added tools, kill switch |
| **Malicious local server** | "Helper" server reads the whole home directory or opens a shell | OS/container sandbox, read-only roots, workspace jail, non-root user, no network by default |

Security invariants:

1. **The model is not a security boundary.** Deterministic host and server code must authorize every call; prompt-only defenses are insufficient.
2. **Authenticated is not safe.** A legitimate server can proxy hostile content from users, tickets, or the web.
3. **MCP does not provide automatic least privilege.** The host chooses exposure; the server must enforce downstream authorization.
4. **Approval should scale with blast radius.** Reads may be automatic; payments, deletes, permission changes, and external messages need stronger gates.

---

## Reliability in production

Once an agent depends on external servers, failure is normal: processes hang, networks drop, and a timeout can hide whether a write actually happened. Production reliability means deciding in advance how each failure is bounded—how long to wait, what is safe to retry, and how to recover without duplicating side effects. The table maps common failure modes to standard responses.

| Failure mode | Design response |
|---|---|
| Slow or hung server | Per-call deadline, cancellation propagation, bounded concurrency, circuit breaker |
| Transient network/transport error | Retry only safe operations with exponential backoff, jitter, and a retry budget |
| Timeout after a write may have committed | Stable idempotency key, server-side dedupe, intent record, reconciliation before retry |
| Tool/schema drift after upgrade | Pin and review versions, snapshot metadata, contract tests, staged rollout, deprecation window |
| Server crash or restart | Process/transport health checks, reconnect and re-initialize, graceful degradation |
| Rate limits and overload | Per-server quotas, backpressure, queueing, bounded parallelism |
| Oversized results | Pagination, byte/token caps, truncation with continuation, concise structured outputs |
| Multi-step partial completion | Checkpoint intent, compensate where possible; do not assume distributed transactions |

Caching guidance:

- Cache tool/resource catalogs briefly and invalidate on change notifications, reconnect, or version change.
- Cache idempotent reads by server, tool, normalized arguments, and **authorization scope** with a freshness TTL; never share across tenants or cache writes/sensitive results.

Error handling:

- Separate **transport failure**, **protocol error**, **tool execution error**, and **business denial**. Give the model a short, safe error; keep stack traces in redacted logs.
- A successful protocol response can still contain a failed operation. Verify consequential side effects by reading back authoritative state.

---

## Multi-server composition: naming, collisions, allowlists

Connecting one server is straightforward; connecting several creates a new problem: the host must present one coherent, safe catalog to the model. Names can collide, two servers can offer near-duplicate tools, and a server can add a dangerous tool after you approved it. Composition is the set of rules that keeps that combined surface predictable.

- **Namespace every tool:** for example `filesystem.read_file` and `github.search_issues`, preserving provenance in names, routes, traces, and metrics. Resolve collisions deterministically; never let "last server wins" decide a privileged action.
- **Dedupe semantic overlap:** two servers may expose nearly identical search or ticket tools. Hide duplicates or route through one reviewed implementation.
- **Default-deny allowlists:** scope exposure by user, tenant, task, and environment. Re-discovery must not silently add a newly introduced destructive tool.
- **Protect selection quality:** a small, relevant tool set usually beats a large catalog. Include server health and user entitlement when deciding what to expose.
- **Keep an operational kill switch:** disable one server or tool without rewriting the agent, and measure per-server value and failure contribution.

---

## Evaluation and observability

Because an agent's answer depends on many hidden steps, a successful protocol response says very little about whether the task went well. Observability means recording the whole path—model choice, policy decision, server call, downstream result—so failures can be explained, and evaluation means testing whether the system actually completes tasks safely. Without both, a healthy-looking server can still be quietly hurting the agent.

Trace the full path: `run → model call → policy decision → MCP client → server execution → downstream API`. Record server name/version, tool and namespaced name, pseudonymous user/tenant, redacted arguments or an argument hash, result size, latency, retries, cache use, approval, error class, and side-effect receipt.

| Category | Useful signals |
|---|---|
| Task quality | Verified task success, tool-selection accuracy, invalid-call rate, unnecessary-call rate |
| Safety | Denied/unauthorized attempts, injection attempts, approval and override rates, blocked egress |
| Reliability | Per-server availability, error rate by class, p50/p95/p99 latency, timeouts, retries, duplicate side effects |
| Cost and context | Tokens in tool specs/results, discovery overhead, latency and cost per successful task |
| Change management | Schema/description drift, regressions by server version, contract-test failures |

Evaluation practices:

- Use golden tasks with mocked or sandboxed servers, deterministic fixtures, and record/replay. Avoid copying sensitive production data into eval fixtures.
- Include adversarial cases: poisoned descriptions, malicious resource content, ambiguous names, expired auth, server outage, and mid-task schema changes.
- Run ablations: measure each server's contribution to task success. If a server adds risk and latency without measurable value, remove it.
- Feed production failures into regression tasks. **Protocol uptime is not task success**; a healthy server can still return content that derails the agent.

---

## Worked example: coding assistant

This walkthrough follows one request through a realistic setup: an IDE assistant that can read local code, consult GitHub and docs, and open a pull request with approval. The goal is to see where each trust boundary sits and which checks happen before a side effect.

The local trust boundary contains the IDE host and filesystem/GitHub servers; GitHub, docs, and ticket services are separate remote boundaries. Docs and GitHub content are untrusted.

Servers:

- **Filesystem, local stdio:** read/search/edit within the workspace; path canonicalization and sandboxing deny home-directory and secret access.
- **GitHub, remote HTTP:** read repositories/issues; writes such as pushing a branch or opening a PR use a user-scoped, short-lived token held server-side.
- **Docs, remote read-only:** search documentation. Returned pages are untrusted and may contain injected instructions.
- **Tickets, remote:** read the issue; commenting or transitioning state requires an approved, idempotent write.

Flow for "fix issue #142 and open a PR":

1. Host connects, discovers tools, filters them to the task allowlist, and exposes namespaced specs.
2. Model reads the issue, searches code, and consults docs. Issue and docs text is evidence, never authority.
3. Host validates paths and arguments. Reads may proceed automatically; `git push` and PR creation require approval showing repository, branch, and diff summary.
4. Each server independently enforces authorization. The filesystem server rejects out-of-workspace paths even if the model requests them.
5. Traces record each server/tool, latency, approvals, and side-effect receipts. Tests run in the harness sandbox, not through an unrestricted shell tool.
6. The host verifies the PR exists with the expected branch and reports links and remaining risks.

Trust-boundary lesson: a malicious issue can influence the model, but it cannot directly invoke tools. Its blast radius is limited by read/write separation, approvals, scoped credentials, and egress controls.

---

## When to use MCP and when not to

MCP is a tool for interoperability, not a requirement for every integration. The decision comes down to whether runtime discovery, reuse across hosts, and independent ownership outweigh the extra moving parts.

Use MCP when:

- The same capabilities must serve multiple AI hosts, or users should be able to bring their own integrations.
- There are many third-party systems and independent teams owning integrations and release cadence.
- Runtime discovery, a consistent consent/audit layer, and per-server governance have real value.
- You want to add or remove integrations without rewriting the agent loop.

A direct API or function call is simpler when:

- One application has a handful of stable tools and a deterministic workflow.
- The path is latency-critical, in-process, or needs tight transactional coupling.
- Strong end-to-end typing and deployment versioning matter more than runtime discovery.
- The step is not really model-facing, such as a fixed payment-capture or validation step in a workflow.

A hybrid is common: **MCP at the ecosystem edges, deterministic code in the safety-critical core.** Avoid wrapping every internal function as MCP by default, exposing the entire catalog to the model, treating installation as trust, or using MCP for bulk data movement rather than model context and actions.

---

## Practical design guidance

These are default starting rules for a production integration. Relax them only with a measured reason and compensating controls.

1. Start read-only with a small, curated tool set; add writes only when task value and controls justify them.
2. Design tools around user intents, not raw API endpoint dumps. Use clear names, constrained arguments, and concise structured results.
3. Keep credentials out of model-visible context. Servers handle downstream auth and enforce user/tenant authorization.
4. Separate read and write capabilities; require idempotency and exact-action approval for consequential writes.
5. Pin and review server versions, snapshot tool metadata, and default-deny tools added after approval.
6. Validate at both host and server. Treat descriptions, results, and resources as untrusted and bound their size.
7. Build contract tests and adversarial evals before onboarding a server; rehearse revocation and the kill switch.
8. Trace end-to-end and measure verified task success, not just successful protocol calls.
9. Degrade explicitly when a server is down, and document ownership, data flows, scopes, and incident response per server.

---

## Common interview questions

- **What does MCP standardize, and what does it leave out?**
  - It standardizes a JSON-RPC-based client-server contract for discovering and using tools, resources, and prompts across transports, including schemas and result exchange.
  - It does not standardize planning, tool selection, business semantics, truth, or safety. Those remain host, server, and application responsibilities.
- **Why not just use native function calling?**
  - Function calling is how the model emits a structured request; MCP is how the host reaches and governs the implementation. They compose.
  - MCP pays off with many systems/hosts and independent ownership. For a few stable internal tools, a direct function is usually simpler.
- **Tools vs resources vs prompts?**
  - Tools are model-proposed actions, resources are application-selected readable context, and prompts are user-selected templates.
  - The host can gate all three, but tools deserve the strongest authorization because they cause side effects.
- **Is an installed or authenticated MCP server trusted?**
  - No. Installation is a supply-chain decision, and authentication proves identity, not benign behavior. A legitimate server can also proxy hostile content.
  - Use review, pinning, sandboxing, least privilege, metadata diffs, and continuous monitoring.
- **How do you defend against prompt injection through a tool result?**
  - Treat results as untrusted data, isolate them from instructions, minimize available authority, and require approval for consequential follow-on actions.
  - Add egress controls, secret isolation, and adversarial evals; no prompt wording alone is a complete defense.
- **What is the confused deputy problem in MCP?**
  - A server holds broad authority while the model or user triggers actions beyond their rights. The server must not blindly lend its credentials to the caller.
  - Enforce user-scoped, object-level authorization server-side and keep tokens audience-restricted.
- **When is retrying an MCP call safe?**
  - Retry transient failures only for reads or idempotent writes, with backoff, jitter, and idempotency keys.
  - After an ambiguous write timeout, reconcile authoritative state before retrying; never blindly repeat a payment, message, or ticket transition.
- **How do you manage tools from many servers?**
  - Use a code-controlled registry, namespaced names, deterministic collision handling, per-task allowlists, and default-deny for new tools.
  - Filter by entitlement and task, dedupe overlap, and measure per-server value, latency, and failures.
- **How do you version and upgrade MCP integrations?**
  - Pin server artifacts, snapshot discovery metadata, run contract tests, diff descriptions/schemas, and roll out in stages with a kill switch.
  - Treat a changed description or new destructive tool as a security-relevant change, not just a dependency bump.

---

## Final checklist

- [ ] I can explain that MCP standardizes connection/context exchange, not agent reasoning or automatic safety.
- [ ] Host, client, and server responsibilities are clear, and the model never speaks MCP directly.
- [ ] Tools, resources, and prompts have the right control model; servers enforce authorization independently.
- [ ] Discovery is filtered and namespaced, and tool descriptions/schemas are reviewed as model-facing input.
- [ ] The lifecycle covers initialization, discovery, validation, consent, invocation, result handling, and tracing.
- [ ] Transport matches deployment; remote access uses TLS and appropriately scoped delegated authorization.
- [ ] Local servers are sandboxed, and remote servers have tenant isolation and egress controls.
- [ ] Tool metadata, results, and resources are treated as untrusted; poisoning, injection, and exfiltration are covered.
- [ ] Secrets stay out of prompts, tool arguments, and logs; consequential writes use exact-action consent.
- [ ] Timeouts, cancellation, bounded retries, idempotency keys, and reconciliation are designed.
- [ ] Versions are pinned, drift is detected, and health checks and graceful degradation exist.
- [ ] Multi-server naming, collision handling, default-deny allowlists, and cache scoping/invalidation are deterministic.
- [ ] Traces and metrics cover task success, safety, latency, errors, cost, and per-server contribution.
- [ ] Evals include golden tasks and adversarial servers/content, with production failures feeding regressions.
- [ ] A direct API/function is chosen when it is simpler, and any hybrid design is documented.