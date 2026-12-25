import { eventIdFor } from './ids.mjs';
import {
  TERMINAL_TYPES,
  cancelRequested as cancelRequestedIn,
  latestTerminal,
  projectIntents,
} from './projection.mjs';

// Fictional in-memory event store + intent CAS. In production this role is played by
// a durable append-only log/table with unique (run_id, seq) and unique intent claims;
// this fake exists to make ordering, replay, CAS, and recovery observable.
export class EventStore {
  constructor({ clock = () => 0 } = {}) {
    this.clock = clock;
    this.runs = new Map();
  }

  ensureRun(runId) {
    if (typeof runId !== 'string' || runId.length === 0) throw new TypeError('runId must be a non-empty string');
    let run = this.runs.get(runId);
    if (!run) {
      run = { events: [], lastSeq: 0 };
      this.runs.set(runId, run);
    }
    return run;
  }

  _run(runId) {
    const run = this.runs.get(runId);
    if (!run) throw new Error(`unknown_run:${runId}`);
    return run;
  }

  /** Append one event, assigning the next per-run monotonic seq and a unique event_id. */
  append(runId, { type, step_id = null, data = {} } = {}) {
    if (typeof type !== 'string' || type.length === 0) throw new TypeError('event type must be a non-empty string');
    const run = this._run(runId);
    const seq = run.lastSeq + 1;
    const event = Object.freeze({
      run_id: runId,
      seq,
      event_id: eventIdFor(runId, seq),
      step_id,
      ts: this.clock(),
      type,
      data: Object.freeze({ ...data }),
    });
    run.events.push(event);
    run.lastSeq = seq;
    return event;
  }

  all(runId) {
    return [...this._run(runId).events];
  }

  lastSeq(runId) {
    return this._run(runId).lastSeq;
  }

  eventBySeq(runId, seq) {
    const run = this._run(runId);
    if (!Number.isInteger(seq) || seq < 1 || seq > run.lastSeq) {
      throw new RangeError(`seq out of range: ${seq}`);
    }
    return run.events[seq - 1];
  }

  /**
   * Raw cursor read (no unit alignment): events with seq > afterSeq, ascending.
   * Cursor is a position, not a promise that the consumer may skip unit boundaries.
   */
  readSince(runId, afterSeq, { limit = Infinity } = {}) {
    const run = this._run(runId);
    if (!Number.isInteger(afterSeq) || afterSeq < 0) throw new RangeError(`invalid cursor: ${afterSeq}`);
    if (afterSeq > run.lastSeq) throw new RangeError(`cursor ${afterSeq} is ahead of log ${run.lastSeq}`);
    assertLimit(limit);
    const events = [];
    for (let seq = afterSeq + 1; seq <= run.lastSeq && events.length < limit; seq += 1) {
      events.push(run.events[seq - 1]);
    }
    const nextCursor = events.length > 0 ? events[events.length - 1].seq : afterSeq;
    return { events, nextCursor, hasMore: nextCursor < run.lastSeq };
  }

  /**
   * Plan a reconnect replay. The cursor is the last contiguously applied event seq;
   * replay normally starts at cursor + 1. If the cursor sits inside a fragmented tool
   * call unit whose assembled/rejected event has not been reached, replay rewinds to
   * that unit's tool_call.start so a consumer with volatile fragment buffers still
   * receives every fragment. Rewind only re-sends events the consumer already saw;
   * clients dedupe by event_id.
   */
  planReplay(runId, afterSeq) {
    const run = this._run(runId);
    if (!Number.isInteger(afterSeq) || afterSeq < 0) throw new RangeError(`invalid cursor: ${afterSeq}`);
    if (afterSeq > run.lastSeq) throw new RangeError(`cursor ${afterSeq} is ahead of log ${run.lastSeq}`);
    let startSeq = afterSeq + 1;
    const events = run.events;
    for (let i = 0; i < events.length; i += 1) {
      const start = events[i];
      if (start.type !== 'tool_call.start' || start.seq > afterSeq) continue;
      const callId = start.data.call_id;
      // Find the end of *this* attempt's fragment unit. A resumed step may append a
      // second tool_call.start for the same call_id; each start pairs with the first
      // assembled/rejected event after it.
      let endSeq = null;
      for (let j = i + 1; j < events.length; j += 1) {
        const candidate = events[j];
        if (
          (candidate.type === 'tool_call.assembled' || candidate.type === 'tool_call.rejected') &&
          candidate.data.call_id === callId
        ) {
          endSeq = candidate.seq;
          break;
        }
      }
      if (endSeq === null || endSeq > afterSeq) startSeq = Math.min(startSeq, start.seq);
    }
    return {
      run_id: runId,
      afterSeq,
      startSeq,
      lastSeq: run.lastSeq,
      rewound: startSeq <= afterSeq,
    };
  }

  /** Read an inclusive range starting at fromSeq, at most limit events. */
  readRange(runId, fromSeq, limit = Infinity) {
    const run = this._run(runId);
    if (!Number.isInteger(fromSeq) || fromSeq < 1) throw new RangeError(`invalid fromSeq: ${fromSeq}`);
    assertLimit(limit);
    if (fromSeq > run.lastSeq) return { events: [], nextFromSeq: fromSeq, hasMore: false };
    const events = [];
    for (let seq = fromSeq; seq <= run.lastSeq && events.length < limit; seq += 1) {
      events.push(run.events[seq - 1]);
    }
    const lastReturned = events[events.length - 1].seq;
    return { events, nextFromSeq: lastReturned + 1, hasMore: lastReturned < run.lastSeq };
  }

  /**
   * Fictional compare-and-set for the intent claim PENDING -> SENT. A real store makes
   * this atomic with a conditional update/unique constraint; duplicate workers lose
   * the race and must reconcile rather than execute.
   */
  claimIntent(runId, intentId) {
    const events = this._run(runId).events;
    const intent = projectIntents(events).get(intentId);
    if (!intent || intent.status !== 'PENDING') return null;
    return this.append(runId, {
      type: 'intent.sent',
      step_id: intent.step_id,
      data: { intent_id: intentId, call_id: intent.call_id, idempotency_key: intent.idempotency_key },
    });
  }

  isTerminal(runId) {
    return latestTerminal(this._run(runId).events) !== null;
  }

  terminalEvent(runId) {
    return latestTerminal(this._run(runId).events);
  }

  cancelRequested(runId) {
    return cancelRequestedIn(this._run(runId).events);
  }

  /** Transport control frame; NOT persisted in the event log and consumes no seq. */
  heartbeat(runId, now = this.clock()) {
    return {
      type: 'heartbeat',
      run_id: runId,
      last_seq: this._run(runId).lastSeq,
      ts: now,
    };
  }
}

export function isTerminalType(type) {
  return TERMINAL_TYPES.has(type);
}

function assertLimit(limit) {
  if (limit !== Infinity && (!Number.isInteger(limit) || limit < 1)) {
    throw new RangeError(`limit must be a positive integer or Infinity, got ${String(limit)}`);
  }
}
