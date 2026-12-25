import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, createConnectedWorld, createRawClient, mintUserToken } from './helpers.mjs';
import { McpClient } from '../src/client.mjs';
import { rpcRequest, validateSchema, UnsupportedProtocolVersionError } from '../src/util.mjs';
import { toolCatalogFixture } from '../src/fixtures.mjs';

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

test('unauthenticated initialize gets 401 + WWW-Authenticate; host discovers, runs PKCE S256, and completes the handshake', async () => {
  const world = await createConnectedWorld();
  const { connection } = world;
  assert.equal(connection.status, 'connected');
  assert.equal(connection.protocolVersion, '2025-06-18');
  assert.equal(connection.serverInfo.name, 'tickets-mcp-sim');
  assert.equal(connection.serverInfo.version, '1.0.0');
  assert.match(connection.sessionId, /^sess-[0-9a-f]{20}$/);

  assert.equal(world.endpoint.log[0].messageMethod, 'initialize');
  assert.equal(world.endpoint.log[0].status, 401);
  assert.equal(world.endpoint.log[0].hasAuthorization, false);
  assert.equal(world.endpoint.log[1].messageMethod, 'initialize');
  assert.equal(world.endpoint.log[1].status, 200);
  assert.equal(world.endpoint.log[1].hasAuthorization, true);
  assert.equal(world.endpoint.log[2].messageMethod, 'notifications/initialized');
  assert.equal(world.endpoint.log[2].status, 202);

  assert.equal(world.oauth.discovery.resource, 'https://mcp.simulated.example/mcp');
  assert.equal(world.oauth.discovery.authorizationServer, 'https://auth.simulated.example');
  assert.deepEqual(world.oauth.discovery.pkce, ['S256']);
  assert.equal(world.oauth.lastPkce.method, 'S256');
  assert.equal(world.oauth.lastPkce.challenge.length, 43);
  assert.ok(world.oauth.lastPkce.verifier.length >= 43);

  const tokenClaims = world.as.peek(world.host.token);
  assert.equal(tokenClaims.aud, 'https://mcp.simulated.example/mcp');
  assert.equal(tokenClaims.sub, 'user:alice');
  assert.equal(tokenClaims.iss, 'https://auth.simulated.example');
  assert.equal(tokenClaims.scope, 'tickets:read workspace:read');
  assert.equal(tokenClaims.act, undefined);

  const events = world.audit.entries.map((e) => `${e.source}:${e.event}`);
  for (const expected of [
    'oauth:oauth.discovery',
    'oauth:oauth.consent_granted',
    'oauth:oauth.token_issued',
    'endpoint:auth.rejected',
    'server:server.initialize',
    'server:server.initialized',
    'endpoint:session.created',
  ]) {
    assert.ok(events.includes(expected), `missing audit event ${expected}`);
  }
  const rejected = world.audit.byEvent('auth.rejected')[0];
  assert.equal(rejected.reason, 'missing_token');
  const tokenIssued = world.audit.byEvent('oauth.token_issued')[0];
  assert.equal(tokenIssued.subject, 'user:alice');
  assert.equal(tokenIssued.actor, 'client:interview-ide');
  assert.equal(tokenIssued.audience, 'https://mcp.simulated.example/mcp');
});

test('version negotiation: server echoes the requested version when it supports it and records capabilities', async () => {
  const world = await createConnectedWorld();
  const init = world.audit.byEvent('server.initialize')[0];
  assert.equal(init.requestedVersion, '2025-06-18');
  assert.equal(init.negotiatedVersion, '2025-06-18');
  assert.equal(init.clientName, 'interview-ide-sim');
  assert.deepEqual(init.clientCapabilities, ['elicitation', 'roots', 'sampling']);
  assert.deepEqual(world.host.client.serverCapabilities, { tools: { listChanged: false } });
  assert.equal(world.host.client.initialized, true);
});

test('version fallback: server responds with another supported version; a client that supports it proceeds', async () => {
  const world = createWorld();
  world.host.client = new McpClient({
    link: world.link,
    clock: world.clock,
    audit: world.audit,
    protocolVersions: ['2023-01-01', '2025-06-18'],
  });
  const connection = await world.host.connect();
  assert.equal(connection.status, 'connected');
  assert.equal(connection.protocolVersion, '2025-06-18');
  const init = world.audit.byEvent('server.initialize')[0];
  assert.equal(init.requestedVersion, '2023-01-01');
  assert.equal(init.negotiatedVersion, '2025-06-18');
  // All post-initialize requests carry the *negotiated* version, not the requested one.
  assert.ok(world.endpoint.log.filter((l) => l.messageMethod !== 'initialize').every((l) => l.protocolVersion === '2025-06-18'));
});

test('version mismatch: a client that cannot support the server version disconnects (DELETE) and throws', async () => {
  const world = createWorld({ serverConfig: { supportedVersions: ['2024-11-05'] } });
  await assert.rejects(() => world.host.connect(), (error) => {
    assert.ok(error instanceof UnsupportedProtocolVersionError);
    assert.equal(error.serverVersion, '2024-11-05');
    assert.deepEqual(error.clientVersions, ['2025-06-18']);
    return true;
  });
  const deleteLog = world.endpoint.log.find((l) => l.method === 'DELETE');
  assert.ok(deleteLog, 'client should send DELETE to disconnect');
  assert.equal(deleteLog.status, 204);
  assert.equal(deleteLog.protocolVersion, '2024-11-05');
  assert.equal(world.audit.byEvent('session.terminated')[0].reason, 'client_delete');
  assert.equal(world.host.client.sessionId, null);
});

test('tools/list returns schemas and annotations; host exposes only allowlisted tools', async () => {
  const world = await createConnectedWorld();
  const catalog = world.host.tools;
  assert.equal(catalog.length, 6);
  const update = catalog.find((tool) => tool.name === 'update_ticket');
  assert.equal(update.inputSchema.properties.idempotency_key.minLength, 8);
  assert.ok(update.outputSchema.required.includes('version'));
  assert.deepEqual(world.connection.exposedTools, catalog.map((tool) => tool.name));
  // Server-sent annotations are hints from an untrusted metadata source; compare with fixture.
  assert.deepEqual(update.annotations, toolCatalogFixture.tools.find((tool) => tool.name === 'update_ticket').annotations);

  const limited = await createConnectedWorld({ hostPolicy: { allowedTools: ['get_ticket'] } });
  const denied = await limited.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(denied.status, 'denied');
  assert.equal(denied.reason, 'tool_not_allowed');
  assert.equal(limited.endpoint.log.filter((l) => l.messageMethod === 'tools/call').length, 0);
  assert.equal(limited.audit.byEvent('host.tool_denied')[0].reason, 'tool_not_allowed');
  const allowed = await limited.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(allowed.status, 'ok');
});

test('tools/call JSON path (no progressToken), protocol errors for unknown tools and invalid arguments, isError for tool failures', async () => {
  const world = await createConnectedWorld();

  // No _meta.progressToken => server answers with application/json instead of SSE.
  const okRes = await world.endpoint.post({
    headers: rawHeaders(world),
    body: rpcRequest(101, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-101' } }),
  });
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers['content-type'], 'application/json');
  assert.equal(okRes.json.result.structuredContent.ticket_id, 'T-101');
  assert.equal(okRes.json.result.isError, undefined);
  assert.equal(world.endpoint.log.at(-1).messageMethod, 'tools/call');

  // Unknown tool and invalid arguments are JSON-RPC protocol errors (-32602) in 2025-06-18.
  const unknownTool = await world.endpoint.post({
    headers: rawHeaders(world),
    body: rpcRequest(102, 'tools/call', { name: 'drop_database', arguments: {} }),
  });
  assert.equal(unknownTool.status, 200);
  assert.equal(unknownTool.json.error.code, -32602);
  assert.match(unknownTool.json.error.message, /Unknown tool: drop_database/);

  const badArgs = await world.endpoint.post({
    headers: rawHeaders(world),
    body: rpcRequest(103, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 42 } }),
  });
  assert.equal(badArgs.status, 200);
  assert.equal(badArgs.json.error.code, -32602);
  assert.ok(badArgs.json.error.data.issues.some((issue) => issue.path === '$.ticket_id'));
  assert.equal(world.audit.entries.filter((e) => e.event === 'server.tool_call_received' && e.requestId === 103).length, 0);

  // A tool execution failure returns a result with isError: true (not a protocol error).
  const notFound = await world.endpoint.post({
    headers: rawHeaders(world),
    body: rpcRequest(104, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-999' } }),
  });
  assert.equal(notFound.status, 200);
  assert.equal(notFound.json.result.isError, true);
  assert.equal(notFound.json.result.structuredContent, undefined);
  assert.equal(notFound.json.result.content[0].text, 'Ticket not found');
  assert.equal(world.audit.entries.find((e) => e.event === 'server.tool_error' && e.requestId === 104).message, 'Ticket not found');
});

test('structured output: structuredContent is schema-valid and mirrored as text; outputSchema catches malformed results', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'ok');
  const tool = world.host.toolsByName.get('get_ticket');
  assert.deepEqual(validateSchema(tool.outputSchema, result.structuredContent), []);
  assert.deepEqual(result.structuredContent, { ticket_id: 'T-100', title: 'Checkout latency spike', status: 'open', priority: 'medium' });
  // SHOULD: also return the serialized JSON in a TextContent block for older peers.
  assert.equal(result.content.length, 1);
  assert.equal(result.content[0].type, 'text');
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);

  // Schema validator negative cases used for both input and output validation.
  assert.ok(validateSchema(tool.outputSchema, { ...result.structuredContent, priority: 7 }).length > 0);
  assert.ok(validateSchema(tool.outputSchema, { ...result.structuredContent, extra: true }).length > 0);
  assert.ok(validateSchema(tool.inputSchema, { ticket_id: '' }).length > 0);
});

test('host rejects schema-invalid arguments before approval or dispatch and never calls the server', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('get_ticket', { ticket_id: 42 });
  assert.equal(result.status, 'invalid_arguments');
  assert.ok(result.issues.length > 0);
  assert.equal(world.endpoint.log.filter((l) => l.messageMethod === 'tools/call').length, 0);
  assert.equal(world.user.calls.approval, 0);
  assert.equal(world.audit.byEvent('host.invalid_arguments').length, 1);
});

test('origin validation, protocol-version and session headers, GET 405, and DELETE session termination', async () => {
  const world = await createConnectedWorld();

  const badOrigin = await world.endpoint.post({ headers: rawHeaders(world, { origin: 'https://evil.simulated.example' }), body: rpcRequest(201, 'tools/list', {}) });
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.json.error, 'forbidden_origin');
  assert.equal(world.audit.byEvent('endpoint.origin_rejected')[0].origin, 'https://evil.simulated.example');

  const missingProto = await world.endpoint.post({ headers: rawHeaders(world, { 'mcp-protocol-version': undefined }), body: rpcRequest(202, 'tools/list', {}) });
  assert.equal(missingProto.status, 400);
  assert.equal(missingProto.json.error, 'missing_protocol_version');

  const wrongProto = await world.endpoint.post({ headers: rawHeaders(world, { 'mcp-protocol-version': '2024-11-05' }), body: rpcRequest(203, 'tools/list', {}) });
  assert.equal(wrongProto.status, 400);
  assert.equal(wrongProto.json.error, 'unsupported_protocol_version');

  // A supported version that differs from the one negotiated for this session is also rejected.
  const dual = await createConnectedWorld({ serverConfig: { supportedVersions: ['2025-06-18', '2025-03-26'] } });
  const mismatchProto = await dual.endpoint.post({ headers: rawHeaders(dual, { 'mcp-protocol-version': '2025-03-26' }), body: rpcRequest(204, 'tools/list', {}) });
  assert.equal(mismatchProto.status, 400);
  assert.equal(mismatchProto.json.error, 'protocol_version_mismatch');

  const missingSession = await world.endpoint.post({ headers: rawHeaders(world, { 'mcp-session-id': undefined }), body: rpcRequest(205, 'tools/list', {}) });
  assert.equal(missingSession.status, 400);
  assert.equal(missingSession.json.error, 'missing_session_header');

  const unknownSession = await world.endpoint.post({ headers: rawHeaders(world, { 'mcp-session-id': 'sess-00000000000000000000' }), body: rpcRequest(206, 'tools/list', {}) });
  assert.equal(unknownSession.status, 404);
  assert.equal(unknownSession.json.error, 'session_not_found');

  // A GET without Last-Event-ID is a listener request; this server does not offer one -> 405.
  const listenerGet = await world.endpoint.get({ headers: rawHeaders(world, { accept: 'text/event-stream' }) });
  assert.equal(listenerGet.status, 405);
  assert.equal(listenerGet.json.error, 'get_listener_not_supported');

  // A GET with an unknown cursor is rejected.
  const badCursor = await world.endpoint.get({ headers: rawHeaders(world, { accept: 'text/event-stream', 'last-event-id': 's9-0001' }) });
  assert.equal(badCursor.status, 400);
  assert.equal(badCursor.json.error, 'unknown_last_event_id');

  // initialize notification/response bodies are 202 with no body; fetch with empty Accept header is 406.
  const noAccept = await world.endpoint.get({ headers: rawHeaders(world, { accept: 'application/json', 'last-event-id': 's1-0001' }) });
  assert.equal(noAccept.status, 406);

  const deleted = await world.endpoint.delete({ headers: rawHeaders(world) });
  assert.equal(deleted.status, 204);
  const afterDelete = await world.endpoint.post({ headers: rawHeaders(world), body: rpcRequest(207, 'tools/list', {}) });
  assert.equal(afterDelete.status, 404);
  assert.equal(world.audit.byEvent('session.terminated')[0].reason, 'client_delete');
});

test('ping works and notifications/initialized is required before the server considers the session initialized', async () => {
  const world = await createConnectedWorld();
  const ping = await world.endpoint.post({ headers: rawHeaders(world), body: rpcRequest(301, 'ping', {}) });
  assert.equal(ping.status, 200);
  assert.deepEqual(ping.json.result, {});
  assert.equal(world.audit.byEvent('server.initialized').length, 1);
});

test('initialize must not be cancelled; the client guard refuses and unknown cancellations are ignored', async () => {
  const world = await createConnectedWorld();
  const { client } = await createRawClient(world);
  client.activeRequests.set(9001, { method: 'initialize' });
  await assert.rejects(() => client.notifyCancelled(9001, 'should_not_send'), /initialize request MUST NOT be cancelled/);
  assert.equal(world.audit.byEvent('server.cancel_ignored').length, 0);

  // Cancelling a request the server believes is already complete is a no-op notification (202 + ignored).
  const late = await world.endpoint.post({
    headers: rawHeaders(world),
    body: { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 4, reason: 'late_cancel' } },
  });
  assert.equal(late.status, 202);
  const ignored = world.audit.byEvent('server.cancel_ignored');
  assert.equal(ignored.length, 1);
  assert.equal(ignored[0].requestId, 4);
});

test('host re-authenticates once on 401 when autoReauth is enabled', async () => {
  const world = await createConnectedWorld({ autoReauth: true });
  const first = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(first.status, 'ok');
  const revokedJti = world.as.peek(world.host.token).jti;
  world.as.revoke(world.host.token);
  const second = await world.host.callTool('get_ticket', { ticket_id: 'T-101' });
  assert.equal(second.status, 'ok');
  assert.equal(second.structuredContent.ticket_id, 'T-101');
  assert.equal(world.audit.byEvent('host.auth_rejected').length, 1);
  assert.equal(world.audit.byEvent('host.token_ready').filter((e) => e.reason === 'reauth').length, 1);
  assert.equal(world.user.calls.consent, 2);
  assert.notEqual(world.as.peek(world.host.token).jti, revokedJti);
});
