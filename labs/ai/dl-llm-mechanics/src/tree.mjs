// Tiny parameter-tree helpers: parameters and gradients are nested plain arrays
// and/or plain objects whose leaves are finite numbers (the MLP uses an object
// {W1, b1, W2, b2}; vector known-answer cases use a plain array). These helpers
// operate on the tree without flattening it and assert aligned shapes so a
// transpose bug fails loudly.

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Apply fn(value, path) to every scalar leaf, returning a same-shaped tree. */
export function mapTree(value, fn, path = []) {
  if (Array.isArray(value)) return value.map((entry, index) => mapTree(entry, fn, [...path, index]));
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = mapTree(entry, fn, [...path, key]);
    return out;
  }
  return fn(value, path);
}

function containerKind(value) {
  if (Array.isArray(value)) return 'array';
  if (isPlainObject(value)) return 'object';
  return 'leaf';
}

function assertSameStructure(a, b, path) {
  const pa = path.join(',');
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) throw new RangeError(`tree shape mismatch at [${pa}]: array vs non-array`);
    if (a.length !== b.length) throw new RangeError(`tree shape mismatch at [${pa}]: lengths ${a.length} vs ${b.length}`);
    return;
  }
  if (isPlainObject(a) || isPlainObject(b)) {
    if (!isPlainObject(a) || !isPlainObject(b)) throw new RangeError(`tree shape mismatch at [${pa}]: object vs non-object`);
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (keysA.length !== keysB.length || keysA.some((key, i) => key !== keysB[i])) {
      throw new RangeError(`tree shape mismatch at [${pa}]: keys [${keysA.join(',')}] vs [${keysB.join(',')}]`);
    }
  }
}

/** Combine two same-shaped numeric trees leaf-wise. */
export function zipTree(a, b, fn, path = []) {
  assertSameStructure(a, b, path);
  if (Array.isArray(a)) return a.map((entry, index) => zipTree(entry, b[index], fn, [...path, index]));
  if (isPlainObject(a)) {
    const out = {};
    for (const key of Object.keys(a)) out[key] = zipTree(a[key], b[key], fn, [...path, key]);
    return out;
  }
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) {
    throw new TypeError(`tree leaves must be finite numbers at [${path.join(',')}]`);
  }
  return fn(a, b, path);
}

/** Assert two trees have identical shape/keys and finite numeric leaves. */
export function assertSameTree(a, b, name = 'tree') {
  zipTree(a, b, (x) => x);
  return true;
}

/** A tree of zeros with the same shape as `tree`. */
export function zerosLike(tree) {
  return mapTree(tree, () => 0);
}

/** Collect scalar leaves with their paths. */
export function leaves(tree, path = []) {
  if (Array.isArray(tree)) {
    const out = [];
    for (let i = 0; i < tree.length; i += 1) out.push(...leaves(tree[i], [...path, i]));
    return out;
  }
  if (isPlainObject(tree)) {
    const out = [];
    for (const [key, entry] of Object.entries(tree)) out.push(...leaves(entry, [...path, key]));
    return out;
  }
  if (typeof tree !== 'number' || !Number.isFinite(tree)) throw new TypeError('tree leaves must be finite numbers');
  return [{ path, value: tree }];
}

/** Number of scalar leaves in a tree. */
export function parameterCount(tree) {
  return leaves(tree).length;
}

/** Read the leaf at a path (indices for arrays, keys for objects). */
export function getAt(tree, path) {
  let node = tree;
  for (const key of path) node = node[key];
  return node;
}

export { isPlainObject };
