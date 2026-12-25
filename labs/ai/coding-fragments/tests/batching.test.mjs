import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { batches, simpleTokenize, tokenBatches } from '../src/batching.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/batching-cases.json', import.meta.url), 'utf8'));

test('item-count batching fixture: order preserved, final batch may be smaller, empty yields none', () => {
  for (const c of fixture.batches) {
    assert.deepEqual([...batches(c.items, c.batchSize)], c.expected, c.name);
    const flattened = [...batches(c.items, c.batchSize)].flat();
    assert.deepEqual(flattened, c.items, `${c.name}: every item once, in order`);
    for (const batch of [...batches(c.items, c.batchSize)]) {
      assert.ok(batch.length >= 1 && batch.length <= c.batchSize, `${c.name}: batch size bounds`);
    }
  }
});

test('simpleTokenize fixture: words and single punctuation marks, lowercased', () => {
  for (const c of fixture.tokenize) {
    assert.deepEqual(simpleTokenize(c.text), c.expected, c.name);
  }
});

test('tokenBatches fixture: budgets hold, order holds, items are never split', () => {
  for (const c of fixture.tokenBatches) {
    const actual = tokenBatches(c.items, simpleTokenize, c.maxTokens);
    assert.deepEqual(actual, c.expected, c.name);
    assert.deepEqual(actual.flat(), c.items, `${c.name}: every item once, in order`);
    for (const batch of actual) {
      assert.ok(batch.length >= 1, `${c.name}: no empty batch`);
      const tokens = batch.reduce((sum, item) => sum + simpleTokenize(item).length, 0);
      assert.ok(tokens <= c.maxTokens, `${c.name}: batch uses ${tokens} > ${c.maxTokens} tokens`);
    }
  }
});

test('tokenBatches uses the injected tokenizer for counting and handles char-based budgets', () => {
  const charTokenizer = (text) => [...text];
  assert.deepEqual(
    tokenBatches(['aa', 'bbb', 'c'], charTokenizer, 3),
    [['aa'], ['bbb'], ['c']],
  );
  assert.deepEqual(tokenBatches(['aa', 'bb'], charTokenizer, 2), [['aa'], ['bb']]);
  assert.throws(
    () => tokenBatches(['aa'], charTokenizer, 1),
    /item 0 needs 2 tokens, which exceeds maxTokens=1/,
  );
});

test('invalid batchSize, maxTokens, items, and tokenizer values are rejected', () => {
  for (const c of fixture.errors) {
    if (c.fn === 'batches') {
      // Generator validation runs when iteration starts, like a Python generator.
      assert.throws(() => [...batches(c.items, c.batchSize)], new RegExp(c.expectedError), c.name);
    } else if (c.fn === 'tokenize') {
      assert.throws(() => simpleTokenize(c.text), new RegExp(c.expectedError), c.name);
    } else if (c.fn === 'tokenBatches') {
      assert.throws(() => tokenBatches(c.items, simpleTokenize, c.maxTokens), new RegExp(c.expectedError), c.name);
    } else {
      assert.fail(`unknown fixture fn: ${c.fn}`);
    }
  }
  assert.throws(() => tokenBatches(['a'], 'not-a-function', 1), /tokenize must be a function/);
  assert.throws(() => tokenBatches(['a'], () => 'not-an-array', 1), /must return an array of tokens/);
  assert.throws(() => [...batches('abc', 2)], /items must be an array/);
});
