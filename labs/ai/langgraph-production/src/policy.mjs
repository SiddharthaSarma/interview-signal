// Model-independent refund policy, human-approval validation, and write
// authorization grants.
//
// The model's structured proposal is ADVICE ONLY:
//   - deterministic facts (ownership, delivery status, refundable entitlement,
//     reason, risk flags, amount limit, policy version) decide eligibility and
//     the exact amount;
//   - the proposal's `recommendation` can only ADD caution ("deny" => no write;
//     "escalate" => human review) — it can never grant authority or bypass a
//     required gate;
//   - `selfReportedConfidence` is logged only and is never used in a condition.
// `issue_refund` refuses to execute without an AuthorizationGrant created by
// `createAuthorizationGrant` in application code; the model has no way to forge
// the non-enumerable grant symbol, and the write tool is not model-visible.
import {
  APPROVAL_SCHEMA,
  validateSchema
} from './schemas.mjs';
import { AuthorizationError } from './errors.mjs';

export const POLICY_VERSION = 'refund-policy-2026-12-24';
export const AUTO_APPROVE_LIMIT_CENTS = 5000; // $50.00; illustrative policy constant
export const ALLOWED_REASONS = Object.freeze(['damaged', 'late', 'billing_dispute', 'other']);

const GRANT_SYMBOL = Symbol('authorized-write-grant');

/** Deterministic idempotency key for one logical refund. Stable across retries/resumes. */
export function makeIdempotencyKey({ orderId, requestId }) {
  return `refund:${orderId}:${requestId}:${POLICY_VERSION}`;
}

/**
 * Evaluate the deterministic refund policy. Pure function; no model calls.
 * @returns decision object; see README for the reason/trigger vocabulary.
 */
export function evaluatePolicy({ order, request, proposal }) {
  const reasons = [];
  const entitlementCents = order?.eligibleRefundCents ?? 0;
  const ownershipOk = Boolean(order) && order.userId === request.userId;
  const statusOk = order?.status === 'delivered';
  const notRefunded = order?.alreadyRefunded === false;
  const reasonOk = ALLOWED_REASONS.includes(request.reason);
  const entitlementOk = entitlementCents > 0;

  if (!order) {
    reasons.push('order_missing');
  } else {
    if (!ownershipOk) reasons.push('not_owner');
    if (!statusOk) reasons.push('not_delivered');
    if (!notRefunded) reasons.push('already_refunded');
    if (!reasonOk) reasons.push('reason_not_allowed');
    if (!entitlementOk) reasons.push('no_refundable_amount');
  }
  const deterministicEligible = Boolean(order) && ownershipOk && statusOk && notRefunded && reasonOk && entitlementOk;

  const recommendation = proposal?.recommendation;
  const proposalValid =
    Boolean(proposal) &&
    ['approve', 'deny', 'escalate'].includes(recommendation) &&
    Number.isInteger(proposal.refundCents) &&
    typeof proposal.rationale === 'string' &&
    proposal.rationale.length > 0;
  if (!proposalValid) reasons.push('invalid_model_proposal');

  // The authorized amount is the deterministic entitlement. A model proposal for
  // any other amount cannot change the write amount; it is a mismatch -> deny.
  const amountMatches = proposalValid && proposal.refundCents === entitlementCents;
  if (deterministicEligible && !amountMatches) reasons.push('amount_mismatch');

  // Approval triggers are deterministic facts plus an explicit model request for
  // extra caution. The self-reported confidence is deliberately absent here.
  const approvalTriggers = [];
  if (deterministicEligible) {
    if (entitlementCents > AUTO_APPROVE_LIMIT_CENTS) approvalTriggers.push('amount_over_auto_limit');
    if (Array.isArray(order.riskFlags) && order.riskFlags.length > 0) approvalTriggers.push('risk_flags');
    if (request.reason === 'billing_dispute') approvalTriggers.push('billing_dispute');
    if (proposalValid && recommendation === 'escalate') approvalTriggers.push('model_requested_escalation');
  }

  let outcome;
  let modelEffect = 'none';
  if (!proposalValid) {
    outcome = 'deny';
  } else if (recommendation === 'deny') {
    // The model may add caution (veto a write) but can never grant one.
    outcome = 'deny';
    reasons.push('model_recommendation_deny');
    modelEffect = 'veto_no_write';
  } else if (!deterministicEligible || !amountMatches) {
    outcome = 'deny';
  } else {
    outcome = 'authorized';
    if (recommendation === 'escalate') modelEffect = 'adds_human_review';
  }

  const requiresHumanApproval = outcome === 'authorized' && approvalTriggers.length > 0;
  const modelAdvisory = {
    recommendation: recommendation ?? null,
    selfReportedConfidence: proposal?.selfReportedConfidence ?? null,
    loggedOnly: true,
    effect: proposalValid ? modelEffect : 'invalid_proposal'
  };

  return {
    outcome,
    reasons,
    requiresHumanApproval,
    approvalTriggers,
    authorizedCents: outcome === 'authorized' ? entitlementCents : 0,
    entitlementCents,
    policyVersion: POLICY_VERSION,
    autoApproveLimitCents: AUTO_APPROVE_LIMIT_CENTS,
    modelAdvisory,
    facts: {
      ownershipOk,
      statusOk,
      notRefunded,
      reasonOk,
      entitlementOk,
      deterministicEligible,
      amountMatches
    }
  };
}

/** Build the interrupt payload shown to a human reviewer. */
export function makeApprovalRequest({ request, order, decision }) {
  return {
    type: 'refund_approval',
    requestId: request.requestId,
    orderId: order.orderId,
    amountCents: decision.authorizedCents,
    policyVersion: decision.policyVersion,
    approvalTriggers: [...decision.approvalTriggers],
    modelAdvisory: { ...decision.modelAdvisory },
    summary:
      `Approve refund of $${(decision.authorizedCents / 100).toFixed(2)} for order ${order.orderId} ` +
      `(request ${request.requestId})? Triggers: ${decision.approvalTriggers.join(', ') || 'none'}.`
  };
}

/**
 * Validate a human reviewer's resume payload against the interrupt request.
 * Order, amount and policy version must match exactly; a mismatch is invalid and
 * can never authorize a write. Decision must be "approve" or "deny".
 */
export function validateApprovalPayload(value, expected) {
  const errors = validateSchema(APPROVAL_SCHEMA, value);
  if (errors.length > 0) {
    return {
      ok: false,
      approval: { decision: 'invalid', valid: false, reviewerId: value?.reviewerId ?? null, errors },
      errors
    };
  }
  const mismatches = [];
  if (value.orderId !== expected.orderId) mismatches.push({ code: 'E_APPROVAL_MISMATCH', path: '$.orderId', message: `approval orderId ${value.orderId} does not match ${expected.orderId}` });
  if (value.amountCents !== expected.amountCents) mismatches.push({ code: 'E_APPROVAL_MISMATCH', path: '$.amountCents', message: `approval amountCents ${value.amountCents} does not match ${expected.amountCents}` });
  if (value.policyVersion !== expected.policyVersion) mismatches.push({ code: 'E_APPROVAL_MISMATCH', path: '$.policyVersion', message: `approval policyVersion ${value.policyVersion} does not match ${expected.policyVersion}` });
  if (mismatches.length > 0) {
    return {
      ok: false,
      approval: { decision: 'invalid', valid: false, reviewerId: value.reviewerId, errors: mismatches },
      errors: mismatches
    };
  }
  return {
    ok: true,
    approval: {
      decision: value.decision,
      reviewerId: value.reviewerId,
      orderId: value.orderId,
      amountCents: value.amountCents,
      policyVersion: value.policyVersion,
      note: value.note ?? null,
      valid: true
    },
    errors: []
  };
}

/**
 * Create an unforgeable authorization grant. This is the only way to obtain a
 * grant that `issue_refund` accepts; it refuses denied/ineligible decisions,
 * missing/mismatched approvals, and mismatched amounts/keys.
 */
export function createAuthorizationGrant({ decision, approval, request, order, idempotencyKey }) {
  if (!decision || decision.outcome !== 'authorized') {
    throw new AuthorizationError('E_WRITE_NOT_AUTHORIZED', `policy outcome is "${decision?.outcome ?? 'unknown'}"; refusing to grant a write`);
  }
  if (!order || !request) {
    throw new AuthorizationError('E_WRITE_NOT_AUTHORIZED', 'order and request are required for a write grant');
  }
  if (decision.policyVersion !== POLICY_VERSION || decision.authorizedCents !== order.eligibleRefundCents) {
    throw new AuthorizationError('E_GRANT_MISMATCH', 'policy decision does not match the order entitlement or policy version');
  }
  if (idempotencyKey !== makeIdempotencyKey({ orderId: order.orderId, requestId: request.requestId })) {
    throw new AuthorizationError('E_GRANT_MISMATCH', 'idempotency key is not the deterministic key for this order/request/policy version');
  }
  if (decision.requiresHumanApproval) {
    if (!approval || approval.valid !== true) {
      throw new AuthorizationError('E_APPROVAL_REQUIRED', 'human approval is required but no valid approval is present');
    }
    if (approval.decision === 'deny') {
      throw new AuthorizationError('E_APPROVAL_DENIED', 'human reviewer denied the refund');
    }
    if (
      approval.decision !== 'approve' ||
      approval.orderId !== order.orderId ||
      approval.amountCents !== decision.authorizedCents ||
      approval.policyVersion !== POLICY_VERSION ||
      typeof approval.reviewerId !== 'string' ||
      approval.reviewerId.length === 0
    ) {
      throw new AuthorizationError('E_APPROVAL_MISMATCH', 'approval does not match the order, amount, policy version, or reviewer');
    }
  }
  const grant = {
    orderId: order.orderId,
    amountCents: decision.authorizedCents,
    idempotencyKey,
    requestId: request.requestId,
    policyVersion: POLICY_VERSION,
    approvedBy: decision.requiresHumanApproval ? approval.reviewerId : null,
    requiresHumanApproval: Boolean(decision.requiresHumanApproval)
  };
  Object.defineProperty(grant, GRANT_SYMBOL, { value: true, enumerable: false });
  return Object.freeze(grant);
}

/**
 * Assert that a grant is a real in-process AuthorizationGrant matching the
 * requested write. A plain object (e.g., one a model could emit) fails.
 */
export function assertAuthorizedGrant(grant, expected) {
  if (grant === null || typeof grant !== 'object' || grant[GRANT_SYMBOL] !== true) {
    throw new AuthorizationError('E_WRITE_NOT_AUTHORIZED', 'missing or forged authorization grant; raw model output is not authorization');
  }
  if (grant.orderId !== expected.orderId || grant.amountCents !== expected.amountCents || grant.idempotencyKey !== expected.idempotencyKey) {
    throw new AuthorizationError('E_GRANT_MISMATCH', 'grant fields do not match the requested write');
  }
  if (grant.policyVersion !== POLICY_VERSION) {
    throw new AuthorizationError('E_GRANT_MISMATCH', `grant policy version ${grant.policyVersion} is stale`);
  }
  return true;
}
