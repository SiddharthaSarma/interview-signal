#!/usr/bin/env node
// Deterministic long-horizon memory comparison. Synthetic data and synthetic token/
// cost/latency assumptions only; not a benchmark or provider price.
import { simulateAll, SIMULATION_ASSUMPTIONS } from './src/long-horizon.mjs';

const all = simulateAll();
console.log('== Synthetic long-horizon memory comparison (no real users, model calls, or provider prices) ==');
console.log(`fixture: ${all.fixture_label}`);
console.log(
  `assumptions: input $${SIMULATION_ASSUMPTIONS.input_usd_per_million_tokens}/1M tokens, ` +
    `${SIMULATION_ASSUMPTIONS.prefill_tokens_per_second} tok/s synthetic prefill, ` +
    `${SIMULATION_ASSUMPTIONS.fixed_step_overhead_ms} ms fixed step, ` +
    `${SIMULATION_ASSUMPTIONS.memory_retrieval_overhead_ms} ms memory lookup; ` +
    `window ${SIMULATION_ASSUMPTIONS.window_tokens}, output reserve ${SIMULATION_ASSUMPTIONS.output_reserve_tokens}`,
);
console.log('');
const header = ['config', 'quality', 'tokens', 'input $', 'avg ms', 'mem slot', 'hist slot', 'avg mem', 'facts', 'summaries'];
const rows = all.configs.map((r) => [
  r.config,
  `${r.questions_passed}/${r.questions_total}`,
  String(r.total_input_tokens),
  `$${r.estimated_input_cost_usd.toFixed(6)}`,
  r.avg_simulated_latency_ms.toFixed(2),
  String(r.total_memory_slot_tokens),
  String(r.total_history_slot_tokens),
  r.avg_included_memory_items.toFixed(2),
  String(r.facts_written),
  String(r.summaries_created),
]);
const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
const fmt = (cells) => cells.map((cell, i) => cell.padEnd(widths[i])).join('  ');
console.log(fmt(header));
console.log(fmt(widths.map((w) => '-'.repeat(w))));
for (const row of rows) console.log(fmt(row));
console.log('');
console.log('per-question answers (config: answer[pass/fail]):');
for (const config of all.configs) {
  console.log(`  ${config.config}:`);
  for (const row of config.rows) {
    console.log(
      `    ${row.task_id.padEnd(11)} ${row.pass ? 'PASS' : 'FAIL'}  answer=${JSON.stringify(row.answer)} ` +
        `expected=${JSON.stringify(row.expected_value)} tokens=${row.input_tokens} ` +
        `mem=${JSON.stringify(row.included_memory_ids)} hist=${row.included_history_turn_ids.length}`,
    );
  }
}
