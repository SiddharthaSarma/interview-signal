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
8. [Remote MCP identity and lifecycle](#remote-mcp-identity-and-lifecycle)
9. [MCP vs function calling vs framework tools vs custom APIs](#mcp-vs-function-calling-vs-framework-tools-vs-custom-apis)
10. [MCP inside an agent harness](#mcp-inside-an-agent-harness)
11. [Security and trust boundaries](#security-and-trust-boundaries)
12. [Reliability in production](#reliability-in-production)
13. [Multi-server composition: naming, collisions, allowlists](#multi-server-composition-naming-collisions-allowlists)
14. [Evaluation and observability](#evaluation-and-observability)
15. [Worked example: coding assistant](#worked-example-coding-assistant)
16. [When to use MCP and when not to](#when-to-use-mcp-and-when-not-to)
17. [Practical design guidance](#practical-design-guidance)
18. [Common interview questions](#common-interview-questions)
19. [Final checklist](#final-checklist)
20. [Primary sources (revision-dated)](#primary-sources-revision-dated)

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
    subgraph LOCAL["Local trust boundary: user's machine"]
        U["User"] --> H["Host: UI, agent loop, policy, model calls"]
        H --> C1["Client A"]
        C1 -->|"MCP over stdio"| S1["Filesystem server<br/>(local process)"]
        S1 --> F["Local files"]
        H --> C2["Client B"]
    end
    M["LLM endpoint<br/>(separate context boundary)"]
    H <-->|"model calls + tool results"| M
    subgraph REMOTE["Remote trust boundary"]
        S2["GitHub server<br/>(remote HTTP service)"]
        K[("Downstream credential<br/>(server-side)")]
        G["GitHub API<br/>(downstream)"]
        K -.->|"injected at call time"| S2
        S2 -->|"scoped token"| G
    end
    C2 -->|"MCP over Streamable HTTP + TLS + scoped auth"| S2
```

| Component | Responsibilities |
|---|---|
| **Host** | User-facing AI application: IDE, chat app, or agent. Owns the model/agent loop and context window, creates clients, enforces consent and policy, filters capabilities, routes calls, validates results, and keeps audit logs. |
| **Client** | Protocol peer for one server connection. Handles transport setup, version and capability negotiation, discovery, requests/notifications, and transport errors. In the current `2026-07-28` revision that is per-request metadata plus optional `server/discover`; pre-`2026-07-28` revisions used the `initialize` handshake and, optionally, a session (see [Remote MCP identity and lifecycle](#remote-mcp-identity-and-lifecycle)). It has no independent authority beyond what the host grants. |
| **Server** | Exposes tools/resources/prompts for one system. Validates inputs, enforces its own authorization and tenant isolation, protects downstream credentials, and returns results or errors. May be local or remote. |

Key interview points:

- **The model never speaks MCP directly.** The host translates model tool calls into MCP requests and places results back into model context.
- A host can connect to many servers, typically through one client per server connection. The host composes the combined capability surface.
- **Boundaries follow deployment.** A local stdio server runs as a child process inside the host's machine boundary; a remote HTTP server is a separate network service with its own downstream APIs and server-side credentials; the model endpoint is a separate context boundary.
- A server may be a thin adapter over an API or a native implementation; either way, treat it as a separate trust domain.
- Connection state does not imply stateful tools. State, transactions, and idempotency belong to the tool implementation. (Pre-`2026-07-28` revisions could carry a connection-scoped session; the current revision is stateless at the protocol layer and passes cross-call handles as explicit tool arguments.)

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
    Note over C,S: handshake shown is the pre-2026-07-28 lifecycle; current 2026-07-28 requests carry version/capabilities in _meta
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

The `initialize` handshake shown above is the pre-`2026-07-28` lifecycle. In the current `2026-07-28` revision there is no connection handshake: every request declares its protocol version and client capabilities in `_meta`, servers implement `server/discover`, and results carry a `resultType`. See [Remote MCP identity and lifecycle](#remote-mcp-identity-and-lifecycle) for both eras.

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

## Remote MCP identity and lifecycle

A local stdio server inherits the developer's process and filesystem boundary. A remote server adds four things the earlier sections treated as boundaries: a network identity, an authorization server, server-side downstream credentials, and a stream that can fail after the server has already committed a write. This section is the implementation guide behind those boundaries: what client and server exchange around one remote tool call, which checks are protocol-mandated versus deployment choices, and which failure tests you should be able to write.

**Revision scope (checked 2026-12-24).** The specification site lists **`2026-07-28`** as the current revision, **`2025-11-25`** as the previous one, and treats `2025-11-25` and earlier as **legacy** initialization-based revisions. The two eras differ in exactly the mechanics this section is about, so both are described. The runnable companion `labs/ai/mcp-identity-streaming/` models the **`2025-06-18`** handshake-based line — the last legacy revision the AP-17/LP-07 prompts were written against — with the **`2025-11-25`** scope-challenge/step-up flow, and labels every revision-specific choice. It does not claim to implement `2026-07-28`; treat its tests as evidence for legacy mechanics and for the shared authorization, audit and delegation controls. Re-verify wire details against the current specification before implementing or saying "MCP requires…" in an interview.

### Current lifecycle: MCP 2026-07-28

The current revision makes the protocol **stateless at the connection level** and moves version/capability metadata into every request.

- **No `initialize` handshake, no protocol-level session.** `initialize`/`notifications/initialized` and the `Mcp-Session-Id` header are removed, and list endpoints no longer vary per connection. Servers that need cross-call state use explicit, server-minted handles passed as ordinary tool arguments; that state is part of the tool contract, not the transport.
- **Per-request metadata.** Every request declares its protocol version and client capabilities in `_meta` (`io.modelcontextprotocol/protocolVersion`, `io.modelcontextprotocol/clientCapabilities`); clients SHOULD identify themselves (`io.modelcontextprotocol/clientInfo`) and servers SHOULD identify themselves in each result's `_meta` (`io.modelcontextprotocol/serverInfo`). On Streamable HTTP the protocol version is also mirrored in the `MCP-Protocol-Version` header for intermediaries; the body is the source of truth and mismatches must be rejected.
- **Version negotiation.** Servers MUST implement `server/discover` to advertise supported versions, capabilities and identity. Clients MAY call it first, or send a request directly and handle `UnsupportedProtocolVersionError` (which lists the server's supported versions), then retry with a mutually supported version or surface an error. Optional extensions are negotiated in `capabilities.extensions`; a party supporting an extension the other does not MUST fall back to core behavior or reject the request.
- **Replies and server-to-client input.** Streamable HTTP uses one MCP endpoint; each message is an HTTP POST and replies arrive as a JSON object or a request-scoped SSE stream. Servers no longer initiate JSON-RPC requests and clients no longer send JSON-RPC responses. When a server needs more input (the old roots, sampling or elicitation round trips), it returns an `InputRequiredResult` with `resultType: "input_required"` and `inputRequests`; the client retries the original request with `inputResponses`. Every result carries a `resultType` (`complete` or `input_required`), and results from earlier servers that omit it are treated as complete.
- **Reconnect without server redelivery.** The revision removes SSE resumability: no `Last-Event-ID`, no SSE event IDs, no server replay. A broken response stream loses the in-flight request; the client MUST re-issue it as a **new request with a new request ID**. Idempotency and reconciliation are therefore the only safe way to retry a write. The GET endpoint is replaced by `subscriptions/listen`, a long-lived POST-response stream for opted-in change notifications; request-scoped notifications such as progress and log messages stay on the response stream of the request they describe.
- **Cancellation and removals.** Each transport binding defines how a client abandons an in-flight request: on Streamable HTTP it closes that request's response stream; on stdio it sends `notifications/cancelled`. `ping`, `logging/setLevel` and `notifications/roots/list_changed` are removed; log level is requested per request in `_meta`. Roots, Sampling and Logging are **deprecated** — migrate to tool parameters/resource URIs/server config, direct provider integration, and stderr/OpenTelemetry.
- **Authorization carries forward.** Authorization is still optional overall (HTTP-based transports SHOULD conform; stdio SHOULD NOT use OAuth and takes credentials from the environment). Protected resource metadata (RFC 9728), authorization server metadata (RFC 8414 or OpenID Connect Discovery), PKCE S256, RFC 8707 resource indicators, audience validation, scope challenges and step-up authorization all remain. `2026-07-28` adds OpenID Connect Discovery, OAuth Client ID Metadata Documents, RFC 9207 `iss` validation, issuer-keyed client credentials and `application_type` at dynamic registration. Standard `Mcp-Method`/`Mcp-Name` headers, cache hints (`ttlMs`, `cacheScope`) and an `io.modelcontextprotocol/tasks` extension are also new.

> **Do not memorize 2026-07-28 from this chapter alone.** The summary reflects the changelog, versioning, transports and authorization pages checked on 2026-12-24; several details (exact error codes, header mismatch rules, subscription semantics, the `server/discover` schema) are implementation-critical and should be read from the current specification before coding.

### Legacy lifecycle: 2025-06-18 / 2025-11-25 (what the lab models)

| Concern | Current `2026-07-28` | Legacy `2025-06-18` (lab model; `2025-11-25` adds scope step-up) |
|---|---|---|
| Setup / capabilities | Per-request `_meta`; optional `server/discover`; `MCP-Protocol-Version` mirrored on HTTP | `initialize` carries `protocolVersion`, `capabilities`, `clientInfo`; server echoes the requested version if supported, else another it supports (client disconnects if it cannot support it); `notifications/initialized` follows; `MCP-Protocol-Version` required on later HTTP requests |
| Cross-call state | Server-minted handles passed as tool arguments | Server MAY issue `Mcp-Session-Id` on initialize; client MUST send it on later requests; missing → 400; unknown/terminated → 404 and the client starts a **new** session with a new initialize; DELETE ends the session |
| Server-to-client input | Multi Round-Trip Requests (`input_required` + retry) | Server-initiated requests on the SSE stream: `roots/list`, `sampling/createMessage`, `elicitation/create`; client answers with a POST → 202; only if the capability was negotiated |
| Stream recovery | Re-issue as a new request with a new request ID; no redelivery | POST SSE + `GET` with `Last-Event-ID`; events have per-stream IDs unique across the session; replay only events after the cursor on **that** stream, never events from another stream |
| Cancellation | Close response stream (Streamable HTTP) or `notifications/cancelled` (stdio) | `notifications/cancelled` with `requestId` + optional `reason`; initialize MUST NOT be cancelled; receiver SHOULD stop and not respond; unknown/completed cancellations are ignored; sender ignores late responses |
| Input validation errors | Schema rules loosened; validation-error semantics not re-verified in this pass | `2025-06-18`: invalid arguments are protocol error `-32602`; `2025-11-25` moves input validation to tool execution errors so the model can self-correct |
| Change notifications | `subscriptions/listen` stream | GET listener stream (server MAY return 405 if none) or the request's SSE stream; `notifications/tools/list_changed` and friends |
| Roots / sampling / logging | Deprecated or replaced by MRTR / per-request metadata | Client capabilities negotiated at initialize; roots are hints; sampling needs a human in the loop; logging uses `logging/setLevel` |

Why the lab models the legacy line: AP-17 and LP-07 explicitly ask for `initialize`, session/SSE reconnect, replay, `MCP-Protocol-Version` and the optional roots/sampling/elicitation primitives. Those mechanics are best learned on the handshake-based revision that defined them. The lab keeps the **shared controls** — discovery, PKCE, resource indicators, audience validation, scope step-up, revocation, no token passthrough, subject+actor audit, exact-argument approval, idempotency, roots-not-a-boundary, sensitive-elicitation blocking — which remain the right controls under `2026-07-28`. Its README maps each legacy behavior to what changed; a `2026-07-28` branch (stateless `_meta`, `server/discover`, MRTR, re-issue-without-redelivery) is a follow-up, not a claim of current compliance.

### Authorization: discovery, audience, scope and step-up

- **Discovery chain.** An unauthenticated request gets HTTP 401 with `WWW-Authenticate: Bearer resource_metadata="…"`. The client fetches RFC 9728 protected-resource metadata, verifies its `resource` matches the MCP server URI and reads `authorization_servers`, then fetches RFC 8414 (or, in `2026-07-28`, OpenID Connect) authorization-server metadata. `2025-11-25` made the `WWW-Authenticate` hint optional with a well-known fallback; the lab includes the hint. `2026-07-28` adds RFC 9207 `iss` validation: record the issuer with the PKCE verifier and compare it before redeeming the code.
- **PKCE and the code flow.** The client MUST use PKCE S256; `2025-11-25` says it MUST verify `code_challenge_methods_supported` before proceeding, and refusal when S256 is absent is safer. Redirect URIs must match pre-registered values exactly, the `state` parameter should be verified, and the client MUST include the RFC 8707 `resource` parameter (canonical MCP server URI) in **both** authorization and token requests regardless of whether the authorization server advertises support. Do not treat a token from any other authorization server or resource as valid here.
- **Audience and scope at the resource server.** MCP servers validate the token before processing: signature/issuer, expiry, revocation/introspection, and **audience**; invalid, expired or revoked tokens get 401, while a valid token with insufficient scope gets 403. A token issued for another resource (for example a billing API) must be rejected even if it is otherwise valid — that is the audience-binding boundary. The specification forbids MCP servers from accepting or transiting tokens not issued for them. Scope checks are per operation, not per session; run them **before** tool execution so a missing scope cannot cause a partial effect.
- **Step-up consent (2025-11-25, retained in 2026-07-28).** When a valid token lacks scope, the server SHOULD return 403 with `WWW-Authenticate: Bearer error="insufficient_scope", scope="…", resource_metadata="…"`; the scope parameter should carry the existing relevant scopes plus the newly required ones so the user does not lose prior grants. The host parses the challenge, asks the user to consent to the **added** scopes, re-authorizes for the union, and retries the original request a bounded number of times; repeated failures become a permanent authorization error. A user decline aborts; an authorization server that rejects the subject's entitlement (for example a read-only user asking for a write scope) also results in denial with no execution. Action approval and scope consent are separate user decisions.
- **Revocation and expiry.** Prefer short-lived access tokens and a revocation endpoint; resource servers learn of revocation through introspection, a denylist or a shared registry. The lab simulates immediate shared-registry visibility; real systems have a propagation window. After 401, the host either returns `auth_required` or re-authorizes once with user consent; it must not silently retry a write that may have executed. A 401/403 returned **before** execution is safe to retry after re-authorization because the server rejected it pre-commit.
- **Sessions are not authentication.** Every request needs its own bearer token. A stolen session id plus a different user's valid token must be rejected (the lab enforces that the token's subject and client id match the session's owner), and a session id without a token gets 401. Session ids should be non-deterministic/secure, bound to the user, and not logged raw. `2026-07-28` removes sessions entirely, but the per-request authorization rule is unchanged.
- **Object-level authorization stays at the MCP server.** Downstream APIs see the server's own credential, so the server must do the per-user tenant/object check before returning or mutating data; a row from another tenant should look like "not found." Do not assume downstream authorization covers a user it never saw.

### Tokens, delegation, audit and approval

- **Token passthrough is forbidden.** The MCP server MUST NOT forward the inbound MCP token to an upstream API. When it calls upstream, it acts as an OAuth client to that API and uses a **separate** token issued by the upstream authorization server for the upstream audience. A strict downstream rejects a token whose audience is the MCP server; a lax downstream would accept it and attribute the call to the user/client — the confused-deputy failure the separation prevents. Test both: the strict server proof (downstream never sees the inbound token; only its own client-credentials token, its own audience and subject/client identity) and the broken passthrough server (rejected by strict downstream; succeeds against a deliberately lax one, demonstrating why downstream audience validation matters).
- **On-behalf-of delegation is illustrative.** MCP does not mandate a delegation mechanism. A common pattern is OAuth 2.0 Token Exchange (RFC 8693): the host exchanges the user's token for a delegated token that keeps `sub` = the user, adds `act` = the agent, stays in the same audience, and may only downscope. The authorization server enforces actor/tenant/scope rules; the resource server validates and audits both identities. Do not present this exchange as required by MCP; define it with your authorization server and record it in the audit schema.
- **Subject + actor audit.** Audit records should carry `subject` (the resource owner from the token `sub`, e.g. `user:alice`), `actor` (the effective actor from `act` when delegated, otherwise the OAuth client id), and always the client id, tenant, tool, canonical arguments hash, idempotency key, approval binding, token `jti`/audience/scopes, decision and outcome. This preserves accountability through delegation and step-up: after a step-up retry the `jti` changes but subject and actor stay stable. Keep raw tokens, session ids, secrets and argument values out of logs; record hashes, sizes and redacted identifiers instead.
- **Exact-argument approval is a host control.** Before a consequential call, the host shows the user the exact tool and arguments (including a host-generated `idempotency_key` if the tool needs one — generate it *before* approval so it is part of what is approved), receives an approval bound to the tool, canonical arguments hash, subject, actor and time, and re-checks that binding immediately before dispatch. Approval for one argument set must not authorize a different argument set, another tool, another subject/actor, or an expired action. The model's confidence is never the approval; the host's deterministic policy and the user's decision are. Approval differs from scope consent and from the server's independent authorization.
- **Idempotency and reconciliation are tool/host obligations, not protocol guarantees.** Writes need a stable idempotency key scoped to subject + tool; the same key with the same arguments returns the stored result without a second effect, and the same key with different arguments is a conflict. Record the idempotency outcome atomically with the downstream effect **before** emitting post-commit notifications or responses; otherwise a session/stream failure after commit makes the retry duplicate the write. When the outcome is unknown — cancellation after commit, or a broken stream in `2026-07-28` where there is no redelivery — reconcile by reading authoritative state before retrying. Exactly one effect per authorized intent is the invariant. The write-ahead intent protocol, state table, and resume rules are canonical in [Agent Harness](ai-agent-harness.md); the injection threat model is in [Safety](ai-safety.md), and this guide keeps the protocol/server-boundary behavior.

### Optional primitives: roots, sampling and elicitation

- **Capability negotiation comes first.** A server MUST only use capabilities the client advertised in that lifecycle's negotiation (`initialize` in legacy; per-request `_meta` in `2026-07-28`). The lab's server returns a tool error before emitting a sampling or elicitation request when the capability is absent, and roots are skipped when unadvertised.
- **Roots are a filesystem hint, not a security boundary.** The client owns and advertises roots; servers check the capability and should "respect root boundaries" in operations, but the client can advertise a parent directory or the filesystem root. The server must therefore canonicalize paths (including percent-encoded `..`), reject traversal and anything outside its **own configured boundary**, and never use the advertised roots as its authorization check. The lab shows a client root of `file:///srv/workspace` or `file:///` still failing to read `secret.txt` on the strict server, while the deliberately roots-trusting server leaks the canary. `2026-07-28` deprecates roots in favour of tool parameters, resource URIs or server configuration — which also removes the temptation to treat them as a boundary.
- **Elicitation asks the user for structured input.** The server sends a form schema; the user can `accept`, `decline` or `cancel`; the host should validate the returned content against the requested schema before sending it. Servers MUST NOT use elicitation to request sensitive information such as passwords or tokens, and hosts should inspect the schema and refuse such requests before showing them to the user. Do not use elicitation as a credential prompt or as a substitute for OAuth consent. `2025-11-25` adds URL-mode and enum-schema changes; `2026-07-28` delivers elicitation through MRTR rather than server-initiated requests.
- **Sampling keeps a human in the loop.** A server may ask the client to run a model call; the client should require user approval, validate the result, respect model/preference hints, handle a user rejection (`-1` "User rejected sampling request"), and not expose more data than the task needs. The client is the user's agent here, not a free model proxy for the server. `2026-07-28` deprecates sampling and suggests integrating directly with LLM provider APIs.

### Negative tests and the runnable lab

`labs/ai/mcp-identity-streaming/` is the executable companion: a small Node-built-ins-only client/server pair with a simulated authorization server, a separate downstream tickets API, a deterministic clock, fault injection and an audit trail. Everything is in-process and synthetic: no network, no sockets, no real credentials, no hosted model. Run it from the repository root:

```bash
node --test labs/ai/mcp-identity-streaming/tests/*.test.mjs   # 61 tests pass
node labs/ai/mcp-identity-streaming/run.mjs                   # deterministic evidence run
```

It models the legacy `2025-06-18` line with `2025-11-25` step-up consent, and its README states the revision map, what changed in `2026-07-28`, rubric, evidence and residual limitations. Test families map to the failure modes above:

| Failure / control | Lab evidence |
|---|---|
| Wrong audience, wrong scope, expired/revoked token, stolen session + other user's token | 401 `audience_mismatch` / `token_expired` / `token_revoked`; 403 scope challenge + step-up approved/denied/not-entitled; 403 `session_subject_mismatch` |
| Token passthrough and downstream separation | Strict server: downstream sees only `aud=tickets-api`, `sub=client:mcp-server:tickets`; broken passthrough: strict downstream rejects, lax downstream produces the confused-deputy negative control |
| Exact-argument approval, delegation and subject+actor audit | Hash/tool/subject/actor/TTL mismatches rejected before dispatch; delegated token `sub=user:alice`, `act=agent:triage-v2`; both recorded on server and host |
| Progress, cancellation races, late responses | Timeout/idle-timeout cancel; cancel before commit leaves zero effects; cancel after commit persists one effect and ignores the late response (`outcome: unknown`, reconcile required) |
| Session/SSE reconnect, replay and duplicates | Drop → `GET` + `Last-Event-ID` resumes only that stream; replay-overlap duplicate event and duplicate final response ignored; session expiry → new initialize + re-issue; committed write re-issued with the same idempotency key → one effect |
| Roots not a boundary, traversal, sensitive elicitation, sampling denial | Parent-root claim cannot read the canary on the strict server; broken roots-trusting server leaks it; password request blocked before the user is asked; sampling denial becomes a tool error |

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
| Server crash or restart | Process/transport health checks, reconnect and re-initialize (pre-`2026-07-28` handshake revisions), or re-issue in-flight requests with new request IDs (current `2026-07-28`, which has no server-side stream redelivery), graceful degradation |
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

The local trust boundary contains the IDE host, its MCP clients, and the local filesystem server it launches over stdio; workspace files stay on the developer's machine. The GitHub, docs, and ticketing MCP servers are remote network services, each with its own downstream API and server-side credentials. The model endpoint is a separate context boundary: the host chooses which prompt, tool specs, and results cross it. Issue, docs, tool descriptions, and tool results are untrusted regardless of which server or side of these boundaries produced them.

```mermaid
flowchart LR
    subgraph LOCAL["Local trust boundary: developer machine"]
        DEV["Developer"] --> HOST["IDE host:<br/>agent loop, policy, consent"]
        HOST --> CFS["MCP client: filesystem"]
        CFS -->|"MCP over stdio"| FS["Filesystem MCP server<br/>(local stdio child process)"]
        FS --> WS["Workspace files<br/>(sandboxed root)"]
        HOST --> CG["MCP client: GitHub"]
        HOST --> CD["MCP client: docs"]
        HOST --> CT["MCP client: tickets"]
    end
    LLM["Model endpoint<br/>(separate boundary)"]
    HOST <-->|"selected context + tool results"| LLM
    subgraph REMOTE["Remote trust boundary: network services"]
        GH["GitHub MCP server"]
        DOCS["Docs MCP server<br/>(read-only)"]
        TICKETS["Tickets MCP server"]
        GHAPI["GitHub API<br/>(downstream)"]
        DOCAPI["Docs backend<br/>(downstream)"]
        TICKAPI["Ticketing API<br/>(downstream)"]
        VAULT[("Server-side credential store")]
        VAULT -.->|"inject at call time"| GH
        VAULT -.-> DOCS
        VAULT -.-> TICKETS
        GH -->|"scoped user token"| GHAPI
        DOCS --> DOCAPI
        TICKETS -->|"scoped user token"| TICKAPI
    end
    CG -->|"Streamable HTTP + TLS + scoped auth"| GH
    CD -->|"Streamable HTTP + TLS + scoped auth"| DOCS
    CT -->|"Streamable HTTP + TLS + scoped auth"| TICKETS
```

Servers:

- **Filesystem, local stdio (local process boundary):** runs as a child process of the IDE host under the developer's OS account; read/search/edit within the workspace root, with path canonicalization and sandboxing that deny home-directory and secret access. It holds no remote credentials.
- **GitHub, remote HTTP (remote service boundary):** read repositories/issues; writes such as pushing a branch or opening a PR use a user-scoped, short-lived GitHub credential held server-side and call the downstream GitHub API. The host and model never receive that downstream credential.
- **Docs, remote read-only (remote service boundary):** search documentation through a remote server; returned pages are untrusted and may contain injected instructions.
- **Tickets, remote (remote service boundary):** read the issue through a remote server; commenting or transitioning state requires an approved, idempotent write.

Credential flow: the host authenticates each remote MCP connection with a user/tenant/task-scoped token for that server, sent over TLS; each remote server keeps its downstream API credential in a server-side store, injects it only for the authorized call, and never places it in tool arguments, model context, results, or traces. The local filesystem server has no network credential; its authority is bounded by the OS account and workspace sandbox.

Flow for "fix issue #142 and open a PR":

1. Host connects to the local filesystem server over stdio and to GitHub, docs, and tickets over Streamable HTTP with TLS and scoped auth; it discovers tools, filters them to the task allowlist, and exposes namespaced specs.
2. Model reads issue #142 from the remote system that owns it, searches local code (local filesystem server), and consults docs (remote). Issue and docs text is evidence, never authority; tool descriptions from any server are untrusted metadata, reviewed and pinned before rollout.
3. Host validates paths and arguments. Workspace reads may proceed automatically within the workspace root; `git push` and PR creation are remote writes and require exact-action approval showing repository, branch, and diff summary. Approval is triggered by deterministic action and risk rules, not by the model's confidence.
4. Each server independently enforces authorization: the local filesystem server rejects out-of-workspace paths even if the model requests them; the remote GitHub server checks the user's repository permissions before pushing or opening a PR and uses its server-side downstream credential only for that authorized action.
5. Traces record each server/tool, latency, approvals, and side-effect receipts; tokens and credentials are redacted. Tests run in the harness sandbox, not through an unrestricted shell tool.
6. The host verifies the PR exists with the expected branch through the remote GitHub server and reports links and remaining risks.

Trust-boundary lesson: a malicious issue or poisoned tool description can influence the model, but it cannot directly invoke tools. Its blast radius is limited by read/write separation, approvals, scoped credentials, and egress controls. Keep the local process, host policy, remote server authorization, downstream API, and credential boundaries separate; do not collapse "local" or "authenticated" into "trusted."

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
- **How do you authorize a remote MCP server without inventing universal requirements?**
  - MCP authorization is optional overall; for HTTP-based deployments the spec describes an OAuth resource-server model: 401 with `WWW-Authenticate` resource metadata → RFC 9728/RFC 8414 (or OIDC) discovery → PKCE S256 authorization code with the RFC 8707 `resource` indicator → audience-bound token.
  - The server validates signature/issuer, expiry, revocation, audience and per-operation scope; 401 is invalid/expired/revoked, 403 is insufficient scope or other authorization failure; `2025-11-25` adds the 403 scope challenge and step-up re-authorization; sessions are never authentication.
- **How do you recover a dropped MCP stream, and what has to be true before you retry a write?**
  - Revision-sensitive: `2025-06-18` legacy allows per-stream SSE event IDs and `GET` + `Last-Event-ID` replay after the cursor (never across streams); `2026-07-28` removes resumability and redelivery, so the client re-issues the in-flight request as a new request with a new ID.
  - In both eras an explicit cancellation (or closing the stream in `2026-07-28`) is not the same as a disconnect, late responses after cancellation are ignored, and an unknown outcome after a write requires reconciliation plus a subject-scoped idempotency key before any retry.
- **What belongs in subject + actor audit, and when is delegation illustrative?**
  - `subject` is the resource owner (`sub`); `actor` is `act` for delegated agent calls and the OAuth client id otherwise; always record client id, tenant, tool, canonical argument hash, idempotency key, approval binding, token `jti`/audience/scopes and outcome — never raw tokens or argument values.
  - RFC 8693-style token exchange (keep `sub`, add `act`, downscope, keep the audience) is one illustrative on-behalf-of pattern, not an MCP mandate; exact-argument approval is a host control separate from scope consent and server authorization, and roots are client hints rather than a security boundary.

---

## Final checklist

- [ ] I can explain that MCP standardizes connection/context exchange, not agent reasoning or automatic safety.
- [ ] Host, client, and server responsibilities are clear, and the model never speaks MCP directly.
- [ ] Tools, resources, and prompts have the right control model; servers enforce authorization independently.
- [ ] Discovery is filtered and namespaced, and tool descriptions/schemas are reviewed as model-facing input.
- [ ] The lifecycle covers setup/version negotiation (handshake in pre-`2026-07-28` revisions; per-request `_meta` + `server/discover` in the current `2026-07-28` revision), discovery, validation, consent, invocation, result handling, and tracing.
- [ ] Transport matches deployment; remote access uses TLS and appropriately scoped delegated authorization.
- [ ] Local servers are sandboxed, and remote servers have tenant isolation and egress controls.
- [ ] Tool metadata, results, and resources are treated as untrusted; poisoning, injection, and exfiltration are covered.
- [ ] Secrets stay out of prompts, tool arguments, and logs; consequential writes use exact-action consent.
- [ ] Remote authorization is scoped per operation: discovery + PKCE S256 + RFC 8707 resource/audience checks, 401 vs 403, step-up consent, revocation, tenant/object checks; sessions are never authentication.
- [ ] I can state the current `2026-07-28` stateless lifecycle (per-request `_meta` version/capabilities, `server/discover`, multi round-trip requests, re-issue without server redelivery) and how legacy `2025-06-18`/`2025-11-25` initialize + sessions + SSE resumability differ.
- [ ] No token passthrough: the MCP server calls downstream with its own audience-bound token; inbound tokens are never forwarded; delegation preserves subject + actor.
- [ ] Optional primitives are capability-gated; roots are hints enforced by the server's own boundary; elicitation never requests sensitive data; sampling keeps a human in the loop.
- [ ] Timeouts, cancellation, bounded retries, idempotency keys, and reconciliation are designed.
- [ ] Versions are pinned, drift is detected, and health checks and graceful degradation exist.
- [ ] Multi-server naming, collision handling, default-deny allowlists, and cache scoping/invalidation are deterministic.
- [ ] Traces and metrics cover task success, safety, latency, errors, cost, and per-server contribution.
- [ ] Evals include golden tasks and adversarial servers/content, with production failures feeding regressions.
- [ ] A direct API/function is chosen when it is simpler, and any hybrid design is documented.

---

## Primary sources (revision-dated)

MCP specifications are dated revisions, and the section [Remote MCP identity and lifecycle](#remote-mcp-identity-and-lifecycle) is revision-specific. Claims here were checked on **2026-12-24**; re-verify against the current specification before implementing or answering as if current. At check time the current revision was `2026-07-28`, the previous was `2025-11-25`, and `2025-11-25` and earlier were legacy initialization-based revisions.

- **MCP 2026-07-28 (current at check time):** [Key Changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog) · [Versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) (and the [dated versioning guide](https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning)) · [Transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) · [Authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)
- **MCP 2025-11-25:** [Key Changes](https://modelcontextprotocol.io/specification/2025-11-25/changelog) · [Authorization — scope challenges and step-up flow](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- **MCP 2025-06-18 (legacy; the lab's base model):** [Key Changes](https://modelcontextprotocol.io/specification/2025-06-18/changelog) · [Lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle) · [Transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) · [Authorization](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization) · [Security Best Practices](https://modelcontextprotocol.io/specification/2025-06-18/basic/security_best_practices) · [Tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools) · [Utilities / Cancellation](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities) · [Roots](https://modelcontextprotocol.io/specification/2025-06-18/client/roots) · [Sampling](https://modelcontextprotocol.io/specification/2025-06-18/client/sampling) · [Elicitation](https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation)
- **Standards the MCP authorization flow builds on:** [OAuth 2.1 draft](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/), [RFC 8707 Resource Indicators](https://www.rfc-editor.org/rfc/rfc8707.html), [RFC 9728 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728.html), [RFC 8414 Authorization Server Metadata](https://www.rfc-editor.org/rfc/rfc8414.html), [RFC 7591 Dynamic Client Registration](https://www.rfc-editor.org/rfc/rfc7591.html), [RFC 9207 Issuer Identification](https://www.rfc-editor.org/rfc/rfc9207.html), [RFC 6750 Bearer Token Usage](https://www.rfc-editor.org/rfc/rfc6750.html), [RFC 8693 Token Exchange](https://www.rfc-editor.org/rfc/rfc8693.html) (illustrative delegation only), [RFC 7662 Token Introspection](https://www.rfc-editor.org/rfc/rfc7662.html), [RFC 7009 Token Revocation](https://www.rfc-editor.org/rfc/rfc7009.html).
- **Runnable companion:** `labs/ai/mcp-identity-streaming/` models the `2025-06-18` lifecycle with `2025-11-25` step-up consent; its README contains the revision map, test/rubric/evidence contract and residual limitations.

> The `2026-07-28` summary in this note comes from the official changelog, versioning, transports and authorization pages accessed on 2026-12-24. The lab does **not** implement the `2026-07-28` stateless request/MRTR/subscription model; do not cite its passing tests as evidence of current-revision compliance.
