// Idempotent refund side-effect store and fake payment provider.
//
// The ledger models the write-ahead/commit/reconcile behavior a real payment
// integration needs:
//   1. validate the AuthorizationGrant (raw model output is not a grant);
//   2. if a committed refund exists for the idempotency key, replay it (no dispatch);
//   3. record a write-ahead intent BEFORE calling the provider;
//   4. reconcile: ask the provider whether the key already has a refund;
//   5. dispatch with the same idempotency key (provider dedupes by key);
//   6. record the committed refund in the ledger.
// Simulated crash points let tests exercise unknown outcomes:
//   - after_intent: intent exists, no provider call yet;
//   - after_provider_commit: provider committed, ledger still pending (unknown outcome).
// On resume, steps 2-4 reconcile and no second provider dispatch occurs.
import { SimulatedCrashError, ToolError } from './errors.mjs';
import { assertAuthorizedGrant, POLICY_VERSION } from './policy.mjs';

export class FakePaymentProvider {
  constructor({ idPrefix = 'rf' } = {}) {
    this.idPrefix = idPrefix;
    this.byKey = new Map();
    this.byRefundId = new Map();
    this.dispatches = 0; // actual refund creations; idempotent repeats do not increment
    this.lookups = 0;
    this.events = [];
  }

  createRefund({ idempotencyKey, orderId, amountCents }) {
    const existing = this.byKey.get(idempotencyKey);
    if (existing) {
      this.events.push({ type: 'provider_deduped', refundId: existing.refundId, idempotencyKey });
      return { ...existing, deduped: true };
    }
    this.dispatches++;
    const refundId = `${this.idPrefix}_${String(this.dispatches).padStart(3, '0')}`;
    const refund = { refundId, orderId, amountCents, idempotencyKey, status: 'committed' };
    this.byKey.set(idempotencyKey, refund);
    this.byRefundId.set(refundId, refund);
    this.events.push({ type: 'provider_created', refundId, idempotencyKey });
    return { ...refund };
  }

  getByIdempotencyKey(idempotencyKey) {
    this.lookups++;
    this.events.push({ type: 'provider_lookup', idempotencyKey });
    const refund = this.byKey.get(idempotencyKey);
    return refund ? { ...refund } : null;
  }

  get refundCount() {
    return this.byKey.size;
  }
}

export class RefundLedger {
  constructor() {
    this.intents = new Map(); // idempotencyKey -> intent
    this.refunds = new Map(); // idempotencyKey -> committed refund
    this.evidence = [];
    this.dispatchAttempts = 0; // provider dispatch attempts made by this ledger
    this.crashAt = null; // {point} one-shot simulated crash hook
    this.seq = 0;
  }

  record(type, data = {}) {
    this.seq++;
    const entry = { seq: this.seq, type, ...data };
    this.evidence.push(entry);
    return entry;
  }

  maybeCrash(point) {
    if (this.crashAt && this.crashAt.point === point) {
      this.crashAt = null;
      throw new SimulatedCrashError(point);
    }
  }

  types() {
    return this.evidence.map((entry) => entry.type);
  }
}

/**
 * Execute one logical refund. Requires a real in-process AuthorizationGrant.
 * @param {{orderId:string, amountCents:number, idempotencyKey:string}} args
 * @param {{grant:object, ledger:RefundLedger, provider:FakePaymentProvider, signal?:AbortSignal}} ctx
 */
export async function issueRefund(args, { grant, ledger, provider, signal = null }) {
  const { orderId, amountCents, idempotencyKey } = args;
  assertAuthorizedGrant(grant, { orderId, amountCents, idempotencyKey });
  if (grant.policyVersion !== POLICY_VERSION) {
    throw new ToolError('E_GRANT_MISMATCH', 'grant policy version is stale');
  }
  if (signal?.aborted) throw new ToolError('E_CANCELLED', 'refund cancelled before any side effect');

  // Idempotent replay: already committed in the ledger -> no provider dispatch.
  const existing = ledger.refunds.get(idempotencyKey);
  if (existing) {
    ledger.record('idempotent_replay', { idempotencyKey, refundId: existing.refundId });
    return { ...existing, replayed: true };
  }

  // Write-ahead intent (must be recorded before any provider call).
  let intent = ledger.intents.get(idempotencyKey);
  if (!intent) {
    intent = { idempotencyKey, orderId, amountCents, policyVersion: grant.policyVersion, status: 'pending' };
    ledger.intents.set(idempotencyKey, intent);
    ledger.record('intent_recorded', { idempotencyKey, orderId, amountCents });
  } else {
    if (intent.orderId !== orderId || intent.amountCents !== amountCents) {
      throw new ToolError('E_IDEMPOTENCY_CONFLICT', `idempotency key ${idempotencyKey} was used for a different order/amount`);
    }
    ledger.record('intent_reused', { idempotencyKey, intentStatus: intent.status });
  }

  // Reconcile before dispatch: the provider may know about a refund from a
  // previous attempt whose outcome was unknown to the ledger.
  const known = provider.getByIdempotencyKey(idempotencyKey);
  if (known) {
    intent.status = 'committed';
    ledger.intents.set(idempotencyKey, intent);
    ledger.refunds.set(idempotencyKey, known);
    ledger.record('reconciled_from_provider', { idempotencyKey, refundId: known.refundId });
    return { ...known, reconciled: true };
  }

  ledger.maybeCrash('after_intent');
  if (signal?.aborted) throw new ToolError('E_CANCELLED', 'refund cancelled before provider dispatch');

  ledger.dispatchAttempts++;
  ledger.record('dispatch', { idempotencyKey, orderId, amountCents });
  let refund;
  try {
    refund = provider.createRefund({ idempotencyKey, orderId, amountCents });
  } catch (error) {
    intent.status = 'unknown';
    ledger.intents.set(idempotencyKey, intent);
    ledger.record('dispatch_unknown', { idempotencyKey, message: error.message });
    throw new ToolError('E_PROVIDER_UNKNOWN', `provider outcome unknown for ${idempotencyKey}: ${error.message}`);
  }

  // Simulated crash AFTER the provider committed but BEFORE the ledger recorded
  // the outcome: on resume the ledger is still pending and must reconcile.
  ledger.maybeCrash('after_provider_commit');

  intent.status = 'committed';
  intent.refundId = refund.refundId;
  ledger.intents.set(idempotencyKey, intent);
  ledger.refunds.set(idempotencyKey, refund);
  ledger.record('committed', { idempotencyKey, refundId: refund.refundId, orderId, amountCents });
  return { ...refund };
}
