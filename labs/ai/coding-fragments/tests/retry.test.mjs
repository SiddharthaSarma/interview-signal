import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_RETRY_POLICY,
  IDEMPOTENT_METHODS,
  RETRYABLE_STATUS,
  AttemptTimeoutError,
  DeadlineExceededError,
  HttpStatusError,
  RetryCancelledError,
  RetryConfigError,
  TransientNetworkError,
  backoffDelayMs,
  isRetryableTransportError,
  parseRetryAfter,
  resolveRetryContract,
  retryRequest,
} from '../src/retry.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/retry-cases.json', import.meta.url), 'utf8'));
const WALL_EPOCH = 1_700_000_000_000; // 2023-11-14T22:13:20Z

const makeResponse = (status, headers = {}) => ({ status, headers: new Headers(headers) });

/**
 * Deterministic rig: monotonic clock starts at 0, fake sleep advances it, the
 * wall clock is pinned to WALL_EPOCH + monotonic, RNG returns 0 by default, and
 * a scripted transport records every request it receives.
 */
function createRig({ script = [], deadlineMs = 5000, policy = {} } = {}) {
  const clock = { t: 0 };
  const sleeps = [];
  const calls = [];
  const controller = new AbortController();
  const now = () => clock.t;
  const wallNow = () => WALL_EPOCH + clock.t;
  const sleep = async (ms) => {
    sleeps.push(ms);
    clock.t += ms;
  };
  const transport = async (request) => {
    const index = calls.length;
    calls.push({
      method: request.method,
      url: request.url,
      headers: { ...request.headers },
      body: request.body,
      timeoutMs: request.timeoutMs,
      connectTimeoutMs: request.connectTimeoutMs,
      attempt: request.attempt,
      signal: request.signal,
    });
    const step = script[index];
    if (!step) throw new Error(`transport script exhausted at call ${index + 1}`);
    if (typeof step.onCall === 'function') step.onCall({ request, clock, controller, call: index + 1 });
    if (step.latencyMs) clock.t += step.latencyMs;
    if (step.error) throw step.error;
    return makeResponse(step.status, step.headers ?? {});
  };
  const request = (overrides = {}) => retryRequest({
    method: 'POST',
    url: 'https://api.test/v1/generate',
    body: { prompt: 'hello' },
    operationContract: 'idempotency-key',
    idempotencyKey: 'op-1',
    transport,
    now,
    wallNow,
    sleep,
    rng: () => 0,
    signal: controller.signal,
    policy: { deadlineMs, ...policy },
    ...overrides,
  });
  return { clock, sleeps, calls, controller, request };
}

// ---------------------------------------------------------------------------
// Pure helpers and fixtures
// ---------------------------------------------------------------------------

test('Retry-After fixture: valid delta-seconds/HTTP-date parse, malformed values never throw, delays are capped', () => {
  for (const c of fixture.retryAfter) {
    assert.doesNotThrow(
      () => parseRetryAfter(c.header, { nowMs: c.nowMs, maxDelayMs: c.maxDelayMs }),
      `${c.name}: must not throw`,
    );
    assert.equal(
      parseRetryAfter(c.header, { nowMs: c.nowMs, maxDelayMs: c.maxDelayMs }),
      c.expectedMs,
      c.name,
    );
  }
  assert.equal(parseRetryAfter('3600', { nowMs: 0, maxDelayMs: 20_000 }), 20_000);
  assert.equal(
    parseRetryAfter('Tue, 14 Nov 2023 22:13:25 GMT', { nowMs: WALL_EPOCH, maxDelayMs: 3_000 }),
    3_000,
  );
  assert.throws(() => parseRetryAfter('1', { nowMs: Number.NaN }), /nowMs must be a finite/);
  assert.throws(() => parseRetryAfter('1', { nowMs: 0, maxDelayMs: -1 }), /maxDelayMs must be a non-negative/);
});

test('parseRetryAfter tolerates odd header types/forms without throwing and never returns an unbounded delay', () => {
  const weird = [
    'soon',
    '',
    '   ',
    '1.5',
    '-1',
    '1e3',
    '0x10',
    '5 seconds',
    'Tue, 14 Nov 2023 22:13:25 GMT extra',
    'Tue, 14 Nov 2023 22:13:25 PST',
    'Mon, 14 Nov 2023 22:13:25 GMT',
    'Tue, 31 Feb 2024 00:00:00 GMT',
    'Tuesday, 14-Nov-23 22:13:20 GMT',
    'Tue Nov 14 22:13:20 2023',
    '9'.repeat(400),
    0,
    123,
    {},
    [],
  ];
  for (const header of weird) {
    let parsed;
    assert.doesNotThrow(() => {
      parsed = parseRetryAfter(header, { nowMs: WALL_EPOCH, maxDelayMs: 20_000 });
    }, `header ${String(header).slice(0, 40)}`);
    assert.ok(
      parsed === null || (typeof parsed === 'number' && parsed >= 0 && parsed <= 20_000),
      `unexpected parse result for ${String(header).slice(0, 40)}: ${String(parsed)}`,
    );
  }
});

test('backoff fixture: exponential growth, additive jitter, and a hard cap', () => {
  for (const c of fixture.backoff) {
    const actual = backoffDelayMs(c.attempt, { ...c.policy, rng: () => c.rng });
    const exp = Math.min(c.policy.maxDelayMs, c.policy.baseDelayMs * (2 ** c.attempt));
    assert.ok(Math.abs(actual - c.expectedMs) <= 1e-9, `${c.name}: expected ${c.expectedMs}, got ${actual}`);
    assert.ok(actual >= exp - 1e-9, `${c.name}: delay must be at least exp`);
    assert.ok(actual <= c.policy.maxDelayMs + 1e-9, `${c.name}: delay must not exceed cap`);
  }
  assert.throws(() => backoffDelayMs(-1), /attempt must be a non-negative integer/);
  assert.throws(() => backoffDelayMs(1.5), /attempt must be a non-negative integer/);
  assert.throws(() => backoffDelayMs(0, { rng: 'not-a-function' }), /rng must be a function/);
  assert.throws(() => backoffDelayMs(0, { baseDelayMs: -1 }), /baseDelayMs must be a non-negative/);
});

test('Retry-After and transport classification helpers expose the expected facts', () => {
  assert.deepEqual([...RETRYABLE_STATUS].sort((a, b) => a - b), [408, 429, 500, 502, 503, 504]);
  assert.deepEqual([...IDEMPOTENT_METHODS].sort(), ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PUT']);
  assert.deepEqual(DEFAULT_RETRY_POLICY, {
    maxAttempts: 5,
    deadlineMs: 65_000,
    connectTimeoutMs: 5_000,
    attemptTimeoutMs: 30_000,
    baseDelayMs: 500,
    maxDelayMs: 20_000,
    jitterMs: 1_000,
  });
  assert.equal(isRetryableTransportError(new TransientNetworkError()), true);
  assert.equal(isRetryableTransportError(new AttemptTimeoutError()), true);
  assert.equal(isRetryableTransportError(Object.assign(new Error('x'), { name: 'TimeoutError' })), true);
  assert.equal(isRetryableTransportError(new Error('bug')), false);
  assert.equal(isRetryableTransportError(new HttpStatusError(503)), false);
});

// ---------------------------------------------------------------------------
// Operation contract (POST idempotency semantics)
// ---------------------------------------------------------------------------

test('resolveRetryContract: POST requires idempotency-key or read-only contract; HTTP-idempotent methods may retry', () => {
  assert.deepEqual(resolveRetryContract({ method: 'POST' }), { canRetry: false, idempotencyKey: null });
  assert.deepEqual(
    resolveRetryContract({ method: 'POST', idempotencyKey: 'op-1' }),
    { canRetry: false, idempotencyKey: null },
    'a bare key without the contract is not enough',
  );
  assert.deepEqual(
    resolveRetryContract({ method: 'POST', operationContract: 'non-idempotent', idempotencyKey: 'op-1' }),
    { canRetry: false, idempotencyKey: null },
  );
  assert.deepEqual(
    resolveRetryContract({ method: 'POST', operationContract: 'idempotency-key', idempotencyKey: 'op-1' }),
    { canRetry: true, idempotencyKey: 'op-1' },
  );
  assert.deepEqual(
    resolveRetryContract({ method: 'POST', operationContract: 'read-only' }),
    { canRetry: true, idempotencyKey: null },
  );
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS', 'get']) {
    assert.deepEqual(resolveRetryContract({ method }), { canRetry: true, idempotencyKey: null }, method);
  }
  assert.deepEqual(resolveRetryContract({ method: 'GET', operationContract: 'non-idempotent' }), {
    canRetry: false,
    idempotencyKey: null,
  });
  assert.deepEqual(resolveRetryContract({ method: 'PATCH' }), { canRetry: false, idempotencyKey: null });
  assert.deepEqual(
    resolveRetryContract({ method: 'PATCH', operationContract: 'idempotency-key', idempotencyKey: 'op-9' }),
    { canRetry: true, idempotencyKey: 'op-9' },
  );
  assert.throws(() => resolveRetryContract({ method: 'POST', operationContract: 'bogus' }), /unknown operationContract/);
  assert.throws(
    () => resolveRetryContract({ method: 'POST', operationContract: 'idempotency-key', idempotencyKey: null }),
    /requires a non-empty idempotencyKey/,
  );
  assert.throws(
    () => resolveRetryContract({ method: 'POST', operationContract: 'idempotency-key', idempotencyKey: '   ' }),
    /requires a non-empty idempotencyKey/,
  );
  assert.throws(
    () => resolveRetryContract({ method: 'POST', operationContract: 'idempotency-key', idempotencyKey: 42 }),
    /idempotencyKey must be a non-empty string/,
  );
  assert.throws(() => resolveRetryContract({ method: '' }), /method must be a non-empty string/);
});

test('POST with idempotency-key retries retryable statuses, reuses the same key, and forwards request fields', async () => {
  const rig = createRig({
    script: [{ status: 503 }, { status: 503 }, { status: 200 }],
    policy: { maxAttempts: 4, deadlineMs: 60_000 },
  });
  const response = await rig.request();
  assert.equal(response.status, 200);
  assert.equal(rig.calls.length, 3);
  assert.deepEqual(rig.calls.map((call) => call.method), ['POST', 'POST', 'POST']);
  assert.deepEqual(rig.calls.map((call) => call.attempt), [1, 2, 3]);
  assert.deepEqual(rig.calls.map((call) => call.timeoutMs), [30_000, 30_000, 30_000]);
  assert.deepEqual(rig.calls.map((call) => call.connectTimeoutMs), [5_000, 5_000, 5_000]);
  for (const call of rig.calls) {
    assert.equal(call.url, 'https://api.test/v1/generate');
    assert.deepEqual(call.body, { prompt: 'hello' });
    assert.equal(call.headers['Idempotency-Key'], 'op-1');
    assert.equal(call.signal, rig.controller.signal);
  }
  assert.deepEqual(rig.sleeps, [500, 1000]);
});

test('one stable key per operation: retries reuse the key; a distinct operation uses a distinct key', async () => {
  const rig = createRig({
    script: [{ status: 503 }, { status: 200 }, { status: 503 }, { status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000 },
  });
  assert.equal((await rig.request({ idempotencyKey: 'op-A' })).status, 200);
  assert.equal((await rig.request({ idempotencyKey: 'op-B' })).status, 200);
  assert.deepEqual(
    rig.calls.map((call) => call.headers['Idempotency-Key']),
    ['op-A', 'op-A', 'op-B', 'op-B'],
  );
  assert.deepEqual(rig.sleeps, [500, 500]);
});

test('default POST, bare-key POST, and explicit non-idempotent POST are not retried', async () => {
  const variants = [
    { name: 'default (no contract)', overrides: { operationContract: null, idempotencyKey: null } },
    { name: 'bare key without contract', overrides: { operationContract: null, idempotencyKey: 'op-1' } },
    { name: 'explicit non-idempotent', overrides: { operationContract: 'non-idempotent', idempotencyKey: 'op-1' } },
  ];
  for (const { name, overrides } of variants) {
    const rig = createRig({
      script: [{ status: 503 }, { status: 200 }],
      policy: { maxAttempts: 4, deadlineMs: 60_000 },
    });
    await assert.rejects(rig.request(overrides), (error) => {
      assert.ok(error instanceof HttpStatusError, `${name}: HttpStatusError`);
      assert.equal(error.status, 503, name);
      assert.equal(error.code, 'HTTP_STATUS', name);
      assert.equal(error.retryable, true, name);
      return true;
    });
    assert.equal(rig.calls.length, 1, `${name}: exactly one attempt`);
    assert.equal(rig.calls[0].headers['Idempotency-Key'], undefined, `${name}: no key header sent`);
    assert.deepEqual(rig.sleeps, [], `${name}: no backoff sleep`);
  }
});

test('a transient network failure on a non-idempotent POST propagates after one attempt', async () => {
  const rig = createRig({
    script: [{ error: new TransientNetworkError('connection reset') }, { status: 200 }],
    policy: { maxAttempts: 4, deadlineMs: 60_000 },
  });
  await assert.rejects(
    rig.request({ operationContract: null, idempotencyKey: null }),
    (error) => error instanceof TransientNetworkError && error.code === 'TRANSIENT_NETWORK',
  );
  assert.equal(rig.calls.length, 1);
  assert.deepEqual(rig.sleeps, []);
});

test('read-only POST may retry without a key; idempotent GET may retry without a contract', async () => {
  const readOnly = createRig({
    script: [{ status: 503 }, { status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000 },
  });
  assert.equal((await readOnly.request({ operationContract: 'read-only', idempotencyKey: null })).status, 200);
  assert.equal(readOnly.calls.length, 2);
  assert.equal(readOnly.calls[0].headers['Idempotency-Key'], undefined);
  assert.deepEqual(readOnly.sleeps, [500]);

  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']) {
    const rig = createRig({
      script: [{ status: 503 }, { status: 200 }],
      policy: { maxAttempts: 3, deadlineMs: 60_000 },
    });
    assert.equal(
      (await rig.request({ method, operationContract: null, idempotencyKey: null })).status,
      200,
      method,
    );
    assert.equal(rig.calls.length, 2, `${method}: retried`);
    assert.equal(rig.calls[0].headers['Idempotency-Key'], undefined, `${method}: no key`);
    assert.deepEqual(rig.sleeps, [500], method);
  }
});

// ---------------------------------------------------------------------------
// Status and attempt bounding
// ---------------------------------------------------------------------------

test('non-retryable statuses fail fast even under an idempotency-key contract', async () => {
  for (const status of [400, 401, 403, 404, 409, 422, 501, 505]) {
    const rig = createRig({
      script: [{ status }, { status: 200 }],
      policy: { maxAttempts: 4, deadlineMs: 60_000 },
    });
    await assert.rejects(rig.request(), (error) => {
      assert.ok(error instanceof HttpStatusError, `${status}: HttpStatusError`);
      assert.equal(error.status, status);
      assert.equal(error.retryable, false);
      assert.equal(error.code, 'HTTP_STATUS');
      return true;
    });
    assert.equal(rig.calls.length, 1, `${status}: no retry`);
    assert.deepEqual(rig.sleeps, [], `${status}: no sleep`);
  }
});

test('408 and 5xx retryable statuses retry; 429 with Retry-After retries (under a safe contract)', async () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    const headers = status === 429 ? { 'Retry-After': '1' } : {};
    const rig = createRig({
      script: [{ status, headers }, { status: 200 }],
      policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
    });
    assert.equal((await rig.request()).status, 200, `${status} retried`);
    assert.equal(rig.calls.length, 2, `${status}: two attempts`);
    assert.deepEqual(rig.sleeps, [status === 429 ? 1000 : 500], `${status}: wait`);
  }
});

test('attempts are bounded: exactly maxAttempts calls, then the last failure propagates', async () => {
  const rig = createRig({
    script: [{ status: 503 }, { status: 503 }, { status: 503 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000 },
  });
  await assert.rejects(rig.request(), (error) => {
    assert.ok(error instanceof HttpStatusError);
    assert.equal(error.status, 503);
    assert.equal(error.retryable, true);
    return true;
  });
  assert.equal(rig.calls.length, 3);
  assert.deepEqual(rig.sleeps, [500, 1000]);

  const single = createRig({
    script: [{ status: 503 }, { status: 200 }],
    policy: { maxAttempts: 1, deadlineMs: 60_000 },
  });
  await assert.rejects(single.request(), (error) => error instanceof HttpStatusError && error.status === 503);
  assert.equal(single.calls.length, 1);
  assert.deepEqual(single.sleeps, []);

  const five = createRig({
    script: [{ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }],
    policy: { maxAttempts: 5, deadlineMs: 60_000 },
  });
  await assert.rejects(five.request(), (error) => error instanceof HttpStatusError);
  assert.equal(five.calls.length, 5);
  assert.deepEqual(five.sleeps, [500, 1000, 2000, 4000]);
});

// ---------------------------------------------------------------------------
// Deadlines and per-attempt timeout budgets
// ---------------------------------------------------------------------------

test('per-attempt timeout and connect budgets shrink with the remaining deadline', async () => {
  const rig = createRig({
    script: [
      { latencyMs: 500, status: 503 },
      { latencyMs: 100, status: 200 },
    ],
    policy: {
      deadlineMs: 1000,
      maxAttempts: 4,
      attemptTimeoutMs: 600,
      connectTimeoutMs: 400,
      baseDelayMs: 200,
      jitterMs: 0,
    },
  });
  assert.equal((await rig.request()).status, 200);
  // Attempt 1: remaining 1000 -> timeout 600 (capped by attemptTimeoutMs), connect 400.
  // After 500ms latency + 200ms backoff: remaining 300 -> timeout 300, connect 300.
  assert.deepEqual(rig.calls.map((call) => call.timeoutMs), [600, 300]);
  assert.deepEqual(rig.calls.map((call) => call.connectTimeoutMs), [400, 300]);
  assert.deepEqual(rig.sleeps, [200]);
});

test('the first attempt timeout never exceeds the overall deadline and connect is clamped to it', async () => {
  const rig = createRig({
    script: [{ status: 200 }],
    policy: { deadlineMs: 250, attemptTimeoutMs: 30_000, connectTimeoutMs: 5_000, maxAttempts: 1 },
  });
  assert.equal((await rig.request()).status, 200);
  assert.deepEqual(rig.calls.map((call) => call.timeoutMs), [250]);
  assert.deepEqual(rig.calls.map((call) => call.connectTimeoutMs), [250]);
  assert.deepEqual(rig.sleeps, []);
});

test('no sleep crosses the deadline: a backoff or Retry-After that does not fit fails immediately', async () => {
  // Backoff exactly equal to the remaining deadline is rejected, not slept.
  const exact = createRig({
    script: [{ status: 503 }, { status: 200 }],
    policy: { deadlineMs: 500, maxAttempts: 4, baseDelayMs: 500, jitterMs: 0 },
  });
  await assert.rejects(exact.request(), (error) => {
    assert.ok(error instanceof DeadlineExceededError);
    assert.equal(error.code, 'DEADLINE_EXCEEDED');
    assert.ok(error.cause instanceof HttpStatusError);
    assert.equal(error.cause.status, 503);
    return true;
  });
  assert.equal(exact.calls.length, 1);
  assert.deepEqual(exact.sleeps, []);

  // A valid Retry-After longer than the remaining deadline is capped against the
  // deadline by failing rather than sleeping 10s or waiting it out.
  const header = createRig({
    script: [{ status: 429, headers: { 'Retry-After': '10' } }, { status: 200 }],
    policy: { deadlineMs: 5000, maxAttempts: 4, baseDelayMs: 500, jitterMs: 0 },
  });
  await assert.rejects(header.request(), (error) => {
    assert.ok(error instanceof DeadlineExceededError);
    assert.equal(error.code, 'DEADLINE_EXCEEDED');
    assert.ok(error.cause instanceof HttpStatusError);
    assert.equal(error.cause.status, 429);
    return true;
  });
  assert.equal(header.calls.length, 1);
  assert.deepEqual(header.sleeps, []);
});

test('no attempt starts after the deadline and late 2xx responses are rejected', async () => {
  // Attempt 2 starts at t=900 with 100ms left; its 503 cannot be followed by
  // another attempt, so the deadline error is raised after 2 calls and 1 sleep.
  const tightening = createRig({
    script: [{ status: 503 }, { status: 503 }, { status: 200 }],
    policy: { deadlineMs: 1000, maxAttempts: 4, baseDelayMs: 900, jitterMs: 0 },
  });
  await assert.rejects(tightening.request(), (error) => {
    assert.ok(error instanceof DeadlineExceededError);
    assert.equal(error.code, 'DEADLINE_EXCEEDED');
    assert.ok(error.cause instanceof HttpStatusError);
    assert.equal(error.cause.status, 503);
    return true;
  });
  assert.equal(tightening.calls.length, 2);
  // Attempt 1 starts with 1000ms remaining -> timeout 1000, connect 1000.
  // Attempt 2 starts with 100ms remaining -> timeout 100, connect 100.
  assert.deepEqual(tightening.calls.map((call) => call.timeoutMs), [1000, 100]);
  assert.deepEqual(tightening.calls.map((call) => call.connectTimeoutMs), [1000, 100]);
  assert.deepEqual(tightening.sleeps, [900]);

  // A transport that ignores its timeout budget and returns 200 after the
  // overall deadline must not be accepted as a successful call.
  const lateSuccess = createRig({
    script: [{ latencyMs: 1200, status: 200 }],
    policy: { deadlineMs: 1000, maxAttempts: 3, baseDelayMs: 500, jitterMs: 0 },
  });
  await assert.rejects(lateSuccess.request(), (error) => {
    assert.ok(error instanceof DeadlineExceededError);
    assert.equal(error.code, 'DEADLINE_EXCEEDED');
    assert.match(error.message, /after the overall deadline/);
    return true;
  });
  assert.equal(lateSuccess.calls.length, 1);
  assert.deepEqual(lateSuccess.sleeps, []);

  // Deadline exhausted before even computing a backoff after a slow 503.
  const slowFailure = createRig({
    script: [{ latencyMs: 900, status: 503 }, { status: 200 }],
    policy: { deadlineMs: 1000, maxAttempts: 3, baseDelayMs: 500, jitterMs: 0 },
  });
  await assert.rejects(slowFailure.request(), (error) => error instanceof DeadlineExceededError && error.code === 'DEADLINE_EXCEEDED');
  assert.equal(slowFailure.calls.length, 1);
  assert.deepEqual(slowFailure.sleeps, []);
});

// ---------------------------------------------------------------------------
// Retry-After inside the retry loop
// ---------------------------------------------------------------------------

test('valid Retry-After delta-seconds is honored and capped at maxDelayMs', async () => {
  const delta = createRig({
    script: [{ status: 429, headers: { 'Retry-After': '2' } }, { status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal((await delta.request()).status, 200);
  assert.deepEqual(delta.sleeps, [2000]);

  // 3600s is capped to maxDelayMs=20s; 20s fits in the 65s deadline.
  const capped = createRig({
    script: [{ status: 503, headers: { 'Retry-After': '3600' } }, { status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 65_000, maxDelayMs: 20_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal((await capped.request()).status, 200);
  assert.deepEqual(capped.sleeps, [20_000]);

  // Retry-After: 0 still gets our jittered backoff (max of header and backoff).
  const zero = createRig({
    script: [{ status: 429, headers: { 'Retry-After': '0' } }, { status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal((await zero.request()).status, 200);
  assert.deepEqual(zero.sleeps, [500]);
});

test('valid HTTP-date Retry-After is honored; past dates fall back to backoff', async () => {
  const rig = createRig({
    script: [
      { status: 503, headers: { 'Retry-After': new Date(WALL_EPOCH + 3000).toUTCString() } },
      { status: 200 },
    ],
    policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal((await rig.request()).status, 200);
  assert.deepEqual(rig.sleeps, [3000]);

  const past = createRig({
    script: [
      { status: 503, headers: { 'Retry-After': new Date(WALL_EPOCH - 5000).toUTCString() } },
      { status: 200 },
    ],
    policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal((await past.request()).status, 200);
  assert.deepEqual(past.sleeps, [500]);
});

test('malformed or unsupported Retry-After falls back to capped backoff without throwing', async () => {
  const headers = [
    'soon',
    '1.5',
    '5 seconds',
    'Mon, 14 Nov 2023 22:13:25 GMT', // wrong weekday
    'Tue, 31 Feb 2024 00:00:00 GMT', // impossible date
    'Tuesday, 14-Nov-23 22:13:20 GMT', // obsolete HTTP-date form
  ];
  for (const headerValue of headers) {
    const rig = createRig({
      script: [{ status: 503, headers: { 'Retry-After': headerValue } }, { status: 200 }],
      policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
    });
    assert.equal((await rig.request()).status, 200, headerValue);
    assert.equal(rig.calls.length, 2, headerValue);
    assert.deepEqual(rig.sleeps, [500], headerValue);
  }
});

test('Retry-After is read from plain-object response headers as well as Headers', async () => {
  let attempts = 0;
  const sleeps = [];
  const transport = async () => {
    attempts += 1;
    if (attempts === 1) return { status: 503, headers: { 'retry-after': '2' } };
    return { status: 200, headers: {} };
  };
  const response = await retryRequest({
    method: 'POST',
    url: 'https://api.test/v1/generate',
    operationContract: 'idempotency-key',
    idempotencyKey: 'op-1',
    transport,
    now: () => 0,
    wallNow: () => WALL_EPOCH,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    rng: () => 0,
    policy: { maxAttempts: 3, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal(response.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(sleeps, [2000]);
});

// ---------------------------------------------------------------------------
// Transport failures and cancellation
// ---------------------------------------------------------------------------

test('timeouts and transient network failures retry under an idempotency-key contract', async () => {
  const rig = createRig({
    script: [
      { error: new AttemptTimeoutError('attempt budget exceeded') },
      { error: new TransientNetworkError('connection reset') },
      { error: Object.assign(new Error('socket timeout'), { name: 'TimeoutError' }) },
      { status: 200 },
    ],
    policy: { maxAttempts: 4, deadlineMs: 60_000, baseDelayMs: 500, jitterMs: 0 },
  });
  assert.equal((await rig.request()).status, 200);
  assert.equal(rig.calls.length, 4);
  assert.deepEqual(rig.sleeps, [500, 1000, 2000]);
  for (const call of rig.calls) {
    assert.equal(call.headers['Idempotency-Key'], 'op-1');
  }
});

test('a non-retryable transport error propagates immediately without retry or sleep', async () => {
  const rig = createRig({
    script: [{ error: new Error('programming bug') }, { status: 200 }],
    policy: { maxAttempts: 4, deadlineMs: 60_000 },
  });
  await assert.rejects(rig.request(), (error) => error instanceof Error && error.message === 'programming bug');
  assert.equal(rig.calls.length, 1);
  assert.deepEqual(rig.sleeps, []);
});

test('cancellation before the first attempt makes no transport call', async () => {
  const rig = createRig({
    script: [{ status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000 },
  });
  rig.controller.abort(new Error('user cancelled'));
  await assert.rejects(rig.request(), (error) => {
    assert.ok(error instanceof RetryCancelledError);
    assert.equal(error.code, 'RETRY_CANCELLED');
    return true;
  });
  assert.equal(rig.calls.length, 0);
  assert.deepEqual(rig.sleeps, []);
});

test('cancellation during backoff prevents the next attempt', async () => {
  const rig = createRig({
    script: [{ status: 503 }, { status: 200 }],
    policy: { maxAttempts: 3, deadlineMs: 60_000 },
  });
  const sleep = async (ms) => {
    rig.sleeps.push(ms);
    rig.clock.t += ms;
    rig.controller.abort(new Error('user cancelled during backoff'));
  };
  await assert.rejects(rig.request({ sleep }), (error) => {
    assert.ok(error instanceof RetryCancelledError);
    assert.equal(error.code, 'RETRY_CANCELLED');
    assert.equal(error.cause?.message, 'user cancelled during backoff');
    return true;
  });
  assert.equal(rig.calls.length, 1);
  assert.deepEqual(rig.sleeps, [500]);
});

test('cancellation while the transport is in flight prevents retry scheduling', async () => {
  const rig = createRig({
    script: [
      {
        error: new TransientNetworkError('connection reset'),
        onCall: ({ controller }) => controller.abort(new Error('user cancelled in flight')),
      },
      { status: 200 },
    ],
    policy: { maxAttempts: 3, deadlineMs: 60_000 },
  });
  await assert.rejects(rig.request(), (error) => {
    assert.ok(error instanceof RetryCancelledError);
    assert.equal(error.code, 'RETRY_CANCELLED');
    return true;
  });
  assert.equal(rig.calls.length, 1);
  assert.deepEqual(rig.sleeps, []);
});

// ---------------------------------------------------------------------------
// Validation and configuration
// ---------------------------------------------------------------------------

test('maxAttempts must be a positive integer, enforced before any transport call', async () => {
  const rig = createRig({ script: [] });
  for (const maxAttempts of [0, -1, 1.5, '3', null, Number.NaN, Infinity]) {
    await assert.rejects(
      rig.request({ policy: { maxAttempts, deadlineMs: 5000 } }),
      /maxAttempts must be a positive integer/,
      `maxAttempts=${String(maxAttempts)}`,
    );
  }
  assert.equal(rig.calls.length, 0);
  assert.deepEqual(rig.sleeps, []);
});

test('other policy values are validated before any transport call', async () => {
  const rig = createRig({ script: [] });
  const invalid = [
    { deadlineMs: 0, pattern: /deadlineMs must be a positive finite number/ },
    { deadlineMs: Infinity, pattern: /deadlineMs must be a positive finite number/ },
    { deadlineMs: '5000', pattern: /deadlineMs must be a positive finite number/ },
    { attemptTimeoutMs: 0, pattern: /attemptTimeoutMs must be a positive finite number/ },
    { connectTimeoutMs: -1, pattern: /connectTimeoutMs must be a positive finite number/ },
    { baseDelayMs: -1, pattern: /baseDelayMs must be a non-negative finite number/ },
    { maxDelayMs: Infinity, pattern: /maxDelayMs must be a non-negative finite number/ },
    { jitterMs: -1, pattern: /jitterMs must be a non-negative finite number/ },
  ];
  for (const { pattern, ...policy } of invalid) {
    await assert.rejects(
      rig.request({ policy: { deadlineMs: 5000, ...policy } }),
      pattern,
      JSON.stringify(policy),
    );
  }
  assert.equal(rig.calls.length, 0);
});

test('operation contract, request shape, and header errors fail before any transport call', async () => {
  const rig = createRig({ script: [] });
  const invalid = [
    { overrides: { operationContract: 'bogus' }, pattern: /unknown operationContract/ },
    { overrides: { operationContract: 'idempotency-key', idempotencyKey: null }, pattern: /requires a non-empty idempotencyKey/ },
    { overrides: { operationContract: 'idempotency-key', idempotencyKey: '   ' }, pattern: /requires a non-empty idempotencyKey/ },
    { overrides: { operationContract: 'idempotency-key', idempotencyKey: 42 }, pattern: /idempotencyKey must be a non-empty string/ },
    { overrides: { method: '' }, pattern: /method must be a non-empty string/ },
    { overrides: { url: '' }, pattern: /url must be a non-empty string/ },
    { overrides: { transport: null }, pattern: /transport must be a function/ },
    { overrides: { sleep: 42 }, pattern: /sleep must be a function/ },
    { overrides: { now: 42 }, pattern: /now must be a function/ },
    { overrides: { now: () => Number.NaN }, pattern: /now\(\) must return a finite number/ },
    { overrides: { signal: {} }, pattern: /signal must be an AbortSignal/ },
    { overrides: { headers: { Authorization: 42 } }, pattern: /header "Authorization" must have a string value/ },
    { overrides: { headers: 'nope' }, pattern: /headers must be a plain object or Headers instance/ },
    { overrides: { headers: { 'idempotency-key': 'other' } }, pattern: /conflicts with the idempotencyKey option/ },
  ];
  for (const { overrides, pattern } of invalid) {
    await assert.rejects(rig.request(overrides), pattern, JSON.stringify(overrides).slice(0, 80));
  }
  assert.equal(rig.calls.length, 0);
  assert.deepEqual(rig.sleeps, []);
});

test('a Headers instance is accepted for request headers', async () => {
  const rig = createRig({
    script: [{ status: 200 }],
    policy: { maxAttempts: 1, deadlineMs: 5000 },
  });
  const response = await rig.request({
    headers: new Headers({ Authorization: 'Bearer test-token', 'X-Trace': 'trace-1' }),
  });
  assert.equal(response.status, 200);
  // Headers.lowercase normalizes header names; the retry engine forwards the
  // normalized plain object and then adds the canonical Idempotency-Key.
  assert.equal(rig.calls[0].headers.authorization, 'Bearer test-token');
  assert.equal(rig.calls[0].headers['x-trace'], 'trace-1');
  // The contract adds Idempotency-Key alongside caller headers.
  assert.equal(rig.calls[0].headers['Idempotency-Key'], 'op-1');
});
