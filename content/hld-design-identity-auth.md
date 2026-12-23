# Real-World Design: Identity, Authentication & SSO

## 1. Problem Statement, Actors & Scope

Design an identity and authentication platform for a large multi-product consumer and enterprise SaaS company. Users sign in with passwords, passkeys/MFA and enterprise SSO; applications use OIDC/OAuth 2.0 to authenticate users and authorize API calls; security teams can revoke sessions, enforce MFA and audit access. The system is the front door to every product, so availability and correctness of authentication and authorization matter more than almost any other service.

This is not just a login form. It is a set of enabled systems:

- **Credential and session management** (hash, passkey, MFA, recovery, session/token issuance and revocation).
- **Standards-based authorization** (OIDC/OAuth 2.0 authorization code + PKCE, SAML/OIDC federation for enterprise tenants, scopes/claims).
- **Policy decisions** (roles, tenant/org boundaries and app-level permissions, with an audit trail).

### Actors and stakeholders

| Actor | Responsibility / concern |
|---|---|
| End user | Sign up/in, MFA, recover account, manage sessions and connected apps |
| Enterprise/tenant admin | Configure SSO, enforce MFA, manage roles/provisioning, view audit |
| Application/relying party | OIDC/OAuth clients, API services validating access tokens or introspecting scopes |
| Identity/federation providers | External IdPs (SAML/OIDC) and MFA/passkey authenticators |
| Security / trust & safety | Credential-stuffing defenses, suspicious-login review, session revocation, incident response |
| Platform SRE | Availability, key rotation, regional failover, latency, capacity |
| Compliance / audit | PII deletion/retention, access reviews, SOC 2/ISO/PCI-adjacent controls, regulator requests |

### Core use cases

1. A user signs up, signs in with password/passkey and completes MFA when required; gets an app session.
2. An enterprise user is redirected to their IdP (SAML/OIDC), returns through an assertion/callback and is provisioned/authenticated just-in-time.
3. An application obtains an authorization code (PKCE) and exchanges it for short-lived tokens; APIs validate access tokens and enforce scopes/tenant.
4. A user or security admin revokes sessions/devices or a compromised token; logout and global sign-out take effect within a bound.
5. Users/admins manage factors, recovery, roles/permissions and audit access; suspicious login attempts are rate-limited/blocked.

### In scope

- User identity/credential store, login/risk/MFA, session and refresh/access token lifecycle, recovery, OIDC/OAuth 2.0 authorization server, SAML/OIDC enterprise SSO, tenant isolation, roles/permissions, revocation, audit.
- Multi-region active-active authentication path, key management/rotation, rate limiting, brute-force/credential-stuffing defenses.

### Out of scope

- Building an external IdP/authenticator/hardware security key; federating to them is in scope.
- Full HR/SCIM directory synchronization product (SCIM hooks/JIT provisioning are included as extensions).
- Payments/financial fraud, device management/MDM, network access/VPN, physical security.
- Full authorization-policy authoring UX beyond the management API and simple RBAC/ABAC model; fine-grained product entitlement semantics live in product services.
- A complete credential-leak monitoring service (hooks/alerts are included).

### Assumptions and constraints

- **Assumption:** 200M registered accounts, 50M MAU, 5M DAU; 5M logins/day (~58/s average) with peak 10× (~600/s), plus 100k token validations/s across APIs and 1M MFA challenges/day. Session/token refresh rates are multiples of login volume.
- **Assumption:** 1,000+ relying-party clients/services; enterprise SSO for 50k organizations with 1–10 IdP connections each; multi-tenant isolation is mandatory.
- **Assumption:** access tokens are short-lived (e.g., 5–15 min) JWTs validated locally by services; refresh tokens/sessions are opaque, rotated, persisted and revocable; OIDC/OAuth 2.0 + PKCE and SAML 2.0 for enterprise federation.
- **Constraint:** identity data is high-value PII; no plaintext passwords/tokens in logs or backups; security controls and auditability are regulatory/product requirements.
- **Target:** multi-region active-active auth/session read/token validation, with strong consistency for credential/session mutations in a home region; fail-closed rather than grant access when policy/identity state is unverifiable. RTO/RPO targets in section 3.

## 2. Functional Requirements

| ID | Priority | Requirement | Acceptance condition |
|---|---|---|---|
| FR1 | P0 | Register accounts and authenticate with secure credentials and optional passkeys. | A valid credential yields one authenticated session; invalid/breached/disabled credentials are rejected without disclosing whether an account exists beyond product/security policy. |
| FR2 | P0 | Issue, refresh and revoke standard OAuth 2.0/OIDC tokens for registered clients. | Authorization code + PKCE works; access/refresh tokens have documented scope/lifetime; refresh rotation/reuse detection and revoke endpoints are idempotent. |
| FR3 | P0 | Support MFA and step-up authentication for sensitive operations. | Step-up challenge is required for enrolled users on sensitive actions; factor enrollment/removal/recovery is authenticated and audited; brute-force limits apply. |
| FR4 | P0 | Authenticate enterprise users via SAML/OIDC SSO, with just-in-time tenant-scoped provisioning. | Signed assertions are validated (issuer, audience, time, signature/replay); an org cannot authenticate into another tenant; SSO metadata/config changes are audited. |
| FR5 | P0 | Let users/admins view and revoke sessions and devices, with global logout. | Revoking a session invalidates its refresh token immediately and access tokens within the documented short TTL/deny-list bound; all sessions can be revoked by the user/security admin. |
| FR6 | P0 | Enforce role/permission and tenant authorization for API calls. | Scopes/roles/permissions are checked for every protected action; cross-tenant attempts return `403` and are logged. |
| FR7 | P1 | Provide account recovery and factor reset through safe, rate-limited channels. | Recovery is idempotent, does not leak account existence, requires appropriate evidence, and cannot be abused to bypass MFA/admin policy. |
| FR8 | P1 | Provide an admin/audit surface for clients, SSO configuration, roles, sessions and security events. | Admin actions require MFA/RBAC/four-eyes where configured; audit log is immutable and searchable with cursor pagination. |

## 3. Non-Functional Requirements

| NFR | Metric | Target | Rationale |
|---|---|---|---|
| Availability | Authentication/login path availability | 99.99% monthly; token validation 99.99% via local JWT validation and regional keys | Identity is a single point of failure for every product; token validation must not synchronously depend on one remote service. |
| Latency | Login response p95/p99 (excluding MFA/USER IdP interaction) | p95 < 300 ms, p99 < 600 ms; token exchange p95 < 100 ms; token validation local < 5 ms | Fast login avoids abandonment and resists retry storms; local validation scales. |
| Throughput | Login + token operations | 600 logins/s and 5k token exchanges/s peak; 100k token validations/s; horizontally scalable to 10× | Peak login bursts and all API traffic depend on identity. |
| Scalability | Accounts/tenants/clients | Support 10× users/requests with partitioned user/session stores and regional active-active auth | Growth should be capacity/partition work, not a redesign. |
| Durability | Credentials, roles, sessions, audit | No loss after acknowledged writes; synchronous multi-AZ durable store; immutable audit; backups | Losing credentials/sessions causes lockouts; losing audit is a compliance failure. |
| Consistency | Credential/role/session mutations | Strong per-user/per-session linearizable writes in home region; revocation propagation to regional validators/deny-list ≤5 s; token claims may lag role changes up to token TTL (bounded) | Must not allow privilege escalation after removal; bounded token staleness is explicit. |
| Security & privacy | Password/token/PII protection | Argon2id/bcrypt or memory-hard hashing; tokens hashed at rest; TLS 1.2+; keys in HSM/KMS; no secrets in logs; tenant isolation; MFA/rate limits | A breach exposes users across all products; injection/XSS/session fixation/open redirect must be prevented. |
| Compliance | Audit, retention and deletion | Audit records immutable/7 years or per policy; account deletion within 30 days except legal holds; PII minimized | GDPR/CCPA-style requests, SOC2/ISO control evidence and enterprise security reviews. |
| DR | Regional outage | RTO ≤15 min, RPO ≤1 min for credential/session state; auth failover tested; break-glass admin path | Region loss must not permanently lock all users out; idempotent/consistency caveats explicit. |
| Observability | Auth SLIs and security signals | 100% login requests carry trace/login id; success/failure/MFA/revocation/key-rotation metrics; alerts within 5 min | Auth failures are both reliability and security incidents. |
| Cost | Cost per login/MAU | SMS/email OTP and IdP/HSM costs controlled via passkeys/push/risk-based MFA and quotas; tiered audit storage | OTP abuse and token introspection can dominate cost. |

## 4. Capacity Estimation

All numbers are **Assumption** unless marked **Target** or **Derived**.

### Accounts and login traffic

- **Assumption:** 200M registered accounts, 50M MAU, 5M DAU; 5M logins/day.
- **Derived average login:** $5\text{M} / 86{,}400 \approx 58$ logins/s; **Target peak** 600/s (10×), with bursts from campaigns/incidents absorbed by queues/rate limits.
- **Derived token exchanges:** ~1.5× logins + refresh flows (a mobile app refreshes several times/day) ≈ 8M token operations/day ≈ 93/s average, **Target** 5k/s peak.
- **Derived token validations:** **Assumption** 100k/s across API gateways peak; with 5–15 min access tokens, refresh grant flows ~2–5% of validation volume (2–5k/s). Local JWT validation avoids a synchronous introspection call per request; opaque-token APIs use introspection/cache.
- **Assumption:** 1M MFA challenges/day (~12/s average, peaks 100/s); 1M password/MFA resets/month with strict per-user/IP rate limits.
- **Derived token/session store:** 50M MAU × ~3 active sessions/devices × 1 KB session/token metadata ≈ 150 GB logical (plus indexes/replication ~3× = 450 GB), sharded by user/session. Refresh token family history kept ~30–90 days (assumption) ~TB scale; audit logs dominate long-term storage.
- **Derived user/credential store:** 200M accounts × ~2 KB profile + credential metadata + indexes ≈ 400–600 GB; sharded relational store; replicas per region. Credential hashes and MFA secrets are encrypted/isolated.
- **Derived bandwidth:** login request/response ~2–5 KB; 600 logins/s × 5 KB ≈ 3 MB/s (24 Mbps); token introspection/revocation APIs add modest traffic. The bottleneck is database/key-service operations, not network bandwidth.

### Event/audit storage and growth

- **Assumption:** ~20M auth/security events/day (login success/failure, MFA, token issuance/revocation, admin actions, SSO assertions), average 1–2 KB; audit events retained 1 year hot / 7 years archive depending on policy.
- **Derived:** 20M × 1.5 KB ≈ 30 GB/day raw, ~11 TB/year before replication/archive; with indexes and 3× replication plan ~30–60 TB/year. Audit is append-only with tenant/time partitions; immutable storage/WORM archive for regulated tenants.
- **Assumption (growth):** accounts grow 15%/year, active login volume 20%/year, MFA/passkey adoption rises; 1-year ~230M accounts, 6M logins/day (peak ~720/s), 5-year ~400M accounts, 12M logins/day (peak ~1,400/s). Plan 10× headroom; auth store can shard by user/tenant, and local token validation scales with API traffic rather than auth DB.
- **Security capacity:** credential-stuffing spikes can multiply failed logins 10–100× without successful sessions. Rate limits, risk scoring, WAF and deny-lists must absorb attack traffic; success-path capacity must not be degraded by failed-login load. HSM/KMS signing throughput for token issuance is sharded/cached (keys public for verification; only signing requires HSM).

## 5. API Design

### Browser/login and session APIs

```http
POST /v1/auth/login
Content-Type: application/json
{ "email": "user@example.com", "password": "<redacted>", "client_id": "web_app", "device_id": "browser-uuid" }

200 OK
{ "login_challenge_id": "login_7f3c", "requires_mfa": true, "methods": ["webauthn","totp"] }

POST /v1/auth/mfa/verify
{ "login_challenge_id": "login_7f3c", "method": "webauthn", "assertion": "<...>" }

200 OK
{ "session_id": "sess_...", "user": { "id": "u_123", "display_name": "..." }, "expires_in": 900 }
```

Tokens for browser apps are delivered as `HttpOnly`, `Secure`, `SameSite=Lax/Strict` cookies (refresh/session) with CSRF defenses; native/CLI apps use the OAuth authorization code + PKCE flow and store tokens in OS secure storage, never plaintext logs. `POST /v1/auth/refresh` rotates refresh tokens and returns a new access token; reuse of an old refresh token revokes the family and raises an alert. `POST /v1/auth/logout` and `POST /v1/sessions/{session_id}/revoke` are idempotent; `GET /v1/sessions?cursor=...` lists devices/sessions for the current user.

### OAuth 2.0/OIDC authorization APIs

- `GET /oauth/authorize` with `response_type=code`, `client_id`, exact `redirect_uri` match, `scope`, `state`, `code_challenge` + `code_challenge_method=S256`, optional `nonce` (OIDC). Redirects only to pre-registered HTTPS URIs; invalid redirect returns an error page, never open-redirect. User consent is required for third-party scopes and can be revoked.
- `POST /oauth/token` supports authorization code + PKCE, refresh token rotation and client authentication (confidential clients use mTLS or client secrets stored hashed; public clients use PKCE without secrets). It returns short-lived signed JWT access tokens, opaque or JWT ID tokens with audience/nonce, and rotated refresh tokens.
- `POST /oauth/revoke` (RFC 7009 semantics) and `POST /oauth/introspect` (RFC 7662 for opaque tokens) are idempotent and rate-limited; `GET /.well-known/openid-configuration` and `GET /jwks` publish discovery/signing keys with cache headers.
- `GET /userinfo` returns claims for a valid access token; never returns secrets. `POST /oauth/register` for dynamic client registration is admin-gated/disabled unless explicitly required.
- Scopes/roles are least privilege; API services validate JWT signature/issuer/audience/expiry locally and enforce required scope/tenant (`tenant_id` claim must equal path/request tenant). Opaque token introspection caches positive/negative results only within token TTL/revocation bounds.

### Enterprise SSO, admin and errors

- `GET /sso/{tenant_id}/metadata` provides SAML SP metadata/OIDC config; `POST /sso/{tenant_id}/connections` (admin, MFA, audit) creates/configures IdP metadata/certificates and attribute mapping; `POST /sso/{tenant}/callback` validates assertion/code, maps identity to a tenant-scoped user, enforces domain/tenant policy and provisions JIT. SAML assertions are XML-signature verified (no XML external entities), audience/time/recipient/replay checked; OIDC tokens validated with issuer/audience/state/nonce/PKCE. Tenant domain verification prevents account takeover via unverified claims; users can belong to multiple orgs with separate sessions/authorization.
- Admin API: `GET/POST/PATCH /v1/admin/clients`, `/v1/admin/tenants/{id}/roles`, `/v1/admin/users/{id}/sessions`, `POST /v1/admin/users/{id}/revoke-all`, `GET /v1/admin/audit?cursor=...&limit=...`. All use RBAC/MFA, pagination via opaque cursor, idempotent writes with `If-Match`/idempotency keys, and immutable audit.
- Errors: `400` malformed/OAuth protocol error; `401` invalid credentials/token (avoid user-enumeration detail); `403` forbidden scope/tenant/role; `404` unknown client/session (subject to privacy); `409` concurrent client/config update; `429` rate-limit with `Retry-After`; `503` auth state unavailable (fail closed). OAuth errors use standard JSON error/error_description without leaking internal details.
- Rate limits: per-IP, per-account/email hash, per-device and per-client; exponential backoff/lockout for failures with anti-enumeration equalized timing; SMS/email OTP sends capped per account/IP/day; token endpoints protected against brute force. Idempotency: registration/login challenge completion/revocation/admin changes; GETs safe.

## 6. Data Model

### Seed entities and keys

| Entity | Main fields | Keys/indexes / partitioning |
|---|---|---|
| `user` | `user_id`, `email_hash`/normalized email, `status` (active/locked/disabled/deleted), `created_at`, `tenant_memberships`, `mfa_required`, `profile` | PK `user_id` (time/shard); unique normalized email hash; shard by `user_id`/tenant; PII encrypted; deleted state due to retention |
| `credential` | `credential_id`, `user_id`, `type` (password/passkey), `hash`/public key, `salt`, `created_at`, `last_used_at`, `status` | PK `credential_id`; index `(user_id, type)`; password hash never reversible; passkey public keys only |
| `mfa_factor` | `factor_id`, `user_id`, `type` (TOTP/WebAuthn), `secret_encrypted`/credential id, `label`, `status`, `created_at`, `last_used_at` | PK `factor_id`; index `user_id`; encrypted with KMS; recovery codes hashed, single-use |
| `session` | `session_id`, `user_id`, `client_id`, `device_id`, `status`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`, `refresh_token_family_id`, `ip_hash`, `risk_signals` | PK `session_id`; index `(user_id, status)`; hash-partition by session/user; token hashes stored, not raw tokens |
| `refresh_token` | `token_hash`, `session_id`, `family_id`, `issued_at`, `expires_at`, `rotated_at`, `reused_at`, `status` | PK `token_hash`; unique; short retention, revocation lookup; reuse triggers family revocation |
| `oauth_client` | `client_id`, `name`, `type` (public/confidential), `redirect_uris`, `allowed_scopes`, `client_secret_hash`, `tenant_id`, `status`, `version` | PK `client_id`; admin-managed, versioned; redirect URIs exact |
| `authz_consent` / `role_binding` | `user_id`, `client_id`/`scope`/`tenant_id`, `roles`/`permissions`, `granted_at`, `revoked_at`, `version` | Unique binding; partition by user/tenant; cached policy decisions with version |
| `idp_connection` | `tenant_id`, `connection_id`, `protocol` (SAML/OIDC), `issuer/entity_id`, `metadata`, `certificates`, `attribute_mapping`, `status`, `version` | PK `(tenant_id, connection_id)`; tenant-scoped, versioned, audit |
| `audit_event` | `event_id`, `ts`, `tenant_id`, `actor_id`, `action`, `target`, `result`, `ip_hash`, `user_agent`, `trace_id`, `metadata` | Append-only/time partition; immutable storage; index `(tenant_id, ts)` and `(actor_id, ts)`; 7-year archive where required |
| `signing_key` | `kid`, `algorithm`, `private_key_ref` (HSM/KMS), `public_key`, `not_before`, `not_after`, `status` | Controlled secret store/HSM; public JWKS distributed to caches; rotation state machine |
| `rate_limit_counter` | key/identity hash, window, count, risk state | Disposable cache/Redis; not authoritative for account lockout/security events (use DB/event store) |

### Relationships, sharding and lifecycle

- User → credentials/factors/sessions/role bindings one-to-many; session → refresh token family; tenant → IdP connections/role definitions; client → allowed scopes/redirect URIs. Tenant/user isolation is enforced in queries and token claims; a cross-tenant identifier must never resolve to another tenant's user.
- Partition accounts/sessions by hashed `user_id`/`session_id`; keep a user's credential/factor/session mutations routed to the same authoritative shard/home region. Sessions/refresh tokens are short-lived; auth DB can be sharded for writes while read replicas serve login lookups. Audit is append-only partitioned by time and tenant; signing keys in HSM/control plane.
- Consistency: credential/role/session revocation/IdP config writes are strongly consistent per user/tenant in the home region; token validation caches keys/short-lived tokens with bounded TTL; role/permission change propagation to services is bounded by access-token TTL or explicit deny-list/version checks. Token revocation list distributed to regional validators with target ≤5s; never trust a stale revocation cache for high-risk admin actions.
- Lifecycle: sessions expire/rotate (short access TTL, refresh family lifetime e.g. 30 days with inactivity policy); expired tokens purged; deleted accounts tombstoned then removed within policy; legal holds preserved; audit retention per policy. PII fields minimized/encrypted and redacted in logs. Schema evolution is expand/contract; token claims are additive with `token_version`, clients ignore unknown claims, key rotation has overlapping `kid` validity.

## 7. High-Level Architecture

```mermaid
flowchart TD
    User["User browser / mobile app"] --> Edge["Edge / API gateway (TLS, WAF, rate limit)"]
    Edge --> Login["Login / Registration / MFA service"]
    Edge --> OAuth["OAuth2 / OIDC authorization server"]
    Edge --> SSO["SSO callback service (SAML / OIDC)"]
    Login --> Risk["Risk engine (adaptive MFA, bot / stuffing detection)"]
    Login --> AuthDB[("Authoritative user / credential / session store")]
    Login --> MFA["MFA / WebAuthn / OTP provider"]
    OAuth --> AuthDB
    OAuth --> Tokens["Token signing / HSM / KMS + JWKS"]
    OAuth --> SessionStore[("Session / refresh token store")]
    SSO --> IdP["Customer IdP / OIDC / SAML"]
    SSO --> AuthDB
    Login --> Events["Auth event outbox / Kafka"]
    OAuth --> Events
    SSO --> Events
    Events --> Audit[("Immutable audit / SIEM feed")]
    Events --> Risk
    Events --> Revocation["Revocation / deny-list propagation"]
    Revocation --> Validators["Regional token validators / gateways"]
    Tokens --> Validators
    Apps["Product APIs / SDKs"] -->|"JWT signature + claims (local)"| Validators
    Apps -->|"opaque token introspection (cache)"| OAuth
    Admin["Security / tenant admin (MFA, RBAC)"] --> AdminAPI["Admin / policy / SSO config API"]
    AdminAPI --> AuthDB
    AdminAPI --> OAuth
    AdminAPI --> Audit
    AuthDB --> Replicas[("Multi-region replicas / backups")]
    Tokens --> Replicas
```

Identity/session storage and service-edge controls build on [Security](hld-security.md), [Databases & Storage](hld-databases.md), [CAP & Consistency](hld-cap-consistency.md), [Caching](hld-caching.md), [Load Balancing](hld-load-balancing.md) and [Microservices](hld-microservices.md).

### Component responsibilities

- **Edge/API gateway:** TLS termination, WAF/rate limits, request normalization, client authentication where applicable; does not decide user authentication except by forwarding to login/token endpoints. Stops obvious credential-stuffing/DoS before it reaches auth stores.
- **Login/registration/MFA service:** verifies credentials (constant-time/memory-hard hashing), enforces account state/lockout/risk policy, creates MFA challenges, verifies WebAuthn/TOTP/push, creates sessions. Passwords/tokens never logged. Uses a separate challenge/session timeout and single-use challenge tokens.
- **OAuth2/OIDC authorization server:** implements authorization endpoint/consent, PKCE code exchange, client authentication, refresh rotation/reuse detection, scope/audience checks, revoke/introspect/userinfo, discovery/JWKS. Short-lived access tokens are self-contained; refresh tokens are opaque and hashed.
- **Token signing/key service:** HSM/KMS-backed asymmetric keys, key IDs (`kid`), rotation with overlap and JWKS distribution. Private signing keys never leave HSM/KMS boundary; token validators cache public keys with bounded refresh and retry on unknown `kid`. Symmetric shared secrets are avoided for cross-service token validation.
- **SSO service:** per-tenant SAML/OIDC connector; validates assertion signatures/conditions/audience/recipient/InResponseTo/state/nonce, replay cache; maps attributes to a tenant-scoped identity; JIT provision or link to existing user; handles IdP metadata/cert rotation. Never accepts unsigned assertions or `SubjectConfirmation` bypass.
- **Session/refresh store:** authoritative session/refresh state + family/reuse info; high-throughput lookup by hashed token; durable for revocations, cached for validation. Supports user/admin global logout by session index/family.
- **Policy/RBAC and admin API:** role/permission assignments and tenant isolation; admin actions require MFA/RBAC/four-eyes; policy decisions cached with versions but security-relevant mutations invalidate caches. Authorization is enforced at product services using scopes/roles/tenant claims; policy engine must not be the only guard (defense-in-depth).
- **Risk engine and security event bus:** consumes login/token/SSO events, evaluates velocity, impossible travel, credential stuffing/bot patterns, breached credential signals; can require step-up, lock/rate-limit, or deny; outputs auditable reasons. Sensitive signals are hashed/minimized.
- **Audit/SIEM pipeline:** reliable append event stream (outbox) to immutable audit, SIEM/alerts, dashboards. Audit writes are decoupled from the login critical path but guaranteed (at-least-once + dedupe event id); security audit loss is treated as an incident.
- **Regional replicas/backups:** strong primary per user/tenant region with synchronous multi-AZ; cross-region async replicas/warm standby for DR. Public keys can be distributed globally; refresh/session state failover must avoid accepting stale revocation (see section 10).
- **Revocation/validator propagation:** publish session/token-family revocations and key/role version changes via event stream/deny-list to regional validators; access tokens are short-lived so worst-case staleness is bounded. High-risk admin actions may force online introspection/step-up.

### Request and event flows

**Password + MFA login:**

1. User posts credentials to login service via TLS; edge rate-limits IP/account/device and risk engine scores request before/while credential hash is verified (constant-time behavior, anti-enumeration timing).
2. If valid and MFA is required/enrolled, service persists a single-use `login_challenge` (TTL ~5 min) and returns methods; user completes WebAuthn/TOTP/push through the MFA provider/adapter.
3. On success, create a session/refresh-token family; sign a short-lived access token; set secure cookies (browser) or return tokens (native via PKCE flow); emit login/MFA audit events via outbox.
4. Client calls product APIs; services validate JWT locally (signature/issuer/audience/expiry/scope/tenant) and cache JWKS; opaque-token APIs introspect with caching.
5. Refresh rotates the token family: new opaque token hash stored, old token marked rotated; a reused old token revokes family/session, raises risk event.

**OAuth authorization code + PKCE:**

1. App redirects to `/oauth/authorize` with PKCE challenge, state, scopes; user authenticates if no session and consents for third-party scopes. Redirect only to exact registered URI; code is single-use and short TTL bound to client/redirect/verifier.
2. App exchanges code at `/oauth/token` with verifier; server checks client auth, code/verifier, returns access + ID tokens and rotating refresh token.
3. Product service validates JWT claims; it does not call the auth server for every request. `aud` must match the service; tenant claim must be checked against resource owner. Access tokens remain short-lived to bound revocation staleness.

**Enterprise SSO:**

1. Tenant admin configures IdP metadata/certificates and attribute mapping; domain/tenant ownership verified; change is versioned/audited.
2. User initiates login with `tenant` hint/email domain or IdP discovery; service redirects to IdP with signed AuthnRequest/state/nonce. IdP posts back SAML/OIDC response.
3. SSO service verifies signature/conditions/audience/recipient/replay and time skew, maps NameID/email/attributes, finds/creates user scoped to tenant, enforces MFA policy (IdP claim/step-up), creates session/tokens. No auto-linking a federated identity to an existing account without verified domain/email ownership.
4. If IdP unavailable, optional fallback methods follow tenant policy (e.g., password+MFA for break-glass admins); otherwise fail closed with clear error; no silent bypass.

**Revocation/admin:** user logout/session revoke writes authoritative revocation, publishes deny-list/session event; regional validators apply within target; long-lived resources recheck/refresh. Admin security actions (disable user, force logout, rotate IdP cert) require MFA and create audit events; incident response can force global logout of a tenant/user.

**Synchronous vs asynchronous:** credential/MFA/login, authorization exchanges and security-relevant writes are synchronous/strongly consistent; JWKS/token validation is local with cache; audit/risk/notifications are asynchronous (but durable). Login does not wait for audit pipeline; outbox guarantees delivery/replay.

## 8. Component Deep Dives

### 8.1 Sessions, JWTs and revocation

Access tokens are short-lived asymmetric JWTs (RS256/ES256, `kid`, `iss`, `aud`, `sub`, `exp`, `iat`, `scope`, `tenant_id`, token version) so API services validate locally without a central network call. They are not revocable instantly; the short TTL bounds staleness. Refresh tokens/sessions are opaque, high-entropy, hashed at rest and rotated on every use; reuse detection revokes the family and flags compromise. Browser sessions use secure HttpOnly cookies (SameSite, CSRF protection); tokens are not placed in localStorage or URLs. Native apps use PKCE and secure storage.

Revocation propagates through durable deny-lists/family revocation events to validators; admin/sensitive actions can require online introspection. This is a deliberate trade-off: local validation scales to 100k+/s and avoids auth outage blast radius, while revocation timeliness is bounded by token TTL + propagation SLO. Do not store role/tenant authorization only in a mutable client-side claim without rechecking high-risk operations.

### 8.2 Credential, MFA and account recovery security

Passwords use Argon2id with per-credential salt and calibrated cost, breached-password checks at registration/change, constant-time verification, anti-enumeration responses/timing, and progressive rate limits. WebAuthn/passkeys are preferred phishing-resistant MFA; TOTP/push are supported but push fatigue and SMS interception are risks (SMS is last-resort, rate-limited and never a sole factor for high-value admin). MFA factors have single-use challenges/expiry/replay protection; recovery codes are hashed and invalidated after use.

Account recovery is a security-critical path: time-limited single-use signed tokens delivered to verified channels, recovery only restores access after evidence policy (email/device/ID depending on risk), never bypasses MFA silently for admins, rate-limits attempts, and notifies user/security. Risk engine can require extra verification or block. Failed attempts and lockouts should not enable account-denial abuse; use risk-based throttling and support escalation. Credential/secret storage is isolated with KMS/HSM; backups encrypted and accessible only by break-glass.

### 8.3 Enterprise SSO, tenant isolation and key rotation

SAML XML validation is notoriously fragile: disable DTD/external entities, verify signature over the exact assertion/response per profile, enforce Audience/Restriction/SubjectConfirmation/NotBefore/NotOnOrAfter/InResponseTo, reject unsigned or duplicated assertions, and maintain a replay cache. OIDC validates issuer, audience, signature, `state`, `nonce`, `azp`, and code flow PKCE. IdP metadata/cert rollover supports overlapping keys and staged activation.

Users can belong to multiple tenants; authorization MUST use tenant-scoped membership/role bindings, never infer from email alone without domain verification. JIT provisioning can create a user only after verified assertion and policy; attribute mappings are constrained allowlists. SCIM deprovisioning (extension) must revoke sessions/roles and is audited. Tenant admins cannot self-escalate to platform admin; platform admin requires separate identity/break-glass.

Signing keys are rotated periodically with old public keys retained for token lifetime+clock skew; JWT validators refresh JWKS on unknown `kid` and cache negative responses briefly to avoid storms. HSM/KMS signing throughput and availability are monitored; private keys never in configuration/logs. An IdP or key outage must not cause acceptance of unsigned tokens; fail closed.

### 8.4 Authorization, rate limiting and abuse defense

Authorization uses scopes at OAuth level and role/permission/tenant bindings at product level. Policy decisions are evaluated with current version and user/tenant context; cache decisions briefly per request/session with version keys, invalidating on role/tenant change. High-risk actions (admin changes, payment, data export) require step-up/MFA and audit. Services must still enforce resource ownership/tenant checks—never rely only on a token scope.

Abuse controls combine edge WAF/rate limits, per-account/IP/device velocity, credential-stuffing detection (distributed low-and-slow attempts), breached-password/credential lists, device reputation and risk-adaptive MFA. DoS/credential stuffing can fail many logins without creating sessions; identity throughput and auth DB are protected by cheap rejection before expensive hashing where possible (careful timing/enumeration trade-offs), caching only safe lookups, and capacity isolation. Token endpoints, registration, password reset and OTP sends are rate-limited with quotas per account/tenant/IP; false positives have support/break-glass paths and audit.

### Decision and Trade-Off Matrix

| Decision | Chosen | Alternative | Why / trade-off |
|---|---|---|---|
| Access tokens | Short-lived asymmetric JWT validated locally; opaque refresh rotation | Opaque token introspection per request or long-lived JWT | Local validation scales/offloads auth; revocation bounded by TTL/deny-list; introspection protects immediacy at a central bottleneck. |
| Session state | Authoritative user/session store + cached validators; opaque refresh tokens hashed | Client-stored stateless tokens only | Enables revocation/reuse detection and device management; session store is critical and must be highly available. |
| MFA/passkeys | WebAuthn/passkeys preferred; TOTP/push; SMS last resort with step-up policy | Password-only or SMS-only | Phishing resistance and security vs user friction/provisioning; SMS/cost/fraud risks. |
| SSO federation | Per-tenant SAML/OIDC connectors with strict validation/JIT | Single shared federation app or auto-link email | Tenant isolation and security require explicit connectors/domain verification; operational setup complexity. |
| Authorization | Scopes in token + tenant-scoped roles checked at services | Central policy check every request or token-only roles | Local checks scale and defense-in-depth; central policy adds latency/availability dependency; claims need bounded freshness. |
| Revocation | Currency TTL + durable deny-list/session-family revocation | Long-lived tokens with periodic user validation | Bounded staleness vs immediate logout; high-risk actions use online checks/step-up. |
| Recovery | Verified, rate-limited recovery paths with notification; admin cannot silently bypass MFA | Security questions or unrestricted email reset | User safety/account takeover vs support friction; audit and risk signals manage abuse. |

## 9. Distributed Systems Considerations

- **Consistency:** per-user credential, session revocation and role/tenant writes are linearizable/strongly consistent in the home region; token validation/key caches are eventually refreshed within bounded TTL; role changes take effect by token expiry unless deny-list/version checks are used. Refresh token use is a single-writer per family/session with rotation/reuse detection.
- **CAP/PACELC:** authentication and authorization fail closed on uncertainty that could grant access; token validation reads/key distribution may be cached/available for short periods with stale-but-bounded public keys/roles. Never serve a split-brain admin write or accept both old and new refresh tokens as valid; session revocation uses authoritative store/quorum.
- **Replication/failover:** synchronous multi-AZ for user/session/auth stores, cross-region async replication/warm standby; key signing service replicated/HSM-backed with key material in multiple AZs/regions where policy allows. Region failover must coordinate user/session store ownership and invalidation of stale caches; avoid split-brain credential writes. Public keys replicated globally; private signing keys have controlled replication/backup.
- **Leader election/fencing:** auth store shard leaders have leases/fencing for session revocation/refresh rotation; stale writers must not issue tokens or revert revocations. Key rotation state uses a leader/control plane with explicit active/next `kid` and overlapping validity, not concurrent independent rotations.
- **Idempotency/retry:** login challenge completion, OAuth code exchange, token revoke, refresh rotation and admin writes are idempotent or single-use; authorization codes/refresh tokens cannot be replayed. Retrying a timed-out login/token request can create duplicate sessions/tokens—use client request ids/idempotent endpoints where safe and revoke old family on anomaly. Upstream IdP callbacks at-least-once are deduped by assertion/code ID.
- **Message/event semantics:** audit/risk events from outbox are at-least-once with event IDs; audit dedupe ensures one record, risk scoring can tolerate duplicates; security alerts may page. Do not use fire-and-forget pub/sub for revocation: durable event log/deny-list with retries and periodic full sync.
- **Backpressure/retries:** login/token APIs protected by bounded queues/rate limits; if auth DB/HSM is saturated, return 503/fail-closed rather than accept invalid access; email/SMS OTP adapters time out with fallback; circuit breakers on external IdPs. Client retries use exponential backoff/jitter; auth server must not amplify credential-stuffing attacks.
- **Clocks/time:** token `exp`/`nbf` use server clock; validators allow small bounded skew (e.g., 30–60s) and reject excessive; SAML conditions/replay use server time, don't trust IdP clocks blindly but allow documented skew. Session timeouts use monotonic/server time; MFA challenge TTL enforced server-side. Clock sync/monitoring is an operational security requirement.
- **Partitioning/isolation:** users/sessions shard by user/session hash, clients/tenants by tenant; cross-region tokens may carry home region/issuer. Tenant isolation enforced in every query/cache key; noisy tenants/clients quota-limited. Regions can have independent auth availability with global user directory/central keys, but session/role ownership needs explicit placement.
- **Key distribution:** public JWKS cached at validators with short TTL and refresh on unknown `kid`; negative caching bounded; private keys never logged/exported. Careful with key rotation during failover—validators must handle old tokens while rejecting revoked/invalid issuers.

## 10. Failure Scenarios & Recovery

| Failure | Detection | User-visible impact | Degraded behavior | Recovery / reconciliation |
|---|---|---|---|---|
| Auth API/edge instance failure | Health checks, 5xx/latency, LB ejection | Brief login/token errors | Remaining instances serve; clients retry with backoff; local token validation continues for existing tokens | Stateless restart; check audit/outbox backlog; no credential damage |
| User/session DB primary failure | HA/failover alerts, write errors, replication lag | Logins/revocations pause or fail | Reads may use replicas; writes fail closed; existing JWT validation continues until token TTL | Promote synchronous standby, fence old primary, verify token revocation state; retry idempotent writes; reconcile sessions |
| Session/token cache failure | Errors, miss/latency spike | Token introspection slower; local JWT validation still works | Bypass cache to authoritative store/circuit breakers; avoid accepting stale revocations | Warm cache, refresh JWKS/policy versions; no DB data loss |
| HSM/KMS/signing key failure | Signing error/latency, key health | New token issuance/rotation may fail | Existing tokens validate against cached public keys; fail closed for new tokens if cannot sign; route to secondary HSM if available | Failover to replicated HSM/key; verify key IDs; rotation/recovery from encrypted escrow per policy; postmortem |
| External IdP/SSO outage | Per-tenant SSO health, callback failures | Enterprise users cannot sign in through SSO | Show clear error; tenant policy may allow verified fallback (password+MFA/break-glass); no bypass of tenant policy | Retry/backoff, notify admins, validate metadata/certs, replay no-unsafe assertions; local auth unaffected for non-SSO |
| MFA/OTP provider failure | Provider error/latency, OTP delivery lag | Users with that factor cannot complete MFA | Alternate registered factors/passkeys; queue/retry OTP where policy allows; never bypass MFA silently; support break-glass audited | Failover provider, retry sends idempotently, verify challenge expiry; monitor abuse/rate |
| Network partition | Cross-region probes, replication lag, quorum loss | Some regions cannot write/revoke; reads may serve old tokens | Fail closed for auth mutations/privilege changes; local validation with bounded TTL; block refresh if authoritative state unverifiable | Heal, fence stale leader, reconcile sessions/revocations; verify no split-brain token issuance |
| AZ failure | Zone health, auth DB/key node loss | Transient errors/latency | Surviving AZs absorb stateless traffic; synchronous standby takeover for auth store/HSM; local validation uses cached keys | Replace nodes, rebalance shards, verify revocations/session state, test failover |
| Regional outage | Region health, DNS/traffic steering, data lag | Region auth unavailable; global users may fail | Route to DR region if warm standby and consistent; new logins/token issuance may pause during promotion; existing access tokens remain valid only to TTL | RTO ≤15 min/RPO ≤1 min; restore latest replicated credential/session state/keys, reconcile with audit/events, invalidate stale refresh tokens, run security checks before open |
| Data corruption / bad deploy / key/config error | Auth failure spikes, signature errors, audit/change diff, alerts | Login failures or, worse, unintended access | Roll back deploy/config/key state to last good; fail closed on invalid signatures; disable affected client/IdP; global logout if revoke state suspect | Restore credential/session/role data from PITR/backups, verify audit integrity, rotate compromised signing/IdP keys, communicate, postmortem/notify regulator if PII breach |
| Credential stuffing / brute-force / bot attack | Failed-login rate, WAF/risk alerts, account lockout spikes | Legitimate users may face friction; risk of account takeover | Rate-limit/deny by IP/account/device, step-up MFA, CAPTCHA/risk challenges, block bad traffic at edge; protect success path capacity | Tune/verify blocks, notify affected users, force password resets/session revoke on compromised accounts, preserve evidence |
| Tenant misconfiguration / cross-tenant bug | Authorization failures/audit anomalies, security report | Unauthorized access or lockout | Disable connector/client, fail closed on tenant checks, revoke affected sessions/tokens, isolate control-plane change | Fix config, verify metadata/roles, audit access logs, notify tenants, add regression isolation tests |

**Source of truth and repair:** credential/session/tenant-role stores and immutable audit are authoritative; tokens/deny-list caches are derived. Backups/PITR restore auth state, but restored sessions/tokens must be invalidated/reissued after a security event. Use login/token event IDs for audit dedupe and reconciliation. Break-glass admin path must be offline/independent of the failed primary path and audited.

## 11. Security & Compliance

- **Cryptography and secrets:** TLS 1.2+/1.3 everywhere, HSTS at edge; Argon2id/bcrypt with calibrated cost for passwords, per-record salts; WebAuthn/TOTP secrets encrypted with KMS; refresh/authorization codes/session IDs high-entropy, stored hashed; asymmetric JWT signing (RS256/ES256) with HSM/KMS, key rotation/overlap and revocation of compromised keys. Private keys and client secrets never in source/logs/config plaintext; secrets vault/rotation.
- **Web/API security:** CSRF protection for cookie auth, SameSite cookies + origin checks; XSS output encoding/CSP; strict exact `redirect_uri` validation and state/nonce/PKCE to stop open redirect/code interception; OAuth client auth; no tokens in URLs/logs/referrers; brute-force/credential-stuffing controls; session fixation prevention; secure logout; rate limits. Dependency/DAST/pen tests and security headers per SDLC.
- **Authorization and tenant isolation:** least-privilege scopes and tenant-scoped role bindings; every query/cache/token check includes user/tenant; cross-tenant access denied and alerted; service-to-service auth/mTLS; admin plane separate, MFA/step-up, RBAC and four-eyes for sensitive config. Defense-in-depth at resource services; audit authorization failures. Security admins cannot read passwords (hashes only) or impersonate users without break-glass/consent.
- **Privacy and compliance:** minimize PII in identity/audit/logs; encrypt at rest; data residency/region controls for tenants; account access/export/deletion workflows (delete/tombstone credentials/sessions/profiles within policy, preserve legally required audit/financial records; legal holds explicit). Consent/terms for SSO/JIT provisioning; SCIM deprovisioning hooks. Label organizational regimes (SOC 2/ISO 27001, GDPR/CCPA, NIST 800-63 authentication guidelines, PCI DSS for payment-adjacent flows) as assumptions, not automatic claims.
- **Fraud/abuse and audit:** risk engine signals, breached-password screening, account enumeration defenses, partner/third-party client review, bot management. Immutable audit for login success/failure (metadata, not secrets), MFA, token/session revocation, client/SSO/role changes, admin access and break-glass; SIEM forwarding and retention. Monitor/admin review for dormant accounts, privilege drift, unusual IdP/auth traffic and leaked credentials.
- **Operational security:** separate production/staging, least-privilege on-call access, break-glass with MFA/approval/alert, incident response and breach notification runbooks, dependency patching, key rotation drills, secure backups. Token/session lifetimes and device/user revocation policy are security-configurable and documented.

## 12. Observability & Operations

### SLIs, SLOs and alerts

- **Availability/latency:** login/token/OAuth authorize/introspection/SSO success and p50/p95/p99 latency; edge/auth errors; token validation errors at gateways; key-signing latency. SLO 99.99% login/validation path; p95 login <300 ms, token exchange <100 ms; alert on burn/rate spikes.
- **Security signals:** login failure rate by IP/account/ASN, credential-stuffing indicators, MFA bypass/failure patterns, lockout rate, OTP send/delivery/failure, suspicious SSO assertion errors, admin/break-glass actions, revoked session reuse, refresh token reuse detection, key rotation age. Alert immediately on known compromise indicators/abnormal cross-tenant access.
- **Session/token health:** active sessions/region, refresh reuse/family revocations, expired vs revoked tokens, JWKS propagation/cache age, unknown-kid/verification errors, deny-list sync lag/reconciliation mismatches. SLO revocation propagation ≤5s and key propagation within cache TTL.
- **Federation:** per-tenant IdP success/latency/certificate expiry/clock skew, metadata refresh failures, JIT provisioning errors, SCIM deprovision lag. Alert on certificate expiring soon and tenant-wide failure.
- **Data stores:** DB failover/lag, shard health, backup/PITR success, audit queue/outbox lag/DLQ, KMS/HSM errors. Page on lost audit, auth DB write errors, signing failure, split-brain indicators.

### Operations and instrumentation

- Trace login/OAuth/SSO flows with a correlation/login ID across edge, services, DB, IdP, MFA and token issuance; never log passwords, OTPs, raw tokens/secrets, full PII; hash/redact IP/email/device identifiers where possible. Metrics labels bounded (client, region, method, result, factor, error class) — not raw email/user id; logs/exemplars for drilldown.
- Dashboards: login/MFA/SSO funnels, error/latency, token issuance/validation/JWKS, revocation propagation, DB/HSM health, audit pipeline, risk/fraud block rates, per-client/per-tenant reliability, certificate/key expiry, capacity/headroom.
- Runbooks: auth DB failover/split-brain, HSM/key compromise rotation, IdP outage/certificate rollover, OTP provider outage, credential-stuffing surge, tenant isolation incident, global logout, regional failover, backup restore/PITR, break-glass admin invocation. Test quarterly (game days) with explicit security review.
- Deployment: canary auth/token changes by client/cohort with automatic rollback on login/SLO/security metric; backward-compatible claim/token formats and key overlap; feature flags for MFA/SSO/risk policies; no unsafe in-place credential hash changes (rehash on successful login with versioning/dual verify). Config changes (client/redirect/IdP/roles) versioned, reviewed and audited; separate change approval for security-sensitive settings.
- Capacity: peak login/token throughput, credential hashing CPU, HSM signing ops, SMS/email OTP quota, session DB write headroom, audit pipeline lag, regional failover capacity. Load test credential-stuffing separately from success path; protect with edge/risk admission.

## 13. Cost Optimization

- **Major drivers:** SMS/email OTP and MFA delivery fees (SMS highest, plus fraud/abuse makes OTP loops expensive), external IdP/HSM/KMS operations and licensing, compute for password hashing and token validation, session/auth DB storage/replication/backups, audit log/immutable archive, WAF/bot/risk tooling, customer support for lockouts/recovery. Local JWT validation keeps introspection/compute from scaling linearly with every API call.
- **Levers:** prefer passkeys/authenticator push over SMS (stronger security and lower cost), risk-based MFA (step-up only when risk warrants) while preserving enumeration/security controls; rate-limit OTP/reset sends per account/IP/tenant; cache public keys/JWKS safely; short access TTL reduces deny-list scope but increases refresh traffic—choose based on cost/risk; tier audit logs/archive, sample trace spans; encrypt/compress backups; reserved capacity for HSM/KMS/DB; right-size session TTL and device limits; optimize hash cost calibrations on modern hardware.
- **Do not underinvest:** cutting MFA/rate limits/audit/encryption/synchronous auth durability to save cost creates account-takeover/compliance losses far above infrastructure. Auth DB/HSM capacity must meet failover and attack peaks; SMS cost controls must fail safe (blocking suspicious OTP sends, not bypassing MFA). Use per-tenant/MAU metrics for chargeback; track cost per successful login/MFA and per active account.
- **Illustrative order-of-magnitude:** SMS OTP cost dominates per-message run-rate; push/passkey cost is near zero per auth; token signing/HSM ops and DB are relatively small at billions of validations because JWT validation is local. Validate with actual vendor contracts and model fraud/abuse spikes.

## 14. Scalability & Evolution

### At 10×

- 2B accounts / 50M logins per day: shard user/session stores by user/session ID across regions; stateless login/OAuth services scale horizontally; JWT validation remains local with globally replicated JWKS. Auth DB/HSM/quota capacity and edge risk capacity need 10× planning; session cleanup/audit partitions scale with time/user hashes.
- Tenant/IdP connections grow; connector config/certificate management becomes a control plane; SSO callbacks scale with IdP latency/rate limits. Multi-region active-active for token validation and login reads; authoritative writes may be pinned per user/tenant with async DR and tested failover. Credential-stuffing defense shifts to edge/risk systems independent of auth DB.

### At 100×

- 20B accounts / massive bot traffic: identity becomes a multi-tenant global platform; shard by region/customer with data residency; global directory/routing for login and key discovery. Signing keys and token issuers may be regional (`iss`/`kid`), validators trust scoped issuers; global logout/revocation propagation across regions needs a durable high-volume deny-list/event fabric.
- Separate consumer CIAM and enterprise STS planes; passkeys/passkey syncing and adaptive risk become mainstream; API gateways validate tokens locally with key rotation automation. HSM signing fleet scales with token issuance; short-lived tokens cut revocation scope. SSO onboarding automation/SCIM at scale; IdP outages isolate to tenant.
- Attack surfaces (credential stuffing, account takeover, MFA fatigue, bot signups) become continuous risk engineering. Dedicated security telemetry/SIEM and abuse detection at edge; rate limiting/token endpoint isolation; regional blast-radius cells. Identity data lifecycle evolves to privacy-preserving/pseudonymous identifiers and least-privilege delegation; keep emergency offline break-glass and audited recovery.

## 15. Requirement Traceability

| Requirement | Architecture component | Implementation mechanism | Failure scenario | Validation |
|---|---|---|---|---|
| FR1: secure registration/credential login | Login service + credential store + risk | Memory-hard hashed password, anti-enumeration/rate limits, challenge flow | Credential stuffing, DB failover | Password hash/verify tests per algorithm; rate-limit/enumeration tests; failover login test |
| FR2: OAuth/OIDC tokens | Authorization server + key service | Code + PKCE, exact redirects/scopes, short JWT access, rotating opaque refresh | Code/token replay, key/network failure | OAuth conformance/negative tests (redirect/PKCE/state), refresh/reuse tests, key rotation drill |
| FR3: MFA/step-up | MFA service + WebAuthn/TOTP/push adapters | Single-use challenges, factor enrollment/recovery, risk-based step-up | MFA/OTP provider outage, push fatigue | WebAuthn/TOTP replay tests, provider failover, MFA-policy matrix |
| FR4: enterprise SSO | SSO connector + IdP metadata/assertion validator | SAML XML signature/condition/audience/replay checks; OIDC issuer/state/nonce; JIT tenant mapping | IdP outage, misconfigured/replayed assertion | SAML/OIDC negative test suite, tenant cross-access tests, cert rollover/failover |
| FR5: session/device revocation & global logout | Session/refresh store + revocation propagation | Hashed opaque tokens/families, reuse detection, deny-list/event propagation, short access TTL | Region partition, stale validator/cache | Revocation propagation latency test, refresh reuse detection, global logout drill |
| FR6: role/tenant authorization | Policy/RBAC store + API validators | Scoped claims + tenant-scoped roles/permissions + resource checks; versioned policy | Cross-tenant bug, role staleness | Authorization matrix tests, tenant-isolation tests, token-staleness bound audit |
| FR7: safe account recovery | Recovery service + risk/notifiers | Verified-channel signed reversible tokens, rate limits, evidence policy, audit/notification | Recovery abuse/account takeover | Recovery negative tests, rate-limit/abuse tests, audit review |
| FR8: admin/audit | Admin API + audit pipeline | RBAC/MFA/four-eyes, immutable append-only audit with cursor search | Operator error/insider access | Change-control tests, audit completeness/tamper tests, break-glass drill |
| NFR availability/latency | Stateless auth services + local JWT validation + multi-AZ | Locally validated tokens, cached JWKS, health checks, circuit breakers | AZ/region outage, outage cascading | Load/failover game day, peak login latency SLO, regional failover test |
| NFR durability/consistency/DR | Auth DB/session store + key service + outbox | Synchronous multi-AZ writes, backups/PITR, cross-region standby, idempotent events | DB/region failure, split-brain | Restore/failover RTO/RPO drill, fencing/session revocation reconciliation |
| NFR security/compliance | Encryption/KMS/HSM, edge/risk, audit | Argon2id, TLS, hashed tokens, key rotation, MFA/rate limits, RBAC, retention/deletion | Credential leak, key compromise, PII exposure | Pen-test, key-compromise drill, data deletion/audit sample, dependency scan |
| NFR observability/cost | Trace/metrics pipeline + risk/security dashboards | Login/token/revocation SLIs, security anomaly alerts, sampling/redaction, cost per auth | Silent auth degradation, budget overrun | Alert-drill, log-redaction audit, load/cost review |

## 16. Interview Follow-Up Questions

1. **JWTs are stateless, so how do you revoke a compromised user's access immediately?**
   *Discussion:* short TTL + refresh-family/session revocation + deny-list/event propagation for immediate high-risk cases; online introspection/step-up for sensitive actions; admin global logout. Trade-off local validation scale vs instant revocation; do not put secrets in tokens; test bounded staleness and key propagation.

2. **A user reports suspicious logins and maybe their refresh token was stolen. Walk through detection, containment and recovery.**
   *Discussion:* risk/velocity signals, session/device list, revoke all sessions and refresh families, revoke OAuth grants, rotate password/MFA, audit access, notify user/security, check token reuse/family evidence, cross-product session invalidation, review open redirects/CSRF/leaks, incident response and regulatory notification if PII.

3. **How do you design MFA so a provider outage or push-fatigue attack does not lock everyone out or bypass security?**
   *Discussion:* multiple registered factors/passkeys, fallback policy per risk/tenant, never silent bypass; provider failover, bounded challenge expiry, rate limits/risk-adaptive step-up, support break-glass audited; SMS as last resort. MFA fatigue requires number matching/rate limits/deny push spam; protect account recovery.

4. **SAML is often misconfigured. What validation is mandatory, and how do you keep tenants isolated?**
   *Discussion:* XML signature over assertion/response, no DTD/XXE, issuer/audience/recipient/conditions/NotBefore/NotOnOrAfter/InResponseTo checks, replay cache, metadata/cert rotation. Domain/tenant verification, JIT attribute allowlist, no auto-link arbitrary email, tenant-scoped roles; fail closed and audit errors.

5. **How do you do active-active identity across regions without allowing split-brain privilege or session revocation?**
   *Discussion:* strong per-user/tenant home region/ownership with synchronous replication and fenced failover; signed key distribution globally; deny-list/event propagation; avoid dual-writers for sessions/roles; RTO/RPO and reconciliation; fail closed on uncertain state. Short-lived tokens let reads stay local while writes/revocations are coordinated.

6. **Why not store an authorization role list only in the access token? What breaks when an admin removes a role?**
   *Discussion:* stale claims until token expiry; short TTL + version/deny-list; sensitive operations recheck authoritative policy; roles/tenant scoping in services; cache invalidation and audit. Central policy adds latency/availability dependency; choose layered approach with bounded staleness and resource ownership checks.

7. **Design account recovery that resists takeover without creating a support-engineering bypass for every attacker.**
   *Discussion:* risk evidence (verified email/phone/device/passkey, government ID where appropriate), signed single-use expiring tokens, recovery-code/MFA reset policies, escalation thresholds, rate limits, notifications, audit; support cannot bypass MFA silently; protect recovery channel from SIM swap/email compromise; test abuse cases.

8. **What changes when you scale from 5M DAU to 500M DAU and 1,000 enterprise IdPs?**
   *Discussion:* shard user/session stores, local JWT validation, global key distribution and regional issuers, stateless auth services, per-tenant SSO connector/control plane, edge risk/rate-limit capacity, audit pipeline sharding, cost of SMS/OTP/passkeys, regional/data-residency cells. Separate consumer CIAM from enterprise STS; automated cert/metadata rotation and break-glass. Discuss HSM scaling and key rotation blast radius.
