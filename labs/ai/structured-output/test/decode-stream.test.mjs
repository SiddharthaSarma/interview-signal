import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTokenizer } from '../src/tokenizer.mjs';
import { compileSchema, stateForPrefix } from '../src/grammar.mjs';
import { computeMask, applyToken, advanceState } from '../src/mask.mjs';
import {
  decodeConstrained,
  makeTargetPolicy,
  makeSeededPolicy,
  mulberry32
} from '../src/decoder.mjs';
import { completedTopLevelFields } from '../src/streaming.mjs';
import { validateOutput, validateStructure } from '../src/validate.mjs';

const schemas = JSON.parse(readFileSync(new URL('../fixtures/schemas.json', import.meta.url), 'utf8')).valid;
const semanticRules = JSON.parse(readFileSync(new URL('../fixtures/semantic-rules.json', import.meta.url), 'utf8'));
const tokenizer = getTokenizer('base');
const artifacts = Object.fromEntries(
  Object.entries(schemas).map(([id, schema]) => [id, compileSchema(schema, tokenizer, { schemaId: id })])
);

function semanticValidator(schemaId) {
  return (text) => validateOutput({ schema: schemas[schemaId], schemaId, text, semanticRules });
}

function assertMaskedTrace(decoded, artifact) {
  let state = artifact.root;
  for (const tokenId of decoded.tokens) {
    const { allowedIds } = computeMask(artifact, state, tokenizer);
    assert.ok(allowedIds.includes(tokenId), `token ${JSON.stringify(tokenizer.tokens[tokenId])} must be allowed by the mask`);
    state = applyToken(artifact, state, tokenId, tokenizer);
    assert.notEqual(state, null);
  }
  assert.equal(artifact.nodes[state].accepting, true, 'a completed trace ends in an accepting state');
}

function assertStreamInvariants(decoded) {
  const events = decoded.events;
  assert.ok(events.length >= 2);
  assert.equal(events[events.length - 1], decoded.terminal, 'terminal event is last');
  for (let i = 1; i < events.length; i++) assert.equal(events[i].seq, events[i - 1].seq + 1, 'seq is monotonic +1');
  assert.equal(events[0].seq, 0);
  const terminals = events.filter((event) => event.kind === 'terminal');
  assert.equal(terminals.length, 1, 'exactly one terminal event');
  for (const event of events) {
    if (event.kind === 'delta' || event.kind === 'field_complete') {
      assert.equal(event.final, false, 'partial events are never final');
      assert.equal(event.provisional, true);
    }
    if (event.kind === 'field_complete') {
      assert.equal(event.hint, true);
      assert.equal(event.terminal, undefined);
    }
    if (event.final === true) {
      assert.equal(event.kind, 'terminal');
      assert.equal(event.status, 'completed');
      assert.equal(event.validated, true);
    }
  }
  const deltas = events.filter((event) => event.kind === 'delta');
  assert.equal(deltas.length, decoded.tokens.length);
  let acc = '';
  for (const delta of deltas) {
    acc += delta.token;
    assert.equal(delta.text, acc);
  }
  assert.equal(acc, decoded.text);
  assert.equal(decoded.terminal.text, decoded.text);
  assert.equal(decoded.terminal.tokenCount, decoded.tokens.length);
}

test('target policy produces a deterministic masked trace; only the terminal completed event is final', () => {
  let validateCalls = 0;
  const target = '{"status":"ok"}';
  const decoded = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy(target),
    validate: (text) => {
      validateCalls++;
      assert.equal(text, target, 'validator runs on the complete accumulated text');
      return semanticValidator('status_ok')(text);
    }
  });
  assert.equal(validateCalls, 1);
  assert.deepEqual(
    decoded.tokens.map((id) => tokenizer.tokens[id]),
    ['{"', 's', 't', 'a', 't', 'u', 's', '":"', 'o', 'k', '"}']
  );
  assert.equal(decoded.text, target);
  assert.equal(decoded.tokens.length, 11);
  assert.equal(decoded.terminal.status, 'completed');
  assert.equal(decoded.terminal.finishReason, 'eos');
  assert.equal(decoded.terminal.final, true);
  assert.equal(decoded.terminal.validated, true);
  assert.deepEqual(decoded.terminal.value, { status: 'ok' });
  assert.deepEqual(decoded.terminal.errors, []);
  assertMaskedTrace(decoded, artifacts.status_ok);
  assertStreamInvariants(decoded);
  const hints = decoded.events.filter((event) => event.kind === 'field_complete');
  assert.deepEqual(hints.map((event) => event.field), ['status']);
  assert.equal(hints[0].text, target);
});

test('a number field is not field-complete until a delimiter arrives (1 may become 12)', () => {
  assert.deepEqual(completedTopLevelFields('{"amount":1', schemas.range), []);
  assert.deepEqual(completedTopLevelFields('{"amount":12', schemas.range), []);
  assert.deepEqual(completedTopLevelFields('{"amount":12,', schemas.range), ['amount']);
  assert.deepEqual(completedTopLevelFields('{"amount":12,"approved":true', schemas.range), ['amount']);
  assert.deepEqual(completedTopLevelFields('{"amount":12,"approved":true}', schemas.range), ['amount', 'approved']);
  // A closed string value is complete at its closing quote, but never final.
  assert.deepEqual(completedTopLevelFields('{"status":"ok"', schemas.status_ok), ['status']);
  assert.deepEqual(completedTopLevelFields('{"status":"ok"}', schemas.status_ok), ['status']);

  const target = '{"amount":12,"approved":false}';
  const decoded = decodeConstrained({
    artifact: artifacts.range,
    tokenizer,
    schema: schemas.range,
    policy: makeTargetPolicy(target),
    validate: semanticValidator('range')
  });
  assert.equal(decoded.terminal.status, 'completed');
  assert.equal(decoded.text, target);
  assertMaskedTrace(decoded, artifacts.range);
  assertStreamInvariants(decoded);
  const hints = decoded.events.filter((event) => event.kind === 'field_complete');
  assert.deepEqual(hints.map((event) => event.field), ['amount', 'approved']);
  const amountHint = hints[0];
  assert.equal(amountHint.text, '{"amount":12,');
  assert.ok(!/^\{"amount":\d+$/.test(amountHint.text), 'number was not declared complete before a delimiter');
  // The stream contains a prefix where the number could still grow: `{"amount":1`.
  assert.ok(decoded.events.some((event) => event.kind === 'delta' && event.text === '{"amount":1'));
  for (const hint of hints) {
    assert.equal(hint.final, false);
    assert.equal(hint.provisional, true);
  }
});

test('maxTokens cut emits terminal length (incomplete), never completed — even when the bytes parse', () => {
  const target = '{"status":"ok"}';
  const full = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy(target),
    validate: semanticValidator('status_ok')
  });
  assert.equal(full.terminal.status, 'completed');
  let validateCalls = 0;
  const cut = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy(target),
    maxTokens: full.tokens.length,
    validate: (text) => {
      validateCalls++;
      return semanticValidator('status_ok')(text);
    }
  });
  assert.equal(validateCalls, 0, 'validator is not called without EOS in an accepting state');
  assert.equal(cut.tokens.length, full.tokens.length);
  assert.equal(cut.text, target, 'the accumulated bytes happen to form a valid object');
  assert.equal(validateOutput({ schema: schemas.status_ok, schemaId: 'status_ok', text: cut.text, semanticRules }).ok, true);
  assert.equal(cut.terminal.status, 'length');
  assert.equal(cut.terminal.finishReason, 'length');
  assert.equal(cut.terminal.final, false);
  assert.equal(cut.terminal.validated, false);
  assert.ok(cut.terminal.errors.some((error) => error.code === 'E_TRUNCATED'));
  assertStreamInvariants(cut);
  assert.equal(cut.events.filter((event) => event.final === true).length, 0, 'no event may be final after truncation');
  // A mid-object cut is the usual case: no hint and invalid JSON.
  const mid = decodeConstrained({
    artifact: artifacts.range,
    tokenizer,
    schema: schemas.range,
    policy: makeTargetPolicy('{"amount":12,"approved":false}'),
    maxTokens: 3
  });
  assert.equal(mid.terminal.status, 'length');
  assert.equal(mid.terminal.final, false);
  assert.throws(() => JSON.parse(mid.text));
});

test('transport drop and client cancellation emit non-final terminal statuses', () => {
  const dropped = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy('{"status":"ok"}'),
    dropAfterTokens: 3,
    validate: semanticValidator('status_ok')
  });
  assert.equal(dropped.tokens.length, 3);
  assert.equal(dropped.text, '{"st');
  assert.equal(dropped.terminal.status, 'incomplete');
  assert.equal(dropped.terminal.finishReason, 'transport_drop');
  assert.equal(dropped.terminal.final, false);
  assert.equal(dropped.events.filter((event) => event.final === true).length, 0);
  assertStreamInvariants(dropped);

  const controller = new AbortController();
  let picks = 0;
  const basePolicy = makeTargetPolicy('{"status":"ok"}');
  const abortingPolicy = {
    name: 'abort-after-2',
    pick(context) {
      const id = basePolicy.pick(context);
      picks++;
      if (picks === 2) controller.abort();
      return id;
    }
  };
  const cancelled = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: abortingPolicy,
    signal: controller.signal,
    validate: semanticValidator('status_ok')
  });
  assert.equal(cancelled.tokens.length, 2);
  assert.equal(cancelled.terminal.status, 'cancelled');
  assert.equal(cancelled.terminal.final, false);
  assert.ok(cancelled.terminal.errors.some((error) => error.code === 'E_CANCELLED'));
  assert.equal(cancelled.events.filter((event) => event.final === true).length, 0);

  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  const none = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy('{"status":"ok"}'),
    signal: alreadyAborted.signal
  });
  assert.equal(none.tokens.length, 0);
  assert.equal(none.terminal.status, 'cancelled');
});

test('invalid semantic output terminates invalid (EOS reached, not completed) and carries validation errors', () => {
  const target = '{"amount":22,"approved":true}';
  const decoded = decodeConstrained({
    artifact: artifacts.range,
    tokenizer,
    schema: schemas.range,
    policy: makeTargetPolicy(target),
    validate: semanticValidator('range')
  });
  assert.equal(decoded.text, target);
  assert.equal(decoded.terminal.status, 'invalid');
  assert.equal(decoded.terminal.finishReason, 'eos');
  assert.equal(decoded.terminal.final, false);
  assert.equal(decoded.terminal.validated, false);
  assert.ok(decoded.terminal.errors.some((error) => error.code === 'E_SEMANTIC_APPROVAL'));
  assert.equal(decoded.events.filter((event) => event.final === true).length, 0);
  assertStreamInvariants(decoded);
  // The constrained path did its job: the bytes are schema-valid JSON. Semantics are the app's job.
  assert.deepEqual(validateStructure(schemas.range, JSON.parse(target)), []);
  assert.equal(validateOutput({ schema: schemas.range, schemaId: 'range', text: target, semanticRules }).ok, false);
});

test('target policy reports E_TARGET_STUCK when the target is not in the schema language', () => {
  const decoded = decodeConstrained({
    artifact: artifacts.status_ok,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy('{"status":"nope"}'),
    validate: semanticValidator('status_ok')
  });
  assert.equal(decoded.terminal.status, 'error');
  assert.equal(decoded.terminal.reason, 'E_TARGET_STUCK');
  assert.equal(decoded.terminal.final, false);
  assert.equal(decoded.events.filter((event) => event.final === true).length, 0);
});

test('seeded sampler: every completed output validates; deterministic for a fixed seed', () => {
  const structuralOnly = (schema, schemaId) => (text) => {
    let value;
    try {
      value = JSON.parse(text);
    } catch (error) {
      return { ok: false, value: undefined, errors: [{ code: 'E_PARSE', path: '$', message: error.message, repairable: true }] };
    }
    const errors = validateStructure(schema, value);
    return { ok: errors.length === 0, value, errors };
  };
  let completed = 0;
  for (const [id, schema] of Object.entries(schemas)) {
    for (let seed = 1; seed <= 8; seed++) {
      const options = {
        artifact: artifacts[id],
        tokenizer,
        schema,
        policy: makeSeededPolicy(seed),
        maxTokens: 128,
        validate: structuralOnly(schema, id)
      };
      const run = decodeConstrained(options);
      assert.equal(run.terminal.status, 'completed', `${id} seed=${seed}: ${JSON.stringify(run.terminal.errors)}`);
      assert.equal(run.terminal.final, true);
      assert.equal(run.terminal.validated, true);
      assertMaskedTrace(run, artifacts[id]);
      assertStreamInvariants(run);
      const parsed = JSON.parse(run.text);
      assert.deepEqual(validateStructure(schema, parsed), [], `${id} seed=${seed}: structural validation`);
      assert.deepEqual(parsed, run.terminal.value);
      // Same seed => identical token trace and events.
      const again = decodeConstrained({ ...options, policy: makeSeededPolicy(seed) });
      assert.deepEqual(again.tokens, run.tokens, `${id} seed=${seed}: deterministic tokens`);
      assert.deepEqual(again.events, run.events, `${id} seed=${seed}: deterministic events`);
      completed++;
    }
  }
  assert.equal(completed, Object.keys(schemas).length * 8);

  // With semantic validation enabled, a completed output is always semantically valid;
  // a schema-valid but semantically-rejected object is terminal `invalid`, not `completed`.
  let semanticCompleted = 0;
  let semanticInvalid = 0;
  for (const [id, schema] of Object.entries(schemas)) {
    for (let seed = 1; seed <= 8; seed++) {
      const run = decodeConstrained({
        artifact: artifacts[id],
        tokenizer,
        schema,
        policy: makeSeededPolicy(seed),
        maxTokens: 128,
        validate: semanticValidator(id)
      });
      assert.ok(['completed', 'invalid'].includes(run.terminal.status), `${id} seed=${seed}: ${run.terminal.status}`);
      if (run.terminal.status === 'completed') {
        semanticCompleted++;
        const check = validateOutput({ schema, schemaId: id, text: run.text, semanticRules });
        assert.equal(check.ok, true);
        assert.equal(run.terminal.final, true);
      } else {
        semanticInvalid++;
        assert.equal(run.terminal.final, false);
        assert.ok(run.terminal.errors.length > 0);
      }
    }
  }
  assert.ok(semanticCompleted > 0);
  assert.ok(semanticInvalid > 0, 'semantic rules reject some schema-valid outputs');
});

test('PRNG is deterministic and EOS is never selected outside an accepting state', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  const artifact = artifacts.status_ok;
  const policy = makeSeededPolicy(7);
  for (let i = 0; i < 20; i++) {
    const state = stateForPrefix(artifact, i % 2 === 0 ? '{"status":"ok' : '{"status":');
    const { allowedIds, eosAllowed } = computeMask(artifact, state, tokenizer);
    const picked = policy.pick({ allowedIds, eosAllowed, tokenizer });
    if (picked === tokenizer.eosId) assert.equal(eosAllowed, true);
    else assert.ok(allowedIds.includes(picked));
  }
  // advanceState sanity: a token that walks a legal prefix does not leave the trie.
  assert.notEqual(advanceState(artifact, artifact.root, '{"'), null);
  assert.equal(advanceState(artifact, artifact.root, '}'), null);
});
