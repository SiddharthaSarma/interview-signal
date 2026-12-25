import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sgdStep,
  sgdMomentumStep,
  createAdamState,
  adamStep,
  trainMlpSgd,
  zerosLike,
} from '../src/optim.mjs';
import { brokenAdamStep } from '../src/broken.mjs';
import { deepCopy } from '../src/tensor.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/optimizer-cases.json', import.meta.url), 'utf8'));
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};
const closeArray = (actual, expected, tolerance = 1e-9, label = 'array') => {
  assert.equal(actual.length, expected.length, `${label} length`);
  actual.forEach((value, i) => close(value, expected[i], tolerance, `${label}[${i}]`));
};

test('known-answer SGD step: params [1,-2,0.5], grads [0.5,-0.25,0], lr 0.1 -> [0.95,-1.975,0.5]', () => {
  const sgd = fixture.sgd;
  const next = sgdStep(fixture.params, sgd.gradients, { learningRate: sgd.learningRate });
  closeArray(next, sgd.expected, 1e-12, 'sgd params');
  // Hand arithmetic: p - lr*g.
  assert.deepEqual(next, [0.95, -1.975, 0.5]);
  // Zero gradient -> no movement.
  assert.deepEqual(sgdStep(fixture.params, [0, 0, 0], { learningRate: 0.1 }), fixture.params);
});

test('known-answer Adam step 1: bias correction makes each move ~lr*sign(g)', () => {
  const adam = fixture.adam;
  const state0 = createAdamState(fixture.params);
  assert.deepEqual(state0, { t: 0, m: [0, 0, 0], v: [0, 0, 0] });
  const step1 = adamStep(fixture.params, adam.step1.gradients, state0, {
    learningRate: adam.learningRate,
    beta1: adam.beta1,
    beta2: adam.beta2,
    epsilon: adam.epsilon,
  });
  closeArray(step1.params, adam.step1.expectedParams, 1e-9, 'adam step1 params');
  closeArray(step1.state.m, adam.step1.expectedState.m, 1e-12, 'adam step1 m');
  closeArray(step1.state.v, adam.step1.expectedState.v, 1e-12, 'adam step1 v');
  assert.equal(step1.state.t, 1);
  // Hand arithmetic: m=(1-b1)g=0.1g, v=(1-b2)g^2=0.001g^2; mHat=m/0.1=g, vHat=v/0.001=g^2;
  // update = 0.1*g/(|g|+1e-8) ~= 0.1*sign(g) -> [0.9, -1.9, 0.5] (third param g=0 -> unchanged).
  close(step1.params[0], 0.9, 1e-8);
  close(step1.params[1], -1.9, 1e-8);
  assert.equal(step1.params[2], 0.5);
  close(Math.abs(fixture.params[0] - step1.params[0]), 0.1, 1e-6, 'corrected move magnitude ~ lr');
  close(Math.abs(fixture.params[1] - step1.params[1]), 0.1, 1e-6, 'corrected move magnitude ~ lr');
});

test('known-answer Adam step 2: bounded state updates and pinned second-step result', () => {
  const adam = fixture.adam;
  const state0 = createAdamState(fixture.params);
  const step1 = adamStep(fixture.params, adam.step1.gradients, state0, {
    learningRate: adam.learningRate,
    beta1: adam.beta1,
    beta2: adam.beta2,
    epsilon: adam.epsilon,
  });
  const step2 = adamStep(step1.params, adam.step2.gradients, step1.state, {
    learningRate: adam.learningRate,
    beta1: adam.beta1,
    beta2: adam.beta2,
    epsilon: adam.epsilon,
  });
  closeArray(step2.params, adam.step2.expectedParams, 1e-9, 'adam step2 params');
  closeArray(step2.state.m, adam.step2.expectedState.m, 1e-12, 'adam step2 m');
  closeArray(step2.state.v, adam.step2.expectedState.v, 1e-12, 'adam step2 v');
  assert.equal(step2.state.t, 2);
  // Hand state: m2 = 0.9*m1 + 0.1*g2; v2 = 0.999*v1 + 0.001*g2^2.
  close(step2.state.m[0], 0.9 * step1.state.m[0] + 0.1 * adam.step2.gradients[0], 1e-15);
  close(step2.state.m[2], 0.9 * step1.state.m[2] + 0.1 * adam.step2.gradients[2], 1e-15);
  close(step2.state.v[2], 0.999 * step1.state.v[2] + 0.001 * adam.step2.gradients[2] ** 2, 1e-15);
});

test('brokenAdamStep omits bias correction: step 1 moves ~3.162x further and lands far from the reference', () => {
  const adam = fixture.adam;
  const state0 = createAdamState(fixture.params);
  const corrected = adamStep(fixture.params, adam.step1.gradients, state0, {
    learningRate: adam.learningRate,
    beta1: adam.beta1,
    beta2: adam.beta2,
    epsilon: adam.epsilon,
  });
  const broken = brokenAdamStep(fixture.params, adam.step1.gradients, state0, { learningRate: adam.learningRate });
  closeArray(broken.params, fixture.brokenAdamStep1.expectedParams, 1e-9, 'broken params');
  // m/v state updates are identical; only the bias-correction denominator differs.
  closeArray(broken.state.m, corrected.state.m, 1e-15, 'm state same');
  closeArray(broken.state.v, corrected.state.v, 1e-15, 'v state same');
  assert.equal(broken.state.t, 1);
  const correctedMove0 = Math.abs(fixture.params[0] - corrected.params[0]);
  const brokenMove0 = Math.abs(fixture.params[0] - broken.params[0]);
  const ratio = brokenMove0 / correctedMove0;
  // epsilon in the denominators causes a ~2e-6 deviation from the ideal 0.1/sqrt(0.001).
  close(ratio, Math.sqrt((1 - adam.beta1) ** 2 / (1 - adam.beta2)), 1e-5, 'move ratio formula');
  close(ratio, 3.1622776601683795, 1e-5, 'move ratio 0.1/sqrt(0.001)');
  close(ratio, fixture.brokenAdamStep1.expectedMoveRatio, 1e-5);
  // The broken update over-shoots: parameter 0 lands at ~0.684 vs correct ~0.900.
  close(broken.params[0], 1 - 0.1 * 0.1 / Math.sqrt(0.001), 1e-5);
  assert.ok(Math.abs(broken.params[0] - corrected.params[0]) > 0.2);
  // It does not silently return NaN; it is a wrong-but-finite update.
  assert.ok(broken.params.every((value) => Number.isFinite(value)));
  assert.throws(() => brokenAdamStep(fixture.params, adam.step1.gradients, null), /Adam state/);
});

test('optimizer steps are functional (no input/state mutation) and support nested array/object trees', () => {
  const params = [[1, 2], [3, 4]];
  const grads = [[0.1, 0.2], [0.3, 0.4]];
  const paramsSnapshot = deepCopy(params);
  const gradsSnapshot = deepCopy(grads);
  const next = sgdStep(params, grads, { learningRate: 0.1 });
  assert.deepEqual(next, [[0.99, 1.98], [2.97, 3.96]]);
  assert.deepEqual(params, paramsSnapshot, 'params not mutated');
  assert.deepEqual(grads, gradsSnapshot, 'grads not mutated');
  // Adam on nested arrays: state is zero-shaped, step 1 moves both leaves toward +/- lr,
  // and neither the input params nor the input state object are mutated.
  const state0 = createAdamState(params);
  const stateSnapshot = deepCopy(state0);
  const step = adamStep(params, grads, state0, { learningRate: 0.1 });
  assert.deepEqual(params, paramsSnapshot);
  assert.deepEqual(state0, stateSnapshot, 'state0 not mutated');
  assert.ok(Math.abs(params[0][0] - step.params[0][0]) <= 0.1 + 1e-9 && Math.abs(params[0][0] - step.params[0][0]) > 0.09);
  assert.ok(Math.abs(params[1][1] - step.params[1][1]) <= 0.1 + 1e-9 && Math.abs(params[1][1] - step.params[1][1]) > 0.09);
  assert.equal(step.state.t, 1);
  // zero-shaped state helper is structurally aligned.
  assert.deepEqual(zerosLike({ W: [[1, 2]], b: [3] }), { W: [[0, 0]], b: [0] });
  // SGD with momentum: v1 = g, p1 = p - lr*g; v2 = m*g + g2.
  const momentum = sgdMomentumStep([1, 2], [0.5, -0.5], [0, 0], { learningRate: 0.1, momentum: 0.9 });
  closeArray(momentum.velocity, [0.5, -0.5], 1e-15, 'momentum v1');
  closeArray(momentum.params, [0.95, 2.05], 1e-15, 'momentum p1');
  const momentum2 = sgdMomentumStep(momentum.params, [0.5, 0.5], momentum.velocity, { learningRate: 0.1, momentum: 0.9 });
  closeArray(momentum2.velocity, [0.95, 0.05], 1e-15, 'momentum v2');
  close(momentum2.params[0], 0.95 - 0.095, 1e-12);
  close(momentum2.params[1], 2.05 - 0.005, 1e-12);
});

test('optimizer APIs validate shapes, learning rates, betas, and state', () => {
  assert.throws(() => sgdStep([1, 2], [1], { learningRate: 0.1 }), /tree shape mismatch|lengths/);
  assert.throws(() => sgdStep([1, 2], [[1, 2]], { learningRate: 0.1 }), /tree shape mismatch|array vs/);
  assert.throws(() => sgdStep([1, 2], [1, 2], { learningRate: 0 }), /learningRate/);
  assert.throws(() => sgdStep([1, 2], [1, 2], { learningRate: -0.1 }), /learningRate/);
  assert.throws(() => sgdStep([1, NaN], [1, 2], { learningRate: 0.1 }), /finite numbers/);
  assert.throws(() => sgdStep(null, [1], { learningRate: 0.1 }), /numeric tree/);
  assert.throws(() => createAdamState('x'), /numeric tree/);
  const state = createAdamState([1, 2]);
  assert.throws(() => adamStep([1, 2], [0.1, 0.2], state, { beta1: 1 }), /beta1 must be in \[0, 1\)/);
  assert.throws(() => adamStep([1, 2], [0.1, 0.2], state, { beta2: 1 }), /beta2 must be in \[0, 1\)/);
  assert.throws(() => adamStep([1, 2], [0.1, 0.2], state, { epsilon: 0 }), /epsilon/);
  assert.throws(() => adamStep([1, 2], [0.1], state), /tree shape mismatch|lengths/);
  assert.throws(() => adamStep([1, 2], [0.1, 0.2], state.m), /state must have/);
  assert.throws(() => adamStep([1, 2], [0.1, 0.2], { t: 0, m: [0], v: [0] }), /tree shape mismatch|lengths/);
  assert.throws(() => adamStep([1, 2], [0.1, 0.2], { t: -1, m: [0, 0], v: [0, 0] }), /t/);
  assert.throws(() => sgdMomentumStep([1, 2], [1, 2], [0, 0], { learningRate: 0.1, momentum: 1 }), /momentum/);
  assert.throws(() => sgdMomentumStep([1, 2], [1, 2], [0], { learningRate: 0.1 }), /tree shape mismatch|lengths/);
});
