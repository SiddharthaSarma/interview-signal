// Bounded repair/fallback ladder and illustrative cost arithmetic.
//
// Repair is an application policy around the decoder. The ladder:
//   1. constrained attempt (attempt 1);
//   2. at most `maxRepairs` fresh attempts, each receiving the previous
//      validation error as feedback (no hidden chain-of-thought; the decoder
//      never "auto-closes" a truncated object);
//   3. fallback (deterministic extractor / abstain / human queue) — never a
//      silently accepted invalid object.
// A truncated (terminal `length`) or dropped (`incomplete`) attempt is invalid
// even if its accumulated bytes happen to parse: EOS was never reached in an
// accepting state. Only a terminal `completed` event with passing schema +
// semantic validation may commit a side effect.

/** Errors that a fresh bounded attempt may meaningfully repair. */
export function isRepairable(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return false;
  return errors.some((error) => error.repairable !== false);
}

export function formatFeedback(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return 'validation failed';
  return errors.map((error) => `${error.code} at ${error.path ?? '$'}: ${error.message}`).join('; ');
}

/**
 * Validation result derived from a decoder terminal event. The decoder only
 * emits `completed` after the supplied validator passed, so this is the
 * canonical mapping from terminal status to repair/fallback decisions.
 */
export function validationFromTerminal(decoded) {
  const terminal = decoded.terminal;
  if (terminal.status === 'completed' && terminal.validated === true) {
    return { ok: true, value: terminal.value, errors: [] };
  }
  const errors = terminal.errors?.length
    ? terminal.errors
    : [{ code: 'E_ATTEMPT', path: '$', message: `attempt ended with terminal status "${terminal.status}"`, repairable: terminal.status !== 'error' }];
  return { ok: false, value: undefined, errors };
}

function recordAttempt(attemptIndex, decoded, validation, feedbackUsed) {
  return {
    attempt: attemptIndex + 1,
    terminalStatus: decoded.terminal.status,
    finishReason: decoded.terminal.finishReason,
    terminalFinal: decoded.terminal.final === true,
    validationOk: validation.ok,
    errorCodes: (validation.errors ?? []).map((error) => error.code),
    feedbackUsed,
    text: decoded.text,
    tokenCount: Array.isArray(decoded.tokens) ? decoded.tokens.length : 0
  };
}

/**
 * Run attempt 1 plus at most `maxRepairs` repair attempts, then fall back.
 * @param {object} options
 * @param {{id?:string, attempts:Array<object>}} options.request scripted attempt descriptors
 * @param {number} [options.maxRepairs=1]
 * @param {(spec:object, attemptIndex:number, feedback:string|null)=>Promise<object>|object} options.decodeAttempt
 * @param {(decoded:object, attemptIndex:number, feedback:string|null)=>object} [options.validateAttempt]
 * @param {(value:unknown, context:object)=>Promise<boolean|void>|boolean|void} [options.commit]
 * @param {(request:object, errors:Array, attempts:Array)=>void} [options.fallback]
 * @returns {Promise<{outcome:string, attempts:Array, commitDone:boolean, finalValid:boolean,
 *   repaired:boolean, fallback:boolean, value?:unknown, errors?:Array}>}
 */
export async function runRepairLadder({
  request,
  maxRepairs = 1,
  decodeAttempt,
  validateAttempt,
  commit,
  fallback
}) {
  if (!Number.isInteger(maxRepairs) || maxRepairs < 0) throw new Error('maxRepairs must be a non-negative integer');
  if (typeof decodeAttempt !== 'function') throw new Error('decodeAttempt is required');
  const specs = Array.isArray(request.attempts) ? request.attempts : [];
  const attempts = [];
  let feedback = null;
  let lastErrors = [];
  const maxAttempts = 1 + maxRepairs;

  for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex++) {
    const spec = specs[attemptIndex];
    if (spec === undefined) break; // no further scripted attempt: bounded fallback
    const decoded = await decodeAttempt(spec, attemptIndex, feedback);
    const validation = validateAttempt
      ? await validateAttempt(decoded, attemptIndex, feedback)
      : validationFromTerminal(decoded);
    attempts.push(recordAttempt(attemptIndex, decoded, validation, feedback));
    if (validation.ok) {
      if (decoded.terminal.status !== 'completed' || decoded.terminal.final !== true) {
        throw new Error('E_LADDER_CONTRACT: validator accepted a non-completed/non-final attempt');
      }
      const commitDone = commit ? (await commit(validation.value, { request, attempt: attemptIndex + 1 })) !== false : false;
      return {
        outcome: attemptIndex === 0 ? 'valid' : 'valid_after_repair',
        attempts,
        commitDone: Boolean(commitDone),
        finalValid: true,
        repaired: attemptIndex > 0,
        fallback: false,
        value: validation.value
      };
    }
    lastErrors = validation.errors ?? [];
    feedback = formatFeedback(lastErrors);
    if (!isRepairable(lastErrors)) break; // non-repairable failure: fall back immediately
  }

  if (fallback) await fallback(request, lastErrors, attempts);
  return {
    outcome: 'fallback',
    attempts,
    commitDone: false,
    finalValid: false,
    repaired: attempts.length > 1,
    fallback: true,
    errors: lastErrors
  };
}

// --- illustrative cost arithmetic (chapter "Bounded repair and fallback cost")
// These are worked-arithmetic helpers, not measurements. C is the cost of one
// full attempt in any consistent unit (e.g., simulated cost units or dollars);
// q is the first-pass failure rate and s is the repair success rate given a
// first-pass failure. The chapter's table uses q=2%/10%/25%; tests pin q=10%,
// s=70%, C=100 units and the two-repair sensitivity case.
export function oneRepairArithmetic({ q, s, C = 1 }) {
  const expectedAttempts = 1 + q;
  const finalSuccess = (1 - q) + q * s;
  const fallbackRate = q * (1 - s);
  const costPerValid = (C * expectedAttempts) / finalSuccess;
  return {
    q,
    s,
    C,
    expectedAttempts,
    finalSuccess,
    fallbackRate,
    costPerValid,
    costMultiplier: expectedAttempts / finalSuccess
  };
}

export function twoRepairArithmetic({ q, s1, s2, C = 1 }) {
  const expectedAttempts = 1 + q + q * (1 - s1);
  const finalSuccess = (1 - q) + q * s1 + q * (1 - s1) * s2;
  const fallbackRate = q * (1 - s1) * (1 - s2);
  const costPerValid = (C * expectedAttempts) / finalSuccess;
  return {
    q,
    s1,
    s2,
    C,
    expectedAttempts,
    finalSuccess,
    fallbackRate,
    costPerValid,
    costMultiplier: expectedAttempts / finalSuccess
  };
}
