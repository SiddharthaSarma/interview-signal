# System Design Security — Interview Guide

## Table of Contents
1. [Security in System Design](#security-in-system-design)
2. [Authentication vs Authorization](#authentication-vs-authorization)
3. [Session-Based Auth vs JWT](#session-based-auth-vs-jwt)
4. [OAuth 2.0 & OpenID Connect](#oauth-20--openid-connect)
5. [API Security](#api-security)
6. [Transport Security (TLS)](#transport-security-tls)
7. [Data Encryption at Rest](#data-encryption-at-rest)
8. [OWASP Top 10 (System Design View)](#owasp-top-10-system-design-view)
9. [DDoS & Abuse Protection](#ddos--abuse-protection)
10. [Secrets Management](#secrets-management)
11. [Zero Trust Architecture](#zero-trust-architecture)
12. [Security Checklist for Any Design](#security-checklist-for-any-design)
13. [Interview Questions](#interview-questions)
14. [Quick Reference Card](#quick-reference-card)

---

## Security in System Design

Security is a **non-functional requirement** woven through every layer — it's not a separate box in the diagram. Interviewers probe: *"How do you protect this system?"*, *"Where do you authenticate?"*, *"What if someone DDoSes you?"*

```mermaid
flowchart LR
    C["Client"] --> T["TLS"] --> E["Edge<br/>(WAF, DDoS shield, rate limit)"]
    E --> G["API Gateway<br/>(auth, tokens, throttling)"]
    G --> A["App<br/>(input validation, authorization, secrets)"]
    A --> D["Data<br/>(encryption at rest, least privilege, audit logs)"]
```

### Core security principles
| Principle | Meaning | Example |
|-----------|---------|---------|
| **Least privilege** | Grant the minimum access needed | Service accounts can only touch their own tables |
| **Defense in depth** | Multiple independent layers | WAF + rate limit + auth + input validation |
| **Fail closed** | On error, deny (not allow) | Auth service down → reject requests, don't open the gate |
| **Never trust input** | Validate everything at the boundary | Server-side validation, never trust the client |
| **Secrets aren't code** | Keys never in repos/configs | Vault, env injection, KMS |
| **Audit everything** | Log who did what, when | Immutable audit log for sensitive ops |

---

## Authentication vs Authorization

| | Authentication (AuthN) | Authorization (AuthZ) |
|--|------------------------|-----------------------|
| **Question** | *Who are you?* | *What are you allowed to do?* |
| **Mechanism** | Passwords, OTP, SSO, biometrics, tokens | Roles, scopes, policies, ACLs |
| **Happens** | First (prove identity) | After (check permissions) |
| **Failure** | "Invalid credentials" | "403 Forbidden" |
| **Example** | Login with email+password → JWT issued | JWT contains `role: admin` → `/admin/*` allowed |
| **In code** | `authenticate(req)` | `authorize(req, 'admin')` |

**Interview gotcha:** a system that "has auth" but no authorization is broken — authentication alone does not mean a user can't read another user's data (that's the *IDOR* bug, below).

---

## Session-Based Auth vs JWT

| Aspect | Server-side session | JWT (stateless token) |
|--------|--------------------|-----------------------|
| **State** | Session ID → server store (Redis/DB) | All state in the signed token |
| **Scale** | Session store must scale with users | Stateless — any server verifies the signature |
| **Revocation** | Instant (delete session) | Hard — token valid until expiry (short TTL + blacklist) |
| **Logout** | Trivial | Client discards; server can't force it |
| **Payload** | Opaque ID | Claims (user id, role, expiry) visible to client |
| **Storage** | One row per active session | None (that's the point) |
| **Best for** | Traditional web apps, sensitive systems | APIs, mobile, microservices, SSO |

### JWT anatomy
```
header.payload.signature

header:  {"alg":"HS256","typ":"JWT"}
payload: {"sub":"user_123","role":"admin","exp":1730000000}
signature: HMAC(header.payload, secret)   → tamper-proof
```

### JWT security checklist
- **Never put secrets in the payload** — it's base64, not encrypted
- **Short expiry** (15 min access + refresh token flow)
- **Signature verification** — reject unsigned/forged tokens
- **Algorithm confusion** — pin the algorithm (`alg`), don't accept `none`
- **Key rotation** — sign with `kid`, rotate on breach
- **Refresh tokens** — stored server-side, revocable, rotate on use

---

## OAuth 2.0 & OpenID Connect

### OAuth 2.0 — delegated authorization
Lets a third-party app access a user's resources **without the password**.

```mermaid
sequenceDiagram
    participant U as User
    participant A as App (wants access to Google contacts)
    participant G as Google
    U->>A: "Log in with Google"
    A->>G: redirect to Google
    U->>G: authenticates + consents (scopes: contacts.read)
    G-->>A: redirect back with authorization code
    A->>G: exchange code for access token (+ refresh token)
    A->>G: calls Google APIs with access token
```

### The grant types (know the two that matter)
| Grant | Use |
|-------|-----|
| **Authorization Code + PKCE** | Web/mobile apps (the modern standard — PKCE stops code interception) |
| **Client Credentials** | Machine-to-machine (services calling services) |
| Implicit | Legacy (deprecated — token in URL = leak) |

### OpenID Connect (OIDC) = OAuth 2.0 + identity
Adds an **ID token** (JWT with identity claims) so the app knows *who* the user is, not just what access they have. This is what "Sign in with Google/GitHub/Apple" actually is.

### Roles
```mermaid
flowchart LR
    RO["Resource Owner (user)"] -- "grants access" --> C["Client (app)"]
    C -- "asks for access" --> AS["Authorization Server<br/>(issues tokens: Google, Auth0, your IdP)"]
    AS -- "validates tokens" --> RS["Resource Server<br/>(serves the protected API)"]
```

---

## API Security

### Authentication for APIs
- **JWT bearer tokens** in the `Authorization` header (standard)
- **API keys** for server-to-server (identify the client)
- **mTLS** for the most sensitive internal services

### Input validation (the #1 protection)
| Vector | Defense |
|--------|---------|
| SQL injection | Parameterized queries / ORM — **never** string-concatenate SQL |
| XSS | Escape all output; CSP headers; sanitize rich content |
| Command injection | Never shell out with user input; allowlists |
| Path traversal | Validate/normalize paths; no user-controlled filesystem paths |
| SSRF | Block private ranges; allowlist egress; validate URLs |
| Mass assignment | Explicit allowlists of writable fields |

### The OWASP cheat for interviews
> *"I validate every input at the boundary, use parameterized queries everywhere, escape output, and never trust anything from the client — including headers, cookies, and file names."*

### Rate limiting & abuse
- Per-user, per-IP, per-endpoint limits (see [Rate Limiter](hld-design-problems.md))
- Captcha / proof-of-work for registration and high-risk actions
- Anomaly detection: sudden per-user request spikes, new-device logins

---

## Transport Security (TLS)

### What TLS gives
| Property | Meaning |
|----------|---------|
| **Confidentiality** | Data encrypted in transit (no sniffing) |
| **Integrity** | Data can't be tampered with mid-flight |
| **Authentication** | Client verifies the server's certificate |

### Where to terminate TLS
| Option | Trade-off |
|--------|-----------|
| At the **edge/CDN/LB** (recommended) | One place for cert management; internal traffic can use mTLS/private networks |
| At each app server | More cert management; simpler internal trust story |

### Internal traffic
- Within a VPC/private network: network-level isolation is often enough
- Zero-trust / regulated: **mTLS everywhere** (service mesh does this)

### Protocol hygiene
- TLS 1.2+ only (disable 1.0/1.1, SSL)
- HSTS header (`Strict-Transport-Security`) — browsers refuse plain HTTP
- Certificate rotation + monitoring (auto-renew via ACM/Let's Encrypt)

---

## Data Encryption at Rest

### Layers
| Layer | What | How |
|-------|------|-----|
| **Disk/storage** | Whole volumes encrypted | EBS/S3/DB encryption with KMS keys |
| **Database** | Tables/columns encrypted | TDE, or column-level for PII (SSN, cards) |
| **Application** | Field-level before storage | Encrypt PII in the app, decrypt on read (KMS envelope) |
| **Backups** | Backups encrypted too | Same KMS policies, separate keys per environment |
| **Key management** | Keys managed separately | KMS/HSM/Vault — never keys next to data |

### Envelope encryption (the standard pattern)
```mermaid
flowchart LR
    D["Data"] --> K1["AES key (DEK)"] --> CT["ciphertext"]
    DEK["DEK"] --> K2["encrypted by KMS master key (KEK)"] --> S["stored with data"]
    Dec["Decrypt: KMS unwraps DEK"] --> D2["decrypt data"]
```
- Data keys can rotate without re-encrypting everything
- The master key lives in KMS/HSM — hardware-protected

### PII & compliance
- **Pseudonymize** at the app layer (replace PII with opaque IDs)
- **Data retention** — delete after legal period; don't hoard
- **Audit access** to sensitive data (who read a customer's record?)

---

## OWASP Top 10 (System Design View)

The vulnerabilities interviewers actually ask about:

| # | Vulnerability | What it is | System-design defense |
|---|---------------|------------|-----------------------|
| 1 | **Broken access control** | Users access others' data | Authorization on EVERY request; IDOR checks; server-side, not client-side |
| 2 | **Cryptographic failures** | Weak/absent encryption | TLS everywhere, encryption at rest, strong algorithms (AES-256, Argon2) |
| 3 | **Injection** | SQL/XSS/command | Parameterized queries, output encoding, CSP, input validation |
| 4 | **Insecure design** | Missing threat modeling | Threat model at design time, security review gates |
| 5 | **Security misconfiguration** | Default creds, exposed admin | Secure defaults, config scanning, least privilege |
| 6 | **Vulnerable components** | Outdated libraries | Dependency scanning (SCA), patching cadence, SBOM |
| 7 | **AuthN failures** | Weak login, credential stuffing | MFA, rate limiting login, breach-password checks |
| 8 | **Integrity failures** | Tampered data/deserialization | Signatures, allowlist deserialization, immutable logs |
| 9 | **Logging/monitoring failures** | Attacks invisible | Audit logs, alerts on anomalies, centralized SIEM |
| 10 | **SSRF** | Server fetches attacker URLs | Allowlist egress, block internal ranges, validate URLs |

### IDOR — the bug that fails every system design
**Insecure Direct Object Reference:** endpoint `GET /orders/123` trusts the ID — any user can read any order by changing the number.

```mermaid
flowchart LR
    B1["❌ GET /api/orders/12345 → returns order, no ownership check"]
    B2["✅ GET /api/orders/12345 → check: order.user_id == current_user.id → else 403"]
```
**Design answer:** authorization on every object access; never assume the client is the owner.

---

## DDoS & Abuse Protection

### Attack types
| Attack | What it does | Defense |
|--------|--------------|---------|
| **Volumetric** (L3/4) | Flood bandwidth (UDP reflection) | CDN/Anycast absorbs; scrubbing centers |
| **HTTP floods** (L7) | Cheap requests overwhelm app | WAF + rate limiting + challenge (CAPTCHA) |
| **Slowloris** | Slow connections hold threads | LBs/HTTP servers with request timeouts |
| **Application abuse** | Account creation spam, scraping | Rate limits, device fingerprinting, CAPTCHA |

### Defense in depth
```mermaid
flowchart TD
    L1["Layer 1: CDN/Anycast<br/>absorbs volumetric attacks at the edge"] --> L2["Layer 2: WAF<br/>filters malicious payloads (SQLi, XSS)"]
    L2 --> L3["Layer 3: Rate limiting<br/>per-user/IP/endpoint limits"]
    L3 --> L4["Layer 4: Auth + validation<br/>only authenticated, valid requests proceed"]
    L4 --> L5["Layer 5: Autoscaling<br/>survive traffic beyond normal"]
    L5 --> L6["Layer 6: Alerting<br/>detect and respond, not just absorb"]
```

### The interview line
> *"I front everything with a CDN for volumetric absorption, run a WAF for payload filtering, rate-limit aggressively at the gateway, and validate+authorize every request before it reaches business logic. Autoscaling absorbs the rest — but I monitor the signals so we respond, not just absorb."*

---

## Secrets Management

### What counts as a secret
DB passwords, API keys, JWT signing keys, TLS private keys, encryption keys, service accounts.

### Rules
| Rule | Why |
|------|-----|
| Never in source control | `git history` is forever — a leaked key is a breach |
| Never in config files committed to repos | Same reason |
| Central secret store | Vault, AWS Secrets Manager, GCP Secret Manager |
| Inject at runtime | Environment variables, mounted files, secret agents |
| Rotate regularly | Short-lived creds; auto-rotation for cloud IAM |
| Least privilege per secret | A service gets only its own secrets |
| Audit access | Who fetched which secret, when |

**Interview line:** *"Secrets live in a managed store (Vault/Secrets Manager), are injected at runtime, rotated automatically, and each service only ever holds the credentials it needs. If a key leaks, rotation makes it worthless — that's why short lifetimes beat long ones."*

---

## Zero Trust Architecture

### The shift
Traditional (castle-and-moat): trust inside the network, defend the perimeter.
Zero trust: **never trust, always verify** — no implicit trust based on network location.

### The principles
| Principle | Practice |
|-----------|----------|
| Verify explicitly | Every request authenticated + authorized, regardless of origin |
| Least privilege | Minimal access per user/service/device |
| Assume breach | Segment networks, monitor everything, limit blast radius |
| Continuous verification | Re-check tokens, device posture, anomalies — not just at login |

### In practice
- **mTLS everywhere** (service mesh — Envoy/Linkerd/SPIFFE identities)
- **Micro-segmentation** — firewalls between workloads, not just at the edge
- **Identity-based policy** — service identity, not IP
- **JIT access** — admin access granted just-in-time with expiry + audit
- **Zero-trust proxies** — Google BeyondCorp model: access by identity, not VPN

---

## Security Checklist for Any Design

Run through this in every system design:

**Transport & Edge**
- [ ] TLS 1.2+ everywhere; HSTS; terminate at LB/CDN
- [ ] WAF in front; DDoS protection via CDN
- [ ] Rate limiting at the gateway

**Auth**
- [ ] AuthN (who) then AuthZ (what) on every endpoint
- [ ] MFA for privileged actions
- [ ] Tokens: short-lived JWTs + refresh flow, or server sessions
- [ ] Never trust client-supplied identity — derive from token

**Application**
- [ ] Input validation + parameterized queries
- [ ] Output encoding / CSP for XSS
- [ ] Authorization on every object access (IDOR check)
- [ ] Error messages leak nothing (no stack traces to clients)

**Data**
- [ ] Encryption at rest (KMS envelope) + in transit
- [ ] PII: pseudonymize, retention policy, audit access
- [ ] Backups encrypted; tested restores

**Operations**
- [ ] Secrets in a store, rotated, injected at runtime
- [ ] Centralized logging + alerts (audit trail)
- [ ] Dependency scanning; patching cadence
- [ ] Incident response runbook; blast-radius limits

---

## Interview Questions

### Q1. How do you secure an API?
TLS, API gateway with auth (JWT/API keys), rate limiting, input validation, parameterized queries, output encoding, and authorization checks on every resource (not just at the gateway). Then monitoring and audit logging. The gateway handles authN and throttling; the services enforce authZ and validation — defense in depth.

### Q2. Sessions vs JWT — which and why?
For APIs and microservices, JWT (stateless, any server verifies, scales with the fleet) with short TTLs + refresh tokens. For traditional web apps or where instant revocation matters (admin panels, banking), server-side sessions in Redis — revocable instantly, but the store must scale. Hybrid: JWT for scale, blacklist/refresh rotation to close the revocation gap.

### Q3. How does OAuth 2.0 work?
The resource owner (user) authorizes a client app to access resources on their behalf without sharing the password. Authorization code + PKCE flow: redirect to the auth server → user consents (scopes) → code → token exchange → the app calls APIs with the access token. OIDC adds an ID token so the app also knows the user's identity.

### Q4. How do you prevent SQL injection in a distributed system?
Parameterized queries/ORMs — always. That's the single non-negotiable. Plus defense in depth: WAF rules, input validation at the boundary, least-privileged DB accounts (the app user can't DROP TABLE), and query-time protections. There's no scenario where string concatenation is acceptable.

### Q5. How do you protect user data at rest?
Envelope encryption: AES data keys per volume/table, wrapped by a KMS master key, rotated independently. PII additionally pseudonymized at the app layer, backups encrypted, access audited, retention enforced. Keys live in KMS/HSM, never with the data.

### Q6. What's your approach to DDoS protection?
Layered: CDN/Anycast absorbs volumetric floods; WAF filters malicious requests; rate limiting + CAPTCHA stop HTTP floods and abuse; autoscaling absorbs legitimate-but-huge traffic; monitoring + alerting triggers response (blocking, throttling, or failover) rather than passive absorption.

### Q7. What is IDOR and how do you prevent it?
Accessing another user's resource by guessing IDs (GET /orders/123). Prevention: authorization on every object-level access — the handler checks the resource owner against the authenticated user, and returns 403 otherwise. Never rely on client-side checks or obscurity; test with two accounts.

### Q8. What does zero trust mean for a system design?
No implicit trust by network location: every request is authenticated and authorized (mTLS, identity-based policies), workloads are micro-segmented, access is least-privilege and often just-in-time, and everything is logged and monitored. It replaces the perimeter model — relevant when you have many internal services and high-value data.

---

## Quick Reference Card

```
SECURITY CHEAT SHEET
────────────────────────────────────────────────────────────
AUTHN (who) vs AUTHZ (what) — both, on every request
TOKENS:  JWT = stateless, short TTL + refresh
         sessions = revocable, needs store
OAUTH:   Auth Code + PKCE (user apps) · Client Credentials (M2M)
API:     gateway auth · rate limit · validate input
         parameterized SQL · escape output · IDOR checks
TRANSPORT: TLS 1.2+ everywhere · HSTS · mTLS internally
AT REST: envelope encryption (KMS) · PII pseudonymized · audit
DDOS:    CDN → WAF → rate limit → autoscale → alert
SECRETS: store + rotate + inject at runtime · never in repos
ZERO TRUST: verify everything · least privilege · micro-segment
OWASP:   access control · injection · misconfig · IDOR
────────────────────────────────────────────────────────────
```
