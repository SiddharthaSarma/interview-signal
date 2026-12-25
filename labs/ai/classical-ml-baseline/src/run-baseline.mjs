#!/usr/bin/env node
// CLI entry point for the classical-ML baseline lab.
//
// Usage (run from the repository root or from this lab directory):
//   node labs/ai/classical-ml-baseline/src/run-baseline.mjs
//   node labs/ai/classical-ml-baseline/src/run-baseline.mjs --json
//   node labs/ai/classical-ml-baseline/src/run-baseline.mjs --write-expected
//
// Default output is the deterministic learner summary (pinned in
// expected/summary.txt). --json prints the full report (pinned in
// expected/report.v1.json). --write-expected regenerates those two frozen
// files; run-leaky.mjs owns the leaky-diagnostics expected files. Use the
// write flags only after an intentional protocol/model change, then update the
// README and reference memo.

import { readFileSync, writeFileSync } from 'node:fs';
import { runFrozenProtocol, formatSummary } from './pipeline.mjs';
import { assembleLeakyReport } from './broken.mjs';

const EXPECTED_DIR = new URL('../expected/', import.meta.url);
const PROTOCOL_URL = new URL('../fixtures/eval-protocol.v1.json', import.meta.url);
const DATASET_URL = new URL('../fixtures/dataset.synthetic.v1.json', import.meta.url);

export function loadFixtures() {
  const protocol = JSON.parse(readFileSync(PROTOCOL_URL, 'utf8'));
  const dataset = JSON.parse(readFileSync(DATASET_URL, 'utf8'));
  return { protocol, dataset };
}

export function buildReports() {
  const { protocol, dataset } = loadFixtures();
  const report = runFrozenProtocol({ protocol, dataset });
  const leakyReport = assembleLeakyReport({ protocol, dataset, frozenReport: report });
  return { report, leakyReport };
}

function main(argv) {
  const { protocol, dataset } = loadFixtures();
  const report = runFrozenProtocol({ protocol, dataset });
  const wantsJson = argv.includes('--json');
  const wantsWrite = argv.includes('--write-expected');
  if (wantsWrite) {
    writeFileSync(new URL('report.v1.json', EXPECTED_DIR), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(new URL('summary.txt', EXPECTED_DIR), formatSummary(report));
    process.stdout.write('wrote expected/report.v1.json and expected/summary.txt (frozen protocol only; use run-leaky.mjs --write-expected for leaky diagnostics)\n');
    process.stdout.write(formatSummary(report));
    return;
  }
  if (wantsJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(formatSummary(report));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2));
}
