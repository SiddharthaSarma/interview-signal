# MCP Identity & Streaming-Resilience Lab

Executable companion to **Model Context Protocol (MCP) — Interview Deep Dive**
(`content/ai-mcp.md`, "Remote MCP identity and lifecycle" section). Implements cases
**AP-17** (remote MCP identity and lifecycle) and **LP-07** (MCP identity and
streaming-resilience lab) from `docs/ai-reference-content-review.md`.

- **Lab ID:** `mcp-identity-streaming` (`labs/ai/mcp-identity-streaming/`)
- **Runtime:** Node.js **v22.22.1** (tested here), ESM `.mjs`, built-ins only (`node:test`, `node:assert/strict`, `node:crypto`, `node:fs`, `node:url` test helpers)
- **Dependencies:** none — no `npm install`, no network, no sockets, no real credentials, no hosted model
- **Protocol model:** **MCP 2025-06-18** handshake-based revision (Streamable HTTP, OAuth 2.1-style resource-server model), with the **2025-11-25** incremental-scope-consent / step-up behavior called out where it is used. See [Protocol revision and what was verified](#protocol-revision-and-what-was-verified).
- **Data:** everything in `fixtures/` is **simulated** (`"simulated": true`). Domains use `.example`, tokens are signed with a fixture HMAC key, and the "user" is a deterministic decision fixture. Nothing here is a real credential or a production library.
- **Status:** deterministic teaching reference. See [Residual limitations and assumptions](#residual-limitations-and-assumptions).

> ⚠️ **Revision warning (checked 2026-12-24).** While this lab models the 2025-06-18
> handshake-based protocol, the MCP site's current revision is **2026-07-28**, which
> removes the `initialize` handshake, `Mcp-Session-Id`, `Last-Event-ID` resumability
> and server-initiated requests, and deprecates roots/sampling/logging. Every
> protocol claim in this lab is revision-specific; re-verify against the current
> specification before using it to answer an interview question or design a system.

---

## Purpose

MCP's conceptual material (trust boundaries, least privilege, retries, approval) is
well covered in `content/ai-mcp.md`. The interview gap is **implementation
mechanics**: can you make initialization, structured output, progress/cancel,
SSE reconnection, authorization, revocation, step-up consent, delegation, audit and
token-passthrough protection actually hold together under failure?

This lab gives you a small client/server pair with a simulated authorization
server, a separate downstream API, a deterministic clock, fault injection, and an
audit trail. You can:

1. Trace one authenticated tool call from `initialize` through discovery, PKCE,
   audience-bound tokens, scoped authorization, exact-argument approval, progress,
   and structured output.
2. Break it on purpose: dropped SSE streams, duplicate events/responses, session
   expiry after commit, cancellation races, wrong-audience tokens, revoked tokens,
   a stolen session id, parent-root claims, and a password-eliciting server.
3. See why the straightforward "happy path" implementation fails, and what
   deterministic host/server checks close each gap.
4. Produce interview-ready evidence: a subject+actor audit trail with no raw token
   material, a no-token-passthrough proof, and a short diagnosis of each broken
   control.

The lab is **model-independent**: no LLM is in the policy loop. The only "model" is
a deterministic fake behind `sampling/createMessage`; every authorization,
approval, validation and dedupe decision is ordinary code.

---

## Target role and level

| Dimension | Fit |
|---|---|
| **Roles** | AI/LLM platform engineer, agent infrastructure/backend engineer, security-minded full-stack + AI engineer, applied AI engineer owning MCP integrations |
| **Level** | Mid-level to senior. The protocol plumbing is approachable mid-level; the authorization, audit, delegation and cancel-race reasoning is senior/staff signal |
| **Prerequisites** | Read `content/ai-mcp.md` (especially *Transports*, *Local vs remote servers*, *Security and trust boundaries*, *Reliability in production* and the *Remote MCP identity and lifecycle* section); comfort with JSON-RPC, HTTP headers, async/await and Node's built-in test runner; basic OAuth vocabulary (authorization code, PKCE, scope, audience, resource indicator) |
| **Not required** | An MCP SDK, an OAuth library, Docker, a GPU, or any hosted model |

If terms like "audience-bound token", "PKCE verifier", "idempotency key" or
"`notifications/cancelled`" are new, read the chapter first and return. The lab is a
place to *test and defend* those mechanisms, not to learn the vocabulary from zero.

---

## Time budget

| Activity | Guided estimate |
|---|---|
| Read the chapter section and this README's protocol map | 15–20 min |
| Run the test suite and demo; read the assertions | 10–15 min |
| Trace `update_ticket` end to end (approval → 403 → step-up → retry → downstream) in the code and audit log | 20–30 min |
| Trace one streaming failure (drop → GET → replay, or cancel-after-commit) | 15–20 min |
| Work through the broken controls and explain each failure | 15–25 min |
| Worksheet, change-one-control experiment, residual-limitations note | 20–30 min |
| **Total (self-study)** | **90–120 min** |

The suite itself runs in roughly **1–2 seconds**; `run.mjs` in under a second. A
timed interview drill should use the chapter's diagrams and the rubric's questions,
not this lab as a live deliverable.

---

## Prerequisites

- Node.js **v22.22.1** (the version validated here; Node 20+ likely works but is not what this lab was tested on)
- Repository checked out at `/root/projects/interview-signal`; run commands from the repository root unless stated otherwise
- No install step. No environment variables. No network calls. (The spec pages were fetched manually when authoring; the lab itself never fetches anything.)

---

## What the lab covers

| AP-17 / LP-07 requirement | Implementation | Tests |
|---|---|---|
| `initialize` + protocol version negotiation + capabilities | `src/server.mjs` (`handleInitialize`), `src/transport.mjs` (session creation), `src/client.mjs` (`initialize`) | `tests/lifecycle.test.mjs` (version echo, fallback negotiation, unsupported-version disconnect) |
| `tools/list`, `tools/call`, structured output, output validation | `fixtures/tool-catalog.json` (`outputSchema`), `src/server.mjs` (`_callTool`, `_ok`, `_toolError`), `src/host.mjs` (outputSchema check) | `tests/lifecycle.test.mjs` (structuredContent + text mirror, `isError` vs protocol error, `-32602`) |
| Progress + timeout/cancel + cancel races | `src/server.mjs` (`_toolBuildReport`, `_toolUpdateTicket`, `handleNotification`), `src/client.mjs` (`_handleServerMessage`, `_sendCancellation`) | `tests/streaming.test.mjs` (progress order, idle reset vs hard max, cancel before/after commit, late response ignored, late cancel ignored) |
| Session + SSE reconnect/replay + duplicate handling | `src/transport.mjs` (`McpEndpoint`, `AsyncQueue`, `SimulatedHttpLink`), `src/client.mjs` (`_consumeStream`, `_resume`) | `tests/streaming.test.mjs` (drop→GET→resume, replay overlap, same/new-id duplicate responses, duplicate events, session expiry→re-init→re-issue, idempotent replay) |
| Scoped remote authorization: OAuth metadata discovery, PKCE S256, RFC 8707 resource indicator, audience validation, scopes, step-up consent, revocation, tenant/object checks | `src/identity.mjs` (`SimulatedAuthorizationServer`, `McpOAuthClient`), `src/host.mjs` (step-up flow), `src/server.mjs` (`preflight`, `_ticketForCaller`) | `tests/auth.test.mjs` (PKCE/redirect/resource/scope validation, discovery refusal without S256, 401 on wrong audience, 401 on revoked/expired, 403 challenge + step-up approved/denied/not-entitled, tenant denial, raw scope challenge) |
| On-behalf-of delegation + subject+actor audit | `src/identity.mjs` (`_tokenExchangeGrant`, `delegate`), `src/audit.mjs`, audit fields in host/server/endpoint/downstream | `tests/auth.test.mjs` (direct vs delegated `subject`/`actor`/`clientId`, step-up under delegation preserves both, `oauth.token_exchange` entries) |
| Token-passthrough negative test and downstream credential separation | `src/server.mjs` (`_getDownstreamToken`, `downstreamCall`), `src/identity.mjs` (`SimulatedDownstreamApi` strict/lax) | `tests/auth.test.mjs` (strict: downstream sees only server client-credentials tokens), `tests/broken.test.mjs` (passthrough rejected by strict downstream; confused deputy when downstream is lax) |
| Exact-argument approval + idempotency | `src/host.mjs` (approval binding, TTL, host-generated `idempotency_key`), `src/server.mjs` (idempotency store, replay/conflict), `tests/helpers.mjs` (`mintUserToken`) | `tests/auth.test.mjs` (deny, mismatched hash/tool/actor, expiry, bound key), `tests/streaming.test.mjs` (replay/conflict, expiry after commit) |
| Sampling / elicitation / roots; roots are not a security boundary | `src/server.mjs` (`_toolSummarizeTicket`, `_toolTriageTicket`, `_toolWorkspaceSummary`), `src/host.mjs` (`_handleServerRequest`), `src/identity.mjs` (`resolveWorkspaceFile`) | `tests/primitives.test.mjs` (roots hint + server boundary, traversal, roots unavailable, capability gating, elicitation accept/decline/invalid, sampling approve/deny), `tests/broken.test.mjs` (roots-as-boundary leak, sensitive elicitation block) |
| Deliberately broken artifacts for diagnosis | `src/broken.mjs` (7 negative-control factories) | `tests/broken.test.mjs` |

---

## Protocol revision and what was verified

**Checked 2026-12-24** against the official specification at
`https://modelcontextprotocol.io/specification/...`:

- **Base revision for this lab: `2025-06-18`.** Verified from its *Key Changes*,
  *Lifecycle*, *Transports*, *Authorization*, *Security Best Practices*, *Tools*,
  *Utilities*, *Roots*, *Sampling* and *Elicitation* pages. This revision introduced
  structured tool output, classified MCP servers as OAuth resource servers with
  RFC 9728 protected-resource metadata, required RFC 8707 resource indicators from
  clients, added elicitation and resource links, removed JSON-RPC batching, and
  required `MCP-Protocol-Version` on post-initialize HTTP requests.
- **Borrowed 2025-11-25 behavior:** the lab's `403 insufficient_scope` challenge
  carrying `WWW-Authenticate: Bearer error="insufficient_scope", scope="…",
  resource_metadata="…"` and the client step-up re-authorization flow follow the
  **2025-11-25** revision (incremental scope consent / step-up authorization), which
  also adds URL-mode elicitation, OIDC discovery, Client ID Metadata Documents,
  experimental tasks, polling/resumption via GET, and the clarification that input
  validation errors are tool execution errors. The lab uses only the scope-challenge
  and step-up parts, labeled as 2025-11-25.
- **Current revision at check time: `2026-07-28`** (per the versioning page, which
  lists `2025-11-25` and earlier as handshake-based revisions). The 2026-07-28
  changelog removes HTTP sessions/`Mcp-Session-Id`, removes the
  `initialize`/`initialized` handshake (per-request version in `_meta` plus
  `server/discover`), removes SSE resumability and `Last-Event-ID`, replaces the GET
  endpoint with `subscriptions/listen`, replaces server-initiated
  roots/sampling/elicitation requests with Multi Round-Trip Requests
  (`inputRequired` / retries), makes `resultType` mandatory, and deprecates
  Roots, Sampling and Logging.
- **OAuth is not universally mandated.** The 2025-06-18 authorization page says
  authorization is OPTIONAL for MCP implementations; HTTP-based transports SHOULD
  conform to the authorization spec, STDIO transports SHOULD NOT use it (they
  retrieve credentials from the environment), and other transports follow their own
  security practices. This lab models a remote HTTP-style server, so it uses the
  OAuth resource-server model; it does not claim every MCP deployment must.

### Revision-specific behavior map

| Behavior modeled here | Revision | What changed later / why it matters |
|---|---|---|
| `initialize` + `notifications/initialized`; server echoes requested version if supported, else another it supports; client disconnects if it cannot support the reply | 2025-06-18 Lifecycle | 2026-07-28 removes the handshake; every request carries `io.modelcontextprotocol/protocolVersion` in `_meta`; mismatch returns `UnsupportedProtocolVersionError`; `server/discover` advertises versions |
| `MCP-Protocol-Version` header required on post-initialize HTTP requests; invalid/unsupported → 400 | 2025-06-18 Transports | 2026-07-28 moves version into `_meta` (header also carried on Streamable HTTP) |
| `Mcp-Session-Id` issued on `InitializeResult`; required on later requests; missing → 400; terminated/unknown → 404; client re-initializes on 404; DELETE ends the session | 2025-06-18 Transports (§Session Management) | 2026-07-28 removes protocol-level sessions; cross-call state uses explicit server-minted handles as tool arguments. 2025-06-18 security best practices still say sessions MUST NOT be authentication and session IDs must be non-deterministic/secure and user-bound — our lab keeps those invariants |
| POST responses as JSON or SSE; POST notifications/responses → 202; per-stream SSE event IDs; GET + `Last-Event-ID` replays events after the cursor; no replay across streams; GET without cursor is 405 here | 2025-06-18 Transports (§Streamable HTTP, §Resumability, §Session Management) | 2026-07-28 removes SSE resumability and redelivery; a broken stream loses the in-flight request and the client must re-issue with a **new** request id. Our re-issue after session expiry/404 remains a session-management behavior, not the removed Last-Event-ID resumability |
| Server-initiated requests on the SSE response stream: `roots/list`, `sampling/createMessage`, `elicitation/create`; client answers via POST → 202 | 2025-06-18 Roots / Sampling / Elicitation | 2025-11-25 adds URL-mode elicitation and tool calling in sampling; 2026-07-28 replaces server-initiated requests with Multi Round-Trip Requests and deprecates roots/sampling/logging |
| PKCE S256 required for the authorization-code flow; discovery refuses to proceed unless AS metadata advertises `S256` | 2025-06-18 Authorization (PKCE MUST for clients); the explicit "verify `code_challenge_methods_supported` before proceeding" rule is 2025-11-25 | Re-verify the current authorization page for the latest PKCE/discovery requirements |
| RFC 8707 `resource` in authorization + token requests; tokens audience-bound to the MCP server URI; resource servers validate audience; invalid/expired/revoked tokens → 401; wrong scope → 403 | 2025-06-18 Authorization | 2025-11-25 adds incremental scope consent/step-up; 2026-07-28 adds RFC 9207 `iss` validation and issuer-keyed client credentials. Note our lab's `403` + scope challenge body is 2025-11-25-style; 2025-06-18 only states 403 for invalid scopes/insufficient permissions |
| Token passthrough forbidden: MCP server never forwards the inbound token; downstream API gets a separate token issued for its own audience by the upstream AS | 2025-06-18 Authorization + Security Best Practices (explicitly forbids passthrough; MCP server acting as OAuth client to upstream uses a separate token) | Unchanged in substance; 2026-07-28 still requires audience validation and separation |
| Input validation errors → JSON-RPC protocol error `-32602`; tool execution failures → `isError: true` result | 2025-06-18 Tools (§Error Handling) | 2025-11-25 (SEP-1303) moves input-validation errors to tool execution errors to enable model self-correction; our lab follows 2025-06-18 and notes the difference |
| Invalid `Origin` → 403 | 2025-06-18 requires Origin validation; 2025-11-25 clarifies HTTP 403 | Keep validating Origin on every request; local servers SHOULD bind localhost |
| `initialize` MUST NOT be cancelled; cancellation is fire-and-forget; receivers stop and do not respond; senders ignore late responses; races handled gracefully | 2025-06-18 Utilities (§Cancellation) | Unchanged conceptually; re-verify current cancellation text |
| `elicitation/create` uses `action: "accept" | "decline" | "cancel"`; servers MUST NOT request sensitive information; clients keep user control | 2025-06-18 Elicitation | 2025-11-25 adds URL-mode/`EnumSchema` changes; 2026-07-28 moves to MRTR and removes `notifications/elicitation/complete` |
| `sampling/createMessage` requires a human in the loop; clients should return an error (`-1` user rejected); user approval and content validation | 2025-06-18 Sampling | 2025-11-25 adds tools in sampling; 2026-07-28 deprecates sampling |
| Roots are filesystem hints; clients validate root URIs; servers check capability and respect root boundaries, but roots are **not an authorization boundary** | 2025-06-18 Roots + our design position | 2026-07-28 deprecates roots in favor of tool parameters/resource URIs; safer to treat roots as hints now and as deprecated later |
| On-behalf-of delegation via RFC 8693-style token exchange (`sub` stays the user, `act` is the agent, scope can only downscope, audience unchanged) | **Illustrative**; MCP does not mandate a delegation mechanism | Do not present this as an MCP requirement; check your AS's supported token-exchange profile (RFC 8693) and your audit schema |
| Revocation via shared registry/introspection; token expiry check | **Simulated**; 2025-06-18 says invalid/expired tokens MUST get 401 and recommends short-lived tokens; actual revocation propagation is deployment-specific | Real systems use short TTLs, introspection (RFC 7662), or a denylist; document the propagation window |
| On-behalf-of/audit: `subject` = token `sub` (resource owner), `actor` = token `act` if delegated else OAuth client id, `clientId` always recorded | **Lab design** (audit schema not standardized by MCP) | Required for accountability and investigations; see Security Best Practices token-passthrough audit-trail risks |

**Not modeled from later revisions:** per-request `_meta` versioning,
`server/discover`, `subscriptions/listen`, MRTR `inputRequired`, `resultType`,
`ttlMs`/`cacheScope`, `Mcp-Method`/`Mcp-Name` headers, OAuth Client ID Metadata
Documents, OpenID Connect discovery, URL-mode elicitation, tasks extension, and the
2026-07-28 deprecation removals. The lab intentionally models the 2025-06-18 line
because it is the last widely documented handshake-based design and is still the
best way to reason about the mechanics; treat it as a **revision-pinned study
model**, not a current compliance reference.

### Primary sources used for verification

- MCP 2025-06-18: [Key Changes](https://modelcontextprotocol.io/specification/2025-06-18/changelog), [Lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle), [Transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports), [Authorization](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization), [Security Best Practices](https://modelcontextprotocol.io/specification/2025-06-18/basic/security_best_practices), [Tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools), [Utilities (Cancellation)](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities), [Roots](https://modelcontextprotocol.io/specification/2025-06-18/client/roots), [Sampling](https://modelcontextprotocol.io/specification/2025-06-18/client/sampling), [Elicitation](https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation)
- MCP 2025-11-25: [Key Changes](https://modelcontextprotocol.io/specification/2025-11-25/changelog), [Authorization — Scope Challenge Handling / Step-Up Authorization Flow](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- MCP 2026-07-28: [Key Changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog), [Versioning](https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning)
- Underlying standards referenced by the MCP authorization spec: [RFC 8707 Resource Indicators](https://www.rfc-editor.org/rfc/rfc8707.html), [RFC 9728 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728.html), [RFC 8414 Authorization Server Metadata](https://www.rfc-editor.org/rfc/rfc8414.html), [RFC 7591 Dynamic Client Registration](https://www.rfc-editor.org/rfc/rfc7591.html), [RFC 8693 Token Exchange](https://www.rfc-editor.org/rfc/rfc8693.html), [RFC 7662 Token Introspection](https://www.rfc-editor.org/rfc/rfc7662.html), [RFC 7009 Token Revocation](https://www.rfc-editor.org/rfc/rfc7009.html), OAuth 2.1 draft, RFC 6750 (Bearer error codes).

---

## Repository map

```text
labs/ai/mcp-identity-streaming/
├── README.md                 this file
├── run.mjs                   deterministic demo / evidence run
├── fixtures/                 synthetic, deterministic data ("simulated": true)
│   ├── identity.json         issuer, MCP/downstream/other resources, clients, users, scopes, PKCE/state fixtures
│   ├── tool-catalog.json     six tool descriptors with inputSchema/outputSchema/annotations
│   ├── tickets.json          tenant-owned ticket rows (acme/globex)
│   ├── workspace.json        allowedRoot, client roots hint, files incl. a labeled secret canary
│   ├── reports.json          build_report steps and simulated tick timings
│   ├── sampling.json         canned fake-model output
│   └── user-decisions.json   default simulated-user consent/approval/elicitation/sampling answers
├── src/
│   ├── util.mjs              clock, canonical JSON, PKCE helper, simulated tokens decode, schema subset validator, JSON-RPC helpers, errors
│   ├── audit.mjs             in-memory redacting audit trail (subject+actor metadata, no raw tokens)
│   ├── fixtures.mjs          loads the JSON fixtures once
│   ├── simulated-user.mjs    deterministic user decision fixture + call counters
│   ├── identity.mjs          simulated authorization server, downstream tickets API, OAuth client (discovery/PKCE/resource/token exchange)
│   ├── server.mjs            MCP server: initialize, tools, structured output, progress/cancel, server requests, idempotency, downstream calls
│   ├── transport.mjs         MCP endpoint (POST/GET/DELETE, sessions, SSE buffers, replay, Origin/headers/auth) + fault-injecting client link
│   ├── client.mjs            MCP client: initialize, tools, progress/timeout/cancel, GET resume, dedupe
│   ├── host.mjs              host policy: allowlist, validation, exact-argument approval, step-up, reauth, session re-issue, server-request policy, audit
│   ├── world.mjs             deterministic in-process assembly of all of the above
│   └── broken.mjs            seven negative-control factories (one control disabled each)
└── tests/
    ├── helpers.mjs           world setup, audit queries, raw token minting, no-secret assertion
    ├── lifecycle.test.mjs    initialize/versions/sessions/headers/structured output/protocol errors
    ├── auth.test.mjs         PKCE, discovery, audience, revocation, expiry, scope/step-up, approval, delegation, session hijack, passthrough
    ├── streaming.test.mjs    progress, timeouts/cancel, reconnect/replay, duplicate events/responses, session expiry, idempotency
    ├── primitives.test.mjs   roots, elicitation, sampling, capability negotiation
    └── broken.test.mjs       negative controls (each broken factory vs the strict control)
```

The host, client and server are deliberately separate objects: the **host** owns
policy and approval; the **client** owns protocol and stream recovery; the
**server** owns tool execution and independent authorization; the **endpoint**
owns transport/session/auth enforcement; the **authorization server** and
**downstream API** are separate simulated trust domains.

---

## Exact run commands and expected results

Run from the repository root with Node v22.22.1:

```bash
node --version
# v22.22.1
```

### Automated tests (61 tests)

```bash
node --test labs/ai/mcp-identity-streaming/tests/*.test.mjs
```

Or from inside the lab directory (Node's test runner discovers `*.test.mjs`):

```bash
cd labs/ai/mcp-identity-streaming
node --test
```

Single suites while studying one area:

```bash
node --test labs/ai/mcp-identity-streaming/tests/lifecycle.test.mjs
node --test labs/ai/mcp-identity-streaming/tests/auth.test.mjs
node --test labs/ai/mcp-identity-streaming/tests/streaming.test.mjs
node --test labs/ai/mcp-identity-streaming/tests/primitives.test.mjs
node --test labs/ai/mcp-identity-streaming/tests/broken.test.mjs
```

**Expected result:** all **61 tests pass**, no skipped/todo tests, in roughly
1–2 seconds. The summary ends with:

```text
# tests 61
# pass 61
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

(Exact `duration_ms` varies by machine; re-run if you edited anything.)

### Deterministic demo / evidence run

```bash
node labs/ai/mcp-identity-streaming/run.mjs
```

**Expected result:** exit code 0 and the following exact output (all values are
deterministic; the session id, argument hash and idempotency key are fixed fixture
derivations). The final line must be `OK — all demo expectations passed...`.

```text
MCP identity & streaming-resilience lab — SIMULATED data only (no network, no real credentials)
Protocol model: MCP 2025-06-18 (Streamable HTTP + OAuth 2.1 resource-server model);
  step-up scope challenges are 2025-11-25 behavior noted where used. Re-verify claims against the current spec.

[1] discovery + authorization
    unauthenticated initialize -> HTTP 401; WWW-Authenticate: Bearer resource_metadata="https://mcp.simulated.example/.well-known/oauth-protected-resource/mcp"
    PKCE S256 challenge length=43; authorization server=https://auth.simulated.example
    token jti=jti-1 sub=user:alice act=(none) aud=https://mcp.simulated.example/mcp scope="tickets:read workspace:read"

[2] initialize + tools/list
    protocolVersion=2025-06-18 session=sess-98c7739c4014ccafdd82 server=tickets-mcp-sim@1.0.0
    tools: get_ticket, build_report, update_ticket, summarize_ticket, triage_ticket, workspace_summary

[3] structured read
    get_ticket T-100 -> open / medium; structuredContent validated against outputSchema; text mirror present

[4] exact-argument approval + scope step-up
    approval bound to exact argsHash=8f1ef38005cac0f9f445e00067be4248c2dfa6cb7cf7d949db80986ed93a0143 idempotency_key=idem-34fa7a37a7af1683
    403 insufficient_scope required=[tickets:read, workspace:read, tickets:write] missing=[tickets:write]
    step-up consent added=[tickets:write] -> new token jti=jti-3; retry ok
    update_ticket -> priority=high version=2; downstream effects=1

[5] revocation
    revoke jti=jti-3 -> get_ticket => status=auth_required (401 token_rejected); no tool execution, no downstream call

[6] token passthrough (strict)
    downstream calls=3; downstream token subjects=[client:mcp-server:tickets]; audience=https://tickets-api.simulated.example
    inbound MCP token forwarded to downstream: no; audit entries containing raw token material: no

[7] progress, cancellation, reconnect/replay and duplicate handling
    timeout cancel: progress=[1, 2, 3] reason=max_duration_exceeded; no final response; no write
    drop after 2 events: GET Last-Event-ID=s1-0002 -> progress=[1, 2, 3]; responses=1; duplicate events ignored=0
    replay overlap: duplicate event s1-0002 ignored=1; progress=[1, 2, 3]
    duplicate final response (new id): ignored=1; processed responses=1
    cancel after commit: late response ignored=true; effect persisted=1; outcome=unknown (reconcile required)

[8] optional primitives: roots, elicitation, sampling
    roots/list -> root=file:///srv/workspace/project-a; server boundary enforced=true
    parent root file:///srv/workspace + secret.txt: strict server -> tool_error; broken roots-as-boundary server -> canary exposed (negative control)
    elicitation/create -> action=accept priority=high; sampling/createMessage -> model=simulated-fake-model-v1 (user approved)
    sensitive elicitation (password): blocked_sensitive fields=[password]; user was never asked

[9] subject + actor audit
    direct: subject=user:alice actor=client:interview-ide clientId=client:interview-ide
    delegated: token sub=user:alice act=agent:triage-v2 -> server audit subject=user:alice actor=agent:triage-v2 clientId=client:interview-ide

[10] token-passthrough + audience negative controls
    broken passthrough server + strict downstream: tool_error; downstream rejected reason=audience_mismatch presentedAudience=https://mcp.simulated.example/mcp; effects=0
    broken passthrough server + lax downstream: write ok -> downstream accepted audience=https://mcp.simulated.example/mcp subject=user:alice (confused-deputy negative control)
    token issued for https://billing.simulated.example: strict server -> HTTP 401 (audience_mismatch); broken no-audience server -> HTTP 200 (negative control)

OK — all demo expectations passed. See README.md for rubric, evidence and residual limitations.
```

If your output differs, check the Node version and that you are on the pinned
fixtures/clock; the demo asserts every printed condition and exits non-zero on a
mismatch.

### Optional repository hygiene checks

```bash
git diff --check -- labs/ai/mcp-identity-streaming content/ai-mcp.md
npm run validate
```

`git diff --check` should be clean for this lab's files. `npm run validate` may
report **expected** orphan-note/count errors for new wave-2 notes while the catalog
integration phase is pending; those are unrelated to this lab (labs are not scanned
by `validate`). Report/ignore those until the catalog-integration task lands; do not
edit catalog/curriculum/validators here.

---

## Walkthrough: the ten scenarios

1. **Discovery and authorization.** The first `initialize` has no bearer token and
   gets HTTP 401 with `WWW-Authenticate: Bearer resource_metadata="…"`. The host
   parses the challenge, fetches RFC 9728 protected-resource metadata and RFC 8414
   authorization-server metadata, refuses to continue if S256 is not advertised,
   runs an authorization-code + PKCE flow with the RFC 8707 `resource` indicator,
   and retries `initialize` with an audience-bound token. `endpoint.log[0]` is the
   401; `endpoint.log[1]` is the successful 200 initialize.
2. **Initialize and tools.** The server echoes the requested version when it
   supports it, or another version it supports. The client disconnects (`DELETE`)
   if it cannot support the server's choice. `notifications/initialized` is posted
   and gets 202. `tools/list` returns schemas and untrusted hints.
3. **Structured read.** `get_ticket` returns `structuredContent` plus a text
   mirror; the host validates the structured content against the tool's
   `outputSchema`. Without `_meta.progressToken` the server answers with one
   `application/json` object instead of SSE.
4. **Approval + scope step-up.** `update_ticket` requires exact-argument approval
   first. The initial token has read scopes only, so preflight returns 403 with a
   scope challenge before any tool code runs. The host asks the user to consent to
   the elevated scope, obtains a new token, and retries the same approved request.
   The ticket updates downstream exactly once (approval, step-up consent, and the
   server's `idempotency_key` are separate controls; audit records all three).
5. **Revocation.** `as.revoke(token)` marks the token's `jti` revoked; the next
   request gets 401 `token_revoked`. No tool executes and no downstream API is
   called. With `autoReauth: true`, the host asks for consent, gets a fresh token
   and retries once; default is to return `auth_required` to the user.
6. **Strict token passthrough protection.** The MCP server obtains its own
   client-credentials token for `https://tickets-api.simulated.example` and calls
   downstream with that token. Downstream only ever sees `aud` = its own resource
   and `sub` = `client:mcp-server:tickets`; the inbound MCP token is never
   forwarded, and no raw token material is written to the audit trail or request
   log. The broken passthrough factory demonstrates the alternative: strict
   downstream rejects with `audience_mismatch`; lax downstream accepts and creates
   a confused-deputy failure.
7. **Progress, cancellation, reconnect, duplicates.** `build_report` emits three
   progress notifications 40 simulated ticks apart. A hard `maxDurationMs` cancels
   at the third event; idle timeout is reset by progress. A simulated SSE drop
   after two events is resumed with `GET` + `Last-Event-ID` using the session,
   protocol-version and bearer headers; only events after the cursor are replayed,
   and duplicate events/responses are suppressed by event-id and JSON-RPC-id
   dedupe. Session expiry (404) causes re-initialize + re-issue; writes reuse the
   approved idempotency key so the downstream effect stays single. Cancelling at
   progress 1 aborts before commit; cancelling on progress 2 arrives after commit,
   so the server completes and the client ignores the late response; the host marks
   the outcome `unknown` and requires reconciliation via read.
8. **Optional primitives.** `workspace_summary` asks `roots/list` and uses roots
   only as a hint; the server's `allowedRoot` enforces the actual boundary.
   `triage_ticket` asks the user for a priority via `elicitation/create` and
   returns a draft (no write). `summarize_ticket` asks the client via
   `sampling/createMessage`; the host requires user approval, uses a deterministic
   fake model, and returns `[simulated model output]`. Capabilities are checked
   before any server request is emitted.
9. **Subject + actor audit.** Direct calls record `subject=user:alice`,
   `actor=client:interview-ide`, `clientId=client:interview-ide`. With
   `delegationActor: 'agent:triage-v2'`, the host exchanges the user's token for a
   downscoped, audience-bound delegated token with `sub=user:alice` and
   `act=agent:triage-v2`; server and host audit entries preserve both, plus the
   client id and the token `jti` history across step-up.
10. **Negative controls.** A token issued for the billing resource is rejected by
    the strict server (401 `audience_mismatch`) and accepted by the broken
    no-audience-check server (200). Parent-root claims, replay-from-start without
    dedupe, tool-name-only approval, and password-eliciting servers fail in the
    ways documented under [Negative controls](#negative-controls-brokenmjs).

---

## Negative controls (`broken.mjs`)

Each factory disables **one** control. Every broken control is confined to this
synthetic environment; do not run the token-passthrough or lax-downstream patterns
against real services.

| Factory | What is broken | What the tests demonstrate |
|---|---|---|
| `createTokenPassthroughWorld()` | MCP server forwards the inbound client token to downstream | Strict downstream rejects `audience_mismatch`; the leak is visible in `downstream.requests`; audit records `server.passthrough_token_reused` + `downstream.rejected`; zero effects. With `downstreamStrict: false`, the write succeeds and downstream attributes the call to the user/client with an MCP-audience token — a confused deputy. |
| `createNoAudienceCheckWorld()` | MCP endpoint skips audience validation (`skipAudience`), still verifying signature/expiry/revocation | A token issued for `https://billing.simulated.example` executes `get_ticket`; audit records `auth.audience_check_bypassed` with `presentedAudience` vs `expectedAudience`. The strict control returns 401 and never reaches the server. |
| `createRootsAsBoundaryWorld()` | Server treats client-advertised roots as its authorization boundary | With a `file:///srv/workspace` client root, the broken server returns `secret.txt` (canary). The strict server enforces its configured `allowedRoot` and returns a tool error, even though the client claimed a broader root. |
| `createReplayAllWorld()` | Resume replays from the start of the stream instead of after `Last-Event-ID` | With a deduping client, the extra events are ignored (`duplicateEventsIgnored=2`); progress stays `[1,2,3]`. |
| `createNoDedupeWorld()` | Host disables client event/response dedupe (`dedupeEvents:false`, `dedupeResponses:false`) | Combined with replay-from-start, progress becomes `[1,2,1,2,3]`; with a duplicate final response, `processedResponses=2` instead of 1. |
| `createToolNameOnlyApprovalWorld()` | Approval is bound to the tool name only (`approvalBinding: 'tool'`), ignoring the approved arguments | A callback that returns only `{approved:true, tool}` lets the write through; the same callback under exact-argument binding is rejected as `approval_args_mismatch` and nothing is written. |
| `createSensitiveElicitationWorld()` | Server tool asks for a password through `elicitation/create` | The host blocks on schema inspection (`blocked_sensitive`, field `password`) before asking the user; the server receives `decline`; `user.calls.elicitation === 0`; no password value is ever in the audit trail. |

Also covered by broken tests: the strict token-passthrough proof is the positive
control for the two passthrough factories, and strict `createConnectedWorld()` is
the control for the no-audience, roots, dedupe and approval tests.

---

## Learner exercises

1. **Trace a write.** Run `run.mjs`, then open `src/host.mjs` `callTool` and
   `src/server.mjs` `_toolUpdateTicket`. List, in order, every check that runs before
   the downstream `tickets.update`, and name the audit event(s) that prove each one
   happened.
2. **Change one control and predict.** Before running, predict the effect of each
   change; then make it and run the focused suite:
   - set `approvalBinding: 'tool'` on a host that uses the default user fixture —
     why does the default user still get rejected? (Because it returns a binding,
     and the host only checks the tool name — wait: which checks remain in `'tool'`
     mode? Trace it.) Then try with `createToolNameOnlyApprovalWorld`.
   - raise `maxDurationMs` to `130` for `build_report` — does it complete? What about
     `idleTimeoutMs: 35`?
   - remove `seenEventIds` from `client.mjs` and rerun the replay-overlap test —
     what fails?
   - comment out the `if (item === ...)` style dedupe in `_handleServerMessage` for
     responses and run the duplicate-response test.
3. **Cancel-race reconciliation.** For the cancel-after-commit test, explain why
   the host cannot know whether the write committed without a read-back. Write the
   exact sequence of audit events you would expect for a retry that skipped
   reconciliation (and why it would be wrong).
4. **Roots vs authorization boundary.** Explain to a reviewer why
   `file:///srv/workspace` as a client root must not let the server read
   `file:///srv/workspace/secret.txt`, and why the HTTP 200 from the broken server
   is a security failure even though the user "allowed" that root.
5. **Revision check.** Pick three claims from the revision map and re-verify them
   against the current MCP spec pages; note any that changed since 2025-06-18.

---

## Rubric (100 points)

| Area | Points | Interview-ready evidence |
|---|---|---|
| **Lifecycle & contract** — initialize/version negotiation, capabilities, session/header rules, structured output + validation, protocol error vs `isError` | 25 | Can explain what happens on an unsupported version (DELETE/disconnect), why `tools/call` invalid args differ by revision, and why a text mirror accompanies `structuredContent` |
| **Streaming resilience & cancellation** — progress, timeouts, cancel-before/after-commit, late responses, reconnect/replay, duplicate event/response handling, session expiry re-issue | 20 | Can trace event ids and `Last-Event-ID`, explain demand-driven ack/backpressure in the lab, and justify the reconciliation step after a cancel race |
| **Remote authorization** — discovery, PKCE S256, resource indicator, audience validation, scopes + step-up, revocation, expiry, session-not-auth, tenant/object auth | 25 | Can explain 401 vs 403 vs tool `isError`, what the scope challenge contains (2025-11-25), why a stolen session id + another user's token is rejected, and what the AS vs resource server each validate |
| **Tokens, delegation & audit** — no token passthrough, separate downstream credential, subject+actor (`sub`/`act`/`clientId`/`jti`), idempotency binding | 15 | Can prove from audit/downstream logs that downstream never saw the MCP token; can distinguish subject vs actor and explain why both are required; can explain idempotent replay vs conflict and why the idempotency outcome is recorded with the effect |
| **Optional primitives & caveats** — roots as hints, traversal/path canonicalization, elicitation accept/decline/cancel, sensitive-field block, sampling human-in-the-loop, capability gating | 10 | Can explain why roots are not a security boundary, why servers must not ask for passwords via elicitation, and what the host must check before running sampled generation |
| **Evidence, limitations & revision discipline** — test/demo outputs, worksheet, one change-and-observe result, dated spec claims, residual limits | 5 | Provides outputs, a filled worksheet, a diagnosed broken control, and states what the lab does **not** prove |

**Bands:** 90–100 = can defend the design and its revision-specific assumptions in
an interview; 75–89 = can trace the happy path and most failure modes but misses
one authorization/audit subtlety; 60–74 = can run the lab and explain concepts but
not the failure mechanics; below 60 = revisit the chapter sections and rerun the
tests before using this as evidence.

---

## Required evidence

Submit (in your notes or as a short write-up) all of the following:

1. **Test run output** showing all 61 tests passing (`node --test labs/ai/mcp-identity-streaming/tests/*.test.mjs`).
2. **Demo output** from `node labs/ai/mcp-identity-streaming/run.mjs` (exit 0, final `OK` line).
3. **Completed worksheet** (short answers, with file/line and audit-event references):
   - a) Trace `update_ticket`: approval → 403 scope challenge → step-up consent → retry → downstream write. Name the audit events and the `jti`s involved.
   - b) Explain 401 vs 403 vs tool `isError` with one example of each from the lab.
   - c) Show the subject+actor audit entry for a delegated call and for a direct call; explain what would be lost if only one identity were recorded.
   - d) Explain the difference between cancelling at progress 1 and progress 2; include the authoritative-state check you ran and why the host still reports `unknown`.
   - e) Explain the reconnect/replay path (GET + `Last-Event-ID`, per-stream ids, no cross-stream replay) and how duplicate events/responses are suppressed; note the 2026-07-28 change you would have to re-verify.
   - f) Explain the roots-as-boundary failure and why the strict server still succeeds for `README.md` and rejects `secret.txt`.
   - g) Diagnose two broken controls from `broken.test.mjs`: which control is missing, what the observable failure is, and which strict test/assertion covers it.
   - h) List three revision-sensitive claims from the revision map and where you verified them (URL + date checked).
4. **One change-and-observe experiment** (from the learner exercises or your own): what you changed, what you predicted, what the tests reported, and what that teaches about the control.
5. **Residual limitations / assumptions note** (3–5 bullets specific to your intended use, e.g., what you would still need to verify with a real AS, real transport, or your target deployment).

The lab supplies the facts; the worksheet is what you would actually say in an
interview. Do not claim production safety from the lab's assertions alone.

---

## Deterministic fixtures and simulated-data labels

- All fixtures carry `"simulated": true`; domains use `.example`; tokens are signed
  with `sim-hmac-signing-key-for-lab-only-not-a-real-secret`; the downstream client
  secret and PKCE verifier are explicit fixture strings, not credentials.
- The simulated clock starts at 0 and advances only when a tool step advances it
  (e.g., `build_report` steps 40 ticks; `update_ticket` 10+10+10). There are no
  timers and no real-time assertions.
- The simulated PKCE verifier, state, session-id derivation, token `jti` counters,
  idempotency keys and report step timings are fixed, so the demo output and hashes
  are reproducible.
- The fake model returns canned `[simulated model output]` text from
  `fixtures/sampling.json`; it is not a model quality signal.
- The simulated user decisions in `fixtures/user-decisions.json` default to
  consent/approval; tests override them to exercise denial.

If you run the demo, all identifiers are fixture-derived, not secrets. Do not copy
the fixture signing key/client secret pattern into a real system.

---

## Residual limitations and assumptions

1. **In-process transport model, not real HTTP/SSE.** POST/GET/DELETE are method
   calls; SSE is an async queue; there are no sockets, TLS, proxies, load balancers,
   timeouts at the TCP layer, or real event-stream encoding. The semantics modeled
   (status codes, headers, session lifecycle, SSE event ids/cursors, primary
   replay) are the 2025-06-18 rules, but real network behavior, retry/backoff, HTTP
   connection reuse and proxy buffering are out of scope.
2. **Demand-driven stream ordering.** The queue acknowledges an event when the
   client asks for the next event, which makes cancellation/approval races
   deterministic; real backpressure and buffering differ. Replay in the plain
   drop test is therefore mostly *live continuation after cursor ack*; the
   `replayOverlap` and `replayFromStart` tests exercise actual re-sent events. A
   client that vanishes without resuming or terminating will leave the simulated
   server awaiting delivery — harmless in-process, but not a model of server-side
   timeout cleanup.
3. **Simulated clock.** Time only advances at tool steps and does not model
   wall-clock deadlines for a server that sends no progress at all; idle timeout
   fires on the next event after the gap. Progress-driven timeout reset and the hard
   maximum are modeled; per-request real timers are not.
4. **Simulated auth server and token verification.** "Introspection" is a shared
   in-memory registry; HMAC-signed tokens are decoded/verified in-process. There is
   no JWKS/RS256, no DPoP/mTLS, no real redirect URI round-trip, no refresh-token
   rotation, no OAuth 2.1 DPoP/sender-constrained token support, no
   OpenID Connect discovery, no Client ID Metadata Documents, no dynamic client
   registration call, and no real consent UI. Revocation is immediate via the
   shared registry; real deployments need short TTLs plus introspection/denylist and
   a documented propagation window.
5. **PKCE/discovery strictness is revision-mixed.** PKCE S256 is a 2025-06-18 client
   requirement; refusing to proceed without `code_challenge_methods_supported: ["S256"]`
   follows the 2025-11-25 clarification. The scope challenge and step-up flow are
   2025-11-25 behavior. If you target only 2025-06-18, the step-up mechanics differ
   in detail; if you target 2026-07-28, the lifecycle/session/resumption/request
   model changes substantially.
6. **Delegation is illustrative.** The `sub`/`act` exchange is an RFC 8693-style
   token exchange designed for the audit exercise; MCP does not mandate a
   delegation mechanism. Real delegated access may use token exchange, an
   authorization server's own on-behalf-of grant, or service identity + policy;
   the audit fields and downscoping/audience rules to verify are yours to define
   with your AS.
7. **Simplified schema validation.** The validator supports the subset used by the
   fixtures (`type`, `properties`, `required`, `additionalProperties`, `enum`,
   `items`, `minLength`, `maxLength`, `minimum`, `maximum`). It is not a full JSON
   Schema 2020-12 validator (2025-11-25 establishes JSON Schema 2020-12 as the
   default dialect; 2026-07-28 loosens schemas and adds `$ref` requirements).
8. **Single active request per session in practice.** The server tracks active
   requests by id and can in principle handle concurrent ones, but the tests and
   demo exercise sequential calls; concurrent `tools/call` on one session, multiple
   simultaneous SSE streams, and one session across multiple tabs are not covered.
9. **Roots, sampling and elicitation are modeled as 2025-06-18 client features.**
   They are deprecated in 2026-07-28; the lab keeps them because AP-17/LP-07 ask for
   the caveats. Real local filesystem security still needs an OS/container sandbox;
   the simulated workspace is a map, not a filesystem.
10. **Tenant/object authorization lives at the MCP server**; the downstream API
    trusts the server's client-credentials token and does not enforce per-user
    tenancy. The server does the per-user check before returning data and before
    writing. A real deployment may also push user context/claims downstream (e.g.,
    a separate on-behalf-of token); that is outside this lab.
11. **Not production code.** No dependency pinning beyond Node built-ins, no
    lint/type-check for the lab sources, no fuzzing, no performance/load behavior,
    no real credential storage, no rate limiting or quotas. The lab is a
    deterministic teaching reference and evidence generator.

---

## Follow-ups / extension ideas

- Pin the same scenarios to the current revision if/when you target it: stateless
  per-request `_meta` version/capabilities, `server/discover`, `subscriptions/listen`,
  MRTR `inputRequired`, `resultType`, and 403-for-bad-Origin behavior. Treat it as a
  separate revision branch rather than mutating this 2025-06-18 model.
- Add jitter/backoff/retry-budget policy for safe reads and a circuit breaker for
  a hung server; add rate-limit/challenge handling if your AS emits them.
- Add DPoP/sender-constrained tokens, refresh-token rotation, and a real
  introspection/revocation propagation delay to study the window between revoke and
  rejection.
- Add a concurrent-session/multi-stream stress test and a slow-consumer test; add
  SSE heartbeat/keepalive and a real HTTP harness if the target environment uses
  Streamable HTTP.
- Add a downstream on-behalf-of token variant and compare subject+actor audit
  semantics when the downstream also enforces per-user authorization.

---

## Primary references (dated check)

Verified against the official MCP specification on **2026-12-24**:

- **MCP 2025-06-18** — [Key Changes](https://modelcontextprotocol.io/specification/2025-06-18/changelog) · [Lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle) · [Transports](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) · [Authorization](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization) · [Security Best Practices](https://modelcontextprotocol.io/specification/2025-06-18/basic/security_best_practices) · [Tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools) · [Utilities / Cancellation](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities) · [Roots](https://modelcontextprotocol.io/specification/2025-06-18/client/roots) · [Sampling](https://modelcontextprotocol.io/specification/2025-06-18/client/sampling) · [Elicitation](https://modelcontextprotocol.io/specification/2025-06-18/client/elicitation)
- **MCP 2025-11-25** — [Key Changes](https://modelcontextprotocol.io/specification/2025-11-25/changelog) · [Authorization: scope challenges and step-up flow](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- **MCP 2026-07-28 (current at check time)** — [Key Changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog) · [Versioning](https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning)
- Underlying RFCs referenced by the MCP authorization spec: [RFC 8707](https://www.rfc-editor.org/rfc/rfc8707.html) (Resource Indicators), [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728.html) (Protected Resource Metadata), [RFC 8414](https://www.rfc-editor.org/rfc/rfc8414.html) (Authorization Server Metadata), [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591.html) (Dynamic Client Registration), [RFC 8693](https://www.rfc-editor.org/rfc/rfc8693.html) (Token Exchange — illustrative delegation), [RFC 7662](https://www.rfc-editor.org/rfc/rfc7662.html) (Token Introspection — simulated), [RFC 7009](https://www.rfc-editor.org/rfc/rfc7009.html) (Token Revocation — simulated), [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html) (Bearer error codes), and the OAuth 2.1 draft (`draft-ietf-oauth-v2-1-13` as cited by the 2025-06-18 page).

Chapter cross-reference: `content/ai-mcp.md` → "Remote MCP identity and lifecycle".
