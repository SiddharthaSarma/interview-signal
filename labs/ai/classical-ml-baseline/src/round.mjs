// Rounding helpers shared by reports and CLI summaries. All reported numbers
// are rounded deterministically so the checked-in expected outputs are stable
// across runs and platforms (within IEEE-754 double arithmetic).

/**
 * Round a number to `digits` decimal places using Math.round (ties toward
 * +Infinity). Non-finite values (and null/undefined) are returned unchanged.
 */
export function roundTo(value, digits = 6) {
  if (value === null || value === undefined || !Number.isFinite(value)) return value;
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded; // normalize -0
}

/** Round USD amounts to cents. */
export function roundUsd(value) {
  return roundTo(value, 2);
}

/**
 * Recursively round every finite number in a JSON-like structure. Arrays and
 * plain objects are copied; nulls, strings, and booleans pass through.
 */
export function roundDeep(value, digits = 6) {
  if (typeof value === 'number') return roundTo(value, digits);
  if (Array.isArray(value)) return value.map((entry) => roundDeep(entry, digits));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = roundDeep(entry, digits);
    return out;
  }
  return value;
}
