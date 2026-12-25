#!/usr/bin/env node
/**
 * Build the versioned sample output for the inference-load-test lab.
 *
 * The suite runs four deterministic scenarios against fixtures/sample-trace.json:
 *   1. trace-timed open-loop replay at offered 0.1 req/s,
 *   2. fixed-rate open-loop at offered 0.05 req/s,
 *   3. fixed-rate open-loop at offered 0.20 req/s (over capacity),
 *   4. closed-loop with concurrency 2 and zero think time.
 *
 * The expected values in expected/sample-output.v1.json are synthetic simulated
 * results, not measurements of a real service. Tests compare fresh output to that
 * file so metric or scenario changes are deliberate and reviewable.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERATOR_VERSION, NOTE, loadTrace, runLoadTest } from './loadgen.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

export const SAMPLE_OUTPUT_SCHEMA_VERSION = 1;
export const DEFAULT_TRACE_PATH = resolve(HERE, 'fixtures/sample-trace.json');
export const EXPECTED_OUTPUT_PATH = resolve(HERE, 'expected/sample-output.v1.json');

export function buildSampleSuite(trace = loadTrace(DEFAULT_TRACE_PATH)) {
  const scenarios = [
    {
      name: 'open-trace-0.1rps',
      options: { mode: 'open', traceName: trace.name },
    },
    {
      name: 'open-fixed-0.05rps',
      options: { mode: 'open', rate: 0.05, traceName: trace.name },
    },
    {
      name: 'open-fixed-0.20rps',
      options: { mode: 'open', rate: 0.2, traceName: trace.name },
    },
    {
      name: 'closed-concurrency-2',
      options: { mode: 'closed', concurrency: 2, thinkMs: 0, traceName: trace.name },
    },
  ];

  return {
    sampleOutputSchemaVersion: SAMPLE_OUTPUT_SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    note: NOTE,
    fixture: trace.name,
    scenarios: scenarios.map(({ name, options }) => {
      const result = runLoadTest({ trace, ...options });
      return { name, run: result.run, metrics: result.metrics };
    }),
  };
}

export function readExpectedSampleOutput() {
  return JSON.parse(readFileSync(EXPECTED_OUTPUT_PATH, 'utf8'));
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  const suite = buildSampleSuite();
  process.stdout.write(`${JSON.stringify(suite, null, 2)}\n`);
}
