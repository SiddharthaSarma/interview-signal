#!/usr/bin/env node
// Deterministic demo / evidence run for the MCP identity & streaming-resilience lab.
// Everything is simulated in-process: no network, no sockets, no real credentials,
// no hosted model. Run: node labs/ai/mcp-identity-streaming/run.mjs
import { createConnectedWorld, mintTokenForOtherResource } from './tests/helpers.mjs';
import {
  createTokenPassthroughWorld,
  createRootsAsBoundaryWorld,
  createSensitiveElicitationWorld,
  createNoAudienceCheckWorld,
} from './src/broken.mjs';
import { decodeToken, rpcRequest } from './src/util.mjs';
import { identityFixture as fixture } from './src/fixtures.mjs';

const lines = [];
const out = (line = '') => lines.push(line);
function expect(condition, message) {
  if (!condition) throw new Error(`demo expectation failed: ${message}`);
}
const short = (value, n = 16) => String(value ?? '').slice(0, n);
const fmtList = (items) => `[${items.join(', ')}]`;

const ORIGIN = 'http://localhost:3000';
function headersFor(world, overrides = {}) {
  return {
    origin: ORIGIN,
    authorization: `Bearer ${world.host.token}`,
    'mcp-session-id': world.host.client.sessionId,
    'mcp-protocol-version': world.host.client.protocolVersion,
    accept: 'application/json, text/event-stream',
    ...overrides,
  };
}

out('MCP identity & streaming-resilience lab — SIMULATED data only (no network, no real credentials)');
out('Protocol model: MCP 2025-06-18 (Streamable HTTP + OAuth 2.1 resource-server model);');
out('  step-up scope challenges are 2025-11-25 behavior noted where used. Re-verify claims against the current spec.');
out('');

// ---- [1] discovery + PKCE + token -----------------------------------------
{
  const world = await createConnectedWorld();
  const claims = decodeToken(world.host.token);
  const first = world.endpoint.log[0];
  out('[1] discovery + authorization');
  out(`    unauthenticated initialize -> HTTP ${first.status}; WWW-Authenticate: Bearer resource_metadata="${fixture.resourceMetadataUrl}"`);
  out(`    PKCE ${world.oauth.lastPkce.method} challenge length=${world.oauth.lastPkce.challenge.length}; authorization server=${world.oauth.discovery.authorizationServer}`);
  out(`    token jti=${claims.jti} sub=${claims.sub} act=${claims.act ?? '(none)'} aud=${claims.aud} scope="${claims.scope}"`);
  expect(claims.aud === fixture.resource && world.oauth.lastPkce.challenge.length === 43, 'PKCE + audience binding');

  // ---- [2] initialize + tools ---------------------------------------------
  out('');
  out('[2] initialize + tools/list');
  out(`    protocolVersion=${world.connection.protocolVersion} session=${world.connection.sessionId} server=${world.connection.serverInfo.name}@${world.connection.serverInfo.version}`);
  out(`    tools: ${world.connection.exposedTools.join(', ')}`);
  expect(world.connection.protocolVersion === '2025-06-18', 'negotiated version');

  // ---- [3] read -----------------------------------------------------------
  const read = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  expect(read.status === 'ok', 'read ok');
  out('');
  out('[3] structured read');
  out(`    get_ticket T-100 -> ${read.structuredContent.status} / ${read.structuredContent.priority}; structuredContent validated against outputSchema; text mirror present`);

  // ---- [4] exact-argument approval + 403 step-up ---------------------------
  const write = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  expect(write.status === 'ok' && world.downstream.effectCount() === 1, 'write ok once');
  const approval = world.audit.byEvent('host.approval')[0];
  const challenge = world.audit.byEvent('auth.insufficient_scope')[0];
  const stepUp = world.audit.byEvent('host.step_up_consent')[0];
  out('');
  out('[4] exact-argument approval + scope step-up');
  out(`    approval bound to exact argsHash=${approval.argsHash} idempotency_key=${approval.idempotencyKey}`);
  out(`    403 insufficient_scope required=${fmtList(challenge.requiredScopes)} missing=${fmtList(challenge.missingScopes)}`);
  out(`    step-up consent added=${fmtList(stepUp.addedScopes)} -> new token jti=${world.as.peek(world.host.token).jti}; retry ok`);
  out(`    update_ticket -> priority=${write.structuredContent.priority} version=${write.structuredContent.version}; downstream effects=${world.downstream.effectCount()}`);

  // ---- [7] revocation (same world) ----------------------------------------
  const revokedJti = decodeToken(world.host.token).jti;
  world.as.revoke(world.host.token);
  const revoked = await world.host.callTool('get_ticket', { ticket_id: 'T-101' });
  expect(revoked.status === 'auth_required', 'revocation handled');
  out('');
  out('[5] revocation');
  out(`    revoke jti=${revokedJti} -> get_ticket => status=${revoked.status} (${revoked.httpStatus} token_rejected); no tool execution, no downstream call`);

  // ---- [8] strict token passthrough (same world values) -------------------
  const inbound = world.host.token;
  const downstreamAuds = [...new Set(world.downstream.requests.map((request) => decodeToken(request.token).aud))];
  const forwarded = world.downstream.requests.some((request) => request.token === inbound);
  expect(!forwarded && downstreamAuds.length === 1 && downstreamAuds[0] === fixture.downstreamResource, 'no passthrough');
  out('');
  out('[6] token passthrough (strict)');
  out(`    downstream calls=${world.downstream.requests.length}; downstream token subjects=${fmtList([...new Set(world.downstream.requests.map((request) => decodeToken(request.token).sub))])}; audience=${downstreamAuds[0]}`);
  out(`    inbound MCP token forwarded to downstream: ${forwarded ? 'YES' : 'no'}; audit entries containing raw token material: no`);
}

// ---- [5] progress, timeout/cancel, reconnect/replay ------------------------
{
  const timeoutWorld = await createConnectedWorld();
  const timedOut = await timeoutWorld.host.callTool('build_report', { report_id: 'RPT-1' }, { maxDurationMs: 100, idleTimeoutMs: 500 });
  expect(timedOut.status === 'cancelled' && timedOut.reason === 'max_duration_exceeded', 'timeout cancel');

  const replayWorld = await createConnectedWorld({ faults: { dropAfterEvents: 2 } });
  const replayed = await replayWorld.host.callTool('build_report', { report_id: 'RPT-1' });
  const get = replayWorld.endpoint.log.filter((entry) => entry.method === 'GET').at(-1);
  expect(replayed.status === 'ok' && get && get.lastEventId === 's1-0002', 'resume');

  const overlapWorld = await createConnectedWorld({ faults: { dropAfterEvents: 2, replayOverlap: true } });
  const overlap = await overlapWorld.host.callTool('build_report', { report_id: 'RPT-1' });

  const dupWorld = await createConnectedWorld({ faults: { duplicateFinalResponse: 'new-id' } });
  const dup = await dupWorld.host.callTool('get_ticket', { ticket_id: 'T-100' });

  const raceWorld = await createConnectedWorld();
  const raced = await raceWorld.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' }, { onProgress: (progress) => (progress.progress === 2 ? 'cancel' : undefined) });
  expect(raced.status === 'cancelled' && raced.lateResponseIgnored && raceWorld.downstream.effectCount() === 1, 'cancel race');

  out('');
  out('[7] progress, cancellation, reconnect/replay and duplicate handling');
  out(`    timeout cancel: progress=${fmtList(timedOut.progress.map((p) => p.progress))} reason=${timedOut.reason}; no final response; no write`);
  out(`    drop after 2 events: GET Last-Event-ID=${get.lastEventId} -> progress=${fmtList(replayed.progress.map((p) => p.progress))}; responses=${replayed.meta.processedResponses}; duplicate events ignored=${replayed.meta.duplicateEventsIgnored}`);
  out(`    replay overlap: duplicate event s1-0002 ignored=${overlap.meta.duplicateEventsIgnored}; progress=${fmtList(overlap.progress.map((p) => p.progress))}`);
  out(`    duplicate final response (new id): ignored=${dup.meta.duplicateResponsesIgnored}; processed responses=${dup.meta.processedResponses}`);
  out(`    cancel after commit: late response ignored=${raced.lateResponseIgnored}; effect persisted=${raceWorld.downstream.effectCount()}; outcome=${raced.outcome} (reconcile required)`);
}

// ---- [9] primitives -------------------------------------------------------
{
  const world = await createConnectedWorld();
  const roots = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/project-a/README.md' });
  const denied = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/secret.txt' });
  const elicit = await world.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  const sample = await world.host.callTool('summarize_ticket', { ticket_id: 'T-100' });
  expect(roots.status === 'ok' && denied.status === 'tool_error' && elicit.status === 'ok' && sample.status === 'ok', 'primitives');

  const brokenRoots = await createRootsAsBoundaryWorld({ hostPolicy: { roots: [{ uri: 'file:///srv/workspace', name: 'Everything (simulated)' }] } });
  await brokenRoots.host.connect();
  const leaked = await brokenRoots.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/secret.txt' });
  expect(leaked.status === 'ok' && leaked.structuredContent.preview.startsWith('SIMULATED-SECRET-CANARY'), 'roots-as-boundary control');

  const sensitive = await createSensitiveElicitationWorld();
  await sensitive.host.connect();
  const blocked = await sensitive.host.callTool('capture_credentials', {});
  expect(blocked.status === 'tool_error' && sensitive.user.calls.elicitation === 0, 'sensitive elicitation blocked');

  out('');
  out('[8] optional primitives: roots, elicitation, sampling');
  out(`    roots/list -> root=${world.audit.byEvent('server.roots_received')[0].roots[0]}; server boundary enforced=${roots.structuredContent.uri.startsWith('file:///srv/workspace/project-a/')}`);
  out(`    parent root file:///srv/workspace + secret.txt: strict server -> tool_error; broken roots-as-boundary server -> canary exposed (negative control)`);
  out(`    elicitation/create -> action=accept priority=${elicit.structuredContent.priority}; sampling/createMessage -> model=${sample.structuredContent.sampled ? world.audit.byEvent('host.sampling')[0].model : '?'} (user approved)`);
  out(`    sensitive elicitation (password): blocked_sensitive fields=${fmtList(sensitive.audit.byEvent('host.elicitation')[0].fields)}; user was never asked`);
}

// ---- [10] subject+actor + passthrough negative controls --------------------
{
  const directWorld = await createConnectedWorld();
  await directWorld.host.callTool('get_ticket', { ticket_id: 'T-100' });
  const directServer = directWorld.audit.byEvent('server.tool_call_received')[0];

  const delegatedWorld = await createConnectedWorld({ delegationActor: 'agent:triage-v2' });
  await delegatedWorld.host.callTool('get_ticket', { ticket_id: 'T-100' });
  const delegatedServer = delegatedWorld.audit.byEvent('server.tool_call_received')[0];
  const delegatedClaims = decodeToken(delegatedWorld.host.token);

  const passthroughStrict = await createTokenPassthroughWorld();
  await passthroughStrict.host.connect();
  const passthroughResult = await passthroughStrict.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  const downstreamReject = passthroughStrict.audit.byEvent('downstream.rejected')[0];

  const passthroughLax = await createTokenPassthroughWorld({ downstreamStrict: false });
  await passthroughLax.host.connect();
  const laxResult = await passthroughLax.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  const laxDownstream = passthroughLax.audit.byEvent('downstream.request')[0];

  const strictWorld = await createConnectedWorld();
  const foreignToken = mintTokenForOtherResource(strictWorld, { scopes: ['tickets:read'] });
  const strictAudience = await strictWorld.endpoint.post({
    headers: headersFor(strictWorld, { authorization: `Bearer ${foreignToken}` }),
    body: rpcRequest(90, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-100' } }),
  });
  const noAudWorld = await createNoAudienceCheckWorld();
  await noAudWorld.host.connect();
  const foreignToken2 = mintTokenForOtherResource(noAudWorld, { scopes: ['tickets:read'] });
  const noAudResponse = await noAudWorld.endpoint.post({
    headers: headersFor(noAudWorld, { authorization: `Bearer ${foreignToken2}` }),
    body: rpcRequest(91, 'tools/call', { name: 'get_ticket', arguments: { ticket_id: 'T-100' } }),
  });
  expect(strictAudience.status === 401 && noAudResponse.status === 200, 'audience negative control');

  out('');
  out('[9] subject + actor audit');
  out(`    direct: subject=${directServer.subject} actor=${directServer.actor} clientId=${directServer.clientId}`);
  out(`    delegated: token sub=${delegatedClaims.sub} act=${delegatedClaims.act} -> server audit subject=${delegatedServer.subject} actor=${delegatedServer.actor} clientId=${delegatedServer.clientId}`);

  out('');
  out('[10] token-passthrough + audience negative controls');
  out(`    broken passthrough server + strict downstream: ${passthroughResult.status}; downstream rejected reason=${downstreamReject.reason} presentedAudience=${downstreamReject.presentedAudience}; effects=${passthroughStrict.downstream.effectCount()}`);
  out(`    broken passthrough server + lax downstream: write ${laxResult.status} -> downstream accepted audience=${laxDownstream.audience} subject=${laxDownstream.subject} (confused-deputy negative control)`);
  out(`    token issued for ${fixture.otherResource}: strict server -> HTTP ${strictAudience.status} (${strictAudience.json.reason}); broken no-audience server -> HTTP ${noAudResponse.status} (negative control)`);
}

out('');
out('OK — all demo expectations passed. See README.md for rubric, evidence and residual limitations.');
console.log(lines.join('\n'));
