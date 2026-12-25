// Numerically stable softmax and tiny scaled dot-product attention for
// content/ai-coding-interviews.md ("Numerically Stable Softmax and Tiny Attention").
//
// JS numbers are IEEE-754 float64, matching the chapter's float64 computation.
// Scope is deliberately 1-D and 2-D arrays; the chapter's NumPy version handles
// arbitrary axes. Contract mirrored in the chapter:
//   - non-empty real numeric input; integer input is accepted and computed as
//     float64; strings/booleans/null are rejected
//   - allowed logits are finite numbers or -Infinity (mask sentinel); NaN and
//     +Infinity are rejected
//   - every softmax slice must contain at least one finite score; an all--Infinity
//     slice raises instead of returning NaN probabilities
//   - attention takes finite Q (m x d), K (n x d), V (n x v) and an optional
//     additive mask of shape (m x n) with 0 at valid positions and -Infinity at
//     masked positions; every row needs at least one valid key
//   - masked attention weights are 0, valid rows sum to 1, and a fully masked
//     row raises rather than producing NaNs presented as probabilities

function isRealNumber(value) {
  return typeof value === 'number';
}

function assertMatrix(matrix, name) {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    throw new RangeError(`${name} must be a non-empty 2-D numeric array`);
  }
  const width = Array.isArray(matrix[0]) ? matrix[0].length : -1;
  if (width <= 0) {
    throw new RangeError(`${name} must be a non-empty 2-D numeric array`);
  }
  for (const row of matrix) {
    if (!Array.isArray(row) || row.length !== width) {
      throw new RangeError(`${name} must have rectangular non-empty rows`);
    }
    for (const value of row) {
      if (!isRealNumber(value)) {
        throw new TypeError(`${name} must contain only numbers`);
      }
      if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must contain only finite numbers`);
      }
    }
  }
  return { rows: matrix.length, cols: width };
}

// Softmax matrices may contain -Infinity mask entries; entry-level rules are
// enforced by softmaxSlice, so only rectangular shape is checked here.
function assertRectangular(matrix, name) {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    throw new RangeError(`${name} must be a non-empty 2-D array`);
  }
  const width = Array.isArray(matrix[0]) ? matrix[0].length : -1;
  if (width <= 0) {
    throw new RangeError(`${name} must be a non-empty 2-D array`);
  }
  for (const row of matrix) {
    if (!Array.isArray(row) || row.length !== width) {
      throw new RangeError(`${name} must have rectangular non-empty rows`);
    }
  }
}

function softmaxSlice(logits) {
  if (!Array.isArray(logits) || logits.length === 0) {
    throw new RangeError('softmax needs a non-empty array');
  }
  for (const value of logits) {
    if (!isRealNumber(value)) {
      throw new TypeError('softmax expects numeric scores');
    }
    if (Number.isNaN(value) || value === Infinity) {
      throw new RangeError('logits must be finite or -Infinity for masked entries');
    }
  }
  let max = -Infinity;
  for (const value of logits) {
    if (value > max) max = value;
  }
  if (max === -Infinity) {
    throw new RangeError('every softmax row needs at least one finite score');
  }
  const exps = logits.map((value) => Math.exp(value - max)); // -Infinity -> 0
  const sum = exps.reduce((acc, value) => acc + value, 0);
  return exps.map((value) => value / sum);
}

/**
 * Softmax over 1-D values or the last/first axis of a 2-D matrix.
 * @param {number[] | number[][]} values
 * @param {{ axis?: number }} [options] axis -1 (default) or 0 (2-D columns)
 * @returns {number[] | number[][]}
 */
export function softmax(values, { axis = -1 } = {}) {
  if (!Number.isInteger(axis) || (axis !== -1 && axis !== 0)) {
    throw new RangeError(`axis must be -1 or 0 for 1-D/2-D input (got ${String(axis)})`);
  }
  if (!Array.isArray(values)) {
    throw new TypeError('values must be an array');
  }
  if (values.length === 0) {
    throw new RangeError('softmax needs a non-empty array');
  }

  if (!Array.isArray(values[0])) return softmaxSlice(values);

  assertRectangular(values, 'values');
  const rows = values.length;
  const cols = values[0].length;

  if (axis === -1) {
    return values.map((row) => softmaxSlice(row));
  }
  // axis === 0: softmax each column across rows.
  const output = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let c = 0; c < cols; c += 1) {
    const column = values.map((row) => row[c]);
    const probs = softmaxSlice(column);
    for (let r = 0; r < rows; r += 1) output[r][c] = probs[r];
  }
  return output;
}

/**
 * Single-head scaled dot-product attention with optional additive mask.
 * @param {number[][]} Q m x d
 * @param {number[][]} K n x d
 * @param {number[][]} V n x v
 * @param {number[][] | null} [mask] m x n, entries 0 or -Infinity
 * @returns {{ output: number[][], weights: number[][] }}
 */
export function attention(Q, K, V, mask = null) {
  const qShape = assertMatrix(Q, 'Q');
  const kShape = assertMatrix(K, 'K');
  const vShape = assertMatrix(V, 'V');
  if (qShape.cols !== kShape.cols || kShape.rows !== vShape.rows) {
    throw new RangeError(
      `incompatible Q, K, V shapes: Q=${qShape.rows}x${qShape.cols}, K=${kShape.rows}x${kShape.cols}, V=${vShape.rows}x${vShape.cols}`,
    );
  }
  const m = qShape.rows;
  const d = qShape.cols;
  const n = kShape.rows;
  const vDim = vShape.cols;

  let additiveMask = null;
  if (mask !== null) {
    if (!Array.isArray(mask) || mask.length !== m) {
      throw new RangeError(`mask must have shape (${m}, ${n}) matching attention scores`);
    }
    additiveMask = [];
    for (let i = 0; i < m; i += 1) {
      const row = mask[i];
      if (!Array.isArray(row) || row.length !== n) {
        throw new RangeError(`mask must have shape (${m}, ${n}) matching attention scores`);
      }
      let hasValid = false;
      for (const value of row) {
        if (value !== 0 && value !== -Infinity) {
          throw new RangeError('mask entries must be 0 or -Infinity');
        }
        if (value === 0) hasValid = true;
      }
      if (!hasValid) {
        throw new RangeError(`every query row needs at least one valid key (row ${i} is fully masked)`);
      }
      additiveMask.push(row);
    }
  }

  const scale = Math.sqrt(d);
  const scores = [];
  for (let i = 0; i < m; i += 1) {
    const scoreRow = new Array(n).fill(0);
    for (let j = 0; j < n; j += 1) {
      let dot = 0;
      for (let k = 0; k < d; k += 1) dot += Q[i][k] * K[j][k];
      let score = dot / scale;
      // Reject overflow before applying the mask: an overflowed -Infinity score
      // must not be mistaken for a deliberately masked entry.
      if (!Number.isFinite(score)) {
        throw new RangeError(`attention scores must be finite; check Q/K magnitudes (row ${i}, key ${j})`);
      }
      if (additiveMask) score += additiveMask[i][j]; // finite + -Infinity -> -Infinity
      scoreRow[j] = score;
    }
    scores.push(scoreRow);
  }

  // softmax rejects NaN/+Infinity overflow and all--Infinity rows, so neither a
  // masked row nor an overflowing score can be returned as a probability row.
  const weights = softmax(scores, { axis: -1 });

  const output = Array.from({ length: m }, () => new Array(vDim).fill(0));
  for (let i = 0; i < m; i += 1) {
    for (let j = 0; j < vDim; j += 1) {
      let sum = 0;
      for (let k = 0; k < n; k += 1) sum += weights[i][k] * V[k][j];
      output[i][j] = sum;
    }
  }

  return { output, weights };
}
