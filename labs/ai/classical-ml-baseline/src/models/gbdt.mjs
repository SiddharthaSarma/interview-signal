// Dependency-free gradient-boosted decision trees ("GBDT-lite") for the
// classical-ML baseline lab.
//
// Binary logistic loss with regression trees fit to negative gradients
// (XGBoost-style second-order leaf values):
//
//   - raw score starts at logit(train prevalence);
//   - each round computes g_i = p_i - y_i, h_i = p_i (1 - p_i) where
//     p_i = sigmoid(raw_i);
//   - each regression tree is grown to `maxDepth` by choosing, for each node,
//     the feature/threshold with the largest gain
//         G_L^2/(H_L + l2Leaf) + G_R^2/(H_R + l2Leaf) - G^2/(H + l2Leaf)
//     over candidate thresholds between distinct feature values, subject to
//     `minChildSamples` per child;
//   - each leaf stores value -G/(H + l2Leaf), and raw_i += learningRate * leaf;
//   - predictions are sigmoid(raw).
//
// The implementation is deliberately small and deterministic: no row/column
// subsampling, no randomness, exhaustive threshold search over the (small)
// training set, tie-break by earliest feature then smallest threshold. It is a
// teaching reference for the baseline comparison, not a production GBDT.
//
// Hyperparameters are pre-registered in the protocol: 60 rounds, learning rate
// 0.08, depth 2, min 8 rows per child, L2 leaf penalty 2.0. They are not tuned
// on validation or test.

import { sigmoid, logit, binaryLogLoss } from '../numeric.mjs';
import { assertDesignMatrix } from '../preprocess.mjs';

const DEFAULTS = {
  rounds: 60,
  learningRate: 0.08,
  maxDepth: 2,
  minChildSamples: 8,
  l2Leaf: 2.0,
  minGain: 1e-9,
};

function validateTrainingData(X, y) {
  const shape = assertDesignMatrix(X);
  if (!Array.isArray(y) || y.length !== shape.rows) {
    throw new RangeError(`y must align with X rows (${shape.rows})`);
  }
  let positives = 0;
  for (const value of y) {
    if (value !== 0 && value !== 1) throw new RangeError('y must contain binary 0/1 labels');
    positives += value;
  }
  if (positives === 0 || positives === y.length) {
    throw new RangeError('training labels must contain both classes');
  }
  return { rows: shape.rows, cols: shape.cols, positives };
}

function validateOptions(options) {
  const merged = { ...DEFAULTS, ...options };
  if (!Number.isInteger(merged.rounds) || merged.rounds < 1) throw new RangeError('rounds must be a positive integer');
  if (typeof merged.learningRate !== 'number' || !Number.isFinite(merged.learningRate) || merged.learningRate <= 0) {
    throw new RangeError('learningRate must be > 0');
  }
  if (!Number.isInteger(merged.maxDepth) || merged.maxDepth < 0 || merged.maxDepth > 6) {
    throw new RangeError('maxDepth must be an integer in [0, 6]');
  }
  if (!Number.isInteger(merged.minChildSamples) || merged.minChildSamples < 1) {
    throw new RangeError('minChildSamples must be a positive integer');
  }
  if (typeof merged.l2Leaf !== 'number' || !Number.isFinite(merged.l2Leaf) || merged.l2Leaf <= 0) {
    throw new RangeError('l2Leaf must be > 0');
  }
  if (typeof merged.minGain !== 'number' || !Number.isFinite(merged.minGain) || merged.minGain < 0) {
    throw new RangeError('minGain must be >= 0');
  }
  return merged;
}

function leafNode(value, samples) {
  return { leaf: true, value, samples };
}

function buildTree(X, indices, gradients, hessians, depth, options) {
  let G = 0;
  let H = 0;
  for (const index of indices) {
    G += gradients[index];
    H += hessians[index];
  }
  const leafValue = -G / (H + options.l2Leaf);
  const canSplit = depth < options.maxDepth && indices.length >= 2 * options.minChildSamples;
  if (!canSplit) return leafNode(leafValue, indices.length);

  const parentScore = (G * G) / (H + options.l2Leaf);
  const d = X[0].length;
  let best = null;
  for (let feature = 0; feature < d; feature += 1) {
    const pairs = indices.map((index) => [X[index][feature], index]);
    pairs.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
    let GL = 0;
    let HL = 0;
    for (let k = 0; k < pairs.length - 1; k += 1) {
      GL += gradients[pairs[k][1]];
      HL += hessians[pairs[k][1]];
      const value = pairs[k][0];
      const nextValue = pairs[k + 1][0];
      if (nextValue === value) continue; // only split between distinct values
      const leftCount = k + 1;
      const rightCount = pairs.length - leftCount;
      if (leftCount < options.minChildSamples || rightCount < options.minChildSamples) continue;
      const GR = G - GL;
      const HR = H - HL;
      const gain = (GL * GL) / (HL + options.l2Leaf) + (GR * GR) / (HR + options.l2Leaf) - parentScore;
      // Strict improvement only (plus epsilon) keeps the earliest feature /
      // smallest threshold on ties, so the tree is deterministic.
      if (gain > options.minGain && (best === null || gain > best.gain + 1e-12)) {
        best = { feature, threshold: (value + nextValue) / 2, gain };
      }
    }
  }
  if (best === null) return leafNode(leafValue, indices.length);

  const leftIndices = [];
  const rightIndices = [];
  for (const index of indices) {
    if (X[index][best.feature] <= best.threshold) leftIndices.push(index);
    else rightIndices.push(index);
  }
  // best.gain > minGain and minChildSamples constraints make empty children
  // impossible, but guard anyway so a numerical edge cannot recurse forever.
  if (leftIndices.length === 0 || rightIndices.length === 0) return leafNode(leafValue, indices.length);

  return {
    leaf: false,
    feature: best.feature,
    threshold: best.threshold,
    gain: best.gain,
    samples: indices.length,
    left: buildTree(X, leftIndices, gradients, hessians, depth + 1, options),
    right: buildTree(X, rightIndices, gradients, hessians, depth + 1, options),
  };
}

function predictTree(tree, x) {
  let node = tree;
  while (!node.leaf) {
    node = x[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.value;
}

function countNodes(tree, usage) {
  if (tree.leaf) return { nodes: 1, leaves: 1 };
  usage[tree.feature] += 1;
  const left = countNodes(tree.left, usage);
  const right = countNodes(tree.right, usage);
  return { nodes: 1 + left.nodes + right.nodes, leaves: left.leaves + right.leaves };
}

/**
 * Fit a small gradient-boosted tree ensemble on an encoded design matrix.
 *
 * @param {number[][]} X design matrix (n x d)
 * @param {number[]} y binary labels (n)
 * @param {object} [options]
 * @returns {object} model
 */
export function fitGbdt(X, y, options = {}) {
  const { rows, cols, positives } = validateTrainingData(X, y);
  const opts = validateOptions(options);
  const prevalence = positives / rows;
  const baseScore = logit(prevalence);
  let raw = new Array(rows).fill(baseScore);
  const trees = [];
  const indices = Array.from({ length: rows }, (_, index) => index);

  for (let round = 0; round < opts.rounds; round += 1) {
    const gradients = new Array(rows);
    const hessians = new Array(rows);
    for (let i = 0; i < rows; i += 1) {
      const p = sigmoid(raw[i]);
      gradients[i] = p - y[i];
      hessians[i] = p * (1 - p);
    }
    const tree = buildTree(X, indices, gradients, hessians, 0, opts);
    trees.push(tree);
    for (let i = 0; i < rows; i += 1) raw[i] += opts.learningRate * predictTree(tree, X[i]);
  }

  const featureUsage = new Array(cols).fill(0);
  let nodeCount = 0;
  let leafCount = 0;
  for (const tree of trees) {
    const counted = countNodes(tree, featureUsage);
    nodeCount += counted.nodes;
    leafCount += counted.leaves;
  }

  const model = {
    kind: 'gbdt-lite',
    baseScore,
    trees,
    featureCount: cols,
    trainRows: rows,
    trainPrevalence: prevalence,
    options: {
      rounds: opts.rounds,
      learningRate: opts.learningRate,
      maxDepth: opts.maxDepth,
      minChildSamples: opts.minChildSamples,
      l2Leaf: opts.l2Leaf,
      minGain: opts.minGain,
    },
    structure: {
      nodeCount,
      leafCount,
      featuresUsed: featureUsage.filter((count) => count > 0).length,
      featureUsage,
    },
  };
  model.trainLogLoss = binaryLogLoss(y, predictScores(model, X));
  return model;
}

/** Raw margin (before sigmoid) for one encoded row. */
export function predictRaw(model, x) {
  if (!Array.isArray(x) || x.length !== model.featureCount) {
    throw new RangeError(`x must have ${model.featureCount} features`);
  }
  let raw = model.baseScore;
  for (const tree of model.trees) raw += model.options.learningRate * predictTree(tree, x);
  return raw;
}

/** Probabilities for an encoded design matrix. */
export function predictScores(model, X) {
  if (!Array.isArray(X)) throw new TypeError('X must be an array of rows');
  return X.map((row) => sigmoid(predictRaw(model, row)));
}

/** Probability for one encoded row. */
export function predictScore(model, x) {
  return sigmoid(predictRaw(model, x));
}

/** Compact tree-size summary for the report (all 60 trees, depth <= 2). */
export function gbdtStructure(model) {
  return {
    nodeCount: model.structure.nodeCount,
    leafCount: model.structure.leafCount,
    featuresUsed: model.structure.featuresUsed,
    treeCount: model.trees.length,
  };
}
