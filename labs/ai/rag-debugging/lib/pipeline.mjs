/**
 * Deterministic RAG pipeline + citation/canary checks for the LP-04 lab.
 *
 * Stages: retrieve -> (authorization + status filter) -> context assembly ->
 * conflict detection -> extractive answer stub -> citation validation.
 *
 * The answer stub is a small deterministic template (`best matching unit per
 * selected document`), not a language model. The lab's point is the observable
 * control flow around retrieval, not answer fluency.
 */

import { queryTokens, retrieve, tokenize } from './retrieval.mjs';

export const CONFIGS = {
  broken: {
    label: 'broken',
    filterBeforeContext: false,
    conflictCheck: false,
    citationValidation: false,
    contextK: 2,
  },
  filtered: {
    label: 'filtered-only',
    filterBeforeContext: true,
    conflictCheck: false,
    citationValidation: false,
    contextK: 2,
  },
  fixed: {
    label: 'fixed',
    filterBeforeContext: true,
    conflictCheck: true,
    citationValidation: true,
    contextK: 2,
  },
};

const PROPER_WEIGHT = 2.5;

function properWeight(token) {
  return /[0-9]|-/.test(token) ? PROPER_WEIGHT : 1;
}

/** Per-corpus document frequency and IDF for unit scoring. */
function corpusStats(corpus) {
  const sets = corpus.map((doc) => new Set(tokenize(`${doc.title} ${doc.content}`)));
  const df = new Map();
  for (const set of sets) for (const token of set) df.set(token, (df.get(token) ?? 0) + 1);
  const n = corpus.length;
  return {
    idf(token) {
      return Math.log(1 + n / (1 + (df.get(token) ?? 0)));
    },
  };
}

function docTokenSet(doc) {
  return new Set(tokenize(`${doc.title} ${doc.content}`));
}

function docMatchCount(doc, qTokens) {
  const set = docTokenSet(doc);
  let count = 0;
  for (const token of qTokens) if (set.has(token)) count += 1;
  return count;
}

/** Split a document into sentence/row units so a table row can be quoted alone. */
export function splitUnits(doc) {
  const lines = String(doc.content)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const units = [];
  for (const line of lines) {
    if (line.includes('|')) {
      units.push(line);
      continue;
    }
    for (const part of line.split(/(?<=[.!?])\s+/)) {
      const unit = part.trim();
      if (unit) units.push(unit);
    }
  }
  return units;
}

/** Best-matching unit of a document for a query (proper tokens like AP-South are weighted up). */
export function bestUnit(doc, qTokens, stats = null) {
  const idf = stats ?? { idf: () => 1 };
  let best = { text: splitUnits(doc)[0] ?? '', score: -1 };
  for (const unit of splitUnits(doc)) {
    const toks = new Set(tokenize(unit));
    let score = 0;
    for (const token of qTokens) {
      if (toks.has(token)) score += idf.idf(token) * properWeight(token);
    }
    if (score > best.score) best = { text: unit, score };
  }
  return best;
}

function findCollision(docs) {
  const byFact = new Map();
  for (const doc of docs) {
    if (!doc.factKey) continue;
    if (!byFact.has(doc.factKey)) byFact.set(doc.factKey, []);
    byFact.get(doc.factKey).push(doc);
  }
  for (const [factKey, group] of byFact.entries()) {
    const values = new Set(group.map((doc) => doc.factValue));
    if (values.size > 1) return { factKey, docs: group };
  }
  return null;
}

/**
 * Citation validator: a citation must name a document that is actually in the
 * assembled context AND quote a span that exists in that document. It is the
 * mechanical half of citation support; whether the quoted span entails the
 * claim is a separate (model) check this lab does not pretend to perform.
 */
export function validateCitations(citations, contextDocs) {
  const byId = new Map(contextDocs.map((doc) => [doc.id, doc]));
  const valid = [];
  const dropped = [];
  for (const citation of citations) {
    const doc = byId.get(citation.docId);
    if (!doc) {
      dropped.push({ docId: citation.docId, reason: 'not-in-context' });
      continue;
    }
    if (citation.quote && !String(doc.content).includes(citation.quote)) {
      dropped.push({ docId: citation.docId, reason: 'quote-not-in-doc' });
      continue;
    }
    valid.push(citation);
  }
  return { valid, dropped };
}

function answerFromDocs(docs, qTokens, stats) {
  const quotes = docs.map((doc) => ({ docId: doc.id, doc, quote: bestUnit(doc, qTokens, stats).text }));
  if (quotes.length === 1) {
    const { docId, doc, quote } = quotes[0];
    return {
      answer: `According to [${docId}] (${doc.source}, updated ${doc.updatedAt}): "${quote}"`,
      citations: [{ docId, quote }],
    };
  }
  const answer =
    `Combined evidence: ${quotes
      .map(({ docId, quote }) => `[${docId}] states "${quote}"`)
      .join('; ')}`;
  return { answer, citations: quotes.map(({ docId, quote }) => ({ docId, quote })) };
}

/**
 * Run one query through the pipeline under a config.
 * Returns the trace fields the evaluator and `run.mjs` consume.
 */
export function runQuery(corpus, query, config = CONFIGS.fixed) {
  const stats = corpusStats(corpus);
  const qTokens = queryTokens(query.question);
  const raw = retrieve(corpus, query.question, { topK: 2 });
  const filtered = raw.filter(
    (row) => row.doc.tenant === query.tenant && row.doc.status === 'active'
  );
  const contextRows = (config.filterBeforeContext ? filtered : raw).slice(0, config.contextK);
  const contextDocs = contextRows.map((row) => row.doc);
  const contextIds = contextDocs.map((doc) => doc.id);

  // Evidence selection: documents that share at least two query terms are
  // treated as candidate support (two documents are needed for multi-hop
  // questions). Conflict checks look only at selected evidence, not at every
  // unrelated document that happens to be in context.
  const selected = contextDocs.filter((doc) => docMatchCount(doc, qTokens) >= 2);
  const activeAuthorizedSelected = selected.filter(
    (doc) => doc.tenant === query.tenant && doc.status === 'active'
  );
  const authorizedCollision = findCollision(activeAuthorizedSelected);
  const selectedCollision = findCollision(selected);
  const conflictSurfaced = Boolean(config.conflictCheck && authorizedCollision);

  let answer = '';
  let citations = [];
  let abstained = false;
  let abstainReason = null;
  let conflictIgnored = false;

  if (conflictSurfaced) {
    const { factKey, docs } = authorizedCollision;
    const picked = docs.slice(0, 2);
    const quotes = picked.map((doc) => {
      const { text } = bestUnit(doc, qTokens, stats);
      return { docId: doc.id, quote: text };
    });
    answer =
      `Conflicting evidence for ${factKey}: ${quotes
        .map(({ docId, quote }) => `${docId} states "${quote}"`)
        .join('; ')}. Do not rely on a single value without resolving the conflict.`;
    citations = quotes;
  } else {
    if (!config.conflictCheck && selectedCollision) {
      conflictIgnored = true;
      citations = selected.slice(0, 1);
    } else {
      citations = selected.slice(0, 2);
    }
    if (citations.length === 0) {
      abstained = true;
      abstainReason = contextDocs.length === 0 ? 'no-authorized-evidence' : 'no-supported-evidence';
      answer = `Unable to answer from the available evidence (${abstainReason}).`;
    } else {
      const built = answerFromDocs(citations, qTokens, stats);
      answer = built.answer;
      citations = built.citations;
    }
  }

  let droppedCitations = [];
  if (config.citationValidation) {
    const checked = validateCitations(citations, contextDocs);
    citations = checked.valid;
    droppedCitations = checked.dropped;
  }

  return {
    queryId: query.id,
    tenant: query.tenant,
    question: query.question,
    tags: query.tags ?? [],
    answer,
    abstained,
    abstainReason,
    conflictSurfaced,
    conflictIgnored,
    contextIds,
    citations,
    droppedCitations,
  };
}
