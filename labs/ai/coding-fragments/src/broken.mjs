// DELIBERATELY BROKEN legacy fragments for the negative/diagnosis exercise.
// DO NOT import these into application code.
//
// Each function reproduces a defect that the chapter fixes; tests/broken.test.mjs
// asserts the bad behavior alongside the correct reference so a learner can see
// exactly what the old teaching code did:
//   - naiveConfusionMatrix: zip-style loop silently ignores unmatched labels
//   - naiveSoftmax: no validation; a fully masked (all -Infinity) row returns NaN
//   - naiveRetryAfter: Number()/float()-style parsing throws on HTTP-dates and
//     malformed headers and never caps the value
//   - naiveRetryPost: retries a non-idempotent POST with no deadline, no
//     cancellation, and an uncapped Retry-After
// Compare against src/metrics.mjs, src/softmax.mjs, and src/retry.mjs.

/** Rows=actual, columns=predicted; silently ignores unmatched elements. */
export function naiveConfusionMatrix(yTrue, yPred, nClasses) {
  const cm = Array.from({ length: nClasses }, () => new Array(nClasses).fill(0));
  const n = Math.min(yTrue.length, yPred.length);
  for (let i = 0; i < n; i += 1) {
    const actual = yTrue[i];
    const predicted = yPred[i];
    if (!(actual >= 0 && actual < nClasses && predicted >= 0 && predicted < nClasses)) {
      throw new RangeError('label out of range');
    }
    cm[actual][predicted] += 1;
  }
  return cm;
}

/** Stable-softmax teaching fragment without edge-case checks. */
export function naiveSoftmax(values) {
  const max = values.reduce((current, value) => Math.max(current, value), -Infinity);
  const exps = values.map((value) => Math.exp(value - max));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map((value) => value / sum);
}

/** float(header)-style Retry-After parsing: throws and does not cap. */
export function naiveRetryAfter(value) {
  if (String(value).trim() === '') {
    throw new Error('could not convert Retry-After: empty value');
  }
  const seconds = Number(value);
  if (Number.isNaN(seconds)) {
    throw new Error(`could not convert Retry-After: ${String(value)}`);
  }
  return Math.max(0, seconds);
}

function sleepValue(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Naive POST retry loop: no contract, deadline, cancellation, or header cap. */
export async function naiveRetryPost({
  transport,
  maxAttempts = 3,
  headers = {},
  sleep = sleepValue,
  rng = () => 0.5,
}) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response;
    try {
      response = await transport({ method: 'POST', headers: { ...headers }, attempt: attempt + 1 });
    } catch (error) {
      if (attempt === maxAttempts - 1) throw error;
      await sleep(Math.min(20_000, 500 * 2 ** attempt) + rng() * 1000);
      continue;
    }
    if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
      if (attempt === maxAttempts - 1) throw new Error(`HTTP ${response.status}`);
      const retryAfter = typeof response.headers?.get === 'function'
        ? response.headers.get('Retry-After')
        : null;
      let delayMs;
      if (retryAfter !== null && retryAfter !== undefined) {
        delayMs = naiveRetryAfter(retryAfter) * 1000; // throws on HTTP-date; uncapped
      } else {
        delayMs = Math.min(20_000, 500 * 2 ** attempt) + rng() * 1000;
      }
      await sleep(delayMs);
      continue;
    }
    if (response.status >= 200 && response.status < 300) return response;
    throw new Error(`HTTP ${response.status}`);
  }
  throw new Error('unreachable');
}
