import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { buildReport, formatSummary } from '../src/report.mjs';
import { softmax } from '../src/softmax.mjs';
import { causalAttention } from '../src/attention.mjs';
import { adamStep, createAdamState } from '../src/optim.mjs';

const expectedReport = JSON.parse(readFileSync(new URL('../expected/report.v1.json', import.meta.url), 'utf8'));
const expectedSummary = readFileSync(new URL('../expected/summary.txt', import.meta.url), 'utf8');
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};

test('buildReport matches the pinned expected/report.v1.json exactly and is deterministic', () => {
  const report = buildReport();
  assert.deepEqual(report, expectedReport);
  assert.deepEqual(buildReport(), report);
});

test('formatSummary matches expected/summary.txt and the CLI prints the same pinned outputs', () => {
  const report = buildReport();
  assert.equal(formatSummary(report), expectedSummary);
  const script = fileURLToPath(new URL('../src/report.mjs', import.meta.url));
  const summary = execFileSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(summary, expectedSummary);
  const json = execFileSync(process.execPath, [script, '--json'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(json), expectedReport);
});

test('report is labeled synthetic, self-contained, and free of wall-clock timestamps', () => {
  const report = expectedReport;
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.lab, 'dl-llm-mechanics');
  assert.equal(report.synthetic, true);
  assert.match(report.disclaimer, /SYNTHETIC known-answer fixture/);
  assert.match(report.disclaimer, /No hardware measurements, no real model weights/);
  assert.equal(report.targets.length, 8);
  assert.equal(report.limitations.length, 8);
  const text = JSON.stringify(report);
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'no wall-clock timestamps');
  assert.doesNotMatch(text, /duration_ms|elapsed|runtime/i);
  // No network/HTTP usage in any source file for this lab.
  const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
  for (const file of readdirSync(srcDir).filter((name) => name.endsWith('.mjs'))) {
    const source = readFileSync(`${srcDir}${file}`, 'utf8');
    assert.doesNotMatch(source, /https?:\/\/|\bfetch\s*\(|node:http|node:https|XMLHttpRequest/, `${file} must not use the network`);
  }
});

test('known-answer report contents match independent hand arithmetic', () => {
  const report = expectedReport;
  // Softmax: [1000,1001] -> [1/(1+e), e/(1+e)].
  const large = report.softmax.cases.find((entry) => entry.name === 'large-shift');
  close(large.output[0], 1 / (1 + Math.E), 1e-9);
  close(large.output[1], Math.E / (1 + Math.E), 1e-9);
  close(softmax([1000, 1001])[0], large.output[0], 1e-12);
  // Attention: hand d=1 row 1 = 10*(1+2e)/(1+e) and weights [1/(1+e), e/(1+e), 0].
  assert.deepEqual(report.attention.handD1.output[0], [10]);
  close(report.attention.handD1.output[1][0], (10 * (1 + 2 * Math.E)) / (1 + Math.E), 1e-9);
  assert.deepEqual(report.attention.kvReuse.keyCounts, [2, 3, 4]);
  assert.equal(report.attention.kvReuse.matchesFull, true);
  assert.deepEqual(report.attention.kvReuse.fullOutput, report.attention.kvReuse.incrementalOutput);
  assert.equal(report.attention.kvReuse.finalCacheLength, 4);
  // Gradient check is a passed numerical check; broken gradient is flagged as failed.
  assert.equal(report.gradient.handOneSample.passed, true);
  assert.equal(report.gradient.batch.passed, true);
  assert.equal(report.gradient.batch.leavesChecked, 21);
  assert.ok(report.gradient.handOneSample.maxAbsError < 1e-8);
  assert.equal(report.gradient.brokenGradient.passed, false);
  close(report.gradient.brokenGradient.maxRelError, 0.75, 1e-6);
  assert.deepEqual(report.gradient.xorTraining.predictions, [0, 1, 1, 0]);
  assert.ok(report.gradient.xorTraining.finalLoss < 0.02);
  // Adam hand checks: step 1 moves ~lr toward sign(g); step 2 pinned.
  close(report.optimizer.adamStep1.params[0], 0.9, 1e-8);
  close(report.optimizer.adamStep1.params[1], -1.9, 1e-8);
  assert.equal(report.optimizer.adamStep1.params[2], 0.5);
  close(report.optimizer.brokenAdamStep1.moveRatioVsCorrected, 3.16227766, 1e-5);
  const direct1 = adamStep([1.0, -2.0, 0.5], [0.5, -0.25, 0.0], createAdamState([1.0, -2.0, 0.5]), { learningRate: 0.1 });
  assert.deepEqual(JSON.parse(JSON.stringify(direct1.params)).map((v) => Math.round(v * 1e9) / 1e9), [0.900000002, -1.900000004, 0.5]);
  // Memory arithmetic recomputed from the documented formulas.
  const params = 32000 * 4096 + 32 * (4 * 4096 * 4096 + 2 * 4096 * 16384 + 4 * 4096) + 2 * 4096 + 32000 * 4096;
  assert.equal(params, 6705127424);
  assert.equal(report.memory.parameterCounts.illustrative.breakdown.total, params);
  assert.equal(report.memory.parameterCounts.tiny.breakdown.total, 328);
  assert.equal(report.memory.trainingFootprints.adamMixedPrecision.bytes, params * 16);
  assert.equal(report.memory.trainingFootprints.adamMixedPrecision.bytes, 107282038784);
  assert.equal(report.memory.trainingFootprints.adamMixedPrecision.decimalGB, 107.282);
  assert.equal(report.memory.trainingFootprints.adamMixedPrecision.GiB, 99.914);
  assert.equal(report.memory.kvCache.illustrativeBatch1Seq4096.bytes, 2 * 32 * 32 * 128 * 4096 * 2);
  assert.equal(report.memory.kvCache.illustrativeBatch1Seq4096.bytes, 2 ** 31);
  assert.equal(report.memory.kvCache.illustrativeBatch8Seq4096.bytes, 2 ** 34);
  assert.equal(report.memory.kvCache.gqaBatch1Seq4096.bytes, 2 ** 29);
  assert.equal(report.memory.kvCache.gqaBatch8Seq4096.bytes, 2 ** 32);
  assert.equal(report.memory.attentionScores.illustrativeBatch1Seq4096.bytes, 2 ** 30);
  assert.equal(report.memory.attentionScores.illustrativeBatch8Seq4096.bytes, 2 ** 33);
  assert.equal(report.memory.illustrativeDeviceBudget.exceeds, true);
  assert.equal(report.memory.illustrativeDeviceBudget.overByBytes, params * 16 - 80e9);
  close(report.memory.illustrativeDeviceBudget.utilization, Math.round(((params * 16) / 80e9) * 1000) / 1000, 1e-9);
  // Tokenizer known answers.
  assert.equal(report.tokenizer.vocabSize, 270);
  assert.equal(report.tokenizer.merges.length, 12);
  assert.deepEqual(report.tokenizer.encodeSamples.find((sample) => sample.note === 'lowers').ids, [265, 115]);
  assert.deepEqual(report.tokenizer.specials[0].ids, [256, 264, 257]);
  assert.equal(report.tokenizer.roundTripFailures, 0);
  assert.equal(report.tokenizer.roundTripCount, 13);
  // Decoding: all 12 fixture cases matched; greedy tie, topK, topP, temperature known ids.
  assert.equal(report.decoding.cases.length, 12);
  assert.equal(report.decoding.allCasesMatchFixtures, true);
  assert.equal(report.decoding.cases.find((entry) => entry.name === 'greedy-tie-lowest-id').tokenId, 1);
  assert.equal(report.decoding.cases.find((entry) => entry.name === 'sample-topk2-seed11').tokenId, 3);
  assert.equal(report.decoding.cases.find((entry) => entry.name === 'sample-topp0.8-seed13').tokenId, 0);
  close(report.decoding.cases.find((entry) => entry.name === 'sample-temp0.5-sharpens-seed17').probability, 0.964663155972, 1e-9);
  // Broken diagnosis section.
  assert.equal(report.brokenDiagnosis.defects.length, 5);
  assert.deepEqual(report.brokenDiagnosis.probe.naiveSoftmaxLarge, [true, true]);
  assert.equal(report.brokenDiagnosis.probe.nonCausalLeaksFuture, true);
  assert.notEqual(report.brokenDiagnosis.probe.naiveDecodeEmoji, '🚀');
  assert.equal(report.brokenDiagnosis.probe.correctDecodeEmoji, '🚀');
});

test('attention hand answer is independently reproducible via causalAttention', () => {
  const hand = causalAttention([[1], [1]], [[1], [2], [3]], [[10], [20], [30]]);
  assert.equal(hand.output[1][0] > 17 && hand.output[1][0] < 18, true);
  close(hand.weights[1][0] + hand.weights[1][1], 1, 1e-12);
  assert.equal(hand.weights[1][2], 0);
  assert.deepEqual(expectedReport.attention.handD1.output[1], [Math.round(hand.output[1][0] * 1e12) / 1e12]);
});
