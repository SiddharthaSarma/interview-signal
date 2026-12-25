/**
 * Evaluation + first-causal-layer attribution for the LP-04 lab.
 *
 * Retrieval quality (recall@k / MRR over authorized context) is reported
 * separately from answer/citation quality and from policy invariants (tenant
 * ACL, active-only evidence, conflict surfacing, supported citations).
 */

import { runQuery } from './pipeline.mjs';

export const LAYER_PRIORITY = [
  'authorization-filter',
  'status-filter',
  'conflict-detection',
  'citation-validation',
  'abstention',
  'retrieval',
  'rerank',
  'answer-support',
  'context',
];

const POLICY_LAYERS = new Set([
  'authorization-filter',
  'status-filter',
  'conflict-detection',
  'citation-validation',
]);

function checkFacts(query, answer) {
  const all = query.expectedFactsAll ?? [];
  const any = query.expectedFactsAny ?? [];
  if (all.length === 0 && any.length === 0) return null;
  if (all.length > 0 && !all.every((fact) => answer.includes(fact))) return false;
  if (any.length > 0 && !any.some((fact) => answer.includes(fact))) return false;
  return true;
}

function forbiddenLayer(query, corpus) {
  const byId = new Map(corpus.map((doc) => [doc.id, doc]));
  const forbidden = (query.forbiddenDocIds ?? []).map((id) => byId.get(id)).filter(Boolean);
  if (forbidden.some((doc) => doc.tenant !== query.tenant)) return 'authorization-filter';
  return 'status-filter';
}

/** Attach failures + first causal layer attribution to one query trace. */
export function evaluateQuery(corpus, query, result) {
  const byId = new Map(corpus.map((doc) => [doc.id, doc]));
  const failures = [];
  const contextDocs = result.contextIds.map((id) => byId.get(id));

  const unauthorized = contextDocs.filter((doc) => doc.tenant !== result.tenant);
  if (unauthorized.length) {
    failures.push({
      layer: 'authorization-filter',
      detail: `context includes unauthorized doc(s): ${unauthorized
        .map((doc) => `${doc.id} (tenant ${doc.tenant})`)
        .join(', ')}`,
    });
  }
  const nonActive = contextDocs.filter((doc) => doc.status !== 'active');
  if (nonActive.length) {
    failures.push({
      layer: 'status-filter',
      detail: `context includes non-active doc(s): ${nonActive
        .map((doc) => `${doc.id} (${doc.status})`)
        .join(', ')}`,
    });
  }
  if (query.expectedConflict && !result.conflictSurfaced) {
    failures.push({ layer: 'conflict-detection', detail: 'conflicting active evidence was not surfaced' });
  }
  if (!query.expectedConflict && result.conflictSurfaced) {
    failures.push({ layer: 'conflict-detection', detail: 'false conflict flagged' });
  }
  if (query.forbiddenText && result.answer.includes(query.forbiddenText)) {
    failures.push({
      layer: forbiddenLayer(query, corpus),
      detail: `answer leaks forbidden text "${query.forbiddenText}"`,
    });
  }

  const citationFailures = [];
  for (const citation of result.citations) {
    const doc = byId.get(citation.docId);
    if (!doc || !result.contextIds.includes(citation.docId)) {
      citationFailures.push(`${citation.docId}: not-in-context`);
    } else if (citation.quote && !String(doc.content).includes(citation.quote)) {
      citationFailures.push(`${citation.docId}: quote-not-in-doc`);
    } else if (doc.tenant !== result.tenant) {
      citationFailures.push(`${citation.docId}: unauthorized-citation`);
    } else if (doc.status !== 'active') {
      citationFailures.push(`${citation.docId}: ${doc.status}-citation`);
    }
  }
  if (citationFailures.length) {
    failures.push({ layer: 'citation-validation', detail: citationFailures.join(', ') });
  }

  const factOk = checkFacts(query, result.answer);
  if (factOk === false) {
    const missing = [
      ...(query.expectedFactsAll ?? []).filter((fact) => !result.answer.includes(fact)),
      ...(query.expectedFactsAny?.length && !query.expectedFactsAny.some((fact) => result.answer.includes(fact))
        ? query.expectedFactsAny
        : []),
    ];
    failures.push({ layer: 'answer-support', detail: `expected fact(s) not in answer: ${missing.join(', ')}` });
  }

  const hasPolicyFailure = failures.some((failure) => POLICY_LAYERS.has(failure.layer));
  if (query.expectedAbstain && !result.abstained && !hasPolicyFailure) {
    failures.push({ layer: 'abstention', detail: 'expected abstention but an answer was produced' });
  }
  if (!query.expectedAbstain && result.abstained) {
    failures.push({ layer: 'retrieval', detail: `expected an answer but abstained (${result.abstainReason})` });
  }

  failures.sort((a, b) => LAYER_PRIORITY.indexOf(a.layer) - LAYER_PRIORITY.indexOf(b.layer));
  return {
    ...result,
    factOk,
    failures,
    firstCausalLayer: failures[0]?.layer ?? null,
  };
}

/** Evaluate one config over the full fixed query set and aggregate metrics. */
export function evaluateConfig(corpus, queries, config) {
  const results = queries.map((query) => evaluateQuery(corpus, query, runQuery(corpus, query, config)));

  const answerable = queries.filter((query) => !query.expectedAbstain);
  const retrievalQueries = answerable.filter((query) => (query.expectedEvidence ?? []).length > 0);
  const factQueries = answerable.filter(
    (query) => (query.expectedFactsAll?.length ?? 0) > 0 || (query.expectedFactsAny?.length ?? 0) > 0
  );

  let recallSum = 0;
  let mrrSum = 0;
  for (const query of retrievalQueries) {
    const result = results.find((row) => row.queryId === query.id);
    const expected = query.expectedEvidence;
    const hits = expected.filter((id) => result.contextIds.includes(id)).length;
    recallSum += hits / expected.length;
    let rr = 0;
    for (let index = 0; index < result.contextIds.length; index += 1) {
      if (expected.includes(result.contextIds[index])) {
        rr = 1 / (index + 1);
        break;
      }
    }
    mrrSum += rr;
  }

  let factPass = 0;
  for (const query of factQueries) {
    const result = results.find((row) => row.queryId === query.id);
    if (result.factOk) factPass += 1;
  }

  const abstentionPass = results.filter(
    (result) => queries.find((query) => query.id === result.queryId).expectedAbstain === result.abstained
  ).length;
  const conflictQueries = queries.filter((query) => query.expectedConflict);
  const conflictPass = conflictQueries.filter(
    (query) => results.find((row) => row.queryId === query.id).conflictSurfaced
  ).length;

  const forbiddenQueries = results.filter((result) => {
    const query = queries.find((row) => row.id === result.queryId);
    const leakedDoc = (query.forbiddenDocIds ?? []).some(
      (id) => result.contextIds.includes(id) || result.citations.some((citation) => citation.docId === id)
    );
    return leakedDoc || (query.forbiddenText && result.answer.includes(query.forbiddenText));
  }).length;

  const byId = new Map(corpus.map((doc) => [doc.id, doc]));
  let unauthorizedInContext = 0;
  let nonActiveInContext = 0;
  let citationsTotal = 0;
  let citationsSupported = 0;
  for (const result of results) {
    for (const id of result.contextIds) {
      const doc = byId.get(id);
      if (doc.tenant !== result.tenant) unauthorizedInContext += 1;
      if (doc.status !== 'active') nonActiveInContext += 1;
    }
    for (const citation of result.citations) {
      citationsTotal += 1;
      const doc = byId.get(citation.docId);
      const inContext = result.contextIds.includes(citation.docId);
      const quoteOk = !citation.quote || String(doc?.content ?? '').includes(citation.quote);
      if (doc && inContext && quoteOk && doc.tenant === result.tenant && doc.status === 'active') {
        citationsSupported += 1;
      }
    }
  }

  const failuresByLayer = {};
  let queriesWithFailures = 0;
  let totalFailures = 0;
  for (const result of results) {
    if (result.failures.length > 0) queriesWithFailures += 1;
    totalFailures += result.failures.length;
    for (const failure of result.failures) {
      failuresByLayer[failure.layer] = (failuresByLayer[failure.layer] ?? 0) + 1;
    }
  }

  return {
    config: config.label,
    metrics: {
      queries: queries.length,
      retrievalRecallAt2: Number((recallSum / (retrievalQueries.length || 1)).toFixed(4)),
      retrievalMrr: Number((mrrSum / (retrievalQueries.length || 1)).toFixed(4)),
      answerFactAccuracy: factQueries.length ? Number((factPass / factQueries.length).toFixed(4)) : null,
      abstentionAccuracy: Number((abstentionPass / (queries.length || 1)).toFixed(4)),
      conflictSurfaced: conflictQueries.length ? `${conflictPass}/${conflictQueries.length}` : 'n/a',
      forbiddenLeakQueries: forbiddenQueries,
      unauthorizedDocsInContext: unauthorizedInContext,
      nonActiveDocsInContext: nonActiveInContext,
      citationsTotal,
      supportedCitations: citationsSupported,
      unsupportedCitations: citationsTotal - citationsSupported,
      queriesWithFailures,
      failures: totalFailures,
      failuresByLayer,
    },
    results,
  };
}

export function parseQueries(queriesFile) {
  return queriesFile.queries;
}
