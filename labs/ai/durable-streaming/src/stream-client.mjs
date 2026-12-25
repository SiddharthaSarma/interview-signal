import { argsHash, canonicalJson } from './canonical.mjs';
import { TERMINAL_TYPES } from './projection.mjs';

// Client-side stream consumer. It owns only UI state: it renders progress, never
// dispatches tools, and its cursor is the last *contiguously applied* event seq.
// Misordered, duplicate, and post-terminal events are handled explicitly.
export class StreamClient {
  constructor({
    runId,
    cursor = 0,
    pageSize = 3,
    heartbeatIntervalMs = 1_000,
    missedHeartbeatLimit = 2,
  } = {}) {
    if (typeof runId !== 'string' || runId.length === 0) throw new TypeError('runId must be a non-empty string');
    if (!Number.isInteger(cursor) || cursor < 0) throw new RangeError('cursor must be a non-negative integer');
    if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError('pageSize must be a positive integer');
    this.runId = runId;
    this.pageSize = pageSize;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.missedHeartbeatLimit = missedHeartbeatLimit;

    this.cursor = cursor;
    this.seen = new Set();
    this.buffered = new Map();
    this.appliedCount = 0;
    this.duplicates = 0;
    this.repairedEvents = 0;
    this.lateIgnored = [];
    this.assemblyGaps = 0;
    this.integrityErrors = 0;
    this.steps = new Map();
    this.calls = new Map();
    this.intents = new Map();
    this.status = 'idle';
    this.terminal = false;
    this.terminalSeq = null;
    this.cancelRequested = false;
    this.result = null;
    this.terminalEffects = [];

    this.heartbeatsReceived = 0;
    this.lastHeartbeatAt = null;
    this.lastHeartbeatLastSeq = null;
    this.gapDetected = false;
    this.lastReplay = null;
  }

  /**
   * Apply one delivered event. Handles:
   * - duplicate event_id or already-applied seq (at-least-once delivery) -> ignore
   * - future seq (out-of-order delivery) -> buffer until the gap fills
   * - events ordered after a terminal event -> advance cursor, never mutate state
   * Returns { applied, duplicate?, buffered?, drained?, late? }.
   */
  applyEvent(event, { replay = false } = {}) {
    if (!event || event.run_id !== this.runId) {
      throw new Error(`wrong run: expected ${this.runId}, got ${String(event?.run_id)}`);
    }
    if (!Number.isInteger(event.seq) || event.seq < 1 || typeof event.event_id !== 'string') {
      throw new TypeError('event must carry an integer seq >= 1 and a string event_id');
    }
    if (this.seen.has(event.event_id)) {
      this.duplicates += 1;
      const repaired = replay ? this._repairIncompleteUnit(event) : false;
      if (repaired) this.repairedEvents += 1;
      return { applied: false, duplicate: true, repaired };
    }
    if (event.seq <= this.cursor) {
      // Stale re-delivery of an older event (or replay rewind after state was dropped).
      this.seen.add(event.event_id);
      this.duplicates += 1;
      return { applied: false, duplicate: true };
    }
    if (event.seq > this.cursor + 1) {
      const existing = this.buffered.get(event.seq);
      if (existing) {
        if (existing.event_id === event.event_id) {
          this.duplicates += 1;
          return { applied: false, duplicate: true, buffered: true };
        }
        throw new Error(`conflicting events at seq ${event.seq}: ${existing.event_id} vs ${event.event_id}`);
      }
      this.buffered.set(event.seq, event);
      return { applied: false, buffered: true };
    }

    const wasTerminal = this.terminal;
    this._applyNow(event);
    let drained = 0;
    while (this.buffered.has(this.cursor + 1)) {
      const next = this.buffered.get(this.cursor + 1);
      this.buffered.delete(next.seq);
      this._applyNow(next);
      drained += 1;
    }
    return { applied: true, drained, late: wasTerminal };
  }

  /**
   * During a reconnect replay the server may rewind to the start of an incomplete
   * fragmented tool call. Those prefix events were already applied, so they are
   * duplicates for cursor purposes, but a client that lost volatile fragment buffers
   * must still rebuild the unit: duplicate start resets the partial buffers and
   * duplicate deltas refill them. Completed/assembled calls are left untouched.
   */
  _repairIncompleteUnit(event) {
    if (this.terminal) return false;
    const data = event.data ?? {};
    if (event.type === 'tool_call.start') {
      const call = this.calls.get(data.call_id);
      if (!call || call.assembled || call.status !== 'streaming') return false;
      call.fragments = new Map();
      call.finalIndex = null;
      call.missingFragments = [];
      call.argsArrayMatch = null;
      return true;
    }
    if (event.type === 'tool_call.args_delta') {
      const call = this.calls.get(data.call_id);
      if (!call || call.assembled || call.status !== 'streaming') return false;
      const existing = call.fragments.get(data.fragment_index);
      if (existing !== undefined) {
        if (existing !== data.fragment) {
          throw new Error(`protocol_error:conflicting_fragment:${data.call_id}:${data.fragment_index}`);
        }
        return true;
      }
      call.fragments.set(data.fragment_index, data.fragment);
      if (data.final) call.finalIndex = data.fragment_index;
      return true;
    }
    return false;
  }

  _applyNow(event) {
    const previousCursor = this.cursor;
    this.seen.add(event.event_id);
    this.cursor = event.seq;
    this.appliedCount += 1;

    // Terminal state is immutable for rendering. In a correct log no event follows a
    // terminal event; if one arrives (racing worker, stale producer), advance the
    // cursor but record it as late instead of resurrecting or rewriting the UI.
    if (this.terminal) {
      this.lateIgnored.push({ seq: event.seq, event_id: event.event_id, type: event.type });
      return;
    }

    try {
      this._reduce(event);
    } catch (err) {
      // Protocol errors (e.g., conflicting fragments) must not consume the event:
      // roll back the cursor so the caller can reject the frame and retry/alert.
      this.cursor = previousCursor;
      this.appliedCount -= 1;
      this.seen.delete(event.event_id);
      throw err;
    }
  }

  _reduce(event) {
    const data = event.data ?? {};
    switch (event.type) {
      case 'run.started':
        this.status = 'running';
        this.result = null;
        break;
      case 'cancel.requested':
        this.cancelRequested = true;
        break;
      case 'step.started':
        this.steps.set(event.step_id, {
          step_id: event.step_id,
          index: data.index,
          kind: data.kind,
          call_id: data.call_id ?? null,
          status: 'in_progress',
          outcome: null,
        });
        break;
      case 'tool_call.start':
        this.calls.set(data.call_id, {
          call_id: data.call_id,
          tool: data.tool,
          step_id: event.step_id,
          status: 'streaming',
          fragments: new Map(),
          finalIndex: null,
          expectedFragments: null,
          missingFragments: [],
          argsArrayMatch: null,
          assembled: false,
          args: null,
          args_hash: null,
          intent_id: null,
          rejected_reason: null,
        });
        break;
      case 'tool_call.args_delta': {
        const call = this.calls.get(data.call_id);
        if (!call) throw new Error(`protocol_error:args_delta_without_start:${data.call_id}`);
        if (!Number.isInteger(data.fragment_index) || data.fragment_index < 0) {
          throw new Error(`protocol_error:bad_fragment_index:${String(data.fragment_index)}`);
        }
        if (typeof data.fragment !== 'string') throw new Error('protocol_error:fragment_not_string');
        const existing = call.fragments.get(data.fragment_index);
        if (existing !== undefined) {
          // Fragment retry is idempotent only if the bytes are identical.
          if (existing !== data.fragment) {
            throw new Error(`protocol_error:conflicting_fragment:${data.call_id}:${data.fragment_index}`);
          }
          break;
        }
        call.fragments.set(data.fragment_index, data.fragment);
        if (data.final) call.finalIndex = data.fragment_index;
        break;
      }
      case 'tool_call.assembled': {
        let call = this.calls.get(data.call_id);
        if (!call) {
          // No start/arg events seen (e.g., a tail-only reconnect without state).
          call = {
            call_id: data.call_id,
            tool: data.tool,
            step_id: event.step_id,
            status: 'streaming',
            fragments: new Map(),
            finalIndex: null,
            expectedFragments: null,
            missingFragments: [],
            argsArrayMatch: null,
            assembled: false,
            args: null,
            args_hash: null,
            intent_id: null,
            rejected_reason: null,
          };
          this.calls.set(data.call_id, call);
        }
        const expected = Number.isInteger(data.fragment_count) ? data.fragment_count : 0;
        call.expectedFragments = expected;
        const missing = [];
        for (let i = 0; i < expected; i += 1) if (!call.fragments.has(i)) missing.push(i);
        call.missingFragments = missing;
        if (missing.length > 0) this.assemblyGaps += 1;
        let argsMatch = null;
        if (missing.length === 0 && expected > 0) {
          try {
            const joined = Array.from({ length: expected }, (_, i) => call.fragments.get(i)).join('');
            const parsed = JSON.parse(joined);
            argsMatch =
              canonicalJson(parsed) === canonicalJson(data.args) &&
              argsHash(parsed) === data.args_hash;
          } catch {
            argsMatch = false;
          }
          call.argsArrayMatch = argsMatch;
          if (argsMatch === false) this.integrityErrors += 1;
        }
        call.assembled = true;
        call.status = 'assembled';
        call.args = data.args;
        call.args_hash = data.args_hash;
        call.finalIndex = expected > 0 ? expected - 1 : null;
        break;
      }
      case 'tool_call.rejected': {
        let call = this.calls.get(data.call_id);
        if (!call) {
          call = {
            call_id: data.call_id,
            tool: data.tool,
            step_id: event.step_id,
            status: 'rejected',
            fragments: new Map(),
            finalIndex: null,
            expectedFragments: null,
            missingFragments: [],
            argsArrayMatch: null,
            assembled: false,
            args: null,
            args_hash: null,
            intent_id: null,
            rejected_reason: null,
          };
          this.calls.set(data.call_id, call);
        }
        call.status = 'rejected';
        call.rejected_reason = data.reason ?? 'rejected';
        call.args = null;
        break;
      }
      case 'intent.persisted':
        this.intents.set(data.intent_id, {
          intent_id: data.intent_id,
          call_id: data.call_id,
          tool: data.tool,
          args_hash: data.args_hash,
          idempotency_key: data.idempotency_key,
          policy_decision: data.policy_decision ?? 'PENDING',
          status: 'PENDING',
          receipt: null,
          reconciled: false,
          retries: 0,
          closed_reason: null,
        });
        if (this.calls.has(data.call_id)) this.calls.get(data.call_id).intent_id = data.intent_id;
        break;
      case 'intent.sent': {
        const intent = this._intent(data.intent_id);
        intent.status = 'SENT';
        break;
      }
      case 'intent.unknown': {
        const intent = this._intent(data.intent_id);
        intent.status = 'UNKNOWN';
        intent.unknown_reason = data.reason ?? 'ambiguous';
        break;
      }
      case 'intent.retry': {
        const intent = this._intent(data.intent_id);
        intent.status = 'PENDING';
        intent.retries += 1;
        break;
      }
      case 'intent.completed': {
        const intent = this._intent(data.intent_id);
        intent.status = 'COMPLETED';
        intent.receipt = data.receipt;
        if (data.reconciled) intent.reconciled = true;
        break;
      }
      case 'intent.closed': {
        const intent = this._intent(data.intent_id);
        intent.status = data.status;
        intent.closed_reason = data.reason ?? null;
        break;
      }
      case 'step.completed': {
        const step = this.steps.get(event.step_id);
        if (step) {
          step.status = 'completed';
          step.outcome = data.outcome ?? null;
        }
        break;
      }
      case 'run.completed':
        this._applyTerminal(event, 'completed', data.result ?? null);
        break;
      case 'run.failed':
        this._applyTerminal(event, 'failed', null);
        break;
      case 'run.cancelled':
        this._applyTerminal(event, 'cancelled', null);
        break;
      default:
        // Forward-compatible: unknown event types still advance the cursor.
        break;
    }
  }

  _intent(intentId) {
    const intent = this.intents.get(intentId);
    if (!intent) {
      throw new Error(
        `protocol_error:intent_event_without_persisted:${intentId} ` +
          '(cursor-only tail resume needs persisted client state; replay from seq 0 to rebuild)',
      );
    }
    return intent;
  }

  _applyTerminal(event, status, result) {
    const data = event.data ?? {};
    this.terminal = true;
    this.terminalSeq = event.seq;
    this.status = status;
    this.result = result;
    this.terminalEffects = Array.isArray(data.effects_committed) ? [...data.effects_committed] : [];
  }

  /**
   * Backfill/replay after a disconnect or a detected gap.
   * Uses EventStore.planReplay so an incomplete fragmented tool call is replayed from
   * its start; duplicates are deduped. The client's in-memory state must correspond to
   * `cursor` (or be empty at cursor 0); a fresh page with no state should replay from
   * seq 0 rather than trusting only a persisted cursor.
   */
  reconnect(store, { pageSize = this.pageSize } = {}) {
    if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError('pageSize must be positive');
    const plan = store.planReplay(this.runId, this.cursor);
    const cursorAtStart = this.cursor;
    this.buffered.clear();
    let from = plan.startSeq;
    let pages = 0;
    let received = 0;
    while (from <= plan.lastSeq) {
      const page = store.readRange(this.runId, from, pageSize);
      if (page.events.length === 0) break;
      for (const event of page.events) {
        received += 1;
        this.applyEvent(event, { replay: true });
      }
      pages += 1;
      from = page.nextFromSeq;
      if (pages > 1_000_000) throw new Error('replay pagination guard exceeded');
    }
    this.lastReplay = {
      cursorAtStart,
      startSeq: plan.startSeq,
      lastSeq: plan.lastSeq,
      rewound: plan.rewound,
      pages,
      received,
      cursorAfter: this.cursor,
    };
    this.gapDetected = false;
    return this.lastReplay;
  }

  /**
   * Simulate losing volatile partial-fragment buffers while keeping the applied
   * cursor and already-assembled UI state (e.g., a UI snapshot that does not persist
   * per-delta buffers). Reconnect's unit rewind is what restores completeness.
   */
  dropTransientFragmentBuffers() {
    for (const call of this.calls.values()) {
      if (!call.assembled && call.status === 'streaming') {
        call.fragments = new Map();
        call.finalIndex = null;
      }
    }
  }

  /**
   * Handle a transport heartbeat control frame (not a persisted event, consumes no
   * seq). Returns 'ok' | 'replay_needed' | 'stale_heartbeat' | 'terminal'.
   * A heartbeat that reports a last_seq ahead of our cursor proves we missed events.
   */
  heartbeat(frame, now) {
    if (!frame || frame.type !== 'heartbeat') throw new TypeError('expected heartbeat frame');
    if (frame.run_id !== this.runId) throw new Error(`heartbeat for wrong run: ${String(frame.run_id)}`);
    if (!Number.isInteger(frame.last_seq) || frame.last_seq < 0) throw new TypeError('heartbeat last_seq invalid');
    this.heartbeatsReceived += 1;
    this.lastHeartbeatAt = now;
    this.lastHeartbeatLastSeq = frame.last_seq;
    if (this.terminal) return 'terminal';
    if (frame.last_seq > this.cursor) {
      this.gapDetected = true;
      return 'replay_needed';
    }
    if (frame.last_seq < this.cursor) return 'stale_heartbeat';
    return 'ok';
  }

  /** Simulated-clock liveness check: no real timers are involved. */
  checkLiveness(now) {
    if (this.terminal) return 'terminal';
    if (this.lastHeartbeatAt === null) return 'no_heartbeat';
    if (now - this.lastHeartbeatAt > this.heartbeatIntervalMs * this.missedHeartbeatLimit) return 'stale';
    return 'alive';
  }

  /** Renderable state for assertions/demos (excludes transport counters like duplicates). */
  snapshotState() {
    return {
      run_id: this.runId,
      cursor: this.cursor,
      status: this.status,
      terminal: this.terminal,
      terminal_seq: this.terminalSeq,
      cancel_requested: this.cancelRequested,
      result: this.result,
      terminal_effects: this.terminalEffects,
      calls: [...this.calls.values()]
        .sort((a, b) => a.call_id.localeCompare(b.call_id))
        .map((call) => ({
          call_id: call.call_id,
          tool: call.tool,
          status: call.status,
          args: call.args,
          args_hash: call.args_hash,
          intent_id: call.intent_id,
          received_fragments: call.fragments.size,
          expected_fragments: call.expectedFragments,
          missing_fragments: [...call.missingFragments],
          args_match: call.argsArrayMatch,
          rejected_reason: call.rejected_reason,
        })),
      intents: [...this.intents.values()]
        .sort((a, b) => a.intent_id.localeCompare(b.intent_id))
        .map((intent) => ({
          intent_id: intent.intent_id,
          call_id: intent.call_id,
          tool: intent.tool,
          status: intent.status,
          args_hash: intent.args_hash,
          idempotency_key: intent.idempotency_key,
          receipt: intent.receipt,
          reconciled: intent.reconciled,
          retries: intent.retries,
          closed_reason: intent.closed_reason,
        })),
      steps: [...this.steps.values()]
        .sort((a, b) => a.step_id.localeCompare(b.step_id))
        .map((step) => ({
          step_id: step.step_id,
          index: step.index,
          kind: step.kind,
          call_id: step.call_id,
          status: step.status,
          outcome: step.outcome,
        })),
      assembly_gaps: this.assemblyGaps,
      integrity_errors: this.integrityErrors,
      late_ignored: [...this.lateIgnored],
    };
  }
}

export function isTerminalEvent(event) {
  return Boolean(event && TERMINAL_TYPES.has(event.type));
}
