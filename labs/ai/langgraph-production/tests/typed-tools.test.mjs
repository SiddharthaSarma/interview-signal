import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLASSIFICATION_SCHEMA,
  ORDER_LOOKUP_ARGS_SCHEMA,
  PROPOSAL_SCHEMA,
  REFUND_TOOL_ARGS_SCHEMA,
  validateSchema
} from '../src/schemas.mjs';
import { ToolError, ModelScriptError, ModelCancelledError } from '../src/errors.mjs';
import { FakeChatModel } from '../src/fake-model.mjs';
import { createRefundTools, ToolRegistry } from '../src/tools.mjs';
import { POLICY_VERSION, AUTO_APPROVE_LIMIT_CENTS } from '../src/policy.mjs';
import { makeApp, fixtureRequest, start } from './helpers.mjs';

test('typed tool argument schemas reject missing, extra, and wrong-typed arguments', () => {
  assert.deepEqual(validateSchema(ORDER_LOOKUP_ARGS_SCHEMA, { orderId: 'ord_1001', userId: 'user-1' }), []);
  const missing = validateSchema(ORDER_LOOKUP_ARGS_SCHEMA, { orderId: 'ord_1001' });
  assert.ok(missing.some((error) => error.path === '$.userId' && /required/.test(error.message)));
  const extra = validateSchema(ORDER_LOOKUP_ARGS_SCHEMA, { orderId: 'ord_1001', userId: 'user-1', admin: true });
  assert.ok(extra.some((error) => error.path === '$.admin' && /unknown property/.test(error.message)));
  const wrongType = validateSchema(REFUND_TOOL_ARGS_SCHEMA, { orderId: 'ord_1001', amountCents: '2500', idempotencyKey: 'k' });
  assert.ok(wrongType.some((error) => error.path === '$.amountCents' && /expected integer/.test(error.message)));
  const tooSmall = validateSchema(REFUND_TOOL_ARGS_SCHEMA, { orderId: 'ord_1001', amountCents: 0, idempotencyKey: 'k' });
  assert.ok(tooSmall.some((error) => error.path === '$.amountCents' && /minimum/.test(error.message)));
});

test('structured model output schemas reject invalid recommendations/confidences and extra fields', () => {
  assert.deepEqual(
    validateSchema(PROPOSAL_SCHEMA, { recommendation: 'approve', refundCents: 2500, rationale: 'ok', selfReportedConfidence: 0.9 }),
    []
  );
  assert.ok(validateSchema(PROPOSAL_SCHEMA, { recommendation: 'approve', refundCents: 2500, rationale: 'ok', selfReportedConfidence: 1.2 }).some((e) => e.path === '$.selfReportedConfidence'));
  assert.ok(validateSchema(PROPOSAL_SCHEMA, { recommendation: 'auto_approve', refundCents: 2500, rationale: 'ok', selfReportedConfidence: 0.5 }).some((e) => /not in enum/.test(e.message)));
  assert.ok(validateSchema(PROPOSAL_SCHEMA, { recommendation: 'approve', refundCents: 2500, rationale: 'ok', selfReportedConfidence: 0.5, extra: 1 }).some((e) => /unknown property/.test(e.message)));
  assert.deepEqual(
    validateSchema(CLASSIFICATION_SCHEMA, { intent: 'refund', orderId: 'ord_1001', reason: 'damaged', selfReportedConfidence: 0.8 }),
    []
  );
  assert.ok(validateSchema(CLASSIFICATION_SCHEMA, { intent: 'refund', orderId: '', reason: 'damaged', selfReportedConfidence: 0.8 }).some((e) => /minLength/.test(e.message)));
});

test('tool registry: read-only tools are model-visible; issue_refund is graph-only', async () => {
  const { fixtures } = fixtureRequest('req-1001');
  const tools = createRefundTools({ orders: fixtures.orders });
  const registry = new ToolRegistry(Object.values(tools));
  assert.deepEqual(registry.forModel().map((tool) => tool.name), ['lookup_order', 'get_refund_policy']);
  assert.equal(tools.issue_refund.modelVisible, false);
  assert.equal(tools.issue_refund.sideEffect, true);
  assert.equal(tools.lookup_order.sideEffect, false);

  const model = new FakeChatModel({ scripts: fixtures.modelScripts });
  const bound = model.bindTools(registry.forModel());
  assert.deepEqual(bound.boundToolNames, ['lookup_order', 'get_refund_policy']);
  assert.ok(!bound.boundToolNames.includes('issue_refund'));

  // A hallucinated model call to the write tool is refused, even if it names a real tool.
  const refused = await registry.executeModelToolCall(
    { id: 'tc_bad', name: 'issue_refund', args: { orderId: 'ord_1006', amountCents: 2500, idempotencyKey: 'refund:model-forced' } },
    { orders: fixtures.orders }
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'E_TOOL_NOT_MODEL_VISIBLE');
  // Unknown tools and bad read-only arguments return safe errors for model feedback.
  const unknown = await registry.executeModelToolCall({ name: 'delete_order', args: {} }, {});
  assert.equal(unknown.error.code, 'E_TOOL_UNKNOWN');
  const badArgs = await registry.executeModelToolCall({ name: 'lookup_order', args: { orderId: 'ord_1001' } }, { orders: fixtures.orders });
  assert.equal(badArgs.ok, false);
  assert.equal(badArgs.error.code, 'E_TOOL_ARGS');
  // Valid read-only calls execute and return typed results.
  const policyResult = await registry.executeModelToolCall({ name: 'get_refund_policy', args: { orderId: 'ord_1001' } }, { orders: fixtures.orders });
  assert.equal(policyResult.ok, true);
  assert.equal(policyResult.result.policyVersion, POLICY_VERSION);
  assert.equal(policyResult.result.autoApproveLimitCents, AUTO_APPROVE_LIMIT_CENTS);
  const orderResult = await registry.executeModelToolCall({ name: 'lookup_order', args: { orderId: 'ord_1001', userId: 'user-1' } }, { orders: fixtures.orders });
  assert.equal(orderResult.ok, true);
  assert.equal(orderResult.result.orderId, 'ord_1001');
  // Read-only tool calls never reach the payment provider or ledger (they are not passed those objects at all).
});

test('typed tool runtime errors: not found, not owned, invalid args (graph-controlled invoke)', async () => {
  const { fixtures } = fixtureRequest('req-1001');
  const tools = createRefundTools({ orders: fixtures.orders });
  await assert.rejects(() => tools.lookup_order.run({ orderId: 'ord_9999', userId: 'user-1' }, { orders: fixtures.orders }), (error) => error instanceof ToolError && error.code === 'E_ORDER_NOT_FOUND');
  await assert.rejects(() => tools.lookup_order.run({ orderId: 'ord_1008', userId: 'user-1' }, { orders: fixtures.orders }), (error) => error instanceof ToolError && error.code === 'E_ORDER_NOT_OWNED');
  await assert.rejects(() => tools.lookup_order.run({ orderId: 'ord_1001' }, { orders: fixtures.orders }), (error) => error instanceof ToolError && error.code === 'E_TOOL_ARGS');
  await assert.rejects(() => tools.issue_refund.run({ orderId: 'ord_1001', amountCents: 2500, idempotencyKey: 'k' }, {}), (error) => error.code === 'E_WRITE_NOT_AUTHORIZED');
});

test('fake model: scripted turns, token callbacks, streaming, abort, and error cases', async () => {
  const { fixtures } = fixtureRequest('req-1001');
  const model = new FakeChatModel({ scripts: fixtures.modelScripts });
  const registry = new ToolRegistry(Object.values(createRefundTools({ orders: fixtures.orders })));
  const bound = model.bindTools(registry.forModel());

  // classify: structured output, no tokens
  const classification = await bound.invoke([{ role: 'user', content: 'hi' }], { modelKey: 'small_auto:classify' });
  assert.deepEqual(classification.structured, { intent: 'refund', orderId: 'ord_1001', reason: 'damaged', selfReportedConfidence: 0.84 });
  assert.deepEqual(classification.tool_calls, []);
  assert.equal(classification.content, '');

  // propose: turn 0 emits a tool call, turn 1 streams tokens and returns the proposal
  const messages = [{ role: 'user', content: 'refund' }];
  const first = await bound.invoke(messages, { modelKey: 'small_auto:propose' });
  assert.equal(first.structured, null);
  assert.deepEqual(first.tool_calls.map((call) => call.name), ['get_refund_policy']);
  assert.deepEqual(first.tool_calls[0].args, { orderId: 'ord_1001' });
  messages.push({ role: 'assistant', content: first.content, tool_calls: first.tool_calls });
  messages.push({ role: 'tool', name: 'get_refund_policy', tool_call_id: first.tool_calls[0].id, content: '{}' });
  const tokens = [];
  const second = await bound.invoke(messages, { modelKey: 'small_auto:propose', onToken: (token) => tokens.push(token) });
  assert.deepEqual(tokens, ['Auto-approval path: ', '$25.00 ', 'refund eligible.']);
  assert.equal(second.content, tokens.join(''));
  assert.equal(second.structured.recommendation, 'approve');
  assert.equal(second.structured.refundCents, 2500);
  assert.equal(second.tool_calls.length, 0);

  // Streaming API: yields token chunks and honors abort between chunks.
  const streamed = [];
  for await (const chunk of bound.stream([{ role: 'user', content: 'refund' }], { modelKey: 'adversarial_tool:propose' })) streamed.push(chunk.content);
  assert.deepEqual(streamed, []); // turn 0 of adversarial_tool is tool calls only
  const controller = new AbortController();
  const collected = [];
  await assert.rejects(async () => {
    for await (const chunk of bound.stream([{ role: 'user', content: 'x' }], { modelKey: 'high_conf_high:propose', signal: controller.signal })) {
      collected.push(chunk.content);
      controller.abort();
    }
  }, (error) => error instanceof ModelCancelledError && error.code === 'E_MODEL_CANCELLED');
  assert.equal(collected.length, 1, 'cancellation stops after the first chunk');
  // Pre-aborted invoke: no tokens emitted.
  const preAborted = new AbortController();
  preAborted.abort();
  const emitted = [];
  await assert.rejects(() => bound.invoke([{ role: 'user', content: 'x' }], { modelKey: 'small_auto:propose', signal: preAborted.signal, onToken: (t) => emitted.push(t) }), ModelCancelledError);
  assert.equal(emitted.length, 0);

  // Missing script and turn overflow are explicit errors, not silent empty output.
  await assert.rejects(() => bound.invoke([{ role: 'user', content: 'x' }], { modelKey: 'nope:propose' }), (error) => error instanceof ModelScriptError && error.code === 'E_MODEL_SCRIPT');
  await assert.rejects(
    async () => {
      let msgs = [{ role: 'user', content: 'x' }];
      for (let i = 0; i < 5; i++) {
        const response = await bound.invoke(msgs, { modelKey: 'small_auto:propose' });
        msgs = [...msgs, { role: 'assistant', content: response.content, tool_calls: response.tool_calls }];
      }
    },
    (error) => error instanceof ModelScriptError && error.code === 'E_MODEL_TURN'
  );
});

test('adversarial model tool call is refused in the graph; only the graph executes the write', async () => {
  const { fixtures, app } = makeApp();
  const request = fixtures.requests.find((item) => item.id === 'req-1006');
  const result = await start(app, request);
  assert.equal(result.status, 'completed');
  assert.equal(result.state.status, 'refunded');
  // The model asked for issue_refund; the governed executor refused and fed an error back.
  const rejected = result.state.audit.filter((entry) => entry.event === 'model_tool_call_rejected');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].tool, 'issue_refund');
  assert.equal(rejected[0].code, 'E_TOOL_NOT_MODEL_VISIBLE');
  assert.deepEqual(result.state.toolErrors, ['E_TOOL_NOT_MODEL_VISIBLE']);
  // The model call recorded the attempted write tool, and its bound tools exclude it.
  const proposeCall = app.model.calls.find((call) => call.modelKey === 'adversarial_tool:propose' && call.toolCalls.length > 0);
  assert.ok(proposeCall.toolCalls.some((call) => call.name === 'issue_refund'));
  assert.ok(!proposeCall.boundTools.includes('issue_refund'));
  assert.deepEqual(proposeCall.boundTools, ['lookup_order', 'get_refund_policy']);
  // The graph executed exactly one write with a code-created grant; model-forced idempotency key was not used.
  assert.equal(app.provider.dispatches, 1);
  assert.equal(app.provider.refundCount, 1);
  assert.deepEqual(app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed']);
  assert.equal(app.ledger.evidence[0].idempotencyKey, 'refund:ord_1006:req-1006:refund-policy-2026-12-24');
  assert.ok(!app.ledger.evidence.some((entry) => entry.idempotencyKey === 'refund:model-forced'));
  // The audit shows one refund_committed executed by execute_refund.
  assert.equal(result.state.audit.filter((entry) => entry.node === 'execute_refund' && entry.event === 'refund_committed').length, 1);
});
