import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  naiveConfusionMatrix,
  naiveRetryAfter,
  naiveRetryPost,
  naiveSoftmax,
} from '../src/broken.mjs';
import { confusionMatrix } from '../src/metrics.mjs';
import { softmax } from '../src/softmax.mjs';
import { HttpStatusError, parseRetryAfter, retryRequest } from '../src/retry.mjs';

const retryFixture = JSON.parse(readFileSync(new URL('../fixtures/retry-cases.json', import.meta.url), 'utf8'));
const WALL_EPOCH = 1_700_000_000_000;

const makeResponse = (status, headers = {}) => ({ status, headers: new Headers(headers) });

function scriptedTransport(steps) {
  const calls = [];
  const transport = async (request) => {
    calls.push({ ...request, headers: { ...request.headers } });
    const step = steps[calls.length - 1];
    if (!step) throw new Error(`script exhausted at call ${calls.length}`);
    if (step.error) throw step.error;
    return makeResponse(step.status, step.headers ?? {});
  };
  return { transport, calls };
}

const correctPostRetry = (transport, overrides = {}) => retryRequest({
  method: 'POST',
  url: 'https://api.test/v1/generate',
  transport,
  now: () => 0,
  wallNow: () => WALL_EPOCH,
  sleep: async () => {},
  rng: () => 0,
  policy: { deadlineMs: 60_000, maxAttempts: 3, baseDelayMs: 500, jitterMs: 0 },
  ...overrides,
});

test('legacy confusion matrix silently ignores unmatched labels; the reference rejects them', () => {
  // yPred is shorter: the extra yTrue value (index 1) is silently dropped.
  assert.deepEqual(naiveConfusionMatrix([0, 1], [0], 2), [[1, 0], [0, 0]]);
  // yTrue is shorter: the extra yPred value is silently dropped.
  assert.deepEqual(naiveConfusionMatrix([0], [0, 1], 2), [[1, 0], [0, 0]]);
  assert.throws(() => confusionMatrix([0, 1], [0], 2), /equal length/);
  assert.throws(() => confusionMatrix([0], [0, 1], 2), /equal length/);
});

test('legacy softmax returns NaN or silently accepts bad rows; the reference raises', () => {
  // Empty input: legacy silently returns [] with no validation.
  assert.deepEqual(naiveSoftmax([]), []);
  assert.throws(() => softmax([]), /non-empty/);

  // Fully masked row: max = -Infinity, (-Infinity) - (-Infinity) = NaN -> NaN probabilities.
  const fullyMasked = naiveSoftmax([-Infinity, -Infinity]);
  assert.equal(fullyMasked.length, 2);
  assert.ok(fullyMasked.every(Number.isNaN), 'legacy all-masked row must reproduce the NaN defect');
  assert.throws(() => softmax([-Infinity, -Infinity]), /at least one finite score/);

  // NaN input also propagates silently in the legacy fragment.
  assert.ok(naiveSoftmax([Number.NaN, 0]).some(Number.isNaN));
  assert.throws(() => softmax([Number.NaN, 0]), /finite or -Infinity/);
});

test('legacy Retry-After parsing throws on HTTP-dates and malformed values and never caps', () => {
  const dateCase = retryFixture.retryAfter.find((entry) => entry.name === 'IMF-fixdate in the future');
  assert.ok(dateCase);
  assert.throws(() => naiveRetryAfter(dateCase.header), /could not convert Retry-After/);
  assert.equal(
    parseRetryAfter(dateCase.header, { nowMs: dateCase.nowMs, maxDelayMs: dateCase.maxDelayMs }),
    5000,
  );

  assert.throws(() => naiveRetryAfter('soon'), /could not convert Retry-After/);
  assert.equal(parseRetryAfter('soon', { nowMs: WALL_EPOCH, maxDelayMs: 20_000 }), null);

  assert.throws(() => naiveRetryAfter(''), /could not convert Retry-After/);
  assert.equal(parseRetryAfter('', { nowMs: WALL_EPOCH, maxDelayMs: 20_000 }), null);

  // A huge delta-seconds value is uncapped in the legacy helper; the reference caps it.
  assert.equal(naiveRetryAfter('3600'), 3600);
  assert.equal(parseRetryAfter('3600', { nowMs: WALL_EPOCH, maxDelayMs: 20_000 }), 20_000);
});

test('legacy retry loop retries a non-idempotent POST; the reference requires a contract', async () => {
  // Broken: POST with no operation contract retries 503 and succeeds on attempt 2.
  const legacy = scriptedTransport([{ status: 503 }, { status: 200 }]);
  const legacySleeps = [];
  const legacyResult = await naiveRetryPost({
    transport: legacy.transport,
    maxAttempts: 3,
    sleep: async (ms) => {
      legacySleeps.push(ms);
    },
  });
  assert.equal(legacyResult.status, 200);
  assert.equal(legacy.calls.length, 2, 'legacy loop retried a non-idempotent POST');
  assert.equal(legacySleeps.length, 1);

  // Correct default for POST: at most one attempt, then propagate the 503.
  const correct = scriptedTransport([{ status: 503 }, { status: 200 }]);
  await assert.rejects(correctPostRetry(correct.transport), (error) => {
    assert.ok(error instanceof HttpStatusError);
    assert.equal(error.status, 503);
    return true;
  });
  assert.equal(correct.calls.length, 1, 'reference must not retry an uncontracted POST');
  assert.equal(correct.calls[0].headers['Idempotency-Key'], undefined);

  // Correct with the explicit idempotency-key contract: retries and reuses the key.
  const safe = scriptedTransport([{ status: 503 }, { status: 200 }]);
  const safeResult = await correctPostRetry(safe.transport, {
    operationContract: 'idempotency-key',
    idempotencyKey: 'op-1',
  });
  assert.equal(safeResult.status, 200);
  assert.equal(safe.calls.length, 2);
  assert.deepEqual(
    safe.calls.map((call) => call.headers['Idempotency-Key']),
    ['op-1', 'op-1'],
  );
});

test('legacy retry loop throws on a valid HTTP-date Retry-After; the reference honors it', async () => {
  const headers = { 'Retry-After': new Date(WALL_EPOCH + 3000).toUTCString() };

  // Broken: the legacy loop cannot parse the valid HTTP-date and throws immediately.
  const legacy = scriptedTransport([{ status: 429, headers }, { status: 200 }]);
  const legacySleeps = [];
  await assert.rejects(
    naiveRetryPost({
      transport: legacy.transport,
      maxAttempts: 3,
      sleep: async (ms) => {
        legacySleeps.push(ms);
      },
    }),
    /could not convert Retry-After/,
  );
  assert.equal(legacy.calls.length, 1);
  assert.deepEqual(legacySleeps, []);

  // Correct: same HTTP-date is parsed against the injected wall clock, capped, and slept.
  const corrected = scriptedTransport([{ status: 429, headers }, { status: 200 }]);
  const correctedSleeps = [];
  const correctedResult = await correctPostRetry(corrected.transport, {
    operationContract: 'idempotency-key',
    idempotencyKey: 'op-1',
    sleep: async (ms) => {
      correctedSleeps.push(ms);
    },
  });
  assert.equal(correctedResult.status, 200);
  assert.equal(corrected.calls.length, 2);
  assert.deepEqual(correctedSleeps, [3000]);
});
