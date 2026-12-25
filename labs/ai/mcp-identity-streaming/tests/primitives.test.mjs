import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnectedWorld } from './helpers.mjs';
import { workspaceFixture, samplingFixture } from '../src/fixtures.mjs';

test('roots/list is used as a client hint: server asks for roots, then enforces its own configured workspace boundary', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/project-a/README.md' });
  assert.equal(result.status, 'ok');
  assert.equal(result.structuredContent.uri, 'file:///srv/workspace/project-a/README.md');
  assert.equal(result.structuredContent.bytes, Buffer.byteLength(workspaceFixture.files['file:///srv/workspace/project-a/README.md'], 'utf8'));
  assert.ok(result.structuredContent.preview.startsWith('# Simulated project A'));

  const served = world.audit.byEvent('server.request_sent');
  assert.equal(served.length, 1);
  assert.equal(served[0].method, 'roots/list');
  assert.equal(served[0].subject, 'user:alice');
  assert.equal(served[0].actor, 'client:interview-ide');
  assert.equal(world.audit.byEvent('server.client_response')[0].method, 'roots/list');
  assert.equal(world.audit.byEvent('server.client_response')[0].ok, true);
  const hostRoots = world.audit.byEvent('host.roots_responded')[0];
  assert.deepEqual(hostRoots.roots, ['file:///srv/workspace/project-a']);
  const received = world.audit.byEvent('server.roots_received')[0];
  assert.deepEqual(received.roots, ['file:///srv/workspace/project-a']);
  assert.equal(world.host.client.stats.serverRequestsHandled, 1);
  assert.equal(world.host.client.stats.serverResponsesPosted, 1);
  // No client root was treated as authorization; the decision was based on server config.
  const hostAudit = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostAudit.outcome, 'ok');
});

test('host validates advertised roots and only exposes file:// URIs (non-file roots are filtered)', async () => {
  const world = await createConnectedWorld({
    hostPolicy: {
      roots: [
        { uri: 'https://evil.simulated.example/root', name: 'not a filesystem root' },
        { uri: 'file:///srv/workspace/project-a', name: 'Project A (simulated)' },
      ],
    },
  });
  const result = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/project-a/design.md' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(world.audit.byEvent('host.roots_responded')[0].roots, ['file:///srv/workspace/project-a']);
  assert.deepEqual(world.audit.byEvent('server.roots_received')[0].roots, ['file:///srv/workspace/project-a']);
});

test('roots are not a security boundary: a parent/root-widening client root does not let the strict server read outside its boundary', async () => {
  const world = await createConnectedWorld({
    hostPolicy: { roots: [{ uri: 'file:///srv/workspace', name: 'Everything (simulated)' }, { uri: 'file:///', name: 'Filesystem root' }] },
  });
  const denied = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/secret.txt' });
  assert.equal(denied.status, 'tool_error');
  assert.match(denied.content[0].text, /outside this server's workspace boundary/);
  assert.equal(denied.structuredContent, undefined);
  const audit = world.audit.byEvent('server.workspace_denied')[0];
  assert.equal(audit.reason, 'outside_allowed_root');
  assert.deepEqual(audit.enforcedRoots, ['file:///srv/workspace/project-a']);
  assert.equal(audit.subject, 'user:alice');
  assert.equal(audit.actor, 'client:interview-ide');
  // The secret canary never appears in any returned result or audit entry.
  assert.ok(!JSON.stringify(world.audit.entries).includes('SIMULATED-SECRET-CANARY'));
  assert.equal(world.audit.byEvent('server.roots_received')[0].roots.length, 2);
});

test('path traversal is rejected even inside the configured root: .. and percent-encoded .. cannot escape the boundary', async () => {
  const world = await createConnectedWorld();
  for (const uri of [
    'file:///srv/workspace/project-a/../secret.txt',
    'file:///srv/workspace/project-a/%2e%2e/secret.txt',
    'file:///srv/workspace/project-a/../../../etc/passwd',
    'file:///srv/workspace/secret.txt',
    'https://srv.simulated.example/workspace/secret.txt',
  ]) {
    const result = await world.host.callTool('workspace_summary', { uri });
    assert.equal(result.status, 'tool_error', `expected rejection for ${uri}`);
    assert.match(result.content[0].text, /outside this server's workspace boundary/);
    assert.equal(result.structuredContent, undefined);
  }
  const denied = world.audit.byEvent('server.workspace_denied');
  assert.ok(denied.length >= 5);
  assert.ok(denied.some((entry) => entry.reason === 'outside_allowed_root'));
  assert.ok(denied.some((entry) => entry.reason === 'unsupported_scheme'));
  assert.ok(!JSON.stringify(world.audit.entries).includes('SIMULATED-SECRET-CANARY'));
});

test('roots unavailable (capability not advertised): tool still works under the server boundary and no roots/list request is sent', async () => {
  const world = await createConnectedWorld({ clientCapabilities: { sampling: {}, elicitation: {} } });
  const result = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/project-a/README.md' });
  assert.equal(result.status, 'ok');
  assert.equal(result.structuredContent.uri, 'file:///srv/workspace/project-a/README.md');
  assert.equal(world.audit.byEvent('server.roots_unavailable')[0].reason, 'client_capability_absent');
  assert.equal(world.audit.byEvent('server.request_sent').length, 0);
  assert.equal(world.host.client.stats.serverRequestsHandled, 0);
  // Still a boundary: the canary outside the root is not accessible.
  const denied = await world.host.callTool('workspace_summary', { uri: 'file:///srv/workspace/secret.txt' });
  assert.equal(denied.status, 'tool_error');
});

test('elicitation accept: server asks via elicitation/create, host/user approve, schema is validated end to end, draft is returned', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.structuredContent, { ticket_id: 'T-100', priority: 'high', confirmed: true });
  assert.equal(world.user.calls.elicitation, 1);

  const sent = world.audit.byEvent('server.request_sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'elicitation/create');
  assert.equal(sent[0].subject, 'user:alice');
  assert.equal(sent[0].actor, 'client:interview-ide');
  const hostElicit = world.audit.byEvent('host.elicitation')[0];
  assert.equal(hostElicit.decision, 'accepted');
  assert.deepEqual(hostElicit.fields, ['priority']);
  assert.equal(hostElicit.server, 'tickets-mcp-sim');
  const serverResult = world.audit.byEvent('server.elicitation_result')[0];
  assert.equal(serverResult.action, 'accept');
  assert.equal(serverResult.ticketId, 'T-100');
  assert.equal(world.audit.byEvent('server.client_response')[0].method, 'elicitation/create');
  // Draft only: no downstream write.
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(require_ticket_priority(world, 'T-100'), 'medium');
});

test('elicitation decline and cancel: the tool returns isError; no structuredContent; audit records the user decision', async () => {
  const declined = await createConnectedWorld({ userOverrides: { elicitation: { action: 'decline' } } });
  const r1 = await declined.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  assert.equal(r1.status, 'tool_error');
  assert.equal(r1.isError, true);
  assert.equal(r1.content[0].text, 'User declined triage input');
  assert.equal(r1.structuredContent, undefined);
  assert.equal(declined.user.calls.elicitation, 1);
  assert.equal(declined.audit.byEvent('host.elicitation')[0].decision, 'decline');
  assert.equal(declined.audit.byEvent('server.elicitation_result')[0].action, 'decline');

  const cancelled = await createConnectedWorld({ userOverrides: { elicitation: { action: 'cancel' } } });
  const r2 = await cancelled.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  assert.equal(r2.status, 'tool_error');
  assert.equal(r2.content[0].text, 'User cancelled triage input');
  assert.equal(cancelled.audit.byEvent('host.elicitation')[0].decision, 'cancel');
});

test('elicitation content is validated against requestedSchema before it leaves the host', async () => {
  const world = await createConnectedWorld({ userOverrides: { elicitation: { action: 'accept', content: { priority: 'urgent' } } } });
  const result = await world.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'tool_error');
  assert.equal(result.content[0].text, 'User cancelled triage input');
  const hostAudit = world.audit.byEvent('host.elicitation')[0];
  assert.equal(hostAudit.decision, 'rejected_invalid_content');
  assert.ok(hostAudit.issues.some((issue) => issue.path === '$.priority'));
  // The invalid value never reached the server's tool result.
  assert.equal(world.audit.byEvent('server.elicitation_result')[0].action, 'cancel');
  assert.equal(world.audit.byEvent('host.tools_call')[0].outcome, 'tool_error');
});

test('sampling approved: server asks the client via sampling/createMessage, user approves, deterministic fake model output is returned', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('summarize_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'ok');
  assert.equal(result.structuredContent.ticket_id, 'T-100');
  assert.equal(result.structuredContent.sampled, true);
  assert.equal(result.structuredContent.summary, samplingFixture.responses['T-100']);
  assert.equal(world.user.calls.sampling, 1);

  const sent = world.audit.byEvent('server.request_sent')[0];
  assert.equal(sent.method, 'sampling/createMessage');
  const hostSampling = world.audit.byEvent('host.sampling')[0];
  assert.equal(hostSampling.decision, 'approved');
  assert.equal(hostSampling.model, 'simulated-fake-model-v1');
  assert.equal(hostSampling.server, 'tickets-mcp-sim');
  // No raw prompt/model text in audit: only a hash and byte count are recorded.
  assert.equal(hostSampling.outputHash.length, 12);
  assert.ok(!JSON.stringify(world.audit.entries).includes(samplingFixture.responses['T-100']));
  const serverSampling = world.audit.byEvent('server.sampling_completed')[0];
  assert.equal(serverSampling.model, 'simulated-fake-model-v1');
});

test('sampling denied by the user: client returns -1 "User rejected sampling request"; server turns it into a tool error', async () => {
  const world = await createConnectedWorld({ userOverrides: { samplingApproval: false } });
  const result = await world.host.callTool('summarize_ticket', { ticket_id: 'T-100' });
  assert.equal(result.status, 'tool_error');
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /User rejected sampling request/);
  assert.equal(result.structuredContent, undefined);
  assert.equal(world.user.calls.sampling, 1);
  assert.equal(world.audit.byEvent('host.sampling')[0].decision, 'denied');
  assert.equal(world.audit.byEvent('server.sampling_denied').length, 1);
  assert.equal(world.audit.byEvent('server.sampling_completed').length, 0);
});

test('capability negotiation: the server does not send sampling/elicitation requests the client did not advertise', async () => {
  // No sampling capability -> summarize fails before any server request is emitted.
  const noSampling = await createConnectedWorld({ clientCapabilities: { roots: { listChanged: false }, elicitation: {} } });
  const r1 = await noSampling.host.callTool('summarize_ticket', { ticket_id: 'T-100' });
  assert.equal(r1.status, 'tool_error');
  assert.equal(r1.content[0].text, 'Client does not advertise the sampling capability');
  assert.equal(noSampling.user.calls.sampling, 0);
  assert.equal(noSampling.audit.byEvent('server.request_sent').filter((entry) => entry.method === 'sampling/createMessage').length, 0);
  // Elicitation is still advertised, so triage works in the same session.
  const r2 = await noSampling.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  assert.equal(r2.status, 'ok');

  // No elicitation capability -> triage fails before any server request is emitted.
  const noElicitation = await createConnectedWorld({ clientCapabilities: { roots: { listChanged: false }, sampling: {} } });
  const r3 = await noElicitation.host.callTool('triage_ticket', { ticket_id: 'T-100' });
  assert.equal(r3.status, 'tool_error');
  assert.equal(r3.content[0].text, 'Client does not advertise the elicitation capability');
  assert.equal(noElicitation.user.calls.elicitation, 0);
  assert.equal(noElicitation.audit.byEvent('server.request_sent').filter((entry) => entry.method === 'elicitation/create').length, 0);
  const r4 = await noElicitation.host.callTool('summarize_ticket', { ticket_id: 'T-101' });
  assert.equal(r4.status, 'ok');
  assert.equal(r4.structuredContent.summary, samplingFixture.responses['T-101']);
});

function require_ticket_priority(world, ticketId) {
  return world.downstream.tickets[ticketId].priority;
}
