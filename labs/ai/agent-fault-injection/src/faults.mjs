// Crash-window fault injector. A crash is simulated by throwing CrashError at
// a named point; the scenario then calls harness.recover(), which discards
// uncheckpointed ledger state (the durable snapshot survives) and drains
// recoverable work. Downstream effects and the clock are never rolled back.
export class CrashError extends Error {
  constructor(point, context = {}) {
    super(`simulated process crash at ${point}`);
    this.name = 'CrashError';
    this.code = 'SIMULATED_CRASH';
    this.point = point;
    this.context = structuredClone(context);
  }
}

export class FaultInjector {
  // plan: { pointName: occurrenceNumber } — crash on the Nth trigger of that point.
  constructor(plan = {}, { trace = [] } = {}) {
    this.plan = { ...plan };
    this.trace = trace;
    this.counts = {};
    this.fired = [];
  }

  trigger(point, context = {}) {
    const target = this.plan[point];
    if (target === undefined) return;
    this.counts[point] = (this.counts[point] ?? 0) + 1;
    if (this.counts[point] !== target) return;
    this.fired.push({ point, occurrence: this.counts[point], context });
    this.trace.push(`[fault] simulated CRASH at ${point} (occurrence ${this.counts[point]}) — durable ledger survives, in-flight state may be lost`);
    throw new CrashError(point, context);
  }
}
