// Cosine similarity and top-k retrieval reference for
// content/ai-coding-interviews.md ("Cosine Similarity and Top-k Retrieval").
//
// Contract mirrored in the chapter:
//   - vectors must be non-empty, same-length, finite numeric arrays
//   - zero-norm vectors are rejected (cosine similarity is undefined)
//   - top-k scores all documents, rejects invalid k, and breaks score ties by
//     ascending document index (deterministic)
//   - output is [{ index, score }, ...] ordered best-first
// Scores are returned as computed; identical vectors can produce 1 + 1e-16 due
// to floating-point rounding. Clamp at the presentation layer if you need
// probabilities in [0, 1].

function assertFiniteVector(vector, name) {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new RangeError(`${name} must be a non-empty numeric array`);
  }
  for (const value of vector) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new RangeError(`${name} must contain only finite numbers`);
    }
  }
}

function norm(vector) {
  return Math.hypot(...vector);
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

/**
 * @param {number[]} a
 * @param {number[]} b
 * @returns {number}
 */
export function cosineSimilarity(a, b) {
  assertFiniteVector(a, 'a');
  assertFiniteVector(b, 'b');
  if (a.length !== b.length) {
    throw new RangeError(`vectors must have the same dimension (got ${a.length} and ${b.length})`);
  }
  const denom = norm(a) * norm(b);
  if (denom === 0) {
    throw new RangeError('cosine similarity is undefined for zero vectors');
  }
  return dot(a, b) / denom;
}

/**
 * @param {number[]} query
 * @param {number[][]} docVectors
 * @param {number} k
 * @returns {{ index: number, score: number }[]}
 */
export function topKRetrieval(query, docVectors, k) {
  assertFiniteVector(query, 'query');
  if (!Array.isArray(docVectors) || docVectors.length === 0) {
    throw new RangeError('docVectors must be a non-empty array of vectors');
  }
  for (const [i, row] of docVectors.entries()) {
    assertFiniteVector(row, `docVectors[${i}]`);
    if (row.length !== query.length) {
      throw new RangeError(`query and documents must have the same dimension (got ${query.length} and ${row.length})`);
    }
  }
  if (!Number.isInteger(k) || k < 1 || k > docVectors.length) {
    throw new RangeError(`k must be an integer in [1, ${docVectors.length}] (got ${String(k)})`);
  }

  const qNorm = norm(query);
  const docNorms = docVectors.map((row) => norm(row));
  if (qNorm === 0 || docNorms.some((value) => value === 0)) {
    throw new RangeError('cosine similarity is undefined for zero vectors');
  }

  const scored = docVectors.map((row, index) => ({
    index,
    score: dot(row, query) / (docNorms[index] * qNorm),
  }));
  // Score descending, then index ascending for deterministic ties.
  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
  return scored.slice(0, k);
}
