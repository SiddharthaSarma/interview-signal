// Deliberately broken implementations for the mechanics lab — for DIAGNOSIS
// ONLY. Nothing here may be imported by the known-answer reference, report, or
// tokenizer/optimizer/attention APIs. Each defect has a correct counterpart and
// a diagnosis note; tests assert both the wrong behavior and the fix so the
// failures are reproducible evidence, not comments.
//
//   naiveSoftmax(logits)             exp without max-shift; all--Infinity -> NaN;
//                                    [1000,1001] -> [NaN,NaN] (correct: softmax)
//   nonCausalAttention(q,k,v)        full attention with no causal mask; query 0
//                                    sees future keys/values (correct: causalAttention)
//   brokenGradients(params,X,y)      omits the 1/N batch mean; gradients N x too
//                                    large; fails gradientCheck (correct: mlpGradients)
//   brokenAdamStep(...)              Adam without bias correction on step 1:
//                                    m/sqrt(v) moves params ~3.162x too far
//                                    (correct: adamStep); see KNOWN_ANSWERS.md
//   naiveDecodeUtf8(bytes)           String.fromCharCode -> Latin-1 mojibake for
//                                    multi-byte UTF-8 (correct: decodeUtf8)

import { softmax } from './softmax.mjs';
import { mapTree } from './tree.mjs';

/** DO NOT USE: naive exp without the max shift. */
export function naiveSoftmax(logits) {
  const exps = logits.map((value) => Math.exp(value));
  const sum = exps.reduce((total, value) => total + value, 0);
  return exps.map((value) => value / sum);
}

/** DO NOT USE: full attention with no causal mask; every query sees every key. */
export function nonCausalAttention(q, k, v) {
  const Tq = q.length;
  const d = q[0].length;
  const S = k.length;
  const dv = v[0].length;
  const weights = [];
  const output = Array.from({ length: Tq }, () => new Array(dv).fill(0));
  for (let i = 0; i < Tq; i += 1) {
    const scores = [];
    for (let j = 0; j < S; j += 1) {
      let dot = 0;
      for (let c = 0; c < d; c += 1) dot += q[i][c] * k[j][c];
      scores.push(dot / Math.sqrt(d));
    }
    const row = softmax(scores); // stable softmax, but NO causal mask
    weights.push(row);
    for (let c = 0; c < dv; c += 1) {
      let total = 0;
      for (let j = 0; j < S; j += 1) total += row[j] * v[j][c];
      output[i][c] = total;
    }
  }
  return { output, weights, keyCount: S };
}

/**
 * DO NOT USE: analytic gradients that sum over the batch without dividing by N.
 * The correct gradients are for the MEAN loss; these are N times too large.
 */
export function brokenGradients(params, X, y) {
  const { W1, b1, W2, b2 } = params;
  const dIn = W1.length;
  const H = b1.length;
  const C = b2.length;
  const N = X.length;
  const grads = {
    W1: Array.from({ length: dIn }, () => new Array(H).fill(0)),
    b1: new Array(H).fill(0),
    W2: Array.from({ length: H }, () => new Array(C).fill(0)),
    b2: new Array(C).fill(0),
  };
  for (let n = 0; n < N; n += 1) {
    const x = X[n];
    const z1 = new Array(H).fill(0);
    for (let h = 0; h < H; h += 1) {
      let total = b1[h];
      for (let i = 0; i < dIn; i += 1) total += x[i] * W1[i][h];
      z1[h] = total;
    }
    const hidden = z1.map((value) => Math.tanh(value));
    const logits = new Array(C).fill(0);
    for (let c = 0; c < C; c += 1) {
      let total = b2[c];
      for (let h = 0; h < H; h += 1) total += hidden[h] * W2[h][c];
      logits[c] = total;
    }
    const probs = softmax(logits);
    const dlogits = new Array(C);
    for (let c = 0; c < C; c += 1) dlogits[c] = probs[c] - (y[n] === c ? 1 : 0); // BUG: missing / N
    for (let c = 0; c < C; c += 1) grads.b2[c] += dlogits[c];
    for (let h = 0; h < H; h += 1) {
      let acc = 0;
      for (let c = 0; c < C; c += 1) acc += dlogits[c] * W2[h][c];
      const dz = acc * (1 - hidden[h] * hidden[h]);
      grads.b1[h] += dz;
      for (let c = 0; c < C; c += 1) grads.W2[h][c] += hidden[h] * dlogits[c];
      for (let i = 0; i < dIn; i += 1) grads.W1[i][h] += x[i] * dz;
    }
  }
  return grads;
}

/**
 * DO NOT USE: Adam update without bias correction. Uses raw m/sqrt(v) instead
 * of mHat/sqrt(vHat); at step 1 this moves parameters by ~3.162*lr*sign(g).
 */
export function brokenAdamStep(params, grads, state, options = {}) {
  const { learningRate = 0.1, beta1 = 0.9, beta2 = 0.999, epsilon = 1e-8 } = options;
  if (!state || !Number.isInteger(state.t)) throw new TypeError('brokenAdamStep needs an Adam state from createAdamState');
  const nextM = mapTree(state.m, (m, path) => {
    let g = grads;
    for (const index of path) g = g[index];
    return beta1 * m + (1 - beta1) * g;
  });
  const nextV = mapTree(state.v, (v, path) => {
    let g = grads;
    for (const index of path) g = g[index];
    return beta2 * v + (1 - beta2) * g * g;
  });
  const nextParams = mapTree(params, (p, path) => {
    let m = nextM;
    let v = nextV;
    for (const index of path) {
      m = m[index];
      v = v[index];
    }
    return p - (learningRate * m) / (Math.sqrt(v) + epsilon); // BUG: no /(1-beta^t)
  });
  return { params: nextParams, state: { t: state.t + 1, m: nextM, v: nextV } };
}

/** DO NOT USE: Latin-1 byte-to-string decoding; corrupts multi-byte UTF-8. */
export function naiveDecodeUtf8(bytes) {
  return String.fromCharCode(...bytes);
}

/** Diagnosis notes used by tests/report (not executable defects). */
export const BROKEN_DEFECTS = [
  {
    defect: 'naiveSoftmax',
    bug: 'exp(logits) without subtracting the row max',
    symptom: 'overflow/underflow: [1000,1001] or [-1000,-1001] returns [NaN,NaN]; all--Infinity returns NaNs instead of raising',
    correct: 'softmax (max-shifted, validates masked rows)',
  },
  {
    defect: 'nonCausalAttention',
    bug: 'attends to all keys with no causal mask',
    symptom: 'query row 0 output changes when future keys/values are perturbed; leaks future tokens',
    correct: 'causalAttention (position i sees only keys j <= queryOffset + i)',
  },
  {
    defect: 'brokenGradients',
    bug: 'omits the 1/N batch mean in dlogits',
    symptom: 'analytic gradients are N times the numerical gradient of the mean loss; gradientCheck fails',
    correct: 'mlpGradients (batch-mean backprop)',
  },
  {
    defect: 'brokenAdamStep',
    bug: 'Adam without bias correction (uses raw m/sqrt(v))',
    symptom: 'step 1 moves each parameter ~3.162*lr*sign(g) instead of ~lr*sign(g); m/v state is also left uncorrected for the next call',
    correct: 'adamStep (mHat=m/(1-beta1^t), vHat=v/(1-beta2^t))',
  },
  {
    defect: 'naiveDecodeUtf8',
    bug: 'String.fromCharCode on raw UTF-8 bytes (Latin-1)',
    symptom: 'multi-byte UTF-8 such as "é", CJK, or emoji decodes to mojibake instead of the original text',
    correct: 'decodeUtf8 / TextDecoder UTF-8 (with fatal or replacement behavior)',
  },
];
