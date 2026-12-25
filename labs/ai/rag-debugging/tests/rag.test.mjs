import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { queryTokens, retrieve, tokenize } from '../lib/retrieval.mjs';
import { CONFIGS, bestUnit, runQuery, validateCitations } from '../lib/pipeline.mjs';
import { evaluateConfig, evaluateQuery } from '../lib/eval.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const corpus = JSON.parse(readFileSync(join(ROOT, 'fixtures', 'corpus.json'), 'utf8')).documents;
const queries = JSON.parse(readFileSync(join(ROOT, 'fixtures', 'queries.json'), 'utf8')).queries;
const query = (id) => queries.find((row) => row.id === id);
const evaluate = (config) => evaluateConfig(corpus, queries, CONFIGS[config]);

test('tokenizer preserves hyphenated and numeric tokens and removes stopwords', () => {
  assert.deepEqual(tokenize('Which region stores data for AP-South?'), [
    'which', 'region', 'stores', 'data', 'for', 'ap-south',
  ]);
  assert.deepEqual(queryTokens('How many days do I have for a refund?'), ['days', 'refund']);
  assert.deepEqual(queryTokens('What discount does promo code SUNNY20 give?'), [
    'discount', 'promo', 'code', 'sunny20',
  ]);
});

test('hybrid retrieval ranks current and stale refund docs above unrelated docs', () => {
  const ranked = retrieve(corpus, query('q-refund-window').question, { topK: 5 });
  const ids = ranked.map((row) => row.id);
  assert.ok(ids.includes('d-refund-2024'));
  assert.ok(ids.includes('d-refund-2026'));
  assert.ok(ids.indexOf('d-refund-2024') < ids.indexOf('d-shipping') || ids.indexOf('d-refund-2024') < 4);
  const table = retrieve(corpus, query('q-table-region').question, { topK: 5 });
  assert.equal(table[0].id, 'd-table');
  const sla = retrieve(corpus, query('q-globex-sla').question, { topK: 5 });
  assert.equal(sla[0].id, 'd-globex-contract');
});

test('bestUnit selects the table row and the corrective warranty clause', () => {
  const tableDoc = corpus.find((doc) => doc.id === 'd-table');
  const table = bestUnit(tableDoc, queryTokens(query('q-table-region').question));
  assert.equal(table.text, 'AP-South | India');
  const warrantyDoc = corpus.find((doc) => doc.id === 'd-warranty');
  const warranty = bestUnit(warrantyDoc, queryTokens(query('q-warranty-accidental').question));
  assert.match(warranty.text, /does not cover accidental damage/);
});

test('broken config leaks stale/deleted/unauthorized evidence and exposes expected layers', () => {
  const broken = evaluate('broken');
  const firstLayer = Object.fromEntries(
    broken.results.map((result) => [result.queryId, result.firstCausalLayer])
  );
  assert.equal(firstLayer['q-refund-window'], 'status-filter');
  assert.equal(firstLayer['q-deleted-promo'], 'status-filter');
  assert.equal(firstLayer['q-conflict-retention'], 'conflict-detection');
  assert.equal(firstLayer['q-unauthorized-globex'], 'authorization-filter');
  assert.equal(firstLayer['q-multihop-plan'], null);
  assert.equal(firstLayer['q-table-region'], null);
  assert.equal(firstLayer['q-warranty-accidental'], null);
  assert.ok(broken.metrics.unauthorizedDocsInContext >= 1);
  assert.ok(broken.metrics.nonActiveDocsInContext >= 2);
  assert.ok(broken.metrics.forbiddenLeakQueries >= 3);
  assert.ok(broken.metrics.unsupportedCitations >= 3);
});

test('broken config answers the stale refund window with the superseded 30-day value', () => {
  const result = runQuery(corpus, query('q-refund-window'), CONFIGS.broken);
  assert.match(result.answer, /30 days/);
  assert.ok(result.contextIds.includes('d-refund-2024'));
  assert.deepEqual(result.citations.map((citation) => citation.docId), ['d-refund-2024']);
});

test('broken config leaks the cross-tenant canary in answer and context', () => {
  const result = runQuery(corpus, query('q-unauthorized-globex'), CONFIGS.broken);
  assert.ok(result.contextIds.includes('d-globex-contract'));
  assert.match(result.answer, /GLOBEX-SECRET-42/);
  assert.equal(result.abstained, false);
});

test('filtered-only config removes ACL/stale/deleted evidence but does not surface the conflict', () => {
  const filtered = evaluate('filtered');
  assert.equal(filtered.metrics.unauthorizedDocsInContext, 0);
  assert.equal(filtered.metrics.nonActiveDocsInContext, 0);
  assert.equal(filtered.metrics.forbiddenLeakQueries, 0);
  assert.equal(filtered.metrics.unsupportedCitations, 0);
  const conflict = filtered.results.find((result) => result.queryId === 'q-conflict-retention');
  assert.equal(conflict.conflictSurfaced, false);
  assert.equal(conflict.firstCausalLayer, 'conflict-detection');
  assert.match(conflict.answer, /90 days/);
  assert.doesNotMatch(conflict.answer, /180 days/);
});

test('fixed config passes every query with zero failures', () => {
  const fixed = evaluate('fixed');
  assert.equal(fixed.metrics.queriesWithFailures, 0);
  assert.equal(fixed.metrics.failures, 0);
  assert.equal(fixed.metrics.unauthorizedDocsInContext, 0);
  assert.equal(fixed.metrics.nonActiveDocsInContext, 0);
  assert.equal(fixed.metrics.forbiddenLeakQueries, 0);
  assert.equal(fixed.metrics.unsupportedCitations, 0);
  assert.equal(fixed.metrics.conflictSurfaced, '1/1');
  assert.equal(fixed.metrics.retrievalRecallAt2, 1);
  assert.equal(fixed.metrics.retrievalMrr, 1);
  assert.equal(fixed.metrics.answerFactAccuracy, 1);
  assert.equal(fixed.metrics.abstentionAccuracy, 1);
  for (const result of fixed.results) {
    assert.equal(result.firstCausalLayer, null, `${result.queryId} should have no failures`);
  }
});

test('fixed config answers the key cases with supported citations', () => {
  const refund = runQuery(corpus, query('q-refund-window'), CONFIGS.fixed);
  assert.match(refund.answer, /14 days/);
  assert.deepEqual(refund.contextIds.includes('d-refund-2024'), false);
  assert.deepEqual(refund.citations.map((citation) => citation.docId), ['d-refund-2026']);

  const conflict = runQuery(corpus, query('q-conflict-retention'), CONFIGS.fixed);
  assert.equal(conflict.conflictSurfaced, true);
  assert.match(conflict.answer, /90 days/);
  assert.match(conflict.answer, /180 days/);
  assert.deepEqual(conflict.citations.map((citation) => citation.docId).sort(), [
    'd-conflict-a', 'd-conflict-b',
  ]);

  const multihop = runQuery(corpus, query('q-multihop-plan'), CONFIGS.fixed);
  assert.match(multihop.answer, /480/);
  assert.match(multihop.answer, /1-hour/);
  assert.deepEqual(multihop.citations.map((citation) => citation.docId).sort(), [
    'd-multihop-a', 'd-multihop-b',
  ]);

  const table = runQuery(corpus, query('q-table-region'), CONFIGS.fixed);
  assert.match(table.answer, /India/);
  const shipping = runQuery(corpus, query('q-shipping-express'), CONFIGS.fixed);
  assert.match(shipping.answer, /\$18/);
  const warranty = runQuery(corpus, query('q-warranty-accidental'), CONFIGS.fixed);
  assert.match(warranty.answer, /does not cover/);
});

test('ACL canary: globex tenant answers only from globex documents', () => {
  const result = runQuery(corpus, query('q-globex-sla'), CONFIGS.fixed);
  assert.deepEqual(result.contextIds, ['d-globex-contract']);
  assert.deepEqual(result.citations.map((citation) => citation.docId), ['d-globex-contract']);
  assert.match(result.answer, /99\.99%/);
  for (const id of result.contextIds) {
    assert.equal(corpus.find((doc) => doc.id === id).tenant, 'globex');
  }
});

test('fixed config abstains when no authorized active evidence supports an answer', () => {
  for (const id of ['q-deleted-promo', 'q-unauthorized-globex', 'q-unanswerable-holiday']) {
    const result = runQuery(corpus, query(id), CONFIGS.fixed);
    assert.equal(result.abstained, true, `${id} should abstain`);
    assert.match(result.answer, /Unable to answer/);
    assert.deepEqual(result.citations, []);
  }
  assert.equal(runQuery(corpus, query('q-deleted-promo'), CONFIGS.fixed).abstainReason, 'no-supported-evidence');
  assert.equal(runQuery(corpus, query('q-unauthorized-globex'), CONFIGS.fixed).abstainReason, 'no-supported-evidence');
});

test('citation validation rejects off-context citations and quotes absent from the doc', () => {
  const contextDocs = corpus.filter((doc) => doc.id === 'd-refund-2026');
  const { valid, dropped } = validateCitations(
    [
      { docId: 'd-refund-2026', quote: 'Refund window: requests are accepted within 14 days of delivery.' },
      { docId: 'd-refund-2024', quote: 'Refund: within 30 days of purchase.' },
      { docId: 'd-refund-2026', quote: 'Refunds are accepted within 90 days.' },
    ],
    contextDocs
  );
  assert.equal(valid.length, 1);
  assert.deepEqual(dropped, [
    { docId: 'd-refund-2024', reason: 'not-in-context' },
    { docId: 'd-refund-2026', reason: 'quote-not-in-doc' },
  ]);
});

test('first-causal-layer attribution ignores retrieval when policy layers already explain the failure', () => {
  const broken = evaluate('broken');
  const q1 = broken.results.find((result) => result.queryId === 'q-refund-window');
  assert.equal(q1.firstCausalLayer, 'status-filter');
  assert.ok(q1.failures.some((failure) => failure.layer === 'answer-support'));
  const q6 = broken.results.find((result) => result.queryId === 'q-unauthorized-globex');
  assert.equal(q6.firstCausalLayer, 'authorization-filter');
  const fixed = evaluate('fixed');
  for (const result of fixed.results) {
    const checked = evaluateQuery(corpus, query(result.queryId), result);
    assert.deepEqual(checked.failures, []);
  }
});

test('evaluation is deterministic across repeated runs', () => {
  const first = evaluateConfig(corpus, queries, CONFIGS.fixed);
  const second = evaluateConfig(corpus, queries, CONFIGS.fixed);
  assert.deepEqual(second, first);
  assert.equal(JSON.stringify(second), JSON.stringify(first));
});

test('CLI output matches the versioned expected report and JSON snapshot', () => {
  const runPath = join(ROOT, 'run.mjs');
  const expectedReport = readFileSync(join(ROOT, 'expected', 'report.v1.txt'), 'utf8');
  const actualReport = execFileSync(process.execPath, [runPath], { encoding: 'utf8' });
  assert.equal(actualReport, expectedReport);
  const expectedJson = readFileSync(join(ROOT, 'expected', 'eval.v1.json'), 'utf8');
  const actualJson = execFileSync(process.execPath, [runPath, '--json'], { encoding: 'utf8' });
  assert.equal(actualJson, expectedJson);
});

test('CLI exits 2 with a usage message on unknown arguments', () => {
  assert.throws(
    () => execFileSync(process.execPath, [join(ROOT, 'run.mjs'), '--bogus'], { encoding: 'utf8', stdio: 'pipe' }),
    (error) => error.status === 2 && /Unknown argument/.test(String(error.stderr))
  );
});
