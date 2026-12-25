#!/usr/bin/env node
// CLI for the multi-agent coordination lab experiment.
//
// Usage:
//   node labs/ai/multi-agent-coordination/src/run-experiment.mjs
//   node labs/ai/multi-agent-coordination/src/run-experiment.mjs --seed 20261224
//   node labs/ai/multi-agent-coordination/src/run-experiment.mjs --json
//
// The default run is deterministic. `--seed` changes which synthetic fields are easy
// or hard and which blind spots occur, so scenario counts move; the assumptions stay
// the same. `--json` prints the full result (assumptions, suite, per-task rows).

import { formatReport, runExperiment } from './simulate.mjs';
import { DEFAULT_SEED } from './scenarios.mjs';

const USAGE = [
  'Usage: node labs/ai/multi-agent-coordination/src/run-experiment.mjs [--seed <integer>] [--json]',
  '',
  'Runs the simulated single-agent vs coordinated-agents experiment.',
  `Default seed: ${DEFAULT_SEED}. All parameters are synthetic; see the lab README.`,
].join('\n');

function parseArgs(argv) {
  let seed = DEFAULT_SEED;
  let json = false;
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--seed') {
      const value = argv[index + 1];
      index += 1;
      if (value === undefined || !/^-?\d+$/.test(value)) {
        throw new Error('--seed expects an integer');
      }
      seed = Number(value);
    } else {
      throw new Error(`unknown argument "${arg}"`);
    }
  }
  return { seed, json, help };
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`error: ${error.message}\n\n${USAGE}`);
  process.exitCode = 1;
}

if (options?.help) {
  console.log(USAGE);
} else if (options) {
  const result = runExperiment({ seed: options.seed });
  console.log(options.json ? JSON.stringify(result, null, 2) : formatReport(result));
}
