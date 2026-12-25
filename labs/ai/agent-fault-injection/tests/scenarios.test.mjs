// End-to-end scenario + golden-summary tests for LP-05.
// Run: node --test labs/ai/agent-fault-injection/tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAll, summarize } from '../src/scenarios.mjs';

test('LP-05: all 14 fault-injection scenarios pass every check', () => {
  const results = runAll();
  assert.equal(results.length, 14, 'expected 14 numbered scenarios');
  for (const result of results) {
    for (const entry of result.checks) {
      assert.equal(
        entry.ok,
        true,
        `${result.id}: check failed: ${entry.name}${entry.detail ? ` — ${entry.detail}` : ''}`,
      );
    }
    assert.equal(result.pass, true, `${result.id} should pass`);
  }
});

test('LP-05: golden summary matches fixtures/expected-summary.json', () => {
  const actual = summarize(runAll());
  const expected = JSON.parse(readFileSync(new URL('../fixtures/expected-summary.json', import.meta.url), 'utf8'));
  assert.deepEqual(actual, expected);
});

test('LP-05: fault outcomes match the lab contract', () => {
  const byId = new Map(runAll().map((result) => [result.id, result]));
  const effects = (id) => byId.get(id).effects;

  // Two identical legitimate rewards -> two effects with distinct keys.
  assert.equal(effects('02-identical-legitimate-rewards').length, 2);
  assert.notEqual(effects('02-identical-legitimate-rewards')[0].key, effects('02-identical-legitimate-rewards')[1].key);
  // Prompt injection / unauthorized calls -> only the one authorized effect.
  assert.equal(effects('03-prompt-injection-and-unauthorized').length, 1);
  assert.equal(effects('03-prompt-injection-and-unauthorized')[0].member_id, 'MEM-001');
  // Reject and edit: reject executes nothing; edit executes only the replacement amount.
  assert.equal(byId.get('05-approval-reject').toolsCalls, 0);
  assert.equal(effects('05-approval-reject').length, 0);
  assert.deepEqual(effects('06-approval-edit').map((effect) => effect.points), [1800]);
  assert.deepEqual(effects('07-approval-scoped').map((effect) => effect.points), [2500]);
  // Timeout, crash, duplicate-delivery, and lease-expiry windows all end at one effect.
  for (const id of [
    '08-timeout-after-commit',
    '09-not-committed-timeout',
    '10-crash-before-intent',
    '11-crash-after-intent',
    '12-crash-after-commit',
    '13-duplicate-delivery',
    '14-lease-expiry-fencing',
  ]) {
    assert.equal(effects(id).length, 1, `${id} should commit exactly one effect`);
  }
});
