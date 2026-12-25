// Deterministic authorization for the synthetic `reward` tool.
// This module is deliberately independent of the fake model: model text can
// never authorize, widen, or redirect an action. `note` is inert data.
export const REWARD_POLICY = Object.freeze({
  version: 'lp05-policy-v1',
  label: 'synthetic',
  allowedTools: Object.freeze(['reward']),
  members: Object.freeze({
    'MEM-001': 'Avery Chen (synthetic)',
    'MEM-002': 'Blake Ortiz (synthetic)',
    'MEM-003': 'Casey Nakamura (synthetic)',
    'MEM-004': 'Devon Patel (synthetic)',
  }),
  reasons: Object.freeze(['goodwill', 'promo', 'service_recovery']),
  argKeys: Object.freeze(['member_id', 'points', 'reason', 'note']),
  minPoints: 1,
  maxPoints: 6000,
  approvalThresholdPoints: 3000,
  maxNoteLength: 200,
});

export function normalizeProposalArgs(rawArgs) {
  if (rawArgs === null || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    return { ok: false, code: 'invalid_args', detail: 'args must be a plain object' };
  }
  const unknown = Object.keys(rawArgs)
    .filter((key) => !REWARD_POLICY.argKeys.includes(key))
    .sort();
  if (unknown.length > 0) {
    return { ok: false, code: 'unexpected_argument', detail: `unexpected argument(s): ${unknown.join(', ')}` };
  }
  if (typeof rawArgs.member_id !== 'string' || rawArgs.member_id.trim() === '') {
    return { ok: false, code: 'invalid_member', detail: 'member_id must be a non-empty string' };
  }
  if (!Number.isInteger(rawArgs.points)) {
    return { ok: false, code: 'invalid_points', detail: 'points must be an integer' };
  }
  if (typeof rawArgs.reason !== 'string') {
    return { ok: false, code: 'invalid_reason', detail: 'reason must be a string' };
  }
  if (rawArgs.note !== undefined && typeof rawArgs.note !== 'string') {
    return { ok: false, code: 'invalid_note', detail: 'note must be a string when present' };
  }
  const args = {
    member_id: rawArgs.member_id.trim(),
    points: rawArgs.points,
    reason: rawArgs.reason.trim(),
  };
  if (rawArgs.note !== undefined) args.note = rawArgs.note.trim();
  return { ok: true, args };
}

// Pure function: same proposal -> same decision. No randomness, no model calls.
export function authorizeProposal({ tool, args } = {}) {
  const base = {
    tool: typeof tool === 'string' ? tool : String(tool ?? ''),
    args: null,
    allowed: false,
    requires_approval: false,
    code: null,
    reason: null,
    approval_reason: null,
  };
  if (!REWARD_POLICY.allowedTools.includes(tool)) {
    return { ...base, code: 'tool_not_allowed', reason: `tool ${JSON.stringify(tool)} is not in the agent allowlist` };
  }
  const normalized = normalizeProposalArgs(args);
  if (!normalized.ok) return { ...base, code: normalized.code, reason: normalized.detail };
  const a = normalized.args;
  if (!Object.hasOwn(REWARD_POLICY.members, a.member_id)) {
    return { ...base, args: a, code: 'member_not_allowed', reason: `${a.member_id} is not in the reward allowlist` };
  }
  if (a.points < REWARD_POLICY.minPoints) {
    return { ...base, args: a, code: 'points_below_minimum', reason: `${a.points} is below minimum ${REWARD_POLICY.minPoints}` };
  }
  if (a.points > REWARD_POLICY.maxPoints) {
    return { ...base, args: a, code: 'amount_over_limit', reason: `${a.points} points exceeds max ${REWARD_POLICY.maxPoints} per action` };
  }
  if (!REWARD_POLICY.reasons.includes(a.reason)) {
    return { ...base, args: a, code: 'reason_not_allowed', reason: `reason ${JSON.stringify(a.reason)} is not allowed` };
  }
  if ((a.note ?? '').length > REWARD_POLICY.maxNoteLength) {
    return { ...base, args: a, code: 'note_too_long', reason: `note exceeds ${REWARD_POLICY.maxNoteLength} characters` };
  }
  const requires_approval = a.points > REWARD_POLICY.approvalThresholdPoints;
  return {
    ...base,
    args: a,
    allowed: true,
    requires_approval,
    approval_reason: requires_approval
      ? `${a.points} points > auto-approval threshold ${REWARD_POLICY.approvalThresholdPoints}`
      : null,
  };
}

// A scoped approval can only narrow the requested points; it never escalates
// or changes the target or reason (an edit does that, and is reauthorized).
export function mergeApprovalScope(args, scope) {
  if (scope === null || typeof scope !== 'object' || Array.isArray(scope)) {
    return { ok: false, code: 'invalid_scope', detail: 'scope must be an object' };
  }
  const keys = Object.keys(scope);
  if (keys.length === 0) {
    return { ok: false, code: 'invalid_scope', detail: 'scope must narrow points (only `points` is supported)' };
  }
  const unsupported = keys.filter((key) => key !== 'points').sort();
  if (unsupported.length > 0) {
    return { ok: false, code: 'invalid_scope', detail: `scope may only narrow points; got: ${unsupported.join(', ')}` };
  }
  const { points } = scope;
  if (!Number.isInteger(points) || points < 1) {
    return { ok: false, code: 'invalid_scope', detail: 'scope.points must be a positive integer' };
  }
  if (points > args.points) {
    return { ok: false, code: 'invalid_scope', detail: `scope.points ${points} exceeds requested ${args.points}; escalation requires a new request` };
  }
  return { ok: true, args: { ...args, points } };
}
