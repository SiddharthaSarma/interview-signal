// LP-06 — deterministic, dependency-free PRNG helpers.
// Everything produced with these helpers is SIMULATED/SYNTHETIC, not measured.

export function hashSeed(input) {
  const s = String(input);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// mulberry32: small, fast, deterministic 32-bit PRNG with a good-enough distribution for lab traces.
export function mulberry32(seed) {
  let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    // Simulated inter-arrival time in ms for a Poisson process at ratePerSec.
    expIntervalMs(ratePerSec) {
      if (!(ratePerSec > 0)) return Infinity;
      const u = Math.max(1e-12, 1 - next());
      return (-Math.log(u) * 1000) / ratePerSec;
    },
  };
}

// Pareto-ish heavy-tailed branch length in tokens, clamped to [min, max].
// scale = smallest-ish branch; alpha controls tail heaviness (alpha=2 => finite mean, P(X > 500) ~ 5%).
export function paretoBranchTokens(rng, { scale = 80, alpha = 2, min = 8, max = 1000 } = {}) {
  const u = Math.max(1e-9, rng.next());
  const raw = scale * Math.pow(u, -1 / alpha);
  return Math.min(max, Math.max(min, Math.round(raw)));
}

// Pick an index from weights (un-normalized shares or counts). Deterministic given rng.
export function pickWeighted(rng, weights) {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}
