// Fake downstream "reward points" service.
// - Idempotency-keyed dedupe is the second line of defense: one key -> one effect.
// - A guard callback fences stale workers before any commit.
// - Fault knobs: 'ok', 'timeout_after_commit', 'not_committed'.
// All effects are synthetic in-memory records; nothing leaves this process.
export class TimeoutError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TimeoutError';
    this.code = 'TIMEOUT';
  }
}

export class FencedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FencedError';
    this.code = 'FENCED';
  }
}

export const DOWNSTREAM_BEHAVIORS = Object.freeze(['ok', 'timeout_after_commit', 'not_committed']);

export class RewardService {
  constructor({ behaviors = ['ok'] } = {}) {
    if (!Array.isArray(behaviors) && typeof behaviors !== 'function') {
      throw new TypeError('behaviors must be an array or a function');
    }
    this.behaviors = behaviors;
    this.calls = [];
    this.effects = [];
    this.byKey = new Map();
    this.queries = 0;
    this.effectSeq = 0;
  }

  _behavior(callIndex) {
    return typeof this.behaviors === 'function' ? this.behaviors({ call: callIndex + 1 }) : (this.behaviors[callIndex] ?? 'ok');
  }

  _commit({ key, args, intent_id, now, worker, fence_token }) {
    this.effectSeq += 1;
    const effect = {
      effect_id: `fx-${String(this.effectSeq).padStart(4, '0')}`,
      key,
      intent_id,
      args: structuredClone(args),
      member_id: args.member_id,
      points: args.points,
      reason: args.reason,
      note: args.note ?? '',
      worker: worker ?? 'unknown',
      fence_token: fence_token ?? null,
      committed_at: now,
    };
    this.effects.push(effect);
    this.byKey.set(key, effect);
    return {
      receipt_id: `rc-${effect.effect_id}`,
      effect_id: effect.effect_id,
      key,
      status: 'committed',
      committed_at: now,
      worker: effect.worker,
      fence_token: effect.fence_token,
      member_id: effect.member_id,
      points: effect.points,
      memo: effect.note,
    };
  }

  execute({ key, args, intent_id, now, guard, worker, fence_token } = {}) {
    if (typeof key !== 'string' || key.length === 0) throw new Error('downstream execute requires an idempotency key');
    if (args === null || typeof args !== 'object') throw new Error('downstream execute requires args');
    const callIndex = this.calls.length;
    const call = {
      call: callIndex + 1,
      key,
      intent_id,
      member_id: args.member_id,
      points: args.points,
      worker: worker ?? null,
      fence_token: fence_token ?? null,
      outcome: 'pending',
    };
    this.calls.push(call);

    // Fencing check at the downstream boundary. A stale worker cannot commit,
    // even if it bypassed the harness-level lease check.
    if (typeof guard === 'function' && !guard()) {
      call.outcome = 'fenced';
      throw new FencedError(`stale fencing token rejected before commit for key ${key}`);
    }

    // Idempotency-key dedupe: replaying a committed key returns the old receipt.
    const existing = this.byKey.get(key);
    if (existing) {
      call.outcome = 'idempotent_replay';
      return {
        receipt_id: `rc-${existing.effect_id}`,
        effect_id: existing.effect_id,
        key,
        status: 'replayed',
        committed_at: existing.committed_at,
        worker: existing.worker,
        fence_token: existing.fence_token,
        member_id: existing.member_id,
        points: existing.points,
        memo: existing.note,
      };
    }

    const behavior = this._behavior(callIndex);
    if (behavior === 'not_committed') {
      call.outcome = 'not_committed';
      throw new TimeoutError(`synthetic timeout before commit for key ${key}`);
    }
    if (behavior !== 'ok' && behavior !== 'timeout_after_commit') {
      throw new Error(`unknown downstream behavior: ${JSON.stringify(behavior)}`);
    }
    const receipt = this._commit({ key, args, intent_id, now, worker, fence_token });
    if (behavior === 'timeout_after_commit') {
      call.outcome = 'timeout_after_commit';
      throw new TimeoutError(`synthetic timeout after commit for key ${key}`);
    }
    call.outcome = 'committed';
    return receipt;
  }

  // Reconciliation read: lookup by idempotency key without mutating state.
  queryByKey(key) {
    this.queries += 1;
    const effect = this.byKey.get(key);
    return effect ? structuredClone(effect) : null;
  }
}
