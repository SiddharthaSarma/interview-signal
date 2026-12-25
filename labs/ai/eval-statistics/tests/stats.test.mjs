// Known-answer unit tests for the LP-03 statistics primitives (Node built-ins only).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Z_95,
  sum,
  mean,
  round,
  nearestRankPercentile,
  quantile,
  wilsonInterval,
  naiveIndependentDiffCI,
  pairedBootstrap,
  clusterBootstrap,
  cohenKappa,
  confusionMatrix,
  agreementSummary,
} from '../lib/stats.mjs';
import { mulberry32, randomInt, weightedChoice, shuffled, samplePasses } from '../lib/rng.mjs';

const approx = (actual, expected, eps = 1e-4, label = '') => {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${label} expected ${expected} +/- ${eps}, got ${actual}`,
  );
};

test('seeded PRNG is deterministic and bounded', () => {
  const a = mulberry32(12345);
  const b = mulberry32(12345);
  const c = mulberry32(12346);
  const aVals = Array.from({ length: 10 }, () => a());
  const bVals = Array.from({ length: 10 }, () => b());
  const cVals = Array.from({ length: 10 }, () => c());
  assert.deepEqual(aVals, bVals);
  assert.notDeepEqual(aVals, cVals);
  for (const value of aVals) assert.ok(value >= 0 && value < 1);
  assert.equal(randomInt(mulberry32(7), 5), randomInt(mulberry32(7), 5));
  assert.ok(randomInt(mulberry32(7), 5) >= 0 && randomInt(mulberry32(7), 5) < 5);
});

test('weightedChoice respects zero weights and is deterministic', () => {
  const entries = [
    ['a', 1],
    ['b', 0],
    ['c', 3],
  ];
  const rng = mulberry32(99);
  const draws = Array.from({ length: 400 }, () => weightedChoice(rng, entries));
  assert.ok(draws.every((value) => value === 'a' || value === 'c'));
  assert.ok(draws.includes('a') && draws.includes('c'));
  assert.throws(() => weightedChoice(mulberry32(1), [['a', 0]]), /positive total weight/);
});

test('shuffled permutes a copy and samplePasses fixes count and sum', () => {
  const rng = mulberry32(42);
  const source = [0, 0, 1, 1, 1];
  const out = shuffled(rng, source);
  assert.notEqual(out, source);
  assert.deepEqual([...out].sort(), [...source].sort());
  const samples = samplePasses(mulberry32(42), 2, 5);
  assert.equal(samples.length, 5);
  assert.equal(sum(samples), 2);
  assert.ok(samples.every((value) => value === 0 || value === 1));
  assert.deepEqual(samplePasses(mulberry32(42), 2, 5), samples);
  assert.deepEqual(samplePasses(mulberry32(1), 5, 5), [1, 1, 1, 1, 1]);
  assert.deepEqual(samplePasses(mulberry32(1), 0, 5), [0, 0, 0, 0, 0]);
  assert.throws(() => samplePasses(mulberry32(1), 6, 5), RangeError);
  assert.throws(() => samplePasses(mulberry32(1), -1, 5), RangeError);
  assert.throws(() => samplePasses(mulberry32(1), 1.5, 5), RangeError);
});

test('sum, mean, and round behave predictably', () => {
  assert.equal(sum([1, 2, 3, 4]), 10);
  assert.equal(mean([1, 2, 3, 4]), 2.5);
  assert.equal(round(0.0047619047619, 4), 0.0048);
  assert.equal(round(0.819047619, 4), 0.819);
  assert.equal(round(-0.105263157, 4), -0.1053);
  assert.throws(() => mean([]), RangeError);
});

test('quantile uses linear interpolation at position (n - 1) * q', () => {
  const values = [4, 1, 3, 2];
  assert.equal(quantile(values, 0), 1);
  assert.equal(quantile(values, 1), 4);
  assert.equal(quantile(values, 0.5), 2.5);
  approx(quantile(values, 0.025), 1 + 0.075, 1e-12);
  approx(quantile(values, 0.975), 3 + 0.925, 1e-12);
  assert.equal(quantile([7], 0.5), 7);
  assert.throws(() => quantile([], 0.5), RangeError);
  assert.throws(() => quantile([1, 2], 1.5), RangeError);
});

test('nearestRankPercentile uses rank = ceil(p/100 * n)', () => {
  assert.equal(nearestRankPercentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5);
  assert.equal(nearestRankPercentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  assert.equal(nearestRankPercentile([10, 20, 30], 50), 20);
  // For n=48, p95 is the 46th observed value (rank ceil(45.6) = 46).
  const sixty = Array.from({ length: 48 }, (_, i) => i + 1);
  assert.equal(nearestRankPercentile(sixty, 95), 46);
  assert.throws(() => nearestRankPercentile([], 95), RangeError);
  assert.throws(() => nearestRankPercentile([1], 0), RangeError);
  assert.throws(() => nearestRankPercentile([1], 101), RangeError);
});

test('Wilson interval matches reference values', () => {
  const half = wilsonInterval(5, 10);
  approx(half[0], 0.2366, 2e-4, '5/10 lower');
  approx(half[1], 0.7634, 2e-4, '5/10 upper');
  const zero = wilsonInterval(0, 10);
  approx(zero[0], 0, 1e-12);
  approx(zero[1], 0.2775, 2e-4, '0/10 upper');
  const high = wilsonInterval(8, 10);
  approx(high[0], 0.4902, 3e-4, '8/10 lower');
  approx(high[1], 0.9433, 3e-4, '8/10 upper');
  const zero48 = wilsonInterval(0, 48);
  approx(zero48[0], 0, 1e-12);
  approx(zero48[1], 0.0741, 1e-4, '0/48 upper');
  const one48 = wilsonInterval(1, 48);
  approx(one48[1], 0.109, 1e-3, '1/48 upper');
  assert.throws(() => wilsonInterval(11, 10), RangeError);
  assert.throws(() => wilsonInterval(-1, 10), RangeError);
  assert.throws(() => wilsonInterval(1, 0), RangeError);
  assert.throws(() => wilsonInterval(1.5, 10), RangeError);
});

test('naiveIndependentDiffCI matches a hand-computed unpooled Wald interval', () => {
  // pA=0.4, pB=0.6, n=10 each: se = sqrt(0.024 + 0.024) = 0.219089...
  const result = naiveIndependentDiffCI({ kA: 4, nA: 10, kB: 6, nB: 10 });
  approx(result.estimate, 0.2, 1e-12);
  approx(result.se, Math.sqrt(0.048), 1e-12);
  approx(result.ci[0], 0.2 - Z_95 * Math.sqrt(0.048), 1e-12);
  approx(result.ci[1], 0.2 + Z_95 * Math.sqrt(0.048), 1e-12);
  approx(result.ci[0], -0.2294, 2e-4);
  approx(result.ci[1], 0.6294, 2e-4);
  const fixtureLike = naiveIndependentDiffCI({ kA: 171, nA: 210, kB: 172, nB: 210 });
  approx(fixtureLike.estimate, 1 / 210, 1e-12);
  approx(fixtureLike.ci[0], -0.0692, 2e-4);
  approx(fixtureLike.ci[1], 0.0788, 2e-4);
  assert.throws(() => naiveIndependentDiffCI({ kA: 11, nA: 10, kB: 1, nB: 10 }), RangeError);
});

test('cohenKappa matches hand-computed 2x2 examples', () => {
  // po = 0.8, pe = 0.5 -> kappa 0.6
  approx(cohenKappa({ tp: 40, fp: 10, fn: 10, tn: 40 }), 0.6, 1e-12);
  // po = 0.75, pe = 0.5 -> kappa 0.5
  approx(cohenKappa({ tp: 30, fp: 20, fn: 5, tn: 45 }), 0.5, 1e-12);
  assert.equal(cohenKappa({ tp: 50, fp: 0, fn: 0, tn: 50 }), 1);
  assert.equal(cohenKappa({ tp: 0, fp: 0, fn: 0, tn: 10 }), 1);
  assert.equal(cohenKappa({ tp: 0, fp: 10, fn: 10, tn: 0 }), -1);
  assert.throws(() => cohenKappa({ tp: 0, fp: 0, fn: 0, tn: 0 }), RangeError);
});

test('confusionMatrix and agreementSummary agree with direct counts', () => {
  const pairs = [
    { judge: true, human: true },
    { judge: true, human: true },
    { judge: true, human: false },
    { judge: false, human: true },
    { judge: false, human: false },
    { judge: false, human: false },
    { judge: false, human: false },
  ];
  const matrix = confusionMatrix(pairs);
  assert.deepEqual(matrix, { tp: 2, fp: 1, fn: 1, tn: 3 });
  const summary = agreementSummary(pairs);
  assert.equal(summary.n, 7);
  approx(summary.accuracy, 5 / 7, 1e-12);
  approx(summary.judgePassRate, 3 / 7, 1e-12);
  approx(summary.humanPassRate, 3 / 7, 1e-12);
  approx(summary.leniency, 0, 1e-12);
  approx(summary.kappa, cohenKappa(matrix), 1e-12);
  // Positive leniency: judge passes more than humans.
  const lenient = agreementSummary([
    { judge: true, human: false },
    { judge: true, human: true },
    { judge: true, human: false },
    { judge: false, human: false },
  ]);
  approx(lenient.leniency, 0.5, 1e-12);
});

test('pairedBootstrap: estimate, determinism, and interval ordering', () => {
  const items = [{ value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }];
  const metric = (item) => item.value;
  const first = pairedBootstrap(items, metric, { resamples: 500, seed: 123 });
  const second = pairedBootstrap(items, metric, { resamples: 500, seed: 123 });
  assert.deepEqual(first, second);
  assert.equal(first.estimate, 2.5);
  assert.equal(first.clusters, undefined);
  assert.equal(first.method.includes('paired item bootstrap'), true);
  assert.ok(first.ci[0] >= 1 && first.ci[0] < 2.5);
  assert.ok(first.ci[1] > 2.5 && first.ci[1] <= 4);
  assert.throws(() => pairedBootstrap([], metric, { resamples: 10, seed: 1 }), RangeError);
  assert.throws(() => pairedBootstrap(items, metric, { resamples: 0, seed: 1 }), RangeError);
  assert.throws(() => pairedBootstrap(items, 'not a function', { resamples: 10, seed: 1 }), TypeError);
});

test('clusterBootstrap resamples clusters, not items', () => {
  const items = [
    { tenant: 'x', value: 0 },
    { tenant: 'x', value: 0 },
    { tenant: 'y', value: 10 },
    { tenant: 'y', value: 10 },
  ];
  const result = clusterBootstrap(items, {
    clusterKey: 'tenant',
    metric: (item) => item.value,
    resamples: 500,
    seed: 7,
  });
  assert.equal(result.estimate, 5);
  assert.equal(result.clusters, 2);
  assert.deepEqual(result.clusterIds, ['x', 'y']);
  // Only possible bootstrap means are 0 (x,x), 5 (x,y), 10 (y,y).
  assert.deepEqual(result.ci, [0, 10]);
  assert.deepEqual(
    clusterBootstrap(items, { clusterKey: 'tenant', metric: (item) => item.value, resamples: 500, seed: 7 }),
    result,
  );
  // Item-weighted cluster mean for an unbalanced design.
  const unbalanced = [
    { tenant: 'x', value: 0 },
    { tenant: 'x', value: 0 },
    { tenant: 'x', value: 0 },
    { tenant: 'y', value: 10 },
  ];
  const unbalancedResult = clusterBootstrap(unbalanced, {
    clusterKey: 'tenant',
    metric: (item) => item.value,
    resamples: 500,
    seed: 11,
  });
  assert.equal(unbalancedResult.estimate, 2.5);
  assert.throws(() => clusterBootstrap([{ value: 1 }], { clusterKey: 'tenant', metric: (item) => item.value }), TypeError);
  assert.throws(() => clusterBootstrap([{ tenant: 'x' }], { clusterKey: 'tenant', metric: 'nope' }), TypeError);
  assert.throws(() => clusterBootstrap([], { clusterKey: 'tenant', metric: (item) => item.value }), RangeError);
});
