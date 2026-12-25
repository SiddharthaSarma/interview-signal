// Numerically stable softmax and log-sum-exp for the mechanics lab.
//
// Contract:
//   - input is a non-empty 1-D array of numbers; integers are accepted and
//     computed as float64; non-numbers are rejected;
//   - logits may be finite or -Infinity (mask sentinel); NaN and +Infinity are
//     rejected;
//   - every row must have at least one finite logit; an all--Infinity row
//     raises instead of returning NaN probabilities;
//   - stable implementation subtracts the row max before exp, so inputs like
//     [1000, 1001] or [-1000, -1001] return finite probabilities instead of
//     overflowing/underflowing to NaN;
//   - probabilities are non-negative, finite, sum to 1 (within float64
//     rounding), and masked (-Infinity) entries become exactly 0.
//
// `softmaxRows` applies the same contract row-wise to a non-empty 2-D matrix.
// `logSumExp` / `logSoftmax` are provided so the stable trick is visible and
// testable; logSoftmax returns -Infinity for masked entries.

/** Validate a 1-D logit vector; -Infinity allowed, NaN/+Infinity rejected. */
export function validateLogits(logits, name = 'logits') {
  if (!Array.isArray(logits)) throw new TypeError(`${name} must be an array of numbers`);
  if (logits.length === 0) throw new RangeError('softmax needs a non-empty array');
  for (let i = 0; i < logits.length; i += 1) {
    const value = logits[i];
    if (typeof value !== 'number') throw new TypeError(`${name}[${i}] must be a number`);
    if (Number.isNaN(value) || value === Infinity) {
      throw new RangeError(`${name} must be finite or -Infinity for masked entries (got ${value} at index ${i})`);
    }
  }
  return logits;
}

function assertFinitePresence(logits) {
  let finite = 0;
  for (const value of logits) if (value > -Infinity) finite += 1;
  if (finite === 0) throw new RangeError('every softmax row needs at least one finite logit');
}

/** Stable log-sum-exp of a 1-D logit vector. */
export function logSumExp(logits) {
  validateLogits(logits);
  assertFinitePresence(logits);
  let max = -Infinity;
  for (const value of logits) if (value > max) max = value;
  let sum = 0;
  for (const value of logits) sum += Math.exp(value - max);
  return max + Math.log(sum);
}

/** Stable softmax of a 1-D logit vector. */
export function softmax(logits) {
  validateLogits(logits);
  assertFinitePresence(logits);
  let max = -Infinity;
  for (const value of logits) if (value > max) max = value;
  const exps = logits.map((value) => Math.exp(value - max)); // -Infinity -> 0
  let sum = 0;
  for (const value of exps) sum += value;
  return exps.map((value) => value / sum);
}

/** Stable log-softmax: logits - logSumExp; masked entries stay -Infinity. */
export function logSoftmax(logits) {
  const lse = logSumExp(logits);
  return logits.map((value) => (value === -Infinity ? -Infinity : value - lse));
}

/** Row-wise softmax over a non-empty rectangular 2-D matrix. */
export function softmaxRows(matrix) {
  if (!Array.isArray(matrix) || matrix.length === 0) throw new RangeError('softmaxRows needs a non-empty 2-D array');
  const width = Array.isArray(matrix[0]) ? matrix[0].length : -1;
  if (width <= 0) throw new RangeError('softmaxRows needs non-empty rows');
  for (const row of matrix) {
    if (!Array.isArray(row) || row.length !== width) throw new RangeError('softmaxRows needs rectangular rows');
  }
  return matrix.map((row) => softmax(row));
}
