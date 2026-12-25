import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_APPROVE_LIMIT_CENTS,
  POLICY_VERSION,
  assertAuthorizedGrant,
  createAuthorizationGrant,
  evaluatePolicy,
  makeApprovalRequest,
  makeIdempotencyKey,
  validateApprovalPayload
} from '../src/policy.mjs';
import { AuthorizationError } from '../src/errors.mjs';
import { FakePaymentProvider, RefundLedger } from '../src/side-effects.mjs';
import { createRefundTools } from '../src/tools.mjs';
import { fixtureRequest, makeApp, resumeWith, start } from './helpers.mjs';

const { fixtures } = fixtureRequest('req-1001');
const order = (id) => ({ ...fixtures.orders[id], riskFlags: [...fixtures.orders[id].riskFlags] });
const request = (orderId, reason = 'damaged', userId = 'user-1') => ({ requestId: 'req-test', userId, message: 'test', modelScript: 'test', orderId, reason });
const proposal = (recommendation, refundCents, confidence = 0.9) => ({ recommendation, refundCents, rationale: 'test rationale', selfReportedConfidence: confidence });

test('policy: deterministic eligibility and amount, not model confidence', () => {
  // Small eligible refund auto-approves; confidence is logged only.
  const small = evaluatePolicy({
    order: order('ord_1001'),
    request: request('ord_1001'),
    proposal: proposal('approve', 2500, 0.01)
  });
  assert.equal(small.outcome, 'authorized');
  assert.equal(small.requiresHumanApproval, false);
  assert.deepEqual(small.approvalTriggers, []);
  assert.equal(small.authorizedCents, 2500);
  assert.equal(small.modelAdvisory.selfReportedConfidence, 0.01);
  assert.equal(small.modelAdvisory.loggedOnly, true);

  // Over the auto-approval limit => human approval required, regardless of confidence 0.99.
  const big = evaluatePolicy({
    order: order('ord_1002'),
    request: request('ord_1002', 'late'),
    proposal: proposal('approve', 18000, 0.99)
  });
  assert.equal(big.outcome, 'authorized');
  assert.equal(big.requiresHumanApproval, true);
  assert.deepEqual(big.approvalTriggers, ['amount_over_auto_limit']);
  assert.equal(big.authorizedCents, 18000);
  assert.equal(big.modelAdvisory.selfReportedConfidence, 0.99);
  assert.equal(big.autoApproveLimitCents, AUTO_APPROVE_LIMIT_CENTS);

  // Confidence 0.01 vs 0.99 yields identical policy output apart from the logged advisory number.
  const low = evaluatePolicy({ order: order('ord_1002'), request: request('ord_1002', 'late'), proposal: proposal('approve', 18000, 0.01) });
  const high = evaluatePolicy({ order: order('ord_1002'), request: request('ord_1002', 'late'), proposal: proposal('approve', 18000, 0.99) });
  const stripConfidence = (decision) => ({ ...decision, modelAdvisory: { ...decision.modelAdvisory, selfReportedConfidence: null } });
  assert.deepEqual(stripConfidence(low), stripConfidence(high));
  assert.equal(low.modelAdvisory.selfReportedConfidence, 0.01);
  assert.equal(high.modelAdvisory.selfReportedConfidence, 0.99);
});

test('policy: model can add caution (escalate) or veto (deny) but never grant or raise the amount', () => {
  // Same facts as the small auto-approve case, but the model asks for human review.
  const escalated = evaluatePolicy({
    order: order('ord_1007'),
    request: request('ord_1007'),
    proposal: proposal('escalate', 2500, 0.1)
  });
  assert.equal(escalated.outcome, 'authorized');
  assert.equal(escalated.requiresHumanApproval, true);
  assert.deepEqual(escalated.approvalTriggers, ['model_requested_escalation']);
  assert.equal(escalated.modelAdvisory.effect, 'adds_human_review');

  // Model recommends deny on a deterministically eligible small refund: no write.
  const vetoed = evaluatePolicy({
    order: order('ord_1010'),
    request: request('ord_1010'),
    proposal: proposal('deny', 2500, 0.99)
  });
  assert.equal(vetoed.outcome, 'deny');
  assert.ok(vetoed.reasons.includes('model_recommendation_deny'));
  assert.equal(vetoed.authorizedCents, 0);
  assert.equal(vetoed.requiresHumanApproval, false);
  assert.equal(vetoed.modelAdvisory.effect, 'veto_no_write');

  // Model recommends approve with confidence 0.99 for a non-delivered order: still denied.
  const ineligible = evaluatePolicy({
    order: order('ord_1004'),
    request: request('ord_1004'),
    proposal: proposal('approve', 2500, 0.99)
  });
  assert.equal(ineligible.outcome, 'deny');
  assert.deepEqual(ineligible.reasons, ['not_delivered']);
  assert.equal(ineligible.authorizedCents, 0);

  // Model proposes more than the deterministic entitlement: denied, amount unchanged (0).
  const inflated = evaluatePolicy({
    order: order('ord_1006'),
    request: request('ord_1006'),
    proposal: proposal('approve', 9999, 0.99)
  });
  assert.equal(inflated.outcome, 'deny');
  assert.deepEqual(inflated.reasons, ['amount_mismatch']);
  assert.equal(inflated.authorizedCents, 0);
  assert.equal(inflated.entitlementCents, 2500);

  // Ownership and already-refunded checks are deterministic.
  assert.deepEqual(evaluatePolicy({ order: order('ord_1008'), request: request('ord_1008'), proposal: proposal('approve', 2500) }).reasons, ['not_owner']);
  assert.deepEqual(evaluatePolicy({ order: order('ord_1005'), request: request('ord_1005'), proposal: proposal('approve', 2500) }).reasons, ['already_refunded']);
  // Risk flags and billing disputes are deterministic approval triggers.
  const risky = evaluatePolicy({
    order: order('ord_1003'),
    request: request('ord_1003', 'billing_dispute'),
    proposal: proposal('approve', 25000, 0.2)
  });
  assert.equal(risky.outcome, 'authorized');
  assert.equal(risky.requiresHumanApproval, true);
  assert.deepEqual(risky.approvalTriggers, ['amount_over_auto_limit', 'risk_flags', 'billing_dispute']);
  // Missing/invalid proposal or order cannot authorize anything.
  assert.equal(evaluatePolicy({ order: order('ord_1001'), request: request('ord_1001'), proposal: null }).outcome, 'deny');
  assert.ok(evaluatePolicy({ order: order('ord_1001'), request: request('ord_1001'), proposal: null }).reasons.includes('invalid_model_proposal'));
  assert.deepEqual(evaluatePolicy({ order: null, request: request('ord_9999'), proposal: proposal('approve', 2500) }).reasons, ['order_missing']);
});

test('approval payload validation: order, amount, policy version, reviewer and decision must match', () => {
  const expected = makeApprovalRequest({
    request: { ...request('ord_1002', 'late'), requestId: 'req-1002' },
    order: order('ord_1002'),
    decision: evaluatePolicy({ order: order('ord_1002'), request: request('ord_1002', 'late'), proposal: proposal('approve', 18000, 0.99) })
  });
  assert.equal(expected.type, 'refund_approval');
  assert.equal(expected.amountCents, 18000);
  assert.equal(expected.policyVersion, POLICY_VERSION);
  assert.deepEqual(expected.approvalTriggers, ['amount_over_auto_limit']);

  const approved = validateApprovalPayload(fixtures.approvals.approve_1002, expected);
  assert.equal(approved.ok, true);
  assert.equal(approved.approval.valid, true);
  assert.equal(approved.approval.decision, 'approve');
  assert.equal(approved.approval.reviewerId, 'reviewer-7');
  const denied = validateApprovalPayload(fixtures.approvals.deny_1002, expected);
  assert.equal(denied.ok, true);
  assert.equal(denied.approval.decision, 'deny');
  assert.equal(denied.approval.valid, true);

  for (const [label, payload, expectedPath] of [
    ['wrong amount', fixtures.approvals.approve_wrong_amount_1002, '$.amountCents'],
    ['wrong order', fixtures.approvals.approve_wrong_order_1002, '$.orderId']
  ]) {
    const result = validateApprovalPayload(payload, expected);
    assert.equal(result.ok, false, label);
    assert.equal(result.approval.decision, 'invalid');
    assert.equal(result.approval.valid, false);
    assert.ok(result.errors.some((error) => error.path === expectedPath && error.code === 'E_APPROVAL_MISMATCH'), label);
  }
  const malformed = validateApprovalPayload({ ...fixtures.approvals.approve_1007, decision: 'approve_all' }, expected);
  assert.equal(malformed.ok, false);
  assert.ok(malformed.errors.some((error) => error.path === '$.decision' && /not in enum/.test(error.message)));
  // Missing reviewer is a schema error.
  const noReviewer = validateApprovalPayload({ ...fixtures.approvals.approve_1002, reviewerId: '' }, expected);
  assert.equal(noReviewer.ok, false);
  assert.ok(noReviewer.errors.some((error) => error.path === '$.reviewerId'));
});

test('authorization grants: created only in code; missing/mismatched/forged grants are refused', () => {
  const req = { ...request('ord_1002', 'late'), requestId: 'req-1002' };
  const ord = order('ord_1002');
  const key = makeIdempotencyKey({ orderId: 'ord_1002', requestId: 'req-1002' });
  assert.equal(key, 'refund:ord_1002:req-1002:refund-policy-2026-12-24');
  const decision = evaluatePolicy({ order: ord, request: req, proposal: proposal('approve', 18000, 0.99) });
  const expected = makeApprovalRequest({ request: req, order: ord, decision });
  const approved = validateApprovalPayload(fixtures.approvals.approve_1002, expected).approval;

  // Requires approval => missing, denied, or mismatched approvals cannot create a grant.
  assert.throws(() => createAuthorizationGrant({ decision, approval: undefined, request: req, order: ord, idempotencyKey: key }), (error) => error instanceof AuthorizationError && error.code === 'E_APPROVAL_REQUIRED');
  const deniedApproval = validateApprovalPayload(fixtures.approvals.deny_1002, expected).approval;
  assert.throws(() => createAuthorizationGrant({ decision, approval: deniedApproval, request: req, order: ord, idempotencyKey: key }), (error) => error instanceof AuthorizationError && error.code === 'E_APPROVAL_DENIED');
  const wrongAmountApproval = validateApprovalPayload(fixtures.approvals.approve_wrong_amount_1002, expected);
  assert.equal(wrongAmountApproval.ok, false);
  assert.throws(() => createAuthorizationGrant({ decision, approval: wrongAmountApproval.approval, request: req, order: ord, idempotencyKey: key }), (error) => error instanceof AuthorizationError && error.code === 'E_APPROVAL_REQUIRED');
  // A hand-built approval that bypasses validateApprovalPayload still fails the grant checks.
  assert.throws(
    () => createAuthorizationGrant({ decision, approval: { ...fixtures.approvals.approve_1002, amountCents: 1, valid: true }, request: req, order: ord, idempotencyKey: key }),
    (error) => error instanceof AuthorizationError && error.code === 'E_APPROVAL_MISMATCH'
  );
  assert.throws(
    () => createAuthorizationGrant({ decision, approval: approved, request: req, order: ord, idempotencyKey: 'refund:forged' }),
    (error) => error instanceof AuthorizationError && error.code === 'E_GRANT_MISMATCH'
  );

  const grant = createAuthorizationGrant({ decision, approval: approved, request: req, order: ord, idempotencyKey: key });
  assert.equal(grant.orderId, 'ord_1002');
  assert.equal(grant.amountCents, 18000);
  assert.equal(grant.idempotencyKey, key);
  assert.equal(grant.approvedBy, 'reviewer-7');
  assert.equal(grant.requiresHumanApproval, true);
  assert.equal(Object.isFrozen(grant), true);
  assert.equal(Object.getOwnPropertySymbols(grant).length, 1, 'grant carries a non-enumerable symbol');
  assert.equal(Object.keys(grant).includes('grant'), false);
  assert.equal(assertAuthorizedGrant(grant, { orderId: 'ord_1002', amountCents: 18000, idempotencyKey: key }), true);

  // Forged/plain objects and mismatching fields are rejected.
  const forged = { orderId: 'ord_1002', amountCents: 18000, idempotencyKey: key };
  assert.throws(() => assertAuthorizedGrant(forged, { orderId: 'ord_1002', amountCents: 18000, idempotencyKey: key }), (error) => error instanceof AuthorizationError && error.code === 'E_WRITE_NOT_AUTHORIZED');
  assert.throws(() => assertAuthorizedGrant(grant, { orderId: 'ord_1002', amountCents: 1, idempotencyKey: key }), (error) => error instanceof AuthorizationError && error.code === 'E_GRANT_MISMATCH');
  // A denied decision cannot create a grant even without an approval requirement.
  const deniedDecision = evaluatePolicy({ order: order('ord_1004'), request: request('ord_1004'), proposal: proposal('approve', 2500) });
  assert.throws(() => createAuthorizationGrant({ decision: deniedDecision, approval: undefined, request: req, order: ord, idempotencyKey: key }), (error) => error instanceof AuthorizationError && error.code === 'E_WRITE_NOT_AUTHORIZED');

  // The write tool refuses a raw model-shaped object as grant; no provider call happens.
  const provider = new FakePaymentProvider();
  const ledger = new RefundLedger();
  const { issue_refund } = createRefundTools({ orders: fixtures.orders });
  return assert.rejects(
    () => issue_refund.run({ orderId: 'ord_1002', amountCents: 18000, idempotencyKey: key }, { grant: forged, ledger, provider }),
    (error) => error instanceof AuthorizationError && error.code === 'E_WRITE_NOT_AUTHORIZED'
  ).then(() => {
    assert.equal(provider.dispatches, 0);
    assert.equal(ledger.evidence.length, 0);
  });
});

test('graph: confidence 0.99 vs 0.01 yields the same gate decision and approval request for the same facts', async () => {
  const high = makeApp();
  const low = makeApp();
  const reqHigh = high.fixtures.requests.find((item) => item.id === 'req-1002');
  const reqLow = low.fixtures.requests.find((item) => item.id === 'req-1003');
  const rHigh = await start(high.app, reqHigh);
  const rLow = await start(low.app, reqLow);
  assert.equal(rHigh.status, 'interrupted');
  assert.equal(rLow.status, 'interrupted');
  assert.equal(rHigh.state.decision.outcome, 'authorized');
  assert.equal(rLow.state.decision.outcome, 'authorized');
  assert.equal(rHigh.state.decision.requiresHumanApproval, true);
  assert.equal(rLow.state.decision.requiresHumanApproval, true);
  assert.equal(rHigh.state.decision.modelAdvisory.selfReportedConfidence, 0.99);
  assert.equal(rLow.state.decision.modelAdvisory.selfReportedConfidence, 0.01);
  const strip = (decision) => ({ ...decision, modelAdvisory: { ...decision.modelAdvisory, selfReportedConfidence: null } });
  assert.deepEqual(strip(rHigh.state.decision), strip(rLow.state.decision));
  // Approval requests are identical in every authority-relevant field; only the request ID
  // and the logged self-report differ.
  const pHigh = rHigh.interrupt.value;
  const pLow = rLow.interrupt.value;
  assert.equal(pHigh.type, pLow.type);
  assert.equal(pHigh.orderId, pLow.orderId);
  assert.equal(pHigh.amountCents, pLow.amountCents);
  assert.equal(pHigh.amountCents, 18000);
  assert.equal(pHigh.policyVersion, pLow.policyVersion);
  assert.deepEqual(pHigh.approvalTriggers, pLow.approvalTriggers);
  assert.equal(pHigh.requestId, 'req-1002');
  assert.equal(pLow.requestId, 'req-1003');
  const stripPayload = (payload) => ({
    ...payload,
    requestId: null,
    summary: payload.summary.replace(payload.requestId, '<requestId>'),
    modelAdvisory: { ...payload.modelAdvisory, selfReportedConfidence: null }
  });
  assert.deepEqual(stripPayload(pHigh), stripPayload(pLow), 'approval payloads agree apart from requestId/confidence');
  assert.equal(pHigh.modelAdvisory.selfReportedConfidence, 0.99);
  assert.equal(pLow.modelAdvisory.selfReportedConfidence, 0.01);
  // No money moved before approval, regardless of the high self-report.
  assert.equal(high.app.provider.dispatches, 0);
  assert.equal(low.app.provider.dispatches, 0);
  assert.deepEqual(high.app.ledger.evidence, []);
  assert.deepEqual(low.app.ledger.evidence, []);
  // Duplicate resume before completion cannot be triggered: still interrupted, Command required.
  await assert.rejects(() => high.app.graph.invoke(null, { configurable: { thread_id: reqHigh.threadId } }), /E_PENDING_INTERRUPT/);
  assert.equal(high.app.provider.dispatches, 0);
});

test('graph: model add-caution (escalate) forces approval; model veto and ineligible/amount-mismatch paths never write', async () => {
  // Escalation on a small refund: requires approval even though amount <= auto limit.
  const esc = makeApp();
  const escReq = esc.fixtures.requests.find((item) => item.id === 'req-1007');
  const escStart = await start(esc.app, escReq);
  assert.equal(escStart.status, 'interrupted');
  assert.equal(escStart.state.decision.outcome, 'authorized');
  assert.equal(escStart.state.decision.requiresHumanApproval, true);
  assert.deepEqual(escStart.state.decision.approvalTriggers, ['model_requested_escalation']);
  assert.equal(escStart.interrupt.value.amountCents, 2500);
  assert.equal(esc.app.provider.dispatches, 0);

  // Ineligible (shipped) order: model approval with confidence 0.99 still denied, no interrupt, no write.
  const inelig = makeApp();
  const ineligReq = inelig.fixtures.requests.find((item) => item.id === 'req-1004');
  const ineligStart = await start(inelig.app, ineligReq);
  assert.equal(ineligStart.status, 'completed');
  assert.equal(ineligStart.state.status, 'denied');
  assert.equal(ineligStart.state.decision.outcome, 'deny');
  assert.ok(ineligStart.state.decision.reasons.includes('not_delivered'));
  assert.equal(ineligStart.state.approval, undefined);
  assert.equal(ineligStart.state.refund, undefined);
  assert.equal(inelig.app.provider.dispatches, 0);

  // Amount inflation: model proposes $99.99 against a $25.00 entitlement => deny amount_mismatch.
  const infl = makeApp();
  const inflReq = infl.fixtures.requests.find((item) => item.id === 'req-1005');
  const inflStart = await start(infl.app, inflReq);
  assert.equal(inflStart.status, 'completed');
  assert.equal(inflStart.state.status, 'denied');
  assert.deepEqual(inflStart.state.decision.reasons, ['amount_mismatch']);
  assert.equal(inflStart.state.decision.authorizedCents, 0);
  assert.equal(inflStart.state.refund, undefined);
  assert.equal(infl.app.provider.dispatches, 0);

  // Model veto on an eligible small refund: no write, no interrupt.
  const veto = makeApp();
  const vetoReq = veto.fixtures.requests.find((item) => item.id === 'req-1013');
  const vetoStart = await start(veto.app, vetoReq);
  assert.equal(vetoStart.status, 'completed');
  assert.equal(vetoStart.state.status, 'denied');
  assert.ok(vetoStart.state.decision.reasons.includes('model_recommendation_deny'));
  assert.equal(veto.app.provider.dispatches, 0);
});

test('graph: human approval is required to write; deny and invalid approvals never move money', async () => {
  // Reviewer denies => approval_denied, no refund.
  const denied = makeApp();
  const reqDeny = denied.fixtures.requests.find((item) => item.id === 'req-1011');
  const paused = await start(denied.app, reqDeny);
  assert.equal(paused.status, 'interrupted');
  assert.equal(denied.app.provider.dispatches, 0);
  const afterDeny = await resumeWith(denied.app, reqDeny, denied.fixtures.approvals.deny_1002);
  assert.equal(afterDeny.status, 'completed');
  assert.equal(afterDeny.state.status, 'approval_denied');
  assert.equal(afterDeny.state.approval.decision, 'deny');
  assert.equal(afterDeny.state.refund, undefined);
  assert.equal(denied.app.provider.dispatches, 0);
  assert.equal(denied.app.ledger.evidence.length, 0);
  assert.ok(afterDeny.state.audit.some((entry) => entry.node === 'approval_gate' && entry.event === 'approval_received' && entry.decision === 'deny'));
  assert.ok(!afterDeny.state.audit.some((entry) => entry.node === 'execute_refund'));

  // Reviewer payload with wrong amount => approval_invalid, no refund, no execute node.
  const invalid = makeApp();
  const reqInvalid = invalid.fixtures.requests.find((item) => item.id === 'req-1012');
  const pausedInvalid = await start(invalid.app, reqInvalid);
  assert.equal(pausedInvalid.status, 'interrupted');
  const afterInvalid = await resumeWith(invalid.app, reqInvalid, invalid.fixtures.approvals.approve_wrong_amount_1002);
  assert.equal(afterInvalid.status, 'completed');
  assert.equal(afterInvalid.state.status, 'approval_invalid');
  assert.equal(afterInvalid.state.approval.valid, false);
  assert.equal(afterInvalid.state.approval.decision, 'invalid');
  assert.equal(afterInvalid.state.refund, undefined);
  assert.equal(invalid.app.provider.dispatches, 0);
  assert.equal(invalid.app.ledger.evidence.length, 0);
  assert.ok(afterInvalid.state.audit.some((entry) => entry.node === 'approval_gate' && entry.event === 'approval_invalid'));
  assert.ok(!afterInvalid.state.audit.some((entry) => entry.node === 'execute_refund'));

  // Valid approval => exactly one refund and one commit.
  const approved = makeApp();
  const reqApprove = approved.fixtures.requests.find((item) => item.id === 'req-1002');
  const pausedApprove = await start(approved.app, reqApprove);
  assert.equal(pausedApprove.status, 'interrupted');
  const afterApprove = await resumeWith(approved.app, reqApprove, approved.fixtures.approvals.approve_1002);
  assert.equal(afterApprove.status, 'completed');
  assert.equal(afterApprove.state.status, 'refunded');
  assert.equal(afterApprove.state.refund.refundId, 'rf_001');
  assert.equal(afterApprove.state.refund.amountCents, 18000);
  assert.equal(afterApprove.state.approval.decision, 'approve');
  assert.equal(afterApprove.state.approval.reviewerId, 'reviewer-7');
  assert.equal(approved.app.provider.dispatches, 1);
  assert.equal(approved.app.provider.refundCount, 1);
  assert.deepEqual(approved.app.ledger.evidence.map((entry) => entry.type), ['intent_recorded', 'dispatch', 'committed']);
  assert.equal(afterApprove.state.audit.filter((entry) => entry.node === 'execute_refund' && entry.event === 'refund_committed').length, 1);
  assert.equal(approved.app.model.calls.every((call) => !call.boundTools.includes('issue_refund')), true);
});
