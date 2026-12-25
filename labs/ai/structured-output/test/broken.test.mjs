import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTokenizer } from '../src/tokenizer.mjs';
import { compileSchema, stateForPrefix } from '../src/grammar.mjs';
import {
  computeMask,
  assertMaskInvariants,
  checkPrefixClosure,
  isAccepting
} from '../src/mask.mjs';
import {
  maskFirstByteOnly,
  eosAlwaysAllowedMask,
  runUnboundedRepair,
  runEagerSideEffect,
  tokenStaysInTrie
} from '../src/broken.mjs';
import { decodeConstrained, makeTargetPolicy } from '../src/decoder.mjs';
import { validateOutput } from '../src/validate.mjs';
import { runRepairLadder, validationFromTerminal } from '../src/repair.mjs';

const schemas = JSON.parse(readFileSync(new URL('../fixtures/schemas.json', import.meta.url), 'utf8')).valid;
const semanticRules = JSON.parse(readFileSync(new URL('../fixtures/semantic-rules.json', import.meta.url), 'utf8'));
const base = getTokenizer('base');
const misaligned = getTokenizer('misaligned');

function validator(id) {
  return (text) => validateOutput({ schema: schemas[id], schemaId: id, text, semanticRules });
}

test('BROKEN first-byte-only mask fails prefix-closure on the misaligned vocabulary; the correct mask passes', () => {
  const artifact = compileSchema(schemas.status_ok, misaligned, { schemaId: 'status_ok' });
  const badId = misaligned.tokenToId.get('{"status":"x');
  const badToken = misaligned.tokens[badId];
  const correct = computeMask(artifact, artifact.root, misaligned);
  const broken = maskFirstByteOnly(artifact, artifact.root, misaligned);

  // The correct mask checks every byte of the token and rejects it.
  assert.ok(!correct.allowedIds.includes(badId));
  assert.deepEqual(checkPrefixClosure(artifact, artifact.root, correct.allowedIds, misaligned), []);
  assert.equal(tokenStaysInTrie(artifact, artifact.root, badToken), false);
  // The broken mask checks only the first byte ('{'), which is legal at the root, so it allows the token.
  assert.ok(broken.allowedIds.includes(badId), 'broken mask allows the illegal token');
  const violations = checkPrefixClosure(artifact, artifact.root, broken.allowedIds, misaligned);
  assert.ok(violations.some((violation) => violation.code === 'E_ALLOWED_TOKEN_LEAVES_TRIE' && violation.token === badToken));
  // Emitting it would leave the grammar trie entirely: `{"status":"x` is not a prefix of either valid string.
  assert.throws(() => stateForPrefix(artifact, '{"status":"x'), (error) => error.code === 'E_TRIE_WALK');
  // The same broken function also fails the exhaustive invariant check if it is treated as the mask implementation:
  // correct masks pass for both base and misaligned vocabularies.
  assert.equal(assertMaskInvariants(artifact, misaligned).ok, true);
  // The negative fixture genuinely breaks prefix-closure for this vocabulary.
  assert.ok(broken.allowedIds.length > correct.allowedIds.length);
});

test('BROKEN EOS-everywhere mask violates EOS-in-accepting-state at a non-accepting prefix', () => {
  const artifact = compileSchema(schemas.status_ok, base, { schemaId: 'status_ok' });
  const middle = stateForPrefix(artifact, '{"status":');
  assert.equal(isAccepting(artifact, middle), false);
  const correct = computeMask(artifact, middle, base);
  const broken = eosAlwaysAllowedMask(artifact, middle, base);
  assert.equal(correct.eosAllowed, false);
  assert.equal(correct.mask[base.eosId], 0);
  assert.equal(broken.eosAllowed, true);
  assert.equal(broken.mask[base.eosId], 1, 'broken mask lets EOS terminate a legal prefix');
  // Why it matters: `{"status":` is not JSON; a decoder using this mask could stop there and claim a terminal object.
  assert.throws(() => JSON.parse('{"status":'));
  // The accepting state is the only place EOS is legal in the correct mask.
  assert.equal(computeMask(artifact, stateForPrefix(artifact, '{"status":"ok"}'), base).eosAllowed, true);
  // Exhaustive audit of the correct mask still passes.
  assert.equal(assertMaskInvariants(artifact, base).ok, true);
});

test('BROKEN unbounded repair exceeds the repair budget; the correct ladder is bounded', async () => {
  const artifact = compileSchema(schemas.range, base, { schemaId: 'range' });
  const invalidTarget = '{"amount":22,"approved":true}';
  const validate = validator('range');
  const broken = runUnboundedRepair({
    artifact,
    tokenizer: base,
    schema: schemas.range,
    targets: [invalidTarget],
    validate,
    maxRepairsAllowed: 1,
    hardLimit: 6
  });
  assert.equal(broken.attempts.length, 6, 'broken loop keeps retrying up to the safety limit');
  assert.equal(broken.budgetRespected, false);
  assert.ok(broken.attempts.length > 1 + broken.maxRepairsAllowed);
  assert.ok(broken.attempts.every((attempt) => attempt.terminalStatus === 'invalid'));
  // The correct ladder on the same always-invalid target attempts only 2 times and falls back.
  let decodeCalls = 0;
  let fallbacks = 0;
  const correct = await runRepairLadder({
    request: { id: 'always-invalid', attempts: [{ target: invalidTarget }, { target: invalidTarget }] },
    maxRepairs: 1,
    decodeAttempt: async (spec) => {
      decodeCalls++;
      return decodeConstrained({ artifact, tokenizer: base, schema: schemas.range, policy: makeTargetPolicy(spec.target), validate });
    },
    fallback: () => fallbacks++
  });
  assert.equal(correct.outcome, 'fallback');
  assert.equal(correct.attempts.length, 2);
  assert.equal(decodeCalls, 2);
  assert.equal(fallbacks, 1);
});

test('BROKEN eager side effect commits before validation; the bounded ladder commits only after validation', async () => {
  const artifact = compileSchema(schemas.range, base, { schemaId: 'range' });
  const invalidTarget = '{"amount":22,"approved":true}';
  const validTarget = '{"amount":3,"approved":false}';
  const validate = validator('range');
  const decodeAttempt = async (spec) =>
    decodeConstrained({ artifact, tokenizer: base, schema: schemas.range, policy: makeTargetPolicy(spec.target), validate });
  const validateAttempt = (decoded) => validationFromTerminal(decoded);

  // Broken: commits the schema-valid, semantically-invalid object as soon as it parses.
  const brokenCommits = [];
  const broken = await runEagerSideEffect({
    request: { id: 'x', attempts: [{ target: invalidTarget }] },
    decodeAttempt,
    validateAttempt,
    commit: (value, context) => {
      brokenCommits.push({ value, context });
      return true;
    }
  });
  assert.equal(broken.commits, 1, 'broken code fired a side effect for an invalid object');
  assert.equal(broken.finalValid, false);
  assert.equal(broken.attempts[0].validationOk, false);
  assert.equal(brokenCommits[0].context.validationOk, false);
  assert.deepEqual(brokenCommits[0].value, { amount: 22, approved: true });
  assert.equal(validateOutput({ schema: schemas.range, schemaId: 'range', text: JSON.stringify(brokenCommits[0].value), semanticRules }).ok, false);

  // Correct with only the invalid attempt: fallback, zero commits.
  const safeCommits = [];
  let fallbacks = 0;
  const safeFallback = await runRepairLadder({
    request: { id: 'x', attempts: [{ target: invalidTarget }] },
    maxRepairs: 1,
    decodeAttempt,
    validateAttempt,
    commit: (value) => {
      safeCommits.push(value);
      return true;
    },
    fallback: () => fallbacks++
  });
  assert.equal(safeFallback.outcome, 'fallback');
  assert.equal(safeCommits.length, 0, 'no side effect before validation');
  assert.equal(fallbacks, 1);

  // Correct with a repair: exactly one commit, for the validated value, on the successful attempt.
  const repairedCommits = [];
  const repaired = await runRepairLadder({
    request: { id: 'x', attempts: [{ target: invalidTarget }, { target: validTarget }] },
    maxRepairs: 1,
    decodeAttempt,
    validateAttempt,
    commit: (value, context) => {
      repairedCommits.push({ value, attempt: context.attempt });
      return true;
    }
  });
  assert.equal(repaired.outcome, 'valid_after_repair');
  assert.deepEqual(repairedCommits, [{ value: { amount: 3, approved: false }, attempt: 2 }]);
  assert.equal(repaired.commitDone, true);
  // The broken eager path committed an object that failed validation; the correct path never did.
  assert.equal(broken.finalValid, false);
  assert.equal(repaired.finalValid, true);
});
