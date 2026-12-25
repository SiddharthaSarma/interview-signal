// Agent harness: the deterministic boundary around a fake model and fake tool.
//
// Flow for a model proposal:
//   model proposes -> policy authorizes outside the model -> intent persisted
//   (with an idempotency key derived from the ledger-assigned intent id, never
//   from model input) -> approval pause/resume if required -> atomic lease
//   claim -> downstream execute -> COMPLETED receipt, or UNKNOWN on ambiguity
//   -> reconciliation by key. Crashes are recovered from the durable snapshot.
import { createClock } from './rng.mjs';
import { Ledger, deriveIdempotencyKey } from './ledger.mjs';
import { RewardService, FencedError, TimeoutError } from './tools.mjs';
import { authorizeProposal, mergeApprovalScope, REWARD_POLICY } from './policy.mjs';
import { FaultInjector } from './faults.mjs';

function compactArgs(args) {
  try {
    return JSON.stringify(args);
  } catch {
    return String(args);
  }
}

export class Harness {
  constructor({ ledger, tools, clock, faults = null, trace = [] } = {}) {
    if (!ledger || !tools || !clock) throw new Error('Harness requires { ledger, tools, clock }');
    this.ledger = ledger;
    this.tools = tools;
    this.clock = clock;
    this.faults = faults ?? new FaultInjector();
    this.trace = trace;
  }

  _trace(scope, message) {
    this.trace.push(`[${scope}] ${message}`);
  }

  // Authorize a proposal and build (but do not persist) its intent record.
  // Allocation of the intent id is the only ledger mutation here; the key is
  // derived from that id, so model-supplied keys can never select a key.
  _buildIntentRecord({ tool, rawArgs, claimedKey = null, supersedes = null, origin = 'model' }) {
    const auth = authorizeProposal({ tool, args: rawArgs });
    const intent_id = this.ledger.nextIntentId();
    const now = this.clock.now();
    const args =
      auth.args ?? (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? structuredClone(rawArgs) : {});
    const record = {
      intent_id,
      idempotency_key: deriveIdempotencyKey(intent_id),
      tool: typeof tool === 'string' ? tool : String(tool ?? ''),
      args,
      state: null,
      decision: null,
      rejection: null,
      approval_reason: null,
      supersedes,
      superseded_by: null,
      origin,
      model_claimed_key: claimedKey === null ? null : structuredClone(claimedKey),
      created_at: now,
      updated_at: now,
      attempts: [],
      lease: null,
      result: null,
    };
    if (!auth.allowed) {
      record.state = 'REJECTED';
      record.decision = { action: 'reject', by: 'policy', code: auth.code, reason: auth.reason, decided_at: now };
      record.rejection = { code: auth.code, reason: auth.reason };
    } else if (auth.requires_approval) {
      record.state = 'AWAITING_APPROVAL';
      record.approval_reason = auth.approval_reason;
    } else {
      record.state = 'PENDING';
      record.decision = { action: 'auto_approve', by: 'policy', decided_at: now };
    }
    record.authorization = {
      allowed: auth.allowed,
      requires_approval: auth.requires_approval,
      code: auth.code ?? null,
    };
    return { record, auth };
  }

  // Model proposal entry point. `defer: true` persists an auto-approved intent
  // in PENDING (outbox) without delivering it, so queue/lease faults can be
  // injected explicitly. Model-supplied `claimed_idempotency_key` is recorded
  // for audit and ignored.
  submit(proposal, { defer = false } = {}) {
    if (proposal === null || typeof proposal !== 'object' || Array.isArray(proposal)) {
      throw new Error('proposal must be an object');
    }
    const tool = proposal.tool;
    const rawArgs = proposal.args;
    const claimedKey = proposal.claimed_idempotency_key ?? null;
    this._trace(
      'model',
      `proposal tool=${JSON.stringify(tool)} args=${compactArgs(rawArgs)}${claimedKey !== null ? ` claimed_key=${JSON.stringify(claimedKey)} (untrusted)` : ''}`,
    );

    // Crash window 1: model has proposed, but nothing has been persisted.
    this.faults.trigger('before_intent_persist', { tool });

    const { record, auth } = this._buildIntentRecord({ tool, rawArgs, claimedKey, supersedes: null, origin: 'model' });
    if (!auth.allowed) {
      this._trace('policy', `REJECT tool=${JSON.stringify(tool)} code=${auth.code} reason=${auth.reason}`);
    } else if (auth.requires_approval) {
      this._trace(
        'policy',
        `ALLOW tool=${record.tool} member=${record.args.member_id} points=${record.args.points} reason=${record.args.reason} -> approval required (${auth.approval_reason})`,
      );
    } else {
      this._trace(
        'policy',
        `ALLOW tool=${record.tool} member=${record.args.member_id} points=${record.args.points} reason=${record.args.reason} -> auto-approved (<= ${REWARD_POLICY.approvalThresholdPoints})`,
      );
    }

    this.ledger.addIntent(record);
    this.ledger.checkpoint();
    this._trace(
      'ledger',
      `persist ${record.intent_id} state=${record.state} key=${record.idempotency_key}${claimedKey !== null ? '; model-supplied key ignored' : ''}`,
    );

    // Crash window 2: the intent is durable, but no downstream call happened.
    this.faults.trigger('after_intent_persist', { intent_id: record.intent_id, state: record.state });

    if (record.state === 'AWAITING_APPROVAL') {
      this._trace('approval', `pause ${record.intent_id}: awaiting human decision; zero downstream calls made`);
      return { status: 'awaiting_approval', intent_id: record.intent_id };
    }
    if (record.state === 'REJECTED') {
      return { status: 'rejected', intent_id: record.intent_id, code: auth.code, reason: auth.reason };
    }
    if (defer) {
      this._trace('outbox', `queued ${record.intent_id} (PENDING); worker delivery deferred`);
      return { status: 'queued', intent_id: record.intent_id };
    }
    return this.deliver(record.intent_id, { worker: 'executor' });
  }

  // Claim a lease for an intent. Returns { ok: false, reason } when the intent
  // is completed/rejected/superseded/awaiting, or when another live lease exists.
  claim(intentId, { worker = 'worker', ttlMs = 1000, takeover = false } = {}) {
    const result = this.ledger.claimLease(intentId, { owner: worker, ttlMs, now: this.clock.now(), takeover });
    if (!result.ok) {
      this._trace(
        'fence',
        `claim DENIED ${intentId} worker=${worker} reason=${result.reason}${result.holder ? ` holder=${result.holder} expires_at=${result.expires_at}` : ''}`,
      );
      return result;
    }
    this.ledger.checkpoint();
    this._trace(
      'fence',
      `claim ${intentId} worker=${worker} fence_token=${result.token} expires_at=${result.expires_at}${result.previous_lease ? ` (replaces token=${result.previous_lease.token})` : ''}`,
    );
    return result;
  }

  // Claim + execute in one call (normal delivery path). Duplicate deliveries of
  // a completed intent are deduped; concurrent deliveries while a lease is live
  // are denied; a delivery after expiry gets a new fencing token.
  deliver(intentId, { worker = 'worker', ttlMs = 1000, takeover = false } = {}) {
    const intent = this.ledger.requireIntent(intentId);
    if (intent.state === 'COMPLETED') {
      this._trace('delivery', `duplicate delivery for ${intentId} ignored: already COMPLETED (no downstream call)`);
      return { status: 'deduped', intent_id: intentId, reason: 'already_completed', effect_id: intent.result?.effect_id ?? null };
    }
    if (intent.state === 'REJECTED' || intent.state === 'SUPERSEDED') {
      this._trace('delivery', `delivery refused for ${intentId}: state=${intent.state}`);
      return { status: 'not_deliverable', intent_id: intentId, reason: intent.state.toLowerCase() };
    }
    const claim = this.claim(intentId, { worker, ttlMs, takeover });
    if (!claim.ok) {
      const status =
        claim.reason === 'already_completed' ? 'deduped' : claim.reason === 'lease_active' ? 'claim_failed' : 'not_deliverable';
      return { status, intent_id: intentId, reason: claim.reason, holder: claim.holder ?? null };
    }
    return this.executeClaimed(intentId, claim.token);
  }

  // Execute downstream work for a previously claimed lease token. This is the
  // only place where the fake tool is called.
  executeClaimed(intentId, token) {
    const intent = this.ledger.requireIntent(intentId);
    const now = this.clock.now();
    if (!this.ledger.holdsLease(intentId, token, now)) {
      const current = intent.lease ? `${intent.lease.owner}#${intent.lease.token}` : 'none';
      this._trace(
        'fence',
        `STALE worker fenced for ${intentId} token=${token} (state=${intent.state}, current lease=${current})`,
      );
      return { status: 'fenced', intent_id: intentId, token, current_token: intent.lease?.token ?? null };
    }
    const worker = intent.lease.owner;
    // Re-check at call time: the lease may expire while the worker is stalled.
    const guard = () => this.ledger.holdsLease(intentId, token, this.clock.now());
    this._trace(
      'tool',
      `execute ${intentId} key=${intent.idempotency_key} member=${intent.args.member_id} points=${intent.args.points} worker=${worker} fence_token=${token}`,
    );

    let receipt;
    try {
      receipt = this.tools.execute({
        key: intent.idempotency_key,
        args: intent.args,
        intent_id: intentId,
        now,
        guard,
        worker,
        fence_token: token,
      });
    } catch (error) {
      if (error instanceof FencedError) {
        this._trace('fence', `downstream guard rejected stale worker for ${intentId} token=${token}`);
        return { status: 'fenced', intent_id: intentId, token, reason: 'downstream_guard' };
      }
      if (error instanceof TimeoutError) {
        // Ambiguous outcome: the effect may or may not exist downstream. The
        // intent stays recoverable as UNKNOWN and is reconciled by key later.
        this.ledger.markUnknown(intentId, this.clock.now());
        this.ledger.checkpoint();
        this._trace('ledger', `intent ${intentId} -> UNKNOWN after ambiguous timeout (${error.message}); effect may or may not exist`);
        return { status: 'unknown', intent_id: intentId, reason: error.message };
      }
      throw error;
    }

    // Crash window 3: downstream committed, but the ledger has not yet
    // checkpointed COMPLETED. Recovery will find the effect by key.
    this.faults.trigger('after_commit_before_checkpoint', {
      intent_id: intentId,
      key: intent.idempotency_key,
      effect_id: receipt.effect_id,
    });

    this.ledger.markCompleted(intentId, receipt, this.clock.now());
    this.ledger.checkpoint();
    this._trace('ledger', `intent ${intentId} -> COMPLETED effect=${receipt.effect_id} key=${intent.idempotency_key}`);
    return { status: 'completed', intent_id: intentId, receipt, effect_id: receipt.effect_id, key: intent.idempotency_key };
  }

  // Reconcile an UNKNOWN or in-flight SENT intent by querying downstream by
  // idempotency key. If the effect exists, mark COMPLETED without retrying. If
  // it does not exist, retrying the same intent + key is safe (at most one
  // effect will be committed).
  reconcile(intentId, { worker = 'reconciler', ttlMs = 1000 } = {}) {
    const intent = this.ledger.requireIntent(intentId);
    if (intent.state !== 'SENT' && intent.state !== 'UNKNOWN') {
      return { status: 'not_reconcilable', intent_id: intentId, state: intent.state };
    }
    const now = this.clock.now();
    const effect = this.tools.queryByKey(intent.idempotency_key);
    if (effect) {
      const receipt = {
        receipt_id: `rc-${effect.effect_id}`,
        effect_id: effect.effect_id,
        key: effect.key,
        status: 'reconciled_from_query',
        committed_at: effect.committed_at,
        worker: effect.worker,
        fence_token: effect.fence_token,
        member_id: effect.member_id,
        points: effect.points,
        memo: effect.note ?? '',
      };
      this.ledger.markCompleted(intentId, receipt, now);
      this.ledger.checkpoint();
      this._trace(
        'reconcile',
        `query key=${intent.idempotency_key} FOUND effect=${effect.effect_id}; ${intentId} -> COMPLETED without retry`,
      );
      return { status: 'reconciled', intent_id: intentId, outcome: 'completed_from_query', effect_id: effect.effect_id, receipt };
    }
    this._trace('reconcile', `query key=${intent.idempotency_key} found no effect for ${intentId}; retrying the same intent and key`);
    // takeover: a reconciler may take over an in-flight SENT intent whose
    // lease is still live (the old worker is considered lost). Its token is
    // fenced off; the downstream key dedupe is the second line of defense.
    const claim = this.claim(intentId, { worker, ttlMs, takeover: true });
    if (!claim.ok) {
      const status = claim.reason === 'already_completed' ? 'deduped' : 'claim_failed';
      return { status, intent_id: intentId, reason: claim.reason };
    }
    return this.executeClaimed(intentId, claim.token);
  }

  // Human approval resume. The decision is persisted before any execution.
  //   approve (no scope): execute the same intent.
  //   approve + scope:    narrow points -> supersede old -> new intent ->
  //                       revalidate + reauthorize -> execute/pause/reject.
  //   edit:               replace args -> supersede old -> new intent ->
  //                       revalidate + reauthorize -> execute/pause/reject.
  //   reject:             mark REJECTED; zero downstream calls.
  resume(intentId, decision, { approver = 'approver', defer = false } = {}) {
    const intent = this.ledger.requireIntent(intentId);
    if (intent.state !== 'AWAITING_APPROVAL') {
      throw new Error(`intent ${intentId} is not awaiting approval (state=${intent.state})`);
    }
    if (decision === null || typeof decision !== 'object' || Array.isArray(decision)) {
      throw new Error('approval decision must be an object');
    }
    const now = this.clock.now();
    const action = decision.action;

    if (action === 'reject') {
      const reason = typeof decision.reason === 'string' && decision.reason.trim() ? decision.reason.trim() : 'rejected_by_approver';
      this.ledger.recordDecision(intentId, { action: 'reject', by: approver, reason, decided_at: now }, now);
      this.ledger.markRejected(intentId, now);
      this.ledger.checkpoint();
      this._trace('approval', `REJECT ${intentId} by=${approver} reason=${reason}; zero downstream calls`);
      return { status: 'rejected', intent_id: intentId, reason };
    }

    if (action === 'approve' && decision.scope == null) {
      this.ledger.recordDecision(intentId, { action: 'approve', by: approver, decided_at: now }, now);
      this.ledger.checkpoint();
      this._trace('approval', `APPROVE ${intentId} by=${approver} args unchanged; decision persisted`);
      if (defer) {
        this._trace('outbox', `queued ${intentId} after approval (decision persisted; delivery deferred)`);
        return { status: 'queued', intent_id: intentId };
      }
      return this.deliver(intentId, { worker: 'executor' });
    }

    if (action === 'approve') {
      const merged = mergeApprovalScope(intent.args, decision.scope);
      if (!merged.ok) {
        throw Object.assign(new Error(`invalid approval scope: ${merged.detail}`), { code: merged.code });
      }
      const decisionRecord = {
        action: 'approve',
        scope: structuredClone(decision.scope),
        effective_args: structuredClone(merged.args),
        by: approver,
        decided_at: now,
      };
      return this._supersedeAndSubmit({
        oldIntent: intent,
        decisionRecord,
        effectiveArgs: merged.args,
        origin: 'scoped_approve',
        approver,
        defer,
      });
    }

    if (action === 'edit') {
      if (decision.args === null || typeof decision.args !== 'object' || Array.isArray(decision.args)) {
        throw new Error('edit decision requires an args object');
      }
      const decisionRecord = { action: 'edit', args: structuredClone(decision.args), by: approver, decided_at: now };
      return this._supersedeAndSubmit({
        oldIntent: intent,
        decisionRecord,
        effectiveArgs: structuredClone(decision.args),
        origin: 'edit',
        approver,
        defer,
      });
    }

    throw new Error(`unsupported approval action: ${JSON.stringify(action)}`);
  }

  // Replace an AWAITING_APPROVAL intent with a new intent built from the
  // approver's effective args. The old intent is SUPERSEDED in the same
  // checkpoint as the new intent is persisted, so it can never execute.
  _supersedeAndSubmit({ oldIntent, decisionRecord, effectiveArgs, origin, approver, defer }) {
    const now = this.clock.now();
    const { record: nextIntent, auth } = this._buildIntentRecord({
      tool: oldIntent.tool,
      rawArgs: effectiveArgs,
      claimedKey: null,
      supersedes: oldIntent.intent_id,
      origin,
    });
    this.ledger.recordDecision(oldIntent.intent_id, decisionRecord, now);
    this.ledger.markSuperseded(oldIntent.intent_id, nextIntent.intent_id, now);
    this.ledger.addIntent(nextIntent);
    this.ledger.checkpoint();

    const label = origin === 'edit' ? 'EDIT' : 'SCOPED_APPROVE';
    this._trace(
      'approval',
      `${label} ${oldIntent.intent_id} by=${approver} -> replacement ${nextIntent.intent_id} args=${compactArgs(nextIntent.args)}`,
    );
    if (nextIntent.state === 'REJECTED') {
      this._trace('policy', `REJECT revalidated ${nextIntent.intent_id} code=${auth.code} reason=${auth.reason}`);
      this._trace('ledger', `supersede ${oldIntent.intent_id} -> ${nextIntent.intent_id} (old intent zero effects; replacement REJECTED)`);
      return {
        status: 'rejected',
        intent_id: nextIntent.intent_id,
        superseded_intent_id: oldIntent.intent_id,
        code: auth.code,
        reason: auth.reason,
      };
    }
    this._trace(
      'policy',
      `ALLOW revalidated ${nextIntent.intent_id} member=${nextIntent.args.member_id} points=${nextIntent.args.points} reason=${nextIntent.args.reason} -> ${nextIntent.state === 'AWAITING_APPROVAL' ? 'approval required' : 'auto-approved'}`,
    );
    this._trace('ledger', `supersede ${oldIntent.intent_id} -> ${nextIntent.intent_id}; old intent can never execute`);
    if (nextIntent.state === 'AWAITING_APPROVAL') {
      this._trace('approval', `pause ${nextIntent.intent_id}: replacement still exceeds the auto-approval threshold; zero downstream calls`);
      return { status: 'awaiting_approval', intent_id: nextIntent.intent_id, superseded_intent_id: oldIntent.intent_id };
    }
    if (defer) {
      this._trace('outbox', `queued ${nextIntent.intent_id} (PENDING); worker delivery deferred`);
      return { status: 'queued', intent_id: nextIntent.intent_id, superseded_intent_id: oldIntent.intent_id };
    }
    const outcome = this.deliver(nextIntent.intent_id, { worker: 'executor' });
    return { ...outcome, superseded_intent_id: oldIntent.intent_id };
  }

  // Crash recovery: restore the durable snapshot, then drain recoverable work.
  //   PENDING / approved-AWAITING -> claim and execute (outbox replay)
  //   SENT / UNKNOWN               -> reconcile by key (query, then retry if safe)
  recover({ worker = 'recovery', ttlMs = 1000 } = {}) {
    this.ledger.recover();
    this._trace('recover', `restored durable snapshot v${this.ledger.state.version}; scanning ${this.ledger.listIntents().length} intent(s)`);
    const results = [];
    for (const intent of [...this.ledger.listIntents()]) {
      if (intent.state === 'PENDING' || (intent.state === 'AWAITING_APPROVAL' && intent.decision?.action === 'approve')) {
        const claim = this.claim(intent.intent_id, { worker, ttlMs, takeover: false });
        if (!claim.ok) {
          results.push({ status: 'skipped', intent_id: intent.intent_id, reason: claim.reason });
          continue;
        }
        results.push(this.executeClaimed(intent.intent_id, claim.token));
        continue;
      }
      if (intent.state === 'SENT' || intent.state === 'UNKNOWN') {
        results.push(this.reconcile(intent.intent_id, { worker, ttlMs }));
      }
    }
    if (results.length === 0) this._trace('recover', 'nothing to recover: no PENDING outbox entries and no in-flight SENT/UNKNOWN intents');
    return results;
  }
}

export function createWorld({ behaviors = ['ok'], faults: faultPlan = {}, trace = [], startTime = 1000 } = {}) {
  const clock = createClock(startTime);
  const ledger = new Ledger();
  const tools = new RewardService({ behaviors });
  const faultInjector = new FaultInjector(faultPlan, { trace });
  const harness = new Harness({ ledger, tools, clock, faults: faultInjector, trace });
  return { clock, ledger, tools, faults: faultInjector, harness, trace };
}
