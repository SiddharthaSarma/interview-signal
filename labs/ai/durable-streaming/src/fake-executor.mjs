// Fictional external executor used by the lab. It models the part of the world the
// harness cannot roll back: committed effects keyed by idempotency key, an
// ambiguous timeout/reset after a commit, and a by-key reconciliation query.
// Nothing here touches a real payment system, network, or database.
export class ToolUnknownError extends Error {
  constructor(kind) {
    super(`ambiguous tool outcome: ${kind}`);
    this.name = 'ToolUnknownError';
    this.kind = kind;
  }
}

export class ToolExecutionError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = 'ToolExecutionError';
    this.kind = kind;
  }
}

export class FakeTool {
  /**
   * behaviors: call_id -> behavior name or array of behaviors attempted in order
   *   (the last item repeats). Names:
   *     commit                   commit once and return the receipt
   *     commit_then_timeout      commit, then throw an ambiguous timeout
   *     timeout_no_commit        throw an ambiguous timeout without committing
   *     commit_then_indeterminate commit, then throw an ambiguous reset
   *     hard_error               definite non-ambiguous tool failure; no effect
   * reconcileModes: call_id -> 'indeterminate' (by-key lookup cannot tell);
   *   otherwise reconcile reports committed iff an effect exists for the key.
   */
  constructor({
    clock = () => 0,
    behaviors = {},
    reconcileModes = {},
    defaultBehavior = 'commit',
  } = {}) {
    this.clock = clock;
    this.behaviors = { ...behaviors };
    this.reconcileModes = { ...reconcileModes };
    this.defaultBehavior = defaultBehavior;
    this.effects = new Map(); // idempotency_key -> receipt (the external world)
    this.effectOrder = [];
    this.attempts = [];
    this.reconcileCalls = [];
    this.dedupeHits = 0;
    this.attemptsByCall = new Map();
  }

  _behaviorFor(callId) {
    const spec = Object.hasOwn(this.behaviors, callId) ? this.behaviors[callId] : this.defaultBehavior;
    const sequence = Array.isArray(spec) ? spec : [spec];
    const attemptIndex = this.attemptsByCall.get(callId) ?? 0;
    return {
      behavior: sequence[Math.min(attemptIndex, sequence.length - 1)],
      attemptIndex,
    };
  }

  _ensureEffect(intent) {
    const key = intent.idempotency_key;
    const existing = this.effects.get(key);
    if (existing) {
      this.dedupeHits += 1;
      return existing;
    }
    const receipt = Object.freeze({
      effect_id: `effect_${key}`,
      idempotency_key: key,
      tool: intent.tool,
      args_hash: intent.args_hash,
      committed_at: this.clock(),
      synthetic: true,
    });
    this.effects.set(key, receipt);
    this.effectOrder.push(key);
    return receipt;
  }

  execute(intent) {
    const { behavior, attemptIndex } = this._behaviorFor(intent.call_id);
    this.attempts.push({
      attempt: attemptIndex + 1,
      call_id: intent.call_id,
      intent_id: intent.intent_id,
      idempotency_key: intent.idempotency_key,
      tool: intent.tool,
      args_hash: intent.args_hash,
      behavior,
      at: this.clock(),
      synthetic: true,
    });
    this.attemptsByCall.set(intent.call_id, attemptIndex + 1);
    switch (behavior) {
      case 'commit':
        return this._ensureEffect(intent);
      case 'commit_then_timeout':
        this._ensureEffect(intent);
        throw new ToolUnknownError('timeout_after_commit');
      case 'timeout_no_commit':
        throw new ToolUnknownError('timeout_before_commit');
      case 'commit_then_indeterminate':
        this._ensureEffect(intent);
        throw new ToolUnknownError('connection_reset_after_commit');
      case 'hard_error':
        throw new ToolExecutionError('tool_error', 'synthetic deterministic tool failure');
      default:
        throw new Error(`unknown FakeTool behavior: ${String(behavior)}`);
    }
  }

  reconcile(intent) {
    this.reconcileCalls.push({
      call_id: intent.call_id,
      intent_id: intent.intent_id,
      idempotency_key: intent.idempotency_key,
      at: this.clock(),
    });
    if (this.reconcileModes[intent.call_id] === 'indeterminate') {
      return { committed: null, not_committed: false, indeterminate: true, receipt: null };
    }
    const effect = this.effects.get(intent.idempotency_key);
    if (effect) {
      return { committed: true, not_committed: false, indeterminate: false, receipt: effect };
    }
    return { committed: false, not_committed: true, indeterminate: false, receipt: null };
  }

  setReconcileMode(callId, mode) {
    if (mode === undefined || mode === null) delete this.reconcileModes[callId];
    else this.reconcileModes[callId] = mode;
  }

  setBehavior(callId, behavior) {
    this.behaviors[callId] = behavior;
  }

  attemptsFor(callId) {
    return this.attemptsByCall.get(callId) ?? 0;
  }

  effectCount() {
    return this.effects.size;
  }

  effectList() {
    return this.effectOrder.map((key) => this.effects.get(key));
  }
}
