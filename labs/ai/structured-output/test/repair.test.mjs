import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTokenizer } from '../src/tokenizer.mjs';
import { compileSchema } from '../src/grammar.mjs';
import { decodeConstrained, makeTargetPolicy } from '../src/decoder.mjs';
import { validateOutput } from '../src/validate.mjs';
import {
  oneRepairArithmetic,
  twoRepairArithmetic,
  runRepairLadder,
  validationFromTerminal,
  isRepairable,
  formatFeedback
} from '../src/repair.mjs';

const schemas = JSON.parse(readFileSync(new URL('../fixtures/schemas.json', import.meta.url), 'utf8')).valid;
const semanticRules = JSON.parse(readFileSync(new URL('../fixtures/semantic-rules.json', import.meta.url), 'utf8'));
const tokenizer = getTokenizer('base');
const statusArtifact = compileSchema(schemas.status_ok, tokenizer, { schemaId: 'status_ok' });
const rangeArtifact = compileSchema(schemas.range, tokenizer, { schemaId: 'range' });

function validator(id) {
  return (text) => validateOutput({ schema: schemas[id], schemaId: id, text, semanticRules });
}

const invalid = (code) => ({
  tokens: [0],
  text: '{"x":1}',
  terminal: {
    status: 'invalid',
    finishReason: 'eos',
    final: false,
    validated: false,
    errors: [{ code: code ?? 'E_SEMANTIC_APPROVAL', path: '$', message: 'failed validation', repairable: true }]
  }
});

const completed = (value) => ({
  tokens: [1],
  text: JSON.stringify(value),
  terminal: {
    status: 'completed',
    finishReason: 'eos',
    final: true,
    validated: true,
    value,
    errors: []
  }
});

const truncated = (text = '{"status":"ok"}') => ({
  tokens: [2],
  text,
  terminal: {
    status: 'length',
    finishReason: 'length',
    final: false,
    validated: false,
    errors: [{ code: 'E_TRUNCATED', path: '$', message: 'max tokens reached', repairable: true }]
  }
});

test('one-repair cost arithmetic reproduces the chapter table (illustrative q, s, C — not measurements)', () => {
  const rows = [
    { q: 0.02, s: 0.9, expectedMultiplier: 1.02 },
    { q: 0.1, s: 0.7, expectedMultiplier: 1.13 },
    { q: 0.25, s: 0.5, expectedMultiplier: 1.43 }
  ];
  for (const { q, s, expectedMultiplier } of rows) {
    const result = oneRepairArithmetic({ q, s, C: 100 });
    assert.ok(Math.abs(result.expectedAttempts - (1 + q)) < 1e-12);
    assert.ok(Math.abs(result.finalSuccess - ((1 - q) + q * s)) < 1e-12);
    assert.ok(Math.abs(result.fallbackRate - q * (1 - s)) < 1e-12);
    assert.ok(Math.abs(result.costPerValid - (100 * (1 + q)) / ((1 - q) + q * s)) < 1e-9);
    const rounded = Number(result.costMultiplier.toFixed(2));
    assert.equal(rounded, expectedMultiplier, `q=${q} s=${s} multiplier`);
    // Adding C to each attempt: expected cost per valid object = C * (1+q) / ((1-q)+q*s).
    assert.ok(Math.abs(result.costPerValid - 100 * result.costMultiplier) < 1e-9);
  }
  // q=10%, s=70%, C=100: 110 / 0.97 = 113.402... units => 1.134x; fallback 3%.
  const q10 = oneRepairArithmetic({ q: 0.1, s: 0.7, C: 100 });
  assert.ok(Math.abs(q10.finalSuccess - 0.97) < 1e-12);
  assert.ok(Math.abs(q10.fallbackRate - 0.03) < 1e-12);
  assert.ok(Math.abs(q10.costPerValid - 113.4020618556701) < 1e-9);
});

test('two-repair sensitivity matches the chapter: fallback 1.5%, attempts 1.13, cost per valid ~1.15x', () => {
  const result = twoRepairArithmetic({ q: 0.1, s1: 0.7, s2: 0.5, C: 100 });
  assert.ok(Math.abs(result.expectedAttempts - 1.13) < 1e-12);
  assert.ok(Math.abs(result.finalSuccess - 0.985) < 1e-12);
  assert.ok(Math.abs(result.fallbackRate - 0.015) < 1e-12);
  assert.ok(Math.abs(result.costPerValid - (100 * 1.13) / 0.985) < 1e-9);
  assert.equal(Number(result.costMultiplier.toFixed(2)), 1.15);
  // Compared with one repair: lower fallback, more expected attempts, higher tail cost.
  const one = oneRepairArithmetic({ q: 0.1, s: 0.7, C: 100 });
  assert.ok(result.fallbackRate < one.fallbackRate);
  assert.ok(result.expectedAttempts > one.expectedAttempts);
  assert.ok(result.costMultiplier > one.costMultiplier);
});

test('bounded ladder: success on attempt 1 does not repair; success on repair feeds back the error', async () => {
  const calls = [];
  const commits = [];
  let fallbacks = 0;
  const decodeAttempt = async (spec, index, feedback) => {
    calls.push({ index, feedback });
    return index === 0 ? invalid('E_SEMANTIC_APPROVAL') : completed({ amount: 3, approved: false });
  };
  const result = await runRepairLadder({
    request: { id: 'r', attempts: [{}, {}] },
    maxRepairs: 1,
    decodeAttempt,
    commit: (value, context) => {
      commits.push({ value, attempt: context.attempt });
      return true;
    },
    fallback: () => fallbacks++
  });
  assert.equal(result.outcome, 'valid_after_repair');
  assert.equal(result.finalValid, true);
  assert.equal(result.repaired, true);
  assert.equal(result.commitDone, true);
  assert.equal(result.attempts.length, 2);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].feedback, null);
  assert.ok(calls[1].feedback.includes('E_SEMANTIC_APPROVAL'));
  assert.equal(result.attempts[0].validationOk, false);
  assert.equal(result.attempts[0].terminalFinal, false);
  assert.equal(result.attempts[1].validationOk, true);
  assert.equal(calls[1].feedback, result.attempts[1].feedbackUsed);
  assert.deepEqual(commits, [{ value: { amount: 3, approved: false }, attempt: 2 }]);
  assert.equal(fallbacks, 0);

  let firstAttemptCommitted = 0;
  const first = await runRepairLadder({
    request: { id: 'r', attempts: [{}, {}] },
    maxRepairs: 1,
    decodeAttempt: async (spec, index) => {
      calls.push({ index });
      return completed({ ok: true });
    },
    commit: () => {
      firstAttemptCommitted++;
      return true;
    }
  });
  assert.equal(first.outcome, 'valid');
  assert.equal(first.repaired, false);
  assert.equal(first.attempts.length, 1);
  assert.equal(firstAttemptCommitted, 1);
});

test('bounded ladder: attempts never exceed 1 + maxRepairs; exhausted budget falls back with zero commits', async () => {
  let calls = 0;
  const commits = [];
  const fallbackCalls = [];
  const result = await runRepairLadder({
    request: { id: 'r', attempts: [{}, {}, {}] }, // a third attempt exists, but budget must cap at 2
    maxRepairs: 1,
    decodeAttempt: async () => {
      calls++;
      return invalid('E_SEMANTIC_APPROVAL');
    },
    commit: (value) => {
      commits.push(value);
      return true;
    },
    fallback: (request, errors, attempts) => fallbackCalls.push({ id: request.id, errors, attempts: attempts.length })
  });
  assert.equal(result.outcome, 'fallback');
  assert.equal(result.finalValid, false);
  assert.equal(result.fallback, true);
  assert.equal(result.commitDone, false);
  assert.equal(calls, 2, 'attempt 1 + at most maxRepairs=1; third scripted attempt unused');
  assert.equal(result.attempts.length, 2);
  assert.deepEqual(commits, [], 'no side effect may commit on fallback');
  assert.equal(fallbackCalls.length, 1);
  assert.equal(fallbackCalls[0].attempts, 2);
  assert.ok(fallbackCalls[0].errors.some((error) => error.code === 'E_SEMANTIC_APPROVAL'));
});

test('a non-repairable failure falls back immediately; maxRepairs=0 disables repair', async () => {
  let calls = 0;
  const nonRepairable = {
    tokens: [0],
    text: '{"x":1}',
    terminal: {
      status: 'error',
      finishReason: 'policy_error',
      final: false,
      validated: false,
      errors: [{ code: 'E_TARGET_STUCK', path: '$', message: 'stuck', repairable: false }]
    }
  };
  let fallbacks = 0;
  const result = await runRepairLadder({
    request: { id: 'r', attempts: [{}, {}] },
    maxRepairs: 3,
    decodeAttempt: async () => {
      calls++;
      return nonRepairable;
    },
    fallback: () => fallbacks++
  });
  assert.equal(calls, 1);
  assert.equal(result.outcome, 'fallback');
  assert.equal(fallbacks, 1);
  assert.equal(isRepairable(nonRepairable.terminal.errors), false);
  assert.ok(formatFeedback(nonRepairable.terminal.errors).includes('E_TARGET_STUCK'));

  let zeroCalls = 0;
  const zero = await runRepairLadder({
    request: { id: 'r', attempts: [{}, {}] },
    maxRepairs: 0,
    decodeAttempt: async () => {
      zeroCalls++;
      return invalid();
    }
  });
  assert.equal(zeroCalls, 1);
  assert.equal(zero.outcome, 'fallback');
  assert.equal(zero.attempts.length, 1);
});

test('truncation is invalid even when its bytes parse; a non-final attempt can never be accepted', async () => {
  // Text is the complete, schema-valid object, but EOS was never reached.
  const cut = truncated('{"status":"ok"}');
  assert.equal(validateOutput({ schema: schemas.status_ok, schemaId: 'status_ok', text: cut.text, semanticRules }).ok, true);
  const derived = validationFromTerminal(cut);
  assert.equal(derived.ok, false);
  assert.deepEqual(derived.errors.map((error) => error.code), ['E_TRUNCATED']);

  let commits = 0;
  let fallbacks = 0;
  const result = await runRepairLadder({
    request: { id: 'cut', attempts: [{}] }, // no repair budget left / no scripted repair
    maxRepairs: 1,
    decodeAttempt: async () => cut,
    commit: () => {
      commits++;
      return true;
    },
    fallback: () => fallbacks++
  });
  assert.equal(result.outcome, 'fallback');
  assert.equal(commits, 0, 'a truncated attempt must not commit, even if its bytes parse');
  assert.equal(fallbacks, 1);
  assert.equal(result.attempts[0].terminalStatus, 'length');
  assert.equal(result.attempts[0].validationOk, false);

  // A validator that tries to accept a non-final attempt is a contract bug.
  await assert.rejects(
    () =>
      runRepairLadder({
        request: { id: 'bad', attempts: [{}] },
        maxRepairs: 0,
        decodeAttempt: async () => cut,
        validateAttempt: () => ({ ok: true, value: { status: 'ok' }, errors: [] }),
        commit: () => true
      }),
    /E_LADDER_CONTRACT/
  );
});

test('real decode path: semantic repair succeeds with error feedback; truncation retry is a fresh attempt', async () => {
  // Case 1: schema-valid but semantically rejected, then repaired.
  const commits = [];
  let fallbacks = 0;
  const result1 = await runRepairLadder({
    request: {
      id: 'r07',
      attempts: [{ target: '{"amount":22,"approved":true}' }, { target: '{"amount":3,"approved":false}' }]
    },
    maxRepairs: 1,
    decodeAttempt: async (spec) =>
      decodeConstrained({
        artifact: rangeArtifact,
        tokenizer,
        schema: schemas.range,
        policy: makeTargetPolicy(spec.target),
        validate: validator('range')
      }),
    commit: (value, context) => {
      commits.push({ value, attempt: context.attempt });
      return true;
    },
    fallback: () => fallbacks++
  });
  assert.equal(result1.outcome, 'valid_after_repair');
  assert.equal(result1.attempts[0].terminalStatus, 'invalid');
  assert.deepEqual(result1.attempts[0].errorCodes, ['E_SEMANTIC_APPROVAL']);
  assert.equal(result1.attempts[1].terminalStatus, 'completed');
  assert.ok(result1.attempts[1].feedbackUsed.includes('E_SEMANTIC_APPROVAL'));
  assert.deepEqual(commits, [{ value: { amount: 3, approved: false }, attempt: 2 }]);
  assert.equal(fallbacks, 0);

  // Case 2: first attempt hits maxTokens exactly at the complete bytes (terminal `length`).
  const full = decodeConstrained({
    artifact: statusArtifact,
    tokenizer,
    schema: schemas.status_ok,
    policy: makeTargetPolicy('{"status":"ok"}'),
    validate: validator('status_ok')
  });
  assert.equal(full.terminal.status, 'completed');
  const commits2 = [];
  const result2 = await runRepairLadder({
    request: {
      id: 'r09',
      attempts: [{ target: '{"status":"ok"}', maxTokens: full.tokens.length }, { target: '{"status":"ok"}' }]
    },
    maxRepairs: 1,
    decodeAttempt: async (spec) =>
      decodeConstrained({
        artifact: statusArtifact,
        tokenizer,
        schema: schemas.status_ok,
        policy: makeTargetPolicy(spec.target),
        maxTokens: spec.maxTokens ?? 64,
        validate: validator('status_ok')
      }),
    commit: (value, context) => {
      commits2.push({ value, attempt: context.attempt });
      return true;
    }
  });
  assert.equal(result2.outcome, 'valid_after_repair');
  assert.equal(result2.attempts[0].terminalStatus, 'length');
  assert.deepEqual(result2.attempts[0].errorCodes, ['E_TRUNCATED']);
  assert.equal(result2.attempts[0].validationOk, false, 'parsable bytes are not enough without EOS/acceptance');
  assert.equal(result2.attempts[1].terminalStatus, 'completed');
  assert.ok(result2.attempts[1].feedbackUsed.includes('E_TRUNCATED'));
  assert.deepEqual(commits2, [{ value: { status: 'ok' }, attempt: 2 }]);

  // Case 3: repair fails twice => fallback with zero commits.
  const commits3 = [];
  let fallbacks3 = 0;
  const result3 = await runRepairLadder({
    request: {
      id: 'r08',
      attempts: [{ target: '{"amount":22,"approved":true}' }, { target: '{"amount":22,"approved":true}' }]
    },
    maxRepairs: 1,
    decodeAttempt: async (spec) =>
      decodeConstrained({
        artifact: rangeArtifact,
        tokenizer,
        schema: schemas.range,
        policy: makeTargetPolicy(spec.target),
        validate: validator('range')
      }),
    commit: (value) => {
      commits3.push(value);
      return true;
    },
    fallback: () => fallbacks3++
  });
  assert.equal(result3.outcome, 'fallback');
  assert.equal(result3.attempts.length, 2);
  assert.deepEqual(commits3, []);
  assert.equal(fallbacks3, 1);
  assert.deepEqual(result3.attempts.map((attempt) => attempt.errorCodes), [['E_SEMANTIC_APPROVAL'], ['E_SEMANTIC_APPROVAL']]);
});
