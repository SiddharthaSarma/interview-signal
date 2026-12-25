// Pure projections over the append-only event log. These are the durable run's
// read model: intent state, step completion, terminal state, and committed effects.
// The client keeps its own UI state; both are derived from the same event ordering.
export const TERMINAL_TYPES = new Set(['run.completed', 'run.failed', 'run.cancelled']);

export const CLOSED_WITHOUT_EFFECT = new Set([
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'REVOKED',
  'SUPERSEDED',
  'DENIED',
  'FAILED',
]);

/** Latest projected intent state, keyed by intent_id, in first-persisted order. */
export function projectIntents(events) {
  const intents = new Map();
  for (const event of events) {
    const data = event.data ?? {};
    switch (event.type) {
      case 'intent.persisted': {
        intents.set(data.intent_id, {
          intent_id: data.intent_id,
          call_id: data.call_id,
          step_id: event.step_id,
          tool: data.tool,
          args: data.args,
          args_hash: data.args_hash,
          idempotency_key: data.idempotency_key,
          policy_decision: data.policy_decision,
          status: 'PENDING',
          created_seq: event.seq,
          sent_seq: null,
          completed_seq: null,
          receipt: null,
          unknown_reason: null,
          closed_reason: null,
          retry_count: 0,
          reconcile_count: 0,
          reconciled: false,
        });
        break;
      }
      case 'intent.sent': {
        const intent = intents.get(data.intent_id);
        if (intent && intent.status === 'PENDING') {
          intent.status = 'SENT';
          intent.sent_seq = event.seq;
        }
        break;
      }
      case 'intent.unknown': {
        const intent = intents.get(data.intent_id);
        if (intent && (intent.status === 'SENT' || intent.status === 'UNKNOWN')) {
          intent.status = 'UNKNOWN';
          intent.unknown_reason = data.reason ?? 'ambiguous';
        }
        break;
      }
      case 'intent.retry': {
        const intent = intents.get(data.intent_id);
        if (intent && (intent.status === 'SENT' || intent.status === 'UNKNOWN')) {
          intent.status = 'PENDING';
          intent.retry_count += 1;
        }
        break;
      }
      case 'intent.completed': {
        const intent = intents.get(data.intent_id);
        if (intent) {
          intent.status = 'COMPLETED';
          intent.receipt = data.receipt;
          intent.completed_seq = event.seq;
          if (data.reconciled) {
            intent.reconciled = true;
            intent.reconcile_count += 1;
          }
        }
        break;
      }
      case 'intent.closed': {
        const intent = intents.get(data.intent_id);
        if (intent) {
          intent.status = data.status;
          intent.closed_reason = data.reason ?? null;
        }
        break;
      }
      default:
        break;
    }
  }
  return intents;
}

export function latestTerminal(events) {
  let terminal = null;
  for (const event of events) {
    if (TERMINAL_TYPES.has(event.type)) terminal = event;
  }
  return terminal;
}

export function cancelRequested(events) {
  return events.some((event) => event.type === 'cancel.requested');
}

export function committedEffects(events) {
  return [...projectIntents(events).values()]
    .filter((intent) => intent.status === 'COMPLETED')
    .map((intent) => ({
      intent_id: intent.intent_id,
      call_id: intent.call_id,
      idempotency_key: intent.idempotency_key,
      receipt: intent.receipt,
    }));
}

/**
 * Open intents whose external outcome is not yet recorded as COMPLETED. SENT and
 * UNKNOWN may already have committed a side effect; an escalated run reports them
 * separately from confirmed `effects_committed`.
 */
export function unsettledIntentRefs(events) {
  return [...projectIntents(events).values()]
    .filter((intent) => intent.status === 'SENT' || intent.status === 'UNKNOWN' || intent.status === 'PENDING')
    .map((intent) => ({
      intent_id: intent.intent_id,
      call_id: intent.call_id,
      idempotency_key: intent.idempotency_key,
      status: intent.status,
      effect_may_have_committed: intent.status === 'SENT' || intent.status === 'UNKNOWN',
    }));
}

export function completedCallIds(events) {
  const done = new Set();
  for (const event of events) {
    if (event.type === 'step.completed' && event.data?.call_id) done.add(event.data.call_id);
  }
  return done;
}

export function rejectedCallIds(events) {
  const rejected = new Set();
  for (const event of events) {
    if (event.type === 'tool_call.rejected') rejected.add(event.data.call_id);
  }
  return rejected;
}
