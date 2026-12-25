import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnectedWorld, ticketPriority } from './helpers.mjs';

function serverEvents(world) {
  return world.audit.entries.filter((entry) => entry.source === 'server').map((entry) => entry.event);
}

test('progress notifications stream before the final structured response; result is schema-shaped', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.progress.map((p) => p.progress), [1, 2, 3]);
  assert.deepEqual(result.progress.map((p) => p.total), [3, 3, 3]);
  assert.deepEqual(result.progress.map((p) => p.message), ['loading tickets', 'grouping by priority', 'rendering rows']);
  assert.ok(result.progress.every((p) => p.progressToken === 'pt-1'));
  assert.equal(result.meta.progressToken, 'pt-1');
  assert.equal(result.meta.processedResponses, 1);
  assert.equal(result.meta.resumes, 0);

  assert.equal(result.structuredContent.report_id, 'RPT-1');
  assert.equal(result.structuredContent.tenant, 'acme');
  assert.deepEqual(result.structuredContent.rows.map((row) => row.ticket_id), ['T-100', 'T-101']);
  assert.equal(result.structuredContent.generated_at_tick, 120); // 3 simulated steps * 40 ticks
  assert.equal(world.clock.now(), 120);
  assert.equal(world.downstream.requests.length, 1); // one read-scoped downstream list call
  assert.equal(world.downstream.effects.length, 0);

  const completed = world.audit.byEvent('server.tool_call_completed')[0];
  assert.equal(completed.outcome, 'ok');
  assert.equal(completed.subject, 'user:alice');
  assert.equal(completed.progressToken, 'pt-1');
  assert.equal(world.audit.byEvent('server.tool_call_cancelled').length, 0);
  // Single tools/call POST; the SSE response stream carried progress + response.
  assert.equal(world.endpoint.log.filter((entry) => entry.messageMethod === 'tools/call').length, 1);
});

test('idle timeout is reset by progress while a hard maximum duration still cancels; timeout sends notifications/cancelled', async () => {
  // Gaps are 40 simulated ticks. With idle=50 and max=500, progress keeps the request alive.
  const okWorld = await createConnectedWorld();
  const ok = await okWorld.host.callTool('build_report', { report_id: 'RPT-1' }, { idleTimeoutMs: 50, maxDurationMs: 500 });
  assert.equal(ok.status, 'ok');
  assert.deepEqual(ok.progress.map((p) => p.progress), [1, 2, 3]);

  // With max=100, the clock reaches 120 at the third progress event -> cancel.
  const world = await createConnectedWorld();
  const cancelled = await world.host.callTool('build_report', { report_id: 'RPT-1' }, { idleTimeoutMs: 500, maxDurationMs: 100 });
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.reason, 'max_duration_exceeded');
  assert.equal(cancelled.outcome, 'no_effect');
  assert.equal(cancelled.reconcileRequired, false);
  assert.equal(cancelled.lateResponseIgnored, false);
  assert.deepEqual(cancelled.progress.map((p) => p.progress), [1, 2, 3]);
  assert.equal(cancelled.meta.cancelPostStatus, 202);
  assert.equal(world.clock.now(), 120);
  assert.deepEqual(world.downstream.requests, []);
  assert.equal(world.host.client.stats.cancellationsSent, 1);

  assert.ok(serverEvents(world).includes('server.cancel_received'));
  assert.ok(serverEvents(world).includes('server.tool_call_cancelled'));
  assert.equal(world.audit.byEvent('server.tool_call_completed').length, 0);
  const cancelAudit = world.audit.byEvent('server.cancel_received')[0];
  assert.equal(cancelAudit.subject, 'user:alice');
  assert.equal(cancelAudit.actor, 'client:interview-ide');
  assert.equal(cancelAudit.reason, 'max_duration_exceeded');
  assert.equal(cancelAudit.tool, 'build_report');
  const clientCancel = world.audit.byEvent('client.cancel_sent')[0];
  assert.equal(clientCancel.reason, 'max_duration_exceeded');
  assert.equal(clientCancel.status, 202);
  const hostCall = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostCall.outcome, 'cancelled');
  assert.equal(hostCall.client.cancellationsSent, 1);

  // Idle timeout fires when the gap since the last progress exceeds the limit.
  const idleWorld = await createConnectedWorld();
  const idle = await idleWorld.host.callTool('build_report', { report_id: 'RPT-1' }, { idleTimeoutMs: 30, maxDurationMs: 500 });
  assert.equal(idle.status, 'cancelled');
  assert.equal(idle.reason, 'idle_timeout_exceeded');
  assert.deepEqual(idle.progress.map((p) => p.progress), [1]);
  assert.equal(idleWorld.clock.now(), 40);
});

test('cancellation before commit: no downstream write; host marks a write outcome unknown (reconcile required) and the ticket is unchanged', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool(
    'update_ticket',
    { ticket_id: 'T-100', priority: 'high' },
    { onProgress: (progress) => (progress.progress === 1 ? 'cancel' : undefined) },
  );
  assert.equal(result.status, 'cancelled');
  assert.equal(result.reason, 'user_cancelled_in_progress_handler');
  assert.equal(result.outcome, 'unknown'); // host cannot know it was pre-commit without reconciling
  assert.equal(result.reconcileRequired, true);
  assert.equal(result.lateResponseIgnored, false);
  assert.deepEqual(result.progress.map((p) => p.progress), [1]);
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(ticketPriority(world, 'T-100'), 'medium');
  assert.equal(world.downstream.requests.length, 1, 'only the tenant read performed before progress 1');
  assert.equal(world.downstream.requests.filter((request) => request.operation === 'tickets.update').length, 0, 'no downstream write');
  assert.equal(world.audit.byEvent('server.cancel_received').length, 1);
  assert.equal(world.audit.byEvent('server.tool_call_cancelled').length, 1);
  assert.equal(world.audit.byEvent('server.tool_call_completed').length, 0);
  assert.equal(world.audit.byEvent('host.call_cancelled')[0].outcome, 'unknown');
  // No final response was emitted; the host must reconcile with a read before retrying.
  await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  const read = world.audit.byEvent('host.tools_call').at(-1);
  assert.equal(read.tool, 'get_ticket');
  assert.equal(read.outcome, 'ok');
});

test('cancellation race after commit: the effect is durable, the server completes, and the client ignores the late response', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool(
    'update_ticket',
    { ticket_id: 'T-100', priority: 'high' },
    { onProgress: (progress) => (progress.progress === 2 ? 'cancel' : undefined) },
  );
  assert.equal(result.status, 'cancelled');
  assert.equal(result.reason, 'user_cancelled_in_progress_handler');
  assert.equal(result.outcome, 'unknown');
  assert.equal(result.lateResponseIgnored, true);
  assert.deepEqual(result.progress.map((p) => p.progress), [1, 2]);

  // The write committed before the cancellation arrived; it is not rolled back.
  assert.equal(world.downstream.effectCount(), 1);
  assert.equal(ticketPriority(world, 'T-100'), 'high');

  // Server-side view: cancellation was observed, then the request completed normally.
  assert.equal(world.audit.byEvent('server.cancel_received').length, 1);
  assert.equal(world.audit.byEvent('server.tool_call_completed')[0].outcome, 'ok');
  assert.equal(world.audit.byEvent('server.tool_call_cancelled').length, 0);
  // Client-side view: response arrived after cancellation and was ignored.
  assert.equal(world.audit.byEvent('client.late_response_ignored').length, 1);
  assert.equal(world.host.client.stats.lateResponsesIgnored, 1);
  const hostCall = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostCall.outcome, 'cancelled');
  assert.equal(hostCall.client.lateResponsesIgnored, 1);

  // Reconcile via read: the authoritative state shows the write landed exactly once.
  const readBack = await world.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(readBack.status, 'ok');
  assert.equal(readBack.structuredContent.priority, 'high');
  assert.equal(world.downstream.effects.length, 1);
});

test('SSE reconnect + resume: a dropped stream is resumed with GET + Last-Event-ID using session, protocol and auth headers; no duplicate progress or response', async () => {
  const world = await createConnectedWorld({ faults: { dropAfterEvents: 2 } });
  const result = await world.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.progress.map((p) => p.progress), [1, 2, 3]);
  assert.equal(result.meta.resumes, 1);
  assert.equal(result.meta.duplicateEventsIgnored, 0);
  assert.equal(result.meta.processedResponses, 1);
  assert.equal(result.structuredContent.rows.length, 2);

  const gets = world.endpoint.log.filter((entry) => entry.method === 'GET');
  assert.equal(gets.length, 1);
  assert.equal(gets[0].status, 200);
  assert.equal(gets[0].lastEventId, 's1-0002');
  assert.equal(gets[0].origin, 'http://localhost:3000');
  assert.equal(gets[0].protocolVersion, '2025-06-18');
  assert.equal(gets[0].sessionRef, world.connection.sessionRef);
  assert.equal(gets[0].authJti, 'jti-1');
  assert.equal(gets[0].hasAuthorization, true);

  const resumed = world.audit.byEvent('stream.resumed')[0];
  assert.equal(resumed.streamId, 's1');
  assert.equal(resumed.lastEventId, 's1-0002');
  assert.equal(resumed.subject, 'user:alice');
  assert.equal(resumed.actor, 'client:interview-ide');
  assert.equal(resumed.replayFromStart, false);
  assert.equal(world.audit.byEvent('client.resume_requested')[0].lastEventId, 's1-0002');
  // The server never saw a second tools/call: resume is transport-level, not re-issue.
  assert.equal(world.endpoint.log.filter((entry) => entry.messageMethod === 'tools/call').length, 1);
  assert.equal(world.audit.byEvent('server.tool_call_completed').length, 1);
});

test('replay overlap: server re-sends an already-delivered event; client dedupes by event id', async () => {
  const world = await createConnectedWorld({ faults: { dropAfterEvents: 2, replayOverlap: true } });
  const result = await world.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.progress.map((p) => p.progress), [1, 2, 3], 'duplicate progress must not be counted twice');
  assert.equal(result.meta.resumes, 1);
  assert.equal(result.meta.duplicateEventsIgnored, 1);
  assert.equal(result.meta.processedResponses, 1);

  const resumed = world.audit.byEvent('stream.resumed')[0];
  assert.equal(resumed.lastEventId, 's1-0001'); // client resumed from the previous cursor
  assert.equal(resumed.replayed, 1);
  const duplicate = world.audit.byEvent('client.duplicate_event_ignored')[0];
  assert.equal(duplicate.eventId, 's1-0002');
  assert.equal(world.host.client.stats.duplicateEventsIgnored, 1);
});

test('duplicate event delivery and duplicate final responses are both suppressed by client dedupe', async () => {
  // Same event id delivered twice -> ignored by event-id dedupe.
  const sameId = await createConnectedWorld({ faults: { duplicateFinalResponse: 'same-id' } });
  const r1 = await sameId.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(r1.status, 'ok');
  assert.equal(r1.meta.duplicateEventsIgnored, 1);
  assert.equal(r1.meta.duplicateResponsesIgnored, 0);
  assert.equal(r1.meta.processedResponses, 1);
  assert.equal(sameId.audit.byEvent('client.duplicate_event_ignored').length, 1);

  // A second JSON-RPC response for the same request id (even under a new SSE event id) is ignored.
  const newId = await createConnectedWorld({ faults: { duplicateFinalResponse: 'new-id' } });
  const r2 = await newId.host.callTool('get_ticket', { ticket_id: 'T-100' });
  assert.equal(r2.status, 'ok');
  assert.equal(r2.meta.duplicateEventsIgnored, 0);
  assert.equal(r2.meta.duplicateResponsesIgnored, 1);
  assert.equal(r2.meta.processedResponses, 1);
  const dup = newId.audit.byEvent('client.duplicate_response_ignored')[0];
  assert.equal(dup.jsonRpcId, r2.meta.requestId);
  assert.equal(r2.structuredContent.ticket_id, 'T-100');
});

test('duplicate progress event delivery is ignored; progress is not double-counted', async () => {
  const world = await createConnectedWorld({ faults: { duplicateEventOrdinal: 2 } });
  const result = await world.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.progress.map((p) => p.progress), [1, 2, 3]);
  assert.equal(result.meta.duplicateEventsIgnored, 1);
  assert.equal(world.audit.byEvent('client.duplicate_event_ignored').length, 1);
});

test('session expiry on resume: GET returns 404, host re-initializes (new session) and re-issues the read', async () => {
  const world = await createConnectedWorld({ faults: { dropAfterEvents: 1, expireSessionOnResume: true } });
  const oldSessionId = world.host.client.sessionId;
  const result = await world.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(result.status, 'ok');
  assert.equal(result.structuredContent.rows.length, 2);
  assert.deepEqual(result.progress.map((p) => p.progress), [1, 2, 3]);
  const newSessionId = world.host.client.sessionId;
  assert.notEqual(newSessionId, oldSessionId);
  assert.match(newSessionId, /^sess-[0-9a-f]{20}$/);

  assert.equal(world.audit.byEvent('host.session_expired').length, 1);
  const reinit = world.audit.byEvent('host.session_reinitialized')[0];
  assert.equal(reinit.reissue, 1);
  assert.equal(reinit.tool, 'build_report');
  assert.equal(reinit.idempotencyKey, null);
  assert.equal(reinit.subject, 'user:alice');
  assert.equal(reinit.actor, 'client:interview-ide');
  assert.equal(world.audit.byEvent('server.initialize').length, 2);
  assert.equal(world.audit.byEvent('endpoint.session_missing').length, 0);
  assert.equal(world.audit.byEvent('session.created').length >= 1, true);
  // First attempt was aborted by session termination; second completed. No side effect.
  const received = world.audit.byEvent('server.tool_call_received');
  assert.equal(received.length, 2);
  assert.equal(world.audit.byEvent('server.tool_call_completed').length, 1);
  assert.equal(world.downstream.effectCount(), 0);
  assert.equal(world.audit.byEvent('host.tools_call')[0].reissues, 1);
});

test('session expiry after commit: re-issue reuses the approved idempotency key; exactly one downstream effect occurs', async () => {
  const world = await createConnectedWorld({ faults: { dropAfterEvents: 2, expireSessionOnResume: true } });
  const result = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'high' });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.structuredContent, { ticket_id: 'T-100', priority: 'high', updated: true, version: 2 });
  assert.equal(world.downstream.effectCount(), 1);
  assert.equal(ticketPriority(world, 'T-100'), 'high');
  assert.equal(world.downstream.requests.filter((request) => request.operation === 'tickets.update').length, 1);

  assert.equal(world.audit.byEvent('host.session_reinitialized')[0].reissue, 1);
  assert.ok(world.audit.byEvent('host.session_reinitialized')[0].idempotencyKey);
  const replay = world.audit.byEvent('server.idempotent_replay')[0];
  assert.equal(replay.subject, 'user:alice');
  assert.equal(replay.actor, 'client:interview-ide');
  assert.equal(replay.effectCount, 1);
  assert.equal(replay.tool, 'update_ticket');
  assert.equal(replay.idempotencyKey, world.audit.byEvent('host.session_reinitialized')[0].idempotencyKey);
  // The re-issued call returned the stored result instead of executing the write again.
  assert.equal(world.audit.byEvent('server.tool_call_received').length, 2);
  assert.equal(world.audit.byEvent('server.tool_call_completed').length, 0);
  const hostCall = world.audit.byEvent('host.tools_call')[0];
  assert.equal(hostCall.outcome, 'ok');
  assert.equal(hostCall.reissues, 1);
});

test('idempotency key semantics: identical retry replays the result; same key with different arguments is a conflict tool error', async () => {
  const world = await createConnectedWorld();
  const args = { ticket_id: 'T-100', priority: 'high', idempotency_key: 'fixed-key-100' };
  const first = await world.host.callTool('update_ticket', args);
  assert.equal(first.status, 'ok');
  assert.equal(first.structuredContent.version, 2);
  assert.equal(world.downstream.effectCount(), 1);

  const retry = await world.host.callTool('update_ticket', args);
  assert.equal(retry.status, 'ok');
  assert.deepEqual(retry.structuredContent, first.structuredContent);
  assert.equal(world.downstream.effectCount(), 1, 'retry must not write again');
  assert.equal(world.downstream.requests.filter((request) => request.operation === 'tickets.update').length, 1);
  const replay = world.audit.byEvent('server.idempotent_replay')[0];
  assert.equal(replay.idempotencyKey, 'fixed-key-100');
  assert.equal(replay.originalRequestId < retry.meta.requestId, true);

  const conflict = await world.host.callTool('update_ticket', { ticket_id: 'T-100', priority: 'low', idempotency_key: 'fixed-key-100' });
  assert.equal(conflict.status, 'tool_error');
  assert.equal(conflict.content[0].text, 'idempotency_key_conflict: this key was already used with different arguments');
  assert.equal(world.downstream.effectCount(), 1);
  assert.equal(ticketPriority(world, 'T-100'), 'high');
  assert.equal(world.audit.byEvent('server.idempotency_conflict').length, 1);
  assert.equal(world.audit.byEvent('server.idempotent_replay').length, 1);
});

test('a cancellation for an already-completed request is ignored (fire-and-forget notification, 202)', async () => {
  const world = await createConnectedWorld();
  const result = await world.host.callTool('build_report', { report_id: 'RPT-1' });
  assert.equal(result.status, 'ok');
  const late = await world.endpoint.post({
    headers: {
      origin: 'http://localhost:3000',
      authorization: `Bearer ${world.host.token}`,
      'mcp-session-id': world.host.client.sessionId,
      'mcp-protocol-version': '2025-06-18',
      accept: 'application/json, text/event-stream',
    },
    body: { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: result.meta.requestId, reason: 'too_late' } },
  });
  assert.equal(late.status, 202);
  const ignored = world.audit.byEvent('server.cancel_ignored')[0];
  assert.equal(ignored.requestId, result.meta.requestId);
  assert.equal(ignored.reason, 'unknown_or_completed');
  assert.equal(world.audit.byEvent('server.tool_call_completed').length, 1);
});
