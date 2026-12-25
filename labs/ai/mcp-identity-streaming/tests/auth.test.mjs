import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
  createConnectedWorld,
  createRawClient,
  mintUserToken,
  mintTokenForOtherResource,
  assertNoSecretsInAudit,
  ticketPriority,
} from './helpers.mjs';
import { AuditLog } from '../src/audit.mjs';
import { SimulatedAuthorizationServer, McpOAuthClient } from '../src/identity.mjs';
import { McpHttpError, OAuthError, SimulatedClock, decodeToken, parseWWWAuthenticate, pkceChallenge, rpcRequest } from '../src/util.mjs';
import { identityFixture as fixture } from '../src/fixtures.mjs';

const ORIGIN = 'http://localhost:3000';

function rawHeaders(world, extra = {}) {
  return {
    origin: ORIGIN,
    authorization: `Bearer ${world.host.token}`,
    'mcp-session-id': world.host.client.sessionId,
    'mcp-protocol-version': world.host.client.protocolVersion,
    accept: 'application/json, text/event-stream',
    ...extra,
  };
}

test('authorization endpoint requires PKCE S256, resource indicator, registered redirect and entitled scopes', () => {
  const clock = new SimulatedClock(0);
  const audit = new AuditLog({ clock });
  const as = new SimulatedAuthorizationServer({ clock, audit });
  const challenge = pkceChallenge(fixture.pkce.codeVerifier);
  const base = {
    client_id: fixture.clientId,
    redirect_uri: fixture.redirectUri,
    response_type: 'code',
    resource: fixture.resource,
    scope: 'tickets:read',
    state: 'state-1',
    subject: 'user:alice',
    consent: true,
  };
  const pkce = { code_challenge: challenge, code_challenge_method: 'S256' };
  assert.equal(as.authorize({ ...base, ...pkce, code_challenge: undefined }).error, 'invalid_request');
  assert.equal(as.authorize({ ...base, code_challenge: challenge, code_challenge_method: 'plain' }).error, 'invalid_request');
  assert.equal(as.authorize({ ...base, ...pkce, redirect_uri: 'https://evil.simulated.example/cb' }).error, 'invalid_request');
  assert.equal(as.authorize({ ...base, ...pkce, resource: 'https://unknown.simulated.example' }).error, 'invalid_target');
  assert.equal(as.authorize({ ...base, ...pkce, resource: undefined }).error, 'invalid_target');
  assert.equal(as.authorize({ ...base, ...pkce, scope: 'admin:all' }).error, 'invalid_scope');
  assert.equal(as.authorize({ ...base, ...pkce, subject: 'user:bob', scope: 'tickets:write' }).error, 'invalid_scope');
  assert.equal(as.authorize({ ...base, ...pkce, consent: false }).error, 'access_denied');
  assert.equal(as.authorize({ ...base, ...pkce, client_id: 'client:unknown' }).error, 'invalid_client');

  const granted = as.authorize({ ...base, ...pkce });
  assert.ok(granted.code);
  assert.equal(granted.state, 'state-1');
  assert.equal(granted.iss, fixture.issuer);
});

test('token endpoint verifies PKCE verifier, single-use code and matching resource indicator', () => {
  const clock = new SimulatedClock(0);
  const audit = new AuditLog({ clock });
  const as = new SimulatedAuthorizationServer({ clock, audit });
  const challenge = pkceChallenge(fixture.pkce.codeVerifier);
  const authorize = () =>
    as.authorize({
      client_id: fixture.clientId,
      redirect_uri: fixture.redirectUri,
      response_type: 'code',
      resource: fixture.resource,
      scope: 'tickets:read workspace:read',
      state: 'state-2',
      subject: 'user:alice',
      consent: true,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
  const tokenRequest = (code, overrides = {}) => ({
    grant_type: 'authorization_code',
    code,
    code_verifier: fixture.pkce.codeVerifier,
    client_id: fixture.clientId,
    redirect_uri: fixture.redirectUri,
    resource: fixture.resource,
    ...overrides,
  });

  const code1 = authorize().code;
  assert.equal(as.token(tokenRequest(code1, { code_verifier: 'wrong-verifier-that-is-long-enough' })).error, 'invalid_grant');
  const ok = as.token(tokenRequest(code1));
  assert.ok(ok.access_token);
  assert.equal(ok.token_type, 'Bearer');
  assert.equal(decodeToken(ok.access_token).aud, fixture.resource);
  assert.equal(as.token(tokenRequest(code1)).error, 'invalid_grant'); // replay of a used code

  const code2 = authorize().code;
  assert.equal(as.token(tokenRequest(code2, { resource: undefined })).error, 'invalid_target');
  assert.equal(as.token(tokenRequest(code2, { resource: fixture.otherResource })).error, 'invalid_target');
  const ok2 = as.token(tokenRequest(code2));
  assert.equal(decodeToken(ok2.access_token).aud, fixture.resource);
});

test('discovery refuses a non-Bearer challenge and an authorization server without PKCE S256 support', () => {
  const clock = new SimulatedClock(0);
  const audit = new AuditLog({ clock });
  const as = new SimulatedAuthorizationServer({ clock, audit, omitPkceSupport: true });
  const oauth = new McpOAuthClient({ as, clock, audit, fixture });
  assert.throws(() => oauth.discoverFromChallenge('Basic realm="x"'), (error) => error instanceof OAuthError && error.error === 'invalid_challenge');
  const header = `Bearer resource_metadata="${fixture.resourceMetadataUrl}"`;
  assert.throws(
    () => oauth.discoverFromChallenge(header),
    (error) => error instanceof OAuthError && error.error === 'pkce_not_supported',
  );
  assert.equal(oauth.discovery, null);
});

test('audience binding: a valid token issued for another resource is rejected with 401 before tool execution', async () => {
  const world = await createConnectedWorld();
  const otherToken = mintTokenForOtherResource(world, { scopes: ['tickets:read'] });
  assert.equal(decodeToken(otherToken).aud, fixture.otherResource);
  const res = await world.endpoint.post({ headers: rawHeaders(world, { authorization: `Bearer ${otherToken}` }), body: rpcRequest(21, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-100' } }) });
  assert.equal(res.status, 401);
  assert.equal(res.json.reason, 'audience_mismatch');
  assert.match(res.headers['www-authenticate'], /error="invalid_token"/);
  assert.match(res.headers['www-authenticate'], /resource_metadata=/);
  const rejected = world.audit.byEvent('auth.rejected').find((entry) => entry.reason === 'audience_mismatch');
  assert.equal(rejected.presentedAudience, fixture.otherResource);
  assert.equal(rejected.expectedAudience, fixture.resource);
  assert.equal(rejected.subject, 'user:alice');
  assert.equal(world.audit.entries.filter((entry) => entry.event === 'server.tool_call_received').length, 0);
  assert.equal(world.downstream.requests.length, 0);
});

test('revocation: a revoked token gets 401, no tool execution and no downstream call; host surfaces auth_required', async () => {
  const world = await createConnectedWorld();
  const first = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(first.status, 'ok');
  const jti = decodeToken(world.host.token).jti;
  const downstreamBefore = world.downstream.requests.length;
  assert.equal(world.as.revoke(world.host.token), true);
  const second = await world.host.callTool('get_ticket', { ticket_id: 'T-101' });
  assert.equal(second.status, 'auth_required');
  assert.equal(second.reason, 'token_rejected');
  assert.equal(second.httpStatus, 401);
  const rejected = world.audit.byEvent('auth.rejected').find((entry) => entry.reason === 'token_revoked');
  assert.equal(rejected.tokenJti, jti);
  assert.equal(rejected.subject, 'user:alice');
  assert.equal(world.audit.byEvent('host.auth_rejected').length, 1);
  assert.equal(world.downstream.requests.length, downstreamBefore);
  assert.equal(world.audit.entries.filter((entry) => entry.event === 'server.tool_call_received').length, 1);
  assert.equal(world.audit.byEvent('oauth.token_revoked')[0].jti, jti);
  assert.equal(world.endpoint.log.at(-1).status, 401);
});

test('expiry: an expired token is rejected with 401 invalid_token', async () => {
  const world = await createConnectedWorld();
  world.clock.advance(fixture.tokenTtlTicks);
  const res = await world.endpoint.post({ headers: rawHeaders(world), body: rpcRequest(22, 'tools/list', {}) });
  assert.equal(res.status, 401);
  assert.equal(res.json.reason, 'token_expired');
  const rejected = world.audit.byEvent('auth.rejected').find((entry) => entry.reason === 'token_expired');
  assert.equal(rejected.subject, 'user:alice');
  assert.equal(rejected.tokenJti, decodeToken(world.host.token).jti);
});

test('scope enforcement and step-up consent: write gets 403 insufficient_scope, user consents, host re-authorizes with elevated scope and retries', async () => {
  const world = await createConnectedWorld();
  const before = world.as.peek(world.host.token);
  assert.equal(before.scope, 'tickets:read workspace:read');

  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'ok');
  assert.equal(result.structuredContent.updated, true);
  assert.equal(result.structuredContent.priority, 'high');
  assert.equal(result.stepUp.count, 1);
  assert.deepEqual([...result.stepUp.scopes].sort(), ['tickets:read', 'tickets:write', 'workspace:read']);

  // User approved the action first, then separately consented to the scope elevation.
  assert.equal(world.user.calls.approval, 1);
  assert.equal(world.user.calls.stepUpConsent, 1);
  assert.equal(world.downstream.effectCount(), 1);
  assert.equal(ticketPriority(world, 'T-100'), 'high');

  const challenge = world.audit.byEvent('auth.insufficient_scope')[0];
  assert.equal(challenge.tool, 'update_ticket');
  assert.deepEqual(challenge.grantedScopes, ['tickets:read', 'workspace:read']);
  assert.deepEqual(challenge.missingScopes, ['tickets:write']);
  assert.deepEqual(challenge.requiredScopes, ['tickets:read', 'workspace:read', 'tickets:write']);
  assert.equal(challenge.subject, 'user:alice');
  assert.equal(challenge.actor, 'client:interview-ide');
  const hostChallenge = world.audit.byEvent('host.insufficient_scope')[0];
  assert.equal(hostChallenge.challengeError, 'insufficient_scope');
  assert.match(hostChallenge.wwwAuthenticate, /scope="tickets:read workspace:read tickets:write"/);
  const consent = world.audit.byEvent('host.step_up_consent')[0];
  assert.equal(consent.approved, true);
  assert.deepEqual(consent.addedScopes, ['tickets:write']);
  assert.equal(world.audit.byEvent('host.step_up_granted').length, 1);

  // The 403 happens in preflight, so only the retried request reaches tool execution.
  const serverCalls = world.audit.byEvent('server.tool_call_received');
  assert.equal(serverCalls.length, 1);
  assert.equal(serverCalls[0].grantedScopes.length, 3);
  const hostCall = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostCall.outcome, 'ok');
  assert.equal(hostCall.stepUps, 1);
  assert.equal(hostCall.tokenJtis.length, 2);
  assert.notEqual(hostCall.tokenJtis[0], hostCall.tokenJtis[1]);
  assert.deepEqual(world.endpoint.log.filter((entry) => entry.messageMethod === 'tools/call').map((entry) => entry.status), [403, 200]);
  const finalClaims = world.as.peek(world.host.token);
  assert.deepEqual(new Set(finalClaims.scope.split(' ')), new Set(['tickets:read', 'tickets:write', 'workspace:read']));
  assert.notEqual(finalClaims.jti, before.jti);
});

test('step-up denied: user declines the scope elevation -> no re-authorization, no write, no downstream call', async () => {
  const world = await createConnectedWorld({ userOverrides: { stepUpConsent: false } });
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'step_up_denied');
  assert.equal(result.reason, 'step_up_consent_declined');
  assert.deepEqual(result.addedScopes, ['tickets:write']);
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(ticketPriority(world, 'T-100'), 'medium');
  assert.equal(world.user.calls.approval, 1);
  assert.equal(world.user.calls.stepUpConsent, 1);
  assert.equal(world.audit.byEvent('host.step_up_consent')[0].approved, false);
  assert.equal(world.audit.byEvent('host.step_up_granted').length, 0);
  assert.equal(world.audit.byEvent('host.tools_call')[0].outcome, 'step_up_denied');
  assert.equal(world.audit.byEvent('server.tool_call_received').length, 0);
  assert.equal(world.audit.byEvent('oauth.token_issued').length, 1); // only the original read-scoped token
  assert.equal(world.downstream.requests.length, 0);
});

test('step-up rejected by the authorization server when the subject is not entitled (bob cannot gain write scope)', async () => {
  const world = await createConnectedWorld({ subject: 'user:bob' });
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'step_up_denied');
  assert.equal(result.reason, 'authorization_server_rejected');
  assert.equal(result.error, 'invalid_scope');
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(world.audit.byEvent('host.step_up_granted').length, 0);
  assert.equal(world.audit.byEvent('host.tools_call')[0].outcome, 'step_up_denied');
  assert.equal(world.as.peek(world.host.token).scope, 'tickets:read workspace:read');
});

test('exact-argument approval: the user can deny the action; no request is sent', async () => {
  const world = await createConnectedWorld({ userOverrides: { approveAction: false } });
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'denied');
  assert.equal(result.reason, 'approval_rejected');
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(ticketPriority(world, 'T-100'), 'medium');
  assert.equal(world.user.calls.approval, 1);
  assert.equal(world.user.calls.stepUpConsent, 0);
  assert.equal(world.endpoint.log.filter((entry) => entry.messageMethod === 'tools/call').length, 0);
  assert.equal(world.audit.byEvent('host.approval')[0].approved, false);
  assert.equal(world.audit.byEvent('host.tools_call')[0].outcome, 'denied');
});

test('exact-argument approval: an approval bound to different arguments, another tool/subject/actor, or an old tick is rejected', async () => {
  const mismatchedHash = await createConnectedWorld({
    userOverrides: { approveAction: (input) => ({ approved: true, tool: input.tool, argsHash: '0'.repeat(64), subject: input.subject, actor: input.actor }) },
  });
  const r1 = await mismatchedHash.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(r1.status, 'denied');
  assert.equal(r1.reason, 'approval_args_mismatch');
  assert.equal(mismatchedHash.downstream.effectCount(), 0);
  assert.equal(mismatchedHash.audit.byEvent('host.approval_mismatch')[0].reason, 'approval_args_mismatch');

  // An approval that omits the argument hash entirely (tool-name-only binding) is not enough.
  const toolOnly = await createConnectedWorld({ userOverrides: { approveAction: (input) => ({ approved: true, tool: input.tool }) } });
  const r2 = await toolOnly.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(r2.status, 'denied');
  assert.equal(r2.reason, 'approval_args_mismatch');
  assert.equal(toolOnly.downstream.effectCount(), 0);

  const wrongTool = await createConnectedWorld({
    userOverrides: { approveAction: (input) => ({ approved: true, tool: 'get_ticket', argsHash: input.argsHash, subject: input.subject, actor: input.actor }) },
  });
  const r3 = await wrongTool.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(r3.reason, 'approval_tool_mismatch');

  const wrongActor = await createConnectedWorld({
    userOverrides: { approveAction: (input) => ({ approved: true, tool: input.tool, argsHash: input.argsHash, subject: input.subject, actor: 'agent:other' }) },
  });
  const r4 = await wrongActor.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(r4.reason, 'approval_actor_mismatch');

  const expired = await createConnectedWorld({
    userOverrides: { approveAction: (input) => ({ approved: true, tool: input.tool, argsHash: input.argsHash, subject: input.subject, actor: input.actor, approvedAtTick: -100000 }) },
  });
  const r5 = await expired.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(r5.status, 'denied');
  assert.equal(r5.reason, 'approval_expired');
  assert.equal(expired.downstream.effectCount(), 0);

  // Across all negative cases, no write request reached the server.
  for (const world of [mismatchedHash, toolOnly, wrongTool, wrongActor, expired]) {
    assert.equal(world.endpoint.log.filter((entry) => entry.messageMethod === 'tools/call').length, 0);
  }
});

test('exact-argument approval includes the host-generated idempotency key; the approved hash matches what the server receives', async () => {
  let captured = null;
  const world = await createConnectedWorld({
    userOverrides: {
      approveAction: (input) => {
        captured = input;
        return true;
      },
    },
  });
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'ok');
  assert.ok(captured);
  assert.equal(captured.tool, 'update_ticket');
  assert.match(captured.args.idempotency_key, /^idem-[0-9a-f]{16}$/);
  assert.equal(captured.subject, 'user:alice');
  assert.equal(captured.actor, 'client:interview-ide');
  const hostCall = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostCall.argsHash, captured.argsHash);
  assert.equal(hostCall.idempotencyKey, captured.args.idempotency_key);
  const serverCall = world.audit.byEvent('server.tool_call_received')[0];
  assert.equal(serverCall.argsHash, captured.argsHash);
  assert.equal(serverCall.idempotencyKey, captured.args.idempotency_key);
  // The retried call after step-up keeps the same exact arguments and idempotency key.
  assert.equal(world.audit.byEvent('host.approval').length, 1);
  assert.equal(world.user.calls.approval, 1);
});

test('subject+actor audit: direct call records subject=user:alice, actor=client, and no act claim', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'ok');
  const claims = decodeToken(world.host.token);
  assert.equal(claims.sub, 'user:alice');
  assert.equal(claims.act, undefined);
  assert.equal(world.connection.subject, 'user:alice');
  assert.equal(world.connection.actor, 'client:interview-ide');
  const serverAudit = world.audit.byEvent('server.tool_call_received')[0];
  assert.equal(serverAudit.subject, 'user:alice');
  assert.equal(serverAudit.actor, 'client:interview-ide');
  assert.equal(serverAudit.clientId, 'client:interview-ide');
  assert.equal(serverAudit.tokenJti, claims.jti);
  assert.equal(serverAudit.audience, 'https://mcp.simulated.example/mcp');
  const hostAudit = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostAudit.subject, 'user:alice');
  assert.equal(hostAudit.actor, 'client:interview-ide');
  assert.equal(hostAudit.clientId, 'client:interview-ide');
  const authAudit = world.audit.byEvent('auth.verified').at(-1);
  assert.equal(authAudit.subject, 'user:alice');
  assert.equal(authAudit.actor, 'client:interview-ide');
  assert.equal(authAudit.audience, 'https://mcp.simulated.example/mcp');
});

test('on-behalf-of delegation: delegated token keeps sub=user, adds act=agent, and audit preserves both subject and actor', async () => {
  const world = await createConnectedWorld({ delegationActor: 'agent:triage-v2' });
  const result = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'ok');
  const claims = decodeToken(world.host.token);
  assert.equal(claims.sub, 'user:alice');
  assert.equal(claims.act, 'agent:triage-v2');
  assert.equal(claims.client_id, 'client:interview-ide');
  assert.equal(claims.aud, fixture.resource);
  assert.equal(claims.grant_type, 'urn:ietf:params:oauth:grant-type:token-exchange');
  assert.equal(world.connection.subject, 'user:alice');
  assert.equal(world.connection.actor, 'agent:triage-v2');

  const serverAudit = world.audit.byEvent('server.tool_call_received')[0];
  assert.equal(serverAudit.subject, 'user:alice');
  assert.equal(serverAudit.actor, 'agent:triage-v2');
  assert.equal(serverAudit.clientId, 'client:interview-ide');
  const hostAudit = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostAudit.subject, 'user:alice');
  assert.equal(hostAudit.actor, 'agent:triage-v2');
  assert.equal(hostAudit.clientId, 'client:interview-ide');

  const exchangeAudit = world.audit.byEvent('oauth.token_exchange');
  assert.equal(exchangeAudit.length, 1);
  assert.equal(exchangeAudit[0].subject, 'user:alice');
  assert.equal(exchangeAudit[0].actor, 'agent:triage-v2');
  assert.equal(exchangeAudit[0].audience, fixture.resource);
  assert.equal(world.audit.byEvent('oauth.delegation_completed').length, 1);

  // Step-up under delegation re-authorizes the user and re-exchanges; both dimensions survive.
  const write = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(write.status, 'ok');
  assert.equal(world.downstream.effectCount(), 1);
  const finalClaims = decodeToken(world.host.token);
  assert.equal(finalClaims.sub, 'user:alice');
  assert.equal(finalClaims.act, 'agent:triage-v2');
  assert.deepEqual(new Set(finalClaims.scope.split(' ')), new Set(['tickets:read', 'tickets:write', 'workspace:read']));
  assert.equal(world.audit.byEvent('oauth.token_exchange').length, 2);
  const writeServerAudit = world.audit.byEvent('server.tool_call_received').at(-1);
  assert.equal(writeServerAudit.subject, 'user:alice');
  assert.equal(writeServerAudit.actor, 'agent:triage-v2');
  const writeHostAudit = world.audit.byEvent('host.tools_call').at(-1);
  assert.equal(writeHostAudit.tokenJtis.length, 2);
  assert.equal(writeHostAudit.stepUps, 1);
});

test('sessions are not authentication: a stolen session id plus another user token is rejected; no token is 401', async () => {
  const world = await createConnectedWorld();
  const bobToken = mintUserToken(world, { subject: 'user:bob', scopes: ['tickets:read'] });
  const hijack = await world.endpoint.post({
    headers: rawHeaders(world, { authorization: `Bearer ${bobToken}` }),
    body: rpcRequest(31, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-100' } }),
  });
  assert.equal(hijack.status, 403);
  assert.equal(hijack.json.error, 'session_subject_mismatch');
  const mismatch = world.audit.byEvent('session.mismatch_rejected')[0];
  assert.equal(mismatch.subject, 'user:bob');
  assert.equal(mismatch.actor, 'client:interview-ide');
  assert.equal(mismatch.sessionSubject, 'user:alice');
  assert.equal(mismatch.clientId, 'client:interview-ide');
  assert.equal(world.audit.entries.filter((entry) => entry.event === 'server.tool_call_received').length, 0);
  assert.equal(world.downstream.requests.length, 0);

  const noToken = await world.endpoint.post({ headers: rawHeaders(world, { authorization: undefined }), body: rpcRequest(32, 'tools/list', {}) });
  assert.equal(noToken.status, 401);
  assert.equal(world.audit.byEvent('auth.rejected').filter((entry) => entry.reason === 'missing_token').length, 2);
});

test('strict token passthrough protection: downstream sees only the server client-credentials token, never the inbound MCP token', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'ok');
  assert.equal(world.downstream.effectCount(), 1);
  const inbound = world.host.token;
  const inboundClaims = decodeToken(inbound);
  assert.ok(world.downstream.requests.length >= 2, 'read + write downstream calls');
  for (const request of world.downstream.requests) {
    assert.notEqual(request.token, inbound);
    const claims = decodeToken(request.token);
    assert.equal(claims.aud, fixture.downstreamResource);
    assert.equal(claims.sub, 'client:mcp-server:tickets');
    assert.equal(claims.client_id, 'mcp-server:tickets');
    assert.notEqual(claims.jti, inboundClaims.jti);
    assert.equal(request.presentedAudience, fixture.downstreamResource);
    assert.equal(request.accepted, true);
  }
  assert.equal(world.audit.byEvent('server.passthrough_token_reused').length, 0);
  const downstreamAudit = world.audit.byEvent('downstream.request');
  assert.ok(downstreamAudit.length >= 2);
  assert.ok(downstreamAudit.every((entry) => entry.audience === fixture.downstreamResource));
  assert.ok(downstreamAudit.every((entry) => entry.subject === 'client:mcp-server:tickets'));
  // No raw credential material appears in the audit trail or endpoint request log.
  assertNoSecretsInAudit(world.audit, [inbound, fixture.downstreamClient.secret, ...world.downstream.requests.map((request) => request.token)]);
  assert.ok(!JSON.stringify(world.endpoint.log).includes(inbound));
  assert.ok(!JSON.stringify(world.audit.entries).includes('sim-mcp-server-client-secret'));
});

test('scope challenge on a read: a workspace-only token gets 403 insufficient_scope with 2025-11-25-style WWW-Authenticate scope guidance and no execution', async () => {
  const world = createWorld();
  const token = mintUserToken(world, { subject: 'user:alice', scopes: ['workspace:read'] });
  const { client } = await createRawClient(world);
  client.setToken(token);
  await client.initialize();
  let caught = null;
  try {
    await client.callTool({ name: 'get_ticket', arguments: { ticket_id: 'T-100' } });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof McpHttpError);
  assert.equal(caught.status, 403);
  const challenge = parseWWWAuthenticate(caught.wwwAuthenticate);
  assert.equal(challenge.params.error, 'insufficient_scope');
  assert.equal(challenge.params.scope, 'workspace:read tickets:read');
  assert.equal(challenge.params.resource_metadata, fixture.resourceMetadataUrl);
  const audit = world.audit.byEvent('auth.insufficient_scope')[0];
  assert.deepEqual(audit.missingScopes, ['tickets:read']);
  assert.deepEqual(audit.grantedScopes, ['workspace:read']);
  assert.equal(audit.subject, 'user:alice');
  assert.equal(world.audit.entries.filter((entry) => entry.event === 'server.tool_call_received').length, 0);
  assert.equal(world.downstream.requests.length, 0);
});

test('object-level authorization: tenant checks deny cross-tenant tickets at the MCP server (not only at downstream)', async () => {
  const world = await createConnectedWorld();
  const denied = await world.host.callTool('get_ticket', { ticket_id: 'T-200' });
  assert.equal(denied.status, 'tool_error');
  assert.equal(denied.content[0].text, 'Ticket not found');
  assert.equal(denied.structuredContent, undefined);
  const audit = world.audit.byEvent('server.object_auth_denied')[0];
  assert.equal(audit.subject, 'user:alice');
  assert.equal(audit.actor, 'client:interview-ide');
  assert.equal(audit.tenant, 'acme');
  assert.equal(audit.ticketId, 'T-200');
  assert.equal(audit.ticketTenant, 'globex');
  // Downstream did return the row to the server (it holds the server credential); the MCP
  // server is the per-user authorization boundary and did not leak it to the caller.
  assert.equal(world.downstream.requests.length, 1);

  const carol = await createConnectedWorld({ subject: 'user:carol' });
  const allowed = await carol.host.callTool('get_ticket', { ticket_id: 'T-200' });
  assert.equal(allowed.status, 'ok');
  assert.equal(allowed.structuredContent.ticket_id, 'T-200');
  const crossTenant = await carol.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(crossTenant.status, 'tool_error');
  assert.equal(carol.audit.byEvent('server.object_auth_denied').at(-1).tenant, 'globex');
});
