import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NODE_VERSION_VALIDATED,
  PINNED_PACKAGES,
  PIN_SOURCES,
  PRIMARY_DOCS,
  PYTHON_NOTE,
  SNAPSHOT_DATE
} from '../src/pinned-versions.mjs';

const matrix = JSON.parse(readFileSync(new URL('../fixtures/provider-differences.json', import.meta.url), 'utf8'));
const REQUIRED_FIELDS = ['id', 'api', 'toolCalling', 'structuredOutput', 'streaming', 'cancellation', 'sources'];
const REQUIRED_TOPICS = ['toolCalling', 'structuredOutput', 'streaming', 'cancellation'];

test('version pins are dated, concrete, and consistent with registry evidence', () => {
  assert.equal(SNAPSHOT_DATE, '2026-12-24');
  assert.equal(NODE_VERSION_VALIDATED, 'v22.22.1');
  assert.ok(Object.keys(PINNED_PACKAGES).length >= 4);
  for (const [name, info] of Object.entries(PINNED_PACKAGES)) {
    assert.match(info.version, /^\d+\.\d+\.\d+$/, `${name} version is exact semver, not a range`);
    assert.ok(!Number.isNaN(Date.parse(info.publishedAt)), `${name} publish timestamp`);
    assert.ok(Date.parse(info.publishedAt) <= Date.parse(`${SNAPSHOT_DATE}T23:59:59Z`), `${name} was published by snapshot date`);
  }
  // Package names/versions in PIN_SOURCES match PINNED_PACKAGES and are dated.
  assert.equal(PIN_SOURCES.length, Object.keys(PINNED_PACKAGES).length);
  for (const source of PIN_SOURCES) {
    const pinned = PINNED_PACKAGES[source.package];
    assert.ok(pinned, `${source.package} is a pinned package`);
    assert.equal(source.version, pinned.version);
    assert.equal(source.publishedAt, pinned.publishedAt);
    assert.equal(source.checkedOn, SNAPSHOT_DATE);
    assert.match(source.registryUrl, /^https:\/\/registry\.npmjs\.org\//);
  }
  assert.deepEqual(
    PIN_SOURCES.map((source) => [source.package, source.version]),
    [
      ['@langchain/langgraph', '1.8.2'],
      ['@langchain/core', '1.5.7'],
      ['@langchain/langgraph-checkpoint', '1.2.3'],
      ['langchain', '1.6.14']
    ]
  );
  // The lab targets the JS packages; Python is explicitly not pinned here.
  assert.match(PYTHON_NOTE, /NOT pinned|not pinned/i);
  for (const url of Object.values(PRIMARY_DOCS)) assert.match(url, /^https:\/\//);
});

test('provider differences matrix: every provider covers tools, structured output, streaming, cancellation with dated sources', () => {
  assert.equal(matrix.snapshotDate, SNAPSHOT_DATE);
  assert.ok(Array.isArray(matrix.providers) && matrix.providers.length >= 4);
  assert.ok(matrix.frameworkNotes.length >= 3);
  assert.ok(matrix.frameworkNotes.some((note) => /tool call/i.test(note) && /proposal|authoriz/i.test(note)));
  assert.ok(matrix.frameworkNotes.some((note) => /stream|connection/i.test(note)));

  const ids = new Set();
  for (const provider of matrix.providers) {
    assert.equal(typeof provider.id, 'string');
    assert.ok(!ids.has(provider.id), `duplicate provider id ${provider.id}`);
    ids.add(provider.id);
    for (const field of REQUIRED_FIELDS) {
      assert.ok(field in provider, `${provider.id}: missing ${field}`);
      if (field !== 'sources' && field !== 'id') assert.ok(typeof provider[field] === 'string' && provider[field].length >= 40, `${provider.id}.${field} should be substantive`);
    }
    assert.ok(Array.isArray(provider.sources) && provider.sources.length >= 2, `${provider.id}: at least two primary sources`);
    for (const source of provider.sources) {
      assert.match(source.url, /^https:\/\//, `${provider.id}: https source`);
      assert.equal(source.accessed, SNAPSHOT_DATE, `${provider.id}: source is dated to the snapshot`);
      assert.ok(typeof source.title === 'string' && source.title.length > 0);
    }
    // Sources should include docs for tool calling, structured output and streaming where applicable.
    const urls = provider.sources.map((source) => source.url).join(' ');
    assert.match(urls, /tool|function/i, `${provider.id}: tool/function docs`);
    assert.match(urls, /structured|output/i, `${provider.id}: structured-output docs`);
    assert.match(urls, /stream/i, `${provider.id}: streaming docs`);
  }
  assert.deepEqual([...ids].sort(), ['anthropic', 'google-gemini', 'openai', 'vllm-self-hosted']);

  // The matrix should surface the differences that change application design,
  // not just list provider names: argument delivery, schema support, terminal
  // semantics and cancellation caveats.
  const allText = matrix.providers.map((provider) => REQUIRED_TOPICS.map((field) => provider[field]).join(' ')).join(' ');
  assert.match(allText, /fragment|partial JSON|partial.*delta|deltas/i, 'streamed tool arguments are fragmented somewhere');
  assert.match(allText, /idempotency/i, 'cancellation/retry guidance names idempotency');
  assert.match(allText, /validate|validation/i, 'structured output requires validation outside the model');
  assert.match(allText, /authoriz/i, 'tool calls are proposals requiring authorization');
  // vLLM row is pinned to engine-version facts from the dated docs.
  const vllm = matrix.providers.find((provider) => provider.id === 'vllm-self-hosted');
  assert.match(vllm.structuredOutput, /v0\.12\.0/);
  assert.match(vllm.structuredOutput, /v0\.35\.0/);
  assert.match(vllm.toolCalling, /--enable-auto-tool-choice/);
  assert.match(vllm.toolCalling, /--tool-call-parser/);
  // Anthropic row reflects the docs consulted on the snapshot date.
  const anthropic = matrix.providers.find((provider) => provider.id === 'anthropic');
  assert.match(anthropic.structuredOutput, /output_config\.format/);
  assert.match(anthropic.toolCalling, /input_schema/);
  assert.match(anthropic.toolCalling, /tool_result/);
  assert.match(anthropic.streaming, /input_json_delta|partial JSON/i);
  // OpenAI row names client-abort uncertainty rather than promising cancellation.
  const openai = matrix.providers.find((provider) => provider.id === 'openai');
  assert.match(openai.cancellation, /not assume|do not assume|not proof/i);
});
