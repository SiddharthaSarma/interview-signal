import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DTYPE_BYTES,
  validateArchitecture,
  parameterBreakdown,
  bytesForCount,
  bytesToGB,
  bytesToGiB,
  trainingFootprint,
  kvCacheBytes,
  attentionScoreBytes,
  compareToBudget,
} from '../src/memory.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/memory-calc-cases.json', import.meta.url), 'utf8'));
const { tiny, illustrative, gqa } = fixture.configs;
const close = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ~${expected}, got ${actual}`);
};

test('tiny config parameter breakdown is exactly hand-countable (328 params)', () => {
  const tinyExpected = fixture.expected.parameterCounts.tiny;
  const params = parameterBreakdown(tiny);
  // vocab 8 * d 4 = 32; per layer 4*4^2=64 attention + 2*4*8=64 MLP + 4*4=16 norms = 144; 2 layers = 288;
  // final norm 2*4=8; tied embeddings -> head 0; total 32+288+8 = 328.
  assert.equal(params.embedding, 32);
  assert.deepEqual(params.perLayer, { attention: 64, mlp: 64, layerNorm: 16, total: 144 });
  assert.equal(params.layers, 288);
  assert.equal(params.finalNorm, 8);
  assert.equal(params.outputHead, 0);
  assert.equal(params.total, 328);
  assert.equal(params.total, tinyExpected.total);
  assert.equal(params.total, params.embedding + params.layers + params.finalNorm + params.outputHead);
  assert.equal(tinyExpected.perLayer.total, 144);
  // Untied embeddings add vocab*d output head.
  const untied = parameterBreakdown({ ...tiny, tiedEmbeddings: false });
  assert.equal(untied.outputHead, 32);
  assert.equal(untied.total, 360);
});

test('illustrative 6.71B-class config parameter breakdown matches independent formula arithmetic', () => {
  const expected = fixture.expected.parameterCounts.illustrative;
  const params = parameterBreakdown(illustrative);
  // Independent recomputation from the documented architecture assumption.
  const embedding = 32000 * 4096;
  const attention = 4 * 4096 * 4096;
  const mlp = 2 * 4096 * 16384;
  const layerNorm = 4 * 4096;
  const perLayer = attention + mlp + layerNorm;
  const total = embedding + 32 * perLayer + 2 * 4096 + 32000 * 4096;
  assert.equal(params.embedding, embedding);
  assert.equal(params.perLayer.attention, attention);
  assert.equal(params.perLayer.mlp, mlp);
  assert.equal(params.perLayer.layerNorm, layerNorm);
  assert.equal(params.perLayer.total, perLayer);
  assert.equal(params.layers, 32 * perLayer);
  assert.equal(params.finalNorm, 8192);
  assert.equal(params.outputHead, 32000 * 4096);
  assert.equal(params.total, total);
  assert.equal(params.total, 6705127424);
  assert.equal(params.total, expected.total);
  assert.equal(params.perLayer.attention, expected.perLayer.attention);
  assert.equal(params.perLayer.mlp, expected.perLayer.mlp);
  assert.ok(params.total > 6.7e9 && params.total < 6.72e9, 'illustrative ~6.71B params');
  assert.match(params.assumption, /hypothetical/);
});

test('training footprint (Adam mixed precision) equals hand-summed state bytes', () => {
  const params = 6705127424;
  const fp = trainingFootprint({ config: illustrative });
  const expected = fixture.expected.trainingFootprint.adamMixedPrecision;
  // weights fp16 (2B) + grads fp16 (2B) + master fp32 (4B) + Adam m,v fp32 (2*4B) = 16 B/param.
  assert.equal(fp.weightBytes, params * 2);
  assert.equal(fp.weightBytes, 13410254848);
  assert.equal(fp.gradientBytes, params * 2);
  assert.equal(fp.masterWeightBytes, params * 4);
  assert.equal(fp.masterWeightBytes, 26820509696);
  assert.equal(fp.optimizerStateBytes, 2 * params * 4);
  assert.equal(fp.optimizerStateBytes, 53641019392);
  assert.equal(fp.totalBytes, params * 16);
  assert.equal(fp.totalBytes, 107282038784);
  assert.equal(fp.totalBytes, expected.totalBytes);
  assert.equal(fp.weightBytes + fp.gradientBytes + fp.masterWeightBytes + fp.optimizerStateBytes, fp.totalBytes);
  // SGD with no master weights and no optimizer state: fp16 weights + fp16 grads only.
  const sgd = trainingFootprint({ config: illustrative, optimizer: 'sgd', includeMasterWeights: false });
  assert.equal(sgd.optimizerStateBytes, 0);
  assert.equal(sgd.masterWeightBytes, 0);
  assert.equal(sgd.totalBytes, params * 4);
  assert.equal(sgd.totalBytes, 26820509696);
  assert.equal(sgd.totalBytes, fixture.expected.trainingFootprint.sgdNoMasterNoState.totalBytes);
  // Adam without master weights saves 4 B/param; SGD with momentum adds one fp32 velocity per param.
  const adamNoMaster = trainingFootprint({ config: illustrative, includeMasterWeights: false });
  assert.equal(adamNoMaster.totalBytes, params * 12);
  const momentum = trainingFootprint({ config: illustrative, optimizer: 'sgd-momentum', includeMasterWeights: false, optimizerStateDtype: 'fp32' });
  assert.equal(momentum.optimizerStateBytes, params * 4);
  assert.equal(momentum.totalBytes, params * 8);
  // int4 weights: 0.5 B/param with no scale/zero overhead; odd counts round up to a whole byte.
  assert.equal(bytesForCount(params, 'int4'), params / 2);
  assert.equal(bytesForCount(3, 'int4'), 2, 'odd count of 4-bit elements rounds up to 2 bytes');
  assert.equal(bytesForCount(10, 'fp16'), 20);
  assert.equal(DTYPE_BYTES.int4, 0.5);
});

test('KV-cache arithmetic: 2 GiB per 4096-token sequence, 16 GiB at batch 8, GQA cuts it 4x', () => {
  const kv1 = kvCacheBytes({ config: illustrative, batch: 1, seqLen: 4096 });
  const kv8 = kvCacheBytes({ config: illustrative, batch: 8, seqLen: 4096 });
  const gqa1 = kvCacheBytes({ config: gqa, batch: 1, seqLen: 4096 });
  const gqa8 = kvCacheBytes({ config: gqa, batch: 8, seqLen: 4096 });
  // Independent arithmetic: 2 * 32 layers * 32 kv heads * 128 headDim * 4096 tokens * 2 bytes.
  assert.equal(kv1.bytes, 2 * 32 * 32 * 128 * 4096 * 2);
  assert.equal(kv1.bytes, 2147483648);
  assert.equal(kv1.bytes, 2 ** 31, 'exactly 2 GiB');
  assert.equal(kv1.elements, 1073741824);
  assert.equal(kv1.perTokenBytes, 2 * 32 * 32 * 128 * 2);
  assert.equal(kv1.perTokenBytes, 524288);
  assert.equal(kv1.bytes, kv1.perTokenBytes * 4096);
  assert.equal(kv8.bytes, 8 * kv1.bytes);
  assert.equal(kv8.bytes, 17179869184);
  assert.equal(kv8.bytes, 16 * 2 ** 30, 'exactly 16 GiB');
  assert.equal(kv1.gqaReductionVsFullHeads, 1);
  assert.equal(gqa1.bytes, kv1.bytes / 4);
  assert.equal(gqa1.bytes, 536870912);
  assert.equal(gqa1.bytes, 0.5 * 2 ** 30, 'exactly 0.5 GiB');
  assert.equal(gqa8.bytes, 4294967296);
  assert.equal(gqa8.bytes, 4 * 2 ** 30);
  assert.equal(gqa1.perTokenBytes, 131072);
  assert.equal(gqa1.gqaReductionVsFullHeads, 4);
  assert.equal(gqa1.bytes, fixture.expected.kvCache.gqaBatch1Seq4096.bytes);
  assert.equal(kv8.bytes, fixture.expected.kvCache.illustrativeBatch8Seq4096.bytes);
  // Linear in seqLen and batch; a 2-token decode step on top of a 4096-token cache costs one more token row.
  const kv4097 = kvCacheBytes({ config: illustrative, batch: 1, seqLen: 4097 });
  assert.equal(kv4097.bytes - kv1.bytes, kv1.perTokenBytes);
  const fp32Kv = kvCacheBytes({ config: illustrative, batch: 1, seqLen: 4096, dtype: 'fp32' });
  assert.equal(fp32Kv.bytes, 2 * kv1.bytes);
});

test('materialized attention-score arithmetic: 1 GiB per layer at batch 1 / seq 4096, 8 GiB at batch 8', () => {
  const s1 = attentionScoreBytes({ config: illustrative, batch: 1, seqLen: 4096 });
  const s8 = attentionScoreBytes({ config: illustrative, batch: 8, seqLen: 4096 });
  // 1 * 32 heads * 4096^2 * 2 bytes = 2^30 bytes = 1 GiB.
  assert.equal(s1.bytes, 32 * 4096 * 4096 * 2);
  assert.equal(s1.bytes, 1073741824);
  assert.equal(s1.bytes, 2 ** 30);
  assert.equal(s1.elements, 536870912);
  assert.equal(s8.bytes, 8 * s1.bytes);
  assert.equal(s8.bytes, 8589934592);
  assert.equal(s8.bytes, 8 * 2 ** 30);
  assert.equal(s1.bytes, fixture.expected.attentionScores.illustrativeBatch1Seq4096.bytes);
  assert.match(s1.note, /flash\/chunked|T x T/);
  // Quadratic in sequence length: doubling seqLen quadruples the score matrix.
  assert.equal(attentionScoreBytes({ config: illustrative, batch: 1, seqLen: 8192 }).bytes, 4 * s1.bytes);
});

test('illustrative 80 GB decimal budget comparison and GB/GiB unit conversions are exact', () => {
  const budget = fixture.expected.illustrativeDeviceBudget;
  const fp = trainingFootprint({ config: illustrative });
  const cmp = compareToBudget(fp.totalBytes, budget.budgetBytes);
  // 107.282 GB > 80 GB: exceeds by 27.282 GB.
  assert.equal(cmp.exceeds, true);
  assert.equal(cmp.overByBytes, 107282038784 - 80000000000);
  assert.equal(cmp.overByBytes, 27282038784);
  assert.equal(cmp.headroomBytes, 0);
  close(cmp.utilization, 107282038784 / 80000000000, 1e-12);
  close(cmp.utilization, 1.3410254848, 1e-9);
  assert.equal(budget.comparison.exceeds, true);
  assert.equal(budget.comparison.overByBytes, 27282038784);
  // Under budget: headroom reported, overBy 0.
  const under = compareToBudget(90e9, 100e9, 'test');
  assert.equal(under.exceeds, false);
  assert.equal(under.overByBytes, 0);
  assert.equal(under.headroomBytes, 10e9);
  close(under.utilization, 0.9, 1e-12);
  assert.throws(() => compareToBudget(-1, 1e9), /non-negative/);
  assert.throws(() => compareToBudget(1, 0), /positive/);
  // Units: decimal GB = 1e9; GiB = 2^30.
  close(bytesToGB(1e9), 1, 1e-15);
  close(bytesToGiB(2 ** 30), 1, 1e-15);
  close(bytesToGB(2 ** 30), 1.073741824, 1e-12);
  close(bytesToGB(2147483648), 2.147483648, 1e-12);
  close(bytesToGiB(2147483648), 2, 1e-15);
  close(bytesToGiB(17179869184), 16, 1e-12);
  assert.throws(() => bytesToGB(-1), /non-negative/);
  assert.throws(() => bytesToGiB(NaN), /non-negative/);
});

test('architecture, dtype, and byte-count validation rejects malformed inputs', () => {
  assert.doesNotThrow(() => validateArchitecture(tiny));
  assert.throws(() => validateArchitecture(null), /must be an object/);
  assert.throws(() => validateArchitecture({ ...tiny, nHeads: 3 }), /multiple of nKvHeads|nHeads \* headDim/);
  assert.throws(() => validateArchitecture({ ...tiny, nKvHeads: 3 }), /multiple of nKvHeads|nHeads \* headDim/);
  assert.throws(() => validateArchitecture({ ...tiny, nKvHeads: 4 }), /nKvHeads cannot exceed|multiple/);
  assert.throws(() => validateArchitecture({ ...tiny, vocab: 0 }), /positive integer/);
  assert.throws(() => validateArchitecture({ ...tiny, tiedEmbeddings: 'yes' }), /tiedEmbeddings must be boolean/);
  const { dFF, ...missing } = tiny;
  assert.throws(() => validateArchitecture(missing), /dFF is required/);
  assert.throws(() => parameterBreakdown({ ...tiny, dFF: -1 }), /positive integer/);
  assert.throws(() => bytesForCount(-1, 'fp16'), /non-negative/);
  assert.throws(() => bytesForCount(1.5, 'fp16'), /non-negative integer/);
  assert.throws(() => bytesForCount(1, 'bf16'), /dtype must be one of/);
  assert.throws(() => trainingFootprint({ config: illustrative, optimizer: 'lamb' }), /optimizer must be/);
  assert.throws(() => trainingFootprint({ config: illustrative, weightDtype: 'fp8' }), /weightDtype/);
  assert.throws(() => kvCacheBytes({ config: tiny, batch: 0, seqLen: 4 }), /batch must be a positive integer/);
  assert.throws(() => kvCacheBytes({ config: tiny, batch: 1, seqLen: 0 }), /seqLen must be a positive integer/);
  assert.throws(() => kvCacheBytes({ config: tiny, batch: 1, seqLen: 4, dtype: 'fp8' }), /dtype/);
  assert.equal(kvCacheBytes({ config: tiny, batch: 1, seqLen: 4, dtype: 'int8' }).bytes, 2 * 2 * 2 * 2 * 1 * 4 * 1);
});
