// Toy JSON-Schema -> finite-language compiler for the structured-output lab.
//
// This is deliberately NOT a production grammar compiler. It supports a small,
// documented JSON-Schema subset whose language of *canonical compact JSON*
// strings is finite, enumerates that language, and builds a prefix trie (which
// acts as a deterministic finite automaton over characters). Real engines
// compile CFG/FSM/grammar artifacts without enumerating outputs; this toy makes
// prefix-closure, accepting states and token alignment hand-checkable.
//
// Supported subset (see README "Schema subset and compiler limits"):
//   object:  type, properties (emitted in schema order), required,
//            additionalProperties:false
//   array:   type, items, minItems (default 0), maxItems (required, bounded)
//   string:  type, enum OR pattern (anchored regex subset, see below)
//   integer: type, enum OR minimum+maximum (bounded span)
//   boolean: type (emits true/false)
//   metadata ignored: title, description
// Unsupported keywords (e.g. $ref, oneOf, anyOf, allOf, format, patternProperties,
// additionalProperties:true, unbounded arrays/numbers/strings) fail at compile
// time with an explicit error code; the compiler never silently weakens a schema.
import { createHash } from 'node:crypto';

export const COMPILER_VERSION = 'toy-schema-compiler-v1';
export const LIMITS = Object.freeze({
  maxSchemaBytes: 4096,
  maxDepth: 8,
  maxEnumValues: 64,
  maxNumericRange: 1000,
  maxPatternStrings: 512,
  patternMaxRepeat: 6,
  maxLanguageStrings: 2000,
  maxTrieNodes: 20000
});

export class CompileError extends Error {
  constructor(code, message, path = '$') {
    super(`${code}: ${message} (at ${path})`);
    this.name = 'CompileError';
    this.code = code;
    this.path = path;
  }
}

const META_KEYS = new Set(['title', 'description']);
const OBJECT_KEYS = new Set(['type', 'properties', 'required', 'additionalProperties']);
const ARRAY_KEYS = new Set(['type', 'items', 'minItems', 'maxItems']);
const STRING_KEYS = new Set(['type', 'enum', 'pattern']);
const INTEGER_KEYS = new Set(['type', 'enum', 'minimum', 'maximum']);
const BOOLEAN_KEYS = new Set(['type', 'enum']);
const UNSUPPORTED_KEYWORDS = new Set([
  '$ref', 'oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else', 'patternProperties',
  'format', 'minLength', 'maxLength', 'uniqueItems', 'multipleOf', 'exclusiveMinimum',
  'exclusiveMaximum', 'contains', 'propertyNames'
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkKeysAllowed(schema, allowed, path) {
  for (const key of Object.keys(schema)) {
    if (META_KEYS.has(key) || allowed.has(key)) continue;
    throw new CompileError('E_UNSUPPORTED_KEYWORD', `unknown JSON Schema keyword "${key}"`, path);
  }
}

function requireBoundInteger(value, name, path) {
  if (!Number.isInteger(value)) {
    throw new CompileError('E_SCHEMA_INVALID', `"${name}" must be an integer`, path);
  }
  return value;
}

// --- anchored regex subset -> finite string language ------------------------
// Supported: ^ ... $, literals (escaped with backslash), character classes
// [a-z0-9] (no negation), groups (a|b), quantifiers ? and {n} / {n,m} with
// bounds, '+' (bounded by limits.patternMaxRepeat), '|'. Unbounded '*',
// unanchored patterns, '.', lookarounds, backreferences and other constructs
// are rejected with E_UNSUPPORTED_PATTERN or E_LIMIT_PATTERN.
function expandPattern(pattern, limits, path) {
  if (typeof pattern !== 'string' || pattern.length === 0) {
    throw new CompileError('E_SCHEMA_INVALID', 'pattern must be a non-empty string', path);
  }
  if (!pattern.startsWith('^') || !pattern.endsWith('$') || pattern.length < 2) {
    throw new CompileError('E_UNSUPPORTED_PATTERN', 'only fully anchored ^...$ patterns are supported', path);
  }
  const src = pattern.slice(1, -1);
  let i = 0;
  const peek = () => src[i];
  const limit = (count, why) => {
    if (count > limits.maxPatternStrings) {
      throw new CompileError('E_LIMIT_PATTERN', `pattern expands to more than ${limits.maxPatternStrings} strings (${why})`, path);
    }
  };
  const concat = (left, right) => {
    limit(left.length * right.length, 'concatenation');
    const out = [];
    for (const a of left) for (const b of right) out.push(a + b);
    return out;
  };
  const union = (parts) => {
    const out = [];
    for (const part of parts) out.push(...part);
    limit(out.length, 'alternation');
    return out;
  };
  const repeat = (lang, min, max) => {
    let out = [];
    let acc = [''];
    for (let n = 1; n <= max; n++) {
      acc = concat(acc, lang);
      if (n >= min) out.push(...acc);
    }
    limit(out.length, 'repetition');
    return out;
  };
  function parseAlternation() {
    const branches = [parseSequence()];
    while (peek() === '|') {
      i++;
      branches.push(parseSequence());
    }
    return union(branches);
  }
  function parseSequence() {
    let acc = [''];
    while (i < src.length && peek() !== ')' && peek() !== '|') {
      const atom = parseAtom();
      const q = parseQuantifier();
      acc = concat(acc, repeat(atom, q.min, q.max));
    }
    return acc;
  }
  function parseAtom() {
    const ch = peek();
    if (ch === undefined) throw new CompileError('E_UNSUPPORTED_PATTERN', 'unexpected end of pattern', path);
    if (ch === '(') {
      i++;
      const inner = parseAlternation();
      if (peek() !== ')') throw new CompileError('E_UNSUPPORTED_PATTERN', 'unclosed group', path);
      i++;
      return inner;
    }
    if (ch === '[') return parseClass();
    if (ch === '\\') {
      i++;
      const next = peek();
      if (next === undefined || /[A-Za-z0-9]/.test(next)) {
        throw new CompileError('E_UNSUPPORTED_PATTERN', 'only escaped punctuation literals are supported', path);
      }
      i++;
      return [next];
    }
    if (ch === '^' || ch === '$' || ch === '.' || ch === '*' || ch === '+' || ch === '?' ||
        ch === '{' || ch === '}' || ch === ']' || ch === ')' || ch === '|') {
      throw new CompileError('E_UNSUPPORTED_PATTERN', `unsupported regex construct "${ch}" outside a character class`, path);
    }
    i++;
    return [ch];
  }
  function parseClass() {
    i++; // '['
    if (peek() === '^') throw new CompileError('E_UNSUPPORTED_PATTERN', 'negated character classes are not supported', path);
    const chars = [];
    while (i < src.length && peek() !== ']') {
      let start = src[i];
      if (start === '\\') {
        i++;
        start = peek();
        if (start === undefined || /[A-Za-z0-9]/.test(start)) {
          throw new CompileError('E_UNSUPPORTED_PATTERN', 'only escaped punctuation literals are supported', path);
        }
      }
      i++;
      if (peek() === '-' && src[i + 1] !== ']' && src[i + 1] !== undefined) {
        i++;
        let end = src[i];
        if (end === '\\') {
          i++;
          end = peek();
        }
        if (end === undefined || end.codePointAt(0) < start.codePointAt(0) || end.codePointAt(0) - start.codePointAt(0) > 64) {
          throw new CompileError('E_UNSUPPORTED_PATTERN', 'invalid or oversized character range', path);
        }
        for (let code = start.codePointAt(0); code <= end.codePointAt(0); code++) chars.push(String.fromCharCode(code));
        i++;
      } else {
        chars.push(start);
      }
    }
    if (peek() !== ']' || chars.length === 0) throw new CompileError('E_UNSUPPORTED_PATTERN', 'invalid character class', path);
    i++;
    return chars;
  }
  function parseQuantifier() {
    const ch = peek();
    if (ch === '?') {
      i++;
      return { min: 0, max: 1 };
    }
    if (ch === '+') {
      i++;
      return { min: 1, max: limits.patternMaxRepeat };
    }
    if (ch === '*') {
      throw new CompileError('E_UNSUPPORTED_PATTERN', 'unbounded "*" quantifier is not supported', path);
    }
    if (ch === '{') {
      i++;
      const start = i;
      while (i < src.length && /[0-9]/.test(src[i])) i++;
      if (i === start) throw new CompileError('E_UNSUPPORTED_PATTERN', 'expected digits in {n} quantifier', path);
      const min = Number(src.slice(start, i));
      let max = min;
      if (peek() === ',') {
        i++;
        const s2 = i;
        while (i < src.length && /[0-9]/.test(src[i])) i++;
        if (i === s2) throw new CompileError('E_UNSUPPORTED_PATTERN', 'expected upper bound in {n,m} quantifier', path);
        max = Number(src.slice(s2, i));
      }
      if (peek() !== '}') throw new CompileError('E_UNSUPPORTED_PATTERN', 'unclosed quantifier', path);
      i++;
      if (max < min || max > limits.patternMaxRepeat) {
        throw new CompileError('E_LIMIT_PATTERN', `quantifier bounds must satisfy 0 <= min <= max <= ${limits.patternMaxRepeat}`, path);
      }
      return { min, max };
    }
    return { min: 1, max: 1 };
  }
  const language = parseAlternation();
  if (i !== src.length) {
    throw new CompileError('E_UNSUPPORTED_PATTERN', `unexpected regex token at offset ${i}`, path);
  }
  return language;
}

// --- schema -> finite language ---------------------------------------------
function genValue(schema, tokenizer, limits, depth, path) {
  if (depth > limits.maxDepth) {
    throw new CompileError('E_LIMIT_DEPTH', `schema nesting exceeds ${limits.maxDepth}`, path);
  }
  if (!isPlainObject(schema)) {
    throw new CompileError('E_SCHEMA_INVALID', 'schema node must be an object', path);
  }
  for (const key of Object.keys(schema)) {
    if (UNSUPPORTED_KEYWORDS.has(key)) {
      throw new CompileError('E_UNSUPPORTED_KEYWORD', `unsupported JSON Schema keyword "${key}"`, path);
    }
  }
  const type = schema.type;
  if (typeof type !== 'string') {
    throw new CompileError('E_SCHEMA_INVALID', 'every schema node requires a "type"', path);
  }
  switch (type) {
    case 'object': {
      checkKeysAllowed(schema, OBJECT_KEYS, path);
      const props = schema.properties ?? {};
      if (!isPlainObject(props)) {
        throw new CompileError('E_SCHEMA_INVALID', '"properties" must be an object', path);
      }
      if (schema.additionalProperties !== false) {
        throw new CompileError('E_UNBOUNDED_OBJECT', 'object schemas must set additionalProperties:false (bounded language)', path);
      }
      const required = schema.required ?? [];
      if (!Array.isArray(required) || required.some((r) => typeof r !== 'string')) {
        throw new CompileError('E_SCHEMA_INVALID', '"required" must be an array of property names', path);
      }
      const propNames = Object.keys(props);
      const requiredSet = new Set(required);
      for (const name of required) {
        if (!(name in props)) throw new CompileError('E_SCHEMA_INVALID', `required property "${name}" is not declared in properties`, path);
      }
      // Optional properties may be omitted, or emitted at their schema position.
      // Canonical compact JSON: no whitespace, property order = schema order.
      const memberOptions = propNames.map((name) => {
        const valueLang = genValue(props[name], tokenizer, limits, depth + 1, `${path}.properties.${name}`);
        const included = valueLang.map((v) => `${JSON.stringify(name)}:${v}`);
        return requiredSet.has(name) ? included : [null, ...included];
      });
      const total = memberOptions.reduce((n, options) => n * options.length, 1);
      if (total > limits.maxLanguageStrings) {
        throw new CompileError('E_LIMIT_LANGUAGE', `object expands to more than ${limits.maxLanguageStrings} strings`, path);
      }
      const out = [];
      const walk = (idx, parts) => {
        if (idx === memberOptions.length) {
          out.push(`{${parts.join(',')}}`);
          return;
        }
        for (const option of memberOptions[idx]) {
          if (option === null) walk(idx + 1, parts);
          else walk(idx + 1, [...parts, option]);
        }
      };
      walk(0, []);
      return out;
    }
    case 'array': {
      checkKeysAllowed(schema, ARRAY_KEYS, path);
      const minItems = schema.minItems ?? 0;
      const maxItems = schema.maxItems;
      if (!Number.isInteger(minItems) || minItems < 0) {
        throw new CompileError('E_SCHEMA_INVALID', '"minItems" must be a non-negative integer', path);
      }
      if (!Number.isInteger(maxItems) || maxItems < 0) {
        throw new CompileError('E_UNBOUNDED_ARRAY', 'array schemas require a non-negative integer "maxItems"', path);
      }
      if (minItems > maxItems) throw new CompileError('E_SCHEMA_INVALID', 'minItems must be <= maxItems', path);
      if (maxItems > 8) throw new CompileError('E_LIMIT_ARRAY', 'toy compiler caps maxItems at 8', path);
      const items = genValue(schema.items, tokenizer, limits, depth + 1, `${path}.items`);
      const out = [];
      let sequences = [[]]; // arrays of item strings, length n-1 before each step
      if (minItems === 0) out.push('[]');
      for (let n = 1; n <= maxItems; n++) {
        if (sequences.length * items.length > limits.maxLanguageStrings) {
          throw new CompileError('E_LIMIT_LANGUAGE', `array expands to more than ${limits.maxLanguageStrings} strings`, path);
        }
        const next = [];
        for (const seq of sequences) for (const item of items) next.push([...seq, item]);
        sequences = next;
        if (n >= minItems) for (const seq of sequences) out.push(`[${seq.join(',')}]`);
      }
      return out;
    }
    case 'string': {
      checkKeysAllowed(schema, STRING_KEYS, path);
      if (schema.enum !== undefined) {
        if (!Array.isArray(schema.enum) || schema.enum.length === 0 || schema.enum.some((v) => typeof v !== 'string')) {
          throw new CompileError('E_SCHEMA_INVALID', 'string enum must be a non-empty array of strings', path);
        }
        if (schema.enum.length > limits.maxEnumValues) {
          throw new CompileError('E_LIMIT_ENUM', `enum has ${schema.enum.length} values; limit is ${limits.maxEnumValues}`, path);
        }
        return schema.enum.map((v) => JSON.stringify(v));
      }
      if (schema.pattern !== undefined) {
        return expandPattern(schema.pattern, limits, path).map((v) => JSON.stringify(v));
      }
      throw new CompileError('E_UNBOUNDED_STRING', 'string schemas require enum or an anchored pattern', path);
    }
    case 'integer': {
      checkKeysAllowed(schema, INTEGER_KEYS, path);
      if (schema.enum !== undefined) {
        if (!Array.isArray(schema.enum) || schema.enum.length === 0 || schema.enum.some((v) => !Number.isInteger(v))) {
          throw new CompileError('E_SCHEMA_INVALID', 'integer enum must be a non-empty array of integers', path);
        }
        if (schema.enum.length > limits.maxEnumValues) {
          throw new CompileError('E_LIMIT_ENUM', `enum has ${schema.enum.length} values; limit is ${limits.maxEnumValues}`, path);
        }
        return schema.enum.map((v) => String(v));
      }
      if (schema.minimum === undefined || schema.maximum === undefined) {
        throw new CompileError('E_UNBOUNDED_NUMBER', 'integer schemas require minimum and maximum (or enum)', path);
      }
      const min = requireBoundInteger(schema.minimum, 'minimum', path);
      const max = requireBoundInteger(schema.maximum, 'maximum', path);
      if (max < min) throw new CompileError('E_SCHEMA_INVALID', 'maximum must be >= minimum', path);
      if (max - min + 1 > limits.maxNumericRange) {
        throw new CompileError('E_LIMIT_RANGE', `integer range spans ${max - min + 1} values; limit is ${limits.maxNumericRange}`, path);
      }
      const out = [];
      for (let n = min; n <= max; n++) out.push(String(n));
      return out;
    }
    case 'boolean': {
      checkKeysAllowed(schema, BOOLEAN_KEYS, path);
      if (schema.enum !== undefined) {
        if (!Array.isArray(schema.enum) || schema.enum.length === 0 || schema.enum.some((v) => typeof v !== 'boolean')) {
          throw new CompileError('E_SCHEMA_INVALID', 'boolean enum must be a non-empty array of booleans', path);
        }
        return schema.enum.map((v) => String(v));
      }
      return ['true', 'false'];
    }
    default:
      throw new CompileError('E_UNSUPPORTED_TYPE', `unsupported schema type "${type}"`, path);
  }
}

function buildTrie(language, limits, path) {
  const nodes = [{ id: 0, children: new Map(), accepting: false }];
  for (const word of language) {
    let node = nodes[0];
    for (const ch of word) {
      let childId = node.children.get(ch);
      if (childId === undefined) {
        if (nodes.length >= limits.maxTrieNodes) {
          throw new CompileError('E_LIMIT_TRIE', `trie would exceed ${limits.maxTrieNodes} nodes`, path);
        }
        const child = { id: nodes.length, children: new Map(), accepting: false };
        nodes.push(child);
        childId = child.id;
        node.children.set(ch, childId);
      }
      node = nodes[childId];
    }
    node.accepting = true;
  }
  return nodes;
}

/**
 * Compile a schema object to a prefix-trie DFA over characters.
 * @param {object} schema JSON Schema subset object
 * @param {object} tokenizer toy tokenizer from getTokenizer()
 * @param {{schemaId?:string, compilerVersion?:string, limits?:object}} [options]
 */
export function compileSchema(schema, tokenizer, options = {}) {
  const limits = { ...LIMITS, ...(options.limits ?? {}) };
  const schemaId = options.schemaId ?? 'anonymous';
  const compilerVersion = options.compilerVersion ?? COMPILER_VERSION;
  const serialized = JSON.stringify(schema);
  if (Buffer.byteLength(serialized, 'utf8') > limits.maxSchemaBytes) {
    throw new CompileError('E_LIMIT_SCHEMA_SIZE', `schema is ${Buffer.byteLength(serialized, 'utf8')} bytes; limit is ${limits.maxSchemaBytes}`, '$');
  }
  const language = genValue(schema, tokenizer, limits, 0, '$');
  const unique = [...new Set(language)];
  if (unique.length !== language.length) {
    // Duplicate strings can arise from overlapping enums/patterns; dedupe so the
    // language count and trie are canonical.
  }
  const finalLanguage = unique;
  for (const word of finalLanguage) {
    for (let idx = 0; idx < word.length; idx++) {
      const ch = word[idx];
      if (!tokenizer.singlesSet.has(ch)) {
        throw new CompileError(
          'E_UNREPRESENTABLE_CHAR',
          `character ${JSON.stringify(ch)} in generated output has no single-character token in tokenizer "${tokenizer.name}"`,
          '$'
        );
      }
    }
  }
  const nodes = buildTrie(finalLanguage, limits, '$');
  const schemaHash = createHash('sha256').update(serialized, 'utf8').digest('hex').slice(0, 16);
  return {
    schemaId,
    schema,
    schemaHash,
    tokenizerName: tokenizer.name,
    tokenizerHash: tokenizer.hash,
    compilerVersion,
    language: finalLanguage,
    nodes,
    root: 0,
    acceptingStates: nodes.filter((node) => node.accepting).map((node) => node.id),
    languageCount: finalLanguage.length,
    minLength: Math.min(...finalLanguage.map((s) => s.length)),
    maxLength: Math.max(...finalLanguage.map((s) => s.length)),
    limits
  };
}

/** Compile raw JSON text (catches malformed JSON with E_PARSE). */
export function compileRawSchema(rawJson, tokenizer, options = {}) {
  let schema;
  try {
    schema = JSON.parse(rawJson);
  } catch (error) {
    throw new CompileError('E_PARSE', `schema is not valid JSON: ${error.message}`, '$');
  }
  return compileSchema(schema, tokenizer, options);
}

/** Walk the trie along a string prefix. Returns node id, or throws E_TRIE_WALK. */
export function stateForPrefix(artifact, prefix) {
  let nodeId = artifact.root;
  for (const ch of prefix) {
    const next = artifact.nodes[nodeId].children.get(ch);
    if (next === undefined) throw new CompileError('E_TRIE_WALK', `prefix ${JSON.stringify(prefix)} is not in the schema language`, '$');
    nodeId = next;
  }
  return nodeId;
}
