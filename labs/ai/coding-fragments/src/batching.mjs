// Item batching, a minimal teaching tokenizer, and token-budget batching for
// content/ai-coding-interviews.md ("Batching and Tokenizer Intuition").
//
// Notes:
//   - `batches` preserves order, yields a final smaller batch, and rejects a
//     non-positive/non-integer batch size.
//   - `simpleTokenize` is a teaching approximation, NOT a real model tokenizer.
//     It mirrors the chapter's regex r"\w+|[^\w\s]" with a Unicode-aware
//     approximation of Python's \w ([L N _]); ASCII and common Latin accents
//     match, but full Unicode case-folding and Python \w edge cases can differ.
//   - `tokenBatches` packs items in order under a token budget without splitting
//     an item. An item that alone exceeds the budget is rejected, because
//     silently sending an oversized request defeats the budget.

/**
 * Split an array into consecutive batches of at most batchSize items.
 * @param {unknown[]} items
 * @param {number} batchSize
 * @returns {Generator<unknown[]>}
 */
export function* batches(items, batchSize) {
  if (!Array.isArray(items)) {
    throw new TypeError('items must be an array');
  }
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new RangeError(`batchSize must be a positive integer (got ${String(batchSize)})`);
  }
  for (let start = 0; start < items.length; start += batchSize) {
    yield items.slice(start, start + batchSize); // last batch may be smaller
  }
}

/**
 * Minimal teaching tokenizer: lowercase word runs and single punctuation marks.
 * Not a substitute for the model's real tokenizer.
 * @param {string} text
 * @returns {string[]}
 */
export function simpleTokenize(text) {
  if (typeof text !== 'string') {
    throw new TypeError('text must be a string');
  }
  return text.toLowerCase().match(/[\p{L}\p{N}_]+|[^\p{L}\p{N}_\s]/gu) ?? [];
}

/**
 * Pack items in order into batches whose total token count does not exceed
 * maxTokens. Items are never split; an oversized single item is rejected.
 * @param {string[]} items
 * @param {(text: string) => string[]} [tokenize]
 * @param {number} maxTokens
 * @returns {string[][]}
 */
export function tokenBatches(items, tokenize = simpleTokenize, maxTokens) {
  if (!Array.isArray(items)) {
    throw new TypeError('items must be an array');
  }
  if (typeof tokenize !== 'function') {
    throw new TypeError('tokenize must be a function');
  }
  if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
    throw new RangeError(`maxTokens must be a positive integer (got ${String(maxTokens)})`);
  }

  const result = [];
  let current = [];
  let used = 0;

  for (const [i, item] of items.entries()) {
    const tokens = tokenize(item);
    if (!Array.isArray(tokens)) {
      throw new TypeError(`tokenize(item) must return an array of tokens (item ${i})`);
    }
    const count = tokens.length;
    if (count > maxTokens) {
      throw new RangeError(
        `item ${i} needs ${count} tokens, which exceeds maxTokens=${maxTokens}; split or reject it first`,
      );
    }
    if (current.length > 0 && used + count > maxTokens) {
      result.push(current);
      current = [];
      used = 0;
    }
    current.push(item);
    used += count;
  }

  if (current.length > 0) result.push(current);
  return result;
}
