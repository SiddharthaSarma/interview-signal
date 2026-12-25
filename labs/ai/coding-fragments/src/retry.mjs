// Deadline-aware retry engine for content/ai-coding-interviews.md
// ("API Integration: Retries, Timeouts, Rate Limits, Structured Output").
//
// This module is the executable reference for the retry contracts; there is no
// real network code here. Tests inject a deterministic fake transport, clock,
// wall clock, sleep, and RNG. The chapter's Python/requests excerpt mirrors the
// same policy for an interview answer.
//
// Contract:
//   - one monotonic overall deadline, checked before every attempt and before
//     every backoff; no attempt starts after the deadline and no sleep crosses it
//   - per-attempt timeout budget = min(attemptTimeoutMs, remaining deadline);
//     the transport receives timeoutMs and connectTimeoutMs (and the caller's
//     AbortSignal). The transport is responsible for enforcing that budget on
//     the wire; a 2xx that arrives after the overall deadline is still rejected.
//   - bounded attempts: maxAttempts must be a positive integer; attempts never
//     exceed it, and the last failure is propagated
//   - capped exponential backoff + additive jitter: exp = min(cap, base*2**i),
//     delay = exp + rng*(min(jitter, cap-exp)); total delay <= cap
//   - Retry-After: delta-seconds or strict IMF-fixdate GMT date. Malformed or
//     unsupported values (including obsolete HTTP-date forms) are ignored and
//     the capped backoff is used instead; parsing never throws for bad header
//     input. A valid header is capped at maxDelayMs. The wait is the larger of
//     the header delay and our jittered backoff. If that wait does not fit in
//     the remaining deadline, we fail immediately with DeadlineExceededError.
//   - retryable responses: statuses 408, 429, 500, 502, 503, 504. Other statuses
//     (including 400/401/403/404 and 501/505) are not retried.
//   - retryable transport failures: injected TransientNetworkError or
//     AttemptTimeoutError (or an error with name "TimeoutError"). Other errors
//     propagate immediately.
//   - cancellation: a caller AbortSignal is checked before attempts, during the
//     transport call (the transport receives it), and during/after sleep.
//     Cancellation raises RetryCancelledError instead of scheduling another try.
//   - POST/PATCH are retried ONLY when the operation contract permits it:
//       operationContract: 'idempotency-key' + non-empty idempotencyKey
//           -> every attempt carries the same Idempotency-Key header
//       operationContract: 'read-only'
//           -> endpoint is documented as having no durable side effects
//       anything else (including the default) -> at most one attempt
//     HTTP-idempotent methods (GET, HEAD, PUT, DELETE, OPTIONS) may retry unless
//     the caller explicitly declares operationContract: 'non-idempotent'.
//     A bare idempotencyKey without the 'idempotency-key' contract is not enough.

import { performance } from 'node:perf_hooks';

export const DEFAULT_RETRY_POLICY = Object.freeze({
  maxAttempts: 5,
  deadlineMs: 65_000,
  connectTimeoutMs: 5_000,
  attemptTimeoutMs: 30_000,
  baseDelayMs: 500,
  maxDelayMs: 20_000,
  jitterMs: 1_000,
});

export const RETRYABLE_STATUS = Object.freeze(new Set([408, 429, 500, 502, 503, 504]));
export const IDEMPOTENT_METHODS = Object.freeze(new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']));
export const OPERATION_CONTRACTS = Object.freeze(['idempotency-key', 'read-only', 'non-idempotent']);

export class RetryConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RetryConfigError';
    this.code = 'RETRY_CONFIG';
  }
}

export class RetryCancelledError extends Error {
  constructor(message = 'retry cancelled', options = {}) {
    super(message, options);
    this.name = 'RetryCancelledError';
    this.code = 'RETRY_CANCELLED';
  }
}

export class DeadlineExceededError extends Error {
  constructor(message = 'retry deadline exhausted', options = {}) {
    super(message, options);
    this.name = 'DeadlineExceededError';
    this.code = 'DEADLINE_EXCEEDED';
  }
}

export class HttpStatusError extends Error {
  constructor(status, { retryable = false, message, ...options } = {}) {
    super(message ?? `HTTP ${status}`, options);
    this.name = 'HttpStatusError';
    this.code = 'HTTP_STATUS';
    this.status = status;
    this.retryable = retryable;
  }
}

export class TransientNetworkError extends Error {
  constructor(message = 'transient network failure', options = {}) {
    super(message, options);
    this.name = 'TransientNetworkError';
    this.code = 'TRANSIENT_NETWORK';
  }
}

export class AttemptTimeoutError extends Error {
  constructor(message = 'attempt timed out', options = {}) {
    super(message, options);
    this.name = 'AttemptTimeoutError';
    this.code = 'ATTEMPT_TIMEOUT';
  }
}

const IMF_FIXDATE_RE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/;

function defaultNow() {
  return performance.now();
}

function defaultSleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(cancelledFromSignal(signal));
  if (ms === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(cancelledFromSignal(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function cancelledFromSignal(signal, cause) {
  const reason = cause ?? signal?.reason;
  return new RetryCancelledError('operation cancelled', reason === undefined ? {} : { cause: reason });
}

function isAbortSignalLike(signal) {
  return signal !== null
    && typeof signal === 'object'
    && typeof signal.aborted === 'boolean'
    && typeof signal.addEventListener === 'function'
    && typeof signal.removeEventListener === 'function';
}

function validatePolicy(policy) {
  const integerAtLeastOne = ['maxAttempts'];
  const positiveFinite = ['deadlineMs', 'attemptTimeoutMs', 'connectTimeoutMs'];
  const nonNegativeFinite = ['baseDelayMs', 'maxDelayMs', 'jitterMs'];
  for (const key of integerAtLeastOne) {
    if (!Number.isInteger(policy[key]) || policy[key] < 1) {
      throw new RetryConfigError(`${key} must be a positive integer (got ${String(policy[key])})`);
    }
  }
  for (const key of positiveFinite) {
    if (typeof policy[key] !== 'number' || !Number.isFinite(policy[key]) || policy[key] <= 0) {
      throw new RetryConfigError(`${key} must be a positive finite number (got ${String(policy[key])})`);
    }
  }
  for (const key of nonNegativeFinite) {
    if (typeof policy[key] !== 'number' || !Number.isFinite(policy[key]) || policy[key] < 0) {
      throw new RetryConfigError(`${key} must be a non-negative finite number (got ${String(policy[key])})`);
    }
  }
}

/**
 * Decide whether a request may be retried under its operation contract and
 * compute the idempotency key header to send on every attempt.
 * @param {{ method?: string, operationContract?: string | null, idempotencyKey?: string | null }} [options]
 * @returns {{ canRetry: boolean, idempotencyKey: string | null }}
 */
export function resolveRetryContract({
  method = 'POST',
  operationContract = null,
  idempotencyKey = null,
} = {}) {
  if (typeof method !== 'string' || method.trim() === '') {
    throw new RetryConfigError('method must be a non-empty string');
  }
  const contract = operationContract ?? null;
  if (contract !== null && !OPERATION_CONTRACTS.includes(contract)) {
    throw new RetryConfigError(
      `unknown operationContract "${String(contract)}"; expected one of ${OPERATION_CONTRACTS.join(', ')}`,
    );
  }
  if (idempotencyKey !== null && typeof idempotencyKey !== 'string') {
    throw new RetryConfigError('idempotencyKey must be a non-empty string when provided');
  }
  const hasKey = typeof idempotencyKey === 'string' && idempotencyKey.trim().length > 0;

  if (contract === 'idempotency-key') {
    if (!hasKey) {
      throw new RetryConfigError('operationContract "idempotency-key" requires a non-empty idempotencyKey');
    }
    return { canRetry: true, idempotencyKey };
  }
  if (contract === 'non-idempotent') {
    return { canRetry: false, idempotencyKey: null };
  }
  if (contract === 'read-only') {
    return { canRetry: true, idempotencyKey: hasKey ? idempotencyKey : null };
  }
  // No explicit contract: fall back to HTTP method idempotency.
  const upper = method.toUpperCase();
  if (IDEMPOTENT_METHODS.has(upper)) {
    return { canRetry: true, idempotencyKey: hasKey ? idempotencyKey : null };
  }
  return { canRetry: false, idempotencyKey: null };
}

/**
 * Parse a Retry-After header safely.
 * Accepts delta-seconds (digits only) and strict IMF-fixdate GMT dates.
 * Returns a delay in milliseconds capped at maxDelayMs, or null for an absent,
 * malformed, or unsupported value. Never throws for bad header input.
 * @param {unknown} value raw header value
 * @param {{ nowMs?: number, maxDelayMs?: number }} [options]
 * @returns {number | null}
 */
export function parseRetryAfter(value, { nowMs = Date.now(), maxDelayMs = DEFAULT_RETRY_POLICY.maxDelayMs } = {}) {
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
    throw new RetryConfigError('nowMs must be a finite epoch-milliseconds value');
  }
  if (typeof maxDelayMs !== 'number' || !Number.isFinite(maxDelayMs) || maxDelayMs < 0) {
    throw new RetryConfigError('maxDelayMs must be a non-negative finite number');
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;

  if (/^\d+$/.test(text)) {
    const seconds = Number(text);
    // Very large digit strings are syntactically valid; cap rather than fail.
    return Number.isFinite(seconds) ? Math.min(seconds * 1000, maxDelayMs) : maxDelayMs;
  }

  if (!IMF_FIXDATE_RE.test(text)) return null;
  const parsedMs = Date.parse(text);
  if (!Number.isFinite(parsedMs)) return null;
  // Reject impossible dates and mismatched weekdays instead of trusting
  // Date.parse's lenient normalization. A true HTTP-date round-trips exactly.
  if (new Date(parsedMs).toUTCString() !== text) return null;
  return Math.min(Math.max(0, parsedMs - nowMs), maxDelayMs);
}

/**
 * Capped exponential backoff with additive jitter. Attempt index 0 is the wait
 * after the first failed attempt.
 *   exp = min(maxDelayMs, baseDelayMs * 2 ** attempt)
 *   delay = exp + rng() * min(jitterMs, maxDelayMs - exp)
 * @param {number} attempt
 * @param {{ rng?: () => number, baseDelayMs?: number, maxDelayMs?: number, jitterMs?: number }} [options]
 * @returns {number} delay in milliseconds
 */
export function backoffDelayMs(attempt, {
  rng = Math.random,
  baseDelayMs = DEFAULT_RETRY_POLICY.baseDelayMs,
  maxDelayMs = DEFAULT_RETRY_POLICY.maxDelayMs,
  jitterMs = DEFAULT_RETRY_POLICY.jitterMs,
} = {}) {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RetryConfigError(`attempt must be a non-negative integer (got ${String(attempt)})`);
  }
  for (const [name, value] of Object.entries({ baseDelayMs, maxDelayMs, jitterMs })) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new RetryConfigError(`${name} must be a non-negative finite number (got ${String(value)})`);
    }
  }
  if (typeof rng !== 'function') {
    throw new RetryConfigError('rng must be a function');
  }
  const exp = Math.min(maxDelayMs, baseDelayMs * (2 ** attempt));
  const room = Math.min(jitterMs, maxDelayMs - exp);
  const unit = Math.min(1, Math.max(0, Number(rng()) || 0));
  return exp + unit * room;
}

/**
 * Default classification of thrown transport errors. Anything else propagates
 * immediately, so a programming error is not retried.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isRetryableTransportError(error) {
  return error instanceof TransientNetworkError
    || error instanceof AttemptTimeoutError
    || (error !== null && typeof error === 'object' && error.name === 'TimeoutError');
}

function headerValue(headers, name) {
  if (headers === null || headers === undefined) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  if (typeof headers === 'object') {
    const target = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === target) return value;
    }
  }
  return null;
}

function normalizeHeaders(input) {
  if (input === null || input === undefined) return {};
  if (typeof input.entries === 'function') return Object.fromEntries(input.entries());
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new RetryConfigError('headers must be a plain object or Headers instance');
  }
  const output = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== 'string') {
      throw new RetryConfigError(`header "${key}" must have a string value`);
    }
    output[key] = value;
  }
  return output;
}

/**
 * Run a request with an overall deadline and bounded, idempotency-aware retries.
 *
 * @param {object} options
 * @param {'GET'|'POST'|'PATCH'|'PUT'|'DELETE'|string} [options.method]
 * @param {string} options.url
 * @param {Record<string, string> | Headers} [options.headers]
 * @param {unknown} [options.body]
 * @param {string | null} [options.idempotencyKey] one stable key per operation
 * @param {'idempotency-key'|'read-only'|'non-idempotent'|null} [options.operationContract]
 * @param {(request: object) => Promise<{status: number, headers?: Headers|object, body?: unknown}>} options.transport
 * @param {AbortSignal | null} [options.signal]
 * @param {Partial<typeof DEFAULT_RETRY_POLICY>} [options.policy]
 * @param {() => number} [options.now] monotonic milliseconds
 * @param {() => number} [options.wallNow] epoch milliseconds for HTTP-date parsing
 * @param {(ms: number, signal?: AbortSignal | null) => Promise<void>} [options.sleep]
 * @param {() => number} [options.rng]
 * @param {(error: unknown) => boolean} [options.isRetryableError]
 * @returns {Promise<object>} the successful response-like object
 */
export async function retryRequest({
  method = 'POST',
  url,
  headers = {},
  body,
  idempotencyKey = null,
  operationContract = null,
  transport,
  signal = null,
  policy: policyOverrides = {},
  now = defaultNow,
  wallNow = () => Date.now(),
  sleep = defaultSleep,
  rng = Math.random,
  isRetryableError = isRetryableTransportError,
} = {}) {
  if (typeof method !== 'string' || method.trim() === '') {
    throw new RetryConfigError('method must be a non-empty string');
  }
  if (typeof url !== 'string' || url.trim() === '') {
    throw new RetryConfigError('url must be a non-empty string');
  }
  if (typeof transport !== 'function') {
    throw new RetryConfigError('transport must be a function');
  }
  if (signal !== null && !isAbortSignalLike(signal)) {
    throw new RetryConfigError('signal must be an AbortSignal or null');
  }
  for (const [name, fn] of Object.entries({ now, wallNow, sleep, rng, isRetryableError })) {
    if (typeof fn !== 'function') throw new RetryConfigError(`${name} must be a function`);
  }

  const policy = { ...DEFAULT_RETRY_POLICY, ...policyOverrides };
  validatePolicy(policy);

  const contract = resolveRetryContract({ method, operationContract, idempotencyKey });
  const requestHeaders = normalizeHeaders(headers);
  if (contract.idempotencyKey !== null) {
    for (const existing of Object.keys(requestHeaders)) {
      if (existing.toLowerCase() === 'idempotency-key' && requestHeaders[existing] !== contract.idempotencyKey) {
        throw new RetryConfigError('Idempotency-Key header conflicts with the idempotencyKey option');
      }
    }
    requestHeaders['Idempotency-Key'] = contract.idempotencyKey;
  }

  const normalizedMethod = method.toUpperCase();
  const startedAt = now();
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) {
    throw new RetryConfigError('now() must return a finite number');
  }
  const deadlineAt = startedAt + policy.deadlineMs;
  let lastError = null;

  for (let attempt = 0; attempt < policy.maxAttempts; attempt += 1) {
    if (signal?.aborted) throw cancelledFromSignal(signal);

    const remaining = deadlineAt - now();
    if (remaining <= 0) {
      throw new DeadlineExceededError('deadline exhausted before the next attempt', lastError ? { cause: lastError } : {});
    }
    const timeoutMs = Math.min(policy.attemptTimeoutMs, remaining);
    const connectTimeoutMs = Math.min(policy.connectTimeoutMs, timeoutMs);

    let response;
    let retryAfterHeader = null;
    try {
      response = await transport({
        method: normalizedMethod,
        url,
        headers: { ...requestHeaders },
        body,
        timeoutMs,
        connectTimeoutMs,
        signal,
        attempt: attempt + 1,
      });
    } catch (error) {
      if (signal?.aborted) throw cancelledFromSignal(signal, error);
      if (!isRetryableError(error)) throw error;
      lastError = error;
    }

    if (response !== undefined) {
      if (!response || !Number.isInteger(response.status)) {
        throw new RetryConfigError('transport must resolve to a response-like object with an integer status');
      }
      if (response.status >= 200 && response.status < 300) {
        if (now() > deadlineAt) {
          throw new DeadlineExceededError('a successful response arrived after the overall deadline');
        }
        return response;
      }
      if (RETRYABLE_STATUS.has(response.status)) {
        lastError = new HttpStatusError(response.status, { retryable: true });
        retryAfterHeader = headerValue(response.headers, 'Retry-After');
      } else {
        throw new HttpStatusError(response.status, { retryable: false });
      }
    }

    // A non-retryable contract or the final attempt: propagate the failure.
    if (lastError === null) {
      throw new RetryConfigError('internal error: attempt failed without recording an error');
    }
    if (!contract.canRetry || attempt === policy.maxAttempts - 1) {
      throw lastError;
    }

    const backoffMs = backoffDelayMs(attempt, {
      rng,
      baseDelayMs: policy.baseDelayMs,
      maxDelayMs: policy.maxDelayMs,
      jitterMs: policy.jitterMs,
    });
    const retryAfterMs = retryAfterHeader === null
      ? null
      : parseRetryAfter(retryAfterHeader, { nowMs: wallNow(), maxDelayMs: policy.maxDelayMs });
    const delayMs = Math.min(policy.maxDelayMs, Math.max(backoffMs, retryAfterMs ?? 0));

    const remainingForRetry = deadlineAt - now();
    if (delayMs >= remainingForRetry) {
      throw new DeadlineExceededError(
        `backoff of ${Math.round(delayMs)}ms does not fit in the ${Math.max(0, Math.round(remainingForRetry))}ms remaining deadline`,
        { cause: lastError },
      );
    }

    try {
      await sleep(delayMs, signal);
    } catch (error) {
      if (signal?.aborted) throw cancelledFromSignal(signal, error);
      throw error;
    }
    if (signal?.aborted) throw cancelledFromSignal(signal);
  }

  throw lastError ?? new RetryConfigError('retry loop exited unexpectedly');
}
