// Simulated MCP client (MCP 2025-06-18 Streamable HTTP). The client owns the
// protocol conversation: initialize, tools/list, tools/call, progress handling,
// server-request responses, cancellation, SSE reconnect via GET + Last-Event-ID,
// and duplicate-event/duplicate-response suppression. Authorization policy lives
// in the host (host.mjs); this client only carries the current bearer token and
// surfaces 401/403 HTTP challenges upward.

import {
  CLIENT_PROTOCOL_VERSIONS,
  ConnectionDropped,
  ErrorCodes,
  isJsonRpcNotification,
  isJsonRpcRequest,
  isJsonRpcResponse,
  McpHttpError,
  rpcError,
  rpcNotification,
  rpcRequest,
  rpcResult,
  RpcError,
  SessionExpiredError,
  TransportError,
  UnsupportedProtocolVersionError,
} from './util.mjs';

export const DEFAULT_CLIENT_INFO = { name: 'interview-ide-sim', title: 'Simulated Interview IDE', version: '1.0.0' };
export const DEFAULT_CLIENT_CAPABILITIES = { roots: { listChanged: false }, sampling: {}, elicitation: {} };
const MAX_RESUMES = 3;

export class McpClient {
  constructor({
    link,
    clock,
    audit = null,
    capabilities = DEFAULT_CLIENT_CAPABILITIES,
    clientInfo = DEFAULT_CLIENT_INFO,
    protocolVersions = CLIENT_PROTOCOL_VERSIONS,
    origin = 'http://localhost:3000',
  }) {
    this.link = link;
    this.clock = clock;
    this.audit = audit;
    this.capabilities = capabilities;
    this.clientInfo = clientInfo;
    this.protocolVersions = protocolVersions;
    this.origin = origin;
    this.token = null;
    this.sessionId = null;
    this.protocolVersion = null;
    this.serverCapabilities = null;
    this.serverInfo = null;
    this.instructions = null;
    this.initialized = false;
    this.requestSeq = 0;
    this.activeRequests = new Map();
    this.stats = {
      duplicateEventsIgnored: 0,
      duplicateResponsesIgnored: 0,
      lateResponsesIgnored: 0,
      unmatchedProgressIgnored: 0,
      unknownResponsesIgnored: 0,
      resumes: 0,
      cancellationsSent: 0,
      serverRequestsHandled: 0,
      serverResponsesPosted: 0,
      serverResponsePostFailures: 0,
    };
  }

  setToken(token) {
    this.token = token;
  }

  _headers({ accept = 'application/json, text/event-stream', extra = {} } = {}) {
    const headers = { accept, 'content-type': 'application/json', origin: this.origin };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    if (this.sessionId && this.protocolVersion) {
      headers['mcp-session-id'] = this.sessionId;
      headers['mcp-protocol-version'] = this.protocolVersion;
    }
    return { ...headers, ...extra };
  }

  _raiseHttpError(res, context) {
    if (res.status === 401 || res.status === 403) {
      throw new McpHttpError(res.status, {
        wwwAuthenticate: res.headers?.['www-authenticate'] ?? null,
        body: res.json ?? null,
        headers: res.headers ?? {},
        message: `${context} failed with HTTP ${res.status}`,
      });
    }
    if (res.status === 404) throw new SessionExpiredError(`${context} returned 404: session unknown or terminated`);
    throw new TransportError(`${context} failed with HTTP ${res.status}`, { status: res.status, body: res.json ?? null });
  }

  // ---- lifecycle ----------------------------------------------------------

  async initialize({ capabilities = this.capabilities, clientInfo = this.clientInfo } = {}) {
    const message = rpcRequest(++this.requestSeq, 'initialize', {
      protocolVersion: this.protocolVersions[0],
      capabilities,
      clientInfo,
    });
    const { response, sessionId } = await this._performRequest(message, { allowCancel: false });
    if (!response) throw new TransportError('initialize produced no response');
    if (response.error) throw new RpcError(response.error.code, response.error.message, response.error.data);
    const result = response.result;
    if (!result || typeof result.protocolVersion !== 'string') throw new TransportError('initialize result is missing protocolVersion');
    if (!this.protocolVersions.includes(result.protocolVersion)) {
      // Client does not support the version the server chose: disconnect per spec.
      if (sessionId) {
        try {
          await this.link.delete({
            headers: this._headers({ accept: 'application/json', extra: { 'mcp-session-id': sessionId, 'mcp-protocol-version': result.protocolVersion } }),
          });
        } catch {
          /* best-effort disconnect */
        }
      }
      throw new UnsupportedProtocolVersionError(result.protocolVersion, this.protocolVersions);
    }
    this.sessionId = sessionId;
    this.protocolVersion = result.protocolVersion;
    this.serverCapabilities = result.capabilities ?? {};
    this.serverInfo = result.serverInfo ?? null;
    this.instructions = result.instructions ?? null;
    // Complete the handshake with notifications/initialized (server replies 202, no body).
    const initNotification = rpcNotification('notifications/initialized');
    const ack = await this.link.post({ headers: this._headers(), body: initNotification });
    if (ack.status !== 202) {
      throw new TransportError(`notifications/initialized expected HTTP 202, got ${ack.status}`, { status: ack.status });
    }
    this.initialized = true;
    return {
      protocolVersion: this.protocolVersion,
      capabilities: this.serverCapabilities,
      serverInfo: this.serverInfo,
      instructions: this.instructions,
      sessionId: this.sessionId,
    };
  }

  async listTools() {
    const message = rpcRequest(++this.requestSeq, 'tools/list', {});
    const { response } = await this._performRequest(message, {});
    if (!response) throw new TransportError('tools/list produced no response');
    if (response.error) throw new RpcError(response.error.code, response.error.message, response.error.data);
    if (!Array.isArray(response.result?.tools)) throw new TransportError('tools/list result is missing tools[]');
    this.tools = response.result.tools;
    return this.tools;
  }

  async close() {
    if (!this.sessionId) return null;
    const res = await this.link.delete({ headers: this._headers() });
    this.sessionId = null;
    this.protocolVersion = null;
    this.initialized = false;
    return res.status;
  }

  // ---- tools/call ---------------------------------------------------------

  async callTool({
    name,
    arguments: args = {},
    progressToken = undefined,
    onProgress = null,
    onServerRequest = null,
    onNotification = null,
    idleTimeoutMs = undefined,
    maxDurationMs = undefined,
    dedupeEvents = true,
    dedupeResponses = true,
  } = {}) {
    const params = { name, arguments: args };
    if (progressToken !== undefined) params._meta = { progressToken };
    const message = rpcRequest(++this.requestSeq, 'tools/call', params);
    const { response, cancelled, state } = await this._performRequest(message, {
      progressToken,
      onProgress,
      onServerRequest,
      onNotification,
      idleTimeoutMs,
      maxDurationMs,
      dedupeEvents,
      dedupeResponses,
      allowCancel: true,
    });
    const meta = {
      requestId: message.id,
      progressToken: progressToken ?? null,
      progress: state.progress,
      cancelled,
      cancelReason: state.cancelReason,
      cancelledAtTick: state.cancelledAtTick,
      cancelPostStatus: state.cancelPostStatus,
      lateResponseIgnored: state.lateResponseIgnored,
      duplicateEventsIgnored: state.duplicateEventsIgnored ?? 0,
      duplicateResponsesIgnored: state.duplicateResponsesIgnored ?? 0,
      processedResponses: state.responseCount,
      resumes: state.resumes,
      resumedEvents: state.resumedEvents ?? 0,
    };
    if (cancelled) return { status: 'cancelled', meta };
    if (!response) return { status: 'error', error: { code: ErrorCodes.internalError, message: 'no response received' }, meta };
    if (response.error) return { status: 'error', error: response.error, meta };
    return { status: 'ok', result: response.result, meta };
  }

  /** Public cancellation helper. initialize MUST NOT be cancelled (MCP 2025-06-18). */
  async notifyCancelled(requestId, reason = 'manual_cancel') {
    const active = this.activeRequests.get(requestId);
    if (active?.method === 'initialize') throw new Error('initialize request MUST NOT be cancelled (MCP 2025-06-18)');
    const res = await this.link.post({ headers: this._headers(), body: rpcNotification('notifications/cancelled', { requestId, reason }) });
    if (res.status === 202) this.stats.cancellationsSent += 1;
    return res.status;
  }

  // ---- internal request/stream machinery ----------------------------------

  async _performRequest(message, opts = {}) {
    const state = {
      seenEventIds: new Set(),
      seenResponseIds: new Set(),
      lastEventId: null,
      progress: [],
      cancelled: false,
      cancelReason: null,
      cancelledAtTick: null,
      cancelPostStatus: null,
      finalResponse: null,
      lateResponseIgnored: false,
      duplicateEventsIgnored: 0,
      duplicateResponsesIgnored: 0,
      responseCount: 0,
      startTick: this.clock.now(),
      lastProgressAt: null,
      resumes: 0,
      resumedEvents: 0,
    };
    this.activeRequests.set(message.id, { method: message.method });
    try {
      const res = await this.link.post({ headers: this._headers(), body: message });
      if (res.status === 202) throw new TransportError(`server returned 202 for request ${message.method}; expected a response or stream`);
      if (res.status !== 200) this._raiseHttpError(res, message.method);
      const sessionId = res.headers?.['mcp-session-id'] ?? null;
      if (res.json !== undefined) {
        await this._handleServerMessage(res.json, message, opts, state);
        if (opts.allowCancel === false && state.cancelled) throw new Error('initialize request must not be cancelled');
        return { response: state.cancelled ? null : state.finalResponse, cancelled: state.cancelled, state, sessionId };
      }
      if (res.stream) {
        const finalResponse = await this._consumeStream(res.stream, message, opts, state);
        return { response: finalResponse, cancelled: state.cancelled, state, sessionId };
      }
      throw new TransportError('MCP endpoint returned neither JSON nor an SSE stream');
    } finally {
      this.activeRequests.delete(message.id);
    }
  }

  async _resume(message, state, opts) {
    if (state.resumes >= MAX_RESUMES) throw new TransportError('SSE reconnect budget exhausted');
    if (!state.lastEventId) throw new TransportError('connection dropped before any SSE event; cannot resume');
    state.resumes += 1;
    this.stats.resumes += 1;
    if (this.audit) {
      this.audit.record({ source: 'client', event: 'client.resume_requested', requestId: message.id, lastEventId: state.lastEventId, attempt: state.resumes });
    }
    const res = await this.link.get({
      headers: this._headers({ accept: 'text/event-stream', extra: { 'last-event-id': state.lastEventId } }),
    });
    if (res.status === 404) throw new SessionExpiredError('SSE resume returned 404: session terminated or expired');
    if (res.status !== 200 || !res.stream) this._raiseHttpError(res, 'SSE resume');
    return res.stream;
  }

  async _consumeStream(initialStream, message, opts, state) {
    let current = initialStream;
    while (true) {
      try {
        for await (const event of current) {
          if (event.id) {
            if (state.seenEventIds.has(event.id) && opts.dedupeEvents !== false) {
              state.duplicateEventsIgnored += 1;
              this.stats.duplicateEventsIgnored += 1;
              if (this.audit) this.audit.record({ source: 'client', event: 'client.duplicate_event_ignored', requestId: message.id, eventId: event.id });
              continue;
            }
            state.seenEventIds.add(event.id);
            state.lastEventId = event.id;
          }
          await this._handleServerMessage(event.data, message, opts, state);
        }
        // Stream closed.
        if (state.cancelled) return null;
        if (state.finalResponse) return state.finalResponse;
        // Server closed without a response: treat like a broken connection and resume.
        current = await this._resume(message, state, opts);
      } catch (error) {
        if (error instanceof ConnectionDropped) {
          if (state.cancelled) return null;
          if (state.finalResponse) return state.finalResponse;
          current = await this._resume(message, state, opts);
          continue;
        }
        throw error;
      }
    }
  }

  async _handleServerMessage(data, message, opts, state) {
    if (isJsonRpcResponse(data)) {
      if (data.id !== message.id) {
        this.stats.unknownResponsesIgnored += 1;
        return;
      }
      if (state.seenResponseIds.has(data.id) && opts.dedupeResponses !== false) {
        state.duplicateResponsesIgnored += 1;
        this.stats.duplicateResponsesIgnored += 1;
        if (this.audit) this.audit.record({ source: 'client', event: 'client.duplicate_response_ignored', requestId: message.id, jsonRpcId: data.id });
        return;
      }
      state.seenResponseIds.add(data.id);
      state.responseCount += 1;
      state.finalResponse = data;
      if (state.cancelled) {
        // Sender of a cancellation SHOULD ignore later responses for that request.
        state.lateResponseIgnored = true;
        this.stats.lateResponsesIgnored += 1;
        if (this.audit) this.audit.record({ source: 'client', event: 'client.late_response_ignored', requestId: message.id, jsonRpcId: data.id });
      }
      return;
    }

    if (isJsonRpcRequest(data)) {
      // Server-initiated request (roots/list, sampling/createMessage, elicitation/create).
      this.stats.serverRequestsHandled += 1;
      let outcome;
      try {
        outcome = opts.onServerRequest
          ? await opts.onServerRequest(data)
          : { error: { code: ErrorCodes.methodNotFound, message: `Client does not support ${data.method}` } };
      } catch {
        outcome = { error: { code: ErrorCodes.internalError, message: 'Client request handler failed' } };
      }
      let responseMessage;
      if (outcome && outcome.error) {
        responseMessage = rpcError(data.id, outcome.error.code ?? ErrorCodes.internalError, outcome.error.message ?? 'error', outcome.error.data);
      } else if (outcome && outcome.result !== undefined) {
        responseMessage = rpcResult(data.id, outcome.result);
      } else {
        responseMessage = rpcResult(data.id, outcome ?? {});
      }
      const res = await this.link.post({ headers: this._headers(), body: responseMessage });
      if (res.status === 202) {
        this.stats.serverResponsesPosted += 1;
      } else {
        this.stats.serverResponsePostFailures += 1;
        if (this.audit) this.audit.record({ source: 'client', event: 'client.server_response_post_failed', requestId: message.id, serverRequestId: data.id, status: res.status });
      }
      return;
    }

    if (isJsonRpcNotification(data)) {
      if (data.method === 'notifications/progress') {
        const progress = data.params ?? {};
        if (progress.progressToken !== undefined && opts.progressToken !== undefined && progress.progressToken !== opts.progressToken) {
          this.stats.unmatchedProgressIgnored += 1;
          return;
        }
        state.progress.push(progress);
        const now = this.clock.now();
        const gap = state.lastProgressAt === null ? now - state.startTick : now - state.lastProgressAt;
        state.lastProgressAt = now;
        let decision = null;
        if (opts.onProgress) {
          const returned = await opts.onProgress(progress, { now, requestId: message.id, state });
          if (returned === 'cancel') decision = { reason: 'user_cancelled_in_progress_handler' };
          else if (returned && returned.cancel) decision = { reason: returned.reason ?? 'user_cancelled' };
        }
        if (!decision) {
          // Progress may reset an idle timeout, but a hard maximum still applies.
          if (opts.maxDurationMs !== undefined && now - state.startTick >= opts.maxDurationMs) decision = { reason: 'max_duration_exceeded' };
          else if (opts.idleTimeoutMs !== undefined && gap >= opts.idleTimeoutMs) decision = { reason: 'idle_timeout_exceeded' };
        }
        if (decision && !state.cancelled) await this._sendCancellation(message.id, decision.reason, state, opts);
        return;
      }
      if (opts.onNotification) await opts.onNotification(data);
    }
  }

  async _sendCancellation(requestId, reason, state, opts = {}) {
    const active = this.activeRequests.get(requestId);
    if (active?.method === 'initialize') throw new Error('initialize request MUST NOT be cancelled (MCP 2025-06-18)');
    if (opts.allowCancel === false) throw new Error('this request must not be cancelled');
    state.cancelled = true;
    state.cancelReason = reason;
    state.cancelledAtTick = this.clock.now();
    const notification = rpcNotification('notifications/cancelled', { requestId, reason });
    const res = await this.link.post({ headers: this._headers(), body: notification });
    state.cancelPostStatus = res.status;
    if (res.status === 202) this.stats.cancellationsSent += 1;
    if (this.audit) {
      this.audit.record({ source: 'client', event: 'client.cancel_sent', requestId, reason, atTick: state.cancelledAtTick, status: res.status });
    }
  }
}
