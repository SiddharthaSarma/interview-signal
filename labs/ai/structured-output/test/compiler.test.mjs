import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getTokenizer } from '../src/tokenizer.mjs';
import {
  compileSchema,
  compileRawSchema,
  CompileError,
  COMPILER_VERSION,
  LIMITS,
  stateForPrefix
} from '../src/grammar.mjs';
import { validateStructure } from '../src/validate.mjs';

const schemas = JSON.parse(readFileSync(new URL('../fixtures/schemas.json', import.meta.url), 'utf8'));
const base = getTokenizer('base');

function compile(id, tokenizer = base, options = {}) {
  return compileSchema(schemas.valid[id], tokenizer, { schemaId: id, ...options });
}

test('valid fixtures compile to exactly the expected finite language sizes', () => {
  const expected = {
    status_ok: { count: 2, min: 15, max: 18 },
    status3: { count: 3, min: 15, max: 18 },
    range: { count: 52, min: 28, max: 30 }, // 26 amounts (0..25) x 2 booleans
    nested: { count: 60, min: 41, max: 61 }, // 3 ids x (4 one-item + 16 two-item arrays)
    large_enum: { count: 12, min: 19, max: 25 },
    ticket: { count: 160, min: 50, max: 53 } // 20 pattern strings x 2 priorities x 4 attempts
  };
  for (const [id, exp] of Object.entries(expected)) {
    const artifact = compile(id);
    assert.equal(artifact.languageCount, exp.count, `${id} language count`);
    assert.equal(artifact.language.length, exp.count, `${id} language array length`);
    assert.equal(artifact.minLength, exp.min, `${id} min length`);
    assert.equal(artifact.maxLength, exp.max, `${id} max length`);
    assert.equal(artifact.compilerVersion, COMPILER_VERSION);
    assert.equal(artifact.tokenizerHash, base.hash);
    assert.equal(new Set(artifact.language).size, exp.count, `${id} language strings are unique`);
  }
});

test('status_ok compiles to its two canonical JSON strings', () => {
  const artifact = compile('status_ok');
  assert.deepEqual(artifact.language, ['{"status":"ok"}', '{"status":"retry"}']);
});

test('every generated language string parses and validates against its schema', () => {
  for (const id of Object.keys(schemas.valid)) {
    const artifact = compile(id);
    for (const word of artifact.language) {
      const value = JSON.parse(word);
      assert.deepEqual(validateStructure(schemas.valid[id], value), [], `${id}: ${word}`);
    }
  }
});

test('array items are comma-separated and bounded (nested fixture)', () => {
  const artifact = compile('nested');
  assert.ok(artifact.language.includes('{"id":"t1","items":[{"sku":"A","qty":1}]}'));
  assert.ok(artifact.language.includes('{"id":"t3","items":[{"sku":"A","qty":1},{"sku":"B","qty":2}]}'));
  assert.ok(!artifact.language.some((word) => word.includes('}{')), 'no missing array commas');
  assert.ok(!artifact.language.some((word) => word.includes('"items":[]')), 'minItems=1 enforced');
  const twoItem = artifact.language.filter((word) => (word.match(/"sku"/g) ?? []).length === 2);
  assert.equal(twoItem.length, 3 * 16);
});

test('pattern fixture expands the anchored regex subset and rejects unbounded constructs', () => {
  const artifact = compile('ticket');
  assert.ok(artifact.language.includes('{"ticket":"ok-0","priority":"normal","attempts":0}'));
  assert.ok(artifact.language.includes('{"ticket":"retry-9","priority":"urgent","attempts":3}'));
  assert.equal(artifact.language.filter((word) => word.startsWith('{"ticket":"retry-')).length, 10 * 2 * 4);
  assert.throws(
    () => compileSchema(schemas.invalid.unsupported_pattern, base, { schemaId: 'unsupported_pattern' }),
    (error) => error instanceof CompileError && error.code === 'E_UNSUPPORTED_PATTERN'
  );
});

test('invalid schemas fail at compile time with explicit error codes (never degraded grammars)', () => {
  const cases = {
    unsupported_oneof: 'E_UNSUPPORTED_KEYWORD',
    unsupported_format: 'E_UNSUPPORTED_KEYWORD',
    unsupported_pattern: 'E_UNSUPPORTED_PATTERN',
    oversized: 'E_LIMIT_LANGUAGE',
    unbounded_string: 'E_UNBOUNDED_STRING',
    unbounded_object: 'E_UNBOUNDED_OBJECT',
    bad_minimum: 'E_SCHEMA_INVALID',
    missing_required_property: 'E_SCHEMA_INVALID'
  };
  for (const [id, expectedCode] of Object.entries(cases)) {
    const schema = schemas.invalid[id] ?? schemas.malformed[id];
    assert.throws(
      () => compileSchema(schema, base, { schemaId: id }),
      (error) => {
        assert.ok(error instanceof CompileError, `${id}: CompileError`);
        assert.equal(error.code, expectedCode, `${id}: code`);
        assert.ok(error.message.includes(expectedCode));
        return true;
      },
      `${id} must be rejected`
    );
  }
  // Malformed raw JSON is a parse error, not a silently empty language.
  assert.throws(
    () => compileRawSchema(schemas.malformed.malformed_json, base, { schemaId: 'malformed_json' }),
    (error) => error instanceof CompileError && error.code === 'E_PARSE'
  );
});

test('compiler limits reject oversized enums/patterns/ranges and allow overrides', () => {
  assert.throws(
    () => compile('large_enum', base, { limits: { maxEnumValues: 5 } }),
    (error) => error instanceof CompileError && error.code === 'E_LIMIT_ENUM'
  );
  assert.throws(
    () => compile('range', base, { limits: { maxNumericRange: 10 } }),
    (error) => error instanceof CompileError && error.code === 'E_LIMIT_RANGE'
  );
  assert.throws(
    () => compile('status_ok', base, { limits: { maxSchemaBytes: 20 } }),
    (error) => error instanceof CompileError && error.code === 'E_LIMIT_SCHEMA_SIZE'
  );
  // The same fixture compiles under the default limits.
  assert.equal(compile('large_enum').languageCount, 12);
  assert.equal(LIMITS.maxLanguageStrings, 2000);
});

test('tokenizer alignment is checked at compile time (missing single-character token)', () => {
  const missingDash = getTokenizer('missing-dash');
  assert.throws(
    () => compile('ticket', missingDash),
    (error) => error instanceof CompileError && error.code === 'E_UNREPRESENTABLE_CHAR'
  );
  // Schemas that never emit "-" still compile with that tokenizer.
  assert.equal(compile('status_ok', missingDash).languageCount, 2);
});

test('compilation is deterministic and the schema hash is stable', () => {
  const first = compile('nested');
  const second = compile('nested');
  assert.equal(first.schemaHash, second.schemaHash);
  assert.deepEqual(first.language, second.language);
  assert.deepEqual(first.nodes.map((n) => [n.id, n.accepting, [...n.children.entries()]]), second.nodes.map((n) => [n.id, n.accepting, [...n.children.entries()]]));
  assert.throws(() => stateForPrefix(first, '{"id":"nope'), (error) => error.code === 'E_TRIE_WALK');
  const state = stateForPrefix(first, '{"id":"t1"');
  assert.ok(first.nodes[state].children.has(','));
});
