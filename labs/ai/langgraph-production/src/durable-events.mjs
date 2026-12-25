// Append-only durable run event log for the AP-20 lab.
//
// These events are the durable/run-level record: run/step/event IDs, a per-run
// monotonic sequence, lifecycle and interrupt/checkpoint events. They are
// distinct from the ephemeral, fine-grained client stream (token deltas,
// custom progress, per-node updates) produced by graph.stream().
//
// In this lab the log is in memory so a simulated crash can be followed by a
// resume in the same process. In a real system it would be persisted (or derived
// from a durable store); the contract is what matters: events survive the run,
// have monotonic seq/cursor, and can be replayed with read(runId, afterSeq).
export class RunEventLog {
  constructor() {
    this.events = [];
    this.byRun = new Map();
    this.seqByRun = new Map();
  }

  append(runId, threadId, type, data = {}) {
    const seq = (this.seqByRun.get(runId) ?? 0) + 1;
    this.seqByRun.set(runId, seq);
    const event = {
      runId,
      threadId,
      seq,
      eventId: `${runId}:${seq}`,
      type,
      durable: true,
      step: data.step ?? null,
      node: data.node ?? null,
      data
    };
    this.events.push(event);
    if (!this.byRun.has(runId)) this.byRun.set(runId, []);
    this.byRun.get(runId).push(event);
    return event;
  }

  /** Replay events for a run with seq > afterSeq (cursor semantics). */
  read(runId, afterSeq = 0) {
    return (this.byRun.get(runId) ?? []).filter((event) => event.seq > afterSeq);
  }

  forRun(runId) {
    return [...(this.byRun.get(runId) ?? [])];
  }

  typesFor(runId) {
    return this.forRun(runId).map((event) => event.type);
  }

  get size() {
    return this.events.length;
  }
}
