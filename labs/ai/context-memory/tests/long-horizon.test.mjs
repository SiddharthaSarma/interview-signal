import test from 'node:test';
import assert from 'node:assert/strict';
import {
  simulateAll,
  runMemoryConfig,
  loadLongHorizonFixture,
  SIMULATION_CONFIGS,
  CONFIG_ORDER,
  SIMULATION_ASSUMPTIONS,
} from '../src/long-horizon.mjs';

const fixture = loadLongHorizonFixture();

function byConfig(all = simulateAll()) {
  return Object.fromEntries(all.configs.map((result) => [result.config, result]));
}

test('fixture: five synthetic sessions, six long-horizon questions, fixed start clock', () => {
  assert.equal(fixture.schema_version, 'long-horizon-sessions-v1');
  assert.equal(fixture.sessions.length, 5);
  assert.equal(fixture.scope.tenant_id, 'tenant_syn_a');
  assert.equal(fixture.start_now, 100000);
  const questions = fixture.sessions.flatMap((session) => session.turns.filter((turn) => turn.type === 'question'));
  assert.equal(questions.length, 6);
  assert.deepEqual(
    questions.map((question) => question.task_id),
    ['q_tone_s1', 'q_addr_s2', 'q_order_s2', 'q_addr_s3', 'q_order_s4', 'q_tone_s5'],
  );
  assert.match(fixture.label, /Synthetic/);
  assert.deepEqual(CONFIG_ORDER, [
    'no_long_term_memory',
    'summary_only',
    'memory_tight',
    'memory_standard',
    'memory_wide',
  ]);
  assert.equal(Object.keys(SIMULATION_CONFIGS).length, 5);
});

test('baseline (no long-term memory) passes only in-session questions; authoritative memory passes all six', () => {
  const all = simulateAll();
  const results = byConfig(all);
  const baseline = results.no_long_term_memory;
  const standard = results.memory_standard;

  assert.equal(baseline.synthetic, true);
  assert.equal(baseline.questions_total, 6);
  assert.equal(baseline.questions_passed, 3);
  assert.equal(baseline.quality, 0.5);
  assert.equal(baseline.facts_written, 0);
  assert.equal(baseline.summaries_created, 0);
  assert.equal(baseline.avg_included_memory_items, 0);
  assert.deepEqual(
    baseline.rows.map((row) => [row.task_id, row.pass]),
    [
      ['q_tone_s1', true], // s1 fact still in the recent history window
      ['q_addr_s2', false], // s1 fact is not carried into s2 without long-term memory
      ['q_order_s2', true], // s2 fact is recent within the session
      ['q_addr_s3', true], // s3 update is in the current session
      ['q_order_s4', false], // s2 fact lost across sessions
      ['q_tone_s5', false], // s1 fact lost across sessions
    ],
  );
  assert.equal(baseline.rows[0].answer, 'formal');
  assert.equal(baseline.rows[1].answer, 'unknown');
  assert.equal(baseline.rows[3].answer, '48 New Harbor Lane');

  assert.equal(standard.questions_total, 6);
  assert.equal(standard.questions_passed, 6);
  assert.equal(standard.quality, 1);
  assert.equal(standard.facts_written, 5);
  assert.equal(standard.summaries_created, 1);
  assert.equal(standard.compactions, 1);
  assert.deepEqual(
    standard.rows.map((row) => [row.task_id, row.answer, row.pass]),
    [
      ['q_tone_s1', 'formal', true],
      ['q_addr_s2', '12 Old Mill Road', true],
      ['q_order_s2', 'ord-4417', true],
      ['q_addr_s3', '48 New Harbor Lane', true],
      ['q_order_s4', 'ord-4417', true],
      ['q_tone_s5', 'formal', true],
    ],
  );
  // The superseded address is not served: s3's update replaced the s1 value.
  assert.equal(standard.rows[3].answer, '48 New Harbor Lane');
  assert.notEqual(standard.rows[3].answer, '12 Old Mill Road');
});

test('quality-cost-latency curve: memory improves quality at a cost; over-provisioning adds cost without quality', () => {
  const results = byConfig();
  const baseline = results.no_long_term_memory;
  const standard = results.memory_standard;
  const tight = results.memory_tight;
  const summaryOnly = results.summary_only;
  const wide = results.memory_wide;

  // Quality: standard >= baseline; quality saturates by standard.
  assert.ok(standard.quality > baseline.quality);
  assert.equal(wide.quality, standard.quality);
  assert.equal(wide.questions_passed, 6);
  // Cost/latency: standard pays more than baseline for the quality gain.
  assert.ok(standard.total_input_tokens > baseline.total_input_tokens);
  assert.ok(standard.estimated_input_cost_usd > baseline.estimated_input_cost_usd);
  assert.ok(standard.avg_simulated_latency_ms > baseline.avg_simulated_latency_ms);
  // Over-retrieval control: wide adds tokens, cost, and latency with no quality gain.
  assert.equal(wide.questions_passed, standard.questions_passed);
  assert.ok(wide.total_input_tokens > standard.total_input_tokens);
  assert.ok(wide.estimated_input_cost_usd > standard.estimated_input_cost_usd);
  assert.ok(wide.avg_simulated_latency_ms > standard.avg_simulated_latency_ms);
  assert.ok(wide.total_memory_slot_tokens > standard.total_memory_slot_tokens);
  assert.ok(wide.avg_included_memory_items > standard.avg_included_memory_items);
});

test('negative result 1: summary-only compaction costs more than baseline and answers less', () => {
  const results = byConfig();
  const baseline = results.no_long_term_memory;
  const summaryOnly = results.summary_only;
  // Facts are not stored; one compaction summary exists, but the answer step does not
  // treat a non-authoritative summary as state.
  assert.equal(summaryOnly.facts_written, 0);
  assert.equal(summaryOnly.summaries_created, 1);
  assert.equal(summaryOnly.compactions, 1);
  assert.equal(summaryOnly.questions_passed, 2);
  assert.deepEqual(
    summaryOnly.rows.filter((row) => row.pass).map((row) => row.task_id),
    ['q_tone_s1', 'q_addr_s3'],
  );
  assert.ok(summaryOnly.quality < baseline.quality, 'summary-only is worse than no long-term memory');
  assert.ok(summaryOnly.total_input_tokens > baseline.total_input_tokens, 'and costs more tokens');
  assert.ok(summaryOnly.estimated_input_cost_usd > baseline.estimated_input_cost_usd);
  assert.ok(summaryOnly.avg_simulated_latency_ms > baseline.avg_simulated_latency_ms);
  // The summary was retrieved for order questions but could not answer them.
  const orderRow = summaryOnly.rows.find((row) => row.task_id === 'q_order_s2');
  assert.equal(orderRow.answer, 'unknown');
  assert.ok(orderRow.memory_slot_tokens > 4, 'a summary occupied the memory slot');
  assert.ok(orderRow.included_memory_ids.length >= 1);
});

test('negative result 2: under-budgeted memory plus history compaction is worse than baseline despite fewer tokens', () => {
  const results = byConfig();
  const baseline = results.no_long_term_memory;
  const tight = results.memory_tight;
  assert.equal(tight.facts_written, 5, 'facts were stored, but the memory slot budget could not include them');
  assert.equal(tight.summaries_created, 1);
  assert.equal(tight.questions_passed, 2);
  assert.ok(tight.quality < baseline.quality);
  assert.ok(tight.total_input_tokens < baseline.total_input_tokens, 'cheapest config, worst quality: a list-price trap');
  assert.equal(tight.avg_included_memory_items, 0, 'a 48-token memory budget cannot fit one rendered memory item');
  assert.deepEqual(
    tight.rows.filter((row) => row.pass).map((row) => row.task_id),
    ['q_tone_s1', 'q_addr_s3'],
  );
  // Compaction removed the s2 fact from the recent history window, and the memory slot
  // was too small to restore it: both q_order_s2 and q_addr_s2 now fail.
  assert.equal(tight.rows.find((row) => row.task_id === 'q_order_s2').answer, 'unknown');
  assert.equal(tight.rows.find((row) => row.task_id === 'q_order_s2').memory_slot_tokens, 4);
});

test('synthetic cost/latency model: assumptions are explicit, labeled synthetic, and arithmetically applied', () => {
  assert.equal(SIMULATION_ASSUMPTIONS.synthetic, true);
  assert.equal(SIMULATION_ASSUMPTIONS.input_usd_per_million_tokens, 2.5);
  assert.equal(SIMULATION_ASSUMPTIONS.prefill_tokens_per_second, 2000);
  assert.equal(SIMULATION_ASSUMPTIONS.fixed_step_overhead_ms, 150);
  assert.equal(SIMULATION_ASSUMPTIONS.memory_retrieval_overhead_ms, 25);
  const standard = runMemoryConfig('memory_standard');
  assert.equal(standard.synthetic, true);
  assert.equal(standard.assumptions, SIMULATION_ASSUMPTIONS);
  assert.equal(
    standard.estimated_input_cost_usd,
    Math.round(((standard.total_input_tokens / 1_000_000) * 2.5) * 1_000_000) / 1_000_000,
  );
  assert.equal(standard.total_input_tokens, standard.rows.reduce((sum, row) => sum + row.input_tokens, 0));
  for (const row of standard.rows) {
    // 150 ms fixed + tokens at 2,000 tok/s + 25 ms memory retrieval.
    const expectedLatency = Math.round((150 + (row.input_tokens / 2000) * 1000 + 25) * 100) / 100;
    assert.equal(row.simulated_latency_ms, expectedLatency, `${row.task_id} latency arithmetic`);
    assert.equal(row.synthetic, true);
  }
  // Baseline performs no memory retrieval, so no +25 ms memory overhead.
  const baseline = runMemoryConfig('no_long_term_memory');
  for (const row of baseline.rows) {
    const expectedLatency = Math.round((150 + (row.input_tokens / 2000) * 1000) * 100) / 100;
    assert.equal(row.simulated_latency_ms, expectedLatency);
  }
  assert.equal(baseline.avg_simulated_latency_ms, Math.round((baseline.rows.reduce((s, r) => s + r.simulated_latency_ms, 0) / 6) * 100) / 100);
});

test('pinned synthetic results are deterministic across runs and configs (quality / tokens / cost / latency)', () => {
  const all = simulateAll();
  const again = simulateAll();
  assert.deepEqual(all, again);
  const pinned = {
    no_long_term_memory: { passed: 3, tokens: 1190, cost: 0.002975, avgLatency: 249.17, memorySlot: 24, historySlot: 590, avgMem: 0 },
    summary_only: { passed: 2, tokens: 1238, cost: 0.003095, avgLatency: 278.17, memorySlot: 200, historySlot: 462, avgMem: 0.33 },
    memory_tight: { passed: 2, tokens: 1062, cost: 0.002655, avgLatency: 263.5, memorySlot: 24, historySlot: 462, avgMem: 0 },
    memory_standard: { passed: 6, tokens: 1538, cost: 0.003845, avgLatency: 303.17, memorySlot: 500, historySlot: 462, avgMem: 1.33 },
    memory_wide: { passed: 6, tokens: 2603, cost: 0.006507, avgLatency: 391.92, memorySlot: 1565, historySlot: 462, avgMem: 4.5 },
  };
  for (const result of all.configs) {
    const expected = pinned[result.config];
    assert.equal(result.questions_passed, expected.passed, result.config);
    assert.equal(result.total_input_tokens, expected.tokens, result.config);
    assert.equal(result.estimated_input_cost_usd, expected.cost, result.config);
    assert.equal(result.avg_simulated_latency_ms, expected.avgLatency, result.config);
    assert.equal(result.total_memory_slot_tokens, expected.memorySlot, result.config);
    assert.equal(result.total_history_slot_tokens, expected.historySlot, result.config);
    assert.equal(result.avg_included_memory_items, expected.avgMem, result.config);
  }
});
