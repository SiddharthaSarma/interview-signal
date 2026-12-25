// Deliberately simple, deterministic tokenizer for accounting exercises.
// It is NOT a model tokenizer: real BPE/SentencePiece vocabularies split text
// differently (e.g., whitespace is often merged into following subwords, digits
// split into groups, CJK and emoji have their own behaviour). Use the real
// tokenizer from the target model when you need real counts.
export const TOKENIZER_VERSION = 'word-punct-whitespace-v1';

// One token per: whitespace run, alphanumeric+underscore run, or single other symbol.
const TOKEN_PATTERN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

export function tokenize(text) {
  if (typeof text !== 'string') throw new TypeError('tokenize expects a string');
  return text.match(TOKEN_PATTERN) ?? [];
}

export function countTokens(text) {
  if (typeof text !== 'string') throw new TypeError('countTokens expects a string');
  return tokenize(text).length;
}
