import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTokenizer } from '../src/tokenizer.mjs';
import { compileSchema, stateForPrefix } from '../src/grammar.mjs';
import {
  computeMask,
  advanceState,
  applyToken,
  assertMaskInvariants,
  checkPrefixClosure,
  describeMask,
  isAccepting
} from '../src/mask.mjs';
import { HAND_STATES, HAND_SCHEMA_ID, HAND_TOKENIZER } from '../fixtures/hand-masks.mjs';

const schemas = JSON.parse(readFileSync(new URL('../fixtures/schemas.json', import.meta.url), 'utf8'));
const base = getTokenizer('base');
const hand = getTokenizer(HAND_TOKENIZER);

test('hand-checked mask fixture matches the implementation exactly (every token, every state)', () => {
  const artifact = compileSchema(schemas.valid[HAND_SCHEMA_ID], hand, { schemaId: HAND_SCHEMA_ID });
  assert.equal(artifact.languageCount, 2);
  for (const entry of HAND_STATES) {
    const stateId = stateForPrefix(artifact, entry.prefix);
    const { allowedIds, eosAllowed } = computeMask(artifact, stateId, hand);
    const allowedTokens = allowedIds.map((id) => hand.tokens[id]).sort();
    assert.deepEqual(allowedTokens, [...entry.allowed].sort(), `allowed tokens at prefix ${JSON.stringify(entry.prefix)}`);
    assert.equal(eosAllowed, entry.eos, `EOS at prefix ${JSON.stringify(entry.prefix)}`);
    assert.equal(isAccepting(artifact, stateId), entry.eos, `accepting flag at prefix ${JSON.stringify(entry.prefix)}`);
    // Every allowed token must actually walk the full trie; every disallowed token must leave it.
    for (const id of allowedIds) assert.notEqual(advanceState(artifact, stateId, hand.tokens[id]), null);
    for (const id of allowedIds) assert.equal(applyToken(artifact, stateId, id, hand), advanceState(artifact, stateId, hand.tokens[id]));
    // EOS is not a state transition.
    assert.equal(applyToken(artifact, stateId, hand.eosId, hand), null);
  }
});

test('prefix-closure and EOS invariants hold exhaustively for all valid schemas', () => {
  for (const [id, schema] of Object.entries(schemas.valid)) {
    const artifact = compileSchema(schema, base, { schemaId: id });
    const audit = assertMaskInvariants(artifact, base);
    assert.equal(audit.ok, true, `${id}: ${JSON.stringify(audit.violations.slice(0, 3))}`);
    assert.deepEqual(audit.violations, []);
    assert.equal(audit.statesChecked, artifact.nodes.length);
    assert.ok(audit.allowedChecks > 0);
    assert.equal(audit.eosChecks, artifact.nodes.length);
  }
  // Hand and misaligned vocabularies: correct masks still satisfy the invariants.
  for (const tokenizerName of [HAND_TOKENIZER, 'misaligned']) {
    const tokenizer = getTokenizer(tokenizerName);
    const artifact = compileSchema(schemas.valid.status_ok, tokenizer, { schemaId: 'status_ok' });
    const audit = assertMaskInvariants(artifact, tokenizer);
    assert.equal(audit.ok, true, `${tokenizerName}: ${JSON.stringify(audit.violations.slice(0, 3))}`);
  }
});

test('EOS is allowed only in accepting states; a middle prefix may not end', () => {
  const artifact = compileSchema(schemas.valid.status_ok, hand, { schemaId: 'status_ok' });
  const middle = stateForPrefix(artifact, '{"status":');
  assert.equal(computeMask(artifact, middle, hand).eosAllowed, false);
  assert.equal(computeMask(artifact, stateForPrefix(artifact, '{"status":"ok'), hand).eosAllowed, false);
  assert.equal(computeMask(artifact, stateForPrefix(artifact, '{"status":"ok"'), hand).eosAllowed, false);
  assert.equal(computeMask(artifact, stateForPrefix(artifact, '{"status":"ok"}'), hand).eosAllowed, true);
  assert.equal(computeMask(artifact, stateForPrefix(artifact, '{"status":"retry"}'), hand).eosAllowed, true);
  assert.equal(computeMask(artifact, stateForPrefix(artifact, '{"status":"ok"}'), hand).allowedIds.length, 0);
});

test('token alignment checks every byte, not just the first (misaligned vocabulary)', () => {
  const misaligned = getTokenizer('misaligned');
  const artifact = compileSchema(schemas.valid.status_ok, misaligned, { schemaId: 'status_ok' });
  const badTokenId = misaligned.tokenToId.get('{"status":"x');
  assert.ok(badTokenId !== undefined, 'fixture vocabulary contains the misaligned token');
  const badToken = misaligned.tokens[badTokenId];
  assert.equal(badToken[0], '{', 'first byte is legal at the root');
  // Correct mask: the full token path leaves the trie, so the token is rejected.
  const root = computeMask(artifact, artifact.root, misaligned);
  assert.ok(!root.allowedIds.includes(badTokenId), 'correct mask rejects a token whose later bytes are illegal');
  assert.equal(advanceState(artifact, artifact.root, badToken), null);
  assert.deepEqual(checkPrefixClosure(artifact, artifact.root, root.allowedIds, misaligned), []);
  // Legal multi-character tokens are still allowed: prefix alignment is not "single characters only".
  assert.ok(root.allowedIds.map((id) => misaligned.tokens[id]).includes('{"'));
});

test('base masks honor multi-character tokens that stay inside the trie', () => {
  const artifact = compileSchema(schemas.valid.status_ok, base, { schemaId: 'status_ok' });
  const rootAllowed = describeMask(artifact, artifact.root, base);
  assert.deepEqual(rootAllowed, ['{', '{"']);
  assert.ok(!rootAllowed.includes('"status"'), 'a token starting with a quote is illegal at the root');
  // At prefix `{"`, only a token beginning with `s` can stay in the language.
  assert.deepEqual(describeMask(artifact, stateForPrefix(artifact, '{"'), base), ['s']);
  // After the key text, the `":"` multi-token spans closing key quote + colon.
  assert.deepEqual(describeMask(artifact, stateForPrefix(artifact, '{"status'), base), ['"', '":"']);
  // After `"ok`, both the single closing quote and the `"}` multi-token are legal;
  // the multi-token closes the string and the object in one step.
  const afterOk = describeMask(artifact, stateForPrefix(artifact, '{"status":"ok'), base);
  assert.ok(afterOk.includes('"'));
  assert.ok(afterOk.includes('"}'));
  assert.deepEqual(describeMask(artifact, stateForPrefix(artifact, '{"status":"ok"'), base), ['}']);
});

test('mask sizes and EOS indexing match the vocabulary', () => {
  const artifact = compileSchema(schemas.valid.range, base, { schemaId: 'range' });
  const mask = computeMask(artifact, artifact.root, base);
  assert.equal(mask.mask.length, base.eosId + 1);
  assert.equal(mask.mask[base.eosId], 0);
  assert.equal(mask.mask.filter((bit) => bit === 1).length, mask.allowedIds.length);
  const terminal = stateForPrefix(artifact, '{"amount":5,"approved":true}');
  const terminalMask = computeMask(artifact, terminal, base);
  assert.equal(terminalMask.mask[base.eosId], 1);
  assert.equal(terminalMask.allowedIds.length, 0);
});
