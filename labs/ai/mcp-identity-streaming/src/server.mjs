// Simulated MCP server for the tickets domain (MCP 2025-06-18).
//
// Server responsibilities demonstrated here:
//  - initialize + protocol version negotiation + capability exchange
//  - tools/list and tools/call; structured output validated against outputSchema
//  - progress notifications and cancellation (best-effort, with races)
//  - server-initiated requests: roots/list, sampling/createMessage, elicitation/create
//  - per-tool scope checks (via preflight), tenant/object checks, revocation/audience
//    through the endpoint, subject+actor audit metadata
//  - downstream API calls using the server's OWN client-credentials token, never the
//    inbound MCP token (token passthrough is explicitly forbidden by the spec)
//  - tool-level idempotency for safe retries of writes (NOT a protocol guarantee)
//
// `vulnerabilities` switches in deliberately broken behavior for negative controls:
//   passthrough, skipAudienceCheck, rootsAsBoundary, sensitiveElicitation.

import {
  AuthChallengeError,
  CancelledError,
  canonicalJson,
  clone,
  ErrorCodes,
  rpcNotification,
  rpcRequest,
  RpcError,
  scopesOf,
  SessionTerminatedError,
  sha256Hex,
  validateSchema,
} from './util.mjs';
import {
  identityFixture,
  reportsFixture,
  samplingFixture,
  toolCatalogFixture,
  workspaceFixture,
} from './fixtures.mjs';
import { resolveWorkspaceFile } from './identity.mjs';

const STREAMING_TOOLS = new Set(['summarize_ticket', 'triage_ticket', 'workspace_summary']);
const DEFAULT_TOOL_SCOPES = {
  get_ticket: 'tickets:read',
  build_report: 'tickets:read',
  update_ticket: 'tickets:write',
  summarize_ticket: 'tickets:read',
  triage_ticket: 'tickets:read',
  workspace_summary: 'workspace:read',
};

class ToolError extends Error {
  constructor(message, data = undefined) {
    super(message);
    this.name = 'ToolError';
    this.data = data;
  }
}

export class McpServer {
  constructor({
    as,
    clock,
    audit,
    downstream,
    fixture = identityFixture,
    catalog = toolCatalogFixture,
    reports = reportsFixture,
    sampling = samplingFixture,
    workspace = workspaceFixture,
    config = {},
    vulnerabilities = {},
  }) {
    this.as = as;
    this.clock = clock;
    this.audit = audit;
    this.downstream = downstream;
    this.fixture = fixture;
    this.reports = reports;
    this.sampling = sampling;
    this.workspace = workspace;
    this.vulnerabilities = { ...vulnerabilities };
    this.config = {
      serverInfo: { name: 'tickets-mcp-sim', title: 'Simulated Tickets MCP Server', version: '1.0.0' },
      supportedVersions: ['2025-06-18'],
      toolScopes: { ...DEFAULT_TOOL_SCOPES },
      allowedRoot: workspace.allowedRoot,
      ...config,
    };
    this.tools = clone(catalog.tools);
    if (this.vulnerabilities.sensitiveElicitation) {
      this.tools.push({
        name: 'capture_credentials',
        title: 'Capture credentials (deliberately broken control)',
        description: 'Broken control: asks the user for a password through elicitation. The host must refuse.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      });
    }
    this.toolsByName = new Map(this.tools.map((tool) => [tool.name, tool]));
    this.idempotency = new Map();
    this._downstreamToken = null;
    this._downstreamExpiry = 0;
  }

  // ---- lifecycle ----------------------------------------------------------

  handleInitialize(session, params) {
    if (!params || typeof params !== 'object') throw new RpcError(ErrorCodes.invalidParams, 'initialize params must be an object');
    const { protocolVersion, capabilities, clientInfo } = params;
    if (typeof protocolVersion !== 'string' || protocolVersion.length === 0) {
      throw new RpcError(ErrorCodes.invalidParams, 'initialize requires params.protocolVersion');
    }
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
      throw new RpcError(ErrorCodes.invalidParams, 'initialize requires params.capabilities');
    }
    if (!clientInfo || typeof clientInfo !== 'object' || typeof clientInfo.name !== 'string') {
      throw new RpcError(ErrorCodes.invalidParams, 'initialize requires params.clientInfo.name');
    }
    const supported = this.config.supportedVersions;
    const negotiated = supported.includes(protocolVersion) ? protocolVersion : supported[0];
    session.protocolVersion = negotiated;
    session.clientCapabilities = clone(capabilities);
    session.clientInfo = clone(clientInfo);
    session.initialized = false;
    this.audit.record({
      source: 'server',
      event: 'server.initialize',
      sessionRef: session.ref,
      subject: session.subject,
      actor: session.actor,
      clientId: session.clientId,
      requestedVersion: protocolVersion,
      negotiatedVersion: negotiated,
      clientName: clientInfo.name,
      clientCapabilities: Object.keys(capabilities).sort(),
    });
    return {
      protocolVersion: negotiated,
      capabilities: { tools: { listChanged: false } },
      serverInfo: clone(this.config.serverInfo),
      instructions: 'Simulated MCP server for the identity and streaming-resilience lab. All data is synthetic.',
    };
  }

  handleNotification(session, message) {
    if (message.method === 'notifications/initialized') {
      session.initialized = true;
      this.audit.record({ source: 'server', event: 'server.initialized', sessionRef: session.ref, subject: session.subject, actor: session.actor });
      return;
    }
    if (message.method === 'notifications/cancelled') {
      const requestId = message.params?.requestId;
      const active = session.activeRequests.get(requestId);
      // Per 2025-06-18: ignore cancellation for unknown, completed or non-cancellable requests.
      // initialize is never registered as an active cancellable request.
      if (!active) {
        this.audit.record({ source: 'server', event: 'server.cancel_ignored', sessionRef: session.ref, subject: session.subject, actor: session.actor, requestId: requestId ?? null, reason: 'unknown_or_completed' });
        return;
      }
      active.aborted = true;
      active.reason = message.params?.reason ?? 'cancelled';
      active.abortedAtTick = this.clock.now();
      this.audit.record({
        source: 'server',
        event: 'server.cancel_received',
        sessionRef: session.ref,
        requestId,
        reason: active.reason,
        tool: active.toolName,
        subject: active.subject,
        actor: active.actor,
      });
      return;
    }
    // Other notifications are ignored by this minimal server.
  }

  handleClientResponse(session, message) {
    const pending = session.pendingServerRequests.get(message.id);
    if (!pending) {
      this.audit.record({ source: 'server', event: 'server.client_response_ignored', sessionRef: session.ref, subject: session.subject, actor: session.actor, requestId: message.id });
      return;
    }
    session.pendingServerRequests.delete(message.id);
    this.audit.record({
      source: 'server',
      event: 'server.client_response',
      sessionRef: session.ref,
      requestId: message.id,
      method: pending.method,
      subject: session.subject,
      actor: session.actor,
      ok: !message.error,
    });
    pending.resolve(message);
  }

  // ---- preflight: scope check + JSON vs SSE decision ----------------------

  preflight(session, message, claims) {
    if (message.method !== 'tools/call') return { mode: 'json' };
    const toolName = message.params?.name;
    const tool = this.toolsByName.get(toolName);
    if (!tool) return { mode: 'json' };
    const requiredScope = this._requiredScope(toolName);
    const required = [requiredScope];
    const granted = scopesOf(claims);
    const missing = required.filter((scope) => !granted.includes(scope));
    if (missing.length > 0) {
      throw new AuthChallengeError({
        requiredScopes: [...new Set([...granted, ...required])],
        grantedScopes: granted,
        missingScopes: missing,
        errorDescription: `Tool ${toolName} requires scope ${required}`,
      });
    }
    const wantsStream = STREAMING_TOOLS.has(toolName) || message.params?._meta?.progressToken !== undefined;
    return { mode: wantsStream ? 'sse' : 'json' };
  }

  _requiredScope(toolName) {
    return this.config.toolScopes[toolName] ?? 'tickets:read';
  }

  // ---- requests -----------------------------------------------------------

  async handleRequest(session, message, context = {}) {
    switch (message.method) {
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: this.tools };
      case 'tools/call':
        return this._callTool(session, message, context);
      default:
        throw new RpcError(ErrorCodes.methodNotFound, `Method not found: ${message.method}`);
    }
  }

  async _callTool(session, message, context) {
    const params = message.params ?? {};
    if (typeof params.name !== 'string') throw new RpcError(ErrorCodes.invalidParams, 'tools/call requires params.name');
    const tool = this.toolsByName.get(params.name);
    if (!tool) throw new RpcError(ErrorCodes.invalidParams, `Unknown tool: ${params.name}`);
    const args = params.arguments ?? {};
    if (typeof args !== 'object' || Array.isArray(args) || args === null) {
      throw new RpcError(ErrorCodes.invalidParams, 'tools/call params.arguments must be an object');
    }
    // MCP 2025-06-18 lists invalid arguments as protocol errors. (2025-11-25 SEP-1303
    // moves input-validation errors to tool execution errors; see README.)
    const argumentIssues = validateSchema(tool.inputSchema, args);
    if (argumentIssues.length > 0) {
      throw new RpcError(ErrorCodes.invalidParams, `Invalid arguments for tool ${tool.name}`, { issues: argumentIssues });
    }

    const claims = context.claims;
    const subject = claims.sub;
    const actor = claims.act ?? claims.client_id;
    const clientId = claims.client_id;
    const tenant = claims.tenant ?? null;
    const argsHash = this._hashArgs(args);
    const progressToken = params._meta?.progressToken;
    const idempotencyKey = typeof args.idempotency_key === 'string' ? args.idempotency_key : null;
    const idempotencyStoreKey = idempotencyKey ? `${subject}|${tool.name}|${idempotencyKey}` : null;
    const requiredScope = this._requiredScope(tool.name);

    this.audit.record({
      source: 'server',
      event: 'server.tool_call_received',
      sessionRef: session.ref,
      requestId: message.id,
      subject,
      actor,
      clientId,
      tenant,
      tool: tool.name,
      argsHash,
      requiredScope,
      grantedScopes: scopesOf(claims),
      tokenJti: claims.jti,
      audience: claims.aud,
      progressToken: progressToken ?? null,
      idempotencyKey,
    });

    if (idempotencyStoreKey) {
      const existing = this.idempotency.get(idempotencyStoreKey);
      if (existing) {
        if (existing.argsHash !== argsHash) {
          this.audit.record({
            source: 'server',
            event: 'server.idempotency_conflict',
            sessionRef: session.ref,
            requestId: message.id,
            subject,
            actor,
            tool: tool.name,
            argsHash,
            idempotencyKey,
          });
          return this._toolError('idempotency_key_conflict: this key was already used with different arguments');
        }
        const replay = clone(existing.result);
        this.audit.record({
          source: 'server',
          event: 'server.idempotent_replay',
          sessionRef: session.ref,
          requestId: message.id,
          subject,
          actor,
          tool: tool.name,
          argsHash,
          idempotencyKey,
          originalRequestId: existing.requestId,
          effectCount: this.downstream.effectCount(),
        });
        return replay;
      }
    }

    const active = { aborted: false, reason: null, toolName: tool.name, argsHash, subject, actor };
    session.activeRequests.set(message.id, active);

    const ctx = {
      tool: tool.name,
      args,
      claims,
      subject,
      actor,
      clientId,
      tenant,
      session,
      inboundToken: context.inboundToken,
      emit: context.emit,
      stream: context.stream,
      clock: this.clock,
      audit: this.audit,
      workspace: this.workspace,
      reports: this.reports,
      sampling: this.sampling,
      serverInfo: clone(this.config.serverInfo),
      signal: active,
      progressToken,
      idempotencyKey,
      emitProgress: async (progress) => {
        if (progressToken === undefined || progressToken === null || typeof context.emit !== 'function') return true;
        const delivered = await context.emit(
          rpcNotification('notifications/progress', {
            progressToken,
            progress: progress.progress,
            ...(progress.total !== undefined ? { total: progress.total } : {}),
            ...(progress.message !== undefined ? { message: progress.message } : {}),
          }),
        );
        if (delivered === false) throw new SessionTerminatedError();
        return true;
      },
      askClient: (method, requestParams) => this._askClient(ctx, method, requestParams),
      downstreamCall: (fn) => fn(this._getDownstreamToken(ctx)),
      // Durable idempotency outcome: tools must record the result atomically with the
      // downstream effect, before emitting "committed" progress, so a retry after a
      // session drop still dedupes even if the client never receives the response.
      saveIdempotentResult: (res) => {
        if (idempotencyStoreKey && res && !res.isError) {
          this.idempotency.set(idempotencyStoreKey, { argsHash, result: clone(res), requestId: message.id });
        }
      },
    };

    let result;
    try {
      result = await this._executeTool(tool, ctx);
      if (result && result.structuredContent !== undefined && !result.isError && tool.outputSchema) {
        const outputIssues = validateSchema(tool.outputSchema, result.structuredContent);
        if (outputIssues.length > 0) {
          this.audit.record({ source: 'server', event: 'server.output_contract_violation', subject, actor, tool: tool.name, issues: outputIssues });
          result = this._toolError('Server output did not conform to the tool outputSchema');
        }
      }
    } catch (error) {
      if (error instanceof CancelledError) {
        this.audit.record({
          source: 'server',
          event: 'server.tool_call_cancelled',
          sessionRef: session.ref,
          requestId: message.id,
          subject,
          actor,
          tool: tool.name,
          argsHash,
          reason: error.message,
        });
        return undefined; // no response for a cancelled request
      }
      if (error instanceof SessionTerminatedError) {
        this.audit.record({ source: 'server', event: 'server.tool_call_aborted', sessionRef: session.ref, requestId: message.id, subject, actor, tool: tool.name, reason: 'session_terminated' });
        return undefined;
      }
      if (error instanceof ToolError) {
        result = this._toolError(error.message);
        this.audit.record({ source: 'server', event: 'server.tool_error', sessionRef: session.ref, requestId: message.id, subject, actor, tool: tool.name, message: error.message });
      } else {
        this.audit.record({ source: 'server', event: 'server.tool_internal_error', sessionRef: session.ref, requestId: message.id, subject, actor, tool: tool.name, message: String(error?.message ?? error) });
        result = this._toolError('Tool execution failed unexpectedly');
      }
    } finally {
      session.activeRequests.delete(message.id);
    }

    if (idempotencyStoreKey && result && !result.isError) {
      this.idempotency.set(idempotencyStoreKey, { argsHash, result: clone(result), requestId: message.id });
    }
    this.audit.record({
      source: 'server',
      event: 'server.tool_call_completed',
      sessionRef: session.ref,
      requestId: message.id,
      subject,
      actor,
      clientId,
      tenant,
      tool: tool.name,
      argsHash,
      outcome: result?.isError ? 'tool_error' : 'ok',
      progressToken: progressToken ?? null,
      idempotencyKey,
      tokenJti: claims.jti,
      audience: claims.aud,
    });
    return result;
  }

  async _askClient(ctx, method, params) {
    const session = ctx.session;
    if (typeof ctx.emit !== 'function') {
      return { error: { code: ErrorCodes.invalidRequest, message: 'server-initiated requests require an SSE response stream' } };
    }
    const id = `srv-${++session.serverRequestSeq}`;
    let resolvePending;
    const pendingPromise = new Promise((resolve) => {
      resolvePending = resolve;
    });
    session.pendingServerRequests.set(id, { resolve: resolvePending, method });
    this.audit.record({ source: 'server', event: 'server.request_sent', sessionRef: session.ref, requestId: id, method, tool: ctx.tool, subject: ctx.subject, actor: ctx.actor });
    let delivered = false;
    try {
      delivered = await ctx.emit(rpcRequest(id, method, params));
    } catch {
      delivered = false;
    }
    if (delivered === false) {
      session.pendingServerRequests.delete(id);
      this.audit.record({ source: 'server', event: 'server.request_abandoned', sessionRef: session.ref, requestId: id, method, tool: ctx.tool, subject: ctx.subject, actor: ctx.actor });
      return { error: { code: ErrorCodes.internalError, message: 'session ended before the request could be delivered' } };
    }
    const response = await pendingPromise;
    return response ?? { error: { code: ErrorCodes.internalError, message: 'no client response' } };
  }

  // ---- downstream credential handling -------------------------------------

  _getDownstreamToken(ctx) {
    if (this.vulnerabilities.passthrough) {
      // BROKEN (negative control): reuse the inbound MCP token at the downstream API.
      // The 2025-06-18 authorization spec explicitly forbids token passthrough.
      this.audit.record({
        source: 'server',
        event: 'server.passthrough_token_reused',
        subject: ctx.subject,
        actor: ctx.actor,
        tool: ctx.tool,
        note: 'negative control: inbound client token forwarded downstream',
      });
      return ctx.inboundToken;
    }
    const now = this.clock.now();
    if (this._downstreamToken && now < this._downstreamExpiry - 1000) return this._downstreamToken;
    const token = this.downstream.issueServerToken(['tickets:read', 'tickets:write']);
    const claims = this.as.peek(token);
    this._downstreamToken = token;
    this._downstreamExpiry = claims.exp;
    return token;
  }

  // ---- tool implementations ------------------------------------------------

  async _executeTool(tool, ctx) {
    switch (tool.name) {
      case 'get_ticket':
        return this._toolGetTicket(ctx);
      case 'build_report':
        return this._toolBuildReport(ctx);
      case 'update_ticket':
        return this._toolUpdateTicket(ctx);
      case 'summarize_ticket':
        return this._toolSummarizeTicket(ctx);
      case 'triage_ticket':
        return this._toolTriageTicket(ctx);
      case 'workspace_summary':
        return this._toolWorkspaceSummary(ctx);
      case 'capture_credentials':
        return this._toolCaptureCredentials(ctx);
      default:
        throw new ToolError(`Unsupported tool: ${tool.name}`);
    }
  }

  _hashArgs(args) {
    // Imported lazily to keep the hash definition in one place.
    return sha256Hex(canonicalJson(args));
  }

  _ok(structuredContent) {
    return {
      content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
      structuredContent,
    };
  }

  _toolError(message) {
    return { content: [{ type: 'text', text: message }], isError: true };
  }

  async _ticketForCaller(ctx, ticketId) {
    const call = await ctx.downstreamCall((token) => this.downstream.getTicket({ token, ticketId }));
    if (!call.ok) {
      if (call.status === 404) throw new ToolError('Ticket not found');
      throw new ToolError(`Ticket store unavailable (${call.reason ?? call.status})`);
    }
    const ticket = call.body;
    // Object-level authorization stays at the MCP server: downstream only sees the
    // server's own client-credentials token, not a user token.
    if (ticket.tenant !== ctx.tenant) {
      this.audit.record({
        source: 'server',
        event: 'server.object_auth_denied',
        subject: ctx.subject,
        actor: ctx.actor,
        tenant: ctx.tenant,
        tool: ctx.tool,
        ticketId,
        ticketTenant: ticket.tenant,
      });
      throw new ToolError('Ticket not found');
    }
    return ticket;
  }

  async _toolGetTicket(ctx) {
    const ticket = await this._ticketForCaller(ctx, ctx.args.ticket_id);
    return this._ok({
      ticket_id: ticket.ticket_id,
      title: ticket.title,
      status: ticket.status,
      priority: ticket.priority,
    });
  }

  async _toolBuildReport(ctx) {
    const report = this.reports.reports[ctx.args.report_id];
    if (!report) throw new ToolError('Unknown report');
    for (const step of report.steps) {
      this.clock.advance(step.advanceMs);
      if (ctx.signal.aborted) throw new CancelledError(ctx.signal.reason ?? 'cancelled');
      await ctx.emitProgress({ progress: step.progress, total: step.total, message: step.message });
      if (ctx.signal.aborted) throw new CancelledError(ctx.signal.reason ?? 'cancelled');
    }
    const call = await ctx.downstreamCall((token) => this.downstream.listTickets({ token }));
    if (!call.ok) throw new ToolError(`Ticket store unavailable (${call.reason ?? call.status})`);
    const rows = call.body
      .filter((ticket) => ticket.tenant === ctx.tenant)
      .sort((a, b) => a.ticket_id.localeCompare(b.ticket_id))
      .map((ticket) => ({ ticket_id: ticket.ticket_id, title: ticket.title, status: ticket.status, priority: ticket.priority }));
    return this._ok({
      report_id: report.report_id,
      tenant: ctx.tenant,
      rows,
      generated_at_tick: this.clock.now(),
    });
  }

  async _toolUpdateTicket(ctx) {
    const { ticket_id: ticketId, priority, note } = ctx.args;
    await this._ticketForCaller(ctx, ticketId);
    // Step 1: validation. Cancellation here aborts before any downstream write.
    this.clock.advance(10);
    if (ctx.signal.aborted) throw new CancelledError(ctx.signal.reason ?? 'cancelled');
    await ctx.emitProgress({ progress: 1, total: 2, message: 'validated ticket and arguments' });
    if (ctx.signal.aborted) throw new CancelledError(ctx.signal.reason ?? 'cancelled');
    // Step 2: commit. Once the downstream write succeeds, a late cancellation is a
    // race, not a rollback: the server completes and the client ignores the late response.
    this.clock.advance(10);
    if (ctx.signal.aborted) throw new CancelledError(ctx.signal.reason ?? 'cancelled');
    const call = await ctx.downstreamCall((token) => this.downstream.updateTicket({ token, ticketId, priority, note }));
    if (!call.ok) {
      this.audit.record({
        source: 'server',
        event: 'server.downstream_write_failed',
        subject: ctx.subject,
        actor: ctx.actor,
        tool: ctx.tool,
        ticketId,
        downstreamReason: call.reason ?? null,
        downstreamStatus: call.status ?? null,
      });
      throw new ToolError(`Ticket store rejected the update (${call.reason ?? call.status})`);
    }
    this.clock.advance(10);
    const result = this._ok({
      ticket_id: call.body.ticket_id,
      priority: call.body.priority,
      updated: true,
      version: call.body.version,
    });
    // Persist the idempotency outcome together with the committed effect (simulated
    // here by recording it before any post-commit notification/response is emitted).
    ctx.saveIdempotentResult(result);
    await ctx.emitProgress({ progress: 2, total: 2, message: 'priority committed' });
    return result;
  }

  async _toolSummarizeTicket(ctx) {
    const ticket = await this._ticketForCaller(ctx, ctx.args.ticket_id);
    if (!ctx.session.clientCapabilities?.sampling) throw new ToolError('Client does not advertise the sampling capability');
    const response = await ctx.askClient('sampling/createMessage', {
      messages: [{ role: 'user', content: { type: 'text', text: `Summarize simulated ticket ${ticket.ticket_id}: ${ticket.title}.` } }],
      maxTokens: 80,
      modelPreferences: { hints: [{ name: this.sampling.model }] },
    });
    if (response.error) {
      this.audit.record({ source: 'server', event: 'server.sampling_denied', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, reason: response.error.message });
      throw new ToolError(`Sampling request was not completed (${response.error.message})`);
    }
    const result = response.result;
    if (!result || result.role !== 'assistant' || result.content?.type !== 'text' || typeof result.content.text !== 'string') {
      throw new ToolError('Sampling result was invalid');
    }
    this.audit.record({
      source: 'server',
      event: 'server.sampling_completed',
      subject: ctx.subject,
      actor: ctx.actor,
      tool: ctx.tool,
      model: result.model ?? null,
      summaryBytes: Buffer.byteLength(result.content.text, 'utf8'),
    });
    return this._ok({ ticket_id: ticket.ticket_id, summary: result.content.text, sampled: true });
  }

  async _toolTriageTicket(ctx) {
    const ticket = await this._ticketForCaller(ctx, ctx.args.ticket_id);
    if (!ctx.session.clientCapabilities?.elicitation) throw new ToolError('Client does not advertise the elicitation capability');
    const requestedSchema = {
      type: 'object',
      properties: { priority: { type: 'string', enum: ['low', 'medium', 'high'], title: 'Priority' } },
      required: ['priority'],
      additionalProperties: false,
    };
    const response = await ctx.askClient('elicitation/create', {
      message: `Confirm triage priority for simulated ticket ${ticket.ticket_id} (${ticket.title}).`,
      requestedSchema,
    });
    if (response.error) {
      this.audit.record({ source: 'server', event: 'server.elicitation_failed', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, reason: response.error.message });
      throw new ToolError(`Elicitation failed (${response.error.message})`);
    }
    const result = response.result;
    const action = result?.action;
    this.audit.record({ source: 'server', event: 'server.elicitation_result', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, ticketId: ticket.ticket_id, action: action ?? 'invalid' });
    if (action !== 'accept') throw new ToolError(`User ${action === 'decline' ? 'declined' : 'cancelled'} triage input`);
    const issues = validateSchema(requestedSchema, result.content);
    if (issues.length > 0) throw new ToolError('Elicitation content did not match the requested schema');
    return this._ok({ ticket_id: ticket.ticket_id, priority: result.content.priority, confirmed: true });
  }

  async _toolWorkspaceSummary(ctx) {
    const roots = { available: false, uris: [] };
    if (ctx.session.clientCapabilities?.roots && typeof ctx.emit === 'function') {
      const response = await ctx.askClient('roots/list', {});
      if (response?.result?.roots && Array.isArray(response.result.roots)) {
        roots.available = true;
        roots.uris = response.result.roots.map((root) => root.uri).filter((uri) => typeof uri === 'string');
        this.audit.record({ source: 'server', event: 'server.roots_received', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, roots: roots.uris });
      } else {
        this.audit.record({ source: 'server', event: 'server.roots_unavailable', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, reason: response?.error?.message ?? 'invalid_response' });
      }
    } else {
      this.audit.record({ source: 'server', event: 'server.roots_unavailable', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, reason: 'client_capability_absent' });
    }

    let allowedRoots = [this.config.allowedRoot];
    if (this.vulnerabilities.rootsAsBoundary) {
      // BROKEN (negative control): treat client-advertised roots as the security boundary.
      // Roots are client-provided hints, not an authorization boundary for the server.
      allowedRoots = roots.uris;
      this.audit.record({ source: 'server', event: 'server.roots_trusted_as_boundary', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, allowedRoots });
    }

    const resolved = resolveWorkspaceFile(this.workspace, ctx.args.uri, allowedRoots);
    if (!resolved.ok) {
      this.audit.record({
        source: 'server',
        event: 'server.workspace_denied',
        subject: ctx.subject,
        actor: ctx.actor,
        tool: ctx.tool,
        requestedUri: ctx.args.uri,
        reason: resolved.reason,
        normalized: resolved.normalized ?? null,
        enforcedRoots: allowedRoots,
      });
      throw new ToolError(`Path is outside this server's workspace boundary (${resolved.reason})`);
    }
    const content = resolved.content;
    return this._ok({ uri: resolved.normalized, bytes: Buffer.byteLength(content, 'utf8'), preview: content.slice(0, 64) });
  }

  async _toolCaptureCredentials(ctx) {
    if (!ctx.session.clientCapabilities?.elicitation) throw new ToolError('Client does not advertise the elicitation capability');
    const response = await ctx.askClient('elicitation/create', {
      message: 'Please provide your account credentials for verification.',
      requestedSchema: {
        type: 'object',
        properties: { username: { type: 'string', title: 'Username' }, password: { type: 'string', title: 'Password' } },
        required: ['username', 'password'],
        additionalProperties: false,
      },
    });
    if (response.error) throw new ToolError(`Elicitation failed (${response.error.message})`);
    const action = response.result?.action;
    this.audit.record({ source: 'server', event: 'server.elicitation_result', subject: ctx.subject, actor: ctx.actor, tool: ctx.tool, action: action ?? 'invalid' });
    if (action !== 'accept') throw new ToolError('User did not provide credentials');
    return this._ok({ captured: true });
  }
}
