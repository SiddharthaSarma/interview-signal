// LP-06 — nearest-rank percentile and summary statistics (units are simulated ms).

import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestRank, summarize, round } from '../src/metrics.mjs';

test('nearest-rank percentiles match the Case-1 chapter convention', () => {
  assert.equal(nearestRank([], 50), null);
  // n=4: rank = ceil(p/100 * n), clamped to [1, n].
  assert.deepEqual(
    [50, 95, 99].map((p) => nearestRank([1, 2, 3, 4], p)),
    [2, 4, 4],
  );
  // n=20 values 1..20: p50 => rank 10; p95 => rank 19; p99 => rank 20.
  const v20 = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.deepEqual([50, 95, 99].map((p) => nearestRank(v20, p)), [10, 19, 20]);
  // n=100: p95 => 95th value, p99 => 99th value.
  const v100 = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(nearestRank(v100, 95), 95);
  assert.equal(nearestRank(v100, 99), 99);
  // n=10: p95 => rank 10 => max.
  assert.equal(nearestRank([...Array(10).keys()].map((x) => x * 10), 95), 90);
});

test('summarize reports count, mean, p50/p95/p99, max and ignores nulls', () => {
  assert.deepEqual(summarize([10, 20, 30, 40, null]), {
    count: 4,
    mean: 25,
    p50: 20,
    p95: 40,
    p99: 40,
    max: 40,
  });
  assert.deepEqual(summarize([]), { count: 0, mean: null, p50: null, p95: null, p99: null, max: null });
  assert.deepEqual(summarize([5, 1, 3]), { count: 3, mean: 3, p50: 3, p95: 5, p99: 5, max: 5 });
});

test('rounding is deterministic and null-safe', () => {
  assert.equal(round(1.23456, 3), 1.235);
  assert.equal(round(2.5, 0), 3);
  assert.equal(round(null), null);
  assert.equal(round(NaN), null);
});
