import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roundHalfEven, trainValSplit } from '../src/split.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/split-cases.json', import.meta.url), 'utf8'));

test('roundHalfEven matches Python round() for the split-size formula', () => {
  const cases = [
    [0.5, 0],
    [1.4, 1],
    [1.5, 2],
    [1.6, 2],
    [2.5, 2],
    [3.5, 4],
    [4.5, 4],
    [5.5, 6],
  ];
  for (const [input, expected] of cases) {
    assert.equal(roundHalfEven(input), expected, `roundHalfEven(${input})`);
  }
});

test('pinned fixture splits match the reference and partition 0..n-1 exactly once', () => {
  for (const c of fixture.cases) {
    const actual = trainValSplit(c.n, { valRatio: c.valRatio, seed: c.seed });
    assert.deepEqual(actual, c.expected, c.name);
    assert.equal(actual.trainIdx.length + actual.valIdx.length, c.n, c.name);
    assert.ok(actual.trainIdx.length >= 1, `${c.name}: at least one train example`);
    assert.ok(actual.valIdx.length >= 1, `${c.name}: at least one validation example`);
    const union = [...actual.trainIdx, ...actual.valIdx].sort((a, b) => a - b);
    assert.deepEqual(union, Array.from({ length: c.n }, (_, i) => i), `${c.name}: partition`);
    assert.equal(new Set(union).size, c.n, `${c.name}: no duplicates`);
    assert.deepEqual(
      trainValSplit(c.n, { valRatio: c.valRatio, seed: c.seed }),
      actual,
      `${c.name}: deterministic for the same seed`,
    );
  }
});

test('validation size uses round-half-to-even and is clamped to [1, n-1]', () => {
  assert.equal(trainValSplit(9, { valRatio: 0.5, seed: 7 }).valIdx.length, 4); // 4.5 -> 4
  assert.equal(trainValSplit(7, { valRatio: 0.5, seed: 7 }).valIdx.length, 4); // 3.5 -> 4
  assert.equal(trainValSplit(5, { valRatio: 0.3, seed: 1 }).valIdx.length, 2); // 1.5 -> 2
  assert.equal(trainValSplit(2, { valRatio: 0.2, seed: 0 }).valIdx.length, 1);
  assert.equal(trainValSplit(10, { valRatio: 0.999, seed: 0 }).valIdx.length, 9); // <= n-1
  assert.equal(trainValSplit(100, { valRatio: 0.001, seed: 0 }).valIdx.length, 1); // >= 1
  assert.equal(trainValSplit(100, { valRatio: 0.2, seed: 42 }).valIdx.length, 20);
  assert.equal(trainValSplit(100, { valRatio: 0.2, seed: 42 }).trainIdx.length, 80);
});

test('different seeds give different partitions for a reasonably large n', () => {
  const a = trainValSplit(20, { valRatio: 0.25, seed: 42 });
  const b = trainValSplit(20, { valRatio: 0.25, seed: 43 });
  assert.notDeepEqual(a.valIdx, b.valIdx);
  assert.notDeepEqual(a.trainIdx, b.trainIdx);
});

test('default options are valRatio=0.2 and seed=42', () => {
  assert.deepEqual(trainValSplit(10), trainValSplit(10, { valRatio: 0.2, seed: 42 }));
});

test('rejects invalid n, valRatio, and seed values', () => {
  for (const c of fixture.errors) {
    assert.throws(
      () => trainValSplit(c.n, { valRatio: c.valRatio, seed: c.seed }),
      new RegExp(c.expectedError),
      c.name,
    );
  }
});
