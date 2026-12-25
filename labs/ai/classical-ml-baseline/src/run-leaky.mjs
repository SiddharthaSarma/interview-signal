#!/usr/bin/env node
// CLI entry point for the deliberately leaky / broken diagnostics.
//
// Usage (run from the repository root or from this lab directory):
//   node labs/ai/classical-ml-baseline/src/run-leaky.mjs
//   node labs/ai/classical-ml-baseline/src/run-leaky.mjs --json
//   node labs/ai/classical-ml-baseline/src/run-leaky.mjs --write-expected
//
// Output is INVALID EVIDENCE by construction: it exists to reproduce overlap,
// leakage inflation, and threshold optimism so a learner can diagnose them.
// expected/leaky-summary.txt and expected/leaky-report.v1.json pin this output;
// --write-expected regenerates them after an intentional change.

import { readFileSync, writeFileSync } from 'node:fs';
import { runFrozenProtocol } from './pipeline.mjs';
import { assembleLeakyReport, formatLeakySummary } from './broken.mjs';

const EXPECTED_DIR = new URL('../expected/', import.meta.url);
const PROTOCOL_URL = new URL('../fixtures/eval-protocol.v1.json', import.meta.url);
const DATASET_URL = new URL('../fixtures/dataset.synthetic.v1.json', import.meta.url);

function main(argv) {
  const protocol = JSON.parse(readFileSync(PROTOCOL_URL, 'utf8'));
  const dataset = JSON.parse(readFileSync(DATASET_URL, 'utf8'));
  const frozenReport = runFrozenProtocol({ protocol, dataset });
  const leakyReport = assembleLeakyReport({ protocol, dataset, frozenReport });
  if (argv.includes('--write-expected')) {
    writeFileSync(new URL('leaky-report.v1.json', EXPECTED_DIR), `${JSON.stringify(leakyReport, null, 2)}\n`);
    writeFileSync(new URL('leaky-summary.txt', EXPECTED_DIR), formatLeakySummary(leakyReport));
    process.stdout.write('wrote expected/leaky-report.v1.json and expected/leaky-summary.txt\n');
    process.stdout.write(formatLeakySummary(leakyReport));
    return;
  }
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(leakyReport, null, 2)}\n`);
    return;
  }
  process.stdout.write(formatLeakySummary(leakyReport));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2));
}
