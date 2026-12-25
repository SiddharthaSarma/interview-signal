import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selectNextToken } from '../src/decoding.mjs';
import { mulberry32 } from '../src/rng.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/decoding-cases.json', import.meta.url), 'utf8'));
const decodeNulls = (value) => (value === null ? -Infinity : Array.isArray(value) ? value.map(decodeNulls) : value);
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};

test('all pinned decoding cases match their token id, probability, kept distribution, and rng draw', () => {
  assert.equal(fixture.cases.length, 12);
  for (const entry of fixture.cases) {
    const { seed, ...rest } = entry.options;
    const options = { ...rest };
    if (seed !== undefined) options.rng = mulberry32(seed);
    const result = selectNextToken(decodeNulls(entry.logits), options);
    assert.equal(result.strategy, entry.options.strategy, entry.name);
    assert.equal(result.tokenId, entry.expected.tokenId, `${entry.name} tokenId`);
    close(result.probability, entry.expected.probability, 1e-9, `${entry.name} probability`);
    assert.deepEqual(result.kept.map((item) => item.id), entry.expected.kept.map((item) => item.id).sort((a, b) => a - b), `${entry.name} kept ids`);
    result.kept.forEach((item, i) => close(item.probability, entry.expected.kept.find((k) => k.id === item.id).probability, 1e-9, `${entry.name} kept[${item.id}]`));
    close(result.kept.reduce((sum, item) => sum + item.probability, 0), 1, 1e-12, `${entry.name} kept sum`);
    if (entry.expected.rngDraw === null) {
      assert.equal(result.rngDraw, null, `${entry.name} greedy has no rng draw`);
    } else {
      close(result.rngDraw, entry.expected.rngDraw, 1e-12, `${entry.name} rng draw`);
      assert.ok(result.rngDraw >= 0 && result.rngDraw < 1);
    }
    // kept is sorted by ascending token id.
    const keptIds = result.kept.map((item) => item.id);
    assert.deepEqual(keptIds, [...keptIds].sort((a, b) => a - b), `${entry.name} kept order`);
  }
});

test('greedy: argmax with lowest-id tie-break, masked logits ignored, sampling options ignored', () => {
  // Tie between ids 1 and 2 at 0.9: lowest id wins.
  assert.equal(selectNextToken([0.1, 0.9, 0.9]).tokenId, 1);
  assert.equal(selectNextToken([0.9, 0.9, 0.9]).tokenId, 0);
  // Masked (-Infinity) entries can never win, even if all finite values are negative.
  assert.equal(selectNextToken([-5, -Infinity, -2]).tokenId, 2);
  assert.equal(selectNextToken([0.8, -Infinity, 0.8]).tokenId, 0);
  // Greedy ignores temperature/topK/topP/rng (no rng needed).
  const greedy = selectNextToken([0, 1, 2], { strategy: 'greedy', temperature: 0.01, topK: 1, topP: 0.01 });
  assert.equal(greedy.tokenId, 2);
  assert.equal(greedy.probability, 1);
  assert.deepEqual(greedy.kept, [{ id: 2, probability: 1 }]);
  assert.equal(greedy.rngDraw, null);
});

test('temperature scales logits before softmax: T=0.5 sharpens, T=2 flattens, T=1 matches softmax', () => {
  // logits [0,2,0]: softmax -> [1, e^2, 1]/(2+e^2); P(id1) = e^2/(2+e^2) = 0.7870...
  const base = selectNextToken([0, 2, 0], { strategy: 'sample', topK: 99, topP: 1, rng: () => 0.5 });
  const keptBase = Object.fromEntries(base.kept.map((item) => [item.id, item.probability]));
  close(keptBase[1], Math.exp(2) / (2 + Math.exp(2)), 1e-12);
  close(keptBase[0], 1 / (2 + Math.exp(2)), 1e-12);
  // T=0.5: logits [0,4,0] -> P(id1) = e^4/(2+e^4) = 0.964663...
  const sharp = selectNextToken([0, 2, 0], { strategy: 'sample', temperature: 0.5, topK: 99, rng: () => 0.5 });
  const keptSharp = Object.fromEntries(sharp.kept.map((item) => [item.id, item.probability]));
  close(keptSharp[1], Math.exp(4) / (2 + Math.exp(4)), 1e-12);
  close(keptSharp[1], 0.9646631559719039, 1e-9);
  // T=2: logits [0,1,0] -> P(id1) = e/(2+e) = 0.576116...
  const flat = selectNextToken([0, 2, 0], { strategy: 'sample', temperature: 2, topK: 99, rng: () => 0.5 });
  const keptFlat = Object.fromEntries(flat.kept.map((item) => [item.id, item.probability]));
  close(keptFlat[1], Math.exp(1) / (2 + Math.exp(1)), 1e-12);
  close(keptFlat[1], 0.5761168847658291, 1e-9);
  assert.ok(keptSharp[1] > keptBase[1] && keptFlat[1] < keptBase[1], 'sharper < base < flatter');
});

test('topK keeps at most K most probable tokens with lowest-id tie-break and clamps K to vocab size', () => {
  // logits [1,2,3,4] -> probabilities increasing; topK=2 keeps ids 3 (p~0.6439) and 2 (p~0.2369).
  const r = selectNextToken([1, 2, 3, 4], { strategy: 'sample', topK: 2, rng: () => 0 });
  assert.deepEqual(r.kept.map((item) => item.id), [2, 3]);
  close(r.kept[1].probability, Math.exp(4) / (Math.exp(3) + Math.exp(4)), 1e-12);
  close(r.kept[0].probability, Math.exp(3) / (Math.exp(3) + Math.exp(4)), 1e-12);
  assert.equal(r.tokenId, 2, 'rng=0 picks the first token in ascending-id order');
  // Tie at the topK boundary: [0,0,0] topK=2 -> ids 0 and 1 win (smaller ids), id 2 dropped.
  const tie = selectNextToken([0, 0, 0], { strategy: 'sample', topK: 2, rng: () => 0.6 });
  assert.deepEqual(tie.kept.map((item) => item.id), [0, 1]);
  assert.equal(tie.kept[0].probability, 0.5);
  assert.equal(tie.tokenId, 1);
  // topK larger than the vocab is clamped to the finite-token count (no error).
  const clamped = selectNextToken([0, 0, 0], { strategy: 'sample', topK: 99, rng: () => 0.5 });
  assert.deepEqual(clamped.kept.map((item) => item.id), [0, 1, 2]);
  // Masked tokens are dropped before topK: [1, -Inf, 0] keeps only ids 0 and 2 (and topK=1 keeps id 0).
  const masked = selectNextToken([1, -Infinity, 0], { strategy: 'sample', topK: 1, rng: () => 0.9 });
  assert.deepEqual(masked.kept.map((item) => item.id), [0]);
  assert.equal(masked.tokenId, 0);
  assert.equal(masked.probability, 1);
});

test('topP (nucleus): keeps the smallest set crossing the threshold, always at least one token', () => {
  // logits [2,1,0] -> probs [0.6652, 0.2447, 0.0900]. topP=0.6 -> only id 0; topP=0.8 -> ids 0,1;
  // topP=1 -> all three.
  const only = selectNextToken([2, 1, 0], { strategy: 'sample', topP: 0.6, rng: () => 0.99 });
  assert.deepEqual(only.kept.map((item) => item.id), [0]);
  assert.equal(only.tokenId, 0);
  assert.equal(only.probability, 1);
  const two = selectNextToken([2, 1, 0], { strategy: 'sample', topP: 0.8, rng: () => 0.5 });
  assert.deepEqual(two.kept.map((item) => item.id), [0, 1]);
  close(two.kept[0].probability, Math.exp(2) / (Math.exp(2) + Math.exp(1)), 1e-12);
  close(two.kept[1].probability, Math.exp(1) / (Math.exp(2) + Math.exp(1)), 1e-12);
  assert.equal(two.tokenId, 0, 'u=0.5 < cumulative P(id0)=0.7308');
  const all = selectNextToken([2, 1, 0], { strategy: 'sample', topP: 1, rng: () => 0.99 });
  assert.deepEqual(all.kept.map((item) => item.id), [0, 1, 2]);
  close(all.kept.reduce((sum, item) => sum + item.probability, 0), 1, 1e-12);
  // topP=0.5 with two equal tokens: the first token alone already reaches 0.5 -> only id 0, prob 1.
  const half = selectNextToken([0, 0], { strategy: 'sample', topP: 0.5, rng: () => 0.720226783771 });
  assert.deepEqual(half.kept.map((item) => item.id), [0]);
  assert.equal(half.probability, 1);
  assert.equal(half.tokenId, 0);
  // A tiny topP still keeps at least the single most likely token.
  const tiny = selectNextToken([0, 0, 0], { strategy: 'sample', topP: 1e-9, rng: () => 0.9 });
  assert.deepEqual(tiny.kept.map((item) => item.id), [0], 'tie among equal probs -> smallest id');
  assert.equal(tiny.tokenId, 0);
  // topP after topK: [2,1,0], topK=2 -> kept {0,1} mass .91; topP=.8 then keeps both (same as no topP here).
  const combo = selectNextToken([2, 1, 0], { strategy: 'sample', topK: 2, topP: 0.8, rng: () => 0.5 });
  assert.deepEqual(combo.kept.map((item) => item.id), [0, 1]);
});

test('seeded sampling is deterministic and walks kept tokens in ascending id order', () => {
  const logits = [0, 0, 0];
  // Uniform probs over kept ids 0,1,2 -> intervals: id0 [0,1/3), id1 [1/3,2/3), id2 [2/3,1).
  const at = (u) => selectNextToken(logits, { strategy: 'sample', rng: () => u }).tokenId;
  assert.equal(at(0), 0);
  assert.equal(at(0.3332), 0);
  assert.equal(at(0.3334), 1);
  assert.equal(at(0.6665), 1);
  assert.equal(at(0.6668), 2);
  assert.equal(at(0.999999), 2);
  // Exact boundary u = 1/3 belongs to the next interval (u < cumulative).
  close(1 / 3, 0.3333333333333333, 1e-16);
  assert.equal(at(1 / 3), 1);
  // Fresh seeded streams: same seed -> same result; deterministic values pinned in the fixture.
  const a = selectNextToken([1, 2, 3, 4], { strategy: 'sample', topK: 2, rng: mulberry32(11) });
  const b = selectNextToken([1, 2, 3, 4], { strategy: 'sample', topK: 2, rng: mulberry32(11) });
  assert.deepEqual(a, b);
  assert.equal(a.tokenId, 3);
  close(a.rngDraw, 0.511587048648, 1e-12);
  const c = selectNextToken([1, 2, 3, 4], { strategy: 'sample', topK: 2, rng: mulberry32(11) });
  assert.equal(c.tokenId, a.tokenId);
  // rng is called exactly once per selection; deterministic counter check.
  let calls = 0;
  const counting = () => {
    calls += 1;
    return 0.42;
  };
  selectNextToken([0, 0], { strategy: 'sample', rng: counting });
  assert.equal(calls, 1);
});

test('decoding validates logits, options, and rng behavior with explicit errors', () => {
  assert.throws(() => selectNextToken([]), /non-empty/);
  assert.throws(() => selectNextToken(null), /must be an array/);
  assert.throws(() => selectNextToken([-Infinity, -Infinity]), /at least one logit must be finite/);
  assert.equal(selectNextToken([0, -Infinity, -2], { strategy: 'greedy' }).tokenId, 0, 'masked entries do not count as finite');
  assert.throws(() => selectNextToken([0, NaN]), /finite or -Infinity/);
  assert.throws(() => selectNextToken([0, Infinity]), /finite or -Infinity/);
  assert.throws(() => selectNextToken([0, '1']), /must be a number/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'beam' }), /strategy must be/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample' }), /needs an injected rng/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', rng: () => 1 }), /in \[0, 1\)/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', rng: () => -0.1 }), /in \[0, 1\)/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', rng: () => NaN }), /in \[0, 1\)/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', temperature: 0, rng: () => 0.5 }), /temperature/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', temperature: -1, rng: () => 0.5 }), /temperature/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', temperature: Infinity, rng: () => 0.5 }), /temperature/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', topK: 0, rng: () => 0.5 }), /topK/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', topK: 1.5, rng: () => 0.5 }), /topK/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', topP: 0, rng: () => 0.5 }), /topP/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', topP: 1.5, rng: () => 0.5 }), /topP/);
  assert.throws(() => selectNextToken([0, 1], { strategy: 'sample', topP: -0.1, rng: () => 0.5 }), /topP/);
  // A tiny temperature can overflow scaled logits; it raises instead of silently producing NaN/Infinity.
  assert.throws(() => selectNextToken([1e308, 0], { strategy: 'sample', temperature: 1e-300, rng: () => 0.5 }), /overflowed|temperature/);
});
