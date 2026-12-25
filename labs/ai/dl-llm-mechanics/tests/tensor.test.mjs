import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shapeOf,
  dtypeOf,
  assertShape,
  assertDType,
  assertFiniteNumbers,
  assertTokenIds,
  assertAdditiveMask,
  causalMask,
  deepCopy,
  elementCount,
} from '../src/tensor.mjs';

test('shapeOf walks nested arrays, typed arrays, and scalar leaves; ragged tensors throw', () => {
  assert.deepEqual(shapeOf([]), [0]);
  assert.deepEqual(shapeOf([1, 2, 3]), [3]);
  assert.deepEqual(shapeOf([[1, 2], [3, 4]]), [2, 2]);
  assert.deepEqual(shapeOf([[[1], [2]], [[3], [4]]]), [2, 2, 1]);
  assert.deepEqual(shapeOf(new Float64Array([1, 2, 3])), [3]);
  assert.deepEqual(shapeOf([new Int32Array([1, 2]), new Int32Array([3, 4])]), [2, 2]);
  assert.deepEqual(shapeOf([[], []]), [2, 0]);
  assert.throws(() => shapeOf([1, [2, 3]]), /ragged tensor/);
  assert.throws(() => shapeOf([[1, 2], [3]]), /ragged tensor/);
  assert.throws(() => shapeOf('abc'), /expected an array or typed array/);
  assert.throws(() => shapeOf(null), /expected an array or typed array/);
});

test('dtypeOf reports logical dtypes: plain numeric arrays are float64, booleans bool, typed arrays exact', () => {
  assert.equal(dtypeOf([1, 2, 3]), 'float64');
  assert.equal(dtypeOf([[0.5, 0.25], [1.5, -2.0]]), 'float64');
  assert.equal(dtypeOf([1, 2.5]), 'float64', 'integer-valued numbers are still float64 storage');
  assert.equal(dtypeOf([true, false]), 'bool');
  assert.equal(dtypeOf([[true, false], [false, true]]), 'bool');
  assert.equal(dtypeOf(new Float64Array([1, 2])), 'float64');
  assert.equal(dtypeOf(new Float32Array([1, 2])), 'float32');
  assert.equal(dtypeOf(new Int32Array([1, 2])), 'int32');
  assert.equal(dtypeOf(new Uint8Array([1, 2])), 'uint8');
  assert.equal(dtypeOf([]), 'empty');
  assert.throws(() => dtypeOf([1, true]), /mixed dtypes/);
  assert.throws(() => dtypeOf([1, '2']), /unsupported tensor element/);
  assert.throws(() => dtypeOf([new Float32Array([1]), new Float64Array([1])]), /mixed dtypes/);
});

test('assertShape and assertDType enforce shape and logical dtype with clear errors', () => {
  assert.deepEqual(assertShape([[1, 2], [3, 4]], [2, 2], 'X'), [2, 2]);
  assert.throws(() => assertShape([[1, 2], [3, 4]], [2, 3], 'X'), /X must have shape \[2, 3\], got \[2, 2\]/);
  assert.throws(() => assertShape([1, 2, 3], [2, 2], 'X'), /got \[3\]/);
  assert.throws(() => assertShape([], [], 'X'), /expected shape must be/);
  assert.equal(assertDType([[1.5]], 'float64', 'logits'), 'float64');
  assert.equal(assertDType([true], 'bool', 'flags'), 'bool');
  assert.throws(() => assertDType([true, false], 'float64', 'logits'), /logits must have logical dtype float64, got bool/);
  assert.throws(() => assertDType([1, 2], 'bool', 'flags'), /got float64/);
});

test('assertFiniteNumbers rejects booleans, NaN, +Infinity, and non-numeric leaves', () => {
  assert.doesNotThrow(() => assertFiniteNumbers([[1, 2], [3, 4]], 't'));
  assert.doesNotThrow(() => assertFiniteNumbers(new Float64Array([0.5, -1.5]), 't'));
  assert.throws(() => assertFiniteNumbers([[1, NaN]], 't'), /finite numbers/);
  assert.throws(() => assertFiniteNumbers([[1, Infinity]], 't'), /finite numbers/);
  assert.throws(() => assertFiniteNumbers([[1, -Infinity]], 't'), /finite numbers/);
  assert.throws(() => assertFiniteNumbers([[1, true]], 't'), /finite numbers/);
  assert.throws(() => assertFiniteNumbers([[1, '2']], 't'), /finite numbers/);
  assert.throws(() => assertFiniteNumbers(null, 't'), /must be an array or typed array/);
});

test('assertTokenIds enforces integer ids in [0, vocabSize) and rejects fractional/out-of-range/negative values', () => {
  assert.doesNotThrow(() => assertTokenIds([0, 255, 269], 270));
  assert.doesNotThrow(() => assertTokenIds(new Int32Array([0, 1, 2]), 3));
  assert.doesNotThrow(() => assertTokenIds([], 10), 'empty id list is valid');
  assert.throws(() => assertTokenIds([-1], 10), /outside \[0, 10\)/);
  assert.throws(() => assertTokenIds([10], 10), /outside \[0, 10\)/);
  assert.throws(() => assertTokenIds([1.5], 10), /integer token ids/);
  assert.throws(() => assertTokenIds([NaN], 10), /integer token ids/);
  assert.throws(() => assertTokenIds(['3'], 10), /integer token ids/);
  assert.throws(() => assertTokenIds([1], 0), /vocabSize must be a positive integer/);
  assert.throws(() => assertTokenIds(new Uint8Array([1]), 10), /plain array or Int32Array\/Float64Array/);
  assert.throws(() => assertTokenIds('123', 10), /must be an array or typed array/);
});

test('assertAdditiveMask accepts only 0 and -Infinity entries in the expected shape; boolean masks are rejected', () => {
  assert.doesNotThrow(() => assertAdditiveMask([[0, 0, -Infinity], [0, 0, 0]], [2, 3]));
  assert.throws(() => assertAdditiveMask([[0, -1], [0, 0]], [2, 2]), /additive masks accept only 0 or -Infinity/);
  assert.throws(() => assertAdditiveMask([[0, Infinity], [0, 0]], [2, 2]), /accept only 0 or -Infinity/);
  assert.throws(() => assertAdditiveMask([[0, NaN], [0, 0]], [2, 2]), /accept only 0 or -Infinity/);
  assert.throws(() => assertAdditiveMask([[0, 1], [0, 0]], [2, 2]), /accept only 0 or -Infinity/);
  assert.throws(() => assertAdditiveMask([[true, false], [true, true]], [2, 2]), /entries must be numbers/);
  assert.throws(() => assertAdditiveMask([[0, 0], [0, 0]], [2, 3]), /mask must have shape/);
  assert.throws(() => assertAdditiveMask([[0, 0, 0]], [2, 3]), /mask must have shape/);
});

test('causalMask builds additive lower-triangular masks with queryOffset alignment', () => {
  assert.deepEqual(causalMask(3, 3), [
    [0, -Infinity, -Infinity],
    [0, 0, -Infinity],
    [0, 0, 0],
  ]);
  // Queries at absolute positions 1 and 2 over 3 keys: query 0 sees keys 0-1; query 1 sees keys 0-2.
  assert.deepEqual(causalMask(2, 3, 1), [
    [0, 0, -Infinity],
    [0, 0, 0],
  ]);
  // Decode step: one query at position 2 over 3 keys sees all keys.
  assert.deepEqual(causalMask(1, 3, 2), [[0, 0, 0]]);
  assert.throws(() => causalMask(2, 2, 1), /need S >= queryOffset \+ T/);
  assert.throws(() => causalMask(0, 2), /T must be a positive integer/);
  assert.throws(() => causalMask(2, 0), /S must be a positive integer/);
  assert.throws(() => causalMask(2, 2, -1), /queryOffset must be a non-negative integer/);
  assert.throws(() => causalMask(2, 2, 0.5), /non-negative integer/);
});

test('deepCopy and elementCount are structural and do not alias the input', () => {
  const original = [[1, [2, 3]], [4, [5, 6]]];
  const copy = deepCopy(original);
  assert.deepEqual(copy, original);
  copy[0][1][0] = 99;
  assert.equal(original[0][1][0], 2, 'deep copy does not alias nested arrays');
  assert.equal(elementCount([[1, 2, 3], [4, 5, 6]]), 6);
  assert.equal(elementCount([[[1], [2]], [[3], [4]]]), 4);
  assert.equal(elementCount(new Float64Array([1, 2, 3])), 3);
});
