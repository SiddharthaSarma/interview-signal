#!/usr/bin/env node
// LP-05 CLI: runs every numbered scenario, prints a readable trace and
// PASS/FAIL checks, and exits nonzero on any failure. `--json` prints the
// golden summary instead (used to generate fixtures/expected-summary.json).
import { runAll, summarize } from './src/scenarios.mjs';
import { SYNTHETIC_NOTICE } from './src/rng.mjs';

const results = runAll();
const pass = results.every((result) => result.pass);

if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify(summarize(results), null, 2)}\n`);
  process.exitCode = pass ? 0 : 1;
} else {
  console.log('LP-05 Agent Fault-Injection Lab');
  console.log('Synthetic ledger, scripted fake model, fake downstream, simulated clock, seeded RNG.');
  console.log(SYNTHETIC_NOTICE);
  console.log('');

  for (const result of results) {
    console.log(`Scenario ${result.id} — ${result.title}`);
    for (const line of result.trace) console.log(`  ${line}`);
    const failed = result.checks.filter((entry) => !entry.ok);
    for (const entry of failed) {
      console.log(`  FAIL check: ${entry.name}${entry.detail ? ` — ${entry.detail}` : ''}`);
    }
    console.log(
      `  checks: ${result.checks.length - failed.length}/${result.checks.length} passed; effects=${result.effects.length}; downstream calls=${result.toolsCalls}`,
    );
    console.log(`  ${result.pass ? 'PASS' : 'FAIL'} ${result.id}`);
    console.log('');
  }

  const summary = summarize(results);
  console.log(
    `Summary: ${summary.totals.scenarios} scenarios, ${summary.totals.passed} passed, ${summary.totals.failed} failed; ` +
      `${summary.totals.effects} effects; ${summary.totals.downstreamCalls} downstream calls; ` +
      `${summary.totals.checksPassed}/${summary.totals.checks} checks passed.`,
  );
  console.log(`RESULT: ${pass ? 'PASS' : 'FAIL'}`);
  process.exitCode = pass ? 0 : 1;
}
