// Durable intent ledger + outbox + lease/fencing state.
//
// Durability model: mutations update `state` in memory; checkpoint() copies
// `state` to `durable`. A simulated crash discards everything after the last
// checkpoint (recover() rolls `state` back to `durable`). A pending intent is
// the outbox entry; an in-flight intent is SENT/UNKNOWN and is reconciled.
import { pad, sha256Hex } from './rng.mjs';

export const INTENT_STATES = Object.freeze({
  PENDING: 'PENDING',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  SENT: 'SENT',
  UNKNOWN: 'UNKNOWN',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
});

// Legal transitions for explicit state changes. PENDING/AWAITING_APPROVAL ->
// SENT happens inside claimLease (which also permits SENT -> SENT redelivery).
export const TRANSITIONS = Object.freeze({
  PENDING: Object.freeze(['SENT']),
  AWAITING_APPROVAL: Object.freeze(['SENT', 'REJECTED', 'SUPERSEDED']),
  SENT: Object.freeze(['UNKNOWN', 'COMPLETED']),
  UNKNOWN: Object.freeze(['SENT', 'COMPLETED']),
  COMPLETED: Object.freeze([]),
  REJECTED: Object.freeze([]),
  SUPERSEDED: Object.freeze([]),
});

// The only way to obtain an idempotency key: derive it from the ledger-assigned
// intent id. Model-supplied keys are never used; two legitimate identical
// actions get two intent ids and therefore two distinct keys.
export function deriveIdempotencyKey(intentId) {
  return `ik_${sha256Hex(`lp05:intent:${intentId}`).slice(0, 16)}`;
}

function freshState() {
  return { version: 0, intentSeq: 0, leaseSeq: 0, attemptSeq: 0, intents: [] };
}

export class Ledger {
  constructor() {
    this.state = freshState();
    this.durable = structuredClone(this.state);
    this.checkpointLog = [];
  }

  listIntents() {
    return this.state.intents;
  }

  getIntent(intentId) {
    return this.state.intents.find((intent) => intent.intent_id === intentId) ?? null;
  }

  requireIntent(intentId) {
    const intent = this.getIntent(intentId);
    if (!intent) throw new Error(`unknown intent: ${intentId}`);
    return intent;
  }

  nextIntentId() {
    this.state.intentSeq += 1;
    return `intent-${pad(this.state.intentSeq, 4)}`;
  }

  addIntent(record) {
    if (!record || typeof record !== 'object' || typeof record.intent_id !== 'string') {
      throw new Error('addIntent requires a record with intent_id');
    }
    if (record.idempotency_key !== deriveIdempotencyKey(record.intent_id)) {
      throw new Error('ledger rejects a non-derived idempotency key; keys come only from deriveIdempotencyKey(intent_id)');
    }
    if (this.state.intents.some((intent) => intent.intent_id === record.intent_id)) {
      throw new Error(`duplicate intent id: ${record.intent_id}`);
    }
    if (this.state.intents.some((intent) => intent.idempotency_key === record.idempotency_key)) {
      throw new Error(`duplicate idempotency key: ${record.idempotency_key}`);
    }
    this.state.intents.push(record);
    return record;
  }

  setState(intentId, nextState, patch = {}) {
    const intent = this.requireIntent(intentId);
    const allowed = TRANSITIONS[intent.state] ?? [];
    if (!allowed.includes(nextState)) {
      throw new Error(`illegal state transition ${intent.state} -> ${nextState} for ${intentId}`);
    }
    intent.state = nextState;
    Object.assign(intent, patch);
    return intent;
  }

  recordDecision(intentId, decision, now) {
    const intent = this.requireIntent(intentId);
    if (intent.state !== INTENT_STATES.AWAITING_APPROVAL) {
      throw new Error(`cannot record an approval decision for ${intentId} in state ${intent.state}`);
    }
    intent.decision = structuredClone(decision);
    intent.updated_at = now;
    return intent;
  }

  markRejected(intentId, now) {
    return this.setState(intentId, INTENT_STATES.REJECTED, { lease: null, updated_at: now });
  }

  markSuperseded(intentId, successorId, now) {
    return this.setState(intentId, INTENT_STATES.SUPERSEDED, {
      superseded_by: successorId,
      lease: null,
      updated_at: now,
    });
  }

  markCompleted(intentId, receipt, now) {
    return this.setState(intentId, INTENT_STATES.COMPLETED, {
      result: structuredClone(receipt),
      lease: null,
      updated_at: now,
      completed_at: now,
    });
  }

  markUnknown(intentId, now) {
    return this.setState(intentId, INTENT_STATES.UNKNOWN, {
      lease: null,
      updated_at: now,
      unknown_at: now,
    });
  }

  // Atomic claim: one live lease per intent; each claim gets a new, strictly
  // larger fencing token. Expired leases (or an explicit takeover) may be
  // claimed; an unexpired lease is only taken over when takeover === true.
  claimLease(intentId, { owner, ttlMs = 1000, now, takeover = false } = {}) {
    if (typeof owner !== 'string' || owner.trim() === '') throw new Error('claimLease requires a non-empty owner');
    if (!Number.isFinite(now)) throw new Error('claimLease requires a finite now');
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error('claimLease requires ttlMs > 0');
    const intent = this.requireIntent(intentId);
    if (intent.state === INTENT_STATES.COMPLETED) return { ok: false, reason: 'already_completed' };
    if (intent.state === INTENT_STATES.REJECTED || intent.state === INTENT_STATES.SUPERSEDED) {
      return { ok: false, reason: 'not_deliverable' };
    }
    if (intent.state === INTENT_STATES.AWAITING_APPROVAL && intent.decision?.action !== 'approve') {
      return { ok: false, reason: 'not_deliverable' };
    }
    const priorLease = intent.lease
      ? { owner: intent.lease.owner, token: intent.lease.token, expires_at: intent.lease.expires_at }
      : null;
    const leaseActive = Boolean(priorLease && priorLease.expires_at > now);
    if (leaseActive && !takeover) {
      return { ok: false, reason: 'lease_active', holder: priorLease.owner, expires_at: priorLease.expires_at };
    }

    const priorState = intent.state;
    this.state.leaseSeq += 1;
    const token = this.state.leaseSeq;
    this.state.attemptSeq += 1;
    const attempt = {
      attempt: this.state.attemptSeq,
      owner,
      token,
      claimed_at: now,
      expires_at: now + ttlMs,
      prior_state: priorState,
    };
    intent.attempts.push(attempt);
    intent.lease = { owner, token, expires_at: now + ttlMs };
    intent.state = INTENT_STATES.SENT;
    intent.updated_at = now;
    return {
      ok: true,
      token,
      owner,
      attempt: attempt.attempt,
      expires_at: now + ttlMs,
      prior_state: priorState,
      previous_lease: priorLease,
    };
  }

  // A worker may act only while its token is the current lease and unexpired.
  holdsLease(intentId, token, now) {
    const intent = this.getIntent(intentId);
    if (!intent || !intent.lease) return false;
    return (
      intent.state === INTENT_STATES.SENT &&
      intent.lease.token === token &&
      now < intent.lease.expires_at
    );
  }

  checkpoint() {
    this.state.version += 1;
    this.durable = structuredClone(this.state);
    this.checkpointLog.push(this.state.version);
    return this.state.version;
  }

  // Crash recovery: discard all uncheckpointed state.
  recover() {
    this.state = structuredClone(this.durable);
    return this.state;
  }
}
