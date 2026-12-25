#!/usr/bin/env node
/**
 * LP-04 — RAG baseline and broken-trace debugging lab (synthetic fixtures).
 *
 * Usage:
 *   node labs/ai/rag-debugging/run.mjs          # human-readable report
 *   node labs/ai/rag-debugging/run.mjs --json   # machine-readable report
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIGS } from './lib/pipeline.mjs';
import { evaluateConfig } from './lib/eval.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const corpusFile = JSON.parse(readFileSync(join(HERE, 'fixtures', 'corpus.json'), 'utf8'));
const queriesFile = JSON.parse(readFileSync(join(HERE, 'fixtures', 'queries.json'), 'utf8'));
const corpus = corpusFile.documents;
const queries = queriesFile.queries;

const json = process.argv.includes('--json');
const unknown = process.argv.slice(2).filter((arg) => arg !== '--json');
if (unknown.length > 0) {
  console.error(`Unknown argument(s): ${unknown.join(' ')}\nUsage: node labs/ai/rag-debugging/run.mjs [--json]`);
  process.exit(2);
}

const ORDER = ['broken', 'filtered', 'fixed'];
const evaluated = Object.fromEntries(
  ORDER.map((key) => [key, evaluateConfig(corpus, queries, CONFIGS[key])])
);

if (json) {
  const payload = {
    synthetic: true,
    note: 'Synthetic fixture and deterministic harness; not real retrieval, not a real LLM and not a benchmark.',
    corpus: { documents: corpus.length, tenants: [...new Set(corpus.map((doc) => doc.tenant))].sort() },
    queries: queries.length,
    configs: evaluated,
  };
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

const lines = [];
const push = (line = '') => lines.push(line);

push('LP-04 — RAG baseline and broken-trace debugging lab');
push('Synthetic fixture: fictional tenants/policies; fake dense scorer; deterministic answer stub. Not a benchmark.');
push(`corpus: ${corpus.length} documents (tenants: ${[...new Set(corpus.map((doc) => doc.tenant))].sort().join(', ')}), ${queries.length} labeled queries`);
push('');
push('Evaluation on the fixed query set (higher is better except failure/leak counts)');
push('');

const columns = [
  ['retrievalRecallAt2', 'context recall@2 (answerable)'],
  ['retrievalMrr', 'context MRR (answerable)'],
  ['answerFactAccuracy', 'answer fact accuracy'],
  ['abstentionAccuracy', 'abstention accuracy'],
  ['conflictSurfaced', 'conflict surfaced'],
  ['forbiddenLeakQueries', 'forbidden-leak queries'],
  ['unauthorizedDocsInContext', 'unauthorized docs in context'],
  ['nonActiveDocsInContext', 'stale/deleted docs in context'],
  ['unsupportedCitations', 'unsupported citations'],
  ['queriesWithFailures', 'queries with failures'],
];
const labelWidth = Math.max(...columns.map(([, label]) => label.length), 30) + 2;
push(`${'metric'.padEnd(labelWidth)}${ORDER.map((key) => evaluated[key].config.padStart(15)).join('')}`);
for (const [metric, label] of columns) {
  push(
    `${label.padEnd(labelWidth)}${ORDER.map((key) => String(evaluated[key].metrics[metric]).padStart(15)).join('')}`
  );
}
push('');
push('Retrieval is measured over authorized, active context only (context recall@2 / MRR on answerable queries).');
push('Answer/citation quality is measured separately from the policy invariants (ACL, active-only, conflict, citations).');
push('A citation is supported only when it names a doc in context, quotes text that exists in that doc, and the doc is active + same-tenant.');
push('');
push('Broken-config failure report (first causal layer per failing query)');
push('');
for (const result of evaluated.broken.results) {
  if (result.failures.length === 0) continue;
  push(`${result.queryId} [${result.tags.join(', ')}] -> ${result.firstCausalLayer}`);
  for (const failure of result.failures) push(`  - ${failure.layer}: ${failure.detail}`);
}
push('');
push('Fixed config:');
push(`  failing queries: ${evaluated.fixed.metrics.queriesWithFailures}/${queries.length}`);
push(`  unsupported citations: ${evaluated.fixed.metrics.unsupportedCitations}/${evaluated.fixed.metrics.citationsTotal}`);
push(`  conflicts surfaced: ${evaluated.fixed.metrics.conflictSurfaced}`);
push('');
push('Change under test (one step at a time on the same fixed query set):');
push('  1. broken -> filtered-only: apply tenant ACL + active-only status filter before context assembly.');
push('  2. filtered-only -> fixed: add conflict detection and citation validation.');
push('');
push('What the numbers show (see README for the rubric):');
push('  - Filters remove stale/deleted/unauthorized evidence, but a conflicting active pair still needs explicit handling.');
push('  - Retrieval recall can look fine while policy checks fail; that is why the lab reports them separately.');
push('  - Synthetic counts are hand-checkable fixture outcomes, not production metrics.');

console.log(lines.join('\n'));
