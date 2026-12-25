// Simulated monotonic clock for deterministic tests. No real timers, no wall-clock reads.
export class SimClock {
  constructor(startMs = 1_735_689_600_000) {
    // Default anchor: 2025-01-01T00:00:00Z. Synthetic event timestamps only.
    this.nowMs = startMs;
  }

  now() {
    return this.nowMs;
  }

  advance(ms) {
    if (!Number.isFinite(ms) || ms < 0) throw new RangeError('advance(ms) requires ms >= 0');
    this.nowMs += ms;
    return this.nowMs;
  }
}
