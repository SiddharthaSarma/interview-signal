import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cosineSimilarity, topKRetrieval } from '../src/retrieval.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/retrieval-cases.json', import.meta.url), 'utf8'));

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ~${expected}, got ${actual}`,
  );
};

test('cosine similarity fixture values match (direction, not magnitude)', () => {
  for (const c of fixture.cosine) {
    close(cosineSimilarity(c.a, c.b), c.expected, 1e-9);
  }
  close(cosineSimilarity([2, 0], [3, 0]), 1, 1e-12);
  close(cosineSimilarity([1, 0], [0, 1]), 0, 1e-12);
  close(cosineSimilarity([-1, 0], [1, 0]), -1, 1e-12);
});

test('top-k fixture rankings match index order and scores', () => {
  for (const c of fixture.topK) {
    const actual = topKRetrieval(c.query, c.docs, c.k);
    assert.equal(actual.length, c.expected.length, `${c.name}: result length`);
    c.expected.forEach((expected, position) => {
      assert.equal(actual[position].index, expected.index, `${c.name}: index at position ${position}`);
      close(actual[position].score, expected.score, 1e-9);
    });
  }
});

test('scores are descending, ties break by ascending index, and k is exact', () => {
  const tie = topKRetrieval([1, 0], [[1, 0], [0, 1], [1, 0]], 3);
  assert.deepEqual(tie.map((entry) => entry.index), [0, 2, 1]);
  close(tie[0].score, 1);
  close(tie[1].score, 1);
  close(tie[2].score, 0);

  // Tie at the cut-off: index 0 (score 1) and index 2 (score 1) beat index 1 (score 0).
  const cutOff = topKRetrieval([1, 0], [[2, 0], [0, 1], [3, 0]], 2);
  assert.deepEqual(cutOff.map((entry) => entry.index), [0, 2]);

  // k=1 returns only the best (tie -> lower index).
  assert.deepEqual(topKRetrieval([1, 0], [[1, 0], [1, 0]], 1).map((entry) => entry.index), [0]);

  for (const c of fixture.topK) {
    const scores = topKRetrieval(c.query, c.docs, c.k).map((entry) => entry.score);
    for (let i = 1; i < scores.length; i += 1) {
      assert.ok(scores[i - 1] >= scores[i] - 1e-12, `${c.name}: scores must not increase`);
    }
  }
});

test('top-k does not mutate its inputs and returns index/score pairs', () => {
  const query = [1, 2];
  const docs = [[1, 2], [2, 4], [-1, -2]];
  const queryCopy = [...query];
  const docsCopy = docs.map((row) => [...row]);
  const result = topKRetrieval(query, docs, 2);
  assert.deepEqual(query, queryCopy);
  assert.deepEqual(docs, docsCopy);
  for (const entry of result) {
    assert.deepEqual(Object.keys(entry).sort(), ['index', 'score']);
    assert.ok(Number.isInteger(entry.index));
    assert.ok(Number.isFinite(entry.score));
  }
});

test('cosineSimilarity rejects zero, mismatched, empty, and non-finite vectors', () => {
  for (const c of fixture.errors.filter((entry) => entry.fn === 'cosine')) {
    assert.throws(() => cosineSimilarity(c.a, c.b), new RegExp(c.expectedError), c.name);
  }
  assert.throws(() => cosineSimilarity([1, Number.NaN], [1, 1]), /finite numbers/);
  assert.throws(() => cosineSimilarity([1, Infinity], [1, 1]), /finite numbers/);
  assert.throws(() => cosineSimilarity([1, 1], [1, -Infinity]), /finite numbers/);
  assert.throws(() => cosineSimilarity('1', [1]), /non-empty numeric array/);
});

test('topKRetrieval rejects invalid k, dimensions, empty inputs, zero vectors, and non-finite values', () => {
  for (const c of fixture.errors.filter((entry) => entry.fn === 'topK')) {
    assert.throws(() => topKRetrieval(c.query, c.docs, c.k), new RegExp(c.expectedError), c.name);
  }
  assert.throws(() => topKRetrieval([1, Number.NaN], [[1, 0]], 1), /finite numbers/);
  assert.throws(() => topKRetrieval([1, Infinity], [[1, 0]], 1), /finite numbers/);
  assert.throws(() => topKRetrieval([1, 0], [[1, Number.NaN]], 1), /finite numbers/);
  assert.throws(() => topKRetrieval([1, 0], [[1, Infinity]], 1), /finite numbers/);
  assert.throws(() => topKRetrieval([1, 0], 'not-docs', 1), /non-empty array of vectors/);
});
