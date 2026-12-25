#!/usr/bin/env node
// Deterministic known-answer report for the DL/LLM mechanics lab.
//
// Usage (from the repository root or this lab directory):
//   node labs/ai/dl-llm-mechanics/src/report.mjs
//   node labs/ai/dl-llm-mechanics/src/report.mjs --json
//   node labs/ai/dl-llm-mechanics/src/report.mjs --write-expected
//
// The default output is the learner summary pinned in expected/summary.txt;
// --json prints the full report pinned in expected/report.v1.json.
// --write-expected regenerates both pinned files after an intentional change.
//
// Every number here is a synthetic known-answer/arithmetic value: gradients and
// optimizer steps are computed on toy fixtures, attention/tokenizer/decoding on
// tiny hand-checkable inputs, and memory values from stated formulas for
// HYPOTHETICAL model configs. Nothing is a hardware measurement or benchmark.

import { readFileSync, writeFileSync } from 'node:fs';
import { softmax, logSoftmax, logSumExp } from './softmax.mjs';
import { causalAttention, createKvCache, appendKv, attentionWithCache } from './attention.mjs';
import { mlpForward, mlpGradients, mlpLoss, gradientCheck, compareGradients, numericalGradient } from './gradient.mjs';
import { sgdStep, adamStep, createAdamState, trainMlpSgd } from './optim.mjs';
import { parameterBreakdown, trainingFootprint, kvCacheBytes, attentionScoreBytes, compareToBudget, bytesToGB, bytesToGiB } from './memory.mjs';
import { trainBpe, encode, decodeTokens, summarizeTokenizer } from './tokenizer.mjs';
import { selectNextToken } from './decoding.mjs';
import { brokenGradients, brokenAdamStep, nonCausalAttention, naiveSoftmax, naiveDecodeUtf8, BROKEN_DEFECTS } from './broken.mjs';
import { mulberry32 } from './rng.mjs';

const FIXTURE_URL = (name) => new URL(`../fixtures/${name}`, import.meta.url);
const EXPECTED_DIR = new URL('../expected/', import.meta.url);
const readFixture = (name) => JSON.parse(readFileSync(FIXTURE_URL(name), 'utf8'));
const decodeNulls = (value) => (value === null ? -Infinity : Array.isArray(value) ? value.map(decodeNulls) : value);
const round = (value, digits = 12) => {
  if (typeof value !== 'number') return value;
  const factor = 10 ** digits;
  const out = Math.round(value * factor) / factor;
  return out === 0 ? 0 : out;
};
const roundDeep = (value, digits = 12) => {
  if (typeof value === 'number') return round(value, digits);
  if (Array.isArray(value)) return value.map((entry) => roundDeep(entry, digits));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, roundDeep(entry, digits)]));
  }
  return value;
};
const close = (a, b, tolerance = 1e-11) => Math.abs(a - b) <= tolerance;

function attentionEvidence(fixtures) {
  const hand = causalAttention([[1], [1]], [[1], [2], [3]], [[10], [20], [30]]);
  const kv = fixtures['attention-cases.json'].kvReuse;
  const q = kv.q;
  const k = kv.k;
  const v = kv.v;
  const full = causalAttention(q, k, v);
  let cache = createKvCache({ d: 2, dv: 2 });
  cache = appendKv(cache, k.slice(0, kv.prefillTokens), v.slice(0, kv.prefillTokens));
  const prefill = attentionWithCache(q.slice(0, kv.prefillTokens), cache, { queryOffset: 0 });
  const outputs = [...prefill.output];
  const keyCounts = [prefill.keyCount];
  for (let i = kv.prefillTokens; i < q.length; i += 1) {
    cache = appendKv(cache, [k[i]], [v[i]]);
    const step = attentionWithCache([q[i]], cache, { queryOffset: i });
    outputs.push(step.output[0]);
    keyCounts.push(step.keyCount);
  }
  // Causal leak checks: perturb a future key/value and compare query row 0.
  const q0 = [[0.5, -0.25]];
  const kPerturbed = [[1, 0], [9, 9], [1, 1], [-1, 0.5]];
  const vPerturbed = [[2, -1], [90, 90], [4, 4], [6, 2]];
  const causalBefore = causalAttention(q0, k, v, { queryOffset: 0, mask: [[0, 0, 0, 0]] }).output[0];
  const causalAfter = causalAttention(q0, kPerturbed, vPerturbed, { queryOffset: 0, mask: [[0, 0, 0, 0]] }).output[0];
  const nonCausalBefore = nonCausalAttention(q0, k, v).output[0];
  const nonCausalAfter = nonCausalAttention(q0, kPerturbed, vPerturbed).output[0];
  const causalRow0Stable = close(causalBefore[0], causalAfter[0]) && close(causalBefore[1], causalAfter[1]);
  const nonCausalRow0Changed = !(close(nonCausalBefore[0], nonCausalAfter[0]) && close(nonCausalBefore[1], nonCausalAfter[1]));
  // A value row hidden by an additive padding mask must not affect any output.
  const padMask = [[0, 0, -Infinity], [0, 0, -Infinity], [0, 0, -Infinity]];
  const vMaskPerturbed = [[1, 2], [3, 4], [999, -999]];
  const maskedBefore = causalAttention([[1, 0], [0, 1], [1, 1]], [[1, 0], [0, 1], [1, 1]], [[1, 2], [3, 4], [5, 6]], { mask: padMask }).output;
  const maskedAfter = causalAttention([[1, 0], [0, 1], [1, 1]], [[1, 0], [0, 1], [1, 1]], vMaskPerturbed, { mask: padMask }).output;
  let maskedKeyValueIgnored = true;
  for (let i = 0; i < maskedBefore.length; i += 1) {
    for (let c = 0; c < maskedBefore[0].length; c += 1) {
      if (!close(maskedBefore[i][c], maskedAfter[i][c])) maskedKeyValueIgnored = false;
    }
  }
  return {
    handD1: {
      note: 'q=[[1],[1]], k=[[1],[2],[3]], v=[[10],[20],[30]]; d=1 so scale=1; row 0 sees only key 0, row 1 sees keys 0-1 (see KNOWN_ANSWERS.md)',
      output: roundDeep(hand.output),
      weights: roundDeep(hand.weights),
    },
    scaledD2: {
      note: 'q=k=[[1,0],[0,1],[1,1]], v=[[1,2],[3,4],[5,6]]; scale=sqrt(2); full causal weights',
      fixtureCase: 'scaled-d2',
    },
    kvReuse: {
      note: 'prefill with 2 tokens, then append one K/V row and query one token per step; incremental outputs must equal one full causal attention call',
      fullOutput: roundDeep(full.output),
      incrementalOutput: roundDeep(outputs),
      keyCounts,
      matchesFull: outputs.every((row, i) => row.every((value, c) => close(value, full.output[i][c], 1e-12))),
      cacheLengths: [kv.prefillTokens, ...keyCounts.slice(1)],
      finalCacheLength: cache.length,
    },
    leakChecks: {
      note: 'causal query row 0 must be unchanged by perturbing future keys/values; the deliberately non-causal attention must change (leak)',
      causalRow0Stable,
      nonCausalRow0Changed,
      maskedKeyValueIgnored,
      causalOutputRow0: roundDeep(causalBefore),
      causalPerturbedOutputRow0: roundDeep(causalAfter),
      nonCausalOutputRow0: roundDeep(nonCausalBefore),
      nonCausalPerturbedOutputRow0: roundDeep(nonCausalAfter),
    },
  };
}

function gradientEvidence(fixtures) {
  const hand = fixtures['gradient-cases.json'].handOneSample;
  const batch = fixtures['gradient-cases.json'].batch;
  const handCheck = gradientCheck({ params: hand.params, X: hand.X, y: hand.y });
  const batchCheck = gradientCheck({ params: batch.params, X: batch.X, y: batch.y, epsilon: batch.epsilon });
  const numeric = numericalGradient((candidate) => mlpLoss(candidate, batch.X, batch.y), batch.params, { epsilon: batch.epsilon });
  const broken = compareGradients(brokenGradients(batch.params, batch.X, batch.y), numeric, { atol: batch.expected.atol, rtol: batch.expected.rtol });
  const xor = fixtures['gradient-cases.json'].xorTraining;
  const trained = trainMlpSgd({ params: xor.params, X: xor.X, y: xor.y, steps: xor.steps, learningRate: xor.learningRate });
  const probs = mlpForward(trained.params, xor.X, xor.y).probs;
  return {
    handOneSample: {
      note: 'single-sample tanh MLP derived by hand in KNOWN_ANSWERS.md',
      loss: round(handCheck.loss),
      maxAbsError: round(handCheck.maxAbsError),
      maxRelError: round(handCheck.maxRelError),
      passed: handCheck.passed,
      leavesChecked: handCheck.leavesChecked,
    },
    batch: {
      note: '4-sample batch, 3 classes; central-difference epsilon 1e-5 compared with analytic gradients (atol 1e-6, rtol 1e-5)',
      loss: round(batchCheck.loss),
      maxAbsError: round(batchCheck.maxAbsError),
      maxRelError: round(batchCheck.maxRelError),
      passed: batchCheck.passed,
      leavesChecked: batchCheck.leavesChecked,
    },
    brokenGradient: {
      note: 'brokenGradients omits the 1/N mean: analytic gradient is N=4 times the numerical gradient of the mean loss',
      passed: broken.passed,
      maxAbsError: round(broken.maxAbsError),
      maxRelError: round(broken.maxRelError),
      worstParameter: broken.worst.parameter,
    },
    xorTraining: {
      note: 'toy XOR [-1,-1],[-1,1],[1,-1],[1,1] -> [0,1,1,0]; tanh MLP 2-3-2; full-batch SGD 300 steps, lr 0.5 from fixed fixture init',
      initialLoss: round(trained.initialLoss),
      finalLoss: round(trained.finalLoss),
      predictions: probs.map((row) => row.indexOf(Math.max(...row))),
      expectedLabels: xor.y,
      accuracy: probs.filter((row, i) => row.indexOf(Math.max(...row)) === xor.y[i]).length / xor.y.length,
    },
  };
}

function optimizerEvidence(fixtures) {
  const opt = fixtures['optimizer-cases.json'];
  const sgd = sgdStep(opt.params, opt.sgd.gradients, { learningRate: opt.sgd.learningRate });
  const adam = opt.adam;
  const s1 = adamStep(opt.params, adam.step1.gradients, createAdamState(opt.params), {
    learningRate: adam.learningRate,
    beta1: adam.beta1,
    beta2: adam.beta2,
    epsilon: adam.epsilon,
  });
  const s2 = adamStep(s1.params, adam.step2.gradients, s1.state, {
    learningRate: adam.learningRate,
    beta1: adam.beta1,
    beta2: adam.beta2,
    epsilon: adam.epsilon,
  });
  const broken = brokenAdamStep(opt.params, opt.brokenAdamStep1.gradients, createAdamState(opt.params), {
    learningRate: opt.brokenAdamStep1.learningRate,
  });
  const correctedMove = Math.abs(opt.params[0] - s1.params[0]);
  const brokenMove = Math.abs(opt.params[0] - broken.params[0]);
  return {
    note: 'known-answer one/two-step updates; bias-corrected Adam step 1 moves every parameter by ~learningRate*sign(g); uncorrected Adam moves ~3.162x further',
    sgd: { params: roundDeep(sgd), expected: opt.sgd.expected },
    adamStep1: { params: roundDeep(s1.params), state: { t: s1.state.t, m: roundDeep(s1.state.m), v: roundDeep(s1.state.v) }, expectedParams: adam.step1.expectedParams },
    adamStep2: { params: roundDeep(s2.params), state: { t: s2.state.t, m: roundDeep(s2.state.m), v: roundDeep(s2.state.v) }, expectedParams: adam.step2.expectedParams },
    brokenAdamStep1: { params: roundDeep(broken.params), expectedParams: opt.brokenAdamStep1.expectedParams, moveRatioVsCorrected: round(brokenMove / correctedMove) },
    correctedMove: round(correctedMove),
    brokenMove: round(brokenMove),
  };
}

function memoryEvidence(fixtures) {
  const mem = fixtures['memory-calc-cases.json'];
  const { tiny, illustrative, gqa } = mem.configs;
  const tinyParams = parameterBreakdown(tiny);
  const bigParams = parameterBreakdown(illustrative);
  const adam = trainingFootprint({ config: illustrative });
  const sgdNoMaster = trainingFootprint({ config: illustrative, optimizer: 'sgd', includeMasterWeights: false });
  const fp16Only = trainingFootprint({ config: illustrative, optimizer: 'sgd', includeMasterWeights: false, gradDtype: 'fp16' });
  const kv1 = kvCacheBytes({ config: illustrative, batch: 1, seqLen: 4096 });
  const kv8 = kvCacheBytes({ config: illustrative, batch: 8, seqLen: 4096 });
  const kvGqa1 = kvCacheBytes({ config: gqa, batch: 1, seqLen: 4096 });
  const kvGqa8 = kvCacheBytes({ config: gqa, batch: 8, seqLen: 4096 });
  const scores1 = attentionScoreBytes({ config: illustrative, batch: 1, seqLen: 4096 });
  const scores8 = attentionScoreBytes({ config: illustrative, batch: 8, seqLen: 4096 });
  const budget = compareToBudget(adam.totalBytes, mem.expected.illustrativeDeviceBudget.budgetBytes, mem.expected.illustrativeDeviceBudget.label);
  const withUnits = (bytes) => ({ bytes, decimalGB: round(bytesToGB(bytes), 3), GiB: round(bytesToGiB(bytes), 3) });
  return {
    note: 'HYPOTHETICAL config arithmetic only (no biases, no learned positional embeddings, 2 pre-norm LayerNorms/layer, 2-matrix MLP, untied head). Bytes exact; GB=1e9 B, GiB=2^30 B. Training footprint excludes activations/attention-score buffers/allocator overhead/scale-zero metadata (lower bound). Not a hardware measurement or a real checkpoint.',
    parameterCounts: {
      tiny: { config: tiny, breakdown: roundDeep(tinyParams) },
      illustrative: { config: illustrative, breakdown: roundDeep(bigParams) },
    },
    trainingFootprints: {
      adamMixedPrecision: { ...withUnits(adam.totalBytes), breakdown: { weightBytes: adam.weightBytes, gradientBytes: adam.gradientBytes, masterWeightBytes: adam.masterWeightBytes, optimizerStateBytes: adam.optimizerStateBytes }, optimizer: 'adam', weightDtype: 'fp16', gradDtype: 'fp16' },
      sgdNoMasterNoState: withUnits(sgdNoMaster.totalBytes),
      fp16OnlyWeightsAndGrads: withUnits(fp16Only.totalBytes),
    },
    kvCache: {
      illustrativeBatch1Seq4096: withUnits(kv1.bytes),
      illustrativeBatch8Seq4096: withUnits(kv8.bytes),
      gqaBatch1Seq4096: withUnits(kvGqa1.bytes),
      gqaBatch8Seq4096: withUnits(kvGqa8.bytes),
      perTokenBytes: { fullHeads: kv1.perTokenBytes, gqaKvHeads8: kvGqa1.perTokenBytes },
      gqaReductionVsFullHeads: kvGqa1.gqaReductionVsFullHeads,
    },
    attentionScores: {
      illustrativeBatch1Seq4096: withUnits(scores1.bytes),
      illustrativeBatch8Seq4096: withUnits(scores8.bytes),
    },
    illustrativeDeviceBudget: {
      budgetBytes: budget.budgetBytes,
      budgetGB: round(bytesToGB(budget.budgetBytes), 3),
      exceeds: budget.exceeds,
      overByBytes: budget.overByBytes,
      overByGB: round(bytesToGB(budget.overByBytes), 3),
      utilization: round(budget.utilization, 3),
      note: 'compared arithmetically with an illustrative 80 GB (decimal) budget; not a hardware claim. Activations and score buffers would add further memory.',
    },
  };
}

function tokenizerEvidence(fixtures) {
  const fixture = fixtures['tokenizer-cases.json'];
  const tokenizer = trainBpe(fixture.corpus, { numMerges: fixture.numMerges, minFrequency: fixture.minFrequency });
  const summary = summarizeTokenizer(tokenizer);
  const encodeSamples = fixture.encodeCases.map((entry) => ({ text: entry.text, ids: encode(entry.text, tokenizer), note: entry.note }));
  const roundTrips = fixture.roundTripCases.map((text) => {
    const ids = encode(text, tokenizer);
    const back = decodeTokens(ids, tokenizer);
    return { text, ids, roundTrips: back === text };
  });
  const specials = fixture.specialCases.map((entry) => {
    const ids = encode(entry.text, tokenizer, entry.options);
    return { text: entry.text, options: entry.options, ids, decoded: decodeTokens(ids, tokenizer), expectedIds: entry.expectedIds };
  });
  const utf8 = fixture.utf8Cases.map((entry) => {
    let nonFatal = null;
    let fatalThrows = false;
    try {
      nonFatal = decodeTokens(entry.bytes, tokenizer);
    } catch {
      nonFatal = 'THREW';
    }
    try {
      decodeTokens(entry.bytes, tokenizer, { fatal: true });
      fatalThrows = false;
    } catch {
      fatalThrows = true;
    }
    return { bytes: entry.bytes, note: entry.note, nonFatal, fatalThrows, expectedNonFatal: entry.expectedNonFatal };
  });
  return {
    note: 'byte-level BPE trained on 6 synthetic words (counts 2 each); ids 0-255 bytes, 256 BOS, 257 EOS, 258+ merges. Merges ordered by pair frequency (weighted), ties by smallest (first id, second id); raw byte ids are smaller than merge ids.',
    vocabSize: tokenizer.vocabSize,
    merges: tokenizer.merges.map((merge) => ({ pair: [...merge.pair], newId: merge.newId, count: merge.count })),
    training: tokenizer.training,
    encodeSamples,
    roundTripCount: roundTrips.length,
    roundTripFailures: roundTrips.filter((entry) => !entry.roundTrips).length,
    specials,
    utf8,
    invalidIdChecks: ['negative', 'fractional', 'out-of-vocab ids are rejected by assertTokenIds (see tests/tokenizer.test.mjs)'],
  };
}

function decodingEvidence(fixtures) {
  const fixture = fixtures['decoding-cases.json'];
  const cases = fixture.cases.map((entry) => {
    const { seed, ...rest } = entry.options;
    const options = { ...rest };
    if (seed !== undefined) options.rng = mulberry32(seed);
    const result = selectNextToken(decodeNulls(entry.logits), options);
    return {
      name: entry.name,
      tokenId: result.tokenId,
      probability: round(result.probability),
      keptIds: result.kept.map((item) => item.id),
      rngDraw: result.rngDraw === null ? null : round(result.rngDraw),
      expectedTokenId: entry.expected.tokenId,
      matchesFixture: result.tokenId === entry.expected.tokenId && result.kept.every((item, i) => item.id === entry.expected.kept[i].id && close(item.probability, entry.expected.kept[i].probability, 1e-9)),
    };
  });
  return {
    note: 'greedy = argmax (ties smallest id); sample = temperature softmax -> topK -> topP -> renormalize -> one seeded rng draw walked in ascending token-id order. Logits fixtures encode -Infinity as null.',
    cases,
    allCasesMatchFixtures: cases.every((entry) => entry.matchesFixture),
  };
}

function brokenEvidence() {
  return {
    note: 'DIAGNOSIS ONLY: broken implementations live in src/broken.mjs and are never used by the report/known-answer reference. tests/broken.test.mjs asserts both the wrong behavior and the correct counterpart.',
    defects: BROKEN_DEFECTS.map((entry) => ({ defect: entry.defect, bug: entry.bug, symptom: entry.symptom, correct: entry.correct })),
    probe: {
      naiveSoftmaxLarge: [1000, 1001].map((x) => Number.isNaN(naiveSoftmax([1000, 1001])[x - 1000])),
      stableSoftmaxLargeFinite: softmax([1000, 1001]).every((value) => Number.isFinite(value)),
      nonCausalLeaksFuture: (() => {
        const a = nonCausalAttention([[0.5, -0.25]], [[1, 0], [9, 9]], [[2, -1], [90, 90]]).output[0];
        const b = nonCausalAttention([[0.5, -0.25]], [[1, 0], [1, 1]], [[2, -1], [4, 4]]).output[0];
        return !(close(a[0], b[0], 1e-12) && close(a[1], b[1], 1e-12));
      })(),
      naiveDecodeEmoji: naiveDecodeUtf8([0xf0, 0x9f, 0x9a, 0x80]),
      correctDecodeEmoji: (() => {
        const tok = trainBpe(['a'], { numMerges: 0 });
        return decodeTokens([0xf0, 0x9f, 0x9a, 0x80], tok);
      })(),
    },
  };
}

/**
 * Build the full known-answer report from fixtures + implementations.
 * No wall clock, no network, no randomness outside seeded fixtures.
 */
export function buildReport() {
  const fixtures = {
    'softmax-cases.json': readFixture('softmax-cases.json'),
    'attention-cases.json': readFixture('attention-cases.json'),
    'gradient-cases.json': readFixture('gradient-cases.json'),
    'optimizer-cases.json': readFixture('optimizer-cases.json'),
    'memory-calc-cases.json': readFixture('memory-calc-cases.json'),
    'tokenizer-cases.json': readFixture('tokenizer-cases.json'),
    'decoding-cases.json': readFixture('decoding-cases.json'),
  };
  const softmaxEvidence = fixtures['softmax-cases.json'].cases.map((entry) => {
    const input = decodeNulls(entry.input);
    const actual = softmax(input);
    const stable = actual.every((value) => Number.isFinite(value) && value >= 0 && value <= 1);
    return { name: entry.name, input: entry.input, output: roundDeep(actual), sum: round(actual.reduce((a, b) => a + b, 0)), stable, matchesExpected: actual.every((value, i) => close(value, entry.expected[i], 1e-9)) };
  });
  const report = {
    schemaVersion: 1,
    lab: 'dl-llm-mechanics',
    synthetic: true,
    disclaimer:
      'SYNTHETIC known-answer fixture: toy values, formula arithmetic for hypothetical configs, and hand-checkable examples. No hardware measurements, no real model weights, no network/GPU. Not a benchmark.',
    targets: ['numerical gradient checks', 'one optimizer update', 'causal attention with KV reuse', 'stable softmax', 'tokenizer/decoding edge fixtures', 'memory/parameter/optimizer arithmetic', 'shape/dtype/mask assertions', 'broken-implementation diagnosis'],
    softmax: { note: 'stable max-shifted softmax; JSON null decodes to -Infinity; all--Infinity rows raise (tests/softmax.test.mjs)', cases: softmaxEvidence, logSumExp: { unit: round(logSumExp([0, 0])), increasing: round(logSumExp([1, 2, 3])) }, logSoftmaxMasked: logSoftmax([0, -Infinity, 0]).map((value) => (value === -Infinity ? null : round(value))) },
    attention: attentionEvidence(fixtures),
    gradient: gradientEvidence(fixtures),
    optimizer: optimizerEvidence(fixtures),
    memory: memoryEvidence(fixtures),
    tokenizer: tokenizerEvidence(fixtures),
    decoding: decodingEvidence(fixtures),
    brokenDiagnosis: brokenEvidence(),
    limitations: [
      'All fixtures are synthetic and tiny; numerical-gradient errors are float64 central-difference artifacts, not a proof of a production autograd engine.',
      'JS numbers are float64; no float32/bf16 storage path or GPU kernel is exercised. Dtype assertions are logical (plain numeric arrays = float64, booleans = bool, typed arrays per constructor).',
      'Softmax/attention support 1-D softmax and single-head 2-D attention only; batched/3-D attention, RoPE, GQA kernel layout, flash attention, dropout, and masking beyond additive 0/-Infinity are out of scope.',
      'Memory arithmetic is formula evaluation for HYPOTHETICAL configs (no biases, no learned positional embeddings, 2 pre-norm LayerNorms/layer, 2-matrix MLP, untied head). It excludes activations, attention-score buffers, step temporaries, allocator fragmentation, communication buffers, and quantization scale/zero metadata; int4/int8 bytes are lower bounds.',
      'Optimizer/training evidence is toy-scale: one/two Adam steps and 300 SGD steps on 4 XOR points; no convergence, wall-clock, large-batch, mixed-precision, or distributed training claims.',
      'Tokenizer is byte-level BPE with a grammar-free corpus and tie-break by token id; it is not GPT-2/tiktoken/SentencePiece (no regex pre-tokenization, byte fallback, or production speed).',
      'Decoding covers greedy, temperature, top-k, top-p, and seeded sampling with one token step; beam search, repetition penalties, stop conditions, logit bias, and EOS handling in a loop are not implemented.',
      'Broken implementations are diagnosis artifacts and must never be imported by production code or cited as reference results.',
    ],
  };
  return roundDeep(report, 12);
}

/** Deterministic human-readable summary pinned in expected/summary.txt. */
export function formatSummary(report) {
  const lines = [];
  const gb = (bytes) => `${(bytes / 1e9).toFixed(2)} GB / ${(bytes / 2 ** 30).toFixed(2)} GiB`;
  const fixed = (value, digits = 3) => (value === null || value === undefined ? 'n/a' : value.toFixed(digits));
  lines.push('dl-llm-mechanics | SYNTHETIC known-answer reference | no network, GPU, or dependencies');
  lines.push('');
  lines.push(`softmax: ${report.softmax.cases.length} fixture cases; [1000,1001] -> [${report.softmax.cases.find((c) => c.name === 'large-shift').output.map((v) => fixed(v, 6)).join(', ')}] (finite; naive exp overflows to NaN)`);
  lines.push(`attention: hand d=1 row 1 output=[${report.attention.handD1.output[1].join(', ')}]; KV reuse matches full attention: ${report.attention.kvReuse.matchesFull} (keyCounts ${report.attention.kvReuse.keyCounts.join(' -> ')}); causal row0 stable under future perturbation: ${report.attention.leakChecks.causalRow0Stable}; non-causal leaks: ${report.attention.leakChecks.nonCausalRow0Changed}; masked key value ignored: ${report.attention.leakChecks.maskedKeyValueIgnored}`);
  lines.push(`gradient check: hand loss=${fixed(report.gradient.handOneSample.loss)} maxAbs=${report.gradient.handOneSample.maxAbsError} passed=${report.gradient.handOneSample.passed}; batch loss=${fixed(report.gradient.batch.loss)} maxAbs=${report.gradient.batch.maxAbsError} maxRel=${report.gradient.batch.maxRelError} passed=${report.gradient.batch.passed}`);
  lines.push(`broken gradient (missing 1/N): passed=${report.gradient.brokenGradient.passed} maxAbs=${fixed(report.gradient.brokenGradient.maxAbsError)} maxRel=${fixed(report.gradient.brokenGradient.maxRelError)}`);
  lines.push(`XOR training (300 SGD steps, lr 0.5): loss ${fixed(report.gradient.xorTraining.initialLoss)} -> ${fixed(report.gradient.xorTraining.finalLoss)}; predictions [${report.gradient.xorTraining.predictions.join(', ')}] vs labels [${report.gradient.xorTraining.expectedLabels.join(', ')}]`);
  lines.push(`optimizer: SGD ${JSON.stringify(report.optimizer.sgd.params)}; Adam step1 ${JSON.stringify(report.optimizer.adamStep1.params)}; Adam step2 ${JSON.stringify(report.optimizer.adamStep2.params)}; broken Adam step1 ${JSON.stringify(report.optimizer.brokenAdamStep1.params)} (move ratio ${fixed(report.optimizer.brokenAdamStep1.moveRatioVsCorrected)})`);
  lines.push('');
  const mem = report.memory;
  lines.push('memory arithmetic (HYPOTHETICAL configs; formula evaluation, not hardware measurement):');
  lines.push(`  tiny config params: ${mem.parameterCounts.tiny.breakdown.total} (embedding ${mem.parameterCounts.tiny.breakdown.embedding} + layers ${mem.parameterCounts.tiny.breakdown.layers} + final norm ${mem.parameterCounts.tiny.breakdown.finalNorm} + head ${mem.parameterCounts.tiny.breakdown.outputHead})`);
  lines.push(`  illustrative config params: ${mem.parameterCounts.illustrative.breakdown.total} (~${(mem.parameterCounts.illustrative.breakdown.total / 1e9).toFixed(2)}B); per layer attention ${mem.parameterCounts.illustrative.breakdown.perLayer.attention}, MLP ${mem.parameterCounts.illustrative.breakdown.perLayer.mlp}, norms ${mem.parameterCounts.illustrative.breakdown.perLayer.layerNorm}`);
  lines.push(`  training footprint (Adam, fp16 weights+grads, fp32 master + fp32 m/v; no activations): ${gb(mem.trainingFootprints.adamMixedPrecision.bytes)}`);
  lines.push(`  illustrative 80 GB decimal budget: exceeds=${mem.illustrativeDeviceBudget.exceeds} by ${mem.illustrativeDeviceBudget.overByGB} GB (utilization ${mem.illustrativeDeviceBudget.utilization}x)`);
  lines.push(`  KV cache, illustrative 32 layers / 32 kv heads / headDim 128 / fp16: batch1 seq4096 ${gb(mem.kvCache.illustrativeBatch1Seq4096.bytes)}; batch8 seq4096 ${gb(mem.kvCache.illustrativeBatch8Seq4096.bytes)}; GQA kvHeads=8 batch1 ${gb(mem.kvCache.gqaBatch1Seq4096.bytes)}; batch8 ${gb(mem.kvCache.gqaBatch8Seq4096.bytes)}`);
  lines.push(`  materialized attention scores per layer (fp16): batch1 seq4096 ${gb(mem.attentionScores.illustrativeBatch1Seq4096.bytes)}; batch8 seq4096 ${gb(mem.attentionScores.illustrativeBatch8Seq4096.bytes)}`);
  lines.push('');
  const tok = report.tokenizer;
  lines.push(`tokenizer: vocab=${tok.vocabSize} (12 merges); low=${JSON.stringify(tok.encodeSamples.find((s) => s.note === 'low').ids)}; lower=${JSON.stringify(tok.encodeSamples.find((s) => s.note === 'lower').ids)}; lowers=${JSON.stringify(tok.encodeSamples.find((s) => s.note === 'lowers').ids)}; "low lower lowest new newer newest"=${JSON.stringify(tok.encodeSamples.find((s) => s.note === 'sentence').ids)}`);
  lines.push(`  round-trips: ${tok.roundTripCount - tok.roundTripFailures}/${tok.roundTripCount} exact; specials: ${JSON.stringify(tok.specials[0].ids)} -> ${JSON.stringify(tok.specials[0].decoded)}; invalid UTF-8: replacement/fatal behavior per fixtures`);
  lines.push('');
  const dec = report.decoding;
  lines.push(`decoding (greedy / topK / topP / temperature / seeded): ${dec.cases.map((c) => `${c.name}=id${c.tokenId}`).join('; ')}`);
  lines.push(`  all ${dec.cases.length} cases match fixtures: ${dec.allCasesMatchFixtures}`);
  lines.push('');
  lines.push(`broken implementations for diagnosis (${report.brokenDiagnosis.defects.length}): ${report.brokenDiagnosis.defects.map((d) => d.defect).join(', ')}`);
  lines.push('  see tests/broken.test.mjs; broken code must never be cited as reference results');
  lines.push('');
  lines.push('Reminder: all values are synthetic fixtures/arithmetic; see README and KNOWN_ANSWERS.md for hand derivations.');
  return `${lines.join('\n')}\n`;
}

function main(argv) {
  const report = buildReport();
  if (argv.includes('--write-expected')) {
    writeFileSync(new URL('report.v1.json', EXPECTED_DIR), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(new URL('summary.txt', EXPECTED_DIR), formatSummary(report));
    process.stdout.write('wrote expected/report.v1.json and expected/summary.txt\n');
    process.stdout.write(formatSummary(report));
    return;
  }
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(formatSummary(report));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2));
}
