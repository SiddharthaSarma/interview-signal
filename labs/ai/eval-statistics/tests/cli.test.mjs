// CLI and README contract tests for LP-03: expected outputs, documented
// commands, exit codes, determinism, and fixture/generator agreement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { generateFixture } from '../fixtures/generate-fixture.mjs';

const LAB_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const REPO_ROOT = join(LAB_DIR, '..', '..', '..');
const EXPECTED = join(LAB_DIR, 'expected');

function runNode(script, args = [], { cwd = REPO_ROOT } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  assert.equal(result.error, undefined, `spawn failed: ${result.error}`);
  return result;
}

const readExpected = (name) => readFileSync(join(EXPECTED, name), 'utf8');

test('run.mjs text output matches expected/report.v1.txt from the repo root', () => {
  const result = runNode('labs/ai/eval-statistics/run.mjs');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, readExpected('report.v1.txt'));
  assert.match(result.stdout, /SYNTHETIC DATA/);
  assert.match(result.stdout, /DECISION: keep-current/);
  assert.match(result.stdout, /B - A clean diff .*\[-0\.0692, 0\.0788\]/);
  assert.match(result.stdout, /Ignoring contamination flips the non-inferiority gate/);
});

test('run.mjs --json matches expected/sample-output.v1.json and stays in sync with the text report', () => {
  const result = runNode('labs/ai/eval-statistics/run.mjs', ['--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, readExpected('sample-output.v1.json'));
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.synthetic, true);
  assert.equal(parsed.release.decision, 'keep-current');
  assert.equal(parsed.release.gates.nonInferiority.clean.lowerBound, -0.1053);
  assert.equal(parsed.quality.clean.uncertainty.clusterTenant.diff.ci[0], -0.1053);
  assert.equal(parsed.judges.versions.v2.bySlice.code.leniency, 0.2857);
  assert.equal(parsed.release.blockedBy.length, 4);
  assert.equal(parsed.whatStatisticsCannotRepair.length, 9);
});

test('wrong-methods.mjs text and JSON outputs match expected files', () => {
  const text = runNode('labs/ai/eval-statistics/wrong-methods.mjs');
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stderr, '');
  assert.equal(text.stdout, readExpected('wrong-methods.v1.txt'));
  assert.match(text.stdout, /Case 1 — Treat repeated samples as independent/);
  assert.match(text.stdout, /Case 4 — Trust the lenient judge/);
  assert.match(text.stdout, /What statistics cannot repair/);

  const json = runNode('labs/ai/eval-statistics/wrong-methods.mjs', ['--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(json.stdout, readExpected('wrong-methods.v1.json'));
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.cases.length, 4);
  assert.equal(parsed.cases[3].correctNumbers.bCleanCode.judgeV2PassRate, 0.9091);
  assert.equal(parsed.cases[0].correctNumbers.clean.nonInferiorityPass, false);
});

test('both CLIs run from the lab directory as well as from the repo root', () => {
  const runFromLab = runNode('run.mjs', [], { cwd: LAB_DIR });
  assert.equal(runFromLab.status, 0, runFromLab.stderr);
  assert.equal(runFromLab.stdout, readExpected('report.v1.txt'));

  const wrongFromLab = runNode('wrong-methods.mjs', ['--json'], { cwd: LAB_DIR });
  assert.equal(wrongFromLab.status, 0, wrongFromLab.stderr);
  assert.equal(wrongFromLab.stdout, readExpected('wrong-methods.v1.json'));
});

test('CLI argument handling: --help succeeds, unknown flags and modes fail cleanly', () => {
  for (const script of ['labs/ai/eval-statistics/run.mjs', 'labs/ai/eval-statistics/wrong-methods.mjs']) {
    const help = runNode(script, ['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^usage: node labs\/ai\/eval-statistics\//);

    const unknown = runNode(script, ['--bogus']);
    assert.equal(unknown.status, 2);
    assert.equal(unknown.stdout, '');
    assert.match(unknown.stderr, /unknown argument\(s\): --bogus/);
  }
  const badMode = runNode('labs/ai/eval-statistics/fixtures/generate-fixture.mjs', ['--bogus']);
  assert.equal(badMode.status, 2);
  assert.match(badMode.stderr, /usage: node fixtures\/generate-fixture\.mjs/);
});

test('fixture generator --check passes and the committed JSON equals the generator output', () => {
  const result = runNode('labs/ai/eval-statistics/fixtures/generate-fixture.mjs', ['--check']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /fixture OK: 48 synthetic items \(42 clean, 6 contaminated\), 5 samples\/item/);
  assert.deepEqual(generateFixture(), JSON.parse(readFileSync(join(LAB_DIR, 'fixtures', 'eval-fixture.json'), 'utf8')));
});

test('README documents the exact commands and expected results that the tests assert', () => {
  const readme = readFileSync(join(LAB_DIR, 'README.md'), 'utf8');
  const lineCount = readme.split('\n').length;
  assert.ok(lineCount <= 180, `README should stay concise; got ${lineCount} lines`);

  // Commands must be exactly runnable as written.
  for (const command of [
    'node labs/ai/eval-statistics/fixtures/generate-fixture.mjs --check',
    'node labs/ai/eval-statistics/run.mjs',
    'node labs/ai/eval-statistics/run.mjs --json',
    'node labs/ai/eval-statistics/wrong-methods.mjs',
    'node labs/ai/eval-statistics/wrong-methods.mjs --json',
    'node --test "labs/ai/eval-statistics/**/*.test.mjs"',
  ]) {
    assert.ok(readme.includes(command), `README is missing command: ${command}`);
  }

  // Required sections from the lab contract.
  for (const heading of [
    '## Purpose',
    '## Target role and level',
    '## Prerequisites',
    '## Time budget',
    '## Commands',
    '## Expected results',
    '## Rubric',
    '## Required evidence',
    '## Residual limitations and assumptions',
  ]) {
    assert.ok(readme.includes(heading), `README is missing section: ${heading}`);
  }

  // Synthetic-data labelling and expected-output references.
  assert.match(readme, /synthetic/i);
  for (const file of [
    'expected/report.v1.txt',
    'expected/sample-output.v1.json',
    'expected/wrong-methods.v1.txt',
    'expected/wrong-methods.v1.json',
  ]) {
    assert.ok(readme.includes(file), `README should reference ${file}`);
  }

  // README claims must match the captured expected outputs.
  const report = readExpected('report.v1.txt');
  const wrongReport = readExpected('wrong-methods.v1.txt');
  for (const fact of ['keep-current', '-0.1053', '0.5818', '1622', '0.9091']) {
    assert.ok(report.includes(fact), `expected report should contain ${fact}`);
  }
  for (const fact of ['Case 1', 'Case 2', 'Case 3', 'Case 4', '0.1038', '0.2010']) {
    assert.ok(wrongReport.includes(fact), `expected wrong-methods report should contain ${fact}`);
  }
  const claimed = [
    'keep-current',
    '0.5818',
    '-0.1053',
    '0.9091',
    '0.0048',
    '0.0792',
  ];
  for (const fact of claimed) {
    assert.ok(readme.includes(fact), `README expected results should state ${fact}`);
  }
});
