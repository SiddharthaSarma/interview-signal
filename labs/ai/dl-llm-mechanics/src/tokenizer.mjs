// From-scratch byte-level BPE tokenizer and UTF-8 decoding for the mechanics
// lab.
//
// Token id layout (fixed, stable across tokenizers):
//   0..255   : raw UTF-8 bytes (all 256 values; round-trips arbitrary valid text)
//   256      : BOS special token (no byte expansion)
//   257      : EOS special token (no byte expansion)
//   258..    : learned merges, in training order (258 + merge index)
//
// Training (`trainBpe`):
//   - corpus is a list of strings or {text, count} entries; each entry is
//     encoded to UTF-8 bytes and weighted by count (default 1);
//   - repeatedly count adjacent token pairs across all sequences (weighted) and
//     merge the most frequent pair. Ties are broken by the lexicographically
//     smallest pair of token ids: smaller first id, then smaller second id.
//     Stop when the requested merge count is reached or the best pair occurs
//     fewer than `minFrequency` times (default 2);
//   - merging is left-to-right, non-overlapping; new token bytes are the
//     concatenation of the pair's bytes; pair counts are recomputed after each
//     merge (BPE is greedy, not a global optimum).
//
// Encoding (`encode`): start from raw byte ids, then apply merges in learned
// rank order (earlier merges first), left-to-right non-overlapping. The order
// matters: see the "lowers" fixture ([265, 115], not [264, 115] or similar).
// Optional BOS/EOS ids are prepended/appended after merging.
//
// Decoding (`decodeTokens`, `decodeUtf8`): expand ids to bytes (special ids
// have no bytes), then UTF-8 decode with TextDecoder. `fatal: false` (default)
// replaces malformed UTF-8 with U+FFFD; `fatal: true` throws. `special: 'skip'`
// (default) drops BOS/EOS; `special: 'error'` rejects them. Invalid token ids
// (negative, fractional, out of vocab) are rejected.
//
// This is a teaching tokenizer: byte-level BPE on tiny corpora is real
// mechanics (merge ranks, vocabulary growth, UTF-8 boundaries, specials), but it
// is not GPT-2's regex pre-tokenizer / tiktoken / SentencePiece and is not
// optimized for large corpora or fast encoding.

import { assertTokenIds } from './tensor.mjs';

export const BYTE_VOCAB_SIZE = 256;
export const BOS_ID = 256;
export const EOS_ID = 257;
export const FIRST_MERGE_ID = 258;
export const SPECIAL_IDS = Object.freeze({ bos: BOS_ID, eos: EOS_ID });
export const SPECIAL_ID_SET = new Set([BOS_ID, EOS_ID]);

const encoder = new TextEncoder();

/** UTF-8 bytes of a string (array of 0..255). */
export function utf8Bytes(text) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  return [...encoder.encode(text)];
}

/**
 * Decode bytes as UTF-8. `fatal: false` replaces malformed sequences with
 * U+FFFD; `fatal: true` throws a TypeError. Bytes must be integers in 0..255.
 */
export function decodeUtf8(bytes, { fatal = false } = {}) {
  if (!Array.isArray(bytes) && !(bytes instanceof Uint8Array)) throw new TypeError('bytes must be an array or Uint8Array');
  for (const value of bytes) {
    if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError(`byte value ${JSON.stringify(value)} outside [0, 255]`);
  }
  if (typeof fatal !== 'boolean') throw new TypeError('fatal must be a boolean');
  return new TextDecoder('utf-8', { fatal }).decode(new Uint8Array(bytes));
}

function normalizeCorpus(corpus) {
  if (!Array.isArray(corpus) || corpus.length === 0) throw new RangeError('corpus must be a non-empty array of strings or {text, count}');
  let total = 0;
  const entries = corpus.map((entry, index) => {
    if (typeof entry === 'string') {
      if (entry.length === 0) throw new RangeError(`corpus[${index}] is empty; use a non-empty string`);
      total += 1;
      return { text: entry, count: 1 };
    }
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError(`corpus[${index}] must be a string or {text, count}`);
    }
    if (typeof entry.text !== 'string' || entry.text.length === 0) throw new RangeError(`corpus[${index}].text must be a non-empty string`);
    if (!Number.isInteger(entry.count) || entry.count < 1) throw new RangeError(`corpus[${index}].count must be a positive integer`);
    total += entry.count;
    return { text: entry.text, count: entry.count };
  });
  if (total === 0) throw new RangeError('corpus must have positive total weight');
  return entries;
}

function countPairs(sequences) {
  const counts = new Map();
  for (const sequence of sequences) {
    const ids = sequence.ids;
    for (let i = 0; i < ids.length - 1; i += 1) {
      const a = ids[i];
      const b = ids[i + 1];
      const key = `${a}:${b}`;
      counts.set(key, (counts.get(key) ?? 0) + sequence.weight);
    }
  }
  return counts;
}

function mergePair(ids, a, b, newId) {
  const out = [];
  let i = 0;
  while (i < ids.length) {
    if (i + 1 < ids.length && ids[i] === a && ids[i + 1] === b) {
      out.push(newId);
      i += 2;
    } else {
      out.push(ids[i]);
      i += 1;
    }
  }
  return out;
}

/**
 * Train a byte-level BPE tokenizer on a tiny corpus.
 *
 * @param {Array<string|{text: string, count?: number}>} corpus
 * @param {object} [options]
 * @param {number} [options.numMerges=8]
 * @param {number} [options.minFrequency=2]
 * @returns {object} tokenizer with merges, vocabSize, tokenBytes, specialIds
 */
export function trainBpe(corpus, { numMerges = 8, minFrequency = 2 } = {}) {
  if (!Number.isInteger(numMerges) || numMerges < 0) throw new RangeError('numMerges must be a non-negative integer');
  if (!Number.isInteger(minFrequency) || minFrequency < 1) throw new RangeError('minFrequency must be a positive integer');
  const entries = normalizeCorpus(corpus);
  const sequences = entries.map((entry) => ({ ids: utf8Bytes(entry.text), weight: entry.count }));
  const tokenBytes = [];
  for (let id = 0; id < BYTE_VOCAB_SIZE; id += 1) tokenBytes[id] = [id];
  tokenBytes[BOS_ID] = null;
  tokenBytes[EOS_ID] = null;
  const merges = [];

  while (merges.length < numMerges) {
    const counts = countPairs(sequences);
    let best = null;
    for (const [key, count] of counts.entries()) {
      const [a, b] = key.split(':').map(Number);
      if (count < minFrequency) continue;
      if (
        best === null ||
        count > best.count ||
        (count === best.count && (a < best.a || (a === best.a && b < best.b)))
      ) {
        best = { a, b, count };
      }
    }
    if (best === null) break;
    const newId = FIRST_MERGE_ID + merges.length;
    const bytes = [...tokenBytes[best.a], ...tokenBytes[best.b]];
    tokenBytes[newId] = bytes;
    for (const sequence of sequences) sequence.ids = mergePair(sequence.ids, best.a, best.b, newId);
    merges.push({ pair: [best.a, best.b], newId, count: best.count, bytes });
  }

  return {
    kind: 'byte-bpe',
    byteVocabSize: BYTE_VOCAB_SIZE,
    specialIds: { ...SPECIAL_IDS },
    firstMergeId: FIRST_MERGE_ID,
    merges,
    vocabSize: FIRST_MERGE_ID + merges.length,
    tokenBytes,
    training: { entries: entries.length, totalWeight: entries.reduce((sum, entry) => sum + entry.count, 0), numMerges, minFrequency },
  };
}

function validateTokenizer(tokenizer) {
  if (tokenizer === null || typeof tokenizer !== 'object' || tokenizer.kind !== 'byte-bpe') {
    throw new TypeError('tokenizer must come from trainBpe');
  }
  if (!Array.isArray(tokenizer.merges) || !Number.isInteger(tokenizer.vocabSize)) throw new TypeError('tokenizer is malformed');
  return tokenizer;
}

function applyMerges(ids, tokenizer) {
  let current = ids;
  for (const merge of tokenizer.merges) {
    const [a, b] = merge.pair;
    current = mergePair(current, a, b, merge.newId);
  }
  return current;
}

/**
 * Encode text into token ids using learned merge ranks, optionally adding
 * BOS/EOS. Never fails on arbitrary valid strings: every byte has an id.
 */
export function encode(text, tokenizer, { addBos = false, addEos = false } = {}) {
  validateTokenizer(tokenizer);
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  if (typeof addBos !== 'boolean' || typeof addEos !== 'boolean') throw new TypeError('addBos/addEos must be booleans');
  const ids = applyMerges(utf8Bytes(text), tokenizer);
  if (addBos) ids.unshift(tokenizer.specialIds.bos);
  if (addEos) ids.push(tokenizer.specialIds.eos);
  return ids;
}

/**
 * Decode token ids back to text. Specials are skipped by default or raise when
 * `special: 'error'`. Malformed UTF-8 raises with `fatal: true`, otherwise is
 * replaced with U+FFFD by TextDecoder.
 */
export function decodeTokens(ids, tokenizer, { fatal = false, special = 'skip' } = {}) {
  validateTokenizer(tokenizer);
  if (special !== 'skip' && special !== 'error') throw new RangeError("special must be 'skip' or 'error'");
  assertTokenIds(ids, tokenizer.vocabSize, 'ids');
  const bytes = [];
  for (const id of ids) {
    if (SPECIAL_ID_SET.has(id)) {
      if (special === 'error') throw new RangeError(`special token id ${id} is not decodable text`);
      continue;
    }
    const expansion = tokenizer.tokenBytes[id];
    if (!Array.isArray(expansion)) throw new RangeError(`token id ${id} has no byte expansion`);
    for (const byte of expansion) bytes.push(byte);
  }
  return decodeUtf8(bytes, { fatal });
}

/** Convenience wrapper: encode then decode with the same tokenizer. */
export function roundTrip(text, tokenizer, options = {}) {
  return decodeTokens(encode(text, tokenizer, options), tokenizer, options);
}

/** Compact JSON-safe description of a trained tokenizer for reports/expected. */
export function summarizeTokenizer(tokenizer) {
  validateTokenizer(tokenizer);
  return {
    kind: tokenizer.kind,
    byteVocabSize: tokenizer.byteVocabSize,
    specialIds: tokenizer.specialIds,
    firstMergeId: tokenizer.firstMergeId,
    vocabSize: tokenizer.vocabSize,
    merges: tokenizer.merges.map((merge) => ({ pair: [...merge.pair], newId: merge.newId, count: merge.count })),
    training: tokenizer.training,
  };
}
