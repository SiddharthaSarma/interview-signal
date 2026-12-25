/**
 * Deterministic retrieval building blocks for the LP-04 RAG debugging lab.
 *
 * - Lexical: BM25-lite over title + content tokens.
 * - Dense: a *fake* deterministic "embedding" (bag-of-words count cosine over
 *   the document vocabulary). It is a stand-in for a real embedding model so
 *   the same hybrid/RRF code path runs offline; it is not a semantic model.
 * - Hybrid: reciprocal-rank fusion (RRF, k = 60) over the two rankings.
 *
 * Everything here is synthetic teaching code: no external dependencies, no
 * network, no real model or index.
 */

export const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'to', 'of',
  'and', 'or', 'for', 'in', 'on', 'at', 'by', 'with', 'from', 'as', 'into', 'about',
  'do', 'does', 'did', 'i', 'we', 'you', 'he', 'she', 'it', 'they', 'this', 'that',
  'these', 'those', 'what', 'which', 'who', 'whom', 'whose', 'why', 'how', 'many',
  'much', 'have', 'has', 'had', 'can', 'could', 'should', 'would', 'will', 'my',
  'our', 'your', 'their', 'its', 'there', 'here', 'when', 'where', 'if', 'then',
  'than', 'so', 'not', 'no', 'but', 'all', 'any', 'each', 'per', 'give',
]);

const TOKEN_RE = /[a-z0-9]+(?:-[a-z0-9]+)*/g;

/** Lowercase word tokens; keeps hyphenated compounds and digits (ap-south, 1-hour, 480). */
export function tokenize(text) {
  return String(text ?? '').toLowerCase().match(TOKEN_RE) ?? [];
}

/** Unique content tokens of a question after stopword removal. */
export function queryTokens(query) {
  return [...new Set(tokenize(query).filter((token) => !STOPWORDS.has(token)))];
}

/** Tokens indexed for a document: title + content. */
export function docTokens(doc) {
  return tokenize(`${doc.title} ${doc.content}`);
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

/** BM25-lite lexical ranking over title + content. */
export function lexicalRank(corpus, tokens) {
  const k1 = 1.2;
  const b = 0.75;
  const entries = corpus.map((doc) => {
    const toks = docTokens(doc);
    const tf = new Map();
    for (const token of toks) tf.set(token, (tf.get(token) ?? 0) + 1);
    return { id: doc.id, len: toks.length, tf };
  });
  const n = entries.length;
  const avgLen = entries.reduce((sum, entry) => sum + entry.len, 0) / (n || 1);
  const df = new Map();
  for (const entry of entries) {
    for (const token of entry.tf.keys()) df.set(token, (df.get(token) ?? 0) + 1);
  }
  const rows = entries.map((entry) => {
    let score = 0;
    for (const token of tokens) {
      const tf = entry.tf.get(token) ?? 0;
      if (!tf) continue;
      const dfq = df.get(token) ?? 0;
      const idf = Math.log(1 + (n - dfq + 0.5) / (dfq + 0.5));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * entry.len) / (avgLen || 1))));
    }
    return { id: entry.id, score: round6(score) };
  });
  return rows.sort((a, b2) => b2.score - a.score || a.id.localeCompare(b2.id));
}

function tokenCounts(tokens) {
  const counts = new Map();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  return counts;
}

/** Cosine similarity of bag-of-words count vectors (fake "dense" score). */
function cosineCounts(a, b) {
  let dot = 0;
  for (const [token, count] of a.entries()) {
    if (b.has(token)) dot += count * b.get(token);
  }
  let na = 0;
  let nb = 0;
  for (const count of a.values()) na += count * count;
  for (const count of b.values()) nb += count * count;
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

/** Fake "dense" ranking: cosine similarity of bag-of-words count vectors. */
export function denseRank(corpus, query) {
  const queryCounts = tokenCounts(queryTokens(query));
  const rows = corpus.map((doc) => ({
    id: doc.id,
    score: round6(cosineCounts(queryCounts, tokenCounts(docTokens(doc)))),
  }));
  return rows.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/**
 * Hybrid RRF retrieval: returns the top-K documents with their fused score and
 * the rank each candidate achieved in the lexical and dense lists.
 */
export function retrieve(corpus, query, { topK = 5 } = {}) {
  const qTokens = queryTokens(query);
  const lexical = lexicalRank(corpus, qTokens);
  const dense = denseRank(corpus, query);
  const fused = new Map();
  lexical.forEach((row, index) => {
    fused.set(row.id, (fused.get(row.id) ?? 0) + 1 / (60 + index + 1));
  });
  dense.forEach((row, index) => {
    fused.set(row.id, (fused.get(row.id) ?? 0) + 1 / (60 + index + 1));
  });
  const byId = new Map(corpus.map((doc) => [doc.id, doc]));
  return [...fused.entries()]
    .map(([id, score]) => ({
      id,
      score: round6(score),
      doc: byId.get(id),
      lexicalRank: lexical.findIndex((row) => row.id === id) + 1,
      denseRank: dense.findIndex((row) => row.id === id) + 1,
    }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, topK);
}
