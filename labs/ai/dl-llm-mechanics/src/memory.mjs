// Hand-worked parameter, memory, and optimizer arithmetic as verifiable
// functions. Separate from any hardware measurement: these are EXACT formula
// evaluations for a clearly hypothetical architecture. Nothing here claims a
// real checkpoint exists, fits a real GPU, or matches a provider's serving
// stack.
//
// Architecture assumption (documented, not a specific real model):
//   - dense decoder-only transformer, no biases in attention/MLP projections,
//     no learned positional embeddings (RoPE-style), two pre-norm LayerNorms
//     per layer (each 2*d scalars), plain 2-matrix MLP (up + down), one final
//     LayerNorm, output head untied unless tiedEmbeddings=true.
//   - per layer: attention Q,K,V,O = 4*d^2; MLP = 2*d*dFF; LayerNorms = 4*d.
//   - embeddings = vocab*d; final norm = 2*d; head = tied ? 0 : vocab*d.
//   - KV cache: 2 (K and V) * nLayers * batch * nKvHeads * headDim * seqLen
//     * bytesPerElement. GQA/MQA reduces nKvHeads relative to nHeads; headDim
//     is unchanged.
//   - attention score matrix for one layer: batch * nHeads * seqLen^2 *
//     bytesPerElement (the materialized T x T matrix per head; flash/chunked
//     attention would avoid materializing it, which is why the number matters).
//   - training state (Adam, mixed precision): fp16 weights + fp32 master
//     weights + fp32 m and v + gradients in the configured dtype. Activations,
//     attention-score buffers, optimizer-step temporaries, allocator
//     fragmentation, and communication buffers are EXCLUDED (a lower bound).
//   - int4 weights are counted as 0.5 bytes/param with NO scale/zero/group
//     overhead; int8 as 1 byte/param. Label these lower bounds.
//
// Units: bytes are exact integers; decimal GB = 1e9 bytes; GiB = 2^30 bytes.
// A hypothetical 80 GB device budget is expressed as 80e9 bytes (decimal) and
// compared arithmetically only; it is not a hardware claim.

export const DTYPE_BYTES = { fp32: 4, fp16: 2, int8: 1, int4: 0.5 };

function requirePositiveInt(value, name) {
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer`);
  return value;
}

function requireDtype(dtype, name = 'dtype') {
  if (typeof dtype !== 'string' || !Object.hasOwn(DTYPE_BYTES, dtype)) {
    throw new RangeError(`${name} must be one of ${Object.keys(DTYPE_BYTES).join(', ')}`);
  }
  return dtype;
}

/** Validate a hypothetical architecture config and derive dependent widths. */
export function validateArchitecture(config, name = 'config') {
  if (config === null || typeof config !== 'object') throw new TypeError(`${name} must be an object`);
  const required = ['vocab', 'dModel', 'nLayers', 'dFF', 'nHeads', 'nKvHeads', 'headDim', 'tiedEmbeddings'];
  for (const key of required) {
    if (!Object.hasOwn(config, key)) throw new TypeError(`${name}.${key} is required`);
  }
  for (const key of ['vocab', 'dModel', 'nLayers', 'dFF', 'nHeads', 'nKvHeads', 'headDim']) {
    requirePositiveInt(config[key], `${name}.${key}`);
  }
  if (typeof config.tiedEmbeddings !== 'boolean') throw new TypeError(`${name}.tiedEmbeddings must be boolean`);
  if (config.nHeads % config.nKvHeads !== 0) {
    throw new RangeError(`${name}: nHeads (${config.nHeads}) must be a multiple of nKvHeads (${config.nKvHeads})`);
  }
  if (config.nKvHeads > config.nHeads) throw new RangeError(`${name}: nKvHeads cannot exceed nHeads`);
  if (config.nHeads * config.headDim !== config.dModel) {
    throw new RangeError(`${name}: nHeads * headDim (${config.nHeads * config.headDim}) must equal dModel (${config.dModel})`);
  }
  return config;
}

/**
 * Exact parameter count breakdown for the hypothetical architecture.
 * @returns {{embedding:number, perLayer:{attention:number, mlp:number, layerNorm:number, total:number}, layers:number, finalNorm:number, outputHead:number, total:number}}
 */
export function parameterBreakdown(config) {
  validateArchitecture(config);
  const { vocab, dModel: d, nLayers, dFF, tiedEmbeddings } = config;
  const embedding = vocab * d;
  const attention = 4 * d * d;
  const mlp = 2 * d * dFF;
  const layerNorm = 4 * d;
  const perLayerTotal = attention + mlp + layerNorm;
  const layers = nLayers * perLayerTotal;
  const finalNorm = 2 * d;
  const outputHead = tiedEmbeddings ? 0 : vocab * d;
  const total = embedding + layers + finalNorm + outputHead;
  for (const value of [embedding, attention, mlp, layerNorm, perLayerTotal, layers, finalNorm, outputHead, total]) {
    if (!Number.isSafeInteger(value)) throw new RangeError('parameter arithmetic exceeded Number.MAX_SAFE_INTEGER; use a smaller config');
  }
  return {
    assumption: 'hypothetical dense decoder: no linear biases, no learned positional embeddings, 2 pre-norm LayerNorms/layer, 2-matrix MLP, output head untied unless tiedEmbeddings',
    embedding,
    perLayer: { attention, mlp, layerNorm, total: perLayerTotal },
    layers,
    finalNorm,
    outputHead,
    total,
  };
}

/** Bytes for `count` elements stored in `dtype` (exact; int4 counts 0.5 B/element). */
export function bytesForCount(count, dtype) {
  if (!Number.isInteger(count) || count < 0) throw new RangeError('count must be a non-negative integer');
  requireDtype(dtype);
  let bytes = count * DTYPE_BYTES[dtype];
  if (!Number.isSafeInteger(bytes * 2)) throw new RangeError('byte arithmetic exceeded safe integer range');
  bytes = Math.ceil(bytes); // only relevant if an odd count is stored as int4; documented below
  return bytes;
}

/** Decimal GB (1e9 bytes). */
export function bytesToGB(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) throw new RangeError('bytes must be a non-negative finite number');
  return bytes / 1e9;
}

/** Binary GiB (2^30 bytes). */
export function bytesToGiB(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) throw new RangeError('bytes must be a non-negative finite number');
  return bytes / 2 ** 30;
}

/**
 * Optimizer/training-state footprint, excluding activations and scratch
 * buffers. Adam state = fp32 m + fp32 v (2 * 4 bytes/param); master weights =
 * fp32 (unless includeMasterWeights=false); gradients in gradDtype; weights in
 * weightDtype. SGD/momentum have no m/v state.
 */
export function trainingFootprint({
  config,
  weightDtype = 'fp16',
  gradDtype = 'fp16',
  optimizer = 'adam',
  optimizerStateDtype = 'fp32',
  masterWeightDtype = 'fp32',
  includeMasterWeights = true,
}) {
  const { total } = parameterBreakdown(config);
  requireDtype(weightDtype, 'weightDtype');
  requireDtype(gradDtype, 'gradDtype');
  requireDtype(optimizerStateDtype, 'optimizerStateDtype');
  requireDtype(masterWeightDtype, 'masterWeightDtype');
  if (!['adam', 'sgd', 'sgd-momentum'].includes(optimizer)) {
    throw new RangeError('optimizer must be adam, sgd, or sgd-momentum');
  }
  const weightBytes = bytesForCount(total, weightDtype);
  const gradientBytes = bytesForCount(total, gradDtype);
  const masterWeightBytes = includeMasterWeights ? bytesForCount(total, masterWeightDtype) : 0;
  let optimizerStateMultiplier = 0; // number of state tensors shaped like params
  if (optimizer === 'adam') optimizerStateMultiplier = 2; // m and v
  else if (optimizer === 'sgd-momentum') optimizerStateMultiplier = 1; // velocity
  const optimizerStateBytes = optimizerStateMultiplier * bytesForCount(total, optimizerStateDtype);
  const totalBytes = weightBytes + gradientBytes + masterWeightBytes + optimizerStateBytes;
  return {
    assumption:
      'training-state lower bound excluding activations, attention-score buffers, step temporaries, allocator overhead, and communication buffers',
    parameterCount: total,
    optimizer,
    dtypes: { weightDtype, gradDtype, masterWeightDtype, optimizerStateDtype },
    weightBytes,
    gradientBytes,
    masterWeightBytes,
    optimizerStateBytes,
    totalBytes,
    includesMasterWeights: includeMasterWeights,
  };
}

/** KV-cache bytes: 2 (K,V) * nLayers * batch * nKvHeads * headDim * seqLen * elementBytes. */
export function kvCacheBytes({ config, batch = 1, seqLen, dtype = 'fp16' }) {
  validateArchitecture(config);
  requirePositiveInt(batch, 'batch');
  requirePositiveInt(seqLen, 'seqLen');
  requireDtype(dtype, 'dtype');
  const elements = 2 * config.nLayers * batch * config.nKvHeads * config.headDim * seqLen;
  const bytes = bytesForCount(elements, dtype);
  return {
    bytes,
    elements,
    perTokenBytes: bytesForCount(2 * config.nLayers * config.nKvHeads * config.headDim, dtype),
    formula: '2 * nLayers * batch * nKvHeads * headDim * seqLen * bytesPerElement',
    gqaReductionVsFullHeads: config.nHeads / config.nKvHeads,
  };
}

/** Materialized attention-score matrix for one layer: batch * nHeads * seqLen^2 * elementBytes. */
export function attentionScoreBytes({ config, batch = 1, seqLen, dtype = 'fp16' }) {
  validateArchitecture(config);
  requirePositiveInt(batch, 'batch');
  requirePositiveInt(seqLen, 'seqLen');
  requireDtype(dtype, 'dtype');
  const elements = batch * config.nHeads * seqLen * seqLen;
  const bytes = bytesForCount(elements, dtype);
  return {
    bytes,
    elements,
    formula: 'batch * nHeads * seqLen^2 * bytesPerElement',
    note: 'one layer at a time; materializing all layers would multiply by nLayers; flash/chunked attention avoids the full T x T materialization',
  };
}

/** Compare a byte count with a budget (e.g. an illustrative 80e9-byte device budget). */
export function compareToBudget(bytes, budgetBytes, label = 'budget') {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) throw new RangeError('bytes must be non-negative');
  if (typeof budgetBytes !== 'number' || !Number.isFinite(budgetBytes) || budgetBytes <= 0) {
    throw new RangeError('budgetBytes must be positive');
  }
  return {
    label,
    budgetBytes,
    exceeds: bytes > budgetBytes,
    overByBytes: Math.max(0, bytes - budgetBytes),
    headroomBytes: Math.max(0, budgetBytes - bytes),
    utilization: bytes / budgetBytes,
  };
}
