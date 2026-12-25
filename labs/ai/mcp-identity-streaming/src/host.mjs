// Simulated MCP host policy layer. The host owns everything the model/protocol
// does not: discovery + authorization orchestration, the tool allowlist,
// schema validation, exact-argument approval, step-up consent, re-authorization,
// session re-initialization/re-issue, output validation, and subject+actor audit.
//
// The model is not in this loop and is never a security boundary: every
// decision below is deterministic code.

import {
  canonicalJson,
  clone,
  deepFreeze,
  ErrorCodes,
  McpHttpError,
  OAuthError,
  parseWWWAuthenticate,
  SessionExpiredError,
  sha256Hex,
  TransportError,
  validateSchema,
} from './util.mjs';
import { identityFixture, samplingFixture, workspaceFixture } from './fixtures.mjs';
import { McpOAuthClient } from './identity.mjs';
import { McpClient, DEFAULT_CLIENT_CAPABILITIES, DEFAULT_CLIENT_INFO } from './client.mjs';
import { createSimulatedUser } from './simulated-user.mjs';

const SENSITIVE_FIELD = /^(password|passcode|passwd|secret|client[_-]?secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|apikey|authorization|ssn|social[_-]?security|credit[_-]?card|card[_-]?number|cvv|pin)$/i;

function collectSensitiveFields(schema, path = '') {
  const found = [];
  if (!schema || typeof schema !== 'object') return found;
  if (schema.format === 'password' && path) found.push(path);
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    const childPath = path ? `${path}.${key}` : key;
    if (SENSITIVE_FIELD.test(key)) found.push(childPath);
    found.push(...collectSensitiveFields(child, childPath));
  }
  if (schema.items) found.push(...collectSensitiveFields(schema.items, `${path}[]`));
  return [...new Set(found)];
}

/** Deterministic fake model behind sampling/createMessage; never calls a real provider. */
export function createFakeModel(sampling = samplingFixture) {
  return {
    complete({ messages = [], modelPreferences = null } = {}) {
      const joined = messages.map((m) => m?.content?.text ?? '').join('\n');
      const ticketId = (joined.match(/T-\d+/) ?? [])[0] ?? null;
      const text = (ticketId && sampling.responses[ticketId]) || '[simulated model output] No canned response for this prompt.';
      const hint = modelPreferences?.hints?.[0]?.name;
      return { text, model: hint || sampling.model };
    },
  };
}

export class McpHost {
  constructor({
    link,
    as,
    clock,
    audit,
    fixture = identityFixture,
    user = createSimulatedUser(),
    oauth = null,
    client = null,
    policy = {},
    clientCapabilities = DEFAULT_CLIENT_CAPABILITIES,
    clientInfo = DEFAULT_CLIENT_INFO,
    subject = 'user:alice',
    delegationActor = null,
    autoReauth = false,
    fakeModel = null,
  }) {
    this.link = link;
    this.as = as;
    this.clock = clock;
    this.audit = audit;
    this.fixture = fixture;
    this.user = user;
    this.subject = subject;
    this.clientId = fixture.clientId;
    this.delegationActor = delegationActor;
    this.actor = delegationActor ?? fixture.clientId;
    this.autoReauth = autoReauth;
    this.clientInfo = clientInfo;
    this.clientCapabilities = clientCapabilities;
    this.oauth = oauth ?? new McpOAuthClient({ as, clock, audit, fixture, subject });
    this.client = client ?? new McpClient({ link, clock, audit, capabilities: clientCapabilities, clientInfo });
    this.policy = {
      allowedTools: ['get_ticket', 'build_report', 'update_ticket', 'summarize_ticket', 'triage_ticket', 'workspace_summary'],
      approvalRequired: ['update_ticket'],
      approvalBinding: 'exact',
      approvalTtlTicks: 1000,
      maxStepUps: 2,
      maxSessionReissues: 1,
      dedupeEvents: true,
      dedupeResponses: true,
      roots: null,
      ...policy,
    };
    this.fakeModel = fakeModel ?? createFakeModel();
    this.tools = [];
    this.toolsByName = new Map();
    this.token = null;
    this.currentScopes = [];
    this.tokenClaims = null;
    this._progressSeq = 0;
  }

  // ---- connection + authorization -----------------------------------------

  async connect() {
    try {
      await this.client.initialize({ capabilities: this.clientCapabilities });
    } catch (error) {
      if (error instanceof McpHttpError && error.status === 401) {
        // Unauthenticated request -> 401 + WWW-Authenticate -> RFC 9728 / RFC 8414 discovery.
        this.audit.record({
          source: 'host',
          event: 'host.auth_challenge',
          subject: this.subject,
          actor: this.actor,
          clientId: this.clientId,
          status: error.status,
          wwwAuthenticate: error.wwwAuthenticate,
        });
        this.oauth.discoverFromChallenge(error.wwwAuthenticate);
        const consent = await this.user.consent({
          kind: 'initial_authorization',
          subject: this.subject,
          actor: this.actor,
          clientId: this.clientId,
          scopes: this.fixture.initialScopes,
          resource: this.fixture.resource,
        });
        if (!consent) {
          this.audit.record({ source: 'host', event: 'host.auth_denied', subject: this.subject, actor: this.actor, reason: 'initial_consent_declined' });
          return { status: 'denied', reason: 'initial_consent_declined' };
        }
        await this._obtainToken({ scopes: this.fixture.initialScopes, consent: true, reason: 'initial_authorization' });
        await this.client.initialize({ capabilities: this.clientCapabilities });
      } else {
        throw error;
      }
    }
    this.tools = await this.client.listTools();
    this.toolsByName = new Map(this.tools.map((tool) => [tool.name, tool]));
    return {
      status: 'connected',
      protocolVersion: this.client.protocolVersion,
      serverInfo: this.client.serverInfo,
      serverCapabilities: this.client.serverCapabilities,
      sessionId: this.client.sessionId,
      sessionRef: sha256Hex(this.client.sessionId).slice(0, 10),
      subject: this.subject,
      actor: this.actor,
      clientId: this.clientId,
      scopes: [...this.currentScopes],
      tools: this.tools.map((tool) => tool.name),
      exposedTools: this.tools.filter((tool) => this.policy.allowedTools.includes(tool.name)).map((tool) => tool.name),
      discovery: this.oauth.discovery,
    };
  }

  async _obtainToken({ scopes, consent = true, reason = 'authorization' }) {
    const userToken = this.oauth.getToken({ scopes, consent });
    let tokenSet = userToken;
    if (this.delegationActor) {
      // On-behalf-of: exchange the user's token for a downscoped, audience-bound
      // delegated token whose `sub` stays the user and whose `act` is the agent.
      tokenSet = this.oauth.delegate({ subjectToken: userToken.accessToken, actor: this.delegationActor, scopes });
    }
    this.token = tokenSet.accessToken;
    this.currentScopes = [...tokenSet.scopes];
    this.tokenClaims = tokenSet.claims;
    this.client.setToken(this.token);
    this.audit.record({
      source: 'host',
      event: 'host.token_ready',
      subject: tokenSet.claims.sub,
      actor: tokenSet.claims.act ?? tokenSet.claims.client_id,
      clientId: this.clientId,
      audience: tokenSet.claims.aud,
      scopes: this.currentScopes,
      tokenJti: tokenSet.claims.jti,
      delegated: Boolean(this.delegationActor),
      reason,
    });
    return tokenSet;
  }

  async disconnect() {
    const status = await this.client.close();
    this.audit.record({ source: 'host', event: 'host.disconnect', subject: this.subject, actor: this.actor, status });
    return status;
  }

  // ---- tools/call with policy ----------------------------------------------

  async callTool(name, args = {}, opts = {}) {
    const tool = this.toolsByName.get(name);
    if (!tool) {
      this.audit.record({ source: 'host', event: 'host.tool_denied', subject: this.subject, actor: this.actor, tool: name, reason: 'tool_not_in_catalog' });
      return { status: 'denied', reason: 'tool_not_in_catalog', tool: name };
    }
    if (!this.policy.allowedTools.includes(name)) {
      this.audit.record({ source: 'host', event: 'host.tool_denied', subject: this.subject, actor: this.actor, tool: name, reason: 'tool_not_allowed' });
      return { status: 'denied', reason: 'tool_not_allowed', tool: name };
    }

    const prepared = clone(args ?? {});
    const approvalRequired = this.policy.approvalRequired.includes(name);
    if (approvalRequired && tool.inputSchema?.properties?.idempotency_key && prepared.idempotency_key == null) {
      // Host-generated idempotency key: part of the exact arguments the user approves.
      prepared.idempotency_key = `idem-${sha256Hex(canonicalJson({ subject: this.subject, actor: this.actor, tool: name, args: prepared })).slice(0, 16)}`;
    }
    const argumentIssues = validateSchema(tool.inputSchema, prepared);
    if (argumentIssues.length > 0) {
      this.audit.record({ source: 'host', event: 'host.invalid_arguments', subject: this.subject, actor: this.actor, tool: name, issues: argumentIssues });
      return { status: 'invalid_arguments', tool: name, issues: argumentIssues };
    }
    const argsHash = sha256Hex(canonicalJson(prepared));
    const idempotencyKey = prepared.idempotency_key ?? null;

    const context = {
      startedTick: this.clock.now(),
      clientStatsBefore: { ...this.client.stats },
      tokenJtis: [],
      stepUps: 0,
      reissues: 0,
      reauths: 0,
      approval: null,
    };

    if (approvalRequired) {
      const requestedAtTick = this.clock.now();
      // Exact-argument approval: the user sees and approves these exact arguments;
      // approval callbacks receive a clone and return the binding they approved.
      const decision = await this.user.approveAction({
        tool: name,
        args: clone(prepared),
        argsHash,
        subject: this.subject,
        actor: this.actor,
        clientId: this.clientId,
        risk: 'consequential_write',
        idempotencyKey,
        requestedAtTick,
      });
      const approvedAtTick = decision?.approvedAtTick ?? requestedAtTick;
      this.audit.record({
        source: 'host',
        event: 'host.approval',
        subject: this.subject,
        actor: this.actor,
        clientId: this.clientId,
        tool: name,
        argsHash,
        idempotencyKey,
        approved: Boolean(decision?.approved),
        bindingMode: this.policy.approvalBinding,
        returnedBinding: {
          tool: decision?.tool ?? null,
          argsHash: decision?.argsHash ?? null,
          subject: decision?.subject ?? null,
          actor: decision?.actor ?? null,
        },
      });
      if (!decision?.approved) {
        return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'denied', reason: 'approval_rejected', tool: name, argsHash });
      }
      let mismatch = null;
      if (this.policy.approvalBinding === 'exact') {
        // The approval must bind the exact tool, argument hash, subject and actor.
        if (decision.argsHash !== argsHash) mismatch = 'approval_args_mismatch';
        else if (decision.tool !== name) mismatch = 'approval_tool_mismatch';
        else if (decision.subject !== undefined && decision.subject !== this.subject) mismatch = 'approval_subject_mismatch';
        else if (decision.actor !== undefined && decision.actor !== this.actor) mismatch = 'approval_actor_mismatch';
      } else if (decision.tool !== undefined && decision.tool !== name) {
        // Broken binding mode (negative control): tool name only, arguments ignored.
        mismatch = 'approval_tool_mismatch';
      }
      if (!mismatch && approvedAtTick !== undefined && this.clock.now() - approvedAtTick > this.policy.approvalTtlTicks) {
        mismatch = 'approval_expired';
      }
      if (mismatch) {
        this.audit.record({ source: 'host', event: 'host.approval_mismatch', subject: this.subject, actor: this.actor, tool: name, argsHash, reason: mismatch });
        return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'denied', reason: mismatch, tool: name, argsHash });
      }
      context.approval = { tool: name, argsHash, subject: this.subject, actor: this.actor, approvedAtTick };
    }

    deepFreeze(prepared);
    // Recompute the hash immediately before dispatch: an approval is valid only for
    // the exact bytes/hash that was approved.
    if (sha256Hex(canonicalJson(prepared)) !== argsHash) {
      return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'denied', reason: 'approval_args_changed_after_approval', tool: name, argsHash });
    }

    while (true) {
      context.tokenJtis.push(this.tokenClaims?.jti ?? null);
      const progressToken = `pt-${++this._progressSeq}`;
      let result;
      try {
        result = await this.client.callTool({
          name,
          arguments: prepared,
          progressToken,
          onProgress: opts.onProgress ?? null,
          onServerRequest: (message) => this._handleServerRequest(message),
          onNotification: opts.onNotification ?? null,
          idleTimeoutMs: opts.idleTimeoutMs,
          maxDurationMs: opts.maxDurationMs,
          dedupeEvents: this.policy.dedupeEvents,
          dedupeResponses: this.policy.dedupeResponses,
        });
      } catch (error) {
        if (error instanceof McpHttpError && error.status === 401) {
          this.audit.record({ source: 'host', event: 'host.auth_rejected', subject: this.subject, actor: this.actor, tool: name, status: 401, wwwAuthenticate: error.wwwAuthenticate });
          if (this.autoReauth && context.reauths < 1) {
            context.reauths += 1;
            const consent = await this.user.consent({ kind: 'reauth', subject: this.subject, actor: this.actor, clientId: this.clientId, scopes: [...this.currentScopes], resource: this.fixture.resource });
            if (!consent) return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'auth_required', reason: 'reauth_consent_declined' });
            try {
              await this._obtainToken({ scopes: [...this.currentScopes], consent: true, reason: 'reauth' });
            } catch (reauthError) {
              if (reauthError instanceof OAuthError && reauthError.error === 'access_denied') {
                return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'auth_required', reason: 'reauth_denied_by_authorization_server' });
              }
              throw reauthError;
            }
            continue;
          }
          return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'auth_required', reason: 'token_rejected', httpStatus: 401 });
        }

        if (error instanceof McpHttpError && error.status === 403) {
          const challenge = parseWWWAuthenticate(error.wwwAuthenticate);
          const requiredScopes = String(challenge.params.scope ?? '').split(' ').filter(Boolean);
          const challengeError = challenge.params.error ?? null;
          this.audit.record({
            source: 'host',
            event: 'host.insufficient_scope',
            subject: this.subject,
            actor: this.actor,
            clientId: this.clientId,
            tool: name,
            argsHash,
            requiredScopes,
            currentScopes: [...this.currentScopes],
            challengeError,
            wwwAuthenticate: error.wwwAuthenticate ?? null,
          });
          if (challengeError !== 'insufficient_scope' || requiredScopes.length === 0) {
            return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'forbidden', reason: 'scope_challenge_unusable', challenge: error.wwwAuthenticate ?? null });
          }
          const addedScopes = requiredScopes.filter((scope) => !this.currentScopes.includes(scope));
          if (addedScopes.length === 0) {
            return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'insufficient_scope', reason: 'challenge_adds_no_new_scope', requiredScopes });
          }
          if (context.stepUps >= this.policy.maxStepUps) {
            return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'step_up_limit', requiredScopes, addedScopes });
          }
          // Step-up consent: the user explicitly approves the elevated scope set before re-authorization.
          const consent = await this.user.consentStepUp({
            subject: this.subject,
            actor: this.actor,
            clientId: this.clientId,
            tool: name,
            argsHash,
            requiredScopes,
            addedScopes,
            currentScopes: [...this.currentScopes],
            reason: 'insufficient_scope',
          });
          this.audit.record({
            source: 'host',
            event: 'host.step_up_consent',
            subject: this.subject,
            actor: this.actor,
            tool: name,
            argsHash,
            requiredScopes,
            addedScopes,
            approved: Boolean(consent),
          });
          if (!consent) {
            return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'step_up_denied', reason: 'step_up_consent_declined', requiredScopes, addedScopes });
          }
          const newScopes = [...new Set([...this.currentScopes, ...requiredScopes])];
          try {
            await this._obtainToken({ scopes: newScopes, consent: true, reason: 'step_up' });
          } catch (stepUpError) {
            if (stepUpError instanceof OAuthError) {
              return this._finishCall(context, name, argsHash, idempotencyKey, {
                status: 'step_up_denied',
                reason: stepUpError.error === 'access_denied' ? 'authorization_server_denied' : 'authorization_server_rejected',
                error: stepUpError.error,
                requiredScopes,
                addedScopes,
              });
            }
            throw stepUpError;
          }
          this.audit.record({
            source: 'host',
            event: 'host.step_up_granted',
            subject: this.subject,
            actor: this.actor,
            tool: name,
            argsHash,
            scopes: [...this.currentScopes],
            addedScopes,
            tokenJti: this.tokenClaims?.jti ?? null,
          });
          context.stepUps += 1;
          continue;
        }

        if (error instanceof SessionExpiredError) {
          this.audit.record({ source: 'host', event: 'host.session_expired', subject: this.subject, actor: this.actor, tool: name, argsHash });
          if (context.reissues >= this.policy.maxSessionReissues) {
            return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'session_expired', reason: 'reissue_budget_exhausted' });
          }
          context.reissues += 1;
          try {
            await this.client.initialize({ capabilities: this.clientCapabilities });
          } catch (initError) {
            if (initError instanceof McpHttpError && initError.status === 401) {
              return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'auth_required', reason: 'token_rejected_during_reinitialize', httpStatus: 401 });
            }
            throw initError;
          }
          this.audit.record({
            source: 'host',
            event: 'host.session_reinitialized',
            subject: this.subject,
            actor: this.actor,
            tool: name,
            argsHash,
            newSessionRef: sha256Hex(this.client.sessionId).slice(0, 10),
            reissue: context.reissues,
            idempotencyKey,
          });
          // Re-issue the same logical operation as a new request. Writes carry the same
          // host-approved idempotency key so the tool can dedupe; reads are naturally safe.
          continue;
        }

        if (error instanceof TransportError) {
          this.audit.record({ source: 'host', event: 'host.transport_error', subject: this.subject, actor: this.actor, tool: name, argsHash, message: error.message, status: error.status ?? null });
          return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'transport_error', reason: error.message, httpStatus: error.status ?? null });
        }
        throw error;
      }

      // ---- interpret the tools/call outcome --------------------------------
      if (result.status === 'cancelled') {
        const outcome = approvalRequired ? 'unknown' : 'no_effect';
        this.audit.record({
          source: 'host',
          event: 'host.call_cancelled',
          subject: this.subject,
          actor: this.actor,
          tool: name,
          argsHash,
          idempotencyKey,
          cancelReason: result.meta.cancelReason,
          lateResponseIgnored: result.meta.lateResponseIgnored,
          outcome,
        });
        return this._finishCall(context, name, argsHash, idempotencyKey, {
          status: 'cancelled',
          reason: result.meta.cancelReason,
          outcome,
          reconcileRequired: approvalRequired,
          lateResponseIgnored: result.meta.lateResponseIgnored,
          progress: result.meta.progress,
          meta: result.meta,
        });
      }
      if (result.status === 'error') {
        return this._finishCall(context, name, argsHash, idempotencyKey, {
          status: 'error',
          error: result.error,
          progress: result.meta.progress,
          meta: result.meta,
        });
      }
      const payload = result.result;
      if (payload?.isError === true) {
        return this._finishCall(context, name, argsHash, idempotencyKey, {
          status: 'tool_error',
          isError: true,
          content: payload.content ?? [],
          progress: result.meta.progress,
          meta: result.meta,
        });
      }
      let outputIssues = [];
      if (tool.outputSchema) outputIssues = validateSchema(tool.outputSchema, payload?.structuredContent);
      if (outputIssues.length > 0) {
        this.audit.record({ source: 'host', event: 'host.invalid_output', subject: this.subject, actor: this.actor, tool: name, argsHash, issues: outputIssues });
        return this._finishCall(context, name, argsHash, idempotencyKey, { status: 'invalid_output', issues: outputIssues, progress: result.meta.progress, meta: result.meta });
      }
      return this._finishCall(context, name, argsHash, idempotencyKey, {
        status: 'ok',
        structuredContent: payload.structuredContent,
        content: payload.content,
        progress: result.meta.progress,
        meta: result.meta,
        approval: approvalRequired ? { binding: this.policy.approvalBinding, argsHash, approvedAtTick: context.approval?.approvedAtTick ?? null } : null,
        stepUp: context.stepUps > 0 ? { count: context.stepUps, scopes: [...this.currentScopes] } : null,
      });
    }
  }

  _finishCall(context, name, argsHash, idempotencyKey, response) {
    const clientDelta = {};
    for (const key of Object.keys(this.client.stats)) {
      clientDelta[key] = this.client.stats[key] - (context.clientStatsBefore[key] ?? 0);
    }
    this.audit.record({
      source: 'host',
      event: 'host.tools_call',
      subject: this.subject,
      actor: this.actor,
      clientId: this.clientId,
      tool: name,
      argsHash,
      idempotencyKey: idempotencyKey ?? null,
      approval: context.approval
        ? { required: true, binding: this.policy.approvalBinding, approvedAtTick: context.approval.approvedAtTick }
        : { required: this.policy.approvalRequired.includes(name) },
      stepUps: context.stepUps,
      reissues: context.reissues,
      reauths: context.reauths,
      tokenJtis: [...new Set(context.tokenJtis)],
      scopes: [...this.currentScopes],
      outcome: response.status,
      reason: response.reason ?? response.error?.message ?? null,
      startedTick: context.startedTick,
      finishedTick: this.clock.now(),
      client: clientDelta,
    });
    return response;
  }

  // ---- server-initiated requests -------------------------------------------

  async _handleServerRequest(message) {
    const method = message.method;
    const serverName = this.client.serverInfo?.name ?? null;

    if (method === 'roots/list') {
      if (!this.clientCapabilities.roots) return { error: { code: ErrorCodes.methodNotFound, message: 'Roots not supported by this client' } };
      // Roots are client-owned hints. Validate them, expose only file:// URIs, and
      // never treat them as a security boundary on the server's behalf.
      const candidates = this.policy.roots ?? workspaceFixture.clientRoots;
      const roots = [];
      for (const root of candidates) {
        if (!root || typeof root.uri !== 'string' || !root.uri.startsWith('file://')) continue;
        roots.push(root.name ? { uri: root.uri, name: root.name } : { uri: root.uri });
      }
      this.audit.record({ source: 'host', event: 'host.roots_responded', subject: this.subject, actor: this.actor, server: serverName, roots: roots.map((r) => r.uri) });
      return { result: { roots } };
    }

    if (method === 'sampling/createMessage') {
      if (!this.clientCapabilities.sampling) return { error: { code: ErrorCodes.methodNotFound, message: 'Sampling not supported by this client' } };
      const params = message.params ?? {};
      const messages = params.messages;
      if (!Array.isArray(messages) || messages.length === 0 || messages.some((m) => !m || m.content?.type !== 'text' || typeof m.content?.text !== 'string')) {
        return { error: { code: ErrorCodes.invalidParams, message: 'sampling/createMessage requires text messages' } };
      }
      // Human in the loop: the client asks its user before running any sampled generation.
      const approved = await this.user.approveSampling({
        subject: this.subject,
        actor: this.actor,
        server: serverName,
        messagesHash: sha256Hex(canonicalJson(messages)),
        maxTokens: params.maxTokens ?? null,
        modelPreferences: params.modelPreferences ?? null,
      });
      if (!approved) {
        this.audit.record({ source: 'host', event: 'host.sampling', subject: this.subject, actor: this.actor, server: serverName, decision: 'denied', reason: 'user_rejected_sampling' });
        return { error: { code: -1, message: 'User rejected sampling request' } };
      }
      const completion = this.fakeModel.complete({ messages, modelPreferences: params.modelPreferences ?? null, maxTokens: params.maxTokens ?? null });
      this.audit.record({
        source: 'host',
        event: 'host.sampling',
        subject: this.subject,
        actor: this.actor,
        server: serverName,
        decision: 'approved',
        model: completion.model,
        outputBytes: Buffer.byteLength(completion.text, 'utf8'),
        outputHash: sha256Hex(completion.text).slice(0, 12),
      });
      return { result: { role: 'assistant', content: { type: 'text', text: completion.text }, model: completion.model, stopReason: 'endTurn' } };
    }

    if (method === 'elicitation/create') {
      if (!this.clientCapabilities.elicitation) return { error: { code: ErrorCodes.methodNotFound, message: 'Elicitation not supported by this client' } };
      const params = message.params ?? {};
      const schema = params.requestedSchema;
      if (!schema || typeof schema !== 'object' || schema.type !== 'object') {
        return { error: { code: ErrorCodes.invalidParams, message: 'elicitation/create requires an object requestedSchema' } };
      }
      const sensitiveFields = collectSensitiveFields(schema);
      if (sensitiveFields.length > 0) {
        // Servers MUST NOT request sensitive information via elicitation. Even if a
        // server ignores that rule, the host refuses before showing the user anything.
        this.audit.record({
          source: 'host',
          event: 'host.elicitation',
          subject: this.subject,
          actor: this.actor,
          server: serverName,
          decision: 'blocked_sensitive',
          fields: sensitiveFields,
        });
        return { result: { action: 'decline' } };
      }
      const answer = await this.user.answerElicitation({
        subject: this.subject,
        actor: this.actor,
        server: serverName,
        message: params.message ?? '',
        requestedSchema: schema,
      });
      const action = answer?.action;
      if (!['accept', 'decline', 'cancel'].includes(action)) {
        this.audit.record({ source: 'host', event: 'host.elicitation', subject: this.subject, actor: this.actor, server: serverName, decision: 'invalid_user_action' });
        return { result: { action: 'cancel' } };
      }
      if (action === 'accept') {
        const contentIssues = validateSchema(schema, answer.content);
        if (contentIssues.length > 0) {
          this.audit.record({ source: 'host', event: 'host.elicitation', subject: this.subject, actor: this.actor, server: serverName, decision: 'rejected_invalid_content', issues: contentIssues });
          return { result: { action: 'cancel' } };
        }
        this.audit.record({
          source: 'host',
          event: 'host.elicitation',
          subject: this.subject,
          actor: this.actor,
          server: serverName,
          decision: 'accepted',
          fields: Object.keys(answer.content ?? {}).sort(),
        });
        return { result: { action: 'accept', content: answer.content } };
      }
      this.audit.record({ source: 'host', event: 'host.elicitation', subject: this.subject, actor: this.actor, server: serverName, decision: action });
      return { result: { action } };
    }

    return { error: { code: ErrorCodes.methodNotFound, message: `Client does not support ${method}` } };
  }
}
