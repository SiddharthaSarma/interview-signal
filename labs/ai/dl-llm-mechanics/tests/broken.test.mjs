import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { softmax } from '../src/softmax.mjs';
import { causalAttention } from '../src/attention.mjs';
import { mlpGradients, gradientCheck, compareGradients, numericalGradient, mlpLoss } from '../src/gradient.mjs';
import { createAdamState, adamStep } from '../src/optim.mjs';
import { decodeUtf8 } from '../src/tokenizer.mjs';
import {
  naiveSoftmax,
  nonCausalAttention,
  brokenGradients,
  brokenAdamStep,
  naiveDecodeUtf8,
  BROKEN_DEFECTS,
} from '../src/broken.mjs';
import { buildReport } from '../src/report.mjs';

const optFixture = JSON.parse(readFileSync(new URL('../fixtures/optimizer-cases.json', import.meta.url), 'utf8'));
const gradFixture = JSON.parse(readFileSync(new URL('../fixtures/gradient-cases.json', import.meta.url), 'utf8'));
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};

test('naiveSoftmax overflows/underflows to NaN where the stable softmax stays finite', () => {
  for (const logits of [[1000, 1001], [-1000, -1001], [2000, 2000]]) {
    const naive = naiveSoftmax(logits);
    assert.ok(naive.some((value) => Number.isNaN(value)), `naive produces NaN for ${logits}: ${naive}`);
    const stable = softmax(logits);
    assert.ok(stable.every((value) => Number.isFinite(value)));
    close(stable.reduce((a, b) => a + b, 0), 1, 1e-12);
  }
  // All--Infinity: naive returns NaN; stable raises.
  assert.ok(naiveSoftmax([-Infinity, -Infinity]).every((value) => Number.isNaN(value)));
  assert.throws(() => softmax([-Infinity, -Infinity]), /at least one finite logit/);
  // For tame inputs the naive formula agrees with the stable one; the defect only bites at extremes/masks.
  for (let i = 0; i < naiveSoftmax([1, 2, 3]).length; i += 1) close(naiveSoftmax([1, 2, 3])[i], softmax([1, 2, 3])[i], 1e-15);
});

test('nonCausalAttention leaks future tokens into earlier queries; causalAttention does not', () => {
  // q=[1], keys [1,1], values [0,10]: causal query 0 sees only key 0 -> output 0; non-causal averages both -> 5.
  const q = [[1]];
  const k = [[1], [1]];
  const v = [[0], [10]];
  const causal = causalAttention(q, k, v);
  const nonCausal = nonCausalAttention(q, k, v);
  assert.deepEqual(causal.output, [[0]]);
  assert.deepEqual(causal.weights, [[1, 0]]);
  assert.deepEqual(nonCausal.output, [[5]]);
  assert.deepEqual(nonCausal.weights, [[0.5, 0.5]]);
  // Perturbing the future value changes the non-causal row 0 but not the causal row 0.
  const vFuture = [[0], [100]];
  assert.deepEqual(causalAttention(q, k, vFuture).output, [[0]]);
  assert.deepEqual(nonCausalAttention(q, k, vFuture).output, [[50]]);
  assert.notDeepEqual(nonCausalAttention(q, k, vFuture).output, nonCausal.output);
  // Multi-token: causal query i may only use keys <= i; non-causal spreads over all keys.
  const q2 = [[1, 0], [0, 1]];
  const k2 = [[1, 0], [0, 1], [1, 1]];
  const v2 = [[1, 2], [3, 4], [5, 6]];
  const c2 = causalAttention(q2, k2, v2);
  const nc2 = nonCausalAttention(q2, k2, v2);
  assert.equal(c2.weights[0][1], 0);
  assert.equal(c2.weights[0][2], 0);
  assert.ok(nc2.weights[0][1] > 0 && nc2.weights[0][2] > 0);
  assert.notDeepEqual(c2.output[0], nc2.output[0]);
});

test('brokenGradients omits the 1/N batch mean: 4x the correct analytic gradient on a 4-sample batch', () => {
  const batch = gradFixture.batch;
  const N = batch.X.length;
  const correct = mlpGradients(batch.params, batch.X, batch.y);
  const broken = brokenGradients(batch.params, batch.X, batch.y);
  const numeric = numericalGradient((p) => mlpLoss(p, batch.X, batch.y), batch.params, { epsilon: batch.epsilon });
  // Every leaf of broken is N times the correct analytic leaf (within float tolerance).
  let checked = 0;
  const visit = (a, b, c, label) => {
    if (Array.isArray(a)) {
      a.forEach((value, i) => visit(value, b[i], c[i], `${label}[${i}]`));
      return;
    }
    close(c, a * N, 1e-9, `${label} broken=N*correct`);
    close(c, b * N, 1e-6, `${label} broken=N*numeric`);
    if (Math.abs(a) > 1e-9) checked += 1;
  };
  visit(correct.W1, numeric.W1, broken.W1, 'W1');
  visit(correct.b1, numeric.b1, broken.b1, 'b1');
  visit(correct.W2, numeric.W2, broken.W2, 'W2');
  visit(correct.b2, numeric.b2, broken.b2, 'b2');
  assert.ok(checked >= 15);
  // The correct analytic gradient passes the numerical check; the broken one fails dramatically.
  assert.equal(gradientCheck({ params: batch.params, X: batch.X, y: batch.y, epsilon: batch.epsilon }).passed, true);
  const bad = compareGradients(broken, numeric, { atol: batch.expected.atol, rtol: batch.expected.rtol });
  assert.equal(bad.passed, false);
  assert.ok(bad.maxRelError > 0.5);
  close(bad.maxRelError, (N - 1) / N, 1e-6, 'relative error for analytic=N*correct, numeric=correct');
  assert.ok(bad.maxAbsError > 0.5);
  // For a single-sample batch (N=1) the missing mean is invisible: broken == correct. Batch size hides the bug.
  const hand = gradFixture.handOneSample;
  assert.deepEqual(brokenGradients(hand.params, hand.X, hand.y), mlpGradients(hand.params, hand.X, hand.y));
});

test('brokenAdamStep moves parameters ~3.162x too far on step 1; bias-corrected adamStep does not', () => {
  const { params, adam } = optFixture;
  const options = { learningRate: adam.learningRate, beta1: adam.beta1, beta2: adam.beta2, epsilon: adam.epsilon };
  const state0 = createAdamState(params);
  const correct1 = adamStep(params, adam.step1.gradients, state0, options);
  const broken1 = brokenAdamStep(params, adam.step1.gradients, state0, { learningRate: adam.learningRate });
  const correctMove = Math.abs(params[0] - correct1.params[0]);
  const brokenMove = Math.abs(params[0] - broken1.params[0]);
  close(correctMove, 0.1, 1e-6, 'corrected step-1 move ~ lr');
  close(brokenMove / correctMove, 3.1622776601683795, 1e-5, 'broken/corrected move ratio');
  assert.ok(brokenMove > 3 * correctMove);
  // Parameter 0 lands at ~0.900 corrected vs ~0.684 broken; parameter 1 at ~-1.900 vs ~-1.684.
  close(correct1.params[0], 0.9, 1e-8);
  close(broken1.params[0], 0.683772433983, 1e-9);
  assert.ok(Math.abs(broken1.params[0] - correct1.params[0]) > 0.2);
  // The raw m/v states after step 1 are the same; only the bias-correction denominators differ.
  assert.deepEqual(broken1.state.m, correct1.state.m);
  assert.deepEqual(broken1.state.v, correct1.state.v);
  assert.equal(broken1.state.t, 1);
  // Step 2 compounds the error: the broken update feeds uncorrected m/v forward.
  const correct2 = adamStep(correct1.params, adam.step2.gradients, correct1.state, options);
  const broken2 = brokenAdamStep(broken1.params, adam.step2.gradients, broken1.state, { learningRate: adam.learningRate });
  close(correct2.params[0], adam.step2.expectedParams[0], 1e-9);
  assert.ok(Math.abs(broken2.params[0] - correct2.params[0]) > 0.05, 'broken step 2 diverges further from the known answer');
  assert.throws(() => brokenAdamStep(params, adam.step1.gradients, null), /Adam state/);
});

test('naiveDecodeUtf8 produces Latin-1 mojibake for multi-byte UTF-8; decodeUtf8 recovers the text', () => {
  // 'é' = [195, 169]; LATIN-1 interpretation is "Ã©", not "é".
  assert.equal(naiveDecodeUtf8([195, 169]), 'Ã©');
  assert.notEqual(naiveDecodeUtf8([195, 169]), 'é');
  assert.equal(decodeUtf8([195, 169]), 'é');
  // 4-byte emoji: naive gives four Latin-1 code points, correct gives U+1F680.
  const rocket = [0xf0, 0x9f, 0x9a, 0x80];
  const naiveEmoji = naiveDecodeUtf8(rocket);
  assert.notEqual(naiveEmoji, '🚀');
  assert.equal(naiveEmoji.length, 4, 'naive path yields one Latin-1 char per byte');
  assert.equal(decodeUtf8(rocket), '🚀');
  // ASCII-only bytes work under both, which is why a naive decoder can pass small ASCII tests.
  assert.equal(naiveDecodeUtf8([104, 105]), 'hi');
  assert.equal(decodeUtf8([104, 105]), 'hi');
  assert.equal(naiveDecodeUtf8([0x00, 0x41]), '\u0000A');
  assert.equal(decodeUtf8([0x00, 0x41]), '\u0000A');
});

test('BROKEN_DEFECTS lists all five defects with bug, symptom, and correct counterpart; correct code exists', () => {
  assert.equal(BROKEN_DEFECTS.length, 5);
  assert.deepEqual(BROKEN_DEFECTS.map((entry) => entry.defect), [
    'naiveSoftmax',
    'nonCausalAttention',
    'brokenGradients',
    'brokenAdamStep',
    'naiveDecodeUtf8',
  ]);
  for (const entry of BROKEN_DEFECTS) {
    assert.equal(typeof entry.bug, 'string');
    assert.equal(typeof entry.symptom, 'string');
    assert.equal(typeof entry.correct, 'string');
    assert.ok(entry.bug.length > 10 && entry.symptom.length > 10);
  }
  // Correct counterparts used by the reference exist and satisfy their contracts.
  assert.ok(softmax([1000, 1001]).every((value) => Number.isFinite(value)));
  assert.deepEqual(causalAttention([[1]], [[1], [1]], [[0], [10]]).output, [[0]]);
  assert.equal(gradientCheck({ params: gradFixture.handOneSample.params, X: gradFixture.handOneSample.X, y: gradFixture.handOneSample.y }).passed, true);
  assert.deepEqual(adamStep(optFixture.params, optFixture.adam.step1.gradients, createAdamState(optFixture.params), { learningRate: 0.1, beta1: 0.9, beta2: 0.999, epsilon: 1e-8 }).params[0], 0.900000002);
  assert.equal(decodeUtf8([0xf0, 0x9f, 0x9a, 0x80]), '🚀');
});

test('the known-answer report uses only correct reference outputs and explicitly marks the broken probes', () => {
  const report = buildReport();
  assert.equal(report.synthetic, true);
  assert.equal(report.brokenDiagnosis.defects.length, 5);
  // Reference sections are unaffected by the broken implementations.
  assert.ok(report.softmax.cases.every((entry) => entry.stable && entry.matchesExpected));
  assert.equal(report.attention.kvReuse.matchesFull, true);
  assert.equal(report.attention.leakChecks.causalRow0Stable, true);
  assert.equal(report.attention.leakChecks.nonCausalRow0Changed, true);
  assert.equal(report.gradient.batch.passed, true);
  assert.equal(report.gradient.brokenGradient.passed, false);
  assert.equal(report.tokenizer.roundTripFailures, 0);
  assert.equal(report.decoding.allCasesMatchFixtures, true);
  // The broken probes are reported as diagnostics, not as reference values.
  assert.deepEqual(report.brokenDiagnosis.probe.naiveSoftmaxLarge, [true, true]);
  assert.equal(report.brokenDiagnosis.probe.stableSoftmaxLargeFinite, true);
  assert.equal(report.brokenDiagnosis.probe.nonCausalLeaksFuture, true);
  assert.notEqual(report.brokenDiagnosis.probe.naiveDecodeEmoji, '🚀');
  assert.equal(report.brokenDiagnosis.probe.correctDecodeEmoji, '🚀');
  const text = JSON.stringify(report);
  assert.match(text, /DIAGNOSIS ONLY/);
  assert.match(report.brokenDiagnosis.note, /never used by the report/);
  // The report's "handD1" output is the correct causal attention, not the non-causal value.
  assert.deepEqual(report.attention.handD1.output[0], [10]);
  assert.deepEqual(report.attention.handD1.weights[1], [0.26894142137, 0.73105857863, 0]);
});
