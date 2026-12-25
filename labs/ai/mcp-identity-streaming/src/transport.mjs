// Simulated Streamable HTTP transport (MCP 2025-06-18) plus a fault-injecting
// client link. There is no socket or HTTP library here: POST/GET/DELETE are
// in-process calls that model the wire semantics deterministically so reconnect,
// replay, duplicate delivery and session expiry can be tested without real time
// or network flakiness. Requests and responses use plain JSON-RPC messages.
//
// Modeled wire semantics:
//  - single MCP endpoint: POST carries one JSON-RPC message, GET resumes an SSE
//    stream via Last-Event-ID (non-resume GET returns 405 in this lab), DELETE ends
//    a session
//  - POST response is either one application/json object or a text/event-stream
//    whose events carry per-stream IDs; notifications/responses get 202
//  - Mcp-Session-Id is issued on initialize and required on later requests
//  - MCP-Protocol-Version header is required on later requests and must match the
//    negotiated session version
//  - Origin header is validated on every request
//  - every request carries Authorization: Bearer; sessions are never authentication
//  - event IDs are unique across the session and encode their stream id so a GET
//    with Last-Event-ID resumes only that stream (and replays only after the cursor)
//  - a broken `replayFromStart` option replays already-seen events (negative control)

import {
  b64url,
  bearerToken,
  ConnectionDropped,
  ErrorCodes,
  isJsonRpcNotification,
  isJsonRpcRequest,
  isJsonRpcResponse,
  rpcError,
  rpcResult,
  SessionTerminatedError,
  sha256Hex,
} from './util.mjs';
import { identityFixture } from './fixtures.mjs';

/** Minimal async queue that acknowledges an item when the consumer asks for the next item. */
export class AsyncQueue {
  constructor(onDeliver = null) {
    this.items = [];
    this.waiters = [];
    this.closed = false;
    this.onDeliver = onDeliver;
    this.pendingAck = null;
  }

  _ackPrevious() {
    if (this.pendingAck === null) return;
    const item = this.pendingAck;
    this.pendingAck = null;
    if (this.onDeliver) this.onDeliver(item);
  }

  push(item) {
    if (this.closed) return;
    if (this.waiters.length > 0) {
      const resolve = this.waiters.shift();
      this.pendingAck = item;
      resolve({ value: item, done: false });
      return;
    }
    this.items.push(item);
  }

  close() {
    this.closed = true;
    while (this.waiters.length > 0) this.waiters.shift()({ value: undefined, done: true });
  }

  next() {
    // Acknowledge the previously delivered item only after the consumer has finished
    // handling it and asks for more. This models backpressure and makes cancellation
    // races deterministic: a client's cancellation POST lands before the server resumes.
    this._ackPrevious();
    if (this.items.length > 0) {
      const item = this.items.shift();
      this.pendingAck = item;
      return Promise.resolve({ value: item, done: false });
    }
    if (this.closed) return Promise.resolve({ value: undefined, done: true });
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  [Symbol.asyncIterator]() {
    return this;
  }
}

function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined && value !== null) out[String(key).toLowerCase()] = value;
  }
  return out;
}

export class McpEndpoint {
  constructor({ server, as, clock, audit, fixture = identityFixture, config = {} }) {
    this.server = server;
    this.as = as;
    this.clock = clock;
    this.audit = audit;
    this.fixture = fixture;
    this.config = {
      originAllowlist: [fixture.hostOrigin],
      requireOrigin: true,
      replayFromStart: false,
      ...config,
    };
    this.resource = fixture.resource;
    this.sessions = new Map();
    this.log = [];
    this._sessionSeq = 0;
  }

  sessionRef(sessionId) {
    return sessionId ? sha256Hex(String(sessionId)).slice(0, 10) : null;
  }

  _log(entry) {
    this.log.push({ seq: this.log.length + 1, at: this.clock.now(), ...entry });
  }

  _finish(entry, response) {
    this._log({ ...entry, status: response.status });
    return response;
  }

  _challenge({ error = 'invalid_token', errorDescription = '', scopes = null } = {}) {
    const parts = [];
    if (error) parts.push(`error="${error}"`);
    if (scopes && scopes.length > 0) parts.push(`scope="${scopes.join(' ')}"`);
    parts.push(`resource_metadata="${this.fixture.resourceMetadataUrl}"`);
    if (errorDescription) parts.push(`error_description="${String(errorDescription).replace(/"/g, "'")}"`);
    return `Bearer ${parts.join(', ')}`;
  }

  _checkOrigin(headers, entry) {
    if (this.config.requireOrigin === false) return null;
    if (!headers.origin || !this.config.originAllowlist.includes(headers.origin)) {
      this.audit.record({ source: 'endpoint', event: 'endpoint.origin_rejected', origin: headers.origin ?? null });
      return { status: 403, headers: {}, json: { error: 'forbidden_origin', message: 'Origin header is missing or not allowed' } };
    }
    return null;
  }

  _checkAuth(headers, entry) {
    const bearer = bearerToken(headers.authorization);
    if (!bearer) {
      this.audit.record({ source: 'endpoint', event: 'auth.rejected', reason: 'missing_token', origin: headers.origin ?? null });
      return {
        ok: false,
        response: {
          status: 401,
          headers: { 'www-authenticate': this._challenge({ error: null }) },
          json: { error: 'invalid_token', reason: 'missing_token' },
        },
      };
    }
    const skipAudience = Boolean(this.server.vulnerabilities?.skipAudienceCheck);
    const verified = this.as.verifyAccessToken(bearer, { resource: this.resource, skipAudience, now: this.clock.now() });
    if (!verified.ok) {
      const claims = verified.claims ?? null;
      this.audit.record({
        source: 'endpoint',
        event: 'auth.rejected',
        reason: verified.reason,
        subject: claims?.sub ?? null,
        actor: claims ? claims.act ?? claims.client_id : null,
        clientId: claims?.client_id ?? null,
        tokenJti: claims?.jti ?? null,
        presentedAudience: claims?.aud ?? null,
        expectedAudience: this.resource,
      });
      return {
        ok: false,
        response: {
          status: 401,
          headers: { 'www-authenticate': this._challenge({ error: 'invalid_token', errorDescription: verified.reason }) },
          json: { error: 'invalid_token', reason: verified.reason },
        },
      };
    }
    entry.authJti = verified.claims.jti;
    entry.subject = verified.claims.sub;
    entry.actor = verified.claims.act ?? verified.claims.client_id;
    this.audit.record({
      source: 'endpoint',
      event: 'auth.verified',
      subject: verified.claims.sub,
      actor: verified.claims.act ?? verified.claims.client_id,
      clientId: verified.claims.client_id,
      tokenJti: verified.claims.jti,
      audience: verified.claims.aud,
      audienceChecked: !skipAudience,
    });
    if (skipAudience) {
      this.audit.record({
        source: 'endpoint',
        event: 'auth.audience_check_bypassed',
        subject: verified.claims.sub,
        actor: verified.claims.act ?? verified.claims.client_id,
        presentedAudience: verified.claims.aud,
        expectedAudience: this.resource,
      });
    }
    return { ok: true, claims: verified.claims, scopes: verified.scopes, token: bearer };
  }

  _checkSession(headers, entry, claims) {
    const sessionId = headers['mcp-session-id'];
    if (!sessionId) {
      this.audit.record({ source: 'endpoint', event: 'endpoint.session_missing', subject: claims.sub, actor: claims.act ?? claims.client_id });
      return { ok: false, response: { status: 400, headers: {}, json: { error: 'missing_session_header', message: 'Mcp-Session-Id header is required after initialize' } } };
    }
    entry.sessionRef = this.sessionRef(sessionId);
    const session = this.sessions.get(sessionId);
    if (!session || session.terminated) {
      this.audit.record({ source: 'endpoint', event: 'endpoint.session_not_found', sessionRef: entry.sessionRef, subject: claims.sub });
      return { ok: false, response: { status: 404, headers: {}, json: { error: 'session_not_found', message: 'session is unknown or terminated' } } };
    }
    // Session is NOT authentication: the bearer token must still identify the same
    // subject/client that created the session (security best practices, 2025-06-18).
    if (claims.sub !== session.subject || claims.client_id !== session.clientId) {
      this.audit.record({
        source: 'endpoint',
        event: 'session.mismatch_rejected',
        sessionRef: entry.sessionRef,
        subject: claims.sub,
        actor: claims.act ?? claims.client_id,
        clientId: claims.client_id,
        sessionSubject: session.subject,
        sessionClientId: session.clientId,
      });
      return { ok: false, response: { status: 403, headers: {}, json: { error: 'session_subject_mismatch', message: 'token subject does not match the session owner' } } };
    }
    // Protocol version is carried on every post-initialize request (2025-06-18).
    const protocolVersion = headers['mcp-protocol-version'];
    if (!protocolVersion) {
      this.audit.record({ source: 'endpoint', event: 'endpoint.protocol_version_rejected', reason: 'missing', sessionRef: entry.sessionRef });
      return { ok: false, response: { status: 400, headers: {}, json: { error: 'missing_protocol_version', message: 'MCP-Protocol-Version header is required after initialize' } } };
    }
    if (!this.server.config.supportedVersions.includes(protocolVersion)) {
      this.audit.record({ source: 'endpoint', event: 'endpoint.protocol_version_rejected', reason: 'unsupported', value: protocolVersion, sessionRef: entry.sessionRef });
      return { ok: false, response: { status: 400, headers: {}, json: { error: 'unsupported_protocol_version', message: `server does not support ${protocolVersion}` } } };
    }
    if (protocolVersion !== session.protocolVersion) {
      this.audit.record({ source: 'endpoint', event: 'endpoint.protocol_version_rejected', reason: 'mismatch', value: protocolVersion, negotiated: session.protocolVersion, sessionRef: entry.sessionRef });
      return { ok: false, response: { status: 400, headers: {}, json: { error: 'protocol_version_mismatch', message: 'MCP-Protocol-Version does not match the negotiated session version' } } };
    }
    return { ok: true, session };
  }

  _newSession(claims) {
    const seq = ++this._sessionSeq;
    const id = `sess-${sha256Hex(`${claims.sub}|${claims.client_id}|${seq}|simulated-session-seed`).slice(0, 20)}`;
    const session = {
      id,
      ref: this.sessionRef(id),
      subject: claims.sub,
      actor: claims.act ?? claims.client_id,
      clientId: claims.client_id,
      tenant: claims.tenant ?? null,
      protocolVersion: null,
      clientCapabilities: {},
      initialized: false,
      terminated: false,
      serverRequestSeq: 0,
      pendingServerRequests: new Map(),
      activeRequests: new Map(),
      streams: new Map(),
      streamSeq: 0,
    };
    this.sessions.set(id, session);
    this.audit.record({
      source: 'endpoint',
      event: 'session.created',
      sessionRef: session.ref,
      subject: session.subject,
      actor: session.actor,
      clientId: session.clientId,
    });
    return session;
  }

  _newStream(session) {
    const id = `s${++session.streamSeq}`;
    const stream = {
      id,
      events: [],
      nextSeq: 1,
      deliveredIds: new Set(),
      waiters: new Map(),
      queue: null,
      done: false,
    };
    session.streams.set(id, stream);
    return stream;
  }

  _ackEvent(stream, event) {
    stream.deliveredIds.add(event.id);
    const waiter = stream.waiters.get(event.id);
    if (waiter) {
      stream.waiters.delete(event.id);
      waiter(true);
    }
  }

  _queueFor(session, stream) {
    return new AsyncQueue((event) => this._ackEvent(stream, event));
  }

  _emitFor(session, stream) {
    return (data) => {
      if (stream.done) return Promise.resolve(false);
      const seq = stream.nextSeq++;
      const id = `${stream.id}-${String(seq).padStart(4, '0')}`;
      const event = { id, data };
      stream.events.push(event);
      const delivery = new Promise((resolve) => {
        stream.waiters.set(id, resolve);
      });
      if (stream.queue && !stream.queue.closed) stream.queue.push(event);
      return delivery;
    };
  }

  async post({ headers = {}, body } = {}) {
    const h = normalizeHeaders(headers);
    const entry = {
      method: 'POST',
      origin: h.origin ?? null,
      hasAuthorization: Boolean(h.authorization),
      sessionRef: null,
      protocolVersion: h['mcp-protocol-version'] ?? null,
      lastEventId: h['last-event-id'] ?? null,
      messageMethod: body && typeof body === 'object' && !Array.isArray(body) ? body.method ?? (isJsonRpcResponse(body) ? 'response' : 'unknown') : 'parse',
      authJti: null,
      subject: null,
      actor: null,
    };
    const originRejected = this._checkOrigin(h, entry);
    if (originRejected) return this._finish(entry, originRejected);

    let message = body;
    if (typeof message === 'string') {
      try {
        message = JSON.parse(message);
      } catch {
        return this._finish(entry, { status: 400, headers: {}, json: rpcError(null, ErrorCodes.parseError, 'Parse error: body is not valid JSON') });
      }
    }
    if (Array.isArray(message)) {
      return this._finish(entry, { status: 400, headers: {}, json: rpcError(null, ErrorCodes.invalidRequest, 'JSON-RPC batching is not supported (removed in MCP 2025-06-18)') });
    }
    if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
      return this._finish(entry, { status: 400, headers: {}, json: rpcError(null, ErrorCodes.invalidRequest, 'Invalid JSON-RPC 2.0 message') });
    }
    entry.messageMethod = message.method ?? (isJsonRpcResponse(message) ? 'response' : 'unknown');

    const auth = this._checkAuth(h, entry);
    if (!auth.ok) return this._finish(entry, auth.response);
    const { claims } = auth;

    // ---- initialize: the only request that does not require a session ------
    if (message.method === 'initialize') {
      if (!('id' in message)) {
        return this._finish(entry, { status: 400, headers: {}, json: rpcError(null, ErrorCodes.invalidRequest, 'initialize must be a JSON-RPC request') });
      }
      const session = this._newSession(claims);
      try {
        const result = this.server.handleInitialize(session, message.params);
        this._log({ ...entry, sessionRef: session.ref, status: 200 });
        return { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': session.id }, json: rpcResult(message.id, result) };
      } catch (error) {
        session.terminated = true;
        if (error && error.name === 'RpcError') {
          return this._finish(entry, { status: 200, headers: {}, json: rpcError(message.id, error.code, error.message, error.data) });
        }
        throw error;
      }
    }

    // ---- all other messages require an existing, matching session ----------
    const sessionCheck = this._checkSession(h, entry, claims);
    if (!sessionCheck.ok) return this._finish(entry, sessionCheck.response);
    const { session } = sessionCheck;

    // JSON-RPC response from client (answer to a server-initiated request): 202.
    if (isJsonRpcResponse(message)) {
      this.server.handleClientResponse(session, message);
      return this._finish(entry, { status: 202, headers: {} });
    }

    // JSON-RPC notification (e.g. notifications/initialized, notifications/cancelled): 202.
    if (isJsonRpcNotification(message)) {
      this.server.handleNotification(session, message);
      return this._finish(entry, { status: 202, headers: {} });
    }

    if (!isJsonRpcRequest(message)) {
      return this._finish(entry, { status: 400, headers: {}, json: rpcError(message.id ?? null, ErrorCodes.invalidRequest, 'Invalid JSON-RPC request') });
    }

    // Preflight: tool scope check decides 403 + WWW-Authenticate before any stream exists.
    let plan;
    try {
      plan = this.server.preflight(session, message, claims);
    } catch (error) {
      if (error && error.name === 'AuthChallengeError') {
        this.audit.record({
          source: 'endpoint',
          event: 'auth.insufficient_scope',
          subject: claims.sub,
          actor: claims.act ?? claims.client_id,
          clientId: claims.client_id,
          tool: message.params?.name ?? null,
          requiredScopes: error.requiredScopes,
          grantedScopes: error.grantedScopes,
          missingScopes: error.missingScopes,
        });
        return this._finish(entry, {
          status: 403,
          headers: { 'www-authenticate': this._challenge({ error: 'insufficient_scope', errorDescription: error.errorDescription, scopes: error.requiredScopes }) },
          json: rpcError(message.id, ErrorCodes.insufficientScope, 'insufficient_scope', {
            requiredScopes: error.requiredScopes,
            grantedScopes: error.grantedScopes,
            missingScopes: error.missingScopes,
          }),
        });
      }
      throw error;
    }

    const context = {
      claims,
      inboundToken: auth.token,
      session,
    };

    if (plan.mode === 'json') {
      try {
        const result = await this.server.handleRequest(session, message, context);
        this._log({ ...entry, sessionRef: session.ref, status: 200 });
        return { status: 200, headers: { 'content-type': 'application/json' }, json: rpcResult(message.id, result === undefined ? null : result) };
      } catch (error) {
        if (error && error.name === 'RpcError') {
          return this._finish(entry, { status: 200, headers: { 'content-type': 'application/json' }, json: rpcError(message.id, error.code, error.message, error.data) });
        }
        if (error instanceof SessionTerminatedError || error instanceof ConnectionDropped) {
          return this._finish(entry, { status: 404, headers: {}, json: { error: 'session_not_found' } });
        }
        this.audit.record({ source: 'endpoint', event: 'endpoint.internal_error', subject: claims.sub, actor: claims.act ?? claims.client_id, message: String(error?.message ?? error) });
        return this._finish(entry, { status: 500, headers: { 'content-type': 'application/json' }, json: rpcError(message.id, ErrorCodes.internalError, 'Internal error') });
      }
    }

    // SSE response stream. The final response is sent on this stream; server-initiated
    // requests/notifications may precede it (2025-06-18 Streamable HTTP).
    const stream = this._newStream(session);
    const queue = this._queueFor(session, stream);
    stream.queue = queue;
    const emit = this._emitFor(session, stream);
    void (async () => {
      try {
        const result = await this.server.handleRequest(session, message, { ...context, stream, emit });
        if (result !== undefined) await emit(rpcResult(message.id, result));
      } catch (error) {
        if (error && error.name === 'RpcError') {
          await emit(rpcError(message.id, error.code, error.message, error.data));
        } else if (error instanceof SessionTerminatedError || error.name === 'CancelledError') {
          // Cancelled requests get no response; terminated sessions have nowhere to send one.
        } else if (error instanceof ConnectionDropped) {
          // Simulated break; no response.
        } else {
          this.audit.record({ source: 'endpoint', event: 'endpoint.internal_error', subject: claims.sub, actor: claims.act ?? claims.client_id, message: String(error?.message ?? error) });
          await emit(rpcError(message.id, ErrorCodes.internalError, 'Internal error'));
        }
      } finally {
        stream.done = true;
        if (stream.queue) stream.queue.close();
      }
    })();
    this._log({ ...entry, sessionRef: session.ref, status: 200 });
    return { status: 200, headers: { 'content-type': 'text/event-stream' }, stream: queue };
  }

  async get({ headers = {} } = {}) {
    const h = normalizeHeaders(headers);
    const entry = {
      method: 'GET',
      origin: h.origin ?? null,
      hasAuthorization: Boolean(h.authorization),
      sessionRef: null,
      protocolVersion: h['mcp-protocol-version'] ?? null,
      lastEventId: h['last-event-id'] ?? null,
      messageMethod: 'sse-resume',
      authJti: null,
      subject: null,
      actor: null,
    };
    const originRejected = this._checkOrigin(h, entry);
    if (originRejected) return this._finish(entry, originRejected);
    const auth = this._checkAuth(h, entry);
    if (!auth.ok) return this._finish(entry, auth.response);
    const sessionCheck = this._checkSession(h, entry, auth.claims);
    if (!sessionCheck.ok) return this._finish(entry, sessionCheck.response);
    const { session } = sessionCheck;
    if (!String(h.accept ?? '').includes('text/event-stream')) {
      return this._finish(entry, { status: 406, headers: {}, json: { error: 'not_acceptable', message: 'Accept: text/event-stream is required' } });
    }
    const lastEventId = h['last-event-id'];
    if (!lastEventId) {
      // This lab's server only exposes GET for resumption, so a listener GET is 405.
      return this._finish(entry, { status: 405, headers: { allow: 'POST' }, json: { error: 'get_listener_not_supported', message: 'this server only accepts GET with Last-Event-ID to resume a broken SSE stream' } });
    }
    const match = /^(s\d+)-\d+$/.exec(lastEventId);
    const stream = match ? session.streams.get(match[1]) : null;
    if (!stream) {
      return this._finish(entry, { status: 400, headers: {}, json: { error: 'unknown_last_event_id', message: `no stream for Last-Event-ID ${lastEventId}` } });
    }
    const index = stream.events.findIndex((e) => e.id === lastEventId);
    if (index < 0) {
      return this._finish(entry, { status: 400, headers: {}, json: { error: 'unknown_last_event_id', message: `event ${lastEventId} is not in the stream log` } });
    }
    // Resume only the stream identified by the event id; by default replay only
    // events after the cursor. `replayFromStart` is a deliberately broken option.
    // Receiving Last-Event-ID is proof the client consumed that event, so acknowledge
    // everything up to it; this lets the server continue emitting new events, which
    // then arrive live on the resumed queue.
    for (const event of stream.events.slice(0, index + 1)) this._ackEvent(stream, event);
    const replay = this.config.replayFromStart ? stream.events : stream.events.slice(index + 1);
    if (stream.queue) stream.queue.close();
    const queue = this._queueFor(session, stream);
    stream.queue = queue;
    for (const event of replay) queue.push(event);
    if (stream.done) queue.close();
    this.audit.record({
      source: 'endpoint',
      event: 'stream.resumed',
      sessionRef: session.ref,
      subject: auth.claims.sub,
      actor: auth.claims.act ?? auth.claims.client_id,
      streamId: stream.id,
      lastEventId,
      replayed: replay.length,
      replayFromStart: Boolean(this.config.replayFromStart),
    });
    this._log({ ...entry, sessionRef: session.ref, status: 200 });
    return { status: 200, headers: { 'content-type': 'text/event-stream' }, stream: queue };
  }

  async delete({ headers = {} } = {}) {
    const h = normalizeHeaders(headers);
    const entry = {
      method: 'DELETE',
      origin: h.origin ?? null,
      hasAuthorization: Boolean(h.authorization),
      sessionRef: null,
      protocolVersion: h['mcp-protocol-version'] ?? null,
      lastEventId: null,
      messageMethod: 'session-delete',
      authJti: null,
      subject: null,
      actor: null,
    };
    const originRejected = this._checkOrigin(h, entry);
    if (originRejected) return this._finish(entry, originRejected);
    const auth = this._checkAuth(h, entry);
    if (!auth.ok) return this._finish(entry, auth.response);
    const sessionCheck = this._checkSession(h, entry, auth.claims);
    if (!sessionCheck.ok) return this._finish(entry, sessionCheck.response);
    this.terminateSession(sessionCheck.session.id, 'client_delete');
    return this._finish(entry, { status: 204, headers: {} });
  }

  terminateSession(sessionId, reason = 'terminated') {
    const session = this.sessions.get(sessionId);
    if (!session || session.terminated) return false;
    session.terminated = true;
    for (const stream of session.streams.values()) {
      stream.done = true;
      if (stream.queue) stream.queue.close();
      for (const resolve of stream.waiters.values()) resolve(false);
      stream.waiters.clear();
    }
    for (const pending of session.pendingServerRequests.values()) {
      pending.resolve({ error: { code: ErrorCodes.internalError, message: 'session terminated' } });
    }
    session.pendingServerRequests.clear();
    for (const active of session.activeRequests.values()) {
      active.aborted = true;
      active.reason = reason;
    }
    this.audit.record({
      source: 'endpoint',
      event: 'session.terminated',
      sessionRef: session.ref,
      subject: session.subject,
      actor: session.actor,
      reason,
    });
    return true;
  }
}

// ---------------------------------------------------------------------------
// Fault-injecting client-side link. Faults are one-shot and deterministic:
//  - dropAfterEvents: throw ConnectionDropped after N events on a stream
//  - duplicateEventOrdinal: yield the N-th event twice (same event id)
//  - duplicateFinalResponse: 'same-id' | 'new-id' re-yield the final response
//  - replayOverlap: resume from the previous event id so the server replays an
//    already-delivered event (client must dedupe)
//  - expireSessionOnResume: terminate the session and return 404 on the resume GET
// ---------------------------------------------------------------------------

export class SimulatedHttpLink {
  constructor(endpoint, { faults = {} } = {}) {
    this.endpoint = endpoint;
    this.faults = { ...faults };
    this.faultState = { dropped: false, dupEvent: false, dupFinal: false, overlap: false, expire: false };
    this.lastEventId = null;
    this.prevEventId = null;
  }

  _shouldWrapStream() {
    return this.faults.dropAfterEvents !== undefined || this.faults.duplicateEventOrdinal !== undefined || Boolean(this.faults.duplicateFinalResponse);
  }

  _wrapStream(inner) {
    const self = this;
    async function* generator() {
      let ordinal = 0;
      for await (const event of inner) {
        ordinal += 1;
        const previous = self.lastEventId;
        self.lastEventId = event.id;
        self.prevEventId = previous;
        yield event;
        if (self.faults.duplicateEventOrdinal === ordinal && !self.faultState.dupEvent) {
          self.faultState.dupEvent = true;
          yield event;
        }
        if (isJsonRpcResponse(event.data) && self.faults.duplicateFinalResponse && !self.faultState.dupFinal) {
          self.faultState.dupFinal = true;
          if (self.faults.duplicateFinalResponse === 'new-id') yield { ...event, id: `${event.id}-dup` };
          else yield { ...event };
        }
        if (self.faults.dropAfterEvents !== undefined && ordinal === self.faults.dropAfterEvents && !self.faultState.dropped) {
          self.faultState.dropped = true;
          throw new ConnectionDropped(`simulated SSE drop after ${ordinal} event(s)`);
        }
      }
    }
    return generator();
  }

  async post({ headers = {}, body } = {}) {
    const response = await this.endpoint.post({ headers, body });
    if (response.stream && this._shouldWrapStream()) {
      return { ...response, stream: this._wrapStream(response.stream) };
    }
    return response;
  }

  async get({ headers = {} } = {}) {
    if (this.faults.expireSessionOnResume && !this.faultState.expire) {
      this.faultState.expire = true;
      this.endpoint.terminateSession(headers['mcp-session-id'], 'simulated_session_expiry');
      return { status: 404, headers: {}, json: { error: 'session_not_found', message: 'simulated session expiry on resume' } };
    }
    let effective = { ...headers };
    if (this.faults.replayOverlap && !this.faultState.overlap && this.prevEventId) {
      this.faultState.overlap = true;
      effective = { ...effective, 'last-event-id': this.prevEventId };
    }
    const response = await this.endpoint.get({ headers: effective });
    if (response.stream && this._shouldWrapStream()) {
      return { ...response, stream: this._wrapStream(response.stream) };
    }
    return response;
  }

  async delete({ headers = {} } = {}) {
    return this.endpoint.delete({ headers });
  }
}
