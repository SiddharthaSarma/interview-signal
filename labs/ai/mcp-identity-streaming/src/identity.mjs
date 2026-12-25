// Simulated OAuth 2.1-style authorization server, downstream tickets API and
// MCP OAuth client. Everything is in-process and synthetic: there is no network,
// no real credential and no real consent UI.
//
// Revision notes (MCP 2025-06-18 authorization):
//  - protected resource metadata (RFC 9728) + authorization server metadata (RFC 8414)
//  - PKCE S256 required for the authorization-code flow
//  - RFC 8707 `resource` indicator in both authorization and token requests; tokens
//    are audience-bound to the MCP server's canonical URI
//  - MCP servers validate audience, must reject tokens issued for other resources and
//    must never pass the inbound token through to a downstream API
//  - scope-challenge / step-up behavior (403 + WWW-Authenticate scope=...) follows the
//    2025-11-25 revision (SEP-835 incremental scope consent), noted where used
//  - on-behalf-of delegation is modeled with an RFC 8693-style token exchange. MCP
//    does not mandate a delegation mechanism; this is an illustrative pattern.

import { createHmac } from 'node:crypto';
import {
  b64url,
  bearerToken,
  decodeToken,
  deepFreeze,
  OAuthError,
  parseWWWAuthenticate,
  pkceChallenge,
  scopesOf,
  sha256Hex,
  validateSchema,
} from './util.mjs';
import { identityFixture, ticketsFixture, workspaceFixture } from './fixtures.mjs';

const SIGNING_SECRET = 'sim-hmac-signing-key-for-lab-only-not-a-real-secret';
const DEFAULT_SCOPES = identityFixture.scopes;
const ALLOWED_RESOURCES = [identityFixture.resource, identityFixture.downstreamResource, identityFixture.otherResource];

function tokenHeader() {
  return b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
}

function signJwt(claims) {
  const signingInput = `${tokenHeader()}.${b64url(JSON.stringify(claims))}`;
  const signature = createHmac('sha256', SIGNING_SECRET).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

function verifyJwtSignature(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return false;
  const expected = createHmac('sha256', SIGNING_SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  return expected === parts[2];
}

export class SimulatedAuthorizationServer {
  constructor({ clock, audit, fixture = identityFixture, omitPkceSupport = false }) {
    this.clock = clock;
    this.audit = audit;
    this.fixture = fixture;
    this.omitPkceSupport = omitPkceSupport;
    this.tokenTtlTicks = fixture.tokenTtlTicks;
    this.codeTtlTicks = fixture.authorizationCodeTtlTicks;
    this.registry = new Map();
    this.codes = new Map();
    this._jtiSeq = 0;
    this._codeSeq = 0;
    this.revokedJtis = new Set();
  }

  // ---- Discovery metadata -------------------------------------------------

  getProtectedResourceMetadata() {
    return {
      resource: this.fixture.resource,
      authorization_servers: [this.fixture.issuer],
      scopes_supported: DEFAULT_SCOPES,
      bearer_methods_supported: ['header'],
    };
  }

  getAuthorizationServerMetadata() {
    return {
      issuer: this.fixture.issuer,
      authorization_endpoint: `${this.fixture.issuer}/authorize`,
      token_endpoint: `${this.fixture.issuer}/token`,
      revocation_endpoint: `${this.fixture.issuer}/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'client_credentials', 'urn:ietf:params:oauth:grant-type:token-exchange'],
      code_challenge_methods_supported: this.omitPkceSupport ? [] : ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: DEFAULT_SCOPES,
    };
  }

  /** Simulated well-known fetch. Returns metadata for the two documented URLs only. */
  fetchWellKnown(url) {
    if (url === this.fixture.resourceMetadataUrl) return this.getProtectedResourceMetadata();
    if (url === this.fixture.authorizationServerMetadataUrl) return this.getAuthorizationServerMetadata();
    if (url === `${this.fixture.issuer}/.well-known/oauth-authorization-server`) return this.getAuthorizationServerMetadata();
    return null;
  }

  // ---- Authorization endpoint (simulated) ---------------------------------

  authorize(params = {}) {
    const { client_id, redirect_uri, response_type, resource, scope, state, code_challenge, code_challenge_method, subject, consent } = params;
    const client = this.fixture.client;
    if (client_id !== client.id) return { error: 'invalid_client', error_description: 'unknown client_id (simulated)' };
    if (!client.redirectUris.includes(redirect_uri)) return { error: 'invalid_request', error_description: 'redirect_uri is not registered' };
    if (response_type !== 'code') return { error: 'unsupported_response_type', error_description: 'only response_type=code is modeled' };
    if (!resource || !ALLOWED_RESOURCES.includes(resource)) return { error: 'invalid_target', error_description: 'resource indicator is missing or not a registered resource' };
    if (!client.allowedResources.includes(resource)) return { error: 'invalid_target', error_description: 'client is not allowed to request this resource' };
    const user = this.fixture.users[subject];
    if (!user) return { error: 'invalid_request', error_description: 'unknown simulated subject' };
    const requestedScopes = String(scope ?? '').split(' ').filter(Boolean);
    if (requestedScopes.length === 0) return { error: 'invalid_scope', error_description: 'scope is required in this lab' };
    for (const s of requestedScopes) {
      if (!DEFAULT_SCOPES.includes(s)) return { error: 'invalid_scope', error_description: `unsupported scope ${s}` };
      if (!user.scopes.includes(s)) return { error: 'invalid_scope', error_description: `subject is not entitled to ${s}` };
    }
    if (!code_challenge) return { error: 'invalid_request', error_description: 'PKCE code_challenge is required' };
    if (code_challenge_method !== 'S256') return { error: 'invalid_request', error_description: 'PKCE code_challenge_method must be S256' };
    if (consent !== true) {
      this.audit.record({ source: 'oauth', event: 'oauth.consent_denied', subject, actor: client.id, clientId: client.id, audience: resource, scopes: requestedScopes });
      return { error: 'access_denied', error_description: 'resource owner denied consent (simulated)' };
    }
    const codeId = ++this._codeSeq;
    const code = `code-${codeId}-${sha256Hex(`${subject}|${resource}|${requestedScopes.join(' ')}|${codeId}`).slice(0, 12)}`;
    this.codes.set(code, {
      codeId,
      clientId: client.id,
      redirectUri: redirect_uri,
      resource,
      scopes: requestedScopes,
      subject,
      codeChallenge: code_challenge,
      expiresAt: this.clock.now() + this.codeTtlTicks,
      used: false,
    });
    this.audit.record({
      source: 'oauth',
      event: 'oauth.consent_granted',
      subject,
      actor: client.id,
      clientId: client.id,
      audience: resource,
      scopes: requestedScopes,
      pkce: 'S256',
      codeId,
      state,
    });
    return { code, state: state ?? null, iss: this.fixture.issuer };
  }

  // ---- Token endpoint (simulated) -----------------------------------------

  token(params = {}) {
    const { grant_type } = params;
    if (grant_type === 'authorization_code') return this._authorizationCodeGrant(params);
    if (grant_type === 'client_credentials') return this._clientCredentialsGrant(params);
    if (grant_type === 'urn:ietf:params:oauth:grant-type:token-exchange') return this._tokenExchangeGrant(params);
    return { error: 'unsupported_grant_type', error_description: 'grant_type is not modeled' };
  }

  _authorizationCodeGrant(params) {
    const { code, code_verifier, client_id, redirect_uri, resource } = params;
    const record = this.codes.get(code);
    if (!record) return { error: 'invalid_grant', error_description: 'unknown authorization code' };
    if (record.used) return { error: 'invalid_grant', error_description: 'authorization code already redeemed' };
    if (this.clock.now() > record.expiresAt) return { error: 'invalid_grant', error_description: 'authorization code expired' };
    if (client_id !== record.clientId) return { error: 'invalid_client', error_description: 'client_id does not match the authorization request' };
    if (redirect_uri !== record.redirectUri) return { error: 'invalid_grant', error_description: 'redirect_uri mismatch' };
    if (!resource) return { error: 'invalid_target', error_description: 'resource indicator is required at the token endpoint' };
    if (resource !== record.resource) return { error: 'invalid_target', error_description: 'resource indicator does not match the authorization request' };
    if (!code_verifier) return { error: 'invalid_request', error_description: 'code_verifier is required (PKCE)' };
    const expectedChallenge = pkceChallenge(code_verifier);
    if (expectedChallenge !== record.codeChallenge) return { error: 'invalid_grant', error_description: 'PKCE verification failed' };
    record.used = true;
    this.audit.record({ source: 'oauth', event: 'oauth.code_redeemed', subject: record.subject, actor: record.clientId, clientId: record.clientId, audience: record.resource, scopes: record.scopes, codeId: record.codeId });
    const user = this.fixture.users[record.subject];
    return this._issueToken({
      subject: record.subject,
      actor: null,
      tenant: user.tenant,
      audience: record.resource,
      scopes: record.scopes,
      clientId: record.clientId,
      grantType: 'authorization_code',
    });
  }

  _clientCredentialsGrant(params) {
    const { client_id, client_secret, resource, scope } = params;
    const client = this.fixture.downstreamClient;
    if (client_id !== client.id || client_secret !== client.secret) return { error: 'invalid_client', error_description: 'client authentication failed (simulated)' };
    if (!resource || !client.allowedResources.includes(resource)) return { error: 'invalid_target', error_description: 'client is not registered for this resource' };
    const requested = String(scope ?? '').split(' ').filter(Boolean);
    if (requested.length === 0 || requested.some((s) => !client.scopes.includes(s))) return { error: 'invalid_scope', error_description: 'scope exceeds client registration' };
    return this._issueToken({
      subject: `client:${client.id}`,
      actor: client.id,
      tenant: null,
      audience: resource,
      scopes: requested,
      clientId: client.id,
      grantType: 'client_credentials',
    });
  }

  _tokenExchangeGrant(params) {
    const { subject_token, actor, resource, scope } = params;
    if (!subject_token) return { error: 'invalid_request', error_description: 'subject_token is required' };
    const verified = this.verifyAccessToken(subject_token, { resource: null, skipAudience: true });
    if (!verified.ok) return { error: 'invalid_grant', error_description: `subject_token rejected: ${verified.reason}` };
    const subjectClaims = verified.claims;
    const agent = this.fixture.agents[actor];
    if (!agent) return { error: 'invalid_request', error_description: 'actor is not a registered delegated agent (simulated)' };
    if (!agent.tenants.includes(subjectClaims.tenant)) return { error: 'invalid_request', error_description: 'actor is not allowed in the subject tenant' };
    // Conservative rule: delegation stays audience-bound and may only downscope.
    if (!resource || resource !== subjectClaims.aud) return { error: 'invalid_target', error_description: 'delegated token must keep the subject token audience' };
    const requested = String(scope ?? subjectClaims.scope ?? '').split(' ').filter(Boolean);
    if (requested.some((s) => !scopesOf(subjectClaims).includes(s) || !agent.allowedScopes.includes(s))) {
      return { error: 'invalid_scope', error_description: 'delegated scope must be a subset of subject and actor scopes' };
    }
    this.audit.record({
      source: 'oauth',
      event: 'oauth.token_exchange',
      subject: subjectClaims.sub,
      actor,
      clientId: subjectClaims.client_id,
      audience: resource,
      scopes: requested,
      grantType: 'token-exchange',
    });
    return this._issueToken({
      subject: subjectClaims.sub,
      actor,
      tenant: subjectClaims.tenant,
      audience: resource,
      scopes: requested,
      clientId: subjectClaims.client_id,
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
    });
  }

  _issueToken({ subject, actor, tenant, audience, scopes, clientId, grantType }) {
    const now = this.clock.now();
    const jti = `jti-${++this._jtiSeq}`;
    const claims = {
      iss: this.fixture.issuer,
      aud: audience,
      sub: subject,
      client_id: clientId,
      scope: scopes.join(' '),
      tenant,
      iat: now,
      exp: now + this.tokenTtlTicks,
      jti,
      token_use: 'access',
      grant_type: grantType,
    };
    if (actor) claims.act = actor;
    const access_token = signJwt(claims);
    this.registry.set(jti, { token: access_token, revoked: false, claims });
    this.audit.record({
      source: 'oauth',
      event: 'oauth.token_issued',
      subject,
      actor: actor ?? clientId,
      clientId,
      audience,
      scopes,
      jti,
      grantType,
      tenant,
    });
    return {
      access_token,
      token_type: 'Bearer',
      scope: scopes.join(' '),
      expires_in: Math.floor(this.tokenTtlTicks / 1000),
    };
  }

  // ---- Resource-server verification (simulated introspection) -------------

  /**
   * Validate signature, issuer, expiry, revocation and audience. The step-up /
   * insufficient-scope decision is made by the MCP endpoint, not here, because it
   * is tool-specific. `skipAudience` exists only for negative controls and lax
   * downstream demonstrations.
   */
  verifyAccessToken(token, { resource = null, skipAudience = false, now = this.clock.now() } = {}) {
    if (!token) return { ok: false, status: 401, error: 'invalid_token', reason: 'missing_token' };
    let claims;
    try {
      claims = decodeToken(token);
    } catch {
      return { ok: false, status: 401, error: 'invalid_token', reason: 'malformed' };
    }
    if (!verifyJwtSignature(token)) return { ok: false, status: 401, error: 'invalid_token', reason: 'bad_signature' };
    if (claims.iss !== this.fixture.issuer) return { ok: false, status: 401, error: 'invalid_token', reason: 'issuer_mismatch', claims };
    const registered = this.registry.get(claims.jti);
    if (!registered || registered.claims.sub !== claims.sub || registered.claims.aud !== claims.aud) {
      return { ok: false, status: 401, error: 'invalid_token', reason: 'not_issued_by_this_server', claims };
    }
    if (this.revokedJtis.has(claims.jti)) return { ok: false, status: 401, error: 'invalid_token', reason: 'token_revoked', claims };
    if (claims.token_use !== 'access') return { ok: false, status: 401, error: 'invalid_token', reason: 'wrong_token_use', claims };
    if (now >= claims.exp) return { ok: false, status: 401, error: 'invalid_token', reason: 'token_expired', claims };
    if (!skipAudience && claims.aud !== resource) {
      return { ok: false, status: 401, error: 'invalid_token', reason: 'audience_mismatch', claims };
    }
    return { ok: true, claims, scopes: scopesOf(claims) };
  }

  /** Revocation endpoint (RFC 7009-style, simulated). Resource servers see it via the registry. */
  revoke(token) {
    if (!token) return false;
    let claims;
    try {
      claims = decodeToken(token);
    } catch {
      return false;
    }
    if (!this.registry.has(claims.jti)) return false;
    this.revokedJtis.add(claims.jti);
    this.audit.record({ source: 'oauth', event: 'oauth.token_revoked', subject: claims.sub, actor: claims.act ?? claims.client_id, clientId: claims.client_id, audience: claims.aud, jti: claims.jti });
    return true;
  }

  peek(token) {
    return decodeToken(token);
  }
}

// ---------------------------------------------------------------------------
// Simulated downstream tickets API. It is a separate trust domain: it only
// accepts tokens issued for its own audience, issued to the MCP server's OAuth
// client. A strict downstream rejects the inbound MCP token (token passthrough);
// a lax downstream (negative control only) skips the audience check.
// ---------------------------------------------------------------------------

export class SimulatedDownstreamApi {
  constructor({ as, clock, audit, fixture = identityFixture, tickets = ticketsFixture, strict = true }) {
    this.as = as;
    this.clock = clock;
    this.audit = audit;
    this.fixture = fixture;
    this.resource = fixture.downstreamResource;
    this.client = fixture.downstreamClient;
    this.strict = strict;
    this.tickets = structuredClone(tickets.tickets);
    this.requests = [];
    this.effects = [];
    this._effectSeq = 0;
  }

  issueServerToken(scopes = ['tickets:read', 'tickets:write']) {
    const result = this.as.token({
      grant_type: 'client_credentials',
      client_id: this.client.id,
      client_secret: this.client.secret,
      resource: this.resource,
      scope: scopes.join(' '),
    });
    if (result.error) throw new OAuthError(result.error, result.error_description);
    return result.access_token;
  }

  effectCount() {
    return this.effects.length;
  }

  _authorize(token, requiredScope) {
    let presented = null;
    try {
      presented = decodeToken(token);
    } catch {
      presented = null;
    }
    const verified = this.strict
      ? this.as.verifyAccessToken(token, { resource: this.resource, now: this.clock.now() })
      : this.as.verifyAccessToken(token, { resource: this.resource, skipAudience: true, now: this.clock.now() });
    const presentedInfo = presented
      ? {
          presentedSubject: presented.sub,
          presentedActor: presented.act ?? presented.client_id,
          presentedAudience: presented.aud,
          presentedJti: presented.jti,
        }
      : { presentedSubject: null, presentedActor: null, presentedAudience: null, presentedJti: null };
    if (!verified.ok) {
      this.audit.record({
        source: 'downstream',
        event: 'downstream.rejected',
        ...presentedInfo,
        operation: requiredScope,
        reason: verified.reason,
        expectedAudience: this.resource,
        strictAudienceCheck: this.strict,
      });
      return { ok: false, status: verified.status, error: verified.error, reason: verified.reason, claims: verified.claims ?? presented };
    }
    const scopes = scopesOf(verified.claims);
    if (!scopes.includes(requiredScope)) {
      this.audit.record({
        source: 'downstream',
        event: 'downstream.rejected',
        ...presentedInfo,
        operation: requiredScope,
        reason: 'insufficient_scope',
        expectedAudience: this.resource,
        strictAudienceCheck: this.strict,
      });
      return { ok: false, status: 403, error: 'insufficient_scope', reason: 'insufficient_scope', claims: verified.claims };
    }
    return { ok: true, claims: verified.claims, presentedInfo };
  }

  _call({ token, operation, requiredScope, fn }) {
    const auth = this._authorize(token, requiredScope);
    const request = {
      operation,
      requiredScope,
      token,
      accepted: auth.ok,
      presentedAudience: auth.presentedInfo?.presentedAudience ?? null,
      presentedJti: auth.presentedInfo?.presentedJti ?? null,
      reason: auth.reason ?? null,
      at: this.clock.now(),
    };
    this.requests.push(request);
    if (!auth.ok) return { ok: false, status: auth.status, error: auth.error, reason: auth.reason };
    this.audit.record({
      source: 'downstream',
      event: 'downstream.request',
      operation,
      subject: auth.claims.sub,
      actor: auth.claims.act ?? auth.claims.client_id,
      tokenJti: auth.claims.jti,
      audience: auth.claims.aud,
      strictAudienceCheck: this.strict,
    });
    const body = fn();
    if (body === null || body === undefined) return { ok: false, status: 404, error: 'not_found' };
    return { ok: true, status: 200, body };
  }

  getTicket({ token, ticketId }) {
    return this._call({
      token,
      operation: 'tickets.get',
      requiredScope: 'tickets:read',
      fn: () => (this.tickets[ticketId] ? structuredClone(this.tickets[ticketId]) : null),
    });
  }

  listTickets({ token }) {
    return this._call({
      token,
      operation: 'tickets.list',
      requiredScope: 'tickets:read',
      fn: () => Object.values(this.tickets).map((t) => structuredClone(t)),
    });
  }

  updateTicket({ token, ticketId, priority, note }) {
    return this._call({
      token,
      operation: 'tickets.update',
      requiredScope: 'tickets:write',
      fn: () => {
        const ticket = this.tickets[ticketId];
        if (!ticket) return null;
        ticket.priority = priority;
        ticket.version += 1;
        if (note) ticket.comments.push(`[simulated] ${note}`);
        const effect = {
          effect_id: `eff-${++this._effectSeq}`,
          ticket_id: ticketId,
          priority,
          version: ticket.version,
          at: this.clock.now(),
        };
        this.effects.push(effect);
        return { ...structuredClone(ticket), effect_id: effect.effect_id };
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Simulated OAuth client (used by the host). Implements discovery, PKCE S256,
// resource indicators and the RFC 8693-style delegation exchange.
// ---------------------------------------------------------------------------

export class McpOAuthClient {
  constructor({ as, clock, audit, fixture = identityFixture, subject = 'user:alice' }) {
    this.as = as;
    this.clock = clock;
    this.audit = audit;
    this.fixture = fixture;
    this.subject = subject;
    this.discovery = null;
    this.lastPkce = null;
    this.lastAuthorization = null;
  }

  /** Parse 401 WWW-Authenticate, fetch RFC 9728 + RFC 8414 metadata, require PKCE S256. */
  discoverFromChallenge(wwwAuthenticate) {
    const parsed = parseWWWAuthenticate(wwwAuthenticate);
    if (!parsed.scheme || parsed.scheme.toLowerCase() !== 'bearer') {
      throw new OAuthError('invalid_challenge', 'expected a Bearer WWW-Authenticate challenge');
    }
    let resourceMetadataUrl = parsed.params.resource_metadata;
    if (!resourceMetadataUrl) {
      const u = new URL(this.fixture.resource);
      resourceMetadataUrl = `${u.origin}/.well-known/oauth-protected-resource${u.pathname === '/' ? '' : u.pathname}`;
    }
    const prm = this.as.fetchWellKnown(resourceMetadataUrl);
    if (!prm) throw new OAuthError('invalid_metadata', 'protected resource metadata was not found');
    if (prm.resource !== this.fixture.resource) {
      throw new OAuthError('resource_mismatch', `protected resource metadata is for ${prm.resource}, not ${this.fixture.resource}`);
    }
    const asIssuer = prm.authorization_servers?.[0];
    if (!asIssuer) throw new OAuthError('invalid_metadata', 'protected resource metadata has no authorization_servers entry');
    const asMetadataUrl = `${asIssuer}/.well-known/oauth-authorization-server`;
    const asm = this.as.fetchWellKnown(asMetadataUrl);
    if (!asm || asm.issuer !== asIssuer) throw new OAuthError('invalid_metadata', 'authorization server metadata is missing or issuer mismatch');
    if (!Array.isArray(asm.code_challenge_methods_supported) || !asm.code_challenge_methods_supported.includes('S256')) {
      throw new OAuthError('pkce_not_supported', 'authorization server does not advertise PKCE S256; refusing to proceed');
    }
    this.discovery = {
      resourceMetadataUrl,
      resource: prm.resource,
      authorizationServer: asIssuer,
      asMetadataUrl,
      authorizationEndpoint: asm.authorization_endpoint,
      tokenEndpoint: asm.token_endpoint,
      pkce: asm.code_challenge_methods_supported,
      scopesSupported: prm.scopes_supported,
    };
    this.audit.record({
      source: 'oauth',
      event: 'oauth.discovery',
      subject: this.subject,
      actor: this.fixture.clientId,
      resource: prm.resource,
      authorizationServer: asIssuer,
      resourceMetadataUrl,
      pkce: 'S256',
    });
    return this.discovery;
  }

  authorize({ scopes, consent = true, codeChallenge = null }) {
    if (!this.discovery) throw new OAuthError('discovery_required', 'call discoverFromChallenge first');
    const verifier = this.fixture.pkce.codeVerifier;
    const challenge = codeChallenge ?? pkceChallenge(verifier);
    const state = this.fixture.pkce.state;
    this.lastPkce = { verifier, challenge, method: 'S256' };
    const result = this.as.authorize({
      client_id: this.fixture.clientId,
      redirect_uri: this.fixture.redirectUri,
      response_type: 'code',
      resource: this.discovery.resource,
      scope: scopes.join(' '),
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      subject: this.subject,
      consent,
    });
    if (result.error) throw new OAuthError(result.error, result.error_description);
    if (result.state !== state) throw new OAuthError('state_mismatch', 'authorization response state does not match the request');
    this.lastAuthorization = { code: result.code, scopes, verifier, state };
    this.audit.record({
      source: 'oauth',
      event: 'oauth.authorization_completed',
      subject: this.subject,
      actor: this.fixture.clientId,
      resource: this.discovery.resource,
      scopes,
      pkce: 'S256',
      stateChecked: true,
    });
    return result.code;
  }

  exchangeCode({ code, scopes, codeVerifier = null }) {
    if (!this.discovery) throw new OAuthError('discovery_required', 'call discoverFromChallenge first');
    const verifier = codeVerifier ?? this.lastPkce?.verifier;
    const result = this.as.token({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      client_id: this.fixture.clientId,
      redirect_uri: this.fixture.redirectUri,
      resource: this.discovery.resource,
    });
    if (result.error) throw new OAuthError(result.error, result.error_description);
    return this._tokenSet(result, { scopes });
  }

  /** Full simulated authorization-code + PKCE flow; returns a token set. */
  getToken({ scopes, consent = true }) {
    if (!this.discovery) throw new OAuthError('discovery_required', 'call discoverFromChallenge first');
    const code = this.authorize({ scopes, consent });
    const tokenSet = this.exchangeCode({ code, scopes });
    this.audit.record({
      source: 'oauth',
      event: 'oauth.token_acquired',
      subject: tokenSet.claims.sub,
      actor: tokenSet.claims.act ?? tokenSet.claims.client_id,
      clientId: tokenSet.claims.client_id,
      audience: tokenSet.claims.aud,
      scopes: tokenSet.scopes,
      jti: tokenSet.claims.jti,
    });
    return tokenSet;
  }

  /** RFC 8693-style on-behalf-of exchange: subject token -> actor token, downscoped, same audience. */
  delegate({ subjectToken, actor, scopes }) {
    const result = this.as.token({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: subjectToken,
      actor,
      resource: this.discovery.resource,
      scope: scopes.join(' '),
    });
    if (result.error) throw new OAuthError(result.error, result.error_description);
    const tokenSet = this._tokenSet(result, { scopes });
    this.audit.record({
      source: 'oauth',
      event: 'oauth.delegation_completed',
      subject: tokenSet.claims.sub,
      actor: tokenSet.claims.act,
      clientId: tokenSet.claims.client_id,
      audience: tokenSet.claims.aud,
      scopes: tokenSet.scopes,
      jti: tokenSet.claims.jti,
    });
    return tokenSet;
  }

  _tokenSet(result, { scopes }) {
    const claims = decodeToken(result.access_token);
    return {
      accessToken: result.access_token,
      tokenType: result.token_type,
      scope: result.scope,
      scopes: result.scope ? result.scope.split(' ') : scopes,
      expiresIn: result.expires_in,
      claims,
      tokenJti: claims.jti,
      audience: claims.aud,
      subject: claims.sub,
      actor: claims.act ?? claims.client_id,
    };
  }
}

/** Find a supported file URI inside a workspace boundary (shared by strict/broken tools). */
export function resolveWorkspaceFile(workspace, uri, allowedRoots) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    return { ok: false, reason: 'invalid_uri' };
  }
  if (parsed.protocol !== 'file:') return { ok: false, reason: 'unsupported_scheme' };
  // Decode percent-encoded segments, normalize '.' and '..' segments, then rebuild.
  let pathname;
  try {
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    return { ok: false, reason: 'invalid_encoding' };
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return { ok: false, reason: 'invalid_path' };
  const segments = [];
  for (const part of pathname.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  const normalizedPath = `/${segments.join('/')}`;
  const normalized = `file://${normalizedPath}`;
  let inside = false;
  for (const root of allowedRoots) {
    let rootPath = '/';
    try {
      rootPath = decodeURIComponent(new URL(root).pathname);
    } catch {
      continue;
    }
    const rootNormalized = rootPath.length > 1 && rootPath.endsWith('/') ? rootPath.slice(0, -1) : rootPath;
    const insideRoot = rootNormalized === '/' ? normalizedPath.startsWith('/') : normalizedPath === rootNormalized || normalizedPath.startsWith(`${rootNormalized}/`);
    if (insideRoot) {
      inside = true;
      break;
    }
  }
  if (!inside) return { ok: false, reason: 'outside_allowed_root', normalized };
  const content = workspace.files[normalized];
  if (content === undefined) return { ok: false, reason: 'not_found', normalized };
  return { ok: true, normalized, content };
}

export { bearerToken, scopesOf, ALLOWED_RESOURCES, workspaceFixture, validateSchema };
