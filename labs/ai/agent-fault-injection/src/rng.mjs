// Deterministic primitives for LP-05: seeded RNG, simulated clock, hashing.
// No OS entropy, wall-clock time, network, or filesystem dependence.
import { createHash } from 'node:crypto';

export const SYNTHETIC_NOTICE =
  'All members, rewards, approvals, and traffic in this lab are synthetic; no real payments or network calls exist.';

// Small, fast, seeded PRNG (mulberry32). Same seed -> same stream on every run.
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Simulated clock: time only moves when a scenario advances it.
export function createClock(start = 0) {
  if (!Number.isFinite(start)) throw new TypeError('clock start must be a finite number');
  let now = start;
  return {
    now: () => now,
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError('advance(ms) requires a non-negative finite number');
      now += ms;
      return now;
    },
    set(value) {
      if (!Number.isFinite(value)) throw new RangeError('set(t) requires a finite number');
      now = value;
      return now;
    },
  };
}

export function sha256Hex(text) {
  return createHash('sha256').update(String(text)).digest('hex');
}

export function pad(value, width = 4) {
  return String(value).padStart(width, '0');
}
