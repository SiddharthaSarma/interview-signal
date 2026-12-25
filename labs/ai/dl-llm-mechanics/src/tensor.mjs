// Shape, logical dtype, and mask assertions for the mechanics lab.
//
// JS numbers are IEEE-754 float64; there is no float32 storage path for plain
// arrays. This lab therefore uses LOGICAL dtypes:
//   - plain arrays of numbers: dtype 'float64' (even if values happen to be
//     integers; e.g. logits 0 and 1 are float64 activations);
//   - plain arrays of booleans: dtype 'bool' (only valid where a boolean mask
//     is explicitly expected; attention masks are additive float64, not bool);
//   - typed arrays: Float64Array -> 'float64', Float32Array -> 'float32',
//     Int32Array -> 'int32', Uint8Array -> 'uint8';
//   - mixed dtypes inside one nested tensor are rejected.
// Token ids and indices are validated separately by `assertTokenIds` (safe
// integers in [0, vocabSize)); they are integer-valued numbers stored as JS
// numbers or an integer typed array.
//
// Shapes are computed from nested plain arrays or typed arrays: `shapeOf` walks
// the structure and requires rectangularity (every row at a level has the same
// shape). All public functions in this lab validate shapes explicitly so a
// transposed or ragged tensor fails loudly instead of silently broadcasting.

function typedDtype(value) {
  if (value instanceof Float64Array) return 'float64';
  if (value instanceof Float32Array) return 'float32';
  if (value instanceof Int32Array) return 'int32';
  if (value instanceof Uint8Array) return 'uint8';
  throw new TypeError(`unsupported typed array ${value.constructor?.name}`);
}

/** Shape of a nested array / typed array; ragged inputs throw. */
export function shapeOf(value) {
  if (ArrayBuffer.isView(value)) {
    if (value instanceof DataView) throw new TypeError('DataView is not a tensor');
    return [value.length];
  }
  if (typeof value === 'number' || typeof value === 'boolean') return []; // scalar leaf
  if (!Array.isArray(value)) throw new TypeError(`expected an array or typed array, got ${typeof value}`);
  if (value.length === 0) return [0];
  const first = shapeOf(value[0]);
  for (let i = 1; i < value.length; i += 1) {
    const next = shapeOf(value[i]);
    if (next.length !== first.length || next.some((dim, d) => dim !== first[d])) {
      throw new RangeError(`ragged tensor: element ${i} has shape [${next.join(',')}], expected [${first.join(',')}]`);
    }
  }
  return [value.length, ...first];
}

/** Logical dtype of a nested tensor; see module header. */
export function dtypeOf(value) {
  let seen = null;
  const mark = (kind) => {
    if (seen === null) seen = kind;
    else if (seen !== kind) throw new TypeError(`mixed dtypes in tensor: ${seen} and ${kind}`);
  };
  const walk = (node) => {
    if (ArrayBuffer.isView(node)) {
      if (node instanceof DataView) throw new TypeError('DataView is not a tensor');
      mark(typedDtype(node));
      return;
    }
    if (!Array.isArray(node)) throw new TypeError(`expected an array or typed array element, got ${typeof node}`);
    for (const entry of node) {
      if (Array.isArray(entry) || ArrayBuffer.isView(entry)) walk(entry);
      else if (typeof entry === 'number') mark('float64');
      else if (typeof entry === 'boolean') mark('bool');
      else throw new TypeError(`unsupported tensor element of type ${typeof entry}`);
    }
  };
  walk(value);
  return seen ?? 'empty';
}

/** Assert an exact shape; throws RangeError with actual vs expected. */
export function assertShape(value, expected, name = 'value') {
  if (!Array.isArray(expected) || expected.length === 0 || expected.some((dim) => !Number.isInteger(dim) || dim < 0)) {
    throw new TypeError('expected shape must be a non-empty array of non-negative integers');
  }
  const actual = shapeOf(value);
  if (actual.length !== expected.length || actual.some((dim, i) => dim !== expected[i])) {
    throw new RangeError(`${name} must have shape [${expected.join(', ')}], got [${actual.join(', ')}]`);
  }
  return actual;
}

/** Assert the logical dtype of a tensor. */
export function assertDType(value, expected, name = 'value') {
  const actual = dtypeOf(value);
  if (actual !== expected) throw new TypeError(`${name} must have logical dtype ${expected}, got ${actual}`);
  return actual;
}

/** Assert a tensor contains only finite numbers (rejects booleans, NaN, ±Infinity). */
export function assertFiniteNumbers(value, name = 'value') {
  if (!Array.isArray(value) && !ArrayBuffer.isView(value)) throw new TypeError(`${name} must be an array or typed array`);
  const walk = (node) => {
    if (ArrayBuffer.isView(node)) {
      if (node instanceof DataView) throw new TypeError(`${name}: DataView is not a tensor`);
      for (const entry of node) {
        if (typeof entry !== 'number' || !Number.isFinite(entry)) throw new RangeError(`${name} must contain only finite numbers`);
      }
      return;
    }
    if (!Array.isArray(node)) throw new TypeError(`${name} must contain only arrays or numbers`);
    for (const entry of node) {
      if (Array.isArray(entry) || ArrayBuffer.isView(entry)) walk(entry);
      else if (typeof entry !== 'number' || !Number.isFinite(entry)) throw new RangeError(`${name} must contain only finite numbers`);
    }
  };
  walk(value);
  return value;
}

/** Assert a 1-D (or nested) collection of token ids: safe integers in [0, vocabSize). */
export function assertTokenIds(ids, vocabSize, name = 'ids') {
  if (!Number.isInteger(vocabSize) || vocabSize < 1) throw new RangeError('vocabSize must be a positive integer');
  if (!Array.isArray(ids) && !ArrayBuffer.isView(ids)) throw new TypeError(`${name} must be an array or typed array`);
  if (ArrayBuffer.isView(ids) && !(ids instanceof Int32Array) && !(ids instanceof Float64Array)) {
    throw new TypeError(`${name} must be a plain array or Int32Array/Float64Array`);
  }
  let count = 0;
  const walk = (node) => {
    if (Array.isArray(node)) {
      for (const entry of node) walk(entry);
      return;
    }
    if (ArrayBuffer.isView(node)) {
      for (const entry of node) walk(entry);
      return;
    }
    if (typeof node !== 'number' || !Number.isSafeInteger(node)) {
      throw new TypeError(`${name} must contain only integer token ids (got ${JSON.stringify(node)})`);
    }
    if (node < 0 || node >= vocabSize) throw new RangeError(`${name}[${count}]=${node} is outside [0, ${vocabSize})`);
    count += 1;
  };
  walk(ids);
  return ids;
}

/** Assert an additive attention mask: shape [rows, cols], entries exactly 0 or -Infinity. */
export function assertAdditiveMask(mask, expectedShape, name = 'mask') {
  assertShape(mask, expectedShape, name);
  const [rows, cols] = expectedShape;
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const value = mask[i][j];
      if (typeof value !== 'number') {
        throw new TypeError(`${name} entries must be numbers: 0 (allowed) or -Infinity (masked); got ${JSON.stringify(value)}`);
      }
      if (value !== 0 && value !== -Infinity) {
        throw new RangeError(
          `${name}[${i}][${j}]=${value} is invalid: additive masks accept only 0 or -Infinity (boolean masks are not accepted)`,
        );
      }
    }
  }
  return mask;
}

/**
 * Additive causal mask [T, S] for queries at absolute positions
 * queryOffset..queryOffset+T-1: entry (i, j) is 0 iff j <= queryOffset + i
 * (and j < S), else -Infinity. Requires queryOffset >= 0 and S >= queryOffset+T.
 */
export function causalMask(T, S, queryOffset = 0) {
  if (!Number.isInteger(T) || T < 1) throw new RangeError('T must be a positive integer');
  if (!Number.isInteger(S) || S < 1) throw new RangeError('S must be a positive integer');
  if (!Number.isInteger(queryOffset) || queryOffset < 0) throw new RangeError('queryOffset must be a non-negative integer');
  if (S < queryOffset + T) throw new RangeError(`need S >= queryOffset + T (${S} < ${queryOffset} + ${T})`);
  return Array.from({ length: T }, (_, i) =>
    Array.from({ length: S }, (_, j) => (j <= queryOffset + i ? 0 : -Infinity)),
  );
}

/** Deep-copy a nested array (used to prove callers are not mutated). */
export function deepCopy(value) {
  return Array.isArray(value) ? value.map((entry) => deepCopy(entry)) : value;
}

/** Count scalar entries in a nested tensor. */
export function elementCount(value) {
  const shape = shapeOf(value);
  return shape.reduce((product, dim) => product * dim, 1);
}
