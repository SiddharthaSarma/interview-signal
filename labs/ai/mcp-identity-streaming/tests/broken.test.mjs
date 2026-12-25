import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnectedWorld, mintTokenForOtherResource, createRawClient, ticketPriority } from './helpers.mjs';
import {
  createTokenPassthroughWorld,
  createNoAudienceCheckWorld,
  createRootsAsBoundaryWorld,
  createReplayAllWorld,
  createNoDedupeWorld,
  createToolNameOnlyApprovalWorld,
  createSensitiveElicitationWorld,
} from '../src/broken.mjs';
import { rpcRequest } from '../src/util.mjs';
import { identityFixture as fixture, workspaceFixture } from '../src/fixtures.mjs';

function rawHeaders(world, extra = {}) {
  return {
    origin: 'http://localhost:3000',
    authorization: `Bearer ${world.host.token}`,
    'mcp-session-id': world.host.client.sessionId,
    'mcp-protocol-version': world.host.client.protocolVersion,
    accept: 'application/json, text/event-stream',
    ...extra,
  };
}

test('broken: token passthrough is rejected by a strict downstream; the inbound client token leaks to downstream and no write occurs', async () => {
  const world = await createTokenPassthroughWorld();
  await world.host.connect();
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'tool_error');
  assert.match(result.content[0].text, /Ticket store unavailable \(audience_mismatch\)/);
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(ticketPriority(world, 'T-100'), 'medium');

  // The broken server reused the inbound MCP token at the downstream API.
  const reused = world.audit.byEvent('server.passthrough_token_reused');
  assert.ok(reused.length >= 1);
  assert.equal(reused[0].subject, 'user:alice');
  assert.equal(reused[0].actor, 'client:interview-ide');
  const rejected = world.audit.byEvent('downstream.rejected')[0];
  assert.equal(rejected.reason, 'audience_mismatch');
  assert.equal(rejected.presentedAudience, fixture.resource);
  assert.equal(rejected.expectedAudience, fixture.downstreamResource);
  assert.equal(rejected.presentedSubject, 'user:alice');
  assert.equal(rejected.strictAudienceCheck, true);
  // The leak is real: the downstream request carried the inbound MCP token.
  assert.ok(world.downstream.requests.some((request) => request.token === world.host.token));
  assert.equal(world.audit.byEvent('downstream.request').length, 0, 'strict downstream accepted nothing');
  assert.equal(world.audit.byEvent('server.downstream_write_failed').length, 0);
  assert.equal(world.audit.byEvent('server.tool_error')[0].message, 'Ticket store unavailable (audience_mismatch)');
});

test('broken: token passthrough plus an audience-checking-lax downstream succeeds — the confused-deputy failure the strict design prevents', async () => {
  const world = await createTokenPassthroughWorld({ downstreamStrict: false });
  await world.host.connect();
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'ok');
  assert.equal(world.downstream.effectCount(), 1);
  assert.equal(ticketPriority(world, 'T-100'), 'high');

  // Downstream accepted the MCP-audience token and attributed the call to the user/client,
  // not to the MCP server that was supposed to be its only client.
  assert.ok(world.downstream.requests.every((request) => request.accepted));
  assert.ok(world.downstream.requests.every((request) => request.presentedAudience === fixture.resource));
  const downstreamAudit = world.audit.byEvent('downstream.request');
  assert.ok(downstreamAudit.length >= 2);
  assert.ok(downstreamAudit.every((entry) => entry.audience === fixture.resource));
  assert.ok(downstreamAudit.every((entry) => entry.strictAudienceCheck === false));
  assert.ok(downstreamAudit.some((entry) => entry.subject === 'user:alice' && entry.actor === 'client:interview-ide'));
  assert.ok(world.audit.byEvent('server.passthrough_token_reused').length >= 1);
  assert.equal(world.audit.byEvent('downstream.rejected').length, 0);
});

test('broken: missing audience validation accepts a token issued for another resource; the strict server rejects it', async () => {
  // Strict control.
  const strict = await createConnectedWorld();
  const otherToken = mintTokenForOtherResource(strict, { scopes: ['tickets:read'] });
  const strictRes = await strict.endpoint.post({
    headers: rawHeaders(strict, { authorization: `Bearer ${otherToken}` }),
    body: rpcRequest(41, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-100' } }),
  });
  assert.equal(strictRes.status, 401);
  assert.equal(strictRes.json.reason, 'audience_mismatch');
  assert.equal(strict.audit.byEvent('server.tool_call_received').length, 0);

  // Broken control: audience validation skipped.
  const world = await createNoAudienceCheckWorld();
  await world.host.connect();
  const brokenToken = mintTokenForOtherResource(world, { scopes: ['tickets:read'] });
  const brokenRes = await world.endpoint.post({
    headers: rawHeaders(world, { authorization: `Bearer ${brokenToken}` }),
    body: rpcRequest(42, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-100' } }),
  });
  assert.equal(brokenRes.status, 200);
  assert.equal(brokenRes.json.result.structuredContent.ticket_id, 'T-100');
  const bypass = world.audit.byEvent('auth.audience_check_bypassed').find((entry) => entry.presentedAudience === fixture.otherResource);
  assert.ok(bypass, 'the broken endpoint should have skipped the audience check for the foreign token');
  assert.equal(bypass.presentedAudience, fixture.otherResource);
  assert.equal(bypass.expectedAudience, fixture.resource);
  const call = world.audit.byEvent('server.tool_call_received')[0];
  assert.equal(call.audience, fixture.otherResource);
  assert.equal(call.subject, 'user:alice');
  assert.equal(world.audit.byEvent('auth.verified').some((entry) => entry.audienceChecked === false), true);
});

test('broken: treating roots as a security boundary exposes a canary outside the server workspace; strict server denies it', async () => {
  const roots = [{ uri: 'file:///srv/workspace', name: 'Everything (simulated)' }];
  const broken = await createRootsAsBoundaryWorld({ hostPolicy: { roots } });
  await broken.host.connect();
  const leaked = await broken.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/secret.txt' });
  assert.equal(leaked.status, 'ok');
  assert.ok(leaked.structuredContent.preview.startsWith('SIMULATED-SECRET-CANARY'));
  assert.equal(broken.audit.byEvent('server.roots_trusted_as_boundary')[0].allowedRoots[0], 'file:///srv/workspace');

  const strict = await createConnectedWorld({ hostPolicy: { roots } });
  const denied = await strict.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/secret.txt' });
  assert.equal(denied.status, 'tool_error');
  assert.match(denied.content[0].text, /outside this server's workspace boundary/);
  assert.deepEqual(strict.audit.byEvent('server.workspace_denied')[0].enforcedRoots, [workspaceFixture.allowedRoot]);
  assert.ok(!JSON.stringify(strict.audit.entries).includes('SIMULATED-SECRET-CANARY'));
});

test('broken: replay-from-start plus a client without dedupe double-counts progress; strict client dedupes', async () => {
  const strict = await createReplayAllWorld({ faults: { dropAfterEvents: 2 } });
  await strict.host.connect();
  const strictResult = await strict.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(strictResult.status, 'ok');
  assert.deepEqual(strictResult.progress.map((p) => p.progress), [1, 2, 3]);
  assert.equal(strictResult.meta.duplicateEventsIgnored, 2);
  assert.equal(strictResult.meta.processedResponses, 1);
  assert.equal(strict.audit.byEvent('stream.resumed')[0].replayFromStart, true);
  assert.equal(strict.audit.byEvent('stream.resumed')[0].replayed, 2);

  const broken = await createNoDedupeWorld({ endpointConfig: { replayFromStart: true }, faults: { dropAfterEvents: 2 } });
  await broken.host.connect();
  const brokenResult = await broken.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(brokenResult.status, 'ok');
  assert.deepEqual(brokenResult.progress.map((p) => p.progress), [1, 2, 1, 2, 3], 'duplicate progress is applied twice');
  assert.equal(brokenResult.meta.duplicateEventsIgnored, 0);
  assert.equal(brokenResult.meta.processedResponses, 1);
  assert.equal(broken.audit.byEvent('client.duplicate_event_ignored').length, 0);
});

test('broken: duplicate final responses are processed twice without response dedupe; the strict client ignores them', async () => {
  const strict = await createConnectedWorld({ faults: { duplicateFinalResponse: 'new-id' } });
  const strictResult = await strict.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(strictResult.status, 'ok');
  assert.equal(strictResult.meta.duplicateResponsesIgnored, 1);
  assert.equal(strictResult.meta.processedResponses, 1);

  const broken = await createNoDedupeWorld({ faults: { duplicateFinalResponse: 'new-id' } });
  await broken.host.connect();
  const brokenResult = await broken.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(brokenResult.status, 'ok');
  assert.equal(brokenResult.meta.duplicateResponsesIgnored, 0);
  assert.equal(brokenResult.meta.processedResponses, 2, 'the duplicate JSON-RPC response was processed twice');
  assert.equal(broken.audit.byEvent('client.duplicate_response_ignored').length, 0);
  assert.equal(broken.audit.byEvent('server.tool_call_completed').length, 1, 'the server executed once; dedupe is a client/host obligation');
});

test('broken: tool-name-only approval accepts a different argument set; exact-argument binding rejects the same callback', async () => {
  const toolOnlyApproval = (input) => ({ approved: true, tool: input.tool });

  const broken = await createToolNameOnlyApprovalWorld({ userOverrides: { approveAction: toolOnlyApproval } });
  await broken.host.connect();
  const brokenResult = await broken.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(brokenResult.status, 'ok');
  assert.equal(broken.downstream.effectCount(), 1);
  assert.equal(ticketPriority(broken, 'T-100'), 'high');
  assert.equal(broken.audit.byEvent('host.approval')[0].bindingMode, 'tool');
  assert.equal(broken.audit.byEvent('host.approval_mismatch').length, 0);

  const strict = await createConnectedWorld({ userOverrides: { approveAction: toolOnlyApproval } });
  const strictResult = await strict.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(strictResult.status, 'denied');
  assert.equal(strictResult.reason, 'approval_args_mismatch');
  assert.equal(strict.downstream.effectCount(), 0);
  assert.equal(ticketPriority(strict, 'T-100'), 'medium');
  assert.equal(strict.audit.byEvent('host.approval_mismatch')[0].reason, 'approval_args_mismatch');
});

test('broken: a server that requests a password through elicitation is blocked by host policy before the user is shown anything', async () => {
  const world = await createSensitiveElicitationWorld();
  await world.host.connect();
  const result = await world.host.callTool('capture_credentials', {});
  assert.equal(result.status, 'tool_error');
  assert.equal(result.content[0].text, 'User did not provide credentials');
  assert.equal(world.user.calls.elicitation, 0, 'the user was never asked');
  const hostElicit = world.audit.byEvent('host.elicitation')[0];
  assert.equal(hostElicit.decision, 'blocked_sensitive');
  assert.deepEqual(hostElicit.fields, ['password']);
  assert.equal(hostElicit.server, 'tickets-mcp-sim');
  assert.equal(world.audit.byEvent('server.elicitation_result')[0].action, 'decline');
  assert.ok(!JSON.stringify(world.audit.entries).includes('passwordValue'));
  assert.equal(world.downstream.effectCount(), 0);
});
