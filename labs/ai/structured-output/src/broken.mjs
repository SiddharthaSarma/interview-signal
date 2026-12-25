// Deliberately broken variants (negative fixtures) for the structured-output lab.
// Each one violates an invariant the correct implementation enforces; tests
// assert that the broken variant fails the expected invariant. They are for
// diagnosis, not for use.
import { computeMask, advanceState } from './mask.mjs';
import { decodeConstrained, makeTargetPolicy } from './decoder.mjs';

/**
 * BROKEN MASK 1 — first-byte-only alignment.
 * Allows a token if its FIRST character has a child from the current state,
 * ignoring the rest of the token's bytes. With a vocabulary token like
 * `{"status":"x`, this allows an illegal prefix to be emitted even though the
 * full token leaves the language. Correct masks check every byte.
 */
export function maskFirstByteOnly(artifact, stateId, tokenizer) {
  const node = artifact.nodes[stateId];
  const allowedIds = [];
  const mask = new Uint8Array(tokenizer.eosId + 1);
  for (let id = 0; id < tokenizer.eosId; id++) {
    const token = tokenizer.tokens[id];
    if (token.length > 0 && node.children.has(token[0])) {
      allowedIds.push(id);
      mask[id] = 1;
    }
  }
  const eosAllowed = node.accepting;
  mask[tokenizer.eosId] = eosAllowed ? 1 : 0;
  return { stateId, allowedIds, eosAllowed, mask };
}

/**
 * BROKEN MASK 2 — EOS allowed everywhere.
 * Correct rule: EOS is allowed only in accepting states. Allowing EOS in a
 * non-accepting state turns a legal prefix such as `{"status":` into a
 * "completed" truncation.
 */
export function eosAlwaysAllowedMask(artifact, stateId, tokenizer) {
  const correct = computeMask(artifact, stateId, tokenizer);
  const mask = Uint8Array.from(correct.mask);
  mask[tokenizer.eosId] = 1;
  return { ...correct, eosAllowed: true, mask };
}

/**
 * BROKEN REPAIR — unbounded retries.
 * Ignores the repair budget and keeps trying targets (repeating the last one)
 * up to a safety `hardLimit` so the negative test terminates. A real unbounded
 * loop would keep going; the defect is attempts > 1 + maxRepairsAllowed.
 */
export function runUnboundedRepair({ artifact, tokenizer, schema, targets, validate, maxRepairsAllowed, hardLimit = 6 }) {
  const attempts = [];
  for (let index = 0; index < hardLimit; index++) {
    const target = targets[Math.min(index, targets.length - 1)];
    const decoded = decodeConstrained({
      artifact,
      tokenizer,
      schema,
      policy: makeTargetPolicy(target),
      maxTokens: 64,
      validate
    });
    attempts.push({ target, terminalStatus: decoded.terminal.status, validationOk: decoded.terminal.status === 'completed' });
    if (decoded.terminal.status === 'completed') break;
  }
  return { attempts, maxRepairsAllowed, budgetRespected: attempts.length <= 1 + maxRepairsAllowed, hardLimit };
}

/**
 * BROKEN COMMIT — eager side effect before validation.
 * Commits (records a side effect for) the first attempt as soon as its bytes
 * parse as JSON, even when schema/semantic validation failed or the terminal
 * status is not `completed`.
 */
export async function runEagerSideEffect({ request, decodeAttempt, validateAttempt, commit }) {
  const decoded = await decodeAttempt(request.attempts[0], 0, null);
  let parsed;
  try {
    parsed = JSON.parse(decoded.text);
  } catch {
    parsed = undefined;
  }
  const validation = validateAttempt
    ? await validateAttempt(decoded, 0, null)
    : { ok: decoded.terminal.status === 'completed', errors: decoded.terminal.errors ?? [] };
  let commits = 0;
  if (parsed !== undefined) {
    commits++;
    await commit(parsed, { attempt: 1, validationOk: validation.ok, terminalStatus: decoded.terminal.status });
  }
  return {
    commits,
    finalValid: validation.ok && decoded.terminal.status === 'completed',
    outcome: validation.ok && decoded.terminal.status === 'completed' ? 'valid' : 'incomplete',
    attempts: [{ terminalStatus: decoded.terminal.status, validationOk: validation.ok }]
  };
}

/**
 * BROKEN ALIGNMENT helper: walk a token from a state and report whether all of
 * its bytes stay inside the trie (used to show why first-byte-only is wrong).
 */
export function tokenStaysInTrie(artifact, stateId, tokenText) {
  return advanceState(artifact, stateId, tokenText) !== null;
}
